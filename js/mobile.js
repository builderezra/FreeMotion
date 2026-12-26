/* FreeMotion — mobile drawer + touch affordances (active at the phone breakpoint).
 * On desktop this is inert: the inspector stays a fixed column and #insp-toggle is hidden. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  function isPhone() { return window.matchMedia('(max-width: 700px)').matches; }

  function init() {
    var insp = document.getElementById('inspector-panel');
    var btn = document.getElementById('insp-toggle');
    if (!insp || !btn) return;

    // A grab-handle/close bar pinned to the top of the bottom-sheet (phone only). Tapping it
    // closes the sheet, so the floating button can hide while the sheet is up (no overlap).
    var grab = document.createElement('button');
    grab.id = 'insp-grab';
    grab.type = 'button';
    grab.setAttribute('aria-label', 'Close inspector');
    grab.innerHTML = '<span class="grab-bar"></span>';
    insp.insertBefore(grab, insp.firstChild);

    function open() { insp.classList.add('open'); btn.classList.add('on'); document.body.classList.add('insp-open'); }
    function close() { insp.classList.remove('open', 'sm-sheet'); btn.classList.remove('on'); document.body.classList.remove('insp-open'); if (document.body.classList.contains('n-hug')) hugOff(); }   // sm-sheet: SU1 #5, see dockSheet; n-hug: s70 refuter 1, the stage given back (and re-fit, the zoom kept) with the sheet that hugged it
    function toggle() { insp.classList.contains('open') ? dismiss() : open(); }

    // ---------- the sheet's state is DERIVED from the selection, not set by one caller ----------
    // It used to open in exactly one place: the FM.selectLayer wrapper below. But twenty-odd code
    // paths set FM.scene.selectedId directly and never go near it — adding a shape, paste, duplicate,
    // split, select-all, shift/paint-select, group and ungroup, undo/redo, the AI scene builder. Every
    // one of those left you with a layer selected, the top bar showing its name, and no edit options
    // on screen (Ezra: "sometimes you have a layer selected but all the edit options don't show up").
    // Deriving it from the selection on every inspector refresh — the one call they ALL make — closes
    // the whole class, including any path added later.
    var lastSyncKey = null;     // which selection the sheet last synced to
    var userClosed = false;     // …and whether the user dismissed it for THAT selection
    function dismiss() { userClosed = true; close(); }   // only a DELIBERATE close latches
    // m-editing is the focused single-clip timeline layout (it drives --head-w), so it must stay OFF
    // for a multi-select even though the sheet is open — the multi bar is where Group / trim-all /
    // align live, and gating the sheet on m-editing hid all of them behind an empty panel.
    // It is NOT decided here any more (v5.71). This counted the selection itself, which made two
    // owners of one class and left "1 selected in select mode" between them; app.js's
    // syncSelectionChrome derives all three top-bar classes from the live selection in one place. This
    // wrapper survives only for ORDER — it has to run before origRefresh's rebuild, which reads --head-w.
    function syncEditingClass() {
      if (FM.syncSelectionChrome) FM.syncSelectionChrome();
    }
    function syncSheet() {
      if (!isPhone()) return;
      syncEditingClass();
      var id = (FM.scene && FM.scene.selectedId) || null;
      var ids = (FM.selectionIds ? FM.selectionIds() : []) || [];
      var multi = ids.length > 1 || !!FM.selectMode;
      var has = !!id || ids.length > 0;
      var key = multi ? 'multi:' + ids.length : id;
      if (key !== lastSyncKey) { userClosed = false; lastSyncKey = key; }   // a NEW selection always gets the sheet back
      /* #1243 S12 (C S12 change 8): SIMPLE'S PROJECT PANEL (Look, from the project row) needs nothing selected, so the sheet rises for it
         with no selection, docked at the sheet line like every Simple panel (dockSheet), and its grab bar or a swipe closes it as ever
         (userClosed holds it shut until Look is pressed again, which unlatches it). projectPanel is false whenever Simple is not on
         screen, so Full's sheet with nothing selected is exactly today's (shut). */
      if (!has && FM.simpleTools && FM.simpleTools.projectPanel && FM.simpleTools.projectPanel()) {
        if (userClosed) return;
        if (!insp.classList.contains('open')) { if (FM.mobile && FM.mobile.closeAdd) FM.mobile.closeAdd(); open(); }
        dockSheet();
        return;
      }
      if (!has) { fltDrop(); insp.style.top = ''; insp.style.maxHeight = ''; close(); userClosed = false; return; }   // fltDrop: #1243 F9, review R5
      /* SIMPLE MODE P2.2 (D10): in Simple a selection shows its tools in the tray row; the sheet rises only for a tray tool
         that has a panel ("More"). simpleTools.sheetHeld is false whenever Simple is not on screen, so Full is today's. */
      if (FM.simpleTools && FM.simpleTools.sheetHeld && FM.simpleTools.sheetHeld(id)) { insp.style.top = ''; insp.style.maxHeight = ''; close(); return; }
      /* HOLDING TO MULTI-SELECT DOES NOT RAISE THE SHEET (queue 624, rule 16 reading (a)). One layer in select mode is the
         first frame of a paint-select: the finger is still on the timeline, about to drag down for more rows, and a sheet
         thrown over that is the thing he photographed. With two or more the multi sheet comes up as before. */
      if (FM.selectMode && ids.length === 1) { insp.style.top = ''; insp.style.maxHeight = ''; close(); return; }
      /* A timeline clip drag owns the screen. Dragging a clip SELECTS it first, on purpose, so you can
         see what you grabbed — but the sheet is derived from the selection, so that selection used to
         throw the panel up over the very timeline being dragged on (Ezra, twice: "I still need it so I
         can drag clips on the timeline without it opening up the editing panel").
         Grabbing a clip stamps its id; the sheet leaves that one selection alone and any other
         selection clears the stamp. Read here rather than having timeline.js reach into the sheet, so
         the "derived from the selection" rule this function exists to enforce still holds. */
      // Stamped by timeline.js when you GRAB a clip. It names the layer, so a stamp left behind by
      // a gesture on some other layer — or set while the viewport was not a phone and this
      // function was returning early — cannot suppress an unrelated panel: anything that does not
      // match is cleared on sight.
      /* SUPPRESS FOR THE LIFE OF THE DRAG — NEVER LATCH (queue 433 clause 2). This used to consume the
         stamp and set `userClosed = true`, and `userClosed` is only ever reset when the selection KEY
         changes. So grabbing the clip that is ALREADY selected latched its sheet shut: the drag ends,
         the selection has not changed — a grab deliberately does not select — and nothing brings the
         panel back. Measured at 380px (tests/_soloroom.html): stamp set, drag over, stamp cleared,
         refresh → sheet STILL CLOSED with that layer still selected, and only picking a DIFFERENT clip
         freed it. That is his report: *"I pressed on a layer and the edit menu didn't load"*.
         `userClosed` means the user dismissed it. A grab is not a dismissal, so it must not write that
         flag. The stamp's lifetime is the drag — timeline.js clears it when the gesture ends — and this
         reads it without consuming it, so a mid-drag rebuild cannot let the sheet slip up either.
         A stamp naming some OTHER layer is stale and is still cleared on sight, which is the guard that
         stopped a flag set on desktop from suppressing an unrelated panel. */
      if (FM._sheetSuppressFor) {
        if (!multi && FM._sheetSuppressFor === id) return;
        FM._sheetSuppressFor = null;
      }
      if (userClosed) return;                                               // swiped away on purpose — leave it down
      if (!insp.classList.contains('open')) { if (FM.mobile && FM.mobile.closeAdd) FM.mobile.closeAdd(); open(); }
      if (multi) { insp.style.top = ''; insp.style.maxHeight = ''; }        // the docked position belongs to ONE clip
      else { syncClipName(); dockSheet(); }
    }

    // Swipe a bottom sheet DOWN to dismiss it (follows the finger, then snaps closed past a threshold).
    // keepsPull (#1328): the Add sheet alone passes it, for onTouchMove below; without it nothing here listens to touchmove.
    function makeSwipeDown(panel, grabEl, dismiss, getScrollEl, keepsPull) {
      var startY = 0, startX = 0, lastY = 0, lastT = 0, vy = 0, active = false, claimed = false, pid = null, h = 0, hadAnim = false;
      var grabbed = false, led = false, ledT = 0, downEl = null;   // #1328: led = the browser has taken the finger and the sheet follows its touches (onCancel, below); downEl = what that finger landed on
      /* #1328: how far down a finger goes before it is a pull. A move kept from the browser costs the finger its tap on an iPhone, and a tap on
         a tile may roll 7 or 8 px, so the Add sheet waits for more than 9: past about 10 the phone's own scroll begins and there is no tap
         left to lose. The inspector keeps nothing from the browser, and its 6. */
      var slip = keepsPull ? 9 : 6;
      function atTop() { if (!getScrollEl) return true; var s = getScrollEl(); return !s || s.scrollTop <= (keepsPull ? 1 : 0); }   // #1328: on the Add sheet 1 px still counts, which rounding can leave
      function onDown(e) {
        /* #1328: the sheet was following a touch the browser had taken (onCancel): a new finger ends that pull. And a first finger that lands
           while another still counts as down means that one's end never came (a phone can lose it while a question is up), or no pull would
           close the menu again until the app was loaded anew. */
        if (led || (active && e.isPrimary)) settle(null, true);   // #1109: every sheet, not only the Add menu's: one lost end left the layer's sheet deaf to every later pull
        if (active) return;   // a swipe is already in progress — ignore a 2nd finger (it would steal pid/startY and stall/misfire the gesture)
        if (!isPhone() || !panel.classList.contains('open')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        var onGrab = grabEl && (e.target === grabEl || grabEl.contains(e.target));
        if (!onGrab && !atTop()) return;
        // controls that OWN vertical drags (Move trackpad, rotate dial, value scrubs, curve editors)
        // must never be hijacked into a sheet-dismiss — that deselected the layer mid-gesture.
        //
        // .fx-grip is the effect/audio-effect reorder handle, and it belongs on this list for exactly
        // that reason: it carries touch-action:none, so unlike the rest of the row it keeps feeding
        // pointermoves instead of turning into a sheet scroll — and this handler was claiming them.
        // Ezra: "if I only have two effects and I try to drag the top one down it just closes the
        // menu." Measured on a 390x844 phone with real touch events: the second move called
        // panel.setPointerCapture(), which retargets every later move AND the pointerup at the panel,
        // so the effect row never ran endReorder() (the drop was thrown away, the row left stuck
        // mid-drag with .fx-dragging and a translateY still on it, and _fxReorderAt never stamped, so
        // the v5.56 400ms tap-guard could not possibly help). Drag past a third of the sheet's height
        // — which the top row must, to clear an open editor — and the drop deselected the layer.
        // #1255 M6r: the effect ruler's hit layer sits BESIDE .fx-scrub (a sibling in its grid cell), so the list below misses it and a
        // drag that turns downward for the fine rate was taken by the sheet (and a flick deselected): it keeps its own drag too.
        if (!onGrab && e.target.closest && e.target.closest('.fx-m6r-hit')) return;
        /* …AND SO DOES ANY CONTROL THAT SAYS IT DOES (23 Dec): `touch-action: none` tells the browser that every move on it is the control's own, and the sheet takes it at its word. The new look's Volume fader and Speed
           dial came after the list below and were not in it: a finger that pushed the fader down, to make a clip softer, pulled the sheet down instead, and a quick one closed it and let go of the layer. */
        for (var own = onGrab ? null : e.target; own && own !== panel && own.nodeType === 1; own = own.parentElement) if (getComputedStyle(own).touchAction === 'none') return;
        if (!onGrab && e.target.closest && e.target.closest('.mt-trackpad, .mt-dial-ring, .mt-scrub, .mt-vbox-val, .fx-scrub, .fx-grip, .es-canvas, .ge-canvas, .cw-canvas, input, textarea, select')) return;
        active = true; claimed = false; pid = e.pointerId; grabbed = !!onGrab; downEl = e.target;
        startY = lastY = e.clientY; startX = e.clientX; lastT = e.timeStamp; vy = 0;
        h = panel.getBoundingClientRect().height || 1; panel._swiped = false;
      }
      function onMove(e) {
        if (!active || e.pointerId !== pid || closedUnder()) return;
        /* AN EFFECT REORDER OUTRANKS THE DISMISS (#686). The list above excludes `.fx-grip` at
           pointerdown, but a press-hold ANYWHERE on an effect row cannot be excluded there: the hold
           does not fire for 280ms, so at pointerdown this handler cannot know what the gesture will
           become, and it has already armed. Checked here instead, where the answer is known — and
           only before `claimed`, so a dismiss already in flight still completes. */
        if (!claimed && FM._fxReordering) { active = false; return; }
        var dy = e.clientY - startY, dx = e.clientX - startX;
        if (!claimed) {
          if (dy < -4) { active = false; return; }                 // upward → not a dismiss
          if (dy > slip && dy > Math.abs(dx)) claim();
          else return;
        }
        if (e.cancelable) e.preventDefault();
        follow(e.clientY, e.timeStamp);
      }
      /* #1328: something else can close the menu while a finger pulls it: an import lands and its layer's panel opens, a second finger taps the
         canvas. The sheet is that close's from then on, and every close takes its own marks off it again; the finger lets go, or its next
         move would draw the closed menu under it over whatever had opened. */
      function closedUnder() {
        if (!keepsPull || panel.classList.contains('open')) return false;
        active = claimed = led = hadAnim = false; clearTimeout(ledT);
        try { panel.releasePointerCapture(pid); } catch (_) {}
        return true;
      }
      function claim() {
        claimed = true; panel.style.transition = 'none';
        hadAnim = panel.style.animationName === 'none' || (getComputedStyle(panel).animationName || 'none') !== 'none';   // read BEFORE switching it off — see settle(); 'none' on the sheet itself = an earlier short pull switched it off
        panel.style.animation = 'none';   // queue 773: the hinge keyframe (fill both) still OWNED transform after it ended, so the finger moved nothing — a claimed drag switches it off
        try { panel.setPointerCapture(pid); } catch (_) {}
      }
      function follow(y, now) {
        var ddt = now - lastT; if (ddt > 0) vy = (y - lastY) / ddt; lastY = y; lastT = now;
        /* #1243 F9 (review R4): from where the sheet RESTS. The small Filters sheet rests lowered by --insp-drop (styles.css), and an
           inline translateY(dy) alone replaced that, so a pull down first jumped the sheet UP by the drop. No other sheet sets it (0). */
        panel.style.transform = 'translateY(calc(var(--insp-drop, 0px) + ' + Math.max(0, y - startY) + 'px))';
      }
      function settle(e, aborted, at) {
        if (!active || (e && e.pointerId !== pid) || closedUnder()) return;
        if ((e ? e.timeStamp : at) - lastT > 80) vy = 0;   // #1109: a flick is a fast LAST move: a quick pull that then rests under the finger kept its speed, and letting go closed the sheet
        var wasClaimed = claimed; active = false; claimed = false; led = false; clearTimeout(ledT);
        try { panel.releasePointerCapture(pid); } catch (_) {}
        panel.style.transition = '';
        panel.style.transform = '';   // queue 773: hands transform back once the finger is off
        /* …BUT THE HINGE STAYS OFF (queue 690, his #676 / #706: "when you open the add menu it opens twice").
           This used to hand the animation back as well (`animation = ''`), and taking an animation away and
           putting the SAME one back does not resume it — it RESTARTS it. The Add sheet's is the opening
           swing, fm-hinge-up, which starts at translateY(100%): so any short downward drag that did not
           close the sheet — a tap with a wobble, the start of a scroll through the tiles, a release, or a
           pointercancel when the browser took the gesture — dropped the whole sheet below the screen and
           swung it back up. Measured with a real finger, top edge per frame: 356 356 364 364 1011 1011 658
           558 494 452 405 391 … 356. That is the sheet opening twice, with no second tap.
           It is not needed back: with the keyframe off, `.open`'s own rule already rests the sheet at
           translateY(0). openAdd() clears it before the next opening, so every real opening still swings.
           A panel with no animation running when the drag began (the inspector sheet, or any sheet with
           reduced motion on) has nothing to replay and is handed back exactly as before.
           Only a drag that switched it off hands anything back (found in #1328's lane): this line used to run after a plain
           tap too, and a second short pull read the first one's own `none` as no animation, so after one short pull the next
           tap on a tab, or the next short pull, swung the open sheet up from below the screen again. */
        if (wasClaimed && !hadAnim) panel.style.animation = '';
        hadAnim = false;
        if (!wasClaimed || aborted) return;   // pointercancel = the OS stole the gesture → snap back, NEVER dismiss/deselect
        panel._swiped = true;
        if ((lastY - startY) > 0.33 * h || vy > 0.5) dismiss(Math.max(0, lastY - startY));      // far enough OR fast flick → close — from where the finger left it (queue 773)
      }
      /* #1328, his words: "when you swipe down it doesn't close it anymore so you can't just quickly swipe down to close it … because
         now since it's like a menu that you can slide up and down". A box that scrolls makes a pull down the BROWSER's: it takes the
         finger for its own scroll, even with the box already at its top, and cancels the pointer, which settle() answers by putting
         the sheet back. preventDefault on a pointermove cannot stop that. Only a touchmove can, from a listener that is not passive
         and is there before the finger lands, and on an iPhone only until the scroll has begun (about 10 px). So the move that makes
         the pull this sheet's (onMove's own rule: past 9 px, more down than across) is kept from the browser, and so is every move
         after it. Everything else stays the browser's: a move up scrolls the box, a move across turns Shape's pages, a tap that rolls
         a few pixels is still a tap, a second finger beside the first is its own business, and a pull that began with the box
         scrolled, or on a control that owns its drag, was never `active` (onDown). With no such box (getScrollEl() is null: today's
         pages, the new look off) the browser keeps every move, as it always has. */
      function onTouchMove(e) {
        if (led) { lead(e); return; }
        if (!active || !e.cancelable || !getScrollEl()) return;
        if (!claimed) {
          var f = e.touches.length === 1 ? e.touches[0] : null, dy = f ? f.clientY - startY : 0;
          if (!(dy > slip && dy > Math.abs(f.clientX - startX))) return;
        }
        e.preventDefault();
      }
      /* …AND WHEN THE PHONE IS FIRST. On an iPhone the scroll begins by itself at about 10 px, and a quick finger, the one his words are
         about, goes from under 9 px to over 10 between two moves: nothing was kept yet, so the phone takes the finger and the pointer
         is cancelled, which used to put the sheet back. But its touches still come, only they can no longer be kept, and the box is at its
         top, so the phone's own scroll has nothing to show. So the sheet follows the touches to the end of that pull, and they close it by
         the same rule. The first of them says which way the finger goes: up or across, it was the box's scroll or Shape's pages, and the
         sheet stays. A second finger puts it back, as does a touch the phone ends itself. A finger held still sends nothing, and the sheet
         stays under it for as long as it is held; but a touch whose tile has left the page (the menu drew itself again under it) cannot be
         heard here any more, its end included, so then the sheet is put back within a second. */
      function onCancel(e) {
        if (!keepsPull || !active || led || e.pointerId !== pid || e.pointerType === 'mouse' || !getScrollEl() || !(grabbed || atTop())) { settle(e, true); return; }
        led = true; ledSoon();
      }
      function ledSoon() {
        clearTimeout(ledT);
        ledT = setTimeout(function () { if (!led || closedUnder()) return; if (downEl && downEl.isConnected) ledSoon(); else settle(null, true); }, 1000);
      }
      function lead(e) {
        if (closedUnder()) return;
        var f = e.touches.length === 1 ? e.touches[0] : null, dy = f ? f.clientY - startY : 0;
        if (!f || !(claimed || (dy > 6 && dy > Math.abs(f.clientX - startX)))) { settle(null, true); return; }
        if (!claimed) claim();
        follow(f.clientY, e.timeStamp); ledSoon();
      }
      panel.addEventListener('pointerdown', onDown);
      if (keepsPull) panel.addEventListener('touchmove', onTouchMove, { passive: false });
      if (keepsPull) ['touchend', 'touchcancel'].forEach(function (t) { panel.addEventListener(t, function (ev) { if (led) settle(null, t === 'touchcancel', ev.timeStamp); }, { passive: true }); });
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', settle);
      window.addEventListener('pointercancel', onCancel);
    }

    btn.addEventListener('click', toggle);
    grab.addEventListener('click', function () { if (insp._swiped) { insp._swiped = false; return; } dismiss(); });
    /* the pull-down only dismisses from the TOP of whatever scrolls: the sheet itself in Full, its body in Simple's docked sheet
       (SU1 #5, sm-sheet — there the frame never scrolls, so asking it alone would close the sheet on every pull back up) */
    makeSwipeDown(insp, grab, function () { if (isPhone() && document.body.classList.contains('m-editing')) FM.selectLayer(null); else dismiss(); },
      function () { return (insp.classList.contains('sm-sheet') && document.getElementById('inspector')) || insp; });

    // Every rebuild of the panel re-derives the sheet's state. This is the hook that makes the rule
    // above universal: selectLayer, refreshAll, add-a-shape, paste, duplicate, split, group, undo —
    // they all end in an inspector refresh, whether or not they know the sheet exists.
    if (FM.inspector && typeof FM.inspector.refresh === 'function') {
      var origInspRefresh = FM.inspector.refresh;
      /* THE SAME PAGE KEEPS ITS PLACE (#1381 clause 3). His words: "in any effect's settings, tapping a choice button … jumps the settings sheet
         back to the top. Monitor keeps its place." A choice draws the page again, and the sheet is then docked, which measures the page by letting
         the sheet go to its whole height: nothing is left to scroll there, so the browser forgot how far down he was. The place is held through the
         rebuild here and through every dock (dockSheet) while the page is the one that was up (FM.inspector.page); another effect or another page
         is docked as it was, at the top. */
      FM.inspector.refresh = function () {
        var at = isPhone() && insp.classList.contains('open') ? insp.scrollTop : 0, was = at ? FM.inspector.page() : '';
        var r = origInspRefresh.apply(this, arguments);
        pageNew = at > 0 && FM.inspector.page() !== was;
        var keep = at > 0 && !pageNew;
        if (keep && insp.scrollTop !== at) insp.scrollTop = at;
        syncSheet();
        pageNew = false;
        /* near the foot the page can be too short for that place until its choice rows have their lines, right after the build (FM.evenSeg):
           asked once more then, unless something has moved the sheet since. #508: read only while a place is kept: asked right after a page is built, it has the whole page worked out for it */
        var got = keep ? insp.scrollTop : 0;
        if (keep && got < at) Promise.resolve().then(function () { if (insp.scrollTop === got) insp.scrollTop = at; });
        return r;
      };
    }

    // Selecting a layer (canvas tap or layer list) slides the inspector up so its controls are
    // reachable; deselecting drops it. Wrap, don't edit, the core fn. The class has to be set BEFORE
    // the rebuild inside orig() — it drives --head-w (overview eye-only vs edit pill), which the
    // rebuild reads to keep clip-x / playhead in sync; syncSheet then settles everything after.
    // orig() IS FM.selectLayer, which sets the id and then calls syncSelectionChrome before its own
    // rebuilds — so the class lands early enough without a second copy of the rule out here (v5.71).
    if (typeof FM.selectLayer === 'function') {
      var orig = FM.selectLayer;
      FM.selectLayer = function (id) {
        var r = orig.apply(this, arguments);
        if (isPhone() && id) requestAnimationFrame(dockSheet);   // dock once the sheet's height has settled
        return r;
      };
    }

    // ---------- Phone clip-edit: top-bar clip name + duplicate/delete + docked sheet ----------
    var clipNameM = document.getElementById('clip-name-m');
    var mDup = document.getElementById('m-dup');
    var mDel = document.getElementById('m-del');
    function curLayer() { return FM.selectedLayer ? FM.selectedLayer(FM.scene) : null; }
    function syncClipName() { var L = curLayer(); if (clipNameM && L && document.activeElement !== clipNameM) clipNameM.value = L.name || ''; }
    if (clipNameM) {
      FM.nameField(clipNameM, function () { return FM.layerNamer(curLayer(), function () { if (FM.layersPanel) FM.layersPanel.refresh(); }); });   // js/app.js
    }
    // PARENTING, not duplicate. This slot came from a screenshot Ezra sent of [the reference app]'s top
    // bar; the icon there opens a parent picker (a list of every layer you can attach to, each with
    // its thumbnail), and it was read as a duplicate button. Duplicate has two other homes already —
    // the transport row and the layer ⋯ menu — so nothing is lost by giving the slot back.
    if (mDup) mDup.addEventListener('click', function () {
      var L = curLayer(); if (!L) return;
      var r = mDup.getBoundingClientRect();
      if (FM.openParentPicker) FM.openParentPicker(L, Math.min(r.left - 60, window.innerWidth - 250), r.bottom + 6, { from: r, opener: mDup });   // #1255 D1
    });
    // ⋯ More — the full clip menu (split, lock, reverse, replace media, reset, loop, blend, parent…),
    // the same set desktop reaches by right-clicking a clip. Anchored under the button, right-aligned.
    var mMore = document.getElementById('m-more');
    if (mMore) mMore.addEventListener('click', function () {
      var L = curLayer(); if (!L || !FM.contextMenu || !FM.layerMenuItems) return;
      var r = mMore.getBoundingClientRect();
      FM.contextMenu.show(Math.max(8, r.right - 230), r.bottom + 6, FM.layerMenuItems(L), { from: r, opener: mMore });   // #1255 D1
    });
    if (mDel) mDel.addEventListener('click', function () {
      if (FM.deleteRefused && FM.deleteRefused()) return;   // #1388 (8): a locked layer stays
      var ids = FM.selectionIds ? FM.selectionIds() : [];
      if (ids.length > 1 && FM.deleteSelected) { FM.deleteSelected(); return; }   // select-mode: delete the whole set
      var L = curLayer(); if (L && FM.deleteLayer) FM.deleteLayer(L.id);
    });
    // The project ⋯ handler lived here. Removed with the button (v6.13) — see index.html for where each
    // of its entries went. What made it removable was the canvas dialog's new "App settings…" button:
    // FM.settings used to be reachable from the home screen only, so on a phone this menu really was
    // the one door to snapping, onion skin, guides and save/reset. It is two taps from the cog now.
    // Group button (top bar, next to the bin) — appears when 2+ layers are selected
    /* ONE TAP, NO MENU (queue 376) — AND NOW A PAIR OF THEM (queue 436).
       Queue 376's note said a second icon here "would come straight out of 4 layers selected", and put
       Masking Group in the multi-select sheet instead. Ezra came back and said that is not what he
       wanted: *"I wanted the ability to group every layer selected in the top right with an icon for
       the two options, not in the bottom menu."*
       So it was re-measured rather than re-argued, at the same 380px with four layers selected: the
       header reports **49.5px spare** and a 56px hole beside the bin. The earlier reading counted the
       hole as "full" — it is `#m-del { margin-right: 52px }`, a deliberate mis-tap guard, so it is not
       slack to be reclaimed, but it is not the header being out of room either. The twin goes on the
       far side of that guard, beside this button, and the count label pays the 46px by saying
       "4 selected" instead. */
    var mGroup = document.getElementById('m-group');
    if (mGroup) mGroup.addEventListener('click', function () { if (FM.groupSelection) FM.groupSelection(); });
    var mMask = document.getElementById('m-maskgroup');
    if (mMask) mMask.addEventListener('click', function () { if (FM.groupSelection) FM.groupSelection({ mask: true }); });

    // Anchor the docked sheet's top just below the single selected-clip row so the property
    // options never cover the clip — clamped so the panel always keeps a usable height.
    /* ⚠️ queue 835: THE "CLIP OPTIONS / Done" ROW IS GONE, on his instruction. It was queue 654, decided
       under rule 16 when he was silent — a first-time user could not tell how to leave the docked clip
       panel, so a row was added saying so. He has now seen it and it is not what he wants: "Get rid of the
       row that says clip options and done… Idk why this was even added i never asked for it and it's
       pointless". The way out he already knew about is the top-bar arrow, whose aria-label is still
       "Close clip options". The 49px the row occupied goes back to the options grid, which is what he
       asked for: the sheet still docks in the same place and covers the same area, with more of the
       cards visible inside it. A stale row from a previous session is removed on sight. */
    /* #1243 rule 3: THE SHEET LINE. On a phone every Simple panel runs from the stage's bottom edge to the bottom of the screen. Read off the
       page, as syncAddSheetTop reads the Add sheet's top. Simple calls it (dockSheet's smDock branch and js/simple-tools.js), and since
       v18.50 Full's effects sheets do too (#1243 F9 / F10: fltApply below, the Filters sheet that grows to it, and js/fx-browser.js, the
       visual effects menu whose top it is). */
    function sheetLine() {
      if (!isPhone()) return 0;
      /* #1255 S70 A (phase 2, measured on the Voice page): a sheet placed at the line (the effects menus, the AI chat) is laid out for the
         stage at its own height, so the docked sheet's hug gives the stage back first; the next dock hugs again once that sheet is gone.
         Read with the hug on, a short page's taller stage put the Voice page's first row under the screen's foot. */
      if (document.body.classList.contains('n-hug') && typeof hugOff === 'function') hugOff();
      var st = document.getElementById('stage'); return st ? Math.max(0, Math.round(st.getBoundingClientRect().bottom)) : 0;
    }
    /* ═══ #1255 S70 A — UNDER THE LOOK THE DOCKED SHEET HUGS ITS PAGE (the logger's answer A, for his 440 phone; IA2r's board) ═══
       The height a taller phone has over the page goes FIRST to showing the whole page, THEN to the picture, never to empty sheet:
       the stage (#main's row) takes the screen less what is above it, the solo row under it and the page's own height, and never
       less than the picture a 390 x 844 phone gets (its 40svh, 337.6 px). So on his 440 Speed shows the dial, both buttons and both
       switches, and a short page (Customise Shape) gives the picture the rest. ONE STEP: the stage's height through --n-stage-h on
       #app (tools/look/layout/inspector.css, body.n-hug), the canvas re-fit in the same task with its pan and zoom put back; THEN
       MO1's one move when the page changes under an open sheet: the sheet slides from where it was, 320 ms ease-out; with reduced
       motion it fades in instead. With the look off, in Simple, on the Filters tab or on a computer none of this runs: today's dock. */
    var HUG_390 = 844 * 0.40, HUG_MS = 320, HUG_EASE = 'cubic-bezier(.2,.8,.2,1)', hugAnim = null;
    function hugLook() {
      var look = (FM.newLook && FM.newLook.on) ? FM.newLook.on() : '';
      return !!look && isPhone() && !(FM.editor && FM.editor.isSimple && FM.editor.isSimple());
    }
    function hugRefit() {
      var vp = FM.viewport, keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null;
      try { if (FM.resizeCanvas) FM.resizeCanvas(); } catch (e) {}
      if (vp && keep && (vp.x !== keep.x || vp.y !== keep.y || vp.scale !== keep.scale)) { vp.x = keep.x; vp.y = keep.y; vp.scale = keep.scale; try { vp.apply(); } catch (e) {} }
      try { if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized(); } catch (e) {}
    }
    function hugOff() {
      hugRun = null; hugStopAll();   // a move in flight has nothing to land on once the hug is gone
      if (!document.body.classList.contains('n-hug')) return false;
      document.body.classList.remove('n-hug');
      var app = document.getElementById('app'); if (app) app.style.removeProperty('--n-stage-h');
      hugRefit();
      return true;
    }
    function hugMove(from, to) {
      if (hugAnim) { try { hugAnim.cancel(); } catch (e) {} hugAnim = null; }
      insp.style.top = to + 'px';
      if (!insp.animate || document.hidden || !insp.classList.contains('open') || !(from > 0) || from >= window.innerHeight - 1 || Math.abs(from - to) <= 1) return;
      var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (calm) hugAnim = insp.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      else {
        /* the logger's check of 7931ee1a (the after2 strips): the sheet's box runs from its top to the screen's foot, so a box laid
           at its new top and drawn from the old one showed a band of background under it on the way to a shorter page, and on the way
           to a taller one only the page's first rows. For the move the box is laid from the HIGHER of its two tops (it reaches the
           foot all the way and holds the whole page) and drawn by a transform; the move's end lays it at its own top (hugCommit) */
        var hi = Math.min(from, to);
        insp.style.top = hi + 'px';
        hugAnim = insp.animate([{ transform: 'translateY(' + (from - hi) + 'px)' }, { transform: 'translateY(' + (to - hi) + 'px)' }], { duration: HUG_MS, easing: HUG_EASE, fill: 'forwards' });
      }
      hugAnim.id = 'insp-hug-move';
    }
    /* #1255 S70 A (the logger's round 3: "the panel rises as the canvas shrinks, one move ... the same part of the project stays in
       view, the picture moves once"): the picture's own move. The stage's real size is committed in the step (the canvas re-fit), then
       each part of the picture (#canvas-wrap's children that carry no transform of their own: the canvas, the pause bloom) is drawn
       from its old box to its new by one transform over the sheet's same 320 ms ease-out, so nothing is laid out or re-rendered per
       frame. The wrap's own transform (the pan and zoom) is never touched: the move is drawn inside it, in its units. Reduced motion:
       no move, the step at once with the sheet's fade. */
    var hugPics = [];
    function hugPicStop() { var a = hugPics; hugPics = []; a.forEach(function (x) { try { x.cancel(); } catch (e) {} }); }
    /* each part of the picture drawn from k0 to k1 ({ tx, ty, s } in the wrap's units about the preview's top-left; null: where the
       part is laid). A part with no transform of its own (the canvas, the pause bloom) takes the move as it is. The logger's check of
       7931ee1a (the after2 strips): the selection box, its anchor dot and the snap guides carry one of their own (the layer's turn
       about its anchor), so they were left out and the box waited at one end of the move over the wrong part of the picture, then
       jumped. Now theirs is kept INSIDE the move's (the move about the preview's corner, then their own about their origin), so the
       box rides the picture; only its handles, which are a fixed size, are drawn at the picture's scale until the move ends. */
    function hugPicAnim(k0, k1, fill) {
      hugPicStop();
      var cw = document.getElementById('canvas-wrap'), pv = document.getElementById('preview');
      if (!cw || !pv || !pv.animate) return;
      var px = pv.offsetLeft, py = pv.offsetTop, I = { tx: 0, ty: 0, s: 1 };
      var plain = function (k) { return k ? 'translate(' + k.tx + 'px,' + k.ty + 'px) scale(' + k.s + ')' : 'none'; };
      Array.prototype.forEach.call(cw.children, function (ch) {
        if (!ch.animate) return;
        var cs = getComputedStyle(ch), own = cs.transform, oX = px - ch.offsetLeft, oY = py - ch.offsetTop, f0, f1;
        if (!own || own === 'none') {
          var o = oX + 'px ' + oY + 'px';
          f0 = { transformOrigin: o, transform: plain(k0) }; f1 = { transformOrigin: o, transform: plain(k1) };
        } else {
          if (!/^matrix\(/.test(own)) return;   // a 3D transform of its own is left as it is
          var O = String(cs.transformOrigin || '').split(' '), ox = parseFloat(O[0]) || 0, oy = parseFloat(O[1]) || 0;
          var full = function (k) {
            k = k || I;
            return 'translate(' + oX + 'px,' + oY + 'px) translate(' + k.tx + 'px,' + k.ty + 'px) scale(' + k.s + ') translate(' + (-oX) + 'px,' + (-oY) + 'px) ' +
              'translate(' + ox + 'px,' + oy + 'px) ' + own + ' translate(' + (-ox) + 'px,' + (-oy) + 'px)';
          };
          f0 = { transformOrigin: '0px 0px', transform: full(k0) }; f1 = { transformOrigin: '0px 0px', transform: full(k1) };
        }
        var dot = (!own || own === 'none') && ch.classList && ch.classList.contains('anchor-dot');
        var a = dot ? hugKeepDot(ch, k0, k1, fill, oX, oY) : ch.animate([f0, f1], { duration: HUG_MS, easing: HUG_EASE, fill: fill || 'none' });
        a.id = 'insp-hug-pic'; hugPics.push(a);
        if (ch.id === 'select-box') hugKeepHandles(ch, k0, k1, fill);   // Departure 6: its handles keep their own size
      });
    }
    /* DEPARTURE 6 (the s70 hunt's LOW e): THE MARKS ON THE PICTURE KEEP THEIR OWN SIZE THROUGH THE MOVE. The move draws every overlay at
       the picture's scale, so the fixed-size marks on it shrank with the picture on a move to a taller page and snapped back at its end,
       and grew into place on a shorter one. THE RULE (the logger's, round 2): WHAT HE GRABS KEEPS ITS SIZE; WHAT MARKS THE FOOTAGE RIDES
       THE PICTURE. Keep their size: the selection box's handles and rotation knob, the anchor dot and the point editor's points (its
       vertices, the rings that add one, the tangent handles). Ride the picture: the selection box's frame, the point editor's outline and
       guides and every line to a handle. The elements are counter-scaled on the move's own clock and easing, sampled finely enough that the
       two stay within a few thousandths of each other: each handle at the zoom's counter (--vz) over the move's scale, the anchor dot about
       its own centre inside the move. The painted points divide their sizes by markScale() (js/point-edit.js, which paints every frame
       already). The other tools' marks never meet the move: the crop box, the mask editor, the motion path, the tracker and the touch-up box
       each put the sheet away while they are up (tools/look/layout/sketch-crop-mask.css and tool-rows.css). With no move markScale() is 1, so
       with the look off, on a computer or in Simple nothing is drawn differently. */
    function hugKeepDot(ch, k0, k1, fill, oX, oY) {   // the anchor dot: the move about the picture's corner, then its own size back about its centre
      var A = k0 || { tx: 0, ty: 0, s: 1 }, B = k1 || { tx: 0, ty: 0, s: 1 }, dx = ch.offsetWidth / 2 - oX, dy = ch.offsetHeight / 2 - oY, fr = [];
      for (var i = 0; i <= 8; i++) {
        var p = i / 8, s = A.s + (B.s - A.s) * p, tx = A.tx + (B.tx - A.tx) * p, ty = A.ty + (B.ty - A.ty) * p;
        fr.push({ offset: p, transformOrigin: oX + 'px ' + oY + 'px', transform: 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ') translate(' + dx + 'px,' + dy + 'px) scale(' + (1 / s) + ') translate(' + (-dx) + 'px,' + (-dy) + 'px)' });
      }
      return ch.animate(fr, { duration: HUG_MS, easing: HUG_EASE, fill: fill || 'none' });
    }
    function hugKeepHandles(box, k0, k1, fill) {
      var s0 = k0 ? k0.s : 1, s1 = k1 ? k1.s : 1;
      if (!(s0 > 0 && s1 > 0) || (Math.abs(s0 - 1) < 0.002 && Math.abs(s1 - 1) < 0.002)) return;
      Array.prototype.forEach.call(box.querySelectorAll(':scope > .sb-handle'), function (h) {
        if (!h.animate) return;
        var vz = parseFloat(getComputedStyle(h).scale);
        if (!(vz > 0)) vz = 1;
        var fr = [];
        for (var i = 0; i <= 8; i++) { var p = i / 8; fr.push({ offset: p, scale: String(vz / (s0 + (s1 - s0) * p)) }); }
        var a = h.animate(fr, { duration: HUG_MS, easing: HUG_EASE, fill: fill || 'none' });
        a.id = 'insp-hug-pic'; hugPics.push(a);
      });
    }
    function hugMarkScale() {   // the move's scale at this frame: the picture as drawn over the box it is laid in (1 with no move)
      if (!hugRun || !hugCvRect || !(hugCvRect.width > 0)) return 1;
      var pv = document.getElementById('preview');
      var w = pv ? pv.getBoundingClientRect().width : 0;
      return w > 0 ? w / hugCvRect.width : 1;
    }
    function hugPic(r0) {   // FLIP: the layout is committed; the picture drawn from its old box (r0) to where it is laid
      hugPicStop();
      var pv = document.getElementById('preview');
      if (!pv || !r0 || document.hidden) return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var r1 = pv.getBoundingClientRect();
      if (!(r1.width > 0 && r0.width > 0)) return;
      var s = r0.width / r1.width, vs = (FM.viewport && FM.viewport.scale) || 1;
      var tx = (r0.left - r1.left) / vs, ty = (r0.top - r1.top) / vs;
      if (Math.abs(s - 1) < 0.002 && Math.abs(tx) < 0.5 && Math.abs(ty) < 0.5) return;
      hugPicAnim({ tx: tx, ty: ty, s: s }, null, 'none');
      if (hugPics.length) hugCvRect = r1;   // the canvas's layout box for the length of the move (FM._hugSeam.canvasRect)
    }
    /* #1255 S70 A, the logger's check of aae1bdbe (must-fix 1): an EMPTY BAND under the layer's row on his phone, 96 px on Customise
       Shape at 440 and 37 at 390. The dock line (top0) is read off every row the timeline has drawn when the dock runs, and a refresh
       can run it before the timeline has collapsed to the chosen layer's one row (the editing view), so the room of the rows that view
       hides went to empty timeline. The hug reserves only the row that shows (IA2r, IS3-light-phone): from the list's own top, the
       chosen layer's row (the one whose head is .primary; the first row if none is drawn yet), then today's 6 px. */
    function hugBelow(top0, mr) {
      var tracks = document.getElementById('tl-tracks');
      var rows = tracks ? tracks.querySelectorAll('.track-row') : [];
      if (!rows.length) return Math.max(0, top0 - mr.bottom);
      var own = null;
      for (var i = 0; i < rows.length && !own; i++) if (rows[i].querySelector(':scope > .track-head.primary')) own = rows[i];
      var tr = tracks.getBoundingClientRect(), cs = getComputedStyle(tracks);
      /* by layout, not by a move in flight: the timeline panel's own transform (the move drawing it) taken back out */
      var tlp = document.getElementById('timeline-panel'), tf = tlp ? getComputedStyle(tlp).transform : 'none', ty = 0;
      if (tf && tf !== 'none' && typeof DOMMatrixReadOnly === 'function') { try { ty = new DOMMatrixReadOnly(tf).m42 || 0; } catch (e) { ty = 0; } }
      /* and by the list at its top: a dock that runs while a long list is still scrolled (before the collapse to one row, which leaves
         nothing to scroll) read the rows that much higher, and the picture took the room of the row (found by the tool rows' lane) */
      var sc = document.getElementById('timeline'), sy = sc ? sc.scrollTop : 0;
      var listTop = tr.top - ty + sy + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0);
      var h = (own || rows[0]).getBoundingClientRect().height;
      return Math.max(0, Math.round(listTop + h + 6 - mr.bottom));
    }
    /* an effects menu laid at the sheet line is up: the stage keeps its own height under it (see sheetLine) */
    function lineSheetOpen() {
      if (document.body.classList.contains('aic-open')) return true;   // s70 refuter 2: the AI chat is laid at the sheet line too (js/ai-chat.js place)
      return ['fx-browser', 'afx-browser', 'el-browser'].some(function (id) { var e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && e.getClientRects().length > 0; });
    }
    /* #1255 S70 A, the logger's check of 7931ee1a (change 1): ONE MOVE (MO1, "sheet and picture start and end together, no jump").
       The strips showed the transport bar and the shown row at their new place 50 ms into the page change while the picture and the
       sheet were still on their way (the sheet covering the row for ~150 ms; on the way back a band of background between them). Now
       the timeline panel (the transport and the row) rides the sheet's top edge by the same delta on the same 320 ms ease-out, and
       the picture's scale runs on the same clock. A GROWING stage (a shorter page) is committed first and each part drawn from where
       it was (FLIP); a SHRINKING one (a taller page) is drawn first on the old layout, from where each part is to where it will be,
       and the real layout is committed at the move's end, so the stage never leaves a band behind it. A second dock while a move is
       in flight toward the same stage lets it run (it used to start the sheet's move again from mid-way, so the sheet ran ahead of
       the picture); one toward another stage ends the move in flight first. Reduced motion: the step at once, the sheet's fade. */
    var hugRun = null, hugTl = null;
    /* the logger's check of 2d759f4d (must 1): after a move to a SHORTER page the selection box rested at its old size and its old
       offset from the picture's corner. Every render lays the box (js/canvas-edit.js update) by the preview's box ON SCREEN, and part
       way through a move that is the DRAWN box, the move's transform on it; a render in the move's first frames laid the box for the
       old picture and nothing laid it again at the end. So the move hands over the canvas's own LAYOUT box while it runs (the box it
       is laid in: the new one for a growing stage, which is committed first; the old one for a shrinking stage, until its end), and
       the box is laid by that (FM._hugSeam.canvasRect); the move's own transform then draws it riding the picture. */
    var hugCvRect = null;
    function hugStopAll() {
      if (hugAnim) { try { hugAnim.cancel(); } catch (e) {} hugAnim = null; }
      if (hugTl) { try { hugTl.cancel(); } catch (e) {} hugTl = null; }
      hugPicStop();
      hugCvRect = null;
    }
    /* a move's end, in one task: for a shrinking one its real layout, the sheet laid at its own top, and the transforms that drew
       them gone */
    function hugCommit(run) {
      if (!run || hugRun !== run) return;
      hugRun = null;
      hugStopAll();   // s70 refuter 3: the move's transforms gone BEFORE the re-fit, so it measures the layout and not the drawing
      if (run.shrink) {
        var app = document.getElementById('app');
        if (app) app.style.setProperty('--n-stage-h', run.S + 'px');
        hugRefit();
      }
      insp.style.top = run.top + 'px';
    }
    function hugWhenDone(run, parts) {   // the run ends when every part of it has (a part cut short counts as ended)
      hugRun = run;
      if (!parts.length) { hugCommit(run); return; }
      Promise.all(parts.map(function (a) { return a.finished.catch(function () {}); })).then(function () { hugCommit(run); });
    }
    function hugTlAnim(k0, k1, fill) {
      var tl = document.getElementById('timeline-panel');
      if (!tl || !tl.animate || Math.abs(k0 - k1) <= 0.5) return null;
      var a = tl.animate([{ transform: 'translateY(' + k0 + 'px)' }, { transform: 'translateY(' + k1 + 'px)' }], { duration: HUG_MS, easing: HUG_EASE, fill: fill || 'none' });
      a.id = 'insp-hug-tl';
      return a;
    }
    /* the picture drawn forward, on the old layout (where its box is rL), from the box it shows now (rA: rL itself, or where a move
       cut short had drawn it) to the box the committed layout will give it (rB) */
    function hugPicTo(rL, rA, rB) {
      hugPicStop();
      if (!rL || !rA || !rB || !(rL.width > 0 && rB.width > 0)) return;
      var vs = (FM.viewport && FM.viewport.scale) || 1;
      var k = function (X) {
        var s = X.width / rL.width, tx = (X.left - rL.left) / vs, ty = (X.top - rL.top) / vs;
        return (Math.abs(s - 1) < 0.002 && Math.abs(tx) < 0.5 && Math.abs(ty) < 0.5) ? null : { tx: tx, ty: ty, s: s };
      };
      var k0 = k(rA), k1 = k(rB);
      if (!k0 && !k1) return;
      hugPicAnim(k0, k1, 'forwards');
    }
    function hugDock(top0, cur) {
      if (!hugLook() || lineSheetOpen()) { hugOff(); return false; }
      var app = document.getElementById('app'), main = document.getElementById('main');
      if (!app || !main) return false;
      var keepTop = insp.style.top, tlp = document.getElementById('timeline-panel');
      /* where each part is DRAWN now (with a move in flight, part way): the sheet's top, the picture's box, the timeline's top. A
         dock that ends a move in flight hands these to the next move (cur), so it starts from them and nothing jumps */
      var pv0 = document.getElementById('preview'), r0 = cur ? cur.r0 : (pv0 ? pv0.getBoundingClientRect() : null);
      var H = window.innerHeight, from = cur ? cur.from : (insp.classList.contains('open') ? insp.getBoundingClientRect().top : -1);
      var tlV = cur ? cur.tl : (tlp ? tlp.getBoundingClientRect().top : 0);
      var mr = main.getBoundingClientRect(), below = hugBelow(top0, mr);   // the solo row and its gap, under the picture (no more)
      insp.style.top = 'auto'; insp.style.maxHeight = 'none';                          // the page's own height, measured once
      var need = Math.ceil(insp.getBoundingClientRect().height);
      /* the floor: a 390 x 844 phone's picture, or this phone's own 40svh where that is smaller (a short phone is never given less
         page than today) */
      var S = Math.max(Math.min(HUG_390, H * 0.40), Math.floor(H - mr.top - below - need));
      if (!(S > 0)) { insp.style.top = top0 + 'px'; return true; }
      if (hugRun) {
        if (Math.abs(S - hugRun.S) <= 2) { insp.style.top = keepTop; insp.style.maxHeight = 'none'; return true; }   // the same move: it runs on
        var ended = hugRun; insp.style.top = keepTop; hugCommit(ended);   // another one: the move in flight ends where it is drawn, then this one
        return hugDock(top0, { r0: r0, from: from, tl: tlV });
      }
      var was = mr.height, tlL = tlp ? tlp.getBoundingClientRect().top : 0;   // the timeline by layout (no move is in flight here)
      var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || document.hidden || !insp.animate
        || !insp.classList.contains('open') || !(from > 0) || from >= H - 1;
      var tiny = Math.abs(S - was) <= 2;   // a stage a pixel or two off is set at once: not a move
      document.body.classList.add('n-hug');
      if (S < was - 0.5 && !calm && !tiny) {
        /* SHRINKING: where everything will be, measured once on the committed layout, then the old layout put back for the move */
        app.style.setProperty('--n-stage-h', S + 'px'); hugRefit();
        var r1 = pv0 ? pv0.getBoundingClientRect() : null, tl1 = tlp ? tlp.getBoundingClientRect().top : 0;
        var top1 = Math.round(main.getBoundingClientRect().bottom + below);
        app.style.setProperty('--n-stage-h', was + 'px'); hugRefit();
        var rL = pv0 ? pv0.getBoundingClientRect() : null;   // the picture's box by the old layout, which the move is drawn on
        insp.style.maxHeight = 'none';
        hugStopAll();
        hugMove(from, top1);
        hugTl = hugTlAnim(tlV - tlL, tl1 - tlL, 'forwards');
        hugPicTo(rL, cur ? r0 : rL, r1);
        if (hugPics.length) hugCvRect = rL;   // the canvas's layout box until the move's end (FM._hugSeam.canvasRect)
        hugWhenDone({ S: S, top: top1, shrink: true }, [hugAnim, hugTl].concat(hugPics).filter(Boolean));
        return true;
      }
      /* GROWING (or no change of stage): the real layout first, then each part drawn from where it was */
      app.style.setProperty('--n-stage-h', S + 'px');
      var moved = Math.abs(main.getBoundingClientRect().height - was) > 0.5;
      if (moved) hugRefit();
      var top = Math.round(main.getBoundingClientRect().bottom + below);
      insp.style.maxHeight = 'none';
      hugStopAll();
      if (moved && !calm && !tiny) {
        hugPic(r0);
        var tlNow = tlp ? tlp.getBoundingClientRect().top : 0;
        hugTl = hugTlAnim(tlV - tlNow, 0);
      }
      hugMove(from, top);   // the sheet laid at `top`, or for its move from the higher of its two tops (hugMove)
      var parts = [hugAnim, hugTl].concat(hugPics).filter(Boolean);
      if (!calm && parts.length) hugWhenDone({ S: S, top: top, shrink: false }, parts);
      return true;
    }
    FM._hugSeam = { on: function () { return document.body.classList.contains('n-hug'); }, min: HUG_390,
      run: function () { return hugRun ? { S: hugRun.S, top: hugRun.top, shrink: hugRun.shrink } : null; },
      /* the preview's layout box while a move draws it elsewhere (null otherwise, and always with the look off or on a computer) */
      canvasRect: function () { return hugRun && hugCvRect ? hugCvRect : (FM._rideBox && FM._rideBox()) || null; },   // …or Export's, while its sheet's move has it (js/export-card.js, #1387 8)
      settle: function () {   // suite seam: the move in flight run to its end at once
        if (hugRun) { hugCommit(hugRun); return; }
        if (hugAnim) { try { hugAnim.finish(); } catch (e) {} }
        if (hugTl) { try { hugTl.finish(); } catch (e) {} }
        hugPics.slice().forEach(function (a) { try { a.finish(); } catch (e) {} });
      } };
    /* s70 refuter 2: a sheet laid at the line gives the hug up while it is up (lineSheetOpen); when the AI chat goes (js/ai-chat.js
       hide) the open sheet docks again at once, so it hugs its page again rather than waiting for the next refresh. The look off, a
       computer, Simple, or no open sheet: nothing. */
    FM._hugSeam.redock = function () { if (hugLook() && insp.classList.contains('open')) { try { dockSheet(); } catch (e) {} } };
    FM._hugSeam.markScale = hugMarkScale;   // Departure 6: the move's scale this frame, which a painted mark divides its size by
    var pageNew = false;   // #1381 (3): the page just drawn is another one, so its first dock leaves the sheet at the top
    function dockSheet() {   // a dock lays the sheet out again and never moves what he is reading (see FM.inspector.refresh, above)
      var at = pageNew ? 0 : insp.scrollTop;
      dockNow();
      if (at && insp.scrollTop !== at) insp.scrollTop = at;
    }
    function dockNow() {
      /* SIMPLE MODE (#1243 rule 3, his words 8 Nov: "when you open up any of these sub menus, I want the first menu to go away"): in Simple
         the sheet docks at the sheet line, the stage's bottom edge, and covers the play row, the timeline and the bar, whose job is done
         while a panel is up; the stage keeps its size (styles.css). Full docks under its one solo row, which Simple never shows. */
      const smProject = !!(FM.simpleTools && FM.simpleTools.projectPanel && FM.simpleTools.projectPanel());   // #1243 S12: Look's panel, nothing selected
      const smDock = !!(FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.simpleTimeline && (smProject || (document.body.classList.contains('sm-has-sel') && (FM.selectionIds ? FM.selectionIds().length === 1 : true))));
      /* SU1 #5 (refers to #980): Simple's docked sheet scrolls its BODY (#inspector), not its frame — styles.css, the
         `#inspector-panel.sm-sheet` block, says why. Marked here, where the sheet becomes Simple's, and taken off here for Full's
         sheet and in close(). So on the way INTO Simple, when inspector.js's band keeps Full's sheet scroll (bandKept, queue 980),
         the sheet is still laid out as Full's; and the CSS also asks for body.ed-simple, so it can never shape Full's sheet. */
      insp.classList.toggle('sm-sheet', isPhone() && smDock);
      if (isPhone() && smDock) {
        hugOff();   // #1255 S70 A is Full's: Simple's sheet keeps its own line
        const b = sheetLine();
        if (b > 0) { insp.style.top = Math.min(b, window.innerHeight - 120) + 'px'; insp.style.maxHeight = 'none'; return; }   // 328 px of panel at 380×800, 328 at 320×568 (the line at 240); the 120 px floor is a guard
      }
      if (!isPhone() || !document.body.classList.contains('m-editing')) { fltOff(); hugOff(); insp.style.top = ''; insp.style.maxHeight = ''; return; }
      if (FM.inspector && FM.inspector.filtersOpen && FM.inspector.filtersOpen()) hugOff();   // #1255 S70 A: the Filters tab keeps today's dock
      const stale = document.getElementById('insp-done');   // queue 835: a row built before this change
      if (stale) stale.remove();
      var tracks = document.getElementById('tl-tracks');
      /* DOCK TO THE ROWS, NOT TO THE CONTAINER (queue 433 clause 1). Ezra, with the band circled:
         "Wasted space here". Measured at 380px: the clip's row ended at y=485 and the sheet started at
         541 — a 56px strip of nothing between a clip and its own options, one and a third rows tall.
         It is not a margin and nothing is broken: `#tl-tracks` carries
         `padding-bottom: calc(52px + safe-area)` so you can drag a layer past the last one and so the
         list can scroll clear of the home bar. That padding is scroll room for a LIST — and this dock
         only ever runs in the single-selection solo view, where exactly one row is drawn and there is
         no list to scroll. So the sheet was measuring an allowance for content that does not exist.
         Measuring the last ROW instead leaves the padding doing its job everywhere it has one. */
      var bottom = 0;
      if (tracks) {
        var rows = tracks.querySelectorAll('.track-row, .tl-addrow');
        for (var i = 0; i < rows.length; i++) bottom = Math.max(bottom, rows[i].getBoundingClientRect().bottom);
        // No rows at all (an empty project) → the container is the only thing there is to measure.
        if (!bottom) bottom = tracks.getBoundingClientRect().bottom;
      }
      var top = Math.min(Math.round(bottom + 6), Math.round(window.innerHeight * 0.66));
      if (fltApply(top)) return;   // #1243 F9: the Filters tab is laid out from the sheet line and lowered to here by a transform
      if (hugDock(top)) return;    // #1255 S70 A: under the look the sheet hugs its page and the picture takes the rest
      insp.style.top = top + 'px';
      insp.style.maxHeight = 'none';
    }
    /* ═══ #1243 F9 — FILTERS GROWS AS YOU SWIPE, AND OPENS GROWN FROM ADD EFFECT ═══════════════════════════════════════
       His words: "going from the visual effects menu and pressing add effect and then tapping on the filters menu… it makes it
       really small… When you start to swipe up… the filters menu should then expand… to the same level where the visual menu
       would go… swipe back up to the top… it shrinks again… from add effect → filters… automatically have it expanded…
       seamless… switching… from the preview area… can still stay small… make sure… it looks really good."
       The plan's recommended A: while the docked sheet shows the Filters tab (FM.inspector.filtersOpen) it is laid out ONCE from
       the sheet line (sheetLine, the stage's bottom: where the visual menu stops, #1243 F10) and lowered to its docked top by a
       transform (--insp-drop), so growing and shrinking is one 280 ms ease-out transform and the filter rows are never laid out
       again per frame. Grown once the list has scrolled past 24 px; shrunk again only when a scroll that went past 24 comes
       back to the top and rests there 80 ms — so a sheet opened grown (Add effect → Filters asks for it, FM._fltOpen) stays
       grown until he has scrolled down and back. The Effects card's own Filters tab opens it small, as he asked. Leaving the
       tab, deselecting or a PC width drops it (fltOff) and the dock is today's. */
    var flt = { pend: null, grown: false, past: false, drop: 0, idle: 0 };
    function fltSet(drop) { insp.style.setProperty('--insp-drop', Math.max(0, Math.round(drop)) + 'px'); }
    // on and off with no motion (the top jumps in the same frame the transform makes up for it), then the motion handed back
    function fltStill(fn) {
      insp.style.transition = 'none';
      fn();
      void insp.offsetHeight;
      requestAnimationFrame(function () { insp.style.transition = ''; });
    }
    function fltOff() {
      if (!flt || !insp) return;   // a dock before this block has run
      clearTimeout(flt.idle);
      flt.pend = null;
      if (!insp.classList.contains('insp-flt')) return;
      fltStill(fltClear);
    }
    function fltClear() { insp.classList.remove('insp-flt'); insp.style.removeProperty('--insp-drop'); insp.style.removeProperty('--insp-drop-max'); }
    /* review R5: the sheet is CLOSING (nothing selected), so the Filters state goes with it, in the close's own motion — not by
       fltOff on the next selection, whose no-motion step would then swallow that sheet's slide up. */
    function fltDrop() {
      if (!flt || !insp) return;
      clearTimeout(flt.idle);
      flt.pend = null;
      fltClear();
    }
    function fltApply(dockTop) {
      if (!flt || !insp) return false;
      var tabs =FM.inspector && FM.inspector.filtersOpen && FM.inspector.filtersOpen();
      /* #1255 S70 A (the logger's check of 7931ee1a, change 1): the line is read only for the Filters tab, which is laid out from it.
         Read on every dock, it gave the hug's stage back (sheetLine) and the dock hugged again at once, so a second dock in the same
         burst (refreshAll's, after the inspector's own) found the sheet already at its new top and restarted the move without it */
      if (!tabs) { fltOff(); return false; }
      var line = sheetLine();
      if (!(line > 0) || line >= dockTop) { fltOff(); return false; }
      var entering = !insp.classList.contains('insp-flt');
      if (entering || flt.pend) { flt.grown = flt.pend === 'tall'; flt.past = false; flt.pend = null; }
      flt.drop = dockTop - line;
      var bar = insp.querySelector('#inspector .fxmode');
      if (bar) insp.style.setProperty('--flt-tabs-h', Math.round(bar.getBoundingClientRect().height) + 'px');
      var put = function () {
        insp.classList.add('insp-flt');
        insp.style.top = line + 'px';
        insp.style.maxHeight = 'none';
        insp.style.setProperty('--insp-drop-max', Math.max(0, Math.round(flt.drop)) + 'px');   // review R3: the list's room under the lowered edge (styles.css)
        fltSet(flt.grown ? 0 : flt.drop);
      };
      if (entering) fltStill(put); else put();
      return true;
    }
    if (insp) insp.addEventListener('scroll', function () {
      if (!insp.classList.contains('insp-flt')) return;
      var y = insp.scrollTop;
      clearTimeout(flt.idle);
      if (y > 24) { flt.past = true; if (!flt.grown) { flt.grown = true; fltSet(0); } return; }
      if (y <= 0 && flt.past && flt.grown) flt.idle = setTimeout(function () {
        if (insp.scrollTop > 0 || !insp.classList.contains('insp-flt')) return;
        flt.grown = false; flt.past = false; fltSet(flt.drop);
      }, 80);
    }, { passive: true });
    /* The inspector says which way the next Filters tab opens (openFxTab: grown from Add effect, small otherwise), and asks for
       a re-dock whenever the Filters tab comes or goes (the end of its refresh), so leaving it re-docks at once. */
    FM._fltOpen = function (tall) { flt.pend = tall ? 'tall' : 'small'; };
    FM._fltSync = function () {
      if (!isPhone()) return;
      var want = !!(FM.inspector && FM.inspector.filtersOpen && FM.inspector.filtersOpen());
      var on = insp.classList.contains('insp-flt');
      if (on && !want) fltOff();   // whichever dock runs next, the Filters transform is gone first
      if (want !== on || (want && flt.pend)) { try { dockSheet(); } catch (e) {} }
    };
    /* ⚠️ THE DOCK HAS TO RUN AFTER AN ADD TOO (queue 531), and this is the SAME root cause as #523.
       Ezra: *"When you add a layer and it instantly opens up it leaves this gap untill you start
       editing … The gap between the editor and the timeline I mean"*.
       `dockSheet` was only ever reached from the `FM.selectLayer` wrapper below — but every layer
       CREATOR (`addTextLayer`, `addCamera`, `addAdjustmentLayer` and a dozen more) writes
       `FM.scene.selectedId` DIRECTLY and calls `refreshAll()`, never touching `selectLayer`. So an added
       layer opened its panel with whatever `top` the last dock left behind and nothing re-measured it.
       MEASURED at 380px: after `FM.addTextLayer()` the panel sits at a stale `top: 6px` and is still
       there 1.4s later — it does not self-correct. One real `selectLayer` moves it to 491px, which is
       exactly "until you start editing".
       Exposed rather than duplicated, and called from `refreshAll` — the one place every creator does
       go through. It self-guards (not a phone, or not editing → it clears its own inline styles), so
       calling it from a shared path is safe. */
    FM._dockSheet = function () { try { dockSheet(); } catch (e) {} };
    window.addEventListener('resize', function () { if (isPhone() && document.body.classList.contains('m-editing')) { syncClipName(); requestAnimationFrame(dockSheet); } });

    // ---------- Mobile chrome: top bar + green + FAB + Add sheet ----------
    function clickHidden(id) { var b = document.getElementById(id); if (b) b.click(); }

    // mirror the build version onto the phone top bar so Ezra can confirm he's on the latest deploy
    var verM = document.getElementById('ver-m');
    var verSrc = document.querySelector('.ver');
    if (verM && verSrc) { var vm = verSrc.textContent.match(/v[\d.]+/); verM.textContent = vm ? vm[0] : ''; }

    // project name field (mirrors the desktop #proj-name + FM.scene.project.name)
    var pnM = document.getElementById('proj-name-m');
    function syncProjName() { if (pnM && document.activeElement !== pnM) pnM.value = (FM.scene.project.name || 'Untitled'); }
    if (pnM) {
      syncProjName();
      FM.nameField(pnM, function () { return FM.projectNamer(pnM); });   // js/app.js: said to the computer's fields too
    }
    if (typeof FM.refreshAll === 'function') {   // keep it synced on load / undo / restore
      var origRefresh = FM.refreshAll;
      FM.refreshAll = function () {
        syncEditingClass();   // BEFORE origRefresh's rebuild (drives --head-w; see the selectLayer note)
        var r = origRefresh.apply(this, arguments);
        syncProjName();
        // The sheet itself was settled by the inspector refresh inside origRefresh. Only the docked
        // position needs the extra frame, once the new content has given the sheet its height.
        if (isPhone() && document.body.classList.contains('m-editing')) requestAnimationFrame(dockSheet);
        return r;
      };
    }

    var mBack = document.getElementById('m-back');
    if (mBack) mBack.addEventListener('click', function () {
      // The bar belongs to the selection → back LEAVES the selection, it does not leave the project.
      // Without this the arrow beside a live multi-selection went to the home screen (v5.71).
      if (isPhone() && document.body.classList.contains('sel-mode')) { FM.selectLayer(null); return; }
      if (isPhone() && document.body.classList.contains('m-editing')) { FM.selectLayer(null); return; }   // Back = deselect the clip
      if (FM.groupContext && FM.exitGroup) { FM.exitGroup(); return; }   // back out of the Edit Group timeline first
      // Back from the editor = the home screen (project browser). The old file menu's actions
      // moved there: Import/Export live on home (⋯ + per-project menu); reset = delete the project.
      if (FM.home) { FM.home.open(); return; }
      var r = mBack.getBoundingClientRect();
      if (FM.contextMenu) FM.contextMenu.show(r.left, r.bottom + 4, [
        { label: 'Open project…', action: function () { if (FM.storage && FM.storage.importFile) FM.storage.importFile(); } },
        { label: 'Save project', action: function () { if (FM.storage && FM.storage.exportFile) FM.storage.exportFile(); } },
        // 'Save frame (PNG)' now lives in Export ▸ Format ▸ "This frame (PNG)", the same place the
        // desktop menu sends you — Ezra asked for it to be there, not in two menus at once.
        { sep: true },
        { label: 'Shortcuts', action: function () { if (FM.shortcuts) FM.shortcuts.toggle(); } },
      ]);
    });
    var mSettings = document.getElementById('m-settings');
    if (mSettings) mSettings.addEventListener('click', function () { if (FM.cogTurn) FM.cogTurn(mSettings); clickHidden('btn-canvas'); });   // queue 946: it turns, like PC's
    var mExport = document.getElementById('m-export');
    if (mExport) mExport.addEventListener('click', function () { clickHidden('btn-export'); });
    /* No notes button on the phone BAR (queue 139). One was added and the suite caught the hazard:
       any extra control in that group shifts the settings cog sideways into the spot the delete bin
       occupies in select mode — "a thumb going where it has always gone hits delete". The phone reaches
       the notepad through Settings, which is where every other project-level action already lives. */

    // Add sheet
    var addFab = document.getElementById('add-fab');
    var addSheet = document.getElementById('add-sheet');
    var addGrab = document.getElementById('add-grab');
    var addGrid = document.getElementById('add-grid');
    /* THE SHEET REDRAWS EACH TIME IT OPENS (BUG-HUNT: "Turning on Demo mode does not blank the phone Add
       sheet's media tiles — filenames and thumbnails of personal media stay on screen").
       It was rendered exactly once, at init. Demo mode is only read while a card is BUILT, and the body
       is only rebuilt when you change tab or type in the search — so turning the setting on and coming
       back to the project reopened the sheet still showing "Holiday_Bali_2024.mp4" and the clip's own
       frame, which is precisely the exposure the setting exists to prevent, during the screen recording
       it was just switched on for. Nothing said the setting had not applied.
       Re-rendering here rather than subscribing to the settings listener, because `render()` also runs
       for the PC inspector and a listener added there would leak one per re-render. The menu remembers
       its tab and page, so a redraw returns to where you were — only the CONTENT is re-derived. */
    /* #1243 F5 — "an animation to close… the add layer on the complex editor whenever you actually add something… takes so
       long… instantly disappears and shows you your thing". A tile that ADDS closes the sheet at once (closeAddNow, below), and
       since #1328 so does every TAP that closes it: outside it (js/app.js), its grab line, the +. A SWIPE still slides it down from
       the finger (queue 773), and so does whatever closes it without a tap: a panel rising over it, the window gone wide, onClose. */
    var addOpts = { variant: 'sheet', onAfterAdd: function () { closeAddNow(); }, onClose: closeAdd };
    function redrawAdd() { if (addGrid && FM.addMenu) FM.addMenu.render(addGrid, addOpts); }
    /* Publish the canvas's bottom edge as the sheet's top (queue 404). Measured rather than derived from
       a constant, because the stage's height depends on the project's aspect and on whether the layout is
       phone or PC — the same reason js/timeline.js measures its own panel instead of reading a variable. */
    function syncAddSheetTop() {
      var stage = document.getElementById('stage');
      if (!addSheet) return;
      if (!stage || !isPhone()) { addSheet.style.removeProperty('--add-sheet-top'); return; }
      var b = stage.getBoundingClientRect().bottom;
      addSheet.style.setProperty('--add-sheet-top', Math.max(0, Math.round(b)) + 'px');
    }

    /* ═══ THE ADD MENU GROWS OUT OF WHERE YOU TAPPED (queue 1084, half a) ═══════════════════════════════════════════════
       Ezra, 6 Oct: "wherever you touched from it basically expands out from where you touched … It will like pulse out from
       like a circle outwards but like in a nice looking way and it'll be fairly quick" — and "just have a toggle switch to
       change the two modes in the settings". His pick, 7 Oct: "i want the circle one for when a project is empty" (option a,
       260 ms, tools/design/1084-add-anim on design/1084-add-anim); "b" for the add row with layers is the next block
       (stretchAdd, queue 1084 half b), behind the same switch.
       ONE DOOR ASKS FOR IT: js/timeline.js openFromArea (the empty project's area, its big +, Enter on it) passes
       { grow: true, origin: {x, y} } — the finger, or for a key the +'s centre (the slim row's door, openFromRow, asks for
       the stretch below instead). Every other caller passes nothing and gets the old path, untouched. The setting is
       FM.settings 'addMenuGrow' (on by default since his 21 Oct rule; off gives today's slide-up); reduced motion never grows — the menu arrives exactly as
       it does today.
       HOW: `.add-grow` goes on BEFORE `.open`, so no style pass ever sees `.open` without it (that would start the swing,
       fm-hinge-up); `#add-sheet.open.add-grow` (styles.css) turns the swing and the slide off, so the sheet sits where it
       rests and a clip-path circle reveals it: circle(0 at the tap) → a circle past the farthest corner, 260 ms, the
       prototype's ease-out. Its contents fade in from 30%. Two rings ride the circle's edge in the rim lights' colours
       (.add-grow-ring, a fixed sibling OVER the sheet — inside it the clip would cut their glow in half): the glowing line
       becomes the edge of the growing shape, so no lap runs round the rim on top of it (timeline.js skips menuRim).
       CLOSE (the plan: "the same shape in reverse, back to the point"): the circle runs back to the tap point at 80% of
       the time, contents gone by 40%, with the sheet held where it rests; then it is moved off the screen BEFORE the clip is
       dropped, so no frame shows the whole sheet. (#1328: a TAP no longer closes it this way, it is gone at once, closeAddNow;
       this is the close of whatever is not a tap.) A swipe down still slides it away from where the finger left it (#773).
       Everything here is numbers: nothing user-supplied reaches any markup. */
    var GROW_MS = 260;                                   // his pick, a at 260 ms (7 Oct; shown 260 and 340, did not object)
    var GROW_EASE = 'cubic-bezier(.3,.55,.3,1)';         // the prototype's open
    var SHRINK_EASE = 'cubic-bezier(.5,0,.85,.35)';      // …and its close
    var GROW_TOP_PAD = 40;   // the glass sheet's shadow (0 24px 60px) shows ~36px above its top edge: the circle ends past it, so dropping the clip changes nothing
    function growOn() {
      if (!isPhone()) return false;
      try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (e) {}
      return !!(FM.settings && FM.settings.get && FM.settings.get('addMenuGrow') === true);
    }
    // the radius that reaches the sheet's farthest corner (and the shadow over its top edge) from (ox, oy)
    function growRadius(ox, oy, W, H) {
      var t = -GROW_TOP_PAD;
      return Math.ceil(Math.max(Math.hypot(ox, oy - t), Math.hypot(W - ox, oy - t), Math.hypot(ox, H - oy), Math.hypot(W - ox, H - oy)));
    }
    function growCircle(r, ox, oy) { return 'circle(' + (+r).toFixed(1) + 'px at ' + (+ox).toFixed(1) + 'px ' + (+oy).toFixed(1) + 'px)'; }
    function growKids() { return [].slice.call(addSheet.children); }
    // the sheet's box now, and the origin inside it (clamped: a point just off the box grows from its edge)
    function growBox(o) {
      var r = addSheet.getBoundingClientRect();
      var ox = Math.max(0, Math.min(r.width, (+o.x) - r.left)), oy = Math.max(0, Math.min(r.height, (+o.y) - r.top));
      return { r: r, ox: ox, oy: oy, R: growRadius(ox, oy, r.width, r.height) };
    }
    /* Every trace of a circle goes: its animations (the sheet's clip, the contents' fades, the rings), the rings, the class,
       the remembered origin. Safe to call at any time; the old path calls it before it runs, so it never meets a clip. */
    function endGrow() {
      (addSheet._growAnims || []).forEach(function (a) { try { a.cancel(); } catch (e) {} });
      addSheet._growAnims = null;
      if (addSheet._growRing && addSheet._growRing.parentNode) addSheet._growRing.parentNode.removeChild(addSheet._growRing);
      addSheet._growRing = null;
      addSheet._grow = null;
      addSheet.classList.remove('add-grow');
    }
    function growAdd(o) {
      // asked to grow with no point: from the middle of its bottom edge
      if (!o || !isFinite(+o.x) || !isFinite(+o.y)) {
        var b0 = addSheet.getBoundingClientRect();
        o = { x: b0.left + b0.width / 2, y: b0.bottom };
      }
      var g = growBox(o);
      if (!(g.r.width > 0) || !(g.r.height > 0)) { endGrow(); return; }
      var anims = [];
      var clip = addSheet.animate([{ clipPath: growCircle(0, g.ox, g.oy) }, { clipPath: growCircle(g.R, g.ox, g.oy) }], { duration: GROW_MS, easing: GROW_EASE });
      clip.id = 'fm-add-grow';
      anims.push(clip);
      growKids().forEach(function (k) { anims.push(k.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: GROW_MS, easing: 'ease-out' })); });
      // the lit edge: two rings, each exactly the circle's size at every moment (same length, same easing, scale 0 → 1)
      var host = document.createElement('div');
      host.className = 'add-grow-ring';
      host.setAttribute('aria-hidden', 'true');
      // the sheet's own left/top (resolved px), so the ring box shares its containing block whatever an ancestor does
      var scs = getComputedStyle(addSheet);
      host.style.left = scs.left; host.style.top = scs.top;
      host.style.width = g.r.width + 'px'; host.style.height = g.r.height + 'px';
      ['is-lead', 'is-trail'].forEach(function (cls) {
        var d = document.createElement('i');
        d.className = cls;
        d.style.width = d.style.height = (2 * g.R) + 'px';
        d.style.left = (g.ox - g.R) + 'px'; d.style.top = (g.oy - g.R) + 'px';
        host.appendChild(d);
      });
      addSheet.parentNode.insertBefore(host, addSheet.nextSibling);
      var TRAIL_MS = Math.round(GROW_MS * 1.18);
      anims.push(host.children[0].animate([{ transform: 'scale(0)', opacity: 0.95 }, { opacity: 0.75, offset: 0.6 }, { transform: 'scale(1)', opacity: 0 }], { duration: GROW_MS, easing: GROW_EASE, fill: 'forwards' }));
      anims.push(host.children[1].animate([{ transform: 'scale(0)', opacity: 0 }, { opacity: 0.5, offset: 0.15 }, { transform: 'scale(1)', opacity: 0 }], { duration: TRAIL_MS, easing: GROW_EASE, fill: 'forwards' }));
      addSheet._growRing = host;
      // TEARDOWN IS A TIMER (as #571 / #964): animations do not advance in a backgrounded tab, and a node waiting on them would live on
      setTimeout(function () { if (host.parentNode) host.parentNode.removeChild(host); if (addSheet._growRing === host) addSheet._growRing = null; }, TRAIL_MS + 120);
      addSheet._grow = { x: +o.x, y: +o.y };   // the point, in the viewport: the close runs back to it
      addSheet._growAnims = anims;
    }
    function shrinkAdd() {
      var g = growBox(addSheet._grow);
      // from where it IS: a close mid-growth runs back from the radius it had reached, not from full size
      var m = /^circle\(\s*([-+\d.eE]+)px/.exec(getComputedStyle(addSheet).clipPath || '');
      var r0 = m ? Math.min(g.R, Math.max(0, +m[1])) : g.R;
      var kids = growKids(), op = kids.map(function (k) { return +getComputedStyle(k).opacity; });
      (addSheet._growAnims || []).forEach(function (a) { try { a.cancel(); } catch (e) {} });
      if (addSheet._growRing && addSheet._growRing.parentNode) addSheet._growRing.parentNode.removeChild(addSheet._growRing);
      addSheet._growRing = null;
      addSheet.classList.add('closing');
      addSheet.style.transition = 'none';
      addSheet.style.transform = 'translateY(0)';   // held where it rests while the circle closes on it
      addSheet.classList.remove('open');
      document.body.classList.remove('add-open');
      var D = Math.max(60, Math.round(GROW_MS * 0.8 * (g.R > 0 ? r0 / g.R : 1)));
      var anims = [];
      var clip = addSheet.animate([{ clipPath: growCircle(r0, g.ox, g.oy) }, { clipPath: growCircle(0, g.ox, g.oy) }], { duration: D, easing: SHRINK_EASE, fill: 'forwards' });
      clip.id = 'fm-add-shrink';
      anims.push(clip);
      kids.forEach(function (k, i) { anims.push(k.animate([{ opacity: isFinite(op[i]) ? op[i] : 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], { duration: D, easing: 'ease-in', fill: 'forwards' })); });
      addSheet._growAnims = anims;
      if (addSheet._closeTimer) clearTimeout(addSheet._closeTimer);
      addSheet._closeTimer = setTimeout(function () {
        addSheet._closeTimer = 0;
        if (addSheet.classList.contains('open')) return;   // reopened in between — openAdd already tidied
        addSheet.style.transform = '';                     // off the screen FIRST (the base rule's translateY(100%), no transition)…
        void addSheet.offsetHeight;
        endGrow();                                         // …THEN drop the clip, so no frame shows the whole sheet
        addSheet.style.transition = '';                    // nothing is moving now, so this starts no slide
        addSheet.classList.remove('closing');
      }, D + 30);
    }

    /* ═══ …AND ON A PROJECT WITH LAYERS THE "TAP TO ADD A LAYER" ROW STRETCHES INTO IT (queue 1084, half b) ════════════════
       Ezra, 6 Oct: "if you're actually in the middle of editing … you tap on the tap to add layer bar … the tap to add layer
       basically expands up and down until it's created that menu like it'll just like expand from where it was on the
       timeline to fill up the screen area where it's supposed to be". His pick, 7 Oct: "i want b for when u are pressing the
       add layer, although the preview u sent is buggy and needs work for b". So b was redrawn as D4b (branch
       design/1084-add-anim fe6a1548: tools/design/1084-add-anim/b-row-expands.html and the D4b table in its README) and sent
       at 300 and 380 ms, 300 recommended. Built to D4b at STRETCH_MS, behind the SAME switch as the circle (growOn: a phone,
       motion allowed, Settings › Add menu grows from your tap). With the switch off openAdd takes the old path and the row's
       slide-up is the one it always was; less motion gets today's menu too, as the circle's does.
       THE SHAPE, one line per D4b fix:
       - THE ROW IS THE GROWING SHAPE. The sheet starts clipped to the row's own box (clip-path inset, the row's 10 px corners),
         in the row's own colour laid solid over the timeline, and its top and bottom edges move outward to the whole sheet —
         past its top by the shadow's reach (GROW_TOP_PAD, as the circle), so dropping the clip changes nothing. GROW_EASE, the
         prototype's ease-out.
       - OPAQUE AND UNBLURRED WHILE IT MOVES (the old b smeared the timeline through a moving, blurred, see-through sheet): the
         stretch holds backdrop-filter at none and a solid colour (the sheet's own tint, opaque); once nothing moves the sheet
         crossfades to its resting look (the glass tint and blur) over STRETCH_SETTLE_MS.
       - THE ROW'S DASHED EDGE AND ITS PRESS LIGHT RIDE THE MOVING EDGE (.add-stretch-edge, a fixed sibling over the sheet, its
         box animated through the clip's own numbers): it starts as the row's own faint dashes, lights in the #616 press band's
         colours and fades by the end, where the sheet's own top rim takes over. That is clause 4's hand-over: js/timeline.js
         stops the row's press band the moment the row becomes the shape, so there is one light, and it is on the edge.
       - THE ROW'S + AND WORDS STAY WHERE THEY WERE for the first 35% (.add-stretch-skin, a snapshot of the row drawn over the
         shape), so nothing is blank where the row was.
       - A PLAIN DIM BEHIND (.add-stretch-dim, no blur, STRETCH_DIM), held while the menu is up.
       - THE MENU'S CONTENTS FADE IN ONCE, over the last 40%.
       - CLOSE IS THE SAME ANIMATION OBJECTS PLAYED BACKWARDS (reverse()), so the curve is identical both ways and nothing
         toggles: the contents go first, then the shape shrinks back onto the row — onto where the row is NOW (a pick adds a
         layer and the rebuilt timeline moves the row a slot), the same objects re-aimed with setKeyframes first. (#1328: not on
         a tap, which closes it at once, as the circle's note says.) A swipe down still slides it away from the finger (#773).
       Everything that holds it (fill: both) is cancelled by endStretch, which every way out runs. Everything here is numbers,
       colours the page computed, or a clone of the app's own row; nothing user-supplied reaches any markup. */
    var STRETCH_MS = 300;   // his speed for b: D4b was sent at 300 and 380 ms, 300 recommended (7 Oct). Change this one number.
    var STRETCH_SETTLE_MS = 120;   // the opaque panel's crossfade to the sheet's own glass, once the stretch has stopped
    var STRETCH_DIM = 'rgba(2, 6, 10, .55)';   // D4b's plain dim behind the menu; '' draws none
    var STRETCH_LIT = 'rgba(150, 232, 255, .8)';   // the #616 press band's colour, now on the moving edge
    var STRETCH_GLOW = '0 0 14px 0px rgba(150, 232, 255, .5)';
    function stretchPx(n) { return (+n).toFixed(1) + 'px'; }
    // a colour as [r, g, b, a]: rgb() / rgba() as the page computes them, or #rgb / #rrggbb (a custom property); else null
    function stretchRGBA(c) {
      c = String(c || '').trim();
      var m = /^rgba?\(([^)]*)\)$/i.exec(c);
      if (m) {
        var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
        if (p.length < 3 || !isFinite(p[0]) || !isFinite(p[1]) || !isFinite(p[2])) return null;
        return [p[0], p[1], p[2], p.length > 3 && isFinite(p[3]) ? p[3] : 1];
      }
      m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
      if (!m) return null;
      var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
    }
    function stretchSolid(c) { return 'rgb(' + Math.round(c[0]) + ', ' + Math.round(c[1]) + ', ' + Math.round(c[2]) + ')'; }
    // the one opaque colour that looks like `tint` laid over `ground` (the prototype's over()), so the shape starts as the row
    function stretchOver(tint, ground) {
      var a = Math.max(0, Math.min(1, tint[3]));
      return [tint[0] * a + ground[0] * (1 - a), tint[1] * a + ground[1] * (1 - a), tint[2] * a + ground[2] * (1 - a), 1];
    }
    // what the row is drawn on: its nearest ancestor that paints a colour of its own, else the app's ground
    function stretchGround(el) {
      for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
        var c = stretchRGBA(getComputedStyle(n).backgroundColor);
        if (c && c[3] > 0.5) return c;
      }
      return stretchRGBA(getComputedStyle(document.documentElement).getPropertyValue('--bg')) || [14, 19, 32, 1];
    }
    // where the row is, as insets of the sheet's box sr (clamped: a row half scrolled out starts at the sheet's edge), or null
    function stretchBox(row, sr) {
      if (!row || !row.isConnected || !row.getBoundingClientRect) return null;
      var rr = row.getBoundingClientRect();
      if (!(rr.width > 0) || !(rr.height > 0) || !(sr.width > 0) || !(sr.height > 0)) return null;
      var t = Math.max(0, Math.min(sr.height, rr.top - sr.top));
      var l = Math.max(0, Math.min(sr.width, rr.left - sr.left));
      var b = Math.max(0, Math.min(sr.height - t, sr.bottom - rr.bottom));
      var r = Math.max(0, Math.min(sr.width - l, sr.right - rr.right));
      return { t: t, r: r, b: b, l: l, rad: parseFloat(getComputedStyle(row).borderTopLeftRadius) || 10 };
    }
    /* The sheet's box in its containing block (left/top as the sheet itself resolves them), and that block's corner in the
       viewport — (0, 0) unless an ancestor moves it — so the fixed pieces beside the sheet land where the sheet's own
       numbers say, as the circle's rings do. Read with the sheet at rest (.open + .add-grow: no swing, no slide). */
    function stretchGeom(st) {
      var sr = addSheet.getBoundingClientRect(), scs = getComputedStyle(addSheet);
      st.sheet = { x: parseFloat(scs.left) || 0, y: parseFloat(scs.top) || 0, w: sr.width, h: sr.height };
      st.cb = { x: sr.left - st.sheet.x, y: sr.top - st.sheet.y };
      return sr;
    }
    /* #1243 G8 — "the animation for it expanding… could… use a bit of improvement… how it expands out from the tap to add layer…
       doesn't… feel like… the way I described it to you before." What he described (#1084, 6 Oct): "the tap to add layer
       basically expands up and down until it's created that menu like it'll just like expand from where it was on the timeline
       to fill up the screen area where it's supposed to be". The plan's recommended A, "the bar grows into the menu":
       - it starts from THE BAR HE SEES — the dashed ::before box between --ar-x0 and --ar-x1, its 10 px corners — not the
         row's whole layout box with the + column (stretchBarBox);
       - the bar WIDENS to the menu's sides over the first 30% (STRETCH_WIDE) while its top and bottom move out over all of it;
       - the real row is hidden while it moves, so there is one bar, not two (stretchHideRow);
       - its + and words ride up into the menu's tab row and cross-fade into it between 20% and 50% (STRETCH_SKIN_*);
       - the menu is revealed top-down behind the moving edge by a mask, not faded in where it rests (stretchMask);
       - the moving edge starts in #1243 G7's pressed look (solid, lit) and hands over to the menu's rim at the end.
       The other options drawn for him: (B) "the bar splits" — its top edge rides up to the menu's rim and its bottom edge down,
       the menu showing between them; (C) only the start box and the hidden row. Not built. */
    var STRETCH_WIDE = 0.3;        // the bar reaches the menu's width by 30% of the stretch
    var STRETCH_SKIN_HOLD = 0.2;   // the + and words are fully there until 20%…
    var STRETCH_SKIN_GONE = 0.5;   // …and have crossed into the tab row by 50%
    var STRETCH_REVEAL_AT = 0.15;  // the mask starts uncovering the menu, top first, at 15%
    var STRETCH_PRESS_GLOW = '0 0 14px 0px rgba(90, 199, 237, .3)';   // #1243 G7's pressed box-shadow (styles.css .tl-addrow.is-pressed::before)
    function stretchInsetAt(a, f) {   // the top and bottom insets f of the way from the bar to the menu (the menu: -GROW_TOP_PAD and 0)
      return { t: a.t + (-GROW_TOP_PAD - a.t) * f, b: a.b + (0 - a.b) * f };
    }
    function stretchSheetKeys(st) {
      var a = st.box, m = stretchInsetAt(a, STRETCH_WIDE);
      var from = 'inset(' + [a.t, a.r, a.b, a.l].map(stretchPx).join(' ') + ' round ' + stretchPx(a.rad) + ')';
      var wide = 'inset(' + [m.t, 0, m.b, 0].map(stretchPx).join(' ') + ' round ' + stretchPx(a.rad) + ')';
      // the colour lands at 60% and holds there, so the glass's crossfade, played backwards on close, meets it exactly
      return [
        { offset: 0, clipPath: from, backgroundColor: st.from, backdropFilter: 'none' },
        { offset: STRETCH_WIDE, clipPath: wide },
        { offset: 0.6, backgroundColor: st.panel },
        { offset: 1, clipPath: st.to, backgroundColor: st.panel, backdropFilter: 'none' }
      ];
    }
    // the lit edge's box: the clip's own numbers (from the bar to the sheet plus the shadow's reach), so it rides it
    function stretchEdgeKeys(st) {
      var s = st.sheet, a = st.box, m = stretchInsetAt(a, STRETCH_WIDE);
      return [
        { offset: 0, left: stretchPx(s.x + a.l), top: stretchPx(s.y + a.t), width: stretchPx(s.w - a.l - a.r), height: stretchPx(s.h - a.t - a.b), borderRadius: stretchPx(a.rad) },
        { offset: STRETCH_WIDE, left: stretchPx(s.x), top: stretchPx(s.y + m.t), width: stretchPx(s.w), height: stretchPx(s.h - m.t - m.b) },
        { offset: 1, left: stretchPx(s.x), top: stretchPx(s.y - GROW_TOP_PAD), width: stretchPx(s.w), height: stretchPx(s.h + GROW_TOP_PAD), borderRadius: st.R + ' ' + st.R + ' 0px 0px' }
      ];
    }
    /* THE BAR HE SEES, as insets of the sheet's box sr: the row's ::before (left = --ar-x0 less --ar-bl inside the row's border,
       width = --ar-x1 - --ar-x0, the row's own top and bottom, its 10 px corners), published by js/timeline.js buildAddRow.
       A row with no published bar falls back to its own box. */
    function stretchBarBox(row, sr) {
      var b = stretchBox(row, sr);
      if (!b) return null;
      var cs = getComputedStyle(row), px = function (k) { var v = String(cs.getPropertyValue(k) || '').trim(); return /px$/.test(v) ? parseFloat(v) : NaN; };
      var x0 = px('--ar-x0'), x1 = px('--ar-x1'), bl = px('--ar-bl');
      if (!isFinite(x0) || !isFinite(x1) || !(x1 > x0)) return b;
      var rr = row.getBoundingClientRect(), left = rr.left + row.clientLeft + x0 - (isFinite(bl) ? bl : 0);
      b.l = Math.max(0, Math.min(sr.width, left - sr.left));
      b.r = Math.max(0, Math.min(sr.width - b.l, sr.right - (left + (x1 - x0))));
      b.rad = parseFloat(getComputedStyle(row, '::before').borderTopLeftRadius) || 10;
      return b;
    }
    // the real row(s) hidden while the bar is the moving shape, and shown again whenever the stretch stops or goes
    function stretchHideRow(st, hide) {
      var rows = [st.row].concat([].slice.call(document.querySelectorAll('.tl-addrow')));
      rows.forEach(function (r) { if (r && r.style) r.style.visibility = hide ? 'hidden' : ''; });
    }
    /* the menu's contents, masked top-down: a 3×-tall mask, opaque in its top third, clear below its half. At position 75% its
       soft edge sits just above the box (all hidden); at 0% just below it (all shown); in between the edge runs down the box. */
    var MASK_POS = (document.documentElement.style.maskPosition !== undefined) ? 'maskPosition' : 'webkitMaskPosition';
    function stretchMask(k, on) {
      ['mask-image', '-webkit-mask-image'].forEach(function (p) { if (on) k.style.setProperty(p, 'linear-gradient(#000 0 33.4%, transparent 50%)'); else k.style.removeProperty(p); });
      ['mask-size', '-webkit-mask-size'].forEach(function (p) { if (on) k.style.setProperty(p, '100% 300%'); else k.style.removeProperty(p); });
      ['mask-repeat', '-webkit-mask-repeat'].forEach(function (p) { if (on) k.style.setProperty(p, 'no-repeat'); else k.style.removeProperty(p); });
    }
    function stretchMaskKeys() {
      var k0 = {}, k1 = {}, k2 = {};
      k0.offset = 0; k0[MASK_POS] = '0% 75%';
      k1.offset = STRETCH_REVEAL_AT; k1[MASK_POS] = '0% 75%';
      k2.offset = 1; k2[MASK_POS] = '0% 0%';
      return [k0, k1, k2];
    }
    /* The row as it is drawn this moment: a deep clone with every computed style written inline (its rules are scoped to the
       timeline and would not reach it out here), its press band dropped (the edge carries that light) and its classes and ids
       taken off, so no rule and no ::before tint lands on it a second time. */
    function stretchSnap(row) {
      var copy = row.cloneNode(true);
      var src = [row].concat([].slice.call(row.querySelectorAll('*')));
      var dst = [copy].concat([].slice.call(copy.querySelectorAll('*')));
      for (var i = 0; i < src.length && i < dst.length; i++) {
        var cs = getComputedStyle(src[i]), css = '';
        for (var j = 0; j < cs.length; j++) css += cs[j] + ':' + cs.getPropertyValue(cs[j]) + ';';
        dst[i].style.cssText = css + 'animation:none;transition:none;pointer-events:none;';
      }
      [].slice.call(copy.querySelectorAll('.tl-addrow-pulse, .tl-addrow-hint')).forEach(function (n) { n.parentNode.removeChild(n); });
      dst.forEach(function (n) { ['id', 'class', 'role', 'tabindex', 'aria-label'].forEach(function (k) { n.removeAttribute(k); }); });
      copy.className = 'add-stretch-skin';
      copy.setAttribute('aria-hidden', 'true');
      return copy;
    }
    // the snapshot stands on the row (its geometry LAST in the block, so it beats any copied logical inset or size)
    function stretchPlaceSkin(st) {
      if (!st.skin || !st.row || !st.row.isConnected) return;
      var rr = st.row.getBoundingClientRect();
      st.skin.style.cssText = st.skinCss + 'position:fixed;margin:0;right:auto;bottom:auto;transform:none;z-index:64;box-sizing:border-box;' +
        'left:' + stretchPx(rr.left - st.cb.x) + ';top:' + stretchPx(rr.top - st.cb.y) + ';width:' + stretchPx(rr.width) + ';height:' + stretchPx(rr.height) + ';';
    }
    /* Every trace of a stretch goes: its animations (fill: both holds them until now), the edge, the snapshot, the dim, the
       class. A swipe asks for the dim to fade out with the slide instead of vanishing (fadeDim). Safe to call at any time. */
    function endStretch(fadeDim) {
      var st = addSheet._stretch;
      addSheet._stretch = null;
      document.documentElement.classList.remove('fm-add-dim');   /* #1255 clause 4: the dim is going, so the strip is the bar's again */
      if (st) {
        var dim = fadeDim && st.dim && st.dim.parentNode ? st.dim : null;
        var dimAt = dim ? +getComputedStyle(dim).opacity : 0;
        st.anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
        st.bits.forEach(function (n) { if (n !== dim && n.parentNode) n.parentNode.removeChild(n); });
        stretchHideRow(st, false);                                   // #1243 G8: the row is back
        growKids().forEach(function (k) { stretchMask(k, false); });  // …and the menu's contents carry no mask
        if (dim) {
          dim.style.opacity = String(isFinite(dimAt) ? dimAt : 0);
          dim.animate([{ opacity: dim.style.opacity }, { opacity: 0 }], { duration: 220, easing: 'ease', fill: 'forwards' });   // the slide's own .22 s
          setTimeout(function () { if (dim.parentNode) dim.parentNode.removeChild(dim); }, 260);
        }
      }
      addSheet.classList.remove('add-grow');
    }
    function stretchAdd(row) {
      var st = { row: row, anims: [], bits: [] };
      var sr = stretchGeom(st);
      st.box = stretchBarBox(row, sr);   // #1243 G8: from the bar he sees, not the row's whole box
      if (!st.box) { endStretch(false); return; }
      var scs = getComputedStyle(addSheet), pre = getComputedStyle(row, '::before');
      var rest = stretchRGBA(scs.backgroundColor);
      if (!rest || !(rest[3] > 0)) rest = [12, 28, 37, 1];
      var tint = stretchRGBA((/rgba?\([^)]*\)/i.exec(pre.backgroundImage || '') || [''])[0]) || [0, 0, 0, 0];
      st.R = stretchPx(parseFloat(scs.borderTopLeftRadius) || 16);
      st.to = 'inset(' + stretchPx(-GROW_TOP_PAD) + ' 0px 0px 0px round ' + st.R + ' ' + st.R + ' 0px 0px)';
      st.from = stretchSolid(stretchOver(tint, stretchGround(row)));
      st.panel = stretchSolid(rest);
      st.rest = scs.backgroundColor;
      st.restBlur = scs.backdropFilter || 'none';
      st.dash = pre.borderTopColor || 'rgba(120, 214, 240, .26)';
      var parent = addSheet.parentNode, after = addSheet.nextSibling;
      if (STRETCH_DIM) {
        st.dim = document.createElement('div');
        st.dim.className = 'add-stretch-dim';
        st.dim.setAttribute('aria-hidden', 'true');
        st.dim.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;margin:0;z-index:62;pointer-events:none;opacity:0;background:' + STRETCH_DIM + ';';
        parent.insertBefore(st.dim, addSheet);
        st.bits.push(st.dim);
        /* #1255 clause 4, his words: "some fade overlapping the buttons is still there". This dim is the size of the screen,
           which iOS never takes the top strip's colour from, so the strip kept the bar's undimmed colour and iOS faded it down
           over the dimmed top buttons. The class swaps in the dimmed top-edge tab (index.html edge-css); endStretch drops it. */
        document.documentElement.classList.add('fm-add-dim');
      }
      st.skin = stretchSnap(row);
      st.skinCss = st.skin.style.cssText;
      stretchPlaceSkin(st);
      parent.insertBefore(st.skin, after);
      st.edge = document.createElement('div');
      st.edge.className = 'add-stretch-edge';
      st.edge.setAttribute('aria-hidden', 'true');
      /* #1243 G8: the edge starts in G7's PRESSED look (solid, lit, its glow) — the bar as his finger left it — and carries that
         light out to the menu's rim, where it hands over */
      st.edge.style.cssText = 'position:fixed;margin:0;z-index:64;pointer-events:none;box-sizing:border-box;border:1.5px solid ' + STRETCH_LIT + ';';
      parent.insertBefore(st.edge, st.skin.nextSibling);
      st.bits.push(st.skin, st.edge);
      var T = { duration: STRETCH_MS, easing: GROW_EASE, fill: 'both' };
      var L = { duration: STRETCH_MS, easing: 'linear', fill: 'both' };
      st.clip = addSheet.animate(stretchSheetKeys(st), T);
      st.clip.id = 'fm-add-stretch';
      // the glass comes back only once nothing moves: after the stretch, never during it (no backwards fill, so it waits)
      var settle = addSheet.animate([{ backgroundColor: st.panel, backdropFilter: 'none' }, { backgroundColor: st.rest, backdropFilter: st.restBlur }], { duration: STRETCH_SETTLE_MS, delay: STRETCH_MS, easing: 'ease-out', fill: 'forwards' });
      settle.id = 'fm-add-settle';
      st.anims.push(st.clip, settle);
      // #1243 G8: the menu is uncovered top-down behind the moving edge (a mask), not faded in where it rests
      growKids().forEach(function (k) { stretchMask(k, true); var mk = k.animate(stretchMaskKeys(), T); mk.id = 'fm-add-reveal'; st.anims.push(mk); });
      st.edgeAt = st.edge.animate(stretchEdgeKeys(st), T);
      st.anims.push(st.edgeAt);
      st.anims.push(st.edge.animate([
        { offset: 0, opacity: 1, borderColor: STRETCH_LIT, boxShadow: STRETCH_PRESS_GLOW },
        { offset: 0.15, borderColor: STRETCH_LIT, boxShadow: STRETCH_GLOW },
        { offset: 0.25, opacity: 1 },
        { offset: 1, opacity: 0, borderColor: STRETCH_LIT, boxShadow: STRETCH_GLOW }
      ], L));
      /* #1243 G8: the + and words ride up into the menu's tab row (or its top, with no tab row) and cross into it between 20%
         and 50%, on the shape's own curve */
      var rrow = row.getBoundingClientRect(), tabs = addSheet.querySelector('.addmenu-tabs');
      var tb = tabs ? tabs.getBoundingClientRect() : null;
      var toY = tb && tb.height > 0 ? tb.top + tb.height / 2 : sr.top + 28;
      st.skinDy = toY - (rrow.top + rrow.height / 2);
      st.anims.push(st.skin.animate([
        { offset: 0, opacity: 1, transform: 'translateY(0px)' },
        { offset: STRETCH_SKIN_HOLD, opacity: 1 },
        { offset: STRETCH_SKIN_GONE, opacity: 0 },
        { offset: 1, opacity: 0, transform: 'translateY(' + stretchPx(st.skinDy) + ')' }
      ], T));
      if (tabs) st.anims.push(tabs.animate([{ offset: 0, opacity: 0 }, { offset: STRETCH_SKIN_HOLD, opacity: 0 }, { offset: STRETCH_SKIN_GONE, opacity: 1 }, { offset: 1, opacity: 1 }], T));
      // #1243 G8: one bar — the real row is hidden while the shape moves, and back once it has stopped
      stretchHideRow(st, true);
      /* …and once it has stopped the menu's contents carry no mask either (review R7: a mask held for as long as the menu stays
         open clips anything drawn outside each box and keeps a costlier composite on phones). unstretchAdd puts it back to run
         the reveal backwards. */
      var landed = function () { if (addSheet._stretch === st && addSheet.classList.contains('open')) { stretchHideRow(st, false); growKids().forEach(function (k) { stretchMask(k, false); }); } };
      st.clip.addEventListener('finish', landed);
      setTimeout(landed, STRETCH_MS + 40);   // a backgrounded tab advances no animation (as #571)
      if (st.dim) st.anims.push(st.dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: STRETCH_MS, easing: 'ease-out', fill: 'both' }));
      addSheet._stretch = st;
    }
    function unstretchAdd() {
      var st = addSheet._stretch;
      // back onto where the row is NOW: after a pick the rebuilt timeline has a new row a slot further on, so re-aim first
      var live = st.row && st.row.isConnected ? st.row : document.querySelector('.tl-addrow');
      var box = stretchBarBox(live, stretchGeom(st));   // #1243 G8: back onto the bar, as it came out of it
      if (box) {
        st.row = live;
        st.box = box;
        try { st.clip.effect.setKeyframes(stretchSheetKeys(st)); st.edgeAt.effect.setKeyframes(stretchEdgeKeys(st)); } catch (e) {}
        stretchPlaceSkin(st);
      }
      stretchHideRow(st, true);   // one bar while it runs back; endStretch shows the row again
      growKids().forEach(function (k) { stretchMask(k, true); });   // review R7: the reveal runs backwards, so its mask is back on
      addSheet.classList.add('closing');
      addSheet.style.transition = 'none';
      addSheet.style.transform = 'translateY(0)';   // held where it rests while the shape runs back onto the row
      addSheet.classList.remove('open');
      document.body.classList.remove('add-open');
      st.anims.forEach(function (a) { try { a.reverse(); } catch (e) {} });
      if (addSheet._closeTimer) clearTimeout(addSheet._closeTimer);
      addSheet._closeTimer = setTimeout(function () {
        addSheet._closeTimer = 0;
        if (addSheet.classList.contains('open')) return;   // reopened in between — openAdd already tidied
        addSheet.style.transform = '';                     // off the screen FIRST (the base rule's translateY(100%), no transition)…
        void addSheet.offsetHeight;
        endStretch(false);                                 // …THEN drop the clip and the pieces, so no frame shows the whole sheet
        addSheet.style.transition = '';                    // nothing is moving now, so this starts no slide
        addSheet.classList.remove('closing');
      }, STRETCH_MS + 30);
    }
    function openAdd(opts) {
      /* queue 921 S7 review: a Viewer or a Commenter adds nothing — the sheet opened, a picked photo became a
         layer, and the backstop took it away a tick later. The + is hidden for them (styles.css); this is the
         door for every other way in (the empty-timeline tap, a shortcut). */
      if (FM.collab && FM.collab.active && FM.collab.readOnly && FM.collab.readOnly()) return;
      // queue 1084: grow only a menu that is arriving (an open one stays as it is), and only when the one door asks for it
      var wasUp = !!(addSheet && addSheet.classList.contains('open'));
      var grow = !!(addSheet && !wasUp && opts && opts.grow && growOn());
      if (addSheet && !wasUp && (addSheet._grow || addSheet._growAnims || addSheet.classList.contains('add-grow'))) endGrow();   // a circle still closing goes first
      if (addSheet && !wasUp && addSheet._stretch) endStretch(false);   // queue 1084 b: …and so does a stretch still running back onto the row
      close(); redrawAdd(); syncAddSheetTop();
      if (addSheet._closeTimer) { clearTimeout(addSheet._closeTimer); addSheet._closeTimer = 0; }   // reopened mid-close: cancel the release
      addSheet.classList.remove('closing'); addSheet.style.transition = ''; addSheet.style.transform = '';
      // queue 690: a swipe that snapped back left the hinge switched off (makeSwipeDown settle), so this opening swings
      // again. Only when it is not ALREADY open — clearing it on an open sheet would replay the swing, the bug itself.
      if (!addSheet.classList.contains('open')) addSheet.style.animation = '';
      addSheet._swiped = false;   // #1328: a swipe that closed it left this for a click right after it. A key's or a screen reader's press on the grab line has no finger down before it, and its first one did nothing
      if (grow) addSheet.classList.add('add-grow');   // queue 1084: BEFORE .open — no style pass may see .open without it, or the swing starts
      addSheet.classList.add('open'); document.body.classList.add('add-open');
      if (grow && opts.from === 'row') stretchAdd(opts.row); else if (grow) growAdd(opts.origin);   // queue 1084: b from the slim row, a from a point
    }
    /* THE CLOSE SLIDES DOWN (queue 773). Ezra: "when you swipe down to swipe it away or just like tap to close it it doesn't
       slide down on the screen anymore. It just disappears which is tacky make it actually slide down when you slide your
       finger down." Removing `.open` takes the hinge keyframe (queue 706, v15.08) with it, and a transition does not start
       from a value an animation was holding — so the sheet cut to nothing (measured: translateY 404px on the very first
       frame after the tap). And a swipe's release cleared the finger's offset first, snapping the sheet back to the top.
       So: hold the sheet where it is — the finger's offset, or the top — with the motion off and the hinge gone, commit
       that frame, and release it one frame later so the base rule's translateY(100%) + .22s transition carry it down.
       #1328, his newer words (9 Dec), for the TAP half: "if you tap on the screen to close it it does a closing animation which I
       think would be better without because it's way too slow". So a tap closes it through closeAddNow, below, and this is the close
       of a swipe, and of the callers that are not a tap on it (addOpts, above, names them). */
    function closeAdd(fromY) {
      if (!addSheet.classList.contains('open')) { document.body.classList.remove('add-open'); return; }
      /* queue 1084: a menu that grew from a tap closes as the same circle back to that point — unless a finger swiped it
         (fromY > 0: it slides on down from where the finger left it, #773), or motion is off now. Either of those drops the
         circle and takes the old path below, untouched. */
      if (addSheet._grow) {
        if (!(+fromY > 0) && growOn()) { shrinkAdd(); return; }
        endGrow();
      }
      /* queue 1084 b: a menu the row stretched into closes as the same animations played backwards, onto the row — unless
         a finger swiped it, or motion is off now: then the stretch goes (its dim fading with the slide) and the old path runs. */
      if (addSheet._stretch) {
        if (!(+fromY > 0) && growOn()) { unstretchAdd(); return; }
        endStretch(true);
      }
      var y = Math.max(0, +fromY || 0);
      addSheet.classList.add('closing');
      addSheet.style.transition = 'none';
      addSheet.style.transform = 'translateY(' + y + 'px)';
      addSheet.classList.remove('open');
      void addSheet.offsetHeight;   // commit the held frame before releasing it
      document.body.classList.remove('add-open');
      requestAnimationFrame(function () {
        if (addSheet.classList.contains('open')) return;   // reopened in between — openAdd already tidied
        addSheet.style.transition = ''; addSheet.style.transform = '';
        var done = function () { addSheet.classList.remove('closing'); addSheet.removeEventListener('transitionend', done); addSheet._closeTimer = 0; };
        addSheet.addEventListener('transitionend', done);
        addSheet._closeTimer = setTimeout(done, 400);
      });
    }
    /* #1243 F5: GONE IN ONE FRAME after something was added, and since #1328 on any tap that closes it (outside it, its grab
       line, the +): no circle back to the tap, no stretch back onto the row, no slide. Every trace of an open animation goes
       first (endGrow / endStretch: the clip, the dim, the skin, the edge, the rings), then the sheet is put off the screen with
       its motion switched off, that frame is committed, and the motion is handed back a frame later so the NEXT open slides as
       it always has. No `.closing` linger: nothing is moving. */
    function closeAddNow() {
      if (!addSheet) return;
      if (addSheet._closeTimer) { clearTimeout(addSheet._closeTimer); addSheet._closeTimer = 0; }
      if (addSheet._grow || addSheet._growAnims || addSheet.classList.contains('add-grow')) endGrow();
      if (addSheet._stretch) endStretch(false);
      addSheet.style.transition = 'none';
      addSheet.classList.remove('open', 'closing');
      addSheet.style.transform = '';
      document.body.classList.remove('add-open');
      void addSheet.offsetHeight;   // commit the off-screen frame with no transition, so nothing slides
      requestAnimationFrame(function () {
        if (addSheet.classList.contains('open')) return;   // reopened in between: openAdd already tidied
        addSheet.style.transition = '';
      });
    }
    FM._addSheetClose = closeAdd;   // suite seam (queue 773)
    // #1328: a tap closes it at once, on the + and on the grab line (a click that ends a swipe on the grab line is the swipe's, not a tap)
    if (addFab) addFab.addEventListener('click', function () { addSheet.classList.contains('open') ? closeAddNow() : openAdd(); });
    if (addGrab) addGrab.addEventListener('click', function () { if (addSheet._swiped) { addSheet._swiped = false; return; } closeAddNow(); });
    /* #1255 A2r: under the new look the sheet's groups scroll up and down (js/addmenu.js, .addmenu-body--groups), so a finger that
       pulls down while they are scrolled scrolls them back first, and only once they are at their top does a pull close the sheet
       (the grab line always does). With today's pages there are no groups, so the pull closes it from anywhere, as before.
       #1328: the box read is the look's whole body, so Shape's pages are in it too (a short phone's body is shorter than they are,
       and scrolls), and `true` keeps the pull from the browser's own scroll of that box (onTouchMove in makeSwipeDown). */
    if (addSheet) makeSwipeDown(addSheet, addGrab, closeAdd, function () { return addSheet.querySelector('.addmenu--a2r .addmenu-body'); }, true);

    // The Add sheet now hosts the shared Add menu (same component the PC inspector uses when
    // nothing is selected). Tabs open a sub-section; the quick-add rail adds instantly; X closes.
    if (addGrid && FM.addMenu) {
      addGrid.classList.remove('add-grid');           // drop the old 3-col grid; the menu owns its layout
      addGrid.classList.add('addmenu-host');
      redrawAdd();
    }

    // Returning to desktop width must never strand the drawer off-screen.
    window.addEventListener('resize', function () { if (!isPhone()) { close(); closeAdd(); document.body.classList.remove('m-editing'); insp.style.top = ''; insp.style.maxHeight = ''; } else { syncAddSheetTop(); } });

    FM.mobile = { open: open, close: close, toggle: toggle, isPhone: isPhone, openAdd: openAdd, closeAdd: closeAdd, syncAddSheetTop: syncAddSheetTop,
      sheetLine: sheetLine,   /* #1243 rule 3: read by Simple (js/simple-tools.js), and since v18.50 by Full's effects sheets too (fltApply here, js/fx-browser.js) */
      /* Simple's More only (js/simple-tools.js openPanel): a deliberate ask for the panel undoes an earlier swipe-away of it, which
         otherwise held for that selection and left More dead (980 review finding 20). Full never calls it. */
      unlatch: function () { userClosed = false; } };
    FM.mobile.closeAddNow = closeAddNow;   // #1328: the tap outside the menu (js/app.js); on its own line, as the lock reads who wrote the list above (tools/_fu_gate.py)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.FM);
