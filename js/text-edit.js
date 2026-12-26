/* FreeMotion — Text edit mode ([the reference app] style).
 * A focused, full-screen text-entry mode: a big text field docked under the top toolbar (#439) + a
 * compact top toolbar with exactly four controls — Align · Font · Size · Colour — and a ✓ Done.
 * Everything else (bold/italic, spacing, line-height, curve, outline, animation, captions) stays in
 * the inspector's "Edit Text" category (it keeps those out of the focused text bar too).
 * Cloned from crop-tool.js's overlay lifecycle, with all on-canvas geometry stripped.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let active = null;                 // { layerId, prevText, cap, cue, cueArr, cueIndex, cueText, cueGone, createdCue } — see bindTo()
  const MIN_PREVIEW = 120;           // px of canvas that must survive the keyboard lift
  let bar = null, dock = null, panel = null, input = null, pop = null, popKind = '', popBtn = null, popBuild = null;
  let unwatch = null;                // FM.screen.watch()'s one-call unsubscribe
  let stageRO = null;                // ResizeObserver on #stage (desktop card anchor)
  let cueNav = null;                 // the ‹ n/N › strip shown on a caption track
  let capsBox = null, capsList = null;   // #984: the caption list inside the PC captions box (a caption track only)
  /* #1255 TX2 (the new look's composer, see "TX2" below): this session is TX2's; the phone's style drawer; its open tab; the host of
     the option sections (the drawer on a phone, the column on a computer); the computer's full-height column is up; the last keyboard
     height measured (the drawer takes the keys' place at their height, so nothing above it moves) */
  let tx2 = false, drawer = null, tx2Tab = 'font', tx2Body = null, tx2Col = false, kbSeen = 0;

  /* ---- which editor am I? --------------------------------------------------
   * PHONE: a full-screen takeover — toolbar on the top edge, field docked just under it (#439), the
   * app grid collapsed to one cell. DESKTOP: one floating card at the bottom of the stage, with the
   * app left exactly as it was.
   *
   * This string must stay byte-identical to the @media in styles.css. Until v6.17 there was no branch
   * here at all — grep of this file for innerWidth|matchMedia returned nothing — so the phone sheet
   * WAS the desktop layout, and its two halves ended up 1114.8px apart on a 2000x1250 window. A gate
   * that disagrees with the stylesheet by one pixel is worse than no gate: you get a card positioned
   * by this code wearing the phone's CSS, or the reverse. */
  const DESKTOP_MQ = '(min-width: 701px)';
  function isDesktop() { return window.matchMedia(DESKTOP_MQ).matches; }
  // The card's width band, and the clearance it keeps from the stage's bottom edge and from the canvas.
  // Every px of CARD_GAP is a px off the picture you are typing into — the card is docked INSIDE the
  // stage, so the canvas has to shrink to clear it — hence 12 rather than a roomier-looking 16.
  const CARD_MIN = 320, CARD_MAX = 560, CARD_GAP = 12;

  function layer() { return active ? FM.scene.layers.find(l => l.id === active.layerId) : null; }

  /* ---- caption tracks ------------------------------------------------------
   * A caption track's visible string is the CUE at the playhead, not layer.text — so on one of those
   * this editor binds to a cue. Without this, typing on a caption layer wrote to layer.text, which
   * the compositor never reads once captions exist: the field worked, the picture never changed.
   * (That is the whole "captions are fake" experience.) */
  function isCapTrack(l) { return !!(FM.captions && FM.captions.isTrack(l)); }
  function cueList(l) { return (l && Array.isArray(l.captions)) ? l.captions : []; }
  /* ═══ THE SESSION HOLDS THE CAPTION ITSELF, NOT ITS PLACE IN THE LIST (queue 690, second hunt) ═══════════════════
   * It used to hold `cueIndex` and read cues[cueIndex] on every keystroke and at Done. But the Aa sheet of THIS editor
   * hosts the caption list (captions.js, through the inspector's text extras), and its ✕ splices a caption out while
   * its Start / End fields re-sort the list — so the number quietly came to name a NEIGHBOUR. Measured on his flow:
   * typing caption 2, ✕ on a stray caption 1, ✓ — the captions read [Bravo, edited | Bravo, edited]: his words were
   * written over Charlie and Charlie's own words were gone, with no warning. Re-timing the caption he was typing did
   * the same to another one.
   * So the session binds the cue OBJECT, and the position is only ever derived from it (indexOf), for the n / N label
   * and for ‹ ›. What it remembers besides is only how to recognise that caption again:
   *   cueArr   — the list it was found in. Missing from the SAME list = it was deleted, and the session is bound to
   *              nothing (cueGone): his words go nowhere rather than onto whichever caption now sits in its place.
   *   cueText  — the words this editor last gave it. Missing from a REBUILT list (trimming the clip's head, a split,
   *              Detect speech, an undo all hand back copies) = the copy carrying exactly those words, nearest where
   *              it was — writing to that one can never replace anybody else's words.
   *   cueIndex — where it last was, to break a tie between copies and to know where ‹ › start from once it is gone. */
  function bindTo(cues, i) {
    active.cue = cues[i]; active.cueArr = cues; active.cueIndex = i; active.cueText = active.cue.text || ''; active.cueGone = false;
    return active.cue;
  }
  function nearestCopy(cues, same) {
    let best = -1;
    cues.forEach((c, i) => { if (same(c) && (best < 0 || Math.abs(i - active.cueIndex) < Math.abs(best - active.cueIndex))) best = i; });
    return best;
  }
  function activeCue() {
    if (!active || !active.cue || active.cueGone) return null;
    const cues = cueList(layer());
    const k = cues.indexOf(active.cue);
    if (k >= 0) { active.cueIndex = k; active.cueArr = cues; return active.cue; }
    const copy = cues === active.cueArr ? -1 : nearestCopy(cues, c => (c.text || '') === active.cueText);
    if (copy >= 0) return bindTo(cues, copy);
    active.cueGone = true;
    return null;
  }
  /* Where the field's words go: the bound caption on a caption track, layer.text on any other text — including a track
   * whose last caption was deleted under the editor, because the picture then shows layer.text, as it always did here.
   * A caption session whose caption has gone writes NOTHING — falling back to the caption now in its old position is
   * the bug above. */
  function writeField(l) {
    if (!active.cap || !isCapTrack(l)) { l.text = input.value; return; }
    const c = activeCue();
    if (c) { c.text = input.value; active.cueText = c.text; }
  }
  /* Which cue should this session edit? The one live at the playhead; failing that a NEW one there,
   * so typing always has somewhere visible to land. An auto-created cue that is still empty at Done
   * is removed again, so opening the editor by accident leaves no litter. */
  function bindCue(l) {
    if (!isCapTrack(l)) return;
    active.cap = true;
    let i = FM.captions.indexAt(l, FM.time);
    if (i < 0) {
      i = FM.captions.addCue(l, Math.max(0, FM.captions.localTime(l, FM.time)), null, true);
      /* #1383 (4): addCue refuses where a new cue could only cover another (a gap under MIN_CUE); then the nearest caption
         is the one edited, and nothing is marked as made here, so Done can never drop a caption he wrote */
      if (i >= 0) active.createdCue = true;
      else i = FM.captions.nearestIndex(l, FM.time);
    }
    bindTo(cueList(l), i);
  }
  function gotoCue(i) {
    const l = layer(); if (!l) return;
    const cues = cueList(l);
    if (!cues.length) return;
    /* THE CAPTION IS PICKED BEFORE THE BLANK ONE IS DROPPED (queue 690, second hunt). The editor opened in a gap adds a
       blank caption there (bindCue), and leaving it drops it again — which moves every caption after it down one. This
       used to drop FIRST and then use the number it was handed, so › from the gap after Alpha opened Charlie and Bravo
       was skipped; from before the first caption it opened Bravo. The target is now the caption at that number when
       › was pressed, found again after the drop. When the target WAS that blank (‹ from before the first caption,
       › from after the last) it is gone, and the nearest real caption is used, exactly as before. */
    const target = cues[Math.max(0, Math.min(cues.length - 1, i))];
    // Leaving a cue we invented and never typed into: drop it rather than stranding a blank cue.
    const n0 = cues.length;
    dropEmptyCreated();
    const cues2 = cueList(l);
    const dropped = cues2.length !== n0;
    if (!cues2.length) { updateCueNav(); return; }
    let k = cues2.indexOf(target);
    if (k < 0) k = Math.max(0, Math.min(cues2.length - 1, i));
    const c = bindTo(cues2, k);
    if (FM.scrubTime) FM.scrubTime((l.start || 0) + c.start + Math.min(0.05, (c.end - c.start) / 2));
    if (input) { input.value = c.text || ''; try { input.focus(); input.select(); } catch (_) {} }
    if (dropped) cueListChanged(); else updateCueNav();   // the Aa sheet's rows follow a dropped blank (queue 690)
    FM.requestRender();
  }
  // ‹ and ›. From a caption that has been deleted under the editor, the one that took its place counts as the next.
  function stepCue(d) {
    const here = activeCue() ? active.cueIndex : (active.cueIndex || 0) - (d > 0 ? 1 : 0);
    gotoCue(here + d);
  }
  function dropEmptyCreated() {
    if (!active || !active.createdCue) return;
    const l = layer(), c = activeCue();
    if (l && c && !(c.text || '').trim()) {
      const cues = cueList(l), k = cues.indexOf(c);
      if (k >= 0) { cues.splice(k, 1); active.cueGone = true; }
    }
    active.createdCue = false;
  }
  /* THE Aa SHEET'S CAPTION LIST FOLLOWS THE STRIP (queue 690, seventh hunt). The strip's + sorts a new caption into
   * the middle of the list, and ‹ › drop a blank one the editor made in a gap; the sheet's rows stayed as they were
   * drawn, so after + it showed three rows over four captions — and each row's ✕ removed by its old place, deleting
   * a caption he never touched (captions.js now removes by the caption itself; this makes the rows true again).
   * Only the list is redrawn, in place — not the whole sheet (rebuildPop), which would throw away its scroll and
   * every other control's state for a change that is not theirs. */
  function cueListChanged() {
    updateCueNav();
    const l = layer(), box = (pop && popKind === 'extras') ? pop.querySelector('.cap-list') : null;
    if (box && l && FM.captionsEditor) FM.captionsEditor.mount(box, l);
    const box2 = tx2Body ? tx2Body.querySelector('.cap-list') : null;   // #1255 TX2: the drawer's or the column's Captions list, the same way
    if (box2 && l && FM.captionsEditor) FM.captionsEditor.mount(box2, l);
    refreshCaps();   // …and the PC captions box's own copy of the list (#984)
  }
  /* THE CAPTION LIST IN THE PC CAPTIONS BOX (#984). Drawn only while the editor sits in the Add menu's box — on the
     phone, and on PC when that box cannot be used, the list stays where it always was (the Aa sheet), so nothing
     draws a list nobody can see. The same captions.js builder as the Aa sheet and the inspector's Captions card, so
     the three can never drift into different editors. */
  function mountCaps() {
    if (!active || !capsList || !panel || !panel.classList.contains('te-capdock')) return;
    const l = layer();
    if (l && FM.captionsEditor) FM.captionsEditor.mount(capsList, l);
  }
  /* Redraw the box's list only when it no longer shows the captions — a caption dragged on the timeline beside it, an
     undo, a list edited in the Aa sheet or the inspector. Compared row by row with what is drawn, so the redraw that
     the list's own buttons already did is not done twice, and never while a field in it has the caret: rebuilding
     would throw away the number being typed. */
  function capsStale(l) {
    const cues = cueList(l), rows = capsList.querySelectorAll('.cap-row'), drawn = capsList._capDrawn;
    if (!drawn || drawn.layer !== l || rows.length !== cues.length || drawn.cues.length !== cues.length) return true;
    for (let i = 0; i < cues.length; i++) {
      if (drawn.cues[i] !== cues[i]) return true;   // the same words in a replaced caption are still the wrong row
      const t = rows[i].querySelectorAll('.cap-time'), tx = rows[i].querySelector('.cap-text');
      if (t.length < 2 || +t[0].value !== +cues[i].start || +t[1].value !== +cues[i].end) return true;
      if (!tx || tx.textContent !== ((cues[i].text || '').trim() || 'Empty')) return true;
    }
    return false;
  }
  function refreshCaps() {
    if (!active || !capsList || !panel || !panel.classList.contains('te-capdock')) return;
    const l = layer();
    if (!l || capsList.contains(document.activeElement) || !capsStale(l)) return;
    mountCaps();
  }
  /* What he types shows in the list as he types it — the row is the same caption, so reading the old words beside the
     field would look like the typing went nowhere. One row's label, not a redraw: the list is rebuilt only when its
     rows change. */
  function syncCapRow() {
    if (!capsList || !active || !active.cap) return;
    const c = activeCue(), l = layer();
    if (!c || !l) return;
    const k = cueList(l).indexOf(c);
    const row = capsList.querySelectorAll('.cap-row')[k];
    const t = row && row.querySelector('.cap-text');
    if (!t) return;
    const s = (c.text || '').trim();
    t.textContent = s || 'Empty';   // textContent: caption text is his data, never innerHTML
    t.classList.toggle('cap-empty', !s);
  }
  function updateCueNav() {
    if (!cueNav) return;
    const l = layer(), cues = cueList(l);
    const lbl = cueNav.querySelector('.te-cue-lbl');
    if (lbl) lbl.textContent = cues.length && activeCue() ? 'Cue ' + (active.cueIndex + 1) + ' / ' + cues.length : 'No cue';
  }

  // Built-in families (mirrors inspector.js FONTS); imported fonts come from FM.fonts.list().
  const FONTS = ['Inter, sans-serif', 'Helvetica, Arial, sans-serif', 'Georgia, serif', 'Times New Roman, serif', 'Courier New, monospace', 'Impact, sans-serif', 'Verdana, sans-serif', 'Trebuchet MS, sans-serif', 'Palatino, serif', 'Comic Sans MS, cursive'];
  function fontLabel(css) {
    const mine = (FM.fonts ? FM.fonts.list() : []).find(f => f.css === css);
    if (mine) return mine.name;
    return String(css || 'Inter').split(',')[0].trim();
  }

  const ALIGN_ICON = {
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h13"/></svg>',
    center: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M7 12h10M6 18h12"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M10 12h10M7 18h13"/></svg>',
  };

  function elc(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }

  // ---- top toolbar buttons -------------------------------------------------
  function updateBarLabels() {
    const l = layer(); if (!l || !bar) return;
    const a = l.align || 'left';
    bar.querySelector('.te-align').innerHTML = ALIGN_ICON[a] || ALIGN_ICON.left;
    const fb = bar.querySelector('.te-font-lbl'); if (fb) fb.textContent = fontLabel(l.fontFamily);
    const sb = bar.querySelector('.te-size-lbl'); if (sb) sb.textContent = Math.round(l.fontSize || 96);
    const sw = bar.querySelector('.te-swatch'); if (sw && FM._fillGet) sw.style.background = FM._fillGet(l);
    if (tx2) tx2Sync();   // #1255 TX2: the option sections and the buttons' names follow the same change
  }

  function cycleAlign() {
    const l = layer(); if (!l) return;
    const order = ['left', 'center', 'right'];
    l.align = order[(order.indexOf(l.align || 'left') + 1) % 3];
    FM.requestRender(); updateBarLabels();
  }

  // ---- transient sub-popover (font rail / size slider / colour) ------------
  function closePop() {
    const wasExtras = popKind === 'extras';
    if (pop && pop.parentElement) pop.parentElement.removeChild(pop); pop = null; popKind = ''; popBtn = null; popBuild = null; if (bar) bar.querySelectorAll('.te-btn.on').forEach(b => b.classList.remove('on')); reflowForPop();   // give the canvas its band back (queue 602)
    if (wasExtras) refreshCaps();   // #984: the Aa sheet's list may have changed the captions under the box's own list
  }
  /* Re-run the layout because the sheet's presence changes how much chrome stands between the top of
     the screen and the canvas (queue 602). Nothing else fires: a padding change raises no resize event,
     and opening a popover raises no viewport event either — which is exactly why the canvas used to sit
     still while a 447px sheet appeared on top of it.
     ⚠️ GUARDED, because closePop also runs from teardown(), when the bar is already gone and there is
     no editor left to lay out. */
  function reflowForPop() { if (active && bar && FM.screen && FM.screen.metrics) onViewport(); }
  function positionPop() {
    if (!pop) return;
    pop.style.height = '';   // only the PC captions box sets one (#984 review) — a window resized out of it mid-sheet
    if (isDesktop()) {
      // The card is docked at the BOTTOM of the stage, so a popover hung UNDER the toolbar the way the
      // phone hangs it would land on the text field it belongs to. Open upwards instead, width-matched
      // to the card — .te-pop's base left:8/right:8 is the phone's full-window inset, which on a 2000px
      // window measured a 1984px-wide rail holding cards that are 76-108px each.
      if (!panel) return;
      /* #984 — IN THE CAPTIONS BOX, A SHEET OPENS INSIDE THE BOX. The editor fills the Add menu's box there, so the
         column rule below would put the sheet under the card's bottom edge, which is the bottom of the window. Under
         the toolbar instead, over the rest of the box, scrolling inside it: the toolbar stays on top, so the button
         that opened a sheet still closes it and ✓ is always there. Every kind scrolls here, not only Aa and the font
         list — the box is short, and a colour picker taller than it would otherwise run off the bottom of the screen. */
      const capDock = panel.classList.contains('te-capdock') && !!bar;
      pop.classList.toggle('te-pop-capdock', capDock);
      pop.style.overflowY = '';
      if (!capDock && popKind !== 'extras' && popKind !== 'font') pop.style.maxHeight = '';   // a window resized out of the box mid-sheet
      /* …and it COVERS the box under the toolbar, edge to edge (#984 review). It used to stop 6 px short of the box's
         sides and bottom and 4 px under the toolbar, with round corners, and the box's own list showed through the gaps —
         at 1920x1080 the top of "+ Add cue at playhead" under the sheet's bottom edge. Square, and exactly the rest of the
         box, so nothing of the box can peek round it (styles.css .te-pop-capdock). */
      if (capDock) {
        const pr = panel.getBoundingClientRect(), top = Math.round(bar.getBoundingClientRect().bottom);
        const h = Math.max(60, Math.round(pr.bottom) - top);
        pop.style.bottom = 'auto';
        pop.style.left = Math.round(pr.left) + 'px';
        pop.style.width = Math.round(pr.width) + 'px';
        pop.style.top = top + 'px';
        pop.style.height = h + 'px';
        pop.style.maxHeight = h + 'px';
        pop.style.overflowY = 'auto';
        return;
      }
      /* #147 — Ezra: "this pop up menu on pc is so shit, it literally covers up the text while you
       * edit it, get it off the canvas… you could just put it in the add menu, so it doesnt take up
       * real estate on the screen."
       * MEASURED (tests/_tecover.html) on a 1280x860 window: the editor CARD covers 0.0% of the
       * canvas — layoutDesktop already reserves a band for it and that works. The Aa popover covers
       * **100.0%**. It is the whole complaint, and the card is not.
       * So the popover goes where he said: the side column, which is off the canvas by construction
       * and is already the app's home for exactly this kind of vertical list of controls. Only the
       * popover moves — relocating the card as well would be re-architecture for a surface measured
       * at zero coverage.
       * Falls back to the old over-the-stage placement when that column is too small to hold it
       * (a narrow window, or Studio's short inspector band), so this can never make things worse than
       * they were. */
      const col = document.getElementById('inspector-panel');
      const cr = col && col.getBoundingClientRect();
      if (cr && cr.width >= 200 && cr.height >= 240) {
        /* …below the CARD when the card is in this column too (#147 second half). They used to be able
         * to share the column because only one of them was ever in it; now the popover has to start
         * where the card ends, or the Aa sheet opens straight over the toolbar that summoned it. */
        const cardBottom = panel.classList.contains('te-docked')
          ? Math.round(panel.getBoundingClientRect().bottom + 8) : Math.round(cr.top + 8);
        pop.style.bottom = 'auto';
        pop.style.left = Math.round(cr.left + 8) + 'px';
        pop.style.width = Math.round(cr.width - 16) + 'px';
        pop.style.top = cardBottom + 'px';
        // Only the Aa sheet gets a cap — same reasoning as the fallback below: it is the one popover
        // with overflow-y:auto, so it is the one a max-height can rescue rather than clip.
        if (popKind === 'extras' || popKind === 'font') pop.style.maxHeight = Math.max(140, Math.round(cr.bottom - cardBottom - 8)) + 'px';
        return;
      }
      const r = panel.getBoundingClientRect();
      pop.style.left = Math.round(r.left) + 'px';
      pop.style.width = Math.round(r.width) + 'px';
      /* UP OR DOWN, whichever is not the canvas (queue 249). Opening upward used to be unconditional,
       * capped to "all the room above the card" — and above the card IS the canvas, so on a short
       * window the cap simply licensed covering it. Measured at 900x760: canvas 186x330 at y=14, the
       * popover 560x347 at y=16, i.e. 99.5% of the picture you are typing on, which is his original
       * report word for word.
       * That is a SHORT-WINDOW problem rather than a layout one — it bites whichever desktop layout
       * happens to put the canvas above the card — so the rule is about space, not about layouts:
       * measure the room above the card that is genuinely clear of the canvas, and if there is not
       * enough, open DOWNWARD instead. Below the card is the timeline, which is not the thing you are
       * looking at while you type — the same trade layoutDesktop already makes when the stage is too
       * short to host the card at all. */
      const cvEl = document.getElementById('preview');
      const cvr = cvEl && cvEl.getBoundingClientRect();
      const MIN_POP = 180;
      // Room above the card, stopping at the canvas rather than running over it.
      const clearAbove = Math.round((cvr && cvr.bottom > 0 ? Math.max(0, r.top - cvr.bottom) : r.top) - 2 * CARD_GAP);
      const roomBelow = Math.round(window.innerHeight - r.bottom - 2 * CARD_GAP);
      if (clearAbove < MIN_POP && roomBelow > clearAbove) {
        pop.style.bottom = 'auto';
        pop.style.top = Math.round(r.bottom + CARD_GAP) + 'px';
        if (popKind === 'extras' || popKind === 'font') pop.style.maxHeight = Math.max(140, roomBelow) + 'px';
        return;
      }
      pop.style.top = 'auto';
      pop.style.bottom = Math.round(window.innerHeight - r.top + 8) + 'px';
      /* The "Aa" sheet used to be the ONLY popover that could be taller than the room around the card,
         because it was the only one with overflow-y:auto — capping any of the others would have clipped
         them rather than scrolling them. The FONT list joins it from queue 520: on PC it wraps into a
         grid that fills the space and scrolls vertically, so it can now both outgrow the room and
         survive being capped. The others are still 50-89px tall and still must not be capped. */
      if (popKind === 'extras' || popKind === 'font') pop.style.maxHeight = Math.max(140, clearAbove) + 'px';
      return;
    }
    if (!bar) return;
    /* ⚠️ BELOW THE DOCK, NOT BELOW THE BAR — queue 576. Ezra: *"All of the text edit options now get
       blocked by the part that shows you what you typed, fix this so they push it down or go below it,
       whatever's best."* He gave two acceptable answers; this is the second.
       MEASURED at 380px: the options panel opened at **y 63** — `bar.bottom + 6` — while `.te-dock`,
       the box showing what you typed, occupies **y 57 to 145**. The dock is **z-index 80** and the panel
       is **79**, so the dock painted straight over the options, and a hit-test inside the overlap
       returned the dock's TEXTAREA rather than anything in the panel. Not merely hidden: unclickable.
       Raising the panel's z-index would be the wrong fix — it would put the options OVER the words he is
       typing, which is the same complaint with the two halves swapped. Opening below the dock is what he
       asked for and keeps both readable at once.
       ⚠️ Measured live rather than hard-coded to 145: the dock GROWS with the text he types (it is the
       preview of his own words), so a constant would be wrong the moment he reaches a second line. */
    const r = bar.getBoundingClientRect();
    let below = r.bottom;
    const dockEl = document.querySelector('.te-dock');
    if (dockEl) {
      const dr = dockEl.getBoundingClientRect();
      if (dr.height > 0 && dr.bottom > below) below = dr.bottom;
    }
    pop.style.top = (below + 6) + 'px';
    /* ⚠️ AND CAP IT, WHICH THE PHONE NEVER DID (queue 602). Ezra, with a screenshot of this exact
     * sheet: *"All of these options block you even seeing the text"*.
     * MEASURED at 375x812 with the editor live: te-bar 0–57, te-dock 57–145, **the Aa sheet 168–615**,
     * the preview 295–662. The sheet's 447px swallows the preview whole — a hit test at the preview's
     * centre returns the sheet, not the canvas — and with a ~336pt keyboard the usable window is 0–476,
     * so the picture is gone entirely. **This is the third time the same bug has been fixed on the
     * DESKTOP and never here:** #147 measured the Aa popover covering 100.0% of the canvas and moved it
     * to the side column, and queue 249 measured 99.5% on a short window and taught it to open downward.
     * Both branches above cap `maxHeight` for exactly these two popovers. The phone branch set a `top`
     * and stopped, so the one layout he actually uses is the one that never got the fix.
     * ⚠️ THE CAP IS MEASURED OFF #stage's BORDER BOX, NOT OFF THE PREVIEW — deliberately, and this is
     * the whole reason it cannot oscillate. layoutPhone below adds this popover's height to the stage's
     * padding so the canvas slides out from under it; if the cap were derived from where the canvas
     * currently IS, each pass would move the canvas and change the cap, which is the 8.6px/pass drift
     * `tests/_kbdevice.py --mutate padtop-feedback` exists to catch. #stage's height comes from its GRID
     * TRACK, so its border box is immune to the padding written into it. Same invariant, same reason. */
    if (popKind === 'extras' || popKind === 'font') {
      const st = document.getElementById('stage');
      const sr = st && st.getBoundingClientRect();
      if (sr && sr.height > 0) {
        const top = below + 6;
        /* ⚠️ THE FLOOR IS THE VISIBLE WINDOW'S BOTTOM, NOT THE STAGE'S — and getting this wrong is a
         * whole bug on its own, which the first version of this cap had. #stage's border box runs to
         * the bottom of the LAYOUT viewport (812 on the measured phone). The keyboard covers the last
         * ~336 of that, so a cap measured against the stage reads 533px of room where the user can
         * actually see 197. The sheet then does not get capped at all, the stage lift below pushes the
         * canvas down to clear it, and the preview lands at 642–796 — under the keyboard. Overlap zero,
         * picture still invisible, which is his complaint with the cause swapped.
         * `FM.screen.metrics().bottom` is where the visible window ENDS in layout coordinates, which is
         * the number this cap has always needed. On a desktop, with no keyboard, it equals the layout
         * bottom and this behaves exactly as it reads. */
        const m = (FM.screen && FM.screen.metrics) ? FM.screen.metrics() : null;
        const floor = Math.min(sr.bottom, m ? m.bottom : sr.bottom);
        /* −26, not −8: the cap has to reserve exactly what the LIFT will spend, or MIN_PREVIEW is a
         * promise the layout then breaks. layoutPhone adds `popLift()` (this height + 6) and its own
         * +12 allowance on top, so a cap that only kept MIN_PREVIEW + 8 clear handed 18 of those px
         * straight back. Measured with a simulated 336pt keyboard: 113px of canvas survived where 120
         * was reserved. 6 + 12 + 8 = 26 makes the two agree. */
        const room = Math.round(floor - MIN_PREVIEW - top - 26);
        pop.style.maxHeight = Math.max(160, room) + 'px';
      }
    }
  }
  /* What the open Aa/font sheet costs the canvas, for layoutPhone's padding sum. 0 when nothing is
     open or when the popover is one of the small ones, which must never be capped or lifted for. */
  function popLift() {
    if (!pop || (popKind !== 'extras' && popKind !== 'font')) return 0;
    /* offsetHeight, NOT getBoundingClientRect (#912): the pop now hinges open, and this is re-read on
       every viewport change — a keyboard rising during the 320ms entrance would measure the rotated start
       frame, a fraction of the sheet, and lift the canvas for a sheet a fifth of its real height. Layout
       ignores transforms; at rest the two agree. */
    const ph = pop.offsetHeight;
    return ph > 0 ? Math.round(ph + 6) : 0;
  }
  function openPop(kind, build, btn) {
    if (popKind === kind) { closePop(); return; }
    closePop();
    pop = elc('div', 'te-pop te-pop-' + kind);
    build(pop);
    // Same focus guard as the bar, but it must NOT cover the native controls: preventing pointerdown
    // on a range input stops the thumb from dragging, and on a select stops the picker from opening.
    pop.addEventListener('pointerdown', e => {
      const t = e.target;
      if (t && t.closest && t.closest('input, select, textarea')) return;
      e.preventDefault();
    });
    document.body.appendChild(pop);
    popKind = kind; popBtn = btn || null; popBuild = build;
    if (btn) btn.classList.add('on');
    positionPop();
    reflowForPop();   // the sheet is chrome now — the canvas has to move out from under it (queue 602)
    /* IT OPENS OUT OF THE BUTTON THAT WAS TAPPED (#912 clause 4 — "any static menu … give it one").
       Here and NOT in rebuildPop, which swaps in a fresh node every time a control inside changes: an
       entrance on the class alone would replay on every colour pick. The hinge's x is the button's
       centre, so the sheet swings down from under the thing you pressed; `te-pop-up` is the PC branch
       that anchors the card by its bottom and so has to grow upward.
       AFTER the reflow, which re-runs positionPop and can move the pop, and BEFORE the class, because
       the class's start frame is a scaled/rotated box whose rect is not where the pop will rest. */
    if (btn) {
      const br = btn.getBoundingClientRect(), pl = pop.getBoundingClientRect().left;
      if (br.width > 0) pop.style.setProperty('--te-pop-ox', Math.round(br.left + br.width / 2 - pl) + 'px');
    }
    pop.classList.toggle('te-pop-up', pop.style.top === 'auto');
    pop.classList.add('te-pop-in');
  }
  // Rebuild the open popover in place (a control inside it changed and its sub-rows need re-rendering).
  function rebuildPop() {
    if (!pop || !popBuild) return;
    if (pop.parentElement) pop.parentElement.removeChild(pop);
    pop = elc('div', 'te-pop te-pop-' + popKind);
    popBuild(pop);
    document.body.appendChild(pop);
    positionPop();
  }

  function buildFontRail(host) {
    const l = layer(); if (!l) return;
    const rail = elc('div', 'te-font-rail');
    const addCard = (css, name) => {
      const card = elc('button', 'te-font-card' + (css === l.fontFamily ? ' on' : ''));
      card.type = 'button';
      const abc = elc('span', 'te-font-abc'); abc.textContent = 'Abc'; abc.style.fontFamily = css;
      const nm = elc('span', 'te-font-name'); nm.textContent = name;
      card.append(abc, nm);
      card.addEventListener('click', () => { const ly = layer(); if (!ly) return; ly.fontFamily = css; FM.requestRender(); updateBarLabels(); rail.querySelectorAll('.te-font-card.on').forEach(c => c.classList.remove('on')); card.classList.add('on'); });
      rail.appendChild(card);
    };
    // Settings → Show system fonts. Off = only the fonts you imported, so the rail is your own set.
    const showSystem = !FM.settings || FM.settings.get('systemFonts') !== false;
    if (showSystem) FONTS.forEach(css => addCard(css, css.split(',')[0].trim()));
    (FM.fonts ? FM.fonts.list() : []).forEach(f => addCard(f.css, f.name));
    // Import ([the reference app]'s "View All Fonts" → here it's the useful action: pull a font off the device)
    const imp = elc('button', 'te-font-card te-font-import', '<span class="te-font-abc">＋</span><span class="te-font-name">Import</span>');
    imp.type = 'button';
    imp.addEventListener('click', () => { if (!FM.fonts) return; FM.fonts.pick(rec => { const ly = layer(); if (!ly || !rec) return; ly.fontFamily = rec.css; FM.requestRender(); updateBarLabels(); if (popKind === 'font') openPop('font', buildFontRail); }); });
    rail.appendChild(imp);
    host.appendChild(rail);
    // scroll the selected card into view
    requestAnimationFrame(() => { const on = rail.querySelector('.te-font-card.on'); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'center', block: 'nearest' }); });
  }

  /* ═══ A TEXT'S SIZE GOES PAST 400 AND NEVER JUMPS (#1331) ═══════════════════════════════════════════════════════════════════════
   * His words: "Text has a bug with the resizing, it is capped at 400 and goes straight to it when you try and edit it from its base
   * number". Both Size controls (the new look's drag value, tx2SizeRow, and today's slider, buildSizePop) ended at a fixed 400, while a
   * new text is the canvas's short side / 6.75 (FM.defaultTextSize), more than 400 from about 2700 px up: the first touch wrote 400.
   *   THE RANGE   8 to the canvas's short side, and always the size the text has. Its top is never under the greatest size the text has
   *               had since the editor opened on it (sizeMost), so a text that came in larger than the canvas goes down and back up.
   *   THE DRAG    (sizeHand) a press writes nothing, nor does a wobble under 3 px; a drag goes on from the size the text has, wherever
   *               it was pressed, and nothing is banked past an end (inspector.js scrubGesture, every scrubber's own).
   *   THE SPEED   follows the canvas, so the range is the same length of finger on any: 4 px a point on 1080, 2 on 2160. And it follows
   *               the finger by the effect cards' own curve and glide (M6R and attachGlide, inspector.js): slow is fine, and a quick
   *               swipe crosses the range. The first move only says where the finger went, not how fast, so it counts as a slow one. */
  const SIZE_MIN = 8, SIZE_PX_PT = 4, SIZE_SLOP = 3;
  let sizeMost = 0;
  function sizeOf(l) { return Math.round(l.fontSize || 96); }
  function sizeShort() { const P = FM.scene && FM.scene.project, s = P ? Math.round(Math.min(P.width, P.height)) : 0; return s > 0 ? s : 1080; }
  function sizeEnds(l) { const v = sizeOf(l); sizeMost = Math.max(sizeMost, v); return [Math.min(SIZE_MIN, v), Math.max(SIZE_MIN, sizeShort(), sizeMost)]; }
  function sizePxPt() { return SIZE_PX_PT * 1080 / sizeShort(); }
  function sizeWrite(v) {
    const ly = layer(), n = Math.round(v);
    if (!ly || n === sizeOf(ly)) return;
    ly.fontSize = n; delete ly._smFit; FM.requestRender(); updateBarLabels();   // a size he sets is his: Simple's first tick fits only the size a title came with (fitNewTitle)
  }
  /* One finger, or the mouse, on a Size control. O: dir (1: a drag to the right raises it; -1: to the left), px() (screen px a point),
     gain(v) (what a px counts for at v px/ms), flick (a quick release goes on), wrote() (after each write) */
  function sizeHand(el, o) {
    const M = FM._m6r.M6R;
    let d = null, ends = [SIZE_MIN, SIZE_MIN], far = 1;
    const gest = FM._scrubGesture(() => { const ly = layer(); return ly ? sizeOf(ly) : SIZE_MIN; }, v => { sizeWrite(v); if (o.wrote) o.wrote(); }, v => Math.max(ends[0], Math.min(ends[1], v)));
    const rest = () => { d = null; gest.end(); el.classList.remove('on'); };
    const push = dx => !!layer() && gest.apply(o.dir * dx / o.px());
    const glide = o.flick ? FM._attachGlide(el, dx => push(dx * far), rest) : null;   // its listeners run before the ones below
    const stop = () => { if (glide) glide.cancelDrag(); rest(); };
    const calm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // one finger drives it, as on every scrubber (inspector.js, queue 690): while the first one's capture is live any other is ignored
    const other = e => !!(d && d.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== d.id && el.hasPointerCapture && el.hasPointerCapture(d.id));
    el.addEventListener('pointerdown', e => {
      if (other(e)) return;
      const ly = layer();
      if (!ly || (e.pointerType === 'mouse' && e.button !== 0)) { stop(); return; }
      ends = sizeEnds(ly);
      d = { id: e.pointerId, kind: e.pointerType, x: e.clientX, t: 0, v: 0, go: false };
      gest.begin();
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      el.classList.add('on');
    });
    el.addEventListener('pointermove', e => {
      if (!d || e.pointerId !== d.id) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) { stop(); return; }   // let go where this never heard of it
      const dx = e.clientX - d.x;
      if (!d.go && Math.abs(dx) < SIZE_SLOP) return;
      if (d.go) { const dt = Math.max(1, Math.min(100, e.timeStamp - d.t)); d.v += (Math.abs(dx) / dt - d.v) * (1 - Math.exp(-dt / M.tau)); }
      d.go = true; d.x = e.clientX; d.t = e.timeStamp;
      if (dx) push(dx * o.gain(d.v));
    });
    el.addEventListener('pointerup', e => {
      if (!d || e.pointerId !== d.id) return;
      if (!glide || !d.v || calm()) { stop(); return; }   // one lone move is no flick, and no glide under reduced motion
      far = Math.min(M.glide.maxGain, o.gain(d.v)); d = null;   // the glide is on its way (it ends in rest)
    });
    el.addEventListener('pointercancel', e => { if (d && e.pointerId === d.id) stop(); });
    return { stop: stop };
  }
  /* today's slider: the browser draws it and its arrow keys still work it, but the finger is its box's (.te-size-grab, styles.css), because
     the browser's own drag puts the thumb, and the size, wherever the press lands. A quick drag keeps the thumb with the finger; a slow
     one is finer than the thumb, or a range this long could not be set to the point */
  function buildSizePop(host) {
    if (!layer()) return;
    const row = elc('div', 'te-size-row'), grab = elc('div', 'te-size-grab');
    const slider = document.createElement('input');
    slider.type = 'range'; slider.step = '1';
    slider.className = 'te-size-slider';
    const val = elc('span', 'te-size-val');
    const show = () => {
      const ly = layer(); if (!ly) return;
      const r = sizeEnds(ly), v = String(sizeOf(ly));
      slider.min = String(r[0]); slider.max = String(r[1]); slider.value = v;   // the ends first: a range cuts its value to them
      val.textContent = v;
    };
    show();
    slider.addEventListener('input', () => { const ly = layer(); if (!ly) return; ly.fontSize = parseInt(slider.value, 10) || 1; delete ly._smFit; val.textContent = slider.value; FM.requestRender(); updateBarLabels(); });
    grab.addEventListener('pointerdown', e => { show(); if (e.pointerType === 'mouse') { try { slider.focus({ preventScroll: true }); } catch (_) {} } });   // on a computer the arrow keys go on from a press
    sizeHand(grab, { dir: 1, px: () => Math.max(1, slider.clientWidth - 14) / Math.max(1, slider.max - slider.min), gain: v => Math.min(1, FM._m6r.gain(v)), wrote: show });   // 14: the thumb's width
    grab.appendChild(slider);
    row.append(grab, val); host.appendChild(row);
  }

  function buildColorPop(host) {
    const l = layer(); if (!l) return;
    const wrap = elc('div', 'te-color-wrap');
    if (FM._colorField && FM._fillGet && FM._fillSet) {
      // Fetch the layer FRESH on each read/write — an undo/redo while the colour popover is open
      // swaps FM.scene.layers, so a captured `l` would write to a stale (detached) layer object.
      wrap.appendChild(FM._colorField(() => { const c = layer(); return c ? FM._fillGet(c) : '#ffffff'; }, v => { const c = layer(); if (c) FM._fillSet(c, v); }, { keep: () => { const c = layer(); return c ? FM._fillKeep(c) : null; }, show: updateBarLabels }));
      wrap.addEventListener('input', updateBarLabels);
      wrap.addEventListener('click', () => setTimeout(updateBarLabels, 0));
    }
    host.appendChild(wrap);
  }

  // "Aa" sheet — the text options [the reference app] keeps out of the top bar (Style / Spacing / Line height / Curve /
  // Animate / Captions). Reuses the inspector's builder so there's one source of truth.
  function buildExtrasPop(host) {
    const l = layer(); if (!l) return;
    if (!FM._textExtras) { host.appendChild(elc('div', 'te-extras-empty', 'No extra options')); return; }
    const inner = elc('div', 'te-extras-inner');
    FM._textExtras(l, inner, rebuildPop);   // rebuildPop re-renders this sheet when a sub-control toggles
    host.appendChild(inner);
  }

  /* ---- DESKTOP: place the card, then give the canvas room for it -----------
   * The card is anchored to #stage, not to the window: that is what keeps it off the timeline and off
   * the inspector in BOTH desktop layouts without this file knowing either layout exists. (The old
   * code's answer — collapse the app grid so the stage is the whole window — is exactly what broke
   * Studio, where column 1 is the rail and not the stage.)
   *
   * Same invariant the phone path relies on and documents: #stage's height comes from its GRID TRACK,
   * so writing padding to it never moves the border box `s` this function measured, and the padding
   * cannot feed back on itself pass after pass. */
  /* Is the side column big enough to hold the whole editor? (#147, the second half.)
   * Same host and the same spirit as the Aa popover's move in v6.96 — Ezra asked for the text editing
   * UI to live where Add and the inspector live, "so it doesnt take up real estate on the screen". */
  function dockRect() {
    const col = document.getElementById('inspector-panel');
    const cr = col && col.getBoundingClientRect();
    // Wide enough for the wrapped toolbar, tall enough to leave the Aa sheet somewhere to open below.
    if (cr && cr.width >= 240 && cr.height >= 300) return cr;
    return null;
  }

  /* ═══ #984 — THE CAPTIONS EDITOR GOES WHERE THE ADD MENU IS ═══════════════════════════════════════════════════════
   * Ezra, 29 Sep: "when u open the captions menu it takes up space really badly and opens up the timline fully when it
   * could just go where the add menu is and leave the timeline squished like it usually is".
   * MEASURED on v17.12 (PC, Studio): Add → Captions opens this editor, and editing text hides #inspector-panel and
   * collapses its column (queue 519), so the timeline widened into the Add menu's place — 973 → 1280 px at 1280x800,
   * 600 → 900 at 900x800 — while the card floated 560x185 over the bottom of the stage, and its Aa sheet (the caption
   * list) dropped down over the timeline. Its height never changed; what "opens up fully" is the width.
   * So on a caption track the editor takes the Add menu's own box — the column is kept, only its contents are hidden
   * (queue 519's point: no option card is live behind the editor) — and fills it exactly: the toolbar on top, the
   * caption strip and the field, then the caption list, scrolling inside the box when it is taller. The timeline
   * never moves. A plain text layer is untouched — the request is the captions menu.
   * Not when the box is unusable: too small, or partly under a software keyboard (a phone held sideways is over the
   * 701px gate). The editor then floats as before rather than typing into a field nobody can see. */
  const CAPDOCK_MIN_W = 240, CAPDOCK_MIN_H = 120;
  function capDockRect(m) {
    const col = document.getElementById('inspector-panel');
    if (!active || !active.cap || !col) { document.body.classList.remove('te-cap-dock'); return null; }
    document.body.classList.add('te-cap-dock');   // the column shows (its contents do not) — measure the box it really has
    const cr = tx2 ? tx2CardRest(col, col.getBoundingClientRect()) : col.getBoundingClientRect();   // #1255 TX2: a card sliding in, where it comes to rest
    if (cr.width >= CAPDOCK_MIN_W && cr.height >= CAPDOCK_MIN_H && cr.bottom <= m.bottom + 1 && cr.top >= m.top - 1) return cr;
    document.body.classList.remove('te-cap-dock');
    return null;
  }
  function leaveCapDock() {
    document.body.classList.remove('te-cap-dock');
    if (panel && panel.classList.contains('te-capdock')) {
      panel.classList.remove('te-capdock');
      panel.style.height = '';
    }
  }
  /* A PLAIN TEXT SESSION WHOSE LAYER BECAME A CAPTION TRACK UNDER IT (#984, review). Add → Text, type, Aa, Detect speech:
     detection turns the layer into a caption track, and the editor stayed a plain-text session — measured at 1280x800,
     the timeline stayed opened up to the full width, the card still floated over the stage, the Aa sheet still offered
     "+ Use as caption track" with no caption rows, and the next words went into layer.text, which a caption track never
     shows. So the editor is rebuilt as the captions editor, the way resync() does after an undo — on PC that is the Add
     menu's box and the timeline goes back to its squished width.
     It picks up the caption his words were carried onto (captions.detect gives the layer's text to the first cue it
     finds), so the field still shows what he was typing and the next letter lands on it — rather than a blank caption
     made in the gap the playhead happens to be in. Only this direction: a caption track whose last caption is deleted
     keeps the captions menu open, so a new one can be added from it.
     The Aa sheet he pressed Detect in opens again, fresh, where the list is not already on screen (the phone; the PC
     card when the box is too small): it vanishing under his finger would read as the button closing everything. */
  function becameTrack(l) {
    const typed = input ? input.value : '', cues = cueList(l);
    let c = typed.trim() ? cues.find(x => (x.text || '') === typed) : null;
    if (!c && FM.captions.indexAt(l, FM.time) < 0) c = cues[0];
    if (c && FM.scrubTime) FM.scrubTime((l.start || 0) + c.start + Math.min(0.05, (c.end - c.start) / 2));
    const aa = popKind === 'extras';
    const dr = tx2 && !!drawer;   // #1255 TX2: Detect speech pressed in the phone's drawer
    FM.textEdit.start(l.id);
    if (aa && active && active.cap && panel && bar && !panel.classList.contains('te-capdock')) {
      const b = bar.querySelector('.te-extras');
      if (b) openPop('extras', buildExtrasPop, b);
    }
    if (dr && tx2 && active && active.cap && !isDesktop()) tx2DrawerOpen('captions');   // …opens again on Captions, where the list now is
  }

  function layoutDesktop(m) {
    const stage = document.getElementById('stage');
    if (!panel || !stage) return;
    // The phone pins these two with inline top/bottom. Clear them: a window dragged across 700px
    // mid-edit would otherwise leave a stale offset fighting the card's flex column.
    if (bar) bar.style.top = '';
    if (dock) { dock.style.bottom = ''; dock.style.top = ''; }
    if (drawer) tx2DropDrawer();   // #1255 TX2: the phone's drawer is unstyled past 700 px (a phone turned to landscape): it goes
    if (tx2 && tx2LayoutCol()) return;   // #1255 TX2 on a computer: the full-height text column in the S70 card's place
    const cd = capDockRect(m);
    if (cd) {
      const fresh = !panel.classList.contains('te-capdock');
      panel.classList.remove('te-docked');
      panel.classList.add('te-capdock');
      panel.style.left = Math.round(cd.left) + 'px';
      panel.style.top = Math.round(cd.top) + 'px';
      panel.style.width = Math.round(cd.width) + 'px';
      panel.style.height = Math.round(cd.height) + 'px';
      panel.style.bottom = 'auto';
      stage.style.paddingTop = '';
      stage.style.paddingBottom = '';   // the canvas keeps every pixel it had
      if (fresh || (capsList && !capsList.firstChild)) mountCaps();
      return;
    }
    leaveCapDock();
    /* DOCKED IN THE SIDE COLUMN — the answer to "makes it smaller" (#147).
     * v6.96 moved the Aa panel here and fixed the half he was looking at; the CARD was still costing
     * the canvas a band at the bottom of the stage. Measured at 1280x860: 169px of #stage padding out
     * of a 552px-tall stage, which is where the complaint came from.
     * The entry deferred this on "the column is 286px and the card's minimum is 320px", and that was
     * right as far as it went — measured, the toolbar overflows a 270px column by 45px. But the fix is
     * not a smaller card, it is that a COLUMN has the opposite budget to a bottom bar: width is scarce
     * and height is not (286x552 here). So the toolbar wraps, and the card stops charging the canvas
     * anything at all. Falls back to the floating card whenever the column is too small, so a narrow
     * window is never worse than it was. */
    const dr = dockRect();
    panel.classList.toggle('te-docked', !!dr);
    if (dr) {
      panel.style.bottom = 'auto';
      panel.style.left = Math.round(dr.left + 8) + 'px';
      panel.style.width = Math.round(dr.width - 16) + 'px';
      panel.style.top = Math.round(dr.top + 8) + 'px';
      stage.style.paddingTop = '';
      stage.style.paddingBottom = '';   // the canvas keeps every pixel it had before you started typing
      return;
    }
    panel.style.top = '';
    const s = stage.getBoundingClientRect();
    const w = Math.round(Math.min(CARD_MAX, Math.max(CARD_MIN, s.width - 2 * CARD_GAP)));
    panel.style.width = w + 'px';
    panel.style.left = Math.round(s.left + (s.width - w) / 2) + 'px';
    // MEASURE the card's height rather than adding up its parts: it changes with the field's line
    // count and with the cue strip a caption track adds.
    const h = Math.round(panel.getBoundingClientRect().height);
    // Normally the card sits CARD_GAP above the bottom of the STAGE, which is what keeps it off the
    // timeline and off the inspector in both desktop layouts. But a stage too short to host it — a
    // phone held sideways is 844x390, i.e. over the 701px gate with a 108px stage, and a very short
    // desktop window is the same shape — would get a 145px card laid over a 108px canvas. There, drop
    // to the bottom of the visible WINDOW instead and cover the timeline, which is not the thing you
    // are looking at while you type.
    // Never below the top of a software keyboard either (m.bottom), which sideways phones do have.
    const roomy = s.height >= h + 2 * CARD_GAP + MIN_PREVIEW;
    const floor = roomy ? Math.min(s.bottom, m.bottom) : m.bottom;
    const bottom = Math.max(CARD_GAP, Math.round(m.layoutH - floor + CARD_GAP));
    panel.style.bottom = bottom + 'px';
    // Give the canvas its own room instead of letting the card sit on the text being typed. The card's
    // top edge is layoutH - bottom - h; no second measurement, so no chance of chasing our own write.
    const cardTop = m.layoutH - bottom - h;
    const want = Math.max(0, Math.round(s.bottom - cardTop + CARD_GAP));
    stage.style.paddingTop = '';
    // CLAMPED, same reasoning as the phone path: a picture partly behind the card beats no picture.
    stage.style.paddingBottom = Math.min(want, Math.max(0, s.height - MIN_PREVIEW)) + 'px';
  }

  // ---- keyboard docking (the one thing crop-tool didn't need) --------------
  function onViewport() {
    // ONE source of truth for "where is the part of the page the user can actually see" —
    // js/screen.js, FM.screen. (NOT FM.viewport: that name is the canvas pan/zoom in canvas-edit.js.)
    // Every number here is in LAYOUT coordinates (what
    // getBoundingClientRect reports and what position:fixed resolves against); m.top / m.bottom say
    // where the VISIBLE window currently sits inside that space. On iOS with the keyboard up those
    // are 380 and 844 on a 390x844 phone, not 0 and 844 — see the file header.
    const m = FM.screen.metrics();
    if (isDesktop()) {
      layoutDesktop(m);
      positionPop();
      // Same reason as the phone path below: a padding change fires no resize, so nothing else would
      // tell the selection box the canvas just changed shape.
      if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
      return;
    }
    leaveCapDock();   // #984 is PC-only: a window dragged under 701px mid-edit takes the phone's own editor
    if (tx2) {   // #1255 TX2 on a phone: ONE dock on the keys (or on the drawer that took their place)
      tx2LayoutPhone(m);
      positionPop();
      if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
      return;
    }
    // iOS scrolls the whole page up when the keyboard opens, dragging position:fixed elements with it.
    // Re-pin the top toolbar to the top of the VISIBLE (visual) viewport, and the dock just above the
    // keyboard, so neither gets shoved off-screen.
    if (bar) bar.style.top = m.fixedTop + 'px';
    const barH = bar ? Math.round(bar.getBoundingClientRect().height) : 0;
    /* #439 — THE FIELD IS DOCKED UNDER THE TOOLBAR, NOT ABOVE THE KEYBOARD.
     * It used to sit at m.fixedBottom, i.e. flush on top of the keyboard. That position is measured
     * correctly — 73 measurements across 12 keyboard geometries all agreed — and it is still the wrong
     * place to put it, because the band directly above the keys is not ours. iOS stacks its own chrome
     * there (the ˄ ˅ ✓ accessory strip, and the predictive/candidate row), and that chrome is drawn
     * over the page, is not reported by visualViewport, and cannot be measured from script at all.
     * So every fix that kept the field down there was fighting for a strip it could never win.
     * Ezra, with a screenshot, 21 Aug: "simply moving it up on the screen instead of trying to interact
     * with the keyboard would fix - do what you thinks best but whatever ur doing rn isn't working."
     * Anchored under the toolbar the field is in a band nothing else can claim, so the entire class of
     * bug disappears rather than being re-measured. DO NOT move this back to fixedBottom. */
    if (dock) { dock.style.top = (m.fixedTop + barH) + 'px'; dock.style.bottom = 'auto'; }
    // While editing, the whole layout is fixed-position and there is nothing to scroll to — but iOS
    // scrolls the DOCUMENT anyway to bring the focused field into view, which is what "pushes the
    // screen down" is. body{overflow:hidden} does not stop that on iOS; putting the scroll back does.
    FM.screen.unscroll();
    // Lift the canvas above the keyboard + docked field so the text you're typing stays visible.
    // MEASURE the toolbar and the dock instead of assuming their heights — both grow with the
    // safe-area inset, and the dock also grows with the field's own line count; a fixed guess either
    // crops the canvas or leaves a dead band.
    const stage = document.getElementById('stage');
    const dockH = dock ? Math.round(dock.getBoundingClientRect().height) : 0;
    if (stage) {
      // BOTH paddings, from the same measurement. Re-computing only the BOTTOM one was the v5.89
      // device bug: #stage is not fixed — it is a normal-flow box in the LAYOUT viewport — so when
      // iOS slides the visible window down by offsetTop, the stage's top edge stays where it was and
      // the CSS constant (56px) no longer clears the toolbar. The canvas is centred between a top
      // that did not move and a bottom that tracks the keyboard, so the picture — with the text you
      // are typing in the middle of it — is carried up by exactly offsetTop / 2. On the measured
      // iPhone case that is 190px, and 180pt text ended up entirely behind the toolbar.
      const r = stage.getBoundingClientRect();
      // CLAMPED. On a tall phone the keyboard and the dock leave plenty of room, but on a short one
      // (landscape, a small device, a split view) the toolbar + keyboard + dock can exceed the stage
      // outright and the preview collapses to 0x0 — no picture at all while you type, which is worse
      // than a preview partly hidden behind the keyboard. Neither padding can feed back on itself:
      // #stage's height is imposed by its GRID TRACK, so it does not grow with its own padding, and
      // both numbers are measured from the BORDER box (r), which the padding never moves. Measure
      // the canvas instead of the stage here and every pass chases the last one — a real 8.6px/pass
      // drift, which is what tests/_kbdevice.py --mutate padtop-feedback exists to catch.
      // The canvas now clears the toolbar AND the field above it, and only the keyboard below it.
      // Both numbers moved together: the dock left the bottom, so its height left padBottom and
      // joined padTop. Splitting that change would either overlap the field or leave a dead band.
      /* + THE OPEN Aa SHEET (queue 602). It is fixed-position under the dock and, uncapped, it sat on
         the picture. It belongs in this sum for exactly the reason the dock does: it is chrome stacked
         between the top of the screen and the canvas, and the canvas has to start below it. The
         MIN_PREVIEW clamp on the next line is what stops a tall sheet from collapsing the preview —
         the sheet gets capped in positionPop, and whatever is left over the clamp it simply overlaps,
         which is the same trade the keyboard already makes on a short screen. */
      const topPad = Math.min(FM.screen.padTop(r, barH + dockH + popLift() + 12, m), Math.max(0, r.height - MIN_PREVIEW));
      const room = Math.max(0, r.height - topPad - MIN_PREVIEW);
      stage.style.paddingTop = topPad + 'px';
      stage.style.paddingBottom = Math.min(FM.screen.padBottom(r, 12, m), room) + 'px';
    }
    positionPop();
    // The selection box is positioned from the canvas's live bounding rect, and nothing tells it the
    // stage just changed shape — no window resize fires for a padding change. Without this the box
    // stays where the canvas USED to be the moment the keyboard opens, which is most of what "glitchy"
    // means here. Synchronous, not on the next frame: update() reads getBoundingClientRect(), which
    // flushes the padding written a line ago, so it already measures the new layout — and a rAF here
    // would silently never run wherever rAF is throttled.
    if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
  }

  // ---- lifecycle -----------------------------------------------------------
  function onInput() {
    const l = layer(); if (!l) return;
    writeField(l);
    syncCapRow();   // #984: the caption's row in the PC captions box reads what is being typed
    FM.requestRender();
  }

  /* A NEW TITLE FITS THE FRAME (SU1 #8, the PM's call 12 Oct: "a new title fits the frame width with a margin. Simple first").
     Text starts at Full's default size, min(W, H) / 6.75 — 160 on his 1080×1920 — so "My Summer Trip" ran off both edges of a 9:16
     frame, in the preview and the export. On the FIRST ✓ of a title Simple's Text tool just made (`_smFit`, set in spine-edit's
     planAddText), a line wider than the frame less a 6% margin each side is scaled down until it fits; a title that already fits
     keeps the default size. Once only: after that the size is his. #1228: Full's new titles too (the same call: Simple first, then Full). */
  function fitNewTitle(l) {
    const P = FM.scene && FM.scene.project;
    if (!P || !(P.width > 0) || !FM.layerSize || l.type !== 'text' || Array.isArray(l.captions)) return;
    const sc = (l.transform && typeof l.transform.scale === 'number' && l.transform.scale > 0) ? l.transform.scale : 1;
    const avail = P.width * 0.88;
    for (let i = 0; i < 4; i++) {
      const w = FM.layerSize(l).w * sc;
      if (!(w > avail)) return;
      l.fontSize = Math.max(12, Math.floor((l.fontSize || 96) * avail / w));
    }
  }

  function commit() {
    const l = layer();
    if (l && input) writeField(l);
    dropEmptyCreated();
    if (l && l._smFit) { delete l._smFit; if (FM.editor && FM.editor.isSimple && FM.editor.isSimple()) fitNewTitle(l); }
    /* #1228: …and one FM.addTextLayer made, unless its size or its scale is no longer the one it came with: the panel and the stage can both set them while the words
       are typed, and what he sets is his */
    if (l && l._newSize) { const his = l.fontSize !== l._newSize || l.transform.scale !== 1; delete l._newSize; if (!his) fitNewTitle(l); }
    if (l && FM.captions && Array.isArray(l.captions)) FM.captions.normalize(l);
    if (FM.timeline && FM.timeline.rebuild && l && Array.isArray(l.captions)) FM.timeline.rebuild();
    /* …and IN SIMPLE, every ✓ (SU1 #9, 3/3): Simple's timeline names a title by its words, and nothing redrew it after typing, so a
       new title stayed “Text” until he deselected and reselected it. Full names a text clip by its layer name, which typing does
       not change, so Full is left exactly as it was (DESIGN §0.4). An emptied text dropped above vanishes from the row the same way. */
    else if (FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
    teardown();
    FM.requestRender();
    if (FM.inspector) FM.inspector.refresh();
    if (FM.history) FM.history.commit();
  }

  function onDocDown(e) {
    if (!active) return;
    if (FM.eyedropper && FM.eyedropper.isActive && FM.eyedropper.isActive()) return;   // the eyedropper owns canvas taps
    const t = e.target;
    if ((panel && panel.contains(t)) || (pop && pop.contains(t))) return;   // tap inside the editor UI
    if (isDesktop()) {
      /* DESKTOP: the card is a modeless panel, not a takeover, so a click on the canvas means "look at
       * my text" / "nudge it", not "I'm finished" — and the event is NOT swallowed, because selecting,
       * dragging and scrubbing all have to keep working while it is open.
       *
       * Committing on it was also a measured data-loss path with no phone equivalent: the editor
       * closed, focus fell to BODY, the physical keyboard was still live, and app.js's bare-key
       * shortcuts took over — one Backspace ran FM.deleteSelected() on the layer just typed into
       * (2 layers -> 1), 's' split it, Space started playback. A phone cannot reach it: there is no
       * physical Backspace outside the field, which is why three rounds of fixes never saw it.
       * Staying open is only HALF the fix, and the other half is not in this file: app.js's keydown
       * guard now skips the bare-key chain while FM.textEdit.isActive(). Do not assume
       * FM.overlayOwnsScreen() covers this — it asks whether a fixed element COVERS the screen, and
       * this card is 560x145. Measured: with that guard removed, blurring the field and pressing
       * Backspace still went 2 layers -> 1 with the editor open.
       *
       * The card FOLLOWS THE SELECTION instead: pick a different layer and the session is over.
       * Checked after the click has been handled, because the selection changes during it. */
      if (pop) closePop();
      setTimeout(() => { if (active && FM.scene.selectedId !== active.layerId) commit(); }, 0);
      return;
    }
    /* ⚠️ THE CANVAS IS NOT "OFF THE EDITOR" (queue 857). His words: *"as soon as you tap on the actual
     * canvas to try and move the text and stuff. It just closes it. You should be able to tap on the
     * canvas and move the text around while editing text."*
     * This handler swallowed EVERY tap outside the editor UI — preventDefault, stopPropagation, commit —
     * so on a phone the canvas never even saw the touch. Two things were wrong with that: the edit ended
     * when he was only trying to place the text, and the drag he was making went nowhere.
     * The canvas now gets the tap and the session stays open, which is what the DESKTOP branch above has
     * always done for the same reason ("a click on the canvas means 'look at my text' / 'nudge it', not
     * 'I'm finished'"). Everything else — the timeline, the panels, the sheets — still commits and
     * returns to the grid, because tapping those really does mean he is finished here.
     * `#canvas-wrap` and not `#stage` on purpose: the view rail lives in the stage too, and a rail button
     * is a view control rather than a place to put text. */
    const wrap = document.getElementById('canvas-wrap');
    if (wrap && t && wrap.contains(t)) {
      if (pop) closePop();               // a sub-popover still closes first
      return;                            // …and the tap reaches the canvas: drag the text, keep editing
    }
    e.preventDefault(); e.stopPropagation();
    if (pop) { closePop(); return; }   // an open sub-popover closes first…
    commit();                          // …otherwise tapping off the editor commits + returns to the grid
  }

  function teardown() {
    active = null;
    closePop();
    leaveCapDock();   // #984: the Add menu's box gets its own contents back
    if (panel && panel.parentElement) panel.parentElement.removeChild(panel);
    panel = null; bar = null; dock = null;
    input = null; cueNav = null; capsBox = null; capsList = null;
    tx2 = false; drawer = null; tx2Body = null; tx2Col = false;   // #1255 TX2: the drawer and the column went with the panel
    document.body.classList.remove('te-txcol-open');
    if (stageRO) { stageRO.disconnect(); stageRO = null; }
    // Drop the keyboard-lift — BOTH paddings. Leaving the inline padding-top behind would strand the
    // canvas hundreds of px down the stage for the rest of the session, long after the editor closed.
    const stage = document.getElementById('stage');
    if (stage) { stage.style.paddingTop = ''; stage.style.paddingBottom = ''; }
    document.body.classList.remove('text-editing');
    if (unwatch) { unwatch(); unwatch = null; }
    document.removeEventListener('pointerdown', onDocDown, true);
  }

  /* ═══ #1255 TX2: THE NEW LOOK'S COMPOSER (1255-PICKS.md 3.9, rows 219, 220 with 193, and 223; boards text/TX2-dark-phone,
     TX-REC-{light-phone,dark-desk,light-desk}, TF2-dark-phone, TF-REC-*, CQ2-dark-phone, CQ-REC-*) ═══════════════════════════════
     Built by the editor's MODE, at every entry (the logger, 5 Dec): the new look on, in the Full editor, which is the shape page's own
     question (inspector.js shapeIA2rOn, called through FM._fullLook, never copied). Every way into a text in the Full editor opens it
     (Add, Text and Captions; the inspector's Customise Text and its page; a caption's words in a list; a cue on the timeline); no way
     in the Simple editor does (Edit words, Edit lines, its Add text and Add a line, and Full's own panel under its Style), so Simple's
     text keeps today's composer until a Simple window brings its own picks. With the look off nothing here runs: today's composer.
       - A PHONE: ONE dock on the keys (the boards' .te-sheet: 106 px, the chrome with the strong hairline and 14 px top corners): the
         tools row (Colour, Alignment, Font, Size, Aa, Done), then the field row. On a caption track the field row is CQ2's: the
         previous cue, the field with Cue n / N inside it, the next cue, a new cue. ONE FLAG, FM.textEdit.tx2DockOnKeys (true), puts
         it there; false puts it back where #439 put the field, under the top edge, off the band over the keys that iOS draws its own
         strips on (the up / down / done bar, the predictive row), with the drawer still in the keys' place.
         Aa swaps the keys for the styles: the keyboard goes down and the drawer takes its place at the keyboard's own height (the last
         one measured; 291 on a 390 phone before the keys were ever up), so nothing above it moves. TF2's four tabs, exactly as
         drawn: Font (the faces, Size and the alignment, the colours), Style, Animate, Captions. Font, Size and the colour button open
         it on Font, where all four live; a tap in the field brings the keys back.
       - A COMPUTER, while the S70 full-height card is up (a text chosen in the Full editor under the look): the full-height text
         column in that card's place (TX-REC desk): TEXT and the layer's name with Done, the field, then every option open at once,
         scrolling (TF-REC desk: no separate Aa sheet on a computer). A caption track keeps #984's captions box, which is that card's
         box under the look (CQ-REC desk: the tools and the field head the captions column), drawn in the dock's two rows.
     Style, Animate and Captions are today's rows (inspector.js buildTextExtras, CALLED, never copied), each sorted under its tab.
     Every drawing is a fixed string; a font's and a layer's name go in by textContent. */
  function tx2Mode() { return !!(FM._fullLook && FM._fullLook()); }   // the look on, in the Full editor (inspector.js shapeIA2rOn)
  const TX2_SW = ['#ffffff', '#000000', '#f2c14e', '#ff6b4a', '#e2509a', '#5aa9ff', '#48c78e'];   // TF2's colours, as drawn; black is Colouring & Media's own (#1389 (14))
  const TX2_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const TX2_ICO = {
    chev: TX2_SVG + ' class="te-chev" stroke-width="2"><path d="m7 10 5 5 5-5"/></svg>',
    check: TX2_SVG + ' stroke-width="2.2"><path d="m5.5 12.5 4.2 4.2 8.8-9.4"/></svg>',
    prev: TX2_SVG + ' stroke-width="1.9"><path d="m14 6.5-5.5 5.5 5.5 5.5"/></svg>',
    next: TX2_SVG + ' stroke-width="1.9"><path d="m10 6.5 5.5 5.5-5.5 5.5"/></svg>',
    add: TX2_SVG + ' stroke-width="1.9"><path d="M12 5.5v13M5.5 12h13"/></svg>'
  };
  /* the tools row as drawn: the pills' caret and Done's tick are drawings, and every button is named for a screen reader */
  function tx2Dress(colorBtn, alignBtn, fontBtn, sizeBtn, extrasBtn, doneBtn) {
    fontBtn.innerHTML = '<span class="te-font-lbl"></span>' + TX2_ICO.chev;
    sizeBtn.innerHTML = '<span class="te-size-lbl"></span><span class="te-size-unit">pt</span>' + TX2_ICO.chev;
    doneBtn.innerHTML = '<span class="te-done-in">' + TX2_ICO.check + '</span>';
    colorBtn.setAttribute('aria-label', 'Colour');
    alignBtn.setAttribute('aria-label', 'Alignment');
    extrasBtn.setAttribute('aria-label', 'Text options (style, spacing, animation)');
    doneBtn.setAttribute('aria-label', 'Done');
  }
  /* the computer's column head (TX-REC desk .tph): TEXT, the layer's name, and Done with its tick and its word */
  function tx2Head(l) {
    const h = elc('div', 'te-tx2-head');
    const n = elc('span', 'te-tx2-n');
    n.textContent = (l && l.name) || 'Text';   // his layer's name: text, never markup
    const d = elc('button', 'te-tx2-done', '<span>' + TX2_ICO.check + 'Done</span>');
    d.type = 'button'; d.setAttribute('aria-label', 'Done');
    d.addEventListener('click', commit);
    h.append(elc('span', 'te-tx2-k', 'Text'), n, d);
    return h;
  }
  /* the field row: the field holds the words, and on a caption track Cue n / N (CQ2), with the previous cue, the next and a new one
     either side of it. The same buttons and the same label as today's strip, moved: their own handlers come with them. */
  function tx2Dock() {
    if (!dock || !input) return;
    const fld = elc('div', 'te-fld');
    const lbl = cueNav ? cueNav.querySelector('.te-cue-lbl') : null;
    const b = cueNav ? cueNav.querySelectorAll('.te-cue-btn') : [];
    fld.appendChild(input);
    if (lbl) fld.appendChild(lbl);
    dock.textContent = '';
    if (b.length === 3) {
      [[b[0], TX2_ICO.prev, 'Previous cue'], [b[1], TX2_ICO.next, 'Next cue'], [b[2], TX2_ICO.add, 'New cue after this one']].forEach(x => { x[0].innerHTML = x[1]; x[0].setAttribute('aria-label', x[2]); });
      dock.append(b[0], fld, b[1], b[2]);
      cueNav = dock;   // updateCueNav finds the label inside the field
    } else dock.appendChild(fld);
    /* the keys stay up through a tap on a cue button (the strip's own guard, now the row's), and a tap on the field's edge types in it */
    const keep = e => {
      if (e.target === input) return;
      e.preventDefault();
      if (fld.contains(e.target)) { try { input.focus(); } catch (_) {} }
    };
    dock.addEventListener('pointerdown', keep);
    dock.addEventListener('mousedown', keep);
    input.addEventListener('focus', () => { if (drawer) { tx2DropDrawer(); onViewport(); } });   // the keys come back: the drawer goes
  }
  function tx2DropDrawer() {
    if (!drawer) return;
    if (drawer.parentElement) drawer.parentElement.removeChild(drawer);
    drawer = null;
    if (!tx2Col) tx2Body = null;
    if (panel) panel.classList.remove('te-tx2-open');
    const aa = bar && bar.querySelector('.te-extras');
    if (aa) { aa.classList.remove('on'); aa.setAttribute('aria-expanded', 'false'); }
  }
  function tx2DrawerOpen(tab) {
    if (!tx2 || !panel || isDesktop()) return;
    if (tab) tx2Tab = tab;
    if (!drawer) {
      drawer = elc('div', 'te-tx2-drawer');
      drawer.setAttribute('role', 'group'); drawer.setAttribute('aria-label', 'Text options');
      /* the Aa sheet's own focus guard: a tap on a button keeps everything where it is, but a range, a select or a field takes the finger */
      drawer.addEventListener('pointerdown', e => {
        const t = e.target;
        if (t && t.closest && t.closest('input, select, textarea')) return;
        e.preventDefault();
      });
      panel.appendChild(drawer);
      tx2Body = drawer;
      tx2Build(drawer);
    }
    drawer.dataset.tab = tx2Tab;
    panel.classList.add('te-tx2-open');
    if (input && document.activeElement === input) input.blur();   // the keys go down; the drawer takes their place
    tx2Sync();
    onViewport();
  }
  function tx2DrawerClose() {
    tx2DropDrawer();
    if (input) { try { input.focus(); } catch (_) {} }   // in the tap's own call: iOS brings the keys back only then
    onViewport();
  }
  /* a phone's Aa, Font, Size and colour buttons: true when the drawer took the tap. Aa opens it on the tab it was left on and
     closes it; the other three open it on Font (font, size, alignment and colour are all there) and close it from Font. */
  function tx2Tap(kind) {
    if (!tx2 || !panel || isDesktop()) return false;
    if (pop) closePop();
    if (kind === 'extras') { if (drawer) tx2DrawerClose(); else tx2DrawerOpen(null); return true; }
    if (drawer && tx2Tab === 'font') { tx2DrawerClose(); return true; }
    tx2DrawerOpen('font');
    return true;
  }
  function tx2Show(tab) {
    tx2Tab = tab;
    if (!drawer) return;
    drawer.dataset.tab = tab;
    drawer.scrollTop = 0;
    tx2Sync();
  }
  function tx2Tabs() {
    const row = elc('div', 'te-tx2-tabs');
    row.setAttribute('role', 'tablist'); row.setAttribute('aria-label', 'Text options');
    [['font', 'Font'], ['style', 'Style'], ['animate', 'Animate'], ['captions', 'Captions']].forEach(t => {
      const b = elc('button', 'te-tx2-tab', t[1]);
      b.type = 'button'; b.dataset.tab = t[0]; b.setAttribute('role', 'tab');
      b.addEventListener('click', () => tx2Show(t[0]));
      row.appendChild(b);
    });
    return row;
  }
  function tx2Sec(tab, name) {
    const s = elc('div', 'te-tx2-sec');
    s.dataset.tx2Tab = tab;
    s.appendChild(elc('span', 'te-tx2-lbl', name));   // the column's small capitals; on a phone the tab says it
    return s;
  }
  /* the sections, each tagged with its tab: Font (built here, as TF2 draws it), then Style, Animate and Captions, today's rows from
     buildTextExtras sorted by where they start: the Animate row (its preset list), then the first captions part and all after it */
  function tx2Build(host) {
    const l = layer(); if (!l || !host) return;
    const top = host.scrollTop;
    host.textContent = '';
    if (host === drawer) host.appendChild(tx2Tabs());
    const font = tx2Sec('font', 'Font');
    tx2Faces(font);
    tx2SizeRow(font);
    tx2Colours(font);
    host.appendChild(font);
    if (FM._textExtras) {
      const tmp = document.createElement('div');
      FM._textExtras(l, tmp, tx2Rebuild);   // a control that changes the rows (Animate's preset) builds these sections again
      const sec = { style: tx2Sec('style', 'Style'), animate: tx2Sec('animate', 'Animate'), captions: tx2Sec('captions', 'Captions') };
      let tab = 'style';
      Array.from(tmp.children).forEach(ch => {
        if (tab === 'style' && ch.querySelector && ch.querySelector('select option[value="fade-up"]')) tab = 'animate';
        if (/(^|\s)cap-/.test(String(ch.className || ''))) tab = 'captions';
        sec[tab].appendChild(ch);
      });
      tx2By(sec.animate);
      tx2Cards(sec.style); tx2Cards(sec.animate);
      host.append(sec.style, sec.animate, sec.captions);
    }
    if (host === drawer) host.dataset.tab = tx2Tab;
    host.scrollTop = top;
    tx2Sync();
  }
  function tx2Rebuild() { if (tx2Body && tx2Body.isConnected) tx2Build(tx2Body); }
  /* Style's Spacing, Line height and Curve, and Animate's Duration in, Stagger and Fade out, as TF-REC desk's .dv3: three value cards in
     one row, each its name, its number and the ruler made narrow. The rows are today's own (rangeRow: the same tickStrip, the same box
     you type in), only gathered under one wrapper; text-compose.css lays them out as cards on a phone and from 1100 px, and on the card
     too narrow for three (701 to 1099 px) the wrapper is not drawn at all, so the rows stack as they always have. Only a set of exactly
     three is gathered: any other count stays stacked */
  function tx2Cards(sec) {
    const rows = Array.from(sec.children).filter(ch => ch.classList && ch.classList.contains('prop-wrap') && ch.querySelector(':scope > .prop-row--scrub > .fx-scrub'));
    if (rows.length !== 3) return;
    const g = elc('div', 'te-tx2-dv3');
    sec.insertBefore(g, rows[0]);
    rows.forEach(r => { r.classList.add('te-tx2-card'); g.appendChild(r); });
  }
  /* By as TF2 draws it (TF-REC desk): Character, Word and Line as three segments, the chosen one a paper chip in Dark and an ink chip
     in Light (the logger, 5 Dec). The app has exactly those three units, so no list is needed. The segments drive today's own By list
     (its value, then its own change), which stays in the row unseen, so what By does is still decided in one place */
  function tx2By(sec) {
    const opt = sec.querySelector('select option[value="word"]'), sel = opt && opt.parentNode;
    if (!sel || sel.tagName !== 'SELECT' || !sel.parentNode) return;
    const seg = elc('div', 'te-tx2-by');
    seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'By');
    Array.from(sel.options).forEach(o => {
      const b = elc('button', 'te-tx2-byb');
      b.type = 'button'; b.dataset.v = o.value; b.textContent = o.textContent; b.setAttribute('role', 'radio');
      b.addEventListener('click', () => {
        if (sel.value !== o.value) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        tx2Sync();
      });
      seg.appendChild(b);
    });
    sel.classList.add('te-tx2-gone'); sel.setAttribute('aria-hidden', 'true'); sel.tabIndex = -1;
    sel.parentNode.classList.add('te-tx2-byrow');
    sel.parentNode.appendChild(seg);
  }
  /* the computer's captions box (CQ-REC desk .cbg): Caption background, a 44 px row with its switch under the list; the layer's own
     captionBg (the plate the compositor draws behind a caption), the same setting as the Caption background row of buildTextExtras */
  function tx2CapBg(box) {
    const b = elc('button', 'te-tx2-cbg', '<span class="te-tx2-cbg-t">Caption background</span><span class="te-tx2-tg" aria-hidden="true"></span>');
    b.type = 'button'; b.setAttribute('role', 'switch');
    b.addEventListener('click', () => {
      const ly = layer(); if (!ly) return;
      ly.captionBg = !ly.captionBg;
      FM.requestRender();
      if (FM.history) FM.history.commit();
      tx2Sync();
    });
    box.appendChild(b);
  }
  function tx2Faces(sec) {
    const strip = elc('div', 'te-tx2-fonts');
    strip.setAttribute('role', 'radiogroup'); strip.setAttribute('aria-label', 'Font');
    const add = (css, name) => {
      const b = elc('button', 'te-tx2-face');
      b.type = 'button'; b.dataset.css = css; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', name);
      const ab = elc('span', 'te-tx2-abc'); ab.textContent = 'Abc'; ab.style.fontFamily = css;
      const nm = elc('span', 'te-tx2-nm'); nm.textContent = name;   // an imported font's name is his: text, never markup
      b.append(ab, nm);
      b.addEventListener('click', () => { const ly = layer(); if (!ly) return; ly.fontFamily = css; FM.requestRender(); updateBarLabels(); });
      strip.appendChild(b);
    };
    // Settings, Show system fonts: off = only the fonts he imported (as buildFontRail)
    const showSystem = !FM.settings || FM.settings.get('systemFonts') !== false;
    if (showSystem) FONTS.forEach(css => add(css, css.split(',')[0].trim()));
    (FM.fonts ? FM.fonts.list() : []).forEach(f => add(f.css, f.name));
    const imp = elc('button', 'te-tx2-face te-tx2-imp', TX2_ICO.add + '<span class="te-tx2-nm">Import</span>');
    imp.type = 'button'; imp.setAttribute('aria-label', 'Import a font');
    imp.addEventListener('click', () => { if (!FM.fonts) return; FM.fonts.pick(rec => { const ly = layer(); if (!ly || !rec) return; ly.fontFamily = rec.css; FM.requestRender(); updateBarLabels(); tx2Rebuild(); }); });
    strip.appendChild(imp);
    sec.appendChild(strip);
    // the chosen face in view where the strip scrolls sideways (a phone), without scrolling anything else
    requestAnimationFrame(() => {
      const on = strip.querySelector('.te-tx2-face.on');
      if (on && strip.scrollWidth > strip.clientWidth + 1) strip.scrollLeft = Math.max(0, on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2);
    });
  }
  /* Size as TF2 draws it, a drag value: a tick ruler dragged sideways under the vermilion notch (dragged left, the bigger numbers
     come under it; its range and its hand are #1331's, over buildSizePop), the arrow keys a point (Shift, ten); then the alignment's
     three */
  function tx2SizeRow(sec) {
    const row = elc('div', 'te-tx2-r2');
    const dv = elc('div', 'te-tx2-dv', '<span class="te-tx2-dl">Size</span><span class="te-tx2-dn"><b></b><small>pt</small></span><span class="te-tx2-rl"></span><i class="te-tx2-dm"></i>');
    dv.tabIndex = 0;
    dv.setAttribute('role', 'slider'); dv.setAttribute('aria-label', 'Size');   // its ends and its value: tx2Sync
    const hand = sizeHand(dv, { dir: -1, px: sizePxPt, gain: v => Math.max(1, FM._m6r.gain(v)), flick: true });   // never under the ticks' own speed: that is the slow drag
    /* #1383 (1): THE DRAWN NUMBER IS ALSO A BOX TO TYPE IN, as the look's rulers take a typed value (#1306) and the Move & Transform
       boxes do (inspector.js startEdit): a click on it (mouse or pen; a finger's tap stays the drag's press, as today) or Enter on the
       ruler. Enter or leaving the box applies the number, kept inside sizeEnds, and the box says what was kept; Escape puts the old
       size back. While it is a box the ruler's drag and keys stay out of it. */
    const num = dv.querySelector('.te-tx2-dn > b'), dn = dv.querySelector('.te-tx2-dn');
    let typedFrom = null, downX = 0, downKind = '';
    const typeEnd = keep => {
      if (typedFrom == null || !num) return;
      const was = typedFrom, raw = num.textContent;
      typedFrom = null;
      num.contentEditable = 'false'; num.removeAttribute('role'); num.removeAttribute('aria-label'); num.removeAttribute('inputmode');
      const ly = layer();
      if (ly) {
        const n = parseFloat(String(raw).replace(',', '.')), r = sizeEnds(ly);
        sizeWrite(keep && isFinite(n) ? Math.max(r[0], Math.min(r[1], n)) : was);
      }
      num.textContent = String(ly ? sizeOf(ly) : was);   // what was kept (sizeWrite redraws nothing when the size did not change)
      const ae = document.activeElement;
      if (!ae || ae === document.body || ae === num) { try { dv.focus({ preventScroll: true }); } catch (_) {} }
    };
    const typeStart = () => {
      const ly = layer(); if (!ly || !num || typedFrom != null) return;
      hand.stop();
      typedFrom = sizeOf(ly);
      num.textContent = String(typedFrom);
      num.contentEditable = 'true'; num.setAttribute('role', 'textbox'); num.setAttribute('aria-label', 'Size in points'); num.setAttribute('inputmode', 'decimal');
      num.focus();
      const rg = document.createRange(); rg.selectNodeContents(num); const s = window.getSelection(); s.removeAllRanges(); s.addRange(rg);
    };
    if (num) {
      num.addEventListener('pointerdown', e => { if (typedFrom != null) e.stopPropagation(); });   // a press in the box places the caret, it starts no drag
      num.addEventListener('blur', () => typeEnd(true));
      num.addEventListener('keydown', e => {
        if (typedFrom == null) return;
        e.stopPropagation();   // typed keys are the box's: not the ruler's steps, not the app's shortcuts
        if (e.key === 'Enter') { e.preventDefault(); typeEnd(true); }
        else if (e.key === 'Escape') { e.preventDefault(); typeEnd(false); }
      });
    }
    dv.addEventListener('pointerdown', e => { downX = e.clientX; downKind = e.pointerType; });
    dv.addEventListener('click', e => {
      if (typedFrom != null || !dn || downKind === 'touch' || Math.abs(e.clientX - downX) >= SIZE_SLOP) return;   // a drag ends in a click too
      const r = dn.getBoundingClientRect();   // the press was captured by the ruler, so the click's target is the ruler: ask where it was
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) typeStart();
    });
    dv.addEventListener('keydown', e => {
      const ly = layer(); if (!ly) return;
      if (e.key === 'Enter' && e.target === dv) { e.preventDefault(); e.stopPropagation(); typeStart(); return; }
      /* #1383 (1): the keys every ruler has (inspector.js): Home to this text's smallest size and End to its largest (sizeEnds, the
         drag's own ends, #1331), PageUp and PageDown ten points; the arrows as before, a point (Shift, ten) */
      const d = (e.key === 'ArrowRight' || e.key === 'ArrowUp') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? -1 : 0;
      const pg = e.key === 'PageUp' ? 10 : e.key === 'PageDown' ? -10 : 0, end = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : -1;
      if (!d && !pg && end < 0) return;
      e.preventDefault(); e.stopPropagation();
      hand.stop();
      const r = sizeEnds(ly);
      sizeWrite(end >= 0 ? r[end] : Math.max(r[0], Math.min(r[1], sizeOf(ly) + (pg || d * (e.shiftKey ? 10 : 1)))));
    });
    const seg = elc('div', 'te-tx2-seg');
    seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Alignment');
    [['left', 'Align left'], ['center', 'Align centre'], ['right', 'Align right']].forEach(a => {
      const b = elc('button', '', ALIGN_ICON[a[0]]);
      b.type = 'button'; b.dataset.align = a[0]; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', a[1]);
      b.addEventListener('click', () => { const ly = layer(); if (!ly) return; ly.align = a[0]; FM.requestRender(); updateBarLabels(); });
      seg.appendChild(b);
    });
    row.append(dv, seg);
    sec.appendChild(row);
  }
  /* TF2's colours: seven swatches, 44 px buttons round 28 px dots, and the value; a tap on the value opens today's whole colour picker
     under the row (any colour, the eyedropper) and closes it */
  function tx2Colours(sec) {
    sec.appendChild(elc('span', 'te-tx2-lbl', 'Colour'));
    const row = elc('div', 'te-tx2-sw');
    row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', 'Colour');
    TX2_SW.forEach(c => {
      const b = elc('button', 'te-tx2-swt');
      b.type = 'button'; b.dataset.c = c; b.style.setProperty('--c', c); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', 'Colour ' + c);
      b.addEventListener('click', () => { const ly = layer(); if (!ly || !FM._fillSet) return; FM._fillSet(ly, c); FM.requestRender(); updateBarLabels(); });
      row.appendChild(b);
    });
    const hex = elc('button', 'te-tx2-hex');
    hex.type = 'button'; hex.setAttribute('aria-label', 'Colour value'); hex.setAttribute('aria-expanded', 'false');
    hex.addEventListener('click', () => {
      const open = sec.querySelector(':scope > .te-tx2-more');
      if (open) { open.remove(); hex.setAttribute('aria-expanded', 'false'); return; }
      if (!FM._colorField || !FM._fillGet || !FM._fillSet) return;
      const wrap = elc('div', 'te-tx2-more');
      // the layer read FRESH on each read and write, as buildColorPop does: an undo swaps FM.scene.layers under an open picker
      wrap.appendChild(FM._colorField(() => { const c = layer(); return c ? FM._fillGet(c) : '#ffffff'; }, v => { const c = layer(); if (c) FM._fillSet(c, v); }, { keep: () => { const c = layer(); return c ? FM._fillKeep(c) : null; }, show: updateBarLabels }));
      wrap.addEventListener('input', updateBarLabels);
      wrap.addEventListener('click', () => setTimeout(updateBarLabels, 0));
      sec.appendChild(wrap);
      hex.setAttribute('aria-expanded', 'true');
    });
    row.appendChild(hex);
    sec.appendChild(row);
  }
  /* everything the sections and the tools row show, from the layer as it is now */
  function tx2Sync() {
    const l = layer(); if (!l) return;
    if (bar) {
      const fb = bar.querySelector('.te-font'), sb = bar.querySelector('.te-size'), aa = bar.querySelector('.te-extras');
      if (fb) fb.setAttribute('aria-label', 'Font: ' + fontLabel(l.fontFamily));
      if (sb) sb.setAttribute('aria-label', 'Size: ' + Math.round(l.fontSize || 96) + ' pt');
      if (aa) { aa.classList.toggle('on', !!drawer); aa.setAttribute('aria-expanded', String(!!drawer)); }
    }
    const cb = panel && panel.querySelector('.te-tx2-cbg');   // the computer's captions box: Caption background's switch
    if (cb) cb.setAttribute('aria-checked', String(!!l.captionBg));
    const host = tx2Body; if (!host) return;
    const unit = (l.textAnim && l.textAnim.unit) || 'char';
    host.querySelectorAll('.te-tx2-byb').forEach(b => { const on = b.dataset.v === unit; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    const fam = l.fontFamily || FONTS[0];
    host.querySelectorAll('.te-tx2-face[data-css]').forEach(b => { const on = b.dataset.css === fam; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    const v = sizeOf(l), r = sizeEnds(l), dv = host.querySelector('.te-tx2-dv');
    if (dv) {
      const n = dv.querySelector('.te-tx2-dn > b'); if (n && n.contentEditable !== 'true') n.textContent = String(v);   // #1383 (1): never under his typing
      dv.setAttribute('aria-valuemin', String(r[0])); dv.setAttribute('aria-valuemax', String(r[1]));
      dv.setAttribute('aria-valuenow', String(v)); dv.setAttribute('aria-valuetext', v + ' pt');
      dv.style.setProperty('--ro', ((((-v * sizePxPt()) % 35) + 35) % 35) + 'px');   // the ticks move with the value, as a slow finger does
    }
    const a = l.align || 'left';
    host.querySelectorAll('.te-tx2-seg > button').forEach(b => { const on = b.dataset.align === a; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    let f = FM._fillGet ? String(FM._fillGet(l) || '').trim().toLowerCase() : '';
    if (/^#[0-9a-f]{3}$/.test(f)) f = '#' + f[1] + f[1] + f[2] + f[2] + f[3] + f[3];
    const hx = /^#[0-9a-f]{6}$/.test(f) ? f : '';
    host.querySelectorAll('.te-tx2-swt').forEach(b => { const on = !!hx && b.dataset.c === hx; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    const hb = host.querySelector('.te-tx2-hex'); if (hb) hb.textContent = hx ? hx.toUpperCase() : '#';   // no one colour to name (a gradient): the eyedropper's own sign, never a dash
    host.querySelectorAll('.te-tx2-tab').forEach(b => { const on = b.dataset.tab === tx2Tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  }
  /* A PHONE: with the one flag on (FM.textEdit.tx2DockOnKeys), the dock's foot on the keys' top edge, or on the screen's foot under the
     drawer that took their place; with it off, #439's place, the two rows under the visible top edge, and the drawer alone in the keys'
     place. The picture between them with the takeover's own clamps (MIN_PREVIEW survives) and its own border-box invariant (#stage's
     height is its grid track's, so neither padding feeds back on itself) */
  function tx2LayoutPhone(m) {
    if (!panel) return;
    if (tx2Col) tx2ColSet(false);
    const onKeys = FM.textEdit.tx2DockOnKeys !== false && m.has;   // no visualViewport: the keys cannot be measured, so the top place
    panel.classList.toggle('te-tx2-top', !onKeys);
    if (!drawer && m.fixedBottom > 150) kbSeen = Math.round(m.fixedBottom);   // the keys' height, while they are up
    const dh = drawer ? Math.round(kbSeen > 150 ? kbSeen : Math.min(291, Math.max(220, m.layoutH * 0.345))) : 0;
    if (drawer) drawer.style.height = dh + 'px';
    /* the foot: the keys' top edge (the visible window's foot, in layout y); with the drawer open, the screen's own foot, so nothing
       moves while the keys slide away under the drawer (a field INSIDE the drawer that brings the keys up puts the drawer on them
       instead, so that field is never under them) */
    const inDrawer = !!drawer && drawer.contains(document.activeElement);
    const foot = (drawer && !inDrawer) ? m.layoutH : m.bottom;
    panel.classList.toggle('te-tx2-foot', onKeys && !drawer && m.fixedBottom < 40);   // no keys up: the dock keeps clear of the home bar
    panel.style.left = ''; panel.style.width = ''; panel.style.height = ''; panel.style.bottom = 'auto';
    let above = 0, below = 0;   // what stands over the picture from the visible top, and under it from the foot
    if (onKeys) {
      below = Math.round(panel.getBoundingClientRect().height);   // the dock, with the drawer as its third row
      panel.style.top = Math.round(foot - below) + 'px';
    } else {
      panel.style.top = Math.round(m.top) + 'px';
      if (drawer) { drawer.style.top = Math.round(foot - dh) + 'px'; below = dh; }   // fixed on its own: not part of the dock's height
      above = Math.round(panel.getBoundingClientRect().height);
    }
    FM.screen.unscroll();
    const stage = document.getElementById('stage');
    if (stage) {
      const r = stage.getBoundingClientRect();
      const topPad = Math.min(FM.screen.padTop(r, above + 12, m), Math.max(0, r.height - MIN_PREVIEW));
      const room = Math.max(0, r.height - topPad - MIN_PREVIEW);
      stage.style.paddingTop = topPad + 'px';
      stage.style.paddingBottom = Math.min(Math.max(0, Math.round(r.bottom - (foot - below - 12))), room) + 'px';
    }
  }
  /* A COMPUTER: the column wants the S70 card up (FM.inspector._full: a text chosen in the Full editor under the look, 701 px and up),
     and a session that is not a caption track's (that one keeps #984's captions box, which is the same card's box) */
  function tx2CardUp() { return !!(FM.inspector && FM.inspector._full && FM.inspector._full.on && FM.inspector._full.on()); }
  /* the card's box AT REST, for #984's captions box (capDockRect), which takes the card's box. With nothing chosen, Add, Captions chooses
     the new track and the card slides in from the left (inspector.js fullSlide, 320 ms); the stage's resize laid the box out on the
     slide's first frame and nothing measured it again, so the box stood off the window's left edge (the run phase's picture at 1280 x 800:
     its left at -329 px, the card's own box then 341 px short of its place). The slide's own move is taken back: the box stands where
     the card comes to rest, from its first frame */
  function tx2CardRest(col, r) {
    const sliding = !!(col.getAnimations && col.getAnimations().some(a => a.id === 'insp-full-panel' && a.playState !== 'finished' && a.playState !== 'idle'));
    const t = sliding ? getComputedStyle(col).transform : 'none';
    if (!t || t === 'none') return r;
    let x = null;
    try { x = new DOMMatrixReadOnly(t); } catch (e) { return r; }
    if (!x.is2D || x.a !== 1 || x.b !== 0 || x.c !== 0 || x.d !== 1) return r;   // only a plain move is taken back
    return { left: r.left - x.e, right: r.right - x.e, top: r.top - x.f, bottom: r.bottom - x.f, width: r.width, height: r.height };
  }
  /* …and not beside Ask & edit, which has the column's place and stays (he asks about the very words he is changing): there the
     editor is the bar at the picture, as a caption's is, until Ask & edit closes (the stage's resize asks again) */
  function tx2ColWanted() { return !!(tx2 && active && !active.cap && isDesktop() && tx2CardUp() && !document.body.classList.contains('n-aic-left')); }
  function tx2LayoutCol() {
    const want = tx2ColWanted();
    if (want !== tx2Col) tx2ColSet(want);
    if (!want) return false;
    leaveCapDock();
    panel.classList.remove('te-docked');
    panel.style.left = ''; panel.style.top = ''; panel.style.width = ''; panel.style.height = ''; panel.style.bottom = '';
    const stage = document.getElementById('stage');
    if (stage) { stage.style.paddingTop = ''; stage.style.paddingBottom = ''; }   // the picture keeps every pixel: the column is beside it
    return true;
  }
  function tx2ColSet(on) {
    tx2Col = on;
    if (!panel) return;
    panel.classList.toggle('te-txcol', on);
    document.body.classList.toggle('te-txcol-open', on);
    const old = panel.querySelector(':scope > .te-tx2-col');
    if (old) old.remove();
    if (on) {
      tx2DropDrawer();
      const col = elc('div', 'te-tx2-col');
      col.setAttribute('role', 'group'); col.setAttribute('aria-label', 'Text options');
      panel.appendChild(col);
      tx2Body = col;
      tx2Build(col);
    } else if (!drawer) tx2Body = null;
  }

  FM.textEdit = {
    isActive() { return !!active; },
    layerId() { return active ? active.layerId : null; },
    /* #1255 TX2 · THE ONE FLAG for where a phone's dock stands (the logger, 5 Dec). true: on the keys, as TX2 draws it. false: under
       the top edge, where #439 put the field because iOS draws its own strips (the up / down / done bar, the predictive row) over the
       band above the keys, where no script can see them. If his iPhone shows either over the dock, this one word is the fix. Read at
       every layout, so a change takes effect at the next one. */
    tx2DockOnKeys: true,
    start(layerId, opts) {
      opts = opts || {};
      const l = FM.scene.layers.find(x => x.id === layerId);
      if (!l || l.type !== 'text') { if (FM.toast) FM.toast('Select a text layer'); return; }
      if (FM.lockedNo && FM.lockedNo(l)) return;   // #1389 (17)
      if (active) teardown();
      if (FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive()) FM.pointEdit.stop();
      if (FM.cropTool && FM.cropTool.isActive && FM.cropTool.isActive()) FM.cropTool.stop();
      if (FM.fillDrag && FM.fillDrag.isActive && FM.fillDrag.isActive()) FM.fillDrag.stop();
      // Close higher z-index overlays so the editor (z:80) isn't shadowed by them.
      if (FM.home && FM.home.isOpen && FM.home.isOpen()) FM.home.close();
      // S71l (#1289): …by its own way out: in the three columns it is up beside the card he pressed for this, and close() alone dropped what he had picked in it
      if (!(FM.fxSheetExit && FM.fxSheetExit()) && FM.fxBrowser && FM.fxBrowser.close) FM.fxBrowser.close();
      if (FM.selectLayer) FM.selectLayer(l.id);
      active = { layerId: layerId, prevText: l.text, cap: false, cue: null, cueArr: null, cueIndex: 0, cueText: '', cueGone: false, createdCue: false };
      sizeMost = 0;   // #1331: this text's own greatest size, from here on
      bindCue(l);   // caption track → this session edits a CUE, not layer.text

      // ---- the editor's one wrapper ----
      // On the phone .te-panel is `display: contents`, so bar and dock behave exactly as they did when
      // both were direct children of <body> — two independent position:fixed elements on the top and
      // bottom edges. On desktop it is the card that holds them as two rows.
      panel = elc('div', 'te-panel');
      document.body.appendChild(panel);
      tx2 = tx2Mode();   // #1255 TX2: the new look's composer, by the editor's mode (the look on, in the Full editor), at every entry
      if (tx2) panel.classList.add('te-tx2');

      // ---- top toolbar: Colour · Align · Font · Size · Aa · Done ----
      bar = elc('div', 'te-bar');
      const alignBtn = elc('button', 'te-btn te-align'); alignBtn.type = 'button'; alignBtn.title = 'Alignment';
      const fontBtn = elc('button', 'te-btn te-font', '<span class="te-font-lbl"></span><span class="te-caret">▾</span>'); fontBtn.type = 'button';
      const sizeBtn = elc('button', 'te-btn te-size', '<span class="te-size-lbl"></span><span class="te-size-unit">pt</span><span class="te-caret">▾</span>'); sizeBtn.type = 'button';
      const colorBtn = elc('button', 'te-btn te-color', '<span class="te-swatch"></span>'); colorBtn.type = 'button'; colorBtn.title = 'Colour';
      const extrasBtn = elc('button', 'te-btn te-extras', 'Aa'); extrasBtn.type = 'button'; extrasBtn.title = 'Text options (style, spacing, animation…)';
      const doneBtn = elc('button', 'te-btn te-done', '✓'); doneBtn.type = 'button'; doneBtn.title = 'Done';
      /* COLOUR GOES FIRST (queue 440). Ezra sent the toolbar with an arrow drawn from the white swatch
         — which sat fourth of six, between the size box and Aa — round to the far LEFT of the bar:
         *"As per image, move the colouring button from there to there"*.
         ⚠️ His arrow starts under "Inter" and ends at the left edge, so it can be read as "put colour
         first" or as "swap colour and the font". The line ENDS at the edge, so it is built as colour
         first; if that is not what he meant it is one word here. Recorded in REQUESTS 440 either way.
         Nothing else moves: Done stays in the far corner, which is where every commit in this app is. */
      bar.append(colorBtn, alignBtn, fontBtn, sizeBtn, extrasBtn, doneBtn);
      if (tx2) { tx2Dress(colorBtn, alignBtn, fontBtn, sizeBtn, extrasBtn, doneBtn); panel.appendChild(tx2Head(l)); }   // #1255 TX2: as drawn; the computer's column head
      panel.appendChild(bar);
      alignBtn.addEventListener('click', () => { closePop(); cycleAlign(); });
      // #1255 TX2: on a phone Font, Size, the colour and Aa open the style drawer in the keys' place (tx2Tap); otherwise today's sheets
      fontBtn.addEventListener('click', () => { if (!tx2Tap('font')) openPop('font', buildFontRail, fontBtn); });
      sizeBtn.addEventListener('click', () => { if (!tx2Tap('size')) openPop('size', buildSizePop, sizeBtn); });
      colorBtn.addEventListener('click', () => { if (!tx2Tap('color')) openPop('color', buildColorPop, colorBtn); });
      extrasBtn.addEventListener('click', () => { if (!tx2Tap('extras')) openPop('extras', buildExtrasPop, extrasBtn); });
      // Guard so tapping a bar button doesn't blur the field and dismiss the keyboard mid-edit.
      // POINTERDOWN as well as mousedown: on iOS the blur is already under way by the time a synthetic
      // mousedown arrives, so guarding only that let every tap on Align / Font / Size / Colour close
      // the keyboard and re-flow the screen — which is what made the toolbar feel unusable while typing.
      const keepFocus = e => { if (e.target !== input) e.preventDefault(); };
      bar.addEventListener('pointerdown', keepFocus);
      bar.addEventListener('mousedown', keepFocus);
      doneBtn.addEventListener('click', commit);

      // ---- bottom dock: the text field ----
      dock = elc('div', 'te-dock');
      // Caption track: a ‹ Cue n / N › strip above the field. Captioning is "type, next, type", and
      // making the user close the editor and re-seek between every cue is what makes it a chore.
      if (isCapTrack(l)) {
        cueNav = elc('div', 'te-cue-nav');
        const prev = elc('button', 'te-cue-btn', '‹'); prev.type = 'button'; prev.title = 'Previous cue';
        const lbl = elc('span', 'te-cue-lbl', '');
        const next = elc('button', 'te-cue-btn', '›'); next.type = 'button'; next.title = 'Next cue';
        const addB = elc('button', 'te-cue-btn te-cue-add', '+'); addB.type = 'button'; addB.title = 'New cue after this one';
        prev.addEventListener('click', () => stepCue(-1));
        next.addEventListener('click', () => stepCue(1));
        addB.addEventListener('click', () => {
          const ly = layer(), cur = activeCue(); if (!ly) return;
          /* After the current caption; with none bound (it was deleted under the editor), at the playhead. #1383 (4): never over
             another caption. The gap after this one is filled, or with no gap this one gives up its second half (captions.js
             addAfter), so the captions after it keep their times; too short to share, it says so and makes nothing. */
          const i = cur ? FM.captions.addAfter(ly, cur) : FM.captions.addCue(ly, Math.max(0, FM.captions.localTime(ly, FM.time)), null, true);
          if (i < 0) { if (FM.toast) FM.toast(cur ? 'No room after this caption. Make it longer first.' : 'No room for a new caption at the playhead', 2600); return; }
          active.createdCue = false;   // deliberately created — keep it even if left blank
          gotoCue(i);
          cueListChanged();            // …and the Aa sheet lists it, so its rows are the captions (queue 690, seventh hunt)
        });
        cueNav.append(prev, lbl, next, addB);
        // Guard the strip the same way the top bar is guarded, or tapping ‹ › dismisses the keyboard.
        const keep = e => { if (e.target !== input) e.preventDefault(); };
        cueNav.addEventListener('pointerdown', keep);
        cueNav.addEventListener('mousedown', keep);
        dock.appendChild(cueNav);
      }
      input = document.createElement('textarea');
      const boundCue = activeCue();
      input.id = 'te-input'; input.rows = 2; input.value = boundCue ? (boundCue.text || '') : (l.text || ''); input.spellcheck = false;
      input.setAttribute('placeholder', boundCue ? 'Type this caption…' : 'Type your text…');
      dock.appendChild(input);
      panel.appendChild(dock);
      /* #984: a caption track's list, under the field — shown only while the editor sits in the PC Add menu's box
         (CSS: .te-panel.te-capdock .te-caps), drawn by layoutDesktop when it docks there. */
      if (cueNav) {
        capsBox = elc('div', 'te-caps');
        capsBox.appendChild(elc('div', 'cap-title', 'Captions'));
        capsList = elc('div', 'cap-list');
        capsBox.appendChild(capsList);
        panel.appendChild(capsBox);
        // Anything else that re-times a caption while the box is open (a clip trimmed on the timeline beside it) is
        // caught when the mouse comes back to the box. Mouse only: a finger's enter comes with its press, and
        // redrawing then would move the row out from under it.
        panel.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') refreshCaps(); });
      }
      if (tx2) tx2Dock();   // #1255 TX2 / CQ2: the field row (the field, with Cue n / N inside it on a caption track)
      if (tx2 && capsBox) tx2CapBg(capsBox);   // …and the computer's captions box ends with Caption background (CQ-REC desk)
      input.addEventListener('input', onInput);
      input.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); commit(); }
        // Cmd/Ctrl+Enter also commits (plain Enter inserts a newline — text can be multi-line)
        else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit(); }
      });

      document.body.classList.add('text-editing');
      // resize + orientationchange + visualViewport resize/scroll, and one unsubscribe that cannot
      // miss — see FM.screen.watch.
      if (unwatch) unwatch();
      unwatch = FM.screen.watch(onViewport);
      // The desktop card is anchored to #stage's box, and #stage changes shape without a window
      // resize — dragging the timeline's height handle is the everyday one, and the inspector opening
      // is another.
      // BORDER-box on purpose: this callback writes #stage's PADDING, so observing the content box
      // would re-fire on our own write, forever.
      // DESKTOP-ONLY on purpose, checked when it FIRES rather than when it is installed, so a window
      // dragged across 700px mid-edit still gets it. On the phone #stage sits in an `auto` grid track
      // during the takeover, so its own padding-top does feed back into its height — one extra
      // settling pass measurably moved the stage's border box 5px (padTop 5px -> 0px, row 60.56 ->
      // 65.56) even though the canvas and every control landed in the same place. The phone path
      // is not asking for another caller.
      if (window.ResizeObserver) {
        const st = document.getElementById('stage');
        if (st) {
          stageRO = new ResizeObserver(() => { if (active && isDesktop()) onViewport(); });
          try { stageRO.observe(st, { box: 'border-box' }); } catch (_) { stageRO.observe(st); }
        }
      }
      document.addEventListener('pointerdown', onDocDown, true);

      updateBarLabels();
      updateCueNav();
      onViewport();
      /* #1255 TX2 on a computer: Add, Text chooses the new layer in the same task, and the S70 card answers that choice in a microtask
         (inspector.js fullAsk), after this layout ran; once it is up the column takes its place (the stage's own resize also asks) */
      if (tx2) Promise.resolve().then(() => { if (active && tx2 && isDesktop() && tx2ColWanted() !== tx2Col) onViewport(); });
      input.focus();
      if (opts.selectAll) input.select();
      else { const n = input.value.length; try { input.setSelectionRange(n, n); } catch (_) {} }
    },
    // Esc / external close → commit-and-exit (the live value is already applied).
    stop() { if (active) commit(); },
    /* ═══ ↶ AND ↷ WITH THE CARD OPEN (queue 690, second hunt) ═══════════════════════════════════════════════════════
     * The PC card is modeless, so the transport's ↶ stays live beside it — and what he types is only committed at ✓.
     * So ↶ stepped straight over the typing and undid the step BEFORE it. Right after Add text that step is adding the
     * layer: the layer he was typing into vanished with the editor, and ↷ brought it back reading "Text" — Hello world
     * gone for good. (Cmd+Z is already held off while the editor is open; the button was not.)
     * history.undo / redo now call flush() first, the way they already flush a camera zoom's pending commit: his words
     * become their own step, so ↶ takes back the TYPING and ↷ puts it back. An empty caption the editor invented is
     * dropped first, so it never becomes a step of its own. */
    flush() {
      if (!active) return;
      const l = layer();
      if (l && input) writeField(l);
      dropEmptyCreated();
      if (FM.history) FM.history.commit();
    },
    /* …and resync() after the restore, because the editor stays open whenever the layer survived, and it holds two
     * things the restore just replaced: the field's COPY of the words (left alone, it shows the pre-undo text and the
     * next keystroke or ✓ writes it all back, undoing the undo) and, on a caption track, the caption OBJECT — every cue
     * is a new object after a restore. The caption is found again as its copy with the same words, then as the one with
     * the same timing (an undo of the typing changes the words, never the timing), and failing both the editor binds
     * to the playhead exactly as it does when it opens. If the undo made the layer a caption track or took that away,
     * the editor is rebuilt for what the layer now is. */
    resync() {
      if (!active) return;
      const l = layer(); if (!l) return;   // the undo took the layer — syncToSelection closes the editor
      if (isCapTrack(l) !== !!active.cap) { FM.textEdit.start(l.id); return; }
      if (active.cap) {
        const cues = cueList(l), old = active.cue;
        let k = old && !active.cueGone ? cues.indexOf(old) : -1;
        if (k < 0 && old && cues !== active.cueArr) {
          k = nearestCopy(cues, c => (c.text || '') === active.cueText);
          if (k < 0) k = nearestCopy(cues, c => Math.abs(c.start - old.start) < 1e-6 && Math.abs(c.end - old.end) < 1e-6);
        }
        if (k >= 0) bindTo(cues, k);
        else { active.createdCue = false; bindCue(l); }
      }
      const c = activeCue(), v = active.cap ? (c ? c.text || '' : '') : (l.text || '');
      if (input && input.value !== v) { input.value = v; const n = v.length; try { input.setSelectionRange(n, n); } catch (_) {} }
      updateBarLabels();
      updateCueNav();
      refreshCaps();   // #984: every caption is a new object after a restore — the box's rows must be the restored ones
      if (tx2) tx2Rebuild();   // #1255 TX2: its Style / Animate rows hold the layer object, and a restore made every layer new
    },
    // The Aa sheet's caption list changed (✕, a new Start or End, + Add cue, Detect speech): the n / N label follows.
    cuesChanged() {
      if (!active) return;
      const l = layer();
      if (l && !active.cap && isCapTrack(l)) { becameTrack(l); return; }   // #984 review: Detect speech from a plain text's Aa sheet
      updateCueNav(); refreshCaps();   // …and the PC captions box's list follows (#984)
    },
    /* The caption this session is typing into, or null — read by app.js render() so the paused preview draws it
       settled rather than on the first frame of its entrance (queue 690, seventh hunt). Pure: no rebinding here,
       it is asked on every frame. */
    typingCue() { return (active && active.cap && active.cue && !active.cueGone) ? active.cue : null; },
    /* THE EDITOR MUST NOT OUTLIVE ITS SUBJECT (queue 523). Ezra: "as soon as you don't have a layer
       selected that you were editing the text for, that whole screen just goes away."
       He is describing a lifetime bug, not a missing button. The editor is bound to ONE layer and had
       no idea the selection had moved on, so deselecting left the whole surface up, still demanding
       the blue tick — "and it's kinda glitchy", which is what an orphaned modal always looks like.
       COMMITS rather than discards, deliberately: tapping off the editor already commits (see
       onDocDown), the blue tick commits, and losing what he typed because he tapped the wrong thing is
       a worse bug than the one being fixed. He asked for the screen to go away, not for the text to.
       `nextId` is passed by callers that know the selection they are MOVING TO, so the check works
       before the assignment lands; callers that have already written it just omit it.
       Re-entrancy is safe without a flag: commit() runs teardown() — which nulls `active` — BEFORE it
       calls inspector.refresh(), so a hook on that path finds nothing to do. */
    syncToSelection(nextId) {
      if (!active) return false;
      const sel = arguments.length ? nextId : FM.scene.selectedId;
      if (sel === active.layerId) return false;
      commit();
      return true;
    },
  };
})(window.FM);
