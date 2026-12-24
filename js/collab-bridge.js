/* FreeMotion — live collaboration (queue 921), STAGE S2: the FM.scene DocAdapter (spec §8.6–§8.9, §11.1).
 *
 * The Session and the Host are both pure: they know paths, ops and rules, and nothing about this app.
 * This file is the only place that knows both. It answers four questions for them —
 *
 *   what is the document?     doc() (to write into) and view() (to diff and hash)
 *   is someone touching it?   interacting() (§8.8)
 *   is it safe to change?     frozen() and busy() (§8.9)
 *   what has to be redrawn?   afterApply() (§8.6)
 *
 * — and it runs the derived-value normalisation (§11.1) so the three deterministic writers the app
 * already has become ordinary ops that are no-ops on every receiver, instead of a permanent difference
 * that makes every device think the others are wrong.
 *
 * ⚠️ NOTHING HERE RUNS UNTIL install(). No listeners, no timers, no state. With no session running
 * this file costs one parse, which is the bargain §23 makes with a solo user.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const C = FM.collab = FM.collab || {};
  const P = C.path;
  /* bughunt8 #2b: the project THIS tab has open, never the shared fm.currentProject that another tab moves when it opens one. */
  function openPid() { return (FM.storage && FM.storage.openProjectId) ? FM.storage.openProjectId() : null; }

  /* §8.8's last clause: "now − lastLocalChangeAt < 250 ms" covers glide momentum, a tickStrip's inertia
     and every timer-driven write that has no pointer behind it. */
  let lastLocalChangeAt = 0;
  let pointers = 0;
  let keyHeld = false;
  let installed = false;
  let lastRebuildAt = 0, lastInspectorAt = 0;
  let rebuildPending = false, inspectorPending = false;

  /* §8.8's tool list. Six answer `isActive()`; the other three do not, and asking all nine the same
     question is how three of them would silently never be detected — `FM.drawTool` is a plain state
     object with `.active`, `touchupTool` answers `isOpen()`, and the tracker answers `isPicking()`.
     A loop over `isActive` alone reads as thorough and covers two thirds of the list (queue 921 S2). */
  /* ⚠️ …MINUS THE TWO THAT START THEMSELVES (queue 690, sixth hunt). `fillDrag` is started by inspector.js every
     time the Colour view DRAWS a gradient or picture fill, and `pointEdit` embeds itself in the Element view of any
     drawn shape — both for as long as the panel stays open, with no finger anywhere. Counted as a tool in hand, a Mac
     left on a gradient's Colour view held every path he had changed on that layer for as long as the panel was open:
     his friend turned the gradient to 200°, it snapped back to his 45° on both screens, and when he finally closed
     the panel the friend's change was dropped as "reasserted" — it never landed. collab-presence.js learned exactly
     this in its S5 review (its PASSIVE list) and the bridge did not. A real drag of their handles is still counted,
     by the pointer listeners below, like every other drag; a pointEdit he OPENED (Edit Points, not embedded) is still
     a tool in hand. */
  const TOOLS = ['textEdit', 'maskTool', 'cropTool', 'motionPath', 'pointEdit'];

  function toolActive() {
    for (let i = 0; i < TOOLS.length; i++) {
      const t = FM[TOOLS[i]];
      if (t && typeof t.isActive === 'function') {
        try {
          if (!t.isActive()) continue;
          if (TOOLS[i] === 'pointEdit' && t.isEmbedded && t.isEmbedded()) continue;   // the Element view's own — see above
          return true;
        } catch (e) {}
      }
    }
    if (FM.drawTool && FM.drawTool.active) return true;
    if (FM.touchupTool && FM.touchupTool.isOpen) { try { if (FM.touchupTool.isOpen()) return true; } catch (e) {} }
    if (FM.tracker && FM.tracker.isPicking) { try { if (FM.tracker.isPicking()) return true; } catch (e) {} }
    return false;
  }

  /* TYPING, NOT FOCUS (queue 690, sixth hunt). This used to count every focused <input> but a button, a checkbox or a
     radio — so a SLIDER counted as typing. Chrome leaves focus on an <input type=range> after the mouse lets go of it
     (and on a colour swatch after its picker closes), so from the moment he slid Opacity on his Mac until he next
     clicked somewhere else, every path he had changed on that layer stayed held: his friend set the opacity to 0.9
     and it snapped back to his 0.5 on both screens. Only a box he types into holds the caret for as long as it has
     focus. A slider or a swatch is being used while a finger is on it (the pointer listeners count that) or while it
     is still changing (`adjustable` and `onInput`, below: keyboard arrows on a slider, a drag inside the native colour picker). */
  const TEXT_TYPES = ['text', 'search', 'number', 'email', 'url', 'tel', 'password'];
  function editableTarget(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') return TEXT_TYPES.indexOf((el.type || 'text').toLowerCase()) >= 0;
    return !!el.isContentEditable;
  }
  /* A slider or a colour swatch — used while it changes, not while it merely has focus (see editableTarget). */
  function adjustable(el) {
    if (!el || el.nodeType !== 1 || (el.tagName || '').toLowerCase() !== 'input') return false;
    const t = (el.type || '').toLowerCase();
    return t === 'range' || t === 'color';
  }

  let pointerInInspector = false;
  const onPointerDown = function (e) {
    pointers++;
    lastLocalChangeAt = Date.now();
    const panel = document.getElementById('inspector-panel');
    if (panel && e && e.target && e.target.nodeType === 1 && panel.contains(e.target)) pointerInInspector = true;
  };
  const onPointerUp = function () {
    pointers = Math.max(0, pointers - 1);
    if (!pointers) pointerInInspector = false;
    lastLocalChangeAt = Date.now();
  };
  const onKeyDown = function (e) { if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key && e.key.length === 1) keyHeld = true; lastLocalChangeAt = Date.now(); };
  const onKeyUp = function () { keyHeld = false; lastLocalChangeAt = Date.now(); };
  /* A slider or swatch that is CHANGING is in use — the native colour picker's drag reaches the page as nothing but
     `input` events, with no pointer on the document. Each one restarts the §8.8 quiet window, so it is held while it
     moves and let go 250 ms after it stops, rather than for as long as it keeps focus (queue 690, sixth hunt). */
  const onInput = function (e) { if (e && adjustable(e.target)) lastLocalChangeAt = Date.now(); };

  /* ⚠️ bughunt3 #8: A LAYER'S SOLO AS SAVED, NOT AS AN EXPORT HOLDS IT. "Export only this layer" isolates by setting `solo` on the
     LIVE layers (exportSoloPrep, js/app.js) and holds each one's original in FM._exportSoloHeld until the export is over, and
     FM.jsonReplacer writes the original, so the saved document never carries the export's flag. The diff read the live flag, and
     the session stands down only while FM._exporting is set, which the WAV / M4A export never sets and the video exports set only
     after their frame caches are built. So the next tick sent every layer's solo to the room (a friend's screen showed only the
     exported layer, and the host saved it so), and the restore went out as a second edit. A held layer is diffed and hashed as a
     shallow copy carrying its held solo, so the export's flag is never part of D. Looked up per layer, like FM.jsonReplacer, so a
     hold on layers no longer in the scene changes nothing; and nothing is copied while no export holds anything. */
  function savedSoloLayers(ls) {
    const held = FM._exportSoloHeld;
    if (!held || !held.size || !Array.isArray(ls)) return ls;
    let out = null;
    for (let i = 0; i < ls.length; i++) {
      const h = ls[i] && held.get(ls[i]);
      if (!h || ls[i].solo === h.solo) continue;
      if (!out) out = ls.slice();
      const c = Object.assign({}, ls[i]);
      if (h.solo === undefined) delete c.solo; else c.solo = h.solo;
      out[i] = c;
    }
    return out || ls;
  }
  /* bughunt7 #2 / 1176 leftover: is the copy this session shares WATCH-ONLY (FM.collab.watchOnly, js/collab-core.js)? Then
     saveVersion keeps nothing, and the two places that offer it — the clash toast (collab-session.js onClash) and the full
     outbox's banner (collab-ui.js syncBanner) — ask this same question first, so nothing offers a button that only refuses. */
  function keepsNoVersion() { return !!(C.watchOnly && C.watchOnly((C.session && C.session.gpid) || null)); }

  const bridge = {
    /* ── the document ─────────────────────────────────────────────────────────────────────────── */
    /* The tree ops are APPLIED to. FM.scene itself, never a copy: the inspector, the mask tool and
       kfDrag all hold references into it, so anything that replaced an object here would detach a live
       control from the document it is editing (§6.4). */
    doc: function () { return FM.scene; },
    /* The tree that is DIFFED and HASHED: D, i.e. the project minus the owner's workspace pointers,
       plus the real layer array. The project copy is shallow and rebuilt per call — it is a handful of
       scalars — and the layer array is the live one, so the diff reads exactly what the app holds
       (except a solo an export is holding: savedSoloLayers, bughunt3 #8). */
    view: function () { return { project: C._viewOfProject(FM.scene.project), layers: savedSoloLayers(FM.scene.layers) }; },
    selected: function () { return FM.scene.selectedId; },
    selectedIds: function () {
      const out = [];
      if (FM.scene.selectedId) out.push(FM.scene.selectedId);
      const ids = FM.scene.selectedIds;
      if (Array.isArray(ids)) for (let i = 0; i < ids.length; i++) if (out.indexOf(ids[i]) < 0) out.push(ids[i]);
      return out;
    },

    /* ── §11.1 derived writes ─────────────────────────────────────────────────────────────────────
     * All three are deterministic functions of D, so they produce the SAME value on every device and
     * §5.5's equality rule turns them into nothing on the wire. Run before every diff and before every
     * hash: left uncommitted they would sit as a permanent difference between base and live, which
     * reads as "somebody changed it" to the undo guard and as divergence to the hash. */
    normalizeDerived: function () {
      if (FM.autoFitDuration) FM.autoFitDuration();
      if (FM.timeline && FM.timeline.inheritLoopModes) FM.timeline.inheritLoopModes();
      if (FM.eachRefFx && FM._fillFxParams) {
        const ls = FM.scene.layers || [];
        for (let i = 0; i < ls.length; i++) FM.eachRefFx(ls[i], FM._fillFxParams);
      }
      P.stampIds(FM.scene);
    },

    /* ── §7.1 step 8: the invariants, run by the host on CLONES ───────────────────────────────── */
    invariants: function () {
      return {
        layer: function (c) { FM.storage._sanitizeLayers([c]); },
        /* The REAL clamp, exposed by storage.js for this (queue 921 S2). S1's host had to use the
           suite's copy of the arithmetic, which is two sources of truth for one rule. */
        project: function (p) {
          FM.storage._clampProjectDims(p);
          /* 2.6 (§10.1): a guest on a NEWER build can write `sm.v` above what this host knows. The sanitiser keeps it (the newer-file guard reads it), so the room
             would turn read-only for everyone on the next write; the host holds the room at its own version. */
          if (p && p.sm && typeof p.sm.v === 'number' && FM.SM_V && p.sm.v > FM.SM_V) p.sm.v = FM.SM_V;
        },
        layers: function (arr) { FM.repairParentCycles(arr); return FM.normalizeGroupOrder(arr); }
      };
    },

    /* ── §8.8 interacting ─────────────────────────────────────────────────────────────────────── */
    interacting: function () {
      if (pointers > 0 || keyHeld) return true;
      if (editableTarget(document.activeElement)) return true;
      if (toolActive()) return true;
      /* A timeline drag is NOT asked about separately: every one of them starts with a pointerdown and
         ends with a pointerup or pointercancel, which the capture listeners above already count —
         including an edge-hold, where the finger stops moving but stays down. The only seam that could
         answer it is `FM.timeline._dragState`, a suite seam, and reading one from the app is how a
         seam stops being a seam. */
      return (Date.now() - lastLocalChangeAt) < C.LIMITS.QUIET;
    },
    interactingInInspector: function () {
      const panel = document.getElementById('inspector-panel');
      if (!panel) return false;
      const a = document.activeElement;
      if (a && panel.contains(a) && editableTarget(a)) return true;
      /* A slider or swatch in the panel still moving (arrow keys, the colour picker) — not one merely left focused,
         which would hold back every refresh, and with it the friend's value, until he clicked elsewhere. */
      if (a && panel.contains(a) && adjustable(a) && (Date.now() - lastLocalChangeAt) < C.LIMITS.QUIET) return true;
      return pointers > 0 && pointerInInspector;
    },

    /* ── §8.9 frozen and busy ─────────────────────────────────────────────────────────────────── */
    frozen: function () { return !!FM._exporting; },
    busy: function () { return (FM.jobDepth ? FM.jobDepth() > 0 : false) || !!(FM.history && FM.history.isMuted && FM.history.isMuted()); },

    /* ── §6.4 / §8.3 app callbacks ────────────────────────────────────────────────────────────── */
    teardown: function (id) { if (FM.teardownLayerPlayback) FM.teardownLayerPlayback(id); },
    cancelGesturesOn: function (id) { if (FM.cancelGesturesOn) FM.cancelGesturesOn(id); },
    flushPendingCommit: function () { if (FM.flushPendingCommit) FM.flushPendingCommit(); },
    autosave: function () { if (FM.storage && FM.storage.autosave) FM.storage.autosave(); },
    syncUndoButtons: function () { if (FM.history && FM.history.syncButtons) FM.history.syncButtons(); },
    toast: function (m, ms) { if (FM.toast) FM.toast(m, ms); },

    /* ── §12.3 / §13.1: THE LINK'S OWN STATE, SAID OUT LOUD ────────────────────────────────
     * ⚠️ THE SESSION HAS CALLED THESE SINCE S2 AND NOTHING WAS LISTENING (queue 921 S3 review).
     * `onEnd`, `onOffline` and `onOnline` are three of the DocAdapter's callbacks; the test rig's plain
     * adapter implements all three, and the adapter the APP runs implemented none — so when the owner
     * tapped Stop sharing, or the Wi-Fi went, the other device said nothing at all. No toast, no banner,
     * no card: the guest kept editing a project that was no longer syncing, and its panel still read
     * "Live". §19.4's banner was written for exactly this moment and could not be reached from anywhere
     * a transport event could get to. A hook the engine calls and the app ignores is worse than a
     * missing feature, because every test of the engine passes. */
    /* S6: the wire going is also what STARTS the reconnect (§13.5) — the UI owns the relay and the
       schedule, so it is told first and the banner is drawn from what it decided. */
    onOffline: function () { if (C.ui && C.ui.onOffline) { try { C.ui.onOffline(); } catch (e) {} } syncCollabBanner(); },
    /* #967: a guest back from a silence on the SAME link — the UI stands its reconnect down (collab-ui.js onOnline). */
    onOnline: function () { if (C.ui && C.ui.onOnline) { try { C.ui.onOnline(); } catch (e) {} } syncCollabBanner(); },
    onWelcome: function () { if (C.ui && C.ui.onWelcome) { try { C.ui.onWelcome(); } catch (e) {} } syncCollabBanner(); },
    onDeny: function (why) { if (C.ui && C.ui.onDeny) { try { C.ui.onDeny(why); } catch (e) {} } syncCollabBanner(); },
    /* S7: a role change applies AT ONCE on this device — the gating classes (§16.3's UI courtesy), the
       banner, any open panel — not at the next thing the person tries and is refused. */
    onRole: function () { if (C.ui && C.ui.onRole) { try { C.ui.onRole(); } catch (e) {} } syncCollabBanner(); },
    onSettings: function () { if (C.ui && C.ui.onSettings) { try { C.ui.onSettings(); } catch (e) {} } },
    /* S7: §17.2's delete-anyway is a toast you can press, and the delete itself is the app's own. */
    toastAction: function (m, fn, ms) { if (FM.toast) FM.toast(m, ms || 5200, fn); },
    /* §13.4 (S8 review): "Save my version as a copy" — `duplicateFrom` is the one copier, with its rollback, and it
       takes a document that has no card of its own (collab-session.js keeps it before an offline flush). */
    saveVersion: function (D) {
      if (!D || !FM.projects || !FM.projects.duplicateFrom) return Promise.resolve(null);
      /* bughunt7 #2 (#1091's doors): duplicateFrom refuses a watch-only source only when it is handed its ids (srcIds), and this
         copies a document, so the question is asked here: a Commenter's offline version of a watch-only copy is not kept as a
         project of their own. Said in the export gate's words (js/app.js FM.sayExportTurnedOff). */
      if (keepsNoVersion()) {
        if (FM.sayExportTurnedOff) FM.sayExportTurnedOff();
        else if (FM.toast) FM.toast('Not saved. It was shared with you to watch only, so no copy is kept', 3200);
        return Promise.resolve(null);
      }
      const nm = ((FM.scene && FM.scene.project && FM.scene.project.name) || 'Shared project') + ' (my version)';
      return FM.projects.duplicateFrom(D, { name: nm }).then(function (nid) {
        if (FM.toast) FM.toast(nid ? 'Saved your version on Home as “' + nm + '”' : 'Could not save your version. The device may be full', 3200);
        if (nid && FM.home && FM.home.refresh) { try { FM.home.refresh(); } catch (e) {} }
        return nid;
      }, function () { if (FM.toast) FM.toast('Could not save your version. The device may be full', 3200); return null; });
    },
    /* 1176 leftover: true when saveVersion above would refuse — asked before it is offered (keepsNoVersion says why). */
    watchOnly: function () { return keepsNoVersion(); },
    /* §13.1 (S8 review): the outbox is full (read-only until it drains) or has drained. */
    onOutboxFull: function () { syncCollabBanner(); },
    /* S8 review: a guest said `bye` — the UI keeps the room's member table, and a guest who LEFT is not coming back
       on that token. */
    onPeerLeft: function (mid, why) { if (C.ui && C.ui.onPeerLeft) { try { C.ui.onPeerLeft(mid, why); } catch (e) {} } },
    /* #967 B5: asking for edit. The owner's side: a member asked (the card), or their ask was called off (they left, or he
       changed their role himself). The friend's side: his answer — Not now, or nobody answered. */
    onAsk: function (mid, info) { return !!(C.ui && C.ui.onAsk) && C.ui.onAsk(mid, info) !== false; },   // false: nothing to show it on
    onAskCancel: function (mid) { if (C.ui && C.ui.onAskCancel) { try { C.ui.onAskCancel(mid); } catch (e) {} } },
    onAskAnswer: function (how) { if (C.ui && C.ui.onAskAnswer) { try { C.ui.onAskAnswer(how); } catch (e) {} } syncCollabBanner(); },
    deleteLayer: function (id) { if (FM.deleteLayer && FM.layerById && FM.layerById(FM.scene, id)) FM.deleteLayer(id); },
    onEnd: function (why) {
      /* S5 review: presence goes with the session, here and now. `C.detach` is not called on this path
         (the session object stays, for the Ended banner and the guest panel), and presence was left
         ticking behind it — chip, listeners, Follow, and a stale roster closing his text editor. */
      if (FM.collab && FM.collab.presence) { try { FM.collab.presence.detach(); } catch (e) {} }
      /* S6: an ended or removed copy must never dial the room again — the card is marked, and the next
         open detaches it into his own project (§12.3). */
      if (C.ui && C.ui.onEnded) { try { C.ui.onEnded(why); } catch (e) {} }
      /* “The owner ended this” is NOT an offline state and must not read as one — offline implies it
         comes back, and S3 has no reconnect. Said once, as a toast, and then held in the banner. */
      /* #967 B3 review: `switched` — the owner opened another project, and this device joined with a long code, which
         nothing brings back: what ended, and what to ask for (collab-ui.js U.beforePause). */
      const owner = (C.session && typeof C.session.hostName === 'string' && C.session.hostName) || 'The owner';
      /* #1091: a watch-only copy is not kept (FM.collab.watchOnly — the next open or Leave deletes it), so it is not "yours". */
      const watched = !!(C.watchOnly && C.watchOnly(C.session && C.session.gpid));
      if (FM.toast) FM.toast(watched
        ? (why === 'removed' ? 'You were removed from the project' : why === 'switched' ? owner + ' opened another project' : owner + ' stopped sharing') + '. It was shared with you to watch only, so no copy is kept'
        : why === 'removed'
        ? 'You were removed from the project. Your copy stays on this device'
        : why === 'switched' ? owner + ' opened another project. Ask them for a new swap code to join again. Your copy stays on this device'
        : owner + ' stopped sharing. Your copy stays on this device', 4200);   // #967 B4: no "session"
      syncCollabBanner();
    },

    /* ── §8.6 after applying a batch ──────────────────────────────────────────────────────────── */
    afterApply: function (sum) {
      if (!sum) return;
      /* 1. The selection, the group context, the mask tool and the playhead, through the block undo
         already uses — with pause:false, because a friend renaming a layer must not stop playback. */
      if (FM.history && FM.history._afterExternalChange) {
        try { FM.history._afterExternalChange(sum.wasSelected, { pause: false }); } catch (e) {}
      }
      /* 2. FM.addAt is an index into the layer list, so a remote insert or removal silently re-points
         it at a different boundary — the next thing he adds lands somewhere he did not choose. */
      if (sum.structural && typeof FM.addAt === 'number') {
        FM.addAt = Math.max(0, Math.min(FM.addAt, (FM.scene.layers || []).length));
      }
      /* 3. Audio is scheduled ahead of the playhead, so anything that changes what should be heard has
         to restart it or the mix keeps playing the old document. */
      if (FM.playing && audioTouched(sum) && FM.restartAudioIfPlaying) { try { FM.restartAudioIfPlaying(); } catch (e) {} }
      /* 4. The canvas element's size is not part of the document; it is derived from it. */
      const pk = sum.projectKeys || {};
      if ((pk.width || pk.height || pk.fps || pk.background) && FM.resizeCanvas) { try { FM.resizeCanvas(); } catch (e) {} }
      /* 5. Refresh. Render always; the timeline at most 5 Hz; the inspector at most 2 Hz and never
         while a control inside it is being used, because rebuilding it calls innerHTML='' and would
         kill a live glide under the finger. An UNKNOWN path costs a rebuild, never staleness. */
      if (FM.requestRender) FM.requestRender();
      if (needsTimeline(sum)) scheduleRebuild();
      if (needsInspector(sum)) scheduleInspector();
      /* S7: somebody commented, replied or resolved — the open card and the ruler marks say so now. */
      if (pk.comments && C.comments && C.comments.onChange) { try { C.comments.onChange(); } catch (e) {} }
      /* queue 987: …and somebody wrote, ticked or deleted a note — an open Notes panel redraws (with each note's face) and
         the reminder dot follows. Neither did: the panel showed what it opened with until it was closed and opened again.
         A §8.2 release names no keys (collab-session.js `release`), and what it lets through may be a note held back. */
      if ((pk.notes || sum.release) && FM.notepad && FM.notepad.onRemote) { try { FM.notepad.onRemote(); } catch (e) {} }
    },

    /* ── install / uninstall ──────────────────────────────────────────────────────────────────── */
    install: function () {
      if (installed) return;
      installed = true;
      pointers = 0; keyHeld = false; lastLocalChangeAt = 0;
      document.addEventListener('pointerdown', onPointerDown, true);
      document.addEventListener('pointerup', onPointerUp, true);
      document.addEventListener('pointercancel', onPointerUp, true);
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('keyup', onKeyUp, true);
      document.addEventListener('input', onInput, true);
    },
    uninstall: function () {
      if (!installed) return;
      installed = false;
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerUp, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('input', onInput, true);
      pointers = 0; keyHeld = false; pointerInInspector = false;
    },
    /* §12.4: the guest's confirmed base, so a reload can work out what it still owes the host instead
       of losing it. IndexedDB rather than localStorage, because the linked project document is ALREADY
       in localStorage and a second copy of it there is what makes check 4's room calculation wrong. */
    persistBase: function (state, pid) {
      const gpid = pid || (C.session && C.session.gpid) || openPid();   // bughunt8 #2b: the copy THIS tab has open
      if (!gpid) return false;
      /* ⚠️ NEVER NEWER THAN THE PROJECT (#1296, L85). After a reload everything in which the stored project differs from this copy is taken for this person's own
         unsent work. A full phone refuses the project while this store, another one, still has room: opened again, a friend who had only watched sent the room
         back to the day the phone filled up, the layers made since deleted and the values put back, for everyone. An older copy costs nothing: the room answers from there. */
      if (FM.storage.unsavedOnScreen && FM.storage.unsavedOnScreen()) return false;   // #1233: with the project in its spare copy it is as good as saved: that is what opens after the reload
      /* ⚠️ RETURN THE WRITE'S OWN PROMISE (queue 921). `collabPut` is async and turns a quota failure
         into a resolved `false`; dropping it here and answering `true` on the next line meant the one
         place that could have said "this guest has no recovery point" reported success instead. On a
         phone near its quota — or at pagehide, where flushSync's synchronous scene write lands and
         this one does not — §12.4's whole purpose failed silently. */
      return FM.storage.collabPut('collab:base:' + gpid, { v: 1, gpid: gpid, epoch: state.epoch, seq: state.seq, cid: state.cid || 0, D: state.D, at: Date.now() });
    },
    readBase: function (gpid) { return FM.storage.collabGet('collab:base:' + (gpid || openPid())); },
    dropBase: function (gpid) { return FM.storage.collabDel('collab:base:' + (gpid || openPid())); },
    /* #1109: the ids of the layers the room has handed on since that copy was stored (js/collab-session.js `roomHad`). In localStorage, written at once: they are
       asked after the very reload the copy above had no time, or no room, for. They go with the project (js/storage.js remove). `pid`: the project they are about,
       which by the end of a write need not be the open one any more: the list of the project he had gone on to was wiped. */
    saveRoomIds: function (ids, pid) {
      const gpid = pid || (C.session && C.session.gpid) || openPid();
      if (!gpid) return;
      if (ids.length) localStorage.setItem('fm.collab.had.' + gpid, JSON.stringify(ids)); else localStorage.removeItem('fm.collab.had.' + gpid);
    },
    readRoomIds: function (pid) {
      let ids = null;
      try { ids = JSON.parse(localStorage.getItem('fm.collab.had.' + (pid || (C.session && C.session.gpid) || openPid())) || '[]'); } catch (e) {}
      return Array.isArray(ids) ? ids : [];
    },
    // …and which of these the stored project still holds. Read as text: it can be megabytes, and an id that ops can name has nothing in it to escape
    stillStored: function (ids, pid) {
      const raw = localStorage.getItem('fm.proj.' + (pid || (C.session && C.session.gpid) || openPid())) || '';
      return ids.filter(function (id) { return raw.indexOf('"id":"' + id + '"') >= 0; });
    },
    installed: function () { return installed; },
    _touch: function () { lastLocalChangeAt = Date.now(); },
    _quiet: function () { lastLocalChangeAt = 0; pointers = 0; keyHeld = false; pointerInInspector = false; }
  };

  /* Any of these on an audio-bearing layer changes what should be coming out of the speakers.
     fadeInLead / fadeOutTail (bughunt3 #3): the span a split half's fades are measured over, read by FM.fadeMul like the fades. */
  const AUDIO_KEYS = ['volume', 'fadeIn', 'fadeOut', 'fadeInLead', 'fadeOutTail', 'audioFx', 'muted', 'solo', 'speed', 'start', 'trimStart', 'duration', 'reversed'];
  function audioTouched(sum) {
    if (sum.structural) return true;                    // a layer arrived or left: it may carry audio
    const keys = sum.paths || [];
    for (let i = 0; i < keys.length; i++) {
      const p = P.fromWire(keys[i]);
      if (!p || p[0] !== 'L' || p.length < 3) continue;
      if (AUDIO_KEYS.indexOf(p[2]) >= 0) return true;
    }
    return false;
  }

  /* §8.6 step 5's list — plus the catch-all: a path NOT in the list also rebuilds. An unknown path
     costs one rebuild; a missing one costs a stale timeline nobody can explain. */
  const LAYOUT_KEYS = ['start', 'duration', 'trimStart', 'name', 'visible', 'locked', 'labelColor', 'clipColor', 'parent', 'collapsed'];
  function needsTimeline(sum) {
    if (sum.structural) return true;
    const keys = sum.paths || [];
    for (let i = 0; i < keys.length; i++) {
      const p = P.fromWire(keys[i]);
      if (!p) return true;
      if (p[0] === 'P') continue;
      if (p.length < 3) return true;
      if (LAYOUT_KEYS.indexOf(p[2]) >= 0) return true;
      return true;                                      // anything else on a layer: refresh rather than risk stale
    }
    return false;
  }
  function needsInspector(sum) {
    const sel = FM.scene.selectedId;
    if (!sel) return false;
    return !!(sum.layerIds && sum.layerIds[sel]);
  }

  function scheduleRebuild() {
    const t = Date.now();
    if (t - lastRebuildAt >= 200) { lastRebuildAt = t; doRebuild(); return; }
    if (rebuildPending) return;
    rebuildPending = true;
    setTimeout(function () { rebuildPending = false; lastRebuildAt = Date.now(); doRebuild(); }, 200 - (t - lastRebuildAt));
  }
  function doRebuild() { if (FM.timeline && FM.timeline.rebuild) { try { FM.timeline.rebuild(); } catch (e) {} } }

  function scheduleInspector() {
    /* Deferred while a control in the panel is in use — see afterApply step 5. */
    if (bridge.interactingInInspector()) {
      if (inspectorPending) return;
      inspectorPending = true;
      setTimeout(function () { inspectorPending = false; scheduleInspector(); }, 250);
      return;
    }
    const t = Date.now();
    if (t - lastInspectorAt >= 500) { lastInspectorAt = t; doInspector(); return; }
    if (inspectorPending) return;
    inspectorPending = true;
    setTimeout(function () { inspectorPending = false; lastInspectorAt = Date.now(); doInspector(); }, 500 - (t - lastInspectorAt));
  }
  function doInspector() { if (FM.inspector && FM.inspector.refresh) { try { FM.inspector.refresh(); } catch (e) {} } }

  function syncCollabBanner() {
    if (C.ui && C.ui.syncBanner) { try { C.ui.syncBanner(); } catch (e) {} }
  }

  C.bridge = bridge;

})(window.FM);
