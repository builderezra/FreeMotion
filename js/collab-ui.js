/* FreeMotion — live collaboration (queue 921), STAGE S3: every surface a person can see or touch.
 * Spec §19 (surfaces), §18.1 (profile), §12.1/§12.2 (lifecycle), §14.5 (connection codes), §23 (solo).
 *
 * ⚠️ NOTHING IN THIS FILE RUNS UNTIL LABS IS ON. Not a listener, not a timer, not one element. Loading
 * it costs one parse and defines one object; `install()` is the only thing that builds DOM, and the only
 * caller is `syncLabs()`, which Settings calls when the switch moves and once at boot if it is already
 * on. §23's promise to a solo user is literal and the suite measures it: with Labs off there is no
 * `#btn-share`, no `#hm-join-btn`, no card, no scrim and no interval.
 *
 * 📐 DECIDED AGAINST §23's OWN WORDING, and §23 has been updated. It says "no collab DOM exists… and
 * `#btn-share` stays `.hidden`", which cannot both be true — a hidden button is DOM. §4.2 wanted the
 * button written into index.html's markup. Built here instead, on install, and removed on uninstall:
 *   · the stronger promise is the one a person could check, and "there is no share button in the page"
 *     is checkable in one line from the suite, where "there is one but it has a class on it" is one CSS
 *     regression away from being false;
 *   · the S2 inertness test asserts `!document.getElementById('btn-share')` and it stays true unchanged,
 *     which is worth more than saving eight lines of DOM building.
 *
 * ⚠️ …WITH ONE DRAWING THAT RUNS WITH LABS OFF (queue 945): the Friends block in Canvas settings on a phone and a PC (#978) is static
 * markup in index.html, and opening it with Labs off draws — into THAT block, with no collab id, no scrim, no listener and
 * no timer — one explanation and the one switch that turns live sharing on (U.renderFriends → drawLabsOff).
 *
 * 📐 …AND TWO DOORS, SINCE #967 BATCH 2 (§23 relaxed, his pick). Asked "is it OK to show one sharing door while the
 * feature is off?", the recommended answer he builds by was yes: one button that only opens the explanation and the
 * switch, with no network and no listeners. That was the phone's person+ on the video (#btn-share) and Home's profile
 * menu Join action (#hm-join-btn remains the internal click target); #1243 G9 removed the person+, so with Labs off Home's
 * Join is the one door left, and the cog's Friends block explains the switch. Everything below still waits for the switch. The suite's rule for
 * it is `doors23` in tests/tests.js.
 *
 * ⚠️ EVERY PIECE OF TEXT THAT CAME FROM ANOTHER DEVICE GOES IN AS `textContent` (§14.9). Names and
 * colours are chosen on someone else's phone. There is no `innerHTML` in this file with peer data in
 * it — there is no `innerHTML` in this file at all — and the colour is matched against the palette
 * rather than trusted, so a hand-edited profile cannot put `url(javascript:…)` into a style attribute.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const C = FM.collab = FM.collab || {};
  const U = {};

  /* §18.1's palette. Fixed, and a colour that is not in it is not a colour: the guest's swatch is
     painted into a style attribute, so "any string he typed" would be an injection point, and a colour
     outside the set can also collide with the clip colours or vanish against the canvas. */
  const PALETTE = ['#ff6b6b', '#ff9f43', '#a3e635', '#a78bfa', '#f472b6', '#6366f1', '#d4a373', '#e879f9'];
  U.PALETTE = PALETTE;

  /* #967 B4 (J5-9): the third word is what the role MEANS, said wherever a role is picked — the menus read
     "Editor — can change anything"; the short word stays on the button that shows the choice. */
  const ROLES = [['editor', 'Editor', 'can change anything'], ['commenter', 'Commenter', 'can leave notes only'], ['viewer', 'Viewer', 'can only watch']];
  function roleItem(p) { return p[1] + ': ' + p[2]; }

  let installed = false;
  let joinBtn = null;
  let scrim = null, card = null;             // the one card on screen, whichever it is
  let bannerEl = null, bannerTimer = null;
  let knockQueue = [];                       // §19.3: requests queue one at a time
  let pendingKnock = null;
  let hostRoom = null;                       // { sid, sk, code, settings, members, blocked } for the project being shared
  let hostRoomPid = null;                    // …and WHICH project that is (see useRoom)
  /* ── S6 ── */
  let relay = null;                          // host: the rendezvous answering offers for hostRoom
  let recon = null;                          // guest: the §13.5 reconnect in progress
  let joinFlow = null;                       // guest: a link / room-code join in flight on the Join sheet
  let joinBusy = 0;                          // a join is building a session — resume must not start a second one
  let wakeLock = null;
  let ridMid = Object.create(null);          // host: member id (the token's) → the engine mid it has this session
  let hostOlder = null;                      // host: somebody newer knocked (§14.7) — { name, key }
  let newerClosed = Object.create(null);     // #1343: the newer builds whose line he closed while this session lasts (noteNewer)
  let versionNote = null;                    // guest: the owner refused a reconnect on version — { why }
  let resumeT = null;
  let booted = false;                        // #967: the boot has landed (Home or the editor) — see resumeOpen
  let bootResume = false;                    // #967 B3: the next resume is the boot's own (a reload landing in the editor)
  let resumeAsk = null;                      // #967 B3: { pid, p } while “Carry on sharing?” is being asked for that project
  let otherTab = null;                       // S8 review: the linked copy another tab is already reconnecting
  let docWatch = false;                      // visibilitychange + online, only while a relay or a reconnect runs
  /* ── S7 ── */
  let ckptTimer = null;                      // host: §12.4's "every 10 min if changed", only while sharing
  let ckptSig = null, ckptWhen = 0, lastCkTs = 0;
  let ckptClock = null;                      // test seam: ten real minutes is not a thing a suite waits out

  /* ═══ SMALL DOM HELPERS ═══════════════════════════════════════════════════════════════════════ */

  function el(tag, cls, text) {
    const d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }
  function btn(cls, text, fn) {
    const b = el('button', cls, text);
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  }

  /* ═══ PROFILE (§18.1) ═════════════════════════════════════════════════════════════════════════ */

  function cleanName(s) {
    /* §14.9: at most 32 characters, control characters stripped. Applied on the way IN as well as on
       the way out, so the stored profile is already safe and nothing downstream has to remember. */
    /* #1118: and never half a character (a cut inside an emoji leaves half of it, which a friend's screen draws as a broken box), and never a mark that
       turns the writing round (U+202A to 202E, U+2066 to 2069: a name that reads backwards). The joiner and U+200E/F stay: emoji and right-to-left names need them. */
    let t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, (C.LIMITS && C.LIMITS.NAME) || 32);
    if (/[\ud800-\udbff]$/.test(t)) t = t.slice(0, -1).trim();
    return t;
  }
  function cleanColor(c) {
    const s = String(c == null ? '' : c).toLowerCase();
    return PALETTE.indexOf(s) >= 0 ? s : null;
  }
  U.cleanName = cleanName;
  U.cleanColor = cleanColor;
  /* #967: THE COLOUR THE PROMPT WILL PRE-SELECT, picked once. The idle Friends row showed PALETTE[0] (red) while the
     prompt it opens pre-selected a random colour (orange), so the preview and the pick disagreed. One pick, both read it. */
  let suggested = null;
  function suggestColor() {
    if (!suggested) suggested = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    return suggested;
  }
  U._suggestColor = suggestColor;

  U.getProfile = function () {
    let p = null;
    try { p = JSON.parse(localStorage.getItem('fm.profile') || 'null'); } catch (e) { p = null; }
    if (!p || typeof p !== 'object') return null;
    const name = cleanName(p.name), color = cleanColor(p.color);
    if (!name || !color) return null;
    return { mk: typeof p.mk === 'string' ? p.mk : null, name: name, color: color };
  };
  U.setProfile = function (name, color) {
    const n = cleanName(name), c = cleanColor(color);
    if (!n || !c) return null;
    const old = U.getProfile();
    const p = { mk: (old && old.mk) || C.signal.b64url(C.signal.randomBytes(16)), name: n, color: c };
    try { localStorage.setItem('fm.profile', JSON.stringify(p)); } catch (e) {}
    window.dispatchEvent(new Event('fm:profile-change'));
    return p;
  };

  /* ═══ THE CARD SHELL ══════════════════════════════════════════════════════════════════════════
   * One scrim, one card, the `.fm-ask-card` family look (§19). The light/dark decision is made HERE at
   * open time and written as a class, for the reason ask.js spells out: `html[data-home="light"]` is on
   * the root and stays "light" inside the editor, which is dark whatever Home is set to — so the
   * question a body-level card has to ask is "is the light Home on screen right now". */
  let reopening = false;                     // closeCard() called by openCard(): a redraw, not a close
  function openCard(id, opts) {
    const o = opts || {};
    reopening = true;
    try { closeCard(); } finally { reopening = false; }
    scrim = el('div', 'collab-scrim');
    card = el('div', 'collab-card fm-ask-card');
    card.id = id;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', o.label || 'Work with friends');
    const home = document.getElementById('home-screen');
    const onLightHome = !!home && !home.classList.contains('hidden')
      && document.documentElement.getAttribute('data-home') === 'light';
    scrim.classList.toggle('collab-light', onLightHome);
    if (o.sheet !== false) card.classList.add('collab-sheet');
    scrim.appendChild(card);
    document.body.appendChild(scrim);
    /* ⚠️ S8 review: EVERY TOAST FROM A CARD WAS PAINTED UNDER IT. #toast is z 60 (205 on Home) and this scrim is
       222 — so "Link copied", "Code copied", the copy-failure fallback, the phone host's "keep FreeMotion
       open", a refused Follow and the Join sheet's Paste failure were all behind the card that caused them,
       and a tap looked like it did nothing (the S7 review fixed one row of this, Restore, and no others).
       While a card is up the toast is lifted above its scrim (styles.css `body.collab-card-open #toast`). */
    document.body.classList.add('collab-card-open');
    /* A tap outside closes the card ON CLICK, and only when the press began on the backdrop (queue 944) — the rule js/ask.js,
       Notes and the ? sheet already follow. Closing on pointerdown handed the rest of the tap to whatever was underneath: a
       second click on the Share button shut the card on the way down and opened it again on the way up. His words: "when I
       click on it to open it and click on the same button again to close it, it doesn't close it, it just reopens it". */
    let downOnScrim = false;
    scrim.addEventListener('pointerdown', function (e) { downOnScrim = e.target === scrim; });
    scrim.addEventListener('click', function (e) { if (e.target === scrim && downOnScrim && o.dismissable !== false) closeCard(); downOnScrim = false; });
    /* A modal owns Escape. Capture, like ask.js, because the editor's bare-key shortcuts do not check
       what has focus and Backspace deletes the selected layer. */
    card._esc = function (e) { if (e.key === 'Escape' && o.dismissable !== false) { e.preventDefault(); e.stopPropagation(); closeCard(); } };
    window.addEventListener('keydown', card._esc, true);
    if (o.anchor && FM.popFrom) card._unpop = FM.popFrom(card, o.anchor, { flavour: 'collab' });
    return card;
  }
  function closeCard() {
    if (!card) return;
    /* #967: the Share card closing in the middle of the five-character check is an answer — "not let in", said. */
    if (!reopening && card.id === 'collab-share') abandonSas();
    /* #972: a real close (not a redraw) — the next opening starts frosted. Only the Share card holds the invite. */
    if (!reopening && card.id === 'collab-share') veilInvite();
    if (card._esc) window.removeEventListener('keydown', card._esc, true);
    if (card._unpop) { try { card._unpop(); } catch (e) {} }
    if (card._onclose) { const f = card._onclose; card._onclose = null; try { f(); } catch (e) {} }
    if (scrim && scrim.parentNode) scrim.parentNode.removeChild(scrim);
    scrim = null; card = null;
    document.body.classList.remove('collab-card-open');
  }
  U.close = function () { closeAny(); };   // queue 945: closes the Friends block too (defined below)
  U.openCard = function (id) { return document.getElementById(id); };
  /* ⚠️ S8 review: A CARD'S MIDDLE SCROLLS; ITS BUTTONS DO NOT. The card is capped at 82svh and had no scroller of
     its own (only the Share panel built one), so on a 667 px phone — or in iPhone Safari, where 82svh is about
     545 px — the Join sheet's code step pushed Cancel and Join below the screen, and the scanner, the one child
     that could shrink, cut off its own instructions. Everything between the title and the actions goes in
     here; the actions stay on the card, always on screen. */
  function bodyOf(c) {
    const b = el('div', 'cs-body cj-body');
    c.appendChild(b);
    return b;
  }

  /* ═══ 1. THE PROFILE PROMPT (§18.1) ═══════════════════════════════════════════════════════════
   * Asked at the first Share or Join and never again. Resolves the profile, or null if he backed out. */
  U.profile = function (opts) {
    const o = opts || {};
    const have = U.getProfile();
    if (have && !o.force) return Promise.resolve(have);
    return new Promise(function (resolve) {
      const c = openCard('collab-profile', { label: 'What should others see?' });
      let done = false;
      c._onclose = function () { if (!done) resolve(null); };
      c.appendChild(el('div', 'fm-ask-title', 'What should others see?'));
      const pb = bodyOf(c);
      const input = el('input', 'fm-ask-input collab-name');
      input.type = 'text';
      input.maxLength = (C.LIMITS && C.LIMITS.NAME) || 32;
      input.placeholder = 'Your name';
      input.setAttribute('aria-label', 'Your name');
      input.setAttribute('enterkeyhint', 'done');   // the phone keyboard's return key says what it does, as ask.js's does
      input.value = (have && have.name) || '';
      pb.appendChild(input);
      const row = el('div', 'collab-swatches');
      let picked = (have && have.color) || suggestColor();
      PALETTE.forEach(function (hex) {
        const s = btn('collab-swatch', '', function () {
          picked = hex;
          row.querySelectorAll('.collab-swatch').forEach(function (x) {
            const on = x === s;
            x.classList.toggle('on', on);
            x.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        });
        s.style.background = hex;
        s.setAttribute('aria-label', 'Colour ' + hex);
        s.setAttribute('aria-pressed', hex === picked ? 'true' : 'false');
        if (hex === picked) s.classList.add('on');
        row.appendChild(s);
      });
      pb.appendChild(row);
      const err = el('div', 'collab-err hidden');
      pb.appendChild(err);
      const acts = el('div', 'fm-ask-actions');
      acts.appendChild(btn('fm-ask-cancel', 'Cancel', function () { closeCard(); }));
      const cont = btn('fm-ask-ok accent collab-continue', 'Continue', function () {
        const p = U.setProfile(input.value, picked);
        if (!p) {
          err.textContent = cleanName(input.value) ? 'Pick one of the colours.' : 'Type a name so people know who you are.';
          err.classList.remove('hidden');
          input.focus();
          return;
        }
        done = true;
        closeCard();
        resolve(p);
      });
      acts.appendChild(cont);
      /* #967: RETURN FINISHES IT. On an iPhone the keyboard's return key is the natural finish, and it did nothing —
         measured: "Mia" typed, Return, the card still up and no profile saved. Enter presses Continue, exactly as
         ask.js answers Enter; an IME confirming a word is not an answer. */
      input.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        cont.click();
      });
      c.appendChild(acts);
      input.focus();
      try { input.select(); } catch (e) {}
    });
  };

  /* ═══ THE HOST RECORD (§12.1, §12.4) ══════════════════════════════════════════════════════════ */

  function hostKey(pid) { return 'fm.collab.host.' + pid; }
  function loadRoom(pid) {
    let r = null;
    try { r = JSON.parse(localStorage.getItem(hostKey(pid)) || 'null'); } catch (e) { r = null; }
    if (!r || r.v !== 1 || !r.sid) return null;
    r.settings = r.settings || {};
    /* Members are keyed by the id their token is filed under (`r` + 16 hex). A hand-edited record is
       read through an own-property check everywhere, never `members[x]` on a string from a peer. */
    r.members = (r.members && typeof r.members === 'object') ? r.members : {};
    r.blocked = Array.isArray(r.blocked) ? r.blocked : [];
    /* S6 review: the tokens of members he removed, kept ONLY so the refusal their device gets can be signed
       (collab-signal.js `failSigned`) — a removed phone is then told so, and nobody else can say it. */
    r.revoked = (r.revoked && typeof r.revoked === 'object' && !Array.isArray(r.revoked)) ? r.revoked : {};
    r.told = (r.told && typeof r.told === 'object' && !Array.isArray(r.told)) ? r.told : {};
    if (typeof r.codeAt !== 'number') r.codeAt = 0;
    if (typeof r.hub !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(r.hub)) {
      r.hub = C.signal.b64url(C.signal.randomBytes(16));
      saveRoom(pid, r);
    }
    /* 📐 A ROOM FROM BEFORE S6 GETS ITS CODE — AND "ASK ME FIRST" — THE FIRST TIME IT IS READ. S3 saved
       `ask:false` into every room because the only way in was a code the owner read out himself (see
       newRoom). S6 adds the invite link, which can be forwarded, and D5 says the owner is asked before an
       unknown person gets in. A stored `false` from S3 is S3's default, not a choice he made about links,
       and there is no way to tell the two apart — so the safer answer wins, once, and the switch is right
       there in the panel. */
    if (!C.signal.normRoomCode(r.code)) {
      r.code = C.signal.newRoomCode();
      r.settings.ask = true;
      saveRoom(pid, r);
    }
    return r;
  }
  /* The highest mid this room has handed out, kept on the record so the next session mints past it (S7 review). */
  function noteMidTop(s) {
    if (!hostRoom || !s || !s.midTop) return;
    const top = s.midTop();
    if (!(top <= (hostRoom.midTop || 0))) hostRoom.midTop = top;
    saveRoom(hostRoomPid || currentPid(), hostRoom);
  }
  function saveRoom(pid, r) {
    if (r && r === hostRoom && hostRoomPid) pid = hostRoomPid;   // #1118: the open room is written under its own project, whatever is on screen: a friend let in a moment after he opened another one put this room's link, keys and people under that one, which then looked shared
    try { localStorage.setItem(hostKey(pid), JSON.stringify(r)); } catch (e) {}
  }
  function dropRoom(pid) { try { localStorage.removeItem(hostKey(pid)); } catch (e) {} }
  function hasRoom(pid) { try { return !!localStorage.getItem(hostKey(pid)); } catch (e) { return false; } }
  /* #967: every room this device holds — the live one and every one paused by opening another project. */
  function hostRoomKeys() {
    const out = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('fm.collab.host.') === 0) out.push(k); } } catch (e) {}
    return out;
  }
  /* ⚠️ THE ROOM BELONGS TO A PROJECT, AND THE MODULE REMEMBERED IT WITHOUT SAYING WHICH (S6). `hostRoom`
     outlived the session it was loaded for: share project A, switch to B, share B with a session that
     already existed, and the panel, the relay and every admission ran on A's room — A's link and code
     shown for B, and B's joiners let into a room whose record was filed under A. Found by the S6 suite in
     order (it passed test by test). Every reader now asks for the room OF A PROJECT. */
  function useRoom(pid, create) {
    if (hostRoom && hostRoomPid === pid) return hostRoom;
    hostRoom = loadRoom(pid);
    if (!hostRoom && create) { hostRoom = newRoom(); hostRoomPid = pid; saveRoom(pid, hostRoom); }
    hostRoomPid = hostRoom ? pid : null;
    return hostRoom;
  }

  /* 📐 `ask` DEFAULTS TO FALSE IN S3, AND §12.1's table now says why. It lists `ask:true`, which is the
     right default for the INVITE LINK — a link can be forwarded, so an unknown person can arrive and the
     owner must get a say. S3 has no link: the only way in is a connection code the owner read out and
     whose answer he pasted back himself, and §14.5 says in as many words that pasting the answer "counts
     as admitting the guest: no knock". Defaulting to true here would make the app ask him to approve the
     thing he just did, every time. The switch is live in the Share panel, so the knock card is reachable
     the moment he wants it; S6 ships the link and with it the `true` default for that half. */
  /* S6: `ask` is TRUE now (§12.1's own table, and D5): the link can be forwarded, so an unknown person
     can arrive with it and the owner gets a say. A connection code (S3) still admits without a knock —
     the owner pasting the answer and confirming the five letters IS the admission (§14.5) — and a room
     code always knocks (§14.1), whatever this says. */
  function newRoom() {
    const r = C.signal.newRoom();
    return {
      v: 1, sid: r.sid, sk: r.sk, code: C.signal.newRoomCode(), codeAt: 0, created: r.created,
      /* S6 review: the members' own way back in (collab-signal.js "the members' room"). Never rotated:
         Reset and Remove change the link and the code, and members keep coming back through this. */
      hub: C.signal.b64url(C.signal.randomBytes(16)),
      settings: { ask: true, linkRole: 'editor', editorsInvite: false, roExport: true, max: (C.LIMITS && C.LIMITS.PEOPLE_DEFAULT) || 8 },
      members: {}, blocked: [], revoked: {}
    };
  }

  /* ═══ S6 review · THE SHORT CODE LIVES HALF AN HOUR ═══════════════════════════════════════════════
   * ⚠️ ITS TOPIC IS A FIXED FUNCTION OF 45 BITS, THE SAME ON EVERY DEVICE. The salt has to be a constant
   * (a joiner who has only nine characters can know nothing else), so one offline sweep of every code
   * matches every code topic anybody ever saw on a public broker — and the code never changed, and the
   * owner announced it on every foreground whether or not he had ever handed it out. So: the code is
   * listened on only while it is FRESH — shown on his screen within CODE_TTL — and a code that has lapsed
   * is replaced by a new one the next time he opens the panel. Members never need it (they come back
   * through the hub), so letting it lapse costs nobody who is already in. */
  let codeTtl = null;                        // test seam, like `_knockWait`: half an hour is not a thing a suite waits out
  U._codeTtl = function (ms) { codeTtl = (ms == null ? null : ms); return codeTtl; };
  function codeTtlMs() { return codeTtl != null ? codeTtl : ((C.LIMITS && C.LIMITS.CODE_TTL) || 1800000); }
  function codeFresh(r) {
    const room = r || hostRoom;
    return !!room && typeof room.codeAt === 'number' && room.codeAt > 0 && Date.now() - room.codeAt < codeTtlMs();
  }
  /* S8 review: the code is STILL on his screen (or has only just left it): keep it alive, never replace it — the
     people in front of him are reading this one. */
  function touchCode() {
    if (!hostRoom || C.signal.codesOnly() || !hostRoom.codeAt) return;
    hostRoom.codeAt = Date.now();
    saveRoom(hostRoomPid || currentPid(), hostRoom);
  }
  /* The code is on his screen: it stays live for another CODE_TTL — or, if the one he last saw has
     lapsed, it is replaced first, so a code he reads out is never one an old sweep already knows. */
  function showCode() {
    if (!hostRoom || C.signal.codesOnly()) return;
    if (hostRoom.codeAt && !codeFresh()) hostRoom.code = C.signal.newRoomCode();
    hostRoom.codeAt = Date.now();
    saveRoom(hostRoomPid || currentPid(), hostRoom);
  }

  /* ═══ S8 review · ONE TAB PER ROOM (§12.1 step 6, §12.2 step 5, §22 "Second tab") ═══════════════════════════
   * The spec's Web Lock was never built, and a second tab ARMED A SECOND HOST: the installed app and a browser
   * tab (or two windows) both booted into the shared project, both resumed sharing on the same sid, hub and code,
   * and answered the same relay topics with different epochs and different documents — a guest reconnecting
   * after a lock was taken by whichever answered first, and the two tabs saved over each other. Two tabs of one
   * linked copy did the same from the other side, each reconnect displacing the other ("Sam is back" every few
   * seconds). A lock per room, held for as long as this tab hosts it (or holds that copy's reconnect or
   * session); the tab that cannot get it does not arm, and says why. A browser with no Web Locks keeps the old
   * behaviour rather than refusing to share at all. */
  const locks = Object.create(null);         // lock name -> { release, done }
  const releasing = Object.create(null);     // lock name -> settles once THIS tab's release has gone through
  function hostLock(pid) { return 'fm-collab-host-' + pid; }
  function guestLock(gpid) { return 'fm-collab-guest-' + gpid; }
  function takeLock(name) {
    if (locks[name]) return Promise.resolve(true);
    const L = navigator.locks;
    if (!L || typeof L.request !== 'function') return Promise.resolve(true);
    /* A lock this tab has just let go of (a project switch and straight back, which is how a resume happens) is
       released asynchronously — asking again before that has gone through would find it "held by another tab",
       and that other tab is this one. */
    return (releasing[name] || Promise.resolve()).then(function () {
      return new Promise(function (resolve) {
        let answered = false;
        const req = L.request(name, { ifAvailable: true }, function (lock) {
          answered = true;
          if (!lock) { resolve(false); return null; }
          return new Promise(function (release) { locks[name] = { release: release, done: req }; resolve(true); });
        });
        req.catch(function () { if (!answered) resolve(true); });
      });
    });
  }
  function dropLock(name) {
    const l = locks[name];
    if (!l) return;
    delete locks[name];
    const r = releasing[name] = Promise.resolve(l.done).then(function () {}, function () {}).then(function () { if (releasing[name] === r) delete releasing[name]; });
    try { l.release(); } catch (e) {}
  }
  /* a start that is given up: its lock goes, unless the session that is live meanwhile is the one that holds it */
  function dropMine(pid) { if (!(C.session && C.session.isOwner && C.session.pid === pid)) dropLock(hostLock(pid)); }
  U._locks = function () { return Object.keys(locks); };
  const OTHER_TAB = 'Sharing is already running in another FreeMotion tab';

  /* ═══ 2. THE SHARE PANEL (§19.1) ══════════════════════════════════════════════════════════════ */

  /* bughunt8 #2b: THE PROJECT THIS TAB HAS OPEN (FM.storage.openProjectId), never the shared fm.currentProject, which every tab
     rewrites when it opens a project. Every reader below means this tab's: the room a Share files, locks and checkpoints, the
     linked-copy refusal before an arm, the banner, the resume, the knock card's project. Read from the pointer, with another tab
     on a project of its own, Share here armed a room under THAT project with this tab's scene, a linked copy open here could be
     armed as a room of the guest's own, and a resume could start another project's room over the one on screen. */
  function currentPid() {
    if (FM.storage && FM.storage.openProjectId) return FM.storage.openProjectId();
    return (FM.projects && FM.projects.currentId) ? FM.projects.currentId() : null;
  }
  function projectName() {
    const pid = currentPid();
    const list = (FM.projects && FM.projects.list && FM.projects.list()) || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === pid) return list[i].name || 'this project';
    return (FM.scene && FM.scene.project && FM.scene.project.name) || 'this project';
  }

  function stateLine(s) {
    if (!s) return 'Not sharing';               // #967 B4: "Not shared yet" read, after a stop, as if it never happened
    const n = s.peerIds ? s.peerIds().length : 0;
    if (!n) return 'Live · waiting for someone';
    return 'Live · ' + n + (n === 1 ? ' person here' : ' people here');
  }

  function memberRows(s) {
    const list = el('ul', 'cs-people');
    const me = U.getProfile() || { name: 'You', color: suggestColor() };
    list.appendChild(personRow(me.name, me.color, 'you', null, null));
    if (!s || !s.host) return list;
    const members = s.host.members || {};
    Object.keys(members).forEach(function (mid) {
      if (mid === s.host.ownerMid) return;
      const m = members[mid];
      list.appendChild(personRow(m.name || 'Someone', m.color || '#888888', m.role, mid, s));
    });
    /* ⚠️ AND THE MEMBERS WHO ARE NOT HERE RIGHT NOW (S6 review). The list was the engine's roster, which
       drops a member the moment its link closes — so a member whose phone was lost or stolen, or who left
       on bad terms, had no row and so no Remove, while its token would still let that phone straight back
       in with no knock. Every member this room has let in is listed; the ones not connected say so. */
    if (hostRoom && hostRoomPid === ((s && s.pid) || currentPid())) {
      Object.keys(hostRoom.members).forEach(function (rid) {
        const m = memberByRid(rid);
        if (!m) return;
        const mid = ridMid[rid];
        if (mid && members[mid]) return;             // connected: already listed above
        list.appendChild(offlineRow(rid, m));
      });
    }
    return list;
  }
  function offlineRow(rid, m) {
    const li = personRow(m.name || 'Someone', m.color || '#888888', m.role, null, null, { st: 'off' });
    li.setAttribute('data-rid', rid);
    const b = btn('cs-role', labelFor(m.role) + ' ▾', function (e) {
      const r = b.getBoundingClientRect();
      const items = ROLES.map(function (p) {
        /* Not connected, so there is nobody to tell now: the room remembers it, and the welcome that lets
           them back in carries it. */
        return { label: roleItem(p), action: function () { const x = memberByRid(rid); if (x) { x.role = p[0]; saveRoom(hostRoomPid || currentPid(), hostRoom); } redrawShare(); } };
      });
      items.push({ sep: true });
      /* S8 review: clearing a row is not a ban. Remove blocks that device's profile key and changes the link and
         the code for everyone — the only control an offline row had, so tidying the list of somebody who had
         simply left banned their phone. Forget drops the row and its token and nothing else: they can come
         back with the link like anybody. */
      items.push({ label: 'Forget', action: function () { forgetRid(rid); redrawShare(); } });
      items.push({ label: 'Remove…', danger: true, action: function () { removePerson(null, null, m.name, rid); } });
      FM.contextMenu.show(r.left, r.bottom + 4, items, { from: r, opener: b });   // #1255 D1: under the new look it hangs from the button on a pointer
      e.stopPropagation();
    });
    roleChev(b);
    b.setAttribute('aria-label', 'Change what ' + (cleanName(m.name) || 'they') + ' can do');
    li.appendChild(b);
    return li;
  }

  /* S5: what presence knows about one person — here/away, which layer, what they have open — as one
     line under their name. Also how the phone's one-row solo view names what somebody else is on (§18.4). */
  function presenceOf(mid) {
    if (!mid || !C.presence || !C.presence.people) return null;
    const list = C.presence.people();
    for (let i = 0; i < list.length; i++) if (list[i].mid === mid) return list[i];
    return null;
  }
  function statusLine(role, pz) {
    const bits = [role === 'you' ? 'You · Owner' : labelFor(role)];
    if (pz) {
      if (pz.st === 'away') bits.push('away');
      else if (pz.st === 'off') bits.push('offline');
      if (pz.st !== 'off' && pz.where) bits.push(pz.where);
      if (pz.following) bits.push('you’re watching along');
    }
    return bits.join(' · ');
  }
  /* Watch along ("Follow" until #967 B4), from either panel. ⚠️ A REFUSED FOLLOW IS SAID, AND THE PANEL STAYS (S5 review): the panel
     closed whatever `follow()` answered, so tapping Follow on somebody who had just left shut the panel
     and did nothing at all — no banner, no word. Returns whether it is now following. */
  function startFollow(mid, name) {
    if (!C.presence) return false;
    if (C.presence.follow(mid)) { closeAny(); return true; }
    const why = C.presence.canFollow ? C.presence.canFollow(mid) : 'left';
    const who = cleanName(name) || 'They';
    if (FM.toast) FM.toast(why === 'away' ? who + ' is away right now' : why === 'off' ? who + ' is offline right now'
      : why === 'gone' ? 'You’re not connected. Nobody to watch along with' : who + ' has left', 2600);
    U.onPeople();
    return false;
  }
  function followItem(mid, name) {
    const pz = presenceOf(mid);
    if (!pz || !C.presence) return null;
    if (pz.st === 'off' && !pz.following) return null;   // #967: an offline person has nothing to follow
    return pz.following
      ? { label: 'Stop watching along', action: function () { C.presence.unfollow(); redrawShare(); } }
      : { label: 'Watch along: your screen follows theirs', action: function () { startFollow(mid, name); } };   // #967 B4: a menu has no sub-line, so the item says it
  }
  /* The dot is the legend for everything drawn in that person's colour, so it wears the colour presence
     DRAWS them in (S5 review): the host re-colours a guest whose colour clashes with somebody already in
     (paletteFor), and the Share panel went on painting the colour they picked — the same red as his own
     "You" row, while their outlines on the canvas were orange. */
  function dotColor(pz, color) { return cleanColor(pz && pz.color) || cleanColor(color) || '#888888'; }

  function personRow(name, color, role, mid, s, pzIn) {
    const li = el('li', 'cs-person');
    if (mid) li.setAttribute('data-mid', mid);
    li.setAttribute('data-role', role || '');
    const pz = pzIn || presenceOf(mid);
    const dot = el('span', 'cs-dot');
    dot.style.background = dotColor(pz, color);
    li.appendChild(dot);
    const txt = el('div', 'cs-ptext');
    /* textContent — this is the other person's name, typed on their device (§14.9). */
    txt.appendChild(el('div', 'cs-pname', cleanName(name) || 'Someone'));
    txt.appendChild(el('div', 'cs-prole', statusLine(role, pz)));
    if (pz && pz.st !== 'here') li.classList.add('cs-away');
    li.appendChild(txt);
    if (mid && s) {
      const b = btn('cs-role', labelFor(role) + ' ▾', function (e) {
        const r = b.getBoundingClientRect();
        const items = ROLES.map(function (p) {
          /* THROUGH THE SESSION, not straight into the host's table (queue 921 S3 review): `H.setRole`
             moves a number here and tells nobody, so a demoted guest kept the full editing UI and found
             out one refused edit at a time. `setPeerRole` does both halves or neither. */
          return { label: roleItem(p), action: function () { U.setMemberRole(mid, p[0]); } };
        });
        items.push({ sep: true });
        /* §19.1: Follow sits in the same menu, between the roles and Remove. */
        const f = followItem(mid, name);
        if (f) items.push(f);
        items.push({ label: 'Remove…', danger: true, action: function () { removePerson(s, mid, name); } });
        FM.contextMenu.show(r.left, r.bottom + 4, items, { from: r, opener: b });   // #1255 D1
        e.stopPropagation();
      });
      roleChev(b);
      b.setAttribute('aria-label', 'Change what ' + (cleanName(name) || 'they') + ' can do');
      li.appendChild(b);
    }
    return li;
  }
  function labelFor(role) {
    if (role === 'owner') return 'Owner';
    for (let i = 0; i < ROLES.length; i++) if (ROLES[i][0] === role) return ROLES[i][1];
    return 'Editor';
  }

  /* `mid` for somebody connected now, `rid` for a member who is not (S6 review: offline members can be
     removed too). */
  function removePerson(s, mid, name, ridIn) {
    FM.ask({
      title: 'Remove ' + (cleanName(name) || 'them') + '?',
      /* ⚠️ SAYS WHAT IT DOES, ALL OF IT (S6 review): it is permanent for that device, and it changes the
         link and the code — the dialog used to mention neither. */
      message: 'They lose the live copy straight away and can’t rejoin from that device, even with a new link. The link and the short code change too, so send the new link to anyone still to join. Their own copy of the project stays on their device.',
      ok: 'Remove', danger: true
    }).then(function (yes) {
      if (!yes) return;
      /* S6: removed means REMOVED — the member's token is struck, and its id and the profile key it said
         hello with go on the room's refused list, so its automatic reconnect is turned away by name.
         📐 THE PROFILE KEY IS A HINT, NOT AN IDENTITY (S6 review): it is random per browser storage and
         the peer reports it itself, so the same person in another browser, a private window or Safari
         beside the installed app has a new one. What actually keeps them out is below — the link and the
         code they hold stop working. Members are not affected: they come back through the hub. */
      const rid = ridIn || ridOfMid(mid);
      if (rid) revokeRid(rid);
      if (s && mid) {
        const ep = s._eps && s._eps[mid];
        removing[mid] = true;                  // #967: he is told "removed", never "<name> left" on top of it
        if (ep) { try { ep.send('ctl', { t: 'bye', why: 'removed' }); } catch (e) {} try { ep.close(); } catch (e) {} }
        setTimeout(function () { delete removing[mid]; }, 0);
        s.dropPeer(mid);
      }
      rotateRoom();
      redrawShare();
      if (FM.toast) FM.toast((cleanName(name) || 'They') + ' removed. The link and short code have changed, so the old ones no longer work', 3200);
    });
  }
  /* A new sid, key and code: every copy of the old link and every note of the old code stops working. The
     hub is NOT changed, so every member who is still in keeps coming back by itself. */
  function rotateRoom() {
    if (!hostRoom) return;
    const r = C.signal.newRoom();
    hostRoom.sid = r.sid; hostRoom.sk = r.sk; hostRoom.code = C.signal.newRoomCode();
    /* The panel he removed them from is on screen, so the new code is being shown now. */
    hostRoom.codeAt = panelRoot() ? Date.now() : 0;   // queue 945: or the Friends block
    saveRoom(hostRoomPid || currentPid(), hostRoom);
    stopHostRelay();
    startHostRelay();
    /* S7: an Editor allowed to invite was holding the OLD link — the one that now reaches nobody. They get
       the new one at once; the removed person, who is no longer a member, gets nothing. */
    pushSettings();
  }
  /* S6: the room's member table remembers the role he chose, so a member who drops out and comes back
     with its token comes back as what he made it — not as the link's default. */
  function noteRole(mid, role) {
    if (!hostRoom) return;
    Object.keys(ridMid).forEach(function (rid) {
      const m = ridMid[rid] === mid ? memberByRid(rid) : null;
      if (m) { m.role = role; saveRoom(currentPid(), hostRoom); }
    });
  }
  function ridOfMid(mid) {
    let rid = null;
    Object.keys(ridMid).forEach(function (k) { if (ridMid[k] === mid) rid = k; });
    return rid;
  }
  /* S8 review: a member who is no longer a member, WITHOUT a refusal: their token stops opening the hub (so a
     device that left can never come back on it), and nothing is blocked or rotated. */
  function forgetRid(rid) {
    if (!hostRoom || !memberByRid(rid)) return false;
    delete hostRoom.members[rid];
    delete ridMid[rid];
    saveRoom(hostRoomPid || currentPid(), hostRoom);
    if (relay) syncMemberRooms(relay);
    return true;
  }
  U._forgetRid = forgetRid;
  /* Simple mode P2 (DESIGN.md §3.7 (b)): the room's REMEMBERED editors — a member keeps its row (and its offline changes) after
     its connection drops, until it leaves or is removed. Read-only; FM.collab.othersCanEdit is its one reader. */
  /* Release 2.6 (DESIGN.md §3.7): ARRANGE ANYWAY. A remembered editor whose connection dropped keeps arranging off until they leave, are
     removed, or the owner confirms once from the Simple line. `waived` holds those rids for THIS session only (emptied at every arm and at
     the end), and a waived member who reconnects leaves it, so the gate shuts again (pruned lazily by whoever asks, so no event is needed). */
  let waived = Object.create(null);
  function pruneWaived() {
    const s = C.session;
    Object.keys(waived).forEach(function (rid) {
      if (!memberByRid(rid)) { delete waived[rid]; return; }
      if (s && ridMid[rid] && s.peerIds && s.peerIds().indexOf(ridMid[rid]) >= 0) delete waived[rid];
    });
  }
  function hereRid(rid) { const s = C.session; return !!(s && ridMid[rid] && s.peerIds && s.peerIds().indexOf(ridMid[rid]) >= 0); }
  U.roomEditors = function () {
    if (!hostRoom || !hostRoom.members) return [];
    if (hostRoomPid && FM.projects && FM.projects.currentId && hostRoomPid !== FM.projects.currentId()) return [];
    pruneWaived();
    return Object.keys(hostRoom.members).filter(rid => { const m = hostRoom.members[rid]; return !!m && m.role === 'editor' && !waived[rid]; });
  };
  /* The ones the gate is waiting for that are NOT here right now: [{ rid, name }], the Simple line's "Sam is offline" and what Arrange anyway waives. */
  U.offlineEditors = function () {
    return U.roomEditors().filter(function (rid) { return !hereRid(rid); }).map(function (rid) { return { rid: rid, name: cleanName(hostRoom.members[rid].name) || 'Someone' }; });
  };
  U.waiveOffline = function (rids) {
    if (!hostRoom) return 0;
    let n = 0;
    (rids || U.offlineEditors().map(function (e) { return e.rid; })).forEach(function (rid) {
      if (memberByRid(rid) && !hereRid(rid) && !waived[rid]) { waived[rid] = 1; n++; }
    });
    return n;
  };
  U._waived = function () { pruneWaived(); return Object.keys(waived); };
  /* suite seam (2.6): stand a member table in for a room the sheet would have made, and say which engine mid each rid has right now; returns what to hand back. */
  U._testRoom = function (room, pid, map) {
    const was = { room: hostRoom, pid: hostRoomPid, map: ridMid, waived: waived };
    hostRoom = room; hostRoomPid = pid; ridMid = map || Object.create(null); waived = Object.create(null);
    return was;
  };
  U._testRoomBack = function (was) { hostRoom = was.room; hostRoomPid = was.pid; ridMid = was.map; waived = was.waived; };
  /* ONE PATH for a role change (DESIGN §3.11): the People menu and the Simple line's Make Sam a Viewer both come here. `setPeerRole` alone left the
     persisted role at editor (the gate stayed shut and Sam came back an Editor), so it is always followed by `noteRole`. A member who is not
     connected has no mid, so `setPeerRole` refuses it: that one is a row (`rid`) and only the persisted role changes, which is what the gate and
     the reconnect read. */
  U.setMemberRole = function (who, role) {
    const s = C.session;
    if (!hostRoom || !s || ['editor', 'commenter', 'viewer'].indexOf(role) < 0) return false;
    const m = memberByRid(who);
    if (m) {
      if (hereRid(who)) { const mid = ridMid[who]; s.setPeerRole(mid, role); noteRole(mid, role); }
      else { m.role = role; saveRoom(currentPid(), hostRoom); }
    } else if (s.setPeerRole && s.setPeerRole(who, role) !== false) noteRole(who, role);
    else return false;
    redrawShare();
    return true;
  };
  /* A guest's `bye` (collab-session.js, through the bridge). ⚠️ ONLY `left`: a guest on `paused` switched to
     another project and is still a member. Leave throws the device's token away (the copy becomes its own, or
     is deleted), so its row could only ever read "offline", and a rejoin by link added a second one beside it. */
  U.onPeerLeft = function (mid, why) {
    leftWhy[mid] = why || 'left';              // #967: read a tick later by saidGone — a goodbye, not a dropped wire
    if (why !== 'left' || !hostRoom) return false;
    const rid = ridOfMid(mid);
    if (!rid || !forgetRid(rid)) return false;
    redrawShare();
    paintRelayLine();
    return true;
  };
  function revokeRid(rid) {
    if (!hostRoom) return false;
    const m = memberByRid(rid);
    if (!m) return false;
    hostRoom.blocked = Array.isArray(hostRoom.blocked) ? hostRoom.blocked : [];
    if (hostRoom.blocked.indexOf(rid) < 0) hostRoom.blocked.push(rid);
    if (m.pmk && hostRoom.blocked.indexOf('p:' + m.pmk) < 0) hostRoom.blocked.push('p:' + m.pmk);
    if (hostRoom.blocked.length > 200) hostRoom.blocked.splice(0, hostRoom.blocked.length - 200);
    /* Its token is kept aside, and only to sign "removed" to its device (keyFor below). Twenty at most. */
    hostRoom.revoked = hostRoom.revoked || {};
    if (typeof m.tok === 'string') hostRoom.revoked[rid] = m.tok;
    const ks = Object.keys(hostRoom.revoked);
    if (ks.length > 20) ks.slice(0, ks.length - 20).forEach(function (k) { delete hostRoom.revoked[k]; if (hostRoom.told) delete hostRoom.told[k]; });
    delete hostRoom.members[rid];
    delete ridMid[rid];
    saveRoom(hostRoomPid || currentPid(), hostRoom);
    if (relay) syncMemberRooms(relay);
    return true;
  }


  let shareStep = 'main';          // 'main' | 'code'
  let offerLink = null;            // the RtcLink waiting for an answer code
  let connecting = false;          // a code exchange is in flight on this card
  /* One sentence, rendered ONCE by the next draw of the panel. A message that has to survive the redraw
     that mints a fresh code cannot live in the code step's own status node — that node is thrown away
     by the redraw, which is exactly what made "Not let in." look like nothing happened. */
  let shareNote = null;                      // words, or #1343 { words, update }: the line with the button that puts it right
  function drawNote(head) {
    if (!shareNote) return;
    const o = typeof shareNote === 'string' ? { words: shareNote } : shareNote, line = el('div', 'cs-note', o.words);
    if (o.update) line.appendChild(btn('cj-alt accent', 'Update', function () { U.updateNow(); }));
    head.appendChild(line); shareNote = null;
  }
  /* Test seam, the same one `U._offer` is: the ICE_CONNECT race below is twenty real seconds, and a
     suite that had to wait them out would be a suite nobody runs. */
  let connectWait = null;
  U._connectWait = function (ms) { connectWait = (ms == null ? null : ms); return connectWait; };

  /* ⚠️ `link.opened` NEVER SETTLES ON ITS OWN WHEN THERE IS NO PATH (queue 921 S3 review). The only
     thing that rejects it is `pc.iceConnectionState === 'failed'`, and ICE does not reach 'failed' when
     it has nothing to check — no candidates in the code, no reachable path, no STUN server configured.
     Both sides then sit on "Connecting…" for ever, with no message and, on the Share card, no cancel.
     So the wait is RACED against §21's own ICE_CONNECT, and both ends already own a 'timeout' sentence. */
  function openedWithin(link) {
    const ms = connectWait != null ? connectWait : ((C.LIMITS && C.LIMITS.ICE_CONNECT) || 20000);
    return new Promise(function (res, rej) {
      let done = false;
      const t = setTimeout(function () { if (done) return; done = true; rej({ why: 'timeout' }); }, ms);
      link.opened.then(
        function (v) { if (done) return; done = true; clearTimeout(t); res(v); },
        function (e) { if (done) return; done = true; clearTimeout(t); rej(e); }
      );
    });
  }

  /* ═══ #967 · THE GUEST'S CLOCK STARTS WHEN THE OWNER'S SIDE DOES ═══════════════════════════════════════════
   * His words: "you can't even send it to your friends". The guest's answer code has to be copied, sent in a message,
   * opened on the other phone, copied and pasted there — a minute at the very least — and the 20 s race above started
   * the moment the code appeared. Measured with two separate Chromes: "They did not answer — ask for a fresh code" at
   * t+20.2 s, and the owner's paste three minutes later got "They did not answer — try a fresh code" too.
   * Measured on the same pair with no clock at all: the guest's ICE is 'connected' at once (the owner's device answers
   * its checks before it has the answer), DTLS sits in 'connecting' — 71 checks answered in 175 s, never 'failed' —
   * and the moment the answer is pasted the connection is 'connected' and the join completes two seconds later.
   * So the guest waits WITHOUT that clock, up to CODE_ANSWER_WAIT (ten minutes; Cancel on the sheet ends it sooner),
   * until the owner's side starts — the peer connection turning 'connected', which only the paste can cause — and only
   * then races ICE_CONNECT for the channels to open, exactly as before. `onStart` says so on the sheet. */
  let pasteWait = null;                      // test seam, like `connectWait`: ten minutes is not a thing a suite waits out
  U._pasteWait = function (ms) { pasteWait = (ms == null ? null : ms); return pasteWait; };
  function answeredWithin(link, onStart, onLost) {
    const outer = pasteWait != null ? pasteWait : ((C.LIMITS && C.LIMITS.CODE_ANSWER_WAIT) || 600000);
    const inner = connectWait != null ? connectWait : ((C.LIMITS && C.LIMITS.ICE_CONNECT) || 20000);
    const grace = (C.link && C.link.grace) ? C.link.grace() : ((C.LIMITS && C.LIMITS.LINK_GRACE) || 120000);
    const pc = link.pc;
    return new Promise(function (res, rej) {
      let done = false, tIn = null, tLost = null;
      const tOut = setTimeout(function () { end(rej, { why: 'expired' }); }, outer);
      function end(f, v) {
        if (done) return;
        done = true;
        clearTimeout(tOut); clearTimeout(tIn); clearTimeout(tLost);
        if (pc && pc.removeEventListener) {
          try { pc.removeEventListener('connectionstatechange', check); pc.removeEventListener('iceconnectionstatechange', check); } catch (e) {}
        }
        f(v);
      }
      function check() {
        if (done || !pc) return;
        const st = pc.connectionState;
        if (!tIn && st === 'closed') { end(rej, { why: 'closed' }); return; }
        /* #967: THE OWNER'S SIDE WENT QUIET WHILE HE WAITED — LOST TOUCH, NOT GONE. Measured with two Chromes: the
           guest's connection 'failed' about 16 s after the owner's side went (Stop sharing, the app killed) — and
           equally 16-20 s after the owner merely switched to Messages to fetch this very code. The first fix ended the
           wait there, and the paste he came back with never connected; left alone, the same connection came back and
           Step 3 was reached. So a 'failed' is said softly and the code is KEPT; it carries on if the connection comes
           back; and only a 'failed' that lasts LINK_GRACE ends it with the dropped line. */
        if (!tIn && (st === 'failed' || link.down === true)) {
          if (!tLost) {
            tLost = setTimeout(function () { end(rej, { why: 'closed' }); }, grace);
            if (onLost) { try { onLost(true); } catch (e) {} }
          }
          return;
        }
        if (tLost) {
          clearTimeout(tLost); tLost = null;
          if (onLost) { try { onLost(false); } catch (e) {} }
        }
        if (tIn || st !== 'connected') return;
        clearTimeout(tOut);
        tIn = setTimeout(function () { end(rej, { why: 'timeout' }); }, inner);
        if (onStart) { try { onStart(); } catch (e) {} }
      }
      if (pc && pc.addEventListener) {
        try { pc.addEventListener('connectionstatechange', check); pc.addEventListener('iceconnectionstatechange', check); } catch (e) {}
      }
      check();
      /* The link closing on its own before their side ever started (collab-link.js closes a 'failed' one after its
         grace) is the same thing said the same way — not "Could not join". */
      link.opened.then(function (v) { end(res, v); }, function (e) {
        const w = e && e.why;
        end(rej, !tIn && (w === 'ice' || w === 'channel' || w === 'closed') ? { why: 'closed' } : e);
      });
    });
  }
  U._answeredWithin = answeredWithin;
  const LOST_TOUCH = 'Lost touch with them. This swap code still works if they come back';

  /* ⚠️ "THE CODES YOU HAVE HANDED OUT STOP WORKING" IS A PROMISE THE CARD MAKES OUT LOUD, so stopping
     has to CLOSE the outstanding offer rather than merely forget about it. It did neither, and both
     halves of that were real. The RTCPeerConnection stayed open and gathering after the session ended
     — and because `drawCodeStep` REUSES a live `offerLink` by design (see its own note: one link per
     step, not one per draw), the next Share → Add someone with a code showed the SAME code, minted
     against the room he had just thrown away. So a code he had been told was dead still had a live
     peer connection behind it, and pasting its answer would have run `s.addPeer` on the new session:
     "stop sharing" that does not revoke is the one failure in this card that is not cosmetic.
     It is the same retryable-versus-spent split `hostConnect` already reasons about, which is why both
     ends go through one helper rather than two copies of the same three lines. (queue 921 S3) */
  function dropOffer(delayMs) {
    if (sasPending) answerSas('dropped');       // #967: a check still on screen goes with the code (stop, Labs off)
    connectingCode = '';
    if (offerLink) {
      const l = offerLink;
      offerLink = null;
      /* A refusal has to reach the far end before the channel goes, so the close can be held for a
         beat — but the REFERENCE is dropped now, or the next draw would hand out the dead code again. */
      if (delayMs) setTimeout(function () { try { l.close(); } catch (e) {} }, delayMs);
      else { try { l.close(); } catch (e) {} }
    }
    connecting = false;
    shareStep = 'main';
  }

  /* ═══ queue 945 · THE FRIENDS BLOCK (Canvas settings, every width — #978) ═══════════════════════════════════
     The same content as the Share card, drawn into a HOST — #cv-fr-body, inside #canvas-dialog — instead of into the one
     scrim card. It has its own variable, never `card`: openCard() closes whatever card is up first, so the profile prompt
     that Start sharing or Change… raises would otherwise tear the block out from under itself.
     ⚠️ OPENING IT NEVER ARMS. U.share() arms a room the moment it is called (relays, a wake lock, a checkpoint) — no door
     reaches it since #978, and the tests still drive it; the block draws what is TRUE — not shared yet, live, a guest, a
     shared copy — and only its Start sharing button runs the arm. */
  let fhost = null;              // #cv-fr-body while Friends is mounted in it
  let fhostShowedCode = false;   // the room code was drawn there: taking it down starts the code's half hour, as closing the card does
  let fhostObs = null;           // the backstop: anything that hides the dialog with a bare class unmounts the block
  let arming = null;             // the one arm in flight — a double tap on Start sharing cannot arm twice
  let pendingLinkRole = null;    // "New people join as", chosen before there is a room; applied when Start sharing arms
  let shrNow = null;             // #1255 HL2: Share live's own sheet or panel while it is up, { root, box, host, phone, src, off }
  function friendsDlg() { return document.getElementById('canvas-dialog'); }
  /* Visible means VISIBLE: the classes say the block is big, and it has a box — a dialog hidden with a bare class has none
     (critic's finding: a redraw into an unseen block spends the one-shot notes). */
  function friendsVisible() {
    if (shrNow && shrNow.host.isConnected) return true;   // #1255 HL2: the block drawn in Share live's own sheet (U.shareHome)
    const d = friendsDlg();
    if (!d || d.classList.contains('hidden') || !d.classList.contains('cv-fr-big')) return false;
    const f = document.getElementById('cv-friends');
    return !!(f && f.getClientRects().length);
  }
  function fhostLive() { return !!fhost && fhost.isConnected && friendsVisible(); }
  /* Whichever panel is on screen now — the Share card, or the Friends block — for the redraws that update in place. */
  function panelRoot() { return (card && card.id === 'collab-share') ? card : (fhostLive() ? fhost : null); }
  function mountHost(host) {
    if (fhostShowedCode) { fhostShowedCode = false; touchCode(); }   // the host-mode twin of closeCard running _onclose on a redraw
    host.textContent = '';
    return host;
  }
  function watchFriendsHost() {
    if (shrNow) return;   // #1255 HL2: the sheet is not the cog's dialog; its own close lets go of the block (shrClose)
    if (fhostObs || typeof MutationObserver === 'undefined') return;
    const d = friendsDlg();
    if (!d) return;
    /* THE LIVE STATE, NOT THE RECORD (critic's finding): a bare hide followed by a reopen in the same task queues a record
       that says "hidden" after the dialog is open again — acting on it emptied a block that was on screen. */
    fhostObs = new MutationObserver(function () { const dd = friendsDlg(); if (!dd || dd.classList.contains('hidden')) U.friendsClosed(); });
    fhostObs.observe(d, { attributes: true, attributeFilter: ['class'] });
  }
  /* Done / Leave / Follow / Comments from either surface: the card closes, and so does the dialog holding the block. */
  function closeAny() {
    closeCard();
    if (shrNow) { shrClose(); return; }   // #1255 HL2: Done, Join and Comments close Share live's sheet, never the cog
    if (fhost) { if (FM.closeCanvasDialog) FM.closeCanvasDialog(); else U.friendsClosed(); }
  }

  function redrawShare() {
    if (card && card.id === 'collab-share') { U.share({ keepStep: true }); return; }
    /* queue 945: a redraw into the block goes through renderFriends, never U.share — which ARMS when there is no session,
       so a late link close after Stop sharing would have started sharing again by itself. */
    if (fhostLive()) U.renderFriends(fhost, { keepStep: true });
    else U.friendsBar();
  }

  /* §12.1 step 2 and §24: A CHECKPOINT BEFORE ANYTHING IS TOUCHED. Arming runs a pre-sanitise tidy-up
     over his document and commits it as an owner step (`C.share`), and from that moment other people can
     change it. The snapshot taken here is the last picture of the project as it was before he shared it,
     and §24 lists it as one of the four promises made about HIS data. `C.share()` (S2) does not write it
     because S2 had no arming UI; this is the arming UI.
     ⚠️ IT TRIMS ITSELF TO TEN rather than waiting for a collector. §12.4 puts `ckpt` in `FM.collab.gc()`'s
     hands, and §23's bargain with a solo user is that nothing runs at load — a boot-time IndexedDB sweep
     is the one thing in that table that would break it. A writer that keeps its own last ten needs no
     sweep at all, and `pruneOrphans` already skips everything under `collab:` (S0). */
  function ckNow() { return ckptClock ? ckptClock() : Date.now(); }
  /* `kind`: 'arm' (Share), 'resume' (a reopen re-arming), 'tick' (ten minutes, changed) or 'stop'.
     ⚠️ THE ARM'S SAVE POINT IS PINNED (S7 review). It is "before anybody touched it" — the one he comes back
     for when a guest has wrecked the edit — and the trim deleted the OLDEST key, which is exactly that one:
     90 minutes of editing, or ten reopens of the project on a phone, and it was gone. Its key ends `-arm`, and
     the trim keeps the newest arm key whatever its age, the other nine by age.
     ⚠️ AND A REOPEN OR A STOP WITH NOTHING NEW WRITES NOTHING. A resume wrote a save point every time the
     project was reopened, changed or not, and each one pushed a real one off the end. */
  function checkpoint(pid, kind) {
    if (!pid || !FM.storage || !FM.storage.collabPut) return Promise.resolve(false);
    const D = { project: C._viewOfProject(FM.scene.project), layers: FM.scene.layers };
    let body;
    try { body = JSON.stringify(D, FM.jsonReplacer); } catch (e) { return Promise.resolve(false); }
    const prefix = 'collab:ckpt:' + pid + ':';
    /* S7: the key's time is the one "Earlier versions…" prints, so two save points written in the same
       millisecond (arm, then Stop sharing on a fast machine) must not share a key and overwrite each other. */
    const ts = Math.max(Math.round(ckNow()), lastCkTs + 1);
    lastCkTs = ts;
    const s = C.session;
    if (s && s.isOwner && s.host) { ckptSig = s.host.epoch + ':' + s.host.seq; ckptWhen = ckNow(); }
    const same = (kind === 'resume' || kind === 'stop') && FM.storage.collabKeys
      ? FM.storage.collabKeys(prefix).then(function (keys) {
        return keys.length ? FM.storage.collabGet(keys[keys.length - 1]).then(function (v) { return v === body; }) : false;
      }).catch(function () { return false; })
      : Promise.resolve(false);
    return same.then(function (dup) {
      if (dup) return true;
      return FM.storage.collabPut(prefix + ts + (kind === 'arm' ? '-arm' : ''), body).then(function () {
        if (!FM.storage.collabKeys) return true;
        return FM.storage.collabKeys(prefix).then(function (keys) {
          const keep = (C.LIMITS && C.LIMITS.CKPT_KEEP) || 10;
          const arms = keys.filter(isArmKey);
          const pinned = arms.length ? arms[arms.length - 1] : null;
          const rest = keys.filter(function (k) { return k !== pinned; });
          const old = rest.slice(0, Math.max(0, rest.length - (pinned ? keep - 1 : keep)));
          return Promise.all(old.map(function (k) { return FM.storage.collabDel(k); })).then(function () { return true; });
        });
      });
    }).catch(function () { return false; });
  }
  function isArmKey(k) { return /-arm$/.test(k); }
  U._checkpoint = checkpoint;

  /* ═══ #1371 · ONE ID ON TWO LAYERS, AND #1372 · AN ID NO CHANGE CAN NAME ══════════════════════════
     Everything a session sends names a layer by its id, so of two layers with one id only the first could ever be told about: in
     node a friend's device sent 523 messages in 30 seconds and never had the second. No path of the app makes such a project; an
     old file can hold one. So both doors into a live project ask this first, and each later layer gets an id of its own. The first
     keeps the old one, and every parent, link and effect that names it.
     #1372: the same for an id a message cannot carry (KEYVAL_RE, js/collab-path.js: a space in it is enough): that layer never reached a friend at all.
     Nobody else has its old id, so what names it (a parent, a link, an effect, a comment, the selection) takes the new one.
     ⚠️ THE FILE BEFORE THE ID. A clip's file is stored under its layer's id: a copy is written under the new one, and opened,
     before the layer takes it. A file that cannot be copied changes nothing, and sharing does not start; the copies already made go again, so a
     nearly full device has as much room for the next try. A list that changed meanwhile (he deleted, moved or undid something), or a clip that got another
     file (Replace media changes the layer in place and raises its mediaRev: the old picture came back, and Undo could not bring the new one), is asked again.
     ⚠️ THE COPIES ARE NO LAYER'S UNTIL THEIR IDS ARE GIVEN: FM._mediaBusy holds the start-up sweep off, or it took them for strays, and the next start's sweep then took the
     files under the old ids as well.
     ⚠️ THE PROJECT IS READ BEFORE THE FIRST WAIT: opened meanwhile, another one was looked at instead, and filed as an earlier version of the first.
     ⚠️ AND NO STEP BEFORE THE IDS STAYS (FM.history.forget): an undo to one would bring the old id back, and the room refuses it: the clip went, on
     every screen. So it is gone for good here, not in the one session that starts now, or the next Start sharing had it again.
     Answers how many layers got an id (0 for every project the app makes itself), or null when sharing must not go on. */
  function oddIds(list) {
    const seen = new Set(), odd = [], KEY = C.path.KEYVAL_RE;
    list.forEach(function (l) {
      if (!l) return;
      const first = !seen.has(l.id), named = typeof l.id === 'string' && KEY.test(l.id);
      seen.add(l.id);
      if (!first || !named) odd.push({ l: l, was: l.id, id: FM.uid('layer'), moves: first, rev: l.mediaRev || 0 });
    });
    return odd;
  }
  async function ownIds(turn) {
    if (!oddIds(FM.scene.layers).length) return 0;
    /* a project just back from Home may still be reading its clips: a file that came in under the old id after the change would be nobody's */
    const pid = currentPid();
    try { await FM.storage.hydrateSceneMedia({ onlyMissing: true }); } catch (e) {}
    if (currentPid() !== pid) return null;
    FM._mediaBusy = (FM._mediaBusy || 0) + 1;
    try { return await giveIds(pid, turn || 0); } finally { FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1); }
  }
  async function giveIds(pid, turn) {
    const list = FM.scene.layers, anew = oddIds(list), put = [];
    const same = function () { return FM.scene.layers === list && anew.every(function (x) { return (x.l.mediaRev || 0) === x.rev; }); };
    for (let i = 0; i < anew.length; i++) {
      const x = anew[i], filed = !!x.was && x.l.type !== 'text', live = filed ? FM.media.get(x.was) : null;
      let ok = true, opened = true;
      try {
        const src = filed ? (await FM.storage.readMedia(x.was, { strict: true })) || live : null;
        if (src && src.file) { put.push(x.id); ok = await FM.storage.writeMedia(x.id, { file: src.file, kind: src.kind, rev: src.rev || 0 }); }
        if (ok && live && live.file) { opened = false; await FM.reloadMediaTo(x.was, x.id); opened = !!FM.media.get(x.id); }
      } catch (e) { if (opened) ok = false; }
      if (ok && opened && same()) continue;
      anew.forEach(function (y) { if (FM.media.get(y.id)) FM.media.remove(y.id); });
      await Promise.all(put.map(function (id) { return FM.storage.removeMedia(id); }));
      if (currentPid() !== pid) return null;
      if (ok && opened && turn < 2) return ownIds(turn + 1);
      if (FM.toast) FM.toast('Sharing did not start: ' + (!ok ? 'the file of one clip could not be copied. Free some storage, then try again' : !opened ? 'one clip could not be opened. Close and open the project, then try again' : 'the project changed while a clip was being copied. Try again'), 5000);
      return null;
    }
    if (anew.length) {
      anew.forEach(function (x) { x.l.id = x.id; });
      const moved = anew.filter(function (x) { return x.moves && x.was; });
      if (moved.length) {
        const map = Object.create(null), now = function (id) { return map[id] || id; };
        list.forEach(function (l) { if (l) map[l.id] = l.id; });
        moved.forEach(function (x) { map[x.was] = x.id; });
        FM.storage._moveRefs(list, map);
        if (FM.remapCommentPins) FM.remapCommentPins(FM.scene.project, list, map);
        FM.scene.selectedId = now(FM.scene.selectedId); FM.scene.selectedIds = (FM.scene.selectedIds || []).map(now);
        moved.forEach(function (x) { if (FM.media.get(x.was)) FM.media.remove(x.was); });
      }
      if (FM.history) FM.history.forget();
      if (FM.refreshAll) FM.refreshAll();
    }
    return anew.length;
  }

  /* ═══ S7 · §12.4 "EVERY 10 MIN IF CHANGED" ═══════════════════════════════════════════════════════
   * While he shares, a save point every ten minutes — but only if the room has sequenced anything since
   * the last one, so a project left open overnight does not fill the ten slots with ten copies of the
   * same picture and push the arm's "before anybody touched it" save point off the end. "Changed" is the
   * host's own counter (epoch + seq): every change anybody makes, his included, is a sequenced batch,
   * and comparing two numbers costs nothing where hashing the document every tick would not. */
  U._ckptClock = function (fn) { ckptClock = typeof fn === 'function' ? fn : null; return !!ckptClock; };
  function ckptTick() {
    const s = C.session;
    if (!s || !s.isOwner || !s.host) return Promise.resolve(false);
    const every = (C.LIMITS && C.LIMITS.CKPT_EVERY) || 600000;
    if (ckNow() - ckptWhen < every) return Promise.resolve(false);
    if (s.host.epoch + ':' + s.host.seq === ckptSig) return Promise.resolve(false);
    return checkpoint(s.pid || currentPid(), 'tick');
  }
  U._ckptTick = ckptTick;
  function armCkpt() {
    stopCkpt();
    const s = C.session;
    if (s && s.host) ckptSig = s.host.epoch + ':' + s.host.seq;
    ckptWhen = ckNow();
    ckptTimer = setInterval(function () { try { ckptTick(); } catch (e) { C.lastError = e; } }, 30000);
  }
  function stopCkpt() { if (ckptTimer) { clearInterval(ckptTimer); ckptTimer = null; } }
  U._ckptTimer = function () { return !!ckptTimer; };

  /* The save points of one project, newest first, read back: when, how many layers, what size. */
  function listCheckpoints(pid) {
    if (!pid || !FM.storage || !FM.storage.collabKeys) return Promise.resolve([]);
    const prefix = 'collab:ckpt:' + pid + ':';
    return FM.storage.collabKeys(prefix).then(function (keys) {
      return Promise.all(keys.slice().reverse().map(function (k) {
        return FM.storage.collabGet(k).then(function (v) {
          let d = null;
          try { d = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { d = null; }
          const ts = parseInt(k.slice(prefix.length), 10);
          if (!d || !d.project || !Array.isArray(d.layers) || !isFinite(ts)) return null;
          return { key: k, ts: ts, arm: isArmKey(k), layers: d.layers.length, w: d.project.width, h: d.project.height };
        });
      }));
    }).then(function (rows) { return rows.filter(Boolean); }, function () { return []; });
  }
  U._listCheckpoints = listCheckpoints;
  function whenLabel(ts) {
    const d = new Date(ts), now = new Date();
    let t = '';
    try { t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { t = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); }
    if (d.toDateString() === now.toDateString()) return 'Today, ' + t;
    const y = new Date(now.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return 'Yesterday, ' + t;
    try { return d.toLocaleDateString() + ', ' + t; } catch (e) { return t; }
  }
  /* For a NAME, which is kept for good: "Today" in a project name is wrong from tomorrow on (S7 review). */
  function absLabel(ts) {
    const d = new Date(ts);
    let day = '', t = '';
    try { day = d.toLocaleDateString([], d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { day = d.toDateString(); }
    try { t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { t = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); }
    return day + ', ' + t;
  }
  U._absLabel = absLabel;
  /* §24: "Earlier versions…" ALWAYS restores as a NEW project. It goes through `duplicateFrom` — new layer
     ids, the media copied under them, queue 915.3's rollback if the device fills up half way — so the
     project he is sharing, and everybody's copy of it, is not touched in any way. */
  function restoreCheckpoint(key, name) {
    return FM.storage.collabGet(key).then(function (v) {
      let d = null;
      try { d = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { d = null; }
      if (!d || !d.project || !Array.isArray(d.layers)) return null;
      return FM.projects.duplicateFrom(d, { name: name }).then(function (nid) {
        if (!nid) return null;
        /* No source card is named (its thumbnail and size are TODAY's, not this version's), so the card
           takes the size the saved document itself has. */
        try {
          const idx = FM.projects.list();
          const e = idx.find(function (x) { return x.id === nid; });
          if (e) { e.width = d.project.width; e.height = d.project.height; e.fps = d.project.fps; e.duration = d.project.duration; FM.projects.saveIndex(idx); }
        } catch (e) {}
        return nid;
      });
    });
  }
  U._restoreCheckpoint = restoreCheckpoint;

  /* ═══ S7 · THE ROOM'S SWITCHES, TO THE PEOPLE THEY APPLY TO ════════════════════════════════════════
   * The host record keeps them; the session carries them (collab-session.js `setRoomSettings`), each
   * member getting only what applies to it. Called whenever one of them, or the link, changes. */
  function pushSettings() {
    const s = C.session;
    if (!s || !s.isOwner || !s.setRoomSettings || !hostRoom) return false;
    const st = hostRoom.settings || {};
    return s.setRoomSettings({ roExport: st.roExport !== false, editorsInvite: !!st.editorsInvite, max: maxPeople(),
      ask: st.ask !== false, linkRole: st.linkRole || 'editor',
      link: C.signal.codesOnly() ? null : C.signal.inviteLink(hostRoom) });
  }
  U._pushSettings = pushSettings;

  /* ═══ S7 · §16.3's UI COURTESY — THE ROLE, ON THE WHOLE EDITOR ═══════════════════════════════════
   * `body.collab-ro` hides the + and turns the inspector's controls off (styles.css); the canvas and the
   * timeline guard their gesture starts on `FM.collab.readOnly()`. A line above the inspector says why, in
   * words, so a Viewer is never left pressing things that do nothing. None of this is the lock — that is
   * the host, and the backstop in collab-session.js — it is what keeps a Viewer from feeling locked out. */
  function applyRoleClasses() {
    syncLive();                                  // #967 batch 2: every place the session's state is re-read re-reads LIVE too
    syncCmt();                                   // #967 batch 5: …and the comments bubble beside it
    const b = document.body;
    const r = C.myRole ? C.myRole() : 'owner';
    const ro = installed && (r === 'viewer' || r === 'commenter');
    b.classList.toggle('collab-ro', ro);
    b.classList.toggle('collab-commenter', ro && r === 'commenter');
    b.classList.toggle('collab-viewer', ro && r === 'viewer');
    let note = document.getElementById('collab-ro-note');
    if (!ro) { if (note) note.remove(); return; }
    const panel = document.getElementById('inspector-panel'), insp = document.getElementById('inspector');
    if (!panel || !insp || insp.parentNode !== panel) return;
    if (!note) { note = el('div', 'collab-ro-note'); note.id = 'collab-ro-note'; note.setAttribute('role', 'status'); }
    if (note.parentNode !== panel || note.nextSibling !== insp) panel.insertBefore(note, insp);
    const t = r === 'viewer' ? 'View only' : 'Comments only';
    if (note.textContent !== t) note.textContent = t;
  }
  U.applyRoleClasses = applyRoleClasses;

  /* ═══ #967 BATCH 2 · LIVE ON THE VIDEO (his pick A — tools/design/967/r2-owner.jpg, r3-guest.jpg) ═══════════════════
     While he shared with nobody in, the person+ on the stage was pixel-identical to not sharing (J1-3), and a friend saw
     nothing that said whose project it was or that it was live (J3-4 — the owner's name lived only in an aria-label). So:
     a red "● LIVE" pill right of the chip for him, and "● Live · <owner>" for a friend, the name as TEXT (§14.9). A tap is
     the chip's own door (U.openPeople): the Friends block — his sharing, or their panel with Leave. Offline, ended or off, it goes — the
     banner says those. Re-read from applyRoleClasses, which attach, detach, a role change and every syncBanner run. */
  let liveEl = null;
  function syncLive() {
    const s = C.session, st = document.getElementById('stage');
    let text = null, guest = false;
    if (installed && st && s && C.active && !s.ended) {
      if (s.isOwner) text = 'LIVE';
      else if (s.online !== false) { text = 'Live · ' + hostNameOf(s); guest = true; }
    }
    if (!text) {
      if (liveEl && liveEl.parentNode) liveEl.parentNode.removeChild(liveEl);
      liveEl = null;
      return;
    }
    if (!liveEl) {
      liveEl = el('button', 'collab-live');
      liveEl.id = 'collab-live';
      liveEl.type = 'button';
      liveEl.appendChild(el('i', 'clv-dot'));
      liveEl.appendChild(el('span', 'clv-txt'));
      liveEl.addEventListener('click', function (e) { e.stopPropagation(); U.openPeople(); });
    }
    if (liveEl.parentNode !== st) st.appendChild(liveEl);
    liveEl.classList.toggle('clv-guest', guest);
    const t = liveEl.querySelector('.clv-txt');
    if (t.textContent !== text) t.textContent = text;
    liveEl.setAttribute('aria-label', guest ? 'Live: ' + hostNameOf(s) + '’s project. See who is here, or leave' : 'Live: you are sharing this project. See who is here');
    placeLive();
  }
  /* Just past the chip, whose width is whatever the faces make it — the banner's own rule (placeBanner) in the other
     direction. The chip is #collab-people once a session draws it; with nobody in it has no box and LIVE takes the corner
     (#1243 G9 removed the person+ that used to sit there). */
  function placeLive() {
    const p = liveEl;
    if (!p || !p.parentNode) return;
    const stage = p.parentNode;
    const chip = [document.getElementById('collab-people')].filter(function (n) {
      return n && n.parentNode === stage && n.offsetWidth;
    })[0];
    const sr = stage.getBoundingClientRect();
    const left = chip ? Math.round(chip.getBoundingClientRect().right - sr.left + 6) : 8;
    if (p.style.left !== left + 'px') p.style.left = left + 'px';
    p.style.maxWidth = Math.max(60, Math.round(sr.width) - left - 46) + 'px';
  }

  /* ═══ #967 BATCH 5 · COMMENTS HAVE A DOOR ON THE VIDEO (his pick A — J4-5) ═══════════════════════════════════════════
     The only way to the comments was the chip → Canvas settings → Friends → Comments, and only while live; after Stop
     sharing there was none at all but a mark on the ruler. So: a speech bubble beside the chip (past LIVE when LIVE is up,
     so batch 2's pill stays by the chip), wearing the chip's glass, shown while the project is live or has comments, with a
     count of what arrived since he last looked (collab-comments.js `unread`). A phone thing, like LIVE: a PC keeps its
     comment surfaces (styles.css hides it above 700 px). Nothing here while the feature is off (§23). */
  let cmtEl = null;
  const CMT_SVG = 'M5.5 5h13A2.5 2.5 0 0 1 21 7.5v7a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 3.5V17h-2A2.5 2.5 0 0 1 3 14.5v-7A2.5 2.5 0 0 1 5.5 5z';
  function syncCmt() {
    const st = document.getElementById('stage');
    const CM = C.comments;
    const s = C.session;
    const live = !!(s && C.active && !s.ended);
    const on = !!(installed && st && CM && CM.installed && CM.installed() && (live || CM.list().length));
    if (!on) {
      if (cmtEl && cmtEl.parentNode) cmtEl.parentNode.removeChild(cmtEl);
      cmtEl = null;
      return;
    }
    if (!cmtEl) {
      cmtEl = el('button', 'collab-cmt');
      cmtEl.id = 'collab-cmt';
      cmtEl.type = 'button';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.9');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', CMT_SVG);
      svg.appendChild(path);
      cmtEl.appendChild(svg);
      cmtEl.appendChild(el('span', 'ccm-n hidden'));
      cmtEl.addEventListener('click', function (e) { e.stopPropagation(); if (C.comments) C.comments.open(); });
    }
    if (cmtEl.parentNode !== st) st.appendChild(cmtEl);
    const n = CM.unread ? CM.unread() : 0, open = CM.count();
    const badge = cmtEl.querySelector('.ccm-n');
    const txt = n ? (n > 99 ? '99+' : String(n)) : '';
    if (badge.textContent !== txt) badge.textContent = txt;
    badge.classList.toggle('hidden', !n);
    const label = n ? 'Comments: ' + n + ' new' : open ? 'Comments: ' + open + ' open' : 'Comments';
    if (cmtEl.getAttribute('aria-label') !== label) { cmtEl.setAttribute('aria-label', label); cmtEl.title = label; }
    placeCmt();
  }
  U.syncCmt = syncCmt;
  /* Just past whatever is last in the corner: LIVE when it is up, else the chip, else the corner itself (#1243 G9: no person+). */
  function placeCmt() {
    const b = cmtEl;
    if (!b || !b.parentNode) return;
    const stage = b.parentNode;
    const prev = [liveEl, document.getElementById('collab-people')].filter(function (n) {
      return n && n.parentNode === stage && n.offsetWidth;
    })[0];
    const sr = stage.getBoundingClientRect();
    const left = prev ? Math.round(prev.getBoundingClientRect().right - sr.left + 6) : 8;
    if (b.style.left !== left + 'px') b.style.left = left + 'px';
  }
  /* Whether the Friends block should carry a Comments row when nothing is live (the idle and shared-copy panels). */
  function hasComments() { return !!(C.comments && C.comments.installed && C.comments.installed() && C.comments.list().length); }

  function roleWords(r) { return r === 'viewer' ? 'a Viewer' : r === 'commenter' ? 'a Commenter' : 'an Editor'; }
  /* The owner changed this device's role: said, applied, and every open surface redrawn — now, not at
     the next thing the person tries (§16.3 "live role changes update these classes immediately"). */
  /* #1091: what this device may do with its copy, written on the copy's card each time the owner says it (a role, the
     room's switches, a welcome back), so a watch-only copy stays watch-only when there is no session to ask
     (FM.collab.watchOnly). A guest that has not been told the switches yet writes only its role. */
  function rememberRights(s) {
    if (!s || s.isOwner || !s.gpid || !FM.projects || !FM.projects.patchCollab) return;
    const patch = { role: s.role };
    if (s.roomSettings) patch.roExport = s.roomSettings.roExport !== false;
    try { FM.projects.patchCollab(s.gpid, patch); } catch (e) {}
  }
  U.onRole = function () {
    rememberRights(C.session);                   // #1091
    setAsk(null);                                // #967 B5: his role change is the answer to anything asked
    applyRoleClasses();
    const s = C.session;
    const root = panelRoot();
    if (root && s && !s.isOwner) drawGuestPanel(s, root === card ? undefined : root);
    U.friendsBar();
    if (C.comments && C.comments.onRole) { try { C.comments.onRole(); } catch (e) {} }
    if (s && !s.isOwner && FM.toast) FM.toast((s.hostName || 'The owner') + ' made you ' + roleWords(s.role), 2600);
  };
  U.onSettings = function () {
    const s = C.session;
    rememberRights(s);                           // #1091
    const root = panelRoot();
    if (root && s && !s.isOwner) drawGuestPanel(s, root === card ? undefined : root);
  };
  /* A comment was added, answered or resolved: the "Comments" row of whichever panel is open says so. */
  U.onComments = function () {
    syncCmt();                                   // #967 B5: the bubble's count and whether it shows
    const root = panelRoot();
    if (!root) return;
    const row = root.querySelector('.cs-comments');
    if (!row) return;
    const fresh = commentsRow();
    if (row.querySelector(':scope > .shr-lead')) shrDoor(fresh, SHR_IC.talk);   // Share live's own sheet: the new row is the door the old one was
    row.parentNode.replaceChild(fresh, row);
  };
  function commentsRow() {
    const n = C.comments ? C.comments.count() : 0;
    /* ⚠️ NOT `.cs-add`: that class is the "Connect with a code" door, and the S3 suite (and anything else)
       finds that door by it — a comments row sharing the class sat first in the card and took its clicks. */
    const b = btn('cs-navrow cs-comments', n ? 'Comments · ' + n + ' open' : 'Comments', function () {
      closeAny();
      if (C.comments) C.comments.open();
    });
    return b;
  }
  /* Test seam, the same one level of indirection `FM.collab._reload()` exists for (S2's note): the
     revocation above is a thing that has to be MEASURED as absent, and "no live offer" is not visible
     from outside the module any other way. */
  U._offer = function () { return offerLink; };

  U.share = function (opts) {
    const o = opts || {};
    if (!U.labsOn()) return Promise.resolve(null);
    /* S6: a pending note is NOT cleared by opening the panel — the knock that declined itself while the
       panel was shut (§19.3's "quiet note") has to still be there when he next looks. The note is spent
       by the draw that shows it, as before. */
    if (!o.keepStep) { shareStep = 'main'; veilInvite(); }   // #972: opened, not redrawn — the invite starts frosted
    const s = C.session;
    /* A guest's Share button opens the same card showing the session he is IN, never an arm. */
    if (s && !s.isOwner) return drawGuestPanel(s);
    if (!s) {
      /* ⚠️ A SHARED COPY WITH NO SESSION IS STILL SOMEBODY ELSE'S (S6 review). A copy reopened after iOS
         killed the app has no session while its reconnect runs, and this branch ARMED it — a new room of
         the guest's own, on the public relays, under the owner's project — and then the reconnect, finding
         a session, closed the link it had just made to the owner. So the copy gets its guest panel:
         what it is doing, and a Leave that works without a session. */
      const lc = cardOf(currentPid());
      if (lc && lc.collab) return Promise.resolve(drawLinkedPanel(lc));
      return armShare().then(function (ok) { return ok ? drawShare() : null; });
    }
    useRoom(s.pid || currentPid(), true);
    showCode();
    startHostRelay();                        // an ensure: a Codes-only flip, a lapsed code or a dropped relay comes back here
    return Promise.resolve(drawShare());
  };

  /* §12.1 arming, steps 1–7 — the Friends block's Start sharing (queue 945), and U.share() (the Share button's until #978,
     when every door became U.openPeople; the tests still call it). The ONLY ways to arm; opening the block is not one.
     Resolves true when a room is live. `arming` makes it one arm however many
     times it is pressed: the race check below runs before the async checkpoint, so two taps could both reach C.share. */
  function armShare() {
    if (arming) return arming;
    if (!U.labsOn() || C.session) return Promise.resolve(false);
    const lc = cardOf(currentPid());
    if (lc && lc.collab) return Promise.resolve(false);          // somebody else's copy never arms (S6 review)
    const a = arming = U.profile().then(function (p) {
      if (!p) return false;
      const pid = currentPid();
      return takeLock(hostLock(pid)).then(async function (mine) {
        if (!mine) {
          FM.ask({ title: OTHER_TAB, single: true, ok: 'OK', message: 'This project is being shared from another FreeMotion tab or window. Share from there, or stop sharing there first and try again here.' });
          return false;
        }
        const own = await ownIds();                      // #1371
        if (own === null || C.session || currentPid() !== pid) { dropMine(pid); return false; }
        const had = hasRoom(pid);
        useRoom(pid, true);
        /* queue 945: "New people join as" picked in the block before there was a room to write it to. */
        if (pendingLinkRole && hostRoom && hostRoom.settings) { hostRoom.settings.linkRole = pendingLinkRole; saveRoom(pid, hostRoom); }
        pendingLinkRole = null;
        showCode();                          // the panel is about to show it: live from the first second
        return checkpoint(pid, 'arm').then(function () {
          /* another project opened while the save point was written: that one is not what he shared */
          if (C.session || currentPid() !== pid) {
            dropMine(pid);
            /* the room made for it goes too: kept, it asked "Carry on sharing?" at the next opening of a project nobody was ever in */
            if (!had && !(C.session && C.session.pid === pid)) { dropRoom(pid); if (hostRoomPid === pid) { hostRoom = null; hostRoomPid = null; } }
            return false;
          }
          /* S6: the room's own id keys the media resume parts now that there is one (§15's note). */
          C.share({ ownerInfo: { name: p.name, color: p.color }, sid: hostRoom.sid, midFloor: hostRoom.midTop || 0 });
          afterArm();
          return true;
        });
      });
    });
    a.then(function () { if (arming === a) arming = null; }, function () { if (arming === a) arming = null; });
    return a;
  }

  /* §12.1 arming steps 8 and on, in one place for the Share button and for the resume on reopen. */
  function afterArm() {
    forgetPeerNotes();                       // #967: notes from a session that ended are not this one's
    /* #967 B3: live again — the room no longer carries the mark of the switch that paused it (see U.onDetach). */
    if (hostRoom && (hostRoom.paused || hostRoom.coded != null)) { delete hostRoom.paused; delete hostRoom.coded; saveRoom(hostRoomPid || currentPid(), hostRoom); }
    ridMid = Object.create(null); waived = Object.create(null);
    hostOlder = null;
    startHostRelay();
    /* S7: the room's switches reach every member from the first hello (collab-session.js sends them with
       the welcome), and a save point every ten minutes while anything changes (§12.4). */
    pushSettings();
    armCkpt();
    /* The foreground listener is for the WAKE LOCK as much as for the relay — a phone hosting with Codes
       only has no relay and still needs its lock back after every glance at another app — so it is
       installed here, at once, not when the relay's keys have been derived. */
    watchDoc();
    takeWake();
    /* §22: a phone that hosts has to stay awake — iOS drops every connection soon after the screen locks, and a wake lock only holds
       while the app is on screen. SAID ONCE, in the card's head, on the opening sharing starts in (#1255, 24 Nov, his words on this
       card: "as little as possible… no explanations at all"). It was a standing line of the panel since #967 J1-13, and before that
       a toast that rose over the short code as he read it out. Not a one-shot note either: the panel redraws when the link comes
       up a second later, and the note would be gone before he had read it. The block's close lets go of it (U.friendsClosed).
       Only when the block is open on a phone as sharing starts (review: a resume after a reload, or the stand-alone card, set it with
       nobody looking, and it showed at some later opening). */
    keepNote = isPhoneNow() && fhostLive();
    U.syncBanner();
  }

  /* ═══ queue 945 · WHAT THE FRIENDS BLOCK DRAWS ══════════════════════════════════════════════════════════════
     Routed by what is TRUE, and not one of the routes arms: Labs off → the switch; a guest → the guest panel; the owner,
     live → the Share panel itself; a shared copy with no session → its panel; otherwise → not shared yet, with Start sharing. */
  U.renderFriends = function (host, o) {
    if (!host) return null;
    /* #1255 HL2: in Share live's own sheet the body is what scrolls, and every draw makes a new one: somebody coming in or a role picked leaves him where he was */
    const b0 = shrNow && host === shrNow.host ? host.querySelector(':scope > .cs-body') : null, at = b0 ? b0.scrollTop : 0, was = host._shrPage;
    const out = drawFriends(host, o);
    if (shrNow && host === shrNow.host) {
      const b = host.querySelector(':scope > .cs-body');
      host._shrPage = frHelp ? '?' : shareStep;
      if (b && b !== b0 && at > 0 && was === host._shrPage) b.scrollTop = at;
    }
    return out;
  };
  function drawFriends(host, o) {
    if (shrNow && host !== shrNow.host) shrClose();   // #1255 HL2: the cog's block takes it over, so Share live's sheet goes
    /* #972: a NEW host is the block being opened (friendsClosed lets go of the old one) — the invite starts frosted. A
       redraw into the same host is not an opening, even without keepStep: Settings' apply() redraws it that way. */
    if (fhost !== host) { fhost = host; fhostShowedCode = false; veilInvite(); frHelp = false; }
    watchFriendsHost();
    if (!(o && o.keepStep)) shareStep = 'main';
    U.friendsBar();
    if (frHelp) return drawFriendsHelp(host);   // #1243 ST8: the "?" page stays up through a redraw until its ‹
    if (!U.labsOn()) return drawLabsOff(host);
    const s = C.session;
    if (s && !s.isOwner) return drawGuestPanel(s, host);
    if (s && shrNow && host === shrNow.host && shareStep === 'main') return hl2Live(drawShare(host), s);   // #1255 HL2: live, the steps stay the layout
    if (s) return drawShare(host);
    const lc = cardOf(currentPid());
    if (lc && lc.collab) return drawLinkedPanel(lc, host);
    if (shrNow && host === shrNow.host) return drawFriendsHL2(host);   // #1255 HL2: not shared yet, the steps are the layout
    return drawFriendsIdle(host);
  }
  /* ═══ #1243 ST8 — his words: "in the friends menu… It does have a lot of clutter. Like instead of having a section that's like how to use
     it, it because it shouldn't show you how to use it every single time. So all of the tutorial, like it should be bare bones simple
     just so it works, and then have a question mark button… that'll take you to another menu that gives you a tutorial like it will just
     show you the steps." So the block is bare (not shared yet: the title, Start sharing, Join, the switch and Done; off: the title, one
     line, Join, the switch and Done), and how it works — the steps and what gets sent — is one tap away behind the "?" in its head, with
     ‹ back. The steps are lesson 17's own (tutorials/17-work-with-friends.md through FM.tutorials), so the block and the Tutorials tab
     never disagree. Not shared yet, the three short steps show at once and the lesson takes their place once it has loaded; off and
     live, the short steps for where he is stay on top and the lesson goes under them (review: live, the lesson alone told someone
     already sharing to tap Start sharing); a friend gets the lesson only (the short steps are the owner's). Offline, what was drawn at
     once stays. Name and colour are still asked for at Start sharing (U.profile, armShare), and "New people join as" is in the live
     view's ⚙ Sharing settings. */
  let frHelp = false;
  let keepNote = false;          // #1255: "Keep FreeMotion open while you share" in the live card's head, from afterArm() until the block closes
  function helpButton(host) {
    const q = btn('cs-help', '?', function () { frHelp = true; if (fhost === host && host.isConnected) U.renderFriends(host, { keepStep: true }); });
    q.setAttribute('aria-label', 'How Work with friends works');
    return q;
  }
  function drawFriendsHelp(host) {
    const state = !U.labsOn() ? 'off' : (C.session && !C.session.isOwner) ? 'guest' : C.session ? 'live' : 'idle';
    /* A redraw for the same state (somebody joins, a role changes) keeps the page as it is: its scroll, the lesson and his focus. */
    const kept = host.querySelector('.cs-helpbody');
    if (kept && kept._state === state) return host;
    const c = mountHost(host);
    const head = el('div', 'cs-head');
    const bk = el('div', 'cs-backrow');
    const back = btn('cs-backbtn', '‹', function () { frHelp = false; if (fhost === host && host.isConnected) U.renderFriends(host, { keepStep: true }); });
    back.setAttribute('aria-label', 'Back');
    bk.appendChild(back);
    bk.appendChild(el('h2', 'fm-ask-title', 'How Work with friends works'));
    head.appendChild(bk);
    c.appendChild(head);
    const body = el('div', 'cs-body cs-helpbody');
    body._state = state;
    const art = el('div', 'cs-lesson');
    if (state !== 'guest') art.appendChild(howItWorks(state));   // at once, and the offline answer
    body.appendChild(art);
    body.appendChild(privacyBlock());
    c.appendChild(body);
    if (FM.tutorials && FM.tutorials.load && FM.tutorials.render) {
      FM.tutorials.load('17-work-with-friends.md').then(function (src) {
        if (!frHelp || fhost !== host || !art.isConnected) return;
        const box = el('div', 'cs-lesson-full');
        FM.tutorials.render(src, box);           // createElement + textContent only (js/tutorials.js)
        if (!box.querySelector('.tut-steps li')) return;
        if (state === 'idle') art.textContent = '';   // the lesson's steps are the not-shared steps; off and live keep theirs on top
        art.appendChild(box);
      }, function () {});
    }
    try { back.focus({ preventScroll: true }); } catch (e) {}
    return c;
  }
  function drawFriendsIdle(host) {
    const c = mountHost(host);
    const head = el('div', 'cs-head cs-head-q');
    head.appendChild(el('h2', 'fm-ask-title', 'Share “' + projectName() + '” live'));   // #967 B4: the action is Share live
    head.appendChild(el('div', 'cs-state cs-said', stateLine(null)));   // cs-said: the block's bar over it says it too (styles.css, #1386 12)
    /* #967: the one-shot line — what just happened (Stop sharing from Home, a name prompt he backed out of). */
    drawNote(head);
    head.appendChild(helpButton(host));          // #1243 ST8: the steps moved behind it (were howItWorks() here)
    c.appendChild(head);
    const body = el('div', 'cs-body');
    c.appendChild(body);
    /* (#1243 ST8: his "you" row with Set up… / Change… went — Start sharing asks for the name and colour the first time, and
       ⚙ Sharing settings has them after.) */
    const start = btn('cs-start accent', 'Start sharing', function () {
      start.disabled = true;
      armShare().then(function (ok) {
        /* #967: backing out of the name prompt Start sharing raised said nothing at all — the block just went back to
           "Not sharing". A name is what sharing needs, so that is what it says. */
        if (!ok && !U.getProfile()) shareNote = 'Add a name to start sharing.';
        if (fhost === host && host.isConnected) U.renderFriends(host); else start.disabled = false;
      }, function () { start.disabled = false; });
    });
    body.appendChild(start);
    /* (#1243 ST8: the line under Start sharing and "New people join as" went: bare bones. What he gets is said behind the "?"; who a
       link lets in is set in ⚙ Sharing settings once there is a room.) */
    body.appendChild(joinLinkRow());
    /* #967 B5 (J4-5): the project's comments outlive the sharing — after Stop sharing this was the one place they had gone. */
    if (hasComments()) body.appendChild(commentsRow());
    c.appendChild(offRow(host));
    /* (#1243 ST9: this Done goes when the cog has its one Done for every block; that is not built yet) */
    const foot = el('div', 'cs-foot');
    foot.appendChild(btn('cs-done', 'Done', function () { closeAny(); }));
    c.appendChild(foot);
    return c;
  }
  /* With Labs off the bar still shows (his pick) — and opened, it says what live sharing is and offers the one switch.
     The privacy line is the Labs switch's own, because turning it on here is turning on exactly that.
     #967 batch 2: the switch is the same "Work with friends" row the block keeps in every state, at the same foot — so it is
     turned on where it will be turned off, and the words say so instead of pointing at Settings (J3-1, his pick A). */
  function drawLabsOff(host) {
    const c = mountHost(host);
    const head = el('div', 'cs-head cs-head-q');
    head.appendChild(el('h2', 'fm-ask-title', 'Work with friends'));   // #967 B4: the feature's one name
    head.appendChild(el('div', 'cs-state', 'Off'));                    // "still being tested" is said once, on the Settings switch
    /* Kept, not used up: turning it off draws this block twice (C.end → onDetach, then syncLabs' own redraw — and for a
       guest a third time when C.leave settles), and a one-shot line spent on the first draw left the owner with silence.
       It goes when the block closes (U.friendsClosed) or the feature comes back on (U.syncLabs). */
    if (offNote) head.appendChild(el('div', 'cs-note', offNote));
    head.appendChild(helpButton(host));          // #1243 ST8: the steps and the privacy note moved behind it
    c.appendChild(head);
    const body = el('div', 'cs-body');
    c.appendChild(body);
    body.appendChild(joinLinkRow());
    /* The privacy line stays HERE, beside the switch it is about (turning it on here is turning on exactly that); the ? repeats it. */
    body.appendChild(privacyBlock());
    c.appendChild(offRow(host));
    const foot = el('div', 'cs-foot');   // (#1243 ST9: kept until the cog's one Done is built)
    foot.appendChild(btn('cs-done', 'Done', function () { closeAny(); }));
    c.appendChild(foot);
    return c;
  }

  /* ═══ #967 BATCH 2 · WHAT THE BLOCK SAYS IN EVERY STATE ═══════════════════════════════════════════════════════════
     His words: "there's a switch to turn it on, but you can never turn it off on any project ever … make sure it … actually
     makes sense for someone who doesn't know how to use it". Three pieces, each his recommended pick (tools/design/967/r1). */
  let offNote = null;            // the Labs-off view's line: what turning it off just stopped (from offRow); kept until the block closes or it is on again
  /* HOW IT WORKS, in three numbered lines at the top of the block — before and after turning it on (pick A of "where
     'How it works' sits"). The numbers are drawn, not typed into the text, so the line reads as the step.
     With the feature off there is no Start sharing to tap yet — the one thing that moves him on is the switch at the foot —
     so step 1 names that first (review: a first-timer following "Tap Start sharing" found nothing to tap). */
  /* #1243 ST8 review (E1-R7): the steps are drawn on the "?" page, where the switch is NOT below them (it is at the foot of the block
     behind the ‹), and in a live session he is already sharing — so off names where the switch is, and live starts at the link. */
  function howItWorks(state) {
    const ol = el('ol', 'cs-how');
    const steps = ['Send your friend the link', 'Start editing together'];   // #1255, his words of 24 Nov: the dash "just looks written by AI… let's go with start editing together"
    if (state !== 'live') steps.unshift(state === 'off' ? 'Go back (‹) and turn on Work with friends at the foot of the block, then tap Start sharing' : 'Tap Start sharing');
    steps.map(function (t, i) { return [String(i + 1), t]; }).forEach(function (x) {
      const li = el('li');
      li.appendChild(el('b', null, x[0]));
      li.appendChild(document.createTextNode(x[1]));
      ol.appendChild(li);
    });
    return ol;
  }
  /* THE WAY IN FOR A FRIEND, from the block that could only share (J2-4): the same door as Home's Join. */
  function joinLinkRow() {
    /* B4/B5 review: never a bare "code" (tools/design/967/b4/words.html) — a friend may be holding either kind. */
    const b = btn('cs-navrow cs-joinlink', 'Got an invite? Join with what your friend sent', function () { closeAny(); U.joinDoor(); });
    /* (#1255, 24 Nov: the line "Paste their link or swap code, or type their short code" stood under it; the Join sheet it opens asks for exactly that) */
    return b;
  }
  /* THE OFF SWITCH THAT STAYS (J3-1, blocker — pick A: "a quiet switch row at the foot of the Friends block, in every
     state; it sits exactly where he turned it on"). Pinned between the scrolling body and the foot, so it is on screen
     whatever the body holds. On is the setting's own; off goes through Batch 1's confirm (U.confirmLabsOff), which names
     what stops and for whom, and its sentence is said where he is looking — the block's own head, or a toast when the
     card it was in closes with the switch. */
  function offRow(host, state) {   // state: 'On' or 'Off', where the page's drawing says it (Share live)
    const on = U.labsOn();
    const row = switchRow('Work with friends', state || '', on, function (v) {
      if (!FM.settings || !FM.settings.set) return;
      if (v) { FM.settings.set('collabLabs', true); return; }   // → syncLabs, which redraws the block to what is true
      Promise.resolve(U.confirmLabsOff ? U.confirmLabsOff() : { ok: true, said: null }).then(function (r) {
        if (!r || !r.ok || !U.labsOn()) return;
        const inBlock = !!host && fhost === host && host.isConnected;
        if (inBlock) offNote = r.said || null;
        FM.settings.set('collabLabs', false);                   // → syncLabs: every room dropped, the block redrawn off
        if (!inBlock && r.said && FM.toast) FM.toast(r.said, 3200);
      });
    });
    row.classList.add('cs-offrow');
    return row;
  }
  /* Everything the block holds, let go — at every close of the dialog, and by the observer at a bare hide. */
  U.friendsClosed = function () {
    if (shrNow) { shrClose(); return; }         // #1255 HL2: whoever lets the block go takes Share live's sheet with it (it comes back here)
    abandonSas();                               // #967: closing the block mid-check says "not let in"
    if (fhostObs) { try { fhostObs.disconnect(); } catch (e) {} fhostObs = null; }
    if (fhostShowedCode) { fhostShowedCode = false; touchCode(); }
    const b = fhost || document.getElementById('cv-fr-body');
    if (b) b.textContent = '';
    fhost = null;
    veilInvite();                               // #972: closed — the next opening starts frosted
    pendingLinkRole = null;
    offNote = null;                             // said once, where he was looking — not again at the next opening
    frHelp = false;                             // #1243 ST8: the next opening starts on the block, not its "?" page
    keepNote = false;                           // #1255: said on the opening sharing started in, not at the next one
    U.friendsBar();
  };
  /* THE BAR: what is true in one line, and who is here. Names and colours came from other devices: textContent, and the
     colour through the palette check into a custom property, never a raw style string (§14.9). Counts OTHER people, like
     the card's head and the stage chip, so all three agree. */
  let friendsSig = '';
  /* #1255 FC3: on a phone's Friends page the page's own head says Friends and how it stands, so the block's title and state step aside in it and its "?" stands
     in that head, beside the way back (tools/look/layout/cog.css shows it there and nowhere else) */
  function friendsHelpKey() {
    const exp = document.getElementById('cv-fr-exp'), was = document.getElementById('cv-fr-q'), on = !!(FM._fullLook && FM._fullLook());
    if (!exp || on === !!was) return;
    if (was) { was.remove(); return; }
    const q = btn('cv-fr-q', '?', function (e) { e.stopPropagation(); frHelp = true; if (fhost && fhost.isConnected) U.renderFriends(fhost, { keepStep: true }); });   // the head's own tap goes back to the menu
    q.id = 'cv-fr-q';
    q.setAttribute('aria-label', 'How Work with friends works');
    exp.parentNode.insertBefore(q, exp);
  }
  U.friendsBar = function () {
    const sub = document.getElementById('cv-fr-sub'), faces = document.getElementById('cv-fr-faces');
    if (!sub || !faces) return;
    friendsHelpKey();
    const s = C.session;
    let live = false, text, tail = '';   // tail: what the bar's narrow tile leaves out (#1386 12)
    if (!U.labsOn()) text = 'Share live with friends';
    else if (s && s.isOwner) {
      live = true;
      const n = s.peerIds ? s.peerIds().length : 0;
      text = n ? n + (n === 1 ? ' person here' : ' people here') : 'waiting for someone';
    } else if (s) {
      live = !s.ended && s.online !== false;
      text = s.ended ? (C.watchOnly && C.watchOnly(s.gpid) ? 'Ended: watch only, not kept' : 'Ended: your copy stays here') : s.online === false ? 'Offline, reconnecting' : 'shared with you';   // #1091
    } else {
      const lc = cardOf(currentPid());
      if (lc && lc.collab) text = 'Shared by ' + hostNameFor(lc.id) + ' · not connected';
      else { text = 'Not sharing'; tail = ' · invite people'; }
    }
    const people = (s && U.labsOn() && C.presence && C.presence.people) ? C.presence.people() : [];
    const sig = JSON.stringify([live, text, tail, people.map(function (p) { return [p.name, p.color, p.st]; })]);
    if (sig === friendsSig && sub.firstChild) return;
    friendsSig = sig;
    sub.textContent = '';
    if (live) { sub.appendChild(el('span', 'cv-fr-live', '● Live')); sub.appendChild(document.createTextNode(' · ' + text)); }
    else { sub.textContent = text; if (tail) sub.appendChild(el('span', 'cv-fr-tail', tail)); }
    faces.textContent = '';
    const ini = (C.presence && C.presence.initials) ? C.presence.initials : function (n) { return (cleanName(n).charAt(0) || '?').toUpperCase(); };
    people.slice(0, 3).forEach(function (p) {
      const f = el('span', 'cv-fr-face' + (p.st && p.st !== 'here' ? ' away' : ''), ini(p.name));
      f.style.setProperty('--peer', cleanColor(p.color) || '#888888');
      faces.appendChild(f);
    });
    if (people.length > 3) faces.appendChild(el('span', 'cv-fr-more', '+' + (people.length - 3)));
  };
  /* The people door — the faces chip, the LIVE pill, Home's "Share live…" (the stage's person+ was one until #1243 G9): Canvas settings with
     Friends big, at EVERY width (#978 — on a PC it used to be the Share card, which armed a room on the first press). A second
     press closes it (the 944 rule); it NEVER arms, and never falls back to U.share(), which does (critic's finding) — only the
     block's Start sharing starts anything.
     `from` is the button to hang the pair off on a PC. Only the person+ passes itself, and it has no box above 700 px (#983 —
     the Share button beside Export that used to pass itself is gone), so on a PC every door hangs the pair from the cog. */
  U.openPeople = function (from) {
    const homeUp = !!(FM.home && FM.home.isOpen && FM.home.isOpen());
    if (homeUp || !FM.openCanvasDialog) return Promise.resolve(null);
    const d = friendsDlg();
    if (d && !d.classList.contains('hidden')) { if (FM.closeCanvasDialog) FM.closeCanvasDialog(); return Promise.resolve(null); }
    FM.openCanvasDialog({ block: 'friends', from: (from && from.nodeType === 1) ? from : null });
    return Promise.resolve(null);
  };

  /* ═══ #1255 HL2 · SHARE LIVE FROM HOME, IN THE NEW LOOK ══════════════════════════════════════════════════════════════════════
     His pick, 24 Nov about 12:29: "HL2 is good, but I don't like the text saying they tap it, you're both editing, because it's got like
     the M dash in it and it just looks written by AI. Just maybe let's go with start editing together." And of this card, about 15:27:
     "as clean and simple as possible, with no explanations at all. And just you can have a question mark that takes you to the tutorial
     page that explains it all there."
     Home's Share live opens the project and then THIS: the very card the Friends block draws (U.renderFriends, in every state, and never
     an arm: only Start sharing starts anything), in a frame of its own instead of the cog. On a phone (up to 700 px) a sheet from the
     bottom over a dim (home2/HL2-dark-phone, HL-REC-light-phone); on a computer one wide panel hung from the cog on its pointer
     (HL-REC-dark-desk, HL-REC-light-desk). Not shared yet, the steps are the layout (drawFriendsHL2): Start sharing under 1, the link,
     QR and short code under 2, you under 3, with who joins as what, the privacy line (Q22: kept), the way in for a friend, the switch
     and Done. Live, the steps stay (hl2Live: the block's live drawing, its pieces moved into them). Every other state (a friend's copy,
     the feature off, the "?" page, the swap and settings steps) is the block's own drawing in the same frame.
     Only while the look is on and the editor is the Full one (FM._fullLook): in the Simple editor, and with the look off, Home's Share
     live opens the cog's Friends block exactly as before. Names are text (el sets textContent); the colour goes through the palette.
     Rules: tools/look/layout/share.css. */
  const SHR_NS = 'http://www.w3.org/2000/svg';
  const SHR_IC = {
    link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
    qr: [['rect', { x: 4, y: 4, width: 6, height: 6, rx: 1 }], ['rect', { x: 14, y: 4, width: 6, height: 6, rx: 1 }], ['rect', { x: 4, y: 14, width: 6, height: 6, rx: 1 }], 'M14 14h2.5v2.5M20 14v6h-3M14 18.5V20'],
    code: [['rect', { x: 3, y: 7, width: 18, height: 10, rx: 2 }], 'M7 12h.01M10.5 12h.01M14 12h.01M17.5 12h.01'],
    person: [['circle', { cx: 12, cy: 8.5, r: 3.6 }], 'M5 20a7 7 0 0 1 14 0'],
    paste: [['rect', { x: 5.5, y: 5, width: 13, height: 16, rx: 2 }], 'M9 5V3.5h6V5', 'M9 11h6M9 15h4'],
    talk: ['M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z'],
    down: ['M7 10l5 5 5-5'],
    next: ['M9 5l7 7-7 7'],
  };
  /* a line drawing on the 24 grid at the set's 1.6 stroke, in the text's own colour; constants only, nothing from a person goes in */
  function shrSvg(parts, cls) {
    const s = document.createElementNS(SHR_NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.6');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('class', 'shr-ic' + (cls ? ' ' + cls : ''));
    parts.forEach(function (p) {
      const n = document.createElementNS(SHR_NS, typeof p === 'string' ? 'path' : p[0]);
      if (typeof p === 'string') n.setAttribute('d', p);
      else Object.keys(p[1]).forEach(function (k) { n.setAttribute(k, String(p[1][k])); });
      s.appendChild(n);
    });
    return s;
  }
  /* D1's pointer, 12 x 9, the panel's own fill with its hairline round the tip (the boards' .ptr) */
  function shrPtr(cls) {
    const s = document.createElementNS(SHR_NS, 'svg');
    s.setAttribute('viewBox', '0 0 12 9'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false'); s.setAttribute('class', cls);
    [['shr-pf', 'M0 9V7.5L4.6 2.1Q6 .4 7.4 2.1L12 7.5V9z'], ['shr-ps', 'M0 7.5 4.6 2.1Q6 .4 7.4 2.1L12 7.5']].forEach(function (a) {
      const p = document.createElementNS(SHR_NS, 'path'); p.setAttribute('class', a[0]); p.setAttribute('d', a[1]); s.appendChild(p);
    });
    return s;
  }
  function shrOn() { return !!(FM._fullLook && FM._fullLook()); }
  function shrPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches); }
  function shrShown(b) { if (!b || !b.isConnected) return null; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? b : null; }
  U.shareHome = function () {
    if (!shrOn()) return U.openPeople();
    if (FM.home && FM.home.isOpen && FM.home.isOpen()) return Promise.resolve(null);   // as the people door: never over Home
    if (shrNow) { shrClose(); return Promise.resolve(null); }                          // a second press closes it (the 944 rule)
    document.querySelectorAll('body > .shr-scrim').forEach(function (k) { k.parentNode.removeChild(k); });   // one still sliding away goes now
    const dlg = friendsDlg();
    if (dlg && !dlg.classList.contains('hidden') && FM.closeCanvasDialog) FM.closeCanvasDialog();
    const phone = shrPhone();
    const root = el('div', 'shr-scrim shr-arrive');
    const box = el('div', 'shr-hl2 shr-arrive');
    box.id = 'shr-hl2';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Share live');
    const host = el('div', 'shr-host');
    box.appendChild(host);
    shrFrame(box, phone);
    root.appendChild(box);
    document.body.appendChild(root);
    const n = shrNow = { root: root, box: box, host: host, phone: phone, src: null, off: [] };
    /* the cog pressed again closes the panel hung from it (the 944 rule) and never opens its own menu over it */
    const again = function (e) { if (shrNow !== n) return; e.preventDefault(); e.stopImmediatePropagation(); shrClose(); };
    const hold = function () {
      n.src = n.phone ? null : shrShown(document.getElementById('btn-settings'));
      if (n.src) { n.src.classList.add('pop-src'); n.src.addEventListener('click', again, true); }   // the cog stays lit above the dim, as the cog's own pair lifts it
    };
    const letGo = function () { if (n.src) { n.src.classList.remove('pop-src'); n.src.removeEventListener('click', again, true); n.src = null; } };
    hold(); n.off.push(letGo);
    let down = false;
    root.addEventListener('pointerdown', function (e) { down = e.target === root; });
    root.addEventListener('click', function (e) { if (e.target === root && down) shrClose(); down = false; });
    const esc = function (e) {
      if (e.key !== 'Escape' || shrNow !== n || card || document.querySelector('#fm-ask:not(.hidden), #ctx-menu:not(.hidden)')) return;
      e.preventDefault(); e.stopPropagation(); shrClose();
    };
    window.addEventListener('keydown', esc, true);
    n.off.push(function () { window.removeEventListener('keydown', esc, true); });
    const lookGone = function () { if (shrNow === n && !shrOn()) shrClose(); };   // its rules leave with the look: so does the sheet
    window.addEventListener('fm-look', lookGone);
    n.off.push(function () { window.removeEventListener('fm-look', lookGone); });
    window.addEventListener('resize', shrHang);
    const ro = (typeof ResizeObserver !== 'undefined') ? new ResizeObserver(function () { shrHang(); }) : null;
    if (ro) ro.observe(box);
    n.off.push(function () { window.removeEventListener('resize', shrHang); if (ro) ro.disconnect(); });
    /* the window taken across 700 px while it is up (a phone turned on its side, a computer's window made narrow): the sheet and the panel are one block in two
       frames, so the frame is changed round it and what he is in the middle of stays */
    n.off.push(shrTurn(function () {
      if (shrNow !== n || n.phone === shrPhone()) return;
      letGo(); n.phone = !n.phone;
      box.classList.remove('shr-up', 'shr-mid');
      ['--shr-x', '--shr-y', '--shr-ox', 'max-height'].forEach(function (p) { box.style.removeProperty(p); });
      shrFrame(box, n.phone); hold(); shrHang();
    }));
    U.renderFriends(host);
    shrHang();
    if (FM.modalFocus) { try { FM.modalFocus(root, n.src || document.activeElement); } catch (e) {} }
    return Promise.resolve(box);
  };
  /* a phone's sheet has its grab line and a computer's panel its pointer; the rest of the two is the look's rules */
  function shrFrame(box, phone) {
    box.classList.toggle('shr-sheet', phone); box.classList.toggle('shr-pnl', !phone);
    box.querySelectorAll(':scope > .shr-grab, :scope > .shr-ptr').forEach(function (k) { k.parentNode.removeChild(k); });
    const top = phone ? el('span', 'shr-grab') : shrPtr('shr-ptr');
    top.setAttribute('aria-hidden', 'true');
    box.insertBefore(top, box.firstChild);
  }
  /* FN each time the window crosses 700 px; gives back the way to stop it */
  function shrTurn(fn) {
    const mq = window.matchMedia && window.matchMedia('(max-width: 700px)');
    if (!mq || !mq.addEventListener) return function () {};
    mq.addEventListener('change', fn);
    return function () { mq.removeEventListener('change', fn); };
  }
  U._shareSheet = function () { return shrNow ? shrNow.box : null; };   // suite seam: the sheet or panel on screen, if any
  /* a computer's panel hangs 9 px under the cog on its pointer, the cog 126 px in from its right edge as the board draws them, or above
     the cog where there is more room there; where neither side holds it, what is between its head and its foot scrolls; with no cog on screen
     it sits in the middle with no pointer. SHR_LOW: a frame lower than that scrolls whole, because its head and foot take about 150 px of it */
  const SHR_LOW = 320;
  function shrHang() {
    const n = shrNow;
    if (!n) return;
    if (n.phone) { n.box.classList.toggle('shr-low', window.innerHeight - 48 < SHR_LOW); return; }
    const box = n.box, r = shrShown(n.src) ? n.src.getBoundingClientRect() : null;
    box.style.maxHeight = '';
    const w = box.offsetWidth, h = box.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    box.classList.remove('shr-up', 'shr-mid');
    let x, y, room;
    if (!r) {
      room = vh - 24;
      x = Math.max(12, Math.round((vw - w) / 2));
      y = Math.max(12, Math.round((vh - Math.min(h, room)) / 2));
      box.classList.add('shr-mid');
    } else {
      const cx = r.left + r.width / 2, below = vh - r.bottom - 21, above = r.top - 21;
      const up = h > below && above > below;
      room = up ? above : below;
      x = Math.round(Math.min(Math.max(12, cx + 126 - w), vw - w - 12));
      y = Math.round(up ? r.top - 9 - Math.min(h, Math.max(160, room)) : r.bottom + 9);
      if (up) box.classList.add('shr-up');
      box.style.setProperty('--shr-ox', Math.round(Math.min(Math.max(20, cx - x), w - 20)) + 'px');
    }
    box.style.setProperty('--shr-x', x + 'px');
    box.style.setProperty('--shr-y', y + 'px');
    box.style.maxHeight = Math.max(160, room) + 'px';
    box.classList.toggle('shr-low', Math.max(160, room) < SHR_LOW);
  }
  function shrClose() {
    const n = shrNow;
    if (!n) return;
    shrNow = null;
    n.off.forEach(function (f) { try { f(); } catch (e) {} });
    if (n.src) n.src.classList.remove('pop-src');
    if (FM.modalFocus) { try { FM.modalFocus(n.root, null); } catch (e) {} }
    /* what he was looking at stays on the sheet while it slides away: a copy, because letting the block go empties its host */
    const ghost = n.host.cloneNode(true);
    ghost.querySelectorAll('[id]').forEach(function (k) { k.removeAttribute('id'); });   // a copy to look at: no id of the block's twice in the page
    if (n.host.parentNode) n.host.parentNode.replaceChild(ghost, n.host);
    U.friendsClosed();                          // the block let go, as the cog's close lets it go (fhost is the sheet's host)
    n.box.inert = true;
    n.root.classList.remove('shr-arrive'); n.box.classList.remove('shr-arrive');
    const gone = function () { if (n.root.parentNode) n.root.parentNode.removeChild(n.root); };
    if (!n.phone || !shrOn()) { gone(); return; }   // a computer's panel, or a look gone with its rules: at once
    n.root.classList.add('shr-leave'); n.box.classList.add('shr-leave');
    n.box.addEventListener('animationend', function (e) { if (e.target === n.box) gone(); });
    setTimeout(gone, 400);
  }
  /* a role button's typed ▾ becomes the drawn chevron (the text before it is the block's own, left as it is) */
  function shrChev(b) {
    if (!b || !b.firstChild || b.firstChild.nodeType !== 3 || !/▾\s*$/.test(b.firstChild.nodeValue)) return;
    b.firstChild.nodeValue = b.firstChild.nodeValue.replace(/\s*▾\s*$/, '');
    const v = shrSvg(SHR_IC.down, 'shr-chev');
    v.setAttribute('width', '14'); v.setAttribute('height', '14');   // its size where no rule of the look gives it one
    b.appendChild(v);
  }
  /* …in every place a role is picked under the look: the sheet, the cog's Friends block, a card of its own */
  function roleChev(b) { if (FM._fullLook && FM._fullLook()) shrChev(b); return b; }
  function shrPick(row) { shrChev(row && row.querySelector('.cs-joinas')); }
  /* a row that opens another place (Join, Comments): a drawing before its name, the chevron after it */
  function shrDoor(row, parts) {
    if (row.firstChild && row.firstChild.nodeType === 3) { const words = row.firstChild, t = el('span', 'shr-navt'); row.replaceChild(t, words); t.appendChild(words); }
    row.insertBefore(shrSvg(parts, 'shr-lead'), row.firstChild);
    row.appendChild(shrSvg(SHR_IC.next, 'shr-chev'));
    return row;
  }
  function shrStep(num, label, content, cur) {
    const li = el('li', cur ? 'shr-cur' : 'shr-later');
    li.appendChild(el('span', 'shr-n', num));
    li.appendChild(el('span', 'shr-l', label));
    const cc = el('div', 'shr-c');
    cc.appendChild(content);
    li.appendChild(cc);
    return li;
  }
  /* NOT SHARED YET, as HL2 draws it. Start sharing is the block's own (armShare: the name and colour asked the first time, nothing armed
     by opening); "New people join as" is held until Start sharing (joinAsRow pending); the way in for a friend is the same door. */
  function drawFriendsHL2(host) {
    const c = mountHost(host);
    const head = el('div', 'cs-head cs-head-q shr-head');
    head.appendChild(el('h2', 'fm-ask-title', 'Share “' + projectName() + '” live'));
    head.appendChild(el('div', 'cs-state shr-state', stateLine(null)));
    drawNote(head);
    head.appendChild(helpButton(host));
    c.appendChild(head);
    const body = el('div', 'cs-body shr-body');
    c.appendChild(body);
    const cols = el('div', 'shr-cols');
    body.appendChild(cols);
    const steps = el('ol', 'shr-steps');
    cols.appendChild(steps);
    const start = btn('cs-start accent shr-start', 'Start sharing', function () {
      start.disabled = true;
      armShare().then(function (ok) {
        if (!ok && !U.getProfile()) shareNote = 'Add a name to start sharing.';
        if (fhost === host && host.isConnected) U.renderFriends(host); else start.disabled = false;
      }, function () { start.disabled = false; });
    });
    steps.appendChild(shrStep('1', 'Tap Start sharing', start, true));
    const slots = el('div', 'shr-slots');
    slots.setAttribute('aria-hidden', 'true');   // what step 2 will hold once sharing starts; nothing to press yet
    [['Link', SHR_IC.link], ['QR', SHR_IC.qr], ['Short code', SHR_IC.code]].forEach(function (x) {
      const sl = el('span', 'shr-slot');
      sl.appendChild(shrSvg(x[1]));
      sl.appendChild(document.createTextNode(x[0]));
      slots.appendChild(sl);
    });
    steps.appendChild(shrStep('2', 'Send your friend the link', slots));
    const me = U.getProfile();
    const you = el('div', 'shr-you');
    const dot = el('span', 'shr-dot');
    dot.setAttribute('aria-hidden', 'true');
    dot.style.background = (me && cleanColor(me.color)) || suggestColor();
    you.appendChild(dot);
    const yt = el('span', 'shr-ytx');
    yt.appendChild(el('span', 'shr-yname', 'You'));
    yt.appendChild(el('span', 'shr-ysub', me ? me.name : 'Not set up'));
    you.appendChild(yt);
    you.appendChild(btn('shr-setup', me ? 'Change…' : 'Set up…', function () {
      U.profile({ force: true }).then(function () { if (fhost === host && host.isConnected) U.renderFriends(host, { keepStep: true }); });
    }));
    steps.appendChild(shrStep('3', 'Start editing together', you));
    const side = el('div', 'shr-side');
    cols.appendChild(side);
    const jr = joinAsRow({ pending: true });
    shrPick(jr);
    side.appendChild(jr);
    side.appendChild(shrDoor(joinLinkRow(), SHR_IC.link));
    if (hasComments()) side.appendChild(shrDoor(commentsRow(), SHR_IC.talk));
    const off = offRow(host, U.labsOn() ? 'On' : 'Off');   // the switch's state, said once (HN: what it does is behind the ?)
    c.appendChild(off);
    const foot = el('div', 'cs-foot shr-foot');
    foot.appendChild(btn('cs-done', 'Done', function () { closeAny(); }));
    c.appendChild(foot);
    return c;
  }
  /* LIVE, THE STEPS STAY THE LAYOUT (the board's "the link, QR and code slots under 2"): 1 done, the invite under 2, the people under 3
     (2 is the current step until somebody is in, then 3), who gets asked and who joins as what beside them. The block's own live drawing
     (drawShare) is made first and its pieces are only moved, so every redraw, every update in place, every button and the swap door
     are the block's own; the invite's own label goes where the step says it (with Swap codes only on, the state it reports stays). */
  function hl2Live(c, s) {
    const body = c && c.querySelector(':scope > .cs-body');
    const people = body && body.querySelector(':scope > .cs-people'), invite = body && body.querySelector(':scope > .cs-invite');
    if (!people || !invite) return c;
    const n = s && s.peerIds ? s.peerIds().length : 0;
    body.classList.add('shr-body');
    const cols = el('div', 'shr-cols'), steps = el('ol', 'shr-steps'), side = el('div', 'shr-side');
    const one = el('li', 'shr-done'), tick = el('span', 'shr-n');
    tick.appendChild(shrSvg(['M7.5 12.4l3 3 6-6.6'], 'shr-tick'));
    one.appendChild(tick);
    one.appendChild(el('span', 'shr-l', 'Tap Start sharing'));
    steps.appendChild(one);
    const said = invite.querySelector(':scope > .cs-rowlabel'), codesOnly = invite.classList.contains('cs-invite-off');
    if (said && !codesOnly) said.parentNode.removeChild(said);
    const two = shrStep('2', codesOnly ? 'Swap codes with your friend' : 'Send your friend the link', invite, !n);   // with no link to send, the swap is the way in
    const door = body.querySelector(':scope > .cs-add');
    if (door) two.querySelector(':scope > .shr-c').appendChild(door);   // right under the link: "Swap codes instead, below" (relayLine) is then what he sees next
    steps.appendChild(two);
    people.querySelectorAll('.cs-role').forEach(shrChev);
    steps.appendChild(shrStep('3', 'Start editing together', people, !!n));
    ['.cs-row:not(.cs-joinrow)', '.cs-joinrow', '.cs-comments'].forEach(function (q) { const k = body.querySelector(':scope > ' + q); if (k) side.appendChild(k); });
    const talk = side.querySelector(':scope > .cs-comments');
    if (talk) shrDoor(talk, SHR_IC.talk);
    shrPick(side);
    cols.appendChild(steps);
    cols.appendChild(side);
    body.insertBefore(cols, body.firstChild);
    const says = c.querySelector(':scope > .cs-offrow .cs-stext');
    if (says && !says.querySelector('.cs-shint')) says.appendChild(el('div', 'cs-shint', 'On'));   // the switch's state (HN: what turning it off does is said when he turns it off)
    return c;
  }

  function drawShare(host) {
    const s = C.session;
    useRoom((s && s.pid) || currentPid(), true);
    if (shareStep === 'main') showCode();                        // the code is on screen, so it stays live
    if (shareStep !== 'code') startHostRelay();
    let c;
    if (host) {
      /* queue 945: into the Friends block. The code's half hour starts when the block lets go of it (mountHost/friendsClosed). */
      c = mountHost(host);
      if (shareStep === 'main') fhostShowedCode = true;
    } else {
      /* no anchor: the person+ this card used to hang from went with #1243 G9 */
      c = openCard('collab-share', { label: 'Share this project live', anchor: null });
      /* S8 review: "stops working 30 minutes after you close this" — so the half hour starts at the close, not at
         the last redraw (a panel left open 25 minutes used to leave the code 5). */
      if (shareStep === 'main') c._onclose = function () { touchCode(); };
    }
    const head = el('div', 'cs-head');
    const drill = shareStep === 'settings' || shareStep === 'versions';
    if (drill) {
      /* S7: the drill-in's own header — a back arrow and where you are, in place of the project title. */
      const bk = el('div', 'cs-backrow');
      const back = btn('cs-backbtn', '\u2039', function () { shareStep = shareStep === 'versions' ? 'settings' : 'main'; redrawShare(); });
      back.setAttribute('aria-label', 'Back');
      bk.appendChild(back);
      bk.appendChild(el('h2', 'fm-ask-title', shareStep === 'versions' ? 'Earlier versions' : 'Sharing settings'));
      head.appendChild(bk);
      if (host && shareStep === 'settings') { head.classList.add('cs-head-q'); head.appendChild(helpButton(host)); }   // #1255: what each switch does is behind it, in lesson 17
    } else {
      head.appendChild(el('h2', 'fm-ask-title', 'Share “' + projectName() + '” live'));
      head.appendChild(el('div', 'cs-state cs-said', stateLine(s)));
      if (keepNote && shareStep === 'main') head.appendChild(el('div', 'cs-keepnote', 'Keep FreeMotion open while you share'));   // #1255: once, on the opening sharing starts in (never .cs-note: that is the one-shot line)
      if (host && shareStep === 'main') { head.classList.add('cs-head-q'); head.appendChild(helpButton(host)); }   // #1243 ST8
    }
    /* Rendered once and consumed: it says what happened to the code that is no longer on screen. */
    drawNote(head);
    c.appendChild(head);

    const body = el('div', 'cs-body');
    c.appendChild(body);

    /* 📐 THE DRILL-IN, PICKED FROM THREE DRAWN OPTIONS (rule 16 / #545 — all three rendered at 380 and
       1280 and kept). "One page" put the whole code exchange under the people list and "Code first" put
       it above; both were rejected for the same measured reason. The code is 165 characters — six
       wrapped lines at 380px, five at 1280 — so wherever it sits at rest it is the biggest thing in the
       card, and on a phone it pushed "who is here" off the screen. It is also the one part of this
       panel he will use ONCE per person and then never look at again, whereas the people list is what
       he opens the panel to see. So the resting view is lean (§19.1's own word), and the exchange is a
       step you go into and come back from. */
    if (shareStep === 'code') drawCodeStep(body);
    else if (shareStep === 'settings') drawSettingsStep(body);
    else if (shareStep === 'versions') drawVersionsStep(body);
    else {
      body.appendChild(memberRows(s));
      /* S6 (§19.1 "General access"): the link, the QR and the 9-character code, then who gets asked. The
         connection-code exchange stays — it is the way in that needs no relay at all — but as the second
         choice rather than the only one.
         #967 batch 2 (J1-6): THE JOB COMES FIRST — the invite straight under the people; Comments moved below it all. */
      const relayOn = !C.signal.codesOnly();
      body.appendChild(inviteBlock());
      /* (#1255, 24 Nov: §22's "Keep FreeMotion open — it pauses when your screen locks." stood here on every opening; #967 J1-13 had
         moved it here from a toast that rose over the short code. It is said once now, in the head: keepNote.) */
      if (relayOn) body.appendChild(askRow());
      /* S7 (§19.1 "They join as [Editor ▾]"): Docs puts the role a link grants right beside the link. */
      body.appendChild(joinAsRow());
      /* #967 B4 (J5-3): THE TWO CODES HAVE TWO NOUNS. The 9-character one is the "short code"; this ~250-character FM1 block is
         the "swap code" — his pick A, because it says what you do with it — and neither is ever a bare "code". */
      const addBtn = btn('cs-add', relayOn ? 'Link not working? Swap codes instead' : 'Swap codes with someone', function () { shareStep = 'code'; redrawShare(); });
      /* (#1255, 24 Nov: a line stood under this door, "You copy a swap code to them, they copy one back"; the step it opens says so in
         its own two labels, and lesson 17 says it.) */
      body.appendChild(addBtn);
      paintRelayDoors(body);                     // J5-8: with the relays unreachable the code swap is the lit one
      /* S7 (§17.1 entry points): the comments, one tap from the people — the same row the guest panel has. Below the
         invite since #967 batch 2 (J1-6): he opens this panel to get somebody in. */
      if (C.comments && C.comments.installed && C.comments.installed()) body.appendChild(commentsRow());
      /* (#1255 (24 Nov, his words on this card: "as clean and simple as possible, with no explanations at all… a question mark that takes you to the tutorial page that explains it all there"): §14.9's privacy sentence and its "What gets sent? ›" stood here. They are at the foot of the "?" page, one tap
         from this card's head (drawFriendsHelp), in Settings, and beside the switch when Work with friends is off.) */
    }
    /* #967 batch 2: the switch that stays — on the Share panel and the gear's Sharing settings alike. Not in the code step,
       whose one lit button ("They match") has to keep the room above the pinned foot (967 2). */
    if (shareStep !== 'code') c.appendChild(offRow(host));

    /* 📐 S7: THE FOOT IS [⚙] [Stop sharing] [Done], and "Comments" is a row in the body. §19.1 lists four
       things for the foot — ⚙ · "Comments (3)" · [Stop sharing] · [Done] — and at 380 px they do not fit:
       the card's content box is 332 px, "Stop sharing" needs ~115 of it and "Comments (3)" ~120, and the
       drawn option with all four cut Stop sharing in half. Stop sharing is the one that must never be two
       taps away, so it keeps its place and the comments go where the people are. */
    const foot = el('div', 'cs-foot');
    if (shareStep !== 'code') {
      const gear = btn('cs-gear' + (drill ? ' on' : ''), '', function () { shareStep = drill ? 'main' : 'settings'; redrawShare(); });
      gear.appendChild(gearSvg());
      gear.setAttribute('aria-label', drill ? 'Back to sharing' : 'Sharing settings');
      gear.setAttribute('aria-pressed', drill ? 'true' : 'false');
      foot.appendChild(gear);
    }
    foot.appendChild(btn('cs-stop', 'Stop sharing', function () {
      FM.ask(stopAsk()).then(function (yes) {
        if (!yes) return;
        stopSharingNow(currentPid());
        /* queue 945: in the Friends block the block stays, and says it is not shared any more (with Start sharing). */
        if (host) { if (fhost === host && host.isConnected) U.renderFriends(host); }
        else closeCard();
        if (FM.toast) FM.toast('Sharing stopped', 2200);
      });
    }));
    /* #967: while the five letters are being checked, "They match" is the ONE blue button — Done sat blue right under it
       on a phone (measured at 390×844: [They match, Done], the foot starting at the check's bottom edge), and Done is the
       natural "I've checked" word, which turned the friend away. It stays a way out, just not the one lit up. */
    /* (#1243 ST9 asks for this Done to go AND for one Done for the whole cog. The cog's one Done is not built yet, so the block keeps
       its own until it is.) */
    foot.appendChild(btn('cs-done' + (sasPending ? '' : ' accent'), 'Done', function () { if (host) closeAny(); else closeCard(); }));
    c.appendChild(foot);
    return c;
  }

  /* ═══ STOP SHARING — one ask, one stop, from the panel AND from Home (#967) ═══════════════════════════════════
   * His words: "you can never turn it off on any project ever". A project he had shared once kept its room when he
   * opened another one, and the only Stop was inside that project — which re-armed it the moment it opened. Home's ⋯
   * now offers Stop sharing on a project that is live or holds a kept room, with the same question, and it drops the
   * record without arming anything. */
  function stopAsk() {
    /* #967 B4 (J5-10b): the link is what he handed out. B4/B5 review: …but with Swap codes only on there IS no link or short
       code (the panel above says so), and what stops is a swap code he sent — which the link form left out as well. */
    return { title: 'Stop sharing?', danger: true, ok: 'Stop sharing',
      message: C.signal.codesOnly() ? 'Everyone keeps their own copy. Any swap code you sent stops working.'
        : 'Everyone keeps their own copy. Your link, short code and any swap code you sent stop working.' };
  }
  function stopSharingNow(pid, o) {
    if (!pid) return false;
    const s = C.session;
    const live = !!(s && s.isOwner && (s.pid || currentPid()) === pid);
    if (live) {
      /* §12.1 "ending": a final save point, BEFORE the room goes — the last picture of the project as the
         people in it left it. Not awaited: IndexedDB takes its own time and the stop must not wait on it.
         #967 B3: not for a project being DELETED — its save points go with it, and one landing after the delete
         would be kept for a project that no longer exists. */
      /* bughunt7 #5 (N2): …BUT AN APP UPDATE WAITING ON THE SESSION WAITS FOR IT. C.end detaches, and C.detach runs a
         deferred reload in the same task, before the save point's IndexedDB write (a read, a read, then the put) could
         commit, so every Stop sharing while an update waited lost the "last picture" §24 promises. The stop still does not
         wait: the reload is held (C.end's holdReload) and run once the save point has settled, either way. */
      const saved = (o && o.deleting) ? null : checkpoint(pid, 'stop');
      if (saved) {
        C.end({ holdReload: true });
        const runUpdate = function () { C.runPendingReload(); };
        saved.then(runUpdate, runUpdate);
      } else C.end();
    }
    /* …and the code he read out a minute ago really does stop working — the offer belongs to the live session (or to
       none), never to a different project that is live right now.
       #921 clause 19: …and a code made for THIS project goes too, wherever he is. It waits through a switch with its paused
       room (U.onDetach), so Stop sharing on A's Home card while B was live left it held: back on A, the new room handed out
       the code he had just been told stops working. */
    if (live || !s || (offerLink && offerLink._pid === pid)) dropOffer();
    dropRoom(pid);
    if (hostRoomPid === pid) { hostRoom = null; hostRoomPid = null; }
    U.syncBanner();
    return true;
  }
  /* #967 B3: DELETE ON A SHARED CARD ENDS IT FOR EVERYONE, AND SAYS WHO THAT IS. The people in the live session on this
     project (the Delete question names them), and the stop Delete makes before the project goes — `ended`, which is what it
     is for them, never the `paused` the switch to another project would have said. */
  function nameOfMid(s, mid) {
    const m = s && s.host && s.host.members ? s.host.members[mid] : null;
    const pz = presenceOf(mid);
    return cleanName((pz && pz.name) || (m && m.name)) || 'Someone';
  }
  U.peopleIn = function (pid) {
    const s = C.session;
    if (!pid || !s || !s.isOwner || !C.active || s.pid !== pid) return [];
    return (s.peerIds ? s.peerIds() : []).map(function (mid) { return nameOfMid(s, mid); });
  };
  U.endForDelete = function (pid) { return U.isSharing(pid) ? stopSharingNow(pid, { deleting: true }) : false; };
  /* Is this project shared from this device — live now, or holding a kept room that would come back when opened? */
  U.isSharing = function (pid) {
    const s = C.session;
    return !!pid && U.labsOn() && ((!!s && s.isOwner && C.active && s.pid === pid) || hasRoom(pid));
  };
  /* #967 review: STOP SHARING FROM HOME, WHILE ANOTHER TAB IS THE ONE SHARING IT. isSharing() is true for any project with
     a kept room, and this tab's stop only ends THIS tab's session — so it said "Sharing stopped" and dropped the record
     while the other tab's session went on running on the relays, and that tab wrote the record straight back at its
     next save (the card flipping back to Stop sharing). The tab holding the project's host lock is the one sharing it;
     from anywhere else he is told where to stop it, and nothing is dropped. Asked before the question and again after
     it — he can take a while to answer. */
  function sharedElsewhere(pid) {
    const s = C.session;
    if (s && s.isOwner && C.active && s.pid === pid) return Promise.resolve(false);   // this tab is the one sharing it
    if (locks[hostLock(pid)]) return Promise.resolve(false);
    const L = navigator.locks;
    if (!L || typeof L.query !== 'function') return Promise.resolve(false);
    /* #967 B3: a lock THIS tab has just let go of (the switch that paused it, then straight back — the “Carry on sharing?”
       question) is released asynchronously, and a query before that has gone through finds it held — by this tab. */
    return (releasing[hostLock(pid)] || Promise.resolve()).then(function () { return L.query(); }).then(function (q) {
      return ((q && q.held) || []).some(function (h) { return h && h.name === hostLock(pid); });
    }, function () { return false; });
  }
  function toldElsewhere() {
    FM.ask({ title: OTHER_TAB, single: true, ok: 'OK', message: 'This project is being shared from another FreeMotion tab or window. Stop it there.' });
    return false;
  }
  U.stopSharing = function (pid) {
    if (!U.isSharing(pid)) return Promise.resolve(false);
    return sharedElsewhere(pid).then(function (away) {
      if (away) return toldElsewhere();
      return FM.ask(stopAsk()).then(function (yes) {
        if (!yes || !U.isSharing(pid)) return false;
        return sharedElsewhere(pid).then(function (away2) {
          if (away2) return toldElsewhere();
          stopSharingNow(pid);
          if (fhostLive()) U.renderFriends(fhost);
          if (FM.toast) FM.toast('Sharing stopped', 2200);
          return true;
        });
      });
    });
  };

  function gearSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('class', 'cs-gearico'); svg.setAttribute('aria-hidden', 'true');
    const c1 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c1.setAttribute('cx', '12'); c1.setAttribute('cy', '12'); c1.setAttribute('r', '3');
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p1.setAttribute('d', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z');
    svg.appendChild(c1); svg.appendChild(p1);
    return svg;
  }

  /* "New people join as [Editor ▾]" — the role the link and the short code grant (§19.1). A member he has
     already let in keeps the role he gave them; this is only where a stranger starts. */
  function joinAsRow(o) {
    /* queue 945: `pending` — the Friends block before anything is shared. There is no room to write the choice to, and
       making one would re-arm the project by itself at its next open (resumeOpen: "a record means he never stopped"),
       so the choice is held here and applied by Start sharing. */
    const pending = !!(o && o.pending);
    const row = el('div', 'cs-row cs-joinrow');
    row.appendChild(el('div', 'cs-rowlabel', 'New people join as'));
    const cur = pending ? (pendingLinkRole || 'editor') : ((hostRoom && hostRoom.settings && hostRoom.settings.linkRole) || 'editor');
    const b = btn('cs-role cs-joinas', labelFor(cur) + ' \u25be', function (e) {
      const r = b.getBoundingClientRect();
      FM.contextMenu.show(r.left, r.bottom + 4, ROLES.map(function (p) {
        return { label: roleItem(p) + (p[0] === cur ? '  \u2713' : ''), action: function () {
          if (pending) { pendingLinkRole = p[0]; redrawShare(); return; }
          if (!hostRoom) return;
          hostRoom.settings.linkRole = p[0];
          saveRoom(hostRoomPid || currentPid(), hostRoom);
          pushSettings();
          redrawShare();
        } };
      }), { from: r, opener: b });   // #1255 D1
      e.stopPropagation();
    });
    roleChev(b);
    b.setAttribute('aria-label', 'New people join as ' + labelFor(cur));
    row.appendChild(b);
    /* #1090 (hunt HIGH, decided 20 Oct from #987, his words: “there should be a colour indicator based on who left the
       note”): the Notes pad and its reminders travel to everyone in the session, Viewers included, because notes are
       what the people in a shared edit leave each other. Nothing said so; it is said where a newcomer’s role is picked. */
    row.appendChild(el('div', 'cs-rowhint', 'Viewers see your notes and reminders too'));   // #1090's warning, kept on the card on purpose (#1255); no dashes, his rule for app text
    return row;
  }

  /* ═══ S7 · THE COLLABORATION SETTINGS MENU (§19.1 "Settings drill-in") ═════════════════════════════
   * His words: "it might need its own settings menu for when you do have it enabled … take inspiration
   * from what Google Docs has". One place for all of it, grouped the way Docs groups its sharing settings:
   * who you are, what the people in it may do, what THIS device shows, how it connects, and the save
   * points. Stop sharing stays in the foot, where it is from every view.
   * 📐 DRAWN THREE WAYS FIRST (rule 16 / #545), all rendered in the real app at 380 and 1280:
   *   A · a drill-in behind ⚙ in the Share card's foot (BUILT) — the resting view stays "who is here and
   *       how do I invite someone", which is what he opens the panel for, and the settings are one tap away;
   *   B · tabs across the top [People | Invite | Settings] — the invite and the people could no longer be
   *       seen together, and a third of his taps became tab switches;
   *   C · one long page — at 380 px the settings began two and a half screens down, under the invite.
   * §19.1 wanted this too, as the "⚙ (settings drill-in using the sb-panel-in family)". */
  function switchRow(label, hint, on, flip) {
    const row = el('div', 'cs-srow');
    const t = el('div', 'cs-stext');
    t.appendChild(el('div', 'cs-slabel', label));
    if (hint) t.appendChild(el('div', 'cs-shint', hint));
    row.appendChild(t);
    const sw = el('button', 'set-switch cs-switch' + (on ? ' on' : ''));
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    sw.setAttribute('aria-label', label);
    sw.appendChild(el('span', 'set-knob'));
    sw.addEventListener('click', function () { flip(!on); });
    row.appendChild(sw);
    return row;
  }
  function sgroup(title) {
    const g = el('div', 'cs-sgroup');
    if (title) g.appendChild(el('div', 'cs-sgtitle', title));
    return g;
  }
  function drawSettingsStep(body) {
    const st = hostRoom.settings;
    /* You */
    const you = sgroup('You');
    const me = U.getProfile() || { name: 'You', color: PALETTE[0] };
    const yr = el('div', 'cs-srow');
    const dot = el('span', 'cs-dot'); dot.style.background = cleanColor(me.color) || PALETTE[0];
    yr.appendChild(dot);
    const yt = el('div', 'cs-stext');
    yt.appendChild(el('div', 'cs-slabel', cleanName(me.name) || 'You'));
    yr.appendChild(yt);
    yr.appendChild(btn('cs-role cs-profile', 'Change…', function () {
      U.profile({ force: true }).then(function (p) {
        /* The owner is never in the member table, so the roster reads his name from the host itself —
           which is what makes a change here reach every screen at the next roster, not the next session. */
        const ss = C.session;
        if (p && ss && ss.isOwner && ss.host && ss.host.ownerSelf) { ss.host.ownerSelf.name = p.name; ss.host.ownerSelf.color = p.color; pushSettings(); }
        if (C.session && C.session.isOwner) { shareStep = 'settings'; if (fhostLive()) U.renderFriends(fhost, { keepStep: true }); else U.share({ keepStep: true }); }
      });
    }));
    you.appendChild(yr);
    body.appendChild(you);

    /* People */
    const ppl = sgroup('People in this project');
    /* What this switch means with "Ask me first" and with "Let them in" is in lesson 17, behind this step's "?", and the Editor is still told on his own panel. With Swap codes only on there is no link to
       hand to anyone: the row is dim and holds still, and says nothing (Ezra, 23 Dec, on every line that says a control does nothing: "get rid of it"). */
    const inv = switchRow('Editors can invite others', '',
      !!st.editorsInvite, function (v) { st.editorsInvite = v; saveRoom(hostRoomPid || currentPid(), hostRoom); pushSettings(); redrawShare(); });
    if (C.signal.codesOnly()) { inv.classList.add('cs-srow-off'); const sw = inv.querySelector('.cs-switch'); sw.disabled = true; sw.title = 'Swap codes only is on'; }
    ppl.appendChild(inv);
    /* D11: said honestly. The video is made on THEIR device, from a copy of the project that has to be on
       their device for the session to work at all, so this can only ask their FreeMotion to hold back. */
    /* #1091: off now also means they keep nothing — Leave deletes their copy and its clips — so "their copy is on their
       device either way" stopped being true. What it still cannot stop is said. */
    ppl.appendChild(switchRow('Viewers and commenters can export',
      '',   // #1255: what off does, and that it cannot stop a screen recording, is said in lesson 17
      st.roExport !== false, function (v) { st.roExport = v; saveRoom(hostRoomPid || currentPid(), hostRoom); pushSettings(); redrawShare(); }));
    const cap = isPhoneNow() ? ((C.LIMITS && C.LIMITS.PEOPLE_MAX_PHONE) || 6) : ((C.LIMITS && C.LIMITS.PEOPLE_MAX_PC) || 12);
    const mr = el('div', 'cs-srow');
    const mt = el('div', 'cs-stext');
    mt.appendChild(el('div', 'cs-slabel', 'Most people at once'));
    /* (#1255 (24 Nov, his words on this card: "as clean and simple as possible, with no explanations at all… a question mark that takes you to the tutorial page that explains it all there"): the line "Counting you. Up to 12 from a computer, 6 from a phone." stood here; lesson 17 says it, behind the card's "?") */
    mr.appendChild(mt);
    const mb = btn('cs-role cs-max', String(maxPeople()) + ' \u25be', function (e) {
      const r = mb.getBoundingClientRect();
      const items = [];
      for (let n = 2; n <= cap; n++) {
        (function (n) {
          items.push({ label: String(n) + (n === maxPeople() ? '  \u2713' : ''), action: function () { st.max = n; saveRoom(hostRoomPid || currentPid(), hostRoom); pushSettings(); redrawShare(); } });
        })(n);
      }
      FM.contextMenu.show(r.left, r.bottom + 4, items, { from: r, opener: mb });   // #1255 D1
      e.stopPropagation();
    });
    roleChev(mb);
    mb.setAttribute('aria-label', 'Most people at once: ' + maxPeople());
    mr.appendChild(mb);
    ppl.appendChild(mr);
    body.appendChild(ppl);

    /* On this device — the same three switches Settings → Labs has (§19.8), read and written through the
       one settings store, so the two places can never disagree. */
    const dev = sgroup('On this device');
    const flipSetting = function (k) { return function (v) { FM.settings.set(k, v); redrawShare(); }; };
    dev.appendChild(switchRow('Show others’ pointers', '', FM.settings.get('collabCursors') !== false, flipSetting('collabCursors')));   // #1255: the descriptions of these three are in lesson 17
    dev.appendChild(switchRow('Show others’ selections', '', FM.settings.get('collabSelections') !== false, flipSetting('collabSelections')));
    dev.appendChild(switchRow('Swap codes only', '', !!FM.settings.get('collabCodesOnly'), function (v) {
      FM.settings.set('collabCodesOnly', v);
      pushSettings();
      shareStep = 'settings';
      redrawShare();
    }));
    body.appendChild(dev);

    /* Connection */
    const con = sgroup('Connection');
    const line = el('div', 'cs-relay cs-sstatus', C.signal.codesOnly() ? 'Swap codes only' : relayLine());
    if (!C.signal.codesOnly()) { line.id = 'collab-relay-status'; if (relayWarn()) line.classList.add('warn'); }
    con.appendChild(line);
    /* B4/B5 review: under Swap codes only there is no link to be "not working" — the main view's door says so already. */
    con.appendChild(btn('cs-slink', C.signal.codesOnly() ? 'Swap codes with someone' : 'Link not working? Swap codes instead', function () { shareStep = 'code'; redrawShare(); }));
    body.appendChild(con);

    const ev = btn('cs-navrow cs-versions-nav', 'Earlier versions…', function () { shareStep = 'versions'; redrawShare(); });
    body.appendChild(ev);

    /* (#1255 (24 Nov, his words on this card: "as clean and simple as possible, with no explanations at all… a question mark that takes you to the tutorial page that explains it all there"): the privacy sentence stood here too; it is behind the card's "?") */
    const ver = document.querySelector('.ver');
    body.appendChild(el('div', 'cs-ver', 'FreeMotion ' + (ver ? ver.textContent.trim() : '')));
  }

  /* ═══ S7 · "EARLIER VERSIONS…" (§12.1, §24) ═══════════════════════════════════════════════════════ */
  function drawVersionsStep(body, forPid, forName) {
    const pid = forPid || currentPid();
    const pname = forName || projectName();
    const ul = el('ul', 'cs-versions');
    ul.appendChild(el('li', 'cs-vempty', 'Looking…'));
    body.appendChild(ul);
    listCheckpoints(pid).then(function (rows) {
      if (!ul.isConnected) return;
      ul.textContent = '';
      if (!rows.length) { ul.appendChild(el('li', 'cs-vempty', 'No save points yet')); return; }
      rows.forEach(function (r) {
        const li = el('li', 'cs-version');
        li.setAttribute('data-key', r.key);
        const t = el('div', 'cs-stext');
        t.appendChild(el('div', 'cs-slabel', whenLabel(r.ts)));
        t.appendChild(el('div', 'cs-shint', (r.arm ? 'When sharing started · ' : '') + r.layers + (r.layers === 1 ? ' layer' : ' layers') + (r.w && r.h ? ' · ' + r.w + '×' + r.h : '')));
        /* ⚠️ THE RESULT IS SAID IN THE ROW (S7 review). It was a toast, and the toast (z 60) is painted under
           this card's own scrim (222) — "Saved as …" and "the device may be full" were both invisible, and
           with no sign of anything happening the natural thing was to tap Restore again. */
        const said = el('div', 'cs-shint cs-vstatus hidden');
        said.setAttribute('role', 'status');
        t.appendChild(said);
        li.appendChild(t);
        const rb = btn('cs-role cs-restore', 'Restore', function () {
          const nm = pname + ', ' + absLabel(r.ts);
          FM.ask({ title: 'Bring this version back?', ok: 'Make a copy',
            message: 'It becomes a new project on Home called “' + nm + '”, with its clips. “' + pname + '” stays exactly as it is, for you and for everyone in it.' })
            .then(function (yes) {
              if (!yes) return;
              rb.disabled = true; rb.textContent = 'Restoring…';
              said.classList.add('hidden');
              restoreCheckpoint(r.key, nm).then(function (nid) { return nid; }, function () { return null; }).then(function (nid) {
                rb.disabled = false; rb.textContent = 'Restore';
                said.textContent = nid ? 'Saved as “' + nm + '” on Home' : 'Could not bring that version back. The device may be full';
                said.classList.remove('hidden');
                said.classList.toggle('warn', !nid);
                if (nid && FM.home && FM.home.refresh) { try { FM.home.refresh(); } catch (e) {} }
              });
            });
        });
        li.appendChild(rb);
        ul.appendChild(li);
      });
    });
  }

  /* ⚠️ "EARLIER VERSIONS…" WITHOUT SHARING (S7 review). Its only door was Share → ⚙, and Share on a project
     with no session ARMS one — a new room, a new link and code, the public relays, and a fresh save point
     that pushed the oldest one out — all to read a list that is on this device. After Stop sharing, which is
     exactly when a wrecked session is looked back on, that was the only way in. This is the list on its own
     card, for any project, reached from the project's ⋯ on Home; nothing is armed and nothing is written. */
  U.versions = function (pid, name) {
    if (!pid) return null;
    const c = openCard('collab-versions', { label: 'Earlier versions' });
    const head = el('div', 'cs-head');
    head.appendChild(el('h2', 'fm-ask-title', 'Earlier versions of “' + (name || 'this project') + '”'));
    c.appendChild(head);
    const body = el('div', 'cs-body');
    c.appendChild(body);
    drawVersionsStep(body, pid, name || 'this project');
    const foot = el('div', 'cs-foot');
    foot.appendChild(btn('cs-done accent', 'Done', function () { closeCard(); }));
    c.appendChild(foot);
    return c;
  };

  /* 📐 "THE LINK", NOT "THE LINK OR CODE". §19.1 labels this row "When someone uses the link or code",
     and §14.1 says in the same spec that "code joins ALWAYS knock". Both cannot be true of one switch; the
     safer reading keeps the knock on the code (45 bits a person can read out loud is far easier to hand
     on, or overhear, than a 44-character link) and makes the label say only what the switch controls. */
  function askRow() {
    const row = el('div', 'cs-row');
    row.appendChild(el('div', 'cs-rowlabel', 'When someone uses the link'));
    const seg = el('div', 'cs-seg');
    [['ask', 'Ask me first'], ['in', 'Let them in']].forEach(function (p) {
      const on = (p[0] === 'ask') === !!(hostRoom && hostRoom.settings.ask);
      const b = btn('cs-segbtn' + (on ? ' on' : ''), p[1], function () {
        if (!hostRoom) return;
        hostRoom.settings.ask = p[0] === 'ask';
        saveRoom(currentPid(), hostRoom);
        pushSettings();                      // an Editor who may invite is told what the link now does (S7 review)
        redrawShare();
      });
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      seg.appendChild(b);
    });
    row.appendChild(seg);
    /* (#1255 (24 Nov, his words on this card: "as clean and simple as possible, with no explanations at all… a question mark that takes you to the tutorial page that explains it all there"): "The short code always asks you first." stood here; lesson 17 says it) */
    return row;
  }

  /* ═══ S6 · THE INVITE (§19.1 "General access") ═══════════════════════════════════════════════════
   * The link, a QR of it, and the 9-character code, with Copy beside each. Copy and Share run INSIDE the
   * tap (§19.1, J2 #3): iOS refuses a clipboard write or a share sheet that comes after an await, which
   * is why the room — and so the link — exists before this is drawn. */
  /* ⚠️ EVERY THIRD PARTY, BY NAME (S6 review). It said "the free relay", singular, and "address and
     timing" — while there are three relays, two address servers (STUN) that learn his address on every
     connection, public brokers ANYBODY can listen on, and every holder of the link or code can open the
     envelopes that carry a joining device's address. The line is longer; the promise it makes is true.
     📐 #967 B4 (J1-4, J5-5 — his pick A): …AND IT IS BEHIND A TAP NOW, NEVER SHORTENED. The 68-word paragraph led the first
     card a first-timer met and repeated on four screens. What shows is one plain sentence; "What gets sent? ›" opens the
     WHOLE list below, and that list keeps every service by name and every fact the S6 review made true — the rule this
     comment exists for still holds, one tap down. No "relay" in it: they are named for what they do. Once per screen. */
  const PRIVACY_PLAIN = 'Your project goes straight from phone to phone, encrypted. A few free online helpers let the phones find each other. They see your internet address, never your project.';
  const PRIVACY_FULL = [
    'Your project, every edit and every clip, goes straight between the devices, encrypted. The helpers below never see your project.',
    'To find each other, the devices use free public services: PeerJS, EMQX and HiveMQ pass the first hello between them, and Google and Cloudflare tell each device its internet address.',
    'Those services see your internet address and when a project is being shared, and so can anyone watching those services.',
    /* #1092 (hunt HIGH, decided: correct the words, keep one-tap links): the phones connect BEFORE the knock card, so
       whoever holds the link or code learns HIS address by trying, refused or not — it said "each device that joins". */
    'Anyone with your link or short code can see your internet address just by trying to join, even if you don’t let them in, the way a direct call shows each phone the other’s address.',
    'Swap codes only skips them all: links and short codes stop working, and you swap codes with each person instead.'
  ];
  const CODES_ONLY_HINT = 'No online helpers: links and short codes stop working, and you swap codes with each person instead.';
  U.CODES_ONLY_HINT = CODES_ONLY_HINT;
  /* The block: the sentence, and the tap that unfolds the list in place. The list is in the page from the start, `hidden`, so
     it is one element whatever state it is in — and a screen reader hears it only once it is opened (aria-expanded). */
  let privSeq = 0;
  function privacyBlock(extraCls) {
    const box = el('div', 'cs-privacy' + (extraCls ? ' ' + extraCls : ''));
    box.appendChild(el('div', 'cs-privplain', PRIVACY_PLAIN));
    const more = btn('cs-privmore', 'What gets sent? ›');
    const list = el('ul', 'cs-privfull');
    list.id = 'cs-privfull-' + (++privSeq);
    list.hidden = true;
    PRIVACY_FULL.forEach(function (t) { list.appendChild(el('li', null, t)); });
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', list.id);
    more.addEventListener('click', function (e) {
      e.stopPropagation();
      const open = list.hidden;
      list.hidden = !open;
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      more.classList.toggle('open', open);
    });
    box.appendChild(more);
    box.appendChild(list);
    return box;
  }
  U.privacyBlock = privacyBlock;      // Settings' Work with friends group shows the same block (settings.js)

  function isPhoneNow() { return !!(FM.mobile && FM.mobile.isPhone && FM.mobile.isPhone()); }

  function copyPlain(text, said, near, ms) {
    const t = String(text || '');
    if (!t) return;
    /* S8 review: "select it and copy it yourself" — and there was nothing to select: the invite block shows
       the link as buttons only. On a refusal the text is put in a read-only field beside the button that
       asked, already selected, so the sentence is true. */
    function fallback() {
      /* #972 review: beside a FROSTED invite this field printed the whole short code (or most of the link) in plain text —
         the one thing the frost is for. So it is frosted with the invite (paintVeil): the text is in it, selected, and
         nothing of it is painted until one tap on it shows the invite. */
      const box = near && near.closest ? near.closest('.cs-invite') : null;
      if (FM.toast) FM.toast(veiled(box) ? 'Could not copy. Tap the box below to show it, then copy it yourself' : 'Could not copy. It is selected below, copy it yourself', 2800);
      const at = near && near.parentNode;
      if (!at) return;
      let f = at.parentNode ? at.parentNode.querySelector('.cs-copyfield') : null;
      if (!f) {
        f = el('input', 'fm-ask-input cs-copyfield');
        f.type = 'text'; f.readOnly = true;
        f.setAttribute('aria-label', 'Copy this yourself');
        const wrap = el('div', 'cs-copywrap');      // holds the "Tap to show" pill — an input draws no ::after of its own
        wrap.appendChild(f);
        at.parentNode.insertBefore(wrap, at.nextSibling);
        if (box) onVeilTap(box, f);
      }
      f.value = t;
      paintVeil(box);
      try { f.focus(); f.select(); } catch (e) {}
    }
    try {
      navigator.clipboard.writeText(t).then(function () { if (FM.toast) FM.toast(said || 'Copied', ms || 1800); }, fallback);
    } catch (e) { fallback(); }
  }

  function relayLine() {
    if (C.signal.codesOnly()) return '';
    const r = relay;
    if (!r || !r.rv) return 'Getting your link ready…';
    if (r.status === 'unreachable') return 'Your link can’t get through on this network. Swap codes instead, below.';
    /* S6 review: it only ever went UP. Every relay dropping — Wi-Fi to cellular, a broker hanging up —
       left "the link and the code are live" on screen while no offer could reach him. */
    if (r.status === 'reconnecting') return 'Reconnecting… your link and short code work again once it’s back.';
    if (r.status === 'up') {
      const n = C.session && C.session.peerIds ? C.session.peerIds().length : 0;
      return n ? 'Connected · your link and short code are live' : 'Waiting for people · your link and short code are live';
    }
    return 'Getting your link ready…';
  }
  function relayWarn() { return !!relay && (relay.status === 'unreachable' || relay.status === 'reconnecting'); }
  function paintRelayLine() {
    const n = document.getElementById('collab-relay-status');
    if (n) { const t = relayLine(); if (n.textContent !== t) n.textContent = t; n.classList.toggle('warn', relayWarn()); paintRelayDoors(n.closest('.cs-body')); }
  }
  /* #967 batch 2 (J5-8): WITH EVERY RELAY UNREACHABLE THE LINK AND THE SHORT CODE CANNOT REACH HIM — measured, Copy link was
     still the one lit button and said "Link copied", and the line under the short code sent the friend to type a code that
     could not work. So the lit button becomes the code swap (it needs no relay), Copy link goes quiet, and that line goes.
     Repainted with the relay line, because the relay's answer arrives after the panel is drawn. Reconnecting is not down:
     the link works again the moment it is back. */
  function relayDown() { return !!relay && relay.status === 'unreachable'; }
  function paintRelayDoors(root) {
    if (!root) return;
    const down = relayDown();
    const cl = root.querySelector('.cs-invite .cs-copylink');
    if (cl) cl.classList.toggle('accent', !down);
    const add = root.querySelector(':scope > .cs-add, :scope > .shr-cols .shr-c > .cs-add');   // the main view's Connect with a code (in step 2 of Share live's sheet), never a row's sub-line
    if (add) add.classList.toggle('accent', down);
  }

  function inviteBlock() {
    const box = el('div', 'cs-invite');
    if (C.signal.codesOnly()) {
      box.classList.add('cs-invite-off');
      box.appendChild(el('div', 'cs-rowlabel', 'Swap codes only is on'));
      /* (#1255, 24 Nov: "Links and short codes need the online helpers, which this device is set not to use. People join by swapping
         codes with you instead." stood under it on every opening; lesson 17, behind the card's ?, says it.) */
      return box;
    }
    const link = hostRoom ? C.signal.inviteLink(hostRoom) : null;
    const code = hostRoom ? C.signal.fmtRoomCode(hostRoom.code) : '';
    box.appendChild(el('div', 'cs-rowlabel', 'Send your friend the link'));   // #967 B4 (J5-3): "a link or a code" was the short code here and the swap code six rows down
    const row = el('div', 'cs-linkrow');
    const cl = btn('cs-copylink accent', 'Copy link', function () {
      if (relayDown()) copyPlain(link, 'Copied, but the link won’t work on this network right now. Swap codes instead, below.', cl, 4200);
      else copyPlain(link, 'Link copied', cl);
    });
    row.appendChild(cl);
    if (navigator.share) {
      row.appendChild(btn('cs-sharelink', 'Share…', function () {
        try { navigator.share({ title: 'Join “' + projectName() + '” in FreeMotion', url: link }).catch(function () {}); } catch (e) {}
      }));
    }
    const qrBtn = btn('cs-qrbtn', 'QR', function () { toggleQr(box, link, qrBtn); });
    qrBtn.setAttribute('aria-pressed', 'false');
    qrBtn.setAttribute('aria-label', 'Show a QR code of the link');
    row.appendChild(qrBtn);
    box.appendChild(row);
    const codeRow = el('div', 'cs-roomrow');
    const cv = el('div', 'cs-roomcode', code);
    cv.id = 'collab-room-code';
    cv.setAttribute('aria-label', 'Short code ' + code.split('').join(' '));
    codeRow.appendChild(cv);
    box._veilKey = veilKeyOf(link, code);   // #972: frosted until he taps it, each time sharing is opened
    onVeilTap(box, cv);
    const cc = btn('cs-copycode', 'Copy', function () { copyPlain(code, 'Short code copied', cc); });
    codeRow.appendChild(cc);
    box.appendChild(codeRow);
    /* (#1255 (24 Nov, his words on this card: "as clean and simple as possible, with no explanations at all… a question mark that takes you to the tutorial page that explains it all there"): two lines stood under the short code, what a friend does with it (#967 J5-4) and that it stops working some
       minutes after this closes. Both are in lesson 17, behind the card's "?".) */
    const st = el('div', 'cs-relay', relayLine());
    st.id = 'collab-relay-status';
    if (relayWarn()) st.classList.add('warn');
    box.appendChild(st);
    box.appendChild(btn('cs-reset', 'Reset link and short code', resetLink));
    paintVeil(box);                            // #972: once the code row is in the box
    return box;
  }

  function toggleQr(box, link, qrBtn) {
    const had = box.querySelector('.cs-qr');
    if (had) { had.parentNode.removeChild(had); qrBtn.setAttribute('aria-pressed', 'false'); qrBtn.classList.remove('on'); return; }
    if (!link || !C.qr) return;
    const q = C.qr.encode(link);
    if (!q) return;
    /* Drawn at the screen's own pixel density so the modules are crisp, and laid out at 4 CSS px a module
       (~196 px for the link's version 6) — a size a phone camera across a table locks onto at once. */
    const dpr = Math.max(1, Math.min(3, Math.round(window.devicePixelRatio || 1)));
    const cv = C.qr.toCanvas(q, 4 * dpr, 4);
    cv.className = 'cs-qrimg';
    cv.style.width = cv.style.height = ((q.size + 8) * 4) + 'px';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'QR code of the invite link');
    const wrap = el('div', 'cs-qr');
    /* #972: in a frame of its own, so the frost and its "Tap to show" sit on the QR and not on the line under it. */
    const frame = el('div', 'cs-qrframe');
    frame.appendChild(cv);
    wrap.appendChild(frame);
    const row = box.querySelector('.cs-linkrow');
    box.insertBefore(wrap, row ? row.nextSibling : null);
    onVeilTap(box, frame);
    paintVeil(box);
    qrBtn.setAttribute('aria-pressed', 'true');
    qrBtn.classList.add('on');
  }

  /* ═══ #972 · THE INVITE STARTS FROSTED ══════════════════════════════════════════════════════════════════════════════
     His words (27 Sep): "Make the code for inviting friends blurred out when you first open it incase streamers or whatever
     are using it". The short code and the QR are the two things on this panel that someone watching a stream could use — the
     link itself is only ever Copy / Share, which paint nothing — so both start frosted EVERY TIME SHARING IS OPENED (the Share
     card, the Friends block), and one tap on either shows both for the rest of that open. Copy and Share work while frosted.
     A redraw while it is open keeps it shown: every settings change redraws the panel, and some redraw the Friends block as
     a fresh draw (Settings' apply() → syncLabs → renderFriends with no keepStep), so what re-frosts it is the panel being
     OPENED (U.share without keepStep, a new Friends host, a real close) — never a draw. The key is the secret itself, so a
     new one — Reset, the rotation after a removal, a lapsed code replaced — starts frosted too.
     ⚠️ NOTHING OF THE REAL CODE IS PAINTED WHILE IT IS FROSTED. Its glyphs are transparent; the blur on screen is a DECOY
     drawn by the stylesheet (styles.css `.cs-roomcode.cs-veiled::before`). A blurred shadow of the real glyphs would still
     carry each character's weight of ink, and nine characters from a 32-letter alphabet is a small search. The QR's blur
     (12 px over 4 px modules) leaves nothing at the scale a module is drawn at, and its canvas stays the real one. */
  let inviteShown = null;              // the veil key he tapped to show during THIS open of the panel; null = all frosted
  function veilInvite() { inviteShown = null; }
  function veilKeyOf(link, code) { return String(link || '') + '|' + String(code || ''); }
  function veiled(box) { return !!box && typeof box._veilKey === 'string' && inviteShown !== box._veilKey; }
  /* The frosted thing is a button while it is frosted — a keyboard and a screen reader can reach it — and plain text after. */
  function veilButton(n, on, label) {
    if (!n) return;
    if (on) {
      n.setAttribute('role', 'button');
      n.tabIndex = 0;
      n.setAttribute('aria-label', label);
    } else {
      n.removeAttribute('role');
      /* Shown by a key press: the keyboard stays where it was rather than being dropped on the page. */
      if (document.activeElement === n) n.tabIndex = -1; else n.removeAttribute('tabindex');
    }
  }
  function paintVeil(box) {
    if (!box) return;
    const on = veiled(box);
    const cv = box.querySelector('.cs-roomcode');
    if (cv) {
      cv.classList.toggle('cs-veiled', on);
      veilButton(cv, on, 'Short code hidden, tap to show');
      if (!on) cv.setAttribute('aria-label', 'Short code ' + cv.textContent.split('').join(' '));
    }
    const qr = box.querySelector('.cs-qr');
    if (qr) {
      qr.classList.toggle('cs-veiled', on);
      const fr = qr.querySelector('.cs-qrframe');
      veilButton(fr, on, 'QR code hidden, tap to show');
      if (fr && !on) fr.removeAttribute('aria-label');
    }
    /* A refused copy's field (copyPlain) is frosted with the rest. Already a field a keyboard reaches, so no role here. */
    const cf = box.querySelector('.cs-copyfield');
    if (cf) {
      const w = cf.closest('.cs-copywrap');
      if (w) w.classList.toggle('cs-veiled', on);
      cf.setAttribute('aria-label', on ? 'Hidden, tap to show, then copy it yourself' : 'Copy this yourself');
      if (!on && document.activeElement === cf) { try { cf.select(); } catch (e) {} }   // shown by a tap on it: ready to copy
    }
  }
  function onVeilTap(box, n) {
    const show = function () {
      if (!veiled(box)) return false;
      inviteShown = box._veilKey;
      paintVeil(box);
      return true;
    };
    n.addEventListener('click', show);
    n.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ' && e.code !== 'Space') return;
      /* The editor's bare keys (Space plays) must not see a key that was meant for this. */
      if (show()) { e.preventDefault(); e.stopPropagation(); }
    });
  }

  /* §19.1 "Reset link and code": a new sid, key and code, so every copy of the old link and every note
     of the old code stops working. People connected right now stay connected — their channels do not go
     through the relay — and since the S6 review a member who drops out afterwards comes back as before:
     its reconnect goes through the room's hub, which Reset does not touch. */
  function resetLink() {
    FM.ask({
      title: 'Reset the link and short code?', danger: true, ok: 'Reset',
      message: 'The old link and short code stop working. People who have already joined keep their place and reconnect as before; anyone still to join will need the new link.'
    }).then(function (yes) {
      if (!yes || !hostRoom) return;
      const r = C.signal.newRoom();
      hostRoom.sid = r.sid; hostRoom.sk = r.sk; hostRoom.code = C.signal.newRoomCode();
      saveRoom(currentPid(), hostRoom);
      stopHostRelay();
      startHostRelay();
      pushSettings();                          // S7: the editors who may invite get the new link
      veilInvite();                            // #972: a new secret starts frosted (its new key would too — said, not implied)
      redrawShare();
      if (FM.toast) FM.toast('New link and short code. The old ones no longer work', 2600);
    });
  }

  /* ═══ S6 · THE HOST'S RELAY (§12.1 step 8, §14.4) ════════════════════════════════════════════════
   * One rendezvous listening on BOTH the link's topic and the code's (§14.1: "the host listens on both"),
   * answering each offer with a real peer connection, then the same admission a connection code gets —
   * the hello, the version gate, the member table, the knock — before `addPeer` makes a stranger a member. */
  function startHostRelay() {
    const s = C.session;
    if (!s || !s.isOwner || !hostRoom || !U.labsOn() || C.signal.codesOnly()) return null;
    /* The code's room only while the code is fresh (above); the link's and the hub's always. */
    const code = codeFresh() ? hostRoom.code : null;
    if (relay && relay.sid === hostRoom.sid && relay.code === code && relay.hub === hostRoom.hub && !relay.stopped) return relay;
    stopHostRelay();
    const r = relay = { pid: currentPid(), sid: hostRoom.sid, code: code, hub: hostRoom.hub, rv: null, status: 'starting',
      admitting: { join: 0, member: 0, revoked: 0 }, stopped: false, hereAt: 0, memberList: [], memberCache: Object.create(null), codeT: null };
    Promise.all([C.signal.linkKeys(hostRoom), code ? C.signal.codeKeys(code) : null, C.signal.hubKeys(hostRoom.hub)]).then(function (ks) {
      if (relay !== r || r.stopped) return;
      r.hubKeys = ks[2];
      return syncMemberRooms(r).then(function () { return ks; });
    }).then(function (ks) {
      if (!ks || relay !== r || r.stopped) return;
      r.rooms = [{ kind: 'link', keys: ks[0] }];
      if (ks[1]) r.rooms.push({ kind: 'code', keys: ks[1] });
      /* The hub has no key of its own: every member seals with the one its token makes (collab-signal.js). */
      r.rooms.push({ kind: 'hub', keys: ks[2], members: function () { return r.memberList; } });
      if (code) armCodeLapse(r);
      r.rv = C.signal.Rendezvous({
        role: 'host', rooms: r.rooms,
        onEnvelope: function (inner, room, env) { onOffer(r, inner, room, env); },
        onState: function (st, d) {
          if (relay !== r) return;
          if (st.up) r.status = 'up';
          else if (r.status === 'up') r.status = 'reconnecting';
          /* A driver that comes (back) up says `here`, so a guest waiting on that broker retries now
             rather than at its next scheduled attempt. Once a second at most. */
          if (d && d.state === 'up') announce(r);
          paintRelayLine();
        }
      });
      r.rv.start();
      watchDoc();
      r.rv.ready((C.LIMITS && C.LIMITS.RELAY_UP) || 8000).then(function () {
        if (relay !== r) return;
        r.status = 'up'; announce(r); paintRelayLine();
      }, function () {
        if (relay !== r || r.stopped) return;
        if (!r.rv.anyUp()) r.status = 'unreachable';
        paintRelayLine();
      });
    }, function () { if (relay === r) { r.status = 'unreachable'; paintRelayLine(); } });
    return r;
  }
  function announce(r) {
    if (!r || !r.rv || r.stopped) return;
    const t = Date.now();
    if (t - r.hereAt < 1000) return;
    r.hereAt = t;
    r.rv.here();
  }
  /* The code lapses CODE_TTL after it was last on screen. If the panel is still showing it, that is
     "on screen" and it carries on; otherwise the owner stops listening on its topic. */
  function armCodeLapse(r) {
    clearTimeout(r.codeT);
    const left = Math.max(50, (hostRoom ? hostRoom.codeAt : 0) + codeTtlMs() - Date.now() + 20);
    r.codeT = setTimeout(function () {
      if (relay !== r || r.stopped) return;
      /* ⚠️ S8 review: STILL ON SCREEN MEANS STILL THE SAME CODE. This called showCode(), which re-mints a code that
         has lapsed — and at this moment it always has — so the code went on changing behind a panel that kept
         showing the old one, and the next redraw swapped it for a new one under the eyes of the people who had
         written the old one down. The code on screen is simply kept alive. */
      { const n = document.getElementById('collab-room-code'); if (n && n.getClientRects().length) { touchCode(); armCodeLapse(r); return; } }   // queue 945: ON SCREEN, not merely in the page
      startHostRelay();                                    // `code` is no longer fresh, so this restarts without it
    }, left);
  }
  /* The member rooms the hub opens envelopes with: everybody in the room's member table, and — `quiet`,
     answered only to be told — anybody removed whose token is kept to sign that. Keys are derived once. */
  function syncMemberRooms(r) {
    if (!hostRoom || !r.hubKeys) return Promise.resolve([]);
    const want = [];
    Object.keys(hostRoom.members).forEach(function (rid) {
      const m = memberByRid(rid);
      if (m && typeof m.tok === 'string') want.push({ rid: rid, tok: m.tok, quiet: false });
    });
    Object.keys(hostRoom.revoked || {}).forEach(function (rid) {
      const t = hostRoom.revoked[rid];
      if (told(rid) >= revokedTells()) return;               // S8 review: told enough times — its envelopes stop opening at all
      if (!memberByRid(rid) && typeof t === 'string' && /^r[0-9a-f]{16}$/.test(rid)) want.push({ rid: rid, tok: t, quiet: true });
    });
    return Promise.all(want.map(function (w) {
      const have = r.memberCache[w.rid];
      if (have && have.tok === w.tok) { have.room.quiet = w.quiet; return have.room; }
      return C.signal.memberKeys(r.hubKeys, w.rid, w.tok).then(function (keys) {
        const room = { kind: 'member', rid: w.rid, keys: keys, quiet: w.quiet };
        r.memberCache[w.rid] = { tok: w.tok, room: room };
        return room;
      }, function () { return null; });
    })).then(function (list) {
      if (relay === r) r.memberList = list.filter(Boolean);
      return r.memberList;
    });
  }
  function revokedTells() { return (C.LIMITS && C.LIMITS.REVOKED_TELLS) || 3; }
  function told(rid) { return (hostRoom && hostRoom.told && +hostRoom.told[rid]) || 0; }
  function stopHostRelay() {
    const r = relay;
    relay = null;
    if (!r) return;
    r.stopped = true;
    clearTimeout(r.codeT);
    if (r.rv) { try { r.rv.stop(); } catch (e) {} }
    unwatchDocIfIdle();
  }
  U._relay = function () { return relay; };
  U._onOffer = onOffer;               // suite seam: the admission budget is a rule about offers, measured without a network
  U._room = function () { return hostRoom; };
  U._syncMembers = function () { return relay ? syncMemberRooms(relay) : Promise.resolve([]); };

  function memberByRid(rid) {
    if (!hostRoom || typeof rid !== 'string' || !/^r[0-9a-f]{16}$/.test(rid)) return null;
    return Object.prototype.hasOwnProperty.call(hostRoom.members, rid) ? hostRoom.members[rid] : null;
  }
  function blockedHas(k) { return !!hostRoom && Array.isArray(hostRoom.blocked) && hostRoom.blocked.indexOf(k) >= 0; }
  /* D4: the owner's own limit, capped by what this device can carry — six on a phone, twelve on a PC. */
  function maxPeople() {
    const want = +((hostRoom && hostRoom.settings && hostRoom.settings.max) || (C.LIMITS && C.LIMITS.PEOPLE_DEFAULT) || 8);
    const cap = isPhoneNow() ? ((C.LIMITS && C.LIMITS.PEOPLE_MAX_PHONE) || 6) : ((C.LIMITS && C.LIMITS.PEOPLE_MAX_PC) || 12);
    return Math.max(2, Math.min(want, cap));
  }

  /* The key a joiner claims to hold (§14.6): the room's own for the room it came in on — never the OTHER
     room's, so a code cannot be used to authenticate on the link's topic — or a member's token. A removed
     member's token is refused BY NAME, so its device can say "removed" rather than "this invite no longer
     works" and stop trying. */
  function keyFor(mode, mid, room) {
    if (!hostRoom || !C.session || !C.session.isOwner) return { deny: 'ended' };
    if (mode === 'tok') {
      /* S6 review: a token is good ONLY in its own member room — the one its own key opened — so it cannot
         be presented on the link's or the code's topic, where anybody holding those can read it. */
      if (!room || room.kind !== 'member' || room.rid !== mid) return { deny: 'auth' };
      /* Removed: refused by name AND SIGNED with the token it was given, so its device can believe it
         (collab-signal.js `failSigned`) — and nobody without that token can forge it. */
      if (blockedHas(mid)) return { deny: 'removed', key: room.keys.auth };
      const m = memberByRid(mid);
      const k = m && typeof m.tok === 'string' ? C.signal.fromB64url(m.tok) : null;
      return k && k.length === 16 ? k : { deny: 'auth' };
    }
    if ((mode === 'link' || mode === 'code') && room && room.kind === mode) return room.keys.auth;
    return { deny: 'auth' };
  }

  /* ⚠️ TWO DOORS, TWO BUDGETS (S6 review). One counter of four covered every offer, and a knock holds its
     slot until he answers it — so four people typing the short code (a code read out at a meeting, or
     one person with four tabs) held all four for up to eight minutes, and every member whose phone
     locked meanwhile had its reconnect dropped unanswered. A member's offer arrives in the hub, so its
     door is known before anything is answered, and it has its own four. */
  function onOffer(r, inner, room, env) {
    const s = C.session;
    if (relay !== r || !s || !s.isOwner || !hostRoom) return;
    /* ⚠️ S8 review: A REMOVED TOKEN IS NOT A MEMBER, AND IT GETS NO MEMBER'S SLOT. Its room is kept (`quiet`) only
       so its device can be told, signed, that it was removed — and it was answered through the MEMBERS' door:
       a removed device that sent four offers every twenty seconds and never finished ICE held all four
       member slots, so every honest member's reconnect was dropped; and every answer carried the owner's
       current addresses, sealed to a key the removed person holds, for as long as the room lived. So it has
       a door of its own, one answer at a time, and REVOKED_TELLS answers in all — then its room is dropped
       from the hub and its envelopes stop opening. An honest removed device believes the first signed
       refusal and stops trying; one that does not was never going to be told anything else. */
    const revoked = !!(room && room.kind === 'member' && room.quiet);
    const door = revoked ? 'revoked' : room && room.kind === 'member' ? 'member' : 'join';
    if ((r.admitting[door] || 0) >= (revoked ? 1 : ((C.LIMITS && C.LIMITS.PENDING_ADMIT) || 4))) return;
    if (revoked) {
      if (told(room.rid) >= revokedTells()) { syncMemberRooms(r); return; }
      hostRoom.told = hostRoom.told || {};
      hostRoom.told[room.rid] = told(room.rid) + 1;
      saveRoom(hostRoomPid || currentPid(), hostRoom);
      if (told(room.rid) >= revokedTells()) syncMemberRooms(r);
    }
    r.admitting[door] = (r.admitting[door] || 0) + 1;
    const me = U.getProfile() || {};
    C.signal.answer({ rv: r.rv, room: room, offer: inner, env: env, sid: hostRoom.sid, info: { nm: me.name, cl: me.color }, keyFor: keyFor })
      .then(function (res) { return admitRelay(res.link, res.auth, room); })
      .then(function (out) { r.last = out || null; }, function (e) { r.last = (e && e.why) || 'failed'; })
      .then(function () { r.admitting[door]--; });
  }

  /* #1343: TWO VERSIONS THAT CANNOT MEET ARE SAID ONE WAY ON EVERY SCREEN, from the reader's side: whose FreeMotion is newer or older than
     YOURS, then the one thing to do about it. `mine` = this device's is the older one (it gets the Update button, so nobody is told where to
     tap); `then` is what is left to do at that door once it is done. */
  function versionLine(mine, name, then) {
    const who = !name || name === 'them' ? '' : name, ask = !who || who === 'The owner' ? 'them' : who;
    return (who ? who + '’s' : 'Their') + ' FreeMotion is ' + (mine ? 'newer' : 'older') + ' than yours. ' + (mine ? 'Update' : 'Ask ' + ask + ' to update') + then;
  }

  /* §14.7, the owner's half: somebody with a newer FreeMotion was turned away, so HE is offered the update. #1343: once he has closed that
     line, the same person on the same build does not raise it again while this session lasts — a copy that dials, is refused and dials again
     put it back a few seconds after every Dismiss. */
  function noteNewer(hello) {
    const name = cleanName(hello.name) || 'Someone', key = name + '|' + hello.proto + '.' + hello.schema;
    if (newerClosed[key]) return;
    hostOlder = { name: name, key: key };
    U.syncBanner();
  }

  /* After the handshake: the hello (bounded, like the code path), then §14.7's gate, the removed list,
     the room's size, and — for somebody the owner has not let in before — the knock. A member coming back
     with its token goes straight in, and takes its old place (its mid) if it had one this session. */
  function admitRelay(link, auth, room) {
    const s = C.session;
    if (!s || !s.isOwner || !hostRoom) { try { link.close(); } catch (e) {} return Promise.resolve('ended'); }
    function deny(why, extra) {
      try { link.send('ctl', Object.assign({ t: 'deny', why: why }, extra || {})); } catch (e) {}
      setTimeout(function () { try { link.close(); } catch (e) {} }, 250);
      return why;
    }
    return awaitHello(link).then(null, function (e) {
      /* No hello, or a flood before it: the link is not somebody we are going to admit, and it must not
         stay open behind the owner's back (awaitHello only lets go of it). */
      try { link.close(); } catch (x) {}
      return Promise.reject(e);
    }).then(function (hello) {
      /* ⚠️ S8 review: NOTHING MORE IS HEARD FROM A LINK UNTIL IT IS LET IN. `awaitHello` lets go of the link the
         moment the hello arrives, and for the whole knock (two minutes, longer while other knocks queue ahead)
         RtcLink still reassembled every 16 MB `ctl` and 64 MB `bulk` message and parsed each one — before
         anybody had decided anything. The link goes quiet instead: frames are counted and dropped unread, and
         past the same budget the hello had the link is closed (which takes the knock card with it). */
      link.quiet = { n: 0, bytes: 0, maxN: HELLO_MAX_MSGS, max: HELLO_MAX_BYTES };
      const gate = C.signal.schemaGate(hello);
      if (gate) {
        if (gate === 'host-older') noteNewer(hello);
        return deny(gate, { app: C.signal.appVersion(), schema: C.SCHEMA_REV });
      }
      if (C.session !== s || !hostRoom) return deny('ended');
      const member = auth && auth.mode === 'tok' ? memberByRid(auth.mid) : null;
      const pmk = typeof hello.mk === 'string' ? hello.mk.slice(0, 32) : '';
      /* A HINT, not an identity (S6 review): the same device's profile key. Another browser has another
         one — what keeps a removed person out is that Remove changes the link and the code. */
      if (!member && pmk && blockedHas('p:' + pmk)) return deny('removed');
      const back = member && ridMid[auth.mid] && s.peerIds().indexOf(ridMid[auth.mid]) >= 0;
      if (!back && s.peerIds().length + 1 >= maxPeople()) return deny('full');
      const knock = !member && (room.kind === 'code' || !!hostRoom.settings.ask);
      const dev = hello.dev === 'phone' ? 'phone' : hello.dev === 'pc' ? 'computer' : '';
      const who = cleanName(hello.name) || 'Someone';
      const kp = knock ? U.knock({ name: who, role: hostRoom.settings.linkRole || 'editor', dev: dev, sas: auth && auth.sas, via: room.kind }) : null;
      /* S6 review: somebody who gives up while they wait takes their knock with them — the card does not
         sit there for two minutes asking him about a person who has gone. */
      if (kp) link.onclose = function () { kp.cancel('gone'); };
      return (kp || Promise.resolve(true)).then(function (yes) {
        if (kp) link.onclose = null;
        /* The session this knock was for stood down while he looked at it: say which way (S6 review) —
           a switch to another project is a pause, and sharing comes back when he does. */
        if (yes === 'paused' || yes === 'ended') return deny(yes);
        if (yes === 'gone' || link.open === false) { noteGone(who); return 'gone'; }
        if (yes !== true) return deny('declined');
        if (C.session !== s || !hostRoom) return deny('ended');
        /* ⚠️ S8 review: THE ROOM IS COUNTED AGAIN AFTER "LET IN". The count above ran before the knock, and four
           knocks can be up at once — so two people typing the code into a phone room with one place left both
           passed it, and two taps on Let in made seven people on a device D4 caps at six. */
        const backNow = member && ridMid[auth.mid] && s.peerIds().indexOf(ridMid[auth.mid]) >= 0;
        if (!backNow && s.peerIds().length + 1 >= maxPeople()) return deny('full');
        link.quiet = null;                                   // admitted: the session reads it from here on
        const rid = member ? auth.mid : 'r' + C.signal.hex(C.signal.randomBytes(8));
        const rec = member || { added: Date.now() };
        rec.name = cleanName(hello.name) || rec.name || 'Someone';
        rec.color = cleanColor(hello.color) || rec.color || PALETTE[0];
        rec.role = member ? (rec.role || 'editor') : (hostRoom.settings.linkRole || 'editor');
        rec.dev = hello.dev === 'phone' ? 'phone' : 'pc';
        rec.tok = member ? rec.tok : C.signal.b64url(C.signal.randomBytes(16));
        if (pmk) rec.pmk = pmk;
        rec.last = Date.now();
        hostRoom.members[rid] = rec;
        saveRoom(currentPid(), hostRoom);
        /* A member coming back REPLACES its own old link: the phone that locked left a data channel the
           owner still thinks is open, and two endpoints for one person would double every broadcast. */
        const old = ridMid[rid];
        /* ⚠️ …AND ACROSS SESSIONS, THE MID IT HAD LAST TIME (S7 review). `ridMid` is emptied at every arm, so a
           member coming back after a resume or a re-share was minted a fresh mid in arrival order — and a
           comment's author IS its mid, so Alex reconnecting first inherited Sam's comments. The mid is kept
           on the member's own record, and the session is armed past every mid this room has used. */
        let reuse = (member && typeof member.mid === 'string') ? member.mid : null;
        if (old) {
          const ep0 = s._eps && s._eps[old];
          if (ep0) { delete s._eps[old]; ep0.onclose = null; ep0.ondown = null; try { ep0.close(); } catch (e) {} }
          if (s.peerIds().indexOf(old) >= 0) s.dropPeer(old);
          reuse = old;
        }
        const mid = s.addPeer(link, { role: rec.role, name: rec.name, color: rec.color, rid: rid, tok: rec.tok, hub: hostRoom.hub, mid: reuse });
        if (!mid) { noteGone(rec.name); return 'gone'; }
        rec.mid = mid;
        noteMidTop(s);
        if (relay && !member) syncMemberRooms(relay);         // their reconnect is recognised from now on
        ridMid[rid] = mid;
        delete byCode[mid];                  // #967 B3: a member with a token comes back by itself
        s._eps = s._eps || Object.create(null);
        s._eps[mid] = link;
        const leaver = rec.name;             // #967: NOT `who` — that name is the knock's, above, and a second one here shadowed it into its TDZ
        delete downSaid[mid];
        link.onclose = function () {
          if (s._eps && s._eps[mid] === link) { delete s._eps[mid]; try { s.dropPeer(mid); } catch (e) {} saidGone(s, mid, leaver); }
          redrawShare();
          paintRelayLine();
        };
        link.ondown = function (down) { if (s._eps && s._eps[mid] === link) saidDown(s, mid, leaver, down); };
        s.onMessage('ctl', hello, mid);
        (link._buffered || []).forEach(function (m) { try { s.onMessage(m.ch, m.msg, mid); } catch (e) {} });
        link._buffered = null;
        redrawShare();
        paintRelayLine();
        U.syncBanner();
        if (FM.toast) FM.toast(rec.name + (member ? ' is back' : ' joined'), 2400);
        return member ? 'back' : 'in';
      });
    });
  }

  /* "Let in" for somebody who had already gone did nothing and said nothing (S6 review). */
  function noteGone(name) {
    shareNote = (cleanName(name) || 'Someone') + ' stopped waiting before they were let in.';
    if (FM.toast) FM.toast((cleanName(name) || 'Someone') + ' stopped waiting', 2400);
    redrawShare();
  }

  /* ═══ S6 · A WAKE LOCK WHILE HOSTING ON A PHONE (§12.1 step 8) ══════════════════════════════════════
   * The OS releases it whenever the page is hidden, so it is taken again on every return to the screen,
   * and let go the moment the session ends — a lock that outlived its session would keep his screen on
   * for nothing. */
  /* S8 review: …and a phone that is RECEIVING the shared media. A guest's download runs over the same link the
     host's does, and iOS drops it soon after the screen locks — so the footage stopped at the last 4 MiB part
     until he unlocked, under a card that still read "Receiving media · 40%". Held while anything is arriving
     (collab-media.js asks through `syncWake` on every change), let go when the queue drains. */
  function wantWake() {
    const s = C.session;
    if (!s || !isPhoneNow() || !U.labsOn()) return false;
    if (s.isOwner) return true;
    if (s.ended || s.active === false) return false;
    const p = C.media && C.media.pending ? C.media.pending(s) : null;
    return !!(p && p.n > 0);
  }
  U.syncWake = function () {
    if (wantWake()) takeWake();
    else if (wakeLock) dropWake();
  };
  function takeWake() {
    if (!wantWake() || wakeLock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    let p;
    try { p = navigator.wakeLock.request('screen'); } catch (e) { return; }
    wakeLock = { pending: true };
    p.then(function (l) {
      if (!wantWake()) { wakeLock = null; try { l.release(); } catch (e) {} return; }
      wakeLock = l;
      l.addEventListener('release', function () { if (wakeLock === l) wakeLock = null; });
    }, function () { wakeLock = null; });
  }
  function dropWake() {
    const l = wakeLock;
    wakeLock = null;
    if (l && typeof l.release === 'function') { try { l.release(); } catch (e) {} }
  }
  U._wake = function () { return wakeLock; };

  /* ═══ S6 · FOREGROUND AND ONLINE (§13.5, §12.1 "visible → rendezvous re-start + here") ═════════════
   * Two document listeners, and ONLY while a relay or a reconnect is running (§23: a solo user gets none). */
  function onVisible() {
    if (document.visibilityState !== 'visible') return;
    if (relay && relay.rv) { relay.rv.kick(); relay.hereAt = 0; announce(relay); }
    takeWake();
    if (recon) recon.kick('visible');
    if (joinFlow && joinFlow.kick) joinFlow.kick();
  }
  function onOnlineEv() {
    if (relay && relay.rv) { relay.rv.kick(); relay.hereAt = 0; announce(relay); }
    if (recon) recon.kick('online');
    if (joinFlow && joinFlow.kick) joinFlow.kick();
  }
  function watchDoc() {
    if (docWatch) return;
    docWatch = true;
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnlineEv);
  }
  function unwatchDocIfIdle() {
    if (!docWatch || relay || recon || joinFlow || (C.session && C.session.isOwner)) return;
    docWatch = false;
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnlineEv);
  }

  /* §14.7's [Update now]: the version label's own force-update — flush, drop the worker and the caches,
     come back on a fresh URL — because it is the one update path already proven on his phone. A join
     that was in progress is stashed first, so it resumes on the far side of the reload. */
  /* `pending` is the invite's `j` (a string), or `{c: code}` for a join typed as a short code — which has no
     `j`, and so used to be dropped here, losing the join the reload was meant to resume (S6 review). */
  U.updateNow = function (pending) {
    const p = typeof pending === 'string' ? { j: pending } : (pending && typeof pending === 'object' ? pending : null);
    if (p && (typeof p.j === 'string' || typeof p.c === 'string')) {
      try { localStorage.setItem('fm.pendingJoin', JSON.stringify(Object.assign({}, p, { at: Date.now() }))); } catch (e) {}
    }
    try { if (FM.storage && FM.storage.flushSync) FM.storage.flushSync(); } catch (e) {}
    /* #1343 (b): the version label asks the network first (up to 8 s, twice) before the page goes, and its own sign of that, a … in the label,
       is nowhere near the button he tapped: the tap looked like it did nothing. If the update cannot happen the label says why. */
    if (FM.toast) FM.toast('Updating FreeMotion…', 4000);
    const v = document.querySelector('.ver');
    if (v) v.click();
  };

  /* #921 clause 19: the project a swap code is made for, and the one an answer to it may enter — the owner's live session's. */
  function offerPid() { const s = C.session; return (s && s.isOwner && s.pid) || currentPid(); }

  /* §14.5's three steps, in one card: his code out, their code in. */
  function drawCodeStep(body) {
    /* #921 clause 19: A SWAP CODE BELONGS TO THE PROJECT IT WAS MADE FOR. Opening another project only pauses the room, and
       the code he has just sent waits with it (U.onDetach), so a friend who answers it gets in when he comes back. But the
       held offer is reused by every draw (the note below), and B's Swap codes handed out A's code, its answer admitted into
       B. So a held offer made for another project is dropped here, before anything below can redraw or reuse it. */
    if (offerLink && offerLink._pid !== offerPid()) { dropOffer(); shareStep = 'code'; }
    body.appendChild(el('div', 'cs-steplabel', 'Step 1 · send them this swap code'));
    const codeBox = el('div', 'cs-code', 'Making a swap code…');
    codeBox.id = 'collab-offer-code';
    body.appendChild(codeBox);
    const copy = btn('cs-copy', 'Copy swap code', function () { copyText(codeBox.textContent); });
    copy.disabled = true;
    body.appendChild(codeRow(copy, function () { return codeBox.textContent; }));

    body.appendChild(el('div', 'cs-steplabel', 'Step 2 · paste the swap code they send back'));
    const input = el('input', 'fm-ask-input cs-answer');
    input.type = 'text';
    input.spellcheck = false;
    input.autocapitalize = 'characters';
    input.placeholder = 'FM1-…';
    input.setAttribute('aria-label', 'Their swap code');
    body.appendChild(input);
    const status = el('div', 'cs-status');
    status.id = 'collab-code-status';
    body.appendChild(status);
    const connect = btn('cs-connect accent', 'Connect', function () {
      /* #967: ONE PRESS. A second tap while the first is still connecting started nothing new but read as a second
         request; the button is off (dimmed, .cs-connect:disabled) until the attempt settles. */
      if (connecting || connect.disabled) return;
      /* SAY SOMETHING. Returning silently is indistinguishable from a broken button, and this branch
         is reachable: a code that could not be minted leaves no live offer (queue 921 S3 review). */
      if (!offerLink) { status.textContent = 'There’s no swap code here. Go back and start again.'; return; }
      connect.disabled = true;
      status.textContent = 'Connecting…';
      hostConnect(offerLink, input.value, status);
    });
    connect.id = 'collab-code-connect';
    body.appendChild(connect);
    body.appendChild(btn('cs-back', '‹ Back', function () {
      /* Backing out of a connect that is IN FLIGHT cancels it. Without this the chain kept running
         against a card nobody can see, writing its status into a detached node. A step he merely
         looked at keeps its link, which is what the note below is about. */
      /* #967: …and one waiting on the five-character check is answered "not let in", said, not left hanging. */
      if (sasPending) { abandonSas(); return; }
      if (connecting) dropOffer();
      shareStep = 'main';
      redrawShare();
    }));
    /* #967: a redraw in the middle of a connect (somebody joining by link, a role change) used to throw the step's
       status away — Step 3's two buttons with it, so the one gate he had to pass simply vanished. The step is drawn
       back as it is: still connecting, or still asking. */
    if (connecting) {
      connect.disabled = true;
      input.value = connectingCode || input.value;
      if (sasPending) drawSas(sasPending.sas, status, connect);
      else status.textContent = 'Connecting…';
    }

    /* ⚠️ ONE LINK PER STEP, not one per DRAW. Anything on this card can redraw it — the ask segment, a
       peer joining, a role change — and a version that only reused the link once its code had ARRIVED
       would mint a second RTCPeerConnection for every redraw during the two seconds ICE is gathering,
       each with its own `mk`, so the code he reads out would not be the one the answer is checked
       against. The pending `.then` below looks its box up by id at resolve time, so it fills whichever
       draw is on screen. (queue 921 S3) */
    if (offerLink) {
      if (offerLink._code) { codeBox.textContent = offerLink._code; copy.disabled = false; enableShare(body); }
      return;
    }
    let link;
    try { link = C.link.RtcLink({ self: 'host', peer: 'guest' }); }
    catch (e) { codeBox.textContent = 'This browser cannot make a direct connection.'; return; }
    offerLink = link;
    link._pid = offerPid();                    // #921 clause 19: whose code this is (drawCodeStep, hostConnect, stopSharingNow)
    /* #921 clause 19: gathering takes up to three seconds and runs on after Stop sharing or a project switch drops the
       link — so both callbacks ask whether this is still the held offer before they touch the box on screen. */
    link.createOffer().then(function (code) {
      link._code = code;
      if (offerLink !== link) return;          // dropped while gathering: its code must not land on a later card
      const live = document.getElementById('collab-offer-code');
      if (!live) return;
      live.textContent = code;
      const cp = live.parentNode.querySelector('.cs-copy');
      if (cp) cp.disabled = false;
      enableShare(live.parentNode);
    }).catch(function (e) {
      if (offerLink !== link) return;
      const live = document.getElementById('collab-offer-code');
      if (!live) return;
      live.textContent = (e && e.why === 'no-candidates')
        ? 'Could not find a way to connect on this network. Try again on Wi-Fi.'
        : 'Could not make a swap code. Close this and try again.';
    });
  }

  /* #967: SEND THE LONG CODE IN ONE TAP. The long code is the hardest thing in the feature to pass on and it had the
     fewest ways to do it — Copy, switch app, paste. Share… beside Copy is the invite block's own pair (Copy link ·
     Share…): the same row, the same button, the system share sheet with the code as its text. Only where the browser
     has a share sheet, as there; without one the Copy button is drawn exactly as before. */
  function codeRow(copyBtn, getText) {
    if (!navigator.share) return copyBtn;
    const row = el('div', 'cs-linkrow cs-coderow');
    row.appendChild(copyBtn);
    const sh = btn('cs-sharelink cs-sharecode', 'Share…', function () {
      const t = String(getText() || '');
      if (!t || t.indexOf('FM1') !== 0) return;
      /* Inside the tap, like Copy (§19.1): a share sheet asked for after an await is refused on iOS. */
      try { navigator.share({ text: t }).catch(function () {}); } catch (e) {}
    });
    sh.disabled = copyBtn.disabled;
    row.appendChild(sh);
    return row;
  }
  function enableShare(root) { const sh = root && root.querySelector('.cs-sharecode'); if (sh) sh.disabled = false; }
  function copyText(text) {
    const t = String(text || '');
    if (!t || t.indexOf('FM1') !== 0) return;
    /* Synchronously inside the tap (§19.1): a clipboard write made after an await is refused on iOS. */
    try {
      navigator.clipboard.writeText(t).then(function () { if (FM.toast) FM.toast('Swap code copied', 1800); },
        function () { if (FM.toast) FM.toast('Could not copy. Select the swap code and copy it', 2600); });
    } catch (e) { if (FM.toast) FM.toast('Could not copy. Select the swap code and copy it', 2600); }
  }

  /* ═══ THE SHORT AUTHENTICATION STRING (§14.6 as built in S3) ════════════════════════════
   * ⚠️ THE FINGERPRINT BINDING DOES NOT COVER THE CODE CHANNEL, AND THIS IS WHAT DOES.
   * The pairing key travels INSIDE the offer code (js/collab-signal.js packs `mk` into every offer), and
   * this card tells him to copy that code into a chat app. So anybody who can rewrite the message he
   * pastes — a compromised chat account, a forwarded thread, an extension — holds the key AND the
   * fingerprint it is meant to authenticate: they can swap in their own certificate, answer him with a
   * second one, and compute both MACs. Both handshakes resolve, both screens say connected, and the
   * whole project flows through them, readable and writable, with no warning anywhere.
   * The one thing they cannot rewrite is the two people. `S.sas` derives five characters from the key
   * and the fingerprints THIS leg is really using, so under a relay his five and theirs differ. He may
   * not admit anybody until he has said they match. It is a gate, not a notice: the promise resolves
   * false and the code is spent. */
  /* #967: THE CHECK IS A PROMISE HELD HERE, NOT IN A NODE. Its two buttons are drawn into the step's status line —
     which a redraw throws away, and which the pinned [Stop sharing][Done] foot covered on a phone: measured at 390×844,
     "They match" at y 753–797 under a foot starting at 762, and a tap on it pressed Done, closed the block and left
     the guest waiting for nothing. So the pending check survives a redraw (drawCodeStep draws it back), is scrolled
     into view above the foot when it appears, and a close in the middle of it is an answer: "not let in", said. */
  let sasPending = null;           // { sas, resolve } while the owner is being asked to compare the five characters
  let connectingCode = '';         // the answer code being connected, so a redraw keeps it in its field
  function drawSas(sas, status, connect) {
    status.textContent = '';
    /* #967 B4 (J5-3, J5-10g): "letters" over H7K2M, which has digits — and "somebody is in the middle — stop" named no button. */
    status.appendChild(el('div', 'cs-steplabel', 'Step 3 · check you both see the same 5 characters'));
    status.appendChild(el('div', 'cs-sas', sas));
    status.appendChild(el('div', 'collab-sub', 'Ask them to read out the 5 characters on their screen. Different? Tap They don’t match. Someone else might be trying to get in.'));
    const row = el('div', 'cs-sasacts');
    row.appendChild(btn('cs-sasno', 'They don’t match', function () { answerSas(false); }));
    row.appendChild(btn('cs-sasyes accent', 'They match', function () { answerSas(true); }));
    status.appendChild(row);
    /* One blue button: Connect has done its job, and "They match" is the one that finishes it. */
    const cn = connect || document.getElementById('collab-code-connect');
    if (cn) cn.classList.add('hidden');
    doneLit(false);
    /* Into view ABOVE the foot: the step scrolls inside .cs-body, and the foot is outside it, so "nearest" inside the
       body is enough — but only once it has a box (the redraw path draws it before it is in the page). */
    const show = function () { try { if (row.isConnected) row.scrollIntoView({ block: 'nearest' }); } catch (e) {} };
    show();
    requestAnimationFrame(show);
  }
  function answerSas(v) {
    const p = sasPending;
    if (!p) return;
    sasPending = null;
    doneLit(true);
    p.resolve(v);
  }
  /* The foot's Done, on whichever panel is up (the Share card or the Friends block): blue unless a check is pending. */
  function doneLit(on) {
    const root = panelRoot();
    const d = root && root.querySelector('.cs-foot .cs-done');
    if (d) d.classList.toggle('accent', !!on && !sasPending);
  }
  /* A close (the block, the card, ‹ Back) while he is being asked: the guest is not let in, and he is told so. */
  function abandonSas() { if (sasPending) answerSas('closed'); }
  U._sasPending = function () { return !!sasPending; };
  function confirmSas(sas, status) {
    return new Promise(function (resolve) {
      if (!sas) return resolve(false);
      if (sasPending) answerSas(false);
      sasPending = { sas: sas, resolve: resolve };
      drawSas(sas, liveCodeStatus(status));
    });
  }
  /* The step's status line as it is on screen now — a redraw replaces the node hostConnect was handed. */
  function liveCodeStatus(fallback) {
    const n = document.getElementById('collab-code-status');
    return n && n.isConnected ? n : fallback;
  }

  /* The owner's half of §14.5 step 3, and the point at which a stranger becomes a member. */
  function hostConnect(link, answerCode, status) {
    const s = C.session;
    if (!s) { status.textContent = 'Sharing stopped.'; return; }
    /* #921 clause 19: AN ANSWER ENTERS ONLY THE PROJECT ITS CODE WAS MADE FOR. The Share card stays up across a project
       open, so A's code step can still be on screen — its Connect live — after B has started sharing again (Carry on
       sharing?): the answer to A's code was admitted into B. Refused, and A's code is kept for when he goes back to A. */
    if (link._pid !== (s.pid || currentPid())) {
      status.textContent = 'That swap code was made for another project. Tap ‹ Back and swap codes again for this one.';
      return;
    }
    connecting = true;
    connectingCode = String(answerCode || '');
    const say = function (t) { liveCodeStatus(status).textContent = t; };
    link.acceptAnswer(answerCode).then(function () {
      say('Connecting…');
      return openedWithin(link);
    }).then(function () {
      say('Checking the swap code…');
      const me = U.getProfile() || {};
      return C.signal.handshake(link, {
        side: 'host', key: link.mk, sid: hostRoom ? hostRoom.sid : '',
        info: { nm: me.name, cl: me.color },
        fpLocal: link.fpLocal, fpRemote: link.fpRemote
      });
    }).then(function (res) {
      /* ⚠️ BIND THE HELLO HANDLER BEFORE THE GATE, NOT AFTER. The guest says hello the instant its own
         handshake resolves, and the gate below is a person reading five letters down a phone line — so
         a version that waited for the tap first would have nothing listening for the seconds in between
         and would lose the hello entirely. `awaitHello` starts its own clock here, which is right: the
         hello is a machine's answer and arrives in milliseconds. */
      const wait = awaitHello(link);
      const asked = confirmSas(res && res.sas, status), mine = sasPending;
      /* #1343: a hello from a version that cannot join ends the check on screen: nobody reads five characters out for a join that is
         refused whichever button he taps. */
      wait.then(function (hello) { if (mine && sasPending === mine && C.signal.schemaGate(hello)) answerSas('version'); }, function () {});
      return asked.then(function (yes) {
        if (yes === 'dropped') return Promise.reject({ why: 'dropped' });
        if (yes === 'closed') return Promise.reject({ why: 'abandoned' });
        if (yes === 'version') return wait;               // the gate below says which side is older
        if (!yes) return Promise.reject({ why: 'sas' });
        say('Waiting for them…');
        return wait;
      });
    }).then(function (hello) {
      /* ⚠️ #1343: THE VERSION IS ASKED BEFORE ANYBODY IS ADDED, as the invite link's door asks it (admitRelay). This door never did: a friend
         on another build was put in the people list, "joined" was said, the whole project was sent, and only then did their device refuse —
         telling them to ask for a fresh swap code, which failed the same way every time. */
      const gate = C.signal.schemaGate(hello);
      if (gate) return Promise.reject({ why: gate, hello: hello });
      return maybeKnock(hello).then(function (allowed) {
        if (!allowed) return Promise.reject({ why: 'denied' });
        const role = (hostRoom && hostRoom.settings.linkRole) || 'editor';
        /* ⚠️ AND THE FAR END MAY HAVE GONE WHILE THE KNOCK SAT THERE (queue 921 S3 review). `addPeer`
           refuses a closed endpoint and answers null; admitting one anyway put a person in his people
           list who was never there and whose row could never clear itself. */
        const who = cleanName(hello.name) || 'Someone';
        const mid = s.addPeer(link, { role: role, name: cleanName(hello.name), color: cleanColor(hello.color) || PALETTE[0] });
        if (!mid) return Promise.reject({ why: 'gone' });
        noteMidTop(s);
        s._eps = s._eps || Object.create(null);
        s._eps[mid] = link;
        delete downSaid[mid];
        byCode[mid] = who;
        link.onclose = function () { if (byCode[mid] === who) delete byCode[mid]; try { s.dropPeer(mid); } catch (e) {} saidGone(s, mid, who); redrawShare(); };
        link.ondown = function (down) { saidDown(s, mid, who, down); };
        /* Replay the hello that started all this, now that the member exists — the host answers it with
           the welcome and the snapshot, exactly as it would any other. */
        s.onMessage('ctl', hello, mid);
        (link._buffered || []).forEach(function (m) { try { s.onMessage(m.ch, m.msg, mid); } catch (e) {} });
        link._buffered = null;
        offerLink = null;
        connecting = false;
        connectingCode = '';
        shareStep = 'main';
        redrawShare();
        U.syncBanner();
        if (FM.toast) FM.toast((cleanName(hello.name) || 'They') + ' joined', 2400);
      });
    }).catch(function (e) {
      connecting = false;
      connectingCode = '';
      if (sasPending) answerSas(false);
      const why = (e && e.why) || '';
      /* Sharing stopped (or Labs went off) with the check on screen: the code is gone with the room — nothing to say. */
      if (why === 'dropped') { try { link.close(); } catch (x) {} return; }
      /* ⚠️ A DENIED OR SPENT CODE MUST NOT STAY ON THE CARD (queue 921 S3 review). The deny branch used
         to `return` normally, so the `.catch` that clears `offerLink` never ran: the SAME dead code
         stayed on screen for ever, every answer he pasted failed inside `setRemoteDescription` on a
         closed connection and came back as "that code did not read" — which is a lie — and ‹ Back and
         "Add someone with a code" handed the identical dead code straight back. The only escapes were
         Stop sharing and turning Labs off. Note that a MISTAP is not needed: the knock's own two-minute
         auto-decline enters here, so putting the phone down burned the code.
         A MISREAD ANSWER is the one retryable case — `acceptAnswer` leaves the connection in
         have-local-offer, so the code he read out is still good and he can just paste again. */
      if (why === 'bad-code') {
        say(codeError(e));
        const cn = document.getElementById('collab-code-connect');
        if (cn) { cn.disabled = false; cn.classList.remove('hidden'); }
        return;
      }
      /* #1343: told which side is older, in the words the link's door sends (admitRelay's deny), and the code goes: it was used. */
      if (why === 'host-older' || why === 'guest-older') {
        try { link.send('ctl', { t: 'deny', why: why, app: C.signal.appVersion(), schema: C.SCHEMA_REV }); } catch (x) {}
        const mine = why === 'host-older';
        shareNote = { words: versionLine(mine, cleanName(e.hello && e.hello.name), ', then swap codes again.'), update: mine };
        if (mine) noteNewer(e.hello);
        if (offerLink === link) dropOffer(250);
        else setTimeout(function () { try { link.close(); } catch (x) {} }, 250);
        redrawShare();
        return;
      }
      if (why === 'denied' || why === 'sas' || why === 'abandoned') {
        try { link.send('ctl', { t: 'refused', why: 'denied' }); } catch (x) {}
        /* #967: a close in the middle of the check used to abandon the join in silence — the guest waited on a
           link nobody was going to answer, and he never learned he had not let them in. */
        shareNote = why === 'sas'
          ? 'Stopped: the 5 characters didn’t match. That swap code is used up; swap codes again for a fresh one.'
          : why === 'abandoned' ? 'Not let in. They’ll need a fresh swap code.'
          : 'Not let in. That swap code is used up. Swap codes again for a fresh one.';
        if (why === 'abandoned' && !panelRoot() && FM.toast) FM.toast('Not let in. They’ll need a fresh swap code', 3000);
        if (offerLink === link) dropOffer(250);
        else setTimeout(function () { try { link.close(); } catch (x) {} }, 250);
        redrawShare();
        return;
      }
      shareNote = why === 'gone' ? 'They gave up waiting. That swap code is used up. Swap codes again for a fresh one.' : codeError(e);
      if (offerLink === link) dropOffer();
      else { try { link.close(); } catch (x) {} }
      redrawShare();
    });
  }

  /* ═══ #967 · "<NAME> LEFT" ═══════════════════════════════════════════════════════════════════════════════════
   * A member's chip simply vanished when they went — by Leave, by their Labs switch, by opening another project, by a
   * dropped link — and nobody said a word (the owner's link.onclose redrew and nothing else). The owner is told now.
   * The session's `bye` closes the member's link BEFORE it reports why (collab-session.js hostMessage), so the words
   * are chosen a tick later, once U.onPeerLeft has said whether it was a goodbye or the wire going. Not when HE ends
   * it (the session is no longer active), not for somebody he removed (he has just been told that), and not for a
   * member whose old link is replaced by its own reconnect (that onclose is unhooked first). */
  const leftWhy = Object.create(null);       // mid → the `bye` reason its session reported
  const removing = Object.create(null);      // mid → he is removing them right now
  const downSaid = Object.create(null);      // mid → "<name>'s connection dropped" said for a link still held (its grace)
  /* #967 B3: mid → the name of somebody let in with a CONNECTION CODE. They hold no member token, so nothing brings them
     back by themselves once this session stands down — opening another project asks first (U.switchAsk). */
  const byCode = Object.create(null);
  /* ⚠️ PER SESSION, NOT FOR EVER (found shipping v17.06: the full suite went red where every slice was green). These three
     are keyed by the member's mid, and mids are reused from session to session — so a note left by a session that ended
     while somebody's link was down (or mid-goodbye) silenced the NEXT session's "<name>'s connection dropped" for whoever
     got that mid. In use: one session where a friend dropped, and a friend in a later one could drop unannounced.
     Cleared whenever a session starts (afterArm) or ends (U.onDetach). */
  function forgetPeerNotes() {
    [leftWhy, removing, downSaid, byCode].forEach(function (m) { Object.keys(m).forEach(function (k) { delete m[k]; }); });
  }
  U._peerNotes = function () { return { leftWhy: Object.keys(leftWhy).length, removing: Object.keys(removing).length, downSaid: Object.keys(downSaid).length }; };
  /* #967 round 2: A 'FAILED' CONNECTION IS SAID AT ONCE AND HELD (collab-link.js, "'FAILED' IS NOT FINAL"). The person is
     greyed (collab-presence.js reads `ep.down`) and he is told "<name>'s connection dropped" once; if it comes back he
     is told "<name> is back" once; if it does not, the grace closes the link and the person leaves the list without
     the same sentence twice (saidGone). Not while he is ending it himself. */
  function saidDown(s, mid, name, down) {
    if (!s || s.active === false || C.session !== s) return;
    if (down) {
      if (downSaid[mid]) return;
      downSaid[mid] = 1;
      if (FM.toast) FM.toast((cleanName(name) || 'Someone') + '’s connection dropped', 2600);
    } else {
      if (!downSaid[mid]) return;
      delete downSaid[mid];
      if (FM.toast) FM.toast((cleanName(name) || 'Someone') + ' is back', 2400);
    }
    U.friendsBar();
    redrawShare();
  }
  U._saidDown = saidDown;
  function saidGone(s, mid, name) {
    if (removing[mid]) { delete removing[mid]; delete leftWhy[mid]; delete downSaid[mid]; return; }
    if (downSaid[mid]) { delete downSaid[mid]; delete leftWhy[mid]; U.friendsBar(); return; }   // already told, when it dropped
    if (!s || s.active === false || C.session !== s) return;
    setTimeout(function () {
      const why = leftWhy[mid];
      delete leftWhy[mid];
      if (C.session !== s || s.active === false) return;
      if (s.peerIds && s.peerIds().indexOf(mid) >= 0) return;   // it came straight back on the same mid
      if (FM.toast) FM.toast((cleanName(name) || 'Someone') + (why === 'left' || why === 'paused' ? ' left' : '’s connection dropped'), 2600);
      U.friendsBar();
    }, 0);
  }
  U._saidGone = saidGone;

  function codeError(e) {
    const why = (e && e.why) || '';
    if (why === 'bad-code') return 'That swap code did not read. Check you pasted all of it.';
    if (why === 'auth') return 'That swap code didn’t check out. Swap codes again for a fresh one.';
    if (why === 'no-candidates') return 'That swap code has no way to connect on this network. Ask for a fresh one on Wi-Fi.';
    if (why === 'flood') return 'That device sent a flood of data before saying hello, so it was dropped.';
    if (why === 'timeout') return 'They did not answer. Try a fresh swap code.';
    return 'Could not connect. Try a fresh swap code.';
  }

  /* Hold `ctl` until the guest says hello, keeping anything else that arrives so the session can have it
     the moment it owns the link.

     ⚠️ WITH A CEILING, BECAUSE THE PEER IS NOT ADMITTED YET (queue 921 S3 review, §14.9). This handler
     ran for the full ICE_CONNECT window with no length cap, no byte accounting and no rate limit, on ALL
     THREE channels — so a peer that passed the handshake and then simply never said hello could stream
     `bulk` at line rate and have every message RETAINED. `MAX_REASSEMBLE.bulk` allows 64 MB per message,
     so that is hundreds of megabytes of held ArrayBuffers on a LAN, and the tab is dead before he has
     even been asked whether to let this person in. The host's own token bucket cannot see this queue —
     it lives behind `H.receive`, i.e. after `addPeer`. RtcLink caps reassembly per message for exactly
     this reason; this layer re-opened the same hole one level up, per message.
     Two rules. Nothing but `ctl` is kept at all — `C.join` filters the same way on the other side, and
     nothing above the link consumes `pres` or `bulk` in S3 (collab-session.js: `if (ch !== 'ctl') return`).
     And what IS kept is bounded; past the bound the link is dropped rather than trimmed, because a peer
     doing this is not one to admit. */
  const HELLO_MAX_MSGS = 32, HELLO_MAX_BYTES = 256 * 1024;
  function awaitHello(link) {
    return new Promise(function (resolve, reject) {
      const buf = [];
      let bytes = 0;
      const timer = setTimeout(function () { link.onmessage = null; link._buffered = null; reject({ why: 'timeout' }); },
        (C.LIMITS && C.LIMITS.ICE_CONNECT) || 20000);
      link._buffered = buf;
      link.onmessage = function (ch, msg) {
        if (ch !== 'ctl' || !msg) return;
        if (msg.t === 'hello') {
          clearTimeout(timer);
          link.onmessage = null;
          resolve(msg);
          return;
        }
        let n;
        if (typeof msg === 'object' && typeof msg.byteLength === 'number') n = msg.byteLength;
        else { try { n = JSON.stringify(msg).length; } catch (e) { n = HELLO_MAX_BYTES + 1; } }
        bytes += n;
        if (buf.length >= HELLO_MAX_MSGS || bytes > HELLO_MAX_BYTES) {
          clearTimeout(timer);
          link.onmessage = null;
          buf.length = 0;
          link._buffered = null;
          try { link.close(); } catch (e) {}
          reject({ why: 'flood' });
          return;
        }
        buf.push({ ch: ch, msg: msg });
      };
      /* S6: whatever the handshake kept because it arrived while the host was still finishing (see
         `sentAuth3` in collab-signal.js) goes through the same rules, first, in order. */
      const early = link._early;
      link._early = null;
      if (early) for (let i = 0; i < early.length && typeof link.onmessage === 'function'; i++) link.onmessage(early[i].ch, early[i].msg);
    });
  }
  U._helloCap = function () { return { msgs: HELLO_MAX_MSGS, bytes: HELLO_MAX_BYTES }; };

  /* 📐 A CONNECTION CODE NEVER KNOCKS (S6). §14.5: "the host pasting the answer counts as admitting the
     guest: no knock" — and since S3 he has also read the five letters and pressed They match. S3 let the
     `ask` switch add a knock on top because `ask` defaulted to false and so never did; S6 makes `ask`
     true for the invite LINK (D5), and leaving this wired to it would have put a third "are you sure"
     after the two deliberate steps he had just taken, on every code join. The switch is the link's and
     the room code's; the knock for those is in `admitRelay`. */
  function maybeKnock(hello) {
    return Promise.resolve(true);
  }

  function followBtn(f, pz) {
    const t = pz.following ? 'Watching' : 'Watch along';   // #967 B4 (J5-9): "Follow" said nothing about the playhead moving by itself
    if (f.textContent !== t) f.textContent = t;
    f.setAttribute('aria-pressed', pz.following ? 'true' : 'false');
    f.setAttribute('aria-label', (pz.following ? 'Stop watching along with ' : 'Watch along with ') + (cleanName(pz.name) || 'them'));
  }
  /* Presence calls this whenever what the people panels show would change (S5 review: they were
     snapshots). The rows are brought up to date IN PLACE — a whole redraw would replace the button under
     a finger that is half-way through tapping it. Only a guest's list changing membership is redrawn:
     that list IS presence's, whereas the owner's comes from the member table, which the join and leave
     paths already redraw. */
  U.onPeople = function () {
    U.friendsBar();                                  // queue 945: the Friends bar's faces and count follow the room
    const root = panelRoot();
    if (!root) return;
    const s = C.session;
    if (!s) return;
    const list = (C.presence && C.presence.people) ? C.presence.people() : [];
    const byMid = Object.create(null);
    list.forEach(function (pz) { byMid[pz.mid] = pz; });
    const rows = Array.prototype.slice.call(root.querySelectorAll('.cs-person[data-mid]'));
    if (!s.isOwner) {
      const shown = rows.map(function (r) { return r.getAttribute('data-mid'); }).join();
      if (shown !== list.map(function (pz) { return pz.mid; }).join()) { drawGuestPanel(s, root === card ? undefined : root); return; }
    }
    rows.forEach(function (li) {
      const pz = byMid[li.getAttribute('data-mid')];
      if (!pz) return;
      const role = li.getAttribute('data-role');
      const line = li.querySelector('.cs-prole');
      const t = statusLine(role, pz);
      if (line && line.textContent !== t) line.textContent = t;
      li.classList.toggle('cs-away', pz.st !== 'here');
      const dot = li.querySelector('.cs-dot');
      if (dot) dot.style.background = dotColor(pz, null);
      const f = li.querySelector('.cs-follow');
      if (f) { followBtn(f, pz); f.classList.toggle('hidden', pz.st === 'off'); }
    });
  };

  /* The guest's own view of the same card (§19.1 "Guest panel"). */
  function drawGuestPanel(s, host) {
    const c = host ? mountHost(host) : openCard('collab-share', { label: 'This shared project' });
    const head = el('div', 'cs-head');
    head.appendChild(el('h2', 'fm-ask-title', 'Shared with you'));
    if (host) { head.classList.add('cs-head-q'); head.appendChild(helpButton(host)); }   // #1255: the card's "?" for a friend too, as #1243 ST8 gave the owner's
    head.appendChild(el('div', 'cs-state', s.ended ? (C.watchOnly && C.watchOnly(s.gpid) ? 'Ended: it was shared with you to watch only, so no copy is kept' : 'Ended: your copy stays on this device')
      : s.online === false ? 'Offline: the live link dropped; your changes are kept here' : 'Live'));
    /* #967: an ended copy is nobody's room — "You're an Editor" under "Ended" was a contradiction. */
    /* #967 B4 (J5-9): the role, and what it means. */
    /* B4/B5 review: not the menu's "can only watch" here — the line under it says a Viewer can play it and export it too. */
    if (!s.ended) head.appendChild(el('div', 'collab-sub cs-myrole', 'You’re ' + roleWords(s.role)));
    c.appendChild(head);
    const body = el('div', 'cs-body');
    c.appendChild(body);
    const rs = s.roomSettings || {};
    const ro = !s.ended && (s.role === 'viewer' || s.role === 'commenter');
    /* S7: what the role means, in words — and D11's export switch, said where the person will look for it. */
    if (ro && rs.roExport === false) body.appendChild(el('div', 'collab-sub cs-rolehint', 'Exporting is turned off here'));
    /* S5 (§19.1 "Guest panel"): who else is in, read-only, each with Follow. The names come from the
       host's roster via presence, so this is the same list the owner sees, in the same colours. */
    if (C.presence && C.presence.people) {
      const list = el('ul', 'cs-people');
      C.presence.people().forEach(function (pz) {
        const li = personRow(pz.name, pz.color, pz.role === 'owner' ? 'owner' : pz.role, null, null, pz);
        li.setAttribute('data-mid', pz.mid);
        /* The button reads the state when it is PRESSED, not when it was drawn: the row is kept up to
           date in place (U.onPeople), so what it was drawn with may be minutes old. */
        const f = btn('cs-role cs-follow', '', function () {
          if (C.presence.following() === pz.mid) { C.presence.unfollow(); U.onPeople(); }
          else startFollow(pz.mid, pz.name);
        });
        followBtn(f, pz);
        f.classList.toggle('hidden', pz.st === 'off');   // #967: nobody to follow while they are offline
        li.appendChild(f);
        list.appendChild(li);
      });
      if (list.children.length) {
        body.appendChild(list);
        /* (#1255 (24 Nov, his words on this card: "as clean and simple as possible, with no explanations at all… a question mark that takes you to the tutorial page that explains it all there"): the line that said what Watch along does stood here (#967 J5-9). The owner's menu entry still reads
           "Watch along — your screen follows theirs", the banner says whom he is watching, and lesson 17 says the rest.) */
      }
    }
    /* S7 (§17.1): the comments, from the guest's side too. */
    if (C.comments && C.comments.installed && C.comments.installed()) body.appendChild(commentsRow());
    /* S7 (§16.1 "See link and code: Editor only if editorsInvite"): the LINK, and only the link.
       📐 NOT THE SHORT CODE. The owner listens on the code's topic only while the code is FRESH — half an
       hour after it was last on HIS screen (S6 review, CODE_TTL) — and he cannot know when an Editor's
       screen shows it, so a code shown here could be one nobody is listening for any more, and the person
       it was read to would wait on a dead door. The link never lapses. */
    if (!s.ended && s.role === 'editor' && rs.editorsInvite && typeof rs.link === 'string') {
      const box = el('div', 'cs-invite cs-guestinvite');
      box._veilKey = veilKeyOf(rs.link, '');   // #972: the QR of the link starts frosted, as the owner's does
      box.appendChild(el('div', 'cs-rowlabel', 'Invite someone'));
      const row = el('div', 'cs-linkrow');
      const gl = btn('cs-copylink accent', 'Copy link', function () { copyPlain(rs.link, 'Link copied', gl); });
      row.appendChild(gl);
      if (navigator.share) {
        row.appendChild(btn('cs-sharelink', 'Share…', function () {
          try { navigator.share({ title: 'Join “' + projectName() + '” in FreeMotion', url: rs.link }).catch(function () {}); } catch (e) {}
        }));
      }
      const qrBtn = btn('cs-qrbtn', 'QR', function () { toggleQr(box, rs.link, qrBtn); });
      qrBtn.setAttribute('aria-pressed', 'false');
      qrBtn.setAttribute('aria-label', 'Show a QR code of the link');
      row.appendChild(qrBtn);
      box.appendChild(row);
      /* Only when it is true (S7 review): with the link set to "Let them in" nobody is asked. */
      box.appendChild(el('div', 'cs-relay', rs.ask === false
        ? 'They get straight in, as ' + (rs.linkRole === 'viewer' ? 'a Viewer' : rs.linkRole === 'commenter' ? 'a Commenter' : 'an Editor') + '.'
        : (s.hostName || 'The owner') + ' says yes to each person'));
      body.appendChild(box);
    }
    c.appendChild(offRow(host));   // #967 batch 2: the switch that stays; what turning it off does to a friend's copy is asked before it is done
    const foot = el('div', 'cs-foot');
    foot.appendChild(btn('cs-stop', 'Leave', function () {
      /* #1091: a watch-only copy is not theirs to keep — its Leave says so and deletes it (leaveWatching). */
      if (C.watchOnly && C.watchOnly(s.gpid)) { leaveWatching(s.gpid || currentPid(), host); return; }
      /* ⚠️ IT SAID "or delete it from this device" AND HAD NO DELETE BUTTON (queue 921 S3 review).
         `FM.ask` builds exactly two buttons, and `C.leave({keep:false})` — the delete branch — has no
         caller anywhere in the app. Offering a choice the dialog cannot express is worse than not
         offering it, so the sentence now describes what the two buttons do. §12.3's [Delete] arrives
         with the third-button ask, not before it. */
      /* S8 review: clips still on their way are blank in the copy he keeps — said before he goes, not after. */
      const pend = C.media && C.media.pending ? C.media.pending(s) : null;
      const blank = pend ? (pend.n || 0) + (pend.skipped || 0) : 0;
      /* #967 B4 (J5-10c): the answer to "Leave?" is Leave — "Keep my own copy" read like a different choice. */
      FM.ask({ title: 'Leave this project?', message: 'You stop getting their changes. Your copy stays on this device. You can delete it from Home if you want.'
        + (blank ? ' ' + (blank === 1 ? '1 clip has' : blank + ' clips have') + ' not arrived yet and will be blank in your copy.' : ''), ok: LEAVE_KEEP, cancel: 'Cancel' })
        .then(function (yes) {
          if (!yes) return;
          if (host) closeAny(); else closeCard();
          return leaveKeeping(s);
        });
    }));
    foot.appendChild(btn('cs-done accent', 'Done', function () { if (host) closeAny(); else closeCard(); }));
    c.appendChild(foot);
    return c;
  }

  /* ⚠️ S8 review: LEAVE SAYS WHAT HAPPENED, AND LOOKS FOR ROOM FIRST. It used to fire `C.leave` and forget it: a
     copy that failed on a full phone (keeping the copy writes every clip a second time) said nothing, left the
     session stopped and the project still linked — and the next open reconnected him. A copy that worked said
     nothing either, while seconds of media were copied under the screen. So: the room is checked BEFORE the
     session is let go (§12.3 step 1) — if the clips will not fit twice, he chooses between deleting the copy
     and staying in; the copy runs under a "Leaving…" line; and the result is said either way. */
  /* B4/B5 review: the answer to "Leave?" (J5-10c), held together inside its brackets — on a 151 px button at 390 it broke as
     "Leave (keep my / copy)". Now it breaks before the bracket, if it has to break at all. */
  const LEAVE_KEEP = 'Leave (keep\u00a0my\u00a0copy)';
  function leaveKeeping(s) {
    const gpid = s && s.gpid;
    const who = hostNameOf(s);                 // read before the copy stops being theirs
    return copyRoom(gpid).then(function (fits) {
      if (fits === false) {
        return FM.ask({ title: 'Not enough room to keep a copy', danger: true, ok: 'Delete it instead', cancel: 'Stay',
          message: 'Keeping this project as your own copies every clip in it, and this device does not have room for that. You can leave and delete the copy, or stay in the project.' })
          .then(function (del) {
            if (!del) return null;
            return C.leave({ keep: false }).then(function () { U.syncBanner(); if (FM.toast) FM.toast('You left. The copy was deleted from this device', 2600); return null; });
          });
      }
      if (FM.toast) FM.toast('Leaving… copying your clips', 0);
      return carryUnread(C.leave({ keep: true })).then(function (nid) { return nid; }, function () { return null; }).then(function (nid) {
        U.syncBanner();
        /* #967: one sentence for every way out — Leave, the Labs switch, opening another project. */
        if (nid) { if (FM.toast) FM.toast('You left ' + who + '’s project. Your copy is kept', 2600); return nid; }
        if (FM.hideToast) FM.hideToast();
        FM.ask({ title: 'Your copy could not be made your own', ok: 'OK', single: true,
          message: 'You have left, but this device could not finish copying the project. It may be full. The copy stays as it is and will not reconnect; free some space and open it to try again, or delete it from Home.' });
        return null;
      });
    });
  }
  /* #1091 (decided 11 Oct: make “Viewer: can only watch” TRUE): THE LEAVE OF A WATCH-ONLY COPY. It was shared to watch
     with exporting off, so there is no copy to keep — leaving deletes it and its clips from this device, and the card says
     so BEFORE the tap. Live, through C.leave (which also collects the room's half-arrived parts); with no session, the
     same delete from the copy's card. Resolves true when it went ahead. */
  function leaveWatching(pid, host) {
    const s = C.session;
    const live = !!(s && !s.isOwner && s.gpid === pid);
    const who = live ? hostNameOf(s) : hostNameFor(pid);
    return Promise.resolve(FM.ask({ title: 'Leave this project?', danger: true, ok: 'Leave and delete', cancel: 'Cancel',
      message: who + ' shared this with you to watch only, so no copy is kept. Leaving deletes it and its clips from this device.' }))
      .then(function (yes) {
        if (!yes) return false;
        if (host) closeAny(); else closeCard();
        if (recon && recon.gpid === pid) stopRecon();
        const card = cardOf(pid);
        if (!live) joinBusy++;
        const job = live ? C.leave({ keep: false }) : C.dropCopy(pid, card && card.collab && card.collab.sid);
        return Promise.resolve(job).then(function () { return true; }, function () { return false; }).then(function (ok) {
          if (!live) joinBusy = Math.max(0, joinBusy - 1);
          U.syncBanner();
          if (ok && FM.toast) FM.toast('You left. The copy was deleted from this device', 2600);
          return ok;
        });
      });
  }
  /* B4/B5 review: the copy Leave keeps has a NEW project id, which the comments count reads as another project — a comment
     he was told about and never opened was zeroed. What he has not read yet goes across with the copy (collab-comments.js). */
  function carryUnread(job) {
    const n = C.comments && C.comments.unread ? C.comments.unread() : 0;
    if (!n) return job;
    return Promise.resolve(job).then(function (nid) {
      if (nid && C.comments.carryUnread) { try { C.comments.carryUnread(nid, n); } catch (e) {} }
      return nid;
    });
  }
  /* Is there room for a second copy of every clip in this project? true / false, or null when the browser will
     not say (then the copy is simply tried, and its own rollback answers). */
  function copyRoom(gpid) {
    let need = 0;
    try {
      ((FM.scene && FM.scene.layers) || []).forEach(function (l) {
        const r = l && FM.media.get(l.id);
        if (r && r.file && r.file.size) need += r.file.size;
      });
    } catch (e) {}
    if (!need || !navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
    return navigator.storage.estimate().then(function (q) {
      if (!q || typeof q.quota !== 'number') return null;
      let free = Math.max(0, q.quota - (q.usage || 0));
      if (U._freeOverride != null) free = U._freeOverride;      // suite seam: a full device on demand, as media's
      return need <= free;
    }, function () { return null; });
  }
  U._freeOverride = null;

  /* A shared copy that has no session right now — reopened, and finding its owner, or with nothing to
     find it through (S6 review). The same card a guest gets, saying what is true, and a Leave that works
     without a session: the copy becomes his own, exactly as Leave does in a session. */
  /* Release 2.6 (DESIGN §3.11, the `offline` row): THE LEAVE ROUTE OF A LINKED COPY, one function. The Friends card's Leave and Simple's "Make it my own"
     both call it, so a copy whose owner closed the app, paused or never came back (gated for good otherwise) has a way out that is the same
     confirm, the same `ended: 'left'` mark BEFORE the copy is made (a copy that cannot be finished, a full device, is still never dialled
     again), the same `detachLinked`, and the same two sentences. `onConfirm` runs once the person has said yes (the card closes then).
     Resolves true when it went ahead, false when they said no. */
  U.leaveKeep = function (pid, onConfirm) {
    pid = pid || currentPid();
    const s = C.session;
    return FM.ask({ title: 'Leave this project?', message: 'You stop getting their changes. Your copy stays on this device as a project of your own.', ok: LEAVE_KEEP, cancel: 'Cancel' })
      .then(function (yes) {
        if (!yes) return false;
        if (onConfirm) { try { onConfirm(); } catch (e) {} }
        if (s && !s.isOwner && C.active && pid === currentPid()) { leaveKeeping(s); return true; }   // a live session: the full route (room check, "Leaving…")
        if (recon && recon.gpid === pid) stopRecon();
        if (!FM.projects || !FM.projects.detachLinked) return true;
        try { if (FM.projects.patchCollab) FM.projects.patchCollab(pid, { ended: 'left' }); } catch (e) {}
        joinBusy++;
        carryUnread(FM.projects.detachLinked(pid)).then(function (nid) { return nid; }, function () { return null; }).then(function (nid) {
          joinBusy = Math.max(0, joinBusy - 1); U.syncBanner();
          if (nid) { if (FM.toast) FM.toast('You left — this is now your own copy', 2600); return; }
          FM.ask({ title: 'Your copy could not be made your own', ok: 'OK', single: true,
            message: 'This device could not finish copying the project — it may be full. The copy stays as it is and will not reconnect; free some space and open it to try again, or delete it from Home.' });
        });
        return true;
      });
  };
  function drawLinkedPanel(pc, host) {
    const pid = pc.id;
    const who = hostNameFor(pid);
    const c = host ? mountHost(host) : openCard('collab-share', { label: 'This shared project' });
    c.appendChild(el('h2', 'fm-ask-title', 'Shared with you'));
    const looking = recon && !recon.stopped && recon.gpid === pid;
    /* ⚠️ S8 review: "SENT WHEN YOU'RE BACK IN TOUCH" IS ONLY TRUE OF A COPY THAT CAN GET BACK IN TOUCH. One that
       joined with a connection code was given no member token (there was no room to find), so it never
       reconnects — and a new code comes in through "Keep mine, join fresh / Replace my copy", neither of
       which sends anything kept here. It says what is true instead. */
    const findable = !!reconTarget(pc);
    const ended = pc.collab && pc.collab.ended;
    c.appendChild(el('div', 'cs-state', ended ? (ended === 'left' ? 'Not connected: you left this project'
        : ended === 'removed' ? 'Not connected: ' + who + ' removed you from this project' : 'Not connected: ' + who + ' stopped sharing')
      : looking ? 'Reconnecting to ' + who + '…'
      : !findable ? 'Not connected: this copy joined with a swap code, so it can’t find ' + who + ' by itself'
      : C.signal.codesOnly() ? 'Not connected: Swap codes only is on, so this copy can’t find ' + who + ' by itself'
        : 'Not connected: ' + who + '’s device isn’t reachable right now'));
    c.appendChild(el('div', 'collab-sub', ended
      ? 'This copy could not be made your own yet. The device may be full. It will not reconnect; Leave tries again.'
      : findable ? 'Your changes are kept here'
        : 'Your changes are kept here. Ask ' + who + ' for a new link or swap code'));
    if (hasComments()) c.appendChild(commentsRow());   // #967 B5 (J4-5): the comments on a shared copy are still readable here
    c.appendChild(offRow(host));   // #967 batch 2: the switch that stays, on a shared copy too
    const foot = el('div', 'cs-foot');
    foot.appendChild(btn('cs-stop', 'Leave', function () {
      if (C.watchOnly && C.watchOnly(pid)) { leaveWatching(pid, host); return; }   // #1091: nothing to keep — Leave deletes it
      U.leaveKeep(pid, function () { if (host) closeAny(); else closeCard(); });
    }));
    foot.appendChild(btn('cs-done accent', 'Done', function () { if (host) closeAny(); else closeCard(); }));
    c.appendChild(foot);
    return c;
  }

  /* ═══ 3. THE JOIN SHEET (§19.2) ═══════════════════════════════════════════════════════════════ */

  /* #967: the owner's way to a connection code, as the controls on a phone actually read. #1243 G9 removed the round person+
     this used to name, so it names the cog's Friends, the door that is left at every width. */
  const CODE_DOOR = 'the cog → Friends → Start sharing → Swap codes';
  const STEPS = ['Reading the swap code…', 'Connecting…', 'Checking the swap code…',
    'Waiting for them to let you in…', 'Downloading the project…'];
  let joinLink = null;             // the RtcLink a join in flight is using

  U.join = function () {
    if (!U.labsOn()) return Promise.resolve(null);
    if (hj3On()) return Promise.resolve(drawJoinHJ3());   // #1255 HJ3: one sheet, the name and colour folded into it the first time
    return U.profile().then(function (p) {
      if (!p) return null;
      return drawJoin(p);
    });
  };

  function drawJoin(profile, opts) {
    const jo = opts || {};
    const c = openCard('collab-join', { label: 'Join a friend’s project' });
    /* ⚠️ CLOSING THE SHEET REALLY DOES CANCEL. Without this, tapping the scrim halfway through a join
       leaves an RTCPeerConnection gathering and a handshake waiting on a card nobody can see — and if it
       then succeeded it would open a project he had just backed out of. S6: the relay join too — its
       rendezvous, its retry timer and the attempt in flight. */
    c._onclose = function () {
      /* S8: the camera light goes off with the sheet, whatever state the scanner was in. */
      if (c._scan) { try { c._scan.stop(); } catch (e) {} c._scan = null; }
      if (joinLink) { try { joinLink.close(); } catch (e) {} joinLink = null; }
      if (joinFlow && joinFlow.cancel) joinFlow.cancel();
      /* §12.4: a pending invite is spent "on use" — joined (the join clears it before this runs). #967: looked at and
         put away is NOT use — Cancel keeps it for its day, and says how to come back to it. */
      if (jo.fromPending && !c._joined) putAwayPendingJoin();
    };
    c.appendChild(el('h2', 'fm-ask-title', 'Join a friend’s project'));
    const jb = bodyOf(c);
    /* S8 review: a browser that has no way to read a QR code — Safari on the iPhone, until jsQR's hash is
       pinned — gets no [Scan QR] (a control that can only ever refuse) and is told what does work. */
    const canScan = !C.signal.codesOnly() && !!(C.qr && C.qr.reader && (!C.qr.canRead || C.qr.canRead()));
    /* The field says what goes in it. With Swap codes only on, that is said, and why a link is refused stands under the field when he tries one */
    jb.appendChild(el('div', 'collab-sub', C.signal.codesOnly()
      ? 'Swap codes only is on'
      : ''
        + (canScan ? '' : ' To use their QR code, point your camera app at it.')));
    if (!jb.lastChild.textContent) jb.lastChild.remove();   // nothing to say, no line
    const fieldRow = el('div', 'cj-fieldrow');
    const input = el('input', 'fm-ask-input cj-code');
    input.type = 'text';
    input.spellcheck = false;
    input.autocapitalize = 'characters';
    input.placeholder = C.signal.codesOnly() ? 'Paste a swap code' : 'Link, short or swap code';   // B4/B5 review: all three by name, and it fits a 380 field
    input.setAttribute('aria-label', C.signal.codesOnly() ? 'Paste a swap code' : 'Link, short code or swap code');
    if (jo.prefill) input.value = jo.prefill;
    fieldRow.appendChild(input);
    fieldRow.appendChild(btn('cj-paste', 'Paste', function () {
      /* Inside the tap, like §19.1's Copy — a clipboard read after an await is refused. */
      try {
        navigator.clipboard.readText().then(function (t) { input.value = t; }, function () {
          status.textContent = 'Paste it into the box yourself. This browser will not hand it over.';   // S8 review: in the sheet, not under it
          try { input.focus(); } catch (e) {}
        });
      } catch (e) { status.textContent = 'Paste it into the box yourself.'; }
    }));
    /* S8 (§19.2): [Scan QR] — the camera reads the code on the other person's screen straight into the field.
       Not under Codes only: the only QR this app draws is an invite LINK, and a link cannot connect there. */
    let scan = null;
    if (canScan) {
      const sb = btn('cj-scan', null, function () { if (scan) { scan.stop(); scan = null; return; } scan = openScanner(c, input, status, go, sb, function () { scan = null; }); });
      sb.setAttribute('aria-label', 'Scan a QR code');
      sb.title = 'Scan a QR code';
      sb.appendChild(scanIcon());
      fieldRow.appendChild(sb);
    }
    jb.appendChild(fieldRow);
    /* 📐 ONE LINE THAT REPLACES ITSELF, picked over a five-step checklist (the second drawn option,
       kept as join-stacked-*.png). Listing all five up front answers "how long will this take" and
       costs something worse: it presents five things that have not happened as a set of instructions,
       on the one screen where the person is already being asked to do something unfamiliar. */
    const status = el('div', 'cj-status');
    jb.appendChild(status);
    const back = el('div', 'cj-back hidden');
    const backCode = el('div', 'cs-code');
    /* #967: nobody can read a 180-character code aloud (the comment on the Share panel's code row already banned
       "read out" for it) — it is copied and sent, and the owner pastes it in their Step 2. */
    back.appendChild(el('div', 'cs-steplabel', 'Now copy this swap code and send it back to them. They paste it in Step 2'));
    back.appendChild(backCode);
    back.appendChild(codeRow(btn('cs-copy', 'Copy swap code', function () { copyText(backCode.textContent); }), function () { return backCode.textContent; }));
    jb.appendChild(back);
    /* §14.6's short authentication string. It is HIS half of the check the owner is making: the key
       rode inside the code, so only the two people can tell a relay from a friend. */
    const sasBox = el('div', 'cj-sas hidden');
    jb.appendChild(sasBox);
    const acts = el('div', 'fm-ask-actions');
    acts.appendChild(btn('fm-ask-cancel', 'Cancel', function () { closeCard(); }));
    const go = btn('fm-ask-ok accent cj-go', 'Join', function () {
      go.disabled = true;
      joinAny(input.value, profile, status, back, backCode, go, sasBox);
    });
    acts.appendChild(go);
    c.appendChild(acts);
    /* ⚠️ AN INVITE IN THE ADDRESS BAR IS NOT A TAP (S6 review). It used to start joining by itself —
       "tapping the link WAS the request" — but any page can send the browser to a `#j=` address, and then
       this device told a stranger's room its name, colour and profile key and took their project, with
       nobody having touched anything in FreeMotion. So the sheet is filled in and waits for ONE tap. */
    if (jo.prefill && jo.fromPending) {
      status.textContent = 'Tap Join to connect to this project.';
      try { go.focus(); } catch (e) {}
    } else input.focus();
    return c;
  }

  /* ═══ #1255 HJ3 · JOIN A FRIEND'S PROJECT AS ONE SHEET, IN THE NEW LOOK ("go with HJ3.", 24 Nov about 12:30) ══════════════════════
     The Join sheet drawJoin draws, laid out as home2/HJ3-dark-phone and HJ-REC-{light-phone,dark-desk,light-desk}. The first time (no name
     and colour yet) the "What should others see?" step folds INTO it, so joining is one sheet, not two: the field with Paste and Scan,
     then the name beside its picture and the eight colours, then Join. On a phone a sheet from the bottom sitting on the keyboard, Cancel
     and the title in its head and Join full width under it all; on a computer a 520 px panel hung from the profile button on its
     pointer, the name and the colours on one row, Cancel and Join at its foot. Join's own tap checks the name and colour (the profile
     prompt's two lines) and saves them into the same object drawJoin hands to the join, so the join itself is untouched. Only while the
     look is on, over Home or the Full editor (hj3On); in the Simple editor, and with the look off, today's two steps exactly. The name
     is his own text, an input's value; the colour goes through the palette. Rules: tools/look/layout/share.css. */
  function hj3On() {
    return !!(FM.newLook && FM.newLook.on && FM.newLook.on()) && (!!(FM.home && FM.home.isOpen && FM.home.isOpen()) || shrOn());
  }
  U._hj3On = hj3On;   // suite seam
  function drawJoinHJ3(opts) {
    const have = U.getProfile();
    const who = have || {};                      // the first time it is filled by Join's tap, before drawJoin's own handler reads it
    const c = drawJoin(who, opts);
    c._hj3Who = who;                             // suite seam: what the join will be handed
    let phone = shrPhone(), sws = null;
    c.classList.add('cj-hj3');
    const title = c.querySelector(':scope > .fm-ask-title'), body = c.querySelector(':scope > .cj-body'), acts = c.querySelector(':scope > .fm-ask-actions');
    const cancel = acts && acts.querySelector('.fm-ask-cancel'), go = acts && acts.querySelector('.cj-go');
    if (!title || !body || !acts || !cancel || !go) return c;
    const head = el('div', 'cj-head');
    c.insertBefore(head, title);
    const frame = function () {   // a phone's sheet: Cancel in the head and the colours under the name; a computer's panel: Cancel at the foot and the colours beside it
      c.classList.toggle('cj-sheet', phone); c.classList.toggle('cj-pnl', !phone);
      c.querySelectorAll(':scope > .cj-grab, :scope > .cj-ptr, :scope > .cj-head > .cj-gap').forEach(function (k) { k.parentNode.removeChild(k); });
      const top = phone ? el('span', 'cj-grab') : shrPtr('cj-ptr');
      top.setAttribute('aria-hidden', 'true');
      c.insertBefore(top, head);
      if (phone) head.appendChild(cancel); else acts.insertBefore(cancel, acts.firstChild);
      head.appendChild(title);
      if (phone) head.appendChild(el('span', 'cj-gap'));
      const who = sws && sws.parentNode && c.querySelector('.cj-fold > .cj-who');
      if (who) { if (phone) who.parentNode.insertBefore(sws, who.nextSibling); else who.appendChild(sws); }
    };
    frame();
    /* HN: the line that said what to type goes (the field says it); with Swap codes only on, the state it reports stays */
    const sub = body.querySelector(':scope > .collab-sub');
    if (sub && !C.signal.codesOnly()) sub.parentNode.removeChild(sub);
    const paste = body.querySelector('.cj-paste');
    if (paste) paste.insertBefore(shrSvg(SHR_IC.paste), paste.firstChild);
    if (!have) {
      const fold = el('div', 'cj-fold');
      fold.appendChild(el('div', 'cj-foldt', 'What should others see?'));
      const row = el('div', 'cj-who');
      const av = el('span', 'cj-av');
      av.setAttribute('aria-hidden', 'true');
      av.appendChild(shrSvg(SHR_IC.person));
      row.appendChild(av);
      const name = el('input', 'fm-ask-input cj-name');
      name.type = 'text';
      name.maxLength = (C.LIMITS && C.LIMITS.NAME) || 32;
      name.placeholder = 'Your name';
      name.autocomplete = 'off';
      name.setAttribute('aria-label', 'Your name');
      name.setAttribute('enterkeyhint', 'go');
      row.appendChild(name);
      let picked = suggestColor();
      av.style.background = picked;
      sws = el('div', 'collab-swatches cj-sws');
      sws.setAttribute('role', 'group');
      sws.setAttribute('aria-label', 'Your colour');
      PALETTE.forEach(function (hex) {
        const s = btn('collab-swatch cj-sw' + (hex === picked ? ' on' : ''), '', function () {
          picked = hex;
          av.style.background = hex;
          sws.querySelectorAll('.cj-sw').forEach(function (x) { const on = x === s; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        });
        s.style.background = hex;
        s.setAttribute('aria-label', 'Colour ' + hex);
        s.setAttribute('aria-pressed', hex === picked ? 'true' : 'false');
        sws.appendChild(s);
      });
      fold.appendChild(row);
      if (phone) fold.appendChild(sws); else row.appendChild(sws);
      const err = el('div', 'collab-err cj-err hidden');
      fold.appendChild(err);
      body.insertBefore(fold, body.querySelector(':scope > .cj-status'));
      /* on the card, while the tap goes down to Join: ahead of drawJoin's own handler in every browser */
      c.addEventListener('click', function (e) {
        if (!(e.target === go || go.contains(e.target)) || go.disabled || !fold.isConnected) return;
        const p = U.setProfile(name.value, picked);
        if (!p) {
          e.stopPropagation();
          e.preventDefault();
          err.textContent = cleanName(name.value) ? 'Pick one of the colours.' : 'Type a name so people know who you are.';
          err.classList.remove('hidden');
          try { name.focus(); } catch (x) {}
          return;
        }
        err.classList.add('hidden');
        Object.assign(who, p);
      }, true);
      name.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        go.click();
      });
      /* an invite he was sent is already in the field: what is left to fill in first is his name */
      if (opts && opts.prefill && opts.fromPending) { try { name.focus(); } catch (x) {} }
    }
    let put = hj3Place(c, phone);
    /* the window taken across 700 px while it is up, as Share live above: the same card in the other frame, what he has typed in it */
    const still = shrTurn(function () {
      if (phone === shrPhone()) return;
      put(); phone = !phone;
      c.classList.remove('cj-up', 'cj-mid');
      ['--cj-x', '--cj-y', '--cj-ox', '--cj-kb', 'max-height'].forEach(function (p) { c.style.removeProperty(p); });
      frame(); put = hj3Place(c, phone);
    });
    const was = c._onclose;
    c._onclose = function () { still(); put(); if (was) was(); };
    return c;
  }
  /* a phone's sheet sits on the keyboard (--cj-kb, as HR3's does); a computer's panel hangs 9 px under the profile button on its pointer,
     its right edge 30 px past the button's middle as the board draws it, or above it where only that fits, or in the middle when the
     button is not on screen (the cog's Got an invite? inside the editor) */
  function hj3Place(c, phone) {
    const off = [];
    if (phone) {
      const vv = window.visualViewport;
      if (vv) {
        const lift = function () { c.style.setProperty('--cj-kb', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px'); };
        vv.addEventListener('resize', lift); vv.addEventListener('scroll', lift); lift();
        off.push(function () { vv.removeEventListener('resize', lift); vv.removeEventListener('scroll', lift); });
      }
    } else {
      /* the profile button on Home; not when Settings is over it (its Join row), where the panel sits in the middle */
      const from = (FM.home && FM.home.isOpen && FM.home.isOpen() && !(FM.settings && FM.settings.isOpen && FM.settings.isOpen())) ? document.getElementById('hm-profile-btn') : null;
      const hang = function () {
        const r = shrShown(from) ? from.getBoundingClientRect() : null;
        c.style.maxHeight = '';
        const w = c.offsetWidth, h = c.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
        c.classList.remove('cj-up', 'cj-mid');
        let x, y, room, ox = w / 2;
        if (!r) { room = vh - 24; x = Math.max(12, Math.round((vw - w) / 2)); y = Math.max(12, Math.round((vh - Math.min(h, room)) / 2)); c.classList.add('cj-mid'); }
        else {
          /* below the button where it fits, above it where only that fits; where neither holds it, the roomier side, scrolling inside */
          const cx = r.left + r.width / 2, below = vh - r.bottom - 21, above = r.top - 21;
          const up = h > below && above > below;
          room = up ? above : below;
          x = Math.round(Math.min(Math.max(12, cx + 30 - w), vw - w - 12));
          y = Math.round(up ? r.top - 9 - Math.min(h, Math.max(160, room)) : r.bottom + 9);
          ox = Math.min(Math.max(20, cx - x), w - 20);
          if (up) c.classList.add('cj-up');
        }
        c.style.setProperty('--cj-x', x + 'px');
        c.style.setProperty('--cj-y', y + 'px');
        c.style.setProperty('--cj-ox', Math.round(ox) + 'px');
        c.style.maxHeight = Math.max(160, room) + 'px';
      };
      hang();
      window.addEventListener('resize', hang);
      const ro = (typeof ResizeObserver !== 'undefined') ? new ResizeObserver(function () { hang(); }) : null;
      if (ro) ro.observe(c);
      off.push(function () { window.removeEventListener('resize', hang); if (ro) ro.disconnect(); });
    }
    return function () { off.splice(0).forEach(function (f) { try { f(); } catch (e) {} }); };
  }

  /* ═══ S8 · THE QR SCANNER (§19.2 [Scan QR]) ═══════════════════════════════════════════════════════════
   * The back camera in a box under the field, read a few times a second by `C.qr.reader()` — the browser's
   * BarcodeDetector where there is one, jsQR from the CDN (loaded at THIS tap and never before) where there is
   * not. What it finds goes INTO THE FIELD and waits for Join, exactly like a pending link (S6 review: an
   * invite that arrives by itself is not a tap — anybody can hold up a QR code). A code that is not an invite
   * says so and keeps looking. The camera stops the moment it finds one, on [Scan QR] again, on Cancel and on
   * the sheet closing — a light left on is the one thing a camera feature must never do.
   * `U._camera` is the seam the suite uses to stand in for a lens (a canvas stream showing the app's own code). */
  U._camera = function () {
    const md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') return Promise.reject({ why: 'no-camera' });
    return md.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  };
  function scanIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const sv = document.createElementNS(ns, 'svg');
    sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('width', '22'); sv.setAttribute('height', '22'); sv.setAttribute('aria-hidden', 'true');
    ['M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9', 'M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9', 'M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15', 'M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15', 'M7 12h10'].forEach(function (d) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor');
      p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round');
      sv.appendChild(p);
    });
    return sv;
  }
  function openScanner(card, input, status, go, button, onEnd) {
    const box = el('div', 'cj-scanner');
    const vid = el('video', 'cj-scanvid');
    vid.setAttribute('playsinline', ''); vid.muted = true; vid.autoplay = true;
    vid.setAttribute('aria-label', 'Camera view');
    const frame = el('div', 'cj-scanframe');
    box.appendChild(vid); box.appendChild(frame);
    const line = el('div', 'cj-scanline', 'Starting the camera…');
    box.appendChild(line);
    const row = card.querySelector('.cj-fieldrow');
    if (row && row.parentNode) row.parentNode.insertBefore(box, row.nextSibling); else card.appendChild(box);
    button.classList.add('on');
    button.setAttribute('aria-pressed', 'true');
    let stream = null, timer = null, stopped = false, reader = null, lastWrong = 0;
    const api = {
      stop: function () {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        if (stream) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }
        try { vid.srcObject = null; } catch (e) {}
        if (box.parentNode) box.parentNode.removeChild(box);
        button.classList.remove('on');
        button.setAttribute('aria-pressed', 'false');
        if (card._scan === api) card._scan = null;
        if (onEnd) onEnd();
      },
      _stream: function () { return stream; }, _reader: function () { return reader; }
    };
    card._scan = api;
    function fail(text) {
      api.stop();
      status.textContent = text;
    }
    function tick() {
      if (stopped) return;
      Promise.resolve(vid.readyState >= 2 ? reader.read(vid) : null).then(function (text) {
        if (stopped) return;
        if (text != null) {
          const k = C.signal.classify(text);
          if (k && (k.kind === 'link' || k.kind === 'code')) {
            input.value = String(text).trim();
            api.stop();
            status.textContent = 'Found an invite: tap Join to connect.';
            go.disabled = false;
            try { go.focus(); } catch (e) {}
            return;
          }
          const t = Date.now();
          if (t - lastWrong > 2500) { lastWrong = t; line.textContent = 'That QR code isn’t a FreeMotion invite. Keep looking.'; }
        }
        timer = setTimeout(tick, 220);
      });
    }
    /* The READER first, then the camera: a browser that cannot read a code is never asked for the camera (no
       permission prompt for nothing), and a camera is never started that a failed reader would then leave on —
       which is what the first version did (S8 security pass: the stream had arrived, the reader had not, and the
       error path had no stream to stop). */
    C.qr.reader().then(function (r) {
      if (stopped) return null;
      reader = r;
      line.textContent = 'Starting the camera…';
      return U._camera();
    }).then(function (st) {
      if (!st) return;
      if (stopped) { try { st.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
      stream = st;
      vid.srcObject = stream;
      const pl = vid.play && vid.play();
      if (pl && pl.catch) pl.catch(function () {});
      line.textContent = 'Point the camera at the QR code on their screen.';
      tick();
    }, function (e) {
      if (stopped) return;
      const why = e && (e.why || e.name);
      if (why === 'NotAllowedError' || why === 'SecurityError') fail('The camera is turned off for FreeMotion: allow it in your browser’s settings, or paste the link instead.');
      else if (why === 'no-camera' || why === 'NotFoundError' || why === 'OverconstrainedError') fail('This device has no camera FreeMotion can use. Paste the link instead.');
      else if (e instanceof Error && /not pinned/.test(e.message)) fail('This browser can’t read QR codes here yet. Open the link with your camera app, or paste it instead.');
      else if (e instanceof Error && /jsQR/.test(e.message)) fail('The QR reader could not be downloaded. Check the connection, or paste the link instead.');
      else fail('The camera could not start. Paste the link instead.');
    });
    return api;
  }

  /* ═══ S8 · SETTINGS → LABS → "TEST CONNECTION" (§25.5, §22) ═══════════════════════════════════════════
   * Three questions, each answered in a sentence a person can act on, and the numbers behind them written into
   * a report he can copy (§25.5: candidate types, SDP size, maxMessageSize and throughput):
   *   · Can this network reach the free connection services? — every relay driver the join path uses, tried at
   *     once on a throwaway room, for §22's eight seconds. Up → invite links and short codes work here.
   *   · Can this device learn its public address? — one peer connection gathering against the two STUN servers
   *     for §21's gather cap. A server-reflexive candidate means devices on other networks can usually connect.
   *   · Does this device's WebRTC work at all, and how fast? — two real connections to each other, through the
   *     same connection-code codec a join uses, and a 2 MB message timed across them.
   * ⚠️ NOTHING HERE RUNS UNTIL THE BUTTON IS TAPPED (§23: no sockets, no peer connections until he asks), and it
   * obeys every rule a session obeys: Codes only means no relay and no STUN at all, and a loopback page is not
   * allowed out (relayGate). The throwaway room's keys are thrown away — nothing is announced to anybody. */
  const RELAY_NAMES = { pjs: 'PeerJS', mqtt1: 'EMQX', mqtt2: 'HiveMQ' };
  U._connOpts = null;      // suite seam: shorter waits and a stand-in STUN peer connection; nothing in the app sets it
  U.testConnection = function (opts) {
    const o = Object.assign({}, U._connOpts || {}, opts || {});
    const LIM = C.LIMITS || {};
    const S = C.signal;
    const out = { at: new Date().toISOString(), relays: [], relayGate: null, stun: null, direct: null };
    const relayP = new Promise(function (resolve) {
      const gate = S.relayGate();
      if (!gate.ok) { out.relayGate = gate.why; resolve(); return; }
      S.linkKeys(S.newRoom()).then(function (keys) {
        const t0 = Date.now();
        const upAt = Object.create(null);
        const rv = S.Rendezvous({ role: 'guest', rooms: [{ kind: 'link', keys: keys }] });
        const wait = o.relayWait || LIM.RELAY_UP || 8000;
        let done = false;
        function finish() {
          if (done) return;
          done = true;
          clearInterval(poll);
          const st = rv.state();
          out.relays = st.drivers.map(function (d) { return { name: d.name, label: RELAY_NAMES[d.name] || d.name, up: d.state === 'up', ms: upAt[d.name] == null ? null : upAt[d.name], why: d.state === 'up' ? null : (d.why || (d.state === 'connecting' ? 'timeout' : d.state)) }; });
          try { rv.stop(); } catch (e) {}
          resolve();
        }
        const poll = setInterval(function () {
          const st = rv.state();
          st.drivers.forEach(function (d) { if (d.state === 'up' && upAt[d.name] == null) upAt[d.name] = Date.now() - t0; });
          if (st.drivers.every(function (d) { return d.state === 'up'; }) || Date.now() - t0 >= wait) finish();
        }, 100);
        rv.start();
      }, function () { out.relayGate = 'crypto'; resolve(); });
    });
    const stunP = new Promise(function (resolve) {
      /* Codes only wins over everything, the suite's stand-in included: it is a promise about third parties. */
      const servers = S.codesOnly() ? [] : (o.iceServers || S.iceServers());
      if (!servers.length) {
        out.stun = { skipped: S.codesOnly() ? 'codes-only' : ((function () { try { return navigator.onLine === false; } catch (e) { return false; } })() ? 'offline' : 'not-allowed') };
        resolve(); return;
      }
      const PC = o.stunPC || window.RTCPeerConnection;
      let pc = null;
      try { pc = new PC({ iceServers: servers }); } catch (e) { out.stun = { error: String(e && e.message || e) }; resolve(); return; }
      const types = Object.create(null);
      let n = 0, finished = false;
      function done() {
        if (finished) return;
        finished = true;
        clearTimeout(t);
        out.stun = { types: Object.assign({}, types), n: n, srflx: !!types.srflx, servers: servers.map(function (x) { return x.urls; }) };
        try { pc.close(); } catch (e) {}
        resolve();
      }
      pc.onicecandidate = function (e) {
        if (!e || !e.candidate) { done(); return; }
        const m = / typ ([a-z]+)/.exec(e.candidate.candidate || '');
        const k = m ? m[1] : 'other';
        types[k] = (types[k] || 0) + 1; n++;
      };
      pc.onicegatheringstatechange = function () { if (pc.iceGatheringState === 'complete') done(); };
      const t = setTimeout(done, o.stunWait || Math.max(LIM.ICE_GATHER || 3000, 4000));
      try { pc.createDataChannel('probe'); } catch (e) {}
      pc.createOffer().then(function (d) { return pc.setLocalDescription(d); }).catch(function (e) { out.stun = { error: String(e && e.message || e) }; finished = true; clearTimeout(t); try { pc.close(); } catch (x) {} resolve(); });
    });
    const directP = new Promise(function (resolve) {
      if (typeof RTCPeerConnection === 'undefined') { out.direct = { ok: false, why: 'This browser has no WebRTC' }; resolve(); return; }
      let a = null, b = null;
      const t0 = Date.now();
      function end(res) { try { a && a.close(); } catch (e) {} try { b && b.close(); } catch (e) {} out.direct = res; resolve(); }
      const guard = setTimeout(function () { end({ ok: false, why: 'timeout' }); }, o.directWait || 15000);
      try { a = C.link.RtcLink({ self: 'a', peer: 'b' }); b = C.link.RtcLink({ self: 'b', peer: 'a' }); }
      catch (e) { clearTimeout(guard); end({ ok: false, why: String(e && e.message || e) }); return; }
      let offer = null, answer = null;
      a.createOffer().then(function (c) { offer = c; return b.acceptOffer(c); })
        .then(function (c) { answer = c; return a.acceptAnswer(c); })
        .then(function () { return Promise.all([a.opened, b.opened]); })
        .then(function () {
          const up = Date.now() - t0;
          const size = o.bytes || 2 * 1024 * 1024;
          const buf = new Uint8Array(size);
          for (let i = 0; i < size; i += 4096) buf[i] = i & 255;
          const t1 = performance.now();
          b.onmessage = function (ch, msg) {
            if (ch !== 'bulk') return;
            const ms = Math.max(1, performance.now() - t1);
            clearTimeout(guard);
            const got = msg && msg.byteLength;
            end({ ok: got === size, why: got === size ? null : 'the test message arrived short (' + got + ' of ' + size + ' bytes)',
              connectMs: up, bytes: size, ms: Math.round(ms), mbps: Math.round(size / 1048576 / (ms / 1000) * 10) / 10,
              maxMessageSize: (a.pc.sctp && a.pc.sctp.maxMessageSize) || null,
              sdpBytes: (a.pc.localDescription && a.pc.localDescription.sdp || '').length, offerCode: (offer || '').length, answerCode: (answer || '').length });
          };
          a.send('bulk', buf.buffer);
        })
        .catch(function (e) { clearTimeout(guard); end({ ok: false, why: (e && (e.why || e.message)) || String(e) }); });
    });
    return Promise.all([relayP, stunP, directP]).then(function () {
      out.lines = connLines(out);
      out.report = connReport(out);
      try { localStorage.setItem('fm.lastConnReport', out.report); } catch (e) {}
      return out;
    });
  };
  /* What it means, for him — one line per question, each saying what works and, when something does not, the
     one thing that does (§22's sentences, reused, so the test and a failed join say the same thing). */
  function connLines(r) {
    /* #967 B4 (J4-14): each line answers "will this work with my friend?" — yes or no, and what to do. The helpers' names, the
       speeds and the message sizes are all in the copyable report below it (connReport), where they are useful. */
    const L = [];
    if (r.relayGate === 'codes-only') L.push({ st: 'skip', text: 'Links: off. Swap codes only is on, so nothing was tried.' });
    else if (r.relayGate) L.push({ st: 'skip', text: 'Links: not tried here (' + (r.relayGate === 'loopback' ? 'a test copy of the app' : r.relayGate) + ').' });
    else if (r.relays.some(function (x) { return x.up; })) L.push({ st: 'ok', text: 'Links work on this network' });
    else L.push({ st: 'no', text: 'Links don’t work on this network. Swap codes instead.' });
    const st = r.stun || {};
    if (st.skipped) L.push({ st: 'skip', text: 'Friends on other networks: not checked (' + (st.skipped === 'codes-only' ? 'Swap codes only is on' : st.skipped === 'offline' ? 'this device is offline' : 'a test copy of the app') + ').' });
    else if (st.error) L.push({ st: 'no', text: 'Friends on other networks: couldn’t check. See the report below.' });
    else if (st.srflx) L.push({ st: 'ok', text: 'Friends on other networks can usually reach you' });
    else L.push({ st: 'no', text: 'Friends on other networks may not reach you. Put both devices on the same Wi-Fi, or turn off mobile data.' });
    const d = r.direct || {};
    if (d.ok) L.push({ st: 'ok', text: 'Live editing works on this device' });
    else L.push({ st: 'no', text: 'Live editing doesn’t start on this device. The report below says why.' });
    return L;
  }
  function connReport(r) {
    const lines = ['FreeMotion connection test · ' + r.at];
    lines.push('storage persisted: ' + (FM.storagePersisted == null ? 'unknown' : FM.storagePersisted));
    if (r.relayGate) lines.push('relays: not tried (' + r.relayGate + ')');
    else lines.push('relays: ' + r.relays.map(function (x) { return x.label + ' ' + (x.up ? 'up ' + x.ms + ' ms' : 'down (' + x.why + ')'); }).join(', '));
    const st = r.stun || {};
    if (st.skipped) lines.push('stun: not tried (' + st.skipped + ')');
    else if (st.error) lines.push('stun: error ' + st.error);
    else lines.push('stun: ' + st.n + ' candidates, ' + Object.keys(st.types || {}).map(function (k) { return k + ' ' + st.types[k]; }).join(', ') + (st.srflx ? '' : ' (no srflx)'));
    const d = r.direct || {};
    if (d.ok) lines.push('webrtc: connected in ' + d.connectMs + ' ms · maxMessageSize ' + d.maxMessageSize + ' · offer SDP ' + d.sdpBytes + ' bytes · codes ' + d.offerCode + '/' + d.answerCode + ' chars · ' + (d.bytes / 1048576) + ' MB in ' + d.ms + ' ms = ' + d.mbps + ' MB/s');
    else lines.push('webrtc: failed (' + d.why + ')');
    try { lines.push('device: ' + navigator.userAgent); } catch (e) {}
    return lines.join('\n');
  }

  /* S6: one field, three kinds of thing (§19.2) — an invite link, the 9-character room code, or S3's long
     connection code. The first two go through the relay; the third is the serverless exchange. */
  function joinAny(text, profile, status, back, backCode, go, sasBox) {
    const k = C.signal.classify(text);
    if (!k) { status.textContent = 'That doesn’t look like a link, a short code or a swap code.'; go.disabled = false; return; }
    if (k.kind === 'conn') return guestJoin(k.code, profile, status, back, backCode, go, sasBox);   // #967: the code inside the message
    return relayJoin(k, profile, status, go, sasBox);
  }

  function showSas(box, sas, soft) {
    if (!box) return;
    box.textContent = '';
    if (!sas) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    if (soft) {
      /* The relay's version (S6): the owner sees the same five on the knock card, and only needs to ask
         if something feels wrong — there is no step here, just the letters and what they are for. */
      const line = el('div', 'collab-sub cj-softsas');
      line.appendChild(document.createTextNode('If they ask, your screen shows '));
      line.appendChild(el('b', null, sas));
      box.appendChild(line);
      return;
    }
    box.appendChild(el('div', 'cs-steplabel', 'Check you both see the same 5 characters'));
    box.appendChild(el('div', 'cs-sas', sas));
    box.appendChild(el('div', 'collab-sub', 'Read them out to them. If theirs are different, they\u2019ll tap They don\u2019t match. Someone else might be trying to get in.'));
  }

  /* ⚠️ S8 review: A SESSION THE OWNER ENDED IS NOT ONE HE IS IN. `bye{ended}` and a removal leave the guest's
     session object in place — the Ended banner and the guest panel read it — and nothing detached it, so after
     Ezra stopped sharing and shared again, Sam's Join was refused with "You are already in a live session —
     leave it first" (and a new invite link was thrown away), until he went back into the dead copy and tapped
     Leave. Joining anew is the moment that session is finally let go: the copy is already marked ended, so its
     next open makes it his own exactly as before. */
  function standDownEnded() {
    const s = C.session;
    if (!s || s.isOwner || !s.ended) return false;
    try { C.detach(); } catch (e) {}
    return true;
  }

  /* ═══ S6 · JOINING THROUGH THE RELAY (§12.2 finding → connecting → auth → waiting → syncing) ════════
   * Keys from the link (HKDF) or the code (PBKDF2, then HKDF); a rendezvous on that room's topic; an
   * offer every few seconds until the owner's device answers — it may be a phone that is waking up —
   * and a `here` from it retries at once; then the same `C.join` the code path uses, so the knock, the
   * snapshot and the same-device choice are all the ones S3 proved. */
  function relayJoin(target, profile, status, go, sasBox) {
    if (C.signal.codesOnly()) {
      status.textContent = 'Swap codes only is on in Settings → Work with friends, so links and short codes can’t connect. Ask them to swap codes with you, or turn Swap codes only off.';
      go.disabled = false;
      return null;
    }
    standDownEnded();
    if (C.session) { status.textContent = C.session.isOwner ? 'You’re sharing a project right now. Stop sharing it first.' : 'You’re already in a friend’s project. Leave it first.'; go.disabled = false; return null; }
    if (joinFlow && joinFlow.cancel) joinFlow.cancel();
    const LIM = C.LIMITS || {};
    const J = joinFlow = { target: target, stopped: false, rv: null, attempt: null, timer: null, started: Date.now(), tries: 0, step: null, room: null };
    joinBusy++;
    let hostLabel = 'them';
    status.textContent = 'Finding the project…';
    function stop() {
      if (J.stopped) return;
      J.stopped = true;
      joinBusy = Math.max(0, joinBusy - 1);
      clearTimeout(J.timer);
      if (J.attempt) { const a = J.attempt; J.attempt = null; a.cancel(); }
      if (J.rv) { try { J.rv.stop(); } catch (e) {} }
      if (joinFlow === J) joinFlow = null;
      unwatchDocIfIdle();
    }
    J.cancel = stop;
    function fail(e) {
      if (J.stopped && !(e && e.after)) return;
      stop();
      showSas(sasBox, null);
      status.textContent = '';
      status.appendChild(document.createTextNode(relayError(Object.assign({ kind: target.kind }, e || {}), hostLabel)));
      const why = e && e.why;
      /* §22: two failures come with the one thing that fixes them. */
      /* #967: IT WAS A BUTTON THAT DID NOTHING — a full-width [Connect with a code instead] whose only effect was to
         replace itself with instructions for the OTHER person, naming a "Share" a phone does not have. It is the
         instruction, as text, naming the door as it looks on their phone. */
      if (why === 'relays') status.appendChild(el('div', 'collab-sub cj-althint', 'Ask them to tap ' + CODE_DOOR + ', then paste the swap code they send you here.'));
      if (why === 'guest-older') status.appendChild(btn('cj-alt accent', 'Update', function () { U.updateNow(target.kind === 'code' ? { c: target.code } : (target.j || null)); }));
      go.disabled = false;
    }
    function attempt() {
      if (J.stopped || J.joined || J.attempt || !J.rv) return;
      J.tries++;
      J.step = 'offer';
      const a = J.attempt = C.signal.dial({
        rv: J.rv, room: J.room, key: J.room.keys.auth, mode: target.kind, nm: profile.name, cl: profile.color,
        onStep: function (st, ans) {
          if (J.stopped || J.attempt !== a) return;
          J.step = st;
          if (ans && ans.nm) hostLabel = cleanName(ans.nm) || hostLabel;
          if (st === 'connecting') status.textContent = hostLabel !== 'them' ? 'Connecting to ' + hostLabel + '…' : 'Connecting…';
          if (st === 'auth') status.textContent = 'Checking the invite…';
        }
      });
      a.then(function (res) {
        if (J.attempt !== a || J.stopped) { try { res.link.close(); } catch (e) {} return; }
        J.attempt = null;
        joined(res);
      }, function (e) {
        if (J.attempt !== a || J.stopped) return;
        J.attempt = null;
        const why = (e && e.why) || '';
        /* ⚠️ A REFUSAL NOBODY PROVED IS NOT AN ANSWER (S6 review). Anybody holding the link or the code can
           answer an offer first and say anything before auth3 — and a failed auth3 means exactly that an
           impostor answered. Both are asked again, like a missing answer; if nothing better ever comes, the
           last thing said is what the sheet reports. */
        const unproven = why === 'auth' || (e && e.deny && !e.proven);
        if (unproven) J.lastDeny = why;
        const retry = unproven || why === 'no-answer' || why === 'timeout' || why === 'ice' || why === 'closed' || why === 'cancelled';
        if (!retry) return fail(e);
        /* The owner's device may simply not be there yet — keep asking for §13.5's first window. */
        if (Date.now() - J.started > (LIM.RETRY_FAST_FOR || 120000)) return fail({ why: J.lastDeny || (why === 'ice' ? 'ice' : 'no-host') });
        const theirs = hostLabel !== 'them' ? hostLabel + '’s device' : 'their device';
        status.textContent = why === 'ice' || why === 'timeout'
          ? 'Couldn’t connect directly yet. Trying again…'
          : 'Waiting for ' + theirs + ' to answer. Keep this open' + (target.kind === 'code' ? ', and check the short code is right.' : '…');
        J.timer = setTimeout(attempt, LIM.RETRY_FAST || 3000);
      });
    }
    /* A `here`, a foreground or an `online`: an offer still waiting for its answer went to nobody. */
    J.kick = function () {
      /* Once the owner has answered, the relay's part is over — a foreground while the knock is up must
         not send a second offer (which would fail on the stopped rendezvous and put an error under a join
         that is going fine). */
      if (J.stopped || J.joined || !J.rv) return;
      J.rv.kick();
      if (J.attempt) {
        if (J.step !== 'offer' && J.step !== 'offered') return;
        const a = J.attempt; J.attempt = null; a.cancel();
      }
      clearTimeout(J.timer);
      attempt();
    };
    function joined(res) {
      J.joined = true;
      const h = (res.auth && res.auth.host) || {};
      hostLabel = cleanName(res.host && res.host.nm) || cleanName(h.nm) || hostLabel;
      status.textContent = 'Waiting for ' + hostLabel + ' to let you in…';
      showSas(sasBox, res.auth && res.auth.sas, true);
      joinLink = res.link;                                    // closing the sheet now closes this link (S3's rule)
      if (J.rv) { try { J.rv.stop(); } catch (e) {} }         // the relay's work is done: nothing more goes through it
      const me = U.getProfile() || profile;
      const joinOpts = {
        cancelled: function () { return J.stopped; },
        link: res.link, role: 'editor', name: me.name, color: me.color, mk: me.mk || undefined,
        dev: isPhoneNow() ? 'phone' : 'pc', app: C.signal.appVersion(), onConflict: 'refuse',
        sid: target.sid || (typeof h.sid === 'string' ? h.sid : null), sk: target.sk || null,
        code: target.kind === 'code' ? target.code : null,
        hostName: hostLabel, hostColor: cleanColor(res.host && res.host.cl) || cleanColor(h.cl) || null
      };
      function done(r) {
        if (J.stopped) return r;
        if (joinLink === res.link) joinLink = null;          // the session owns it now
        stop();
        clearPendingJoin();
        const s = C.session;
        if (s && !s.isOwner && s.setLiveness) s.setLiveness(true);
        if (s && !s.isOwner && s.gpid) takeLock(guestLock(s.gpid));   // S8 review: this tab holds the new copy's room
        showSas(sasBox, null);
        U.syncBanner();
        if (card) card._joined = true;
        closeCard();
        showEditor();
        if (s && s.online && !s.ended) toastTillTap('You’re in: this copy stays in sync with ' + hostLabel);
        return r;
      }
      /* A join that was cancelled (the sheet closed, Swap codes only turned on, a new join) still closes its link here, so
         the owner does not keep him admitted — only the sheet's own close did that — and says nothing into a sheet that is
         gone or now belongs to another join. Also the rejection of a second round from sameDeviceChoice. */
      function lateFail(e) {
        try { res.link.close(); } catch (x) {}
        if (joinLink === res.link) joinLink = null;
        if (J.stopped) return;
        fail(Object.assign({ after: true }, e || {}));
      }
      C.join(joinOpts).then(done, function (e) {
        if (!J.stopped && e && e.why === 'same-device') { return sameDeviceChoice(e, status, joinOpts, done, lateFail); }
        lateFail(e);
      });
    }
    const keysP = target.kind === 'link' ? C.signal.linkKeys(target) : C.signal.codeKeys(target.code);
    keysP.then(function (keys) {
      if (J.stopped) return;
      J.room = { kind: target.kind, keys: keys };
      J.rv = C.signal.Rendezvous({ role: 'guest', rooms: [J.room], onHere: function () { J.kick(); } });
      J.rv.start();
      watchDoc();
      return J.rv.ready(LIM.RELAY_UP || 8000).then(attempt, function (e) { fail({ why: 'relays', refused: e && e.refused }); });
    }, function (e) { fail(e && e.why ? e : { why: 'bad-link' }); });
    return J;
  }

  /* ⚠️ A JOIN LANDS IN THE EDITOR (S6 review). Every join starts on Home — the Join button lives there,
     and an invite opens a fresh device onto Home — and `C.join` opens the copy underneath it: the sheet
     closed onto the OLD Home, the new copy missing and "OPEN" on another card, and tapping that card
     switched project and stood the new session down. §12.2: "The editor opens immediately". */
  function showEditor() {
    try { if (FM.home && FM.home.isOpen && FM.home.isOpen()) FM.home.close(); } catch (e) {}
  }
  /* #967 batch 2 — "YOU'RE IN" STAYS UNTIL THE FIRST TAP (J2-8, J5-11). Three seconds was gone before a first-timer had
     looked up from the Join sheet to the video it opened onto. Sticky, and the next press anywhere puts it away — a
     one-shot capture listener that exists only between a join and that press (a session is running: §23 is not in play),
     and that leaves alone any newer toast which has taken its place.
     Review fix: a KEY puts it away too (a keyboard-only PC never presses a pointer, so it sat on the video all session),
     and the listener is kept here so U.uninstall can take it — turning the feature off leaves no collab listener behind. */
  let tillTapOff = null;
  function toastTillTap(msg) {
    if (!FM.toast) return;
    if (tillTapOff) tillTapOff();
    FM.toast(msg, 0);
    const t = document.getElementById('toast');
    const off = function () {
      if (tillTapOff === off) tillTapOff = null;
      document.removeEventListener('pointerdown', off, true);
      document.removeEventListener('keydown', off, true);
      if (t && t.textContent === msg && !t.classList.contains('hidden') && FM.hideToast) FM.hideToast();
    };
    tillTapOff = off;
    setTimeout(function () {                   // not the tap that joined — and not at all if it was put away meanwhile
      if (tillTapOff !== off) return;
      document.addEventListener('pointerdown', off, true);
      document.addEventListener('keydown', off, true);
    }, 0);
  }
  U._toastTillTap = toastTillTap;     // suite seam: the sticky "You're in", without a whole join

  /* ⚠️ §12.2's TWO ANSWERS, WHICH `C.join` HAS ALWAYS IMPLEMENTED AND NOTHING COULD ASK FOR (queue 921
     S3 review). The sheet hardcoded `onConflict:'refuse'` and turned the refusal into one dead-end
     sentence, so a guest whose phone locked mid-session — his own linked copy holds the host's layer ids
     by construction — could never rejoin: no Replace, no Keep, no Leave on a phone, and nothing on
     screen saying that deleting the project from Home was the only way back. The LINK IS KEPT ALIVE
     here: the refusal happens after the snapshot has arrived, the host still has this member, and
     re-saying hello on the same endpoint gets the welcome and the snapshot again. Closing it first
     would have meant asking him for a fresh code to answer a question we had already asked. */
  function sameDeviceChoice(e, status, joinOpts, done, fail) {
    status.textContent = '';
    const name = cleanName(e && e.name);
    status.appendChild(el('div', 'cj-clash', 'You already have this project on this device' + (name ? ' (\u201c' + name + '\u201d)' : '') + '. Which copy do you want?'));
    const row = el('div', 'cj-clashacts');
    function pick(mode) {
      status.textContent = STEPS[4];
      C.join(Object.assign({}, joinOpts, { onConflict: mode })).then(done, fail);
    }
    row.appendChild(btn('cj-clashbtn', 'Keep mine, join fresh', function () { pick('keepFirst'); }));
    row.appendChild(btn('cj-clashbtn accent', 'Replace my copy', function () { pick('replace'); }));
    status.appendChild(row);
  }

  function guestJoin(code, profile, status, back, backCode, go, sasBox) {
    if (!C.signal.isConnCode(code)) {
      status.textContent = 'That doesn’t look like a swap code. It starts with FM1.';
      go.disabled = false;
      return;
    }
    status.textContent = STEPS[0];
    let link;
    try { link = C.link.RtcLink({ self: 'guest', peer: 'host' }); }
    catch (e) { status.textContent = 'This browser cannot make a direct connection.'; go.disabled = false; return; }
    joinLink = link;
    let joinOpts = null;

    function done() {
      status.textContent = STEPS[4];
      joinLink = null;             // the session owns the link now — closing the card must not kill it
      const s = C.session;
      if (s && !s.isOwner && s.gpid) takeLock(guestLock(s.gpid));   // S8 review
      /* #967: A CODE-JOINED GUEST LEARNS WHEN THE LINK DIES. Liveness (a ping every 2 s, six seconds of silence closes
         the link) was switched on only for relay joins and reconnects, so a guest who came in with a code sat on
         "● Live" typing into nothing after the owner's app died — measured 40 s later: online, no banner. With it on,
         the Offline banner comes up within about six seconds. */
      if (s && !s.isOwner && s.setLiveness) s.setLiveness(true);
      showSas(sasBox, null);
      U.syncBanner();
      if (card) card._joined = true;
      closeCard();
      showEditor();
      toastTillTap('You’re in: this copy stays in sync');   // #967 batch 2: until the first tap (J2-8)
    }
    function fail(e) {
      try { link.close(); } catch (x) {}
      if (joinLink === link) joinLink = null;
      showSas(sasBox, null);
      /* #967: the answer code is dead once its link is — it and its Copy button go, so nobody sends a code that can no
         longer connect. */
      back.classList.add('hidden');
      backCode.textContent = '';
      status.textContent = joinError(e, joinOpts && joinOpts.hostName);
      /* #1343: the one failure here he can put right himself, with the button that does it (the link's door has the same). Nothing is kept
         for after the reload: a swap code is used up, and the line says to swap codes again. */
      if (e && e.why === 'guest-older') status.appendChild(btn('cj-alt accent', 'Update', function () { U.updateNow(); }));
      go.disabled = false;
    }

    link.acceptOffer(code).then(function (answer) {
      backCode.textContent = answer;
      back.classList.remove('hidden');
      enableShare(back);
      /* #967: waiting on a person, not on the app — and no 20 s clock until their side starts (answeredWithin). */
      status.textContent = 'Waiting for them to paste your swap code…';
      /* NO AUTOMATIC CLIPBOARD WRITE HERE. It would be outside the tap that started this, which Safari
         refuses — and the refusal path ends in a toast saying "could not copy", i.e. an error message
         for something nobody asked for. The Copy button beside the code is inside its own tap. */
      return answeredWithin(link, function () { status.textContent = STEPS[1]; }, function (lost) {
        status.textContent = lost ? LOST_TOUCH : 'Waiting for them to paste your swap code…';
      });
    }).then(function () {
      status.textContent = STEPS[2];
      /* No `sid` is passed: on the code path the guest has no source for it but the host's own auth1,
         and the handshake takes it from there and hands it back below (§14.6 as built in S3). */
      return C.signal.handshake(link, {
        side: 'guest', key: link.mk, mode: 'conn',
        fpLocal: link.fpLocal, fpRemote: link.fpRemote
      });
    }).then(function (res) {
      status.textContent = STEPS[3];
      const h = (res && res.host) || {};
      showSas(sasBox, res && res.sas);
      joinOpts = {
        link: link, role: 'editor', name: profile.name, color: profile.color, onConflict: 'refuse',
        sid: h.sid || null, hostName: cleanName(h.nm) || 'them', hostColor: cleanColor(h.cl) || null
      };
      return C.join(joinOpts);
    }).then(done, function (e) {
      if (e && e.why === 'same-device' && joinOpts) return sameDeviceChoice(e, status, joinOpts, done, fail);
      fail(e);
    });
  }

  function joinError(e, host) {
    const why = (e && e.why) || '';
    /* #1343: which side is older. Without these a version refusal read "Could not join. Ask for a fresh swap code", and every fresh one failed. */
    if (why === 'host-older' || why === 'guest-older') return versionLine(why === 'guest-older', host, ', then swap codes again.');
    if (why === 'bad-code') return 'That swap code did not read. Check you pasted all of it.';
    if (why === 'auth') return 'That swap code didn’t check out. Ask them for a fresh one.';
    if (why === 'denied' || why === 'refused') return 'They did not let you in.';
    if (why === 'same-device') return 'You already have this project on this device.';
    if (why === 'no-candidates') return 'That swap code has no way to connect on this network. Ask for a fresh one on Wi-Fi.';
    if (why === 'no-room') return 'Not enough room on this device. Delete a project and try again.';
    /* #967: the clock ran out, not the other person — it said "They did not answer", which blamed them. */
    if (why === 'timeout' || why === 'expired') return 'Your swap code timed out. Ask them for a fresh one.';
    if (why === 'closed') return 'The connection dropped while you were waiting. Ask for a fresh swap code and try again.';
    if (why === 'here-busy') return HERE_BUSY + ' Close it there or wait a moment, then swap codes again.';   // #1233: the code was fine
    return 'Could not join. Ask for a fresh swap code.';
  }
  const HERE_BUSY = 'A project on this device is open in another FreeMotion window, or is still being saved.';

  /* §22's sentences for the relay path, one per refusal, each naming the person where it can. The
     connection-code path keeps `joinError` above: its words are about a code the two people swapped. */
  function relayError(e, host) {
    const why = (e && e.why) || '';
    const who = host && host !== 'them' ? host : '';
    const whose = who ? who + '’s' : 'Their';
    if (why === 'relays') return 'Your link can’t get through on this network.';
    if (why === 'no-host') return e.kind === 'code'
      ? whose + ' device isn’t answering. Check the short code: it works for ' + Math.round(codeTtlMs() / 60000) + ' minutes, or ask them to open the project in FreeMotion, then try again.'
      /* S8 review: a link the owner RESET (or changed by removing someone) is never answered either — the owner
         stops listening on its topic — and the joiner cannot tell the two apart, so the sentence names both. */
      : whose + ' device isn’t answering. If they reset the link or removed someone, the old link stopped working. Ask ' + (who || 'them') + ' for the new one. Otherwise ask them to open the project in FreeMotion, then try again.';
    if (why === 'ice') return 'Couldn’t connect directly. Put both devices on the same Wi-Fi, or turn off mobile data.';
    if (why === 'auth' || why === 'bad-link' || why === 'bad-code') return 'This invite no longer works. Ask ' + (who || 'them') + ' for a new link.';
    if (why === 'declined' || why === 'denied' || why === 'refused') return (who || 'They') + ' didn’t let you in.';
    if (why === 'full') return 'This project is full. Ask ' + (who || 'them') + ' to make room.';
    if (why === 'removed') return (who || 'The owner') + ' removed you from this project.';
    if (why === 'ended') return (who || 'They') + ' stopped sharing that project.';
    if (why === 'paused') return (who || 'They') + ' switched to another project before letting you in. Try again once they’re back on it.';
    if (why === 'closed') return 'The connection dropped while you were waiting. Tap Join to try again.';
    if (why === 'host-older' || why === 'guest-older') return versionLine(why === 'guest-older', who, ', then tap Join.');   // an update brings this sheet back, filled in
    if (why === 'same-device') return 'You already have this project on this device.';
    if (why === 'no-room') return 'Not enough room on this device. Delete a project and try again.';
    if (why === 'timeout') return (who || 'They') + ' didn’t answer. Try again.';
    if (why === 'here-busy') return HERE_BUSY + ' Close it there or wait a moment, then tap Join again.';   // #1233
    return 'Could not join. Try again.';
  }

  U._relayError = relayError;         // suite seam: §22's sentences, read without two minutes of retries
  U._joinError = joinError;           // …and the swap code's

  /* ═══ 4. THE KNOCK CARD (§19.3) ═══════════════════════════════════════════════════════════════
   * Requests queue one at a time, and one that is never answered declines itself after two minutes —
   * an owner who has put his phone down must not leave someone staring at "waiting" forever. */
  /* Test seam, the same one `U._connectWait` is: the knock's own two minutes are not a thing a suite waits out. */
  let knockWait = null;
  U._knockWait = function (ms) { knockWait = (ms == null ? null : ms); return knockWait; };
  /* Resolves true (let in), false (not), or — when the knock is called off before he answers (S6 review) —
     the reason: 'gone' (they gave up), 'paused' or 'ended' (the session it was for stood down). The
     promise carries `.cancel(why)`. */
  U.knock = function (info) {
    let entry = null;
    const p = new Promise(function (resolve) {
      entry = { info: info || {}, resolve: resolve, done: false };
      knockQueue.push(entry);
      pumpKnock();
    });
    p.cancel = function (why) { cancelKnock(entry, why || 'gone'); };
    return p;
  };
  function cancelKnock(k, why) {
    if (!k || k.done) return;
    const i = knockQueue.indexOf(k);
    if (i >= 0) { knockQueue.splice(i, 1); k.done = true; k.resolve(why); return; }
    if (pendingKnock === k && k.answer) k.answer(why);
  }
  /* ⚠️ A KNOCK BELONGS TO THE SESSION IT CAME IN ON (S6 review). The card outlived it: he opened another
     project, or stopped sharing, and "Sam wants to join" stayed up over whatever came next — and Let in
     then told Sam the session had ENDED when it had only paused. Every knock, shown or queued, is
     answered with what really happened. */
  function cancelKnocks(why) {
    knockQueue.splice(0).forEach(function (k) { if (!k.done) { k.done = true; k.resolve(why); } });
    if (pendingKnock && pendingKnock.answer) pendingKnock.answer(why);
  }
  /* Suite seam: how many knocks are waiting on him (the one on screen and the ones queued behind it). */
  U._knocks = function () { return knockQueue.length + (pendingKnock ? 1 : 0); };
  function pumpKnock() {
    if (pendingKnock || !knockQueue.length) return;
    const k = pendingKnock = knockQueue.shift();
    const host = el('div', 'collab-knock');
    host.id = 'collab-knock';
    host.setAttribute('role', 'alertdialog');
    const asking = k.info.kind === 'ask';     // #967 B5: a member asking to edit, not a stranger at the door
    if (asking) host.classList.add('ck-ask');
    const who = (cleanName(k.info.name) || 'Someone') + (k.info.dev ? ' (' + cleanName(k.info.dev) + ')' : '');
    /* #967 B3 (J4-13): WHICH project — on Home, or with two shared, "wants to join" named nothing he could check. */
    const sp = C.session && C.session.isOwner ? (C.session.pid || currentPid()) : currentPid();
    host.appendChild(el('div', 'ck-text', asking ? who + ' asks to edit “' + nameOfPid(sp) + '”.' : who + ' wants to join “' + nameOfPid(sp) + '” as ' + labelFor(k.info.role) + '.'));
    /* What Allow does, in batch 4's words for the role (ROLES) — the one thing he needs to decide it. */
    if (asking) host.appendChild(el('div', 'ck-sas ck-what', 'Allow makes ' + (cleanName(k.info.name) || 'them') + ' an Editor: they can change anything.'));
    /* S6: on the relay, the five letters this leg of the handshake derived (§14.6). Somebody holding the
       link could sit between a real joiner and this device; the joiner's screen shows the same five only
       when nobody does. Offered, not demanded — the link's promise is one tap — and in plain words. */
    if (typeof k.info.sas === 'string' && /^[0-9A-Z]{5}$/.test(k.info.sas)) {
      const line = el('div', 'ck-sas');
      line.appendChild(document.createTextNode('Their screen shows '));
      line.appendChild(el('b', null, k.info.sas));
      line.appendChild(document.createTextNode(k.info.via === 'code' ? ' · came in with the short code' : ''));
      host.appendChild(line);
    }
    /* #967 B3 (J4-13): ITS LIMIT, SAID AND SHOWN. It declined itself after two minutes with nothing on the card to say
       so — a line, and a bar that runs down over the same time (standing still under reduced motion: the line says it). */
    const wait = knockWait != null ? knockWait : ((C.LIMITS && C.LIMITS.KNOCK_TIMEOUT) || 120000);
    const mins = Math.round(wait / 60000);
    const span = wait >= 60000 ? mins + (mins === 1 ? ' minute' : ' minutes') : Math.max(1, Math.round(wait / 1000)) + ' seconds';
    host.appendChild(el('div', 'ck-limit', 'No answer in ' + span + (asking ? ' turns it down.' : ' turns them away.')));
    const bar = el('div', 'ck-bar'), fill = el('i');
    bar.setAttribute('aria-hidden', 'true');
    bar.appendChild(fill);
    host.appendChild(bar);
    const acts = el('div', 'ck-acts');
    acts.appendChild(btn('ck-no', asking ? 'Not now' : 'Don’t allow', function () { answer(false); }));
    acts.appendChild(btn('ck-yes accent', asking ? 'Allow' : 'Let in', function () { answer(true); }));
    host.appendChild(acts);
    document.body.appendChild(host);
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!still && fill.animate) { try { fill.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: wait, easing: 'linear', fill: 'forwards' }); } catch (e) {} }
    const t = setTimeout(function () {
      /* §19.3: a request nobody answers declines itself, with a quiet note where he will look next — and, #967 B3, said
         at once when the Share panel is not open to hold that note (on Home, or in the editor with it shut). */
      shareNote = (cleanName(k.info.name) || 'Someone') + (asking ? ' asked to edit and got no answer. They can ask again.' : ' asked to join and was not let in. The request timed out.');
      const said = shareNote;
      answer(asking ? 'timeout' : false);   // #967 B5: an unanswered ask is not a Not now — they are told, not held off
      redrawShare();
      if (!panelRoot() && FM.toast) FM.toast(said, 3600);
    }, wait);
    function answer(yes) {
      if (k.done) return;
      k.done = true;
      clearTimeout(t);
      if (host.parentNode) host.parentNode.removeChild(host);
      if (pendingKnock === k) pendingKnock = null;
      k.resolve(yes);
      pumpKnock();
    }
    k.answer = answer;
  }

  /* ═══ #967 BATCH 5 · ASKING FOR EDIT (J4-15, his pick A) ═══════════════════════════════════════════════════════════
   * A Viewer was told "View only — ask for edit access" and had no way to ask. The friend's banner now has "Ask to edit";
   * it sends one `ask` (collab-session.js S.askEdit), which the owner's session checks — a member, a Viewer or a
   * Commenter, one open at a time, not during the wait after a Not now — and hands here as a card on the knock's own path
   * (queued behind a knock, called off with the session, the same two-minute limit): "Sam asks to edit “Beach” · Not now /
   * Allow". Allow is his role menu's own change (setPeerRole + noteRole), so the asker is told exactly as if he had picked
   * Editor from it. Nothing from the other phone changes a role; the name on the card is the one his member table holds. */
  const askCards = Object.create(null);           // mid -> the card promise for that member's ask, on screen or queued
  U.onAsk = function (mid, info) {
    const s = C.session;
    if (!installed || !s || !s.isOwner) return false;
    const name = cleanName(info && info.name) || 'Someone';
    const k = U.knock({ kind: 'ask', name: name, role: info && info.role });
    askCards[mid] = k;
    k.then(function (ans) {
      if (askCards[mid] === k) delete askCards[mid];
      if (C.session !== s) return;
      if (ans !== true) { s.answerAsk(mid, ans === false ? 'no' : ans === 'timeout' ? 'timeout' : 'gone'); return; }
      /* Read again at the tap: they may have left, or he may have changed their role from the menu meanwhile. */
      const m = s.host && s.host.members[mid];
      if (!m || (m.role !== 'viewer' && m.role !== 'commenter')) { s.answerAsk(mid, 'gone'); return; }
      s.answerAsk(mid, 'yes');
      s.setPeerRole(mid, 'editor'); noteRole(mid, 'editor'); redrawShare();
      if (FM.toast) FM.toast(name + ' can edit now', 2400);
    });
    return true;
  };
  /* They left, were dropped, or he changed their role himself: the card goes, with no answer sent. */
  U.onAskCancel = function (mid) {
    const k = askCards[mid];
    if (!k) return;
    delete askCards[mid];
    k.cancel('gone');
  };

  /* The friend's side: what THIS session asked. `open` until an answer (or longer than any card lives), `cool` for the
     wait after a Not now. A state from another session is nobody's. */
  let askState = null, askTimer = null;
  function askFor(s) { return askState && askState.s === s ? askState : null; }
  function setAsk(st) {
    askState = st;
    if (askTimer) { clearTimeout(askTimer); askTimer = null; }
    if (!st) return;
    askTimer = setTimeout(function () {
      askTimer = null;
      if (askState !== st) return;
      /* Lapsed either way: no answer ever came (a card lives two minutes), or the wait after Not now is over — the button
         comes back. #967 B5 review: a `cool` state was never dropped, so it held the ended guest Session (its document,
         outbox and link) in memory until some later ask. */
      askState = null;
      U.syncBanner();
    }, Math.max(0, st.until - Date.now()) + 50);
  }
  function askWaiting(s) { const a = askFor(s); return !!a && (a.state === 'open' || Date.now() < a.until); }
  function ownerWord(s, cap) {
    const n = cleanName(s && s.hostName) || cleanName(s && cardOf(s.gpid) && cardOf(s.gpid).collab && cardOf(s.gpid).collab.hostName);
    return n || (cap ? 'The owner' : 'the owner');
  }
  function roleLead(s) { return s.role === 'viewer' ? 'View only' : 'Comments only'; }
  function askBanner(s, short) {
    const lead = roleLead(s);
    const a = askFor(s);
    /* #967 B5 review: on a phone a long name gives way and the ANSWER stays — "View only · asked Alexandra Montgom…" and
       "Comments only · Christopher sai…" had lost exactly the words that say where the ask stands. */
    const brief = short && ownerWord(s).length > 12;
    if (a && a.state === 'open') return U.banner(lead + ' · ' + (brief ? 'asked · waiting' : short ? 'asked ' + ownerWord(s) : 'you asked ' + ownerWord(s) + ' to let you edit'));
    if (a && a.state === 'cool' && Date.now() < a.until) return U.banner(lead + ' · ' + (brief ? 'not now · ask again later' : ownerWord(s, true) + ' said not now'));
    return U.banner(lead, { action: 'Ask to edit', onAction: function () { U.askEdit(); } });
  }
  U.askEdit = function () {
    const s = C.session;
    if (!installed || !s || s.isOwner || !C.active || s.ended) return false;
    if (s.role !== 'viewer' && s.role !== 'commenter') return false;
    if (askWaiting(s)) return false;
    if (!s.askEdit || !s.askEdit()) {
      if (FM.toast) FM.toast('Not connected to ' + ownerWord(s) + ' right now. Ask again once you’re back', 3000);
      return false;
    }
    const wait = (C.LIMITS && C.LIMITS.KNOCK_TIMEOUT) || 120000;
    setAsk({ s: s, state: 'open', until: Date.now() + wait + 30000 });
    if (FM.toast) FM.toast('Asked ' + ownerWord(s) + ' to let you edit', 2600);
    U.syncBanner();
    return true;
  };
  /* The owner's answer. One that answers nothing this device asked is dropped — it came off the wire. */
  U.onAskAnswer = function (how) {
    const s = C.session;
    if (!s || s.isOwner) return;
    const a = askFor(s);
    if (!a || a.state !== 'open') return;
    if (how === 'timeout') {
      setAsk(null);
      if (FM.toast) FM.toast(ownerWord(s, true) + ' didn’t answer. You can ask again', 3000);
    } else {
      setAsk({ s: s, state: 'cool', until: Date.now() + ((C.LIMITS && C.LIMITS.ASK_COOLDOWN) || 120000) });
      if (FM.toast) FM.toast(ownerWord(s, true) + ' said not now', 3000);
    }
    U.syncBanner();
  };
  U._askState = function () { return askState; };   // suite seam: the wait after Not now is not a thing a suite waits out

  /* ═══ 5. THE BANNER (§19.4) ═══════════════════════════════════════════════════════════════════ */

  U.banner = function (text, opts) {
    const o = opts || {};
    if (!text) return U.hideBanner();
    if (!bannerEl) {
      bannerEl = el('div', 'collab-banner');
      bannerEl.id = 'collab-banner';
      bannerEl.setAttribute('role', 'status');
      const stage = document.getElementById('stage') || document.body;
      stage.appendChild(bannerEl);
    }
    /* The words in a span of their own, so THEY are what gives when the line is too long (S5 review):
       as a bare text node beside the × they were an anonymous flex item that cannot shrink, so a long
       name pushed "Following Alexandra Montgomery ×" past the banner's edge and the × was clipped away. */
    bannerEl.textContent = '';
    bannerEl.appendChild(el('span', 'cb-text', text));
    bannerEl.classList.toggle('warn', !!o.warn);
    /* S5: "Following Sam ×" shares this slot (§18.7), and it is the one state with something to press. */
    bannerEl.classList.toggle('has-x', typeof o.onClose === 'function');
    /* S6: one state has a thing to DO rather than to close — §14.7's "Update now". */
    bannerEl.classList.toggle('has-act', typeof o.onAction === 'function');
    if (typeof o.onAction === 'function') {
      bannerEl.appendChild(btn('cb-act', o.action || 'OK', function (e) { e.stopPropagation(); o.onAction(); }));
    }
    if (typeof o.onClose === 'function') {
      const x = btn('cb-x', '\u00d7', function (e) { e.stopPropagation(); o.onClose(); });
      x.setAttribute('aria-label', o.closeLabel || 'Close');
      if (FM.drawnX) FM.drawnX(x, 18);   // queue 965: one drawn ✕ for the app
      bannerEl.appendChild(x);
    }
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
    if (o.ms) bannerTimer = setTimeout(U.hideBanner, o.ms);
    U.placeBanner();
    /* B4/B5 review: a button may carry a shorter label (`actionShort`), used only when the words would otherwise be cut —
       "Comments only · Watching Christopher [Ask to edit] ×" is 375 px on a 364 px row at 380. The words say what is
       happening; the button can say less. */
    const act = o.actionShort && bannerEl.querySelector('.cb-act'), tx = bannerEl.querySelector('.cb-text');
    if (act && tx.scrollWidth > tx.clientWidth + 1) { act.textContent = o.actionShort; U.placeBanner(); }
    return bannerEl;
  };
  /* ⚠️ THE BANNER CLEARS THE PEOPLE CHIP (S5 review). Both live at the top of the stage: the chip in the
     left corner, the banner centred with 70 px each side — which the chip outgrows once four or more
     people are in (three faces and "+1" reach x≈102 at 380 px), and then it sat over the first letters of
     "View only — ask for edit access". So when centring would put the banner under the chip, it starts
     just past the chip instead, and may run to 46 px from the right edge (the view bar is 40) to keep
     its words. Presence calls this whenever the chip changes; `U.banner` whenever the words do. */
  U.placeBanner = function () {
    placeLive();                                 // #967 batch 2: the LIVE pill follows the chip first; the banner clears both
    placeCmt();                                  // #967 batch 5: …then the comments bubble, past LIVE
    const b = bannerEl;
    if (!b || !b.parentNode) return;
    b.style.left = ''; b.style.transform = ''; b.style.maxWidth = ''; b.style.top = '';
    const corner = [document.getElementById('collab-people'), liveEl, cmtEl].filter(function (n) { return n && n.parentNode === b.parentNode && n.offsetWidth; });
    if (!corner.length) return;
    const sr = b.parentNode.getBoundingClientRect(), br = b.getBoundingClientRect();
    let minL = 0, cTop = Infinity, cBot = -Infinity;
    corner.forEach(function (n) { const r = n.getBoundingClientRect(); minL = Math.max(minL, r.right - sr.left + 6); cTop = Math.min(cTop, r.top); cBot = Math.max(cBot, r.bottom); });
    if (br.left - sr.left >= minL || cBot <= br.top || cTop >= br.bottom) return;
    /* #967 batch 2: with the LIVE pill beside the chip the row can be too short for the sentence — then the banner takes a
       row of its own under them, centred, rather than being cut (the phone short forms were written to keep their words). */
    if ((liveEl && corner.indexOf(liveEl) >= 0) || (cmtEl && corner.indexOf(cmtEl) >= 0)) {
      b.style.maxWidth = 'none';
      const need = b.getBoundingClientRect().width;
      b.style.maxWidth = '';
      /* #967 B4/B5 review: …and the row is ITS OWN, so the pill may use it. Only `top` was set, and the first row's cap
         (100% − 140 px: 240 at 380) stayed — "View only · Watching along w…" was cut under a row with room to spare. */
      if (need > sr.width - 46 - minL) { b.style.top = Math.round(cBot - sr.top + 6) + 'px'; b.style.maxWidth = Math.max(60, Math.round(sr.width) - 16) + 'px'; return; }
    }
    b.style.transform = 'none';
    b.style.left = minL + 'px';
    b.style.maxWidth = Math.max(60, sr.width - 46 - minL) + 'px';
  };
  U.hideBanner = function () {
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
    if (bannerEl && bannerEl.parentNode) bannerEl.parentNode.removeChild(bannerEl);
    bannerEl = null;
    return null;
  };
  /* Says what the session is, from the session, rather than from a flag somebody remembered to set. */
  U.syncBanner = function () {
    applyRoleClasses();
    U.friendsBar();                            // queue 945: the Friends bar says live / reconnecting / ended with the banner
    const s = C.session;
    if (!s || !C.active) {
      /* ⚠️ A REOPENED COPY SAID NOTHING WHILE IT LOOKED FOR ITS OWNER (S6 review). No session yet, so
         the banner hid — and the copy looked like a project of his own, which is exactly what made
         tapping Share arm it. It says what it is and what it is doing. */
      if (!s && recon && !recon.stopped && recon.mode === 'reopen' && recon.gpid === currentPid()) {
        const who = hostNameFor(recon.gpid);
        return U.banner(isPhoneNow() ? 'Reconnecting to ' + who + '…' : 'Shared by ' + who + ' · reconnecting… your changes are kept', { warn: true });
      }
      if (!s && otherTab && otherTab === currentPid()) return U.banner('This shared project is open in another FreeMotion tab. It stays in sync there', { warn: true });
      /* S8 review: a copy that joined with a code has no way back by itself, and looked like his own project. */
      const lc = !s && U.labsOn() ? cardOf(currentPid()) : null;
      if (lc && lc.collab && !lc.collab.ended && !reconTarget(lc)) {
        const who = hostNameFor(lc.id);
        return U.banner(isPhoneNow() ? 'Shared by ' + who + ' · not connected' : 'Shared by ' + who + ' · not connected. Ask for the link or a new swap code to rejoin', { warn: true });
      }
      return U.hideBanner();
    }
    /* ⚠️ "THE OWNER ENDED THIS" IS NOT AN OFFLINE STATE (queue 921 S3 review). Nothing on either device
       said a word when a session stopped or the wire went — the adapter had no `onEnd`/`onOffline` at
       all — so the guest kept editing a project that was no longer syncing while its panel read "Live".
       And the offline line PROMISED A RE-SEND: there is no reconnect in S3 (`C.reopen` has no caller),
       so "will send when you reconnect" was untrue. It says what is true instead. */
    /* #967: THE PHONE KEEPS THE REASSURING HALF. The pill is ~250 px on a phone and these two were cut mid-sentence —
       "This live session has ended — your…" — losing exactly the half that says the work is safe. Same facts, fewer
       words, as the other states already had. */
    /* #967 B3 review: `switched` — the owner opened another project and this copy joined with a long code (U.beforePause):
       it has ended, and a new code is the way back. */
    /* #1091: a watch-only copy keeps nothing (its next open or Leave deletes it) — said instead of "your copy is kept". */
    if (s.ended && C.watchOnly && C.watchOnly(s.gpid)) return U.banner(isPhoneNow() ? 'Ended · watch only, not kept' : 'Sharing has ended: it was shared with you to watch only, so no copy is kept', { warn: true });
    if (s.ended) return U.banner(s.ended === 'removed'
      ? (isPhoneNow() ? 'Removed · your copy is kept' : 'You were removed from this project. Your copy stays on this device')
      : s.ended === 'switched'
      ? (isPhoneNow() ? 'Ended · ask for a new swap code' : hostNameOf(s) + ' opened another project. Your copy is kept; ask for a new swap code to rejoin')
      : (isPhoneNow() ? 'Sharing ended · your copy is kept' : 'Sharing has ended: your copy stays on this device'), { warn: true });
    /* §13.1 (S8 review): "Too many offline changes to hold — [Save my version as a copy]". */
    if (!s.isOwner && s.outboxFull) {
      /* 1176 leftover: …with no [Save my version] on a WATCH-ONLY copy (the adapter's watchOnly, the question its saveVersion
         asks), where the tap could only refuse. The words say what is true either way. */
      const keepsNone = !!(s.adapter && s.adapter.watchOnly && s.adapter.watchOnly());
      return U.banner(isPhoneNow() ? 'Too many offline changes' : 'Too many offline changes to hold. Editing waits until they are sent', keepsNone ? { warn: true } : {
        warn: true, action: isPhoneNow() ? 'Save mine' : 'Save my version',
        onAction: function () { if (s.adapter && s.adapter.saveVersion) s.adapter.saveVersion(s.myVersion()); }
      });
    }
    /* S6 (§14.7): the owner turned a reconnect away on version — say which side needs the update. */
    /* 📐 THE PHONE GETS THE SHORT SENTENCE (S6, photographed at 380 px). The pill is `100% − 140 px` wide so
       it clears the people chip — 240 px on a phone — and the long forms were cut mid-word ("Ezra is
       offline · reconnecting… y…", "Sam has a ne…" beside its own button), losing exactly the half that
       says what to do. Same facts, fewer words, on a phone only. */
    const short = isPhoneNow();
    if (!s.isOwner && versionNote) {
      return versionNote.why === 'guest-older'
        ? U.banner(short ? 'Your app is older' : versionLine(true, hostNameOf(s), ' to reconnect'), { warn: true, action: 'Update', onAction: function () { U.updateNow(); } })
        : U.banner(short ? hostNameOf(s) + ' needs to update' : versionLine(false, hostNameOf(s), '. Your copy will come back by itself'), { warn: true });
    }
    if (s.online === false) {
      /* S6: NOW there is a reconnect, so the banner may promise one — but only while one is really
         running for this copy. With Codes only, or a copy that came in by connection code (no room to
         find), there is none, and S3's sentence stays true. */
      if (recon && recon.gpid === s.gpid) {
        const n = owedOps(s);
        return U.banner(short
          ? 'Reconnecting to ' + hostNameOf(s) + '…' + (n ? ' (' + n + ' kept)' : '')
          : hostNameOf(s) + ' is offline · reconnecting… your changes are kept' + (n ? ' (' + n + ')' : ''), { warn: true });
      }
      return U.banner(short ? 'Offline · changes kept' : 'Offline: the live link dropped; your changes are kept on this device', { warn: true });   // #967: the short form
    }
    /* §14.7 on the owner's side: somebody newer knocked and was turned away. */
    if (s.isOwner && hostOlder) {
      return U.banner(hostOlder.name + (short ? ' is newer' : ' has a newer FreeMotion'), { warn: true, action: 'Update now', onAction: function () { U.updateNow(); },
        onClose: function () { if (hostOlder) newerClosed[hostOlder.key] = true; hostOlder = null; U.syncBanner(); }, closeLabel: 'Dismiss' });
    }
    const fl = C.presence && C.presence.followLabel ? C.presence.followLabel() : null;
    const follow = { onClose: function () { C.presence.unfollow(); }, closeLabel: 'Stop watching along' };
    /* ⚠️ A VIEWER WHO FOLLOWS IS TOLD SO, AND GETS THE × (S5 review). The view-only line returned before
       Follow was ever asked about, so the person most likely to follow — a client watching the edit —
       saw the playhead start moving by itself under a banner that said nothing about it and offered
       nothing to press. Both facts are true, so the banner says both. */
    /* #967 B5 (J4-15): "ask for edit access" had nothing to press — now it is a button, and the line says where the ask
       stands. A Commenter can ask too, and is told what a Commenter can do rather than "View only". */
    if (!s.isOwner && (s.role === 'viewer' || s.role === 'commenter')) {
      if (!fl) return askBanner(s, short);
      /* #967 B5 review: …and watching along KEEPS the Ask. The follow line replaced the ask banner whole, so the person
         most likely to watch — a client watching the edit — had nothing to press, while an edit they tried was refused
         with "ask for edit access". The phone says it shorter ("Watching Ezra") so both fit on the row. */
      const fa = { onClose: follow.onClose, closeLabel: follow.closeLabel };
      if (!askWaiting(s)) { fa.action = 'Ask to edit'; fa.actionShort = 'Ask'; fa.onAction = function () { U.askEdit(); }; }
      return U.banner(roleLead(s) + ' · ' + (short ? C.presence.followLabel(true) : fl), fa);
    }
    if (C._pendingReload && C._pendingReload()) return U.banner('Update ready. It applies once sharing ends');
    /* Lowest: what he chose to do, below what the session is telling him. */
    if (fl) return U.banner(fl, follow);
    return U.hideBanner();
  };

  function cardOf(pid) {
    const list = (FM.projects && FM.projects.list && FM.projects.list()) || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === pid) return list[i];
    return null;
  }
  function hostNameOf(s) { return hostNameFor(s && s.gpid); }
  function hostNameFor(gpid) {
    const c = gpid ? cardOf(gpid) : null;
    return cleanName(c && c.collab && c.collab.hostName) || 'The owner';
  }
  function owedOps(s) {
    let n = 0;
    try { (s._outstanding ? s._outstanding() : []).forEach(function (e) { n += e.n || 0; }); } catch (e) {}
    return n;
  }

  /* ═══ S6 · AUTOMATIC RECONNECT (§13.5, §12.2 "offline ─retry─▶ finding") ═══════════════════════════
   * A guest whose link went — its own phone locked, the owner's did, the Wi-Fi changed — keeps editing
   * (the outbox, §13.1) and finds the room again on its own: the rendezvous of the link or the code it
   * joined with, and its MEMBER TOKEN instead of a knock (D5). Every 3 s for two minutes, every 10 s to
   * ten, every 30 s after that; at once on a foreground, an `online`, or the owner's `here`.
   * The same machine runs when a linked copy is OPENED (§12.4 "guest reload recovery"): there is no
   * session yet, and the connection is handed to `C.reopen` instead of to the session that dropped it.
   * A copy that joined by connection code has no room to find, so it has no reconnect — the banner then
   * keeps S3's sentence, which does not promise one. */
  /* S6 review: a member comes back through the room's HUB, with its own token — never through the link or
     the code, which anybody holding them could read and answer (collab-signal.js "the members' room"). */
  function reconTarget(card) {
    const c = card && card.collab;
    if (!c || c.ended || typeof c.tok !== 'string' || typeof c.rid !== 'string' || typeof c.hub !== 'string') return null;
    return { hub: c.hub, rid: c.rid, tok: c.tok };
  }
  function stopRecon() {
    const R = recon;
    recon = null;
    if (!R) return;
    R.stopped = true;
    /* The copy's lock goes with its reconnect — unless the reconnect succeeded, and the session now holds it. */
    if (!(C.session && !C.session.isOwner && C.session.gpid === R.gpid)) dropLock(guestLock(R.gpid));
    R.awaiting = false;
    clearTimeout(R.timer);
    if (R.attempt) { const a = R.attempt; R.attempt = null; a.cancel(); }
    if (R.rv) { try { R.rv.stop(); } catch (e) {} }
    unwatchDocIfIdle();
    if (R.mode === 'reopen' && !C.session) U.syncBanner();   // the "reconnecting" line was about this one
  }
  U._recon = function () { return recon; };
  /* Test seam, as `U._knockWait` is: how long a copy waits between two asks while the owner's FreeMotion is the older one (#1343). */
  let versionWait = 300000;
  U._versionWait = function (ms) { versionWait = ms == null ? 300000 : ms; return versionWait; };

  function startRecon(gpid, mode) {
    if (recon && recon.gpid === gpid && !recon.stopped) { recon.kick('again'); return recon; }
    stopRecon();
    otherTab = null;
    if (!U.labsOn() || C.signal.codesOnly()) return null;
    const t = reconTarget(cardOf(gpid));
    if (!t) return null;
    const LIM = C.LIMITS || {};
    const R = recon = { gpid: gpid, mode: mode, started: Date.now(), timer: null, attempt: null, rv: null, room: null, tries: 0, step: null, stopped: false, last: null };
    function delay() {
      const e = Date.now() - R.started;
      return e < (LIM.RETRY_FAST_FOR || 120000) ? (LIM.RETRY_FAST || 3000)
        : e < (LIM.RETRY_MID_UNTIL || 600000) ? (LIM.RETRY_MID || 10000) : (LIM.RETRY_SLOW || 30000);
    }
    R.delay = function () { return R.forUpdate ? versionWait : delay(); };
    function schedule() { if (R.stopped) return; clearTimeout(R.timer); R.timer = setTimeout(go, R.delay()); }
    /* #1343 (a): THEIR FreeMotion IS THE OLDER ONE, so nothing on this device can put it right and asking every three seconds only knocks on
       a door that cannot open. It listens instead: an owner who updates comes back with a `here`, which kicks this at once (onHere, below), and
       a slow ask covers a `here` that was missed. It used to stop for good, and said "needs an update" long after they had updated, until
       the project was opened again. */
    R.waitForUpdate = function () { if (R.stopped) return; R.awaiting = false; R.forUpdate = true; schedule(); };
    function go() {
      if (R.stopped || R.attempt || !R.rv) return;
      clearTimeout(R.timer); R.timer = null;
      R.awaiting = false;
      const c = (cardOf(gpid) || {}).collab || {};
      const tok = C.signal.fromB64url(c.tok);
      if (!tok || tok.length !== 16) { stopRecon(); U.syncBanner(); return; }
      R.tries++;
      R.step = 'offer';
      const me = U.getProfile() || {};
      const a = R.attempt = C.signal.dial({
        rv: R.rv, room: R.room, key: tok, mode: 'tok', rid: c.rid, nm: me.name, cl: me.color,
        onStep: function (st) { if (R.attempt === a) R.step = st; }
      });
      a.then(function (res) {
        if (R.attempt !== a || R.stopped) { try { res.link.close(); } catch (e) {} return; }
        R.attempt = null;
        connect(res);
      }, function (e) {
        if (R.attempt !== a || R.stopped) return;
        R.attempt = null;
        const why = (e && e.why) || '';
        R.last = why;
        /* ⚠️ ONLY A REFUSAL THE OWNER SIGNED ENDS THE COPY (S6 review). `auth` used to, as "a token the owner
           no longer knows" — but the owner's own handshake timeout, a crypto hiccup and a wrong MAC all go
           out as `auth` too, so a phone that locked mid-handshake was cut loose for good, and anybody who
           could answer the offer first could say "removed" and be believed. A removal is now signed with
           the member's own token (collab-signal.js `failSigned`); everything else is asked again. */
        if ((why === 'removed' || why === 'ended') && e.proven) { stopRecon(); endCopy(gpid, why); return; }
        schedule();
      });
    }
    /* A foreground, an `online` or a `here`: an offer still waiting for its answer went to nobody, so it is
       dropped and a fresh one sent now. One that already has its answer is left to finish. */
    R.kick = function () {
      if (R.stopped || !R.rv) return;
      R.rv.kick();
      if (R.attempt) {
        if (R.step !== 'offer' && R.step !== 'offered') return;
        const a = R.attempt; R.attempt = null; a.cancel();
      }
      go();
    };
    /* ⚠️ "BACK IN SYNC" WAITS FOR THE OWNER'S WELCOME (S6 review). It was said the moment the link was
       handed over — before the owner had read the hello, so a reconnect he then turned away (full, or
       an older build) read "Back in sync with Ezra" and then the opposite, every three seconds for as
       long as the room stayed full. Now the hello goes out, the reconnect waits (`awaiting`), and the
       session's welcome is what says it (U.onWelcome). A refusal closes the link, which starts it again. */
    function connect(res) {
      const s = C.session;
      if (s && !s.isOwner && s.gpid === gpid && !s.ended) {
        R.awaiting = true;
        s.setLink(res.link);
        s.setLiveness(true);
        s.setOnline(true);
        return;
      }
      if (C.session || currentPid() !== gpid) { try { res.link.close(); } catch (e) {} stopRecon(); return; }
      const c = (cardOf(gpid) || {}).collab || {};
      const me = U.getProfile() || {};
      joinBusy++;
      R.awaiting = true;
      C.reopen({
        link: res.link, gpid: gpid, role: c.role || 'editor', mid: c.mid || 'g', sid: c.sid || gpid,
        name: me.name, color: me.color, mk: me.mk || undefined, dev: isPhoneNow() ? 'phone' : 'pc', app: C.signal.appVersion(),
        fallbackLive: true
      }).then(function (r) {
        if (!r) { R.awaiting = false; try { res.link.close(); } catch (e) {} schedule(); return; }
        if (r.session && r.session.setLiveness) r.session.setLiveness(true);
      }, function () { R.awaiting = false; try { res.link.close(); } catch (e) {} schedule(); })
        .then(function () { joinBusy = Math.max(0, joinBusy - 1); });
    }
    function back() {
      if (!R.awaiting || R.stopped) return;
      R.awaiting = false;
      try { if (FM.projects.patchCollab) FM.projects.patchCollab(gpid, { seen: Date.now() }); } catch (e) {}
      versionNote = null;
      stopRecon();
      U.syncBanner();
      if (FM.toast) FM.toast('Back in sync with ' + hostNameOf(C.session), 2200);
    }
    R.back = back;
    takeLock(guestLock(gpid)).then(function (mine) {
      if (R.stopped) return null;
      if (!mine) { stopRecon(); otherTab = gpid; U.syncBanner(); return null; }
      return C.signal.memberRoom(t.hub, t.rid, t.tok);
    }).then(function (room) {
      if (R.stopped || !room) return;
      R.room = room;
      R.rv = C.signal.Rendezvous({ role: 'guest', rooms: [R.room], onHere: function () { R.forUpdate = false; R.kick(); } });   // #1343: they are (back) up, maybe updated
      R.rv.start();
      watchDoc();
      go();
    }, function () { stopRecon(); U.syncBanner(); });
    U.syncBanner();
    return R;
  }

  /* The owner ended the session, removed this device, or no longer knows its token (`lost`): the copy
     stops being a copy of anything live. In a session, it says so and stays on screen; with no session
     (a reopen that was turned away) this IS the "next open" §12.3 detaches on. */
  function endCopy(gpid, why) {
    try { if (FM.projects.patchCollab) FM.projects.patchCollab(gpid, { ended: why }); } catch (e) {}
    const s = C.session;
    if (s && !s.isOwner && s.gpid === gpid) {
      if (!s.ended) {
        s.ended = why === 'removed' ? 'removed' : 'ended';
        s.active = false;
        if (why === 'lost') {
          if (C.presence) { try { C.presence.detach(); } catch (e) {} }
          if (FM.toast) FM.toast('This invite no longer works. Ask ' + hostNameOf(s) + ' for a new link. Your copy stays on this device.', 4200);
        } else if (s.adapter && s.adapter.onEnd) { try { s.adapter.onEnd(s.ended); } catch (e) {} }
      }
      U.syncBanner();
      return null;
    }
    return detachEnded(gpid, why);
  }
  function detachEnded(gpid, why) {
    if (joinBusy || !FM.projects || !FM.projects.detachLinked) return null;
    const card = cardOf(gpid);
    const name = cleanName(card && card.collab && card.collab.hostName) || 'The owner';
    /* #1091: a watch-only copy whose room is over does not become his own — it goes, clips and all, and that is said. */
    if (C.watchOnly && C.watchOnly(gpid)) {
      joinBusy++;
      return C.dropCopy(gpid, card && card.collab && card.collab.sid).then(function () {
        if (FM.toast) {
          FM.toast((why === 'removed' ? name + ' removed you' : why === 'left' ? 'You left' : why === 'lost' ? 'That shared project can no longer be reached' : name + ' stopped sharing')
            + '. It was shared with you to watch only, so the copy was deleted from this device', 3800);
        }
        return null;
      }, function () { return null; }).then(function (r) { joinBusy = Math.max(0, joinBusy - 1); return r; });
    }
    joinBusy++;
    return FM.projects.detachLinked(gpid).then(function (nid) {
      if (nid && FM.toast) {
        FM.toast(why === 'removed' ? name + ' removed you. This is now your own copy'
          : why === 'left' ? 'You left. This is now your own copy'
          : why === 'lost' ? 'That shared project can no longer be reached. This is now your own copy'
          : name + ' stopped sharing. This is now your own copy', 3800);
      }
      return nid;
    }, function () { return null; }).then(function (r) { joinBusy = Math.max(0, joinBusy - 1); return r; });
  }

  /* ── what the session tells the UI (collab-bridge.js / collab-core.js) ─────────────────────────── */
  U.onOffline = function () {
    const s = C.session;
    /* `active` false is a session being STOPPED (a leave, a switch) whose own link close lands here on the
       way out — not a wire that went. */
    if (!s || s.isOwner || s.ended || s.active === false || !s.gpid || versionNote) return;
    startRecon(s.gpid, 'live');
  };
  U.onEnded = function (why) {
    const s = C.session;
    if (s && !s.isOwner && s.gpid) { try { if (FM.projects.patchCollab) FM.projects.patchCollab(s.gpid, { ended: why === 'removed' ? 'removed' : 'ended' }); } catch (e) {} }
    stopRecon();
  };
  /* #967: the session came back online on the link it already had (a silence that ended — collab-session.js liveTick),
     not through this reconnect: the reconnect has nothing left to do, and a second link would only displace the first. */
  U.onOnline = function () {
    const s = C.session;
    if (recon && recon.mode === 'live' && !recon.awaiting && s && !s.isOwner && s.gpid === recon.gpid) { stopRecon(); U.syncBanner(); }
  };
  /* The owner admitted a reconnect's hello: NOW it is back in sync (S6 review). */
  U.onWelcome = function () {
    const s = C.session;
    rememberRights(s);                           // #1091: a welcome back carries the role the owner holds for this device
    if (recon && recon.awaiting && s && !s.isOwner && s.gpid === recon.gpid && recon.back) recon.back();
  };
  /* A `deny` AFTER the handshake — the owner's answer to a reconnect's hello (§14.7, §22). */
  U.onDeny = function (why) {
    const s = C.session;
    if (!s || s.isOwner) return;
    if (why === 'removed' || why === 'ended') { stopRecon(); endCopy(s.gpid, why); return; }
    if (why === 'guest-older' || why === 'host-older') {
      versionNote = { why: why };
      if (why === 'host-older' && recon && recon.gpid === s.gpid) recon.waitForUpdate(); else stopRecon();
      const ep = s.endpoint ? s.endpoint() : null;
      if (ep) { try { ep.close(); } catch (e) {} }
      U.syncBanner();
    }
    /* full / declined / busy: the owner closes this link in a moment and the reconnect carries on. */
  };
  /* #967 B3 review: A SWITCH ENDS IT FOR SOMEBODY WHO JOINED WITH A LONG CODE — SO THEY ARE TOLD IT ENDED. collab-core.js
     asks this just before a project switch stands the session down `paused`. `paused` means "back when he reopens it",
     and for a member with a token that is true; for somebody let in with a connection code it never is — nothing brings
     them back, and after his Open anyway they sat on "Offline · changes kept" for good (measured 142 s), still editing,
     their sticky "You're in" still up. So they get the end the question promised them, with its reason (`switched`,
     collab-bridge.js says it), and the count goes on the room for the resume's toast (U.onDetach, resumeHost). */
  let pauseCoded = null;
  U.beforePause = function (s) {
    pauseCoded = null;
    if (!s || !s.isOwner || !C.active || s.active === false) return;
    let n = 0;
    (s.peerIds ? s.peerIds() : []).forEach(function (mid) {
      if (!Object.prototype.hasOwnProperty.call(byCode, mid)) return;
      n++;
      try { if (s.sendMsg) s.sendMsg(mid, { t: 'bye', why: 'switched' }); } catch (e) {}
    });
    pauseCoded = n;
  };
  U.onDetach = function (s) {
    forgetPeerNotes();                         // #967: per-person notes die with the session (see forgetPeerNotes)
    setAsk(null);                              // #967 B5 review: an ask belongs to its session — and must not keep it in memory
    /* #967 B3: A ROOM LEFT BY OPENING ANOTHER PROJECT SAYS SO. The switch stands the session down `paused` and keeps the
       room; the mark is what tells a later reload onto this project (the boot landing in the editor) that he had LEFT it —
       so it asks “Carry on sharing?” — from a page that went away while the room was live, which carries no mark and comes
       back sharing as a refresh always has. Cleared when the room is live again (afterArm). */
    const coded = pauseCoded; pauseCoded = null;
    if (s && s.isOwner && s.pid && s.stopWhy === 'paused' && hasRoom(s.pid)) {
      const r = useRoom(s.pid, false);
      /* …and (review) how many were in by a long code when it stood down — the resume's toast says it to them only. */
      if (r) { r.paused = Date.now(); if (coded != null) r.coded = coded; else delete r.coded; saveRoom(s.pid, r); }
    }
    applyRoleClasses();                        // S7: no session, no role — the editor is his again
    if (s && s.isOwner && s.pid) dropLock(hostLock(s.pid));
    if (s && !s.isOwner && s.gpid && !(recon && recon.gpid === s.gpid && !recon.stopped)) dropLock(guestLock(s.gpid));
    if (!s || s.isOwner) {
      stopCkpt();
      /* #921 clause 19: THE SWAP CODE LIVES AS LONG AS THE ROOM IT WAS MADE FOR. A project switch stands the session down
         `paused` and keeps the room — so a code he has sent waits too, bound to its project (link._pid): a friend who
         answers it while he looks at B gets in when he reopens A. Dropping it here (an earlier fix) closed the friend's
         connection and his paste back on A sat on Connecting… and failed. B can never use it: drawCodeStep drops an offer
         made for another project and hostConnect refuses one. An END takes the code with the room, and an exchange IN
         FLIGHT goes with the session it was started in — it would admit into one that no longer exists. */
      if (!(s && s.stopWhy === 'paused') || connecting || sasPending) dropOffer();
      stopHostRelay(); dropWake(); ridMid = Object.create(null); waived = Object.create(null); hostOlder = null;
      cancelKnocks(s && s.stopWhy === 'paused' ? 'paused' : 'ended');
    }
    if (recon && (!s || recon.gpid === s.gpid || recon.mode === 'live')) stopRecon();
    if (wakeLock && !wantWake()) dropWake();   // S8 review: a guest's download lock goes with its session too
    versionNote = null;
    newerClosed = Object.create(null);         // #1343: the next session asks afresh
    keepNote = false;                          // #1255: the keep-open line belongs to the sharing that just ended
    unwatchDocIfIdle();
    /* #967: a guest who opens another project has left the live session — said, like Leave and the Labs switch say it.
       (Leave and the switch say it themselves, once the copy has been made; a session the owner had already ended has
       its own banner.) */
    if (s && !s.isOwner && s.stopWhy === 'paused' && !s.ended && FM.toast) FM.toast('You left ' + hostNameOf(s) + '’s project. Your copy is kept', 3000);
    /* queue 945: the Friends block redraws to what is true now — never through U.share, which would arm again. */
    U.friendsBar();
    if (fhostLive()) U.renderFriends(fhost);
    /* #967: THE BANNER GOES WITH THE SESSION. A red "Offline — the live link dropped" set while the session stopped
       outlived the detach and sat on the guest's own, unshared project — measured 15 s later: no session, no collab
       record, banner still up. Said from what is true now. */
    U.syncBanner();
  };

  /* ═══ S6 · RESUME ON REOPEN (§12.1 "paused ─reopened─▶ arming", §12.4 guest recovery) ═══════════════
   * Called on the turn after every `history.reset()` — a project open, an import, the boot — and it asks
   * one question first: is Labs on. With it off nothing below runs (§23). With it on: a project this
   * device is sharing starts sharing again (Stop sharing is what deletes the host record, so a record
   * means he never stopped); a copy of somebody else's starts finding its owner; a copy whose owner ended
   * it or removed this device becomes his own. */
  U.afterReset = function () {
    if (!U.labsOn() || resumeT) return;
    resumeT = setTimeout(function () { resumeT = null; try { U.resumeOpen(); } catch (e) { C.lastError = e; } }, 0);
  };
  U.resumeOpen = function () {
    if (!U.labsOn() || !installed) return null;
    /* #967: NOTHING RESUMES BEFORE THE BOOT HAS DECIDED WHERE IT LANDS. The boot's FIRST history.reset() (app.js, before
       storage.load() resolves) asks this on the next turn — and Home is not open yet then, although the boot is about to
       open it, so a kept room passed the Home check below and armed behind Home on every cold launch (measured: resumeOpen
       at 185 ms with Home closed, Home open at 204 ms, C.share at 234 ms behind it, LIVE on the relays before a tap). The
       boot says when it has landed (U.afterBoot, or U.markBooted when the load failed), and asks again from there. */
    if (!booted) return null;
    const fromBoot = bootResume;               // #967 B3: this resume is the boot's own — see the room below
    bootResume = false;
    const pid = currentPid();
    if (recon && recon.mode === 'reopen' && recon.gpid !== pid) stopRecon();
    /* S8 review: …nor while a Leave is still copying this project into his own — the card is already marked
       left, and a resume now would start a SECOND copy of it beside the first. */
    if (!pid || C.session || joinBusy || (C.leaving && C.leaving())) return null;
    const card = cardOf(pid);
    if (card && card.collab) {
      if (card.collab.ended) return detachEnded(pid, card.collab.ended);
      const R = startRecon(pid, 'reopen');
      if (!R) U.syncBanner();                  // S8 review: a copy with no way back says so (see syncBanner)
      return R;
    }
    /* #967: NO SHARING AGAIN BEHIND HOME. At a cold launch the app lands on Home (#942) with the last project loaded
       behind it — and a kept room re-armed there, before he had touched anything: LIVE on the public relays, its toast
       spent under the splash. A kept room resumes when he actually OPENS that project — Home closing onto it
       (U.afterHomeClose) — never while Home is what he is looking at. Going Home DURING a session is not this: that
       session never stood down, so there is nothing to resume. */
    if (FM.home && FM.home.isOpen && FM.home.isOpen() && hasRoom(pid)) {
      /* #967 B3 review: a boot that lands on Home is an app opened afresh, not a refresh in the middle of sharing — the
         room is marked, so no later reload onto this project can put it live without the question (markPaused). */
      if (fromBoot) markPaused(pid);
      return null;
    }
    const room = loadRoom(pid);
    /* #967 B3 (his pick, A): A PROJECT HE SHARED BEFORE ASKS — “Carry on sharing?” [Share again] [Not now]. It re-armed by
       itself on the old link with a 2.6 s toast, which is half of "you can never turn it off on any project ever". The
       one resume that does not ask is a reload that lands back in the editor onto a room that was LIVE when the page went
       (no pause mark): a refresh in the middle of sharing is not reopening anything, and it still comes back sharing. */
    if (room) return (fromBoot && !room.paused) ? resumeHost(pid, room) : askResume(pid);
    U.syncBanner();                            // #967: a plain project of his own — no banner from the one before it
    return null;
  };
  /* “Carry on sharing “<name>”?” — once per opening, never behind Home, and never for a project another tab is sharing
     (that tab's sharing is not this one's to carry on or stop: said the way the resume always said it). Share again is
     the resume as it was; Not now is Stop sharing — the room goes, and the old link and code with it. A question that
     another ask REPLACED (ask.js answers it null, with the new one already up) chose nothing, and nothing changes.
     #967 B3 review — TWO WAYS THE QUESTION WAS ANSWERED WITHOUT HIM:
     1. A reload while it was up put the project LIVE by itself. Only a switch marked the room paused, so a room that was
        live when the app died (then relaunched, opened, asked) came back from the reload unmarked — read as a refresh in
        the middle of sharing, and resumed. Putting the question up marks the room: a reload asks again.
     2. A tap on the dim area, or Escape, counted as Not now — the room and every link and code he had handed out, gone
        for good, by the gesture that puts any other pop-up away. Only the Not now BUTTON stops sharing now (ask.js
        `cancelValue`); a dismissal is no answer: the room stays kept and paused, and the next opening asks again. */
  function markPaused(pid) {
    const r = loadRoom(pid);                 // the record on disk is what a reload reads — not a copy held in memory
    if (!r || r.paused) return;
    r.paused = Date.now();
    saveRoom(pid, r);
    if (hostRoom && hostRoomPid === pid) hostRoom.paused = r.paused;
  }
  function askResume(pid) {
    if (resumeAsk && resumeAsk.pid === pid) return resumeAsk.p;
    if (!U.getProfile()) return null;
    const still = function () {
      return U.labsOn() && !C.session && currentPid() === pid && hasRoom(pid) && !(FM.home && FM.home.isOpen && FM.home.isOpen());
    };
    const a = { pid: pid, p: null };
    a.p = sharedElsewhere(pid).then(function (away) {
      if (away) { if (FM.toast) FM.toast(OTHER_TAB + '. This one is not sharing', 3600); return null; }
      /* Another question already up is not replaced by this one (ask.js answers the one it replaces as Cancel): the room
         stays as it is — kept, not live, SHARED · paused on Home — and the next opening asks. */
      if (!still()) return null;
      markPaused(pid);                         // review 1: from here on, a reload onto it asks — it never resumes by itself
      if (FM.ask.isOpen && FM.ask.isOpen()) return null;
      /* “Short code”, not “code”: the resume's own toast talks about the LONG codes people swap one to one, which do not
         carry over — one word for each, or the two sentences read as contradicting each other (review). */
      return FM.ask({
        title: 'Carry on sharing “' + nameOfPid(pid) + '”?',
        message: 'Share again lets people back in with the same link and short code. Not now stops sharing. The old link and short code stop working.',
        ok: 'Share again', cancel: 'Not now', cancelValue: false
      }).then(function (yes) {
        if (yes === true) {
          const r = still() ? loadRoom(pid) : null;
          return r ? resumeHost(pid, r) : null;
        }
        if (yes !== false) return null;        // review 2: the dim area, Escape, or a replacing ask — no answer, nothing changes
        if (!hasRoom(pid) || (C.session && C.session.isOwner && C.session.pid === pid)) return null;
        stopSharingNow(pid);
        if (fhostLive()) U.renderFriends(fhost);
        if (FM.toast) FM.toast('Sharing stopped. The old link and short code no longer work', 2800);
        return false;
      });
    });
    resumeAsk = a;
    const done = function () { if (resumeAsk === a) resumeAsk = null; };
    a.p.then(done, done);
    return a.p;
  }
  /* ═══ #967 B3 · ASK BEFORE A SWITCH CUTS SOMEBODY OFF (his pick 4, A) ═══════════════════════════════════════════════
   * Opening another project stands the session down. People who came in by the link or the short code hold a member token
   * and come back by themselves when it resumes; somebody let in with a CONNECTION CODE holds nothing — for them the switch
   * is the end, and they need a new code. So while such a person is in, Home asks before it opens another project; and a
   * friend who joined that way is asked the same about their own side. The question, or null when there is nothing to ask. */
  function namesOf(list) {
    return list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }
  U.switchAsk = function () {
    if (!U.labsOn()) return null;
    const s = C.session;
    if (!s || !C.active || s.active === false) return null;
    const q = { title: 'Open another project?', ok: 'Open anyway', cancel: 'Stay', danger: true };
    if (s.isOwner) {
      const who = (s.peerIds ? s.peerIds() : []).filter(function (mid) { return Object.prototype.hasOwnProperty.call(byCode, mid); })
        .map(function (mid) { return nameOfMid(s, mid); });
      if (!who.length) return null;
      q.message = namesOf(who) + ' joined with a swap code. Opening another project ends it for them; they’ll need a new swap code.';
      return q;
    }
    if (s.ended) return null;
    const card = cardOf(s.gpid);
    if (reconTarget(card) && !C.signal.codesOnly()) return null;   // a member: the copy finds its owner again by itself
    const host = cleanName(card && card.collab && card.collab.hostName);
    q.message = 'You joined ' + (host ? host + '’s' : 'this') + ' project with a swap code. Opening another project ends it for you; you’ll need a new swap code.';
    return q;
  };
  /* Resolves true to go ahead. Home's every way into another project asks this first (home.js leaveOk). */
  U.confirmSwitch = function () {
    const q = U.switchAsk();
    return q ? FM.ask(q).then(function (yes) { return !!yes; }) : Promise.resolve(true);
  };
  /* #967 B3 (J4-11): the projects that have save points, for Home's “Earlier versions…” — shown only where there is one. */
  U.versionPids = function () {
    if (!FM.storage || !FM.storage.collabKeys) return Promise.resolve(new Set());
    return FM.storage.collabKeys('collab:ckpt:').then(function (keys) {
      const out = new Set();
      (keys || []).forEach(function (k) {
        const rest = String(k).slice('collab:ckpt:'.length), i = rest.lastIndexOf(':');
        if (i > 0) out.add(rest.slice(0, i));
      });
      return out;
    }, function () { return new Set(); });
  };
  /* #967 B3 review: the projects ANOTHER FreeMotion tab or window is sharing right now — the tab holding a project's host
     lock is the one sharing it (sharedElsewhere). Home read every kept room as “SHARED · paused”, so a project live in the
     installed app, with people in it, was badged paused in a browser tab beside it. Locks this tab holds, or is still
     letting go of, are this tab's. */
  U.sharedAway = function () {
    const L = navigator.locks;
    if (!L || typeof L.query !== 'function') return Promise.resolve(new Set());
    const letting = Object.keys(releasing).map(function (k) { return releasing[k]; });
    return Promise.all(letting).then(function () { return L.query(); }).then(function (q) {
      const out = new Set(), pre = hostLock('');
      ((q && q.held) || []).forEach(function (h) {
        const n = h && h.name;
        if (typeof n === 'string' && n.indexOf(pre) === 0 && !locks[n]) out.add(n.slice(pre.length));
      });
      return out;
    }, function () { return new Set(); });
  };

  /* Home closed onto a project (home.js close): a kept room that waited behind Home resumes now. Nothing with Labs off,
     and nothing unless this project really has a kept room and no session is running. */
  U.afterHomeClose = function () {
    if (!U.labsOn() || !installed || C.session || resumeT) return;
    const pid = currentPid();
    if (!pid || !hasRoom(pid)) return;
    const lc = cardOf(pid);
    if (lc && lc.collab) return;
    U.afterReset();
  };
  function resumeHost(pid, room) {
    const p = U.getProfile();
    if (!p) return null;
    hostRoom = room; hostRoomPid = pid;
    return takeLock(hostLock(pid)).then(async function (mine) {
      if (!mine) { if (FM.toast) FM.toast(OTHER_TAB + '. This one is not sharing', 3600); return false; }
      if ((await ownIds()) === null) { dropMine(pid); return false; }   // #1371
      return checkpoint(pid, 'resume').then(function () { return true; });
    }).then(function (go) {
      if (!go) return null;
      /* #967: …and Home is asked AGAIN here, at the last moment. The lock and the checkpoint are both asynchronous, and
         Home can open while they run (the boot, or him going back to it) — the check in resumeOpen was only true when
         it was asked. Behind Home the room waits for Home to close onto the project (U.afterHomeClose). */
      const homeUp = !!(FM.home && FM.home.isOpen && FM.home.isOpen());
      if (C.session || currentPid() !== pid || !U.labsOn() || homeUp) {
        dropMine(pid);
        return null;
      }
      /* #967 B3 review: read before afterArm takes the pause mark off — how many had joined with a long code when a switch
         stood this room down (U.beforePause). A number only when this app saw the switch; otherwise nobody knows. */
      const coded = typeof room.coded === 'number' ? room.coded : null;
      C.share({ ownerInfo: { name: p.name, color: p.color }, sid: room.sid, midFloor: room.midTop || 0 });
      afterArm();
      /* #967: "people can reconnect" is true only of people who came in by the link or the short code — they have a
         member token and come back through the hub. Somebody who joined with a connection code has neither, and was
         told nothing while this promised they could come back.
         #967 B3 review: …and after Share again, right under “the same link and short code”, a line about codes to a room
         nobody had joined read as the question contradicting itself. It names the LONG code, and it is said when somebody
         had joined with one — or when nobody can know (a refresh, an app that died while sharing). */
      const back = Object.keys(room.members || {}).length;
      if (FM.toast) FM.toast(back ? 'Sharing is on again. People can reconnect'
        : coded === 0 ? 'Sharing is on again'
        : 'Sharing is on again. Anyone who joined with a swap code needs a new one', 2600);
      return C.session;
    });
  }

  /* ═══ S6 · THE INVITE THAT OPENED THE APP (§14.2, §19.7) ══════════════════════════════════════════
   * collab-core.js stashed `#j=` at parse time; this picks it up once Home has booted. In order: the iOS
   * landing card (an invite opened in Safari on an iPhone is almost always meant for the installed app,
   * whose storage Safari cannot see), then Labs, then the profile, then the Join sheet — filled in, and
   * waiting for one tap on Join (S6 review: an address bar is not a tap — see drawJoin). */
  function readPendingJoin() {
    try {
      const p = JSON.parse(localStorage.getItem('fm.pendingJoin') || 'null');
      if (p && typeof p.at === 'number' && (typeof p.j === 'string' || typeof p.c === 'string')) return p;
    } catch (e) {}
    return null;
  }
  function clearPendingJoin() { try { localStorage.removeItem('fm.pendingJoin'); } catch (e) {} }
  U.pendingJoin = readPendingJoin;
  /* #967: "NOT NOW" THREW THE INVITE AWAY. Not now on the Labs card, Cancel on the name prompt or on the filled-in Join
     sheet all deleted fm.pendingJoin, with no word — a newcomer who stepped back to look around first had lost it, and
     nothing said to find the message again. It is kept for its normal day (PENDING_JOIN), marked put away so the next
     launch does not push the same card at him again, and he is told what brings it back: the link, tapped again
     (collab-core.js stashes it afresh, unmarked). */
  function putAwayPendingJoin() {
    const p = readPendingJoin();
    if (!p) return false;
    try { localStorage.setItem('fm.pendingJoin', JSON.stringify(Object.assign({}, p, { put: Date.now() }))); } catch (e) {}
    if (FM.toast) FM.toast('Tap the link again when you’re ready', 2800);
    return true;
  }

  /* iOS, and not the installed app. iPadOS reports itself as a Mac, so a Mac with a touch screen is one. */
  U.isIosBrowser = function (nav, standalone) {
    const n = nav || navigator;
    const ua = String(n.userAgent || '');
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (n.maxTouchPoints || 0) > 1);
    if (!ios) return false;
    const sa = standalone != null ? !!standalone
      : (!!n.standalone || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
    return !sa;
  };
  let iosProbe = null;                       // test seam: {nav, standalone}
  U._iosProbe = function (p) { iosProbe = p || null; return iosProbe; };

  /* app.js, once the boot has landed — on Home, or back in the editor on a reload inside the session. The resume the boot's
     own history.reset() asked for was held until now (resumeOpen, #967); asked again here, it resumes a kept room only
     when the boot landed in the editor, and behind Home it waits for Home to close onto the project. */
  U.afterBoot = function () {
    booted = true;
    bootResume = U.labsOn();                   // #967 B3: the resume this asks for is the boot's (resumeOpen) — none with Labs off
    try { return U.resumePendingJoin(); }
    finally { U.afterReset(); }
  };
  /* The boot's other ending — the load failed and it landed on Home with a toast: nothing to resume, but everything
     opened after it must be able to. */
  U.markBooted = function () { booted = true; };
  /* Test seam: the one way a suite that has long since booted can stand where the boot's first reset stands. */
  U._booted = function (v) { if (v != null) booted = !!v; return booted; };

  U.resumePendingJoin = function (opts) {
    const o = opts || {};
    const pj = readPendingJoin();
    if (!pj) return null;
    const lim = (C.LIMITS && C.LIMITS.PENDING_JOIN) || 86400000;
    const age = Date.now() - pj.at;
    if (!(age >= -60000 && age < lim)) { clearPendingJoin(); return null; }
    if (pj.put && !o.again) return null;          // #967: he put it away — kept, not pushed at him on every launch
    /* S6 review: a short code comes back here too — [Update] on a join typed as a code stashes it — and it
       was typed on THIS device, so it never needs the iPhone landing card. */
    const code = typeof pj.c === 'string' ? C.signal.normRoomCode(pj.c) : null;
    const target = code ? { kind: 'code', code: code } : C.signal.roomFromJ(pj.j);
    if (!target) { clearPendingJoin(); return null; }
    const link = code ? C.signal.fmtRoomCode(code) : C.signal.linkFromJ(pj.j);
    const ios = iosProbe ? U.isIosBrowser(iosProbe.nav, iosProbe.standalone) : U.isIosBrowser();
    if (!o.here && ios && !code) return landingCard(link, o);
    if (!U.labsOn()) return labsCard(o);
    standDownEnded();
    if (C.session) {
      clearPendingJoin();
      if (FM.toast) FM.toast(C.session.isOwner ? 'You’re sharing a project right now. Stop sharing it before joining another' : 'You’re in a friend’s project. Leave it before joining another', 3200);
      return null;
    }
    if (hj3On()) return Promise.resolve(drawJoinHJ3({ prefill: link, fromPending: true }));   // #1255 HJ3, as U.join (Cancel keeps the invite, drawJoin's own close)
    return U.profile().then(function (p) {
      if (!p) { putAwayPendingJoin(); return null; }   // #967: kept for its day, and he is told how to come back to it
      return drawJoin(p, { prefill: link, fromPending: true });
    });
  };

  /* §19.7. Safari and the installed app are two storages on an iPhone: a join here makes a copy the app
     never sees. So the card offers the app first — copy the invite, open the app, paste — and Safari
     second. It is shown whether or not Labs is on HERE: the question is which app, not which setting.
     📐 …UNLESS THIS SAFARI HAS NEVER BEEN USED FOR FREEMOTION (#967 batch 2, his pick A — J1-5, J2-5). The friend he sends
     a link to has usually never heard of the app, and was told to copy an invite into an app they do not have. A Safari
     with no name set up and no project with anything in it leads with Join now; adding FreeMotion to the Home Screen is an
     optional step AFTER; and "I already have the app" is one tap away (a Safari can look fresh beside an installed app —
     the two storages are exactly the point of this card). `opts.app` forces the app card. */
  function landingCard(link, o, opts) {
    if (!(opts && opts.app) && freshBrowser()) return freshLandingCard(link, o);
    const c = openCard('collab-landing', { label: 'Open this invite in the FreeMotion app' });
    c.appendChild(el('h2', 'fm-ask-title', 'Open this in your FreeMotion app'));
    const lb = bodyOf(c);
    lb.appendChild(el('div', 'collab-sub', 'Joining in Safari keeps this copy separate from your FreeMotion app.'));
    /* ⚠️ STEP 3 USED TO BE "Tap Join, then Paste" (S6 review) — in an installed app with Labs off, which is
       the default, there was no Join anywhere until Live collaboration was on. #967 batch 2: there is now — Home's Join is a
       word, there with the feature off too, and it asks to turn it on itself — so the Settings step is gone. */
    const steps = el('ol', 'cl-steps');
    steps.appendChild(el('li', null, 'Tap Copy invite'));
    steps.appendChild(el('li', null, 'Open FreeMotion from your Home Screen'));
    steps.appendChild(el('li', null, 'On Home, tap profile → Join a friend’s project, then Paste'));
    lb.appendChild(steps);
    const acts = el('div', 'fm-ask-actions cl-acts');
    acts.appendChild(btn('fm-ask-cancel cl-here', 'Join here in Safari instead', function () {
      closeCard();
      U.resumePendingJoin(Object.assign({}, o || {}, { here: true }));
    }));
    const ci = btn('fm-ask-ok accent cl-copy', 'Copy invite', function () { copyPlain(link, 'Invite copied. Now open FreeMotion from your Home Screen', ci); });
    acts.appendChild(ci);
    c.appendChild(acts);
    return c;
  }
  function freshLandingCard(link, o) {
    const c = openCard('collab-landing', { label: 'Join your friend’s project' });
    c.classList.add('cl-fresh');
    let going = false;
    c._onclose = function () { if (!going) putAwayPendingJoin(); };   // Not now keeps it for its day, and says how to come back
    c.appendChild(el('h2', 'fm-ask-title', 'Join your friend’s project'));
    const lb = bodyOf(c);
    lb.appendChild(el('div', 'collab-sub', 'You’ve been invited to edit a FreeMotion project together, live. Tap Join now to open it right here in Safari.'));
    if (!U.labsOn()) lb.appendChild(el('div', 'collab-sub cl-small', 'Joining turns on Work with friends in this browser. You can turn it off any time.'));
    const after = el('div', 'cl-after');
    after.appendChild(el('div', 'cl-after-t', 'Optional, afterwards'));
    after.appendChild(el('div', 'collab-sub', 'Add FreeMotion to your Home Screen: Safari’s share menu, then Add to Home Screen. What you join here stays in Safari.'));
    lb.appendChild(after);
    lb.appendChild(btn('cs-slink cl-haveapp', 'I already have the FreeMotion app', function () { going = true; landingCard(link, o, { app: true }); }));
    const acts = el('div', 'fm-ask-actions cl-acts');
    acts.appendChild(btn('fm-ask-cancel cl-later', 'Not now', function () { closeCard(); }));
    acts.appendChild(btn('fm-ask-ok accent cl-joinnow', 'Join now', function () {
      going = true;
      closeCard();
      /* The tap on Join now IS the one-tap "turn it on" (the card says so) — a first-timer is not asked twice. */
      if (!U.labsOn() && FM.settings && FM.settings.set) FM.settings.set('collabLabs', true);
      U.resumePendingJoin(Object.assign({}, o || {}, { here: true }));
    }));
    c.appendChild(acts);
    return c;
  }
  /* Fresh = no name set up here, and no project that holds anything (a fresh start makes none — queue 936 — and one blank
     one is still nobody's work). Pure, so the suite can ask it about shapes a real Safari would have. */
  U._freshBrowser = function (list, profile) {
    const l = Array.isArray(list) ? list : [];
    if (profile || l.length > 1) return false;
    return !l.some(function (p) { return p && +p.layers > 0; });
  };
  function freshBrowser() {
    if (iosProbe && typeof iosProbe.fresh === 'boolean') return iosProbe.fresh;   // test seam
    let list = [];
    try { list = (FM.projects && FM.projects.list && FM.projects.list()) || []; } catch (e) {}
    return U._freshBrowser(list, U.getProfile());
  }

  /* §12.2 check 1: "Turn on Live collaboration to join" [Turn on]. An invite is the one thing that may put
     a card on screen with Labs off — he tapped a link to get here.
     #967 batch 2: …and Home's Join and the Friends block's "Got an invite?" (`o.join`), which exist with the feature off
     now: the same one tap, then the Join sheet. Only an invite is put away by Not now — a bare Join has nothing to keep. */
  function labsCard(o) {
    const oo = o || {};
    const c = openCard('collab-labs-ask', { label: 'Turn on Work with friends' });
    let keep = false;
    c._onclose = function () { if (!keep && !oo.join) putAwayPendingJoin(); };   // #967: Not now keeps it (see putAwayPendingJoin)
    c.appendChild(el('h2', 'fm-ask-title', 'Turn on Work with friends to join'));
    bodyOf(c).appendChild(el('div', 'collab-sub', (oo.join ? 'Join a friend’s project with what they sent you, and edit it together, live. '
      : 'A friend sent you an invite to their project. ') +
      'Work with friends stays off until you turn it on. You can turn it off again any time: right where you share, or in Settings → Work with friends.'));
    const acts = el('div', 'fm-ask-actions');
    acts.appendChild(btn('fm-ask-cancel', 'Not now', function () { closeCard(); }));
    acts.appendChild(btn('fm-ask-ok accent cl-turnon', 'Turn on', function () {
      keep = true;
      closeCard();
      if (FM.settings && FM.settings.set) FM.settings.set('collabLabs', true);
      if (oo.join) U.join(); else U.resumePendingJoin(o);
    }));
    c.appendChild(acts);
    return c;
  }

  /* Codes only is a DEVICE setting (§19.8), read wherever a relay would start — so flipping it has to
     reach anything already running: on, and the host's relay, a reconnect and a join in flight all stop
     (no socket stays open behind the switch); off, and a sharing host's relay starts. */
  let codesOnlyWas = null;
  function syncRelayMode() {
    const co = C.signal.codesOnly();
    const changed = codesOnlyWas !== null && codesOnlyWas !== co;
    codesOnlyWas = co;
    const s = C.session;
    if (co) {
      stopHostRelay();
      stopRecon();
      if (joinFlow && joinFlow.cancel) joinFlow.cancel();
    } else if (s && s.isOwner) startHostRelay();
    else if (s && !s.isOwner && s.online === false && !s.ended && !versionNote) startRecon(s.gpid, 'live');
    if (changed) { pushSettings(); redrawShare(); U.syncBanner(); }
  }

  /* ═══ INSTALL / UNINSTALL (§23) ═══════════════════════════════════════════════════════════════ */

  U.labsOn = function () {
    try { return !!(FM.settings && FM.settings.get && FM.settings.get('collabLabs')); } catch (e) { return false; }
  };
  U.isInstalled = function () { return installed; };

  /* 📐 #983 — ON A PC THERE IS NO SHARE BUTTON AT ALL; THE TWO NOTES BELOW ARE ITS HISTORY. His words, 29 Sep: "on pc get
     rid of the button that was originally to invite friends, as we now have it built into the settings cog". Since #978 the
     cog opens Friends beside Canvas settings, and Share beside Export only opened that same pair — a second door to one
     room, 42 px of the transport row. So there is ONE #btn-share and it is the phone's person+ on the video, at every width
     and with the switch on or off: app.js's transport row no longer lists it, and above 700 px styles.css gives it no box
     (the rule the Labs-off door has had since #967 batch 2), so the row lays out as if it never existed. It stays IN the page
     at a PC width rather than being taken out, because a window narrowed to a phone must have it back, and noticing that
     needs a width listener — which §23 does not allow a solo user (the Labs-off door has none for the same reason). The
     re-home-on-width listener install() used to add went with the bar: there is only one home now. */

  /* ⚠️ IT LIVES BESIDE EXPORT, WHEREVER EXPORT CURRENTLY IS — AND ON A PHONE THAT IS A DIFFERENT BAR.
     On a desktop `pcTransportLayout` MOVES #btn-export out of #topbar and down into the transport row,
     once, and latches; #topbar is then not on screen at all. So a share button placed into #topbar
     before that move and never looked at again is a button he cannot see.

     ⚠️ AND ON A PHONE #topbar IS `display:none` AT EVERY WIDTH, SO THERE WAS NO SHARE BUTTON AT ALL
     (queue 921 S3 review). The button was built, inserted beside #btn-export inside `<header id="topbar">`,
     given a zero box by `@media (max-width: 700px) { #topbar { display:none } }`, and never shown — with
     Labs on, on his iPhone, the whole owner half of this feature was unreachable, and so was the guest's
     Leave button, because this is the only door to the guest panel. The phone has its own bar,
     `#topbar-m`, with its own `#m-export`, and nothing was ever put in it. `pcTransportLayout` returns
     early below 701px, so nothing re-homed it either.
     So the placement is a question about the SCREEN, asked fresh on every install and again whenever the
     width crosses the breakpoint. Re-homing costs two getElementById and makes every order the same
     order. (queue 921 S3) */
  /* ⚠️ S7: ON A PHONE THE SHARE BUTTON IS NO LONGER IN #topbar-m — IT IS THE ROUND "person+" IN THE
     STAGE'S TOP-LEFT CORNER, where the people chip appears once a session is live. Measured at 380 px
     with Labs on: the bar holds back 42 · name · v-chip 65 · ? 42 · notes 42 · cog 42 · share 42 ·
     export 38, and the project-name field was left 34 px — "U.." for "Untitled", every project's name
     cut to one letter on his phone. That is exactly what D18 predicted ("the phone top bar has about 85 px
     to spare and the notes/cog gap is signed off (#189)") when it put the presence chip on the stage
     instead, and §18.5 drew the chip, alone, as "a single 28 px round person+ Share button". So that is
     the phone's Share: the same corner, the same look, and once somebody is in, the faces take its place
     (styles.css hides it while #collab-people is on the stage). Drawn against two other fixes first —
     the version chip shrunk to its icon (the name gets 69 px, and a signed-off chip loses its words) and
     the four bar icons narrowed (breaks the #189 notes/cog gap he approved) — see COLLAB-DESIGN.md §19.
     On a desktop nothing moves: beside Export, wherever Export currently lives.
     #983: …and now the desktop is gone from this too — the one home is the video, at every width (the note above). */
  /* #1243 G9 — THE PERSON+ ON THE VIDEO IS GONE, AT EVERY WIDTH, ON OR OFF. His words: "the friends button with like a plus. In
     the top left… get rid of that… make sure it's gone in everything, like not a single trace." So nothing builds #btn-share any
     more (makeShareButton, its INVITE_SVG and its three callers are deleted), and this by-id sweep runs wherever one used to be
     made, so a button an older session left in the page goes too. The people stay reachable: the cog opens Friends beside
     Canvas settings (#978), Home's profile menu has Join, and while a session is live the LIVE pill and the faces chip (only
     once somebody is in — collab-presence.js) open the same Friends block. */
  function sweepShare() {
    const b = document.getElementById('btn-share');
    if (b && b.parentNode) b.parentNode.removeChild(b);
    return null;
  }

  /* The Join door remains available with the feature off. Home's new profile menu is its visible
     route; this existing button remains as an internal click target for older callers. */
  function makeJoinButton() {
    const already = document.getElementById('hm-join-btn');
    if (already) return already;
    const search = document.getElementById('hm-search-btn');
    if (!search || !search.parentNode) return null;
    const b = el('button', 'hm-select-btn hm-join-btn', 'Join');
    b.id = 'hm-join-btn';
    b.type = 'button';
    b.title = 'Join a friend’s project with what they sent you';
    b.setAttribute('aria-label', 'Join a friend’s project');
    b.addEventListener('click', function () { U.joinDoor(); });
    const sel = document.getElementById('hm-select-btn');   // Home builds Select at its first render — before or after this
    search.parentNode.insertBefore(b, sel && sel.parentNode === search.parentNode ? sel : search.nextSibling);
    return b;
  }
  /* THE TWO DOORS WITH THE FEATURE OFF (§23 as relaxed — see the note at the top of this file). One button each, a click and
     nothing else: no listener on the document, no timer, no socket. */
  function syncDoors() {
    sweepShare();                                // #1243 G9: Home's Join is the one door left with the feature off
    if (!joinBtn || !joinBtn.isConnected) joinBtn = makeJoinButton();
  }
  /* The one way in for a friend — Home's Join and the Friends block's "Got an invite?". An invite he was sent and put away
     (or never got to) is offered first, filled in; with the feature off, the one-tap card asks to turn it on first. */
  U.joinDoor = function () {
    const pj = readPendingJoin();
    const lim = (C.LIMITS && C.LIMITS.PENDING_JOIN) || 86400000;
    if (pj && !C.session && Date.now() - pj.at >= -60000 && Date.now() - pj.at < lim) {
      const r = U.resumePendingJoin({ again: true, here: true });
      if (r) return r;
    }
    if (!U.labsOn()) return labsCard({ join: true });
    return U.join();
  };

  /* ⚠️ AN ENSURE, NOT A ONE-SHOT. `.hm-top` is built the first time Home renders, which on a cold boot
     into the editor is AFTER Labs has been synced — a one-shot install would leave the Join button
     missing until the next flip of the switch, which is the kind of "it works on my machine" the S0/S1
     notes keep warning about. Both makers return whatever is already there, so calling this on every
     Home build and every settings change costs two getElementById. */
  /* (#983: the `(max-width: 700px)` listener that re-homed the share button across the breakpoint lived here, installed with
     the UI. The button has one home now, the video, so there is nothing to re-home and no listener.) */

  U.install = function () {
    const first = !installed;
    installed = true;
    sweepShare();                            // #1243 G9: no person+ on the video with the feature on either
    /* S7: comments and the role courtesies exist while Labs is on — the ruler marks for a project that has
       comments, and whatever the current session's role says. */
    if (C.comments && C.comments.install) { try { C.comments.install(); } catch (e) { C.lastError = e; } }
    applyRoleClasses();
    if (!joinBtn || !joinBtn.isConnected) joinBtn = makeJoinButton();
    return first;
  };

  U.uninstall = function () {
    /* ⚠️ NO EARLY-OUT ON `installed` (queue 921 S3 review). The by-id sweep below is idempotent and
       cheap, and it is the ONLY thing that can clear a share button that came back after the switch was
       already off — which `pcTransportTeardown` did, by re-inserting the detached node it had borrowed.
       `if (!installed) return false` meant the one sweep that could have caught it never ran again. */
    const was = installed;
    installed = false;
    setAsk(null);                              // #967 B5 review (see U.onDetach)
    if (C.comments && C.comments.uninstall) { try { C.comments.uninstall(); } catch (e) {} }
    applyRoleClasses();
    stopCkpt();
    /* S6: the two invite cards are the exception — they are shown BECAUSE Labs is off (or before the
       question arises), and any setting that re-applies must not sweep away the card he is reading. */
    if (!card || (card.id !== 'collab-labs-ask' && card.id !== 'collab-landing')) closeCard();
    U.hideBanner();
    cancelKnocks('ended');
    /* BY ID, NOT BY THE REMEMBERED NODE. `pcTransportTeardown` can delete the button and a later
       install re-create it, so the module's own reference goes stale — and §23's promise is about what
       is IN THE PAGE, not about what this file remembers putting there. (queue 921 S3)
       #967 batch 2: the bar's Share goes (a node the transport row borrowed must never come back — pcTransportTeardown
       skips a detached one); the person+ on the video and Home's Join STAY, as the two doors syncDoors keeps with Labs off.
       #983: there is no bar's Share any more, so this only ever finds the person+ and leaves it — kept as the guard.
       #1243 G9: and now the person+ goes too, wherever it is (none is built any more). */
    sweepShare();
    if (tillTapOff) tillTapOff();               // #967 batch 2 review: the sticky "You're in"'s listener goes with the switch
    dropOffer();
    shareNote = null;
    if (joinLink) { try { joinLink.close(); } catch (e) {} joinLink = null; }
    /* S6: nothing the relay started may outlive the switch — no socket, no timer, no listener. */
    stopHostRelay();
    stopRecon();
    if (joinFlow && joinFlow.cancel) joinFlow.cancel();
    dropWake();
    if (resumeT) { clearTimeout(resumeT); resumeT = null; }
    unwatchDocIfIdle();
    return was;
  };

  /* ═══ #967 · TURNING THE MASTER SWITCH OFF SAYS WHAT STOPS, AND ASKS FIRST ════════════════════════════════════════
   * The Settings switch flipped at once — C.end(), the room dropped, guests kicked, invite codes dead — with no "are you
   * sure" (Stop sharing asks) and no word after it. And since it now drops EVERY kept room (syncLabs below), what it
   * stops is more than the project on screen. So Settings asks this first: nothing live and nothing kept → no question;
   * otherwise the app's own ask dialog names what stops and for whom, and the answer carries the sentence the Settings
   * row then shows (a toast from Settings was once painted under its scrim — the row is where he is looking). */
  function plural(names) {
    const q = names.map(function (n) { return '“' + n + '”'; });
    return q.length <= 1 ? q.join('') : q.slice(0, -1).join(', ') + ' and ' + q[q.length - 1];
  }
  /* #967 B3 review: A PROJECT'S NAME IS NOT A PERSON'S. cleanName cuts at 32 — §14.9's limit for a person — so the knock
     card and “Carry on sharing?” named “Our long summer skate edit — fin”, a wrong name rather than a shortened one. Control
     characters go the same way; the name is whole up to 60, and past that it says it was cut (both cards wrap). */
  function nameOfPid(pid) {
    const c = cardOf(pid);
    const n = String((c && c.name) || '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
    return !n ? 'Untitled' : n.length > 60 ? n.slice(0, 59).trim() + '…' : n;
  }
  U.labsOffPlan = function () {
    const s = C.session;
    const plan = { guestOf: null, live: null, people: [], kept: [] };
    if (s && C.active && !s.isOwner && !s.ended) plan.guestOf = hostNameOf(s);
    if (s && C.active && s.isOwner) {
      plan.live = s.pid || currentPid();
      (s.peerIds ? s.peerIds() : []).forEach(function (mid) { plan.people.push(nameOfMid(s, mid)); });
    }
    hostRoomKeys().forEach(function (k) {
      const pid = k.slice('fm.collab.host.'.length);
      if (pid && pid !== plan.live && cardOf(pid)) plan.kept.push(pid);   // a record whose project is gone is dropped too, never named
    });
    return plan;
  };
  U.confirmLabsOff = function () {
    const plan = U.labsOffPlan();
    const projects = (plan.live ? [plan.live] : []).concat(plan.kept);
    if (!plan.guestOf && !projects.length) return Promise.resolve({ ok: true, said: null });
    let message, said;
    if (plan.guestOf && C.watchOnly && C.watchOnly(C.session && C.session.gpid)) {
      /* #1091: a watch-only copy is deleted on the way out (C.leave), so the question says so. */
      message = 'This leaves ' + plan.guestOf + '’s project. It was shared with you to watch only, so the copy is deleted from this device.';
      said = 'You left ' + plan.guestOf + '’s project. The copy was deleted.';
    } else if (plan.guestOf) {
      message = 'This leaves ' + plan.guestOf + '’s project. Your copy stays on this device.';
      said = 'You left ' + plan.guestOf + '’s project. Your copy is kept.';
    } else {
      const names = projects.map(nameOfPid);
      message = 'This stops sharing ' + plural(names) + (plan.people.length ? ' for ' + plural(plan.people).replace(/[“”]/g, '') : '') +
        '. Your links and short codes stop working, and everyone keeps their own copy.';
      said = 'Sharing stopped: ' + plural(names) + (names.length === 1 ? ' is' : ' are') + ' no longer shared.';
    }
    if (plan.guestOf && projects.length) message += ' It also stops sharing ' + plural(projects.map(nameOfPid)) + '.';
    /* #967 review: A ROOM ANOTHER TAB IS SHARING IS NOT THIS SWITCH'S TO STOP — the same check as Stop sharing from Home
       (sharedElsewhere). Measured with two tabs on one profile: tab 2's switch said "“Untitled” is no longer shared" and
       deleted the record, while tab 1's session, relay and host lock ran on and wrote the record back the next time
       its Friends block drew. The tab holding the project's host lock is the one sharing it: he is told where to stop
       it, the switch stays on, and nothing is dropped. Asked before the question and again after it. */
    return heldElsewhere(plan.kept).then(function (away) {
      if (away.length) return labsElsewhere(away);
      return FM.ask({ title: 'Turn off Work with friends?', message: message, ok: 'Turn off', danger: true }).then(function (yes) {
        if (!yes) return { ok: false, said: null };
        return heldElsewhere(U.labsOffPlan().kept).then(function (away2) {
          return away2.length ? labsElsewhere(away2) : { ok: true, said: said };
        });
      });
    });
  };
  function heldElsewhere(pids) {
    if (!pids || !pids.length) return Promise.resolve([]);
    return Promise.all(pids.map(sharedElsewhere)).then(function (r) { return pids.filter(function (p, i) { return !!r[i]; }); });
  }
  function labsElsewhere(pids) {
    const names = pids.map(nameOfPid);
    return Promise.resolve(FM.ask({ title: OTHER_TAB, single: true, ok: 'OK',
      message: plural(names) + (names.length === 1 ? ' is' : ' are') + ' being shared from another FreeMotion tab or window. Stop it there, then turn this off.' }))
      .then(function () { return { ok: false, said: null, elsewhere: pids.slice() }; });
  }

  /* The one entry point Settings calls, at boot and on every flip. Turning Labs OFF while a session is
     live ENDS it rather than hiding it — a switch that leaves a connection running behind a hidden UI is
     worse than no switch, and he can read the promise off the label. */
  U.syncLabs = function () {
    if (U.labsOn()) {
      offNote = null;                            // on again: what the last "off" stopped is no longer the news
      const r = U.install();
      /* S5: this is also the one call every settings change makes, so the pointer and selection switches
         take effect here, on the next frame, rather than at the next thing somebody else does. */
      if (C.presence && C.presence.refresh) C.presence.refresh();
      syncRelayMode();
      if (fhostLive()) U.renderFriends(fhost);   // queue 945: the switch in the block turned it on — show Start sharing
      return r;
    }
    /* ⚠️ `C.end()` IS THE OWNER'S DOOR AND A GUEST WAS BEING PUSHED THROUGH IT (queue 921 S3 review).
       A guest's project is a LINKED copy: its card carries a `collab` record and its layers deliberately
       keep the HOST's ids. `C.end()` stops the session and detaches, but only `C.leave` calls
       `FM.projects.detachLinked`, so flipping the switch off left a project marked `collab`, holding
       another device's layer ids, with no session behind it — and then `uninstall()` took away the only
       UI that could ever detach it. Rejoining was refused by the same-device check, and tapping Share on
       it would arm it as a NEW room while its card still pointed at the old one. The distinction is the
       session's, so ask the session. */
    if (C.active) {
      const s = C.session;
      if (s && !s.isOwner) {
        /* #967: the guest is told where they are now — they left, and the copy is theirs. */
        const who = hostNameOf(s);
        const watched = !!(C.watchOnly && C.watchOnly(s.gpid));   // #1091: C.leave deletes a watch-only copy, so it is said
        try {
          Promise.resolve(C.leave({ keep: true })).then(function (nid) { return nid; }, function () { return null; }).then(function (nid) {
            U.syncBanner();
            if (FM.toast) FM.toast(watched ? 'You left ' + who + '’s project. It was shared with you to watch only, so the copy was deleted'
              : nid ? 'You left ' + who + '’s project. Your copy is kept'
              : 'You left ' + who + '’s project. Your copy could not be made your own yet (the device may be full)', 3200);
          });
        } catch (e) {}
      } else {
        /* ⚠️ AN END IS AN END (S6 review). This told every guest "ended" and kept the room — so turning Labs
           back on, weeks later, and opening the project re-armed it on the same link and code, on the
           public relays, with a toast saying people could reconnect. Stop sharing drops the room; so does
           this. */
        const pid = s && s.pid;
        try { C.end(); } catch (e) {}
        dropOffer();
        if (pid) { dropRoom(pid); if (hostRoomPid === pid) { hostRoom = null; hostRoomPid = null; } }
      }
    }
    /* #967 — HIS WORDS: "there's a switch to turn it on, but you can never turn it off on any project ever".
       📐 REVERSES S6's DELIBERATE CHOICE. S6 kept a room PAUSED by opening another project ("its guests were told
       paused"), so the master switch turned off only the project on screen: every other project he had ever shared
       came back live on its old link and code the next time Labs was on and it was opened. Off is off now — EVERY
       room this device holds is dropped, and the outstanding code offer with it. Runs whenever Labs is off (Settings
       calls this at boot and on every change), so a room kept from before this build goes the same way. */
    dropOffer();
    hostRoomKeys().forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    hostRoom = null; hostRoomPid = null;
    const r = U.uninstall();
    syncDoors();                                 // #967 batch 2: the person+ on the video and Home's Join stay (§23 as relaxed)
    if (fhost) U.renderFriends(fhost);           // queue 945: the block shows the Labs-off view, never stale live content
    U.friendsBar();
    return r;
  };

  C.ui = U;

})(window.FM);
