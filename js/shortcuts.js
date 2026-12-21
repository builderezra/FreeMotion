/* FreeMotion — Keyboard shortcuts help overlay (toggle with ? or the top-bar button). */
window.FM = window.FM || {};
(function (FM) {
  'use strict';
  /* ═══ THE ADD-MENU KEYS ARE READ FROM THE ADD MENU, NOT TYPED HERE (queue 690) ═════════════════════════════
   * These two rows were typed out by hand and the Add menu moved on without them: Elements went to the front
   * of the tabs and Captions joined the instant tools, and the sheet went on saying 1 opens Shape, 4 opens
   * Object/Element, ⇧2 adds Sketching and ⇧3 Custom shape. The keys really did Elements · Shape · Media ·
   * Audio · Template and Text · Captions · Sketching · Custom shape — so he pressed ⇧2 to draw, as the
   * sheet told him, and got a Captions track with two placeholder captions and the text editor open.
   * Now each row is written from the SAME lists the keys index (js/app.js's Digit branch → FM.addMenu.openTab
   * with TAB_KEYS[n - 1], and FM.addMenu.instant(n - 1)), at the moment the sheet is built, so the next reorder
   * or rename of a tab or a tool cannot leave it behind. Capped at what that branch takes: 1–5 for the tabs
   * (with nothing selected) and ⇧1–4 for the tools. The typed text is only a fallback for a build where
   * addmenu.js is missing, and says what the keys do today. */
  const ADD_TABS_ROW = ['1 to 5', 'Nothing selected: Add menu → Elements · Shape · Media · Audio · Template'];
  const ADD_INSTANT_ROW = ['⇧ 1 / 2 / 3 / 4', 'Add Text · Captions · Sketching · Custom shape'];
  function addMenuRow(row) {
    if (row === ADD_TABS_ROW) {
      const labels = (FM._tabLabels ? FM._tabLabels() : []).slice(0, 5);
      return labels.length ? ['1 to ' + labels.length, 'Nothing selected: Add menu → ' + labels.join(' · ')] : row;
    }
    if (row === ADD_INSTANT_ROW) {
      const labels = (FM._instantLabels ? FM._instantLabels() : []).slice(0, 4);
      return labels.length ? ['⇧ ' + labels.map((l, i) => i + 1).join(' / '), 'Add ' + labels.join(' · ')] : row;
    }
    return row;
  }
  const SHORTCUTS = [
    ['Space', 'Play / pause'],
    ADD_TABS_ROW,      // 1 – 5 and ⇧ 1 – 4: written from the Add menu's own lists when the sheet is built — see addMenuRow()
    ADD_INSTANT_ROW,
    ['1 to 9', 'Layer selected: open that panel card'],
    ['← / →', 'Nudge selected layer  (Shift = 10px)'],
    ['↑ / ↓', 'Nudge selected layer vertically'],
    [', / .', 'Step one frame back / forward'],
    ['Home / End', 'Jump to start / end'],
    ['⇧ + Home / End', 'Send the add marker to the top / bottom'],
    ['[ / ]', 'Set loop region in / out  (\\ clears)'],
    ['M', 'Add a benchmark at the playhead'],   // #1389 (8): the app's own word for it (the M key's toast says Benchmark added)
    ['+ / −', 'Zoom timeline in / out'],
    ['A', 'Cut away the left of the clip at the playhead · off the clip: bring it left to the playhead'],
    ['S', 'Split clip at playhead · off the clip: extend it to the playhead'],
    ['D', 'Cut away the right of the clip at the playhead · off the clip: bring it right to the playhead'],
    ['Delete / Backspace', 'Delete selected layer'],
    ['⌘/Ctrl + D', 'Duplicate selected layer'],
    ['⌘/Ctrl + C / V', 'Copy / paste layer(s)'],
    ['⌘/Ctrl + A', 'Select all layers'],
    ['⌘/Ctrl + Z', 'Undo'],
    ['⌘/Ctrl + ⇧ + Z', 'Redo'],
    ['⌘/Ctrl + Y', 'Redo'],
    ['Tab / ⇧Tab', 'Select next / previous layer'],
    ['Esc', 'Go back a page (sub-menu → grid → deselect)'],
    ['?', 'Show / hide this help'],
  ];
  // Mouse / stage interactions — the powerful bits that aren't obvious from the UI.
  const TIPS = [
    ['Right-click timeline', 'Add camera, adjustment layer, controller, or sample'],
    ['Select camera, drag', 'Pan the whole scene'],
    ['Select camera, scroll', 'Zoom around the cursor'],
    ['Drag layer / handles', 'Move, or scale & rotate from the corners'],
    ['Effects panel', 'Add · animate ◆ · toggle · reorder · swipe-left to delete'],
    ['Click off the panel (PC)', 'Step back / close the open menu'],
    ['Double-click clip', 'Open it in the inspector'],
  ];
  let overlay;
  function section(card, title, pairs, keyClass) {
    const lbl = document.createElement('div'); lbl.className = 'shortcuts-sub'; lbl.textContent = title; card.appendChild(lbl);
    const list = document.createElement('div'); list.className = 'shortcuts-list';
    pairs.forEach(pair => {
      const row = document.createElement('div'); row.className = 'shortcut-row';
      const key = document.createElement('span'); key.className = keyClass; key.textContent = pair[0];
      const desc = document.createElement('span'); desc.className = 'shortcut-desc'; desc.textContent = pair[1];
      row.append(key, desc); list.appendChild(row);
    });
    card.appendChild(list);
  }
  function build() {
    overlay = document.createElement('div'); overlay.id = 'shortcuts-overlay'; overlay.className = 'hidden';
    const card = document.createElement('div'); card.className = 'shortcuts-card';
    const h = document.createElement('div'); h.className = 'shortcuts-title'; h.textContent = 'Shortcuts / tips';
    card.appendChild(h);
    /* ONLY THE SHORTCUTS SCROLL (queue 372 clause 2). Ezra: "when you swipe down the menu it should only
       swipe the shortcuts not the close and tutorials buttons like it does now when you reach the bottom
       of the scroll."
       The card itself used to be the scroller with the footer sticky inside it — and sticky at
       `bottom: -22px`, a NEGATIVE offset, which is precisely why the buttons drift out of view exactly
       at the end of the scroll and nowhere else. A sticky footer inside the scroller can only ever
       approximate a pinned one; a footer that is a SIBLING of the scroller cannot move at all. */
    const scroll = document.createElement('div'); scroll.className = 'shortcuts-scroll';
    /* An inner wrapper (queue 927): BIG on PC flows the whole list down two columns, and columns need a box whose
       height follows its content — on the fixed-height scroller itself they would spill sideways instead. */
    const cols = document.createElement('div'); cols.className = 'shortcuts-cols';
    section(cols, 'Keyboard', SHORTCUTS.map(addMenuRow), 'shortcut-key');
    section(cols, 'Mouse / stage', TIPS, 'shortcut-key wide');
    scroll.appendChild(cols);
    card.appendChild(scroll);
    /* A WAY OUT TO THE TUTORIALS (queue 274). Ezra: "At the bottom of the keyboard shortcuts menu when
       you press the ? Icon it should show a button that takes you straight to the tutorial section and
       it should also the button should just say like tutorials here or whatever and then you click on
       it and it takes you to tutorials."
       This sheet is where someone lands when they are stuck, and until now the only thing it offered
       them was a list of shortcuts and a Close. The tutorials live on the home screen behind a tab, so
       getting there meant leaving the project by hand and knowing which tab to press.
       It reuses the tab button rather than reaching into home's state: the click handler on .hm-tab is
       the ONE thing that switches tab and re-renders, so pressing it is the same route a finger takes
       and there is no second path to keep in step. */
    const row = document.createElement('div'); row.className = 'shortcuts-foot';
    const tut = document.createElement('button'); tut.className = 'btn shortcuts-tut'; tut.type = 'button';
    tut.textContent = 'Tutorials';
    tut.addEventListener('click', () => {
      FM.shortcuts.hide({ now: true });   // Home is about to cover the ? — nothing to fold into
      // #1385 KB1: opened over Settings, Settings goes too, or it would stand over the Tutorials tab he asked for
      if (FM.settings && FM.settings.isOpen && FM.settings.isOpen()) FM.settings.close({ handBack: false });
      if (FM.home && FM.home.open) FM.home.open();
      /* AFTER open(), and on a TIMER rather than rAF. Two separate reasons, both load-bearing:
         · open() sets its tab back to 'projects' itself and then renders, so switching before it runs
           is simply overwritten;
         · requestAnimationFrame does not fire in a hidden or backgrounded tab. The first cut of this
           used rAF and the button silently did nothing — home opened on Projects — which is the same
           trap tests/tests.js already records for its own waits ("rAF is throttled and a promise
           waiting on it never settles"). A timer runs either way. */
      setTimeout(() => {
        const b = document.querySelector('#home-screen .hm-tab[data-tab="tutorials"]');
        if (b) b.click();
      }, 0);
    });
    const close = document.createElement('button'); close.className = 'btn'; close.textContent = 'Close';
    close.addEventListener('click', () => FM.shortcuts.hide());
    row.append(tut, close);
    card.appendChild(row);
    overlay.appendChild(card);
    /* A TAP OUTSIDE CLOSES IT ON CLICK, NOT ON POINTERDOWN (queue 690) — the rule js/ask.js already wrote
       down for its own scrim. Hiding on the finger going down hands the rest of that tap to whatever was
       under the sheet: its click is hit-tested after the backdrop has gone. Measured with a real finger on
       the phone: with a layer selected, a tap on the top bar to get rid of this sheet pressed the BIN under
       it and the layer was gone; and a second tap on ? — his #762, "tap it again it should close it not
       open it again" — closed the sheet on the way down and opened it again on the way up. PC never showed
       it because popFrom lifts the ? above the backdrop there; on the phone nothing is lifted.
       On click the whole tap has landed here and is spent. And only when the press STARTED on the backdrop,
       so a drag that begins on the card and lets go outside it is not a request to close. */
    let downOnOverlay = false;
    overlay.addEventListener('pointerdown', (e) => { downOnOverlay = e.target === overlay; });
    overlay.addEventListener('click', (e) => { if (e.target === overlay && downOnOverlay) FM.shortcuts.hide(); downOnOverlay = false; });
    document.body.appendChild(overlay);
    /* SMALL OR BIG (queue 927). Built once, like the card: the overlay lives for the session and is only shown and
       hidden, so the size is re-read on every show (sync) rather than on build. */
    if (FM.panelSize) sizer = FM.panelSize.attach(card, { key: 'shortcuts', name: 'Shortcuts', button: helpButton, parts: () => [scroll, row] });
  }
  let sizer = null, folding = null;
  /* #1385 KB1: Home, or Settings, which the sheet now opens over (Settings › Keyboard shortcuts), stands over the editor's ?:
     from either the sheet is centred, as from Home since #912. Which list it shows is wideSync's: today's only over Home */
  function overPanel() {
    return !!((FM.home && FM.home.isOpen && FM.home.isOpen()) || (FM.settings && FM.settings.isOpen && FM.settings.isOpen()));
  }
  /* The ? that is on screen — the PC transport row's or the phone top bar's — and none from Home, where the
     editor's ? is buried (#912): the fold (#927) must land on a button he can see. */
  function helpButton() {
    if (overPanel()) return null;
    const phone = window.matchMedia('(max-width: 700px)').matches;   // the phone bar's first — see notesButton in js/notepad.js
    for (const id of (phone ? ['m-help', 'btn-help'] : ['btn-help', 'm-help'])) {
      const b = document.getElementById(id);
      if (b && b.getBoundingClientRect().width > 0) return b;
    }
    return null;
  }
  /* POP OUT OF THE ? BUTTON (queue 548). The card opened dead centre at 500,63 with no animation;
     his ask is that each of the four transport menus comes out of its own button with a comic tail
     back to it. Placement lives in js/popfrom.js so all four share one rule.
     `popCleanup` is not optional: popFrom sets `position: fixed` on the card and lifts the button
     above the scrim, and both have to come off on close or the next open measures the old placement. */
  let popCleanup = null;
  /* …BUT NOT FROM THE HOME SCREEN (#912). Settings › Keyboard shortcuts opens this sheet over Home, where
     the editor's ? is not on screen — yet it still has a box, so popFrom anchored to it, lifted it above
     the scrim (measured z-index 3101), and a stray ? floated over Home at 1280 with the card's tail
     pointing at it. From Home the card centres, the same as it always has on a phone. */
  function popOpen() {
    if (popCleanup) { popCleanup(); popCleanup = null; }
    if (overPanel()) return;   // #1385 KB1: over Settings too
    const card = overlay && overlay.querySelector('.shortcuts-card');
    const btn = document.getElementById('btn-help');
    /* NOT FROM HOME (#912). Home → Settings → Keyboard shortcuts opens this too, and the editor's ? is
       under the home screen there — still laid out, so popFrom measured it and lifted a lone ? and a
       comic tail over Home, pointing at nothing. From Home the card pops centred instead (styles.css). */
    const onHome = overPanel();
    if (card && btn && FM.popFrom && !onHome) popCleanup = FM.popFrom(card, btn);
  }
  function popShut() { if (popCleanup) { popCleanup(); popCleanup = null; } }

  /* ═══ #1255 FK2: ON A COMPUTER, UNDER THE NEW LOOK, A WIDE SHEET HANGING FROM THE ? ════════════════════════════════
   * His pick (1255-PICKS.md 3.3, FINAL; boards editor2/FK2-dark-desk and FK-REC-{dark,light}-desk): the same 25 keys and
   * 7 mouse tips, regrouped into three headed key columns beside the tips, each key in its own cap, with Tutorials and
   * Close up beside the title. It still hangs from the ? on its pointer. His #927 grip, the eight edges and the BIG size he
   * can leave it in all stay (js/panelsize.js): the board draws none of them, so the sheet works round them.
   * Only in the Full editor with the look on (FM._fullLook, js/inspector.js), opened from the editor on a computer:
   * tools/look/layout/shortcuts.css draws it (four columns from 1100 px wide, two from 701, #1301) and the grid is `hidden`
   * until it does, so with the look
   * off, in the other editor, from Home and on a phone the sheet is today's list, untouched. The grid is made again at
   * every open from the same rows today's list is made from (addMenuRow), so the Add menu's keys stay true (queue 690). */
  const WIDE_COLS = [
    ['Play and move around', [0, 6, 7, 9, 10, 11, 23, 24]],
    ['Layers and clips', [3, 4, 5, 12, 13, 14, 15, 22]],
    ['Add, copy and undo', [1, 2, 8, 16, 17, 18, 19, 20, 21]],
  ];
  const WIDE_JOIN = { '/': true, '+': true, to: true };   // to: the digits' '1 to 9' (#1304)
  /* A row's keys as caps and the joiners between them: '⌘/Ctrl + ⇧ + Z' is ⌘/Ctrl, +, ⇧, +, Z. A joiner only stands
     between two keys, so '+ / −' is the + key, /, the − key. #1386 KB1: the Add menu's tools ('⇧ 1 / 2 / 3 / 4') are drawn as
     every other row is, ⇧, 1, /, 2, /, 3, /, 4: his report overrules the board's ⇧ 1 2 3 4, which read as one chord. */
  function wideCaps(keys) {
    const t = String(keys || '').trim().split(/\s+/).filter(Boolean);
    const out = [];
    t.forEach((s, i) => {
      const prev = out[out.length - 1];
      if (WIDE_JOIN[s] && prev && prev.cap && i < t.length - 1) out.push({ join: s });
      else out.push({ cap: s });
    });
    return out;
  }
  function wideEl(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function wideRow(pair) {
    const row = wideEl('div', 'sc-row');
    const keys = wideEl('span', 'sc-keys');
    const parts = wideCaps(pair[0]);
    parts.forEach(p => keys.appendChild(p.cap ? wideEl('kbd', 'sc-cap', p.cap) : wideEl('span', 'sc-join', p.join)));
    /* #1386 KB1: one key, then digits joined by / (the Add menu's tools, ⇧ 1 / 2 / 3 / 4) is marked, so shortcuts.css keeps the row as wide
       as it was before its joiners were drawn: the column's key track is fitted to it, and every row's words would move with it */
    if (parts.length > 3 && parts.slice(1).every((p, i) => (i % 2 ? p.join === '/' : /^\d$/.test(p.cap || '')))) keys.classList.add('sc-keys-list');
    row.append(keys, wideEl('span', 'sc-desc', pair[1]));
    return row;
  }
  function wideGrid() {
    const g = wideEl('div', 'sc-grid');
    g.hidden = true;   // shortcuts.css draws it; with no rule for it, it is not there
    /* #1301: two pairs, the first two key columns and the last with the tips. From 1100 px wide they are no boxes and the four
       columns stand side by side as the board draws them; from 701 to 1099 each pair is one of the sheet's two columns. */
    const pairs = [wideEl('div', 'sc-pair sc-pair-0'), wideEl('div', 'sc-pair sc-pair-1')];
    g.append(wideEl('div', 'sc-over sc-over-keys', 'Keyboard'), pairs[0], pairs[1]);
    const rows = SHORTCUTS.map(addMenuRow), placed = {};
    WIDE_COLS.forEach(c => c[1].forEach(i => { placed[i] = true; }));
    const spare = rows.map((r, i) => i).filter(i => !placed[i]);   // a row added to the list later joins the last column, never lost
    WIDE_COLS.forEach((c, n) => {
      const col = wideEl('div', 'sc-col sc-col-' + n);
      col.appendChild(wideEl('div', 'sc-head', c[0]));
      c[1].concat(n === WIDE_COLS.length - 1 ? spare : []).forEach(i => { if (rows[i]) col.appendChild(wideRow(rows[i])); });
      pairs[n < 2 ? 0 : 1].appendChild(col);
    });
    const tips = wideEl('div', 'sc-tips');
    const blank = wideEl('div', 'sc-head');
    blank.setAttribute('aria-hidden', 'true');
    tips.appendChild(blank);
    TIPS.forEach(t => {
      const tip = wideEl('div', 'sc-tip');
      tip.append(wideEl('span', 'sc-tip-k', t[0]), wideEl('span', 'sc-tip-d', t[1]));
      tips.appendChild(tip);
    });
    pairs[1].append(wideEl('div', 'sc-over sc-over-tips', 'Mouse / stage'), tips);
    return g;
  }
  /* Before the sheet is placed, so popFrom measures the size it will have. */
  function wideSync() {
    const card = overlay && overlay.querySelector('.shortcuts-card');
    const scroll = card && card.querySelector('.shortcuts-scroll');
    if (!card || !scroll) return;
    /* #1385 KB1, its review: only HOME gives today's list (#912), never Settings. Over Settings opened from the editor the look's
       wide grid stays, as before the sheet opened over Settings (FK2, his pick); it is centred there (popOpen), the ? being under it */
    const onHome = !!(FM.home && FM.home.isOpen && FM.home.isOpen());
    const want = !onHome && !!(FM._fullLook && FM._fullLook()) && window.matchMedia('(min-width: 701px)').matches;
    scroll.querySelectorAll(':scope > .sc-grid').forEach(g => g.remove());
    card.classList.toggle('sc-wide', want);
    if (want) scroll.appendChild(wideGrid());
  }
  /* The board's pointer (D1) in place of the comic tail: popFrom keeps placing the tail under the ?, this only draws it.
     The drawing is display="none" until shortcuts.css draws it, so a tail the look is not drawing is today's. */
  const WIDE_TAIL = '<svg viewBox="0 0 12 9" display="none" aria-hidden="true" focusable="false"><path class="sc-tail-fill" d="M0 9V7.5L4.6 2.1Q6 .4 7.4 2.1L12 7.5V9z"/><path class="sc-tail-line" d="M0 7.5 4.6 2.1Q6 .4 7.4 2.1L12 7.5"/></svg>';
  function wideTail() {
    const card = overlay && overlay.querySelector('.shortcuts-card');
    const tail = card && card.classList.contains('sc-wide') ? card._popTail : null;
    if (!tail || tail.classList.contains('sc-tail')) return;
    tail.classList.add('sc-tail');
    tail.innerHTML = WIDE_TAIL;   // fixed markup, no project or user text in it
  }

  /* CLOSING WHILE BIG FOLDS INTO THE ? (queue 927 clause 8). It counts as closed from the first frame — isOpen()
     is false and a second ? opens it again at once — and is hidden when the fold lands. */
  function shut(now) {
    if (!overlay) return;
    if (folding) { if (now) folding.finish(); return; }
    if (!now && sizer && sizer.isBig() && !overlay.classList.contains('hidden')) {
      overlay.classList.add('pb-closing');
      folding = sizer.fold(() => {
        folding = null;
        overlay.classList.remove('pb-closing');
        overlay.classList.add('hidden');
        popShut();
      });
      return;
    }
    overlay.classList.add('hidden');
    popShut();
  }
  function open() {
    if (!overlay) build();
    if (folding) folding.finish();   // opened again mid-fold: end the fold, then open as normal
    wideSync();                      // #1255 FK2: the wide sheet or today's list, before anything measures the card
    overlay.classList.remove('hidden');
    if (sizer) sizer.sync();         // before popOpen, so a panel he left big opens big and centred
    popOpen();
    wideTail();                      // #1255 FK2: the board's pointer on the tail popFrom just made
    if (sizer) sizer.refresh();
  }

  FM.shortcuts = {
    isOpen() { return !!overlay && !overlay.classList.contains('hidden') && !overlay.classList.contains('pb-closing'); },
    toggle() { if (FM.shortcuts.isOpen()) shut(false); else open(); },
    show() { open(); },
    hide(o) { shut(!!(o && o.now)); },
  };
})(window.FM);
