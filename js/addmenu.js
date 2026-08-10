/* FreeMotion — [another app]-style "Add" menu (shared component).
 * Used in TWO places:
 *   • PC: the inspector's no-selection state (nothing selected → this menu; select a clip → editor).
 *   • Mobile: the green + FAB bottom-sheet.
 * [another app] interaction model: TOP-ROW tabs OPEN A SUB-SECTION of choices; the QUICK-ADD rail ADDS INSTANTLY. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  function ico(inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }
  // The one file input is shared, so narrow `accept` to what this entry is actually asking for and put
  // it back afterwards. Two reasons this matters on a phone: a picker limited to audio doesn't bury
  // songs among the camera roll, and — the actual bug Ezra hit — iOS greys audio out in Files when the
  // accept list also carries image/* and video/*. Explicit EXTENSIONS go in beside the wildcard because
  // mobile pickers match those far more reliably than they map audio/* onto a UTI (.m4a in particular).
  var ACCEPT_ALL = 'video/*,image/*,audio/*';
  var ACCEPT_AUDIO = 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.aif,.aiff,.caf,.wma,.amr';
  function pickFiles(accept) {
    var fi = document.getElementById('file-input');
    if (!fi) return;
    fi.setAttribute('accept', accept || ACCEPT_ALL);
    fi.click();
    // restore on the next tick — the click has already opened the picker with the value above, and
    // leaving it narrowed would silently break the next Import media
    setTimeout(function () { fi.setAttribute('accept', ACCEPT_ALL); }, 0);
  }
  function fileImport() { pickFiles(ACCEPT_ALL); }
  function audioImport() { pickFiles(ACCEPT_AUDIO); }

  function shp(kind, opts) { return function () { FM.addShapeLayer && FM.addShapeLayer(kind, opts); }; }

  // Icon rendered straight from the shape's own polygon data (FM.SHAPE_POLYS) — the menu preview
  // can never drift from what actually gets added.
  // `outline` draws it stroked instead of filled, to match the hand-drawn icons in the first block
  // of the Shape tab — a filled icon sitting next to stroked ones reads as a mistake.
  function icoPoly(kind, outline) {
    var polys = (FM.SHAPE_POLYS && FM.SHAPE_POLYS[kind]) || [];
    var open = kind === 'spiral';
    var body = polys.map(function (pl) {
      var pts = pl.map(function (p) { return (3 + p[0] * 18).toFixed(1) + ',' + (3 + p[1] * 18).toFixed(1); }).join(' ');
      return (open || outline) ? '<' + (open ? 'polyline' : 'polygon') + ' points="' + pts + '" fill="none" stroke="currentColor" stroke-width="' + (outline ? 1.8 : 1.4) + '" stroke-linejoin="round"/>'
                  : '<polygon points="' + pts + '" fill="currentColor" stroke="none"/>';
    }).join('');
    return '<svg viewBox="0 0 24 24">' + body + '</svg>';
  }
  // The extra [another app] shape library (pages 2–4 of [another app]'s shape sheet).
  var LIB_SHAPES = [
    ['speech', 'Speech'], ['moon', 'Moon'], ['snowflake', 'Snowflake'], ['shield', 'Shield'], ['check', 'Check'],
    ['droplet', 'Droplet'], ['cloud', 'Cloud'], ['play', 'Play'], ['spiral', 'Spiral'], ['sparkle', 'Sparkle'],
    ['stamp', 'Stamp'], ['bolt', 'Bolt'], ['puzzle', 'Puzzle'], ['pushpin', 'Pushpin'],
    ['flag', 'Flag'], ['thumbsup', 'Thumbs up'], ['paperplane', 'Paper plane'], ['house', 'House'], ['laurel', 'Laurel'],
    ['bookmark', 'Bookmark'], ['pointhand', 'Pointing hand'], ['flame', 'Flame'], ['banner', 'Banner'], ['wreath', 'Wreath'],
    ['diamond', 'Diamond'], ['plane', 'Plane'], ['umbrella', 'Umbrella'], ['bomb', 'Bomb'],
    ['boat', 'Boat'], ['magnifier', 'Magnifier'], ['key', 'Key'], ['sun', 'Sun'], ['person', 'Person'],
    ['rocket', 'Rocket'], ['envelope', 'Envelope'], ['woman', 'Woman'], ['car', 'Car'],
    ['cross', 'Cross'], ['pin', 'Map pin'], ['lock', 'Lock'],   // (squircle is promoted to the top pair, next to Square)
    ['gear', 'Gear'], ['crown', 'Crown'], ['eye', 'Eye'], ['note', 'Music note'],
    ['starburst', 'Starburst'], ['clock', 'Clock'],
  ];

  // Previously-imported files as one-tap tiles, newest first. `wantAudio` splits the library in two:
  // the Media tab shows clips and photos, the Audio tab shows songs. One tap re-adds — no picker, no
  // trip through the Photos app. (A browser can't read the camera roll; this is the closest thing
  // that actually works, and after the first import it behaves the same.)
  function libEntries(wantAudio) {
    var lib = FM.mediaLib;
    if (!lib) return [];
    return lib.list().filter(function (m) { return !!lib.isAudio(m) === !!wantAudio; }).map(function (m) {
      return {
        label: m.name, mid: m.mid, kind: wantAudio ? 'audio' : m.kind, dur: m.dur,
        icon: ico(wantAudio ? '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'
          : m.kind === 'video' ? '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5l5 2.5-5 2.5z"/>'
          : '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M4 18l5-5 4 3 3-2 4 4"/>'),
        add: function () { FM.mediaLib.use(m.mid); },
      };
    });
  }

  // TOP-ROW TABS — each opens a sub-section of choices (you pick, then it adds).
  var TABS = [
    { key: 'shape', label: 'Shape', icon: ico('<rect x="4" y="4" width="9" height="9" rx="1.5"/><circle cx="16" cy="16" r="5"/>'), options: [
      // The pair Ezra asked for, first and side by side: the same square, sharp corners vs Apple's.
      // Both spawn a TRUE square (aspect forced 1:1) so the only difference you see is the corner.
      { label: 'Square', icon: ico('<rect x="5" y="5" width="14" height="14" rx="1.5"/>'), add: shp('rect', { name: 'Square', aspect: [1, 1] }) },
      { label: 'Squircle', icon: icoPoly('squircle', true), add: shp('squircle', { name: 'Squircle', aspect: [1, 1] }) },
      { label: 'Rectangle', icon: ico('<rect x="4" y="6" width="16" height="12" rx="1.5"/>'), add: shp('rect') },
      // A CIRCLE, because that is what tapping it gives you — ellipse has no SHAPE_ASPECT entry, so it
      // spawns 1:1. The oval icon was promising a shape the button never made (Ezra).
      { label: 'Ellipse', icon: ico('<circle cx="12" cy="12" r="8"/>'), add: shp('ellipse') },
      { label: 'Triangle', icon: ico('<path d="M12 4l8 16H4z"/>'), add: shp('triangle') },
      { label: 'Star', icon: ico('<path d="M12 3l2.5 6 6.5.5-5 4.2 1.6 6.3L12 17l-5.6 3 1.6-6.3-5-4.2 6.5-.5z"/>'), add: shp('star') },
      // GENERATED from the shipped geometry, not redrawn: FM.traceShapePath run into a recording
      // proxy over a 19x19 box in the 24x24 viewBox (IoU 0.9975 against what the app renders).
      // The old path claimed to be "traced from the same eight anchors" and had stopped being
      // true — it was squatter (aspect 1.077 vs 1.0), 4% lower in the waist and had a deeper V.
      // Regenerate this the same way if S.heart moves again.
      { label: 'Heart', icon: ico('<path d="M12 21.5C12 21.5 5.45 15.61 5.45 15.04C5.45 14.47 2.5 11.56 2.5 8.14C2.5 4.72 5.01 2.5 8.14 2.5C11.28 2.5 12 5.92 12 5.92C12 5.92 12.72 2.5 15.86 2.5C18.99 2.5 21.5 4.72 21.5 8.14C21.5 11.56 18.56 14.47 18.56 15.04C18.56 15.61 12 21.5 12 21.5Z"/>'), add: shp('heart') },
      { label: 'Hexagon', icon: ico('<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/>'), add: shp('polygon', { name: 'Hexagon', extra: { sides: 6 } }) },
      { label: 'Pentagon', icon: ico('<path d="M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z"/>'), add: shp('polygon', { name: 'Pentagon', extra: { sides: 5 } }) },
      { label: 'Diamond', icon: ico('<path d="M12 3l8 9-8 9-8-9z"/>'), add: shp('polygon', { name: 'Diamond', extra: { sides: 4 } }) },
      { label: 'Plus', icon: ico('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'), add: shp('plus') },
      { label: 'Pie', icon: ico('<path d="M12 12V3a9 9 0 1 1-9 9 9 9 0 0 1 2.6-6.4z"/>'), add: shp('pie') },
      { label: 'Semicircle', icon: ico('<path d="M3 16a9 9 0 0 1 18 0z"/>'), add: shp('semicircle') },
      { label: 'Arc', icon: ico('<path d="M18.5 17.5A8.5 8.5 0 1 0 5 16"/>'), add: shp('arc') },
      { label: 'Ring', icon: ico('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>'), add: shp('ring') },
      { label: 'Arrow', icon: ico('<path d="M3 10h9V6l8 6-8 6v-4H3z"/>'), add: shp('arrow') },
      { label: 'Chevron', icon: ico('<path d="M4 4h7l8 8-8 8H4l7-8z"/>'), add: shp('chevron') },
      { label: 'Trapezoid', icon: ico('<path d="M7.5 5h9L21 19H3z"/>'), add: shp('trapezoid') },
      { label: 'Parallelogram', icon: ico('<path d="M8 5h13l-5 14H3z"/>'), add: shp('parallelogram') },
      { label: 'Line', icon: ico('<path d="M4 12h16"/>'), add: shp('line') },
      { label: 'Polygon', icon: ico('<path d="M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z"/><circle cx="12" cy="12" r="1.6"/>'), add: shp('polygon') },
    ].concat(LIB_SHAPES.map(function (s) { return { label: s[1], icon: icoPoly(s[0]), add: shp(s[0], { name: s[1] }) }; })) },
    { key: 'media', label: 'Media', icon: ico('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M4 18l5-5 4 3 3-2 4 4"/>'), options: function () {
      var base = [
        { label: 'Import…', icon: ico('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'), add: fileImport },
        { label: 'Sample clip', icon: ico('<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 9.5h16M9 5v4.5M15 5v4.5"/>'), add: function () { FM.addSampleClip && FM.addSampleClip(); } },
        { label: 'AI Scene', emoji: '✨', add: function () { FM.aiPanel && FM.aiPanel.show(); } },
      ];
      // …then everything you've imported before, newest first. One tap re-adds it — no picker, no
      // trip through the Photos app. (A browser can't read the camera roll; this is the closest
      // thing that actually works, and after the first import it behaves the same.)
      libEntries(false).forEach(function (o) { base.push(o); });   // songs are filed under Audio, not here
      return base;
    } },
    { key: 'audio', label: 'Audio', icon: ico('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'), options: function () {
      // Songs you've already imported live HERE, newest first, one tap to drop another copy on the
      // timeline — exactly how the Media tab has always treated clips and photos (Ezra: "when you add
      // a song like adding media it stays in the audios section"). They used to land in Media, mixed
      // in among the video thumbnails with no artwork to tell them apart.
      return [{ label: 'Import audio…', icon: ico('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'), add: audioImport }]
        .concat(libEntries(true));
    } },
    // "Elements" (was "Object / Element" — Ezra). Elements are now a first-class thing with their own
    // section on Home, so the tab is named after them rather than after the odds and ends beside them.
    { key: 'object', label: 'Elements', icon: ico('<path d="M10 3l5.5 9H4.5z"/><circle cx="16.5" cy="15.5" r="4.5"/>'), options: function () {
      var base = [
        { label: 'Camera', icon: ico('<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>'), add: function () { FM.addCameraLayer && FM.addCameraLayer(); } },
        { label: 'Null', icon: ico('<rect x="5" y="5" width="14" height="14" rx="1" stroke-dasharray="3 2"/><path d="M9 12h6M12 9v6"/>'), add: function () { FM.addNullLayer && FM.addNullLayer(); } },
        { label: 'Adjustment', icon: ico('<circle cx="12" cy="12" r="8"/><path d="M4 12h16"/>'), add: function () { FM.addAdjustmentLayer && FM.addAdjustmentLayer(); } },
        // An EMPTY group: grouping used to require selecting two layers first, so there was no way to
        // make the container and then fill it. Drag layers onto it, or parent them to it.
        { label: 'Empty group', icon: ico('<rect x="3" y="6" width="18" height="14" rx="2" stroke-dasharray="3 2"/><path d="M8 13h8M12 9v8"/>'), add: function () { FM.addEmptyGroup && FM.addEmptyGroup(); } },
        // …and the way to MAKE an element, sitting with the elements themselves instead of only in a
        // ⋯ menu two levels away.
        { label: 'Save selection as element…', icon: ico('<path d="M12 3l2.6 6 6.4.5-4.9 4.2 1.5 6.3L12 16.8 6.4 20l1.5-6.3L3 9.5 9.4 9z"/><path d="M19 17v5M16.5 19.5h5"/>'), add: function () { FM.saveElementPrompt && FM.saveElementPrompt(); } },
      ];
      // The user's saved elements USED to be pushed onto this same list, so three structural layer
      // types and every element you had ever saved sat loose in one flat grid (Ezra: "make sure all
      // the elements are grouped together and not siting loose in the same menu that holds camera and
      // all that"). They live behind one button now, which opens a real browser with search.
      var saved = (FM.elements ? FM.elements.list() : []) || [];
      base.push({
        label: saved.length ? 'Browse elements (' + saved.length + ')' : 'Browse elements',
        icon: ico('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>'),
        add: function () {
          if (FM.elementsBrowser) FM.elementsBrowser.open();
          else if (FM.toast) FM.toast('Elements browser unavailable');
        },
      });
      return base;
    } },
    { key: 'template', label: 'Template', icon: ico('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/>'), options: function () {
      var out = (FM.templates ? FM.templates.list() : []).map(function (t) {
        return { label: t.name, icon: ico('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/>'),
          add: async function () { const ok = await FM.templates.insertInto(t.id); if (FM.toast) FM.toast(ok === false ? 'Template data missing \u2014 re-save it from a project' : 'Inserted \u201c' + t.name + '\u201d'); } };   // await the result \u2014 insertInto returns false when the IDB pack was evicted; the toast used to lie
      });
      if (!out.length) out.push({ label: 'No templates yet', icon: ico('<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2"/>'), add: function () { if (FM.toast) FM.toast('Save one from the home screen: project card \u2192 \u22ef \u2192 Save as template'); } });
      return out;
    } },
  ];

  // QUICK-ADD rail — one tap spawns/starts immediately. The instant-spawn tools live together on one
  // row ([another app]): Text · Captions · Freehand Drawing · Vector Drawing. On a phone this rail is always
  // visible, so Freehand Drawing is easy to find (it used to be a top tab that scrolled off-screen).
  // Captions sits directly under Text (Ezra): it spawns instantly like the rest of the rail and it is
  // a text tool, so burying it in the Media tab next to Import was the wrong shelf.
  var INSTANT = [
    { label: 'Text', icon: ico('<path d="M6 5h12M12 5v14M9 19h6"/>'), add: function () { FM.addTextLayer && FM.addTextLayer(); } },
    { label: 'Captions', icon: ico('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 11h3M7 14.5h6M14 11h3"/>'), add: function () { FM.addCaptionLayer && FM.addCaptionLayer(); } },
    { label: 'Freehand Drawing', icon: ico('<path d="M3 17.5s3-8 6-8 2 5 5 5 4-9 7-9"/><path d="M14 20l3-1 1-3-8 0z"/>'), add: function () { FM.startDraw && FM.startDraw('freehand'); } },
    { label: 'Vector Drawing', icon: ico('<path d="M5 19l4-1 9-9-3-3-9 9z"/><circle cx="5" cy="19" r="1.6"/><circle cx="18" cy="6" r="1.6"/>'), add: function () { FM.startDraw && FM.startDraw('vector'); } },
  ];

  var _startTab = null;   // set by openTab() so a keyboard shortcut can jump straight to a tab

  function fmtDur(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  // Demo mode blanks anything that would expose the user's own files on a screen recording: the
  // preview frame AND the filename (which is often just as revealing).
  function demo() { return !!(FM.settings && FM.settings.get('demoMode')); }

  function card(item, cls, iconOnly) {
    var b = document.createElement('button');
    b.className = cls; b.type = 'button';
    var hidden = item.mid && demo();
    var label = hidden ? (item.kind === 'video' ? 'Video' : item.kind === 'audio' ? 'Audio' : 'Photo') : item.label;
    b.title = label;
    var ic = document.createElement('span'); ic.className = 'addmenu-ic';
    ic.innerHTML = item.emoji ? '<span class="add-emoji">' + item.emoji + '</span>' : item.icon;   // trusted literals only (ico()/emoji)
    b.appendChild(ic);
    // Library tiles show the actual frame, loaded lazily (IDB → cached). Never in demo mode.
    if (item.mid && !hidden && FM.mediaLib) {
      b.classList.add('addmenu-media');
      FM.mediaLib.getThumb(item.mid).then(function (url) {
        if (!url || !b.isConnected) return;
        var img = document.createElement('img');
        img.src = url; img.alt = ''; img.className = 'addmenu-thumb';
        b.insertBefore(img, b.firstChild);
        b.classList.add('has-thumb');
      });
      if ((item.kind === 'video' || item.kind === 'audio') && item.dur) {   // a song's length matters as much as a clip's
        var d = document.createElement('span'); d.className = 'addmenu-dur'; d.textContent = fmtDur(item.dur);
        b.appendChild(d);
      }
    }
    if (item.mid && hidden) b.classList.add('addmenu-media', 'addmenu-media--demo');
    if (!iconOnly) {   // shape cards are icon-only ([another app]) — the name lives in the tooltip
      var lb = document.createElement('span'); lb.className = 'addmenu-lbl';
      lb.textContent = label;   // element/template/file names are USER input — textContent, never innerHTML (#r3)
      b.appendChild(lb);
    }
    return b;
  }

  FM.addMenu = {
    // container: where to render. opts: { variant: 'panel' | 'sheet', onAfterAdd, onClose }
    render: function (container, opts) {
      opts = opts || {};
      var variant = opts.variant || 'panel';
      var after = function () { if (opts.onAfterAdd) opts.onAfterAdd(); };
      container.innerHTML = '';

      var root = document.createElement('div');
      root.className = 'addmenu addmenu--' + variant;

      var main = document.createElement('div'); main.className = 'addmenu-main';
      var tabsEl = document.createElement('div'); tabsEl.className = 'addmenu-tabs';
      var bodyEl = document.createElement('div'); bodyEl.className = 'addmenu-body';
      var active = _startTab || TABS[0].key; _startTab = null;

      function drawBody() {
        bodyEl.innerHTML = '';
        var tab = TABS.filter(function (t) { return t.key === active; })[0] || TABS[0];
        var opts = typeof tab.options === 'function' ? tab.options() : (tab.options || []);   // Elements/Templates lists are live
        var iconOnly = tab.key === 'shape';   // [another app]: shape grid is icon-only (name = tooltip) \u2192 bigger art, denser grid
        function makeCard(o) {
          var c = card(o, 'addmenu-card' + (iconOnly ? ' addmenu-card--ico' : ''), iconOnly);
          c.addEventListener('click', function () { if (!c._longPressed) { o.add(); after(); } c._longPressed = false; });
          if (o.elementId) c.addEventListener('contextmenu', function (ev) {   // desktop: right-click removes a saved element
            ev.preventDefault();
            if (confirm('Delete element \u201c' + o.label + '\u201d?')) { FM.elements.remove(o.elementId); drawBody(); }
          });
          // Library tile: right-click (PC) or long-press (phone) takes it out of the library. The
          // FILE isn't deleted from any project that uses it \u2014 this only forgets the shortcut.
          if (o.mid) {
            var forget = function () {
              if (!confirm('Remove this from your media library?\n\nProjects already using it keep it.')) return;
              FM.mediaLib.remove(o.mid); drawBody();
            };
            c.addEventListener('contextmenu', function (ev) { ev.preventDefault(); forget(); });
            var t = null;
            var cancel = function () { if (t) { clearTimeout(t); t = null; } };
            c.addEventListener('pointerdown', function () { cancel(); t = setTimeout(function () { c._longPressed = true; t = null; forget(); }, 550); });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { c.addEventListener(ev, cancel); });
          }
          return c;
        }
        // [another app]: the grid PAGES HORIZONTALLY (swipe sideways) with page dots \u2014 not a vertical scroll.
        /* ELEMENTS get a SEARCHABLE, SCROLLING list instead of the sideways pager. The pager is right
         * for a fixed catalogue you can learn by shape \u2014 the 40-odd shapes, the handful of objects \u2014
         * but your own elements are an open-ended pile you named yourself, and a page 2 you have to know
         * to swipe to is the same as not having them (Ezra: "it seems it can only fit one and then the
         * rest don't show... make a menu that has all of them, organised and easy to use if you have a
         * lot of elements, with a search bar"). */
        if (tab.key === 'object') {
          bodyEl.classList.add('addmenu-body--list');
          var q = '';
          var search = document.createElement('input');
          search.type = 'text'; search.className = 'addmenu-search'; search.placeholder = 'Search elements\u2026';
          search.spellcheck = false; search.autocomplete = 'off';
          var listWrap = document.createElement('div'); listWrap.className = 'addmenu-list';
          var paint = function () {
            listWrap.innerHTML = '';
            var ql = q.trim().toLowerCase();
            var shown = ql ? opts.filter(function (o) { return String(o.label || '').toLowerCase().indexOf(ql) >= 0; }) : opts;
            if (!shown.length) {
              var none = document.createElement('div'); none.className = 'addmenu-none';
              none.textContent = 'Nothing matches \u201c' + q.trim() + '\u201d';
              listWrap.appendChild(none); return;
            }
            var g = document.createElement('div'); g.className = 'addmenu-grid';
            shown.forEach(function (o) { g.appendChild(makeCard(o)); });
            listWrap.appendChild(g);
          };
          search.addEventListener('input', function () { q = search.value; paint(); });
          bodyEl.appendChild(search); bodyEl.appendChild(listWrap); paint();
          return;
        }
        var perPage = iconOnly ? (variant === 'sheet' ? 15 : 18) : (variant === 'sheet' ? 9 : 12);   // shapes 5\u00d73 / 6\u00d73; others 3\u00d73 / 4\u00d73
        var pager = document.createElement('div'); pager.className = 'addmenu-pager';
        for (var i = 0; i < opts.length; i += perPage) {
          var page = document.createElement('div'); page.className = 'addmenu-page';
          var grid = document.createElement('div'); grid.className = 'addmenu-grid' + (iconOnly ? ' addmenu-grid--ico' : '');
          opts.slice(i, i + perPage).forEach(function (o) { grid.appendChild(makeCard(o)); });
          page.appendChild(grid); pager.appendChild(page);
        }
        bodyEl.appendChild(pager);
        var pageCount = Math.max(1, Math.ceil(opts.length / perPage));
        if (pageCount > 1) {
          var dots = document.createElement('div'); dots.className = 'addmenu-dots';
          for (var d = 0; d < pageCount; d++) { var dot = document.createElement('span'); dot.className = 'addmenu-dot' + (d === 0 ? ' on' : ''); dots.appendChild(dot); }
          bodyEl.appendChild(dots);
          pager.addEventListener('scroll', function () {
            var idx = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
            var ds = dots.querySelectorAll('.addmenu-dot');
            for (var k = 0; k < ds.length; k++) ds[k].classList.toggle('on', k === idx);
          });
        }
      }

      TABS.forEach(function (t) {
        var tb = document.createElement('button');
        tb.type = 'button'; tb.title = t.label;
        tb.className = 'addmenu-tab' + (t.key === active ? ' active' : ''); tb.dataset.key = t.key;
        tb.innerHTML = '<span class="addmenu-ic">' + t.icon + '</span><span class="addmenu-lbl">' + t.label + '</span>';
        tb.addEventListener('click', function () {
          active = t.key;
          var all = tabsEl.querySelectorAll('.addmenu-tab');
          for (var i = 0; i < all.length; i++) all[i].classList.remove('active');
          tb.classList.add('active');
          drawBody();
        });
        tabsEl.appendChild(tb);
      });
      main.appendChild(tabsEl); main.appendChild(bodyEl); drawBody();

      var side = document.createElement('div'); side.className = 'addmenu-side';
      INSTANT.forEach(function (it) {
        var c = card(it, 'addmenu-card addmenu-quick');
        c.addEventListener('click', function () { it.add(); after(); });
        side.appendChild(c);
      });
      if (variant === 'sheet' && opts.onClose) {
        var x = document.createElement('button');
        x.className = 'addmenu-close'; x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.textContent = '✕';
        x.addEventListener('click', opts.onClose);
        side.appendChild(x);
      }

      root.appendChild(main); root.appendChild(side);
      container.appendChild(root);
    },
    // number-key shortcut targets
    TAB_KEYS: TABS.map(function (t) { return t.key; }),   // 1-5 → Shape / Media / Audio / Object / Template
    // Open the Add menu on a specific tab (deselects on PC so the inspector shows it).
    openTab: function (key) {
      if (!key) return;
      _startTab = key;
      var hasSel = FM.scene && (FM.scene.selectedId || (FM.scene.selectedIds && FM.scene.selectedIds.length));
      if (hasSel && FM.selectLayer) FM.selectLayer(null);           // deselect → inspector re-renders the Add menu (reads _startTab)
      else if (FM.inspector) FM.inspector.refresh();                // already showing → re-render on the chosen tab
      var b = document.querySelector('.addmenu-tab[data-key="' + key + '"]');   // fallback: switch tab in place
      if (b && !b.classList.contains('active')) b.click();
      _startTab = null;
    },
    // Shift+1..4 → the instant rail: Text / Captions / Freehand Drawing / Vector Drawing.
    instant: function (i) { if (INSTANT[i]) INSTANT[i].add(); },
  };
})(window.FM);
