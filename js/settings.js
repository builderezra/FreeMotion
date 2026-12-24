/* FreeMotion — app settings (the home-screen cog).
 * A small persisted preferences store plus the slide-in panel that edits it. Everything here is
 * app-wide and survives across projects; per-project things (canvas size, fps, background) live in
 * Canvas settings instead.
 *
 * Only the preferences that mean something in a local, browser-based editor are here — there's no
 * account, no analytics and no socials to link, so those rows from other editors are simply absent.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const KEY = 'fm.settings';
  const DEFAULTS = {
    sort: 'date',            // home list order: 'date' (recently edited) | 'name' (A–Z)
    theme: 'glass',          // the only look there is now — the Classic option went in queue 178
    demoMode: false,         // hide personal media previews + filenames (for screen recordings)
    showTouches: false,      // draw a ripple where you tap, so a recording shows what you pressed
    systemFonts: true,       // include the built-in font list in the text font picker
    layerDuration: 5,        // seconds given to a newly added photo / text / shape / drawing
    /* 'random' (a fresh vivid hue per shape, which is what the app has always done) or a '#rrggbb'
     * every new shape starts in. Queue 142 — Ezra: "make a setting to change the default colour of
     * shapes when you import them. Applied to every shape."
     * Read at CREATION only, by FM.defaultShapeFill(). A shape arriving from a saved project, a
     * template, an element or an import carries its own fill and is never touched — recolouring
     * someone's saved element to your preference would be wrong, and is the one exemption this
     * setting has to make. */
    shapeColor: 'random',
    /* THE WHITE HOME SCREEN (queue 615). Ezra: "I wanna try a white background for the home menu…
     * make sure there's a way to switch back incase".
     * ⚠️ THE ESCAPE HATCH IS A SETTING, NOT A NOTE, because he asked for one and because he cannot
     * edit code — a flag only Claude can flip is not "a way to switch back" for him. Default OFF: he
     * said "I wanna TRY", which is not a decision, so the app he opens tomorrow is the app he knows
     * until he says otherwise. */
    /* ⚠️ DEFAULT FLIPPED TO ON at v13.62 (queue 639). He asked to SEE it — *"I just wanna see how it
     * looks as soon as possible because that's important to me"* — and a look that is off by default
     * is a look he has to go and find. The switch below turns the whole thing off in one tap, which is
     * still the escape hatch he asked for in #615; what changed is which side it starts on. */
    homeLight: true,
    playbackQuality: 'auto', // 'auto' adapts to the machine | 'smooth' pins it low | 'detail' never drops
    /* ONE desktop layout (queue 249). Ezra: "I just want two layouts not three."
     * There were three in practice — phone, studio, and classic — because classic was the DEFAULT and
     * the choice lives in each browser's own storage. His laptop had studio saved from when we built
     * it; his ultrawide, a different machine, still had the classic default; and a phone held sideways
     * is over 700px so it took the desktop path and got classic too. Exactly the "amalgamation of the
     * old one" he described.
     * Studio is the one he asked me to build, so studio is the one that stays. */
    layout: 'studio',
                             // the timeline. Desktop only: the CSS is gated behind (min-width: 701px), so a
                             // phone keeps its sheet layout whatever this says.
    /* ⚠️ OFF, AND OFF IS A PROMISE (queue 921 S3, spec §19.8 / §23). With this false there is no
       collaboration DOM in the page but the doors #967 batch 2 allows (Home's worded Join — the phone's person+ on the
       video was the other until #1243 G9 removed it; no network, no listeners; COLLAB-DESIGN.md §23) — no card — and nothing in
       js/collab-*.js runs beyond defining its namespace. It is the switch the whole feature hangs off,
       so it started where a solo user cannot feel it. The three sibling keys §4.2 lists —
       collabCursors, collabSelections, collabCodesOnly — arrive with the stages that READ them (S5
       presence, S6 the relay); a preference row that changes nothing is worse than no row.
       🔓 ON BY DEFAULT SINCE 11 OCT (#921 clause 19). Ezra tried it between his own phone and computer: "Friends thing
       worked" — and #921 always said that is when the Labs gate comes off "so it is part of the app". The switch stays
       as a real OFF, and on still opens nothing: no socket, no listener, nothing sent until he shares or joins
       (collab-signal.js: "NOTHING HERE RUNS UNTIL A SESSION ASKS FOR IT"). A device that saved a choice keeps it. */
    collabLabs: true,
    /* S5 (§18.3, §19.8): whether the other people's pointers and taps, and their selections, are drawn
       on THIS device. Local preferences — nothing travels — and on by default, because seeing where the
       others are is the point of the feature. Each hides only its own half. */
    collabCursors: true,
    collabSelections: true,
    /* S6 (§2 D3, §14.4, §19.8): Codes only. On, and nothing on this device ever opens a socket to the
       free relay or asks a STUN server for its address — joining is by swapping connection codes, the
       fully serverless path. Off by default because the relay is what makes "tap a link and you're in"
       and the automatic reconnect work (D3 / Q1: "yes by default, with Codes only always available"). */
    collabCodesOnly: false,
    /* QUEUE 1084: on a phone, the Add menu on an empty project grows out of where you tapped (a circle, 260 ms) instead of
       swinging up from the bottom. His words: "just have a toggle switch to change the two modes in the settings" — the
       old slide-up stays one tap away. It was OFF by default until he had seen it (#545; the frames went to him with v17.59).
       ON since his 21 Oct words, "im pretty fine with ur choices then correcting later if i think its bad": the review page's
       recommended answer (on, the row stretch at 300 ms) ships, and he corrects it there or with this switch. Read live by
       js/mobile.js when the menu opens; a local look, nothing about it travels or is saved in a project. In load()'s
       whitelist below, or it would be the #688 bug again. */
    addMenuGrow: true,
    /* #1255 clause 4 (REOPENED 21 Nov), SHARP TOP. His words: "some fade overlapping the buttons is still there", then on v18.48
       "Fade still there". iOS 26 blurs the top of the screen down to about 34 pt below the clock's area, over the letters of every
       top bar, and a page cannot switch that off; on, every top bar's letters and buttons start below it (styles.css, SHARP TOP).
       It moves the buttons he asked to keep "where they are" (queue 920: "I like B but I don't want the buttons lower"), so it is a
       switch, OFF by default: the builder's own note on the reopen says nothing becomes the default before he has compared it on his
       own phone (the Top of the screen test, Settings, Reports). The row shows only where the blur exists (an iPhone Home Screen app
       on iOS 26, index.html's sharp-top script decides). Read before the first paint by that script straight from this key (only a
       saved true turns it on), and in load()'s whitelist below (the #688 bug). */
    sharpTop: false,
    /* THE NEW LOOK, AS A PREVIEW (#1255; his READY of 24 Nov). '' is today's look, the default: nothing of the new look is even
       fetched. 'cutline' is the new dark, 'light' the new light. index.html's new-look script reads this key before the first
       paint, as its sharp-top script reads sharpTop; load() takes it on a line of its own below (the #688 bug). */
    newLook: '',
    /* THE SETTINGS' OWN REVISION (#1084, the pre-ship review's refuter, 22 Oct). save() writes the whole state, so every phone that
       saved ANY setting between v17.59 and v17.91 stores addMenuGrow false — the old default, not a choice he made. load() takes a
       saved addMenuGrow only from a blob that carries this revision, so the ON default reaches those phones, and every choice made
       from here on (saved with the revision) is kept. */
    settingsRev: 2,
    /* SIMPLE 2.7 (#1122 clause 2, his pick A): More transition controls. His sheet showed the ◇ and None · Crossfade · Dip to black ·
       Dip to white; the row's Length and On every cut, and Turn into a transition on a hand-made crossfade (with its ◇), are looks he
       has not seen. They were built OFF (#545); since his 21 Oct words, "im pretty fine with ur choices then correcting later if i think
       its bad", the recommended answer ships ON and the review page keeps the question for his correction. Read live by js/spine.js
       (FM.spine.trExtras); its row shows only while the Simple editor is on screen, so Full's Settings is exactly as before. Read by
       load() on its own line below, or it would be the #688 bug again. */
    simpleTransitionExtras: true,
  };
  const DURATIONS = [0.5, 1, 2, 3, 5, 10, 15];

  let state = Object.assign({}, DEFAULTS);
  const listeners = [];

  function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    state = Object.assign({}, DEFAULTS);
    if (saved && typeof saved === 'object') {
      // validate every field — this is hand-editable storage, and layerDuration feeds layer maths
      if (saved.sort === 'name' || saved.sort === 'date') state.sort = saved.sort;
      // A stored 'classic' from before queue 178 is ignored rather than honoured: the option is gone,
      // and a saved value is the one way someone could still be looking at a look with no way back.
      if (['auto', 'smooth', 'detail'].indexOf(saved.playbackQuality) >= 0) state.playbackQuality = saved.playbackQuality;
      /* `layout` is not read from saved settings any more (queue 293). Queue 249 removed the switch and
       * migrated every saved 'classic' to 'studio'; 293 deleted the Classic CSS itself, so there is one
       * layout and nothing left for a stored value to select. An old settings blob still carrying
       * layout:'classic' is simply ignored rather than migrated, because there is no longer a second
       * thing it could mean. */
      /* `homeLight` IS IN THIS LIST NOW, AND ITS ABSENCE WAS THE WHOLE OF #688 (Ezra: "make it actually
         remember cause currently it forgets"). save() serialises the entire state object, so the value
         was written to localStorage perfectly — and load() restores booleans through this EXPLICIT
         WHITELIST, which nobody extended when the setting was added. So it was stored and never read
         back, and reset to DEFAULTS.homeLight on every single launch.
         MEASURED before and after: set it to dark, and localStorage held `"homeLight":false` while
         FM.settings.get('homeLight') came back `true` on the next load, with data-home="light".
         ⚠️ The splash in index.html reads the SAME key straight from localStorage, before this file
         exists — so it honoured the choice correctly and then this file overrode it a moment later.
         The dark intro followed by a light home screen was the two halves disagreeing, not two bugs. */
      /* ⚠️ …AND `collabLabs` WAS MISSING FROM IT TOO — the #688 bug again (queue 921 S5). The Labs switch
         was saved on every flip and reset to off on every launch, so the collaboration feature switched
         itself off each time the app was opened; S3's test only asked whether the key EXISTED. The two
         S5 display switches join it here rather than repeating the mistake. */
      /* …and `collabCodesOnly` (S6) with them, the same day it was added — a privacy switch that reset to
         OFF on every launch would be the #688 bug with a worse consequence than a colour. */
      ['demoMode', 'showTouches', 'systemFonts', 'homeLight', 'collabLabs', 'collabCursors', 'collabSelections', 'collabCodesOnly', 'addMenuGrow'].forEach(k => { if (typeof saved[k] === 'boolean') state[k] = saved[k]; });   // addMenuGrow: queue 1084
      if (typeof saved.simpleTransitionExtras === 'boolean') state.simpleTransitionExtras = saved.simpleTransitionExtras;   /* Simple 2.7 (#1122): its own line, so the whitelist above stays Full's */
      if (typeof saved.sharpTop === 'boolean') state.sharpTop = saved.sharpTop;   // #1255 clause 4: Sharp top buttons
      if (saved.newLook === 'cutline' || saved.newLook === 'light') state.newLook = saved.newLook;   // #1255: the new look's preview (anything else is today's look)
      const d = +saved.layerDuration;
      if (isFinite(d) && d > 0 && d <= 60) state.layerDuration = d;
      if (!(saved.settingsRev >= 2)) state.addMenuGrow = DEFAULTS.addMenuGrow;   // #1084: an older blob's addMenuGrow is the old default, not his choice (settingsRev)
      // hand-editable storage, and this string is handed straight to a canvas fillStyle
      if (saved.shapeColor === 'random' || /^#[0-9a-f]{6}$/i.test(String(saved.shapeColor || ''))) {
        state.shapeColor = saved.shapeColor === 'random' ? 'random' : String(saved.shapeColor).toLowerCase();
      }
    }
    return state;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

  // Everything that reacts to a setting reads it through here, so a change is applied in one place.
  function apply() {
    /* theme-glass.css is scoped entirely to html[data-theme="glass"], which is why this attribute has
       to be SET rather than assumed — with it absent the app falls back to the bare stylesheet, which
       is exactly the Classic look queue 178 removed. Ezra: "Get rid of the classic theme option." */
    document.documentElement.setAttribute('data-theme', 'glass');
    document.body.classList.toggle('demo-mode', !!state.demoMode);
    /* ⚠️ ON THE ROOT, NOT ON #home-screen (queue 615). The home screen is torn down and rebuilt, and
       the splash sits OUTSIDE it — an attribute on the element would be lost on every rebuild and
       could never reach anything painted before home exists. One attribute on <html> is also what
       makes reverting one line of CSS scoping rather than a hunt. */
    document.documentElement.setAttribute('data-home', state.homeLight ? 'light' : 'dark');
    /* The `layout-studio` class is GONE (queue 293). It marked one of two desktop layouts; the other has
       been deleted from the stylesheet, so the class selected nothing and applying it said something
       about the app that was no longer true. Verified before removing it: with the Classic rules gone,
       #app and all four regions measure identically with and without the class. */
    touchRipples(state.showTouches);
    /* #1255 clause 4: html.fm-sharp follows the switch (index.html's sharp-top script set it at launch, before the first paint) */
    if (FM.sharpTop && FM.sharpTop.apply) { try { FM.sharpTop.apply(); } catch (e) {} }
    /* #1255, the new look's preview: html[data-ui], that look's Home (it replaces what the line above just set: the new dark
       brings a dark Home and the new light a light one) and its stylesheet follow the choice. index.html's new-look script
       did the same at launch, before the first paint; with the preview off it takes data-ui away and touches nothing else. */
    if (FM.newLook && FM.newLook.apply) { try { FM.newLook.apply(); } catch (e) {} }
    /* queue 921 S3: the Labs switch owns every piece of collaboration DOM there is, so it is applied
       here — the one place that runs at boot AND on every change — rather than from the row that flips
       it. `syncLabs` builds nothing but the two doors when the switch is off, and ENDS a live session if it goes off
       while one is running (a connection behind a hidden UI is worse than no switch). */
    if (FM.collab && FM.collab.ui) { try { FM.collab.ui.syncLabs(); } catch (e) {} }
    listeners.forEach(fn => { try { fn(state); } catch (e) {} });
  }

  /* ---------- Show touches: a ripple under the pointer, for screen recordings ---------------- */
  let rippleBound = false;
  function onPointerDown(e) {
    const r = document.createElement('div');
    r.className = 'touch-ripple';
    r.style.left = e.clientX + 'px';
    r.style.top = e.clientY + 'px';
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 620);   // outlives the 600ms animation
  }
  function touchRipples(on) {
    if (on && !rippleBound) { document.addEventListener('pointerdown', onPointerDown, true); rippleBound = true; }
    else if (!on && rippleBound) { document.removeEventListener('pointerdown', onPointerDown, true); rippleBound = false; }
  }

  /* ---------- the panel ---------------------------------------------------------------------- */
  function el(tag, cls, text) {
    const d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }
  function group(...kids) { const g = el('div', 'set-group'); kids.forEach(k => k && g.appendChild(k)); return g; }

  // A switch whose state is READ back from wherever it really lives, and whose press is handed to
  // whoever really owns it. A stored preference is just the case where both are this module (see
  // toggleRow); the project toggles below own theirs in app.js and timeline.js, and are never copied.
  function switchRow(label, hint, get, toggle) {
    const row = el('div', 'set-row');
    const txt = el('div', 'set-rowtext');
    txt.appendChild(el('div', 'set-label', label));
    if (hint) txt.appendChild(el('div', 'set-hint', hint));
    const sw = el('button', 'set-switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    const sync = () => { const on = !!get(); sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on ? 'true' : 'false'); };
    row._fmSync = sync;   // #1383 (2): a row that shares its setting with another re-reads it when the other changes it
    sw.setAttribute('aria-label', label);
    sw.appendChild(el('span', 'set-knob'));
    /* A press may be answered later (#967: turning Live collaboration off asks first) — the switch follows the answer. */
    sw.addEventListener('click', () => { const r = toggle(); sync(); if (r && typeof r.then === 'function') r.then(sync, sync); });
    sync();
    row.appendChild(txt); row.appendChild(sw);
    return row;
  }

  function toggleRow(label, hint, key) {
    return switchRow(label, hint, () => state[key], () => { state[key] = !state[key]; save(); apply(); });
  }

  function segmentRow(label, key, options, after) {
    const row = el('div', 'set-row');
    row.appendChild(el('div', 'set-label', label));
    const seg = el('div', 'set-seg');
    options.forEach(o => {
      const b = el('button', 'set-segbtn' + (state[key] === o.value ? ' on' : ''), o.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', state[key] === o.value ? 'true' : 'false');
      b.addEventListener('click', () => {
        state[key] = o.value; save();
        seg.querySelectorAll('.set-segbtn').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        apply();
        if (after) after();
      });
      seg.appendChild(b);
    });
    /* #1383 (2): re-read the setting, for a row that shares it (Toggle dark mode writes newLook under the look) */
    row._fmSync = () => seg.querySelectorAll('.set-segbtn').forEach((x, i) => { const on = state[key] === options[i].value; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    row.appendChild(seg);
    return row;
  }

  // A row whose control is a button that DOES something, rather than storing a preference. Added so
  // the home screen's ⋯ menu could be emptied into here (Ezra: "Put the options that show up in the
  // three dots that are in the home menu specifically inside the menus settings cog menu") — a
  // two-item overflow menu next to a settings cog was two front doors to the same cupboard.
  // `tone` marks a destructive one red (Reset project) so it never reads as one more neutral button
  // in a column of them — the same warning the ⋯ menu's `danger` flag used to carry.
  /* ONE BACKUP, TWO DOORS (queue 920, 24 Sep): the Settings row below, and the note an install from before the status-bar fix
     shows on Home (js/statusbar.js), whose first step is "back up". The handler was inline in the row; lifted out unchanged so
     both run the identical code, rather than a second copy of the "say what is not in it" rules. */
  FM.backupEverything = async function () {
    if (!FM.storage || !FM.storage.backupAll) return null;
    /* actionRow closes the panel before it runs the handler, so progress has to live in a toast
       rather than on the button. A library of videos takes a few seconds and silence in that gap
       reads as "nothing happened", which is how people tap a thing twice. */
    if (FM.toast) FM.toast('Packing up your projects…', 4000);
    let r = null;
    try {
      r = await FM.storage.backupAll(null);
    } catch (e) { r = { ok: false, reason: 'The backup could not be written.' }; }
    if (!r || !r.ok) { if (FM.toast) FM.toast((r && r.reason) || 'The backup could not be written.', 6000); return; }
    /* ⚠️ SAY WHAT IS NOT IN IT, EVERY TIME. A backup that quietly leaves a clip out is worse
       than no backup, because he would trust it and find out when it mattered. */
    const miss = (r.notIncluded && r.notIncluded.media) || [];
    const missingFonts = (r.notIncluded && r.notIncluded.fonts) || [];
    const mb = Math.round((r.bytes || 0) / 1048576);
    /* queue 915 clause 8: drafts are counted as what they are, not as projects he would go looking for */
    const nd = r.drafts || 0, np = r.count - nd;
    let msg = 'Backed up ' + np + (np === 1 ? ' project' : ' projects') + (nd ? ' and ' + nd + (nd === 1 ? ' draft' : ' drafts') : '') + ' (' + (mb >= 1 ? mb + ' MB' : 'under 1 MB') + ').';
    const left = FM.storage._backupLeftOut(r);   // whole projects first: what he would miss most (#1233 review)
    if (left) msg += ' ' + left;
    /* queue 915 phase A: a clip with NO footage stored is listed too (`missing`), and it is not "too big" —
       "Clip (0 MB) was too big" would be a second lie on top of the blank. Two sentences, each true. */
    const big = miss.filter(m => !m.missing), gone = miss.filter(m => m.missing);
    if (big.length) {
      const names = big.slice(0, 3).map(m => m.file + ' (' + m.mb + ' MB)').join(', ');
      msg += ' ' + big.length + (big.length === 1 ? ' clip was' : ' clips were') + ' too big to include: ' + names + (big.length > 3 ? ' and more' : '') + '.';
    }
    if (gone.length) {
      const names = gone.slice(0, 3).map(m => m.file + ' in ' + m.project).join(', ');
      msg += ' ' + gone.length + (gone.length === 1 ? ' clip has' : ' clips have') + ' no footage stored on this device, so the file has none either: ' + names + (gone.length > 3 ? ' and more' : '') + '.';
    }
    if (missingFonts.length) {
      const names = missingFonts.slice(0, 3).map(f => f.name + ' in ' + f.project).join(', ');
      msg += ' ' + missingFonts.length + (missingFonts.length === 1 ? ' custom font is' : ' custom fonts are') + ' not in this backup: ' + names + (missingFonts.length > 3 ? ' and more' : '') + '. Text may use a fallback after restore.';
    }
    if (miss.length || missingFonts.length || left) msg += ' Everything else is in the file.';
    if (FM.toast) FM.toast(msg, miss.length || missingFonts.length || left ? 12000 : 6000);
    return r;
  };
  /* A LABS ROW OPENS ITS CARD ON TOP OF SETTINGS, AND CLOSING THE CARD COMES BACK HERE (queue 933). Ezra: "every time I
     test something out, like one of the options and then click out, it just like completely closes the settings. So you
     have to reopen the settings and go all the way to the bottom, which is very frustrating." actionRow shuts the panel
     first because its other rows hand him the app (a backup, a sample); the collaboration cards are the opposite — each
     is a question about THIS section, and their scrim already sits above Settings' (222 over 220), so a click out lands
     on the card's scrim and closes only the card. Settings never moved, so it is exactly where he left it, scrolled to
     Labs. Two things still follow the card: a JOIN that succeeds takes him into the project, so Settings gets out of the
     way then; and anything the card changed (his name) is re-read into the row. */
  function stayRow(label, hint, btnLabel, fn, after) {
    const row = el('div', 'set-row');
    const txt = el('div', 'set-rowtext');
    txt.appendChild(el('div', 'set-label', label));
    const h = hint ? el('div', 'set-hint', hint) : null;
    if (h) txt.appendChild(h);
    const b = el('button', 'set-action', btnLabel);
    b.type = 'button';
    b.addEventListener('click', () => {
      const wasLive = !!(FM.collab && FM.collab.active);
      let seen = false;
      const mo = new MutationObserver(() => {
        const up = document.body.classList.contains('collab-card-open');
        if (up) { seen = true; return; }
        if (!seen) return;                       // the class toggling on its way UP, not the card closing
        mo.disconnect();
        if (!wasLive && FM.collab && FM.collab.active) { FM.settings.close({ handBack: false }); return; }
        if (after) after(h);
      });
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      seen = document.body.classList.contains('collab-card-open');
      fn();
      if (document.body.classList.contains('collab-card-open')) seen = true;
    });
    row.appendChild(txt); row.appendChild(b);
    return row;
  }
  function actionRow(label, hint, btnLabel, fn, tone, keepOpen) {   // keepOpen (#1385 KB1): what it opens stands over Settings
    const row = el('div', 'set-row');
    const txt = el('div', 'set-rowtext');
    txt.appendChild(el('div', 'set-label', label));
    if (hint) txt.appendChild(el('div', 'set-hint', hint));
    const b = el('button', 'set-action' + (tone ? ' ' + tone : ''), btnLabel);
    b.type = 'button';
    b.addEventListener('click', () => { if (!keepOpen) FM.settings.close({ handBack: false }); fn(); });
    row.appendChild(txt); row.appendChild(b);
    return row;
  }

  function hintRow(text) {
    const row = el('div', 'set-row');
    row.appendChild(el('div', 'set-hint', text));
    return row;
  }

  // A row that FORGETS something, and stays put while it does. Deliberately not actionRow:
  //   · actionRow shuts the panel before it runs, which is right for anything whose result is on the
  //     screen behind (Trim, Save…, Reset). Here the result IS this row — the count in the hint is the
  //     whole confirmation — so closing would hide the only feedback there is.
  //   · clearing songs is usually followed by clearing clips. Re-opening Settings between the two
  //     would be a silly thing to make someone do.
  // Disabled at zero rather than hidden: a row that disappears once it is empty is a row you cannot
  // find again to check, and "Songs — nothing remembered yet" is itself the answer to "is it clear?".
  function clearRow(label, describe, count, doClear) {
    const row = el('div', 'set-row');
    const txt = el('div', 'set-rowtext');
    txt.appendChild(el('div', 'set-label', label));
    const hint = el('div', 'set-hint');
    txt.appendChild(hint);
    const b = el('button', 'set-action danger', 'Clear');
    b.type = 'button';
    b.setAttribute('aria-label', 'Clear ' + label.toLowerCase());
    const sync = () => {
      const n = count();
      hint.textContent = describe(n);
      b.disabled = !n;
    };
    b.addEventListener('click', async () => {
      const n = count();
      // No FM.toast here on purpose: #toast sits at z-index 60 and .set-scrim at 220, so a toast
      // raised from this panel would be painted behind it and never seen.
      // FM.ask (js/ask.js, queue 919), not the browser's confirm(): Settings opens from Home, and the
      // grey box ignored the light look. It sits above this panel and eats its Escape while it is up.
      if (!n || !await FM.ask({ title: 'Clear ' + label.toLowerCase(), message: describe(n) + '\n\nForget them? Projects already using a file keep it. This only clears the list.', ok: 'Clear', danger: true })) return;
      doClear();
      sync();
      // #1255 SET2: the press's own repaint of the index (ixBuild's box listener) ran before the ask was answered, so the row
      // says when it has cleared and the Import history count beside the page is read again. Nothing else listens for it.
      row.dispatchEvent(new Event('change', { bubbles: true }));
    });
    sync();
    row.appendChild(txt); row.appendChild(b);
    return row;
  }

  function selectRow(label, hint, key, values, fmt) {
    const row = el('div', 'set-row');
    const txt = el('div', 'set-rowtext');
    txt.appendChild(el('div', 'set-label', label));
    if (hint) txt.appendChild(el('div', 'set-hint', hint));
    const sel = el('select', 'set-select');
    sel.setAttribute('aria-label', label);
    values.forEach(v => { const o = document.createElement('option'); o.value = String(v); o.textContent = fmt(v); if (v === state[key]) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', () => { state[key] = +sel.value; save(); apply(); });
    row.appendChild(txt); row.appendChild(sel);
    return row;
  }

  /* Default shape colour (queue 142). Two states, not one, which is why this is not a plain colour
   * input: 'random' is a real choice and the app's long-standing behaviour, so it needs somewhere to
   * live and a way back to it. The swatch shows the current answer — a solid fill, or a spectrum when
   * it is random — and the Random button doubles as the reset. */
  function shapeColorRow() {
    const row = el('div', 'set-row');
    const txt = el('div', 'set-rowtext');
    txt.appendChild(el('div', 'set-label', 'Default shape colour'));
    const hint = el('div', 'set-hint');
    txt.appendChild(hint);

    const wrap = el('div', 'set-colorwrap');
    const input = el('input', 'set-color');
    input.type = 'color';
    input.setAttribute('aria-label', 'Default shape colour');
    const rnd = el('button', 'set-segbtn set-color-rnd', 'Random');
    rnd.type = 'button';

    const sync = () => {
      const isRnd = state.shapeColor === 'random';
      // A colour input cannot display "random", so the wrapper paints the spectrum behind it and the
      // input itself goes transparent — the swatch still opens the picker, which is what you want.
      wrap.classList.toggle('is-random', isRnd);
      input.value = isRnd ? '#29d9bb' : state.shapeColor;   // a sensible starting point if they open it
      rnd.classList.toggle('on', isRnd);
      rnd.setAttribute('aria-pressed', isRnd ? 'true' : 'false');
      hint.textContent = isRnd
        ? 'Every new shape gets its own bright colour. Tap the swatch to pick one instead.'
        : 'Every new shape starts ' + state.shapeColor + '. Shapes already on a timeline keep their colours, and saved elements and templates keep theirs.';
    };
    input.addEventListener('input', () => { state.shapeColor = String(input.value).toLowerCase(); save(); sync(); });
    rnd.addEventListener('click', () => { state.shapeColor = 'random'; save(); sync(); });
    sync();

    wrap.appendChild(input);
    row.appendChild(txt);
    const ctl = el('div', 'set-colorctl');
    ctl.appendChild(wrap); ctl.appendChild(rnd);
    row.appendChild(ctl);
    return row;
  }

  let panel = null, scrim = null, escBound = null;
  let _onClose = null;   // queue 930: FM.settings.openAt(…, { onClose }) — who to hand back to when Settings closes
  let cogBack = false;   // #1243 ST5: opened from the cog's App settings bar — the ✕ is ‹, back to the cog

  function build() {
    let footWords = () => {};                 // #967 B4: the footer's words follow the Work with friends switch (set below)
    scrim = el('div', 'set-scrim');
    panel = el('aside', 'set-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Settings');

    const head = el('div', 'set-head');
    head.appendChild(el('div', 'set-title', 'Settings'));
    const close = el('button', 'set-close', '✕');
    close.type = 'button'; close.setAttribute('aria-label', 'Close settings');
    if (FM.drawnX) FM.drawnX(close, 28);   // queue 965: his pick B — the search ✕'s drawn disc at 28px, in the same 34px button
    /* #1243 ST5: opened from the cog's App settings bar, this is ‹ — back to the cog, all closed (open() below turns it) */
    close.addEventListener('click', () => {
      /* …but on a phone's page ‹ Settings is the way back and this is drawn and named as the cross it also is (ixBuild's go): it closes, as it says */
      if (!cogBack || panel.classList.contains('set-ix-page')) { FM.settings.close(); return; }
      cogBack = false;
      FM.settings.close({ handBack: false });
      setTimeout(() => { if (!FM.settings.isOpen() && FM.openCanvasDialog && !(FM.home && FM.home.isOpen && FM.home.isOpen())) FM.openCanvasDialog({ block: 'none' }); }, 200);
    });
    head.appendChild(close);

    const body = el('div', 'set-body');

    // ---- THIS PROJECT (queue 52 + 35) --------------------------------------------------------
    // Ezra: "PC: the settings cog opens the wrong settings menu in a project." It did: inside a
    // project the cog opened this panel with only APP-wide, home-screen preferences in it —
    // appearance, project sorting, import a file — and nothing whatsoever about the project you were
    // looking at, while the project's own settings sat behind the ⋯ button 40px to its left.
    // So the cog leads with the project when there IS one. Loop / Onion skin / Snapping move in with
    // it (queue 35: they are settings, not actions) and leave the PC ⋯ menu — the same relocation the
    // home screen's ⋯ menu already made into this panel. Each one is read and written through the
    // control that owns it, never copied: a second copy of "is snapping on" is how the ⋯ menu used to
    // show the wrong tick.
    const inProject = !(FM.home && FM.home.isOpen && FM.home.isOpen());
    if (inProject) {
      const press = (id) => { const b = document.getElementById(id); if (b) b.click(); };
      /* THE PROJECT SWITCHES ARE GONE FROM THIS PANEL (queue 308, 309, 310), and he closed the obvious
         worry himself before it could be raised: *"They all have homes and don't need to be repeated
         there"*. Each one was checked against its survivor before its row was deleted, because that is
         the half he cannot verify from his side:
         · **Canvas** — *"we don't need the Canvas settings button"*. Lives on both bars: #btn-canvas on
           the desktop rail and #m-settings on the phone's, both visible, both opening the same dialog.
         · **Snapping (magnet)** — *"we don't need the snapping magnet button"*. Lives on the ⛶ view bar
           as #vb-snap, which presses #btn-snap and reads its state back, so the two cannot disagree.
         · **Guides** — *"it has the show guide button but we don't need that there because it's already
           got a place"*. He is right: #vb-guides, on the same view bar, driving the same FM.showGuides.
         · **Trim to last clip** — *"it automatically does that now we don't need that any more"*. Also
           right, and worth recording because it is the one with no survivor: FM.autoFitDuration runs
           inside refreshAll and the comment on it says the timeline length always tracks the clips, so
           the button was re-doing on demand what already happens on every change. Removing this row
           leaves #btn-fit with no door at all, which is deliberate rather than an oversight — the
           button and its handler are left in place rather than ripped out mid-session, and that is
           noted here so the next pass knows it is dead weight and not a control someone lost.
         What is left in this panel for a project is the one thing that genuinely has nowhere else on a
         desktop: saving a .fmotion.json. On an app with no cloud copy, that file IS the backup. */
      body.appendChild(group(
        actionRow('Save a project file', 'Downloads THIS project as a .fmotion.json to keep or send to someone. Clips over 6 MB are too big to fit and it will tell you which. For the footage as well, use Back up every project below.', 'Save…',
          () => press('btn-save-proj')),
      ));
      /* THE REPORTS ARE A LONG WAY DOWN IN A PROJECT (queue 785): measured at 380x800 the "Your last playback" row was
         the 16th of 19 labels, 2,121px into a 3,089px scroll. The project's own settings come first (his ask, queue 52 — its test
         holds the first row), so the row right under them says the reports exist and takes him there. */
      const jump = el('div', 'set-row set-jump');
      const jumpHead = el('div', 'set-row-head');
      jumpHead.appendChild(el('div', 'set-label', 'Reports from this device'));
      jumpHead.appendChild(el('div', 'set-hint', 'Your last playback, export, project open, scrub and blank clip: the reports the unblock list asks you to copy.'));
      const jumpBtn = el('button', 'set-action', 'Show'); jumpBtn.type = 'button';
      jumpBtn.addEventListener('click', () => {
        const r = document.getElementById('set-reports');
        if (r && r._open) r._open(true);
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (r && r.scrollIntoView) r.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      });   // #967 batch 2: the reports are one folded row — it opens first
      jump.append(jumpHead, jumpBtn);
      body.appendChild(group(jump));
    }

    /* ═══ SIMPLE EDITOR — Simple's own switches (Simple 2.7, #1122 clause 2; #545) ════════════════════════════════════════
     * Built ONLY while the Simple editor is on screen in a project, so in Full (and on Home) this panel is exactly what it was:
     * the Full-unchanged lock measures it. It sits under the project's own rows because it is about the editor he is in. The
     * words are Simple's (js/spine-words.js, `settings`); toggleRow's apply() tells js/simple-tools.js, which redraws the ◇s
     * and an open Transition row at once. */
    if (inProject && FM.editor && FM.editor.isSimple && FM.editor.isSimple()) {
      const sw = (FM.spineWords && FM.spineWords.settings) || {};
      const hint = typeof sw.trExtrasHint === 'function' ? sw.trExtrasHint(FM.TR_DEFAULT) : '';
      const sg = group(toggleRow(sw.trExtras || 'More transition controls', hint, 'simpleTransitionExtras'));
      sg.id = 'set-simple';
      sg.insertBefore(el('div', 'set-grouptitle', sw.group || 'Simple editor'), sg.firstChild);
      body.appendChild(sg);
    }

    /* ═══ WORK WITH FRIENDS — THE LABS GROUP (queue 921 S3, §19.8; moved up and titled by #967 batch 2) ═════════════════
     * 📐 IT USED TO BE LAST, UNDER SEVEN DIAGNOSTIC REPORTS AND WITH NO TITLE — "the one group whose rows can change what
     * the app IS". Measured on his phone: 4.2–5.6 screens down, while four sentences sent people to a "Settings → Labs" that
     * had no heading at all. His words: "buried it all in a deeper setting". His pick A (the options sheet, 26 Sep): it moves
     * up, right under the open project's own rows, with a heading in the feature's one name, and the reports fold into one
     * row at the bottom. #967 batch 4 gave the switch the same one name, and put the privacy facts behind one tap.
     * The two sub-rows are built either way and hidden by a class rather than built only when the switch is on: rebuilding this panel from inside one of its own rows means
     * closing and reopening it, and open() rebinds Escape without unbinding while a close in the same
     * frame as an open is the exact null-scrim crash the guard on open() below records. */
    if (FM.collab && FM.collab.ui) {
      const ui = FM.collab.ui;
      const me = ui.getProfile();
      const kids = el('div', 'set-labs' + (state.collabLabs ? '' : ' hidden'));
      kids.appendChild(stayRow('Your name and colour',
        me ? me.name : 'Not set yet. You are asked the first time you share or join',
        'Change…', () => ui.profile({ force: true }),
        (h) => { const p = ui.getProfile(); if (h && p && p.name) h.textContent = p.name; }));
      kids.appendChild(stayRow('Join a friend’s project', 'Paste the link, short code or swap code they sent you.', 'Join…', () => ui.join()));   // #967: a link, a short code or a swap code — the field takes all three
      /* S8 (§25.5): "Test connection". Not an actionRow — that shuts the panel, and the answer IS this row. Nothing
         is tried until the button is tapped (§23); the result is one sentence per question and the numbers behind
         them in the same copyable box the Reports use, kept as `fm.lastConnReport`. */
      if (ui.testConnection) {
        const cw = el('div', 'set-row set-conn'); cw.id = 'set-conn';   // not .set-perf (#967 batch 2): the group sits above "What’s slow" now, whose checks find the first .set-perf
        const ch = el('div', 'set-rowtext');
        ch.appendChild(el('div', 'set-label', 'Test connection'));
        ch.appendChild(el('div', 'set-hint', 'Checks whether links work on this network and whether friends elsewhere can reach you. Nothing about your projects is sent.'));
        const cb = el('div', 'set-perf-btns');
        const tb = el('button', 'set-action set-conn-go', 'Test'); tb.type = 'button';
        const cc = el('button', 'set-action', 'Copy'); cc.type = 'button';
        const lines = el('ul', 'set-conn-lines');
        const cout = el('pre', 'set-perf-out');
        let last = '';
        try { last = localStorage.getItem('fm.lastConnReport') || ''; } catch (e) {}
        cout.textContent = last || 'Nothing yet. Tap Test.';
        cc.disabled = !last;
        tb.addEventListener('click', () => {
          tb.disabled = true; tb.textContent = 'Testing…';
          lines.textContent = '';
          const wait = el('li'); wait.appendChild(el('span', 'skip', '…')); wait.appendChild(el('span', null, 'Trying. This takes up to ten seconds.'));
          lines.appendChild(wait);
          ui.testConnection().then(r => {
            lines.textContent = '';
            r.lines.forEach(x => {
              const li = el('li');
              li.appendChild(el('span', x.st, x.st === 'ok' ? '✓' : x.st === 'no' ? '✕' : '·'));
              li.appendChild(el('span', null, x.text));
              lines.appendChild(li);
            });
            cout.textContent = r.report; cc.disabled = false;
          }, e => { lines.textContent = ''; const li = el('li'); li.appendChild(el('span', 'no', '✕')); li.appendChild(el('span', null, 'The test itself failed: ' + ((e && e.message) || e))); lines.appendChild(li); })
            .then(() => { tb.disabled = false; tb.textContent = 'Test again'; });
        });
        /* S8 review: the answer is SAID ON THE BUTTON. A toast from this panel is painted under .set-scrim (see the
           Clear buttons above), so "Copied" was never seen and a tap looked like it did nothing. */
        let ccT = 0;
        const ccSay = (t) => { clearTimeout(ccT); cc.textContent = t; ccT = setTimeout(() => { cc.textContent = 'Copy'; }, 1800); };
        cc.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(cout.textContent); ccSay('Copied ✓'); }
          catch (e) {
            ccSay('Select it ↓');
            try { const rg = document.createRange(); rg.selectNodeContents(cout); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rg); } catch (e2) {}
          }
        });
        cb.append(tb, cc);
        cw.append(ch, cb, lines, cout);
        kids.appendChild(cw);
      }
      /* S6 (§19.8): Codes only. toggleRow → `apply()` → `syncLabs()`, which stops any relay already running
         the moment it goes on — the switch is a promise about sockets, not about the next session. */
      kids.appendChild(toggleRow('Swap codes only', ui.CODES_ONLY_HINT || 'No online helpers: links and short codes stop working, and you swap codes with each person instead.', 'collabCodesOnly'));
      /* S5: the two §19.8 display switches. Local to this device — they change what YOU see, never what
         the others see of you. `apply()` is not needed: presence reads the setting on every draw. */
      kids.appendChild(toggleRow('Show others’ pointers', 'Their mouse pointer and their taps, in their colour.', 'collabCursors'));
      kids.appendChild(toggleRow('Show others’ selections', 'An outline in their colour around the layers they have selected, and a ring on those clips.', 'collabSelections'));
      /* #967: the master switch is a real OFF — it stops every project shared from this device (collab-ui.js syncLabs),
         so turning it off while anything is shared asks first and names what stops, and the result is said HERE, on
         the row, where he is looking. */
      const said = el('div', 'set-hint set-labs-said hidden');
      said.setAttribute('role', 'status');
      /* #967 B4 (J5-6, J5-5): the feature's one name, and the ONE place that said it was still being tested (until #921
         clause 19 took it out of testing, 11 Oct); the hint is one
         line. The privacy facts are the block under it — one plain sentence, and every third party by name behind
         "What gets sent? ›" (collab-ui.js privacyBlock: the S6 review's rule, kept one tap down). */
      const labsRow = switchRow('Work with friends',
          'Edit a project together, live, each on your own phone.',   // #921 clause 19: out of testing, so the hint stops saying so
          () => !!state.collabLabs,
          () => {
            const flip = () => { state.collabLabs = !state.collabLabs; save(); apply(); kids.classList.toggle('hidden', !state.collabLabs); footWords(); };
            if (!state.collabLabs || !ui.confirmLabsOff) { said.classList.add('hidden'); flip(); return null; }
            return ui.confirmLabsOff().then(r => {
              if (!r || !r.ok || !state.collabLabs) return;
              flip();
              said.textContent = r.said || '';
              said.classList.toggle('hidden', !r.said);
            });
          });
      const lt = labsRow.querySelector('.set-rowtext');
      if (lt) lt.appendChild(said);
      let privRow = null;
      if (ui.privacyBlock) { privRow = el('div', 'set-row set-privrow'); privRow.appendChild(ui.privacyBlock('set-privacy')); }
      const fg = group(labsRow, privRow, kids);
      fg.id = 'set-friends';
      fg.insertBefore(el('div', 'set-grouptitle', 'Work with friends'), fg.firstChild);
      body.appendChild(fg);
    }

    /* #1383 (2): UNDER THE NEW LOOK, Toggle dark mode IS THE LOOK'S OWN DARK AND LIGHT. There homeLight chooses nothing (the
       look's half decides, index.html's new-look script), so the switch read Off over a dark app and a flip changed nothing.
       Under the look it reads and writes newLook (On = Dark, 'cutline'; Off = Light), homeLight goes with it so turning the
       look off keeps the same choice, and the New look (preview) segment is re-read so the two always agree. Look off: today's. */
    const lookHalf = () => state.newLook === 'cutline' || state.newLook === 'light';
    let lookSeg = null;
    const darkRow = switchRow('Toggle dark mode', '', () => (lookHalf() ? state.newLook === 'cutline' : !state.homeLight), () => {
      if (lookHalf()) { state.newLook = state.newLook === 'cutline' ? 'light' : 'cutline'; state.homeLight = state.newLook === 'light'; }
      else state.homeLight = !state.homeLight;
      save(); apply();
      if (lookSeg && lookSeg._fmSync) lookSeg._fmSync();
    });
    lookSeg = segmentRow('New look (preview)', 'newLook', [{ label: 'Off', value: '' }, { label: 'Dark', value: 'cutline' }, { label: 'Light', value: 'light' }],
      () => { if (darkRow._fmSync) darkRow._fmSync(); });
    body.appendChild(group(
      /* (Appearance is gone — queue 178. It was a two-way Liquid|Classic switch, and with Classic
         removed a segmented control with one segment is not a control. The layout row below is a
         DIFFERENT setting that happens to share the word: Classic|Studio is where the inspector sits,
         and it stays.) */
      segmentRow('Project sorting', 'sort', [{ label: 'Date', value: 'date' }, { label: 'Name', value: 'name' }]),
      /* Sits WITH project sorting because both are "how the home screen behaves", and because this is
         the switch queue 615 promised him — it has to be somewhere he can find it without being told. */
      /* ONE SWITCH FOR THE WHOLE LOOK (queue 639). It started as just the background; it now also
         chooses the intro film and the wordmark's ink, because those three were made for each other —
         his new intro literally ends on white. Three separate toggles would be three ways to end up
         with a mismatched app. */
      /* queue 990 — Ezra, 29 Sep: *"Make the dark mode light mode toggle just say toggle dark mode and get rid of explanation"*.
         So the row is named for what ON does — ON is DARK — and has no line under it. The STORED setting keeps its meaning
         (`homeLight`, true = light): every phone that already chose a look keeps it, and index.html's boot script (which
         reads homeLight before any of this loads, to pick the intro) is untouched. Only the switch shows the inverse. */
      darkRow,   // #1383 (2): built above, so it and the New look segment can re-read each other
      /* #1255 clause 4: only where the iPhone's blur exists (FM.sharpTop.device); elsewhere the switch would change nothing, and a
         switch that changes nothing is worse than no row (the rule the Add menu's row keeps). */
      (FM.sharpTop && FM.sharpTop.device && FM.sharpTop.device())
        ? toggleRow('Sharp top buttons', 'On: the top buttons sit a little lower, clear of the iPhone’s blur at the top of the screen. Off: tight to the clock, as before.', 'sharpTop')
        : null,
      /* #1255: the look he picked, to try on his own phone before it becomes the app (his READY, 24 Nov). A name and three
         choices, no line under it (his rule of 23 Nov: no explanations). Dark and Light are the new look's two halves. */
      lookSeg,
    ));
    body.appendChild(group(
      toggleRow('Demo mode', 'Hides your photo and video previews (and their filenames) in the Add menu, so a screen recording never shows your camera roll.', 'demoMode'),
      toggleRow('Show touches', 'Draws a ring where you tap. Screen recordings don’t capture taps on their own.', 'showTouches'),
      /* queue 1084: the phone's Add menu on an empty project. A phone-only row: on PC that menu is the inspector band and never
         opens, and a switch that changes nothing is worse than no row (the same rule as the desktop-only hint further down).
         One short line under it, as #990 asked of the dark-mode switch. */
      (window.matchMedia && window.matchMedia('(max-width: 700px)').matches)
        ? toggleRow('Add menu grows from your tap', 'Off: it slides up from the bottom, as before.', 'addMenuGrow')
        : null,
      toggleRow('Show system fonts', 'Off = the text font picker lists only fonts you imported.', 'systemFonts'),
      selectRow('Default layer duration', 'How long a new photo, text, shape or drawing lasts. Video clips always use their own length.', 'layerDuration', DURATIONS, v => (v < 1 ? v + 's' : v + 's')),
      shapeColorRow(),   // sits with layer duration: both answer "what is a NEW layer like?"
    ));

    // ---- Import history (Ezra: "a setting that lets you clear the songs and media history that shows
    // up after you import files") ---------------------------------------------------------------
    // The Add menu remembers every file you have ever imported and shows it as a one-tap tile, because
    // a browser cannot read your camera roll and the picker is the only way in (see medialib.js). That
    // is the right default and it is also how a dozen throwaway test clips end up being the first thing
    // on screen forever. Long-pressing a tile has always forgotten ONE; this is the bulk door.
    // Songs and clips get their own button because they live in two different tabs and it is usually
    // one of them you want gone. It sits directly under Demo mode, which hides these same tiles for a
    // screen recording — same subject, one row apart, so whichever one you came looking for is here.
    if (FM.mediaLib && FM.mediaLib.counts) {
      const n = FM.mediaLib.counts();
      body.appendChild(group(
        clearRow('Songs',
          c => c ? c + (c === 1 ? ' song' : ' songs') + ' remembered from past imports' : 'No songs remembered',
          () => FM.mediaLib.counts().audio, () => FM.mediaLib.clear('audio')),
        clearRow('Photos & videos',
          c => c ? c + (c === 1 ? ' file' : ' files') + ' remembered from past imports' : 'No photos or videos remembered',
          () => FM.mediaLib.counts().visual, () => FM.mediaLib.clear('visual')),
        hintRow(n.total
          ? 'These are the tiles in Add → Media and Add → Audio. Clearing forgets the shortcut only: a project already using a file keeps it, and the file is deleted from this device once no project needs it.'
          : 'Files you import appear here as one-tap tiles in Add → Media and Add → Audio, so you never have to go back through the file picker for something you have already used.'),
      ));
    }
    body.appendChild(group(
      segmentRow('Playback quality', 'playbackQuality', [
        { label: 'Auto', value: 'auto' }, { label: 'Smooth', value: 'smooth' }, { label: 'Sharp', value: 'detail' },
      ]),
      hintRow('While playing, the preview renders at a lower resolution so the playhead keeps time, then snaps back to full detail the moment you pause. Auto measures your machine and uses as much detail as it can hold. Smooth pins it low for a slow device, Sharp never trades quality (for a fast computer).'),
    ));
    // Desktop only — the Studio grid lives behind the same (min-width: 701px) gate, so offering the
    // choice on a phone would be a switch that does nothing.
    if (!window.matchMedia || window.matchMedia('(min-width: 701px)').matches) {
      body.appendChild(group(
        /* The Classic/Studio switch is GONE (queue 249) — a third layout you could land on by accident
           is the whole of what he reported. The hint below keeps the part that is still true and still
           useful: what studio is, and that the band is draggable. */
        hintRow('The editing panel sits next to the timeline, with the top bar as a rail down the far left, so adding and editing is a short trip from the clips instead of a reach to the top corner, and the canvas gets the height the top bar was using. Drag the top edge of the bottom band to trade canvas height for editing room.'),
      ));
    }

    /* ── YOUR AI KEY, IN ONE PLACE (queue 930) ───────────────────────────────────────────────────────────────────
     * Ezra: "the only way you can put in an API key is in the director menu. So basically what you should do is move it so
     * that there's a button in both pages that takes you to app settings and it takes you to a section in the app settings
     * where you put in the API key and you put it in there instead." (And, in the same breath, NOT a password lock: "we'll
     * add accounts … people will just … be protected by their account.")
     * The key still lives in ONE place — js/ai-key.js, FM.aiKey, the only module that holds it — so a key he entered in the
     * Director before this is the same key here; nothing moves in storage. This row only reads the MASKED form ("sk-ant-…a1b2")
     * and never writes the key into the page: the field is a password field, it starts empty, and it is cleared the moment
     * the key is saved. `FM.settings.openAt('aikey')` is the door the Director and the Assistant each have. */
    if (FM.aiKey) {
      const ak = el('div', 'set-row set-aikey');
      ak.id = 'set-aikey';
      const txt = el('div', 'set-rowtext');
      txt.appendChild(el('div', 'set-label', 'AI: your Anthropic key'));
      const state = el('div', 'set-hint');
      const paint = () => { state.textContent = FM.aiKey.has() ? ('Connected: ' + FM.aiKey.masked() + (FM.aiKey.remembered() ? ' · remembered on this device' : ' · for this session only')) : 'No key yet. Ask & edit uses it. Used only on this device, sent only to api.anthropic.com, never logged or uploaded; spend is on your own account.'; };
      paint();
      txt.appendChild(state);
      ak.appendChild(txt);
      const form = el('div', 'set-aikey-form');
      const input = el('input', 'set-aikey-input');
      input.type = 'password'; input.placeholder = 'sk-ant-…'; input.autocomplete = 'off'; input.spellcheck = false;
      input.setAttribute('autocapitalize', 'off'); input.setAttribute('aria-label', 'Anthropic API key');
      /* NOT A LOGIN (queue 930 review): a password field invites the browser and password-manager extensions to offer to save
         it — the key would then live in a vault that Forget cannot reach. These are the opt-outs the common managers honour.
         (Not autocomplete="one-time-code": on his iPhone that makes the keyboard offer SMS codes into the key field.) */
      ['data-1p-ignore', 'data-bwignore'].forEach(a => input.setAttribute(a, ''));
      input.setAttribute('data-lpignore', 'true'); input.setAttribute('data-form-type', 'other');
      const remRow = el('label', 'set-aikey-rem');
      /* Unticked for a new key, as the Director's was — a key is kept for the session unless he chooses otherwise; ticked
         only if the key he has IS remembered (queue 930 review). */
      const rem = el('input'); rem.type = 'checkbox'; rem.checked = FM.aiKey.remembered();
      remRow.appendChild(rem); remRow.appendChild(el('span', null, 'Remember on this device'));
      const save = el('button', 'set-action', 'Save key'); save.type = 'button';
      const forget = el('button', 'set-action danger', 'Forget key'); forget.type = 'button';
      const getKey = el('a', 'set-aikey-get', 'Get a key → console.anthropic.com');
      getKey.href = 'https://console.anthropic.com/settings/keys'; getKey.target = '_blank'; getKey.rel = 'noopener';
      const sync = () => { paint(); forget.classList.toggle('hidden', !FM.aiKey.has()); if (FM.aiPanel && FM.aiPanel.refreshKey) FM.aiPanel.refreshKey(); };
      /* The box means what it says the moment it changes (queue 930 review): unticking it takes a remembered key out of this
         device's storage at once, ticking it keeps the key he has — not only on the next Save. */
      rem.addEventListener('change', () => { if (FM.aiKey.has()) { FM.aiKey.set(FM.aiKey.get(), rem.checked); sync(); } });
      save.addEventListener('click', () => {
        const v = input.value.trim();
        if (!FM.aiKey.looksValid(v)) { input.classList.add('bad'); input.value = ''; input.placeholder = 'That doesn\u2019t look like an sk-ant- key'; return; }
        FM.aiKey.set(v, rem.checked);
        input.value = ''; input.classList.remove('bad'); input.placeholder = 'sk-ant-…';
        sync();
        if (FM.toast) FM.toast('Key saved. Ask & edit will use it', 2200);   // #1243 F2: one AI door now
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } });
      forget.addEventListener('click', async () => {
        // one tap from Save, so it asks (queue 930 review) — and a Director build running on the key is stopped, not left to fail stage by stage
        const running = !!(FM.ai && FM.ai.isRunning && FM.ai.isRunning());
        const ok = FM.ask ? await FM.ask({ title: 'Forget your key?', message: 'Ask & edit stops working until you add it again.' + (running ? ' The scene being built now is stopped.' : ''), ok: 'Forget', cancel: 'Keep it', danger: true }) : true;
        if (!ok) return;
        if (running && FM.ai.cancel) FM.ai.cancel();
        FM.aiKey.forget(); rem.checked = false; sync();
        if (FM.toast) FM.toast('Key forgotten on this device', 1800);
      });
      form.appendChild(input); form.appendChild(remRow);
      const btns = el('div', 'set-aikey-btns'); btns.appendChild(save); btns.appendChild(forget);
      form.appendChild(btns); form.appendChild(getKey);
      ak.appendChild(form);
      sync();
      body.appendChild(group(ak));
    }

    // The old home ⋯ menu, rehomed. Both are app-level rather than project-level, so they belong
    // with the rest of the app's settings and work the same from Home or from inside a project.
    body.appendChild(group(
      actionRow('Import a project file', 'Open a .fmotion.json backup as a project of its own. A template or element file someone sent you goes straight into Templates or Elements.', 'Import…',
        () => { if (FM.storage && FM.storage.importFile) FM.storage.importFile(() => { if (FM.home && FM.home.isOpen && FM.home.isOpen()) FM.home.close(); }); }),
      /* ── BACK UP EVERYTHING (queue 869) ────────────────────────────────────────────────────────
       * The row above saves ONE project, by hand, before anything goes wrong. These two are the
       * whole library in one file. Until now there was no backup for his projects at all — the code
       * is on GitHub and tools/rollback.sh can restore any release, but the projects live only in
       * this browser's storage on this device, and home.js says so at the delete prompt: "there is
       * no undo and no backup".
       * Deliberately a FILE HE SAVES, which is option A of #869 and the only one that changes
       * nothing about what this app is: no server, no account, nothing of his on anyone else's
       * machine. Say the word and it can become something else. */
      /* Only on an install from before the status-bar fix (queue 920) — the steps again, for whenever he is ready. */
      (FM.statusBar && FM.statusBar.staleInstall && FM.statusBar.staleInstall())
        ? actionRow('Remove the blur at the top of the screen', 'This copy was added to your Home Screen before the fix. A fresh install fixes it: the steps, with a backup first.', 'How…', () => FM.statusBar.explain(true))
        : null,
      actionRow('Back up every project', 'Writes ALL your projects into one file you keep wherever you like. Nothing is uploaded anywhere. It saves to this device like any download.', 'Back up…',
        () => FM.backupEverything()),
      actionRow('Restore from a backup', 'Adds every project from a backup file back in. It never replaces or deletes what is already here.', 'Restore…',
        () => {
          const input = document.createElement('input');
          input.type = 'file'; input.accept = '.json,application/json'; input.style.display = 'none';
          input.addEventListener('change', async () => {
            const file = input.files && input.files[0]; input.remove();
            if (!file) return;
            /* 1176 leftover: FROM THE PICK, NOT FROM THE PARSE. restoreBackup counts itself in FM._importing (bughunt8 #4), but the
               backup, tens of megabytes with its clips embedded, was read and parsed before it began, and a build landing then
               reloaded the app with nothing restored and nothing said. Counted here from the pick to the finally, both early returns
               included; restoreBackup's own count nests inside this one. The try is not re-indented, so its lines keep their history. */
            FM._importing = (FM._importing || 0) + 1;
            try {
            let obj = null;
            try { obj = await FM.storage.readImportFile(file); if (obj === FM.storage.IMPORT_CANCELLED) return; }
            catch (e) { if (FM.toast) FM.toast('That file is not readable. It may be truncated.', 5000); return; }
            if (FM.toast) FM.toast('Restoring…', 3000);
            const r = await FM.storage.restoreBackup(obj, null);
            if (!r.ok) { if (FM.toast) FM.toast(r.reason || 'Nothing in that file could be restored.', 6000); return; }
            const rd = r.drafts || 0, rp = r.restored - rd;   // queue 915 clause 8
            let msg = 'Restored ' + rp + (rp === 1 ? ' project' : ' projects') + (rd ? ' and ' + rd + (rd === 1 ? ' draft' : ' drafts') : '') + '.';
            if (r.failed && r.failed.length) msg += ' ' + r.failed.length + ' could not be read: ' + r.failed.slice(0, 3).join(', ') + '.';
            if (FM.toast) FM.toast(msg, 8000);
            // queue 915 clause 4: FM.home.refresh did not exist, so this line did nothing and the grid stayed stale
            if (FM.home && FM.home.refresh) FM.home.refresh();
            } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
          });
          document.body.appendChild(input); input.click();
        }),
      /* #1385 KB1: the sheet opens OVER Settings (its 230 above Settings' 220), so its Close goes back to Settings as he left it.
         Closing Settings first left nothing to go back to: Close showed whatever was under Settings, Home or the editor. */
      actionRow('Keyboard shortcuts', 'The full list, including the ones that have no button.', 'Show',
        () => { if (FM.shortcuts) FM.shortcuts.toggle(); }, null, true),
    ));

    /* ---- "What's slow" (queue 202, and the thing #125 and #95 are both waiting on) -------------
     * Three separate lag reports have now died the same death: measured on this Mac, found fine,
     * moved on. #125 says it outright — "every time lag comes up I have measured on THIS machine,
     * found acceptable numbers, and moved on" — and #202's own measurement ends with the only useful
     * next step being "the same measurement running ON HIS PHONE".
     *
     * The numbers already exist (FM._perfState, FM.playbackQualityInfo). What has never existed is a
     * way for Ezra to SEE them on the device that is actually struggling and send them over. That is
     * all this is: sample while he does the slow thing, then one button that copies a block of text.
     * Deliberately not a graph — the point is a report that can be pasted into a message. */
    if (inProject) {
      const perfWrap = el('div', 'set-row set-perf');
      const perfOut = el('pre', 'set-perf-out');
      perfOut.textContent = 'Press Measure, then use the app normally for ten seconds.';
      const perfBtn = el('button', 'set-action', 'Measure');
      perfBtn.type = 'button';
      const copyBtn = el('button', 'set-action', 'Copy'); copyBtn.type = 'button'; copyBtn.disabled = true;
      let last = '';
      perfBtn.addEventListener('click', () => {
        if (perfBtn.disabled) return;
        perfBtn.disabled = true; copyBtn.disabled = true;
        FM.settings.close({ handBack: false });     // he has to be able to USE the app while it samples
        /* One definition of "measure", shared with the automatic offer that fires when playback is
           struggling (js/app.js). It stores the report; this panel reads it back from storage when
           reopened, which is what the `stored` branch below already does. */
        if (FM.startPerfMeasure) FM.startPerfMeasure(10000);
      });
      copyBtn.addEventListener('click', async () => {
        const text = last || perfOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 2200); }
        catch (e) {
          /* Clipboard access needs a secure context and a user gesture, and on iOS it can still
             refuse. Selecting the text is the fallback that always works — he can then use the
             system Copy — rather than a toast saying it failed and leaving him stuck. */
          try {
            const r = document.createRange(); r.selectNodeContents(perfOut);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            if (FM.toast) FM.toast('Selected. Use Copy from the menu', 3000);
          } catch (e2) {}
        }
      });
      let stored = '';
      try { stored = localStorage.getItem('fm.lastPerfReport') || ''; } catch (e) {}
      if (stored) { perfOut.textContent = stored; last = stored; copyBtn.disabled = false; }
      const perfHead = el('div', 'set-rowtext');
      perfHead.appendChild(el('div', 'set-label', 'What\u2019s slow'));
      perfHead.appendChild(el('div', 'set-hint', 'Measures the preview for ten seconds while you use the app, then gives you a block of text to send me. Nothing leaves the device on its own.'));
      const perfBtns = el('div', 'set-perf-btns');
      perfBtns.append(perfBtn, copyBtn);
      perfWrap.append(perfHead, perfBtns, perfOut);
      body.appendChild(group(perfWrap));
    }
    /* ═══ THE REPORTS FOLD INTO ONE ROW AT THE BOTTOM (#967 batch 2, his pick A) ═══════════════════════════════════════════
     * Seven readouts he pastes when asked — valuable, and seven screens of monospace between him and everything below them.
     * They are one "Reports" row now, closed until tapped, and still built on every open (queue 785: from Home too), so the
     * jump row at the top opens it and scrolls there. #set-reports moved from the first readout to the fold itself. */
    const repFold = el('div', 'set-group set-reports'); repFold.id = 'set-reports';
    const repTog = el('button', 'set-row set-reports-toggle');
    repTog.type = 'button';
    const repTxt = el('span', 'set-rowtext');
    repTxt.appendChild(el('span', 'set-label', 'Reports'));
    repTxt.appendChild(el('span', 'set-hint', 'Your last playback, export, project open, scrub and blank clip. Open this when you’re asked to copy one.'));
    repTog.append(repTxt, el('span', 'set-reports-chev'));
    const rep = el('div', 'set-reports-body');
    const repOpen = (on) => { rep.classList.toggle('hidden', !on); repTog.setAttribute('aria-expanded', on ? 'true' : 'false'); repFold.classList.toggle('open', on); };
    repTog.addEventListener('click', () => repOpen(rep.classList.contains('hidden')));
    repFold._open = repOpen;
    repOpen(false);
    /* #1255 clause 4: "Top of the screen test" (topTest below). A plain row here, where the rows he pastes from already live. */
    rep.appendChild(actionRow('Top of the screen test', 'A ruler from the very top of the screen, and three ten-second tests. One screenshot of it shows where the iPhone’s blur ends and what colours it. Changes nothing by itself.', 'Open', () => topTest()));
    /* ---- THE DEVICE REPORTS ARE HERE WHETHER OR NOT A PROJECT IS OPEN (queue 785, 5 Sep). Every readout below is a
       record the app wrote about HIS DEVICE — the last playback, export, project open, scrub, blank clip — and twelve
       open items wait on him pasting one of them. They sat inside `if (inProject)` with the Measure button, so from the
       home screen's cog none of them existed, and the natural moment to look (after leaving a project that cut out or
       exported silently) found an empty panel. Only Measure needs a project to sample; the readouts need nothing. */
    {
      /* ---- "Your last export" (queue 604 / 215 / 662) ------------------------------------------
       * He has reported a silent export four times, and every round died the same way: everything
       * measurable on a desktop is healthy, and the device it happens on cannot be inspected. On
       * 28 Aug he settled the biggest unknown himself — the export bug is MOBILE ONLY; his PC exports
       * fine — which retires the "both devices" premise those entries were built on.
       * The exporter has always known exactly why a soundtrack was dropped. It said so in a toast, and
       * queue 215 then found every one of those toasts was painted BEHIND the export overlay. This is
       * the same information written down instead of flashed: whether a track was written, which of the
       * five drop reasons fired, whether the browser even HAS an AudioEncoder, and what the mix peaked
       * at. Same shape as "What's slow" above, for the same reason — that one is the only thing that
       * ever moved the lag reports along. */
      const expWrap = el('div', 'set-row set-perf');   // (#set-reports, the jump row's target since queue 785, is the fold now)
      const expOut = el('pre', 'set-perf-out');
      let expText = '';
      try { expText = localStorage.getItem('fm.lastExportReport') || ''; } catch (e) {}
      expOut.textContent = expText || 'Nothing yet. Export something and this will say what happened to the sound.';
      const expCopy = el('button', 'set-action', 'Copy'); expCopy.type = 'button'; expCopy.disabled = !expText;
      expCopy.addEventListener('click', async () => {
        const text = expOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
        catch (e) {
          try {
            const r = document.createRange(); r.selectNodeContents(expOut);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            if (FM.toast) FM.toast('Selected. Use Copy from the menu', 3000);
          } catch (e2) {}
        }
      });
      const expHead = el('div', 'set-rowtext');
      expHead.appendChild(el('div', 'set-label', 'Your last export'));
      expHead.appendChild(el('div', 'set-hint', 'What happened to the sound the last time you exported, including whether this browser can encode audio at all. If an export comes out silent, this is the thing to send me.'));
      const expBtns = el('div', 'set-perf-btns');
      expBtns.append(expCopy);
      expWrap.append(expHead, expBtns, expOut);
      rep.appendChild(expWrap);

      /* ═══ "YOUR LAST PLAYBACK" — the number three entries have been waiting weeks for ═══════════
       * #95 ("the audios don't play smoothly"), #96 ("adding a SONG… sometimes will not play at all")
       * and #663 ("audio still doesn't play consistently on mobile, it cuts in and out") all end on
       * the same sentence: this needs a measurement from HIS phone. Everything measurable has been
       * measured here, at 4x and 6x CPU throttle, and none of it reproduces what he describes.
       * js/audio-health.js watches whether an element that should be making sound actually advanced
       * — a stall that leaves no trace in any existing counter — and this is where he reads it.
       * Same shape as "Your last export" directly above, for the same reason: a toast he might miss
       * is not a report, and these three entries have already proved that a number nobody can reach
       * is a number that changes nothing. */
      /* ═══ LAST ERROR (queue 674) ═══════════════════════════════════════════════════════════════
       * Same shape as the two reports below it, for the same reason those exist: a message he might
       * miss is not a report. Until today a failed export alerted "Export failed: blit is not defined"
       * — a variable name, on a phone, uncopyable. The sentence he sees now says what to try; the
       * stack, the device and what he was doing live here.
       * Only rendered when there IS one: an empty "Last error" block on a healthy install is a row of
       * nothing that says something went wrong. */
      let errText = '';
      try { errText = localStorage.getItem('fm.lastError') || ''; } catch (e) {}
      if (errText) {
        const errWrap = el('div', 'set-row set-perf');
        const errOut = el('pre', 'set-perf-out');
        errOut.textContent = errText;
        const errCopy = el('button', 'set-action', 'Copy'); errCopy.type = 'button';
        errCopy.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(errOut.textContent); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
          catch (e) { try { const ta = document.createElement('textarea'); ta.value = errOut.textContent; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); } catch (e2) {} }
        });
        const errClear = el('button', 'set-action', 'Clear'); errClear.type = 'button';
        errClear.addEventListener('click', () => {
          try { localStorage.removeItem('fm.lastError'); } catch (e) {}
          errWrap.remove(); if (FM.toast) FM.toast('Cleared');
        });
        const errHead = el('div', 'set-rowtext');
        errHead.appendChild(el('div', 'set-label', 'Last error'));
        errHead.appendChild(el('div', 'set-hint', 'Something went wrong recently. This is what happened, in full. Send it to me and I can usually tell you why.'));
        const errBtns = el('div', 'set-perf-btns');
        errBtns.append(errCopy, errClear);
        errWrap.append(errHead, errBtns, errOut);
        rep.appendChild(errWrap);
      }

      const audWrap = el('div', 'set-row set-perf');
      const audOut = el('pre', 'set-perf-out');
      let audText = '';
      try { audText = localStorage.getItem('fm.lastAudioReport') || ''; } catch (e) {}
      audOut.textContent = audText || 'Nothing yet. Play something with sound in it, press stop, then come back here.';
      const audCopy = el('button', 'set-action', 'Copy'); audCopy.type = 'button'; audCopy.disabled = !audText;
      audCopy.addEventListener('click', async () => {
        const text = audOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
        catch (e) {
          try {
            const r = document.createRange(); r.selectNodeContents(audOut);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            if (FM.toast) FM.toast('Selected. Use Copy from the menu', 3000);
          } catch (e2) {}
        }
      });
      const audHead = el('div', 'set-rowtext');
      audHead.appendChild(el('div', 'set-label', 'Your last playback'));
      audHead.appendChild(el('div', 'set-hint', 'Whether the sound actually kept playing, and what the app saw when it did not. If audio cuts in and out on your phone, play it, press stop, then send me this.'));
      const audBtns = el('div', 'set-perf-btns');
      audBtns.append(audCopy);
      audWrap.append(audHead, audBtns, audOut);
      rep.appendChild(audWrap);

      /* ═══ "YOUR LAST PROJECT OPEN" (queue 508) ═══════════════════════════════════════
       * The open-project transition measures smooth on this machine and he says it is janky on his
       * phone — three times. home.js records every frame of the push on HIS device now; this is the
       * one place that reading can be read back and pasted. Same shape as the two rows above. */
      const opWrap = el('div', 'set-row set-perf');
      const opOut = el('pre', 'set-perf-out');
      let opText = '';
      try { opText = localStorage.getItem('fm.lastOpenReport') || ''; } catch (e) {}
      opOut.textContent = opText || 'Nothing yet. This fills in the next time you open a project from Home.';
      const opCopy = el('button', 'set-action', 'Copy'); opCopy.type = 'button'; opCopy.disabled = !opText;
      opCopy.addEventListener('click', async () => {
        const text = opOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
        catch (e) {
          try {
            const r = document.createRange(); r.selectNodeContents(opOut);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            if (FM.toast) FM.toast('Selected. Use Copy from the menu', 3000);
          } catch (e2) {}
        }
      });
      const opHead = el('div', 'set-rowtext');
      opHead.appendChild(el('div', 'set-label', 'Your last project open'));
      opHead.appendChild(el('div', 'set-hint', 'How smoothly the last project opened from Home: every frame of the slide, and which ones ran long. If opening feels janky on your phone, open one, come here, Copy, and paste it to me.'));
      const opBtns = el('div', 'set-perf-btns');
      opBtns.append(opCopy);
      opWrap.append(opHead, opBtns, opOut);
      rep.appendChild(opWrap);

      /* ═══ "YOUR LAST SCRUB" (queue 768) — the scrub probe's report, same shape as the row above. */
      const scWrap = el('div', 'set-row set-perf');
      const scOut = el('pre', 'set-perf-out');
      let scText = '';
      try { scText = localStorage.getItem('fm.lastScrubReport') || ''; } catch (e) {}
      scOut.textContent = scText || 'Nothing yet. This fills in the next time you scrub the timeline.';
      const scCopy = el('button', 'set-action', 'Copy'); scCopy.type = 'button'; scCopy.disabled = !scText;
      scCopy.addEventListener('click', async () => {
        const text = scOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
        catch (e) {
          try { const r = document.createRange(); r.selectNodeContents(scOut); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); if (FM.toast) FM.toast('Selected. Use Copy from the menu', 3000); } catch (e2) {}
        }
      });
      const scHead = el('div', 'set-rowtext');
      scHead.appendChild(el('div', 'set-label', 'Your last scrub'));
      scHead.appendChild(el('div', 'set-hint', 'How smoothly the last drag of the playhead ran: every frame, what was selected and which panel was open. If scrubbing feels jumpy on your phone, scrub once, come here, Copy, and paste it to me.'));
      const scBtns = el('div', 'set-perf-btns');
      scBtns.append(scCopy);
      scWrap.append(scHead, scBtns, scOut);
      rep.appendChild(scWrap);

      /* ═══ "YOUR LAST BACK FROM AN EFFECTS CATEGORY" (queue 712) ═══ the phone answers the one question only it could. */
      const bkWrap = el('div', 'set-row set-perf');
      const bkOut = el('pre', 'set-perf-out');
      let bkText = '';
      try { bkText = localStorage.getItem('fm.lastBackReport') || ''; } catch (e) {}
      bkOut.textContent = bkText || 'Nothing yet. Open the effects browser, go into a category, press Back, then come back here.';
      const bkCopy = el('button', 'set-action', 'Copy'); bkCopy.type = 'button'; bkCopy.disabled = !bkText;
      bkCopy.addEventListener('click', async () => {
        const text = bkOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
        catch (e) {
          try { const r = document.createRange(); r.selectNodeContents(bkOut); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); if (FM.toast) FM.toast('Selected. Use Copy', 3000); } catch (e2) {}
        }
      });
      const bkHead = el('div', 'set-rowtext');
      bkHead.appendChild(el('div', 'set-label', 'Your last Back from an effects category'));
      bkHead.appendChild(el('div', 'set-hint', 'Whether pressing Back in the effects browser stalls the app while thumbnails build: how long until it could take a tap again, and how many tiles were queued. If Back ever freezes on your phone, send me this.'));
      const bkBtns = el('div', 'set-perf-btns');
      bkBtns.append(bkCopy);
      bkWrap.append(bkHead, bkBtns, bkOut);
      rep.appendChild(bkWrap);

      /* ═══ "A CLIP WITH NO PICTURE" (queue 129) ═════════════════════════════════════════════════
       * That entry's last question is put to HIM — "what does the FILE say, .mov or .mp4? A .mov
       * points at the container, an .mp4 at the codec, and the two need different fixes." The app
       * has been working that out every single time it happens and throwing it away into a toast and
       * a console line, on a bug he has reported from a PHONE twice. Now it is written down, with the
       * codec table asked of HIS browser rather than of Chrome — which is the half the 27 Aug
       * measurement could not supply, since codec support is per-browser and the two are reversed
       * between Safari and Chrome. */
      const bcWrap = el('div', 'set-row set-perf');
      const bcOut = el('pre', 'set-perf-out');
      let bcText = '';
      try { bcText = localStorage.getItem('fm.lastBlankClip') || ''; } catch (e) {}
      bcOut.textContent = bcText || 'Nothing yet. This fills in if a video ever lands on the timeline with no picture.';
      const bcCopy = el('button', 'set-action', 'Copy'); bcCopy.type = 'button'; bcCopy.disabled = !bcText;
      bcCopy.addEventListener('click', async () => {
        const text = bcOut.textContent;
        try { await navigator.clipboard.writeText(text); if (FM.toast) FM.toast('Copied. Paste it to me', 3000); }
        catch (e) {
          try {
            const r = document.createRange(); r.selectNodeContents(bcOut);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            if (FM.toast) FM.toast('Selected. Use Copy from the menu', 3000);
          } catch (e2) {}
        }
      });
      const bcHead = el('div', 'set-rowtext');
      bcHead.appendChild(el('div', 'set-label', 'A clip with no picture'));
      bcHead.appendChild(el('div', 'set-hint', 'If a video sits on the timeline but shows nothing, this says what the file was and what this browser will and will not play. Send it to me and I will know which fix it needs.'));
      const bcBtns = el('div', 'set-perf-btns');
      bcBtns.append(bcCopy);
      bcWrap.append(bcHead, bcBtns, bcOut);
      rep.appendChild(bcWrap);
    }

    repFold.append(repTog, rep);
    body.appendChild(repFold);

    const foot = el('div', 'set-foot');
    const ver = document.querySelector('.ver');
    /* #967 B4 (J5-10f): "everything stays on this device" sat right under a switch that sends projects to other phones. With it
       on, the footer says when a project leaves; with it off, the old promise is true again. Said again at every flip. */
    footWords = () => { foot.textContent = 'FreeMotion ' + (ver ? ver.textContent.trim() : '') + (state.collabLabs ? ' · projects only leave this device when you share live' : ' · everything stays on this device'); };
    footWords();
    body.appendChild(foot);
    if (ixOn()) ixBuild(panel, head, body, inProject);   // #1255 SET2 and SEE2: an index, then pages (ixBuild, below), before the panel is shown

    panel.appendChild(head); panel.appendChild(body);
    scrim.addEventListener('pointerdown', e => { if (e.target === scrim) FM.settings.close(); });
    scrim.appendChild(panel);
    document.body.appendChild(scrim);
  }

  /* ═══ TOP OF THE SCREEN TEST (#1255 clause 4, REOPENED 21 Nov) ═══════════════════════════════════════════════════════════
   * His words: "Fade still there" (21 Nov, on v18.48). What iOS 26 lays over the top of his screen cannot be seen on a laptop
   * (Chrome has no such blur), and two releases rested on a reading of a screenshot. This card makes one screenshot of HIS
   * phone answer it: a ruler measured from the very top of the SCREEN (a sharp 1 px line every 4 pt, its number beside it, down
   * to 160 pt), sharp text at known heights, the safe-area top the page reads in big figures, and three buttons that each change
   * ONE thing for ten seconds and say so in big letters: the top-edge tab's colour to pure red (does the tab set the tint?), the
   * page's own background to pure green (or does the page?), and sharp top on or off (where do the letters land?). Where the
   * ruler's lines stop being sharp is where the blur ends. It changes nothing by itself, puts everything back, closes with one
   * tap (Close, or Escape). Opened from Settings, Reports. */
  let topCard = null;
  function topTest() {
    if (topCard) return topCard;
    const de = document.documentElement;
    const card = el('div', 'top-test'); card.id = 'top-test';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Top of the screen test');
    const ruler = document.createElement('canvas'); ruler.className = 'top-test-ruler';
    const safeLine = el('div', 'top-test-line top-test-safe', 'safe-area top');
    const sharpLine = el('div', 'top-test-line top-test-sharp', 'top bars start here');
    const big = el('div', 'top-test-big');
    /* The card is PURPLE on purpose (styles.css #top-test): a full-screen fixed box is a candidate for the strip's colour itself,
       so it must be a colour nothing else paints, or a screenshot could not say which of the three set the tint. */
    const status = el('div', 'top-test-status', 'Purple on purpose. Take a screenshot, then one more for each button. Plain purple at the top: this card colours it. Red: the tab. Green: the page.');
    const btns = el('div', 'top-test-btns');
    card.append(ruler, safeLine, sharpLine, big, status, btns);
    const R = 160, STEP = 4;
    function readSafe() {
      const p = el('div'); p.style.cssText = 'position:fixed;visibility:hidden;top:0;left:0;height:0;padding-top:env(safe-area-inset-top, 0px)';
      card.appendChild(p); const v = parseFloat(getComputedStyle(p).paddingTop) || 0; p.remove(); return v;
    }
    function sharpNow() { return parseFloat(getComputedStyle(de).getPropertyValue('--fm-sharp-top')) || 0; }
    function draw() {
      const W = Math.max(1, window.innerWidth), dpr = window.devicePixelRatio || 1, H = R + 8;
      ruler.width = Math.round(W * dpr); ruler.height = Math.round(H * dpr);
      ruler.style.width = W + 'px'; ruler.style.height = H + 'px';
      const g = ruler.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, ruler.width, ruler.height);
      g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
      /* #1255 HF4: under the new look the ruler's words are the look's face (--font-ui, Newsreader), as the card's own are; with
         the look off the system face they always were */
      const face = (de.getAttribute('data-ui') && getComputedStyle(de).getPropertyValue('--font-ui').trim()) || 'system-ui, sans-serif';
      g.font = Math.round(9 * dpr) + 'px ' + face;
      // drawn before that face had loaded (FM.faceSoon, js/compositor.js), the ruler draws again once it has, while the card is up
      if (FM.faceSoon) FM.faceSoon('600 ' + Math.round(12 * dpr) + 'px ' + face, '0123456789 pt AaBbGg', () => { if (topCard === card) draw(); });
      for (let y = STEP; y <= R; y += STEP) {
        const py = Math.round(y * dpr);                     // one device pixel, on a device-pixel row: as sharp as a line gets
        const long = y % 20 === 0, len = (long ? 0.25 : 0.15) * W;
        g.fillRect(0, py, Math.round(len * dpr), Math.max(1, Math.round(dpr)));
        const col = (y / STEP) % 4;                          // four columns, so each number has 16 pt of room
        g.fillText(String(y), Math.round((0.27 * W + col * 0.055 * W) * dpr), py);
      }
      /* sharp words with their tops at known heights, between the numbers and the two CSS-placed lines on the right */
      g.textBaseline = 'top'; g.font = '600 ' + Math.round(12 * dpr) + 'px ' + face;
      for (let y = 40; y <= 136; y += 16) g.fillText(y + ' pt  AaBbGg', Math.round(0.5 * W * dpr), Math.round(y * dpr));
      const s = readSafe(), x = sharpNow(), f = (FM.sharpTop && FM.sharpTop.facts) ? FM.sharpTop.facts() : null;
      big.textContent = '';
      big.append(el('div', 'top-test-fig', 'Safe-area top: ' + Math.round(s) + ' pt'),
        el('div', 'top-test-sub', 'Sharp top: ' + (x > 0 ? 'on, top bars start at ' + Math.round(s + x) + ' pt' : 'off') + ' · screen ' + W + ' pt wide'),
        el('div', 'top-test-sub', f ? ('iPhone ' + (f.iphone ? 'yes' : 'no') + ' · Home Screen app ' + (f.standalone ? 'yes' : 'no') + ' · iOS 26 ' + (f.webkit26 ? 'yes' : 'no') + ' · inset ' + Math.round(f.inset) + ' pt') : ''));
    }
    /* the three tests: ONE change each, for ten seconds, said in big letters, then put back */
    let run = null;
    function stop() {
      if (!run) return;
      clearInterval(run.tick); clearTimeout(run.end);
      try { run.undo(); } catch (e) {}
      run = null; status.textContent = 'Put back. Try another, or Close.'; card.classList.remove('top-test-running');
      draw();
    }
    function ten(words, doIt) {
      stop();
      const undo = doIt(), t0 = Date.now();
      run = { undo: undo };
      card.classList.add('top-test-running');
      const say = () => { status.textContent = words + ', ' + Math.max(0, Math.ceil(10 - (Date.now() - t0) / 1000)) + ' s'; };
      say(); draw();
      run.tick = setInterval(say, 250);
      run.end = setTimeout(stop, 10000);
    }
    const btn = (label, fn) => { const b = el('button', 'top-test-btn', label); b.type = 'button'; b.addEventListener('click', fn); btns.appendChild(b); return b; };
    btn('Tab red', () => ten('TOP-EDGE TAB IS PURE RED', () => {
      /* a NEW tab appearing is the one event that makes WebKit read the strip's colour again (index.html, edge-css) */
      const t = document.createElement('i'); t.className = 'fm-edge top-test-red'; t.setAttribute('aria-hidden', 'true');
      document.body.appendChild(t);
      return () => t.remove();
    }));
    btn('Page green', () => ten('PAGE BACKGROUND IS PURE GREEN', () => {
      const v = de.style.getPropertyValue('background-color'), p = de.style.getPropertyPriority('background-color');
      de.style.setProperty('background-color', '#00ff00', 'important');
      return () => { if (v) de.style.setProperty('background-color', v, p); else de.style.removeProperty('background-color'); };
    }));
    btn('Sharp top on/off', () => ten('SHARP TOP IS ' + (de.classList.contains('fm-sharp') ? 'OFF' : 'ON'), () => {
      de.classList.toggle('fm-sharp');
      return () => { if (FM.sharpTop && FM.sharpTop.apply) FM.sharpTop.apply(); else de.classList.toggle('fm-sharp'); };
    }));
    const close = el('button', 'top-test-btn top-test-close', 'Close'); close.type = 'button';
    btns.appendChild(close);
    /* stopPropagation: Escape closes the CARD only, and he lands back in Settings (Settings' own Escape listener is on document too) */
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); } };
    const onSize = () => draw();
    function shut() {
      stop();
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onSize);
      card.remove(); topCard = null;
    }
    close.addEventListener('click', shut);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onSize);
    card._close = shut; card._stop = stop;
    document.body.appendChild(card);
    draw();
    topCard = card;
    return card;
  }

  /* ═══ #1255 SET2 AND SEE2 (1255-PICKS.md lines 272 and 273): SETTINGS AS AN INDEX, THEN PAGES ═══════════════════════════
   * Under the new look, on Home and in the Full editor only (the Simple editor's Settings is its own surface and keeps today's
   * list), the panel build() made is sorted into pages after it is built and before it is shown. Every row is MOVED, never
   * copied, so each control keeps its own listeners and reads its value where it lives. A phone shows one short index, and a
   * row slides its page in (‹ Settings goes back); a computer shows the index as a column and the page beside it. From the
   * editor This project leads (SEE2): its rows head the index on a phone and are the first page on a computer. A row this plan
   * does not know goes to a page of its own, More, so nothing is lost. The AI key's page is SAK3's (keySection, below). With the
   * look off none of this runs: build() is exactly today's. */
  const lookOn = () => !!(FM.newLook && FM.newLook.on && FM.newLook.on());
  const homeUp = () => !!(FM.home && FM.home.isOpen && FM.home.isOpen());
  function ixOn() { return lookOn() && (homeUp() || !!(FM._fullLook && FM._fullLook())); }
  const IX_SVG = inner => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  /* the drawn icons of the index (menus2/SET2-dark-phone and SEE-REC-dark-desk, 24 grid, 1.6 stroke, round ends): fixed strings */
  const IX_ICON = {
    project: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7.5 5v14M16.5 5v14M3.5 9.7h4M3.5 14.3h4M16.5 9.7h4M16.5 14.3h4"/>',
    friends: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.8" cy="9.6" r="2.6"/><path d="M16 14.3c2.2.2 3.9 1.8 4.5 4.7"/>',
    look: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" opacity=".35"/><path d="M12 3.5v17"/>',
    recording: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.4" fill="currentColor" stroke="none"/>',
    editing: '<path d="M12 4.2 3.8 8.4 12 12.6l8.2-4.2z"/><path d="m3.8 12.2 8.2 4.2 8.2-4.2"/><path d="m3.8 15.9 8.2 4.2 8.2-4.2"/>',
    playback: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M10.2 9.3v5.4l4.5-2.7z"/>',
    imports: '<path d="M4.6 12a7.4 7.4 0 1 0 2.2-5.3L4.6 8.9"/><path d="M4.6 4.6v4.3h4.3"/><path d="M12 8.2v4.1l2.8 1.8"/>',
    ai: '<circle cx="8" cy="15.6" r="3.9"/><path d="M10.8 12.8 19.2 4.4M16.2 7.4l2.5 2.5M13.8 9.8l1.9 1.9"/>',
    files: '<path d="M4.5 9h15v9.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5z"/><rect x="3" y="4.5" width="18" height="4.5" rx="1"/><path d="M10 12.8h4"/>',
    keys: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.2 9.8h.01M9.4 9.8h.01M12.6 9.8h.01M15.8 9.8h.01M18 9.8h.01M6.2 12.6h.01M18 12.6h.01M9 14.8h6"/>',
    reports: '<path d="M6.5 3.5h7.2l4.8 4.8v12.2h-12z"/><path d="M13.7 3.5v4.8h4.8"/><path d="M9.2 12.6h5.6M9.2 16h5.6"/>',
    more: '<circle cx="6" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    chev: '<path d="m9.5 6 6 6-6 6"/>',
    back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    out: '<path d="M14 4.5h5.5V10"/><path d="M19.5 4.5 11 13"/><path d="M17.5 13.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4.5"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    /* SAK-REC desk's four facts */
    device: '<rect x="7" y="3" width="10" height="18" rx="2.2"/><path d="M11 17.6h2"/>',
    send: '<path d="M4.5 12h14M13.5 7l5 5-5 5"/>',
    nolog: '<path d="M12 4.5v9M8 9.5l4 4 4-4"/><path d="M5 17.5h14"/><path d="M4 4l16 16"/>',
    spend: '<circle cx="12" cy="12" r="8.5"/><path d="M14.6 9.4c-.5-.9-1.5-1.4-2.6-1.4-1.5 0-2.6.8-2.6 1.9s1 1.7 2.6 2.1c1.6.4 2.7 1 2.7 2.1s-1.2 2-2.7 2c-1.2 0-2.2-.5-2.7-1.4M12 6.4v1.6M12 16.1v1.5"/>',
  };
  const ixSvg = (k, cls) => { const s = el('span', cls || 'set-ixic'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = IX_SVG(IX_ICON[k]); return s; };   // fixed strings only
  /* the pages, in the index's order: the first card, then the second (SET2) */
  const IX_PAGES = [['project', 'This project', 0], ['friends', 'Work with friends', 0], ['look', 'Home and look', 0], ['recording', 'Recording', 0],
    ['editing', 'Editing', 0], ['playback', 'Playback quality', 0], ['imports', 'Import history', 1], ['ai', 'AI, your Anthropic key', 1],
    ['files', 'Files and backup', 1], ['keys', 'Keyboard shortcuts', 1], ['reports', 'Reports', 1], ['more', 'More', 1]];
  /* which page a row goes to, by its own label (build() writes each one once) */
  const IX_BY_LABEL = {
    'Save a project file': 'project', 'Reports from this device': 'project', 'What’s slow': 'project',
    'Project sorting': 'look', 'Toggle dark mode': 'look', 'Sharp top buttons': 'look', 'New look (preview)': 'look',
    'Demo mode': 'recording', 'Show touches': 'recording',
    'Add menu grows from your tap': 'editing', 'Show system fonts': 'editing', 'Default layer duration': 'editing', 'Default shape colour': 'editing',
    'Songs': 'imports', 'Photos & videos': 'imports', 'Playback quality': 'playback',
    'Import a project file': 'files', 'Remove the blur at the top of the screen': 'files', 'Back up every project': 'files', 'Restore from a backup': 'files',
    'Keyboard shortcuts': 'keys',
  };
  function ixValue(k) {
    if (k === 'friends') return state.collabLabs ? 'On' : 'Off';
    if (k === 'look') return state.newLook === 'light' ? 'Light' : 'Dark';
    if (k === 'recording') return (state.demoMode || state.showTouches) ? 'On' : 'Off';
    if (k === 'editing') return state.layerDuration + 's';
    if (k === 'playback') return ({ auto: 'Auto', smooth: 'Smooth', detail: 'Sharp' })[state.playbackQuality] || '';
    if (k === 'imports') { try { return (FM.mediaLib && FM.mediaLib.counts) ? String(FM.mediaLib.counts().total || 0) : ''; } catch (e) { return ''; } }
    if (k === 'ai') return (FM.aiKey && FM.aiKey.has()) ? 'Key set' : 'No key yet';
    return '';
  }
  function ixBuild(panelEl, head, body, inProject) {
    const wide = !!(window.matchMedia && window.matchMedia('(min-width: 701px)').matches);
    const NAME = {}; IX_PAGES.forEach(p => { NAME[p[0]] = p[1]; });
    const pages = {};
    const pageOf = k => {
      if (!pages[k]) {
        const pg = el('section', 'set-ixpage'); pg.dataset.ix = k; pg.setAttribute('aria-label', NAME[k]);
        pg.appendChild(el('h2', 'set-ixptitle', NAME[k]));
        pages[k] = pg;
      }
      return pages[k];
    };
    /* SAK3: the AI key's row is replaced BEFORE the panel is ever in the page, so the old row's masked key is never shown */
    const oldKey = body.querySelector('#set-aikey');
    if (oldKey && FM.aiKey) {
      const ks = keySection({ onChange: () => paintValues() });
      oldKey.textContent = '';
      oldKey.replaceWith(ks);
      ks.id = 'set-aikey';
    }
    const foot = body.querySelector(':scope > .set-foot');
    const hid = el('div', 'set-ixhid'); hid.hidden = true;   // explanation lines with no control (rule 14): kept, never shown
    Array.prototype.slice.call(body.children).forEach(g => {
      if (g === foot) return;
      const whole = g.id === 'set-friends' ? 'friends' : g.id === 'set-reports' ? 'reports' : g.querySelector('#set-aikey') ? 'ai' : '';
      if (whole) { pageOf(whole).appendChild(g); return; }
      let card = null, curK = '';
      Array.prototype.slice.call(g.children).forEach(r => {
        const lab = r.querySelector(':scope > .set-label, :scope > .set-rowtext > .set-label, :scope > .set-row-head > .set-label');
        let k = lab ? (IX_BY_LABEL[lab.textContent] || 'more') : '';
        if (!k) {
          if (!r.querySelector('button, input, select, a')) { hid.appendChild(r); return; }
          k = curK || 'more';
        }
        if (k !== curK) { card = el('div', 'set-group'); pageOf(k).appendChild(card); curK = k; }
        card.appendChild(r);
      });
      g.remove();
    });
    /* rule 14 in the pages: a line under a row says state, a result or an error, or it is not shown. These say state. */
    Object.keys(pages).forEach(k => pages[k].querySelectorAll('.set-row').forEach(r => {
      const lab = r.querySelector('.set-label'), h = r.querySelector('.set-rowtext > .set-hint:not(.set-labs-said)');
      if (!lab || !h) return;
      if (lab.textContent === 'Songs' || lab.textContent === 'Photos & videos') h.classList.add('set-ix-keep');
      if (lab.textContent === 'Your name and colour') { h.classList.add('set-ix-keep'); if (/^Not set yet/.test(h.textContent)) h.textContent = 'Not set yet'; }
    }));
    const order = IX_PAGES.filter(p => pages[p[0]] && (p[0] !== 'project' || wide));
    const ix = el('nav', 'set-ix'); ix.setAttribute('aria-label', 'Settings sections');
    const cards = [el('div', 'set-ixcard'), el('div', 'set-ixcard')];
    const rows = {};
    order.forEach(p => {
      const k = p[0], b = el('button', 'set-ixrow'); b.type = 'button'; b.dataset.ix = k;
      b.append(ixSvg(k), el('span', 'set-ixname', p[1]), el('span', 'set-ixval'), ixSvg('chev', 'set-ixchev'));
      b.addEventListener('click', () => go(k));
      cards[p[2]].appendChild(b);
      rows[k] = b;
    });
    /* the Reports page is the fold, open: its toggle row is the page's own title */
    { const rf = pages.reports && pages.reports.querySelector('#set-reports'); if (rf && rf._open) rf._open(true); }
    /* This project in SEE2's order (Save a project file, What's slow, Reports from this device), and What's slow's box only once it
       holds a report: before that it holds an instruction, which rule 14 keeps out of the page */
    if (pages.project) {
      const pj = pages.project, perf = pj.querySelector(':scope > .set-group > .set-perf'), jumpRow = pj.querySelector(':scope > .set-group > .set-jump');
      if (perf && jumpRow) pj.insertBefore(perf.parentNode, jumpRow.parentNode);
      let had = ''; try { had = localStorage.getItem('fm.lastPerfReport') || ''; } catch (e) {}
      const out = perf && perf.querySelector('.set-perf-out'), copy = perf && perf.querySelectorAll('.set-perf-btns > .set-action')[1];
      if (out && !had) out.hidden = true;
      if (copy && !had) copy.hidden = true;   // nothing to copy yet
    }
    /* SEE2 on a phone: This project heads the index, its rows in a card under the project's name */
    if (!wide && pages.project) {
      const pc = pages.project; pc.classList.add('set-ixproj');
      const t = pc.querySelector('.set-ixptitle'), nm = (FM.scene && FM.scene.project && FM.scene.project.name) || '';
      t.textContent = '';
      if (nm) t.appendChild(el('span', 'set-ixpn', nm));   // his project's name, as text
      t.appendChild(el('span', 'set-ixpm', 'This project'));
      ix.appendChild(pc);
    }
    cards.forEach(c => { if (c.children.length) ix.appendChild(c); });
    if (foot) ix.appendChild(foot);
    const box = el('div', 'set-ixpages');
    order.forEach(p => box.appendChild(pages[p[0]]));
    const wrap = el('div', 'set-ixwrap');
    wrap.append(ix, box);
    body.appendChild(wrap); body.appendChild(hid);
    /* what a page changes, the index beside it says at once (a computer shows both): after each press or change in a page its rows'
       values are read again, once that control's own handler has stored the change */
    ['click', 'change'].forEach(t => box.addEventListener(t, () => setTimeout(paintValues, 0)));
    /* ‹ Settings: a phone's way back from a page to the index (a computer always shows both) */
    const back = el('button', 'set-ixback'); back.type = 'button'; back.setAttribute('aria-label', 'Back to Settings');
    back.append(ixSvg('back', 'set-ixbackic'), el('span', null, 'Settings'));
    back.addEventListener('click', () => go(''));
    head.insertBefore(back, head.firstChild);
    function paintValues() { Object.keys(rows).forEach(k => { const v = rows[k].querySelector('.set-ixval'); if (v) v.textContent = ixValue(k); }); }
    function go(k) {
      if (k === 'keys') {   // one row with one button: the row presses it (the shortcuts open over Settings, #1385 KB1)
        const kb = pages.keys && pages.keys.querySelector('.set-action'); if (kb) kb.click(); return;
      }
      if (!k && wide) k = order.length ? order[0][0] : '';
      panelEl._ixAt = k;   // the page he is on, '' the phone's index: where a panel built again opens
      panelEl.classList.toggle('set-ix-page', !!k && !wide);
      /* opened from the cog, the cross is a ‹ back to the cog (#1243 ST5). On a phone's page, where ‹ Settings is the way back, it is
         drawn as the cross it also is (settings.css) and named so: one way back, one close */
      const cogX = head.querySelector('.set-close.set-back');
      if (cogX) cogX.setAttribute('aria-label', (k && !wide) ? 'Close settings' : 'Back to the settings cog');
      Object.keys(pages).forEach(p => { if (p !== 'project' || wide) pages[p].hidden = p !== k; });
      Object.keys(rows).forEach(p => { const on = p === k; rows[p].classList.toggle('on', on); if (on) rows[p].setAttribute('aria-current', 'page'); else rows[p].removeAttribute('aria-current'); });
      paintValues();
      body.scrollTop = 0; box.scrollTop = 0;   // a phone scrolls the body, a computer the page column
      const pg = k && pages[k];
      if (pg && !wide && pg.animate && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        pg.animate([{ transform: 'translateX(28px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.22,.8,.3,1)' });
      }
    }
    /* Reports from this device › Show (This project) opens the Reports page; its own handler has opened the fold already */
    const jump = pages.project && pages.project.querySelector('.set-jump .set-action');
    if (jump) jump.addEventListener('click', () => go('reports'));
    panelEl._ixGo = target => { const pg = target && target.closest && target.closest('.set-ixpage'); if (pg && pg.dataset.ix !== 'project') go(pg.dataset.ix); };
    panelEl.classList.add('set-ix-on');
    panelEl.classList.toggle('set-ix-wide', wide);
    panelEl.classList.toggle('set-ix-home', homeUp());   // from Home the sheet starts lower, under Home's own bar (SET2)
    if (scrim) scrim.classList.add('set-ix-scrim');
    go(wide ? ((homeUp() || !pages.project) ? (pages.friends ? 'friends' : '') : 'project') : '');
  }

  /* ═══ #1255 SAK3 (1255-PICKS.md line 274): THE AI KEY, NEVER SHOWN ════════════════════════════════════════════════════════
   * The key still lives in ONE place, js/ai-key.js (FM.aiKey), and nothing here changes how it is kept. This is only how the
   * section looks under the new look: it says whether a key is set and offers Replace and Remove, and NO PART of the key is ever
   * put in the page: not as text, not as an input's value, not in a title or a label (FM.aiKey.masked() is not called). The field
   * is a password field that starts empty and is emptied the moment Save is pressed, right or wrong. The one place the key's
   * value passes through here is Remember: FM.aiKey.set(FM.aiKey.get(), on), from the store back into the store. */
  function keySection(opts) {
    const o = opts || {};
    const box = el('div', 'set-row set-key');
    const stat = el('p', 'set-key-stat'); stat.setAttribute('role', 'status');
    const dot = el('i'); dot.setAttribute('aria-hidden', 'true');
    const statT = el('span');
    stat.append(dot, statT);
    const field = el('div', 'set-key-field');
    const input = el('input', 'set-key-input');
    input.type = 'password'; input.placeholder = 'sk-ant-…'; input.autocomplete = 'off'; input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off'); input.setAttribute('autocorrect', 'off'); input.setAttribute('aria-label', 'Anthropic API key');
    /* not a login: the password managers' opt-outs, as today's field has them (queue 930 review) */
    ['data-1p-ignore', 'data-bwignore'].forEach(a => input.setAttribute(a, ''));
    input.setAttribute('data-lpignore', 'true'); input.setAttribute('data-form-type', 'other');
    const save = el('button', 'set-key-save', 'Save key'); save.type = 'button';
    field.append(input, save);
    const has = el('div', 'set-key-set');
    const repl = el('button', 'set-action set-key-replace', 'Replace'); repl.type = 'button';
    const del = el('button', 'set-action danger set-key-remove', 'Remove'); del.type = 'button';
    has.append(repl, del);
    const cancel = el('button', 'set-action set-key-cancel', 'Cancel'); cancel.type = 'button';
    const line = el('div', 'set-key-opts');
    const remL = el('label', 'set-key-rem');
    const rem = el('input'); rem.type = 'checkbox';
    remL.append(rem, el('span', null, 'Remember on this device'));
    const get = el('a', 'set-key-get'); get.href = 'https://console.anthropic.com/settings/keys'; get.target = '_blank'; get.rel = 'noopener noreferrer';
    get.append(el('span', null, 'Get a key'), ixSvg('out', 'set-key-getic'));
    line.append(remL, cancel, get);
    const facts = el('p', 'set-key-facts');
    facts.append(ixSvg('lock', 'set-key-lock'), el('span', null, 'Used only on this device, sent only to api.anthropic.com, never logged or uploaded; spend is on your own account.'));
    /* a computer has the room for the same four facts one to a line, each with its drawing (SAK-REC desk); a phone the one sentence */
    const facts4 = el('ul', 'set-key-facts4');
    [['device', 'Used only on this device'], ['send', 'Sent only to api.anthropic.com'], ['nolog', 'Never logged or uploaded'], ['spend', 'Spend is on your own account']].forEach(f => {
      const li = el('li'); li.append(ixSvg(f[0], 'set-key-fic'), el('span', null, f[1])); facts4.appendChild(li);
    });
    box.append(stat, field, has, line, facts, facts4);
    let replacing = false;
    const paint = () => {
      const on = !!(FM.aiKey && FM.aiKey.has());
      if (!on) replacing = false;
      statT.textContent = on ? (FM.aiKey.remembered() ? 'Key set, remembered on this device' : 'Key set for this session') : 'No key yet';
      box.classList.toggle('has-key', on);
      field.hidden = on && !replacing;
      has.hidden = !on || replacing;
      cancel.hidden = !replacing;
      if (on) rem.checked = FM.aiKey.remembered();
    };
    const changed = () => {
      paint();
      if (FM.aiPanel && FM.aiPanel.refreshKey) { try { FM.aiPanel.refreshKey(); } catch (e) {} }
      if (o.onChange) { try { o.onChange(); } catch (e) {} }
    };
    save.addEventListener('click', () => {
      const v = input.value.trim();
      input.value = '';   // never kept in the field, right or wrong
      if (!FM.aiKey.looksValid(v)) { input.classList.add('bad'); input.placeholder = 'That does not look like an sk-ant- key'; return; }
      FM.aiKey.set(v, rem.checked);
      input.classList.remove('bad'); input.placeholder = 'sk-ant-…';
      replacing = false;
      changed();
      if (FM.toast) FM.toast('Key saved', 2200);
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } });
    rem.addEventListener('change', () => { if (FM.aiKey.has()) { FM.aiKey.set(FM.aiKey.get(), rem.checked); changed(); } });
    repl.addEventListener('click', () => {
      replacing = true; input.value = ''; paint();
      try { input.focus({ preventScroll: true }); } catch (e) {}
    });
    cancel.addEventListener('click', () => { replacing = false; input.value = ''; input.classList.remove('bad'); input.placeholder = 'sk-ant-…'; paint(); });
    del.addEventListener('click', async () => {
      const running = !!(FM.ai && FM.ai.isRunning && FM.ai.isRunning());
      const ok = FM.ask ? await FM.ask({ title: 'Remove your key?', message: 'Ask & edit stops working until you add one again.' + (running ? ' The scene being built now is stopped.' : ''), ok: 'Remove', cancel: 'Keep it', danger: true }) : true;
      if (!ok) return;
      if (running && FM.ai.cancel) FM.ai.cancel();
      FM.aiKey.forget(); rem.checked = false; replacing = false;
      changed();
      if (FM.toast) FM.toast('Key removed from this device', 1800);
    });
    box._input = input;
    paint();
    return box;
  }

  /* SAK3's own place: in Ask & edit's place, above the keyboard on a phone (the visual viewport's foot) and a panel on the left
   * on a computer, Full editor only under the look (js/ai-chat.js opens it instead of Settings). ‹ Ask & edit goes back to it,
   * the cross closes both. */
  let keySheetEl = null;
  function keySheetOn() { return lookOn() && !!(FM._fullLook && FM._fullLook()); }
  function keySheet(opts) {
    if (keySheetEl) return keySheetEl;
    const o = opts || {};
    const scrim = el('div', 'set-ksheet-scrim');
    const sh = el('section', 'set-ksheet');
    sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-label', 'Your Anthropic key');
    const top = el('div', 'set-ksheet-top');
    const bk = el('button', 'set-ksheet-back'); bk.type = 'button'; bk.setAttribute('aria-label', 'Back to Ask & edit');
    bk.append(ixSvg('back', 'set-ixbackic'), el('span', null, 'Ask & edit'));
    const x = el('button', 'set-ksheet-x'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.appendChild(ixSvg('x', 'set-ksheet-xic'));
    top.append(bk, x);
    const ks = keySection();
    sh.append(top, el('h2', 'set-ksheet-title', 'Your Anthropic key'), ks);
    scrim.appendChild(sh);
    const vv = window.visualViewport;
    const lift = () => { if (vv) sh.style.setProperty('--ks-kb', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px'); };
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(true); } };
    /* on a computer the canvas and the timeline stand beside it, as they do beside Ask & edit (js/ai-panel.js _aiLeft), also when the window is turned while it is up */
    const wide = window.matchMedia ? window.matchMedia('(min-width: 701px)') : null;
    const beside = () => { if (FM._aiLeft) FM._aiLeft('n-key-left', !!keySheetEl && !!wide && wide.matches); };
    function shut(backTo) {
      if (!keySheetEl) return;
      keySheetEl = null; beside();
      if (wide && wide.removeEventListener) wide.removeEventListener('change', beside);
      document.removeEventListener('keydown', onKey, true);
      if (vv) { vv.removeEventListener('resize', lift); vv.removeEventListener('scroll', lift); }
      const a = document.activeElement; if (a && sh.contains(a) && a.blur) a.blur();
      scrim.remove();
      if (backTo && o.onClose) { try { o.onClose(); } catch (e) {} }
    }
    bk.addEventListener('click', () => shut(true));
    x.addEventListener('click', () => shut(false));
    /* a tap outside closes it on the CLICK, and only when the press began outside too (queue 690's rule): closed on the way down, the
       rest of the tap would land on whatever is under it */
    let downOut = false;
    scrim.addEventListener('pointerdown', e => { downOut = e.target === scrim; });
    scrim.addEventListener('click', e => { const was = downOut; downOut = false; if (was && e.target === scrim) shut(true); });
    document.addEventListener('keydown', onKey, true);
    if (vv) { vv.addEventListener('resize', lift); vv.addEventListener('scroll', lift); }
    lift();
    document.body.appendChild(scrim);
    keySheetEl = scrim; scrim._close = shut; beside();
    if (wide && wide.addEventListener) wide.addEventListener('change', beside);
    /* no key yet: the field takes the focus in the same tap, so a phone's keyboard comes up under the sheet (SAK3) */
    if (!(FM.aiKey && FM.aiKey.has())) { try { ks._input.focus({ preventScroll: true }); } catch (e) {} }
    return scrim;
  }

  FM.settings = {
    init() { load(); apply(); },
    topTest: () => topTest(),   /* #1255 clause 4: the Top of the screen test card (Settings, Reports) */
    get(k) { return k ? state[k] : Object.assign({}, state); },
    set(k, v) { state[k] = v; save(); apply(); },
    // subscribe to changes (home re-sorts, the add menu redraws, …)
    onChange(fn) { if (typeof fn === 'function') listeners.push(fn); },
    open(opts) {
      if (!scrim) build();
      // rebuild the controls each open so they always show the live values
      scrim.remove(); scrim = null; panel = null; build();
      /* #1243 ST5 (his words: "you press app settings… make it have like an animation… It kind of just boots you out of it"). From the
         cog the dim is ALREADY there on the first frame — the cog's own was under it, and a fade from nothing let the editor show
         through for a quarter second — and the panel still slides in from the left. Its ✕ becomes ‹, back to the cog. */
      cogBack = !!(opts && opts.fromCog);
      if (cogBack) {
        scrim.classList.add('set-from-cog');
        const x = panel.querySelector('.set-close');
        if (x) { x.textContent = '‹'; x.classList.remove('fm-x'); x.classList.add('set-back'); x.setAttribute('aria-label', 'Back to the settings cog'); }
      }
      // guard: close() nulls scrim, and a close in the SAME frame as the open (a double-tap, or a
      // script driving both) left this callback holding a dead reference — "Cannot read properties
      // of null (reading 'classList')". Harmless to skip: if it's already closed there is nothing to
      // animate open. Surfaced by the new PC settings cog making open/close reachable back-to-back.
      /* ⚠️ THE SLIDE NEVER PLAYED (#912 clause 4). The nodes above are brand new, and a rAF callback
         runs BEFORE the frame's first style pass — so by the time the browser first resolved the panel's
         style it already had `.open`, never saw translateX(-100%), and had nothing to transition from.
         Measured: panel at matrix(1,0,0,1,0,0) on the first frame, getAnimations() empty, no
         transitionrun, on phone and PC alike. Reading a layout value here resolves the closed state
         first, which is all the transition needed. */
      void panel.offsetWidth;
      requestAnimationFrame(() => { if (scrim) scrim.classList.add('open'); });
      document.body.classList.add('set-open');   // lifts #toast above the panel (queue 930 review: "Key saved" appeared behind it)
      _onClose = null;                           // a plain open never inherits a return trip; openAt sets it after this
      /* ONE Escape listener, ever (queue 690). open() on an already-open panel — openAt from the Director's or the
         Assistant's key button, a second route in — rebuilt the panel and added a SECOND listener without taking the
         first one off, and close() only removes the newest. The stranded one then answered every Escape for the rest of
         the session: preventDefault on a key nothing was listening for. That used to be harmless noise; since the
         editor now leaves an Escape that something else has already answered (js/app.js, the Escape branch), it
         silently turned Escape off everywhere after the panel had been opened twice. Measured in the suite after the
         930 test: the editor's Escape stopped reaching its handler at all. So the old one goes first, and the listener
         only answers while the panel is actually up. */
      if (escBound) document.removeEventListener('keydown', escBound);
      escBound = e => {
        if (e.key !== 'Escape' || !FM.settings.isOpen()) return;
        e.preventDefault();
        if (FM.shortcuts && FM.shortcuts.isOpen && FM.shortcuts.isOpen()) { FM.shortcuts.hide(); return; }   // #1385 KB1: the sheet over Settings goes first
        FM.settings.close();
      };
      document.addEventListener('keydown', escBound);
    },
    close(opts) {
      if (!scrim) return;
      document.body.classList.remove('set-open');
      /* The panel that sent him here comes back only when he DISMISSES Settings (✕, the scrim, Escape, the cog) — not when a
         row closes it to hand him something else (a backup, Measure, a joined project), which the AI panel would then cover
         (queue 930 review, round 2). And never over a Settings he has already reopened. */
      const back = (opts && opts.handBack === false) ? null : _onClose; _onClose = null;
      if (back) setTimeout(() => { if (FM.settings.isOpen()) return; try { back(); } catch (e) {} }, 280);   // after the slide-out
      cogBack = false;
      scrim.classList.remove('open', 'set-from-cog');   // #1243 ST5: the dim fades out as it always has
      if (escBound) { document.removeEventListener('keydown', escBound); escBound = null; }
      const s = scrim; scrim = null; panel = null;
      setTimeout(() => s.remove(), 260);   // after the slide-out
    },
    isOpen() { return !!scrim; },
    /* Open straight at one section (queue 930: the Director's and the Assistant's "API key" buttons). The panel is rebuilt
       on every open, so the section is looked up after it, scrolled to the top of the panel, and — with a real keyboard —
       its first field focused; on a phone a focus would throw the keyboard over the very row he came to read. */
    openAt(which, opts) {
      FM.settings.open();
      _onClose = (opts && typeof opts.onClose === 'function') ? opts.onClose : null;   // the panel that sent him here comes back
      const id = which === 'aikey' ? 'set-aikey' : String(which || '');
      const target = id && document.getElementById(id);
      if (!target) return false;
      if (panel && panel._ixGo) panel._ixGo(target);   // #1255 SET2: the page that holds it comes up first
      requestAnimationFrame(() => {
        try { target.scrollIntoView({ block: 'start' }); } catch (e) {}
        target.classList.add('set-flash');
        setTimeout(() => target.classList.remove('set-flash'), 1400);
        const fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
        const f = target.querySelector('input[type=password]');
        if (fine && f) { try { f.focus({ preventScroll: true }); } catch (e) {} }
      });
      return true;
    },
    toggle() { if (FM.settings.isOpen()) FM.settings.close(); else FM.settings.open(); },   // by name, not `this`: callers pass it detached — `(FM.settings.toggle || FM.settings.open)()` — and a detached method has no `this` in strict mode   // a second tap on the button CLOSES it (queue 762)
  };
  /* #1255 SAK3: the key's own sheet in Ask & edit's place (Full editor, new look), and whether it is the door now */
  FM.settings.keySheet = keySheet;
  FM.settings.keySheetOn = keySheetOn;

  /* #1255: the look changed while the app is up (New look (preview)). What a script draws with colours of its own (the
     timeline's bars and chips, the easing graph, the marks on the picture) is drawn again; CSS needs no telling. */
  window.addEventListener('fm-look', () => { try { if (FM.refreshAll) FM.refreshAll(); if (FM.requestRender) FM.requestRender(); } catch (e) {} });
  /* #1255 SET2: the look turned on or off while Settings is up (Home and look, New look (preview)). The panel was built for the other
     look, so it is built again in the shape this one takes (with the look on, on Home and look, the page he was on); the way back it
     was opened with is kept. With the look off and staying off this never builds anything. */
  window.addEventListener('fm-look', () => {
    if (!panel || !scrim || panel.classList.contains('set-ix-on') === ixOn()) return;
    again('look');
  });
  function again(at) {
    const back = _onClose, cog = cogBack;
    FM.settings.open(cog ? { fromCog: true } : undefined);
    _onClose = back;
    const pg = at && panel && panel.querySelector('.set-ixpage[data-ix="' + at + '"]');
    if (pg && panel._ixGo) panel._ixGo(pg);
  }
  /* …and when the window crosses 700 px while it is up (a phone turned on its side, a computer's window made narrow): a phone's index with its pages over it and a
     computer's with its pages beside it are two shapes, and ixBuild reads the width once. It is built again on the page he was on; a field he was typing in is
     left first, which keeps what it holds. */
  const ixMq = window.matchMedia && window.matchMedia('(min-width: 701px)');
  if (ixMq && ixMq.addEventListener) ixMq.addEventListener('change', () => {
    if (!panel || !scrim || !panel.classList.contains('set-ix-on') || panel.classList.contains('set-ix-wide') === ixMq.matches) return;
    const at = panel._ixAt, f = document.activeElement;
    if (f && panel.contains(f) && f.blur) f.blur();
    if (panel) again(at);
  });

  load();
})(window.FM);
