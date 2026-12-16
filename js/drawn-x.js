/* FreeMotion — ONE drawn ✕ for every close and delete button (queue 965), and, since #1255, the app's own drawn icons (FM.ICON, at
 * the foot of this file) and the cog named inside a sentence (FM.IC.cog, FM.lineInto).
 *
 * Ezra, 26 Sep, on the Settings panel's close button: "Redesign the X for this menu and make it actually look good or
 * just use the same design that you're gonna use for the other ex … the one for when you're searching stuff". His pick
 * was B — the search box's drawn ✕ (#951) at 28px — and his yes to the sweep: every text ✕ in the app gets the same one.
 *
 * WHY DRAWN. A ✕ typed as text is placed by the FONT: it sat a pixel low as a thin speck in the search box (#951), and
 * the same glyph did the same in ten more buttons. A disc and a cross drawn in a 22-unit box are centred by geometry,
 * so one helper gives every button the same centred mark, sized to fit it.
 *
 * Built with createElementNS — constant markup, no text from anywhere — and the button keeps its own type, title,
 * aria-label and click handler; only its CONTENT changes. The colours are the search ✕'s: the dark defaults in
 * styles.css (.fm-x-disc / .fm-x-cross) and the light-Home disc in theme-glass.css. Loaded before every file that
 * builds one of these buttons (index.html), and every caller checks FM.drawnX first, so a missing file degrades to the
 * old text ✕ rather than to an empty button. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  FM.drawnX = function (btn, size) {
    if (!btn) return btn;
    const px = String(size || 22);
    btn.textContent = '';
    btn.classList.add('fm-x');
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 22 22');
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('aria-hidden', 'true');
    const disc = document.createElementNS(NS, 'circle');
    disc.setAttribute('class', 'fm-x-disc');
    disc.setAttribute('cx', '11'); disc.setAttribute('cy', '11'); disc.setAttribute('r', '11');
    const cross = document.createElementNS(NS, 'path');
    cross.setAttribute('class', 'fm-x-cross');
    cross.setAttribute('d', 'M7.6 7.6l6.8 6.8M14.4 7.6l-6.8 6.8');
    svg.appendChild(disc);
    svg.appendChild(cross);
    btn.appendChild(svg);
    /* The ✕ WAS the accessible name of a button with no label; the drawing is aria-hidden, so name it. */
    if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', btn.title || 'Close');
    return btn;
  };

  /* ═══ #1255: THE APP'S OWN DRAWN ICONS, where a character stood that a phone draws as a colour emoji ═══════════════════════════
   * His words, 23 Nov: "no emojis on text or buttons anywhere in the app. Design our own icons instead." A play triangle, a two-way
   * arrow, a cog and a warning sign are ordinary characters on a PC and COLOUR EMOJI on an iPhone, so a typed one is an emoji in
   * practice. These are from the set he passed on 24 Nov ("the pen could definitely be different. The rest are fine"; the pen is not
   * here), each drawn in a 24-unit box in the text's own colour. Only the ones the app draws through this table are in it.
   * ONE DRAWING PER THING (his words on the Templates icon, 24 Nov: "I just want them to be consistent"): `template` is the Stacked
   * cards he picked for every Templates spot, and `tutorial` and `element` are Home's own tab icons, so an empty tab's mark is its
   * tab's picture and not a near-copy of it. A test compares Home's tabs and the Add menu's Template tab with this table.
   * FM.iconHTML(name, cls) is the markup and FM.drawnIcon(name, cls) the element: constant strings, nothing from anywhere else. A
   * name that is not in the table gives '' and null, so a mistyped name draws nothing instead of a wrong picture (tests read the
   * names the callers pass). */
  FM.ICON = {
    play: '<path d="M8.5 5.8v12.4a.8.8 0 0 0 1.2.7l9.9-6.2a.8.8 0 0 0 0-1.4L9.7 5.1a.8.8 0 0 0-1.2.7z"/>',
    tutorial: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m10 8 6 4-6 4z"/>',   // Home's Tutorials tab, the same drawing (index.html)
    template: '<path d="M7.5 7.5V5a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2h-1.5"/><rect x="3" y="7.5" width="14.5" height="13.5" rx="2.5"/><path d="M8.6 11.5v5.5l4.5-2.75z"/>',
    element: '<path d="M7 3 3 10h8z"/><rect x="3" y="15" width="8" height="6" rx="1.2"/><circle cx="17.5" cy="17.5" r="3.5"/><path d="M15 3h6v6h-6z"/>',   // Home's Elements tab, the same drawing (index.html)
    move: '<path d="M4 12h16"/><path d="M7.5 8.5 4 12l3.5 3.5"/><path d="M16.5 8.5 20 12l-3.5 3.5"/>',
    cog: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  };
  FM.iconHTML = function (name, cls) {
    const d = Object.prototype.hasOwnProperty.call(FM.ICON, name) ? FM.ICON[name] : '';
    if (!d) return '';
    return '<svg class="fm-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
  };
  FM.drawnIcon = function (name, cls) {
    const html = FM.iconHTML(name, cls);
    if (!html) return null;
    const t = document.createElement('template');
    t.innerHTML = html;
    return t.content.firstChild;
  };
  /* #1255 EM2, THE REST OF THE SET (his words on the sheet, 24 Nov: "the pen could definitely be different. The rest are fine"). Each is
     the EM sheet's own drawing (text/EM-icons-{dark,light}), copied, never retyped: 24 grid, 1.6 stroke, round ends; a part the sheet
     fills (its .fill and .dot) carries its fill here, so it is one colour with its line. next and caretRight are back and caret turned
     the other way. The pen is not here: Q4 is still his. As above, only the ones the app draws are in the table: the sheet's keyframe
     diamonds, refresh, paste graph and warning wait for the places that will draw them, and its spark and Send are drawn by Ask & edit's
     own boards (tools/look/layout/ai.css). */
  Object.assign(FM.ICON, {
    star: '<path fill="currentColor" d="M12 3.5l2.63 5.32 5.87.86-4.25 4.14 1 5.85L12 16.9l-5.25 2.77 1-5.85L3.5 9.68l5.87-.86z"/>',
    starOff: '<path d="M12 3.5l2.63 5.32 5.87.86-4.25 4.14 1 5.85L12 16.9l-5.25 2.77 1-5.85L3.5 9.68l5.87-.86z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    swap: '<path d="M4 8h15"/><path d="M15.5 4.5 19 8l-3.5 3.5"/><path d="M20 16H5"/><path d="M8.5 12.5 5 16l3.5 3.5"/>',
    grip: '<circle fill="currentColor" stroke="none" cx="9" cy="6" r="1.5"/><circle fill="currentColor" stroke="none" cx="15" cy="6" r="1.5"/><circle fill="currentColor" stroke="none" cx="9" cy="12" r="1.5"/><circle fill="currentColor" stroke="none" cx="15" cy="12" r="1.5"/><circle fill="currentColor" stroke="none" cx="9" cy="18" r="1.5"/><circle fill="currentColor" stroke="none" cx="15" cy="18" r="1.5"/>',
    more: '<circle fill="currentColor" stroke="none" cx="5.5" cy="12" r="1.6"/><circle fill="currentColor" stroke="none" cx="12" cy="12" r="1.6"/><circle fill="currentColor" stroke="none" cx="18.5" cy="12" r="1.6"/>',
    back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    next: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    caret: '<path d="M6.5 9.5 12 15l5.5-5.5"/>',
    caretRight: '<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
    top: '<path d="M5 4.5h14"/><path d="M12 20V9"/><path d="M7.5 13.5 12 9l4.5 4.5"/>',
    bottom: '<path d="M5 19.5h14"/><path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/>',
    none: '<circle cx="12" cy="12" r="8"/><path d="M6.4 17.6 17.6 6.4"/>',
    /* the sheet's Sort order mark is one two-way drawing (a down arrow at x 8 beside an up arrow at x 16); a sort shows ONE way at a
       time, so it is taken apart, the logger's call of 7 Dec: sortDown is its down half and sortUp its up half, each the sheet's own
       strokes moved 4 units to the middle of the grid, nothing redrawn */
    sortDown: '<path d="M12 4.5v15"/><path d="M8.5 16 12 19.5l3.5-3.5"/>',
    sortUp: '<path d="M12 19.5v-15"/><path d="M8.5 8 12 4.5 15.5 8"/>',
    nofill: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M5.2 18.8 18.8 5.2"/>',
  });
  /* #1255 EM2: a typed sign inside a line of words, drawn where it stands. Each text node of EL that holds CH is split round it: the
     drawing (NAME, from the table above) goes in the sign's place, and the sign itself stays beside it for a screen reader only
     (.fm-sr-only), so the line's words and its text are what they were. Built from nodes; the rest of the line is never markup. */
  FM.drawSignIn = function (el, ch, name, cls) {
    if (!el || !ch || !FM.drawnIcon) return 0;
    let n = 0;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), hits = [];
    for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.nodeValue.indexOf(ch) >= 0 && !(t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('fm-sr-only'))) hits.push(t);
    hits.forEach(function (t) {
      const parts = t.nodeValue.split(ch), frag = document.createDocumentFragment();
      parts.forEach(function (p, i) {
        if (p) frag.appendChild(document.createTextNode(p));
        if (i === parts.length - 1) return;
        const mark = FM.drawnIcon(name, cls || 'fm-ic-sign');
        if (mark) { mark.setAttribute('data-em', name); frag.appendChild(mark); }
        const say = document.createElement('span');
        say.className = 'fm-sr-only';
        say.textContent = ch;
        frag.appendChild(say);
        n++;
      });
      t.parentNode.replaceChild(frag, t);
    });
    return n;
  };

  /* AN ICON NAMED INSIDE A SENTENCE ("Change it in [the cog] → Canvas"). The sentence carries ONE private-use character for the icon
     (FM.IC.cog), so it is still a plain string wherever it travels. The two places that show such a line, FM.toast and FM.ask's
     message, hand it to FM.lineInto, which draws the icon and writes the button's own name beside it for a screen reader (hidden,
     .fm-sr-only); whatever can only take plain text (the spoken copy of a toast) uses FM.lineWords. A line that names no icon is set
     as text, exactly as before, so the 240-odd other toasts are untouched. Built from nodes, never from markup: the rest of the
     line may be a project's name. */
  const LINE_IC = { '\uE1C0': ['cog', 'Settings'] };   // the cog button's own name (index.html #btn-settings)
  const LINE_RE = /([\uE1C0])/;
  FM.IC = { cog: '\uE1C0' };
  /* #1255 S71b (EM): the cog named in a line that reaches Simple too (the storage-full toast and question, the capped-size toast): the
     drawn cog's mark while the new look is on, today's typed sign with the look off, so with the look off every such line is as it was.
     The one place in the app that types the sign: the lines that name the cog ask it and type none of their own (the 1255 emoji test's
     owed list, 15 Dec), with the word Settings only if this file never loaded. */
  FM.cogMark = function () { return (FM.newLook && FM.newLook.on && FM.newLook.on()) ? FM.IC.cog : '\u2699'; };
  FM.lineWords = function (text) {
    return String(text == null ? '' : text).replace(/[\uE1C0]/g, function (ch) { return LINE_IC[ch][1]; });
  };
  FM.lineInto = function (el, text) {
    text = String(text == null ? '' : text);
    if (!LINE_RE.test(text)) { el.textContent = text; return el; }
    el.textContent = '';
    const line = document.createElement('span');   // ONE box: shown in a flex row (a tappable toast is one) the words keep their spaces
    text.split(LINE_RE).forEach(function (part) {
      if (!part) return;
      const ic = LINE_IC[part];
      if (!ic) { line.appendChild(document.createTextNode(part)); return; }
      const mark = FM.drawnIcon(ic[0], 'fm-ic-inline');
      if (mark) line.appendChild(mark);
      const word = document.createElement('span');
      word.className = 'fm-sr-only';
      word.textContent = ic[1];
      line.appendChild(word);
    });
    el.appendChild(line);
    return el;
  };
})(window.FM);
