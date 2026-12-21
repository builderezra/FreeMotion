/* TUTORIALS (#1082) — the lessons in Home's Tutorials tab.
   Ezra, 11 Oct (through the logging chat): yes to layout A — the same card rows as Projects, a reader per lesson with
   Previous and Next, "Start here" on the first — with the checked drafts (20 for the Full editor; Simple's, with its
   10 and 13 merged into one), every step re-checked against the app, and every lesson drawn with textContent only.

   The lessons are Markdown files in tutorials/, listed in order by tutorials/index.json. Both are fetched with the
   app's version as ?v=, so the service worker caches them like every script (sw.js isVersionedAsset: no ?v= means
   network only, which would leave the tab empty on a train) and a release that changes a lesson is never answered
   with the old copy. sw.js drops the superseded copies (its tutorials rule in pruneSuperseded).
   An entry marked "hidden" is a lesson for a feature that has not shipped yet; the suite says when to show it. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  /* What the files use, and nothing else: "# title", "1. step", **bold**, the lead-ins below and plain paragraphs.
     Anything else is shown as the text it is. Built with createElement + textContent only, so a lesson can never put
     markup, a script or an attribute on the page — a hostile file is one of the tests. */
  const LEAD = [['Before you start', 'pre'], ['Tip', 'tip'], ['Note', 'note'], ['If it doesn\'t work', 'warn'], ['On a computer', 'desk']];

  /* Two things are for reviewers, not readers, and come out first: the <!-- … --> notes after the steps (where and how
     each was checked) and everything from "## Verification" down (the table of checks). A comment left open is cut to
     the end of ITS line, never to the end of the file. */
  function clean(src) {
    const cut = String(src).search(/^#{2,3}\s+Verification/m);
    if (cut >= 0) src = String(src).slice(0, cut);
    return String(src).replace(/<!--[\s\S]*?-->/g, '').split('\n')
      .map(l => l.replace(/<!--.*$/, '').replace(/\s+$/, '')).join('\n');
  }

  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  function inline(parent, text) {
    text.split(/\*\*([^*]+)\*\*/).forEach((s, i) => {
      if (!s) return;
      if (i % 2) el('strong', '', parent, s);
      else parent.appendChild(document.createTextNode(s));
    });
  }

  function lead(line) {
    const l = line.replace(/’/g, '\'');
    for (let i = 0; i < LEAD.length; i++) {
      const key = LEAD[i][0];
      if (l.indexOf(key + ':') === 0) return { label: line.slice(0, key.length), cls: LEAD[i][1], rest: line.slice(key.length + 1).replace(/^\s+/, '') };
    }
    return null;
  }

  // render(src, root): fills root and returns { title, intro, steps, callouts } (the suite reads the counts)
  function render(src, root) {
    const out = { title: '', intro: '', steps: 0, callouts: 0 };
    let ol = null;
    root.textContent = '';
    clean(src).split('\n').forEach(line => {
      if (!line.trim()) { ol = null; return; }
      let m;
      if ((m = /^#\s+(.*)$/.exec(line))) { out.title = m[1]; inline(el('h2', 'tut-title', root), m[1]); return; }
      if ((m = /^\d+\.\s+(.*)$/.exec(line))) {
        if (!ol) ol = el('ol', 'tut-steps', root);
        out.steps++;
        inline(el('li', '', ol), m[1]);
        return;
      }
      ol = null;
      const ld = lead(line);
      if (ld) {
        const box = el('div', 'tut-callout tut-' + ld.cls, root);
        el('span', 'tut-lab', box, ld.label);
        inline(el('span', 'tut-body', box), ld.rest);
        out.callouts++;
        return;
      }
      const p = el('p', out.intro ? '' : 'tut-intro', root);
      if (!out.intro) out.intro = line;
      inline(p, line);
    });
    return out;
  }

  /* #1291 A STEP FOR ONE LOOK AND ONE DEVICE. M5's gesture (js/fx-browser.js: on a phone hold an effect to try it, on a computer
     point at it) exists only under the new look, and rule 14 (23 Nov) teaches a hidden gesture by a step in its lesson, never by a
     line on the screen. So a lesson can hold a step for one device under the look, as a line of its own written as a comment:
       <!-- look phone: 10. words -->      under the new look on a phone (up to 700 px, where the effects browser is a sheet),
                                           where a finger can hold (round 3, below)
       <!-- look computer: 10. words -->   under the new look on a computer (from 701 px, where it is B4r's panel: b4rWanted),
                                           where something can point (round 3, below)
     A comment is cut by clean() like every reviewer's note, so with the look off the reader, the computer's pane and every check
     that reads a lesson through clean() have today's lesson. Under the look the reader and the pane draw a lesson through
     lookSteps: this device's line becomes its step and the other device's line goes with its newline, so the step joins the list
     above it. DEV ('phone' or 'computer') forces one device whatever the look (the suite's CONTROL). render() itself is today's. */
  const LOOK_STEP = /^[ \t]*<!--[ \t]*look (phone|computer):[ \t]*((?:(?!-->)[\s\S])*?)[ \t]*-->[ \t]*(?:\r?\n|$)/gm;
  /* #1291, round 2 (the logger: a lesson must never tell him to do what the app no longer does). On a computer under the look a
     step can read otherwise: a comment at the END of the step's own line, so the line, and the list it sits in, are today's
     wherever it does not apply (with the look off, and on a phone, clean() cuts it):
       4. today's words <!-- look computer instead: 4. a computer's words -->   the whole line becomes the computer's words
     (Round 2 also had a form that dropped a step, for Add 1 effect while a computer's click added at once; Q19 was decided the
     other way on 8 Dec, a click picks and the bar adds, so that step is back in a computer's words and the form went with it.) */
  const LOOK_INSTEAD = /^[^\n]*?<!--[ \t]*look computer instead:[ \t]*((?:(?!-->)[\s\S])*?)[ \t]*-->[^\n]*/gm;
  /* #1291 r69 (the logger's call, 9 Dec): A LINE IN THE LOOK'S WORDS ON EVERY DEVICE. Lesson 7's box On a computer describes a
     computer whatever the reader holds, so under the look it says the look's computer (the column on the left) on a phone too,
     where round 3's form (a computer's only, above) left today's words there: a comment at the END of the line, with no device,
       today's words <!-- look instead: the look's words -->   the whole line becomes the look's words, on every device
     With the look off clean() cuts it, so the line is today's. */
  const LOOK_ANY = /^[^\n]*?<!--[ \t]*look instead:[ \t]*((?:(?!-->)[\s\S])*?)[ \t]*-->[^\n]*/gm;
  /* #1291 round 3 (the logger's ruling, 8 Dec): A DEVICE'S STEP ONLY WHERE ITS GESTURE WORKS. M5 answers to the input, not to the
     width alone: in the browser's sheet (up to 700 px) a hold begins only from a finger (m5Attach passes over a mouse's pointerdown),
     and in B4r's panel (from 701 px) a preview begins only from a mouse's pointing (m5Desk() passes over a finger's hold). So the
     computer's step is drawn from 701 px where something can point (any-hover: hover), the phone's up to 700 px where a finger can
     hold (any-pointer: coarse), and anywhere else neither: a mouse at 390, or a finger at 820 or 1280 (an iPad), reads the steps
     above it alone, the list numbering what it holds. Under 701 a mouse has no hover in the sheet today; #1323 would give it one,
     and the computer's step then widens to those widths too. A step written for the computer INSTEAD (steps 4 and 5) keeps the
     width's choice: B4r's panel is on from 701 px whatever the input, and a tap picks there as a click does.
     The input is read in ONE place, FM.tutorials.input(), which the suite stands in for (a page cannot switch any-hover or
     any-pointer itself; the real media queries are proven in the run's pictures, with a real mouse and real touch emulation). */
  const LOOK_PC = '(min-width: 701px)', CAN_POINT = '(any-hover: hover)', CAN_HOLD = '(any-pointer: coarse)';
  function input() {
    const mm = q => !!(window.matchMedia && matchMedia(q).matches);
    return { point: mm(CAN_POINT), hold: mm(CAN_HOLD) };
  }
  function lookSteps(src, dev) {
    src = String(src);
    let show = true;   // DEV forced: that device's words and its step whatever the input, cc483eec6's width-only reading (the CONTROL)
    if (!dev) {
      const look = (FM.newLook && FM.newLook.on) ? FM.newLook.on() : '';
      if (look !== 'cutline' && look !== 'light') return src;
      dev = (window.matchMedia && matchMedia(LOOK_PC).matches) ? 'computer' : 'phone';
      const can = ((FM.tutorials && FM.tutorials.input) || input)() || {};
      show = dev === 'computer' ? !!can.point : !!can.hold;
    }
    src = src.replace(LOOK_STEP, (m, d, step) => (show && d === dev ? step.replace(/\s+/g, ' ') + '\n' : ''));
    src = src.replace(LOOK_ANY, (m, line) => line.replace(/\s+/g, ' '));   // r69: the look's words on every device
    if (dev !== 'computer') return src;
    return src.replace(LOOK_INSTEAD, (m, step) => step.replace(/\s+/g, ' '));
  }

  /* #1291 round 3: THE OPEN LESSON FOLLOWS THE WINDOW AND THE INPUT. lookSteps reads both when a lesson is drawn, and a lesson was
     drawn once: today's reader opened at 900 and narrowed to 390 kept a computer's words until it was opened again. So while a
     lesson is drawn (the reader, or HU3's pane), a window crossing 700 px or a pointer arriving or going draws it again where it
     is, when its words change: the reader stays open, and the step (or the box) at the top of its scroll stays at the top. The
     listeners go with the lesson: the reader's when it closes (close, dismiss); the pane's when the pane shows another lesson, when
     the tab is drawn again (fill) or Home leaves it (close) with the pane gone from the page, and at their own next change after
     that. (The HB3 sheet still goes when the window widens past 700 px: that is HB3's own rule, refit below.) */
  let readerOff = null, paned = null;   // the reader's way to take its listeners off; the pane's, with the pane they draw
  function follow(again) {
    const mqs = window.matchMedia ? [LOOK_PC, CAN_POINT, CAN_HOLD].map(q => matchMedia(q)) : [];
    const on = () => again();
    mqs.forEach(mq => { if (mq.addEventListener) mq.addEventListener('change', on); else if (mq.addListener) mq.addListener(on); });
    return () => mqs.forEach(mq => { if (mq.removeEventListener) mq.removeEventListener('change', on); else if (mq.removeListener) mq.removeListener(on); });
  }
  function unread() { if (readerOff) { readerOff(); readerOff = null; } }
  function unpane(pane) { if (paned && (paned.pane === pane || !paned.pane.isConnected)) { paned.off(); paned = null; } }
  /* a drawn lesson's blocks in their order: the title, the paragraphs and boxes, and each step of a list */
  const blocks = body => Array.from(body.querySelectorAll(':scope > :not(ol), :scope > ol > li'));
  const kindOf = b => b.tagName + '.' + b.className;
  /* the block at the top of the scroller SC: its kind, its place among its kind, and how far under the top it starts */
  function topOf(body, sc) {
    const t0 = sc.getBoundingClientRect().top, all = blocks(body), a = all.find(x => x.getBoundingClientRect().bottom > t0 + 1);
    if (!a) return null;
    const kind = kindOf(a);
    return { kind: kind, at: all.filter(x => kindOf(x) === kind).indexOf(a), off: a.getBoundingClientRect().top - t0 };
  }
  /* that block (a step the list no longer has: its last step) put back as far under the top of SC as it was */
  function keep(top, body, sc) {
    if (!top) return;
    const same = blocks(body).filter(x => kindOf(x) === top.kind), b = same[Math.min(top.at, same.length - 1)];
    if (b) sc.scrollTop += (b.getBoundingClientRect().top - sc.getBoundingClientRect().top) - top.off;
  }
  /* SRC drawn into BODY as the look, the window and the input have it, and drawn again when they change its words while STILL()
     says the lesson is open. What is at the top of its scroller SC is read each time he scrolls, not when the window changes:
     by then the lesson has been laid out at the new width, and its top is somewhere else. And not the FIRST scroll at a new size:
     that one is the window's (a shorter lesson clamping the scroll, the browser keeping its anchor, or the step put back below),
     and a browser lays the page out at its new size before its next frame, so it can arrive before the media query change does.
     The run's pictures caught it: widened back from 390 to 900, the clamp was read as his and the reader kept step 2 at its top,
     not step 3. His next scroll there counts. Returns the way to take it all off. */
  function drawn(src, body, sc, still) {
    let words = lookSteps(src), top = null;
    render(words, body);
    const size = () => sc.clientWidth + 'x' + sc.clientHeight;
    let seen = size();   // the size the last scroll was sent at
    const mark = () => { const z = size(), fresh = z !== seen; seen = z; if (fresh && top) return; top = topOf(body, sc); };
    sc.addEventListener('scroll', mark, { passive: true });
    const unfollow = follow(() => {
      if (!still()) { off(); return; }
      const now = lookSteps(src);
      if (now === words) return;
      const at = top || topOf(body, sc);
      words = now;
      render(now, body);
      keep(at, body, sc);
    });
    const off = () => { unfollow(); sc.removeEventListener('scroll', mark); };
    return off;
  }

  // The app's own version label, as the ?v= of every lesson (see the top).
  function ver() {
    const v = document.querySelector('.brand .ver');
    return v ? v.textContent.trim().replace(/^v/, '') : '0';
  }

  let listP = null;
  function list() {
    if (!listP) {
      listP = fetch('tutorials/index.json?v=' + encodeURIComponent(ver()))
        .then(r => { if (!r.ok) throw new Error('tutorials/index.json ' + r.status); return r.json(); })
        .then(a => (Array.isArray(a) ? a : []).filter(e => e && e.file && e.title && !e.hidden))
        .catch(err => { listP = null; throw err; });   // a failed fetch is tried again next time, not remembered
    }
    return listP;
  }

  const texts = {};
  function load(file) {
    if (texts[file] != null) return Promise.resolve(texts[file]);
    return fetch('tutorials/' + file + '?v=' + encodeURIComponent(ver()))
      .then(r => { if (!r.ok) throw new Error(file + ' ' + r.status); return r.text(); })
      .then(t => (texts[file] = t));
  }

  const GROUPS = ['Start', 'Look', 'Move', 'Make', 'Share and manage'];
  const MODES = [['full', 'Full editor'], ['simple', 'Simple editor']];

  function card(it, idx, items, first) {
    const c = el('div', 'hm-card tut-card');
    c.setAttribute('role', 'button');
    c.tabIndex = 0;
    c.dataset.tut = it.file;
    const g = GROUPS.indexOf(it.group);
    const th = el('div', 'hm-thumb tut-thumb tut-g' + (g < 0 ? 0 : g), c);
    el('span', 'tut-num', th, String(idx + 1));
    if (first) el('span', 'tut-ribbon', th, 'Start here');
    const body = el('div', 'hm-body', c);
    el('div', 'hm-name', body, it.title);
    el('div', 'hm-meta', body, it.group || '');
    const go = () => open(items, idx);
    c.addEventListener('click', go);
    c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    return c;
  }

  /* fill(grid, query, ctx): Home's render() hands over its grid. The list may still be arriving, so the cards go in
     when it lands — unless a newer render owns the grid by then (ctx.still() says whether the Tutorials tab is still
     the one on screen; the counter catches a re-render on the same tab, such as a search keystroke). */
  let fills = 0;
  function fill(grid, query, ctx) {
    unpane();   // #1291: Home emptied its grid, so a pane's lesson there stops following the window and the input
    const n = ++fills;
    const still = () => n === fills && (!ctx || !ctx.still || ctx.still());
    const empty = (ctx && ctx.emptyState) || ((m, t, l) => el('div', 'hm-empty', null, t + (l ? ': ' + l : '')));
    const look = hu3On();   // #1255 HU3 (below): only under the new look, on a phone; off, everything here is today's
    list().then(all => {
      if (!still()) return;
      if (look) { hu3(grid, query, all, empty); return; }
      const q = String(query || '').trim().toLowerCase();
      const both = MODES.filter(m => all.some(e => (e.mode || 'full') === m[0])).length > 1;
      let shown = 0;
      MODES.forEach(([mode, name]) => {
        const items = all.filter(e => (e.mode || 'full') === mode);
        const hits = items.filter(e => !q || (e.title + ' ' + (e.group || '') + ' ' + name).toLowerCase().indexOf(q) >= 0);
        if (!hits.length) return;
        if (both) el('div', 'hm-section tut-section', grid, name);
        hits.forEach(e => { grid.appendChild(card(e, items.indexOf(e), items, !q && shown === 0 && items.indexOf(e) === 0)); });
        shown += hits.length;
      });
      if (!shown) grid.appendChild(empty('tutorial', 'No tutorial matches “' + query + '”', 'Try a word like export, text or music.'));
    }).catch(() => {
      if (!still()) return;
      grid.appendChild(empty('tutorial', 'Couldn’t load the tutorials', 'Check your connection, then open this tab again.'));
    });
  }

  /* ═══ #1255 HU3: THE TUTORIALS TAB IN THE NEW LOOK, ON A PHONE AND A COMPUTER (his pick, 24 Nov about 12:16: "Do HU3.") ══════
     Chapter tiles (home2/HU3-dark-phone, home3/HU3-light-phone): the Full editor / Simple editor switch with each editor's count,
     lesson 1 of the chosen editor as one Start here row, one tile per chapter that has lessons with its count, then All lessons.
     A tile opens that chapter's lessons as rows (its back button returns to the tiles); a lesson opens in the reader as today,
     Previous and Next walking that editor's lessons. A search shows the matching lessons as rows.
     ON A COMPUTER (from 1100 px, where H9a's frame has its panel; home3/HU3-{dark,light}-desk, rule 8 of his picks) the same
     column stands on the left and the chosen lesson reads on the right (the pane: where it is, the lesson, Previous and Next
     pinned at its foot); a row, the Start here row or a chapter's tile shows its lesson there instead of opening the reader, and
     the lesson shown is ringed (the Start here row) or on a soft fill (a row). New project stays in the bar (pc-home.css).
     Drawn only while the new look is on (FM.newLook.on(): the look really on, its stylesheet arrived), on a phone (up to 700 px)
     or a computer from 1100 px. With the look off, and in a window between the two, the tab is today's cards (fill, above).
     Every word is textContent, every drawing is built from the constants below with createElementNS;
     tools/look/layout/home-tutorials.css styles it. */
  const HU3_MQ = '(max-width: 700px)', HU3_PC = '(min-width: 1100px)';
  function hu3Pc() { return !!(window.matchMedia && matchMedia(HU3_PC).matches); }
  function hu3On() { return !!(FM.newLook && FM.newLook.on && FM.newLook.on()) && !!(window.matchMedia && (matchMedia(HU3_MQ).matches || hu3Pc())); }
  // the editor chosen, the chapter open (null: the tiles; '*': All lessons), and the lesson a computer's pane shows (its file)
  const hu = { mode: 'full', chapter: null, lesson: null };
  const HU3_IC = {   // the boards' drawings on a 24 grid: [tag, attributes] each
    Start: [['path', { d: 'M6 21V4' }], ['path', { d: 'M6 4.5h10.5l-2 3.5 2 3.5H6' }]],
    Look: [['circle', { cx: '12', cy: '12', r: '4' }], ['path', { d: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4' }]],
    Move: [['circle', { cx: '18', cy: '6', r: '2.5' }], ['path', { d: 'M15.6 7.2C10 9 13 15 7.5 16.6' }], ['circle', { cx: '5.5', cy: '17.5', r: '1.2', class: 'tut-dot' }], ['path', { d: 'M3 11.5h3M2.5 14.5h2.5' }]],
    Make: [['path', { d: 'M14.5 4.5l5 5L9 20H4v-5z' }], ['path', { d: 'M12.5 6.5l5 5' }]],
    'Share and manage': [['path', { d: 'M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z' }], ['path', { d: 'M12 11v5.5M9.5 13.5 12 11l2.5 2.5' }]],
    all: [['path', { d: 'M8.5 6.5h11M8.5 12h11M8.5 17.5h11' }], ['circle', { cx: '4.75', cy: '6.5', r: '1.1', class: 'tut-dot' }], ['circle', { cx: '4.75', cy: '12', r: '1.1', class: 'tut-dot' }], ['circle', { cx: '4.75', cy: '17.5', r: '1.1', class: 'tut-dot' }]],
    next: [['path', { d: 'M9.5 6l6 6-6 6' }]],
    back: [['path', { d: 'M14.5 6l-6 6 6 6' }]],
    down: [['path', { d: 'M7 10l5 5 5-5' }]],   // #1255 HB3: the sheet's back button points the way it goes
  };
  function huIcon(k, cls) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    [['class', cls], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.6'], ['stroke-linecap', 'round'],
      ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false']].forEach(a => s.setAttribute(a[0], a[1]));
    (HU3_IC[k] || []).forEach(p => { const n = document.createElementNS(NS, p[0]); Object.keys(p[1]).forEach(a => n.setAttribute(a, p[1][a])); s.appendChild(n); });
    return s;
  }
  const lessons = n => n + (n === 1 ? ' lesson' : ' lessons');
  function hu3(grid, query, all, empty) {
    const pc = hu3Pc(), box = el('div', 'tut-hu3' + (pc ? ' tut-pc' : ''), grid);
    const col = pc ? el('div', 'tut-col', box) : box, pane = pc ? el('div', 'tut-pane', box) : null;
    if (pane) { pane.setAttribute('role', 'region'); pane.setAttribute('aria-label', 'Lesson'); }
    if (!draw3(col, query, all, pane)) { box.remove(); grid.appendChild(empty('tutorial', 'No tutorial matches “' + query + '”')); }
  }
  function btn3(cls, parent) { const b = el('button', cls, parent); b.type = 'button'; return b; }
  /* #1388 (16): the pane's walking order: the chapters in GROUPS order, each one's lessons in the list's order, any lesson with
     no known chapter last */
  function byChapter(items) {
    const rank = e => { const g = GROUPS.indexOf(e.group); return g < 0 ? GROUPS.length : g; };
    return items.map((e, n) => [e, n]).sort((a, b) => (rank(a[0]) - rank(b[0])) || (a[1] - b[1])).map(p => p[0]);
  }
  /* A COMPUTER'S PANE: the lesson ITEMS[I] of its editor, where it is in its chapter, Previous and Next walking the editor (PICK) */
  function pane3(pane, items, i, pick) {
    const it = items[i];
    unpane(pane);   // #1291: the lesson it showed stops following the window and the input
    pane.textContent = '';
    if (!it) { delete pane.dataset.tut; return; }
    pane.dataset.tut = it.file;
    const sc = el('div', 'tut-pscroll', pane), wh = el('div', 'tut-wh', sc), ch = items.filter(e => e.group === it.group);
    if (it.group) { el('span', 'tut-wh-c', wh, it.group); el('span', 'tut-wh-s', wh, '·').setAttribute('aria-hidden', 'true'); }
    el('span', 'tut-wh-i', wh, (ch.indexOf(it) + 1) + ' of ' + ch.length);
    if (i === 0) el('span', 'tut-here', wh, 'Start here');
    const body = el('div', 'tut-pbody', sc);
    el('p', 'tut-intro', body, 'Loading…');
    const pn = el('div', 'tut-ppn', pane), pv = btn3('tut-pbtn tut-pprev', pn), nx = btn3('tut-pbtn tut-pnext', pn);
    pv.appendChild(huIcon('back', 'tut-pbtn-ic')); el('span', '', pv, 'Previous');
    el('span', '', nx, 'Next'); nx.appendChild(huIcon('next', 'tut-pbtn-ic'));
    /* #1388 (16): Previous and Next walk chapter by chapter (byChapter). The list's own order mixes chapters, so Next from
       Move 2 of 3 opened Start 5 of 5; now it walks Move, then the next chapter's first lesson, never back to Start. */
    const w = byChapter(items), k = w.indexOf(it);
    pv.disabled = k <= 0;
    nx.disabled = k < 0 || k === w.length - 1;
    pv.addEventListener('click', () => pick(items, items.indexOf(w[k - 1])));
    nx.addEventListener('click', () => pick(items, items.indexOf(w[k + 1])));
    const mine = () => pane.isConnected && pane.dataset.tut === it.file;
    load(it.file).then(src => {
      if (!mine()) return;
      const me = paned = { pane: pane, off: null };
      me.off = drawn(src, body, sc, () => { if (mine()) return true; if (paned === me) paned = null; return false; });
    }).catch(() => { if (mine()) { body.textContent = ''; el('p', 'tut-intro', body, 'Couldn’t load this tutorial. Check your connection.'); } });
  }
  function row3(parent, e, items, line, go) {   // one lesson: its number in its editor, its title, a line when one is needed, the chevron
    const i = items.indexOf(e), r = btn3('tut-row' + (go !== open && e.file === hu.lesson ? ' tut-on' : ''), parent);
    r.dataset.tut = e.file;
    el('span', 'tut-rn', r, String(i + 1));
    const tx = el('span', 'tut-tx', r);
    el('span', 'tut-tt', tx, e.title);
    if (line || i === 0) {
      const g = el('span', 'tut-g', tx);
      if (line) el('span', 'tut-gw', g, line);
      if (i === 0) el('span', 'tut-here', g, 'Start here');
    }
    r.appendChild(huIcon('next', 'tut-cv'));
    r.addEventListener('click', () => (go || open)(items, i));
  }
  /* draw3(box, query, all, pane): fills the column (on a phone the box itself) and, on a computer, the pane; false when a search
     matched nothing (hu3 shows the empty state instead) */
  function draw3(box, query, all, pane) {
    box.textContent = '';
    const q = String(query || '').trim().toLowerCase(), of = m => all.filter(e => (e.mode || 'full') === m);
    const have = MODES.filter(m => of(m[0]).length), redraw = () => draw3(box, query, all, pane);
    if (have.length && !have.some(m => m[0] === hu.mode)) hu.mode = have[0][0];
    const items = of(hu.mode);
    // on a computer a lesson is shown in the pane (its editor becomes the chosen one), never opened over Home
    const go = pane ? (its, i) => {
      if (!its[i]) return;
      hu.mode = its[i].mode || 'full'; hu.lesson = its[i].file;
      if (hu.chapter && hu.chapter !== '*' && its[i].group && its[i].group !== hu.chapter) hu.chapter = its[i].group;   // #1388 (16): the open chapter follows the lesson
      redraw();
    } : open;
    if (pane && !items.some(e => e.file === hu.lesson)) hu.lesson = items[0] ? items[0].file : null;
    const done = ok => {   // the pane follows the lesson chosen, drawn again only when that changes
      if (pane) { const i = items.findIndex(e => e.file === hu.lesson); if (i < 0 || pane.dataset.tut !== items[i].file) pane3(pane, items, i, go); }
      return ok;
    };
    if (q) {   // a search: the matching lessons as rows, under each editor's name when both have some
      let shown = 0;
      have.forEach(([mode, name]) => {
        const its = of(mode), hits = its.filter(e => (e.title + ' ' + (e.group || '') + ' ' + name).toLowerCase().indexOf(q) >= 0);
        if (!hits.length) return;
        if (have.length > 1) el('div', 'tut-sub', box, name);
        const rows = el('div', 'tut-rows', box);
        hits.forEach(e => row3(rows, e, its, e.group || '', go));
        shown += hits.length;
      });
      return done(shown > 0);
    }
    if (have.length > 1) {   // the switch: each editor with its count, the chosen one pressed
      const seg = el('div', 'tut-seg', box);
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Editor');
      have.forEach(([mode, name]) => {
        const b = btn3('tut-seg-b', seg);
        b.dataset.mode = mode;
        b.setAttribute('aria-pressed', mode === hu.mode ? 'true' : 'false');
        el('span', 'tut-seg-w', b, name);
        el('span', 'tut-seg-n', b, String(of(mode).length));
        b.addEventListener('click', () => { hu.mode = mode; hu.chapter = null; redraw(); });
      });
    }
    if (!items.length) return done(true);
    if (hu.chapter && hu.chapter !== '*' && !items.some(e => e.group === hu.chapter)) hu.chapter = null;
    // #1388 (16): with a chapter open the pane shows one of its lessons, its first unless he chose another, never lesson 1 of Start
    if (pane && hu.chapter && hu.chapter !== '*' && !items.some(e => e.file === hu.lesson && e.group === hu.chapter)) hu.lesson = items.find(e => e.group === hu.chapter).file;
    if (hu.chapter) {   // a chapter's lessons (or All lessons), the back button first
      const head = el('div', 'tut-chead', box), back = btn3('tut-cback', head);
      back.setAttribute('aria-label', 'Back to the chapters');
      back.appendChild(huIcon('back', 'tut-cback-ic'));
      back.addEventListener('click', () => { hu.chapter = null; redraw(); });
      // #1388 (16), its review: All lessons is drawn in the order Next walks (chapter by chapter), so the highlight steps down the list
      const allOf = hu.chapter === '*', list = allOf ? byChapter(items) : items.filter(e => e.group === hu.chapter);
      el('h2', 'tut-cname', head, allOf ? 'All lessons' : hu.chapter);
      el('span', 'tut-ccount', head, String(list.length));
      const rows = el('div', 'tut-rows', box);
      list.forEach(e => row3(rows, e, items, allOf ? (e.group || '') : '', go));
      return done(true);
    }
    const f = items[0], first = btn3('tut-first' + (pane && f.file === hu.lesson ? ' tut-on' : ''), box);   // lesson 1 of this editor: Start here
    first.dataset.tut = f.file;
    el('span', 'tut-nt', first, '1');
    const tx = el('span', 'tut-tx', first);
    el('span', 'tut-tt', tx, f.title);
    const g = el('span', 'tut-g', tx);
    if (f.group) el('span', 'tut-gw', g, f.group);
    el('span', 'tut-here', g, 'Start here');
    first.appendChild(huIcon('next', 'tut-cv'));
    first.addEventListener('click', () => go(items, 0));
    const tiles = el('div', 'tut-tiles', box);
    const tile = (ic, name, n, chapter) => {
      const t = btn3('tut-tile', tiles);
      t.dataset.chapter = chapter;
      t.appendChild(huIcon(ic, 'tut-tile-ic'));
      el('span', 'tut-tile-name', t, name);
      el('span', 'tut-tile-n', t, lessons(n));
      t.addEventListener('click', () => {
        if (pane) { const c = chapter === '*' ? items[0] : items.find(e => e.group === chapter); if (c) hu.lesson = c.file; }   // its first lesson in the pane
        hu.chapter = chapter; redraw();
        const b = box.querySelector('.tut-cback');   // the focus goes to the chapter's back button, as a new page's first control
        if (b) try { b.focus({ preventScroll: true }); } catch (_) {}
      });
    };
    GROUPS.forEach(name => { const n = items.filter(e => e.group === name).length; if (n) tile(name, name, n, name); });
    tile('all', 'All lessons', items.length, '*');
    return done(true);
  }
  /* a window crossing 700 px or 1100 px with the tab on screen draws the tab again, so a phone's width gets HU3's column, a
     computer's from 1100 px the column and the pane, and the widths between today's cards; with the look off it does nothing */
  try {
    const refit = () => {
      if (reader && reader.classList.contains('tut-hb3') && !hb3On()) close();   // #1255 HB3: the sheet is a phone's; a wider window puts it away
      if (!(FM.newLook && FM.newLook.on && FM.newLook.on()) || !(FM.home && FM.home.isOpen && FM.home.isOpen() && FM.home.showTab)) return;
      if (document.querySelector('#home-screen .hm-grid > :is(.tut-hu3, .tut-card, .tut-section)')) FM.home.showTab('tutorials');
    };
    [HU3_MQ, HU3_PC].forEach(q => {
      const mq = window.matchMedia && matchMedia(q);
      if (mq) { if (mq.addEventListener) mq.addEventListener('change', refit); else if (mq.addListener) mq.addListener(refit); }
    });
  } catch (_) {}

  /* THE READER — one lesson over Home, Previous and Next within the same editor's lessons. It lives inside
     #home-screen, so it goes when Home goes; Home's render() closes it on any other tab. */
  let reader = null, scrim = null;
  function close() {
    unpane();   // #1291: Home left the tab (render emptied the grid first), so a pane's lesson stops following
    if (!reader) return;
    unread();
    reader.remove();
    reader = null;
    if (scrim) { scrim.remove(); scrim = null; }
    document.removeEventListener('keydown', onKey, true);
  }
  /* #1255 HB3 (his pick, 24 Nov about 12:33: "Just go with HB3 for now."): under the new look on a phone (up to 700 px) the
     reader is a tall sheet from the bottom over the Tutorials tab (home2/HB3-dark-phone, home2/HB-REC-light-phone): a scrim
     behind it, the phone's handle, a back button pointing down, the lesson, then Previous and Next pinned at its foot, Next with
     the next lesson's title under it. It rises in and slides away down; with less motion asked for, a fade
     (tools/look/layout/home-tutorials.css). With the look off, and in a wider window, the reader is today's. */
  function hb3On() { return !!(FM.newLook && FM.newLook.on && FM.newLook.on()) && !!(window.matchMedia && matchMedia(HU3_MQ).matches); }
  /* the back button, the scrim and Escape: the sheet slides away before it goes; today's reader goes at once (close) */
  function dismiss() {
    const r = reader, s = scrim;
    if (!r || !r.classList.contains('tut-hb3')) { close(); return; }
    unread();
    reader = null; scrim = null;
    document.removeEventListener('keydown', onKey, true);
    r.inert = true;
    r.classList.remove('tut-reader');   // gone at once for anything that looks for the reader; .tut-hb3 holds the sheet to its end
    r.classList.add('tut-leave');
    if (s) s.classList.add('tut-leave');
    let gone = false;
    const end = () => { if (gone) return; gone = true; r.remove(); if (s) s.remove(); };
    r.addEventListener('animationend', e => { if (e.target === r) end(); });
    setTimeout(end, 400);   // a sheet with no animation to end (one left before it was drawn) still goes
  }
  function onKey(e) { if (e.key === 'Escape' && reader) { e.stopPropagation(); dismiss(); } }

  function chevron(parent) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M15 5l-7 7 7 7');
    s.appendChild(p);
    parent.appendChild(s);
  }

  function open(items, i) {
    const it = items && items[i];
    if (!it) return;
    const host = document.getElementById('home-screen') || document.body;
    const again = !!reader, sheet = hb3On();
    close();
    if (sheet) {   // #1255 HB3: the scrim over the tab, under the sheet; a tap on it puts the sheet away
      scrim = el('div', 'tut-scrim' + (again ? '' : ' tut-arrive'), host);
      scrim.setAttribute('aria-hidden', 'true');
      scrim.addEventListener('click', dismiss);
    }
    reader = el('div', 'tut-reader' + (sheet ? ' tut-hb3' : '') + (again ? '' : ' tut-arrive'), host);
    reader.setAttribute('role', 'dialog');
    if (sheet) reader.setAttribute('aria-modal', 'true');
    reader.setAttribute('aria-label', it.title);
    reader.dataset.tut = it.file;
    if (sheet) el('span', 'tut-grab', reader).setAttribute('aria-hidden', 'true');
    const bar = el('div', 'tut-bar', reader);
    const back = el('button', 'tut-back', bar);
    back.type = 'button';
    back.setAttribute('aria-label', 'Back to the tutorials');
    if (sheet) back.appendChild(huIcon('down', 'tut-down-ic')); else chevron(back);
    const mode = MODES.find(m => m[0] === (it.mode || 'full'));
    el('div', 'tut-where', bar, (mode ? mode[1] : '') + ' · ' + (i + 1) + ' of ' + items.length);
    const scroll = el('div', 'tut-scroll', reader);
    const body = el('article', 'tut-article', scroll);
    el('p', 'tut-intro', body, 'Loading…');
    const pn = el('div', 'tut-pn', reader);
    let pv, nx;
    if (sheet) {   // #1255 HB3: the board's arrows beside the words, and the next lesson's title under Next
      pv = el('button', 'tut-btn tut-prev', pn);
      nx = el('button', 'tut-btn tut-next', pn);
      const pl = el('span', 'tut-bl', pv), nl = el('span', 'tut-bl', nx);
      pl.appendChild(huIcon('back', 'tut-bl-ic')); el('span', '', pl, 'Previous');
      el('span', '', nl, 'Next'); nl.appendChild(huIcon('next', 'tut-bl-ic'));
      if (items[i + 1]) el('small', 'tut-nx-t', nx, items[i + 1].title);
    } else {
      pv = el('button', 'tut-btn tut-prev', pn, '‹ Previous');
      nx = el('button', 'tut-btn tut-next', pn, 'Next ›');
    }
    pv.type = nx.type = 'button';
    pv.disabled = i === 0;
    nx.disabled = i === items.length - 1;
    pv.addEventListener('click', () => open(items, i - 1));
    nx.addEventListener('click', () => open(items, i + 1));
    back.addEventListener('click', dismiss);
    document.addEventListener('keydown', onKey, true);
    const mine = reader;
    load(it.file).then(src => { if (reader === mine) readerOff = drawn(src, body, scroll, () => reader === mine); })
      .catch(() => { if (reader === mine) { body.textContent = ''; el('p', 'tut-intro', body, 'Couldn’t load this tutorial. Check your connection.'); } });
    try { back.focus({ preventScroll: true }); } catch (_) {}
  }

  /* #1255 HF4 (home3/HF4r-*, his first run): the lesson card on Projects with no project yet (js/home.js firstRun) opens lesson 1
     of the Full editor, his words: "you click on that and it takes you to that tutorial. And then once you beat that tutorial, it
     will take you to the next one". It opens on the Tutorials tab, as a lesson does from there: on a computer from 1100 px under the
     look in HU3's pane, everywhere else in the reader (on a phone under the look the HB3 sheet), whose Next walks on to lesson 2.
     Resolves true once the lesson is asked for, false when there is none to open. */
  function startFirst() {
    return list().then(all => {
      const items = all.filter(e => (e.mode || 'full') === 'full');
      if (!items.length) return false;
      hu.mode = 'full'; hu.chapter = null; hu.lesson = items[0].file;
      if (FM.home && FM.home.showTab) FM.home.showTab('tutorials');
      if (!(hu3On() && hu3Pc())) open(items, 0);
      return true;
    });
  }

  FM.tutorials = { render: render, clean: clean, list: list, load: load, fill: fill, open: open, close: close, isOpen: () => !!reader, startFirst: startFirst,
    _hu3: hu };   // #1255 HU3 suite seam: the editor chosen and the chapter open, so a test can put them back
  FM.tutorials._lookSteps = lookSteps;   // #1291 suite seam: a lesson as the look and this device draw it, or as DEV forces it
  /* #1291 round 3: what this device's input can do, { point, hold } (lookSteps, above). The ONE place it is read, so the suite
     stands in for it as it does for kit.phone; a reading of the real media queries needs a real mouse or real touch emulation. */
  FM.tutorials.input = input;
})(window.FM);
