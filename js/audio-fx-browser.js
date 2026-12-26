/* FreeMotion — full-screen Add-Audio-Effect browser. Sibling of fx-browser.js: search · auto-scrolling
 * featured carousel · paged Recents/Favourites grid with page dots + star-to-favourite · category banners
 * that open a per-category list. Adds exactly ONE effect per tap. Reads FM.audioFxRegistry.
 * The one exception is a VOICE tile (#966 B1): one named stack of those effects, in one undo step (FM.audioVoices).
 * Tiles carry a per-effect stroke glyph, not a canvas: audio has no frame to render. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  /* #1274: the look that is really on (index.html's FM.newLook.on(), never one only chosen whose stylesheet has not arrived).
     What MVO2 and MEQ2 add to this browser is drawn, and a held press heard, only while it is on; with it off every screen
     here is today's to the element. */
  function lookOn() { return !!(FM.newLook && FM.newLook.on && FM.newLook.on()); }
  // a 24 x 24 line drawing as the boards draw their small icons, from author-written paths only
  function lineIcon(paths, cls) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.6'], ['stroke-linecap', 'round'],
      ['stroke-linejoin', 'round'], ['aria-hidden', 'true']].forEach(a => s.setAttribute(a[0], a[1]));
    if (cls) s.setAttribute('class', cls);
    [].concat(paths).forEach(d => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    return s;
  }

  const RECENTS_KEY = 'fm.afx.recents', FAV_KEY = 'fm.afx.fav', RECENTS_CAP = 8, PAGE_SIZE = 8;
  function readList(key) { try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a.filter(id => FM.audioFxRegistry.get(id)) : []; } catch (e) { return []; } }
  function writeList(key, arr) { try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {} }
  /* 1176 leftover: the recents are written as they are stored too (readStored, below), so adding an effect no longer
     deletes the recents this build does not know; js/fx-browser.js has the same fix and the reasons. */
  function pushRecent(id) { const a = readStored(RECENTS_KEY).filter(x => x !== id); a.unshift(id); writeList(RECENTS_KEY, a.slice(0, RECENTS_CAP)); }
  function isFav(id) { return readList(FAV_KEY).indexOf(id) >= 0; }
  /* bughunt6 #15: readList filters for SHOWING only; the star edits the list as it is stored, so starring one effect no
     longer deletes the favourites this build does not know (js/fx-browser.js has the same fix and the reasons). */
  function readStored(key) { try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a.filter(id => typeof id === 'string') : []; } catch (e) { return []; } }
  function toggleFav(id) { const a = readStored(FAV_KEY); const on = a.indexOf(id) < 0; writeList(FAV_KEY, on ? a.concat([id]) : a.filter(x => x !== id)); return on; }

  // One star for every tile builder — the featured carousel had none, so the featured audio
  // effects were unfavouritable for no reason the user could see. (#62)
  /* #1255 EM2: in the Full editor under the look a tile's star is the EM sheet's drawing, Favourite filled and Not a favourite in its
     line, as the effects browser's (js/fx-browser.js emStar); with the look off, or in Simple, today's typed star (FM._fullLook) */
  function emStar(star, on) {
    if (!(FM._fullLook && FM._fullLook() && FM.drawnIcon)) return;
    const d = FM.drawnIcon(on ? 'star' : 'starOff');
    if (!d) return;
    star.textContent = '';
    star.appendChild(d);
    star.setAttribute('data-em', on ? 'star' : 'starOff');
  }
  function starFor(id, onStarChange) {
    const star = el('span', 'fxb-star' + (isFav(id) ? ' on' : '')); star.textContent = '★';
    star.title = 'Favourite';
    emStar(star, isFav(id));
    star.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = toggleFav(id);
      star.classList.toggle('on', on);
      emStar(star, on);
      if (onStarChange) onStarChange();
    });
    return star;
  }

  let root, scrollEl, searchInput, _layer, autoTimer = 0, autoPauseUntil = 0, _searchDebounce = 0;

  /* One stroke glyph per effect — a small visual language for a thing you can't see: filter curves for
   * EQ, arcs for space, a knee for dynamics, a broken wave for character. Static author-written markup. */
  const GLYPHS = {
    bassTreble: '<path d="M2 16c3 0 3-8 6-8s3 8 6 8 3-8 6-8h2"/>',
    eq3: '<path d="M6 3v18M12 3v18M18 3v18"/><path d="M3 8h6M9 15h6M15 6h6"/>',
    lowpass: '<path d="M2 8h10c4 0 4 8 10 8"/>',
    highpass: '<path d="M2 16c6 0 6-8 10-8h10"/>',
    bandpass: '<path d="M2 17c5 0 5-10 10-10s5 10 10 10"/>',
    notch: '<path d="M2 7c5 0 5 10 10 10s5-10 10-10"/>',
    telephone: '<path d="M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>',
    reverb: '<path d="M6 12h.01"/><path d="M10 8a6 6 0 0 1 0 8"/><path d="M14 5a10 10 0 0 1 0 14"/><path d="M18 2a14 14 0 0 1 0 20"/>',
    delay: '<path d="M4 5v14M10 8v8M16 10v4M22 11v2"/>',
    pingpong: '<path d="M8 6H3v5"/><path d="M3 6a12 12 0 0 0 18 6"/><path d="M16 18h5v-5"/><path d="M21 18A12 12 0 0 0 3 12"/>',
    width: '<path d="M12 4v16"/><path d="M8 8 4 12l4 4"/><path d="m16 8 4 4-4 4"/>',
    pan: '<path d="M3 17a9 9 0 0 1 18 0"/><path d="m12 17 5-5"/><circle cx="12" cy="17" r="1.4"/>',
    autopan: '<path d="M3 15a9 9 0 0 1 18 0"/><path d="M4 20c2.5 0 2.5-4 5-4s2.5 4 5 4 2.5-4 5-4"/>',
    gain: '<path d="M12 21V3"/><path d="m6 9 6-6 6 6"/><path d="M4 21h16"/>',
    compressor: '<path d="M3 21 12 12h9"/><path d="M3 21 21 3" stroke-dasharray="2 2.5"/>',
    limiter: '<path d="M3 7h18" stroke-dasharray="2 2.5"/><path d="M3 17c2 0 2-10 4-10s2 10 4 10 2-10 4-10 2 10 4 10h2"/>',
    tremolo: '<path d="M2 12c2.5 0 2.5-7 5-7s2.5 7 5 7 2.5-7 5-7 2.5 7 5 7"/>',
    distortion: '<path d="M2 17V7h5v10h5V7h5v10h5"/>',
    bitcrush: '<path d="M2 19h4v-4h4v-4h4V7h4V4h4"/>',
    lofi: '<path d="M3 12h2M7 8v8M11 10v4M15 6v12M19 11v2"/>',
    chorus: '<path d="M2 10c2.5 0 2.5-5 5-5s2.5 5 5 5 2.5-5 5-5 2.5 5 5 5"/><path d="M2 19c2.5 0 2.5-5 5-5s2.5 5 5 5 2.5-5 5-5 2.5 5 5 5" opacity=".55"/>',
    flanger: '<path d="M3 20V4M7 20V7M11 20v-9M15 20V7M19 20V4"/><path d="M3 12h18" stroke-dasharray="2 2.5"/>',
    phaser: '<path d="M2 8c4 0 4 8 8 8"/><path d="M8 8c4 0 4 8 8 8" opacity=".6"/><path d="M14 8c4 0 4 8 8 8" opacity=".35"/>',
    vibrato: '<path d="M2 12h3"/><path d="M5 12c1.2-4 2.8-4 4 0s2.8 4 4 0 2.8-4 4 0"/><path d="M19 12h3"/>',
    ringmod: '<path d="M2 12c1.5 0 1.5-4 3-4s1.5 4 3 4"/><path d="m10 9 4 6M14 9l-4 6"/><path d="M16 12c1.5 0 1.5-4 3-4s1.5 4 3 4"/>',
    vocalremove: '<path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"/><path d="M6 11a6 6 0 0 0 12 0"/><path d="M12 17v4"/><path d="m3 3 18 18"/>',
    pitch: '<path d="M2 15c2.5 0 2.5-6 5-6s2.5 6 5 6"/><path d="M18 20V4"/><path d="m14 8 4-4 4 4"/><path d="m14 16 4 4 4-4"/>',
  };
  const CAT_FALLBACK = { eq: 'bandpass', space: 'reverb', dyn: 'gain', char: 'distortion' };

  /* A tile's picture. #1274 (1255-PICKS row 174, his 21 Nov words: "audio menus should be the same as visual effects just with
     the new icons u designed"): the kit's drawn, animated picture for `picId` (an audio effect's type, or a shipped voice's id;
     reg.type when not given; false for none, as for his own voices, which the library has no picture of), the visual effects'
     way exactly (js/fx-browser.js thumb): a canvas over the glyph that js/fx-thumbs.js paints and marks .ready (mountAudio), on
     the one clock every picture shares. Until it is painted, and if it never can be (offline before the first load, a picture
     that throws), the glyph under it shows, as before. In both looks, as the visual effects' pictures are. */
  function thumb(reg, picId) {
    const t = el('div', 'fxb-thumb afxb-thumb'); t.dataset.cat = reg.category;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'afxb-glyph');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = GLYPHS[reg.type] || GLYPHS[CAT_FALLBACK[reg.category]] || GLYPHS.tremolo;
    t.appendChild(svg);
    const id = picId === false ? null : (picId || reg.type);
    if (id && FM.fxThumbs && FM.fxThumbs.mountAudio) {
      const cv = el('canvas', 'fxb-thumb-cv');
      t.appendChild(cv);
      FM.fxThumbs.mountAudio(cv, id);   // the engine sizes its backing store and adds .ready on its first paint
    }
    return t;
  }

  /* bughunt6 #13: A CLIP HOLDS 16 AUDIO EFFECTS (FM.audioVoices.max, which the '966 B1' test pins to what js/storage.js's
     sanitiser keeps). That sanitiser keeps the first 16 on every Undo, Redo, reopen and friend's edit, so a 17th added past
     it was lost the next time any of those ran, and the autosave kept it lost. The Voice path already refused past 16; this
     is the same refusal, in its words, for every other way in: a tap here, and the ⋯ Duplicate and Paste in
     js/inspector.js. True when `need` more fit; otherwise it says so, and the caller adds nothing. */
  FM.audioFxRoom = function (layer, need) {
    const max = (FM.audioVoices && FM.audioVoices.max) || 16;
    const have = (layer && Array.isArray(layer.audioFx)) ? layer.audioFx.length : 0;
    const n = Math.max(1, need | 0);
    if (have + n <= max) return true;
    if (FM.toast) FM.toast('A clip holds ' + max + ' audio effects. This one has ' + have + (n === 1 ? ' already' : ', and the paste needs ' + n + ' more'), 2600);
    return false;
  };

  // The ONE add path — exactly one push, then rebuild the audio graph so the effect is audible now.
  function addEffect(id) {
    // Re-resolve from the LIVE scene by id: the overlay caches _layer at open(), but a delete or an undo
    // (which rebuilds layer objects) can orphan it — pushing into the detached object would silently lose
    // the effect, since history.commit snapshots the live scene without it.
    const layer = (FM.scene && _layer) ? FM.scene.layers.find(l => l.id === _layer.id) : null;
    if (!layer) { FM.audioFxBrowser.close(); return; }
    const inst = FM.audioFxRegistry.makeInstance(id);
    if (!inst || !FM.audioFxRegistry.supportsLayer(id, layer)) {
      if (FM.toast) FM.toast('Audio effects only work on a clip with sound', 2000);
      return;
    }
    /* bughunt6 #13: past 16 it is refused, as a voice is; the sheet stays open, as it does for a voice that does not fit */
    if (!FM.audioFxRoom(layer, 1)) return;
    if (!layer.audioFx) layer.audioFx = [];
    layer.audioFx.forEach(e => { e._expanded = false; });   // accordion: the newcomer is the one open editor
    inst._expanded = true;
    layer.audioFx.push(inst);             // <- exactly one entry
    pushRecent(id);
    FM.audioFxBrowser.close();
    if (FM.reconcileAudio) FM.reconcileAudio();
    // This tap IS the user gesture that unlocks the AudioContext — it has to resume inside the click's
    // call stack, so nothing may await before it.
    if (FM.audioFxLive && FM.audioFxLive.resume) FM.audioFxLive.resume();
    // Land ON the new effect's controls — the Effects card's AUDIO side (queue 45). A plain refresh()
    // used to be enough because you could only get here from the Audio Effects card; you can now
    // arrive from the visual browser's toggle, where a refresh would drop you on the category grid.
    if (FM.inspector) {
      if (FM.inspector.openCategory) FM.inspector.openCategory('audiofx');
      else FM.inspector.refresh();
      requestAnimationFrame(() => {
        const open = document.querySelector('.fx-row.fx-open');
        if (open && open.scrollIntoView) open.scrollIntoView({ block: 'nearest' });
      });
    }
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast('Added ' + FM.audioFxRegistry.get(id).label, 1100);
  }

  /* ═══ HOLD TO HEAR (#1274; MEQ2 and MVO2: "hold to hear", "hold one to hear it on your clip before you add it"; IU2: "hold one
   * to hear it") ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
   * Under the new look only. A press held HOLD_MS on an audio tile plays his clip with that effect, or that voice's whole stack,
   * on top of what it already has; the tile wears the boards' held ring and level bars, and the canvas says "Previewing <name>".
   * Letting go stops it, and that press adds nothing. A tap (let go sooner) still adds, exactly as before: the tile's own click
   * is untouched, and only the click that ends a HELD press is stopped, on the document's way down, before any tile hears it. A
   * press that moves (a scroll, a swipe of the pager) is not a hold. Nothing is written to the clip: FM.audioFxLive.audition
   * hears `extra` on a copy of the layer (js/audio-fx-live.js), so no history step, autosave or collaborator ever sees a preview.
   * IU2's recent audio tiles in the inspector take the same hold from here (wireHold: their pictures are this file's thumbFor),
   * so js/inspector.js is not touched: its script line in index.html is one a Simple release wrote.
   * HOVER TO HEAR, A MOUSE ONLY (the desk boards: "hover a voice to hear it on your clip"; the logger's review of phase 1): a mouse
   * that MOVES onto a tile and rests there HOVER_MS plays it the same way; leaving the tile stops it; a click still adds. A pointer
   * already resting where a tile comes to be (the page scrolled or redrawn under it) is never a hover: only a move that changes the
   * mouse's place counts (_mvPrev, read at the document, the first listener every move meets). One sound at a time: a preview
   * starting stops the one before, a hold's and a hover's alike. A touch or a pen never hovers.
   * THE SOUND ON A PHONE, MADE CERTAIN (the logger's review): a finger's pointerdown is not a user activation (a touch's is its
   * pointerup, touchend or click), so nothing inside a hold can unlock the audio context. wakeAudio resumes it in the TAP that
   * opens a category (openCategory, below: the card's, the rail's and the arrows' taps), a real activation, whenever it is not
   * running; and wakeAfterRelease again on a press's pointerup when a call or backgrounding has left it suspended or
   * interrupted, so the next hold plays. The tap that opens the browser makes it in the first place (open, below). */
  const HOLD_MS = 380, HOLD_SLOP = 10, HOVER_MS = 420;
  let _press = null, _swallow = null, _pv = null, _holdWired = false, _hover = null, _mvPrev = null, _mvNow = null;
  function wakeAudio() { return wake(function (st) { return st !== 'running'; }); }
  function wakeAfterRelease() { return wake(function (st) { return st === 'suspended' || st === 'interrupted'; }); }
  function wake(when) {
    if (!lookOn()) return false;
    let ctx = null;
    try { ctx = FM.audioCtx ? FM.audioCtx() : null; } catch (e) { ctx = null; }
    if (!ctx || typeof ctx.resume !== 'function' || !when(ctx.state)) return false;
    try { const p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    return true;
  }
  function hearOnHold(tileEl, spec) {
    wireHold();
    tileEl.addEventListener('pointerdown', (e) => {
      if (!lookOn() || e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.target && e.target.closest && e.target.closest('.fxb-star, .afxb-voice-del')) return;   // the star and his ✕ are their own buttons
      endPress(); _swallow = null;
      try { if (FM.audioCtx) FM.audioCtx(); } catch (er) {}   // a mouse's press is an activation; a finger's is woken at its release
      const p = { tile: tileEl, id: e.pointerId, x: e.clientX, y: e.clientY, held: false, timer: 0 };
      p.timer = setTimeout(() => {
        p.timer = 0;
        if (_press !== p || !tileEl.isConnected) return;
        p.held = true;
        startPreview(tileEl, spec(), 'hold');
      }, HOLD_MS);
      _press = p;
    });
    tileEl.addEventListener('contextmenu', (e) => { if (_press && _press.tile === tileEl) e.preventDefault(); });   // a long press's own menu
    // hover to hear: a mouse with no button down that has MOVED onto the tile, rested HOVER_MS
    tileEl.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons || !lookOn()) return;
      const was = _mvPrev;
      if (!was || (Math.abs(e.clientX - was.x) < 1 && Math.abs(e.clientY - was.y) < 1)) return;   // it did not move: a resting pointer never hovers
      if (_hover && _hover.tile !== tileEl) hoverOff(_hover.tile);
      if (!_hover) _hover = { tile: tileEl, timer: 0, on: false };
      const h = _hover;
      if (h.on) return;   // already heard: moving about inside the tile keeps it
      if (h.timer) clearTimeout(h.timer);
      h.timer = setTimeout(() => {
        h.timer = 0;
        if (_hover !== h || !tileEl.isConnected || _press) return;
        h.on = startPreview(tileEl, spec(), 'hover');
      }, HOVER_MS);
    });
    tileEl.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hoverOff(tileEl); });
  }
  // the hover on TILE (any, without one) is over: its timer goes, and the preview it started stops
  function hoverOff(tileEl) {
    const h = _hover;
    if (!h || (tileEl && h.tile !== tileEl)) return;
    _hover = null;
    if (h.timer) clearTimeout(h.timer);
    if (_pv && _pv.tile === h.tile && _pv.by === 'hover') stopPreview();
  }
  /* One set of listeners on the document for every tile: a release anywhere ends the press, and so does leaving the page; the
     click that ends a HELD press is stopped on its way down (the capture phase at the document runs before any listener on the
     tile, in every browser), so the tile's own add never hears it; and IU2's recent audio tiles in the inspector are given the
     hold and the hover on their first press or move (theirs are the tiles whose picture is this file's .afxb-thumb; the visual
     side's are not). Every mouse move's place is kept here first, for the hover's "did it move". A press's pointerup on a tile
     wakes the audio context when it was left suspended or interrupted (a touch's pointerup is an activation). */
  function wireHold() {
    if (_holdWired) return;
    _holdWired = true;
    document.addEventListener('click', (e) => {
      const s = _swallow;
      if (!s || !(e.target && s.tile.contains(e.target))) return;
      _swallow = null;
      if (perfNow() < s.until) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    // the clip the inspector shows, read at the hold; a tile's listeners added here still hear this same press or move
    const inspectorTile = (e) => {
      const t = (e.target && e.target.closest) ? e.target.closest('#inspector .fx-recent') : null;
      if (!t || t._afxbHold || !t.dataset.fx || !t.querySelector(':scope > .afxb-thumb')) return;
      t._afxbHold = true;
      const id = t.dataset.fx;
      hearOnHold(t, () => effectSpec(id, (FM.scene && FM.layerById) ? (FM.layerById(FM.scene, FM.scene.selectedId) || null) : null));
    };
    document.addEventListener('pointerdown', (e) => {
      _swallow = null;   // a new press: the held one's click has come by now, or never will (a long touch can end without one)
      inspectorTile(e);
    }, true);
    document.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') { _mvPrev = _mvNow; _mvNow = { x: e.clientX, y: e.clientY }; inspectorTile(e); }
      const p = _press;
      if (p && !p.held && e.pointerId === p.id && (Math.abs(e.clientX - p.x) > HOLD_SLOP || Math.abs(e.clientY - p.y) > HOLD_SLOP)) endPress();
    }, true);
    const up = (e) => {
      if (!_press || e.pointerId !== _press.id) return;
      if (e.type === 'pointerup') wakeAfterRelease();   // inside the release itself, an activation (a cancel is not one)
      endPress();
    };
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', () => { endPress(); hoverOff(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { endPress(); hoverOff(); } });
  }
  function endPress() {
    const p = _press;
    _press = null;
    if (!p) return;
    if (p.timer) { clearTimeout(p.timer); p.timer = 0; }
    if (p.held) {
      _swallow = { tile: p.tile, until: perfNow() + 800 };
      stopPreview();
      if (_hover && _hover.tile === p.tile) hoverOff(p.tile);   // a mouse held on a tile it hovered: the next move hovers afresh
    }
  }
  /* BY: 'hold' or 'hover'. One sound at a time: whatever was playing stops first; a tile already playing keeps playing, now by
     BY (a hover, then a press held on the same tile). A hover over a clip the audition refuses says nothing: a toast at every
     tile the mouse crossed would be noise; a hold says why, as the Hear button does. */
  function startPreview(tileEl, sp, by) {
    if (_pv && _pv.tile === tileEl) { _pv.by = by || 'hold'; return true; }
    stopPreview();
    if (!sp || !sp.layer || !sp.extra || !sp.extra.length || !FM.audioFxLive || !FM.audioFxLive.audition) return false;
    tileEl.classList.add('afxb-held');
    /* `control` names the held tile, so the audition also stops by itself the moment no held tile is on screen (js/audio-fx-live.js) */
    const r = FM.audioFxLive.audition(sp.layer, { extra: sp.extra, control: '.afxb-held' });
    if (r !== true) {
      tileEl.classList.remove('afxb-held');
      // the Hear button's own words (js/inspector.js): auditioning a clip the project keeps silent would be a lie about it
      const why = { reversed: 'A reversed clip’s sound is rebuilt on playback, so it cannot be auditioned here',
                    silent: 'This layer is hidden or muted. There is nothing to hear',
                    solo: 'Another layer is soloed, so this one is silent' }[r] || 'Could not start playback for this clip';
      if (FM.toast && by !== 'hover') FM.toast(why, 3000);
      return false;
    }
    const pic = tileEl.querySelector(':scope > .afxb-pic, :scope > .fxb-thumb'), bars = levelBars();
    if (pic) pic.appendChild(bars);
    _pv = { tile: tileEl, layer: sp.layer, name: sp.name, ids: sp.ids.slice(), bars: bars, pill: previewPill(sp.name), by: by || 'hold' };
    return true;
  }
  function stopPreview() {
    const p = _pv;
    _pv = null;
    if (!p) return;
    p.tile.classList.remove('afxb-held');
    if (p.bars) p.bars.remove();
    if (p.pill) p.pill.remove();
    try { if (FM.audioFxLive && FM.audioFxLive.auditioning && FM.audioFxLive.auditioning(p.layer)) FM.audioFxLive.stopAudition(); } catch (e) {}
  }
  function levelBars() { const b = el('span', 'afxb-bars'); b.setAttribute('aria-hidden', 'true'); for (let i = 0; i < 4; i++) b.appendChild(el('i')); return b; }
  // "Previewing Helium" on the canvas, as the boards draw it: in the stage's corner on a phone, at its foot on a computer
  function previewPill(name) {
    const stage = document.getElementById('stage');
    if (!stage) return null;
    const p = el('div', 'afxb-pvw');
    p.setAttribute('role', 'status'); p.setAttribute('aria-live', 'polite');
    p.appendChild(levelBars());
    const t = el('span', 'afxb-pvw-t', 'Previewing ');
    t.appendChild(el('b', null, name));   // a voice's name can be his own: text only, never markup
    p.appendChild(t);
    stage.appendChild(p);
    return p;
  }
  function liveLayer() { return (FM.scene && _layer) ? (FM.scene.layers.find(l => l.id === _layer.id) || null) : null; }
  // what holding effect `id` plays: on `layer` when one is given (the inspector's), else on the browser's own clip; null when it cannot go on it
  function effectSpec(id, layer) {
    const reg = FM.audioFxRegistry.get(id), L = layer === undefined ? liveLayer() : layer;
    if (!reg || !L || !FM.audioFxRegistry.supportsLayer(id, L)) return null;
    const inst = FM.audioFxRegistry.makeInstance(id);
    return inst ? { layer: L, name: reg.label, ids: [id], extra: [inst] } : null;
  }
  // …and holding voice `vid`: its whole stack, exactly as a tap would add it (FM.audioVoices.instances)
  function voiceSpec(vid) {
    const v = FM.audioVoices ? FM.audioVoices.get(vid) : null, L = liveLayer();
    if (!v || !L || !v.stack.every(m => FM.audioFxRegistry.supportsLayer(m.type, L))) return null;
    const extra = FM.audioVoices.instances(vid);
    return (extra && extra.length) ? { layer: L, name: v.name, ids: extra.map(f => f.type), extra: extra } : null;
  }

  function tile(reg, onStarChange) {
    const wrap = el('button', 'fxb-tile'); wrap.title = reg.label;
    const star = starFor(reg.type, onStarChange);
    wrap.appendChild(thumb(reg));
    wrap.appendChild(el('span', 'fxb-tile-name', reg.label));
    wrap.appendChild(star);
    hearOnHold(wrap, () => effectSpec(reg.type));   // #1274: before the add, so a held press's release adds nothing
    wrap._afxbFind = m => m.effect(reg);            // #1274: what a category's own search asks of this tile
    wrap.addEventListener('click', () => addEffect(reg.type));
    return wrap;
  }

  /* ---- THE VOICE CATEGORY (#966 B1, refers to #545) ------------------------------------------------------------------
   * A voice tile adds a named STACK of the effects in the other four categories. FM.audioVoices (js/audio-fx.js) holds the
   * table and every rule; this only draws it and makes the tap.
   * With the look off the Save row stands above the voices and his own voices are under their own heading, as #966 B1 built them;
   * each voice wears its picture there too (row 174, and the logger's 4 Dec call: no glyph among the animated pictures, so his
   * own voices wear the My voice drawing in both looks). Under the new look it is his pick MVO2 (#1274, 1255-PICKS
   * row 173; boards menus2/MVO2-dark-phone, MVO-REC-{light-phone,dark-desk,light-desk}): each voice its own drawn picture with
   * its badge, YOUR VOICES with "Save this stack as a voice" as its first, dashed tile, then VOICES, hold to hear.
   * ⚠️ NO CARD, NO MENU. The name field and the delete both live INSIDE this sheet: on a phone a tap anywhere outside the
   * sheet is its exit (app.js, queues 401/810), so a confirm card or a ⋯ menu would close the browser under his thumb. */
  // His own first (they are his, the library is everyone's — the Filters tab's order), then the shipped ones.
  function voiceOrder() { return FM.audioVoices ? FM.audioVoices.mine().concat(FM.audioVoices.all()) : []; }

  /* ═══ HIS OWN VOICES' PICTURE (#1274) ═══════════════════════════════════════════════════════════════════════════════════
   * The sixteen shipped voices wear the kit's own animated pictures (1255-PICKS row 174: fx-pics/tiles-aud-3.js, drawn by
   * js/fx-thumbs.js like every effect's, mountAudio), which replaced the stills lifted from the MVO2 board in phase 1. His own
   * voices have no picture in the library, so they wear the board's My voice drawing, in both looks (the logger, 4 Dec: no glyph
   * among the animated pictures), its badge written from his stack (voicePic, badgeOf). Static author-written markup, never
   * anything typed. Sliced from its TOP (xMidYMin): his badge sits at the drawing's top, and today's 62 px picture row with the look
   * off is wider than tall, so a middle slice cut the badge in half; in the look's square frame it is the whole drawing either way. */
  const MY_VOICE_PIC = '<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><rect width="100" height="100" fill="#16130f"/><rect x="5" y="12" width="17" height="78" fill="#e7e2d5"/><line x1="5" y1="20.7" x2="22" y2="20.7" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="29.4" x2="22" y2="29.4" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="38.1" x2="22" y2="38.1" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="46.8" x2="22" y2="46.8" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="55.5" x2="22" y2="55.5" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="64.2" x2="22" y2="64.2" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="72.9" x2="22" y2="72.9" stroke="#16130f" stroke-width=".6"/><line x1="5" y1="81.6" x2="22" y2="81.6" stroke="#16130f" stroke-width=".6"/><rect x="5" y="18.4" width="10" height="4.6" fill="#16130f"/><rect x="5" y="27.1" width="10" height="4.6" fill="#16130f"/><rect x="5" y="44.5" width="10" height="4.6" fill="#16130f"/><rect x="5" y="53.2" width="10" height="4.6" fill="#16130f"/><rect x="5" y="61.9" width="10" height="4.6" fill="#16130f"/><polyline points="28.0,52.0 29.0,42.7 30.0,35.5 31.0,32.1 32.0,33.3 33.0,38.7 34.0,47.2 35.0,56.8 36.0,65.3 37.0,70.7 38.0,71.9 39.0,68.5 40.0,61.3 41.0,52.0 42.0,42.7 43.0,35.5 44.0,32.1 45.0,33.3 46.0,38.7 47.0,47.2 48.0,56.8 49.0,65.3 50.0,70.7 51.0,71.9 52.0,68.5 53.0,61.3 54.0,52.0 55.0,42.7 56.0,35.5 57.0,32.1 58.0,33.3 59.0,38.7 60.0,47.2 61.0,56.8 62.0,65.3 63.0,70.7 64.0,71.9 65.0,68.5 66.0,61.3 67.0,52.0 68.0,42.7 69.0,35.5 70.0,32.1 71.0,33.3 72.0,38.7 73.0,47.2 74.0,56.8 75.0,65.3 76.0,70.7 77.0,71.9 78.0,68.5 79.0,61.3 80.0,52.0 81.0,42.7 82.0,35.5 83.0,32.1 84.0,33.3 85.0,38.7 86.0,47.2 87.0,56.8 88.0,65.3 89.0,70.7 90.0,71.9 91.0,68.5 92.0,61.3 93.0,52.0 94.0,42.7 95.0,35.5" fill="none" stroke="#e7e2d5" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // His own voice's picture, in both looks: the board's My voice drawing, its badge written from his stack (badgeOf). The
  // drawing is the constant above: nothing he typed is ever markup.
  function voicePic(v) {
    const pic = el('span', 'afxb-pic');
    pic.setAttribute('aria-hidden', 'true');
    pic.innerHTML = MY_VOICE_PIC;
    const svg = pic.firstElementChild, b = badgeOf(v);
    if (b && svg) {
      /* the board's badge on My voice: a yellow tab at the top, 3.75 units a letter and 5 over, its words in Courier at 6 */
      const NS = 'http://www.w3.org/2000/svg', r = document.createElementNS(NS, 'rect'), t = document.createElementNS(NS, 'text');
      [['x', '28'], ['y', '8'], ['width', String(Math.round((3.75 * b.length + 5) * 10) / 10)], ['height', '8'], ['fill', '#f6c544']].forEach(a => r.setAttribute(a[0], a[1]));
      [['x', '30.5'], ['y', '13.8'], ['font-family', 'Courier New,monospace'], ['font-weight', '700'], ['font-size', '6'], ['fill', '#16130f']].forEach(a => t.setAttribute(a[0], a[1]));
      t.textContent = b;
      svg.appendChild(r); svg.appendChild(t);
    }
    return pic;
  }
  // His voice's badge: the pitch its stack is built round, written as the board writes one ('+12 ST', '-5 ST'); '' when it has none.
  function badgeOf(v) {
    const p = ((v && v.stack) || []).filter(m => m && m.type === 'pitch')[0];
    if (!p) return '';
    const pr = p.params || {}, st = (+pr.semitones || 0) + (+pr.cents || 0) / 100;
    if (!isFinite(st) || Math.abs(st) < 0.05) return '';
    const n = Math.round(st * 10) / 10;
    return (n > 0 ? '+' : '') + n + ' ST';
  }

  /* A voice's tile. A shipped voice wears the kit's own picture of it (row 174), over its first effect's glyph; his own voice (none
     in the library) the board's My voice drawing. In both looks. */
  function voiceTile(v, onRemoved) {
    const wrap = el('button', 'fxb-tile afxb-voice-tile');
    wrap.title = v.desc ? v.name + ': ' + v.desc : v.name;
    wrap.dataset.voice = v.id;
    wrap.appendChild(v.mine ? voicePic(v) : thumb({ category: 'voice', type: v.stack[0] && v.stack[0].type }, v.id));
    wrap.appendChild(el('span', 'fxb-tile-name', v.name));
    if (v.mine && onRemoved) wrap.appendChild(removeX(v, wrap, onRemoved));
    hearOnHold(wrap, () => voiceSpec(v.id));   // #1274: before the add, so a held press's release adds nothing
    wrap._afxbFind = m => m.voice(v);          // #1274: what a category's own search asks of this tile
    wrap.addEventListener('click', () => addVoice(v.id));
    return wrap;
  }

  /* His own voice's ✕. The first tap ARMS it (it turns red and the name reads "Tap ✕ to delete"); a second tap inside 4 s
     deletes. A saved voice is in no project's history, so no Undo brings it back — one stray tap must not lose it. */
  function removeX(v, tileEl, onRemoved) {
    const x = el('span', 'afxb-voice-del', '✕');
    x.title = 'Delete this voice';
    if (FM.drawnX) FM.drawnX(x, 16);   // queue 965: one drawn ✕ for the app
    const nameEl = tileEl.querySelector('.fxb-tile-name');
    let armed = 0;
    const disarm = () => { armed = 0; x.classList.remove('armed'); if (nameEl) nameEl.textContent = v.name; };
    x.addEventListener('click', (e) => {
      e.stopPropagation(); e.preventDefault();
      if (!armed) {
        x.classList.add('armed');
        if (nameEl) nameEl.textContent = 'Tap ✕ to delete';
        armed = setTimeout(disarm, 4000);
        return;
      }
      clearTimeout(armed); armed = 0;
      FM.audioVoices.remove(v.id);
      if (FM.toast) FM.toast('Deleted “' + v.name + '”', 1400);
      onRemoved();
    });
    return x;
  }

  /* A voice tile's add. The voice's whole stack goes on after what the clip has, then ONE history step — so one Undo takes
     every effect it added off again and leaves the clip as it was. The rest is addEffect's landing: the browser closes, the
     audio is rebuilt inside the tap, and the panel opens on the voice's FIRST effect with the others closed under it.
     `layerArg` is the suite's seam (no open browser needed); a tile passes nothing and the browser's own clip is used. */
  function addVoice(id, layerArg) {
    const want = layerArg || _layer;
    const layer = (FM.scene && want) ? FM.scene.layers.find(l => l.id === want.id) : null;
    if (!layer) { FM.audioFxBrowser.close(); return null; }
    const r = FM.audioVoices ? FM.audioVoices.addTo(layer, id) : { ok: false, why: 'unknown' };
    if (!r.ok) {
      const msg = r.why === 'full' ? 'A clip holds ' + FM.audioVoices.max + ' audio effects. This one has ' + r.have + ', and ' + r.name + ' needs ' + r.need + ' more'
        : r.why === 'nosound' ? 'Audio effects only work on a clip with sound' : 'That voice isn’t in this version of the app';
      if (FM.toast) FM.toast(msg, 2600);
      return null;
    }
    layer.audioFx.forEach(e => { if (e) e._expanded = false; });   // accordion: the voice's first effect is the one open editor
    r.added[0]._expanded = true;
    FM.audioFxBrowser.close();
    if (FM.reconcileAudio) FM.reconcileAudio();
    // the tap that unlocks the AudioContext, as in addEffect — guarded here, because a failed unlock must not cost him the voice
    if (FM.audioFxLive && FM.audioFxLive.resume) { try { FM.audioFxLive.resume(); } catch (e) {} }
    if (FM.inspector) {
      if (FM.inspector.openCategory) FM.inspector.openCategory('audiofx');
      else FM.inspector.refresh();
      requestAnimationFrame(() => {
        const open = document.querySelector('.fx-row.fx-open');
        if (open && open.scrollIntoView) open.scrollIntoView({ block: 'nearest' });
      });
    }
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();   // <- ONE step for the whole voice
    if (FM.toast) FM.toast('Added ' + r.name + ': ' + r.added.map(f => (FM.audioFxRegistry.get(f.type) || {}).label || f.type).join(' + '), 1600);
    return r.added;
  }

  // "Save this stack as a voice": the button opens a name field in the sheet; Save (or Enter) keeps the clip's stack.
  // `drawn` (the new look, MVO2): the button is the first tile of Your voices, a dashed frame with the board's drawing and the
  // same words under it.
  function saveRow(onSaved, drawn) {
    const wrap = el('div', 'afxb-voice-savewrap');
    const open = el('button', 'afxb-voice-save', drawn ? null : 'Save this stack as a voice');
    if (drawn) {
      const pic = el('span', 'afxb-pic afxb-save-pic');
      pic.appendChild(lineIcon(['M11 4 3.5 8l7.5 4 7.5-4z', 'M3.5 12l7.5 4 3-1.6', 'M3.5 16l7.5 4 2-1.1', 'M18.5 13.5v7M15 17h7']));
      open.appendChild(pic);
      open.appendChild(el('span', 'afxb-save-name', 'Save this stack as a voice'));
    }
    open.title = 'Keep the audio effects on this clip as a voice of your own';
    const row = el('div', 'afxb-voice-saverow hidden');
    const name = el('input', 'afxb-voice-name');
    name.type = 'text'; name.maxLength = 40; name.placeholder = 'Voice name'; name.autocomplete = 'off'; name.spellcheck = false;
    name.setAttribute('enterkeyhint', 'done');
    name.setAttribute('aria-label', 'Voice name');
    const ok = el('button', 'afxb-voice-ok', 'Save'), cancel = el('button', 'afxb-voice-cancel', 'Cancel');
    row.appendChild(name); row.appendChild(ok); row.appendChild(cancel);
    const clip = () => (FM.scene && _layer) ? FM.scene.layers.find(l => l.id === _layer.id) : null;
    const hide = () => { row.classList.add('hidden'); open.classList.remove('hidden'); };
    const nothingOn = () => { if (FM.toast) FM.toast('This clip has no audio effects on yet. Add some, then save them as a voice', 2600); };
    open.addEventListener('click', () => {
      if (!FM.audioVoices.stackOf(clip()).length) { nothingOn(); return; }
      name.value = 'My voice';
      open.classList.add('hidden'); row.classList.remove('hidden');
      name.focus(); try { name.select(); } catch (e) {} try { name.setSelectionRange(0, name.value.length); } catch (e) {}
    });
    const save = () => {
      const nm = (name.value || '').trim();
      if (!nm) { name.focus(); return; }
      const id = FM.audioVoices.save(clip(), nm);
      if (!id) { if (!FM.audioVoices.stackOf(clip()).length) nothingOn(); return; }   // a full disk says so itself (save)
      hide();
      if (FM.toast) FM.toast('Saved “' + nm.slice(0, 40) + '”. It’s under Your voices', 1800);
      onSaved();
    };
    ok.addEventListener('click', save);
    cancel.addEventListener('click', hide);
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
    });
    wrap.appendChild(open); wrap.appendChild(row);
    return wrap;
  }

  // The Voice category's list: the Save row, his voices (if any), then the shipped ones. Redrawn in place after a save/delete.
  function fillVoices(scroller) {
    scroller.innerHTML = '';
    const redraw = () => { if (scroller.isConnected) { fillVoices(scroller); if (scroller._afxbQuery) findIn(scroller, scroller._afxbQuery); } };
    const all = voiceOrder(), mine = all.filter(v => v.mine), shipped = all.filter(v => !v.mine);
    if (lookOn()) {
      /* MVO2 as drawn (#1274): YOUR VOICES, counting his, with the Save tile first and his own after it; then VOICES, counting the
         library, each voice with its own picture. Your voices is there with none of his own too, the Save tile alone in it: "Saving
         is the first tile of Your voices". The list is still the one grid the squash fix made it (text-audio.css), the headings
         its full width; .afxb-voice-mine is there only while he has a voice, as today. */
      scroller.appendChild(voiceHead('Your voices', mine.length, ' afxb-voice-yours'));
      scroller.appendChild(saveRow(redraw, true));
      if (mine.length) {
        const g = el('div', 'fxb-grid afxb-voice-grid afxb-voice-mine');
        mine.forEach(v => g.appendChild(voiceTile(v, redraw)));
        scroller.appendChild(g);
      }
      scroller.appendChild(voiceHead('Voices', shipped.length, ''));
      const lib = el('div', 'fxb-grid afxb-voice-grid');
      shipped.forEach(v => lib.appendChild(voiceTile(v, null)));
      scroller.appendChild(lib);
      return;
    }
    scroller.appendChild(saveRow(redraw));
    if (mine.length) {
      scroller.appendChild(el('div', 'fxb-sec-title afxb-voice-title', 'Your voices'));
      const g = el('div', 'fxb-grid afxb-voice-grid afxb-voice-mine');
      mine.forEach(v => g.appendChild(voiceTile(v, redraw)));
      scroller.appendChild(g);
      scroller.appendChild(el('div', 'fxb-sec-title afxb-voice-title', 'Voices'));
    }
    const grid = el('div', 'fxb-grid afxb-voice-grid');
    shipped.forEach(v => grid.appendChild(voiceTile(v, null)));
    scroller.appendChild(grid);
  }
  // a Voice heading under the new look: its words in the section capitals and its count after them (none on an empty Your voices)
  function voiceHead(words, n, cls) {
    const h = el('div', 'fxb-sec-title afxb-voice-title' + cls, words);
    if (n) h.appendChild(el('span', 'afxb-sec-count', String(n)));
    return h;
  }

  // Section A — auto-scrolling, swipeable featured carousel.
  function buildFeatured() {
    const sec = el('div', 'fxb-section');
    sec.appendChild(el('div', 'fxb-sec-title', 'Featured'));
    const row = el('div', 'fxb-featured');
    (FM.AFX_FEATURED || []).map(id => FM.audioFxRegistry.get(id)).filter(Boolean).forEach(reg => {
      const card = el('button', 'fxb-card'); card.title = reg.label;
      card.appendChild(thumb(reg));
      card.appendChild(el('div', 'fxb-card-name', reg.label));
      card.appendChild(starFor(reg.type, rerenderPaged));   // the featured row had no ★ at all (#62)
      hearOnHold(card, () => effectSpec(reg.type));         // #1274: before the add, as on every tile
      card.addEventListener('click', () => addEffect(reg.type));
      row.appendChild(card);
    });
    // the effects strip's rule, shared (queue 931): held while touched, and for a while after his last scroll
    if (FM.carouselPause) FM.carouselPause(row, () => autoPauseUntil, (t) => { autoPauseUntil = t; });
    else row.addEventListener('pointerdown', () => { autoPauseUntil = perfNow() + 3000; });
    sec.appendChild(row);
    /* A mouse pages it with ‹ › (queue 977: "on pc without trackpad there seems to be no way to slide the new section in
       effects menu"). The rail is this section, so the row keeps its parent (917.13 finds the title through
       row.parentElement). A page turn holds the auto-scroll first: its 30 ms tick writes scrollLeft and would cancel the
       smooth scroll halfway. */
    if (FM.railArrows) FM.railArrows(sec, row, { item: '.fxb-card', onPage: () => { autoPauseUntil = Math.max(autoPauseUntil, perfNow() + (FM._carouselPauseMs || 8000)); } });
    return { sec: sec, row: row };
  }

  // Section B — paged Recents (page 1) + Favourites (rest), 8 tiles per page, with page dots.
  function buildPaged(rerender) {
    const sec = el('div', 'fxb-section');
    sec.appendChild(el('div', 'fxb-sec-title', 'Recents / faves'));   // he named the thing "Faves" (#124); the audio browser is the same feature and must not use a second word for it
    const recents = readList(RECENTS_KEY).map(id => FM.audioFxRegistry.get(id)).filter(Boolean);
    const favs = readList(FAV_KEY).map(id => FM.audioFxRegistry.get(id)).filter(Boolean);
    const pages = [];
    pages.push({ label: 'Recents', items: recents });
    for (let i = 0; i < favs.length; i += PAGE_SIZE) pages.push({ label: 'Faves', items: favs.slice(i, i + PAGE_SIZE) });
    if (favs.length === 0) pages.push({ label: 'Faves', items: [] });

    const pager = el('div', 'fxb-pager');
    pages.forEach(pg => {
      const page = el('div', 'fxb-page');
      if (!pg.items.length) {
        page.appendChild(el('div', 'fxb-empty', pg.label === 'Recents' ? 'No recent audio effects yet' : 'No favourites yet'));
      } else {
        const grid = el('div', 'fxb-grid');
        pg.items.forEach(reg => grid.appendChild(tile(reg, rerender)));
        page.appendChild(grid);
      }
      pager.appendChild(page);
    });
    sec.appendChild(pager);

    const dots = el('div', 'fxb-dots');
    pages.forEach((_, i) => { const d = el('span', 'fxb-dot' + (i === 0 ? ' on' : '')); dots.appendChild(d); });
    pager.addEventListener('scroll', () => {
      const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
      [].forEach.call(dots.children, (d, k) => d.classList.toggle('on', k === i));
    });
    sec.appendChild(dots);
    return sec;
  }

  /* ---- CATEGORY ICONS (queue 585) ---------------------------------------------------------------
   * Ezra: *"Add icons for these buttons too like you did in the effects menu."*
   * ⚠️ **THE SAME HAND, DELIBERATELY.** These mirror js/fx-browser.js's CAT_ICON exactly — 24×24 box,
   * `fill: none`, `currentColor`, **stroke-width 1.7**, round caps and joins — because he asked for it
   * to be *like* the effects menu, and a second drawing style for the same idea in the same app is worse
   * than no icons at all. The visual set also comments what each glyph IS; that convention is kept, and
   * it is not decoration — it is what stops the next person redrawing one into something that means
   * something else.
   * ⚠️ **NOT REUSED FROM THE VISUAL SET.** Nothing there means EQ or stereo, and borrowing (say) `move`
   * for Dynamics would have two categories in two browsers wearing the same glyph for unrelated ideas.
   * Each of these draws the thing the category actually does to a SOUND. */
  const AUDIO_CAT_ICON = {
    // three faders at different heights — the one drawing everybody already reads as EQ
    eq: '<path d="M6.5 4.6v14.8M12 4.6v14.8M17.5 4.6v14.8"/><circle cx="6.5" cy="9.1" r="1.6"/><circle cx="12" cy="14.6" r="1.6"/><circle cx="17.5" cy="7.6" r="1.6"/>',
    // one source, spreading outwards on both sides — width and room
    space: '<circle cx="12" cy="12" r="1.7"/><path d="M8.2 8.9a4.9 4.9 0 0 0 0 6.2M15.8 8.9a4.9 4.9 0 0 1 0 6.2"/><path d="M5.2 6.2a9.2 9.2 0 0 0 0 11.6M18.8 6.2a9.2 9.2 0 0 1 0 11.6"/>',
    // a signal squeezed between two rails — loud bits pushed down to meet the quiet ones
    dyn: '<path d="M4 6.6h16M4 17.4h16"/><path d="M7.2 9.6v4.8M10.4 8.2v7.6M13.6 10.6v2.8M16.8 9.1v5.8"/>',
    // a clean wave on the left going square on the right — drive, warmth, damage
    char: '<path d="M3.6 15.4c1.7 0 2.1-6.8 4.2-6.8s2.5 6.8 4.2 6.8"/><path d="M12 15.4h1.5V9.2h4.1v6.2h1.4"/>',
    // a speech bubble with a wave in it — someone talking, the sound changed (#966 B1). A PLACEHOLDER in this hand: the real
    // icon is drawn and picked first (#545), see tools/design/plans/fxnew-voice/NOTES.md
    voice: '<path d="M5 4.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8.5l-3.8 3.2v-3.2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/><path d="M6.6 10.5c1.2-2.6 2.4-2.6 3.6 0s2.4 2.6 3.6 0 2.4-2.6 3.6 0"/>',
  };
  const audioCatIcon = (key) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (AUDIO_CAT_ICON[key] || AUDIO_CAT_ICON.eq) + '</svg>';
  FM._audioCatIconKeys = () => Object.keys(AUDIO_CAT_ICON);   // seam: the suite checks every category has one

  // Section C — category banners → per-category effect list (slide-in sub-screen).
  function buildCategories() {
    const sec = el('div', 'fxb-section');
    sec.appendChild(el('div', 'fxb-sec-title', 'Categories'));
    const list = el('div', 'fxb-cats');
    FM.audioFxRegistry.categories().forEach(cat => {
      const b = el('button', 'fxb-banner afxb-banner'); b.dataset.cat = cat.key;
      // queue 585 — same element and class the visual browser uses, so it inherits that styling rather
      // than needing a parallel rule that can drift away from it.
      const ico = el('span', 'fxb-banner-ico'); ico.innerHTML = audioCatIcon(cat.key);
      b.appendChild(ico);
      b.appendChild(el('span', 'fxb-banner-label', cat.label));
      // the Voice banner counts voices (#966 B1): it has no effect of its own, so byCategory would say 0
      b.appendChild(el('span', 'fxb-banner-count', String(cat.key === 'voice' ? voiceOrder().length : FM.audioFxRegistry.byCategory(cat.key).length)));
      b.addEventListener('click', () => openCategory(cat));
      list.appendChild(b);
    });
    sec.appendChild(list);
    return sec;
  }

  /* ---- INSIDE A CATEGORY -----------------------------------------------------------------------------------------------------
   * Today's view: ‹ Back and the title, the category's tiles (or the Voice list), and the arrows to the previous and next
   * category under them. Under the new look it is MEQ2 / MVO2 (#1274; 1255-PICKS rows 172 and 173, "Three across", "PC with the
   * category rail"): the title keeps its words and carries its count for the look to draw ("Voice 16"), the back and the arrows
   * are drawn chevrons, the tiles three across, hold to hear; and on a computer the panel's wider page (FM.fxB4r.wide), with the
   * category rail beside the grid, this category's own search over it and a close in the header. The phone's board has no rail,
   * search or close, so the look hides those there. categoryView builds one, so a change of look can draw an open one again in
   * place ('fm-look', below). */
  function openCategory(cat) {
    /* #1274: every way in is a tap (the card, the rail, the arrows), a real user activation: the audio context is resumed HERE,
       inside it, whenever it is not running, so a hold on this page has sound on a phone (wakeAudio, above) */
    wakeAudio();
    // pause the featured auto-scroll while a full-cover category view is open — it was scrolling
    // invisibly underneath
    _catDepth++; stopAuto();
    root.appendChild(categoryView(cat));
    if (lookOn() && root.classList.contains('fxb-b4r')) wide(true);   // #1274: the boards' wider panel on a computer
  }
  // the one category for another, in place (the arrows, the rail). Balance the depth: openCategory re-increments, so a nav nets
  // zero (else each arrow leaks +1 and freezes the Featured auto-scroll forever)
  function switchTo(view, target) { hoverOff(); stopPreview(); view.remove(); _catDepth--; openCategory(target); }
  function wide(on) { if (FM.fxB4r && FM.fxB4r.wide) { try { FM.fxB4r.wide(!!on); } catch (e) {} } }
  // how many a category holds, as its header, its rail button and its search say: the effects in it, or the library's voices
  // (the board's "Voice 16" with one of his own beside them)
  function catCount(key) { return key === 'voice' ? (FM.audioVoices ? FM.audioVoices.all().length : 0) : FM.audioFxRegistry.byCategory(key).length; }
  function categoryView(cat) {
    const look = lookOn();
    const view = el('div', 'fxb-catview');
    view._afxbCat = cat; view.dataset.cat = cat.key;
    const closeView = () => { hoverOff(); stopPreview(); view.remove(); if (--_catDepth <= 0) { _catDepth = 0; wide(false); if (_featRow && _featRow.isConnected) startAuto(_featRow); } };
    const top = el('div', 'fxb-catview-top');
    const back = el('button', 'fxb-back', look ? null : '‹ Back');
    if (look) {
      back.appendChild(lineIcon('M14.5 5.5 8 12l6.5 6.5'));
      back.appendChild(el('span', 'afxb-back-word', 'Back'));
      back.setAttribute('aria-label', 'Back to the audio effects');
    }
    back.addEventListener('click', closeView);
    top.appendChild(back);
    const n = catCount(cat.key), title = el('div', 'fxb-catview-title', cat.label);
    title.dataset.count = String(n);   // drawn by the look only ("Voice 16", "16 voices"): the title's own words stay the name
    title.dataset.unit = (cat.key === 'voice' ? 'voice' : 'effect') + (n === 1 ? '' : 's');
    top.appendChild(title);
    if (look) {
      const x = el('button', 'afxb-catclose');
      x.type = 'button'; x.title = 'Close'; x.setAttribute('aria-label', 'Close');
      x.appendChild(lineIcon('M6.5 6.5l11 11M17.5 6.5l-11 11'));
      x.addEventListener('click', () => FM.audioFxBrowser.close());
      top.appendChild(x);
    }
    view.appendChild(top);
    const scroller = el('div', 'fxb-catview-scroll');
    if (look) { view.appendChild(railFor(cat, view)); view.appendChild(catSearch(cat, n, scroller)); }
    if (cat.key === 'voice') fillVoices(scroller);   // #966 B1: voice tiles, his own voices and the Save row
    else {
      const grid = el('div', 'fxb-grid');
      FM.audioFxRegistry.byCategory(cat.key).forEach(reg => grid.appendChild(tile(reg, null)));
      scroller.appendChild(grid);
    }
    view.appendChild(scroller);
    // Prev/next category arrows pinned under the list — page through every category in place. Wraps.
    const cats = FM.audioFxRegistry.categories();
    const ci = Math.max(0, cats.findIndex(c => c.key === cat.key));
    const prev = cats[(ci - 1 + cats.length) % cats.length];
    const next = cats[(ci + 1) % cats.length];
    const nav = el('div', 'fxb-catnav afxb-catnav');
    const mkBtn = (label, target, ahead) => {
      const b = el('button', 'fxb-back afxb-catnav-btn', look ? null : (ahead ? label + ' ›' : '‹ ' + label));   // #1282: the arrow held to its word by a no break space (#1279's rule)
      if (look) {   // #1274: the boards' drawn chevrons, before the name going back and after it going on
        const ch = FM.drawnIcon(ahead ? 'next' : 'back');   // #1300: the app's one pair of arrows (js/drawn-x.js), not two of its own nearly like them
        if (!ahead) b.appendChild(ch);
        b.appendChild(el('span', null, label));
        if (ahead) b.appendChild(ch);
      }
      b.addEventListener('click', () => switchTo(view, target));
      return b;
    };
    nav.appendChild(mkBtn(prev.label, prev, false));
    nav.appendChild(el('span', 'fxb-catnav-pos afxb-catnav-pos', (ci + 1) + '/' + cats.length));
    nav.appendChild(mkBtn(next.label, next, true));
    view.appendChild(nav);
    return view;
  }
  /* MEQ2 / MVO2 on a computer: the category rail. Every audio category with its icon in its own colour (the same drawings as
     its card), its name and its count; the open one is marked (aria-current) and a click on another opens that one in place. */
  function railFor(cur, view) {
    const nav = el('nav', 'afxb-rail');
    nav.setAttribute('aria-label', 'Audio categories');
    nav.appendChild(el('span', 'afxb-rail-lab', 'Audio'));
    FM.audioFxRegistry.categories().forEach(c => {
      const on = c.key === cur.key, b = el('button', 'afxb-rail-btn' + (on ? ' on' : ''));
      b.type = 'button'; b.dataset.cat = c.key;
      b.setAttribute('aria-current', on ? 'true' : 'false');
      const ico = el('span', 'afxb-rail-ico');
      ico.innerHTML = audioCatIcon(c.key);   // author-written glyphs (AUDIO_CAT_ICON, below)
      b.appendChild(ico);
      b.appendChild(el('span', 'afxb-rail-name', c.label));
      b.appendChild(el('span', 'afxb-rail-count', String(catCount(c.key))));
      b.addEventListener('click', () => { if (!on) switchTo(view, c); });
      nav.appendChild(b);
    });
    return nav;
  }
  /* MEQ2 / MVO2 on a computer: "Search 16 in Voice" over the category's grid. It narrows the tiles in place by the browser's one
     matcher (a name, a category, the words people search a sound by); the Save tile steps aside while a word is in it, and a
     word that finds nothing says so. What is typed only ever goes in as text. Esc empties it first, and Esc in an empty one closes
     the browser as Esc does anywhere else in it (app.js leaves a key typed in a field to the field). */
  function catSearch(cat, n, scroller) {
    const box = el('div', 'afxb-csearch');
    box.setAttribute('role', 'search');
    box.appendChild(lineIcon(['M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z', 'M16 16l4.5 4.5'], 'afxb-csearch-ico'));
    const input = el('input', 'afxb-csearch-input');
    input.type = 'search'; input.placeholder = 'Search ' + n + ' in ' + cat.label;
    input.setAttribute('aria-label', input.placeholder); input.autocomplete = 'off'; input.spellcheck = false;
    input.setAttribute('enterkeyhint', 'search');
    let t = 0;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => findIn(scroller, input.value), 80); });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (input.value) { clearTimeout(t); input.value = ''; findIn(scroller, ''); }
      else FM.audioFxBrowser.close();
    });
    box.appendChild(input);
    return box;
  }
  function findIn(scroller, raw) {
    const q = String(raw || '').trim(), m = q ? matcher(q) : null;
    scroller._afxbQuery = q;
    let shown = 0;
    scroller.querySelectorAll('.fxb-tile').forEach(t => {
      const hit = !m || !t._afxbFind || !!t._afxbFind(m);
      t.classList.toggle('afxb-nomatch', !hit);
      if (hit) shown++;
    });
    const save = scroller.querySelector(':scope > .afxb-voice-savewrap');
    if (save) save.classList.toggle('afxb-nomatch', !!m);
    let none = scroller.querySelector(':scope > .afxb-none');
    if (m && !shown) {
      if (!none) { none = el('div', 'fxb-empty afxb-none'); scroller.appendChild(none); }
      none.textContent = 'Nothing in ' + ((scroller.parentNode && scroller.parentNode._afxbCat && scroller.parentNode._afxbCat.label) || 'this category') + ' matches “' + q + '”';
    } else if (none) none.remove();
  }
  /* A change of look while a category is open draws it again in place under the look now on (the pictures, the headings, the
     rail and the search are the new look's alone), and a held preview stops (its pill is the look's). */
  window.addEventListener('fm-look', () => {
    endPress(); hoverOff(); stopPreview();
    if (!root || root.classList.contains('hidden')) return;
    root.querySelectorAll('.fxb-catview').forEach(v => { if (v._afxbCat) v.replaceWith(categoryView(v._afxbCat)); });
    if (!lookOn()) wide(false);
  });
  /* "/" (#1274; the boards draw it as a key cap on the search, a hint rule 14 takes out, and the key itself keeps working): under
     the new look, with this browser open and nothing being typed, "/" puts the caret in its search, the open category's own where
     one shows (a computer), else the panel's. Asked at the document on the way down, before app.js's own keys (on the window, on
     the way up), and never in a field, where a "/" is a character. */
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || !lookOn() || !root || root.classList.contains('hidden')) return;
    const tg = e.target, tag = tg && tg.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
    const views = root.querySelectorAll('.fxb-catview'), view = views.length ? views[views.length - 1] : null;
    const field = [view && view.querySelector('.afxb-csearch-input'), view ? null : searchInput].filter(f => f && f.getClientRects().length)[0];
    if (!field) return;
    e.preventDefault(); e.stopPropagation();
    field.focus();
  }, true);

  /* Match the label, the type id, OR the category name — so "eq", "space" or "delay" surface the whole family,
     not just effects carrying the word in their title — AND the names people give the sound (queue 986, hunt
     C13: the registry's `tags`). A tag matches while it is being typed ("karao") and when it is one of the
     words typed ("robot voice", "make it underwater"), compared on words so "8-bit" and "8 bit" are one thing.
     "While it is being typed" means from the START of one of its words: matching anywhere inside one listed
     Distortion for "low" (blOWn out), Reverb for "the" (caTHEdral) and Stereo Width for "no" (mONO).
     ONE rule for effects and voices (#966 B1): a voice matches by its name, by the Voice category's name ("voice"
     lists them all, as "space" lists Space / Stereo) and by its own tags, read exactly as an effect's are. */
  const words = s => ' ' + String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  function matcher(q) {
    const needle = String(q).toLowerCase(), qw = words(q), qTrim = qw.trim();
    const catLabel = {};
    (FM.audioFxRegistry.categories() || []).forEach(c => { catLabel[c.key] = (c.label || '').toLowerCase(); });
    const tagHit = tags => !!qTrim && (tags || []).some(tag => {
      const tw = words(tag);
      return tw.indexOf(' ' + qTrim) >= 0 || qw.indexOf(tw) >= 0;
    });
    return {
      effect: r => r.label.toLowerCase().indexOf(needle) >= 0 ||
        (r.type || '').toLowerCase().indexOf(needle) >= 0 ||
        (catLabel[r.category] || '').indexOf(needle) >= 0 ||
        tagHit(r.tags),
      voice: v => v.name.toLowerCase().indexOf(needle) >= 0 || (catLabel.voice || '').indexOf(needle) >= 0 || tagHit(v.tags),
    };
  }
  function voicesMatching(q) { const m = matcher(q); return voiceOrder().filter(m.voice); }

  function buildSearchResults(q) {
    const m = matcher(q), out = document.createDocumentFragment();
    const grid = el('div', 'fxb-grid fxb-search-grid');
    FM.audioFxRegistry.all().filter(m.effect).forEach(reg => grid.appendChild(tile(reg, null)));
    /* Voices that match get their own row ABOVE the effects (#966 B1), in a grid of their own: a voice is a stack, not an
       effect, and .fxb-search-grid keeps meaning exactly what it meant (queue 986 C13 counts its tiles). */
    const vs = voicesMatching(q);
    if (vs.length) {
      out.appendChild(el('div', 'fxb-sec-title afxb-voice-title', 'Voices'));
      const vg = el('div', 'fxb-grid afxb-voice-grid afxb-voice-found');
      vs.forEach(v => vg.appendChild(voiceTile(v, null)));
      out.appendChild(vg);
      if (grid.children.length) out.appendChild(el('div', 'fxb-sec-title afxb-voice-title', 'Effects'));
    }
    if (!grid.children.length && !vs.length) grid.appendChild(el('div', 'fxb-empty', 'No audio effects match “' + q + '”'));
    if (grid.children.length) out.appendChild(grid);
    return out;
  }

  // The other half of the queue-45 switch — same control, same position, pointing back at the visual
  // browser. Its own side is greyed on a SONG's browser only in the sense that Effects (visual) is:
  // a 0×0 layer has no picture, so FM.fxModeToggle greys the visual half and this stays put.
  function modeToggle() {
    if (!FM.fxModeToggle || !_layer) return null;
    /* Same fix as the visual browser's (queue 317), and it had the same defect for the same reason:
       no key, so pressing FILTERS from here opened the visual effects grid. Two overlays written
       against a two-state toggle, both left behind when the third state arrived. */
    return FM.fxModeToggle(_layer, 'audio', (key) => {
      const layer = _layer;
      if (key === 'audio') return;
      FM.audioFxBrowser.close();
      if (key === 'visual') { if (FM.fxBrowser) FM.fxBrowser.open(layer); return; }
      if (key === 'filters' && FM.fxBrowser && FM.fxBrowser.hasFilters(layer)) { FM.fxBrowser.open(layer, { side: 'filters' }); return; }   // #1299: under the new look, the effects browser's own Filters side
      if (FM.inspector && FM.inspector.openFxTab) FM.inspector.openFxTab(key);
    });
  }

  let _featRow = null, _catDepth = 0;
  function rebuild() {
    FM._fxRow.empty(scrollEl); FM._fxRow.rides(root);
    /* The switch stands in the row of the X and the magnifier, as it does on the other two sides (queues 481 and 584, js/fx-browser.js rebuild): it was left in the list
       here, a row of its own under theirs, so it jumped down a row when he pressed Audio. */
    const tg = modeToggle(), row = root.querySelector('.fxb-top'), old = row && row.querySelector('.fxmode'); if (old) old.remove();
    if (tg) row.insertBefore(tg, row.querySelector('.fxb-search-btn'));
    const q = (searchInput.value || '').trim();
    if (q) { scrollEl.appendChild(buildSearchResults(q)); stopAuto(); return; }
    const feat = buildFeatured();
    scrollEl.appendChild(feat.sec);
    scrollEl.appendChild(buildPaged(rerenderPaged));   // star toggles do a LIGHT paged rerender, not a full rebuild
    scrollEl.appendChild(buildCategories());
    _featRow = feat.row;
    if (!_catDepth) startAuto(feat.row);
  }
  // Toggling a ★ only needs the Recents/Favourites section rebuilt — a full rebuild() resets the pager to
  // page 1 AND restarts the featured carousel from the left. Replace just that section, keep the page.
  function rerenderPaged() {
    const oldPager = scrollEl.querySelector('.fxb-pager');
    const oldSec = oldPager && oldPager.closest('.fxb-section');
    if (!oldSec) { rebuild(); return; }
    const pageIdx = Math.round(oldPager.scrollLeft / Math.max(1, oldPager.clientWidth));
    const fresh = buildPaged(rerenderPaged);
    oldSec.replaceWith(fresh);
    const np = fresh.querySelector('.fxb-pager');
    if (np && pageIdx > 0) np.scrollLeft = pageIdx * np.clientWidth;
  }

  function perfNow() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function stopAuto() { if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; } }
  function startAuto(row) {
    stopAuto();
    if (row) row._autoFrom = perfNow();   // on show from now: it stands on its first card a moment, as the effects strip does (#1346)
    autoTimer = setInterval(() => {
      if (!row || !row.isConnected) { stopAuto(); return; }
      if (row._autoWaits ? row._autoWaits() : perfNow() < autoPauseUntil) return;   // the effects strip's rule, a resting mouse included (#1346)
      const max = row.scrollWidth - row.clientWidth;
      if (max <= 2) return;
      if (row.scrollLeft >= max - 0.5) return;   // reached the end → STOP here (hit the wall, no loop-back)
      row.scrollLeft = Math.min(max, row.scrollLeft + 1.2);
      row._autoLeft = row.scrollLeft;   // queue 931: the strip's own scroll is not his
    }, 30);
  }

  FM.audioFxBrowser = {
    isFav: isFav, toggleFav: toggleFav,   // so an applied audio effect's ⋯ menu can favourite it too (#62)
    addVoice: addVoice,   // #966 B1: the path a Voice tile takes — addVoice(id, layer?)
    // suite seams (#966 B1): the voices a search shows, and the tiles the Voice category draws, in their order — read from
    // the same functions the sheet draws with, so a test of these is a test of what is on screen
    _voicesMatching: function (q) { return voicesMatching(String(q == null ? '' : q).trim()).map(v => v.id); },
    _voiceTiles: function () { return voiceOrder().map(v => ({ id: v.id, name: v.name, mine: v.mine })); },
    /* #1255 IU2 RECENTS IN REACH: under the new look the inspector's audio Effects page shows this browser's recent effects
       under Add Audio Effect while the clip has none. It asks THIS file for them (as drawn here, newest first), for each one's
       picture (the browser's own tile drawing) and to add one by the one add path (addEffect), so nothing is written twice. */
    recents: function () { return readList(RECENTS_KEY); },
    thumbFor: function (id) { const reg = FM.audioFxRegistry.get(id); return reg ? thumb(reg) : null; },
    addTo: function (layer, id) { if (!layer || !id) return false; _layer = layer; return addEffect(id); },
    // suite seams (#1274): what is playing now ({ name, ids, layer, by: 'hold' or 'hover' }) or null; and how long a press must be
    // held and a mouse must rest. A tile's picture is the kit's: FM.fxThumbs._pics(), _picDrawNow and the canvas's own _fxPic say
    // which one and what it draws.
    _previewing: function () { return _pv ? { name: _pv.name, ids: _pv.ids.slice(), layer: _pv.layer.id, by: _pv.by } : null; },
    _holdMs: HOLD_MS,
    _hoverMs: HOVER_MS,
    init: function () {
      root = document.getElementById('afx-browser'); if (!root) return;
      scrollEl = root.querySelector('.fxb-scroll');
      searchInput = root.querySelector('.fxb-search-input');
      root.querySelector('.fxb-close').addEventListener('click', () => FM.audioFxBrowser.close());
      // Click the backdrop (outside the centred panel, on PC) → close. The panel's own clicks land inside
      // .fxb-top / .fxb-scroll, so only a hit on the root backdrop itself closes.
      root.addEventListener('pointerdown', (e) => { if (e.target === root) FM.audioFxBrowser.close(); });
      const searchBtn = root.querySelector('.fxb-search-btn');
      searchBtn.addEventListener('click', () => { searchInput.classList.toggle('hidden'); FM._fxRow.rides(root); if (!searchInput.classList.contains('hidden')) searchInput.focus(); else { searchInput.value = ''; rebuild(); } });
      searchInput.addEventListener('input', () => { clearTimeout(_searchDebounce); _searchDebounce = setTimeout(rebuild, 120); });
      /* #1274: under the new look Esc in the search (where "/" puts the caret) empties it first and then closes the browser, as Esc
         does anywhere else in it; app.js leaves a key typed in a field to the field. With the look off it is today's field. */
      searchInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !lookOn()) return;
        e.preventDefault(); e.stopPropagation();
        if (searchInput.value) { clearTimeout(_searchDebounce); searchInput.value = ''; rebuild(); }
        else FM.audioFxBrowser.close();
      });
    },
    open: function (layer) {
      if (!root) FM.audioFxBrowser.init();
      if (!root) return;
      _layer = layer || (FM.scene && FM.layerById(FM.scene, FM.scene.selectedId));
      if (!_layer) { if (FM.toast) FM.toast('Select a clip first', 1400); return; }
      // "Has sound" is a decoded track now, not the layer type (queue 45) — a silent screen recording
      // is a video with nothing to process. Unknown (not probed yet) still opens: see FM.hasAudioTrack.
      if (FM.fxAudioSideOk ? !FM.fxAudioSideOk(_layer) : _layer.type !== 'video') { if (FM.toast) FM.toast('Audio effects only work on a clip with sound', 2000); return; }
      searchInput.value = ''; searchInput.classList.add('hidden');
      /* The sheet, on a phone (queue 300). His words: "Audio effects menu still opens full screen" —
         and "still" is the whole report. Queue 277 turned the VISUAL browser into a sheet that stops
         at the canvas so you can see the clip you are working on; this one, a sibling overlay with the
         same markup, was not converted with it. FM.fxSheet is that geometry, so both are now the same
         thing rather than two things that happen to match. */
      FM.fxSheet(root);
      root._fxExit = () => FM.audioFxBrowser.close();   // queue 810: this browser's own way out, for FM.fxSheetExit
      root.classList.remove('hidden');
      /* #1274: under the new look a held tile plays sound, from a timer; the tap that opened the browser is the gesture that may
         start the audio context, so it is made (or woken) here. With the look off nothing here plays, and nothing is made. */
      if (lookOn()) { try { if (FM.audioCtx) FM.audioCtx(); } catch (e) {} }
      rebuild(); FM._fxRow.back(root);
    },
    close: function () { if (!root) return; endPress(); hoverOff(); stopPreview(); stopAuto(); root.classList.add('hidden'); FM.fxSheet(root, false); root.querySelectorAll('.fxb-catview').forEach(v => v.remove()); _catDepth = 0; },   // belt-and-braces: a leaked depth must never survive close/reopen; a held preview never outlives the browser (#1274)
  };
  wireHold();   // #1274: from the start, so the inspector's recent audio tiles (IU2) hold to hear before this browser was ever opened
})(window.FM);
