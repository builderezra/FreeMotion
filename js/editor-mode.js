/* FreeMotion — FM.editor: which editor this device shows for the open project (Simple mode Phase 1, DESIGN.md §6, §7.2).
 *
 * THE EDITOR IS A VIEW, NOT A DOCUMENT FACT. Switching writes nothing to the project, takes no undo step and sends nothing
 * to a live session (§6.2): it toggles `body.ed-simple`, and the timeline dispatches on that class. What this device last
 * chose lives on ITS project card (the index entry's `editor`) and in `fm.editor.last`, never in the document.
 *
 * ONE DOOR (his rule, 1 Oct): the ⚙ cog's third block calls request(). There is no play-bar button, no ⋯ item and no E key
 * (DESIGN.md §0.4 V1–V3, B14). request() works out what a switch would lose and ASKS first (§6.4). apply() never closes a tool
 * that holds unapplied work: it refuses instead, so no door — today's or a later one — can throw work away silently.
 *
 * D22: GATED false (recommended A) = no Settings row, enabled() is always true. Under D22 B set GATED true and add the
 * Settings row (BUILD-PLAN 1.3.7–1.3.9).
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';
  const GATED = false;                 // D22
  const W = () => (FM.spineWords && FM.spineWords.editor) || {};
  let mode = 'full';                   // what is on screen
  let lastPid = undefined;             // the project that mode was worked out for
  let pendingFx = false;               // a switch made from the cog: its morph (or crossfade) waits for the cog to close (§6.3)
  let revealWatch = null;              // #1241 clause 3 (8 Nov): a hop's short watch that keeps the picked row in view while Full settles (revealPicked)
  const listeners = [];

  const body = () => document.body;
  const enabled = () => !GATED || !!(FM.settings && FM.settings.get && FM.settings.get('simpleEditor'));
  const openPid = () => (FM.storage && FM.storage.openProjectId) ? FM.storage.openProjectId() : null;
  const card = pid => { try { return ((FM.projects && FM.projects.list && FM.projects.list()) || []).find(p => p.id === pid) || null; } catch (e) { return null; } };
  const safe = f => { try { return !!f(); } catch (e) { return false; } };

  /* WHICH EDITOR A PROJECT OPENS IN (§7.2): this device's card for that project, else Full. project.sm.home is NEVER read
     (§0.4 B27). A NEW project's card gets its `editor` from forNew() below, at create (8 Nov, queue 980). */
  function homeFor(pid) {
    if (!enabled()) return 'full';
    const c = pid ? card(pid) : null;
    return (c && c.editor === 'simple') ? 'simple' : 'full';
  }
  /* A NEW PROJECT OPENS IN THE EDITOR THIS DEVICE LAST SWITCHED TO (8 Nov, queue 980: sheet 2's pick 2A, D3 A, decided 6 Nov).
     Read by the two doors that make a new project on Home — New project's Create (home.js createFromDialog) and a template's
     New project from template (home.js use() → templates.useAsNew) — which hand it to projects.create as the new card's
     `editor`, so the open() that create ends with reaches syncProject with the card already saying Simple and the project
     arrives in Simple with no Full in between. 'full' for no key and for anything but 'simple': a device that never switched
     to Simple makes exactly today's card. fm.editor.last is written only by a deliberate switch (set(), from request()), or by
     Create when he picked an editor in New project's switch (#1258 clause 2, npEdCommit below; never by a pick he cancelled); a
     hop writes none, so one look at an item in Full never decides where the next project opens. Opening an EXISTING project
     never reads this: its own card decides (homeFor). */
  function forNew() {
    if (!enabled()) return 'full';
    let last = null;
    try { last = localStorage.getItem('fm.editor.last'); } catch (e) {}
    return last === 'simple' ? 'simple' : 'full';
  }
  function remember(pid, ed) {
    try { localStorage.setItem('fm.editor.last', ed); } catch (e) {}
    if (!pid || !FM.projects || !FM.projects.list || !FM.projects.saveIndex) return;
    const idx = FM.projects.list(), e = idx.find(p => p.id === pid);
    if (!e || e.editor === ed) return;
    e.editor = ed;
    FM.projects.saveIndex(idx);
  }

  /* THE GUARD'S THREE LISTS (§6.4). HOLDS: a tool that can hold work NOT yet in history — closing it would lose that work, so
     the switch asks first and then presses the tool's OWN Done (Full's Done, unchanged: the switch adds no new way to apply
     anything). COMMITS: a tool whose close is one ordinary undo step. QUIET: a tool whose close writes nothing. */
  const click = sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; };
  const HOLDS = [
    { id: 'crop',    live: () => FM.cropTool && FM.cropTool.isActive() && FM.cropTool.changed(),       keep: () => click('#crop-bar .cb-done') },
    { id: 'touchup', live: () => FM.touchupTool && FM.touchupTool.isOpen() && FM.touchupTool.changed(), keep: () => click('#touchup-bar .cb-done') },
    /* DESIGN §21 F1: the draw bar's Done is `#draw-bar .db-done` (js/draw-tool.js:788), not `.cb-done`; and under 3 points that
       Done only toasts "Tap at least 3 points" and stays open (finish(), :691-693), so "Switch anyway" — which the warning
       says throws the points away — must discard them itself, or apply() would see the pen still live and refuse in silence. */
    { id: 'pen',     live: () => FM.drawTool && FM.drawTool.active && FM.drawTool.mode === 'vector' && FM.drawTool.points.length > 0,
      keep: () => { if (FM.drawTool.points.length >= 3) return click('#draw-bar .db-done'); if (FM.drawTools) FM.drawTools.stop(); return true; } }
    /* No voice take here (§21 F2): the recorder is #vr-overlay, fixed, inset 0, z 190 — over the cog — and no switch path closes
       it, so a take is never lost by a switch. busyReason() refuses while it is open instead. */
  ];
  const COMMITS = [
    { id: 'text',   live: () => FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive(), close: () => FM.textEdit.stop() },
    { id: 'mask',   live: () => FM.maskTool && FM.maskTool.isActive && FM.maskTool.isActive(), close: () => FM.maskTool.stop() },
    { id: 'points', live: () => FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive(), close: () => FM.pointEdit.stop() },
    { id: 'wheel',  live: () => FM.hasPendingCommit && FM.hasPendingCommit(), close: () => FM.flushPendingCommit() }
  ];
  const QUIET = [   // open but holding nothing: closing writes nothing (an untouched crop / touch-up box, motion path, graph)
    { id: 'crop',    live: () => FM.cropTool && FM.cropTool.isActive(),    close: () => FM.cropTool.stop() },
    { id: 'touchup', live: () => FM.touchupTool && FM.touchupTool.isOpen(), close: () => FM.touchupTool.close() },
    { id: 'path',    live: () => FM.motionPath && FM.motionPath.isActive && FM.motionPath.isActive(), close: () => FM.motionPath.stop() }
  ];
  /* STAYS: open across a switch, closed by nothing here, losing nothing. Sketching (freehand draw) commits each stroke as it
     lands, but its own ↷ (histFuture) would die with the tool, so it must never be added to QUIET (§21 F4). */
  const STAYS = ['draw-freehand'];
  FM.editorGuardLists = { HOLDS: HOLDS.map(h => h.id), COMMITS: COMMITS.map(c => c.id), QUIET: QUIET.map(q => q.id).concat(['graph', 'tracker']), STAYS: STAYS, REFUSED: ['voice'] };   // cog T2 reads this: every LEASED row (draw = pen + draw-freehand) and the recorder must be in one list

  /* What would stop a switch outright (§6.1 refusals). '' when nothing does. */
  function busyReason() {
    if (FM._exporting) return 'export';
    if (FM.voiceRec && FM.voiceRec.isOpen && FM.voiceRec.isOpen()) return 'recording';   // §21 F2: open at all, not only recording (refusal line: "Close the recorder first")
    /* a Simple add still reading its files, or Simple edits queued behind the running one, are a command in flight too (§3.7).
       Both are only ever non-zero from Simple's own commands, so in Full this answers exactly as before. */
    if ((FM.spine && (FM.spine.running || FM.spine.reading > 0 || (FM.spine.queue && FM.spine.queue.length))) || body().classList.contains('sm-running')) return 'busy';
    if ((FM.timeline && FM.timeline.gestureLive && FM.timeline.gestureLive()) || (FM.canvasGestureLive && FM.canvasGestureLive())) return 'drag';
    return '';
  }

  /* THE PLAN: what this switch would write and what it would lose. The swap itself writes only this device's card and
     fm.editor.last; every HOLDS entry that is live would be lost; any step it makes while ↷ has steps loses the redo tail. */
  /* §21 F5: the ↷ the person SEES. In a live session undo and redo go through FM.collab (js/history.js:208, :325-326), and the
     local stack's canRedo() says nothing about it — the redo warning would be wrong in exactly the case with a friend in. */
  const canRedoNow = () => safe(() => (FM.collab && FM.collab.undoActive && FM.collab.undoActive()) ? FM.collab.canRedo() : FM.history.canRedo());
  const redoCountNow = () => { try { return ((FM.collab && FM.collab.undoActive && FM.collab.undoActive()) ? FM.collab.redoDepth() : FM.history.redoDepth()) || 1; } catch (e) { return 1; } };   // the steps ↷ holds, for the redo line
  function plan(to) {
    const p = { to: to, refuse: busyReason(), lose: [], steps: 0, writes: ['card.editor', 'fm.editor.last'] };
    HOLDS.forEach(h => { if (safe(h.live)) p.lose.push(h.id); });
    /* ONLY A STEP THE SWITCH REALLY MAKES cuts the redo tail (review 6 Oct). A pen under 3 points is thrown away (keep()
       commits nothing), and closing an untouched text editor, mask or Edit Points commits an identical snapshot, which
       history.commit() ignores — so neither may say "Redo can't bring back…". Unsure (no wouldStep, or a live session's
       own undo) means warn. */
    const penDiscard = id => id === 'pen' && FM.drawTool && FM.drawTool.points.length < 3;
    const collabUndo = safe(() => FM.collab && FM.collab.undoActive && FM.collab.undoActive());
    const wouldStep = () => { try { return !FM.history.wouldStep || FM.history.wouldStep(); } catch (e) { return true; } };
    const commitStep = COMMITS.some(c => safe(c.live)) && (collabUndo || wouldStep());
    p.steps = p.lose.filter(id => !penDiscard(id)).length + (commitStep ? 1 : 0);   // applying a held thing is a step too
    if (p.steps && canRedoNow()) p.lose.push('redo');
    return p;
  }
  function warning(p) {
    const w = W().warn || {}, to = p.to === 'simple' ? (W().simple || 'Simple') : (W().full || 'Full');
    const lines = p.lose.map(id => id === 'pen' && FM.drawTool && FM.drawTool.points.length < 3 ? w.penShort(FM.drawTool.points.length) : (id === 'redo' ? w.redo(redoCountNow()) : w[id]));
    const one = p.lose.length === 1 ? p.lose[0] : null;
    return { title: (w.title || 'Switch to ') + to + '?', message: lines.join('\n'),
             ok: one ? ((one === 'pen' && FM.drawTool.points.length < 3) ? w.okAnyway : (w.ok[one] || w.okAnyway)) : w.okSeveral,
             cancel: w.stay || 'Stay' };
  }
  function refuse(kind) {
    const r = (W().refuse || {})[kind] || '';
    window.dispatchEvent(new CustomEvent('fm-editor-refuse', { detail: { kind: kind, text: r } }));   // the cog block shakes and shows it (§6.1)
    return false;
  }

  /* PUT AN EDITOR ON SCREEN, writing nothing. Every door reaches this. It NEVER closes a tool that holds work: with one live
     it refuses, so the only way past is request(), which asked. */
  function apply(next, opts) {
    next = next === 'simple' && enabled() ? 'simple' : 'full';
    opts = opts || {};
    if (next === mode && !opts.force) return true;
    if (busyReason() && !opts.force) return false;
    if (HOLDS.some(h => safe(h.live))) return false;
    /* #1241 clause 3 (8 Nov): any switch ends a hop's watch, so a cog's switch or a quiet apply never scrolls through it (revealPicked) */
    if (revealWatch) revealWatch();
    COMMITS.forEach(c => { if (safe(c.live)) { try { c.close(); } catch (e) {} } });
    QUIET.forEach(q => { if (safe(q.live)) { try { q.close(); } catch (e) {} } });
    /* PHASE 3, THE MORPH (§6.3, D11 B): the boxes on screen are measured NOW, before the class flips, so they can fly from where
       he saw them. Only for a switch he will watch (the cog's, played as the cog closes; a hop's, played at the end of this
       function); every other apply lands a morph still on screen and forgets a held one, so nothing ever flies from a layout
       that is gone (js/editor-morph.js). */
    const morph = !opts.quiet && (opts.from === 'cog' || !!opts.morph);
    if (FM.editorMorph) { try { if (morph) FM.editorMorph.capture(mode, next); else FM.editorMorph.forget(); } catch (e) {} }
    const had = document.activeElement;
    mode = next;
    /* #1243 S7: a stage height pinned for a touch on Full's timeline belongs to that gesture in Full; carried into Simple it held the stage at
       Full's height and left the project row 134 px up (measured at 380, js/timeline.js's pin). A switch ends it. */
    if (FM._stageUnpin) { try { FM._stageUnpin(); } catch (e) {} }
    /* This project's editor is decided NOW. Without this the rebuild below ran syncProject while lastPid still named no project
       (the last rebuild came before the open id was set, as on every app start), and it re-applied the card's editor: the
       first switch after opening the app turned Simple on and straight back off, with no refusal and no question (cog T10b). */
    lastPid = openPid();
    body().classList.toggle('ed-simple', mode === 'simple');
    /* #970'S BAND IS DECIDED AT THE SWITCH (#980, 1 Dec). Above 1226 px js/app.js pcTransportRoom MEASURES whether the transport's far
       run hangs in its band (.t-band, 40 px of the panel), and the editor is one of its inputs: Simple hides the layer group it measures
       (#t-sel). Left to its ResizeObserver it landed a frame or two after the switch, after the morph had measured where the panel
       ends (FM.editorMorph.play), so at 1280 the panel got no glide and then moved 40 px with nothing animating it, both ways. So it
       is decided here, as the class flips, before the listeners, the rebuild and the morph measure anything; and once more after the
       listeners (bandNow below). The observer still decides every later change. */
    bandNow();
    /* §6.2: a switch leaves Edit Group (review 6 Oct). There was a call to FM.exitEditGroup, which does not exist, so the group
       context rode into Simple and the + filed new clips INSIDE the group. FM.exitGroup(true) is the app's own exit; it runs
       after lastPid is set, so the rebuild inside it cannot re-enter apply through syncProject. */
    if (FM.groupContext && FM.exitGroup) { try { FM.exitGroup(true); } catch (e) {} }
    if (opts.from === 'cog') pendingFx = true; else if (!opts.quiet && !opts.morph) crossfade();
    if (FM.syncSelectionChrome) FM.syncSelectionChrome();
    /* THE LISTENERS RUN BEFORE THE REBUILD (queue 980). simple-tools.js's listener redraws the left panel for the editor now on
       screen, and that refresh can change which keyframes are armed: a clip picked in Simple drops Full's open category to the
       grid. The timeline reads that once, at build time (FM.kfFocusProps), so it is built after it — the order refreshAll keeps
       (inspector, then timeline). Built first, the diamonds stayed solid and draggable under an editor that had closed. */
    listeners.forEach(f => { try { f(mode); } catch (e) {} });
    bandNow();   // …again: a listener writes the pill's words for this editor (FM.updateReadout), and the pill's width is an input too
    if (!opts.noRebuild && FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();   // syncProject runs INSIDE a rebuild: no second one
    if (FM._dockSheet) requestAnimationFrame(FM._dockSheet);
    /* focus never falls to <body> (§8.10 item 2): if what held it is gone from view, the cog it came from takes it */
    if (!opts.quiet && (!had || had === document.body || !had.isConnected || !had.getClientRects().length)) {
      const c = ['m-settings', 'btn-settings'].map(id => document.getElementById(id)).find(b => b && b.getClientRects().length);
      if (c) { try { c.focus({ preventScroll: true }); } catch (e) {} }
    }
    /* #1241 clause 3 (8 Nov): a hop shows the picked row first, so the morph below measures it where he will see it (revealPicked) */
    if (morph && opts.from !== 'cog' && mode === 'full') revealPicked();
    /* A hop's morph plays now: the new editor is built and in place (Last). False (reduced motion, playing, nothing to fly): the crossfade. */
    if (morph && opts.from !== 'cog' && !playMorph()) crossfade();
    return true;
  }
  const playMorph = () => { try { return !!(FM.editorMorph && FM.editorMorph.play()); } catch (e) { return false; } };
  /* #970's band for the editor now on screen (js/app.js pcTransportRoom; apply() above says why). The second call only changes anything
     where the pill's new words move the decision (Simple's "0:03 / 0:12" is wider than Full's mm:ss:ff), and then it lands before
     anything is painted rather than a frame later. No seam (app.js not loaded, a test page): nothing. */
  const bandNow = () => { if (typeof FM.pcTransportRoom === 'function') { try { FM.pcTransportRoom(); } catch (e) {} } };
  /* THE CROSSFADE (Phase 1's 150 ms placeholder, §6.3) is now only the fallback: the morph (D11 B, his pick; js/editor-morph.js)
     plays instead whenever it can, and this runs when it cannot — reduced motion (where the stylesheet turns this off too), a
     playing project, nothing on screen to fly, or a cog that stayed open past the morph's freshness (D23 A). */
  function crossfade() {
    const panel = document.getElementById('timeline-panel');
    if (!panel || (FM.reducedMotion && FM.reducedMotion())) return;
    panel.classList.remove('ed-xfade'); void panel.offsetWidth; panel.classList.add('ed-xfade');
    setTimeout(() => panel.classList.remove('ed-xfade'), 180);
  }

  /* #1241 CLAUSE 3 (8 Nov): OPEN IN FULL BRINGS THE PICKED ROW INTO VIEW. A hop selects the item he picked, but Full's track list
     (#timeline) keeps the scroll it had under Simple, and with a short band (a short window, or a height he dragged) that item's row
     could lie below the list's bottom: the morph flew his clip to the list's edge (an `out` flight) and Full opened with the very
     item he asked to see off screen. So a hop, after the rebuild (the rows exist) and before the morph measures where the boxes land,
     scrolls the list just enough to show that row: #timeline's scrollTop only (never the page, and never scrollLeft, which is the
     playhead), by the least distance, nothing at all when the row is in view already, and its top when the row is taller than the view.
     Full's own code has no reveal to reuse (js/timeline.js only keeps the scroll it had across a rebuild), and scrollIntoView would also
     scroll the page and the list sideways, so it is measured here: below the sticky ruler row, above the scroller's bottom.
     …AND IT STAYS IN VIEW WHILE FULL SETTLES. Above 1226 px the transport's far run drops into its band (.t-band, js/app.js
     pcTransportRoom) a frame or two AFTER the switch, because Simple hides the layer group it is measured against; under an inline
     --tl-h (exactly the short-band case) the panel does not grow for it, so the list loses 40 px and a row shown at its bottom edge
     slid back out. So for one second, until his own hand takes over (a press, a wheel, a key) or the editor switches again (apply
     ends it), a change in the list's size shows the row again the same way (for a row shown at the bottom edge, that puts it back
     where the morph landed it). (Since 1 Dec apply() decides that band before the rebuild, bandNow, so the reveal already measures
     with it; the watch stays for anything else that changes the list's size in that second.)
     The cog's switch and every quiet apply never reach here, so Full reached any other way is exactly today's. */
  const REVEAL_ENDS = ['pointerdown', 'wheel', 'keydown'];
  function revealRow(id) {
    const sc = document.getElementById('timeline');
    if (mode !== 'full' || !id || !sc || !sc.clientHeight) return;
    const clip = Array.prototype.find.call(document.querySelectorAll('#tl-tracks .clip[data-id]'), c => c.dataset.id === id);
    const row = clip && clip.closest('.track-row');
    if (!row) return;   /* no row of its own (a member of a collapsed group): nothing to show */
    const v = sc.getBoundingClientRect(), ru = document.getElementById('tl-rulerrow'), r = row.getBoundingClientRect();
    const top = Math.max(v.top + sc.clientTop, ru ? ru.getBoundingClientRect().bottom : -Infinity), bottom = v.top + sc.clientTop + sc.clientHeight;
    let d = r.bottom > bottom ? r.bottom - bottom : 0;
    if (r.top - d < top) d = r.top - top;
    if (Math.abs(d) >= 1) sc.scrollTop = Math.max(0, sc.scrollTop + d);
  }
  function revealPicked() {
    if (revealWatch) revealWatch();
    const id = FM.scene && FM.scene.selectedId, sc = document.getElementById('timeline');
    if (!id || !sc) return;
    try { revealRow(id); } catch (e) {}
    if (typeof ResizeObserver === 'undefined') return;
    let timer = 0;
    const ro = new ResizeObserver(() => { if (revealWatch === off && FM.scene && FM.scene.selectedId === id) { try { revealRow(id); } catch (e) {} } });
    const off = () => {
      if (revealWatch !== off) return;
      revealWatch = null;
      clearTimeout(timer);
      try { ro.disconnect(); } catch (e) {}
      REVEAL_ENDS.forEach(k => document.removeEventListener(k, off, true));
    };
    revealWatch = off;
    REVEAL_ENDS.forEach(k => document.addEventListener(k, off, { capture: true, passive: true }));
    timer = setTimeout(off, 1000);
    ro.observe(sc);
  }

  /* THE DELIBERATE SWITCH: apply, then remember it on this device. Reached only through request() (and the suite). */
  function set(next, opts) {
    const from = mode;
    if (!apply(next, opts)) return false;
    remember(openPid(), mode);
    if (from !== mode) announce();
    return true;
  }
  function announce() {
    const w = W();
    /* §21 F12: #sm-live sits inside #sm-timeline, which is display:none in Full, so "Full editor" was never read out. One
       visually hidden live region at body level (built here, `ed-live`, outside both timelines) speaks for both. */
    let live = document.getElementById('ed-live');
    if (!live) { live = document.createElement('div'); live.id = 'ed-live'; live.className = 'sm-vh'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); document.body.appendChild(live); }
    if (live) live.textContent = mode === 'simple' ? (w.liveSimple || 'Simple editor') : (w.liveFull || 'Full editor');
    /* (The first arrival in Simple raised a toast, once per device: "Simple editor. Switch back any time from the ⚙ cog." It went
       with #1255's 20:53 follow-up, his words: "There shouldn't be any explanations like that. We have tutorials for a reason". The
       cog it named is where he switched from, so nothing becomes harder to find. Arriving in Full still shows nothing, §0.4 V4.) */
  }

  /* THE ONE DOOR (§6.1, §6.4). Resolves true when the editor changed (or already was `to`). */
  async function request(to, o) {
    to = to === 'simple' ? 'simple' : 'full';
    o = o || {};
    if (to === mode) return true;
    const p = plan(to);
    if (p.refuse) return refuse(p.refuse);
    if (p.lose.length) {
      const ok = FM.ask ? await FM.ask(warning(p)) : false;      // Stay, Escape and the scrim answer falsy: nothing touched
      if (!ok) return false;
      const again = plan(to);                                    // the world may have moved while the pop-up was up
      if (again.refuse) return refuse(again.refuse);
      for (const id of again.lose) {
        const h = HOLDS.find(x => x.id === id);
        if (h && !h.keep()) return refuse('unsettled');          // the tool's own Done was not there: stay, lose nothing
      }
    }
    /* §21 F1: apply() refuses while any HOLDS tool is still live (a Done that settles later, a keep that did nothing). Say so in
       the block instead of returning a silent false that leaves the knob, the cog and him all waiting. */
    /* A HOP (Open in Full from a Simple line or chip, DESIGN §6.2 / §9.2): the same guard and the same questions, but it writes
       NO editor memory — one look at an item in Full must not change how the project opens next time (review 6 Oct: it went
       through set(), which saved the card as Full, and skipped every question above). Phase 3: a hop is watched, so it morphs (§6.3). */
    if (o.hop) { if (!apply(to, { morph: true })) return refuse('unsettled'); announce(); return true; }
    return set(to, { from: o.from }) || refuse('unsettled');
  }

  FM.editor = {
    mode: () => mode,
    isSimple: () => mode === 'simple',
    enabled: enabled,
    homeFor: homeFor,
    /* the editor a NEW project's card is given (Home's two new-project doors; 8 Nov, queue 980) */
    forNew: forNew,
    plan: plan,
    request: request,
    apply: apply,
    set: set,                                   // the suite's seam; the app's only caller is request()
    onChange: f => { if (typeof f === 'function') listeners.push(f); },
    /* The cog closed after a switch made from it (cvClose): play the held animation now that it can be seen (§6.3) — the morph,
       or the crossfade when the morph cannot play */
    afterCogClose() { if (pendingFx) { pendingFx = false; if (!playMorph()) crossfade(); } },
    /* Called first thing in every timeline rebuild: a project that just opened gets its own editor, silently. Only a real
       change runs apply, so a rebuild in Full never flushes the text editor or closes a tool (the "off means off" test). */
    syncProject() {
      const pid = openPid();
      if (pid === lastPid) return;
      const want = homeFor(pid);
      if (want === mode) { lastPid = pid; return; }
      if (apply(want, { quiet: true, force: true, noRebuild: true })) lastPid = pid;   // a held tool: retried on the next rebuild
    },
    /* D22 B only: the Settings row flipped. Off goes through the same guard (never a silent discard); if he stays, the row
       flips back on. On: the project returns to its own editor. */
    async onPreviewFlip() {
      if (!GATED) return;
      body().classList.toggle('sm-on', enabled());
      if (!enabled()) { if (mode !== 'full' && !(await request('full', { from: 'settings' }))) FM.settings.set('simpleEditor', true); }
      else { const want = homeFor(openPid()); if (want !== mode) apply(want, { force: true }); }
    },
    /* KEYS (§8.3, §15.1). In Full this answers NOTHING (no E, §0.4 B14). In Simple, the arranging keys that have no Simple
       command yet say so instead of doing Full's thing to a clip on the main track. */
    onKey(e) {
      /* PHASE 2 (DESIGN.md §8.3's table). A / D ripple-trim a main clip with the playhead inside it, else the main clip under
         the playhead (selected first); S splits the selected item, else that main clip; Delete and ⌘D on one main clip are
         Simple's delete and duplicate. An overlay, text or caption item keeps Full's own A / D / Delete / ⌘D (no ripple). */
      /* Phase 2.2 (§8.3): Alt+← / Alt+→ are Move earlier / Move later on one selected main clip (free keys in Full) */
      if (mode === 'simple' && e.altKey && !(e.metaKey || e.ctrlKey) && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && FM.spine && FM.spine.cmd && FM.spine.cmd.move) {
        const sel = FM.selectionIds ? FM.selectionIds() : [];
        if (sel.length === 1 && FM.spine.read(FM.scene).isMain(sel[0])) { e.preventDefault(); if (!e.repeat) FM.spine.cmd.move(sel[0], e.code === 'ArrowLeft' ? -1 : 1); return true; }
      }
      /* bughunt6 #5: ALT IS NOT A DOOR INTO FULL'S KEYS. This line returned false for EVERY key held with Alt (Option on a Mac),
         so in Simple Alt+Delete, Alt+A / D / S and Alt+⌘D skipped Simple's own answers below and fell through to Full's handler
         in js/app.js, which never reads Alt: Alt+Delete on a main clip ran Full's delete and left a gap where the clip had been,
         and Alt+D cut a main clip's tail with no ripple. Full binds nothing to Alt, so in Simple a key held with Alt means what
         the plain key means: Simple's keys answer it exactly as they answer the plain key, and what Simple shares with Full
         (Space, ⌘Z / ⌘⇧Z / ⌘Y, the frame step, M, zoom) goes on to Full's handler exactly as the plain key does. Alt+← / Alt+→
         on one main clip keep their own branch above. In Full this still returns false before anything is read. */
      if (mode !== 'simple') return false;
      const mod = e.metaKey || e.ctrlKey;
      const S = FM.spine;
      if (!S || !S.cmd) return false;
      const lines = (FM.spineWords && FM.spineWords.lines) || {};
      const ids = FM.selectionIds ? FM.selectionIds() : [];
      const R = S.read(FM.scene);
      const one = ids.length === 1 ? ids[0] : null;
      const t = FM.time || 0;
      const inside = id => { const l = FM.layerById(FM.scene, id); return !!l && t > (+l.start || 0) + 1e-4 && t < (+l.start || 0) + (+l.duration || 0) - 1e-4; };
      const mainTarget = () => {
        if (one && R.isMain(one) && inside(one)) return one;
        const m = S.mainAtTime(R, t);
        if (m && FM.selectLayer && FM.scene.selectedId !== m.id) FM.selectLayer(m.id);
        return m ? m.id : null;
      };
      if (!mod && (e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'KeyS')) {
        if (one && !R.isMain(one) && e.code !== 'KeyS') return false;
        e.preventDefault();
        if (e.repeat) return true;
        if (e.code === 'KeyS') { splitHere(); return true; }   // one rule with the ✂ (SU1 #11)
        const id = mainTarget();
        if (!id) { S.say(lines.noClipHere || 'No clip at the playhead'); return true; }
        if (e.code === 'KeyA') S.cmd.trimHead(id); else if (e.code === 'KeyD') S.cmd.trimTail(id); else S.cmd.split(id);
        return true;
      }
      if (!mod && (e.code === 'Backspace' || e.code === 'Delete')) {
        const mains = ids.filter(id => R.isMain(id));
        if (!mains.length) return false;
        e.preventDefault();
        if (ids.length > 1) { S.say(lines.deleteOne || 'Delete one clip at a time'); return true; }
        S.cmd.del(mains[0]);
        return true;
      }
      if (mod && (e.key === 'd' || e.key === 'D') && one && R.isMain(one)) { e.preventDefault(); S.cmd.duplicate(one); return true; }
      return false;
    },
    /* the S key's rule (splitHere below). #1243 S5's tray Split splits its own item since review L3-3 (11 Nov); this stays a seam */
    splitHere: () => splitHere(),
    _state: () => ({ mode: mode, lastPid: lastPid, pendingFx: pendingFx })   // suite seam
  };

  /* SPLIT AND S ARE ONE RULE (DESIGN §8.3's table; SU1 #11, the PM's call 12 Oct; the play row's ✂ until #1243 S5 moved Split onto
     every item's tools, FM.editor.splitHere): a selected item that is not a main clip is split
     itself ("split the item"); a main clip is split when the playhead is inside it; otherwise the main clip under the playhead is
     selected and split. The ✂ used to hand the selection straight to split, so with clip A selected and the playhead over B it
     refused "Move the playhead onto the clip to split" while S split B — a beginner taps the ✂, and expects it to split what is under
     the line. */
  function splitHere() {
    const S = FM.spine;
    if (!S || !S.cmd) return;
    const lines = (FM.spineWords && FM.spineWords.lines) || {};
    const ids = FM.selectionIds ? FM.selectionIds() : [];
    const R = S.read(FM.scene), one = ids.length === 1 ? ids[0] : null, t = FM.time || 0;
    if (one && !R.isMain(one)) { S.cmd.split(one); return; }
    const inside = id => { const l = FM.layerById(FM.scene, id); return !!l && t > (+l.start || 0) + 1e-4 && t < (+l.start || 0) + (+l.duration || 0) - 1e-4; };
    let id = (one && inside(one)) ? one : null;
    if (!id) {
      const m = S.mainAtTime(R, t);
      if (m && FM.selectLayer && FM.scene.selectedId !== m.id) FM.selectLayer(m.id);
      id = m ? m.id : null;
    }
    if (!id) { S.say(lines.noClipHere || 'No clip at the playhead'); return; }
    S.cmd.split(id);
  }

  /* ═══ #1258 CLAUSE 2: THE EDITOR CHOICE ON NEW PROJECT (the plan's K3, recommended: a switch beside Create). ═══
     His words (23 Nov): "there should be an option when you press create, like when you're in the create menu and creating a new
     project, there should be an option to, you know, decide whether you're going to use simple editor or not."
     Home's New project dialog (index.html #hm-dialog, js/home.js) gets a two-way switch, Editor: Simple | Full, in a row of its own
     just above Cancel and Create, laid out as the dialog's other rows are (.hm-fld: the name on the left, the control on the right; in
     the button row itself it pushed Create onto a line of its own at 380). It is put there by THIS file each time the dialog opens (an
     observer on the dialog's class; home.js is not touched),
     and it starts at what a new project would get today (forNew(): this device's fm.editor.last). Create already hands forNew() to
     the new project's card (home.js newEditor), so the switch only has to write what forNew() reads: a deliberate pick is written
     to fm.editor.last when Create makes the project (as the cog's switch writes it), a pick he cancelled writes nothing, and an
     untouched Create writes nothing. Its words are the cog's own (Editor, Simple, Full),
     its buttons carry no data he typed, and it is built with createElement / textContent. Under D22 B with Simple switched off it is
     not drawn (forNew() is always Full then). */
  const NP_CLS = 'sm-np-ed';
  /* review R13-2: a tap only CHOOSES (npPick); fm.editor.last is written when he makes the project (Create, or Enter in the name
     field: npEdCommit, heard on the dialog in the capture phase, so it lands before home.js's own handler reads forNew()). A tap
     on Simple and then Cancel used to leave fm.editor.last on Simple, so the next New project and a template's New project from
     template opened in Simple although he had cancelled. The pick starts over at forNew() each time the dialog opens. */
  let npPick = null, npTouched = false, npOpen = false;
  function npEdPick(ed) {
    npPick = ed; npTouched = true;
    npEdSync();
  }
  function npEdCommit(e) {
    if (!npTouched || !npPick) return;
    const t = e.target;
    const create = e.type === 'click' ? !!(t && t.closest && t.closest('#hm-create'))
      : (e.key === 'Enter' && !!(t && t.id === 'hm-new-name'));
    if (!create) return;
    try { localStorage.setItem('fm.editor.last', npPick); } catch (x) {}
    npTouched = false;
  }
  function npEdSync() {
    const g = document.querySelector('#hm-dialog .' + NP_CLS);
    if (!g) return;
    const now = npPick || forNew();
    g.querySelectorAll('button[data-ed]').forEach(b => {
      const on = b.dataset.ed === now;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }
  function npEdMount() {
    const dlg = document.getElementById('hm-dialog');
    if (!dlg || dlg.classList.contains('hidden')) { npOpen = false; return; }
    if (!npOpen) { npOpen = true; npPick = forNew(); npTouched = false; }   /* a fresh opening starts on what a new project gets */
    const acts = dlg.querySelector('.hm-dlg-actions');
    let g = dlg.querySelector('.' + NP_CLS);
    if (!enabled()) { if (g) g.remove(); return; }
    if (!acts || !acts.parentNode) return;
    if (!g) {
      const w = W();
      g = document.createElement('div');
      g.className = 'hm-fld ' + NP_CLS;   // the dialog's own row look (name left, control right)
      const l = document.createElement('span'); l.className = 'sm-np-l'; l.textContent = w.title || 'Editor'; l.setAttribute('aria-hidden', 'true');
      const seg = document.createElement('div');
      seg.className = 'sm-np-seg';
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', w.title || 'Editor');
      [['simple', w.simple || 'Simple'], ['full', w.full || 'Full']].forEach(p => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'sm-np-b'; b.dataset.ed = p[0]; b.textContent = p[1];
        b.setAttribute('role', 'radio');
        b.addEventListener('click', e => { e.preventDefault(); npEdPick(p[0]); });
        seg.appendChild(b);
      });
      /* a radiogroup's arrows move the choice, as the cog's own switch does with a tap */
      seg.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault(); e.stopPropagation();
        const next = (npPick || forNew()) === 'simple' ? 'full' : 'simple';
        npEdPick(next);
        const b = seg.querySelector('button[data-ed="' + next + '"]'); if (b) b.focus();
      });
      g.append(l, seg);
      acts.parentNode.insertBefore(g, acts);
    }
    npEdSync();
  }
  function npEdWatch() {
    const dlg = document.getElementById('hm-dialog');
    if (!dlg || typeof MutationObserver !== 'function') return;
    new MutationObserver(npEdMount).observe(dlg, { attributes: true, attributeFilter: ['class'] });
    dlg.addEventListener('click', npEdCommit, true);
    dlg.addEventListener('keydown', npEdCommit, true);
    npEdMount();
  }

  function wire() {
    npEdWatch();
    if (GATED) body().classList.toggle('sm-on', enabled());
    if (GATED && FM.settings && FM.settings.onChange) FM.settings.onChange(() => { if (!!enabled() !== body().classList.contains('sm-on')) FM.editor.onPreviewFlip(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})(window.FM);
