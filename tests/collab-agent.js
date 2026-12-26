/* FreeMotion — the Tier-3 test agent (queue 921 S2, spec §25.3).
 *
 * TEST-ONLY. `js/collab-core.js` loads it, and only when the page is on loopback AND carries
 * `fmtest=collab`. GitHub Pages satisfies neither, so this cannot reach a phone.
 *
 * WHY IT EXISTS. Tier 3 is three REAL app instances — separate origins, so separate localStorage,
 * IndexedDB and Web Locks with no storage code changed — talking to each other through a switchboard
 * in the test frame. The test is on a different origin from every instance, so it cannot touch their
 * documents directly. It drives them by RPC instead, through a FIXED ACTION TABLE: there is no
 * `eval`, no arbitrary property write, and nothing here can reach a piece of the app the table does
 * not name. That is deliberate — a test agent that could run anything is a test agent whose result
 * proves whatever it was told to prove.
 *
 * RPC:  parent → frame  {fmRpc:id, act, args}
 *       frame → parent  {fmRpc:id, ok:true, val} | {fmRpc:id, ok:false, err}
 */
(function (FM) {
  'use strict';
  if (!FM || !FM.collab) return;
  const C = FM.collab;

  function param(k) {
    const m = new RegExp('[?&]' + k + '=([^&]*)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }
  const TAG = param('tag') || 'x';
  C._agentTag = TAG;

  function post(msg) { try { window.parent.postMessage(msg, '*'); } catch (e) {} }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ── links ────────────────────────────────────────────────────────────────────────────────────
   * Every instance reaches every other through the switchboard, so a link is just a PostLink whose
   * `target` is the parent window. The host side has to be able to accept a peer it has never heard
   * of — see the greeter below. */
  const links = Object.create(null);           // peerTag -> endpoint
  /* ⚠️ A CLOSED ENDPOINT IS NOT A LINK. `Session.stop()` closes every endpoint it holds, which removes
     the PostLink's own message listener — so a cache that handed the same object back after a session
     ended produced a link that looked connected and delivered nothing, and the next join simply timed
     out with no error anywhere. */
  function linkTo(peer) {
    if (links[peer] && links[peer].open) return links[peer];
    links[peer] = C.link.PostLink({ self: TAG, peer: peer, target: window.parent, origin: '*' });
    return links[peer];
  }

  /* THE GREETER. A guest's very first message arrives before the host has any endpoint for it, so
     something has to be listening that is not a link. It creates the link, registers the peer with
     the session, and hands that FIRST message straight on — the PostLink's own listener was added
     during this same dispatch, so the DOM will not deliver the event to it as well. */
  window.addEventListener('message', function (e) {
    const d = e && e.data;
    if (!d || d.fmLink !== 1 || d.to !== TAG) return;
    if (links[d.from] && links[d.from].open) return;     // its own listener will deliver this
    const S = C.session;
    if (!S || !S.isOwner) return;
    const ep = linkTo(d.from);
    const mid = S.addPeer(ep, { role: 'editor', name: d.from, color: '#4488ff' });
    ep._mid = mid;
    if (typeof ep.onmessage === 'function') ep.onmessage(d.ch, d.data, ep);
  });

  /* ── the fixed action table ─────────────────────────────────────────────────────────────────── */
  function snap936() {
    const all = (FM.projects && FM.projects.list()) || [];
    const real = all.filter(function (p) { return !p.elementDraft && !p.templateDraft; });
    const home = document.getElementById('home-screen');
    const et = home && home.querySelector('.hm-empty-title');
    const keys = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^fm\.proj\./.test(k)) keys.push(k); } } catch (e) {}
    return {
      projects: real.length, names: real.map(function (p) { return p.name; }), all: all.length,
      cur: FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : 'no FM.storage',   // THIS window's project
      shared: FM.projects ? FM.projects.currentId() : null,
      homeOpen: !!(FM.home && FM.home.isOpen && FM.home.isOpen()),
      emptyTitle: et ? et.textContent : '', arrow: !!document.getElementById('hm-arrow936'), emptyLine: (function () { const q = home && home.querySelector('.hm-empty p'); return q ? q.textContent : ''; })(), openBadges: home ? home.querySelectorAll('.hm-open-badge').length : -1,
      docKeys: keys, docNames: keys.map(function (k) { try { return (JSON.parse(localStorage.getItem(k)).project || {}).name; } catch (e) { return '?'; } }), sceneName: FM.scene && FM.scene.project && FM.scene.project.name, layers: (FM.scene && FM.scene.layers || []).length
    };
  }
  const ACTS = {
    /* Wait until the app has finished booting: FM.scene populated and storage settled. */
    ready: async function () {
      for (let i = 0; i < 200; i++) {
        /* …and the collab UI (5 Oct): a relaunched frame under load can have its project before js/collab-ui.js has run, and
           every act that reads C.ui then threw "Cannot read properties of undefined (reading '_relay')" — v17.23's phone
           pass went red on 967 5 for exactly that, and the test passed alone twice. Ready means the whole app is there. */
        /* …and LANDED (20 Nov, #1243 F-1's full pass). FM.scene.project exists from app.js's first line (FM.newScene(), no
           layers) and currentId() reads fm.currentProject, which a reload keeps — so both held BEFORE the boot's
           storage.load() had put the project into the scene. This agent is a dynamically inserted async=false script: it runs
           as soon as it is fetched, which can be before DOMContentLoaded and init(). Measured: 3 reboots in 10 answered ready
           with the boot's load not finished (FM_LANDED false), and in a full pass 690's second-window test read a reloaded
           window's layers as [] — Title and Before gone too, which no refused save can do. window.FM_LANDED is the app's
           own "the boot's load has finished" (app.js sets it on every path, a failed load and a fresh start included). */
        if (FM.scene && FM.scene.project && FM.storage && FM.projects && FM.projects.currentId() && (!FM.collab || FM.collab.ui) && window.FM_LANDED === true) break;
        /* queue 936: a real fresh start (`fmseed=0`) has NO project and never will until one is made — the boot is
           done when Home is up. A seeded instance still has its project first: migrate() sets it before Home opens. */
        if (/(^|[?&])fmseed=0(&|$)/.test(location.search) && FM.home && FM.home.isOpen && FM.home.isOpen()) break;
        await sleep(100);
      }
      return { tag: TAG, pid: FM.projects.currentId(), phone: !!(FM.mobile && FM.mobile.isPhone && FM.mobile.isPhone()), w: window.innerWidth, landed: window.FM_LANDED === true };
    },
    state: function () {
      const S = C.session;
      return {
        tag: TAG, pid: FM.projects.currentId(), active: C.active, role: C.role,
        layers: (FM.scene.layers || []).map(function (l) { return l.id; }),
        names: (FM.scene.layers || []).map(function (l) { return l.name; }),
        selected: FM.scene.selectedId,
        hash: S ? S.hash() : null, baseHash: S ? S.baseHash() : null,
        mid: S ? S.mid : null, bs: S ? S.bs : null, online: S ? S.online : null,
        pending: S ? Object.keys(S._pending()).length : 0,
        outstanding: S ? S._outstanding().length : null   /* null, NOT 0, when there is no session (queue 921): a test waiting for "outstanding === 0" otherwise reads a DEAD session as "all caught up" — which is exactly how a session killed at boot passed for finished */,
        held: S ? S._held().length : 0,
        stats: S ? S.stats : null,
        clashes: S ? (S.clashes || 0) : 0,
        canUndo: S ? S.canUndo() : null,
        undoDepth: S ? S._undoDepth() : null,
        reports: S ? S.reports.length : 0
      };
    },
    hash: function () { return C.session ? C.session.hash() : null; },
    doc: function () {
      const v = C.bridge.view();
      return { project: v.project, layers: v.layers };
    },
    /* Every fm.proj.* document as its raw string, so "byte-identical" means byte-identical (§24). */
    projects: function () {
      const out = { index: localStorage.getItem('fm.projects'), cur: localStorage.getItem('fm.currentProject'), docs: {} };
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('fm.proj.') === 0) out.docs[k] = localStorage.getItem(k);
      }
      return out;
    },
    idbDump: async function () {
      const out = {};
      try {
        const req = indexedDB.open('freemotion');
        const db = await new Promise(function (res, rej) { req.onsuccess = function () { res(req.result); }; req.onerror = function () { rej(req.error); }; });
        const names = Array.prototype.slice.call(db.objectStoreNames);
        for (let i = 0; i < names.length; i++) {
          const tx = db.transaction(names[i], 'readonly');
          const keys = await new Promise(function (res) { const r = tx.objectStore(names[i]).getAllKeys(); r.onsuccess = function () { res(r.result); }; r.onerror = function () { res([]); }; });
          out[names[i]] = keys.map(String).sort();
        }
        db.close();
      } catch (e) { out._err = String(e); }
      return out;
    },
    /* A clean document to start a test group from. Built through FM.makeLayer, because a hand-written
       layer literal with no `transform` takes the timeline rebuild down inside applyScene. */
    setScene: async function (a) {
      const names = (a && a.names) || ['Alpha', 'Beta', 'Gamma'];
      const layers = names.map(function (n, i) { return FM.makeLayer('shape', { name: n, start: i, duration: 3 }); });
      await FM.storage.applyScene({
        project: { width: 320, height: 240, fps: 30, duration: 5, background: '#000000', name: (a && a.name) || 'T3' },
        layers: layers, selectedId: null, selectedIds: []
      });
      FM.history.reset();
      FM.selectLayer(null);
      FM.storage.flushSync();
      return FM.scene.layers.map(function (l) { return l.id; });
    },
    /* §24's IndexedDB comparison needs a record of HIS to compare. `setScene` builds shape layers and
       shapes write no media at all, so `idbDump().media` was empty or near-empty and "not one byte of
       his own data moves" was an assertion that could not fail whatever a join did. A FIXED key, so a
       second run of the suite overwrites this one record instead of adding another (queue 921). */
    /* The record must belong to a REAL layer of this instance's own project (queue 921). Written under a made-up
       key it is an orphan by construction, and pruneOrphans deleting it is the app working correctly — measured:
       the "not one byte of his own data moves" test passed alone and failed in suite order, purely on whether a
       sweep happened to run. A record hung off his own layer is the thing the test means to watch. */
    seedMedia: async function (a) {
      let L = FM.scene.layers[0];
      if (!L) { FM.addShapeLayer('rect'); L = FM.scene.layers[0]; if (FM.history) FM.history.commit(); }
      if (!L) return null;
      const key = (a && a.key) || L.id;
      const ok = await FM.storage.writeMedia(key, { file: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), kind: 'image' });
      try { FM.storage.flushSync(); } catch (e) {}
      return ok ? key : null;
    },
    flush: function () { FM.storage.flushSync(); return true; },
    persist: function () { return C.session ? C.session.persist() : false; },
    /* §12.4: come back after a reload with a link and work out what is still owed. */
    rejoin: async function (a) {
      const r = await C.reopen({ link: linkTo((a && a.host) || 'h'), role: 'editor', mid: (a && a.mid) || 'g', autoTick: false });
      return r ? { owed: r.owed, gpid: r.gpid, bs: r.session.bs } : null;
    },
    select: function (a) { FM.selectLayer(a && a.id != null ? a.id : a); return FM.scene.selectedId; },
    /* A real edit: write the property and commit, which is what every inspector control does. The
       commit is the seam collab hangs off, so this exercises the whole §9 path. */
    setProp: function (a) {
      const l = (FM.scene.layers || []).filter(function (x) { return x.id === a.id; })[0];
      if (!l) throw new Error('no layer ' + a.id);
      l[a.key] = a.value;
      FM.history.commit();
      return l[a.key];
    },
    commit: function () { FM.history.commit(); return true; },
    undo: function () { FM.history.undo(); return true; },
    redo: function () { FM.history.redo(); return true; },
    addLayer: function (a) {
      const L = FM.makeLayer((a && a.type) || 'shape', { name: (a && a.name) || 'New', start: 0, duration: 3 });
      if (a && a.id) L.id = a.id;
      FM.insertLayer(L);
      FM.history.commit();
      return L.id;
    },
    deleteLayer: function (a) { FM.deleteLayer(a && a.id != null ? a.id : a); FM.history.commit(); return true; },
    tick: function (a) { return C.session ? C.session.tick((a && a.scope) || 'hot') : 0; },
    /* §12.1: arm. No signalling in S2 — the switchboard is the rendezvous. */
    share: function (a) {
      const S = C.share({ ownerInfo: { name: (a && a.name) || TAG, color: '#ff8800' }, autoTick: false });
      return { mid: S.mid, epoch: S.epoch, tidied: S.tidied };
    },
    /* §12.2: join. `onConflict` picks between refuse / replace / keepFirst. */
    join: async function (a) {
      const r = await C.join({ link: linkTo((a && a.host) || 'h'), role: (a && a.role) || 'editor', name: TAG, onConflict: a && a.onConflict, autoTick: false });
      return { gpid: r.gpid, mid: r.session.mid, bs: r.session.bs };
    },
    leave: async function (a) { const nid = await C.leave({ keep: !a || a.keep !== false }); return nid; },
    end: function () { C.end(); return true; },
    /* The switchboard cuts the wire; this tells the instance the wire is cut, which is what a real
       link's close event would do. Kept separate so a test can assert the two halves independently. */
    offline: function (a) { if (C.session) C.session.setOnline(!(a && a.down)); return C.session ? C.session.online : null; },
    role: function (a) { if (C.session && C.session.host) C.session.host.setRole(a.mid, a.role); return true; },
    kick: function (a) { if (C.session) C.session.dropPeer(a.mid); return true; },
    saveMyVersion: async function () {
      const S = C.session;
      if (!S) throw new Error('no session');
      return await FM.projects.duplicateFrom({ project: S.myVersion().project, layers: S.myVersion().layers }, { name: 'My version' });
    },
    dom: function (a) {
      const el = document.querySelector(a.sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { text: (el.textContent || '').slice(0, 200), x: r.x, y: r.y, w: r.width, h: r.height, cls: el.className };
    },
    settings: function (a) {
      if (!FM.settings) return null;
      if (a && 'value' in a) { FM.settings.set(a.key, a.value); return FM.settings.get(a.key); }
      return FM.settings.get(a.key);
    },
    /* Strips `fmwipe` on the way back: the flag is a BOOT-time reset and a reload that kept it would
       clear the very document the reload is supposed to bring back. */
    reload: function () {
      const url = location.href.replace(/([?&])fmwipe=1(&|$)/, function (m, a, b) { return b ? a : ''; });
      setTimeout(function () { location.replace(url); }, 10);
      return true;
    },
    wipe: function () { try { localStorage.clear(); } catch (e) {} return true; },
    /* queue 936: what a fresh start left behind — projects listed, one open, the empty state, the OPEN badge, and
       every project doc in storage (a fresh start must write none). */
    fresh936: function () { return snap936(); },
    /* #989: what the boot's arrow recorder (window.__fm989, below) saw, with this boot's clock now */
    arrow989: function () {
      const r = window.__fm989;
      if (!r) return null;
      return { now: Math.round(performance.now() - r.t0), s: r.s.slice(), grid: r.grid.slice(), look: document.documentElement.getAttribute('data-home'),
        w: innerWidth, projects: snap936().projects, homeOpen: !!(FM.home && FM.home.isOpen && FM.home.isOpen()) };
    },
    /* queue 942: into the editor on a project, as he leaves the app from inside one */
    enterEditor942: async function () {
      if (!FM.projects.currentId()) await FM.projects.create({ name: 'In the editor', confirmed: true });
      if (FM.home && FM.home.isOpen && FM.home.isOpen()) FM.home.close();
      await sleep(600);
      let v = null; try { v = localStorage.getItem('fm.view'); } catch (e) {}
      return { homeOpen: !!(FM.home && FM.home.isOpen && FM.home.isOpen()), view: v, cur: FM.projects.currentId(), first: window.FM_FIRST_LOAD };
    },
    /* #967: share the open project through the real Share button (Labs on, a name), so it holds a kept room — then the
       state a relaunch is judged by. The boot is watched from its first script: `__fm967` (below) records every
       C.share and whether Home was up at that moment, because a room armed behind Home and stopped a second later would
       leave no trace in a snapshot taken afterwards. */
    share967: async function () {
      FM.settings.set('collabLabs', true); C.ui.syncLabs();
      C.ui.setProfile('Cold 967', C.ui.PALETTE[0]);
      if (FM.home && FM.home.isOpen && FM.home.isOpen()) FM.home.close();
      await sleep(400);
      await C.ui.share();
      C.ui.close();
      await sleep(300);
      return ACTS.collab967();
    },
    collab967: function () {
      const S = C.session, pid = FM.projects.currentId();
      let rec = false; try { rec = !!localStorage.getItem('fm.collab.host.' + pid); } catch (e) {}
      return {
        pid: pid, homeOpen: !!(FM.home && FM.home.isOpen && FM.home.isOpen()), session: !!S, owner: !!(S && S.isOwner),
        relay: !!(C.ui && C.ui._relay && C.ui._relay()), rec: rec, locks: C.ui && C.ui._locks ? C.ui._locks() : null,   // no UI yet = nothing armed (5 Oct)
        first: window.FM_FIRST_LOAD, agentBeforeApp: !!window.__fmAgentBeforeApp, armed: (window.__fm967 || []).slice(), toasts: (window.__fm967t || []).slice()
      };
    },
    homeClose967: async function () { if (FM.home && FM.home.isOpen()) FM.home.close(); await sleep(50); return true; },
    /* #967 B3: the app's own question card — what it says, and (with `answer`) a tap on one of its two buttons. */
    ask967: function (a) {
      const el = document.getElementById('fm-ask');
      if (!el || el.classList.contains('hidden')) return { up: false };
      const out = { up: true, title: el.querySelector('.fm-ask-title').textContent, msg: el.querySelector('.fm-ask-msg').textContent,
        ok: el.querySelector('.fm-ask-ok').textContent, cancel: el.querySelector('.fm-ask-cancel').textContent };
      if (a && a.answer) el.querySelector(a.answer === 'ok' ? '.fm-ask-ok' : '.fm-ask-cancel').click();
      return out;
    },
    /* a NEW session: what a phone does when the app was closed and is opened again (sessionStorage is per session) */
    newSession942: function () {
      try { sessionStorage.clear(); } catch (e) {}
      const url = location.href.replace(/([?&])fmwipe=1(&|$)/, function (m, a, b) { return b ? a : ''; });
      setTimeout(function () { location.replace(url); }, 10);
      return true;
    },
    /* a window with nothing open doing what it does when it is hidden or switches: flush, stamp its card, re-render Home */
    fresh936flush: async function () {
      FM.storage.flushSync(); FM.projects.touchCurrent(true);
      if (FM.home && FM.home.refresh) FM.home.refresh();
      await sleep(400); return snap936();
    },
    fresh936make: async function () { await FM.projects.create({ name: 'First', confirmed: true }); if (FM.home && FM.home.refresh) FM.home.refresh(); await sleep(700); return snap936(); },   // Home re-renders as it does when he comes back to it
    /* #1412: what the clipboard holds, a layer made and copied, and nothing kept */
    clip1412: function () { return { n: (FM.clipboard || []).length, names: (FM.clipboard || []).map(function (e) { return e.snapshot.name; }) }; },
    clip1412copy: async function () { await FM.projects.create({ name: 'Copied from', confirmed: true }); await sleep(300); const L = FM.makeLayer('text', { name: 'Kept 1412', text: 'Kept' }); FM.scene.layers.push(L); FM.scene.selectedIds = [L.id]; FM.scene.selectedId = L.id; const n = FM.copySelection(); await sleep(600); return n; },
    clip1412none: async function () { FM.clipboard = []; return FM.storage.keepClip(null); },
    fresh936delete: async function () {
      const cur = FM.projects.currentId();
      const ids = cur ? [cur] : FM.projects.list().filter(function (p) { return !p.elementDraft && !p.templateDraft; }).map(function (p) { return p.id; });
      for (const id of ids) await FM.projects.remove(id);
      await sleep(900); return snap936();
    },
    /* his reinstall-then-restore: back up the one project, delete it, restore — the cards come back, nothing is opened */
    fresh936restore: async function () {
      const b = await FM.storage.buildBackup();
      const id = FM.projects.currentId(); if (id) await FM.projects.remove(id); await sleep(600);
      const r = await FM.storage.restoreBackup(b, null);
      if (FM.home && FM.home.refresh) FM.home.refresh();
      await sleep(900);
      const out = snap936(); out.restored = r && r.restored; return out;
    },
    /* S6 (§14.2): what the boot did with an invite — the stash, and whether the address still shows it. */
    pendingJoin: function () {
      let pj = null;
      try { pj = JSON.parse(localStorage.getItem('fm.pendingJoin') || 'null'); } catch (e) {}
      return { pj: pj, hash: location.hash, search: location.search, labsCard: !!document.getElementById('collab-labs-ask') };
    },
    /* The version label's force-update goes to `base + '?fresh=' + ts`: a NEW query and NO fragment. The
       same navigation, keeping only the two flags that make this a test instance at all. */
    freshReload: function () {
      const base = location.href.split('?')[0].split('#')[0];
      setTimeout(function () { location.replace(base + '?fresh=' + Date.now() + '&fmtest=collab&tag=' + encodeURIComponent(TAG)); }, 10);
      return true;
    },
    wait: function (a) { return sleep((a && a.ms) || 50).then(function () { return true; }); },
    /* Export freeze (§8.9): the flag the exporter itself sets, driven directly so no 4-minute render
       has to happen for a rule about what the flag means to be measurable. */
    exportBegin: function () { FM._exporting = true; return true; },
    exportEnd: function () { FM._exporting = false; return true; },
    jobBegin: function () { ACTS._job = FM.jobBegin('agent'); return FM.jobDepth(); },
    jobEnd: function () { FM.jobEnd(ACTS._job); ACTS._job = null; return FM.jobDepth(); },

    /* ── §15 media (S4) ─────────────────────────────────────────────────────────────────────────
     * `addMedia` imports a REAL file through the app's own import path — `FM.loadVideoFile` /
     * `FM.loadImageFile` then `FM.addMediaLayer` — because the thing under test is what the app does
     * with a file, and a hand-built record would skip the very step (the File object, its name, its
     * size, its lastModified) the manifest is keyed by. `splash.mp4` is served from this instance's
     * OWN origin, so nothing leaves the machine. */
    addMedia: async function (a) {
      const kind = (a && a.kind) || 'image';
      let file = null;
      if (kind === 'video') {
        const r = await fetch('splash.mp4');
        file = new File([await r.blob()], (a && a.name) || 'splash.mp4', { type: 'video/mp4', lastModified: 1600000000000 });
      } else if (kind === 'audio') {
        file = new File([wav(0.25, (a && a.hz) || 440)], (a && a.name) || 'tone.wav', { type: 'audio/wav', lastModified: 1600000001000 });
      } else {
        file = new File([await png((a && a.rgb) || [255, 40, 40])], (a && a.name) || 'square.png', { type: 'image/png', lastModified: 1600000002000 });
      }
      const rec = (kind === 'image') ? await FM.loadImageFile(file) : await FM.loadVideoFile(file);
      FM.addMediaLayer(rec);
      FM.history.commit();
      const L = FM.scene.layers[FM.scene.selectedId ? FM.scene.layers.findIndex(function (x) { return x.id === FM.scene.selectedId; }) : FM.scene.layers.length - 1] || FM.scene.layers[FM.scene.layers.length - 1];
      return { id: L.id, size: file.size, name: file.name, type: L.type };
    },
    /* HUNT-d (queue 690): a BIG phone clip imported through the app's own path (FM.loadVideoFile, FM.addMediaLayer), and
       the app closed the moment it lands — while its file is still being written to the store. That is what an iPhone
       does when it throws the app out of memory after a large import, or when he swipes it away. The file is splash.mp4
       with a `free` box of padding after it (a box every MP4 reader skips), so it opens as the real clip does but is big
       enough that writing it takes longer than the close. */
    importThenClose: async function (a) {
      const r = await fetch('splash.mp4');
      const head = new Uint8Array(await r.arrayBuffer());
      const pad = Math.max(8, Math.round(((a && a.mb) || 96) * 1024 * 1024));
      const box = new Uint8Array(8);
      new DataView(box.buffer).setUint32(0, pad);
      box.set([0x66, 0x72, 0x65, 0x65], 4);
      const file = new File([head, box, new Uint8Array(pad - 8)], (a && a.name) || 'IMG_4410.MOV', { type: 'video/mp4', lastModified: 1600000003000 });
      const rec = await FM.loadVideoFile(file);
      FM.addMediaLayer(rec);
      FM.history.commit();
      const L = FM.scene.layers.filter(function (x) { return x.id === FM.scene.selectedId; })[0];
      ACTS.reload();
      return { id: L ? L.id : null, name: L ? L.name : null, size: file.size };
    },
    mediaState: function () {
      const S = C.session;
      if (!S || !C.media) return null;
      const st = C.media.state(S), p = C.media.pending(S);
      return st ? { files: st.files, done: st.done, failed: st.failed, pct: st.pct, queued: st.queued, inFlight: st.inFlight, mine: st.mine, peer: st.peer, pending: p.n, stats: st.stats } : null;
    },
    /* One RPC that ticks until the media is settled, instead of a round trip per tick: three real
       origins and a 649 KB file is a lot of postMessage otherwise. */
    mediaWait: async function (a) {
      const deadline = Date.now() + ((a && a.ms) || 30000);
      while (Date.now() < deadline) {
        if (C.session) C.session.tick('full');
        const p = C.media && C.session ? C.media.pending(C.session) : { n: 0 };
        const st = C.media && C.session ? C.media.state(C.session) : null;
        if (!p.n && st && (!a || !a.files || st.done >= a.files)) return st;
        await sleep(80);
      }
      return C.media && C.session ? C.media.state(C.session) : null;
    },
    /* What is actually on this device for a layer: the record, not a belief about it. */
    record: async function (a) {
      const r = await FM.storage.readMedia(a.id);
      const m = FM.media.get(a.id);
      return { disk: !!(r && r.file), size: r && r.file ? r.file.size : 0, name: r && r.file ? r.file.name : null, rev: r ? (r.rev || 0) : null, kind: r ? r.kind : null, live: !!(m && m.file) };
    },
    /* §26 S4's pixel check: render the real scene and count the pixels that are not the background.
       A byte count proves a transfer; this proves a PICTURE. */
    ink: async function (a) {
      const t = (a && a.t) || 0;
      for (let i = 0; i < 120; i++) {
        let waiting = 0;
        (FM.scene.layers || []).forEach(function (l) {
          const m = FM.media.get(l.id);
          if (m && m.el && m.kind === 'video' && m.el.readyState < 2) waiting++;
        });
        if (!waiting) break;
        await sleep(100);
      }
      const P0 = FM.scene.project;
      const cv = document.createElement('canvas');
      cv.width = P0.width; cv.height = P0.height;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      FM.renderScene(ctx, FM.scene, t);
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let lit = 0, seen = Object.create(null), n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 24 || d[i + 1] > 24 || d[i + 2] > 24) lit++;
        const k = (d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4);
        if (!seen[k]) { seen[k] = 1; n++; }
      }
      return { lit: lit, total: d.length / 4, pct: Math.round(lit / (d.length / 4) * 1000) / 10, colours: n };
    },
    /* #1255 fonts: what THIS instance's page fetched under fonts/ (and any font file at all, and anything from another host),
       the faces it declares for the new look's two families, and the families its text computes to. The editor and then Home
       are put up and every element holding text is laid out first: a frame off screen is not painted, so layout is asked for
       directly, and laying out text is when a browser decides it needs a face. Then the loads it started are waited for.
       Changes nothing but which screen is up. */
    fonts1255: async function () {
      const lay = function () { let w = 0; document.querySelectorAll('body *').forEach(function (n) { if (n.firstChild && n.firstChild.nodeType === 3) w += n.offsetWidth; }); return w; };
      if (FM.home && FM.home.isOpen && FM.home.isOpen()) FM.home.close();
      await sleep(700); lay();
      if (FM.home && FM.home.open) FM.home.open();
      await sleep(2400); lay();
      for (let i = 0; i < 50; i++) { try { await document.fonts.ready; } catch (e) {} if (document.fonts.status !== 'loading') break; await sleep(100); }
      const all = performance.getEntriesByType('resource');
      const path = function (u) { try { return new URL(u).pathname; } catch (e) { return String(u); } };
      const fam = function (s) { const el = document.querySelector(s); return el ? getComputedStyle(el).fontFamily : null; };
      return {
        ui: document.documentElement.getAttribute('data-ui'), home: !!(FM.home && FM.home.isOpen && FM.home.isOpen()), entries: all.length,
        fonts: all.filter(function (e) { return /\/fonts\//.test(path(e.name)); }).map(function (e) { return e.name.replace(/^.*\/fonts\//, 'fonts/'); }),
        fontFiles: all.filter(function (e) { return /\.(woff2?|ttf|otf|eot)$/i.test(path(e.name)); }).map(function (e) { return e.name; }),
        foreign: all.filter(function (e) { try { return new URL(e.name).origin !== location.origin; } catch (x) { return true; } }).map(function (e) { return e.name; }),
        faces: Array.from(document.fonts).filter(function (f) { return /Newsreader/.test(f.family); }).map(function (f) { return f.family.replace(/["']/g, '') + ' ' + f.style + ' ' + f.status; }),
        body: fam('body'), tab: fam('#home-screen .hm-tabs .hm-tab'), name: fam('#home-screen .hm-name'), rows: document.querySelectorAll('#home-screen .hm-name').length
      };
    },
    collabKeys: async function (a) { return await FM.storage.collabKeys((a && a.prefix) || 'collab:'); },
    prune: async function () { await FM.projects.pruneOrphans(); return true; },
    idbKeys: async function (a) { return await FM.storage.listMediaKeys(a && a.prefix); }
  };

  /* A real PNG and a real WAV, built here rather than shipped as fixtures: they have to be FILES the
     app's own loaders accept, and generating them keeps the repo from carrying two more binaries. */
  function png(rgb) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
    g.fillRect(0, 0, 64, 64);
    return new Promise(function (res) { c.toBlob(function (b) { res(b); }, 'image/png'); });
  }
  function wav(seconds, hz) {
    const rate = 8000, n = Math.floor(rate * seconds);
    const buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    const put = function (o, s) { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    put(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    put(36, 'data'); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * hz * i / rate) * 24000), true);
    return new Blob([buf], { type: 'audio/wav' });
  }

  /* #989: THE HOME ARROW'S DRAW, WATCHED FROM THE FIRST SCRIPT OF EVERY BOOT. His words (29 Sep): "when you refresh the
     page it draws from the middle and start at the same time". A snapshot taken after the reload can only see the finished
     arrow, so every painted frame from here on records how much of the arrow's main stroke is drawn (its mask path's dash:
     1 - offset / dash, what is on screen) and how many arrows are up, and every rebuild of Home's grid is timed. Recorded
     only — nothing here touches the arrow. Read back by the arrow989 action. Needs the frame ON SCREEN: an off-screen frame
     is not painted, so neither its rAF nor its animations move (the test puts it there). Only in a frame booted with
     `rec989=1` (a reload keeps it), so no other Tier-3 frame pays for a per-frame read it does not need. */
  window.__fm989 = param('rec989') === '1' ? { t0: performance.now(), s: [], grid: [] } : null;
  if (window.__fm989) (function () {
    const rec = window.__fm989, ids = new WeakMap();
    let n = 0;
    const frac = function (svg) {
      const mp = svg.querySelector('mask path');
      if (!mp) return null;
      const cs = getComputedStyle(mp), dash = parseFloat(cs.strokeDasharray), off = parseFloat(cs.strokeDashoffset);
      if (!(dash > 0)) return 1;                                    // a still arrow has no dash: drawn in full
      return Math.max(0, Math.min(1, 1 - (off || 0) / dash));
    };
    const tick = function () {
      const t = Math.round(performance.now() - rec.t0);
      const all = document.querySelectorAll('svg[id^="hm-arrow936"]');
      if (all.length) {
        const a = all[0], home = document.getElementById('home-screen');
        if (!ids.has(a)) ids.set(a, ++n);
        rec.s.push({ t: t, n: all.length, id: ids.get(a), f: frac(a),
          vis: !!home && !home.classList.contains('hidden') && !home.classList.contains('hm-preintro') });
      }
      if (rec.s.length < 4000 && t < 30000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const watchGrid = function () {                                 // render() empties the grid and fills it again
      const g = document.querySelector('#home-screen .hm-grid');
      if (!g) { if (performance.now() - rec.t0 < 30000) setTimeout(watchGrid, 30); return; }
      new MutationObserver(function () { rec.grid.push(Math.round(performance.now() - rec.t0)); }).observe(g, { childList: true });
    };
    watchGrid();
  })();

  /* #967: every arm from here on, and whether Home was on screen when it happened; and every toast. Recorded only — both
     calls go straight through — so a relaunch can be judged by what happened during it, not only by what is left. */
  window.__fm967 = []; window.__fm967t = [];
  (function () {
    const realShare = C.share;
    if (typeof realShare === 'function') {
      C.share = function () {
        try { window.__fm967.push({ t: Math.round(performance.now()), home: !!(FM.home && FM.home.isOpen && FM.home.isOpen()) }); } catch (e) {}
        return realShare.apply(this, arguments);
      };
    }
    /* ⚠️ THIS SCRIPT MAY RUN BEFORE js/app.js HAS DEFINED FM.toast. It is inserted by collab-core.js, which comes
       earlier in index.html, and a dynamic script runs as soon as it arrives — so the recorder must not depend on the
       order. Wrapped now if FM.toast is there, otherwise the moment app.js assigns it (after which it is a plain
       property again, so anything that wraps it later wraps the recorder like any other function). Found while
       chasing one red of "967 5" at 380 px (a resume toast never seen); ten loads measured the agent running AFTER
       app.js every time, so that red is not proven to be this — `__fmAgentBeforeApp` says which it was. */
    const recorded = function (f) {
      return function (m) { try { window.__fm967t.push(String(m)); } catch (e) {} return f.apply(this, arguments); };
    };
    window.__fmAgentBeforeApp = typeof FM.toast !== 'function';
    if (typeof FM.toast === 'function') FM.toast = recorded(FM.toast);
    else {
      try {
        Object.defineProperty(FM, 'toast', { configurable: true, enumerable: true,
          get: function () { return undefined; },
          set: function (f) { Object.defineProperty(FM, 'toast', { configurable: true, enumerable: true, writable: true, value: typeof f === 'function' ? recorded(f) : f }); } });
      } catch (e) {}
    }
  })();

  window.addEventListener('message', function (e) {
    const d = e && e.data;
    if (!d || typeof d.fmRpc !== 'number' || !d.act) return;
    const fn = ACTS[d.act];
    if (typeof fn !== 'function') { post({ fmRpc: d.fmRpc, ok: false, err: 'unknown action ' + d.act }); return; }
    Promise.resolve().then(function () { return fn(d.args || {}); })
      .then(function (val) { post({ fmRpc: d.fmRpc, ok: true, val: val === undefined ? null : val }); })
      .catch(function (err) { post({ fmRpc: d.fmRpc, ok: false, err: String(err && err.stack || err && err.why || err) }); });
  });

  post({ fmAgent: 'up', tag: TAG });

})(window.FM);
