/* FreeMotion — Project persistence (autosave).
 * Scene document → localStorage; media file blobs → IndexedDB (keyed by layer id).
 * Restored on load so reloads don't lose the user's work. All wrapped in try/catch so a
 * storage failure never breaks the editor.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const DB_NAME = 'freemotion', STORE = 'media', SCENE_KEY = 'fm.scene';
  // Multi-project model (v2.25): every project's scene doc lives in fm.proj.<id>; a small index in
  // fm.projects drives the home screen; fm.currentProject picks which doc save()/load() target.
  // The legacy single-project fm.scene key is migrated into the index on first load.
  const PROJ_INDEX = 'fm.projects', CUR_KEY = 'fm.currentProject', TPL_INDEX = 'fm.templates', ELEM_INDEX = 'fm.elements';
  let saveTimer = null, thumbTimer = 0;
  let _dirty = false;   // a REAL edit happened since the last modified-stamp — merely viewing a project must not bump it to the top of the home list (Ezra)
  function newId(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function readJSON(key, def) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : def; } catch (e) { return def; } }
  function writeJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { warnQuota(e); return false; } }
  /* ═══ #1049: A LIST THAT CANNOT BE READ IS NOT AN EMPTY LIST ═══
     Templates, elements and fonts are a list here and their files in IndexedDB, and the start-up sweep deletes a file that no list names. A list whose
     text is damaged read as [], so every file of that kind went, and the next save wrote over the damaged text. savedList answers null for one ([] is
     nothing stored; a text of no length is one cut to nothing). listFor is what the app shows: every entry that still reads whole, after the damaged text is put aside once; and while that copy is
     there the sweep leaves that kind alone (listedIds), because what it named is still not known. */
  function savedList(key) {
    try { const raw = localStorage.getItem(key), v = raw == null ? [] : JSON.parse(raw); return Array.isArray(v) ? v : null; } catch (e) { return null; }
  }
  function listFor(key) {
    const v = savedList(key); if (v) return v;
    let raw = null;
    try { raw = localStorage.getItem(key); putAside(key, raw); } catch (e) {}
    if (raw == null) return [];   // the store itself does not answer
    tellList(key, raw);
    const first = firstOnes(raw), is = listKind(key).is || (e => e.id || e.mid);   // #1364, #1375: what still reads is still his, and the next save keeps it
    return first.list.filter(is).concat(laterOnes(raw, first.end, is));   // (the first ones are asked too: an entry that one brace too many ends early reads, with nothing in it)
  }
  function listedIds(key) {
    try { if (localStorage.getItem(ASIDE + key) != null) return null; } catch (e) { return null; }
    const v = savedList(key); return v ? new Set(v.map(e => e && e.id)) : null;
  }
  /* …AND A DAMAGED LIST IS WRITTEN OVER ONLY WHEN THAT STAYS KNOWN. On a full store there is no room for the copy, and the next save put a list of one
     in the place of the damaged text: nothing said any more that names were lost, and the next start-up swept the files of all of them. The new
     list goes over the damaged text first, which makes the room; then the text itself is put aside, or one character of it when even that does not
     fit. When nothing fits, the damaged text goes back and the save is refused. Every write of these lists comes through here.
     #1375 (a): a list that is its own data (LISTS, `is`) cannot do with a mark. All of its text is aside first, or nothing is written.
     `quiet`: its caller has its own words for a refusal, or never had any, so warnQuota's "autosave paused" stays out of it (#1364). */
  function saveList(key, val, quiet) {
    let raw = null;
    try {
      if (!savedList(key)) raw = localStorage.getItem(key);
      if (raw != null && listKind(key).is && !listKind(key).mark) { putAside(key, raw); raw = null; }
    } catch (e) { return false; }
    if (quiet) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { return false; } }
    else if (!writeJSON(key, val)) return false;
    if (raw == null) return true;
    try { putAside(key, raw); return true; } catch (e) {}
    try { if (localStorage.getItem(ASIDE + key) == null) localStorage.setItem(ASIDE + key, raw.slice(0, 1)); return true; } catch (e) {}
    try { localStorage.setItem(key, raw); } catch (e) {}
    return false;
  }
  /* ═══ #1364, #1375: THE OTHER LISTS, AND WHAT HE IS TOLD ═══
     The Media library's list, the list of projects and the lists of presets, sound presets, voices and Simple's looks were still read the old way: a damaged one counted
     as empty, and the next save wrote over it. They come through the helpers above now. What differs between them: `name` is what the line calls it; `files`, that files in
     IndexedDB hang on it, so a mark that names were lost has to stay; `is`, that the list IS his things (a preset is nowhere else), and what tells one of its entries from
     something inside one: an effect in a damaged preset must not pass for a preset; `mark`, that with no room for the damaged text its other entries are saved all the same:
     the looks are read without these helpers (mendLooks), so a damaged list left standing would show none of them and the next one he saves would be the only one. */
  const ASIDE = 'fm.unreadable.', SEEN_KEY = 'fm.unreadableSeen', MEDIA_INDEX = 'fm.medialib';
  const LISTS = {
    'fm.projects': { name: 'projects' },
    'fm.templates': { name: 'templates', files: true }, 'fm.elements': { name: 'elements', files: true }, 'fm.fonts': { name: 'fonts', files: true },
    'fm.medialib': { name: 'imported files', files: true },
    'fm.fxpresets': { name: 'presets', is: e => !!e.name && Array.isArray(e.effects) && !e.params }, 'fm.layerpresets': { name: 'presets', is: e => !!e.name && holds(e.data) },
    'fm.fx.userpresets': { name: 'presets', is: e => !!e.name && !!e.fx && holds(e.params) }, 'fm.afx.userpresets': { name: 'sound presets', is: e => !!e.name && !!e.type && holds(e.params) },
    'fm.afx.uservoices': { name: 'voices', is: e => !!e.name && Array.isArray(e.stack) }, 'fm.sm.looks': { name: 'looks', is: e => !!e.name && holds(e.adjust), mark: true },
  };
  function holds(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function listKind(key) { return LISTS[key] || {}; }
  /* The damaged text goes beside its list, once: a copy that is there stays as it is (a mark of one character is no copy). Of a list that is its own data a second damaged
     text is kept too, after the first; of any other he is told of the second one too. Throws when there is no room. */
  function putAside(key, raw) {
    const had = localStorage.getItem(ASIDE + key);
    let text = raw;
    if (raw == null || raw === had) return;
    if (had != null && had.length > 1) { if (had.indexOf(raw) >= 0) return; text = listKind(key).is ? had + '\n' + raw : null; }
    if (text != null) localStorage.setItem(ASIDE + key, text);
    if (_listTold.get(key) !== raw) seenPut(key, false);   // new damage, so he has not been told of it
  }
  /* THE ONE LINE ABOUT IT. Said once for each damage, for all the lists found together (a toast takes the place of the one before it), and only while it is
     still so. That he could see it is written down, once it has stood for SEEN_MS on a page that was not hidden: a later start may then take the copy away (tendLists).
     A line whose place another one took (at a start they come within a few ms of each other) he has not seen, and the next start says it again. */
  const _telling = new Map(), _listTold = new Map();   // list → the damaged text its line is about: on its way, and said in this window
  let SEEN_MS = 3000, _backHome = [], _sayDue = false;   // …and the projects that were not on Home (indexCardless), in the same line
  function seenLists() { const v = readJSON(SEEN_KEY, []); return Array.isArray(v) ? v : []; }
  function seenPut(key, on) {
    const was = seenLists(), now = was.filter(k => k !== key); if (on) now.push(key);
    if (!on && now.length === was.length) return;
    try { if (now.length) localStorage.setItem(SEEN_KEY, JSON.stringify(now)); else localStorage.removeItem(SEEN_KEY); } catch (e) {}
  }
  function tellList(key, raw) {
    if (_telling.has(key) || _listTold.get(key) === raw || seenLists().indexOf(key) >= 0) return;
    _telling.set(key, raw); saySoon();
  }
  function saySoon() { if (!_sayDue) { _sayDue = true; whenSeen(sayLists, true); } }
  function listHurt(key) { try { return localStorage.getItem(ASIDE + key) != null || (localStorage.getItem(key) != null && !savedList(key)); } catch (e) { return false; } }
  function sayLists() {
    const due = Array.from(_telling).filter(d => listHurt(d[0])), line = [listLine(due.map(d => d[0])), backLine(_backHome)].filter(Boolean).join(' ');
    _telling.clear(); _backHome = []; _sayDue = false;
    if (!line || !FM.toast) return;
    FM.toast(line, 8000);
    due.forEach(d => _listTold.set(d[0], d[1]));
    if (due.length) setTimeout(() => {
      const t = document.getElementById('toast'), up = !!t && !t.classList.contains('hidden') && t.textContent === line && !pageHidden();
      due.forEach(d => { if (_listTold.get(d[0]) !== d[1]) return; if (up) seenPut(d[0], true); else _listTold.delete(d[0]); });
    }, SEEN_MS);
  }
  function backLine(names) {
    if (!names.length) return '';
    const said = names.slice(0, 3).map(n => '“' + cardName(n, 'Untitled') + '”'), last = names.length > 3 ? 'more' : said.length > 1 ? said.pop() : '';
    return (names.length === 1 ? 'A project that was missing from Home is back: ' : names.length + ' projects that were missing from Home are back: ') + said.join(', ') + (last ? ' and ' + last : '') + '.';
  }
  function listLine(keys) {
    const what = []; keys.forEach(k => { const n = listKind(k).name; if (n && k !== PROJ_INDEX && what.indexOf(n) < 0) what.push(n); });
    const last = what.length > 1 ? ' and ' + what.pop() : '';
    return [keys.indexOf(PROJ_INDEX) >= 0 ? 'Your list of projects was damaged, so it was built again from the projects.' : '',
      what.length ? 'Your list' + (last ? 's' : '') + ' of ' + what.join(', ') + last + (last ? ' were' : ' was') + ' damaged, so some may be missing.' : ''].filter(Boolean).join(' ');
  }
  /* #1375 (e): THE COPY OF A DAMAGED LIST GOES, at a start after he has seen the line and once the list has been saved whole again: it kept its room for good.
     A copy he was never told of (#1049 said nothing, or the app closed before the line was up) is told of now. */
  function copyDone(key) { return seenLists().indexOf(key) >= 0 && localStorage.getItem(key) != null && !!savedList(key); }
  function tendLists() {
    Object.keys(LISTS).forEach(key => {
      try {
        const copy = localStorage.getItem(ASIDE + key);
        if (copy == null) return;
        if (!copyDone(key)) { tellList(key, copy); return; }   // (says nothing twice)
        if (listKind(key).files) return;   // the sweep has to look first: filesAgain
        localStorage.removeItem(ASIDE + key); seenPut(key, false);   // every entry in it that reads was in the list he saved since (listFor)
      } catch (e) {}
    });
  }
  /* …AND WHERE FILES HANG ON THE LIST, each file that no list and no project names by then (`found`, from the sweep) gets its entry back first, made from the file itself: the
     damaged text may have named it, and with the copy simply gone the next sweep would take it. So nothing of his is left where he can neither see it nor delete it. A file
     that does not answer, or no room for the list: the copy waits for the next start. */
  async function filesAgain(db, key, found) {
    try {
      if (localStorage.getItem(ASIDE + key) == null || !copyDone(key)) return;
      const back = [];
      for (const f of found) if (!FM.media.get(f.id)) { const e = entryAgain(key, f.id, await idbGetMedia(db, f.key, idbGetChecked)); if (e) back.push(e); }
      const list = savedList(key); if (!list) return;   // asked again, after the reads
      const of = e => key === MEDIA_INDEX ? e.key : e.id, have = new Set(list.map(e => e && of(e))), more = back.filter(e => !have.has(of(e)) && have.add(of(e)));   // (two clips may share one file)
      if (more.length && !saveList(key, list.concat(more), true)) return;
      localStorage.removeItem(ASIDE + key); seenPut(key, false);
    } catch (e) {}
  }
  function entryAgain(key, id, rec) {   // what the lost entry said, as far as the file knows it; null: nothing the app could show
    if (!rec) return null;
    const L = Array.isArray(rec.layers) ? realLayers(rec) : null, P = rec.project;
    if (key === MEDIA_INDEX) return FM.mediaLib && FM.mediaLib.entryFor ? FM.mediaLib.entryFor(rec, id) : null;
    if (key === FONT_INDEX) return rec.file ? fontCard(id, rec.file) : null;
    if (key === TPL_INDEX) return L && P ? { id: id, name: cardName(P.name, 'Template'), width: P.width, height: P.height, duration: P.duration, thumb: null } : null;
    return L ? { id: id, name: cardName(L[0] && L[0].name, 'Element'), count: L.length, thumb: null } : null;
  }
  function libKnown() { return listedIds(MEDIA_INDEX) !== null; }   // #1364: Clear and Delete ask this: while the Media library's list cannot be read, a project's file may be one of its own
  /* #1004: a stored project doc that is THERE but cannot be used — not JSON, or no `project` (every writer stores one, so a
     doc without it is damage, not a format). Pure: each reader below decides what to do about it. */
  function storedText(id) { try { return localStorage.getItem('fm.proj.' + id); } catch (e) { return null; } }
  function docOf(raw) { try { const d = JSON.parse(raw); return d && d.project ? d : null; } catch (e) { return null; } }   // a stored text as a document, or null
  function unreadableRaw(raw) { return !!raw && !docOf(raw); }
  function unreadableDoc(id) { try { return unreadableRaw(localStorage.getItem('fm.proj.' + id)); } catch (e) { return true; } }
  /* …and what to tell him when one is refused (#1004 review N2 + finding 6). Name WHAT could not be read: an element or a
     template being edited is not "that project", and Home's refusal branch for those is silent, so this is the only word he
     gets. Say his open project is untouched only when there is one and it is: at boot nothing is open yet, and on a landing
     (a delete, a workspace being put away) the project he was in is the one going. */
  function unreadableSaid(id, openKept) {
    const idx = readJSON(PROJ_INDEX, []);
    const e = (Array.isArray(idx) && idx.find(p => p && p.id === id)) || {};
    const what = e.templateDraft ? 'Your unfinished edit of this template' : e.elementDraft ? 'Your unfinished edit of this element'
      : e.name ? '“' + String(e.name).slice(0, 80) + '”' : 'That project';
    return what + ' could not be read, so it was not opened. Its stored copy has been kept' + (openKept ? ', and your open project has not been changed.' : '.');
  }
  // #1004: keep the original outside fm.proj.* — every project scanner reads that namespace.
  function unreadableProject(id, raw, openKept) {
    if (!unreadableRaw(raw)) return false;
    /* Written only when it differs (review finding 6: a copy of a doc up to several MB was rewritten at every boot and every
       tap). A full store is NOT reported through warnQuota: the original is still at fm.proj.<id>, so its "autosave paused"
       would be untrue, and it would spend the one real quota warning (_quotaWarned) before autosave ever needed it. */
    try { if (localStorage.getItem('fm.unreadable.' + id) !== raw) localStorage.setItem('fm.unreadable.' + id, raw); } catch (e) {}
    if (FM.toast) FM.toast(unreadableSaid(id, openKept), 6000);
    return true;
  }
  /* ═══ AN UNREADABLE DOC THAT NO CARD LISTS GETS ONE (#1005 review finding 2 — the builder's call, logged for the PM) ═══
     The boot sweep fails closed: while any fm.proj.* doc cannot be read it deletes no media, because that doc's references
     are unknown. That is only safe while the doc can be got rid of, and one with no index entry (a lost saveIndex, the case
     migrate() names) has no Home card: nothing could delete it, so the sweep stood down on every boot for ever, in silence.
     So the boot gives it a card, named from the doc when its first field is still readable, else "Unreadable project".
     Home's own Delete then removes the doc and its kept copy (remove()), and the next boot sweeps normally.
     It never writes over an index it cannot read: replacing a damaged fm.projects is not this function's call (projectsAgain, below, is asked for that).
     …AND SO DOES ONE THAT READS, with something in it (#1364): a list that reads but lacks projects (an older version wrote a list of one over a damaged one, or the
     list went and the projects stayed) left them on the device, on no Home card, for good. Those he is told of by name. */
  function unreadableName(raw) {
    const m = /"project"\s*:\s*\{\s*"name"\s*:\s*("(?:[^"\\]|\\.){0,400}")/.exec(raw);
    let name = ''; if (m) { try { name = String(JSON.parse(m[1])).replace(/\s+/g, ' ').trim().slice(0, 80); } catch (e) {} }
    return name ? name + ' (unreadable)' : 'Unreadable project';
  }
  function unreadableCard(id, raw, at) {
    return { id: id, name: unreadableName(raw), created: at, modified: at, width: 1080, height: 1920, duration: 0, layers: 0, thumb: null, unreadable: true };
  }
  function indexCardless() {
    const idx = savedList(PROJ_INDEX); if (!idx) return 0;   // a damaged list is built again with theirs in it (projectsAgain)
    const have = new Set(idx.map(p => p && p.id));
    const got = [];
    for (let i = 0; i < localStorage.length; i++) {
      const lk = localStorage.key(i);
      if (!lk || lk.indexOf('fm.proj.') !== 0 || have.has(lk.slice(8))) continue;
      let raw = null; try { raw = localStorage.getItem(lk); } catch (e) { continue; }
      const id = lk.slice(8), d = docOf(raw);
      if (d ? !realLayers(d).length : !raw) continue;   // nothing of his in it
      got.push(d ? cardFromDoc(id, raw) : unreadableCard(id, raw, Date.now()));
      have.add(id);
    }
    got.sort(newestFirst);   // (the keys come in an order of the browser's own)
    const added = got.length, back = got.filter(c => !c.unreadable && !c.elementDraft && !c.templateDraft).map(c => c.name);
    /* Written quietly, as the copy above is (#1005 review finding 3). Through writeJSON a full store raised warnQuota's
       "autosave paused", which is untrue here (nothing about autosave changed), and spent the one real quota warning
       (_quotaWarned) before autosave ever needed it. A card that could not be written is tried again at the next boot. */
    let wrote = false;
    if (added) { try { localStorage.setItem(PROJ_INDEX, JSON.stringify(got.concat(idx))); wrote = true; } catch (e) {} }
    if (wrote && back.length) { _backHome = _backHome.concat(back); saySoon(); }
    if (wrote && FM.home && FM.home.isOpen && FM.home.isOpen() && FM.home.refresh) { try { FM.home.refresh(); } catch (e) {} }
    return added;
  }
  /* ═══ #1364: A DAMAGED LIST OF PROJECTS IS BUILT AGAIN FROM THE PROJECTS ═══
     Every project is a document of its own (fm.proj.<id>) and the list only says which there are. Damaged, it read as an empty one: Home showed nothing, and
     the start itself (migrate) or the next new project wrote a list of one over it. So it is built again here, the first time anything asks for it.
     A project keeps its card where the damaged text still holds it whole: that knows what no document does (when it was last changed, a shared copy's room, a
     workspace that is hidden from Projects). Every other one gets a card from its document. The text itself is put aside as any list's is (saveList). */
  /* What a damaged list still holds. oneAt: the { … } that begins at `i`, when it reads (`v`), and where it ends; strings are skipped as JSON skips them. */
  function oneAt(raw, i) {
    for (let j = i, deep = 0, str = false; j < raw.length; j++) {
      const c = raw[j];
      if (str) { if (c === '\\') j++; else if (c === '"') str = false; }
      else if (c === '"') str = true;
      else if (c === '{') deep++;
      else if (c === '}' && --deep === 0) { try { return { v: JSON.parse(raw.slice(i, j + 1)), end: j + 1 }; } catch (e) { return null; } }
    }
    return null;
  }
  /* The entries up to the damage, and where it is. */
  function firstOnes(raw) {
    const list = []; if (raw[0] !== '[') return { list: list, end: 0 };
    for (let i = 1;;) {
      while (raw[i] === ',' || raw[i] <= ' ') i++;
      const e = raw[i] === '{' ? oneAt(raw, i) : null;
      if (!e) return { list: list, end: i };
      list.push(e.v); i = e.end;
    }
  }
  /* …and those after it: from each { on, one that reads whole and is an entry of that list (`is`, LISTS). The next is looked for past its end, so nothing inside it is taken for
     one; inside the entry that was hit it is `is` alone that says no. */
  function laterOnes(raw, from, is) {
    const out = [], begins = /\{"/g; let m; begins.lastIndex = from;
    while ((m = begins.exec(raw))) { const e = oneAt(raw, m.index); if (e && is(e.v)) { out.push(e.v); begins.lastIndex = e.end; } }
    return out;
  }
  /* A project's card, found the same way, or null: without a name and a size it is no card to show. */
  function cardIn(raw, id) {
    const i = raw.indexOf('{"id":' + JSON.stringify(id)), e = i < 0 ? null : oneAt(raw, i), c = e && e.v;
    return c && c.id === id && c.name && c.width ? c : null;
  }
  // when a project was made is in its id (newId); where it is not, now, as a new card has it
  function madeAt(id) {
    const m = /^p_([0-9a-z]{8})[0-9a-z]{0,5}$/.exec(id), t = m ? parseInt(m[1], 36) : 0, now = Date.now();
    return t > 1577836800000 && t <= now ? t : now;   // 2020-01-01: before the app there was no project
  }
  function newestFirst(a, b) { const at = c => +c.created || +c.modified || 0; return at(b) - at(a); }
  function cardFromDoc(id, raw) {
    let d = null; try { d = JSON.parse(raw); } catch (e) {}
    const at = madeAt(id);
    if (!(d && d.project)) return unreadableCard(id, raw, at);
    const P = d.project;
    const c = { id: id, name: cardName(P.name, 'Untitled'), created: at, modified: at, width: P.width || 1080, height: P.height || 1920, fps: P.fps || 30, duration: P.duration || 0, layers: realLayers(d).length, thumb: null };
    // a workspace an element or a template is edited in says so in its document as well (queue 505): it stays one, and out of Projects
    if (P.ofElement) { c.elementDraft = true; c.ofElement = P.ofElement; }
    if (P.ofTemplate) { c.templateDraft = true; c.ofTemplate = P.ofTemplate; }
    if (P.fromTemplate) c.fromTemplate = P.fromTemplate;
    return c;
  }
  /* Built again but not saved, for want of room: held as text while the damaged list and the projects are the same, so that no read goes through every project
     again. Each read tries the save again. */
  let _listHeld = null;
  function projectsAgain() {
    try {
      const raw = localStorage.getItem(PROJ_INDEX), ids = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('fm.proj.') === 0) ids.push(k.slice(8)); }
      Object.keys(spareNotes() || {}).forEach(id => { if (ids.indexOf(id) < 0) ids.push(id); });   // …and one whose only text is its spare copy (#1233): without a card that would be cleared as nobody's
      const of = ids.join('\n') + '\n' + raw;
      if (!_listHeld || _listHeld.of !== of) {
        const cards = ids.map(id => cardIn(raw, id) || cardFromDoc(id, storedText(id) || '{"project":{}}'));   // (opening it reads its copy, and gives the card what that says)
        cards.sort(newestFirst);   // as every new card goes in at the front
        _listHeld = { of: of, text: JSON.stringify(cards) };
      }
      const out = JSON.parse(_listHeld.text);
      if (saveList(PROJ_INDEX, out, true)) _listHeld = null;
      tellList(PROJ_INDEX, raw);
      return out;
    } catch (e) { return []; }
  }
  function curId() {
    let id = null;
    try { id = localStorage.getItem(CUR_KEY); } catch (e) {}
    return id;
  }
  // boundId pins THIS TAB to the project it loaded — curKey used to re-read fm.currentProject from
  // localStorage at every write, so a second tab opening another project made this tab's next
  // autosave overwrite THAT project's doc with this tab's scene.
  let boundId = null;
  /* ⚠️ …AND ONCE load() HAS RUN, boundId IS THE ANSWER EVEN WHEN IT IS NULL (queue 936 review). `boundId || curId()`
     fell back to the SHARED pointer whenever this tab had nothing open — unreachable while every boot minted a project,
     live the moment "nothing open" became real: a second window that made a project turned an empty window's next flush
     into a write of its blank scene over that project, and its card renamed "Untitled" with a black thumbnail. The
     fallback is kept only for the moment before this tab's first load(). */
  let _bound = false;
  function tabId() { return _bound ? boundId : curId(); }
  /* ⚠️ NO PROJECT OPEN IS A REAL STATE NOW (queue 936), so there is no key to write. This fell back to
     `fm.proj.default`, which is how "nothing open" used to be impossible: a fresh start minted a project
     before anything could ask. Every caller below reads null as "nothing to read, nothing to write". */
  function curKey() { const id = tabId(); return id ? 'fm.proj.' + id : null; }
  /* …and with nothing open the editor holds a blank that is never saved, so Home is where he lands (queue 936).
     Home already open (a card's Delete, a draft committed on the way home) just re-renders, so the empty state shows. */
  function landOnHome() {
    try {
      if (!FM.home) return;
      if (FM.home.isOpen && FM.home.isOpen()) { if (FM.home.refresh) FM.home.refresh(); }
      else if (FM.home.open) FM.home.open();
    } catch (e) {}
  }

  /* ---- THE STALE-TAB GUARD (#306) -------------------------------------------------------------
   * boundId above stops a second tab writing THIS tab's scene into ANOTHER project's doc. It does
   * nothing about the worse case, which is two tabs on the SAME project: tab A holds an old scene,
   * you do real work in tab B, then you switch back to tab A — whose `visibilitychange` handler
   * immediately flushSync()s its stale scene straight over the good one. Refresh and your work is
   * gone, replaced by an older version of the same project. On a phone that is not an edge case:
   * backgrounding the browser fires visibilitychange in EVERY open tab.
   * Nothing detected it either, because a scene doc carried no notion of which of two versions was
   * newer — the app genuinely could not tell "this is your project" from "this is an old copy".
   * So the doc now carries a monotonic `rev`. A write reads the rev already on disk first: if disk is
   * AHEAD of what this tab last wrote or loaded, some other context has moved on and this tab must
   * not clobber it — it goes stale, says so, and stops writing. Reloading picks up the newer doc.
   * The read-back after the write is the second half: a write that throws is caught below, but a
   * write that silently does nothing (a full or restricted store) is otherwise indistinguishable
   * from success, and that is the OTHER way a reload serves an older version. */
  let lastRev = 0, _stale = false, _staleWarned = false;
  let _docAt = 0;   // #1233: lastRev is the number of the newest text this window has, this one that of the STORED text it knows: lower while a spare copy is ahead of it
  /* ⚠️ queue 690 (hunt 5): THE DOC TEXT THIS TAB LAST WROTE OR LOADED — so "disk is ahead" can be asked of
     what he MADE and not only of a number. See writeScene. */
  let lastDoc = null;
  function diskRaw() { const id = tabId(); return id ? storedText(id) : null; }   // null: no project open (queue 936)
  function revOf(raw) {
    if (!raw) return 0;
    const m = /^\{"rev":(\d+)/.exec(raw);   // rev is written first, so this never parses the whole doc
    return m ? +m[1] : 0;
  }
  function diskRev() { return revOf(diskRaw()); }
  /* What he MADE in a stored doc — the project and its layers. The selection is not compared, for the reason
     unsavedOnScreen gives below: it is not work, and a window that only clicked a layer has saved nothing of his. */
  function workOf(raw) { const d = docOf(raw); return d && JSON.stringify([d.project, d.layers || []]); }
  function workHere() { return JSON.stringify([FM.scene.project, FM.scene.layers || []], FM.jsonReplacer); }   // …and on this screen
  function warnStale() {
    if (_staleWarned) return; _staleWarned = true;
    if (FM.toast) FM.toast('This tab is showing an older copy of the project: newer changes were saved elsewhere. Reload to catch up; nothing here has been saved over them.', 9000);
  }
  /* queue 690: WHY the last scene write did not land. The two reasons need opposite answers when he
     switches project: 'stale' means a newer copy was saved elsewhere and NOT writing is the point (the
     local edits are meant to be dropped), while 'refused' means the store said no — a full phone — and
     what he did since the last save exists only on this screen. Only the second may hold a switch up. */
  let _writeFail = null;
  /* ═══ A WINDOW THAT ONLY LOOKED HAS SAVED NOTHING NEWER (queue 690, hunt 5) ═══════════════════════════
   * The rev said "disk is ahead" whenever ANY other window had written — and every window writes on the way
   * in and on the way out even when nothing changed: the boot's history.reset() commits, the commit
   * autosaves, and a closing window's pagehide flushes. So FreeMotion open on his PC, opened again from the
   * installed app or a bookmark, looked at and closed, left the FIRST window stale: it refused every save
   * after that while he carried on working in it, all of it gone at the next reload, and the one sign was a
   * toast saying newer changes had been saved elsewhere when there were none. Two halves:
   *  · a write that would change nothing is not made, so opening and closing a window no longer moves the
   *    rev at all (the doc on disk already IS this scene — the read-back had nothing to check);
   *  · when disk IS ahead, the question is whether it is ahead in what he MADE. If the project and its layers
   *    on disk are exactly what this tab last wrote or loaded, the other window moved the number and nothing
   *    else — this tab adopts it and keeps saving. Anything else is newer work, and the #306 guard stands. */
  // The ONE place a scene doc is written. Returns true only if the bytes actually landed.
  function writeScene() {
    if (!curKey()) { _writeFail = null; return true; }   // queue 936: no project open — nothing to save, and nothing lost
    if (_older === '') return true;   // #1233: the older text he chose is still opening
    if (_bound && markOf(boundId) !== _seat.mark) robbed(boundId);   // #1233: another window took the project while this one was frozen
    if (_stale) { _writeFail = 'stale'; return false; }
    const raw = diskRaw(), dr = revOf(raw);
    if (dr > _docAt) {
      const mine = workOf(lastDoc);   // parsed only here — a rare moment, never on an ordinary save
      if (mine === null || mine !== workOf(raw)) { _stale = true; warnStale(); _writeFail = 'stale'; return false; }
      _docAt = dr; lastRev = Math.max(lastRev, dr); lastDoc = raw;   // the same work under a higher number: nothing of his is on disk that is not on this screen
    }
    /* rev FIRST in the serialised doc, so diskRev()'s anchored regex can find it without a parse. Built from the
       doc's own JSON — byte for byte what stringifying { rev, ...doc } wrote — so "would this change anything"
       is one string compare against disk rather than a second serialisation. */
    const tail = tailNow(), head = '{"rev":' + dr;
    if (_older !== null) {   // #1233: he opened an older text, told that the newest copy could not be read
      if (workHere() === _older) { _writeFail = null; return true; }   // only looked at: nothing is written, and that copy stays the newest
      _older = null; _free = _spared = true;
      lastRev = Math.max(lastRev, (spareNotes() || {})[tabId()] || 0);   // numbered above the copy it replaces, so the note never goes down: if it never gets there, the next start says so
    }
    if (raw && dr === lastRev && raw.length === head.length + tail.length && raw.startsWith(head) && raw.endsWith(tail)) {
      lastDoc = raw; _writeFail = null; return true;   // disk already holds exactly this — no write, no new rev
    }
    const rev = (_spared ? Math.max(dr, lastRev) : dr) + 1, knew = lastRev;   // #1233: above the spare copy's number too
    const str = '{"rev":' + rev + tail;
    try { localStorage.setItem(curKey(), str); }
    catch (e) { return refused(e, rev, str, raw); }   // #1233: kept in the big store instead
    if (diskRev() !== rev) return refused({ name: 'QuotaExceededError' }, rev, str, raw);   // the write silently did nothing
    lastRev = _docAt = rev; lastDoc = str; _writeFail = null;
    if (_spared) spareLanded(knew);
    return true;
  }
  function tailNow() { const body = JSON.stringify(sceneDoc(), FM.jsonReplacer); return body === '{}' ? '}' : ',' + body.slice(1); }   // the scene as it is stored, after its number
  /* ⚠️ queue 690: IS THERE WORK ON THIS SCREEN THAT THE DISK DOES NOT HAVE? Asked only after a write was
     refused, so the cost (one parse of the doc) is paid on a full phone and never on an ordinary switch.
     A refused write is not by itself lost work — on a full store, rewriting a doc that has not changed
     can be refused too — and asking "leave anyway?" over nothing would teach him to tap through the one
     question that matters. The project and its layers are what he made; the selection is not compared.
     #1233: …and not in the spare copy either. */
  function unsavedOnScreen() { return _writeFail === 'refused' && !!curKey() && differs(diskRaw()) && !hasIt(); }
  function differs(raw) { try { return workOf(raw) !== workHere(); } catch (e) { return true; } }   // cannot tell — say there is, the question is cheaper than the loss
  // load()/open() call this so a fresh document resets the guard for the new project.
  function adoptRev(r, raw) {
    lastRev = _docAt = (typeof r === 'number' && isFinite(r)) ? r : 0; lastDoc = typeof raw === 'string' ? raw : null; _stale = false; _staleWarned = false;
    _writeFail = _kept = _older = _lost = null; _spared = _free = false; _told = ''; _spareFails = 0; clearTimeout(_spareTimer); saveAlarm();   // #1233
  }
  FM._sceneRevState = function () { return { lastRev, stale: _stale, disk: diskRev() }; };   // suite hook

  // The autosaved scene document. selectedIds is persisted too so a multi-layer selection survives a
  // reload/undo instead of silently collapsing to one layer (align/distribute act on the whole set). (#20)
  function sceneDoc() {
    return { project: FM.scene.project, layers: FM.scene.layers, selectedId: FM.scene.selectedId, selectedIds: FM.scene.selectedIds };
  }
  // Surface a localStorage quota failure ONCE (autosave runs every 600ms — don't spam). The scene
  // JSON can outgrow the ~5MB quota on a heavy project; silently swallowing it stops persistence
  // with no sign, and a reload then reverts to the last write that fit. (#15)
  let _quotaWarned = false;
  /* queue 1003: how many writes have been refused for SPACE this session, counted before any latch. duplicateFrom reads
     it across its own writes, so Home can say "storage is full" only when that was the cause, not for a failed read. */
  let _quotaHits = 0;
  let _dupWhy = null;   // see FM.projects.lastDuplicateWhy
  function warnQuota(e) {
    const quota = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
    if (quota) _quotaHits++;
    if (_writeFail === 'refused') return;   // #1233: the open project itself is refused, and spareSaid says what became of it
    if (quota && !_quotaWarned) { _quotaWarned = true; if (FM.toast) FM.toast('Storage full — autosave paused. Use ' + (FM.cogMark ? FM.cogMark() : 'Settings') + ' → App settings → Save a project file to keep your work.', 5000); }   // #1255 S71b: the drawn cog under the look
  }

  /* ═══ #1233: A SPARE COPY WHEN THE SMALL STORE IS FULL, AND ONE EDITING WINDOW PER PROJECT ═══════════════════════════════════
   * Every project's text shares the browser's small quick store (localStorage, about 5 MB for all of them together). Once that was full nothing was saved any more: a reload, a
   * closed tab or an iPhone putting the app away lost everything since. The big store (IndexedDB) has far more room, so a save the small one refuses is kept THERE, whole, and
   * that copy is what opens while it is the newest. A project that fits never comes near any of this.
   *  THE COPY: at most one per project, { rev, base, by, at, text, unnoted? }, in a database of its own (an older build's start-up sweep deletes whatever it does not know from the media
   *    store). `base` is the number of the stored text it was made from: while that is the stored one, the copy is the newest. Any other number: both have moved on since (an
   *    older build after a rollback), and both are kept (keepBoth).
   *  THE NOTE: fm.spare, { project: number }, has an entry exactly while a copy is, or was to be, the newest text: in before the copy, out in the same task as the save that
   *    lands. So a project without one never waits for a second database, and an entry without its copy says that the last change never got there (the app was closed in between,
   *    or the browser cleared the big store): he is told, once. It has to fit in a full store, so it is written with room to grow, or without where that does not fit. No note at
   *    all: the big store is asked, and a copy kept then says so (`unnoted`: by which window): opened by another, it may lack a last change, and he is told that once.
   *  THE SEAT: a Web Lock named after the project. A window has it from before it reads the project until it has left it and its last copy is in, so nothing here has to find out
   *    which of two windows is the newer. A second one gets the closed card (seatFor). It asks the first one to save and let go, and takes the seat by force only when nobody
   *    answers (an iPhone freezes a tab it has put away): then a MARK goes into the small store first, which the frozen window reads before it writes anything again.
   *  NO WEB LOCKS (Safari before 15.4): no seats and no card. The #306 guard above, and the same for the copy: no window writes over, hides or takes away one it does not know. */
  const SPARE_DB = 'freemotion-spare', SPARE_STORE = 'docs', SPARE_KEY = 'fm.spare', SPARE_PAD = 2560, SEAT = 'fm.edit.';
  const ME = newId('w'), waitMs = ms => new Promise(r => setTimeout(r, ms));   // ME: this window, as the copies and the other windows know it
  let SPARE_WAIT = 5000, _spareRefuse = false;   // how long the big store may take to answer; a suite seam
  const _jobs = new Map();   // project id → what is to be done with its copy: { rev, base, by, text } to keep one, without a text to take it away
  let _spareRun = null;      // the run that does them, one at a time
  const _spent = new Map();  // project id → a copy that a save has made old: known until it has gone, also where its delete failed
  // …and of the project open here:
  let _kept = null;          // the copy that is in the big store, as far as this window knows
  let _spared = false;       // there is one, or was to be: the note's entry is this window's
  let _older = null;         // he opened an older text, told that the copy could not be read: the work in it, until he changes it ('' while it opens)
  let _free = false;         // …and he has changed it: that copy may be written over
  let _told = '', _spareFails = 0, _spareTimer = null;
  let _lost = null;          // its last change never got there, and he has not been told yet
  let _seat = null;          // its seat: a function that gives it back, with the mark as it was when this window took it
  let _wanted = null, _noSeat = null;   // what a start could not open; a landing that was not to be had
  function cardOf(id) { return FM.projects.list().find(p => p && p.id === id) || null; }
  function saidName(id) { return '“' + String((cardOf(id) || {}).name || 'Untitled').slice(0, 80) + '”'; }

  function spareNotes() { try { const v = JSON.parse(localStorage.getItem(SPARE_KEY)); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; } }
  function spareNotesPut(v) {
    const s = JSON.stringify(v);
    try { localStorage.setItem(SPARE_KEY, s.padEnd(SPARE_PAD)); return true; } catch (e) {}
    try { localStorage.setItem(SPARE_KEY, s); return true; }   // no room for that: as it is, which still says what it has to
    catch (e) { const had = !!spareNotes(); try { localStorage.removeItem(SPARE_KEY); } catch (e2) {} if (had) spareUnnoted(); return false; }   // better no note than one that is not true; what it said, the copies say from now on
  }
  /* The note has had to go (second review of #1233, 1): nothing says any more that a change never got to its copy, or was on its way to it. So from now on every copy, and every
     copy on its way, says that it may lack one, as a copy kept with no note does (`unnoted`: newest's `maybe` everywhere but here). A mark another window put there stays its own.
     Only when there was a note: with none there was nothing to lose, and a start's sweep in a store with no room for one marks nothing he has been told of. Errors are let be. */
  function spareUnnoted() {
    _jobs.forEach(j => { if (j.text && !j.unnoted) j.unnoted = ME; });
    if (_kept && !_kept.unnoted) _kept.unnoted = ME;
    spareTx('readwrite', st => {
      const c = st.openCursor();
      c.onsuccess = () => { const cur = c.result; if (!cur) return; const r = cur.value; if (r && !r.unnoted) { r.unnoted = ME; cur.update(r); } cur.continue(); };
    }).catch(() => {});
  }
  /* A change, and no note to say that its copy is on its way (second review of #1233, 2): the copy there says first that it may lack it, in a transaction of its own that is on its way
     before the change's copy (refused). Should the app end before that one is in, the next start says the last change may not have been kept, also after he was told so once.
     Once per copy: the copy the change makes says it too. A mark in another window's name is looked at in the store: what this window knows of it may be older than his OK. */
  function spareDoubt() {
    const id = tabId();
    if (!id || !_kept || _kept.unnoted === ME || _stale || spareNotes()) return;
    _kept.unnoted = ME;
    spareTx('readwrite', st => { const g = st.get(id); g.onsuccess = () => { const r = g.result; if (r && !r.unnoted) { r.unnoted = ME; st.put(r, id); } }; }).catch(() => {});
  }
  /* True when the note now says it. False with no note, or none that could be written: then the copy says that it was kept unnoted (refused) */
  function spareNote(id, rev) { const n = spareNotes(); if (!n) return false; if ((n[id] || 0) === rev) return true; if (rev) n[id] = rev; else delete n[id]; return spareNotesPut(n); }
  /* One transaction in the spare store, its connection closed after. Rejects when the store will not open, refuses, or has not answered in time: it is undone then, so that no answer
     never means "it may be kept after all" (one already on its way to the disk is waited for once more). */
  function spareTx(mode, run) {
    return new Promise((res, rej) => {
      const r = indexedDB.open(SPARE_DB, 1);
      let out, db = null, tx = null, over = false, t = 0;
      const end = (how, v) => { if (over) return; over = true; clearTimeout(t); if (db) db.close(); how(v); };
      const no = e => end(rej, e || new Error('the spare store did not answer'));
      t = setTimeout(() => { try { tx.abort(); } catch (e) { if (tx) { t = setTimeout(no, SPARE_WAIT); return; } } no(); }, SPARE_WAIT);
      r.onupgradeneeded = () => { r.result.createObjectStore(SPARE_STORE); };
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        db = r.result; if (over) { db.close(); return; }
        try {
          tx = db.transaction(SPARE_STORE, mode); tx.oncomplete = () => end(res, out); tx.onerror = tx.onabort = () => no(tx.error);
          run(tx.objectStore(SPARE_STORE), v => { out = v; });
        } catch (e) { no(e); }
      };
    });
  }
  function spareGet(id) { return spareTx('readonly', (st, say) => { const g = st.get(id); g.onsuccess = () => say(g.result || null); }); }
  async function spareSettled() { while (_spareRun) await _spareRun; }

  /* THE ONE ANSWER to which text of a project is the newest: { text, at, rec, lost, maybe, parted }. `at` is the stored text's number, `rec` the copy when the
     text is the copy's, `lost` that a change noted after it never got there, `maybe` that one may not have, `parted` a copy that is neither newer nor older. Rejects when there is a
     copy, or may be one, and it cannot be read. */
  async function newest(id) {
    const n = spareNotes(), now = rec => { const raw = storedText(id); return { text: rec ? rec.text : raw, at: revOf(raw), rec: rec || null }; };
    if (n && !n[id]) return now();
    for (let again = !navigator.locks; ; again = false) {
      await spareSettled();   // this window's own may still be on its way
      const rec = await spareGet(id), raw = storedText(id), lost = ((spareNotes() || {})[id] || 0) > (rec ? rec.rev : 0);
      if (lost && again) { await waitMs(SPARE_WAIT * 1.2); continue; }   // without locks it may be another window's: there by then, or never
      if (rec && docOf(raw) && rec.base !== revOf(raw)) return Object.assign(now(), { parted: rec, lost: lost });
      if (rec && !docOf(rec.text)) throw new Error('the spare copy is damaged');
      return Object.assign(now(rec), { lost: lost, maybe: !lost && !!rec && !!rec.unnoted && rec.unnoted !== ME });   // maybe: kept where no note could say a change was on its way, by a window that has gone since
    }
  }
  /* …as a document, for whoever takes it whole: the scene on this screen when the small store refused it. Null when it cannot be read: an older one is
     never passed off as it. */
  async function docNow(id) {
    if (id === tabId() && !FM.storage.flushSync() && _writeFail === 'refused') return JSON.parse('{"rev":' + lastRev + tailNow());
    try { return docOf((await newest(id)).text); } catch (e) { return null; }
  }

  /* ── A save the small store refused. What he is told waits for the copy: nothing is lost unless that fails too. ── */
  function refused(e, rev, text, raw) {
    const id = tabId(), base = revOf(raw);
    if (raw && !_spared && workOf(raw) === workOf(text)) { _writeFail = null; return true; }   // only the selection changed: that is no work
    _writeFail = 'refused'; warnQuota(e);
    if (_kept && _kept.rev === lastRev && _kept.base === base && madeIn(_kept.text) === madeIn(text)) { lookAgain(); return false; }   // the copy has all he made
    const q = _jobs.get(id); if (q && q.text && q.base === base && madeIn(q.text) === madeIn(text)) return false;   // …or the one on its way does: no second number for the same work (one that fails is tried again by spareSaid)
    const n = spareNotes(), free = _free ? 2 : n && !n[id] ? 1 : 0;   // 1: the note says there is none, so what is there all the same is left over
    lastRev = rev; _spared = true; const noted = spareNote(id, rev);
    spareJob(id, { rev: rev, base: base, by: ME, text: text, free: free, unnoted: noted ? null : ME });
    return false;
  }
  function madeIn(text) { const a = text.indexOf(','), b = text.lastIndexOf(',"selectedId":'); return text.slice(a, b > a ? b : undefined); }   // a saved text without its number and the selection
  function lookAgain() { if (_kept && !_stale && !_jobs.has(tabId())) spareJob(tabId(), Object.assign({}, _kept)); }   // is it still there? Put there again when the browser has cleared it, but never over a newer one that is on its way
  function spareJob(id, j) {
    j.knew = j.knew || _kept || _spent.get(id); j.mark = _seat && _seat.mark;
    if (!j.text && !j.free && j.knew) _spent.set(id, j.knew);
    _jobs.set(id, j); if (!_spareRun) _spareRun = spareWork();
  }
  async function spareWork() {
    while (_jobs.size) {
      const [id, j] = _jobs.entries().next().value;
      let r = { how: 'no' };
      try { r = await (j.text && _spareRefuse ? r : spareTx('readwrite', (st, say) => { const g = st.get(id); g.onsuccess = () => say(spareDo(st, id, g.result, j)); })); } catch (e) {}
      if (_jobs.get(id) === j) _jobs.delete(id);   // done, and no newer one has taken its place
      if (!r || r.how === 'kept' || r.how === 'theirs') { _spent.delete(id); if (!j.text && id === tabId()) _free = false; } else if (!j.text) spareAgain(id, j);
      try { if (j.text) spareSaid(id, j, r); else if (r && r.how === 'theirs') spareNote(id, r.rev); } catch (e) {}   // a copy that stays keeps its entry
    }
    _spareRun = null;
  }
  /* A copy that could not be taken away though a save has landed since, or its project has been deleted: tried again, that copy alone. With no note, the next start takes one left
     behind for a second version of the project, or for all that is left of it. */
  function spareAgain(id, j) {
    const n = j.tries || 0, seat = _seat;
    setTimeout(() => {
      if (_jobs.has(id) || (id === tabId() && _spared)) return;   // a newer one sees to it, or there is a good copy by now
      const any = j.free === 2 && (id === tabId() ? seat === _seat : !!j.gone && !storedText(id) && !cardOf(id));
      if (any || _spent.has(id)) spareJob(id, { free: any ? 2 : 0, gone: j.gone, knew: _spent.get(id), again: !any, tries: n + 1 });
    }, Math.min(60000, 500 * Math.pow(2, n)));
  }
  /* One of them, inside its transaction: what is there is looked at again, and nothing this window does not know is written over or taken away. */
  function spareDo(st, id, rec, j) {
    if (j.again && !(rec && j.knew && rec.by === j.knew.by && rec.rev === j.knew.rev)) return null;   // that copy has gone: what is there now is another one
    const mine = !rec || rec.by === ME || j.free === 2 || (j.free === 1 && rec.base !== j.base) || (!!j.knew && rec.by === j.knew.by && rec.rev === j.knew.rev);
    if (j.text && (markOf(id) !== j.mark || revOf(storedText(id)) !== j.base)) return { how: 'old' };   // a save has landed since, or another window has the project
    if (!mine) return { how: 'theirs', rev: rec.rev };
    if (!j.text) { st.delete(id); return null; }
    if (!rec || rec.text !== j.text || rec.rev !== j.rev || rec.by !== j.by) { rec = { rev: j.rev, base: j.base, by: ME, at: Date.now(), text: j.text }; if (j.unnoted) rec.unnoted = j.unnoted; st.put(rec, id); }
    return { how: 'kept', rec: rec };
  }
  /* What became of a copy. One miss is tried again without a word (an iPhone drops the connection of an app it puts away); from the second on nothing
     holds his work: he is told, and the sign goes up (js/app.js FM.saveAlarm) until a save lands. */
  function spareSaid(id, j, r) {
    if (id !== tabId() || _stale || !_spared) return;   // left, or a save has landed since
    if (r.how === 'kept') {
      _kept = r.rec; _spareFails = 0;
      if (_writeFail === 'refused') spareTell('kept', 'Storage for projects is full. This one is still being kept, in a spare copy. Delete a project you no longer need to make room.', 7000);
    } else if (r.how === 'theirs') { spareNote(id, r.rev); _stale = true; _writeFail = 'stale'; warnStale(); }
    else if (r.how === 'old') FM.storage.flushSync();   // writeScene knows what that means
    else {
      if (_kept && _kept.rev === j.rev) { _spent.set(id, _kept); _kept = null; _writeFail = 'refused'; }   // it may be gone, and nobody leaves on the strength of it. Whose it was stays known: a copy that an earlier start kept is this window's to write over all the same
      if (++_spareFails > 1 && id !== _taking) spareTell('none', 'Storage full: autosave paused. Use ' + (FM.cogMark ? FM.cogMark() : 'the cog') + ' → App settings → Save a project file to keep your work.', 5000);   // his rule 16 (#1304): no em or en dash in a word he is shown
      clearTimeout(_spareTimer);
      _spareTimer = setTimeout(() => { if (_writeFail === 'refused') FM.storage.flushSync(); }, Math.min(60000, 500 * Math.pow(2, _spareFails)));
    }
    saveAlarm();
  }
  let _taking = null;   // #1363: the project an import has just made. With no room it goes again and the import says so: autosave is not paused
  function spareTell(what, msg, ms) { if (_told !== what && FM.toast) FM.toast(msg, ms); _told = what; }   // once, when it becomes true of this project
  function saveAlarm() { if (FM.saveAlarm) FM.saveAlarm(_writeFail === 'refused' && _spareFails > 1); }
  /* The small store has the project again: the note's entry goes now, the copy after it. A higher number than this window knew is another window's, and stays. */
  function spareLanded(knew) {
    const id = tabId(), free = _free;
    if (free || ((spareNotes() || {})[id] || 0) <= knew) spareNote(id, 0);
    spareJob(id, { free: free ? 2 : 0 });
    _spared = false; _kept = null; _spareFails = 0; _told = ''; clearTimeout(_spareTimer); saveAlarm();   // _free goes with the copy (spareWork)
  }
  async function spareForget(id) {   // the project is going, and its copy with it, whoever kept it
    const n = spareNotes();
    _jobs.delete(id); if (id === tabId()) { _spared = false; _kept = null; }
    if (n && !n[id] && !_spareRun) return;
    await spareSettled(); spareNote(id, 0); spareJob(id, { free: 2, gone: true }); await spareSettled();
  }
  function hasIt() { return !!_kept && !differs(_kept.text); }   // does the copy hold everything on this screen?
  async function onlyHere(how) {   // would leaving lose work? A copy on its way is waited for, and the look whether it is still there (not for long where `noWait` is asked)
    if (_writeFail !== 'refused') return false;
    await (how && how.noWait ? Promise.race([spareSettled(), waitMs(800)]) : spareSettled());
    return unsavedOnScreen();
  }
  /* A change that never got there is told when he is in that project again, not on the Home a start lands on. The note says what is there once he has read it.
     One that may not have got there (a copy kept unnoted, by a window that has gone since) is told once: then the copy no longer says so. */
  function sayLost() {
    const l = _lost;
    if (!l || l.id !== tabId() || !FM.ask || (FM.home && FM.home.isOpen && FM.home.isOpen())) return;
    _lost = null;
    return FM.ask(l.maybe ? { title: 'The last change may not have been kept', single: true, ok: 'OK', message: 'Storage for projects was so full when you last worked on ' + saidName(l.id) +
      ' that the app could not keep track of its changes. If it closed just after one, that change may be missing: everything before it is here. Delete a project you no longer need to make room.',
    } : { title: 'The last change was not kept', single: true, ok: 'OK', message: 'Storage for projects was full when you last worked on ' + saidName(l.id) + ', and ' +
      (l.some ? 'the last change before the app closed was not kept. Everything before it is here.' : 'what you changed then was not kept. The version before it is here.') + ' Delete a project you no longer need to make room.',
    }).then(v => {
      if (l.id !== tabId()) return;
      if (!v && FM.ask.isOpen && FM.ask.isOpen()) { _lost = l; return; }   // another question took its place
      if (l.maybe) return spareTold(l.id, l.maybe);
      spareNote(l.id, _kept || _writeFail === 'refused' ? lastRev : 0);
    });
  }
  function spareTold(id, rev) {
    if (_kept && _kept.rev === rev) delete _kept.unnoted;
    return spareTx('readwrite', st => { const g = st.get(id); g.onsuccess = () => { const r = g.result; if (r && r.rev === rev && r.unnoted) { delete r.unnoted; st.put(r, id); } }; }).catch(() => {});
  }
  /* This window gives the seat of a project back with its last copy in (`rev`, the newest it has): no change of it can be on its way any more, so the copy no longer says, in
     this window's name, that it may lack one (second review of #1233, 5). Before the seat goes: a window that takes it then reads it so. A change he has not been told of yet
     (`lost`) stays to be told. */
  function spareLeft(id, rev, lost) {
    if (!id || (lost && lost.id === id)) return null;
    return spareTx('readwrite', st => { const g = st.get(id); g.onsuccess = () => { const r = g.result; if (r && r.unnoted === ME && r.rev === rev) { delete r.unnoted; st.put(r, id); } }; }).catch(() => {});
  }
  /* Leave anyway: what he threw away himself is not told of when that project opens again. The note says what is there, while its seat is still this window's. */
  async function letGo(id) {
    const free = await takeSeat(id, 0); if (!free) return;
    try {
      await spareSettled(); const was = (spareNotes() || {})[id], rec = await spareGet(id);
      if (was && (spareNotes() || {})[id] === was) spareNote(id, rec ? rec.rev : 0);
    } catch (e) {}
    free();
  }
  /* A copy and a stored text that have both moved on: the copy becomes a project of its own. False when there is no room for one: then neither is touched, and the project waits. */
  async function keepBoth(id, rec) {
    const d = docOf(rec.text);
    if (d && workOf(rec.text) !== workOf(storedText(id))) {
      const name = String((cardOf(id) || {}).name || 'Untitled').slice(0, 80) + ' (kept copy)', made = await FM.projects.duplicateFrom(d, { name: name, srcIds: [id] });
      if (made && FM.home && FM.home.refresh) FM.home.refresh();
      if (FM.ask) await FM.ask(Object.assign(made
        ? { title: 'Two versions of ' + saidName(id), message: 'It was changed in two places, so both are kept. The other one is on Home as “' + name + '”.' }
        : { title: 'No room to open ' + saidName(id), message: 'It was changed in two places, and there is no room to show both. Nothing is lost: delete a project you no longer need, then open it again.' }, { ok: 'OK', single: true }));
      if (!made) return false;
    }
    spareNote(id, 0); spareJob(id, { knew: rec }); await spareSettled();
    return true;
  }

  /* Which projects other windows have open: a Set, empty when none. Null: this browser cannot say. The list names the window of every lock, and one of our own in it says which of
     them this window is: a seat it has just given back is in the list for a moment longer, and is no other window's. */
  async function elsewhere() {
    const L = navigator.locks, own = 'fm.here.' + ME;
    try {
      return await L.request(own, async () => {
        const held = (await L.query()).held, here = held.find(l => l.name === own).clientId;
        return new Set(held.filter(l => l.name.startsWith(SEAT) && l.clientId !== here).map(l => l.name.slice(SEAT.length)));
      });
    } catch (e) { return null; }
  }
  /* The documents in the big store: { docs: [{ id, doc }] of all but `but`, own: that one's, all }. `all` is false when that may not be everything: it does not answer, one
     cannot be read, or another window may be putting one there now. A copy is written only while its project's seat is held, so only a project another window has open can
     have one on its way, and only where the note is ahead of its copy or there is no note: the copies of those projects, or what the note has of them, changed over the time a
     copy takes. (This window's own project is on its screen, and whoever asks reads that too.) `tidy`, the start-up sweep: copies of no use to anybody go, and the note is
     written as it really is, which is also how it first comes to be. */
  async function spareDocs(but, tidy, quick) {   // quick: a delete, which does not wait to read them twice (second review of #1233, 4): what may still be in use stays for the sweep
    const n = spareNotes(), out = { docs: [], own: null, all: true }, recs = new Map();
    if (!tidy && n && !Object.keys(n).length) return out;   // nothing noted: no copy is the newest text of anything. The sweep looks all the same, for what a cut-off delete left
    const others = await elsewhere(), open = id => id !== but && id !== tabId() && (!others || others.has(id));
    const read = () => spareTx('readonly', st => { const c = st.openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { recs.set(cur.key, cur.value); cur.continue(); } }; });
    const revs = () => JSON.stringify(Array.from(recs).filter(r => open(r[0])).map(r => [r[0], r[1].rev]));
    const held = m => JSON.stringify(Object.keys(m || {}).filter(open).sort().map(id => [id, m[id]]));   // what the note says of the projects other windows have open
    await spareSettled();
    try {
      await read();
      if ((!others || others.size) && (!n || Object.keys(n).some(id => open(id) && !((recs.get(id) || {}).rev >= n[id])))) {
        /* With no note, or one that is ahead of the copy of a project another window has open: a copy on its way at the first read is in, or given up, by the second. What has
           not moved by then is all there is: ahead of its copy, the note has a change that was cut off, which that project tells when he is in it (second review of #1233, 3) */
        if (quick) out.all = false;
        else { const was = revs() + held(n); await waitMs(SPARE_WAIT * 1.2); recs.clear(); await read(); out.all = revs() + held(n && spareNotes()) === was; }
      }
    } catch (e) { out.all = false; return out; }
    if (tidy) await spareTidy(recs);
    recs.forEach((rec, id) => { const d = docOf(rec.text); if (id === but) out.own = d; else if (d) out.docs.push({ id: id, doc: d }); else out.all = false; });
    return out;
  }
  async function spareTidy(recs) {
    const n = spareNotes(), now = {}, spent = [], there = id => !!storedText(id) || !!cardOf(id), idx = [];
    /* No note, no text and no card: the browser has cleared the small store alone, and these copies are all that is left of their projects. They get their cards back */
    if (!n) recs.forEach((rec, id) => {
      const d = docOf(rec.text), P = d && d.project;
      if (d && !there(id)) idx.push({ id: id, name: P.name || 'Untitled', created: rec.at, modified: rec.at, width: P.width, height: P.height, duration: P.duration, layers: realLayers(d).length, thumb: null });
    });
    if (idx.length && FM.projects.saveIndex(FM.projects.list().concat(idx)) && FM.home && FM.home.refresh) FM.home.refresh();
    recs.forEach((rec, id) => {
      if (there(id) && (!n || n[id] || rec.base === revOf(storedText(id)))) now[id] = Math.max(rec.rev, (n && n[id]) || 0);
      else if (n) spent.push(id);
    });
    Object.keys(n || {}).forEach(id => { if (!now[id] && there(id)) now[id] = n[id]; });   // it never got there: its project says so when it opens
    _jobs.forEach((j, id) => { if (j.text) now[id] = Math.max(now[id] || 0, j.rev); });   // a copy on its way while the store was read (its transaction waits behind that read) is in the note too
    if ((!n || JSON.stringify(n) !== JSON.stringify(now)) && spareNotesPut(now)) _jobs.forEach(j => { j.unnoted = null; });   // …which says it now
    if (spent.length) try { await spareTx('readwrite', st => { const m = spareNotes(); if (m) spent.forEach(id => { if (!m[id]) st.delete(id); }); }); } catch (e) {}
  }

  /* ── The seat ── */
  const _seats = new Map();   // project id → this window's seat in it: { n: how many here use it, free: gives it back, got, mark: the mark as it was then, lost: taken from this window }
  let _seatLine = null;       // how the windows talk: { ask: project, from }, answered { to, id, why }: '' is "I am saving", any other why it stays there. { gaveUp: project, from }: it has stopped waiting
  const _gaveUp = new Set();  // 'window project' of each that stopped waiting while this window was saving for it
  function markOf(id) { try { return localStorage.getItem(SEAT + id); } catch (e) { return null; } }
  /* Resolves a function that gives the seat back, or null when another window has it and does not leave within `ms`. `force`: taken from it. Only the browser's own answer is a no,
     asked for again every 50 ms while there is time: by a clock here, a start too busy to hear that answer in time opened nothing, though nobody else had the project. */
  function takeSeat(id, ms, force) {
    const L = navigator.locks, had = _seats.get(id), h = { n: 0, free: null, got: null, mark: markOf(id), lost: false };
    const use = s => {
      let out = false; s.n++;
      const back = () => { if (out) return; out = true; if (--s.n) return; if (_seats.get(id) === s) _seats.delete(id); if (s.free) s.free(); };
      back.mark = s.mark; back.lost = () => s.lost; return back;
    };
    if (had) return had.got.then(ok => (!ok ? null : _seats.get(id) === had ? use(had) : takeSeat(id, ms, force)));
    if (!L || !L.request) return Promise.resolve(use(h));
    if (!_seatLine && typeof BroadcastChannel === 'function') { _seatLine = new BroadcastChannel('fm.edit'); _seatLine.addEventListener('message', e => seatAsked(e.data || {})); }
    _seats.set(id, h);
    h.got = new Promise(res => {
      let quiet = 0; const silent = setInterval(() => { if (++quiet === 50) { clearInterval(silent); res(true); } }, 100);   // no answer at all in 5 s: as good as no locks. Counted, as this window may be put away meanwhile
      const gone = () => { if (_seats.get(id) !== h) return; _seats.delete(id); res(false); if (h.n) { h.lost = true; robbed(id); } };   // another window has it, or has taken it
      const ask = left => L.request(SEAT + id, force ? { steal: true } : { ifAvailable: true }, lock => {
        clearInterval(silent);
        if (_seats.get(id) !== h) return;   // given back before the answer came
        if (!lock) { if (left > 0) setTimeout(ask, 50, left - 50); else gone(); return; }
        if (!force) h.mark = markOf(id);
        res(true); return new Promise(free => { h.free = free; });
      }).catch(() => { if (h.free) gone(); else res(true); });   // …or this page has no locks
      ask(ms);
    });
    return h.got.then(ok => (ok ? use(h) : null));
  }
  /* For Home's Delete, a name given there, …: a project is changed from outside only while no other window has it open. */
  async function whileFree(id, what, run) {
    const free = await takeSeat(id, 300);
    if (!free) { if (FM.toast) FM.toast(saidName(id) + ' is open in another window, so it was not ' + what + '. Close it there first.', 5000); return false; }
    try { return await run(); } finally { free(); }
  }
  /* …and in this window: a project is not opened while a new name for it is on its way, nor the other way round. */
  const _line = new Map();
  function inLine(id, run) { const p = Promise.resolve(_line.get(id)).then(run, run); _line.set(id, p); return p; }
  /* What opening a project takes: its seat, then its newest text (textFor). Null: he stays where he is, and knows why. `o.asking` is called before anything is asked (Home puts
     its half-gone screen back first). On a landing (o.landing) nothing is asked and nothing said. */
  async function claim(id, o) {
    const from = tabId(), free = await seatFor(id, o);
    let got = null; if (free && tabId() === from) try { got = await textFor(id, o); } catch (e) {}
    if (got && tabId() === from) return { free: free, got: got };
    if (o.landing) _noSeat = id;
    if (free) free();
    return null;
  }
  async function seatFor(id, o) {
    const free = await takeSeat(id, 300);
    if (free || o.landing || !FM.ask) return free;
    if (o.asking) o.asking();
    if (!o.use && !(await closedCard(saidName(id) + ' is open in another FreeMotion window or tab. Use it here saves it there first, then opens it here.'))) return null;
    const got = await askForSeat(id);
    if (typeof got === 'function') return got;
    await FM.ask({ title: 'Still open in the other window', message: got, ok: 'Home', single: true, plain: true });   // Home is behind it
    return null;
  }
  function closedCard(message) { return FM.ask({ title: 'Open in another window', message: message, ok: 'Use it here', cancel: 'Home' }).then(v => !!v); }
  /* Use it here. The other window saves and lets go, or says why not. One that does not answer in a second is frozen: the mark first, then the seat by force. */
  async function askForSeat(id) {
    let heard = null;
    const hear = e => { const m = e.data || {}; if (m.to === ME && m.id === id) heard = m.why || heard || ''; };
    const left = () => { if (_seatLine) _seatLine.postMessage({ gaveUp: id, from: ME }); };   // this window closes while it waits: nobody is coming for it (second review of #1233, 6)
    window.addEventListener('pagehide', left);
    if (_seatLine) { _seatLine.addEventListener('message', hear); _seatLine.postMessage({ ask: id, from: ME }); }
    try {
      for (let i = 0; i < 80; i++) {   // counted, not timed: this window may be put away meanwhile too
        const free = await takeSeat(id, 100);
        if (free || heard) return free || heard;
        if (heard === null && i >= 9) { try { localStorage.setItem(SEAT + id, newId('s')); } catch (e) {} return (await takeSeat(id, 0, true)) || 'Try again in a moment.'; }
      }
      if (_seatLine) _seatLine.postMessage({ gaveUp: id, from: ME });   // …and says so: the window saving for it keeps the project then, as nobody is coming for it
      return 'It is still being saved there. Try again in a moment.';
    } finally { window.removeEventListener('pagehide', left); if (_seatLine) _seatLine.removeEventListener('message', hear); }
  }
  async function seatAsked(m) {
    if (m.gaveUp) { if ((_seats.get(m.gaveUp) || {}).free) _gaveUp.add(m.from + ' ' + m.gaveUp); return; }
    const id = m.ask, say = why => _seatLine.postMessage({ to: m.from, id: id, why: why }), who = m.from + ' ' + id;
    if (!id || !(_seats.get(id) || {}).free) return;   // not here
    _gaveUp.delete(who);   // asked again
    say('');
    let why = '';
    for (let i = 0; i < 3 && id === tabId(); i++) {   // again when he did something while it was saving
      FM.storage.flushSync(); await FM.storage.save(); await spareSettled();
      if (id !== tabId()) return;
      if (_gaveUp.delete(who)) return;   // the window that asked has stopped waiting: the project stays here, where he is working
      const idle = FM._swReloadWhenIdle, busy = FM.collab && FM.collab.active ? 'a live session is on' : idle && idle.busy ? idle.busy() : '';
      if (!busy && !onScreenOnly() && !unlandedFiles().length) { await standDown(id, false); return; }
      why = busy ? 'That window is busy: ' + busy + '. It stays open there until that is done.'
        : 'What was changed there last is not saved anywhere yet, so it stays open there. In that window, delete a project you no longer need, or save a project file.';
    }
    if (why) say(why);
  }
  function onScreenOnly() { return differs(_docAt === lastRev || !_kept ? lastDoc : _kept.text); }   // is anything on this screen in neither store? Asked of what this window put there, whatever another did since
  /* Another window has taken the project, this one did not answer: nothing more is written from here. */
  function robbed(id) { if (id !== tabId()) return; _stale = true; _writeFail = 'stale'; setTimeout(() => standDown(id, true), 0); }
  /* This window closes the project: it was asked to, and everything is in a store, or the project has been taken. He is on Home then, as after any project that is closed, with
     the same card over it: never in the empty editor, which reads as if the project were gone. Use it here opens it again, from the stores, like any other. */
  async function standDown(id, taken) {
    if (id !== tabId() || (taken && !_stale)) return;
    const name = saidName(id), only = taken && onScreenOnly(), home = !!(FM.home && FM.home.isOpen && FM.home.isOpen());
    if (!taken) FM.projects.touchCurrent(true);   // its card on Home gets its picture, as on leaving any project
    boundId = null; clearTimeout(saveTimer); clearTimeout(_spareTimer); _writeFail = null; saveAlarm();
    if (!taken && _spared) { await spareSettled(); await spareLeft(id, lastRev, _lost); }   // everything is in a store: its copy no longer says a change may be missing
    if (only && FM.ask && (await FM.ask({ title: name + ' is open in another window now', message: 'Your last changes here are only on this screen. Saving them now would write over what was done there, so keep them as a file.', ok: 'Save a project file', cancel: 'Leave them' }))) {
      try { await FM.storage.exportProjectFile(null); } catch (e) {}
    }
    if (tabId()) return;
    await FM.projects.open(null, { confirmed: true, stood: true });
    landOnHome();
    if (home || !FM.ask || !(await closedCard(name + ' is open in another FreeMotion window now.' + (only ? '' : ' Everything you did here is saved.'))) || tabId()) return;
    if ((await FM.projects.open(id, { use: true })) && FM.home) FM.home.close({ push: true });
  }

  function openDB() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function idbGet(db, key) { return new Promise((res) => { try { const rq = db.transaction(STORE, 'readonly').objectStore(STORE).get(key); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch (e) { res(null); } }); }

  /* ═══ THE POINTER READER (queue 915 clause 5, PHASE A) ════════════════════════════════════════════
   * His answer, 22 Sep: "Yes, one copy (Recommended)" — a clip reused from Add → Media is to be stored
   * ONCE, as a pointer `{ ref: 'lib:<mid>', kind, rev }` at one shared copy under `lib:<mid>`, instead of
   * a whole new copy per tap. That was built (branch fm-store) and NOT shipped: its review
   * (audits/915-5-review.json) found that a build which cannot read `lib:` — every release before this
   * one — deletes the shared copy at its boot sweep and reads a pointer as "nothing stored", so one
   * tools/rollback.sh past the writer would blank every reused clip, and his original import, for good.
   * So it ships in two halves, and THIS is the first: it READS pointers everywhere a layer's record is
   * read, and it NEVER DELETES and NEVER WRITES a `lib:` key or a pointer. Once it has run on his phone,
   * a rollback from the writer release lands on a build that keeps and reads what the writer made.
   * Both refusals live at the bottom (idbPut / idbDel), not at each caller, because "every deleter" is
   * a list nobody can keep complete by hand — the phase-B writer has to lift them ON PURPOSE.
   * A record stored the old way, the file itself, reads exactly as it always did.
   *
   * ═══ PHASE B, THE WRITER (queue 915 clause 5) ═══════════════════════════════════════════════════
   * Phase A has been on his phone since v16.80, so a rollback now lands on a build that keeps and reads
   * everything below. What this release adds, and what it still refuses:
   *  · the FIRST reuse of a tile writes its one shared copy, `lib:<mid>`, through idbPutSharedOnce — one
   *    readwrite transaction that writes only if nothing is there, so a shared copy is never rewritten
   *    under a clip that is playing from it. Every clip made from the tile is stored as a pointer, through
   *    idbPutPointer — one transaction that writes the pointer only if the shared copy is really there.
   *  · his ORIGINAL import is never touched. It stays a whole copy under its own layer id. (The first
   *    attempt swapped it for a pointer, and the review traced a rollback blanking it for good.)
   *  · the generic idbPut still refuses a `lib:` key and a pointer, so no other route — a collab write, a
   *    restore, a stray writeMedia — can make or overwrite one by accident. Only the two writers above.
   *  · idbDel still refuses every `lib:` key: this release NEVER deletes a shared copy. Leaking one is the
   *    accepted cost; collecting them is a later, separately reviewed step.
   *  · …and idbDel refuses any key whose FILE is still held in memory by ANOTHER record or the clipboard
   *    (see heldByAnother). "Is this file in use" is decided by the file, never by a layer id alone: a
   *    pasted, split or duplicated copy plays from a Blob read out of the original's record. */
  const LIB_PREFIX = 'lib:';
  function isLibKey(k) { return typeof k === 'string' && k.indexOf(LIB_PREFIX) === 0; }
  function isRef(v) { return !!v && typeof v === 'object' && !v.file && isLibKey(v.ref); }
  /* A layer's record, with a pointer read through to the file it points at. A pointer whose shared copy
     is gone answers null — exactly what a layer with no record has always answered — so every caller's
     existing "nothing stored" path handles it, and none of them can copy the dead pointer onward.
     A pointer answers `ref` too (phase B): the clip it becomes is still a pointer, so its next save, and
     every split, duplicate or paste of it, writes a few bytes instead of the whole file again. */
  async function idbGetMedia(db, key, get) {
    get = get || idbGet;   // 1191: readChecked passes idbGetChecked, so both reads follow the one pointer rule below
    const v = await get(db, key);
    if (!isRef(v)) return v;
    const t = await get(db, v.ref);
    if (!t || !t.file) return null;
    return { file: t.file, kind: v.kind || t.kind, rev: v.rev || 0, ref: v.ref };
  }
  /* ═══ 1191 (hunt LOW): A READ THAT CAN SAY IT FAILED ═══════════════════════════════════════════════════════════════
   * idbGet answers null for "nothing is stored" AND for "the read failed", and so does readMedia. Add → Media's use()
   * drops a tile on null, so a tap while WebKit had lost the IndexedDB connection (a home-screen app back from the
   * background: WebKit bugs 273827, 277615, 197050) removed the tile for good, and once no project named its key the
   * next healthy boot sweep deleted the file as well. readMedia(key, { strict: true }) is the same read, through the
   * same pointer rule, except that it REJECTS when the store cannot be opened, the transaction cannot be made or the
   * request fails, and resolves null only when nothing is stored (a pointer whose shared copy is gone still reads as
   * nothing, as above). use() and project duplication ask for it; ordinary readers keep their quiet null. */
  function idbGetChecked(db, key) {
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readonly');   // a connection that is closing throws here, and the throw rejects
      const rq = tx.objectStore(STORE).get(key);
      rq.onsuccess = () => res(rq.result === undefined ? null : rq.result);
      rq.onerror = () => rej(rq.error || new Error('the media read failed'));
      tx.onabort = () => rej(tx.error || new Error('the media read was aborted'));
    });
  }
  async function readChecked(key) {
    const db = await openDB();
    try { return await idbGetMedia(db, key, idbGetChecked); } finally { try { db.close(); } catch (e) {} }
  }
  /* queue 915 phase B: WHICH STORED KEY A LIVE RECORD'S BYTES WERE READ OUT OF. A Blob read from IndexedDB
     is backed by that record, and whether it stays readable once the record is deleted is not something
     this app has ever measured on WebKit — so nothing deletes a record while another copy still plays
     from it. `fileKey` is stamped wherever a Blob is read from the store for a clip — hydrate, a tile
     reuse, and a template or element dropped into a project (hydratePack, review round 2: deleting the
     element with its clip still on screen was not refused) — and carried by every copy made from it
     (split, duplicate, copy/paste — app.js). */
  function heldByAnother(key) {
    if (typeof key !== 'string' || !key) return false;
    try {
      const all = (FM.media && FM.media.all && FM.media.all()) || {};
      for (const id in all) {
        if (id === key) continue;   // its OWN record: whether that one may go is the deleter's call, as it always was
        const r = all[id];
        if (r && (r.fileKey === key || r.ref === key)) return true;
      }
      const clip = Array.isArray(FM.clipboard) ? FM.clipboard : [];
      for (let i = 0; i < clip.length; i++) { const e = clip[i]; if (e && (e.fileKey === key || e.ref === key || e.stored === key)) return true; }
    } catch (e) { return true; }   // could not tell — keeping a record is always the safe answer
    return false;
  }
  function sameFile(a, b) {
    return !!a && !!b && a.size === b.size && (a.type || '') === (b.type || '') && (a.name || '') === (b.name || '') && (a.lastModified || 0) === (b.lastModified || 0);
  }
  /* 1187 bounded wait (review K1, K2): EVERY WHOLE-FILE PUT STILL OUT, WITH ITS OWN DEADLINE. A switch waiting on a
     save gives the store a window (settleOrStall, landDue, by LAND_STALL_MS below), and one put of a whole file is the
     longest stretch IndexedDB has nothing to show. So each put of a record holding a file, through idbPut or
     idbPutSharedOnce, is in _puts from the moment it is handed over until it answers: a clip's own write in save(), and
     also Replace media's kept copy (stashPrevMedia), a library tile's shared copy (shareMedia), a friend's received clip
     (collab writeMedia). IndexedDB runs readwrite transactions on the store one at a time, so his clip's read or write
     queues behind any of them, and the switch must wait while they move (K2). Each one's allowance counts from its own
     start (K1): at + LAND_STALL_MS + bytes at LAND_FLOOR_BPMS, spent once. A put that never answers stays here, but its
     deadline passes once and no later movement renews it. Thumbnails hold no file and are not counted. Another
     FreeMotion window's writes are not seen at all. Every answer is movement (savesMoved). */
  const _puts = new Set();
  function putBegin(val) {
    const f = val && val.file, n = (f && typeof f.size === 'number' && isFinite(f.size) && f.size > 0) ? f.size : 0;
    if (!n) return null;
    const q = { bytes: n, at: nowMs() };
    _puts.add(q);
    return q;
  }
  function putEnd(q) { if (q) _puts.delete(q); savesMoved(); }
  /* The shared copy, written ONCE. Resolves 'written', 'exists' (something is already there — it is never
     rewritten, because a clip may be playing from it), or false (the write failed: no room). */
  function idbPutSharedOnce(db, lk, val) {
    if (!isLibKey(lk) || !val || !val.file) return Promise.resolve(false);
    const qs = putBegin(val);   // review K2: a tile's first reuse writes its whole file here (see _puts)
    return new Promise((res) => {
      let out = false;
      try {
        const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
        const g = st.get(lk);
        g.onsuccess = () => {
          const have = g.result;
          if (have && have.file) { out = 'exists'; return; }
          st.put({ file: val.file, kind: val.kind }, lk);
          out = 'written';
        };
        tx.oncomplete = () => { if (out === 'written') storeWrote(); res(out); };
        tx.onerror = () => { warnStore(tx.error, lk); res(false); };
        tx.onabort = () => { warnStore(tx.error, lk); res(false); };
      } catch (e) { warnStore(e, lk); res(false); }
    }).then(out => { putEnd(qs); return out; });
  }
  /* A pointer, written only if the shared copy it names is really there — the check and the write are one
     transaction, so nothing can slip between them. False means "not written": the caller writes the file. */
  function idbPutPointer(db, id, ptr) {
    if (!id || isLibKey(id) || !isRef(ptr)) return Promise.resolve(false);
    _verified.delete(id);   // #860 hunt #8: see idbPut
    return new Promise((res) => {
      let out = false;
      try {
        const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
        const g = st.get(ptr.ref);
        g.onsuccess = () => {
          const t = g.result;
          if (!t || !t.file) return;   // no shared copy: a pointer at nothing would be a blank clip
          st.put({ ref: ptr.ref, kind: ptr.kind, rev: ptr.rev || 0 }, id);
          out = true;
        };
        tx.oncomplete = () => { if (out) storeWrote(); res(out); };
        tx.onerror = () => { warnStore(tx.error, id); res(false); };
        tx.onabort = () => { warnStore(tx.error, id); res(false); };
      } catch (e) { warnStore(e, id); res(false); }
    });
  }
  // Resolves TRUE only if the write actually landed. This used to resolve the same way on success and
  // on failure, and writeMedia returned a hardcoded true on top of it — so a video too big for the
  // origin quota was rejected by the browser, reported as saved, and silently missing after a reload.
  // On mobile, where the quota is far smaller and Safari rejects rather than prompting, that is most of
  // what "I cannot add long videos, it won't work" looks like from the outside.
  /* 1188: `quiet` is for a write whose CALLER says what a refusal means (Replace media's question, Undo's write-back of a kept
     copy): warnStore's 'Not enough storage to save that media' would sit dimmed behind that question, and still be up after he
     answered Keep it, where nothing is being saved and it reads as untrue. A quiet write that lands still counts as one. */
  function idbPut(db, key, val, quiet) {
    if (isLibKey(key) || isRef(val)) return Promise.resolve(false);   // queue 915: the generic writer never writes a shared copy or a pointer — only idbPutSharedOnce / idbPutPointer do (see above)
    _verified.delete(key);   // #860 hunt #8: written, so not yet read back: the next save checks it once (see _verified)
    const warn = e => { if (!quiet) warnStore(e, key); };
    const q = putBegin(val);   // 1187 bounded wait (review K1, K2): a whole file is in _puts until its put answers
    return new Promise((res) => { try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(val, key); tx.oncomplete = () => { if (!quietKey(key)) storeWrote(); res(true); }; tx.onerror = () => { warn(tx.error); res(false); }; tx.onabort = () => { warn(tx.error); res(false); }; } catch (e) { warn(e); res(false); } }).then(ok => { putEnd(q); return ok; }); }

  // Say WHY, with the real numbers, instead of failing mutely. Separate latch from warnQuota so a
  // localStorage warning earlier in the session cannot suppress this one.
  /* ⚠️ queue 690 (hunt f): A LATCH THAT NEVER LIFTS IS A MUTE BUTTON. This was one boolean, set by the first
     failure of the session and never cleared — and the project-card thumbnail that autosave refreshes every
     12 s writes through here too, so on a nearly-full phone the one warning could go on a picture he never
     asked about. Later, after clips had been saving fine, the phone filled again and he added a photo: the
     write was refused, the clip played from memory, nothing said a word, and it came back blank the next
     time the app opened. Now:
       · each thing that could not be saved is warned about once (autosave retries the same clip on every
         save, and a toast per retry would be noise), and every name is forgotten the moment a write lands —
         room came back, so the next refusal is news again;
       · the caches — card and library thumbnails, export crash-resume parts — never warn and never count:
         losing one costs a picture or a resume point, and it must not spend the warning a clip needs. */
  const _storeWarned = new Set();
  function quietKey(key) { return typeof key === 'string' && (key.indexOf('thumb:') === 0 || key.indexOf('libthumb2:') === 0 || key.indexOf('xr:') === 0); }
  function storeWrote() { _storeWarned.clear(); }
  function warnStore(e, key) {
    const quota = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
    if (quota) _quotaHits++;
    if (quietKey(key)) return;
    const what = key == null ? '' : String(key);
    if (_storeWarned.has(what) || !FM.toast) return;
    _storeWarned.add(what);
    const mb = n => (n / 1048576).toFixed(0) + ' MB';
    const say = extra => FM.toast((quota ? 'Not enough storage to save that media.' : 'Could not save that media.') + (extra || '') +
      (quota && FM.storagePersisted === false ? ' This browser has not protected FreeMotion’s storage.' : ''), 6000);
    if (quota && navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(q => say(q && q.quota ? ' Used ' + mb(q.usage || 0) + ' of ' + mb(q.quota) + '.' : '')).catch(() => say(''));
    } else say('');
  }

  // Ask once for persistent storage. Without it the browser may evict this origin's media under
  // pressure — i.e. projects can lose their clips with no user action at all. Cheap, and silent when
  // it is refused or unsupported.
  FM.storagePersisted = null;
  try {
    if (navigator.storage && navigator.storage.persist && navigator.storage.persisted) {
      navigator.storage.persisted().then(p => p ? true : navigator.storage.persist()).then(p => { FM.storagePersisted = !!p; }).catch(() => {});
    }
  } catch (e) {}
  function idbDel(db, key) {
    if (isLibKey(key)) return Promise.resolve();   // queue 915: no deleter may take a shared copy — clips in any project point at it (phase B still never collects one)
    if (heldByAnother(key)) return Promise.resolve();   // queue 915 phase B: another copy in memory still plays from this record's file — it goes at a later sweep, when nothing holds it
    _stored.delete(key);   // queue 690 (hunt 5): no longer known to be on disk — a clip brought back by undo is noted again on its next save
    _verified.delete(key);   // #860 hunt #8: …and the next save reads it again rather than skip it
    /* 1190: onabort too, the same as idbPut. A transaction that aborts while committing (WebKit losing its
       connection mid-export, a disk fault, site data cleared) fires abort with no error event, so without it
       this promise never settled and every awaiter hung: XR.clear left the export overlay stuck with a dead
       Cancel. No timeout: by the IndexedDB spec every transaction ends in exactly one complete or abort. */
    return new Promise((res) => { try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = () => res(); tx.onerror = () => res(); tx.onabort = () => res(); } catch (e) { res(); } }); }
  function idbKeys(db) { return new Promise((res) => { try { const rq = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch (e) { res([]); } }); }
  // the same, and it throws when they could not be read: for whoever would take an empty answer for "nothing is there"
  function idbKeysChecked(db) { return new Promise((res, rej) => { const tx = db.transaction(STORE, 'readonly'), rq = tx.objectStore(STORE).getAllKeys(); rq.onsuccess = () => res(rq.result || []); rq.onerror = tx.onabort = () => rej(rq.error || tx.error || new Error('keys')); }); }

  /* ═══ THE LAYER IDS A COLLAB CHECKPOINT CAN STILL BRING BACK (queue 921 S0, spec §12.4) ════════════
   * A checkpoint — `collab:ckpt:<pid>:<ts>` — is the project's document as it stood before a share
   * started, and it is what "Earlier versions…" restores from. So its layer ids are REACHABLE: every
   * sweep that decides "no project doc names this id, delete the blob" has to count them, or restoring a
   * save point would bring the layers back with every clip blank. Nothing writes one before stage 2;
   * this reads them from the moment the app can, so a checkpoint written by a later build is never
   * gutted by the boot sweep of this one.
   * The value is the document as a JSON string. The regex fallback is deliberate: a half-written or
   * truncated checkpoint cannot be parsed, and the safe reading of "I cannot tell what this names" is to
   * keep everything it appears to name. */
  function ckptLayerIds(v) {
    const out = [];
    const take = (d) => { if (d && Array.isArray(d.layers)) { d.layers.forEach(l => { if (l && typeof l.id === 'string') out.push(l.id); }); return true; } return false; };
    if (v && typeof v === 'object' && take(v)) return out;
    if (typeof v !== 'string') return out;
    try { if (take(JSON.parse(v))) return out; } catch (e) {}
    const re = /"id"\s*:\s*"([^"]{1,64})"/g;
    let m;
    while ((m = re.exec(v))) out.push(m[1]);
    return out;
  }
  FM.storage_ckptLayerIds = ckptLayerIds;   // suite seam (queue 921 S0): the real reader, not a copy

  // Repair a circular parent link carried by an already-saved (or imported) document, and SAY SO.
  // Silent repair would be worse than the bug: the user's group nesting genuinely changes, and a
  // change to their work that nobody announces is indistinguishable from corruption. Returns nothing
  // when the document was clean — a healthy project must not see a toast, or a write, at all.
  function repairAndAnnounce(layers, whenLoading) {
    const fixed = FM.repairParentCycles ? FM.repairParentCycles(layers) : null;
    if (!fixed) return null;
    // Short on purpose. #toast shrink-fits inside the 50vw its left:50% containing block leaves it, so
    // at 380px it has ~190px to wrap into — a sentence long enough to explain itself in full becomes a
    // six-line block nobody reads. The layer names and the reason go to the console for the long form.
    const msg = fixed.length === 1
      ? 'Repaired this project: “' + fixed[0] + '” was parented in a loop'
      : 'Repaired this project: ' + fixed.length + ' layers were parented in a loop';
    sayOnceSeen(msg, 7000, whenLoading);
    try { console.warn('FreeMotion: broke a circular parent link on ' + fixed.join(', ') + '. This project could not have opened otherwise.'); } catch (e) {}
    return fixed;
  }
  /* A notice raised while a project LOADS. On a cold launch the splash covers the screen for ~3s and would eat
     it, so wait for the dismiss the home intro already waits for — same idiom, same 6s backstop for a splash
     torn down some other way. No splash (import, project switch, repeat load) → show it right away.
     Shared by the parent-loop repair and the never-saved clips (queue 690, hunt 5), which both speak at load. */
  function sayOnceSeen(msg, ms, whenLoading) { whenSeen(() => { if (FM.toast) FM.toast(msg, ms); }, whenLoading); }
  function whenSeen(say, whenLoading) {   // #1364: the same wait, for a line that is put together only as it is said (sayLists)
    let done = false;
    const go = () => { if (done) return; done = true; say(); };
    const sp = whenLoading ? document.getElementById('splash') : null;
    if (sp && !sp.classList.contains('hidden') && !sp.classList.contains('splash-out')) {
      document.addEventListener('fm:splash-dismiss', () => setTimeout(go, 600), { once: true });
      setTimeout(go, 6000);
    } else {
      setTimeout(go, 400);
    }
  }

  /* ---- LEAVING A PROJECT SHOULD COST NOTHING TO STAY LEFT (queue 385) --------------------------
   * His words: *"I think it may be worth having project not stay open and close when you leave them,
   * needing them to be re loaded when you back in and out, incase a project is broken and really laggy
   * then it won't effect the home menu"* — and, on the OPEN glint he likes, *"I do like the effect of
   * having a project open with the glint around it but not at the cost of a shitty system"*.
   *
   * MEASURED FIRST (`tests/_leavecost.html`, 19 Aug): going home tears down NOTHING. Across
   * `home.open()` the scene stayed fully resident, `curId` was kept, and a `<video>` element was still
   * attached with its `src` intact. `home.open()` pauses playback, resets the viewport, exits a group
   * and saves metadata — and releases no heavy state at all. So his diagnosis was right.
   *
   * The two things he wants are not in tension, which is the whole answer: the glint is a FLAG on a
   * card and costs nothing; what costs is the decoded media. So the scene document and `curId` stay —
   * he keeps the glint — and the media goes.
   *
   * FOUR THINGS MAKE THIS SAFE, and each is a bug that would otherwise be silent:
   *  1. NOTHING IS FREED THAT IDB CANNOT GIVE BACK. The ids are checked against the store's KEYS (one
   *     read, no blobs) before anything is released. A record with no blob behind it — an import whose
   *     write had not landed, anything parked here by another module — is left alone. Releasing one
   *     would destroy a clip, and the user would find out much later.
   *  2. PINNED records are skipped (`fx-thumbs` parks its own entries here under ids that are not
   *     layers), and `remove()` unpins as a side effect, so releasing one would also break the effect
   *     thumbnails permanently.
   *  3. It stands down entirely while a pack write is in flight (`FM._mediaBusy`) or an export is
   *     running (`FM._exporting`) — an export reads these records frame by frame.
   *  4. It only runs while home is genuinely open, re-checked AFTER the awaits, because the user can
   *     be back inside the project by the time the key read returns.
   * The ORDERING hazard is handled at the call site, not here: `home.open()` finishes with an async
   * thumbnail capture that RENDERS THE CANVAS, so releasing before it runs would re-capture every card
   * blank. The release is hung off the end of that capture — see `captureThumbSoon` in js/home.js. */
  /* ONE HYDRATE AT A TIME. Two overlapping runs would both `idbGet` the same layer and both `set()`,
   * and `set()` FREES whatever it displaces — so the second one would tear down a record the compositor
   * may already be drawing from, and that clip goes blank with nothing in the log. The routes really can
   * overlap: close() fires this without awaiting, and openProject awaits its own call on the
   * same-project path. Callers share the run rather than racing it. */
  let _hydrating = null, _hydratingFor = null;
  /* ⚠️ queue 834 (u8): SHARE A RUN ONLY WITH THE SCENE IT IS FOR. Callers deliberately share an in-flight
     hydration rather than racing it — but the guard did not record WHICH scene the run belonged to, so
     opening a DIFFERENT project while one was still loading returned that other run's promise and the new
     project's clips were never fetched: it opened with every clip blank until he left and came back.
     The layer ARRAY identity is exactly what the loop is bound to (it reads FM.scene.layers after its
     first await), so that is what the run is tagged with. A run for a different scene is queued behind
     this one instead of being mistaken for it. */
  function hydrateSceneMedia(opts) {
    const forLayers = FM.scene.layers;
    if (_hydrating && _hydratingFor === forLayers) return _hydrating;
    const start = _hydrating ? _hydrating.catch(function () {}) : Promise.resolve();
    _hydratingFor = forLayers;
    _hydrating = start.then(function () { return _hydrateSceneMedia(opts); })
      .then(function (n) { if (_hydratingFor === forLayers) { _hydrating = null; _hydratingFor = null; } return n; },
            function (e) { if (_hydratingFor === forLayers) { _hydrating = null; _hydratingFor = null; } throw e; });
    return _hydrating;
  }
  async function _hydrateSceneMedia(opts) {
    const onlyMissing = !!(opts && opts.onlyMissing);
    let n = 0;
    const found = [], lacking = [];   // queue 690 (hunt 5): for reportPending — which clips have a file, which came back with none
    const forProject = tabId();
    try {
      const db = await openDB();
      for (const layer of FM.scene.layers) {
        if (!layer || layer.type === 'text') continue;
        if (onlyMissing && FM.media.get(layer.id)) continue;   // still resident — a fresh load, or never released
        try {   // per-layer: ONE corrupt/undecodable blob must not abort the restore of every later layer
          const rec = await idbGetMedia(db, layer.id);   // queue 915 phase A: a reused clip's pointer reads as its file
          if (rec && rec.file) { found.push(layer.id); _stored.set(layer.id, rec.rev || 0); _verified.set(layer.id, rec.rev || 0); }   // #860 hunt #8: read, so a save may skip it
          else lacking.push(layer);
          if (rec && rec.file) {
            const loaded = rec.kind === 'video' ? await FM.loadVideoFile(rec.file) : await FM.loadImageFile(rec.file);
            /* queue 915 phase B: …and STAYS a pointer — a split, duplicate or paste of it writes a few bytes, not
               the file again — and remembers which record its bytes came out of (heldByAnother). */
            if (rec.ref) loaded.ref = rec.ref;
            loaded.fileKey = rec.ref || layer.id;
            loaded.rev = rec.rev || 0;   // queue 690: which revision these bytes are, so undo can tell whether the picture matches the layer
            FM.media.set(layer.id, loaded);
            if (loaded.kind === 'video') loaded.el.addEventListener('seeked', () => { if (!FM.playing && FM.requestRender) FM.requestRender(); });
            if (FM.wireVideoRepaint) FM.wireVideoRepaint(loaded);   // a reopened project decodes from cold — repaint when the frame lands
            n++;
          }
        } catch (le) { /* this layer's media failed to decode — keep restoring the rest */ }
        /* queue 915: tried — so the editor now shows whatever this layer really has, and a card
           captured from here on is a true picture of it, even if the blob would not decode. */
        _released.delete(layer.id);
      }
      db.close();
    } catch (e) { /* media restore failed — scene structure still loads */ }
    /* queue 690 (hunt 5): …and a clip whose file never landed says so. Only for the project this run was FOR — if
       he has opened another one meanwhile, its own load does the telling. */
    if (tabId() === forProject) { try { reportPending(found, lacking); } catch (e) {} }
    return n;
  }

  // reversed / frame-blend-slow clips render from the frame cache — rebuild it so they don't
  // show forward-direction frames when scrubbing before the first play. ONE writer, called by the
  // project load and by the return-from-home rehydrate: two copies would be two chances to disagree
  // about which clips need a cache, and the failure looks like "slow-mo died on reload".
  // #1237: one clip at a time, the one the playhead comes to first (js/app.js FM.makeFrames); it used to be all of them at once.
  function warmReverseCaches() {
    if (FM.makeFrames) FM.makeFrames(true);
  }

  function releaseBlocked() {
    if (FM._exporting) return 'an export is running';
    if (FM._mediaBusy) return 'a media write is in flight';
    if (!(FM.home && FM.home.isOpen && FM.home.isOpen())) return 'the project is not actually left';
    return '';
  }

  /* ⚠️ queue 915 clause 1: WHAT WAS RELEASED, SO NOTHING PHOTOGRAPHS THE GAP. The capture before the
     release took a good picture — and then every route out of Home (tapping another card, + → Create,
     a template, a restore) went through projects.open()/create(), whose touchCurrent(true) re-rendered
     the OUTGOING scene with its media gone and wrote a solid black card over the good one. It stayed
     black until he opened that project again. Ids, not a flag on the layer array: the array is replaced
     by more paths than the ids are, and an id released here stops counting the moment its record is
     back. makeThumb reads this, so every caller of it is covered at once rather than each route. */
  const _released = new Set();
  function sceneMediaReleased() {
    if (!_released.size) return false;
    const layers = (FM.scene && FM.scene.layers) || [];
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      if (l && _released.has(l.id) && !FM.media.get(l.id)) return true;
    }
    return false;
  }

  async function releaseSceneMedia() {
    if (releaseBlocked()) return 0;
    let ids = [];
    const layers = FM.scene.layers;
    try {
      const db = await openDB();
      try {
        const keys = new Set(await idbKeys(db));
        for (const layer of layers) {
          if (!layer || layer.type === 'text') continue;
          const id = layer.id;
          if (!FM.media.get(id)) continue;                                  // nothing resident to free
          if (FM.media.isPinned && FM.media.isPinned(id)) continue;         // owned by something other than the scene
          if (!keys.has(id)) continue;                                      // ← IDB cannot give it back, so it is not ours to free
          const m = FM.media.get(id);
          if (m && m.ref && !keys.has(m.ref)) continue;                     // queue 915 phase B: …nor can a pointer whose shared copy is not there
          /* ⚠️ queue 690 (HUNT-d): …AND WHAT IT GIVES BACK MUST BE THIS FILE, not just A file under this key. After a
             Replace media on a full phone the new file was refused ("Not enough storage to save that media") and the
             record under the layer's id is still the OLD one — the key is there, so the check above let the only copy
             of the new file go. Back in the project the old photo returned in its place, at the scale Replace media
             had set for the new one, with nothing said: the replace silently undone while the app was open. So the
             revision in memory — the one planBlobWrites saves under — must be the one on disk: known from this session
             (_stored: a hydrate read it, a save wrote it), or else read off the record itself. A file that has not
             landed stays resident, plays from memory as it did before Home, and the next save tries it again. */
          const want = (m && m.rev != null ? m.rev : layer.mediaRev) || 0;
          if (_stored.get(id) !== want) {
            const rec = await idbGet(db, id);
            if (!rec || (rec.rev || 0) !== want) continue;
          }
          ids.push(id);
        }
      } finally { db.close(); }
    } catch (e) { return 0; }
    if (releaseBlocked()) return 0;   // re-checked: the reads above awaited, and he may be back inside
    if (FM.scene.layers !== layers) return 0;   // …or in another project, whose media these ids are not
    ids.forEach(id => { FM.media.remove(id); _released.add(id); });   // queue 915: remembered, see sceneMediaReleased
    return ids.length;
  }

  /* queue 830: which blobs this save is FOR, decided before any await. Exported so the suite can ask the
     same question the save asks, at the same moment, without racing a real IndexedDB write. */
  function planBlobWrites() {
    const jobs = [];
    (FM.scene.layers || []).forEach(layer => {
      if (!layer || layer.type === 'text') return;
      const m = FM.media.get(layer.id);
      /* queue 690: the revision written is the one the FILE is — its record says so once a replace, an undo or a load
         has labelled it — and the layer's only for a record that carries none. They differ for exactly as long as an
         undo is still fetching the file it wants: an autosave landing in that window wrote the outgoing file under
         the WANTED revision, and every save after it skipped the record as up to date — the wrong clip on disk. */
      if (m && m.file) jobs.push({ id: layer.id, file: m.file, kind: m.kind, rev: (m.rev != null ? m.rev : layer.mediaRev) || 0, ref: isLibKey(m.ref) ? m.ref : null });   // queue 915 phase B: a reused clip is saved as a pointer
    });
    return jobs;
  }

  /* ═══ A CLIP WHOSE FILE NEVER LANDED MUST SAY SO (queue 690, hunt 5) ═══════════════════════════════════
   * save() writes the project document FIRST — synchronously, so the clip is on the timeline on disk at once —
   * and only then the clip's file, which for a phone video takes seconds. If the app was closed in those
   * seconds (iOS throws a PWA out of memory after a big import, or he swipes it away) the file never landed,
   * and the reopened project had a clip that drew nothing and played nothing, for good, with not a word — and
   * nothing told him to add it again. A big write cannot be made instant, so it is made visible: every file on
   * its way is NOTED here in the same tick as the document that lists it, the note is struck once the file
   * lands, and a load that finds a layer with a note and no file says so by name. A layer with no file and NO
   * note — a backup whose big clips were left out (#888 said so at the time), a template placeholder — stays
   * exactly as quiet as it was, which is the point of the note: it tells an interrupted save from an empty
   * layer on purpose. Notes live in localStorage because the document does, and the two must land together. */
  const PENDING_KEY = 'fm.mediaPending';
  const _stored = new Map();       // layer id → the file revision this session KNOWS is on disk (a hydrate read it, a save wrote it)
  /* #860 hunt #8: layer id → the revision a READ in this session found on disk (a hydrate, or a save's own check), with
     no write to that key since. A save skips only a clip in here (see save). It is not _stored alone because a write
     that reported success is not yet a record anyone has read: every write (idbPut, idbPutPointer) and every delete
     (idbDel) forgets the id, so the next save reads a freshly written clip back once before it trusts it. A save also
     forgets every clip that is not in the document it is for (deleted, with undo able to bring it back): while no
     stored doc lists it, another window's boot sweep may take its file, so the save that brings it back reads it again. */
  const _verified = new Map();
  /* #860 hunt #8: saves since the last one that read every clip's record back (see save). Every FULL_CHECK_EVERY-th
     save still reads them all, as cheap insurance against a record that went behind this session's back. */
  const FULL_CHECK_EVERY = 20;
  let _savesSinceFull = 0;
  let _failedLast = false;   // #860 hunt #8: the previous save's document write did not land (see save)
  const _toldMissing = new Set();  // said once per launch per clip — not again every time he comes back from Home
  /* Files a save in THIS session is still writing, counted per layer. Leaving a project and coming straight back
     loads it while its import may still be on its way to disk: that clip is late, not lost, and "add it again"
     would have him make a second copy of something that is about to land. */
  const _writing = new Map();
  function writingBegin(jobs) { jobs.forEach(j => _writing.set(j.id, (_writing.get(j.id) || 0) + 1)); }
  function writingEnd(jobs) { jobs.forEach(j => { const c = (_writing.get(j.id) || 1) - 1; if (c > 0) _writing.set(j.id, c); else _writing.delete(j.id); }); }
  function readPending() { const p = readJSON(PENDING_KEY, null); return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {}; }
  // After the document write, unless this tab is stale. A clip already known to be on disk costs nothing.
  function notePending(jobs) {
    const todo = jobs.filter(j => _stored.get(j.id) !== j.rev);
    if (!todo.length) return;
    const pend = readPending(), pid = tabId();
    let changed = false;
    todo.forEach(j => {
      const had = pend[j.id];
      if (had && had.r === j.rev) return;
      const L = FM.layerById ? FM.layerById(FM.scene, j.id) : null;
      pend[j.id] = { p: pid, n: String((L && L.name) || 'A clip').slice(0, 80), r: j.rev };
      changed = true;
    });
    if (changed) writePending(pend);
  }
  // An empty index is no index: the key goes, so a device with nothing in flight carries nothing.
  function writePending(pend) {
    /* QUIETLY (queue 690 hunt-5 review): this is bookkeeping, not his project. Through writeJSON a refused note raised
       "Storage full — autosave paused" and re-armed it every save (the #748 repeat-toast pattern) although the document
       itself saved. A note that cannot be written only means the next launch cannot name an interrupted clip. */
    if (Object.keys(pend).length) { try { localStorage.setItem(PENDING_KEY, JSON.stringify(pend)); return true; } catch (e) { return false; } }
    try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
    return true;
  }
  // The file for revision `rev` of each layer is on disk now. A later note for a NEWER revision is left alone.
  function strikePending(landed) {
    if (!landed.length) return;
    const pend = readPending();
    let changed = false;
    landed.forEach(x => { _stored.set(x.id, x.rev); if (pend[x.id] && pend[x.id].r === x.rev) { delete pend[x.id]; changed = true; } });
    if (changed) writePending(pend);
  }
  /* ═══ 1187: WHICH CLIPS' FILES THE DISK DOES NOT HAVE, ASKED FOR FREE ══════════════════════════════════════
   * open(), create(), confirmLeave() and a new build's reload (index.html fmSwTry) let go of every clip in memory. A clip
   * whose file never reached storage — a nearly full phone refused it ("Not enough storage to save that media"), or
   * IndexedDB would not open — has its ONLY copy there, so a voice take or a Remove vocals render was gone for good, and the
   * project came back saying it "never finished saving … add it again" about something there is nothing to add again from.
   * This is the question they ask first: the clips a save would write (planBlobWrites) whose revision this session has not
   * seen land (_stored). A map lookup per clip and no IndexedDB read, the cost class of lastWriteRefused(), so an ordinary
   * switch pays nothing. A record that IS on disk but was written some other way reads as not landed here; the one save the
   * callers run before they ask reads it and strikes it (landOrAsk, below). */
  function unlandedFiles() {
    let jobs = []; try { jobs = planBlobWrites(); } catch (e) { return []; }
    return jobs.filter(j => _stored.get(j.id) !== j.rev).map(j => {
      const L = FM.layerById ? FM.layerById(FM.scene, j.id) : null;
      return { id: j.id, rev: j.rev, name: String((L && L.name) || 'A clip').slice(0, 80) };
    });
  }
  /* ═══ A STALE TAB STILL KEEPS WHAT ONLY IT HAS (#1000, review fold) ═══════════════════════════════════════════════
   * A stale save writes no document, and no file over a record: another window has newer work on disk, and this tab's
   * file for a layer may be older than that window's (Replace media keeps the layer id). But an IMPORT reaches IndexedDB
   * only through save() (handleFiles saves, then gives the file its Add → Media tile keyed at the new layer id), so a
   * stale save that wrote nothing at all left a clip imported in this tab with a tile pointing at no record: a tap on it
   * said "no longer stored" and dropped the tile for every window, and after a reload the import existed nowhere.
   * So a clip's file is still written when, and only when, this session holds no revision of it on disk (_stored: no
   * hydrate read it, no save of ours wrote it) AND nothing is stored under its key. A key that holds nothing cannot hold
   * the other window's newer file. A key that holds anything, or a read that failed, is left alone. No pending note and
   * no card: those belong to a document that landed. */
  async function saveUnseenMedia(jobs) {
    const todo = jobs.filter(j => !_stored.has(j.id));
    if (!todo.length) return;
    try {
      const db = await openDB();
      try {
        for (const job of todo) {
          const existing = await idbGet(db, job.id);
          if (existing !== undefined) continue;   // a record is there (perhaps the other window's newer file), or the read failed
          const asPtr = job.ref ? await idbPutPointer(db, job.id, { ref: job.ref, kind: job.kind, rev: job.rev }) : false;
          const wrote = asPtr || await idbPut(db, job.id, { file: job.file, kind: job.kind, rev: job.rev });
          if (wrote) _stored.set(job.id, job.rev);   // ours, on disk now: the next stale save does not read it again
        }
      } finally { db.close(); }
    } catch (e) { /* storage unavailable — ignore, as save() does */ }
  }
  /* The load's half. `found` = ids whose file IS stored, `lacking` = layers read with nothing stored. Says which
     noted clips came back empty, and tidies notes this project no longer needs: the file turned up after all
     (it landed after the note's last check), the layer is gone, or so is its project. A clip that is still
     empty keeps its note, so the next launch says so again until he deletes or replaces it. */
  function reportPending(found, lacking) {
    const pend = readPending();
    let changed = false;
    found.forEach(id => { if (pend[id]) { delete pend[id]; changed = true; } });
    const pid = tabId(), live = new Set((FM.scene.layers || []).map(l => l && l.id));
    /* …and the layers of the doc ON DISK count too (queue 690 hunt-5 review): another window may have moved the doc ahead
       of this tab — imported a big clip whose file is still landing — and this tab's in-memory scene has never heard of
       it. Pruning by `live` alone deleted that window's note, and a clip killed mid-save came back empty and silent,
       the very thing the note exists to say. A note goes only when NEITHER this tab nor the stored doc has the layer. */
    try { const d = JSON.parse(diskRaw() || 'null'); if (d && Array.isArray(d.layers)) d.layers.forEach(l => { if (l && l.id) live.add(l.id); }); } catch (e) {}
    let known = null;
    try { known = new Set(((FM.projects && FM.projects.list && FM.projects.list()) || []).map(p => p.id)); } catch (e) { known = null; }
    for (const id in pend) {
      const n = pend[id];
      if (!n || typeof n !== 'object' || (n.p === pid && !live.has(id)) || (known && known.size && !known.has(n.p))) { delete pend[id]; changed = true; }
    }
    if (changed) writePending(pend);
    const empty = lacking.filter(L => pend[L.id] && !_toldMissing.has(L.id) && !_writing.has(L.id));
    if (!empty.length) return [];
    empty.forEach(L => _toldMissing.add(L.id));
    const names = empty.map(L => L.name || pend[L.id].n || 'A clip');
    /* Short, for the reason repairAndAnnounce gives: #toast has ~190px to wrap into at 380px. "Never finished
       saving" is true however it happened — the app closed, or a full phone refused the file — and "add it
       again" is the one thing he can do about it. The full list goes to the console. */
    const msg = names.length === 1
      ? '“' + names[0] + '” never finished saving, so that clip is empty. Add it again'
      : names.length + ' clips never finished saving, so they are empty. Add them again';
    sayOnceSeen(msg, 8000, true);
    try { console.warn('FreeMotion: these clips were on the timeline but their files never finished saving: ' + names.join(', ')); } catch (e) {}
    return names;
  }
  /* ═══ THE DISK CAN BE BEHIND THE EDITOR (queue 915 phase B, review round 3) ═══════════════════════════════
   * Replace media and every import start a save they do not wait for, and give the file a library tile at
   * once — so for as long as that save takes (seconds for a video on a phone, longer queued behind another
   * big write) the tile's record on disk is still the OLD file, or nothing at all. A tap on the tile in that
   * window read the disk, found another file of another size and nothing on screen to say otherwise, and
   * dropped the tile with "That file is no longer stored" — about a file seconds from being written.
   * Every save is counted while it runs; pendingSaves() says whether one is, and settled() resolves once
   * every save running NOW has finished, so mediaLib.use can let the disk catch up before it decides. */
  const _saving = new Set();
  /* ═══ 1187 (bounded wait): A SWITCH WAITS ON A SAVE ONLY WHILE THE SAVE IS MOVING ═══════════════════════════════
   * landOrAsk (below) waits for the running saves, then for one more, before it asks about a clip whose file has not landed.
   * Those waits were plain awaits, and a save can never settle: WebKit's IndexedDB stall on a home-screen iPhone app, an
   * open that stays blocked, a transaction queued behind one that never ends. The switch then froze for good, and so did
   * every later one, since each waited on the same stuck save (the suite showed it: the 915.5Br tests hold a save queued,
   * and every project switch after them hung). So a wait now lasts only while a save is visibly MOVING: every answer
   * IndexedDB gives a save (its open, each clip's read and write) and every save's end stamp _savesMovedAt. Once nothing
   * has moved for the window the wait stops and he is asked the clip question, which names the clip and says it has not
   * saved. So the wait BEFORE that question can no longer hang. That is all it bounds (review F1): what a switch does after
   * it is not bounded here. open()'s load still awaits the store with no bound (hydrateSceneMedia: openDB, then each clip's
   * read), so on a store that has stopped answering, Leave anyway, a switch with no unlanded clip, and create() all still
   * hang inside load(), after the teardown. That is its own item (bound the hydrate), not this one.
   * Saves that keep moving are waited for however long they take.
   * The window covers the longest stretch one save spends with nothing to show: ONE put of one clip's whole file (a long
   * video on a phone), which IndexedDB answers only at the end. Too short and a file still being written is asked about
   * (Stay is safe, and the question says to try again once it has saved); too long and a stalled store leaves the switch
   * silent for that long first. So it grows with the file (review F3): movement grants LAND_STALL_MS, and every whole-file
   * put handed to IndexedDB and not answered yet (_puts, above idbPutSharedOnce: save()'s own and every other writer's, K2)
   * is waited for until its own deadline, its start plus LAND_STALL_MS plus its bytes at LAND_FLOOR_BPMS, the slowest rate
   * a put is taken to write at. That allowance is spent once (K1): a put that never answers buys its silence once, not
   * again after every return to the app or every other save's answer. One long phone video still being written is waited
   * for; a small clip's stall is asked about after about LAND_STALL_MS, unless a big put whose own deadline has not passed
   * is still out ahead of it (landDue). MEASURE: pending, both numbers. How: time every clip put in save() (bytes, and ms
   * from the put being handed over to its answer) on his iPhone's home-screen app and on the laptop, with real clips from
   * 1 MB to a minute or more of 4K;
   * LAND_FLOOR_BPMS is half the slowest bytes/ms seen, and LAND_STALL_MS the longest small-file put (under 1 MB) times 3,
   * never under 10 s. Until then 10 s, about 7× the slowest write this suite holds open on purpose (1.5 s) and past the
   * point where a silent switch reads as frozen, and 5 MB/s, so a 100 MB clip gets 10 s + 20 s. */
  let LAND_STALL_MS = 10000;
  let LAND_FLOOR_BPMS = 5 * 1048576 / 1000;   // bytes per ms: 5 MB/s, MEASURE: pending (above)
  const LAND_POLL_MS = 250;   // how often a waiting switch looks again; a fraction of the window, so the ask comes on time
  const nowMs = () => ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());   // monotonic: a test that moves Date.now must not end a wait
  let _savesMovedAt = 0;
  function savesMoved() { _savesMovedAt = nowMs(); }
  /* (review F5) TIME THE PAGE WAS NOT RUNNING IS NOT QUIET TIME. performance.now keeps counting while iOS has a backgrounded
     PWA suspended, so a wait that spans a trip to another app read the whole trip as a store that had stopped answering, and
     asked the moment he came back, while the write was carrying on. So a hidden page counts as movement on every look, and
     coming back (visibilitychange to visible, pageshow) is movement too: the window starts again from his return.
     (review K1) A return grants LAND_STALL_MS and no more. Each put still out has its deadline moved on by the hidden time
     it lived through, so its allowance is neither used up while the page was away nor granted again. The hidden time is
     measured from the going-away event, or from the first look that saw the page hidden when no event said so. */
  const pageHidden = () => { try { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; } catch (e) { return false; } };
  let _hiddenAt = 0;   // when the page went hidden; 0 while it is visible
  function wentHidden() { if (!_hiddenAt) _hiddenAt = nowMs(); }
  function cameBack() {
    if (_hiddenAt) {
      const t = nowMs(), h = _hiddenAt;
      _hiddenAt = 0;
      _puts.forEach(q => { q.at += t - Math.max(q.at, h); });
    }
    savesMoved();
  }
  try {
    document.addEventListener('visibilitychange', () => { if (pageHidden()) wentHidden(); else cameBack(); });
    window.addEventListener('pageshow', () => { cameBack(); });
  } catch (e) {}
  /* When a waiting switch may ask: LAND_STALL_MS after the last movement or `since` (when the waited-for work began),
     whichever is later, and not before the deadline of any whole-file put still out (_puts, review K1). */
  function landDue(since) {
    let due = Math.max(_savesMovedAt, since) + LAND_STALL_MS;
    _puts.forEach(q => { due = Math.max(due, q.at + LAND_STALL_MS + q.bytes / LAND_FLOOR_BPMS); });
    return due;
  }
  /* Resolves true once `p` settles, false once landDue has passed with nothing having moved. Never rejects. A save STARTING
     is not movement: an edit made while the switch waits starts one, and that says nothing about the store answering. */
  function settleOrStall(p, since) {
    return new Promise(resolve => {
      let done = false, timer = null;
      const finish = v => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
      Promise.resolve(p).then(() => finish(true), () => finish(true));
      const look = () => {
        if (done) return;
        if (pageHidden()) wentHidden(); else if (_hiddenAt) cameBack();
        if (pageHidden()) savesMoved();
        if (nowMs() >= landDue(since)) { finish(false); return; }
        timer = setTimeout(look, LAND_POLL_MS);
      };
      timer = setTimeout(look, 0);   // a promise that has already settled answers first
    });
  }
  /* queue 690: which revisions of which layer have a kept file (see stashPrevMedia), and WHICH File object each
     one holds. Session-only on purpose: a kept file is only reachable through undo, and undo does not outlive
     the session — so after a reload nothing is looked up, even while the boot sweep has not yet run.
     1188 (c): each revision maps to { file, kind }, so takePrevMedia can answer from here when another window's boot
     sweep has deleted the slot — the kind with it, because File.type cannot tell a song from a photo and
     restoreReplacedMedia opens a kept file by its kind. */
  const _prevFiles = new Map();
  function prevKey(id, rev) { return 'prev:' + id + ':' + (rev || 0); }
  /* ═══ #1412: WHAT HE COPIED IS STILL THERE AFTER THE APP WAS CLOSED ═════════════════════════════════════════════════════════════
   * His words: "copying between projects (copy, leave project, enter new project, paste) (which we should be able to do, make sure)". It worked for as long as the app
   * stood open: the clipboard was in memory only, and a phone closes an app that has been in the background for a while. So the last copy is one small record, `clip:last`:
   * the layers as they were copied and, for each one with a file, the NAME of the record it stands in, never the file a second time. The sweep at the start reads those
   * names (pruneOrphans, as for a save point), so a copied file stays with the copy that names it, also when its project is deleted in between. For a week: a big video that only an old
   * copy keeps is room on his phone, and after that the copy goes with the next start and its files with it.
   * The suite's pages keep none by themselves: one test's copy would stand in the next one's menus and hold the files its sweep is there to take (_clipStays, for the tests of this). */
  const CLIP_KEY = 'clip:last', CLIP_FOR = 7 * 864e5;
  let _clipRun = Promise.resolve(false);
  function clipStays() { let suite = false; try { suite = localStorage.getItem('fm.test.seedProject') === '1'; } catch (e) {} return !suite || !!FM.storage._clipStays; }
  function clipOld(c) { return !(c && typeof c.at === 'number' && Math.abs(Date.now() - c.at) < CLIP_FOR); }
  /* every record it names: where each file stands, and where that file was put away if he has replaced it since (prevKey) */
  function clipFiles(c) { const out = []; (c && Array.isArray(c.layers) ? c.layers : []).forEach(e => { if (e && typeof e.stored === 'string' && e.stored) out.push(e.stored, prevKey(e.stored, e.snapshot && e.snapshot.mediaRev)); }); return out; }
  /* …for whoever deletes files: the clipboard heldByAnother asks is THIS window's, and a copy made in another window, or on the last visit and not read in yet, is only in the record. Throws when the
     record cannot be read: what it names is not known then */
  async function clipHeld(db) { const c = await idbGetChecked(db, CLIP_KEY); return new Set(clipOld(c) ? [] : clipFiles(c)); }
  /* one after the other, so the last copy is the one that stays and the sweep never takes a new one for the old one. Never rejects */
  function clipTurn(job) {
    _clipRun = _clipRun.then(async () => { let db = null; try { db = await openDB(); return await job(db); } catch (e) { return false; } finally { try { if (db) db.close(); } catch (e) {} } });
    return _clipRun;
  }
  FM.storage = {
    /* the clipboard as FM.copySelection fills it, or null: nothing is kept, and what was kept before goes. Never rejects */
    keepClip(list) {
      if (!clipStays()) return Promise.resolve(false);
      const layers = (Array.isArray(list) ? list : []).filter(e => e && e.snapshot && e.snapshot.id).map(e => {
        const o = { snapshot: e.snapshot };
        if (e.inside) o.inside = true;
        if (e.kind && e.stored) { o.kind = e.kind; o.stored = e.stored; if (e.ref) o.ref = e.ref; }
        return o;
      });
      return clipTurn(async db => {
        if (layers.length && await idbPut(db, CLIP_KEY, { at: Date.now(), layers: layers }, true)) return true;
        await idbDel(db, CLIP_KEY); return !layers.length;   // no room for it: the one before it goes all the same, an older copy never comes back
      });
    },
    /* the last copy, as FM.pasteClipboard takes it, or [] (nothing kept, or a record that is not whole). Its files are read when he pastes, not now. Never rejects */
    async keptClip() {
      if (!clipStays()) return [];
      const c = await this.readMedia(CLIP_KEY), L = !clipOld(c) && Array.isArray(c.layers) ? c.layers : [];
      const whole = e => !!e && typeof e === 'object' && !!e.snapshot && typeof e.snapshot === 'object' && !Array.isArray(e.snapshot) && typeof e.snapshot.id === 'string' && !!e.snapshot.id && typeof e.snapshot.type === 'string';
      if (!L.length || !L.every(whole) || hasUnsafeSceneNesting({}, L)) return [];
      try { sanitizeImportedLayers(L.map(e => e.snapshot)); } catch (e) { return []; }
      return L.map(e => {
        const o = { snapshot: e.snapshot, file: null, kind: null };
        if (e.inside) o.inside = true;
        if ((e.kind === 'video' || e.kind === 'image') && typeof e.stored === 'string' && e.stored) { o.kind = e.kind; o.stored = o.fileKey = e.stored; if (isLibKey(e.ref)) o.ref = e.ref; }
        return o;
      });
    },
    /* what he copied the last time is in the clipboard again, unless he has copied something already. The app's start calls it before it opens his last project, which may not open */
    async clipBack() { const c = await this.keptClip(); if (c.length && !(FM.clipboard && FM.clipboard.length)) FM.clipboard = c; },
    /* the file of one kept layer AS IT WAS WHEN HE COPIED IT, and the record it is in: the shared copy; its own record, if that still holds this revision and kind of file; or, replaced since, where Replace
       media put it away. null: it is gone. (A record without a number is a template's, written before its first save.) */
    async clipFile(e) {
      const rev = (e.snapshot && e.snapshot.mediaRev) || 0, put = prevKey(e.stored, rev);
      for (const key of (isLibKey(e.ref) ? [e.ref] : []).concat(e.stored, put)) {
        const m = await this.readMedia(key);
        if (m && m.file && (!m.kind || m.kind === e.kind) && (key !== e.stored || m.rev == null || m.rev === rev)) return { file: m.file, key: key };
      }
      return null;
    },
    _writeJobs: planBlobWrites,   // queue 830 suite seam
    _hydrateSceneMedia: hydrateSceneMedia,   // queue 834 (u8) suite seam: the shared-run guard itself
    /* ⚠️ queue 829: THE FILE HE IS REPLACING MUST SURVIVE THE REPLACE. A layer's blob is keyed by the
       LAYER id, so the next save writes the new file over the same key — the comment on replaceMedia says
       "the outgoing blob is NOT deleted any more", and it is right that nothing deletes it, but the save
       overwrites it a moment later. Together with the registry release and the library entry going, that
       was every copy: pick the wrong file and the original is gone, with undo unable to bring it back
       because history only ever swaps layer JSON. It is written before the new file is, not after.
       ⚠️ queue 690 (hunt f): ONE SLOT PER REVISION, NOT ONE PER LAYER. The single `prev:<id>` slot meant a
       SECOND replace wrote the first replacement over his original — the one copy of it left anywhere — so
       two undos put the layer's settings back while the clip kept showing his second pick, and the next save
       wrote that over the layer's record for good. Redo could never bring a file back either. Now the file
       that was live at revision r is kept under `prev:<id>:<r>`, and restoreReplacedMedia (app.js) swaps in
       both directions. The growth is one copy per revision a replace or an undo/redo actually puts away —
       a file already kept at its revision is not written again — and the boot sweep clears every one of
       them, as it cleared the single slot (undo history does not outlive the session, so neither need they). */
    /* `o.quiet` (1188): the caller reports a refusal itself (Replace media asks him), so warnStore stays out of it. */
    async stashPrevMedia(id, rec, rev, o) {
      if (!id || !rec || !rec.file) return false;
      rev = rev || 0;
      const kept = _prevFiles.get(id);
      if (kept && kept.get(rev) && kept.get(rev).file === rec.file) return true;   // this exact file is already kept at this revision
      try {
        const db = await openDB();
        const ok = await idbPut(db, prevKey(id, rev), { file: rec.file, kind: rec.kind, rev: rev, at: Date.now() }, !!(o && o.quiet));
        db.close();
        if (ok) { if (!kept) _prevFiles.set(id, new Map()); _prevFiles.get(id).set(rev, { file: rec.file, kind: rec.kind }); }
        return ok;
      } catch (e) { return false; }
    },
    /* The file kept for revision `rev` of layer `id`. Without a rev (the suite, and anything written before the
       per-revision slots): the one kept most recently. */
    async takePrevMedia(id, rev) {
      if (!id) return null;
      try {
        const db = await openDB();
        let got = null;
        if (rev != null) {
          got = await idbGet(db, prevKey(id, rev));
          /* 1188 (c): THE SLOT CAN BE GONE WHILE THIS SESSION STILL HOLDS THE FILE. A second FreeMotion window that starts or
             reloads runs the boot sweep, and a `prev:` slot belongs to no project doc, so it is deleted — and the next Undo of
             the replace found nothing and left his new pick on screen, with nothing said. This session kept the File object it
             wrote there, so it answers from that and writes the slot back (best effort: a full store just refuses it, and
             QUIETLY — the Undo it serves worked, so a 'Not enough storage to save that media' in the middle of it says
             something untrue). */
          const mem = (got && got.file) ? null : (_prevFiles.get(id) || new Map()).get(rev || 0);
          if (mem && mem.file) {
            got = { file: mem.file, kind: mem.kind, rev: rev || 0, at: Date.now() };
            await idbPut(db, prevKey(id, rev), got, true);
          }
        } else {
          const pre = 'prev:' + id + ':';
          for (const k of await idbKeys(db)) {
            if (typeof k !== 'string' || k.indexOf(pre) !== 0) continue;
            const v = await idbGet(db, k);
            if (v && v.file && (!got || (v.at || 0) > (got.at || 0) || ((v.at || 0) === (got.at || 0) && (v.rev || 0) > (got.rev || 0)))) got = v;
          }
        }
        db.close();
        /* the file read back IS what that slot holds, so a later stash of this same object at this revision
           (the clip it restores, put away again by the next undo or redo) is a no-op rather than a second copy */
        if (got && got.file) { if (!_prevFiles.has(id)) _prevFiles.set(id, new Map()); _prevFiles.get(id).set(got.rev || 0, { file: got.file, kind: got.kind }); }
        return got || null;
      } catch (e) { return null; }
    },
    // queue 690: is anything kept for this layer at this revision in THIS session? No read — undo asks it of every clip.
    hasPrevMedia(id, rev) { const kept = _prevFiles.get(id); return !!kept && kept.has(rev || 0); },
    pendingSaves() { return _saving.size; },
    settled() { return Promise.all(Array.from(_saving)).then(() => true, () => true); },
    /* 1187 (bounded wait) suite seam: sets LAND_STALL_MS for a test that must not spend the real window, and answers the
       one it replaced, which the test puts back in its finally. Anything not a positive number leaves it as it is. */
    _landStallMs(ms) { const was = LAND_STALL_MS; if (typeof ms === 'number' && isFinite(ms) && ms > 0) LAND_STALL_MS = ms; return was; },
    // …and LAND_FLOOR_BPMS (review F3) the same way, so a test can give a small file a long put's share of the window.
    _landFloorRate(bpms) { const was = LAND_FLOOR_BPMS; if (typeof bpms === 'number' && isFinite(bpms) && bpms > 0) LAND_FLOOR_BPMS = bpms; return was; },
    async save() {
      let saved = null;
      const running = new Promise(r => { saved = r; });
      running.at = nowMs();   // 1187 (bounded wait): when it began, so a wait on it is counted from no earlier than this
      _saving.add(running);   // queue 915 phase B, review round 3: see _saving above
      /* queue 830: which files this save is for, taken before the first await (see below). The pending note and
         document write land in the same tick, but #1000 must first let writeScene detect a stale tab. */
      let jobs = []; try { jobs = planBlobWrites(); } catch (e) {}
      try {
      writingBegin(jobs);
      let sceneOk = writeScene();   // rev-guarded; a quota failure shouldn't block the IDB media save below
      /* #1000: this tab's old files must not overwrite newer media either, and a stale tab notes nothing and stamps no card.
         Only a clip nothing has stored yet (one imported in this tab) is still written: see saveUnseenMedia. */
      if (_writeFail === 'stale') { await saveUnseenMedia(jobs); return; }
      try { notePending(jobs); } catch (e) {}
      const warnedBefore = _quotaWarned, pid = tabId(), mark = _seat && _seat.mark;
      /* queue 748 (hunt MEDIUM #31): `warnedBefore` can only see a flag raised THIS tick, and the index write's result was
         thrown away — so with the index failing every tick, the flag was raised on tick 1, reset on tick 2 (raised before, not
         re-raised), and re-toasted on tick 3: "Storage full" every other tick, for ever. The index write reports now. */
      const indexOk = FM.projects ? (FM.projects.touchCurrent() !== false) : true;
      // reset the once-flag only when EVERYTHING wrote — resetting after the scene write alone made
      // a failing index write re-toast "Storage full" every 600ms forever
      if (sceneOk && indexOk && !(_quotaWarned && !warnedBefore)) _quotaWarned = false;
      /* ═══ A CLIP ALREADY KNOWN TO BE ON DISK IS NOT READ BACK ON EVERY SAVE (#860 hunt #8) ═══════════════════
       * The loop below read every clip's whole record back from IndexedDB (one readonly transaction each) on every
       * autosave, to learn what this session mostly already knew: _stored holds the revision a hydrate read or a save
       * wrote, and idbDel forgets it. With 20 clips that was 20 reads per save, a save every 600 ms of editing.
       * So a job is skipped when _stored holds its revision AND a read in this session found it on disk at that
       * revision with nothing written to the key since (_verified). A clip a save has just WRITTEN is read back once
       * by the next save before it is trusted: a put that reported success is not a record anyone has seen (the
       * 915.5Br early-tap test drops one on purpose, as a save that has not landed), and that read is what notices.
       * Skipped, EXCEPT:
       *  · when THIS save's document write was REFUSED (_writeFail, set by writeScene just above; a stale save never gets here). Then
       *    the doc on disk does not list a new clip, so another tab's boot sweep (pruneOrphans reads its keep-set
       *    from the stored docs, never from the pending notes) can delete the file while _stored still says it is
       *    there. The per-save read is what puts it back, so on a full store every save still reads.
       *  · the FIRST save after a failed one (_failedLast): the doc on disk did not list the clip while it failed, so
       *    a read made then may describe a file that was swept since, and this is the save whose doc lists it again.
       *  · a clip that was out of the document since a read saw it (deleted, then brought back by undo): no stored
       *    doc listed it meanwhile, so another window's sweep may have taken its file. Its _verified entry is
       *    dropped by the first save whose document does not hold it, so the save that brings it back reads it.
       *  · every FULL_CHECK_EVERY-th save, which reads them all anyway: a record that went some other way behind
       *    this session's back is written again within that many saves. */
      const failing = _writeFail != null;
      const fullCheck = failing || _failedLast || ++_savesSinceFull >= FULL_CHECK_EVERY;
      _failedLast = failing;
      if (fullCheck) _savesSinceFull = 0;
      /* a clip that left the document (deleted, with undo able to bring it back) is in no stored doc, so another window's
         boot sweep may take its file: forget that a read saw it, and the save that brings it back reads it again */
      if (_verified.size) { const inDoc = new Set(jobs.map(j => j.id)); _verified.forEach((r, id) => { if (!inDoc.has(id)) _verified.delete(id); }); }
      try {
        /* ⚠️ queue 830: TAKE THE RECORDS BEFORE THE FIRST AWAIT. This loop re-read FM.media for each layer
           AFTER the previous layer's awaits, so anything that cleared the store mid-save silently blanked
           the rest — and one thing does exactly that: opening another project calls FM.releaseProjectMedia
           synchronously, which removes every record of the outgoing scene. Import three clips on a phone
           and go Home while the first big file is still being written, and the remaining clips were never
           written at all. The scene doc was already flushed and lists them, so that project reopens with
           permanently blank clips — and no toast, because idbPut was never reached, so nothing failed.
           A snapshot taken before any await belongs to the scene this save is FOR. (Taken at the top now, before
           the document is written — queue 690, hunt 5 — which is still before any await.) */
        /* 1187: a store that will not even OPEN was the one refusal nothing said: idbPut never ran, so no warnStore, and
           every new file stayed only in memory. Said once (warnStore forgets it the moment any write lands), and only when this
           save had a file the disk does not have. */
        const db = await openDB().catch(e => { if (jobs.some(j => _stored.get(j.id) !== j.rev)) warnStore(e, 'idb:open'); throw e; });
        savesMoved();   // 1187 (bounded wait): the store answered (see settleOrStall)
        const landed = [];   // queue 690 (hunt 5): each file now on disk at the revision it was saved for
        for (const job of jobs) {
          if (pid && markOf(pid) !== mark) break;   // #1233: another window has the project now, and these files may be older than its own
          if (!fullCheck && _stored.get(job.id) === job.rev && _verified.get(job.id) === job.rev) { landed.push({ id: job.id, rev: job.rev }); continue; }   // #860 hunt #8: read on disk at this revision, nothing written since
          {
            /* ═══ A REPLACED FILE MUST OVERWRITE THE OLD BLOB (queue 668) ═══════════════════════
             * This line used to read `if (!existing) await idbPut(...)`, and it is the ONLY writer of
             * a layer's media blob. `FM.replaceMedia` swaps the file under the SAME layer id, so after
             * a replace a record already existed here and the write was skipped — **forever**. The
             * registry held the new file all session and `_hydrateSceneMedia` loaded the original back
             * on the next launch.
             * 📐 REPRODUCED before changing anything: import RED, replace with BLUE, save — the store
             * still held RED while the registry held BLUE and `layer.mediaRev` said 1. **The layer's
             * own JSON claimed the replace and the blob disagreed**, with no error and no toast. The
             * same path is what "fill this template with my own photos" uses, so that reverted too.
             * ⚠️ THE GUARD ITSELF WAS NOT WRONG, WHICH IS WHY THIS IS NOT JUST DELETED. `save()` is a
             * debounced autosave and these are whole video files; writing every blob on every save
             * would be brutal on a phone. So the test is not "always write" but "write when the file
             * actually changed", and `mediaRev` — which already exists, is already bumped by the only
             * code that replaces media, and is already inside the history snapshot — is what says so.
             * A record written before this change has no `rev`, and an untouched layer has no
             * `mediaRev`, so both read 0 and nothing is rewritten: existing projects do not get a mass
             * re-write on first launch. `kind` rides along, which also fixes a video→image replace
             * saving the layer as one type against a stored record marked the other. */
            const existing = await idbGet(db, job.id);
            savesMoved();
            if (!existing || (existing.rev || 0) !== job.rev) {
              /* queue 915 phase B: a clip reused from Add → Media — or a split, duplicate or paste of one — is
                 written as a POINTER at its one shared copy, and only if that copy is really there (checked in
                 the same transaction). If it is not, the whole file is written exactly as before: a pointer at
                 nothing would be a blank clip, and the file is in memory to write. */
              const asPtr = job.ref ? await idbPutPointer(db, job.id, { ref: job.ref, kind: job.kind, rev: job.rev }) : false;
              let wrote = asPtr;
              /* 1187 bounded wait (review F3, K1): while this put is out its bytes earn it a deadline of its own (_puts, in
                 idbPut), so one long video still being written is waited for, not asked about */
              if (!wrote) wrote = await idbPut(db, job.id, { file: job.file, kind: job.kind, rev: job.rev });
              savesMoved();   // one clip's write answered: the step the window is sized for
              /* (review F2) on disk from this moment, not from the end of the loop: a switch whose bound fires while a LATER clip
                 of this save is still being written must not name, or count, this one. strikePending below still clears its note. */
              if (wrote) { landed.push({ id: job.id, rev: job.rev }); _stored.set(job.id, job.rev); }
            } else {
              /* already there at this revision (read just now, so #860 hunt #8's skip may trust it). On disk from this moment
                 too (review K4): a clip another writer stored (a friend's clip through collab's writeMedia, a record written
                 outside save()) is read here, and a bound that fires on a LATER clip of this save must not name, or count, it. */
              _verified.set(job.id, job.rev); _stored.set(job.id, job.rev); landed.push({ id: job.id, rev: job.rev });
            }
          }
        }
        strikePending(landed);
        // NOTE: no blanket prune here any more — media blobs are shared across ALL projects (plus
        // template/element packs), so "not in the current scene" ≠ orphaned. deleteLayer/removeMedia
        // handle explicit deletions; FM.projects.pruneOrphans() sweeps true orphans once at boot.
        db.close();
      } catch (e) { /* storage unavailable — ignore */ }
      } finally { writingEnd(jobs); _saving.delete(running); savesMoved(); saved(); }
    },

    /* Synchronous best-effort scene write for page unload (the 600ms debounce can't run there).
       queue 921 S0: collab gets the same last chance — beforeFlush runs a final diff and persists its
       base, so a phone killed at pagehide comes back knowing what it had already sent. Inert until a
       session is running. */
    flushSync() { if (FM.collab && FM.collab.active) FM.collab.beforeFlush(); clearTimeout(saveTimer); return writeScene(); },
    /* queue 690: did the last scene write fail because the store refused it (not because the tab went stale)?
       A flag read and no write, so Home can ask it on every card tap for free. */
    lastWriteRefused() { return _writeFail === 'refused'; },
    unsavedOnScreen: unsavedOnScreen,   // queue 690: see the function
    spareDocs: spareDocs,   // #1233: for a live session, which asks what the other projects here hold
    sayLost: sayLost,
    wanted() { const id = _wanted; _wanted = null; return id; },   // #1233: the project this start did not open, because another window has it or it has to be asked about (js/app.js)
    /* …and suite seams: the copy of a project, one put there as by another window, the end of the queue, and a big store that refuses as a full phone's does */
    _spare: {
      read: spareGet, put(id, rec) { return spareTx('readwrite', st => { if (rec) st.put(rec, id); else st.delete(id); }); }, settled: spareSettled,
      refuse(on) { _spareRefuse = !!on; }, notes: spareNotes, setNotes: spareNotesPut, hasIt: hasIt, state() { return { fails: _spareFails, why: _writeFail, seats: Array.from(_seats.keys()) }; },
      wait(ms) { const was = SPARE_WAIT; if (ms) SPARE_WAIT = ms; return was; },
      asNew() { _bound = false; },   // the next load() is a start
    },
    /* 1187: see the function — [{ id, rev, name }] of the clips whose file the disk does not have */
    unlandedFiles: unlandedFiles,

    async removeMedia(id) { try { const db = await openDB(); await idbDel(db, id); db.close(); } catch (e) {} },

    // Generic single-key access to the media store, for features that need to read or write a blob
    // outside the scene document (the Media library reads imported files and caches its thumbnails).
    // 1191: { strict: true } rejects on a failed read instead of answering null (readChecked, above), for Add → Media's use()
    async readMedia(key, opts) { if (opts && opts.strict) return readChecked(key); try { const db = await openDB(); const v = await idbGetMedia(db, key); db.close(); return v; } catch (e) { return null; } },   // queue 915 phase A: a pointer reads as its file
    // Reports what actually happened. It used to return a hardcoded true, so callers could not tell a
    // stored clip from one the browser refused on quota.
    async writeMedia(key, val) { try { const db = await openDB(); const ok = await idbPut(db, key, val); db.close(); return ok; } catch (e) { return false; } },
    /* ═══ THE ONE SHARED COPY OF A LIBRARY TILE (queue 915 clause 5, phase B) ═══════════════════════════
     * `rec` is the tile's file, read by mediaLib.use AT THE TAP — so a Replace media that lands while this
     * is writing cannot change which file gets shared (review finding: a Replace mid-reuse ended in a wrong
     * "no longer stored"). Writes `lib:<mid>` only if nothing is there yet; the ORIGINAL import's record is
     * never read for writing, never swapped, never touched. Resolves `{ key, file, kind, wrote }` — `file`
     * read back OUT of the shared copy, so the new clip plays from the one record that is never deleted —
     * or null: "no shared copy, store this reuse as a whole copy, the old way". Never rejects. */
    async shareMedia(mid, rec) {
      if (!mid || typeof mid !== 'string' || !rec || !rec.file) return null;
      const lk = LIB_PREFIX + mid;
      FM._mediaBusy = (FM._mediaBusy || 0) + 1;   // a media write is in flight: Home's release and the boot sweep stand down
      let db = null;
      try {
        db = await openDB();
        const r = await idbPutSharedOnce(db, lk, { file: rec.file, kind: rec.kind });
        if (!r) return null;                                            // no room — the caller reuses the old way
        const t = await idbGet(db, lk);
        if (!t || !t.file) return null;
        if (r === 'exists' && !sameFile(t.file, rec.file)) return null;  // a different file already there — never point this clip at it
        return { key: lk, file: t.file, kind: t.kind || rec.kind, wrote: r === 'written' };
      } catch (e) { return null; }
      finally {
        try { if (db) db.close(); } catch (e) {}
        FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1);
      }
    },
    // THIS tab's open project — not the shared fm.currentProject, which a second tab can move (see boundId).
    // mediaLib.use captures it at the tap, so a reuse can never land in a project he did not tap in.
    openProjectId() { return tabId(); },
    // Every key in the store, optionally narrowed to one prefix. Export crash-resume needs it to sweep
    // its own leftovers (`xr:part:*`) without knowing how many there were — a job that died mid-write
    // is precisely the case where the count on record is not to be trusted.
    async listMediaKeys(prefix) {
      try {
        const db = await openDB(); const ks = await idbKeys(db); db.close();
        return prefix ? ks.filter(k => typeof k === 'string' && k.indexOf(prefix) === 0) : ks;
      } catch (e) { return []; }
    },

    // autosave is invoked ONLY by real-edit paths (history commit/undo/redo, template/element
    // inserts) — the single choke point that marks the project genuinely modified.
    autosave(opened) { _dirty = true; if (!opened) spareDoubt(); clearTimeout(saveTimer); saveTimer = setTimeout(() => FM.storage.save(), 600); },   // #1233: spareDoubt goes before the change's copy. `opened`: from history.reset(), where nothing has changed
    markDirty() { _dirty = true; spareDoubt(); },   // for edit-paths that call save() directly (import)
    clearDirty() { _dirty = false; }, // for history.reset(): opening/loading a project is not an edit

    async load(id, c, fresh) {   // which one, with what claim() has ready for it: open() says. At a start: the one this window had before its page was loaded again, else the one opened last
      if (FM.projects) FM.projects.migrate();   // legacy single-project fm.scene → indexed project (one-time)
      /* #1233: the project's seat first, then its newest text. open() comes with both. A start opens nothing that another window has, or that needs a question first. */
      const start = !_bound, again = start && !c && window.FM_FIRST_LOAD === false, had = _seat, left = _spared ? { id: boundId, rev: lastRev, lost: _lost } : {};
      let going = id === undefined ? curId() : id, free = null, got = null;
      if (again) { let own = null; try { own = sessionStorage.getItem('fm.open'); } catch (e) {} if (own && cardOf(own)) going = own; }
      if (c) { free = c.free; got = c.got; c.free = null; }
      else {
        boundId = null; _bound = true;          // what is on the screen meanwhile is no project: nothing of it may be saved
        if (going) free = await takeSeat(going, again ? 1000 : 300);   // after a reload the page that was here may still be letting go
        if (free) try { got = await newest(going); } catch (e) {}
        if (going && (!got || got.parted)) { if (free) free(); free = null; if (start) _wanted = going; going = null; }
      }
      if (had) spareSettled().then(() => left.id !== going && spareLeft(left.id, left.rev, left.lost)).then(had);   // the outgoing project's seat goes when its last copy is in, and its copy says so first
      _seat = free;
      try { if (going) sessionStorage.setItem('fm.open', going); else if (!start) sessionStorage.removeItem('fm.open'); } catch (e) {}
      boundId = going; _bound = true;           // pin every future save in this tab to the project being loaded — or to none (queue 936)
      adoptRev(0);                              // a project with no doc yet must not inherit the previous one's rev (#306)
      if (FM.fonts) FM.fonts.rehydrateAll();     // register imported custom fonts (idempotent; re-renders when ready)
      if (!boundId) return false;                // queue 936: no project open — a fresh start, or the last one deleted
      const raw = diskRaw();      // the text as well as the doc: writeScene compares against it (queue 690, hunt 5)
      const spare = got && got.rec && revOf(raw) === got.at ? got.rec : null, text = spare ? spare.text : raw;   // #1233
      if (!spare && unreadableProject(boundId, raw, false)) { boundId = _seat = null; if (free) free(); return false; }   // nothing is open yet: the toast does not claim one is kept
      const scene = docOf(text); if (!scene) return false;   // accept a 0-layer project so canvas settings (name/size/fps/bg) survive a reload
      adoptRev(spare ? revOf(raw) : scene.rev, raw);   // this tab is now level with what is on disk (#306)
      if (spare) { lastRev = spare.rev; _kept = spare; }   // #1233: …and its spare copy is ahead of that. The next save tries the small store again
      if (got && got.lost) _lost = { id: boundId, some: !!spare };
      else if (spare && got.maybe) _lost = { id: boundId, some: true, maybe: spare.rev };   // kept unnoted: it may lack the last change
      _spared = !!(spare || _lost); if (got && got.older) _older = '';
      if (free && free.lost()) robbed(boundId);   // taken by force since open() had it
      /* RE-CLAMP ON EVERY OPEN (queue 470). This is the door EVERY project comes through, every time, and
         until now it trusted whatever was in storage — the note just below says as much about layers.
         Dimensions are different from layers in one decisive way: a bad one is not a wrong picture, it is
         a device that cannot open the project at all, and cannot open it again on the next launch either.
         So the cheap half is done here unconditionally (six numeric clamps on ONE object, not a walk over
         every layer): whatever route wrote an absurd size — the template bug this was found with, a
         corrupted doc, a build that predates a clamp — opening it repairs it instead of dying on it. */
      clampProjectDims(scene.project);
      FM.scene.project = scene.project;
      /* #1106: only what is a layer. An undefined entry is stored as null, and one null in the list stopped the project from opening, and at a start
         every other project behind it (the throw is inside the boot) */
      FM.scene.layers = (Array.isArray(scene.layers) ? scene.layers : []).filter(l => l && typeof l === 'object' && !Array.isArray(l));
      // The AUTOSAVE path sanitises nothing — applyScene (the .fmproj import) is the only caller of
      // sanitizeImportedLayers, and this is the route every project takes on every open. So anything
      // an import once let through has been autosaved back into localStorage and comes in unchecked
      // here forever after. Effects are the sharpest edge of that (a type is a bare key into six
      // render dispatch tables), so they get checked here. The rest of the sanitisers are NOT run:
      // rewriting audioFx / masks / behaviours across his existing projects is a much larger change
      // than this one is allowed to be, and it is logged as its own item rather than smuggled in.
      /* …AND THE VALUE-LEVEL SAFETY CHECKS, on every load (bug hunt, 21 Aug). `sanitizeEffects` alone
         left a remote `fillImage` URL intact through a save and reopen, and the compositor assigns that
         straight to `Image.src`. Cheap enough to run on every layer of every open. */
      FM.scene.layers.forEach(l => { if (l) { sanitizeMasks(l); /* masks FIRST — a marker is validated against their ids (queue 560) */ sanitizeEffects(l); sanitizeUnsafeValues(l); } });
      // BEFORE anything walks the graph. A document saved by a pre-v5.06 build can carry a parent
      // cycle; every parent walk below (refreshAll → the timeline, the layers panel, the compositor)
      // then throws, and because that throw happens inside this promise the boot .then() never runs:
      // no layers panel, no Home, and every other project unreachable behind it. Measured on v5.72
      // before this line existed: RangeError out of collectGroupUnits, home never opened.
      repairAndAnnounce(FM.scene.layers, true);
      { const said = laterSaid(FM.scene.layers); if (said) sayOnceSeen(said, 8000, true); }   // #1357
      if (fresh) { scene.selectedId = null; scene.selectedIds = []; }   // #508: opened from Home, where it never kept its selection (see _open)
      FM.scene.selectedId = scene.selectedId;
      // Restore the full multi-selection (filtered to layers that still exist), not just one. (#20)
      const liveIds = new Set(FM.scene.layers.map(l => l.id));
      FM.scene.selectedIds = (Array.isArray(scene.selectedIds) ? scene.selectedIds : (scene.selectedId ? [scene.selectedId] : [])).filter(id => liveIds.has(id));
      /* …EXCEPT A PROJECT THAT OPENS IN SIMPLE, which opens with nothing selected (SU1 #12). The selection he left behind is
         usually the last clip he touched, off the right of the screen when the playhead comes back to 0:00 — and Simple's tray,
         🗑 included, acted on it while a different clip sat under the playhead. With nothing selected the tray shows the quiet
         "clips · length" line instead (DESIGN §8.2), as a phone editor opens a project. Full restores the selection exactly as before
         (§0.4): homeFor is the same answer editor-mode.js uses to choose the editor this project opens in. */
      if (FM.editor && FM.editor.homeFor && FM.editor.homeFor(boundId) === 'simple') { FM.scene.selectedId = null; FM.scene.selectedIds = []; }
      await hydrateSceneMedia();
      if (fresh && FM.sizeCanvas) FM.sizeCanvas(); else if (FM.resizeCanvas) FM.resizeCanvas();   // #508: refreshAll draws it, once
      if (FM.refreshAll) FM.refreshAll();
      if (FM.seekVideosToTime) FM.seekVideosToTime();
      warmReverseCaches();
      return true;
    },

    // Reset the CURRENT project only (blank doc + drop its media blobs). Never .clear() the whole
    // IDB store — it also holds every OTHER project's media plus template/element packs.
    async clear() {
      if (!curKey()) return;   // queue 936: no project open
      try {
        const doc = readJSON(curKey(), null);
        const db = await openDB();
        const libKeys = new Set(FM.mediaLib && FM.mediaLib.keys ? FM.mediaLib.keys() : []);   // same keep-set as remove()/pruneOrphans
        let copied = null; try { copied = await clipHeld(db); } catch (e) {}   // #1412
        if (copied && libKnown()) for (const l of realLayers(doc)) { if (l.id && !libKeys.has(l.id) && !copied.has(l.id)) await idbDel(db, l.id); }   // #1106
        db.close();
        await spareForget(tabId());   // #1233
        localStorage.removeItem(curKey());
        if (FM.projects) FM.projects.touchCurrent();
      } catch (e) {}
    },
  };
  /* The saved looks are read and written the old way, in a file of their own (js/spine-edit.js). Damaged, that list is put right here, as the app starts and before anything reads it:
     the text aside, and in its place what still reads. */
  function mendLooks() { const k = 'fm.sm.looks'; try { if (localStorage.getItem(k) != null && !savedList(k)) saveList(k, listFor(k), true); } catch (e) {} }
  mendLooks(); FM.storage._mendLooks = mendLooks;
  FM.storage.listFor = listFor; FM.storage.saveList = saveList; FM.storage._seenMs = ms => { const was = SEEN_MS; if (ms > 0) SEEN_MS = ms; return was; };   // #1364, #1375: the one way to read and to write a list, for the Media library's and the presets' too

  // ---- portable project file (.fmotion.json): scene graph + small media as base64 ----
  function fileToDataURL(file) { return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(file); }); }
  // ONLY rehydrate real data: URIs. An imported .fmotion.json is untrusted input; a non-data URL here
  // (e.g. https://attacker/beacon) would otherwise be fetch()ed on open — a zero-click tracking beacon /
  // LAN probe. Reject anything that isn't an embedded data URL.
  async function dataURLToFile(dataURL, name) { if (typeof dataURL !== 'string' || !/^data:/i.test(dataURL)) return null; const blob = await (await fetch(dataURL)).blob(); return new File([blob], name || 'media', { type: blob.type }); }
  const EMBED_LIMIT = 6 * 1024 * 1024;   // skip embedding media larger than this (keeps the JSON sane)

  FM.storage.hydrateSceneMedia = hydrateSceneMedia;
  FM.storage.releaseSceneMedia = releaseSceneMedia;
  FM.storage.warmReverseCaches = warmReverseCaches;

  /* ⚠️ WHAT THIS LEAVES OUT IS NOW RECORDED, AND IT USED TO VANISH (queue 888). Anything over
   * EMBED_LIMIT is skipped — which is a fair trade for a file you SHARE and was silently catastrophic
   * while this was also the app's only backup. A 40-second phone clip is 60-120MB, so the written file
   * came out at about 4KB with "media":{}, the toast said "Project file saved", and re-importing gave
   * a project whose video layer was present, correctly timed, correctly keyframed and completely
   * blank — with no message at any point. Someone who then cleared their storage on the strength of
   * having "a backup" had destroyed the only copy of the footage.
   * The skips are collected here rather than at the caller because this is the one place that knows
   * WHICH file was dropped and how big it was, and `omitted` travels INSIDE the written file so the
   * file can answer "is my video in here" a year later without the app's help. */
  FM.storage.serializeScene = function (scene) { return serializeWith(scene, function (layerId) { return FM.media.get(layerId); }); };
  /* `mediaOf(layerId)` says where a layer's file comes from: the live FM.media for the open project, or IndexedDB for
     one that is not open (exportProjectFile below, queue 690 seventh hunt). ONE loop for both, so the size limit and
     the named omissions (queue 888) cannot drift apart between the two ways of saving a project file. */
  async function serializeWith(scene, mediaOf) {
    const media = {}, omitted = [];
    for (const layer of scene.layers) {
      if (!layer || layer.type === 'text' || layer.type === 'shape' || layer.type === 'null') continue;
      const m = await mediaOf(layer.id);
      if (!m || !m.file) {
        // A video/image layer still exists in the file, but its footage does not. The full backup
        // names this case too; a single project or template file must not claim a clean save.
        if (layer.type === 'video' || layer.type === 'image') {
          const name = layer.name || (layer.type === 'video' ? 'a clip' : 'a photo');
          omitted.push({ layer: name, file: name, mb: 0, missing: true });
        }
        continue;
      }
      if (m.file.size > EMBED_LIMIT) {
        omitted.push({ layer: layer.name || layer.type || 'a layer', file: m.file.name || 'a clip', mb: Math.round(m.file.size / 1048576) });
        continue;
      }
      const dataURL = await fileToDataURL(m.file);
      if (dataURL) media[layer.id] = { kind: m.kind, name: m.file.name, dataURL: dataURL };
      else omitted.push({ layer: layer.name || layer.type || 'a layer', file: m.file.name || 'a clip', mb: Math.round(m.file.size / 1048576) });
    }
    const fontPack = await embedFonts(scene.layers);
    return { app: 'freemotion', v: 1, project: scene.project, layers: scene.layers, selectedId: scene.selectedId, selectedIds: scene.selectedIds, media: media, fonts: fontPack.fonts, omitted: omitted, omittedFonts: fontPack.omitted };
  }

  /* Embed the custom fonts the text layers actually use, so the file still renders correctly when it is
     opened on another device (fonts are otherwise a device-local library).
     EXTRACTED (queue 343) because a second exporter now needs it — sharing a TEMPLATE as a file. Copying
     these eight lines would have been the easy move and the wrong one: the two would drift, and the way
     they would drift is that the newer path silently stops embedding fonts, which nobody notices until
     someone else opens the file and the type is wrong. */
  async function embedFonts(layers, limit = FONT_EMBED_LIMIT) {
    const fonts = {}, omitted = [];
    if (!FM.fonts) return { fonts, omitted };
    const used = new Set((layers || []).filter(l => l.type === 'text' && l.fontFamily).map(l => l.fontFamily));
    for (const f of FM.fonts.list()) {
      if (!f || typeof f.css !== 'string') continue;
      if (!used.has(f.css)) continue;
      used.delete(f.css);
      const file = await FM.fonts.getFile(f.id);
      if (!file) { omitted.push({ name: f.name, css: f.css, missing: true }); continue; }
      if (file.size > limit) { omitted.push({ name: f.name, css: f.css, mb: Math.round(file.size / 1048576), tooBig: true }); continue; }
      let durl = null;
      try { durl = await fileToDataURL(file); } catch (e) {}
      if (durl) fonts[f.id] = { name: f.name, family: f.family, css: f.css, dataURL: durl };
      else omitted.push({ name: f.name, css: f.css, unreadable: true });
    }
    // A saved layer can still name a custom font after its index entry was lost.
    for (const css of used) if (/^FMF[a-z0-9]+(?:,|$)/i.test(css)) omitted.push({ name: css.split(',')[0], css, missing: true });
    return { fonts, omitted };
  }
  function omittedFontSummary(fonts) {
    const names = fonts.slice(0, 2).map(f =>
      ((typeof f.name === 'string' ? f.name : typeof f.css === 'string' ? f.css : 'Custom font').slice(0, 80)) +
      (f.tooBig ? ' (too big)' : f.missing ? ' (not stored)' : ' (could not be read)')).join(', ');
    return fonts.length + (fonts.length === 1 ? ' custom font' : ' custom fonts') + ': ' + names +
      (fonts.length > 2 ? ' and more' : '');
  }
  FM.storage.omittedFontSummary = omittedFontSummary;   // Home's template file says it the same way (B1, #1069)

  // Clamp untrusted project dimensions to sane bounds. An imported/AI/hand-crafted .fmotion.json with
  // width/height 16000 allocates ~1GB per canvas (main + ghost + ~10 compositor buffers) → OOM-crashes
  // mobile Safari on open, AND (being autosaved as current) crashes again on every relaunch = a brick.
  // ai-ops already clamps AI-set dims to [16,7680]; the human-import path must too.
  /* #1110: ONE LENGTH FOR A PROJECT'S NAME. Opening one cuts its name to 200 characters, but its card kept what was typed, so a pasted paragraph stood
     on Home whole until the project was next saved, and then changed under him. Rename and Duplicate cut it here. */
  function cardName(n, dflt) {
    const s = String(n == null ? '' : n).trim(), copy = s.length > 200 && / copy$/.test(s) ? ' copy' : '';   // a copy of a long name still says it is one
    return (s.slice(0, 200 - copy.length).replace(/[\ud800-\udbff]$/, '').trim() + copy) || dflt;
  }
  // #1106: a stored project's layers, without an entry that is none (an undefined one is stored as null, and one null stopped whatever walked the list)
  const realLayers = d => (d && Array.isArray(d.layers) ? d.layers : []).filter(l => l && typeof l === 'object' && !Array.isArray(l));
  const DIM_MAX = 7680;   // the widest and the tallest a canvas can be, and the largest size a text can be drawn at (boundLayerSizes)
  function clampProjectDims(p) {
    if (!p) return;
    // A malformed file can carry objects or non-numeric strings here. Coercing them through
    // `+n || 0` made a recoverable project 16px wide, and an object with unusable conversion
    // methods could throw before the rest of the document was repaired.
    const numeric = n => (typeof n === 'number' || (typeof n === 'string' && n.trim())) ? Number(n) : NaN;
    const ev = (n, fallback) => {
      const v = numeric(n);
      return isFinite(v) && v > 0 ? Math.max(16, Math.min(DIM_MAX, Math.round(v / 2) * 2)) : fallback;
    };
    if (p.width != null) p.width = ev(p.width, 1080);
    if (p.height != null) p.height = ev(p.height, 1920);
    if (!(p.width >= 16)) p.width = 1080;
    if (!(p.height >= 16)) p.height = 1920;
    // fps: an integer 1–120, the same range the editor's own Canvas settings and the New project
    // dialog offer. (This used to be a 24/25/30/50/60 WHITELIST, which silently reset every other
    // value to 30 — including 120, every Custom fps, and any 48fps project round-tripped through
    // an export/import. The bound is what protects us; the whitelist was just lossy.)
    const fps = numeric(p.fps), duration = numeric(p.duration);
    p.fps = Math.max(1, Math.min(120, Math.round(fps) || 30));
    p.duration = Math.max(0, Math.min(3600, duration || 0));
    sanitizeProjectFields(p);
  }
  /* ⚠️ THE REST OF THE PROJECT'S KEYS HAVE SHAPES THE APP ASSUMES (queue 921 S8 review). Only the four numbers
     above were ever checked, and the app reads the others without a guard: `mks.some(mk => !mk.thumb …)` in
     the play loop's own readout, `P.markers.find(…)` behind the benchmark and thumbnail toggles, and the
     timeline's `(markers || []).forEach(mk => mk.t …)`. A live Editor's `s P/markers [null]` (or "x") went
     straight through — the host's only project invariant was THIS function — and playback stopped after one
     frame, refreshAll threw before it redrew, the controls that could remove the bad entry threw too, and
     the autosave kept it for every reopen. A hand-edited .fmotion.json is the same door. So every key a
     peer or a file can reach is put in the shape the app reads, here, where every load, import and every
     collab batch already passes. Nothing a valid project holds is changed. */
  function sanitizeProjectFields(p) {
    if (!p) return;
    if ('markers' in p) {
      if (!Array.isArray(p.markers)) p.markers = [];
      else {
        const out = [];
        for (let i = 0; i < p.markers.length && out.length < 1000; i++) {
          const m = p.markers[i];
          if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'number' || !isFinite(m.t)) continue;
          /* EVERY plain field a marker carries is kept, in its own order — not a list of the ones the app writes today.
             The first version of this kept `t`, `label` and `thumb` only, and a marker saved as {t, name} lost its
             name on the next load (the round-trip test caught it; the shipping gate refused the release). What a
             peer or a file must not get through is a SHAPE the app would choke on — an object, an array, a huge
             string, a prototype name — so that is what is refused. `thumb` stays strictly boolean: the app reads
             it by truthiness, and "false" is truthy. */
          const k = {};
          let n = 0;
          Object.keys(m).forEach(key => {
            if (n >= 24 || key in Object.prototype) return;
            const v = m[key];
            if (key === 't') { k.t = Math.max(0, Math.min(3600, v)); n++; }
            else if (key === 'thumb') { if (typeof v === 'boolean') { k.thumb = v; n++; } }
            else if (typeof v === 'string') { k[key] = v.slice(0, key === 'label' ? 80 : 200); n++; }
            else if (typeof v === 'boolean' || (typeof v === 'number' && isFinite(v))) { k[key] = v; n++; }
          });
          if (!('t' in k)) k.t = Math.max(0, Math.min(3600, m.t));
          out.push(k);
        }
        if (out.length !== p.markers.length || out.some((k, i) => JSON.stringify(k) !== JSON.stringify(p.markers[i]))) p.markers = out;
      }
    }
    if ('name' in p && typeof p.name !== 'string') delete p.name;
    else if (typeof p.name === 'string' && p.name.length > 200) p.name = p.name.slice(0, 200);
    if ('background' in p && p.background !== null && !(safePaint(p.background) && p.background.length <= 64)) p.background = null;   // null IS a value: transparent
    ['loopIn', 'loopOut'].forEach(k => { if (k in p && p[k] !== null && !(typeof p[k] === 'number' && isFinite(p[k]))) p[k] = null; });
    if ('thumbPinned' in p && typeof p.thumbPinned !== 'boolean') p.thumbPinned = false;
    sanitizeSmProject(p);   // Simple mode P1 (§2.3): project.sm — v, adopted, home, muteClips, mrev, unknown plain keys kept
    if ('sizePicked' in p && typeof p.sizePicked !== 'boolean') delete p.sizePicked;   // queue 690 (HUNT-a): read by truthiness, and "false" is truthy
    if ('notes' in p) {
      if (!Array.isArray(p.notes)) p.notes = [];
      else {
        const keep = p.notes.filter(n => n && typeof n === 'object' && !Array.isArray(n) && (n.text == null || typeof n.text === 'string')).slice(0, 500);
        if (keep.length !== p.notes.length) p.notes = keep;
        /* queue 987: WHO WROTE IT, written only in a live session — `by: {mid, name, color}`, the host's stamp. One that is
           not that shape was never written by this app (a hand-edited file, a hostile peer), and the Notes panel would
           draw a face from it, so it goes; the note itself stays. A note with no `by` is untouched — so is a good one,
           extra keys and all (a newer build may add some). */
        for (const n of keep) if ('by' in n && !noteAuthorOk(n.by)) delete n.by;
        for (const n of keep) if ('remind' in n && typeof n.remind !== 'boolean') delete n.remind;   // #1052: read by truthiness, and the text "false" lit the dot and stopped the export
      }
    }
    boundComments(p);
  }
  /* #1296, the rest of it: THE COMMENTS. The host cleans what a guest writes (js/collab-host.js sanitizeComment); what a HOST sends a guest, and what a file or
     a template brings along, nothing looked at. The ruler draws a button for each open one at every change of the timeline, so a list of any length held the
     page still. The counts are twice what the app lets anyone write (js/collab-core.js COMMENTS, REPLIES), so a list that went one over while two people
     wrote at once keeps every comment; a text is cut where the app cuts it. A plain field that is not known stays (a newer version may write it), as a
     marker's does, and what is right is not touched. */
  const CMT_MAX = 1000, CMT_REPLIES = 400, CMT_TEXT = 2000, CMT_KEYS = 24;
  const cmtId = v => typeof v === 'string' && /^[\w.-]{1,64}$/.test(v) && !(v in Object.prototype) && v !== 'prototype';   // a name an op can carry (js/collab-path.js KEYVAL_RE)
  const cmtNum = v => typeof v === 'number' && isFinite(v);
  const cmtObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const CMT_OK = {
    text: v => typeof v === 'string', at: cmtNum, t: cmtNum, lid: cmtId, resolved: v => typeof v === 'boolean',
    ls: v => cmtNum(v) && v >= 0 && v <= 86400, lo: v => cmtNum(v) && Math.abs(v) <= 86400,   // under zero: a still, a title or a sound pulled out to the left of its first frame
    by: v => cmtObj(v) && cmtId(v.mid) && Object.keys(v).length <= 8 && Object.keys(v).every(k => typeof v[k] === 'string' ? v[k].length <= 200 : typeof v[k] === 'boolean' || cmtNum(v[k]))
  };
  function boundComment(c, isReply) {
    let n = 0;
    Object.keys(c).forEach(k => {
      const v = c[k];
      if (k === 'id' || (k === 'replies' && !isReply)) return;
      if (v === null && k !== 'text') return;   // a null says nothing, and every reader takes it so
      if (hasOwn(CMT_OK, k)) { if (!CMT_OK[k](v)) delete c[k]; return; }
      if (++n > CMT_KEYS || !(typeof v === 'boolean' || cmtNum(v) || (typeof v === 'string' && v.length <= 200))) delete c[k];
    });
    if (typeof c.text !== 'string') c.text = ''; else if (c.text.length > CMT_TEXT) c.text = c.text.slice(0, CMT_TEXT);
  }
  function boundComments(p) {
    if (!('comments' in p)) return;
    if (!Array.isArray(p.comments)) { delete p.comments; return; }
    const real = (list, max) => { const keep = list.filter(c => cmtObj(c) && cmtId(c.id)).slice(0, max); return keep.length === list.length ? list : keep; };
    const all = real(p.comments, CMT_MAX);
    if (all !== p.comments) p.comments = all;
    for (const c of all) {
      boundComment(c, false);
      if (!('replies' in c)) continue;
      if (!Array.isArray(c.replies)) { c.replies = []; continue; }
      const said = real(c.replies, CMT_REPLIES);
      if (said !== c.replies) c.replies = said;
      said.forEach(r => boundComment(r, true));
    }
  }
  function noteAuthorOk(b) {
    return !!b && typeof b === 'object' && !Array.isArray(b) &&
      typeof b.mid === 'string' && /^[\w.-]{1,64}$/.test(b.mid) &&
      typeof b.name === 'string' && b.name.length <= 200 &&
      typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color);
  }
  // An imported layer.fillImage flows straight to img.src / CSS url() on the first render — an external
  // URL there is a zero-click tracking beacon / LAN-probe (SSRF). Only a data:image/ URL is safe (the
  // same rule dataURLToFile enforces for embedded media). Strip anything else.
  //
  // Colour fields (labelColor, clipColor, gradient stops) are interpolated RAW into CSS strings on
  // render — `stripe.style.background = layer.labelColor` (timeline) and `'…-gradient(…,'+c0+','+c1+')'`
  // (inspector fill preview). A value like `url(http://evil/x)` there is the same zero-click beacon.
  // Accept hex / rgb() / hsl() / a bare colour name; reject the rest. (A shape's fill, a text's colour and
  // the project's background have a looser rule of their own: safePaint, below.)
  function safeColor(v) {
    if (typeof v !== 'string') return false;
    const s = v.trim();
    if (!s || s.length > 32) return false;
    if (/^#[0-9a-f]{3,8}$/i.test(s)) return true;                        // #rgb / #rrggbb / #rrggbbaa
    if (/^(rgb|hsl)a?\(\s*[0-9.,%\s/deg]+\)$/i.test(s)) return true;     // rgb()/rgba()/hsl()/hsla() — numerics + separators only (no url(), no nested fn)
    if (/^[a-z]{3,20}$/i.test(s)) return true;                          // named colour (transparent, red, …)
    return false;
  }
  /* #1297: A SHAPE'S FILL, A TEXT'S COLOUR AND THE PROJECT'S BACKGROUND REACH CSS TOO. They were left alone because the canvas cannot fetch through
     a colour; but a fill that changes over time is drawn along its bar on the timeline as a CSS gradient, and the text editor's swatch is
     given the text's colour as it stands. A file or a live session's host could write `#fff 100%), url(…)` there and the page fetched
     the address without a tap. Any colour a browser knows is kept as it is (these three take more spellings than safeColor's fields); what
     goes is anything that could be more than a colour: another character, or a function that is not a colour's. Keyframed, each
     key's value is asked, and a value that is neither a colour nor a list of keys goes whole. */
  const PAINT_FN = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)$/i;
  function safePaint(v) {
    return typeof v === 'string' && v.length <= 100 && /^[#\w.,%\s/()+-]*$/.test(v) && (v.match(/[\w-]*(?=\()/g) || []).every(f => !f || PAINT_FN.test(f));
  }
  function boundPaint(l, k) {
    const v = l[k];
    if (v == null) return;
    if (!(FM.isAnimated && FM.isAnimated(v))) { if (!safePaint(v)) delete l[k]; return; }
    const kept = v.kf.filter(f => f && typeof f === 'object' && isFinite(+f.t) && safePaint(f.v));   // a key without a time goes here too: sanitizeKeyframes takes it later, and a list left empty then stood as an object that is no colour
    if (!kept.length) delete l[k];
    else if (kept.length !== v.kf.length) v.kf = kept;
  }
  // An imported layer.audioFx entry drives two untrusted paths: .type reaches the DOM as a label and
  // FM.buildAudioFxChain as a builder key, and .params reach AudioParams. Nothing from the file is
  // trusted: the type is whitelisted against the registry and the params are REBUILT from the registry
  // schema (file values are only ever adopted after a range check), so an unknown key can't survive.
  /* bughunt5 #2: AFX_MAX_KF WAS 200, and it is not only the audio params' cap. safeKfProp below is the keyframe gate for every
     effect control too (safeFxParam), and for trim path / repeater values (numOrKf); sanitizeEffects runs it on every project
     open and, with the rest, on every undo and redo. Audio → keyframes writes one key per project frame that its 2 % RDP keeps, so
     a song's bake onto an effect control is hundreds of keys a minute, and everything after the 200th was cut: the effect stopped
     pulsing partway through the song, and the next autosave wrote that. The cap is now FM.LIMITS.keyframes (js/scene.js, which
     says how it is derived): one key per frame of the longest project at the highest frame rate, so no writer reaches it and a
     hostile file is still bounded. */
  const AFX_MAX = 16, AFX_MAX_KF = FM.LIMITS.keyframes;
  // own-property only: EASES/EASE_PRESETS are plain literals, so a bare [e] lookup lets 'toString' /
  // 'constructor' pass the whitelist — scene.js then calls it unbound and every eval goes NaN.
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function easeOk(e) { return typeof e === 'string' && (hasOwn(FM.EASES, e) || hasOwn(FM.EASE_PRESETS, e)); }
  /* A parameterised ease — { fam, preset, p } — written by the graph editor (graph-editor.js:161).
   * Whitelisted by ASKING the ease catalogue whether that family/preset pair exists, which is the same
   * test FM.easeApply makes at eval time; anything it would ignore is dropped here instead of stored. */
  const EZ_MAX_P = 12;
  function safeEz(ez) {
    if (!ez || typeof ez !== 'object') return null;
    if (typeof ez.fam !== 'string' || typeof ez.preset !== 'string') return null;
    if (!FM.easePreset || !FM.easePreset(ez.fam, ez.preset)) return null;
    const out = { fam: ez.fam, preset: ez.preset };
    if (ez.p && typeof ez.p === 'object') {
      const p = {};
      Object.keys(ez.p).slice(0, EZ_MAX_P).forEach(k => { const n = +ez.p[k]; if (isFinite(n)) p[k] = n; });
      out.p = p;
    }
    return out;
  }
  /* bughunt5 #2: `cap` is the suite's, through FM.storage._safeKfProp below. Every caller in the app passes three arguments
     and gets AFX_MAX_KF (FM.LIMITS.keyframes), so nothing here behaves differently; a test can prove the cut still happens with
     a 600-key list and a cap of 500 instead of allocating a list longer than 432,001. The cap keeps the first `cap` entries in
     the LIST's order and then sorts them by time; a list the app wrote is already in time order. */
  function safeKfProp(p, min, max, cap = AFX_MAX_KF) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.kf)) return null;
    const kf = [], TB = clipTimeBound();   // bughunt7 #3: a key time reaches as far as its clip can (clipTimeBound says why)
    p.kf.slice(0, cap).forEach(k => {
      if (!k || typeof k !== 'object') return;
      const t = +k.t, v = +k.v;
      /* ⚠️ queue 827: A NEGATIVE KEYFRAME TIME IS LEGAL. A clip can be dragged PAST 0 into a negative start
         — deliberate, supported, and the timeline floors it at -(duration - 0.1) — and shiftLayerKeyframes
         retimes its keyframes with it, so they go negative too. This sanitiser runs on EVERY project open
         and every undo, and it was deleting them: the animation reverted to whatever the first surviving
         keyframe held, and the next autosave wrote that loss to disk. Bounded on BOTH sides now, which is
         what the upper clamp was already doing for the other end. */
      if (!isFinite(t) || !isFinite(v)) return;
      const o = { t: Math.max(-TB, Math.min(TB, t)), v: Math.max(min, Math.min(max, v)), e: easeOk(k.e) ? k.e : 'linear' };
      if (Array.isArray(k.bez) && k.bez.length === 4 && k.bez.every(n => isFinite(+n))) o.bez = k.bez.map(Number);
      /* ez / ti / to used to be dropped here, silently. That was survivable while this function only
       * saw audio params, and stops being survivable the moment effect params come through it (below):
       * evalProp honours all three on ANY prop (scene.js:105 for ez, :118-126 for the Hermite tangents),
       * the keyframe clipboard deliberately carries ti/to onto whatever you paste them to — including an
       * 'effect.<i>.<key>' address — and fx-presets.js:69-70 preserves them through an effect preset.
       * So a curve someone shaped by hand would come back a straight line after a reload, with nothing
       * on screen to say why. Kept, validated: non-finite is what evalProp already treats as absent. */
      const ez = safeEz(k.ez); if (ez) o.ez = ez;
      if (isFinite(+k.ti)) o.ti = Math.max(-1e7, Math.min(1e7, +k.ti));
      if (isFinite(+k.to)) o.to = Math.max(-1e7, Math.min(1e7, +k.to));
      kf.push(o);
    });
    if (!kf.length) return null;
    kf.sort((a, b) => a.t - b.t);
    const out = { kf: kf };
    if (loopKept(p.loopMode, kf.length)) out.loopMode = p.loopMode;
    return out;
  }
  /* #1399: 'none' IS AN ANSWER TOO. On a clip that loops, a setting whose Loop he turned off in the graph editor says 'none', and one that says
     nothing takes the clip's loop at the next rebuild (inheritLoopModes, js/timeline.js). Only the two loops were kept here, and this runs on
     every open and every undo, so the setting he had stopped started to loop again. A loop needs two keys; turning one off needs none. */
  function loopKept(mode, keys) { return mode === 'none' || ((mode === 'cycle' || mode === 'pingpong') && keys >= 2); }
  /* bughunt5 #2 suite seam: the real function, so a test can pass a small cap (above). */
  FM.storage._safeKfProp = safeKfProp;
  /* ═══ A STABLE `uid` SURVIVES THE REBUILD (queue 921 S0, spec D16) ════════════════════════════════
   * Every sanitiser below REBUILDS its entries from the registry schema, keeping only known keys — which
   * is what makes an untrusted file safe, and which also deletes any identity an entry carries. Live
   * collaboration needs one: without it, two people editing the same layer's effects can only address an
   * entry by its INDEX, and an index means a duplicate or a re-order silently re-points somebody's edit
   * at a different effect (both judges named it as the divergence source).
   * ⚠️ IT IS NOT MINTED HERE. Nothing in the app writes a uid outside a session (stampIds does, at S1),
   * so a solo project never gains one and this is byte-for-byte what it always was — the S0 parity test
   * pins exactly that. This only KEEPS one that is already there, and only if it is the shape stampIds
   * writes, so a crafted file cannot smuggle an object or a 4KB string in under this name.
   * Appended LAST, after params, so the key order of a uid-less entry is unchanged too. */
  const UID_RE = /^[a-z0-9]{4,16}$/;
  function keepUid(src, out) {
    if (src && typeof src.uid === 'string' && UID_RE.test(src.uid)) out.uid = src.uid;
    return out;
  }
  FM.storage._keepUid = keepUid;   // suite seam: the rule itself, not a copy of it

  /* #1053: a number written as text ("0.5": a file edited by hand, or made by something else) is that number, as effect params already read it
     (safeFxParam); in a sound effect, a behaviour, Trim Path, a dash and the Repeater it fell back to the default. null = not a number */
  function plainNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    return typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null;
  }
  function sanitizeAudioFx(l) {
    if (l.audioFx == null) return;
    if (!Array.isArray(l.audioFx)) { delete l.audioFx; return; }
    /* No registry (its script did not arrive): touch nothing, as sanitizeEffects does. The list was dropped here, so one Undo took the sound effects off
       every layer and the next save kept that; nothing plays them without that script, and the load that has it reads them. */
    if (!FM.audioFxRegistry) return;
    l.audioFx = l.audioFx.slice(0, AFX_MAX).map(f => {
      if (!f || typeof f !== 'object') return null;
      const def = FM.audioFxRegistry.get(f.type);
      if (!def) return null;
      const params = {};
      FM.audioFxRegistry.paramsOf(f.type).forEach(pd => {
        const v = f.params && typeof f.params === 'object' ? f.params[pd.key] : undefined;
        const n = plainNum(v);
        if (n !== null) params[pd.key] = Math.max(pd.min, Math.min(pd.max, n));
        else {
          const kfp = pd.keyframable !== false ? safeKfProp(v, pd.min, pd.max) : null;
          /* A key the file does not carry (a project saved before the control existed) is filled with `legacy` where the
             control declares one — the sound that effect made before it — and with `def` otherwise (#482 polish 7.1). The
             kernel falls back the same way (audio-fx.js valueAt), so the two cannot disagree. */
          params[pd.key] = kfp || (pd.legacy !== undefined ? pd.legacy : pd.def);
        }
      });
      // enabled !== false is the engine's own "on" test (layerHasAudioFx / buildAudioFxChain); an
      // omitted flag must stay ON, so absence — not falsiness — is what decides the boolean.
      return keepUid(f, { type: def.type, enabled: f.enabled !== false, params: params });
    }).filter(Boolean);
  }
  // A number in [min,max], OR a validated animated prop, OR the default. Same untrusted-file discipline
  // as sanitizeAudioFx: file values are only adopted after a range/keyframe check.
  function numOrKf(v, min, max, def, keyframable) {
    const n = plainNum(v);
    if (n !== null) return Math.max(min, Math.min(max, n));
    if (keyframable) { const kfp = safeKfProp(v, min, max); if (kfp) return kfp; }
    return def;
  }
  // Trim Path / dashed stroke / Repeater are drawn straight into canvas path + transform + setLineDash —
  // a NaN/Infinity would throw and kill the frame, and copies feeds a render loop (uncapped = DoS). Rebuild
  // each from its schema, keeping ONLY known keys, exactly like the audioFx/gradient hardening above.
  function sanitizeTrimRepeater(l) {
    if (l.trimPath != null) {
      const t = l.trimPath;
      if (typeof t !== 'object') delete l.trimPath;
      else l.trimPath = { enabled: t.enabled === true, start: numOrKf(t.start, 0, 1, 0, true), end: numOrKf(t.end, 0, 1, 1, true), offset: numOrKf(t.offset, 0, 1, 0, true) };
    }
    if (l.stroke && l.stroke.dash != null) {
      const d = l.stroke.dash;
      if (typeof d !== 'object') delete l.stroke.dash;
      else l.stroke.dash = { enabled: d.enabled === true, length: numOrKf(d.length, 0, 4000, 12, false), gap: numOrKf(d.gap, 0, 4000, 8, false), offset: numOrKf(d.offset, -1e6, 1e6, 0, true) };
    }
    if (l.repeater != null) {
      const r = l.repeater;
      if (typeof r !== 'object') delete l.repeater;
      else l.repeater = {
        enabled: r.enabled === true,
        copies: numOrKf(r.copies, 1, 50, 3, true),
        offsetX: numOrKf(r.offsetX, -10000, 10000, 40, true), offsetY: numOrKf(r.offsetY, -10000, 10000, 0, true),
        rotation: numOrKf(r.rotation, -3600, 3600, 0, true), scale: numOrKf(r.scale, 0, 10, 1, true),
        opacity: numOrKf(r.opacity, 0, 1, 1, true),
        anchorX: numOrKf(r.anchorX, 0, 1, 0.5, false), anchorY: numOrKf(r.anchorY, 0, 1, 0.5, false),
      };
    }
  }
  // An imported layer.behaviors entry drives the per-frame transform resolver (FM.behaviorValue): .type is a
  // builder key into FM.behaviorRegistry, .prop selects which transform channel it rewrites, and .params reach
  // the math every frame. Nothing from the file is trusted — .type is whitelisted OWN-PROPERTY against the
  // registry (a bare registry[type] would let 'constructor'/'toString' walk the prototype chain and pass), the
  // resolved def must round-trip its own type, .prop must be a real transform channel the type declares, and
  // .params are REBUILT from the registry schema (file numbers only after a range check; id refs kept only if
  // plain strings; band whitelisted). Unknown + leading-underscore keys can't survive the rebuild.
  const BEH_MAX = 24;
  const BEHAVIOR_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'];
  const BEHAVIOR_BANDS = ['overall', 'bass', 'mid', 'treble'];
  function sanitizeBehaviors(l) {
    if (l.behaviors == null) return;
    if (!Array.isArray(l.behaviors)) { delete l.behaviors; return; }
    if (!FM.behaviorRegistry || typeof FM.behaviorRegistry.get !== 'function') return;   // its script did not arrive: touch nothing (see sanitizeAudioFx)
    l.behaviors = l.behaviors.slice(0, BEH_MAX).map(b => {
      if (!b || typeof b !== 'object') return null;
      if (typeof b.type !== 'string') return null;
      // def.type must equal the requested type: a get() that resolved a prototype key ('toString') returns a
      // def whose own .type wouldn't match, so the round-trip is the own-property guarantee.
      const def = FM.behaviorRegistry.get(b.type);
      if (!def || def.type !== b.type) return null;
      // prop must be a real behaviour-able transform channel AND one this behaviour declares ("*" = any).
      const allowed = Array.isArray(def.props) ? def.props : [];
      if (BEHAVIOR_PROPS.indexOf(b.prop) < 0) return null;
      if (allowed.indexOf('*') < 0 && allowed.indexOf(b.prop) < 0) return null;
      const schema = typeof FM.behaviorRegistry.paramsOf === 'function' ? (FM.behaviorRegistry.paramsOf(b.type) || []) : [];
      const params = {};
      /* #1385 B1: the amount is kept to what ITS channel holds (js/behaviors.js amountRange), not to the pixel range whatever the
         channel: a 24 that Wiggle carried onto Opacity (2400 %) loads as 2 (200 %), the most that channel's ruler shows */
      const ak = typeof FM.behaviorRegistry.amountKeyOf === 'function' ? FM.behaviorRegistry.amountKeyOf(b.type) : null;
      const akRange = ak && typeof FM.behaviorRegistry.amountRange === 'function' ? FM.behaviorRegistry.amountRange(b.type, b.prop) : null;
      schema.forEach(pd => {
        if (!pd || typeof pd.key !== 'string') return;
        const v = b.params && typeof b.params === 'object' ? b.params[pd.key] : undefined;
        if (typeof pd.def === 'string') {
          // string param: a layer-id ref (kept only if a plain, length-capped string) or an enum like band.
          const opts = Array.isArray(pd.options) ? pd.options : (pd.key === 'band' ? BEHAVIOR_BANDS : null);
          if (opts) params[pd.key] = (typeof v === 'string' && opts.indexOf(v) >= 0) ? v : pd.def;
          else params[pd.key] = (typeof v === 'string' && v.length <= 64) ? v : pd.def;
        } else {
          const n = plainNum(v);
          if (n !== null) {
            let min = isFinite(pd.min) ? pd.min : -Infinity, max = isFinite(pd.max) ? pd.max : Infinity;
            if (akRange && pd.key === ak) { min = akRange[0]; max = akRange[1]; }
            params[pd.key] = Math.max(min, Math.min(max, n));
          } else params[pd.key] = pd.def;
        }
      });
      // enabled: absence stays ON (matches makeInstance's enabled:true and the audioFx convention).
      return keepUid(b, { type: def.type, prop: b.prop, enabled: b.enabled !== false, params: params });
    }).filter(Boolean);
  }
  // Pen masks (layer.masks — a NEW array, separate from the legacy layer.mask). Each mask's path is
  // traced into a canvas path and its points are lerped vertex-by-vertex, so a NaN/Infinity coord or a
  // runaway point/keyframe count would throw or hang the render. Rebuild each mask from the CONTRACT
  // schema, keeping ONLY known keys — same untrusted-file discipline as audioFx/trimPath/behaviors above.
  // COORDINATE SPACE: points are project/canvas pixels (0..width, 0..height), clamped to a sane range.
  /* bughunt5 #2: MASK_MAX_KF was 200 as well, and sanitizeMasks runs on every open and every undo. The mask tool keys the path
     at the playhead on every edit, so a roto done frame by frame passes 200 in under seven seconds at 30 fps, and the mask then
     stopped following the shot. Same ceiling as AFX_MAX_KF (FM.LIMITS.keyframes). The per-key point cap is unchanged. */
  const MASK_MAX = 24, MASK_MAX_PTS = 2000, MASK_MAX_KF = FM.LIMITS.keyframes;
  // own-property whitelist: a bare MASK_MODES[m.mode] lookup would let 'constructor'/'toString' pass.
  const MASK_MODES = { add: 1, subtract: 1, intersect: 1 };
  // A point list -> a clean pts array ([x,y] corner or [x,y,1] smooth). null only when v is not an array
  // (so a malformed path drops the mask); an empty-but-array path survives as [] (a freshly-drawn mask).
  function safeMaskPts(v) {
    if (!Array.isArray(v)) return null;
    const pts = [];
    for (let i = 0; i < v.length && pts.length < MASK_MAX_PTS; i++) {
      const p = v[i];
      if (!Array.isArray(p) || p.length < 2) continue;
      const x = +p[0], y = +p[1];
      if (!isFinite(x) || !isFinite(y)) continue;
      const pt = [Math.max(-1e5, Math.min(1e5, x)), Math.max(-1e5, Math.min(1e5, y))];
      if (p[2]) pt.push(1);   // per-point smooth flag preserved (FM.buildSubPath reads pts[i][2])
      pts.push(pt);
    }
    return pts;
  }
  // path is EITHER a static pts array OR an animated prop { kf:[{t,v:ptsArray,e}] } so the WHOLE path can
  // be keyframed. Returns null (drop the mask) when neither shape validates.
  /* bughunt5 #2: `cap` is the suite's, through FM.storage._safeMaskPath below, exactly as safeKfProp's: sanitizeMasks passes one
     argument and gets MASK_MAX_KF (FM.LIMITS.keyframes). The first `cap` keys in the list's order are kept, then sorted by time. */
  function safeMaskPath(path, cap = MASK_MAX_KF) {
    if (path && typeof path === 'object' && !Array.isArray(path) && Array.isArray(path.kf)) {
      const kf = [], TB = clipTimeBound();   // bughunt7 #3, as safeKfProp
      path.kf.slice(0, cap).forEach(k => {
        if (!k || typeof k !== 'object') return;
        const t = +k.t;
        if (!isFinite(t)) return;          // queue 827: negative is legal — a clip dragged before zero takes its roto with it
        const pts = safeMaskPts(k.v);
        if (!pts || !pts.length) return;   // a keyframe with no valid vertices contributes nothing → drop it
        const o = { t: Math.max(-TB, Math.min(TB, t)), v: pts, e: easeOk(k.e) ? k.e : 'linear' };
        /* bughunt5 #9: `bez` and `ez` are kept, validated exactly as safeKfProp keeps them. They were dropped here, and this
           runs on every open and every undo. The keyframe diamond's ease menu writes `bez` with the name on a mask key as on any
           other, and FM.evalMaskPath eases by `bez` first, so a roto key set to Ease In came back as the quadratic of the same
           name (t², not bezier(.42,0,1,1)): about 6.5 % of the move off at mid-segment, under a diamond still saying Ease In. */
        if (Array.isArray(k.bez) && k.bez.length === 4 && k.bez.every(n => isFinite(+n))) o.bez = k.bez.map(Number);
        const ez = safeEz(k.ez); if (ez) o.ez = ez;
        kf.push(o);
      });
      if (!kf.length) return null;
      kf.sort((a, b) => a.t - b.t);
      /* bughunt5 #9 / #13: and the Loop menu's loopMode, on the same whitelist as safeKfProp's. The menu writes it on every
         animated prop of the layer, the mask path included, and FM.evalMaskPath now reads it. */
      const out = { kf: kf };
      if (loopKept(path.loopMode, kf.length)) out.loopMode = path.loopMode;
      return out;
    }
    return safeMaskPts(path);   // static path (possibly []); null when not an array
  }
  /* bughunt5 #2 suite seam: the real function, so a test can pass a small cap (above). */
  FM.storage._safeMaskPath = safeMaskPath;
  function sanitizeMasks(l) {
    if (l.masks == null) return;
    if (!Array.isArray(l.masks)) { delete l.masks; return; }
    l.masks = l.masks.slice(0, MASK_MAX).map(m => {
      if (!m || typeof m !== 'object') return null;
      const path = safeMaskPath(m.path);
      if (path == null) return null;   // malformed path → drop the whole mask
      let feather = +m.feather; if (!isFinite(feather)) feather = 0;
      let opacity = +m.opacity; if (!isFinite(opacity)) opacity = 1;
      return {
        id: (typeof m.id === 'string' && m.id && m.id.length <= 64) ? m.id : newId('mask'),
        enabled: m.enabled !== false,                                   // absence stays ON (audioFx convention)
        mode: hasOwn(MASK_MODES, m.mode) ? m.mode : 'add',
        feather: Math.max(0, Math.min(500, feather)),
        opacity: Math.max(0, Math.min(1, opacity)),
        invert: m.invert === true,
        closed: m.closed !== false,
        path: path,
      };
    }).filter(Boolean);
  }

  // Camera Options (fov / focus / fog) come in from an imported .fmproj as raw JSON. A non-finite
  // number here is not cosmetic: fov feeds the focal length, and an Infinity or NaN reaching it NaNs
  // every layer transform in the scene. Rebuilt from a schema — unknown keys never survive.
  function sanitizeCamera(l) {
    if (!l || l.type !== 'camera') { if (l) { delete l.fov; delete l.focus; delete l.fog; } return; }
    const num = (v, lo, hi, dflt) => { const n = +v; return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
    if (l.fov != null) { const f = +l.fov; if (isFinite(f) && f > 0.5 && f < 179) l.fov = f; else delete l.fov; }
    if (l.focus) {
      const f = l.focus;
      l.focus = { enabled: f.enabled === true, distance: num(f.distance, -100000, 100000, 0), dof: num(f.dof, 1, 100000, 200), blur: num(f.blur, 0, 2, 0.5) };
    }
    if (l.fog) {
      const g = l.fog;
      const near = num(g.near, -100000, 100000, 0), far = num(g.far, -100000, 200000, 2000);
      l.fog = { enabled: g.enabled === true, color: safeColor(g.color) ? g.color : '#ffffff', near: near, far: (far === near ? near + 1 : far) };
    }
  }
  /* layer.effects — the last major layer sub-structure with no validation on the way in, and the one
   * with the longest reach: `type` is a bare bracket key into six render dispatch tables, and every
   * value in `params` is evaluated per frame and handed to canvas APIs. Two of those tables were still
   * inheriting from Object.prototype until today (compositor TEXT_FX / PIXEL_ADJ), and the TEXT_FX
   * lookup CALLS what it finds — an effect named 'valueOf' on a text layer threw out of the render.
   * The tables are cut off now; this closes the other end, so a bad type never reaches them at all.
   *
   * BYTE-IDENTITY IS THE CONTRACT, and it is why this deliberately does NOT copy sanitizeAudioFx's
   * shape. That one rebuilds every param from the schema, filling absences with the default. Here an
   * ABSENT param key is MEANINGFUL: the renderer falls back to the effect's `legacy` value, which for
   * a param added to an existing effect is whatever that effect used to hardcode — not the schema
   * default (fx-registry paramsOf: "an old instance must keep rendering as it always did"). Filling
   * absences would quietly restyle every old project; Edge Glow's radius alone jumps 3 → 8.
   * So the rule is: whitelist the TYPE, keep only keys the schema declares, validate each key that is
   * PRESENT, and leave absent keys absent.
   *
   * And when the registry has not loaded, do NOTHING. sanitizeAudioFx deletes in that case, which is
   * right for a handful of audio filters and very wrong here: one 404'd script would strip every
   * effect off every layer and then autosave the gutted project over the original.
   */
  const FX_MAX = 120, FX_ID_MAX = 64, FX_CHILD_MAX = 24;
  // -> {keep:false} means leave the key ABSENT, which is not the same as writing the default (above).
  function safeFxParam(pd, v) {
    const ty = pd.type;
    /* ⚠️ A KEYFRAMED COLOUR IS AN OBJECT, AND THIS RAN BEFORE ANYTHING CHECKED FOR THAT (queue 682).
     * `safeColor` is a string test, so an animated colour — `{kf:[{t,v}, …]}` — failed it and the whole
     * parameter was DROPPED. This runs on every project load and on every undo, so animating a Glow
     * red→blue and reopening the project silently replaced it with the effect's default.
     * The keyframe branch has to come first for colours the same way it already does for numbers. Each
     * keyframe's value is validated with the same `safeColor` the plain path uses, so a corrupt colour
     * inside a keyframe is still repaired — the protection is kept, it just stopped being applied to
     * the wrong shape of value. */
    if (ty === 'color') {
      if (FM.isAnimated && FM.isAnimated(v)) {
        const kf = (v.kf || []).filter(k => k && typeof k.t === 'number' && isFinite(k.t) && safeColor(k.v));
        return kf.length ? { keep: true, value: Object.assign({}, v, { kf: kf }) } : { keep: false };
      }
      return safeColor(v) ? { keep: true, value: v } : { keep: false };
    }
    if (ty === 'layer') return (typeof v === 'string' && v.length <= FX_ID_MAX) ? { keep: true, value: v } : { keep: false };
    if (ty === 'toggle') return (typeof v === 'boolean' || v === 0 || v === 1) ? { keep: true, value: v } : { keep: false };
    if (ty === 'segment') {
      // Options are normalised to [value, label] pairs by fx-registry. Compare both ways: a bare-label
      // list makes the value the INDEX (a number), while an explicit pair can carry anything the
      // catalogue author wrote.
      const ok = (pd.options || []).some(o => Array.isArray(o) && (o[0] === v || (isFinite(+o[0]) && isFinite(+v) && +o[0] === +v)));
      return ok ? { keep: true, value: v } : { keep: false };
    }
    const min = isFinite(pd.min) ? pd.min : -1e7, max = isFinite(pd.max) ? pd.max : 1e7;
    if (typeof v === 'number' && isFinite(v)) return { keep: true, value: Math.max(min, Math.min(max, v)) };
    // A numeric STRING is coerced rather than dropped. The renderer coerces it anyway (evalProp feeds
    // arithmetic), so keeping it renders the same and dropping it would change how the layer looks.
    if (typeof v === 'string' && v.trim() !== '' && isFinite(+v)) return { keep: true, value: Math.max(min, Math.min(max, +v)) };
    if (pd.keyframable !== false) { const kfp = safeKfProp(v, min, max); if (kfp) return { keep: true, value: kfp }; }
    return { keep: false };
  }
  /* WHAT THIS BUILD DOES NOT KNOW IS KEPT, NOT THROWN AWAY (#1357, the October audit's AU3-5). A build keeps only the effects and the settings its
     own list names, and must: an effect's type is a key into the renderer's tables. But the autosave then wrote the loss back, so after a step back to
     an older version (tools/rollback.sh), every project opened there lost what the newer one had put in, for good and without a word. Now an effect
     nobody here can draw waits beside its stack, in `fxLater` with the place it had, and a setting beside its effect's own, in `later`. The first
     build that knows them puts them back, through every check an effect that was never away goes through. Until then nothing reads them.
     Plain data only (a round trip through JSON), a few of them and none large: an opened file may hold anything here. A second pass changes
     nothing, which a live session needs. */
  const LATER_FX = 24, LATER_KEYS = 40, LATER_BYTES = 65536;
  const laterName = k => typeof k === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(k);
  const laterObj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  function laterCopy(v) { try { const s = JSON.stringify(v); return typeof s === 'string' && s.length <= LATER_BYTES ? JSON.parse(s) : undefined; } catch (e) { return undefined; } }
  function laterType(f) {   // the name of an effect this build does not know, else ''
    if (!laterObj(f) || !laterName(f.type) || f.type === 'penmask' || f.type === FM.FX_CONTAINER) return '';
    const g = FM.fxRegistry.migrate ? FM.fxRegistry.migrate(f) : f, reg = FM.fxRegistry.get(g.type);
    return reg && typeof reg === 'object' && reg.type === g.type ? '' : f.type;
  }
  // `box` is a layer, a cue or a filter: its effects without the unknown ones, the ones that waited put back; box.fxLater holds what waits now
  function splitLater(box, max) {
    const had = Array.isArray(box.fxLater) ? box.fxLater : [], out = [], wait = [];
    box.effects.slice(0, max).forEach((f, i) => { if (laterType(f)) wait.push({ at: i, fx: f }); else out.push(f); });
    const back = [];
    had.slice(0, LATER_FX).forEach(w => {
      if (!laterObj(w) || !laterObj(w.fx) || typeof w.fx.type !== 'string') return;
      const at = Number.isInteger(w.at) && w.at >= 0 && w.at <= max ? w.at : max;
      if (laterType(w.fx)) wait.push({ at: at, fx: w.fx }); else if (laterName(w.fx.type)) back.push({ at: at, fx: w.fx });
    });
    // its place among those still waiting before it, which are not in this list
    back.sort((a, b) => a.at - b.at).forEach(w => { out.splice(Math.min(w.at - wait.filter(x => x.at < w.at).length, out.length), 0, w.fx); });
    const keep = [];
    wait.sort((a, b) => a.at - b.at).slice(0, LATER_FX).forEach(w => { const c = laterCopy(w.fx); if (c) keep.push({ at: w.at, fx: c }); });
    if (keep.length) box.fxLater = keep; else delete box.fxLater;
    return out;
  }
  // what a project that holds some says when it opens, or ''. Effects only: a setting that waits changes a look by little and is in no list to miss
  function laterSaid(layers) {
    let n = 0;
    const count = b => {
      if (!b) return;
      if (Array.isArray(b.fxLater)) n += b.fxLater.length;
      (Array.isArray(b.effects) ? b.effects : []).forEach(f => { if (f && Array.isArray(f.fxLater)) n += f.fxLater.length; });
      (Array.isArray(b.captions) ? b.captions : []).forEach(count);
    };
    (layers || []).forEach(count);
    return n ? (n === 1 ? 'An effect in this project needs' : n + ' effects in this project need') + ' a newer version of the app. ' + (n === 1 ? 'It is' : 'They are') + ' kept, and back when you update.' : '';
  }
  // a known effect's settings this build does not know; the ones that waited and are known now go into `params`, unless it has them already
  function laterParams(f, reg, params) {
    const defs = (reg && reg.params) || [], src = laterObj(f.params) || {}, out = {};
    const had = laterObj(FM.fxRegistry.migrate ? FM.fxRegistry.migrate({ type: f.type, params: laterObj(f.later) || {} }).params : f.later) || {};   // one whose name has changed since it waited is known by its new one
    const def = k => defs.filter(pd => pd && pd.key === k)[0];
    let n = 0;
    const keep = (k, v) => { if (hasOwn(out, k) || n >= LATER_KEYS || !laterName(k)) return; const c = laterCopy(v); if (c !== undefined) { out[k] = c; n++; } };
    Object.keys(src).forEach(k => { if (!def(k)) keep(k, src[k]); });
    Object.keys(had).forEach(k => {
      const pd = def(k);
      if (!pd) { keep(k, had[k]); return; }
      if (hasOwn(params, k)) return;
      const r = safeFxParam(pd, had[k]);
      if (r.keep) params[k] = r.value;
    });
    return n ? out : null;
  }
  function sanitizeEffects(l) {
    const seenMarkers = new Set();   // one marker per mask (queue 560)
    /* MOTION BLUR (OBJECT): FLAG → EFFECT (queue 335). It used to be `layer.motionBlur`, layer state
     * rather than a stack entry, which is why it could never go inside a Filter. Every project he has
     * already made carries the flag, and there is NO scene versioning and no other load-time layer
     * normalisation in this app — so if nothing converts it, his existing work silently loses its motion
     * blur. Silently is the operative word: nothing throws, no test goes red, the picture just stops
     * smearing.
     * This is the FIRST statement in the function on purpose. Below are two early returns
     * (`l.effects == null`, and the registry not being loaded), and a layer carrying the flag with no
     * effects array is the commonest legacy shape there is — hooked underneath them, the migration would
     * die on exactly the layer it exists for.
     * It sits here rather than at the call sites because this one function is reached from all three
     * routes in: project load, import, and history.restore.
     * UNSHIFT, never push. The dispatch that read this flag is at the BASE of the post-fx recursion, so
     * the blur has always composited INNERMOST; appending it would put it outermost and quietly change
     * the picture on every project that has both an effect and the blur.
     * Cameras are skipped: `cam.motionBlur` is a different feature with its own renderer (camBlurSlices)
     * and a camera cannot hold an effect at all. */
    if (l && l.type !== 'camera' && l.motionBlur && typeof l.motionBlur === 'object' && l.motionBlur.enabled) {
      const mb = l.motionBlur;
      if (!Array.isArray(l.effects)) l.effects = [];
      if (!l.effects.some(e => e && e.type === 'objectblur')) {
        // Both params written explicitly — sanitizeEffects keeps only params that are PRESENT, so an
        // empty object would render at the kernel's fallbacks and silently reset everyone's settings.
        /* ⚠️ 12, and it was 4 — a stale clamp on a number that had moved twice under it. The comment
           said "ceiling matches the renderer (queue 379)" and stopped being true at queue 540, which
           raised the renderer to 12. Nothing caught it because a migration that quietly lowers a value
           still produces a working project. Found 1 Sep alongside queue 695. */
        const sh = typeof mb.shutter === 'number' && isFinite(mb.shutter) ? Math.max(0, Math.min(12, mb.shutter)) : 0.5;
        const sa = typeof mb.samples === 'number' && isFinite(mb.samples) ? Math.max(2, Math.min(48, Math.round(mb.samples))) : 8;   // queue 759: the registry allows 48
        l.effects.unshift({ type: 'objectblur', enabled: true, params: { shutter: sh, samples: sa } });
      }
      delete l.motionBlur;   // converted — leaving it would render the blur twice
    }
    /* PER-CUE STACKS GO THROUGH THE SAME GATE (queue 151). A caption cue can carry its own effects
     * array now, and it arrives from exactly the same places layer.effects does — an imported project
     * file, an autosave written by an older build, a hand-edited JSON. This function's own note calls
     * layer.effects "the sub-structure with the weakest validation on the way in"; a second one that
     * skipped the check entirely would simply be weaker still. Recursion is one level and cannot loop:
     * a cue is a plain object with no captions of its own. */
    if (Array.isArray(l.captions)) {
      /* 1176 leftover: a stored word start reaches as far as a time on its clip can, clipTimeBound (bughunt7 #3 says why), the
         bound a key time has. It was 3600, the project's: a word start is seconds from its cue's real start, and a caption track
         is not held to the project (up to FM.LIMITS.duration long), so on a cue over an hour long one Undo of anything dropped
         every stored word start and the cue fell back to the shared-out times; the undo autosaved that and redo could not
         bring it back. Still finite, never negative, still bounded: a list holding anything past the bound is dropped whole. */
      const WB = clipTimeBound();
      /* #1106: a cue without times is no cue: the timeline writes each one's start on every redraw, and one without stopped the whole timeline */
      const timed = c => c && typeof c === 'object' && isFinite(parseFloat(c.start)) && isFinite(parseFloat(c.end));
      if (!l.captions.every(timed)) l.captions = l.captions.filter(timed);
      l.captions.forEach(c => {
        ['start', 'end'].forEach(k => { if (typeof c[k] !== 'number') c[k] = parseFloat(c[k]); });
        /* #966 B9: a cue's stored word starts (Word Highlight, FM.captions.bakeWords) — plain numbers or nothing. A list of
           finite seconds is KEPT as it is (the renderer itself ignores one that does not fit the words); any other shape is
           dropped whole, never repaired, so the cue falls back to the shared-out times. */
        if (c.words != null && !(Array.isArray(c.words) && c.words.length <= 5000 && c.words.every(v => typeof v === 'number' && isFinite(v) && v >= 0 && v <= WB))) delete c.words;
        if (c.effects == null && c.fxLater == null) return;
        sanitizeEffects(c);
      });
    }
    if (l.effects != null && !Array.isArray(l.effects)) delete l.effects;
    if (l.fxLater != null && l.effects == null) l.effects = [];   // #1357: what waits has a stack to come back to
    if (l.effects == null) return;
    if (!FM.fxRegistry || typeof FM.fxRegistry.get !== 'function') return;   // no whitelist → touch nothing
    const sane = (f, depth) => {
      if (!f || typeof f !== 'object' || typeof f.type !== 'string') return null;
      /* A RENAMED EFFECT OR PARAMETER (PL1): an old save is read under today's names BEFORE the unknown-name checks below drop it
         (FM.fxAliases in fx-registry.js; an empty table returns the same object). */
      if (FM.fxRegistry.migrate) f = FM.fxRegistry.migrate(f);
      // A filter container (queue 113) is a normal effect that happens to carry children. Recognised
      // by SHAPE here rather than by registry lookup, because the type is not registered until step 5
      // and this has to hold the structure together before then.
      const container = f.type === FM.FX_CONTAINER && Array.isArray(f.effects);
      // Nesting is capped at 1, and capped HERE as well as in the add path — the add path only governs
      // what this build creates, and a hand-edited or older file is exactly the input this function
      // exists for. Two levels would cost 2^depth full rasterisations, each holding a comp-sized plate
      // pair (~16.6MB at 1080x1920), against depth counters in the compositor that are not capped.
      if (container && depth > 0) return null;
      /* A MASK MARKER (queue 560) is `{ type: 'penmask', maskId }` and nothing else: no params, no enabled — the
         mask's own eye owns that. Kept only when its mask exists on this layer and no earlier marker already
         claims it; never inside a Filter container, whose two plates would each apply it. Everything else
         about it is rebuilt from scratch, so a UI flag or a stray field can never reach a saved project. */
      if (f.type === 'penmask') {
        if (depth > 0) return null;
        const id = (typeof f.maskId === 'string' && f.maskId && f.maskId.length <= 64) ? f.maskId : '';
        if (!id || !Array.isArray(l.masks) || !l.masks.some(m => m && m.id === id) || seenMarkers.has(id)) return null;
        seenMarkers.add(id);
        /* …and its uid, like every other entry in this array (queue 921 S0). A marker is an element of
           `effects`, which collab keys BY uid — strip it here and the host's sanitize-on-clone would emit
           a fix removing the uid that stampIds then re-adds, on every single diff. */
        return keepUid(f, { type: 'penmask', maskId: id });
      }

      const reg = FM.fxRegistry.get(f.type);
      // The round-trip IS the own-property guarantee: a get() that walked the prototype chain returns
      // something whose own .type cannot match what was asked for.
      if (!container && (!reg || typeof reg !== 'object' || reg.type !== f.type)) return null;
      const src = (f.params && typeof f.params === 'object') ? f.params : {};
      const params = {};
      ((reg && reg.params) || []).forEach(pd => {
        if (!pd || typeof pd.key !== 'string') return;
        if (!hasOwn(src, pd.key)) return;                                    // absent stays absent
        const r = safeFxParam(pd, src[pd.key]);
        if (r.keep) params[pd.key] = r.value;
      });
      // enabled: absence stays ON — matches makeInstance and the engine's own `e.enabled === false` test.
      // Transient UI state (fx._expanded) is dropped by the rebuild, which is what the leading
      // underscore means everywhere else in this file.
      const later = laterParams(f, reg, params);   // #1357
      const out = keepUid(f, { type: f.type, enabled: f.enabled !== false, params: params });
      if (later) out.later = later;
      if (f.sm === 1) out.sm = 1;   // Simple mode P1: "added in Simple" (§8.5c) — kept only as exactly 1, top level and children alike
      if (container) {
        const box = { effects: f.effects, fxLater: f.fxLater };
        out.effects = splitLater(box, FX_CHILD_MAX).slice(0, FX_CHILD_MAX).map(c => sane(c, depth + 1)).filter(Boolean);
        if (box.fxLater) out.fxLater = box.fxLater;
        // A library filter's own name. String-only and length-capped — it reaches the inspector row as
        // textContent so it cannot carry markup, but an unbounded one would still wreck the row.
        if (typeof f.name === 'string' && f.name && f.name.length <= 64) out.name = f.name;
        /* …and WHICH filter it is (queue 986, hunt C9). filters.js has stamped `fid` on every filter since queue 812 so the
           row's ⋯ can star it, and this whitelist never learned the field: one save and reopen and it was gone. A library
           filter then fell back to matching its name; a saved filter of his own has no library name to match, so its ⋯
           lost Favourite for good. An id is a short plain word (a library id, or a saved preset's `u…`) — nothing else. */
        if (typeof f.fid === 'string' && f.fid.length <= 64 && /^[A-Za-z0-9_-]+$/.test(f.fid)) out.fid = f.fid;
      }
      // the clip menu's own Unsharp Mask (app.js improveQuality, #1209) — only exactly 1, only on that effect
      if (f.iq === 1 && f.type === 'unsharpmask') out.iq = 1;
      return out;
    };
    l.effects = splitLater(l, FX_MAX).slice(0, FX_MAX).map(f => sane(f, 0)).filter(Boolean);
  }
  /* #1297 (hunt LOW): A FILL PICTURE IS A BASE64 STILL AND NOTHING ELSE. The only one the app writes is canvas.toDataURL('image/jpeg')
     (inspector.js pickFillImage), and the check was a prefix: any text after `data:image/` was kept, so
     `data:image/png;base64,AAAA),url(` with the address of a picture on another server and `)` survived import, load, undo and the host's own sanitiser, and the Fill card
     wrote it into an unquoted CSS url(), where its `)` closes the picture and opens a second, remote one the browser fetches. Four
     still formats, base64 only, and nothing after the padding: no `)`, no quote, no space, no second scheme. */
  const FILL_IMAGE_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
  function safeFillImage(v) { return typeof v === 'string' && FILL_IMAGE_RE.test(v); }
  FM.storage._safeFillImage = safeFillImage;   // the Fill card asks it too, before it writes the picture into a style (js/inspector.js), and the compositor, before it loads one
  FM.storage._safePaint = safePaint;           // every swatch's colour is asked through it (js/inspector.js fillColorGet)
  FM.storage._safeColor = safeColor;           // …and a gradient's two, as it starts and where the Fill card writes them into a style
  /* THE VALUE-LEVEL CHECKS THAT MUST RUN ON EVERY LOAD, NOT ONLY ON IMPORT (bug hunt, 21 Aug).
   *
   * These were inside sanitizeImportedLayers, and the ordinary project load runs only sanitizeEffects —
   * the load path says so itself: "anything an import once let through has been autosaved back into
   * localStorage and comes in unchecked here forever after." Measured (tests/_fillurl.html): a shape
   * whose `fillImage` is `https://example.invalid/beacon.png` SURVIVES a save and a reopen, and
   * js/compositor.js does `rec.img.src = layer.fillImage` — so drawing the project fetches it. A
   * zero-click beacon / LAN probe out of an app whose whole promise is that nothing leaves the device.
   * The same run showed `fillGradient.angle` coming back as the string "99999" and `type` as
   * "url(http://evil)", both of which are interpolated raw into a CSS gradient string.
   *
   * Split out rather than copied, so the import and the load cannot drift into two different ideas of
   * what is safe. Only the CHEAP value checks are here: audioFx, masks and behaviours stay
   * import-only, because rewriting those across his existing projects is the much larger change the
   * load path's comment already declines, and it is logged rather than smuggled in. */
  function sanitizeUnsafeValues(l) {
    if (!l) return;
    // Every route through this cheap sanitizer (project load, file/template import, history and
    // collaboration) needs a drawable transform. A missing/null/array value otherwise reaches
    // animatedProps and makes the timeline and later project opens throw before Home appears.
    const tr = l.transform;
    if (!tr || typeof tr !== 'object' || Array.isArray(tr) ||
        (Object.getPrototypeOf(tr) !== Object.prototype && Object.getPrototypeOf(tr) !== null)) {
      l.transform = FM.makeLayer(typeof l.type === 'string' && l.type ? l.type : 'shape').transform;
    }
    if (l.fillImage != null && !safeFillImage(l.fillImage)) delete l.fillImage;   // #1297: the strict test above, not a prefix
    if (l.labelColor != null && !safeColor(l.labelColor)) delete l.labelColor;   // → transparent stripe
    if (l.clipColor != null && !safeColor(l.clipColor)) delete l.clipColor;      // → default clip colour
    boundPaint(l, 'fill'); boundPaint(l, 'color');                               // #1297: see safePaint
    if (l.clipColorSet != null) l.clipColorSet = !!l.clipColorSet;               // deliberate-choice flag: boolean only
    const gradient = l.fillGradient;
    if (!gradient || typeof gradient !== 'object' || Array.isArray(gradient) ||
        (Object.getPrototypeOf(gradient) !== Object.prototype && Object.getPrototypeOf(gradient) !== null)) delete l.fillGradient;
    if (l.fillGradient) {
      if (l.fillGradient.c0 != null && !safeColor(l.fillGradient.c0)) l.fillGradient.c0 = '#3a7bd5';
      if (l.fillGradient.c1 != null && !safeColor(l.fillGradient.c1)) l.fillGradient.c1 = '#0a0c10';
      // angle + type are interpolated raw into a CSS gradient string (inspector fill preview) — a
      // crafted angle could close the gradient and inject url(http://…): coerce to a number / whitelist.
      l.fillGradient.angle = Math.max(0, Math.min(360, +l.fillGradient.angle || 0));
      if (['linear', 'radial', 'angular'].indexOf(l.fillGradient.type) < 0) l.fillGradient.type = 'linear';
    }
    boundLayerSizes(l);   // #1298: its text and the size it is drawn at
    sanitizeSmLayer(l);   // Simple mode P1: runs wherever this does — load, import, undo restore, the collab clone, export
  }
  FM.storage_sanitizeUnsafeValues = sanitizeUnsafeValues;   // seam: the suite drives the real function

  /* ═══ THE SIMPLE EDITOR'S KEYS (Simple mode Phase 1, DESIGN.md §2.2–§2.3) ═══════════════════════════════════════
   * `layer.sm` and `project.sm` are the only things the Simple editor stores, plus four plain layer fields. Each rule
   * below is a past failure: whitelist drift dropped fields four times, so UNKNOWN plain sub-keys are KEPT (a newer
   * build's `sm.row` survives this one); a sanitiser that consulted media records gave different answers on the owner
   * and on a guest with no media, so this reads DOCUMENT FIELDS ONLY; and the output is canonical — sanitising a valid
   * document changes nothing, byte for byte, or every redo and every host fix op would rewrite it. Key order is left
   * as it came: only invalid keys are removed, so a second pass finds nothing to do.
   * "Plain" is defined, not guessed: null, a boolean, a finite number, a string up to 200 characters, or an array /
   * object of those, at most 3 deep, at most 24 keys per object, at most 2 KB serialised. Anything else is dropped
   * WHOLE, never truncated. */
  /* #1243 S10: `whole` (an effect over the whole video, kept there by FM.spine.fitProjectLayers) is true-only like `stay`. Before it was
     listed, a non-true `whole` was kept as a plain unknown key; no build ever wrote one, so a valid document sanitises as before. Its span,
     `wholeStart` / `wholeEnd`, is a finite time from 0 like `tailEnd`, and both go when `whole` does (sanitizeSmLayer below). */
  /* #1243 S12: `look` (the project's Look layer, kept over the whole video by FM.spine.fitProjectLayers' case 4) is true-only too. Before it
     was listed a non-true `look` was kept as a plain unknown key; no build ever wrote one, so a valid document sanitises as before. */
  const SM_FLAGS = ['main', 'stay', 'tail', 'twin', 'muteByMode', 'unit', 'whole', 'look'];
  function smPlain(v, depth) {
    if (v === null || typeof v === 'boolean') return true;
    if (typeof v === 'number') return isFinite(v);
    if (typeof v === 'string') return v.length <= 200;
    if (typeof v !== 'object' || depth >= 3) return false;
    const ks = Object.keys(v);
    if (ks.length > 24) return false;
    if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype) return false;
    for (let i = 0; i < ks.length; i++) {
      if (!Array.isArray(v) && (ks[i].charAt(0) === '_' || ks[i] in Object.prototype)) return false;
      if (!smPlain(v[ks[i]], depth + 1)) return false;
    }
    return true;
  }
  function smKeepUnknown(o, k) {
    if (k.charAt(0) === '_' || k in Object.prototype) return false;
    const v = o[k];
    if (!smPlain(v, 0)) return false;
    try { return JSON.stringify(v).length <= 2048; } catch (e) { return false; }
  }
  function isPlainObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype; }
  function sanitizeSmLayer(l) {
    if (!l || typeof l !== 'object') return;
    // the plain helper fields (§2.2): native size and the mediaRev it describes, and the pick a clip came from
    ['srcW', 'srcH'].forEach(k => { if (k in l && !(typeof l[k] === 'number' && l[k] > 0 && l[k] <= 16384)) delete l[k]; });
    if ('srcRev' in l && !(Number.isInteger(l.srcRev) && l.srcRev >= 0)) delete l.srcRev;
    if ('taken' in l && !(typeof l.taken === 'number' && isFinite(l.taken) && l.taken >= 0 && l.taken <= 8.64e15)) delete l.taken;   // 2.4b (§2.2): the capture date Sort by date taken reads, ms since epoch; a plain layer field, not under sm
    if ('pick' in l) {
      const p = l.pick;
      const ok = isPlainObj(p) && typeof p.b === 'string' && p.b.length > 0 && p.b.length <= 32 && Number.isInteger(p.i) && p.i >= 0 && p.i <= 9999;
      if (!ok) delete l.pick;
      else if (Object.keys(p).length !== 2) l.pick = { b: p.b, i: p.i };
    }
    /* 2.7 (§12.1, #1122): the transition into this clip, { type, d }, set only by Simple. A known type and a length of 0.1 to 3 s, on a
       picture layer (never an adjustment, a camera, a group or a sound); anything else goes, and extra keys are dropped. A layer
       without `trIn` (every Full-made one) is untouched. */
    if ('trIn' in l) {
      const tq = l.trIn, ok = isPlainObj(tq) && (FM.TR_TYPES || ['crossfade', 'dipblack', 'dipwhite']).indexOf(tq.type) >= 0 && typeof tq.d === 'number' && isFinite(tq.d) && tq.d >= 0.1 && tq.d <= 3
        && (l.type === 'video' || l.type === 'image' || l.type === 'shape') && l.audioOnly !== true;
      if (!ok) delete l.trIn;
      else if (Object.keys(tq).length !== 2) l.trIn = { type: tq.type, d: tq.d };
    }
    if (!('sm' in l)) return;
    const sm = l.sm;
    if (!isPlainObj(sm)) { delete l.sm; return; }
    Object.keys(sm).forEach(k => {
      if (SM_FLAGS.indexOf(k) >= 0) { if (sm[k] !== true) delete sm[k]; }
      else if (k === 'tailEnd') { if (!(typeof sm.tailEnd === 'number' && isFinite(sm.tailEnd) && sm.tailEnd >= 0)) delete sm.tailEnd; }
      else if (k === 'wholeStart' || k === 'wholeEnd') { /* #1243 S10 review: the span `whole` was fitted to, a time like tailEnd */ if (!(typeof sm[k] === 'number' && isFinite(sm[k]) && sm[k] >= 0)) delete sm[k]; }
      else if (!smKeepUnknown(sm, k)) delete sm[k];
    });
    // sm.main only on a member layer that DRAWS A PICTURE: never on audio-only, a caption track or a group (§2.3)
    if (sm.main && (l.audioOnly === true || l.type === 'group' || (l.type === 'text' && Array.isArray(l.captions)))) delete sm.main;
    if (sm.main) { delete sm.stay; delete sm.tail; delete sm.tailEnd; delete sm.whole; }   // main wins; a main clip is never a tail item, nor a whole-video effect
    if (sm.tail && !sm.stay) sm.stay = true;                            // tail implies stay
    /* #1243 S10 review (F2): whole goes with Stay put (an older build's Follow clip deletes stay and keeps whole as an unknown key), and its
       span goes with it. No build writes either alone, so a valid document sanitises as before. */
    if (sm.whole && !sm.stay) delete sm.whole;
    if (!sm.whole) { delete sm.wholeStart; delete sm.wholeEnd; }
    if (!Object.keys(sm).length) delete l.sm;
  }
  function sanitizeSmProject(p) {
    if (!p || !('sm' in p)) return;
    const sm = p.sm;
    if (!isPlainObj(sm)) { delete p.sm; return; }
    Object.keys(sm).forEach(k => {
      const v = sm[k];
      if (k === 'v') {                         // clamped to [1, 1000] and NEVER to SM_V: the newer-file guard reads it (§2.3)
        if (typeof v !== 'number' || !isFinite(v)) delete sm.v;
        else { const n = Math.max(1, Math.min(1000, Math.round(v))); if (n !== v) sm.v = n; }
      }
      else if (k === 'adopted' || k === 'muteClips' || k === 'unlinked') { if (v !== true) delete sm[k]; }   // unlinked: #1243 S34 A, links off
      else if (k === 'home') { if (!(typeof v === 'string' && v.length <= 32)) delete sm.home; }   // any string: an older build must not erase a newer value
      else if (k === 'mrev') { if (!(Number.isInteger(v) && v >= 0)) delete sm.mrev; }
      else if (!smKeepUnknown(sm, k)) delete sm[k];
    });
    if (!Object.keys(sm).length) delete p.sm;
  }
  FM.storage._sanitizeSm = sanitizeSmLayer;          // suite seams: the real rules, not a copy
  FM.storage._sanitizeSmProject = sanitizeSmProject;

  /* A LAYER'S TIMING MUST BE A NUMBER (queue 467, found by a bug hunt).
   * The project's own width/height/fps/duration have been clamped since the OOM-brick fix above, but the
   * LAYER's start and duration never were — an asymmetry, not a decision. Measured: a file carrying
   * `"duration": "abc"`, `null` or `{}` imports with that value intact, and since every timeline and
   * compositor read is `start + duration`, the arithmetic goes to NaN. The clip then silently never
   * renders and the whole project reports itself as 0 seconds long. No crash, no message — the project
   * just looks empty, which is the worst way for a file to fail.
   * It matters more from here on: sharing project and template files with other people is something Ezra
   * has asked for (queue 427), and that turns "a file I made" into "a file someone sent me".
   * ⚠️ speed and volume are KEYFRAMABLE, so they arrive as {kf:[…]} objects on perfectly good projects.
   * Coercing those to numbers would silently delete real animation — a far worse bug than the one being
   * fixed — so an animated value is left alone and only a non-finite PLAIN value is repaired. */
  function num(v, lo, hi, dflt) {
    // MISSING is not the same as OUT OF RANGE, and conflating them was wrong in the first draft:
    // `+null` is 0, which is finite, so a null duration clamped to the 0.05 floor and imported as a
    // 20-millisecond sliver of a clip instead of falling back to a sane length. Absent means absent.
    if (v === null || v === undefined || v === '') return dflt;
    v = +v;
    return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;
  }
  /* bughunt7 #3: HOW FAR A TIME ON A CLIP CAN REACH, for the sanitisers history.restore runs on every undo and redo. A clip's
     start and its effect, audio-effect and mask key times are PROJECT seconds, and a clip is not held to the project: it may be
     FM.LIMITS.duration long (the longest project at 1 %, hunt5 later A), start before 0 by nearly that much (the timeline floors
     a drag at -(duration - 0.1)) and end that far past a start inside the 3600 s project, so ±(3600 + FM.LIMITS.duration) holds
     every time such a clip can carry. They were ±3600, the PROJECT's bound (clampProjectDims): a 60 s clip slowed to 1 % moves an
     effect key at 50 s to 5000 s, and one Undo put it at 3600 (36 s once back at 1x, while its transform keys, never capped,
     came back to 50 s); a clip over an hour long dragged to start at -4000 s was moved 400 s by the next Undo. A trimStart is
     SOURCE seconds, and was held to 3600: a 90-minute recording at 2x split at 35:00 has a tail starting 4200 s in, and one Undo
     moved it 600 s back. The most source a clip the sanitiser keeps can reach is its longest length at the fastest speed,
     FM.LIMITS.duration × FM.LIMITS.speed[1]. Read at the call, so a widened FM.LIMITS moves these with it. Still finite and
     still bounded: NaN and a word are repaired, an absurd number is brought into range. */
  function clipTimeBound() { return 3600 + FM.LIMITS.duration; }
  function sourceTimeBound() { return FM.LIMITS.duration * FM.LIMITS.speed[1]; }
  function sanitizeTiming(l) {
    if (!l) return;
    /* ⚠️ THE FLOOR IS -3600, NOT 0, AND THAT IS A DATA-LOSS FIX (queue 680).
     * A NEGATIVE START IS A DELIBERATE, SUPPORTED STATE. js/timeline.js floors a clip drag at
     * `-(duration - 0.1)` under the comment "[the reference app]: a clip can be dragged PAST 0 into negative start — it
     * keeps going", the move-to-playhead path repeats that floor, and the suite itself builds a
     * `start: -2` scene as valid input. Clamping it to 0 here did not repair corruption; it destroyed
     * something he had deliberately done.
     * AND UNDO IS WHERE IT BIT. `history.restore()` runs this sanitiser over EVERY layer of the restored
     * snapshot — so one undo of an unrelated edit dragged every past-zero clip in the project forward
     * to 0. Redo could not bring it back (redo sanitises identically) and undo autosaves on the next
     * line, so the wrong position reached disk immediately. The ordinary project load does NOT run
     * this, which is why the value survived reloads and died only on undo, duplicate or import.
     * ⚠️ WHY NO TEST CAUGHT IT: the only test feeding a negative start uses -1e999, which is -Infinity
     * and returns via the non-finite branch above without ever reaching the clamp. That test pins
     * "must be finite" and passes identically with or without this floor.
     * The protection that mattered is kept: still finite, still bounded, just bounded symmetrically.
     * bughunt7 #3 (N1): bounded by clipTimeBound above, not 3600 — a clip longer than an hour can be dragged further back than that. */
    l.start = num(l.start, -clipTimeBound(), clipTimeBound(), 0);
    /* hunt5 later A: the ceiling is FM.LIMITS.duration (js/scene.js), the longest clip the Speed card makes: the longest project
       at 1 %. It was 3600, and the clip speed setter has no ceiling, so a 60 s clip slowed to 1 % (6000 s) came back from one Undo of
       anything 3600 s long at 1 %: 24 s of its footage gone, autosaved, and redo could not bring it back. NaN, a word, a negative
       or an absurd length is still repaired or brought into range. */
    l.duration = num(l.duration, 0.05, FM.LIMITS.duration, 1);       // 0 would be a clip that cannot be selected or seen
    // …and the THREE that may legitimately be animated: repair a broken plain value, never touch a keyframed one.
    /* trimStart joined them in queue 718 (hunt HIGH #1). It is keyframable on an open path — the Draw-from — and
       this line had no guard: `+{kf:[…]}` is NaN, so the whole animation became a plain 0. history.restore() runs
       this over every layer, so ONE UNDO OF ANYTHING left the drawing fully revealed, redo could not bring it back
       (it sanitises identically) and the next autosave wrote the loss to disk. Queue 680, one line down.
       bughunt7 #3: a plain one is finite and at least 0, up to sourceTimeBound above (source seconds, not the project's 3600). */
    if (l.trimStart != null && !(FM.isAnimated && FM.isAnimated(l.trimStart))) l.trimStart = num(l.trimStart, 0, sourceTimeBound(), 0);
    /* bughunt5 #1: SPEED AND VOLUME ARE CLAMPED TO WHAT THE PANELS OFFER, read from FM.LIMITS (js/scene.js), which the Speed
       and Volume cards read too. These two lines held a plain speed to 0.05..100 and a plain volume to 0..4 while the cards
       offer 0.01..1000 and 0..10, so one undo of anything (restore runs this over every layer) cut a 200x time-lapse to 100x, a
       2 % slow motion to 5 % and a song at 600 % to 400 %; the undo autosaved it and redo, which sanitises the same way, could
       not bring it back. Importing a project file, a template or an element did the same. The same class as queue 680 and 718
       above. Non-finite is still repaired to 1, and anything outside the panels' range is still brought into it. */
    const SPD = FM.LIMITS.speed, VOL = FM.LIMITS.volume;
    if (l.speed != null && !(FM.isAnimated && FM.isAnimated(l.speed))) l.speed = num(l.speed, SPD[0], SPD[1], 1);
    if (l.volume != null && !(FM.isAnimated && FM.isAnimated(l.volume))) l.volume = num(l.volume, VOL[0], VOL[1], 1);
  }
  FM.storage._sanitizeTiming = sanitizeTiming;   // seam: the suite drives the real function

  /* KEYFRAMES FROM A FILE (queue 468, found by a bug hunt).
   * `FM.evalProp` assumes a keyframe list is sorted by time and that every entry HAS a value. Both are
   * true of anything this app writes — `toggleProp` inserts in order and substitutes 0 for a missing
   * fallback, and all 199 visual effects plus all 60 audio params carry a default, so the app cannot
   * produce either shape. A FILE can. Measured:
   *   · **unsorted** keyframes make `evalProp` return the FIRST entry's value at every time — the whole
   *     animation silently collapses to a constant. This is the worse of the two: the movement is simply
   *     gone, with nothing to see or undo.
   *   · a keyframe whose `v` is `null` (perfectly legal JSON) evaluates to NaN at exactly its own time,
   *     which puts the layer somewhere it should not be rather than crashing — wrong, quietly.
   * WHY A GENERIC WALK rather than a list of properties. Animated props are scattered — transform
   * channels, speed, volume, per-effect params, per-audio-effect params, text colour — and a hand-kept
   * list is a second source of truth that goes stale the moment anything new becomes keyframable. That is
   * the exact bug shape this codebase keeps paying for. Anything shaped `{kf:[…]}` is repaired, wherever
   * it lives, so a future animatable property is covered without anyone remembering.
   * ⚠️ A STRING VALUE IS LEGAL and must survive: colour keyframes lerp '#rrggbb' channel-wise. Only a
   * MISSING value is dropped. */
  function sanitizeKeyframes(node, depth) {
    if (!node || typeof node !== 'object' || (depth || 0) > 8) return;
    if (Array.isArray(node.kf)) {
      const kept = node.kf.filter(function (f) {
        return f && typeof f === 'object' && isFinite(+f.t) && f.v !== null && f.v !== undefined;
      });
      // Sorted by time, because evalProp walks the list in order and a file need not be.
      kept.sort(function (a, b) { return (+a.t) - (+b.t); });
      kept.forEach(function (f) { f.t = +f.t; });
      if (!kept.length) delete node.kf;              // no usable keyframes → not an animation at all
      else node.kf = kept;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const v = node[keys[i]];
      if (v && typeof v === 'object') {
        if (Array.isArray(v)) { for (let j = 0; j < v.length; j++) sanitizeKeyframes(v[j], (depth || 0) + 1); }
        else sanitizeKeyframes(v, (depth || 0) + 1);
      }
    }
  }
  FM.storage._sanitizeKeyframes = sanitizeKeyframes;   // seam: the suite drives the real function

  /* #1298 (hunt LOW, hardening): A LAYER'S TEXT AND ITS DRAWN SIZE ARE BOUNDED ON THE WAY IN. A live session's host refuses a string
     over 200 000 characters (C.LIMITS.STRING_LEAF), but nothing bounded a file, a template, an undo snapshot or a room copy: a text of
     any length, a font size of 1e9 (the compositor builds a font string and measures it) or a shape box of 1e12 came in as it was.
     Text is a string of at most TEXT_MAX characters, cut rather than dropped; fontSize 1 to the widest canvas (DIM_MAX: the text editor's
     Size ends at the canvas's own short side, #1331, and a bound under that took an honest size away at the next Undo); shapeW and shapeH
     1 to 32768. A number held as a numeric string is read as that number, as the timing checks above read theirs; anything else that is
     not a number or a string goes, and the app draws its own default.
     None of the four can change over time: every reader takes the value as it stands, so a list of keys drew no text at all, and carried any
     amount of it. A list is read as its first usable value.
     Runs wherever sanitizeUnsafeValues does (the load of a project and its export too, which had no bound of their own). */
  const TEXT_MAX = 200000;
  function fitText(v) {
    if (typeof v === 'number' && isFinite(v)) return String(v);   // a text that is a number in the file is that number, as it is the other way round below
    return typeof v === 'string' ? (v.length > TEXT_MAX ? v.slice(0, TEXT_MAX) : v) : undefined;
  }
  function fitNumber(v, lo, hi) {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() ? Number(v) : NaN);
    return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : undefined;
  }
  function boundLeaf(l, k, fit) {
    if (!hasOwn(l, k)) return;
    const v = l[k];
    const first = v && Array.isArray(v.kf) ? v.kf.find(f => f && typeof f === 'object' && fit(f.v) !== undefined) : null;
    const w = fit(first ? first.v : v);
    if (w === undefined) delete l[k];
    else if (w !== v) l[k] = w;
  }
  function boundLayerSizes(l) {
    if (!l || typeof l !== 'object') return;
    boundLeaf(l, 'text', fitText);
    boundLeaf(l, 'fontSize', v => fitNumber(v, 1, DIM_MAX));
    boundLeaf(l, 'shapeW', v => fitNumber(v, 1, 32768));
    boundLeaf(l, 'shapeH', v => fitNumber(v, 1, 32768));
  }

  FM.storage._boundLayerSizes = boundLayerSizes;   // #1298: seam, the suite drives the real function

  function sanitizeImportedLayers(layers) {
    (layers || []).forEach(l => {
      if (!l) return;
      sanitizeKeyframes(l, 0);   // first (#1372): a speed whose keys were all broken was judged as a ramp, then emptied, and became 1 only on the next look
      sanitizeMasks(l);
      sanitizeAudioFx(l);
      sanitizeTrimRepeater(l);
      sanitizeBehaviors(l);
      sanitizeEffects(l);   // after the masks — queue 560
      sanitizeCamera(l);
      sanitizeUnsafeValues(l);
      sanitizeTiming(l);
    });
  }
  function hasInvalidLayerEntries(layers) {
    return layers.some(l => !l || typeof l !== 'object' || Array.isArray(l));
  }
  function hasUnsafeSceneNesting(project, layers) {
    const pending = [[project, 0, false], [layers, 0, false]], active = new WeakSet();
    while (pending.length) {
      const [node, depth, leaving] = pending.pop();
      if (!node || typeof node !== 'object') continue;
      if (leaving) { active.delete(node); continue; }
      if (depth > 64 || active.has(node)) return true;
      active.add(node);
      pending.push([node, depth, true]);
      for (const key of Object.keys(node)) {
        const child = node[key];
        if (child && typeof child === 'object') pending.push([child, depth + 1, false]);
      }
    }
    return false;
  }
  // Exposed for the suite: the byte-identity contract is asserted against the REAL function, not a
  // re-implementation of it in the test (which would only ever agree with itself).
  FM.storage._sanitizeEffects = sanitizeEffects;
  FM.storage._sanitizeLayers = sanitizeImportedLayers;   // read by the suite, and by history.restore
  /* Simple mode P1 (DESIGN.md §5.2 media state): is this project's media still being read back from the device? While
     it is, a clip with no record is 'arriving' (drawn in place, never classified as sound), not 'missing'. */
  FM.storage.hydrating = function () { return !!_hydrating; };
  /* bughunt3 #2: …and the run itself, so an export can wait for the clips Home let go of (js/exporter.js mediaBack). null when
     nothing is being read back. The same promise every caller shares, cleared by the run's own settle handler. */
  FM.storage.hydrateRun = function () { return _hydrating; };
  FM.storage._reIdLayers = reIdLayers;
  /* queue 921 S2: the host runs the project clamp on a CLONE as one of its three invariants (§7.1 step
     8), and until now it could not reach this one — so S1's suite carried a hand-written copy of the
     arithmetic above, which is two sources of truth for one rule and exactly the shape the whitelist-
     drift memory note is about. The bridge uses this; the suite now compares against it. */
  FM.storage._clampProjectDims = clampProjectDims;
  FM.storage._sanitizeProjectFields = sanitizeProjectFields;
  /* ═══ THE `collab:` CORNER OF INDEXEDDB (queue 921 S2, spec §12.4) ═════════════════════════════
   * Checkpoints, a guest's persisted base and (in S4) media parts all live in the media store under
   * `collab:` keys — which `pruneOrphans` was already taught to skip in S0. Three one-line wrappers,
   * rather than a second `openDB()` inside the collab modules: the database name, the store name and
   * the quota handling are this file's business, and a second copy of them is a second thing to keep
   * in step with a schema bump.
   * ⚠️ The key prefix is enforced here, not trusted. Anything outside `collab:` would be a media
   * record, and a collab module writing one would be invisible to every rule that owns them. */
  function collabKey(k) {
    if (typeof k !== 'string' || k.indexOf('collab:') !== 0) throw new Error('collab storage keys must start with "collab:", got ' + k);
    return k;
  }
  FM.storage.collabPut = async function (key, val) {
    try { const db = await openDB(); const ok = await idbPut(db, collabKey(key), val); db.close(); return ok; } catch (e) { return false; }
  };
  FM.storage.collabGet = async function (key) {
    try { const db = await openDB(); const v = await idbGet(db, collabKey(key)); db.close(); return v === undefined ? null : v; } catch (e) { return null; }
  };
  FM.storage.collabDel = async function (key) {
    try { const db = await openDB(); await idbDel(db, collabKey(key)); db.close(); return true; } catch (e) { return false; }
  };
  /* The fourth seam, added with the first writer that has to TRIM (queue 921 S3): §12.4 keeps 10
     checkpoints per project, and "keep 10" needs to know what is already there. Sorted, so a caller can
     take the oldest without re-deriving the timestamp out of the key. */
  FM.storage.collabKeys = async function (prefix) {
    const p = collabKey(prefix);
    try {
      const db = await openDB(); const ks = await idbKeys(db); db.close();
      return ks.filter(function (k) { return typeof k === 'string' && k.indexOf(p) === 0; }).sort();
    } catch (e) { return []; }
  };
  FM.storage.applyScene = async function (obj, importWarnings, cameFonts, bare) {   // bare: takes the names of the clips that came without their footage, or whose footage found no room
    if (!obj || !obj.project || typeof obj.project !== 'object' || Array.isArray(obj.project) || !Array.isArray(obj.layers) || hasInvalidLayerEntries(obj.layers)) return false;
    if (obj.layers.length > 2000) return false;   // absurd layer count = malicious/corrupt — refuse rather than hang the render
    if (hasUnsafeSceneNesting(obj.project, obj.layers)) return false;
    clampProjectDims(obj.project);
    sanitizeImportedLayers(obj.layers);
    // Re-id EVERY imported layer. An exported file carries the ids of the project it came from —
    // reusing them would collide with that project in the SHARED IDB media store (the old
    // "drop stale media" loop here actively deleted the other project's blobs). Fresh ids need
    // no clearing at all; embedded media is rehydrated under the new ids below.
    const re = reIdLayers(obj.layers);
    if (FM.remapCommentPins) FM.remapCommentPins(obj.project, obj.layers, re.map);   // 2.4b: anchored comment pins follow their layers to the new ids
    /* A file exported from INSIDE an element or template workspace carries that session's pointers; imported
       later, Home would write the imported project back over the element/template (review, 2 Sep). Strip them. */
    ['ofTemplate', 'ofElement', 'returnTo'].forEach(k => { try { delete obj.project[k]; } catch (e) {} });
    FM.scene.project = obj.project;
    FM.scene.layers = re.layers;
    repairAndAnnounce(FM.scene.layers, false);   // an imported .fmotion.json is untrusted input: a cycle in it is a hang, not a render
    FM.scene.selectedId = (obj.selectedId && re.map[obj.selectedId]) || (re.layers[0] ? re.layers[0].id : null);
    FM.scene.selectedIds = (Array.isArray(obj.selectedIds) ? obj.selectedIds : []).map(id => re.map[id]).filter(Boolean);
    if (!FM.scene.selectedIds.length && FM.scene.selectedId) FM.scene.selectedIds = [FM.scene.selectedId];
    if (FM.fonts && obj.fonts) {
      let missingFonts = 0;
      try { missingFonts = await FM.fonts.applyEmbedded(obj.fonts, cameFonts); }
      catch (e) { missingFonts = 1; }
      if (missingFonts) {
        const warning = missingFonts + (missingFonts === 1 ? ' embedded font could' : ' embedded fonts could') + ' not be restored. Text may use a fallback font.';
        if (Array.isArray(importWarnings)) importWarnings.push(warning);
        else if (FM.toast) FM.toast(warning, 7000);
      }
    }
    const hydratedMediaIds = new Set();
    const unopened = new Map();   // #1189: old layer id → true when the bytes it came with are stored, though this device would not open them
    if (obj.media) {
      /* ⚠️ #1189: THE BYTES FIRST, THE DECODE SECOND, as hydratePack has done since v15.04. The file used to reach IndexedDB only
         through the save after the import, and that save writes what DECODED (planBlobWrites reads FM.media): a clip this device
         cannot open (a container Safari will not play, an unconverted HEIC, the 20 s metadata timer firing while iOS suspended a
         restore) was in neither, so Restore from a backup and Import project file threw its footage away, and the warning below
         said it was never in the file. Stored first, under the layer's new id at the revision the save would write, the layer is
         blank in this session only: the next open's hydrate tries the decode again, and Save project file and Back up read the
         stored record (exportFile, packFromProject). FM._mediaBusy holds the boot sweep and Home's release off meanwhile, as for a
         pack: until the save after this writes the document, no stored doc lists these ids. */
      const layerOf = new Map(re.layers.map(l => [l.id, l]));
      FM._mediaBusy = (FM._mediaBusy || 0) + 1;
      let db = null;
      try {
      try { db = await openDB(); } catch (e) { db = null; }
      for (const id of Object.keys(obj.media)) {
        const md = obj.media[id], nid = re.map[id];
        if (!nid || !md || (md.kind !== 'video' && md.kind !== 'image')) continue;
        try {
          const file = await dataURLToFile(md.dataURL, md.name);
          if (!file) continue;   // non-data: URL was rejected → layer loads media-less (relink via Replace media…)
          const L = layerOf.get(nid), rev = (L && L.mediaRev) || 0;
          let kept = false;
          /* #1189 review fold 1: QUIET. A refusal here is said by the sentence below for a clip that will not open, and by the
             save's own retry for one that does. A toast from here would spend that clip's one storage warning (_storeWarned) on
             a message that 'Project imported' replaces a moment later, and the save's retry would then say nothing. */
          try { kept = !!db && await idbPut(db, nid, { file: file, kind: md.kind, rev: rev }, true); } catch (e) { kept = false; }
          if (kept) _stored.set(nid, rev);   // on disk at this revision, so the save after this does not note it as on its way
          let rec = null;
          try { rec = md.kind === 'video' ? await FM.loadVideoFile(file) : await FM.loadImageFile(file); } catch (e) { rec = null; }
          if (rec) { FM.media.set(nid, rec); hydratedMediaIds.add(id); if (rec.kind === 'video' && rec.el) rec.el.addEventListener('seeked', () => { if (!FM.playing && FM.requestRender) FM.requestRender(); }); if (FM.wireVideoRepaint) FM.wireVideoRepaint(rec); }
          else unopened.set(id, kept);
        } catch (e) {
          /* a missing/corrupt embed → that layer loads media-less (relink via Replace media…). #1189 review fold 3: but a data:
             embed whose bytes could not even be read here (the fetch of a big one refused on a phone) WAS in the file, so it is
             told as a clip that could not be opened, its footage not kept here, never as no footage in this file. */
          if (!hydratedMediaIds.has(id) && !unopened.has(id) && typeof md.dataURL === 'string' && /^data:/i.test(md.dataURL)) unopened.set(id, false);
        }
      }
      } finally {
        try { if (db) db.close(); } catch (e) {}
        FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1);
      }
    }
    /* ⚠️ AND SAY WHICH LAYERS CAME BACK EMPTY (queue 888). An absent or corrupt embed
     * restores a layer that is present, correctly
     * timed, correctly keyframed and completely BLANK — and nothing anywhere said so. That silence is
     * the dangerous half: the project LOOKS like it opened fine, which is exactly what someone checks
     * before deleting the original. A video or image layer with no restored media is unambiguous, so it
     * can be named. Read from the file's own `omitted` list when it has one (written since v16.33) and
     * worked out from the layers otherwise, so files saved BEFORE this fix still get the warning. */
    let missingMediaWarning = '';
    try {
      const want = (obj.layers || []).filter(l => l && (l.type === 'video' || l.type === 'image'));
      const blank = want.filter(l => !hydratedMediaIds.has(l.id) && !unopened.has(l.id)).map(l => l.name || l.type);   // #1189: bytes that came and would not open are said below
      if (bare) bare.push(...blank);
      if (blank.length) {
        const om = obj.omitted || [];
        const absent = om.filter(o => o.missing);
        const oversized = om.filter(o => !o.missing);
        const details = [];
        if (absent.length) details.push(absent.slice(0, 2).map(o => o.layer || o.file).join(', ') +
          (absent.length > 2 ? ' and more' : '') + ' not stored when saved');
        if (oversized.length) details.push(oversized.slice(0, 2).map(o => o.file).join(', ') +
          (oversized.length > 2 ? ' and more' : '') + ' too big to embed');
        missingMediaWarning = blank.length + (blank.length === 1 ? ' layer has' : ' layers have') + ' no footage in this file' +
          (details.length ? ' (' + details.join('; ') + ')' : '') +
          ': ' + blank.slice(0, 3).join(', ') + (blank.length > 3 ? ' and more' : '') +
          '. Use Replace media… on ' + (blank.length === 1 ? 'it' : 'each') + ', or restore from a full backup.';
      }
      /* #1189: …AND A CLIP WHOSE FOOTAGE WAS IN THE FILE IS NEVER TOLD IT WAS NOT. Its bytes came with it and would not open
         here; when they were stored (above) they are kept with the project, which is what he needs to hear before he deletes
         the file. Same importWarnings / toast path, its own sentence. */
      const shut = want.filter(l => unopened.has(l.id));
      if (shut.length) {
        /* #1189 review fold 2: the clips whose bytes were stored and the ones whose bytes were NOT are named apart. The write
           above is quiet and the save never retries a clip that is not in FM.media, so this sentence is the only thing that
           can say the footage was not kept. NEUTRAL wording: it is not always a full device, IndexedDB may not have opened,
           or the embed may not have been read. */
        const names = ls => ls.slice(0, 3).map(l => l.name || l.type).join(', ') + (ls.length > 3 ? ' and more' : '');
        const clips = n => n + (n === 1 ? ' clip in this file' : ' clips in this file') + ' could not be opened on this device';
        const keptL = shut.filter(l => unopened.get(l.id) === true);
        const lostL = shut.filter(l => unopened.get(l.id) !== true);
        if (bare) bare.push(...lostL.map(l => l.name || l.type));
        const notes = [];
        if (keptL.length) notes.push(clips(keptL.length) + ', and ' + (keptL.length === 1 ? 'its' : 'their') + ' footage is kept with the project: ' + names(keptL) + '.');
        if (lostL.length) notes.push(clips(lostL.length) + ', and ' + (lostL.length === 1 ? 'its' : 'their') + ' footage could not be kept here. Keep the file: ' + names(lostL) + '.');
        missingMediaWarning += (missingMediaWarning ? ' ' : '') + notes.join(' ');
      }
    } catch (e) {}                                    // a warning must never break an import
    const missingFonts = Array.isArray(obj.omittedFonts) ? obj.omittedFonts.slice(0, 100).filter(f => f && typeof f === 'object') : [];
    const missingContentWarning = missingMediaWarning +
      (missingMediaWarning && missingFonts.length ? ' ' : '') +
      (missingFonts.length ? 'This file is also missing ' + omittedFontSummary(missingFonts) + '. Text may use a fallback font.' : '');
    if (missingContentWarning) {
      if (Array.isArray(importWarnings)) importWarnings.push(missingContentWarning);
      else if (FM.toast) FM.toast(missingContentWarning, 12000);
    }
    const waits = laterSaid(FM.scene.layers);   // #1357: a file from a newer version says the same as a project of his own does
    if (waits) { if (Array.isArray(importWarnings)) importWarnings.push(waits); else if (!missingContentWarning && FM.toast) FM.toast(waits, 8000); }

    if (FM.resizeCanvas) FM.resizeCanvas();
    if (FM.refreshAll) FM.refreshAll();
    if (FM.seekVideosToTime) FM.seekVideosToTime();
    if (FM.requestRender) FM.requestRender();
    return true;
  };

  /* ⚠️ THE OPEN PROJECT'S FILES ARE ALSO IN IndexedDB (B1, #1069, the land list's fix for 2e5e0cf0). FM.media holds
     only what has DECODED: a clip still loading, or one whose decode failed, has no entry there while its file sits
     on this device — and 2e5e0cf0's warning then told him it was "no longer stored on this device", about a file that
     is. Read the store as exportProjectFile does before naming anything as gone. */
  /* #1091: a WATCH-ONLY copy's project file is not saved (FM.collab.watchOnly) — and that is said, never skipped quietly.
     True when it was refused. */
  function watchOnlyRefusal(pid) {
    if (!(FM.collab && FM.collab.watchOnly && FM.collab.watchOnly(pid))) return false;
    if (FM.ask) {
      try { FM.ask({ title: 'Exporting is turned off', ok: 'OK', single: true, message: 'The owner of this project has turned off exporting for viewers and commenters, so its project file can’t be saved on this device. You can still watch it here.' }); } catch (e) {}
    }
    return true;
  }
  FM.storage.exportFile = async function () {
    if (watchOnlyRefusal(tabId())) return false;   // bughunt8 #2: the project this tab is saving, not the shared pointer
    let db = null;
    try {
      saveProjectFile(await serializeWith(FM.scene, async function (layerId) {
        const m = FM.media.get(layerId);
        if (m && m.file) return m;
        try { if (!db) db = await openDB(); return (await idbGetMedia(db, layerId)) || m || null; } catch (e) { return m || null; }
      }));
    } finally { try { if (db) db.close(); } catch (e) {} }
  };
  /* ═══ SAVE A PROJECT FILE FOR A PROJECT THAT IS NOT OPEN (queue 690, seventh hunt) ═════════════════════════════════
   * Home's ⋯ → Save project file… on another card used to OPEN that project, export it, and open his own again. The
   * second open is a full reload from disk, and a reload is a fresh start: his undo history gone, the playhead back at
   * 0, his selected layer let go — all for an action that only writes a backup file. And leaving the other project
   * re-took ITS card picture at time 0, so a card whose clip starts later turned into an empty background.
   * A project that is not open is already whole on this device — its document in localStorage and its files in
   * IndexedDB — which is how templates, elements and Back up every project already read one (packFromProject). So
   * this writes the same .fmotion.json from there and never touches the open project. The document gets what every
   * open gives it (the size clamp and the per-layer safety checks of load()), so the file is the one opening it and
   * saving would have written. The CARD's name wins, as in the backup: it is the name he chose it by.
   * Resolves false when the project is no longer on this device. */
  FM.storage.exportProjectFile = async function (projectId) {
    if (watchOnlyRefusal(projectId || null)) return true;     // #1091: refused and said — the project IS on this device
    if (!projectId || projectId === tabId()) {   // the open one: its live scene is the truth — with anything Home released put back first (queue 385)
      await hydrateSceneMedia({ onlyMissing: true });
      await FM.storage.exportFile();
      return true;
    }
    const doc = await docNow(projectId);   // #1233
    if (!doc || !doc.project) return false;
    const scene = JSON.parse(JSON.stringify(doc));
    clampProjectDims(scene.project);
    scene.layers = realLayers(scene);   // #1106
    scene.layers.forEach(l => { sanitizeMasks(l); sanitizeEffects(l); sanitizeUnsafeValues(l); });
    const live = new Set(scene.layers.map(l => l.id));
    scene.selectedIds = (Array.isArray(scene.selectedIds) ? scene.selectedIds : (scene.selectedId ? [scene.selectedId] : [])).filter(id => live.has(id));
    const card = ((FM.projects && FM.projects.list()) || []).find(p => p.id === projectId);
    if (card && card.name) scene.project.name = card.name;
    let db = null;
    try { db = await openDB(); } catch (e) { db = null; }
    try {
      saveProjectFile(await serializeWith(scene, async function (layerId) {
        if (!db) return null;
        try { return await idbGetMedia(db, layerId); } catch (e) { return null; }   // a pointer reads as its file (queue 915)
      }));
    } finally { try { if (db) db.close(); } catch (e) {} }
    return true;
  };
  function safeFileName(name, fallback) {
    const clean = String(name || '').replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
    return Array.from(clean).slice(0, 80).join('').replace(/[\s.]+$/g, '') || fallback;
  }
  FM.storage._safeFileName = safeFileName;
  /* How Save project file hands a file over: a link to the blob, clicked. Shared with Save a copy below (#1004 + #1005). */
  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  /* ═══ SAVE A COPY OF A PROJECT THAT CAN'T BE OPENED (#1004 + #1005, the PM's ask) ═══════════════════════════════════
     Offered by Home's Delete… on such a card before anything is deleted (home.js deleteUnreadable). It is the stored text
     exactly as it is, never parsed or repaired: the original kept at fm.unreadable.<id> when there is one (unreadableProject
     keeps it at the first refusal), else the doc itself. So a damaged project can still be recovered later, by hand or by a
     later version. Named after its card. True when a file was handed over, false when there is nothing stored to save. */
  FM.storage.saveUnreadableCopy = function (id) {
    let raw = null;
    try { raw = localStorage.getItem('fm.unreadable.' + id); if (raw == null) raw = localStorage.getItem('fm.proj.' + id); } catch (e) { raw = null; }
    if (raw == null || raw === '') return false;
    const card = ((FM.projects && FM.projects.list()) || []).find(p => p && p.id === id);
    const base = String((card && card.name) || '').replace(/\s*\(unreadable\)\s*$/i, '');
    const name = safeFileName(base, 'project');
    downloadBlob(new Blob([raw], { type: 'text/plain' }), name + ' (unreadable copy).txt');
    if (FM.toast) FM.toast('Copy saved', 2400);
    return true;
  };
  function saveProjectFile(obj) {
    const name = safeFileName(obj.project && obj.project.name, 'project');
    downloadBlob(new Blob([JSON.stringify(obj, FM.jsonReplacer)], { type: 'application/json' }), name + '.fmotion.json');
    /* SAY WHAT IS NOT IN IT (queue 888). This used to toast "Project file saved" whatever happened,
       including when the only thing in the project was a video too big to embed and the file was 4KB
       of nothing. Naming the clips is the whole fix: a file that says what it is missing can be
       trusted, and one that does not cannot. */
    const miss = obj.omitted || [];
    const fontMiss = Array.isArray(obj.omittedFonts) ? obj.omittedFonts : [];
    const fontNote = fontMiss.length ? 'WITHOUT ' + omittedFontSummary(fontMiss) + '. Text may use a fallback on another device.' : '';
    if (!miss.length) { if (FM.toast) FM.toast(fontMiss.length ? 'Project file saved ' + fontNote : 'Project file saved', fontMiss.length ? 12000 : undefined); return; }
    const absent = miss.filter(m => m.missing);
    if (absent.length) {
      const names = absent.concat(miss.filter(m => !m.missing)).slice(0, 2).map(m =>
        m.missing ? m.layer + ' (not stored)' : m.file + ' (' + m.mb + ' MB, too big)').join(', ');
      const large = miss.length - absent.length;
      if (FM.toast) FM.toast('Project file saved WITHOUT ' + miss.length + (miss.length === 1 ? ' media file: ' : ' media files: ') +
        names + (miss.length > 2 ? ' and more' : '') + '. ' + absent.length +
        (absent.length === 1 ? ' source file is' : ' source files are') + ' no longer stored on this device. Re-import or replace missing media before relying on this file.' +
        (large ? ' Use Settings → Back up every project to keep oversized clips.' : '') + (fontNote ? ' Also ' + fontNote : ''), 12000);
      return;
    }
    const names = miss.slice(0, 2).map(m => m.file + ' (' + m.mb + ' MB)').join(', ');
    const many = miss.length > 1;
    if (FM.toast) FM.toast('Project file saved WITHOUT ' + miss.length + (many ? ' clips: ' : ' clip: ') +
      names + (miss.length > 2 ? ' and more' : '') + (many ? ' are' : ' is') +
      ' too big to fit in a project file. Use Settings → Back up every project to keep the footage.' + (fontNote ? ' Also ' + fontNote : ''), 12000);
  }

  /* ═══ BACK UP EVERY PROJECT TO ONE FILE (queue 869) ═══════════════════════════════════════════
   * Until now the ONLY backup was exportFile above: one project, by hand, before anything went
   * wrong. tools/rollback.sh can put the CODE back to any release and every release is on GitHub —
   * but his projects are not in the repo. They live in localStorage and IndexedDB on whichever device
   * made them, and js/home.js says so in its own words at the delete prompt: "there is no undo and no
   * backup". Clear the site data, lose the phone, or tap delete once, and they are gone.
   *
   * ⚠️ THE ONE THING A BACKUP MUST NEVER DO IS LIE ABOUT WHAT IT CONTAINS. exportFile skips any media
   * file over EMBED_LIMIT silently, which is a reasonable trade for SHARING one project and a
   * terrible one for a backup: a single long video would be dropped, the file would look fine, and he
   * would find out only when he needed it. So this uses a much larger ceiling, and — more importantly
   * — it COUNTS AND NAMES everything it could not carry, returns that to the caller, and writes it
   * into the file itself. A backup that says "these three clips are not in here" is honest. One that
   * quietly leaves them out is worse than no backup at all, because he would trust it.
   *
   * Local-only is untouched: this writes a file HE saves, exactly like exportFile. Nothing leaves the
   * device, there is no server and no account. That was the point of option A in #869. */
  /* A SEAM, not a constant, and the reason is that the honesty property is the one that matters most
     here. "Anything too big to carry is NAMED rather than silently dropped" cannot be tested with a
     hard 96MB ceiling — no suite is going to build a 96MB file — so the limit is readable and
     settable and the test lowers it to a few bytes. Untestable safety is not safety. */
  FM.storage._backupEmbedLimit = 96 * 1024 * 1024;   // a backup is MEANT to be big; a shared project is not

  FM.storage.buildBackup = async function (onProgress) {
    const idx = (FM.projects && FM.projects.list()) || [];
    const projects = [], skippedProjects = [], skippedMedia = [], skippedFonts = [];
    let drafts = 0;
    for (let i = 0; i < idx.length; i++) {
      const p = idx[i];
      if (onProgress) { try { onProgress(i + 1, idx.length, p.name || 'Untitled'); } catch (e) {} }
      let got = null;
      try { got = await packFromProject(p.id, true); } catch (e) { got = null; }
      if (!got || !got.pack) { skippedProjects.push(p.name || p.id); continue; }
      const pack = got.pack, media = {};
      for (const lid in pack.media) {
        const rec = pack.media[lid];
        if (!rec || !rec.file) continue;
        if (rec.file.size > FM.storage._backupEmbedLimit) {
          skippedMedia.push({ project: p.name || 'Untitled', file: rec.file.name || 'a clip', mb: Math.round(rec.file.size / 1048576) });
          continue;
        }
        const durl = await fileToDataURL(rec.file);
        if (durl) media[lid] = { kind: rec.kind, name: rec.file.name, dataURL: durl };
        else skippedMedia.push({ project: p.name || 'Untitled', file: rec.file.name || 'a clip', mb: Math.round(rec.file.size / 1048576) });
      }
      /* ⚠️ queue 915 phase A: A CLIP WITH NOTHING STORED IS NAMED TOO. The loop above only walks what the
         packer FOUND, so a video/image layer (a song is a video layer) with no file behind it — a record
         that never landed, a pointer whose shared copy is gone — was simply absent, and the file claimed
         to be complete. The review of the one-copy build traced
         exactly that (audits/915-5-review.json): a backup taken while rolled back, with every reused clip
         silently missing. Whatever the cause, a blank in a backup must never be silent. `missing` tells
         these apart from the too-big ones, which DO exist and were only left out of the file. */
      for (const l of pack.layers || []) {
        if (!l || (l.type !== 'video' && l.type !== 'image')) continue;
        const has = pack.media[l.id];
        if (has && has.file) continue;
        const nm = l.name || (l.type === 'video' ? 'a clip' : 'a photo');
        skippedMedia.push({ project: p.name || 'Untitled', layer: nm, file: nm, mb: 0, missing: true });
      }
      /* The INDEX's name wins over the packed project's, for the same reason templates.exportFile
         gives: the doc's own name can be stale ("Untitled 3") while the card he recognises is right. */
      const project = Object.assign({}, pack.project, { name: p.name || pack.project.name || 'Untitled' });
      /* Whole-library backups carry big fonts; the small sharing-file limit does not apply. But not ANY size (B1, #1069,
         the land list's fix for 70797f4c): each font is read and copied once per project that uses it, so a font of no
         limit, in every project, is how an iPhone runs out of memory mid-backup. The backup's own clip limit holds. */
      const fontPack = await embedFonts(pack.layers, FM.storage._backupEmbedLimit);
      fontPack.omitted.forEach(f => skippedFonts.push(Object.assign({ project: project.name }, f)));
      const entry = { app: 'freemotion', v: 1, project: project, layers: pack.layers, media: media, fonts: fontPack.fonts, omittedFonts: fontPack.omitted };
      /* ⚠️ queue 915 clause 8: SAY WHICH ONES ARE WORKSPACES. list() includes the hidden element and
         template drafts, and restoring them through create() with no flag turned each into an ordinary
         project — the Projects-list clutter queue 340 removed. Kept IN the file rather than skipped: a
         "Build a new one…" draft is work that exists nowhere else, and elements/templates themselves are
         not in a backup. Only the KIND travels — never the ofElement/ofTemplate pointer, which on
         restore would write this old copy back over a live element the first time he came Home. */
      if (p.elementDraft) entry.draft = 'element';
      else if (p.templateDraft) entry.draft = 'template';
      if (entry.draft) drafts++;
      projects.push(entry);
    }
    return {
      app: 'freemotion', backup: 1, v: 1,
      projects: projects,
      /* Written INTO the file, not only shown once in a toast he may not be looking at. A year from
         now the file has to be able to answer "is my video in here" by itself. */
      notIncluded: { projects: skippedProjects, media: skippedMedia, fonts: skippedFonts },
      count: projects.length,
      drafts: drafts,   // queue 915: of `count`, how many are element/template workspaces rather than projects
    };
  };

  /* The projects a backup could not take (#1233: they were in the file's own list, and nothing said so), or ''. */
  FM.storage._backupLeftOut = function (o) {
    const left = (o && o.notIncluded && o.notIncluded.projects) || [];
    return left.length ? left.length + (left.length === 1 ? ' project is' : ' projects are') + ' not in this backup: ' + left.slice(0, 3).map(n => '“' + n + '”').join(', ') + (left.length > 3 ? ' and more' : '') + '.' : '';
  };
  FM.storage.backupAll = async function (onProgress) {
    const obj = await FM.storage.buildBackup(onProgress);
    if (!obj.count) return { ok: false, reason: FM.storage._backupLeftOut(obj) || 'There are no projects to back up yet.', report: obj };
    let blob;
    try { blob = new Blob([JSON.stringify(obj, FM.jsonReplacer)], { type: 'application/json' }); }
    catch (e) {
      /* A library of big videos can exceed what one JSON string can hold. Saying so beats a silent
         half-file or a crash, and it names the only lever he has. */
      return { ok: false, reason: 'That is too much to put in one file. Back up a few projects at a time, or shorten the longest ones.', report: obj };
    }
    const stamp = FM.storage._backupStamp ? FM.storage._backupStamp() : 'backup';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'FreeMotion-' + stamp + '.fmbackup.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, count: obj.count, drafts: obj.drafts || 0, notIncluded: obj.notIncluded, bytes: blob.size, report: obj };
  };
  // Split out so the suite can pin the filename without a clock in the test.
  FM.storage._backupStamp = function () {
    const d = new Date();
    const two = n => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  };

  /* Put it back. Each project in the file goes through importObject, which is the SAME validated door
     a single .fmotion.json import uses — so a corrupt or foreign entry is refused with a reason
     rather than becoming an empty project, which is exactly what queue 673 fixed for the single case.
     ⚠️ IT ADDS, IT NEVER REPLACES. Restoring cannot destroy what is already on the device, because
     the failure this whole item exists to prevent is losing work — and a restore that wiped first
     would be a new way to do exactly that. */
  FM.storage.restoreBackup = async function (obj, onProgress) {
    if (!obj || obj.app !== 'freemotion' || !obj.backup || !Array.isArray(obj.projects)) {
      return { ok: false, reason: 'That is not a FreeMotion backup file.' };
    }
    /* bughunt8 #4: A NEW BUILD WAITS FOR THE WHOLE RESTORE. Each entry decodes its embedded clips one after another (applyScene, up
       to 20 s each on a phone), and nothing the update hold reads (index.html fmSwBusy) was counting: a build landing mid-restore
       saved the entry being restored with only the clips decoded so far (their bytes were only in the parsed file), never restored
       the rest, never put him back in his own project, and a second Restore duplicated what had landed. Counted in FM._importing
       from here to the finally, across every entry AND the gaps between them (counting each entry alone would let the reload land
       between two) and the move back to his project. importObject counts itself as well; inside here that is one deeper. The try
       is not re-indented, so its lines keep their history. */
    FM._importing = (FM._importing || 0) + 1;
    try {
    /* ⚠️ queue 915 clause 4: AND PUT HIM BACK WHERE HE WAS. importObject goes through projects.create(),
       which switches the open project once per entry — so a restore left the EDITOR on the last restored
       project while Home's OPEN badge still sat on his own, and a restore from inside a project dropped
       him into a different one behind his back. Adding things must not move him. */
    const wasOn = tabId();
    /* queue 690: every entry goes through create(), which leaves the open project — so ask about HIS project
       once, up front, instead of once per entry; after that the project being left is one this restore made. */
    if (FM.projects && FM.projects.confirmLeave && !(await FM.projects.confirmLeave())) {
      return { ok: false, reason: 'Nothing was restored: storage is full and your open project is not saved, so it was kept on screen.' };
    }
    let restored = 0, drafts = 0; const failed = [], bare = [], hits = _quotaHits;   // bare: the projects that came back without all of their clips
    for (let i = 0; i < obj.projects.length; i++) {
      const one = obj.projects[i];
      const nm = (one && one.project && one.project.name) || 'Untitled';
      if (onProgress) { try { onProgress(i + 1, obj.projects.length, nm); } catch (e) {} }
      /* queue 915 clause 8: a workspace comes back as the same KIND of workspace — see buildBackup */
      const draft = one && (one.draft === 'element' || one.draft === 'template') ? one.draft : null;
      let ok = false; const clips = [];
      try { ok = await FM.storage.importObject(one, null, { quiet: true, draft: draft, confirmed: true, bare: clips }); } catch (e) { ok = false; }
      if (ok) { restored++; if (draft) drafts++; if (clips.length) bare.push(nm); } else failed.push(nm);
    }
    if (FM.projects && tabId() !== wasOn) {
      /* queue 690: what is left is a restored copy, not his work — so back to his project, or, when he had none open (a
         reinstall, then Restore), back to none (queue 936): restoring puts cards on Home, it does not open one of them. */
      const back = (wasOn && FM.projects.list().some(p => p.id === wasOn)) ? wasOn : null;
      try { await FM.projects.open(back, { confirmed: true }); } catch (e) {}
    }
    const out = { ok: restored > 0, restored: restored, drafts: drafts, failed: failed, bare: bare, full: _quotaHits !== hits, total: obj.projects.length };
    // #1363: nothing came back because there was no room: the file is fine, and the line must not blame it
    if (!restored && out.full) out.reason = 'Nothing was restored: storage is full. Delete a project you no longer need, then try again.';
    return out;
    } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
  };

  /* ═══ WHAT IS WRONG WITH THIS FILE, IN WORDS (queue 673) ══════════════════════════════════════
   * The import used to create the project FIRST and validate second, and `applyScene` returns FALSE
   * rather than throwing when a file is malformed — with no `else` on that branch. So a bad file left
   * you sitting in a brand-new EMPTY project named after it, with **no message at all**, and the
   * project count went 1 → 2. A second bad file made 3.
   * ⚠️ THAT READS EXACTLY LIKE "THE IMPORT DESTROYED MY PROJECT", which is the worst possible reading
   * of what was actually a no-op. Silence is not neutral when the screen has visibly changed.
   * This returns a REASON rather than a boolean because the reasons are genuinely different and the
   * user can act on the difference: the wrong app's file, a truncated download, a file too big to
   * open. `applyScene` keeps its own guard — it has other callers — but nothing now depends on that
   * guard being the thing that speaks. */
  FM.storage.sceneFileProblem = function (obj) {
    if (!obj || typeof obj !== 'object') return 'That file is not a FreeMotion project.';
    if (obj.app !== 'freemotion') return 'That is not a FreeMotion project file.';
    if (!obj.project) return 'That project file is missing its canvas settings. It may be truncated or only half-downloaded.';
    if (typeof obj.project !== 'object' || Array.isArray(obj.project)) return 'That project file has invalid canvas settings. It may be corrupt or only half-downloaded.';
    if (!Array.isArray(obj.layers)) return 'That project file has no layers list. It may be truncated or only half-downloaded.';
    if (obj.layers.length > 2000) return 'That project has ' + obj.layers.length + ' layers, which is more than FreeMotion will open.';
    if (hasInvalidLayerEntries(obj.layers)) return 'That project file has an invalid layer. It may be corrupt or only half-downloaded.';
    if (hasUnsafeSceneNesting(obj.project, obj.layers)) return 'That project file is nested too deeply to open safely.';
    return null;
  };

  /* Split out of importFile so the ORDER can be tested. The bug was never in the parsing or the
     applying — it was that "create the project" happened before "is this file any good", and a file
     input is not something a test can fill. */
  /* `opts.quiet` exists for the backup RESTORE (queue 869), which calls this once per project: a
     twenty-project restore would otherwise fire twenty "Project imported" toasts on top of each
     other and say nothing useful. The restore reports once, at the end, with the real count. */
  FM.storage.importObject = async function (obj, onDone, opts) {
    const problem = FM.storage.sceneFileProblem(obj);
    if (problem) { if (FM.toast) FM.toast(problem, 5000); return false; }
    /* bughunt8 #4: …and Import project file the same way: from the new project to the save that keeps it, through applyScene's
       decodes, counted in FM._importing (which index.html's fmSwBusy reads), so a build landing meanwhile waits instead of saving
       the project with the clips decoded so far and reloading. The try is not re-indented, so its lines keep their history. */
    FM._importing = (FM._importing || 0) + 1;
    try {
    const kind = opts && opts.draft;   // queue 915 clause 8: only restoreBackup passes this, and only these two values
    const was = FM.storage.openProjectId ? FM.storage.openProjectId() : null; let made = null;   // #1126: where he was, and the project this call makes
    if (FM.projects) {
      const pid = made = await FM.projects.create(Object.assign({ name: (obj.project && obj.project.name ? obj.project.name : 'Imported project'), width: obj.project && obj.project.width, height: obj.project && obj.project.height },
        kind === 'element' ? { elementDraft: true } : kind === 'template' ? { templateDraft: true } : {}, opts && opts.confirmed ? { confirmed: true } : {}));
      /* queue 690: false = his open project could not be saved and he chose to stay. applyScene below writes the
         file INTO whatever is open, so going on would put the import over the very work he just chose to keep. */
      if (!pid) return false;
      _taking = made;
    }
    const importWarnings = [], fonts = [], bare = (opts && opts.bare) || null;   // fonts: the ids of those that came with the file. bare: for restoreBackup, which says at its end what is missing
    /* What this call made is taken back. He is put back where he was first, so taking the project away opens nothing else; it goes also when that did not
       work: it stayed open, and its clips went from under it. */
    const takeBack = async () => {
      if (made) {
        try { await FM.projects.open(was, { confirmed: true, landing: true }); } catch (e) {}
        try { await FM.projects.remove(made); } catch (e) {}
      }
      for (const id of fonts) try { await FM.fonts.remove(id); } catch (e) {}
    };
    let ok = false;
    try { ok = await FM.storage.applyScene(obj, importWarnings, fonts, bare); }
    catch (e) { if (FM.reportError) { try { FM.reportError('importing a project file', e); } catch (x) {} } }
    if (!ok) {
      /* Belt and braces: sceneFileProblem should have caught everything applyScene refuses, but if the
         two ever disagree the user must still be told rather than left in an empty project.
         #1126 (and #1001): and the project made for the file goes again. It stayed behind, empty and named after the file, and a throw inside
         applyScene skipped even the words. */
      await takeBack();
      if (FM.toast) FM.toast('That project file could not be opened.', 5000);
      return false;
    }
    if (FM.history) FM.history.reset();
    FM.storage.markDirty();
    /* #1363: SAVED FIRST, THEN SAID. save()'s answer was never read, so with no room the card counted layers its project did not have, and “Project imported” (or
       “Restored 5 projects”) was said over one that opens empty. The document's own write answers at once: refused, the project goes again, his comes back, and
       the answer is false, which restoreBackup names. The clips' own line still comes after this one (#1189). A document the spare copy holds (#1233) is not refused.
       Asked twice: the big store missing one write is not “no room”, and the project would go for it. */
    const refused = async () => tabId() === made && !FM.storage.flushSync() && (await onlyHere());
    if (made && (await refused()) && (await refused())) {
      const clips = FM.scene.layers.map(l => l && l.id).filter(Boolean);   // ids applyScene minted for this file, so nothing else has them
      await takeBack();
      for (const id of clips) await FM.storage.removeMedia(id);
      if (FM.toast && !(opts && opts.quiet)) FM.toast('Storage full: no room for “' + cardName(obj.project.name, 'that project') + '”, so it was not imported. Delete a project you no longer need, then try again.', 6000);
      return false;
    }
    const saving = FM.storage.save();
    if (FM.projects) FM.projects.touchCurrent(true);
    if (bare) { await saving; unlandedFiles().forEach(f => bare.push(f.name)); }   // the document fitted; a clip of it may not have
    if (FM.toast && !(opts && opts.quiet)) FM.toast(importWarnings.length ? 'Project imported. ' + importWarnings.join(' ') : 'Project imported', importWarnings.length ? 12000 : undefined);
    if (onDone) onDone();
    return true;
    } finally { _taking = null; FM._importing = Math.max(0, (FM._importing || 1) - 1); }
  };

  /* #1007: THE SIZE AT WHICH OPENING A FILE ASKS FIRST. A warning level for a phone, never a cap. Reading a project file or
     a backup holds its text, the parsed object and, on import, reIdLayers' full clone all at once: about 3x the file
     (VERIFIED §1.8). At this level that peak is about 290 MiB, which a desktop tab carries and a phone tab may not
     (unmeasured), so above it he is asked and may go on, and below it nothing changes. Real files embed their clips with no
     count cap, so this must never refuse a file. It is its own number on purpose: FM.storage._backupEmbedLimit is a
     per-clip ceiling on what a backup embeds, not a file size, and only happens to be 96 MiB as well.
     The unit is MiB: 96 x 1024 x 1024 bytes. The question prints the size in that same binary unit and calls it MB, as
     every other size this app shows does (the omitted-clip and skipped-media notes divide by 1048576 too). */
  const LARGE_READ_BYTES = 96 * 1024 * 1024;
  /* #1007: WHAT CANCEL RETURNS. Its own object, compared by identity, and never null: JSON.parse('null') is null too, so a
     file holding only that was taken for a Cancel and dropped in silence, where before it was told it is not a project or
     not a backup. Frozen, so nothing that is handed it by mistake can write into it. */
  FM.storage.IMPORT_CANCELLED = Object.freeze({ cancelled: true });
  FM.storage.readImportFile = async function (file) {
    if (file.size > LARGE_READ_BYTES) {
      const ok = await FM.ask({ title: 'Open a large file?',
        message: 'This file is ' + (file.size / 1048576).toFixed(1) + ' MB. Reading it may take a while or fail on a phone. Continue?',
        ok: 'Continue', cancel: 'Cancel' });
      if (!ok) return FM.storage.IMPORT_CANCELLED;
    }
    return JSON.parse(await file.text());
  };

  FM.storage.importFile = function (onDone) {   // onDone runs ONLY on a successful import (not on picker-cancel)
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json'; input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0]; input.remove();
      if (!file) return;
      /* 1176 leftover: FROM THE PICK, NOT FROM THE PARSE. importObject counts itself in FM._importing (bughunt8 #4), but the file
         was read and parsed before it began, seconds for a big file on a phone, and a template or element file never reaches it at
         all (importParsed hands it to the store's own importObject, whose dataURLToFile and font work nothing counted). A build
         landing meanwhile reloaded the app and the file he had picked never arrived. Counted here from the pick to the finally,
         the unreadable file's early return included; importObject's own count nests inside this one. */
      FM._importing = (FM._importing || 0) + 1;
      try {
        let obj = null;
        try { obj = await FM.storage.readImportFile(file); if (obj === FM.storage.IMPORT_CANCELLED) return; }
        catch (e) { if (FM.toast) FM.toast('That file is not readable as a project. It may be truncated.', 5000); return; }
        // Import into a NEW project — never overwrite whatever happens to be open. (#r1) …but only
        // once the file has been checked, which is queue 673's whole point.
        await FM.storage.importParsed(obj, onDone);   // #948 fix 4: a template or element file goes to its own tab instead
      } catch (e) { if (FM.toast) FM.toast('Could not read that project file'); }
      finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
    });
    document.body.appendChild(input); input.click();
  };
  /* #948 fix 4: WHAT A FILE IS DECIDES WHERE IT GOES. "Sharing a template saves a project file, so it opens as a project
     on the other phone" — the fix his list named: "their own file types, so they open straight into Templates and
     Elements". A file that says `kind: 'template'` or `kind: 'element'` (templates / elements .exportFile) is added to
     that library and opens nothing; anything else is a project, exactly as before — including every template file an
     older FreeMotion saved, which carries no kind and so cannot be told from a project. `onDone` (Settings uses it to
     close Home onto the imported project) is a project's only: a template landing must leave Home where it is. */
  FM.storage.importParsed = async function (obj, onDone) {
    if (obj && typeof obj === 'object' && (obj.kind === 'template' || obj.kind === 'element')) return FM.storage.importLibraryObject(obj);
    return FM.storage.importObject(obj, onDone);
  };
  FM.storage.importLibraryObject = async function (obj) {
    const kind = obj && obj.kind === 'element' ? 'element' : 'template';
    const store = kind === 'element' ? FM.elements : FM.templates;
    const r = await store.importObject(obj);
    if (!r || !r.id) { if (FM.toast) FM.toast((r && r.why) || ('That ' + kind + ' file could not be added.'), 5000); return false; }
    const tab = kind === 'element' ? 'Elements' : 'Templates';
    if (FM.toast) FM.toast('Added the ' + kind + ' “' + r.name + '” to ' + tab + (r.notes && r.notes.length ? ', but ' + r.notes.join(', and ') + '.' : ''), r.notes && r.notes.length ? 9000 : 3600);
    if (FM.home && FM.home.showTab) FM.home.showTab(kind === 'element' ? 'elements' : 'templates');
    return r.id;
  };

  // ================= Multi-project home screen + Templates + Elements =================
  // Projects: index in localStorage 'fm.projects', one doc per project in 'fm.proj.<id>'.
  // Templates/Elements: small index in localStorage; the heavy pack (layer JSON + media Files)
  // lives in IndexedDB under 'tpl:<id>' / 'elem:<id>' so base64 never bloats the 5MB LS quota.

  // Deep-clone layers and re-id them (fresh ids + parent remap) so inserting a pack twice — or
  // into a project that already has those ids — can never collide with existing layers/media.
  /* SANITISE HERE, not at each call site (queue 217). reIdLayers is the gate every batch of FOREIGN
   * layers comes through — importing a project file, inserting a template, inserting an element,
   * duplicating a project — and until now only ONE of those four also called
   * sanitizeImportedLayers. The other three handed the renderer whatever was in the file.
   * Putting it here makes it structural: a new way of bringing layers in cannot forget, because
   * re-iding them is not optional and this is where that happens. Running it twice on the import
   * path is harmless — the sanitisers rebuild from a known schema, so they are idempotent — and a
   * duplicated call is a far cheaper mistake than a missed one.
   * It matters more than it did: #113's filters make layer.effects a NESTED structure, so "which
   * paths validate" stops being academic the moment a container can arrive through one that does not. */
  function reIdLayers(layers) {
    const map = Object.create(null);   // null-proto: an imported layer.parent of 'constructor' would otherwise "remap" to a prototype function
    const out = realLayers({ layers: JSON.parse(JSON.stringify(layers, FM.jsonReplacer)) });   // #1106
    sanitizeImportedLayers(out);
    out.forEach(l => { map[l.id] = newId('l'); l.id = map[l.id]; });
    moveRefs(out, map);
    return { layers: out, map };
  }
  /* Everything in these layers that names a layer, through `map` (old id → new one; a name that is not in it names nothing any more). Its own function
     since #1372: a shared project gives one layer a new id where it stands (js/collab-ui.js ownIds) and hands in every other id as itself. */
  function moveRefs(out, map) {
    out.forEach(l => { if (l.parent) l.parent = map[l.parent] || null; });
    /* queue 914.8: the SPLIT LINEAGE is a cross-layer ref too. It is a plain string shared by the halves, so an
       element inserted twice gave both copies the same one — and FM.clipAt then let a child in one copy follow a
       half from the OTHER, flying off with it when that copy was moved. Renamed consistently per batch, so
       halves that arrive together stay halves of each other and nothing already in the scene can join them. */
    const lin = Object.create(null);
    out.forEach(l => { if (l.splitOf) { if (!lin[l.splitOf]) lin[l.splitOf] = l.id; l.splitOf = lin[l.splitOf]; } });
    // Behaviors carry CROSS-LAYER id refs (follow.targetId, audio.sourceId). Remap them through the same
    // table or a follow/audio-drive silently dies in every shared/imported copy (the id points at the
    // source project's layer). map is null-proto, so a bogus id can't resolve to a prototype key.
    out.forEach(l => { if (Array.isArray(l.behaviors)) l.behaviors.forEach(b => { if (b && b.params) {
      if (b.params.targetId) b.params.targetId = map[b.params.targetId] || '';
      if (b.params.sourceId) b.params.sourceId = map[b.params.sourceId] || '';
    } }); });
    // EFFECTS carry cross-layer refs too, and this was the class that got missed. Every effect
    // declared `layer: true` in the registry stores a layer id in params.source — Luma Matte,
    // Compound Blur, Match Grade, Displacement Map, Polar Displacement. Unremapped, the copy's id
    // pointed at a layer that does not exist in the new scene, and the compositor's lookup simply
    // returns undefined and falls through to drawing the layer PLAIN: the full uncut rectangle
    // instead of the matte, no blur map, no grade. No error and no toast, and the broken ref is
    // autosaved into the copy, so the duplicated / imported / templated project silently renders
    // differently from the original and stays that way. karaokeOf is the same unremapped class.
    out.forEach(l => {
      // eachRefFx: a caption CUE's own effects carry params.source too, and were never remapped —
      // an imported or templated copy kept mattes pointing at a layer that is not in the new scene
      // and the compositor drew the layer plain (queue 834 u3).
      FM.eachRefFx(l, fx => {   // every layer ref the effect holds, not only `source` (#1246 U11: Cube's faces)
        FM.eachFxRef(fx, (k, v) => { fx.params[k] = map[v] || ''; });
      });
      if (l.karaokeOf) l.karaokeOf = map[l.karaokeOf] || null;
    });
    /* #1357: what waits for a newer version can name a layer as well, in a setting nobody here knows: a text in it that is one of the old ids is the
       new one. It is bounded plain data by now (sanitizeImportedLayers, above); the depth is held all the same */
    const renamed = (o, deep) => { if (o && typeof o === 'object' && deep < 12) Object.keys(o).forEach(k => { const v = o[k]; if (typeof v === 'string') { if (map[v]) o[k] = map[v]; } else renamed(v, deep + 1); }); };
    const waiting = b => {
      if (!b) return;
      renamed(b.fxLater, 0);
      (Array.isArray(b.effects) ? b.effects : []).forEach(f => { if (f) { renamed(f.later, 0); if (Array.isArray(f.effects)) waiting(f); } });
      (Array.isArray(b.captions) ? b.captions : []).forEach(waiting);
    };
    out.forEach(waiting);
  }
  FM.storage._moveRefs = moveRefs;
  // Exposed for the regression suite: the cross-layer-ref remap is pure and worth asserting directly,
  // and the alternative — duplicating a real project to check it — writes to IndexedDB.
  FM.storage._reIdLayers = reIdLayers;
  // Snapshot layers + their in-memory media Files into a storable pack.
  function packLayers(layers) {
    const media = {};
    layers.forEach(l => {
      const m = FM.media.get(l.id);
      if (m && m.file) media[l.id] = { file: m.file, kind: m.kind };
    });
    return { layers: JSON.parse(JSON.stringify(layers, FM.jsonReplacer)), media: media };
  }
  // Register a pack's media for freshly re-id'd layers: in-memory registry + IDB (so it autosaves).
  /* `packKey` ('tpl:<id>' / 'elem:<id>') is the record the pack's Blobs were read out of. Every clip made here
     plays from one until a reopen reads it back from its own record, so it is stamped as the clip's fileKey
     (queue 915 phase B, review round 2): deleting that template or element while such a clip — or a split,
     duplicate or paste of it — is on screen then leaves the pack record for the sweep to collect later,
     instead of pulling the file out from under the clip. */
  async function hydratePack(layers, media, idMap, packKey) {
    FM._mediaBusy = (FM._mediaBusy || 0) + 1;   // pruneOrphans stands down while packs hydrate
    let db = null;
    try { db = await openDB(); } catch (e) {}
    for (const oldId of Object.keys(media || {})) {
      const newLayerId = idMap[oldId];
      const md = media[oldId];
      if (!newLayerId || !md || !md.file) continue;
      /* THE BYTES FIRST, THE DECODE SECOND (review of v15.04, 2 Sep). This used to store the blob only after a
         successful decode, so a clip this device cannot play (a codec Safari lacks, a size-probe timeout on a big
         file) was in neither FM.media nor IDB — and the next save-back (an element or template edited in place)
         packed the layer WITHOUT its media and overwrote the original: the file gone for good, on a device that
         never showed it. Stored first, the layer merely shows blank here and the file survives every round trip. */
      try { if (db) await idbPut(db, newLayerId, { file: md.file, kind: md.kind }); } catch (e) {}
      try {
        const rec = md.kind === 'video' ? await FM.loadVideoFile(md.file) : await FM.loadImageFile(md.file);
        if (typeof packKey === 'string' && packKey) rec.fileKey = packKey;
        FM.media.set(newLayerId, rec);
        if (rec.kind === 'video' && rec.el) rec.el.addEventListener('seeked', () => { if (!FM.playing && FM.requestRender) FM.requestRender(); });
        if (FM.wireVideoRepaint) FM.wireVideoRepaint(rec);
      } catch (e) { /* that layer loads media-less here; its file is kept above */ }
    }
    if (db) db.close();
    FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1);
  }
  // Poster frame of the current scene for home-screen cards. 360px longest side (2× the old 180 —
  // retina-crisp at the list-row thumb size), PROGRESSIVE halving on the way down (a single
  // 1080→180 drawImage skipped most source pixels = the old mushy cards), JPEG q0.8.
  function makeThumb() {
    /* queue 915 clause 1: NO PICTURE BEATS A BLACK ONE. With the scene's media released (Home, queue
       385) a render is the project minus its photos and videos, and every caller already treats null as
       "keep the card you have" — which is the good picture captured just before the release. */
    if (sceneMediaReleased()) return null;
    try {
      const P = FM.scene.project;
      const s = Math.min(360 / P.width, 360 / P.height, 1);
      const tw = Math.max(2, Math.round(P.width * s)), th = Math.max(2, Math.round(P.height * s));
      /* ═══ #1111 / #1100: THE CARD IS DRAWN AT THE CARD'S SIZE, NOT THE PROJECT'S. Importing into a project with glow effects
         froze for seconds (hunt PF1). This rendered the whole scene onto a canvas the PROJECT's size (1080 x 1920) and then
         halved it down to the 203 x 360 card, and the render is where an effect stack spends its time: measured on v17.32,
         one layer of 8 Glows rendered in 3.0 s at 1080 x 1920 and 0.16 s at card size, and its import took 6.2 s against
         0.29 s. Every card goes through here: the import's touchCurrent(true), the 12 s autosave, a pinned card picture, a
         template or element save. So it is drawn at TWICE the card's size (405 x 720 for 1080 x 1920; renderScene reads the
         render scale off the canvas, exactly as for the phone preview and the Export card), and the last step below is still
         an average of real pixels. The height follows the width's scale, rounded down, so no sliver of the canvas is left
         unpainted. A project whose longer side is 720 px or less is drawn at its own size, exactly as before. */
      const rs = Math.min(1, 2 * s);
      let src = document.createElement('canvas');
      if (rs < 1) {
        src.width = Math.max(2, Math.round(P.width * rs));
        src.height = Math.max(2, Math.floor(P.height * (src.width / P.width) + 1e-6));
      } else { src.width = P.width; src.height = P.height; }
      /* ⚠️ THE CARD IS THE PICTURE THE PREVIEW SHOWS, WHICH AT THE END IS NOT THE RAW PLAYHEAD (queue 690, HUNT-c).
         Playback without Loop parks the playhead ON the project's last instant (FM.time = duration), and every clip's
         window is half-open, so at that instant nothing is live and a raw render is the bare background. The preview
         never shows that — render() nudges through `_endInstantTime` (queue 549, his "even if it wasn't the last thing
         it should still be visible when you're at the end of it") — but this capture used the raw time, so the
         project he had just watched through came Home as a plain black card. Same rule as the preview, so the card
         and the screen agree; a genuinely empty moment mid-timeline is left as it is, exactly as the preview leaves it. */
      /* 1176 leftover: THE CARD IS THE PROJECT, NOT THE VIEW. The View menu's ⧉ isolate (FM.isolate) is read by the
         compositor's layer loop, so a card captured while a clip was isolated (the 12 s autosave does it) showed that one
         clip, or in mode 2 that clip lifted on top, and the crop tool's whole-frame flag showed a cropped clip uncropped.
         Both are held aside for this one render and put straight back, exactly as the Export card's picture
         (js/export-card.js drawThumb) and the still (FM.snapshotPNG) do, so the preview he is looking at does not change. */
      const isoWas = FM.isolate;
      const cropHeld = (FM.scene.layers || []).filter(l => l && l._cropEditing);
      /* bughunt8 #7: …and the other two view-only overrides that "use the same arrangement FM.isolate already uses": the effects
         sheet's previewed stack (FM._fxPreview) and the held ◐ (FM._fxCompare). The compositor drops them only under FM._exporting,
         which a card never sets, so a card the 12 s autosave or Home's capture took while the sheet was previewing baked effects
         he had not added into the picture. Held aside for this one render too, and put back in the same finally. */
      const pvWas = FM._fxPreview, cmpWas = FM._fxCompare;
      FM.isolate = null;
      FM._fxPreview = null; FM._fxCompare = null;
      cropHeld.forEach(l => { l._cropEditing = false; });
      try { FM.renderScene(src.getContext('2d'), FM.scene, FM._endInstantTime ? FM._endInstantTime(FM.scene, FM.time) : FM.time); }
      finally { FM.isolate = isoWas; FM._fxPreview = pvWas; FM._fxCompare = cmpWas; cropHeld.forEach(l => { l._cropEditing = true; }); }
      while (src.width >= tw * 2) {   // halve until within 2× of target — each step averages real pixels
        const half = document.createElement('canvas');
        half.width = Math.max(tw, Math.round(src.width / 2)); half.height = Math.max(th, Math.round(src.height / 2));
        const hg = half.getContext('2d'); hg.imageSmoothingQuality = 'high';
        hg.drawImage(src, 0, 0, half.width, half.height);
        src = half;
      }
      const c = document.createElement('canvas');
      c.width = tw; c.height = th;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, tw, th);
      return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return null; }
  }
  /* ⚠️ queue 915 clause 6: THE PICTURE OF WHAT IS BEING SAVED, NOT OF WHAT WAS AUTOSAVED A WHILE AGO.
     Writing an element/template back (updateFrom) read the workspace's stored thumbnail first — but that
     is only re-captured every 12s, and Home deliberately skips the capture on the way out (queue 128) —
     so recolour red → blue → green inside 12s and the card came back BLUE over a pack that is green. It
     reads as "my edit didn't save". When the source IS the open scene, render it now. Null (a pinned
     picture he chose, media released on Home, not the open project) falls through to the stored one. */
  function liveThumbOf(id) {
    if (!id || id !== tabId()) return null;
    if (FM.scene && FM.scene.project && FM.scene.project.thumbPinned) return null;
    return makeThumb();
  }

  /* ═══ A PICTURE OF THE ELEMENT ITSELF (queue 342).
   * `saveFromProject` — the Home route — stamps the source project's thumbnail, which is right there
   * because the project IS the element. `save(name, layers)` — the "save this selection as an
   * element" route — stamped NOTHING, so every element made that way fell back to a letter glyph.
   * That is the "a card is a name and a layer count" in his complaint: fine with three elements,
   * useless with thirty, and it is not a taste call which way it should go.
   * Rendered from the layers being saved rather than the open project, so a selection of two layers
   * out of twenty shows those two — the thing you are actually saving. */
  /* WHEN DOES THIS SELECTION ACTUALLY SHOW SOMETHING? (queue 488) The thumbnail used to be drawn at
     whatever the playhead happened to be on, and `drawLayer` returns immediately for a layer that is
     not visible at that instant — so saving a selection whose clips do not span the playhead rendered
     NOTHING, and the JPEG (which has no transparency) came out solid black. Two black cards are
     indistinguishable from each other and both look broken, which is worse than the letter/✦ fallback
     this replaced.
     Prefer the playhead when it already shows the whole selection, so the card matches what he was
     looking at; otherwise take the moment where the most of it is on screen. */
  function pickThumbTime(layers) {
    const visibleAt = (t) => layers.reduce((n, l) => n + (!FM.isLayerVisibleAt || FM.isLayerVisibleAt(l, t) ? 1 : 0), 0);
    const now = Math.max(0, FM.time || 0);
    let bestT = now, bestN = visibleAt(now);
    if (bestN === layers.length) return now;
    layers.forEach(l => {
      const st = Math.max(0, +l.start || 0), du = Math.max(0, +l.duration || 0);
      [st + Math.min(0.05, du / 2), st + du / 2, st + Math.max(0, du - 0.05)].forEach(t => {
        if (!isFinite(t) || t < 0) return;
        const n = visibleAt(t);
        if (n > bestN) { bestN = n; bestT = t; }
      });
    });
    return bestT;
  }
  FM._pickThumbTime = pickThumbTime;   // suite seam

  function makeLayerThumb(layers) {
    try {
      if (!layers || !layers.length || !FM.renderScene) return null;
      const P = FM.scene.project;
      const mini = { project: P, layers: layers };
      let src = document.createElement('canvas'); src.width = P.width; src.height = P.height;
      FM.renderScene(src.getContext('2d'), mini, pickThumbTime(layers));
      const s = Math.min(360 / P.width, 360 / P.height, 1);
      const tw = Math.max(2, Math.round(P.width * s)), th = Math.max(2, Math.round(P.height * s));
      while (src.width >= tw * 2) {
        const half = document.createElement('canvas');
        half.width = Math.max(tw, Math.round(src.width / 2)); half.height = Math.max(th, Math.round(src.height / 2));
        const hg = half.getContext('2d'); hg.imageSmoothingQuality = 'high';
        hg.drawImage(src, 0, 0, half.width, half.height);
        src = half;
      }
      const c = document.createElement('canvas');
      c.width = tw; c.height = th;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, tw, th);
      /* AND NEVER HAND BACK A BLACK ONE. Choosing a better moment covers the common case, but a layer
         can draw nothing for reasons no time can fix — fully transparent, scaled to zero, or sitting
         entirely off-canvas. Returning null lets the caller fall back to the ✦ / letter card, which at
         least tells two of them apart.
         ⚠️ MEASURE BRIGHTNESS, NOT ALPHA. The first version of this check asked whether any pixel had
         alpha — and the scene paints an OPAQUE background, so alpha is full even when nothing at all
         was drawn. It passed a card that was 3072 out of 3072 pixels solid black. A flat card is only
         rejected when it is also DARK: a solid pink element is a perfectly good flat card and says
         what it is, whereas a black one is indistinguishable from every other black one. */
      try {
        const px = g.getImageData(0, 0, tw, th).data;
        let brightest = 0;
        for (let i = 0; i < px.length; i += 4) {
          const v = px[i] > px[i + 1] ? (px[i] > px[i + 2] ? px[i] : px[i + 2]) : (px[i + 1] > px[i + 2] ? px[i + 1] : px[i + 2]);
          if (v > brightest) { brightest = v; if (brightest > 12) break; }
        }
        if (brightest <= 12) return null;
      } catch (e) { /* tainted canvas (cross-origin media) — cannot read it, so trust the render */ }
      return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return null; }   // a thumbnail is never worth failing a save over
  }
  FM._makeLayerThumb = makeLayerThumb;

  // Thumbnails live in IndexedDB (key 'thumb:<id>'), NOT in the fm.projects index. The index is
  // re-parsed + rewritten on EVERY autosave (~0.6s while editing); an inline ~8KB JPEG per project
  // made that a multi-MB serialize at a few hundred projects — the "gets laggy, delete some" problem.
  // Out of the index, each entry is ~150 bytes, so hundreds of projects stay snappy. (STORE 'media' is
  // keyed by layer id like 'l_…'; 'thumb:p_…' can't collide.)
  // In-memory mirror of what's in IDB, so re-rendering the Home grid (every search keystroke, every
  // select tick) doesn't reopen the database once per card — that's what made the cards strobe their
  // ▶ placeholder while typing. A cache hit resolves in a microtask, before the browser paints.
  const _thumbCache = new Map();
  function putThumb(id, url) { _thumbCache.set(id, url); openDB().then(db => idbPut(db, 'thumb:' + id, url).then(() => db.close())).catch(() => {}); }
  function delThumb(db, id) { _thumbCache.delete(id); return idbDel(db, 'thumb:' + id); }

  // Hand back everything the outgoing project's media holds, then drop the registry entries (the
  // blobs stay in IDB — this is a switch, not a delete).
  //
  // The audio graph has to go with it: media.remove only revokes the object URL, so a rec carrying a
  // live effect chain would leave its LFOs running on the shared AudioContext with no reference left
  // to stop them.
  //
  // Order matters and the ONLY safe order is release-then-remove: FM.media.remove deletes the
  // registry entry, so after it there is no reference left to release anything through. This loop
  // used to call dropAudioGraph + media.remove and skip BOTH decoded caches. Measured on a real
  // project switch (3 image clips + one frame cache): 5 ImageBitmaps created, 0 closed, and 4 of
  // them still reachable after six forced GCs — retained, not merely awaiting collection. Both
  // caches are ImageBitmaps, i.e. native memory that exerts no GC pressure, and frameCache alone is
  // budgeted at up to 160MB on mobile (FM.frameCacheLimits) precisely because it is expected to be
  // handed back promptly. FM.resetProject did it in this order before queue 177 removed it; this path had drifted.
  //
  // Split out of projects.open() and exported so the teardown can be regression-tested directly.
  // Driving a real switch from the suite would mean stubbing localStorage and FM.storage.load in
  // the live app page, and this app holds the only copy of the user's work.
  /* ONE definition of "let this clip go", so the two callers below can never tear down differently.
   * Detaching the element's src matters as much as revoking the URL: a <video> that still points at
   * a blob keeps its decode buffers, and revokeObjectURL alone does not tell it to let them go. */
  FM.releaseMediaFor = function (id) {
    const m = FM.media.get(id);
    if (!m) return false;
    if (FM.clearFrameCache) FM.clearFrameCache(m);
    if (FM.clearClipStrip) FM.clearClipStrip(m);
    if (FM.dropAudioGraph) FM.dropAudioGraph(m);
    if (m.el && m.el.tagName === 'VIDEO') {
      try { m.el.pause(); } catch (e) {}
      try { m.el.removeAttribute('src'); m.el.load(); } catch (e) {}
    }
    FM.media.remove(id);   // revokes the object URL
    return true;
  };

  FM.releaseProjectMedia = function (layers) {
    (layers || []).forEach(l => FM.releaseMediaFor(l.id));
  };

  /* Free the in-memory record of a clip that can no longer be reached (the leak named in the
   * "Editing lags, and gets bad fast" entry: *"FM.media never releases a deleted clip's record, so
   * memory grows with every import you throw away"*).
   *
   * WHY IT COULD NOT SIMPLY BE FREED ON DELETE, and why this is safe. FM.deleteLayer deliberately
   * keeps the record, because undo restores the layer's JSON only — destroying the media there made
   * an undone delete come back permanently BLANK, which is the worst kind of data loss. So the test
   * is not "was it deleted" but "can it still come back": a record is freed only when its id appears
   * in NEITHER the live scene NOR any snapshot on the history stack. Anything an undo OR a redo could
   * restore is still reachable and is kept. The whole stack is scanned, not just the undo side.
   *
   * The IndexedDB blob is untouched — pruneOrphans owns that at boot. This is RAM only.
   * Called from history.commit() when a snapshot is discarded, since that is the only moment an id
   * can stop being reachable. */
  FM.releaseUnreachableMedia = function (snapshots) {
    if (FM._mediaBusy) return 0;               // a pack is hydrating; its ids are in flight
    const store = (FM.media && FM.media.all && FM.media.all()) || {};
    const ids = Object.keys(store);
    if (!ids.length) return 0;
    const live = new Set(((FM.scene && FM.scene.layers) || []).map(l => l.id));
    const snaps = snapshots || [];
    let freed = 0;
    ids.forEach(id => {
      if (live.has(id)) return;
      if (FM.media.isPinned && FM.media.isPinned(id)) return;   // owned by something other than the scene

      for (let i = 0; i < snaps.length; i++) if (snaps[i].indexOf(id) >= 0) return;   // an undo or redo can still bring it back
      /* …and so can a COLLAB undo (queue 921 S0). In a session undo walks collab's own per-person
         steps, not this snapshot stack, so a layer deleted during the session is reachable from a
         record no `snaps[i]` mentions. Freeing it here would make that undo bring the layer back
         permanently blank — the exact data loss the paragraph above exists to prevent.
         NOT gated on `active`: collab keeps owning undo until the project is switched (§10.5). */
      if (FM.collab && FM.collab.reachable && FM.collab.reachable(id)) return;
      if (FM.releaseMediaFor(id)) freed++;
    });
    return freed;
  };

  /* ═══ A FULL PHONE MUST NOT THROW HIS WORK AWAY AT THE SWITCH (queue 690, hunt f) ═══════════════════
   * When the store refuses the scene, the app says "Storage full — autosave paused" ONCE and lets him
   * carry on, which is right: the work is safe in memory for as long as he stays. open() and create()
   * then flushed, ignored the answer and tore the scene down anyway — so the next card he tapped on Home
   * emptied the project, loaded the other one and reset undo, and everything since that one toast was
   * gone with nothing said at the moment it happened. The template and element save-backs already refuse
   * on a failed flush; the ordinary switch was the one door that did not. Now it asks, and Stay (also
   * what Cancel, Escape and a tap outside give) leaves everything exactly where it was. */
  /* `how` (queue 690, HUNT-d): the version label asks the same question on the way to a reload, which is not
     "opening another project" — so the sentence that says what throws it away, and the button that does it, can
     be named by the caller. Everything else, Stay included, is the same question. */
  function askLeave(how) {
    const name = (FM.scene && FM.scene.project && FM.scene.project.name) || 'This project';
    if (!FM.ask) return Promise.resolve(false);   // no way to ask — never throw it away unasked
    const why = (how && how.why) || 'Opening another project now throws it away.';
    /* (1187 review F7) a clip whose FILE did not save is not "storage full" (IndexedDB may simply not have opened) and not
       "what you changed since it last saved": the project itself saved. It gets its own true words; Stay is the same. */
    if (how && how.clipTitle) return FM.ask({
      title: how.clipTitle,
      message: 'The project saved, but the file did not, so it is only on this screen. ' + why + ' To keep it, stay and try again once it has saved, or free some space.',
      ok: how.ok || 'Leave anyway', cancel: 'Stay', danger: true,
    }).then(v => !!v);
    return FM.ask({
      title: 'Storage full: “' + name + '” is not saved',
      message: 'What you changed since it last saved is only on this screen. ' + why + ' To keep it, stay and use ' + (FM.cogMark ? FM.cogMark() : 'Settings') + ' → App settings → Save a project file inside it.',   // #1255 S71b: the drawn cog under the look
      ok: (how && how.ok) || 'Leave anyway', cancel: 'Stay', danger: true,
    }).then(v => !!v);
  }
  /* ═══ 1187: …AND A CLIP WHOSE FILE THE DISK DOES NOT HAVE IS NOT LET GO UNASKED EITHER ═══════════════════════
   * The question above guards the DOCUMENT. A clip's FILE is written by save() after it, and a refused file left the
   * document saving fine — so every door out (open, create, confirmLeave) went ahead and freed its only copy. Asked only
   * when unlandedFiles() is not empty, so the ordinary switch reaches its teardown in the same task as before. A file still
   * WRITING is late, not lost (see _writing), so a running save is waited for first; then ONE save, awaited, which writes
   * every file it can and strikes a record that was on disk all along; then the answer again. Only a file the disk still
   * does not have is asked about, in askLeave's own dialog with the clip named, and Stay (also Cancel, Escape, a tap
   * outside) leaves everything as it was. Both waits last only while a save is moving (settleOrStall, landDue above):
   * idbPut answers abort and error alike and openDB rejects on error, but a store that never answers at all (WebKit's stall,
   * a blocked open) left the switch waiting for good. Once nothing has moved for the window it asks instead; and when the
   * running saves are the ones that stopped, the extra save is not started, because it would only queue behind them and
   * cost him a second window. An edit made while it waited is flushed, and asked about if refused. What this bounds is the
   * question: once he answers Leave anyway, or when no clip is unlanded, the switch goes on to open()'s load, which still
   * waits on the same store with no bound (see the note above LAND_STALL_MS). */
  function unlandedWhy(un, how) {
    const nm = '“' + un[0].name + '”';
    const what = un.length === 1 ? nm + ' has not saved' : un.length + ' clips have not saved (' + nm + ' and ' + (un.length - 1) + ' more)';
    const tail = (how && how.why) || 'Opening another project now throws it away.';
    return { why: what + ': ' + tail.charAt(0).toLowerCase() + tail.slice(1), ok: how && how.ok,
             clipTitle: un.length === 1 ? nm + ' is not saved on this device' : un.length + ' clips are not saved on this device' };
  }
  async function landOrAsk(how) {
    const S = FM.storage;
    if (!unlandedFiles().length) return true;
    /* (review F1) `noWait`: the version label, the escape hatch for a broken build, never waits on a write. A stalled IndexedDB
       (the home-screen WebKit stall) would leave it on '…' for good; it asks at once, and he can Stay and tap again once the
       write lands. */
    if (!(how && how.noWait)) {
      let moving = true;
      if (S.pendingSaves()) {
        const since = Array.from(_saving).reduce((t, p) => Math.max(t, p.at || 0), 0);
        moving = await settleOrStall(S.settled(), since);
      }
      if (moving && unlandedFiles().length) await settleOrStall(S.save(), nowMs());
    }
    const un = unlandedFiles();
    if (un.length) return askLeave(unlandedWhy(un, how));
    if (!S.flushSync() && (await onlyHere(how))) return askLeave(how);
    return true;
  }

  /* #1233: what open() works with: the newest text. When the copy is, or may be, the newest and cannot be read just now: the older one, when he says so. Null: he stays where he is.
     On a landing nothing is asked. */
  async function textFor(id, o) {
    let got = null; try { got = await newest(id); } catch (e) {}
    if (got && !got.parted) return got;
    if (o.landing) return null;
    if (o.asking) o.asking();
    if (got) return (await keepBoth(id, got.parted)) ? got : null;
    if (!docOf(storedText(id)) || !FM.ask) { if (FM.toast) FM.toast('The newest copy of ' + saidName(id) + ' could not be read just now. Try again in a moment.', 6000); return null; }
    return (await FM.ask({
      title: 'The newest copy of ' + saidName(id) + ' could not be read',
      message: 'Close FreeMotion, open it again and try once more. An older copy can be opened instead, but what you change in it then replaces the newer one.',
      ok: 'Open the older copy', cancel: 'Not now', danger: true,
    })) ? { text: storedText(id), at: revOf(storedText(id)), rec: null, older: true } : null;
  }
  /* A name for a project that is not open here: into its newest text, wherever that is or fits. rename() does the card after it. False: not done, and said. */
  async function renameClosed(id, name) {
    const not = why => { if (FM.toast) FM.toast(why, 6000); return false; };
    let got = null; try { got = await newest(id); } catch (e) {}
    if (!got || got.parted || got.lost) return not('Open ' + saidName(id) + ' first, then it can have a new name.');   // there is something to ask or to tell about it, and a save would hide that
    const doc = docOf(got.text), rev = Math.max(got.at, got.rec ? got.rec.rev : 0) + 1;
    if (!doc) return true;   // nothing to write it into: the card alone
    doc.project.name = name;
    const str = JSON.stringify(Object.assign({ rev: rev }, doc, { rev: rev }), FM.jsonReplacer);
    try { localStorage.setItem('fm.proj.' + id, str); } catch (e) {}
    if (revOf(storedText(id)) === rev) { if (got.rec) { spareNote(id, 0); spareJob(id, { knew: got.rec }); } return true; }
    try { await spareTx('readwrite', st => { st.put(Object.assign({ rev: rev, base: got.at, by: ME, at: Date.now(), text: str }, got.rec && got.rec.unnoted ? { unnoted: got.rec.unnoted } : null), id); }); }   // what it may lack, it may lack still
    catch (e) { return not('Storage is full, so ' + saidName(id) + ' could not have a new name. Delete a project you no longer need, then try again.'); }
    spareNote(id, rev);
    return true;
  }

  FM.projects = {
    list() { return savedList(PROJ_INDEX) || projectsAgain(); },   // #1364: one that cannot be read is built again, never taken for an empty one
    /* queue 690: save the open project, and if that cannot be done and it matters, ask before leaving it.
       True = go ahead. For callers that must ask BEFORE they start moving things — Home's card tap asks here,
       ahead of the push, rather than half-way through it — and then pass { confirmed: true } to open(). */
    async confirmLeave(how) {
      if (!FM.storage.flushSync() && (await onlyHere(how))) return askLeave(how);   // #1233: nothing to ask when the spare copy has it
      return landOrAsk(how);   // 1187: the document is safe — and so is every clip's file, or he is asked
    },
    // Thumbnail for a card — IDB first, then the legacy inline thumb (pre-migration entries). Async.
    async getThumb(id) {
      if (_thumbCache.has(id)) return _thumbCache.get(id);
      try { const db = await openDB(); const v = await idbGet(db, 'thumb:' + id); db.close(); if (v) { _thumbCache.set(id, v); return v; } } catch (e) {}
      const e = this.list().find(p => p.id === id);
      const legacy = (e && e.thumb) || null;
      if (legacy) _thumbCache.set(id, legacy);
      return legacy;
    },
    // One-time sweep: lift every inline thumb out of the index into IDB, then null it. Runs once (guarded)
    // so existing users' indexes shrink immediately instead of only as each project is next opened.
    async migrateThumbs() {
      try { if (localStorage.getItem('fm.thumbsMigrated')) return; } catch (e) { return; }
      const idx = this.list(); let moved = false;
      try {
        const db = await openDB();
        for (const p of idx) { if (p.thumb) { await idbPut(db, 'thumb:' + p.id, p.thumb); _thumbCache.set(p.id, p.thumb); p.thumb = null; moved = true; } }
        db.close();
      } catch (e) {}
      if (moved) this.saveIndex(idx);
      try { localStorage.setItem('fm.thumbsMigrated', '1'); } catch (e) {}
    },
    // Rough storage-health read for the home screen. Now that thumbs are out of the hot path the app
    // stays fast far longer, but a very large library still means a big IndexedDB + slower home render,
    // so surface a gentle nudge (never a blocker). level: 'ok' | 'busy' | 'full'.
    health() {
      const n = this.list().length;
      return { count: n, level: n >= 120 ? 'full' : n >= 60 ? 'busy' : 'ok' };
    },
    saveIndex(arr) { return saveList(PROJ_INDEX, arr); },   // queue 748: the autosave tick needs to know
    currentId() { return curId(); },
    /* #1004 + #1005: a stored project that is there but cannot be read. Home's Delete… asks about one in its own words and
       offers Save a copy first (home.js deleteUnreadable). A project with no doc at all is not unreadable, it is gone. */
    isUnreadable(id) { return !!id && unreadableDoc(id) && !(spareNotes() || {})[id]; },   // #1233: nor is one that opens from its spare copy
    // One-time: fold the legacy single fm.scene autosave into the project index.
    migrate() {
      let id = curId();
      const idx = this.list();
      if (id && idx.some(p => p.id === id)) return;
      // A current doc that lost its index entry (e.g. a saveIndex quota failure) gets RE-indexed,
      // not abandoned — minting a new id would orphan the doc and pruneOrphans would eat its media.
      if (id) {
        const doc = readJSON('fm.proj.' + id, null);
        if (doc && doc.project) {
          idx.unshift({ id: id, name: doc.project.name || 'My project', created: Date.now(), modified: Date.now(), width: doc.project.width, height: doc.project.height, duration: doc.project.duration, layers: (doc.layers || []).length, thumb: null });
          this.saveIndex(idx);
          return;
        }
      }
      const legacy = readJSON(SCENE_KEY, null);
      /* ═══ A FRESH START OPENS NOTHING (queue 936) ════════════════════════════════════════════════════════
       * Ezra, 25 Sep: *"When you start the app fresh it shouldnt start with an open project, it should start
       * empty like all the other pages with some inviting text"*. This line minted "My project" whenever there
       * was no valid current project — so a new install (and his reinstall) landed on Home with an "Untitled"
       * card marked OPEN that he never made. Now nothing is minted: the Projects tab shows its empty state,
       * nothing is written (curKey() is null), and the first project is the one he makes with +.
       * A pointer at a project that is gone is dropped rather than replaced for the same reason.
       * ⚠️ THE ONE EXCEPTION IS THE TEST HARNESS. 1,850 tests were written against a boot that always has a
       * project, so tests/run.html, the collab test frames and tools/shot.py set `fm.test.seedProject` to keep
       * that world. A real device never has it; the #936 test boots a fresh origin without it. */
      let seeded = false; try { seeded = localStorage.getItem('fm.test.seedProject') === '1'; } catch (e) {}
      if (!(legacy && legacy.project) && !seeded) { if (id) { try { localStorage.removeItem(CUR_KEY); } catch (e) {} } return; }
      id = newId('p');
      try { localStorage.setItem(CUR_KEY, id); } catch (e) {}
      if (legacy && legacy.project) {
        writeJSON('fm.proj.' + id, legacy);
        idx.unshift({ id: id, name: legacy.project.name || 'My project', created: Date.now(), modified: Date.now(), width: legacy.project.width, height: legacy.project.height, duration: legacy.project.duration, layers: (legacy.layers || []).length, thumb: null });
        try { localStorage.removeItem(SCENE_KEY); } catch (e) {}
      } else {
        idx.unshift({ id: id, name: 'My project', created: Date.now(), modified: Date.now(), width: 1080, height: 1920, duration: 0, thumb: null });
      }
      this.saveIndex(idx);
    },
    // Keep the index card for the current project fresh (called from every autosave — cheap; the
    // thumbnail re-render is throttled and skipped mid-playback).
    /* `noThumb` skips the capture unconditionally (queue 128). makeThumb() renders the current frame
     * and serialises it, and that is expensive where it matters: measured at 6x CPU throttle it is
     * **62ms of the 81ms** that js/home.js's open() blocks for before the leaving-a-project animation
     * can start. The metadata half — name, size, duration, layer count — is what the card grid needs
     * in order to be rendered, and it is nearly free. So the two are separable, and home.open() takes
     * the cheap half now and the picture a moment later. */
    touchCurrent(forceThumb, noThumb) {
      const id = tabId(); if (!id) return true;   // (nothing to write) THIS tab's project, not the shared fm.currentProject — else a 2nd tab makes us stamp its card/thumbnail with our scene
      const idx = this.list();
      const e = idx.find(p => p.id === id); if (!e) return true;   // (nothing to write)
      const P = FM.scene.project;
      e.name = P.name || 'Untitled';
      // Backfill BEFORE the bump below — reading e.modified afterwards would stamp every pre-v3.68
      // project as "created today" the moment it's first edited.
      if (!e.created) e.created = e.modified || Date.now();
      // modified (= home-list order) moves ONLY on a real edit — viewing refreshes meta/thumb but
      // leaves the project exactly where it was in the list.
      if (_dirty) { e.modified = Date.now(); _dirty = false; }
      e.width = P.width; e.height = P.height; e.duration = P.duration; e.fps = P.fps || 30;
      e.layers = FM.scene.layers.length;
      const now = Date.now();
      // A pinned thumbnail (user chose a specific frame) is never auto-overwritten by the periodic capture.
      if (!noThumb && !P.thumbPinned && (forceThumb || (now - thumbTimer > 12000 && !FM.playing))) { thumbTimer = now; const t = makeThumb(); if (t) { e.thumb = null; putThumb(id, t); } }   // thumb → IDB, keeps the index small + autosave fast
      return this.saveIndex(idx);   // queue 748: false when the index did not reach disk
    },
    // Capture the current frame NOW as the card thumbnail (the video is correctly seeked at the playhead
    // here — rendering an arbitrary time later would draw the wrong video frame). The pin flag lives on
    // the project doc, so touchCurrent() stops auto-overwriting it. Returns false if nothing to capture.
    pinThumbnail() {
      const id = tabId(); if (!id) return false;   // pin the thumbnail to THIS tab's project (see touchCurrent)
      const t = makeThumb(); if (!t) return false;
      const idx = this.list(); const e = idx.find(p => p.id === id);
      if (e) { e.thumb = null; this.saveIndex(idx); }
      putThumb(id, t);
      thumbTimer = Date.now();   // don't let a same-tick autosave race a fresh capture
      if (FM.scene && FM.scene.project) FM.scene.project.thumbPinned = true;   // touchCurrent() now leaves it alone
      return true;
    },
    // Switch the editor to another project (stash current first).
    // Resolves FALSE on a refused switch (including an unreadable target) — the outgoing scene stays intact.
    // `opts.confirmed`: the caller has already asked (confirmLeave), or what is being left is being thrown away.
    open(id, opts) { return id ? inLine(id, () => this._open(id, opts)) : this._open(id, opts); },
    async _open(id, opts) {
      /* THIS tab's project, not the shared pointer (queue 936 review): a tab with nothing open that is asked for the project
         another tab made current must really load it, and open(null) with nothing open must not clear another tab's pointer. */
      if (id === tabId() && !(opts && opts.stood) && (id === null || id === curId())) return true;   // #1233: `opts.stood`: this window has let go of its project (standDown), and what is on the screen goes now
      if (id && id === tabId() && _spared && !_stale) { try { localStorage.setItem(CUR_KEY, id); } catch (e) {} return true; }   // #1233: the screen has its newest text, the small store has not
      /* …and a project that is no longer on this device is refused BEFORE anything is torn down. load()'s migrate() drops a
         pointer at nothing now instead of minting over it, so opening a vanished card (deleted in another tab) would otherwise
         land in the editor with no project at all, where every save "succeeds" by writing nothing. */
      if (id && !this.list().some(p => p.id === id)) {
        let doc = null; try { doc = localStorage.getItem('fm.proj.' + id); } catch (e) {}
        if (!doc) { if (FM.toast) FM.toast('That project is no longer on this device', 3200); if (FM.home && FM.home.refresh) FM.home.refresh(); return false; }
      }
      /* #1233: its seat and its newest text, before anything here is touched. None: another window has it, or he was asked and stays. (The body below keeps its indent, and its
         lines their history. The seat goes back unless load() has taken it.) */
      _noSeat = null;
      const own = !id || id === tabId(), c = own ? null : await claim(id, opts || {});
      if (!own && !c) return false;
      try {
      if (!own && !this.list().some(p => p.id === id) && !storedText(id)) {   // #1233: …or one deleted while it waited for its seat (Use it here, after the other window deleted it)
        if (FM.toast) FM.toast('That project is no longer on this device', 3200); if (FM.home && FM.home.refresh) FM.home.refresh(); return false;
      }
      /* `opts.landing`: the caller is leaving a project that is going (a delete, a workspace being put away), so a refusal
         here must not tell him his open project was kept (#1004 review N2). */
      if (id && !(c && c.got.rec)) {
        try { if (unreadableProject(id, localStorage.getItem('fm.proj.' + id), !!tabId() && !(opts && opts.landing))) return false; }
        catch (e) { if (FM.toast) FM.toast('That project could not be read', 3200); return false; }
      }
      if (FM.tracker && FM.tracker.isPicking && FM.tracker.isPicking()) FM.tracker.cancel();   // drop any tracking overlay from the outgoing project
      if (FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive()) FM.pointEdit.stop();
      if (FM.cropTool && FM.cropTool.isActive && FM.cropTool.isActive()) FM.cropTool.stop();
      if (FM.fillDrag && FM.fillDrag.isActive && FM.fillDrag.isActive()) FM.fillDrag.stop();   // its layer belongs to the outgoing project
      if (FM.maskTool && FM.maskTool.isActive && FM.maskTool.isActive()) FM.maskTool.stop();   // same — and it caches the path it is editing
      if (FM.pause) FM.pause({ unseen: true }); else FM.playing = false;   // stop WebAudio + <video> sound, not just the flag (#r4)
      if (FM.groupContext && FM.exitGroup) FM.exitGroup(true);   // the group view belongs to the outgoing project
      /* queue 690: the flush's answer is READ now. Refused, with work only on screen → ask, BEFORE anything below
         is torn down; Stay returns with the project exactly as it was. (A stale tab also fails the flush, and
         there dropping the local copy is the point, so unsavedOnScreen says no and the switch goes ahead.) */
      /* 1187: …and a clip whose FILE never reached storage is asked about too (landOrAsk), before releaseProjectMedia below
         frees its only copy. One question at most: Leave anyway on the document question has already answered for the clips. */
      const flushed = FM.storage.flushSync();
      if (!(opts && opts.confirmed)) {
        const from = tabId();
        if (!flushed && (await onlyHere())) { if (!(await askLeave())) return false; }
        else if (!(await landOrAsk())) return false;
        /* (review F3) that wait can be seconds long and silent, so another door (a draft committed on the way Home, a collab
           join) may have opened a project meanwhile: this switch is then stale, and must not tear that one down. */
        if (tabId() !== from) return false;
      }
      if (FM.drawTool && FM.drawTool._stop && FM.fullEditor()) FM.drawTool._stop();   // 453 on the road that has no Home in it (a project file or a backup from the cog); after the questions above: Stay keeps the drawing
      if (unsavedOnScreen()) letGo(tabId());   // #1233: he leaves it all the same, or it is being deleted
      this.touchCurrent(true);   // queue 915: a no-op picture while its media are released (makeThumb)
      /* ⚠️ THE SESSION STANDS DOWN HERE, NOT AT history.reset() BELOW (queue 921, spec §12.1 `paused`).
         Everything from the next line to `load()` finishing is a document that belongs to NEITHER
         project: the scene is emptied, then `load()` is awaited for as long as IndexedDB and a media
         hydrate take. reset() is the only thing that reached FM.collab, and it runs at the END of all
         that — while the 100 ms ticker fires right through it. A tick landing in that window diffs a
         full base against an empty live and emits one `lr` per layer, which the host accepts and
         broadcasts: every layer deleted for everyone, the owner's real project autosaved over, and
         then the OTHER project uploaded into the room as the load completes. flushSync above has
         already sent the outgoing project's last edits, so this is the right moment and not a byte
         earlier. (pushLocal carries the matching structural check, so this ordering is not the only
         thing holding the door shut.) */
      /* `force`, because THIS is the caller that knows: the id being left is still the current one, so
         onReset's "is the open project still mine?" guard would answer yes and skip (queue 921 S2). */
      if (FM.collab && FM.collab.onReset) FM.collab.onReset({ force: true });
      FM.releaseProjectMedia(FM.scene.layers);
      _released.clear();   // a different scene from here on — the ids above no longer describe it
      /* queue 936: `open(null)` closes to NO project — the last one deleted, or a draft committed with nothing to go
         back to. Same teardown as a switch; load() then reads nothing and the scene below is a blank that is never saved. */
      try { if (id) localStorage.setItem(CUR_KEY, id); else if (!(opts && opts.stood)) localStorage.removeItem(CUR_KEY); } catch (e) {}
      // Motion Blur (Footage) keeps a per-layer canvas of the previous frame. Those belong to the
      // OUTGOING project's layer ids and nothing else ever clears them (only the exporter did), so
      // the store grew for the whole session and a re-used id could inherit a stranger's frame.
      if (FM.resetMotionFlowCache) FM.resetMotionFlowCache();
      if (FM.releaseScratch) FM.releaseScratch();   // bughunt8 #9, #1095: the outgoing project's plates and planes go back (compositor.js)
      if (FM._pruneFillImages) FM._pruneFillImages(true);   // queue 1009: the outgoing project's fill pictures (compositor.js getFillImage)
      if (FM._resetPlayQuality) FM._resetPlayQuality();   // queue 690: the playback quality learned on the outgoing project is not evidence about this one
      if (FM.viewport) FM.viewport.reset();   // fresh project → fresh view (preview pan/zoom is never saved)
      FM.scene.selectedId = null; FM.scene.selectedIds = []; FM.scene.layers = []; FM.time = 0;
      let ok = false;
      try { ok = await FM.storage.load(id || null, c, true); }   // #1233: by name, the pointer above may not have fitted
      finally { if (_older === '') _older = workHere(); }   // …and the older text as it opened, before he has changed anything
      if (!ok) { FM.scene.project = Object.assign(FM.newScene().project, { name: (this.list().find(p => p.id === id) || {}).name || 'Untitled' }); if (FM.refreshAll) FM.refreshAll(); }
      /* #508: load() has just built the whole screen with nothing chosen. It used to build it for the layer he had chosen when he left, and this line then threw that away and built all of it again, in
         the middle of the slide. What else hangs on a choice (select mode, a layer shown alone, the text editor) is rare here, and still let go this way. */
      if (FM.selectLayer && (FM.scene.selectedId || (FM.scene.selectedIds || []).length || FM.selectMode || (FM.isolate && FM.isolate.id) || (FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive()))) FM.selectLayer(null);
      if (FM.history) FM.history.reset();
      if (FM.warnOversizeProject) FM.warnOversizeProject();
      if (FM.libEditSync) { try { FM.libEditSync(); } catch (e) {} }   // #948 fix 3: a switch from inside the editor re-reads what it is editing
      sayLost();   // #1233
      return true;
      } finally { if (c && c.free) c.free(); }
    },
    /* Resolves the new id, or FALSE when the open project could not be saved and he chose to stay (queue 690):
       asked BEFORE anything is written, so Stay leaves no half-made project behind. */
    async create(opts) {
      opts = opts || {};
      /* 1187: the clip-file question as in open(), asked here because the open() below is confirmed */
      const flushed = FM.storage.flushSync();
      if (!opts.confirmed) {
        const from = tabId();
        if (!flushed && (await onlyHere())) { if (!(await askLeave())) return false; }
        else if (!(await landOrAsk())) return false;
        if (tabId() !== from) return false;   // (review F3) as in open(): another door opened a project during the wait
      }
      this.touchCurrent(true);
      const id = newId('p');
      const fresh = FM.newScene();
      fresh.project.name = opts.name || 'Untitled';
      if (opts.width) fresh.project.width = opts.width;
      if (opts.height) fresh.project.height = opts.height;
      if (opts.fps) fresh.project.fps = Math.max(1, Math.min(120, parseInt(opts.fps, 10) || 30));
      // background: a #rrggbb string paints, null/'' means TRANSPARENT (the compositor skips the fill).
      // Anything else is rejected rather than written into the doc — this value goes straight to fillStyle.
      if ('background' in opts) fresh.project.background = /^#[0-9a-f]{6}$/i.test(String(opts.background || '')) ? opts.background : null;
      clampProjectDims(fresh.project);   // opts can come from an untrusted import (importFile passes obj.project.width/height straight through)
      if (opts.sizePicked) fresh.project.sizePicked = true;   // queue 690 (HUNT-a): he picked this size in New project — the first import must not replace it (FM.addMediaLayer)
      /* WHICH element this workspace is editing (queue 505), stamped on the DOC so it survives a reload
         — the same two-place trick `fromTemplate` uses. Without it the editing session cannot know
         which element it came from, which is the whole reason saving could only ever mint a new one. */
      if (opts.ofElement) fresh.project.ofElement = opts.ofElement;
      /* ⚠️ NOT `ofTemplate` — deliberately. The element twin stamps ofElement on this create-time stub; a template
         must not, because the stub (`layers: []`) is what a crash during hydration leaves on disk, and Home's
         commit reads `project.ofTemplate` to decide whether to write the open doc BACK OVER THE TEMPLATE. With the
         pointer here, a relaunch after such a crash wiped the template to empty (review, 2 Sep). openForEdit puts
         ofTemplate on the project only AFTER the pack is adopted, so a half-hydrated workspace is never committable.
         The INDEX record still carries it (below) for the card's label and the one-workspace-per-template reuse. */
      /* ⚠️ queue 690 (HUNT-d): ON A FULL PHONE THERE IS NO NEW PROJECT, AND IT MUST SAY SO. Both writes below were
         unread, so a store with no room refused them, open() then found neither and said "That project is no longer
         on this device" — untrue, it was never made — and returned false, which this ignored too, handing back the
         new id as if it had worked. Home then pushed into the editor, still showing the project he was already in,
         and his new idea went into the old one. duplicate() learned this in queue 915; create() had not. So: no
         document or no index entry → take back the half that landed (the key was minted a moment ago — nothing of
         his), say plainly there was no room, and answer false, which every caller already reads as "nothing
         changed, stay where you are". */
      const noRoom = () => {
        try { localStorage.removeItem('fm.proj.' + id); } catch (e) {}
        if (FM.toast) FM.toast('Storage full: no room for a new project, so none was made. Delete one you no longer need, then try again.', 6000);
        return false;
      };
      if (!writeJSON('fm.proj.' + id, { project: fresh.project, layers: [], selectedId: null, selectedIds: [] })) return noRoom();
      const idx = this.list().filter(p => !(p && p.id === id));   // #1364: a list built again just now has this one already, from the document above
      /* `elementDraft` marks a project that exists only as a WORKSPACE for building an element (queue
         340). Ezra: *"When you create a new element it just creates a new project"* — and he was right,
         because it does: an element is saved from layers, so something has to hold those layers while
         you draw them. The mistake was letting that workspace land in Projects looking like an ordinary
         project. Flagged here, hidden from the Projects tab, and shown under Elements as a draft. */
      const rec = { id: id, name: fresh.project.name, created: Date.now(), modified: Date.now(), width: fresh.project.width, height: fresh.project.height, fps: fresh.project.fps, duration: fresh.project.duration, thumb: null };
      if (opts.elementDraft) rec.elementDraft = true;
      if (opts.ofElement) rec.ofElement = opts.ofElement;   // …and on the index, so Home can label the card without reading every doc
      if (opts.templateDraft) rec.templateDraft = true;      // a workspace EDITING a template (queue 505 clause 4): hidden from Projects, shown under Templates
      if (opts.ofTemplate) rec.ofTemplate = opts.ofTemplate;
      // #948 fix 2: started from the + card, so going Home saves it as that kind (commitLibDraft). On the INDEX only — the
      // document stays the shape every other workspace has, so nothing that reads, packs, shares or backs up a doc changes.
      if ((opts.libNew === 'element' && opts.elementDraft) || (opts.libNew === 'template' && opts.templateDraft)) rec.libNew = opts.libNew;
      /* 8 Nov (queue 980, sheet 2's pick 2A): THE EDITOR THIS DEVICE OPENS THE NEW PROJECT IN, on its card — the field
         FM.editor.homeFor reads when the open() below rebuilds the timeline, so a project made while he works in Simple
         arrives in Simple with no Full in between. Only Home's two new-project doors pass it (FM.editor.forNew). Only 'simple'
         is written: with no `editor` (every other caller — imports, drafts, the suite) or 'full' the card is exactly today's,
         and a card with no editor already opens in Full. */
      if (opts.editor === 'simple') rec.editor = 'simple';
      idx.unshift(rec);
      if (!this.saveIndex(idx)) return noRoom();
      /* queue 690: asked (or saved) above, and nothing has changed since. Its false (the project vanished in between —
         another window) is read now too: the id of a project that did not open is not a project he is in. */
      if (!(await this.open(id, { confirmed: true }))) return false;
      return id;
    },
    /* ⚠️ queue 915 clause 3: TRUE ONLY WHEN THERE IS A WHOLE COPY. Every write here was unread and the
       function returned nothing, so on a nearly-full phone the doc write failed, the copy was indexed
       anyway, and "X copy · 40 layers" opened EMPTY — while the bulk bar, reading `!== false`, toasted
       "Duplicated 1". He could reasonably delete the original next. So: no doc, stop before the card;
       a clip that could not be copied, take the half-copy back out (every key below is one this call
       minted a moment ago — nothing of his is touched) and say false. */
    async duplicate(id) {
      _dupWhy = null;
      /* bughunt8 #2b: "the OPEN project" is THIS tab's (tabId), not the shared fm.currentProject a second tab moves: with another tab
         on a project of its own, Duplicate here skipped the flush and the copy missed the last 600 ms of edits. */
      const doc = await docNow(id); if (!doc) return false;   // duplicating the OPEN project must copy the last 600ms of edits, not the stale doc (docNow flushes first)
      /* THE BODY IS duplicateFrom (queue 921 S0). Behaviour-identical: `duplicate` still reads the doc off
         disk and still answers true/false; everything below the read happens there. Split because collab
         has two callers that must make the same kind of copy out of a document that is NOT on disk under
         its own key — "Save my version as a copy" after an offline clash (§13.4), and detaching a linked
         copy when a session ends (§12.3). A second copy of this code is a second set of the queue-915.3
         rollback rules to keep in step, and those were paid for once already. */
      return (await this.duplicateFrom(doc, { name: ((this.list().find(p => p.id === id) || {}).name || 'Project') + ' copy', srcIds: [id] })) !== null;
    },
    /* queue 1003: WHY the last duplicate made no copy, beside its true/false (915.3 and the bulk bar read that boolean, so
       it stays a boolean). 'space' when a write was refused for room, 'failed' for anything else (a clip that could not be
       read), null after a whole copy. Home's toast blames storage only on 'space'. A cause still PENDING ({ q0 }, the doc
       write's — see duplicateFrom) is settled here, by the same rule failWhy uses. */
    lastDuplicateWhy() { return _dupWhy && typeof _dupWhy === 'object' ? (_quotaHits !== _dupWhy.q0 ? 'space' : 'failed') : _dupWhy; },
    /* Make a NEW project out of a document — fresh project id, fresh layer ids, its media copied under
       those ids, and the whole half-copy taken back out if any part of it fails (queue 915.3). Returns
       the new project id, or null.
       `opts.name`   the card's name. Default: the source card's name (or the doc's own) + " copy".
       `opts.srcIds` project ids to inherit the card fields and the thumbnail from, first match wins.
                     `duplicate` passes the project it copied; a collab caller holding a document that
                     never had a card of its own passes nothing.
       ⚠️ THE DOCUMENT IS CLONED FIRST. `duplicate` hands over a freshly-parsed doc, but a collab caller
       hands over a live one — reIdLayers rewrites layer ids in place, and doing that to the caller's
       object would re-id the project he is still editing. */
    async duplicateFrom(doc, opts) {
      _dupWhy = null;
      const q0 = _quotaHits;
      const failWhy = () => { _dupWhy = _quotaHits !== q0 ? 'space' : 'failed'; };
      opts = opts || {};
      if (!doc || !doc.project) return null;
      /* #1091: a WATCH-ONLY copy (a Viewer's or Commenter's while the owner has exporting off) is nobody's to copy. This
         is the one copier — Duplicate, the bulk Duplicate and detachLinked all come here — so it refuses here, and a door
         nobody remembered still cannot make the copy his own. */
      const watched = (opts.srcIds || [])[0];
      if (watched && FM.collab && FM.collab.watchOnly && FM.collab.watchOnly(watched)) return null;
      doc = JSON.parse(JSON.stringify(doc));
      const src = (opts.srcIds || []).map(sid => this.list().find(p => p.id === sid)).filter(Boolean)[0] || {};
      const id = (opts.srcIds || [])[0] || null;   // the thumbnail's source, when there is one
      const name = cardName(opts.name || ((src.name || (doc.project && doc.project.name) || 'Project') + ' copy'), 'Project copy');
      const re = reIdLayers(doc.layers || []);
      const nid = newId('p');
      /* ⚠️ THE NAME GOES IN THE DOCUMENT TOO, NOT ONLY ON THE CARD (queue 690, HUNT-c). The copy's doc used to keep the
         ORIGINAL's project.name, and only the index card said "X copy". But every save stamps the card with the doc's
         name (touchCurrent: `e.name = P.name`), so the first time he opened the copy the editor called it X, and back on
         Home both cards read X — the copy he had just changed and the original, indistinguishable, which is exactly
         when the wrong one gets deleted. Every caller's name (Duplicate, bulk Duplicate, collab's "my version", a
         restored checkpoint, a detached linked copy) is the name the new project should carry everywhere. */
      /* queue 1003: the doc write's own line is the Simple editor's (2.4b), which the Full-unchanged lock keeps as it is, so
         its `return null` cannot call failWhy. Its cause stands PENDING across it — lastDuplicateWhy settles it by failWhy's
         rule, any write refused for room since q0 — and is cleared the moment the doc lands. */
      _dupWhy = { q0: q0 };
      const projCopy = Object.assign(JSON.parse(JSON.stringify(doc.project)), { name: name });
      if (FM.remapCommentPins) FM.remapCommentPins(projCopy, doc.layers || [], re.map);   // 2.4b: anchored comment pins follow their layers
      if (!writeJSON('fm.proj.' + nid, { project: projCopy, layers: re.layers, selectedId: null, selectedIds: [] })) return null;
      _dupWhy = null;   // the doc landed: any later failure names its own cause (failWhy)
      FM._mediaBusy = (FM._mediaBusy || 0) + 1;
      const done = (ok) => { FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1); return ok ? nid : null; };
      // index the copy BEFORE the (slow, awaited) media copies — killing the tab mid-copy used to
      // strand an invisible doc that no home card showed and pruneOrphans then gutted
      const idx = this.list().filter(p => !(p && p.id === nid));   // #1364: as in create()
      const card = Object.assign({}, src, { id: nid, name: name, created: Date.now(), modified: Date.now(), layers: re.layers.length, thumb: null });
      /* queue 921 S8 review: A COPY IS NOBODY'S LINKED COPY. `collab` holds a room's sid, key and this device's member
         token; Duplicate on a shared copy handed all of it to a second card, and both then reconnected as the same
         member, each displacing the other. detachLinked stripped it afterwards; every copy is made here. */
      delete card.collab;
      idx.unshift(card);
      if (!this.saveIndex(idx)) { failWhy(); try { localStorage.removeItem('fm.proj.' + nid); } catch (e) {} return done(false); }
      // duplicate the media blobs under the new layer ids so the copy survives deleting the original
      const wrote = [];
      let whole = true;
      let copyDB = null;
      try {
        const db = copyDB = await openDB();
        for (const oldId of Object.keys(re.map)) {
          /* queue 915 phase A: RESOLVED, so a reused clip's pointer is copied as the FILE — this release writes
             no pointers, and a whole copy is one every older build can read. A pointer at a shared copy that is
             gone answers null, like a clip with no record, and is not copied onward. */
          const rec = await idbGetMedia(db, oldId, idbGetChecked);
          if (!rec) continue;
          /* queue 915 phase B: still the FILE, deliberately — a project copy is a whole copy any build can read,
             and it is a rare act next to a tile tap. The `ref` the reader now reports is left behind, so the copy
             is an ordinary record and not half of a pointer. */
          const val = rec.ref ? { file: rec.file, kind: rec.kind, rev: rec.rev || 0 } : rec;
          if (!(await idbPut(db, re.map[oldId], val))) { whole = false; break; }
          wrote.push(re.map[oldId]);
        }
        if (whole && id) { const th = await idbGet(db, 'thumb:' + id); if (th) { await idbPut(db, 'thumb:' + nid, th); _thumbCache.set(nid, th); } }   // copy the card thumbnail too (cosmetic — not part of "whole")
      } catch (e) { whole = false; }
      finally { if (copyDB) { try { copyDB.close(); } catch (e) {} } }
      if (whole) return done(true);
      failWhy();
      try { const db = await openDB(); for (const k of wrote) await idbDel(db, k); await delThumb(db, nid); db.close(); } catch (e) {}
      try { localStorage.removeItem('fm.proj.' + nid); } catch (e) {}
      this.saveIndex(this.list().filter(p => p.id !== nid));
      return done(false);
    },
    /* ═══ THE GUEST'S COPY OF A SHARED PROJECT (queue 921 S2, spec §12.2) ══════════════════════════
     * A guest does not "open the owner's project" — there is no such thing on this device. It gets a
     * NEW project of its own, holding the host's document, with the host's LAYER IDS kept so the ops
     * line up. The link lives on the index entry under `collab`, which is where the secrets go for the
     * same reason the AI key does: localStorage, on this device, never in the document.
     *
     * ⚠️ THE SANITISE HAPPENS HERE, not at the call site. §12.2 lists it as step 2 of the join flow and
     * `createLinked` as step 3, which makes "we sanitised it" something a future caller has to
     * remember — and this repo's rule is that anything important enough to forget is structural. The
     * host has already normalised at arm (§7.3), so on a well-behaved room this changes nothing; the
     * point is the room that is not well behaved. Everything a peer sends is untrusted (§14.9).
     *
     * Returns the new project id, or null if the write failed (a full device). */
    createLinked(meta, D) {
      if (!D || !cmtObj(D.project) || !Array.isArray(D.layers) || hasUnsafeSceneNesting(D.project, D.layers)) return null;
      const m = meta || {}, ids = new Set();
      const project = JSON.parse(JSON.stringify(D.project));
      // #1106: an empty entry was saved with the copy, and its card counted it. Nor one with no name a later change could reach it by, or the second of two of one name.
      // Every other one, however many there are (#1296, L85): a layer the copy lacks is one this device deleted, and the owner lost each layer past the first 2000 the moment a friend joined.
      const layers = JSON.parse(JSON.stringify(realLayers(D).filter(l => cmtId(l.id) && !ids.has(l.id) && !!ids.add(l.id))));
      sanitizeImportedLayers(layers);
      if (FM.repairParentCycles) FM.repairParentCycles(layers);
      clampProjectDims(project);
      const gpid = newId('p');
      if (!writeJSON('fm.proj.' + gpid, { rev: 1, project: project, layers: layers, selectedId: null, selectedIds: [] })) return null;
      const idx = this.list().filter(p => !(p && p.id === gpid));   // #1364: as in create()
      const rec = {
        id: gpid, name: project.name || m.name || 'Shared project',
        created: Date.now(), modified: Date.now(),
        width: project.width, height: project.height, fps: project.fps, duration: project.duration,
        layers: layers.length, thumb: null,
        collab: {
          v: 1, sid: m.sid || null, sk: m.sk || null,
          hostName: m.hostName || '', hostColor: m.hostColor || '#888888',
          mid: m.mid || null, tok: m.tok || null, role: m.role || 'editor',
          /* S6: the id the owner files this device's token under, and the room code when that is how it
             came in — with sid/sk (a link) they are everything a reconnect needs to find the room again. */
          rid: m.rid || null, code: m.code || null,
          /* S6 review: the members-only topic a reconnect goes through — never the link or the code. */
          hub: m.hub || null,
          joined: Date.now(), epoch: m.epoch || null, seq: m.seq || 0, cid: 0
        }
      };
      idx.unshift(rec);
      if (!this.saveIndex(idx)) { try { localStorage.removeItem('fm.proj.' + gpid); } catch (e) {} return null; }
      return gpid;
    },
    /* S6: note something about a linked copy's room on its card — that the owner ended it or removed this
       device (so the next open detaches it rather than dialling a room that will never answer), or when it
       last reached the owner. Only the listed keys, only on a card that IS a linked copy: this is the one
       place outside createLinked that writes the record holding the room's secrets. */
    patchCollab(id, patch) {
      const idx = this.list();
      const e = idx.find(p => p.id === id);
      if (!e || !e.collab || !patch) return false;
      ['ended', 'seen'].forEach(k => { if (k in patch) e.collab[k] = patch[k]; });
      /* #1091: this device's role in the room and the owner's export switch as last heard, so a watch-only copy stays
         watch-only with no session (FM.collab.watchOnly). Only the three roles, and only a boolean. */
      if (patch.role === 'editor' || patch.role === 'commenter' || patch.role === 'viewer') e.collab.role = patch.role;
      if (typeof patch.roExport === 'boolean') e.collab.roExport = patch.roExport;
      return this.saveIndex(idx);
    },
    /* §12.3: the linked copy stops being linked and becomes HIS. New project id, NEW LAYER IDS (that is
     * the whole point — the ids were the host's, and two projects on one device holding the same layer
     * ids is what the same-device refusal in §12.2 exists to catch), media copied under them.
     *
     * ⚠️ IT GOES THROUGH duplicateFrom, which is queue 915.3's rollback: a half-copy on a full device
     * is taken back out rather than indexed. Detach must never be able to leave him with two broken
     * projects where he had one working one — this is the path that runs when the owner stops sharing,
     * i.e. when he is NOT looking at the screen.
     * The linked copy is removed only AFTER the new one is whole. Returns the new pid, or null. */
    async detachLinked(gpid) { return (await whileFree(gpid, 'changed', () => this._detach(gpid))) || null; },   // #1233: not while another window has it open
    async _detach(gpid) {
      /* ⚠️ THE SAME FIRST LINE `duplicate()` CARRIES, AND FOR THE SAME REASON (queue 921): this copies
         the doc ON DISK and then DELETES the project that still held the newer content in memory, so
         without the flush everything edited since the last 600 ms autosave is gone — silently, and
         into a project that no longer exists. The window is not capped at 600 ms either: every edit
         restarts that timer, so during continuous work the doc stays stale indefinitely, and "the
         owner stopped sharing" arrives when he is not looking at the screen. Inside the function
         rather than at the call sites, for the reason `createLinked`'s own note gives. */
      const doc = await docNow(gpid);   // docNow flushes the copy THIS tab has open (bughunt8 #2b: not the shared pointer)
      if (!doc) return null;
      const src = this.list().find(p => p.id === gpid) || {};
      const nid = await this.duplicateFrom(doc, { name: src.name || (doc.project && doc.project.name) || 'Shared project', srcIds: [gpid] });
      if (!nid) return null;
      /* The copy inherited the source card's fields — including `collab`, which would make a project
         that is nobody's copy of anything look linked, and would hand its sid and key to a brand-new
         project the host has never heard of. */
      const idx = this.list();
      const e = idx.find(p => p.id === nid);
      if (e) { delete e.collab; this.saveIndex(idx); }
      /* bughunt8 #2b: open in THIS tab, not named by the shared pointer: with another tab elsewhere, the copy this tab had open was
         deleted under it and it was never moved onto his own copy; with the linked copy open in another tab, this tab was taken off
         its own project. */
      const wasOpen = tabId() === gpid;
      await this.remove(gpid);
      if (wasOpen && tabId() !== nid) await this.open(nid);
      return nid;
    },
    /* #1233: the project open here takes its name at once. Any other: while no other window has it open, and its text before its card (renameClosed). False: not done, and said. */
    async rename(id, name) {
      const was = cardOf(id); if (!was) return false;
      name = cardName(name, was.name || 'Untitled');
      const here = () => id === tabId() && !_stale;   // with an older copy on this screen, the newest text gets the name, as for a project that is closed
      if (!here() && !(await inLine(id, () => here() || whileFree(id, 'renamed', () => renameClosed(id, name))))) return false;
      const idx = this.list(); const e = idx.find(p => p.id === id); if (!e) return false;
      e.name = name; e.modified = Date.now(); this.saveIndex(idx);   // renaming is a real change → bumps list order
      /* THIS tab's open project (queue 936 review's rule), not the shared pointer another window can move — and
         queue 690 (hunt 5): into its undo history as well, or the next Undo inside puts the old name back. */
      if (id === tabId()) {
        FM.scene.project.name = name;
        if (FM.history && FM.history.renameProject) FM.history.renameProject(name);
        if (FM.refreshAll) FM.refreshAll();
        FM.storage.save();   // …and into its document now, like any other change: at a new number (queue 690 hunt-5 review), and in a full store into the spare copy (#1233)
      }
      return true;
    },
    /* ═══ DISCARD A DRAFT WITHOUT EVER MINTING A PROJECT (queue 505).
       `remove()` below deliberately opens another project — or CREATES an "Untitled" — when you delete
       the one that is currently open. That is right for a project you chose to delete, and exactly
       wrong here: tidying away an element's workspace must never manufacture the very thing he is
       complaining about. So this deletion has no such branch, and is only safe on a draft that is NOT
       current — every caller switches away first, and this refuses if that was not done. */
    async discardDraft(id) {
      /* bughunt8 #2b: "current" is the draft THIS tab has open (tabId). Asked of the shared pointer, a draft open here was deleted
         (its doc and its clips) whenever another tab had opened something since, and one open only in another tab was refused. */
      if (!id || id === tabId()) return false;
      return whileFree(id, 'deleted', () => this._discard(id));   // #1233: not while another window has it open
    },
    async _discard(id) {
      const doc = readJSON('fm.proj.' + id, null), sp = await spareDocs(id, false, true);   // #1233: the clips only its spare copy lists go with it
      try {
        const db = await openDB();
        const libKeys = new Set(FM.mediaLib && FM.mediaLib.keys ? FM.mediaLib.keys() : []);
        let copied = null; try { copied = await clipHeld(db); } catch (e) {}   // #1412
        if (copied && libKnown()) for (const l of realLayers(doc).concat(realLayers(sp.own))) { if (l.id && !libKeys.has(l.id) && !copied.has(l.id)) await idbDel(db, l.id); }   // #1106
        await delThumb(db, id);
        db.close();
      } catch (e) {}
      try { localStorage.removeItem('fm.proj.' + id); } catch (e) {}
      await spareForget(id);   // #1233
      try { localStorage.removeItem('fm.unreadable.' + id); } catch (e) {}
      this.saveIndex(this.list().filter(p => p.id !== id));
      return true;
    },
    /* DELETE A DRAFT EVEN WHEN IT IS THE ONE YOU HAVE OPEN (queue 617 clause 4).
     * Ezra: *"You have to manually delete them you can't do the select delete, I figured it out"* …
     * *"But as long as there's one left I can't delete it"*.
     * He was exactly right, and the cause is one line: `discardDraft` returns false for the draft THIS
     * tab has open (`tabId()`; until bughunt8 #2b it asked `curId()`, the shared pointer), by design,
     * because deleting the document open here leaves the editor on a project with no card (when this
     * was written, the pointer dangled and the next boot minted "My project"). So he could delete his
     * way down the list and the last one — whichever he happened to have open — refused forever, with
     * a toast telling HIM to go and open something else first.
     * ⚠️ THE ORDER IS THE WHOLE TRICK, and `commitDraft` below already learned it the hard way: switch
     * away FIRST, then discard. The other order simply leaves the draft behind.
     * ⚠️ AND `remove()` IS NOT THE ANSWER, tempting as it looks. It handles the current project by
     * opening another one OR MINTING AN "Untitled" — and manufacturing a project while deleting one is
     * the exact failure queue 505 was about.
     * Landing preference: a real project first, then any other project INCLUDING another draft. That
     * second fallback is what actually unblocks him — his screenshot is six drafts and nothing else,
     * so a real-projects-only rule would refuse on all six and reproduce the bug it is fixing.
     * ⚠️ AND IT HAS TO LIVE IN `FM.projects`, NOT `FM.elements`. Written first beside `commitDraft`,
     * which does this same switch-away dance — but commitDraft is a method of FM.elements and reaches
     * across with an explicit `FM.projects.discardDraft(pid)`. Pasted there, this one's `this.list()`
     * and `this.open()` silently addressed the wrong object, and `FM.projects.discardDraftAnyway` did
     * not exist at all. Caught by CALLING it in the browser, not by reading the diff.
     * If there is genuinely nowhere to land — this is the last project he has — it still refuses, and
     * the caller says so in words he can act on. */
    async discardDraftAnyway(id) {
      if (!id) return { ok: false, why: 'noid' };
      if (id !== tabId()) return { ok: await this.discardDraft(id), why: '' };   // bughunt8 #2b: open in THIS tab, not named by the shared pointer
      if (FM.storage && FM.storage.flushSync) FM.storage.flushSync();
      const others = this.list().filter(p => p.id !== id);
      let target = (others.filter(p => !p.elementDraft && !p.templateDraft)[0] || others[0] || {}).id || null;
      /* queue 936: the last one can go too — "nothing open" is a real state now, so there is somewhere to land.
         confirmed (queue 690): the draft being left is the one being discarded.
         #1004 review F3: a landing that cannot be read is refused with nothing torn down, so the draft stayed open and
         discardDraft refused it, every time, for as long as that project stayed unreadable. Close to nothing instead. */
      if (target && (await this.open(target, { confirmed: true, landing: true })) === false) target = null;
      if (!target) await this.open(null, { confirmed: true });
      const ok = await this.discardDraft(id);
      if (!target) landOnHome();
      return { ok: ok, why: ok ? '' : 'refused' };
    },
    /* #1233: not while another window has it open: false, and said. `first`: what has to happen before it goes and only when it goes (Home ends the sharing of it) */
    async remove(id, first) { return whileFree(id, 'deleted', () => { if (typeof first === 'function') first(); return this._remove(id); }); },
    async _remove(id) {
      const doc = readJSON('fm.proj.' + id, null), sp = await spareDocs(id, false, true);   // #1233: the spare copies: this project's own, whose clips go too, and the others', whose clips stay
      try {
        const db = await openDB();
        // Deleting a project deletes ITS media — except any blob the Media library is holding on
        // to. This path never goes through pruneOrphans, so it needs the same keep-set: without it,
        // deleting the project you imported a file into would silently gut the library grid.
        const libKeys = new Set(FM.mediaLib && FM.mediaLib.keys ? FM.mediaLib.keys() : []);
        /* ═══ …AND NEVER A RECORD ANOTHER DOCUMENT STILL POINTS AT (queue 921 S0, spec §24) ═════════
         * This loop deletes one blob per layer id in the doc, on the assumption that a layer id belongs
         * to exactly one project — true while every copy re-ids (duplicate does), and NOT true once a
         * collab guest holds a LINKED copy, which carries the host's layer ids on purpose so the ops
         * line up. Deleting either project would then blank the other one's clips, permanently, with no
         * error. The keep-set is every layer id in every OTHER stored project doc, plus the live scene
         * when the project being removed is not the open one (its doc can be up to 600ms stale).
         * Checkpoints count too: `collab:ckpt:*` is the save point a session can be rolled back to, so a
         * record it names is still reachable — and the ones belonging to THIS project are going below. */
        const elsewhere = new Set();
        sp.docs.forEach(d => realLayers(d.doc).forEach(l => { if (l.id) elsewhere.add(l.id); }));
        let known = sp.all && libKnown();   // #1049: with another project, a save point or the Media library's list (#1364) that cannot be read, what still points at these files is not known: they stay, and the start-up sweep takes them once it is
        for (let i = 0; i < localStorage.length; i++) {
          const lk = localStorage.key(i);
          if (!lk || lk.indexOf('fm.proj.') !== 0 || lk.slice(8) === id) continue;
          const d = readJSON(lk, null);
          if (d && Array.isArray(d.layers)) d.layers.forEach(l => { if (l && l.id) elsewhere.add(l.id); });
          if (unreadableDoc(lk.slice(8))) known = false;
        }
        if (id !== tabId()) ((FM.scene && FM.scene.layers) || []).forEach(l => { if (l && l.id) elsewhere.add(l.id); });   // bughunt8 #2b: the live scene is THIS tab's project
        try { (await clipHeld(db)).forEach(lid => elsewhere.add(lid)); } catch (e) { known = false; }   // #1412: …nor one that what he copied last names
        const ckptPrefix = 'collab:ckpt:' + id + ':';
        let allKeys = [];
        try { allKeys = await idbKeysChecked(db); } catch (e) { known = false; }   // a listing that failed names no save point, and that is not "there are none"
        for (const k of allKeys) {
          if (typeof k !== 'string' || k.indexOf('collab:ckpt:') !== 0 || k.indexOf(ckptPrefix) === 0) continue;
          try { ckptLayerIds(await idbGetChecked(db, k)).forEach(lid => elsewhere.add(lid)); } catch (e) { known = false; }
        }
        if (known) for (const l of realLayers(doc).concat(realLayers(sp.own))) { if (l.id && !libKeys.has(l.id) && !elsewhere.has(l.id)) await idbDel(db, l.id); }   // #1106: past a stray entry too, or the throw left every file behind
        // this project's own collab records go with it (spec §12.4): the checkpoints…
        for (const k of allKeys) { if (typeof k === 'string' && k.indexOf(ckptPrefix) === 0) await idbDel(db, k); }
        /* …and a guest's persisted base, which §12.4's own table collects on "copy detached or
           removed" and which nothing ever did. `collab.bridge.dropBase` was written for exactly this
           and has no caller anywhere, so every join-then-leave left a whole document behind in the
           media store with no rule that could name it again — `pruneOrphans` is taught to skip
           everything under `collab:`. Deleting it HERE rather than at the two call sites means a
           future caller that removes a project cannot forget (queue 921). */
        await idbDel(db, 'collab:base:' + id);
        await delThumb(db, id);
        db.close();
      } catch (e) {}
      try { localStorage.removeItem('fm.collab.host.' + id); } catch (e) {}   // …and the room it was shared from
      try { localStorage.removeItem('fm.collab.had.' + id); } catch (e) {}   // …and the layers its room had handed on (js/collab-bridge.js saveRoomIds)
      try { localStorage.removeItem('fm.proj.' + id); } catch (e) {}
      try { localStorage.removeItem('fm.unreadable.' + id); } catch (e) {}
      this.saveIndex(this.list().filter(p => p.id !== id));
      /* bughunt8 #2b: the project THIS tab has open (tabId), not the shared fm.currentProject. Asked of the pointer, deleting the
         project open here while another tab was elsewhere left this tab on it (its next save wrote the doc back with no card), and
         deleting the one another tab had opened last took this tab off its own project. */
      if (id === tabId()) {
        /* ⚠️ queue 834 (u7): A DRAFT WORKSPACE IS NOT SOMEWHERE TO LAND. `list()` includes the hidden
           workspaces that an element or a template is edited in, so deleting the project you had open
           could quietly drop you INSIDE one — nothing on Home shows as open, and anything you then add
           is saved back over that element or template when you leave. The three sibling paths that pick
           a landing project (js/storage.js:1687, :2036, :2220) all filter these out; this one did not.
           No `|| any draft` fallback on purpose: with no real project left, a NEW one is the honest
           answer, and that branch already exists below. */
        const rest = this.list().filter(p => !p.elementDraft && !p.templateDraft);
        // confirmed (queue 690): the project being left is the one he just deleted — nothing to ask about
        if (rest.length) {
          if ((await this.open(rest[0].id, { confirmed: true, landing: true })) === false) {
            await this.open(null, { confirmed: true }); landOnHome();   // #1004: a refused landing must not leave the deleted project writable
          }
        }
        else { await this.open(null, { confirmed: true }); landOnHome(); }   // queue 936: the last one gone → the empty Projects tab, not a new "Untitled"
        // open()/create() flushSync'd BEFORE switching CUR_KEY, resurrecting the deleted doc as an
        // unindexed localStorage orphan that leaks quota forever — remove it (again) now. (#r2)
        try { localStorage.removeItem('fm.proj.' + id); localStorage.removeItem('fm.proj.default'); } catch (e) {}
      }
      await spareForget(id);   // #1233: last, for the same reason
    },
    // Boot sweep: delete IDB media keys that belong to no project doc and no template/element pack.
    // Race-hardened: stands down entirely while a pack hydration/duplicate is writing media, and
    // re-verifies every candidate against a FRESH keep-set (plus the live media registry) right
    // before deleting — the classic mark-and-sweep window shrinks from the whole scan to ~0.
    async pruneOrphans() {
      try {
        if (FM._mediaBusy) return;   // media writes in flight — sweep again next boot
        /* An interrupted export's saved chunks live in this store too, and belong to no layer, no
         * project and no media-library entry — so the keep-set below reads them as orphans and deletes
         * them at the first boot after a crash, which is the exact boot on which they are the point.
         * They are exempted from the scan (see the prefix list) and reaped by their own rules instead.
         * #1004 review F1: this stays ABOVE the unreadable-doc gate below. It reads only `xr:` records, never a project
         * doc, so an unreadable doc says nothing about whether it is safe, and behind the gate up to 512 MB of stale
         * export scratch stayed on the device for as long as that doc did. */
        if (FM.exportResume && FM.exportResume.sweep) { try { await FM.exportResume.sweep(); } catch (e) {} }
        /* #1233: nothing is swept while another window has a project open, nor while what a spare copy may name is not known. Asked again before anything goes. */
        const projIds = new Set();   // EVERY stored project doc — scanned from localStorage, not just the index (an unindexed doc's media must never be mass-deleted) — and every one with a spare copy (#1233)
        const spareKeep = async tidy => {
          const o = await elsewhere(), r = o && o.size ? { all: false } : await spareDocs(null, tidy);
          if (r.all) r.docs.forEach(d => projIds.add(d.id));
          return r.all ? new Set(r.docs.flatMap(d => realLayers(d.doc).map(l => l.id))) : null;
        };
        const spared = await spareKeep(true);
        if (!spared) return;
        const collectKeep = () => {
          const keep = new Set();
          for (let i = 0; i < localStorage.length; i++) {
            const lk = localStorage.key(i);
            if (lk && lk.indexOf('fm.proj.') === 0) {
              projIds.add(lk.slice(8));
              const raw = localStorage.getItem(lk);
              let d = null; try { d = raw ? JSON.parse(raw) : null; } catch (e) {}
              if (raw && (!d || !d.project)) return null;   // #1005: unknown references — delete nothing this boot
              if (d && Array.isArray(d.layers)) d.layers.forEach(l => { if (l) keep.add(l.id); });
            }
          }
          FM.scene.layers.forEach(l => keep.add(l.id));
          // The Media library points at blobs by the id of the layer that first imported them, so a
          // file stays available after the project that introduced it is deleted. Without this the
          // library would quietly rot to broken tiles at the next boot.
          if (FM.mediaLib && FM.mediaLib.keys) FM.mediaLib.keys().forEach(k => keep.add(k));
          return keep;
        };
        const keep = collectKeep();
        indexCardless();   // #1005 (finding 2), #1364: a stored project that no card lists gets one
        if (!keep) return;   // #1005: delete nothing
        /* ⚠️ queue 921 S0: A SAVE POINT IS A REFERENCE (spec §12.4, §24). `collab:ckpt:*` holds the
           document as it was before a share started, so every layer id inside one is still reachable
           through "Earlier versions…" — and collectKeep above only reads `fm.proj.*`, which a checkpoint
           is not. Without this, the first boot after a session gutted exactly the media the save point
           exists to bring back. Read once here and folded into BOTH keep-sets below, because the delete
           pass re-collects and would otherwise have forgotten them again. */
        const ckptKeep = new Set();
        // the three index-backed prefixes, so an unreferenced pack can finally be collected
        const packLists = () => [['tpl:', TPL_INDEX], ['elem:', ELEM_INDEX], ['font:', FONT_INDEX]].map(p => ({ head: p[0], list: p[1], ids: listedIds(p[1]) }));
        const packOf = (lists, k) => lists.find(p => typeof k === 'string' && k.indexOf(p.head) === 0);
        const packKept = (p, k) => !p.ids || p.ids.has(k.slice(p.head.length));   // #1049: a list that cannot be read keeps every file of its kind
        tendLists();   // #1375 (e)
        const packs = packLists();
        /* #1364: …AND A FILE THAT NOTHING NAMES MAY BE ONE THE MEDIA LIBRARY'S LIST NAMED. While that list cannot be read (`lib` is null) none of them goes,
           only what is never the library's. `found`: the files that stay for want of a name, under the list that may have had it (filesAgain). */
        const lib = listedIds(MEDIA_INDEX), neverLib = k => /^(prev|libthumb|thumb|tpl|elem|font):/.test(k), found = {};
        const stays = (list, id, key) => { (found[list] = found[list] || []).push({ id: id, key: key }); };
        const db = await openDB();
        const candidates = [];
        let all = null; try { all = await idbKeysChecked(db); } catch (e) {}   // a listing that failed is not an empty store (#1375 (e) goes by what it shows)
        for (const k of all || []) {
          /* These prefixes used to be skipped OUTRIGHT, which is why a pack whose index write failed
             could never be reclaimed. Cross-check them against their index instead: a 'tpl:'/'elem:'/
             'font:' pack that nothing references is exactly the orphan this sweep is for. The other
             two prefixes stay unconditional — libthumb2 is the media library's own cache and xr is the
             export-resume scratch, and neither has an index here to check against. */
          if (typeof k === 'string' && (k.indexOf('libthumb2:') === 0 || k.indexOf('xr:') === 0)) continue;
          /* ⚠️ queue 915: A SHARED COPY IS NEVER A CANDIDATE. Reused clips in any project are pointers at
             'lib:<mid>' (phase B writes them), and whether one is still used can only be told by reading every
             record, every pack and every clip in memory. Keeping them all is the only answer that cannot blank
             a clip; collecting the truly unused ones is a later, separately reviewed step. Leaking one is the
             accepted cost. (idbDel refuses them as well; this keeps them out of the list so nothing even tries.) */
          if (isLibKey(k)) { if (!lib && !keep.has(k)) stays(MEDIA_INDEX, k, k); continue; }   // …though while the library's list is damaged it may have been in it
          /* queue 921 S0: NOTHING UNDER `collab:` IS EVER A CANDIDATE (spec §4.2, §12.4). Three kinds
             live there — the pre-session checkpoints, a guest's confirmed base, and part-received media —
             and none of them is named by a project doc, so this sweep would read every one as an orphan
             and delete it at the next boot: the save point, the offline recovery point and a half-arrived
             file. They are collected by their own rules (FM.collab.gc), with the knowledge to do it. */
          if (k === CLIP_KEY) {   // #1412: the last copy, and with it every file it names
            let c; try { c = await idbGetChecked(db, k); } catch (e) { db.close(); return; }   // …what it names is not known, so nothing is deleted this time
            if (!clipOld(c)) clipFiles(c).forEach(id => ckptKeep.add(id));
            else await clipTurn(async d => { if (clipOld(await idbGetChecked(d, CLIP_KEY))) await idbDel(d, CLIP_KEY); return true; });   // in its turn, and asked again: he may have copied something meanwhile
            continue;
          }
          if (typeof k === 'string' && k.indexOf('collab:') === 0) {
            if (k.indexOf('collab:ckpt:') === 0) {
              let point; try { point = await idbGetChecked(db, k); } catch (e) { db.close(); return; }   // #1049: what a save point names is not known, so nothing is deleted this time
              ckptLayerIds(point).forEach(id => ckptKeep.add(id));
            }
            continue;
          }
          const pack = packOf(packs, k);
          if (pack) { if (!packKept(pack, k)) candidates.push(k); else if (!pack.ids) stays(pack.list, k.slice(pack.head.length), k); continue; }
          // project-card thumbnails are keyed 'thumb:<projectId>' — they were being treated as
          // orphans and wiped at EVERY boot; only a deleted project's thumb is really an orphan
          if (typeof k === 'string' && k.indexOf('thumb:') === 0) { if (projIds.has(k.slice(6))) continue; candidates.push(k); continue; }
          if (keep.has(k) || spared.has(k)) continue;
          if (neverLib(k) || (lib && !lib.has(k))) candidates.push(k); else if (!lib) stays(MEDIA_INDEX, k, k);
        }
        if (all && !FM._mediaBusy) for (const list of [TPL_INDEX, ELEM_INDEX, FONT_INDEX, MEDIA_INDEX]) await filesAgain(db, list, (found[list] || []).filter(f => !ckptKeep.has(f.id)));   // #1375 (e)
        if (candidates.length) {
          if (FM._mediaBusy) { db.close(); return; }   // something started writing mid-scan
          const spared2 = await spareKeep(false);       // …and the spare copies (#1233), before the two below: it is the one that waits
          if (!spared2) { db.close(); return; }
          const keep2 = collectKeep();                  // fresh snapshot at delete time
          if (!keep2) { db.close(); indexCardless(); return; }
          const packs2 = packLists(), lib2 = listedIds(MEDIA_INDEX);   // …and the lists again, the same way (#1049, #1364)
          for (const k of candidates) {
            const pack = packOf(packs2, k);
            if (pack && packKept(pack, k)) continue;    // saved since the scan
            if (!neverLib(k) && (!lib2 || lib2.has(k))) continue;   // the library's list was damaged since the scan
            if (keep2.has(k) || spared2.has(k) || ckptKeep.has(k) || FM.media.get(k)) continue;   // referenced since the scan / by a collab save point (queue 921 S0) / live in memory
            await idbDel(db, k);
          }
        }
        db.close();
      } catch (e) {}
    },
  };

  /* ═══ ONE PACKER FOR BOTH LIBRARIES (queue 505 clause 4) ═══════════════════════════════════════
   * Templates and elements are the same object in two stores: a set of layers plus the media files
   * they reference, keyed by layer id. Four routes built that pack with four copies of the same
   * media-gathering loop — `templates.save`, `templates.updateFrom`, `elements.saveFromProject` and
   * `elements.updateFrom` — and the entry for this queue item says why that matters: *"Do not copy the
   * element code across. If both stores end up with a hand-copied round trip, the next bug has to be
   * fixed twice."* It already had to be: the memory-vs-IDB rule below is subtle (a CLOSED project's
   * files are only in IndexedDB, the OPEN one's are only in memory until it flushes) and getting it
   * wrong loses the media silently.
   * `wantProject` is the one real difference: a template carries the project object so it can become a
   * new project, an element carries only layers because it is dropped INTO one. */
  function elementCanvasOf(P) {
    return (P && P.width > 0 && P.height > 0) ? { width: P.width, height: P.height } : null;
  }
  async function packFromProject(projectId, wantProject, forTemplate) {
    /* bughunt8 #2 (the refuter's N2): "the open project" is THIS tab's (tabId), not the shared fm.currentProject. With a second tab
       on another project, packing this tab's open project skipped the flush and read its clips from IndexedDB alone, so the pack
       missed the last 600 ms of edits and any clip not stored yet (Back up every project, Home's Save as template / element). */
    const id = projectId || tabId();
    /* #1091: a watch-only copy is never packed — not into a template, an element or a backup (each caller already says
       when there is nothing to pack, and the backup names it as not included). */
    if (FM.collab && FM.collab.watchOnly && FM.collab.watchOnly(id)) return null;
    const doc = await docNow(id); if (!doc) return null;     // what he just saw: docNow flushes first (#1233: and reads the spare copy while that is the newest)
    /* ⚠️ AN EMPTY LAYER LIST IS NOT THE PACKER'S BUSINESS, and assuming it was broke template saving
       the moment these four routes were merged. An ELEMENT with no layers is meaningless, so
       `elements.*` refuses it. A TEMPLATE with no layers is a legitimate blank starting point — a size,
       a duration, a background — and `templates.save` has always allowed it. Two tests caught it
       instantly. The refusal belongs to the caller that has an opinion, not to the shared step. */
    const layers = realLayers(doc);   // #1106
    const pack = { layers: JSON.parse(JSON.stringify(layers)), media: {} };
    if (wantProject) {
      pack.project = JSON.parse(JSON.stringify(doc.project));
      /* A TEMPLATE MUST NOT CARRY THE NOTES (queue 214) — "I want each projects notes only for that
         project" — nor the came-from pointer (queue 408), which would make an update loop. Stripped
         here so both the save and the update route obey it; the update route used to inherit this only
         by going through save(), which is exactly the coupling this helper replaces. */
      delete pack.project.notes;
      delete pack.project.fromTemplate;
      /* …NOR THE EDITING SESSION'S OWN POINTERS (queue 505 clause 4). A template draft's doc carries
         `ofTemplate` and `returnTo` so Home knows where to write back and where to land. If they were
         packed, every project later made FROM that template would arrive believing it was a template
         edit, and coming Home would write the project back over the template. Stripped at the one
         place both save routes pass through. */
      delete pack.project.ofTemplate;
      delete pack.project.ofElement;
      delete pack.project.returnTo;
      /* …NOR SIMPLE'S LINK SWITCH (#1243 S34 A, review L2-10, 11 Nov). Links off is how he was working in THAT project, a session's
         read and not part of what the template is; carried, it changed how the pack is read when inserted and turned the links off in
         every project made from it. ONLY ON THE TWO TEMPLATE ROUTES (`forTemplate`: templates.save and templates.updateFrom; the 11 Nov
         verifiers' V1): this packer also builds Back up every project, and there the switch IS that project's own state — stripped, a
         project backed up with the links off came back with them on, and the next trim carried titles he had left where they were. */
      if (forTemplate && pack.project && pack.project.sm && typeof pack.project.sm === 'object') {
        delete pack.project.sm.unlinked;
        if (!Object.keys(pack.project.sm).length) delete pack.project.sm;
      }
    } else {
      /* AN ELEMENT CARRIES THE SIZE OF THE CANVAS IT WAS MADE ON (queue 690, HUNT-e). Its layers keep
         absolute positions, so without this the workspace that opens it for editing has to guess a size —
         and it guessed a 1080 x 1080 square every time. His canvas is a 1080 x 1920 phone: a lower-third
         made there sits at y 1574, 494 px below the square's bottom edge, and he got an empty black box.
         Only the two numbers travel — not the project, which is exactly what an element is not. */
      pack.canvas = elementCanvasOf(doc.project);
    }
    let db = null;
    try {
      db = await openDB();
      for (const l of pack.layers) {
        const mem = (id === tabId()) ? FM.media.get(l.id) : null;   // bughunt8 #2: this tab's clips are the ones in memory
        if (mem && mem.file) pack.media[l.id] = { file: mem.file, kind: mem.kind };
        else { const rec = await idbGetMedia(db, l.id, idbGetChecked); if (rec && rec.file) pack.media[l.id] = { file: rec.file, kind: rec.kind }; }   // queue 915 phase A: a pack (template, element, backup) carries the FILE, never a pointer into this device's store
      }
    } catch (e) { return null; } finally { if (db) { try { db.close(); } catch (e) {} } }   // #1233: a read that failed is no pack: a template, an element or a backup without that clip would say nothing of it
    return { pack: pack, srcId: id };
  }
  FM._packFromProject = packFromProject;   // seam: the suite drives the real packer, not a copy

  /* ═══ START ONE FROM SCRATCH (#948, the + card on Templates and Elements) ═════════════════════════════════════════
     A template or an element is saved FROM layers, so something has to hold the layers while he builds them: a
     workspace — the same hidden draft "Build a new one…" always made (elementDraft / templateDraft, queue 340), hidden
     from Projects and listed under its own tab. What this adds is the size he picked on the card's shape chips, the
     transparent canvas an element wants, and `returnTo` — the project he was in, so leaving lands him back there, as
     openForEdit already does for an existing one. Resolves the new id, FALSE when he chose to stay in a project that
     could not be saved (queue 690), or null. */
  async function startLibDraft(kind, name, size) {
    const returnTo = tabId();   // THIS tab's project, or none (queue 936) — never another window's
    const w = size && +size.width > 0 ? Math.round(+size.width) : 1080, h = size && +size.height > 0 ? Math.round(+size.height) : 1080;
    const opts = { name: String(name || '').trim() || (kind === 'element' ? 'Element' : 'Template'), width: w, height: h, libNew: kind };   // libNew: #948 fix 2, below
    /* an element's canvas is clear: it drops onto whatever is under it */
    if (kind === 'element') { opts.elementDraft = true; opts.background = null; }
    else opts.templateDraft = true;
    const pid = await FM.projects.create(opts);
    if (!pid) return pid;
    if (returnTo && returnTo !== pid && FM.scene && FM.scene.project) FM.scene.project.returnTo = returnTo;
    if (FM.history) FM.history.reset();
    if (FM.storage) { FM.storage.markDirty(); await FM.storage.save(); }
    return pid;
  }
  /* ═══ …AND IT SAVES ITSELF WHEN HE GOES HOME (#948 fix 2) ═══════════════════════════════════════════════════════════
     The list sent with the 948 sheet, item 2: "A new element is really a hidden project. It only becomes an element if
     you remember ⋯ → Save as element. Until then it sits in Elements as a draft." — fix: "it saves itself as an element
     when you leave, the way editing an existing one already does". So this is commitDraft's twin for a workspace the +
     card started (its index record carries `libNew`), called from the same funnel, Home opening, in the same order:
       1. only THIS tab's open workspace, and only one the + started — an older draft (no `libNew`: "Build a new one…"
          before #948, or a workspace an old version left behind) is left exactly as it is, still a draft with its
          ⋯ → Save as element / template, because nothing can tell a sketch he never meant to file from an orphan;
       2. the flush must land, or the doc on disk is not what he saw — keep the draft, it is the only copy;
       3. nothing in it → nothing is made, and the empty workspace goes ('empty');
       4. saved under the name in the editor's name field, through the SAME save the draft card's ⋯ uses
          (saveFromProject / templates.save) — a refused save keeps the draft ('kept');
       5. the marker comes off the moment the save lands, so a switch below that fails can never save it twice;
       6. switch away FIRST (back to `returnTo`), then discard — discardDraft refuses the open document.
     Resolves 'saved', 'empty', 'kept' (the draft is kept — say so), or null (not such a workspace: nothing happened). */
  /* ⚠️ #948 review: ONE COMMIT PER WORKSPACE AT A TIME. Home is the funnel, and nothing stops it being opened twice before
     the first save has landed — a held Enter on the focused Done repeats its click, and the second press lands on Done
     again because Home moves no focus. Step 5's marker comes off only AFTER the save, so the second call got past every
     check above and minted its OWN element (or template): two cards for one thing, the #505 failure. A second call for
     the same workspace while one is running answers null, "nothing happened", which is what Home already reads it as. */
  const _libCommitting = new Set();
  /* #1004 review F3: PUT A WORKSPACE AWAY — the switch the three commit paths share (commitLibDraftOnce below, and the
     template and element commitDraft). `back` is the project to go back to, or none. A `back` that cannot be read is
     refused by open() with nothing torn down, so the workspace stayed open, discardDraft refused it, and the commit still
     answered "done" (for a new one, beside the element it had just saved). Close to nothing instead. A refusal for any
     other reason (he chose to stay, queue 690) is left exactly as it was. Resolves true when the caller lands on Home. */
  async function switchAwayTo(back) {
    if (back && (await FM.projects.open(back, { landing: true })) === false) {
      if (!unreadableDoc(back) && _noSeat !== back) return false;   // #1233: nor one that another window has open
      back = null;
    }
    if (!back) await FM.projects.open(null, { confirmed: true });   // queue 936: nowhere to land closes to nothing
    return !back;
  }
  async function commitLibDraft(kind) {
    const pid = tabId();
    if (!pid || _libCommitting.has(pid)) return null;
    _libCommitting.add(pid);
    try { return await commitLibDraftOnce(kind, pid); } finally { _libCommitting.delete(pid); }
  }
  async function commitLibDraftOnce(kind, pid) {
    const rec = pid && FM.projects.list().find(p => p.id === pid);
    if (!rec || rec.libNew !== kind || rec.ofElement || rec.ofTemplate || !(kind === 'element' ? rec.elementDraft : rec.templateDraft)) return null;
    const P = FM.scene && FM.scene.project;
    if (!P || P.ofElement || P.ofTemplate) return null;
    if (FM.storage && FM.storage.flushSync && !FM.storage.flushSync() && !FM.storage.lastWriteRefused()) return 'kept';   // #1233: refused for room, the pack below is what is on the screen (docNow)
    const name = (String(P.name || '').trim() || String(rec.name || '').trim() || (kind === 'element' ? 'Element' : 'Template')).slice(0, 120);
    const has = (FM.scene.layers || []).length > 0;
    if (has) {
      const live = liveThumbOf(pid);   // the card is what he just built, not an autosave picture up to 12 s old (queue 915 clause 6)
      if (live) putThumb(pid, live);
      const ok = kind === 'element' ? await FM.elements.saveFromProject(pid, name) : await FM.templates.save(name, pid);
      if (!ok) return 'kept';
      try { const idx = FM.projects.list(); const r = idx.find(p => p.id === pid); if (r) { delete r.libNew; FM.projects.saveIndex(idx); } } catch (e) {}
    }
    if (tabId() !== pid) { await FM.projects.discardDraft(pid); return has ? 'saved' : 'empty'; }   // he opened something else meanwhile: put the workspace away, leave the new one alone
    const list = FM.projects.list().filter(p => !p.elementDraft && !p.templateDraft && p.id !== pid);
    const back = (P.returnTo && list.some(p => p.id === P.returnTo)) ? P.returnTo : (list[0] && list[0].id);
    const home = await switchAwayTo(back);   // queue 936: nowhere to land closes to nothing
    await FM.projects.discardDraft(pid);
    if (home) landOnHome();
    return has ? 'saved' : 'empty';
  }
  /* ═══ #948 fix 4 — TEMPLATES AND ELEMENTS GET THEIR OWN FILES ════════════════════════════════════════════════════════
     The pieces templates.exportFile / importObject and elements.exportFile / importObject share. A file is untrusted
     input like any .fmotion.json, so it goes through the same gate (sceneFileProblem) and the same layer sanitisers,
     media only ever comes from a data: URL, and a card picture is kept only when it is a plain base64 PNG, JPEG or WebP
     data URL of sane size — it lands in an <img src>, and nothing else may. Names are text (cut to 120 characters);
     every place that shows one uses textContent. */
  const LIB_THUMB_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  function libThumbOk(t) { return typeof t === 'string' && t.length <= 600000 && LIB_THUMB_RE.test(t); }
  function saveLibFile(obj, name, kind) {
    const safe = safeFileName(name, kind);
    const blob = new Blob([JSON.stringify(obj, FM.jsonReplacer)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = safe + '.fm' + kind + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function libPackFromFile(obj, wantProject) {
    const kind = wantProject ? 'template' : 'element';
    const problem = FM.storage.sceneFileProblem(obj);
    if (problem) return { why: problem };
    if (obj.kind !== kind) return { why: 'That is not ' + (wantProject ? 'a template' : 'an element') + ' file.' };
    const layers = JSON.parse(JSON.stringify(obj.layers, FM.jsonReplacer));
    sanitizeImportedLayers(layers);
    if (FM.repairParentCycles) FM.repairParentCycles(layers);   // a parent loop in a file is a hang, not a picture
    const ids = new Set(layers.map(l => l && l.id).filter(id => typeof id === 'string' && id && id !== '__proto__'));
    const src = (obj.media && typeof obj.media === 'object' && !Array.isArray(obj.media)) ? obj.media : {};
    const media = {}, notes = [];
    for (const id of Object.keys(src)) {
      const md = src[id];
      if (!ids.has(id) || !md || (md.kind !== 'video' && md.kind !== 'image')) continue;
      let file = null;
      try { file = await dataURLToFile(md.dataURL, typeof md.name === 'string' ? md.name.slice(0, 200) : 'media'); } catch (e) { file = null; }
      if (file) media[id] = { file: file, kind: md.kind };
    }
    const blank = layers.filter(l => l && (l.type === 'video' || l.type === 'image') && !media[l.id]).length;
    if (blank) notes.push(blank + (blank === 1 ? ' layer has' : ' layers have') + ' no footage in this file');
    if (FM.fonts && obj.fonts) {
      let missing = 0;
      try { missing = await FM.fonts.applyEmbedded(obj.fonts); } catch (e) { missing = 1; }
      if (missing) notes.push(missing + (missing === 1 ? ' embedded font' : ' embedded fonts') + ' could not be restored');
    }
    const name = ((typeof obj.name === 'string' && obj.name.trim()) || (typeof obj.project.name === 'string' && obj.project.name.trim()) || (wantProject ? 'Template' : 'Element')).slice(0, 120);
    const pack = { layers: layers, media: media };
    if (wantProject) {
      const P = JSON.parse(JSON.stringify(obj.project, FM.jsonReplacer));
      ['notes', 'fromTemplate', 'ofTemplate', 'ofTemplateRev', 'ofElement', 'returnTo'].forEach(k => { delete P[k]; });   // packFromProject's rule
      clampProjectDims(P);
      P.name = name;
      pack.project = P;
    } else {
      const dim = v => (typeof v === 'number' && isFinite(v) && v > 0) ? Math.max(16, Math.min(7680, Math.round(v))) : 0;
      const c = (obj.canvas && typeof obj.canvas === 'object') ? { width: dim(obj.canvas.width), height: dim(obj.canvas.height) } : null;
      const cv = (c && c.width && c.height) ? c : elementCanvasOf({ width: dim(obj.project.width), height: dim(obj.project.height) });
      if (cv) pack.canvas = cv;
    }
    return { pack: pack, name: name, thumb: libThumbOk(obj.thumb) ? obj.thumb : null, notes: notes };
  }
  // pack first, card second, and the pack taken back if the card cannot be written — templates.save()'s order
  async function libWrite(key, pack, indexKey, card) {
    FM._mediaBusy = (FM._mediaBusy || 0) + 1;   // between the two writes the pack has no card, which is what the boot sweep collects
    try {
      let put = false;
      try { const db = await openDB(); put = await idbPut(db, key, pack); db.close(); } catch (e) { put = false; }
      if (!put) return false;
      const idx = listFor(indexKey);
      idx.unshift(card);
      if (!saveList(indexKey, idx)) { try { const db2 = await openDB(); await idbDel(db2, key); db2.close(); } catch (e) {} return false; }
      return true;
    } finally { FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1); }
  }

  /* #948 fix 3: while he edits a template or an element, the editor's name field IS its name — the editing bar shows it,
     and coming Home (commitDraft → updateFrom) writes it to the card. It is the only rename either has: the + card makes
     them in one tap, named after the project or as Template N / Element N. Only a non-empty name that differs, cut to 120
     characters; a caller that passes none (Update template from project) changes nothing about the name. */
  function libRename(entry, name) {
    if (!entry || typeof name !== 'string') return;
    const n = name.trim().slice(0, 120);
    if (n && n !== entry.name) entry.name = n;
  }

  FM.templates = {
    list() { return listFor(TPL_INDEX); },
    /* #948: a blank one, from the + card — which saves itself on the way Home (fix 2) */
    startNew(name, size) { return startLibDraft('template', name, size); },
    commitNew() { return commitLibDraft('template'); },
    // Save a whole project (by id, default current) as a reusable template.
    async save(name, projectId) {
      const got = await packFromProject(projectId, true, true);   // wantProject: a template becomes a project; forTemplate: Simple's Link switch stays behind
      if (!got) return false;
      const tid = newId('t');
      const pack = got.pack, id = got.srcId;
      /* ⚠️ queue 915 clause 2: idbPut RESOLVES FALSE, IT NEVER THROWS — so this try/catch could not see a
         refused write, and a template whose pack never landed got a card and a "Template saved". The
         same unread result sat in all seven pack writers below; each now stops before the index. */
      let put = false;
      try {
        const db = await openDB();
        put = await idbPut(db, 'tpl:' + tid, pack);
        db.close();
      } catch (e) { return false; }
      if (!put) return false;
      const idx = this.list();
      const card = (await FM.projects.getThumb(id)) || (id === tabId() ? makeThumb() : null);   // template cards keep an inline thumb (few templates); read the project's from IDB. bughunt8 #2: makeThumb draws THIS tab's scene
      idx.unshift({ id: tid, name: name, width: pack.project.width, height: pack.project.height, duration: pack.project.duration, thumb: card });
      /* THE INDEX WRITE CAN FAIL, AND SAYING "saved" ANYWAY IS THE WORST OUTCOME (BUG-HUNT).
         writeJSON swallows a quota failure — it returns false and calls warnQuota, which only toasts
         the FIRST time in a session, so once autosave has hit quota nothing is said at all. The return
         value was discarded and this returned an unconditional true, so home.js toasted "saved" for a
         template that never appeared and could never be recovered. Meanwhile the pack — full copies of
         the project's video and image files — sat in IndexedDB with nothing pointing at it, and the
         boot sweep was coded to skip that prefix outright, so the space was never coming back.
         Tell the truth, and take the pack with it. */
      if (!saveList(TPL_INDEX, idx)) { try { const db2 = await openDB(); await idbDel(db2, 'tpl:' + tid); db2.close(); } catch (e) {} return false; }
      return true;
    },
    /* bughunt8 #2: makeThumb draws THIS tab's scene, so only this tab's project may be pictured by it */
    cardFor(projectId) { const e = FM.projects.list().find(p => p.id === projectId); return (e && e.thumb) || (projectId === tabId() ? makeThumb() : null); },
    async getPack(tid) { try { const db = await openDB(); const p = await idbGet(db, 'tpl:' + tid); db.close(); return p; } catch (e) { return null; } },
    /* SAVE A TEMPLATE AS A SHAREABLE FILE (queue 343 clause 4). Ezra chose this over links, verbatim:
       *"maybe not links then and instead just project files that people can download like what's
       already in"* — which keeps the app local-only: no server, no hosting, no bill, nothing of his on
       somebody else's machine.
       It writes the SAME `.fmotion.json` a project writes, so `importFile` already reads it and nothing
       new had to be invented or versioned. The difference is where the bytes come from: a project
       serializes the LIVE scene through `FM.media`, and a template has no live scene — its layers and
       its media files sit in the pack in IndexedDB. So this walks the pack instead.
       THE TEMPLATE'S OWN NAME WINS over the packed project's. A template packs the whole project object,
       so `pack.project.name` is whatever the project was called when the template was made — import it
       and you would get a project named "Untitled 3" rather than the template you chose. */
    /* ⚠️ #948 fix 4: ITS OWN FILE TYPE NOW. The list sent with the 948 sheet, item 4: "Sharing a template saves a project
       file, so it opens as a project on the other phone. Elements can't be shared at all." Fix: "their own file types,
       so they open straight into Templates and Elements". The body is still the project file's (app, project, layers,
       media, fonts, omitted — so an older FreeMotion still opens one, as a project, as it always did) plus three
       fields: `kind: 'template'`, which importFile now routes on (importParsed), the template's `name`, and its card
       `thumb`; and it is called NAME.fmtemplate.json. */
    async exportFile(tid) {
      const pack = await this.getPack(tid);
      if (!pack || !pack.layers) return false;
      const meta = this.list().find(t => t.id === tid) || {};
      const project = Object.assign({}, pack.project, { name: meta.name || pack.project.name || 'Template' });
      // Share the project file's embedding and named-omission rules: a template with a
      // large clip must tell its sender and recipient which footage is missing.
      const obj = await serializeWith({ project: project, layers: pack.layers }, lid => pack.media && pack.media[lid]);
      obj.kind = 'template';
      obj.name = project.name;
      if (libThumbOk(meta.thumb)) obj.thumb = meta.thumb;
      saveLibFile(obj, project.name, 'template');
      return { omitted: obj.omitted, omittedFonts: obj.omittedFonts };
    },
    /* #948 fix 4: a .fmtemplate.json back into Templates — never a project. Checked like any project file first
       (sceneFileProblem: the app stamp, the shape, the layer count, the nesting), then made the shape templates.save
       makes: the file's project with an editing session's pointers and the notes taken off (packFromProject's rule),
       its layers through the same sanitisers a project import runs, and only the media files the file really carries,
       as Files (data: URLs only — dataURLToFile refuses anything else). Pack first, card second, the pack taken back if
       the card cannot be written (save()'s order). Resolves { id, name, notes } or { why }. */
    async importObject(obj) {
      const got = await libPackFromFile(obj, true);
      if (got.why) return got;
      const tid = newId('t');
      const pack = got.pack, P = pack.project;
      const card = { id: tid, name: got.name, width: P.width, height: P.height, duration: P.duration, thumb: got.thumb, count: pack.layers.length };
      return (await libWrite('tpl:' + tid, pack, TPL_INDEX, card)) ? { id: tid, name: got.name, notes: got.notes } : { why: 'There is no room on this device for that template.' };
    },
    async remove(tid) {
      saveList(TPL_INDEX, this.list().filter(t => t.id !== tid));
      try { const db = await openDB(); await idbDel(db, 'tpl:' + tid); db.close(); } catch (e) {}
    },
    /* DUPLICATE A TEMPLATE (queue 374). Ezra: "There's no way to duplicate templates or elements".
       ⚠️ THE ENTRY'S WARNING DOES NOT APPLY HERE, and it is worth saying why rather than re-keying
       things for the look of it. It warned that a duplicate "MUST re-key pack.media or the copy and the
       original will share media and deleting one will gut the other" — which is exactly right for a
       PROJECT, whose media lives in IndexedDB under the layer's own id, so two projects naming the same
       id really do share one record. A pack does not work that way: it carries its media INSIDE the
       record (`pack.media[layerId] = {file, kind}`), IndexedDB structured-clones on put, `remove()`
       deletes only `tpl:<id>`, and the boot sweep keeps or collects a pack by its INDEX id alone —
       nothing in it ever consults the layer ids inside. So the copy owns its own clone of every File
       and is independent by construction, and the ids are re-keyed at USE time anyway (`reIdLayers`,
       in useAsNew and insertInto both). Re-keying at duplicate time would be motion without meaning.
       The order — pack first, index second, roll the pack back if the index write fails — is `save()`'s,
       for `save()`'s reason: writeJSON swallows a quota failure, and an index entry pointing at nothing
       is worse than no entry at all. _mediaBusy holds the boot sweep off in between, because in that
       window the new pack is referenced by no index and is exactly what the sweep collects. */
    async duplicate(tid) {
      const pack = await this.getPack(tid); if (!pack) return false;
      const meta = this.list().find(t => t.id === tid); if (!meta) return false;
      const nid = newId('t');
      FM._mediaBusy = (FM._mediaBusy || 0) + 1;
      let ok = false;
      try {
        const db = await openDB(); const put = await idbPut(db, 'tpl:' + nid, pack); db.close();
        if (!put) throw new Error('pack refused');   // queue 915: no copy landed, so no card for one
        const idx = this.list();
        idx.unshift(Object.assign({}, meta, { id: nid, name: (meta.name || 'Template') + ' copy' }));
        ok = saveList(TPL_INDEX, idx);
        if (!ok) { try { const db2 = await openDB(); await idbDel(db2, 'tpl:' + nid); db2.close(); } catch (e) {} }
      } catch (e) { ok = false; }
      FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1);
      return ok;
    },
    // Start a brand-new project from a template.
    /* `opts.editor` (8 Nov, queue 980): the editor the new project's card opens in — Home's New project from template passes
       FM.editor.forNew(); create() writes it only when it is 'simple', so a call without it makes exactly today's project. */
    async useAsNew(tid, opts) {
      const pack = await this.getPack(tid); if (!pack) return false;
      const meta = this.list().find(t => t.id === tid) || {};
      const pid = await FM.projects.create({ name: (meta.name || 'Template') + ' project', width: pack.project.width, height: pack.project.height, editor: opts && opts.editor });
      if (!pid) return false;   // queue 690: his project could not be saved and he chose to stay — the pack must not land in it
      /* …and again on the way OUT, for templates saved before v8.22. Stripping only at save would
         leave every existing template still handing its notes to new projects. */
      /* REMEMBER WHICH TEMPLATE THIS CAME FROM (queue 408). Ezra: "templates need to be editable as well,
         currently they ain't." Opening one already forks a real, fully editable project — what was missing
         is the way BACK, and there was nothing recording where the project came from to go back to.
         Kept on the project object, so it saves and reloads with the doc, AND mirrored onto the index entry
         so the Home card can offer the update without reading every project's document to find out. */
      await this._adopt(pack, { name: FM.scene.project.name, notes: [], fromTemplate: tid }, 'tpl:' + tid);
      try { const idx = FM.projects.list(); const e = idx.find(x => x.id === pid); if (e) { e.fromTemplate = tid; FM.projects.saveIndex(idx); } } catch (e) {}
      if (FM.resizeCanvas) FM.resizeCanvas();
      if (FM.refreshAll) FM.refreshAll();
      if (FM.history) FM.history.reset();
      FM.storage.autosave();
      return pid;
    },
    /* PUT A TEMPLATE'S CONTENTS INTO THE OPEN DOCUMENT — the one step useAsNew and openForEdit share, so
       the two cannot drift (queue 505's own instruction: "do not hand-copy"). `extra` is what the caller
       needs on the project object AFTER the pack's project replaces it — the assign below throws away
       everything create() stamped, which is also why the clamp has to run again:
       CLAMP AGAIN, BECAUSE THIS LINE JUST THREW THE FIRST CLAMP AWAY (queue 470). `projects.create()`
       clamps the width/height it is handed — and then the assign replaces the whole project object with
       the pack's RAW one, so a template carrying 16000x16000 at 999fps landed in the live scene unclamped
       and autosave wrote it to disk. Measured, end to end. What that costs is in clampProjectDims' own
       note: ~1GB per canvas, an OOM crash on open, and — being the current project — again on every
       relaunch. A brick. */
    async _adopt(pack, extra, packKey) {
      const proj = JSON.parse(JSON.stringify(pack.project));
      // packs saved before v15.04 may carry a session's pointers; the way OUT strips them as the way in now does
      ['ofTemplate', 'ofElement', 'returnTo', 'fromTemplate'].forEach(k => { delete proj[k]; });
      FM.scene.project = Object.assign(proj, extra || {});
      clampProjectDims(FM.scene.project);
      const re = reIdLayers(pack.layers);
      if (FM.remapCommentPins) FM.remapCommentPins(FM.scene.project, pack.layers, re.map);   // 2.4b
      FM.scene.layers = re.layers;
      await hydratePack(re.layers, pack.media, re.map, packKey);
    },
    /* ═══ OPEN A TEMPLATE FOR EDITING (queue 505 clause 4) — the shape `elements.openForEdit` settled on.
       Ezra, 1 Sep: "The element opens as its own document" — and his words were "Elements AND templates".
       Tapping a template card used to run useAsNew, which mints a real project you then have to save
       back by hand (and until v14.91 that save minted a NEW template). This opens the template's OWN
       workspace: one per template, reused on the next tap, hidden from Projects, carrying the template's
       id on the doc so coming Home (`commitDraft`) can write it back in place and put the workspace away.
       No insert step can fail here — the pack is fetched BEFORE the workspace is minted, so a missing
       pack returns null without stranding a draft (the trap queue 617 found in the element path). */
    async openForEdit(tid) {
      const meta = this.list().find(t => t.id === tid);
      if (!meta) return null;
      const pack = await this.getPack(tid);
      if (!pack) return null;
      const rev = meta.rev || 0;
      const existing = FM.projects.list().find(p => p.templateDraft && p.ofTemplate === tid);
      if (existing) {
        if ((await FM.projects.open(existing.id)) === false) return false;   // refused switch (#1004 included): never adopt a pack into HIS project
        /* THE TEMPLATE MOVED ON WHILE THIS WORKSPACE SAT (review, 2 Sep): "Update template from project" on some
           other project bumps `rev`; a workspace built from the older pack would, on Home, write the OLD contents
           back over the NEW ones. Re-adopt the current pack instead — the workspace was stale by definition. */
        if ((FM.scene.project.ofTemplateRev || 0) !== rev) {
          await this._adopt(pack, Object.assign({ name: meta.name || 'Template', notes: [], ofTemplate: tid, ofTemplateRev: rev }, FM.scene.project.returnTo ? { returnTo: FM.scene.project.returnTo } : {}), 'tpl:' + tid);
          if (FM.selectLayer) FM.selectLayer(null); FM.scene.selectedIds = [];
          if (FM.resizeCanvas) FM.resizeCanvas(); if (FM.refreshAll) FM.refreshAll(); if (FM.history) FM.history.reset();
          if (FM.storage) { FM.storage.markDirty(); await FM.storage.save(); }
        }
        return existing.id;
      }
      const returnTo = tabId();   // THIS tab's project, or none (queue 936) — never another window's
      const pid = await FM.projects.create({ name: meta.name || 'Template', width: pack.project.width, height: pack.project.height, templateDraft: true, ofTemplate: tid });
      if (!pid) return false;   // queue 690: create() says false only when he chose to stay in an unsaved project
      // the pack's project replaces the doc's, so the session's own pointers ride in as `extra`
      await this._adopt(pack, Object.assign({ name: meta.name || 'Template', notes: [], ofTemplate: tid, ofTemplateRev: rev }, returnTo ? { returnTo: returnTo } : {}), 'tpl:' + tid);
      /* ⚠️ ARRIVE WITH NOTHING SELECTED — the element path's lesson ("it's just opening you having every
         layer selected"). Nothing here selects, but say it explicitly so a later change cannot. */
      if (FM.selectLayer) FM.selectLayer(null);
      FM.scene.selectedIds = [];
      if (FM.selectMode) FM.selectMode = false;
      if (FM.syncSelectionChrome) FM.syncSelectionChrome();
      if (FM.resizeCanvas) FM.resizeCanvas();
      if (FM.refreshAll) FM.refreshAll();
      if (FM.history) FM.history.reset();
      if (FM.storage) { FM.storage.markDirty(); await FM.storage.save(); }
      return pid;
    },
    /* SAVE THE EDIT BACK AND PUT THE WORKSPACE AWAY — `elements.commitDraft`'s order, for the same
       reasons written there: flush first; a template deleted mid-edit keeps the draft; a failed write
       keeps the draft; nowhere to land keeps the draft; and switch away BEFORE discarding, because
       discardDraft refuses to delete the document you are standing in. */
    async commitDraft() {
      const P = FM.scene && FM.scene.project;
      const tid = P && P.ofTemplate;
      if (!tid) return false;
      /* THIS TAB'S OWN DRAFT OF THIS TEMPLATE, OR NOTHING (queue 936 review). `curId()` is the shared pointer: with another
         window's project current, this packed THAT project into the template and then discarded it. */
      const pid = tabId();
      const rec = pid && FM.projects.list().find(p => p.id === pid);
      if (!rec || !rec.templateDraft || (rec.ofTemplate && rec.ofTemplate !== tid)) return false;
      /* THE FLUSH MUST LAND (review, 2 Sep). writeScene returns false on quota or a stale rev; the old code ignored
         it and went on to pack the doc ON DISK — which, after a failed write, is an older or empty version — and
         write that over the template, then discard the draft that held his real edits. Keep the draft instead. */
      if (FM.storage && FM.storage.flushSync && !FM.storage.flushSync() && !FM.storage.lastWriteRefused()) return false;   // #1233: refused for room is no older version: the pack below is what is on the screen (docNow)
      if (!this.list().some(t => t.id === tid)) return false;
      /* AND AN EMPTY WORKSPACE NEVER REPLACES A TEMPLATE THAT HAS LAYERS. A blank template is legitimate, so
         updateFrom allows an empty pack; a workspace that is empty while the template is not is a stub (a crash
         before hydration finished) or a refusal above that something later bypassed — not an edit. */
      const live = (FM.scene.layers || []).length;
      if (!live) { const cur = await this.getPack(tid); if (cur && cur.layers && cur.layers.length) return false; }
      const ok = await this.updateFrom(tid, pid, P.name);   // #948 fix 3: the name in the editor's field is the template's
      if (!ok) return false;
      if (tabId() !== pid) { await FM.projects.discardDraft(pid); return true; }   // queue 936 review: he opened something else meanwhile — the edit has landed; put the old workspace away and leave the new one alone
      const list = FM.projects.list().filter(p => !p.elementDraft && !p.templateDraft && p.id !== pid);
      const back = (P.returnTo && list.some(p => p.id === P.returnTo)) ? P.returnTo : (list[0] && list[0].id);
      /* queue 936: nothing to go back to is no longer a reason to KEEP the draft open. It used to be, because "no project
         open" could not exist — so a draft committed on a fresh start stayed the open project, and the next launch
         reopened the workspace. Now it closes to nothing, like deleting the last project. */
      const home = await switchAwayTo(back);   // #1004 review F3: …and so does a `back` that cannot be read
      await FM.projects.discardDraft(pid);
      if (home) landOnHome();
      return true;
    },
    /* WRITE A PROJECT BACK OVER THE TEMPLATE IT CAME FROM (queue 408 clause 2). Same shape as the preset
       round trip in queue 407, and the same judgement: ONE TAP rather than automatic. A template is a
       starting point other projects were built from; silently rewriting it whenever one of its children
       changed would be a change nobody asked for and nobody could see. It keeps the template's NAME and
       its place in the list — only the contents are replaced. */
    /* ═══ UPDATE A TEMPLATE IN PLACE (queue 505 clause 4) ═══════════════════════════════════════
     * This used to call `save()`, which MINTS A NEW ID, and then spend four compensations papering over
     * it: delete the old pack, re-splice the index so the card did not jump, rewrite every project's
     * `fromTemplate` pointer, and patch the live scene. Each of those is a window where a crash leaves
     * the library inconsistent — and it is the same mint-then-patch shape elements had before v12.26.
     * Same key, same index position, same id: only the contents, the layer count and the thumbnail
     * move. Nothing points anywhere new, so there is nothing to repoint.
     * Built on the shared packer above rather than copied from `elements.updateFrom`, which is what
     * this queue item explicitly asked for. */
    async updateFrom(tid, projectId, name) {
      const idx = this.list();
      const at = idx.findIndex(t => t.id === tid);
      if (at < 0) return false;                      // deleted while it was being edited — refuse BEFORE writing
      const got = await packFromProject(projectId, true, true);   // forTemplate, as save()
      if (!got) return false;
      /* queue 915 clause 2: a refused write leaves the OLD pack in place, so reporting success here made
         commitDraft discard the workspace holding the only copy of the edit. False keeps the draft. */
      let put = false;
      try {
        const db = await openDB();
        put = await idbPut(db, 'tpl:' + tid, got.pack);    // SAME key — this is the update
        db.close();
      } catch (e) { return false; }
      if (!put) return false;
      /* The pack IS the template. If the index write fails the edit has still landed, so report success
         and leave the card's count/thumbnail stale — it self-heals on the next save. Returning false
         would make the caller keep a workspace for a template that is already up to date. */
      idx[at].count = got.pack.layers.length;
      // the card's own three numbers — templates.save writes them, so an in-place edit must too (review, 2 Sep)
      if (got.pack.project) { idx[at].width = got.pack.project.width; idx[at].height = got.pack.project.height; idx[at].duration = got.pack.project.duration; }
      idx[at].rev = (idx[at].rev || 0) + 1;   // a workspace built from an older pack re-adopts on reuse (openForEdit)
      libRename(idx[at], name);
      const th = liveThumbOf(got.srcId) || (await FM.projects.getThumb(got.srcId));   // queue 915 clause 6 — see liveThumbOf
      if (th) idx[at].thumb = th;
      // MOST RECENTLY EDITED FIRST — the same rule the Elements list got in v12.27, and his words for it:
      // "the element is at the top of the element list because you just edited it".
      idx.unshift(idx.splice(at, 1)[0]);
      saveList(TPL_INDEX, idx);
      return true;
    },
    // Insert a template's layers INTO the current project at the playhead.
    async insertInto(tid) {
      /* queue 921 S0 (spec §8.9): bracketed as a JOB. Between the layers landing and their media
         arriving this scene is HALF-BUILT, and a collab diff taken in that window would send layers
         whose clips nobody else can resolve yet. FM.jobDepth() says "wait"; solo behaviour is
         unchanged, the counter is all that happens. */
      const job = FM.jobBegin('templates.insertInto');   // the token, so an overlapping job closes its own bracket (queue 921 S0 review)
      try {
      const pack = await this.getPack(tid); if (!pack) return false;
      const re = reIdLayers(pack.layers);
      const t0 = Math.min.apply(null, re.layers.length ? re.layers.map(l => l.start || 0) : [0]);
      re.layers.forEach(l => { const d = FM.time - t0; l.start = (l.start || 0) + d; if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(l, d); });   // keyframes are absolute time — inserted animation rides to the playhead
      // An element pack can carry a camera; inserting it twice (or into a scene that already has
      // one) gave the project multiple cameras, and the composite silently uses the first it finds.
      if (FM.scene.layers.some(l => l.type === 'camera')) re.layers = re.layers.filter(l => l.type !== 'camera');
      FM.scene.layers = re.layers.concat(FM.scene.layers);
      await hydratePack(re.layers, pack.media, re.map, 'tpl:' + tid);
      if (FM.refreshAll) FM.refreshAll();
      if (FM.history) FM.history.commit();
      FM.storage.autosave();
      return true;
      } finally { FM.jobEnd(job); }
    },
  };

  /* THE CANVAS AN ELEMENT OPENS ON FOR EDITING (queue 690, HUNT-e). A pack saved since this fix records the
     canvas its layers were made on (`pack.canvas`, written by packFromProject and elements.save), and the
     workspace is that size, so every layer is where he put it. An older pack has no record, so the size is
     read off where its layers sit: all inside the square keeps the 1080 x 1080 it has always opened at (a
     "Build a new one…" element is square, and so is a logo or badge); anything below or beside it gets the
     phone canvas or its landscape twin — the app's own default shapes, so almost always the one it was made
     on — and past those, a canvas big enough to hold them. Top-level layers only: a parented layer's
     position is relative to its parent, and cameras have no place on the canvas. */
  function elementCanvas(pack) {
    const c = pack && pack.canvas;
    if (c && c.width > 0 && c.height > 0) return { width: c.width, height: c.height };
    let maxX = 0, maxY = 0;
    ((pack && pack.layers) || []).forEach(l => {
      if (!l || l.parent || l.type === 'camera' || !l.transform) return;
      const t = l.start || 0;
      const x = +(FM.evalProp ? FM.evalProp(l.transform.x, t) : l.transform.x);
      const y = +(FM.evalProp ? FM.evalProp(l.transform.y, t) : l.transform.y);
      if (isFinite(x)) maxX = Math.max(maxX, x);
      if (isFinite(y)) maxY = Math.max(maxY, y);
    });
    const fits = (w, h) => maxX <= w && maxY <= h;
    if (fits(1080, 1080)) return { width: 1080, height: 1080 };
    if (fits(1080, 1920)) return { width: 1080, height: 1920 };
    if (fits(1920, 1080)) return { width: 1920, height: 1080 };
    return { width: Math.max(1080, Math.ceil(maxX + 120)), height: Math.max(1080, Math.ceil(maxY + 120)) };
  }
  FM._elementCanvas = elementCanvas;   // seam: the suite checks the old-pack guess directly
  /* THE LAST STEP OF OPENING AN ELEMENT FOR EDITING, shared by a fresh workspace and a refilled stub. */
  async function arriveInElement() {
    /* ⚠️ ARRIVE WITH NOTHING SELECTED. Ezra: "it's just opening you having every layer selected".
       `insert()` selects what it just added, which is right when you are dropping an element INTO a
       project — you want to move the thing you added. It is wrong for an EDIT: you are opening a
       document, and no editor opens with everything selected. Measured before this: all three layers
       selected and the multi-select header up, so the first thing he saw was a bulk-edit bar. */
    if (FM.selectLayer) FM.selectLayer(null);
    FM.scene.selectedIds = [];
    if (FM.selectMode) FM.selectMode = false;
    if (FM.syncSelectionChrome) FM.syncSelectionChrome();
    if (FM.refreshAll) FM.refreshAll();
    /* ⚠️ AND WITH NOTHING TO UNDO (queue 690, HUNT-e). `insert()` commits an undo step — right when an
       element is dropped INTO a project, wrong here: on top of the empty workspace `create()` had just
       reset, it lit the Undo button before he had touched anything, and one press took every layer of
       the element away. Going Home then refused to save the empty workspace and kept it, and the element
       reopened empty from then on. The template twin has always reset history after loading; this path
       never did. Opening a document is not an edit. */
    if (FM.history) FM.history.reset();
    if (FM.storage) { FM.storage.markDirty(); await FM.storage.save(); }
  }

  FM.elements = {
    list() { return listFor(ELEM_INDEX); },
    /* #948: one from scratch, from the + card — which saves itself on the way Home (fix 2) */
    startNew(name, size) { return startLibDraft('element', name, size); },
    commitNew() { return commitLibDraft('element'); },
    // Save the given layers (the current selection) as a reusable element.
    async save(name, layers) {
      if (!layers || !layers.length) return false;
      /* bughunt8 #1: …and the selection route never packs a WATCH-ONLY copy (FM.collab.watchOnly of THIS tab's project, which also
         answers for a live session), as packFromProject already refuses the Home route. The prompt says why (js/app.js
         FM.saveElementPrompt); this is the floor for any caller that does not ask first. */
      if (FM.collab && FM.collab.watchOnly && FM.collab.watchOnly(tabId())) return false;
      const eid = newId('e');
      const pack = packLayers(layers);
      pack.canvas = elementCanvasOf(FM.scene.project);   // the canvas these layers sit on — see packFromProject (queue 690, HUNT-e)
      let put = false;   // queue 915 clause 2 — see templates.save
      try { const db = await openDB(); put = await idbPut(db, 'elem:' + eid, pack); db.close(); } catch (e) { return false; }
      if (!put) return false;
      const idx = this.list();
      idx.unshift({ id: eid, name: name, count: layers.length, thumb: makeLayerThumb(layers) });
      if (!saveList(ELEM_INDEX, idx)) { try { const db2 = await openDB(); await idbDel(db2, 'elem:' + eid); db2.close(); } catch (e) {} return false; }   // see templates.save
      return true;
    },
    async getPack(eid) { try { const db = await openDB(); const p = await idbGet(db, 'elem:' + eid); db.close(); return p; } catch (e) { return null; } },
    /* #948 fix 4: AN ELEMENT CAN BE SHARED NOW — "Elements can't be shared at all" (item 4 of the list sent with the 948
       sheet). NAME.fmelement.json: the project file's body around the element's layers and their files, so the embedding
       limit and the named omissions are the template file's (serializeWith), with `kind: 'element'`, its `name`, its
       `canvas` (the size its layers were made on — elementCanvas, so an older pack gets its best guess) and its card
       `thumb`. The `project` is only a frame for those layers — clear, at that canvas — so an older FreeMotion opens the
       file as a project rather than refusing it; this one routes it into Elements (importParsed). */
    async exportFile(eid) {
      const pack = await this.getPack(eid);
      if (!pack || !Array.isArray(pack.layers)) return false;
      const meta = this.list().find(e => e.id === eid) || {};
      const name = meta.name || 'Element';
      const c = elementCanvas(pack);
      let end = 0;
      pack.layers.forEach(l => { if (l && !l.parent) end = Math.max(end, (+l.start || 0) + (+l.duration || 0)); });
      const project = Object.assign(FM.newScene().project, { name: name, width: c.width, height: c.height, background: null, duration: Math.round(end * 1000) / 1000 });
      const obj = await serializeWith({ project: project, layers: pack.layers }, lid => pack.media && pack.media[lid]);
      obj.kind = 'element';
      obj.name = name;
      obj.canvas = { width: c.width, height: c.height };
      if (libThumbOk(meta.thumb)) obj.thumb = meta.thumb;
      saveLibFile(obj, name, 'element');
      return { omitted: obj.omitted, omittedFonts: obj.omittedFonts };
    },
    /* #948 fix 4: a .fmelement.json back into Elements — templates.importObject's checks and order, the element's shape
       (layers + their files + the canvas they were made on, no project). An element with no layers is refused, as every
       other way of making one refuses it. Resolves { id, name, notes } or { why }. */
    async importObject(obj) {
      const got = await libPackFromFile(obj, false);
      if (got.why) return got;
      if (!got.pack.layers.length) return { why: 'That element file has nothing in it.' };
      const eid = newId('e');
      const card = { id: eid, name: got.name, count: got.pack.layers.length, thumb: got.thumb };
      return (await libWrite('elem:' + eid, got.pack, ELEM_INDEX, card)) ? { id: eid, name: got.name, notes: got.notes } : { why: 'There is no room on this device for that element.' };
    },
    // Save a whole PROJECT's layers as one element — the Home screen's route, where there is no
    // selection to work from. A watermark or logo you built once as its own little project becomes a
    // thing you can drop into any edit. Media comes from IDB for a closed project (packLayers only
    // knows the in-memory map, which is empty for anything but the project that is currently open).
    async saveFromProject(projectId, name) {
      const got = await packFromProject(projectId, false);  // an element is layers only — it is dropped INTO a project
      if (!got || !got.pack.layers.length) return false;    // an element with no layers is meaningless
      const eid = newId('e');
      const pack = got.pack, id = got.srcId;
      let put = false;   // queue 915 clause 2 — see templates.save
      try {
        const db = await openDB();
        put = await idbPut(db, 'elem:' + eid, pack);
        db.close();
      } catch (e) { return false; }
      if (!put) return false;
      const idx = this.list();
      idx.unshift({ id: eid, name: name, count: pack.layers.length, thumb: (await FM.projects.getThumb(id)) || (id === tabId() ? makeThumb() : null) });   // bughunt8 #2: makeThumb draws this tab's scene
      if (!saveList(ELEM_INDEX, idx)) { try { const db2 = await openDB(); await idbDel(db2, 'elem:' + eid); db2.close(); } catch (e) {} return false; }   // see templates.save
      return true;
    },
    /* ═══ UPDATE AN ELEMENT IN PLACE (queue 505). Ezra, for the third time: "Elements and templates are
       still not working… I don't like that when you tap on them they created as a project. I just want
       them to be editable in their own sections… stop doing the lazy way out."
       MEASURED before this existed: editing an element and following the app's own instruction produced
       a SECOND element (1 became 2) and left the workspace project behind. There was no update path at
       all — both save routes call `newId('e')`, so an element could only ever be forked.
       Same pack key, same index position, same name: only the contents, the layer count and the
       thumbnail move. Deliberately NOT built like `templates.updateFrom`, which mints a new id and then
       spends four compensations papering over it (delete the old pack, re-splice the index so the card
       does not jump, rewrite every project's pointer, patch the live scene) — each of those is a window
       where a crash leaves the library inconsistent. */
    /* ═══ OPEN AN ELEMENT FOR EDITING (queue 505). One workspace per element, reused — without the
       lookup below, every tap minted another draft and they piled up forever (measured: projects 4→5
       on a single tap, and one left behind per edit). */
    async openForEdit(eid) {
      const meta = this.list().find(e => e.id === eid);
      if (!meta) return null;
      const existing = FM.projects.list().find(p => p.elementDraft && p.ofElement === eid);
      if (existing) {
        if ((await FM.projects.open(existing.id)) === false) return false;   // refused switch (#1004 included): leave the outgoing project intact
        /* ⚠️ AN EMPTY WORKSPACE IS A STUB, NOT HIS EDIT (queue 690, HUNT-e) — the rule commitDraft already
           applies on the way out, applied on the way back in. `create()` stamps `ofElement` on a doc with no
           layers, so a crash before the insert landed — or, until the history reset below, one Undo straight
           after opening — left a workspace that Home rightly refused to write over the element and kept, and
           every later tap on the element reopened THAT: empty, every time, so his element looked gone.
           Refill it from the element instead; there is nothing in it to lose. */
        if (!(FM.scene.layers || []).length && FM.scene.project && FM.scene.project.ofElement === eid) {
          const pack = await this.getPack(eid);
          if (pack && pack.layers && pack.layers.length) {
            const size = elementCanvas(pack);
            FM.scene.project.width = size.width; FM.scene.project.height = size.height;
            clampProjectDims(FM.scene.project);
            FM.scene.project.background = null;
            if (FM.resizeCanvas) FM.resizeCanvas();
            if (await this.insert(eid)) await arriveInElement();
          }
        }
        return existing.id;
      }
      /* the pack BEFORE the workspace, as the template twin does: its size decides the workspace's, and a
         missing pack now returns before anything is minted rather than after */
      const pack = await this.getPack(eid);
      if (!pack) return null;
      const size = elementCanvas(pack);
      const returnTo = tabId();   // THIS tab's project, or none (queue 936) — never another window's
      const pid = await FM.projects.create({ name: meta.name || 'Element', width: size.width, height: size.height, elementDraft: true, ofElement: eid });
      if (!pid) return false;   // queue 690: create() says false only when he chose to stay in an unsaved project
      FM.scene.project.background = null;              // transparent, like the element itself
      if (returnTo) FM.scene.project.returnTo = returnTo;   // where to land when he goes back
      const ok = await this.insert(eid);
      /* NOTHING TO EDIT — AND THIS LINE USED TO STRAND A DRAFT EVERY TIME, which is queue 617 clause 1.
         Its comment said "do not strand a draft" and it stranded one on every failed open, because
         `create()` ends with `await this.open(id)` — so the workspace it just minted IS the project
         open in this tab — and `discardDraft` REFUSES on that project by design (`id === tabId()`
         returns false). The cleanup called the one function that cannot run here.
         MEASURED (tests/_617drafts.html): openForEdit returned null and left `p_…` behind with its
         `ofElement` set. It strands one per element rather than one per tap — the second open matches
         that same stranded draft and reuses it — which is why the count creeps rather than explodes.
         Landing back on `returnTo` is deliberate: that is where he actually was, and it is what makes
         the ordinary `discardDraft` legal again. `discardDraftAnyway` (clause 4) is the fallback when
         there is nowhere named to return to; it picks a real project first and refuses only if this is
         the last project in existence. */
      if (!ok) {
        if (returnTo && returnTo !== pid) { await FM.projects.open(returnTo, { confirmed: true }); await FM.projects.discardDraft(pid); }   // queue 690: the draft left is the one being discarded
        else await FM.projects.discardDraftAnyway(pid);
        return null;
      }
      await arriveInElement();
      return pid;
    },
    /* ═══ SAVE THE EDIT BACK AND PUT THE WORKSPACE AWAY (queue 505).
       ⚠️ THE ORDER IS THE WHOLE SAFETY ARGUMENT, and each step earns its place:
       1. no element id on the doc → this is not an element edit, do nothing;
       2. flush, so the pack is built from what he just saw rather than a doc up to 600ms stale;
       3. element deleted while he was editing → keep the draft; resurrecting it would be worse, and
          discarding it would throw the work away;
       4. write failed → keep the draft, for the same reason;
       5. pick somewhere to land, and if there is nowhere, STOP AND KEEP THE DRAFT — discarding here
          would leave the current-project pointer dangling, and the next boot mints "My project";
       6. switch away FIRST, then discard. `discardDraft` refuses to delete the current document, so
          doing these two in the other order simply leaves the draft behind. */
    async commitDraft() {
      const P = FM.scene && FM.scene.project;
      const eid = P && P.ofElement;
      if (!eid) return false;
      const pid = tabId();   // queue 936 review: THIS tab's own draft of this element, or nothing — see the template twin
      const rec = pid && FM.projects.list().find(p => p.id === pid);
      if (!rec || !rec.elementDraft || (rec.ofElement && rec.ofElement !== eid)) return false;
      /* ⚠️ queue 825: THE FLUSH MUST LAND — the same rule the TEMPLATE twin above got on 2 Sep, and this
         copy never did. writeScene returns false on quota, on a stale rev and on a read-back mismatch; the
         old code threw that away and went on to pack the doc ON DISK, which after a failed write is an
         OLDER version, wrote it over the element, and then discarded the draft holding his real edits.
         Keep the draft instead: it is the only copy left. */
      if (FM.storage && FM.storage.flushSync && !FM.storage.flushSync() && !FM.storage.lastWriteRefused()) return false;   // #1233: refused for room is no older version: the pack below is what is on the screen (docNow)
      if (!this.list().some(e => e.id === eid)) return false;     // deleted mid-edit — keep the draft
      /* …AND AN EMPTY WORKSPACE NEVER REPLACES AN ELEMENT THAT HAS LAYERS (also from the twin). A blank
         element is legitimate, so updateFrom allows an empty pack; a workspace that is empty while the
         element is not is a stub — a crash before hydration finished — not an edit. */
      const liveLayers = (FM.scene.layers || []).length;
      if (!liveLayers) { const cur = await this.getPack(eid); if (cur && cur.layers && cur.layers.length) return false; }
      const ok = await this.updateFrom(eid, pid, P.name);   // #948 fix 3: the name in the editor's field is the element's
      if (!ok) return false;                                       // failed write — keep the draft
      if (tabId() !== pid) { await FM.projects.discardDraft(pid); return true; }   // queue 936 review: see the template twin
      const list = FM.projects.list().filter(p => !p.elementDraft && !p.templateDraft && p.id !== pid);   // a template workspace is not somewhere to land either
      const back = (P.returnTo && list.some(p => p.id === P.returnTo)) ? P.returnTo : (list[0] && list[0].id);
      const home = await switchAwayTo(back);   // queue 936: nowhere to land closes to nothing — see the template twin (and #1004 F3)
      await FM.projects.discardDraft(pid);
      if (home) landOnHome();
      return true;
    },
    async updateFrom(eid, projectId, name) {
      const idx = this.list();
      const at = idx.findIndex(e => e.id === eid);
      if (at < 0) return false;                      // element deleted while it was being edited — refuse BEFORE writing anything
      const got = await packFromProject(projectId, false);
      if (!got || !got.pack.layers.length) return false;    // an element with no layers is meaningless
      const pack = got.pack, id = got.srcId;
      /* ⚠️ queue 915 clause 2: THIS IS THE ONE THAT LOST HIS EDIT. A refused write leaves the old pack in
         place; the unread result made this report success, commitDraft then deleted the workspace that
         held the only copy, and the card showed the new picture over the old element. */
      let put = false;
      try {
        const db = await openDB();
        put = await idbPut(db, 'elem:' + eid, pack);       // SAME key — this is the update
        db.close();
      } catch (e) { return false; }
      if (!put) return false;
      /* The pack is the element. If the index write fails the edit has still landed, so report success
         and leave the card's count/thumbnail stale — it self-heals on the next save. Returning false
         here would make the caller keep a draft for an element that is already up to date. */
      idx[at].count = pack.layers.length;
      libRename(idx[at], name);
      const th = liveThumbOf(id) || (await FM.projects.getThumb(id));   // queue 915 clause 6 — see liveThumbOf
      if (th) idx[at].thumb = th;
      /* MOST RECENTLY EDITED FIRST. Ezra: "the element is at the top of the element list because you
         just edited it". The Projects tab has sorted this way for months; the Elements list kept its
         creation order, so the one you were working on a second ago could be anywhere. */
      idx.unshift(idx.splice(at, 1)[0]);
      saveList(ELEM_INDEX, idx);
      return true;
    },
    async remove(eid) {
      saveList(ELEM_INDEX, this.list().filter(t => t.id !== eid));
      try { const db = await openDB(); await idbDel(db, 'elem:' + eid); db.close(); } catch (e) {}
    },
    // Duplicate an element (queue 374) — same construction as templates.duplicate, and the note above
    // it explains why the pack is copied whole rather than re-keyed.
    async duplicate(eid) {
      const pack = await this.getPack(eid); if (!pack) return false;
      const meta = this.list().find(e => e.id === eid); if (!meta) return false;
      const nid = newId('e');
      FM._mediaBusy = (FM._mediaBusy || 0) + 1;
      let ok = false;
      try {
        const db = await openDB(); const put = await idbPut(db, 'elem:' + nid, pack); db.close();
        if (!put) throw new Error('pack refused');   // queue 915: no copy landed, so no card for one
        const idx = this.list();
        idx.unshift(Object.assign({}, meta, { id: nid, name: (meta.name || 'Element') + ' copy' }));
        ok = saveList(ELEM_INDEX, idx);
        if (!ok) { try { const db2 = await openDB(); await idbDel(db2, 'elem:' + nid); db2.close(); } catch (e) {} }
      } catch (e) { ok = false; }
      FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1);
      return ok;
    },
    // Insert an element's layers into the current project at the playhead.
    async insert(eid) {
      const job = FM.jobBegin('elements.insert');   // queue 921 S0: same half-built window as templates.insertInto above
      try {
      let pack = null;
      try { const db = await openDB(); pack = await idbGet(db, 'elem:' + eid); db.close(); } catch (e) {}
      if (!pack) return false;
      const re = reIdLayers(pack.layers);
      // ONE CAMERA PER SCENE, here too (queue 732, hunt MEDIUM #15). templates.insertInto has had this guard since queue 617; an element
      // pack can carry a camera as well, and this path put the element's layers FIRST, so its camera was the one the composite found.
      if (FM.scene.layers.some(l => l.type === 'camera')) re.layers = re.layers.filter(l => l.type !== 'camera');
      const t0 = Math.min.apply(null, re.layers.length ? re.layers.map(l => l.start || 0) : [0]);
      re.layers.forEach(l => { const d = FM.time - t0; l.start = (l.start || 0) + d; if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(l, d); });   // keyframes are absolute time — inserted animation rides to the playhead
      FM.scene.layers = re.layers.concat(FM.scene.layers);
      await hydratePack(re.layers, pack.media, re.map, 'elem:' + eid);
      FM.scene.selectedId = re.layers[0] ? re.layers[0].id : FM.scene.selectedId;
      FM.scene.selectedIds = re.layers.map(l => l.id);
      if (FM.refreshAll) FM.refreshAll();
      if (FM.history) FM.history.commit();
      FM.storage.autosave();
      return true;
      } finally { FM.jobEnd(job); }
    },
  };

  // ================= Custom fonts (global library) =================
  // Imported TTF/OTF/WOFF files live in a global index (fm.fonts) + blobs in IDB under 'font:<id>',
  // mirroring templates/elements. Each is registered once via the FontFace API so canvas text can use
  // it, and survives reload. Fonts are GLOBAL — imported once, they appear in every project's picker.
  // A text layer references a font by its generated `css` token ('FMF<id>, sans-serif'); the token is
  // machine-generated (alnum only), so splicing it straight into ctx.font carries no injection risk.
  const FONT_INDEX = 'fm.fonts', FONT_EMBED_LIMIT = 4 * 1024 * 1024;
  const FONT_FAMILY = /^FMF[A-Za-z0-9]{1,60}$/;   // the one form import() mints
  const FILE_FONTS = 100, ALL_FONTS = 1000;       // the most one opened project may bring (applyEmbedded), and how long the list may be before a file adds none
  const _fontReg = new Set();   // ids already handed to document.fonts (keeps rehydrate idempotent)
  function fontFileOk(file) {
    if (!file) return false;
    const n = (file.name || '').toLowerCase();
    return /\.(ttf|otf|woff2?|ttc)$/.test(n) || /^font\//.test(file.type || '') || (file.type || '').indexOf('font') >= 0;
  }
  function fontCard(id, file) {   // an imported font's entry, from its id and its file: the family is made of the id, so an entry made again (entryAgain) is the one his texts name
    const family = 'FMF' + id.replace(/[^a-z0-9]/gi, '');
    const name = String(file.name || 'Custom font').replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Custom font';
    return { id: id, name: name, family: family, css: family + ', sans-serif' };
  }
  async function registerFace(family, file) {
    if (!file || !window.FontFace) return false;
    try { const ff = new FontFace(family, await file.arrayBuffer()); await ff.load(); document.fonts.add(ff);
      FM.fonts.faceLoaded();
      return true; }
    catch (e) { return false; }
  }

  FM.fonts = {
    /* EVERY LINE BREAK MEASURED BEFORE A FACE ARRIVES WAS MEASURED IN THE FALLBACK FONT, and
     * FM.textLines caches wraps under a key built from ctx.font — which is the SAME STRING before and
     * after the real face loads. Only measureText changes, so the key could not tell the two apart and
     * the fallback's line breaks were served for the rest of the session, in the preview AND in the
     * export. rehydrateAll has always called requestRender() here with a comment saying "so canvas
     * text reflows"; the re-render fired and the cache handed it back the same wrong lines, which is
     * the shape this whole queue keeps turning up — a guard that reads as protection and cannot fire.
     * Bumping a generation is enough: it is part of the wrap key, so every cached wrap in the project
     * is invalidated at once without walking the layers. Called from registerFace, the single place a
     * face actually becomes available, rather than from each of its callers. (#686) */
    faceLoaded() {
      FM.fontGen = (FM.fontGen || 0) + 1;
      if (FM.requestRender) FM.requestRender();
      return FM.fontGen;
    },
    list() { return listFor(FONT_INDEX); },
    // Register every imported font not already live. Idempotent — safe on each boot / project switch;
    // only unregistered ids touch IDB. Re-renders once the faces are ready so canvas text reflows.
    async rehydrateAll() {
      const pending = this.list().filter(f => f && f.id && !_fontReg.has(f.id));
      if (!pending.length) return;
      let any = false;
      try {
        const db = await openDB();
        for (const f of pending) {
          const rec = await idbGet(db, 'font:' + f.id);
          // Only mark as registered on SUCCESS — otherwise a transiently-failed load (e.g. IDB not
          // ready yet) would be skipped forever. A permanently-broken blob just re-reads IDB each boot.
          if (rec && rec.file && await registerFace(f.family, rec.file)) { _fontReg.add(f.id); any = true; }
        }
        db.close();
      } catch (e) {}
      if (any && FM.requestRender) FM.requestRender();
    },
    async getFile(id) { try { const db = await openDB(); const r = await idbGet(db, 'font:' + id); db.close(); return r && r.file ? r.file : null; } catch (e) { return null; } },
    // Import a font File: validate → register → persist (IDB blob + index). Returns the record (with
    // .css to drop straight onto layer.fontFamily) or null on failure.
    async import(file) {
      if (!fontFileOk(file)) { if (FM.toast) FM.toast('Pick a .ttf, .otf or .woff font file'); return null; }
      const id = newId('f');
      const card = fontCard(id, file), family = card.family;
      if (!await registerFace(family, file)) { if (FM.toast) FM.toast("Couldn't read that font file"); return null; }
      _fontReg.add(id);
      /* queue 915 clause 2: the font file is the font. Unread, a refused write still said "added" and
         listed it — and after a reload its text fell back to the default face with nothing to explain it. */
      let put = false;
      try { const db = await openDB(); put = await idbPut(db, 'font:' + id, { file: file }); db.close(); } catch (e) {}
      if (!put) {
        _fontReg.delete(id);
        if (FM.toast) FM.toast('Storage is full. That font could not be saved');
        return null;
      }
      const idx = this.list(); idx.push(card);
      if (!saveList(FONT_INDEX, idx)) {   // see templates.save — a font that cannot be indexed is not imported
        _fontReg.delete(id);
        try { const db2 = await openDB(); await idbDel(db2, 'font:' + id); db2.close(); } catch (e) {}
        if (FM.toast) FM.toast('Storage is full. That font could not be saved');
        return null;
      }
      if (FM.requestRender) FM.requestRender();
      if (FM.toast) FM.toast('Font “' + card.name + '” added');
      return card;
    },
    async remove(id) {
      saveList(FONT_INDEX, this.list().filter(f => f.id !== id));
      try { const db = await openDB(); await idbDel(db, 'font:' + id); db.close(); } catch (e) {}
    },
    // Open a file picker and import the chosen font; calls back with the new record on success.
    pick(onDone) {
      const input = document.createElement('input'); input.type = 'file';
      input.accept = '.ttf,.otf,.woff,.woff2,.ttc,font/*'; input.style.display = 'none';
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0]; input.remove();
        if (!file) return;
        const rec = await this.import(file);
        if (rec && onDone) onDone(rec);
      });
      document.body.appendChild(input); input.click();
    },
    // Register fonts embedded in an imported .fmotion.json so its text renders on this device too.
    // Adds only fonts the library doesn't already have, keyed by their (stable) family token.
    async applyEmbedded(fontsObj, came) {   // came: an array that gets the ids of those it added
      if (!fontsObj) return 0;
      if (typeof fontsObj !== 'object' || Array.isArray(fontsObj)) return 1;
      const haveFam = new Set(this.list().map(f => f.family));
      /* #1102: the name in a file is a stranger's string, and it goes into the one list every project shares, in localStorage (about 5 MB on a phone): a
         name of megabytes, or fonts without end, left no room for any project to be saved, long after the file's own was deleted. Cut where a friend's
         is (js/collab-media.js NAME_MAX); and no project draws with a hundred fonts of its own. */
      const keys = Object.keys(fontsObj);
      let failed = Math.max(0, keys.length - FILE_FONTS);
      for (const key of keys.slice(0, FILE_FONTS)) {
        const fd = fontsObj[key];
        const name = (fd && typeof fd.name === 'string' && fd.name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 200)) || 'Imported font';
        /* #1102, the rest of it: …and only a family of the app's own making, which a friend's device is already held to (js/collab-media.js). A file naming
           the app's own typeface had its letters drawn with the file's font, in every project and at every start from then on. */
        if (!fd || typeof fd.family !== 'string' || !FONT_FAMILY.test(fd.family)) { failed++; continue; }
        if (haveFam.has(fd.family)) continue;
        // …and not a hundred more with every project of a backup. (No limit on ONE font's size: his own backup may carry one of 96 MB, _backupEmbedLimit.)
        if (this.list().length >= ALL_FONTS) { failed++; continue; }
        let file = null;
        try { file = await dataURLToFile(fd.dataURL, name); } catch (e) {}
        if (!file || !await registerFace(fd.family, file)) { failed++; continue; }
        const nid = newId('f'); _fontReg.add(nid);
        let put = false;   // queue 915 clause 2: registered for this session either way, but only a stored font is listed
        try { const db = await openDB(); put = await idbPut(db, 'font:' + nid, { file: file }); db.close(); } catch (e) {}
        if (!put) { _fontReg.delete(nid); failed++; continue; }
        /* #1042: INTO THE LIST AS IT STANDS NOW. Each font above waits three times, and the list that was read before the first wait was written back
           whole at the end: a font he picked meanwhile (or one that came from a friend) was written out of it, and the next start-up deleted its file. */
        const idx = this.list();
        /* …and into it once. The same font can come in by two doors at the same time (a friend's, and a file he opens), and both had looked before
           either was in: the list held it twice, with two files. And a list that cannot be written leaves no file behind, as import() has it */
        const twice = idx.some(f => f && f.family === fd.family);
        if (!twice) idx.push({ id: nid, name: name, family: fd.family, css: fd.family + ', sans-serif' });   // #1102: the app's own form, never the opened file's string
        if (twice || !saveList(FONT_INDEX, idx)) {
          _fontReg.delete(nid); if (!twice) failed++;
          try { const db2 = await openDB(); await idbDel(db2, 'font:' + nid); db2.close(); } catch (e) {}
          if (!twice) continue;
        } else if (came) came.push(nid);
        haveFam.add(fd.family);
      }
      return failed;
    },
  };

  /* ---- Canvas presets (queue 183) ----------------------------------------------------------
   * His words: "This settings menu shall have an option that says save project as preset", with a
   * screenshot of the CANVAS SETTINGS dialog — so a preset here is that dialog's own contents: the
   * aspect, the size, the frame rate and the background. Nothing else. Deliberately not the layers,
   * not the duration, not the effects: the dialog he pointed at sets up an empty canvas, and a
   * "preset" that quietly dragged a copy of the project along would be a different feature wearing
   * the same word.
   *
   * localStorage rather than IndexedDB — this is a handful of small records, and the new-project
   * dialog needs them SYNCHRONOUSLY as it opens; an await there would have the chips pop in after
   * the card is already on screen. Everything here is validated on the way OUT as well as in: the
   * store is user-editable text on disk, and a preset with a junk width should not be able to make a
   * project 0 pixels wide. */
  // Flush the pending (debounced) save when the tab is hidden/closed so the last edit isn't lost.
  window.addEventListener('pagehide', () => { if (FM.scene) FM.storage.flushSync(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && FM.scene) FM.storage.flushSync(); });
  /* #1233: the spare copy cannot be written while a page is going, so a computer asks first when neither store has his last change (a phone's browser never does). Back on the
     screen: is the copy still there? And a page that comes back out of the browser's own cache starts again: what it had open may be another window's by now. */
  window.addEventListener('beforeunload', e => {
    if (!FM.scene) return;
    FM.storage.flushSync();   // always: his last change may be the first that does not fit
    if (unsavedOnScreen()) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') lookAgain(); });
  window.addEventListener('pageshow', e => { if (e.persisted && boundId && !onScreenOnly()) window.location.reload(); });
})(window.FM);
