/* FreeMotion — Right-click context menu. FM.contextMenu.show(x, y, items[, { right, above }]) — right/above anchor it to a button;
   from (the button's rect) and opener (the button) hang it from that button on a pointer, under the new look only (#1255 D1),
   up opens that one above its button when it fits there, and fit makes it exactly as wide as that box (#1255 AUD3). */
window.FM = window.FM || {};
(function (FM) {
  'use strict';
  let menu;
  // One tap on a trigger produces TWO events: pointerdown, then click. The pointerdown lands outside
  // the open menu and closes it; the click then runs the trigger's own handler, which calls show()
  // and opens it straight back up. Ezra: "tapping on it again should close it, currently it just
  // infinitely reopens." Fixed here rather than in every trigger, because there are a dozen of them
  // and the next one added would have the bug again.
  // The trick is telling "tapped the SAME trigger" (→ toggle shut) from "tapped a DIFFERENT trigger
  // while a menu was open" (→ close the old one, open the new one). Both look identical from inside
  // show(). So: remember which element dismissed the menu, and capture the element being clicked in
  // a CAPTURE-phase listener — capture runs before the trigger's own bubble-phase handler, so by the
  // time show() is called we already know what was clicked, without asking every call site to pass it.
  // The comparison that matters is "is the thing I am clicking now the same thing that OPENED the
  // menu I just closed?" — not "did the same element close it and click it", which is true of every
  // tap ever and made a second trigger swallow its own menu.
  let openedBy = null;            // element whose click opened the menu currently showing
  let closedOpener = null;        // what openedBy was at the moment an outside press closed it
  let lastClick = { t: 0, el: null };
  let returnFocus = null;
  let insidePointerUntil = 0;
  let opener = null;              // #1255 D1: the button an open pointer menu hangs from (it keeps a chip while the menu is up)
  /* #1255 S3 (1255-PICKS.md 3.2, the Layer menu row: "D1 Pointer with the S3 Scrub row for the layer colour (all colours in one
     slider groove; slide, and the one under grows); haptic ticks when FreeMotion runs as an app"; his words, 24 Nov about 12:47:
     "I actually do like the idea of the scrub row for changing the colors of a layer ... it could also add vibrations when it's
     an app, and it will be very satisfying."; boards menus/S3-layer-{dark,light}-phone). In a menu that hangs from its button
     under the new look (D1), the quick-colour strip becomes one groove: No colour, then every colour, a cell each. A finger
     slides along it and a loupe over the groove shows the colour under it, large (a tick from the phone's motor on each new
     colour where the browser has one); letting go picks it, a tap picks the one tapped, and the arrow keys move along it with
     Enter to pick. It calls the item's own onPick, as today's dots do, so the two can never set different things. With the
     look off, or in a menu that does not hang from a button, today's strip is drawn. */
  function scrubRow(it) {
    const cells = [null].concat(it.swatches);
    const wrap = document.createElement('div'); wrap.className = 'ctx-scrub-wrap';
    if (it.swatchLabel) { const lb = document.createElement('div'); lb.className = 'ctx-swatch-label'; lb.textContent = it.swatchLabel; wrap.appendChild(lb); }
    const row = document.createElement('div'); row.className = 'ctx-scrub'; row.tabIndex = 0;
    row.setAttribute('role', 'slider'); row.setAttribute('aria-label', it.swatchLabel || 'Colours');
    row.setAttribute('aria-valuemin', '0'); row.setAttribute('aria-valuemax', String(cells.length - 1));
    const groove = document.createElement('i'); groove.className = 'ctx-scrub-groove'; row.appendChild(groove);
    const dots = document.createElement('div'); dots.className = 'ctx-scrub-dots'; dots.setAttribute('aria-hidden', 'true');
    cells.forEach(hex => {
      const cell = document.createElement('span'); cell.className = 'ctx-scrub-cell';
      const dot = document.createElement('i'); dot.className = 'ctx-scrub-dot' + (hex ? '' : ' none');
      if (hex) dot.style.background = hex;
      cell.appendChild(dot); dots.appendChild(cell);
    });
    row.appendChild(dots);
    const loupe = document.createElement('span'); loupe.className = 'ctx-scrub-loupe'; loupe.setAttribute('aria-hidden', 'true');
    const big = document.createElement('span'); big.className = 'ctx-scrub-big'; loupe.appendChild(big);
    row.appendChild(loupe);
    wrap.appendChild(row);
    const lower = it.swatches.map(s => String(s).toLowerCase());
    const cur = it.current ? lower.indexOf(String(it.current).toLowerCase()) : -1;
    let at = it.current ? (cur >= 0 ? cur + 1 : -1) : 0;   // -1: a colour of its own that is not in the row, so no cell is its
    function place(i, buzz) {
      const was = at; at = i;
      row.setAttribute('aria-valuenow', String(i)); row.setAttribute('aria-valuetext', cells[i] || 'No colour');
      loupe.style.left = 'calc(10px + (100% - 20px) * ' + ((i + 0.5) / cells.length).toFixed(5) + ')';   // #1380 (12): 10, the cells' own inset (menus.css .ctx-scrub-dots), so over the end cells the loupe stands inside the groove
      big.className = 'ctx-scrub-big' + (cells[i] ? '' : ' none');
      big.style.background = cells[i] || '';
      loupe.classList.add('on');
      if (buzz && was !== i && navigator.vibrate) { try { navigator.vibrate(4); } catch (e) {} }
    }
    function pick(i) { FM.contextMenu.hide(true); it.onPick(cells[i]); }
    const cellAt = ev => { const r = dots.getBoundingClientRect(); return Math.max(0, Math.min(cells.length - 1, Math.floor((ev.clientX - r.left) / (r.width / cells.length)))); };
    let down = false;
    row.addEventListener('pointerdown', ev => { down = true; ev.preventDefault(); try { row.setPointerCapture(ev.pointerId); } catch (e) {} place(cellAt(ev), true); });
    row.addEventListener('pointermove', ev => { if (down) { const i = cellAt(ev); if (i !== at) place(i, true); } });
    row.addEventListener('pointerup', ev => { if (!down) return; down = false; const i = cellAt(ev); place(i, false); pick(i); });
    row.addEventListener('pointercancel', () => { down = false; });
    row.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); place(Math.max(0, Math.min(cells.length - 1, Math.max(at, 0) + (ev.key === 'ArrowRight' ? 1 : -1))), true); }
      else if ((ev.key === 'Enter' || ev.key === ' ') && at >= 0) { ev.preventDefault(); ev.stopPropagation(); pick(at); }
    });
    if (at >= 0) place(at, false);
    return wrap;
  }
  /* #1255 EM2 (his words on the EM sheet, 24 Nov: "the pen could definitely be different. The rest are fine"): the marks this menu
     typed are the sheet's drawings (FM.ICON, js/drawn-x.js). The three places that draw them are the Full editor's own: the layer
     colour strip's No fill, the split entry's arrow (Paste on timeline) and a chosen entry's tick, which only the Full editor's
     menus ask for (item.checked). The button keeps its title and its name. */
  function emMark(node, name) {
    const d = FM.drawnIcon ? FM.drawnIcon(name) : null;
    if (!d) return node;
    node.textContent = '';
    node.appendChild(d);
    node.setAttribute('data-em', name);
    return node;
  }
  function emTick(b) {
    const d = FM.drawnIcon ? FM.drawnIcon('check', 'ctx-tick') : null;
    if (!d) { b.insertBefore(document.createTextNode('✓ '), b.firstChild); return; }
    d.setAttribute('data-em', 'check');
    d.removeAttribute('aria-hidden'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', 'Chosen');   // the typed tick was read out; the drawing says it in a word
    if (b.hasAttribute('aria-label')) b.setAttribute('aria-label', 'Chosen, ' + b.getAttribute('aria-label'));
    const at = b.querySelector(':scope > .ctx-icon-label') || b;
    at.insertBefore(d, at.firstChild);
  }
  function focusTrigger(node) {
    if (!(node instanceof Element)) return null;
    const target = node.closest('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    return target && target.isConnected ? target : null;
  }
  function menuItems() {
    return Array.from(menu.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])'));
  }
  function focusItem(item) {
    if (!item) return;
    menuItems().forEach(n => { n.tabIndex = n === item ? 0 : -1; });
    item.focus({ preventScroll: true });
  }
  function sameTriggerAsLastOpen() {
    if (!closedOpener || !lastClick.el) return false;
    // 400ms, not 60: a trigger may do real work before it calls show() — the parent picker builds a
    // thumbnail for every layer first — and a tight window made that menu un-toggleable.
    if (performance.now() - lastClick.t > 400) return false;   // a later, unrelated click
    const a = closedOpener, b = lastClick.el;
    return a === b || (a.contains && a.contains(b)) || (b.contains && b.contains(a));
  }
  // Registered at LOAD, not inside ensure(). ensure() first runs during the very click that opens the
  // first menu, by which point that click has already passed document's capture phase — so the first
  // trigger of the session was never recorded and its second tap re-opened instead of closing. The
  // toggle was correct from the second menu onwards, which is exactly the kind of off-by-one that
  // survives a casual test.
  document.addEventListener('pointerdown', (e) => {
    if (!menu || menu.contains(e.target)) return;
    // Only meaningful for the tap IMMEDIATELY after an open menu. Left set, a stale opener would
    // make a much later tap on that same button toggle a menu shut that was not even showing.
    closedOpener = menu.classList.contains('hidden') ? null : openedBy;
    FM.contextMenu.hide();
  });
  document.addEventListener('click', (e) => { lastClick = { t: performance.now(), el: e.target }; }, true);
  window.addEventListener('blur', () => FM.contextMenu.hide());
  window.addEventListener('resize', () => FM.contextMenu.hide());

  function ensure() {
    if (menu) return menu;
    menu = document.createElement('div'); menu.id = 'ctx-menu'; menu.className = 'hidden';
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Actions'); menu.tabIndex = -1;
    // A touch on a div menu item can move focus to the page before its click fires. Keep the
    // menu mounted for that gesture; the item's click closes it after running its action.
    menu.addEventListener('pointerdown', () => { insidePointerUntil = performance.now() + 500; });
    menu.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); FM.contextMenu.hide(true); return;
      }
      const items = menuItems();
      const current = e.target.closest('[role="menuitem"]');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault(); e.stopPropagation();
        const index = items.indexOf(current);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
          : e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
        focusItem(items[next]); return;
      }
      // Div/span menu items do not get the browser's native button keyboard click.
      if ((e.key === 'Enter' || e.key === ' ') && current && current.tagName !== 'BUTTON') {
        e.preventDefault(); e.stopPropagation(); current.click();
      }
    });
    menu.addEventListener('focusout', () => queueMicrotask(() => {
      if (menu && !menu.classList.contains('hidden') && !menu.contains(document.activeElement)
          && performance.now() >= insidePointerUntil) FM.contextMenu.hide();
    }));
    document.body.appendChild(menu);
    return menu;
  }
  FM.contextMenu = {
    show(x, y, items, opts) {
      ensure();
      // Second tap on the trigger that just closed this menu → leave it closed.
      if (sameTriggerAsLastOpen()) { closedOpener = null; openedBy = null; FM.contextMenu.hide(true); return; }
      closedOpener = null;
      // Whoever is being clicked right now owns this menu, so the NEXT tap on them closes it.
      openedBy = (performance.now() - lastClick.t < 400) ? lastClick.el : null;
      if (!menu.contains(document.activeElement)) returnFocus = focusTrigger(openedBy) || focusTrigger(document.activeElement);
      menu.innerHTML = '';
      /* #1255 D1 (his pick, 24 Nov: "D1 is good."): under the new look a menu opened FROM A BUTTON (the caller passes the button's
         rect as opts.from, and the button as opts.opener) is the polished menu and hangs from the button on a pointer, placed
         below. With the look off, or with no rect, none of it applies and the menu is today's. */
      const tipFrom = (opts && opts.from && document.documentElement.hasAttribute('data-ui')) ? opts.from : null;
      menu.classList.toggle('ctx-pt', !!tipFrom);
      /* #1255 AUD3, THE LOGGER'S CALL (11 Dec): opts.fit hangs such a menu exactly as wide as the box it comes from, its edges on the
         box's (Audio react's Target layer and Property: D1's 212 px menu stood 37 px wider than a phone's 175 px box). Set before
         anything is measured, and cleared for every other menu, which stays today's. */
      const fitW = (tipFrom && opts.fit) ? tipFrom.width : 0;
      menu.style.width = fitW ? fitW + 'px' : '';
      menu.style.minWidth = fitW ? '0px' : '';
      menu.classList.remove('ctx-tip');
      if (opener) { opener.classList.remove('ctx-opener'); opener = null; }
      if (tipFrom && opts.opener && opts.opener.classList) { opener = opts.opener; opener.classList.add('ctx-opener'); }
      items.forEach(it => {
        if (it.sep) { const s = document.createElement('div'); s.className = 'ctx-sep'; s.setAttribute('role', 'separator'); menu.appendChild(s); return; }
        // #1255 HP2: a head that says who the menu is for (built by its caller from text nodes); not an item, so never focused
        if (it.headEl) { it.headEl.setAttribute('role', 'none'); menu.appendChild(it.headEl); return; }
        if (it.swatches) {   // quick-colour strip (⋯ menu): ✕ clears, dots set a layer colour tag
          if (tipFrom) { menu.appendChild(scrubRow(it)); return; }   // #1255 S3: one groove to slide along, in a menu that hangs from its button
          if (it.swatchLabel) { const lb = document.createElement('div'); lb.className = 'ctx-swatch-label'; lb.textContent = it.swatchLabel; menu.appendChild(lb); }
          const row = document.createElement('div'); row.className = 'ctx-swatches'; row.setAttribute('role', 'group');
          row.setAttribute('aria-label', it.swatchLabel || 'Colours');
          const none = document.createElement('button'); none.className = 'ctx-swatch ctx-swatch-none'; none.textContent = '✕'; none.title = 'No fill';
          emMark(none, 'nofill');   // #1255 EM2: the EM sheet's No fill, a square struck through (only the Full editor's layer menu has this strip)
          none.setAttribute('role', 'menuitem'); none.setAttribute('aria-label', 'No fill'); none.tabIndex = -1;
          none.addEventListener('click', () => { FM.contextMenu.hide(true); it.onPick(null); });
          row.appendChild(none);
          it.swatches.forEach(hex => {
            const b = document.createElement('button'); b.className = 'ctx-swatch'; b.style.background = hex; b.title = hex;
            b.setAttribute('role', 'menuitem'); b.setAttribute('aria-label', hex); b.tabIndex = -1;
            b.addEventListener('click', () => { FM.contextMenu.hide(true); it.onPick(hex); });
            row.appendChild(b);
          });
          menu.appendChild(row); return;
        }
        const b = document.createElement('div'); b.className = 'ctx-item' + (it.danger ? ' danger' : '') + (it.disabled ? ' disabled' : '');
        if (it.arrow && !it.disabled) {
          // split button: the label runs the main action; the ▸ chevron runs arrowAction (which usually
          // opens a follow-up menu — it does its own show(), so we don't hide first)
          b.classList.add('ctx-split'); b.setAttribute('role', 'group'); b.setAttribute('aria-label', it.label);
          const lab = document.createElement('span'); lab.className = 'ctx-split-label'; lab.textContent = it.label;
          lab.setAttribute('role', 'menuitem'); lab.tabIndex = -1;
          lab.addEventListener('click', (e) => { e.stopPropagation(); FM.contextMenu.hide(true); it.action(); });
          const arr = document.createElement('button'); arr.className = 'ctx-split-arrow'; arr.type = 'button'; arr.textContent = '▸'; arr.title = it.arrowTitle || 'More…';
          emMark(arr, 'caretRight');   // #1255 EM2: the EM sheet's caret, turned to point on (only the Full editor's Paste on timeline is split)
          arr.setAttribute('role', 'menuitem'); arr.setAttribute('aria-label', it.arrowTitle || 'More ' + it.label); arr.tabIndex = -1;
          arr.addEventListener('click', (e) => { e.stopPropagation(); it.arrowAction(); });
          b.appendChild(lab); b.appendChild(arr);
        } else if (it.iconEl) {
          // item with a leading icon/thumbnail node (e.g. the Paste-Layer position picker shows each
          // layer's own thumbnail, matching the timeline row's left preview)
          b.classList.add('ctx-item-icon');
          b.appendChild(it.iconEl);
          const lab = document.createElement('span'); lab.className = 'ctx-icon-label'; lab.textContent = it.label;
          b.appendChild(lab);
          b.setAttribute('role', 'menuitem'); b.setAttribute('aria-label', it.label); b.tabIndex = -1;
          if (it.disabled) b.setAttribute('aria-disabled', 'true');
          if (!it.disabled) b.addEventListener('click', () => { FM.contextMenu.hide(true); it.action(); });
        } else {
          b.textContent = it.label;
          b.setAttribute('role', 'menuitem'); b.tabIndex = -1;
          if (it.disabled) b.setAttribute('aria-disabled', 'true');
          if (!it.disabled) b.addEventListener('click', () => { FM.contextMenu.hide(true); it.action(); });
        }
        if (it.checked) emTick(b);   // #1255 EM2: a chosen entry wears the drawn tick before its words
        menu.appendChild(b);
      });
      /* ⚠️ #864 — THE MENU IS A CHILD OF document.body, SO EVERY ONE OF THE LIGHT HOME'S 44 RULES
         MISSES IT. That is the whole bug Ezra photographed: a near-black slab with white text dropped
         on a white-to-mint Home screen. `html[data-home="light"]` is on the root and would match here
         too — but it must NOT, because the same #ctx-menu opens inside the editor, which is dark
         whatever the home is set to, and the home-light setting persists across the boundary.
         So the question the CSS has to be asked is not "is the light home switched on" but "is the
         light home ON SCREEN RIGHT NOW", and that is decided here, at open time, where the answer is
         knowable. A class rather than a `:has()` selector on purpose: a class is readable from a test
         in one line, and this is exactly the shape of thing that gets silently undone by a later
         refactor of the home screen's markup. */
      const home = document.getElementById('home-screen');
      const onLightHome = !!home && !home.classList.contains('hidden')
                       && document.documentElement.getAttribute('data-home') === 'light';
      menu.classList.toggle('ctx-light', onLightHome);
      /* ⚠️ MEASURED AT THE LEFT EDGE FIRST (#967 B4/B5 review). A fixed box is shrink-to-fit, so one placed at x takes at
         most `innerWidth − x`: opened from a button near the right edge, a menu of long items ("Editor — can change
         anything") WRAPPED every item onto two lines, measured that squeezed width, and the clamp below — which only acts
         when it hangs off the screen — found nothing to do, leaving it flush against the edge. At x = 0 nothing squeezes
         it, so `natW` below is the menu's own width and the clamp places it whole. */
      menu.style.left = '0px'; menu.style.top = y + 'px'; menu.classList.remove('hidden');
      /* ⚠️ THE HINGE CLASS COMES OFF BEFORE ANYTHING IS MEASURED, and this cost a real bug on the
         SECOND open. `fm-hinge-corner` is `animation-fill-mode: both`, so the moment the class is on,
         the element is already wearing the FROM frame — `rotateX(-78deg)` — and a rotated box measures
         about a fifth of its true height. Leaving last time's class on meant the clamp below asked "is
         104px tall going to fit?" and was told 22px, so it did not clamp, and a menu opened near the
         bottom of the phone hung off the screen. Measured: layout top 782 with height 104 on an 812
         viewport. The FIRST open was always fine, which is exactly what makes it the kind of bug that
         ships. */
      menu.classList.remove('ctx-hinge');
      const natW = menu.getBoundingClientRect().width;
      menu.style.left = x + 'px';
      let r = menu.getBoundingClientRect();
      /* ANCHORED UNDER A BUTTON, RIGHT EDGE TO RIGHT EDGE (queue 918.10 / 918.13). The callers that open
         a menu from a button used to GUESS its width — `r.right - 200` for Layer actions, `min(r.left,
         innerWidth - 210)` for Home's ⋯ — and the menu is only as wide as its longest item (min 152px).
         Measured at 1280: the Layer actions menu landed 49px left of its button, over the Back chevron;
         Home's ⋯ menu opened from the dot's LEFT edge and hung 106px past the card column at 1280 but
         sat right-aligned at 900. `opts.right` says where the right edge goes and the menu's own
         measured width does the rest — so it cannot drift from its button whatever it holds. */
      const alignR = !!opts && typeof opts.right === 'number' && isFinite(opts.right);
      if (alignR) { menu.style.left = Math.max(6, opts.right - natW) + 'px'; r = menu.getBoundingClientRect(); }
      /* Its OWN width decides (natW, above) — at x it may already have been squeezed to end exactly at the edge. */
      /* …and it is moved in when it would END inside the 6 px the clamp keeps, not only past the window (17 Dec, the logger's pictures
         of bugs1380: Title Case made the shape menu's longest line 6.5 px wider, and from the phone's ⋯ it ended 0.6 px from the edge
         at 390 and 440, where before it stood 7.1 px in). */
      const overR = r.left + natW > window.innerWidth - 6;
      if (overR) menu.style.left = Math.max(6, window.innerWidth - natW - 6) + 'px';   // see the hinge note below: measured BEFORE any transform
      r = menu.getBoundingClientRect();                                                 // …and its height once it has its width
      // Math.max(6,…): a menu TALLER than the viewport pushed top NEGATIVE, clipping its first items
      // off the top with no way to reach them — clamp to 6 and let CSS max-height/overflow scroll it.
      // A right-anchored menu hangs from its top-RIGHT corner, under the button, so it hinges from there.
      const flipX = alignR || overR, flipY = r.bottom > window.innerHeight;
      /* …and when it does not fit BELOW its button it opens ABOVE it (`opts.above` = the button's top),
         rather than being slid up until it covers the very button that opened it — measured at 1280x900,
         Layer actions (button 634-668, menu 247 tall) was clamped to 647-894, on top of its own button.
         Only when there is room above; otherwise the old clamp, which at least keeps every item on screen. */
      const upTop = (alignR && typeof opts.above === 'number') ? opts.above - 4 - r.height : -1;
      if (flipY) menu.style.top = (upTop >= 6 ? upTop : Math.max(6, window.innerHeight - r.height - 6)) + 'px';
      /* #1255 D1, THE POINTER (the spec drawn with his pick: 1255 PICKS rule 19). The menu's edge is 13 px from the button's VISIBLE
         chip (its box less 4 px top and bottom): 6 px of gap and a 12 x 9 pointer, centred on the button and kept 14 px from the
         menu's corners. It opens below; where it does not fit below it opens above with the pointer turned under it; where it fits
         neither way it keeps today's clamp and draws no pointer. It grows from the pointer's tip (O2, in the look's stylesheet). */
      let origin = (flipX ? '100%' : '0%') + ' ' + (flipY ? '100%' : '0%'), up = flipY;
      if (tipFrom) {
        r = menu.getBoundingClientRect();
        /* #1255 D1 in the Full editor: the pointer comes no closer than 21 px to a side of the menu (14 px in, the border, half its
           width), and the editor's buttons are narrower than Home's ⋯, so a menu set right edge to right edge, or from a guessed x,
           left the pointer off its button. The menu slides just far enough that the pointer stands on the button's middle. */
        const cx = tipFrom.left + tipFrom.width / 2, slide = cx > r.right - 21 ? cx - (r.right - 21) : (cx < r.left + 21 ? cx - (r.left + 21) : 0);
        if (slide) { menu.style.left = Math.max(6, Math.min(window.innerWidth - 6 - r.width, r.left + slide)) + 'px'; r = menu.getBoundingClientRect(); }
        const below = tipFrom.bottom + 9, above = tipFrom.top - 9 - r.height;
        up = below + r.height > window.innerHeight - 6 || (!!opts.up && above >= 6);   // opts.up: opens above when it fits there (Layer actions on a computer, PICKS 3.2)
        if (!up || above >= 6) {
          menu.style.top = (up ? above : below) + 'px';
          r = menu.getBoundingClientRect();
          const px = Math.round(Math.max(14, Math.min(r.width - 2 - 14 - 12, tipFrom.left + tipFrom.width / 2 - r.left - 1 - 6)) * 10) / 10;
          const tip = document.createElement('span');
          tip.className = 'ctx-pointer'; tip.setAttribute('aria-hidden', 'true'); tip.style.left = px + 'px';
          tip.innerHTML = '<svg viewBox="0 0 12 9" width="12" height="9" focusable="false"><path class="ctx-pt-fill" d="M0 9V7.5L4.6 2.1Q6 .4 7.4 2.1L12 7.5V9z"/><path class="ctx-pt-line" d="M0 7.5 4.6 2.1Q6 .4 7.4 2.1L12 7.5"/></svg>';
          menu.appendChild(tip);
          menu.classList.add('ctx-tip');
          origin = (1 + px + 6) + 'px ' + (up ? '100%' : '0%');
        } else up = flipY;
      }
      /* ═══ THE HINGE GOES ON LAST, AND THAT ORDER IS THE WHOLE TRICK (queue 612) ═══════════════
       * He picked the hinge: *"also do hinge for the animations"*. The menu swings open about the
       * corner it came from — but the clamping directly above measures `getBoundingClientRect()` to
       * decide whether the menu fits on screen, and a rotated box measures SMALLER than a flat one.
       * Adding the class before that would have the menu clamp against its own foreshortened width
       * and land in the wrong place, which reads as a positioning bug and not an animation one.
       * So it is added after every measurement is finished, and the origin follows whichever corner
       * the clamp actually put it on — a menu flipped to the left of your finger must hinge from the
       * right, or it swings away from the thing you tapped. */
      menu.style.transformOrigin = origin;   // (with no pointer: the corner the clamp put it on, as before #1255 D1)
      // #912: the PC pop family grows DOWN out of the click, or UP when the clamp lifted the menu above it
      menu.classList.toggle('ctx-up', up);
      void menu.offsetWidth;               // restart the animation when the menu is re-opened in place
      menu.classList.add('ctx-hinge');
      focusItem(menuItems()[0] || menu);
    },
    hide(restore) {
      if (!menu) return;
      const hadFocus = menu.contains(document.activeElement) || document.activeElement === menu;
      menu.classList.add('hidden');
      if (opener) { opener.classList.remove('ctx-opener'); opener = null; }   // #1255 D1: the button's chip goes with its menu
      if (hadFocus) {
        if (restore && returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
        else document.activeElement.blur();
      }
    },
    isOpen() { return !!menu && !menu.classList.contains('hidden'); },
  };
})(window.FM);
