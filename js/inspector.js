/* FreeMotion — Inspector: edit the selected layer's properties.
 * Each transform row has a value field + a keyframe diamond. Editing a value writes to
 * the scene at the current playhead time (creating a keyframe if the prop is animated).
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let root;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  /* #1255 (his words, 23 Nov: "There shouldn't be any explanations like that… not, you know, constantly there"): a swipe pad wears the
     drawn four-way mark (FM.PAD_MARK in js/draw-tool.js, one string for every pad) and the sentence it carried becomes its name for
     a screen reader. The mark is a fixed string. */
  function padMark(pad, name) { pad.insertAdjacentHTML('beforeend', FM.PAD_MARK || ''); pad.setAttribute('role', 'group'); pad.setAttribute('aria-label', name); return pad; }
  function round(v, dp) { const m = Math.pow(10, dp); return Math.round(v * m) / m; }
  function commitH() { if (FM.history) FM.history.commit(); }
  /* #1255 S70, THE INSPECTOR FRAME (r68 lane 2; boards inspector3/IS3-{light-phone,dark-desk}, IA2r-dark-phone, IA-RECr-*): parts every
     page shares, drawn ONLY while the new look is on (frameLook()), so with the look off every page is today's to the element.
       - a page's title (frameTitle): the drawn back chevron and the page's name, as the boards' .backc draws it, where today's is the
         typed '‹  Speed';
       - the Width and Height link (frameLinkIcon, rule 23): unlinked the broken chain (IA2r-dark-phone), linked the closed chain
         (IA-RECr-*), so the button says which; today one chain drawing read as linked either way;
       - a toggle row (checkRow): its drawing, its words and a switch, as IS3-dark-desk draws frame blend and Reverse; the checkbox is
         painted as the switch by tools/look/layout/inspector.css.
     Every drawing is a fixed string; a page's name goes in by textContent (an element's name can be a layer's). */
  function frameLook() { return !!(FM.newLook && FM.newLook.on && FM.newLook.on()); }
  const FRAME_ICO = {
    back: '<svg class="cat-back-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>',
    linkOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-link="on"><path d="M10 14l4-4"/><path d="M8.6 11.4 6.8 13.2a3.4 3.4 0 0 0 4.8 4.8l1.8-1.8"/><path d="M15.4 12.6l1.8-1.8a3.4 3.4 0 0 0-4.8-4.8l-1.8 1.8"/></svg>',
    linkOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-link="off"><path d="M8.6 11.4 6.8 13.2a3.4 3.4 0 0 0 4.8 4.8l1.8-1.8"/><path d="M15.4 12.6l1.8-1.8a3.4 3.4 0 0 0-4.8-4.8l-1.8 1.8"/><path d="M8 3v2.5M3 8h2.5M16 21v-2.5M21 16h-2.5"/></svg>',
    blend: '<svg class="chk-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="4.5" width="12.5" height="11" rx="2"/><path d="M5.5 8.5H5A1.5 1.5 0 0 0 3.5 10v8A1.5 1.5 0 0 0 5 19.5h9a1.5 1.5 0 0 0 1.5-1.5v-.5"/></svg>',
    reverse: '<svg class="chk-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5.5 5.5 9 9 12.5"/><path d="M5.5 9H15a4.75 4.75 0 0 1 0 9.5h-4"/></svg>',
    /* the logger's check of aae1bdbe (must-fix 3a): a clip's Reset gets IK2r's corners drawing, so the three actions all have one */
    corners: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-ico="corners"><path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/></svg>',
    /* must-fix 4b: the Filters head button's drawing (three looks laid over each other) and its chevron */
    filter: '<svg class="flt-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9.5" r="5"/><circle cx="15" cy="9.5" r="5"/><circle cx="12" cy="14.5" r="5"/></svg>',
    chev: '<svg class="flt-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg>'
  };
  /* the link's drawing by its state under the look; today's one chain with the look off */
  function frameLinkIcon(on, offLook) { return frameLook() ? (on ? FRAME_ICO.linkOn : FRAME_ICO.linkOff) : offLook; }
  /* the page's title row under the look: the typed sign goes, the drawn chevron and the name (in its own span) come in */
  function frameTitle(root) {
    if (!root || !frameLook()) return;
    const back = root.querySelector(':scope > .cat-back, :scope > .cat-head-row > .cat-back');
    if (!back || back.querySelector(':scope > .cat-back-t')) return;
    const name = String(back.textContent || '').replace(/^\s*‹\s*/, '');
    back.textContent = '';
    back.insertAdjacentHTML('afterbegin', FRAME_ICO.back);
    back.appendChild(el('span', 'cat-back-t', name));
    back.classList.add('cat-back-look');
  }
  const shadowOffsets = Object.create(null);   // #1385 SS1: layer id → the shadow offsets Soft put away (this session only, never saved)
  /* #1385 CM1: Cutout > Stencil is the clipping mask, so it asks what the layer menu's Create Clipping Mask asks (js/app.js
     FM.clipHasBelow): with nothing below to clip, it stays as it is, adds no step and says why */
  function stencilRefused(layer, mode) {
    if (mode !== 'mask-include' || layer.blendMode === 'mask-include' || !FM.clipHasBelow || FM.clipHasBelow(layer)) return false;
    if (FM.toast) FM.toast(FM.CLIP_NOTHING_BELOW);
    return true;
  }
  /* #1255 IM3 FILMSTRIP (1255-PICKS.md 3.7, "do im3"; boards inspector2/IM3-dark-phone, inspector3/IM3-light-phone): under the new
     look Mixing shows EVERY mode at once, one strip of pictures that scrolls sideways, each family a group with its name over it,
     and under the strip one row of the families' names that brings a family into view. Built only while the look is on (the
     caller asks FM.newLook.on()), next to today's family rows, and the look's own stylesheet shows the strip instead of them: every
     family side by side on a phone, the one he chose beside the families' names on a computer (IM2, S70). A tap picks the mode
     exactly as a family row's does.
     #1332 and #1333 (MX4; "These icons seem to similar", "Like I can't tell what they do"): a mode has ONE picture, the same drawing
     on both, drawn with the app's own blend and kept (js/blend-pictures.js: this page is built again after every pick and only puts
     the kept picture back), a few words under its name, and after each family's name the layer it mixes in, small, and its rule.
     Nothing here is the project's: the pictures are fixed drawings, never re-themed. */
  function blendStrip(layer, cats, cur, activeCat) {
    const pics = FM.blendPictures;
    const wrap = el('div', 'blend-film'), strip = el('div', 'blend-strip'), jump = el('div', 'blend-jump');
    strip.setAttribute('role', 'listbox'); strip.setAttribute('aria-label', 'Mixing modes');
    jump.setAttribute('role', 'group'); jump.setAttribute('aria-label', 'Jump to a family');
    let curBtn = null;
    /* where the strip must be scrolled to so this family starts at its left edge, whatever is scrolled now */
    const leftOf = fg => Math.max(0, strip.scrollLeft + fg.getBoundingClientRect().left - strip.getBoundingClientRect().left - 4);
    /* S71j (the logger's look at v18.82's pictures): the names are a row that scrolls on a phone, and with Tint or Invert chosen the lit one
       stood cut at the edge or out of view. It is whole when the page opens and after a tap on a name, with a bit of the next name beside it.
       On a computer the names are a column that never scrolls, and this does nothing. */
    const litWhole = smooth => {
      const on = jump.querySelector(':scope > .on');
      if (!on || jump.scrollWidth <= jump.clientWidth + 1) return;
      const o = on.getBoundingClientRect(), r = jump.getBoundingClientRect(), PEEK = 24;
      const by = o.left < r.left + PEEK ? o.left - r.left - PEEK : (o.right > r.right - PEEK ? o.right - r.right + PEEK : 0);
      if (by) jump.scrollTo({ left: jump.scrollLeft + by, behavior: smooth ? 'smooth' : 'auto' });
    };
    cats.forEach(([name, modes]) => {
      const single = modes.length === 1, rule = pics.rule(name);
      const fg = el('div', 'blend-fg' + (activeCat === name ? ' cur' : '')); fg.dataset.fam = name;   // S70 IM2: .cur is the family a computer shows
      const gl = el('span', 'blend-gl', single ? '' : name);
      if (!single) gl.dataset.n = modes.length + ' modes';   // S70 IM2: the family's head on a computer says how many modes it holds
      fg.appendChild(gl);
      /* #1389 (2): every family has its head on a computer, Basic too ("1 mode"); a phone keeps its blank head over Normal (inspector.css
         hides .blend-gl1 there). #1389 (3): the head is not read, the group's name below says it once. Written after S70's lines above,
         which the lock keeps as they are, so they are not changed: they make the head, these finish it */
      const count = modes.length + (single ? ' mode' : ' modes');   // the family's group name says it too (#1389 (3), below)
      if (single) { gl.textContent = name; gl.classList.add('blend-gl1'); gl.dataset.n = count; }
      gl.setAttribute('aria-hidden', 'true');
      const gh = el('div', 'blend-gh'); fg.insertBefore(gh, gl); gh.appendChild(gl);   // #1333: a family's head, its name and its rule
      if (rule) {   // #1333: the layer the family mixes in, small, and its rule; a screen reader hears the rule as the group's name
        const say = el('span', 'blend-rule');
        if (rule[0]) say.appendChild(el('span', 'blend-rl', rule[0]));
        say.appendChild(document.createTextNode(rule[1]));
        gh.append(pics.mark(name), say);
      }
      /* #1389 (3): every family is a group named once, by its name and its count ("Deepen, 5 modes"), then its rule as before (#1333);
         the count drawn after the head has empty alt text (inspector.css), so it is not read a second time */
      fg.setAttribute('role', 'group'); fg.setAttribute('aria-label', name + ', ' + count + (rule ? ': ' + rule.join('') : ''));
      const row = el('div', 'blend-fgr');
      modes.forEach(([mode, label]) => {
        const b = el('button', 'blend-ff' + (cur === mode ? ' on' : '')), words = pics.words(mode);
        b.type = 'button'; b.dataset.mode = mode;
        b.setAttribute('role', 'option'); b.setAttribute('aria-selected', cur === mode ? 'true' : 'false');
        b.setAttribute('aria-label', words ? label + ', ' + words : label);
        b.appendChild(pics.tile(mode));
        /* S70 IM2 (round 3, IM-REC-dark-desk .mt): a computer draws a check badge on the chosen mode; a phone does not */
        if (cur === mode) { const ck = el('span', 'blend-ck'); ck.setAttribute('aria-hidden', 'true'); ck.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 12.5l4 4L18.5 7.5"/></svg>'; b.appendChild(ck); }
        b.appendChild(el('span', 'blend-fn', label));
        if (words) b.appendChild(el('span', 'blend-fw', words));
        b.addEventListener('click', () => {
          if (stencilRefused(layer, mode)) return;   // #1385 CM1
          layer.blendMode = mode; FM.requestRender(); FM.inspector.refresh(); commitH();
        });
        if (cur === mode) curBtn = b;
        row.appendChild(b);
      });
      fg.appendChild(row);
      strip.appendChild(fg);
      const j = el('button', activeCat === name ? 'on' : '', single ? modes[0][1] : name);
      j.type = 'button';
      /* S70 IM2 (IM-REC-dark-desk): on a computer the chosen family's name carries the mode in use under it, drawn from data-cur by
         tools/look/layout/inspector.css (so the pill's own words, which the phone shows, are unchanged) */
      const inUse = !single && modes.filter(m => m[0] === cur)[0];
      if (inUse) j.dataset.cur = inUse[1];
      /* the logger's check of 2d759f4d (must 3): the mode's name is its own element in the chip, so a narrow card lays it on a second
         line under the family's name rather than cutting it ("Brighten Sc…"); the phone's pill never shows it (inspector.css) */
      if (inUse) j.appendChild(el('span', 'blend-cur', inUse[1]));
      j.addEventListener('click', () => {
        [].forEach.call(jump.children, x => x.classList.toggle('on', x === j));
        [].forEach.call(strip.children, x => x.classList.toggle('cur', x === fg));   // S70 IM2: a computer shows this family's grid
        strip.scrollTo({ left: leftOf(fg), behavior: 'smooth' });
        litWhole(true);
      });
      jump.appendChild(j);
    });
    wrap.append(strip, jump);
    /* the chosen mode in view when the page opens (and after every pick, since a pick rebuilds the page): its family from the start, or
       as far on as shows the chosen one whole (on a phone Add, Linear Burn and the last of Punch were out of view right after the tap
       that picked them); and then the pictures that are not drawn yet, the ones in view first (#1333: never inside the tap that opens
       the page) */
    requestAnimationFrame(() => {
      if (curBtn && strip.isConnected && strip.clientWidth) {
        const start = leftOf(curBtn.closest('.blend-fg') || curBtn), whole = strip.scrollLeft + curBtn.getBoundingClientRect().right - strip.getBoundingClientRect().right + 8;
        strip.scrollLeft = Math.max(start, whole);
      }
      litWhole(false);
      pics.show(strip);
    });
    return wrap;
  }
  /* #1255 IS3 SPEEDOMETER (1255-PICKS.md 3.7: "Let's go with the speedometer version." and "it should just be the same on PC as it
     is on mobile"; boards inspector2/IS3-dark-phone, inspector3/IS3-{light-phone,dark-desk,light-desk}): under the new look, at
     every width, Speed is a half-dial on a LOG scale from MIN to MAX % (0.01x to 1000x: each tenfold step the same angle, so 1x
     sits where the eye expects it and 1000x is still reachable), a visible arc track filled up to the value, the ticks and the
     tenfold marks named, a needle, and the typed value inside the dial. Drag along the dial (the needle follows the finger's
     angle), turn the wheel on a computer (a twentieth of a tenfold step a notch), use the arrow keys, or type the number.
     `set` is today's own setter (the ramp-aware one the ruler used), called while dragging; `done` runs on release, as the
     ruler's release did. The drawing is the board's: a 350 x 150 view, its centre at 175, 138, the arc's radius 94. */
  const DIAL = { W: 350, H: 150, CX: 175, CY: 138, R: 94 };
  function dialPct(min, max, frac) { return Math.pow(10, Math.log10(min) + frac * (Math.log10(max) - Math.log10(min))); }
  function dialFrac(min, max, pct) { const v = Math.max(min, Math.min(max, pct)); return (Math.log10(v) - Math.log10(min)) / (Math.log10(max) - Math.log10(min)); }
  function speedDial(get, set, done, min, max) {
    const NS = 'http://www.w3.org/2000/svg', D = DIAL;
    const pt = (a, r) => [D.CX + r * Math.cos(a), D.CY - r * Math.sin(a)];
    const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
    const mk = (tag, cls, attrs) => { const n = document.createElementNS(NS, tag); if (cls) n.setAttribute('class', cls); Object.keys(attrs || {}).forEach(k => n.setAttribute(k, attrs[k])); return n; };
    const arc = (a) => { const s = pt(Math.PI, D.R), e = pt(a, D.R); return 'M' + f1(s[0]) + ' ' + f1(s[1]) + 'A' + D.R + ' ' + D.R + ' 0 0 1 ' + f1(e[0]) + ' ' + f1(e[1]); };
    const wrap = el('div', 'spd-dial');
    wrap.setAttribute('role', 'slider'); wrap.tabIndex = 0;
    wrap.setAttribute('aria-label', 'Speed %'); wrap.setAttribute('aria-valuemin', String(min)); wrap.setAttribute('aria-valuemax', String(max));
    const svg = mk('svg', 'spd-dial-svg', { viewBox: '0 0 ' + D.W + ' ' + D.H, 'aria-hidden': 'true' });
    svg.appendChild(mk('path', 'spd-dial-track', { d: arc(0) }));
    const fill = mk('path', 'spd-dial-fill', {});
    svg.appendChild(fill);
    for (let i = 0; i <= 50; i++) {   // ten ticks a tenfold step, a longer one on each step
      const a = Math.PI - i * Math.PI / 50, major = i % 10 === 0, p0 = pt(a, 101), p1 = pt(a, major ? 109 : 105);
      svg.appendChild(mk('path', major ? 'spd-dial-major' : 'spd-dial-minor', { d: 'M' + f1(p0[0]) + ' ' + f1(p0[1]) + 'L' + f1(p1[0]) + ' ' + f1(p1[1]) }));
    }
    const labels = [];
    const steps = Math.round(Math.log10(max) - Math.log10(min));
    for (let k = 0; k <= steps; k++) {
      const pct = min * Math.pow(10, k), a = Math.PI * (1 - k / steps), x = pct / 100;
      const word = (x >= 1 ? String(Math.round(x)) : String(+x.toFixed(2))) + '×';
      let p = pt(a, 120), anchor = 'middle';
      if (k === 0) { p = [D.CX - 120, D.CY + 4]; anchor = 'end'; } else if (k === steps) { p = [D.CX + 120, D.CY + 4]; anchor = 'start'; } else p = [p[0], p[1] + 4];
      const t = mk('text', 'spd-dial-label', { x: f1(p[0]), y: f1(p[1]), 'text-anchor': anchor });
      t.textContent = word; t._pct = pct;
      svg.appendChild(t); labels.push(t);
    }
    const needle = mk('path', 'spd-dial-needle', {}), hub = mk('circle', 'spd-dial-hub', { r: '3.5' });
    svg.append(needle, hub);
    wrap.appendChild(svg);
    const box = el('label', 'spd-dial-box');
    const input = el('input', 'spd-dial-val'); input.type = 'text'; input.inputMode = 'decimal'; input.setAttribute('aria-label', 'Type Speed %');
    box.append(input, el('span', 'spd-dial-unit', '%'));
    wrap.appendChild(box);
    const round = pct => pct >= 100 ? Math.round(pct) : (pct >= 10 ? Math.round(pct * 10) / 10 : Math.round(pct * 100) / 100);
    const paint = pct => {
      const a = Math.PI * (1 - dialFrac(min, max, pct)), n0 = pt(a, 47), n1 = pt(a, 86);
      fill.setAttribute('d', arc(a));
      needle.setAttribute('d', 'M' + f1(n0[0]) + ' ' + f1(n0[1]) + 'L' + f1(n1[0]) + ' ' + f1(n1[1]));
      hub.setAttribute('cx', f1(n0[0])); hub.setAttribute('cy', f1(n0[1]));
      let near = labels[0]; labels.forEach(t => { if (Math.abs(Math.log10(t._pct / pct)) < Math.abs(Math.log10(near._pct / pct))) near = t; });
      labels.forEach(t => t.classList.toggle('on', t === near));
      wrap.setAttribute('aria-valuenow', String(round(pct))); wrap.setAttribute('aria-valuetext', round(pct) + '%');
      if (document.activeElement !== input) input.value = String(round(pct));
    };
    const apply = pct => { const v = round(Math.max(min, Math.min(max, pct))); set(v); paint(v); };
    /* `done` rebuilds the page: a dial that had the keyboard hands it to the new one, so the arrow keys keep working */
    const fin = () => { const had = document.activeElement === wrap; done(); if (had) { const n = document.querySelector('#inspector .spd-dial'); if (n && n !== wrap) n.focus(); } };
    /* the finger's angle about the dial's centre, in the drawing's own units; below the centre line it holds the nearer end */
    const pctAt = e => {
      const r = svg.getBoundingClientRect(); if (!(r.width > 0)) return +get();
      const x = (e.clientX - r.left) * D.W / r.width, y = (e.clientY - r.top) * D.H / r.height;
      let a = Math.atan2(D.CY - y, x - D.CX); if (a < 0) a = x < D.CX ? Math.PI : 0;
      return dialPct(min, max, 1 - a / Math.PI);
    };
    let drag = null, wheelT = 0;
    svg.addEventListener('pointerdown', e => { drag = e.pointerId; try { svg.setPointerCapture(e.pointerId); } catch (_) {} apply(pctAt(e)); e.preventDefault(); });
    svg.addEventListener('pointermove', e => { if (drag === null || e.pointerId !== drag) return; apply(pctAt(e)); });
    const end = e => { if (drag === null || (e && e.pointerId !== drag)) return; drag = null; try { svg.releasePointerCapture(e.pointerId); } catch (_) {} done(); };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    const nudge = steps20 => apply(dialPct(min, max, dialFrac(min, max, +get()) + steps20 / (20 * steps)));
    wrap.addEventListener('wheel', e => { e.preventDefault(); nudge(e.deltaY > 0 ? -1 : 1); clearTimeout(wheelT); wheelT = setTimeout(done, 400); }, { passive: false });
    wrap.addEventListener('keydown', e => {
      if (e.target === input) return;
      const k = e.key, by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 20, PageDown: -20 }[k];
      if (by) { e.preventDefault(); nudge(by); fin(); }
      else if (k === 'Home' || k === 'End') { e.preventDefault(); apply(k === 'Home' ? min : max); fin(); }
    });
    const typed = () => { const v = parseFloat(String(input.value).replace(',', '.')); if (isFinite(v) && v > 0) { apply(v); done(); } else paint(+get()); };
    input.addEventListener('change', typed);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    paint(+get());
    wrap._sync = () => paint(+get());
    return wrap;
  }
  /* #1255 IV3 FADER (1255-PICKS.md 3.7: "I say let's go for IV3 for inspector volume."; on a computer Q18's default, IV3 too;
     boards inspector2/IV3-dark-phone, inspector3/IV3-{light-phone,dark-desk,light-desk}): under the new look the level is a
     tall fader, a window 196 px tall with a fixed needle across its middle and a tape of ticks behind it, its typed value over
     it. The tape is the board's: 98 px for 0 to 100 % and 700 px more for 100 to 1000 %, so every ordinary level has room and
     1000 % is still there, with a mark at 100 %. A finger pushed UP raises the level (the tape slides down under the needle),
     the wheel and the arrow keys step it, or type the number. `set` is today's own setter (the boost-aware one the ruler used),
     called while dragging; `done` keeps the step for undo, as the ruler's release did. */
  function volFader(get, set, done, min, max) {
    const MID = 97, LOW = 0.98, HIGH = 700 / 900;   // MID: the middle of the window's 194 px inside its hairline, where the needle is
    const posOf = v => v <= 100 ? v * LOW : 100 * LOW + (v - 100) * HIGH;
    const valOf = p => p <= 100 * LOW ? p / LOW : 100 + (p - 100 * LOW) / HIGH;
    const TOTAL = posOf(max);
    const wrap = el('div', 'vol-fader');
    const box = el('label', 'vol-fval');
    const input = el('input', 'vol-fval-in'); input.type = 'text'; input.inputMode = 'numeric'; input.setAttribute('aria-label', 'Type Volume');
    box.append(input, el('span', 'vol-fval-unit', '%'));
    const win = el('div', 'vol-vtp');
    win.setAttribute('role', 'slider'); win.tabIndex = 0; win.setAttribute('aria-orientation', 'vertical'); win.setAttribute('aria-label', 'Volume');
    win.setAttribute('aria-valuemin', String(min)); win.setAttribute('aria-valuemax', String(max));
    const tape = el('div', 'vol-tape'); tape.style.height = TOTAL + 'px';
    const mark = el('i', 'vol-lmh'); mark.style.top = (TOTAL - posOf(100)) + 'px';
    tape.appendChild(mark);
    win.append(tape, el('i', 'vol-ndh'));
    wrap.append(box, win);
    const clamp = v => Math.round(Math.max(min, Math.min(max, v)));
    const paint = v => {
      tape.style.transform = 'translateY(' + (MID - TOTAL + posOf(v)).toFixed(1) + 'px)';
      win.setAttribute('aria-valuenow', String(clamp(v))); win.setAttribute('aria-valuetext', clamp(v) + '%');
      if (document.activeElement !== input) input.value = String(clamp(v));
    };
    const apply = v => { const c = clamp(v); set(c); paint(c); };
    let drag = null, wheelT = 0;
    win.addEventListener('pointerdown', e => { drag = { id: e.pointerId, y0: e.clientY, p0: posOf(+get()) }; try { win.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
    win.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const p = drag.p0 + (drag.y0 - e.clientY);   // up is louder
      apply(valOf(Math.max(0, Math.min(TOTAL, p))));
    });
    const end = e => { if (!drag || (e && e.pointerId !== drag.id)) return; drag = null; try { win.releasePointerCapture(e.pointerId); } catch (_) {} done(); };
    win.addEventListener('pointerup', end); win.addEventListener('pointercancel', end);
    win.addEventListener('wheel', e => { e.preventDefault(); apply(valOf(Math.max(0, Math.min(TOTAL, posOf(+get()) - e.deltaY * 0.25)))); clearTimeout(wheelT); wheelT = setTimeout(done, 400); }, { passive: false });
    win.addEventListener('keydown', e => {
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
      if (by) { e.preventDefault(); apply(+get() + by); done(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); apply(e.key === 'Home' ? min : max); done(); }
    });
    input.addEventListener('change', () => { const v = parseFloat(String(input.value).replace(',', '.')); if (isFinite(v)) { apply(v); done(); } else paint(+get()); });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    paint(+get());
    wrap._sync = () => paint(+get());
    return wrap;
  }
  /* #1255 IA2r PICKER AND PAIR (Q5's recommended answer, which stands as his pick; 1255-PICKS.md 3.7: "each with the Width and
     Height link and no Stroke rows for closed shapes (Border & Shadow already edits the same stroke); lines, arcs, spirals and
     open paths keep one Thickness control"; boards inspector3/IA2r-dark-phone, IA-RECr-{light-phone,dark-desk,light-desk}).
     Under the new look, a parametric shape's Customise Shape is: the kinds as tiles, the picture shapes behind More; ONE size
     pair, W and H, with the LINK between them (rule 23: linked, either one scales both and keeps the proportions), and a 4th
     box beside them for an open shape's Thickness or a rectangle's Corner radius; and ONE ruler under the pair for the chosen
     box (today's setters, the ruler's own feel). Sides and Points stay today's rows. A closed shape has no Stroke rows here:
     Outline & Shadows edits that same stroke. Not in Simple; with the look off, today's.
     THE LINK IS THE PANEL'S, NOT THE LAYER'S: a module-level lock, the same mechanism as the clip's link (IK2, _szLock), so
     nothing new is stored in the project or sent to a friend editing with him. The page opens on the kind's own default each
     time it is built for a layer, or for a new kind of it (linked for the round and picture shapes, apart for a rectangle, a
     line and an arc), and a tap flips it for as long as the page stays on that layer and kind.
     s69 (2 Dec, the reviewer's list, to match his boards IA2r-dark-phone and IA-RECr-*): the kinds are TILES, each its drawing
     over its name, the board's own drawings: Rectangle, Ellipse, Line, Arc, Polygon, Star, Pie, Semicircle and Ring, then More
     (the picture shapes, as today's list names them). On a phone one row that scrolls sideways; on a computer the 5 x 2 grid
     under a small SHAPE label, the pair under a SIZE label (tools/look/layout/inspector.css). ONE ruler straight under the
     pair and no labelled value row over it (it only said the box's number again): it drives the chosen box, or W and H
     together, keeping their proportions, while they are linked. A tap on the chosen box types its number, so the typed
     value of today's rows is still there. A rectangle's Corner radius is the pair's 4th box on that same ruler (its own row
     and second ruler are gone), as an open shape's Thickness is; Sides and Points stay today's rows. */
  const SHP_KINDS = [
    ['rect', 'Rectangle', '<rect x="4" y="6.5" width="16" height="11" rx="1.5"/>'], ['ellipse', 'Ellipse', '<ellipse cx="12" cy="12" rx="8.2" ry="6.4"/>'],
    ['line', 'Line', '<path d="M5 18.5 19 5.5"/>'], ['arc', 'Arc', '<path d="M4.5 16.5a8.5 8.5 0 0 1 15 0"/>'],
    ['polygon', 'Polygon', '<path d="M12 4 19.8 9.7 16.8 19H7.2L4.2 9.7z"/>'], ['star', 'Star', '<path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.7l-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/>'],
    ['pie', 'Pie', '<path d="M12 4a8 8 0 1 1-8 8h8z"/>'], ['semicircle', 'Semicircle', '<path d="M4 15.5a8 8 0 0 1 16 0z"/>'],
    ['ring', 'Ring', '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.8"/>']];
  const SHP_MORE = '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>';
  const SHP_THK = '<path d="M4 7h16" stroke-width="1.2"/><path d="M4 12h16" stroke-width="2"/><path d="M4 17.5h16" stroke-width="3"/>';
  const SHP_RAD = '<path d="M5 20v-9a6 6 0 0 1 6-6h9"/><path d="M5 5h.01" stroke-width="2.4"/>';
  const shpSvg = (inner, sw) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.6) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  const SHP_LINKED = ['ellipse', 'polygon', 'star', 'ring', 'pie', 'semicircle'];
  let _shpSel = 'w', _shpLock = false, _shpLockFor = '';
  function shapeLinked(layer) {
    const key = layer.id + '|' + layer.shape;
    if (_shpLockFor !== key) { _shpLockFor = key; _shpLock = SHP_LINKED.indexOf(layer.shape) >= 0 || !!(FM.SHAPE_POLYS && FM.SHAPE_POLYS[layer.shape]); }
    return _shpLock;
  }
  function shapeIA2rOn() { return !(FM.editor && FM.editor.isSimple && FM.editor.isSimple()) && !!(FM.newLook && FM.newLook.on && FM.newLook.on()); }
  /* #1255 S70 (the logger's check of aae1bdbe, must-fix 2, the fixed-name rule): a long kind's name carries a soft hyphen where it
     may break, so on the narrowest card (Semicircle ran past its 44 px tile at 900) it takes two lines, Semi- over circle, rather
     than being cut; where it fits it is one line and the hyphen is not drawn. The name's own words are unchanged. */
  const SHP_SHY = { Rectangle: 'Rect­angle', Ellipse: 'El­lipse', Polygon: 'Poly­gon', Semicircle: 'Semi­circle', Squircle: 'Squir­cle',
    Triangle: 'Tri­angle', Hexagon: 'Hexa­gon', Pentagon: 'Penta­gon', Diamond: 'Dia­mond' };
  const shpShy = w => (Object.prototype.hasOwnProperty.call(SHP_SHY, w) ? SHP_SHY[w] : w);
  function shapeIA2r(layer, body) {
    const P = FM.scene.project;
    const pick = k => { if (!k || layer.shape === k) return; layer.shape = k; FM.requestRender(); FM.inspector.refresh(); commitH(); };
    body.appendChild(el('div', 'shp-lbl', 'Shape'));   // IA-RECr's SHAPE and SIZE labels: drawn on a computer only
    const strip = el('div', 'shp-strip'); strip.setAttribute('role', 'radiogroup'); strip.setAttribute('aria-label', 'Shape');
    SHP_KINDS.forEach(s => {
      const on = layer.shape === s[0];
      const b = el('button', 'shp-tile' + (on ? ' on' : '')); b.type = 'button'; b.dataset.shape = s[0];
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.innerHTML = shpSvg(s[2]);
      b.appendChild(el('span', 'shp-tile-name', shpShy(s[1])));
      b.addEventListener('click', () => pick(s[0]));
      strip.appendChild(b);
    });
    /* More: the picture shapes, named as the Add menu names them (today's list behind it); while one of them is the shape, the
       tile is the chosen one and says which, as today's More said it */
    const rest = Object.keys(FM.SHAPE_POLYS || {}).map(k => [k, FM.addMenu && FM.addMenu.shapeLabel ? FM.addMenu.shapeLabel(k) : k.charAt(0).toUpperCase() + k.slice(1)]);
    const mine = rest.filter(p => p[0] === layer.shape)[0];
    const more = el('label', 'shp-tile shp-more' + (mine ? ' on' : ''));
    more.innerHTML = shpSvg(SHP_MORE);
    more.appendChild(el('span', 'shp-tile-name', mine ? shpShy(mine[1]) : 'More'));
    const sel = document.createElement('select'); sel.setAttribute('aria-label', 'More shapes');
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'More'; sel.appendChild(o0);
    rest.forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === layer.shape) o.selected = true; sel.appendChild(o); });
    if (!mine) o0.selected = true;
    sel.addEventListener('change', () => pick(sel.value));
    more.appendChild(sel);
    strip.appendChild(more);
    body.appendChild(strip);
    /* on a phone the row scrolls, and a pick rebuilds the page with the row at its start: bring the chosen tile back into view */
    requestAnimationFrame(() => {
      const on = strip.querySelector('.shp-tile.on');
      if (!on || !strip.isConnected || !(strip.scrollWidth > strip.clientWidth + 1)) return;
      const r = on.getBoundingClientRect(), s = strip.getBoundingClientRect();
      if (r.right > s.right) strip.scrollLeft += r.right - s.right + 12;
    });

    const open = isOpenStroke(layer);
    if (!layer.stroke) layer.stroke = { enabled: false, width: 8, color: '#ffffff' };
    const stk = layer.stroke, linked = shapeLinked(layer);
    const fourth = open ? 't' : layer.shape === 'rect' ? 'r' : '';   // the pair's 4th box: an open shape's Thickness, a rectangle's Corner radius
    const chosen = ((_shpSel === 't' || _shpSel === 'r') && _shpSel !== fourth) ? 'w' : _shpSel;
    const both = linked && (chosen === 'w' || chosen === 'h');   // linked, the one ruler drives W and H together
    const isOn = k => k === chosen || (both && (k === 'w' || k === 'h'));
    const ratio = (layer.shapeW > 0 && layer.shapeH > 0) ? layer.shapeH / layer.shapeW : 1;   // held for this page: it is built again on every refresh
    const vals = {};
    const radOf = () => layer.cornerRadius || 0;
    /* S71l (#1290): every box says the tenth its number keeps, in the words the ruler's hand has for it: a slow drag's, a typed one, a linked pair's
       other side. Rounded to a whole pixel, the box said another number than the shape had, and typing began from that one */
    const tenth = v => String(+(+v || 0).toFixed(1));
    const syncBoxes = () => {
      if (vals.w) vals.w.firstChild.nodeValue = tenth(layer.shapeW);
      if (vals.h) vals.h.firstChild.nodeValue = tenth(layer.shapeH);
      if (vals.t) vals.t.firstChild.nodeValue = tenth(FM.evalProp(stk.width, FM.time));
      if (vals.r) vals.r.firstChild.nodeValue = tenth(radOf());
    };
    const setW = v => { layer.shapeW = Math.max(2, v); if (linked) layer.shapeH = Math.max(2, layer.shapeW * ratio); syncBoxes(); if (FM.canvasEdit) FM.canvasEdit.update(); };
    const setH = v => { layer.shapeH = Math.max(2, v); if (linked) layer.shapeW = Math.max(2, layer.shapeH / ratio); syncBoxes(); if (FM.canvasEdit) FM.canvasEdit.update(); };
    const setT = v => { FM.setProp(stk, 'width', Math.max(1, v), FM.time); syncBoxes(); };
    const setR = v => { layer.cornerRadius = Math.max(0, v); syncBoxes(); };   // today's Corner radius row's setter
    const SPEC = {
      w: { name: 'Width', read: () => layer.shapeW, set: setW, min: 4, max: Math.max(200, P.width) },
      h: { name: 'Height', read: () => layer.shapeH, set: setH, min: 4, max: Math.max(200, P.height) },
      t: { name: 'Thickness', read: () => FM.evalProp(stk.width, FM.time), set: setT, min: 1, max: 60 },
      r: { name: 'Corner radius', read: radOf, set: setR, min: 0, max: Math.max(1, Math.round(Math.min(layer.shapeW, layer.shapeH) / 2)) },
    };
    /* the chosen box types: a tap on it (on either box of a linked pair) gives the button way to a field of the same size, which
       sets the number through the same setter as the ruler, keeps the step for undo and rebuilds the page; Escape or leaving it
       untouched puts the button back */
    const typeIn = (b, key, unit) => {
      const S = SPEC[key], lab = el('label', b.className + ' shp-typing');
      lab.dataset.k = key;
      lab.appendChild(b.firstChild);   // its letter, or its drawing
      const inp = el('input', 'shp-box-in'); inp.type = 'text'; inp.setAttribute('aria-label', 'Type the ' + S.name.toLowerCase());
      typeInBox(inp, S.min);
      const was = inp.value = tenth(S.read());
      lab.appendChild(inp);
      if (unit) lab.appendChild(el('small', 'shp-box-unit', unit));
      b.replaceWith(lab);
      let done = false;
      const fin = ok => {
        if (done) return;
        done = true;
        const v = parseFloat(String(inp.value).replace(',', '.'));
        if (ok && inp.value !== was && isFinite(v)) { S.set(Math.max(S.min, Math.min(S.max, v))); FM.requestRender(); commitH(); }   // S71l: Enter on the number as it stood keeps all of it (a linked side has more decimals than the box) and is no step
        FM.inspector.refresh();
      };
      inp.addEventListener('change', () => fin(true));
      inp.addEventListener('blur', () => fin(false));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); fin(false); } });
      inp.focus();
    };
    const pair = el('div', 'shp-pair' + (linked ? ' linked' : ''));
    const box = (key, letter, unit, icon) => {
      const S = SPEC[key], on = isOn(key);
      const b = el('button', 'shp-box' + (on ? ' on' : '')); b.type = 'button'; b.dataset.k = key;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.title = on ? 'Type the ' + S.name.toLowerCase() : S.name + ' on the ruler';
      const tag = el('b', null, letter); if (icon) { tag.innerHTML = shpSvg(icon); b.setAttribute('aria-label', S.name); }
      b.appendChild(tag);
      const s = el('span', 'shp-box-val', tenth(S.read())); if (unit) s.appendChild(el('small', null, unit));
      vals[key] = s; b.appendChild(s);
      b.addEventListener('click', () => { if (on) typeIn(b, key, unit); else { _shpSel = key; FM.inspector.refresh(); } });
      return b;
    };
    pair.appendChild(box('w', 'W'));
    const lk = el('button', 'shp-link' + (linked ? ' on' : '')); lk.type = 'button'; lk.innerHTML = frameLinkIcon(linked, MT_ICONS.link);   // S70: broken chain while unlinked
    lk.setAttribute('aria-pressed', linked ? 'true' : 'false'); lk.setAttribute('aria-label', linked ? 'Width and height linked' : 'Link width and height');
    lk.addEventListener('click', () => { _shpLock = !linked; FM.inspector.refresh(); });   // the panel's lock: nothing in the project changes, so no undo step
    pair.appendChild(lk);
    pair.appendChild(box('h', 'H'));
    if (fourth === 't') pair.appendChild(box('t', '', 'px', SHP_THK)).classList.add('shp-thk');
    else if (fourth === 'r') pair.appendChild(box('r', '', 'px', SHP_RAD)).classList.add('shp-rad');
    body.appendChild(el('div', 'shp-lbl', 'Size'));
    body.appendChild(pair);
    /* ONE ruler straight under the pair, and no labelled row over it: the chosen box's, or W and H together while they are linked
       (the chosen one drives, the other keeps the ratio) */
    const R = SPEC[chosen] || SPEC.w;
    const ruler = el('div', 'shp-ruler'); ruler.dataset.k = both ? 'wh' : chosen;
    ruler.setAttribute('role', 'group'); ruler.setAttribute('aria-label', both ? 'Width and height together' : R.name);
    ruler.appendChild(tickStrip({ min: R.min, max: R.max, step: 1, unit: '', dflt: null, q: 0, read: () => +R.read() || 0,
      apply: v => { R.set(v); FM.requestRender(); }, release: () => { commitH(); } }));
    /* #1290: under the look the ruler has prototype v2's hand (rulerV2Strip; nothing with the look off): a slow drag lands on a tenth of a
       pixel, which the chosen box shows; a double-click (a second quick tap on a phone) types in the chosen box, as a tap on it does */
    rulerV2Strip(ruler.lastChild, null, { label: both ? 'Width and height together' : R.name, unit: 'px', suffix: '',
      show: (v, words) => { const s = vals[chosen]; if (s && s.firstChild) s.firstChild.nodeValue = words; },
      type: () => { const b = pair.querySelector('.shp-box.on[data-k="' + chosen + '"]'); if (b) b.click(); } });
    body.appendChild(ruler);
    if (layer.shape === 'polygon' || layer.shape === 'star') body.appendChild(rangeRow(layer.shape === 'star' ? 'Points' : 'Sides', () => layer.sides || 5, v => { layer.sides = Math.max(3, Math.round(v)); }, 3, 12, 1));
  }
  /* #1255 IF2 / IU2 RECENTS IN REACH: the row of recent effects under Add Effect (visual) or Add Audio Effect, drawn by
     effectsSection and audioFxSection under the new look while the layer has none of that kind. Each tile is its picture
     (the browser's own), its name, and a tap that adds it through the browser's one add path. */
  function fxRecents(ids, labelOf, picOf, addOne) {
    const rec = el('div', 'fx-recents');
    rec.appendChild(el('div', 'fx-recents-head', 'Recents'));
    const row = el('div', 'fx-recents-row');
    ids.forEach(id => {
      const b = el('button', 'fx-recent'); b.type = 'button'; b.title = 'Add ' + labelOf(id); b.dataset.fx = id;
      const pic = picOf(id); if (pic) b.appendChild(pic);
      b.appendChild(el('span', 'fx-recent-name', labelOf(id)));
      b.addEventListener('click', () => addOne(id));
      row.appendChild(b);
    });
    rec.appendChild(row);
    return rec;
  }
  function keyframeName(button, label, read) {
    button._fmKeyframeName = () => {
      const props = [].concat(read()), animated = props.some(p => FM.isAnimated(p)), here = props.some(p => FM.hasKeyframeAt(p, FM.time));
      const name = here ? 'Remove ' + label + ' keyframe' : animated ? 'Add ' + label + ' keyframe at playhead' : 'Animate ' + label;
      if (button.getAttribute('aria-label') !== name) button.setAttribute('aria-label', name);
    };
    button._fmKeyframeName();
  }

  function section(title) { const s = el('div', 'insp-section'); s.appendChild(el('h4', null, title)); return s; }

  function transformRow(layer, key, label, opts) {
    opts = opts || {};
    const p = layer.transform[key];
    const wrap = el('div', 'prop-wrap');
    const row = el('div', 'prop-row');
    row.appendChild(el('label', null, label));
    const input = document.createElement('input');
    input.type = 'number';
    input.step = opts.step != null ? opts.step : 1;
    input.value = round(FM.evalProp(p, FM.time), opts.dp != null ? opts.dp : 2);
    let range = null;
    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      if (isNaN(v)) return;
      FM.setTransform(layer, key, v, FM.time);
      if (range) range.value = v;
      FM.requestRender();
      FM.timeline.updatePlayhead();
    });
    input.addEventListener('change', () => { commitH(); if (FM.isAnimated(p)) { FM.timeline.rebuild(); FM.inspector.refresh(); } });   // show the new kf-dot/diamond
    row.appendChild(input);
    const animated = FM.isAnimated(p);
    const onHere = FM.hasKeyframeAt(p, FM.time);
    const kf = el('button', 'kf-btn' + (animated ? ' active' : '') + (onHere ? ' here' : ''), '◆');
    keyframeName(kf, label, () => layer.transform[key]);
    kf.title = animated ? 'Keyframe at playhead (click to remove)' : 'Animate this property: adds a keyframe at the playhead';
    kf.addEventListener('click', () => {
      FM.toggleKeyframe(layer, key, FM.time);
      FM.inspector.refresh();
      FM.requestRender();
      commitH();
    });
    row.appendChild(kf);
    /* ⚠️ THE CURVE, BESIDE THE DIAMOND (queue 557). Ezra: *"Opacity slider doesn't have graphing
       options"* — his shot shows Opacity with a ◆ and no curve, while an effect's Amount row has both.
       The easing editor was already wired to Move & Transform, Volume, Speed, Crop and every effect
       param; opacity was simply never given the door. Same `buildEasingEditorFor` those four use, so
       there is no second editor to keep in step — see the `_opaEasing` branch in the view switch.
       ⚠️ ONLY WHEN IT IS ANIMATED. A curve button on a property with no keyframes opens an editor with
       nothing to edit, which is the "control that does nothing" complaint from queue 529. It appears
       with the first keyframe, exactly like the timeline's own curve affordances. */
    /* ⚠️ DIMMED, NOT ABSENT — queue 601, and he reported this a SECOND time because of it.
       Ezra, now: *"You seemingly forgot to add graphing to the opacity setting."* He had not: queue 557
       added it, and the note above records the deliberate choice to show it **only once the property is
       animated**, so it could never open an editor with nothing in it (queue 529's "control that does
       nothing").
       **That decision was right and its DELIVERY was wrong.** Hidden and missing look identical, so a
       property he had not keyframed yet read as one that had been forgotten — and he reported it again.
       ⚠️ **The app already had the idiom for exactly this, a few hundred lines away:** the crop rail
       writes `'mt-ease' + (cropReady ? '' : ' mt-dim')` — the button stays, greyed, saying what it needs.
       So: present always, DISABLED until there is a keyframe, and the tooltip says why. It cannot open an
       empty editor (it is disabled) and it cannot read as forgotten (it is there).
       **Fifth time this session the app knew something and did not say it** — #572, #578, #595, #598. */
    if (opts.ease && FM.buildEasingEditorFor) {
      const ready = FM.isAnimated(p);
      const eb = el('button', 'kf-btn kf-ease-btn' + (ready ? '' : ' mt-dim'));
      eb.innerHTML = (typeof MT_ICONS !== 'undefined' && MT_ICONS.ease) ? MT_ICONS.ease : '∿';
      eb.disabled = !ready;
      eb.title = ready ? (label + ' easing curve')
                       : (label + ' easing curve. Add a keyframe (◆) first, then this shapes how it moves between them');
      if (ready) eb.addEventListener('click', () => { FM._opaEasing = { key: key, label: label }; FM.inspector.refresh(); });
      row.appendChild(eb);
    }
    wrap.appendChild(row);
    if (opts.slider) {
      const sr = el('div', 'prop-slider');
      range = document.createElement('input');
      range.type = 'range';
      range.min = opts.slider.min; range.max = opts.slider.max; range.step = opts.slider.step || 0.01;
      range.value = FM.evalProp(p, FM.time);
      range.addEventListener('input', () => {
        const v = parseFloat(range.value);
        FM.setTransform(layer, key, v, FM.time);
        input.value = round(v, opts.dp != null ? opts.dp : 2);
        FM.requestRender();
      });
      range.addEventListener('change', () => { commitH(); if (FM.isAnimated(p)) { FM.timeline.rebuild(); FM.inspector.refresh(); } });   // show the new kf-dot/diamond
      sr.appendChild(range);
      wrap.appendChild(sr);
    }
    return wrap;
  }

  function textRow(label, value, onChange, type) {
    const row = el('div', 'prop-row');
    row.appendChild(el('label', null, label));
    const input = document.createElement('input');
    input.type = type || 'text';
    input.value = value;
    input.addEventListener('input', () => onChange(input.value));
    input.addEventListener('change', commitH);
    row.appendChild(input);
    return row;
  }

  function selectRow(label, value, options, onChange) {
    const row = el('div', 'prop-row');
    row.appendChild(el('label', null, label));
    const sel = document.createElement('select');
    options.forEach(o => {
      const opt = document.createElement('option');
      opt.value = o; opt.textContent = o;
      if (o === value) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', () => { onChange(sel.value); commitH(); });
    row.appendChild(sel);
    return row;
  }

  /* ═══ BORDER & SHADOW: PREVIEW TILES (queue 610) ══════════════════════════════════════════════
   * Ezra, and it was a REPEAT of an earlier ask: *"You still haven't re designed the border and shadow
   * section to look better instead of the simple tick boxes as it is"*. He was right — in an app that
   * is glassy numbered cards everywhere else, that panel was five bare checkboxes and plain text, and
   * it looked like a debug form.
   * Options were drawn at 380px and sent (#545); **he picked A, the preview tiles**, on 28 Aug.
   * 🔑 IT FIXES A SECOND PROBLEM HE DID NOT NAME. "Trim path" and "Repeater" are not words that explain
   * themselves, and a checkbox cannot teach you what it does. Each tile draws the thing: a stroked
   * outline, a stroke that stops half way, a dashed one, an offset dark copy, three stepped copies. You
   * can see what it is before you turn it on.
   * The art is inline SVG on `currentColor`, so the ON state colours the picture as well as the frame
   * without a second asset or a second copy of the shape. */
  const BS_ART = {
    outline:  '<svg viewBox="0 0 44 28" aria-hidden="true"><rect x="7.5" y="5.5" width="29" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    trim:     '<svg viewBox="0 0 44 28" aria-hidden="true"><rect x="7.5" y="5.5" width="29" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="52 100" stroke-linecap="round"/></svg>',
    dashes:   '<svg viewBox="0 0 44 28" aria-hidden="true"><rect x="7.5" y="5.5" width="29" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="5 4.5" stroke-linecap="round"/></svg>',
    shadow:   '<svg viewBox="0 0 44 28" aria-hidden="true"><rect x="12" y="9" width="26" height="16" rx="4" fill="currentColor" opacity=".32"/><rect x="6.5" y="4.5" width="26" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
    /* ⚠️ THE COPIES ARE SPREAD, and that is not a nicety. At 44x28 three rects six pixels apart
       overlap so heavily they read as one striped box — it looked like a battery in the first render.
       Stepping them diagonally with clear air between is what makes "three copies of the same thing"
       legible at the size it actually ships at, which is the whole argument for picture tiles. */
    repeater: '<svg viewBox="0 0 44 28" aria-hidden="true"><rect x="24" y="4.5" width="15" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9" opacity=".34"/><rect x="15" y="8.5" width="15" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9" opacity=".62"/><rect x="6" y="12.5" width="15" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>'
  };
  /* A BUTTON, not a label+checkbox. The whole tile is the target — on a phone a 44px-square tile is a
     far easier thing to hit than a 15px box, and `aria-pressed` keeps it a toggle for a screen reader
     rather than an unlabelled button. */
  /* #1243 F7: A TILE OPENS ITS FEATURE'S PAGE now, and no longer toggles it ("when you actually press on one it opens up that
     menu and then has a back button"); the page's own switch turns it on. The lit dot (.on) still says which are on, and the
     label says it too, since the tile is no longer a pressed/unpressed toggle. */
  function bsTile(kind, label, on, onOpen, wide) {
    const t = el('button', 'bs-tile' + (on ? ' on' : '') + (wide ? ' bs-wide' : ''));
    t.type = 'button';
    t.dataset.kind = kind;
    t.setAttribute('aria-label', label + (on ? ', on' : ', off'));
    const art = el('span', 'bs-art'); art.innerHTML = BS_ART[kind] || '';
    t.appendChild(art);
    t.appendChild(el('span', 'bs-name', label));
    t.appendChild(el('span', 'bs-dot'));
    t.addEventListener('click', () => onOpen());
    return t;
  }

  function checkRow(label, checked, onChange, ico) {
    const row = el('label', 'chk-row');
    const c = document.createElement('input');
    c.type = 'checkbox'; c.checked = checked;
    c.addEventListener('change', () => { onChange(c.checked); commitH(); });
    row.appendChild(c);
    /* #1255 S70 (the inspector frame): under the look the row is the boards' toggle, its drawing (where the boards draw one), its
       words and the switch; with the look off it is today's checkbox and text to the node */
    if (frameLook()) {
      row.classList.add('chk-look');   // role=switch is given only inside the inspector, by frameToggles() after the page is built
      if (ico && FRAME_ICO[ico]) row.insertAdjacentHTML('afterbegin', FRAME_ICO[ico]);
      row.appendChild(el('span', 'chk-tx', label));
    } else row.appendChild(document.createTextNode(label));
    return row;
  }
  /* #1255 S70 (the logger's answers): role=switch ONLY inside the inspector; and in any ONE list of toggles the rows line up, all
     with their drawings or none: a list that would mix gives each row without one a MATCHING 20 px line drawing of its own (in a
     22 px box, so the words still start on one line). Speed's pair keeps its drawings. Fixed strings only. */
  const CHK_LINE = function (d) { return '<svg class="chk-ic chk-ic-s" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  /* THE APP'S ONE REPEAT SIGN (the logger's check of 2d759f4d, must 2), as IE-REC draws it: a top arrow pointing right with its head
     at the top right, a bottom arrow pointing left with its head at the bottom left. The easing page's Loop button draws it
     (js/graph-editor.js) and so do the toggles' Loop and Loop playback, so the app says "loop" one way. */
  FM.REPEAT_ICO = '<path d="M16.5 4l2.5 2.5L16.5 9"/><path d="M19 6.5H9A4.5 4.5 0 0 0 4.5 11v.5"/><path d="M7.5 20 5 17.5 7.5 15"/><path d="M5 17.5h10a4.5 4.5 0 0 0 4.5-4.5v-.5"/>';
  const CHK_ICO = {
    'Invert': CHK_LINE('<circle cx="12" cy="12" r="7.5"/><path d="M12 4.5v15"/>'),
    'Gradient fill': CHK_LINE('<rect x="4.5" y="4.5" width="15" height="15" rx="2"/><path d="M4.5 15.5 15.5 4.5M8.5 19.5l11-11"/>'),
    'Keep voice': CHK_LINE('<rect x="9.5" y="4" width="5" height="10" rx="2.5"/><path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3"/>'),
    'Caption background': CHK_LINE('<rect x="3.5" y="6.5" width="17" height="11" rx="2"/><path d="M7 11h6M7 14h10"/>'),
    'Motion blur': CHK_LINE('<circle cx="15" cy="12" r="4.5"/><path d="M3.5 9h5M3.5 12h4M3.5 15h5"/>'),
    'Focus blur': CHK_LINE('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="2 2.6"/>'),
    'Fog': CHK_LINE('<path d="M4 9c2-1.5 4-1.5 6 0s4 1.5 6 0 3-1 4-.5M4 14c2-1.5 4-1.5 6 0s4 1.5 6 0 3-1 4-.5"/>'),
    'Stroke': CHK_LINE('<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="8.5" y="8.5" width="7" height="7" rx="1"/>'),
    /* the logger's check of 7931ee1a (change 4): a loop is the repeat sign, never a little switch beside the real one (since the
       check of 2d759f4d, must 2, the app's one repeat sign above); and a name with no drawing of its own gets a plain bullet: not a
       switch either, and not a four-point star, which is the assistant's own mark (js/ai-chat.js) */
    'Loop': CHK_LINE(FM.REPEAT_ICO),
    'Loop playback': CHK_LINE(FM.REPEAT_ICO),
    _: CHK_LINE('<path d="M12 9.6a2.4 2.4 0 1 1 0 4.8a2.4 2.4 0 1 1 0-4.8z" fill="currentColor"/>')
  };
  function frameToggles(root) {
    if (!root || !frameLook()) return;
    const rows = Array.from(root.querySelectorAll('.chk-row.chk-look'));
    /* the switch's role only for a row that sits inside the inspector itself, whatever box this pass is handed */
    rows.forEach(r => { const c = r.querySelector(':scope > input[type=checkbox]'); if (c && r.closest('#inspector')) c.setAttribute('role', 'switch'); });
    new Set(rows.map(r => r.parentElement)).forEach(list => {
      if (!list) return;
      const one = Array.from(list.children).filter(r => r.classList.contains('chk-row') && r.classList.contains('chk-look'));
      const drawn = one.filter(r => r.querySelector(':scope > .chk-ic')).length;
      if (!drawn || drawn === one.length) return;
      one.forEach(r => {
        if (r.querySelector(':scope > .chk-ic')) return;
        const tx = r.querySelector(':scope > .chk-tx'), k = tx ? String(tx.textContent || '') : '';
        r.insertAdjacentHTML('afterbegin', Object.prototype.hasOwnProperty.call(CHK_ICO, k) && k !== '_' ? CHK_ICO[k] : CHK_ICO._);
      });
    });
  }

  /* #1255 S70 B, THE PC FULL-HEIGHT PANEL (the logger's answer B: option 1; PICKS line 458, MO1r-desk "the panel slides in on the left
     and the picture slides right to stay centred"; boards inspector3/IS3-dark-desk with a layer chosen, pcfull PCF with nothing
     chosen). Under the look on a computer (701 px and up, not in Simple), while a layer is chosen the inspector is the full-height panel
     on the left at the shared column's width (--ipf-w: 400 at 1440, 365 at 1280, 300 at 701 to 983) and the stage stands beside it;
     with nothing chosen the column is the Add panel's, as before. The timeline's column starts where the panel ends either way, so
     the timeline never moves (tools/look/layout/inspector.css).
     ONE STEP, then MO1's slide, as the effects browser's (js/fx-browser.js b4r): the class goes on or off, the canvas is re-fit for
     its new box in the same task (FM.resizeCanvas, the selection box, the transport row's band) and its pan and zoom are put back
     (MO1 note 3), then the panel slides in from the left and the stage by half the room it lost, 320 ms ease-out, two transforms
     that are gone at their end (reduced motion or a hidden page: the step alone). Three conditions (the logger):
       - only nothing <-> something moves: layer to layer the class stays and nothing is re-fit;
       - never under a press: a choice made by a press ON THE STAGE (#main) waits for the release, so a press-and-drag is never pulled
         away from the pointer (the step runs a task after the release, when the drag's own handlers are done);
       - the pan and zoom are kept through the move. */
  const FULL_MS = 320, FULL_EASE = 'cubic-bezier(.2,.8,.2,1)';
  let _fullOn = false, _fullWant = null, _fullPress = false, _fullAnims = [], _fullDeferred = false, _fullGhost = null, _fullGhostLive = null;
  function fullWanted() {
    if (!frameLook()) return false;
    if (FM.editor && FM.editor.isSimple && FM.editor.isSimple()) return false;
    if (window.matchMedia && !window.matchMedia('(min-width: 701px)').matches) return false;
    return !!document.getElementById('app');
  }
  function fullCalm() { return document.hidden || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  /* THE LOGGER'S CHECK OF aae1bdbe, must-fix 7: a deselect is the reverse of a select. The card's page is gone the moment the
     inspector builds the ADD card into the same panel, so the card leaving is drawn by its likeness, taken just before that build:
     a copy of the panel (its ids kept so the look's rules still draw it as the card: #inspector-panel.insp-full-ghost, after the real
     one in the page, so every lookup still finds the real one; inert, unseen by a screen reader, nothing in it can be pressed),
     laid where the card was, that slides out left in the same 320 ms ease as the picture, while the ADD card fades in under it.
     It is gone at its move's end, or at once when a move is cut short. The likeness is taken once per deselect: a second build in
     the same burst (the selection's own refresh, then refreshAll's) would find the ADD card already in the panel. */
  function fullGhostDrop() { const g = _fullGhost; _fullGhost = null; if (g && g.parentNode) g.parentNode.removeChild(g); }          // a likeness taken, not yet moving
  function fullGhostLiveDrop() { const g = _fullGhostLive; _fullGhostLive = null; if (g && g.parentNode) g.parentNode.removeChild(g); }   // the one sliding out
  function fullGhostTake(panel) {
    if (_fullGhost || !panel || fullCalm()) return;
    const r = panel.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    const g = panel.cloneNode(true);
    g.classList.add('insp-full-ghost'); g.setAttribute('aria-hidden', 'true'); g.inert = true;
    g.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;right:auto;bottom:auto;z-index:9;pointer-events:none;';
    /* a copy carries a field's first value, not what it holds now (row 1's name), nor where the page was scrolled: both put back */
    const fi = panel.querySelectorAll('input, textarea'), fo = g.querySelectorAll('input, textarea');
    fo.forEach((d, i) => { if (fi[i]) d.value = fi[i].value; });
    /* nor what a canvas holds (a copy is blank, so Customise Shape's whole clip slid out black, and #1333's Mixing pictures as empty boxes): each is drawn into its copy, paired in
       page order; one with no size is passed over, and one that cannot be drawn stays blank */
    const ci = panel.querySelectorAll('canvas'), co = g.querySelectorAll('canvas');
    co.forEach((d, i) => { const s = ci[i]; if (!s || !(s.width > 0 && s.height > 0)) return; try { const x = d.getContext('2d'); if (x) x.drawImage(s, 0, 0); } catch (e) {} });
    const si = panel.querySelector('#inspector'); g._fmScroll = si ? si.scrollTop : 0;
    _fullGhost = g;
  }
  function fullStop() { const a = _fullAnims; _fullAnims = []; a.forEach(x => { try { x.cancel(); } catch (e) {} }); fullGhostLiveDrop(); }
  function fullSlide(on, dw, dr) {   // dw: the room #app's margin gained; dr: what the picture's own room beside the ADD card gained (#1305)
    const panel = document.getElementById('inspector-panel'), main = document.getElementById('main');
    if (!dw || fullCalm()) { fullGhostDrop(); return; }
    const o = { duration: FULL_MS, easing: FULL_EASE };
    if (on && panel && panel.animate) { const a = panel.animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], o); a.id = 'insp-full-panel'; _fullAnims.push(a); }
    if (!on && _fullGhost && _fullGhost.animate) {
      /* the reverse: the card's likeness slides out left by its own width and its 12 px inset, and the ADD card fades in */
      const g = _fullGhost; _fullGhost = null; _fullGhostLive = g; document.body.appendChild(g);
      const gi = g.querySelector('#inspector'); if (gi && g._fmScroll) gi.scrollTop = g._fmScroll;
      const a = g.animate([{ transform: 'none' }, { transform: 'translateX(calc(-100% - 12px))' }], Object.assign({ fill: 'forwards' }, o)); a.id = 'insp-full-panel'; _fullAnims.push(a);
      a.finished.then(() => { if (_fullGhostLive === g) fullGhostLiveDrop(); }, () => {});
      if (panel && panel.animate) { const f = panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FULL_MS, easing: 'ease-out' }); f.id = 'insp-full-add'; _fullAnims.push(f); }
    } else fullGhostDrop();
    if (main && main.animate) { const b = main.animate([{ transform: 'translateX(' + (-(dw + dr) / 2) + 'px)' }, { transform: 'none' }], o); b.id = 'insp-full-stage'; _fullAnims.push(b); }
    _fullAnims.forEach(x => { x.finished.then(() => { _fullAnims = _fullAnims.filter(y => y !== x); }, () => {}); });
  }
  /* THE LOGGER'S CHECK OF aae1bdbe, must-fix 6: a choice made by a PRESS on the stage leaves the panel as it is until the release
     (the ADD card while nothing was chosen; the card's page while a deselect waits), so a press never draws the old docked layer
     panel, a strip under the stage, for as long as it is held (every click on the canvas flashed it). The inspector's build is put
     off for the press; the release builds it and the step runs as a select or a deselect does. */
  function fullHolds(layer) {   // would a build for this selection be put off for the press? (no side effects: js/app.js asks it too)
    if (!_fullPress || !fullWanted() || !root) return false;
    if (layer) return !_fullOn && !!root.querySelector(':scope > .addmenu--a2r');   // over the ADD card (layer to layer is never held)
    return _fullOn;                                                                    // a deselect while the card is up
  }
  function fullDefer(layer) {
    if (!fullHolds(layer)) return false;
    _fullDeferred = true; _fullWant = !!layer;
    return true;
  }
  function fullSet(want) {
    const on = !!want && fullWanted();
    if (on === _fullOn) { _fullWant = null; fullGhostDrop(); return; }   // layer to layer (or nothing to nothing): nothing moves
    if (_fullPress) { _fullWant = on; return; }          // a press on the stage: the step waits for its release
    _fullWant = null;
    fullStop();
    if (on) fullGhostDrop();
    const app = document.getElementById('app'), vp = FM.viewport;
    const keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null;
    const w0 = app ? (parseFloat(getComputedStyle(app).marginLeft) || 0) : 0;
    /* #1305: with nothing chosen a wide picture stands right of the ADD card, in a room the stage gives it (#1288, js/addmenu.js), and that
       column is the one this card takes: the room is decided in this same step, not a frame later, and the slide below starts the picture
       from where it stands */
    const R = FM.a2rRoom, room0 = R ? R.room() : 0;
    _fullOn = on;
    document.body.classList.toggle('insp-full-open', on);
    try { if (R) R.now(); } catch (e) {}
    try { if (FM.pcTransportRoom) FM.pcTransportRoom(); } catch (e) {}
    try { if (FM.resizeCanvas) FM.resizeCanvas(); } catch (e) {}
    if (vp && keep && (vp.x !== keep.x || vp.y !== keep.y || vp.scale !== keep.scale)) { vp.x = keep.x; vp.y = keep.y; vp.scale = keep.scale; try { vp.apply(); } catch (e) {} }
    try { if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized(); } catch (e) {}
    try { if (FM.fitBarsTogether) FM.fitBarsTogether(); } catch (e) {}
    try { if (FM.refreshPreviewScale) FM.refreshPreviewScale(); } catch (e) {}
    const w1 = app ? (parseFloat(getComputedStyle(app).marginLeft) || 0) : 0;
    fullSlide(on, w1 - w0, R ? R.room() - room0 : 0);
  }
  /* the build asks; the step runs once, in a microtask after the page is built (still before the first paint), so the re-fit never
     runs inside the inspector's own build and the last ask of a burst is the one that counts */
  let _fullAsk = null, _fullQueued = false;
  function fullAsk(want) {
    _fullAsk = !!want;
    if (_fullQueued) return;
    _fullQueued = true;
    Promise.resolve().then(function () { _fullQueued = false; const w = _fullAsk; _fullAsk = null; if (w != null) fullSet(w); });
  }
  /* THE PRESS IS ONE POINTER'S. A second finger (or a pen beside the mouse) that comes down while the first holds the stage joins it
     and changes nothing, and only the pressing pointer's own release or cancel (or leaving the window) ends the press: one flag for every
     pointer let a second finger's release run the build put off for the press while the first was still down. A primary pointer of the
     press's own kind coming down means its release was never seen, so it starts a press of its own. */
  let _fullPid = null, _fullKind = '';
  document.addEventListener('pointerdown', function (e) {
    if (!fullWanted()) { _fullPress = false; return; }   // the look off, a phone or Simple: nothing is ever held
    if (_fullPress && e.pointerId !== _fullPid && !(e.isPrimary && e.pointerType === _fullKind)) return;   // another pointer joins the press
    const main = document.getElementById('main');
    _fullPress = !!(main && e.target && e.target.nodeType === 1 && main.contains(e.target));
    _fullPid = e.pointerId; _fullKind = e.pointerType;
  }, true);
  const fullRelease = function (e) {
    if (!_fullPress) return;
    if (e && e.type !== 'blur' && e.pointerId !== _fullPid) return;   // another pointer's release: the press holds
    _fullPress = false;
    if (_fullDeferred) {   // must-fix 6: the build put off for the press runs now, and with it the step
      _fullDeferred = false; const w = _fullWant; _fullWant = null;
      setTimeout(function () {
        if (_fullPress) { _fullDeferred = true; _fullWant = w; return; }
        try { if (FM.syncSelectionChrome) FM.syncSelectionChrome(); if (FM.syncTopBar) FM.syncTopBar(); } catch (e) {}   // the header row the press left as it was
        if (FM.inspector) FM.inspector.refresh();
      }, 0);
      return;
    }
    if (_fullWant != null) { const w = _fullWant; _fullWant = null; setTimeout(function () { if (!_fullPress) fullSet(w); else _fullWant = w; }, 0); }
  };
  window.addEventListener('pointerup', fullRelease, true);
  window.addEventListener('pointercancel', fullRelease, true);
  window.addEventListener('blur', fullRelease);   // a release outside the window sends no pointerup: leaving the window ends the press
  /* a window narrowed to a phone, or the look turned off: the panel goes back to its column at once (the next build re-asks).
     S71l (#1289): …and widened again, the page is built again, which asks. Nothing else builds it on a resize, so the settings stayed docked as a
     phone's page, and the effects browser's three columns, which stand on this card, stayed away, until the next tap */
  let _fullGiven = false;   // the window took the card
  window.addEventListener('resize', function () {
    if (_fullOn && !fullWanted()) { _fullOn = false; _fullWant = null; fullStop(); fullGhostDrop(); document.body.classList.remove('insp-full-open'); _fullGiven = true; return; }
    if (_fullGiven && fullWanted()) { _fullGiven = false; if (!_fullOn && FM.inspector && FM.inspector.refresh) FM.inspector.refresh(); }
  });

  /* A TAP ON A VALUE BOX SELECTS THE NUMBER, SO WHAT HE TYPES REPLACES IT (queue 690). The comment in rangeRow
   * below says what the box is for — "the ruler is for feel, the box is for precision" — and it could not do it:
   * every one of these is a plain text input, and a tap on a phone drops a CARET into the old number rather than
   * selecting it, so his digits went INTO it. Measured with a real tap: Twist 140° + typing 90 read 14900° and
   * landed on the 360° maximum; Opacity 100 + typing 50 read 10500 and stayed at 100%. The Position boxes have
   * always selected their text when the editor opens (mtVBox's startEdit) — these never did.
   * The selection is made on focus AND again a tick later, because the tap's own caret placement lands AFTER the
   * focus event and would undo it; and once more on the click that ends that same tap, which is where iOS puts
   * its caret. Only that first click — a second tap inside an already-focused box still places the caret where
   * he touched, so editing one digit of a long number keeps working.
   * `min` decides the keyboard: a number pad (inputmode=decimal) only where the value cannot go negative,
   * because the iPhone's decimal pad has no minus key and a negative angle or spacing must stay typeable. */
  function typeInBox(box, min) {
    if (min != null && min >= 0) box.setAttribute('inputmode', 'decimal');
    let fresh = false;
    const all = () => { if (document.activeElement !== box) return; try { box.setSelectionRange(0, box.value.length); } catch (_) {} };
    box.addEventListener('focus', () => { fresh = true; all(); setTimeout(all, 0); });
    box.addEventListener('click', () => { if (fresh) all(); fresh = false; });
    box.addEventListener('keydown', () => { fresh = false; });
    box.addEventListener('blur', () => { fresh = false; });
    return box;
  }

  /* #1255 S70, IM2 ON A COMPUTER (the logger's check of aae1bdbe, must-fix 5; board inspector2/IM-REC-dark-desk): Mixing's Opacity
     row as the desk board draws it, the same row as IO2's: the keyframe diamond BEFORE the name, then at the right the easing button
     (dimmed until there is a keyframe, as transformRow's) and the value in a box (1.00), and the ruler under them (tickStrip, the
     ruler every effect row and IO2's rows use). The value is the layer's transform opacity, written as transformRow writes it. */
  function opacityDeskRow(layer) {
    const key = 'opacity', label = 'Opacity', p = () => layer.transform[key];
    const read = () => { const v = FM.evalProp(p(), FM.time); return typeof v === 'number' ? v : 1; };
    const row = el('div', 'fx-scrub-row im2-opa');
    const animated = FM.isAnimated(p()), onHere = FM.hasKeyframeAt(p(), FM.time);
    const kf = el('button', 'fx-kf' + (animated ? ' active' : '') + (onHere ? ' here' : ''), '◆');
    keyframeName(kf, label, () => layer.transform[key]);
    kf.title = animated ? 'Keyframe at playhead (click to remove)' : 'Animate this property — adds a keyframe at the playhead';
    kf.addEventListener('click', () => { FM.toggleKeyframe(layer, key, FM.time); FM.inspector.refresh(); FM.requestRender(); commitH(); });
    row.appendChild(kf);
    row.appendChild(el('span', 'fx-scrub-label', label));
    const eb = el('button', 'fx-ease' + (animated ? '' : ' mt-dim'));
    eb.innerHTML = MT_ICONS.ease; eb.disabled = !animated;
    eb.title = animated ? 'Opacity easing curve' : 'Opacity easing curve — add a keyframe (◆) first, then this shapes how it moves between them';
    if (animated) eb.addEventListener('click', () => { FM._opaEasing = { key: key, label: label }; FM.inspector.refresh(); });
    const valBox = el('input', 'fx-scrub-val'); valBox.type = 'text'; valBox.setAttribute('aria-label', label); valBox.value = read().toFixed(2); typeInBox(valBox, 0);
    const apply = (v, commit) => {
      v = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
      FM.setTransform(layer, key, v, FM.time); valBox.value = v.toFixed(2); FM.requestRender();
      if (commit) { commitH(); if (FM.isAnimated(p())) { FM.timeline.rebuild(); FM.inspector.refresh(); } }
    };
    const strip = tickStrip({ min: 0, max: 1, step: 0.01, unit: '', dflt: 1, read: read, apply: v => apply(v, false),
      release: () => { commitH(); if (FM.isAnimated(p())) { FM.timeline.rebuild(); FM.inspector.refresh(); } } });
    rulerV2Strip(strip, valBox, { label: label });   // #1290: under the look, prototype v2's hand on this ruler (nothing with the look off)
    valBox.addEventListener('change', () => { const v = parseFloat(valBox.value); if (!isNaN(v)) { apply(v, true); strip._sync(read()); } else valBox.value = read().toFixed(2); });
    valBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') valBox.blur(); });
    row.appendChild(eb); row.appendChild(strip); row.appendChild(valBox);
    return row;
  }

  /* Every numeric property row in the inspector (v6.20). There are 37 call sites — Width, Height and
   * Corner radius in Edit Shape, mask feather, gradient angle, fill opacity, stroke width, text
   * spacing / line height / curve, audio fades, camera FOV / focus / depth of field, and the effects
   * that declare a plain numeric param — and until now every one of them was a raw
   * <input type="range">. Two of Ezra's reports are the same complaint about that: "the width and
   * height in here actually need their own sliders" (queue 67) and "some effects use raw sliders"
   * (queue 31). A browser range input in an app whose every other number is a ruler is not
   * a slider, it is the absence of one.
   * So this renders the SAME tickStrip the effect params and keyframe rows use: notched, snapping,
   * with the momentum glide, and it is fixed here rather than at 37 call sites so they cannot drift
   * apart again. Each caller's signature is untouched.
   * No ◆ diamond, deliberately: kfNumRow's diamond writes through FM.setProp, and most of these
   * properties are read by the compositor as RAW numbers (layer.shapeW is read at four places in
   * compositor.js and never through evalProp). A diamond here would create keyframes the renderer
   * ignores — a control that appears to work and does nothing, which is worse than not offering it. */
  /* `top` (#1381 clause 2), for a row that ends where another one begins: where its value stops now, asked at every move and every typed number. The
     ruler keeps its whole length (it belongs to `max`) and the value stands at that end, as at a wall. */
  function rangeRow(label, get, set, min, max, step, onCommit, qForce, top, bottom) {
    step = step || 1;
    const end = () => top ? Math.max(min, Math.min(max, top())) : max;
    /* #1386 FOG1: `bottom` is `top`'s other end, where a row's least value is another row's (Fog's Far stops at Near), so a drag,
       the hand and a typed number all stop there. A row without one is today's to the element. */
    const start = () => bottom ? Math.min(max, Math.max(min, bottom())) : min;
    const prec = step >= 1 ? 0 : (step >= 0.1 ? 1 : 2);
    const wrap = el('div', 'prop-wrap');
    const row = el('div', 'prop-row prop-row--scrub');
    row.appendChild(el('label', null, label));
    const val = el('input', 'fx-scrub-val'); val.type = 'text'; val.setAttribute('aria-label', label); val.value = (+get()).toFixed(prec); typeInBox(val, min);
    const strip = tickStrip({
      min: min, max: max, step: step, unit: '', dflt: null, q: qForce || 0, read: () => +get(),
      snap: bottom ? v => Math.max(start(), Math.min(v, end())) : (top ? v => Math.min(v, end()) : null),
      apply: (v) => { set(v); val.value = v.toFixed(prec); FM.requestRender(); },
      // onCommit fires on RELEASE — it is safe to rebuild the inspector there, and doing it per-frame
      // would tear the control out from under the finger still dragging it.
      release: () => { commitH(); if (onCommit) onCommit(); },
    });
    // a row with a `top` gets its hand here, with that end in it; the next line finds it there and leaves it
    if (top || bottom) rulerV2Strip(strip, val, { label: label, unit: rulerUnit(label), fine: (step > 1 && rulerUnit(label)) ? 1 : 0, suffix: '', top: top ? end : null, bottom: bottom ? start : null });
    /* #1290: under the look, prototype v2's hand (nothing with the look off). A slow drag lands on tenths where the label names a unit,
       and on whole units where the row's notch is coarser than one (Speed's 5 %: its box and its read keep whole percents) */
    rulerV2Strip(strip, val, { label: label, unit: rulerUnit(label), fine: (step > 1 && rulerUnit(label)) ? 1 : 0, suffix: '' });
    // Typing an exact number still has to work: the ruler is for feel, the box is for precision.
    val.addEventListener('change', () => {
      const v = parseFloat(val.value);
      if (isNaN(v)) { val.value = rulerWords(strip, +get(), prec, ''); return; }
      const c = Math.max(start(), Math.min(end(), v));
      set(c); val.value = c.toFixed(prec); strip._sync(c);
      if (strip._v2) { strip._sync(+get()); strip._v2.again(); }   // #1306: the tape, the hand and the box go to the number that was kept: 5.7 typed on Sides keeps 6, on Reduction 5.7
      FM.requestRender(); commitH(); if (onCommit) onCommit();
    });
    val.addEventListener('keydown', (e) => { if (e.key === 'Enter') val.blur(); });
    row.appendChild(strip); row.appendChild(val);
    wrap.appendChild(row);
    return wrap;
  }

  // Swatch + synced hex text input (type/paste/read exact colours). Renders on input, commits on change.
  function normHex(c) { c = String(c == null ? '#000000' : c).trim().toLowerCase(); let h = c.replace('#', ''); if (/^[0-9a-f]{3}$/.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; return /^[0-9a-f]{6}$/.test(h) ? '#' + h : '#000000'; }
  function addRecentColor(c) {
    c = normHex(c);
    let stored = [];
    try { const s = JSON.parse(localStorage.getItem('fm.recentColors') || '[]'); if (Array.isArray(s)) stored = s.filter(x => typeof x === 'string' && /^#[0-9a-f]{6}$/.test(x)); } catch (e) {}
    FM.recentColors = Array.from(new Set([c].concat(stored, FM.recentColors || []))).slice(0, 12);
    try { localStorage.setItem('fm.recentColors', JSON.stringify(FM.recentColors)); } catch (e) {}   // survive reload
  }
  function colorField(getVal, setVal) {
    const cont = el('div', 'color-field-wrap');
    const wrap = el('div', 'color-field');
    const sw = document.createElement('input'); sw.type = 'color'; sw.value = normHex(getVal());
    const hex = document.createElement('input'); hex.type = 'text'; hex.className = 'hex-input'; hex.spellcheck = false; hex.maxLength = 7; hex.value = normHex(getVal());
    /* A TAP SELECTS THE OLD COLOUR, SO WHAT HE TYPES REPLACES IT (queue 690, fourth hunt). This box always holds a
       full 7 of its 7 characters (#ffffff), and a tap on a phone drops a caret into it rather than selecting it — so
       every key he typed was refused by maxLength: ff0000 went nowhere and the colour stayed white until he had
       backspaced the old one by hand. Measured with a real tap in Colouring and in the text editor's colour button,
       which is this same field. It is the number boxes' bug exactly (Opacity 100 + typing 50 read 10500) and gets
       their cure, typeInBox — no `min`, so no number pad: a hex colour needs the letters a to f. */
    typeInBox(hex, null);
    const apply = (v) => { const n = normHex(v); setVal(n); sw.value = n; FM.requestRender(); };
    const commitColor = () => { addRecentColor(getVal()); commitH(); };
    sw.addEventListener('input', () => { hex.value = sw.value; apply(sw.value); });
    sw.addEventListener('change', commitColor);
    hex.addEventListener('input', () => { let v = hex.value.trim(); if (v && v[0] !== '#') v = '#' + v; if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v)) apply(v); });
    hex.addEventListener('blur', () => { hex.value = normHex(getVal()); });
    hex.addEventListener('change', commitColor);
    wrap.append(sw, hex);
    /* Re-read the value without a rebuild — for a colour that FOLLOWS another (review of #482 polish 1.2): Light Leak's Leak
       edge shows the Leak colour while it has none of its own, and kept showing the old one after he typed a new Leak colour,
       because only the eyedropper and the recent chips rebuild the panel. A box he is typing in is left alone. */
    cont._resync = () => { const n = normHex(getVal()); sw.value = n; if (document.activeElement !== hex) hex.value = n; };
    // Eyedropper — sample a colour straight off the rendered frame (works on iOS, unlike EyeDropper()).
    if (FM.eyedropper) {
      const drop = el('button', 'eyedrop-btn');
      drop.type = 'button'; drop.title = 'Pick a colour from the video';
      drop.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 3a2.1 2.1 0 0 1 0 3l-1.5 1.5 2 2L9 20l-5 1 1-5 10.5-10.5-1.5-1.5A2.1 2.1 0 0 1 16 2.5"/><path d="M14.5 6.5l3 3"/></svg>';
      drop.addEventListener('click', () => FM.eyedropper.pick(c => { apply(c); hex.value = normHex(c); commitColor(); FM.inspector.refresh(); }));
      wrap.appendChild(drop);
    }
    cont.appendChild(wrap);
    // recently-used colour swatches
    if (FM.recentColors && FM.recentColors.length) {
      const rec = el('div', 'color-recents');
      FM.recentColors.slice(0, 10).forEach(c => {
        const chip = document.createElement('button'); chip.className = 'swatch-chip'; chip.style.background = c; chip.title = c;
        chip.addEventListener('click', () => { apply(c); hex.value = normHex(c); commitColor(); FM.inspector.refresh(); });
        rec.appendChild(chip);
      });
      cont.appendChild(rec);
    }
    return cont;
  }
  FM._colorField = colorField;

  // Effect-stack presets — the user's own saved stacks only (localStorage, reusable across projects).
  // The four shipped starters (VHS Glitch / Duotone / Dreamy / Comic) are GONE (Ezra: "in the presets
  // menu remove the effects in there, like dreamy and shit"). They existed to showcase the effects
  // back when there were a few dozen; with 177 of them and a browser that groups and searches, four
  // fixed looks were just clutter you could not delete sitting on top of the presets you made.
  /* THE PRESET LIST CHANGED, SO THE PANEL SHOWING IT MUST RE-READ IT (queue 330). Ezra: *"Also when
   * you save a preset you have to exit and go back into the menu, make it auto update the menu"*.
   * The two save buttons and the two ✕ buttons were four separate places that each had to remember to
   * call refresh(), and three of them did — the fourth, "Save look + animations…", goes through
   * FM.savePresetPrompt over in app.js, which has no idea the inspector exists. So exactly the path
   * that could not see the panel was the path that did not refresh it.
   * Adding the call there too would fix today and leave the same trap set for the next path. Instead
   * the rule lives at the ONE point every change to either list passes through — the write — so
   * refreshing is a consequence of the list having changed rather than something a caller remembers. */
  function presetsChanged() {
    if (FM.inspector && FM.inspector.refresh) FM.inspector.refresh();
  }

  /* TAGS AND RENAMES LIVE BESIDE THE PRESETS, NOT INSIDE THEM (queue 331 clauses 5-9). Ezra: *"if you
   * hold on a preset you can re name it and also tag it and when you put on a tag that tag is now a new
   * group that you can go through"*.
   * Both preset stores are keyed by NAME, and this entry was parked on the belief that queue 37 would
   * replace them with one id-keyed namespace first — doing tags before that meant writing the storage
   * twice. **That is stale: #37 shipped as the preset PREVIEW screen and never touched the stores**, and
   * no store rework is scheduled anywhere. So it was that or leave four clauses waiting on something
   * that is not coming.
   * A sidecar map keyed by '<store>:<name>' is what a name-keyed store allows without a migration.
   * A rename is therefore a RE-KEY, and the one thing a re-key can do that is genuinely bad is silently
   * merge two presets into one — so renaming onto a name that already exists is refused rather than
   * resolved, and the tags are carried across in the same breath. Deleting a preset forgets its tags,
   * or the map slowly fills with entries for presets that no longer exist. */
  /* The card is rebuilt from scratch on every refresh (and presetsChanged now fires one on every
     write), so the filter and the search text cannot live in the card — they would reset on the first
     keystroke. Module state, deliberately not persisted: a search you typed a session ago is clutter,
     not a preference. */
  let presetQuery = '', presetTag = '';

  FM.presetTags = {
    _key: 'fm.presettags',
    all() { try { const o = JSON.parse(localStorage.getItem(this._key) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } },
    _write(o, quiet) {
      try { localStorage.setItem(this._key, JSON.stringify(o)); }
      catch (e) { if (FM.toast) FM.toast('Storage full. Tag not saved'); return; }
      if (!quiet) presetsChanged();
    },
    get(key) { const t = this.all()[key]; return Array.isArray(t) ? t.filter(x => typeof x === 'string') : []; },
    set(key, tags, quiet) {
      const o = this.all(), seen = Object.create(null), out = [];
      (tags || []).forEach(t => {
        const v = String(t).trim(); if (!v) return;
        const k = v.toLowerCase(); if (seen[k]) return;      // "Warm" and "warm" are one tag, not two
        seen[k] = 1; out.push(v);
      });
      if (out.length) o[key] = out; else delete o[key];
      this._write(o, quiet);
    },
    move(from, to) { const o = this.all(); if (!(from in o)) return; o[to] = o[from]; delete o[from]; this._write(o, true); },
    forget(key) { const o = this.all(); if (!(key in o)) return; delete o[key]; this._write(o, true); },
    // Every tag in use, once each, in the order they read best on a chip row.
    list() {
      const o = this.all(), seen = Object.create(null), out = [];
      Object.keys(o).forEach(k => (o[k] || []).forEach(t => {
        const lk = String(t).toLowerCase(); if (seen[lk]) return; seen[lk] = 1; out.push(t);
      }));
      return out.sort((a, b) => a.localeCompare(b));
    }
  };

  /* #1200: BACK TO 1x, the steps of the clip menu's Reset speed (1×) as a function (they were written there, js/app.js, queue 690).
     The footage it plays stays, so the clip takes that footage's own length at 1x (a ramp's is the advance under it), inside what
     the source really has left; its keyframes scale by the lengths that resulted, a group around it refits and the project grows
     to fit. The caller seeks, redraws and commits. */
  FM.resetClipSpeed = function (layer) {
    const durBefore = layer.duration;
    const span = FM.isAnimated(layer.speed) ? FM.layerSourceAdvance(layer, layer.duration) : layer.duration * FM.speedAt(layer, layer.start);
    layer.speed = 1; layer.duration = Math.max(0.1, span);
    const mm = FM.media.get(layer.id);
    const srcDur = (mm && mm.duration) ? mm.duration : Infinity;
    if (isFinite(srcDur)) layer.duration = Math.max(0.1, Math.min(layer.duration, srcDur - (layer.trimStart || 0)));
    // the speed track is gone by now, and scaleLayerKeyframes leaves a speed track alone anyway
    /* The other way round on purpose: the lock's uiroute plant (tools/full-unchanged-plants.json) anchors on the Speed slider's copy
       below and must find it once. Same behaviour: neither side has an effect. */
    if (FM.scaleLayerKeyframes && durBefore > 0) FM.scaleLayerKeyframes(layer, layer.duration / durBefore);
    if (FM.refitGroupsFor) FM.refitGroupsFor(layer);
    const end = layer.start + layer.duration;
    if (end > FM.scene.project.duration) FM.scene.project.duration = end;
    if (mm && mm.el) { try { mm.el.playbackRate = 1; } catch (e) {} }
  };

  /* queue 980 (release 2.3): THE SPEED SLIDER'S FLAT BRANCH, as a function. The lines are the slider's own, moved here unchanged
     (comments and all), so Full's slider and Simple's Speed (js/spine-edit.js planSpeed) re-time a clip with the SAME code. It
     keeps the source span, re-times `layer` about its own start, scales its keyframes by the durations that actually resulted,
     lets a group around it follow, and grows the project to fit. A ramped speed is not its business (the slider keeps that
     branch). The caller has already decided `sp` is wanted; this clamps the length only by the 0.1 s floor and the source. */
  FM.setClipSpeed = function (layer, sp) {
    const durBefore = layer.duration;                   // measured BEFORE, so the keyframes below scale by what ACTUALLY happened
    const span = layer.duration * FM.speedAt(layer, layer.start);   // source span is invariant → re-time the clip (speedAt, queue 451)
    layer.speed = sp;
    layer.duration = Math.max(0.1, span / sp);
    // Clamp against the source that's actually left, exactly as the trim grips do
    // (timeline.js: nd = min(nd, (srcDur - trimStart) / sp)). Without this, a clip whose span
    // already overruns its source — e.g. trimStart moved, or the media was replaced — keeps the
    // overrun through the re-time and freezes on its last decoded frame for the tail.
    const mm = FM.media.get(layer.id);
    const srcDur = (mm && mm.duration) ? mm.duration : Infinity;
    if (layer.type === 'video' && isFinite(srcDur)) {
      layer.duration = Math.max(0.1, Math.min(layer.duration, (srcDur - (layer.trimStart || 0)) / sp));
    }
    /* …and the animation rides with the clip (queue 68). The factor is taken from the durations
     * that actually resulted, not from the speed ratio, because layer.duration is CLAMPED just
     * above — by the 0.1s floor and, on a video, by the source that is really left. Deriving it
     * from sp instead would let the keyframes stretch past a bar that had stopped growing.
     * This runs per slider step, and that is fine: each step scales by the ratio between two
     * consecutive real durations, so the product telescopes to the exact total ratio. */
    if (durBefore > 0 && FM.scaleLayerKeyframes) FM.scaleLayerKeyframes(layer, layer.duration / durBefore);
    // A GROUP AROUND THIS CLIP MUST FOLLOW IT (queue 626) — otherwise the group keeps its old
    // length, its tail is empty, and the preview goes black there. Measured: children 2.000 →
    // 1.176 while the group stayed at 2.000.
    if (FM.refitGroupsFor) FM.refitGroupsFor(layer);
    const end = layer.start + layer.duration;
    if (end > FM.scene.project.duration) FM.scene.project.duration = end;
  };

  FM.fxPresets = {
    _key: 'fm.fxpresets',
    builtins: [],
    saved() { try { return JSON.parse(localStorage.getItem(this._key) || '[]'); } catch (e) { return []; } },
    list() { return this.builtins.concat(this.saved()); },
    _write(arr) { try { localStorage.setItem(this._key, JSON.stringify(arr)); } catch (e) { if (FM.toast) FM.toast('Storage full. Preset not saved'); return false; } presetsChanged(); return true; },
    save(name, effects) { if (!name) return false; const arr = this.saved().filter(p => p.name !== name); arr.push({ name: name, effects: JSON.parse(JSON.stringify(effects || [], FM.jsonReplacer)) }); return this._write(arr); },   // jsonReplacer strips _expanded etc. from presets
    get(name) { return this.list().find(p => p.name === name); },
    /* Refused rather than resolved when the new name is taken: the name IS the key, so writing over it
       would silently merge two saved looks into one and lose whichever lost. */
    rename(oldName, newName) {
      const to = String(newName || '').trim();
      if (!to || to === oldName) return false;
      const arr = this.saved(), p = arr.filter(x => x.name === oldName)[0];
      if (!p) return false;
      if (this.get(to)) { if (FM.toast) FM.toast('There is already a preset called “' + to + '”'); return false; }
      p.name = to;
      if (!this._write(arr)) return false;
      FM.presetTags.move('fp:' + oldName, 'fp:' + to);
      presetsChanged();
      return true;
    },
    remove(name) { FM.presetTags.forget('fp:' + name); this._write(this.saved().filter(p => p.name !== name)); }   // built-ins are not removable
  };

  // Copy/paste for ONE effect (v5.39, Ezra: "in the three dots for each effect, add options to copy
  // effect and paste effect"). Kept in localStorage rather than a variable, because the point of
  // copying an effect is usually to put it on a layer in a DIFFERENT project — a page-lifetime
  // clipboard would be empty exactly when you got there.
  //
  // Copies carry the live params, which means they carry keyframes: an animated parameter IS a
  // channel object sitting in fx.params[key], so the deep clone takes the animation with it. That is
  // the same reason Duplicate clones instead of building a fresh default instance.
  /* ONE effect clipboard (v6.32, queue 59). There used to be two, and they could not see each other:
   * this one, holding a single effect in localStorage, behind each row's ⋯ menu; and
   * FM.effectClipboard, an in-memory array of the WHOLE stack, behind the panel's Copy/Paste buttons.
   * So "Copy effect" from a row's ⋯ followed by the panel's Paste did not paste that effect — the
   * panel button was reading the other clipboard, and was usually disabled, which reads as broken.
   * Ezra: "copy/paste button in the effects menu, and paste ONE effect."
   * It stores an ARRAY either way now, so one effect and a whole stack are the same shape and every
   * Copy feeds every Paste. It also keeps the localStorage backing the panel buttons never had — the
   * in-memory one died on every reload, and copying a look from one project into another is exactly
   * the case where you close and reopen something. */
  /* ---- Saved effect lists are UNTRUSTED input too (queue 218) ---------------------------------
   * The effect clipboard, the effect presets and the layer presets all live in localStorage and all
   * rebuild layer.effects from whatever they find there. Every one of them checked only that the
   * effect's NAME was real and then took the values on trust — so a hand-edited or corrupted store
   * reached the renderer with whatever parameters it liked.
   * They go through the same sanitiser the import path uses now, rather than a second, weaker set of
   * checks that would drift from it. It rebuilds each effect from the registry's own schema, so this
   * is not "validate a few fields" — an effect that does not survive it is not landed at all.
   * This mattered less when an effect was a flat bag of numbers. #113's filters make it a CONTAINER
   * with children, so an unchecked list is now a way to smuggle in a nested structure nothing has
   * ever looked at. */
  function sanitizeFxList(list) {
    const arr = (Array.isArray(list) ? list : []).filter(Boolean);
    if (!arr.length) return [];
    /* FAIL CLOSED. The first cut returned the list unchecked when the sanitiser was missing, which is
       the wrong way round: the one situation where validation is unavailable is exactly the situation
       where unvalidated data should not reach the renderer. storage.js is a hard dependency loaded
       before this file, so in practice this never fires — and if it ever does, an empty clipboard is
       a far better outcome than an unchecked one. */
    if (!(FM.storage && FM.storage._sanitizeEffects)) return [];
    const holder = { effects: arr };
    try { FM.storage._sanitizeEffects(holder); } catch (e) { return []; }
    return Array.isArray(holder.effects) ? holder.effects : [];
  }
  FM._sanitizeFxList = sanitizeFxList;   // read by the suite
  // an effect this version can build, under the name it has now or one it had before (FM.fxAliases)
  const knownFx = fx => !!fx && typeof fx === 'object' && typeof fx.type === 'string' && !!FM.fxRegistry.get((FM.fxRegistry.migrate ? FM.fxRegistry.migrate(fx) : fx).type);

  FM.fxClipboard = {
    _key: 'fm.fxclip',
    /* WHERE THE ANIMATION WAS COPIED FROM (queue 690). Keyframe times are ABSOLUTE project time, so an animated effect
     * copied off one clip and pasted onto another lands at the SOURCE clip's times: his blur-in (0 → 20 over the first
     * second) pasted onto a clip starting at 3 s had finished before that clip began, and sat at full blur from its first
     * frame. Paste look has always re-anchored by the difference in start (applyStyle's dt); this clipboard never knew
     * the start to re-anchor from. So a copy now records the source clip's start beside the list — `from` — and read()
     * slides the keyframes onto the clip being pasted onto, which is what a clip MOVE does to them (FM.shiftFxKeyframes
     * walks the same params). Stored as { from, fx } only when a start is given; a clipboard from an older build (a bare
     * list, or the single object before that) has no `from` and pastes exactly as it always did — its source is unknown,
     * and guessing would move a correct animation as readily as a wrong one. */
    // Accepts one effect or an array of them, and the start of the clip they come from.
    copy(fxOrList, from) {
      const list = (Array.isArray(fxOrList) ? fxOrList : [fxOrList]).filter(Boolean);
      if (!list.length) return false;
      const box = Number.isFinite(from) ? { from: from, fx: list } : list;
      // jsonReplacer drops the runtime '_' props — without it the clipboard carries _expanded, and a
      // pasted effect arrives with its editor already open, shoving the stack around.
      try { localStorage.setItem(this._key, JSON.stringify(box, FM.jsonReplacer)); return true; }
      catch (e) { return false; }
    },
    // Always an array, never null. Empty means nothing usable is on it. `at` is the start of the clip it is about to be
    // pasted onto: given one, the keyframes arrive re-anchored there (see above); without one, at the times they left.
    read(at) {
      try {
        let raw = JSON.parse(localStorage.getItem(this._key) || 'null');
        if (!raw) return [];
        const boxed = !Array.isArray(raw) && typeof raw === 'object' && Array.isArray(raw.fx) && !raw.type;   // an effect always has a type; the box never does
        const from = (boxed && Number.isFinite(raw.from)) ? raw.from : null;
        if (boxed) raw = raw.fx;
        // Tolerate the pre-v6.32 single-object format, so a clipboard written by an older build
        // still pastes instead of silently reading as empty.
        const list = Array.isArray(raw) ? raw : [raw];
        // A type that no longer exists (older build, renamed effect) would paste a row that renders
        // nothing and cannot be edited — drop those rather than land them.
        // Name-checked AND value-checked (queue 218): the registry test below only ever proved the
        // effect exists, never that its parameters were sane.
        const usable = sanitizeFxList(list.filter(knownFx));
        /* A LAYER REFERENCE FROM ANOTHER PROJECT (bug hunt, 21 Aug). This clipboard lives in
         * localStorage, so it survives across projects — and the effects that point AT a layer (Luma
         * Matte, Compound Blur, Match Grade, Polar Displacement) carried that layer's id with them.
         * Pasted somewhere else, the reference named a layer that does not exist: measured, 4 of 4
         * (tests/_fxclipsrc.html). The type and the parameter VALUES were already checked on the way
         * out; this was the one field that was not.
         * Cleared only when it does NOT resolve here, so pasting within the same project — the common
         * case — still keeps the matte it was pointing at. */
        usable.forEach(fx => {
          if (FM.eachFxRef) FM.eachFxRef(fx, (k, v) => { if (!FM.layerById(FM.scene, v)) fx.params[k] = ''; });   // every layer ref (#1246 U11)
          else if (fx && fx.params && fx.params.source && !FM.layerById(FM.scene, fx.params.source)) fx.params.source = '';
        });
        if (from !== null && Number.isFinite(at) && FM.shiftFxKeyframes) FM.shiftFxKeyframes(usable, at - from);   // queue 690
        return usable;
      } catch (e) { return []; }
    },
    count() { return this.read().length; },
    // Names ONE effect, or says how many — the menu uses this to say what you are about to land.
    label() {
      const list = this.read();
      if (!list.length) return null;
      if (list.length === 1) { const reg = FM.fxRegistry.get(list[0].type); return (reg && reg.label) || list[0].type; }
      return list.length + ' effects';
    }
  };

  /* A reorder that has JUST finished (v5.56). Ezra: "if I only have two effects and I try to drag the
     top one down it just closes the menu." The per-row `_g.moved` flag was supposed to swallow the
     click that follows a drag — but dropping calls afterFx(), which REBUILDS every row, so by the time
     the click arrives its handler belongs to a brand new row whose flag is false. The accordion then
     toggled and the editor you were dragging shut itself. A module-level timestamp survives the
     rebuild; the flag never could. */
  let _fxReorderAt = 0;
  const _justReordered = () => (performance.now() - _fxReorderAt) < 400;

  // The mutation trio every effect change must run (canvas + timeline keyframes + undo).
  function afterFx() { FM.inspector.refresh(); FM.timeline.rebuild(); FM.requestRender(); if (FM.history) FM.history.commit(); }
  /* S71f (#1289, the review): a tool that takes the stage takes it alone. In M6r desk's three columns the effects browser can be up beside the
     card: it leaves first, by its own way out (the picks land), or the first press on the stage would be its tap away and Escape would
     close it before the tool. Anywhere else no browser is up while the card is pressed, and this does nothing. */
  function leaveFxBrowser() { if (FM.fxSheetOpen && FM.fxSheetOpen() && FM.fxSheetExit) FM.fxSheetExit(); }

  // ---- LAYER presets: the whole look + its animations (presets), not just the effect stack.
  // Captures effects, fill/gradient/stroke/shadow/blend/grade and the transform's keyframes.
  // Position keyframes are stored as DELTAS from their first key, then re-based onto the target
  // layer's current position on apply — so a preset animates the layer from where it already is
  // instead of teleporting it to wherever the source layer lived.
  const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
  function xyDelta(prop) {
    if (!prop || typeof prop !== 'object' || !Array.isArray(prop.kf) || !prop.kf.length) return null;
    const c = clone(prop), v0 = c.kf[0].v || 0;
    c.kf.forEach(k => { k.v = (k.v || 0) - v0; });
    return c;
  }
  function xyRebase(delta, base) {
    const c = clone(delta);
    c.kf.forEach(k => { k.v = (k.v || 0) + base; });
    return c;
  }
  // Keyframe times are ABSOLUTE project time — store them relative to the source clip's start and
  // re-anchor onto the target clip's start, or presets saved at 8s would be dead on a clip at 0s.
  function shiftKf(prop, dt) {
    if (!prop || typeof prop !== 'object' || !Array.isArray(prop.kf)) return clone(prop);
    const c = clone(prop);
    c.kf.forEach(k => { k.t = Math.max(0, (k.t || 0) + dt); });
    return c;
  }
  /* ⚠️ queue 690: A LOOK CARRIES THE TRANSFORM'S ANIMATION, NOT ITS SIZE. save() stored rotation / scale / opacity
     whatever they were, and shiftKf hands a STATIC value back unchanged, so every look carried the source layer's
     resting size, turn and opacity. A photo comes in fitted (0.225 for a landscape photo in a 9:16 project, see
     addMediaLayer), so a Fade in saved on a title (scale 1) took his photo to 100% — 4.4 times bigger, filling the frame
     and cropped on every side — and a look saved from a fitted photo shrank a title to a quarter. The table in #406
     says what the preset carries: the transform's ANIMATION, re-based so the layer "animates from where that layer
     already is". So a channel travels only when it is keyframed, and SCALE travels as ratios — the way x/y travel as
     deltas — multiplied back onto the target's own size: a pop-in (0 → 100%) pops the photo to ITS 23%.
     The reference is the first key that is not zero: a pop-in starts at 0, and a ratio of 0 is no size at all. */
  function restScale(prop) {
    if (typeof prop === 'number' && isFinite(prop)) return prop;
    const k = FM.isAnimated(prop) ? prop.kf.find(q => typeof q.v === 'number' && Math.abs(q.v) > 1e-6) : null;
    return k ? k.v : 1;
  }
  function scaleRel(prop) {
    if (!FM.isAnimated(prop)) return null;
    const c = clone(prop), ref = restScale(prop);
    c.kf.forEach(k => { k.v = (typeof k.v === 'number' ? k.v : ref) / ref; });
    return c;
  }
  function scaleRebase(rel, base) {
    const c = clone(rel);
    c.kf.forEach(k => { k.v = (typeof k.v === 'number' ? k.v : 1) * base; });
    return c;
  }
  const animOnly = p => (FM.isAnimated(p) ? p : null);
  FM.layerPresets = {
    _key: 'fm.layerpresets',
    list() { try { return JSON.parse(localStorage.getItem(this._key) || '[]'); } catch (e) { return []; } },
    _write(arr) { try { localStorage.setItem(this._key, JSON.stringify(arr)); } catch (e) { if (FM.toast) FM.toast('Storage full. Preset not saved'); return false; } presetsChanged(); return true; },
    save(name, layer) {
      if (!name || !layer) return;
      const tr = layer.transform || {};
      /* THE EFFECTS' ANIMATION IS RE-ANCHORED TOO (queue 690). The transform below has always gone through shiftKf, and
         the comment above it is the rule; the effect stack beside it was stored raw, at the source clip's absolute times.
         So "Save look + animations" kept half its name: applied to a clip starting later, the rotation arrived on time
         and a blur-in from the same look had already finished before the clip began. Stored relative to the source's
         start, the way the transform is, and marked, so applyTo can tell these from presets saved before the fix — those
         are left exactly as they were, because their source start was never written down. */
      const data = {
        effects: FM.shiftFxKeyframes(clone(layer.effects || []), -(layer.start || 0)), effectsFromStart: true,
        fill: layer.fill, fillMode: layer.fillMode, fillOpacity: layer.fillOpacity, fillImage: layer.fillImage, fillImgX: clone(layer.fillImgX), fillImgY: clone(layer.fillImgY), fillGradient: clone(layer.fillGradient), stroke: clone(layer.stroke),
        shadow: clone(layer.shadow), blendMode: layer.blendMode, colorGrade: clone(layer.colorGrade),
        cornerRadius: layer.cornerRadius,
        transform: {
          // keyframed channels only, and scale as ratios of the source's own size (queue 690 — see restScale above)
          rotation: animOnly(shiftKf(tr.rotation, -(layer.start || 0))), scaleRel: scaleRel(shiftKf(tr.scale, -(layer.start || 0))), opacity: animOnly(shiftKf(tr.opacity, -(layer.start || 0))),
          xDelta: xyDelta(shiftKf(tr.x, -(layer.start || 0))), yDelta: xyDelta(shiftKf(tr.y, -(layer.start || 0))),
        },
      };
      const arr = this.list().filter(p => p.name !== name);
      arr.unshift({ name: name, data: data });
      return this._write(arr);
    },
    rename(oldName, newName) {
      const to = String(newName || '').trim();
      if (!to || to === oldName) return false;
      const arr = this.list(), p = arr.filter(x => x.name === oldName)[0];
      if (!p) return false;
      if (arr.some(x => x !== p && x.name === to)) { if (FM.toast) FM.toast('There is already a preset called “' + to + '”'); return false; }
      p.name = to;
      if (!this._write(arr)) return false;
      FM.presetTags.move('lp:' + oldName, 'lp:' + to);
      /* #1113: a layer remembers the preset it came from by name, and its Update button shows only while that name exists */
      const from = ((FM.scene && FM.scene.layers) || []).filter(l => l && l.fromPreset === oldName);
      from.forEach(l => { l.fromPreset = to; });
      if (from.length && FM.storage && FM.storage.markDirty) { FM.storage.markDirty(); FM.storage.save(); }
      presetsChanged();
      return true;
    },
    apply(name, layer) {
      const p = this.list().find(x => x.name === name);
      if (!p || !layer) return;
      this.applyTo(p.data, layer);
      /* REMEMBER WHERE THIS LOOK CAME FROM (queue 407 clause 2). Ezra: "I just want to open a preset, edit
         it and then it automatically updates that preset." Without a note of the origin there is nothing to
         update — the layer arrives carrying a look with no idea whose it was.
         It is a plain field on the layer, so it saves and reloads with the project like everything else,
         and applying a DIFFERENT preset overwrites it rather than accumulating.
         ⚠️ AND THAT SENTENCE WAS FALSE FOR AS LONG AS IT HAS BEEN WRITTEN DOWN (#686). The field was
         named `_fromPreset`, and FM.jsonReplacer drops EVERY key beginning with an underscore — that
         prefix is the codebase's own mark for "runtime only, never saved". So the note of the origin
         was thrown away by the next save, and "Update <preset>" — the entire point of queue 407's
         second clause — was gone on the first reload. The fix is the NAME, not an exception in the
         replacer: this value is meant to persist, so it must not wear the mark that means it does not.
         Nothing needs migrating, because nothing was ever written to migrate. */
      layer.fromPreset = name;
      afterFx();
      if (FM.canvasEdit) FM.canvasEdit.update();
    },
    /* …and writing the layer's current look BACK over that preset. Deliberately a one-tap action rather
       than the literal "automatically" he asked for, and the reason is worth stating because it is a
       judgement call he can overrule: a preset can be applied to many layers, so an automatic write-back
       would mean nudging one layer silently restyles every other use of that preset — including in
       projects not open. One tap keeps his round trip (open → edit → update) and cannot destroy anything
       without being asked. Say the word and it becomes automatic. */
    update(name, layer) {
      if (!name || !layer) return false;
      if (!this.list().some(x => x.name === name)) return false;
      return this.save(name, layer);   // save() already replaces a preset of the same name
    },
    /* WHAT APPLYING ACTUALLY DOES, with no side effects — split out of apply() so the PREVIEW can run
     * the very same code on a throwaway clone. That is the whole point of the preview: it has to show
     * the picture you are about to get, and a second implementation of "what a preset does" would
     * drift from this one the first time either changed. Touches nothing but `layer`. */
    applyTo(d, layer) {
      if (!d || !layer) return;
      layer.effects = sanitizeFxList(clone(d.effects) || []);   // queue 218 — a saved preset is untrusted too
      if (d.effectsFromStart === true) FM.shiftFxKeyframes(layer.effects, layer.start || 0);   // queue 690: timed from THIS clip's start, like the transform below
      if (d.fill != null && layer.type === 'shape') layer.fill = d.fill;
      if (d.fillMode != null && (layer.type === 'shape' || layer.type === 'text')) layer.fillMode = d.fillMode;
      if (d.fillOpacity != null) layer.fillOpacity = d.fillOpacity;
      if (d.fillImage !== undefined && layer.type === 'shape') { if (d.fillImage) layer.fillImage = d.fillImage; else delete layer.fillImage; }
      if (d.fillImage !== undefined && layer.type === 'shape') ['fillImgX', 'fillImgY'].forEach(k => { if (d[k] !== undefined) layer[k] = clone(d[k]); });
      if (d.fillGradient !== undefined && (layer.type === 'shape' || layer.type === 'text')) layer.fillGradient = clone(d.fillGradient);
      if (d.stroke && (layer.type === 'shape' || layer.type === 'text')) layer.stroke = clone(d.stroke);
      if (d.shadow) layer.shadow = clone(d.shadow);
      if (d.blendMode) layer.blendMode = d.blendMode;
      if (d.colorGrade !== undefined) layer.colorGrade = clone(d.colorGrade);
      if (d.cornerRadius != null && layer.type === 'shape') layer.cornerRadius = d.cornerRadius;
      const tr = layer.transform, dt = d.transform || {}, t0 = layer.start || 0;
      /* Keyframed channels only (queue 690). A preset saved BEFORE the fix still holds a static rotation / scale /
         opacity and an ABSOLUTE scale animation; the static ones are skipped — they are exactly the defect — and its
         scale animation is turned into ratios here, by the same rule, so an old pop-in pops to the target's size too. */
      if (FM.isAnimated(dt.rotation)) tr.rotation = shiftKf(dt.rotation, t0);
      const sRel = dt.scaleRel || scaleRel(dt.scale);
      if (sRel) tr.scale = shiftKf(scaleRebase(sRel, restScale(tr.scale)), t0);   // the target's own size, not the source's
      if (FM.isAnimated(dt.opacity)) tr.opacity = shiftKf(dt.opacity, t0);
      if (dt.xDelta) tr.x = shiftKf(xyRebase(dt.xDelta, FM.evalProp(tr.x, FM.time)), t0);   // relative motion from HERE, timed from the clip's start
      if (dt.yDelta) tr.y = shiftKf(xyRebase(dt.yDelta, FM.evalProp(tr.y, FM.time)), t0);
      if (FM.storage_sanitizeUnsafeValues) FM.storage_sanitizeUnsafeValues(layer);   // #1297: a saved look's fill, picture and gradient are asked what a file's are, before anything draws them
    },
    remove(name) { FM.presetTags.forget('lp:' + name); this._write(this.list().filter(p => p.name !== name)); },
  };

  // ===== Ruler scrubber (ONE implementation shared by fxScrubber + kfNumRow) =====
  // A FINITE ruler of tick notches (one per TICK px) scrolls under the fixed green centre line.
  // Notches are REAL snap points: a drag lands on min + n*q (like timeline frame-snap — typed values
  // in the box stay free-form), and the ruler physically ends at min/max so a drag can never leave
  // the range. White marker lines flag notable values: the min/max walls, midpoint, zero, the
  // param's default, and every 45° for angle params.
  const TICK = 7;   // px of drag = one notch; keep in sync with the 7px gradient period in styles.css
  /* How much of a drag counts, given how far the pointer has strayed from the strip (queue 253).
   * On the strip: 1 — unchanged, so every existing feel and the full 0–100000% speed travel survive.
   * Beyond it the rate steps down in the same coarse/half/quarter/fine ladder an iOS scrubber uses.
   * STEPS rather than a smooth curve, deliberately: a continuous falloff means the rate is different
   * every time you look down, and you can never learn where "quarter speed" is. Steps you can feel. */
  /* Three stops, not four. A 0.05 rung was tried and removed: combined with the step-snapping above
   * it made a 20px drag change nothing at all on some rows, and a control that appears dead is worse
   * than one that is merely coarse. The precision comes from landing on the parameter's real step,
   * not from an extreme rate — 0.15 is already ~1 unit per 6px, which is as fine as a finger can aim. */
  const FINE_STOPS = [
    { from: 0,   rate: 1 },
    { from: 34,  rate: 0.4 },
    { from: 90,  rate: 0.15 },
  ];
  /* Which grid a scrub lands on. Pure and exported so the suite can assert it directly: driving this
   * through synthetic pointer events proved unreliable — the momentum glide and the touch direction
   * lock both interfere — and a test that cannot reliably see the behaviour is worse than one that
   * checks the rule. The integration was verified by hand in the browser: 20px of drag moved a
   * shape's Width by 56 units on the strip, 9 units 120px away and 3 units at 220px. */
  function scrubGrid(fine, step, q) {
    if (!fine) return q;                       // normal: the ruler's own coarse notch
    const s = +step;
    return (isFinite(s) && s > 0) ? s : q;     // fine: the parameter's REAL step, which is the floor
  }
  FM._scrubGrid = scrubGrid;
  // Exposed so the suite can assert the SPEED row's notch directly (queue 455). Driving the strip with
  // synthetic pointer events is unreliable here for the reasons scrubGrid's own note gives — the
  // momentum glide and the touch direction lock both interfere — and the defect was arithmetic: a
  // widened range silently coarsened the quantum from 5% to 1000%.
  FM._tickQuantum = tickQuantum;
  // The Speed % row lives in buildCategory, not fillPanel. Its SOURCE is what proves the row asks for
  // its own notch — the arithmetic seam above only proves what tickQuantum would return if it did not.
  FM._buildCategorySrc = function () { return String(buildCategory); };

  function fineRate(clientY, strip) {
    const r = strip.getBoundingClientRect();
    const away = clientY < r.top ? (r.top - clientY) : (clientY > r.bottom ? (clientY - r.bottom) : 0);
    let rate = 1;
    for (let i = 0; i < FINE_STOPS.length; i++) if (away >= FINE_STOPS[i].from) rate = FINE_STOPS[i].rate;
    return rate;
  }
  FM._fineRate = fineRate;   // read by the suite
  /* ⚠️ THE NOTCH BUDGET IS 400, AND IT USED TO BE 100 (queue 635 — the third report of one feel).
   * Ezra: *"Pinch bulges slider jumps too much too fast, make its sliders more gradual"*. Before that,
   * *"the speed slider goes WAY too fast, it goes up 10x at a time"* (queue 455) and queue 609.
   * 🔑 `q` IS NOT A DRAWING DETAIL — it decides what you can land on AND how fast the drag moves. The
   * notches are real snap points (`min + n*q`, see the note below) and the drag rate is `dx * q / TICK`,
   * so a coarse `q` makes the value jump further AND travel faster per pixel. That is both halves of
   * his sentence, from one number.
   * 📐 MEASURED across the whole library: **195 of 808 parameters were being coarsened**, and Pinch /
   * Bulge's Amount is a step of **0.02 given a quantum of 0.1 — five times its own step** — because a
   * span of 3 at that step is 150 notches, barely over the old 120 gate.
   * The cap is not wrong in principle: Counter's 0-100,000 range would be 100,000 notches at its true
   * step, and that really is a ruler nobody can drag. It was simply far too tight. At 400 the widest
   * ruler is 400 × TICK ≈ 2800px — the speed row already runs to 140,071px and works — and the family
   * improves together: Amount and Radius get their exact step, phase goes 15x → 5x, Shake and Wiggle
   * 50x → 10x. Nothing loses a landmark: `legal()` still forces q to be a whole multiple of step, and
   * the degree branch still only offers divisors of 45. */
  const NOTCH_BUDGET = 400;
  function tickQuantum(min, max, step, unit) {
    // Notch quantum q: the param's step, unless that means more notches than the budget — then
    // coarsen to a "nice" 1/2/5×10^k. q is always an integer multiple of step so snaps stay legal.
    const span = max - min;
    if (!(step > 0)) step = span > 0 ? span / NOTCH_BUDGET : 1;
    if (!(span > 0) || span / step <= NOTCH_BUDGET) return step;
    const legal = q => { const m = q / step; return m >= 1 - 1e-6 && Math.abs(m - Math.round(m)) < 1e-6; };
    const snap = q => Math.round(q / step) * step;
    if (unit === '°') { for (const q of [1, 5, 15, 45]) if (legal(q) && span / q <= NOTCH_BUDGET) return snap(q); }   // divisors of 45 keep the 45° landmarks landable
    for (let k = -3; k <= 6; k++) for (const m of [1, 2, 5]) { const q = m * Math.pow(10, k); if (legal(q) && span / q <= NOTCH_BUDGET) return snap(q); }
    return Math.ceil(span / NOTCH_BUDGET / step) * step;
  }
  FM._tickQuantum = tickQuantum;   // seam: the suite measures the real rule rather than a copy of it
  // o: { min, max, step, unit, dflt, read(), apply(v), release() }. Returns the strip; strip._sync(v)
  /* ---- momentum, shared by every push-the-ruler control -------------------------------------
   * A flick keeps travelling and eases out, the way the timeline's scrub does. A slow deliberate
   * drag stops dead where you let go — fine placement matters more than flourish, and a control that
   * drifts after you release it is unusable for setting an exact number.
   * Written once and attached to both scrubbers (the effect/keyframe ruler and the Move & Transform
   * pad) so they cannot drift apart in feel. (Ezra: "every slider should have a level of glide like
   * how the timeline works".)
   *   applyDx(dx)  apply dx SCREEN px; return false when the value refused to move (hit its end), so
   *                the glide dies at the wall instead of spinning against it.
   *   onSettle()   called once when the whole gesture finishes — one history entry per gesture.
   */
  /* GLIDE LENGTH (queue 116, and the reason it needed a second pass).
   * Ezra, twice: "The sliders we have for everything like effects and what not are too stiff, they
   * need to flow like the timeline does, when you swipe it glides." Queue 45 added this glide and was
   * correctly ticked — the glide is real and it is attached to every one of these controls. What
   * happened next is the whole bug: **queue 103 retuned the TIMELINE and not this**. There, on his
   * "the glide ends too quick", friction went 0.9 → 0.947 and a full-speed flick went from ~3.7s of
   * timeline to ~8.8s. The line below still said 0.9 under a comment claiming "same friction as the
   * timeline's momentum" — true the day it was written, false from #103 onward. So the sliders are
   * not missing a glide, they are wearing the timeline's OLD one, and next to the new one they feel
   * exactly as he describes: stiff.
   * Same lever as #103, because friction is what sets the distance (v0·16.67/(1−f)), not launch
   * speed: throwing harder makes short flicks overshoot while leaving the long tail — the part you
   * feel — just as short. 0.9 → 0.947 takes a full-speed flick from ~395px of ruler to ~765px. The
   * clamp is raised only modestly alongside it, exactly as #103 did (0.022 → 0.028 there), so a hard
   * flick covers more ground without a light one turning twitchy. The stop threshold comes down with
   * it, or the longer tail gets cut off while still visibly moving — which is itself "ends too quick".
   * FM.glideTuning + FM.timeline.momentumTuning are exposed so the suite pins the two together; the
   * defect here was two things meant to feel the same drifting apart in silence. */
  const GLIDE_MIN_FLICK = 0.6;    // px/ms, TOUCH — below this it was a positioning drag, not a flick
  /* A MOUSE FLICK IS SLOWER THAN A THUMB'S, AND ITS LAST SAMPLE LIES (queue 715). Ezra: "Make the sliders
   * on pc glide when you let go like on mobile coz rn its tedious to aadjust. Also rn it does work but
   * not always its kind finicky." Two causes, both measured on the strip:
   * · The release velocity was the LAST pointermove's, smoothed 0.35/0.65 towards it — so the one or two
   *   slow samples a hand produces as it lets go of a button (the mouse stalls a few ms before the click
   *   releases) took a 1.2 px/ms drag to 0.15 and the glide died. That is the "not always". A thumb
   *   leaves the glass mid-motion; a mouse button releases while the hand is stopping.
   * · A mouse flick that FEELS like a flick runs 0.3–0.5 px/ms on a desk, and the 0.6 touch bar sits
   *   above most of them. That is the "tedious".
   * So the velocity is the pointer's travel over the last GLIDE_WINDOW ms — a stall sample dents it
   * instead of erasing it — and a pointer that has been STILL for GLIDE_REST ms before release was
   * parked, not flung, and gets zero (the old code carried the stale last-sample velocity across any
   * pause, so a careful park-then-release could fling the value). The mouse bar is its own number;
   * touch is unchanged, so a thumb's positioning drag still does not fling. */
  const GLIDE_MIN_FLICK_MOUSE = 0.25;
  const GLIDE_WINDOW = 100;       // ms of trail the release velocity is read over
  const GLIDE_REST = 80;          // ms still before release → parked, no glide
  const GLIDE_MAX_V = 3.2;        // a hard flick travels a long way, not forever
  const GLIDE_FRICTION = 0.947;   // per 16.67ms — MUST match the timeline's (see the note above)
  const GLIDE_STOP = 0.004;       // px/ms below which the tail is imperceptible
  FM.glideTuning = { friction: GLIDE_FRICTION, maxV: GLIDE_MAX_V, minFlick: GLIDE_MIN_FLICK, minFlickMouse: GLIDE_MIN_FLICK_MOUSE,
    window: GLIDE_WINDOW, rest: GLIDE_REST, stopAt: GLIDE_STOP };
  FM.rulersWait = () => rulerWaits.size > 0;   // is a ruler still waiting to make its undo step? (rulerWaits, below; FM.hasPendingCommit asks)
  function attachGlide(node, applyDx, onSettle) {
    let drag = null, raf = 0;
    /* ⚠️ ONE FINGER DRIVES THE GLIDE (queue 690, real input). A second finger, a pinch or a resting thumb,
       replaced the velocity trail and the scrub jumped on release. While the first finger's capture is live
       (a real touch only: a synthetic pointer cannot be captured), every other finger is ignored. */
    const otherGlideFinger = e => !!(drag && drag.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && node.hasPointerCapture && node.hasPointerCapture(drag.pid));
    /* #1358: a glide in flight owes its undo step, so it stands among the rulers that wait (rulerWaits, below), as the new look's do: a switch of the
       editor in the middle of one counts it and makes it first. It said nothing, and the step landed after the switch, on top of what ↷ had */
    const owed = () => { if (raf) { stop(); settle(); } };
    const stop = () => { rulerWaits.delete(owed); if (raf) { cancelAnimationFrame(raf); raf = 0; } };
    const settle = () => { rulerWaits.delete(owed); if (onSettle) onSettle(); };
    node.addEventListener('pointerdown', e => {
      if (e._fmHand) return;   // #1290: a press the ruler's hand took (only under the look) is the hand's, and the hand glides on its own
      if (otherGlideFinger(e)) { e.preventDefault(); return; }
      stop();                                        // a fresh grab kills any in-flight glide
      drag = { pid: e.pointerId, kind: e.pointerType, mouse: e.pointerType === 'mouse', trail: [{ x: e.clientX, t: e.timeStamp }] };
    });
    node.addEventListener('pointermove', e => {
      if (!drag || otherGlideFinger(e)) return;
      const tr = drag.trail; tr.push({ x: e.clientX, t: e.timeStamp });
      while (tr.length > 2 && tr[1].t <= e.timeStamp - GLIDE_WINDOW) tr.shift();   // keep one sample at or before the window's edge
    });
    // Travel over the window, not the last sample. A pointer still for GLIDE_REST before the release
    // was parked. Sparse samples (a slow mouse) fall back to the one sample before the window.
    const releaseV = (e) => {
      const tr = drag.trail, last = tr[tr.length - 1];
      if (e.timeStamp - last.t > GLIDE_REST) return 0;
      let i = tr.length - 1;
      while (i > 0 && tr[i - 1].t >= last.t - GLIDE_WINDOW) i--;
      if (i === tr.length - 1 && i > 0) i--;
      const dt = last.t - tr[i].t;
      return dt >= 8 ? (last.x - tr[i].x) / dt : 0;
    };
    const release = (e) => {
      if (!drag || otherGlideFinger(e)) return;
      const min = drag.mouse ? GLIDE_MIN_FLICK_MOUSE : GLIDE_MIN_FLICK;
      const v0 = releaseV(e);
      let v = Math.max(-GLIDE_MAX_V, Math.min(GLIDE_MAX_V, isFinite(v0) ? v0 : 0));
      drag = null;
      if (Math.abs(v) < min) { settle(); return; }
      /* The frames' own clock, never performance.now(): the first frame after the release may carry a time BEFORE it, as one does that waited
         behind a long frame. Counted from the release the friction became a push and the value ran the other way, to its end (v18.82's slow
         sweep: a flick to the right left Size at its least). And a first step of 0 reads as a wall below, so it counts as one frame. */
      let last = null;
      const step = (now) => {
        // The panel rebuilds constantly (refresh, category change, deselect), which detaches this
        // control while its glide is still in flight — and its closures would go on writing to the
        // old layer's property from something nobody can see. Die with the element.
        if (!node.isConnected) { raf = 0; settle(); return; }
        const dt = last === null ? 1000 / 60 : Math.min(48, now - last); last = now;
        v *= Math.pow(GLIDE_FRICTION, dt / 16.67);               // the timeline's friction, from the shared constant
        const alive = applyDx(v * dt);
        if (alive && Math.abs(v) > GLIDE_STOP) raf = requestAnimationFrame(step);
        else { raf = 0; settle(); }
      };
      raf = requestAnimationFrame(step); rulerWaits.add(owed);
    };
    node.addEventListener('pointerup', release);
    node.addEventListener('pointercancel', e => { if (!drag || otherGlideFinger(e)) return; drag = null; settle(); });   // OS-cancelled → settle where it is, never glide
    /* cancelDrag is called by the strip when a touch turns out to be a scroll (nothing in flight yet)
       AND — from its own pointerup, which runs AFTER this one — when the drag ended in fine mode. In
       that second case the glide is ALREADY running: clearing `drag` did nothing to it, so "no momentum
       out of fine mode" (queue 253) was dead code and a careful fine drag flung anyway (audit 2 Sep,
       queue 726). Stopping the frame loop is the fix; the settle is owed because the loop would have. */
    return { stop: stop, cancelDrag: () => { drag = null; if (raf) { stop(); settle(); } } };
  }
  FM._attachGlide = attachGlide;   // #1331: the text editor's Size goes on after a flick with this same glide (js/text-edit.js sizeHand)

  /* A scrub gesture, held in its OWN coordinate instead of read back off the value it wrote.
   *
   * WHY THIS EXISTS. Both scrubbers used to do `setVal(getVal() + dx * scrub)`, which quietly assumes
   * the setter stores exactly what it was handed. Hardly any of them do — mtSetXY snaps to any align
   * target within 8 units, resizeCrop rounds to whole pixels, Samples rounds to a whole count — and a
   * read-modify-write against a setter that rewrites the value throws away every sub-step of movement,
   * because the next event starts from the rewritten number again. Two measured consequences:
   *   · X/Y STUCK ON A SNAP and could not be dragged off it. A pointer produces roughly 1-6px per move
   *     event and the snap radius is 8, so every event was undone as fast as it arrived. Live on a
   *     1080-wide project: X walked 700 → 549, snapped to 540, then sat at 540 for the remaining ~210px
   *     of the drag. Only a single jump of more than 8px in ONE event escaped.
   *   · Motion Blur SAMPLES never moved at all: 0.08 per pixel into a Math.round is always the number
   *     it started from. Crop Width dies the same way on any project narrower than ~1400.
   * Holding `base + acc` fixes both — the raw value genuinely travels, so a snap grabs on the way in
   * and lets go on the way out, and small steps add up instead of being rounded away each time. It is
   * what the Move trackpad has always done, which is why only the number boxes were stuck.
   *
   * The accumulator is clamped back to what the LIMITS allowed (`g.acc = v - g.base`), so dragging far
   * past an end does not bank travel that has to be un-dragged before the value moves again. Snapping
   * happens inside setVal and is invisible here, which is exactly the difference we want: a wall pins
   * the gesture, a snap does not.
   */
  // One clamp, so a scrubber's limits and its gesture's limits can never be written differently.
  function mkClamp(min, max) {
    return v => { if (min != null) v = Math.max(min, v); if (max != null) v = Math.min(max, v); return v; };
  }
  function scrubGesture(getVal, setVal, clamp) {
    let g = null;
    return {
      begin: () => { g = { base: getVal(), acc: 0 }; },
      end: () => { g = null; },
      // Returns false ONLY when a hard limit refused the movement, so a glide dies at the wall instead
      // of spinning against it. A snapped value is still alive and must keep gliding until it escapes.
      apply: (step) => {
        if (!g) g = { base: getVal(), acc: 0 };
        g.acc += step;
        const raw = g.base + g.acc, v = clamp ? clamp(raw) : raw;
        g.acc = v - g.base;
        setVal(v);
        return Math.abs(v - raw) < 1e-9;
      }
    };
  }
  FM._scrubGesture = scrubGesture;

  /* Where a value in a row's gap lands (#482 batch 8 review; fxScrubber `offUntil`): 0 is Off and nothing rests in 1…gap−1.
     Coming down from the gap's top or above → 0; otherwise (coming up from Off, or typed: `from` null) → the gap's top. */
  function offGapSnap(gap, v, from) {
    if (!(v > 0 && v < gap)) return v;
    return (from != null && from >= gap) ? 0 : gap;
  }
  FM._offGapSnap = offGapSnap;   // suite seam
  // re-scrolls the ruler (call after a typed value).
  function tickStrip(o) {
    const strip = el('div', 'fx-scrub');
    /* A ROW MAY FORCE ITS OWN NOTCH (queue 455). tickQuantum coarsens so a ruler never exceeds ~100
       notches, which is right for a bounded parameter and catastrophic for the speed row: widening
       speed to 0.01x-1000x (queue 184) took span/step from 60 to 20,000, so the quantum jumped from
       5% to **1000% — ten times speed per notch**, which is precisely what Ezra reported: *"The speed
       slider goes WAY too fast, it goes up 10x at a time, slow this way the fuck down"*.
       The comment on SPD_MIN/SPD_MAX already promised the opposite — "the ruler still moves 5% per
       step so ordinary speeds feel exactly as they did, and 1000x is reached by typing in the box".
       That promise was true when it was written and was broken by an interaction two hundred lines
       away. `q` lets the row keep it. */
    const q = (o.q > 0) ? o.q : tickQuantum(o.min, o.max, o.step, o.unit);
    strip.dataset.q = String(q);   // the notch this row actually uses — read by the suite (queue 455)
    strip.dataset.tick = String(TICK);   // px of drag per notch — read by the suite (queue 690), so no test hardcodes 7
    const ruler = el('div', 'fx-scrub-ticks');
    /* ⚠️ THE RULER IS A WINDOW ONCE IT GETS LONG (queue 609). Ezra: *"The speed slider looks weird and
     * broken"*, with a screenshot showing a white wall at the far left and a scatter of blurred grey
     * smudges where the notches should be.
     * MEASURED at 380px: this element was **139,999px wide** inside a 299px row, its max wall mark at
     * x 140,071. `((max−min)/q) × TICK` = `((100000−1)/5) × 7`. Both inputs are deliberate — the range
     * is 0.01x–1000x (queue 184) and `q` is FORCED to 5 (queue 455) because letting it coarsen made the
     * notch 1000% and he reported *"it goes up 10x at a time"*. So the two complaints are one trade,
     * and picking a side just swaps which one he files.
     * The blur is the giveaway: `.fx-scrub-ticks` carries `will-change: transform`, so a 140,000px
     * element becomes a compositing layer far past the browser's maximum texture size and gets
     * DOWNSAMPLED. Nothing was wrong with the maths; the browser could not paint the box.
     * It never needed to be that long — only the slice under the centre line is ever visible. So past
     * WIN px the element becomes a fixed window that re-anchors as you scrub. Everything else is
     * untouched: `q`, `TICK`, the drag maths, the feel tuned by queues 455 and 253.
     * ⚠️ **A SHORT RULER TAKES THE OLD PATH EXACTLY** — `base` stays 0, the transform is the old
     * transform, and no background offset is written. Every ordinary row (Opacity 0–100 renders 140px)
     * is byte-for-byte what it was, which is the point: this must not "fix" the pathological case by
     * changing the 200 rows that were already right. */
    const totalPx = ((o.max - o.min) / q) * TICK;
    const WIN = 4000;                       // ~10 screens of ruler; far below any texture limit
    const virt = totalPx > WIN;
    ruler.style.width = (virt ? WIN : totalPx) + 'px';
    const marks = [];
    const mark = (v, isEnd) => {
      if (v == null || isNaN(v) || v < o.min - 1e-9 || v > o.max + 1e-9) return;
      for (let i = 0; i < marks.length; i++) if (Math.abs(marks[i].v - v) < q / 2) { if (isEnd) marks[i].end = true; return; }   // de-dup coinciding markers
      marks.push({ v: v, end: !!isEnd });
    };
    mark(o.min, true); mark(o.max, true);                       // the walls
    mark((o.min + o.max) / 2);                                  // midpoint
    if (o.min < 0 && o.max > 0) mark(0);
    mark(o.dflt);                                               // the param's default
    if (o.unit === '°') for (let a = Math.ceil(o.min / 45) * 45; a <= o.max + 1e-9; a += 45) mark(a);
    const markEls = marks.map(m => { const d = el('div', 'fx-scrub-mark' + (m.end ? ' end' : '')); d.__v = ((m.v - o.min) / q) * TICK; ruler.appendChild(d); return d; });
    strip.appendChild(ruler); strip.appendChild(el('div', 'fx-scrub-notch'));
    const place = () => { markEls.forEach(d => { d.style.left = (d.__v - base) + 'px'; }); };
    let base = 0;
    place();
    const sync = v => {
      const off = ((v - o.min) / q) * TICK;
      if (virt) {
        /* Re-anchor the window so the centre line always has ruler either side of it, then move the
           element the remaining sub-window distance. Clamped to the tape's real ends so the min/max
           walls still arrive exactly where they always did. */
        /* ⚠️ ROUNDED AFTER THE CLAMP, not before. `totalPx` is `((max−min)/q) × TICK` and is rarely a
           whole number — the speed row's is 139,998.6 — so clamping a rounded value against it hands
           back a FRACTIONAL base at the far end, the notch gradient gets re-phased by a fraction of a
           pixel, and the ruler goes soft again exactly where this fix was supposed to sharpen it.
           Measured before the round moved: background-position −23.6px at max. */
        const want = Math.round(Math.max(0, Math.min(totalPx - WIN, off - WIN / 2)));
        if (want !== base) {
          base = want;
          /* ⚠️ AND THE NOTCH PATTERN HAS TO BE RE-PHASED, or re-anchoring makes the notches JUMP.
             They are two repeating gradients — 35px for every fifth notch, then 7px — and both repeat
             from the element's own left edge, which has just moved. Offsetting each by `base` modulo
             its own period puts every notch back at the same absolute place on the tape. TICK is 7 and
             the comment on it already says it must match the 7px period in styles.css. */
          ruler.style.backgroundPositionX = (-(base % 35)) + 'px, ' + (-(base % TICK)) + 'px';
          place();
        }
      }
      ruler.style.transform = 'translateX(' + (base - off) + 'px)';
    };
    sync(o.read());
    let drag = null, pend = null, cur = o.read(), lastApplied = null;
    // Push dx SCREEN px through the ruler. `cur` carries the un-quantised position so a slow drag or a
    // decaying glide accumulates sub-notch movement instead of losing it to rounding every frame.
    // REVERSED: you grab the ruler and push it — drag LEFT to raise the value (a right-side tick
    // slides under the fixed centre line), drag RIGHT to lower it, hence the minus.
    /* `fine` is the second half of queue 253, and the half that actually matters. Slowing the drag
     * rate alone changes nothing you can land on: the applied value snaps to a multiple of the NOTCH
     * QUANTUM q, and q is coarsened to keep the ruler under ~100 notches — measured at 3.6 units on a
     * shape's Width. So a slower drag just means a longer drag for the same 3.6-unit jump, and every
     * value in between stays unreachable. Measured that way too: at the finest rate a 10px drag moved
     * the value by exactly 0.
     * So in fine mode the value snaps to the parameter's REAL step instead of the display quantum.
     * The ruler still shows its coarse notches — it is a legibility device, not the precision — and
     * the number lands where the finger says. */
    const applyDx = (dx, fine) => {
      const before = cur;
      cur = Math.max(o.min, Math.min(o.max, cur - dx * q / TICK));
      const grid = scrubGrid(fine, o.step, q);
      let v = Math.max(o.min, Math.min(o.max, o.min + Math.round((cur - o.min) / grid) * grid));   // land ON a notch (the grid can overshoot an off-grid max)
      /* A ROW WITH A GAP (#482 batch 8 review: Tempo, Keep bass centred — 0 is Off, nothing rests in 1–39). o.snap moves a
         value that lands in the gap across it, judged against where the row stood; the ruler's own position jumps with it,
         or the next notch would land back in the gap and the value would flick between the two ends. */
      if (o.snap) { const s = o.snap(v, lastApplied != null ? lastApplied : o.read()); if (s !== v) { v = s; cur = s; } }
      if (v !== lastApplied) { lastApplied = v; o.apply(v); sync(v); }
      return Math.abs(cur - before) > 1e-9;   // false at a wall → the glide stops rather than spinning
    };
    /* Suite seam: one drag of the ruler, moved by each of `dxs` screen px in turn — starting as a pointerdown does (re-read the
       value, nothing applied yet). Synthetic pointer drags are unreliable on this control (queue 455's note). */
    strip._drag = dxs => { cur = o.read(); lastApplied = null; dxs.forEach(dx => applyDx(dx, false)); };
    const glide = attachGlide(strip, applyDx, () => { o.release(); });
    /* DIRECTIONAL LOCK on touch (v6.19). Ezra: "sometimes when scrolling through an effect with lots
     * of sliders it doesn't let me scroll up because I placed my finger on the slider, which is
     * annoying." The old code claimed the gesture on pointerdown — setPointerCapture plus
     * preventDefault — before the finger had moved a single pixel, and .fx-scrub carried
     * touch-action:none, which tells the browser this element handles EVERY direction. Between them
     * the scroll was dead on contact: on a panel with a dozen sliders most of the panel IS slider, so
     * most of the panel could not be scrolled.
     * Now a touch is only PENDING until it proves which way it is going. Past a 6px slop, whichever
     * axis is winning takes the gesture: horizontal → we capture and scrub from the ORIGINAL down
     * point (not from the point where the lock resolved, or the value would jump by the slop);
     * vertical → we let go completely and the browser scrolls, which it can now do because the CSS
     * says touch-action: pan-y. glide.cancelDrag() matters on that branch — attachGlide starts
     * tracking velocity on every pointerdown, so without it a scroll-flick would release into a
     * momentum glide and move a value the user never touched.
     * A mouse keeps the old immediate behaviour: you cannot scroll a panel by dragging with a mouse,
     * so there is no ambiguity to resolve and adding a 6px dead zone would only make it feel loose. */
    const LOCK = 6;
    /* ⚠️ ONE FINGER DRIVES THE EFFECT RULER (queue 690, real input). A second finger, a pinch or a resting thumb,
       re-read the value and replaced the grab, so even a still second finger made the value jump. While the first
       finger's capture is live (a real touch only: a synthetic pointer cannot be captured), every other finger is ignored.
       ⚠️ THE OWNER IS WHOEVER HOLDS THE DRAG OR, IN THE FIRST 6 PX BEFORE THE LOCK, THE PENDING PRESS (round three's fold).
       Gating on `drag` alone left the slop open: a second finger that landed there replaced `pend`, and the first finger's
       next move locked the scrub on the second finger's x, a jump by the gap between them. Worse, a resting thumb kept the
       GLIDE (which gates from the press) while the second finger drove the value, so the flick got no momentum and nothing
       was committed until the thumb lifted. The strip holds the first finger's implicit capture from its press (the ruler,
       marks and centre line are all pointer-events:none), so the same capture test covers both halves. */
    const fxOwner = () => drag ? { id: drag.pid, kind: drag.kind } : pend;
    const otherFxFinger = e => { const own = fxOwner(); return !!(own && own.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== own.id && strip.hasPointerCapture && strip.hasPointerCapture(own.id)); };
    strip.addEventListener('pointerdown', (e) => {
      if (e._fmHand) return;   // #1290: a press on the hand laid inside this strip under the look (rulerV2Strip) is the hand's, never this drag's
      if (otherFxFinger(e)) { e.preventDefault(); return; }
      cur = o.read(); lastApplied = null;          // re-read: the value may have been typed or keyframed since
      if (e.pointerType === 'mouse') {
        drag = { x: e.clientX, pid: e.pointerId, kind: e.pointerType };
        try { strip.setPointerCapture(e.pointerId); } catch (err) {} e.preventDefault();
        return;
      }
      pend = { x: e.clientX, y: e.clientY, id: e.pointerId, kind: e.pointerType };
    });
    const end = e => { if (e && otherFxFinger(e)) return; pend = null; if (drag) { drag = null; glide.cancelDrag(); o.release(); } };
    // buttons===0 guard: if the pointerup was swallowed (capture lost, DOM rebuilt mid-drag), a plain
    // hover would otherwise KEEP scrubbing.
    strip.addEventListener('pointermove', (e) => {
      if (otherFxFinger(e)) return;
      if (pend) {
        const px = e.clientX - pend.x, py = e.clientY - pend.y;
        if (Math.abs(px) < LOCK && Math.abs(py) < LOCK) return;      // still too small to call
        if (Math.abs(py) > Math.abs(px)) { pend = null; glide.cancelDrag(); return; }   // theirs: a scroll
        drag = { x: pend.x, pid: pend.id, kind: pend.kind };          // ours: measure from where the finger LANDED
        try { strip.setPointerCapture(pend.id); } catch (err) {}
        pend = null;
      }
      if (!drag) return; if (e.pointerType === 'mouse' && e.buttons === 0) return end();
      const dx = e.clientX - drag.x; drag.x = e.clientX;
      /* FINE CONTROL BY MOVING AWAY FROM THE STRIP (queue 253). Ezra: "when editing a shape the
       * sliders move to quickly, i cant precisely get the exact size i want, cos it jumps a lot of
       * numbers, leaving me to type in what i want."
       * Measured before touching it: on a shape's Width the scrub runs at **3.6 units per pixel of
       * drag**, so the smallest change a finger can make is about four units and every value between
       * is unreachable. Falling back to typing is the only way to land on a number, which is exactly
       * what he said he was doing.
       * The fix is the iOS scrubber idiom rather than a slower rate: keep your finger on the strip and
       * nothing changes — the whole range is still one comfortable drag, which the speed row needs
       * since #184 took it to 0–100000% — but slide AWAY from the strip vertically and the rate drops.
       * Chosen over the obvious alternatives on purpose: a fine-drag MODIFIER is useless on a phone,
       * where there is no modifier key, and slowing everything down would make that speed row
       * untraversable. This is one finger, no chrome, and free if you never need it.
       * The vertical direction is safe here because the gesture is already horizontally locked by the
       * time this runs — the LOCK above hands any vertical-dominant touch to the scroller, so a
       * gesture that reaches this line has committed to being a scrub. */
      const rate = fineRate(e.clientY, strip);
      drag.fine = rate < 1;                 // remembered for the release below
      if (dx) applyDx(dx * rate, rate < 1);
    });
    /* NO MOMENTUM OUT OF FINE MODE (queue 253). attachGlide releases a flick into a momentum run that
       calls applyDx at FULL rate — so a careful fine drag ended with the value flung past the number
       you had just aimed at, undoing the precision you moved away from the strip to get. Momentum is
       for covering distance and fine mode is for landing exactly; they are opposite intents, so the
       glide stands down whenever the drag ended out in the fine zone. Found by measuring a fine drag
       and seeing it move almost as far as a coarse one. */
    strip.addEventListener('pointerup', e => {
      if (otherFxFinger(e)) return;
      if (drag && drag.fine) glide.cancelDrag();
      pend = null; drag = null;
    });   // attachGlide's own pointerup starts the glide and settles
    strip.addEventListener('pointercancel', end);
    /* ONLY THE STRIP'S OWN CAPTURE ENDING ends the drag (queue 690). lostpointercapture BUBBLES, so a child
       that had held the touch — the centre line did, by being where the finger landed — handing it to the
       strip at the 6px lock reached this listener as if the strip had lost it, and the drag died after its
       first notch. The CSS now keeps touches off the line; this keeps any other child from doing the same.
       AND ONLY THE OWNER'S (round three's fold). A second finger lands on the strip itself and is implicitly captured
       there, so its LIFT fires this listener with target === strip; `end()` with no event skipped the gate and ended the
       first finger's scrub mid-gesture (cancelled its glide, committed early). `end(e)` gates it like every other event. */
    strip.addEventListener('lostpointercapture', (e) => { if (e.target === strip) end(e); });
    strip._sync = sync;
    strip._o = o;   // #1290: the ruler's own read, apply and release, which the hand drives under the look (rulerV2Strip)
    return strip;
  }
  FM._tickStrip = tickStrip;   // #1255 TL2: the one ruler in the app, for the touch-up card's four values and its Angle (js/touchup-tool.js)

  /* WHERE AN EFFECT LIVES ON ITS LAYER (queue 690, sixth hunt) — the stacks a row can belong to, as a path the curve
     editor can follow again once undo has replaced every object: ['fx', i] top level, ['fx', i, j] inside the filter at
     i, ['cue', k, j] on caption cue k (any cue, not just the one under the playhead — the playhead moves while the
     editor is open), ['afx', i] an audio effect. null = not on this layer. */
  function fxPathOf(layer, fx) {
    if (!layer || !fx) return null;
    const afx = (layer.audioFx || []).indexOf(fx);
    if (afx >= 0) return ['afx', afx];
    let at = null;
    if (FM.eachFx) FM.eachFx(layer, (f, path) => { if (!at && f === fx) at = ['fx'].concat(path); });
    if (at) return at;
    (Array.isArray(layer.captions) ? layer.captions : []).forEach((c, k) => {
      const j = (c && Array.isArray(c.effects)) ? c.effects.indexOf(fx) : -1;
      if (!at && j >= 0) at = ['cue', k, j];
    });
    return at;
  }
  function fxAtPath(layer, at) {
    if (!layer || !Array.isArray(at)) return null;
    if (at[0] === 'afx') return (layer.audioFx || [])[at[1]] || null;
    if (at[0] === 'cue') { const c = (layer.captions || [])[at[1]]; return (c && Array.isArray(c.effects) && c.effects[at[2]]) || null; }
    const top = (layer.effects || [])[at[1]];
    if (at.length < 3) return top || null;
    return (top && FM.isFxContainer(top) && top.effects[at[2]]) || null;
  }
  /* Which effect the open curve editor is shaping: the one whose button he tapped while it is still on this layer,
     else whatever now stands where it stood, if it is the same kind of effect (undo/redo swap in new objects), else
     none — the editor closes rather than shape something he did not pick. `audio` says which tab is asking: the two
     stacks share FM._fxEasing, and an audio effect must not open on the visual tab or the other way round. */
  function fxEasingTarget(layer, info, audio) {
    if (!layer || !info) return null;
    if (!info.fx) return ((audio ? layer.audioFx : layer.effects) || [])[info.fxIdx] || null;   // the old shape, before queue 690
    let fx = fxPathOf(layer, info.fx) ? info.fx : null;
    if (!fx && info.at) { const f = fxAtPath(layer, info.at); if (f && f.type === info.fx.type) fx = f; }
    if (!fx) return null;
    const isAudio = (layer.audioFx || []).indexOf(fx) >= 0;
    return isAudio === !!audio ? fx : null;
  }

  // How many decimals a number on this step is written with (both rulers' rows below).
  function fxDecimals(step) { return step >= 1 ? 0 : (step >= 0.1 ? 1 : (step >= 0.01 ? 2 : 3)); }

  // Signature control: the ruler scrubber + an editable value box.
  function fxScrubber(fx, p, layer, fxIdx) {
    const row = el('div', 'fx-scrub-row');
    const U = FM.fxUnitOf(p);   // #1346: an amount is stored 0 to 1 and shown, and typed, in percent
    /* Decimals follow the step, and the third tier is not decoration: queue 559 takes the wipes to a
       0.005 step, and at 2dp every second value it can hold would render as the same number — a readout
       that lies about what the slider is doing is worse than a coarse slider. (#1346: the step as it is shown, half a percent there.) */
    const prec = fxDecimals(p.step * U.k);
    // An ABSENT param renders at the effect's own fallback — `legacy` where the schema declares one
    // (a param added to an existing effect keeps that effect's original hardcoded value), otherwise
    // the default. Same rule fxSegment already follows; a slider that displays a number the renderer
    // is not using is the same lie in a different control.
    const fallback = p.legacy != null ? p.legacy : p.default;
    /* …and a slider that FOLLOWS another (#482 polish 2.1, Wiggle's Vertical amount) renders, while absent, at the value of the
       slider it names, so that is what it shows — the Light Leak edge-colour rule on a number. */
    /* …times `followScale` where the row declares one (#904, Blink's Rate: absent, it is the old half-rate `rate` halved — the
       number of blinks a second that actually draw). Every other following slider declares none and reads ×1, as before. */
    const followed = p.follows ? () => { const c = fx.params[p.follows]; const v = c == null ? NaN : FM.evalProp(c, FM.time); return isFinite(v) ? v * (p.followScale || 1) : fallback; } : null;
    const read = () => { const c = fx.params[p.key]; return FM.isAnimated(c) ? FM.evalProp(c, FM.time) : (typeof c === 'number' ? c : (followed ? followed() : fallback)); };
    // keyframe gutter (only for keyframable params)
    if (p.keyframable) {
      const c = fx.params[p.key];
      const kfb = el('button', 'fx-kf' + (FM.isAnimated(c) ? ' active' : '') + (FM.hasKeyframeAt(c, FM.time) ? ' here' : ''), '◆');
      keyframeName(kfb, p.label || p.key, () => fx.params[p.key]);
      kfb.title = FM.isAnimated(c) ? 'Keyframe at playhead (click to remove)' : 'Animate this parameter';
      kfb.addEventListener('click', () => { FM.toggleProp(fx.params, p.key, FM.time, followed ? followed() : fallback); afterFx(); });
      row.appendChild(kfb);
    } else { row.appendChild(el('span', 'fx-kf-spacer')); }
    // easing curve for THIS parameter's keyframes (every effect param eases, like Move & Transform)
    if (p.keyframable && fxIdx != null) {
      const eb = el('button', 'fx-ease');
      eb.innerHTML = MT_ICONS.ease; eb.title = 'Easing curve: ' + p.label;
      /* THE EFFECT ITSELF, NOT ITS INDEX (queue 690, sixth hunt). fxIdx is the row's position in ITS OWN list — a
         filter's children, a caption cue's stack — and the editor used to look it up in the LAYER's list. So the curve
         button on the Blur inside his filter opened the editor on the Glow at the top of his stack, Ease In changed the
         Glow's animation, and the Blur he was shaping stayed linear. `at` is where it was, so an undo (which puts new
         objects in) can still find it — see fxEasingTarget. */
      eb.addEventListener('click', () => { FM._fxEasing = { fx: fx, at: fxPathOf(layer, fx), fxIdx: fxIdx, key: p.key, label: p.label }; FM.inspector.refresh(); });
      row.appendChild(eb);
    }
    // The NAME selects the row: tap it and this parameter's keyframes become the live ones on
    // the timeline. Only offered where it can mean something — kfScope covers the OPEN effect of the
    // Effects panel, so audio-effect rows (which share this builder) render a plain label.
    const nameEl = paramName('fx-scrub-label', p.label, layer, 'fx:' + p.key);
    /* A control with NO VALUE of its own yet — Wiggle's Vertical amount while it follows Amount, or a control added after this
       effect was saved — is not in the keyframe scope (kfScope lists the keys the effect holds), so its name got no pill and
       sat 10 px left of every other name in the open effect (#482 polish 2 review; measured 96 vs 106 px at 390). It keeps
       the pill's INSET, not the pill: there is nothing to select until it has a value. Only where its neighbours are pills. */
    if (!nameEl.classList.contains('kf-selectable') && fx.params && fx.params[p.key] == null && layer && Object.keys(fx.params).some(k => kfInScope(layer, 'fx:' + k))) nameEl.classList.add('kf-inset');
    row.appendChild(nameEl);
    /* 0 IS OFF, AND NOTHING RESTS IN THE GAP (#482 batch 8 review). `offUntil` (Tempo 40, Keep bass centred 40): the box says
       Off at 0, and a value in 1…offUntil−1 lands across the gap — on offUntil when it comes up from below or is typed (a
       typed number other than 0 asks for that setting, as near as it goes; type 0 or "off" for Off), on 0 when it comes down
       from offUntil or above. A slider's NOTE (queue 904, Tile Grid's "0 = same as columns") explains a special value under
       the row; this one has a word for it in the box instead, so it needs no line. */
    const gap = p.offUntil > 0 ? p.offUntil : 0;
    const shown = v => (gap && v === 0 ? 'Off' : (v * U.k).toFixed(prec) + U.unit);
    const valBox = el('input', 'fx-scrub-val'); valBox.type = 'text'; valBox.setAttribute('aria-label', p.label || p.key); valBox.value = shown(read()); typeInBox(valBox, p.min);
    function apply(v, commit, grid) {
      v = Math.max(p.min, Math.min(p.max, grid ? Math.round(Math.round(v / grid) * grid * 1e6) / 1e6 : Math.round(v / p.step) * p.step));
      if (gap) v = offGapSnap(gap, v, null);   // a typed value; the ruler has already moved its own across (o.snap)
      FM.setProp(fx.params, p.key, v, FM.time);
      valBox.value = shown(v);
      FM.requestRender();
      if (commit && FM.history) FM.history.commit();
      row.dispatchEvent(new CustomEvent('fx-range-set'));   // a slider that follows this one re-reads it (#482 polish 2.1)
    }
    const strip = tickStrip({
      min: p.min, max: p.max, step: p.step, unit: p.unit, dflt: p.default, read: read, q: p.q,
      apply: v => apply(v, false),
      snap: gap ? (v, from) => offGapSnap(gap, v, from) : null,
      // animated param: rebuild timeline + inspector so the just-made keyframe is visible/selectable (afterFx includes commit)
      release: () => { if (FM.isAnimated(fx.params[p.key])) afterFx(); else if (FM.history) FM.history.commit(); },
    });
    valBox.addEventListener('change', () => {
      const v = (gap && /^\s*off\s*$/i.test(valBox.value)) ? 0 : parseFloat(valBox.value);
      /* #1346: an amount is typed in percent, with its sign or without it (50 and 50% are both 0.5), and a whole percent is kept as
         typed on a ruler of two-percent steps too: 25 is 25%, where the ruler's own step would make it 26% */
      if (!isNaN(v)) { apply(v / U.k, true, Math.min(p.step, p.percent ? 1 / U.k : Math.pow(10, -prec))); strip._sync(read()); } else valBox.value = shown(read());   // #1108: any other typed number is kept to the digits the box shows: Luma Key's Threshold starts at 0.25 on a ruler of 0.02, and typing that 0.25 back made it 0.26
    });
    valBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') valBox.blur(); });
    row.appendChild(strip); row.appendChild(valBox);
    // A following slider with no value of its own shows its leader's new value the moment the leader moves.
    if (followed) row._resync = () => { if (fx.params[p.key] != null) return; strip._sync(read()); valBox.value = shown(read()); };
    return row;
  }

  /* #1255 M6r, THE RULER'S HAND (PICKS row 162, FINAL; Q10's default: "as tuned in v2; on PC the Ruler with hover, scroll wheel and
     click-drag"; the feel is prototype v2, polish/proto/value-drag/index.html). ONLY while the new look is on (frameLook()), an
     effect's value row keeps everything fxScrubber built, today's ruler included (tickStrip: the one tape, notches, marks and centre
     line every ruler in the inspector draws, s70's rows too), and this lays the prototype's hand over it: a layer the ruler's size,
     in the row and not inside the strip, takes the pointer, so tickStrip's own drag never runs here and none of its lines change.
     The value is written as fxScrubber writes it (setProp, the box, the tape, a render, fx-range-set) and a gesture's end commits
     as its release does (afterFx while animated, else one history step).
       - THE DRAG: a pixel moves the value by how fast the pointer moves (x0.25 slow, x1 at 0.3 px/ms, x4 from 1.5 px/ms, the tape
         under the finger at x1); under x0.6 it lands on tenths where the row has a unit (62.3 %, one decimal shown) and on whole
         steps where it has none (a count never takes a tenth); a finger away from the strip still slows it (today's stops); let go
         mid-swipe and it glides a short way (friction .947 a frame; never out of a slow or fine drag, never under reduced motion);
         the default and zero hold for 10 px when passed slowly; a phone ticks under the finger at them and at the walls.
       - A TOUCH is a scroll until it has gone 6 px sideways (today's lock), and one finger drives it.
       - THE WHEEL while pointing at it (a computer): one step a notch, Shift ten, Alt a tenth; a wheel that was scrolling the panel
         keeps scrolling it for 300 ms; a sideways trackpad swipe pushes it like a drag; one undo step a burst.
       - TYPING: a double-click (a computer) or a second quick tap (a phone) puts the focus in today's number box with its number
         chosen, as a tap on the box does.
       - THE KEYBOARD on the ruler: the arrows a step (Shift ten, Alt a tenth), Page Up and Down ten, Home and End the ends, Enter
         or F2 types; one undo step a burst.
       - while it is held, gliding or turned the row is .fx-m6r-on (the ring), and it is .fx-m6r (the board's row) all the time;
         tools/look/layout/effects.css draws both. With the look off this is never called and the row is today's to the element. */
  const M6R = {
    curve: [[0, 0.25], [0.05, 0.25], [0.30, 1], [1.50, 4], [2.50, 4]],   // pointer speed px/ms -> gain (v2's CURVE)
    fineGain: 0.6, tau: 60, lock: 6, detentPx: 10, detentMaxSpeed: 1.0, latchMs: 300, burstMs: 400, tapMs: 350, tapPx: 24,
    glide: { minTouch: 0.6, minMouse: 0.25, win: 100, rest: 80, maxV: 3.2, fric: 0.947, stop: 0.004, maxGain: 3 }
  };
  function m6rGain(v) {
    const C = M6R.curve;
    if (v <= C[1][0]) return C[1][1];
    for (let i = 1; i < C.length - 1; i++) { const a = C[i], b = C[i + 1]; if (v <= b[0]) return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); }
    return C[C.length - 1][1];
  }
  /* the grid a slow drag lands on: a tenth of the step where the row has a unit and a whole step, else the row's own step (an amount
     shown in percent, #1346, has no unit of its own and keeps its step, so a filter's Strength on its card is always a whole percent,
     as the Filters tab writes it) */
  function m6rFine(p) { const s = +p.step; return (s >= 1 && p.unit) ? s / 10 : (s > 0 ? s : 1); }
  let _m6rWheelAt = -1e9, _m6rLatched = false;
  function m6rLatch() {   // the wheel latch: when a wheel last scrolled anything that is not a ruler (installed with the first ruler)
    if (_m6rLatched) return;
    _m6rLatched = true;
    window.addEventListener('wheel', function (e) { const t = e.target; if (!(t && t.closest && t.closest('.fx-m6r-hit, .fx-v2-hit'))) _m6rWheelAt = performance.now(); }, { capture: true, passive: true });
  }
  function fxRulerV2(row, fx, p, layer) {
    if (!frameLook() || !row || !fx || !fx.params || !p) return row;
    const strip = row.querySelector(':scope > .fx-scrub'), box = row.querySelector(':scope > .fx-scrub-val');
    if (!strip || !box || typeof strip._sync !== 'function' || row.querySelector(':scope > .fx-m6r-hit')) return row;
    row.classList.add('fx-m6r');
    const fallback = p.legacy != null ? p.legacy : p.default;
    const followed = p.follows ? () => { const c = fx.params[p.follows]; const v = c == null ? NaN : FM.evalProp(c, FM.time); return isFinite(v) ? v * (p.followScale || 1) : fallback; } : null;
    const read = () => { const c = fx.params[p.key]; const v = FM.isAnimated(c) ? FM.evalProp(c, FM.time) : (typeof c === 'number' ? c : (followed ? followed() : fallback)); return (typeof v === 'number' && isFinite(v)) ? v : (p.min || 0); };
    const ez = row.querySelector(':scope > .fx-ease');
    if (ez && !FM.isAnimated(fx.params[p.key])) ez.classList.add('fx-m6r-ez-off');   // the board's quiet curve until there is a keyframe
    const U = FM.fxUnitOf(p);   // #1346: an amount is stored 0 to 1 and shown in percent
    /* #1290: the hand itself is rulerV2, which every other ruler in the inspector shares (rulerV2Strip); this row's value is written as
       fxScrubber writes it and a gesture's end commits as its release does */
    const hand = rulerV2({
      host: row, strip: strip, box: box, cls: 'fx-m6r-hit', lit: row, litCls: 'fx-m6r-on',
      label: p.label || p.key, min: p.min, max: p.max, step: p.step, unit: p.unit, fine: m6rFine(p), k: U.k, suffix: U.unit, dflt: p.default, gap: p.offUntil > 0 ? p.offUntil : 0,
      read: read,
      put: v => { FM.setProp(fx.params, p.key, v, FM.time); },
      after: () => { FM.requestRender(); row.dispatchEvent(new CustomEvent('fx-range-set')); },   // a slider that follows this one re-reads it, as fxScrubber's apply does
      done: () => { if (FM.isAnimated(fx.params[p.key])) afterFx(); else commitH(); }   // fxScrubber's release
    });
    /* #1326 b, one width per card: the longest text this row can show, at its range's ends and one slow drag step inside each (its
       least, its greatest, and `fine` in from either: 299.9px), as the box writes them (a row without both ends: the value it holds
       now); m6rColumn sizes every box of the card for its longest row */
    const ends = (Number.isFinite(p.min) && Number.isFinite(p.max)) ? [p.min, p.max, p.max - hand.fine, p.min + hand.fine].map(hand.shown) : [hand.shown(read())];
    hand.widest = ends.reduce((a, s) => (s.length > a.length ? s : a), '');
    /* …and every text the box shows is this row's: today's row writes it too (a typed value, one it could not read, a followed
       row's), so this writes it again after, in the decimals above */
    box.addEventListener('change', hand.again);
    const resync = row._resync;
    if (resync) row._resync = () => { resync(); if (fx.params[p.key] == null) hand.again(); };
    row._m6r = hand;
    return row;
  }
  /* #1290, ONE RULER, ONE FEEL: the hand above, taken out of fxRulerV2 whole, so that an effect's row (fxRulerV2) and every other ruler
     in the inspector (rulerV2Strip, below) run the SAME code. `o` says where the hand goes and how the row keeps its value:
       host, strip, box        where the hand goes (the row for an effect, the strip itself for the rest), the ruler, the number's box
       cls, lit, litCls        the hand's class, and the element that carries litCls while it is held, gliding or turned
       label, min, max, step, dflt, gap   the row's numbers; unit decides the tenths (m6rFine), suffix is the box's own unit; k, what the
                               box says over what is stored (#1346: an amount of 0 to 1 in percent)
       read(), put(v), after(v), done()   the value as the row reads it, its write, what follows a write, a gesture's commit
       top()                   where the value ends for now, where that is short of max (Touch up's X and its width share the picture's 100 %)
       show(v, words), type()             the box's words (else an input's value) and the way to type (else the box, its number chosen)
     Returns the suite seam (row._m6r, strip._v2). */
  /* S71f (the review): RULERS THAT STILL WAIT. A wheel burst, a run of arrow keys and a glide write the value at once and make their undo step
     when they have been still for a moment, so ⌘Z inside that moment stepped back over two steps at once, and Redo could not bring the ruler's
     back. FM.flushPendingCommit (js/canvas-edit.js), which undo, redo and leaving the project call first, settles them as it does the
     camera's wheel. */
  const rulerWaits = new Set();
  FM.settleRulers = function () { Array.from(rulerWaits).forEach(f => { try { f(); } catch (e) {} }); };
  const rulerPeers = label => Array.from(document.querySelectorAll('#inspector-panel [role="slider"]')).filter(h => h.getAttribute('aria-label') === label);
  function rulerV2(o) {
    m6rLatch();
    const strip = o.strip, box = o.box || null;
    const step = +o.step > 0 ? +o.step : 1, fine = +o.fine > 0 ? +o.fine : m6rFine({ step: o.step, unit: o.unit });   // o.fine: a row's own slow grid
    const q = +strip.dataset.q > 0 ? +strip.dataset.q : step;
    const unitPx = q / TICK;                                   // value per screen px at x1: the tape moves with the finger
    const k = o.k > 0 ? o.k : 1, uStep = step * k;             // #1346: every number in here is the stored one; what the row says is k times it
    const prec = fxDecimals(uStep);
    /* #1326 b, round 3 (the logger's call of 9 Dec): the box shows the decimals the slow drag reaches (its grid, `fine`: 299.9px on a
       whole step with a unit, a half on Crossover's 5 % step) and never more, so a value the drag cannot land on (between two
       keyframes, or one a followed row takes) shows rounded to them: -19.05dB as -19.1dB */
    const dec = Math.max(prec, fxDecimals(fine * k));
    const gap = o.gap > 0 ? o.gap : 0, suffix = o.suffix != null ? o.suffix : (o.unit || '');
    const read = o.read;
    const shown = v => {
      if (o.strip && o.strip._says) return o.strip._says(v);   // the row's own words for a value, where its box writes them (Off, +5 st, ×1.2)
      const r = +(v * k).toFixed(dec);
      if (gap && r === 0) return 'Off';
      const off = Math.abs(r / uStep - Math.round(r / uStep)) > 1e-6;   // a tenth between two steps shows its decimal (a whole unit, none)
      return r.toFixed(off ? dec : prec) + suffix;
    };
    /* #1306 (review): the tape ends where its value does. Touch up's X stops at 100 % less the width, and the tape ran on to 100 over a value that
       stood still, so the way back began with that much of nothing */
    const top = () => (o.top ? Math.min(o.max, o.top()) : o.max);
    const bot = () => (o.bottom ? Math.max(o.min, o.bottom()) : o.min);   // #1386 FOG1: top's other end (Fog's Far stops at Near); none, o.min as before
    const clampV = v => Math.max(bot(), Math.min(top(), v));
    const snapTo = (v, grid) => Math.round(clampV(o.min + Math.round((v - o.min) / grid) * grid) * 1e6) / 1e6;
    const hit = el('div', o.cls);
    hit.tabIndex = 0;
    hit.setAttribute('role', 'slider');
    hit.setAttribute('aria-label', o.label);
    hit.setAttribute('aria-valuemin', String(o.min)); hit.setAttribute('aria-valuemax', String(o.max));
    const num = v => String(Math.round(v * 1e6) / 1e6);   // rounded as snapTo: a typed 1.2 came as 1.2000000000000002
    /* #1386 FOG1 (the review): `bottom` is said as `top` is, so a reader hears Far's real least value (Near), not the ruler's −2000 */
    const say = v => { if (o.top) hit.setAttribute('aria-valuemax', num(top())); if (o.bottom) hit.setAttribute('aria-valuemin', num(bot())); hit.setAttribute('aria-valuenow', num(v)); hit.setAttribute('aria-valuetext', shown(v)); };
    const show = v => { if (o.show) o.show(v, shown(v)); else if (box) box.value = shown(v); };
    let val = read(), cur = val, dirty = false, last = null;
    show(val); say(val);
    // S71l (#1290): the most it says it can be is read again as the keyboard comes to it: another value may have moved that since
    hit.addEventListener('focus', () => { if (o.top) hit.setAttribute('aria-valuemax', num(top())); if (o.bottom) hit.setAttribute('aria-valuemin', num(bot())); });
    const write = v => {
      if (off()) return;
      /* S71l: the stroke goes on from where a value in the gap lands, as today's ruler does (tickStrip): Tempo's first pixel up from Off is 40,
         and the running value stayed at 1, so the next forty units of the drag, or a glide's whole run, moved nothing */
      if (gap) { const g = offGapSnap(gap, v, last != null ? last : read()); if (g !== v) { v = g; cur = g; } }
      if (v === last) return;
      last = v; val = v; dirty = true;
      o.put(v);
      show(v); say(v);
      strip._sync(v);
      if (o.after) o.after(v);
    };
    const release = () => {
      rulerWaits.delete(settleNow);
      last = null;
      if (!dirty) return;
      dirty = false;
      /* S71f (the review): a step on a value with keyframes draws the panel again, and the hand that had the keys went with it, so the next
         arrow key moved the layer: the hand drawn in its place takes them */
      const at = document.activeElement === hit ? rulerPeers(o.label).indexOf(hit) : -1, ring = at >= 0 && hit.matches(':focus-visible');
      o.done();
      if (at >= 0 && !hit.isConnected) { const next = rulerPeers(o.label)[at]; if (next) { try { next.focus({ preventScroll: true, focusVisible: ring }); } catch (e) {} } }
    };
    const calm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let drag = null, pend = null, raf = 0, gliding = false, glideGain = 1, hold = 0, holdDir = 0, grid0 = 0;   // grid0: the grid the stroke last landed on
    let burst = 0, busy = false, wAcc = 0, lastType = '', tapAt = 0, tapX = 0, justDragged = false;
    const detents = [];
    [o.dflt, 0].forEach(d => { if (typeof d === 'number' && d > o.min && d < o.max && detents.indexOf(d) < 0) detents.push(d); });
    const lit = () => o.lit.classList.toggle(o.litCls, !!(drag || gliding || busy));
    const buzz = () => { if ((lastType === 'touch' || lastType === 'pen') && navigator.vibrate) { try { navigator.vibrate(6); } catch (e) {} } };
    // dpx: screen px along the ruler, signed so that positive raises the value
    const apply = (dpx, speed, rate, src) => {
      const g = src === 'glide' ? glideGain : (src === 'pad' ? 1 : m6rGain(speed) * rate);
      const isFine = src !== 'glide' && g < M6R.fineGain, grid = isFine ? fine : step;
      /* a stroke that slows from whole steps to tenths (or speeds up) goes on from the number on show: the running value behind a
         whole step can sit half a step away from it (52.6 shows as 53), and a tenth more must be 53.1, not 52.7 */
      if (grid !== grid0) { if (grid0 && last != null) cur = last; grid0 = grid; }
      if (hold > 0 && src === 'drag') {
        if (dpx && Math.sign(dpx) !== holdDir) hold = 0;
        else { const use = Math.min(hold, Math.abs(dpx)); hold -= use; dpx -= Math.sign(dpx) * use; if (hold > 0 || !dpx) return true; }
      }
      const before = cur;
      let next = clampV(before + dpx * g * unitPx);
      if (src === 'drag' && speed < M6R.detentMaxSpeed) {
        for (let i = 0; i < detents.length; i++) {
          const d = detents[i];
          if ((before - d) * (next - d) < 0 || (next === d && before !== d)) { next = d; hold = M6R.detentPx; holdDir = Math.sign(dpx); buzz(); break; }
        }
      }
      if (next !== before && (next === bot() || next === top())) buzz();   // #1386 FOG1: the wall at `bottom` buzzes as top's does (bot() is o.min without one)
      cur = next;
      let w = snapTo(next, grid);
      if (last != null && (w - last) * dpx < 0) w = last;   // and a coarser grid never shows a number back past the one on show, against the stroke
      write(w);
      return next !== before;
    };
    const settle = () => { cur = val; lit(); release(); };
    const settleNow = () => { clearTimeout(burst); busy = false; wAcc = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } gliding = false; settle(); };   // S71f: for rulerWaits
    const stopGlide = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } if (gliding) { gliding = false; settle(); } };
    const startGlide = (v0, mouse) => {
      const G = M6R.glide;
      if (calm()) return false;
      let v = Math.max(-G.maxV, Math.min(G.maxV, v0 || 0));
      if (Math.abs(v) < (mouse ? G.minMouse : G.minTouch)) return false;
      glideGain = Math.min(G.maxGain, m6rGain(Math.abs(v)));
      gliding = true; rulerWaits.add(settleNow);
      let t = performance.now();
      const frame = now => {
        if (!hit.isConnected) { raf = 0; gliding = false; release(); return; }   // the panel was rebuilt under it: keep what it reached
        const dt = Math.max(0, Math.min(48, now - t)); t = Math.max(t, now);   // a frame's own time can be a hair before the release's
        if (!dt) { raf = requestAnimationFrame(frame); return; }
        v *= Math.pow(G.fric, dt / 16.67);
        const alive = apply(-v * dt, Math.abs(v), 1, 'glide');
        if (alive && Math.abs(v) > G.stop) raf = requestAnimationFrame(frame);
        else { raf = 0; gliding = false; settle(); }
      };
      raf = requestAnimationFrame(frame);
      return true;
    };
    const begin = (e, from) => {
      const x = from ? from.x : e.clientX, t0 = from ? from.t : e.timeStamp;
      /* #1306: a key's or a notch's step that still waits is the drag's own now. Its moment ran out in the middle of the drag, which made two steps
         of it for undo and, on a value with keyframes, drew the panel again and took the ruler from under the hand */
      stopGlide(); clearTimeout(burst); busy = false; wAcc = 0;
      val = read(); cur = val; hold = 0; last = null;
      drag = { id: e.pointerId, type: e.pointerType, x: x, t: t0, v: 0, fine: false, trail: [{ x: x, t: t0 }], moved: 0 };
      try { hit.setPointerCapture(e.pointerId); } catch (err) {}
      lit();
    };
    const move = e => {
      const d = drag, G = M6R.glide;
      const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
      for (let i = 0; i < evs.length; i++) {
        const ce = evs[i], x = ce.clientX;
        const t = ce.timeStamp > d.t ? ce.timeStamp : d.t + 1;
        const dt = Math.max(1, Math.min(100, t - d.t)), dx = x - d.x;
        d.v += (Math.abs(dx) / dt - d.v) * (1 - Math.exp(-dt / M6R.tau));
        d.x = x; d.t = t;
        if (!dx) continue;
        d.moved += Math.abs(dx);
        d.trail.push({ x: x, t: t });
        while (d.trail.length > 2 && d.trail[1].t <= t - G.win) d.trail.shift();
        const rate = fineRate(ce.clientY, strip);
        d.fine = rate < 1 || m6rGain(d.v) * rate < M6R.fineGain;
        apply(-dx, d.v, rate, 'drag');   // push the tape: drag left to raise, as today's ruler
      }
    };
    const releaseV = e => {
      const G = M6R.glide, tr = drag.trail, lastS = tr[tr.length - 1];
      if (e.timeStamp - lastS.t > G.rest) return 0;              // parked before letting go: no glide
      let i = tr.length - 1;
      while (i > 0 && tr[i - 1].t >= lastS.t - G.win) i--;
      if (i === tr.length - 1 && i > 0) i--;
      const dt = lastS.t - tr[i].t;
      return dt >= 8 ? (lastS.x - tr[i].x) / dt : 0;
    };
    const end = (e, cancelled) => {
      const d = drag; if (!d) return;
      const v0 = cancelled ? 0 : releaseV(e);
      justDragged = d.moved >= 3;
      drag = null;
      try { hit.releasePointerCapture(d.id); } catch (err) {}
      if (!cancelled && !d.fine && startGlide(v0, d.type === 'mouse')) { lit(); return; }
      settle();
    };
    /* S71l (#1290): typing makes the step that still waits (a key's, a notch's, a glide's) before the box opens. Its moment used to run out while he
       typed, and on a value with keyframes that drew the panel again and took the box, with what he had typed, from under his hands. Drawn again here,
       it is the box of the hand in this one's place that opens (hit._type) */
    const off = () => !!hit.closest('.fx-overridden');   // S71l: greyed, another setting switches it off (markOverridden): the keyboard moves it no more than a pointer does
    const openType = () => {
      if (off()) return;
      const at = rulerPeers(o.label).indexOf(hit);
      if (busy || gliding) settleNow();
      if (!hit.isConnected) { const next = rulerPeers(o.label)[at]; if (next && next._type) next._type(); return; }
      if (o.type) { o.type(); return; }
      try { box.focus({ preventScroll: true }); box.select(); } catch (err) {}
    };
    hit._type = openType;
    // a wheel burst or a run of key presses is one undo step, written once it has been still for a moment (S71l: turned in the middle of a drag, it is the drag's, written as he lets go)
    const touchBurst = () => { if (drag || off()) return; busy = true; rulerWaits.add(settleNow); lit(); clearTimeout(burst); burst = setTimeout(() => { busy = false; wAcc = 0; settle(); }, M6R.burstMs); };
    hit.addEventListener('pointerdown', e => {
      e._fmHand = true;   // #1290: a press on the hand is the hand's: tickStrip's own drag and glide stand down for it (the hand inside a strip)
      if (drag || pend) { if (e.pointerId !== (drag ? drag.id : pend.id)) e.preventDefault(); return; }   // one finger drives it
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      justDragged = false; lastType = e.pointerType;
      stopGlide();
      if (e.pointerType === 'mouse') { e.preventDefault(); try { hit.focus({ preventScroll: true }); } catch (err) {} begin(e); return; }
      pend = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    });
    hit.addEventListener('pointermove', e => {
      if (pend && e.pointerId === pend.id) {
        const dx = e.clientX - pend.x, dy = e.clientY - pend.y;
        if (Math.abs(dx) < M6R.lock && Math.abs(dy) < M6R.lock) return;
        const pd = pend; pend = null;
        if (Math.abs(dy) > Math.abs(dx)) return;                 // a scroll: the panel has it
        begin(e, pd);                                            // measured from where the finger landed
      }
      if (!drag || e.pointerId !== drag.id) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { end(e); return; }
      move(e);
    });
    hit.addEventListener('pointerup', e => { if (pend && e.pointerId === pend.id) { pend = null; return; } if (drag && e.pointerId === drag.id) end(e); });
    hit.addEventListener('pointercancel', e => { if (pend && e.pointerId === pend.id) pend = null; if (drag && e.pointerId === drag.id) end(e, true); });
    hit.addEventListener('lostpointercapture', e => { if (e.target === hit && drag && e.pointerId === drag.id) end(e); });
    /* no blocking touchmove listener (the prototype had one): the hand's touch-action is pan-y, as today's ruler's, so a sideways
       drag is never a scroll, and a listener that could cancel would make every scroll that starts on a ruler wait for the page */
    hit.addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });
    hit.addEventListener('dblclick', e => { e.preventDefault(); openType(); });
    // a second quick tap types on a phone too (no dblclick there); on click, so it is the tap that may raise the keyboard
    hit.addEventListener('click', e => {
      if (lastType === 'mouse' || justDragged) { justDragged = false; return; }
      if (e.timeStamp - tapAt < M6R.tapMs && Math.abs(e.clientX - tapX) < M6R.tapPx) { tapAt = 0; openType(); }
      else { tapAt = e.timeStamp; tapX = e.clientX; }
    });
    hit.addEventListener('wheel', e => {
      if (e.ctrlKey) return;   // S71f: Ctrl and the wheel, and a trackpad's pinch, are the page's zoom, never a value
      if (box && document.activeElement === box) return;
      const now = performance.now();
      if (now - _m6rWheelAt < M6R.latchMs) { _m6rWheelAt = now; return; }   // still scrolling the panel: let it
      e.preventDefault();
      stopGlide();
      if (!busy) { val = read(); cur = val; last = null; }
      const k = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 400 : 1);
      let dx = e.deltaX * k, dy = e.deltaY * k;
      if (e.shiftKey && Math.abs(dx) > Math.abs(dy)) { dy = dx; dx = 0; }   // Shift+wheel arrives as deltaX on Windows and macOS
      if (Math.abs(dy) >= Math.abs(dx)) {
        let n;
        if (e.deltaMode === 1) n = Math.max(1, Math.round(Math.abs(dy) / 48));
        else if (Math.abs(dy) >= 50) n = Math.max(1, Math.round(Math.abs(dy) / 100));   // a mouse wheel's notch
        else { wAcc += Math.abs(dy) * Math.sign(-dy); const whole = Math.trunc(wAcc / 20); wAcc -= whole * 20; n = Math.abs(whole); if (!n) { touchBurst(); return; } dy = -whole; }
        const size = e.shiftKey ? step * 10 : (e.altKey ? fine : step);
        write(snapTo(val - Math.sign(dy) * n * size, fine));
        cur = val;
      } else apply(dx, 0.3, 1, 'pad');                          // a sideways trackpad swipe pushes it like a drag
      touchBurst();
    }, { passive: false });
    /* #1306: a key stops a glide where it stands, as a press and the wheel do: the next frame took Home's value away again. No step is made for the
       flick here, the key's own a moment later holds both: made now it would draw the panel of a value with keyframes again, and Enter's box and the
       ruler that had the keys would be gone */
    const halt = () => { if (gliding) { cancelAnimationFrame(raf); raf = 0; gliding = false; lit(); } };
    hit.addEventListener('keydown', e => {
      const s = e.shiftKey ? step * 10 : (e.altKey ? fine : step);
      if (!busy) { val = read(); cur = val; last = null; }
      let v = null;
      switch (e.key) {
        case 'ArrowRight': case 'ArrowUp': v = val + s; break;
        case 'ArrowLeft': case 'ArrowDown': v = val - s; break;
        case 'PageUp': v = val + step * 10; break;
        case 'PageDown': v = val - step * 10; break;
        case 'Home': v = o.min; break;
        case 'End': v = o.max; break;
        case 'Enter': case 'F2': e.preventDefault(); e.stopPropagation(); openType(); return;
        default: return;
      }
      e.preventDefault(); e.stopPropagation();   // a key the ruler used is the ruler's: the app's shortcuts (nudge, Home / End) never see it
      halt(); write(snapTo(v, fine)); cur = val;
      touchBurst();
    });
    o.host.appendChild(hit);
    /* suite seam: one stroke through the same arithmetic a pointer drives (synthetic pointers cannot be captured, queue 455's note),
       then the release; and what the row would land on. #1290: and a flick's glide, from a release at v0 px/ms */
    return {
      hit: hit, fine: fine, unitPx: unitPx, shown: shown,
      stroke: (dpx, speed, rate) => { if (!drag && !gliding && !busy) { val = read(); cur = val; last = null; hold = 0; } return apply(dpx, speed, rate || 1, 'drag'); },
      settle: () => settle(),
      again: () => { const v = read(); show(v); say(v); },   // the box in this hand's words, after something else wrote it
      say: v => { if (hit.getAttribute('aria-valuenow') !== String(v)) say(v); },   // the number alone, as a screen reader hears it
      glide: (v0, mouse) => { if (!drag && !gliding && !busy) { val = read(); cur = val; last = null; hold = 0; } const on = startGlide(v0, !!mouse); lit(); return on; },
      gliding: () => gliding
    };
  }
  /* #1326 b, ONE WIDTH PER CARD (the logger's call of 9 Dec). Every value box of an open effect is as wide as the longest value any
     of its settings can show: for each setting the longest of its least, its greatest and one slow drag step in from each, as its
     box writes them (fxRulerV2's `widest`; a setting without range ends counts the value it holds; the box rounds anything else to
     the decimals the drag reaches, so nothing it shows is longer). The open row (the card) carries that count of characters
     as --fx-m6r-ch, and tools/look/layout/effects.css makes each box that many of its own monospaced figures plus its padding and
     its edges, never under the board's 72 px (62 on a computer). So the curves and the boxes stand in one column down the card,
     a box does not change width while its value is dragged, and Safari draws the same column as Chrome. Only the card's own rows
     count (a filter's children are cards of their own). Under the look only: with it off no row is .fx-m6r and the card carries
     nothing. */
  function m6rColumn(card, body) {
    if (!frameLook() || !card || !body) return;
    let n = 0;
    body.querySelectorAll(':scope > .fx-scrub-row.fx-m6r').forEach(r => { if (r._m6r) n = Math.max(n, r._m6r.widest.length); });
    if (n > 0) card.style.setProperty('--fx-m6r-ch', String(n));
  }
  FM._m6r = { gain: m6rGain, fine: m6rFine, M6R: M6R };   // the feel's numbers: the text editor's Size drags by them (#1331, js/text-edit.js sizeHand), and the 1255 M6r tests read them

  /* #1326 a + #1325, AN OPEN EFFECT'S HEAD ON A COMPUTER (option A+C; the logger's call of 9 Dec, "It never breaks a word, keeps every
     control in its row and leaves no blank slot"). The Full editor's open effect on a computer (m6r3On: shapeIA2rOn's test, and the
     window wider than 700 px when the panel is drawn, as fxFoldM6r asks) is marked .fx-m6r3, and tools/look/layout/effects.css lays its
     head out by the card's own width: the chevron, Hide, More and the bin pinned to the head's first line whatever the name is (#1351
     item 1), the name between them from 200 px of card, under them on a line of its own in less. An
     audio effect's Hear is drawn in the card's first row (audioFxRow). CSS cannot measure a word, so m6r3Fit sizes the name: the largest
     whole pixel from the card's own size (20 px) down to 12 at which its longest word fits the first line's middle (the ends effects.css
     declares as --m6r3-l and --m6r3-r wherever that line can hold a name). When even 12 px cannot hold it there (a long name of his own)
     the card is marked .fx-m6r3-own and the name takes the line under the controls, sized the same way to that line. Never a broken
     word. A panel's open cards are watched together as soon as it is built, and each one on the page is fitted then, before it is
     painted; after that ONE ResizeObserver per card fits it again when the card's width changes (the window, a scrollbar, the panel),
     on the next frame: a size changed inside the observer's own report is the loop error #970 met. A card that is not on the page when
     its panel is built is observed all the same, and fitted the frame after its observer first reports it on the page (#1326 a's
     review, 11 Dec). A card the panel was rebuilt without is released: its observer disconnects when it reports the card gone from the
     page (a card out of the page reports no size), and every panel built with an open card sweeps the cards not on the page, one never
     put there too, so a panel rebuilt any number of times keeps one observer per open card. A card grown by no more than M6R3_SLACK px
     whose name has no less room than it was fitted to keeps its size (it still fits), so a scrollbar that comes and goes with the
     name's height cannot flip it back and forth. (The room can shrink as a card grows: at 240 px of card the ends go back to the
     board's, which take 15 px more.) */
  const M6R3_FLOOR = 12, M6R3_SLACK = 20;
  const m6r3Cards = new Map();   // an open card watched (on the page, or not yet there), and its ResizeObserver
  let m6r3New = null;            // the open cards of the panel being built, watched together once it is built
  function m6r3On() {
    return shapeIA2rOn() && !(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  }
  function m6r3Drop(card) {
    const ro = m6r3Cards.get(card);
    if (!ro) return;
    ro.disconnect(); m6r3Cards.delete(card);
  }
  function m6r3Watch(card) {
    card.classList.add('fx-m6r3');
    if (m6r3New) { m6r3New.push(card); return; }
    m6r3New = [card];
    queueMicrotask(() => {
      const cards = m6r3New; m6r3New = null;
      m6r3Cards.forEach((ro, c) => { if (!c.isConnected) m6r3Drop(c); });
      cards.forEach(m6r3Observe);
    });
  }
  function m6r3Observe(card) {
    if (m6r3Cards.has(card)) return;
    let on = card.isConnected, frame = 0;
    if (on) m6r3Fit(card, false);
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => {
      if (!card.isConnected) { if (on) m6r3Drop(card); return; }   // not on the page yet: waited for
      on = true;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (card.isConnected) m6r3Fit(card, true); else m6r3Drop(card); });
    });
    m6r3Cards.set(card, ro);
    ro.observe(card);
  }
  function m6r3Fit(card, again) {
    if (!card.classList.contains('fx-m6r3')) return;
    const head = card.querySelector(':scope > .fx-swipe-wrap > .fx-head'), name = head && head.querySelector(':scope > .fx-name');
    const t = name && name.firstChild, words = (t && t.nodeType === 3 && t.data.match(/\S+/g)) || [];
    if (!words.length) return;
    const w = head.getBoundingClientRect().width;
    if (!(w > 0)) return;   // not drawn (the panel folded away): fitted when it is
    const hs = getComputedStyle(head), L = parseFloat(hs.getPropertyValue('--m6r3-l')), R = parseFloat(hs.getPropertyValue('--m6r3-r'));
    const one = L >= 0 && R >= 0, st = card._m6r3;
    const room = one ? w - parseFloat(hs.borderLeftWidth) - parseFloat(hs.borderRightWidth) - L - R : 0;   // between the chevron and Hide
    if (again && st && st.one === one && w >= st.w - 0.5 && w <= st.w + M6R3_SLACK && room >= st.room - 0.5) return;   // the same width, or no more than a scrollbar wider, with no less room
    card._m6r3 = { w: w, one: one, room: room };
    const rg = document.createRange(), ws0 = name.style.whiteSpace;
    name.style.fontSize = '';
    const from = Math.max(M6R3_FLOOR, Math.round(parseFloat(getComputedStyle(name).fontSize)) || 20);
    name.style.whiteSpace = 'nowrap';
    const widest = px => {
      name.style.fontSize = px + 'px';
      let most = 0, at = 0;
      words.forEach(wd => { const i = t.data.indexOf(wd, at); at = i + wd.length; rg.setStart(t, i); rg.setEnd(t, at); most = Math.max(most, rg.getBoundingClientRect().width); });
      return most;
    };
    const fit = room => { for (let px = from; px >= M6R3_FLOOR; px--) if (widest(px) + 0.1 <= room) return px; return 0; };
    let size = one ? fit(room) : 0;
    card.classList.toggle('fx-m6r3-own', one && !size);
    if (!size) { name.style.fontSize = from + 'px'; size = fit(name.getBoundingClientRect().width) || M6R3_FLOOR; }
    name.style.whiteSpace = ws0;
    name.style.fontSize = size + 'px';
  }
  /* …and when a face finishes loading (a first start can build the panel before the display face is in) every open card is fitted
     again: its words have new widths while its own width has not changed, so no observer would report it */
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => m6r3Cards.forEach((ro, c) => { if (c.isConnected) m6r3Fit(c, false); }));
  /* #1290, ONE RULER, ONE FEEL (PICKS row 162's hand; REQUESTS.md #1290 and #1303): ONLY while the new look is on (frameLook()), every
     other ruler in the inspector, tickStrip's (a shape's size, Mixing's Opacity on a computer, Volume, the Filters' Strength, and every
     rangeRow, kfNumRow and kfScaledRow, Speed's in Simple among them), takes the hand an effect's row has: rulerV2, the same code. The
     hand goes INSIDE the strip, laid over the tape (tools/look/layout/effects.css), and drives the value through the ruler's own read,
     apply and release (tickStrip keeps them on the strip as strip._o); tickStrip's own drag and glide stand down for a press the hand
     marked (e._fmHand). x: the label; the unit that decides the tenths (none where the row's own write keeps whole steps or a count);
     the box's unit; a put that keeps a tenth where the row's apply would round it; how the box shows the number; how to type. With the
     look off this returns at once and the ruler is today's to the element. */
  function rulerV2Strip(strip, box, x) {
    if (!frameLook() || !strip || !strip._o || typeof strip._sync !== 'function' || strip.querySelector(':scope > .fx-v2-hit')) return strip;
    const o = strip._o; x = x || {};
    const step = +o.step > 0 ? +o.step : 1, inBox = !!(box && box.tagName === 'INPUT');
    strip.classList.add('fx-v2');
    strip._v2 = rulerV2({
      host: strip, strip: strip, box: box || null, cls: 'fx-v2-hit', lit: strip, litCls: 'fx-v2-on',
      label: x.label || (box && box.getAttribute && box.getAttribute('aria-label')) || 'Value',
      min: o.min, max: o.max, step: step, unit: x.unit != null ? x.unit : (o.unit || ''), fine: x.fine || 0, suffix: x.suffix != null ? x.suffix : (o.unit || ''), dflt: o.dflt, gap: 0,
      top: x.top || null, bottom: x.bottom || null,
      read: () => { const v = +o.read(); return isFinite(v) ? v : o.min; },
      put: x.put || (v => { o.apply(v); }),
      /* the row's own apply writes its box; a tenth between two steps, which its words would round away, is written over them */
      show: x.show || ((v, words) => { if (inBox && Math.abs(v / step - Math.round(v / step)) > 1e-6) box.value = words; }),
      done: () => { o.release(); },
      type: x.type || null
    });
    /* #1306 (review): WHATEVER MOVES THE TAPE, THE HAND SAYS THE NUMBER. A value typed in the box, the playhead over a keyframed one and another
       control of the same setting moved the tape alone, and a screen reader went on hearing the number from before */
    const tape = strip._sync;
    strip._sync = v => { tape(v); strip._v2.say(v); };
    return strip;
  }
  FM._rulerHand = rulerV2Strip;   // the hand for a ruler built outside this file (FM._tickStrip's), and the suite's way to one
  /* S71l (#1290): a number the box writes back, in the hand's own words under the look: a tenth that was typed, or that a slow drag left, was shown as
     a whole one while the tenth was what the row kept. With the look off, in today's decimals and unit */
  function rulerWords(strip, v, prec, unit) { return strip._v2 ? strip._v2.shown(v) : v.toFixed(prec) + unit; }
  /* the unit a rangeRow's label names ('Speed %', 'Reduction (dB)'), so a slow drag there lands on tenths; none (a count) lands on steps */
  function rulerUnit(label) { const m = /(?:\s(%)|\((%|s|dB|px|°)\))\s*$/.exec(String(label || '')); return m ? (m[1] || m[2]) : ''; }

  /* #1255 M6r, THE PHONE'S FOLD ROW (M6r-{dark,light}-phone .fold; the logger's call of 5 Dec: the way back to the category and its
     siblings without reopening the browser). Under the new look on a phone, an open effect on the layer's own stack starts with one
     row: Back to <its category> (the browser opened on that category) and the category's minis, the open effect and its nearest
     siblings in the browser's order (eight at most, a strip that scrolls sideways), each the browser's own live picture
     (FM.fxBrowser.thumbFor), 52 x 40; one already on the layer is ringed in the vermilion ink with the check on its corner. A tap on
     one on the layer opens it here; on one that is not, adds it by the browser's one add path (FM.fxBrowser.addTo: the same push,
     the same recents, the same landing on its controls). A computer draws the browser's own column instead (#1289), so nothing is
     built there. Every word goes in by textContent; the drawings are fixed strings. */
  const FOLD_ICO = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
  };
  function fxFoldM6r(row, layer, fx, reg) {
    if (!frameLook() || !row || !layer || !fx || !reg || !reg.category || !FM.fxBrowser || !FM.fxBrowser.thumbFor || !FM.fxBrowser.addTo) return;
    if (window.matchMedia && !window.matchMedia('(max-width: 700px)').matches) return;
    const cat = (FM.fxRegistry.categories() || []).filter(c => c.key === reg.category)[0];
    const sibs = (FM.fxRegistry.byCategory(reg.category) || []).filter(r => r && !r.hidden);
    const at = sibs.findIndex(r => r.type === fx.type);
    if (!cat || at < 0 || sibs.length < 2) return;
    const n = Math.min(8, sibs.length), from = Math.max(0, Math.min(at - 1, sibs.length - n));
    const fold = el('div', 'fx-m6r-fold');
    const back = el('button', 'fx-m6r-back'); back.type = 'button'; back.setAttribute('aria-label', 'Back to ' + cat.label);
    back.insertAdjacentHTML('afterbegin', FOLD_ICO.back);
    const words = el('span', 'fx-m6r-back-t'); words.appendChild(el('span', null, 'Back to')); words.appendChild(el('b', null, cat.label));
    back.appendChild(words);
    back.addEventListener('click', () => { FM.fxBrowser.open(layer); if (FM.fxBrowser._openCategory) { try { FM.fxBrowser._openCategory(reg.category); } catch (e) {} } });
    fold.appendChild(back);
    const strip = el('div', 'fx-m6r-minis'); strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', cat.label + ' effects');
    sibs.slice(from, from + n).forEach(r => {
      const mine = (layer.effects || []).filter(e => e && e.type === r.type)[0] || null;
      const b = el('button', 'fx-m6r-mini' + (mine ? ' on' : '')); b.type = 'button'; b.dataset.fxid = r.type; b.setAttribute('aria-label', r.label);
      b.setAttribute('aria-pressed', mine ? 'true' : 'false');
      const t = FM.fxBrowser.thumbFor(r.type); if (t) b.appendChild(t);
      if (mine) { const ck = el('span', 'fx-m6r-ck'); ck.innerHTML = FOLD_ICO.check; b.appendChild(ck); }
      b.addEventListener('click', () => {
        const now = (layer.effects || []).filter(e => e && e.type === r.type)[0];
        if (now) { (layer.effects || []).forEach(e => { e._expanded = (e === now); }); kfNavSync(); FM.inspector.refresh(); return; }
        FM.fxBrowser.addTo(layer, r.type);
      });
      strip.appendChild(b);
    });
    fold.appendChild(strip);
    row.insertBefore(fold, row.firstChild);
  }

  // Segmented control (e.g. Mirror direction) — no slider, no keyframe.
  // A tick box for a param that switches a whole behaviour on, rather than picking between two equal
  // options. `note` explains what it does to the controls under it — which is the point of using a
  // tick box here at all: a segmented control implies "one of these two", a tick implies "this takes over".
  /* `after` (#482 polish 7.1): what a flip commits through — the audio rows pass afterAudioFx, so the live preview re-syncs
     (a toggle can change the audio graph). The visual rows pass nothing and keep their own three lines below. */
  function fxToggle(fx, p, after) {
    /* An ABSENT key shows its `legacy` where it has one, as fxSegment and markOverridden already read it (#482 polish 7.1):
       this read the default, so a Squircle Corners saved before Continuous curve existed (legacy 0, drawn without it)
       showed the box ticked. */
    const on = !!(fx.params[p.key] == null ? (p.legacy != null ? p.legacy : p.default) : fx.params[p.key]);
    const row = el('div', 'fx-tog-row' + (on ? ' on' : ''));
    const btn = el('button', 'fx-tog');
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', String(on));
    btn.innerHTML = '<span class="fx-tog-box">' + (on ? '<span class="fx-tog-tick"></span>' : '') + '</span>' +
                    '<span class="fx-tog-label"></span>';
    btn.querySelector('.fx-tog-label').textContent = p.label;
    btn.addEventListener('click', () => {
      fx.params[p.key] = on ? 0 : 1;
      if (after) { after(); return; }
      FM.requestRender(); FM.inspector.refresh(); if (FM.history) FM.history.commit();
    });
    row.appendChild(btn);
    if (p.note) { const n = el('div', 'fx-tog-note'); n.textContent = p.note; row.appendChild(n); }
    return row;
  }

  /* S71l (#1290): a greyed row is dead to a pointer by its stylesheet; its ruler's hand leaves the Tab order with it, and comes back with it */
  function m6rStop(row, on) { const hand = row.querySelector(':scope > .fx-m6r-hit'); if (hand) hand.tabIndex = on ? 0 : -1; }
  /* A CONTROL THAT ANOTHER CONTROL SWITCHES OFF says so (queue 482, and queue 904 for segments and several
     live values). Lifted out of the slider loop so a SEGMENT can use it too: Tiles' Repeat is dead in Grid. */
  function markOverridden(row, fx, p, reg) {
    if (!p.overriddenBy) return;
    const ctrl = reg.params.find(q => q.key === p.overriddenBy);
    const raw = fx.params[p.overriddenBy];
    /* An ABSENT controller renders at its LEGACY value when it has one, not its default — the kernel falls back to
       legacy so an old instance keeps its look, and fxSegment highlights the same button. Reading the default here
       marked the wrong control dead on an old project: a Tiles saved before Layout existed DRAWS as Grid (legacy 1),
       and would have been told its Tiles slider did nothing. (queue 904) */
    const cur = (raw == null) ? (ctrl && (ctrl.legacy != null ? ctrl.legacy : ctrl.default)) : raw;
    /* ⚠️ A TICK BOX AND A LIST OF MODES ARE NOT THE SAME TEST (queue 482).
       This was written for a TOGGLE, where truthy means "the override is on", and it was then
       pointed at two SEGMENT controls, where truthy just means "any option except the first".
       So it locked the slider in exactly the mode the slider is FOR, and left it looking live
       in the modes where it does nothing:
       · HSL Bands → Custom greyed out "Custom centre" and "Custom width" — and the row is
         `pointer-events: none`, so choosing Custom gave you a band you could not customise.
       · Frame Stutter → Strobe greyed out "Strobe on-time", its only mode.
       · Either of them on the FIRST option (Red / Hold) left both sliders bright and inert.
       `liveWhen` says which value of the controlling param actually uses this slider; without
       it the old truthy test stands, which is right for the real toggle (Rounded Corners). */
    let active, why;
    /* A KEYFRAMED CONTROLLER IS SEVERAL VALUES, NOT ONE (queue 913). `cur` was the stored {kf:[…]} object, so
       Number(cur) was NaN, `!(NaN > 0)` was true, and keyframing Shading greyed out and LOCKED Light from on all 15
       solids and Page Curl — the row is pointer-events:none — while Shading never came near 0. Smear locked Smear
       length and Twinkle locked Twinkle speed the same way, 18 rows in all, keyframes already on them included.
       A row is dead only if it is dead at EVERY keyframe: a controller that passes through a value which uses the
       row makes it live, and it must stay editable. A plain value is a list of one, so an unanimated controller is
       judged exactly as before. (An empty track evaluates to 0, as evalProp reads it.) */
    const vals = FM.isAnimated(raw) ? (raw.kf.length ? raw.kf.map(k => k.v) : [0]) : [cur];
    /* LIVE ABOVE a level, not at one value (queue 904): Starfield's Twinkle speed does nothing while Twinkle is 0,
       and Twinkle is a slider, not a set of modes, so no single `liveWhen` value could say it. */
    /* DEAD AT ONE VALUE (#482 3.6 review): Bass at does nothing while Bass is 0 dB, and Bass cuts as well as boosts, so
       "above 0" would grey it under a cut, where it is the whole control. Judged over the keyframes like the rest. */
    /* The level is said as its own control shows it (#1346): Shading runs from 0% to 100%, so its row waits for "above 0%", not "above 0". */
    const U = FM.fxUnitOf(ctrl), said = v => U.unit === '%' ? +(v * U.k).toFixed(2) + '%' : v;
    if (p.deadAt !== undefined) {
      active = vals.every(v => Number(v) === Number(p.deadAt));
      why = 'Not used when ' + ((ctrl && ctrl.label) || p.overriddenBy) + ' is ' + (p.deadAtText != null ? p.deadAtText : said(p.deadAt));
    } else if (p.liveAbove !== undefined) {
      active = vals.every(v => !(Number(v) > Number(p.liveAbove)));
      why = 'Only used when ' + ((ctrl && ctrl.label) || p.overriddenBy) + ' is above ' + said(p.liveAbove);
    } else if (p.liveWhen !== undefined) {
      /* SEVERAL live values allowed (queue 904): Gradient Overlay's Angle steers Linear AND Conic and only Radial
         ignores it, which a single value could not say. */
      const lives = Array.isArray(p.liveWhen) ? p.liveWhen : [p.liveWhen];
      active = vals.every(c => lives.every(v => Number(c) !== Number(v)));
      const opts = (ctrl && ctrl.options) || [];
      const lbl = lives.map(v => {
        for (let oi = 0; oi < opts.length; oi++) {
          const o = opts[oi], val = Array.isArray(o) ? o[0] : oi;
          if (Number(val) === Number(v)) return Array.isArray(o) ? o[1] : o;
        }
        return String(v);
      }).join(' or ');
      // liveWhenText (#482 polish 8.7): a word for the live value where its number would say nothing ("Tempo is Off").
      why = 'Only used when ' + ((ctrl && ctrl.label) || p.overriddenBy) + ' is ' + (p.liveWhenText != null ? p.liveWhenText : lbl);
      /* EVERY OPTION BUT ONE (#482 2.3 review): "Only used when Rhythm is Steady or Double hit or Build-up" was a 382 px
         pill that cannot wrap, cut off at '…OR BUIL' on the phone and '…OR DOU' on the PC — in the DEFAULT state of every
         Flash (darken). Three or more live options with one that ignores the row: name that one instead. */
      const deadOpts = opts.map((o, oi) => Array.isArray(o) ? o : [oi, o]).filter(o => lives.every(v => Number(o[0]) !== Number(v)));
      if (lives.length >= 3 && deadOpts.length === 1) why = 'Not used when ' + ((ctrl && ctrl.label) || p.overriddenBy) + ' is ' + deadOpts[0][1];
    } else {
      active = vals.every(v => !!v);
      why = 'Overridden by ' + ((ctrl && ctrl.label) || p.overriddenBy);
    }
    /* A SENTENCE OF ITS OWN (#1175, the logger's call on the 11 Dec pictures): ASCII Art's Picture brightness built Only used when
       Background is The picture, dimmed, 48 capitals that broke onto two lines on a 390 phone. `ovrText` replaces the built sentence
       whole (Only used with The picture, dimmed: the words of Lens Flare's liveAlsoText); a row that does not declare it is as before. */
    if (p.ovrText) why = p.ovrText;
    /* A SECOND WAY TO BE LIVE (#1246 r5): Lens Flare's Rotation turns the rays AND the Hexagon ghosts, so at Rays 0 it is still the
       control while there are Hexagon ghosts — and greyed it was pointer-events:none while it turned them. `liveAlso` lists conditions
       (each { by, liveAbove | liveWhen }, judged over keyframes like the rest: one value that uses the row is enough); when every one
       of them can hold, the row is live whatever overriddenBy says. alsoGate is the opposite (a second way to be dead). */
    if (active && Array.isArray(p.liveAlso) && p.liveAlso.length) {
      const canLive = c => {
        const cp = reg.params.find(q => q.key === c.by), rv = fx.params[c.by];
        const cv = (rv == null) ? (cp && (cp.legacy != null ? cp.legacy : cp.default)) : rv;
        const vs = FM.isAnimated(rv) ? (rv.kf.length ? rv.kf.map(k => k.v) : [0]) : [cv];
        if (c.liveAbove !== undefined) return vs.some(v => Number(v) > Number(c.liveAbove));
        if (c.liveWhen !== undefined) { const lw = Array.isArray(c.liveWhen) ? c.liveWhen : [c.liveWhen]; return vs.some(v => lw.some(w => Number(v) === Number(w))); }
        return vs.some(v => !!v);
      };
      if (p.liveAlso.every(canLive)) active = false;
      else if (p.liveAlsoText) why = p.liveAlsoText;
    }
    /* A SECOND CONTROL THAT SWITCHES IT OFF (#482 6.3 review): Drop Shadow's Smoothness does nothing at Softness 0 AND at
       Spread 100% (no blur is left), and a row takes one overriddenBy. `alsoGate` is the second, judged by the same rules. */
    if (!active && p.alsoGate && p.alsoGate.by) {
      const g = p.alsoGate, c2 = reg.params.find(q => q.key === g.by);
      markOverridden(row, fx, { overriddenBy: g.by, deadAt: g.deadAt, deadAtText: g.deadAt !== undefined && FM.fxUnitOf(c2).unit !== '%' ? g.deadAt + ((c2 && c2.unit) || '') : undefined, liveAbove: g.liveAbove, liveWhen: g.liveWhen }, reg);   // 'Not used when Spread is 100%'
      return;
    }
    if (active) {
      row.classList.add('fx-overridden');
      row.setAttribute('aria-disabled', 'true');
      m6rStop(row, false);
      const tag = el('span', 'fx-ovr-tag');
      tag.textContent = why;
      row.appendChild(tag);
    }
  }
  /* …and again, from scratch, when its controller moves under the finger (#482 3.6 review). The panel is not rebuilt
     for a plain slider move, and a greyed row is pointer-events:none, so without this Bass at stayed locked after
     Bass was raised off 0 — on the default state of every new Bass & Treble. */
  function regate(row, fx, p, reg) {
    row.classList.remove('fx-overridden');
    row.removeAttribute('aria-disabled');
    m6rStop(row, true);
    const old = row.querySelector('.fx-ovr-tag');
    if (old) old.remove();
    markOverridden(row, fx, p, reg);
  }

  /* A CONTROL THIS BROWSER CANNOT CARRY OUT SAYS SO (queue 904, textspacing). Letter Spread's spacing rows need the
     canvas to space letters and words, which older iOS Safari cannot — the slider moved and the text did not, while the
     text panel's own identical Spacing row one panel over already said "does nothing here" (queue 645/661). Same pill,
     same sentence, same measurement (FM.textSpacingOK measures, it does not ask whether the property exists).
     NOT greyed, unlike a mode gate: the value is still stored and draws on a browser that can, so a project made on an
     old phone still looks right on the PC. Per control, never per effect — Line height works everywhere, and a false
     warning is the same defect as a false reassurance. */
  function markUnsupported(row, p, layer) {
    /* …and a control this LAYER cannot carry out (#482 15.2): a Filter's Grain, Vignette and Sharpen on an adjustment layer.
       Same pill; the registry says when and why (FM.fxRegistry.deadRowWhy). */
    const why = FM.fxRegistry && FM.fxRegistry.deadRowWhy ? FM.fxRegistry.deadRowWhy(p, layer) : null;
    if (why) { const pt = el('span', 'fx-dead-tag', 'does nothing here'); pt.title = why; row.appendChild(pt); return; }
    if (!p.needs || !FM.textSpacingOK) return;
    const ok = FM.textSpacingOK();
    if (!ok || ok[p.needs] !== false) return;
    const dt = el('span', 'fx-dead-tag', 'does nothing here');
    dt.title = "This browser's canvas cannot space " + (p.needs === 'word' ? 'words' : 'letters') + ', so this slider will move but the text will not.';
    row.appendChild(dt);
  }

  /* #917 finding 17: AN OPTION ROW THAT WRAPS, WRAPS EVENLY. Left to flex-wrap a row breaks wherever the next word runs out of room,
     and most of them left one button alone under the others: measured over all 324 option rows, 16 at 380 and 76 at 320, the
     last line a single button stretched across the panel. A row that fits on one line is left alone. One that does not gives up the
     label's column first (`.fx-seg-stack`, the label on its own line costs less than a second row of 44px buttons), and if it
     still does not fit its buttons go in equal columns, as few lines as the widest label allows and shared out evenly. A count that
     would still leave one over gives it to the FIRST button, on a line of its own at the top (`.fx-seg-first`): nearly always
     the general choice (All, Everywhere, Colour + contrast), where it reads as meant and not as what was left over.
     It has to be measured: only the words know whether a row fits. Decided at once when the row is built and attached, so no frame
     shows the uneven wrap, and again when its width changes (a turned phone, a hidden card opening). */
  const segWidth = new WeakMap();   // the width each row was last decided at: only a new width can change the answer
  function segDecide(seg) {
    if (!seg.isConnected) return;
    if (!seg.clientWidth || segWidth.get(seg) === seg.clientWidth) return;
    const row = seg.parentElement, stacks = !!(row && row.classList.contains('fx-seg-row'));
    const btns = seg.children, n = btns.length;
    seg.classList.remove('fx-seg-even', 'fx-seg-first');
    if (stacks) row.classList.remove('fx-seg-stack');
    const oneLine = () => n < 2 || btns[n - 1].offsetTop === btns[0].offsetTop;
    if (!oneLine() && stacks) row.classList.add('fx-seg-stack');
    if (!oneLine()) {
      seg.classList.add('fx-seg-natural');
      let widest = 0;
      for (let i = 0; i < n; i++) widest = Math.max(widest, Math.ceil(btns[i].getBoundingClientRect().width));
      seg.classList.remove('fx-seg-natural');
      const GAP = 3, room = seg.clientWidth - 2 * GAP;   // .fx-seg's own gap and padding
      const lines = Math.ceil(n / Math.min(n, Math.max(1, Math.floor((room + GAP) / (widest + GAP)))));
      const cols = Math.ceil(n / lines);
      seg.style.setProperty('--seg-cols', cols);
      seg.classList.add('fx-seg-even');
      seg.classList.toggle('fx-seg-first', cols > 1 && n % cols === 1);
    }
    segWidth.set(seg, seg.clientWidth);
  }
  const segRO = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(list => list.forEach(en => {
    const seg = en.target;
    if (!seg.isConnected) { segRO.unobserve(seg); return; }
    /* a timer, not here: changing the row's height inside this callback raises "ResizeObserver loop completed" (#970 measured it) */
    if (segWidth.get(seg) !== seg.clientWidth) setTimeout(() => segDecide(seg), 0);
  })) : null;
  FM.evenSeg = function (seg) {
    if (segRO) segRO.observe(seg);
    Promise.resolve().then(() => segDecide(seg));
    return seg;
  };

  // `after`: as fxToggle's (#482 polish 7.1) — the audio rows commit through afterAudioFx.
  function fxSegment(fx, p, after) {
    const row = el('div', 'fx-seg-row');
    row.appendChild(el('span', 'fx-scrub-label', p.label));
    const seg = el('div', 'fx-seg');
    // An ABSENT param is not the same as 0. It renders at the effect's own fallback — `legacy` when
    // the schema declares one (an old instance keeps its original look), otherwise the default. The
    // old `|| 0` also swallowed a legitimately-selected 0, so option 0 could never light up.
    const cur = fx.params[p.key] != null ? fx.params[p.key]
      : (p.legacy != null ? p.legacy : (p.default != null ? p.default : 0));
    p.options.forEach(opt => {
      const b = el('button', 'fx-seg-btn' + (cur == opt[0] ? ' on' : ''), String(opt[1]));
      b.addEventListener('click', () => {
        const v = parseFloat(opt[0]);
        fx.params[p.key] = isNaN(v) ? opt[0] : v;   // never write NaN — it reads back as "not this option, and not any other"
        /* A choice that SETS other controls (#482 polish 7.4: Telephone's Style writes its Low cut, High cut, Grit and Noise):
           written in the same tap, so it is one undo step and the sliders under it show the new values at once. */
        if (p.sets && p.sets[fx.params[p.key]]) Object.assign(fx.params, p.sets[fx.params[p.key]]);
        if (after) { after(); return; }
        FM.requestRender(); FM.inspector.refresh(); if (FM.history) FM.history.commit();
      });
      seg.appendChild(b);
    });
    row.appendChild(seg);
    FM.evenSeg(seg);
    return row;
  }

  // Keyframe-aware rows for ANY container+key (border/shadow reuse the fxScrubber diamond machinery so
  // the ◆ toggles a keyframe, the value animates via FM.evalProp/setProp, and the timeline shows ticks).
  function afterKf() { commitH(); if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild(); FM.inspector.refresh(); }
  function kfNumRow(container, key, label, min, max, step, dflt, unit, onWrite) {   // onWrite (#1385 SS1): after every value this row writes
    unit = unit || '';
    const row = el('div', 'fx-scrub-row');
    const prec = step >= 1 ? 0 : (step >= 0.1 ? 1 : 2);
    const read = () => { const c = container[key]; return FM.isAnimated(c) ? FM.evalProp(c, FM.time) : (typeof c === 'number' ? c : dflt); };
    const wrote = () => { if (onWrite) { try { onWrite(); } catch (e) {} } };
    const c0 = container[key];
    const kfb = el('button', 'fx-kf' + (FM.isAnimated(c0) ? ' active' : '') + (FM.hasKeyframeAt(c0, FM.time) ? ' here' : ''), '◆');
    keyframeName(kfb, label, () => container[key]);
    kfb.title = FM.isAnimated(c0) ? 'Keyframe at playhead (click to remove)' : 'Animate this';
    kfb.addEventListener('click', () => { FM.toggleProp(container, key, FM.time, dflt); afterKf(); });
    row.appendChild(kfb);
    row.appendChild(el('span', 'fx-scrub-label', label));
    const valBox = el('input', 'fx-scrub-val'); valBox.type = 'text'; valBox.setAttribute('aria-label', label); valBox.value = read().toFixed(prec) + unit; typeInBox(valBox, min);
    function apply(v, commit) {
      v = Math.max(min, Math.min(max, Math.round(v / step) * step));
      FM.setProp(container, key, v, FM.time);
      valBox.value = v.toFixed(prec) + unit;
      FM.requestRender();
      wrote();
      if (commit && FM.history) FM.history.commit();
    }
    const strip = tickStrip({
      min: min, max: max, step: step, unit: unit, dflt: dflt, read: read,
      apply: v => apply(v, false),
      release: () => { wrote(); if (FM.isAnimated(container[key])) afterKf(); else if (FM.history) FM.history.commit(); },
    });
    /* #1290: under the look, prototype v2's hand (nothing with the look off); its write keeps the tenth a slow drag lands on where the
       row has a unit, which apply would round to the step */
    rulerV2Strip(strip, valBox, { label: label, unit: unit, put: v => { FM.setProp(container, key, v, FM.time); valBox.value = v.toFixed(prec) + unit; FM.requestRender(); wrote(); } });
    valBox.addEventListener('change', () => { const v = parseFloat(valBox.value); if (!isNaN(v)) { apply(v, true); strip._sync(read()); } else valBox.value = rulerWords(strip, read(), prec, unit); });
    valBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') valBox.blur(); });
    row.appendChild(strip); row.appendChild(valBox);
    return row;
  }
  // kfNumRow's twin for props the compositor reads as a 0..1 fraction but users think of as 0..100%:
  // disp is the display-per-stored factor (100 = show a 0..1 value as a percent). min/max/step/dflt/unit
  // are all in DISPLAY units; the stored keyframe value stays a clean fraction so the engine reads 0..1.
  function kfScaledRow(container, key, label, min, max, step, dflt, unit, disp) {
    unit = unit || ''; disp = disp || 1;
    const row = el('div', 'fx-scrub-row');
    const prec = step >= 1 ? 0 : (step >= 0.1 ? 1 : 2);
    const read = () => { const c = container[key]; return (FM.isAnimated(c) ? FM.evalProp(c, FM.time) : (typeof c === 'number' ? c : dflt / disp)) * disp; };
    const c0 = container[key];
    const kfb = el('button', 'fx-kf' + (FM.isAnimated(c0) ? ' active' : '') + (FM.hasKeyframeAt(c0, FM.time) ? ' here' : ''), '◆');
    keyframeName(kfb, label, () => container[key]);
    kfb.title = FM.isAnimated(c0) ? 'Keyframe at playhead (click to remove)' : 'Animate this';
    kfb.addEventListener('click', () => { FM.toggleProp(container, key, FM.time, dflt / disp); afterKf(); });
    row.appendChild(kfb);
    row.appendChild(el('span', 'fx-scrub-label', label));
    const valBox = el('input', 'fx-scrub-val'); valBox.type = 'text'; valBox.setAttribute('aria-label', label); valBox.value = read().toFixed(prec) + unit; typeInBox(valBox, min);
    function apply(v, commit) {
      v = Math.max(min, Math.min(max, Math.round(v / step) * step));
      FM.setProp(container, key, v / disp, FM.time);
      valBox.value = v.toFixed(prec) + unit;
      FM.requestRender();
      if (commit && FM.history) FM.history.commit();
    }
    const strip = tickStrip({
      min: min, max: max, step: step, unit: unit, dflt: dflt, read: read,
      apply: v => apply(v, false),
      release: () => { if (FM.isAnimated(container[key])) afterKf(); else if (FM.history) FM.history.commit(); },
    });
    rulerV2Strip(strip, valBox, { label: label, unit: unit, put: v => { FM.setProp(container, key, v / disp, FM.time); valBox.value = v.toFixed(prec) + unit; FM.requestRender(); } });   // #1290, as kfNumRow's
    valBox.addEventListener('change', () => { const v = parseFloat(valBox.value); if (!isNaN(v)) { apply(v, true); strip._sync(read()); } else valBox.value = rulerWords(strip, read(), prec, unit); });
    valBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') valBox.blur(); });
    row.appendChild(strip); row.appendChild(valBox);
    return row;
  }
  function kfColorRow(container, key, label, dflt) {
    /* `dflt` may be a FUNCTION (#482 polish 1.2): a colour that follows another — Light Leak's Leak edge — shows the colour
       it follows while it is absent, which is what the effect draws, rather than a fixed swatch that would be a lie the
       moment he changed the colour it follows. */
    const dv = typeof dflt === 'function' ? dflt : () => dflt;
    const row = el('div', 'prop-row kf-color-row');
    const c0 = container[key];
    const kfb = el('button', 'fx-kf' + (FM.isAnimated(c0) ? ' active' : '') + (FM.hasKeyframeAt(c0, FM.time) ? ' here' : ''), '◆');
    keyframeName(kfb, label, () => container[key]);
    kfb.title = FM.isAnimated(c0) ? 'Keyframe at playhead (click to remove)' : 'Animate colour';
    kfb.addEventListener('click', () => { FM.toggleProp(container, key, FM.time, dv()); afterKf(); });
    row.appendChild(kfb);
    row.appendChild(el('label', null, label));
    const field = colorField(() => FM.evalProp(container[key], FM.time) || dv(), v => { FM.setProp(container, key, v, FM.time); });
    row.appendChild(field);
    row._resync = field._resync;
    return row;
  }
  function segRow(label, options, get, set) {
    const row = el('div', 'prop-row'); row.appendChild(el('label', null, label));
    const seg = el('div', 'seg');
    const btns = [];
    options.forEach(o => {
      const b = el('button', 'seg-btn' + (get() === o[0] ? ' on' : ''), o[1]);
      b.addEventListener('click', () => { set(o[0]); FM.requestRender(); FM.inspector.refresh(); commitH(); });
      seg.appendChild(b);
      btns.push([b, o[0]]);
    });
    row.appendChild(seg);
    /* #1385 SS1: the chip lights again from get(), for a value another row changed with no rebuild of the page */
    row._repaint = () => { const v = get(); btns.forEach(p => p[0].classList.toggle('on', v === p[1])); };
    return row;
  }

  /* Which list this menu's Duplicate / Delete / Paste act on. Without it they act on layer.effects at
   * an index that belongs to a DIFFERENT array — the same defect fxRow's listOf() was written to fix,
   * one level up. It matters now because a caption cue has a stack of its own. (queue 151) */
  function fxMoreMenu(layer, fx, idx, btn, stack) {
    const listFor = () => (stack ? (stack.list(layer) || []) : (layer.effects || []));
    const done = stack ? stack.after : afterFx;
    if (!FM.contextMenu) return;
    const r = btn.getBoundingClientRect();
    const reg = FM.fxRegistry.get(fx.type);
    const clipLabel = FM.fxClipboard.label();
    /* Move this effect between the track's stack and the cue that is showing (queue 151). Offered only
     * on a caption track with a live cue — on anything else there is no second stack to move to, and a
     * menu item that cannot do anything is worse than no menu item. */
    const cueNow = activeCue(layer);
    const moveItems = [];
    if (cueNow) {
      const onCue = stack === CUE_STACK;
      moveItems.push({
        label: onCue ? 'Apply to the whole track' : 'Apply to this cue only',
        action: () => {
          const from = listFor();
          const i = from.indexOf(fx);
          if (i < 0) return;
          from.splice(i, 1);
          const to = onCue ? (Array.isArray(layer.effects) ? layer.effects : (layer.effects = []))
                           : cueFxList(layer, true);
          if (to) to.push(fx);
          afterFx();
          if (FM.toast) FM.toast(onCue ? 'Moved to the whole track' : 'Moved to this cue', 1800);
        },
      });
    }
    const items = [
      { label: 'Reset', action: () => { const inst = FM.fxRegistry.makeInstance(fx.type); if (inst) { fx.params = inst.params; afterFx(); } } },
      // Duplicate must carry the CURRENT settings + keyframes (a fresh default instance isn't a duplicate)
      { label: 'Duplicate', action: () => { const copy = JSON.parse(JSON.stringify(fx, FM.jsonReplacer)); listFor().splice(idx + 1, 0, copy); done(); } },
      { label: 'Copy effect', action: () => {
        const ok = FM.fxClipboard.copy(fx, layer.start || 0);   // queue 690: where its keyframes were timed from
        if (FM.toast) FM.toast(ok ? 'Copied ' + ((reg && reg.label) || fx.type) : 'Couldn’t copy this effect', 1600);
      } },
    ];
    /* RESET TO ORIGINAL LOOK (#482 batch 4.4). A filter is a group he can open and retune — delete an ingredient, push a
       slider — and until now the only way back was to delete it and add it again, losing its Strength, its keyframes and
       its place in the stack. This puts back only the INSIDE: the ingredients as the look (or his saved filter) has them,
       fitted to this layer, while the filter itself keeps its Strength and their keyframes, its on/off, its name and its
       position. One step, so one undo returns his tuning. Plain Reset above still resets the filter's own Strength.
       …AND THE BAR'S OWN ADJUSTMENTS (#1154, the PM's call on sheet 1's "should it also put back Warmth, Fade, Grain…?"):
       every one of the filter's own params except Strength — Over-drive, Tonal range and its width, Protect skin, Warmth,
       Fade, Grain, Vignette, Sharpen, read off the registry so a new one is covered too — goes back with the ingredients:
       to its default on a library look, to what HE saved on his own filter (FM.filters.makeInstance lands a saved filter
       with its params, #482 15.2). Strength stays his: it is the one control the row is about, and plain Reset puts it back. */
    const lookId = (FM.isFxContainer && FM.isFxContainer(fx) && FM.filters && FM.filters.idOfInstance) ? FM.filters.idOfInstance(fx) : null;
    if (lookId) items.splice(1, 0, { label: 'Reset to original look', action: () => {
      const fresh = FM.filters.makeInstance(lookId, layer.start || 0);   // his saved look's keys on THIS clip's clock (#1210)
      const fitted = fresh ? FM.fxRegistry.fitToLayer(fresh, layer) : null;
      const nm = fx.name || (FM.filters.get(lookId) || {}).name || 'filter';
      if (!fitted || !Array.isArray(fitted.effects) || !fitted.effects.length) { if (FM.toast) FM.toast('Couldn’t reset “' + nm + '”. Its look does not suit this layer', 2200); return; }
      fx.effects = fitted.effects;
      const orig = fitted.params || fresh.params || {};
      if (!fx.params || typeof fx.params !== 'object') fx.params = {};
      FM.fxRegistry.paramsOf(fx.type).forEach(pd => {
        if (!pd || pd.key === 'strength') return;
        if (Object.prototype.hasOwnProperty.call(orig, pd.key) && orig[pd.key] != null) fx.params[pd.key] = JSON.parse(JSON.stringify(orig[pd.key]));
        else delete fx.params[pd.key];
      });
      done();
      if (FM.toast) FM.toast('“' + nm + '” is back to its original look', 1800);
    } });
    // Favourite from here too: you usually decide an effect is a keeper while you are USING it, not
    // while browsing for it — and until now the ★ existed only in the browser. (#62)
    if (FM.fxBrowser && FM.fxBrowser.toggleFav) {
      /* ⚠️ queue 812: A FILTER ROW STARS THE FILTER, not the box it lives in. Every filter — a preset, an
         Empty filter, a Noir you retuned — is one container whose `type` is the hidden `'filter'`, so
         this wrote that container type into the effects favourites: the toast said "★ Filter added to
         favourites", the Filters tab grew no Favourites row, and the browser's Faves view listed a bare
         "Filter" tile. #581 shipped the lookup that puts a CUSTOM filter in that row (v13.14) and nothing
         in the app could ever reach it — the only other caller is the ★ on a Filters TILE, which a saved
         custom filter does not get until it is already a favourite. */
      const fid = (FM.isFxContainer && FM.isFxContainer(fx) && FM.filters && FM.filters.idOfInstance)
        ? FM.filters.idOfInstance(fx) : null;
      const isBox = !!(FM.isFxContainer && FM.isFxContainer(fx));
      if (!isBox || fid) {
        const faved = fid ? FM.filters.isFave(fid) : FM.fxBrowser.isFav(fx.type);
        const nm = fid ? (fx.name || 'Filter') : ((reg && reg.label) || fx.type);
        items.push({ label: faved ? 'Remove from favourites' : 'Favourite', action: () => {
          const on = fid ? FM.filters.toggleFave(fid) : FM.fxBrowser.toggleFav(fx.type);
          if (FM.toast) FM.toast(on ? '★ ' + nm + ' added to favourites' : nm + ' removed from favourites', 1600);
        } });
      }
    }
    // Naming what is on the clipboard matters more here than in most menus: an effect stack is a list
    // of near-identical rows, and a bare "Paste effect" gives you no way to tell what you are about to
    // land on it. Absent entirely when there is nothing to paste, rather than present and dead.
    if (clipLabel) {
      items.push({ label: 'Paste ' + clipLabel, action: () => {
        const list = FM.fxClipboard.read(layer.start || 0);   // queue 690: its animation re-anchored onto THIS clip
        if (!list.length) { if (FM.toast) FM.toast('Nothing to paste', 1400); return; }
        list.forEach(fxIn => delete fxIn._expanded);
        if (!Array.isArray(layer.effects)) layer.effects = [];
        // …below the effect you opened the menu on, in clipboard order.
        listFor().splice(idx + 1, 0, ...list);
        /* done(), NOT afterFx() (queue 690). A layer's own rows have run on the MERGED stack since queue 560 — listFor()
           hands back a copy of layer.effects with the masks folded in, and only the stack's own `after` (applyMerged)
           writes that copy back to the layer. Duplicate and Delete below have always called done(); this called
           afterFx(), whose refresh threw the copy away — so Paste from a row's ⋯ said "Pasted Gaussian Blur" and put
           nothing on the layer at all. Found while proving the re-anchoring above: the paste never arrived to be timed. */
        done();
        if (FM.toast) FM.toast('Pasted ' + clipLabel, 1400);
      } });
    }
    FM.contextMenu.show(Math.max(8, r.right - 170), r.bottom + 4, items.concat(
      moveItems.length ? [{ sep: true }].concat(moveItems) : [], [
      // "…THIS effect" (queue 406): one effect's own settings, not the layer's — see the note in app.js.
      { label: 'Save this effect as preset…', action: () => {
        const name = prompt('Preset name:', (reg ? reg.label : fx.type) + ' preset'); if (!name || !name.trim()) return;
        const p = FM.effectPresets && FM.effectPresets.capture(fx, name.trim());
        // save() now reports its OWN failure (and any keyframe trim) on screen, so this only speaks
        // for the capture step and only when save() stayed quiet — otherwise a bare "Saved"/"Couldn't
        // save" would paint straight over the message that says what actually happened.
        if (!p) { if (FM.toast) FM.toast('Couldn’t save “' + (reg ? reg.label : fx.type) + '” as a preset. It has no settings to store', 2600); return; }
        if (!FM.effectPresets.save(p)) return;
        const note = FM.effectPresets.lastNote ? FM.effectPresets.lastNote() : '';
        // A filter is not in the Effects browser — the container is hidden there — so the toast must not send him to it (queue 986, hunt C9)
        const isFilter = !!(FM.isFxContainer && FM.isFxContainer(fx));
        // …and now that the Filters tab lists them (#482 4.3), it says where it went
        if (!note && FM.toast) FM.toast(isFilter ? 'Saved. It’s under Your filters on the Filters tab' : 'Saved. Hold ' + (reg ? reg.label : fx.type) + ' in the Effects browser to use it', 2400);
      } },
      { sep: true },
      { label: 'Delete', danger: true, action: () => { listFor().splice(idx, 1); done(); } },
    ]), { from: r, opener: btn });   // #1255 D1: under the new look it hangs from the card's ⋯ on a pointer
  }

  // Gestures on an effect row: SWIPE LEFT to delete, PRESS-HOLD then drag up/down to reorder.
  // (Replaces the old ▴▾ arrow buttons.) touch-action:pan-y lets the sheet still scroll vertically.
  // `stack` lets the audio-effect list reuse this: it names the array the gesture edits and the
  // commit that follows. Omitted = the visual stack (layer.effects + afterFx).
  function attachFxGestures(row, head, layer, fx, idx, stack) {
    const listOf = () => (stack ? stack.list(layer) : layer.effects);
    const after = stack ? stack.after : afterFx;
    let sx = 0, sy = 0, mode = null, hold = null, rows = null, rects = null, slotH = 0, toIdx = idx, down = false;
    let swVx = 0, swLastX = 0, swLastT = 0, swDx = 0, wasArmed = false;   // swipe velocity + state
    row._g = { moved: false };
    const clearHold = () => { if (hold) { clearTimeout(hold); hold = null; } };
    function beginReorder() {
      // Expanded rows reorder TOO (v5.52). Ezra: "dragging and layering effects is broken." The guard
      // that used to sit here refused to start a drag on an open row, which meant the effect you were
      // LOOKING AT was the one you could not move — you tap an effect to see it (the accordion opens
      // it and closes the rest), try to drag it, and nothing happens with no feedback at all. The
      // stated reason was uniform height, but that stopped being true: the drop index comes from each
      // sibling's MEASURED midpoint (see moveReorder), and slotH below already reads the dragged row's
      // own measured height, so a tall row shifts its siblings by exactly its own size.
      const list = row.parentNode; if (!list) return;
      mode = 'reorder'; row._g.moved = true;
      /* TELL THE SHEET TO STAND DOWN (#686). js/mobile.js's swipe-down-to-dismiss already excludes
         `.fx-grip` from claiming a gesture, because that handle carries touch-action:none and keeps
         feeding pointermoves — its comment records the measured failure: the sheet called
         setPointerCapture(), every later move AND the pointerup were retargeted at the panel, so
         endReorder never ran and the drop was thrown away. The PRESS-HOLD path cannot be excluded the
         same way: at pointerdown nobody knows yet whether this becomes a reorder, because the hold
         does not fire for another 280ms — by which time the sheet has already armed itself. So the
         reorder announces itself instead, and the sheet checks. Queue 383's non-passive touchmove
         cannot cover this: preventDefault stops the BROWSER's own pan, and the sheet-dismiss is a JS
         listener on an ancestor, which preventDefault does not silence. */
      FM._fxReordering = true;
      rows = Array.prototype.slice.call(list.children);
      rects = rows.map(r => r.getBoundingClientRect());  // measured BEFORE transforms — robust to mixed heights (#9)
      slotH = (rects[idx] ? rects[idx].height : 44) + 7;
      row.classList.add('fx-dragging');
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (_) {} }
    }
    function moveReorder(e) {
      row.style.transform = 'translateY(' + (e.clientY - sy) + 'px)';
      // drop index from the pointer vs each sibling's measured midpoint (handles expanded rows) (#9)
      let t = idx;
      for (let i = 0; i < rects.length; i++) {
        if (i === idx) continue;
        const mid = rects[i].top + rects[i].height / 2;
        if (i < idx && e.clientY < mid) t = Math.min(t, i);
        else if (i > idx && e.clientY > mid) t = Math.max(t, i);
      }
      toIdx = t;
      rows.forEach((r, i) => {
        if (i === idx) return;
        let ty = 0;
        if (idx < toIdx && i > idx && i <= toIdx) ty = -slotH;
        else if (idx > toIdx && i < idx && i >= toIdx) ty = slotH;
        r.style.transform = ty ? 'translateY(' + ty + 'px)' : '';
      });
    }
    function endReorder() {
      FM._fxReordering = false;
      _fxReorderAt = performance.now();   // …so the click that follows this drop cannot toggle the accordion
      if (rows) rows.forEach(r => { r.style.transform = ''; r.style.transition = ''; });
      row.classList.remove('fx-dragging'); row.style.transform = '';
      const list = listOf();
      const from = list ? list.indexOf(fx) : -1;   // by object, never a stale index (#16)
      if (from >= 0 && toIdx !== from) {
        const m = list.splice(from, 1)[0];
        list.splice(Math.max(0, Math.min(list.length, toIdx)), 0, m); after();
      } else { FM.inspector.refresh(); }
    }
    const rowW = () => row.getBoundingClientRect().width || 300;
    const armDist = () => 34;   // red panel "armed" this early — well before the commit point
    function moveSwipe(e) {
      const wrap = row._wrap || row;
      let dx = e.clientX - sx;
      // rubber-band: only a whisper of give to the right (nothing to reveal there); soft resistance
      // once you swipe past ~60% so it feels springy, not like it hit a wall.
      if (dx > 0) dx = dx * 0.16;
      const soft = rowW() * 0.6;
      if (dx < -soft) dx = -soft - (Math.abs(dx) - soft) * 0.4;
      wrap.style.transform = 'translateX(' + dx + 'px)';
      const armed = dx < -armDist();
      if (armed !== wasArmed) { wasArmed = armed; if (armed && navigator.vibrate) { try { navigator.vibrate(9); } catch (_) {} } }
      row.classList.toggle('fx-swipe-armed', armed);
      // velocity (px/ms), smoothed a touch so a single jittery sample can't misfire a flick
      const now = e.timeStamp || performance.now(), dt = now - swLastT;
      if (dt > 0) swVx = swVx * 0.4 + ((e.clientX - swLastX) / dt) * 0.6;
      swLastX = e.clientX; swLastT = now; swDx = dx;
    }
    function endSwipe() {
      const wrap = row._wrap || row, w = rowW();
      // EASY commit: a short pull (~18% of width, capped at 56px; the red panel ARMS earlier, at 34px — queue 759) deletes, and
      // any real left flick deletes almost immediately. No need to drag it halfway across anymore.
      const commit = swDx < -Math.min(56, w * 0.18) || (swVx < -0.28 && swDx < -20);
      if (commit) {
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
        wrap.style.transition = 'transform .19s cubic-bezier(.4,0,.2,1)';
        wrap.style.transform = 'translateX(-' + (w + 12) + 'px)';
        // collapse the row's height so the list closes the gap smoothly, THEN splice + rebuild
        row.style.height = row.offsetHeight + 'px'; row.style.overflow = 'hidden';
        void row.offsetHeight;                                   // reflow so the height transition runs
        row.style.transition = 'height .2s ease, opacity .2s ease, margin .2s ease';
        row.style.height = '0px'; row.style.opacity = '0'; row.style.marginTop = '0px'; row.style.marginBottom = '0px';
        setTimeout(() => { const list = listOf(); const i = list ? list.indexOf(fx) : -1; if (i >= 0) { list.splice(i, 1); after(); } else { FM.inspector.refresh(); } }, 210);
      } else {
        wrap.style.transition = 'transform .3s cubic-bezier(.22,1,.36,1)';   // spring back
        wrap.style.transform = 'translateX(0px)';
        row.classList.remove('fx-swipe-armed'); wasArmed = false;
        // `fx-swiping` comes off only after the spring-back has finished — pulling it at once would
        // hide the red panel mid-flight, so a swipe you changed your mind about would snap back over
        // nothing. On the COMMIT branch above it deliberately stays on: the row is animating out and
        // the red is what it animates out over.
        setTimeout(() => { wrap.style.transition = ''; row._g.moved = false; row.classList.remove('fx-swiping'); }, 300);
      }
    }
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;                       // let eye / disc / etc. work
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; mode = null; toIdx = idx; row._g.moved = false; down = true;
      swVx = 0; swDx = 0; wasArmed = false; swLastX = e.clientX; swLastT = e.timeStamp || performance.now();
      try { head.setPointerCapture(e.pointerId); } catch (_) {}
      // The grip (touch-action:none) is the reliable drag handle on touch — start reorder immediately.
      // Elsewhere on the row, a still-finger press-hold also reorders (works on desktop; on a phone a
      // moving finger scrolls the sheet via pan-y, so the grip is the dependable path).
      if (e.target.closest('.fx-grip')) beginReorder();
      else hold = setTimeout(() => { if (mode === null) beginReorder(); }, 280);
    });
    head.addEventListener('pointermove', e => {
      // If the mouse button is UP but we still think we're dragging, the pointerup was swallowed
      // (capture lost / DOM rebuilt). End the gesture NOW so the row doesn't keep swiping when the
      // cursor drifts back over it. (Same guard the Move/Transform + effect sliders use.)
      if (down && e.pointerType === 'mouse' && e.buttons === 0) { finish(e); return; }
      if (!down) return;   // a mouse fires pointermove on plain HOVER (no button) — ignore it, else the row swipes itself away as the cursor passes over
      if (mode === null) {
        const dx = e.clientX - sx, dy = e.clientY - sy;
        // `fx-swiping` is what makes the red DELETE panel visible and promotes the wrapper — see the
        // note in styles.css. It goes on HERE, once the gesture is definitely a horizontal swipe, and
        // never during a scroll, which is the whole point (#58).
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) + 2) { mode = 'swipe'; row._g.moved = true; clearHold(); row.classList.add('fx-swiping'); }
        else if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { clearHold(); return; }   // moved before the hold fired → it's a scroll; let the sheet pan, don't reorder (#18)
        else return;
      }
      if (mode === 'swipe') { moveSwipe(e); e.preventDefault(); }
      else if (mode === 'reorder') { moveReorder(e); e.preventDefault(); }
    });
    const finish = (e, aborted) => {
      if (!down) return;   // ignore stray pointerup/cancel from hover when we never started (mouse) (#swipe)
      down = false;
      clearHold();
      try { head.releasePointerCapture(e.pointerId); } catch (_) {}
      if (aborted) { swDx = 0; swVx = 0; }   // pointercancel = the OS stole the gesture — it must NEVER count as a completed swipe-delete
      if (mode === 'swipe') endSwipe(e); else if (mode === 'reorder') endReorder();
      FM._fxReordering = false;   // belt and braces: cleared on EVERY exit, so an aborted drag can never leave the sheet unable to close
      mode = null;
    };
    head.addEventListener('pointerup', finish);
    head.addEventListener('pointercancel', e => finish(e, true));
    /* THE HOLD-ANYWHERE DRAG NOW SURVIVES ON A PHONE (queue 383). Ezra: "if I press on the dots in the
       side it does [work] … the fact that it kinda works but not fully unless I grab the dots is weird".
       "Kinda works" is exactly right, and the comment on the pointerdown above already described the
       cause without treating it as a fault: the press-hold DOES begin a reorder, and then the browser's
       own vertical pan claims the touch, fires `pointercancel`, and `finish(e, true)` aborts the drag
       that had just started. So it works with a mouse and fails under a finger — which is why the grip
       (touch-action: none, so the browser never takes the gesture) looked like the only path that works.
       `preventDefault()` inside the pointermove handler cannot fix that: touch scrolling is governed by
       touch-action, and a pointer event is too late to call it off. A NON-PASSIVE touchmove listener can,
       and only while a reorder is actually in progress — so a plain scroll over an effect row still
       scrolls the sheet, a swipe-left still deletes, and a tap still opens the accordion. */
    head.addEventListener('touchmove', e => { if (mode === 'reorder' && e.cancelable) e.preventDefault(); }, { passive: false });
  }

  // One effect row: collapsed = ▸ name … eye; expanded = ▾ name … ⋯ + delete, then its editor.
  // Reorder = press-hold + drag; delete = swipe left (see attachFxGestures).
  function fxRow(layer, fx, idx, stack) {
    const reg = FM.fxRegistry.get(fx.type) || { label: fx.type, params: [] };
    // Which list this row lives in. Without it a row inside a filter deletes from the LAYER's stack at
    // its own child index — i.e. removes whichever unrelated effect happens to sit at that position.
    // Same descriptor the audio stack already uses (AFX_STACK), one level in.
    const listOf = () => (stack ? (stack.list(layer) || []) : (layer.effects || []));
    const after = stack ? stack.after : afterFx;
    const isBox = FM.isFxContainer(fx);
    const expanded = !!fx._expanded, off = fx.enabled === false;
    const row = el('div', 'fx-row' + (off ? ' fx-off' : '') + (expanded ? ' fx-open' : ''));
    row._fx = fx;   // queue 738: the no-op hint finds this row by the effect it measured, not by "the open row"
    fxTapHint();
    const head = el('div', 'fx-head');
    const disc = el('button', 'fx-disc'); disc.innerHTML = FX_CHEVRON;
    disc.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    disc.title = expanded ? 'Close this effect' : 'Open this effect\u2019s controls';
    // A filter from the library carries its own name ("Teal & Orange"); a hand-built one has none and
    // falls back to the registry label, "Filter". Only containers get this — a normal effect is what
    // the registry says it is, and letting a saved file rename Gaussian Blur would be a small lie with
    // no upside.
    const name = el('span', 'fx-name', (isBox && typeof fx.name === 'string' && fx.name) ? fx.name : reg.label);
    /* "IT DOES NOTHING" — SAID BY THE APP, NOT LEFT FOR HIM TO CONCLUDE (queue 477, v11.81).
       He reported effects doing nothing three times (#460). They all work; his SUBJECT could not show
       them — Channel Remap swaps red and blue and his magenta has both at 204.
       THE ANSWER IS READ FROM THE EFFECT, NEVER COMPUTED HERE. v11.79 computed it inline on every row
       build and was withdrawn for it: a panel refresh happens on every slider step, so the hint
       recomputed constantly and vanished the moment he touched anything — which is exactly when he
       would be reading it. Now the row only DISPLAYS the last measured answer, and a settle timer
       measures a new one once the settings stop moving. Dragging therefore leaves the hint alone
       instead of flickering it off. */
    if (!off && expanded) scheduleNoopCheck(layer, fx, idx);
    if (!off && expanded && fx._noop === true) row.classList.add('fx-noop');
    // a tap toggles the editor, but a swipe/reorder gesture must NOT also toggle it.
    // ACCORDION (like Blending & Opacity): opening one effect closes every other, so exactly one
    // editor is ever open — no more scrolling past three expanded stacks to reach the fourth.
    const toggle = () => {
      if (_justReordered()) return;                       // a drag just dropped here — not a tap
      if (row._g && row._g.moved) { row._g.moved = false; return; }
      // Accordion scoped to SIBLINGS AT THIS DEPTH. Scoped to the whole layer instead, opening an
      // effect inside a filter would close the filter holding it — collapsing the row you just tapped
      // out of existence.
      listOf().forEach(e => { if (e !== fx) e._expanded = false; });
      fx._expanded = !expanded;
      kfNavSync();   // a different effect's params are in play now — drop the old row, re-arm the timeline
      FM.inspector.refresh();
    };
    // Tap ANYWHERE on the row header to open/close the editor — not just the ▸ arrow. The action
    // buttons (eye / ⋯ / delete) keep their own behaviour; the disc + name + empty space all toggle.
    head.addEventListener('click', (e) => { if (e.target.closest('.fx-icon-btn')) return; toggle(); });
    if (listOf().length > 1) head.appendChild(emIco(el('span', 'fx-grip', '⠿'), 'grip'));   // drag affordance (press-hold to reorder) — on OPEN rows too, or the one you are editing looks unmovable; #1255 EM2: drawn in Full under the look
    head.appendChild(disc); head.appendChild(name);
    /* Say when position does not matter. Nine effect types (FM.CSS_FX) are folded into a single CSS
       filter applied BEFORE the layer is drawn, so wherever you drag them the picture is the same —
       measured, not assumed. Letting someone reorder them with no feedback is a control that lies,
       and filters made it worse by handing people a second list to drag things around in.
       AFTER the name, deliberately: appended any earlier it lands between the grip and the chevron,
       so the row reads "⠿ always first › Gaussian Blur" — the tag arriving before the thing it is
       talking about. A filter row never gets it; where a filter sits decides where its children land. */
    /* Say when an effect cannot possibly do anything to THIS layer (queue 180). The toast at add time
       answers the moment of confusion; this answers reopening the project a week later and finding a
       Saturation sitting there doing nothing. Only ever shown when the app can PROVE it — see
       FM.fxDeadOnLayer, which measures one pixel through the shipped filter string.
       ONE tag, never two. Both together overflowed the row at 380px and pushed the eye button off the
       right edge — the control for switching the effect off became unreachable, on the row most likely
       to make someone want to switch it off. Caught in a screenshot; the DOM check for the tag itself
       said it fitted, because the thing being shoved out was the button next to it. So the dead hint
       takes the slot: "always first" is trivia about reordering, this is the answer to "why is nothing
       happening", and if only one of them can be on screen it is not a close call. */
    const deadWhy = FM.fxDeadOnLayer ? FM.fxDeadOnLayer(fx, layer, FM.time) : null;
    if (deadWhy) {
      const dt = el('span', 'fx-dead-tag', 'does nothing here'); dt.title = deadWhy; head.appendChild(dt);
    } else if (FM.CSS_FX && FM.CSS_FX[fx.type] && !(FM.blurInStackOrder && FM.blurInStackOrder(fx))) {   // a Gaussian Blur off its defaults is not first any more (#482 15.7)
      const tag = el('span', 'fx-first-tag', 'always first');
      /* #1351 item 2: under the look a narrow card on a computer draws the tag as its pill without its words, so its title starts with them */
      tag.title = (frameLook() ? 'Always first. ' : '') + 'Blur, brightness, contrast, saturation, hue, greyscale, sepia, invert and glow are applied together before everything else, so moving them up or down does not change the picture.';
      head.appendChild(tag);
    }
    head.appendChild(el('span', 'fx-spacer'));
    if (expanded) {
      const more = emIco(el('button', 'fx-icon-btn', '⋯'), 'more'); more.title = 'More';   // #1255 EM2: drawn in Full under the look
      more.addEventListener('click', (ev) => fxMoreMenu(layer, fx, idx, ev.currentTarget, stack));
      const del = el('button', 'fx-icon-btn fx-del'); del.title = 'Delete effect'; del.innerHTML = svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13');
      del.addEventListener('click', () => { listOf().splice(idx, 1); after(); });
      head.appendChild(more); head.appendChild(del);
      /* #1255 M6r: the boards' open effect carries its Hide beside More (M6r-*-phone and -desk .fxh); only under the look */
      if (frameLook()) { const eye = eyeButton(off, 'Effect'); eye.classList.add('fx-m6r-eye'); eye.addEventListener('click', () => { fx.enabled = !(fx.enabled !== false); afterFx(); }); head.insertBefore(eye, more); }
      /* …and the Full editor's open effect is marked, so on a computer Export hides only there (Simple keeps its Export); the mode
         test is shapeIA2rOn's (not Simple, the look on) */
      if (shapeIA2rOn()) row.classList.add('fx-m6r-full');   // #1255 M6r, a visual effect
      if (m6r3On()) m6r3Watch(row);   // #1326 a: on a computer its head follows the card's width and its name is sized to fit (above)
    } else {
      /* A HIDDEN EFFECT LOOKS HIDDEN (queue 224). Ezra: "when you press the eye button on a layer and
         it puts a cross through it, changing what it looks like, you should also make it so it does
         that when you make an effect hidden, right now its hard to tell when an effect is hidden."
         The layer's eye SWAPS GLYPH — an open eye becomes a struck-through one — while the effect's
         only faded the same open eye, which at .4 opacity on a dark row is barely a difference. This
         is the layer's own pair of paths, copied verbatim from js/timeline.js rather than redrawn, so
         the two controls cannot drift apart into two dialects of "off". */
      const eye = eyeButton(off, 'Effect');
      eye.addEventListener('click', () => { fx.enabled = !(fx.enabled !== false); afterFx(); });
      head.appendChild(eye);
    }
    // Swipe-to-delete (iOS-style): a red DELETE panel sits behind an opaque wrapper that slides left
    // to reveal it. The wrapper holds the head (+ body) so the whole row travels as one.
    const delBg = el('div', 'fx-del-bg');
    delBg.innerHTML = '<span class="fx-del-ico">' + svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6') + '</span>';
    const wrap = el('div', 'fx-swipe-wrap');
    wrap.appendChild(head);
    if (expanded) {
      const body = el('div', 'fx-ed-body');
      // A one-line "what this actually does", above the controls. Two effects can have names that
      // sound like the same thing (Directional Blur vs Motion Blur (Footage) vs the transform blur in
      // Move & Transform) and no arrangement of sliders will tell you which is which.
      /* NO EXPLANATION BLOCK (queue 378). Ezra, for the fourth time and now as a rule rather than an
         instance: *"Get rid of motion blur explanation, and make a note to get rid of all
         explanations, if you have to, write it down somewhere else, so that when we make tutorials
         the info is there for you to reference"*. (Also 331 clause 1, 346, 350.)
         The PANEL stops rendering it; the text is NOT deleted. `reg.desc` is still the browser tile's
         tooltip and still the written record of what each effect does — which is the "somewhere else"
         he asked for. Deleting 190-odd strings would have thrown away the thing he asked to keep. */
      const colourRows = {};   // colour rows by key, so a colour that follows another can listen to it (#482 polish 1.2)
      const rangeRows = {};    // …and slider rows, for a slider that follows another (#482 polish 2.1)
      const gatedRows = {};    // …and every row another control can grey, so a SLIDER that greys it re-judges it live (#482 6.3 review)
      if (fx.type === 'levels' && FM._levelsMigrate) FM._levelsMigrate(fx);   // #482 15.5: a saved one-channel Levels shows its values in that channel's set
      reg.params.forEach(p => {
        if (FM.fxRegistry.rowShown && !FM.fxRegistry.rowShown(fx, p)) return;   // #482 15.5: only the set Levels' Channel picks
        if (p.type === 'range') {
          const row = fxScrubber(fx, p, layer, idx);
          fxRulerV2(row, fx, p, layer);   // #1255 M6r: under the look, prototype v2's hand on today's ruler (nothing with the look off)
          rangeRows[p.key] = row; gatedRows[p.key] = row;
          const leadR = p.follows && rangeRows[p.follows];
          if (leadR && row._resync) leadR.addEventListener('fx-range-set', row._resync);
          // Dim and lock a slider whose value is currently being overridden by a tick box above it,
          // and say WHICH one — a greyed control with no explanation just reads as broken.
          markOverridden(row, fx, p, reg);
          markUnsupported(row, p, layer);
          body.appendChild(row);
          // A slider's NOTE (queue 904): the only way to say what a special value means — Tile Grid's Rows 0 is 'same as columns'.
          if (p.note) body.appendChild(el('div', 'fx-tog-note fx-range-note', p.note));
        }
        else if (p.type === 'toggle') body.appendChild(fxToggle(fx, p));
        else if (p.type === 'segment') { const srow = fxSegment(fx, p); gatedRows[p.key] = srow; markOverridden(srow, fx, p, reg); body.appendChild(srow); if (p.note) body.appendChild(el('div', 'fx-tog-note fx-range-note', p.note)); }
        /* ⚠️ EFFECT COLOURS KEYFRAME NOW (queue 555). Ezra, with a Gradient Overlay open: *"Colours for
           every effect like gradient overly should be key frame able"* — his screenshot shows Amount
           carrying a ◆ and a curve while Start and End have neither.
           BOTH HALVES ALREADY EXISTED and were simply not wired together, which is why this is two
           lines rather than a mechanism: `FM.evalProp` has lerped '#rrggbb' keyframes channel-wise for
           months (see lerpHexKf in scene.js), and `kfColorRow` — the colour row WITH a diamond — was
           already in this file, used by stroke and shadow. Effect colours alone were built with a plain
           row and marked `keyframable: false` in the registry. Checked before building anything, as the
           entry asked.
           The row is asked for the value through evalProp and writes through setProp, so a static colour
           stays a plain string and only becomes a keyframe object when he presses the ◆. */
        else if (p.type === 'color') {
          const crow = kfColorRow(fx.params, p.key, p.label, p.follows ? () => FM.fxRegistry.followedColour(fx.type, p.key, fx.params, FM.time) : p.default);   // follows: #482 polish 1.2; followedColour also mixes it as the kernel does (Lightning's Core, polish 11.6 review)
          colourRows[p.key] = crow;
          /* …and a following row re-reads as he changes the colour it follows: the leader's swatch and hex box fire input/change,
             which bubble to its row AFTER the row has written the new value (review of polish 1.2 — the edge stayed orange). */
          const lead = p.follows && colourRows[p.follows];
          if (lead && crow._resync) { lead.addEventListener('input', crow._resync); lead.addEventListener('change', crow._resync); }
          gatedRows[p.key] = crow;
          markOverridden(crow, fx, p, reg);   // #482 5.6: Gradient Map's Midtones greys out while Colours is Two (a no-op for every other colour row)
          body.appendChild(crow);
        }
        else if (p.type === 'layer') {   // Displacement Map: pick which OTHER layer drives the warp
          const cr = el('div', 'prop-row'); cr.appendChild(el('label', null, p.label || 'Source'));
          const sel = document.createElement('select');
          const o0 = document.createElement('option'); o0.value = ''; o0.textContent = p.selfLabel || 'This layer (self)'; sel.appendChild(o0);   // Squish says 'None' (queue 539)
          (FM.scene.layers || []).forEach(l => {
            if (l.id === layer.id || l.type === 'camera' || l.type === 'null') return;   // self / non-visual can't be a map
            if (p.audio && l.type !== 'video') return;   // #966 B11: a sound picker lists only clips that can carry sound (a song is a 'video' layer)
            const op = document.createElement('option'); op.value = l.id; op.textContent = l.name || l.type; sel.appendChild(op);
          });
          sel.value = fx.params[p.key] || '';   // stale id (deleted layer) falls back to '' → self-displace
          sel.addEventListener('change', () => { fx.params[p.key] = sel.value; FM.requestRender(); if (FM.history) FM.history.commit(); });
          cr.appendChild(sel); body.appendChild(cr);
        }
      });
      /* A ROW A SLIDER GREYS IS RE-JUDGED THE MOMENT THAT SLIDER MOVES (#482 6.3 review — the audio rows have done this since
         the #482 3.6 review). The panel is not rebuilt for a slider move and a greyed row is pointer-events:none, so Drop
         Shadow's Smoothness, greyed at Spread 100%, stayed locked after Spread came back to 50, and Spread and Smoothness
         stayed live after Softness went to 0. An option row that greys one rebuilds the panel already. */
      reg.params.forEach(p => {
        const gr = gatedRows[p.key]; if (!gr) return;
        [p.overriddenBy, p.alsoGate && p.alsoGate.by].concat((p.liveAlso || []).map(c => c && c.by)).forEach(k => { const lead = k && rangeRows[k]; if (lead) lead.addEventListener('fx-range-set', () => regate(gr, fx, p, reg)); });   // liveAlso: #1246 r5
      });
      /* #482 15.7: Repeat edges, Direction, Mix or Blend off their defaults take this blur out of the CSS filter that runs before
         everything else, so where its row sits now matters — the row says so, in the note style a slider already uses. */
      if (FM.blurInStackOrder && FM.blurInStackOrder(fx)) body.appendChild(el('div', 'fx-tog-note fx-range-note fx-blur-order', 'With these settings it runs in stack order, like the effects around it, not first.'));
      // Remove Object: dragging a box on the canvas beats nudging four % sliders (esp. on a phone)
      if (fx.type === 'touchup' && FM.touchupTool) {
        const pick = el('button', 'fx-add-btn', 'Select area on canvas');
        pick.style.marginTop = '0';   // .fx-ed-body's gap already spaces it
        pick.addEventListener('click', () => { leaveFxBrowser(); FM.touchupTool.open(layer.id, fx); });
        body.appendChild(pick);
      }
      /* A FILTER'S CHILDREN (queue 113). They come AFTER the container's own controls, so Strength —
         the one thing that acts on all of them — reads as the heading it is rather than as one more
         effect in the list. Ezra: "at the top you will have an opacity slider, so you can turn down the
         effects strength and it will automatically apply it to every effect under that filter."
         Each child is a normal fxRow pointed at the FILTER's list, so it gets the same open/close, eye,
         delete, swipe and drag-to-reorder as any other effect, scoped to inside the filter. */
      if (isBox) {
        // #482 4.2: the ◐ beside the filter's own Strength — hold it to see the layer without its filters
        if (rangeRows.strength) rangeRows.strength.appendChild(compareButton(layer));
        const kids = el('div', 'fx-kids');
        const kl = fx.effects || [];
        if (!kl.length) kids.appendChild(el('div', 'insp-hint', 'This filter is empty. Add an effect to it below.'));
        const KID_STACK = { list: () => fx.effects || [], after: afterFx };
        kl.forEach((ch, ci) => kids.appendChild(fxRow(layer, ch, ci, KID_STACK)));
        const addK = el('button', 'fx-add-btn fx-add-kid', '+ Add effect to this filter');
        addK.addEventListener('click', () => { if (FM.fxBrowser) FM.fxBrowser.open(layer, { into: fx }); });
        kids.appendChild(addK);
        body.appendChild(kids);
      }
      if (!reg.params.length && !isBox) body.appendChild(el('div', 'insp-hint', 'No adjustable parameters.'));
      if (row.classList.contains('fx-noop')) {
        const why = noopWhy(fx);
        body.appendChild(el('div', 'insp-hint fx-noop-hint',
          'This is on, but it changes nothing on this layer at these settings' + (why ? ': ' + why : '') + '.'));
      }
      m6rColumn(row, body);   // #1326 b: one width for every value box of this open effect (under the look only)
      wrap.appendChild(body);
    }
    row.appendChild(delBg);
    row.appendChild(wrap);
    row._wrap = wrap; row._delBg = delBg;
    if (expanded && !isBox && (layer.effects || []).indexOf(fx) >= 0) fxFoldM6r(row, layer, fx, reg);   // #1255 M6r: a phone's fold row over an open effect on the layer's own stack (the Effects page hands rows its merged stack, so not !stack); nothing with the look off
    attachFxGestures(row, head, layer, fx, idx, stack);   // swipe-left = delete · press-hold + drag = reorder
    return row;
  }

  /* "ON MY CLIP" (#482 15.4). The Filters tab's tiles show every look on a stock photograph; switched on, each tile is the
     selected clip at the playhead with that filter added (FM.fxThumbs.mountFilter's layer path; a shape or text clip keeps the
     stock photo). The state lives here, per device, OFF by default — so until the switch is drawn and he has picked how it
     looks (#545, the backlog's "draw first"), nothing on the tab changes. The switch only has to call set(). */
  const FLT_ONCLIP_KEY = 'fm.flt.onclip';
  FM.filtersOnClip = {
    get: function () { try { return localStorage.getItem(FLT_ONCLIP_KEY) === '1'; } catch (e) { return false; } },
    set: function (on) { try { localStorage.setItem(FLT_ONCLIP_KEY, on ? '1' : '0'); } catch (e) {} if (FM.inspector && FM.inspector.refresh) FM.inspector.refresh(); },
  };
  /* The Filters subsection (queue 113, step 5). His words: "now I want a third subsection for filters.
   * It'll work the same as the others" and "You will make a Bunch of filters and section them, so that
   * people can find stuff organised, like how the effects are organised."
   *
   * A browse list, sectioned, saying for each look WHAT IS IN IT. That last part is deliberate and is
   * the thing a thumbnail would not tell you: the whole promise of a filter here is that it is not a
   * black box — it is a group of ordinary effects you can open and retune — so the list names them
   * before you commit. Tapping a row adds it and drops you back on the stack with it open.
   *
   * NO THUMBNAILS IN THIS VERSION, and that is a real gap rather than a decision: the thumbnail system
   * is built around ONE effect type per tile (fx-thumbs' mountPreset takes preset.fx, a type STRING),
   * so filters need their own recipe branch there. That is its own release; a list that says what a
   * look contains is worth having in the meantime, and is more use than the picker menu it replaces. */
  /* HOST (#1299): the tab drawn somewhere else than the card: the effects browser's own sheet or panel, the way MFL2's boards draw it
     (js/fx-browser.js fltHost). { layer(): the layer as it is now; again(): draw the tab again; done(): something was added }. With
     no host this is the card's tab, exactly as it was.
     Its layer (a second reading): an undo puts new layers in under the browser, so there it is asked for each time, and one that has gone is
     NONE, never the one the tab was drawn for: a filter added to that went nowhere and he was told it was added. What a look is shown on
     is what Add adds it to. (In the card an undo draws the tab again.) */
  function filtersSection(layer, host) {
    const at = () => host ? host.layer() : layer;
    const shownOn = () => host ? at() : (FM.selectedLayer ? FM.selectedLayer(FM.scene) : null);
    const s = section('Filters');
    const h4 = s.querySelector('h4'); if (h4) h4.remove();
    /* NO EXPLANATION PARAGRAPH, and no sub-line under the Empty filter row (queue 301). His words:
       "Get rid of the explanations here, the top one saying what filters are and the second one
       underneath the add empty filter, so the empty filter button can be smaller and take up less
       space." Both were mine, both were prose above the thing you came here to tap, and on a phone
       they pushed the actual looks below the fold. The grid of filters says what this tab is. */
    /* Build-your-own lives here now (queue 220). "+ Add Filter" is gone from the Effects tab because he
       wants one door — so this door has to carry BOTH things people arrive for, a ready-made look and an
       empty one to fill yourself, or removing that button would have removed the feature. */
    const mkEmpty = el('button', 'flt-row flt-empty');
    /* The + is not decoration and is not scope creep: it is doing the job the deleted sub-line was
       doing. Stripped to the bare words "Empty filter", a full-width row directly under a heading reads
       as ANOTHER heading rather than a button. The + is this app's own add idiom ("+ Add Effect",
       "+ Add Audio Effect"), costs no height, and is how he referred to the control himself — "the add
       empty filter". */
    mkEmpty.appendChild(el('div', 'flt-name', '+  Empty filter'));
    mkEmpty.addEventListener('click', () => {
      const box = FM.fxRegistry.makeInstance(FM.FX_CONTAINER);
      if (!box) { if (FM.toast) FM.toast('Filters aren’t available'); return; }
      const L = at(); if (!L) return;
      box.effects = [];
      if (!L.effects) L.effects = [];
      L.effects.forEach(e => { e._expanded = false; });
      box._expanded = true;
      L.effects.push(box);
      fxTab = 'visual';
      afterFx();
      if (host) host.done();
    });
    /* SEARCH SHARES THE EMPTY FILTER ROW (#482 batch 4.3, layout A). Forty-odd looks in ten rows is a lot of sideways
       swiping when he already knows the word — "night", "film", "warm". It matches the name, the description and the
       names of the effects inside, the same three things a tile's title tells him. The field sits on the row the Empty
       filter button already takes, so the tab gains no height. While there is text in it the results REPLACE the rows
       below; clearing it puts them back. */
    const top = el('div', 'flt-top');
    const search = el('label', 'flt-search');
    search.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
    const qIn = el('input', 'flt-q'); qIn.type = 'search'; qIn.placeholder = 'Search filters'; qIn.setAttribute('aria-label', 'Search filters');
    qIn.autocomplete = 'off'; qIn.spellcheck = false; qIn.value = _fltQuery;
    const qx = el('button', 'flt-q-x', '✕'); qx.type = 'button'; qx.title = 'Clear the search'; qx.setAttribute('aria-label', 'Clear the search');
    if (FM.drawnX) FM.drawnX(qx, 18);   // queue 965: one drawn ✕ for the app
    qx.classList.toggle('hidden', !_fltQuery);
    search.appendChild(qIn); search.appendChild(qx);
    top.appendChild(search); top.appendChild(mkEmpty);
    s.appendChild(top);
    const results = el('div', 'flt-results hidden');
    s.appendChild(results);
    const browse = [];   // everything the results stand in for while he is searching
    const keep = n => { browse.push(n); s.appendChild(n); return n; };
    /* ONE TILE BUILDER, USED TWICE (queue 444, clause 5). Ezra: "make it so you can fave them and they
       go to the top when you do, not the categories but each individual. And it doesn't take it away
       from its group when you do so."
       That last sentence is the whole design: a favourite is not a MOVE, it is a SECOND PLACE the same
       filter appears. So the favourites row and the category rows are drawn by the same function from
       the same definitions — nothing is reordered and nothing is removed from its section. Two calls to
       one builder rather than two builders, because two would be two chances for a fave tile and its
       twin in the category below to stop behaving the same way. */
    /* TOGGLE, THEN ADD — like the effects menu (queue 464). Ezra: *"When adding filters make it so that
       you can toggle them select and then have to press add, like the main effects menu, this is good so
       I can see them all quickly and not have to add then delete and go back. And so you can add multiple
       at once if you're heart desires"*.
       He gave the reason as well as the request and the reason IS the spec: tapping a filter used to
       apply it immediately AND jump back to the stack, so trying three looks meant add, look, delete, go
       back, three times over.
       The badge and the button are the effects browser's own classes (`.fxb-pick`, `.fxb-commit-go`), so
       the two menus look and count the same rather than becoming two dialects of one idea. The BAR needs
       its own positioning: `.fxb-commit` is `position:absolute` against the effects sheet, and there is
       no such sheet here — see `.flt-commit` in styles.css. */
    /* ⚠️ PAGE DOTS UNDER A FILTER ROW (queue 565). Ezra: "Make it obvious that you can scroll on filter
       rows to show more, like do the little dots at the bottom or sum."
       A filter row holds more than fits and scrolls sideways, and nothing on screen said so — the tiles
       past the right edge may as well not have existed.
       ⚠️ SAME VOCABULARY AS THE ADD MENU, NOT A SECOND ONE. The shape grid has paged sideways with dots
       since v2.39, so the MARK here is that mark: `.addmenu-dot`, the identical 6px span, with `.on` for
       the current page. Only the container differs, because `.addmenu-dots` is `position: sticky` for the
       add sheet and a filter row wants none of that.
       ⚠️ AND THEY ARE SPANS, NOT BUTTONS — that is a measured decision recorded in js/addmenu.js, not a
       style preference: a 6px dot made into a <button> is a 2px-reach click target, and it puts one extra
       item per page into the tab order announcing itself as a button. The ROW is the affordance; the dots
       are the readout.
       ⚠️ NOTHING IS DRAWN WHEN THE ROW FITS. Dots under a row with nothing hidden are a control pointing
       at nothing, which is the "clutter explaining itself" this panel has had removed from it twice. */
    function rowDots(grid) {
      const host = el('div', 'flt-dots');
      /* -1, not 0: `build()` bails when the page count is unchanged, so starting at 0 meant a row that
         FITS matched on the first pass and returned before applying `hidden` — leaving an empty host
         still carrying its margins under every short row. Measured as 4px of stray space per row. */
      let count = -1;
      /* ⚠️ CEIL, NOT ROUND (queue 675). `round` is right for a ratio of 2.0 and a lie at 1.25: a row
         holding five tiles where four fit overflows by a quarter of a page, rounds to ONE, and draws a
         single dot under a row the user can visibly scroll. The outer guard has already established
         that it overflows, so the answer can never legitimately be 1 — any overflow at all is a second
         page. Exposed by adding a fifth Cinematic filter, but the arithmetic was always wrong; every
         section happened to sit at a whole number of pages until one did not. */
      /* …AND A PAGE IS ONE ‹ › STEP, GAP INCLUDED (queue 976 review). Width over width ignores the gap, so a row of
         exactly two pages — eight tiles where four fit, Retro / Analogue at 1280: 536 in 263 — counted THREE, one ›
         went from the first dot to the last, and the middle one could never be lit. Row plus one gap over page plus one
         gap is the tiles over the tiles per page (546 / 273 = 2; Cinematic's nine: 2.25 → 3). The 0.02 absorbs the
         whole-pixel rounding of the two widths, which can put an exact 2 a hair over; a real part-page is ≥ 0.25. */
      const pages = () => {
        const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
        return Math.max(2, Math.ceil((grid.scrollWidth + gap) / Math.max(1, grid.clientWidth + gap) - 0.02));
      };
      const build = () => {
        const n = grid.scrollWidth > grid.clientWidth + 4 ? pages() : 0;
        if (n === count) return;
        count = n;
        host.textContent = '';
        host.classList.toggle('hidden', n === 0);
        for (let i = 0; i < n; i++) host.appendChild(el('span', 'addmenu-dot' + (i === 0 ? ' on' : '')));
      };
      /* A page is one ‹ › step (queue 976): the row's width plus one gap = the whole tiles that fit. Spreading the scroll
         position evenly over the dots lit the LAST dot one page early — Cinematic at 1280: one › lands at 273 of 342 and
         273/342 × 2 rounds to 2 — so the dots said "the end" while › still offered more. The last dot now means the end. */
      const mark = () => {
        if (!count) return;
        const max = grid.scrollWidth - grid.clientWidth;
        const pageW = Math.max(1, grid.clientWidth + (parseFloat(getComputedStyle(grid).columnGap) || 0));
        const i = grid.scrollLeft >= max - 2 ? count - 1 : Math.min(count - 2, Math.round(grid.scrollLeft / pageW));
        [].forEach.call(host.children, (d, k) => d.classList.toggle('on', k === i));
      };
      grid.addEventListener('scroll', mark, { passive: true });
      /* Built on a ResizeObserver rather than once, because the row has NO WIDTH the moment it is
         created — the panel is still laying out — so a single pass would count one page every time and
         draw nothing. Same reason the effects sheet watches its canvas (queue 528). */
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => { build(); mark(); });
        ro.observe(grid);
      }
      build();
      setTimeout(() => { build(); mark(); }, 0);
      return host;
    }

    /* ⚠️ A MOUSE PAGES A FILTER ROW WITH ‹ ›, NOT A SCROLLBAR (queue 976). Ezra: "On pc to slide through the filter menus
       theres a white slider bar that looks really tacky, and it shows up on mac sometimes too, i think this stemmed from
       the main use of sliding being trackerpad". The bar was `scrollbar-width: thin` for a desktop pointer, and since
       Chrome 121 that standard property turns the ::-webkit rules that made it dark OFF — measured 11px and light.
       See js/rail-arrows.js. The rail holds the grid AND its dots, so `grid.nextElementSibling` is still the dot host
       (queue 565's test reads it). */
    function filterRail(grid) {
      const rail = el('div', 'flt-rail');
      rail.appendChild(grid);
      rail.appendChild(rowDots(grid));
      if (FM.railArrows) FM.railArrows(rail, grid, { item: '.flt-tile' });
      return rail;
    }

    const paintFilterPicks = () => {
      const within = host ? s : (document.querySelector('.insp-body') || document);
      within.querySelectorAll('.flt-tile[data-fltid]').forEach(t => {
        const n = _fltPicks.indexOf(t.dataset.fltid);
        let b = t.querySelector('.fxb-pick');
        if (n < 0) { if (b) b.remove(); t.classList.remove('is-picked'); return; }
        if (!b) { b = el('span', 'fxb-pick'); t.appendChild(b); }
        b.textContent = String(n + 1);
        t.classList.add('is-picked');
      });
      const bar = within.querySelector('.flt-commit');
      if (bar) {
        bar.classList.toggle('hidden', !_fltPicks.length);
        fitFilterBar(bar);
      }
    };
    /* The bar's words, at full length — then SHORTENED ONLY WHILE A LINE STILL OVERFLOWS (#482 batch 4, measured on the
       sheet: the PC Studio inspector is 307 px, narrower than the phone). In this order, each step only if the last was not
       enough: Clear becomes ✕, "Add to all 3 clips" drops "Add to", "Add 1 filter" becomes Add, and the Strength name goes
       (the % beside the strip still says what it is). */
    function fitFilterBar(bar) {
      const n = _fltPicks.length, T = allTargets();
      const go = bar.querySelector('.fxb-commit-go'), clr = bar.querySelector('.fxb-commit-clear');
      const all = bar.querySelector('.flt-all'), lab = bar.querySelector('.flt-str-label');
      if (go) go.textContent = n === 1 ? 'Add 1 filter' : 'Add ' + n + ' filters';
      if (clr) { clr.textContent = 'Clear'; clr.classList.remove('flt-x', 'fm-x'); clr.title = 'Clear the picks'; clr.setAttribute('aria-label', 'Clear the picks'); }
      if (all) {
        all.classList.toggle('hidden', T.list.length < 2);
        all.textContent = T.picked ? 'Add to ' + T.list.length + ' selected' : 'Add to all ' + T.list.length + ' clips';
        all.title = T.picked ? 'Add to the ' + T.list.length + ' photo and video clips you have selected' : 'Add to every photo and video clip (' + T.list.length + ')';
      }
      if (lab) lab.classList.remove('hidden');
      if (!n) return;
      const parts = [].slice.call(bar.querySelectorAll('.flt-line, .flt-line > button'));
      const over = () => parts.some(p => p.offsetParent && p.scrollWidth > p.clientWidth + 1);
      const steps = [
        () => { if (clr) { clr.textContent = '✕'; clr.classList.add('flt-x'); if (FM.drawnX) FM.drawnX(clr, 20); } },   // queue 965: one drawn ✕
        () => { if (all && !T.picked) all.textContent = 'All ' + T.list.length + ' clips'; },
        () => { if (go) go.textContent = 'Add'; },
        () => { if (lab) lab.classList.add('hidden'); },
      ];
      for (let i = 0; i < steps.length && over(); i++) steps[i]();
    }

  /* ⚠️ PICKING A FILTER NOW SHOWS IT ON HIS CANVAS (queue 554). Ezra: *"When selecting filters it
     doesn't actually preview what it will look like when you add them"*.
     MEASURED FIRST, because the entry named two different possible faults and they need different fixes:
     all 30 filter tiles DO render their own thumbnail (`mountFilter`), and picking one changed **0
     pixels** on the main canvas. So the tiles were never the problem — the CANVAS was.
     ⚠️ NO NEW MECHANISM. The effects browser has previewed picks live since queue 277 through
     `FM._fxPreview = { id, list }`, which the compositor reads and which touches nothing in the scene —
     no history, no autosave, no export. A filter is just a named list of ordinary effects, so it flattens
     straight into the same list. Building a second preview path beside that one is exactly how two
     things drift apart.
     Cleared on commit and on leaving the tab, for the same reason the browser clears it: a preview that
     outlives the picking is a canvas showing something the project does not contain. */
  /* ⚠️ THE PREVIEW IS WHAT ADD WILL ADD (#986 C52, hunt). This built its own list from the RAW recipe — every child with
     `Object.assign` of the recipe's params — while Add lands `fitToLayer(filters.makeInstance(id))`: children validated and
     clamped by saneChild, and the ones that do not suit the layer dropped. So the canvas could show ingredients Add
     throws away. Now each pick is the very container Add pushes, fitted to the layer being previewed, and a pick that
     suits nothing here previews as nothing — as Add refuses it. The compositor renders a container like any effect. */
  function filterPreviewStack(layer) {
    const L = layer || (FM.selectedLayer ? FM.selectedLayer(FM.scene) : null);
    const out = [];
    if (!L || !FM.filters || !FM.filters.makeInstance) return out;
    _fltPicks.forEach(id => {
      const box = FM.filters.makeInstance(id, L.start || 0);   // on the previewed clip's clock, as Add lands it (#1210)
      const fitted = box ? FM.fxRegistry.fitToLayer(box, L) : null;
      if (fitted) out.push(atStrength(fitted));
    });
    return out;
  }
  /* STRENGTH BEFORE ADD (#482 batch 4.1). The picks preview at the bar's Strength and land at it, so "this look, but
     gentler" is one drag before Add instead of Add, open the row, find its Strength. It is the container's own `strength`
     — the cross-fade drawFilterContainer already does — so nothing new renders; at 100 % it is the 1 a new filter has. */
  /* …AND ONE OF HIS OWN FILTERS KEEPS THE STRENGTH HE SAVED IT WITH (the fx landing on fb2, where #482 15.2 met 4.1). Since
     15.2 a saved filter comes out of FM.filters.makeInstance with its own Strength and finish; 4.1 then OVERWROTE that
     Strength with the bar's, so with the bar untouched (100 %) a filter he had saved at 60 % previewed and landed at 100 %.
     The landing fixed it by SCALING (saved × bar: 60 % saved, bar at 50 % → 30 %), which is a number nobody can see.
     THE BAR STARTS AT HIS STRENGTH INSTEAD (#1154, the PM's call on sheet 1's "or should the bar start at the saved
     Strength?"): picking a filter he saved at 60 % moves the bar to 60 % (the tile's click, fltOwnStrength), so what the bar
     says is what it previews and lands at, and moving the bar then sets the Strength directly. A library look has no
     Strength of its own, so picking one leaves the bar where it is and it lands at the bar — 4.1 exactly as it was. A
     saved Strength that is KEYFRAMED cannot be one number on the bar: it keeps the scaling (its keys × the bar, untouched
     at 100 %), its own value read once per container because the bar re-applies this while the finger moves. */
  const _fltOwnStrength = new WeakMap();
  function atStrength(box) {
    if (!box.params || typeof box.params !== 'object') box.params = {};
    if (!_fltOwnStrength.has(box)) _fltOwnStrength.set(box, box.params.strength);
    const own = _fltOwnStrength.get(box), k = Math.max(0, Math.min(1, _fltStrength));
    if (FM.isAnimated(own)) box.params.strength = k === 1 ? own : Object.assign({}, own, { kf: own.kf.map(f => (f && typeof f.v === 'number') ? Object.assign({}, f, { v: f.v * k }) : f) });
    else box.params.strength = k;
    return box;
  }
  /* The Strength a picked filter puts the bar at (#1154): his own saved filter's, when it is one number; null for a library
     look (no params) and for a keyframed one — the bar is left where it is. */
  function fltOwnStrength(id) {
    const def = FM.filters && FM.filters.get ? FM.filters.get(id) : null;
    const v = def && def.params ? def.params.strength : null;
    return (typeof v === 'number' && isFinite(v)) ? Math.max(0, Math.min(1, v)) : null;
  }
  let _fltBarSync = null;   // the bar's own repaint (its box and its tick strip), set by the bar each time it is built
  function restartFilterPreview() {
    const layer = shownOn();
    if (!layer) { FM._fxPreview = null; if (FM.requestRender) FM.requestRender(); return; }
    FM._fxPreview = _fltPicks.length ? { id: layer.id, list: filterPreviewStack(layer) } : null;
    if (!FM._fxPreview && FM._fxPicksBack) FM._fxPicksBack();   // S71l (#1289): beside the effects browser the stage goes back to what is picked there
    if (FM.requestRender) FM.requestRender();
  }
  FM._filterPreviewStack = filterPreviewStack;   // suite seam

    const applyFilter = (id, onto) => {
      const mine = at(), L = onto || mine;
      const f = FM.filters.get(id);
      if (!f) return { ok: false, why: 'gone' };
      const box = FM.filters.makeInstance(id, L.start || 0);   // its keys start with the clip it lands on (#1210)
      if (!box) return { ok: false, why: 'unavailable', name: (f && f.name) || id };
      const fitted = FM.fxRegistry.fitToLayer(box, L);
      if (!fitted) return { ok: false, why: 'unsuited', name: f.name };
      atStrength(fitted);   // #482 4.1: it lands at the Strength it was previewed at
      if (!L.effects) L.effects = [];
      if (L === mine) L.effects.forEach(e => { e._expanded = false; });
      fitted._expanded = L === mine;   // open on the layer he is looking at; the others "Add to all" reaches are left as they were
      L.effects.push(fitted);
      return { ok: true, name: f.name, dropped: box.effects.length - fitted.effects.length };
    };
    /* ADD TO ALL CLIPS (#482 batch 4.5). One look across a whole edit is the usual reason to reach for a filter, and doing
       it clip by clip was open, pick, Add, select the next, again. Every photo and video clip — or, with several layers
       selected, the photos and videos among them — gets the picks in one Add, which is ONE history step, so one undo
       takes the lot back off. Offered only when there are two or more: with one it is the Add button beside it. */
    const allTargets = () => {
      const vis = l => !!(l && (l.type === 'image' || l.type === 'video'));
      const sel = FM.selectionIds ? FM.selectionIds() : [];
      const pool = sel.length > 1 ? sel.map(id => FM.layerById(FM.scene, id)) : (FM.scene.layers || []);
      return { list: pool.filter(vis), picked: sel.length > 1 };
    };

    const mkTile = (f) => {

        /* A TILE, matching the effects and audio browsers (queue 220). He asked for the section to work
           "like how effects and audio does", and those are grids of pictures — a picture is how you
           choose a LOOK, which is the one thing a sentence is bad at.
           The description and the ingredient list stay, as the tile's title, because they are the thing
           the picture cannot tell you: that a filter is not a black box but a group of ordinary effects
           you can open and retune. */
        const row = el('button', 'flt-tile');
        const th = el('div', 'flt-thumb');
        const cv = el('canvas', 'flt-thumb-cv');
        th.appendChild(cv);
        row.appendChild(th);
        // #482 15.4: on his clip when "On my clip" is switched on (FM.filtersOnClip) — off, exactly the stock tile it always was
        if (FM.fxThumbs && FM.fxThumbs.mountFilter) FM.fxThumbs.mountFilter(cv, f.id, FM.filtersOnClip && FM.filtersOnClip.get() ? layer : null);
        row.appendChild(el('div', 'flt-name', f.name));
        // What it is made of, in the app's own words for those effects — so the names match what you
        // will see inside the filter once it is added, not a second vocabulary invented here.
        const made = (f.effects || []).map(c => {
          const reg = FM.fxRegistry.get(c.type);
          return (reg && reg.label) || c.type;
        }).filter(Boolean);
        // On the tile itself these would be three lines of text under a 62px picture at 380px wide, so
        // they move to the title — still there when you want them, not shouting over the grid.
        row.title = f.name + (f.desc ? ': ' + f.desc : '') + (made.length ? '\nMade of: ' + made.join(' · ') : '');
        row.dataset.fltid = f.id;
        row.addEventListener('click', () => {
          const i = _fltPicks.indexOf(f.id);
          if (i >= 0) _fltPicks.splice(i, 1); else _fltPicks.push(f.id);
          if (i < 0) {   // #1154: one of his own filters puts the bar at the Strength he saved it with
            const own = fltOwnStrength(f.id);
            if (own != null) { _fltStrength = own; if (_fltBarSync) _fltBarSync(); }
          }
          paintFilterPicks();
          restartFilterPreview();   // queue 554 — show it on HIS canvas, not just on the tile
        });
      /* THE STAR (clauses 3 and 4). On the tile rather than in a menu: it is a per-filter thing he can
         change while looking at the grid, and a menu would be two taps to express a preference.
         It stops propagation, or starring a filter would also ADD it — the tile's own click is the
         "use this look" action and the star sits inside it. */
      const star = el('button', 'flt-fave');
      const paintStar = () => {
        const on = FM.filters.isFave(f.id);
        star.classList.toggle('on', on);
        star.textContent = on ? '\u2605' : '\u2606';
        star.title = on ? 'Remove \u201c' + f.name + '\u201d from favourites' : 'Add \u201c' + f.name + '\u201d to favourites';
        star.setAttribute('aria-label', star.title);
      };
      paintStar();
      star.addEventListener('click', (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        FM.filters.toggleFave(f.id);
        // Redraw the whole browser: the favourites row above has to gain or lose this filter, and the
        // twin tile in the category has to relight its star. Repainting only this one would leave the
        // other showing the opposite state.
        if (host) host.again(); else afterFx();
      });
      row.appendChild(star);
      if (f.custom) holdToDelete(row, f);
      return row;
    };
    /* ONE OF HIS OWN FILTERS CAN BE DELETED FROM ITS TILE (#482 4.3, queue 986's held row). Nothing else in the app removes a
       saved filter — the only preset sheet that deletes is the Effects browser's, where the filter container is hidden — so
       the row that finally lists them has to. Press and hold the tile (right-click with a mouse) for a menu, the way a
       layer's and an effect's own menus open; a plain tap still picks it. Asked first, because a saved filter is not in the
       project's history and no undo brings it back. */
    function holdToDelete(row, f) {
      let lp = null, shown = false;
      const menu = (x, y) => {
        if (shown) return; shown = true;
        if (!FM.contextMenu) return;
        FM.contextMenu.show(Math.max(8, x - 80), y + 6, [{ label: 'Delete “' + f.name + '”…', danger: true, action: () => {
          if (!confirm('Delete your filter “' + f.name + '”? This can’t be undone.')) return;
          if (FM.effectPresets && FM.effectPresets.remove) FM.effectPresets.remove(f.id);
          const i = _fltPicks.indexOf(f.id); if (i >= 0) { _fltPicks.splice(i, 1); restartFilterPreview(); }
          if (FM.toast) FM.toast('Deleted “' + f.name + '”', 1600);
          if (host) host.again(); else FM.inspector.refresh();
        } }], { from: row.getBoundingClientRect(), opener: row });   // #1255 D1: under the new look it hangs from the held tile on a pointer
      };
      const stop = () => { if (lp) { clearTimeout(lp.t); lp = null; } };
      row.addEventListener('pointerdown', e => {
        shown = false;
        if (e.pointerType === 'mouse') return;
        stop();
        const x0 = e.clientX, y0 = e.clientY;
        lp = { x0: x0, y0: y0, t: setTimeout(() => { lp = null; menu(x0, y0); }, 550) };
      });
      row.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x0, e.clientY - lp.y0) > 8) stop(); });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => row.addEventListener(n, stop));
      row.addEventListener('contextmenu', e => { e.preventDefault(); stop(); menu(e.clientX, e.clientY); });
      // the click that ends a press which opened the menu must not also pick the filter
      row.addEventListener('click', e => { if (shown) { shown = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    }

    /* FAVOURITES FIRST — and every one of these still appears in its own category below. */
    const favs = (FM.filters.faves && FM.filters.faves()) || [];
    if (favs.length) {
      keep(el('div', 'insp-sub-label', 'Favourites'));
      const fwrap = el('div', 'flt-grid');
      favs.forEach(f => fwrap.appendChild(mkTile(f)));
      keep(filterRail(fwrap));
    }
    /* HIS OWN SAVED FILTERS (queue 986, hunt C9; drawn in #482 batch 4, layout A). "Save this effect as preset…" on a filter
       row has stored them since queue 581, and nothing listed them — a saved filter he had not starred first was gone for
       good. Under Favourites and above the library, because these are his and the library is everyone's. Held press
       deletes one (holdToDelete above). */
    const yours = (FM.filters.custom && FM.filters.custom()) || [];
    if (yours.length) {
      keep(el('div', 'insp-sub-label flt-yours', 'Your filters'));
      const ywrap = el('div', 'flt-grid');
      yours.forEach(f => ywrap.appendChild(mkTile(f)));
      keep(filterRail(ywrap));
    }
    (FM.filters.sections() || []).forEach(sec => {
      const list = FM.filters.bySection(sec.key);
      if (!list.length) return;
      keep(el('div', 'insp-sub-label', sec.label));
      const wrap = el('div', 'flt-grid');
      list.forEach(f => wrap.appendChild(mkTile(f)));
      keep(filterRail(wrap));
    });
    /* The search (#482 4.3): name, description and the names of the effects inside, any word order, every word must
       match. His own filters are searched too, first. Painted into `results` without rebuilding the panel, so the field
       keeps its focus and the keyboard stays up while he types. */
    const words = f => [f.name, f.desc || ''].concat((f.effects || []).map(c => { const r = FM.fxRegistry.get(c.type); return (r && r.label) || c.type; }))
      .join(' ').toLowerCase();
    const paintSearch = () => {
      const text = _fltQuery.trim().toLowerCase();
      search.classList.toggle('typing', !!_fltQuery);
      qx.classList.toggle('hidden', !_fltQuery);
      browse.forEach(n => n.classList.toggle('hidden', !!text));
      results.textContent = '';
      results.classList.toggle('hidden', !text);
      if (!text) return;
      const terms = text.split(/\s+/).filter(Boolean);
      const seen = {};
      const pool = yours.concat(FM.filters.all ? FM.filters.all() : []).filter(f => f && !seen[f.id] && (seen[f.id] = true));
      const hits = pool.filter(f => { const w = words(f); return terms.every(t => w.indexOf(t) >= 0); });
      const shown = _fltQuery.trim();
      if (!hits.length) { results.appendChild(el('div', 'insp-hint flt-none', 'No filters match “' + shown + '”')); return; }
      results.appendChild(el('div', 'insp-sub-label', (hits.length === 1 ? '1 filter matches' : hits.length + ' filters match') + ' “' + shown + '”'));
      const g = el('div', 'flt-grid');
      hits.forEach(f => g.appendChild(mkTile(f)));
      results.appendChild(filterRail(g));
      paintFilterPicks();   // a look already picked shows its number here too
    };
    qIn.addEventListener('input', () => { _fltQuery = qIn.value; paintSearch(); });
    qIn.addEventListener('keydown', e => { if (e.key === 'Escape' && qIn.value) { e.preventDefault(); e.stopPropagation(); qIn.value = ''; _fltQuery = ''; paintSearch(); } else if (e.key === 'Enter') qIn.blur(); });
    qx.addEventListener('click', e => { e.preventDefault(); qIn.value = ''; _fltQuery = ''; paintSearch(); qIn.focus(); });

    /* The commit bar. Hidden until something is picked — an empty "Add 0 filters" sitting under the
       grid would be a control that does nothing, which is worse than no control. */
    const bar = el('div', 'fxb-commit flt-commit hidden');
    const clear = el('button', 'fxb-commit-clear', 'Clear');
    clear.type = 'button';
    clear.addEventListener('click', () => { _fltPicks = []; paintFilterPicks(); restartFilterPreview(); });
    const go = el('button', 'fxb-commit-go', 'Add 1 filter');
    go.type = 'button';
    go.addEventListener('click', () => {
      if (!_fltPicks.length || !at()) return;
      const picks = _fltPicks.slice();
      _fltPicks = [];
      /* The previewed copies go BEFORE the real ones land, or the layer briefly carries both — the same
         ordering the effects browser's commitPicks uses, and for the same reason. */
      FM._fxPreview = null; FM._fxCompare = null;
      let added = 0, dropped = 0; const failed = [];
      // IN THE ORDER HE PICKED THEM. The badges are numbered, so applying them in any other order would
      // make the numbers a lie — and filters stack, so the order changes the result.
      picks.forEach(id => {
        const r = applyFilter(id);
        if (r.ok) { added++; dropped += (r.dropped || 0); }
        else failed.push(r.name || id);
      });
      _fltStrength = 1;
      // Back to the stack once, at the end — not once per filter.
      fxTab = 'visual';
      afterFx();
      if (host) host.done();
      if (FM.toast) {
        const what = added === 1 ? '1 filter' : added + ' filters';
        FM.toast(failed.length
          ? 'Added ' + what + '. ' + failed.length + ' did not suit this layer'
          : (dropped ? 'Added ' + what + '. ' + dropped + ' part(s) did not suit this layer' : 'Added ' + what));
      }
    });
    /* #482 4.5 — the same picks, on every photo and video clip, in one history step (allTargets above). */
    const all = el('button', 'flt-all', 'Add to all clips');
    all.type = 'button';
    all.addEventListener('click', () => {
      const T = allTargets().list;
      if (!_fltPicks.length || T.length < 2) return;
      const picks = _fltPicks.slice();
      _fltPicks = [];
      FM._fxPreview = null; FM._fxCompare = null;
      let landed = 0, missed = 0;
      T.forEach(L => {
        let any = false;
        picks.forEach(id => { const r = applyFilter(id, L); if (r.ok) any = true; });
        if (any) landed++; else missed++;
      });
      _fltStrength = 1;
      fxTab = 'visual';
      afterFx();   // ONE commit for every clip — one undo takes the lot back off
      if (host) host.done();
      if (FM.toast) {
        const what = picks.length === 1 ? 'the filter' : picks.length + ' filters';
        FM.toast('Added ' + what + ' to ' + landed + (landed === 1 ? ' clip' : ' clips') + (missed ? '. ' + missed + ' did not suit it' : ''), 2200);
      }
    });
    /* LAYOUT A (#482 batch 4, decided 11 Oct under his rule): two lines, everything showing. The first is the Strength the
       picks preview at (4.1) and the ◐ that shows the original while held (4.2); the second is today's Clear and Add, with
       Add to all beside them when there is more than one clip. */
    bar.classList.add('flt-two');
    const l1 = el('div', 'flt-line flt-str-line'), l2 = el('div', 'flt-line');
    const strLab = el('span', 'fx-scrub-label flt-str-label', 'Strength');
    const strVal = el('input', 'fx-scrub-val flt-str-val'); strVal.type = 'text'; strVal.setAttribute('aria-label', 'Strength of the picked filters');
    typeInBox(strVal, 0);
    const pct = () => Math.round(_fltStrength * 100);
    const setStrength = v => {
      _fltStrength = Math.max(0, Math.min(100, Math.round(v))) / 100;
      strVal.value = pct() + '%';
      // the previewed containers carry it in place — no rebuild while the finger moves
      const pv = FM._fxPreview && FM._fxPreview.list;
      if (pv) pv.forEach(atStrength);
      if (FM.requestRender) FM.requestRender();
    };
    const strip = tickStrip({ min: 0, max: 100, step: 1, unit: '%', dflt: 100, read: pct, apply: setStrength, release: () => {} });
    rulerV2Strip(strip, strVal, { label: 'Strength', unit: '' });   // #1290: under the look, prototype v2's hand (its write keeps whole percents)
    strVal.value = pct() + '%';
    _fltBarSync = () => { strVal.value = pct() + '%'; strip._sync(pct()); };   // #1154: a pick can move the bar
    strVal.addEventListener('change', () => { const v = parseFloat(strVal.value); if (!isNaN(v)) { setStrength(v); strip._sync(pct()); } else strVal.value = pct() + '%'; });
    strVal.addEventListener('keydown', e => { if (e.key === 'Enter') strVal.blur(); });
    l1.appendChild(strLab); l1.appendChild(strip); l1.appendChild(strVal);
    l1.appendChild(compareButton(layer));
    l2.appendChild(clear); l2.appendChild(go); l2.appendChild(all);
    bar.appendChild(l1); bar.appendChild(l2);
    s.appendChild(bar);
    if (shapeIA2rOn()) fltMfl2(s, top, browse, favs.length > 0, { strength: atStrength, restart: restartFilterPreview, layer: shownOn });   // #1255 MFL2: under the look, the Full editor's tab as its boards draw it (with this build's own Strength and preview, which the hover needs)
    if (_fltQuery) paintSearch();   // a rebuild (a star tap) while he was searching keeps the results
    setTimeout(paintFilterPicks, 0);   // after the section is in the DOM
    return s;
  }

  /* #1299: the tab for the effects browser (js/fx-browser.js setSide): the section above drawn for a HOST, how many looks are picked in
     it, and what leaving it lets go of (the picks, their preview, the Strength and the search, as the card's own tab does) */
  FM.fxFilters = { section: filtersSection, picks: () => _fltPicks.length, clear: () => { fltHoverEnd(); clearFilterPreview(true); } };   // a look still under a resting mouse stops being previewed at once, not at its next check

  /* #1255 MFL2, THE FILTERS TAB IN THE NEW LOOK (1255-PICKS.md row 165: "Section chips and one grid; Strength is a visible drag
     ruler"; his pick by his own rule for the rows he did not name; boards menus2/MFL2-dark-phone and MFL-REC-{light-phone,
     dark-desk,light-desk}). Only in the Full editor with the look on (shapeIA2rOn): today's tab is built first, every control and
     every path of it as it was (the picks and their numbers, the preview on his canvas, Strength, the hold to compare, Add to
     all, the stars, the search, a held tile's delete), and this reshapes what it drew. tools/look/layout/search-filters.css
     paints it:
       - the search field and Empty filter share the first row, Empty filter with the drawn plus where the typed one was;
       - under them the sections as chips (Favourites first with its star, then his own filters, then the library's), each with
         its count. A chip jumps to its section, and the chip of the section in view is the chosen one (the paper chip in Dark
         and the ink chip in Light, rule 41). The chips ride the row that stays at the top with the field, and go while the
         search shows its matches (they are one of the rows the search stands in for);
       - every section one grid, three across: no sideways rows, so no dots and no arrows. Its title carries its count.
     With the look off, or in the Simple editor, none of this runs and the tab is today's. */
  const MFL2_PLUS = '<svg class="flt-plus" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const MFL2_STAR = '<svg class="flt-chip-star" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.2l2.35 4.77 5.26.77-3.8 3.71.9 5.24L12 16.2l-4.71 2.48.9-5.24-3.8-3.7 5.26-.78z"/></svg>';
  function fltMfl2(s, top, browse, hasFavs, live) {
    s.classList.add('flt-mfl2');
    if (_fltHover) fltHoverEnd();   // a rebuild under the pointer: nothing stays previewed by a tile that is gone
    const nm = top.querySelector('.flt-empty > .flt-name');
    if (nm) { nm.textContent = 'Empty filter'; nm.insertAdjacentHTML('afterbegin', MFL2_PLUS); }   // a fixed drawing, never his data
    /* "hover previews a look" (MFL-REC desk): with a mouse, the look under the pointer on his canvas, alone, at the bar's Strength,
       with the board's Previewing tag on the stage; leaving the tile puts back what the picks preview */
    s.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse') return;
      const t = e.target && e.target.closest ? e.target.closest('.flt-tile[data-fltid]') : null;
      if (!t || !s.contains(t) || (_fltHover && _fltHover.id === t.dataset.fltid)) return;
      const tn = t.querySelector('.flt-name');
      fltHoverStart(s, t.dataset.fltid, tn ? tn.textContent : '', live);   // LIVE: this tab's Strength and its picks' preview (filtersSection's own)
    });
    s.addEventListener('pointerout', e => {
      if (e.pointerType !== 'mouse' || !_fltHover) return;
      const t = e.target && e.target.closest ? e.target.closest('.flt-tile[data-fltid]') : null;
      const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.flt-tile[data-fltid]') : null;
      if (t && to !== t) fltHoverEnd();
    });
    /* a click on a tile picks it: the hover's lone preview and its tag give way to what the picks preview (the logger's review, 7 Dec) */
    s.addEventListener('click', e => { if (_fltHover && e.target.closest && e.target.closest('.flt-tile')) fltHoverEnd(); });
    const chips = el('div', 'flt-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Sections');
    const secs = [];
    [].slice.call(s.children).forEach(lab => {
      const rail = lab.nextElementSibling;
      if (!lab.classList.contains('insp-sub-label') || !rail || !rail.classList.contains('flt-rail')) return;
      const n = rail.querySelectorAll('.flt-tile').length;
      lab.dataset.n = String(n);   // the title's count (drawn by the stylesheet, so the title's own words are unchanged)
      const b = el('button', 'flt-chip');
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      if (hasFavs && !secs.length) { b.classList.add('fav'); b.insertAdjacentHTML('afterbegin', MFL2_STAR); }
      b.appendChild(document.createTextNode(lab.textContent));
      b.appendChild(el('span', 'flt-chip-n', String(n)));
      b.addEventListener('click', () => fltJump(lab, top));
      chips.appendChild(b);
      secs.push({ lab: lab, chip: b });
    });
    if (!secs.length) return;
    top.appendChild(chips);
    browse.push(chips);
    /* the chip of the section in view: the last whose title has reached the foot of the row that stays at the top. A section he
       jumped to that the list cannot bring up that far (the last ones) stays the chosen one while its title shows, until he
       scrolls by hand. */
    let sc = null;
    const spy = () => {
      if (!s.isConnected) return;
      const line = top.getBoundingClientRect().bottom + 8;
      let cur = secs[0];
      secs.forEach(x => { if (x.lab.getClientRects().length && x.lab.getBoundingClientRect().top <= line) cur = x; });
      const w = top._fltWant ? secs.filter(x => x.lab === top._fltWant)[0] : null;
      if (w && sc) { const r = w.lab.getBoundingClientRect(); if (r.top >= line - 12 && r.top < sc.getBoundingClientRect().bottom) cur = w; }
      secs.forEach(x => { const on = x === cur; x.chip.classList.toggle('on', on); x.chip.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      // …kept in view in a row of chips that scrolls sideways (a phone)
      const cr = cur.chip.getBoundingClientRect(), rr = chips.getBoundingClientRect();
      if (chips.scrollWidth > chips.clientWidth + 1 && rr.width > 0) {
        if (cr.left < rr.left) chips.scrollLeft -= rr.left - cr.left;
        else if (cr.right > rr.right) chips.scrollLeft += cr.right - rr.right;
      }
    };
    s._fltSpy = top._fltSpy = spy;   // the chosen chip read again now (a jump, and the suite), without waiting for a scroll
    setTimeout(() => {
      if (!s.isConnected) return;
      sc = fltScroller(s);
      if (sc && !_fltWired.has(sc)) {
        _fltWired.add(sc);
        sc.addEventListener('scroll', fltSpyIn, { passive: true });
        sc.addEventListener('wheel', fltDropIn, { passive: true });
        sc.addEventListener('touchstart', fltDropIn, { passive: true });
      }
      spy();
    }, 0);
  }
  /* The scroll box's own listeners, added once per box (the sheet on a phone, the card on a computer) and holding no tab: each finds
     the tab in the box as it is now. When every tab added its own, the box kept each one it had ever scrolled, with all its pictures
     (a run under the look on 9 Dec: test 690 found 468 of 545 thumbnails alive after six looks). */
  const _fltWired = new WeakSet();
  function fltSpyIn() { const t = this.querySelector('.flt-mfl2 .flt-top'); if (t && t._fltSpy) t._fltSpy(); }
  function fltDropIn() { const t = this.querySelector('.flt-mfl2 .flt-top'); if (t) t._fltWant = null; }
  /* the look a mouse is over, previewed alone (MFL2 on a computer). Only the preview moves (FM._fxPreview, the picks' own path, read
     by the compositor and never written to the project), so nothing is added and nothing is kept; the tag says what the canvas
     shows, as the hold to compare's does. Ended by leaving the tile, by a rebuild of the tab, or by the tab going away. */
  /* LIVE is the tab's own { strength, restart, layer } (atStrength, restartFilterPreview and shownOn live inside filtersSection, which hands
     them to fltMfl2): held only while the hover runs, so no closed tab is kept by it */
  let _fltHover = null;   // { id, tag, iv, live } while a look is previewed by the pointer
  function fltHoverEnd() {
    const h = _fltHover;
    _fltHover = null;
    if (!h) return;
    clearInterval(h.iv);
    if (h.tag) h.tag.remove();
    if (h.live) h.live.restart();   // what the picks preview, or nothing
  }
  function fltHoverStart(sec, id, name, live) {
    const layer = live ? live.layer() : null;
    if (!layer || !FM.filters || !FM.filters.makeInstance || !FM.fxRegistry.fitToLayer) return;
    const box = FM.filters.makeInstance(id, layer.start || 0), fitted = box ? FM.fxRegistry.fitToLayer(box, layer) : null;
    if (!fitted) return;   // a look that suits nothing here previews as nothing, as Add refuses it
    if (_fltHover) { clearInterval(_fltHover.iv); if (_fltHover.tag) _fltHover.tag.remove(); }
    _fltHover = { id: id, tag: null, live: live, iv: setInterval(() => { if (!sec.isConnected) fltHoverEnd(); }, 300) };
    FM._fxPreview = { id: layer.id, list: [live.strength(fitted)] };
    if (FM.requestRender) FM.requestRender();
    const st = document.getElementById('stage') || document.getElementById('preview');
    if (!st) return;
    const r = st.getBoundingClientRect(), tag = el('div', 'flt-pvw');
    tag.appendChild(el('span', 'flt-pvw-dot'));
    tag.appendChild(document.createTextNode('Previewing '));
    tag.appendChild(el('b', null, name));   // the look's name as text, never markup
    tag.style.left = Math.round(r.left + r.width / 2) + 'px';
    tag.style.top = Math.round(r.bottom - 8) + 'px';
    document.body.appendChild(tag);
    _fltHover.tag = tag;
  }
  FM._fltHover = function () { return _fltHover ? _fltHover.id : null; };   // suite seam
  // the box the tab scrolls in: the sheet on a phone, the card on a computer
  function fltScroller(n) {
    for (let p = n.parentElement; p; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if (oy === 'auto' || oy === 'scroll') return p;
    }
    return document.scrollingElement || null;
  }
  /* A chip's jump: its section's title to just under the row that stays at the top (where that row comes to rest), in one smooth
     move, or at once under reduced motion */
  function fltJump(lab, top) {
    const sc = fltScroller(lab);
    if (!sc) return;
    const st = parseFloat(getComputedStyle(top).top);
    const pin = sc.getBoundingClientRect().top + (isFinite(st) ? st : 0) + top.offsetHeight;
    const y = Math.max(0, sc.scrollTop + lab.getBoundingClientRect().top - pin - 6);
    const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    top._fltWant = lab;
    if (sc.scrollTo) sc.scrollTo({ top: y, behavior: still ? 'auto' : 'smooth' }); else sc.scrollTop = y;
    if (top._fltSpy) top._fltSpy();
  }
  FM._fltJump = fltJump;   // suite seam

  /* THE ◐ — HOLD TO SEE THE ORIGINAL (#482 batch 4.2). Down shows the layer with every filter gone (FM.fxCompareFor in the
     compositor — a view-only override, never in an export or history); up brings them back. On the Filters bar and on an
     open filter row, the two places he is judging a look. Space or Enter held does the same from a keyboard. A tag on the
     canvas says what he is looking at, so a held button is never mistaken for the look having vanished. */
  function compareButton(layer) {
    const b = el('button', 'flt-cmp');
    b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.8a8.2 8.2 0 0 0 0 16.4z" fill="currentColor"/></svg>';
    b.title = 'Hold to see it without filters';
    b.setAttribute('aria-label', 'Hold to see it without filters');
    let tag = null;
    const on = () => {
      if (b.classList.contains('held')) return;
      b.classList.add('held');
      FM._fxCompare = { id: layer.id };
      // …and the finger lifting ANYWHERE ends it: a rebuild under a held finger takes the capture with the old button
      window.addEventListener('pointerup', off, { once: true, capture: true });
      window.addEventListener('pointercancel', off, { once: true, capture: true });
      const cv = document.getElementById('preview');
      if (cv) {
        const r = cv.getBoundingClientRect();
        tag = el('div', 'flt-cmp-tag', 'Original, no filters');
        tag.style.left = Math.round(r.left + 8) + 'px'; tag.style.top = Math.round(r.top + 8) + 'px';
        document.body.appendChild(tag);
      }
      if (FM.requestRender) FM.requestRender();
    };
    const off = () => {
      window.removeEventListener('pointerup', off, true); window.removeEventListener('pointercancel', off, true);
      if (!b.classList.contains('held')) return;
      b.classList.remove('held');
      if (FM._fxCompare && FM._fxCompare.id === layer.id) FM._fxCompare = null;
      if (tag) { tag.remove(); tag = null; }
      if (FM.requestRender) FM.requestRender();
    };
    b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) {} on(); });
    ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach(n => b.addEventListener(n, off));
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); on(); } });
    b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); off(); } });
    b.addEventListener('click', e => e.preventDefault());
    b.addEventListener('contextmenu', e => e.preventDefault());   // a long press on a phone must not open the browser's menu
    // the panel can be rebuilt under a held finger; nothing may be left showing the original
    b._release = off;
    return b;
  }

  function effectsSection(layer) {
    const s = section('Effects');
    const list = el('div', 'fx-list');
    /* QUEUE 560 — rows in render order: every effect-stack entry (a mask MARKER renders as its mask's row), then
       the masks with no marker, which the compositor applies outermost. All on one stack — see mergedStack. */
    _merged.delete(layer);
    const ST = mergedStack(layer), ML = mergedList(layer), canMask = maskableLayer(layer);
    (layer.effects || []).forEach((fx, idx) => {
      if (fx && fx.type === 'penmask') {
        const mk = (Array.isArray(layer.masks) ? layer.masks : []).filter(x => x && x.id === fx.maskId)[0];
        if (mk && canMask) maskRows(layer, [mk], ST, ML.length).forEach(r => list.appendChild(r));
        return;
      }
      list.appendChild(fxRow(layer, fx, idx, ST));
    });
    /* MASKS GO IN THE SAME LIST (queue 560) — see the note above `maskRows`. They used to be appended
       after this whole section, below Copy / Paste / Save, under their own "Masks" heading, which is the
       "own menu" he is pointing at. Only when the layer actually has one: an empty heading explaining
       itself was removed once already and should not come back by another route. */
    if (canMask && Array.isArray(layer.masks) && layer.masks.length) {
      const un = unmarkedMasksOf(layer);
      if (un.length) maskRows(layer, un, ST, ML.length).forEach(r => list.appendChild(r));   // unmarked = outermost, so they sit last
    }
    s.appendChild(list);
    /* THE CUE'S OWN STACK, under the track's (queue 151). Shown only on a caption track while a cue is
     * actually on screen — an "effects for this cue" list with no cue under the playhead would be a
     * control with no subject. Labelled with the cue's own words so there is no doubt which one it
     * belongs to, because the answer changes as the playhead moves. */
    const cue = activeCue(layer);
    if (cue) {
      const cueFx = cueFxList(layer, false) || [];
      const words = String(cue.text || '').trim();
      const head = el('div', 'fx-cue-head', 'This cue' + (words ? ': “' + (words.length > 22 ? words.slice(0, 21) + '…' : words) + '”' : ''));
      s.appendChild(head);
      const clist = el('div', 'fx-list');
      cueFx.forEach((fx, idx) => clist.appendChild(fxRow(layer, fx, idx, CUE_STACK)));
      if (!cueFx.length) clist.appendChild(el('div', 'insp-hint', 'Nothing on this cue yet. Add an effect above, then ⋯ → Apply to this cue only.'));
      s.appendChild(clist);
    }
    const add = el('button', 'fx-add-btn', '+ Add Effect');
    add.addEventListener('click', () => { if (FM.fxBrowser) FM.fxBrowser.open(layer); });
    s.appendChild(add);
    /* #1255 IF2 RECENTS IN REACH (boards inspector2/IF2-dark-phone, IF-REC-light-phone): under the new look, while this layer has
       no effects yet, Add Effect leads and the recent effects sit one tap away under it, four to a row, each its picture and its
       name; a tap adds that one exactly as the browser would (FM.fxBrowser.addTo, the browser's own add path). Only the ones this
       layer can take are offered. With the look off, or once the layer has an effect, nothing here is drawn. */
    if (FM.newLook && FM.newLook.on && FM.newLook.on() && !(layer.effects && layer.effects.length) && FM.fxBrowser && FM.fxBrowser.recents) {
      const ids = FM.fxBrowser.recents().filter(id => FM.fxRegistry.get(id) && (!FM.fxRegistry.supportsLayer || FM.fxRegistry.supportsLayer(id, layer))).slice(0, 4);
      if (ids.length) s.appendChild(fxRecents(ids, id => FM.fxRegistry.get(id).label, id => FM.fxBrowser.thumbFor(id), id => FM.fxBrowser.addTo(layer, id)));
    }
    /* NO "+ Add Filter" here (queue 220). It used to sit under Add Effect and open a picker, and he
       ruled that out: "there should[n't] be an add filter button in the effect tab, you should have to
       go over to filters tab." One door, and the door is the Filters subsection — which now carries the
       empty-filter option too, so building your own was moved rather than taken away. */
    // secondary stack tools — copy / paste / save-as-preset (demoted below the add button)
    const tools = el('div', 'fx-stack-tools');
    /* Both buttons speak to FM.fxClipboard now (v6.32) — see the note on it. They used to use a
       separate in-memory FM.effectClipboard, so "Copy effect" from a row's ⋯ left this Paste greyed
       out, and copying a stack here did nothing for the ⋯ menu's Paste. One clipboard, so every Copy
       feeds every Paste, and it survives a reload because it is in localStorage. */
    const clipN = FM.fxClipboard.count();
    const cp = el('button', 'fx-act', 'Copy'); cp.disabled = !(layer.effects && layer.effects.length);
    cp.addEventListener('click', () => {
      const n = (layer.effects || []).length;
      if (!FM.fxClipboard.copy(layer.effects, layer.start || 0)) { if (FM.toast) FM.toast('Couldn’t copy'); return; }   // queue 690: with the start its keyframes were timed from
      if (FM.toast) FM.toast('Copied ' + n + (n === 1 ? ' effect' : ' effects'));
      FM.inspector.refresh();   // the Paste button's label and disabled state are derived from the clipboard
    });
    // Says WHAT it will paste. "Paste" alone gives you no way to tell whether you are about to land
    // one effect or somebody's whole stack on this layer.
    const pa = el('button', 'fx-act', clipN > 1 ? 'Paste ' + clipN : 'Paste'); pa.disabled = !clipN;
    pa.addEventListener('click', () => {
      const list = FM.fxClipboard.read(layer.start || 0);   // queue 690: its animation re-anchored onto THIS clip
      if (!list.length) return;
      if (!layer.effects) layer.effects = [];
      /* Fit each entry to THIS layer before landing it. A filter built on a text layer can hold text
         effects, and pasted onto a shape not one of them can run — so the child is dropped from inside
         the filter and the filter is kept, rather than the whole look being thrown away for one child
         that does not belong. Says so when it happens: a look that silently arrives different from the
         one you copied is worse than one that tells you what it left behind. */
      const fitted = list.map(e => FM.fxRegistry.fitToLayer(e, layer)).filter(Boolean);
      const dropped = list.length - fitted.length;
      fitted.forEach(e => { delete e._expanded; layer.effects.push(e); });
      afterFx();
      if (FM.toast) {
        FM.toast('Pasted ' + fitted.length + (fitted.length === 1 ? ' effect' : ' effects') +
                 (dropped ? '. ' + dropped + ' didn\u2019t suit this layer' : ''));
      }
    });
    /* "Save EFFECTS ONLY" (queue 406). This one really does store just `layer.effects` — see the call
       below — and sitting in the Effects card under a bare "Save preset…" it was indistinguishable from
       the layer ⋯ menu's saver, which takes the whole look. That is the confusion he reported. */
    /* ⚠️ "Save as preset", not "Save effects only…" — queue 583, his words: *"Make this button say save
       as preset."* He circled this button.
       ⚠️ **The ⋯ menu's "Save this effect as preset…" is DELIBERATELY still different, and must stay so.**
       The entry said to make the two agree, and they now agree on the VOCABULARY — both say "preset" —
       while keeping the words that separate their scope: this button saves the whole STACK, that one
       saves THIS effect. Collapsing them to one string would make two different actions read as the same
       action, in the same panel, which is worse than the mismatch it fixed.
       The ellipsis goes with the rename: it promised a dialog to choose WHAT gets saved, and there is
       only a name prompt.
       ⚠️ **IT IS "Save effects only as preset", NOT the bare "Save as preset" HE ASKED FOR, AND THAT IS A
       DELIBERATE DEPARTURE FROM HIS WORDS.** Two of his own requests collide here. Queue 329 made this
       button and its sibling say WHAT EACH ONE KEEPS — the other is "Save look + animations…" — because
       an earlier pair ("Save this layer as preset" / "Save current effects") both read as "save a preset"
       and nobody could tell which kept the layer's motion. The suite asserts one of the two still says it
       keeps ONLY the effects, and the bare "Save as preset" says neither. **It went red on exactly that,
       which is the guard doing its job.**
       So this keeps his phrase — "as preset" — and keeps the word that carries the distinction. **Told
       him, rather than quietly delivering different words than he asked for**; the bare label is one
       word away if he would rather have it and lose the contrast. */
    const sv = el('button', 'fx-act', 'Save effects only as preset'); sv.disabled = !(layer.effects && layer.effects.length);
    sv.title = 'Save every effect on this layer as one preset, without its animation';
    sv.addEventListener('click', () => { const name = prompt('Preset name:', 'My look'); if (!name || !name.trim()) return; if (FM.fxPresets.save(name.trim(), layer.effects) && FM.toast) FM.toast('Saved preset “' + name.trim() + '”'); });
    tools.appendChild(cp); tools.appendChild(pa); tools.appendChild(sv);
    s.appendChild(tools);
    return s;
  }

  // ===== Audio effects — the same stack UI as visual effects, over layer.audioFx =====
  // Audio changes nothing on the canvas, so the commit re-syncs the live graph instead of re-rendering.
  function afterAudioFx() {
    FM.inspector.refresh();
    if (FM.reconcileAudio) FM.reconcileAudio();
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
  }
  const AFX_STACK = { list: l => l.audioFx, after: afterAudioFx };

  /* PER-CUE EFFECTS (queue 151). Ezra: "you should be able to chose somehow between adding effects to
   * each section or adding effects that effect the whole layer."
   *
   * A cue's stack is an ordinary effects array living on the cue, and the compositor concatenates it
   * onto the track's when that cue is showing (js/compositor.js, drawLayer). Here it is just another
   * stack descriptor — the same shape the audio side and filter children already use — so every row,
   * gesture, menu and index is scoped correctly by construction rather than by remembering.
   *
   * You still ADD effects to the track and then move them down. That is deliberate: the alternative is
   * teaching the effect browser and three other add paths which stack they are aiming at, and an add
   * path that guesses wrong does not throw, it silently puts your effect somewhere you did not look.
   * Moving is one explicit action on a row that already exists. */
  const CUE_STACK = { list: l => cueFxList(l, false), after: afterFx };
  function activeCue(layer) {
    if (!layer || !Array.isArray(layer.captions) || !layer.captions.length) return null;
    try { return (FM.captions && FM.captions.cueAt(layer, FM.time)) || null; } catch (e) { return null; }
  }
  // `create` is the difference between reading the list and intending to put something in it — an
  // empty array minted on every render would write `effects: []` onto every cue you merely scrolled past.
  function cueFxList(layer, create) {
    const cue = activeCue(layer);
    if (!cue) return null;
    if (!Array.isArray(cue.effects)) { if (!create) return null; cue.effects = []; }
    return cue.effects;
  }
  FM._cueFxList = cueFxList;   // exposed for the suite

  // audio-fx.js param descriptors carry `def` and no `type`; fxScrubber reads `default` and dispatches
  // on `type`. Bridge them rather than teaching either side about the other.
  function afxParam(p) {
    /* A CHOICE OR AN ON/OFF (#482 polish 7.1): `options` is a segmented control and `toggle` a tick box, the visual rows'
       own (fxSegment / fxToggle) — this bridge made every audio param a range, so there was no way to offer one. `legacy`
       rides every kind, so an absent key shows what the kernel plays (audio-fx.js valueAt). */
    // deadAtText / liveWhenText (#482 polish 8.7): the Tempo gate reads "Off", not "0".
    if (p.options) return { type: 'segment', key: p.key, label: p.label, options: p.options, default: p.def, legacy: p.legacy, keyframable: false,
      overriddenBy: p.overriddenBy || '', liveWhen: p.liveWhen, deadAt: p.deadAt, deadAtText: p.deadAtText, liveWhenText: p.liveWhenText, note: p.note || '', sets: p.sets };   // sets: #482 7.4
    if (p.toggle) return { type: 'toggle', key: p.key, label: p.label, default: p.def, legacy: p.legacy, keyframable: false, note: p.note || '' };
    // overriddenBy/deadAt ride along since the #482 3.6 review: this bridge used to drop them, so no audio row could say
    // "Not used when Bass is 0" however the effect declared it.
    // alsoGate (#482 polish 8.5): Vocal Remove's Keep bass below is dead in Centre only AND while Keep Bass is 0.
    return { type: 'range', key: p.key, label: p.label, min: p.min, max: p.max, step: p.step, default: p.def, legacy: p.legacy, unit: p.unit, keyframable: p.keyframable,
      overriddenBy: p.overriddenBy || '', deadAt: p.deadAt, deadAtText: p.deadAtText, liveWhen: p.liveWhen, liveWhenText: p.liveWhenText, liveAbove: p.liveAbove, alsoGate: p.alsoGate,
      offUntil: p.offUntil,   // batch 8 review: 0 = Off, nothing rests below this (Tempo, Keep bass centred)
      percent: p.percent };   // #1346: an amount, shown in percent (FM.fxUnitOf)
  }
  /* A per-PARAM warning, shown only once the param is actually animated. Reverb's Size and Decay are the
     only two that carry one, and it is the warning Ezra asked for by name — *"if audio key frames break
     the project and lag too much just put a warning next to it before use"*. Deliberately conditional:
     the same note sitting under a slider nobody has keyframed is wallpaper, and wallpaper is what people
     stop reading before the one time it mattered. */
  function afxWarnFor(reg, fx, p) {
    const w = reg && reg.warn && reg.warn[p.key];
    if (!w) return null;
    return FM.isAnimated(fx.params ? fx.params[p.key] : undefined) ? w : null;
  }

  // undefined numberOfChannels = not decoded yet = UNKNOWN. Only a decoded 1-channel buffer warns.
  function layerIsMono(layer) {
    const m = FM.media.get(layer.id), b = m && m.audioBuffer;
    return !!(b && b.numberOfChannels < 2);
  }
  // Centre-cancel needs a stereo source. The two effects fail DIFFERENTLY on mono, so they get their own
  // warnings: Stereo Width lands on a genuine no-op, but Vocal Remove has nothing to cancel and leaves
  // only its low-passed bass-keep path — i.e. it guts the clip rather than ignoring it.
  const AFX_MONO_HINT = {
    width: 'This clip’s audio is mono: there’s no stereo image to widen, so this effect does nothing.',
    vocalremove: 'This clip’s audio is mono: there’s no centred vocal to cancel, so this leaves only the deep bass and the clip comes back muffled. Needs a stereo track.',
  };

  function audioFxMoreMenu(layer, fx, idx, btn) {
    if (!FM.contextMenu) return;
    const r = btn.getBoundingClientRect();
    const areg = FM.audioFxRegistry.get(fx.type);
    const items = [
      { label: 'Reset', action: () => { const inst = FM.audioFxRegistry.makeInstance(fx.type); if (inst) { fx.params = inst.params; afterAudioFx(); } } },
      // Duplicate carries the CURRENT settings + keyframes, as the visual stack's does (queue 727, hunt HIGH #10): a
      // fresh default instance is a Reset wearing Duplicate's label — a tuned reverb came back stock, keyframes gone.
      // bughunt6 #13: refused past 16 audio effects, in the Voice path's words (FM.audioFxRoom, js/audio-fx-browser.js)
      { label: 'Duplicate', action: () => { if (FM.audioFxRoom && !FM.audioFxRoom(layer, 1)) return; const copy = JSON.parse(JSON.stringify(fx, FM.jsonReplacer)); layer.audioFx.splice(idx + 1, 0, copy); afterAudioFx(); } },
    ];
    // Same favourite affordance as the visual effects' ⋯ menu — audio effects live in their own
    // browser with its own ★ and its own fav list, so this toggles that one. (#62)
    if (FM.audioFxBrowser && FM.audioFxBrowser.toggleFav) {
      const faved = FM.audioFxBrowser.isFav(fx.type);
      const nm = (areg && areg.label) || fx.type;
      items.push({ label: faved ? 'Remove from favourites' : 'Favourite', action: () => {
        const on = FM.audioFxBrowser.toggleFav(fx.type);
        if (FM.toast) FM.toast(on ? '★ ' + nm + ' added to favourites' : nm + ' removed from favourites', 1600);
      } });
    }
    FM.contextMenu.show(Math.max(8, r.right - 170), r.bottom + 4, items.concat([
      { sep: true },
      { label: 'Delete', danger: true, action: () => { layer.audioFx.splice(idx, 1); afterAudioFx(); } },
    ]), { from: r, opener: btn });   // #1255 D1
  }

  /* ═══ THE COMPRESSOR'S "TURNING DOWN" BAR (#482 polish 3.7) ═══════════════════════════════════════════════
   * A compressor is the one effect you cannot hear working by dragging a slider — it only acts on the loud
   * parts, so Threshold and Ratio feel like nothing until you see how much it is actually taking off. This row
   * shows that: while the clip plays or is heard (Hear), a bar grows with how far the Compressor is turning
   * the sound down at this moment, with the number beside it. Read from the live chain's own node
   * (FM.audioFxLive.reductionOf → DynamicsCompressorNode.reduction), so it is the sound you are hearing, not a
   * model of it. Idle (nothing playing) it stays in place, empty and dimmed: a row that appeared and vanished
   * would shove every slider under it up and down under the finger while he drags them.
   * One loop per row, and it ends with the row: the next frame after a refresh or a close finds it detached.
   * Every animation frame while something plays; four times a second otherwise (it only has to notice a start). */
  const AFX_GR_RANGE = 24;   // dB across the full bar
  function reductionMeter(layer, fx) {
    const row = el('div', 'afx-gr-row idle');
    row.title = 'How much the Compressor is turning the sound down right now. It moves while the clip plays or while you Hear it.';
    const label = el('span', 'fx-scrub-label afx-gr-label', 'Turning down');
    const track = el('div', 'afx-gr-track');
    const fill = el('div', 'afx-gr-fill');
    track.appendChild(fill);
    track.setAttribute('role', 'meter');
    track.setAttribute('aria-label', 'Compressor turning the sound down, in dB');
    track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', String(AFX_GR_RANGE));
    const val = el('span', 'afx-gr-val', 'Off');
    row.appendChild(el('span', 'fx-kf-spacer')); row.appendChild(el('span', 'afx-gr-pad'));   // lines the name up with the slider names below
    row.appendChild(label); row.appendChild(track); row.appendChild(val);
    let shown = undefined, seen = false, waits = 0;
    const tick = () => {
      // Built but not yet in the panel: wait a moment for it. Detached after that — or never attached — the loop ends.
      if (!row.isConnected) { if (seen || ++waits > 8) return; }
      else seen = true;
      const live = FM.audioFxLive && ((FM.audioFxLive.auditioning && FM.audioFxLive.auditioning(layer)) || FM.playing);
      const db = (live && FM.audioFxLive.reductionOf) ? FM.audioFxLive.reductionOf(layer, fx) : null;
      const on = typeof db === 'number';
      const down = on ? Math.round(-db * 10) / 10 : null;   // 0.1 dB steps: finer than that only flickers
      if (down !== shown) {
        shown = down;
        row.classList.toggle('idle', !on);
        row.dataset.db = on ? String(-down) : '';
        fill.style.width = on ? (Math.min(1, down / AFX_GR_RANGE) * 100).toFixed(1) + '%' : '0%';
        val.textContent = on ? (down > 0 ? '-' + down.toFixed(1) : '0.0') + 'dB' : 'Off';   // '-' as the slider boxes write it (-30.0dB)
        track.setAttribute('aria-valuenow', on ? String(down) : '0');
      }
      if (on) requestAnimationFrame(tick); else setTimeout(tick, 250);
    };
    requestAnimationFrame(tick);
    return row;
  }

  function audioFxRow(layer, fx, idx) {
    const reg = (FM.audioFxRegistry && FM.audioFxRegistry.get(fx.type)) || { label: fx.type, params: [] };
    const expanded = !!fx._expanded, off = fx.enabled === false;
    const row = el('div', 'fx-row' + (off ? ' fx-off' : '') + (expanded ? ' fx-open' : ''));
    fxTapHint();
    const head = el('div', 'fx-head');
    const disc = el('button', 'fx-disc'); disc.innerHTML = FX_CHEVRON;
    disc.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    disc.title = expanded ? 'Close this effect' : 'Open this effect\u2019s controls';
    const name = el('span', 'fx-name', reg.label);
    const toggle = () => {
      if (_justReordered()) return;                       // a drag just dropped here — not a tap
      if (row._g && row._g.moved) { row._g.moved = false; return; }
      (layer.audioFx || []).forEach(e => { if (e !== fx) e._expanded = false; });   // accordion: exactly one editor open
      fx._expanded = !expanded;
      kfNavSync();   // queue 690: a different audio effect's params are the live keyframes now — re-arm the timeline, as the visual rows do
      // Collapsing the row you were auditioning must stop the sound: the control that would stop it is
      // the thing being hidden, and audio playing from a panel you have closed is the worst kind of
      // stuck state — there is nothing on screen to connect it to. (queue 653)
      if (expanded && FM.audioFxLive && FM.audioFxLive.stopAudition) FM.audioFxLive.stopAudition();
      FM.inspector.refresh();
    };
    head.addEventListener('click', (e) => { if (e.target.closest('.fx-icon-btn')) return; toggle(); });
    if ((layer.audioFx || []).length > 1) head.appendChild(emIco(el('span', 'fx-grip', '⠿'), 'grip'));   // queue 754: the OPEN row keeps its grip too — v5.52 gave the visual rows exactly that; #1255 EM2: drawn in Full under the look
    head.appendChild(disc); head.appendChild(name); head.appendChild(el('span', 'fx-spacer'));
    const m6r3 = expanded && m6r3On();   // #1326 a: the Full editor's open effect on a computer (see m6r3Watch)
    let hearRow = null;
    if (expanded) {
      /* ═══ HEAR IT (queue 653) ══════════════════════════════════════════════════════════════════
       * Ezra: "Note that we need a way to hear audio effects while messing with them".
       * On the EXPANDED row only, because that is the row whose sliders you are dragging — a play
       * button on a collapsed row would audition an effect you cannot currently change.
       * It does NOT auto-start when the row opens: his own rule in the entry. A panel that starts
       * making noise because you tapped it is a different feature from one that offers to. */
      const hear = el('button', 'fx-icon-btn fx-hear');
      const live = FM.audioFxLive && FM.audioFxLive.auditioning && FM.audioFxLive.auditioning(layer);
      hear.classList.toggle('on', !!live);
      hear.title = live ? 'Stop' : 'Hear this effect';
      hear.setAttribute('aria-label', hear.title);
      hear.innerHTML = live ? svgIcon('M7 6h3v12H7zM14 6h3v12h-3z') : svgIcon('M8 5.5v13l11-6.5z');
      hear.addEventListener('click', () => {
        if (!FM.audioFxLive) return;
        if (FM.audioFxLive.auditioning(layer)) { FM.audioFxLive.stopAudition(); FM.inspector.refresh(); return; }
        /* The refusals come back as a WORD, not as false, so the button can say why instead of doing
           nothing — "it does nothing" is the report this app gets most often, and each of these is a
           case where auditioning would be a lie about what the project sounds like. */
        /* `control` names this button, so the audition stops itself the moment no lit Hear button is on
           screen — backing out with ‹ Effects, deselecting the clip, anything (queue 690). The refresh
           below renders it lit before the audition's first frame looks for it. */
        const r = FM.audioFxLive.audition(layer, { control: '#inspector-panel .fx-hear.on' });
        const why = { reversed: 'A reversed clip\u2019s sound is rebuilt on playback, so it cannot be auditioned here',
                      silent: 'This layer is hidden or muted. There is nothing to hear',
                      solo: 'Another layer is soloed, so this one is silent' }[r];
        if (why) { if (FM.toast) FM.toast(why, 3600); return; }
        if (r !== true) { if (FM.toast) FM.toast('Could not start playback for this clip', 3000); return; }
        FM.inspector.refresh();
      });
      /* #1326 a (option C): on a computer the same button, the same click, is the card's first row, a pill with its word (Hear, Stop
         while it plays); the head's middle keeps the room it took. Everywhere else it stays in the head, its mark alone. */
      if (m6r3) { hear.appendChild(el('span', 'fx-hear-w', live ? 'Stop' : 'Hear')); hearRow = el('div', 'fx-hear-row'); hearRow.appendChild(hear); }
      else head.appendChild(hear);
      const more = emIco(el('button', 'fx-icon-btn', '⋯'), 'more'); more.title = 'More';   // #1255 EM2: drawn in Full under the look
      more.addEventListener('click', (ev) => audioFxMoreMenu(layer, fx, idx, ev.currentTarget));
      const del = el('button', 'fx-icon-btn fx-del'); del.title = 'Delete effect'; del.innerHTML = svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13');
      del.addEventListener('click', () => { layer.audioFx.splice(idx, 1); afterAudioFx(); });
      head.appendChild(more); head.appendChild(del);
      /* #1255 M6r: the open effect's Hide beside More, as the visual rows (only under the look) */
      if (frameLook()) { const eye = eyeButton(off, 'Effect'); eye.classList.add('fx-m6r-eye'); eye.addEventListener('click', () => { fx.enabled = !(fx.enabled !== false); afterAudioFx(); }); head.insertBefore(eye, more); }
      if (shapeIA2rOn()) row.classList.add('fx-m6r-full');   // #1255 M6r, an audio effect: the Full editor's open effect, as the visual rows
      if (m6r3) m6r3Watch(row);   // #1326 a, as the visual rows
    } else {
      const eye = eyeButton(off, 'Effect');   // queue 754: the same struck-through glyph the visual rows wear when off
      eye.addEventListener('click', () => { fx.enabled = !(fx.enabled !== false); afterAudioFx(); });
      head.appendChild(eye);
    }
    const delBg = el('div', 'fx-del-bg');
    delBg.innerHTML = '<span class="fx-del-ico">' + svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6') + '</span>';
    const wrap = el('div', 'fx-swipe-wrap');
    wrap.appendChild(head);
    if (expanded) {
      const body = el('div', 'fx-ed-body');
      if (hearRow) body.appendChild(hearRow);   // #1326 a: Hear first, over the meter and the settings
      // …not in Vocal Remove's Centre only (#482 polish 8.5), which hands a mono clip back whole.
      if (AFX_MONO_HINT[fx.type] && layerIsMono(layer) && !(fx.type === 'vocalremove' && fx.params && fx.params.mode === 1)) body.appendChild(el('div', 'insp-hint', AFX_MONO_HINT[fx.type]));
      if (reg.meter === 'reduction') body.appendChild(reductionMeter(layer, fx));
      // A control another control switches off says so, as the visual rows do (#482 3.6 review). markOverridden reads
      // the controller's label and default, so it gets the bridged descriptors, not the audio registry's own.
      const areg = { params: reg.params.map(afxParam) }, rows = {}, readouts = {};
      reg.params.forEach(p => {
        const ap = afxParam(p);
        let row;
        // A choice and an on/off commit through afterAudioFx (#482 polish 7.1), which re-syncs the live chain: either can be a
        // `rebuild` control, and the preview only rebuilds when it is asked to.
        if (ap.type === 'segment') row = fxSegment(fx, ap, afterAudioFx);
        else if (ap.type === 'toggle') row = fxToggle(fx, ap, afterAudioFx);
        else {
          row = fxScrubber(fx, ap, layer, idx);
          fxRulerV2(row, fx, ap, layer);   // #1255 M6r: under the look, prototype v2's hand on today's ruler (nothing with the look off)
          // A `rebuild` SLIDER (a voice count, a stereo phase) asks the same as each value lands: sync() rebuilds only if the
          // value really moved the signature, so dragging within one whole voice rebuilds nothing.
          if (p.rebuild) row.addEventListener('fx-range-set', () => { if (FM.reconcileAudio) FM.reconcileAudio(); });
          // …and a keyframable one (Chorus Spread, #482 7.8) when its diamond adds or removes a keyframe: being animated at all
          // can be what decides the graph. This runs after the diamond's own handler, which has already stored the change.
          const kfb = p.rebuild && row.querySelector('.fx-kf');
          if (kfb) kfb.addEventListener('click', () => { if (FM.reconcileAudio) FM.reconcileAudio(); });
        }
        rows[p.key] = row;
        if (ap.type !== 'toggle') markOverridden(row, fx, ap, areg);
        body.appendChild(row);
        if (ap.type === 'segment' && ap.note) body.appendChild(el('div', 'fx-tog-note fx-range-note', ap.note));
        /* WHAT IT WORKS OUT TO (#482 polish 8.7): a control whose value is a musical note shows the time or rate it gives at
           the tempo set ("= 250 ms"), under its row; empty, and hidden, while Tempo is off. Re-read as Tempo moves (below). */
        if (p.readout) {
          const rd = el('div', 'fx-tog-note fx-range-note afx-readout');
          const upd = () => { const t = p.readout(fx); rd.textContent = t; rd.style.display = t ? '' : 'none'; };
          upd(); body.appendChild(rd); readouts[p.key] = upd;
          // …and one that changes by itself (#966 B43: Loudness Match's measurement lands later) is re-read when the effect says
          // so; once the row has gone the answer is false, and the effect stops asking.
          if (p.readoutWatch) p.readoutWatch(fx, () => { if (!rd.isConnected) return false; upd(); return true; });
        }
        const w = afxWarnFor(reg, fx, p);
        if (w) body.appendChild(el('div', 'insp-hint afx-kf-warn', w));
      });
      reg.params.forEach(p => (p.readoutBy || []).forEach(k => { if (rows[k] && readouts[p.key]) rows[k].addEventListener('fx-range-set', readouts[p.key]); }));
      // Both gates re-read when either controller moves (#482 polish 8.5's alsoGate, as the visual rows wire it).
      reg.params.forEach(p => {
        [p.overriddenBy, p.alsoGate && p.alsoGate.by].forEach(k => {
          const lead = k && rows[k];
          if (lead) lead.addEventListener('fx-range-set', () => regate(rows[p.key], fx, afxParam(p), areg));
        });
      });
      if (!reg.params.length) body.appendChild(el('div', 'insp-hint', 'No adjustable parameters.'));
      // One plain line about how the effect behaves, under its sliders (#482 3.5: Pitch Shift's late copy, hunt C20).
      if (reg.hint) body.appendChild(el('div', 'insp-hint afx-hint', reg.hint));
      m6rColumn(row, body);   // #1326 b: one width for every value box of this open effect, as the visual rows (under the look only)
      wrap.appendChild(body);
    }
    row.appendChild(delBg);
    row.appendChild(wrap);
    row._wrap = wrap; row._delBg = delBg;
    attachFxGestures(row, head, layer, fx, idx, AFX_STACK);
    return row;
  }

  function audioFxSection(layer) {
    const s = section('Audio Effects');
    const list = el('div', 'fx-list');
    (layer.audioFx || []).forEach((fx, idx) => list.appendChild(audioFxRow(layer, fx, idx)));
    s.appendChild(list);
    /* NO EMPTY-STATE LINE HERE (queue 527). Ezra circled *"No audio effects yet — add one to shape this
       clip's sound."* and said: "Get rid of this text".
       It sat directly above a button reading **+ Add Audio Effect**, so the two lines carried one fact
       between them and the sentence was the redundant half.
       CHECKED BEFORE REMOVING, because the entry asked whether its siblings say the same thing and
       warned against assuming: the VISUAL effects section has no such line at all (see the + Add Effect
       button above — list, then button, nothing between), and the Behaviors section carries a note
       saying its own two explanation lines were removed for this same reason at queue 346/378. So audio
       was the odd one out, and removing it makes the three agree rather than making it the exception.
       The two hints that REMAIN elsewhere are deliberately left: "This filter is empty" and "Nothing on
       this cue yet" both say WHERE the effect will land — into this filter, onto this one cue — which is
       something their buttons do not, so they are carrying information rather than repeating it. */
    const add = el('button', 'fx-add-btn', '+ Add Audio Effect');
    /* S71i: the effects browser can stand beside this card now (M6r desk's three columns). It is the other tab of the same panel, so it leaves
       first, as its own Audio tab has it do: both up at once left its panel 540 px wide and the three columns shut out until it closed. */
    add.addEventListener('click', () => { leaveFxBrowser(); if (FM.audioFxBrowser) FM.audioFxBrowser.open(layer); });
    s.appendChild(add);
    /* #1255 IU2 RECENTS IN REACH (boards inspector2/IU2-dark-phone, IU-REC-light-phone): the audio side of IF2, from the audio
       browser's own recents (js/audio-fx-browser.js keeps its own list). Under the new look, while this clip has no audio
       effect yet. The board's hold-to-hear on a tile is not built. */
    if (FM.newLook && FM.newLook.on && FM.newLook.on() && !(layer.audioFx && layer.audioFx.length) && FM.audioFxBrowser && FM.audioFxBrowser.recents) {
      const ids = FM.audioFxBrowser.recents().filter(id => FM.audioFxRegistry.get(id) && FM.audioFxRegistry.supportsLayer(id, layer)).slice(0, 4);
      if (ids.length) s.appendChild(fxRecents(ids, id => FM.audioFxRegistry.get(id).label, id => FM.audioFxBrowser.thumbFor(id), id => FM.audioFxBrowser.addTo(layer, id)));
    }
    const tools = el('div', 'fx-stack-tools');
    const cp = el('button', 'fx-act', 'Copy'); cp.disabled = !(layer.audioFx && layer.audioFx.length);
    cp.addEventListener('click', () => { FM.audioFxClipboard = JSON.parse(JSON.stringify(layer.audioFx || [], FM.jsonReplacer)); if (FM.toast) FM.toast('Copied ' + FM.audioFxClipboard.length + ' audio effect(s)'); FM.inspector.refresh(); });
    const pa = el('button', 'fx-act', 'Paste'); pa.disabled = !(FM.audioFxClipboard && FM.audioFxClipboard.length);
    pa.addEventListener('click', () => {
      if (!FM.audioFxClipboard || !FM.audioFxClipboard.length) return;
      /* bughunt6 #13: refused WHOLE past 16, as a voice is, rather than half kept by the next Undo or reopen */
      if (FM.audioFxRoom && !FM.audioFxRoom(layer, FM.audioFxClipboard.length)) return;
      if (!layer.audioFx) layer.audioFx = [];
      FM.audioFxClipboard.forEach(e => layer.audioFx.push(JSON.parse(JSON.stringify(e))));
      afterAudioFx();
    });
    tools.appendChild(cp); tools.appendChild(pa);
    s.appendChild(tools);
    return s;
  }

  // ===== [the reference app] property-category model =====
  let view = 'home';
  let lastLayerId = null;
  // Which side of the Effects card is showing: the visual stack or the audio one (queue 45). It is a
  // TAB, not a view — the browser, the panel and the per-parameter easing sub-view all read it, and a
  // separate 'audiofx' view would have had to be kept in sync with all three.
  let fxTab = 'visual';
  let _fltPicks = [];   // filters toggled but not yet added (queue 464); cleared whenever the view changes
  /* ONE LEAVE PATH (queue 729, hunt HIGH #12). The note above says the preview is "cleared on commit and on leaving the
     tab" — only Add and the tile/Clear paths cleared FM._fxPreview; openCategory dropped the picks but not the preview,
     and back(), a layer change, the ‹ back button and the Visual/Audio/Filters toggle cleared neither. So ticking filter
     tiles and leaving without Add kept rendering the preview on that layer, and a re-entry showed stale ticks. Every way
     out calls this.
     ⚠️ IT LIVES HERE, BESIDE THE STATE IT CLEARS, AND NOT beside restartFilterPreview() where it reads more naturally.
     Those helpers are indented at module level but are NESTED inside the filters view builder, so a function declared
     among them is invisible to openCategory / back / refresh — "clearFilterPreview is not defined", thrown from the
     refresh that runs on every selection change. Indentation is not scope; `_fltPicks` is the anchor that is. */
  /* queue 814: …AND IT HAS TO ASK FOR A FRAME. Clearing FM._fxPreview only changes what the NEXT paint
     would draw, and with the playhead stopped — the ordinary state while editing — there is no next
     paint: the canvas kept showing a filter that was no longer picked, until something else happened to
     trigger a frame. Its sibling restartFilterPreview() has always ended with this line; this one did
     not, which is the whole difference. */
  /* #1299 (review): NOT WHILE THE ADD EFFECT MENU SHOWS ITS FILTERS. On a computer the menu stands beside this card (M6r desk's three columns) and the
     picks numbered there are the menu's: going about the card (its way back, its Audio, another section) emptied them under it, so the numbers and
     the Add bar stayed up over nothing, and every way out of the menu threw his filters away. The menu adds or drops them as it goes
     (js/fx-browser.js setSide, close: FM.fxFilters.clear, which asks with `force`). */
  const fltInMenu = () => !!(FM.fxBrowser && FM.fxBrowser.side && FM.fxBrowser.isOpen() && FM.fxBrowser.side() === 'filters');
  const clearFilterPreview = force => { if (force !== true && fltInMenu()) return; _fltPicks = []; _fltStrength = 1; _fltQuery = ''; FM._fxPreview = null; FM._fxCompare = null; if (FM.requestRender) FM.requestRender(); };
  /* …and no second list of the same filters beside the menu's, by whichever door: the card's own switch, or the Filters button in Colouring & Media.
     #1299, the design check of 81b98eb79: the press is ANSWERED WHERE THE FILTERS ARE. It used to change nothing on the screen, and a press that
     does nothing is a bug report of its own (#1385, his batch 4: 17 and 20). Now the menu's list goes back to its top, and for a mouse or a key
     its search takes the typing (js/fx-browser.js fltTop); a finger's press only scrolls it, as the field would raise the keyboard over the list. */
  let _pressBy = '';   // how the last press came: 'mouse', 'touch' or 'pen' from its pointer going down, 'key' from a key going down
  window.addEventListener('pointerdown', e => { _pressBy = e.pointerType || ''; }, { capture: true, passive: true });
  window.addEventListener('keydown', () => { _pressBy = 'key'; }, true);
  const fltBeside = () => {
    if (!fltInMenu()) return false;
    if (FM.toast) FM.toast('Filters are open in the Add Effect menu, beside this', 1800);
    if (FM.fxBrowser.fltTop) FM.fxBrowser.fltTop(_pressBy === 'mouse' || _pressBy === 'key');
    return true;
  };
  /* #482 batch 4 (layout A, decided 11 Oct): the Strength the picks preview at and land with (4.1), and what is typed in
     Search filters (4.3). Module state beside the picks, for the same reason: a star tap rebuilds the panel, and the
     strength he set or the word he typed must survive that. Both go back to their start with the picks. */
  let _fltStrength = 1;
  let _fltQuery = '';

  // Order mirrors [the reference app]'s property menu (Color & Fill leads, Move & Transform 4th, Effects last).
  const CATEGORIES = [
    /* "COLOURING & MEDIA" (#1249, his words, 10 Nov): "Change this section titled coloring to say like coloring and media… it
       is where you change like the media, like you can swap the media out… that's the section where you go to replace media."
       So the clip's Replace media… is the first thing in it (below), and the layer ⋯ menu no longer carries it. The `color`
       KEY is untouched, so nothing saved is affected. */
    { key: 'color', label: 'Colouring & Media', icon: 'M12 3a9 9 0 1 0 9 9c0-1.1-.9-2-2-2h-1.5a2 2 0 0 1 0-4H19a2 2 0 0 0 2-2c0-2-4-3-9-3z' },
    /* "OUTLINE & SHADOWS" (queue 369). Ezra: "Change border and shadow to outline add shadows then in
       the actual menu change anything saying border to outline." Read as dictation for "Outline and
       Shadows" — plural, as he said it. The `border` KEY is untouched, so nothing saved is affected; this
       is a string change, the third in a row after Null → Controller and Blending / Opacity → Mixing. */
    { key: 'border', label: 'Outline & Shadows', icon: 'M4 4h12v12H4zM9 20h11V9' },
    /* "MIXING", not "Blending / Opacity" (queue 366). Ezra: "if you can think of a rename for blending
       and opacity that describes what it does just as well then change that name too."
       The slash was the tell: it read as a list of two settings when it is one idea. Blend mode is HOW
       this layer's pixels combine with what is under it; opacity is HOW MUCH of it combines. Mix METHOD
       and mix AMOUNT — so one plain word covers both honestly.
       Rejected, with reasons, so this is not re-litigated: "Compositing" is exactly right and exactly the
       wrong register (it is the word a manual uses); "Transparency" names only the opacity half and says
       nothing about blend modes; "Blend & Fade" reads well but "fade" implies change over TIME and this
       card is static values; "Blending" alone drops opacity, which is the more used of the two.
       The `blend` KEY is untouched, so every saved project and every lookup keeps working. */
    { key: 'blend', label: 'Mixing', icon: 'M9 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12M15 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12' },
    { key: 'transform', label: 'Position / Scale', icon: 'M12 2v20M2 12h20M8 5l4-3 4 3M8 19l4 3 4-3M5 8l-3 4 3 4M19 8l3 4-3 4' },
    { key: 'speed', label: 'Speed', icon: 'M4.2 16.8a8 8 0 1 1 15.6 0M12 12l4-2.5' },
    { key: 'volume', label: 'Volume', icon: 'M11 5 6 9H3v6h3l5 4zM16 8.5a4 4 0 0 1 0 7M19.5 6a8 8 0 0 1 0 12' },
    // No 'audiofx' card (queue 45). Audio effects are a SIDE of the Effects card now — the panel and
    // the Add Effect browser each carry a Visual/Audio toggle — so there is one door to every effect.
    { key: 'element', label: 'Element Properties', icon: 'M4 9h7v7H4zM15 6a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7M16 14l4 6h-8z' },
    { key: 'editgroup', label: 'Edit Group', icon: 'M4 4h7v7H4zM13 13h7v7h-7zM13 7.5h3.5a1 1 0 0 1 1 1V12M11 16.5H7.5a1 1 0 0 1-1-1V12' },   // group only — opens the group's own timeline
    /* CAPTIONS gets a door of its own (queue 150 part 1). Ezra: "make the auto detect captions button
     * way easier to access and use." It was reachable only as text layer → text editor → Aa sheet →
     * scroll, i.e. three levels down and inside a 46vh scroller, which is why he could not find it.
     * A tile beside the others is one tap from a selected text layer, and it is where someone looking
     * for captions would look first. Text and caption layers only — every other kind has nothing to
     * caption, and the branches below build by blacklist, so it is taken back out in catsFor. */
    { key: 'captions', label: 'Captions', icon: 'M3 5h18v14H3zM6.5 10.5h4M13.5 10.5h4M6.5 14h7' },
    /* A BOOKMARK, NOT A STAR (queue 367). Ezra: "Change the presets logo to be a little bookmark flag
       icon thing instead of a star, keep the same colours and put work into making sure it's great
       looking."
       A ribbon with a deep V notch, chosen by DRAWING the alternatives and looking at them at 22px —
       which is the size that actually decides it. A flag-on-a-pole was the other honest reading of
       "bookmark flag" and it loses badly: filled at 22px it collapses into an illegible blob, because
       the pole is a 1px line and the flag is most of the ink. The notch is what says "bookmark", so it
       is cut deep enough to survive at real size rather than closing up into a plain tab.
       ⚠️ The favourite ★ in the effects browser is a DIFFERENT glyph and is deliberately untouched — a
       bookmark there would be a second meaning for one shape. */
    { key: 'presets', label: 'Presets', icon: 'M6.6 3.2h10.8a1.2 1.2 0 0 1 1.2 1.2v16.4a.6.6 0 0 1-.95.49L12 16.6l-5.65 4.69A.6.6 0 0 1 5.4 20.8V4.4a1.2 1.2 0 0 1 1.2-1.2z' },
    { key: 'effects', label: 'Effects', icon: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19' },
    // camera only — the Effects-style door into the lens, focus and fog (Ezra)
    { key: 'cameraopts', label: 'Camera Options', icon: 'M3 8.5 8.5 4v3H14a6 6 0 0 1 0 12H9M3 8.5 8.5 13v-3' },
  ];

  /* "CUSTOMISE …", not "Edit …" (queue 368). Ezra: "Change edit points and edit shape and edit text to
     replace the work edit with customise" — "the work edit" being the WORD edit. Australian spelling, as
     he wrote it.
     The category is still named after the layer kind, which is the [the reference app] idea this took: Text for
     text, Points for point shapes (library shapes and drawn paths — every bend is a point), Shape for
     parametric shapes and media (where it is the crop editor).
     ⚠️ THREE OTHER "Edit …" LABELS ARE DELIBERATELY UNCHANGED — 'Edit Group' (inspector.js), 'Edit group'
     (app.js) and 'Edit path' (the mask row). He named three and got three; changing the rest would be me
     deciding how his app reads. They are one line each and the entry flags them so he can say "those too"
     in one word. */
  /* The shortcut to the Filters subsection (queue 220: it GOES there rather than adding one — a shortcut takes you
     somewhere to look before you choose). Compact and on the Colouring header row since queue 714. */
  function filterShortcut() {
    const fb = el('button', 'fx-add-btn insp-filter-shortcut', '✦ Filters →');
    /* #1255 S70, rule 41 (the logger's check of aae1bdbe, must-fix 4b): under the look this is not a do-it button, so it is not
       vermilion: IC-REC / IG-REC desk's neutral bordered button, the filter drawing, Filters and a chevron (static markup) */
    if (frameLook()) { fb.classList.add('flt-look'); fb.innerHTML = FRAME_ICO.filter + '<span>Filters</span>' + FRAME_ICO.chev; }
    fb.title = 'Ready-made looks: Cinematic, Retro, Glow, Stylised';
    fb.addEventListener('click', () => FM.inspector.openCategory('filters'));
    return fb;
  }
  function elementLabel(layer) {
    if (layer.type === 'text' || layer.type === 'caption') return 'Customise Text';
    if (FM.isPointShape && FM.isPointShape(layer)) return 'Customise Points';
    return 'Customise Shape';
  }

  const FONTS = ['Inter, sans-serif', 'Helvetica, Arial, sans-serif', 'Georgia, serif', 'Times New Roman, serif', 'Courier New, monospace', 'Impact, sans-serif', 'Verdana, sans-serif', 'Trebuchet MS, sans-serif', 'Palatino, serif', 'Comic Sans MS, cursive'];

  /* The open/close affordance on an effect row. It used to be an 11px '\u25b8' text triangle in a
     20px box — Ezra: "the arrow to show an effect is open or closed is way too small, and it's kinda
     hard to someone who doesn't know what to do to figure out that ur supposed to tap on the effect
     to open and close." So: a real stroked chevron at a legible size that ROTATES between states
     (motion reads as state far better than swapping one glyph for another), the head styled as
     something you can press, and a one-time line of text for the person who has never seen it. */
  const FX_CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  /* WHY an effect can look dead, where the reason is knowable from the effect alone (queue 477).
     Every line is a cause queue 460 MEASURED on his own magenta rectangle, not a guess. Anything not
     listed gets the general sentence — a wrong reason is worse than no reason. */
  const NOOP_WHY = {
    channelremap: 'this mode swaps two colour channels, and on this colour they are already the same',
    halation: 'it blooms around highlights, and there are none here',
    lightglow: 'it needs a bright area to glow from',
    longshadow: 'the shadow is the same colour as what is behind it',
    radialshadow: 'the shadow is the same colour as what is behind it',
    dropshadow: 'the shadow is the same colour as what is behind it',
    matchgrade: 'it has no source layer to match yet',
    timeecho: 'it shows where the layer was a moment ago, and this layer does not move (animate it, or add a Shake, Drift or Orbit)',   // #966 B3
    starglow: 'nothing here is brighter than its Threshold. Lower the Threshold',   // #966 B6
    hslmixer: 'each slider moves only its own colour, and none of the colours here is one that is set (greys never move)',   // #966 B20: its kernel skips a colour no slider reaches, so this is the reason by construction
    // #966 B26: on one flat colour Clarity and Texture find no difference from the surroundings to push (transparency weighs nothing)
    clarity: 'Clarity and Texture lift detail and edges, and this layer is one flat colour with none. Try Dehaze, or put it on an adjustment layer over a picture',
    // #966 B33: a grey has no hue for the six sliders to weight, so on a layer that is already grey only Contrast and Tint can act
    bwmixer: 'its sliders set how bright each colour turns, and this layer has no colour in it: it is already black and white (Contrast and Tint work on greys)',
    // #966 B28: the rings are drawn whatever the layer covers, so to show none they must be off the frame, faded out, or hidden by Draw
    radiowaves: 'its waves are off the frame, faded away, or hidden (Behind a layer that fills the frame, or Cut from a layer with nothing where they are). Move Centre X and Y, lower Speed, raise Lifetime or change Draw',
    // #966 B29: with no Border and no Shadow the lens shows only the layer blown up, and one flat colour blown up is that colour
    lensmag: 'the lens shows this layer blown up, and under it the layer is one flat colour (or nothing). Move it over some detail, or give it a Border or a Shadow',
    // #966 B30: at Radius 0 with Face centre Off (and Scale step 100) every copy lands exactly on the layer itself
    circlearray: 'every copy lands exactly on the layer itself. Raise Radius or Spiral, or turn Face centre on',
    // #966 B49: at Keep brightness 100 the push has no brightness in it, so a channel already at 0 or 255 leaves it no room (its kernel's fit, by construction)
    splittone: 'it adds colour without changing brightness, and pure black, pure white and colours already at full strength have no room for it. Lower Keep brightness, or put it on an adjustment layer over a picture',
    // #966 B37: the beam is drawn whatever the layer covers and ADDS light, so it shows nothing at Intensity 0 or over pure white
    // #966 opts6: …or at Draw on 0, where it has not left Start yet
    laserbeam: 'its Intensity or its Draw on is 0, or the layer is white where the beam is (the beam adds light, and white cannot get brighter). Raise Intensity or Draw on, or move Start and End',
    // #966 B40: Bend 0 returns every point, and a frame-filling flat colour has no outline for a bend to show
    titlewarp: 'it bends the layer inside its own outline, and either Bend is 0 or this layer fills the frame with one flat colour, so there is no edge to see move. Raise Bend, or put it on a title or a shape',
    // #966 B54: it only cuts the spill colour where it is stronger than both other channels, so a layer with none of that has nothing to cut
    spillsuppressor: 'it only takes down green (or blue) where it is stronger than both other colours, and nothing in this layer is. Put it after a key, on the green or blue fringe',
    // #966 B51: Auto Grade stretches the range of tones it finds, and one flat colour has none (Colour can still turn a near-grey grey)
    autograde: 'it sets black, white and colour from the range of tones in the picture, and this layer is one flat colour with none. Use it on a photo or video, or on an adjustment layer over one',
    // #966 B10 (ported by #1175): the lights are drawn whatever the layer covers, so to show none they must be see-through or hidden by Draw
    bokeh: 'its lights are see-through (Opacity 0, or a Twinkle at the bottom of its beat) or hidden (Behind a layer that fills the frame). Raise Opacity, or change Draw',
    // #966 ASCII Art (ported by #1175): Mix 0 hands the layer back untouched; anything else redraws every cell as a character
    asciiart: 'its Mix is 0, so the layer is drawn as it is. Raise Mix',
  };
  /* THE REASON FOR THIS EFFECT AS SET, or null for the general sentence (#966 opts13). Channel Remap's Affects (`range`) and
     Protect skin (`skin`) can hold the whole swap back on a colour whose channels differ — Protect skin 100 on an orange —
     and then "they are already the same" is a wrong reason, which is worse than none. Set and not 0 counts, keyframed too. */
  function noopWhy(fx) {
    const q = (fx && fx.params) || {};
    if (fx.type === 'channelremap' && ((q.range != null && q.range !== 0) || (q.skin != null && q.skin !== 0))) return null;
    // #966 opts16 (review F1): the B&W Mixer at Mix 0, or with Protect skin holding a skin-coloured layer back, does nothing for that reason, not because the layer is already grey
    if (fx.type === 'bwmixer' && ((q.skin != null && q.skin !== 0) || (q.mix != null && q.mix !== 100))) return null;
    // #966 opts17: the HSL Mixer at Mix 0, or with Protect skin holding a skin-coloured layer back, does nothing for that reason, not because no colour here is one that is set
    if (fx.type === 'hslmixer' && ((q.skin != null && q.skin !== 0) || (q.mix != null && q.mix !== 100))) return null;
    // #966 opts20: skin protection can hold the tones back even when the colour has room for them
    if (fx.type === 'splittone' && q.skin != null && q.skin !== 0) return null;
    // #966 opts21: the glow may be held back even when there is a bright source
    if (fx.type === 'lightglow' && ((q.skin != null && q.skin !== 0) || (q.mix != null && q.mix !== 100))) return null;
    return NOOP_WHY[fx.type];
  }
  FM._noopWhy20 = noopWhy;   // suite seam (#966 opts20)
  /* THE SETTLE TIMER. Two full-resolution renders is the only comparison that is trustworthy (see
     fx-thumbs), so it must never run on the interaction path. Each change restarts the wait; nothing is
     measured until the settings have been still for NOOP_SETTLE, and the row is only redrawn when the
     ANSWER changes — otherwise a refresh here would schedule another check and loop forever. */
  const NOOP_SETTLE = 400;
  /* ONE MOMENT OF THE CLIP PER SLICE (queue 690, sixth hunt). The verdict is now taken across the clip — the playhead
     and points spread through it (fx-thumbs noopTimes) — because at the playhead alone every moving effect is at rest
     on its clip's first frame, and a Spin he had just added was told it changed nothing. A dead effect needs every
     moment, and all of them at once measured 208 ms on the main thread: a freeze, from the man who has reported lag
     for weeks. So the timer takes one moment per slice, the same cost the single check always had, and lets the page
     breathe between them; a working effect usually stops the walk at the first or second. */
  const NOOP_SLICE = 16;
  let noopTimer = 0;
  /* The effect whose open row is saying "changes nothing" right now, so the playhead can ask again (syncPlayhead). */
  let noopShown = null;
  function scheduleNoopCheck(layer, fx, idx) {
    if (!FM.fxThumbs || !FM.fxThumbs.effectDoesNothing) return;
    /* ONLY THE LAYER'S OWN LIST CAN BE MEASURED (queue 690, sixth hunt). The probe switches off `layer.effects[idx]`,
       and a row inside a filter or on a caption cue passes its index in ITS OWN list — so it would have measured and
       badged whichever top-level effect sits at that position. Those rows were never answered in practice (the key
       check in the tick below bailed on the mismatch); now they are not asked. */
    if (!layer || !layer.effects || layer.effects[idx] !== fx) return;
    const key = layer.id + '#' + idx + '#' + JSON.stringify(fx, FM.jsonReplacer);
    /* Already measured for exactly these settings — unless the answer was "nothing" and the playhead has moved since.
       A dead verdict is a claim about the whole clip that the samples can still have missed (a Blink between flashes),
       so the moment he parks where the effect visibly acts, that moment is asked too and the line goes. */
    const sameSettings = fx._noopKey === key;
    if (sameSettings && (fx._noop !== true || fx._noopAt === FM.time)) return;
    if (sameSettings) noopShown = { layerId: layer.id, idx: idx, fx: fx };
    clearTimeout(noopTimer);
    let times = null, at = 0, askedAt = 0;
    noopTimer = setTimeout(function tick() {
      /* NEVER WHILE HE IS PLAYING OR EXPORTING (queue 477, found by hunting my own work at v11.81).
         This check is two FULL-RESOLUTION renders. The timer fires 400ms after a settings change, so
         changing a slider and immediately pressing play — or Export — drops both of them straight onto
         the main thread in the middle of a render he is watching or waiting on. That is a stutter, from
         the man who has reported lag for weeks, bought for a hint nobody is reading at that moment.
         Deferred rather than dropped: it re-arms and measures once he stops. */
      if (FM.playing || FM._exporting) { noopTimer = setTimeout(tick, NOOP_SETTLE); return; }
      const live = FM.layerById ? FM.layerById(FM.scene, layer.id) : layer;
      const lfx = live && live.effects && live.effects[idx];
      if (!lfx) return;
      const k2 = live.id + '#' + idx + '#' + JSON.stringify(lfx, FM.jsonReplacer);
      if (k2 !== key) return;                             // it moved again while we waited — let the next one win
      /* Settings already judged dead: only the playhead is new, so only its moment is asked. Otherwise every moment. */
      if (!times) { askedAt = FM.time; times = (sameSettings && lfx._noop === true) ? [askedAt] : (FM.fxThumbs.noopTimes ? FM.fxThumbs.noopTimes(live) : [askedAt]); }
      const v = FM.fxThumbs.effectDoesNothing(live, idx, times[at++]);
      if (v === true && at < times.length) { noopTimer = setTimeout(tick, NOOP_SLICE); return; }   // unchanged so far — the next moment, next slice
      const was = lfx._noop;
      lfx._noop = v;
      lfx._noopKey = key;
      lfx._noopAt = askedAt;
      if (lfx._noop === true) noopShown = { layerId: live.id, idx: idx, fx: lfx };
      else if (noopShown && noopShown.fx === lfx) noopShown = null;
      if (lfx._noop === was) return;
      /* PAINT IT IN PLACE — never `FM.inspector.refresh()` from here. A refresh REBUILDS the row, and
         this timer fires 400ms after a change, which lands squarely inside a press-and-hold: rebuilding
         the row under the finger cancels the drag that was arming. The suite caught exactly that —
         "an OPEN effect row can still be dragged to reorder" went red — and it would have broken
         reordering for him in the same breath as adding the hint.
         The accordion guarantees at most one open row, so it can be found rather than tracked. */
      /* BY IDENTITY (queue 738, hunt MEDIUM #21): an open MASK row is also `.fx-row.fx-open` — the accordion only closes
         other masks when a mask opens — so "the open row" could be a mask, and the hint about an effect landed on it. */
      const openRow = Array.prototype.find.call(document.querySelectorAll('.fx-row.fx-open'), r => r._fx === lfx) || null;
      if (!openRow) return;
      openRow.classList.toggle('fx-noop', lfx._noop === true);
      const existing = openRow.querySelector('.fx-noop-hint');
      if (lfx._noop === true) {
        if (!existing) {
          const body = openRow.querySelector('.fx-ed-body') || openRow.querySelector('.fx-swipe-wrap') || openRow;   // queue 738: the classes the row actually has (.fx-body / .fx-wrap existed nowhere)
          const why = noopWhy(lfx);
          body.appendChild(el('div', 'insp-hint fx-noop-hint',
            'This is on, but it changes nothing on this layer at these settings' + (why ? ': ' + why : '') + '.'));
        }
      } else if (existing) existing.remove();
    }, NOOP_SETTLE);
  }

  /* THE PLAYHEAD MOVED UNDER A "CHANGES NOTHING" LINE (queue 690, sixth hunt). The panel does not rebuild while he
     scrubs, so a verdict was never asked again: the line stayed under a Spin while the box on screen turned. Every
     time change passes through syncPlayhead; when an open row is showing the line and the playhead is somewhere it
     has not been asked about, the settle timer asks that one moment — one pair of renders, 400 ms after he stops,
     never while playing — and the line goes the moment the effect shows. Nothing at all while no line is showing. */
  function noopFollowPlayhead() {
    const s = noopShown;
    if (!s || s.fx._noop !== true || s.fx._noopAt === FM.time) return;
    const live = FM.layerById ? FM.layerById(FM.scene, s.layerId) : null;
    // Still his open row on the layer he is on — otherwise re-arming the shared timer would cancel the check that row needs.
    if (view !== 'effects' || !s.fx._expanded || !live || FM.scene.selectedId !== live.id || !live.effects || live.effects[s.idx] !== s.fx) { noopShown = null; return; }
    scheduleNoopCheck(live, s.fx, s.idx);
  }

  function fxTapHint() {
    try {
      if (localStorage.getItem('fm.fx.tapHint')) return;
      localStorage.setItem('fm.fx.tapHint', '1');
    } catch (e) { return; }
    if (FM.toast) FM.toast('Tap an effect to open its controls', 2600);
  }

  /* ---- Coloured category icons (#77) ----------------------------------------------------------
   * Ezra: "it would be nice if you added colouring to all of these … gradients with bright nice
   * colours." Same mechanism the add-menu tabs use (js/addmenu.js icoMulti): the wrapper carries NO
   * blanket stroke="currentColor", because that would overwrite every per-path paint and flatten the
   * gradients back to one colour. Gradient ids are namespaced fm-ci-* so they cannot collide with
   * the add menu's fm-ic-* set — two <defs> with the same id in one document and the first one wins
   * everywhere, which is a silent, confusing failure. */
  function icoMulti(inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }
  function lg(id, x1, y1, x2, y2, stops) {
    return '<defs><linearGradient id="' + id + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 +
      '" gradientUnits="userSpaceOnUse">' +
      stops.map(function (st) { return '<stop offset="' + st[0] + '" stop-color="' + st[1] + '"/>'; }).join('') +
      '</linearGradient></defs>';
  }

  /* SPEED — a real speedometer, which is what Ezra asked for by name: a dial ARC with tick marks, a
   * needle, and a hub, not a generic gauge outline. The dial runs cool at the low end and RED at the
   * top, the way a redline is printed on a real instrument, and the needle is swung up into that red
   * so the icon reads as "fast" rather than as "a dial". Geometry is explicit: centre (12, 18.4),
   * radius 8.4, ticks at 180/135/90/45/0 degrees drawn inward. */
  const ICO_SPEED = lg('fm-ci-spd', 3.6, 18.4, 20.4, 9, [
      ['0', '#5BE7B8'], ['.45', '#FFD166'], ['1', '#FF8A3D']]) +
    // the dial, then the REDLINE painted over its top-right third — a real instrument prints the red
    // as its own band, and at 22px a gradient that merely ends in red is not readable as one
    '<path d="M3.6 18.4a8.4 8.4 0 0 1 16.8 0" stroke="url(#fm-ci-spd)" stroke-width="2.6"/>' +
    '<path d="M15.9 9.6a8.4 8.4 0 0 1 4.5 8.8" stroke="#FF2D2D" stroke-width="2.6"/>' +
    '<path d="M6.6 12.6l1.3 1.2M12 9.9v1.8M17.4 12.6l-1.3 1.2" stroke="#cfe6f2" stroke-width="1.4" opacity=".75"/>' +
    // needle swung up into the red
    '<path d="M12 18.4 17.1 13.3" stroke="#FF2D2D" stroke-width="2.4"/>' +
    '<circle cx="12" cy="18.4" r="2" fill="#FF2D2D"/>';

  /* BLENDING & OPACITY — Ezra: "make it look like one of the little circles was one colour and the
   * other was another colour and where they meet is like them overlaying to a new colour." So the
   * discs are FILLED and the right one is composited with `screen`: the overlap is a genuine third
   * colour computed by the blend, not a third flat shape painted to look like one. isolation:isolate
   * on the svg keeps that blend inside the icon instead of reaching the panel behind it. */
  const ICO_BLEND =
    '<circle cx="9.2" cy="12" r="5.6" fill="#3FA9FF" fill-opacity=".92"/>' +
    '<circle cx="14.8" cy="12" r="5.6" fill="#FF4FA3" fill-opacity=".92" style="mix-blend-mode:screen"/>';

  /* EFFECTS — Ezra: "a shared gradient over every little spike that makes a rainbow, don't just make
   * each spike a new colour but it's like blends between them all." One gradient defined over the
   * icon's whole box in userSpaceOnUse, referenced by EVERY spike — so a spike's colour comes from
   * where it sits in the glyph, and the ramp runs continuously across all of them. Per-path
   * gradients (the obvious wrong version) would restart the ramp inside each spike. */
  const ICO_EFFECTS = lg('fm-ci-fx', 3, 21, 21, 3, [
      ['0', '#FF4FA3'], ['.25', '#FF8A3D'], ['.5', '#FFE14D'], ['.75', '#49E39B'], ['1', '#4FC3FF']]) +
    '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19" ' +
      'stroke="url(#fm-ci-fx)" stroke-width="2.1"/>';

  /* COLOURING — Ezra asked for this glyph to be CHANGED, not just tinted. It was a paint-blob
   * outline; it is a filled droplet over a swatch bar now, which says "the colour AND the fill".
   *
   * v6.13, the recolour: "the logo for colour and fill looks like a fire, just change the colour."
   * It did, and the palette was the whole reason — pink at the tip running to orange and then YELLOW at
   * the base is exactly how a flame is lit, and the droplet's pointed top sold the rest. Two things fix
   * it. The ramp now runs violet → magenta → pink, so there is no yellow or orange anywhere in the
   * glyph; and it runs COOL at the top to WARM at the base, which is the reverse of a flame (fire is
   * hottest, so palest, at the bottom). Magenta was also the one hue no other category had claimed —
   * Speed and Presets own the warms, Border, Transform, Volume and Shape own the cools, Effects owns
   * the whole rainbow — so this reads as its own thing at 24px rather than as a near-miss of a
   * neighbour. */
  const ICO_COLOR = lg('fm-ci-col', 6, 4, 19, 20, [
      ['0', '#9B5CFF'], ['.5', '#E255D8'], ['1', '#FF6FB5']]) +
    '<path d="M12 3.2c3.4 3.9 5.2 6.6 5.2 8.9a5.2 5.2 0 0 1-10.4 0c0-2.3 1.8-5 5.2-8.9z" fill="url(#fm-ci-col)"/>' +
    '<path d="M5 20.3h14" stroke="url(#fm-ci-col)" stroke-width="2.4"/>';

  const ICO_BORDER = lg('fm-ci-bor', 4, 4, 20, 20, [
      ['0', '#6FE3FF'], ['.55', '#4F9DFF'], ['1', '#7C6BFF']]) +
    // the cast shadow has to be VISIBLE against a dark card, so it is a tinted slab, not near-black
    '<rect x="8.4" y="8.4" width="11.4" height="11.4" rx="2.4" fill="#3a6b8f" fill-opacity=".55"/>' +
    '<rect x="4.6" y="4.6" width="11.4" height="11.4" rx="2.4" stroke="url(#fm-ci-bor)" stroke-width="2"/>';

  const ICO_TRANSFORM = lg('fm-ci-tr', 3, 21, 21, 3, [
      ['0', '#3FE0C8'], ['.5', '#4FA8FF'], ['1', '#A96BFF']]) +
    '<path d="M12 2.8v18.4M2.8 12h18.4M8.6 6.2 12 2.8l3.4 3.4M8.6 17.8 12 21.2l3.4-3.4' +
      'M6.2 8.6 2.8 12l3.4 3.4M17.8 8.6 21.2 12l-3.4 3.4" stroke="url(#fm-ci-tr)" stroke-width="2"/>';

  /* VOLUME — two states. Ezra: "make the volume icon change when there's no volume on a layer, like
   * instead of the three lines just make it one horizontal line." So a silent layer gets a single
   * flat stroke where the arcs were: a flat line IS the picture of no signal, and it reads at 22px
   * where a small crossed-out speaker does not. */
  const VOL_GRAD = lg('fm-ci-vol', 4, 18, 21, 6, [
      ['0', '#49E39B'], ['.55', '#3FD8D8'], ['1', '#4FC3FF']]);
  const VOL_BODY = '<path d="M11 5 6 9H3v6h3l5 4z" fill="url(#fm-ci-vol)"/>';
  const ICO_VOLUME = VOL_GRAD + VOL_BODY +
    '<path d="M14.6 9.4a3.6 3.6 0 0 1 0 5.2M17.2 6.8a7.2 7.2 0 0 1 0 10.4" stroke="url(#fm-ci-vol)" stroke-width="2"/>';
  const ICO_VOLUME_OFF = VOL_GRAD + VOL_BODY +
    '<path d="M14.4 12h6" stroke="#6f8592" stroke-width="2.1"/>';

  /* ELEMENT — Edit Shape keeps a shape; Edit Points gets the same shape WITH its vertices shown,
   * because the points are the thing that screen edits. elementLabel() already picks the wording off
   * FM.isPointShape, so the icon switches on exactly the same condition and the two can never
   * disagree. */
  const EL_GRAD = lg('fm-ci-el', 4, 20, 20, 4, [
      ['0', '#8CE86B'], ['.55', '#3FD8B0'], ['1', '#4FC3FF']]);
  const ICO_SHAPE = EL_GRAD +
    '<path d="M12 3.6 20.4 12 12 20.4 3.6 12z" stroke="url(#fm-ci-el)" stroke-width="2"/>';
  const ICO_POINTS = EL_GRAD +
    '<path d="M12 3.6 20.4 12 12 20.4 3.6 12z" stroke="url(#fm-ci-el)" stroke-width="1.7" opacity=".75"/>' +
    '<rect x="10" y="1.6" width="4" height="4" rx="1" fill="url(#fm-ci-el)"/>' +
    '<rect x="18.4" y="10" width="4" height="4" rx="1" fill="url(#fm-ci-el)"/>' +
    '<rect x="10" y="18.4" width="4" height="4" rx="1" fill="url(#fm-ci-el)"/>' +
    '<rect x="1.6" y="10" width="4" height="4" rx="1" fill="url(#fm-ci-el)"/>';

  /* A serif capital T — a letterform, so it cannot be confused with the keyframe diamond ICO_SHAPE
     draws. Same EL_GRAD as its siblings so the element family still reads as one set. */
  const ICO_TEXT = EL_GRAD +
    '<path d="M4.4 7.2V5h15.2v2.2" stroke="url(#fm-ci-el)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>' +
    '<path d="M12 5v14" stroke="url(#fm-ci-el)" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M8.6 19h6.8" stroke="url(#fm-ci-el)" stroke-width="2" stroke-linecap="round"/>';

  const ICO_PRESETS = lg('fm-ci-pre', 4, 20, 20, 4, [
      ['0', '#FFB03A'], ['.55', '#FFD84D'], ['1', '#FFF0A6']]) +
    '<path d="M6.6 3.2h10.8a1.2 1.2 0 0 1 1.2 1.2v16.4a.6.6 0 0 1-.95.49L12 16.6l-5.65 4.69A.6.6 0 0 1 5.4 20.8V4.4a1.2 1.2 0 0 1 1.2-1.2z" fill="url(#fm-ci-pre)"/>';   // same amber gradient, new shape (queue 367): "keep the same colours"

  /* Which coloured glyph a category shows, given the layer it is describing. Returns raw inner SVG
   * for icoMulti, or null to fall back to the old single-path currentColor icon. */
  /* THE BORDER COLOURS ARE THE ICON'S OWN (queue 339). Ezra: *"make it so each buttons background is the
   * same but the line around it is a unique colour that matches the colours in the icon, using gradients"*.
   * These are LIFTED from the gradient stops a few lines up, not picked to look nice beside them — that is
   * the whole request, and a hand-matched approximation is the version that drifts the first time an icon
   * is retouched. Where a card has no gradient icon (Blending is two flat circles, Captions and the rest
   * fall back to a stroked glyph) the pair is taken from the flat fills instead, same principle.
   * The fallback is the app's accent, so a category added later gets a working border rather than none. */
  const CAT_HUES = {
    color:     ['#9B5CFF', '#E255D8', '#FF6FB5'],
    border:    ['#6FE3FF', '#4F9DFF', '#7C6BFF'],
    blend:     ['#3FA9FF', '#A05FD0', '#FF4FA3'],   // the two circles, plus where they overlap
    transform: ['#3FE0C8', '#4FA8FF', '#A96BFF'],
    // RED-DOMINANT, with the green only in one corner (his note on the v9.87 screenshot): *"the speeds
    // outer line should be mainly red as it looks too similar to the presets one, so like red mainly
    // with a bit of green in the corner"*. Taking Speed's three stops straight from its dial ran
    // green→amber→orange, which sat right next to Presets' amber→yellow and read as the same ring.
    speed:     ['#5BE7B8', '#FF3B30', '#C2261F'],
    volume:    ['#49E39B', '#3FD8D8', '#4FC3FF'],
    element:   ['#8CE86B', '#3FD8B0', '#4FC3FF'],
    presets:   ['#FFB03A', '#FFD84D', '#FFF0A6'],
    effects:   ['#FF4FA3', '#FFE14D', '#4FC3FF'],
    captions:  ['#7CC6FF', '#4F9DFF', '#9B8CFF'],
    editgroup: ['#8CE86B', '#3FD8B0', '#4FC3FF'],
    cameraopts:['#6FE3FF', '#4F9DFF', '#7C6BFF'],
  };
  Object.setPrototypeOf(CAT_HUES, null);

  function catIco(key, layer) {
    if (key === 'color') return ICO_COLOR;
    if (key === 'border') return ICO_BORDER;
    if (key === 'blend') return ICO_BLEND;
    if (key === 'transform') return ICO_TRANSFORM;
    if (key === 'speed') return ICO_SPEED;
    if (key === 'presets') return ICO_PRESETS;
    if (key === 'effects') return ICO_EFFECTS;
    if (key === 'volume') {
      // A layer that cannot carry audio at all is silent by nature, not merely muted — showing it
      // three sound waves is a promise the layer type can never keep.
      const canHaveAudio = !!layer && layer.type === 'video';
      const silent = !canHaveAudio || layer.muted === true ||
        (layer.volume != null && typeof layer.volume === 'number' && layer.volume <= 0);
      return silent ? ICO_VOLUME_OFF : ICO_VOLUME;
    }
    // Text gets its own glyph (queue 137). Ezra: "edit text button should have a diff icon." It was
    // falling through to ICO_SHAPE — a DIAMOND — which is the keyframe mark used everywhere else in
    // the app, so the card read as "add a keyframe" rather than "edit the text". elementLabel()
    // already branches on exactly this condition, so the icon and the wording cannot disagree.
    if (key === 'element') {
      if (layer && (layer.type === 'text' || layer.type === 'caption')) return ICO_TEXT;
      return (layer && FM.isPointShape && FM.isPointShape(layer)) ? ICO_POINTS : ICO_SHAPE;
    }
    // 'text' is not an inspector category — text lives under 'element' there. It exists so Paste
    // Style, whose grid DOES have a standalone Text tile, can ask for the letterform by name instead
    // of keeping its own copy of the glyph. See STYLE_CATS (queue 127).
    if (key === 'text') return ICO_TEXT;
    return null;
  }
  FM._catIco = catIco;   // read by the suite, which compares the Paste Style grid against these

  /* ONE EYE FOR EVERY ROW (queue 754, hunt MEDIUM #37). Effect rows drew a struck-through eye when off; mask, audio and
     behaviour rows only faded theirs — in the same list, since queue 560 put masks among the effects. The glyph is one
     <svg> with the eye and the slash inside it (two stacked <svg>s would sit side by side); timeline.js uses the same. */
  function eyeButton(off, what) {
    const eye = el('button', 'fx-icon-btn fx-eye' + (off ? ' off' : ''));
    eye.title = off ? (what + ' off, enable') : (what + ' on, disable');
    eye.innerHTML = off
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.16 3.19M6.6 6.6A18 18 0 0 0 1 12s4 8 11 8a9 9 0 0 0 5.4-1.6"/><line x1="2" y1="2" x2="22" y2="22"/></svg>'
      : svgIcon('M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6');
    return eye;
  }
  function svgIcon(path) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
  }

  // ===== PEN MASKS (layer.masks) — a reveal window drawn on the layer plate in project pixel space =====
  // A NEW, separate system from the legacy single layer.mask. Absent/empty layer.masks renders exactly as
  // today. Only pixel-rasterizing layers get the UI (camera/null/group are excluded — a group flattens
  // separately). The path is EITHER a static pts array or an animated { kf } so a moving reveal keyframes.
  function maskableLayer(layer) { return ['shape', 'text', 'image', 'video', 'adjustment'].indexOf(layer.type) >= 0; }
  function clonePts(pts) { return (Array.isArray(pts) ? pts : []).map(p => Array.isArray(p) ? p.slice() : p); }
  // Fallback mask object matching the CONTRACT default shape, used only if FM.masks.make is not loaded yet.
  function makeMaskFallback() {
    const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    return { id: id, enabled: true, mode: 'add', feather: 0, opacity: 1, invert: false, closed: true, path: [] };
  }
  // Path keyframe toggle. Seeds/inserts vertex-safe pts via FM.evalMaskPath (numeric FM.evalProp would NaN
  // an array), so it never relies on lerping a pts array. Removing the last kf reverts to a static path.
  function toggleMaskPathKf(mask, t) {
    const p = mask.path;
    if (!FM.isAnimated(p)) {
      const pts = FM.evalMaskPath ? FM.evalMaskPath(mask, t) : (Array.isArray(p) ? p : []);
      mask.path = { kf: [{ t: t, v: clonePts(pts), e: 'linear' }] };
      return;
    }
    const hit = p.kf.find(k => Math.abs(k.t - t) < FM._halfFrame());   // #1197: the tolerance its own diamond is drawn with, so a lit one removes its key and never adds a twin 2 ms away
    if (hit) { p.kf = p.kf.filter(k => k !== hit); if (!p.kf.length) mask.path = clonePts(hit.v); return; }
    const pts = FM.evalMaskPath ? FM.evalMaskPath(mask, t) : clonePts(p.kf[0] && p.kf[0].v);
    p.kf.push({ t: t, v: clonePts(pts), e: 'linear' }); p.kf.sort((a, b) => a.t - b.t);
  }
  function afterMasks(layer) {
    if (FM.reconcileMaskMarkers) FM.reconcileMaskMarkers(layer);   // a deleted mask takes its marker with it (queue 560)
    if (layer.masks && !layer.masks.length) delete layer.masks;   // empty === absent → stay byte-for-byte diff-free
    commitH(); FM.requestRender(); FM.inspector.refresh(); if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
  }
  /* A mask row behaves like an effect row now (queue 360 clause 1). Ezra: *"The mask effect… doesn't
     work like an effect. I can't swipe it away to delete it or minimise it."*
     He is right about the history and the deeper half of it is a big job — `layer.masks` is layer STATE
     with 30 call sites across eight files including the render path, so making it a registry effect is
     a #335-scale migration and is recorded as still open.
     But neither thing he actually named needs any of that, and both come from the same place: this
     block rendered every mask fully expanded with no gestures on it. `attachFxGestures` is already the
     reusable wiring for swipe-left-to-delete AND press-hold-to-reorder, and it is generic — it reads
     its list through a `stack` descriptor and deletes by OBJECT IDENTITY rather than by index, so it
     takes masks unchanged. This is the same two-key descriptor the audio stack uses. */
  const MASK_STACK = { list: l => (Array.isArray(l.masks) ? l.masks : []), after: afterMasks };
  /* ── QUEUE 560: ONE LIST FOR EFFECTS AND MASKS ────────────────────────────────────────────────────
     His words: "layering them with the other effects and it works the same as an effect. But keeping the
     function." A mask placed among the effects is an ORDERING MARKER `{ type: 'penmask', maskId }` in
     layer.effects (the compositor applies that one mask at that position); layer.masks stays the data.
     The rows on screen are, in order: every entry of layer.effects (a marker renders as its mask's row),
     then the masks that have NO marker — which the compositor still applies outermost, so the row order IS
     the render order. attachFxGestures measures the WHOLE .fx-list and splices ONE array at the DOM index,
     so every row here shares this stack, whose list is that merged order. Its `after` reads the spliced
     list back: an effect or marker keeps its place; an unmarked mask that now sits ABOVE any effect has
     been dragged INTO the stack and gets a marker there; a mask no longer in the list at all was swiped
     away and is deleted (for a marker row that means the mask, not just the marker). Before this, a mask
     row's reorder spliced layer.masks at a DOM index measured over the merged list — wrong on any layer
     that also had effects (the 2 Sep audit, item 7). */
  const _merged = new WeakMap();
  const isMaskObj = x => !!(x && (Array.isArray(x.path) || (x.path && Array.isArray(x.path.kf))));
  function markedIdsOf(layer) { const ids = new Set(); (layer.effects || []).forEach(e => { if (e && e.type === 'penmask' && typeof e.maskId === 'string') ids.add(e.maskId); }); return ids; }
  function unmarkedMasksOf(layer) { const ids = markedIdsOf(layer); return (Array.isArray(layer.masks) ? layer.masks : []).filter(x => x && !ids.has(x.id)); }
  function mergedList(layer) {
    let m = _merged.get(layer);
    if (!m) { m = (layer.effects || []).slice().concat(unmarkedMasksOf(layer)); _merged.set(layer, m); }
    return m;
  }
  function reconcileMarkers(layer) {
    if (!Array.isArray(layer.effects)) return;
    const have = new Set((Array.isArray(layer.masks) ? layer.masks : []).filter(Boolean).map(x => x.id)), seen = new Set();
    layer.effects = layer.effects.filter(e => { if (!e || e.type !== 'penmask') return true; if (!have.has(e.maskId) || seen.has(e.maskId)) return false; seen.add(e.maskId); return true; });
  }
  FM.reconcileMaskMarkers = reconcileMarkers;
  function applyMerged(layer) {
    const m = _merged.get(layer) || mergedList(layer); _merged.delete(layer);
    let lastFx = -1; m.forEach((x, i) => { if (!isMaskObj(x)) lastFx = i; });
    const effects = [];
    m.forEach((x, i) => {
      if (!isMaskObj(x)) effects.push(x);                                             // an effect, or a marker already in the stack
      else if (i < lastFx && layer.type !== 'adjustment') effects.push({ type: 'penmask', maskId: x.id });   // dragged INTO the stack (adjustment layers never dispatch post-fx — audit item 13)
    });
    const keep = new Set(m.filter(isMaskObj).map(x => x.id).concat(effects.filter(e => e && e.type === 'penmask').map(e => e.maskId)));
    if (Array.isArray(layer.masks)) layer.masks = layer.masks.filter(x => x && keep.has(x.id));
    layer.effects = effects;
    reconcileMarkers(layer);
    if (layer.masks && !layer.masks.length) delete layer.masks;
    afterFx();
  }
  function mergedStack(layer) { return { list: () => mergedList(layer), after: () => applyMerged(layer) }; }

  /* ONE LIST, NOT TWO (queue 560). Ezra: "Masks still don't work like effects and have their own menu
     fix this" — his screenshot shows a MASKS heading sitting below the effect list, below even Copy /
     Paste / Save, with Mask 1 in a card of its own.
     ⚠️ MOST OF "BEHAVES LIKE AN EFFECT" WAS ALREADY TRUE, and checking that first is what kept this
     small. #360 gave masks the chevron, the grip, the eye, the bin, swipe-to-delete and hold-to-reorder
     (they already run through `attachFxGestures`), and the "+ Add mask" button is long gone — Mask is an
     entry in the effect browser, so the add route is shared too. What was left is exactly what he can
     see: a separate block with its own heading, and a card that looks different from an effect's.
     So these are rows now, returned to `effectsSection` and appended to the SAME `.fx-list`, wearing
     `fx-row`/`fx-head` so the shared styling, the chevron rotation and the swipe backdrop all apply.
     ⚠️ THE MODEL IS STILL `layer.masks`, and that is stated rather than implied. #360 sized the real
     migration: 30 call sites across 8 files, and the compositor applies masks at a different stage from
     the effect stack. This is the UI half — one list, one row treatment, one way in — which is what he
     is looking at. */
  function maskRows(layer, which, stack, rowCount) {
    const rows = [];
    const masks = Array.isArray(layer.masks) ? layer.masks : [];   // caller only calls this when it's non-empty
    const show = Array.isArray(which) ? which : masks;                 // queue 560: a subset (one marker's mask, or the unmarked ones)
    const st = stack || MASK_STACK, merged = stack ? mergedList(layer) : null;
    show.forEach((mask) => {
      const idx = masks.indexOf(mask);                                  // 'Mask N' keeps its number wherever the row sits
      /* `_expanded` is SAFE to hang on a mask, and it was worth checking before doing it: the mask
         sanitiser (js/storage.js:550) rebuilds every mask from a whitelist of eight keys, so a UI flag
         cannot reach a saved project — the same guarantee `fx._expanded` already relies on. */
      const expanded = !!mask._expanded;
      const item = el('div', 'fx-row mask-item' + (mask.enabled === false ? ' fx-off mask-off' : '') + (expanded ? ' fx-open' : ''));
      const head = el('div', 'fx-head mask-item-head');
      const disc = el('button', 'fx-disc'); disc.innerHTML = FX_CHEVRON;
      disc.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      disc.title = expanded ? 'Close this mask' : 'Open this mask\u2019s controls';
      const toggleMask = () => {
        if (_justReordered()) return;                    // a drag just dropped here — not a tap
        if (item._g && item._g.moved) { item._g.moved = false; return; }
        masks.forEach(m => { if (m !== mask) m._expanded = false; });   // accordion, same as the fx stack
        mask._expanded = !expanded;
        FM.inspector.refresh();
      };
      head.addEventListener('click', (e) => { if (e.target.closest('.fx-icon-btn')) return; toggleMask(); });
      if ((rowCount != null ? rowCount : masks.length) > 1) head.appendChild(emIco(el('span', 'fx-grip', '\u283f'), 'grip'));   // press-hold to reorder; #1255 EM2: drawn in Full under the look
      const eye = eyeButton(mask.enabled === false, 'Mask');   // queue 754: one eye renderer for every row in the list
      eye.addEventListener('click', () => { mask.enabled = mask.enabled === false; afterMasks(layer); });
      /* SAME ORDER AS AN EFFECT ROW (queue 560): chevron, then name, then the icons on the right. The
         mask put its eye FIRST, so in one list the two rows disagreed about where their controls live —
         the disclosure arrow started in a different column on every other row. */
      head.appendChild(disc);
      head.appendChild(el('span', 'mask-name', 'Mask ' + (idx + 1)));
      head.appendChild(el('span', 'fx-spacer'));
      head.appendChild(eye);
      const anim = FM.isAnimated(mask.path);
      const here = anim && FM.hasKeyframeAt(mask.path, FM.time);
      const kf = el('button', 'kf-btn' + (anim ? ' active' : '') + (here ? ' here' : ''), '◆');
      keyframeName(kf, 'Mask path', () => mask.path);
      kf.title = anim ? 'Path keyframe at playhead (click to remove)' : 'Animate the mask path: adds a keyframe at the playhead';
      kf.addEventListener('click', () => { toggleMaskPathKf(mask, FM.time); afterMasks(layer); });
      head.appendChild(kf);
      const del = el('button', 'fx-icon-btn fx-del'); del.title = 'Delete mask';
      del.innerHTML = svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13');
      del.addEventListener('click', () => { masks.splice(idx, 1); afterMasks(layer); });
      head.appendChild(del);
      /* THE SAME SWIPE STRUCTURE AN EFFECT ROW HAS (queue 560), and it is not decoration. `.fx-row >
         .fx-swipe-wrap > .fx-head > .fx-disc` is how the open-chevron rule is scoped, so without the
         wrap the mask's chevron never rotated — an arrow that stays shut on an open row is the one
         thing a disclosure triangle must not do, and it is exactly the "does not behave like an
         effect" he is reporting. `attachFxGestures` also slides `row._wrap` to reveal the red delete
         panel behind it; with no wrap the whole card translated and there was nothing underneath. */
      const delBg = el('div', 'fx-del-bg');
      delBg.innerHTML = '<span class="fx-del-ico">' + svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6') + '</span>';
      const wrap = el('div', 'fx-swipe-wrap');
      wrap.appendChild(head);
      item.appendChild(delBg);
      item.appendChild(wrap);
      item._wrap = wrap; item._delBg = delBg;   // both, exactly as fxRow sets them
      // MINIMISED unless opened — the other half of "I can't … minimise it". Every mask used to render
      // its four controls and an Edit path button whether you were looking at it or not, so two masks
      // buried the rest of the panel.
      if (expanded) {
        /* `.fx-row` is `padding: 0` — its head carries its own — so the body needs a box of its own or
           the controls run to the card's edge. */
        const bodyEl = el('div', 'mask-body');
        wrap.appendChild(bodyEl);   // inside the wrap, so head and body travel together on a swipe
        bodyEl.appendChild(segRow('Mode', [['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect']], () => mask.mode || 'add', v => { mask.mode = v; }));
        bodyEl.appendChild(rangeRow('Feather', () => mask.feather || 0, v => { mask.feather = Math.max(0, v); }, 0, 200, 1));
        bodyEl.appendChild(rangeRow('Opacity', () => Math.round((mask.opacity != null ? mask.opacity : 1) * 100), v => { mask.opacity = Math.max(0, Math.min(1, v / 100)); }, 0, 100, 1));
        bodyEl.appendChild(checkRow('Invert', !!mask.invert, v => { mask.invert = v; FM.requestRender(); }));
        const edit = el('button', 'mask-edit-btn', 'Edit path');
        edit.addEventListener('click', () => { leaveFxBrowser(); if (FM.maskTool && FM.maskTool.open) FM.maskTool.open(layer.id, mask.id); else if (FM.toast) FM.toast('Mask editor unavailable'); });
        bodyEl.appendChild(edit);
      }
      /* INSIDE THE STACK THE ROW STANDS FOR ITS MARKER (queue 728, hunt HIGH #11 — a regression of v14.99). The merged
         list holds `{ type: 'penmask', maskId }` for a mask that sits among the effects, not the mask object, so handing
         the gestures the mask gave them an index of −1: a swipe animated the row away and refreshed it straight back,
         a press-hold drag shuffled the wrong rows and dropped it where it was. The gestures get the entry the list
         actually contains; applyMerged() already deletes a mask whose marker has left the list and keeps one that
         was only moved. An unmarked mask is still itself. */
      const entry = merged ? (merged.indexOf(mask) >= 0 ? mask : (merged.find(e => e && e.type === 'penmask' && e.maskId === mask.id) || mask)) : mask;
      attachFxGestures(item, head, layer, entry, merged ? merged.indexOf(entry) : idx, st);   // swipe-left = delete · press-hold + drag = reorder — the index is the row's place in the list the stack splices
      rows.push(item);
    });
    return rows;
  }

  // ===== Paste Style ([the reference app]) — copy a layer, then apply chosen style aspects to another. =====
  /* NO `icon:` field here, deliberately (queue 127). This table used to carry its own single-path
     glyphs, and when the inspector's cards were regraded to the coloured gradient set in #77 the two
     drifted — Ezra's screenshot caught both icon sets on screen at once, the old ones in this grid
     and the current ones on the cards right below it: "Paste style menu needs to reflect the current
     icons that have since changed."
     Copying the new paths across would only reset the clock on the same bug. The grid asks catIco()
     the same question the cards ask instead, so there is no second table left to go stale. Every key
     below must resolve there — the suite asserts it. */
  const STYLE_CATS = [
    { key: 'color',     label: 'Colouring & Media' },   // must match the card above (#1249)
    { key: 'border',    label: 'Outline & Shadows' },   // the Paste Style list — must match the card (queue 369)
    { key: 'blend',     label: 'Mixing' },   // must stay in step with the card above (queue 366)
    { key: 'transform', label: 'Position / Scale' },
    { key: 'text',      label: 'Text', textOnly: true },
    /* Ezra: "this section when pasting a style probably needs other options because there's 9
       categories now not 6." Correct — the inspector grew Speed, Volume, Element and Presets after
       this table was written. Three of those four are real style aspects and are added here.
       PRESETS deliberately is NOT: it is a browser of saved looks, not a property the layer carries,
       so there is nothing on the source layer to copy. A toggle for it would be a dead switch. */
    { key: 'speed',     label: 'Speed' },
    { key: 'volume',    label: 'Volume' },
    { key: 'effects',   label: 'Effects' },
  ];
  /* The arithmetic behind the "Crop to canvas" button (queue 580), lifted out so the suite drives the
     REAL function rather than a copy of the formula — a copied formula keeps passing after the shipped
     one changes, which is a failure shape this repo already knows.
     Returns the LARGEST rect with the project's aspect ratio that fits inside the source, centred. It
     can only ever remove picture: whichever way round the two shapes are, one dimension is taken whole
     and the other is reduced, so nothing is stretched or invented. */
  FM.cropToCanvasRect = function (mw, mh, pw, ph) {
    const MW = (mw > 0) ? mw : 1, MH = (mh > 0) ? mh : 1;
    const ar = (pw > 0 && ph > 0) ? (pw / ph) : (MW / MH);
    let w = MW, h = MW / ar;
    if (h > MH) { h = MH; w = MH * ar; }
    w = Math.min(MW, Math.max(1, w));
    h = Math.min(MH, Math.max(1, h));
    return { x: (MW - w) / 2, y: (MH - h) / 2, w: w, h: h };
  };

  FM._styleCats = STYLE_CATS;   // read by the suite, which checks every key still resolves to an icon

  /* #1200: A CLIP TAKES A PASTED OR RESET SPEED AS THE SLIDER GIVES IT ONE: the same footage, so a new length, with its keyframes. The
   * number alone was assigned, so holding the Speed card and choosing Reset Speed on a 4 s video slowed to 50 % said 100 % and left
   * it 8 s long: the second half stood still on the last frame, in the preview and the MP4, and Paste look, which ticks Speed by
   * itself, did the same. A ramp is pasted as it always was, and in the other editor a clip's length belongs to its track, which has a
   * command of its own (the card's reset below uses it).
   * S71i: A GIF TOO, whose frames follow its speed; and A PICTURE, A SHAPE OR A TITLE when its speed is RESET: its slider stretches it and
   * its keyframes (queue 68), so Reset Speed left a title twice as long, moving at half speed, under a card that said 100 %. A
   * ramp never changed the length of anything but a clip, so its end does not either.
   * S71j: PASTE LOOK OFFERS ONE OF THOSE A SPEED ONLY WHEN SOMETHING ON IT MOVES (styleBlockedReason): keyframes, which stretch with it as
   * under its own slider, a title's animation or a behaviour. Where nothing moves it only grew longer, and a ramp no still thing can
   * follow: the number alone landed there, and the slider and the reset then counted from it. */
  const playsFootage = l => !!l && (l.type === 'video' || !!(FM.media.get(l.id) || {}).anim);
  const movesItself = l => FM.animatedProps(l).some(p => p !== l.speed) || !!FM.textHasAnim(l) || (Array.isArray(l.behaviors) && l.behaviors.some(b => b && b.enabled !== false));
  function retimeTo(layer, speed) {
    if (!layer || FM.isAnimated(speed)) return false;
    if (FM.editor && FM.editor.isSimple && FM.editor.isSimple()) return false;
    const sp = +speed;
    if (!(sp > 0) || !isFinite(sp)) return false;
    const film = layer.type === 'video', ramp = FM.isAnimated(layer.speed);
    if (!film && ramp) return false;
    if (!ramp && Math.abs(FM.speedAt(layer, layer.start) - sp) < 1e-9) return true;   // it plays at that speed already
    if (film) FM.resetClipSpeed(layer);
    if (!film || Math.abs(sp - 1) > 1e-9) FM.setClipSpeed(layer, sp);   // a GIF's way back to 1x too: resetClipSpeed would hold it to one round of its file
    if (FM.seekVideosToTime) FM.seekVideosToTime();
    return true;
  }

  // Apply the chosen style categories from a copied layer snapshot `src` onto `target`.
  function applyStyle(target, src, cats) {
    // #1200: before anything else is pasted: a new length scales the keyframes the clip already HAS, never the ones arriving below
    const retimed = !!(cats.speed && 'speed' in src && retimeTo(target, src.speed));
    // keyframe times are ABSOLUTE project time — pasted animation must be re-anchored from the
    // source clip's start to the target's, or it lands entirely outside the target's window
    const dt = (typeof src.start === 'number' && typeof target.start === 'number') ? (target.start - src.start) : 0;
    const shiftKfs = (v) => { if (v && typeof v === 'object') { if (Array.isArray(v.kf)) v.kf.forEach(k => { k.t += dt; }); Object.keys(v).forEach(k => shiftKfs(v[k])); } return v; };
    const clone = v => (v == null ? v : (dt ? shiftKfs(JSON.parse(JSON.stringify(v))) : JSON.parse(JSON.stringify(v))));
    if (cats.color) {
      // clone: fill/color can be KEYFRAME OBJECTS now — pasting onto several layers must not share one
      if (src.color != null) target.color = clone(src.color);
      if (src.fill != null) target.fill = clone(src.fill);
      if ('fillMode' in src) target.fillMode = src.fillMode;
      if ('fillOpacity' in src) target.fillOpacity = src.fillOpacity;
      if ('fillImage' in src) { if (src.fillImage) target.fillImage = src.fillImage; else delete target.fillImage; }
      ['fillImgX', 'fillImgY'].forEach(k => { if (k in src) target[k] = clone(src[k]); });   // the picture's pan travels with the picture
      if ('fillGradient' in src) target.fillGradient = clone(src.fillGradient);              // (carries the gradient's ox/oy)
      if ('colorGrade' in src) target.colorGrade = clone(src.colorGrade);
    }
    /* trimPath AND repeater PASTE TOO (#689). The category table above says this list "must match the
       card", and it had drifted: the Outline & Shadows card edits stroke, shadow, Trim Path and
       Repeater, while this pasted the first two and dropped the other two without a word. Measured
       through the real dialog — tick Outline & Shadows on a shape carrying all four and only half of
       it arrives. Assigned unconditionally, exactly as stroke and shadow already are: this category
       pastes the card wholesale, so a source with no repeater clears the target's, which is what the
       existing two do and what "paste this card" has always meant here. */
    if (cats.border) { target.stroke = clone(src.stroke); target.shadow = clone(src.shadow); target.trimPath = clone(src.trimPath); target.repeater = clone(src.repeater); }
    if (cats.blend) {
      target.blendMode = src.blendMode || 'normal';
      if (src.transform && 'opacity' in src.transform) target.transform.opacity = clone(src.transform.opacity);
    }
    if (cats.transform && src.transform) {
      /* POSITION NOW PASTES TOO, and this is a deliberate reversal — it is queue 380. Ezra: "Make sure
         paste style actually works, I just tried pasting style and only selected the position and scale
         and it didn't do anything."
         It was doing something, and nothing he could see. This branch used to restore the target's x, y
         and anchor after cloning the source's transform — "so Paste Style doesn't teleport the layer onto
         the source's spot" — while the tick he had to tick to reach it is labelled **Position / Scale**.
         Two layers at the same scale (which is to say, most layers) then changed by exactly nothing, and
         the toast said "Pasted style" over the top of it. A control that names a property and then refuses
         to paste it is the bug, not the teleport.
         The label cannot move instead: `transform` is the inspector CARD's own key, and queue 366/369 made
         the Paste Style list mirror the cards precisely so the two can never drift apart again. So the
         behaviour is what changes.
         OPACITY still stays behind, and that is not the same compromise: opacity belongs to the **Mixing**
         card, which is its own tick in this very list, so pasting it here would make one box quietly do
         another box's job. */
      const tr = target.transform, t = clone(src.transform);
      t.opacity = tr.opacity;
      target.transform = t;
    }
    if (cats.text && target.type === 'text' && src.type === 'text') {
      // captionBg IS ON THIS CARD (#689) — "Caption background" is a checkRow in buildTextExtras, and
      // this list is supposed to mirror the card. It was pasting the font, the slant and the spacing
      // and silently leaving the pill behind.
      ['fontFamily', 'fontSize', 'bold', 'italic', 'align', 'letterSpacing', 'lineHeight', 'textCurve', 'captionBg'].forEach(k => { if (k in src) target[k] = src[k]; });
      if ('textAnim' in src) target.textAnim = clone(src.textAnim);
      if (src.color != null) target.color = clone(src.color);   // may be a keyframe object
    }
    if (cats.speed) {
      // The Speed card's own properties. `speed` may be a KEYFRAME OBJECT (a ramp), so it is cloned
      // and re-anchored like every other animated value rather than assigned by reference.
      if ('speed' in src && !retimed) target.speed = clone(src.speed);
      if ('frameBlend' in src) target.frameBlend = src.frameBlend;
    }
    if (cats.volume) {
      // Volume is keyframable too; the fades are plain seconds. `muted` travels with it because a
      // pasted level of 1 onto a muted layer would otherwise read as "the paste did nothing".
      if ('volume' in src) target.volume = clone(src.volume);
      if ('muted' in src) target.muted = src.muted;
      /* bughunt3 #3: each fade with the span it is measured over (a split half's fadeInLead / fadeOutTail), so the pasted fade
         sounds as the source's does; a source with none clears the target's. */
      if ('fadeIn' in src) { target.fadeIn = src.fadeIn; if ('fadeInLead' in src) target.fadeInLead = src.fadeInLead; else delete target.fadeInLead; }
      if ('fadeOut' in src) { target.fadeOut = src.fadeOut; if ('fadeOutTail' in src) target.fadeOutTail = src.fadeOutTail; else delete target.fadeOutTail; }
    }
    if (cats.effects) {
      const fx = clone(src.effects) || [];
      /* #1108: fitted, not only asked about by type: a filter keeps the effects inside it that suit THIS layer, as the effect Paste button
         does (a text-only effect inside a copied filter landed on a shape, where it can never run) */
      target.effects = (FM.fxRegistry && FM.fxRegistry.fitToLayer) ? fx.map(f => FM.fxRegistry.fitToLayer(f, target)).filter(Boolean) : fx;
    }
  }

  /* ---- WHAT CAN ACTUALLY BE PASTED (queue 569) --------------------------------------------------
   * Ezra: *"Make sure the past look menu is always working and always representative of what can
   * actually be pasted"*. Both halves of that sentence turned out to be ONE fault, and it was not
   * cosmetic — MEASURED at v12.83 on a text layer copied onto a shape:
   *   · **Effects was offered as enabled AND pre-ticked while the clipboard held ZERO effects.**
   *     Pasting it ran `target.effects = []` and **silently deleted the target's blur and glow.**
   *     That is the "not always working" half: the default state of the dialog destroyed work, and
   *     the toast said "Pasted style" over the top of it.
   *   · **Volume was offered on two layers that have no audio at all.** Nothing to give, nothing to
   *     take, a slot spent saying so.
   * Only `textOnly` was ever checked, so seven of the eight tiles claimed to be pasteable
   * unconditionally. This asks the honest question instead: does the SOURCE carry this aspect, and can
   * the TARGET take it? A tile that answers no is disabled and SAYS WHY on its tooltip — the entry
   * called out that greying a tile "still takes a slot and says nothing about why".
   * ⚠️ Returns a REASON string when unavailable and `null` when fine, so the caller cannot accidentally
   * treat "no reason" as "not allowed" — a plain boolean here inverts silently. */
  function styleBlockedReason(cat, src, target) {
    const has = k => src && src[k] != null;
    switch (cat.key) {
      case 'text':
        // The original rule, kept: text properties are meaningless off a text layer, either end.
        if (src.type !== 'text') return 'The copied layer is not a text layer';
        if (target.type !== 'text') return 'This layer is not a text layer';
        return null;
      case 'color':
        if (!(has('color') || has('fill') || 'fillMode' in src || src.fillImage || src.fillGradient || src.colorGrade)) return 'The copied layer has no colouring to paste';
        return null;
      case 'border':
        if (!(src.stroke || src.shadow || src.trimPath || src.repeater)) return 'The copied layer has no outline, shadow, trim path or repeater';   // queue 737: the paste itself carries all four (see the Border branch of pasteStyle)
        return null;
      case 'transform':
        if (!src.transform) return 'The copied layer has no position or scale to paste';
        return null;
      case 'speed':
        if (!('speed' in src || 'frameBlend' in src)) return 'The copied layer has no speed setting';
        if (!playsFootage(target) && !movesItself(target)) return 'Nothing here moves or plays, so speed would change nothing';   // S71i, S71j
        if (!playsFootage(target) && FM.isAnimated(src.speed)) return 'The copied speed changes as it plays, and only a clip or a GIF can follow that';
        return null;
      case 'volume': {
        /* ⚠️ `'volume' in layer` IS NOT THE QUESTION and answering it that way is why this tile was
           always on — every layer carries a default volume, including a rectangle. The question is
           whether there is a SOUND, and FM.hasAudioTrack is the thing that knows. It answers
           true/false/null, and **null means "not probed yet", which the app elsewhere reads as YES** —
           so null must stay enabled here too, or a video whose track has not been sniffed yet would
           have its volume tile greyed out for no reason the user can see. */
        const aud = l => (FM.hasAudioTrack ? FM.hasAudioTrack(l) : (!!l && l.type === 'video'));
        if (aud(src) === false) return 'The copied layer has no sound';
        if (aud(target) === false) return 'This layer has no sound';
        return null;
      }
      case 'effects': {
        const fx = (src.effects || []);
        if (!fx.length) return 'The copied layer has no effects, so pasting this would only delete the ones here';
        if (FM.fxRegistry && FM.fxRegistry.fitToLayer && !fx.some(f => FM.fxRegistry.fitToLayer(f, target))) {
          return 'None of the copied effects work on this kind of layer';
        }
        return null;
      }
      default: return null;
    }
  }
  FM._styleBlockedReason = styleBlockedReason;   // the suite drives this directly

  /* #1255 P2 (1255-PICKS.md 3.2, the Paste look row: "P2 List with reasons: says why a category cannot be pasted; no thick
     white outlines; good in dark and light"; his words about 12:59: "The new paste look option is good ... The P2 one."; boards
     inspector/P2-{dark,light}-phone and P-REC-{dark,light}-desk). UNDER THE NEW LOOK ONLY: the same choice as the grid below,
     as a list. A sheet from the bottom on a phone (a dialog on a computer): Paste look, from what onto what, and All; a row for
     each look that can be pasted, its drawing, its name and a tickbox, all ticked to start; then, under "Can't paste onto" the
     layer, a greyed row for each one that cannot, with the reason under its name (the same reason the grid only kept in its
     tooltip); Cancel, and Paste with how many are ticked. Pasting is the grid's own: applyStyle with the ticked looks, one undo.
     Every name and reason is set as text, never markup (a layer's name is his). */
  function pasteLookList(target, src) {
    const overlay = el('div', 'ps-overlay ps2-overlay');
    const card = el('div', 'ps2');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Paste look');
    card.appendChild(el('div', 'ps2-grab'));
    const head = el('div', 'ps2-head'), words = el('div', 'ps2-words'), sub = el('div', 'ps2-sub');
    words.appendChild(el('div', 'ps2-title', 'Paste look'));
    sub.append('From ', el('b', null, src.name || 'the copied layer'), ' onto ', el('b', null, target.name || 'this layer'));
    words.appendChild(sub);
    const all = el('button', 'ps2-all', 'All'); all.type = 'button';
    head.append(words, all);
    card.appendChild(head);
    const list = el('div', 'ps2-list'), nope = el('div', 'ps2-list ps2-nope');
    const sel = {}, rows = [];
    STYLE_CATS.forEach(c => {
      const reason = styleBlockedReason(c, src, target);
      const ico = '<span class="ps2-ico">' + icoMulti(catIco(c.key, target) || '<circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="2"/>') + '</span>';
      sel[c.key] = !reason;
      if (reason) {
        const r = el('div', 'ps2-row dis');
        r.setAttribute('role', 'checkbox'); r.setAttribute('aria-checked', 'false'); r.setAttribute('aria-disabled', 'true');
        r.innerHTML = ico;
        const lb = el('span', 'ps2-lb', c.label);
        lb.appendChild(el('span', 'ps2-why', reason));
        r.append(lb, el('span', 'ps2-dash'));
        nope.appendChild(r);
        return;
      }
      const r = el('button', 'ps2-row on'); r.type = 'button';
      r.setAttribute('role', 'checkbox'); r.setAttribute('aria-checked', 'true');
      r.innerHTML = ico;
      r.append(el('span', 'ps2-lb', c.label), el('span', 'ps2-cb'));
      r.addEventListener('click', () => { sel[c.key] = !sel[c.key]; tick(r, sel[c.key]); counted(); });
      rows.push({ key: c.key, row: r });
      list.appendChild(r);
    });
    function tick(r, on) { r.classList.toggle('on', on); r.setAttribute('aria-checked', String(on)); }
    if (rows.length) card.appendChild(list);
    else card.appendChild(el('div', 'ps2-none', 'Nothing on this layer can take anything from the one you copied.'));
    if (nope.children.length) {
      const sec = el('div', 'ps2-sec');
      sec.textContent = 'Can’t paste onto ' + (target.name || 'this layer');
      card.append(sec, nope);
    }
    const foot = el('div', 'ps2-foot');
    const cancel = el('button', 'ps2-cancel', 'Cancel'), paste = el('button', 'ps2-paste'), n = el('span', 'ps2-n');
    cancel.type = 'button'; paste.type = 'button';
    paste.append('Paste ', n);
    function counted() {
      const k = rows.filter(x => sel[x.key]).length;
      n.textContent = String(k);
      all.textContent = rows.length && k === rows.length ? 'None' : 'All';
    }
    all.addEventListener('click', () => { const on = !rows.every(x => sel[x.key]); rows.forEach(x => { sel[x.key] = on; tick(x.row, on); }); counted(); });
    if (!rows.length) all.disabled = true;
    counted();
    const close = () => overlay.remove();
    cancel.addEventListener('click', close);
    paste.addEventListener('click', () => {
      const lay = FM.layerById(FM.scene, target.id) || target;   // re-fetched: the sheet can outlive the layer it opened on
      const chosen = Object.keys(sel).filter(k => sel[k]);
      if (!chosen.length) { close(); if (FM.toast) FM.toast('Nothing was ticked, so nothing was pasted'); return; }
      applyStyle(lay, src, sel);
      close();
      FM.requestRender(); FM.inspector.refresh(); if (FM.timeline) FM.timeline.rebuild(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.history) FM.history.commit();
      if (FM.toast) FM.toast(chosen.length === 1 ? ('Pasted ' + (STYLE_CATS.find(c => c.key === chosen[0]) || {}).label) : ('Pasted ' + chosen.length + ' style settings'));
    });
    foot.append(cancel, paste);
    card.appendChild(foot);
    overlay.appendChild(card);
    overlay.addEventListener('pointerdown', e => { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
  }

  // The picker popup: toggle which style aspects to paste, then Paste.
  FM.openPasteStyle = function (target) {
    document.querySelectorAll('.ps-overlay').forEach(o => o.remove());   // never stack overlays (#10)
    target = target || FM.selectedLayer(FM.scene);
    const src = (FM.clipboard && FM.clipboard[0] && FM.clipboard[0].snapshot) || null;
    if (!target) { if (FM.toast) FM.toast('Select a layer to paste onto'); return; }
    if (!src) { if (FM.toast) FM.toast('Copy a layer first, then Paste look'); return; }
    if (FM.newLook && FM.newLook.on && FM.newLook.on()) { pasteLookList(target, src); return; }   // #1255 P2, the new look only
    const overlay = el('div', 'ps-overlay');
    const card = el('div', 'ps-card');
    /* "Paste look" (queue 437) — the overlay's own title has to agree with the menu entry that opens
       it, or the app calls one action two names. Renamed with the menu, not after a bug report. */
    card.appendChild(el('div', 'ps-title', 'Paste look'));
    const grid = el('div', 'ps-grid');
    const sel = {};
    let live = 0;
    STYLE_CATS.forEach(c => {
      const reason = styleBlockedReason(c, src, target);
      const disabled = !!reason;
      sel[c.key] = !disabled;
      if (!disabled) live++;
      const b = el('button', 'ps-cat' + (disabled ? ' dis' : ' on'));
      /* The tooltip is the only place the dialog can explain ITSELF. When the tile is live it names
         the aspect; when it is dead it says why, which is what the entry asked for. */
      b.title = disabled ? (c.label + ': ' + reason) : c.label;
      b.disabled = disabled;
      // Volume is the one glyph that depends on the layer, and the honest layer to ask is the one
      // being pasted ONTO — the tile describes what this paste will do to the target.
      b.innerHTML = icoMulti(catIco(c.key, target) || '<circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="2"/>');
      /* ⚠️ LABELLED, because the grid it mirrors is labelled (queue 569). His shot put eight UNNAMED
         icon tiles directly above the inspector's eight NAMED cards, and the entry is blunt that the
         mismatch "is most of why it is hard to tell what it offers". textContent, never innerHTML —
         these strings are ours today, but this is the layer-styling path and it must stay safe if a
         category label ever comes from a preset name. */
      const cap = el('span', 'ps-cat-cap');
      cap.textContent = c.label;
      b.appendChild(cap);
      if (!disabled) b.addEventListener('click', () => { sel[c.key] = !sel[c.key]; b.classList.toggle('on', sel[c.key]); });
      grid.appendChild(b);
    });
    card.appendChild(grid);
    /* An all-dead grid is a dialog that cannot do anything, and eight grey squares do not say so.
       This is the honest end of "always representative": if there is nothing to paste, say it. */
    if (!live) card.appendChild(el('div', 'ps-none', 'Nothing on this layer can take anything from the one you copied.'));
    const foot = el('div', 'ps-foot');
    const cancel = el('button', 'ps-cancel', 'Cancel');
    const paste = el('button', 'ps-paste', 'Paste');
    const close = () => overlay.remove();
    cancel.addEventListener('click', close);
    paste.addEventListener('click', () => {
      /* ⚠️ NOT NAMED `live` — that is the tile counter above, and shadowing it here is how a rename
         turns into a silent bug. This is the layer, re-fetched because the dialog can outlive it. */
      const lay = FM.layerById(FM.scene, target.id) || target;
      const chosen = Object.keys(sel).filter(k => sel[k]);
      if (!chosen.length) { close(); if (FM.toast) FM.toast('Nothing was ticked, so nothing was pasted'); return; }
      applyStyle(lay, src, sel);
      close();
      FM.requestRender(); FM.inspector.refresh(); if (FM.timeline) FM.timeline.rebuild(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.history) FM.history.commit();
      /* "Pasted style" fired even when every box was unticked and nothing had happened — the same
         shape of lie as the effects wipe, in the other direction. Name what actually moved. */
      if (FM.toast) FM.toast(chosen.length === 1 ? ('Pasted ' + (STYLE_CATS.find(c => c.key === chosen[0]) || {}).label) : ('Pasted ' + chosen.length + ' style settings'));
    });
    foot.append(cancel, paste);
    card.appendChild(foot);
    overlay.appendChild(card);
    overlay.addEventListener('pointerdown', e => { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
  };

  // Clip-action quick-row (matches [the reference app]'s selected-layer panel):
  // speed/timing · split · trim-start-to-playhead · trim-end-to-playhead · mute.
  // What the clip-action row was last BUILT for. Null until a row exists, so syncPlayhead can't fire
  // before there is anything to keep in sync. Everything that changes which buttons appear (or which
  // way their arrows point) has to be in this signature, or the row goes stale mid-scrub.
  let quickSideSig = null;
  let lastNavSig = null;   // layer+view the panel is currently scrolled for (see refresh)
  let pageDrawn = '';      // #1381 (3): the page on show, by name (pageSig, below); '' with none
  let bandKept = null;     // queue 980: Full's scroll where Simple's band took its place, for that clip and view (see refresh)
  /* #912 clause 4 — "Any static menu that's doesnt have any animation when u open it up give it one."
     refresh() rebuilds the whole panel on EVERY edit (a slider drag is dozens a second), so an entrance
     cannot live on a class the builders always add — it would replay under his finger. Both of these
     say what CHANGED instead, and is spent by exactly one rebuild: `pendingReveal` is set by the one control
     that just opened something inline (a blend group, a tile's rows) and names what to drop in. */
  let pendingReveal = null;
  /* #1243 F8 — REVERSES #912's DRILL-IN FOR THE LAYER PANEL. His words: "get rid of the animation that's like a black
     swipe… whenever you… open up any menu in… the settings… when you tap on a layer… effects and speed… don't have that
     little wipe effect." #912 revealed a new level (a category, ‹ back to the grid, an easing curve) and a tab's panes with
     the options rails' clip-path wipe (sb-panel-in); they now simply appear, with no class and no record of where the panel
     was. A tile's rows and an opened blend group still drop in (insp-drop-in, a drop, not a wipe). The same panel draws
     the other editor's More / Style panel for an item, so the wipe is gone there too — his words cover any layer menu. */
  function animateNav(root) {
    const rv = pendingReveal; pendingReveal = null;
    if (!rv) return;
    if (rv.sel) {   // one element that just opened (the accordion keeps at most one of each)
      const el0 = root.querySelector(rv.sel);
      if (el0) el0.classList.add('insp-drop-in');
    } else if (rv.sub) {   // a tile switched on: its heading and every row under it, up to the next heading
      const head = [].slice.call(root.querySelectorAll('.bs-sub')).filter(h => h.textContent === rv.sub)[0];
      for (let n = head; n && (n === head || !n.classList.contains('bs-sub')); n = n.nextElementSibling) n.classList.add('insp-drop-in');
    }
  }
  /* #1381 (3): WHICH PAGE IS UP, in one string, so the phone's sheet can tell the same page drawn again (a choice, an undo: it keeps its place) from
     another one (js/mobile.js, FM.inspector.refresh there): the layer, its category, a curve open over it, the pages a category has inside it
     (Effects' tab and the effect that is open, the camera's, Outline & Shadows'). */
  function pageSig(layer) {
    const open = view === 'effects' ? [].map.call(root.querySelectorAll('.fx-row'), (r, i) => r.classList.contains('fx-open') ? i : -1).filter(i => i >= 0) : [];
    const part = view === 'effects' ? fxTabFor(layer) + ':' + open.join() : view === 'cameraopts' ? (FM._camTab || '') + (FM._camHelp ? '?' : '') : view === 'border' ? (FM._bsPage || '') : '';
    return [layer.id, view, part, root.querySelector('.es-inline') ? 'curve' : ''].join('/');
  }
  function homeRowSig() {
    const ids = FM.selectionIds ? FM.selectionIds() : [];
    if (ids.length >= 2) {
      const layers = ids.map(id => FM.layerById(FM.scene, id)).filter(Boolean);
      if (!layers.length) return 'multi:0';
      const onAny = layers.some(l => FM.time > l.start + 1e-4 && FM.time < l.start + l.duration - 1e-4);
      const first = Math.min.apply(null, layers.map(l => l.start));
      return 'multi:' + ids.length + ':' + (onAny ? 1 : 0) + ':' + (FM.time >= first ? 'r' : 'l');
    }
    const l = FM.selectedLayer(FM.scene);
    return l ? l.id + ':' + (FM.clipPlayheadSide ? FM.clipPlayheadSide(l) : 0) : null;
  }
  /* ---- TEXT TO VOICE (queue 392) -----------------------------------------------------------------
   * The button he drew, and the menu behind it. Everything user-supplied here goes in through
   * textContent — the layer's own words are displayed back to him, and voice names come from the
   * platform, so neither may be interpolated into markup.
   */


  function quickRow(layer) {
    const row = el('div', 'quick-row');
    function qbtn(title, icon, opts, fn) {
      opts = opts || {};
      const b = el('button', 'qr-btn' + (opts.on ? ' on' : '') + (opts.disabled ? ' disabled' : '') + (opts.cls ? ' ' + opts.cls : ''));
      /* `opts.html` is raw inner-SVG for the few icons that cannot be one stroked path — see the
         move/extend pair below, whose whole point is that one is FILLED and one is not. */
      b.title = title;
      b.innerHTML = opts.html
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + opts.html + '</svg>'
        : svgIcon(icon);
      if (opts.disabled) b.disabled = true; else b.addEventListener('click', fn);
      return b;
    }
    const onClip = FM.time > layer.start + 1e-4 && FM.time < layer.start + layer.duration - 1e-4;   // playhead inside the clip
    // [the reference app]'s media row order: Speed | trim-in | trim-out | Volume. Split keeps a slot between the
    // trims ([the reference app] parks split in its timeline bar; we keep it here so it stays one tap away).
    // …except Speed and Volume are CARDS now, on every layer kind (queue 45). Ezra, with two
    // screenshots: "some layers look like the first image with the button option layout and some look
    // like the second image. I want them both to look like the second image." A video was the odd one
    // out — it hid the two controls a shape showed as cards 5 and 6, in an icon strip a shape didn't
    // have. So the strip is now the same three buttons everywhere: trim-in · split · trim-out.
    // THE MIDDLE THREE SWAP WITH THE PLAYHEAD ([the reference app]). Parked outside the clip, trim-start,
    // split and trim-end are three buttons that can't do anything — so out there they become the two
    // that can: slide the clip to the playhead, or stretch its near edge out to meet it. The icons
    // point the way the clip will actually travel, which is the only thing that tells you, before you
    // press, whether you're about to pull it left or push it right.
    const side = FM.clipPlayheadSide ? FM.clipPlayheadSide(layer) : 0;
    quickSideSig = homeRowSig();   // what this row was built for — syncPlayhead rebuilds when it stops matching
    if (side) {
      const right = side > 0;   // playhead is PAST the clip → everything moves/grows rightwards
      /* These two are ALSO rendered beside the playhead on the timeline (#tl-nudge, v5.01) — Ezra
       * moved them there because that is where your hand already is while you drag. They are hidden
       * here on desktop by CSS rather than removed, so the phone (whose timeline is too narrow for a
       * floating pair, and whose layout is off-limits) keeps them exactly where they have always
       * been. One home per platform, never two at once. */
      /* THE SAME PAIR THE DESKTOP ALREADY FIXED (queue 338). Ezra: *"The two extend icons are too
         similar, you fixed on of now fix on mobile"* — and he is right about the history. Queue 235 was
         this identical complaint about the floating DESKTOP pair (*"at first glance, I cannot tell a
         fucking difference"*), it was solved there, and the phone copy was left on the old drawings. The
         two differed only in whether the box was closed or open at one end: about four pixels of ink at
         this size, on two buttons that sit side by side.
         So the desktop's answer is copied rather than a third pair of glyphs invented — FILL versus
         OUTLINE, the strongest cue available this small, with the arrowheads reinforcing it:
           MOVE   solid block + DOUBLE chevron — the whole clip picks up and travels to the line.
           EXTEND outlined block open at the near edge + a DASHED span + one arrow — that edge is pulled
                  out to the line, and the dashes are the new material.
         Kept identical to js/timeline.js:3025 so the two homes for one action cannot drift apart. */
      const mv = qbtn(right ? 'Move clip right to the playhead' : 'Move clip left to the playhead', '',
        { html: right
          ? '<path d="M3.5 8.5h8.5v7H3.5z" fill="currentColor" stroke="none"/><path d="M14 10l2 2-2 2M17 10l2 2-2 2"/><path d="M21 4.5v15"/>'
          : '<path d="M12 8.5h8.5v7H12z" fill="currentColor" stroke="none"/><path d="M10 10l-2 2 2 2M7 10l-2 2 2 2"/><path d="M3 4.5v15"/>' },
        () => { toPlayhead('move'); });   // queue 914.1: the key's own body — lock check, commit and all (in Simple, a clip of the row: Simple's reorder, see toPlayhead)
      mv.classList.add('qr-nudge');
      row.appendChild(mv);
      // open-ended box = that edge stretches; closed box above = the whole clip travels
      const ex = qbtn(right ? 'Extend the end of the clip to the playhead' : 'Extend the start of the clip to the playhead', '',
        { html: right
          ? '<path d="M12 8.5H3.5v7H12"/><path d="M12.5 12h6" stroke-dasharray="2 2"/><path d="M17 10l2 2-2 2"/><path d="M21 4.5v15"/>'
          : '<path d="M12 8.5h8.5v7H12"/><path d="M11.5 12h-6" stroke-dasharray="2 2"/><path d="M7 10l-2 2 2 2"/><path d="M3 4.5v15"/>' },
        () => { toPlayhead('extend'); });   // …which also says "No more source to extend into" (in Simple, a clip of the row: Simple's grip trim, see toPlayhead)
      ex.classList.add('qr-nudge');
      row.appendChild(ex);
    } else {
      /* ⚠️ queue 914.1: THESE THREE ARE THE A / S / D BODIES (js/timeline.js clipOpAction), not copies of them.
         The copies that lived here missed every fix the keys got — the lock check (816), the cues riding with
         the head (817), the effect clock (823), a ramp measured before the head moves and a reversed clip's
         tail (both 914) — so on the phone, where these ARE the keys, all five were still broken. Disabled state
         is evaluated at BUILD but the panel does not rebuild on scrub, so the buttons stay live and the body
         re-checks the CURRENT playhead (clipCutTargets). */
      row.appendChild(qbtn('Trim start to playhead', 'M6 4v16M6 4h4M6 20h4M14 4v16', { cls: 'qr-trim' }, () => { toPlayhead('trimStart'); }));
      row.appendChild(qbtn('Split at playhead', 'M12 3v18M16 8l4 4-4 4M8 8l-4 4 4 4', { cls: 'qr-trim' }, () => { FM.timeline.clipOp('split'); }));
      row.appendChild(qbtn('Trim end to playhead', 'M18 4v16M18 4h-4M18 20h-4M10 4v16', { cls: 'qr-trim' }, () => { toPlayhead('trimEnd'); }));
    }
    return row;
  }
  /* SU1 #6, THE GAP HALF (queue 980; the first-user audit at 380×800, hunt/simple-firstuser D8 A): in Simple, More opens THIS
     panel, and its Trim end to playhead left a black gap where Simple "never makes gaps" — 2.5 s and 1.5 s in his two tries.
     The button ran Full's D body (js/timeline.js clipTrimEnd), which shortens the clip where it stands and moves nothing after
     it. In Simple, for ONE selected clip of the clip row, the two trims are Simple's own A / D instead (FM.spine.cmd.trimHead /
     trimTail, js/spine-edit.js — the commands the keys and the grips already use): the row closes up behind the cut, it is one
     undo step, and a locked or too-short clip refuses with Simple's own line. An overlay, a title or a sound has no row to
     close, so it keeps the plain trim, as its A / D keys do (js/editor-mode.js onKey). Full is exactly today's: isSimple() is
     false whenever Simple is not on screen (DESIGN §0.4).
     …AND THE PAIR THE ROW SWAPS IN WHEN THE PLAYHEAD IS OFF THE CLIP (SU1 #6 follow-up, the PM's call 12 Oct: "Gaps close up by
     themselves" is Simple's promise). Move to the playhead slid the clip so its near edge met the line (FM.moveClipTo), and Extend
     stretched that edge out to it (FM.extendClipTo) — on a clip of the row, a gap behind and an overlap ahead every time, the
     same rows DESIGN §8.5 says must go through the runner or be hidden. Both route cleanly, so neither is hidden:
       EXTEND is the grip trim a finger makes when it drags that edge to the line (js/simple-timeline.js passes the grip's time
         to these same two commands): playhead past the clip → trimTail(id, t), the clip grows to end at t and the row after it
         moves along; playhead before it → trimHead(id, t), the clip grows by that much at its head (earlier footage, its slot
         kept) and the row after it moves along. No more footage refuses with Simple's own line.
       MOVE is the reorder (FM.spine.cmd.moveTo, Move earlier / later's and the drag's planReorder) to the cut NEAREST the
         playhead (S.insertIndexAt, the rule Clips › After Clip N uses): the clip's near edge lands on the cut closest to where
         Full would have put it. Where that cut is the clip's own, it is "already there" and nothing moves.
     A playhead that drifted inside the clip since the row was drawn says Nothing changed, rather than trimming by surprise. */
  function toPlayhead(name) {
    const S = FM.spine, ids = FM.selectionIds ? FM.selectionIds() : [];
    if (!(FM.editor && FM.editor.isSimple && FM.editor.isSimple() && S && S.cmd && S.read && ids.length === 1)) return FM.timeline.clipOp(name);
    const R = S.read(FM.scene), id = ids[0];
    if (!R.isMain(id)) return FM.timeline.clipOp(name);
    if (name === 'trimEnd') return S.cmd.trimTail(id);
    if (name === 'trimStart') return S.cmd.trimHead(id);
    const L = FM.layerById(FM.scene, id), t = FM.time || 0, side = FM.clipPlayheadSide ? FM.clipPlayheadSide(L, t) : 0;
    if (!side || !L) { S.say('nothingChanged'); return false; }
    if (name === 'extend') return side > 0 ? S.cmd.trimTail(id, t) : S.cmd.trimHead(id, t);
    if (name === 'move' && S.cmd.moveTo && S.insertIndexAt) return S.cmd.moveTo(id, S.insertIndexAt(R, t));
    return FM.timeline.clipOp(name);
  }

  // Multi-select bar: Group leads; then trim/split/delete acting on EVERY selected clip; then
  // TIMELINE alignment — moves clips in time only (canvas position untouched), keyframes ride along.
  // (The old canvas align/distribute buttons lived here — Ezra: gone, this is about the timeline.)
  function alignRow() {
    const ids = FM.selectionIds();
    const n = ids.length;
    const layers = ids.map(id => FM.layerById(FM.scene, id)).filter(Boolean);
    const rowOrder = FM.scene.layers.filter(l => ids.indexOf(l.id) >= 0);   // top→bottom as shown in the timeline
    const wrap = el('div', 'align-row');
    // NO Group button and NO bin here (Ezra): both already sit in the top bar the moment a second
    // layer is selected, and a big "Group 3 layers" banner plus a red bin pushed the actual property
    // cards — Effects, Blending, Move & Transform — down below the fold. What is left is the two
    // things that have nowhere else to live: the clip actions and the timeline alignment.
    const done = () => { FM.requestRender(); if (FM.timeline) FM.timeline.rebuild(); FM.inspector.refresh(); if (FM.history) FM.history.commit(); };
    // move a clip in time: keyframes are absolute, so they must ride along (same rule as clip-drag v3.01)
    /* bughunt2 #3: A LOCKED CLIP IS NOT A TARGET HERE EITHER (queue 816's rule, which clipOp applies at timeline.js
       clipToolTargets). Start together / Chain / End together moved a clip he had locked precisely so nothing would
       retime it. So the alignment is worked out over the UNLOCKED clips only — exactly as the Move button's block is —
       and setStart refuses a locked one outright as well.
       …AND A GROUP BAR CARRIES ITS MEMBERS, as FM.moveClipTo does: the bar alone moved and the layers inside it stayed
       behind. A member rides with the NEAREST selected group above it, unless it is selected itself (then it takes its
       own target) or locked (then it stays put, as moveClipTo leaves it). */
    const movable = layers.filter(l => !l.locked), movableRows = rowOrder.filter(l => !l.locked);
    const sayAllLocked = () => { if (FM.toast) FM.toast('Those clips are locked', 1600); };   // the words timeline.js sayLocked uses for a selection
    const selSet = new Set(movable.map(l => l.id));
    const nearestSelected = (m) => {
      let p = m.parent;
      for (let i = 0; p && i < 64; i++) { if (selSet.has(p)) return p; const pl = FM.layerById(FM.scene, p); p = pl ? pl.parent : null; }
      return null;
    };
    const setStart = (l, ns) => {
      if (!l || l.locked) return;
      const d = ns - l.start; if (!d) return;
      l.start = ns; if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(l, d);   // the clip itself lands EXACTLY on ns, as before
      if (l.type === 'group' && FM.groupDescendants) FM.groupDescendants(l.id).forEach(m => {
        if (!m || m.locked || selSet.has(m.id) || nearestSelected(m) !== l.id) return;
        m.start += d; if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(m, d);
      });
    };

    /* ---- clip actions on the whole selection (bottom-left) ----
     * PHONE ONLY from v7.74 (queue 169). Ezra: "in the left massive area where its currently got the
     * six small buttons, just get rid of the buttons that are near the play head and then with the
     * align buttons just make them big and fill up the whole section."
     * These three ARE the buttons near the playhead — #tl-trim / #tl-nudge float over the ruler on
     * desktop — and as of v7.74 those act on the whole selection rather than on the primary layer, so
     * removing this copy loses nothing. Wrapped in one element so the LABEL leaves with the buttons;
     * hiding the buttons alone would strand an "Edit 3 clips" heading over an empty gap. The single-
     * clip row next door was already handled this way (.qr-trim / .qr-nudge, styles.css). */
    const acts = el('div', 'align-clipacts');
    acts.appendChild(el('div', 'align-label', 'Edit ' + n + ' clips'));
    const bar = el('div', 'quick-row');
    /* `opts.html` is the same raw inner-SVG hatch qbtn carries, and for the same reason: svgIcon() hard-codes
       fill="none" on a single path, so a FILLED shape cannot be expressed through it — and fill-vs-outline is
       the entire point of the move/extend pair (queue 338). Without this the multi-clip row could only ever
       redraw one outlined box as a slightly different outlined box, which is the complaint. */
    function ab(title, icon, opts, fn) {
      const b = el('button', 'qr-btn' + (opts.danger ? ' qr-danger' : ''));
      b.title = title;
      b.innerHTML = opts.html
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + opts.html + '</svg>'
        : svgIcon(icon);
      /* #1255 FS1 ("Today's sheet with named buttons"): each one carries its NAME as the align row's buttons do, in a .qr-cap,
         which today's styles.css hides (.qr-cap is display: none, and this whole row is on the phone only); the new look shows it. */
      if (opts.cap) b.appendChild(el('span', 'qr-cap', opts.cap));
      if (opts.disabled) b.disabled = true;
      b.addEventListener('click', fn);
      bar.appendChild(b);
    }
    const inside = l => FM.time > l.start + 1e-4 && FM.time < l.start + l.duration - 1e-4;
    const onAny = layers.some(inside);
    quickSideSig = homeRowSig();   // this bar swaps with the playhead too — keep syncPlayhead watching it
    // Same swap the single-clip row makes ([the reference app]): with the playhead over NONE of the selected
    // clips, trim and split are three dead buttons, so the whole set gets move / extend instead.
    if (!onAny) {
      // MOVE moves the selection as a BLOCK — the earliest clip lands on the playhead and every other
      // one keeps its offset from it. Snapping them all to the same start would destroy the timing you
      // built between them, which is the opposite of what a multi-select is for.
      // The SELECTION's near edge meets the playhead, exactly as a single clip's does — past the whole
      // selection it's the last END that travels, otherwise the first start. Anchoring on the first
      // start from the right threw the whole group forward by the selection's own length.
      const groupShift = () => {
        const firstStart = Math.min.apply(null, layers.map(l => l.start));
        const lastEnd = Math.max.apply(null, layers.map(l => l.start + l.duration));
        return FM.time - (FM.time >= lastEnd ? lastEnd : firstStart);
      };
      const right = groupShift() > 0;
      ab(right ? 'Move all ' + n + ' clips right to the playhead' : 'Move all ' + n + ' clips left to the playhead',
        /* SAME DRAWINGS AS THE SINGLE-CLIP PAIR (queue 338, finished 22 Aug). v9.86 redrew that pair —
           filled block vs outlined block — and left THIS one carrying the exact art the complaint was
           about: `M4 8h9v8H4z` against `M12 8H4v8h8`, a closed box beside the same box open at one edge.
           js/timeline.js's queue-235 comment names that very pair and measures the difference at "about
           four pixels at 15px", which is his *"couple of pixels of ink"* verbatim. Two fixes for one
           complaint, one of them never applied — found by re-auditing closed requests. */
        '', { cap: 'Move all', html: right
          ? '<path d="M3.5 8.5h8.5v7H3.5z" fill="currentColor" stroke="none"/><path d="M14 10l2 2-2 2M17 10l2 2-2 2"/><path d="M21 4.5v15"/>'
          : '<path d="M20.5 8.5H12v7h8.5z" fill="currentColor" stroke="none"/><path d="M10 10l-2 2 2 2M7 10l-2 2 2 2"/><path d="M3 4.5v15"/>' },
        () => { FM.timeline.clipOp('move'); });   // queue 914.1: the D/A key's body — the block shift, minus any LOCKED clip
      // EXTEND is per-clip: each one's nearest edge reaches the playhead, so clips on either side of it
      // grow toward it from their own direction and they all end up meeting there.
      ab('Extend all ' + n + ' clips to the playhead', '', { cap: 'Extend all', html:
        '<path d="M12 8.5H3.5v7H12"/><path d="M12.5 12h6" stroke-dasharray="2 2"/><path d="M17 10l2 2-2 2"/><path d="M21 4.5v15"/>' },
        () => { FM.timeline.clipOp('extend'); });
    } else {
    /* queue 914.1: the same three bodies as the single-clip row and the A / S / D keys (js/timeline.js
       clipOpAction) — each already acts on every selected clip the playhead is inside, skips a LOCKED one, and
       splits the lot as one undo step (queue 823). The private copies here had none of that. */
    ab('Trim starts to playhead', 'M6 4v16M6 4h4M6 20h4M14 4v16', { disabled: !onAny, cap: 'Trim starts' }, () => { FM.timeline.clipOp('trimStart'); });
    ab('Split all at playhead', 'M12 3v18M16 8l4 4-4 4M8 8l-4 4 4 4', { disabled: !onAny, cap: 'Split all' }, () => { FM.timeline.clipOp('split'); });
    ab('Trim ends to playhead', 'M18 4v16M18 4h-4M18 20h-4M10 4v16', { disabled: !onAny, cap: 'Trim ends' }, () => { FM.timeline.clipOp('trimEnd'); });
    }
    acts.appendChild(bar);
    wrap.appendChild(acts);

    /* THE GROUPING ROW IS GONE FROM THIS SHEET (queue 436). It shipped here at v10.66 on a measurement
       that said the phone header was full; Ezra's answer was that the header is where he wanted it —
       *"I wanted the ability to group every layer selected in the top right with an icon for the two
       options, not in the bottom menu"* — and the re-measurement agreed there was room (49.5px spare at
       380px with four layers selected). Both buttons live in the top bar now, on both layouts, so this
       row would be a third door to the same two actions rather than the only one. */

    /* ---- timeline alignment (bottom-right): time only, never canvas position ----
     * "with the align buttons just make them big and fill up the whole section" — the .align-big class
     * is what styles.css hangs that on, desktop only. It is worth being precise about what "the whole
     * section" is here: with a multi-selection this panel holds NOTHING else. Measured at 1440x900
     * with three clips selected, before this change: 168px of content in a 580px panel, the other
     * 412px empty. That is the "left massive area" in his message. */
    const alg = el('div', 'align-big');
    alg.appendChild(el('div', 'align-label', 'Align on timeline'));
    const tbar = el('div', 'quick-row');
    /* Each one gains a NAME on desktop (`.qr-cap`, hidden by CSS on the phone, where the row stays a
       compact icon strip). Three unlabelled icons in a 36px row can be a toolbar; three of them grown
       to fill half a panel cannot — at that size an icon with no word beside it just looks like an
       unfinished button, and "start together" vs "end together" is exactly the pair a mirrored glyph
       fails to distinguish. The full sentence stays on the title, so nothing is lost. */
    function tb(title, cap, icon, fn, parent) {
      const b = el('button', 'qr-btn'); b.title = title;
      b.innerHTML = svgIcon(icon) + '<span class="qr-cap"></span>';
      b.querySelector('.qr-cap').textContent = cap;   // textContent, never interpolated into the HTML above
      b.addEventListener('click', fn); (parent || tbar).appendChild(b);
    }
    tb('Start together: all clips begin at the same time', 'Start together', 'M5 4v16M9 7h10M9 12h7M9 17h11', () => {
      if (!movable.length) { sayAllLocked(); return; }
      const s0 = Math.min.apply(null, movable.map(l => l.start));
      movable.forEach(l => setStart(l, s0));
      done();
    });
    /* TWO STAIRCASES, NOT ONE (queue 465). Ezra, with the button scribbled over and a line drawn down
       its middle: *"Split this button into two, one stairs down and one stairs up."*
       The icon `M3 6h6 M9 12h6 M15 18h6` is three strokes descending to the right — stairs going DOWN —
       and the action chains the clips in ROW ORDER, so the top row goes first and each next one starts
       later: the picture and the behaviour already agreed. What was missing is the other direction.
       Up is the same action from the bottom row: the LAST row starts first and the chain climbs. Not a
       reversal of the clips themselves, which would reorder his layers — only of which end the chain
       starts from, so the stack is untouched and just the timings differ.
       Kept as two separate buttons rather than one that toggles: a toggle would have to say which way it
       is currently pointing, and a button whose meaning depends on a state you cannot see is the thing
       the "start together / end together" pair either side of it deliberately avoids. */
    /* The two of them share ONE row on desktop (.align-chainpair), where the others take a row each.
       Not decoration — a measurement: this panel is a 264px band in Studio, so a fourth full-width row
       took every button from 48px down to 34px, thinner than the phone's own 36px strip and the exact
       "make them big" complaint from queue 169 coming back by a different door. Side by side they cost
       one row between them and everything stays 48px. It also happens to say the true thing about them,
       that they are one control split down the middle, which is how he described it.
       `display: contents` on the phone, so the compact icon strip is laid out exactly as before. */
    const chain = el('div', 'align-chainpair');
    tb('One after another, down: the top clip starts first and each next one follows', 'Chain down', 'M3 6h6M9 12h6M15 18h6', () => {
      if (!movable.length) { sayAllLocked(); return; }
      let t = Math.min.apply(null, movable.map(l => l.start));
      movableRows.forEach(l => { setStart(l, t); t += l.duration; });
      done();
    }, chain);
    tb('One after another, up: the bottom clip starts first and the chain climbs', 'Chain up', 'M3 18h6M9 12h6M15 6h6', () => {
      if (!movable.length) { sayAllLocked(); return; }
      let t = Math.min.apply(null, movable.map(l => l.start));
      movableRows.slice().reverse().forEach(l => { setStart(l, t); t += l.duration; });
      done();
    }, chain);
    tbar.appendChild(chain);
    tb('End together: all clips finish at the same time', 'End together', 'M19 4v16M5 7h10M8 12h7M4 17h11', () => {
      if (!movable.length) { sayAllLocked(); return; }
      const e0 = Math.max.apply(null, movable.map(l => l.start + l.duration));
      movable.forEach(l => setStart(l, e0 - l.duration));
      done();
    });
    alg.appendChild(tbar);
    wrap.appendChild(alg);
    return wrap;
  }

  // masks live INSIDE the Effects card now (Ezra: not their own section) — no per-card gate needed
  // mp3/wav ride the video path with a 0×0 picture — that missing picture is what makes every visual
  // category meaningless on them.
  function isAudioOnly(layer) {
    if (!layer || layer.type !== 'video') return false;
    const m = FM.media.get(layer.id);
    return !!m && (!m.width || !m.height);
  }
  function catsFor(layer) {
    const out = catsForBase(layer);
    // Camera Options is whitelisted onto the camera. Every OTHER branch below builds its list by
    // blacklist, so a new category leaks into all of them unless it is taken back out here — which is
    // exactly what happened: the card turned up on shapes, text, media and groups.
    const isText = layer && (layer.type === 'text' || layer.type === 'caption');
    return out
      .filter(c => c.key !== 'cameraopts' || (layer && layer.type === 'camera'))
      .filter(c => c.key !== 'captions' || isText);   // same blacklist trap the camera card fell into
  }
  function catsForBase(layer) {   // a camera only pans/zooms/rotates — hide categories that can't apply
    if (layer.type === 'camera') return CATEGORIES.filter(c => c.key === 'transform' || c.key === 'cameraopts');
    // Groups composite as a flattened unit whenever they carry a look of their own, so effects,
    // blending/opacity and presets all act on the whole group — plus the door into its own timeline.
    if (layer.type === 'group') return CATEGORIES.filter(c => ['color', 'border', 'blend', 'transform', 'editgroup', 'presets', 'effects'].indexOf(c.key) >= 0);
    // Nulls/adjustments never rasterize their own pixels — a fill or border card would be a dead end.
    if (layer.type === 'null' || layer.type === 'adjustment') return CATEGORIES.filter(c => ['blend', 'transform', 'presets', 'effects'].indexOf(c.key) >= 0);   // adjustment reaches masks (= a LOCAL grade) inside its Effects card
    // Video: the SAME nine cards a shape gets (queue 45). Speed and Volume used to be hidden here and
    // parked in the icon strip instead, which is the entire difference Ezra photographed between the
    // two layouts. There's still no catch-all Element card — media's element card IS Edit Shape.
    if (layer.type === 'video') {
      const audioOnly = isAudioOnly(layer);
      // A SONG keeps its short list. Every visual category is a dead end on a 0×0 layer — there is
      // nothing to colour, size, move or blend (Ezra: "get rid of the effects menu for audios because
      // none of the effects will do anything"), and Presets is visual too (layer styles and effect
      // looks). Effects IS on the list now, because the audio stack lives behind it since queue 45 —
      // it opens straight onto the audio side, with the visual side greyed (see fxTabFor).
      if (audioOnly) return CATEGORIES.filter(c => ['speed', 'volume', 'effects'].indexOf(c.key) >= 0);
      return CATEGORIES.filter(c => c.key !== 'editgroup');
    }
    /* shape / text / image DROP Volume entirely (queue 370). Ezra, with a phone shot of a text layer:
       "In the text edit menu just get rid of the volume button so the effects button can fit."
       It used to be included and merely greyed, and he is right that this costs real space: ten cards lay
       out 3+3+3+1, so Effects — the card he uses most — was orphaned alone on a fourth row while a card
       that can NEVER do anything on a silent layer held its place. Nine is a clean 3x3.
       DONE FOR ALL THREE, not just the text layer he photographed: shape and image are equally silent and
       showed the same dead card, and fixing only the type in the screenshot is how this comes back as a
       second report a week later.
       Speed STAYS — it used to be greyed here too, but since v6.39 it re-times the clip and stretches its
       keyframes, so it genuinely works on these (see viewAllowed). Audio and video keep Volume. */
    if (['shape', 'text', 'image'].indexOf(layer.type) >= 0) return CATEGORIES.filter(c => c.key !== 'editgroup' && c.key !== 'volume');
    // …and everything else (group, null, camera) keeps Speed for the same reason, losing only Volume.
    return CATEGORIES.filter(c => c.key !== 'volume' && c.key !== 'editgroup');
  }
  /* OPEN STROKES — a line, an arc, a spiral, an unclosed pen path: stroked, never filled (queue 759). Three sites each
     kept their own list and two of them omitted spiral and open paths; the renderer's OPEN_POLY is the source of truth. */
  function isOpenStroke(layer) { return !!layer && layer.type === 'shape' && (layer.shape === 'line' || layer.shape === 'arc' || layer.shape === 'spiral' || (layer.shape === 'path' && !layer.closed)); }
  FM.inspector_isOpenStroke = isOpenStroke;   // suite seam (queue 759)
  // queue 759: the real question, asked of the media — a video without a soundtrack has no audio either (audioSideOk asks the same)
  function layerHasAudio(layer) { return !!layer && layer.type === 'video' && (FM.hasAudioTrack ? FM.hasAudioTrack(layer) !== false : true); }
  // (layerHasSource and the paragraph that said Speed is shown-disabled without a source are gone — queue 759: it had no callers,
  //  and Speed has been live on every layer type since v6.39, gated only by the `type === 'video'` check where the source clock is used.)

  /* ---- Visual / Audio switch (queue 45) --------------------------------------------------------
   * Ezra: "move the audio effects to the effects menu but put a toggle at the top that switches from
   * showing you either the normal effects or audio ones, you can just grey it out and make it not
   * selectable if a layer has no audio."
   * ONE builder, three homes: the Effects panel here, and the two full-screen browsers (fx-browser.js
   * and audio-fx-browser.js call FM.fxModeToggle). Three hand-rolled copies would have drifted.
   *
   * "Has audio" is a DECODED TRACK, never the word "video" — silent screen recordings are ordinary.
   * FM.hasAudioTrack answers true/false/null and null means "not probed yet", which reads as YES:
   * greying out a side that would have worked is worse than one that turns out empty, and the caller
   * kicks FM.probeAudioTrack to settle it. The greyed side stays VISIBLE and dim and says why when
   * tapped — the same language as the disabled Volume card, which is the pattern everywhere. */
  function audioSideOk(layer) {
    const known = FM.hasAudioTrack ? FM.hasAudioTrack(layer) : (!!layer && layer.type === 'video');
    return known !== false;
  }
  function visualSideOk(layer) { return !isAudioOnly(layer); }   // a song is 0×0: no picture to put an effect on
  // Settle an unknown audio answer without blocking the UI. Only a NO changes anything on screen (the
  // optimistic render already assumed yes), so only a no re-renders — which also means no refresh loop.
  function probeAudioSide(layer, onNo) {
    if (!layer || !FM.probeAudioTrack) return;
    if (!FM.hasAudioTrack || FM.hasAudioTrack(layer) !== null) return;
    const id = layer.id;
    FM.probeAudioTrack(layer).then(v => { if (v === false) onNo(id); });
  }
  function fxModeToggle(layer, current, onPick) {
    const wrap = el('div', 'fxmode');
    const okAudio = audioSideOk(layer), okVisual = visualSideOk(layer);
    /* The third subsection (queue 113). His words: "now I want a third subsection for filters. It'll
       work the same as the others." Its gate is the VISUAL gate — a filter is a group of visual
       effects, so it needs a picture for the same reason Effects does — plus a library to browse. */
    const okFilters = okVisual && !!(FM.filters && FM.filters.all().length);
    // 'Visual', not 'Effects' (queue 220): the CARD is Effects, and these three are what is inside it.
    // "I want all the tabs to be classified as effects, so you go into the effects tab, then you have,
    // visual, filters, and then audio." Effects → Effects was always a bit odd.
    [['visual', 'Visual', okVisual], ['filters', 'Filters', okFilters], ['audio', 'Audio', okAudio]].forEach(([key, label, ok]) => {
      const b = el('button', 'fxmode-btn' + (current === key ? ' on' : '') + (ok ? '' : ' off'), label);
      b.title = ok ? (key === 'audio' ? 'Audio effects for this clip’s sound'
                    : key === 'filters' ? 'Ready-made looks: a group of effects that act as one'
                    : 'Effects for the picture')
        : (key === 'audio' ? 'This layer has no audio'
           : key === 'filters' ? 'This is an audio clip. A filter changes the picture'
           : 'This is an audio clip. It has no picture');
      b.addEventListener('click', () => {
        if (!ok) {
          if (FM.toast) FM.toast(key === 'audio'
            ? (layer && layer.type === 'video' ? 'This clip has no audio track. There’s nothing for an audio effect to work on' : 'This layer has no audio')
            : key === 'filters'
            ? 'This is an audio clip. A filter changes the picture, and there isn’t one'
            : 'This is an audio clip. There’s no picture for a visual effect to change', 1800);
          return;
        }
        if (key !== current) onPick(key);
      });
      wrap.appendChild(b);
    });
    return wrap;
  }
  // The browsers live in their own files; they build the identical control from this.
  FM.fxModeToggle = fxModeToggle;
  FM.fxAudioSideOk = audioSideOk;
  FM.fxProbeAudioSide = probeAudioSide;
  // Which stack the Effects card is actually showing. A song is pinned to audio (nothing visual can
  // apply); a layer with no audio can only ever be on the visual side, whatever the tab last was.
  function fxTabFor(layer) {
    if (isAudioOnly(layer)) return 'audio';
    if (fxTab === 'audio' && audioSideOk(layer)) return 'audio';
    // Filters share the visual gate — a filter is a group of visual effects — so an audio-only clip
    // has already fallen through to 'audio' above, and anything reaching here has a picture.
    if (fxTab === 'filters' && FM.filters && FM.filters.all().length) return 'filters';
    return 'visual';
  }

  // Is `v` a category this layer can actually show? Guards against unreachable views — e.g. the timeline
  // dbl-click calling openCategory('element') on a VIDEO (which rendered a stale duplicate Volume slider
  // that DESTROYED keyframed volume), or a persisted 'volume'/'speed' view after a media replace.
  function viewAllowed(layer, v) {
    if (!layer || v === 'home') return true;
    /* Speed is offered on EVERY layer type since v6.39 (queue 68: "also has to work on every layer
     * type"). It used to be gated to layers with a source, because re-timing a source clock was the
     * only thing it did — which is why queue 38 complained that it was a dead control on a shape.
     * It now also stretches the layer's KEYFRAMES with the clip, and that is meaningful on anything
     * that can be animated, i.e. anything. So the control does something on every type, which is what
     * queue 38 actually asked for; hiding it was the cheap answer to that, not the right one. */
    if (v === 'speed') return true;
    // Text to Voice reads a text layer aloud, so it exists on nothing else (queue 392).
    if (v === 'tts') return layer.type === 'text';
    if (v === 'volume') return layer.type === 'video';   // volume needs an audio track
    if (v === 'cameraopts') return layer.type === 'camera';   // the lens belongs to the camera and nothing else
    // Effects is the ONE view a song may still open, because since queue 45 the audio stack lives
    // behind it (fxTabFor pins a song to the audio side). It has to return before the gate below.
    if (v === 'effects') return true;
    // Past this point every view is a VISUAL one, and a song has no card for any of them — so nothing
    // may route into one either. A view persisted from the previously selected layer, or a timeline
    // double-click, would otherwise open a panel with no picture behind it. (Speed, Volume and
    // Effects have already returned above; those are the three a song does keep.)
    if (isAudioOnly(layer)) return false;
    if (v === 'element') return ['camera', 'group', 'null', 'adjustment'].indexOf(layer.type) < 0;   // shape/text/image/video
    if (v === 'masks') return false;   // card retired — masks live inside the Effects card (fall back home)
    if (v === 'editgroup') return false;   // it's an action (enterGroup), not a panel
    return CATEGORIES.some(c => c.key === v);   // color/border/blend/transform/presets/effects apply broadly
  }
  /* #1255 FG2 (1255-PICKS.md 3.2, the New group row: "FG2 Group first"; his words about 12:59: "FG2 is good."; boards
     editor2/FG2-dark-phone and FG-REC-light-phone, "Opens on what went in, with Edit Group as one wide row"). UNDER THE NEW LOOK
     ONLY (FM.newLook.on()), a group's page opens on what went in, a chip for each layer directly inside it and how many there
     are, then Edit Group as one wide row, over the cards. tools/look/layout/editor.css shows the two on a phone and hides the
     grid's own Edit Group card there (.cat-card--egr), and hides the two on a computer, where the grid keeps its card (the
     desk board is not built yet). With the look off none of this is built, so the page is today's. */
  const MEM_MAX = 6;
  const MEM_ICO = {
    image: 'M3 5h18v14H3zM3 16l5-4 4 3 3-2 6 4', video: 'M3 7h13v10H3zM16 10.5l5-3v9l-5-3z',
    audio: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
    group: 'M4 4h7v7H4zM13 13h7v7h-7z', other: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  };
  function fg2On(layer) { return !!(layer && layer.type === 'group' && FM.newLook && FM.newLook.on && FM.newLook.on()); }
  function groupMembers(layer) {
    const kids = FM.scene.layers.filter(l => l.parent === layer.id);
    const row = el('div', 'cat-mem');
    kids.slice(0, MEM_MAX).forEach(k => {
      const chip = el('span', 'cat-mem-chip');
      if (k.type === 'text' || k.type === 'caption') chip.textContent = 'T';
      else if (k.type === 'shape') {
        const dot = el('i', 'cat-mem-dot');
        /* the shape's own colour, and only a plain colour: a project's string never becomes a url() the page would fetch */
        if (typeof k.fill === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(k.fill.trim())) dot.style.backgroundColor = k.fill.trim();
        chip.appendChild(dot);
      } else chip.innerHTML = svgIcon(MEM_ICO[k.type] || MEM_ICO.other);
      chip.title = k.name || '';
      row.appendChild(chip);
    });
    row.appendChild(el('span', 'cat-mem-n', kids.length === 1 ? '1 layer inside' : kids.length + ' layers inside'));
    return row;
  }
  function groupEditRow(layer) {
    const cat = CATEGORIES.filter(c => c.key === 'editgroup')[0];
    const b = el('button', 'cat-egr'); b.type = 'button';
    const hue = CAT_HUES.editgroup || ['#8CE86B', '#3FD8B0', '#4FC3FF'];
    const stop = (o, c) => '<stop offset="' + o + '" style="stop-color: var(--n-ci-' + c.slice(1).toLowerCase() + ', ' + c + ')"/>';
    b.innerHTML = '<svg class="cat-egr-ico" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<defs><linearGradient id="cat-egr-g" x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">' + stop(0, hue[0]) + stop(0.55, hue[1]) + stop(1, hue[2]) + '</linearGradient></defs>' +
      '<path d="' + cat.icon + '" stroke="url(#cat-egr-g)"/></svg><span class="cat-egr-lb"></span>' +
      '<svg class="cat-egr-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>';
    b.querySelector('.cat-egr-lb').textContent = cat.label;
    b.setAttribute('aria-label', cat.label);
    b.addEventListener('click', () => { if (FM.enterGroup) FM.enterGroup(layer.id); });   // the card's own action: the group's timeline
    return b;
  }
  /* the page is built for the look that is on, so a change of look while a group is chosen builds it again */
  window.addEventListener('fm-look', () => {
    const l = FM.selectedLayer && FM.scene ? FM.selectedLayer(FM.scene) : null;
    if (l && l.type === 'group' && FM.inspector && FM.inspector.refresh) FM.inspector.refresh();
  });
  function categoryGrid(layer) {
    // [the reference app] lays the cards out 3-then-rest: Color/Border/Blending on top, the rest in a tighter row below.
    const cats = catsFor(layer);
    const wrap = el('div', 'cat-wrap');
    const fg2 = fg2On(layer);
    if (fg2) { wrap.appendChild(groupMembers(layer)); wrap.appendChild(groupEditRow(layer)); }
    const top = el('div', 'cat-grid cat-grid-top');
    const bot = el('div', 'cat-grid cat-grid-bot');
    cats.forEach((cat, i) => {
      const card = el('button', 'cat-card');
      if (fg2 && cat.key === 'editgroup') card.classList.add('cat-card--egr');   // #1255 FG2: the wide row above stands for it on a phone
      const label = cat.key === 'element' ? elementLabel(layer) : cat.label;
      const volDisabled = cat.key === 'volume' && !layerHasAudio(layer);   // Volume card shows on shapes/text but can't do anything with no audio
      // Speed is live on EVERY type since v6.39 — it re-times the clip AND stretches its keyframes,
      // so there is nothing left for it to be dead on. (It was greyed here when all it could do was
      // re-time a source clock; see viewAllowed.)
      if (volDisabled) card.classList.add('cat-card-disabled');
      // Number badge (1-based) — press that key to open the category (see openCategoryByIndex).
      /* EACH CARD OUT OF STEP WITH THE OTHERS (queue 339 clause 5). Ezra: *"make sure each one is doing
         its own thing so it doesn't look like they're all moving in the same pattern"*.
         Two knobs, and BOTH are needed. A different duration alone still lets two cards drift into step
         and sit there; a different delay alone leaves them all at the same speed, which reads as one
         pattern however offset. The delay is NEGATIVE so every card starts already part-way through its
         cycle — with a positive delay they would all begin at the same frame and only separate later,
         which is precisely the "they all move together" he is describing.
         The multipliers are irrational-ish on purpose (1.37s, 2.9s) so the phases do not re-align on any
         short loop. */
      const hue = CAT_HUES[cat.key] || ['#2fd0b5', '#4FC3FF', '#9B5CFF'];
      card.style.setProperty('--c1', hue[0]);
      card.style.setProperty('--c2', hue[1]);
      card.style.setProperty('--c3', hue[2]);
      card.style.setProperty('--shine-dur', (7.4 + i * 1.37).toFixed(2) + 's');
      // (1 + i), not i: at i=0 the delay is 0s, which is also what a card with `animation: none` reports,
      // so the first card and any disabled one looked identical to anything comparing phases.
      card.style.setProperty('--shine-delay', '-' + ((1 + i) * 2.9).toFixed(2) + 's');
      const gico = catIco(cat.key, layer);
      card.innerHTML = (i < 9 ? '<span class="cat-num">' + (i + 1) + '</span>' : '') +
        '<span class="cat-ico">' + (gico ? icoMulti(gico) : svgIcon(cat.icon)) + '</span>' +
        '<span class="cat-label">' + label + '</span>';
      /* queue 963: the name, on the card itself. When the band is too short for names the card shows its picture alone, and
         this is what hovering it says and what a screen reader reads (the label span is display:none then). setAttribute,
         so a name can never become markup. */
      card.title = label;
      card.setAttribute('aria-label', label);
      /* HOLD A CARD TO RESET THAT GROUP (queue 381). Ezra: "Make it so if you hold down on any of the
         layer edit buttons it gives an option to reset that one specific groups values back to how to
         was."
         "Back to how it was" is ambiguous and the entry called it: this is back to the app's DEFAULTS,
         which is what reset means everywhere else — "undo my last few changes" is what undo is for.
         WHICH PROPERTIES BELONG TO A GROUP IS NOT RE-DECLARED HERE. `applyStyle` already knows, category
         by category, and it is exercised by Paste Style on every build; a second table listing the same
         properties would be one more thing to forget when a card gains a field, which is exactly how the
         Paste Style icon grid went stale in queue 127. So a reset is a paste FROM A PRISTINE LAYER of the
         same type — one code path, one place to update.
         Only the categories applyStyle actually handles are offered. Presets is a browser, Edit Points and
         Edit Group are doors to other screens, and Camera options has no defaults of its own — a "reset"
         on any of those would be a dead menu item. */
      const RESETTABLE = { color: 1, border: 1, blend: 1, transform: 1, text: 1, speed: 1, volume: 1, effects: 1 };
      if (RESETTABLE[cat.key] && !volDisabled) {
        let holdT = null;
        const clear = () => { if (holdT) { clearTimeout(holdT); holdT = null; } };
        card.addEventListener('pointerdown', () => {
          clear();
          holdT = setTimeout(() => {
            holdT = null;
            card._heldReset = true;    // swallow the click this hold will produce (queue 331 / 365)
            const r = card.getBoundingClientRect();
            const live = FM.layerById(FM.scene, layer.id) || layer;
            const doReset = () => {
              /* #1200: in the other editor a clip's new speed goes through its own command: the clips after it close up, in one step,
                 and it says what it did. It takes no ramp, so a ramped clip there is reset as it always was. (S71i: TRUE takes Smooth slow
                 motion off in that step, which is this card's as well.) */
              const S = FM.spine;
              if (cat.key === 'speed' && S && S.cmd && S.cmd.speed && FM.editor && FM.editor.isSimple && FM.editor.isSimple()
                  && live.type === 'video' && !FM.isAnimated(live.speed) && Math.abs(FM.speedAt(live, live.start) - 1) > 1e-9) { S.cmd.speed(live.id, 1, true); return; }
              const fresh = FM.makeLayer(live.type, live.shape ? { shape: live.shape } : {});
              applyStyle(live, fresh, { [cat.key]: true });
              FM.requestRender(); FM.inspector.refresh();
              if (FM.timeline) FM.timeline.rebuild();
              if (FM.canvasEdit) FM.canvasEdit.update();
              if (FM.history) FM.history.commit();   // ONE undo step for the whole group, per the entry
              if (FM.toast) FM.toast('Reset ' + label);
            };
            if (FM.contextMenu) FM.contextMenu.show(Math.max(8, Math.min(r.left, window.innerWidth - 220)), r.bottom + 6, [{ label: 'Reset ' + label, action: doReset }], { from: r, opener: card });   // #1255 D1
            else doReset();
          }, 480);
        });
        /* #1122, IN FULL TOO. S4d (below) stopped the hold when a finger that starts a swipe on a card moves past a tap's slop,
           and built it for Simple only (DESIGN §0.4): in Full a slow swipe still raised "Reset <group>" 480 ms in. Asked whether
           Full's same swipe should be fixed, his answer: "if an issue then fix". Same card, same timer, same swipe, so the same
           check. It asks no editor question: where S4d's own check also runs, a second clear() of a cleared timer changes nothing. */
        let swipeAt = null;
        card.addEventListener('pointerdown', ev => { swipeAt = { x: ev.clientX, y: ev.clientY }; });
        card.addEventListener('pointermove', ev => {
          if (!swipeAt) return;
          if (Math.hypot(ev.clientX - swipeAt.x, ev.clientY - swipeAt.y) > 10) clear();
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => card.addEventListener(ev, clear));
        /* S4d: IN SIMPLE a finger that starts a swipe on a card and moves past a tap's slop is no longer holding it: the 480 ms timer was only
           cleared on up, cancel and leave, so a slow swipe raised "Reset <group>". Full's identical code is left as it is (DESIGN §0.4). */
        let holdAt = null;
        card.addEventListener('pointerdown', ev => { holdAt = { x: ev.clientX, y: ev.clientY }; });
        card.addEventListener('pointermove', ev => {
          if (!holdAt || !(FM.editor && FM.editor.isSimple && FM.editor.isSimple())) return;
          if (Math.hypot(ev.clientX - holdAt.x, ev.clientY - holdAt.y) > 10) clear();
        });
      }
      card.addEventListener('click', (ev) => {
        if (card._heldReset) { card._heldReset = false; if (ev) { ev.preventDefault(); ev.stopPropagation(); } return; }
        if (volDisabled) { if (FM.toast) FM.toast('This layer has no audio', 1200); return; }   // pressing Volume on a no-audio layer does nothing (Ezra)
        if (cat.key === 'editgroup') { if (FM.enterGroup) FM.enterGroup(layer.id); return; }   // opens the group's own timeline
        // Text: open the focused editor SYNCHRONOUSLY inside this tap — iOS only pops the keyboard
        // when .focus() runs in the gesture's call stack (the refresh() interception's setTimeout won't).
        if (cat.key === 'element' && layer.type === 'text' && FM.textEdit) { FM.textEdit.start(layer.id); return; }
        // S71l (#1289): a shape's points take the stage as their page is built, so the effects browser beside the card leaves before it, as it does for the words above
        if (cat.key === 'element' && FM.isPointShape && FM.isPointShape(layer)) leaveFxBrowser();
        if (cat.key === 'effects') fxTab = 'visual';   // the card always means the visual stack; the toggle inside is how you reach the audio one
        view = cat.key; kfNavSync(); FM._mtAxis = 'xy'; FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; FM.inspector.refresh();
        /* #1388 (12): the canvas overlay is told, as openCategory tells it (queue 205): Position / Scale shows its anchor dot the
           moment it opens, not after the first edit redraws the overlay */
        if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
      });
      (i < 3 ? top : bot).appendChild(card);
    });
    // No row-fill classes any more. Stretching the last card to close the gap is what made Presets
    // two columns wide and Effects a full-width band, and those two then read as bigger, more
    // important things than the cards around them. The grid centres a short last row instead
    // (styles.css .cat-grid) — every card the same size, and no lopsided corner either way.
    wrap.appendChild(top);
    if (bot.children.length) wrap.appendChild(bot);
    return wrap;
  }
  /* QUEUE 963 — THE CARDS ARE PLANNED BY THE SAME CODE AS THE ADD MENU'S TILES (js/tilefit.js), from the box they really
     have: the height left in #inspector under whatever sits above the grid (the Text to Voice row on a text layer; the
     title line, which grows 7px when the clip keys come on) and its width. This replaces the --tl-h arithmetic in
     styles.css (queues 285 / 518 / 672 / 807 / 918.3), which counted 88px of chrome by hand, was 7px out once the keys
     moved onto the title line, and drew 12px icons under 11.5px names at every laptop's default band.
     `fill`: on an icon tie the grid that spans more of the panel wins, so a tall inspector keeps three columns (his 26 Sep
     screenshot) rather than two 118px ones with a strip of nothing either side.
     PC only. On the phone the property sheet keeps its own layout; a stale plan is cleared when the width drops. */
  function fitCards() {
    const wrap = root && root.querySelector(':scope > .cat-wrap');
    if (!wrap || !FM.tileFit) return;
    const pc = !window.matchMedia || window.matchMedia('(min-width: 701px)').matches;
    let plan = null, box = null;
    if (pc && root.clientHeight) {
      const sr = root.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      const top = wr.top - sr.top - root.clientTop + root.scrollTop;
      const padB = parseFloat(getComputedStyle(root).paddingBottom) || 0;
      box = { w: wrap.clientWidth, h: root.clientHeight - top - padB - 1 };
      const n = wrap.querySelectorAll('.cat-card').length;
      // the widest word of these names, in the font the labels really use: a chip is only offered where it fits whole
      const labs = wrap.querySelectorAll('.cat-label');
      const word = FM.tileFit.wordPx(Array.from(labs, l => l.textContent), labs[0]);
      plan = (n && box.w > 40 && box.h > 20) ? FM.tileFit.plan(n, box.w, box.h, { fill: true, word }) : null;
      /* The inspector never pages. If even the smallest tile cannot show every card (a box squeezed by something that
         does not exist yet — a 150px band fits them all), keep the tile the plan chose and let #inspector scroll the rest. */
      if (plan && plan.pages > 1) {
        plan = Object.assign({}, plan, { rows: Math.ceil(n / plan.cols), pages: 1 });
        box = { w: box.w, h: plan.rows * plan.h + (plan.rows - 1) * FM.tileFit.GAP };
      }
    }
    FM.tileFit.apply(wrap, plan, plan ? box : null);
  }

  function gradientControls(layer, body) {
    if (!layer.fillGradient) layer.fillGradient = { enabled: false, type: 'linear', angle: 90, c0: '#3a7bd5', c1: '#0a0c10' };
    const g = layer.fillGradient;
    body.appendChild(checkRow('Gradient fill', g.enabled, v => { g.enabled = v; FM.requestRender(); FM.inspector.refresh(); }));
    if (!g.enabled) return;
    const tr = el('div', 'prop-row'); tr.appendChild(el('label', null, 'Gradient'));
    const tsel = document.createElement('select');
    [['linear', 'Linear'], ['radial', 'Radial']].forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === g.type) o.selected = true; tsel.appendChild(o); });
    tsel.addEventListener('change', () => { g.type = tsel.value; FM.requestRender(); FM.inspector.refresh(); commitH(); });
    tr.appendChild(tsel); body.appendChild(tr);
    if (g.type === 'linear') body.appendChild(rangeRow('Angle', () => g.angle, v => { g.angle = v; }, 0, 360, 1));
    [['Color 1', 'c0', '#3a7bd5'], ['Color 2', 'c1', '#0a0c10']].forEach(pair => {
      const r = el('div', 'prop-row'); r.appendChild(el('label', null, pair[0]));
      r.appendChild(colorField(() => g[pair[1]] || pair[2], v => { g[pair[1]] = v; }));
      body.appendChild(r);
    });
  }

  // ===== Color & Fill — [the reference app]'s None / Solid / Gradient / Media selector =====
  const FILL_ICO = {
    none: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><path d="M6.4 6.4l11.2 11.2"/></svg>',
    solid: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.2c2.9 3.8 5.8 6.3 5.8 9.8a5.8 5.8 0 0 1-11.6 0c0-3.5 2.9-6 5.8-9.8z"/></svg>',
    gradient: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M20 6.5 6.5 20" fill="none"/><path d="M20 4v16H4z" fill="currentColor" stroke="none" opacity=".5"/></svg>',
    media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M12 9.1l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3L8.7 11.5l2.3-.3z" fill="currentColor" stroke="none"/></svg>',
    noneBig: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>',
    gLinear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="7" width="16" height="10" rx="2"/><path d="M9 7v10M14 7v10" stroke-width="1" opacity=".75"/></svg>',
    gRadial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="4"/></svg>',
    gAngular: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 12 20 4M12 12v-8" stroke-width="1"/></svg>',
  };
  // A shape's solid colour lives on layer.fill; text's on layer.color — one accessor for both.
  // Keyframe-aware: get evaluates at the playhead; set upserts a keyframe when the prop is animated.
  function fillColorKey(layer) { return layer.type === 'text' ? 'color' : 'fill'; }
  function fillColorGet(layer) {
    const v = FM.evalProp(layer[fillColorKey(layer)], FM.time);
    /* #1297: every swatch writes this into its style, so only a plain colour leaves here, whatever way the layer came in */
    if (v && (!FM.storage || !FM.storage._safePaint || FM.storage._safePaint(v))) return v;
    return layer.type === 'text' ? '#ffffff' : '#3a7bd5';
  }
  function fillColorSet(layer, v) { FM.setProp(layer, fillColorKey(layer), v, FM.time); }
  /* #1297: A GRADIENT KEEPS ITS COLOURS IN THE PLAIN SPELLINGS ONLY (js/storage.js safeColor), a fill in any the browser knows. One spelled another
     way (oklch, color-mix: a file may bring it) was copied into the gradient as it stood, and the next undo or reload put the app's blue in its
     place. So a gradient starts with the colour he SEES, as the six digits its swatch and its box read: an rgb() or a name there showed as black. How
     see-through it was is the fill's own opacity to say. */
  function gradientStart(layer) {
    const v = fillColorGet(layer);
    if (typeof v !== 'string' || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return v;
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = layer.type === 'text' ? '#ffffff' : '#3a7bd5';
    cx.fillStyle = v;   // one the browser cannot read leaves the line above
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return '#' + [d[0], d[1], d[2]].map(n => ('0' + n.toString(16)).slice(-2)).join('');
  }
  // Exposed so the text-edit overlay (text-edit.js) can drive the text fill through the same
  // keyframe-aware accessors instead of clobbering an animated colour.
  FM._fillGet = fillColorGet; FM._fillSet = fillColorSet;
  const FILL_SWATCHES = ['#ffffff', '#000000', '#7c4dff', '#8a8f98', '#e53935', '#ff1744', '#ff4dd2', '#ff6e40', '#ffd740', '#00e5c0', '#18c8ff', '#2979ff', '#00c853', '#b0ff57', '#a1887f', '#5d4037'];

  // Pick + downscale an image → self-contained data URL on layer.fillImage (keeps localStorage small).
  function pickFillImage(layer) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const img = new Image();
      img.onload = () => {
        const max = 1024, sc = Math.min(1, max / Math.max(img.width, img.height));
        const cw = Math.max(1, Math.round(img.width * sc)), ch = Math.max(1, Math.round(img.height * sc));
        const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        try { layer.fillImage = cv.toDataURL('image/jpeg', 0.85); } catch (e) { if (FM.toast) FM.toast('Could not read image'); return; }
        layer.fillMode = 'media';
        try { URL.revokeObjectURL(img.src); } catch (e) {}
        FM.requestRender(); FM.inspector.refresh(); commitH();
      };
      img.onerror = () => { if (FM.toast) FM.toast('Could not load image'); };
      img.src = URL.createObjectURL(f);
    });
    inp.click();
  }

  /* Which fill (if any) the on-canvas drag tool should own for this layer right now. Media only
   * counts once a picture has actually been chosen — until then the tab is just a file picker and
   * there is nothing on the canvas to move. */
  function fillDragMode(layer) {
    if (!layer) return null;
    const m = FM.fillModeOf ? FM.fillModeOf(layer) : layer.fillMode;
    if (m === 'gradient' && layer.fillGradient) return 'gradient';
    if (m === 'media' && layer.fillImage) return 'media';
    return null;
  }
  FM._fillDragMode = fillDragMode;

  /* "Position" row for the Gradient / Media tabs: the ◆ that animates the offset, and a Reset.
   * The drag itself happens on the CANVAS (fill-drag.js) — this row exists so the gesture is
   * discoverable, undoable to centre, and keyframeable without a second UI for it. */
  function fillPosRow(layer, mode) {
    const wrap = el('div', 'fill-pos');
    const head = el('div', 'prop-row');
    head.appendChild(el('label', null, 'Position'));
    const ref = FM.fillDrag.propRef(layer, mode);
    const kfBtn = el('button', 'fill-kf');
    const paintKf = () => {
      const anim = ref.keys.some(k => FM.isAnimated(ref.obj && ref.obj[k]));
      const at = anim && ref.keys.some(k => FM.hasKeyframeAt(ref.obj && ref.obj[k], FM.time));
      kfBtn.textContent = at ? '◆' : '◇';
      keyframeName(kfBtn, 'Position', () => ref.keys.map(k => ref.obj && ref.obj[k]));
      kfBtn.classList.toggle('on', !!anim);
      kfBtn.classList.toggle('here', !!at);
      kfBtn.title = anim ? ('Position keyframes. Tap to ' + (at ? 'remove the one here' : 'add one here'))
        : 'Animate the fill position: add a keyframe at the playhead';
    };
    paintKf();
    kfBtn.addEventListener('click', () => {
      if (!ref.obj) return;
      ref.keys.forEach(k => FM.toggleProp(ref.obj, k, FM.time, 0));
      paintKf(); FM.requestRender(); commitH(); if (FM.timeline) FM.timeline.rebuild();
    });
    head.appendChild(kfBtn);
    const rs = el('button', 'fill-pos-reset', 'Centre');
    rs.addEventListener('click', () => { FM.fillDrag.reset(); FM.inspector.refresh(); });
    head.appendChild(rs);
    wrap.appendChild(head);
    const posHint = mode === 'gradient'
      ? 'Drag on the canvas to move the gradient. The corner handles still scale the layer.'
      : 'Drag on the canvas to reposition the picture inside the shape.';
    /* #1255 S70 (the logger's check of aae1bdbe, fold-in 9): on the computer's card the boards carry no hint words, so the hint is the
       Position row's hover tip there; everywhere else it stays the box under the row */
    if (fullWanted()) head.title = posHint;
    else wrap.appendChild(el('div', 'insp-hint', posHint));
    return wrap;
  }

  function fillPanel(layer, body) {
    if (!layer.fillMode) layer.fillMode = FM.fillModeOf ? FM.fillModeOf(layer) : 'solid';
    if (layer.fillOpacity == null) layer.fillOpacity = 1;
    const isText = layer.type === 'text';
    const openStroke = isOpenStroke(layer);   // queue 759: one definition of "open shape" for the three places that used to each keep their own
    let modes;
    if (openStroke) modes = [['solid', 'Colour']];                                   // a line/arc is just its colour
    else if (isText) modes = [['solid', 'Solid'], ['gradient', 'Gradient']];
    else modes = [['none', 'None'], ['solid', 'Solid'], ['gradient', 'Gradient'], ['media', 'Media']];
    if (!modes.some(m => m[0] === layer.fillMode)) layer.fillMode = 'solid';

    const tabs = el('div', 'fill-tabs');
    modes.forEach(m => {
      const b = el('button', 'fill-tab' + (layer.fillMode === m[0] ? ' on' : ''));
      b.innerHTML = FILL_ICO[m[0]]; b.title = m[1];
      b.addEventListener('click', () => {
        layer.fillMode = m[0];
        if (m[0] === 'gradient') { if (!layer.fillGradient) layer.fillGradient = { enabled: true, type: 'linear', angle: 90, c0: gradientStart(layer), c1: '#0a0c10' }; layer.fillGradient.enabled = true; }
        else if (layer.fillGradient) layer.fillGradient.enabled = false;   // keep legacy renderers in sync with the tab
        FM.requestRender(); FM.inspector.refresh(); commitH();
      });
      tabs.appendChild(b);
    });
    body.appendChild(tabs);
    const opacityRow = () => rangeRow('Opacity', () => Math.round((layer.fillOpacity != null ? layer.fillOpacity : 1) * 100), v => { layer.fillOpacity = Math.max(0, Math.min(1, v / 100)); const s = body.querySelector('.fill-hex'); if (s) s.textContent = normHex(fillColorGet(layer)).toUpperCase() + '   ' + Math.round(layer.fillOpacity * 100) + '%'; }, 0, 100, 1);

    const mode = layer.fillMode;
    if (mode === 'none') {
      const n = el('div', 'fill-none'); n.innerHTML = FILL_ICO.noneBig + '<span>No fill</span>';
      body.appendChild(n);
      return;
    }
    if (mode === 'solid') {
      const head = el('div', 'fill-readout');
      head.appendChild(el('span', 'fill-hex', normHex(fillColorGet(layer)).toUpperCase() + '   ' + Math.round((layer.fillOpacity != null ? layer.fillOpacity : 1) * 100) + '%'));
      // Keyframe diamond — animate the colour over time. Filled when a keyframe sits at the
      // playhead; toggling on/off converts static ↔ animated exactly like the transform props.
      const ckey = fillColorKey(layer);
      const kfBtn = el('button', 'fill-kf');
      const paintKf = () => {
        const p = layer[ckey], anim = FM.isAnimated(p);
        const at = anim && FM.hasKeyframeAt(p, FM.time);   // #1197: the rule the tap itself uses (half a frame). At 1 ms a key off the frame grid read ◇ add one here, and the tap deleted it
        kfBtn.textContent = at ? '◆' : '◇';
        keyframeName(kfBtn, 'Color', () => layer[ckey]);
        kfBtn.classList.toggle('on', !!anim);
        kfBtn.classList.toggle('here', !!at);   // amber when the playhead is on a keyframe (press = delete)
        kfBtn.title = anim ? (p.kf.length + ' colour keyframe' + (p.kf.length === 1 ? '' : 's') + '. Tap to ' + (at ? 'remove one here' : 'add one here')) : 'Animate colour: add a keyframe at the playhead';
      };
      paintKf();
      kfBtn.addEventListener('click', () => { FM.toggleProp(layer, ckey, FM.time, fillColorGet(layer)); paintKf(); FM.requestRender(); commitH(); if (FM.timeline) FM.timeline.rebuild(); });
      head.appendChild(kfBtn);
      body.appendChild(head);
      const grid = el('div', 'swatch-grid');
      FILL_SWATCHES.forEach(c => {
        const cell = el('button', 'swatch-cell' + (normHex(fillColorGet(layer)) === normHex(c) ? ' on' : ''));
        cell.style.background = c; cell.title = c;
        cell.addEventListener('click', () => { fillColorSet(layer, normHex(c)); addRecentColor(c); FM.requestRender(); FM.inspector.refresh(); commitH(); });
        grid.appendChild(cell);
      });
      body.appendChild(grid);
      const cr = el('div', 'prop-row'); cr.appendChild(el('label', null, 'Custom'));
      cr.appendChild(colorField(() => fillColorGet(layer), v => { fillColorSet(layer, v); const s = body.querySelector('.fill-hex'); if (s) s.textContent = normHex(v).toUpperCase() + '   ' + Math.round((layer.fillOpacity != null ? layer.fillOpacity : 1) * 100) + '%'; }));
      body.appendChild(cr);
      body.appendChild(opacityRow());
      return;
    }
    if (mode === 'gradient') {
      if (!layer.fillGradient) layer.fillGradient = { enabled: true, type: 'linear', angle: 90, c0: gradientStart(layer), c1: '#0a0c10' };
      const g = layer.fillGradient; g.enabled = true;
      const prev = el('div', 'grad-preview');
      const paintPrev = () => {
        /* #1297: written into a style, so what is no plain colour, or no number, stays out of it: the rule the gradient was let in by, asked again here */
        const plain = (v, d) => (typeof v === 'string' && (!FM.storage || !FM.storage._safeColor || FM.storage._safeColor(v)) ? v : d);
        const c0 = plain(g.c0, '#ffffff'), c1 = plain(g.c1, '#000000'), a = isFinite(+g.angle) ? +g.angle : 0;
        prev.style.background = g.type === 'radial' ? ('radial-gradient(circle at 50% 50%, ' + c0 + ', ' + c1 + ')')
          : g.type === 'angular' ? ('conic-gradient(from ' + a + 'deg at 50% 50%, ' + c0 + ', ' + c1 + ', ' + c0 + ')')
            : ('linear-gradient(' + (a + 90) + 'deg, ' + c0 + ', ' + c1 + ')');
      };
      paintPrev(); body.appendChild(prev);
      const types = el('div', 'grad-types');
      [['linear', 'Linear', FILL_ICO.gLinear], ['radial', 'Radial', FILL_ICO.gRadial], ['angular', 'Angular', FILL_ICO.gAngular]].forEach(tt => {
        const b = el('button', 'grad-type' + (g.type === tt[0] ? ' on' : '')); b.innerHTML = tt[2]; b.title = tt[1];
        b.addEventListener('click', () => { g.type = tt[0]; FM.requestRender(); FM.inspector.refresh(); commitH(); });
        types.appendChild(b);
      });
      body.appendChild(types);
      [['Colour 1', 'c0'], ['Colour 2', 'c1']].forEach(pair => {
        const r = el('div', 'prop-row'); r.appendChild(el('label', null, pair[0]));
        r.appendChild(colorField(() => g[pair[1]] || '#ffffff', v => { g[pair[1]] = v; paintPrev(); }));
        body.appendChild(r);
      });
      const angRow = g.type !== 'radial' ? rangeRow('Angle', () => g.angle || 0, v => { g.angle = v; paintPrev(); }, 0, 360, 1) : null;
      /* #1287, IG-REC DESK (board inspector2/IG-REC-dark-desk .rfs .rf): on a computer under the new look, Angle and Opacity side by
         side as two drag fields inside the card, each its name and value over the ruler, then Position. They are today's two rows
         (rangeRow, so the same tickStrip and drag feel as every other ruler), regrouped and restyled by tools/look/layout/inspector.css;
         the unit is the field's own small mark. Radial has no Angle, so its Opacity stays today's row. With the look off, and on a
         phone, the order and the rows are today's. */
      if (angRow && frameLook() && fullWanted()) {
        const pair = el('div', 'grad-rfs'), opRow = opacityRow();
        [[angRow, '°'], [opRow, '%']].forEach(f => { f[0].classList.add('grad-rf'); const r = f[0].querySelector('.prop-row'); if (r) r.appendChild(el('span', 'grad-rf-u', f[1])); });
        pair.append(angRow, opRow);
        body.appendChild(pair);
        if (FM.fillDrag) { FM.fillDrag.start(layer.id, 'gradient'); body.appendChild(fillPosRow(layer, 'gradient')); }
        return;
      }
      if (angRow) body.appendChild(angRow);
      if (FM.fillDrag) { FM.fillDrag.start(layer.id, 'gradient'); body.appendChild(fillPosRow(layer, 'gradient')); }
      body.appendChild(opacityRow());
      return;
    }
    if (mode === 'media') {
      /* #1297, the second half (the first is storage.js safeFillImage, at every door a layer comes in by): the picture goes into the CSS
         url() only as the app makes it, and quoted, so a value no door saw still cannot close the url() and open a remote one after it */
      if (FM.storage._safeFillImage && FM.storage._safeFillImage(layer.fillImage)) { const prev = el('div', 'fill-media-prev'); prev.style.backgroundImage = 'url("' + layer.fillImage + '")'; body.appendChild(prev); }
      const pick = el('button', 'btn fill-media-pick', layer.fillImage ? 'Replace image' : 'Select image');
      pick.addEventListener('click', () => pickFillImage(layer));
      body.appendChild(pick);
      if (layer.fillImage) {
        const rm = el('button', 'btn fill-media-rm', 'Remove image');
        rm.addEventListener('click', () => { delete layer.fillImage; layer.fillMode = 'solid'; FM.requestRender(); FM.inspector.refresh(); commitH(); });
        body.appendChild(rm);
        if (FM.fillDrag) { FM.fillDrag.start(layer.id, 'media'); body.appendChild(fillPosRow(layer, 'media')); }
        body.appendChild(opacityRow());
      }
      body.appendChild(el('div', 'insp-hint', 'The picture fills the shape, cover-fit and clipped to its outline.'));
      return;
    }
  }
  FM._fillPanel = fillPanel;

  // ===== Move & Transform — [the reference app]'s mode-rail editor (Move / Rotate / Scale / Skew) =====
  /* Speed bounds (queue 184 part 2). His words: "it seems [the reference app] lets you speed up and slow
   * down unlimitedly, you can have something 1000x speed for example." It was 0.25×–4× — which is
   * why he hit it. Now 0.01×–1000×.
   *
   * Widening it does NOT ruin the control, because the speed row is a scrub ruler plus a typed box,
   * not a fixed-width slider: the ruler still moves 5% per step so ordinary speeds feel exactly as
   * they did, and 1000× is reached by typing in the box — "the ruler is for feel, the box is for
   * precision", which is rangeRow's own rule rather than a new one invented here. A linear slider
   * across this range would have put 1× a pixel from the left end and made every normal speed
   * unreachable, which is the trap this shape avoids.
   *
   * Worth knowing at the extremes: a <video> element's playbackRate is capped by the BROWSER (we ask
   * for at most 16×), so live preview playback of a 900× clip cannot keep up. Rendering and export
   * seek per frame and are unaffected — the picture is right, it is only the live element that
   * cannot run that fast. */
  /* bughunt5 #1: the range lives in FM.LIMITS.speed (js/scene.js), which the undo sanitiser clamps to as well. It was a literal
     here and another literal there (0.05..100), so one undo cut a 200x clip to 100x. */
  const SPD_MIN = FM.LIMITS.speed[0], SPD_MAX = FM.LIMITS.speed[1];

  const MT_ICONS = {
    track: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>',
    rotate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="7.5" y="7.5" width="9" height="9" rx="1.6"/><path d="M18.5 6.5a7 7 0 0 0-5-2.5"/><path d="M13.2 2.6 13.5 4l-1.4.4"/></svg>',
    scale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6v6"/><path d="M9 15 15 9"/></svg>',
    skew: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5h12l-4 14H4z"/></svg>',
    ease: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19c5 0 5-14 16-14"/><circle cx="4" cy="19" r="1.4" fill="currentColor"/><circle cx="20" cy="5" r="1.4" fill="currentColor"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12h6"/><path d="M9 8H7a4 4 0 0 0 0 8h2"/><path d="M15 8h2a4 4 0 0 1 0 8h-2"/></svg>',
    path: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18c4-10 12-2 16-12"/><circle cx="4" cy="18" r="1.8" fill="currentColor" stroke="none"/><circle cx="12" cy="11.3" r="1.8" fill="currentColor" stroke="none"/><circle cx="20" cy="6" r="1.8" fill="currentColor" stroke="none"/></svg>',
  };
  const MT_MODES = ['move', 'rotate', 'scale', 'skew'];
  // 'anchor' is a real mode but deliberately NOT a fifth rail button: pressing Move while already in
  // Move switches to it (Ezra), so the rail stays four wide and the anchor is one tap from where you
  // already are. MT_MODES is what the rail renders; ALL_MT_MODES is what the panel accepts.
  const ALL_MT_MODES = ['move', 'rotate', 'scale', 'skew', 'anchor'];
  const MT_TITLES = { move: 'Move', rotate: 'Rotate', scale: 'Scale', skew: 'Skew', anchor: 'Anchor point' };
  // anchor is deliberately EMPTY: the compositor reads tr.anchorX/anchorY as RAW NUMBERS (see
  // `-sw * tr.anchorX` in compositor.js), so letting the ◆ turn one into a {kf:[…]} object produces
  // NaN and the layer disappears entirely. The mode still needs an entry here or the keyframe rail
  // throws the moment you enter it.
  const MT_PROPS = { move: ['x', 'y', 'z'], rotate: ['rotation', 'rotationX', 'rotationY'], scale: ['scale', 'scaleX', 'scaleY'], skew: ['skewX', 'skewY'], anchor: [] };
  // Suite seam: the easing editor keeps its OWN copy of this table (MODE_PROPS in graph-editor.js),
  // and the two silently disagreeing about Rotate is what left 3D tilts un-eased. Exposed so a test can
  // hold them equal rather than restating either list a third time.
  FM._mtProps = MT_PROPS;
  // The channels a mode keyframes by DEFAULT (matches [the reference app]). The extra channels (z for Move,
  // scaleX/scaleY for Scale) are only keyframed when they're actually in use — otherwise a plain
  // position/scale keyframe would needlessly animate Z / break uniform scale into non-uniform. (#17)
  const MT_PRIMARY = { move: ['x', 'y'], rotate: ['rotation'], scale: ['scale'], skew: ['skewX', 'skewY'], anchor: [] };
  /* WHETHER A NON-DEFAULT BUT STILL *STATIC* CHANNEL GETS SWEPT INTO A KEYFRAME (queue 419).
   * For Move and Scale it must: x/y are two halves of one position, and scale/scaleX/scaleY are one
   * size — keying `scale` while leaving a 1.5 scaleX unkeyed would let a later keyframe change the
   * aspect on its own. They are components of one thing, so they travel together.
   * ROTATION IS NOT LIKE THAT. Rotation, X tilt and Y tilt are three independent axes that happen to
   * share a panel. Sweeping a static 20-degree tilt into a spin keyframe is what Ezra reported:
   * *"The key frames for these three things are all interacting with each other and causing issues,
   * make em independent"*. Measured before this: keyframing rotation on a layer with a static X tilt
   * left BOTH animated. Nothing is lost by leaving it out — an unkeyed static tilt simply stays at 20
   * degrees throughout, which is what it did before anyone pressed the diamond. */
  const MT_SWEEP_STATIC = { move: 1, scale: 1, skew: 1, rotate: 0, anchor: 0 };
  const MT_DEF = { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scale: 1, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, anchorX: 0.5, anchorY: 0.5 };

  /* THE MAGNET GOVERNS EVERY SNAP IN THIS SECTION (queue 620). Ezra: *"When you turn off the magnet
   * button it should stop snapping for when you're moving clips on the canvas too, like in the
   * position / scale section."*
   * ⚠️ WORTH KNOWING BEFORE CHANGING ANYTHING: the CANVAS DRAG DOES NOT SNAP, and that is his doing —
   * *"the canvas has snapping when you touch to drag stuff, while the touch pad thing to move stuff
   * does not, it should be the other way around."* So "moving clips on the canvas" means moving them
   * through THESE controls, which is where the snapping was deliberately moved to. Nothing on the
   * canvas needed changing; four things here did.
   * One switch, four sites: the X/Y setter, the trackpad, the rotation notches and the anchor pad. A
   * magnet that silences three of four would be worse than one that silences none, because you could
   * not predict which. */
  function magnetOn() { return !(FM.timeline && FM.timeline.isSnapping) || FM.timeline.isSnapping(); }
  /* Seam, same idiom as FM._fxDeadHereWhy and FM._tilesLastBB: the four snap sites are spread across
     600 lines and none of them is reachable from outside, so without this the only way to test the
     magnet would be to drive four separate gestures — and a test that hard is a test that gets
     written once and never maintained. */
  FM._magnetOn = magnetOn;
  function mtEval(layer, key) { const p = layer.transform[key]; return p == null ? MT_DEF[key] : FM.evalProp(p, FM.time); }
  function mtSet(layer, key, v) { FM.setTransform(layer, key, v, FM.time); FM.requestRender(); if (FM.timeline) FM.timeline.updatePlayhead(); }
  // X/Y setter that SNAPS to the shared align targets (centre / edges / this layer's keyframe
  // positions) so Move & Transform keeps things aligned just like canvas dragging, and flashes the
  // matching guide line on the canvas so you can see the snap. (Ezra)
  function mtSetXY(layer, key, v, typed) {
    if (typed) { mtSet(layer, key, v); return; }   // a TYPED value is exact — snapping/rounding silently rewrote it (545 became 540)
    let target = null;
    if (FM.snapAxis && magnetOn()) { const s = FM.snapAxis(layer, key, v, 8); v = s.v; if (s.hit) target = s.target; }
    if (FM.showAlignGuide) FM.showAlignGuide(key === 'x' ? target : null, key === 'y' ? target : null);
    mtSet(layer, key, Math.round(v));
  }

  /* #768 H5: a window resize changes the room every value box has (--insp-w follows the window), so it bumps this, and a box
     fitted before it is fitted again on its next refresh, exactly as every refresh did before (see refresh in mtVBox). */
  let _vboxFitGen = 0;
  window.addEventListener('resize', () => { _vboxFitGen++; });
  /* #768 H5, THE BOX'S OWN WIDTH (the coordinator's gap on the first version): the window is not the only thing that changes
     a value box's room. The panel or the row it sits in can narrow or widen with no window resize, and a box whose number
     stood still was then left fitted for the old width (before H5, the next scrub step happened to fit it again). Reading
     its width on every refresh would put back the very layout read H5 took out, so ONE ResizeObserver watches every box
     that has been fitted: it is told after layout, only when a box's size really changed, and a box whose width is not the
     one it was fitted at is fitted again then and there (fitVal never changes the box's own width: .mt-vbox is flex 1 with
     min-width 0 and the value is width 100%, so the refit cannot feed back into the observer). A box taken out of the page
     reads as size 0 to the observer, which lets it go, so a rebuilt panel's old boxes are not held. */
  const _vboxRO = (typeof ResizeObserver === 'function') ? new ResizeObserver(entries => {
    entries.forEach(en => {
      const v = en.target;
      if (!v.isConnected) { _vboxRO.unobserve(v); v._fitWatched = false; v._fitFor = null; return; }
      if (v._refitIfResized) v._refitIfResized();
    });
  }) : null;
  // A value box: shows the number (drag horizontally to scrub, tap to type) + a label beneath.
  function mtVBox(labelText, getVal, setVal, opts) {
    opts = opts || {}; const dp = opts.dp != null ? opts.dp : 1;
    const box = el('div', 'mt-vbox');
    const val = el('div', 'mt-vbox-val');
    val.tabIndex = 0;
    val.setAttribute('role', 'spinbutton');
    val.setAttribute('aria-label', labelText);
    if (Number.isFinite(opts.min)) val.setAttribute('aria-valuemin', String(opts.min));
    if (Number.isFinite(opts.max)) val.setAttribute('aria-valuemax', String(opts.max));
    const lab = el('div', 'mt-vbox-lab', labelText);
    // Move mode's X / Y / Z boxes double as the pad's mode switch (v5.43): the label under the
    // number is the target, NOT the number itself — tapping the number already opens the type-in
    // editor, and taking that over would trade one thing for another.
    //
    // That same name is now also the ROW SELECTOR: tapping it picks which property's keyframes
    // you are editing. The two live on one tap because they never disagree — the pad axis and the
    // selection are both "this is the channel I'm working on". Where a tap ALSO changes the axis it
    // selects rather than toggles, because that tap is unambiguously "I want this one".
    const selKey = (opts.kfKey && opts.layer) ? ('tf:' + opts.kfKey) : null;
    const selectable = !!(selKey && kfInScope(opts.layer, selKey));
    if (opts.axis) {
      lab.classList.add('mt-vbox-axis');
      const axisOn = (FM._mtAxis || 'xy') === opts.axis;
      box.classList.add(axisOn ? 'mt-axis-on' : 'mt-axis-off');   // the VALUE follows the axis too
      if (axisOn) lab.classList.add('on');
    }
    if (selectable) {
      const on = kfIsSel(opts.layer, selKey);
      lab.classList.add('kf-selectable');
      if (on) lab.classList.add('kf-sel');
      lab.setAttribute('role', 'button');
      lab.setAttribute('aria-pressed', String(on));
      lab.tabIndex = 0;
      lab.title = (on ? 'Editing ' + labelText + '. Tap to deselect' : 'Select ' + labelText)
        + (opts.axis ? (opts.axis === 'z' ? ' (and edit Z on the pad)' : ' (and edit X/Y on the pad)') : '')
        + '. Its keyframes become the ones you edit';
    } else if (opts.axis) {
      lab.title = opts.axis === 'z' ? 'Edit Z (depth) on the pad' : 'Edit X and Y on the pad';
    }
    if (opts.axis || selectable) {
      const onName = e => {
        e.stopPropagation();
        let axisChanged = false;
        if (opts.axis && (FM._mtAxis || 'xy') !== opts.axis) { FM._mtAxis = opts.axis; axisChanged = true; }
        if (selectable) kfSetSel(opts.layer, selKey, axisChanged ? 'on' : 'toggle');
        else FM.inspector.refresh();
      };
      lab.addEventListener('click', onName);
      // Space must not reach the window-level play/pause shortcut — see paramName.
      if (selectable) lab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onName(e); } });
    }
    const fmtS = () => round(getVal(), dp).toFixed(dp) + (opts.unit || '');
    /* THE NUMBER SHRINKS TO ITS BOX, it is never cut (queue 917 finding 8). Three boxes share the row
       between the pad's two button columns, so at 320px each is 59px wide — and an off-canvas X like
       -1234.5 needed 74, so the box showed "-1234." and spilled the 5 into its neighbour. No fixed size
       fits every value (it is whatever he types or drags to), so the box measures the text it was given
       and steps the type down only when it has to; a value that fits keeps the full 18px. The first
       call runs before the box is in the document (clientWidth 0), so it re-measures on the next frame. */
    const fitVal = () => {
      val._fitFor = null;   // #768 H5: what this box was last fitted for (see refresh); nothing until it is really measured
      val.style.fontSize = '';
      const room = val.clientWidth;
      if (!room) { if (!val._fitQueued) { val._fitQueued = true; requestAnimationFrame(() => { val._fitQueued = false; if (val.isConnected && val.clientWidth) fitVal(); }); } return; }
      val._fitFor = val.textContent + '\u0000' + _vboxFitGen;
      val._fitRoom = room;   // #768 H5: the width it was fitted at; the observer above fits it again at any other
      if (_vboxRO && !val._fitWatched) { val._fitWatched = true; _vboxRO.observe(val); }
      if (val.scrollWidth <= room) return;
      const cs = getComputedStyle(val);
      const inner = room - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const rg = document.createRange(); rg.selectNodeContents(val);
      const textW = rg.getBoundingClientRect().width;
      if (!(textW > 0) || !(inner > 0)) return;
      val.style.fontSize = Math.max(10, Math.floor(parseFloat(cs.fontSize) * inner / textW * 10) / 10) + 'px';
    };
    // #768 H5: the observer's call: a box now laid out at a width other than the one it was fitted at is fitted again (not while typed in)
    val._refitIfResized = () => { const w = val.clientWidth; if (w && w !== val._fitRoom && !val.isContentEditable) fitVal(); };
    /* #768 H5 (the 22 Oct hunt and its refuter): A BOX WHOSE NUMBER DID NOT CHANGE IS LEFT ALONE. With Move & Transform or
       Volume open, every scrub step runs FM.inspector.syncTransform → refreshAllBoxes → this, for every box: the text
       rewritten (a DOM mutation even when it is the same), the font size cleared and clientWidth and scrollWidth read, a
       forced layout per box per touch move (about two a frame on his phone), for a layer whose numbers cannot change. So
       when the text this would write is the text the box already shows AND was last fitted for, there is nothing to do:
       the same text in the same room fits the same way, and the aria values are the same number. The room changes with the
       window (_vboxFitGen, above), so a resize fits again on the next refresh as before, and with the box's own width (the
       observer, above), which fits it again the moment that width changes; a box that has never been
       measured (built before it was laid out, so fitVal found no room) has no _fitFor and is fitted by the next refresh as
       before; a box being typed in takes the old path untouched. A box whose number changed is written and fitted exactly
       as it always was. */
    const refresh = () => {
      const s = fmtS();
      if (!val.isContentEditable && val._fitFor === s + '\u0000' + _vboxFitGen && val.textContent === s) return;
      val.setAttribute('aria-valuenow', String(round(getVal(), dp)));
      val.setAttribute('aria-valuetext', s);
      if (!val.isContentEditable) { val.textContent = s; fitVal(); }
    };
    refresh(); box.appendChild(val); box.appendChild(lab);
    // Per-slider keyframe diamond (Ezra: "Every single Individual slider needs to have its own key
    // frames … moving the clip around and zooming in need to be seperate"). It keys ONLY opts.kfKey,
    // so X and Y are genuinely independent tracks — unlike the mode-level ◆, which keys every channel
    // in MT_PRIMARY at once and is what tied them together. The data model always supported this:
    // FM.setTransform/toggleKeyframe work on a single property.
    if (opts.kfKey && opts.layer) {
      const kL = opts.layer, kKey = opts.kfKey;
      const kf = el('button', 'mt-vbox-kf');
      kf.type = 'button';
      kf.innerHTML = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 .8 9.2 5 5 9.2.8 5z"/></svg>';
      const on = FM.hasKeyframeAt(kL.transform[kKey], FM.time);
      if (on) kf.classList.add('on');
      else if (FM.isAnimated(kL.transform[kKey])) kf.classList.add('anim');
      kf.title = (on ? 'Remove the ' : 'Add a ') + labelText + ' keyframe at the playhead';
      keyframeName(kf, labelText, () => kL.transform[kKey]);
      kf.addEventListener('click', (e) => {
        e.stopPropagation();
        if (kL.transform[kKey] == null) kL.transform[kKey] = MT_DEF[kKey];
        FM.toggleKeyframe(kL, kKey, FM.time);
        FM.requestRender();
        if (FM.timeline) FM.timeline.rebuild();
        FM.inspector.refresh();
        commitH();
      });
      box.appendChild(kf);
    }
    const clamp = mkClamp(opts.min, opts.max);
    let drag = null;
    // Dragging the number is a scrub too, so it flicks like every other one. It accumulates the
    // gesture rather than re-reading what it wrote — see scrubGesture for why the old way froze X/Y
    // on every snap target and made Samples immovable.
    const gest = scrubGesture(getVal, setVal, clamp);
    const applyDx = (dx) => {
      const alive = gest.apply(dx * (opts.scrub || 1));
      refresh(); if (opts.onScrub) opts.onScrub();
      return alive;
    };
    /* A TAP MUST NOT SETTLE INTO A REBUILD (queue 690, the #414 promise). This glide's pointerup is
       registered first, so it runs BEFORE the box's own — and a tap is a zero-velocity release, so it
       settled at once: commitH() + FM.inspector.refresh(), which threw the whole card away. The box's
       pointerup then opened the editor on the old, detached element, where focus() does nothing: one tap
       on X / Y / Z (or any of the 18 boxes built here) and no editor, no keyboard — exactly what #414 was
       ticked for, and what its own note warned a refresh would do: "it rebuilds the card, which would
       destroy the very element startEdit is about to focus". `drag` still marks a tap at that moment
       (the box's pointerup has not run yet), so a gesture that never moved skips the rebuild — and only
       the rebuild. The commit stays: history drops a snapshot identical to the last, so a tap that changed
       nothing adds no undo step, and one that interrupted a glide still banks where the glide stopped.
       A drag that moved, or a glide that runs on after the finger has gone, settles exactly as before. */
    const glide = attachGlide(val, applyDx, () => { gest.end(); commitH(); if (drag && !drag.moved) return; FM.inspector.refresh(); });
    /* ⚠️ ONE FINGER SCRUBS THE NUMBER (queue 690, real input). A second finger, a pinch or a resting thumb,
       replaced the grab and the value jumped by the gap between the fingers. While the first finger's capture is live
       (a real touch only: a synthetic pointer cannot be captured), every other finger is ignored. */
    const otherBoxFinger = e => !!(drag && drag.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && val.hasPointerCapture && val.hasPointerCapture(drag.pid));
    val.addEventListener('pointerdown', e => { if (otherBoxFinger(e)) { e.preventDefault(); return; } if (val.isContentEditable) { glide.cancelDrag(); return; } drag = { x: e.clientX, moved: false, pid: e.pointerId, kind: e.pointerType }; gest.begin(); try { val.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
    val.addEventListener('pointermove', e => {
      if (!drag || otherBoxFinger(e)) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { const moved = drag.moved; drag = null; glide.cancelDrag(); if (moved) { commitH(); FM.inspector.refresh(); } return; }
      const dx = e.clientX - drag.x; drag.x = e.clientX;
      if (!drag.moved && Math.abs(dx) > 2) drag.moved = true;
      if (drag.moved && dx) applyDx(dx);
    });
    // A TAP (never moved) opens the type-in editor and must not glide — cancel the momentum first.
    // EXCEPT on a box whose axis is not the live one. Ezra: "when pressing on z to edit its position and
    // same with X Y, you should be able to press on the number as well, not just the tiny little Z."
    // The original note here argued the number could not be the switch because tapping it already opens
    // the type-in editor — but that is only a conflict if both must happen on the same tap. Selecting
    // first and editing second resolves it and takes nothing away: the whole box is now the switch
    // instead of a 12px label, and typing into a box you were not already editing costs one extra tap.
    // Scrubbing by dragging the number is untouched either way.
    val.addEventListener('pointerup', e => {
      if (!drag || otherBoxFinger(e)) return;
      const moved = drag.moved;
      /* Cancelled while `drag` still says "tap": a wobble of a pixel or two can start a glide, and
         cancelDrag() settles it — which, with `drag` already cleared, would rebuild the card under the
         editor this tap is about to open (the settle above keys off `drag`). */
      if (!moved) glide.cancelDrag();
      drag = null;
      try { val.releasePointerCapture(e.pointerId); } catch (_) {}
      if (moved) return;
      /* SWITCHING AXIS AND TYPING ARE THE SAME TAP NOW (queue 414). Ezra: "The buttons that show a number
         for the position should be able to be tapped on and customised, so you can type exactly the number
         you want."
         Tap-to-type already existed on these boxes — but the X / Y / Z ones carry an `axis`, and this
         branch RETURNED after switching it, so on the position readouts a tap never reached the editor.
         "The buttons that show a number for the position" is precisely the set that had it swallowed.
         The refresh is dropped rather than moved: it rebuilds the card, which would destroy the very
         element startEdit is about to focus. The axis highlight is therefore a beat stale while you type,
         and corrects itself the moment you finish — `finish()` already calls refresh(). A stale highlight
         for the length of one edit is a much smaller thing than a control you cannot type into. */
      if (opts.axis) FM._mtAxis = opts.axis;
      startEdit();
    });
    val.addEventListener('pointercancel', e => { if (!drag || otherBoxFinger(e)) return; const moved = drag.moved; drag = null; glide.cancelDrag(); try { val.releasePointerCapture(e.pointerId); } catch (_) {} if (moved) { commitH(); FM.inspector.refresh(); } });   // OS-cancelled scrub commits its value to history (never opens the editor)
    function startEdit() {
      val.contentEditable = 'true'; val.classList.add('editing'); val.textContent = String(round(getVal(), dp)); val.focus();
      const r = document.createRange(); r.selectNodeContents(val); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      const finish = commit => { val.removeEventListener('blur', onBlur); val.removeEventListener('keydown', onKey); val.contentEditable = 'false'; val.classList.remove('editing'); if (commit) { const n = parseFloat(val.textContent); if (!isNaN(n)) { setVal(clamp(n), true); commitH(); } } refresh(); FM.inspector.refresh(); };
      const onBlur = () => finish(true);
      const onKey = e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
      val.addEventListener('blur', onBlur); val.addEventListener('keydown', onKey);
    }
    val.addEventListener('keydown', e => {
      if (val.isContentEditable) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        if (opts.axis) FM._mtAxis = opts.axis;
        startEdit();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        const step = Math.pow(10, -dp) * (e.shiftKey ? 10 : 1);
        setVal(clamp(getVal() + (e.key === 'ArrowUp' ? step : -step)), true);
        refresh();
        if (opts.onScrub) opts.onScrub();
        commitH();
      }
    });
    box._refresh = refresh; return box;
  }

  /* #1306, ONE FEEL (PICKS row 162's hand, as #1290 gave every tickStrip ruler here): under the new look the strip under a size box
     (Move & Transform's Size and Skew, the Width and Height of a photo's or a video's Customise Shape) is the tape every other ruler
     is: tickStrip with rulerV2Strip's hand. It is pushed LEFT to raise, it stands where its number is, and it holds, glides, turns with
     the wheel, takes the keyboard and types in the box over it (a double-click, a second quick tap on a phone). mtScrub's band, below,
     has no place of its own and is pushed RIGHT to raise; with the look off it is what these pages keep, to the element.
     `t` is the tape's own side of it, in the unit one of its notches stands for (1 % of a size, 1° of a skew, a pixel of a crop):
       per     how many of them the value mtScrub reads is worth (100 for a scale, where 1 is 100 %)
       fine    the slow drag's grid: the smallest change the boxes over it show, so it never rests between two numbers they can tell apart
       q       units to a 7 px notch, where tickQuantum would coarsen them (a size has no greatest, so its tape is long)
       dflt    where a slow drag holds; label, unit: what a screen reader says; box(): the number box it types in
     A setter with no greatest of its own gets a tape to MT_TAPE_TOP, or to the value it holds where that is more. */
  const MT_TAPE_TOP = 100000;
  function mtTape(getVal, setVal, onChange, lim, t) {
    const per = t.per || 1, now = () => { const v = Math.round(getVal() * per * 1e6) / 1e6; return isFinite(v) ? v : 0; };
    const strip = tickStrip({
      min: lim.min * per, max: Math.max(lim.max != null ? lim.max * per : MT_TAPE_TOP, now()), step: 1, unit: t.unit, dflt: t.dflt, q: t.q || 0,
      read: now, apply: v => { setVal(v / per); if (onChange) onChange(); }, release: () => { commitH(); if (onChange) onChange(); }
    });
    rulerV2Strip(strip, null, {
      label: t.label, fine: t.fine,
      type: () => { const b = t.box && t.box(), n = b && b.querySelector('.mt-vbox-val'); if (n) n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }
    });
    const host = el('div', 'mt-tape'); host.appendChild(strip);
    /* the value changed elsewhere (typed, the canvas's handles, the playhead on a keyframed one): the tape goes to it, as its box does.
       One that already says this number is left alone, as a box is (#768 H5): the page's refresh runs on every move of the playhead */
    host._refresh = () => { const v = now(), V = strip._v2; if (V && V.hit.getAttribute('aria-valuenow') === String(v)) return; strip._sync(v); if (V) V.again(); };
    return host;
  }
  /* a size's slow grid, in percent: a tenth of a pixel of the side SIDE px long, which is what its box shows, as one part of a whole
     percent, so a whole percent (and 100 % itself) is always one of its places */
  const mtTapeTenth = side => 1 / Math.max(1, Math.floor(side / 10));

  // A horizontal tick-strip you drag to scrub a value.
  // The ruler TRAVELS under the fixed centre line, and a flick keeps gliding and eases to a stop, the
  // same way the timeline does (Ezra: "stiff and don't actually show any movement… should glide
  // slightly, like how the timeline does when you do a hard swipe"). The strip used to be a static
  // texture: only the number above it changed, so the control gave no sense of having moved at all,
  // and a big change meant many short drags because a fast one was worth no more than a slow one.
  // `lim` are the setter's OWN limits, restated so the gesture stops accumulating where the value
  // stops moving. Without them a drag far past an end banks travel that has to be un-dragged first.
  function mtScrub(getVal, setVal, scrub, onChange, lim, tape) {
    if (tape && frameLook()) return mtTape(getVal, setVal, onChange, lim, tape);   // #1306
    const strip = el('div', 'mt-scrub'); strip.appendChild(el('div', 'mt-scrub-ticks')); strip.appendChild(el('div', 'mt-scrub-mid'));
    let drag = null, offset = 0;
    // Both background layers (coarse + fine ruling) scroll together. Only the X longhand is set, so
    // the shorthand's `center` Y survives; repeat-x means the offset can grow forever without a seam.
    const paint = () => { strip.style.backgroundPositionX = offset + 'px, ' + offset + 'px'; };
    // Apply dx SCREEN pixels of scrub. Returns false when the value refused to move (clamped at its
    // end) so the glide can die there instead of spinning against a wall.
    const gest = scrubGesture(getVal, setVal, lim ? mkClamp(lim.min, lim.max) : null);
    const applyDx = (dx) => {
      const alive = gest.apply(dx * scrub);
      /* THE STRIP STOPS WHEN THE VALUE DOES (queue 347). Ezra: *"Make it so the sliders here and
         everywhere actually stop when you reach the limit, currently it keeps letting you swipe"*.
         `offset` advanced unconditionally, so at a hard limit the value pinned correctly and the ticks
         under your finger kept sliding — which reads as "still responding" while nothing changes.
         `gest.apply` already returns false for exactly this case; nothing was listening. One line, and
         it fixes every scrubber at once because they all share this one. */
      if (alive) { offset += dx; paint(); }
      if (onChange) onChange();
      return alive;
    };
    // Same momentum as every other scrubber — one implementation, so they cannot drift apart in feel.
    const glide = attachGlide(strip, applyDx, () => { gest.end(); commitH(); if (onChange) onChange(); });
    /* ⚠️ ONE FINGER SCRUBS THE STRIP (queue 690, real input). A second finger, a pinch or a resting thumb,
       replaced the grab and the value jumped by the gap between the fingers. While the first finger's capture is live
       (a real touch only: a synthetic pointer cannot be captured), every other finger is ignored. */
    const otherScrubFinger = e => !!(drag && drag.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && strip.hasPointerCapture && strip.hasPointerCapture(drag.pid));
    strip.addEventListener('pointerdown', e => {
      if (otherScrubFinger(e)) { e.preventDefault(); return; }
      drag = { x: e.clientX, pid: e.pointerId, kind: e.pointerType }; gest.begin();
      try { strip.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    strip.addEventListener('pointermove', e => {
      if (!drag || otherScrubFinger(e)) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { drag = null; glide.cancelDrag(); commitH(); if (onChange) onChange(); return; }
      const dx = e.clientX - drag.x; drag.x = e.clientX;
      if (dx) applyDx(dx);
    });
    strip.addEventListener('pointerup', e => { if (!drag || otherScrubFinger(e)) return; drag = null; try { strip.releasePointerCapture(e.pointerId); } catch (_) {} });
    strip.addEventListener('pointercancel', e => { if (!drag || otherScrubFinger(e)) return; drag = null; glide.cancelDrag(); try { strip.releasePointerCapture(e.pointerId); } catch (_) {} commitH(); if (onChange) onChange(); });
    return strip;
  }

  // ===== "Edit Shape" for media (photo/video) = a Size editor =====
  // "Edit Shape" for media = a CROP editor. Width/Height are the crop-frame size in SOURCE pixels;
  // shrinking them crops the photo/video (the content is NOT scaled — you just see less of it). The two
  // top-right controls (aspect-ratio lock + size-from-edge/center) and a keyframe + easing rail that
  // keyframes the crop. Both toggle states are session tools (like the MT mode), not saved.
  let _szLock = true, _szEdge = false;
  const ES_ICONS = {
    center: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="1.5"/><circle cx="12" cy="12" r="2.3" fill="currentColor" stroke="none"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/></svg>',
    edge:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="1.5"/><circle cx="6.6" cy="6.6" r="2" fill="currentColor" stroke="none"/><path d="M11 6.6h9M6.6 11v9"/></svg>',
    crop:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 2v13a2 2 0 0 0 2 2h13M2 7h13a2 2 0 0 1 2 2v13"/></svg>',
  };
  function cropMediaOf(layer) { const m = FM.media && FM.media.get(layer.id); return (m && m.width && m.height) ? m : null; }
  const DSRC_SEEK = new WeakMap();   // #1286: a video element -> the one 'seeked' listener redrawing its whole-clip preview
  function ensureCrop(layer) { const m = cropMediaOf(layer); if (!m) return null; if (!layer.crop) layer.crop = { x: 0, y: 0, w: m.width, h: m.height }; return m; }
  /* RESET AND CROP TO CANVAS WRITE THE RECT PER FIELD, like the scrubbers (queue 719, hunt HIGH #2). They did
     `layer.crop = {…}` — a whole-object replace — so a keyframed crop (the hint under the buttons says "Crop is
     keyframed") lost every keyframe on x, y, w and h in one tap, silently, with only undo to bring them back.
     Through FM.setProp a plain field is set and a keyframed one gets a key at the playhead: exactly what
     dragging the width scrubber does, so the two buttons and the scrubbers are one behaviour again. */
  function writeCropRect(layer, r) {
    if (!ensureCrop(layer)) { layer.crop = { x: r.x, y: r.y, w: r.w, h: r.h }; return; }
    ['x', 'y', 'w', 'h'].forEach(k => FM.setProp(layer.crop, k, r[k], FM.time));
  }

  // The two top-right controls (aspect lock + size origin). Built here so the inspector header can
  // place them at the far top-right. Toggling re-renders the panel + canvas.
  function cropToggles(layer) {
    const top = el('div', 'es-toprow');
    const aspectBtn = el('button', 'es-toggle es-aspect' + (_szLock ? ' on' : ''));
    aspectBtn.innerHTML = frameLinkIcon(_szLock, MT_ICONS.link);   // #1255 S70: under the look the drawing says linked or apart (rule 23)
    aspectBtn.title = _szLock ? 'Aspect Ratio Locked: the crop keeps its ratio' : 'Resize Freely: crop each side on its own';
    aspectBtn.addEventListener('click', () => { _szLock = !_szLock; if (FM.toast) FM.toast(_szLock ? 'Aspect Ratio Locked' : 'Resize Freely'); FM.inspector.refresh(); });
    const originBtn = el('button', 'es-toggle' + (_szEdge ? '' : ' on'));
    originBtn.innerHTML = _szEdge ? ES_ICONS.edge : ES_ICONS.center;
    originBtn.title = _szEdge ? 'Size from edge: the crop grows from the top-left corner' : 'Size from center: the crop grows around the middle';
    originBtn.addEventListener('click', () => { _szEdge = !_szEdge; if (FM.toast) FM.toast(_szEdge ? 'Size from edge' : 'Size from center'); FM.inspector.refresh(); });
    top.appendChild(aspectBtn); top.appendChild(originBtn);
    return top;
  }
  FM._inspectorCropToggles = cropToggles;   // the inspector header uses this to place the toggles top-right

  function mediaSizePanel(layer, body) {
    const m = cropMediaOf(layer);   // read-only — don't stamp a crop onto the layer just for viewing
    if (!m) { body.appendChild(el('div', 'insp-hint', 'This clip has no picture to crop.')); return; }
    const MW = m.width, MH = m.height;
    const CK = ['w', 'h', 'x', 'y'];
    const def = k => (k === 'w' ? MW : k === 'h' ? MH : 0);

    const panel = el('div', 'mt-panel es-media');
    const row = el('div', 'es-body');
    /* #1255 IK2 ACTIONS FIRST, ONE SIZE PAIR (1255-PICKS.md 3.7, "Do IK2"; boards inspector2/IK2-dark-phone, inspector3/IK2r-dark-phone,
       IK2r-light-phone): under the new look the aspect lock is the LINK between Width and Height (rule 23), in place of the header's
       toggle, and on a phone the keyframe and easing buttons go up into the header beside the size origin, as the board draws them.
       The link is the same _szLock the header toggle flips, so linked still means one strip that scales both and keeps the ratio.
       Only while the look is on (FM.newLook.on()); with it off this page is today's to the element. The layout is
       tools/look/layout/inspector.css; on a computer the link is not drawn and the header keeps its toggle (IK-REC there is not built). */
    const lookOn = !!(FM.newLook && FM.newLook.on && FM.newLook.on());
    const lookPhone = lookOn && !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);

    // left rail — keyframe the crop + easing curve
    const left = el('div', 'mt-rail mt-rail-left');
    const anim = !!layer.crop && CK.some(k => FM.isAnimated(layer.crop[k]));
    const onHere = !!layer.crop && CK.some(k => FM.hasKeyframeAt(layer.crop[k], FM.time));
    const kfBtn = el('button', 'mt-kf' + (anim ? ' active' : '') + (onHere ? ' here' : ''), '◆');
    kfBtn.title = onHere ? 'Remove crop keyframe at playhead' : 'Keyframe the crop at the playhead';
    keyframeName(kfBtn, 'Crop', () => CK.map(k => layer.crop && layer.crop[k]));
    kfBtn.addEventListener('click', () => {
      ensureCrop(layer);
      CK.forEach(k => { if (layer.crop[k] == null) layer.crop[k] = def(k); });
      const has = CK.some(k => FM.hasKeyframeAt(layer.crop[k], FM.time));   // add unless already there → then remove
      CK.forEach(k => { const kh = FM.hasKeyframeAt(layer.crop[k], FM.time); if ((!has && !kh) || (has && kh)) FM.toggleProp(layer.crop, k, FM.time, def(k)); });
      FM.requestRender(); if (FM.timeline) FM.timeline.rebuild(); FM.inspector.refresh(); commitH();
    });
    left.appendChild(kfBtn);
    /* THE EASING BUTTON EXPLAINS ITSELF INSTEAD OF LATCHING A FLAG NOTHING CAN HONOUR.
     * This panel deliberately does not stamp a crop onto the layer just to display one, so layer.crop
     * is undefined until you keyframe or resize. The sub-view that draws the easing graph is gated on
     * layer.crop existing — but the click set FM._cropEasing unconditionally, and nothing cleared it.
     * So the first tap was silently dead, the flag stayed true, and the NEXT refresh that happened
     * once a crop existed swapped the panel out: you pressed the keyframe diamond and the crop editor
     * you were working in vanished into an easing graph you never asked for. Same jump after dragging
     * Width or Height, which also creates the crop and refreshes.
     * Dimmed-and-explains-itself is the convention already used by the motion-path button a few
     * hundred lines down, for the same "not ready yet" reason. */
    const cropReady = !!layer.crop;
    const easeBtn = el('button', 'mt-ease' + (cropReady ? '' : ' mt-dim')); easeBtn.innerHTML = MT_ICONS.ease;
    easeBtn.title = cropReady ? 'Easing curve' : 'Keyframe the crop first (tap ◆), then shape its easing here';
    if (!cropReady) easeBtn.style.opacity = '0.38';
    easeBtn.addEventListener('click', () => {
      if (!layer.crop) { if (FM.toast) FM.toast('Keyframe the crop first (tap ◆), then shape its easing here', 2400); return; }
      FM._cropEasing = true; FM.inspector.refresh();
    });
    left.appendChild(easeBtn);
    row.appendChild(left);
    /* IK2: up into the header; the rail left empty is not drawn. S70 (round 3, IK2r-dark-desk): on the computer's card too, where the
       header is the card's row 2 and these are the page's own buttons at its right */
    const headTools = (lookPhone || (lookOn && fullWanted())) && root ? root.querySelector(':scope > .cat-head-row > .es-toprow') : null;
    if (headTools) headTools.prepend(kfBtn, easeBtn);

    // center — Width / Height crop boxes (source px)
    const cur = () => FM.cropOf(layer, FM.time);
    const getW = () => Math.round(cur().w), getH = () => Math.round(cur().h);
    let boxW, boxH, keptSync = null, tapeSync = null;   // keptSync: #1286's kept area on the whole-clip preview, moved as Width and Height scrub; tapeSync: #1306's tapes
    const syncAll = () => { if (boxW) boxW._refresh(); if (boxH) boxH._refresh(); if (tapeSync) tapeSync(); if (keptSync) keptSync(); FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); };
    /* The locked ratio is captured ONCE and held for the whole drag. It used to be re-derived from the
     * CURRENT crop on every call — `c.h / c.w` — while the same call wrote back an integer-rounded
     * height, so each step's rounding became the next step's ratio and the error compounded across
     * the hundreds of pointermove events in one gesture. Measured on a 1920x1080 source: a slow drag
     * from Width 1920 down to 1016 produced h=508 instead of 572, i.e. 16:9 had decayed to 2:1; and
     * dragging to the minimum and back up produced a 901x901 SQUARE, because once the height bottoms
     * out on the Math.max(1, …) floor while the width is still large, the derived ratio collapses to
     * 1:1 and never recovers. The lock button went on saying the ratio was held throughout.
     *
     * `lockR` lives in this panel-builder scope, which is rebuilt on every FM.inspector.refresh() —
     * and a scrub release refreshes. So its lifetime IS the gesture, with no new plumbing, and
     * toggling the lock (which also refreshes) re-derives it, which is what you want after resizing
     * freely. A clamped step no longer poisons the next one: nw is re-derived from the fixed ratio,
     * so dragging back up restores the shape instead of keeping the square. */
    let lockR = null;
    function resizeCrop(axis, V) {
      ensureCrop(layer);
      const c = cur(); let nw = c.w, nh = c.h;
      if (lockR == null) lockR = (c.w > 0 && c.h > 0) ? (c.h / c.w) : (MW > 0 ? MH / MW : 1);
      if (axis === 'w') { nw = Math.max(1, Math.min(MW, Math.round(V))); if (_szLock) nh = Math.max(1, Math.min(MH, Math.round(nw * lockR))); }
      else { nh = Math.max(1, Math.min(MH, Math.round(V))); if (_szLock) nw = Math.max(1, Math.min(MW, Math.round(nh / lockR))); }
      let nx, ny;
      if (_szEdge) { nx = c.x; ny = c.y; }                                   // keep the top-left corner
      else { nx = Math.round(c.x + c.w / 2 - nw / 2); ny = Math.round(c.y + c.h / 2 - nh / 2); }   // keep centre
      nx = Math.max(0, Math.min(MW - nw, nx)); ny = Math.max(0, Math.min(MH - nh, ny));
      FM.setProp(layer.crop, 'w', nw, FM.time); FM.setProp(layer.crop, 'h', nh, FM.time);
      FM.setProp(layer.crop, 'x', nx, FM.time); FM.setProp(layer.crop, 'y', ny, FM.time);
    }
    boxW = mtVBox('Width', getW, v => resizeCrop('w', v), { dp: 0, min: 1, max: MW, onScrub: syncAll });
    boxH = mtVBox('Height', getH, v => resizeCrop('h', v), { dp: 0, min: 1, max: MH, onScrub: syncAll });
    const center = el('div', 'mt-center');
    const boxes = el('div', 'es-boxes'); boxes.appendChild(boxW);
    if (lookOn) {
      const lk = el('button', 'es-link' + (_szLock ? ' on' : ''));
      lk.type = 'button'; lk.innerHTML = frameLinkIcon(_szLock, MT_ICONS.link);   // S70: broken chain while unlinked
      lk.title = _szLock ? 'Width and height linked: the crop keeps its ratio' : 'Width and height apart: crop each side on its own';
      lk.setAttribute('aria-pressed', _szLock ? 'true' : 'false');
      lk.addEventListener('click', () => { _szLock = !_szLock; if (FM.toast) FM.toast(_szLock ? 'Aspect Ratio Locked' : 'Resize Freely'); FM.inspector.refresh(); });
      boxes.appendChild(lk);
    }
    boxes.appendChild(boxH);
    center.appendChild(boxes);

    /* Width and Height get their own scrub strips, exactly like Move & Transform's Size — the two
     * number boxes on their own gave you no way to ease a crop in, only to type at it. (#67)
     * Aspect LOCKED is one strip (both edges move together, which is what the lock means); Resize
     * Freely opens a second strip below it so the two axes are independent — the same shape the
     * unlinked Size control already uses, so the gesture is learned once.
     * Rate is derived from the SOURCE size, not fixed: a crop is measured in source pixels, so a
     * constant px-per-finger-px would crawl on a 4K frame and bolt on a small one. */
    const control = el('div', 'mt-control');
    const rateW = Math.max(0.25, MW / 1400), rateH = Math.max(0.25, MH / 1400);
    const tapeW = { label: _szLock ? 'Width and height together' : 'Width', unit: 'px', fine: 1, box: () => boxW }, tapeH = { label: 'Height', unit: 'px', fine: 1, box: () => boxH };   // #1306
    if (_szLock) {
      control.appendChild(mtScrub(getW, v => resizeCrop('w', v), rateW, syncAll, { min: 1, max: MW }, tapeW));
    } else {
      control.classList.add('mt-control-dual');
      control.appendChild(mtScrub(getW, v => resizeCrop('w', v), rateW, syncAll, { min: 1, max: MW }, tapeW));
      control.appendChild(mtScrub(getH, v => resizeCrop('h', v), rateH, syncAll, { min: 1, max: MH }, tapeH));
    }
    tapeSync = () => control.querySelectorAll(':scope > .mt-tape').forEach(t => t._refresh());
    center.appendChild(control);

    // Free crop (not in [the reference app]) — drag a box right on the playback area, iPhone-style.
    const tools = el('div', 'es-crop-tools');
    const openFree = () => { leaveFxBrowser(); if (FM.cropTool) FM.cropTool.start(layer.id); };   // this button's, and #1286's whole-clip preview's below
    const freeBtn = el('button', 'btn es-freecrop'); freeBtn.innerHTML = ES_ICONS.crop + '<span>Free crop</span>';
    freeBtn.title = 'Drag a crop box directly on the video';
    freeBtn.addEventListener('click', openFree);
    tools.appendChild(freeBtn);
    /* ⚠️ CROP TO CANVAS (queue 580). Ezra: *"Add an option to the customise shape menu similar to the
       free crop button but an option to crop to canvas size."* He named the surface, the neighbour and
       the behaviour, so this sits beside Free crop and does the one thing.
       **"Canvas size" is the project's SHAPE, not its pixel count.** A 1080x1920 project and a 1920x1080
       clip do not share a single dimension, so copying width and height literally would be meaningless —
       what he wants is the clip cropped so it fills the canvas without bars. So: the LARGEST rect with
       the project's aspect ratio that still fits inside the source, centred.
       ⚠️ **It writes the same `layer.crop` source-pixel rect the free tool writes** — one representation,
       so Reset, the scrubbers and the crop overlay all keep working with no second code path.
       ⚠️ **Centred, and it never invents pixels:** the rect is clamped inside the source either way round
       (portrait-in-landscape takes the full height, landscape-in-portrait the full width), so it can only
       ever remove picture, never stretch it. */
    const canvasBtn = el('button', 'btn es-cropcanvas');
    canvasBtn.innerHTML = ES_ICONS.crop + '<span>Crop to canvas</span>';
    canvasBtn.title = 'Crop to the project’s shape, centred, so the layer fills the canvas with no bars';
    canvasBtn.addEventListener('click', () => {
      const P = FM.scene && FM.scene.project;
      writeCropRect(layer, FM.cropToCanvasRect(MW, MH, P && P.width, P && P.height));   // queue 719: per field — a keyframed crop keeps its keyframes
      FM.requestRender();
      if (FM.canvasEdit) FM.canvasEdit.update();
      FM.inspector.refresh();
      commitH();
    });
    tools.appendChild(canvasBtn);
    const cr0 = cur();
    if (!(cr0.w >= MW - 0.5 && cr0.h >= MH - 0.5)) {   // show Reset only when actually cropped
      const resetBtn = el('button', 'btn es-cropreset', 'Reset');
      if (lookOn) resetBtn.innerHTML = FRAME_ICO.corners + '<span>Reset</span>';   // S70 must-fix 3a: its drawing, as its two neighbours have
      resetBtn.title = 'Show the whole frame again';
      resetBtn.addEventListener('click', () => { writeCropRect(layer, { x: 0, y: 0, w: MW, h: MH }); FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); FM.inspector.refresh(); commitH(); });
      tools.appendChild(resetBtn);
    }
    center.appendChild(tools);
    /* THE PLAYHEAD MOVES WITHOUT A REBUILD OF THIS PAGE, and a keyframed crop is another rect at each moment: the W and H figures (on
       every screen, the look on or off) and #1286's kept area below (where it is built) are read again together, so the picture and its
       numbers never disagree. While Free crop is open on the clip FM.cropOf answers the whole frame, for the canvas's sake only: the
       page then keeps the crop the tool opened on, and Done or Cancel rebuilds it. updateReadout (js/app.js) calls the hook on every
       time change, by a step, a scrub or a played frame, for a video and a picture alike (a picture clip never has a 'seeked' to wait
       for), as Move & Transform and Volume have theirs called. No-op once this page is gone. */
    const follow = () => { if (layer._cropEditing) return; boxW._refresh(); boxH._refresh(); if (tapeSync) tapeSync(); if (keptSync) keptSync(); };
    FM.inspector.syncTransform = () => { if (document.contains(panel)) follow(); };
    /* #1286, IK2r DESK (board inspector3/IK2r-dark-desk .dsrc): on a computer under the new look the page opens with the WHOLE clip,
       its frame at the playhead uncropped, and the kept area on it: outlined in white, the rest dimmed, as the board draws it. Nothing
       is dragged on it; a click anywhere on it opens Free crop, by the button's own function. The kept area is read off FM.cropOf
       again whenever the crop or the time changes: as Width and Height scrub (syncAll), on every move of the playhead (the hook
       above), after a video's seek, and by the page's own rebuild, which Reset, Crop to canvas, Free crop's Done,
       undo and redo all end in. Customise Shape is a big sub-menu, so it lives in the full-height card (under #1347's PC layout, the
       full-height left panel). With the look off, and on a phone, nothing here is built. */
    if (lookOn && fullWanted()) {
      const box = el('div', 'es-dsrc'), src = el('div', 'es-src'), kept = el('b', 'es-kept');
      /* pressed as the app's other clickable boxes are (paramName): a button by its role, reached with Tab, Enter and Space press it,
         and the key stops here, because the app's Space lives on window and would start playback with the same press */
      box.title = 'Free crop'; box.tabIndex = 0;
      box.setAttribute('role', 'button'); box.setAttribute('aria-label', 'Free crop. The whole clip, with the kept area');
      box.addEventListener('click', openFree);
      box.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openFree(); } });
      src.style.aspectRatio = MW + ' / ' + MH;
      src.style.width = 'min(calc(100% - 24px), ' + (Math.round(274 * MW / MH * 100) / 100) + 'px)';   // the board's 274 px tall clip, narrower where the card is
      const cv = document.createElement('canvas');
      cv.height = Math.max(1, Math.min(Math.round(MH), 548)); cv.width = Math.max(1, Math.round(cv.height * MW / MH));
      const paint = () => { try { const g2 = cv.getContext('2d'); if (g2 && m.el) { g2.clearRect(0, 0, cv.width, cv.height); g2.drawImage(m.el, 0, 0, cv.width, cv.height); } } catch (e) {} };
      paint();
      if (m.el && typeof m.el.addEventListener === 'function') {
        if (m.kind === 'video') {
          /* a video's frame comes later than the page: drawn again when it has one and after every seek (a playhead move), by ONE
             listener per video, which the next build replaces and which lets go once its preview has left the page */
          if (m.el.readyState < 2) m.el.addEventListener('loadeddata', paint, { once: true });
          const was1286 = DSRC_SEEK.get(m.el); if (was1286) m.el.removeEventListener('seeked', was1286);
          const onSeek = () => { if (!cv.isConnected) { m.el.removeEventListener('seeked', onSeek); if (DSRC_SEEK.get(m.el) === onSeek) DSRC_SEEK.delete(m.el); return; } paint(); follow(); };
          DSRC_SEEK.set(m.el, onSeek); m.el.addEventListener('seeked', onSeek);
        } else if (m.el.complete === false) m.el.addEventListener('load', paint, { once: true });   // a picture still loading
      }
      keptSync = () => {
        const c = cur(), pc = (v, of) => (Math.max(0, Math.min(1, v / of)) * 100) + '%';
        kept.style.left = pc(c.x, MW); kept.style.top = pc(c.y, MH); kept.style.width = pc(c.w, MW); kept.style.height = pc(c.h, MH);
      };
      keptSync();
      src.append(cv, kept); box.appendChild(src);
      center.prepend(box);
    }
    if (anim) center.appendChild(el('div', 'insp-hint', 'Crop is keyframed: it animates between keyframes along the easing curve.'));
    row.appendChild(center);
    panel.appendChild(row);
    body.appendChild(panel);
  }

  // ===== "Edit Points" panel — edits the point selected on the canvas overlay =====
  // Tap a point on the canvas to select it (green); drag it there, or nudge it here with the X/Y
  // boxes / trackpad. Tap a hollow ring to ADD a point on the curve; ⊖ (or double-tap) deletes.
  // Curve/Corner set whether the outline flows through the point or bends hard at it.
  const PEP_ICONS = {
    curve: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 17c5-10 13-10 18 0"/><circle cx="12" cy="9.5" r="2.2" fill="currentColor" stroke="none"/></svg>',
    corner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18 12 7l8 11"/><rect x="9.8" y="4.8" width="4.4" height="4.4" fill="currentColor" stroke="none"/></svg>',
    del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/></svg>',
  };
  /* Keyframe a shape's POINT SET (queue 254 — "edit points has literally no keyframe functionality").
   * Deliberately the same shape as toggleMaskPathKf above, because it is the same problem: the value
   * is a whole path, not a number, so FM.toggleProp/evalProp would NaN it. Seeds through
   * FM.evalShapeSubs so pressing ◆ between keys captures the shape you can SEE.
   * A keyframe holds the WHOLE point set rather than one vertex — a per-point track would need stable
   * identity for every vertex across every key, and inserting a point mid-path silently renumbers
   * everything after it. Removing the last keyframe reverts to a plain static array. */
  function cloneSubs(s) { return (Array.isArray(s) ? s : []).map(pl => (Array.isArray(pl) ? pl : []).map(p => Array.isArray(p) ? p.slice() : p)); }
  function toggleShapeSubsKf(layer, t) {
    const cur = cloneSubs(FM.evalShapeSubs ? FM.evalShapeSubs(layer, t) : []);
    const p = layer.subs;
    if (!p || Array.isArray(p)) {
      if (!cur.length) { if (FM.toast) FM.toast('This shape has no points to animate'); return; }
      layer.subs = { kf: [{ t: t, v: cur, e: 'linear' }] };
      layer.points = null;              // subs win in traceShapePath; don't leave a stale single path
      return;
    }
    if (!Array.isArray(p.kf)) return;
    const hit = p.kf.find(k => Math.abs(k.t - t) < FM._halfFrame());   // #1197, as the mask path's
    if (hit) { p.kf = p.kf.filter(k => k !== hit); if (!p.kf.length) layer.subs = cloneSubs(hit.v); return; }
    p.kf.push({ t: t, v: cur, e: 'linear' }); p.kf.sort((a, b) => a.t - b.t);
  }

  function editPointsTools(layer, body) {
    const pe = FM.pointEdit;
    const panel = el('div', 'mt-panel pep-panel');

    // left rail — keyframe the point set, then curve / corner / delete for the selected point
    const left = el('div', 'mt-rail mt-rail-left');
    const subsAnim = !!(FM.isAnimated && FM.isAnimated(layer.subs));
    const subsHere = subsAnim && FM.hasKeyframeAt(layer.subs, FM.time);
    const kfBtn = el('button', 'mt-kf' + (subsAnim ? ' active' : '') + (subsHere ? ' here' : ''), '◆');
    keyframeName(kfBtn, 'Points', () => layer.subs);
    kfBtn.title = subsHere ? 'Remove the point keyframe at the playhead'
      : subsAnim ? 'Keyframe these points at the playhead'
      : 'Animate the points: adds a keyframe at the playhead';
    kfBtn.addEventListener('click', () => {
      toggleShapeSubsKf(layer, FM.time);
      commitH(); FM.requestRender(); FM.inspector.refresh();
      if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
    });
    left.appendChild(kfBtn);
    const curveBtn = el('button', 'pep-btn'); curveBtn.innerHTML = PEP_ICONS.curve; curveBtn.title = 'Curve: the outline flows smoothly through this point';
    const cornerBtn = el('button', 'pep-btn'); cornerBtn.innerHTML = PEP_ICONS.corner; cornerBtn.title = 'Corner: the outline bends hard at this point';
    const delBtn = el('button', 'pep-btn pep-del'); delBtn.innerHTML = PEP_ICONS.del; delBtn.title = 'Delete this point (double-tapping it on the canvas works too)';
    curveBtn.addEventListener('click', () => { pe.setSelSmooth(true); });
    cornerBtn.addEventListener('click', () => { pe.setSelSmooth(false); });
    delBtn.addEventListener('click', () => { pe.delSel(); });
    left.append(curveBtn, cornerBtn, delBtn);
    panel.appendChild(left);

    // center — X/Y of the selected point (project px) + trackpad
    const center = el('div', 'mt-center');
    const values = el('div', 'mt-values');
    const bx = mtVBox('X', () => { const s = pe.getSel(); return s ? s.x : 0; }, v => { const s = pe.getSel(); if (s) pe.setSelPos(v, s.y); }, { dp: 1, scrub: 1 });
    const by = mtVBox('Y', () => { const s = pe.getSel(); return s ? s.y : 0; }, v => { const s = pe.getSel(); if (s) pe.setSelPos(s.x, v); }, { dp: 1, scrub: 1 });
    values.append(bx, by); center.appendChild(values);
    const pad = padMark(el('div', 'mt-trackpad'), 'Swipe here to move the point');   // #1255: the mark, not the sentence
    const sens = ((FM.scene.project.width || 1080) / 300);
    let pd = null;
    /* ⚠️ ONE FINGER MOVES THE POINT (queue 690, real input, round two). This pad steps from the LAST event, so a second
       finger that touched it mid-swipe restarted it from itself, and the first finger's next move then read the whole gap
       between his fingers as travel: the point leapt by that gap x 3.6. While the first finger's capture is live (a real
       touch only: a synthetic pointer cannot be captured), every other finger is ignored — the Move pad's gate. */
    const otherPtFinger = e => !!(pd && pd.ptype === 'touch' && e.pointerType === 'touch' && e.pointerId !== pd.pid && pad.hasPointerCapture && pad.hasPointerCapture(pd.pid));
    pad.addEventListener('pointerdown', e => { if (otherPtFinger(e)) { e.preventDefault(); return; } pd = { x: e.clientX, y: e.clientY, pid: e.pointerId, ptype: e.pointerType }; try { pad.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
    pad.addEventListener('pointermove', e => {
      if (!pd || otherPtFinger(e)) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { pd = null; pe.commit(); return; }
      pe.moveSel((e.clientX - pd.x) * sens, (e.clientY - pd.y) * sens);
      pd.x = e.clientX; pd.y = e.clientY;
    });
    pad.addEventListener('pointerup', e => { if (!pd || otherPtFinger(e)) return; pd = null; try { pad.releasePointerCapture(e.pointerId); } catch (_) {} pe.commit(); });
    pad.addEventListener('pointercancel', e => { if (!pd || otherPtFinger(e)) return; pd = null; try { pad.releasePointerCapture(e.pointerId); } catch (_) {} pe.commit(); });
    center.appendChild(pad);
    /* (#1255: a paragraph stood under the pad every time the point editor was open: "Tap a point to select it · on a curve point, drag its
       handles to shape the curve · tap a hollow ring to add a point · double-tap to delete". The lesson on custom shapes teaches it.) */

    // stroke still belongs to the shape (open drawings need their line width here)
    if (!layer.stroke) layer.stroke = { enabled: false, width: 8, color: '#ffffff' };
    const stk = layer.stroke;
    if (layer.shape === 'path' && !layer.closed) {
      center.appendChild(rangeRow('Line width', () => FM.evalProp(stk.width, FM.time),
        v => { FM.setProp(stk, 'width', Math.max(1, v), FM.time); }, 1, 60, 1));   /* keyframe-safe — see the note in the Edit Shape panel */
    }
    panel.appendChild(center);
    body.appendChild(panel);

    // live sync: selection change re-tints the rail; moves refresh the value boxes
    const paint = () => {
      const s = pe.getSel();
      curveBtn.classList.toggle('on', !!(s && s.smooth));
      cornerBtn.classList.toggle('on', !!(s && !s.smooth));
      bx._refresh(); by._refresh();
    };
    paint();
    // one live listener, not one per refresh: every inspector refresh rebuilds this panel, and the
    // stale closures (each pinning detached DOM) accumulated in point-edit's callback list all session
    if (FM._peChangeFn && pe.offChange) pe.offChange(FM._peChangeFn);
    FM._peChangeFn = kind => { if (!document.body.contains(panel)) return; if (kind === 'move') { bx._refresh(); by._refresh(); } else paint(); };
    pe.onChange(FM._peChangeFn);
  }

  function moveTransformPanel(layer) {
    const mode = ALL_MT_MODES.indexOf(FM._mtMode) >= 0 ? FM._mtMode : 'move';
    const panel = el('div', 'mt-panel');
    const refreshables = [];
    const syncFns = [];   // extra redraws (dial knob, etc.) re-run when the playhead moves (#2)
    const refreshAllBoxes = () => refreshables.forEach(b => b._refresh && b._refresh());

    // left rail: keyframe + easing
    const left = el('div', 'mt-rail mt-rail-left');
    const props = MT_PROPS[mode];
    /* THE DIAMOND FOLLOWS THE SELECTED ROW (queue 419). Ezra, with all three rotate readouts circled:
     * *"The key frames for these three things are all interacting with each other and causing issues,
     * make em independent"*.
     * The three ARE separate properties — `rotation`, `rotationX`, `rotationY` — and each number box
     * already writes only its own. What was shared is this BUTTON: it keys `MT_PROPS[mode]`, so in
     * rotate mode one press touched all three. Adding also swept in any tilt merely sitting at a
     * non-default angle, so keyframing a spin quietly made a static tilt animated; removing hit all
     * three unconditionally, so clearing a rotation key took a tilt key with it.
     * The machinery to say WHICH one was already here and simply unread: tapping a row's label selects
     * that property (`kfSel`, "tap to pick which property's keyframes you are editing"). So the diamond
     * now honours it — with a row selected it keys that row alone, and the button's own lit state
     * follows the same scope so it cannot claim a keyframe that belongs to a different channel.
     * Deliberately ADDITIVE: with nothing selected every mode behaves exactly as before, so a plain
     * position keyframe still keys x and y together, which is right and is what [the reference app] does. */
    const _selK = (kfSel && kfSel.layerId === layer.id && /^tf:/.test(kfSel.key || '')) ? kfSel.key.slice(3) : null;
    const scoped = (_selK && props.indexOf(_selK) >= 0) ? [_selK] : null;
    const stateProps = scoped || props;
    const anyAnim = stateProps.some(k => FM.isAnimated(layer.transform[k]));
    /* The lit state and the title follow the SAME judgement as the click (queue 419). Before this the
       diamond titled itself "Remove keyframe at playhead" on the strength of a tilt key while rotation
       had none — the button announced the wrong action before you touched it. */
    const litProps = (function () {
      const p = stateProps.filter(k => MT_PRIMARY[mode] && MT_PRIMARY[mode].indexOf(k) >= 0);
      return p.length ? p : stateProps;
    })();
    const onHere = litProps.some(k => FM.hasKeyframeAt(layer.transform[k], FM.time));
    const kfBtn = el('button', 'mt-kf' + (anyAnim ? ' active' : '') + (onHere ? ' here' : ''), '◆');
    keyframeName(kfBtn, { move: 'Position', rotate: 'Rotation', scale: 'Scale', skew: 'Skew' }[mode] || mode, () => litProps.map(k => layer.transform[k]));
    kfBtn.title = onHere ? 'Remove keyframe at playhead' : 'Add a keyframe at the playhead';
    kfBtn.addEventListener('click', () => {
      // recompute at CLICK time — the build-time value goes stale the moment the playhead scrubs
      // (the panel isn't rebuilt on scrub), which made the diamond silently no-op or delete
      // Re-read the selection at CLICK time for the same reason the value is re-read: the panel is not
      // rebuilt when the row selection changes underneath a held panel.
      const selK = (kfSel && kfSel.layerId === layer.id && /^tf:/.test(kfSel.key || '')) ? kfSel.key.slice(3) : null;
      const only = (selK && props.indexOf(selK) >= 0) ? [selK] : null;
      /* WHAT THE BUTTON IS *ABOUT* DECIDES ADD-vs-REMOVE — not every channel in the panel (queue 419,
         finished 22 Aug). `judge` was the whole of MT_PROPS[mode], so a keyframe on a channel this
         button is not for could flip it into REMOVE. Measured, and it destroys work: with rotationX
         animated 20→60, `rotation` static and the playhead on the tilt's first key, one press deleted
         that key — the tilt collapsed to 60 everywhere and the animation was gone — while `rotation`,
         the thing the button is for, was never keyed at all. A second press then re-keyed the tilt flat.
         That is verbatim the half this entry ticked (*"clearing a spin key took the tilt's"*), and the
         v11.33 POLISH-LOG told him it was fixed — true only when a ROW is selected, which it is not by
         default (`kfSel` is null and every panel or mode change clears it).
         Judged on the PRIMARY channels, the button says Add when rotation has no key there, and adds —
         which is what it looks like it will do. What it ACTS on is unchanged: the add path still sweeps
         in any already-animated channel so rotation and a moving tilt stay in step, and remove still
         reaches every channel so a stray key can always be cleaned up. */
      const primary = props.filter(k => MT_PRIMARY[mode].indexOf(k) >= 0);
      const judge = only || (primary.length ? primary : props);
      const add = !judge.some(k => FM.hasKeyframeAt(layer.transform[k], FM.time));
      // Add: only the mode's primary channels + any extra channel already in use (animated or
      // moved off its default). Remove: every channel, so stray keyframes can always be cleaned up.
      const usable = only ? only : (add
        ? props.filter(k => MT_PRIMARY[mode].indexOf(k) >= 0 || FM.isAnimated(layer.transform[k])
                            || (MT_SWEEP_STATIC[mode] && layer.transform[k] != null && layer.transform[k] !== MT_DEF[k]))
        : props);
      usable.forEach(k => {
        if (layer.transform[k] == null) layer.transform[k] = MT_DEF[k];
        const has = FM.hasKeyframeAt(layer.transform[k], FM.time);
        if (add && !has) FM.toggleKeyframe(layer, k, FM.time);
        else if (!add && has) FM.toggleKeyframe(layer, k, FM.time);
      });
      FM.requestRender(); if (FM.timeline) FM.timeline.rebuild(); FM.inspector.refresh(); commitH();
    });
    // Anchor mode owns no keyframable channel (MT_PROPS.anchor is empty — the compositor reads
    // anchorX/anchorY as raw numbers), so ◆ would be a dead button there. The easing one was worse
    // than dead: graph-editor has no `anchor` entry in MODE_PROPS and fell back to `all`, so pressing
    // it while placing a pivot re-eased position, rotation and scale. Neither is rendered.
    if (props.length) {
      left.appendChild(kfBtn);
      const easeBtn = el('button', 'mt-ease'); easeBtn.innerHTML = MT_ICONS.ease; easeBtn.title = 'Easing curve';
      easeBtn.addEventListener('click', () => { if (FM.openEasingCurve) FM.openEasingCurve(layer, mode); });
      left.appendChild(easeBtn);
    }
    // Auto motion/head track — video only, on the Move rail. Seeds from a tap, writes x/y keyframes.
    if (layer.type === 'video' && mode === 'move' && !layer.parent && FM.tracker) {
      const trk = el('button', 'mt-ease mt-track'); trk.innerHTML = MT_ICONS.track; trk.title = 'Auto-track a head / point (writes position keyframes you can then edit)';
      trk.addEventListener('click', () => { leaveFxBrowser(); FM.tracker.pick(layer); });
      left.appendChild(trk);
    }
    // Motion path — on-canvas trajectory editor. ALWAYS drawn in Move mode: an appearing-from-nowhere
    // button is invisible to someone who hasn't keyframed yet, so the not-ready states render dimmed
    // and explain themselves on tap instead of not existing. (Parented layers stay unsupported — their
    // x/y live in the parent's space, which the overlay can't map yet.)
    if (mode === 'move' && FM.motionPath) {
      const ready = !layer.parent && (FM.isAnimated(layer.transform.x) || FM.isAnimated(layer.transform.y));
      const active = ready && FM.motionPath.isActive && FM.motionPath.isActive();
      const mp = el('button', 'mt-ease mt-path' + (active ? ' on' : '') + (ready ? '' : ' mt-dim')); mp.innerHTML = MT_ICONS.path;
      if (!ready) mp.style.opacity = '0.38';
      mp.title = !ready ? 'Motion path: keyframe X/Y first' : active ? 'Close the motion path editor' : 'Motion path: edit the trajectory on the canvas';
      mp.addEventListener('click', () => {
        if (!ready) {
          if (FM.toast) FM.toast(layer.parent ? 'Motion path works on unparented layers. Unlink Parent first' : 'Keyframe X or Y first (tap ◆), then edit the path here', 2600);
          return;
        }
        if (FM.motionPath.isActive && FM.motionPath.isActive()) FM.motionPath.stop();
        else { leaveFxBrowser(); FM.motionPath.open(layer.id); }
        FM.inspector.refresh();
      });
      left.appendChild(mp);
    }

    // center: value boxes + bespoke control per mode
    const center = el('div', 'mt-center');
    const values = el('div', 'mt-values');
    const control = el('div', 'mt-control');
    center.appendChild(values); center.appendChild(control);

    if (mode === 'move') {
      const bx = mtVBox('X', () => mtEval(layer, 'x'), (v, typed) => mtSetXY(layer, 'x', v, typed), { dp: 1, scrub: 1, kfKey: 'x', layer: layer, axis: 'xy' });
      const by = mtVBox('Y', () => mtEval(layer, 'y'), (v, typed) => mtSetXY(layer, 'y', v, typed), { dp: 1, scrub: 1, kfKey: 'y', layer: layer, axis: 'xy' });
      const bz = mtVBox('Z', () => mtEval(layer, 'z'), v => mtSet(layer, 'z', Math.round(v)), { dp: 1, scrub: 2, kfKey: 'z', layer: layer, axis: 'z' });
      refreshables.push(bx, by, bz); values.append(bx, by, bz);

      // ---- Z sub-mode (v5.43): tap the Z label and the same pad becomes a depth slider ----
      // Ezra: "you just tap on z and then it switches to this version." It is a sub-mode of the move
      // pad rather than a fifth button on the mode rail, exactly as [the reference app] has it — Z is still position.
      // VERTICAL only, and the sign is chosen so the pad drags the OBJECT and not the number: pushing
      // your finger DOWN pushes the layer back into the scene (z grows = further away, which is the
      // same direction the fog and focus maths already read it), so it shrinks under a camera; pulling
      // UP brings it toward you and it grows. The chevrons say which axis the gesture runs on.
      if ((FM._mtAxis || 'xy') === 'z') {
        const zpad = el('div', 'mt-trackpad mt-zpad');
        zpad.appendChild(el('i', 'mt-zpad-arrow up'));
        /* (#1255: "Swipe here to adjust Z position" stood between the arrows. The arrows are the pad's sign and the lit Z chip above says
           which number it moves, so the sentence is the pad's name for a screen reader only.) */
        zpad.setAttribute('role', 'group'); zpad.setAttribute('aria-label', 'Swipe up or down to change the Z position');
        zpad.appendChild(el('i', 'mt-zpad-arrow down'));
        const zsens = ((FM.scene.project.width || 1080) / 640) * 2;   // depth ranges wider than x/y
        let zd = null;
        // queue 690 round two: one finger drives Z — a second finger restarted the swipe from itself (the Move pad's gate)
        const otherZFinger = e => !!(zd && zd.ptype === 'touch' && e.pointerType === 'touch' && e.pointerId !== zd.pid && zpad.hasPointerCapture && zpad.hasPointerCapture(zd.pid));
        zpad.addEventListener('pointerdown', e => {
          if (otherZFinger(e)) { e.preventDefault(); return; }
          zd = { y: e.clientY, iz: mtEval(layer, 'z'), pid: e.pointerId, ptype: e.pointerType };
          try { zpad.setPointerCapture(e.pointerId); } catch (_) {}
          e.preventDefault();
        });
        zpad.addEventListener('pointermove', e => {
          if (!zd || otherZFinger(e)) return;
          if (e.pointerType === 'mouse' && e.buttons === 0) { zd = null; commitH(); return; }
          mtSet(layer, 'z', Math.round(zd.iz + (e.clientY - zd.y) * zsens));
          refreshAllBoxes(); if (FM.canvasEdit) FM.canvasEdit.update();
        });
        const zEnd = e => { if (!zd || otherZFinger(e)) return; zd = null; try { zpad.releasePointerCapture(e.pointerId); } catch (_) {} commitH(); };
        zpad.addEventListener('pointerup', zEnd);
        zpad.addEventListener('pointercancel', zEnd);
        control.appendChild(zpad);
      } else {

      // 2D trackpad
      const pad = el('div', 'mt-trackpad');
      /* #1255: EMPTY AT REST. It read "Swipe here to move layer · snaps to centre, edges & earlier keyframes" all the while; the pad
         wears the drawn mark instead (padMark below). This line still NAMES a snap while one holds (showPadSnap): that says what
         just happened, it is not a how-to; styles.css takes the mark away while it speaks and gives the empty line no room. */
      const padHint = el('span', 'mt-trackpad-hint', '');
      // Snapping was invisible: the layer just stopped somewhere and you had to guess whether it had
      // actually landed on anything (Ezra: "there should be an indicator of grid snapping when you are
      // using the move and transform move pad"). Now the pad shows a rule on the axis that locked, the
      // hint NAMES what it locked onto, and the matching alignment guide flashes on the canvas — the
      // same guide the X/Y boxes already used but the pad never asked for.
      const padVRule = el('i', 'mt-pad-rule v'), padHRule = el('i', 'mt-pad-rule h');
      pad.appendChild(padVRule); pad.appendChild(padHRule); pad.appendChild(padHint);
      padMark(pad, 'Swipe here to move the layer. It snaps to the centre, the edges and earlier keyframes');
      const PAD_HINT = padHint.textContent;
      const targetName = (v, axis) => {
        const P = FM.scene.project;
        if (axis === 'x') return v === P.width / 2 ? 'centre' : v === 0 ? 'left edge' : v === P.width ? 'right edge' : 'a keyframe';
        return v === P.height / 2 ? 'middle' : v === 0 ? 'top edge' : v === P.height ? 'bottom edge' : 'a keyframe';
      };
      let padLockSig = '';
      const showPadSnap = (hx, hy) => {
        pad.classList.toggle('snap-x', hx != null);
        pad.classList.toggle('snap-y', hy != null);
        const sig = (hx == null ? '-' : hx) + ',' + (hy == null ? '-' : hy);
        if (sig !== padLockSig) {
          padLockSig = sig;
          // a tick only when it CATCHES something, not on every frame it stays caught
          if ((hx != null || hy != null) && navigator.vibrate) { try { navigator.vibrate(8); } catch (err) {} }
        }
        if (hx == null && hy == null) { padHint.textContent = PAD_HINT; return; }
        const parts = [];
        if (hx != null) parts.push(targetName(hx, 'x'));
        if (hy != null) parts.push(targetName(hy, 'y'));
        padHint.textContent = 'Snapped to ' + parts.join(' + ');
      };
      // HALF the old gain (was width/300 — 3.6 project px per finger px on a 1080 comp, which made
      // fine placement impossible). This pad is the precision control now, so it trades reach for
      // control: a long swipe crosses the frame, a small one nudges.
      const sens = ((FM.scene.project.width || 1080) / 640);
      // SNAPPING LIVES HERE NOW (Ezra). The canvas drag used to snap and this didn't; it is the wrong
      // way round, because the coarse gesture should go exactly where you put it and the precision one
      // should help you land on something. Targets are the same set the canvas used: frame centre,
      // frame edges, and — the new one — the positions this layer sits at on its OWN earlier
      // keyframes, so you can put it back exactly where it was.
      // Returns the target it caught, or null — the caller needs to KNOW, not just get a number back.
      const snapT = (v, targets, thr) => {
        if (!magnetOn()) return null;   // magnet off → nothing is ever caught; the caller already handles null
        let best = null, bd = thr;
        for (let i = 0; i < targets.length; i++) { const d = Math.abs(v - targets[i]); if (d < bd) { bd = d; best = targets[i]; } }
        return best;
      };
      /* ⚠️ SNAP WHERE THE LAYER IS SEEN, NOT THE NUMBER IN ITS X/Y (queue 690, fourth hunt). The targets are FRAME
         positions (0, the centre, the far edge), and for a plain layer its x/y IS its frame position, so the raw
         value could be snapped straight. Two kinds of layer are not like that:
         - A GROUP's x/y is an OFFSET from where its members are (a new group sits at 0,0 on purpose). Snapping
           the raw number said "Snapped to left edge + top edge" the moment his finger touched a group sitting dead
           centre, held it still for the first ~9 px of swipe, drew the guides on the frame's left and top edges —
           and the snap it called centre put the group's centre on the RIGHT edge of the frame (offset 540).
           canvas-edit.js learned this long ago (drag.boundsOffX: "offset 0 snapping to centre 540 was
           meaningless"); the half that knew it never came across when the snapping moved to this pad.
         - A layer INSIDE a group has x/y in the group's space, so a group moved 200 px right shifted every
           target a member was snapped to by 200 px.
         So each axis carries a map from the value the pad writes to where the thing is SEEN in the frame,
         `seen = a + s·value` (the group's bounds centre for a group, through the parent chain for a member).
         The snap is judged, named and drawn in the frame, and written back through the inverse. A parent that is
         TURNED has no such per-axis map — a frame edge is a slanted line in its space — so, like the canvas drag,
         that layer gets no frame targets at all rather than wrong ones. Its own earlier keyframes are still
         mapped the same way, so "put it back where it was" keeps working wherever the frame map exists.
         bughunt4 #1b: the map is read off the parent chain's WHOLE matrix (canvas-edit's parentXform, which is the renderer's
         FM.parentChainMatrix), one factor per axis: seen = a + sx·value across, a + sy·value down. A flipped parent is still such
         a map (a negative factor) and so is a stretched one (two factors); before, both read as an untouched parent, so a
         member of a flipped group had its targets judged on the wrong side of the frame. A turn or a skew mixes the axes — a
         frame edge is a slanted line in the parent's space — and gets no frame targets, as a turned parent always has. */
      const padFrame = () => {
        const t = FM.time;
        let ax = 0, ay = 0, sx = 1, sy = 1;
        if (layer.parent) {
          const pt = FM.canvasEdit && FM.canvasEdit._parentXform ? FM.canvasEdit._parentXform(layer, t) : null;
          const k = pt ? 1e-6 * Math.max(Math.abs(pt.a), Math.abs(pt.d)) : 0;
          const turned = !pt || !(pt.a != null) || Math.abs(pt.b) > k || Math.abs(pt.c) > k || !(Math.abs(pt.a) > 1e-6) || !(Math.abs(pt.d) > 1e-6);
          if (turned) return null;
          ax = pt.x; ay = pt.y; sx = pt.a; sy = pt.d;
        }
        if (layer.type === 'group' && FM.groupBounds) {
          const gb = FM.groupBounds(layer, FM.scene, t);   // in the group's PARENT space, the same space as its x/y
          if (gb) { ax += sx * (gb.x - mtEval(layer, 'x')); ay += sy * (gb.y - mtEval(layer, 'y')); }
        }
        return { ax: ax, ay: ay, sx: sx, sy: sy };
      };
      const padTargets = (fr, axis) => {
        const P = FM.scene.project, out = axis === 'x' ? [P.width / 2, 0, P.width] : [P.height / 2, 0, P.height];
        const p = layer.transform && layer.transform[axis], a = axis === 'x' ? fr.ax : fr.ay, s = axis === 'x' ? fr.sx : fr.sy;
        // this layer's own earlier keyframes, carried into the frame by the same map (de-duped, like FM.alignTargets)
        if (p && p.kf) p.kf.forEach(k => { const w = a + s * k.v; if (out.indexOf(w) < 0) out.push(w); });
        return out;
      };
      let pd = null;
      /* ⚠️ ONE FINGER MOVES THE LAYER (queue 690, real input). A second finger that touched the pad while the first was
         swiping started a swipe of its own from where the layer then was, so the first finger moved it by its distance
         from the SECOND finger: the layer leapt across the frame by the gap between his fingers (x 1.69 on a 1080 frame),
         and lifting the second finger ended the swipe under the first. While the first finger's capture is live (a real
         touch only: a synthetic pointer cannot be captured), every other finger is ignored. */
      const otherPadFinger = e => !!(pd && pd.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== pd.pid && pad.hasPointerCapture && pad.hasPointerCapture(pd.pid));
      pad.addEventListener('pointerdown', e => {
        if (otherPadFinger(e)) { e.preventDefault(); return; }
        const fr = padFrame();
        pd = { x: e.clientX, y: e.clientY, ix: mtEval(layer, 'x'), iy: mtEval(layer, 'y'),
               fr: fr || { ax: 0, ay: 0, sx: 1, sy: 1 },
               tx: fr ? padTargets(fr, 'x') : [], ty: fr ? padTargets(fr, 'y') : [], pid: e.pointerId, kind: e.pointerType };
        try { pad.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault();
      });
      pad.addEventListener('pointermove', e => {
        if (!pd || otherPadFinger(e)) return;
        if (e.pointerType === 'mouse' && e.buttons === 0) { pd = null; commitH(); return; }
        // ~9 finger px of stickiness, expressed in FRAME units — per axis, since a stretched parent scales them apart (bughunt4 #1b)
        const fr = pd.fr, thrX = 9 * sens * Math.abs(fr.sx), thrY = 9 * sens * Math.abs(fr.sy);
        const rx = pd.ix + (e.clientX - pd.x) * sens, ry = pd.iy + (e.clientY - pd.y) * sens;
        // judged where the layer is SEEN (see padFrame); hx/hy are frame positions — what the hint names and the guide draws
        const hx = snapT(fr.ax + fr.sx * rx, pd.tx, thrX), hy = snapT(fr.ay + fr.sy * ry, pd.ty, thrY);
        mtSet(layer, 'x', Math.round(hx == null ? rx : (hx - fr.ax) / fr.sx)); mtSet(layer, 'y', Math.round(hy == null ? ry : (hy - fr.ay) / fr.sy));
        showPadSnap(hx, hy);
        if (FM.showAlignGuide) FM.showAlignGuide(hx, hy);   // the line on the CANVAS — what did I line up with?
        refreshAllBoxes(); if (FM.canvasEdit) FM.canvasEdit.update();
      });
      const padEnd = e => { if (!pd || otherPadFinger(e)) return; pd = null; try { pad.releasePointerCapture(e.pointerId); } catch (_) {} showPadSnap(null, null); commitH(); };
      pad.addEventListener('pointerup', padEnd);
      pad.addEventListener('pointercancel', padEnd);
      control.appendChild(pad);
      // The parallax payoff is otherwise undiscoverable — Z, the Camera object and "pans give depth"
      // live in three unconnected places. One line here connects them at the moment Z is in hand.
      }
    } else if (mode === 'rotate') {
      const brot = mtVBox('Rotation', () => mtEval(layer, 'rotation'), v => mtSet(layer, 'rotation', v), { dp: 0, unit: '°', scrub: 0.5, kfKey: 'rotation', layer: layer, onScrub: () => { if (frameLook()) place(); } });   // #1306: the dial turns with its number, as a tape goes with its own; the look off is today's
      // Snap near-zero tilt to EXACT 0 — a scrubbed-back residual (±1e-6°) is invisible but flips the
      // renderer onto the full plate+quad 3D path and breaks the touched-then-reverted diff-free case.
      const snap0 = v => (Math.abs(v) < 0.01 ? 0 : v);
      const btx = mtVBox('X tilt', () => mtEval(layer, 'rotationX'), v => mtSet(layer, 'rotationX', snap0(v)), { dp: 0, unit: '°', scrub: 0.5, min: -180, max: 180, kfKey: 'rotationX', layer: layer });
      const bty = mtVBox('Y tilt', () => mtEval(layer, 'rotationY'), v => mtSet(layer, 'rotationY', snap0(v)), { dp: 0, unit: '°', scrub: 0.5, min: -180, max: 180, kfKey: 'rotationY', layer: layer });
      refreshables.push(brot, btx, bty); values.append(brot, btx, bty);
      const dial = el('div', 'mt-dial'); const ring = el('div', 'mt-dial-ring'); const knob = el('div', 'mt-dial-knob'); const read = el('div', 'mt-dial-read');
      // The readout goes INSIDE the ring, not beside it: as a child of the unpositioned .mt-dial it
      // was absolutely positioned against the whole inspector panel, so it centred on the PANEL and
      // landed ~35px above the ring's centre.
      ring.appendChild(knob); ring.appendChild(read); dial.appendChild(ring);
      const place = () => { const deg = mtEval(layer, 'rotation'); const rad = deg * Math.PI / 180; knob.style.left = (50 + Math.cos(rad) * 50) + '%'; knob.style.top = (50 + Math.sin(rad) * 50) + '%'; read.textContent = Math.round(deg) + '°'; };
      place(); syncFns.push(place);
      const ang = e => { const r = ring.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI; };
      let rd = null;
      /* queue 690 round two: ONE FINGER TURNS THE DIAL. A second finger on the ring restarted the turn from its own angle, so
         the first finger's next move read the angle between his fingers as a turn and the layer spun by it (the Move pad's gate). */
      const otherRingFinger = e => !!(rd && rd.ptype === 'touch' && e.pointerType === 'touch' && e.pointerId !== rd.pid && ring.hasPointerCapture && ring.hasPointerCapture(rd.pid));
      ring.addEventListener('pointerdown', e => { if (otherRingFinger(e)) { e.preventDefault(); return; } rd = { a: ang(e), v: mtEval(layer, 'rotation'), acc: 0, pid: e.pointerId, ptype: e.pointerType }; try { ring.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
      // Accumulate the angle incrementally, normalising each step into (-180,180], so dragging the
      // knob past the ±180° seam (9 o'clock) advances smoothly instead of snapping a full turn. (#3)
      /* 45° DETENTS (queue 99). Ezra: "the spin tool should have snapping every 45 degrees."
       *
       * The snap is on the DIAL ONLY, and that is the point rather than a shortcut: it is the same
       * split he asked for on the trackpad (queue 15 — "trackpad snaps, canvas drag is free"). A
       * tolerance snap necessarily makes the angles inside the tolerance unreachable, so 41° cannot be
       * dragged on this ring — but the Rotation number box beside it is a free scrubber and types
       * exact values, so nothing becomes impossible, it just moves to the control that is good at it.
       * The dial is the coarse, fast instrument; the box is the precise one.
       *
       * The angle is accumulated RAW and only snapped on the way out, never written back into rd.acc.
       * Snapping the accumulator would make the drag creep: each move would start from the snapped
       * value, so eight notches of travel would land you somewhere other than 360°. */
      const SNAP_DEG = 45, snapTol = () => (magnetOn() ? 7 : 0);   // magnet off → tolerance 0, so nothing holds (queue 620) — read LIVE (queue 736): the timeline's magnet toggle never refreshes this panel, so a build-time read held the old answer for the rest of the session
      let lastNotch = null;
      ring.addEventListener('pointermove', e => {
        if (!rd || otherRingFinger(e)) return;
        if (e.pointerType === 'mouse' && e.buttons === 0) { rd = null; commitH(); return; }
        const a = ang(e); let d = a - rd.a; d -= 360 * Math.round(d / 360); rd.acc += d; rd.a = a;
        const raw = rd.v + rd.acc;
        const notch = Math.round(raw / SNAP_DEG) * SNAP_DEG;
        const held = Math.abs(raw - notch) <= snapTol();
        if (held && notch !== lastNotch) {   // one tick per notch ENTERED, not per frame while inside it
          lastNotch = notch;
          if (navigator.vibrate) { try { navigator.vibrate(9); } catch (_) {} }
        } else if (!held) lastNotch = null;
        ring.classList.toggle('snapped', held);
        mtSet(layer, 'rotation', held ? notch : Math.round(raw));
        place(); brot._refresh(); if (FM.canvasEdit) FM.canvasEdit.update();
      });
      ring.addEventListener('pointerup', e => { if (!rd || otherRingFinger(e)) return; rd = null; lastNotch = null; ring.classList.remove('snapped'); try { ring.releasePointerCapture(e.pointerId); } catch (_) {} commitH(); });
      ring.addEventListener('pointercancel', e => { if (!rd || otherRingFinger(e)) return; rd = null; lastNotch = null; ring.classList.remove('snapped'); try { ring.releasePointerCapture(e.pointerId); } catch (_) {} commitH(); });
      control.appendChild(dial);
    } else if (mode === 'scale') {
      const sz = FM.layerSize(layer);
      const effX = () => mtEval(layer, 'scale') * (layer.transform.scaleX != null ? mtEval(layer, 'scaleX') : 1);
      const effY = () => mtEval(layer, 'scale') * (layer.transform.scaleY != null ? mtEval(layer, 'scaleY') : 1);
      const link = FM._mtLink !== false;
      const setW = px => { const f = px / Math.max(1, sz.w); if (link) { mtSet(layer, 'scale', f); if (layer.transform.scaleX != null) mtSet(layer, 'scaleX', 1); if (layer.transform.scaleY != null) mtSet(layer, 'scaleY', 1); } else mtSet(layer, 'scaleX', f / Math.max(1e-4, mtEval(layer, 'scale'))); };
      const setH = px => { const f = px / Math.max(1, sz.h); if (link) { mtSet(layer, 'scale', f); if (layer.transform.scaleX != null) mtSet(layer, 'scaleX', 1); if (layer.transform.scaleY != null) mtSet(layer, 'scaleY', 1); } else mtSet(layer, 'scaleY', f / Math.max(1e-4, mtEval(layer, 'scale'))); };
      // scrub 0.35 instead of 1: size was the worst offender for "expands too quickly" (Ezra), because
      // one finger pixel moved the layer a whole project pixel of width.
      // Which channel each row's ◆ keys follows the LINK state, because that is what the row actually
      // writes: linked, both Width and Height drive the uniform `scale`, so both diamonds key `scale`
      // (clicking either is the same keyframe — correct, there is only one channel). Unlinked, Width
      // owns scaleX and Height owns scaleY, so they become independent tracks like X and Y.
      const along = () => { refreshAllBoxes(); if (FM.canvasEdit) FM.canvasEdit.update(); };   // #1306 (review): a number scrubbed, or stepped with the arrow keys, takes its tape along
      const bw = mtVBox('Width', () => sz.w * effX(), setW, { dp: 1, scrub: 0.35, min: 0, kfKey: link ? 'scale' : 'scaleX', layer: layer, onScrub: along });
      const bh = mtVBox('Height', () => sz.h * effY(), setH, { dp: 1, scrub: 0.35, min: 0, kfKey: link ? 'scale' : 'scaleY', layer: layer, onScrub: along });
      const linkBtn = el('button', 'mt-link' + (link ? ' on' : '')); linkBtn.innerHTML = frameLinkIcon(link, MT_ICONS.link); linkBtn.title = link ? 'Aspect ratio linked' : 'Aspect ratio unlinked';
      if (shapeIA2rOn()) linkBtn.classList.add('mt-link-n');   // #1380 (10): drawn as a clip's own size link is (tools/look/layout/inspector.css); it was the browser's grey button
      linkBtn.addEventListener('click', () => { FM._mtLink = !link; FM.inspector.refresh(); });
      refreshables.push(bw, bh); values.append(bw, linkBtn, bh);
      if (link) {
        // linked: ONE strip driving the uniform scale, as before (0.004/px — was 0.01, i.e. 2.5x finer)
        control.appendChild(mtScrub(() => mtEval(layer, 'scale'), v => mtSet(layer, 'scale', Math.max(0.01, v)), 0.004, () => { refreshAllBoxes(); if (FM.canvasEdit) FM.canvasEdit.update(); }, { min: 0.01 },
          { label: 'Width and height together', per: 100, unit: '%', q: 1, dflt: 100, fine: mtTapeTenth(Math.max(sz.w, sz.h)), box: () => bw }));
      } else {
        // UNLINKED: a SECOND strip appears below the first, and the two drive width and height
        // separately (Ezra: "in [the reference app] it opens up a second slider below the first one and the
        // two sliders will separately effect the width and height"). Before this, unlinking only
        // changed what the two number boxes wrote — the single slider still moved both axes together,
        // which is the "confusing and janky" part. Both strips work in EFFECTIVE factor units so
        // mtScrub's gesture accumulates in the same units it writes.
        control.classList.add('mt-control-dual');
        const base = () => Math.max(1e-4, mtEval(layer, 'scale'));
        control.appendChild(mtScrub(effX, v => mtSet(layer, 'scaleX', Math.max(0.01, v) / base()), 0.004,
          () => { bw._refresh(); if (FM.canvasEdit) FM.canvasEdit.update(); }, { min: 0.01 }, { label: 'Width', per: 100, unit: '%', q: 1, dflt: 100, fine: mtTapeTenth(sz.w), box: () => bw }));
        control.appendChild(mtScrub(effY, v => mtSet(layer, 'scaleY', Math.max(0.01, v) / base()), 0.004,
          () => { bh._refresh(); if (FM.canvasEdit) FM.canvasEdit.update(); }, { min: 0.01 }, { label: 'Height', per: 100, unit: '%', q: 1, dflt: 100, fine: mtTapeTenth(sz.h), box: () => bh }));
      }
    } else if (mode === 'anchor') {
      // THE ANCHOR PLACER. The anchor is the point a layer scales and rotates AROUND, stored 0..1
      // across the layer's own box (0.5,0.5 = its centre). Move it to the top-left and the layer
      // grows down-right from there instead of outward in all directions — which is the whole point
      // of "so when you make stuff bigger it will expand from that point".
      //
      // Moving the anchor ALONE makes the layer jump, because x/y position the layer BY its anchor.
      // So every write compensates x/y by the same visual distance the anchor travelled, and the
      // layer stays exactly where it looks like it is. Only its pivot moves.
      /* ⚠️ THE BOX THE RENDERER ACTUALLY PIVOTS AROUND — not the layer's size (queue 628).
       * Ezra: *"Moving the anchor shouldn't be moving the position of a bunch of clips in a group."*
       * MEASURED (tests/_628pivot.html): moving a group's anchor with NO compensation moves its content
       * **0.0px** — `applyLayerTransform` translates to (x,y) and rotates/scales about that point and
       * never reads anchorX/anchorY, and a group has no content box of its own. **The anchor is inert
       * for a group, so the compensation was the only thing moving anything.**
       * It was also compensating by the wrong amount even in principle: `FM.layerSize` has no group
       * branch, so a group falls through to the `{w:100,h:100}` media fallback — measured 100×100 for a
       * group whose real bounds are **900×300**, a 25px shift where 225px would have been needed.
       * ⚠️ WHEN #630 MAKES THE ANCHOR REAL FOR GROUPS, THIS MUST COME BACK — and with `FM.groupBounds`,
       * not `layerSize`. That is why this is a named question about the RENDERER rather than a
       * `type === 'group'` special case buried in the maths. */
      const asz = FM.anchorPivotBox(layer);
      /* ⚠️ A GROUP COMPENSATES BY A DIFFERENT LAW, and getting this wrong re-broke #628 for one run.
       * A normal layer draws its content offset by −size·anchor, so moving the pivot displaces it by
       * R·S·δ and the correction is exactly that, which is what the code below computes.
       * A GROUP has no content of its own: since #630 its children sit at `gx + P + R·S·(L − P)`, so
       * moving the pivot by δ displaces them by **(1 − R·S)·δ** — which is ZERO at scale 1 with no
       * rotation, because the pivot sandwich collapses to the identity. Compensating a group the normal
       * way shifted it by the full 225px when nothing had moved at all (measured: 46.4 preview px).
       * So the correction is (R·S − 1)·δ, and it is applied below by adjusting the factor rather than
       * the direction — see `pivotLaw`. */
      const isGroupPivot = layer.type === 'group';
      const aEffX = () => mtEval(layer, 'scale') * (layer.transform.scaleX != null ? mtEval(layer, 'scaleX') : 1);
      const aEffY = () => mtEval(layer, 'scale') * (layer.transform.scaleY != null ? mtEval(layer, 'scaleY') : 1);
      const getA = k => { const v = layer.transform[k]; return typeof v === 'number' ? v : (FM.evalProp(v, FM.time) != null ? FM.evalProp(v, FM.time) : 0.5); };
      const setAnchor = (ax, ay) => {
        const oldX = getA('anchorX'), oldY = getA('anchorY');
        /* THE BOXES' RANGE, NOT 0..1 (queue 723, hunt HIGH #6). Queue 345 (v9.93) widened the Anchor boxes to −400…500%
           so the pivot could sit outside the layer, and the note there says the anchor is no longer trapped — but every
           route (boxes, pad, Centre) came through this clamp, which still pinned it to 0…1: type 150% and the readout
           snapped back to 100%. The clamp now matches the boxes. */
        const nx = Math.max(-4, Math.min(5, ax)), ny = Math.max(-4, Math.min(5, ay));
        // A group turns about a point it KEEPS (queue 690, third hunt — compositor.js FM.settleGroupPivot), so the
        // pivot it is drawn with right now is read before the anchor changes, and the new one is stored after.
        const gP0 = isGroupPivot ? FM.groupPivot(layer, FM.scene, FM.time) : null;
        layer.transform.anchorX = Math.round(nx * 1000) / 1000;
        layer.transform.anchorY = Math.round(ny * 1000) / 1000;
        const gP1 = isGroupPivot ? FM.groupPivotMeasured(layer, FM.scene, FM.time) : null;
        if (gP1) layer.pivot = { x: gP1.x, y: gP1.y };
        // Keep it visually still. The anchor moved (nx-oldX) of the layer's SCALED width — but that
        // displacement is in the LAYER's own space, and the layer is drawn translate → rotate →
        // scale, so it has to be rotated into the parent frame before it can be added to x/y.
        // Without this a rotated layer jumped the moment you touched its pivot.
        /* δ is the pivot's travel in the layer's own space. For a normal layer it is already scaled,
           because the content offset is −size·anchor·scale. For a GROUP it must stay UNSCALED: the
           children live in the group's child space and the scale is applied on top of the pivot, which
           is the whole reason the law below differs. */
        let dx = (nx - oldX) * asz.w * (isGroupPivot ? 1 : aEffX());
        let dy = (ny - oldY) * asz.h * (isGroupPivot ? 1 : aEffY());
        /* For a group δ is the STORED pivot's actual travel, not the anchor's step across today's box: the point it
           was turning about may have been measured on a different box (members moved since), and compensating by
           the anchor step would then correct for a move that is not the one that happened. */
        if (isGroupPivot) { dx = (gP0 && gP1) ? gP1.x - gP0.x : 0; dy = (gP0 && gP1) ? gP1.y - gP0.y : 0; }
        const rot = (mtEval(layer, 'rotation') || 0) * Math.PI / 180;
        if (isGroupPivot) {
          // (R·S − 1)·δ : zero when the group is unrotated and unscaled, which is exactly when moving
          // its pivot changes nothing on screen.
          const sx = aEffX(), sy = aEffY();
          const c = Math.cos(rot), sn = Math.sin(rot);
          const rx = (dx * sx) * c - (dy * sy) * sn;
          const ry = (dx * sx) * sn + (dy * sy) * c;
          dx = rx - dx; dy = ry - dy;
        } else if (rot) { const c = Math.cos(rot), s = Math.sin(rot); const rx = dx * c - dy * s; dy = dx * s + dy * c; dx = rx; }
        // shiftTransform, not mtSet: on a layer with ANIMATED position, setTransform would upsert a
        // keyframe at the playhead — moving the pivot would silently add a keyframe and bend the
        // existing animation. shiftTransform moves the whole curve, which is what a pivot change means.
        FM.shiftTransform(layer, 'x', Math.round(mtEval(layer, 'x') + dx), FM.time);
        FM.shiftTransform(layer, 'y', Math.round(mtEval(layer, 'y') + dy), FM.time);
        FM.requestRender();
      };
      /* THE ANCHOR IS NOT TRAPPED IN THE LAYER (queue 345). Ezra: *"The anchor currently has a limit on
         where you can place it but you should be able to put it anywhere"*. It was clamped to 0-100% of
         the layer's own box, so you could never put a pivot OUTSIDE the thing being pivoted — which is
         the case people actually reach for (a door hinging off its frame, an arm swinging from a
         shoulder). Checked before widening, per the entry's own warning: the compositor never clamped
         it — `anchorX(tr)` only defaults a missing value and passes anything finite through — so this
         was purely these two boxes. */
      FM.inspector._setAnchor = setAnchor;   // suite seam (queue 723): the closure the boxes, the pad and Centre all go through
      const bax = mtVBox('Anchor X', () => getA('anchorX') * 100, v => setAnchor(v / 100, getA('anchorY')), { dp: 1, unit: '%', scrub: 0.3, min: -400, max: 500, onScrub: () => { if (FM.canvasEdit) FM.canvasEdit.update(); } });
      const bay = mtVBox('Anchor Y', () => getA('anchorY') * 100, v => setAnchor(getA('anchorX'), v / 100), { dp: 1, unit: '%', scrub: 0.3, min: -400, max: 500, onScrub: () => { if (FM.canvasEdit) FM.canvasEdit.update(); } });
      refreshables.push(bax, bay); values.append(bax, bay);
      const apad = padMark(el('div', 'mt-trackpad'), 'Swipe to place the anchor. It snaps to the quarter points');   // queue 759: the grid is 0 / ¼ / ½ / ¾ / 1 each way — 25 points, not nine. #1255: the sentence is the pad's name now, the mark is on it
      // 260px of swipe crosses the layer, and it snaps to the 25 quarter points (queue 759: the hint used to say nine)
      const SNAP = [0, 0.25, 0.5, 0.75, 1];
      const snapA = v => { if (!magnetOn()) return v; for (let i = 0; i < SNAP.length; i++) if (Math.abs(v - SNAP[i]) < 0.045) return SNAP[i]; return v; };
      let ad = null;
      // queue 690 round two: one finger places the anchor — a second finger restarted the swipe from itself (the Move pad's gate)
      const otherAnchorFinger = e => !!(ad && ad.ptype === 'touch' && e.pointerType === 'touch' && e.pointerId !== ad.pid && apad.hasPointerCapture && apad.hasPointerCapture(ad.pid));
      apad.addEventListener('pointerdown', e => { if (otherAnchorFinger(e)) { e.preventDefault(); return; } ad = { x: e.clientX, y: e.clientY, ax: getA('anchorX'), ay: getA('anchorY'), pid: e.pointerId, ptype: e.pointerType }; try { apad.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
      apad.addEventListener('pointermove', e => {
        if (!ad || otherAnchorFinger(e)) return;
        if (e.pointerType === 'mouse' && e.buttons === 0) { ad = null; commitH(); return; }
        setAnchor(snapA(ad.ax + (e.clientX - ad.x) / 260), snapA(ad.ay + (e.clientY - ad.y) / 260));
        refreshAllBoxes(); if (FM.canvasEdit) FM.canvasEdit.update();
      });
      apad.addEventListener('pointerup', e => { if (!ad || otherAnchorFinger(e)) return; ad = null; try { apad.releasePointerCapture(e.pointerId); } catch (_) {} commitH(); });
      apad.addEventListener('pointercancel', e => { if (!ad || otherAnchorFinger(e)) return; ad = null; try { apad.releasePointerCapture(e.pointerId); } catch (_) {} commitH(); });
      control.appendChild(apad);
      const reset = el('button', 'btn', 'Centre the anchor');
      reset.style.cssText = 'width:100%;justify-content:center;min-height:38px;';
      reset.addEventListener('click', () => { setAnchor(0.5, 0.5); refreshAllBoxes(); if (FM.canvasEdit) FM.canvasEdit.update(); commitH(); FM.inspector.refresh(); });
      control.appendChild(reset);
      control.appendChild(el('div', 'insp-hint', 'Scaling and rotation happen around this point. The layer stays where it is. Only its pivot moves.'));
    } else if (mode === 'skew') {
      const bsx = mtVBox('X Skew', () => mtEval(layer, 'skewX'), v => mtSet(layer, 'skewX', v), { dp: 2, unit: '°', scrub: 0.2, min: -80, max: 80, kfKey: 'skewX', layer: layer, onScrub: refreshAllBoxes });
      const bsy = mtVBox('Y Skew', () => mtEval(layer, 'skewY'), v => mtSet(layer, 'skewY', v), { dp: 2, unit: '°', scrub: 0.2, min: -80, max: 80, kfKey: 'skewY', layer: layer, onScrub: refreshAllBoxes });
      refreshables.push(bsx, bsy); values.append(bsx, bsy);
      control.classList.add('mt-control-dual');
      control.appendChild(mtScrub(() => mtEval(layer, 'skewX'), v => mtSet(layer, 'skewX', Math.max(-80, Math.min(80, v))), 0.2, () => bsx._refresh(), { min: -80, max: 80 }, { label: 'X Skew', unit: '°', dflt: 0, fine: 0.01, box: () => bsx }));
      control.appendChild(mtScrub(() => mtEval(layer, 'skewY'), v => mtSet(layer, 'skewY', Math.max(-80, Math.min(80, v))), 0.2, () => bsy._refresh(), { min: -80, max: 80 }, { label: 'Y Skew', unit: '°', dflt: 0, fine: 0.01, box: () => bsy }));
    }

    control.querySelectorAll(':scope > .mt-tape').forEach(t => refreshables.push(t));   // #1306: a tape follows its value, as the boxes over it do

    // right rail: mode buttons
    const right = el('div', 'mt-rail mt-rail-right');
    MT_MODES.forEach(m => {
      // Move lights up for its own mode AND for anchor, because anchor lives behind it.
      const on = (m === mode) || (m === 'move' && mode === 'anchor');
      const b = el('button', 'mt-mode' + (on ? ' on' : '') + (m === 'move' && mode === 'anchor' ? ' mt-mode-alt' : ''));
      b.innerHTML = MT_ICONS[m];
      b.title = m === 'move' ? 'Move: press again for the anchor point' : MT_TITLES[m];
      b.dataset.name = MT_TITLES[m];   // #1255 IP2: the new look writes each mode's name under its drawing on a phone (its title says more for Move)
      b.addEventListener('click', () => {
        // Press Move while already on Move → the anchor placer. Press it again → back to Move.
        FM._mtMode = (m === 'move' && (mode === 'move' || mode === 'anchor')) ? (mode === 'move' ? 'anchor' : 'move') : m;
        kfNavSync();   // a new mode owns different channels — carrying a Move selection into Scale is meaningless
        FM.inspector.refresh();
      });
      right.appendChild(b);
    });

    panel.append(left, center, right);
    /* #1255 S70 IP1 (PICKS: "IP1, the PC version, looks good"; board inspector2/IP-REC-dark-desk): under the look the computer's top
       rail names its buttons as the board does (Keyframe, Easing, Path; Track where a video has it); the modes are named already */
    if (frameLook()) left.querySelectorAll(':scope > button').forEach(b => { b.dataset.name = b.classList.contains('mt-kf') ? 'Keyframe' : b.classList.contains('mt-path') ? 'Path' : b.classList.contains('mt-track') ? 'Track' : 'Easing'; });
    // Expose a cheap "redraw values from the current playhead" hook the playback/seek paths call
    // (via updateReadout). No-ops once this panel is detached, so a stale closure can't fight a
    // newer one. Value boxes already skip refresh while being typed into. (#2)
    FM.inspector.syncTransform = () => { if (!document.contains(panel)) return; refreshAllBoxes(); syncFns.forEach(fn => { try { fn(); } catch (_) {} }); };
    return panel;
  }

  // Parent picker (moved out of the old Element Properties so it lives with the transform it controls).
  function parentControl(layer) {
    const wrap = el('div', 'parent-ctl');
    /* The CAMERA is not offered, exactly as the link button's picker leaves it out: it is the view, not a
       transform parent, and hanging a layer on it read its x/y as an offset from the camera's (queue 690). One
       already hung on a camera (an older project) still lists it, so the row does not claim None. */
    const candidates = FM.scene.layers.filter(l => l.id !== layer.id && (l.type !== 'camera' || l.id === layer.parent) && !FM.isAncestor(FM.scene, layer.id, l.id));
    const row = el('div', 'prop-row'); row.appendChild(el('label', null, 'Parent'));
    const sel = document.createElement('select');
    const none = document.createElement('option'); none.value = ''; none.textContent = 'None'; if (!layer.parent) none.selected = true; sel.appendChild(none);
    candidates.forEach(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; if (layer.parent === c.id) o.selected = true; sel.appendChild(o); });
    // Through FM.relinkParent (queue 690, third hunt): choosing a parent here keeps the layer where he sees it,
    // the same as the link button — it used to write the id alone and the layer jumped by its new parent's x/y.
    sel.addEventListener('change', () => {
      const note = FM.relinkParent ? FM.relinkParent(layer, sel.value || null) : ((layer.parent = sel.value || null), '');
      FM.requestRender(); FM.inspector.refresh(); if (FM.canvasEdit) FM.canvasEdit.update(); commitH();
      if (note && FM.toast) FM.toast(note, 5000);
    });
    row.appendChild(sel); wrap.appendChild(row);
    if (layer.parent) {
      if (!layer.parentMode) layer.parentMode = 'normal';
      const mr = el('div', 'prop-row'); mr.appendChild(el('label', null, 'Link rotation'));
      const msel = document.createElement('select');
      [['normal', 'Normal'], ['locked', 'Locked (upright)'], ['weighted', 'Weighted']].forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === layer.parentMode) o.selected = true; msel.appendChild(o); });
      msel.addEventListener('change', () => { layer.parentMode = msel.value; FM.requestRender(); FM.inspector.refresh(); commitH(); });
      mr.appendChild(msel); wrap.appendChild(mr);
      if (layer.parentMode === 'weighted') {
        if (layer.parentWeight == null) layer.parentWeight = 0.5;
        wrap.appendChild(rangeRow('Weight', () => layer.parentWeight, v => { layer.parentWeight = Math.max(0, Math.min(1, v)); }, 0, 1, 0.05));
      }
    }
    return wrap;
  }

  // ===== Behaviors — procedural modifiers stacked onto a transform prop (wiggle/oscillate/bounce/
  // follow/audio). Data lives on layer.behaviors; the resolver is js/behaviors.js. Absent/empty =
  // today's render, so this block renders nothing until behaviors.js is loaded (diff-free guarantee). =====
  const BE_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'];
  const BE_PROP_LABEL = { x: 'X position', y: 'Y position', scale: 'Scale', rotation: 'Rotation', opacity: 'Opacity' };
  const BE_DEFAULT_PROP = { wiggle: 'x', oscillate: 'y', bounce: 'scale', follow: 'x', audio: 'scale' };
  const BE_BANDS = [['overall', 'Overall'], ['bass', 'Bass'], ['mid', 'Mid'], ['treble', 'Treble']];
  const BE_SPECIAL = { targetId: 1, sourceId: 1, band: 1 };   // rendered as bespoke controls, never as sliders

  function beAllowedProps(def, layer) {
    const p = def && def.props;
    let out = (!p || !p.length || p.indexOf('*') >= 0) ? BE_PROPS.slice() : BE_PROPS.filter(k => p.indexOf(k) >= 0);
    // The camera composite reads x/y/scale/rotation through the resolver but has no pixels — an
    // opacity behavior on it would be a dead option in the picker.
    if (layer && layer.type === 'camera') out = out.filter(k => k !== 'opacity');
    return out;
  }
  function beDefaultProp(def, layer) {
    const allowed = beAllowedProps(def, layer);
    const pref = BE_DEFAULT_PROP[def.type];
    return (pref && allowed.indexOf(pref) >= 0) ? pref : allowed[0];
  }
  function afterBehavior() { FM.requestRender(); FM.inspector.refresh(); if (FM.history) FM.history.commit(); }

  // A layer <select> for follow/audio. videoOnly restricts to video layers (audio source); otherwise
  // any other visual layer. A stale id (deleted layer) falls back to None.
  function beLayerSelect(layer, beh, key, label, videoOnly) {
    const row = el('div', 'prop-row');
    row.appendChild(el('label', null, label));
    const sel = document.createElement('select');
    const none = document.createElement('option'); none.value = ''; none.textContent = videoOnly ? 'None: pick a video' : 'None'; sel.appendChild(none);
    (FM.scene.layers || []).forEach(l => {
      if (l.id === layer.id) return;
      if (videoOnly ? l.type !== 'video' : l.type === 'camera') return;
      const op = document.createElement('option'); op.value = l.id; op.textContent = l.name || l.type; sel.appendChild(op);
    });
    sel.value = beh.params[key] || '';
    if (sel.selectedIndex < 0) sel.value = '';   // id no longer present → None
    sel.addEventListener('change', () => { beh.params[key] = sel.value; afterBehavior(); });
    row.appendChild(sel);
    return row;
  }

  // Frequency-band segmented control for the audio behavior (reuses the fx-seg idiom).
  function beBandSegment(beh) {
    const row = el('div', 'fx-seg-row');
    row.appendChild(el('span', 'fx-scrub-label', 'Band'));
    const seg = el('div', 'fx-seg');
    const cur = beh.params.band || 'overall';
    BE_BANDS.forEach(o => {
      const b = el('button', 'fx-seg-btn' + (cur === o[0] ? ' on' : ''), o[1]);
      b.addEventListener('click', () => { beh.params.band = o[0]; afterBehavior(); });
      seg.appendChild(b);
    });
    row.appendChild(seg);
    FM.evenSeg(seg);
    return row;
  }

  function behaviorRow(layer, beh, idx) {
    const reg = FM.behaviorRegistry;
    const def = (reg.get && reg.get(beh.type)) || { type: beh.type, label: beh.type, params: [], props: ['*'] };
    const off = beh.enabled === false;
    const row = el('div', 'fx-row be-row' + (off ? ' fx-off' : ''));
    row._beh = beh;   // #1384 (15): which behaviour this card is, so a new one can be found after the rebuild (revealBehavior)
    const head = el('div', 'fx-head be-head');
    const eye = eyeButton(off, 'Behavior'); eye.classList.add('be-eye');   // queue 754
    eye.addEventListener('click', () => { beh.enabled = !(beh.enabled !== false); afterBehavior(); });
    head.appendChild(eye);
    head.appendChild(el('span', 'fx-name', def.label || beh.type));
    // target-prop select — which transform channel this behavior drives
    const allowed = beAllowedProps(def, layer);
    const psel = document.createElement('select'); psel.className = 'be-prop';
    allowed.forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = BE_PROP_LABEL[k] || k; if (k === beh.prop) o.selected = true; psel.appendChild(o); });
    if (allowed.indexOf(beh.prop) < 0) { const o = document.createElement('option'); o.value = beh.prop; o.textContent = BE_PROP_LABEL[beh.prop] || beh.prop; o.selected = true; psel.appendChild(o); }
    // retarget, not a bare `beh.prop =` (queue 690): the amount is re-expressed in the new channel's units, so a 30 px
    // Oscillate switched to Scale is a 30% pulse and not a 3000% one
    psel.addEventListener('change', () => { if (reg.retarget) reg.retarget(beh, psel.value); else beh.prop = psel.value; afterBehavior(); });
    head.appendChild(psel);
    head.appendChild(el('span', 'fx-spacer'));
    const del = el('button', 'fx-icon-btn fx-del be-del'); del.title = 'Delete behavior';
    del.innerHTML = svgIcon('M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13');
    del.addEventListener('click', () => { (layer.behaviors || []).splice(idx, 1); if (layer.behaviors && !layer.behaviors.length) delete layer.behaviors; afterBehavior(); });
    head.appendChild(del);
    row.appendChild(head);

    const body = el('div', 'fx-ed-body');
    if (!beh.params) beh.params = {};
    if (beh.type === 'follow') body.appendChild(beLayerSelect(layer, beh, 'targetId', 'Follow layer', false));
    if (beh.type === 'audio') {
      body.appendChild(beLayerSelect(layer, beh, 'sourceId', 'Audio source', true));
      body.appendChild(beBandSegment(beh));
    }
    const params = (reg.paramsOf && reg.paramsOf(beh.type)) || def.params || [];
    params.forEach(p => {
      if (!p || BE_SPECIAL[p.key]) return;
      if (typeof p.def !== 'number' || p.min == null || p.max == null) return;   // only numeric params get a slider
      const dflt = p.def;
      /* queue 690: the AMOUNT on Scale or Opacity reads in PERCENT on a percent-sized ruler. The value is stored in the
         channel's own units (0.3 = 30% of the layer's size — see CHANNEL_UNIT in js/behaviors.js); the row converts.
         On X / Y / Rotation the unit is 1 and this row is exactly what it was. */
      const unit = (reg.amountKeyOf && reg.amountKeyOf(beh.type) === p.key && reg.unitOf) ? reg.unitOf(beh.prop) : 1;
      const pr = unit !== 1 && reg.pctRangeOf ? reg.pctRangeOf(beh.type) : null;
      const dUnit = pr ? '%' : p.unit;
      body.appendChild(rangeRow((p.label || p.key) + (dUnit ? ' (' + dUnit + ')' : ''),
        () => { const v = beh.params[p.key]; return typeof v === 'number' ? round(v / unit, 3) : dflt; },
        v => { beh.params[p.key] = unit === 1 ? v : Math.round(v * unit * 1e6) / 1e6; },
        pr ? pr[0] : p.min, pr ? pr[1] : p.max, p.step || 1));
    });
    if (!body.childNodes.length) body.appendChild(el('div', 'insp-hint', 'No adjustable parameters.'));
    row.appendChild(body);
    return row;
  }

  /* #1384 (15): A NEW BEHAVIOUR IS SHOWN WHERE IT LANDS. His words, on a phone: "+ Add behavior" scrolls to top, new card off screen.
     A pick rebuilds the panel. Since #1381 (3) the phone's sheet keeps its place through a rebuild of the same page (js/mobile.js), and
     the new card lands where the button was, low on the sheet, so most of it was under the foot. So it is brought into view by the least
     distance: only the box that scrolls the panel moves, never the page; nothing moves when the card is in view already, and a card
     taller than the view shows its top. Asked again once the rebuild's choice rows have their lines and the sheet has put its place back
     (FM.evenSeg and js/mobile.js, a microtask each), and once more in the next frame. */
  function revealInPanel(node) {
    if (!node || !node.isConnected) return;
    let sc = node.parentElement;
    while (sc && sc !== document.body && sc !== document.documentElement) {
      const oy = getComputedStyle(sc).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && sc.scrollHeight > sc.clientHeight + 1) break;
      sc = sc.parentElement;
    }
    if (!sc || sc === document.body || sc === document.documentElement) return;
    const v = sc.getBoundingClientRect(), r = node.getBoundingClientRect(), cs = getComputedStyle(sc);
    const inner = v.top + sc.clientTop;   // a bar pinned over the box's edge is kept clear of by its scroll-padding, as the browser's own scrolling is
    const top = inner + (parseFloat(cs.scrollPaddingTop) || 0), bottom = Math.min(inner + sc.clientHeight - (parseFloat(cs.scrollPaddingBottom) || 0), window.innerHeight);
    if (!(bottom > top)) return;
    let d = r.bottom > bottom ? r.bottom - bottom : 0;
    if (r.top - d < top) d = r.top - top;
    if (Math.abs(d) >= 1) sc.scrollTop = Math.max(0, sc.scrollTop + d);
  }
  function revealBehavior(beh) {
    const show = () => {
      if (!root) return;
      const row = Array.prototype.find.call(root.querySelectorAll('.be-row'), r => r._beh === beh);
      if (row) revealInPanel(row);
    };
    show(); Promise.resolve().then(show); requestAnimationFrame(show);
  }

  function behaviorsBlock(layer) {
    const reg = FM.behaviorRegistry;
    if (!reg || !reg.all) return null;   // behaviors.js not loaded — render nothing (diff-free)
    const s = section('Behaviors');
    const list = el('div', 'fx-list be-list');
    (layer.behaviors || []).forEach((beh, idx) => { if (beh && beh.type) list.appendChild(behaviorRow(layer, beh, idx)); });
    s.appendChild(list);
    // (the two explanation lines that were here are gone — queue 346/378)

    const add = el('button', 'fx-add-btn', '+ Add behavior');
    const picker = el('div', 'be-picker'); picker.style.display = 'none';
    (reg.all() || []).forEach(def => {
      const b = el('button', 'be-pick-btn', def.label || def.type);
      b.addEventListener('click', () => {
        if (!Array.isArray(layer.behaviors)) layer.behaviors = [];
        const inst = reg.makeInstance ? reg.makeInstance(def.type, beDefaultProp(def, layer)) : { type: def.type, prop: beDefaultProp(def, layer), enabled: true, params: {} };
        if (inst) layer.behaviors.push(inst);
        afterBehavior();
        if (inst) revealBehavior(inst);   // #1384 (15): the new card in view, the sheet's place kept up to there
      });
      picker.appendChild(b);
    });
    add.addEventListener('click', () => { picker.style.display = picker.style.display === 'none' ? 'grid' : 'none'; });
    s.appendChild(add);
    s.appendChild(picker);
    return s;
  }

  // ===== Volume panel — keyframeable audio level + easing (left rail: ◆ + curve) =====
  /* Volume ceiling (queue 195). Ezra: "I want to be able adjust the volume up to like 1000%." Above
   * unity is Web Audio only — `el.volume` cannot exceed 1 — and the boost stage in audio-fx-live.js
   * clamps to the same number, so the UI cannot ask for a gain the audio path will not honour. */
  /* bughunt5 #1: the range lives in FM.LIMITS.volume (js/scene.js), which the undo sanitiser clamps to as well. It was 10 here
     and 4 there, so one undo cut a song at 600 % to 400 %. */
  const VOL_MIN = FM.LIMITS.volume[0], VOL_MAX = FM.LIMITS.volume[1];

  function volumePanel(layer) {
    if (layer.volume == null) layer.volume = 1;
    const panel = el('div', 'mt-panel vol-panel');
    const volPct = () => Math.round((layer.volume == null ? 1 : FM.evalProp(layer.volume, FM.time)) * 100);   // raw level (mute is a separate flag, shown on the speaker)
    /* UP TO 1000% (queue 195). Ezra: "I want to be able adjust the volume up to like 1000%."
     * It was capped at 1, and that cap was not arbitrary — `el.volume` CANNOT exceed 1 (assigning 2
     * throws IndexSizeError and the value stays 1), so a wider slider on its own would have been
     * silent in the preview and loud in the export. Above unity now goes through the Web Audio boost
     * stage in audio-fx-live.js instead, with a limiter, so preview and file agree.
     * `el.volume` still carries everything UP TO unity — fades, solo, mute and the de-click all live
     * there and are untouched — and the two multiply back to the value asked for. */
    const setPct = pct => {
      const f = Math.max(VOL_MIN, Math.min(VOL_MAX, pct / 100));
      const wasBoosted = FM.audioFxLive && FM.audioFxLive.needsBoost && FM.audioFxLive.needsBoost(layer);
      FM.setProp(layer, 'volume', f, FM.time);            // keyframe-aware (writes a kf when animated)
      const m = FM.media.get(layer.id); if (m && m.el) m.el.volume = Math.min(1, f);
      /* CROSSING unity has to (re)build the routing — the chain does not exist below it, and it must
       * come back OUT when you drop back down, or a clip stays in Web Audio for no reason. Only on the
       * crossing, not on every drag step, or each pixel of movement would tear down a live graph. */
      if (FM.audioFxLive) {
        const nowBoosted = FM.audioFxLive.needsBoost && FM.audioFxLive.needsBoost(layer);
        if (nowBoosted !== wasBoosted) FM.audioFxLive.sync(layer);
        /* Any gain stage the clip has follows the drag — the boost, and on an iPhone the level stage that
           stands in for its read-only el.volume (queue 690). setBoost is a no-op on a clip with neither. */
        else if (FM.audioFxLive.setBoost) FM.audioFxLive.setBoost(layer, f);
      }
      FM.requestRender(); if (FM.reconcileAudio) FM.reconcileAudio();
    };

    // left rail: ◆ keyframe + easing-curve button
    const left = el('div', 'mt-rail mt-rail-left');
    const anim = FM.isAnimated(layer.volume), onHere = FM.hasKeyframeAt(layer.volume, FM.time);
    const kfBtn = el('button', 'mt-kf' + (anim ? ' active' : '') + (onHere ? ' here' : ''), '◆');
    kfBtn.title = onHere ? 'Remove volume keyframe at playhead' : 'Keyframe the volume at the playhead';
    keyframeName(kfBtn, 'Volume', () => layer.volume);
    kfBtn.addEventListener('click', () => { FM.toggleProp(layer, 'volume', FM.time, 1); FM.requestRender(); if (FM.timeline) FM.timeline.rebuild(); FM.inspector.refresh(); commitH(); });
    left.appendChild(kfBtn);
    const easeBtn = el('button', 'mt-ease'); easeBtn.innerHTML = MT_ICONS.ease; easeBtn.title = 'Volume easing curve';
    easeBtn.addEventListener('click', () => { FM._volEasing = true; FM.inspector.refresh(); });
    left.appendChild(easeBtn);

    // center: value box + big slider + fades
    const center = el('div', 'mt-center');
    const values = el('div', 'mt-values');
    const control = el('div', 'mt-control vol-control');
    center.append(values, control);
    /* S71l (#1290): where the ruler has the hand (Simple under the look), the number's own arrows and a drag across it take the ruler along: it stood at
       the number from before and went on saying that one to a screen reader. With the look off, today's ruler, which waits for the next refresh */
    const vbox = mtVBox('Volume', volPct, v => setPct(Math.round(v)), { dp: 0, unit: '%', scrub: 1, min: VOL_MIN * 100, max: VOL_MAX * 100, onScrub: () => { if (slider._v2) sync(); } });
    values.appendChild(vbox);

    const srow = el('div', 'vol-slider-row');
    const mute = el('button', 'vol-mute');
    const muteIcon = () => { const m = !!layer.muted || volPct() <= 0; mute.classList.toggle('on', m); mute.innerHTML = svgIcon(m ? 'M11 5 6 9H3v6h3l5 4zM17 9l4 6M21 9l-4 6' : 'M11 5 6 9H3v6h3l5 4zM16 8.5a4 4 0 0 1 0 7'); };
    muteIcon();
    /* THE EFFECTS-STYLE SCRUB RULER, not a dot on a line (queue 195) — his words: "The volume slider
       needs to be like the effects slider and not a dot on a line, because I want to be able adjust
       the volume up to like 1000%." The two halves are one requirement: an `<input type=range>` maps
       its whole travel onto its min..max, so at 0–1000% every ordinary level would be squeezed into
       the first tenth of the bar and 100% would be a few pixels from the left. A scrub ruler has no
       ends to run out of — the same control the effect params use, and the reason he asked for it. */
    const slider = tickStrip({
      min: VOL_MIN * 100, max: VOL_MAX * 100, step: 1, unit: '%', dflt: 100, read: volPct,
      apply: v => { setPct(Math.round(v)); if (vbox._refresh) vbox._refresh(); muteIcon(); },
      release: () => commitH(),
    });
    slider.classList.add('vol-strip');
    /* #1290: under the look, prototype v2's hand (nothing with the look off; its write keeps whole percents); typing is the Volume box's
       own, which Enter opens */
    rulerV2Strip(slider, vbox.querySelector('.mt-vbox-val'), { label: 'Volume', unit: '', type: () => { const n = vbox.querySelector('.mt-vbox-val'); if (n) n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); } });
    // Kept because FM.inspector.syncTransform below calls it every time the playhead moves — on a
    // keyframed volume the displayed level changes without anyone touching the control.
    const sync = () => { if (slider._sync) slider._sync(volPct()); if (vbox._refresh) vbox._refresh(); muteIcon(); };
    // Mute is a whole-clip flag (FM.layerVolume returns 0 when set) — NOT a 0-keyframe at the playhead,
    // so it works the same whether or not volume is animated. The slider still shows the real level.
    mute.addEventListener('click', () => { layer.muted = !layer.muted; if (FM.reconcileAudio) FM.reconcileAudio(); FM.requestRender(); muteIcon(); commitH(); });
    srow.append(mute, slider);
    control.appendChild(srow);

    if (layer.fadeIn == null) layer.fadeIn = 0; if (layer.fadeOut == null) layer.fadeOut = 0;
    const fmax = Math.max(1, Math.min(10, round(layer.duration, 1)));
    // reconcileFades, NOT reconcileAudio: these fire on every pointermove, and the full reconcile restarts every
    // reversed clip's audio each time — a buzz while dragging (queue 894). See FM.reconcileFades in js/app.js.
    /* bughunt3 #3: a half of a split carries the span its fades were measured over (fadeInLead / fadeOutTail, js/scene.js). A fade
       set here is his own, from this clip's edge, so setting one clears that side's span: Fade in 2 s starts from silence. */
    /* #1381 (2): …AND EACH STOPS WHERE THE OTHER ONE BEGINS (FM.fadeRoom), in the tenths the rows are set in, so a 4 s clip with Fade in at 3 takes Fade out up to 1 */
    const fadeTop = which => () => Math.floor(FM.fadeRoom(layer, which) * 10 + 1e-6) / 10;
    control.appendChild(rangeRow('Fade in (s)', () => round(layer.fadeIn, 1), v => { layer.fadeIn = Math.max(0, v); delete layer.fadeInLead; if (FM.reconcileFades) FM.reconcileFades(); }, 0, fmax, 0.1, null, 0, fadeTop('in')));
    control.appendChild(rangeRow('Fade out (s)', () => round(layer.fadeOut, 1), v => { layer.fadeOut = Math.max(0, v); delete layer.fadeOutTail; if (FM.reconcileFades) FM.reconcileFades(); }, 0, fmax, 0.1, null, 0, fadeTop('out')));

    // Audio tools live WITH the Volume section (the ⋯ menu path was easy to miss on PC).
    const tools = el('div', 'vol-tools');
    const wavBtn = el('button', 'vol-tool-btn', 'Save audio as WAV…');
    wavBtn.addEventListener('click', () => { if (FM.downloadLayerAudio) FM.downloadLayerAudio(layer); });
    // Karaoke is a TOGGLE: the label + state follow whether an instrumental track is live, and it can be
    // flipped off from either the source clip or the karaoke track itself.
    const kState = FM.karaokeState ? FM.karaokeState(layer) : 'off';
    const karBtn = el('button', 'vol-tool-btn' + (kState === 'off' ? '' : ' on'),
      kState === 'off' ? 'Remove vocals (karaoke)' : 'Restore vocals');
    karBtn.title = kState === 'twin' ? 'This is the karaoke track. Restore the original vocals'
      : kState === 'on' ? 'Vocals are removed. Press to restore' : 'Mute the vocals and add an instrumental track (stereo only)';
    /* The button goes dead while the work runs, as well as the guard inside toggleKaraoke. Belt and
       braces on purpose: the guard is the correctness (any caller, any route), this is the honesty —
       a button that still looks pressable during a multi-second render is what invited the second tap. */
    karBtn.addEventListener('click', async () => {
      if (karBtn.disabled) return;
      karBtn.disabled = true;
      try { if (FM.toggleKaraoke) await FM.toggleKaraoke(layer); }
      finally { karBtn.disabled = false; if (FM.inspector) FM.inspector.refresh(); }
    });
    /* REDUCE NOISE (#966 B24, refers to #545) — js/noise-reduction.js, ported from the ChatGPT pile (d59b8cfd) and corrected:
       tools/design/plans/pile-reducenoise/NOTES.md. The button opens its settings under it; Apply makes a cleaned copy that
       plays instead of this clip (the clip and its file are never changed); pressed again, from either, the original comes
       back. The settings and whether they are open live in noise-reduction.js for the session, so a redraw keeps them.
       Every word here goes in as text. */
    const NR = FM.noiseReduction;
    const nrParts = [];
    if (NR) {
      const nState = NR.state(layer), nOn = nState === 'on' || nState === 'twin';
      const nrBtn = el('button', 'vol-tool-btn' + (nOn ? ' on' : ''), nOn ? 'Restore original audio' : 'Reduce noise…');
      nrBtn.title = nState === 'twin' ? 'This is the cleaned copy. Press to go back to the original sound'
        : nState === 'on' ? 'Noise is reduced. Press to go back to the original sound'
        : nState === 'blocked' ? 'Turn Remove vocals off first. A clip can have one or the other'
        : 'Turn down steady hiss, hum or room noise under a voice';
      const nrBox = el('div', 'vol-noise');
      nrBox.hidden = nOn || nState === 'blocked' || !NR.isOpen(layer);
      if (!nOn) nrBtn.setAttribute('aria-expanded', String(!nrBox.hidden));
      nrBtn.addEventListener('click', () => {
        if (nrBtn.disabled) return;
        if (nOn) {
          nrBtn.disabled = true;
          try { NR.restore(layer); } finally { nrBtn.disabled = false; if (FM.inspector) FM.inspector.refresh(); }
          return;
        }
        if (nState === 'blocked') { if (FM.toast) FM.toast('Turn Remove vocals off first. A clip can have Remove vocals or Reduce noise, not both', 4000); return; }
        nrBox.hidden = !nrBox.hidden;
        NR.setOpen(layer, !nrBox.hidden);
        nrBtn.setAttribute('aria-expanded', String(!nrBox.hidden));
      });
      if (!nOn && nState !== 'blocked') {
        const s = NR.settingsFor(layer);
        nrBox.appendChild(rangeRow('Amount', () => s.amount, v => { s.amount = v; }, 0, 1, 0.05));
        nrBox.appendChild(rangeRow('Reduction (dB)', () => s.reduction, v => { s.reduction = v; }, 0, 30, 1));
        nrBox.appendChild(rangeRow('Sensitivity', () => s.sensitivity, v => { s.sensitivity = v; }, 0, 1, 0.05));
        nrBox.appendChild(checkRow('Keep voice', !!s.keepVoice, c => { s.keepVoice = c; }));
        nrBox.appendChild(el('div', 'vol-noise-note', 'Learns the noise from the pauses between words and turns it down. Makes a cleaned copy that plays instead. This clip is not changed.'));
        const listenBtn = el('button', 'vol-tool-btn', 'Listen to removed noise');
        const applyBtn = el('button', 'vol-tool-btn vol-noise-apply', 'Apply');
        let seen = false, misses = 0;
        const paint = () => {
          if (applyBtn.isConnected) seen = true;
          else if (seen || ++misses > 50) return false;   // this card was redrawn (or never shown): stop updating it
          const j = NR.job(), mine = !!(j && j.layerId === layer.id);
          listenBtn.textContent = NR.previewing(layer) ? 'Stop listening' : 'Listen to removed noise';
          applyBtn.textContent = mine ? 'Stop (' + Math.floor((j.progress || 0) * 100) + '%)' : 'Apply';
          listenBtn.disabled = !!j;
          applyBtn.disabled = !!j && !mine;
          return true;
        };
        listenBtn.addEventListener('click', async () => {
          if (listenBtn.disabled) return;
          if (NR.previewing(layer)) { NR.stopPreview(); return; }
          try { await NR.preview(layer, s); }
          catch (e) { if (FM.toast) FM.toast('Could not play the removed noise: ' + (e && e.message || e), 4000); }
        });
        applyBtn.addEventListener('click', async () => {
          if (applyBtn.disabled) return;
          const j = NR.job();
          if (j && j.layerId === layer.id) { NR.cancel(); return; }
          await NR.apply(layer, s);
          if (FM.inspector) FM.inspector.refresh();
        });
        nrBox.append(listenBtn, applyBtn);
        paint();
        NR.listen(paint);
      }
      nrParts.push(nrBtn, nrBox);
    }
    /* AUTO-DUCK (#966 B25, refers to #545) — js/auto-duck.js, ported from the ChatGPT pile (3b65fae1) and corrected:
       tools/design/plans/pile-autoduck/NOTES.md. The button opens its settings under it: whose speech (any other clip that
       sounds, or one he picks), Amount, Attack, Release and Padding. Generate finds the speech, asks, then writes ordinary
       volume keyframes on this clip in one undo step; his own volume keyframes are kept. The settings and whether the box is
       open live in auto-duck.js for the session, so a redraw keeps them and moving a slider is not an undo step. Every clip
       name goes in as text. */
    const AD = FM.autoDuck;
    const adParts = [];
    if (AD) {
      const adOn = AD.hasDuck(layer);
      const adBtn = el('button', 'vol-tool-btn' + (adOn ? ' on' : ''), adOn ? 'Auto-duck (on)…' : 'Auto-duck music…');
      adBtn.title = 'Turn this clip down while someone talks in another clip';
      const adBox = el('div', 'vol-duck');
      adBox.hidden = !AD.isOpen(layer);
      adBtn.setAttribute('aria-expanded', String(!adBox.hidden));
      adBtn.addEventListener('click', () => {
        adBox.hidden = !adBox.hidden;
        AD.setOpen(layer, !adBox.hidden);
        adBtn.setAttribute('aria-expanded', String(!adBox.hidden));
      });
      const s = AD.settingsFor(layer);
      const keyRow = el('div', 'prop-row vol-duck-key');
      keyRow.appendChild(el('label', null, 'Duck under'));
      const keySel = document.createElement('select');
      keySel.setAttribute('aria-label', 'Duck under');
      const anyOpt = document.createElement('option'); anyOpt.value = 'any'; anyOpt.textContent = 'Any speech'; keySel.appendChild(anyOpt);
      AD.candidates(layer).forEach(c => {
        const o = document.createElement('option'); o.value = c.id; o.textContent = (c.name && String(c.name).trim()) || 'Audio clip';
        keySel.appendChild(o);
      });
      keySel.value = s.key;
      if (keySel.value !== s.key) { s.key = 'any'; keySel.value = 'any'; }
      keySel.addEventListener('change', () => { s.key = keySel.value; });
      keyRow.appendChild(keySel);
      adBox.appendChild(keyRow);
      adBox.appendChild(rangeRow('Amount (dB)', () => s.amount, v => { s.amount = v; }, 0, 30, 1));
      adBox.appendChild(rangeRow('Attack (s)', () => s.attack, v => { s.attack = v; }, 0.05, 1, 0.05));
      adBox.appendChild(rangeRow('Release (s)', () => s.release, v => { s.release = v; }, 0.1, 2, 0.05));
      adBox.appendChild(rangeRow('Padding (s)', () => s.padding, v => { s.padding = v; }, 0, 0.5, 0.05));
      adBox.appendChild(el('div', 'vol-duck-note', 'Finds where someone talks and writes volume keyframes that turn this clip down there. You are asked first, and your own volume keyframes are kept.'));
      const goBtn = el('button', 'vol-tool-btn vol-duck-go', adOn ? 'Update keyframes' : 'Generate keyframes');
      goBtn.addEventListener('click', async () => {
        if (goBtn.disabled) return;
        goBtn.disabled = true;
        goBtn.textContent = 'Finding the speech…';
        try { await AD.generate(layer, s); }
        finally { goBtn.disabled = false; goBtn.textContent = AD.hasDuck(layer) ? 'Update keyframes' : 'Generate keyframes'; if (FM.inspector) FM.inspector.refresh(); }
      });
      adBox.appendChild(goBtn);
      if (adOn) {
        const rmBtn = el('button', 'vol-tool-btn', 'Remove ducking');
        rmBtn.title = 'Take away the keyframes Auto-duck wrote. Your own stay';
        rmBtn.addEventListener('click', () => { AD.remove(layer); if (FM.inspector) FM.inspector.refresh(); });
        adBox.appendChild(rmBtn);
      }
      adParts.push(adBtn, adBox);
    }
    const afxBtn = el('button', 'vol-tool-btn' + (FM.layerHasAudioFx && FM.layerHasAudioFx(layer) ? ' on' : ''), 'Audio effects…');
    afxBtn.title = 'Reverb, EQ, delay and more for this clip';
    afxBtn.addEventListener('click', () => FM.inspector.openCategory('audiofx'));
    const arBtn = el('button', 'vol-tool-btn', 'Audio → keyframes…');
    arBtn.title = 'Drive scale, opacity, rotation or position from this clip’s loudness';
    arBtn.addEventListener('click', () => { leaveFxBrowser(); if (FM.audioReact) FM.audioReact.openSheet(layer); });   // S71l: its sheet takes the browser's panel
    tools.append(wavBtn, karBtn, ...nrParts, ...adParts, afxBtn, arBtn);
    control.appendChild(tools);

    /* #1255 IV3: under the new look (never in Simple), at every width, the level is the fader (volFader, above) in a column with
       the mute under it, and the keyframe and easing buttons head the column beside it, over the two fades. Today's own
       elements are moved, nothing is rebuilt: the same mute, the same rail, the same fade rows; only the ruler row and the
       number box give their place to the fader. With the look off this panel is today's to the element. */
    let fader = null;
    if (!(FM.editor && FM.editor.isSimple && FM.editor.isSimple()) && FM.newLook && FM.newLook.on && FM.newLook.on()) {
      fader = volFader(volPct, v => { setPct(Math.round(v)); if (vbox._refresh) vbox._refresh(); muteIcon(); }, () => commitH(), VOL_MIN * 100, VOL_MAX * 100);
      const fad = el('div', 'vol-fad'), fcol = el('div', 'vol-fcol'), fr = el('div', 'vol-fr');
      mute.classList.add('vol-fmute');
      fcol.append(fader, mute);
      fr.appendChild(left);
      [].slice.call(control.children).filter(n => n.classList.contains('prop-wrap')).forEach(n => fr.appendChild(n));
      fad.append(fcol, fr);
      srow.remove(); values.remove();
      center.insertBefore(fad, control);
      panel.append(center);
    } else panel.append(left, center);
    // follow the playhead when volume is keyframed
    FM.inspector.syncTransform = () => { if (!document.contains(panel)) return; sync(); if (fader && fader._sync) fader._sync(); };
    return panel;
  }

  // Advanced text options — everything [the reference app]'s focused text bar leaves out. Surfaced as the editor's "Aa"
  // sheet (FM._textExtras) so all text controls live WITH text editing, not scattered. Outline lives in
  // Border & Shadow; text fill lives in Color & Fill — this is Style / Spacing / Line height / Curve /
  // Animate / Captions only. `rerender` rebuilds the host (the inspector, or the editor's Aa popover).
  function buildTextExtras(layer, body, rerender) {
    rerender = rerender || function () { FM.inspector.refresh(); };
    const styr = el('div', 'prop-row'); styr.appendChild(el('label', null, 'Style'));
    const sseg = el('div', 'seg');
    const bB = el('button', 'seg-btn' + (layer.bold ? ' on' : ''), 'B'); bB.style.fontWeight = '700';
    bB.addEventListener('click', () => { layer.bold = !layer.bold; bB.classList.toggle('on', layer.bold); FM.requestRender(); commitH(); });
    const iB = el('button', 'seg-btn' + (layer.italic ? ' on' : ''), 'I'); iB.style.fontStyle = 'italic';
    iB.addEventListener('click', () => { layer.italic = !layer.italic; iB.classList.toggle('on', layer.italic); FM.requestRender(); commitH(); });
    sseg.append(bB, iB); styr.appendChild(sseg); body.appendChild(styr);
    if (layer.letterSpacing == null) layer.letterSpacing = 0;
    if (layer.lineHeight == null) layer.lineHeight = 1.15;
    /* AND IF IT CANNOT WORK HERE, SAY SO ON THE CONTROL ITSELF (#686). Letter spacing is drawn by
     * ctx.letterSpacing, which not every browser's canvas has. Where it is missing this slider moved
     * its number, wrote its value and re-rendered, and the letters did not budge — with nothing
     * anywhere explaining why. That is #645 and #661's complaint word for word: the screen said one
     * thing and the app did another. FM.textSpacingOK() MEASURES it rather than asking whether the
     * property exists, and this reuses the same "does nothing here" pill the effects stack already
     * uses for exactly this sentence, so it is one existing answer in a second place rather than a
     * new one. Only the Spacing slider is tagged: the Text Spacing EFFECT also carries line height,
     * which works everywhere, so tagging the whole effect dead would be a false warning — and a wrong
     * warning is the same defect as a wrong reassurance. */
    const spRow = rangeRow('Spacing', () => layer.letterSpacing, v => { layer.letterSpacing = v; }, -10, 60, 1);
    const spOK = FM.textSpacingOK ? FM.textSpacingOK() : null;
    if (spOK && !spOK.letter) {
      /* UNDER the row, not inside the label and not on the row itself. Inside the label it would land
       * in label.textContent, where other code matches rows by their exact label text; on the row it
       * would compete for width with the scrub strip, which is the 380px overflow the effects stack
       * already has a note about. Its own line costs nothing and cannot squeeze anything. */
      const dt = el('span', 'fx-dead-tag', 'does nothing here');
      dt.title = "This browser's canvas cannot space letters, so this slider will move but the text will not.";
      dt.style.display = 'inline-block';
      dt.style.margin = '2px 0 6px 6px';
      spRow.appendChild(dt);
    }
    body.appendChild(spRow);
    body.appendChild(rangeRow('Line height', () => layer.lineHeight, v => { layer.lineHeight = v; }, 0.8, 2.5, 0.05));
    body.appendChild(rangeRow('Curve', () => layer.textCurve || 0, v => { layer.textCurve = v; }, -180, 180, 1));
    if (!layer.textAnim) layer.textAnim = { preset: 'none', unit: 'char', durIn: 0.6, durOut: 0, stagger: 0.04 };
    const an = layer.textAnim;
    const ar2 = el('div', 'prop-row'); ar2.appendChild(el('label', null, 'Animate'));
    const asel = document.createElement('select');
    /* ⚠️ THIS LIST AND THE ONE IN js/compositor.js ARE THE SAME LIST, and nothing enforces that —
       an entry here with no branch there is a menu option that silently does nothing, which is exactly
       the class of bug queue 572 was about. The suite asserts every option renders differently from
       "none" (queue 573); if you add one, add it in both places or that test fails.
       Grouped deliberately: the five entrances he already had, then the four new entrances, then the
       two that NEVER SETTLE — wave and jitter keep moving for the layer's whole life, which is a
       different kind of thing and is why they sit at the bottom rather than mixed in. */
    [['none', 'None'], ['fade', 'Fade in'], ['fade-up', 'Fade up'], ['typewriter', 'Typewriter'], ['pop', 'Pop'], ['slide', 'Slide in'],
     ['drop', 'Drop in'], ['spin', 'Spin in'], ['zoom-out', 'Zoom in from big'], ['stretch', 'Stretch'],
     ['wave', 'Wave (keeps moving)'], ['jitter', 'Jitter (keeps moving)']].forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === an.preset) o.selected = true; asel.appendChild(o); });
    asel.addEventListener('change', () => { an.preset = asel.value; FM.requestRender(); commitH(); rerender(); });
    ar2.appendChild(asel); body.appendChild(ar2);
    if (an.preset !== 'none') {
      const ur = el('div', 'prop-row'); ur.appendChild(el('label', null, 'By'));
      const usel = document.createElement('select');
      [['char', 'Character'], ['word', 'Word'], ['line', 'Line']].forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === an.unit) o.selected = true; usel.appendChild(o); });
      usel.addEventListener('change', () => { an.unit = usel.value; FM.requestRender(); commitH(); });
      ur.appendChild(usel); body.appendChild(ur);
      body.appendChild(rangeRow('Duration in (s)', () => an.durIn, v => { an.durIn = Math.max(0, v); }, 0, 3, 0.05));
      body.appendChild(rangeRow('Stagger (s)', () => an.stagger, v => { an.stagger = Math.max(0, v); }, 0, 0.3, 0.01));
      body.appendChild(rangeRow('Fade out (s)', () => an.durOut, v => { an.durOut = Math.max(0, v); }, 0, 3, 0.05));
    }
    if (layer.captions && layer.captions.length) {
      body.appendChild(el('div', 'cap-title', 'Captions'));
      const capBox = el('div', 'cap-list'); body.appendChild(capBox);
      if (FM.captionsEditor) FM.captionsEditor.mount(capBox, layer);
      body.appendChild(checkRow('Caption background', !!layer.captionBg, v => { layer.captionBg = v; FM.requestRender(); }));
    } else {
      const capBtn = el('button', 'btn cap-make', '+ Use as caption track');
      capBtn.addEventListener('click', () => {
        // Commit + close the focused text editor first, so the caption captures what's actually typed
        // and the editor's textarea can't write the old text back over the now-empty layer.text.
        if (FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive() && FM.textEdit.layerId() === layer.id) FM.textEdit.stop();
        if (FM.captions) FM.captions.makeTrack(layer);
        else { layer.captions = [{ start: 0, end: 2, text: layer.text || 'Caption' }]; layer.text = ''; }
        FM.requestRender(); commitH();
        if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
        if (FM.inspector) FM.inspector.refresh();
      });
      body.appendChild(capBtn);
      // Speech detection is the reason to make a caption track at all, so it is reachable from the
      // empty state too — FM.captions.detect() converts the layer and fills the grid in one press
      // (carrying whatever text was already on the layer onto the first cue).
      if (FM.captionsEditor && FM.captionsEditor.detectRow) {
        body.appendChild(FM.captionsEditor.detectRow(layer, () => { if (FM.inspector) FM.inspector.refresh(); }));
      }
    }
  }
  /* #1199: the defaults a page fills in while it is drawn are no edit of his (FM.history.drew): this page's, and the text sections the text editor draws. */
  function drawnFor(layer, draw) {
    const was = FM.history && FM.history.drew ? JSON.stringify(layer, FM.jsonReplacer) : null;
    draw();
    if (was != null) FM.history.drew(layer, was);
  }
  FM._textExtras = (layer, body, rerender) => drawnFor(layer, () => buildTextExtras(layer, body, rerender));
  /* #1255 TX2 (js/text-edit.js): the text composer asks the same question as the shape page above (shapeIA2rOn): the new look on, in
     the Full editor. Called, never copied, so the two can never give different answers. */
  FM._fullLook = shapeIA2rOn;
  /* #1255 EM2: a typed sign the EM sheet drew is its drawing (FM.ICON, js/drawn-x.js) in the Full editor under the look. These rows are
     Simple's too (a text's Style opens this panel there), so the one mode test this release may use decides, shapeIA2rOn's: with the
     look off, or in Simple, the sign is today's. The node keeps its class, title and name; data-em says which drawing it wears. */
  function emIco(node, name) {
    if (!node || !shapeIA2rOn() || !FM.drawnIcon) return node;
    const d = FM.drawnIcon(name);
    if (!d) return node;
    node.textContent = '';
    node.appendChild(d);
    node.setAttribute('data-em', name);
    return node;
  }

  // ===== CAMERA OPTIONS — Camera View · Focus Blur · Fog =====
  // Three sub-screens behind one card, the way Move & Transform holds its modes: a rail of icons and
  // a transient FM._camTab, so the tab you were last on never becomes a field saved into the project.
  const CAM_TABS = [
    { key: 'view',  label: 'Camera View', icon: 'M3 8.5 8.5 4v3H14a6 6 0 0 1 0 12H9M3 8.5 8.5 13v-3' },
    { key: 'focus', label: 'Focus Blur',  icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9' },
    { key: 'fog',   label: 'Fog',         icon: 'M4 16h16M6 19h12M7 13h10a5 5 0 0 0-10 0' },
    /* Motion blur is the CAMERA's, not a layer's (queue 31b). Layers do not render through the camera —
       they are drawn into one plate and the camera transform is applied to that whole plate — so a
       per-layer blur cannot see a pan, and putting the switch on a layer would be a switch that does
       nothing. It is also how every real editor has it, and it is the answer to "why doesn't my whip
       pan smear". */
    { key: 'blur',  label: 'Motion Blur',  icon: 'M4 8h16M4 12h11M4 16h16M18 12h2' },
  ];
  // The lens the compositor has always used is f = 2 × project height, which through the ordinary
  // pinhole relation is 28.07° — so that is what Field of view reads on a camera nobody has touched,
  // and nothing moves until you drag it. Wider = shorter focal length = stronger perspective, and
  // every depth effect (z scaling, parallax, focus falloff) firms up together because all of them
  // divide by f.
  function camLegacyFov(P) { return +(2 * Math.atan((P.height || 1080) / 2 / Math.max(1, (P.height || 1080) * 2)) * 180 / Math.PI).toFixed(1); }
  /* #1255: THE CAMERA'S PARAGRAPHS ARE BEHIND ONE SMALL "?". His words, 23 Nov: "There shouldn't be any explanations like that. We have
     tutorials for a reason"; asked about the camera, 24 Nov: "question marks for the camera are fine for now", and of such a mark:
     "a question mark that takes you to the tutorial page that explains it all there." Six paragraphs stood under these controls every
     time the panel was open (what Field of view is, what Focus blur and Fog do, on and off, what Shutter and Samples mean). They are
     gone from the panel and said in the camera's own lesson (tutorials/15-camera.md), which the "?" beside the tab's name shows
     HERE, in the panel, with ‹ back: the pattern of the cog's Friends block (#1243 ST8), drawn through FM.tutorials (createElement
     and textContent only), so the panel and the Tutorials tab can never disagree. FM._camHelp is transient, like FM._camTab: never
     saved, and it belongs to the camera it was opened on.
     WHAT STAYS: the line that says these controls can do nothing on a flat scene (queue 595). It reports THIS scene, at the moment it
     matters, and goes away when a layer has depth: not a how-to.
     THE PAGE IS NEVER EMPTY (review MERGE-2): a lesson is fetched at this version's ?v=, and sw.js drops the last version's copy, so
     after an update an offline phone could not load it and the page said only "Couldn't load". So the page opens at once on a short
     paragraph of its own for the tab he came from (CAM_HELP below), and the lesson replaces it when it loads; if it never loads, the
     paragraph stays. The pattern of the Friends block's page (howItWorks, collab-ui.js drawFriendsHelp). */
  const CAM_HELP = {
    view: 'Field of view is the lens: wide pushes layers at different depths apart, narrow flattens the scene. Distance moves the camera in and out. Both only matter when layers sit at different depths.',
    focus: 'Focus blur softens layers by their depth. Focus distance is the depth that stays sharp, and Depth of field is how far either side of it also stays sharp. It only works when layers sit at different depths.',
    fog: 'Fog washes far layers towards a colour. A layer at the Near distance is untouched, and at the Far distance it is the fog colour. It only works when layers sit at different depths.',
    blur: 'Motion blur smears the scene while the camera moves. Shutter is how long the shutter stays open (0.5 is what film uses). More Samples is smoother and slower.',
  };
  function camHelp(body) {
    const row = el('div', 'cs-backrow cam-helprow');
    const back = emIco(el('button', 'cs-backbtn', '‹'), 'back'); back.type = 'button';   // #1255 EM2: the sheet's back chevron, in Full under the look
    back.setAttribute('aria-label', 'Back');
    back.addEventListener('click', () => { FM._camHelp = false; FM.inspector.refresh(); });
    row.appendChild(back);
    row.appendChild(el('div', 'cam-help-title', 'How the camera works'));
    body.appendChild(row);
    const page = el('div', 'cs-helpbody cam-helpbody'), art = el('div', 'cs-lesson');
    const tab = CAM_HELP[FM._camTab] ? FM._camTab : 'view';
    art.appendChild(el('p', 'tut-intro cam-help-own', CAM_HELP[tab]));   // at once, and the offline answer
    page.appendChild(art);
    body.appendChild(page);
    if (FM.tutorials && FM.tutorials.load && FM.tutorials.render) FM.tutorials.load('15-camera.md').then(src => { if (art.isConnected) FM.tutorials.render(src, art); }, () => {});
    try { back.focus({ preventScroll: true }); } catch (e) {}
  }
  function camPanel(layer, body) {
    const P = FM.scene.project;
    if (FM._camHelp && FM._camHelpFor === layer.id) { camHelp(body); return; }
    FM._camHelp = false;
    const tab = CAM_TABS.some(c => c.key === FM._camTab) ? FM._camTab : 'view';
    const rail = el('div', 'cam-rail');
    CAM_TABS.forEach(c => {
      const b = el('button', 'cam-tab' + (c.key === tab ? ' on' : ''));
      b.innerHTML = svgIcon(c.icon); b.title = c.label;
      b.addEventListener('click', () => { FM._camTab = c.key; FM.inspector.refresh(); });
      rail.appendChild(b);
    });
    body.appendChild(rail);
    const head = el('div', 'cam-head');
    head.appendChild(el('div', 'insp-sub-label', (CAM_TABS.find(c => c.key === tab) || {}).label));
    const q = el('button', 'cs-help cam-help', '?'); q.type = 'button'; q.title = 'How the camera works';   // #1255: where the paragraphs went
    q.setAttribute('aria-label', 'How the camera works');
    q.addEventListener('click', () => { FM._camHelp = true; FM._camHelpFor = layer.id; FM.inspector.refresh(); });
    head.appendChild(q);
    body.appendChild(head);
    if (tab === 'blur') {
      if (!layer.motionBlur || typeof layer.motionBlur !== 'object') layer.motionBlur = { enabled: false, shutter: 0.5, samples: 8 };
      const mb = layer.motionBlur;
      body.appendChild(checkRow('Motion blur', !!mb.enabled, v => { mb.enabled = !!v; FM.requestRender(); FM.inspector.refresh(); commitH(); }));
      if (mb.enabled) {
        body.appendChild(rangeRow('Shutter', () => (mb.shutter != null ? mb.shutter : 0.5),
          v => { mb.shutter = Math.max(0, Math.min(12, v)); FM.requestRender(); }, 0, 12, 0.05));   // 12: queue 695, matching the layer version
        body.appendChild(rangeRow('Samples', () => Math.round(mb.samples || 8),
          v => { mb.samples = Math.max(2, Math.min(32, Math.round(v))); FM.requestRender(); }, 2, 32, 1));
      }
      return;
    }
    /* ⚠️ ONE ANSWER TO "IS THIS SCENE FLAT", SHARED BY EVERY CAMERA CONTROL THAT NEEDS DEPTH
       (queue 595 + the sweep that followed it). Field of view, Distance and Focus blur all act on the
       gap between layers in Z, and all three are dead without one. **Two copies of this test would drift
       — one tab would start warning while the other stayed quiet about the same scene.**
       Returns null when there IS depth, so the caller adds nothing and the warning cannot become
       furniture. `layer` is the camera itself and is excluded: its own Z is the dolly, not the scene's. */
    function flatSceneWarning(cam, whatIsDead) {
      const hasDepth = (FM.scene && FM.scene.layers || []).some(l => l && l !== cam && l.transform &&
        l.transform.z != null && Math.abs(FM.evalProp(l.transform.z, FM.time) || 0) > 0.5);
      if (hasDepth) return null;
      const w = el('div', 'insp-hint insp-hint-warn');
      // #1386 CH1: the card he opens is shown as Position / Scale (renamed in #287), so the warning says that name.
      w.textContent = 'Nothing in this scene has depth yet, so ' + whatIsDead + ': every layer sits at the same Z. Give a layer some depth first: select it, open Position / Scale, and change Z beside X and Y.';
      return w;
    }

    if (tab === 'view') {
      body.appendChild(rangeRow('Field of view', () => (layer.fov != null ? FM.evalProp(layer.fov, FM.time) : camLegacyFov(P)),
        v => { layer.fov = Math.max(5, Math.min(160, v)); FM.requestRender(); }, 5, 160, 0.5));
      // Distance IS the camera's own Z — it already exists, already keyframes, and already feeds the
      // parallax maths. Giving it a second home here rather than a second field keeps one truth.
      body.appendChild(rangeRow('Distance', () => -(layer.transform.z != null ? FM.evalProp(layer.transform.z, FM.time) : 0),
        v => { FM.setTransform(layer, 'z', -Math.round(v), FM.time); FM.requestRender(); }, -2000, 4000, 5));
      /* ⚠️ SAY WHEN THESE CONTROLS CANNOT DO ANYTHING — queue 595. Ezra: *"Field of view and distance
         sliders don't work in camera"*, with two screenshots proving it: FOV 5 → 159 and Distance
         −2000 → 4000, and an identical picture.
         **He was right, and nothing here was broken.** MEASURED: on a FLAT scene those two change **0
         pixels**; give one layer `z = 900` and the same FOV change moves **77,759**. Both controls act on
         DEPTH, and a scene whose layers all sit at the same Z has none — so the lens correctly has
         nothing to work with, and the hint below cheerfully promised parallax it could not deliver.
         ⚠️ **This is the third time the app has known something and not said it** (#572's effects browser,
         #578's motion blur). The fix is the same each time: say it where he is looking, at the moment it
         matters — not in a manual.
         ⚠️ **It names the CONTROL that fixes it.** "Nothing has depth" is a diagnosis; "set Z in Move" is
         an instruction, and Z is already there beside X and Y. Telling him the problem without the cure
         is what made this a bug report in the first place. */
      const w = flatSceneWarning(layer, 'these two do nothing');
      if (w) body.appendChild(w);
      return;
    }
    if (tab === 'focus') {
      if (!layer.focus) layer.focus = { enabled: false, distance: 0, dof: 200, blur: 0.5 };
      /* ⚠️ FOCUS NEEDS DEPTH TOO — found by sweeping for the queue-595 shape rather than waiting for him
         to report it a second time. MEASURED at v13.04: with Focus blur ON and every layer at the same Z,
         turning it on changes **0 pixels**; give one layer `z = 900` and the same switch changes
         **39,542**. It is the identical fault to Field of view, one tab across in the same panel.
         Focus separates NEAR from FAR — `off = |zz - distance| - dof` — so with no depth there is nothing
         to separate, and the blur it can produce is a uniform wash over everything, which is not what
         anyone reaches for a focus control to do.
         **Same helper, same words, same colour as the View tab** — one truth about what "flat" means,
         rather than a second copy that can drift from it. */
      const fw = flatSceneWarning(layer, 'Focus blur has nothing to separate');
      if (fw) body.appendChild(fw);
      const f = layer.focus;
      body.appendChild(checkRow('Focus blur', !!f.enabled, v => { f.enabled = v; FM.requestRender(); FM.inspector.refresh(); commitH(); }));
      if (!f.enabled) return;
      body.appendChild(rangeRow('Focus distance', () => FM.evalProp(f.distance, FM.time) || 0, v => { f.distance = Math.round(v); FM.requestRender(); }, -2000, 4000, 5));
      body.appendChild(rangeRow('Depth of field', () => FM.evalProp(f.dof, FM.time) || 200, v => { f.dof = Math.max(1, Math.round(v)); FM.requestRender(); }, 1, 3000, 5));
      body.appendChild(rangeRow('Blur strength', () => FM.evalProp(f.blur, FM.time) || 0, v => { f.blur = Math.max(0, Math.min(2, v)); FM.requestRender(); }, 0, 2, 0.05));
      return;
    }
    if (!layer.fog) layer.fog = { enabled: false, color: '#ffffff', near: 0, far: Math.round((P.height || 1080) * 2) };
    const g = layer.fog;
    body.appendChild(checkRow('Fog', !!g.enabled, v => { g.enabled = v; FM.requestRender(); FM.inspector.refresh(); commitH(); }));
    if (!g.enabled) return;
    const cr = el('div', 'prop-row'); cr.appendChild(el('label', null, 'Colour'));
    cr.appendChild(colorField(() => g.color || '#ffffff', v => { g.color = v; FM.requestRender(); commitH(); }));
    body.appendChild(cr);
    /* #1386 FOG1: Near and Far were two free rulers, so Near could pass Far, where the lesson says Near is untouched and Far is all
       fog. Each stops at the other, as the fades do: Near at most Far, Far at least Near; a typed number lands on that limit. */
    const fogNear = () => FM.evalProp(g.near, FM.time) || 0, fogFar = () => FM.evalProp(g.far, FM.time) || 0;
    body.appendChild(rangeRow('Near distance', fogNear, v => { g.near = Math.round(Math.min(v, fogFar())); FM.requestRender(); }, -2000, 4000, 5, null, 0, fogFar));
    body.appendChild(rangeRow('Far distance', fogFar, v => { g.far = Math.round(Math.max(v, fogNear())); FM.requestRender(); }, -2000, 8000, 5, null, 0, null, fogNear));
  }

  /* TRANSFORM motion blur — Motion Blur (Object) — has NO block here any more, deliberately.
   * `motionBlurBlock()` lived here and built its Shutter and Samples rows, and it had lost its last
   * caller, so the effect rendered with nothing to adjust while its own toast pointed at a panel that
   * did not have it either (queue 695, 1 Sep). It is an ORDINARY EFFECT now — `js/fx-browser.js` adds a
   * real `objectblur` instance, exactly as sheet mode and the save-file migration already did — so the
   * generic effect card draws its controls from the catalog, where Shutter reaches 12.
   * The dead copy is gone rather than re-wired: it clamped Shutter to 1, which queue 379 raised to 4
   * and queue 540 to 12, so re-connecting it would have quietly reinstated the old ceiling. */


  function buildCategory(key, layer, body) {
    if (key === 'cameraopts') { camPanel(layer, body); return; }
    if (key === 'transform') {
      body.appendChild(moveTransformPanel(layer));
      if (layer.type !== 'camera') body.appendChild(parentControl(layer));   // parenting lives with the transform it inherits (the camera ignores a parent) (#11)
      // Behaviors ride the per-layer transform reads (applyLayerTransform / layerOpacity). A GROUP's own
      // transform is applied to its children via applyParentChain with RAW evalProp — never through the
      // resolver — so a group's behaviors would render nothing. Hide the control there rather than ship a
      // dead switch. The CAMERA gets them since v3.46: its composite reads route through behaviorValue,
      // so a Wiggle on the camera is the one-tap whole-scene shake (with z-depth parallax riding it).
      if (layer.type !== 'group') { const bb = behaviorsBlock(layer); if (bb) body.appendChild(bb); }
    } else if (key === 'volume') {
      /* #1249: a SONG (a clip that is sound only) has no Colouring & Media card, so the Replace media… that left the layer ⋯
         menu opens its own main section instead: the same FM.replaceMedia, first in Volume. */
      if (isAudioOnly(layer) && FM.replaceMedia) {
        const rep = el('button', 'btn fill-media-pick insp-replace-media', 'Replace media…');
        rep.type = 'button';
        rep.addEventListener('click', () => FM.replaceMedia(layer.id));
        body.appendChild(rep);
      }
      body.appendChild(volumePanel(layer));
    } else if (key === 'speed') {
      if (layer.speed == null) layer.speed = 1;
      // Left rail (◆ keyframe + easing curve) beside the speed control — keyframed speed
      // = SPEED RAMPING: playback accelerates/decelerates along the eased curve between keyframes.
      const spRow = el('div', 'mt-panel spd-panel');
      const rail = el('div', 'mt-rail mt-rail-left');
      const spAnim = FM.isAnimated(layer.speed), spHere = FM.hasKeyframeAt(layer.speed, FM.time);
      const kfBtn = el('button', 'mt-kf' + (spAnim ? ' active' : '') + (spHere ? ' here' : ''), '◆');
      keyframeName(kfBtn, 'Speed', () => layer.speed);
      kfBtn.title = spHere ? 'Remove the speed keyframe at the playhead' : 'Keyframe the speed at the playhead (speed ramp)';
      kfBtn.addEventListener('click', () => { FM.toggleProp(layer, 'speed', FM.time, 1); FM.requestRender(); FM.seekVideosToTime(); if (FM.timeline) FM.timeline.rebuild(); FM.inspector.refresh(); commitH(); });
      rail.appendChild(kfBtn);
      const easeBtn = el('button', 'mt-ease'); easeBtn.innerHTML = MT_ICONS.ease; easeBtn.title = 'Speed easing curve';
      easeBtn.addEventListener('click', () => { FM._spdEasing = true; FM.inspector.refresh(); });
      rail.appendChild(easeBtn);
      spRow.appendChild(rail);
      const spCenter = el('div', 'mt-center spd-center');
      /* ---- Speed to the playhead (queue 184) --------------------------------------------------
       * His words: "let's say your clip is slightly too short for what you need, then you can go on
       * the timeline to exactly where you want it to last to, then press a button and it will change
       * the speed to go exactly to that point."
       *
       * So the speed is SOLVED, not nudged. The invariant is the source span — duration × speed, the
       * amount of footage in the clip — which re-timing never changes. Want the clip to end at time
       * T with its start fixed? The new duration is T − start, so the new speed is span / (T − start).
       * One divide; the value of this feature is that you never work it out yourself.
       *
       * Above the slider, matching where [the reference app] puts them. Two buttons, one per edge, because those are
       * the two things that can actually be solved — see the note in REQUESTS #184 about the four in
       * his screenshot. Deliberately NOT disabled when the playhead is out of range: the panel does
       * not rebuild while you scrub, so a button greyed out at build time would still be grey after
       * you moved the playhead somewhere valid. Same reasoning, and the same comment, as the trim
       * buttons in the quick row — each handler checks the CURRENT playhead instead. */
      function spdSolve(toEnd) {
        // A ramp is a curve through several speeds; there is no single speed to solve for, and
        // overwriting it would silently throw the ramp away.
        if (FM.isAnimated(layer.speed)) {
          if (FM.toast) FM.toast('This clip has a speed ramp. Solving one speed would throw the ramp away', 2800);
          return;
        }
        const span = layer.duration * FM.speedAt(layer, layer.start);   // the footage, which re-timing never changes. speedAt, not `|| 1` (queue 451): a malformed prop is an object and this span would be NaN
        const end = layer.start + layer.duration;
        const want = toEnd ? (FM.time - layer.start) : (end - FM.time);
        if (!(want > 0.02)) {
          if (FM.toast) FM.toast(toEnd ? 'Put the playhead after the clip starts' : 'Put the playhead before the clip ends', 2400);
          return;
        }
        let sp = span / want;
        sp = Math.max(SPD_MIN, Math.min(SPD_MAX, sp));
        const durBefore = layer.duration;
        layer.speed = sp;
        layer.duration = Math.max(0.1, span / sp);
        // Clamp against the source actually left, exactly as the slider and the trim grips do.
        const mm = FM.media.get(layer.id);
        const srcDur = (mm && mm.duration) ? mm.duration : Infinity;
        if (layer.type === 'video' && isFinite(srcDur)) {
          layer.duration = Math.max(0.1, Math.min(layer.duration, (srcDur - (layer.trimStart || 0)) / sp));
        }
        // Holding the RIGHT edge means the left edge moves — and it moves to wherever the clamped
        // duration actually put it, not to the playhead we were aiming at, or a clip clamped by its
        // source would end up somewhere neither edge was asked for.
        if (!toEnd) layer.start = end - layer.duration;
        /* PIVOT ON THE EDGE THAT DID NOT MOVE (#686). scaleLayerKeyframes defaults its pivot to
         * layer.start, which is right for every other caller — the speed slider and the trim grips all
         * hold the LEFT edge. This one does not: "start at the playhead" holds the RIGHT edge and slides
         * the start, and the line above has just overwritten layer.start with the new one. So the
         * keyframes were pivoted on the edge that moved, and measured from it too, which is wrong twice
         * over: a keyframe that sat on the clip's first frame no longer sat on its first frame, and the
         * whole animation drifted out of step with the bar it belongs to. Pivoting on `end` is the same
         * arithmetic as "offset from the OLD start, scaled, laid off the NEW start" — end is fixed by
         * construction here, including after the source clamp, because start is derived from it. */
        if (durBefore > 0 && FM.scaleLayerKeyframes) FM.scaleLayerKeyframes(layer, layer.duration / durBefore, toEnd ? layer.start : end);
        if (FM.refitGroupsFor) FM.refitGroupsFor(layer);   // queue 626 — the group follows its contents
        const newEnd = layer.start + layer.duration;
        if (newEnd > FM.scene.project.duration) FM.scene.project.duration = newEnd;
        const m2 = FM.media.get(layer.id);
        if (m2 && m2.el) { try { m2.el.playbackRate = Math.min(16, Math.max(0.0625, sp)); } catch (e) {} }
        FM.seekVideosToTime(); FM.timeline.rebuild(); commitH(); FM.inspector.refresh();
        if (FM.toast) FM.toast('Speed ' + (Math.round(sp * 100) / 100) + '×', 1600);
      }
      {
        const sbar = el('div', 'spd-solve-row');
        const mk = (title, icon, toEnd) => {
          const b = el('button', 'qr-btn spd-solve');
          b.title = title; b.innerHTML = svgIcon(icon);
          b.setAttribute('aria-label', title);
          b.addEventListener('click', () => spdSolve(toEnd));
          sbar.appendChild(b);
        };
        // Same icon vocabulary as the trim pair, so the row reads as "the speed version of those".
        mk('Speed so the clip STARTS at the playhead (the end stays put)', 'M6 4v16M6 4h4M6 20h4M14 4v16', false);
        mk('Speed so the clip ENDS at the playhead (the start stays put)', 'M18 4v16M18 4h-4M18 20h-4M10 4v16', true);
        // #1255 IS3: the new look writes each one's name beside its drawing, as the board does
        if (sbar.children[0]) sbar.children[0].dataset.name = 'Start at playhead';
        if (sbar.children[1]) sbar.children[1].dataset.name = 'End at playhead';
        spCenter.appendChild(sbar);
        spCenter.appendChild(el('div', 'insp-hint', 'Park the playhead, then press one of these. The speed is worked out so the clip begins or ends there.'));
      }
      const smSpeed = !!(FM.editor && FM.editor.isSimple && FM.editor.isSimple());
      const spdPct = () => Math.round((FM.evalProp(layer.speed, FM.time) || 1) * 100);
      const setSpdPct = v => {
        const sp = Math.max(SPD_MIN, v / 100);
        if (FM.isAnimated(layer.speed)) {
          FM.setProp(layer, 'speed', sp, FM.time);          // ramp: writes/updates a keyframe at the playhead; clip window stays fixed
        } else {
          FM.setClipSpeed(layer, sp);   // queue 980 (2.3): the body below moved, unchanged, into FM.setClipSpeed so Simple's Speed calls the same code
        }
        const m = FM.media.get(layer.id); if (m && m.el) { try { m.el.playbackRate = Math.min(16, Math.max(0.0625, FM.evalProp(layer.speed, FM.time) || 1)); } catch (e) {} }
        FM.seekVideosToTime();
        FM.timeline.rebuild();
      };
      /* #1255 IS3: the speedometer in the ruler's place under the new look, at every width (never in Simple, whose Speed is its own
         0.25x to 4x pick). The same setter, the same release (keep the step for undo, then rebuild), the same 1 to 100000 %. */
      const spdDial = !smSpeed && !!(FM.newLook && FM.newLook.on && FM.newLook.on());
      /* #1255 IS3 (s69, to match his boards IS3-dark-phone, IS3-{light-phone,dark-desk,light-desk}): with the dial, the keyframe and
         easing buttons sit at the right end of the title row, as all four boards draw them, and not alone on a row of their own
         over the dial (a near-blank row, on the phone and the computer). The title row becomes a head row for this page only
         (the clip's Customise Shape, IK2, does the same on a phone); the rail they leave empty is not built. */
      const spdBack = spdDial && root ? root.querySelector(':scope > .cat-back') : null;
      if (spdBack) {
        const head = el('div', 'cat-head-row spd-head'), tools = el('div', 'spd-head-tools');
        spdBack.replaceWith(head);
        spdBack.classList.add('cat-back-flex');
        tools.append(kfBtn, easeBtn);
        head.append(spdBack, tools);
        rail.remove();
      }
      if (spdDial) spCenter.appendChild(speedDial(() => (FM.evalProp(layer.speed, FM.time) || 1) * 100, setSpdPct, () => { commitH(); FM.inspector.refresh(); }, SPD_MIN * 100, SPD_MAX * 100));
      else spCenter.appendChild(rangeRow('Speed %', spdPct, setSpdPct, smSpeed ? 25 : SPD_MIN * 100, smSpeed ? 400 : SPD_MAX * 100, 5, () => FM.inspector.refresh(), 5));   // S4a: Simple's range is DESIGN's 0.25x to 4x; Full keeps 1 to 1000 %
      if (spAnim) spCenter.appendChild(el('div', 'insp-hint', 'Speed is keyframed (ramp): the clip length stays fixed while playback speeds up and slows down along the curve. Use the curve button to shape the easing.'));
      spRow.appendChild(spCenter);
      body.appendChild(spRow);
      // Frame blend + Reverse are about VIDEO frames/audio. Since viewAllowed now gates the whole
      // panel to layers with a source (layerHasSource), this is video/audio only anyway — the guard
      // stays as the the only guard (queue 759) it always was.
      if (layer.type === 'video') {
        if (layer.frameBlend == null) layer.frameBlend = false;
        body.appendChild(checkRow('Smooth slow-motion (frame blend)', layer.frameBlend, async v => {
          layer.frameBlend = v;
          if (v) await FM.ensureReverseCache(layer); else if (FM.maybeClearCache) FM.maybeClearCache(layer);
          FM.requestRender(); FM.seekVideosToTime();
        }, 'blend'));   // #1255 S70: the drawing IS3-dark-desk gives this toggle (drawn only under the look)
        body.appendChild(checkRow('Reverse (video + audio)', layer.reversed, async v => {
          layer.reversed = v; FM.timeline.rebuild();
          if (v) await FM.ensureReverseCache(layer); else if (FM.maybeClearCache) FM.maybeClearCache(layer);
          FM.requestRender(); FM.seekVideosToTime();
          // Flipping this MID-PLAYBACK changes which audio path owns the clip, and nothing here used
          // to say so — the element kept emitting forward audio under a backwards picture, or the
          // synthesized reverse buffer played on over a resumed element. (BUG-HUNT)
          if (FM.reconcileAudio) FM.reconcileAudio();
        }, 'reverse'));   // #1255 S70: the drawing IS3-dark-desk gives this toggle (drawn only under the look)
      }
    } else if (key === 'blend') {
      // Opacity slider on top, then blend families as expandable rows.
      //
      // ORDER AND NAMING ARE OURS, DELIBERATELY. Cutout sits directly under Basic because keeping
      // or punching a hole is the thing people reach for constantly — it doesn't belong buried at
      // the bottom under the colour maths. Brighten leads Deepen (adding light is the common case),
      // and Invert trails because it's the specialist. Labels use Australian spelling and plain
      // words for the same operations — the ids underneath are unchanged, so projects, presets and
      // the AI ops keep working regardless of what a row is called.
      if (fullWanted()) body.appendChild(opacityDeskRow(layer));   // #1255 S70 must-fix 5: IM-REC desk's row, on the computer's card
      else body.appendChild(transformRow(layer, 'opacity', 'Opacity', { step: 0.01, dp: 2, ease: true, slider: { min: 0, max: 1, step: 0.01 } }));
      const CATS = [
        ['Basic', [['normal', 'Normal']]],
        ['Cutout', [['mask-include', 'Stencil'], ['mask-exclude', 'Punch Out']]],
        ['Brighten', [['screen', 'Screen'], ['lighten', 'Lighten'], ['lighter-color', 'Brightest Colour'], ['color-dodge', 'Colour Dodge'], ['linear-dodge', 'Add']]],
        ['Deepen', [['multiply', 'Multiply'], ['darken', 'Darken'], ['darker-color', 'Deepest Colour'], ['color-burn', 'Colour Burn'], ['linear-burn', 'Linear Burn']]],
        ['Punch', [['overlay', 'Overlay'], ['soft-light', 'Soft Light'], ['hard-light', 'Hard Light'], ['soft-overlay', 'Gentle Overlay'], ['vivid-light', 'Vivid Light'], ['linear-light', 'Linear Light'], ['pin-light', 'Pin Light']]],
        ['Tint', [['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colourise'], ['luminosity', 'Luminance']]],
        ['Invert', [['difference', 'Difference'], ['exclusion', 'Exclusion'], ['subtract', 'Minus'], ['divide', 'Ratio']]],
      ];
      // Legacy/unlisted modes still resolve to their family so the current mode is always visible.
      // 'add' is the old Porter-Duff PLUS id kept for projects that already use it — new picks get
      // 'linear-dodge', which is the same look but composites correctly under opacity.
      const FAMILY = { add: 'Brighten' };
      const cur = layer.blendMode || 'normal';
      CATS.forEach(c => { const fam = FAMILY[cur]; if (fam === c[0] && !c[1].some(m => m[0] === cur)) c[1].push([cur, cur.charAt(0).toUpperCase() + cur.slice(1)]); });
      const catOf = m => { const hit = CATS.find(c => c[1].some(x => x[0] === m)); return hit ? hit[0] : CATS[0][0]; };   // a mode on no list: the first family, Basic, so a computer always shows one
      const activeCat = catOf(cur);
      if (FM.newLook && FM.newLook.on && FM.newLook.on()) body.appendChild(blendStrip(layer, CATS, cur, activeCat));
      if (!FM._blendOpen) FM._blendOpen = {};
      CATS.forEach(([name, modes]) => {
        /* A GROUP WITH ONE MEMBER IS A ROW, NOT A DROPDOWN (queue 388). Ezra: "make it so that the basic
           tab with normal as an option is just normal with no tab, it's a waste of time to open a tab when
           there's only one choice in it."
           Written as the general rule rather than as `name === 'Basic'`, which the entry asked for and which
           costs nothing here: the next single-member group — a legacy mode that lands alone in its family,
           or a family trimmed to one — behaves correctly without anyone remembering this. The row shows the
           MODE's name ("Normal"), not the group's ("Basic"): with the tab gone the group name is a label for
           a set you can no longer see, and the thing you are tapping is the mode.
           It stays a real button, which is clause 2's warning: Normal is the default every layer starts on,
           so this row is how you come BACK from another mode and must not degrade into a caption. */
        const single = modes.length === 1;
        const row = el('div', 'blend-cat' + (activeCat === name ? ' active' : '') + (single ? ' blend-cat-single' : ''));
        const head = el('button', 'blend-cat-head');
        const open = !single && !!FM._blendOpen[name];
        const curIn = modes.find(m => m[0] === cur);
        if (single) {
          head.innerHTML = '<span class="blend-cat-name">' + modes[0][1] + '</span>' + (curIn ? '<span class="blend-check">✓</span>' : '');
          head.addEventListener('click', () => { layer.blendMode = modes[0][0]; FM.requestRender(); FM.inspector.refresh(); commitH(); });
        } else {
        head.innerHTML = '<span class="blend-arrow">' + (open ? '▾' : '▸') + '</span><span class="blend-cat-name">' + name + '</span>' +
          (curIn ? '<span class="blend-cur">' + curIn[1] + '</span><span class="blend-check">✓</span>' : '');
        head.addEventListener('click', () => { const was = !!FM._blendOpen[name]; FM._blendOpen = {}; if (!was) { FM._blendOpen[name] = true; pendingReveal = { sel: '.blend-list' }; } FM.inspector.refresh(); });   // accordion: only ONE dropdown open at a time
        }
        row.appendChild(head);
        if (open) {
          const list = el('div', 'blend-list');
          modes.forEach(([mode, label]) => {
            const b = el('button', 'blend-mode' + (cur === mode ? ' on' : ''), label);
            b.addEventListener('click', () => {
              if (stencilRefused(layer, mode)) return;   // #1385 CM1
              layer.blendMode = mode; FM.requestRender(); FM.inspector.refresh(); commitH();
            });
            list.appendChild(b);
          });
          row.appendChild(list);
        }
        body.appendChild(row);
      });
    } else if (key === 'captions') {
      /* The captions card (queue 150 part 1). Everything that used to be buried in the Aa sheet, one
       * tap from the layer: detection at the top — it is the reason to use captions at all — and the
       * cue grid under it. This card does not own that UI, it hosts it: js/captions.js still builds
       * both, so the Aa sheet and this card can never drift into two different captions editors. */
      if (!FM.captionsEditor) {
        body.appendChild(el('div', 'insp-hint', 'The captions editor failed to load. Hard-refresh and try again.'));
      } else if (Array.isArray(layer.captions)) {
        const host = el('div', 'cap-host');
        FM.captionsEditor.mount(host, layer);
        body.appendChild(host);
      } else {
        body.appendChild(el('div', 'insp-hint', 'Turn this text layer into a caption track to give it timed cues, or detect them from a clip’s audio.'));
        const mk = el('button', 'btn cap-make', '+ Use as caption track');
        mk.addEventListener('click', () => {
          if (FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive() && FM.textEdit.layerId() === layer.id) FM.textEdit.stop();
          if (FM.captions) FM.captions.makeTrack(layer);
          FM.requestRender(); commitH();
          if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
          if (FM.inspector) FM.inspector.refresh();
        });
        body.appendChild(mk);
        // …and detection straight from the empty state, because it converts the layer AND fills the
        // grid in one press. Making someone press "use as caption track" first is a step for nothing.
        if (FM.captionsEditor.detectRow) {
          body.appendChild(FM.captionsEditor.detectRow(layer, () => { if (FM.inspector) FM.inspector.refresh(); }));
        }
      }
    } else if (key === 'presets') {
      const pwrap = el('div', 'preset-wrap rows');

      /* SEARCH AND TAG CHIPS (queue 331 clauses 4, 7, 8). Ezra: *"there's no way to search presets or
         organise … each tag menu will appear at the top and each time you create a new tag a new option
         will appear at the top"*. The chips ARE those menus: one per tag in use, so creating a tag on a
         preset makes its chip appear here by construction rather than by a second list that has to be
         kept in step. "All" leads the row so there is always a way back out of a filter. */
      const bar = el('div', 'preset-tools');
      const q = el('input', 'preset-search');
      q.type = 'search'; q.placeholder = 'Search presets'; q.value = presetQuery;
      q.setAttribute('aria-label', 'Search presets');
      /* 'input', not 'change': he asked to SEARCH, and a box that only filters when you leave it is a
         box you have to be told how to use. The card rebuild puts focus back, since rebuilding replaces
         the node the caret was in. */
      q.addEventListener('input', () => {
        presetQuery = q.value;
        FM.inspector.refresh();
        const again = document.querySelector('#inspector .preset-search');
        if (again) { again.focus(); const n = again.value.length; try { again.setSelectionRange(n, n); } catch (e) {} }
      });
      bar.appendChild(q);
      const tags = FM.presetTags.list();
      /* #1113: A TAG NOTHING CARRIES ANY MORE FILTERS NOTHING. Its chip is drawn from the tags in use, so with the last one cleared (or the last preset
         that had it deleted) the filter stayed on with no chip left to turn it off: an empty card on every layer until the app was loaded again */
      if (presetTag && !tags.some(t => t.toLowerCase() === presetTag.toLowerCase())) presetTag = '';
      if (tags.length) {
        const chips = el('div', 'preset-chips');
        const chip = (label, val) => {
          const b = el('button', 'preset-chip' + (presetTag === val ? ' on' : ''), label);
          b.type = 'button';
          b.addEventListener('click', () => { presetTag = (presetTag === val) ? '' : val; FM.inspector.refresh(); });
          chips.appendChild(b);
        };
        chip('All', '');
        tags.forEach(t => chip(t, t));
        bar.appendChild(chips);
      }
      pwrap.appendChild(bar);

      // One filter for both lists: a row survives if the search matches its name or one of its tags,
      // and if the chosen tag (when there is one) is on it.
      const tagsOf = k => FM.presetTags.get(k);
      const passes = (name, key) => {
        const t = tagsOf(key);
        if (presetTag && t.map(x => x.toLowerCase()).indexOf(presetTag.toLowerCase()) < 0) return false;
        const needle = presetQuery.trim().toLowerCase();
        if (!needle) return true;
        return name.toLowerCase().indexOf(needle) >= 0 || t.some(x => x.toLowerCase().indexOf(needle) >= 0);
      };
      /* UNTAGGED LAST (clause 9) — *"loose ones that aren't tagged will appear at the bottom like they
         do now"*. A stable partition, not a sort: within each half the order the store already has is
         the order he saved them in, and shuffling that to satisfy "grouped" would lose it. */
      const byTag = list => list.filter(x => tagsOf(x._k).length).concat(list.filter(x => !tagsOf(x._k).length));
      /* EVERY ROW SHOWS THE LAYER WITH THE PRESET ON IT. Ezra: "the preset menu I wanted to show what
       * the layer would look like with that effect … when you would tap on one thing it would show how
       * the effects preset would make the layer look, this is similar to how we have the effects menu
       * as it is". He is right that the engine was already there — the effects browser has had live
       * per-layer previews since v6.30; this card was still a row of text pills.
       * The tile is rendered by running the REAL apply on a throwaway clone (FM.fxThumbs.mountApplied),
       * not by a second description of what a preset does. A preview that could disagree with the row
       * you tap would be worse than no preview. */
      const canThumb = !!(FM.fxThumbs && FM.fxThumbs.mountApplied);
      let noPreview = false;
      // Keyed on CONTENTS, not name: re-saving a preset under a name it already had must not serve
      // the old picture out of the tile cache.
      const stamp = o => { const t = JSON.stringify(o) || ''; let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return t.length + '_' + h.toString(36); };
      /* Rename and Tags both go through prompt(), which is what the two Save buttons on this same card
         already do. A bespoke inline editor would be a nicer thing to own and a worse thing to meet:
         one idiom on one card beats two. */
      function presetHoldMenu(anchorEl, o) {
        const r = anchorEl.getBoundingClientRect();
        const store = o.storeKey.slice(0, 2) === 'lp' ? FM.layerPresets : FM.fxPresets;
        FM.contextMenu.show(r.left + 8, r.bottom + 4, [
          { label: 'Rename…', action: () => {
              const to = prompt('Rename preset:', o.name);
              if (to === null) return;
              if (store.rename(o.name, to) && FM.toast) FM.toast('Renamed to “' + String(to).trim() + '”');
            } },
          { label: 'Tags…', action: () => {
              const now = FM.presetTags.get(o.storeKey);
              const t = prompt('Tags for “' + o.name + '” (separate with commas):', now.join(', '));
              if (t === null) return;
              FM.presetTags.set(o.storeKey, String(t).split(','));
              if (FM.toast) FM.toast(String(t).trim() ? 'Tagged “' + o.name + '”' : 'Tags cleared');
            } }
        ], { from: r, opener: anchorEl });   // #1255 D1: under the new look it hangs from the held preset on a pointer
      }

      function presetRow(o) {
        const row = el('div', 'fxp-row insp-preset-row' + (o.cls || ''));
        if (canThumb && o.applyTo) {
          const th = el('div', 'fxb-thumb fxp-thumb'); th.dataset.cat = o.cat || 'stylize';
          const cv = el('canvas', 'fxb-thumb-cv');
          th.appendChild(cv);
          if (FM.fxThumbs.mountApplied(cv, o.key, layer, o.applyTo)) row.appendChild(th);
          else noPreview = true;   // nothing of this layer is on screen; a sample of another subject would mislead
        }
        const txt = el('div', 'fxp-txt');
        const nm = el('button', 'fxp-name insp-preset-name', o.name);
        nm.type = 'button'; nm.title = o.title;
        nm.addEventListener('click', () => { if (nm._held) { nm._held = false; return; } o.onTap(); });
        /* HOLD TO RENAME OR TAG (queue 331 clauses 5-6). Ezra: *"if you hold on a preset you can re name
           it and also tag it"*. A hold, not a second button: the row already carries a thumbnail, a name,
           a sub-line and a ✕ at 380px, and a fifth control is what made him ask for this card to be
           tidied in the first place.
           The tap that follows a hold is swallowed — otherwise letting go APPLIES the preset you were
           trying to rename, which on a card whose whole job is replacing your effect stack is the worst
           possible accident. Same guard the Add menu uses on its own long-press. */
        if (o.storeKey) {
          let ht = null;
          const stop = () => { if (ht) { clearTimeout(ht); ht = null; } };
          nm.addEventListener('pointerdown', () => {
            stop();
            ht = setTimeout(() => { ht = null; nm._held = true; presetHoldMenu(nm, o); }, 550);
          });
          ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(e => nm.addEventListener(e, stop));
          nm.addEventListener('contextmenu', e => { e.preventDefault(); nm._held = true; presetHoldMenu(nm, o); });
        }
        txt.appendChild(nm);
        if (o.sub) txt.appendChild(el('div', 'fxp-desc', o.sub));
        row.appendChild(txt);
        if (o.onDelete) {
          /* AN SVG CROSS, NOT THE CHARACTER (queue 331 clause 3). Ezra: *"the X isn't centred in this
             screenshot for each preset"*. The button was already a centred flex box, so nothing about
             the BOX was wrong — flex centres the line box and the font decides where the ink sits
             inside it, which is why an ✕ can look level on one screen and high on another. Third time
             this exact defect has been reported (the × and the magnifier in queue 209, the + in 296),
             and the fix is the same each time: draw it, so the ink is centred by geometry. */
          const d = el('button', 'fxp-del'); d.type = 'button'; d.title = 'Delete this preset';
          d.innerHTML = svgIcon('M6 6l12 12M18 6L6 18');
          d.addEventListener('click', e => { e.stopPropagation(); o.onDelete(); });
          row.appendChild(d);
        }
        return row;
      }

      // LAYER presets first (look + animations — the ones saved via "Save Preset")
      const lps = byTag(FM.layerPresets.list().map(p => { p._k = 'lp:' + p.name; return p; }))
                    .filter(p => passes(p.name, p._k));
      /* THE SAVE ACTION LEADS ITS SECTION (queue 331 clauses 1-2). Ezra: *"Get rid of explanation and
         put the save current effects as preset at the top"*. Both buttons used to sit UNDER their lists,
         so with a few presets saved the thing you came to the card to do was below the fold on a phone,
         and the first thing on screen was a sentence explaining what a preset is — the second time he
         has asked for an explanation block to go.
         Each button stays with the heading that names what it makes, rather than both being stacked at
         the very top: that pairing is what queue 329 was for, and separating a button from its own list
         would undo it to satisfy the word "top" too literally. The heading is unconditional now, so an
         empty section reads as a heading and a button rather than a button floating with nothing above
         it — which is what an empty "Look + animations" used to give you. */
      /* #1255 IR3 SHELVES (1255-PICKS.md 3.7, "ir3 is gud"; board inspector2/IR3-dark-phone): under the new look each kind is
         ONE SHELF, its save tile leading it and its presets beside it as tiles, so both kinds are on one screen. The shelf is
         a wrapper only the new look makes (FM.newLook.on(): the look really on), so with the look off this card is today's to
         the element. styles.css makes the wrapper no box at all (display: contents), so where no layout is drawn for it (a
         computer) the rows sit where they always did; tools/look/layout/inspector.css lays the shelf out on a phone. The
         Update button stays a full-width button above its shelf: the board does not draw it, and it is not a preset. */
      const shelves = !!(FM.newLook && FM.newLook.on && FM.newLook.on());
      const shelfOf = () => shelves ? el('div', 'preset-shelf') : pwrap;
      pwrap.appendChild(el('div', 'preset-sec', 'Look + animations'));
      const shL = shelfOf();
      const svL = el('button', 'fx-act', 'Save look + animations…');
      svL.addEventListener('click', () => FM.savePresetPrompt && FM.savePresetPrompt(layer));
      shL.appendChild(svL);
      /* UPDATE THE PRESET THIS LAYER CAME FROM (queue 407 clause 2). It appears only when the layer was
         applied from one that still exists, so it is never a dead control — and it closes his round trip:
         open a preset, edit the layer, press this, and that preset now holds what you can see. */
      const from = layer.fromPreset;
      if (from && FM.layerPresets.list().some(x => x.name === from)) {
        const up = el('button', 'fx-act insp-preset-update', 'Update “' + from + '”');
        up.title = 'Write this layer’s current look + animations back over the “' + from + '” preset';
        up.addEventListener('click', () => {
          if (FM.layerPresets.update(from, layer) && FM.toast) FM.toast('Updated “' + from + '”');
          FM.inspector.refresh();
        });
        pwrap.appendChild(up);
      }
      if (shL !== pwrap) pwrap.appendChild(shL);
      lps.forEach(p => {
        shL.appendChild(presetRow({
          name: p.name,
          key: 'lp:' + p.name + ':' + stamp(p.data),
          title: 'Apply “' + p.name + '”: look + animations',
          storeKey: p._k,
          // Its tags ARE the sub-line when it has any: on a filtered card "why is this one here" should
          // be answerable from the row, and 'Look + animations' is already the heading above it.
          sub: tagsOf(p._k).length ? tagsOf(p._k).map(t => '#' + t).join('  ') : 'Look + animations',
          applyTo: doc => FM.layerPresets.applyTo(p.data, doc),
          onTap: () => { FM.layerPresets.apply(p.name, layer); if (FM.toast) FM.toast('Applied “' + p.name + '”'); },
          onDelete: () => { FM.layerPresets.remove(p.name); }   // the store refreshes — see presetsChanged
        }));
      });
      /* THE LABELS SAY WHAT EACH ONE KEEPS (queue 329). Ezra: *"what is the difference between pressing
         save this layer as preset and save current effects? If none then just make one button not
         two"*. There IS a difference, so the merge he offered is not the right answer — but he could
         not tell from the buttons, which is the actual defect. One saves the whole layer including its
         transform and animation; the other saves the effect stack and nothing else.
         "Look + animations" is not a new phrase: it is exactly what the saved rows already call
         themselves a few lines up, so the words that describe the thing on the button are the words on
         the thing it makes. The contrast with "effects only" is what carries the difference — neither
         label needs a sentence under it, which is what he has asked twice to stop doing. */
      // "Effect looks" said no more than "My presets" did — the two headings were as interchangeable as
      // the two buttons under them, which is half of why the question got asked (queue 329).
      pwrap.appendChild(el('div', 'preset-sec', 'Effects only'));
      const shF = shelfOf();
      if (shF !== pwrap) pwrap.appendChild(shF);
      /* ⚠️ "Save as preset", not "Save effects only…" — queue 583, his words: *"Make this button say save
       as preset."* He circled this button.
       ⚠️ **The ⋯ menu's "Save this effect as preset…" is DELIBERATELY still different, and must stay so.**
       The entry said to make the two agree, and they now agree on the VOCABULARY — both say "preset" —
       while keeping the words that separate their scope: this button saves the whole STACK, that one
       saves THIS effect. Collapsing them to one string would make two different actions read as the same
       action, in the same panel, which is worse than the mismatch it fixed.
       The ellipsis goes with the rename: it promised a dialog to choose WHAT gets saved, and there is
       only a name prompt.
       ⚠️ **IT IS "Save effects only as preset", NOT the bare "Save as preset" HE ASKED FOR, AND THAT IS A
       DELIBERATE DEPARTURE FROM HIS WORDS.** Two of his own requests collide here. Queue 329 made this
       button and its sibling say WHAT EACH ONE KEEPS — the other is "Save look + animations…" — because
       an earlier pair ("Save this layer as preset" / "Save current effects") both read as "save a preset"
       and nobody could tell which kept the layer's motion. The suite asserts one of the two still says it
       keeps ONLY the effects, and the bare "Save as preset" says neither. **It went red on exactly that,
       which is the guard doing its job.**
       So this keeps his phrase — "as preset" — and keeps the word that carries the distinction. **Told
       him, rather than quietly delivering different words than he asked for**; the bare label is one
       word away if he would rather have it and lose the contrast. */
    const sv = el('button', 'fx-act', 'Save effects only as preset'); sv.disabled = !(layer.effects && layer.effects.length);
    sv.title = 'Save every effect on this layer as one preset, without its animation';
      // No refresh() here: the store fires presetsChanged on write (queue 330).
      sv.addEventListener('click', () => { const name = prompt('Preset name:', 'My look'); if (!name || !name.trim()) return; if (FM.fxPresets.save(name.trim(), layer.effects) && FM.toast) FM.toast('Saved preset “' + name.trim() + '”'); });
      shF.appendChild(sv);
      // A row is only APPLICABLE if it carries at least one effect this build can actually build.
      // 'fm.fxpresets' is written by more than one code path and nothing validates another's shape,
      // so rows turn up with .effects missing, empty, a string, or full of types the registry no
      // longer has. Those used to render as "(0 effects)" and, when tapped, ran
      // `layer.effects = [].map(…)` — silently deleting every effect on the selected layer with no
      // confirmation and nothing but an unprompted Ctrl+Z between the user and the loss.
      // Now an unusable row is inert and says why. (Queue #37 replaces both preset systems with one
      // namespace + migration, which retires this class of bug; this is the stop-the-bleeding fix.)
      // …and it goes through the same check as a layer preset and the clipboard (queue 218): this card alone put the stored values on the layer as they stood.
      const usableFx = p => sanitizeFxList((Array.isArray(p.effects) ? JSON.parse(JSON.stringify(p.effects)) : []).filter(knownFx));
      byTag(FM.fxPresets.list().map(p => { p._k = 'fp:' + p.name; return p; }))
        .filter(p => passes(p.name, p._k))
        .forEach(p => {
        const raw = Array.isArray(p.effects) ? p.effects : [];
        const fx = usableFx(p);
        const skipped = raw.length - fx.length;
        if (!fx.length) {
          // NOT hidden: a broken row you cannot see is a row you cannot delete. It stays visible, keeps
          // its ✕, and explains itself — and gets NO thumbnail, because there is nothing it could
          // honestly show. A tile here would be a picture of a look that will never be applied.
          const why = raw.length
            ? ('its ' + raw.length + ' effect' + (raw.length === 1 ? ' is' : 's are') + ' not in this build')
            : 'it was saved empty, or in a format this panel doesn’t read';
          const t0 = '“' + p.name + '” can’t be applied: ' + why + '. Applying it would wipe this layer’s effects, so it does nothing. Remove it with ✕.';
          shF.appendChild(presetRow({
            name: p.name, cls: ' broken', title: t0, sub: why,
            onTap: () => { if (FM.toast) FM.toast('“' + p.name + '” has no effects to apply: ' + why + '. Your effect stack is untouched.', 3600); },
            onDelete: p.builtin ? null : (() => { FM.fxPresets.remove(p.name); })
          }));
          return;
        }
        const t1 = (p.builtin ? 'Built-in: apply “' : 'Apply “') + p.name + '” (' + fx.length + ' effect' + (fx.length === 1 ? '' : 's') +
          (skipped ? ', ' + skipped + ' skipped: not in this build' : '') + ')';
        shF.appendChild(presetRow({
          name: p.name,
          key: 'fp:' + p.name + ':' + stamp(fx),
          cls: p.builtin ? ' builtin' : '',
          cat: (FM.fxRegistry.get(fx[0].type) || {}).category || 'stylize',
          title: t1,
          storeKey: p.builtin ? '' : p._k,   // a built-in cannot be renamed or deleted, so it gets no hold menu
          sub: (tagsOf(p._k).map(t => '#' + t).join('  ') + ' ' +
                fx.length + ' effect' + (fx.length === 1 ? '' : 's') + (skipped ? ' · ' + skipped + ' skipped' : '')).trim(),
          // A preset is a saved LOOK → it REPLACES the stack, and the preview has to show THAT, not the
          // layer's current effects with these added on top.
          applyTo: doc => { doc.effects = usableFx(p).map(e => JSON.parse(JSON.stringify(e))); },
          onTap: () => {
            const use = usableFx(p);   // re-read at click time: never assign an empty/unusable stack
            if (!use.length) { if (FM.toast) FM.toast('“' + p.name + '” has no effects to apply. Your effect stack is untouched.', 3600); return; }
            layer.effects = use.map(e => JSON.parse(JSON.stringify(e)));
            FM.inspector.refresh(); FM.timeline.rebuild(); FM.requestRender(); if (FM.history) FM.history.commit();
            if (FM.toast) FM.toast('Applied “' + p.name + '”' + (skipped ? ' (' + skipped + ' effect' + (skipped === 1 ? '' : 's') + ' skipped: not in this build)' : ''));
          },
          onDelete: p.builtin ? null : (() => { FM.fxPresets.remove(p.name); })
        }));
      });
      // Say WHY there are no pictures rather than leaving a column of bare names looking half-built.
      if (noPreview) pwrap.appendChild(el('div', 'insp-hint', 'No previews: nothing of this layer is on screen at the playhead.'));
      body.appendChild(pwrap);
    } else if (key === 'effects') {
      // Two stacks, one card (queue 45): the toggle picks which one the panel is editing, and matches
      // the one at the top of the Add Effect browser. It leads the panel so the answer to "where did
      // Audio Effects go" is the first thing on screen.
      const tab = fxTabFor(layer);
      const TABS = ['visual', 'filters', 'audio'];
      body.appendChild(fxModeToggle(layer, tab, k => {
        /* #1299: ONE LIST OF FILTERS ON THE SCREEN. In M6r desk's three columns the Add Effect menu stands beside this card, and it may be showing them
           already: the two lists share what is numbered, so the card leaves them there and says so */
        if (k === 'filters' && fltBeside()) return;
        clearFilterPreview(); fxTab = k; FM._fxEasing = null; kfNavSync(); FM.inspector.refresh();
      }));   // queue 729; no reveal since #1243 F8. kfNavSync (queue 690): the audio side arms a different stack's keyframes
      // An unknown audio answer rendered as available; settle it and demote the toggle if it's a no.
      probeAudioSide(layer, id => { const cur = FM.selectedLayer(FM.scene); if (cur && cur.id === id && view === 'effects') FM.inspector.refresh(); });
      if (tab === 'filters') {
        body.appendChild(filtersSection(layer));
      } else if (tab === 'audio') {
        const s = audioFxSection(layer);
        const h4 = s.querySelector('h4'); if (h4) h4.remove();
        body.appendChild(s);
      } else {
        // Motion Blur (Object) sits with the effects because that is where people look for it, and
        // because it reads as one: added from the browser, removed with an ×.
        // The Motion Blur (Object) block is GONE (queue 335) — it is an ordinary effect row now, which
        // is the whole point of that change. Leaving this would also re-create `layer.motionBlur` on
        // any layer whose card was opened, re-arming the legacy path the migration just retired.
        const s = effectsSection(layer);
        const h4 = s.querySelector('h4'); if (h4) h4.remove();
        body.appendChild(s);
        // Masks are rendered INSIDE the effect list by effectsSection now (queue 560) — they used to be
        // appended here, after the whole section, which put them below Copy / Paste / Save under their
        // own heading. That separate block is what he meant by "their own menu".
      }
    } else if (key === 'color') {
      /* Filters, at the top of Colouring (queue 113). Ezra asked for exactly this: "have a button at
         the top of the colouring section as a shortcut to it." And it belongs here — a filter IS a
         colour decision most of the time, and this is the panel you are already in when you decide the
         clip needs a look rather than a slider. Same picker as "+ Add Effect"'s neighbour, so there is
         one filter menu in the app rather than two that drift apart. */
      // The Filters shortcut now sits on the HEADER row beside "‹ Colouring" (queue 714) — see filterShortcut()
      // and the header branch in refresh(). It used to be a full-width row here, first in the body.
      /* REPLACE MEDIA, FIRST IN THE SECTION (#1249). His words: "that's the section where you go to replace media", and
         "in the three dot menu, you have a button for replace media, get rid of that". So this is its one door on a clip or a
         picture: the same FM.replaceMedia the menu called (the picker, the reuse tiles, the undo stash all come with it). */
      if ((layer.type === 'video' || layer.type === 'image') && FM.replaceMedia) {
        const rep = el('button', 'btn fill-media-pick insp-replace-media', 'Replace media…');
        rep.type = 'button';
        rep.addEventListener('click', () => FM.replaceMedia(layer.id));
        body.appendChild(rep);
      }
      // EVERY layer gets [the reference app]'s fill selector (None / Solid / Gradient / Media). On a video/image/
      // group, picking Solid (etc.) fully overwrites the content with that fill; None shows the
      // content as-is. A solid colour fills flat — gradients are their own tab, never an accident.
      fillPanel(layer, body);
      if (layer.type !== 'shape' && layer.type !== 'text' && FM.fillModeOf(layer) === 'none') {
        // Content is showing → offer the colour GRADE tools underneath (hidden while a fill
        // override paints the layer, where grading a replaced picture makes no sense).
        body.appendChild(el('div', 'insp-sub-label', 'Colour Tune'));
        const cwBox = el('div', 'cw-box'); body.appendChild(cwBox);
        if (FM.colorWheel) FM.colorWheel.mount(cwBox, layer);
        if (!layer.colorGrade) layer.colorGrade = { hue: 0, sat: 1 };
        const cg = layer.colorGrade;
        if (cg.lift == null) cg.lift = 0; if (cg.gamma == null) cg.gamma = 1; if (cg.gain == null) cg.gain = 1;
        body.appendChild(el('div', 'insp-sub-label', 'Grade (lift / gamma / gain)'));
        body.appendChild(rangeRow('Lift', () => cg.lift, v => { cg.lift = v; }, -0.3, 0.3, 0.01));
        body.appendChild(rangeRow('Gamma', () => cg.gamma, v => { cg.gamma = v; }, 0.3, 3, 0.05));
        body.appendChild(rangeRow('Gain', () => cg.gain, v => { cg.gain = v; }, 0, 3, 0.02));
      }
    } else if (key === 'border') {
      /* #1243 F7 — ONE FEATURE AT A TIME, EASY SWITCHING. His words: "the outlines and shadows menu… big buttons… opens up
         below… scroll deep… when you actually press on one it opens up that menu and then has a back button… Or… put all of
         the logos on like the right side layered up… press on one it switches to that menu… top… say what menu you're in…
         thumb can easily reach… like… the position and scale menu."
         The plan's recommended C (his first idea plus one-tap switching): the FRONT PAGE is the tiles, each with a lit dot
         while its feature is on, and a tap OPENS that feature's page instead of toggling it. A FEATURE PAGE has a header —
         ‹ back to the tiles, the feature's name, its on/off switch — then only that feature's rows (greyed and inert while
         it is off, so he sees the controls before turning it on), and a switcher row of the same pictures along the bottom,
         in thumb reach, the current one lit: one tap swaps the page. Nothing that is stored changes: layer.stroke / shadow /
         trimPath / repeater, their keyframes and Paste style are exactly as before; only the grouping does.
         (Not built: the picks he was also offered — (A) the pages with no switcher row, and (B) the pictures stacked down the
         right side, which is Position & Scale's rail and so [the reference app]'s, #1243 F6.)
         FM._bsPage is the page on show (null: the tiles); it lasts while this card stays open on this layer. */
      if (FM._bsPageFor !== layer.id) FM._bsPage = null;
      FM._bsPageFor = layer.id;
      const bsPage = FM._bsPage || null;
      const bsKinds = [];   // what this layer offers, in tile order: { kind, label, on, set, wide }
      const bsRows = el('div', 'bs-page-rows');   // the open page's rows (the blocks below fill it only for their own page)
      const bsGrid = el('div', 'bs-tiles');
      // ===== BORDER (parity, keyframeable) =====
      // Reuses layer.stroke as the single border. position = inside/center/outside. Group border = silhouette
      // dilation → outside only. size + colour are keyframeable (◆); position is a plain choice.
      // OPEN KINDS (line / arc / spiral / open pen path) GET THE TOGGLE TOO (queue 780). The renderer's stroke
      // branch draws `layer.stroke` as an under-stroke hugging the line from behind whenever stroke.enabled —
      // twice the line width, in stroke.color — so the border is real on them. v15.54 said "Border offered on
      // open shapes, since the renderer draws it" and then EXCLUDED them all via the new isOpenStroke(), which
      // left stroke.enabled unreachable from the UI and a bordered spiral impossible to edit. Position is
      // hidden on open kinds (the renderer ignores it there), and Size is not offered because stroke.width IS
      // the line width on an open kind — it lives under Line width in Edit Shape / Colour & Fill.
      const openKind = isOpenStroke(layer);   // queue 759: spiral and an open path are open strokes too
      /* …and MEDIA (queue 386 clause 1). Ezra: "Outlines should still be a toggle option on videos and
         clips, not just shadow". Video and image were excluded because the media draw path ignores
         `layer.stroke` — but it does not have to read it: `effectiveFx` now turns the toggle into the
         same alpha-outline `stroke` effect a group's border already becomes, so the card can offer the
         identical control here and it renders. */
      const canBorder = layer.type === 'shape' || layer.type === 'text' || layer.type === 'group'
                        || layer.type === 'video' || layer.type === 'image';   // every kind the renderer borders (queue 780)
      if (canBorder) {
        if (!layer.stroke) layer.stroke = { enabled: false, width: layer.type === 'text' ? 6 : 8, color: layer.type === 'text' ? '#000000' : '#ffffff' };
        const stk = layer.stroke;
        if (stk.position == null) stk.position = (layer.type === 'text' || layer.type === 'group') ? 'outside' : 'center';
        bsKinds.push({ kind: 'outline', label: 'Outline', on: !!stk.enabled, set: v => { stk.enabled = v; FM.requestRender(); FM.inspector.refresh(); } });
        /* (queue 564's section headings went with #1243 F7: one feature is on screen at a time, and its page says which.) */
        if (bsPage === 'outline') {
          if (layer.type !== 'group' && !openKind) bsRows.appendChild(segRow('Position', [['inside', 'Inside'], ['center', 'Center'], ['outside', 'Outside']], () => stk.position, v => { stk.position = v; }));
          bsRows.appendChild(kfColorRow(stk, 'color', 'Color', stk.color || '#ffffff'));
          if (openKind) bsRows.appendChild(el('div', 'insp-hint', 'Hugs the line from behind, as thick again as the line. Set the line under Line width.'));   // queue 780
          else bsRows.appendChild(kfNumRow(stk, 'width', 'Size', 0, 100, 1, 6, ''));
        }
      }
      // ===== TRIM PATH + DASHES (shape only) — both act on the STROKE, so they sit with the border.
      // Trim windows the stroke to a [start,end] fraction of its length (animate End 0→100% = the classic
      // draw-on); dashes pattern it (animate Offset = marching ants). line/arc shapes have no Border toggle
      // but ALWAYS stroke, so hasStroke covers them and skips the "turn on Border" hint. Stored 0..1.
      if (layer.type === 'shape') {
        const hasStroke = openKind || (layer.stroke && layer.stroke.enabled);
        const tp0 = layer.trimPath;
        bsKinds.push({ kind: 'trim', label: 'Trim path', on: !!(tp0 && tp0.enabled), set: v => {
          if (v) { if (!layer.trimPath) layer.trimPath = { enabled: true, start: 0, end: 1, offset: 0 }; else layer.trimPath.enabled = true; }
          else if (layer.trimPath) layer.trimPath.enabled = false;
          FM.requestRender(); FM.inspector.refresh();
        } });
        if (bsPage === 'trim') {
          // never switched on: its rows are drawn from the defaults it would start with, greyed and inert, and nothing is stored
          const tp = layer.trimPath || { enabled: false, start: 0, end: 1, offset: 0 };
          bsRows.appendChild(kfScaledRow(tp, 'start', 'Start', 0, 100, 1, 0, '%', 100));
          bsRows.appendChild(kfScaledRow(tp, 'end', 'End', 0, 100, 1, 100, '%', 100));
          bsRows.appendChild(kfScaledRow(tp, 'offset', 'Offset', 0, 100, 1, 0, '%', 100));
          bsRows.appendChild(el('div', 'insp-hint', hasStroke ? 'Keyframe End 0→100% to draw the stroke on.' : 'Trim shows on the stroke. Turn on Outline too.'));
        }
        // Dashes live inside the stroke object (created lazily on first enable).
        if (!layer.stroke) layer.stroke = { enabled: false, width: 8, color: '#ffffff' };
        const dstroke = layer.stroke;
        bsKinds.push({ kind: 'dashes', label: 'Dashes', on: !!(dstroke.dash && dstroke.dash.enabled), set: v => {
          if (v) { if (!dstroke.dash) dstroke.dash = { enabled: true, length: 12, gap: 8, offset: 0 }; else dstroke.dash.enabled = true; }
          else if (dstroke.dash) dstroke.dash.enabled = false;
          FM.requestRender(); FM.inspector.refresh();
        } });
        if (bsPage === 'dashes') {
          const dh = dstroke.dash || { enabled: false, length: 12, gap: 8, offset: 0 };
          bsRows.appendChild(rangeRow('Length', () => dh.length, v => { dh.length = Math.max(0, v); }, 0, 100, 1));
          bsRows.appendChild(rangeRow('Gap', () => dh.gap, v => { dh.gap = Math.max(0, v); }, 0, 100, 1));
          bsRows.appendChild(kfNumRow(dh, 'offset', 'Offset', -200, 200, 1, 0, ''));
          if (!hasStroke) bsRows.appendChild(el('div', 'insp-hint', 'Dashes show on the stroke. Turn on Outline too.'));
        }
      }
      // ===== SHADOW (parity, keyframeable) =====
      /* dx/dy DEFAULT TO 0 (queue 386 clause 2). Ezra: "there needs to be a normal shadow not just the
         long drop one". Nothing was missing from the renderer — a shadow hugging the layer has always
         been one offset away — the problem was that every shadow anyone switched on STARTED at 8/8, so
         the only shadow the app ever showed you was the offset one. A new shadow is now the plain kind
         and the offset one is a tap away in the Style row below.
         Only NEW shadows: a layer that already carries a shadow object keeps the offsets saved in it,
         so nothing in an existing project moves. */
      if (!layer.shadow) layer.shadow = { enabled: false, blur: 16, dx: 0, dy: 0, color: '#000000', alpha: 100 };
      const sh = layer.shadow;
      if (sh.alpha == null) sh.alpha = 100;
      /* "Shadow", not "Drop shadow" — the toggle now turns on either kind, and the old label was half of
         why he thought the offset one was all there was. */
      bsKinds.push({ kind: 'shadow', label: 'Shadow', on: !!sh.enabled, set: v => { sh.enabled = v; FM.requestRender(); FM.inspector.refresh(); } });
      if (bsPage === 'shadow') {
        const body = bsRows;   // this page's rows, not the card's (#1243 F7)
        /* THE CHOICE, MADE VISIBLE. Position X/Y are still right there below and still keyframeable —
           this row does not replace them, it just means you do not have to know that a shadow becomes
           the normal kind by zeroing two sliders that are already at 8.
           Hidden while either offset is ANIMATED: writing a plain number over a keyframed property
           would silently throw the keyframes away, and someone animating the shadow's position has
           already answered the question this row asks. */
        const animated = p => p != null && typeof p === 'object';
        /* #1385 SS1: the offsets he last had that were not 0, for this session only (memory, never saved): Soft zeroes them and Drop
           gives them back, where it gave 8 / 8 back whatever he had typed. 8 / 8 only when there were none. */
        const keepOffsets = () => { if (!animated(sh.dx) && !animated(sh.dy) && (sh.dx || sh.dy)) shadowOffsets[layer.id] = { dx: sh.dx || 0, dy: sh.dy || 0 }; };
        let styleRow = null;
        if (!animated(sh.dx) && !animated(sh.dy)) {
          styleRow = segRow('Style', [['soft', 'Soft'], ['drop', 'Drop']],
            () => ((sh.dx || 0) === 0 && (sh.dy || 0) === 0) ? 'soft' : 'drop',
            v => {
              if (v === 'soft') { keepOffsets(); sh.dx = 0; sh.dy = 0; }
              else if (!(sh.dx || sh.dy)) { const o = shadowOffsets[layer.id]; sh.dx = o ? o.dx : 8; sh.dy = o ? o.dy : 8; }   // keep offsets the user chose himself
            });
          body.appendChild(styleRow);
        }
        /* #1385 SS1: a typed, dragged or ruled X or Y lights the chip it makes (Soft at 0 / 0, else Drop); it stayed on Soft */
        const offsetWrote = () => { keepOffsets(); if (styleRow && styleRow._repaint) styleRow._repaint(); };
        body.appendChild(kfColorRow(sh, 'color', 'Color', sh.color || '#000000'));
        body.appendChild(kfNumRow(sh, 'blur', 'Size', 0, 100, 1, 16, ''));
        body.appendChild(kfNumRow(sh, 'alpha', 'Alpha', 0, 100, 1, 100, '%'));
        body.appendChild(kfNumRow(sh, 'dx', 'Position X', -200, 200, 1, 0, '', offsetWrote));   // queue 759: a shadow is made with dx/dy 0 — the row's fallback said 8
        body.appendChild(kfNumRow(sh, 'dy', 'Position Y', -200, 200, 1, 0, '', offsetWrote));
      }
      // ===== REPEATER (shape only) — draws the shape (fill+stroke, incl. trim/dash) `copies` times, each
      // copy a cumulative step further (offset/rotate/scale) with an optional per-copy opacity falloff.
      // Its own block since it multiplies the WHOLE shape, not just the outline.
      if (layer.type === 'shape') {
        const rp0 = layer.repeater;
        bsKinds.push({ kind: 'repeater', label: 'Repeater', on: !!(rp0 && rp0.enabled), wide: true, set: v => {
          if (v) { if (!layer.repeater) layer.repeater = { enabled: true, copies: 3, offsetX: 40, offsetY: 0, rotation: 0, scale: 1, opacity: 1, anchorX: 0.5, anchorY: 0.5 }; else layer.repeater.enabled = true; }
          else if (layer.repeater) layer.repeater.enabled = false;
          FM.requestRender(); FM.inspector.refresh();
        } });   // wide: Repeater spans both columns so the grid does not end on a lonely half-tile
        if (bsPage === 'repeater') {
          const rp = layer.repeater || { enabled: false, copies: 3, offsetX: 40, offsetY: 0, rotation: 0, scale: 1, opacity: 1, anchorX: 0.5, anchorY: 0.5 };
          bsRows.appendChild(kfNumRow(rp, 'copies', 'Copies', 1, 50, 1, 3, ''));
          bsRows.appendChild(kfNumRow(rp, 'offsetX', 'Offset X', -500, 500, 1, 40, ''));
          bsRows.appendChild(kfNumRow(rp, 'offsetY', 'Offset Y', -500, 500, 1, 0, ''));
          bsRows.appendChild(kfNumRow(rp, 'rotation', 'Rotation', -360, 360, 1, 0, '°'));
          bsRows.appendChild(kfNumRow(rp, 'scale', 'Scale', 0.1, 2, 0.01, 1, ''));
          bsRows.appendChild(kfScaledRow(rp, 'opacity', 'Opacity falloff', 0, 100, 1, 100, '%', 100));
        }
      }
      /* #1243 F7: THE PAGE. A page this layer does not offer (a video has no Trim path) is the tiles. */
      const bsCur = bsKinds.filter(k => k.kind === bsPage)[0] || null;
      if (!bsCur) {
        FM._bsPage = null;
        bsKinds.forEach(k => bsGrid.appendChild(bsTile(k.kind, k.label, k.on, () => { FM._bsPage = k.kind; FM.inspector.refresh(); }, k.wide)));
        body.appendChild(bsGrid);
      } else {
        const head = el('div', 'bs-head');
        const back = el('button', 'bs-back', '‹');
        back.type = 'button'; back.title = 'Back to Outline & Shadows'; back.setAttribute('aria-label', 'Back to Outline & Shadows');
        back.addEventListener('click', () => { FM._bsPage = null; FM.inspector.refresh(); });
        const name = el('div', 'bs-title', bsCur.label);
        const sw = el('button', 'bs-onoff' + (bsCur.on ? ' on' : ''));
        sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', bsCur.on ? 'true' : 'false');
        sw.setAttribute('aria-label', bsCur.label + (bsCur.on ? ' is on' : ' is off'));
        sw.appendChild(el('span', 'bs-knob'));
        sw.addEventListener('click', () => { bsCur.set(!bsCur.on); commitH(); });
        head.append(back, name, sw);
        body.appendChild(head);
        // off: the controls show, greyed, and take no touch until the switch turns the feature on
        if (!bsCur.on) { bsRows.classList.add('bs-rows-off'); bsRows.setAttribute('inert', ''); bsRows.setAttribute('aria-disabled', 'true'); }
        body.appendChild(bsRows);
        const bar = el('div', 'bs-switch');
        bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Outline & Shadows');
        bsKinds.forEach(k => {
          const b = el('button', 'bs-sw' + (k === bsCur ? ' cur' : '') + (k.on ? ' lit' : ''));
          b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === bsCur ? 'true' : 'false');
          b.setAttribute('aria-label', k.label + (k.on ? ', on' : ', off'));
          const art = el('span', 'bs-art'); art.innerHTML = BS_ART[k.kind] || '';   // the app's own constant drawings, nothing user-supplied
          b.append(art, el('span', 'bs-sw-name', k.label));
          b.addEventListener('click', () => { if (k === bsCur) return; FM._bsPage = k.kind; FM.inspector.refresh(); });
          bar.appendChild(b);
        });
        body.appendChild(bar);
      }
    } else if (key === 'element') {
      // (Visible → timeline eye; Parent → Move & Transform. The old Visible/Parent rows were removed
      // here so this "Edit Shape / Edit Text" panel stays focused and fits without scrolling.)
      if (false) (function () {
        const candidates = FM.scene.layers.filter(l => l.id !== layer.id && !FM.isAncestor(FM.scene, layer.id, l.id));
        const row = el('div', 'prop-row'); row.appendChild(el('label', null, 'Parent'));
        const sel = document.createElement('select');
        const none = document.createElement('option'); none.value = ''; none.textContent = 'None'; if (!layer.parent) none.selected = true; sel.appendChild(none);
        candidates.forEach(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; if (layer.parent === c.id) o.selected = true; sel.appendChild(o); });
        sel.addEventListener('change', () => { layer.parent = sel.value || null; FM.requestRender(); FM.inspector.refresh(); if (FM.canvasEdit) FM.canvasEdit.update(); commitH(); });
        row.appendChild(sel); body.appendChild(row);
        if (layer.parent) {
          // Parenting rotation mode: how the child responds to the parent's rotation.
          if (!layer.parentMode) layer.parentMode = 'normal';
          const mr = el('div', 'prop-row'); mr.appendChild(el('label', null, 'Link rotation'));
          const msel = document.createElement('select');
          [['normal', 'Normal'], ['locked', 'Locked (upright)'], ['weighted', 'Weighted']].forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === layer.parentMode) o.selected = true; msel.appendChild(o); });
          msel.addEventListener('change', () => { layer.parentMode = msel.value; FM.requestRender(); FM.inspector.refresh(); commitH(); });
          mr.appendChild(msel); body.appendChild(mr);
          if (layer.parentMode === 'weighted') {
            if (layer.parentWeight == null) layer.parentWeight = 0.5;
            body.appendChild(rangeRow('Weight', () => layer.parentWeight, v => { layer.parentWeight = Math.max(0, Math.min(1, v)); }, 0, 1, 0.05));
          }
        }
      })();
      if (layer.type === 'text') {
        // "Edit Text" IS the focused editor (text-edit.js) — refresh()'s interception launches it over
        // the category grid, so this element body normally never renders. It stays as a graceful
        // fallback (and the exact same controls are the editor's "Aa" sheet). Outline moved to Border &
        // Shadow; text fill lives in Color & Fill.
        buildTextExtras(layer, body);
      }
      if (layer.type === 'shape' && FM.isPointShape && FM.isPointShape(layer)) {
        // ===== Edit Points — point shapes replace Edit Shape with this =====
        // Auto-enter point editing: overlay on the canvas + this panel edits the selected point.
        if (FM.pointEdit && (!FM.pointEdit.isActive() || FM.pointEdit.layerId() !== layer.id)) FM.pointEdit.start(layer.id, { embedded: true });
        editPointsTools(layer, body);
        /* DRAW-ON (queue 322, clause 2). Ezra: *"it has an option to change the start and end point, so
           you could do a cool effect with key frames to make it look like it's being drawn live"*.
           Keyframe Draw to from 0 to 100 and the line draws itself on.
           Open paths only. Trimming a CLOSED path turns a filled shape into a filled crescent, which is
           not what "start and end point" describes and is not what anyone reaching for this wants.
           kfNumRow rather than rangeRow, because keyframing is the entire feature — a static trim is a
           way to hide half your drawing. */
        if (layer.shape === 'path' && !layer.closed) {
          /* DRAW MORE (queue 322, clause 3). Ezra: *"there should be a button to re edit the drawing so
             you can draw more or erase"*. It re-opens the sketching tool ON this drawing rather than
             starting an empty one — new strokes join it, and the eraser can reach what is already
             there, which is the "or erase" half. */
          const more = el('button', 'btn', '✎  Draw more');
          more.style.cssText = 'width:100%;margin:2px 0 8px;';
          more.addEventListener('click', () => { if (FM.startDraw) FM.startDraw('freehand', { layerId: layer.id }); });
          body.appendChild(more);
          body.appendChild(el('div', 'insp-sub-label', 'Draw-on'));
          body.appendChild(kfNumRow(layer, 'trimStart', 'Draw from', 0, 100, 1, 0, '%'));
          body.appendChild(kfNumRow(layer, 'trimEnd', 'Draw to', 0, 100, 1, 100, '%'));
        }
      } else if (layer.type === 'shape' && shapeIA2rOn()) {
        shapeIA2r(layer, body);   // #1255 IA2r, under the new look (above)
      } else if (layer.type === 'shape') {
        // ===== Edit Shape — parametric kinds (rect/ellipse/polygon/…): sliders, no point sets =====
        const P = FM.scene.project;
        const kr = el('div', 'prop-row'); kr.appendChild(el('label', null, 'Shape'));
        const ksel = document.createElement('select');
        const baseKinds = [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['line', 'Line'], ['arc', 'Arc'], ['polygon', 'Polygon'], ['star', 'Star'], ['pie', 'Pie'], ['semicircle', 'Semicircle'], ['ring', 'Ring']]
          .concat(Object.keys(FM.SHAPE_POLYS || {}).map(k => [k, FM.addMenu && FM.addMenu.shapeLabel ? FM.addMenu.shapeLabel(k) : k.charAt(0).toUpperCase() + k.slice(1)]));   // the Add menu's names — "Car (front)", not "Carfront" (973 review)
        baseKinds.forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; if (p[0] === layer.shape) o.selected = true; ksel.appendChild(o); });
        ksel.addEventListener('change', () => { layer.shape = ksel.value; FM.requestRender(); FM.inspector.refresh(); commitH(); });
        kr.appendChild(ksel); body.appendChild(kr);
        const openStroke = isOpenStroke(layer);   // stroked, never filled — queue 759: this list omitted spiral and open paths, so Spiral got mislabelled Stroke controls
        // Fill/colour now lives in its own "Color & Fill" panel — Edit Shape is geometry + stroke.
        body.appendChild(rangeRow('Width', () => layer.shapeW, v => { layer.shapeW = Math.max(2, v); if (FM.canvasEdit) FM.canvasEdit.update(); }, 4, Math.max(200, P.width), 1));
        body.appendChild(rangeRow('Height', () => layer.shapeH, v => { layer.shapeH = Math.max(2, v); if (FM.canvasEdit) FM.canvasEdit.update(); }, 4, Math.max(200, P.height), 1));
        if (layer.shape === 'rect') body.appendChild(rangeRow('Corner radius', () => layer.cornerRadius || 0, v => { layer.cornerRadius = Math.max(0, v); }, 0, Math.round(Math.min(layer.shapeW, layer.shapeH) / 2), 1));
        if (layer.shape === 'polygon' || layer.shape === 'star') body.appendChild(rangeRow(layer.shape === 'star' ? 'Points' : 'Sides', () => layer.sides || 5, v => { layer.sides = Math.max(3, Math.round(v)); }, 3, 12, 1));
        if (!layer.stroke) layer.stroke = { enabled: false, width: 8, color: '#ffffff' };
        const stk = layer.stroke;
        if (openStroke) {
        /* Read and write stroke.width through evalProp/setProp, NOT raw. Border & Shadow makes this
         * very field keyframable (kfNumRow(stk, 'width', …)), so it can legitimately hold a {kf:[…]}
         * container — and a raw binding did two destructive things with one. Reading it handed an
         * object to an <input type=range>, which silently substitutes the mid-range, so the row
         * showed a thumb at 30 and the literal text "[object Object]" whatever the layer's real
         * width was. Writing it REPLACED the container with a plain number: every border-size
         * keyframe destroyed, silently, on one nudge — verified, {kf:[{t:0,v:30},{t:1,v:2}]} became
         * 42. setProp assigns plainly when the property is static and upserts a keyframe when it is
         * animated, so the ordinary case is unchanged and the animated one stops being wiped. */
          body.appendChild(rangeRow('Line width', () => FM.evalProp(stk.width, FM.time),
            v => { FM.setProp(stk, 'width', Math.max(1, v), FM.time); }, 1, 60, 1));
        } else {
          body.appendChild(checkRow('Stroke', stk.enabled, v => { stk.enabled = v; FM.requestRender(); FM.inspector.refresh(); }));
          if (stk.enabled) {
            body.appendChild(rangeRow('Stroke width', () => FM.evalProp(stk.width, FM.time),
              v => { FM.setProp(stk, 'width', v, FM.time); }, 0, 60, 1));
            const sr = el('div', 'prop-row'); sr.appendChild(el('label', null, 'Stroke color'));
            /* Same defect on the colour channel, and the same fix. Raw, the {kf:[…]} object went
             * into normHex(), stringified to "[object object]", failed the hex regex and came back
             * #000000 — so the swatch misreported the layer before you touched it — and the first
             * pick assigned a bare string over the whole container, losing every colour keyframe. */
            sr.appendChild(colorField(() => FM.evalProp(stk.color, FM.time) || '#ffffff',
              v => { FM.setProp(stk, 'color', v, FM.time); }));
            body.appendChild(sr);
          }
        }
      }
      if (layer.type === 'video' || layer.type === 'image') {
        // Media has no path/points to edit — [the reference app]'s "Edit Shape" for a photo/video is the SIZE editor.
        mediaSizePanel(layer, body);
      }
      // (Motion blur, Wiggle, Mask and the Start/Duration rows were removed from Edit Shape to match
      // [the reference app] — none of those live in [the reference app]'s Edit Shape. Any layer that still carries those
      // fields from an older save keeps rendering them; there's just no longer UI to add them here.
      // Timing is set on the timeline; masking lives in Blending (mask modes) and masking groups.)
    }
  }

  // ===== WHICH property am I editing? — panel scope + an optional tapped row ======================
  //
  // v5.42 made keyframe diamonds inert outlines unless their property's editor is open, so "focus"
  // was implied by which PANEL you had open. Ezra: "to tell what slider you have selected —
  // hence forth what key frames ur gonna be editing, it shows by making the item ur changing have a
  // different colour on the name of it, you can also tap on the name to select the row." In his
  // screenshot the Offset effect's X was green and its Y was not, so the unit is ONE PROPERTY, not
  // one control and not one row.
  //
  // ONE source of truth, deliberately: this is NOT a second focus system running beside the panel.
  // The open panel defines the SCOPE — every property that panel owns — and a tapped name NARROWS
  // that scope to a single member of it. A selection that is not in the current scope is stale by
  // definition and is ignored (kfScopeHit returns nothing), so a tapped row and an open panel can
  // never both claim the timeline with different answers. Nothing selected = the whole scope, which
  // is exactly the v5.42 behaviour, so opening a panel changes nothing until you tap a name.
  //
  // Keys are strings, not object identities, because the inspector throws its DOM away on every
  // refresh and effect params live on objects that get replaced by undo/redo and preset paste.
  //   'tf:x'      a transform channel        'fx:distance'  a param of the OPEN effect
  //   'volume' / 'speed'                     (the accordion guarantees exactly one open effect)
  let kfSel = null;   // { layerId, key } — survives a refresh, not a layer change

  // Every property the CURRENT panel owns, animated or not, in one place. kfFocusProps filters this
  // down to the animated ones; the row builders ask it whether a name is worth making tappable.
  function kfScope(layer) {
    const out = [];
    if (!layer) return out;
    // An OPEN EFFECT editor wins: you are looking at that effect's controls, so those are its
    // keyframes. Only while the EFFECTS panel is actually open — an effect left expanded from an
    // earlier visit would otherwise keep stealing focus while you work in Move & Transform.
    if (view === 'effects') {
      /* ⚠️ queue 819: AN EFFECT INSIDE A FILTER IS AN OPEN EFFECT TOO. This looked one level deep, so with
         a filter's child open it found the CONTAINER (whose only param is `strength`) and handed that
         back. Every diamond for the child's parameters then failed `inFocus`, rendered idle, and its
         pointerdown bailed on `!entry.live` — the keyframes were drawn and could never be dragged, while
         the tooltip told him to open an editor that was already open. The diamonds themselves have always
         walked children (FM.animatedProps → FM.eachFx); this is the same walk, so the two agree.
         A child wins over its container: opening a child necessarily leaves the container expanded. */
      /* queue 690: THE AUDIO TAB HAS ITS OWN STACK. Its editors live on layer.audioFx, which the walk below never
         reaches, so with an audio effect open its keyframes stayed inert outlines — drawn on the clip and impossible
         to drag, ease or delete from the timeline. Same accordion (exactly one open), same rule: that one's params.
         'afx:' keys, not 'fx:', so the audio rows' names do not change how they look — nothing in them was made
         tappable, and this fix is about the diamonds. */
      if (fxTabFor(layer) === 'audio') {
        const openAfx = (layer.audioFx || []).find(e => e && e._expanded) || null;
        if (openAfx && openAfx.params) Object.keys(openAfx.params).forEach(k => out.push({ key: 'afx:' + k, prop: openAfx.params[k] }));
        return out;
      }
      /* ⚠️ queue 690 (sixth hunt): …BUT ONLY WHILE ITS FILTER IS OPEN. The accordion closes rows at the depth he tapped,
         so opening Gaussian Blur shuts his filter and leaves the Tint inside it `_expanded` — and this walk visits a
         filter's children whether the filter is open or not. The hidden Tint won, the Blur he was looking at had hollow
         keyframes that took no touch, and a hold-and-drag on one went straight through to the clip and slid the whole
         clip (measured: 0.00 s to 0.48 s). A child he cannot see is not the open effect. Kept rather than cleared, so
         reopening the filter still shows the Tint the way he left it. */
      let openTop = null, openChild = null;
      if (FM.eachFx) FM.eachFx(layer, (fx, path, parent) => {
        if (!fx || !fx._expanded) return;
        if (parent) { if (!openChild && parent._expanded) openChild = fx; } else if (!openTop) openTop = fx;
      });
      const openFx = openChild || openTop || (layer.effects || []).find(e => e && e._expanded) || null;
      if (openFx && openFx.params) Object.keys(openFx.params).forEach(k => out.push({ key: 'fx:' + k, prop: openFx.params[k] }));
      return out;
    }
    // Move & Transform: the channels the current mode owns (Move = x/y/z, Scale = scale/scaleX/scaleY…).
    if (view === 'transform') {
      const mode = ALL_MT_MODES.indexOf(FM._mtMode) >= 0 ? FM._mtMode : 'move';
      (MT_PROPS[mode] || []).forEach(k => out.push({ key: 'tf:' + k, prop: layer.transform[k] }));
      return out;
    }
    if (view === 'blend') out.push({ key: 'tf:opacity', prop: layer.transform.opacity });
    else if (view === 'volume') out.push({ key: 'volume', prop: layer.volume });
    else if (view === 'speed') out.push({ key: 'speed', prop: layer.speed });
    /* ⚠️ queue 690: COLOURING, OUTLINE & SHADOWS AND ELEMENT PROPERTIES OWN KEYFRAMES TOO. They fell through to
       the line below, so with Colouring open the colour keyframes he set with its ◇ (#928 — his words, the feature
       that makes a layer change color depending on how you keyframe the colors) stayed inert outlines while
       their own editor was open. An inert diamond takes no touch, so on the phone his hold landed on the CLIP:
       no Ease / Delete menu, and a hold-and-drag slid the whole clip (measured: to 0.64 s, every keyframe with
       it) instead of retiming the one keyframe. The mouse drag bailed on the same check, and the diamond's own
       title told him to open an editor that was already open — the exact dead end queue 819 fixed for an effect
       inside a filter. Each list below is what that panel's rows write, read off the panel itself; a property
       two panels both edit (a line's width: Outline and Edit Shape's Line width) is simply live in both. */
    else if (view === 'color') {
      const ck = layer.type === 'text' ? 'color' : 'fill';   // fillColorKey — the ◇ beside the colour writes this
      out.push({ key: 'color:' + ck, prop: layer[ck] });
      if (layer.fillGradient) ['ox', 'oy'].forEach(k => out.push({ key: 'color:grad.' + k, prop: layer.fillGradient[k] }));   // the gradient's Position ◆
      ['fillImgX', 'fillImgY'].forEach(k => out.push({ key: 'color:' + k, prop: layer[k] }));   // the media fill's Position ◆
    } else if (view === 'border') {
      const stk = layer.stroke;
      if (stk) {
        out.push({ key: 'bd:stroke.color', prop: stk.color }, { key: 'bd:stroke.width', prop: stk.width });
        if (stk.dash) out.push({ key: 'bd:dash.offset', prop: stk.dash.offset });
      }
      if (layer.trimPath) ['start', 'end', 'offset'].forEach(k => out.push({ key: 'bd:trim.' + k, prop: layer.trimPath[k] }));
      if (layer.shadow) ['color', 'blur', 'alpha', 'dx', 'dy'].forEach(k => out.push({ key: 'bd:shadow.' + k, prop: layer.shadow[k] }));
      if (layer.repeater) ['copies', 'offsetX', 'offsetY', 'rotation', 'scale', 'opacity'].forEach(k => out.push({ key: 'bd:rep.' + k, prop: layer.repeater[k] }));
    } else if (view === 'element') {
      if (layer.crop) ['x', 'y', 'w', 'h'].forEach(k => out.push({ key: 'el:crop.' + k, prop: layer.crop[k] }));   // media: the crop ◆
      if (layer.type === 'shape') {
        out.push({ key: 'el:subs', prop: layer.subs });   // Edit Points' ◆ (queue 254)
        // Draw from / Draw to — an open path's only (on a video trimStart is the source trim in seconds, see animatedProps)
        if (layer.shape === 'path' && !layer.closed) ['trimStart', 'trimEnd'].forEach(k => out.push({ key: 'el:' + k, prop: layer[k] }));
        // Edit Shape's Line width / Stroke width / Stroke color rows write these through setProp
        if (layer.stroke) out.push({ key: 'el:stroke.width', prop: layer.stroke.width }, { key: 'el:stroke.color', prop: layer.stroke.color });
      }
    }
    return out;   // home / anything else — nothing is in focus, so nothing is dimmed
  }
  function kfScopeHit(layer) {
    if (!kfSel || !layer || kfSel.layerId !== layer.id) return null;
    return kfScope(layer).filter(e => e.key === kfSel.key);   // [] when the selection went out of scope
  }
  function kfInScope(layer, key) { return kfScope(layer).some(e => e.key === key); }
  function kfIsSel(layer, key) { return !!(kfSel && layer && kfSel.layerId === layer.id && kfSel.key === key && kfInScope(layer, key)); }
  // mode 'on' forces selection (used when the tap also switched the pad's axis — that tap is clearly
  // "I want this one", not "toggle me off"); anything else toggles.
  function kfSetSel(layer, key, mode) {
    if (!layer) return;
    kfSel = (mode !== 'on' && kfIsSel(layer, key)) ? null : { layerId: layer.id, key: key };
    if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();   // the diamonds follow immediately
    FM.inspector.refresh();
  }
  function kfClearSel() { kfSel = null; }
  // Navigating between panels/modes changes WHICH keyframes are armed, so the timeline has to be
  // rebuilt — it reads kfFocusProps once, at build time. v5.42 wired that to editing actions but not
  // to navigation, so opening Move & Transform from the category grid left every diamond an inert
  // outline until some unrelated edit happened to rebuild the track. Measured, not assumed: the
  // probe's E1 caught it (0 live diamonds after tapping the card, 4 expected).
  function kfNavSync() { kfClearSel(); if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild(); }

  // A parameter NAME that doubles as the row selector. Only rows whose property is actually in the
  // current scope get the affordance — a name that cannot change the timeline must not look like it can.
  function paramName(cls, text, layer, key) {
    const n = el('span', cls, text);
    if (!layer || !key || !kfInScope(layer, key)) return n;
    const on = kfIsSel(layer, key);
    n.classList.add('kf-selectable');
    if (on) n.classList.add('kf-sel');
    n.setAttribute('role', 'button');
    n.setAttribute('aria-pressed', String(on));
    n.tabIndex = 0;
    n.title = on ? 'Editing ' + text + '. Tap to deselect (its keyframes are the live ones)'
                 : 'Select ' + text + '. Its keyframes become the ones you edit';
    n.addEventListener('click', e => { e.stopPropagation(); kfSetSel(layer, key, 'toggle'); });
    // stopPropagation, not just preventDefault: the app's Space shortcut lives on WINDOW and does not
    // count a role=button span as "in an editor", so a bare preventDefault would select the row AND
    // start playback on the same key.
    n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); kfSetSel(layer, key, 'toggle'); } });
    return n;
  }

  // WHICH keyframes are you actually working on right now? The timeline PULLS this at build time
  // (rather than the inspector pushing, which would need a rebuild every panel change and could loop).
  // Returns the prop objects — the same `{kf:[…]}` containers FM.animatedProps hands back, so the
  // timeline matches them by identity — or null meaning "nothing is armed".
  //
  // Ezra: every slider should own its keyframes, the ones for what you're editing should be full
  // opacity and draggable, and the rest should still show at ~30% so you can see them without
  // grabbing them by accident.
  FM.kfFocusProps = function (layer) {
    if (!layer) return null;
    const scope = kfScope(layer);
    if (!scope.length) return null;
    const hit = kfScopeHit(layer);
    const use = (hit && hit.length) ? hit : scope;
    const out = use.map(e => e.prop).filter(p => FM.isAnimated(p));
    // An explicit selection is honoured even when it yields nothing: tapping a name that has no
    // keyframes yet means "these are the ones I'm about to make", and arming the rest would be a lie.
    if (hit && hit.length) return out;
    // A panel with NOTHING animated focuses nothing. Returning [] here matched no property and so
    // dimmed and froze every keyframe on the layer the moment you added any effect — a fresh effect
    // has no animated params, and v3.97 opens its editor automatically on add.
    return out.length ? out : null;
  };

  /* ---- Which section owns the canvas overlay (queue 205) --------------------------------------
   * Ezra: "Make it so when you open move and transform it gets rid of the outline on the shape or
   * layer, and instead just shows the anchor point as a circle depending on where it is." And then:
   * "Same with when opening edit points."
   *
   * ONE rule rather than two special cases, which is what his second sentence asks for in effect:
   * some sections draw their own thing on the canvas, and when they do, the selection box is clutter
   * sitting on top of it. Move & Transform wants the anchor visible (it is what everything rotates
   * and scales around, and it was previously invisible unless you were in the anchor sub-mode); Edit
   * Points already draws its own handles. Two special cases would drift apart the first time a third
   * section joined them.
   * Returns the section key, so the caller can also decide what to draw INSTEAD — not just a bool. */
  /* Exposed for the suite (queue 367): the coloured Presets glyph, so "keep the same colours" can be
     checked against the REAL gradient rather than against a copy of it living in a test. Attached after
     FM.inspector exists — an earlier version ran at module-eval time, when it does not, and the guard
     silently skipped, which would have made the colour assertion a no-op. */
  FM._presetIcoSrc = function () { return ICO_PRESETS; };

  FM.inspector = {
    syncKeyframeNames() { if (!root || FM.playing) return; root.querySelectorAll('.kf-btn,.fx-kf,.mt-kf,.mt-vbox-kf,.fill-kf').forEach(b => { if (b._fmKeyframeName) b._fmKeyframeName(); }); },
    currentView() { return view; },   // read by the scrub probe (queue 768): which panel was open while he scrubbed
    page() { return pageDrawn; },   // #1381 (3): the page the last refresh drew (pageSig), read by the phone's sheet
    /* suite seams for #1255 S70: the PC full-height panel's state (B), its slide run to its end, and the toggle-list pass */
    _full: { on: function () { return _fullOn; }, held: function () { return _fullPress && _fullWant != null; }, holds: function (layer) { return fullHolds(layer); }, settle: function () { _fullAnims.slice().forEach(a => { try { a.finish(); } catch (e) {} }); fullGhostLiveDrop(); fullGhostDrop(); }, ghost: function () { return _fullGhostLive || _fullGhost; } },
    _frameToggles: function (box) { frameToggles(box); },
    _styleBlockedReason: styleBlockedReason,   // suite seam (queue 737)
    _mergedStack: mergedStack,   // seam: the 560 tests drive the merged effects+masks list without a pointer drag
    /* Open the Effects card on a particular side (queue 317). The full-screen browsers own two of the
       three sides and have nowhere to put the third — Filters is a list of ready-made looks, not a grid
       of effect tiles — so they hand it back here rather than each growing their own copy of it.
       IT LIVES INSIDE THIS OBJECT rather than being assigned next to FM.fxModeToggle further up, which
       is where it was first written: that is ~2300 lines before `FM.inspector` exists, so it threw on
       load. A parse check does not catch that — only running it does. */
    openFxTab(key, o) {
      /* DELEGATES rather than setting fxTab itself, and the first version did not — it wrote
         `fxTab = 'filters'` and then called openCategory('effects'), which sets `fxTab = 'visual'` on
         its way past. The tab was correct for about a line. openCategory has carried the right mapping
         all along ('filters' and 'audiofx' both land on the Effects card with the matching side up), so
         this is a translation from the toggle's vocabulary to that one and nothing else. */
      /* #1243 F9 — "from add effect → filters… automatically have it expanded… switching… from the preview area… can still
         stay small". Only the Add effect browser's toggle passes { tall: true }; the phone's docked sheet then opens the Filters
         tab grown to the sheet line (js/mobile.js fltApply). Every other way in opens it small. */
      if (FM._fltOpen) FM._fltOpen(key === 'filters' && !!(o && o.tall));
      this.openCategory(key === 'audio' ? 'audiofx' : key === 'filters' ? 'filters' : 'effects');
    },
    /* #1243 F9: is the docked sheet showing Full's Filters tab right now? Read off the panel itself (its search row), so a
       panel that draws something else in this sheet never counts. */
    filtersOpen() { return view === 'effects' && !!root && !!root.querySelector('.flt-top'); },
    /* #1289 (S71f): the card shows the effects' own list, not a setting's curve, Filters, Audio or another section: with no effect open in it, M6r
       desk's three columns end (js/fx-browser.js desk3Wanted) */
    fxListOpen() { const l = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null; return view === 'effects' && !!l && fxTabFor(l) === 'visual' && !(root && root.querySelector('.es-inline')); },
    ownsCanvas() {
      if (view === 'transform') return 'transform';
      if (FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive()) return 'points';
      return null;
    },
    // The category list for a layer, exposed read-only for the suite. Which cards a layer offers is a
    // rule that has been got wrong by accident before — Camera Options leaked onto four layer kinds —
    // and it is invisible until someone opens the wrong layer and sees a card that does nothing.
    _catsFor(layer) { return catsFor(layer).slice(); },
    init() {
      root = document.getElementById('inspector');
      /* queue 963: re-plan the cards whenever #inspector's box changes — the band dragged, the panel raised over the canvas
         (--am-h), the window resized, or the title line growing when the clip keys come on. Observing #inspector rather than
         the panel is what catches that last one: the panel keeps its size, the scroller under the title does not. The
         signature guard stops a re-plan (which never changes #inspector's own box) from looping. */
      if (root && window.ResizeObserver) {
        let sig = '';
        new ResizeObserver(() => {
          const s = root.clientWidth + 'x' + root.clientHeight;
          if (s === sig) return;
          sig = s;
          fitCards();
        }).observe(root);
      }
      try { const rc = JSON.parse(localStorage.getItem('fm.recentColors') || '[]'); if (Array.isArray(rc)) FM.recentColors = rc; } catch (e) {}   // hydrate persisted recents
    },
    // Opening a panel starts with NOTHING selected, so it behaves exactly as it did before row
    // selection existed: the whole panel's keyframes are live until you tap a name to narrow it.
    // (Auto-selecting the first row would silently freeze the others the moment a panel opened.)
    // 'audiofx' is no longer a view of its own (queue 45) — it is the Effects card's audio TAB. The
    // key is still accepted because it is what the Volume panel's "Audio effects…" button and the
    // audio browser ask for, and because a project/session could have persisted it.
    openCategory(key) { if (key === 'filters' && fltBeside()) return; clearFilterPreview();   // queue 729: leaving the filters view drops an uncommitted selection AND its preview, the same way the effects browser's close() clears its own (queue 464)
      if (key === 'audiofx') { fxTab = 'audio'; key = 'effects'; } else if (key === 'filters') { fxTab = 'filters'; key = 'effects'; } else if (key === 'effects') { fxTab = 'visual'; } const layer = FM.selectedLayer(FM.scene); view = viewAllowed(layer, key) ? key : 'home'; kfNavSync(); FM._mtAxis = 'xy'; FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; this.refresh();
      /* The canvas overlay has to be told (queue 205). Opening a section that owns the canvas changes
         whether the selection box should be showing, and nothing else was going to ask — the overlay
         only updates on a render or a canvas gesture, so without this the outline stayed up until you
         happened to touch something. Found by a test, but it is a real defect, not a test artifact. */
      if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
    },
    // The quick row's middle buttons depend on which SIDE of the clip the playhead is sitting on, and
    // the panel deliberately does NOT rebuild while you scrub (it would rebuild 60-120 times a second).
    // So watch for the CROSSING and rebuild only then — twice per clip, not twice per frame. Gated on
    // the home view: refreshing while a slider or an easing curve is open would yank it out mid-drag.
    syncPlayhead() {
      noopFollowPlayhead();
      if (view !== 'home' || !root || quickSideSig == null) return;
      const sig = homeRowSig();
      if (sig == null || sig === quickSideSig) return;
      /* #768 H2 (the 22 Oct hunt and its refuter): ON A CROSSING, ONLY THE ROW THAT CHANGED IS REBUILT. This runs inside the
         scrub's pointermove (FM.scrubTime → updateReadout), and refresh() emptied the whole panel there: every category card
         and its SVG icon rebuilt, the cards' shimmer restarted from the top, and on the phone mobile.js's wrapper then docked
         the sheet, which measures the timeline's rows and so forced a full layout of the freshly built sheet, all inside one
         touch move. On the phone a selected clip is the one row under his thumb, so a scrub across it crosses both its edges
         and hitches twice: "jumpy". Nothing else on the panel depends on the playhead's side of the clip (the grid is the
         same either side; the clip keys re-sync on every step in updatePlayhead), so for ONE selected layer whose row is on
         screen the row alone is swapped, and quickRow stamps quickSideSig itself. A multi-selection's row lives inside
         .align-row and anything else (a different layer, no row) takes the full refresh exactly as before. */
      const layer = FM.selectedLayer(FM.scene), mine = layer ? layer.id + ':' : null;
      const row = mine && sig.indexOf(mine) === 0 && quickSideSig.indexOf(mine) === 0 ? root.querySelector(':scope > .quick-row') : null;
      if (row) { row.replaceWith(quickRow(layer)); return; }
      this.refresh();
    },
    // Number keys 1..N (a layer selected): open the Nth category card in the grid's order.
    openCategoryByIndex(i) {
      const layer = FM.selectedLayer(FM.scene); if (!layer) return false;
      const cat = catsFor(layer)[i - 1]; if (!cat) return false;
      if (cat.key === 'editgroup') { if (FM.enterGroup) FM.enterGroup(layer.id); return true; }
      if (cat.key === 'effects') fxTab = 'visual';
      view = cat.key; kfNavSync(); FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; this.refresh();
      if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();   // #1388 (12): the overlay follows the card a number key opened, as the card's own press does
      return true;
    },
    // Step BACK one level (Esc / click-off): easing sub-view → its category, category → the grid,
    // grid → deselect. Returns true if it did something. (Esc doesn't nuke the layer outright.)
    back() {
      const layer = FM.selectedLayer(FM.scene);
      if (!layer) return false;
      clearFilterPreview();   // queue 729: any way out of the filters view drops its preview
      /* ⚠️ `_opaEasing` BELONGS IN THIS GUARD, not just in the body below (queue 557). The body has
         always cleared all six; the CONDITION listed five. The opacity curve is the only one of them
         gated on its flag ALONE rather than on a `view`, so with just that editor open this test failed
         and fell through to the `view = 'home'` line — which changes the view, refreshes, and redraws
         the very editor it was asked to leave. Back did nothing, twice, and there was no way out. */
      if (FM._mtEasing || FM._volEasing || FM._spdEasing || FM._opaEasing || FM._fxEasing || FM._cropEasing) {
        FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; this.refresh(); return true;
      }
      if (view !== 'home') { view = 'home'; kfNavSync(); this.refresh(); return true; }
      FM.selectLayer(null); kfClearSel(); return true;   // at the grid → deselect (closes the editor)
    },
    refresh() {
      // the clip keys hide in the Effects view (queue 803): re-sync after this render settles
      setTimeout(() => { try { if (FM.timeline && FM.timeline.syncKeyRail) FM.timeline.syncKeyRail(); } catch (e) {} }, 0);
      // A selectedId that no longer resolves is the worst state this panel can be in: the app believes
      // something is selected (top bar, delete button, keyboard shortcuts, the mobile sheet) while the
      // inspector falls through to the Add menu — "a layer is selected but the edit options are gone".
      // A layer can vanish under the id from a dozen directions (delete, undo/redo, group/ungroup,
      // entering or leaving a group, a project load, an AI edit), so rather than patch each one, the
      // truth is re-established HERE, on the one path all of them already run through.
      if (FM.scene) {
        if (FM.scene.selectedId && !FM.layerById(FM.scene, FM.scene.selectedId)) FM.scene.selectedId = null;
        if (Array.isArray(FM.scene.selectedIds) && FM.scene.selectedIds.length) {
          const live = FM.scene.selectedIds.filter(id => !!FM.layerById(FM.scene, id));
          if (live.length !== FM.scene.selectedIds.length) FM.scene.selectedIds = live;
          // the primary is gone but others survive → promote one, don't strand the set with no primary
          if (!FM.scene.selectedId && live.length) FM.scene.selectedId = live[live.length - 1];
        }
      }
      const layer = FM.selectedLayer(FM.scene);
      if (fullDefer(layer)) return;   // #1255 S70 B, must-fix 6: a press on the stage leaves the panel as it is until its release
      /* THE RAISED ADD MENU HAS TO COME BACK DOWN WHEN IT STOPS BEING THE ADD MENU (queue 511).
         Selecting a layer swaps this panel's contents, and a panel raised over the canvas would
         otherwise stay raised while showing something else entirely — with its drag handle hidden, so
         there is no way to lower it. See the note on FM.syncAddMenuFloat. Called here because this is
         the one path every selection change already goes through. */
      if (FM.syncAddMenuFloat) FM.syncAddMenuFloat();
      // The LABEL span, not the whole row — the row also holds the project-name field (v6.13), and
      // writing textContent on the row would delete it on the next refresh.
      const title = document.querySelector('#inspector-panel .panel-title-label');
      // A sub-view can be much taller than the grid, and the sheet keeps its scroll across a rebuild —
      // land back at the top whenever the LAYER or the VIEW changes, or you return to a short panel
      // already scrolled past its own content and it reads as empty. Same-view refreshes (a slider
      // dragging, the playhead crossing a clip edge) deliberately leave the scroll alone.
      const navSig = (layer ? layer.id : '-') + '/' + view;
      const navChanged = navSig !== lastNavSig; lastNavSig = navSig;
      pageDrawn = '';   // until a layer's page is drawn again, at the foot of this
      const band = !!(FM.simpleTools && FM.simpleTools.bandIdle && FM.simpleTools.bandIdle(layer));
      /* …AND A TRIP TO SIMPLE IS NOT A NAVIGATION (queue 980). The switch into Simple draws the band's one line in place of the
         editor Full had open, which drops the scroll to the top, and the way back is the same clip and view, so nothing above
         puts it back. The band keeps Full's scroll as it takes over (only from Full's own panel, so a second band redraw cannot
         overwrite it with its own 0), forgets it when the selection moves (below), and the next panel drawn in Full gives it
         back if it is still that clip and view. bandIdle is false whenever Simple is not on screen, so Full alone is today's. */
      let kept = null;
      if (!band) { kept = bandKept; bandKept = null; }
      else if (layer && !navChanged && layer.id === lastLayerId && !root.querySelector(':scope > .sm-band-hint')) {
        const pe = document.getElementById('inspector-panel');
        bandKept = { sig: navSig, top: root.scrollTop, sheet: pe ? pe.scrollTop : 0 };
      }
      /* #1255 S70 B, must-fix 7: the card's likeness, taken before its page is cleared, for the deselect's slide out */
      if (!layer && _fullOn && !_fullPress && fullWanted()) fullGhostTake(document.getElementById('inspector-panel'));
      root.innerHTML = '';
      // The easing editor is the one sub-view that has to FIT rather than scroll — its graph shrinks
      // into whatever height is left (see #inspector-panel.insp-ease in styles.css). Cleared on every
      // rebuild and re-applied at the bottom of this function from what actually got built, so no
      // branch can leave the panel stuck as a flex column after you navigate away from it.
      const panelEl = document.getElementById('inspector-panel');
      if (panelEl) panelEl.classList.remove('insp-ease');
      fullAsk(!!layer);   // #1255 S70 B: the PC full-height panel, only for nothing <-> something (nothing with the look off)
      if (navChanged && root.scrollTop) root.scrollTop = 0;
      /* SIMPLE MODE P2.2 (DESIGN.md §8.3, D10, his D20 A): in Simple the band shows a panel only when a tray tool asked for
         one ("More"); otherwise it stays clear above the tray and the tools. bandIdle is false whenever Simple is not on
         screen, so Full's Add menu and layer editor are exactly today's. */
      if (band) {
        /* #768 N1: THE BAND HAS NO CLIP-ACTION ROW, SO NOTHING MAY WATCH FOR ITS CROSSING. quickSideSig is what the row Full
           last built was drawn for, and syncPlayhead (every scrub step and every playback frame, through updateReadout) rebuilds
           when the playhead's side of the clip stops matching it. Left standing here after a switch from Full, the first step
           on the other side of the clip found no row to swap and called refresh(), which drew the band again without restamping
           it, so every later step did the same: the band, and on the phone the sheet's docking, rebuilt once a step. Cleared,
           syncPlayhead stands down until a real row is built again (quickRow and alignRow stamp it themselves). */
        quickSideSig = null;
        /* …and it forgets the clip only when the selection moved (queue 980). The switch into Simple redraws this band for the clip
           Full had open; forgetting it there made the way back treat the same clip as a new pick, so a trip to Simple and back with
           nothing done closed Full's category and reset its keyframe row, filter preview and tabs. A different clip, or none, is
           forgotten exactly as before, and the refresh that leaves Simple resets the view for it as Full's own refresh does. */
        if (!layer || layer.id !== lastLayerId) { lastLayerId = null; bandKept = null; }
        if (navChanged) bandKept = null;   // a category changed inside Simple is a navigation: Full's old scroll no longer belongs to it
        /* #1386 LY1: with a layer chosen, the label syncTopBar (js/app.js) writes, not a blank: a band drawn after it (closing Edit words
           redraws the band alone) left the row's LAYER empty, so what the row said hung on which of the two ran last. Nothing chosen: as before */
        if (title) title.textContent = layer ? 'Layer' : '';
        /* the words come from FM.simpleTools: "Its tools are below" alone only while every tool is on show on the PC tray's two
           rows (his pick B), otherwise today's words; data-sel lets the tray put them right when its rows change (finding 3) */
        const hint = el('div', 'sm-band-hint', FM.simpleTools.bandWords(layer));
        if (layer) hint.dataset.sel = '1';
        root.appendChild(hint);
        return;
      }
      /* SIMPLE MODE P3 · LOOK (queue 980, DESIGN §8.5, D20 A): a Simple tray tool with a panel of its own (Look) draws it here, in the
         band or the docked sheet where More's panel goes, instead of this layer editor. drawPanel is false whenever Simple is not on
         screen or no such panel is open for this layer, so Full's panel is exactly today's. */
      if (FM.simpleTools && FM.simpleTools.drawPanel && FM.simpleTools.drawPanel(root, layer, title)) {
        /* #768 N1 for Phase 3's panels too: Look, Edit lines and Extras draw no clip-action row either, so nothing may watch for
           its crossing (the band branch above clears it; this return came after it and kept Full's stale side). */
        quickSideSig = null;
        return;
      }
      if (!layer) {
        // Model: nothing selected → show the Add menu (same one the mobile + button opens).
        // Selecting a clip swaps this for the property editor (refresh() re-runs on select).
        // Clearing lastLayerId means re-selecting a layer (even the SAME one) reopens at the category
        // GRID, not the sub-menu you last had open — deselecting is a clean reset (Ezra).
        lastLayerId = null;
        if (_fltPicks.length && frameLook()) clearFilterPreview();   // #1299: the card's list is gone with its layer let go, and what was numbered on it (below)
        pendingReveal = null;   // #912: nothing left to reveal
        if (FM.pointEdit && FM.pointEdit.isActive() && FM.pointEdit.isEmbedded()) FM.pointEdit.stop();   // deselect ends Edit Points
        if (FM.fillDrag && FM.fillDrag.isActive()) FM.fillDrag.stop();                                   // …and hands the canvas back from the fill drag
        if (title) title.textContent = 'Add';
        /* queue 963: put the clip keys away BEFORE the Add menu measures its box. The re-sync above waits a task, so a
           deselect drew the menu under a title line still 7px tall with the keys, then the keys went, #inspector grew, and
           the menu's observer drew every tile a second time — on every deselect, and a click landing between the two
           went to tiles that no longer existed. With nothing selected the keys have nothing to act on, so this is final. */
        try { if (FM.timeline && FM.timeline.syncKeyRail) FM.timeline.syncKeyRail(); } catch (e) {}
        if (FM.addMenu) FM.addMenu.render(root, { variant: 'panel' });
        else root.appendChild(el('div', 'empty', 'Select a layer to edit it.'));
        return;
      }
      /* #1255 S70 B, the logger's round 3: IS3 desk's two head rows on the computer's card. Row 1 is this title row as the app already
         keeps it with a layer chosen (js/app.js syncSelectionChrome: the label Layer, and the name field #proj-name-s holding the
         layer's own name, which he can rename there); tools/look/layout/inspector.css draws it as the board's row on the card. On the
         card this build writes the same Layer, so whichever of the two runs last the row says it. Row 2 is the page's own title row
         (frameTitle). With the look off, or not on a computer, the label is today's Inspector. */
      if (title) title.textContent = fullWanted() ? 'Layer' : 'Inspector';
      if (layer.id !== lastLayerId) { view = 'home'; clearFilterPreview(); lastLayerId = layer.id; kfClearSel(); FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; FM._camTab = 'view'; fxTab = 'visual'; }
      if (view !== 'home' && !viewAllowed(layer, view)) { view = 'home'; FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; FM._camTab = 'view'; }   // a category that doesn't apply to this layer (e.g. after a media replace) → drop to the grid
      // Every numbered category is a SINGLE-layer editor — it builds from the primary layer and writes
      // to it alone. Left open while a second clip is selected it silently edits one of them, so
      // selecting more drops straight back to the multi actions.
      if (view !== 'home' && FM.selectionIds && FM.selectionIds().length >= 2) { view = 'home'; FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; FM._camTab = 'view'; }
      if (view !== 'cameraopts') FM._camHelp = false;   // #1255 review cam-help-sticks: the camera's ? page ends with any way out of its card
      /* A FLAG THE VIEW CANNOT HONOUR MUST NOT SURVIVE A REFRESH. The crop easing sub-view is gated on
       * layer.crop existing, and this panel deliberately does not create a crop just to show one — so a
       * _cropEasing left armed with no crop sat waiting and hijacked whatever refresh came next, the
       * moment a crop appeared. That is how tapping ◆ threw you out of the crop editor into an easing
       * graph. Cleared here, before the view is chosen, so it is dropped whatever route set it: the
       * button's own guard below is the message, this is the guarantee. */
      if (FM._cropEasing && !(layer && layer.crop)) FM._cropEasing = false;
      // "Edit Text" IS the focused editor: opening the text element category launches the full-screen
      // text-edit mode OVER the grid, then leaves the inspector on the grid so ✓/Esc lands back on the
      // category list (Color & Fill, Border & Shadow, Effects, …) — not a one-off popup. Adding text
      // uses the same editor as a shortcut (app.js addTextLayer).
      if (view === 'element' && layer.type === 'text' && FM.textEdit) {
        view = 'home';
        const tid = layer.id;
        if (!FM.textEdit.isActive() || FM.textEdit.layerId() !== tid) setTimeout(() => { if (FM.textEdit && (!FM.textEdit.isActive() || FM.textEdit.layerId() !== tid) && FM.scene.layers.some(l => l.id === tid)) FM.textEdit.start(tid); }, 0);
      }
      // Embedded Edit-Points lifecycle: the overlay lives exactly as long as the Edit Points view —
      // leaving the view (back / other category / other layer / deselect) tears it down.
      if (FM.pointEdit && FM.pointEdit.isActive() && FM.pointEdit.isEmbedded() && (view !== 'element' || FM.pointEdit.layerId() !== layer.id)) FM.pointEdit.stop();
      // Same contract for the fill-position drag: it lives exactly as long as Colour & Fill's
      // Gradient/Media tab is open ON THIS LAYER. Leaving the view, switching tab, selecting another
      // layer or clearing the picture all release the canvas here, one frame before the panel rebuilds.
      if (FM.fillDrag && FM.fillDrag.isActive() &&
        (view !== 'color' || FM.fillDrag.layerId() !== layer.id || FM.fillDrag.mode() !== fillDragMode(layer))) FM.fillDrag.stop();
      /* #1299 (a second reading): and for the filters numbered on the card's own list: they last as long as that list is up, whatever road he leaves it by. + Empty
         filter, a number key and a second layer chosen left them numbered and shown on his picture, with nothing on the screen to take them off. The menu's are the
         menu's (clearFilterPreview asks); with the look off this is today's */
      if (_fltPicks.length && frameLook() && !(view === 'effects' && fxTabFor(layer) === 'filters')) clearFilterPreview();
      // The old header row (thumbnail + name + duplicate + delete) is gone: the thumbnail lives on
      // the timeline, duplicate is on the transport row, delete moved to the top bar, and rename is
      // now the top-bar name field. So the inspector goes straight to the actions.
      if (view === 'home') {
        /* SELECT MODE WITH ONE LAYER IS MULTI, NOT "EDIT THIS LAYER" (queue 624). Holding a layer head enters select mode
           and makes the held layer the primary — and this used to render the 1-9 single-layer grid for it, which is the
           screenshot he sent: "1 selected" in the top bar and the 8-tile edit menu open under it. His words: "it should open
           up the edit menu for that layer because you're trying to multi select" — decided under rule 16 as reading (a):
           you are selecting, not editing; the other two readings describe what already happened. To overrule: say "open it"
           and this becomes `length >= 2` again. */
        const multi = (FM.selectionIds && FM.selectionIds().length >= 2) || !!FM.selectMode;
        // multi-select: the multi bar's trim/split/delete act on the WHOLE selection — showing the
        // single-layer quick row above it too was a confusing near-duplicate (it hit only the primary)
        // The numbered 1-9 grid is a set of SINGLE-layer editors: each card builds its panel from the
        // primary layer and writes to that one only. With several clips selected they promise to edit
        // the selection and don't, which is worse than not offering them (Ezra: "we've still got all
        // the controls that don't need to exist when you select multiple layers"). A multi-selection
        // gets the actions that genuinely apply to all of it — trim, split, move, align — and nothing
        // that would quietly touch just one.
        if (!multi) {
          root.appendChild(quickRow(layer)); root.appendChild(categoryGrid(layer));
          fitCards();   // queue 963: measured in place, so it has to run after the append
        }
        else root.appendChild(alignRow());
      } else if (view === 'transform' && FM._mtEasing && FM.buildEasingEditor) {
        // Easing curve editor — an INLINE sub-view of Move & Transform (same sheet), not a screen.
        const back = el('button', 'cat-back', '‹  Position / Scale');
        back.addEventListener('click', () => { FM._mtEasing = false; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditor(layer, FM._mtMode || 'move'));
        root.appendChild(bodyEl);
      } else if (FM._opaEasing && FM.buildEasingEditorFor) {
        /* Opacity easing curve — inline sub-view (queue 557), the same shape as Volume and Speed below.
           Not gated on a `view`, because opacity's row lives in the Mixing panel while the same control
           could reasonably be reached from elsewhere; the flag alone decides, and every panel switch
           already clears it beside _volEasing and _spdEasing. */
        const okey = FM._opaEasing.key || 'opacity';
        const back = el('button', 'cat-back', '‹  ' + (FM._opaEasing.label || 'Opacity'));
        back.addEventListener('click', () => { FM._opaEasing = null; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditorFor(layer, () => layer.transform[okey], [okey], okey));
        root.appendChild(bodyEl);
      } else if (view === 'volume' && FM._volEasing && FM.buildEasingEditorFor) {
        // Volume easing curve — inline sub-view of the Volume panel.
        const back = el('button', 'cat-back', '‹  Volume');
        back.addEventListener('click', () => { FM._volEasing = false; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditorFor(layer, () => layer.volume, ['volume'], 'volume'));
        root.appendChild(bodyEl);
      } else if (view === 'speed' && FM._spdEasing && FM.buildEasingEditorFor) {
        // Speed easing curve — inline sub-view of the Speed panel (speed ramping).
        const back = el('button', 'cat-back', '‹  Speed');
        back.addEventListener('click', () => { FM._spdEasing = false; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditorFor(layer, () => layer.speed, ['speed'], 'speed'));
        root.appendChild(bodyEl);
      } else if (view === 'effects' && fxTabFor(layer) === 'audio' && FM._fxEasing && FM.buildEasingEditorFor && fxEasingTarget(layer, FM._fxEasing, true)) {
        // Per-parameter easing for an audio effect — inline sub-view of the Effects panel's AUDIO tab.
        // FM._fxEasing is shared with the visual stack: the two sides are mutually exclusive, so the
        // tab is what decides which stack the index refers to. This must be tested BEFORE the visual
        // branch, or an audio index would be read against layer.effects.
        const info = FM._fxEasing, fx = fxEasingTarget(layer, info, true);
        const back = el('button', 'cat-back', '‹  Audio Effects');
        back.addEventListener('click', () => { FM._fxEasing = null; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditorFor(layer, k => fx.params[k], [info.key], info.label || info.key));
        root.appendChild(bodyEl);
      } else if (view === 'effects' && fxTabFor(layer) !== 'audio' && FM._fxEasing && FM.buildEasingEditorFor && fxEasingTarget(layer, FM._fxEasing, false)) {
        // Per-parameter easing for ANY effect — inline sub-view of the Effects panel. The effect he tapped the curve
        // on, wherever it lives: the layer's stack, inside a filter, or on a caption cue (queue 690, sixth hunt).
        const info = FM._fxEasing, fx = fxEasingTarget(layer, info, false);
        const back = el('button', 'cat-back', '‹  Effects');
        back.addEventListener('click', () => { FM._fxEasing = null; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditorFor(layer, k => fx.params[k], [info.key], info.label || info.key));
        root.appendChild(bodyEl);
      } else if (view === 'element' && FM._cropEasing && FM.buildEasingEditorFor && layer.crop) {
        // Crop easing — inline sub-view of the Edit Shape (crop) panel.
        const back = el('button', 'cat-back', '‹  ' + elementLabel(layer));
        back.addEventListener('click', () => { FM._cropEasing = false; FM.inspector.refresh(); });
        root.appendChild(back);
        const bodyEl = el('div', 'cat-body');
        bodyEl.appendChild(FM.buildEasingEditorFor(layer, k => layer.crop[k], ['w', 'h', 'x', 'y'], 'Crop'));
        root.appendChild(bodyEl);
      } else {
        const cat = CATEGORIES.find(c => c.key === view);
        const backLabel = (view === 'element') ? elementLabel(layer) : (cat ? cat.label : 'Back');
        const back = el('button', 'cat-back', '‹  ' + backLabel);
        back.addEventListener('click', () => { view = 'home'; clearFilterPreview(); FM._mtEasing = false; FM._volEasing = false; FM._spdEasing = false; FM._opaEasing = null; FM._fxEasing = null; FM._cropEasing = false; FM.inspector.refresh(); });
        // [the reference app] shows the crop controls (aspect lock + size origin) at the top-RIGHT of the Edit Shape
        // header — put them on the header row for media so they sit far right, not buried in the body.
        if (view === 'element' && (layer.type === 'video' || layer.type === 'image') && FM._inspectorCropToggles) {
          const head = el('div', 'cat-head-row');
          back.classList.add('cat-back-flex');
          head.appendChild(back);
          head.appendChild(FM._inspectorCropToggles(layer));
          root.appendChild(head);
        } else if (view === 'color' && FM.filters && FM.filters.all().length) {
          /* QUEUE 714. Ezra, with a screenshot of the full-width "✦ Filters →" row circled and a line drawn along
             the "‹ Colouring" row: "make the filters button on pc and mobile in the colouring menu smaller and fit
             on the row that i drew a line on". Same head-row the crop toggles already use, so the back link and
             the shortcut share one line on both layouts; the compact size is CSS on .cat-head-row. */
          const head = el('div', 'cat-head-row');
          back.classList.add('cat-back-flex');
          head.appendChild(back);
          head.appendChild(filterShortcut());
          root.appendChild(head);
        } else {
          root.appendChild(back);
        }
        const bodyEl = el('div', 'cat-body');
        drawnFor(layer, () => buildCategory(view, layer, bodyEl));
        root.appendChild(bodyEl);
      }
      frameTitle(root);   // #1255 S70: under the look the page's title is the drawn chevron and its name (nothing with the look off)
      frameToggles(root);   // #1255 S70: role=switch inside the inspector, and one list's rows all drawn or none
      /* #1255 S70 A: a new page in the phone's docked sheet re-docks it, so the sheet hugs this page (js/mobile.js hugDock); only
         under the look, and only when the page or the layer changed (a slider's own refresh moves nothing) */
      if (navChanged && frameLook() && FM._dockSheet && window.matchMedia && window.matchMedia('(max-width: 700px)').matches) requestAnimationFrame(FM._dockSheet);
      if (panelEl && root.querySelector('.es-inline')) panelEl.classList.add('insp-ease');
      /* Full back on the clip and view the band took over (queue 980, above): its scroll comes back, on #inspector at PC widths
         and on the phone's sheet. A pick made in Simple was forgotten there, so it starts at the top as Full's own pick does. */
      if (kept && kept.sig === layer.id + '/' + view && !(FM.editor && FM.editor.isSimple && FM.editor.isSimple())) {
        root.scrollTop = kept.top;
        if (panelEl) panelEl.scrollTop = kept.sheet;
      }
      animateNav(root, layer);
      pageDrawn = pageSig(layer);
      if (view !== 'border') FM._bsPage = null;   // #1243 F7: leaving Outline & Shadows, it opens on its tiles next time
      if (FM._fltSync) FM._fltSync();   // #1243 F9: the Filters tab came or went, so the phone's sheet re-docks (js/mobile.js)
    },
  };
})(window.FM);
