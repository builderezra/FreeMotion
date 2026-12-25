/* FreeMotion — FM.spine's WRITE side: the runner and the arranging commands (Simple mode Phase 2, DESIGN.md §3, §4, §5.3).
 *
 * WHAT THIS IS. js/spine.js (Phase 1) READS a project as clips. This file CHANGES it the way a clip-after-clip editor
 * does: delete a clip and the rest close up, trim one and the rest follow, split, close a gap, duplicate. Every command
 * is one plan built against the read model, applied by ONE runner, as ONE undo step and ONE collab transaction.
 *
 * ONLY SIMPLE CALLS ANYTHING HERE (DESIGN.md §0.4). Full's delete, trims, split and drags are not touched: they never
 * ripple, and nothing in Full reaches FM.spine.edit. The few shared seams this release adds (history meta, the undo
 * queue while `FM.spine.running`, `sm.cut` in the de-click rule, `{noSave}` on duplicate) are each inert unless a
 * Simple command is running or a Simple-made mark is in the document; the FU group proves Full equals HEAD.
 *
 * WHAT RELEASE 2.1 REFUSES INSTEAD OF DOING (BUILD-PLAN-PHASE2.md §3, each with its own line and Open in Full): a
 * command that would have to move caption cues, camera keys or a cut item's keys (the rider maps, release 2.4), a blend
 * whose fade belongs to the clip being trimmed or deleted (2.4), and a time link the command would pull apart (2.4's
 * ask). Refusing is DESIGN §3.2 rule 6: refuse, never half-apply.
 *
 * No DOM except body.sm-running and the one sink FM.spine.say (js/simple-timeline.js). The suite drives it headless.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';
  const S = FM.spine = FM.spine || {};
  const words = () => FM.spineWords || {};
  const line = (k, a, b, c) => { const v = (words().lines || {})[k]; return typeof v === 'function' ? v(a, b, c) : (v || ''); };
  const fps = () => (FM.scene && FM.scene.project && FM.scene.project.fps) || 30;
  const MINLEN = () => S.minLen(fps());
  const SLACK = 1e-6;
  const isAnim = p => !!(p && typeof p === 'object' && Array.isArray(p.kf));

  /* ═══ THE KEYFRAME MOVERS (§0.4 B2). Simple's own copies over FM.timedLists, so cue-effect keys move too; Full's
     FM.shiftLayerKeyframes / scaleLayerKeyframes stay on animatedProps exactly as before. */
  S.shiftKeys = function (layer, d) {
    if (!layer || !d || !isFinite(d)) return;
    (FM.timedLists ? FM.timedLists(layer) : FM.animatedProps(layer)).forEach(p => p.kf.forEach(k => { k.t += d; }));
  };
  S.keyCount = function (layer) {
    let n = 0;
    (FM.timedLists ? FM.timedLists(layer) : FM.animatedProps(layer)).forEach(p => { if (p !== layer.speed) n += p.kf.length; });
    return n;
  };
  /* The §4.5 tail-fit map: old span [s, s+D] → [s, s+D2]. Keys in the first h keep their time, keys in the last e move by
     D2 − D, keys between scale linearly. h = e = min(5, min(D, D2)/4): symmetric, so a fit there and back is exact. */
  S.fitMap = function (s, D, D2) {
    const h = Math.min(5, Math.min(D, D2) / 4), e = h;
    return function (t) {
      if (!(D > 0) || !(D2 > 0)) return t;
      if (t <= s + h) return t;
      if (t >= s + D - e) return t + (D2 - D);
      const a0 = s + h, a1 = s + D - e, b1 = s + D2 - e;
      return a0 + (t - a0) * (b1 - a0) / (a1 - a0);
    };
  };
  S.mapLayerKeys = function (layer, g) {
    (FM.timedLists ? FM.timedLists(layer) : FM.animatedProps(layer)).forEach(p => {
      if (p === layer.speed) return;   // the ramp describes the re-timing (scene.js scaleLayerKeyframes)
      p.kf.forEach(k => { k.t = g(k.t); });
    });
  };

  /* ═══ FM.trimClipEdge (§3.6): the grip's maths (js/timeline.js applyTrim), minus the frame snap and the drag, as a PURE
     function. Returns { start, duration, trimStart, landed, fxShift } and writes nothing (the speed integrals lay a
     temporary window on the layer and restore it, as FM.speedAdvanceOver always has). Used by Simple only: Full's grip,
     A / D and FM.trimLayerHead keep their own code (§0.4 B7); T2 compares the numbers with the grip's. */
  FM.trimClipEdge = function (layer, edge, delta, srcDur) {
    const s0 = +layer.start || 0, d0 = +layer.duration || 0, tr0 = +layer.trimStart || 0;
    const isVid = layer.type === 'video';
    const rev = isVid && !!layer.reversed;
    const ramped = !!(FM.isAnimated && FM.isAnimated(layer.speed));
    const sp = FM.speedAt ? FM.speedAt(layer, s0) : 1;
    const sd = (isFinite(srcDur) && srcDur > 0) ? srcDur : Infinity;
    const floor = Math.min(MINLEN(), d0);
    const keepTrim = isVid ? undefined : layer.trimStart;
    if (edge === 'tail') {
      let nd = Math.max(floor, d0 + delta), tr = tr0;
      if (rev && ramped) {
        if (nd > d0) { nd = Math.max(floor, FM.speedAdvanceSolve(layer, d0, nd, tr0)); tr = Math.max(0, tr0 - FM.speedAdvanceOver(layer, d0, nd)); }
        else tr = tr0 + FM.speedAdvanceOver(layer, nd, d0);
      } else if (rev) {
        let nt = tr0 - (nd - d0) * sp;
        if (nt < 0) { nd = Math.max(floor, d0 + tr0 / sp); nt = 0; }
        tr = nt;
      } else if (isVid && sd < Infinity) {
        nd = Math.min(nd, FM.maxDurForSource(layer, sd - tr0, nd));
      }
      return { start: s0, duration: nd, trimStart: isVid ? tr : keepTrim, landed: nd - d0, fxShift: 0 };
    }
    let dl = delta;
    if (d0 - dl < floor) dl = d0 - floor;
    if (rev) {
      /* bughunt7 #4: A REVERSED HEAD GROWS ON THE SPEED CURVE, as Full's grip and Extend do (#1107). A reversed clip opens on the
         END of its source window, so growing the head walks that end up through the file. This capped it with
         `(sd - tr0) / sp`, sp the speed at the head, and on a ramp the speed changes along the clip: a rising ramp (0.5x -> 3x)
         grew until its first frame read past the end of the file, and a falling one (3x -> 0.5x) was stopped short of it.
         FM.revHeadGrowLimit (js/scene.js) solves it on the real curve, with the arguments the Full grip passes: the layer as it
         is (this function writes nothing), the move asked for, the source's length and the trimStart. A flat speed gets the
         answer the division gave. A shrink and a source of unknown length pass through untouched. */
      if (sd < Infinity && FM.revHeadGrowLimit) dl = FM.revHeadGrowLimit(layer, dl, sd, tr0);
      return { start: s0 + dl, duration: d0 - dl, trimStart: tr0, landed: dl, fxShift: dl };
    }
    if (!isVid) return { start: s0 + dl, duration: d0 - dl, trimStart: keepTrim, landed: dl, fxShift: dl };
    const srcOf = d => ramped ? FM.headSourceDelta(layer, d) : d * sp;
    let srcD = srcOf(dl);
    if (tr0 + srcD < 0) {
      if (!ramped) dl = -tr0 / sp;
      else { let lo = dl, hi = 0; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (FM.speedAdvanceOver(layer, mid, 0) > tr0) lo = mid; else hi = mid; } dl = hi; }
      srcD = srcOf(dl);
    }
    return { start: s0 + dl, duration: d0 - dl, trimStart: Math.max(0, tr0 + srcD), landed: dl, fxShift: dl };
  };

  /* ───────────────────────────── read-model helpers ───────────────────────────── */
  const srcDurOf = l => { const m = FM.media && FM.media.get && FM.media.get(l.id); return (m && m.duration > 0) ? m.duration : Infinity; };
  function byIdMap() { return new Map(FM.scene.layers.map(l => [l.id, l])); }
  function unitLayers(id, map) {
    const l = map.get(id); if (!l) return [];
    if (l.type === 'group' && FM.groupDescendants) return [l].concat(FM.groupDescendants(id).filter(Boolean));
    return [l];
  }
  function mainIdx(R, id) { for (let i = 0; i < R.main.length; i++) if (!R.main[i].slot && R.main[i].id === id) return i; return -1; }
  /* The main entry under t: start − eps ≤ t < end − eps, a cut going to the clip AFTER it (§4.1). Clips only. */
  S.mainAtTime = function (R, t) {
    for (let i = R.main.length - 1; i >= 0; i--) { const e = R.main[i]; if (!e.slot && e.start - R.eps <= t && t < e.end - R.eps) return e; }
    return null;
  };
  const isFloatJoin = (R, i) => i > 0 && R.main[i].seam && (R.main[i].seam.kind === 'hairline' || (R.main[i].seam.kind === 'join' && Math.abs(R.main[i - 1].end - R.main[i].start) < 1e-9));
  /* The upper of two overlapping main clips owns a blend (§3.1): it carries the opacity keys inside the overlap. */
  function blendOwner(a, b, map) { const la = map.get(a.id), lb = map.get(b.id), z = id => FM.scene.layers.findIndex(l => l.id === id); return z(a.id) < z(b.id) ? la : lb; }

  /* ═══ isTwinOf (§4.6): the sound taken out of a clip. Audio-only, the clip's exact timing, and either the karaoke link
     or the same source file (name + size + type: an extracted twin's record is re-read from the clip's own File). */
  /* the TIMING half of isTwinOf (a sound, and c's exact start, length, trim, direction and speed), without the tie or the file. spine.js's
     sm.twin fallback reads it when the file cannot be matched (the 11 Nov verifiers' V3). */
  S.twinTimingOf = function (t, c, eps) {
    if (!t || !c || t === c || t.type !== 'video') return false;
    if (!(t.audioOnly === true || (t.sm && t.sm.snd === true))) return false;
    const e = eps == null ? 0.5 / fps() : eps, near = (a, b) => Math.abs((+a || 0) - (+b || 0)) <= e;
    if (!(near(t.start, c.start) && near(t.duration, c.duration) && near(t.trimStart, c.trimStart) && !!t.reversed === !!c.reversed)) return false;
    return JSON.stringify(t.speed == null ? 1 : t.speed) === JSON.stringify(c.speed == null ? 1 : c.speed);
  };
  S.isTwinOf = function (t, c, eps) {
    if (!S.twinTimingOf(t, c, eps)) return false;
    if (t.karaokeOf === c.id) return true;
    const a = FM.media && FM.media.get(t.id), b = FM.media && FM.media.get(c.id), fa = a && a.file, fb = b && b.file;
    return !!(fa && fb && fa.name === fb.name && fa.size === fb.size && fa.type === fb.type);
  };
  function twinsOf(R, c, map) { return (R.followers[c.id] || []).map(id => map.get(id)).filter(t => S.isTwinOf(t, map.get(c.id), R.eps)); }

  /* ═══ neverPinned (§4.3): the ONE "never gets sm.stay" test, shared by adopt() and pinStrays(). */
  S.neverPinned = function (id, R) {
    const u = R.units[id]; if (!u) return true;
    if (u.kind === 'main' || u.kind === 'captions' || u.kind === 'fullOnly' || u.kind === 'undecided') return true;
    if (R.tail.indexOf(id) >= 0) return true;
    if (u.host && String(u.host).indexOf('slot:') === 0) return true;
    /* 2.4b (§4.3): a rule-2 mover (a Controller that parents main clips), a unit hosted through the link rule or rule 1b, and a unit whose link chain ends at a
       mover get no `sm` key: they travel with what they are tied to, so a reorder of all a Controller's children still moves it by d */
    if (u.mover || u.linked) return true;
    const l = FM.layerById(FM.scene, id);
    if (l) { const seen = new Set([id]); let cur = l; for (let hops = 0; hops < 8; hops++) { const pid = cur.parent && cur.parent !== cur.id ? cur.parent : null; const pl = pid && FM.layerById(FM.scene, pid); if (!pl || pl.type === 'group' || seen.has(pid)) break; if (R.units[pid] && R.units[pid].mover) return true; seen.add(pid); cur = pl; } }
    return false;
  };
  /* A picture item whose end may follow the video (§4.5, D17 B): never a sound, a caption track, the camera, a Full-only
     or undecided unit, a background, or a video that carries audible sound. */
  function tailOk(l, u) {
    if (!l || !u) return false;
    if (u.kind === 'audio' || u.kind === 'captions' || u.kind === 'fullOnly' || u.kind === 'undecided' || u.kind === 'background') return false;
    if (l.audioOnly === true || (l.sm && l.sm.snd === true) || l.type === 'camera') return false;
    if (l.sm && l.sm.look === true) return false;   // #1243 S12: the project's Look layer is kept at the video's length by S.fitProjectLayers, not by the tail fit
    if (l.type === 'video' && !l.muted) { const m = FM.media && FM.media.get(l.id); if (!(m && m.hasAudio === false)) return false; }
    return true;
  }
  function setTail(l, end) { if (S.setFlag(l, 'tail', true)) l.sm.tailEnd = end; }

  /* ═══ ADOPTION (§5.3): the first arranging edit stores what was worked out, in its own undo step. Writes the main set
     (exactly, removing strays), Stay put on hostless, long and whole-covering items, and the tail flag on whole-covering
     PICTURE items. Moves nothing. Returns the paths it wrote (the collab meta for §5.3's adoption rule, release 2.6). */
  S.adopt = function (R) {
    const P = FM.scene.project, paths = ['P/sm/adopted', 'P/sm/v'];
    if (!P.sm || typeof P.sm !== 'object' || Array.isArray(P.sm)) P.sm = {};
    P.sm.adopted = true; P.sm.v = FM.SM_V;
    const mainIds = new Set(R.main.filter(e => !e.slot).map(e => e.id));
    FM.scene.layers.forEach(l => {
      if (mainIds.has(l.id)) { if (!(l.sm && l.sm.main)) { S.setFlag(l, 'main', true); paths.push('L/' + l.id + '/sm/main'); } }
      else if (l.sm && l.sm.main) { S.setFlag(l, 'main', false); paths.push('L/' + l.id + '/sm/main'); }
    });
    paths.push.apply(paths, pinUnits(R, true));
    return paths;
  };
  /* Both adopt() and pinStrays(): Stay put on every non-main unit neverPinned does not exclude, with no flag of its own,
     whose pre-edit host is null (before 0, in a gap, long, or the one sound rule) or that covers the whole main track.
     `whole` items that are pictures get the tail flag too (decided once, stored, so no later trim flips it). */
  function pinUnits(R, adopting) {
    const map = byIdMap(), out = [];
    const first = R.main.filter(e => !e.slot)[0];
    Object.keys(R.units).forEach(id => {
      const u = R.units[id], l = map.get(id);
      if (!l || S.neverPinned(id, R)) return;
      if (l.sm && (l.sm.stay || l.sm.main)) return;
      const s = +l.start || 0, e = s + (+l.duration || 0);
      const whole = !!first && s <= first.start + R.eps && e >= R.trackEnd - R.eps;
      if (!(whole || u.host == null)) return;
      S.setFlag(l, 'stay', true); out.push('L/' + id + '/sm/stay');
      if (tailOk(l, u) && first && Math.abs(e - R.trackEnd) <= R.eps) { setTail(l, e); out.push('L/' + id + '/sm/tail', 'L/' + id + '/sm/tailEnd'); }
      if (!adopting) S._pinnedNow.push(id);
    });
    return out;
  }
  S._pinnedNow = [];
  S.pinStrays = function (R) { S._pinnedNow = []; return pinUnits(R, false); };

  /* ═══ THE TAIL FIT (§4.5, D17 B): every item carrying sm.tail whose end still equals the end it was fitted at follows
     the new main-track end, keys re-timed by fitMap. A different end means he set its length on purpose: the flag goes
     (Stay put kept) and the line says so. Sound never carries the flag, and the runner clears a stray one. Only the
     latest-starting piece of one split lineage keeps it (an old build's double flag is repaired here). */
  S.fitTails = function (R2, plan, o) {
    o = o || {};
    const end = R2.trackEnd, notes = [], map = byIdMap();
    notes.broken = [];   // 2.4b: referenced tail units whose keys the fit would move (couplingsBroken, §3.10 rule 4)
    if (!R2.main.some(e => !e.slot)) return notes;
    const lineage = new Map();
    FM.scene.layers.forEach(l => {
      if (!(l.sm && l.sm.tail)) return;
      const u = R2.units[l.id];
      if (!tailOk(l, u || { kind: 'overlay' })) { S.setFlag(l, 'tail', false); return; }
      const k = l.splitOf || l.id;
      const prev = lineage.get(k);
      if (!prev || (+l.start || 0) > (+prev.start || 0)) { if (prev) S.setFlag(prev, 'tail', false); lineage.set(k, l); }
      else S.setFlag(l, 'tail', false);
    });
    lineage.forEach(l => {
      const s = +l.start || 0, D = +l.duration || 0, e = s + D;
      const fitted = typeof l.sm.tailEnd === 'number' ? l.sm.tailEnd : e;
      if (Math.abs(e - fitted) > R2.eps && !(plan && plan.resized && plan.resized.has(l.id))) { S.setFlag(l, 'tail', false); S.setFlag(l, 'stay', true); notes.push(line('keepsLength', S.itemWord(l, R2))); return; }
      if (Math.abs(e - end) <= 1e-9) { l.sm.tailEnd = end; return; }
      if (!(end > s + 1e-9)) return;                                    // cannot be fitted: the black band names it
      let D2 = end - s, tr = l.trimStart;
      if (l.type === 'video') { const r = FM.trimClipEdge(l, 'tail', D2 - D, srcDurOf(l)); D2 = r.duration; tr = r.trimStart; }
      else D2 = Math.max(MINLEN(), D2);
      const g = S.fitMap(s, D, D2);
      /* §3.10 rule 4, THE TAIL FIT COUNTS: a tail unit something else is tied to (parent, matte, Follow target, Audio Drive source) whose keys the fit would move is a
         coupling that breaks. Without Do it anyway it gets only the duration change and its keys stay, and the runner asks (notes.broken). */
      const tied = FM.scene.layers.filter(x => x && x !== l && refsOf(x).some(r => r.id === l.id && r.via !== 'twin' && !(r.via === 'parent' && l.type === 'group')));
      const moves = (FM.timedLists ? FM.timedLists(l) : FM.animatedProps(l)).some(pp => pp !== l.speed && pp.kf.some(k => Math.abs(g(k.t) - k.t) > 1e-9));
      const breaks = tied.length > 0 && moves && timeVarying(l);
      if (breaks) { const via = refsOf(tied[0]).filter(r => r.id === l.id)[0].via; if (!notes.broken.some(b => b.via === via)) notes.broken.push({ via: via, id: l.id }); }
      if (!(breaks && !o.anyway)) S.mapLayerKeys(l, g);
      if (plan && plan.touched) plan.touched.add(l.id);
      l.duration = D2; if (l.type === 'video') l.trimStart = tr;
      l.sm.tailEnd = s + D2;
    });
    return notes;
  };

  /* ═══ THE ONE NORMALISER (#1243, 1243-R decision 10): S.fitProjectLayers keeps the layers that belong to the whole project at the
     project's length. It runs at the end of EVERY S.edit step that lands, inside that step (so the fit is part of the same undo step and
     the same collab transaction), after the tail fit; it lives only in Simple's runner, so it never writes in Full. Idempotent: a layer
     already at its span is not touched. R decision 10 lists four cases; cases 3 and 4 are built (4, the Look layer, since #1243 S12:
     fitLook in PHASE 3 · LOOK FOR THE WHOLE VIDEO, which also keeps it just above the top-most video or picture):
       3. a whole-video effect (an adjustment layer marked `sm.whole`, made by the project row's Effects, S10) spans [first clip start,
          track end]. Its keys ride the change as the tail fit's do (moved by the start's shift, then S.fitMap over the new length).
          Dragging or trimming one of its ends clears the flag (planTrimItem, planMoveItem), and so do Follow clip and a split, so a
          segment he shortened by hand is never pulled back. With no clip at all there is no span, and it is left where it was.
     Cases 1 and 2 (the backdrop image, the blur fill behind each clip) come with S22.
     THE S10 REVIEW'S RULES (9 Nov), each a way the fit wrote what it must not:
       · A SPAN SET ANYWHERE ELSE STAYS (S10-N2, F1, S10-L2). The mark carries the span it was last fitted to (sm.wholeStart / wholeEnd,
         written by setFlag and by every fit). `pre` is every whole layer's span as the step began (S.wholeSpans, read by S.edit before
         the plan runs): one that differs from its recorded span by more than eps was set outside this runner — D or A at the line (Simple
         hands those to Full's clip keys for an item that is not a clip), More's trim row, Full's grips and fields, a friend, an older build
         — so the mark goes (Stay put kept) and the line says it keeps that length, exactly as the tail fit treats a tailEnd that moved.
         Before, the next step of any kind pulled it back over the whole video inside that unrelated step's undo, and said nothing.
       · NEVER A LOCKED OR HELD ONE (S10-N3). This runs after the runner's lock and presence checks, and on steps that work live, so a
         whole effect locked in Full or held by a friend is left as it is, mark and all, and the first step after it is free fits it.
       · ONLY WITH STAY PUT (F2). A whole mark without Stay put (an older build's Follow clip keeps it as an unknown key) is not fitted:
         that layer follows a clip now.
     Returns the ids it moved, with `.notes`: the lines to say with the step. */
  S.wholeSpans = function () {
    const m = new Map();
    FM.scene.layers.forEach(l => { if (l && l.sm && l.sm.whole === true) { const s = +l.start || 0; m.set(l.id, [s, s + (+l.duration || 0)]); } });
    return m;
  };
  S.fitProjectLayers = function (R2, plan, pre) {
    const clips = R2.main.filter(e => !e.slot), out = [];
    out.notes = [];
    const s = clips.length ? clips[0].start : 0, end = R2.trackEnd, span = clips.length > 0 && end - s > 1e-9;
    const C = FM.collab, PZ = C && C.active && C.presence && C.presence.heldByOther ? C.presence : null;
    FM.scene.layers.forEach(l => {
      if (!l || l.type !== 'adjustment' || !(l.sm && l.sm.whole === true) || R2.isMain(l.id)) return;
      if (l.sm.stay !== true) return;                                  // F2: it follows a clip
      if (l.locked || (PZ && PZ.heldByOther(l.id))) return;            // S10-N3: not ours to write now; fitted once it is free
      const p = pre && pre.get(l.id), ws = l.sm.wholeStart, we = l.sm.wholeEnd;
      if (p && typeof ws === 'number' && typeof we === 'number' && (Math.abs(p[0] - ws) > R2.eps || Math.abs(p[1] - we) > R2.eps)) {
        S.setFlag(l, 'whole', false);                                  // S10-N2 / F1: he set its span somewhere else; Stay put stays
        if (plan && plan.touched) plan.touched.add(l.id);
        out.notes.push(line('keepsLength', S.itemWord(l, R2)));
        return;
      }
      if (!span) return;
      const s0 = +l.start || 0, d0 = +l.duration || 0;
      if (Math.abs(s0 - s) <= 1e-9 && Math.abs(s0 + d0 - end) <= 1e-9) {
        if (typeof ws !== 'number' || typeof we !== 'number') { l.sm.wholeStart = s0; l.sm.wholeEnd = s0 + d0; }
        return;
      }
      if (Math.abs(s - s0) > 1e-9) S.shiftKeys(l, s - s0);
      if (d0 > 0) S.mapLayerKeys(l, S.fitMap(s, d0, end - s));
      l.start = s; l.duration = end - s;
      l.sm.wholeStart = s; l.sm.wholeEnd = s + l.duration;
      if (plan && plan.touched) plan.touched.add(l.id);
      out.push(l.id);
    });
    const lk = fitLook(R2, plan, PZ, s, end, span);   // case 4 (#1243 S12): the project's Look layer
    if (lk) out.push(lk);
    return out;
  };

  /* Transparent groups follow their members (§2.5): start = min member start, duration = max end − start, exact (Full's
     refitGroupsFor rounds to the millisecond and only walks up from one layer). An emptied group is removed with the
     delete that emptied it; one with no members never holds the video past the new end. */
  function refitTransparentGroups(R, only) {   // only: a Set of group ids (#1243 S37 review); without it, every transparent group
    const L = FM.scene.layers, byParent = new Map();
    L.forEach(l => { if (l.parent) { if (!byParent.has(l.parent)) byParent.set(l.parent, []); byParent.get(l.parent).push(l); } });
    const depth = g => { let n = 0, p = g.parent, m = byIdMap(); while (p && n < 64) { n++; const q = m.get(p); p = q ? q.parent : null; } return n; };
    const emptied = new Set();   // Phase 3 · Clips › Extras: an sm.unit wrapper whose last member this step removed goes with it (§2.5)
    L.filter(g => g.type === 'group' && !R.units[g.id] && (!only || only.has(g.id))).sort((a, b) => depth(b) - depth(a)).forEach(g => {
      const kids = byParent.get(g.id) || [];
      if (!kids.length && g.sm && g.sm.unit === true) { emptied.add(g.id); return; }
      if (!kids.length) {
        const ge = (+g.start || 0) + (+g.duration || 0);
        if (R.trackEnd > 0 && ge > R.trackEnd + 1e-9) g.duration = Math.max(MINLEN(), R.trackEnd - (+g.start || 0));
        return;
      }
      const s = Math.min.apply(null, kids.map(k => +k.start || 0));
      const e = Math.max.apply(null, kids.map(k => (+k.start || 0) + (+k.duration || 0)));
      g.start = s; g.duration = Math.max(MINLEN(), e - s);
    });
    if (emptied.size) FM.scene.layers = FM.scene.layers.filter(l => !emptied.has(l.id));
  }

  /* ═══ sm.cut (§12.1, §0.4 B6): two halves of one split that a command made touch over a jump in the footage get the
     de-click ramps back. app.js seamAt checks continuity only for a pair whose later half carries this mark, so a
     Full-made project sounds exactly as today. */
  function markCuts(touched) {
    const L = FM.scene.layers, sib = new Map();
    L.forEach(l => { if (l.splitOf) { if (!sib.has(l.splitOf)) sib.set(l.splitOf, []); sib.get(l.splitOf).push(l); } });
    sib.forEach(list => {
      list.sort((a, b) => (+a.start || 0) - (+b.start || 0));
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1], b = list[i];
        if (!touched.has(a.id) && !touched.has(b.id)) continue;
        if (Math.abs((+a.start || 0) + (+a.duration || 0) - (+b.start || 0)) >= 1e-3) continue;
        if (!S.continuous(a, b)) S.setFlag(b, 'cut', true);
      }
    });
  }
  S.continuous = function (a, b) {   // a plays before b in time; is b's first source frame a's next one?
    if ((a.mediaRev || 0) !== (b.mediaRev || 0) || !!a.reversed !== !!b.reversed) return false;
    const adv = l => FM.layerSourceAdvance ? FM.layerSourceAdvance(l, +l.duration || 0) : (+l.duration || 0);
    return a.reversed ? Math.abs((+b.trimStart || 0) + adv(b) - (+a.trimStart || 0)) <= 1 / 48000
                      : Math.abs((+a.trimStart || 0) + adv(a) - (+b.trimStart || 0)) <= 1 / 48000;
  };

  /* ═══ THE PLAN. moves add (addMove), a landing assigns (addLand: l.start = t exactly, keys by t − old). writes run before
     the moves (trims, key shifts on a clip that keeps its start), pre are async steps that make layers (split, duplicate),
     post run after the moves. `touched` is every unit the lock rule (D7) and the lease rule look at. */
  function newPlan(label) {
    return { label: label, moves: new Map(), lands: new Map(), keyless: new Set(), removes: new Set(), touched: new Set(),
             resized: new Set(), writes: [], pre: [], post: [], arranges: true, adopts: true, time: null, live: null, say: null, sayButtons: null, counts: {},
             mints: false, copies: [] };   // mints: the plan made a new media record ({noSave}), so the runner saves its file at once;
                                           // copies: [sourceId, copyId] pairs a duplicate made (a copy of a locked clip is locked, D7)
  }
  function addMove(p, id, d) { p.moves.set(id, (p.moves.get(id) || 0) + d); p.touched.add(id); }
  function addLand(p, id, t) { p.lands.set(id, t); p.touched.add(id); }
  const refusePlan = (kind, o) => ({ refuse: kind, refuseOpts: o || {} });

  /* THE ONE RIPPLE (§3.4), by main-track ORDER, with exact landings (§3.1): entries from `from` move by dt; a seam that was a
     float-noise join or a hairline, and the first seam when `landFirst`, lands bit-exact on the new end before it, and
     every later entry, follower and the tail take that correction too. Returns the total displacement of the last entry, and
     `end`: the last CLIP's new end exactly as apply() writes it (null when no clip moved) — the tail lands on that, never on
     trackEnd + d, which differs by an ulp often enough to open a black frame before an end card (§3.1). */
  function ripple(p, R, from, dt, skip, prevEnd, landFirst) {
    let acc = 0, last = null, end = null;
    const map = byIdMap();
    for (let i = from; i < R.main.length; i++) {
      const e = R.main[i];
      if (skip.has(e.id)) continue;
      let d = dt + acc, landAt = null;
      const wantLand = !S._noLanding && prevEnd != null && ((i === from && landFirst) || isFloatJoin(R, i));   // _noLanding: T2b's positive control only
      if (wantLand) { const prop = e.start + d; if (Math.abs(prevEnd - prop) <= R.eps + 1e-9) { landAt = prevEnd; acc += prevEnd - prop; d = prevEnd - e.start; } }
      if (e.slot) { e.members.forEach(m => { if (!skip.has(m)) addMove(p, m, d); }); prevEnd = e.end + d; }
      else {
        if (landAt != null) addLand(p, e.id, landAt); else addMove(p, e.id, d);
        (R.followers[e.id] || []).forEach(f => { if (!skip.has(f)) addMove(p, f, d); });
        /* the end the NEXT seam lands on is the one apply() will produce, bit for bit: the new start (assigned, or old + d)
           plus the stored duration — never e.end + d, which rounds differently (§3.1) */
        const l = map.get(e.id), ns = landAt != null ? landAt : (+l.start || 0) + d;
        prevEnd = ns + (+l.duration || 0);
        end = prevEnd;
      }
      last = d;
    }
    return { last: last, acc: acc, end: end };
  }
  /* The tail (§4.3) moves by the change of trackEnd; one that sat bit-exact on the old end lands on the new one. */
  function tailMove(p, R, newEnd, map) {
    const d = newEnd - R.trackEnd;
    if (!d) return;
    R.tail.forEach(id => { const l = map.get(id); if (!l) return; if (Math.abs((+l.start || 0) - R.trackEnd) < 1e-9) addLand(p, id, newEnd); else addMove(p, id, d); });
  }

  /* The displacement a layer gets from this plan (null = removed). A unit's members share its d. */
  function dispOf(p, map) {
    const out = new Map();
    const set = (id, d) => unitLayers(id, map).forEach(l => out.set(l.id, d));
    p.moves.forEach((d, id) => set(id, d));
    p.lands.forEach((t, id) => { const l = map.get(id); if (l) set(id, t - (+l.start || 0)); });
    p.removes.forEach(id => unitLayers(id, map).forEach(l => out.set(l.id, null)));
    return out;
  }
  /* §3.10 rule 5 and rule 4, the 2.1 form: a survivor that references a removed layer refuses the command, naming both;
     a reference whose two ends this plan moves by different amounts refuses too (2.4 makes that an ask). The referenced
     end counts only when it varies in time (keys, a video, a behaviour); a still parent can be left behind harmlessly. */
  function refsOf(l) {
    const out = [];
    if (l.parent) out.push({ id: l.parent, via: 'parent' });
    (l.behaviors || []).forEach(b => { if (b && b.params) { if (b.params.targetId) out.push({ id: b.params.targetId, via: 'follow' }); if (b.params.sourceId) out.push({ id: b.params.sourceId, via: 'audio' }); } });   // 2.4b: an Audio Drive source is its own kind (read through the split lineage, §3.10 rule 1)
    if (FM.eachRefFx) FM.eachRefFx(l, fx => { if (FM.eachFxRef) FM.eachFxRef(fx, (k, v) => out.push({ id: v, via: 'matte' })); else if (fx && fx.params && fx.params.source) out.push({ id: fx.params.source, via: 'matte' }); });   // every layer ref an effect holds: a matte or Card Flip source, and a Cube's face layers (#1246 U11)
    if (l.karaokeOf) out.push({ id: l.karaokeOf, via: 'twin' });
    return out;
  }
  S.refsOf = refsOf;   // the read model's coupling list (js/spine.js) reads it lazily
  const timeVarying = l => !!l && (l.type === 'video' || (FM.animatedProps && FM.animatedProps(l).length > 0) || (l.behaviors || []).some(b => b && b.enabled !== false));
  /* RULE 2 (§3.10): a null / controller that parents MAIN clips moves, keys and all, by the one d every one of its main-clip children moves by in this plan
     (so a reorder of all of them, a delete before them, an insert, all carry it). If they move by different amounts it stays, and rule 4's ask reads the
     difference below; if any of them is removed it stays too (its other children still need it). Added to the plan before the coupling pass reads it. */
  function addNullMovers(p, R, map) {
    const movers = Object.keys(R.units).filter(id => R.units[id].mover);
    if (!movers.length) return;
    const disp = dispOf(p, map);
    movers.forEach(mid => {
      if (disp.has(mid) || p.removes.has(mid)) return;
      const kids = R.couplings.filter(c => c.via === 'parent' && c.toUnit === mid && R.isMain(c.fromUnit)).map(c => c.fromUnit);
      if (!kids.length) return;
      const ds = kids.map(k => disp.has(k) ? disp.get(k) : 0);
      if (ds.some(d => d === null)) return;
      if (ds.every(d => Math.abs(d - ds[0]) < 1e-9) && Math.abs(ds[0]) > 1e-9) addMove(p, mid, ds[0]);
    });
  }
  /* the referenced end of a coupling (§3.10 rule 4): a parent or an Audio Drive source is the SET of lineage members that cover any part of the follower's span;
     a Follow target or a matte source is the stored layer (that is what renders) */
  function refEnds(x, ref, y) {
    if ((ref.via === 'parent' || ref.via === 'audio') && y.splitOf) {
      const xs = +x.start || 0, xe = xs + (+x.duration || 0);
      const mem = FM.scene.layers.filter(m => m && m.splitOf === y.splitOf && (+m.start || 0) < xe - 1e-9 && (+m.start || 0) + (+m.duration || 0) > xs + 1e-9);
      if (mem.length) return mem;
    }
    return [y];
  }
  function couplingBlock(p, R, map) {
    addNullMovers(p, R, map);
    const disp = dispOf(p, map);
    for (let i = 0; i < FM.scene.layers.length; i++) {
      const x = FM.scene.layers[i];
      const dx = disp.has(x.id) ? disp.get(x.id) : 0;
      if (dx === null) continue;
      const refs = refsOf(x);
      for (let k = 0; k < refs.length; k++) {
        const y0 = map.get(refs[k].id); if (!y0) continue;
        if (refs[k].via === 'parent' && y0.type === 'group') continue;   // membership, not a link (§2.5)
        const via = refs[k].via, ends = refEnds(x, refs[k], y0), dy0 = disp.has(y0.id) ? disp.get(y0.id) : 0;
        const raise = () => { if (!(p.asks || []).some(a => a.kind === 'slip' && a.via === via)) p.asks = (p.asks || []).concat([{ kind: 'slip', via: via }]); };
        if (dy0 === null) {
          if (via === 'twin') continue;   // a karaoke twin is a follower: it is removed with its clip
          /* RULE 5, the split-lineage exception: a deleted HALF is not a deleted target when a surviving half covers the follower's start (half-open); the
             follower's stored reference is repointed at it inside the same plan, as Full's rehomeOrphans does. Anything else refuses, naming both. */
          const lin = (via === 'parent' || via === 'audio') && y0.splitOf;
          const alive = lin ? R.lineageOf(y0.id).filter(m => m.id !== y0.id && !(disp.has(m.id) && disp.get(m.id) === null)) : [];
          const at = +x.start || 0;
          const surv = alive.find(m => (+m.start || 0) <= at + 1e-9 && at < (+m.start || 0) + (+m.duration || 0) - 1e-9);
          if (!surv) return { kind: 'attached', a: S.itemWord(x, R), b: S.itemWord(y0, R) };
          const from = y0.id, to = surv.id;
          p.writes.push(() => {
            if (via === 'parent') { if (x.parent === from) x.parent = to; }
            else (x.behaviors || []).forEach(b => { if (b && b.params && b.params.sourceId === from) b.params.sourceId = to; });
          });
          p.touched.add(x.id);
        }
        for (let e = 0; e < ends.length; e++) {
          const y = ends[e], dy = disp.has(y.id) ? disp.get(y.id) : 0;
          if (y === y0 && dy0 === null) continue;                        // handled above
          if (dy === null) { raise(); continue; }                          // a lineage member under the follower is deleted while the follower stays
          if (Math.abs(dx - dy) > 1e-9 && timeVarying(y)) raise();
        }
      }
    }
    return null;   // 2.4: a link whose two ends move by different amounts is an ASK now (plan.asks), never a refusal; deleting a referenced unit still refuses ('attached') unless a surviving lineage half covers the follower (2.4b)
  }

  /* ═══════════════ RELEASE 2.4: riders, couplings and crossfades (DESIGN §3.5, §3.10, §3.1) ═══════════════
     ONE TIME MAP PER COMMAND (§3.5). A map is a list of PIECES of the original time, each with the image it lands on: k = 1 shifts
     (an offset), k = 0 collapses a cut span to one point, any other k scales (Speed). Every rider (a caption track's cues, its window
     and its keys, the camera's keys and window, a cut item's keys, a crossfade's owned keys) goes through the SAME map, so a shift is
     never applied twice and a cue that straddles an edit always has an answer. A START is mapped by the piece it lies in (R), an END
     by the piece it ends in (L): that is what lets one cue straddle an Insert (it splits, the halves meet the inserted clips' edges)
     or a Delete (its two outside parts join). Reorder and Sort are the stated exception, a piecewise TRANSLATION g (translation: true). */
  const BIG = 1e9, TME = 1e-9, SEAMNUDGE = 1e-3;
  const minCue = () => (FM.captions && FM.captions.MIN_CUE) || 0.10;
  const clone = o => JSON.parse(JSON.stringify(o, FM.jsonReplacer));
  function tmMake(pieces, translation) {
    const P = pieces.filter(p => p.hi > p.lo + 1e-12);
    const img = (p, t) => p.i0 + (t - p.lo) * p.k;
    const find = (t, left) => {
      for (let i = 0; i < P.length; i++) if (left ? (t > P[i].lo + TME && t <= P[i].hi + TME) : (t >= P[i].lo - TME && t < P[i].hi - TME)) return P[i];
      return t <= P[0].lo ? P[0] : P[P.length - 1];
    };
    const m = { pieces: P, translation: !!translation, img: img, find: find };
    m.R = t => img(find(t, false), t);
    m.L = t => img(find(t, true), t);
    m.holes = [];
    for (let j = 0; j + 1 < P.length; j++) if (Math.abs(P[j + 1].i0 - img(P[j], P[j].hi)) > 1e-9) m.holes.push(P[j].hi);
    m.splits = translation ? P.slice(0, -1).map(p => p.hi) : m.holes.slice();
    m.cuts = P.filter(p => p.k === 0).map(p => [p.lo, p.hi]);
    m.scales = P.filter(p => p.k !== 0 && Math.abs(p.k - 1) > 1e-9);
    return m;
  }
  /* removals [a, b) and insertions {a, ins}, ascending in original time */
  function tmOps(ops) {
    const o = ops.slice().sort((x, y) => x.a - y.a), pieces = [];
    let lo = 0, off = 0;
    o.forEach(op => {
      const len = op.b > op.a ? op.b - op.a : 0;
      pieces.push({ lo: lo, hi: op.a, i0: lo + off, k: 1 });
      if (len > 0) { pieces.push({ lo: op.a, hi: op.b, i0: op.a + off, k: 0 }); lo = op.b; off -= len; }
      else { lo = op.a; off += (op.ins || 0); }
    });
    pieces.push({ lo: lo, hi: BIG, i0: lo + off, k: 1 });
    return tmMake(pieces, false);
  }
  const tmShift = (at, D) => D >= 0 ? tmOps([{ a: at, ins: D }]) : tmOps([{ a: at + D, b: at }]);   // a tail or head trim, Insert, Append, Duplicate, Fix overlap
  const tmCut = (a, b) => tmOps([{ a: a, b: b }]);                                                   // Delete, Make overlay, Close gap
  function tmScale(a, oldLen, newLen) {                                                              // Speed: cue [3,5] on clip [0,4] at 2x -> [1.5, 3]
    const k = newLen / oldLen;
    return tmMake([{ lo: 0, hi: a, i0: 0, k: 1 }, { lo: a, hi: a + oldLen, i0: a, k: k }, { lo: a + oldLen, hi: BIG, i0: a + newLen, k: 1 }], false);
  }
  function tmPieces(list) {                                                                          // Reorder: [{ lo, hi, off }] covering [0, BIG)
    return tmMake(list.map(p => ({ lo: p.lo, hi: p.hi, i0: p.lo + p.off, k: 1 })), true);
  }
  S.tm = { make: tmMake, ops: tmOps, shift: tmShift, cut: tmCut, scale: tmScale, pieces: tmPieces };

  /* ═══ FM.spine.seamKey / divideSegment (§3.10 rule 3a): the boundary key, built the way FM.splitLayer builds its seam key. A COPY
     of that block (js/app.js `EASE_AS_BEZ` … `splitBez`), so Full's split is not touched (§0.4 I9). The key carries `split: 1` (as the
     split's does) and `sb: 1` (a mark Full never writes: Bounce skips it). */
  const EASE_AS_BEZ = { easeIn: [1 / 3, 0, 2 / 3, 1 / 3], easeOut: [1 / 3, 2 / 3, 2 / 3, 1] };
  function easeBezOf(b) {
    if (b.ez && FM.easeApply && FM.easeApply(b.ez, 0.5) != null) return null;
    if (Array.isArray(b.bez) && b.bez.length === 4 && b.bez.every(Number.isFinite)) return b.bez;
    if (b.e && FM.EASES && Object.prototype.hasOwnProperty.call(FM.EASES, b.e)) return EASE_AS_BEZ[b.e] || null;
    if (b.e && FM.EASE_PRESETS && Object.prototype.hasOwnProperty.call(FM.EASE_PRESETS, b.e)) return FM.EASE_PRESETS[b.e];
    return null;
  }
  function splitBez(z, u) {
    const bx = s => { const m = 1 - s; return 3 * m * m * s * z[0] + 3 * m * s * s * z[2] + s * s * s; };
    let lo = 0, hi = 1, s = u;
    for (let i = 0; i < 60; i++) { s = (lo + hi) / 2; if (bx(s) < u) lo = s; else hi = s; }
    const Lr = (p, q) => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s];
    const P0 = [0, 0], P1 = [z[0], z[1]], P2 = [z[2], z[3]], P3 = [1, 1];
    const A = Lr(P0, P1), Bm = Lr(P1, P2), C = Lr(P2, P3), D = Lr(A, Bm), E = Lr(Bm, C), M = Lr(D, E);
    const ok = n => Math.abs(n) > 1e-6;
    const head = (ok(M[0]) && ok(M[1])) ? [A[0] / M[0], A[1] / M[1], D[0] / M[0], D[1] / M[1]] : null;
    const tx = x => (x - M[0]) / (1 - M[0]), ty = y => (y - M[1]) / (1 - M[1]);
    const tail = (ok(1 - M[0]) && ok(1 - M[1])) ? [tx(E[0]), ty(E[1]), tx(C[0]), ty(C[1])] : null;
    const fin = q => q && q.every(Number.isFinite) ? q.map(n => Math.round(n * 1e9) / 1e9) : null;
    return { head: fin(head), tail: fin(tail), my: M[1] };
  }
  const isArrKf = p => p.kf.some(k => Array.isArray(k.v));
  /* the key at t with the HEAD of the divided curve, and the TAIL to write on the original key after t */
  S.seamKey = function (p, t) {
    const keys = p.kf.slice().sort((x, y) => x.t - y.t), arr = isArrKf(p);
    const b = keys.find(k => k.t >= t - 1e-9), a = keys.slice().reverse().find(k => k.t < t - 1e-9);
    const v = arr ? clone((keys.slice().reverse().find(k => k.t <= t + 1e-9) || keys[0]).v) : FM.evalProp(p, t);
    const plain = x => typeof x === 'number' || typeof x === 'string';
    const z = (a && b && !arr && plain(a.v) && plain(b.v) && b.t - a.t > 1e-9 && !Number.isFinite(a.to) && !Number.isFinite(b.ti)) ? easeBezOf(b) : null;
    let cut = z ? splitBez(z, (t - a.t) / (b.t - a.t)) : null;
    if (cut && typeof a.v === 'string' && !(cut.my >= -1e-9 && cut.my <= 1 + 1e-9)) cut = null;
    const key = { t: t, v: v, e: (b && b.e) || 'linear', split: 1, sb: 1 };
    if (b && b.bez) key.bez = b.bez.slice();
    if (b && b.ez) key.ez = clone(b.ez);
    if (cut && cut.head) key.bez = cut.head.slice();
    return { key: key, nextBez: cut && cut.tail ? cut.tail.slice() : null, next: b || null };
  };
  /* A Cut whose a and b lie in ONE segment divides the ORIGINAL segment at both, before any key is inserted: evaluating seamKey(b) on a
     list that already carries the a-key divides the wrong curve (§3.10 rule 3a) */
  S.divideSegment = function (p, t1, t2) {
    const keys = p.kf.slice().sort((x, y) => x.t - y.t), arr = isArrKf(p);
    const k1 = keys.find(k => k.t >= t1 - 1e-9), k0 = keys.slice().reverse().find(k => k.t < t1 - 1e-9);
    const same = k0 && k1 && t2 <= k1.t + 1e-9;
    const first = S.seamKey(p, t1), second = S.seamKey(p, t2);
    if (!same || arr || !k1) return { a: first, b: second };
    const plain = x => typeof x === 'number' || typeof x === 'string';
    const z = (plain(k0.v) && plain(k1.v) && k1.t - k0.t > 1e-9 && !Number.isFinite(k0.to) && !Number.isFinite(k1.ti)) ? easeBezOf(k1) : null;
    if (!z) return { a: first, b: second };
    const ca = splitBez(z, (t1 - k0.t) / (k1.t - k0.t)), cb = splitBez(z, (t2 - k0.t) / (k1.t - k0.t));
    if (ca.head) first.key.bez = ca.head.slice();
    first.nextBez = null;                                       // the a-key ends the head part: nothing is written after it
    second.nextBez = cb.tail ? cb.tail.slice() : null;
    second.next = k1;
    return { a: first, b: second };
  };

  /* ═══ FM.spine.riderKeys(layer | props, map) (§3.10 rule 3): the keys of every keyframed list through one time map, boundary keys where the map
     breaks the curve. (b) Cut(a, b): a seam key at a and at b (through divideSegment) when the property has keys on both sides; keys strictly
     inside dropped. (c) Insert-form holes: the seam key before the hole and a copy with the same value after it, so the pose holds over the
     new material and the move over the old clips keeps its timing. Piecewise translations: a pair at every boundary. (d) A looping prop is
     left whole. Never `{kf: []}`. Boundary keys are dropped again when they change nothing (the neighbours are hold or linear and equal). */
  function riderKeysProp(p, m, o) {
    o = o || {};
    if (!p || !Array.isArray(p.kf) || !p.kf.length) return;
    if (p.loopMode && p.loopMode !== 'none' && p.kf.length >= 2) return;
    const orig = p.kf.slice().sort((x, y) => x.t - y.t), first = orig[0].t, last = orig[orig.length - 1].t, P = m.pieces;
    const seams = [];
    P.forEach((pc, j) => {
      if (pc.k === 0) {                                           // a collapsed span [a, b)
        if (!(first < pc.hi - 1e-9 && last > pc.lo + 1e-9)) return;
        const d = S.divideSegment({ kf: orig, loopMode: p.loopMode }, pc.lo, pc.hi);
        if (!o.fromCut) seams.push({ t: pc.lo, at: pc.i0, s: d.a, side: 'head' });   // fromCut: the item STARTS inside the cut and lands at its edge, so nothing before it plays
        seams.push({ t: pc.hi, at: pc.i0 + SEAMNUDGE, s: d.b, side: 'tail' });
      }
    });
    m.holes.forEach(B => {
      const left = P.find(pc => Math.abs(pc.hi - B) < 1e-9), right = P.find(pc => Math.abs(pc.lo - B) < 1e-9);
      if (!left || !right || left.k === 0 || right.k === 0) return;
      if (!(first < B - 1e-9 && last > B + 1e-9)) return;
      const s = S.seamKey({ kf: orig }, B);
      seams.push({ t: B, at: m.img(left, B), s: s, side: 'head' }, { t: B, at: right.i0, s: s, side: 'tail' });
    });
    if (m.translation) m.splits.forEach(B => {
      if (m.holes.some(h => Math.abs(h - B) < 1e-9)) return;
      const left = P.find(pc => Math.abs(pc.hi - B) < 1e-9), right = P.find(pc => Math.abs(pc.lo - B) < 1e-9);
      if (!left || !right || Math.abs(m.img(left, B) - right.i0) < 1e-9) return;
      if (!(first < B - 1e-9 && last > B + 1e-9)) return;
      const s = S.seamKey({ kf: orig }, B);
      seams.push({ t: B, at: m.img(left, B), s: s, side: 'head' }, { t: B, at: right.i0, s: s, side: 'tail' });
    });
    const out = [];
    orig.forEach(k => {
      const pc = m.find(k.t, false);
      if (pc.k === 0 && k.t > pc.lo + (o.fromCut ? -1e-9 : 1e-9)) return;   // strictly inside a cut: dropped (fromCut: a key AT its start is cut away too)
      k.t = pc.i0 + (k.t - pc.lo) * (pc.k === 0 ? 0 : pc.k);
      out.push({ key: k, orig: true });
    });
    seams.forEach(sm => {
      const k = Object.assign({}, sm.s.key); k.t = sm.at;
      if (sm.side === 'tail') { k.v = Array.isArray(k.v) ? clone(k.v) : k.v; if (sm.s.nextBez && sm.s.next && !sm.s.next.__dropped) sm.s.next.bez = sm.s.nextBez.slice(); }
      else if (Array.isArray(k.v)) k.v = clone(k.v);
      out.push({ key: k, orig: false, side: sm.side });
    });
    out.sort((x, y) => x.key.t - y.key.t);
    // two keys on one frame: the later ORIGINAL survives (two originals); a boundary pair keeps both, the later nudged by a millisecond
    const res = [];
    out.forEach(e => {
      const prev = res[res.length - 1];
      if (prev && Math.abs(prev.key.t - e.key.t) < 1e-6) {
        if (prev.orig && e.orig) { res[res.length - 1] = e; return; }
        if (!prev.orig && !e.orig && JSON.stringify(prev.key.v) === JSON.stringify(e.key.v) && prev.side === 'head' && e.side === 'tail' && Math.abs(e.key.t - prev.key.t) < 1e-9 && e.nudged !== true) { e.key.t = prev.key.t + SEAMNUDGE; res.push(e); return; }
        if (!e.orig || !prev.orig) { e.key.t = Math.max(e.key.t, prev.key.t + SEAMNUDGE); }
      }
      res.push(e);
    });
    // a boundary key that changes nothing goes (never an original)
    const keep = res.filter((e, i) => {
      if (e.orig) return true;
      const a = res[i - 1], b = res[i + 1]; if (!a || !b) return true;
      const same = JSON.stringify(a.key.v) === JSON.stringify(e.key.v) && JSON.stringify(b.key.v) === JSON.stringify(e.key.v);
      const flat = x => !x.key.e || x.key.e === 'linear' || x.key.e === 'hold';
      return !(same && flat(e) && flat(b));
    });
    p.kf = keep.map(e => e.key);
  }
  S.riderKeys = function (what, m, o) {
    const props = Array.isArray(what) ? what : (FM.timedLists ? FM.timedLists(what, { cues: false }) : FM.animatedProps(what));
    props.forEach(p => riderKeysProp(p, m, o));
  };
  S._riderKeysProp = riderKeysProp;

  /* ═══ THE CAPTION RIDER (§3.5): one pure computation per track, applied as one write ═══
     Both ends of every visible cue go through the map (a cue that straddles a hole splits there, its halves carry no animFrom / animTo);
     a visible cue under MIN_CUE after the map is dropped and counted; hidden cues move rigidly with the edge they hide past; the window
     goes through the map with its ends snapped to the main track's (so Append and Delete of the last clip reach it); the track's own keys
     and each cue's effect keys go through the same map (the cue effects move by their own cue's displacement, never twice). */
  function captionRider(R, track, m) {
    const MC = minCue(), st0 = +track.start || 0, d0 = +track.duration || 0, cues = FM.captions.cues(track).map(clone);
    const mainStart = R.main.length ? R.main[0].start : 0;
    const s0 = Math.abs(st0 - mainStart) <= R.eps ? mainStart : st0;
    let e0 = st0 + d0; if (Math.abs(e0 - R.trackEnd) <= R.eps) e0 = R.trackEnd;
    let nS, nE;
    if (m.translation) {
      let lo = Infinity, hi = -Infinity;
      m.pieces.forEach(pc => { const a = Math.max(pc.lo, s0), b = Math.min(pc.hi, e0); if (b > a + 1e-9) { lo = Math.min(lo, pc.i0 + (a - pc.lo) * pc.k); hi = Math.max(hi, pc.i0 + (b - pc.lo) * pc.k); } });
      nS = isFinite(lo) ? lo : m.R(s0); nE = isFinite(hi) ? hi : m.L(e0);
    } else { nS = m.R(s0); nE = m.L(e0); }
    nS = Math.max(0, nS); nE = Math.max(nS + MC, nE);
    const parts = [], hiddenHead = nS - st0, hiddenTail = nE - (st0 + d0);
    let dropped = 0;
    cues.forEach(c => {
      const visible = c.end > 1e-9 && c.start < d0 - 1e-9;
      if (!visible) {                                               // hidden: rigid with the edge it hides past
        const off = c.start >= d0 - 1e-9 ? hiddenTail : hiddenHead;
        c.start += off; c.end += off; c.__abs = true; c.__hidden = true; parts.push(c); return;
      }
      const as = st0 + c.start, ae = st0 + c.end, cuts = m.splits.filter(B => B > as + 1e-6 && B < ae - 1e-6).sort((a, b) => a - b);
      const bounds = [as].concat(cuts, [ae]);
      for (let i = 0; i + 1 < bounds.length; i++) {
        const ps = bounds[i], pe = bounds[i + 1], part = clone(c);
        const ns = m.R(ps), ne = m.translation ? ns + (pe - ps) : m.L(pe);
        if (cuts.length) { delete part.animFrom; delete part.animTo; }
        if (ne - ns < MC - 1e-9) { dropped++; continue; }
        // the cue's effect keys: its own displacement (an affine for a scale piece, the Cut treatment where it spans a cut)
        const fxProps = Array.isArray(part.effects) && part.effects.length && FM.fxListAnimatedProps ? FM.fxListAnimatedProps(part.effects) : [];
        const spansCut = m.cuts.some(cu => cu[1] > ps + 1e-9 && cu[0] < pe - 1e-9);
        const inScale = m.scales.some(pc => ps >= pc.lo - 1e-9 && pe <= pc.hi + 1e-9);
        fxProps.forEach(fp => {
          if (!fp.kf) return;
          if (spansCut || inScale) { if (spansCut) riderKeysProp(fp, m); else fp.kf.forEach(k => { k.t = m.R(k.t); }); }
          else { const d = ns - ps; if (d) fp.kf.forEach(k => { k.t += d; }); }
        });
        part.start = ns; part.end = ne; part.__abs = true; parts.push(part);
      }
    });
    // a cue left before the window's start (a paste): the window grows to it, the effect clock keeps its phase (the head-extend rule)
    let nS2 = nS, extended = 0;
    parts.forEach(c => { if (c.start < nS2 - 1e-9 && !c.__hidden) nS2 = c.start; });
    if (nS2 < nS - 1e-9) { extended = nS - nS2; }
    const out = parts.map(c => {
      const o = Object.assign({}, c); const hid = c.__hidden;
      delete o.__abs; delete o.__hidden;
      // visible cues are absolute here; hidden cues were moved by the edge displacement while still LOCAL to the old start: rebase both to the new start
      if (hid) { o.start = c.start; o.end = c.end; o.start += st0 - nS2; o.end += st0 - nS2; }
      else { o.start = c.start - nS2; o.end = c.end - nS2; }
      return o;
    }).sort((a, b) => a.start - b.start);
    return { start: nS2, duration: Math.max(MC, nE - nS2), cues: out, dropped: dropped, extended: extended };
  }
  const isCaptionTrack = l => !!l && l.type === 'text' && Array.isArray(l.captions);

  /* the camera (§3.10 rule 3f/3g): its keys through the map and its window through it, skipped when its start is 0 (autoFitDuration re-spans it) */
  function cameraRider(R, cam, m, anyway) {
    const s = +cam.start || 0, d = +cam.duration || 0;
    if (s === 0) return { ask: false, window: null };
    let ns, ne;
    if (m.translation) {
      const inOne = m.pieces.find(pc => s >= pc.lo - 1e-9 && s + d <= pc.hi + 1e-9);
      if (inOne) { ns = s + (inOne.i0 - inOne.lo); ne = ns + d; }
      else {
        if (!anyway) return { ask: true, window: null };
        let lo = Infinity, hi = -Infinity;
        const cov = [];
        m.pieces.forEach(pc => { const a = Math.max(pc.lo, s), b = Math.min(pc.hi, s + d); if (b > a + 1e-9) { const x0 = pc.i0 + (a - pc.lo), x1 = pc.i0 + (b - pc.lo); cov.push([x0, x1]); lo = Math.min(lo, x0); hi = Math.max(hi, x1); } });
        ns = lo; ne = hi;
        /* 2.4b (§3.10 rule 3g): the stretches of the hull the original window did NOT cover. Those frames used to have no camera; the hull switches it on there, so
           they get a boundary pair of hold keys at the camera's rest pose and read as camera-less again. */
        cov.sort((x, y) => x[0] - y[0]);
        const gaps = []; let reach = cov.length ? cov[0][1] : 0;
        cov.slice(1).forEach(c => { if (c[0] > reach + 1e-6) gaps.push([reach, c[0]]); reach = Math.max(reach, c[1]); });
        return { ask: false, window: { start: ns, duration: ne - ns }, gaps: gaps };
      }
    } else { ns = m.R(s); ne = Math.max(ns + minCue(), m.L(s + d)); }
    return { ask: false, window: { start: ns, duration: ne - ns }, gaps: [] };
  }
  /* the camera's rest pose (scale 1, rotation 0, x and y at the project centre) held over each gap, with a clean step in and out: both keys at a gap's edge are KEPT (left value,
     then the rest value), which evalProp reads as a step. A property that was a plain number becomes a keyed one that equals it everywhere else. */
  function restPairs(cam, gaps) {
    const P = FM.scene.project, rest = { scale: 1, rotation: 0, x: P.width / 2, y: P.height / 2 };
    Object.keys(rest).forEach(prop => {
      const p0 = cam.transform[prop], ev = t => FM.evalProp(p0, t);
      const kf = (p0 && Array.isArray(p0.kf)) ? p0.kf.map(clone) : [];
      const mk = (t, v) => ({ t: t, v: v, e: 'linear', sb: 1, split: 1 });
      gaps.forEach(g => {
        const left = ev(g[0] - 1e-6), right = ev(g[1] + 1e-6);
        kf.push(mk(g[0], left), mk(g[0], rest[prop]), mk(g[1], rest[prop]), mk(g[1], right));
      });
      const idx = kf.map((k, i) => i);
      idx.sort((x, y) => kf[x].t - kf[y].t || x - y);
      cam.transform[prop] = { kf: idx.map(i => kf[i]) };
    });
  }

  /* ═══ riderPlan: where riderBlock stood. It validates (a camera crossing a piecewise map asks; nothing else refuses any more), counts, and
     hands back `attach(plan)`, which writes everything as part of the plan, in the same undo step. */
  function riderPlan(R, map, m, o) {
    o = o || {};
    const caps = (R.riders || []).map(id => map.get(id)).filter(l => isCaptionTrack(l) && !(l.sm && l.sm.stay));
    const cams = (R.fullOnly || []).map(id => map.get(id)).filter(l => l && l.type === 'camera' && !(l.sm && l.sm.stay));
    const capJobs = caps.map(t => ({ t: t, r: captionRider(R, t, m) }));
    /* 2.4b (§3.10 rule 3): the opt-in volume rider: a stay-put sound with sm.rideVol has its VOLUME and OPACITY keys carried through the same map, so a dip under one
       clip stays under that clip. Its start never moves (it is Stay put); only its keys do.
       Review L3-5 (11 Nov): with the links off nothing rides a clip, and that includes a sound's volume curve ("Links off · text and sounds
       stay where they are"). Its sm.rideVol is kept, so Link on brings the rider back. */
    const volLayers = R.unlinked ? [] : Object.keys(R.units).map(id => map.get(id)).filter(l => l && R.units[l.id].kind === 'audio' && l.sm && l.sm.stay && l.sm.rideVol && !l.sm.twin);
    const camJobs = [], asks = [];
    cams.forEach(cm => { const r = cameraRider(R, cm, m, R.anyway); if (r.ask) asks.push('camera'); camJobs.push({ cam: cm, r: r }); });
    const keyed = cams.some(cm => (FM.timedLists ? FM.timedLists(cm) : FM.animatedProps(cm)).some(pp => pp.kf.length));
    const dropped = capJobs.reduce((a, j) => a + j.r.dropped, 0);
    return {
      asks: asks, dropped: dropped, moves: keyed,
      attach(plan) {
        loopRider(plan, m);
        /* a camera with a dolly (transform.z, static or keyed) is not camera-less at the rest pose: the hull cannot be given its rest-pose hold (rule 3g's fallback) */
        if (camJobs.some(j => j.r.gaps && j.r.gaps.length && j.cam.transform.z != null && (FM.isAnimated(j.cam.transform.z) || FM.evalProp(j.cam.transform.z, 0) !== 0))) { plan.refuse = 'cameraRest'; plan.refuseOpts = {}; }
        asks.forEach(a => { plan.asks = (plan.asks || []).concat([{ kind: 'camera' }]); });
        if (dropped) plan.counts.cuesDropped = (plan.counts.cuesDropped || 0) + dropped;
        if (keyed) plan.counts.camera = (plan.counts.camera || 0) + 1;
        if (volLayers.length) plan.writes.push(() => volLayers.forEach(l => S.riderKeys([l.volume, l.transform && l.transform.opacity].filter(p => p && Array.isArray(p.kf)), m)));
        plan.writes.push(() => {
          capJobs.forEach(j => {
            const t = j.t, r = j.r;
            S.riderKeys(t, m);
            t.captions = r.cues; t.start = r.start; t.duration = r.duration;
            if (r.extended && FM.shiftLayerFxClock) FM.shiftLayerFxClock(t, -r.extended);
          });
          camJobs.forEach(j => {
            S.riderKeys(j.cam, m);
            if (j.r.window) { j.cam.start = j.r.window.start; j.cam.duration = j.r.window.duration; }
            if (j.r.gaps && j.r.gaps.length) restPairs(j.cam, j.r.gaps);
          });
        });
      }
    };
  }
  S._riderPlan = riderPlan;
  /* the loop region (§3.6.2) rides the same map: both ends through it, or cleared (with the line) when a piecewise map splits it */
  function loopRider(plan, m) {
    const P = FM.scene.project;
    if (!(P.loopIn != null && P.loopOut != null)) return;
    const a = P.loopIn, b = P.loopOut;
    if (m.translation) {
      const pa = m.find(a, false), pb = m.find(b, true);
      if (pa !== pb) { plan.counts.loopCleared = 1; plan.writes.push(() => { P.loopIn = null; P.loopOut = null; }); return; }
    }
    const na = m.R(a), nb = Math.max(na + 0.01, m.L(b));
    plan.writes.push(() => { P.loopIn = na; P.loopOut = nb; });
  }

  /* ═══ OWNED KEYS (§3.1): a blend's owner is its upper clip and the owned keys are its opacity keys in the overlap. They move with the SEAM,
     not with their clip's footage (keys are absolute time). */
  const opacityOf = l => l && l.transform && isAnim(l.transform.opacity) ? l.transform.opacity : null;
  /* the static fallback (§12.1): the fade's keys go and the clip rests at its visible value, never `{kf: []}`. mode 'in' rests at the LAST
     owned key (a fade-in ends visible), 'out' at the FIRST (a fade-out starts visible). */
  function stripOwned(l, lo, hi, mode) {
    const op = opacityOf(l); if (!op) return false;
    const keys = op.kf.slice().sort((a, b) => a.t - b.t), own = keys.filter(k => k.t >= lo && k.t <= hi), rest = keys.filter(k => !(k.t >= lo && k.t <= hi));
    if (!own.length) return false;
    if (rest.length) op.kf = rest; else l.transform.opacity = (mode === 'in' ? own[own.length - 1] : own[0]).v;
    return true;
  }
  S._stripOwned = stripOwned;

  /* ───────────────────────────── the commands (§3.6) ───────────────────────────── */

  /* DELETE A MAIN CLIP (D5: what follows it goes too, counted, one Undo). n slides to where c started; the seam p|c becomes
     p|n with its old amount. Long items over [a, b) are cut through the delete map; a block is never cut. */
  S.planDelete = function (R, id) {
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    const c = R.main[i], p = R.main[i - 1] || null, n = R.main[i + 1] || null, L = map.get(c.id);
    const plan = newPlan('Delete clip');
    let a = c.start, b = n ? n.start : c.end;
    let dt = -(b - a);
    /* blends (§3.1, §3.6 Delete row): c's blend with n goes with c. A fade-in c owns over p goes too: n lands at p.end.
       A fade p owns over c would need its keys stripped to a static value (release 2.4): refused. */
    if (p && c.seam && c.seam.kind === 'blend') {
      const own = blendOwner(p, c, map);
      if (own === L) { if (n) dt = p.end - n.start; plan.counts.fade = 1; }
      else {
        /* 2.4: p owns the fade over c. The new p|n seam keeps `amt` only if it still classifies as a blend (p above n, amt within half
           the shorter clip); otherwise n lands at p.end, p's owned keys take the static fallback and the line says so (§3.6 Delete row) */
        const pl = map.get(p.id), nl = n ? map.get(n.id) : null, amt = c.seam.amt;
        const stays = !!(nl && FM.scene.layers.indexOf(pl) < FM.scene.layers.indexOf(nl) && amt <= Math.min(+pl.duration || 0, +nl.duration || 0) / 2 + 1e-9);
        if (!stays) {
          if (n) dt = p.end - n.start;
          plan.counts.xfade = 1;
          plan.writes.push(() => { stripOwned(pl, c.start - R.eps, p.end + R.eps, 'out'); });
        }
      }
    }
    const removes = [c.id].concat(R.followers[c.id] || []);
    removes.forEach(x => { unitLayers(x, map).forEach(l => plan.removes.add(l.id)); plan.touched.add(x); });
    plan.counts.followers = (R.followers[c.id] || []).filter(x => !S.isTwinOf(map.get(x), L, R.eps)).length;
    /* #1243 S10 review (S10-N4): a whole-video effect is Stay put, so it is no clip's follower. With the LAST clip gone it covers nothing,
       yet held the video at its own length (FM.autoFitDuration counts every layer) and graded the empty frame — Invert over black is
       white. It goes with that clip, counted in the line ("and 1 thing on it"), and one Undo brings back both. One he shortened or moved by
       hand (the mark gone, or its span no longer the one recorded with it) or locked in Full stays, as any Stay put item does. */
    if (!R.main.some(e => !e.slot && e.id !== c.id)) {
      FM.scene.layers.forEach(l => {
        /* #1243 S12: the project's Look layer too (it is Stay put, and with no clip it grades nothing and only holds the video's length).
           It is never drawn as an item, so it is not counted as a "thing on it": the line names it on its own (R9 review) */
        if (l && l.sm && l.sm.look === true && !l.locked && !plan.removes.has(l.id)) { plan.removes.add(l.id); plan.touched.add(l.id); plan.counts.look = 1; return; }
        if (!l || l.type !== 'adjustment' || !(l.sm && l.sm.whole === true) || l.locked || plan.removes.has(l.id)) return;
        const s0 = +l.start || 0, e0 = s0 + (+l.duration || 0), ws = l.sm.wholeStart, we = l.sm.wholeEnd;
        if (typeof ws === 'number' && typeof we === 'number' && (Math.abs(s0 - ws) > R.eps || Math.abs(e0 - we) > R.eps)) return;
        plan.removes.add(l.id); plan.touched.add(l.id); plan.counts.followers++;
      });
    }
    /* (i)–(iii) long items cut through the delete map, keys refused until 2.4. The time that goes is [ca, b): when c's own
       fade-in went with it, p still shows over [a, p.end) and n lands at p.end, so what played at b now plays at p.end — the
       cut starts there and len = −dt, never b − a (a voice-over ran ahead of the picture by the fade; review finding 18) */
    const ca = ((plan.counts.fade || plan.counts.xfade) && n) ? p.end : a;
    const ml = MINLEN(), len = b - ca;
    const rd = riderPlan(R, map, tmCut(ca, b)), mcut = tmCut(ca, b);   // 2.4: cues, camera, track keys and a cut item's keys all go through this one map
    /* #1243 S34 A (the 11 Nov verifiers' V2): with the LINKS OFF a long item is left exactly where it is ("Links off · text and sounds
       stay where they are"). The links-off read still marks it long (review L2-6: the link rule and "the song" need it), and cutting it
       through the delete map shortened a whole-video title and split a song that nothing ties to the deleted clip. */
    const cut = R.unlinked ? [] : Object.keys(R.units).filter(uid => {
      const u = R.units[uid], l = map.get(uid);
      if (!l || !u.long || u.kind === 'captions' || u.kind === 'fullOnly' || u.kind === 'block' || u.kind === 'main') return false;
      if (R.tail.indexOf(uid) >= 0 || (l.sm && l.sm.stay) || l.type === 'group') return false;
      const s = +l.start || 0, e = s + (+l.duration || 0);
      return e > ca + 1e-9 && s < b - 1e-9;
    });
    for (let k = 0; k < cut.length; k++) {
      const l = map.get(cut[k]), s = +l.start || 0, e = s + (+l.duration || 0);
      /* a speed ramp is absolute-time keys like any other (keyCount leaves it out for the tail fit's sake): cutting the item would
         leave the ramp behind its footage, so it refuses with the rest until 2.4's riderKeys moves it (review finding 19) */
      const keyed = S.keyCount(l) > 0 || (FM.isAnimated && FM.isAnimated(l.speed));   // 2.4: its keys go through the delete map, once, from their original times
      const media = l.type === 'video';
      if (s >= ca - 1e-9) {                                  // (i) starts inside the deleted span
        if (e - b < ml - SLACK) return refusePlan('cutShort', { name: S.itemWord(l, R) });
        plan.keyless.add(l.id); addLand(plan, l.id, ca);
        plan.writes.push(() => {
          const r = media ? FM.trimClipEdge(l, 'head', b - s, srcDurOf(l)) : null;   // the source advance integrates the ORIGINAL ramp: before its keys move
          if (keyed) S.riderKeys(l, mcut, { fromCut: true });
          if (media) { l.duration = r.duration; l.trimStart = r.trimStart; FM.shiftLayerFxClock(l, r.fxShift); }
          else { l.duration = Math.max(ml, e - b); FM.shiftLayerFxClock(l, b - s); }
        });
      } else if (e <= b + 1e-9) {                             // (ii) ends inside it
        if (ca - s < ml - SLACK) return refusePlan('cutShort', { name: S.itemWord(l, R) });
        plan.touched.add(l.id);
        plan.writes.push(() => { if (keyed) S.riderKeys(l, mcut); l.duration = Math.max(ml, ca - s); });
      } else if (!media) {                                    // (iii) a middle cut of something with no source clock
        plan.touched.add(l.id);
        plan.writes.push(() => { if (keyed) S.riderKeys(l, mcut); l.duration = Math.max(ml, l.duration - len); });
      } else {                                                // (iii) a middle cut of a video or sound: split, then trim B
        if (ca - s < ml - SLACK || e - b < ml - SLACK) return refusePlan('cutShort', { name: S.itemWord(l, R) });
        plan.touched.add(l.id);
        plan.pre.push(async () => {
          const t0 = FM.time; FM.time = ca;
          try { await FM.splitLayer(l.id); } finally { FM.time = t0; }
          const B = FM.scene.layers.find(x => x !== l && x.splitOf && x.splitOf === l.splitOf && Math.abs((+x.start || 0) - ca) < 1e-6);
          if (!B) throw new Error('the cut item did not split');
          const r = FM.trimClipEdge(B, 'head', len, srcDurOf(B));
          B.duration = r.duration; B.trimStart = r.trimStart; FM.shiftLayerFxClock(B, r.fxShift);
          if (keyed) S.riderKeys(B, mcut, { fromCut: true });   // B kept the keys from the cut on (the split divided them); the cut closes up over them
          S.setFlag(B, 'stay', true); S.setFlag(l, 'stay', true);
          plan.resized.add(B.id);   // the cut made this length, not he: a whole-video piece keeps sm.tail and the fit re-seats it (§4.3)
        });
      }
      plan.resized.add(l.id);
      plan.counts.cut = (plan.counts.cut || 0) + 1;
    }
    const prevEnd = p ? p.end : null;
    const landFirst = !!(p && (isFloatJoin(R, i) || plan.counts.fade || plan.counts.xfade));
    const rp = ripple(plan, R, i + 1, dt, new Set([c.id]), prevEnd, landFirst);
    /* the new main-track end: the last clip moved by the ripple, or (c last) the clip before it, or c's start when c was alone */
    const lastClipIdx = (() => { for (let k = R.main.length - 1; k >= 0; k--) if (!R.main[k].slot && k !== i) return k; return -1; })();
    const newEnd = lastClipIdx > i ? (rp.end != null ? rp.end : R.main[lastClipIdx].end + (rp.last == null ? dt : rp.last)) : (lastClipIdx >= 0 ? R.main[lastClipIdx].end : a);
    tailMove(plan, R, newEnd, map);
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = n ? a : Math.max(0, newEnd);
    plan.selectNone = true;
    const nf = plan.counts.followers;
    plan.say = nf ? line('deletedWith', nf) : null;
    plan.live = nf ? null : line('deleted');
    if (plan.counts.look) { plan.say = (plan.say || line('deleted')) + ' · ' + line('lookWent'); plan.live = null; }
    if (plan.counts.cut) plan.say = (plan.say || line('deleted')) + ' · ' + line('keptRunsOn', plan.counts.cut);
    if (plan.counts.fade) plan.say = (plan.say || line('deleted')) + ' · ' + line('fadeWent');
    if (plan.counts.xfade) plan.say = (plan.say || line('deleted')) + ' · ' + line('crossfadeRemoved');
    plan.sayUndo = !!plan.say;
    return plan;
  };

  /* TRIM THE TAIL of a main clip to newDur (D, the Length row). Things on the part cut away slide back onto the clip (D6). */
  S.planTrimTail = function (R, id, newDur, o) {
    o = o || {};
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    const c = R.main[i], n = R.main[i + 1] || null, L = map.get(c.id), ml = MINLEN();
    if (L.type === 'group') return refusePlan('trimBlock');   // a main block: its members play their own spans, the group row is not the clip (§9.1)
    const d0 = +L.duration || 0;
    if (newDur < d0 - 1e-9 && d0 < ml - SLACK) return refusePlan('alreadyShort');
    if (newDur < ml - SLACK) return refusePlan(o.key ? 'trimEdge' : 'alreadyShort');
    if (n && n.seam && n.seam.kind === 'blend') {
      if (newDur < 2 * n.seam.amt - SLACK) return refusePlan('fadesNext');
    }
    /* the blend with the clip BEFORE counts too (§3.1: "a trim of either clip stops at newDuration ≥ 2·amt"): its seam does
       not move, but a shorter c lowers blendMax under amt and the crossfade would read as a red overlap */
    if (i > 0 && c.seam && c.seam.kind === 'blend' && newDur < 2 * c.seam.amt - SLACK) return refusePlan('fadesBefore');
    const r = FM.trimClipEdge(L, 'tail', newDur - d0, srcDurOf(L));
    if (o.typed && Math.abs(r.duration - newDur) > 1 / fps()) return refusePlan(newDur > d0 ? 'shortSource' : 'nothingMore');
    const dt = r.duration - d0;
    if (Math.abs(dt) < 1e-9) return refusePlan(newDur > d0 ? 'shortSource' : 'nothingMore');
    const rd = riderPlan(R, map, tmShift(c.start + d0, dt));
    const plan = newPlan('Trim clip'); plan.touched.add(c.id);
    const twins = twinsOf(R, c, map), twinIds = new Set(twins.map(t => t.id));
    plan.writes.push(() => {
      [L].concat(twins).forEach(x => { x.duration = r.duration; if (x.type === 'video') x.trimStart = r.trimStart; });
    });
    /* 2.4 OWNED KEYS (§3.1): when c owns the blend with n (it fades out over n), its fade keys move with the SEAM: the Insert map at n.start
       for dt > 0, the Delete map over [n.start + dt, n.start) for dt < 0, so the fade still ends at c's new end over the same amt */
    if (n && n.seam && n.seam.kind === 'blend' && blendOwner(c, n, map) === L) plan.writes.push(() => { const op = opacityOf(L); if (op) riderKeysProp(op, tmShift(n.start - R.eps, dt)); });
    twins.forEach(t => plan.touched.add(t.id));
    const newEnd = c.start + r.duration;
    (R.followers[c.id] || []).forEach(fid => {
      if (twinIds.has(fid)) return;
      const f = map.get(fid), u = R.units[fid]; if (!f) return;
      const fs = +f.start || 0, fd = +f.duration || 0;
      if (dt < 0 && fs >= newEnd - R.eps) {                       // D6: its first frame is cut away — back onto the clip
        const s2 = Math.max(c.start, newEnd - fd);
        addLand(plan, fid, s2);
        if (u && u.kind === 'effect' && fs + fd <= c.end + 1e-9) plan.writes.push(() => { f.duration = Math.max(ml, Math.min(fd, newEnd - s2)); });
      } else if (dt < 0 && u && u.kind === 'effect' && fs + fd <= c.end + 1e-9 && fs + fd > newEnd + 1e-9) {
        plan.touched.add(fid); plan.writes.push(() => { f.duration = Math.max(ml, newEnd - fs); });   // §4.3: stays inside its clip
      } else if (dt < 0 && u && u.kind === 'captions' && fs + fd > newEnd + 1e-9) {
        /* 2.4b: a caption track lying inside c is clamped to c's new end, like an effect segment. Only the part inside the window is ever drawn
           (js/captions.js), so cutting the window hides the cues past it and none of them is rewritten (Undo restores the window). */
        plan.touched.add(fid); plan.writes.push(() => { f.duration = Math.max(ml, newEnd - fs); });
      }
    });
    const rp = ripple(plan, R, i + 1, dt, new Set([c.id].concat(twins.map(t => t.id))), newEnd, false);
    tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);   // c last: its start + the new duration, bit for bit
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.live = line('trimmed', S.itemWord(L, R));
    plan.pulse = [c.id];
    return plan;
  };

  /* TRIM THE HEAD of a main clip by h (A; + cuts in, − extends back). The clip keeps its slot: its start never moves, its
     footage does (keys −L, effect clock +L), and things on it stay on the same footage frame, clamped at its start. */
  S.planTrimHead = function (R, id, h, o) {
    o = o || {};
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    const c = R.main[i], p = R.main[i - 1] || null, L = map.get(c.id), ml = MINLEN();
    if (L.type === 'group') return refusePlan('trimBlock');   // as the tail trim: a main block refuses Trim with the block line (§9.1)
    const d0 = +L.duration || 0;
    if (h > 0 && d0 < ml - SLACK) return refusePlan('alreadyShort');
    if (d0 - h < ml - SLACK) return refusePlan(o.key ? 'trimEdge' : 'alreadyShort');
    if (p && c.seam && c.seam.kind === 'blend') {
      if (d0 - h < 2 * c.seam.amt - SLACK) return refusePlan('fadesBefore');
    }
    /* …and the blend with the clip AFTER (§3.1, either clip): n slides back by the trim and keeps its overlap, so a c shorter
       than 2·amt would turn the crossfade into a red overlap */
    const nx = R.main[i + 1] || null;
    if (nx && nx.seam && nx.seam.kind === 'blend' && d0 - h < 2 * nx.seam.amt - SLACK) return refusePlan('fadesNext');
    const r = FM.trimClipEdge(L, 'head', h, srcDurOf(L));
    const Lnd = r.landed;
    if (o.typed && Math.abs(Lnd - h) > 1 / fps()) return refusePlan(h < 0 ? 'videoStart' : 'nothingMore');
    if (Math.abs(Lnd) < 1e-9) return refusePlan(h < 0 ? 'videoStart' : 'nothingMore');
    const rd = riderPlan(R, map, Lnd > 0 ? tmCut(c.start, c.start + Lnd) : tmShift(c.start, -Lnd));
    const plan = newPlan('Trim clip'); plan.touched.add(c.id);
    const twins = twinsOf(R, c, map), twinIds = new Set(twins.map(t => t.id));
    /* 2.4 OWNED KEYS: when c owns the blend with p (it fades in over p) its fade keys (t <= p.end + eps) stay with the SEAM: exempt from the
       -Lnd the footage keys take, so the fade stays over the overlap */
    const ownedHead = (p && c.seam && c.seam.kind === 'blend' && blendOwner(p, c, map) === L && opacityOf(L)) ? opacityOf(L).kf.filter(k => k.t <= p.end + R.eps) : [];
    plan.writes.push(() => {
      [L].concat(twins).forEach(x => {
        x.duration = r.duration; if (x.type === 'video') x.trimStart = r.trimStart;
        FM.shiftLayerFxClock(x, r.fxShift); S.shiftKeys(x, -Lnd);
      });
      ownedHead.forEach(k => { k.t += Lnd; });
    });
    twins.forEach(t => plan.touched.add(t.id));
    const newEnd = c.start + r.duration;
    (R.followers[c.id] || []).forEach(fid => {
      if (twinIds.has(fid)) return;
      const f = map.get(fid), u = R.units[fid]; if (!f) return;
      const fs = +f.start || 0, fd = +f.duration || 0;
      const s2 = Math.max(c.start, fs - Lnd);
      addLand(plan, fid, s2);
      if (u && (u.kind === 'effect' || u.kind === 'captions') && fs + fd <= c.end + 1e-9 && s2 + fd > newEnd + 1e-9) plan.writes.push(() => { f.duration = Math.max(ml, newEnd - s2); });   // 2.4b: a caption track too
    });
    const rp = ripple(plan, R, i + 1, -Lnd, new Set([c.id].concat(twins.map(t => t.id))), newEnd, false);
    tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);   // c last: its start never moves, so its end is start + the new duration
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = c.start;
    plan.live = line('trimmed', S.itemWord(L, R));
    plan.pulse = [c.id];
    return plan;
  };

  /* SPLIT at the playhead (✂, S). Not arranging: nothing else moves, so it works with a friend in (the lease is checked).
     Full's own split guard is not changed (§0.4 B1): MIN_LEN is enforced here. A sound twin splits at the same time. */
  S.planSplit = function (R, id, t) {
    const map = byIdMap(), L = map.get(id);
    if (!L) return refusePlan('gone');
    const u = R.units[id];
    if ((u && u.kind === 'block') || ['video', 'image', 'text', 'shape'].indexOf(L.type) < 0) return refusePlan('splitBlock');
    t = FM.snapFrame ? FM.snapFrame(t) : t;
    const s = +L.start || 0, e = s + (+L.duration || 0), ml = MINLEN();
    if (t < s || t >= e) return refusePlan('splitOff');
    if (t - s < ml - SLACK || e - t < ml - SLACK) return refusePlan('splitEdge');
    for (let k = 1; k < R.main.length; k++) {
      const sm = R.main[k].seam;
      if (!sm || (sm.kind !== 'blend' && sm.kind !== 'overlap')) continue;
      const lo = R.main[k].start, hi = R.main[k - 1].end;
      if (t >= lo - R.eps && t <= hi + R.eps) return refusePlan('splitFade');
    }
    const i = mainIdx(R, id);
    if (i >= 0) {
      const nb = R.main[i + 1], pb = R.main[i - 1];
      if (nb && nb.seam && nb.seam.kind === 'blend' && e - t < 2 * nb.seam.amt - SLACK) return refusePlan('splitFade');
      if (pb && R.main[i].seam && R.main[i].seam.kind === 'blend' && t - s < 2 * R.main[i].seam.amt - SLACK) return refusePlan('splitFade');
    }
    const plan = newPlan('Split'); plan.arranges = false; plan.adopts = false;
    const twins = i >= 0 ? twinsOf(R, R.main[i], map) : [];
    plan.touched.add(id); twins.forEach(x => plan.touched.add(x.id));
    plan.pre.push(async () => {
      const t0 = FM.time;
      const halves = [];
      for (const x of [L].concat(twins)) {
        FM.time = t;
        try { await FM.splitLayer(x.id); } finally { FM.time = t0; }
        const B = FM.scene.layers.find(y => y !== x && y.splitOf && y.splitOf === x.splitOf && Math.abs((+y.start || 0) - t) < 1e-6);
        if (!B) throw new Error('split did not happen');
        halves.push(B);
        if (x.sm && x.sm.tail) S.setFlag(x, 'tail', false);   // only the later piece can end with the video (§4.5)
      }
      const B0 = halves[0];
      halves.slice(1).forEach(Bt => { if (Bt.karaokeOf === L.id) Bt.karaokeOf = B0.id; });
      plan.selectId = B0.id;
    });
    plan.live = line('split');
    return plan;
  };

  /* CLOSE A GAP or FIX AN OVERLAP: tap its chip. Everything from that clip on moves by the gap, landing the seam shut. */
  S.planSeam = function (R, entryId) {
    const map = byIdMap(), j = R.main.findIndex(e => e.id === entryId);
    if (j < 0) return refusePlan('gone');
    const e = R.main[j], sm = e.seam;
    if (!sm || (sm.kind !== 'gap' && sm.kind !== 'overlap') || sm.covered) return refusePlan('noSeam');
    const dt = sm.kind === 'gap' ? -sm.amt : sm.amt;
    const prevEnd = j > 0 ? R.main[j - 1].end : 0;
    const rd = riderPlan(R, map, sm.kind === 'gap' ? tmCut(prevEnd, e.start) : tmShift(e.start, dt));
    const plan = newPlan(sm.kind === 'gap' ? 'Close gap' : 'Fix overlap');
    const rp = ripple(plan, R, j, dt, new Set(), prevEnd, true);
    tailMove(plan, R, rp.end != null ? rp.end : R.trackEnd + (rp.last == null ? dt : rp.last), map);
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    const t = FM.time || 0, lo = Math.min(prevEnd, e.start), hi = Math.max(prevEnd, e.start);
    if (t > lo && t < hi) plan.time = prevEnd;
    plan.live = line(sm.kind === 'gap' ? 'gapClosed' : 'overlapFixed');
    return plan;
  };

  /* DUPLICATE a main clip: the copy lands right after it on the clip row, everything after moves along. Things on the
     clip are not copied (as the phone editors do); its sound twin is. */
  S.planDuplicate = function (R, id) {
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    const c = R.main[i], p = R.main[i - 1] || null, n = R.main[i + 1] || null, L = map.get(c.id);
    if (L.type === 'group') return refusePlan('splitBlock');
    const len = +L.duration || 0, target = (+L.start || 0) + len;
    const rd = riderPlan(R, map, tmShift(target, len));
    const plan = newPlan('Duplicate clip'); plan.touched.add(c.id);
    /* 2.4 OWNED KEYS (§3.6 Duplicate row): when c owns a blend its fade keys are stripped (the static fallback) from the COPY for a fade-in or from
       the ORIGINAL for a fade-out, so the fade stays only at the outer seam and c|copy is a clean join */
    const fadeInOwned = !!(p && c.seam && c.seam.kind === 'blend' && blendOwner(p, c, map) === L), fadeOutOwned = !!(n && n.seam && n.seam.kind === 'blend' && blendOwner(c, n, map) === L);
    if (fadeOutOwned) plan.writes.push(() => { stripOwned(L, n.start - R.eps, c.end + R.eps, 'out'); });
    const twins = twinsOf(R, c, map);
    plan.pre.push(async () => {
      const dupId = await FM.duplicateLayer(L.id, false, { noSave: true });
      const dup = dupId && FM.layerById(FM.scene, dupId);
      if (!dup) throw new Error('duplicate refused');
      plan.mints = true; plan.copies.push([L.id, dupId]);
      S.setFlag(dup, 'main', true);                         // put back after onCopy stripped it: the one route that does (§12.2)
      const d = target - (+dup.start || 0); dup.start = target; S.shiftKeys(dup, d);
      if (fadeInOwned) stripOwned(dup, c.start - R.eps + d, p.end + R.eps + d, 'in');
      for (const t of twins) {
        const tid = await FM.duplicateLayer(t.id, true, { noSave: true });
        const td = tid && FM.layerById(FM.scene, tid);
        if (!td) continue;
        plan.copies.push([t.id, tid]);
        const dd = target - (+td.start || 0); td.start = target; S.shiftKeys(td, dd);
        if (td.karaokeOf === L.id) td.karaokeOf = dupId;
      }
      plan.selectId = dupId;
    });
    const rp = ripple(plan, R, i + 1, len, new Set(), target + len, false);
    tailMove(plan, R, rp.end != null ? rp.end : target + len, map);   // c last: the copy's end, start target + its duration
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = target;
    plan.live = line('duplicated');
    return plan;
  };

  /* ───────────────────────────── applying a plan ───────────────────────────── */
  function removeLayers(ids) {
    ids.forEach(id => { try { if (FM.cancelGesturesOn) FM.cancelGesturesOn(id); } catch (e) {} try { if (FM.teardownLayerPlayback) FM.teardownLayerPlayback(id); } catch (e) {} });
    FM.scene.layers = FM.scene.layers.filter(l => !ids.has(l.id));
    if (FM.restartAudioIfPlaying) FM.restartAudioIfPlaying();
  }
  S._applyPlan = function (plan) { return applyPlan(plan); };   // suite seam (T2b): a plan applied to a scene on its own
  async function applyPlan(plan) {
    for (const op of plan.pre) await op(plan);
    const map = byIdMap();
    plan.writes.forEach(w => w(map));
    const done = new Set();
    new Set([...plan.moves.keys(), ...plan.lands.keys()]).forEach(id => {
      if (plan.removes.has(id)) return;
      const head = map.get(id); if (!head) return;
      const land = plan.lands.has(id) ? plan.lands.get(id) : null;
      const d = land != null ? land - (+head.start || 0) : plan.moves.get(id);
      if (!d && land == null) return;
      unitLayers(id, map).forEach(l => {
        if (done.has(l.id)) return; done.add(l.id);
        if (l === head && land != null) l.start = land; else l.start = (+l.start || 0) + d;
        if (d && !plan.keyless.has(l.id)) S.shiftKeys(l, d);
      });
    });
    if (plan.removes.size) removeLayers(plan.removes);
    plan.post.forEach(f => f(map));
  }

  /* ═══ beginEdit / restorePreEdit (§3.7). A JSON copy of the document, then mute; a refusal after apply puts it back. */
  function beginEdit() {
    const pre = JSON.stringify({ project: FM.scene.project, layers: FM.scene.layers }, FM.jsonReplacer);
    FM.history.mute();
    return pre;
  }
  function restorePreEdit(pre) {
    const s = JSON.parse(pre), was = FM.scene.selectedId;
    FM.scene.project = s.project; FM.scene.layers = s.layers;
    if (FM.history._afterExternalChange) FM.history._afterExternalChange(was, { pause: false });
    FM.refreshAll();
    if (FM.storage && FM.storage.autosave) FM.storage.autosave();
  }
  /* review #6: what a step did OUTSIDE the document (media records it mounted, files it stored) is taken back when the step does not
     land, after restorePreEdit. `why`: 'failed' (nothing will re-run it) or 'ask' (the line offers Do it anyway, which re-runs it).
     Only Simple's pack inserts register anything (xMount); every other plan has no plan.unmount. */
  function undoOutside(plan, why) {
    const fs = (plan && plan.unmount) || [];
    fs.forEach(f => { try { f(why); } catch (e) {} });
  }

  /* ═══ THE GATES (§3.7, §10.2). D14, first half: looks, text, captions and sound work with a friend in; anything that
     moves clips waits while someone else who can edit is in the session (on a guest, always; on a linked copy, too). */
  S.roReason = function () {
    const C = FM.collab;
    if (!C || !C.readOnly || !C.readOnly()) return '';
    const r = C.myRole ? C.myRole() : '';
    return r === 'viewer' ? 'view' : r === 'commenter' ? 'comment' : 'outbox';
  };
  S.arrangeGate = function () {
    const C = FM.collab;
    if (!C || !C.othersCanEdit || !C.othersCanEdit()) return '';
    const s = C.session;
    if (!s || !C.active) return 'offline';                 // a linked copy with no session yet
    if (s.online === false) return 'offline';
    return 'live';
  };
  S.newerSchema = function () { const P = FM.scene && FM.scene.project; return !!(P && P.sm && typeof P.sm.v === 'number' && P.sm.v > FM.SM_V); };
  S.blockers = function (plan) {
    const PZ = FM.collab && FM.collab.presence;
    if (!PZ || !PZ.heldByOther || !(FM.collab.active)) return null;
    const ids = Array.from(plan.touched);
    for (let k = 0; k < ids.length; k++) { const h = PZ.heldByOther(ids[k]); if (h) return { id: ids[k], name: (PZ.holderName && PZ.holderName(ids[k])) || '' }; }
    return null;
  };
  function lockedOf(plan, map) {
    const out = [];
    plan.touched.forEach(id => { if (unitLayers(id, map).some(l => l.locked)) out.push(id); });
    return out;
  }

  /* ═══ WHERE SIMPLE SPEAKS (§3.11, §3.12): every refusal has a line; buttons only where there is something to do. */
  function lockedLine(ids, R, map) {
    if (ids.length > 1) return R && ids.every(id => R.isMain(id)) ? line('lockedClips', ids.length) : line('lockedItems', ids.length);
    const id = ids[0], u = R && R.units[id], l = map.get(id);
    if (R && R.isMain(id)) return line('lockedClip');
    if (u && u.kind === 'audio') return S.isSong(l, u) ? line('lockedMusic') : line('lockedSound');   // SU1 #21: a song Simple added is the music here too, as itemWord names it
    if (u && (u.kind === 'text' || u.kind === 'captions')) return line('lockedText');
    if (u && u.kind === 'block') return line('lockedBlock');
    return l ? line('lockedClip') : line('lockedItems', 1);
  }
  /* ═══ 2.6: THE OWNER'S TWO WAYS THROUGH THE GATE (§3.7, §3.11). Who is holding it: { here: [{ mid, name }], away: [{ rid, name }] }, read from the session's
     member table and the room's remembered editors; nothing is written. */
  S.liveInfo = function () {
    const C = FM.collab, s = C && C.session, H = s && s.host;
    const here = (s && s.isOwner && H && H.members) ? Object.keys(H.members).filter(m => m !== H.ownerMid && H.members[m] && H.members[m].role === 'editor').map(m => ({ mid: m, name: H.members[m].name || '' })) : [];
    const away = (s && s.isOwner && C.ui && C.ui.offlineEditors) ? C.ui.offlineEditors() : [];
    return { here: here, away: away };
  };
  /* Make Sam a Viewer. Asks first when Sam is in the middle of something (typing, dragging, animating, holding a lease): the host changes the role before
     the guest hears it, so Sam's unsent change would be undone. One path with the People menu (U.setMemberRole). */
  S.makeViewer = async function (who) {
    const C = FM.collab, U = C && C.ui, PZ = C && C.presence;
    if (!U || !U.setMemberRole || !who) return false;
    const name = S.nameWord(who.name || ''), busy = PZ && PZ.busyWith ? PZ.busyWith(who.mid) : null;
    if (busy && FM.ask) {
      const yes = await FM.ask({ title: name + ' is ' + (busy === 'editing' ? 'editing' : busy) + ' · make ' + name + ' a Viewer anyway?', message: name + '’s unsent change will be undone.', ok: 'Make Viewer', cancel: 'Not now' });
      if (!yes) return false;
    }
    if (!U.setMemberRole(who.mid, 'viewer')) return false;
    S.say(line('madeViewer', name));
    return true;
  };
  /* Arrange anyway: one confirm, then the remembered editors who are offline stop counting for THIS session; one who reconnects counts again. */
  S.arrangeAnyway = async function (away) {
    const C = FM.collab, U = C && C.ui;
    if (!U || !U.waiveOffline || !FM.ask) return false;
    const name = away && away.length === 1 ? S.nameWord(away[0].name) : 'they';
    const yes = await FM.ask({ title: 'Arrange anyway?', message: 'Anything ' + (away && away.length === 1 ? name : 'they') + ' changed offline may land in the wrong place.', ok: 'Arrange anyway', cancel: 'Not now' });
    if (!yes) return false;
    U.waiveOffline(away ? away.map(a => a.rid) : null);
    S.say(line('waivedSaid'));
    return true;
  };
  function refuse(kind, o, R) {
    o = o || {};
    const full = { label: line('openFull'), fn: () => { if (FM.editor && FM.editor.request) FM.editor.request('full', { hop: true }); } };   // a hop: no editor memory (Phase 1 review R1)
    let text = '', buttons = [], long = false;
    switch (kind) {
      case 'cantAdd': text = line('cantAdd', o.failed || []); long = true; break;   // SU1: which file and why, read whole (readPicked)
      case 'locked': text = lockedLine(o.ids || [], R, byIdMap()); if (o.retry) buttons = [{ label: line('doAnyway'), fn: o.retry }]; break;
      case 'live': {
        const C = FM.collab, s = C && C.session;
        if (s && !s.isOwner) { text = line('liveGuest'); buttons = [full]; break; }
        /* 2.6 (§3.11): the owner's line says which of the two it is. Somebody who is HERE: "Sam can edit" + Options (Make Sam a Viewer · Open in Full; two
           or more: Who can edit › · Open in Full). Somebody whose connection dropped and who is still remembered: "Sam is offline" + Arrange anyway (two or more:
           Options). A role change or a waiver is never one tap: it is a menu item, or it asks. */
        const info = S.liveInfo(), here = info.here, away = info.away;
        const menu = items => at => { if (FM.contextMenu) FM.contextMenu.show(Math.min(at.left, window.innerWidth - 200), at.top - 4, items, { above: true }); };
        const whoMenu = menu([{ label: line('whoCanEdit'), action: () => { if (C.ui && C.ui.openPeople) C.ui.openPeople(); } }, { label: line('openFull'), action: full.fn }]);
        if (here.length) {
          text = here.length === 1 ? line('liveOwner1', S.nameWord(here[0].name)) : line('liveOwnerN', Math.max(2, here.length));
          buttons = [{ label: line('optionsMore'), fn: here.length === 1 ? menu([{ label: line('makeViewer', here[0].name ? S.nameWord(here[0].name) : ''), action: () => S.makeViewer(here[0]) }, { label: line('openFull'), action: full.fn }]) : whoMenu }];
        } else if (away.length) {
          text = away.length === 1 ? line('awayOwner1', S.nameWord(away[0].name)) : line('awayOwnerN', Math.max(2, away.length));
          buttons = away.length === 1 ? [{ label: line('arrangeAnyway'), fn: () => S.arrangeAnyway(away) }] : [{ label: line('optionsMore'), fn: menu([{ label: line('arrangeAnyway'), action: () => S.arrangeAnyway(away) }, { label: line('whoCanEdit'), action: () => { if (C.ui && C.ui.openPeople) C.ui.openPeople(); } }, { label: line('openFull'), action: full.fn }]) }];
        } else { text = line('liveOwnerN', 2); buttons = [full]; }
        break;
      }
      case 'offline': {
        const copy = !!(FM.collab && FM.collab.isLinkedCopy && FM.collab.isLinkedCopy());
        text = copy ? line('offlineCopy') : line('offlineOwner');
        /* 2.6: a linked copy's way out. After it the gate is false and the next arranging edit goes through (a copy whose owner closed the app, paused or never came back was gated for good). */
        if (copy && FM.collab.ui && FM.collab.ui.leaveKeep) buttons = [{ label: line((window.matchMedia && window.matchMedia('(max-width: 700px)').matches) ? 'makeMineShort' : 'makeMine'), fn: () => FM.collab.ui.leaveKeep() }];
        break;
      }
      case 'view': text = line('view'); break;
      case 'comment': text = line('comment'); break;
      case 'outbox': text = line('outbox'); break;
      case 'newer': text = line('newer'); break;
      case 'waiting': text = line('waiting'); break;
      case 'busy': text = line('busy', o.name ? S.nameWord(o.name) : '', o.id ? S.itemWord(byIdMap().get(o.id), R) : ''); break;
      case 'attached': text = line('attached', o.a, o.b); buttons = [full]; break;
      case 'slip': text = line('slip', o.via); buttons = [full]; break;
      case 'riders': text = line('ridersNext'); buttons = [full]; break;
      case 'camera': text = line('cameraNext'); buttons = [full]; break;
      case 'cutKeys': text = line('cutKeysNext', o.name); buttons = [full]; break;
      case 'fadeOwned': text = line('fadeOwned', o.a, o.b); buttons = [full]; break;
      case 'cutShort': text = line('cutShort', o.name); buttons = [full]; break;
      case 'insertFade': text = line('insertFade', o.a, o.b); break;   // 2.2: the two clip numbers (DESIGN §3.11)
      case 'tplFade': text = line('tplFade', o.a, o.b); break;   // #1243 S21: Use my clips over clips that fade into each other
      default: text = line(kind) || line('failed');
        if (kind === 'splitBlock' || kind === 'trimBlock' || kind === 'liftBlock' || kind === 'slotIntoRow' || kind === 'speedBlock' || kind === 'replaceBlock' || kind === 'replaceInGroup' || kind === 'cameraRest' || kind === 'quieterBlocked' || kind === 'soundFxFull') buttons = [full];   /* 8b: Remove vocals and the 16th effect are Full's to take off */
    }
    S.say(text, Object.assign({ buttons: buttons, refusal: kind, ids: o.ids }, long ? { ms: 10000, wrap: true } : {}));
    S.lastRefusal = kind;
    return false;
  }
  /* ═══ KEEP ON THE MUSIC (§4.1): lyrics timed to a song. plan.musicTimed = the moved text units (no caption track, no `sm` key, nothing linked)
     that start within one frame of a benchmark, or belong to a run of three or more back-to-back texts (each starting within 0.1 s of the
     previous one's end) that crosses a cut, AND have a stay-put non-twin sound under them. The line says "Moved 6 texts with their clips" and
     offers Keep on the music, which undoes the step and runs the same command again with those units given sm.stay, as one step. An ordinary
     title over a music bed never matches. */
  function musicTimedOf(plan, R, map) {
    const moved = id => (plan.moves.has(id) && Math.abs(plan.moves.get(id)) > 1e-9) || plan.lands.has(id);
    const texts = Object.keys(R.units).map(id => map.get(id)).filter(l => l && l.type === 'text' && !isCaptionTrack(l) && R.units[l.id] && moved(l.id)
      && !(l.sm && Object.keys(l.sm).length) && !l.parent && !(l.behaviors || []).length && !FM.scene.layers.some(x => refsOf(x).some(r => r.id === l.id)));
    if (!texts.length) return [];
    const sounds = Object.keys(R.units).map(id => map.get(id)).filter(l => l && R.units[l.id].kind === 'audio' && l.sm && l.sm.stay && !(l.sm.twin) && !S.isTwinOf(l, null, R.eps));
    const under = t => sounds.some(a => (+a.start || 0) <= (+t.start || 0) + 1e-9 && (+a.start || 0) + (+a.duration || 0) > (+t.start || 0) + 1e-9);
    const marks = (FM.scene.project.markers || []).map(m => m.t), half = 1 / fps();
    const byStart = texts.slice().sort((a, b) => a.start - b.start), out = new Set();
    byStart.forEach(t => { if (under(t) && marks.some(mt => Math.abs(mt - (+t.start || 0)) <= half)) out.add(t.id); });
    // runs of three or more back-to-back texts crossing a cut (a boundary of the clip row strictly inside the run)
    const cutAt = x => R.main.some(e => !e.slot && e.start > x.a + R.eps && e.start < x.b - R.eps);
    const all = Object.keys(R.units).map(id => map.get(id)).filter(l => l && l.type === 'text' && !isCaptionTrack(l) && !(l.sm && Object.keys(l.sm).length)).sort((a, b) => a.start - b.start);
    let run = [];
    const flush = () => { if (run.length >= 3 && cutAt({ a: run[0].start, b: run[run.length - 1].start + run[run.length - 1].duration }) && run.every(t => under(t))) run.forEach(t => { if (texts.indexOf(t) >= 0) out.add(t.id); }); run = []; };
    all.forEach(t => { const last = run[run.length - 1]; if (last && Math.abs((+t.start || 0) - ((+last.start || 0) + (+last.duration || 0))) <= 0.1) run.push(t); else { flush(); run = [t]; } });
    flush();
    return Array.from(out);
  }
  S._musicTimedOf = musicTimedOf;
  /* THE PRE-FLIGHT ASK (§3.10 rule 4): a link whose two ends the plan moves by different amounts, or a camera window a piecewise map cannot keep, says so ONCE,
     before anything is written: *"1 parent will slip"* + Do it anyway (the same command, one step, Undo reverses it) + Why? › (the whole sentence, never cut). */
  function ask(asks, retry, R) {
    const kinds = asks.map(a => a.kind === 'camera' ? 'camera' : a.via);
    const uniq = kinds.filter((v, i) => kinds.indexOf(v) === i);
    const text = uniq.map(v => line('slip', v)).join(' · ');
    const why = uniq.map(v => line('slipWhy', v)).join(' ');
    S.say(text, { buttons: [{ label: line('doAnyway'), fn: retry }, { label: line('whyMore'), fn: () => S.say(why, { buttons: [{ label: line('openFull'), fn: () => { if (FM.editor && FM.editor.request) FM.editor.request('full', { hop: true }); } }] }) }], refusal: 'ask' });
    S.lastRefusal = 'ask';
    return false;
  }
  S.nameWord = function (name) { const n = String(name || '').trim(); return n.length > 10 ? n.slice(0, 10) + '…' : (n || line('someone')); };
  S._refuse = refuse;

  /* ═══ THE RUNNER (§3.7): one edit = one undo step = one collab transaction. Single flight, then a FIFO of four that
     stores each tap's intent; never coalesced. */
  S.running = false;
  S.queue = [];
  S.reading = 0;   // adds still reading their picked files (before the runner): the editor switch waits on it (busyReason)
  const seq = () => (FM.history && FM.history._commitSeq) ? FM.history._commitSeq() : 0;
  S.queueStep = function (kind) {
    if (S.queue.length >= 4) { S.say(line('wait')); return false; }
    /* stamped with the commits it will legitimately wait behind: the running command's, plus one per edit already queued
       ahead of it, so [Split, Delete, ⌘Z] undoes the Delete (DESIGN §3.7) and only an unrelated commit makes it stale */
    S.queue.push({ kind: kind, seq: seq() + S.queue.filter(q => q.kind === 'edit').length });
    return false;
  };
  S.drain = function () {
    while (S.queue.length && !S.running) {
      /* re-armed, never dropped: a queue left waiting on a muted history held nothing open and nothing came back for it, and the
         switch now waits on the queue (busyReason), so a stranded entry would hold it shut (review finding 10) */
      if (FM.history && FM.history.isMuted && FM.history.isMuted()) { setTimeout(S.drain, 30); return; }
      if (FM.jobDepth && FM.jobDepth() > 0) { setTimeout(S.drain, 30); return; }
      const e = S.queue.shift();
      if (e.kind !== 'edit' && seq() - e.seq > 1) { S.say(line('skipped')); continue; }   // an edit is an intent, re-planned now (§3.7)
      if (e.kind === 'edit') { S.edit.apply(null, e.args); return; }
      if (e.kind === 'undo') FM.history.undo(); else if (e.kind === 'redo') FM.history.redo();
    }
  };
  S.dragAt = null;   // 2.7 (1A): the playhead before a drag, set by js/simple-timeline.js around the one call its release makes
  S.edit = async function (label, makePlan, opts) {
    opts = opts || {};
    if (S.dragAt != null && opts.at0 == null) { opts = Object.assign({}, opts, { at0: +S.dragAt || 0 }); S.dragAt = null; }   // kept in opts, so a queued or re-run drag keeps it too
    if (S.running) {
      if (S.queue.length < 4) S.queue.push({ kind: 'edit', args: [label, makePlan, opts], seq: seq() });
      else S.say(line('wait'));
      return false;
    }
    S.running = true; document.body.classList.add('sm-running');
    let muted = false;
    try {
      const ro = S.roReason(); if (ro) return refuse(ro);
      if (S.newerSchema()) return refuse('newer');
      const R = S.classify(FM.scene);                                    // uncached (§2.5)
      R.anyway = !!opts.anyway;                                          // 2.4: a piecewise map's camera window is a hull only after Do it anyway
      const plan = makePlan(R);
      if (!plan) return false;
      if (plan.refuse) return refuse(plan.refuse, plan.refuseOpts, R);
      if (opts.stayIds && opts.stayIds.length) {   // Keep on the music: the same command again, those units left where they are and pinned
        const stayMap = byIdMap();
        opts.stayIds.forEach(id => { plan.moves.delete(id); plan.lands.delete(id); const l = stayMap.get(id); if (l) plan.writes.push(() => { S.setFlag(l, 'stay', true); }); });
      } else if (plan.arranges && (plan.moves.size || plan.lands.size)) { plan.musicTimed = musicTimedOf(plan, R, byIdMap()); plan.rerun = () => S.edit(label, makePlan, Object.assign({}, opts, { stayIds: plan.musicTimed })); }
      if (plan.asks && plan.asks.length && !opts.anyway) return ask(plan.asks, () => S.edit(label, makePlan, Object.assign({}, opts, { anyway: true })), R);
      const gated = !!(plan.arranges || (plan.adopts && !R.adopted));
      if (gated) { const g = S.arrangeGate(); if (g) return refuse(g, {}, R); }
      if (gated && R.anomalies.some(a => a.kind === 'undecided')) return refuse('waiting', {}, R);
      const map = byIdMap();
      const lk = lockedOf(plan, map);
      if (lk.length && !opts.unlock) return refuse('locked', { ids: lk, retry: () => S.edit(label, makePlan, Object.assign({}, opts, { unlock: true })) }, R);
      const b = S.blockers(plan); if (b) return refuse('busy', b, R);
      if (FM.flushPendingCommit) FM.flushPendingCommit();
      if (FM.textEdit && FM.textEdit.flush) FM.textEdit.flush();
      if (FM.playing && FM.pause) FM.pause();
      const pre = beginEdit(); muted = true;
      const sel0 = FM.scene.selectedId, sels0 = (FM.scene.selectedIds || []).slice();
      /* D7's Do it anyway: the ids it unlocked are held HERE, never as a mark on the layer — FM.cloneLayer drops every '_' key,
         so a split's second half, a cut item's piece and a copy all came out unlocked (review finding 14) */
      const ids0 = new Set(FM.scene.layers.map(l => l.id)), relock = new Set();
      const whole0 = S.wholeSpans();   // #1243 S10 review (S10-N2): each whole-video effect's span as the step begins, before the plan writes anything
      let ok = false, notes = [], adoptPaths = null;
      try {
        if (opts.unlock) lk.forEach(id => unitLayers(id, map).forEach(l => { if (l.locked) { l.locked = false; relock.add(l.id); } }));
        /* review L2-1 / L2-2 (11 Nov): adoption and pinStrays write Stay put (and the end flag) from the LINKED read, whatever Link says. Links off
           reads every item as hostless; pinning from that read stamped a permanent sm.stay (and sm.tail on a title ending with the video) on
           every title, sound and overlay, so pressing Link again could not bring one link back. The plan itself still runs on R. */
        const RL = R.unlinked ? S.classify(FM.scene, { linked: true }) : R;
        if (!R.adopted && plan.adopts) adoptPaths = S.adopt(RL);
        if (gated) S.pinStrays(RL);
        const trPre = S.trPairs();   // 2.7: every transition's {incoming: outgoing} before the plan (after adoption, so the main flags are on)
        await applyPlan(plan);
        /* 2.7 THE DROP RULE (§12.1 "transitions follow the clips they sit between"): one rule for every plan, so Delete, Reorder, Lift,
           Make overlay, Make main clip, Duplicate and Split need no code of their own. A clip whose outgoing neighbour changed, that is
           new (a copy, a split half), or whose cut is no longer a join, loses its trIn, and the line says so. The Transition row and
           Turn into a transition set keepsTransitions: they ARE the change. */
        if (!plan.keepsTransitions) { const dropped = S.dropStaleTransitions(trPre); if (dropped) plan.counts.trDropped = dropped; }
        const R2 = S.classify(FM.scene);
        if (gated) { notes = S.fitTails(R2, plan, { anyway: !!opts.anyway }); pinTailsAfter(R2); refitTransparentGroups(R2); }
        else if (plan.refitGroups && plan.refitGroups.size) refitTransparentGroups(R2, plan.refitGroups);   // #1243 S37 review: a cut that ended a group's member
        S.fitProjectLayers(R2, plan, whole0).notes.forEach(n => notes.push(n));   // #1243 S10 (1243-R decision 10): after EVERY step, gated or not, inside it — one undo step
        markCuts(plan.touched);
        if (relock.size) relockAfter(relock, ids0, plan);
        ok = true;
      } catch (e) {
        if (FM.reportError) { try { FM.reportError('Simple edit failed: ' + label, e); } catch (x) {} }
      } finally { FM.history.unmute(); muted = false; }
      if (!ok) { restorePreEdit(pre); undoOutside(plan, 'failed'); return refuse('failed'); }   // the document from before the unlock: every lock as it was
      if (notes.broken && notes.broken.length && !opts.anyway) {   // 2.4b: the tail fit would pull a tied unit's keys: put everything back and ask once
        restorePreEdit(pre); undoOutside(plan, 'ask');
        return ask(notes.broken.map(b => ({ kind: 'slip', via: b.via })), () => S.edit(label, makePlan, Object.assign({}, opts, { anyway: true })), R);
      }
      if (plan.selectNone) { FM.scene.selectedId = null; FM.scene.selectedIds = []; }
      else if (plan.selectId && FM.layerById(FM.scene, plan.selectId)) { FM.scene.selectedId = plan.selectId; FM.scene.selectedIds = [plan.selectId]; }
      else if (plan.keepSel && sel0 && FM.layerById(FM.scene, sel0)) { FM.scene.selectedId = sel0; FM.scene.selectedIds = sels0.filter(x => FM.layerById(FM.scene, x)); }   // a tray action on 2+ keeps them (§8.5b)
      else if (sel0 && FM.layerById(FM.scene, sel0)) { FM.scene.selectedId = sel0; FM.scene.selectedIds = [sel0]; }
      FM.refreshAll();
      if (plan.time != null && !FM.playing) { const P = FM.scene.project; FM.time = Math.max(0, Math.min(P.duration || 0, plan.time)); if (FM.seekVideosToTime) FM.seekVideosToTime(); if (FM.timeline && FM.timeline.updatePlayhead) FM.timeline.updatePlayhead(); if (FM.updateReadout) FM.updateReadout(); }   // S10a: the pill reads the playhead the command just moved (it kept the time of the last clip the picker laid down)
      const meta = adoptPaths ? { label: label, ed: 's', arr: gated, adopt: adoptPaths } : { label: label, ed: 's', arr: gated };   // 2.6 (§5.3): the paths adoption wrote, so a session's undo can leave them alone once anyone else has written
      if (opts.at0 != null) meta.at = [opts.at0, FM.time || 0];   // 2.7 (1A): a drag's step remembers the playhead before it and after it (S.undoSaid puts it back)
      FM.history.commit(meta);
      /* a new media record (a duplicate's copy, an added clip, overlay or song) is written NOW, not on the 600 ms autosave: a hide flush cancels that and writes
         the document only, so the copy came back blank (queue 681). Saved after the commit, so the finished document is what
         lands — the reason for {noSave} (nothing un-rippled on disk mid-run) still holds. */
      if (plan.mints && FM.storage && FM.storage.save) FM.storage.save();
      if (FM.textEdit && FM.textEdit.resync) FM.textEdit.resync();
      if (plan.after) { try { plan.after(); } catch (e) {} }          // 2.2: e.g. Text opens for typing once its step is in
      speakDone(plan, notes);
      return true;
    } finally {
      if (muted) FM.history.unmute();
      S.running = false; document.body.classList.remove('sm-running');
      S.drain();
    }
  };
  /* D7, "one step, the lock kept": every layer Do it anyway unlocked is locked again, and so is every piece this edit made of
     one — a split half (a NEW layer of an unlocked layer's split lineage) and a duplicate's copy, as Full's duplicate keeps
     the lock. Older pieces of the same lineage that were never locked stay as they were. */
  function relockAfter(relock, ids0, plan) {
    const lin = new Set();
    FM.scene.layers.forEach(l => { if (relock.has(l.id) && l.splitOf) lin.add(l.splitOf); });
    const copyOf = new Set((plan.copies || []).filter(pr => relock.has(pr[0])).map(pr => pr[1]));
    FM.scene.layers.forEach(l => {
      if (relock.has(l.id) || copyOf.has(l.id) || (!ids0.has(l.id) && l.splitOf && lin.has(l.splitOf))) l.locked = true;
    });
  }
  /* §4.3: a unit pinned in this step whose span now ends at the new track end follows it from here on (pictures only). */
  function pinTailsAfter(R2) {
    const map = byIdMap();
    (S._pinnedNow || []).forEach(id => {
      const l = map.get(id), u = R2.units[id];
      if (!l || !(l.sm && l.sm.stay) || l.sm.tail || !tailOk(l, u)) return;
      if (Math.abs((+l.start || 0) + (+l.duration || 0) - R2.trackEnd) <= R2.eps) setTail(l, R2.trackEnd);
    });
    S._pinnedNow = [];
  }
  function speakDone(plan, notes) {
    let text = plan.say, live = plan.live;
    const extra = [];   // 2.4: what the riders did, said in the same line
    if (plan.counts.cuesDropped) extra.push(line('cuesShort', plan.counts.cuesDropped));
    if (plan.counts.camera) extra.push(line('cameraMoves'));
    if (plan.counts.loopCleared) extra.push(line('loopCleared'));
    if (plan.counts.trDropped) extra.push(line('trDropped', plan.counts.trDropped));   // 2.7: "removed a transition"
    if (extra.length) { text = (text || live || '') + ' · ' + extra.join(' · '); }
    if (notes && notes.length) text = (text || live || '') + ' · ' + notes.join(' · ');
    if (plan.musicTimed && plan.musicTimed.length) {   // §4.1: titles timed to a song moved with their clips; one tap puts them back on the music
      const n = plan.musicTimed.length, ids = plan.musicTimed.slice();
      S.say((text || live || line('moved0')) + ' · ' + line('movedTexts', n), { buttons: [{ label: line('keepOnMusic'), fn: () => { FM.history.undo(); plan.rerun(); } }, { label: line('undo'), fn: () => FM.history.undo() }] });
      return;
    }
    if (text) S.say(text, Object.assign({ buttons: plan.sayUndo ? [{ label: line('undo'), fn: () => FM.history.undo() }] : [] }, plan.sayLong ? { ms: 10000, wrap: true } : {}));   // sayLong: SU1, a file of the pick that did not go in
    else if (live) S.say(live, { live: true, pulse: plan.pulse });
  }

  /* ═══ TAP-TIME INTENTS: the target and the playhead are read when the key or button is pressed, never at run time. */
  S.cmd = {
    del(id) { return S.edit('Delete clip', R => S.planDelete(R, id)); },
    trimTail(id, t, o) { t = t == null ? FM.time : t; return S.edit('Trim clip', R => { const L = FM.layerById(FM.scene, id); return L ? S.planTrimTail(R, id, t - (+L.start || 0), o || { key: true }) : refusePlan('gone'); }); },
    trimHead(id, t, o) { t = t == null ? FM.time : t; return S.edit('Trim clip', R => { const L = FM.layerById(FM.scene, id); return L ? S.planTrimHead(R, id, t - (+L.start || 0), o || { key: true }) : refusePlan('gone'); }); },
    split(id, t) { t = t == null ? FM.time : t; return S.edit('Split', R => { const target = id || (S.mainAtTime(R, t) || {}).id; return target ? S.planSplit(R, target, t) : refusePlan('noClipHere'); }); },
    closeSeam(entryId) { return S.edit('Close gap', R => S.planSeam(R, entryId)); },
    duplicate(id) { return S.edit('Duplicate clip', R => S.planDuplicate(R, id)); },
    /* 2.7 (#1122, his pick A): the ◇'s Transition row, its On every cut, and Turn into a transition on a crossfade seam */
    transition(id, type, d) { return S.edit('Transition', R => S.planTransition(R, id, type, d)); },
    transitionAll(id) { return S.edit('Transition on every cut', R => S.planTransitionAll(R, id)); },
    turnTransition(id) { return S.edit('Turn into a transition', R => S.planTurnIntoTransition(R, id)); }
  };
  /* ═══════════════════════ RELEASE 2.2: the rest of the commands the tray and the tools need ═══════════════════════ */

  /* WHERE A NEW THING GOES IN THE STACK (§3.6.1), the 2.2 subset: the array is z-order, index 0 on top. `insertAt` puts a
     layer at a slot and gives Full's Add row its place back (§3.6.1 "one insert helper"), synchronously. */
  S.insertAt = function (layer, slot) {
    const keep = FM.clampAddAt();
    FM.addAt = Math.max(0, Math.min(slot, FM.scene.layers.length));
    FM.insertLayer(layer);
    FM.addAt = keep + (FM.addAt <= keep ? 1 : 0);
    FM.clampAddAt();
    return layer;
  };
  const overlaps = (a, s, e) => (+a.start || 0) < e - 1e-9 && (+a.start || 0) + (+a.duration || 0) > s + 1e-9;
  const isCap = l => l.type === 'text' && Array.isArray(l.captions);
  /* The slot ABOVE every layer `test` accepts that overlaps [s, e) (the top-most such layer's index), or `fallback`. */
  function slotAbove(s, e, test, fallback, skip) {
    const L = FM.scene.layers;
    for (let i = 0; i < L.length; i++) { const l = L[i]; if (skip && skip.has(l.id)) continue; if (test(l) && overlaps(l, s, e)) return i; }
    return fallback;
  }
  /* text: directly above the top-most non-caption layer it overlaps; overlay: directly above the top-most layer it overlaps
     that is not text, captions or a sound. Returns that layer's id (moveLayers' beforeId puts a layer just ABOVE it), or
     null when it overlaps nothing of that kind (then it stays where the add put it). */
  S.bandAnchor = function (kind, s, e, skip) {
    const test = kind === 'text' ? (l => !isCap(l) && l.type !== 'camera' && !(l.audioOnly === true))
                                 : (l => l.type !== 'text' && l.type !== 'camera' && !(l.audioOnly === true) && !(l.sm && l.sm.snd === true));
    const i = slotAbove(s, e, test, -1, skip);
    return i >= 0 ? FM.scene.layers[i].id : null;
  };
  /* §3.6 Add row: a new text, overlay or sticker is clamped to the TRACK end (never lengthens the video). */
  S.clampToTrack = function (R, start, len) {
    const ml = MINLEN(), clips = R.main.filter(e => !e.slot);
    if (!clips.length) return { start: start, duration: len };
    const last = clips[clips.length - 1];
    let s = start;
    if (s >= R.trackEnd - ml) s = Math.max(last.start, R.trackEnd - len);
    return { start: s, duration: Math.max(ml, Math.min(len, R.trackEnd - s)) };
  };

  /* THE Z ANCHOR FOR CUT j (§3.6.1 "directly above the main clip before it"): the nearest real CLIP before j, or failing that
     the first clip from j on. A card (slot) entry's id is 'slot:…', no layer's id, and moveLayers sent an unknown anchor to
     the very bottom — under a background or a backdrop, where nothing of the new clip showed (review finding 6). */
  S.rowAnchor = function (R, j, skip) {
    for (let k = j - 1; k >= 0; k--) if (!R.main[k].slot && R.main[k].id !== skip) return R.main[k].id;
    for (let k = j; k < R.main.length; k++) if (!R.main[k].slot && R.main[k].id !== skip) return R.main[k].id;
    return null;
  };
  /* The cut nearest t (§3.6 Insert, §8.5 "After Clip N"): an exact tie at a clip's midpoint goes AFTER it. Returns the
     index j of the entry the new clips go before (R.main.length = the end). */
  S.insertIndexAt = function (R, t) {
    if (!R.main.length) return 0;
    let best = 0, bd = Infinity;
    for (let j = 0; j <= R.main.length; j++) {
      const cut = j === 0 ? R.main[0].start : R.main[j - 1].end;
      const d = Math.abs(t - cut);
      if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && j > best)) { bd = d; best = j; }
    }
    return best;
  };

  const mediaKindOf = f => { const t = String((f && f.type) || ''), n = String((f && f.name) || '').toLowerCase();
    if (/^video\//.test(t) || /\.(mp4|mov|m4v|webm)$/.test(n)) return /^audio\//.test(t) ? 'audio' : 'video';
    if (/^image\//.test(t) || /\.(jpe?g|png|gif|heic|webp)$/.test(n)) return 'image';
    if (/^audio\//.test(t) || /\.(mp3|m4a|aac|wav|ogg|opus|flac|aiff?|caf)$/.test(n)) return 'audio';
    return ''; };
  /* Read the picked files BEFORE the runner (§3.7: no picker and no long decode inside a step that a refusal could undo):
     the records, in pick order, with the length each clip will get. Sound files are kept apart: they never enter the clip
     row (§7.3), they go in as music. */
  /* SU1, unconfirmed (hunt/simple-firstuser r2-06a-mp4-1s.jpg): an MP4 this browser could not decode was only COUNTED here, and the line
     said "Nothing could be added" for 4 s, with no name and no reason. Each file that does not go in is now kept in `failed` as
     { name, why }, why being 'type' (not a video, photo or sound), 'video' / 'sound' / 'picture' (the browser raised an error opening it:
     media.js loadVideoFile / loadImageFile reject) or 'read' (it never said how long it is: loadVideoFile's 20 s timeout, read by its
     message). spine-words.js cantAdd says them. A file let go because he switched projects is not the file's fault and is not listed. */
  const readPickedNow = async function (files) {
    const pickedIn = FM.startedIn ? FM.startedIn() : null, out = { clips: [], sounds: [], skipped: 0, failed: [] };
    for (const f of files || []) {
      const k = mediaKindOf(f), name = String((f && f.name) || '').trim();
      const failed = why => { out.skipped++; out.failed.push({ name: name, why: why }); };
      const whyOf = e => /never reported its size or length/.test(String((e && e.message) || '')) ? 'read' : k === 'image' ? 'picture' : k === 'audio' ? 'sound' : 'video';
      if (!k) { failed('type'); continue; }
      try {
        const rec = k === 'image' ? await FM.loadImageFile(f) : await FM.loadVideoFile(f);
        if (!rec) { failed(whyOf(null)); continue; }
        if (FM.stillIn && !FM.stillIn(pickedIn)) { FM.letGoMedia(rec); out.skipped++; continue; }
        const picture = rec.kind === 'image' || (rec.width > 0 && rec.height > 0);
        const len = rec.kind === 'video' ? Math.max(0.1, rec.duration || 5) : FM.defaultLayerDuration();
        (picture ? out.clips : out.sounds).push({ rec: rec, len: len });
      } catch (e) { failed(whyOf(e)); if (FM.reportError) FM.reportError('reading “' + (f && f.name) + '”', e); }
    }
    return out;
  };
  /* The update hold (index.html fmSwBusy) counts this pick like js/app.js handleFiles: Simple's add commands open their files
     here before the step runs, and a build landing in that window reloaded the app and the picked files never arrived. */
  S.readPicked = async function (files) {
    FM._importing = (FM._importing || 0) + 1;
    try { return await readPickedNow(files); } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
  };
  /* …and how the four add commands say them: with nothing else to add the command refuses with the file's own line; with something added the
     line says what went in, then what did not. Ten seconds and allowed to wrap (refuse / speakDone pass `long`), so a name and its reason can
     be read whole on a phone. */
  const failedOf = picked => (picked && Array.isArray(picked.failed)) ? picked.failed : [];
  const refuseAdd = picked => failedOf(picked).length ? refusePlan('cantAdd', { failed: failedOf(picked) }) : refusePlan('nothingAdded');
  function sayFailed(plan, picked) {
    const f = failedOf(picked);
    if (!f.length) return;
    plan.say = (plan.say || plan.live || '') + ' · ' + line('cantAddAlso', f);
    plan.sayLong = true;
  }
  function addRecs(recs, at, pickB, map) {
    const made = [];
    let t = at;
    recs.forEach((it, i) => {
      const l = FM.addMediaLayer(it.rec, { at: t, pick: recs.length > 1 ? { b: pickB, i: i } : null, noSave: true });
      if (!l) return;
      if (it.rec.kind !== 'image' && !(it.rec.width > 0 && it.rec.height > 0)) S.setFlag(l, 'snd', true);   // §0.4 B8: Simple's own sound-only fact
      made.push(l); t = (+l.start || 0) + (+l.duration || 0);
    });
    return made;
  }
  const newPickB = () => 'pk' + Date.now().toString(36).slice(-6) + Math.floor(Math.random() * 1296).toString(36);
  /* FULL'S ADD ROW KEEPS ITS PLACE (§3.6.1 "one insert helper", as S.insertAt): addMediaLayer inserts at FM.addAt and the
     plan then moves the new layers into their band, which left the row one layer off (review finding 17). Call before the
     adds; the returned function puts the row back above the layer it sat above. */
  function addRowMark() {
    const L = FM.scene.layers, k = FM.clampAddAt(), id = L[k] ? L[k].id : null;
    return () => { const i = id ? FM.scene.layers.findIndex(l => l.id === id) : -1; FM.addAt = i >= 0 ? i : FM.scene.layers.length; FM.clampAddAt(); };
  }
  /* §3.6.1 BACKDROP: in a project with no main clips, a visual that fills the frame, at opacity 1, normal blend, no mask, below
     every other visual it overlaps (a text-and-shapes template's full-canvas rect). `vis` is in array order. */
  function isBackdrop(l, vis) {
    if (!l || l.type === 'text' || l.type === 'group') return false;
    if (l.blendMode && l.blendMode !== 'normal') return false;
    if ((l.mask && l.mask.enabled) || (l.masks || []).some(m => m && m.enabled !== false)) return false;
    const s = +l.start || 0, d = +l.duration || 0;
    if (FM.layerOpacity && [s, s + d / 2].some(t => FM.layerOpacity(l, t) < 0.999)) return false;
    const P = FM.scene.project, W = P.width || 1080, H = P.height || 1920;
    let b = null; try { b = FM.worldBox ? FM.worldBox(l, s, FM.scene) : null; } catch (e) { b = null; }
    if (!b) return false;
    const iw = Math.max(0, Math.min(W, b.x1) - Math.max(0, b.x0)), ih = Math.max(0, Math.min(H, b.y1) - Math.max(0, b.y0));
    if (iw * ih < 0.9 * W * H) return false;
    const i = FM.scene.layers.indexOf(l);
    return vis.every(o => o === l || FM.scene.layers.indexOf(o) < i);
  }
  /* §3.6.1: THE FIRST MAIN CLIPS of a project with none go directly above the top-most backdrop they overlap, else directly
     below the lowest visual they overlap — never at FM.addAt's default, the top, over every title and shape (finding 17). */
  function placeFirstMain(made, s, e, R) {
    const ids = new Set(made.map(l => l.id));
    const vis = FM.scene.layers.filter(l => !ids.has(l.id) && overlaps(l, s, e) && l.type !== 'camera' && l.type !== 'group' &&
      l.audioOnly !== true && !(l.sm && l.sm.snd === true) && !(R.units[l.id] && (R.units[l.id].kind === 'audio' || R.units[l.id].kind === 'fullOnly')));
    if (!vis.length) return;
    const back = vis.filter(l => isBackdrop(l, vis));
    if (back.length) { FM.moveLayers(made.map(l => l.id), back[0].id); return; }   // just above the top-most backdrop
    const L = FM.scene.layers, k = L.indexOf(vis[vis.length - 1]);
    const nx = L.slice(k + 1).find(l => !ids.has(l.id));
    FM.moveLayers(made.map(l => l.id), nx ? nx.id : null);                         // just below the lowest visual
  }

  /* APPEND (the clip row's +, Clips › At the end): the clips go end to end from the track end, BEFORE an end card, which
     moves along. Arranging only when it moves something (a tail item) or the project is not adopted yet (§3.6 Append row):
     a plain clips-only Append works with a friend in. Cues or a window that cross the track end refuse until 2.4. */
  S.planAppend = function (R, picked) {
    const map = byIdMap(), clips = picked.clips;
    if (!clips.length && !picked.sounds.length) return refuseAdd(picked);
    const T = R.main.some(e => !e.slot) ? R.trackEnd : 0;
    const sum = clips.reduce((a, c) => a + c.len, 0);
    const rd = clips.length ? riderPlan(R, map, tmShift(T, sum)) : null;   // §3.10 rule 3e: the camera and the track's keys ride the Append map whenever clips are added
    const plan = newPlan(clips.length > 1 ? 'Add ' + clips.length + ' clips' : 'Add clip');
    if (rd) rd.attach(plan);
    /* §3.6 Append row: arranging (so gated, pinned and tail-fitted in this same step) when it moves an end card, when an
       sm.tail item will be refitted to the new end, or when a whole-video picture added in Full after adoption carries no
       flag yet (pinStrays tags it, the tail fit takes it to the new end). Otherwise not: a plain Append works live. */
    const first0 = R.main.filter(e => !e.slot)[0];
    const wholeUntagged = id => { const l = map.get(id), u = R.units[id];
      if (!l || !first0 || (l.sm && (l.sm.stay || l.sm.main || l.sm.tail)) || S.neverPinned(id, R) || !tailOk(l, u)) return false;
      const s = +l.start || 0; return s <= first0.start + R.eps && s + (+l.duration || 0) >= R.trackEnd - R.eps; };
    plan.arranges = R.tail.length > 0 || (clips.length > 0 && (FM.scene.layers.some(l => l.sm && l.sm.tail === true) || Object.keys(R.units).some(wholeUntagged)));
    R.tail.forEach(id => addMove(plan, id, sum));
    const lastMain = (() => { const m = R.main.filter(e => !e.slot); return m.length ? m[m.length - 1].id : null; })();
    plan.pre.push(async () => {
      const keepRow = addRowMark();
      const made = addRecs(clips, T, newPickB(), map);
      made.forEach(l => { S.setFlag(l, 'main', true); muteIfMode(l); });   // 2.3: Mute clip sound is on, so the new clip is muted too
      if (made.length && lastMain && FM.layerById(FM.scene, lastMain)) FM.moveLayers(made.map(l => l.id), lastMain);   // just above the clip before (§3.6.1)
      else if (made.length) placeFirstMain(made, T, T + sum, R);
      const snd = addRecs(picked.sounds, Math.max(0, Math.min(FM.time || 0, T)), newPickB(), map);
      snd.forEach(l => { S.setFlag(l, 'stay', true); FM.moveLayers([l.id], null); });   // music: Stay put, left whole (D17 B); sound sits at the end of the stack
      keepRow();
      if (made.length || snd.length) plan.mints = true;   // {noSave} records: the runner writes their files at once (queue 681, review finding 9)
      plan.selectId = made.length ? made[0].id : (snd[0] && snd[0].id);
      plan.made = made.length;
    });
    plan.time = T;
    plan.live = clips.length > 1 ? line('addedN', clips.length) : line('added1');
    sayFailed(plan, picked);
    return plan;
  };
  /* INSERT at the cut j (Clips › After Clip N): the new clips go in there, everything from j on moves along by their
     length. A crossfade at that cut refuses (its fade would end up spanning the new clips). */
  S.planInsert = function (R, picked, j) {
    const map = byIdMap(), clips = picked.clips;
    if (!clips.length) return S.planAppend(R, picked);
    if (j >= R.main.length) return S.planAppend(R, picked);
    const e = R.main[j];
    if (e.seam && e.seam.kind === 'blend') return refusePlan('insertFade', { a: j, b: j + 1 });
    const at = j === 0 ? R.main[0].start : R.main[j - 1].end;
    const sum = clips.reduce((a, c) => a + c.len, 0);
    const rd = riderPlan(R, map, tmShift(at, sum));
    /* the new clips' end exactly as addRecs writes it (each start = the last end, duration = its len), so the ripple lands
       entry j there only when its seam was a join or a hairline — with the same correction carried to its followers, every
       later clip and the tail. A gap stays a gap (§3.2 rule 1): a late land after the ripple moved j by sum − gap while
       everything tied to it moved by sum (review finding 11). */
    let newEnd = at; clips.forEach(c => { newEnd = newEnd + c.len; });
    const plan = newPlan(clips.length > 1 ? 'Add ' + clips.length + ' clips' : 'Add clip');
    const rp = ripple(plan, R, j, sum, new Set(), newEnd, true);
    tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    const anchor = S.rowAnchor(R, j);
    plan.pre.push(async () => {
      const keepRow = addRowMark();
      const made = addRecs(clips, at, newPickB(), map);
      made.forEach(l => { S.setFlag(l, 'main', true); muteIfMode(l); });
      if (made.length && anchor) FM.moveLayers(made.map(l => l.id), anchor);
      plan.selectId = made.length ? made[0].id : null;
      const snd = addRecs(picked.sounds, Math.max(0, FM.time || 0), newPickB(), map);
      snd.forEach(l => { S.setFlag(l, 'stay', true); FM.moveLayers([l.id], null); });
      keepRow();
      if (made.length || snd.length) plan.mints = true;
    });
    plan.time = at;
    plan.live = clips.length > 1 ? line('addedN', clips.length) : line('added1');
    sayFailed(plan, picked);
    return plan;
  };

  /* REORDER c to before entry j (Move earlier / Move later, §3.6 Reorder row). One slot length L = n.start − c.start (c's
     trailing seam travels with it), both halves against the ORIGINAL read model; c and its followers get ONE move to their
     new place. A clip on a crossfade refuses. Exact landings at the two seams the move creates. */
  S.planReorder = function (R, id, j) {
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    if (j === i || j === i + 1 || j < 0 || j > R.main.length) return refusePlan('noMove');
    const c = R.main[i], n = R.main[i + 1] || null, L = map.get(c.id);
    const fades = k => R.main[k] && R.main[k].seam && R.main[k].seam.kind === 'blend';
    if (fades(i) || fades(i + 1) || (j < R.main.length && fades(j))) return refusePlan('sortFade');
    const len = n ? n.start - c.start : (+L.duration || 0);
    const S0 = new Set([c.id].concat(R.followers[c.id] || []));
    const plan = newPlan('Move clip');
    /* new positions, walked in the NEW order: every entry keeps its own seam amount except at the two edit points */
    const order = R.main.map((e, k) => k).filter(k => k !== i);
    const at = j > i ? j - 1 : j;
    order.splice(at, 0, i);
    const dOf = k => (k > i && k < j) ? -len : (k >= j && k < i) ? len : 0;   // forward: (i, j) move −L; backward: [j, i) move +L
    let prevEnd = null, acc = 0, cStart = null, clipEnd = null;
    order.forEach((k, pos) => {
      const e = R.main[k];
      let ns;
      if (k === i) ns = pos === 0 ? R.main[0].start : prevEnd;                  // c lands exactly where its slot opens (§3.6 seam')
      else {
        const prop = e.start + dOf(k) + acc;
        const gap = prevEnd == null ? null : prop - prevEnd;
        /* the entry that closes up behind c meets p across the removed c: its seam is p|c's, not its own c|n (Delete reads
           isFloatJoin(R, i) the same way) — a p|c hairline was read as a join, moved off the grid and left open (finding 7) */
        const sk = (k === i + 1 && i > 0) ? R.main[i].seam : e.seam;
        if (gap != null && ((Math.abs(gap) < 1e-9 && gap !== 0) || (gap > 0 && gap <= R.eps && sk && sk.kind === 'hairline'))) { acc += prevEnd - prop; ns = prevEnd; }
        else if (pos > 0 && order[pos - 1] === i && Math.abs(gap) <= R.eps) { acc += prevEnd - prop; ns = prevEnd; }   // the seam after c is new: land it
        else ns = prop;
      }
      const d = ns - e.start;
      if (e.slot) { e.members.forEach(m => { if (d) addMove(plan, m, d); }); prevEnd = e.end + d; }
      else {
        const landed = k === i || ns !== e.start + dOf(k), Lk = map.get(e.id);
        if (landed) addLand(plan, e.id, ns); else if (d) addMove(plan, e.id, d);
        (R.followers[e.id] || []).forEach(f => { if (d) addMove(plan, f, d); });
        if (k === i) cStart = ns;
        /* the end apply() will write, bit for bit (a landed start, else old + d), for the next seam and for the tail */
        prevEnd = (landed ? ns : (+Lk.start || 0) + d) + (+Lk.duration || 0);
        clipEnd = prevEnd;
      }
    });
    plan.touched.add(c.id);
    /* §3.6 Reorder row: with c last (L = c.duration), or c moved to the end, the track end changes and the tail follows it —
       an end card waited after seconds of black, or slid under the clips (review finding 13). The last CLIP's end, never a
       card's: trackEnd is always a clip's end. */
    if (clipEnd != null) tailMove(plan, R, clipEnd, map);
    /* 2.4 (§3.5 Reorder): ONE piecewise translation g, built from the same L the ripple used. Forward: P0 [0, c.start) fixed, Pc [c.start, c.start + L)
       moves to c's new start, P1 [c.start + L, s) moves -L, P2 [s, ...) fixed. Backward: P0 [0, s) fixed, P1 [s, c.start) moves +L, Pc moves to c's new
       start, P2 [c.start + L, ...) fixed. `s` is the destination cut's start (the track end when c goes last). */
    {
      const s0 = j < R.main.length ? R.main[j].start : R.trackEnd, cOff = cStart - c.start;
      const g = j > i
        ? tmPieces([{ lo: 0, hi: c.start, off: 0 }, { lo: c.start, hi: c.start + len, off: cOff }, { lo: c.start + len, hi: s0, off: -len }, { lo: s0, hi: BIG, off: 0 }])
        : tmPieces([{ lo: 0, hi: s0, off: 0 }, { lo: s0, hi: c.start, off: len }, { lo: c.start, hi: c.start + len, off: cOff }, { lo: c.start + len, hi: BIG, off: 0 }]);
      riderPlan(R, map, g).attach(plan);
    }
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = cStart;
    const newIndex = order.filter(k => !R.main[k].slot).indexOf(i) + 1;
    plan.live = line('moved', S.itemWord(L, R), newIndex, R.main.filter(e => !e.slot).length);
    plan.pulse = [c.id];
    return plan;
  };
  S.moveIndexFor = function (R, id, dir) {
    const i = mainIdx(R, id); if (i < 0) return -1;
    if (dir < 0) { let k = i - 1; while (k >= 0 && R.main[k].slot) k--; return k < 0 ? -1 : k; }
    let k = i + 1; while (k < R.main.length && R.main[k].slot) k++;
    return k >= R.main.length ? -1 : k + 1;
  };

  /* LIFT OFF (Make overlay, §3.6): c keeps its time but leaves the clip row; what comes after closes up under it; the
     things on it stay with it, Stay put; it goes up into the overlay band, under its own titles. */
  S.planLift = function (R, id) {
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    const c = R.main[i], p = R.main[i - 1] || null, n = R.main[i + 1] || null, L = map.get(c.id);
    /* a main block (§8.5 Block row: Open in Full · Duplicate · 🗑): sm.main lives on its members, never on the group row, so
       clearing the group's flag left the block main while the clips after it slid under it (review finding 0) */
    if (L.type === 'group') return refusePlan('liftBlock');
    if ((n && n.seam && n.seam.kind === 'blend') || (p && c.seam && c.seam.kind === 'blend')) return refusePlan('sortFade');
    const rd = riderPlan(R, map, tmCut(c.start, n ? n.start : c.end));   // §3.5: the delete-form map (the camera follows the clip row, not the lifted clip)
    const plan = newPlan('Lift off');
    const fol = R.followers[c.id] || [];
    const dt = n ? -(n.start - c.start) : 0;
    const prevEnd = p ? p.end : null;
    const rp = ripple(plan, R, i + 1, dt, new Set([c.id].concat(fol)), prevEnd, !!(p && isFloatJoin(R, i)));
    if (n) tailMove(plan, R, rp.end != null ? rp.end : R.trackEnd + (rp.last == null ? dt : rp.last), map);   // the last clip's end as apply() writes it, never trackEnd + d (§3.1, finding 16)
    else { const lastClip = R.main.filter(e => !e.slot && e.id !== c.id).pop(); tailMove(plan, R, lastClip ? lastClip.end : c.start, map); }
    plan.touched.add(c.id);
    rd.attach(plan);
    plan.post.push(() => {
      S.setFlag(L, 'main', false);
      if (L.sm && L.sm.muteByMode) { S.setFlag(L, 'muteByMode', false); L.muted = false; }   // 2.3: an overlay is not part of Mute clip sound; it gets its sound back
      fol.forEach(fid => { const f = map.get(fid); if (f && !S.isTwinOf(f, L, R.eps)) S.setFlag(f, 'stay', true); });
      /* overlay band: directly above the top-most layer it overlaps that is not text, captions or itself */
      const s = +L.start || 0, e = s + (+L.duration || 0), skip = new Set([L.id].concat(fol));
      const idx = slotAbove(s, e, l => l.type !== 'text' && l.type !== 'camera' && !(l.audioOnly === true) && !fol.includes(l.id), -1, skip);
      if (idx >= 0) { const above = FM.scene.layers[idx]; if (above && above.id !== L.id) FM.moveLayers([L.id], above.id); }
    });
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.live = line('lifted');
    plan.pulse = [c.id];
    return plan;
  };
  /* INTO ROW (Make main clip, §3.6): an overlay goes into the clip row at the cut nearest its start; the clips from there on
     move along by its length; it lands exactly on that cut. */
  S.planIntoRow = function (R, id) {
    const map = byIdMap(), o = map.get(id), u = R.units[id];
    if (!o || !u || R.isMain(id)) return refusePlan('gone');
    /* a member of a card between clips (a slot): DESIGN §3.6's slot form puts the card in the row with no ripple and no move.
       Make main clip's map rippled the card's other members and every later clip by +len and opened a gap (finding 12).
       Refused with Open in Full until the slot form is built. */
    if (u.host && String(u.host).indexOf('slot:') === 0) return refusePlan('slotIntoRow');
    if (!(o.type === 'video' || o.type === 'image' || o.type === 'shape' || (o.type === 'text' && !isCap(o)))) return refusePlan('cannotMain');
    if (o.audioOnly === true || (o.sm && o.sm.snd === true)) return refusePlan('cannotMain');
    /* …nor anything the read hears as sound only (queue 980, verify medium-tray): a sound effect or a recorded voice is a
       'video' layer with neither flag, so it passed both checks above, rippled the clips by its length and then read as a
       sound under the row, leaving a black gap there */
    if (u.kind === 'audio') return refusePlan('cannotMain');
    const j = S.insertIndexAt(R, +o.start || 0);
    if (j < R.main.length && R.main[j].seam && R.main[j].seam.kind === 'blend') return refusePlan('insertFade', { a: j, b: j + 1 });
    const seam = j === 0 ? (R.main[0] ? R.main[0].start : 0) : R.main[j - 1].end;
    const len = +o.duration || 0, dO = seam - (+o.start || 0);
    /* its sound twin travels with it (§4.6: a twin belongs to its clip's unit, never a follower). After a Lift off the twin
       reads as a follower of whatever slid under it, so the ripple would carry it len seconds away from its picture, or a
       karaoke twin refused as a slip (review finding 1). o is not a main entry, so twinsOf (R.followers) cannot find them. */
    const twins = FM.scene.layers.filter(t => S.isTwinOf(t, o, R.eps));
    const rd = riderPlan(R, map, tmShift(seam, len));
    const plan = newPlan('Put in the clip row');
    rd.attach(plan);
    const rp = ripple(plan, R, j, len, new Set([id].concat(twins.map(t => t.id))), seam + len, true);
    tailMove(plan, R, rp.end != null ? rp.end : seam + len, map);   // o last: its end, landed at seam with its own duration
    addLand(plan, id, seam);
    twins.forEach(t => { plan.moves.delete(t.id); addLand(plan, t.id, (+t.start || 0) + dO); });   // a land beats a move or a tail land
    plan.post.push(() => {
      S.setFlag(o, 'main', true); S.setFlag(o, 'stay', false); muteIfMode(o);
      twins.forEach(t => S.setFlag(t, 'stay', false));
      const anchor = S.rowAnchor(R, j, o.id);
      if (anchor) FM.moveLayers([o.id], anchor);   // main band: just above the clip before it (never a card's slot id)
    });
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = seam;
    plan.live = line('intoRow');
    plan.pulse = [id];
    return plan;
  };
  /* STAY PUT (a flag; nothing moves). Several at once (§8.5b "Stay put (all)") are ONE plan: one undo step, one collab
     transaction. A forEach of single edits made one step per item and dropped every tap past the runner's queue of four
     (review findings 8 / 24). Refused whole when any is gone or main (§3.2 rule 6); the selection is kept. */
  S.planStayMany = function (R, ids, on) {
    const map = byIdMap(), ls = ids.map(id => map.get(id));
    if (!ls.length || ls.some((l, k) => !l || R.isMain(ids[k]))) return refusePlan('gone');
    const plan = newPlan(on ? 'Stay put' : 'Follow clip'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    plan.post.push(() => ls.forEach(l => { S.setFlag(l, 'stay', !!on); if (!on) S.setFlag(l, 'tail', false); }));
    plan.live = on ? line('stays') : line('follows');
    return plan;
  };
  S.planStay = function (R, id, on) { return S.planStayMany(R, [id], on); };
  /* FORWARD / BACK for an overlay or text (z one step among the items it overlaps; it never crosses the clip row, §3.6.1). */
  S.planZ = function (R, id, dir) {
    const map = byIdMap(), l = map.get(id);
    if (!l || R.isMain(id)) return refusePlan('gone');
    const L = FM.scene.layers, i = L.indexOf(l), s = +l.start || 0, e = s + (+l.duration || 0);
    let k = i + (dir > 0 ? -1 : 1);
    while (k >= 0 && k < L.length && !(overlaps(L[k], s, e) && L[k].type !== 'camera')) k += (dir > 0 ? -1 : 1);
    if (k < 0 || k >= L.length || R.isMain(L[k].id)) return refusePlan(dir > 0 ? 'atTop' : 'atBottom');
    const plan = newPlan(dir > 0 ? 'Forward' : 'Back'); plan.arranges = false; plan.adopts = false; plan.touched.add(id);
    const target = L[k];
    plan.post.push(() => { if (dir > 0) FM.moveLayers([id], target.id); else { const nx = FM.scene.layers[FM.scene.layers.indexOf(target) + 1]; FM.moveLayers([id], nx ? nx.id : null); } });
    plan.live = line(dir > 0 ? 'forward' : 'backward');
    return plan;
  };
  /* CLOSE ALL GAPS (Simple's ⋯): every gap and overlap and every hairline a frame falls into, left to right, landed shut,
     one step. Blends, slots and covered gaps are left alone. */
  S.planCloseAll = function (R) {
    const map = byIdMap(), fps0 = fps();
    const plan = newPlan('Close all gaps');
    let prevEnd = null, acc = 0, closed = 0;
    const tmops = [];   // 2.4: the removals (a closed gap) and insertions (a fixed overlap) in ORIGINAL time, one map for every rider
    R.main.forEach((e, k) => {
      let d = acc, ns = e.start + acc;
      const sm = e.seam, hair = !!(sm && sm.kind === 'hairline');
      /* frame f is black when prevEnd ≤ f/fps < start: a CEIL test on the original edges (a floor test missed an edge that sits
         on a frame and counted one that does not), and a hairline this command moves is landed shut whatever it held, since
         its new place is off the grid (§3.1: landed whenever it moves; inv. 13; review finding 4) */
      const pEnd0 = k ? R.main[k - 1].end : 0;
      const frameIn = hair && Math.ceil(pEnd0 * fps0 - 1e-9) !== Math.ceil(e.start * fps0 - 1e-9);
      const movedHair = hair && acc !== 0 && prevEnd != null;
      const fix = sm && !sm.covered && (sm.kind === 'gap' || sm.kind === 'overlap' || frameIn || movedHair || (sm.kind === 'join' && Math.abs((k ? R.main[k - 1].end : e.start) - e.start) < 1e-9 && prevEnd != null));
      if (fix) {
        const target = prevEnd != null ? prevEnd : 0; if (sm.kind === 'gap' || sm.kind === 'overlap' || frameIn) closed++;
        const delta = target - ns;
        if (delta < -1e-9) tmops.push({ a: e.start + delta, b: e.start }); else if (delta > 1e-9) tmops.push({ a: e.start, ins: delta });
        acc += delta; d = acc; ns = target;
      }
      if (e.slot) { e.members.forEach(m => { if (d) addMove(plan, m, d); }); prevEnd = e.end + d; return; }
      if (fix) addLand(plan, e.id, ns); else if (d) addMove(plan, e.id, d);
      (R.followers[e.id] || []).forEach(f => { if (d) addMove(plan, f, d); });
      prevEnd = ns + (+map.get(e.id).duration || 0);
    });
    if (!closed) return refusePlan('noGaps');
    tailMove(plan, R, prevEnd, map);
    riderPlan(R, map, tmOps(tmops)).attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.live = line('gapsClosed', closed);
    return plan;
  };
  /* END WITH THE VIDEO (the black band, §5.4, D17 B): every PICTURE item that runs past the last clip is fitted to it —
     media through the tail trim, keys re-timed like the tail fit. A sound is named and left running (his D17 B). */
  S.overrun = function (R) {
    const out = { pictures: [], sounds: [], ends: [] };
    if (!R.main.some(e => !e.slot)) return out;
    FM.scene.layers.forEach(l => {
      if (l.type === 'camera') return;
      const s = +l.start || 0, e = s + (+l.duration || 0);
      if (e <= R.trackEnd + S.PAST) return;
      const u = R.units[l.id] || {};
      if (u.kind === 'audio' || l.audioOnly === true || (l.sm && l.sm.snd === true)) out.sounds.push(l);
      else if (s >= R.trackEnd - 1e-9) out.ends.push(l);
      /* a group Simple draws as one item (a block: a mask or an animated group) holds the video past the end by its own window even when its members
         do not: named here, so nothing makes black without a name (#1243 S37); a group that is only a wrapper is its members' business */
      else if (l.type !== 'group' || R.units[l.id]) out.pictures.push(l);
    });
    return out;
  };
  /* what has to be cut so an item ends at the end of the video: the item and, for a group, every member under it that passes it */
  function cutListAt(l, end) {
    const out = [];
    const walk = x => {
      const s = +x.start || 0, e = s + (+x.duration || 0);
      if (e > end + 1e-9 && s < end - 1e-9) out.push(x);
      if (x.type === 'group') FM.scene.layers.forEach(k => { if (k.parent === x.id) walk(k); });
    };
    walk(l);
    return out;
  }
  /* keepKeys (#1243 S37 review): a cut stays a cut. The keys of the part that is kept stay where they are, as they do when the same end is set by
     dragging the grip; End with the video's tail fit re-times them. */
  function fitLayerToEnd(l, end, keepKeys) {
    const s = +l.start || 0, D = +l.duration || 0;
    let D2 = end - s, tr = l.trimStart;
    if (l.type === 'video') { const r = FM.trimClipEdge(l, 'tail', D2 - D, srcDurOf(l)); D2 = r.duration; tr = r.trimStart; }
    D2 = Math.max(MINLEN(), D2);
    if (!keepKeys) S.mapLayerKeys(l, S.fitMap(s, D, D2));
    l.duration = D2; if (l.type === 'video') l.trimStart = tr;
    if (l.sm && l.sm.tail) l.sm.tailEnd = s + D2;
    if (l.sm && typeof l.sm.wholeEnd === 'number') l.sm.wholeEnd = s + D2;   // the span S.fitProjectLayers compares with: a stale one reads as set by hand
    return D2;
  }
  /* the plain (transparent) groups above what is being cut: their window has to follow their members, or the group alone holds the video open */
  function wrapperGroupsOf(cut, R) {
    const out = new Set(), map = byIdMap();
    cut.forEach(x => { let p = x.parent, n = 0; while (p && n++ < 64) { const q = map.get(p); if (!q) break; if (q.type === 'group' && !R.units[q.id]) out.add(q.id); p = q.parent; } });
    return out;
  }
  S.planEndWithVideo = function (R) {
    const o = S.overrun(R);
    if (!o.pictures.length) return refusePlan('nothingToFit');
    const plan = newPlan('End with the video'); plan.arranges = false; plan.adopts = false;
    const cut = [];
    o.pictures.forEach(l => cutListAt(l, R.trackEnd).forEach(x => { if (cut.indexOf(x) < 0) cut.push(x); }));
    cut.forEach(l => plan.touched.add(l.id));
    plan.refitGroups = wrapperGroupsOf(cut, R); plan.refitGroups.forEach(i => plan.touched.add(i));
    plan.writes.push(() => cut.forEach(l => fitLayerToEnd(l, R.trackEnd)));
    plan.live = line('fitted', o.pictures.filter(l => R.units[l.id]).length || o.pictures.length);   // an item on his timeline counts once, not its block and its member
    return plan;
  };
  /* CUT AT THE END (#1243 S37): the one item he tapped, in one step, trimmed to the end of the video. A song gets a one-second fade-out, so the
     cut is not a click; a group takes its members with it. An end card (starts at or after the end) has nothing to cut. */
  S.planCutAtEnd = function (R, id) {
    const l = byIdMap().get(id);
    if (!l || l.type === 'camera' || R.isMain(id) || !(R.trackEnd > 0) || R.trackEnd - (+l.start || 0) < MINLEN()) return refusePlan('nothingToFit');
    const cut = cutListAt(l, R.trackEnd);
    if (cut.indexOf(l) < 0) return refusePlan('nothingToFit');
    const plan = newPlan('Cut at the end'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    cut.forEach(x => plan.touched.add(x.id));
    plan.refitGroups = wrapperGroupsOf(cut, R); plan.refitGroups.forEach(i => plan.touched.add(i));
    /* a block's member that lies wholly past the end has no item of its own and would hold the video open with nothing to tap: it goes in the same step */
    if (l.type === 'group' && R.units[id]) { const past = x => FM.scene.layers.forEach(k => { if (k.parent === x.id) { if ((+k.start || 0) >= R.trackEnd - 1e-9) { plan.removes.add(k.id); plan.touched.add(k.id); } past(k); } }); past(l); }
    const u = R.units[id] || {}, sound = u.kind === 'audio' || l.audioOnly === true || (l.sm && l.sm.snd === true);
    plan.writes.push(() => cut.forEach(x => {
      const D2 = fitLayerToEnd(x, R.trackEnd, true);
      if (x === l && sound) { x.fadeOut = Math.max(+x.fadeOut || 0, Math.min(1, D2)); delete x.fadeOutTail; }   // a split's tail span would measure the fade past the cut (js/scene.js fadeMul)
    }));
    plan.live = line('cutEnd', S.itemWord(l, R));
    return plan;
  };
  /* ADD TEXT / OVERLAY (the project tools, §3.6 Add row): at the playhead, clamped to the TRACK end, in its band. The text
     opens for typing. Not arranging: it moves nothing that exists, so it works with a friend in. */
  /* TITLE LOOKS (#1243 S8, R (a) "Text: Add text · Title looks"; his S17 "they also have text templates"): a new title that arrives
     already dressed and moving — a type pairing (only the fonts Full's own list offers, text-edit.js FONTS) and one of the entrances every
     text already has (compositor.js textClocks: fade, fade-up, typewriter, pop, slide…). Grown-up faces, his 9 Nov "less childish".
     KNOWN DEVIATION from 1243-R (review L3-7, 11 Nov): R's decision 8 builds Title looks AFTER S36, sharing one table with S36's strip looks
     and opening FM.simpleText.start. They shipped ahead of S36 with this table of their own and Full's FM.textEdit.start (js/simple-text.js
     does not exist yet); S36 is to fold this table into its own. */
  S.TITLE_LOOKS = [
    { key: 'headline',  text: { fontFamily: 'Inter, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: false, width: 6, color: '#000000' } }, anim: { preset: 'fade-up', unit: 'word', durIn: 0.6, durOut: 0, stagger: 0.08 } },
    { key: 'loud',      text: { fontFamily: 'Impact, sans-serif', bold: false, italic: false, color: '#ffffff', letterSpacing: 1, stroke: { enabled: true, width: 8, color: '#000000' } }, anim: { preset: 'pop', unit: 'word', durIn: 0.5, durOut: 0, stagger: 0.1 } },
    { key: 'editorial', text: { fontFamily: 'Georgia, serif', bold: false, italic: true, color: '#f5f0e6', letterSpacing: 0, stroke: { enabled: false, width: 6, color: '#000000' } }, anim: { preset: 'fade', unit: 'char', durIn: 0.8, durOut: 0, stagger: 0.03 } },
    { key: 'typed',     text: { fontFamily: 'Courier New, monospace', bold: false, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: false, width: 6, color: '#000000' } }, anim: { preset: 'typewriter', unit: 'char', durIn: 0.6, durOut: 0, stagger: 0.05 } },
    { key: 'cinema',    text: { fontFamily: 'Palatino, serif', bold: false, italic: false, color: '#ffffff', letterSpacing: 12, stroke: { enabled: false, width: 6, color: '#000000' } }, anim: { preset: 'fade', unit: 'line', durIn: 1.2, durOut: 0, stagger: 0 } },
    { key: 'slidein',   text: { fontFamily: 'Helvetica, Arial, sans-serif', bold: true, italic: false, color: '#ffd23f', letterSpacing: 0, stroke: { enabled: false, width: 6, color: '#000000' } }, anim: { preset: 'slide', unit: 'word', durIn: 0.5, durOut: 0, stagger: 0.08 } }
  ];
  S.planAddText = function (R, look) {
    const plan = newPlan('Add text'); plan.arranges = false; plan.adopts = false;
    plan.pre.push(async () => {
      const P = FM.scene.project, c = S.clampToTrack(R, Math.max(0, FM.time || 0), FM.defaultLayerDuration());
      /* today's text defaults (js/app.js addTextLayer), placed by Simple: no commit, no editor opened mid-step */
      const t = FM.makeLayer('text', { name: 'Text', x: P.width / 2, y: P.height / 2, fontSize: FM.defaultTextSize(), start: c.start, duration: c.duration });
      /* #1243 S8: a Title look dresses it (its text fields and its entrance) before it is placed, so it is ONE step with the add */
      if (look) {
        Object.keys(look.text).forEach(f => { t[f] = f === 'stroke' ? Object.assign({}, look.text.stroke) : look.text[f]; });
        t.textAnim = Object.assign({}, t.textAnim || {}, look.anim);
      }
      t._smFit = 1;   // SU1 #8: its first ✓ fits it to the frame (text-edit.js fitNewTitle); '_' keeps it out of saves and history
      const anchor = S.bandAnchor('text', c.start, c.start + c.duration, null);
      S.insertAt(t, anchor ? FM.scene.layers.findIndex(l => l.id === anchor) : 0);
      plan.selectId = t.id; plan.typeInto = t.id;
    });
    plan.after = () => { if (plan.typeInto && FM.textEdit && FM.textEdit.start) FM.textEdit.start(plan.typeInto, { selectAll: true }); };
    plan.live = line('textAdded');
    return plan;
  };
  /* #1243 S17 (Text › Draw): the drawing Full's Sketching made (FM.addPathLayer: at the playhead, the default length, one step per stroke)
     is PLACED as Simple places a new overlay — clamped to the clips (S.clampToTrack) and moved into the overlay band — in a step of its
     own. The strokes stay Sketching's: undo takes back the placing, then the strokes one by one, as in Full. Never history muting: a session
     that ended any other way would leave every later edit without an undo. */
  S.planPlaceDrawing = function (R, id) {
    const l = id ? FM.layerById(FM.scene, id) : null;
    if (!l || l.type !== 'shape' || l.shape !== 'path') return refusePlan('drawingGone');
    const plan = newPlan('Draw'); plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(id);
    plan.writes.push(() => {
      if (R.trackEnd > 0) {
        const c = S.clampToTrack(R, +l.start || 0, +l.duration || 0);
        l.start = c.start;
        if (c.duration > 0 && c.duration < (+l.duration || 0)) l.duration = c.duration;
      }
      const s0 = +l.start || 0, e0 = s0 + (+l.duration || 0), anchor = S.bandAnchor('overlay', s0, e0, new Set([id]));
      if (anchor) FM.moveLayers([id], anchor);
      else {   // review L4-3 (11 Nov), planAddOverlay's own rule: nothing but words under it, so below every text and caption track it overlaps (§3.6.1)
        const L = FM.scene.layers, words = L.filter(x => x !== l && x.type === 'text' && overlaps(x, s0, e0));
        if (words.length) { const k = L.indexOf(words[words.length - 1]), nx = L.slice(k + 1).find(x => x !== l); FM.moveLayers([id], nx ? nx.id : null); }
      }
    });
    plan.selectId = id;
    plan.live = line('drawingAdded');
    return plan;
  };
  /* #1243 S8, Overlay › Your media: the library's photos and videos (never a song: FM.mediaLib.isAudio), newest first */
  S.libraryVisuals = function () {
    const L = FM.mediaLib;
    return (L && L.list) ? L.list().filter(e => e && e.mid && !(L.isAudio && L.isAudio(e))) : [];
  };
  S.planAddOverlay = function (R, picked) {
    const items = picked.clips;
    if (!items.length) return refuseAdd(picked);
    const plan = newPlan('Add overlay'); plan.arranges = false; plan.adopts = false;
    plan.pre.push(async () => {
      const keepRow = addRowMark();
      const t0 = Math.max(0, FM.time || 0), made = addRecs(items, t0, newPickB(), null);
      made.forEach(l => {
        const c = S.clampToTrack(R, +l.start || 0, +l.duration || 0);
        l.start = c.start;
        if (c.duration < l.duration) { if (l.type === 'video') { const r = FM.trimClipEdge(l, 'tail', c.duration - l.duration, srcDurOf(l)); l.duration = r.duration; l.trimStart = r.trimStart; } else l.duration = c.duration; }
        const s0 = +l.start || 0, e0 = s0 + (+l.duration || 0);
        const anchor = S.bandAnchor('overlay', s0, e0, new Set([l.id]));
        if (anchor) FM.moveLayers([l.id], anchor);
        else {   // nothing but words under it: below every text and caption track it overlaps (§3.6.1), not left on top of them
          const L = FM.scene.layers, words = L.filter(x => x !== l && x.type === 'text' && overlaps(x, s0, e0));
          if (words.length) { const k = L.indexOf(words[words.length - 1]), nx = L.slice(k + 1).find(x => x !== l); FM.moveLayers([l.id], nx ? nx.id : null); }
        }
      });
      keepRow();
      if (made.length) plan.mints = true;
      plan.selectId = made.length ? made[0].id : null;
    });
    plan.live = line('overlayAdded');
    sayFailed(plan, picked);
    return plan;
  };
  S.planAddMusic = function (R, picked) {
    const items = picked.sounds.concat(picked.clips.filter(c => c.rec.kind === 'video'));
    if (!items.length) return refuseAdd(picked);
    const plan = newPlan('Add music'); plan.arranges = false; plan.adopts = false;
    plan.pre.push(async () => {
      const keepRow = addRowMark();
      const made = addRecs(items, Math.max(0, FM.time || 0), newPickB(), null);
      made.forEach(l => {
        /* a PICTURE video picked as music: its sound only, as Full's Extract Audio makes it (audioOnly, opacity 0 — the only
           thing that stops the compositor drawing it) plus Simple's sound fact. Added as it was, it drew a full-frame picture
           in every gap and, at the bottom of an un-adopted project, became the whole clip row (review finding 15). */
        if (!(l.sm && l.sm.snd)) { l.audioOnly = true; l.transform.opacity = 0; S.setFlag(l, 'snd', true); l.muted = false; }
        S.setFlag(l, 'stay', true); FM.moveLayers([l.id], null);   // music: Stay put, whole (D17 B); sound sits at the end of the stack
      });
      keepRow();
      if (made.length) plan.mints = true;
      plan.selectId = made.length ? made[0].id : null;
    });
    plan.live = line('musicAdded');
    sayFailed(plan, picked);
    return plan;
  };

  /* READ, THEN RUN, with the switch held shut between (review finding 10): readPicked can take seconds (a decode, a 20 s metadata
     wait), and S.running is not set until S.edit starts, so the cog's switch went through and the Simple ripple, its adoption
     and its refusals (spoken into a hidden row) all landed in Full. S.edit sets S.running synchronously, so there is no gap. */
  function afterRead(files, run) {
    return (async () => {
      S.reading++;
      let picked;
      try { picked = await S.readPicked(files); } finally { S.reading--; }
      return run(picked);
    })();
  }
  /* ═══════════════════════ RELEASE 2.3: speed, sound and replacing (BUILD-PLAN-PHASE2-2.3.md) ═══════════════════════
     Speed, Volume, Fade, Replace, Reverse, Take sound out / Put sound back and Mute clip sound, each ONE plan through the same
     runner as 2.1's and 2.2's commands. Only Speed on a main clip and Replace with a shorter file arrange (they ripple); the rest
     are looks and sound, so they work with a friend in the session (D14 first half) and never move a clip. */
  const SPEED_LO = 0.25, SPEED_HI = 4, VOL_HI = 10;   // VOL_HI: Full's own ceiling (1000%); Simple's row offers 0–200% but never clamps a level Full set higher
  const flatSpan = l => (+l.duration || 0) * FM.speedAt(l, +l.start || 0);   // the footage the clip shows: what a re-time never changes
  /* The Speed panel's stops: 0.25× to the lower of 4× and the speed at which the clip (and each blend beside it) would be too short */
  S.speedRange = function (R, id) {
    const L = FM.layerById(FM.scene, id); if (!L || FM.isAnimated(L.speed)) return null;
    const span = flatSpan(L); let hi = Math.min(SPEED_HI, span / MINLEN());
    const i = mainIdx(R, id);
    if (i >= 0) {
      const c = R.main[i], n = R.main[i + 1];
      if (n && n.seam && n.seam.kind === 'blend') hi = Math.min(hi, span / (2 * n.seam.amt));
      if (i > 0 && c.seam && c.seam.kind === 'blend') hi = Math.min(hi, span / (2 * c.seam.amt));
    }
    return { lo: SPEED_LO, hi: Math.max(SPEED_LO, hi), span: span, now: FM.speedAt(L, +L.start || 0) };
  };
  /* what setClipSpeed will really write: the new length, clamped by the 0.1 s floor and by the source left (its own rule, exactly) */
  function speedLength(L, sp) {
    let nd = Math.max(0.1, flatSpan(L) / sp);
    if (L.type === 'video') { const sd = srcDurOf(L); if (isFinite(sd)) nd = Math.max(0.1, Math.min(nd, (sd - (+L.trimStart || 0)) / sp)); }
    return nd;
  }
  /* the cue-effect key lists animatedProps leaves out (a caption cue's own effects) ride a re-time too, about the clip's own start */
  function scaleCueKeys(l, k) {
    const base = new Set(FM.animatedProps(l));
    FM.timedLists(l).forEach(p => { if (!base.has(p)) p.kf.forEach(kk => { kk.t = (+l.start || 0) + (kk.t - (+l.start || 0)) * k; }); });
  }

  /* SPEED of a main clip (flat only): every footage frame stays, the length becomes span / sp, what starts on the clip moves with
     its place on it (and keeps its own length), the clips after close up or open out, the playhead stays on the same moment. */
  S.planSpeed = function (R, id, sp) {
    const map = byIdMap(), i = mainIdx(R, id);
    if (i < 0) return refusePlan('gone');
    const c = R.main[i], n = R.main[i + 1] || null, L = map.get(c.id), ml = MINLEN();
    if (L.type === 'group') return refusePlan('speedBlock');
    if (L.type !== 'video') return refusePlan('failed');   // a picture has no clock to change
    if (FM.isAnimated(L.speed)) return refusePlan('speedRamp');
    if (!(sp > 0) || !isFinite(sp)) return refusePlan('failed');
    const old = FM.speedAt(L, +L.start || 0), d0 = +L.duration || 0;
    if (Math.abs(sp - old) < 1e-9) return refusePlan('nothingChanged');
    const nd = speedLength(L, sp);
    if (nd < ml - SLACK || Math.abs(nd - flatSpan(L) / sp) > 1e-6) return refusePlan('speedShort');   // under the shortest clip, or the source would run out before the speed did
    if (n && n.seam && n.seam.kind === 'blend') {
      if (nd < 2 * n.seam.amt - SLACK) return refusePlan('fadesNext');
      if (blendOwner(c, n, map) === L) return refusePlan('fadeOwned', { a: S.itemWord(L, R), b: S.itemWord(map.get(n.id), R) });
    }
    if (i > 0 && c.seam && c.seam.kind === 'blend') {
      if (nd < 2 * c.seam.amt - SLACK) return refusePlan('fadesBefore');
      if (blendOwner(R.main[i - 1], c, map) === L) return refusePlan('fadeOwned', { a: S.itemWord(map.get(R.main[i - 1].id), R), b: S.itemWord(L, R) });
    }
    const fol = R.followers[c.id] || [];
    const k = nd / d0, dt = nd - d0;
    const rd = riderPlan(R, map, tmScale(c.start, d0, nd));
    const plan = newPlan('Change speed'); plan.touched.add(c.id);
    const twins = twinsOf(R, c, map), twinIds = new Set(twins.map(t => t.id));
    twins.forEach(t => plan.touched.add(t.id));
    plan.writes.push(() => { [L].concat(twins).forEach(x => { FM.setClipSpeed(x, sp); scaleCueKeys(x, k); }); });
    const newEnd = c.start + nd;
    fol.forEach(fid => {
      if (twinIds.has(fid)) return;
      const f = map.get(fid), u = R.units[fid]; if (!f) return;
      const x = (+f.start || 0) - c.start, mv = x * (k - 1);
      if (Math.abs(mv) > 1e-9) addMove(plan, fid, mv);
      if (isCaptionTrack(f)) plan.writes.push(() => {   // 2.4: a caption track lying on the clip rides its speed: window and cues scale about the clip's start (cue times are local, so they scale by k)
        f.duration = (+f.duration || 0) * k;
        f.captions = FM.captions.cues(f).map(cu => { const o = clone(cu); o.start *= k; o.end *= k; if (Array.isArray(o.effects) && FM.fxListAnimatedProps) FM.fxListAnimatedProps(o.effects).forEach(pp => pp.kf.forEach(kk => { kk.t = c.start + (kk.t - c.start) * k; })); return o; });
      });
      const fd = +f.duration || 0, fe = c.start + x * k + fd;
      if (u && u.kind === 'effect' && (+f.start || 0) + fd <= c.end + 1e-9 && fe > newEnd + 1e-9) {   // §4.3: an effect stays inside its clip
        plan.touched.add(fid); plan.writes.push(() => { f.duration = Math.max(ml, newEnd - (c.start + x * k)); });
      }
    });
    const rp = ripple(plan, R, i + 1, dt, new Set([c.id].concat(twins.map(t => t.id))), newEnd, false);
    tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    const t = FM.time || 0;                                                       // §3.6.2: the same moment of the clip stays under the line
    if (t >= c.start - 1e-9 && t < c.start + d0 - 1e-9) plan.time = c.start + (t - c.start) * k;
    else if (t >= c.start + d0 - 1e-9) plan.time = t + dt;
    plan.live = line('sped', S.itemWord(L, R), Math.round(sp * 100) / 100);
    plan.pulse = [c.id];
    return plan;
  };
  /* SPEED of anything else with a clock (an overlay video, a song): nothing follows it and nothing ripples, so it is a look. A
     sm.tail mark goes (its end is no longer the track end), the Stay put under it stays. */
  S.planSpeedItem = function (R, id, sp) {
    const map = byIdMap(), L = map.get(id), u = R.units[id];
    if (!L || !u || R.isMain(id)) return refusePlan('gone');
    if (L.type !== 'video') return refusePlan('failed');
    if (FM.isAnimated(L.speed)) return refusePlan('speedRamp');
    if (!(sp > 0) || !isFinite(sp)) return refusePlan('failed');
    const old = FM.speedAt(L, +L.start || 0);
    if (Math.abs(sp - old) < 1e-9) return refusePlan('nothingChanged');
    const nd = speedLength(L, sp);
    if (nd < MINLEN() - SLACK || Math.abs(nd - flatSpan(L) / sp) > 1e-6) return refusePlan('speedShort');
    const k = nd / (+L.duration || 1);
    const plan = newPlan('Change speed'); plan.arranges = false; plan.adopts = false; plan.touched.add(id);
    plan.writes.push(() => { FM.setClipSpeed(L, sp); scaleCueKeys(L, k); if (L.sm && L.sm.tail) S.setFlag(L, 'tail', false); });
    plan.live = line('sped', S.itemWord(L, R), Math.round(sp * 100) / 100);
    plan.keepSel = true;
    return plan;
  };
  /* USE ONE SPEED (a ramped clip → flat): keeps the LENGTH, so nothing moves and nothing is arranged; the speed is the footage over the length */
  S.planUseOneSpeed = function (R, id) {
    const map = byIdMap(), L = map.get(id);
    if (!L || L.type !== 'video') return refusePlan('gone');
    if (!FM.isAnimated(L.speed)) return refusePlan('nothingChanged');
    const fol = R.followers[id] || [];
    if (fol.some(f => R.units[f] && R.units[f].kind === 'captions')) return refusePlan('riders');   // cues would need φ (2.4)
    const span = FM.layerSourceAdvance(L, +L.duration || 0), d = +L.duration || 0;
    if (!(span > 0) || !(d > 0)) return refusePlan('failed');
    const twins = R.isMain(id) ? twinsOf(R, R.main[mainIdx(R, id)], map) : [];
    const plan = newPlan('Use one speed'); plan.arranges = false; plan.adopts = false; plan.touched.add(id);
    twins.forEach(t => plan.touched.add(t.id));
    plan.writes.push(() => { [L].concat(twins).forEach(x => { x.speed = span / d; }); });
    plan.live = line('oneSpeed');
    plan.keepSel = true;
    return plan;
  };

  /* VOLUME and FADE act on the sound twin when the clip has one (the original is muted, the twin carries the sound), else on the
     clip. A keyed level keeps its shape (FM.shiftProp: no key at the playhead, the count never changes). A volume above 0 on a muted
     clip is a wish to hear it, so it un-mutes (and drops the Mute clip sound mark, which only ever stood for "muted by that switch"). */
  /* release 8b review (R8b-1): …and on to the copy that plays in its place when there is one (Full's Reduce noise or Remove vocals
     mutes the sound and adds a companion with karaokeOf = its id). A song or a taken-out sound has no twin of its own, so before this
     Volume un-muted the original under the cleaned copy (the song twice) and Clear voice / Sound styles changed a muted sound. */
  function playingCopyOf(L) {
    const N = FM.noiseReduction, c = (N && N.twinOf && N.twinOf(L)) || (FM.karaokeTwinOf && FM.karaokeTwinOf(L)) || null;
    return c && c !== L ? c : null;
  }
  function soundTarget(R, id, map) {
    const L = map.get(id); if (!L) return null;
    let T = L;
    if (R.isMain(id)) { const t = twinsOf(R, R.main[mainIdx(R, id)], map)[0]; if (t) T = t; }
    return playingCopyOf(T) || T;
  }
  S.soundTargetId = function (R, id) { const t = soundTarget(R, id, byIdMap()); return t ? t.id : null; };
  S.planVolume = function (R, id, v) {
    const map = byIdMap(), L = soundTarget(R, id, map);
    if (!L || !(v >= 0) || !isFinite(v)) return refusePlan('gone');
    const t = FM.time || 0;
    const plan = newPlan('Change volume'); plan.arranges = false; plan.adopts = false; plan.touched.add(L.id); plan.keepSel = true;
    plan.writes.push(() => {
      FM.shiftProp(L, 'volume', v, t, { min: 0, max: VOL_HI });
      if (v > 0 && L.muted) { L.muted = false; S.setFlag(L, 'muteByMode', false); }
    });
    plan.after = () => { if (FM.reconcileAudio) FM.reconcileAudio(); };
    plan.live = line('volumeSet', Math.round(v * 100));
    return plan;
  };
  S.planFade = function (R, id, which, sec) {
    const map = byIdMap(), L = soundTarget(R, id, map);
    if (!L || (which !== 'in' && which !== 'out') || !(sec >= 0) || !isFinite(sec)) return refusePlan('gone');
    const s = Math.round(Math.min(sec, Math.max(0, (+L.duration || 0))) * 10) / 10, key = which === 'in' ? 'fadeIn' : 'fadeOut';
    if (Math.abs((+L[key] || 0) - s) < 1e-9) return refusePlan('nothingChanged');
    const plan = newPlan('Change fade'); plan.arranges = false; plan.adopts = false; plan.touched.add(L.id); plan.keepSel = true;
    plan.writes.push(() => { L[key] = s; });
    plan.after = () => { if (FM.reconcileFades) FM.reconcileFades(); };
    plan.live = line('fadeSet', which === 'in' ? 'in' : 'out', s);
    return plan;
  };

  /* REVERSE / UN-REVERSE (a video): the flag on the clip and each twin, nothing else moves (start, length, keys, followers keep their
     times, as Full's toggle does). The frame cache is never built in here (a decode can take seconds on a phone with history muted):
     after the commit the runner's `after` asks for it, and never for a twin (a twin needs only its audio). */
  S.planReverse = function (R, id) {
    const map = byIdMap(), L = map.get(id);
    if (!L) return refusePlan('gone');
    if (L.type !== 'video') return refusePlan('noReverse');
    const twins = R.isMain(id) ? twinsOf(R, R.main[mainIdx(R, id)], map) : [];
    const on = !L.reversed;
    const plan = newPlan(on ? 'Reverse' : 'Play forwards'); plan.arranges = false; plan.adopts = false; plan.touched.add(id); plan.keepSel = true;
    twins.forEach(t => plan.touched.add(t.id));
    plan.writes.push(() => { [L].concat(twins).forEach(x => { x.reversed = on; }); });
    plan.after = async () => {
      if (on && FM.ensureReverseCache) { try { await FM.ensureReverseCache(L); } catch (e) { S.say(line('reverseSlow')); } }
      else if (!on && FM.maybeClearCache) FM.maybeClearCache(L);
      if (FM.requestRender) FM.requestRender();
      if (FM.reconcileAudio) FM.reconcileAudio();
    };
    plan.live = line(on ? 'reversed' : 'forwards');
    return plan;
  };

  /* TAKE SOUND OUT / PUT SOUND BACK (§4.6). Take out: Full's own extractAudio inside a step of ours, so Full's function is untouched;
     the layer it made is found by the ids around the call (it returns nothing) and marked sm.twin by us. Put back: the twin goes
     and the clip is heard again, in one step. A clip that has no sound, or that is already muted, has nothing to take out. */
  const hasSound = L => L && L.type === 'video' && !L.audioOnly && !(L.sm && L.sm.snd === true) && !L.muted && (() => { const m = FM.media && FM.media.get(L.id); return !(m && m.hasAudio === false); })();
  S.canTakeSound = function (R, id) { const L = FM.layerById(FM.scene, id); return !!(L && R.isMain(id) && hasSound(L) && !twinsOf(R, R.main[mainIdx(R, id)], byIdMap()).length); };
  S.planTakeSound = function (R, id) {
    const map = byIdMap(), L = map.get(id);
    if (!L || !R.isMain(id)) return refusePlan('gone');
    if (twinsOf(R, R.main[mainIdx(R, id)], map).length) return refusePlan('alreadyOut');
    if (!hasSound(L)) return refusePlan('noSound');
    const plan = newPlan('Take sound out'); plan.arranges = false; plan.adopts = false; plan.touched.add(id); plan.keepSel = true; plan.mints = true;
    plan.pre.push(async () => {
      const before = new Set(FM.scene.layers.map(l => l.id));
      await FM.extractAudio(L);
      const dup = FM.scene.layers.find(l => !before.has(l.id));
      if (dup) { S.setFlag(dup, 'twin', true); S.setFlag(dup, 'snd', true); S.setFlag(L, 'muteByMode', false); }
    });
    plan.live = line('soundTaken');
    return plan;
  };
  S.planPutSoundBack = function (R, id) {
    const map = byIdMap(), L = map.get(id);
    if (!L || !R.isMain(id)) return refusePlan('gone');
    /* release 8b review (R8b-2): a Quieter background copy is not a taken-out sound (Quieter background itself puts it back); a taken-out
       sound's own cleaned copy goes with it, never left behind pointing at nothing */
    const N = FM.noiseReduction, isNr = t => !!(N && N.isTwin && N.isTwin(t));
    const twins = twinsOf(R, R.main[mainIdx(R, id)], map).filter(t => !isNr(t));
    if (!twins.length) return refusePlan('noTwin');
    const plan = newPlan('Put sound back'); plan.arranges = false; plan.adopts = false; plan.touched.add(id); plan.keepSel = true;
    twins.forEach(t => { plan.touched.add(t.id); plan.removes.add(t.id); const c = N && N.twinOf ? N.twinOf(t) : null; if (c) { plan.touched.add(c.id); plan.removes.add(c.id); } });
    plan.writes.push(() => { L.muted = false; S.setFlag(L, 'muteByMode', false); });
    plan.after = () => { if (FM.reconcileAudio) FM.reconcileAudio(); };
    plan.live = line('soundBack');
    return plan;
  };

  /* ═══ #1243 R RELEASE 8: OPACITY, TRANSFORM AND MUTE, the tray's own sub-rows (R decision 5; his S33 words: "opacity, motion blur, and
     then they've got another section which is like transform, which has like mirror, rotate"; his S28 words on Volume: "actually polish
     those things"). Each control is ONE command and one undo step, a slider commits on release, and nothing moves in time (a look).
     They write through the shift writers (FM.shiftTransform, FM.shiftProp): a keyed value keeps its keys and its shape, no key lands at
     the playhead. Flip uses the layer's own flipH / flipV, the fields Full's Flip already writes. Free move and rotate stay finger
     gestures on the canvas; anchor, axis and tilt are Fine-tune, after F6. ═══ */
  /* what can take them: a picture (a video with one, a photo, a shape, a sticker) or a text; never a sound, a caption track, a group, a
     camera or an effect segment (whose opacity is its Strength) */
  S.canTransform = function (L) {
    if (!L || !L.transform || L.type === 'audio' || L.type === 'group' || L.type === 'camera' || L.type === 'adjustment' || L.type === 'null') return false;
    if (L.audioOnly === true || (L.sm && (L.sm.snd === true || L.sm.twin === true))) return false;
    return !(L.type === 'text' && Array.isArray(L.captions));
  };
  /* the size it was added at: a clip or a photo fitted into the frame (js/app.js addMediaLayer), anything else 1 — Size reads as a
     percent of it, and Reset goes back to it */
  S.baseScale = function (L) {
    const P = FM.scene.project || {}, m = FM.media && FM.media.get ? FM.media.get(L.id) : null;
    const w = +L.srcW || (m && +m.width) || 0, h = +L.srcH || (m && +m.height) || 0;
    if ((L.type === 'video' || L.type === 'image') && w > 0 && h > 0 && P.width > 0 && P.height > 0) { const f = Math.min(P.width / w, P.height / h); if (isFinite(f) && f > 0) return f; }
    return 1;
  };
  function tfPlan(name, R, id) {
    const map = byIdMap(), L = map.get(id);
    if (!L) return { refuse: refusePlan('gone') };
    if (!S.canTransform(L)) return { refuse: refusePlan('noTransform') };
    const plan = newPlan(name); plan.arranges = false; plan.adopts = false; plan.touched.add(id); plan.keepSel = true;
    plan.after = () => { if (FM.requestRender) FM.requestRender(); if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update(); };
    return { L: L, plan: plan };
  }
  S.planOpacity = function (R, id, v) {
    if (!(v >= 0) || !isFinite(v)) return refusePlan('gone');
    const p = tfPlan('Change opacity', R, id); if (p.refuse) return p.refuse;
    const L = p.L, t = FM.time || 0, want = Math.max(0, Math.min(1, v)), now = FM.evalProp(L.transform.opacity == null ? 1 : L.transform.opacity, t);
    if (Math.abs(now - want) < 0.004) return refusePlan('nothingChanged');
    p.plan.writes.push(() => { if (L.transform.opacity == null) L.transform.opacity = 1; FM.shiftProp(L.transform, 'opacity', want, t, { min: 0, max: 1 }); });
    p.plan.live = line('opacitySet', Math.round(want * 100));
    return p.plan;
  };
  /* op: 'flipH' (Mirror) · 'flipV' (Flip) · 'turn' (a quarter turn clockwise) · 'size' (val: the scale) · 'centre' · 'reset' (no flip, no
     turn, the size it was added at, centred) */
  S.planTransform = function (R, id, op, val) {
    const p = tfPlan('Transform', R, id); if (p.refuse) return p.refuse;
    const L = p.L, T = L.transform, t = FM.time || 0, P = FM.scene.project || {}, ev = k => FM.evalProp(T[k] == null ? (k === 'scale' ? 1 : 0) : T[k], t);
    let cx = (+P.width || 0) / 2, cy = (+P.height || 0) / 2;
    const base = S.baseScale(L), plan = p.plan;
    const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);
    /* review R8-2: a layer with a parent keeps x and y in its PARENT's space (compositor.js applyParentChain), so the picture's middle is
       mapped into that space through the renderer's own chain (FM.parentChainMatrix, parent space → picture), as the canvas drag does; a
       parent squashed onto a line has no inverse, and so no middle to put it in */
    if (L.parent && (op === 'centre' || op === 'reset')) {
      const M = FM.parentChainMatrix ? FM.parentChainMatrix(L, t, FM.scene) : null;
      if (M) {
        const det = M.a * M.d - M.b * M.c;
        if (!(Math.abs(det) > 1e-12)) return refusePlan('noCentre');
        const dx = cx - M.e, dy = cy - M.f;
        cx = (M.d * dx - M.c * dy) / det; cy = (-M.b * dx + M.a * dy) / det;
      }
    }
    if (op === 'flipH' || op === 'flipV') {
      const k = op, on = !L[k];
      plan.writes.push(() => { if (L.type === 'group' && FM.settleGroupPivot) FM.settleGroupPivot(L, FM.scene, t); L[k] = on; });
      plan.live = line(op === 'flipH' ? (on ? 'mirrored' : 'mirrorOff') : (on ? 'flippedV' : 'flipVOff'));
    } else if (op === 'turn') {
      const r0 = ev('rotation'), keyed = FM.isAnimated(T.rotation), r1 = keyed ? r0 + 90 : (((r0 + 90) % 360) + 360) % 360;
      plan.writes.push(() => { FM.shiftTransform(L, 'rotation', r1, t); });
      plan.live = line('turned', Math.round((((r1 % 360) + 360) % 360)));
    } else if (op === 'size') {
      const s = +val;
      if (!(s > 0) || !isFinite(s)) return refusePlan('gone');
      if (near(ev('scale'), s, 1e-4)) return refusePlan('nothingChanged');
      plan.writes.push(() => { FM.shiftTransform(L, 'scale', s, t); });
      plan.live = line('sizeSet', Math.round(s / base * 100));
    } else if (op === 'centre') {
      if (near(ev('x'), cx, 0.01) && near(ev('y'), cy, 0.01)) return refusePlan('nothingChanged');
      plan.writes.push(() => { FM.shiftTransform(L, 'x', cx, t); FM.shiftTransform(L, 'y', cy, t); });
      plan.live = line('centred');
    } else if (op === 'reset') {
      if (!L.flipH && !L.flipV && near(ev('rotation'), 0) && near(ev('scale'), base, 1e-4) && near(ev('x'), cx, 0.01) && near(ev('y'), cy, 0.01)) return refusePlan('nothingChanged');
      plan.writes.push(() => {
        if (L.flipH) L.flipH = false;
        if (L.flipV) L.flipV = false;
        FM.shiftTransform(L, 'rotation', 0, t); FM.shiftTransform(L, 'scale', base, t);
        FM.shiftTransform(L, 'x', cx, t); FM.shiftTransform(L, 'y', cy, t);
      });
      plan.live = line('tfReset');
    } else return refusePlan('gone');
    return plan;
  };
  /* Volume's Mute (R (a) "Volume: ‹ · 0–200 % · Mute"): the sound the Volume row works on (the twin when there is one), muted or heard
     again. A mute by hand is never the Mute clip sound switch's, so that mark goes. */
  S.planMute = function (R, id, on) {
    const map = byIdMap(), L = soundTarget(R, id, map);
    if (!L) return refusePlan('gone');
    if (!!L.muted === !!on) return refusePlan('nothingChanged');
    const plan = newPlan(on ? 'Mute' : 'Sound on'); plan.arranges = false; plan.adopts = false; plan.touched.add(L.id); plan.keepSel = true;
    plan.writes.push(() => { L.muted = !!on; S.setFlag(L, 'muteByMode', false); });
    plan.after = () => { if (FM.reconcileAudio) FM.reconcileAudio(); };
    plan.live = line(on ? 'mutedOne' : 'unmutedOne');
    return plan;
  };
  Object.assign(S.cmd, {
    opacity(id, v) { return S.edit('Change opacity', R => S.planOpacity(R, id, v)); },
    transform(id, op, val) { return S.edit('Transform', R => S.planTransform(R, id, op, val)); },
    mute(id, on) { return S.edit(on ? 'Mute' : 'Sound on', R => S.planMute(R, id, on)); }
  });

  /* ═══ #1243 R RELEASE 8b: THE REST OF S33's FIRST WAVE (1243-R (c) row 8b; 1243-F S33 change 2 "doors to features we already have…
     Each is a Simple command or row, with one undo step"). His words: "a second section where it's got stuff like makeup, like retouch…
     opacity, motion blur… another section which is more like an audio section where they've got extract audio, isolate voice, which we
     have, I'm pretty sure, reduce noise, audio effects, enhance voice". NO NEW ENGINE: each door drives what Full already has.
       · Motion blur (his "motion blur") and Smooth skin (his "retouch"): Full's own effects (js/compositor.js motionflow / objectblur, and
         softskin) put on the item exactly as Simple's Add effect puts one (planItemEffect: one registry instance, sm 1, at the end of the
         item's stack), or taken off. On a video the footage's own movement is what blurs (Motion Blur (Footage)); on anything else it is the
         item's movement (Motion Blur (Object)) — a still has no movement inside it.
       · Sound styles (his "audio effects") and Clear voice (his "enhance voice"): stacks of Full's audio effects (js/audio-fx.js) on the
         sound the item plays (soundTarget: a clip's taken-out sound when it has one). A sound style is one of Full's Voices
         (FM.audioVoices, the Voice category); Clear voice is F S33's chain without its first and last links (high-pass, a presence EQ,
         Compressor, De-esser): Reduce noise is Quieter background's own button, and Loudness Match measures the file first and shows what
         it did only in Full's panel. NOTHING marks what Simple put on: a stack is found again by what it IS (the same effects in a row,
         each value the same), so a project saved, undone, synced or edited in Full reads the same, and no stored field is added.
       · Quieter background (his "reduce noise"): Full's own Reduce noise (js/noise-reduction.js FM.noiseReduction.toggle, its own one
         undo step: a cleaned copy rides the sound, pressed again it puts the original back). ═══ */
  const FX_TOGGLES = {
    motionBlur: { types: ['motionflow', 'objectblur'], pick: L => (L.type === 'video' && !L.audioOnly ? 'motionflow' : 'objectblur'), name: 'Motion blur', on: 'motionBlurOn', off: 'motionBlurOff' },
    smoothSkin: { types: ['softskin'], pick: () => 'softskin', name: 'Smooth skin', on: 'smoothSkinOn', off: 'smoothSkinOff' }
  };
  /* whether this item can take it (a picture: S.canTransform, and the registry's own word for this layer) and whether it has one on now */
  S.fxToggleOk = function (L, which) {
    const d = FX_TOGGLES[which], X = FM.fxRegistry;
    return !!(d && L && S.canTransform(L) && X && X.supportsLayer && X.supportsLayer(d.pick(L), L));
  };
  S.fxToggleOn = function (L, which) {
    const d = FX_TOGGLES[which];
    return !!(d && L && Array.isArray(L.effects) && L.effects.some(f => f && d.types.indexOf(f.type) >= 0 && f.enabled !== false));
  };
  S.planFxToggle = function (R, id, which, on) {
    const d = FX_TOGGLES[which], L = byIdMap().get(id);
    if (!L || !d) return refusePlan('gone');
    if (!S.fxToggleOk(L, which)) return refusePlan('itemFxUnsuited');
    if (!!on === S.fxToggleOn(L, which)) return refusePlan('nothingChanged');
    let inst = null;
    if (on) { try { inst = FM.fxRegistry.makeInstance(d.pick(L)); } catch (e) { inst = null; } if (!inst) return refusePlan('itemFxUnsuited'); inst.sm = 1; }
    const plan = newPlan(on ? d.name : d.name + ' off'); plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(id);
    plan.writes.push(() => {
      if (on) { if (!Array.isArray(L.effects)) L.effects = []; L.effects.push(inst); return; }
      for (let i = L.effects.length - 1; i >= 0; i--) if (L.effects[i] && d.types.indexOf(L.effects[i].type) >= 0) L.effects.splice(i, 1);   // off: every one of them, on or resting
    });
    plan.after = () => { if (FM.requestRender) FM.requestRender(); };
    plan.live = line(on ? d.on : d.off);
    return plan;
  };
  /* THE SOUND'S EFFECTS. The sound the item plays, when it can carry audio effects (a video layer: a clip, a song, a taken-out sound) and
     its file is not known to be silent; null for a picture, a title or a clip with no sound track. */
  S.soundFxTarget = function (R, id) {
    const L = soundTarget(R, id, byIdMap()), A = FM.audioFxRegistry;
    if (!L || !A || !A.supportsLayer || !A.supportsLayer('eq3', L)) return null;
    const m = FM.media && FM.media.get ? FM.media.get(L.id) : null;
    return (m && m.hasAudio === false) ? null : L;
  };
  /* Clear voice (1243-F S33 "Enhance voice … LOCAL as a chain"): rumble out under 90 Hz, a little less boom and more presence, the loud and
     quiet words brought together, the harsh s sounds turned down. Values reasoned, not yet heard by him: a tweak here, never a rebuild. */
  const CLEAR_VOICE = [
    { type: 'highpass', params: { freq: 90, q: 0.7 } },
    { type: 'eq3', params: { low: -2, mid: 3, midFreq: 3000, midWidth: 1.5, high: 2 } },
    { type: 'compressor', params: { threshold: -24, ratio: 3, attack: 0.01, release: 0.2, knee: 10 } },
    { type: 'deesser', params: {} }
  ];
  /* fresh instances of a stack: Full's makeInstance, then the stack's values written the way Full writes a preset (clamped, snapped) */
  function afxStack(stack) {
    const A = FM.audioFxRegistry, out = [];
    for (let i = 0; i < stack.length; i++) {
      const inst = A && A.makeInstance ? A.makeInstance(stack[i].type) : null;
      if (!inst) return null;
      if (FM.audioFxPresets && FM.audioFxPresets.apply) FM.audioFxPresets.apply(inst, { params: stack[i].params });
      out.push(inst);
    }
    return out;
  }
  /* the styles, his own first (the Voice category's order, audio-fx-browser.js voiceOrder), each with its instances */
  S.soundStyles = function () {
    const V = FM.audioVoices;
    if (!V || !V.all) return [];
    return (V.mine ? V.mine() : []).concat(V.all()).map(v => ({ key: v.id, name: v.name, desc: v.desc || '', inst: V.instances(v.id) || [] })).filter(s => s.inst.length);
  };
  /* one effect is a stack's member when it is ON, of the member's type, with every one of its controls at the member's plain value */
  function sameFx(f, g) {
    if (!f || !g || f.type !== g.type || f.enabled === false || !f.params) return false;
    return FM.audioFxRegistry.paramsOf(g.type).every(p => { const a = f.params[p.key], b = g.params[p.key]; return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6; });
  }
  /* where the stacks sit in a sound's list: [{at, n, key}], never overlapping, the longest stack that fits at each place */
  function runsOf(list, stacks) {
    const out = [];
    let i = 0;
    while (i < list.length) {
      let best = null;
      stacks.forEach(s => { if (s.inst.length && i + s.inst.length <= list.length && (!best || s.inst.length > best.inst.length) && s.inst.every((g, k) => sameFx(list[i + k], g))) best = s; });
      if (best) { out.push({ at: i, n: best.inst.length, key: best.key }); i += best.inst.length; } else i++;
    }
    return out;
  }
  const afxList = L => (L && Array.isArray(L.audioFx)) ? L.audioFx : [];
  const clearStacks = () => { const inst = afxStack(CLEAR_VOICE); return inst ? [{ key: 'clear', inst: inst }] : []; };
  S.soundStyleOf = function (L) { const r = runsOf(afxList(L), S.soundStyles()); return r.length ? r[0].key : null; };
  S.clearVoiceOn = function (L) { return runsOf(afxList(L), clearStacks()).length > 0; };
  function afxPlan(name, R, id) {
    const L = S.soundFxTarget(R, id);
    if (!L) return { refuse: refusePlan(byIdMap().get(id) ? 'noSoundFx' : 'gone') };
    const plan = newPlan(name); plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(L.id);
    plan.after = () => { if (FM.reconcileAudio) FM.reconcileAudio(); };
    return { L: L, plan: plan };
  }
  const afxRoom = () => (FM.audioVoices && FM.audioVoices.max) || 16;   // storage.js AFX_MAX: the sanitiser keeps the first 16
  function dropRuns(L, runs) { for (let r = runs.length - 1; r >= 0; r--) L.audioFx.splice(runs[r].at, runs[r].n); }
  S.planClearVoice = function (R, id, on) {
    const p = afxPlan(on ? 'Clear voice' : 'Clear voice off', R, id); if (p.refuse) return p.refuse;
    const L = p.L, list = afxList(L), runs = runsOf(list, clearStacks());
    if (!!on === runs.length > 0) return refusePlan('nothingChanged');
    if (on) {
      const add = afxStack(CLEAR_VOICE);
      if (!add) return refusePlan('noSoundFx');
      if (list.length + add.length > afxRoom()) return refusePlan('soundFxFull');
      p.plan.writes.push(() => { if (!Array.isArray(L.audioFx)) L.audioFx = []; add.forEach(f => L.audioFx.push(f)); });
    } else p.plan.writes.push(() => dropRuns(L, runs));
    p.plan.live = line(on ? 'clearVoiceOn' : 'clearVoiceOff');
    return p.plan;
  };
  /* key: a style's id, or null for None. A new style takes the place of the one on now (every style found is taken off), at the end of
     the list; anything else on the sound (his own effects, Clear voice) stays where it is */
  S.planSoundStyle = function (R, id, key) {
    const p = afxPlan(key ? 'Sound style' : 'No sound style', R, id); if (p.refuse) return p.refuse;
    const L = p.L, list = afxList(L), styles = S.soundStyles(), runs = runsOf(list, styles);
    if (key ? (runs.length === 1 && runs[0].key === key) : !runs.length) return refusePlan('nothingChanged');
    const st = key ? styles.filter(s => s.key === key)[0] : null;
    if (key && !st) return refusePlan('gone');
    const add = st ? st.inst : [], left = list.length - runs.reduce((a, r) => a + r.n, 0);
    if (left + add.length > afxRoom()) return refusePlan('soundFxFull');
    p.plan.writes.push(() => { if (!Array.isArray(L.audioFx)) L.audioFx = []; dropRuns(L, runs); add.forEach(f => L.audioFx.push(f)); });
    p.plan.live = st ? line('soundStyleSet', st.name) : line('soundStyleOff');
    return p.plan;
  };
  /* Quieter background's state for an item: the sound it would clean, and whether it is cleaned now ('on' — or this IS the cleaned copy)
     or cannot be (Remove vocals is on it: a sound has one of the two) */
  S.quieterState = function (R, id) {
    const L = S.soundFxTarget(R, id), N = FM.noiseReduction;
    if (!L || !N || !N.state || !N.toggle) return null;
    const st = N.state(L);
    return { L: L, on: st === 'on' || st === 'twin', blocked: st === 'blocked' };
  };
  /* review R8b-3: Full's Reduce noise copied the original's volume, fades and audio effects onto the cleaned copy, and every sound tool
     works on that copy while it plays (soundTarget); Full's restore deletes it and copies nothing back. So, just before it: the copy's
     mix goes back onto the original, and its mute becomes the mute the original gets back. Only what differs is written. */
  function keepCopyEdits(N, L) {
    const cp = N.isTwin && N.isTwin(L) ? L : (N.twinOf ? N.twinOf(L) : null), src = cp && N.sourceOf ? N.sourceOf(cp) : null;
    if (!cp || !src || src === cp) return;
    const js = v => JSON.stringify(v === undefined ? null : v, FM.jsonReplacer), cl = v => (v && typeof v === 'object') ? JSON.parse(js(v)) : v;
    const vol = cp.volume == null ? 1 : cp.volume;
    if (js(src.volume == null ? 1 : src.volume) !== js(vol)) src.volume = cl(vol);
    ['fadeIn', 'fadeOut'].forEach(k => { if ((+src[k] || 0) !== (+cp[k] || 0)) src[k] = +cp[k] || 0; });
    const fx = Array.isArray(cp.audioFx) ? cp.audioFx : [];
    if (js(Array.isArray(src.audioFx) ? src.audioFx : []) !== js(fx)) src.audioFx = cl(fx);
    cp.twinSourceWasMuted = !!cp.muted;
  }
  Object.assign(S.cmd, {
    fxToggle(id, which, on) { const d = FX_TOGGLES[which]; return S.edit(d ? (on ? d.name : d.name + ' off') : 'Effect', R => S.planFxToggle(R, id, which, on)); },
    clearVoice(id, on) { return S.edit(on ? 'Clear voice' : 'Clear voice off', R => S.planClearVoice(R, id, on)); },
    soundStyle(id, key) { return S.edit(key ? 'Sound style' : 'No sound style', R => S.planSoundStyle(R, id, key)); },
    /* Full's Reduce noise is its own step (it holds the history around the copy it adds, js/noise-reduction.js apply / restore) and can
       take seconds with its own "tap to stop" line, so it runs beside the runner, never inside it; it waits for a running edit. What it
       says when done is Simple's own line ("Restore original audio" is Full's button; here the same tool puts it back). */
    async quieter(id, opts) {
      const ro = S.roReason(); if (ro) return refuse(ro);
      if (S.running) { S.say(line('wait')); return false; }
      const R = S.classify(FM.scene), q = S.quieterState(R, id), N = FM.noiseReduction;
      if (!q) return refuse(FM.layerById(FM.scene, id) ? 'noSoundFx' : 'gone');
      if (q.blocked) return refuse('quieterBlocked');
      /* review R8b-4: the runner's own checks (a newer project, a locked item with its Do it anyway, a friend holding it), on the item, the
         sound it cleans and that sound's original */
      if (S.newerSchema()) return refuse('newer', {}, R);
      const map = byIdMap(), ids = [id, q.L.id, q.L.karaokeOf].filter((x, i, a) => x && a.indexOf(x) === i && map.get(x));
      const lk = ids.filter(x => unitLayers(x, map).some(l => l.locked));
      if (lk.length && !(opts && opts.unlock)) return refuse('locked', { ids: lk, retry: () => S.cmd.quieter(id, { unlock: true }) }, R);
      const bk = S.blockers({ touched: new Set(ids) }); if (bk) return refuse('busy', bk, R);
      /* review R8b-7: the same sound still being cleaned is "this sound", not "another" */
      const jb = !q.on && N.job ? N.job() : null;
      if (jb) return refuse(jb.layerId === q.L.id ? 'quieterBusyHere' : 'quieterBusy');
      /* review R8b-3: what he changed on the cleaned copy while it played (Volume, Mute, Fade, Clear voice, a Sound style) goes back onto the
         original before Full's restore deletes the copy, inside restore's own one step (nothing commits in between) */
      if (q.on) keepCopyEdits(N, q.L);
      let ok = false;
      try { ok = await N.toggle(q.L, q.on ? undefined : (N.settingsFor ? N.settingsFor(q.L) : undefined)); } catch (e) { ok = false; }
      if (ok) {
        /* review R8b-6: Full's warning that no voice (or no pause) was found is said in Simple's words, where he sees it; only the plain
           result is a live line */
        const tEl = document.getElementById('toast'), said = (!q.on && tEl) ? String(tEl.textContent || '') : '';   // Full's apply ends on its result line
        if (FM.hideToast) FM.hideToast();
        const warn = /^No voice found/.test(said) ? 'quieterNoVoice' : /^No clear pauses/.test(said) ? 'quieterNoPauses' : '';
        if (warn) S.say(line(warn), { ms: 8000, wrap: true });
        else S.say(line(q.on ? 'quieterOff' : 'quieterOn'), { live: true });
      }
      return !!ok;
    }
  });

  /* MUTE CLIP SOUND (the clip row's 🔈): the mode lives on the document (project.sm.muteClips, it syncs: the mute is part of the
     video). On: every main video not already muted is muted and marked sm.muteByMode (one he muted himself gets no mark). Off: only
     the marked ones are un-muted, never one with a sound twin or a karaoke companion (that would play the sound twice), and a
     mark whose clip is no longer muted is just dropped, so a manual choice is never overwritten. */
  S.muteMode = function () { const P = FM.scene && FM.scene.project; return !!(P && P.sm && P.sm.muteClips === true); };
  function muteIfMode(l) { if (S.muteMode() && l && l.type === 'video' && !l.audioOnly && !(l.sm && l.sm.snd === true) && !l.muted) { l.muted = true; S.setFlag(l, 'muteByMode', true); } }
  S.planMuteClips = function (R, on) {
    const map = byIdMap(), clips = R.main.filter(e => !e.slot).map(e => map.get(e.id)).filter(Boolean);
    if (!clips.length) return refusePlan('noClipHere');
    const P = FM.scene.project;
    if (!!on === S.muteMode()) return refusePlan('nothingChanged');
    const plan = newPlan(on ? 'Mute clip sound' : 'Clip sound back on'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    clips.forEach(l => plan.touched.add(l.id));
    plan.writes.push(() => {
      if (on) {
        clips.forEach(l => { if (l.type === 'video' && !l.audioOnly && !l.muted) { l.muted = true; S.setFlag(l, 'muteByMode', true); } });
        if (!P.sm || typeof P.sm !== 'object' || Array.isArray(P.sm)) P.sm = {};
        P.sm.muteClips = true;
      } else {
        clips.forEach(l => {
          if (!(l.sm && l.sm.muteByMode)) return;
          const hasTwin = twinsOf(R, R.main[mainIdx(R, l.id)], map).length > 0 || FM.scene.layers.some(t => t.karaokeOf === l.id);
          S.setFlag(l, 'muteByMode', false);
          if (l.muted && !hasTwin) l.muted = false;
        });
        if (P.sm) { delete P.sm.muteClips; if (!Object.keys(P.sm).length) delete P.sm; }
      }
    });
    plan.after = () => { if (FM.reconcileAudio) FM.reconcileAudio(); };
    plan.live = line(on ? 'clipsMuted' : 'clipsHeard');
    return plan;
  };

  /* LINK (#1243 S34 A, his words: "turn linking stuff on and off… just one simple button to like link stuff"): one switch for the whole
     project, on the document as project.sm.unlinked (it syncs, like muteClips; absent = linked, so every older project is unchanged).
     Off: S.classify gives nothing a host (spine.js), so moving or trimming a clip moves nothing else. Nothing moves when it flips: it
     only decides what the NEXT edit carries along. One undo step. */
  S.linkMode = function () { const P = FM.scene && FM.scene.project; return !(P && P.sm && P.sm.unlinked === true); };
  S.planLink = function (R, on) {
    const P = FM.scene.project;
    if (!!on === S.linkMode()) return refusePlan('nothingChanged');
    const plan = newPlan(on ? 'Link on' : 'Link off'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    plan.writes.push(() => {
      if (!on) {
        if (!P.sm || typeof P.sm !== 'object' || Array.isArray(P.sm)) P.sm = {};
        P.sm.unlinked = true;
      } else if (P.sm) { delete P.sm.unlinked; if (!Object.keys(P.sm).length) delete P.sm; }
    });
    plan.live = line(on ? 'linksOn' : 'linksOff');
    return plan;
  };

  /* CAPTION LOOKS (#1243 S8, R (a) "Captions › Caption looks"; plan B S8 step 3: "6-8 tiles… One tap is one step… writes only what the
     caption renderer already draws"). A look is a caption track's text fields (the ones js/scene.js makeLayer gives every text) and, for
     the word-by-word looks, ONE Word Highlight (compositor.js 'wordhighlight', Timing Spoken: each word lights while it is said, from the
     cue's timing) — the renderer already draws it, so plan B's "word-by-word needs a renderer change" no longer holds. A look replaces the
     Word Highlight a look put there (sm === 1); every other effect on the track, a Word Highlight made in Full included, is left alone. Grown-up faces, his 9 Nov "less childish". */
  S.CAPTION_LOOKS = [
    { key: 'clean',     text: { fontFamily: 'Inter, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: true, width: 5, color: '#000000' } }, hl: null },
    { key: 'bold',      text: { fontFamily: 'Impact, sans-serif', bold: false, italic: false, color: '#ffffff', letterSpacing: 1, stroke: { enabled: true, width: 10, color: '#000000' } }, hl: null },
    { key: 'spoken',    text: { fontFamily: 'Inter, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: true, width: 6, color: '#000000' } }, hl: { unit: 0, style: 0, color: '#ffd23f' } },
    { key: 'wordbox',   text: { fontFamily: 'Inter, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: false, width: 6, color: '#000000' } }, hl: { unit: 0, style: 1, boxcolor: '#7c3aed', padding: 12, radius: 14 } },
    { key: 'plate',     text: { fontFamily: 'Helvetica, Arial, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: false, width: 6, color: '#000000' } }, hl: { unit: 2, style: 1, boxcolor: '#111111', padding: 16, radius: 10 } },
    { key: 'underline', text: { fontFamily: 'Inter, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: true, width: 5, color: '#000000' } }, hl: { unit: 0, style: 2, color: '#ffd23f', padding: 6 } },
    { key: 'pop',       text: { fontFamily: 'Inter, sans-serif', bold: true, italic: false, color: '#ffffff', letterSpacing: 0, stroke: { enabled: true, width: 7, color: '#000000' } }, hl: { unit: 0, style: 3, color: '#ffffff', grow: 125 } },
    { key: 'serif',     text: { fontFamily: 'Georgia, serif', bold: false, italic: true, color: '#f5f0e6', letterSpacing: 0, stroke: { enabled: true, width: 3, color: '#000000' } }, hl: null }
  ];
  /* which look a track wears now, or '' (its fields and its Word Highlight match one exactly): the tile that shows pressed */
  /* review L3-4 (11 Nov): A LOOK OWNS ONLY ITS OWN Word Highlight, the one it put there (inst.sm === 1, as Look's container owns only
     f.sm === 1). One he added in Full is his: a look never deletes it, and it is not what a look is matched by. The match includes the
     Timing the look writes (follow 1, Spoken), so a Progress-timed highlight never shows Spoken pressed (and Spoken can put Spoken back). */
  const ownHl = L => (Array.isArray(L.effects) ? L.effects : []).filter(e => e && e.type === 'wordhighlight' && e.sm === 1);
  S.captionLookOf = function (L) {
    if (!L) return '';
    const hl = ownHl(L);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const hit = S.CAPTION_LOOKS.filter(k => Object.keys(k.text).every(f => same(f === 'stroke' ? { enabled: !!(L.stroke && L.stroke.enabled), width: L.stroke && L.stroke.width, color: L.stroke && L.stroke.color } : L[f], k.text[f]))
      && (k.hl ? hl.length === 1 && (() => { const want = Object.assign({ follow: 1 }, k.hl); return Object.keys(want).every(p => same(hl[0].params && hl[0].params[p], want[p])); })() : hl.length === 0))[0];
    return hit ? hit.key : '';
  };
  S.planCaptionLook = function (R, id, key) {
    const L = FM.layerById(FM.scene, id), look = S.CAPTION_LOOKS.filter(x => x.key === key)[0];
    if (!L || L.type !== 'text' || !Array.isArray(L.captions)) return refusePlan('captionGone');
    if (!look) return refusePlan('nothingChanged');
    if (S.captionLookOf(L) === key) return refusePlan('nothingChanged');
    let inst = null;
    if (look.hl) {
      try { inst = FM.fxRegistry.makeInstance('wordhighlight'); } catch (e) { inst = null; }
      if (!inst || !inst.params) return refusePlan('itemFxUnsuited');
      Object.assign(inst.params, { follow: 1 }, look.hl);
      inst.sm = 1;
    }
    const plan = newPlan('Caption look'); plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(id);
    plan.writes.push(() => {
      Object.keys(look.text).forEach(f => { L[f] = f === 'stroke' ? Object.assign({}, look.text.stroke) : look.text[f]; });
      L.effects = (Array.isArray(L.effects) ? L.effects : []).filter(e => !(e && e.type === 'wordhighlight' && e.sm === 1));   // only the look's own (L3-4)
      if (inst) L.effects.push(inst);
    });
    plan.live = line('captionLookSet', ((FM.spineWords && FM.spineWords.tools && FM.spineWords.tools.capLooks) || {})[key] || key);
    return plan;
  };

  /* REPLACE (a clip's footage, the slot kept). The picker has already run (FM.pickReplacement, at the tap, outside the runner) and
     `nrec` is the decoded record. A shorter file is a tail trim in the same step: replaceMediaWith clamps the length to the new
     source, so the plan ripples by the difference, with the tail trim's own refusals. A sound twin gets the same file (its own
     record, a second decode of the same File) so it stays in step. The swap itself is a `pre` step; its file is written by the
     runner after the commit (plan.mints). */
  S.planReplace = function (R, id, nrec) {
    const map = byIdMap(), L = map.get(id);
    if (!L || !nrec) return refusePlan('gone');
    if (L.type === 'text' || L.type === 'shape' || L.type === 'null' || L.type === 'group' || L.type === 'camera') return refusePlan('replaceBlock');
    const main = R.isMain(id), i = main ? mainIdx(R, id) : -1, ml = MINLEN();
    const d0 = +L.duration || 0;
    let nd = d0;
    if (nrec.kind === 'video' && nrec.duration > 0) {
      const tr = Math.max(0, Math.min(+L.trimStart || 0, nrec.duration - 0.05));
      const avail = FM.maxDurForSource ? FM.maxDurForSource(L, nrec.duration - tr) : (nrec.duration - tr) / (FM.speedAt(L, +L.start || 0) || 1);
      nd = Math.max(0.1, Math.min(d0, avail));
    }
    const dt = nd - d0;
    const plan = newPlan('Replace clip'); plan.touched.add(id); plan.mints = true; plan.keepSel = true; plan.arranges = main && dt < -1e-9; plan.adopts = plan.arranges;
    let twins = [];
    if (main) {
      const c = R.main[i], n = R.main[i + 1] || null;
      twins = twinsOf(R, c, map);
      twins.forEach(t => plan.touched.add(t.id));
      if (dt < -1e-9) {
        if (nd < ml - SLACK) return refusePlan('shortSource');
        if (n && n.seam && n.seam.kind === 'blend') {
          if (nd < 2 * n.seam.amt - SLACK) return refusePlan('fadesNext');
          if (blendOwner(c, n, map) === L) return refusePlan('fadeOwned', { a: S.itemWord(L, R), b: S.itemWord(map.get(n.id), R) });
        }
        if (i > 0 && c.seam && c.seam.kind === 'blend' && nd < 2 * c.seam.amt - SLACK) return refusePlan('fadesBefore');
        const rdR = riderPlan(R, map, tmShift(c.start + d0, dt));
        rdR.attach(plan);
        const newEnd = c.start + nd, twinIds = new Set(twins.map(t => t.id));
        (R.followers[c.id] || []).forEach(fid => {   // the tail trim's follower rules: a title cut off slides back onto its clip (D6), an effect is clamped
          if (twinIds.has(fid)) return;
          const f = map.get(fid), u = R.units[fid]; if (!f) return;
          const fs = +f.start || 0, fd = +f.duration || 0;
          if (fs >= newEnd - R.eps) {
            const s2 = Math.max(c.start, newEnd - fd); addLand(plan, fid, s2);
            if (u && u.kind === 'effect' && fs + fd <= c.end + 1e-9) plan.writes.push(() => { f.duration = Math.max(ml, Math.min(fd, newEnd - s2)); });
          } else if (u && u.kind === 'effect' && fs + fd <= c.end + 1e-9 && fs + fd > newEnd + 1e-9) {
            plan.touched.add(fid); plan.writes.push(() => { f.duration = Math.max(ml, newEnd - fs); });
          }
        });
        const rp = ripple(plan, R, i + 1, dt, new Set([c.id].concat(twins.map(t => t.id))), newEnd, false);
        tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);
        const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
        plan.pulse = [c.id];
      }
    } else if (L.sm && L.sm.tail && Math.abs(dt) > 1e-9) plan.writes.push(() => { S.setFlag(L, 'tail', false); });
    plan.pre.push(async () => {
      /* …and Replace's own loads, for the clip and its twins, are in the hold too (a reload between them left the twins on the old file). */
      FM._importing = (FM._importing || 0) + 1;
      try {
        await FM.swapInMedia(id, nrec, { noSave: true, simple: true });
        for (const t of twins) {
          let r2 = null; try { r2 = nrec.file ? await FM.loadVideoFile(nrec.file) : null; } catch (e) { r2 = null; }
          if (r2) await FM.swapInMedia(t.id, r2, { noSave: true, noLib: true, simple: true });
        }
      } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
    });
    plan.live = line('replaced', S.itemWord(L, R));
    return plan;
  };

  /* SORT BY DATE TAKEN (§3.6 Sort row, shown only when at least two main clips carry `taken`). Main clips by `taken` ascending; undated ones after the dated, in their current
     order (stable; ties by current index). Packed end to end from the first clip's start, each keeping its length (gaps and overlaps closed, and the line says so), built DIRECTLY from final
     positions: never a sum of Reorders (each Reorder's ripple assumes the others stay put). Every clip lands exactly, its followers and twins move by its d, the tail by the change of
     trackEnd. Cues and keys ride the piecewise translation of §3.5 (a piece per clip, in the original order), the loop region is cleared. Refuses on a blend, a slot or a block. */
  S.planSort = function (R) {
    const map = byIdMap(), clips = R.main.filter(e => !e.slot);
    if (R.main.some(e => e.slot) || R.main.some(e => e.seam && e.seam.kind === 'blend') || clips.some(e => { const l = map.get(e.id); return !l || l.type === 'group'; })) return refusePlan('sortFade');
    const dated = clips.filter(e => Number.isFinite(+map.get(e.id).taken)), undated = clips.filter(e => !Number.isFinite(+map.get(e.id).taken));
    if (dated.length < 2) return refusePlan('inOrder');
    const idx = new Map(clips.map((e, i) => [e.id, i]));
    dated.sort((a, b) => (+map.get(a.id).taken - +map.get(b.id).taken) || (idx.get(a.id) - idx.get(b.id)));
    const order = dated.concat(undated);
    if (order.every((e, i) => e.id === clips[i].id)) return refusePlan('inOrder');
    const plan = newPlan('Sort ' + clips.length + ' clips by date');
    let cursor = clips[0].start, closed = 0;
    const off = new Map();
    order.forEach(e => {
      const ns = cursor, d = ns - e.start, len = e.end - e.start;
      off.set(e.id, d);
      addLand(plan, e.id, ns);
      (R.followers[e.id] || []).forEach(f => { if (d) addMove(plan, f, d); });
      cursor = ns + len;
    });
    clips.forEach((e, i) => { const nx = clips[i + 1]; if (nx && Math.abs(nx.start - e.end) > R.eps) closed++; });
    tailMove(plan, R, cursor, map);
    const pieces = [{ lo: 0, hi: clips[0].start, off: 0 }];
    clips.forEach((e, i) => { const nx = clips[i + 1]; pieces.push({ lo: e.start, hi: nx ? nx.start : BIG, off: off.get(e.id) }); });
    riderPlan(R, map, tmPieces(pieces)).attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = clips[0].start;
    plan.say = line('sorted', clips.length) + (closed ? ' · ' + line('gapsClosed', closed) : '');
    plan.pulse = clips.map(e => e.id);
    return plan;
  };
  /* KEEP VOLUME CHANGES WITH THE CLIPS (§3.10 rule 3, opt-in, off by default): a look, not an arrangement. */
  S.planRideVol = function (R, id, on) {
    const map = byIdMap(), L = soundTarget(R, id, map);
    if (!L || !(L.sm && L.sm.stay)) return refusePlan('gone');
    if (!!(L.sm && L.sm.rideVol) === !!on) return refusePlan('nothingChanged');
    const plan = newPlan(on ? 'Keep volume with the clips' : 'Leave volume where it is'); plan.arranges = false; plan.adopts = false; plan.touched.add(L.id); plan.keepSel = true;
    plan.writes.push(() => { S.setFlag(L, 'rideVol', !!on); });
    plan.live = line(on ? 'rideVolOn' : 'rideVolOff');
    return plan;
  };
  /* ═══════════════ RELEASE 2.5: what a drag needs from the engine (DESIGN §3.8, §3.6 Reorder / Lift / Into row) ═══════════════
     A drag previews in the DOM only and commits through the same S.cmd as its button; these are the three things the buttons did not need. */
  /* THE ARM GATE (§3.8): null, or the reason a hold or a grip must not start. Read when a gesture arms and again on release; the runner's own
     checks stay as the backstop. 'view' / 'comment' / 'outbox' (the room), 'newer', 'offline' / 'live' (a friend who can edit), 'gone',
     'locked', 'busy' (a friend holds it). */
  S.canArrange = function (id, o) {
    const ro = S.roReason(); if (ro) return ro;
    if (S.newerSchema()) return 'newer';
    const g = (o && o.look) ? '' : S.arrangeGate();   // 2.5b: trimming an overlay, text or sound moves nothing else, so a friend who can edit does not shut it (a look, like Volume)
    if (g) return g;
    const map = byIdMap(); if (!map.get(id)) return 'gone';
    if (unitLayers(id, map).some(l => l.locked)) return 'locked';
    if (S.blockers({ touched: new Set([id]) })) return 'busy';
    return null;
  };
  /* the line for a reason S.canArrange returned, through the same refuse() the runner uses. 'locked' is the one reason a gesture does NOT stop at
     (the Simple timeline lets the drag run and the runner asks at the release, with its own Do it anyway, so the retry is one step). */
  S.explain = function (kind, id) { return refuse(kind, { ids: [id] }, S.classify(FM.scene)); };
  /* WHERE A DRAGGED CLIP LANDS: the index j that planReorder takes (before entry j; R.main.length is the end) for a clip whose CENTRE is at
     time tc. The first other clip whose midpoint is after tc is the one it goes before. Pure, so the suite can drive it without a finger. */
  S.moveTargetFor = function (R, id, tc) {
    const i = mainIdx(R, id); if (i < 0) return -1;
    for (let k = 0; k < R.main.length; k++) {
      const e = R.main[k]; if (e.slot || k === i) continue;
      if (tc < (e.start + e.end) / 2) return k;
    }
    return R.main.length;
  };
  /* AN ITEM IN TIME (§3.8 "moves an item in time"): a text, overlay or sound goes to `ns` (clamped at 0), its members with it. Nothing else moves. */
  S.planMoveItem = function (R, id, ns) {
    const map = byIdMap(), l = map.get(id), u = R.units[id];
    if (!l || !u || R.isMain(id)) return refusePlan('gone');
    ns = Math.max(0, +ns);
    const d = ns - (+l.start || 0);
    if (!(Math.abs(d) > 1e-6)) return refusePlan('noMove');
    const plan = newPlan('Move item');
    unitLayers(id, map).forEach(m => addMove(plan, m.id, d));
    plan.touched.add(id);
    if (l.sm && l.sm.whole) plan.writes.push(() => { S.setFlag(l, 'whole', false); });   // #1243 S10: moved by hand, it is no longer kept over the whole video
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    plan.time = ns;
    plan.live = line('itemMoved', S.itemWord(l, R), ns);
    plan.pulse = [id];
    return plan;
  };
  /* TRIM AN ITEM'S EDGE (2.5b, DESIGN §8.2: "its trim grips work on that drawing"; the Gestures line: "edge grips trim with a length readout"): a text, overlay or sound that is not in the clip row
     gets its own length changed through the same trimClipEdge maths as a clip, and NOTHING else moves (no ripple, no followers: it is not a clip). A head trim moves its start by the amount
     trimmed and its footage with it (keys are absolute time, so they stay where they are, which is exactly "the same footage on the same frame"). A look, not an arrangement. */
  S.planTrimItem = function (R, id, side, t) {
    const map = byIdMap(), L = map.get(id), u = R.units[id];
    if (!L || !u || R.isMain(id)) return refusePlan('gone');
    if (L.type === 'group' || L.type === 'camera' || u.kind === 'captions' || u.kind === 'block' || u.kind === 'fullOnly' || u.kind === 'undecided' || (L.sm && L.sm.twin) || S.isTwinOf(L, null, R.eps)) return refusePlan('trimBlock');
    if (side !== 'head' && side !== 'tail') return refusePlan('gone');
    const s = +L.start || 0, d = +L.duration || 0, ml = MINLEN();
    if (side === 'tail' && t - s < ml - SLACK) return refusePlan('trimEdge');
    if (side === 'head' && (s + d) - t < ml - SLACK) return refusePlan('trimEdge');
    const r = FM.trimClipEdge(L, side, side === 'tail' ? t - (s + d) : t - s, srcDurOf(L));
    if (Math.abs(r.landed) < 1e-9) return refusePlan((side === 'tail' ? t > s + d : t < s) ? 'shortSource' : 'nothingMore');
    const plan = newPlan('Trim item'); plan.arranges = false; plan.adopts = false; plan.touched.add(id); plan.keepSel = true;
    plan.writes.push(() => {
      L.duration = r.duration; if (L.type === 'video') L.trimStart = r.trimStart;
      if (side === 'head') { L.start = r.start; if (FM.shiftLayerFxClock) FM.shiftLayerFxClock(L, r.fxShift); }
      if (L.sm && L.sm.whole) S.setFlag(L, 'whole', false);   // #1243 S10: an end he set by hand: S.fitProjectLayers leaves it there from now on
    });
    plan.after = () => { if (FM.reconcileAudio) FM.reconcileAudio(); };
    plan.live = line('trimmed', S.itemWord(L, R));
    plan.pulse = [id];
    return plan;
  };
  Object.assign(S.cmd, {
    trimItem(id, side, t) { return S.edit('Trim item', R => S.planTrimItem(R, id, side, t)); },
    moveTo(id, j) { return S.edit('Move clip', R => S.planReorder(R, id, j)); },
    moveItem(id, ns) { return S.edit('Move item', R => S.planMoveItem(R, id, ns)); }
  });

  Object.assign(S.cmd, {
    sortByDate() { return S.edit('Sort by date', R => S.planSort(R)); },
    rideVol(id, on) { return S.edit(on ? 'Keep volume with the clips' : 'Leave volume where it is', R => S.planRideVol(R, id, on)); },
    append(files) { return afterRead(files, picked => S.edit('Add clips', R => S.planAppend(R, picked))); },
    insert(files, j) { return afterRead(files, picked => S.edit('Add clips', R => S.planInsert(R, picked, j))); },
    move(id, dir) { return S.edit('Move clip', R => { const j = S.moveIndexFor(R, id, dir); return j < 0 ? refusePlan(dir < 0 ? 'atStart' : 'atEnd') : S.planReorder(R, id, j); }); },
    lift(id) { return S.edit('Lift off', R => S.planLift(R, id)); },
    intoRow(id) { return S.edit('Put in the clip row', R => S.planIntoRow(R, id)); },
    stay(id, on) { return S.edit(on ? 'Stay put' : 'Follow clip', R => S.planStay(R, id, on)); },
    stayMany(ids, on) { ids = ids.slice(); return S.edit(on ? 'Stay put' : 'Follow clip', R => S.planStayMany(R, ids, on)); },
    z(id, dir) { return S.edit(dir > 0 ? 'Forward' : 'Back', R => S.planZ(R, id, dir)); },
    closeAll() { return S.edit('Close all gaps', R => S.planCloseAll(R)); },
    endWithVideo() { return S.edit('End with the video', R => S.planEndWithVideo(R)); },
    cutAtEnd(id) { return S.edit('Cut at the end', R => S.planCutAtEnd(R, id)); },
    addText(lookKey) { const look = lookKey ? S.TITLE_LOOKS.filter(x => x.key === lookKey)[0] || null : null; return S.edit('Add text', R => S.planAddText(R, look)); },   // #1243 S8: a Title look's key, or none
    addOverlay(files) { return afterRead(files, picked => S.edit('Add overlay', R => S.planAddOverlay(R, picked))); },
    /* #1243 S8, Overlay › Your media: a record FM.mediaLib.use has already read, shared and decoded (its `ref` makes the save a pointer at
       the one stored copy), placed exactly as a picked file is — one step, at the playhead, in its band */
    addOverlayRec(rec) {
      if (!rec) return Promise.resolve(false);
      /* a step already running QUEUES this one (S.edit returns false then, and the overlay still lands when its turn comes): tell the library
         it is landing, so its own bookkeeping (landed, the repeat-tap guard) is right; a full queue is a real refusal */
      /* review L4-6 (11 Nov): the picker's own rule (readPickedNow): a video that decoded with no picture is a sound, and Add overlay refuses it
         with the line it says for a picked file ('nothingAdded'), instead of laying a sound in the overlay band */
      const picture = rec.kind === 'image' || (rec.width > 0 && rec.height > 0);
      const len = rec.kind === 'video' ? Math.max(0.1, rec.duration || 5) : FM.defaultLayerDuration();
      const picked = picture ? { clips: [{ rec: rec, len: len }], sounds: [], failed: [] } : { clips: [], sounds: [{ rec: rec, len: len }], failed: [] };
      const queued = picture && S.running && S.queue.length < 4;
      const p = S.edit('Add overlay', R => S.planAddOverlay(R, picked));
      return queued ? Promise.resolve(true) : p;
    },
    placeDrawing(id) { return S.edit('Draw', R => S.planPlaceDrawing(R, id)); },   // #1243 S17: Text › Draw, on every way out of the sketch
    addMusic(files) { return afterRead(files, picked => S.edit('Add music', R => S.planAddMusic(R, picked))); },
    length(id, newDur) { return S.edit('Trim clip', R => S.planTrimTail(R, id, newDur, { typed: true })); },
    trimStartBy(id, h) { return S.edit('Trim clip', R => S.planTrimHead(R, id, h, { typed: true })); },
    /* release 2.3 */
    /* PLAIN (S71i): the card's Reset Speed, which takes Smooth slow motion off with the speed */
    speed(id, sp, plain) {
      return S.edit('Change speed', R => {
        const plan = R.isMain(id) ? S.planSpeed(R, id, sp) : S.planSpeedItem(R, id, sp);
        if (plain && plan && plan.writes) plan.writes.push(() => { const l = FM.layerById(FM.scene, id); if (l && l.frameBlend) l.frameBlend = false; });
        return plan;
      });
    },
    useOneSpeed(id) { return S.edit('Use one speed', R => S.planUseOneSpeed(R, id)); },
    volume(id, v) { return S.edit('Change volume', R => S.planVolume(R, id, v)); },
    fade(id, which, sec) { return S.edit('Change fade', R => S.planFade(R, id, which, sec)); },
    reverse(id) { return S.edit('Reverse', R => S.planReverse(R, id)); },
    takeSoundOut(id) { return S.edit('Take sound out', R => S.planTakeSound(R, id)); },
    putSoundBack(id) { return S.edit('Put sound back', R => S.planPutSoundBack(R, id)); },
    muteClips(on) { return S.edit(on ? 'Mute clip sound' : 'Clip sound back on', R => S.planMuteClips(R, on)); },
    link(on) { return S.edit(on ? 'Link on' : 'Link off', R => S.planLink(R, on)); },   // #1243 S34 A
    captionLook(id, key) { return S.edit('Caption look', R => S.planCaptionLook(R, id, key)); },   // #1243 S8: Captions › Caption looks
    replace(id, nrec) { return S.edit('Replace clip', R => S.planReplace(R, id, nrec)); },
    /* the picker runs HERE, at the tap, never inside the runner (a dismissed picker can leave its promise unsettled): then the swap is one step.
       A project switched away from while the file decoded lets the file go instead of landing it in the wrong project. */
    async pickReplace(id) {
      const pid = FM.startedIn ? FM.startedIn() : null;
      const nrec = await FM.pickReplacement(id);
      if (!nrec) return false;
      if (FM.stillIn && !FM.stillIn(pid)) { if (FM.letGoMedia) FM.letGoMedia(nrec); return false; }
      return S.cmd.replace(id, nrec);
    }
  });

  /* 2.6 (§10.2 door 2a): the lease half only, by layer ids: who else holds any of them, or null. Read-only. */
  S.blockersForLayers = function (ids) { return S.blockers({ touched: new Set(ids || []) }); };
  S.undoBlocked = function (b) {
    if (FM.editor && FM.editor.isSimple && FM.editor.isSimple()) refuse('busy', b, S.read(FM.scene));
    else if (FM.toast) FM.toast("Can't undo — it has changed since");
  };
  S.undoGate = function () { return S.arrangeGate(); };
  /* ═══ TRANSITIONS (release 2.7, #1122 clause 2, his pick A; DESIGN §12.1, §3.6 rows "Transition picker / Length"). Ported from
     hunt/simple-transitions onto this tree. `trIn = {type, d}` on the incoming main clip of a JOIN seam between two pictures. The
     picker, Length and On every cut are look edits: nothing moves, no ripple, and they adopt first on an un-adopted project. A seam
     that is a gap, an overlap, a crossfade or a card refuses in one plain line. Turn into a transition (on a crossfade) arranges. ═══ */
  const isPicLayer = l => !!l && (l.type === 'video' || l.type === 'image' || l.type === 'shape') && l.audioOnly !== true;
  /* the cut INTO main clip `id`: { inc, out } when the seam before it is a clean join between two pictures, else null. `map` is optional
     (the Simple timeline passes its own, so drawing every ◇ does not build one per cut). */
  S.joinInto = function (R, id, map) {
    const i = mainIdx(R, id);
    if (i < 1) return null;
    const e = R.main[i], prev = R.main[i - 1];
    if (!e || e.slot || !prev || prev.slot || !e.seam || e.seam.kind !== 'join') return null;
    const get = x => (map && map.get) ? map.get(x) : FM.layerById(FM.scene, x);
    if (!isPicLayer(get(prev.id)) || !isPicLayer(get(e.id))) return null;
    return { inc: e.id, out: prev.id };
  };
  /* A file that holds a transition is stamped as this release's (§12.1: SM_V moves with Phase 6), so an older build opens it read-only
     in Simple instead of exporting hard cuts without a word. It stamps only what adoption already stamps until FM.SM_V moves (the
     SCHEMA_REV bump that goes with this release). */
  function stampSmV() { const P = FM.scene.project; if (P && P.sm && typeof P.sm === 'object' && !(P.sm.v >= FM.SM_V)) P.sm.v = FM.SM_V; }
  S.planTransition = function (R, id, type, d) {
    const map = byIdMap(), L = map.get(id);
    if (!L) return refusePlan('gone');
    if (!S.joinInto(R, id, map)) return refusePlan('noTransition');
    const none = type == null || type === 'none';
    if (!none && FM.TR_TYPES.indexOf(type) < 0) return refusePlan('gone');
    const cur = L.trIn || null;
    const want = (d == null || !isFinite(+d)) ? (cur ? cur.d : FM.TR_DEFAULT) : +d;
    const len = none ? 0 : Math.round(Math.max(FM.TR_MIN, Math.min(FM.TR_MAX, want)) * 10) / 10;
    if (none ? !cur : (cur && cur.type === type && Math.abs(cur.d - len) < 1e-9)) return refusePlan('nothingChanged');
    const plan = newPlan(none ? 'No transition' : 'Transition');
    plan.arranges = false; plan.adopts = true; plan.touched.add(id); plan.keepSel = true; plan.keepsTransitions = true;
    plan.writes.push(() => { if (none) delete L.trIn; else { L.trIn = { type: type, d: len }; stampSmV(); } });
    plan.live = none ? line('trNone') : line('trSet', type, len);
    return plan;
  };
  /* On every cut: the selected cut's transition, copied to every other join between two pictures, in one step */
  S.planTransitionAll = function (R, id) {
    const map = byIdMap(), L = map.get(id);
    if (!L || !L.trIn) return refusePlan('gone');
    const tr = { type: L.trIn.type, d: L.trIn.d }, ids = [];
    let cuts = 0;
    R.main.forEach(e => {
      if (e.slot || !S.joinInto(R, e.id, map)) return;
      cuts++;
      const l = map.get(e.id);
      if (e.id !== id && l && !(l.trIn && l.trIn.type === tr.type && l.trIn.d === tr.d)) ids.push(e.id);
    });
    if (!ids.length) return refusePlan('nothingChanged');
    const plan = newPlan('Transition on every cut');
    plan.arranges = false; plan.adopts = true; plan.keepSel = true; plan.keepsTransitions = true;
    ids.forEach(x => plan.touched.add(x));
    plan.writes.push(() => { ids.forEach(x => { const l = map.get(x); if (l) l.trIn = { type: tr.type, d: tr.d }; }); stampSmV(); });
    plan.live = line('trAll', cuts);
    return plan;
  };
  /* TURN INTO A TRANSITION (§12.1) on a CROSSFADE (blend) seam: the two clips meet at the middle of the overlap with no ripple (a's tail
     trimmed by amt/2, b's head by amt/2, b keeps its end), b.trIn = a crossfade of length amt, and the opacity keys the blend counted are
     gone (the static value comes back, never an empty key list, stripOwned). A follower of b that began inside the cut-away head slides
     forward onto b's new start (D6: that footage frame is gone, so it keeps its host). */
  S.planTurnIntoTransition = function (R, id) {
    const map = byIdMap(), j = mainIdx(R, id);
    if (j < 1) return refusePlan('noSeam');
    const e = R.main[j], pe = R.main[j - 1], sm = e.seam;
    if (!sm || sm.kind !== 'blend' || e.slot || pe.slot) return refusePlan('noSeam');
    const La = map.get(pe.id), Lb = map.get(e.id), amt = sm.amt, half = amt / 2;
    if (!La || !Lb || La.type === 'group' || Lb.type === 'group') return refusePlan('splitBlock');
    if (!isPicLayer(La) || !isPicLayer(Lb) || !(amt >= FM.TR_MIN - 1e-9)) return refusePlan('noTransition');
    const owner = blendOwner(pe, e, map), lo = e.start - R.eps, hi = pe.end + R.eps;
    const rA = FM.trimClipEdge(La, 'tail', -half, srcDurOf(La)), rB = FM.trimClipEdge(Lb, 'head', half, srcDurOf(Lb));
    if (Math.abs(rA.duration - (La.duration - half)) > 1e-6 || Math.abs(rB.landed - half) > 1e-6) return refusePlan('nothingMore');
    const plan = newPlan('Turn into a transition'); plan.touched.add(pe.id); plan.touched.add(e.id);
    const twA = twinsOf(R, pe, map), twB = twinsOf(R, e, map), twIds = new Set(twA.concat(twB).map(t => t.id));
    const M = La.start + rA.duration, dB = Lb.start + Lb.duration - M;
    plan.writes.push(() => {
      stripOwned(owner, lo, hi, owner === Lb ? 'in' : 'out');
      [La].concat(twA).forEach(x => { x.duration = rA.duration; if (x.type === 'video') x.trimStart = rA.trimStart; });
      [Lb].concat(twB).forEach(x => { x.start = M; x.duration = dB; if (x.type === 'video') x.trimStart = rB.trimStart; if (FM.shiftLayerFxClock) FM.shiftLayerFxClock(x, rB.fxShift); });
      Lb.trIn = { type: 'crossfade', d: Math.round(Math.min(FM.TR_MAX, Math.max(FM.TR_MIN, amt)) * 10) / 10 };
      stampSmV();
    });
    twA.concat(twB).forEach(t => plan.touched.add(t.id));
    (R.followers[e.id] || []).forEach(fid => {
      if (twIds.has(fid)) return;
      const f = map.get(fid); if (!f) return;
      if ((+f.start || 0) < M - R.eps) addLand(plan, fid, M);
    });
    plan.keepsTransitions = true;
    plan.live = line('trTurned');
    return plan;
  };
  /* THE DROP RULE's two halves (S.edit): the {incoming id: outgoing id} of every transition before a plan, and after it the removal of
     every trIn whose clip is new, whose outgoing neighbour changed, or whose cut is no longer a join. Returns how many went. */
  S.trPairs = function () {
    const m = new Map();
    FM.scene.layers.forEach(l => { if (l.trIn) { const o = FM.transitionOutOf ? FM.transitionOutOf(FM.scene, l) : null; m.set(l.id, o ? o.id : null); } });
    return m;
  };
  S.dropStaleTransitions = function (pre) {
    let n = 0;
    FM.scene.layers.forEach(l => {
      if (!l.trIn) return;
      const o = FM.transitionOutOf ? FM.transitionOutOf(FM.scene, l) : null;
      if (!pre.has(l.id) || !o || pre.get(l.id) !== o.id) { delete l.trIn; n++; }
    });
    return n;
  };

  /* 2.7 (1A, his answer 14 Oct: "1A"): UNDO OF A DRAG PUTS THE PLAYHEAD BACK TOO. A drag's step carries `at` = [the playhead before the
     press, the playhead when the step went in] (S.edit, from js/simple-timeline.js), so after Undo the screen is exactly as before the drag
     and Redo returns to where the drop left it. Simple only, and only a drag's step: a tap's step has no `at` and leaves the playhead alone,
     as before. Never while playing (an undo pauses, so this is belt and braces). */
  function putPlayhead(t) {
    if (!Number.isFinite(+t) || FM.playing) return;
    FM.time = Math.max(0, Math.min((FM.scene.project && FM.scene.project.duration) || 0, +t));
    if (FM.seekVideosToTime) FM.seekVideosToTime();
    if (FM.timeline && FM.timeline.updatePlayhead) FM.timeline.updatePlayhead();
    if (FM.updateReadout) FM.updateReadout();
    if (FM.requestRender) FM.requestRender();
  }
  /* 2.6 (§11): ONE LINE PER UNDO that skipped part of itself because somebody else changed it since. In Full the session's own toast says it (today's, word for
     word); in Simple the session stays quiet and this builds the one #sm-say line, with the full wording as its title. A plain undo says nothing here. */
  S.undoSaid = function (ls, kind) {
    if (ls && Array.isArray(ls.at) && FM.editor && FM.editor.isSimple && FM.editor.isSimple()) putPlayhead(kind === 'redo' ? ls.at[1] : ls.at[0]);   // 2.7 (1A)
    if (!ls || !(ls.soft || ls.adoptKept) || !(FM.editor && FM.editor.isSimple && FM.editor.isSimple())) return;
    const who = ls.who ? S.nameWord(ls.who) : '';
    let text = !ls.soft ? line('undid') : who ? line('undidExcept', who) : line('undidExceptSome');
    if (ls.adoptKept) text += ' · ' + line('adoptStays');   // §5.3: the edit adoption rode on undid, the main track stays as set up
    S.say(text, { title: ls.soft ? line('undidTitle', ls.label || '', ls.who || '') : text, refusal: 'softUndo',
      buttons: (ls.soft && ls.arr && kind === 'undo') ? [{ label: line('closeGaps'), fn: () => S.cmd.closeAll() }] : [] });
  };  /* runStep's refusal of an arranging step while someone else can edit (§10.2 door 2). In Simple it is the gate's line;
     in Full it is Full's existing undo-refusal toast, word for word (§0.4 N4): no new words in Full. */
  S.undoRefused = function (why) {
    if (FM.editor && FM.editor.isSimple && FM.editor.isSimple()) refuse(why || 'live');
    else if (FM.toast) FM.toast("Can't undo — it has changed since");
  };

  /* ═══ PHASE 3 · LOOK (queue 980; DESIGN §8.5 the tray's Look, §8.7 "Filters + strength …; Adjust" (Core, the Look tool), §8.5c
     item 4 the `sm` marker, §8.5's two panel rules). A look in Simple is TWO ordinary filter containers on one layer's effect
     stack — since #1243 S12 the project's Look layer (LOOK FOR THE WHOLE VIDEO, below); a clip given one by the tray's Look before
     that keeps it — each marked Simple-made with the Phase 1 marker the sanitiser keeps (inst.sm = 1, js/storage.js):
       · THE FILTER: exactly what Full's Filters tab adds — FM.filters.makeInstance fitted to the clip by fitToLayer — so Full shows
         it as an ordinary filter row with its name, its Strength and its ingredients. A pick REPLACES the Simple-made filter where it
         stands (one look per clip, as the strip shows it); None takes it off. A filter added in Full is never touched.
       · ADJUST: one filter container named "Adjust" holding only the colour effects whose sliders are off zero (Brightness,
         Contrast, Saturation, Exposure, Warmth, Vignette), each an ordinary registry effect in a fixed order. A slider back at zero
         takes its effect out, and the box goes when it is empty, so an untouched clip renders exactly as before.
     Every write is ONE runner step (S.edit: one undo step, one collab transaction), never arranging and never adopting — a look
     edit works in a live session as Full's do (D14 A). A keyed value moves as a whole through FM.shiftProp, so the key count never
     changes (§8.5 "a panel row never adds a keyframe in Simple"). No DOM here: js/simple-tools.js draws the panel. */
  const ADJ_NAME = 'Adjust';
  /* THE ADJUST CONTROLS. Six until #1243 S19 (his words: "its adjust menu… way more options… film grain… fade, temperature, blacks,
     whites…"), sixteen since, in the PANEL's order under its three headings (`g`). The panel's number u (−100…100, or 0…100 where `lo`
     is 0; 0 = untouched) stands for the effect's own value zero + u / 100 × span, inside every registry range (brightness / contrast /
     saturate 0–3, exposure ±5 EV, Highlights & Shadows' four ±100, temperature and its tint ±100, vibrance 0–8 where 1 changes
     nothing, faded 0–1, film grain 0–100, sharpen 0–3, clarity ±100, vignette 0–1).
     SEVERAL CONTROLS MAY SHARE ONE EFFECT: Highlights, Shadows, Whites and Blacks are one Highlights & Shadows, Temperature and Tint
     one Colour Temperature. Each reads and writes its own param of the one instance (adjChild finds it by type). `warmth` keeps its
     key, which the looks saved before this carry; its word is Temperature now, his word. */
  const LOOK_ADJ = [
    { key: 'exposure', g: 'light', type: 'exposure', p: 'stops', zero: 0, span: 2, lo: -100, word: 'adjExposure' },
    { key: 'bright', g: 'light', type: 'brightness', p: 'amount', zero: 1, span: 0.5, lo: -100, word: 'adjBright' },
    { key: 'contrast', g: 'light', type: 'contrast', p: 'amount', zero: 1, span: 0.5, lo: -100, word: 'adjContrast' },
    { key: 'highlights', g: 'light', type: 'highlightsshadows', p: 'highlights', zero: 0, span: 100, lo: -100, word: 'adjHighlights' },
    { key: 'shadows', g: 'light', type: 'highlightsshadows', p: 'shadows', zero: 0, span: 100, lo: -100, word: 'adjShadows' },
    { key: 'whites', g: 'light', type: 'highlightsshadows', p: 'whites', zero: 0, span: 100, lo: -100, word: 'adjWhites' },
    { key: 'blacks', g: 'light', type: 'highlightsshadows', p: 'blacks', zero: 0, span: 100, lo: -100, word: 'adjBlacks' },
    { key: 'warmth', g: 'colour', type: 'temperature', p: 'amount', zero: 0, span: 100, lo: -100, word: 'adjWarmth' },
    { key: 'tint', g: 'colour', type: 'temperature', p: 'tint', zero: 0, span: 100, lo: -100, word: 'adjTint' },
    { key: 'sat', g: 'colour', type: 'saturate', p: 'amount', zero: 1, span: 1, lo: -100, word: 'adjSat' },
    { key: 'vibrance', g: 'colour', type: 'vibrance', p: 'amount', zero: 1, span: 1, lo: -100, word: 'adjVibrance' },
    { key: 'fade', g: 'finish', type: 'faded', p: 'amount', zero: 0, span: 1, lo: 0, word: 'adjFade' },
    { key: 'grain', g: 'finish', type: 'filmgrain', p: 'amount', zero: 0, span: 100, lo: 0, word: 'adjGrain' },
    { key: 'sharpen', g: 'finish', type: 'sharpen', p: 'amount', zero: 0, span: 2, lo: 0, word: 'adjSharpen' },
    { key: 'clarity', g: 'finish', type: 'clarity', p: 'clarity', zero: 0, span: 100, lo: -100, word: 'adjClarity' },
    { key: 'vignette', g: 'finish', type: 'vignette', p: 'amount', zero: 0, span: 1, lo: 0, word: 'adjVignette' }
  ];
  S.LOOK_ADJ = LOOK_ADJ;
  /* WHAT MAKES A NEW SHARED INSTANCE DO NOTHING until its own controls move. The registry's defaults are a look, not a zero
     (Highlights & Shadows opens at −40 / +50, Colour Temperature at +40), so without this Shadows +20 on its own would also pull the
     highlights down, and Tint alone would warm the picture. Written once, when the instance is made. */
  const ADJ_IDENT = { highlightsshadows: { highlights: 0, shadows: 0, whites: 0, blacks: 0, radius: 0 }, temperature: { amount: 0, tint: 0 } };
  /* THE ORDER THE BOX RUNS ITS EFFECTS IN, which is not the panel's: Auto first (the hand controls then work on the corrected
     picture), light and colour, detail before grain (a sharpen after the grain would sharpen the grain), the vignette last. The six
     types Adjust had before S19 keep their order among themselves, so a look made before draws as it did. */
  const ADJ_RUN = ['autograde', 'brightness', 'contrast', 'saturate', 'exposure', 'highlightsshadows', 'temperature', 'vibrance', 'sharpen', 'clarity', 'faded', 'filmgrain', 'vignette'];
  const lookBox = f => !!(f && f.type === FM.FX_CONTAINER && Array.isArray(f.effects) && f.sm === 1);
  const adjDef = key => LOOK_ADJ.filter(d => d.key === key)[0] || null;
  const adjChild = (box, d) => (box && d) ? (box.effects.filter(c => c && c.type === d.type)[0] || null) : null;
  /* another control of the same instance is off its zero, or keyed: the instance has work to do without this one */
  const adjBusy = (c, d, t) => LOOK_ADJ.some(q => q.type === d.type && q.key !== d.key && c.params && c.params[q.p] != null
    && (FM.isAnimated(c.params[q.p]) || Math.abs(FM.evalProp(c.params[q.p], t) - q.zero) > 1e-9));
  /* the layer's Adjust box, made (empty, Simple-made, after the filter) when there is none */
  function adjBox(L, lk) {
    if (lk.adjust) return lk.adjust;
    const box = FM.fxRegistry.makeInstance(FM.FX_CONTAINER);
    if (!box) return null;
    box.effects = []; box.name = ADJ_NAME; box.sm = 1;
    L.effects.push(box);
    return box;
  }
  /* a new effect goes in at its place in ADJ_RUN, among whatever the box already holds */
  function adjPlace(box, c) {
    const rank = x => { const i = ADJ_RUN.indexOf(x && x.type); return i < 0 ? ADJ_RUN.length : i; };
    let at = box.effects.length;
    while (at > 0 && rank(box.effects[at - 1]) > rank(c)) at--;
    box.effects.splice(at, 0, c);
  }
  /* AUTO (#1243 S19, his words: "one slider… automatically making it look good… auto adjust"): Auto Grade on Levels inside the Adjust
     box. It sets black, white and each colour from the picture itself, frame by frame, and starts again at a cut, so one of it over
     the whole video suits every clip. The toggle is "it is there"; the one slider, Auto fix, is its strength. */
  const autoChild = box => box ? (box.effects.filter(c => c && c.type === 'autograde')[0] || null) : null;
  S.lookAuto = function (L) { return !!autoChild(S.lookOf(L).adjust); };
  /* would this write leave the layer with no look at all (no filter, no Adjust box)? Worked out on a copy of its effects */
  function lookEmptied(L, op) {
    if (!L) return false;
    const sim = { effects: JSON.parse(JSON.stringify(Array.isArray(L.effects) ? L.effects : [], FM.jsonReplacer)) };
    S.lookApply(sim, op);
    const now = S.lookOf(sim);
    return !now.filter && !now.adjust;
  }
  /* The clip's Simple-made filter (a library or saved look: it has a fid) and its Adjust box; null when there is none */
  S.lookOf = function (L) {
    const out = { filter: null, adjust: null };
    ((L && Array.isArray(L.effects)) ? L.effects : []).forEach(f => {
      if (!lookBox(f)) return;
      if (typeof f.fid === 'string' && f.fid) out.filter = f;
      else if (f.name === ADJ_NAME) out.adjust = f;
    });
    return out;
  };
  /* What the panel shows for a control, read at the playhead: Strength in percent, an Adjust control as its u (0 = untouched) */
  S.lookValue = function (L, key) {
    const lk = S.lookOf(L), t = FM.time || 0;
    if (key === 'strength') {
      const s = lk.filter && lk.filter.params ? lk.filter.params.strength : null;
      if (!lk.filter) return 0;
      const v = s == null ? 1 : FM.evalProp(s, t);
      return Math.round((isFinite(v) ? v : 1) * 100);
    }
    if (key === 'autofix') {
      const a = autoChild(lk.adjust);
      if (!a) return 0;
      const v = (a.params && a.params.strength != null) ? FM.evalProp(a.params.strength, t) : 100;
      return Math.round(isFinite(v) ? Math.max(0, Math.min(100, v)) : 100);
    }
    const d = adjDef(key), c = adjChild(lk.adjust, d);
    if (!c || !c.params || c.params[d.p] == null) return 0;
    const v = FM.evalProp(c.params[d.p], t);
    return isFinite(v) ? Math.round((v - d.zero) / d.span * 100) : 0;
  };
  /* Whether that control's value changes over time (keyed in Full): the panel then says so under the row (§8.5) */
  S.lookKeyed = function (L, key) {
    const lk = S.lookOf(L);
    if (key === 'strength') return !!(lk.filter && lk.filter.params && FM.isAnimated(lk.filter.params.strength));
    if (key === 'autofix') { const a = autoChild(lk.adjust); return !!(a && a.params && FM.isAnimated(a.params.strength)); }
    const d = adjDef(key), c = adjChild(lk.adjust, d);
    return !!(c && c.params && FM.isAnimated(c.params[d.p]));
  };
  /* THE ONE WRITE for Strength and Adjust: the runner's plans call it, and the panel calls it on the live layer while a finger is
     still on a slider (a preview the panel takes back, to the byte, before the one step runs). op: {kind: 'strength', v} with v in
     percent, {kind: 'adjust', key, v} with v the control's u, {kind: 'auto', on} (the toggle: on is Auto fix at 100), {kind: 'autofix', v}
     with v in percent (0 takes Auto off), or {kind: 'reset'}. Returns true when it wrote. */
  S.lookApply = function (L, op) {
    if (!L || !op || !FM.fxRegistry) return false;
    if (!Array.isArray(L.effects)) L.effects = [];
    const lk = S.lookOf(L), t = FM.time || 0;
    if (op.kind === 'strength') {
      const f = lk.filter;
      if (!f) return false;
      if (!f.params || typeof f.params !== 'object') f.params = {};
      FM.shiftProp(f.params, 'strength', Math.max(0, Math.min(1, (+op.v || 0) / 100)), t, { min: 0, max: 1 });
      return true;
    }
    if (op.kind === 'reset') {
      const i = L.effects.indexOf(lk.adjust);
      if (i >= 0) L.effects.splice(i, 1);
      return i >= 0;
    }
    if (op.kind === 'auto' || op.kind === 'autofix') {
      const v = op.kind === 'auto' ? (op.on ? 100 : 0) : Math.max(0, Math.min(100, Math.round(+op.v || 0)));
      let box = lk.adjust, a = autoChild(box);
      const keyedA = !!(a && a.params && FM.isAnimated(a.params.strength));
      if (!v && !keyedA) {
        if (a) box.effects.splice(box.effects.indexOf(a), 1);
        if (box && !box.effects.length) L.effects.splice(L.effects.indexOf(box), 1);
        return !!a;
      }
      if (!a) {
        a = FM.fxRegistry.makeInstance('autograde');
        if (!a) return false;
        if (!a.params || typeof a.params !== 'object') a.params = {};
        a.params.mode = 0;   // Levels
        box = adjBox(L, lk);
        if (!box) return false;
        adjPlace(box, a);
      }
      FM.shiftProp(a.params, 'strength', v, t, { min: 0, max: 100 });
      return true;
    }
    if (op.kind !== 'adjust') return false;
    const d = adjDef(op.key);
    if (!d) return false;
    const u = Math.max(d.lo, Math.min(100, Math.round(+op.v || 0)));
    let box = lk.adjust, c = adjChild(box, d);
    const keyed = !!(c && c.params && FM.isAnimated(c.params[d.p]));
    /* back to zero: its effect goes, and an empty box with it. An effect several controls share (ADJ_IDENT) stays while another of them
       is off zero or keyed, and then only this control's own value goes back to its zero, by the write below */
    if (!u && !keyed && !(c && adjBusy(c, d, t))) {
      if (c) box.effects.splice(box.effects.indexOf(c), 1);
      if (box && !box.effects.length) L.effects.splice(L.effects.indexOf(box), 1);
      return true;
    }
    if (!c) {
      c = FM.fxRegistry.makeInstance(d.type);
      if (!c) return false;
      if (!c.params || typeof c.params !== 'object') c.params = {};
      const ident = ADJ_IDENT[d.type];
      if (ident) Object.keys(ident).forEach(k => { c.params[k] = ident[k]; });
      box = adjBox(L, lk);
      if (!box) return false;
      adjPlace(box, c);
    }
    if (!c.params || typeof c.params !== 'object') c.params = {};
    const row = (FM.fxRegistry.paramsOf(d.type) || []).filter(q => q && q.key === d.p)[0] || {};
    FM.shiftProp(c.params, d.p, d.zero + u / 100 * d.span, t, { min: row.min, max: row.max });
    return true;
  };
  /* ═══ #1243 S18: HIS OWN SAVED LOOKS. His words: "the ability to have your own like preset filters… filters, then adjust, and then
     video quality, and then you can save it as a preset." A saved look is a RECIPE of values that is re-applied (the plan's pick A, the
     recommended one), not a baked filter: the filter's id and its Strength, every Adjust control that is off zero, and Auto fix. So a
     filter's Strength never fades Adjust, an effect that is improved later improves the saved look with it, and `quality` has a place
     for S20. It belongs to the DEVICE, as his favourites do (localStorage, 60 at most), not to a project.
     ONE VALIDATOR reads every recipe, whatever wrote it. The Adjust keys it keeps are LOOK_ADJ's own, never a copy of the list (a
     control added there is kept here with no second list to forget: the whitelist-drift lesson); each value is held inside its
     control's range; anything it does not know is dropped; and a recipe that would change nothing is not a recipe. The filter's id is
     only ever a key FM.filters.get is asked for (the filter put on a layer carries the id of the definition that was found, never
     this string), so any short id with no space in it is kept: a filter whose id the validator refused would be saved without it,
     and nothing would say so. */
  const LOOKS_KEY = 'fm.sm.looks', LOOKS_MAX = 60, LOOK_NAME_MAX = 40;
  const lookName = s => typeof s === 'string' ? Array.from(s.replace(/\s+/g, ' ').trim()).slice(0, LOOK_NAME_MAX).join('').trim() : '';
  function cleanRecipe(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
    const id = (typeof r.id === 'string' && /^l[a-z0-9]{1,24}$/.test(r.id)) ? r.id : '', name = lookName(r.name);
    if (!id || !name) return null;
    const int = (v, lo, hi) => { const n = Math.round(+v); return ((typeof v === 'number' || typeof v === 'string') && isFinite(n)) ? Math.max(lo, Math.min(hi, n)) : 0; };
    const fid = (typeof r.fid === 'string' && /^[^\s\x00-\x1f\x7f]{1,64}$/.test(r.fid)) ? r.fid : null;
    const src = (r.adjust && typeof r.adjust === 'object' && !Array.isArray(r.adjust)) ? r.adjust : {}, adjust = {};
    LOOK_ADJ.forEach(d => { if (Object.prototype.hasOwnProperty.call(src, d.key)) { const u = int(src[d.key], d.lo, 100); if (u) adjust[d.key] = u; } });
    const auto = int(r.auto, 0, 100);
    if (!fid && !Object.keys(adjust).length && !auto) return null;
    return { id: id, name: name, fid: fid, strength: fid ? (r.strength == null ? 100 : int(r.strength, 0, 100)) : 100, adjust: adjust, auto: auto, quality: {}, v: 1 };
  }
  /* every saved look on this device, newest first, each through the validator; a bad store reads as none */
  S.looksRead = function () {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(LOOKS_KEY) || '[]'); } catch (e) { raw = null; }
    const seen = Object.create(null), list = [];
    (Array.isArray(raw) ? raw : []).forEach(x => { const r = cleanRecipe(x); if (r && !seen[r.id] && list.length < LOOKS_MAX) { seen[r.id] = 1; list.push(r); } });
    return list;
  };
  const looksWrite = list => { try { localStorage.setItem(LOOKS_KEY, JSON.stringify(list)); return true; } catch (e) { return false; } };
  /* a layer's look as a recipe's values, read at the playhead as the panel reads them; null when it has no look */
  S.lookRecipeOf = function (L) {
    const lk = S.lookOf(L);
    if (!lk.filter && !lk.adjust) return null;
    const adjust = {};
    LOOK_ADJ.forEach(d => { const u = S.lookValue(L, d.key); if (u) adjust[d.key] = u; });
    return { fid: lk.filter ? lk.filter.fid : null, strength: lk.filter ? S.lookValue(L, 'strength') : 100, adjust: adjust, auto: S.lookValue(L, 'autofix'), quality: {} };
  };
  /* two looks' values are the same look (a filter's Strength counts only where there is a filter) */
  const sameLook = (a, b) => !!a && !!b && (a.fid || null) === (b.fid || null) && (!a.fid || a.strength === b.strength) && (a.auto || 0) === (b.auto || 0)
    && LOOK_ADJ.every(d => (a.adjust[d.key] || 0) === (b.adjust[d.key] || 0));
  /* any control of the layer's look changes over time (keyed in Full): its values at the playhead are then not the whole of it */
  const lookKeyedAny = L => ['strength', 'autofix'].concat(LOOK_ADJ.map(d => d.key)).some(k => S.lookKeyed(L, k));
  /* THE ONE WRITE of a saved look onto a layer, whole: its filter in the filter's place (a recipe with no filter takes the filter off;
     one whose own filter is gone, `gone`, leaves the filter he has), that filter's Strength, then Adjust and Auto from nothing: the
     Adjust box is emptied WHERE IT STANDS and filled from the recipe (so an effect added after it in Full stays after it), and goes
     only if the recipe leaves it empty. `box` is the recipe's filter made for this layer, or null. The plan runs this on a copy
     first, to know what it would leave. */
  function recipeWrite(L, rec, box, gone) {
    if (!Array.isArray(L.effects)) L.effects = [];
    const now = S.lookOf(L), i = L.effects.indexOf(now.filter);
    if (i >= 0) { if (box) L.effects.splice(i, 1, box); else if (!gone) L.effects.splice(i, 1); }
    else if (box) { const a = L.effects.indexOf(now.adjust); if (a >= 0) L.effects.splice(a, 0, box); else L.effects.push(box); }
    if (box) S.lookApply(L, { kind: 'strength', v: rec.strength });
    if (now.adjust) now.adjust.effects = [];
    LOOK_ADJ.forEach(d => { if (rec.adjust[d.key]) S.lookApply(L, { kind: 'adjust', key: d.key, v: rec.adjust[d.key] }); });
    if (rec.auto) S.lookApply(L, { kind: 'autofix', v: rec.auto });
    const left = S.lookOf(L).adjust;
    if (left && !left.effects.length) L.effects.splice(L.effects.indexOf(left), 1);
  }
  /* Save that layer's look under a name: {ok: true, recipe}, or {ok: false, why} with why 'name' (no name), 'plain' (nothing to save),
     'full' (60 already) or 'storage' (the device would not take it; nothing is changed then). The newest is first. */
  S.lookSave = function (L, name) {
    if (!lookName(name)) return { ok: false, why: 'name' };
    const vals = S.lookRecipeOf(L);
    if (!vals) return { ok: false, why: 'plain' };
    const list = S.looksRead();
    if (list.length >= LOOKS_MAX) return { ok: false, why: 'full' };
    let id = '';
    for (let i = 0; i < 8 && (!id || list.some(x => x.id === id)); i++) id = 'l' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
    const r = cleanRecipe(Object.assign({ id: id, name: name, v: 1 }, vals));
    if (!r || r.fid !== (vals.fid || null)) return { ok: false, why: 'plain' };   // every value at its zero at the playhead; or a filter with no usable id
    return looksWrite([r].concat(list)) ? { ok: true, recipe: r } : { ok: false, why: 'storage' };
  };
  S.lookRename = function (id, name) {
    const list = S.looksRead(), i = list.findIndex(x => x.id === id);
    if (i < 0) return { ok: false, why: 'gone' };
    const r = cleanRecipe(Object.assign({}, list[i], { name: name }));
    if (!r) return { ok: false, why: 'name' };
    list[i] = r;
    return looksWrite(list) ? { ok: true, recipe: r } : { ok: false, why: 'storage' };
  };
  S.lookDelete = function (id) {
    const list = S.looksRead(), keep = list.filter(x => x.id !== id);
    if (keep.length === list.length) return { ok: false, why: 'gone' };
    return looksWrite(keep) ? { ok: true } : { ok: false, why: 'storage' };
  };
  /* the look on that layer IS that saved look, value for value with nothing keyed: its tile then shows pressed */
  S.lookIs = function (L, rec) { const now = L ? S.lookRecipeOf(L) : null; return !!now && !!rec && sameLook(now, rec) && !lookKeyedAny(L); };
  /* the effects a saved look puts on a bare layer, made fresh on each call: its tile's picture is drawn from them (js/fx-thumbs.js
     mountStack). Nothing here touches the project. A look whose own filter is gone gives what is left of it. */
  S.lookRecipeEffects = function (rec) {
    const r = cleanRecipe(rec);
    if (!r) return [];
    const made = (r.fid && FM.filters && FM.filters.makeInstance) ? FM.filters.makeInstance(r.fid, 0) : null;
    const tmp = { effects: [] };
    recipeWrite(tmp, r, made, !!r.fid && !made);
    return tmp.effects;
  };
  /* the name the Save field opens on: "My look 1", or the first number no saved look has */
  S.lookNextName = function () {
    const base = (words().tools || {}).myLook || 'My look', used = S.looksRead().map(r => r.name);
    for (let n = 1; n <= LOOKS_MAX + 1; n++) if (used.indexOf(base + ' ' + n) < 0) return base + ' ' + n;
    return base;
  };
  /* ═══ #1243 S12: LOOK FOR THE WHOLE VIDEO (his words, 8 Nov: "you shouldn't have the look menu on each layer… you want to press add
     and it goes over your entire project immediately… consistent color correction over your project"). Look left the clip's tray and is
     on the project row; it edits ONE layer, the project's LOOK LAYER, marked `sm.look` and made on the first pick (§8.5c, pick first):
       · ROUTE R2 (C S12 change 2, the plan's default, chosen here; a timing probe of R1 against it runs later): a full-frame rect SHAPE
         holding [Backdrop Clone, the filter, Adjust]. Backdrop Clone fills the shape with everything drawn below it and the two boxes grade
         that copy, so EVERY ingredient renders — grain, vignette, light leaks and sharpen too, which an adjustment layer (R1) skips
         (fx-registry ADJ_OK) — and js/compositor.js does not change. Its cost is one full-frame copy a frame. R1 would swap makeLookLayer's
         shape for an adjustment layer, and needs the compositor change C S12 names for those four.
       · WHERE (his pick B): directly above the top-most video or picture (S.lookSlot), so the clips and the pictures on top are graded and
         the titles, captions, shapes and stickers above it keep their own colours. Made, it lifts the titles, captions and shapes that sat
         below that place in front of a clip to just above itself, as a whole-video effect does (liftOverSegment, S10-N1).
       · KEPT OVER THE WHOLE VIDEO, [first clip start, track end], and in its place by S.fitProjectLayers' case 4 (fitLook) after EVERY
         Simple step — never by a write on the switch into Simple. A look that ends early because clips were added in Full says so in the
         panel, with a one-step Fix (S.lookEndsEarly). A look that becomes empty (None with no Adjust, Reset with no filter) goes.
       · THE WRITES are the per-clip Look's (S.lookOf, S.lookApply, a filter fitted by fitToLayer and marked sm 1), on the look layer:
         S.planProjectLook. Each is ONE runner step (one undo step, one collab transaction), never arranging or adopting, so it works in a
         live session; the first one also makes the layer, in that same step, so one Undo takes the whole look away.
       · A CLIP THAT ALREADY CARRIES A SIMPLE LOOK (the tray's Look, before this release) keeps it and keeps rendering. The panel says how
         many there are and offers Remove them: one step that takes off only the Simple-made boxes with an `fid` and the box named Adjust
         (1243-R O5), never Match, an effect, a blur fill, or a filter added in Full (no sm marker).
     No DOM here: js/simple-tools.js draws the panel. */
  const lookMedia = l => !!l && (l.type === 'video' || l.type === 'image') && l.audioOnly !== true && !(l.sm && (l.sm.snd === true || l.sm.look === true));
  /* a member's place in the stack is its outermost group's, so the look never goes in between a group's members */
  function topLevelOf(l, map) { let p = l, n = 0; while (p && p.parent && n++ < 64) { const q = map.get(p.parent); if (!q || q.type !== 'group') break; p = q; } return p; }
  /* WHERE THE LOOK GOES: its index among the layers other than `look` — just above the top-most layer that is (or holds) a video or a
     picture. With no picture at all, the bottom.
     #1383 (13): …AND ABOVE THE TOP-MOST CLIP OF THE CLIP ROW, whatever it is. A clip row holding only a shape put the look under the
     shape: it graded nothing while the line said it was applied. The look colours every clip of the row; the titles, captions and
     shapes over the clips are lifted above it (lookLift) and keep their own colours, as before. `R`: a read of the scene, if the
     caller has one. */
  S.lookSlot = function (look, R) {
    const map = byIdMap(), others = FM.scene.layers.filter(l => l !== look), idx = new Map(others.map((l, i) => [l, i]));
    const RR = R || S.classify(FM.scene), row = id => !!(RR && RR.isMain && RR.isMain(id));
    let best = others.length;
    others.forEach(l => { if (!lookMedia(l) && !row(l.id)) return; const i = idx.get(topLevelOf(l, map)); if (i != null && i < best) best = i; });
    return best;
  };
  /* …and puts it there; true when it moved. One inside a group (moved there in Full) stays where it is. */
  S.lookToSlot = function (look) {
    const arr = FM.scene.layers, at = arr.indexOf(look);
    if (at < 0 || look.parent) return false;
    const j = S.lookSlot(look);
    if (j === at) return false;
    arr.splice(at, 1); arr.splice(j, 0, look);
    return true;
  };
  /* the project's look layer: R.look from a read, else the top-most `sm.look` layer; null when there is none yet */
  S.lookLayer = function (R) {
    if (R) return R.look ? (FM.layerById(FM.scene, R.look) || null) : null;
    return FM.scene.layers.find(l => l && l.sm && l.sm.look === true) || null;
  };
  /* the look layer, built (not yet in the stack): Backdrop Clone first, marked sm 1 */
  function makeLookLayer(w) {
    const P = FM.scene.project, cb = FM.fxRegistry && FM.fxRegistry.makeInstance ? FM.fxRegistry.makeInstance('copybg') : null;
    if (!cb || !w) return null;
    cb.sm = 1;
    const l = FM.makeLayer('shape', { name: 'Look', shape: 'rect', x: P.width / 2, y: P.height / 2, shapeW: P.width, shapeH: P.height, fill: '#000000', start: w.start, duration: w.duration });
    l.effects = [cb];
    return l;
  }
  /* the titles, captions and shapes the new look would grade: below its place, in front of a clip they meet, not inside a group */
  function lookLift(R, look) {
    const L = FM.scene.layers, map = byIdMap(), j = S.lookSlot(look, R);
    return L.slice(j).filter(l => {
      const u = l && R.units[l.id];
      if (!u || R.isMain(l.id) || lookMedia(l)) return false;
      if (!(u.kind === 'text' || u.kind === 'captions' || (u.kind === 'overlay' && l.type === 'shape'))) return false;
      if (!(u.side === 'front' || u.side === 'mixed')) return false;
      const p = l.parent && map.get(l.parent);
      return !(p && p.type === 'group');
    }).map(l => l.id);
  }
  /* CASE 4 of S.fitProjectLayers (1243-R decision 10): the look over [first clip start, track end], in its place. Its keys (a Strength
     keyed in Full) ride the change as a whole-video effect's do. Never a locked or held one (S10-N3); with no clip there is no span and
     only its place is kept. Returns its id when it moved anything. */
  function fitLook(R2, plan, PZ, s, end, span) {
    const l = R2.look ? byIdMap().get(R2.look) : null;
    if (!l || !(l.sm && l.sm.look === true)) return null;
    if (l.locked || (PZ && PZ.heldByOther(l.id))) return null;
    let moved = false;
    if (span) {
      const s0 = +l.start || 0, d0 = +l.duration || 0;
      if (Math.abs(s0 - s) > 1e-9 || Math.abs(s0 + d0 - end) > 1e-9) {
        if (Math.abs(s - s0) > 1e-9) S.shiftKeys(l, s - s0);
        if (d0 > 0) S.mapLayerKeys(l, S.fitMap(s, d0, end - s));
        l.start = s; l.duration = end - s;
        moved = true;
      }
    }
    /* R9 review: when the look moves UP past a title, caption or shape (a picture added over a shape that sits above the look), that
       layer is lifted back to just above the look in this same step, as the making step lifts them (lookLift), so it keeps its own
       colours. Only the ones the move newly covers: one he put under the look himself stays graded. */
    const arr = FM.scene.layers, at0 = arr.indexOf(l), above = new Set(at0 > 0 ? arr.slice(0, at0) : []);
    if (S.lookToSlot(l)) {
      moved = true;
      const map = byIdMap(), up = new Set(lookLift(R2, l).filter(id => { const x = map.get(id); return x && above.has(x) && !(PZ && PZ.heldByOther(id)); }));
      if (up.size) {
        const mv = arr.filter(x => up.has(x.id)), rest = arr.filter(x => !up.has(x.id));
        rest.splice(rest.indexOf(l), 0, ...mv);
        arr.length = 0; Array.prototype.push.apply(arr, rest);
        if (plan && plan.touched) up.forEach(id => plan.touched.add(id));
      }
    }
    if (moved && plan && plan.touched) plan.touched.add(l.id);
    return moved ? l.id : null;
  }
  /* a Simple per-clip look box: a Simple-made filter (it has an fid) or the Simple-made box named Adjust (1243-R O5) */
  const clipLookBox = f => lookBox(f) && ((typeof f.fid === 'string' && !!f.fid) || f.name === ADJ_NAME);
  /* the pictures that carry a Simple per-clip look of their own (the tray's Look, before #1243 S12), the look layer aside */
  S.clipLooks = function () {
    return FM.scene.layers.filter(l => l && !(l.sm && l.sm.look === true) && (l.type === 'video' || l.type === 'image') && Array.isArray(l.effects) && l.effects.some(clipLookBox));
  };
  /* the look no longer covers the whole video (clips added or moved in Full; on every Simple step fitLook keeps it), at either end.
     Never for a look locked in Full or held by a friend (R9 review): fitLook would not move it, so Fix could only say it did */
  S.lookEndsEarly = function (R) {
    const L = S.lookLayer(R), w = R ? S.segmentWhole(R) : null;
    if (!L || !w) return false;
    const C = FM.collab, PZ = C && C.active && C.presence && C.presence.heldByOther ? C.presence : null;
    if (L.locked || (PZ && PZ.heldByOther(L.id))) return false;
    const s = +L.start || 0, e = s + (+L.duration || 0);
    return Math.abs(s - w.start) > R.eps || Math.abs(e - (w.start + w.duration)) > R.eps;
  };
  /* #1383 (12): WHAT LOOK AND THE PROJECT ROW'S EFFECTS WOULD REFUSE, ASKED BEFORE THEY OPEN. They opened onto everything in a project
     with no clip and only a tap refused. The same questions S.planProjectLook and S.planAddEffect ask: 'lookNoClip' with no clip to go
     over and no look on (a look that is on can still be changed or taken off), 'segmentNoClip' with no clip; '' when they can open. */
  S.openRefusal = function (kind) {
    const R = S.classify(FM.scene), w = S.segmentWhole(R);
    if (kind === 'look') return (!w && !(R.look && FM.layerById(FM.scene, R.look))) ? 'lookNoClip' : '';
    if (kind === 'effects') return w ? '' : 'segmentNoClip';
    return '';
  };
  function projectLookPlan(label, cur) {
    const plan = newPlan(label);
    plan.arranges = false; plan.adopts = false;
    if (cur) plan.touched.add(cur.id);
    return plan;
  }
  /* REMOVE THEM: every clip's Simple per-clip look off, in ONE step */
  function planClipLooksOff() {
    const list = S.clipLooks();
    if (!list.length) return refusePlan('nothingChanged');
    const plan = newPlan('Remove clip looks'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    list.forEach(l => plan.touched.add(l.id));
    plan.writes.push(() => { list.forEach(l => { if (Array.isArray(l.effects)) l.effects = l.effects.filter(f => !clipLookBox(f)); }); });
    plan.live = line('clipLooksOff', list.length);
    return plan;
  }
  /* op: {kind: 'filter', fid} (null: None), {kind: 'strength', v}, {kind: 'adjust', key, v}, {kind: 'reset'} — what the per-clip Look
     took — {kind: 'auto', on} and {kind: 'autofix', v} (#1243 S19), {kind: 'recipe', id} (#1243 S18: one of his saved looks, whole),
     and {kind: 'clipsOff'} (Remove them) and {kind: 'fix'} (Fix, for a look that ends early). */
  S.planProjectLook = function (R, op) {
    if (!op || typeof op !== 'object') return refusePlan('gone');
    if (op.kind === 'clipsOff') return planClipLooksOff();
    const map = byIdMap(), cur = R.look ? (map.get(R.look) || null) : null, w = S.segmentWhole(R);
    if (op.kind === 'fix') {
      if (!cur || !S.lookEndsEarly(R)) return refusePlan('nothingChanged');
      const plan = projectLookPlan('Fit look', cur);
      plan.writes.push(() => { fitLook(R, plan, null, w.start, w.start + w.duration, true); });
      plan.live = line('lookFitted');
      return plan;
    }
    if (!cur && !w) return refusePlan('lookNoClip');
    const lk = S.lookOf(cur), tw = (words().tools || {});
    let label = 'Change look', live = '', box = null, empty = false, rec = null, recGone = false;
    if (op.kind === 'filter') {
      const want = op.fid || null;
      if ((lk.filter ? lk.filter.fid : null) === want) return refusePlan('nothingChanged');
      empty = !want && !lk.adjust;
    } else if (op.kind === 'strength') {
      if (!lk.filter) return refusePlan('nothingChanged');
      if (S.lookValue(cur, 'strength') === Math.round(+op.v || 0) && !S.lookKeyed(cur, 'strength')) return refusePlan('nothingChanged');
      label = 'Look strength'; live = line('lookStrengthSet', Math.round(+op.v || 0));
    } else if (op.kind === 'reset') {
      if (!lk.adjust) return refusePlan('nothingChanged');
      label = 'Reset adjust'; live = line('adjustReset'); empty = !lk.filter;
    } else if (op.kind === 'adjust') {
      const d = adjDef(op.key);
      if (!d) return refusePlan('gone');
      if (S.lookValue(cur, d.key) === Math.round(+op.v || 0) && !S.lookKeyed(cur, d.key)) return refusePlan('nothingChanged');
      label = 'Adjust'; live = line('adjustSet', tw[d.word] || d.key, Math.round(+op.v || 0));
      empty = lookEmptied(cur, op);   // its last control back at zero (a shared effect counts every control on it)
    } else if (op.kind === 'auto' || op.kind === 'autofix') {
      const v = op.kind === 'auto' ? (op.on ? 100 : 0) : Math.max(0, Math.min(100, Math.round(+op.v || 0)));
      if (S.lookValue(cur, 'autofix') === v && !S.lookKeyed(cur, 'autofix')) return refusePlan('nothingChanged');
      label = 'Auto adjust'; live = !v ? line('autoOff') : (op.kind === 'auto' ? line('autoOn') : line('autoFixSet', v));
      empty = lookEmptied(cur, op);
    } else if (op.kind === 'recipe') {
      /* #1243 S18: one of his saved looks, the whole of it, in this ONE step */
      rec = S.looksRead().filter(x => x.id === op.id)[0] || null;
      if (!rec) return refusePlan('lookSavedGone');
      label = 'Saved look';
    } else return refusePlan('gone');
    const L = cur || makeLookLayer(w);
    if (!L) return refusePlan('lookUnsuitedAll');
    if (op.kind === 'recipe') {
      if (rec.fid) {
        const made = FM.filters && FM.filters.makeInstance ? FM.filters.makeInstance(rec.fid, +L.start || 0) : null;
        box = (made && FM.fxRegistry) ? FM.fxRegistry.fitToLayer(made, L) : null;
        if (box) box.sm = 1; else recGone = true;   // a filter of his own that he has since deleted: the rest of the look still applies
      }
      if (recGone && !Object.keys(rec.adjust).length && !rec.auto) return refusePlan('lookSavedNoFilter');   // and it held nothing else
      /* what it would leave, worked out on a copy: nothing at all is refused (none of it could be made here), and so is the look
         that is already there, value for value, with nothing keyed */
      const copy = x => JSON.parse(JSON.stringify(x, FM.jsonReplacer));
      const sim = { effects: copy(Array.isArray(L.effects) ? L.effects : []) };
      recipeWrite(sim, rec, box ? copy(box) : null, recGone);
      const was = cur ? S.lookRecipeOf(cur) : null, then = S.lookRecipeOf(sim);
      if (!then) return refusePlan('lookUnsuitedAll');
      if (was && sameLook(was, then) && !lookKeyedAny(cur)) return refusePlan('nothingChanged');
      live = recGone ? line('lookRecipeNoFilter') : line('lookSetAll', rec.name);
    }
    if (op.kind === 'filter') {
      if (op.fid) {
        const def = FM.filters && FM.filters.get ? FM.filters.get(op.fid) : null;
        const made = FM.filters && FM.filters.makeInstance ? FM.filters.makeInstance(op.fid, +L.start || 0) : null;
        box = (made && FM.fxRegistry) ? FM.fxRegistry.fitToLayer(made, L) : null;
        if (!box) return refusePlan('lookUnsuitedAll');
        box.sm = 1;
        live = line('lookSetAll', String((def && def.name) || box.name || op.fid));
      } else live = line('lookOffAll');
    }
    const plan = projectLookPlan(label, cur);
    if (!cur) {
      const lift = lookLift(R, L);
      lift.forEach(id => plan.touched.add(id));
      plan.pre.push(async () => {
        S.setFlag(L, 'stay', true); S.setFlag(L, 'look', true);
        S.insertAt(L, S.lookSlot(L));
        const up = lift.filter(id => FM.layerById(FM.scene, id));
        if (up.length) FM.moveLayers(up, L.id);   // just above the look, in their own order
      });
    }
    plan.writes.push(() => {
      if (!Array.isArray(L.effects)) L.effects = [];
      if (op.kind === 'filter') {
        const now = S.lookOf(L), i = L.effects.indexOf(now.filter);
        if (i >= 0) { if (box) L.effects.splice(i, 1, box); else L.effects.splice(i, 1); }
        else if (box) { const a = L.effects.indexOf(now.adjust); if (a >= 0) L.effects.splice(a, 0, box); else L.effects.push(box); }
      } else if (op.kind === 'recipe') recipeWrite(L, rec, box, recGone);
      else S.lookApply(L, op);
    });
    /* nothing left to grade: the layer goes with the step (an empty look is a full-frame copy a frame for nothing) */
    if (cur && empty) plan.removes.add(cur.id);
    plan.live = live;
    /* #1243 S18: a saved look whose filter is gone does LESS than his tap asked (the rest of it applies), so that is said in the line
       he sees, not only to a screen reader, as a delete that took a look with it does above. (plan.live is the quiet line.) */
    if (op.kind === 'recipe' && recGone) { plan.say = live; plan.live = null; }
    return plan;
  };
  const projectLookLabel = op => !op ? 'Change look' : op.kind === 'strength' ? 'Look strength' : op.kind === 'reset' ? 'Reset adjust'
    : op.kind === 'adjust' ? 'Adjust' : (op.kind === 'auto' || op.kind === 'autofix') ? 'Auto adjust' : op.kind === 'recipe' ? 'Saved look' : op.kind === 'clipsOff' ? 'Remove clip looks' : op.kind === 'fix' ? 'Fit look' : 'Change look';
  Object.assign(S.cmd, {
    projectLook(op) { return S.edit(projectLookLabel(op), R => S.planProjectLook(R, op)); }
  });

  /* ═══ PHASE 3 · CAPTIONS (queue 980; DESIGN §8.5 the Captions tool "Type captions · Find speech · Style" and the caption-track tray
     "Edit lines · Style · Find speech · Follows the clips / Stays with the sound · 🗑", §3.5 riders and "a caption track stays with the
     sound it was timed from", §12.3, §8.7 "it finds WHEN people speak; you type the words"). A caption track in Simple is exactly the
     layer Full's Add → Captions makes (FM.addCaptionLayer's look: a text layer with `captions`, its plate on, wrapped in the frame), so
     Full shows it as an ordinary caption track with its cue list. What makes it Simple's is only how it is made and where it goes:
       · TYPE CAPTIONS adds ONE line at the playhead, to the caption track whose window holds the playhead, or to a NEW track sized to
         the whole clip row (§3.5: R.main[0].start to R.trackEnd, never P.duration), so a track over two or more clips RIDES the clips
         cue by cue (release 2.4's riderPlan) and one over a single clip FOLLOWS it. The new line never runs past the clip it was typed
         on, so a move of that clip never has to split it. The real text editor then opens on it (one text-entry surface, as Full's
         cue list does: js/captions.js), so the words he types are never markup.
       · FIND SPEECH listens BEFORE the runner (§3.7: no long decode inside a step a refusal could undo; the switch is held shut through
         S.reading, as an add's file read is): the selected clip or sound if it has sound; otherwise every clip on the clip row, and only
         if none of them has talking, the other sounds one at a time. Then ONE step writes the lines at the speech it found, in the
         track's own seconds. A new track lies on the one clip that spoke (a follower: it moves with it), or over the clip row (a rider)
         when several did; when the only sound that spoke is NOT a clip and stays put (a voice-over, a song), the track is marked
         sm.stay in the same step, so it stays with that sound when clips move (§3.5, §12.3, §13 #38). Nothing found: a line, nothing
         written, no step.
       · FOLLOWS THE CLIPS / STAYS WITH THE SOUND is the track's sm.stay, one step each way.
     Every step here is a look-and-words edit: never arranging, never adopting, so it works with a friend in (D14 A). Words are user data:
     nothing here builds markup. */
  const capLook = (start, duration) => {
    const P = FM.scene.project || {}, W = +P.width || 1080, H = +P.height || 1920;
    const L = FM.makeLayer('text', { name: 'Captions', x: W / 2, y: Math.round(H * 0.82), fontSize: Math.round(H / 22), start: start, duration: duration });
    L.captions = []; L.text = ''; L.captionBg = true;
    if (FM.captions && FM.captions.giveWrap) FM.captions.giveWrap(L);
    return L;
  };
  /* the caption track whose window holds t (the top-most), or null */
  S.captionTrackAt = function (t) {
    const MC = minCue();
    return FM.scene.layers.find(l => isCaptionTrack(l) && l.visible !== false && (+l.start || 0) - 1e-6 <= t && t < (+l.start || 0) + (+l.duration || 0) - MC + 1e-9) || null;
  };
  /* TYPE CAPTIONS / a new line: at t, in the track o.id or the one under t, else a new track over the clip row */
  S.planCaptionAdd = function (R, t, o) {
    o = o || {};
    const map = byIdMap(), MC = minCue(), P = FM.scene.project || {}, clips = R.main.filter(e => !e.slot);
    let T = o.id ? map.get(o.id) : null;
    if (o.id && !isCaptionTrack(T)) return refusePlan('gone');
    if (!T) T = S.captionTrackAt(t);
    const made = !T;
    let s0, d0;
    if (made) {
      if (clips.length) { s0 = R.main[0].start; d0 = R.trackEnd - s0; }
      else { s0 = 0; d0 = +P.duration > 0 ? +P.duration : 5; }
      s0 = Math.max(0, s0); d0 = Math.max(MC, d0);
    } else { s0 = +T.start || 0; d0 = +T.duration || 0; }
    if (!(d0 >= MC - 1e-9)) return refusePlan('failed');
    /* at the playhead; past the end of the track, over its last two seconds (a line, not a 0.1 s flash at the very end) */
    const at = (+t || 0) >= s0 + d0 - MC ? Math.max(s0, s0 + d0 - 2) : Math.max(s0, +t || 0);
    /* #1383 (4): a new line never goes over another one. Where addCue could only do that it refuses, so the step is refused
       here, before anything is written, rather than saying a line was added when none was */
    if (!made && FM.captions && FM.captions.cueRoom && !FM.captions.cueRoom(T, +(at - s0).toFixed(3))) return refusePlan('nothingChanged');
    const under = S.mainAtTime(R, at), capEnd = under ? Math.min(under.end, s0 + d0) : s0 + d0;
    const plan = newPlan('Add caption'); plan.arranges = false; plan.adopts = false;
    if (!made) plan.touched.add(T.id);
    plan.pre.push(async () => {
      const L = made ? S.insertAt(capLook(s0, d0), 0) : T;   // §3.6.1: a caption track goes above every layer it overlaps
      const i = FM.captions.addCue(L, +(at - (+L.start || 0)).toFixed(3), '');
      const cue = L.captions[i], endL = capEnd - (+L.start || 0);
      /* a line typed on a clip ends with that clip (when there is room for one), so moving the clip never has to cut it in two */
      if (cue && cue.end > endL + 1e-6 && endL - cue.start >= MC - 1e-9) cue.end = +endL.toFixed(3);
      plan.selectId = L.id; plan.typeInto = { id: L.id, cue: cue };
    });
    /* …then the real text editor on that line, the playhead inside it (the editor binds to the line under the playhead) */
    plan.after = () => {
      const ti = plan.typeInto, L = ti && FM.layerById(FM.scene, ti.id), c = ti && ti.cue;
      if (!L || !c) return;
      if (FM.scrubTime) FM.scrubTime((+L.start || 0) + c.start + Math.min(0.05, (c.end - c.start) / 2), true);
      if (FM.textEdit && FM.textEdit.start) FM.textEdit.start(L.id, { selectAll: true });
    };
    plan.live = line('captionAdded');
    return plan;
  };
  /* ✕ on a line of Edit lines: the line found by what it is (its times and words when the row was drawn), never by its place */
  S.planCaptionRemove = function (R, id, cue) {
    const map = byIdMap(), T = map.get(id);
    if (!isCaptionTrack(T) || !cue) return refusePlan('gone');
    const k = T.captions.findIndex(c => c && Math.abs((+c.start || 0) - (+cue.start || 0)) < 1e-6 && Math.abs((+c.end || 0) - (+cue.end || 0)) < 1e-6 && String(c.text == null ? '' : c.text) === String(cue.text == null ? '' : cue.text));
    if (k < 0) return refusePlan('nothingChanged');
    const gone = T.captions[k];   // held by itself: the text editor's flush before the step can drop a blank line and move the rest up
    const plan = newPlan('Remove caption'); plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(id);
    plan.writes.push(() => { const j = T.captions.indexOf(gone); if (j >= 0) T.captions.splice(j, 1); });
    plan.live = line('captionRemoved');
    return plan;
  };
  /* FOLLOWS THE CLIPS / STAYS WITH THE SOUND: the track's sm.stay (an `sm` flag write, rider-only for the lock, §3.7, as Stay put) */
  S.planCaptionStay = function (R, id, on) {
    const map = byIdMap(), T = map.get(id);
    if (!isCaptionTrack(T)) return refusePlan('gone');
    if (!!(T.sm && T.sm.stay) === !!on) return refusePlan('nothingChanged');
    const plan = newPlan(on ? 'Captions stay with the sound' : 'Captions follow the clips'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    plan.post.push(() => { S.setFlag(T, 'stay', !!on); });
    plan.live = line(on ? 'capStays' : 'capFollows');
    return plan;
  };

  /* ── FIND SPEECH ── */
  const speechHas = l => !!l && l.type === 'video' && !!(FM.media && FM.media.get && FM.media.get(l.id) && FM.media.get(l.id).file) && !(FM.hasAudioTrack && FM.hasAudioTrack(l) === false);
  /* What to listen to. o.from: the item selected when Find speech was pressed (a clip or sound with sound: that one only, his pick is
     respected); o.trackId (the tray's Find speech): the sounds under that track's window. Otherwise: `group` = every clip on the clip
     row that has sound, in order (all of them are listened to), `rest` = the other sounds, tried one at a time only if the clips have no
     talking. Read-only. */
  S.speechSources = function (R, o) {
    o = o || {};
    const map = byIdMap(), from = o.from ? map.get(o.from) : null;
    if (from && !isCaptionTrack(from) && speechHas(from)) return { only: from.id, group: [], rest: [], trackId: null };
    const T = o.trackId ? map.get(o.trackId) : (isCaptionTrack(from) ? from : null);
    const lo = T ? (+T.start || 0) : -Infinity, hi = T ? lo + (+T.duration || 0) : Infinity;
    const inWin = l => (+l.start || 0) < hi - 1e-9 && (+l.start || 0) + (+l.duration || 0) > lo + 1e-9;
    const all = FM.scene.layers.filter(l => speechHas(l) && inWin(l));
    const group = R.main.filter(e => !e.slot).map(e => map.get(e.id)).filter(l => l && all.indexOf(l) >= 0).map(l => l.id);
    const rest = all.filter(l => group.indexOf(l.id) < 0).sort((a, b) => (+a.start || 0) - (+b.start || 0)).map(l => l.id);
    return { only: null, group: group, rest: rest, trackId: T ? T.id : null };
  };
  /* The speech a listen found (source seconds) in project time, through FM.captions.segmentToLocal against a window at 0: what the clip
     really plays (its trim, speed and direction), as Full's Detect speech maps it. Mapped from the layers as they are NOW, so a clip
     moved while it listened still gets its lines in the right place. */
  S.speechSpans = function (parts, map) {
    map = map || byIdMap();
    const C = FM.captions, MC = minCue(), out = [];
    if (!C || !C.segmentToLocal) return out;
    (parts || []).forEach(p => {
      const L = map.get(p.id);
      if (!L) return;
      (p.segs || []).forEach(s => {
        const r = C.segmentToLocal({ start: 0 }, L, +s.start, +s.end);
        if (r && isFinite(r.a) && isFinite(r.b) && r.b - r.a >= MC - 1e-9) out.push({ a: Math.max(0, r.a), b: r.b, src: p.id });
      });
    });
    return out.sort((x, y) => x.a - y.a || x.b - y.b);
  };
  /* a sound that is not a clip and stays put: pinned, or with no clip to follow (a song that runs long) — §3.5 */
  const staysPut = (R, L) => !!L && !R.isMain(L.id) && (!!(L.sm && L.sm.stay) || !(R.units[L.id] && R.units[L.id].host));
  S.planFindSpeech = function (R, job) {
    const map = byIdMap(), MC = minCue(), clips = R.main.filter(e => !e.slot);
    const spans = S.speechSpans(job && job.parts, map);
    if (!spans.length) return refusePlan('speechMoved');
    const srcs = Array.from(new Set(spans.map(s => s.src))), mains = srcs.filter(id => R.isMain(id));
    /* review L2-1 (11 Nov): the Stay put this writes is read from the LINKED classify, so a track found with the links off is pinned only
       when it would be with them on (links off is a read, never written into an item) */
    const RL = R.unlinked ? S.classify(FM.scene, { linked: true }) : R;
    const stays = !mains.length && srcs.every(id => staysPut(RL, map.get(id)));
    let T = job.trackId ? map.get(job.trackId) : null;
    if (job.trackId && !isCaptionTrack(T)) return refusePlan('gone');
    let s0, e0;
    if (T) { s0 = +T.start || 0; e0 = s0 + (+T.duration || 0); }
    else if (srcs.length === 1) { const L = map.get(srcs[0]); s0 = Math.max(0, +L.start || 0); e0 = (+L.start || 0) + (+L.duration || 0); }
    else if (mains.length && clips.length) { s0 = Math.min(clips[0].start, spans[0].a); e0 = Math.max(R.trackEnd, Math.max.apply(null, spans.map(s => s.b))); }
    else { s0 = Math.min.apply(null, srcs.map(id => +map.get(id).start || 0)); e0 = Math.max.apply(null, srcs.map(id => (+map.get(id).start || 0) + (+map.get(id).duration || 0))); }
    s0 = Math.max(0, s0);
    if (!(e0 - s0 >= MC - 1e-9)) return refusePlan('speechMoved');
    const cues = [];
    spans.forEach(sp => { const a = Math.max(sp.a, s0), b = Math.min(sp.b, e0); if (b - a >= MC - 1e-9) cues.push({ start: +(a - s0).toFixed(3), end: +(b - s0).toFixed(3), text: '' }); });
    if (!cues.length) return refusePlan('speechNotHere');
    const plan = newPlan('Find speech'); plan.arranges = false; plan.adopts = false;
    if (T) plan.touched.add(T.id);
    plan.pre.push(async () => {
      /* re-listening on a track he has typed into: each old line's words go to the new line that overlaps it most (FM.captions.detect's
         rule). Read HERE, after the runner has flushed an open text editor, so words typed a moment ago are carried too. */
      if (T) {
        const old = FM.captions.cues(T).filter(c => c && String(c.text == null ? '' : c.text).trim()), used = new Set();
        cues.forEach(c => {
          let best = -1, ov0 = 0;
          old.forEach((q, i) => { if (used.has(i)) return; const ov = Math.min(c.end, q.end) - Math.max(c.start, q.start); if (ov > ov0) { ov0 = ov; best = i; } });
          if (best >= 0) { c.text = String(old[best].text); if (Array.isArray(old[best].words)) c.words = clone(old[best].words); used.add(best); }
        });
      }
      const L = T || S.insertAt(capLook(s0, e0 - s0), 0);
      L.captions = cues; L.text = '';
      FM.captions.normalize(L);
      if (stays) S.setFlag(L, 'stay', true);
      plan.selectId = L.id;
    });
    const from = srcs.length === 1 ? S.itemWord(map.get(srcs[0]), R) : line('theClips');
    /* said in #sm-say, not only to a screen reader: it is the answer to seconds of listening, and it says what is left to do (§8.7) */
    plan.say = stays ? line('speechStays', cues.length, from) : line('speechFound', cues.length, from);
    return plan;
  };
  let hearing = false;
  S.hearing = () => hearing;
  async function hearOne(L, onP) {
    const m = FM.media && FM.media.get ? FM.media.get(L.id) : null;
    if (!m || !m.file) throw new Error('that clip has no media file');
    if (!FM.decodeAudio || !FM.detectSpeech) throw new Error('speech detection unavailable');
    const buf = await FM.decodeAudio(m.file, { rate: 8000 });   // 8 kHz, as Full's Detect speech (a full-rate decode of 20 minutes killed the tab)
    if (!buf) throw new Error('no decodable audio in that clip');
    const res = await FM.detectSpeech(buf, { onProgress: onP });
    const segs = (res && Array.isArray(res.segments) ? res.segments : []).map(s => ({ start: +s.start, end: +s.end })).filter(s => isFinite(s.start) && isFinite(s.end) && s.end > s.start);
    return { id: L.id, segs: segs, stats: (res && res.stats) || {} };
  }
  /* FIND SPEECH, the tap: listen first (no runner, the switch held shut), then ONE step. o: { from, trackId } (S.speechSources). */
  S.findSpeech = async function (o) {
    if (hearing) { S.say(line('listeningBusy')); return false; }
    const R0 = S.read(FM.scene), src = S.speechSources(R0, o), map0 = byIdMap();
    const queue = src.only ? [src.only] : src.group.concat(src.rest);
    if (!queue.length) { S.say(line('noSoundHere'), { refusal: 'noSound' }); return false; }
    const pid = FM.startedIn ? FM.startedIn() : null;
    const nameOf = id => S.itemWord(map0.get(id), R0) || line('theClips');
    hearing = true; S.reading++;
    let found = [], heard = 0, tried = [], failed = null, musicLike = false;
    try {
      const listen = async (ids, k0, n) => {
        const out = [];
        for (let k = 0; k < ids.length; k++) {
          const L = map0.get(ids[k]);
          if (!L) continue;
          let last = -1;
          S.say(line('listening', 0, k0 + k + 1, n), { ms: 120000 });
          try {
            const r = await hearOne(L, p => { const pc = Math.round((+p || 0) * 100); if (pc >= last + 5) { last = pc; S.say(line('listening', pc, k0 + k + 1, n), { ms: 120000 }); } });
            heard++; tried.push(L.id);
            if (r.stats && typeof r.stats.clipDbStd === 'number' && r.stats.clipDbStd < 3) musicLike = true;   // a voice swings the level, music does not (js/captions.js, #152)
            if (r.segs.length) out.push(r);
          } catch (e) {
            if (!failed) failed = { id: L.id, err: e };
            if (FM.reportError) { try { FM.reportError('finding speech for captions', e); } catch (x) {} }
          }
        }
        return out;
      };
      if (src.only) found = await listen([src.only], 0, 1);
      else {
        const n = src.group.length + src.rest.length;
        found = await listen(src.group, 0, n);
        /* the clips had no talking: the other sounds, one at a time, the first that speaks */
        if (!S.speechSpans(found).length) {
          found = [];
          for (let k = 0; k < src.rest.length && !found.length; k++) {
            const got = await listen([src.rest[k]], src.group.length + k, n);
            if (S.speechSpans(got).length) found = got;
          }
        }
      }
    } finally { hearing = false; S.reading--; }
    if (FM.stillIn && !FM.stillIn(pid)) return false;   // he went to another project while it listened: nothing lands in the wrong one
    if (FM.simpleTimeline && FM.simpleTimeline.clearSay) FM.simpleTimeline.clearSay();
    if (!S.speechSpans(found).length) {
      const who = src.only ? nameOf(src.only) : (tried.length === 1 ? nameOf(tried[0]) : (src.group.length > 1 ? line('theClips') : nameOf(queue[0])));
      if (!heard && failed) S.say(line('speechFailed', nameOf(failed.id)), { refusal: 'speechFailed' });
      else S.say(musicLike && (src.only || tried.length === 1) ? line('noSpeechMusic', who) : line('noSpeech', who), { refusal: 'noSpeech' });
      return false;
    }
    const parts = found.map(r => ({ id: r.id, segs: r.segs }));
    return S.edit('Find speech', R => S.planFindSpeech(R, { parts: parts, trackId: src.trackId }));
  };
  Object.assign(S.cmd, {
    captionAdd(o) { const t = FM.time || 0; return S.edit('Add caption', R => S.planCaptionAdd(R, t, o)); },
    captionRemove(id, cue) { return S.edit('Remove caption', R => S.planCaptionRemove(R, id, cue)); },
    captionStay(id, on) { return S.edit(on ? 'Captions stay with the sound' : 'Captions follow the clips', R => S.planCaptionStay(R, id, on)); },
    findSpeech(o) { return S.findSpeech(o); }
  });

  /* ═══ PHASE 3 · EFFECT SEGMENTS (queue 980; DESIGN §8.5c items 1, 2 and 4, §4.3 "Effect segments stay inside their clip", §3.6.1
     the effect band, §8.5 the Effect segment tray "Change effect · Strength · Stay put · 🗑"). A segment is an ORDINARY ADJUSTMENT
     LAYER holding ONE whole-frame grade (an ADJ_OK effect, js/fx-registry.js) over a stretch of one clip:
       · MADE ON THE PICK (§8.5c item 1): nothing is written until an effect is chosen, and the layer and its effect are ONE step.
         FM.addEffectSegment builds the layer with `effects: [inst]` only; FM.addAdjustmentLayer's seeded grade is never used.
       · WHERE: since #1243 S10 (1243-R decision 10) the project row's pick covers THE WHOLE VIDEO, pinned and marked `sm.whole`, and
         S.fitProjectLayers keeps it there (S.segmentWhole, planAddEffect below). Before S10 it went at the playhead for min(3 s, what
         is left of the clip under it) (§4.3, S.segmentWhere, kept for one stretch): such a segment — and one made in Full over a stretch
         of a clip — starts on its clip and ends inside it, and Phase 2's start rule makes it that clip's follower: it moves with the
         clip (delete, insert, reorder, speed), and every command that shortens the clip clamps it (planTrimTail / planTrimHead /
         planSpeed / planReplace).
       · IN THE STACK (§3.6.1, the effect band): directly above the top-most main clip it overlaps, so it grades the clip row and
         never a title or an overlay above it; a whole-video one first lifts the titles and overlays that sat between the clips above
         itself (planAddEffect, the S10 review's N1).
       · MARKED (§8.5c item 4): the effect carries sm 1 (the Phase 1 marker the sanitiser keeps). The layer is Full's own plain
         "Adjustment" layer with no new key but Simple's `sm` (S10: stay and whole), which Full never reads, so Full shows the
         adjustment layer it is.
     STRENGTH is the layer's own opacity (an adjustment layer blends its grade by it, js/compositor.js applyAdjustment), moved as a
     whole by FM.shiftProp, so a keyed opacity keeps its key count (§8.5: a Simple row never adds a keyframe). CHANGE EFFECT swaps
     the one effect where it stands. DELETE takes the layer away. Each is ONE runner step (one undo step, one collab transaction),
     never arranging and never adopting: none moves anything that exists, so all of them work with a friend in the session (D14 A).
     No DOM here: js/simple-tools.js draws the picker and the tray. */
  const SEG_LEN = 3;
  const segOk = type => {
    const X = FM.fxRegistry, e = X && X.get ? X.get(type) : null;
    return !!(e && !e.hidden && X.gates && X.gates().adjOk.indexOf(type) >= 0);
  };
  S.segmentOk = segOk;
  /* #1243 S10 change 4, NO NO-OP TILES (his "sometimes it doesn't even work"): every tile the project row's picker offers must visibly
     change the picture at its default — the suite's self-test adds each one through this list and wants a mean of 2 levels in 255 over a
     sample frame. Measured 9 Nov, two ADJ_OK effects change nothing there, and they leave SIMPLE's picker only (the project row's and
     Change effect's, which share this list). Full's browser offers them as before, segOk still takes them, and a segment that already
     holds one keeps it:
       · Glow is drawn as drop-shadows, a halo around what is drawn; a segment grades the whole frame, which is opaque, so the halo lies
         behind the picture and never shows (0.00 levels, at every time). No default can bring it out.
       · Auto Grade corrects a picture that came out flat or tinted and rightly leaves a good one alone (0.00 levels on the sample frame,
         which holds its own black, white and greys) — a one-tap tile that does nothing on good footage is exactly what S10 is about;
         1243-R O3 puts Auto with Adjust, not Effects. */
  const SEG_NOOP = { glow: 1, autograde: 1 };
  /* the grades a segment can be, in the order Full's effects browser lists them: its categories, then each one's own order */
  S.segmentEffects = function () {
    const X = FM.fxRegistry, out = [];
    if (!X || !X.categories || !X.byCategory) return out;
    (X.categories() || []).forEach(c => (X.byCategory(c.key) || []).forEach(e => { if (e && segOk(e.type) && !SEG_NOOP[e.type]) out.push(e); }));
    return out;
  };
  /* the segment's one effect: its only entry, when that is a plain effect. A filter box, or a Full-made layer holding several,
     has no single effect to change: the tray leaves Change effect out there, and More opens Full's panel for it. */
  S.segmentEffect = function (L) {
    const fx = (L && Array.isArray(L.effects)) ? L.effects : [];
    if (fx.length !== 1 || !fx[0] || typeof fx[0].type !== 'string' || (FM.isFxContainer && FM.isFxContainer(fx[0]))) return null;
    return fx[0];
  };
  /* Strength in percent, read at the playhead, and whether it changes over time (keyed in Full) */
  S.segmentStrength = function (L) {
    const op = L && L.transform ? L.transform.opacity : 1;
    const v = op == null ? 1 : FM.evalProp(op, FM.time || 0);
    return Math.round(Math.max(0, Math.min(1, isFinite(v) ? v : 1)) * 100);
  };
  S.segmentKeyed = function (L) { return !!(L && L.transform && FM.isAnimated(L.transform.opacity)); };
  /* THE ONE WRITE for Strength: the runner's plan calls it, and the Strength row calls it on the live layer while a finger is on the
     slider (a preview the row takes back, to the byte, before the one step runs). Returns true when it wrote. */
  S.segmentStrengthApply = function (L, pct) {
    if (!L || !L.transform || typeof L.transform !== 'object') return false;
    FM.shiftProp(L.transform, 'opacity', Math.max(0, Math.min(1, (+pct || 0) / 100)), FM.time || 0, { min: 0, max: 1 });
    return true;
  };
  /* WHERE A NEW SEGMENT GOES (§4.3): { start, duration, host } with host the main entry it starts on; null with no clip at all */
  S.segmentWhere = function (R, t) {
    const ml = MINLEN(), clips = R.main.filter(e => !e.slot);
    if (!clips.length) return null;
    const last = clips[clips.length - 1];
    const at = (e, s) => ({ start: s, duration: Math.min(SEG_LEN, e.end - s), host: e });
    if (t >= R.trackEnd - ml) return at(last, Math.max(last.start, last.end - SEG_LEN));
    const hit = S.mainAtTime(R, t);
    if (hit && hit.end - t >= ml) return at(hit, Math.max(hit.start, t));
    const next = clips.filter(e => e !== hit && e.start >= t - R.eps)[0];   // in a gap, on a card, or too near the clip's end
    return next ? at(next, next.start) : at(last, Math.max(last.start, last.end - SEG_LEN));
  };
  /* §3.6.1 the effect band: the slot of the top-most main clip it overlaps (index 0 is the top), so the new layer sits just above it */
  function segmentSlot(R, s, e) {
    const L = FM.scene.layers;
    for (let i = 0; i < L.length; i++) if (R.isMain(L[i].id) && overlaps(L[i], s, e)) return i;
    return 0;
  }
  /* THE BUILDER (§8.5c item 1): an adjustment layer holding exactly `inst`, from `start` for `len` seconds, put at `slot` in the
     stack. No commit and no selection: the runner's step does both, so the layer and its effect are one undo step. */
  FM.addEffectSegment = function (inst, start, len, slot) {
    const P = FM.scene.project;
    const l = FM.makeLayer('adjustment', { name: 'Adjustment', x: P.width / 2, y: P.height / 2, start: start, duration: len });
    l.effects = [inst];
    return S.insertAt(l, slot == null ? 0 : slot);
  };
  function segTarget(R, id, map) {
    const L = map.get(id), u = R.units[id];
    return (L && L.type === 'adjustment' && u && u.kind === 'effect') ? L : null;
  }
  function segPlan(label, id) {
    const plan = newPlan(label);
    plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(id); plan.pulse = [id];
    return plan;
  }
  const segName = type => { const e = FM.fxRegistry && FM.fxRegistry.get(type); return String((e && e.label) || type); };
  /* #1243 S10 (his words, 8 Nov: "I just added an effect and it doesn't add it to the whole thing. It just added it to one section"):
     WHERE THE PROJECT ROW'S EFFECT GOES — the whole video, [first clip start, track end]; null with no clip at all. It replaced
     S.segmentWhere's min(3 s, the rest of the clip at the line) for the project row; segmentWhere stays as the rule for one stretch. */
  S.segmentWhole = function (R) {
    const clips = R.main.filter(e => !e.slot);
    if (!clips.length) return null;
    const s = clips[0].start, d = R.trackEnd - s;
    return d > 1e-9 ? { start: s, duration: d } : null;
  };
  /* ADD: a pick from the project row's Effects. ONE segment over the whole video (S.segmentWhole), directly above the top-most main clip
     (segmentSlot over that span, so every clip is under it), pinned (Stay put: it rides no clip, so a ripple never carries it off) and
     marked `sm.whole` with the span it covers, so S.fitProjectLayers keeps it at the whole video as clips come and go. All of it in the one
     step that makes it. `t` (the playhead when the tile was tapped) no longer decides anything; kept for the queue.
     NO TITLE OR OVERLAY UNDER IT (the S10 review, S10-N1). A project built in Simple stacks each appended clip just above the one before
     (planAppend), so Clip 2 is ABOVE Clip 1, and a title over Clip 1 sits between them (planAddText anchors it just above the clip under
     it). Above the top-most clip, the segment would grade that title and leave a title over Clip 2 alone. So every text, caption track or
     overlay that sits below the segment's slot and in front of a clip it meets (classify's side 'front' or 'mixed') goes just above the
     segment, in its own order, in this same step. Left where they are: anything behind every clip it meets (a backdrop, a blur fill:
     graded with the picture), sounds, other effects, blocks and the members of a group. They are in plan.touched, so the runner's lock and
     presence refusals cover them. A later restack is his: Forward / Back, Full's layer order. */
  function liftOverSegment(R, slot, s, e) {
    const L = FM.scene.layers, map = byIdMap();
    return L.slice(slot).filter(l => {
      const u = l && R.units[l.id];
      if (!u || R.isMain(l.id) || !(u.kind === 'text' || u.kind === 'captions' || u.kind === 'overlay')) return false;
      if (!(u.side === 'front' || u.side === 'mixed') || !overlaps(l, s, e)) return false;
      const p = l.parent && map.get(l.parent);
      return !(p && p.type === 'group');
    }).map(l => l.id);
  }
  S.planAddEffect = function (R, type, t) {
    if (!segOk(type)) return refusePlan('segmentOnClip');
    const w = S.segmentWhole(R);
    if (!w) return refusePlan('segmentNoClip');
    const plan = newPlan('Add effect'); plan.arranges = false; plan.adopts = false;
    const slot = segmentSlot(R, w.start, w.start + w.duration), lift = liftOverSegment(R, slot, w.start, w.start + w.duration);
    lift.forEach(id => plan.touched.add(id));
    plan.pre.push(async () => {
      const inst = FM.fxRegistry.makeInstance(type);
      if (!inst) throw new Error('no such effect: ' + type);
      inst.sm = 1;
      const seg = FM.addEffectSegment(inst, w.start, w.duration, slot);
      S.setFlag(seg, 'stay', true); S.setFlag(seg, 'whole', true);
      const up = lift.filter(id => FM.layerById(FM.scene, id));
      if (up.length) FM.moveLayers(up, seg.id);   // S10-N1: just above the segment, in their own order
      plan.selectId = seg.id;
    });
    plan.live = line('effectAddedWhole', segName(type));
    return plan;
  };
  /* CHANGE EFFECT: the one effect swapped for another where it stands (a fresh instance, marked sm 1). A layer with no effect yet
     (an empty one made in Full) gets its first. */
  S.planChangeEffect = function (R, id, type) {
    const L = segTarget(R, id, byIdMap());
    if (!L) return refusePlan('effectGone');
    if (!segOk(type)) return refusePlan('segmentOnClip');
    const cur = S.segmentEffect(L);
    if (!cur && (L.effects || []).length) return refusePlan('effectMany');
    if (cur && cur.type === type) return refusePlan('nothingChanged');
    const plan = segPlan('Change effect', id);
    plan.writes.push(() => {
      const inst = FM.fxRegistry.makeInstance(type);
      if (!inst) throw new Error('no such effect: ' + type);
      inst.sm = 1;
      if (!Array.isArray(L.effects)) L.effects = [];
      const i = cur ? L.effects.indexOf(cur) : -1;
      if (i >= 0) L.effects.splice(i, 1, inst); else L.effects.push(inst);
    });
    plan.live = line('effectChanged', segName(type));
    return plan;
  };
  /* STRENGTH: one step on release (the row never writes while the slider moves) */
  S.planEffectStrength = function (R, id, v) {
    const L = segTarget(R, id, byIdMap());
    if (!L) return refusePlan('effectGone');
    const pct = Math.max(0, Math.min(100, Math.round(+v || 0)));
    if (pct === S.segmentStrength(L) && !S.segmentKeyed(L)) return refusePlan('nothingChanged');
    const plan = segPlan('Effect strength', id);
    plan.writes.push(() => { S.segmentStrengthApply(L, pct); });
    plan.live = line('lookStrengthSet', pct);
    return plan;
  };
  /* DELETE: the segment goes, in one step with Simple's own label (nothing else moves: it hosts nothing) */
  S.planDeleteEffect = function (R, id) {
    const L = segTarget(R, id, byIdMap());
    if (!L) return refusePlan('effectGone');
    const plan = newPlan('Delete effect'); plan.arranges = false; plan.adopts = false;
    plan.removes.add(id); plan.touched.add(id); plan.selectNone = true;
    plan.live = line('effectDeleted');
    return plan;
  };
  Object.assign(S.cmd, {
    addEffect(type, t) { t = t == null ? FM.time : t; return S.edit('Add effect', R => S.planAddEffect(R, type, t)); },
    changeEffect(id, type) { return S.edit('Change effect', R => S.planChangeEffect(R, id, type)); },
    effectStrength(id, v) { return S.edit('Effect strength', R => S.planEffectStrength(R, id, v)); },
    deleteEffect(id) { return S.edit('Delete effect', R => S.planDeleteEffect(R, id)); }
  });

  /* ═══ PHASE 3 · EFFECTS ON AN ITEM (queue 980; DESIGN §8.5c item 3 "Effects in the Main clip, Overlay and Text trays open the same
     browser targeted at that layer, showing only the effects that layer supports … A pick is added to that item as a clip effect
     through the existing addEffect path and travels with it; the line says 'Added Shake to Clip 2'", item 4 the sm marker, §8.5 the
     Effects row "3D, Keying and Repetition hidden"; §4.3 / Q5 "runs over the next clip"). What a pick writes is exactly what Full's
     effects browser writes for the same tile (js/fx-browser.js addEffect): ONE registry instance, or a preset's instance keyed from
     the playhead when the playhead is inside the item (else from its start), pushed onto the END of the item's own effect stack —
     marked sm 1, so a preset's keys count as level none (§9.1: no ✦). Nothing else: no "recent" written into Full's browser, no row
     opened, no toast. It is ONE runner step labelled Add effect (one undo step, one collab transaction), never arranging and never
     adopting, so it works with a friend in the session like Look (D14 A). The effect travels with its item because its keys are
     the item's keys (FM.timedLists, Phase 1): a ripple that moves the item moves them.
     WHICH ITEMS: a picture, video or shape on top, a background, a text — and a clip-row clip, which the command takes but whose
     tray does not offer it yet (NOTES: his pick B on PC holds ten tools, and a picture clip already has ten). Never a sound, a
     caption track, an effect segment (its own Change effect), a block or the camera. No DOM here: js/simple-tools.js draws the
     tray's Add effect and its picker, js/simple-timeline.js the Q5 hint. */
  const ITEM_FX_HIDE = { threed: 1, matte: 1, repeat: 1 };
  const ITEM_FX_KINDS = { main: 1, overlay: 1, text: 1, background: 1 };
  function itemFxTarget(R, id, map) {
    const L = map.get(id), u = R.units[id];
    return (L && u && ITEM_FX_KINDS[u.kind] && !L.audioOnly) ? L : null;
  }
  /* What the item's picker offers, in order: his own effect presets and the shipped ones (a filter preset is Look's, not here), then
     every effect by the browser's categories, each only when the registry says it works on THIS layer (supportsLayer: a text effect
     on a title alone, nothing a picture cannot run). { key, type, name, preset } — key is the tile's id (a preset's is 'p:' + id). */
  S.itemEffects = function (L) {
    const X = FM.fxRegistry, out = [], seen = {};
    if (!L || !X || !X.get || !X.supportsLayer || !X.categories || !X.byCategory) return out;
    const ok = type => { const e = X.get(type); return !!(e && !e.hidden && !ITEM_FX_HIDE[e.category] && X.supportsLayer(type, L)); };
    const add = p => { if (!seen[p.key]) { seen[p.key] = 1; out.push(p); } };
    const P = FM.effectPresets;
    let mine = [];
    try { mine = (P && P.custom) ? (P.custom() || []) : []; } catch (e) { mine = []; }
    /* #1259, his words (23 Nov): "the effects is just all the same image and they don't really actually show you what it is that is
       happening". A tile shows its effect's drawn picture, and a preset its base effect's, so the five shipped presets on Shake (Beat Slam,
       Earthquake, Handheld Cam, Hype Shake X, Rumble Build), which came first, filled a phone's first screen with one picture five times.
       The shipped presets now come one per base effect first (in their own order), then the rest: the first screen shows five different
       pictures. His own presets keep their place, first and in his order. Presets still come before the stock effects. */
    const firstOf = {}, lead = [], rest = [];
    (FM.EFFECT_PRESETS || []).forEach(p => { const k = p && p.fx; if (k && !firstOf[k]) { firstOf[k] = 1; lead.push(p); } else rest.push(p); });
    mine.concat(lead, rest).forEach(p => {
      if (p && typeof p.id === 'string' && p.id && typeof p.fx === 'string' && p.fx !== FM.FX_CONTAINER && ok(p.fx)) add({ key: 'p:' + p.id, type: p.fx, name: String(p.name || p.fx), preset: p });
    });
    (X.categories() || []).forEach(c => {
      if (!c || ITEM_FX_HIDE[c.key]) return;
      (X.byCategory(c.key) || []).forEach(e => { if (e && ok(e.type)) add({ key: e.type, type: e.type, name: String(e.label || e.type), preset: null }); });
    });
    return out;
  };
  /* A PICK: `key` from S.itemEffects, `t` the playhead when the tile was tapped (§3.7, a tap-time intent) */
  S.planItemEffect = function (R, id, key, t) {
    const L = itemFxTarget(R, id, byIdMap());
    if (!L) return refusePlan('itemFxGone');
    const pick = S.itemEffects(L).filter(p => p.key === key)[0];
    if (!pick) return refusePlan('itemFxUnsuited');
    const st = +L.start || 0, du = +L.duration || 0, tt = +t || 0;
    const anchor = (tt >= st && tt < st + du - 0.01) ? tt : st;   // js/fx-browser.js addEffect's own rule: where he parked it, else the item's start
    let inst = null;
    try { inst = pick.preset ? (FM.effectPresets && FM.effectPresets.makeInstance ? FM.effectPresets.makeInstance(pick.preset, anchor, st) : null) : FM.fxRegistry.makeInstance(pick.type); } catch (e) { inst = null; }
    if (!inst || !FM.fxRegistry.supportsLayer(inst.type, L)) return refusePlan('itemFxUnsuited');
    inst.sm = 1;
    const plan = newPlan('Add effect');
    plan.arranges = false; plan.adopts = false; plan.keepSel = true; plan.touched.add(id); plan.pulse = [id];
    plan.writes.push(() => { if (!Array.isArray(L.effects)) L.effects = []; L.effects.push(inst); });
    plan.live = line('itemFxAdded', pick.name, S.itemWord(L, R));
    return plan;
  };
  /* §4.3 / Q5: an effect segment that rides a clip but runs on past that clip's end — dragged over the cut, or made in Full across it —
     is left alone (no command clamps what it did not shorten), and its timeline item says so. True only for a segment with a clip it
     rides (one over three or more clips is a long item that stays put, and says nothing); `R` is the read the timeline drew from. */
  S.segmentOver = function (R, id) {
    const u = R && R.units ? R.units[id] : null;
    if (!u || u.kind !== 'effect' || !u.host || String(u.host).indexOf('slot:') === 0) return false;
    const L = FM.layerById(FM.scene, id), e = (R.main || []).filter(x => x.id === u.host)[0];
    if (!L || !e) return false;
    return (+L.start || 0) + (+L.duration || 0) > e.end + R.eps;
  };
  Object.assign(S.cmd, {
    itemEffect(id, key, t) { t = t == null ? FM.time : t; return S.edit('Add effect', R => S.planItemEffect(R, id, key, t)); }
  });

  /* ═══ PHASE 3 · CLIPS › EXTRAS (queue 980; DESIGN §8.5 the Clips row "Extras (D21, from Phase 3): saved elements, shapes and templates,
     reusing addmenu's Elements, Shape and Template tab contents … each pick running §12.2's insert command"; §17 D21, his answer 1 Oct,
     "D21 A": "Yes, under Clips › Extras, and what you drop in stays editable piece by piece"; §12.2; §2.5 / §4.1 the sm.unit
     moves-together group, js/spine.js 6c; §3.6.1 the bands). Three commands, each ONE runner step (one undo step, one collab transaction):
       · ADD SHAPE: the Shape tab's shape, made the way Full's FM.addShapeLayer makes it (the same size rule, aspect and extras), but at
         the playhead CLAMPED TO THE TRACK END (§3.6 Add row: a sticker never lengthens the video) and in the overlay band (§3.6.1).
       · ADD ELEMENT: a saved element NEVER splices (§12.2): its layers lose sm.main and sm.stay with the rest of the pack route
         (FM.spine.onCopy 'pack'), the pack's camera is always left out (and the line says so), it lands at the playhead held inside the
         video, as ONE piece in its own order at the band of its highest visual layer, and two or more visual layers are wrapped in a
         group carrying sm.unit: a moves-together group, not a block, so each layer keeps its own tray and they all ride the clip of
         the group's anchor.
       · ADD TEMPLATE: a template's clips go INTO the clip row at the cut nearest the playhead — classified by themselves from the sizes
         of their own files (§12.2 step 1; a see-through full-frame picture, a light leak or a PNG frame, is never a clip) — and
         everything from that cut on moves along by their length (Insert's ripple, riders and refusals), with sm.main written back on
         exactly those clips; the rest keeps its offset to them, same-start layers lying side by side are wrapped in sm.unit, its music
         stays put where it lands (sm.stay), a caption track stays a caption track, the camera is left out. A template with no clips is
         put at the playhead the way an element is. Arranging (gated, adopting) only when it has clips.
     Adding a shape or an element moves nothing that exists, so both work with a friend in the session (D14 A). The pack is READ BEFORE
     THE RUNNER (§3.7: no long decode inside a step a refusal could undo): FM.storage's own re-id gate (new ids, cross-layer refs remapped,
     sanitised) and each file decoded once, for its size and then for playback. Nothing is written until the step runs. A name from his
     library is his own words: every line puts it in as text (js/simple-timeline.js sayLine). No DOM here: js/simple-tools.js draws
     Clips › Extras through js/addmenu.js's opt-in `tabs`. */
  const X_NAME = 24;
  const xName = n => { const s = String(n == null ? '' : n).trim().replace(/\s+/g, ' '); return s.length > X_NAME ? s.slice(0, X_NAME) + '…' : s; };
  const xIsCap = l => !!l && l.type === 'text' && Array.isArray(l.captions);
  const xVisual = l => !!l && l.type !== 'group' && l.type !== 'camera' && l.type !== 'null' && l.audioOnly !== true && !(l.sm && l.sm.snd === true) && !xIsCap(l);
  const xSpanOf = ls => {
    if (!ls.length) return { s: 0, e: 0 };
    return { s: Math.min.apply(null, ls.map(l => +l.start || 0)), e: Math.max.apply(null, ls.map(l => (+l.start || 0) + (+l.duration || 0))) };
  };
  /* §3.6.1 as a slot to insert at (index 0 is the top): directly above the top-most layer of that band the span [s, e) overlaps, else an
     overlay goes just below every text and caption track it overlaps (planAddOverlay's rule) and a text on top; an effect directly above
     the top-most clip it lies over (the segment band); a sound at the end of the stack */
  function xSlot(R, kind, s, e) {
    const L = FM.scene.layers, at = id => Math.max(0, L.findIndex(l => l.id === id));
    if (kind === 'audio') return L.length;
    if (kind === 'captions') return 0;
    if (kind === 'effect') return segmentSlot(R, s, e);
    if (kind === 'text') { const a = S.bandAnchor('text', s, e, null); return a ? at(a) : 0; }
    const a = S.bandAnchor('overlay', s, e, null);
    if (a) return at(a);
    const words = L.filter(x => x.type === 'text' && overlaps(x, s, e));
    return words.length ? L.indexOf(words[words.length - 1]) + 1 : 0;
  }
  /* §3.6.1 (3): a slot that falls between a group's row and its members snaps to just above that group's row, so nothing new ever lands
     inside another piece's run */
  function xSnap(i) {
    const L = FM.scene.layers;
    for (let hop = 0; hop < 64 && i > 0 && i < L.length; hop++) {
      const pid = L[i] && L[i].parent, gi = pid ? L.findIndex(l => l.id === pid && l.type === 'group') : -1;
      if (gi < 0 || gi >= i) break;
      i = gi;
    }
    return i;
  }
  /* Starts by d (keys with them, Simple's own mover), and nothing past `end` (the track end; Infinity with no clips): a layer that would
     run past it is cut there (a video through the trim maths), one that would start in its last frame sits on that last stretch */
  function xShift(layers, d, end) {
    const ml = MINLEN();
    layers.forEach(l => {
      const s0 = +l.start || 0, ns = s0 + d;
      l.start = ns;
      if (d) S.shiftKeys(l, d);
      if (!isFinite(end)) return;
      const len = +l.duration || 0;
      if (ns >= end - ml) {
        const back = Math.max(0, end - ml) - ns;
        l.start = Math.max(0, end - ml);
        if (back) S.shiftKeys(l, back);
      }
      const room = end - (+l.start || 0);
      if ((+l.start || 0) + len > end + 1e-9) {
        if (l.type === 'video') { const r = FM.trimClipEdge(l, 'tail', room - len, srcDurOf(l)); l.duration = r.duration; l.trimStart = r.trimStart; }
        else l.duration = Math.max(ml, room);
      }
    });
  }
  /* THE MOVES-TOGETHER WRAPPER (§2.5): a plain group (Full's own, at the identity transform, closed), carrying sm.unit, spanning its
     members; each member that had no parent hangs on it, so it renders exactly as before (the group draws nothing of its own) */
  function xGroup(members, name) {
    const sp = xSpanOf(members);
    const g = FM.makeLayer('group', { name: name || 'Group', x: 0, y: 0, start: sp.s, duration: Math.max(MINLEN(), sp.e - sp.s) });
    g.collapsed = true;
    S.setFlag(g, 'unit', true);
    members.forEach(l => { if (!l.parent) l.parent = g.id; });
    return g;
  }
  /* WHEN AN ELEMENT IS WRAPPED (§12.2): two or more visual layers — and, review #5, ONE visual layer with sounds. §12.2 has that
     element's sounds "link to that layer as the anchor through the same rule"; nothing derived can tell later which sounds came with
     which picture, and the sm.unit wrapper is that rule's one stored form (§2.5, §4.1; js/spine.js 6c makes the one picture the
     anchor). Without it a whoosh past a cut rode the next clip and a Move of either clip pulled the two apart. One picture alone
     still goes in on its own. */
  const xSound = l => !!l && l.type !== 'group' && !xIsCap(l) && (l.audioOnly === true || (l.sm && l.sm.snd === true));
  function xTies(layers) { const v = layers.filter(xVisual).length; return v >= 2 || (v === 1 && layers.some(xSound)); }
  /* an element: every layer but a caption track in one wrapper (the tracks go on top of it, where §3.6.1 puts captions) */
  function xWrapAll(layers, name) {
    const caps = layers.filter(xIsCap), rest = layers.filter(l => !xIsCap(l));
    const g = xGroup(rest, name);
    return caps.concat([g], rest);
  }
  /* a template: top-level layers side by side in its stack that are not its clips, its music or a caption track and start together */
  function xWrapRuns(layers, mainIds, name) {
    const ok = l => !l.parent && !mainIds.has(l.id) && (xVisual(l) || l.type === 'group') && !(l.sm && l.sm.stay);
    const desc = g => layers.filter(l => { let p = l.parent, h = 0; while (p && h++ < 64) { if (p === g.id) return true; const q = layers.find(x => x.id === p); p = q ? q.parent : null; } return false; });
    const runs = [];
    let cur = [];
    const flush = () => { if (cur.length >= 2) runs.push(cur); cur = []; };
    layers.filter(l => !l.parent).forEach(l => {
      if (!ok(l)) { flush(); return; }
      if (cur.length && Math.abs((+l.start || 0) - (+cur[0].start || 0)) > 1e-6) flush();
      cur.push(l);
    });
    flush();
    const out = layers.slice();
    runs.forEach(run => {
      const span = run.reduce((a, l) => a.concat([l], l.type === 'group' ? desc(l) : []), []);
      const g = xGroup(span.filter(l => run.indexOf(l) >= 0 || l.type !== 'group'), name);
      run.forEach(l => { l.parent = g.id; });
      out.splice(out.indexOf(run[0]), 0, g);
    });
    return out;
  }
  /* review #3 (§12.2 "Every other unit is placed by the side-aware bands (§3.6.1) … with its offset kept relative to the spliced
     clips"): a template's pieces, split for placing. A UNIT is a layer whose parent is not a group of the template, with its group
     descendants. `row`: every unit holding one of its clips, and every visual unit it keeps UNDER or BETWEEN its own clips (side
     behind or mixed against them, §3.6.1 "the z pass never lifts what sits behind the clips on purpose": a backdrop rect, a light
     leak under a photo), in the template's own order — these go in above the clip before the cut, as before. `loose`: every other
     unit, top first, { layers (its own order), kind } — each goes to its own band (xPlaceBands). A caption track always goes to the
     captions band and a sound to the end of the stack, wherever the template had them. */
  function xTemplateParts(block, mainSet) {
    const byId = new Map(block.map(l => [l.id, l])), idx = l => block.indexOf(l);
    const inGroup = l => { const p = l.parent ? byId.get(l.parent) : null; return !!p && p.type === 'group'; };
    const rootOf = l => { let cur = l; for (let h = 0; h < 64 && inGroup(cur); h++) cur = byId.get(cur.parent); return cur; };
    const units = new Map();
    block.forEach(l => { const r = rootOf(l); if (!units.has(r.id)) units.set(r.id, []); units.get(r.id).push(l); });
    const drawn = ls => ls.filter(l => l.type !== 'group' && l.type !== 'camera' && l.type !== 'null');
    const clips = block.filter(l => mainSet.has(l.id) && l.type !== 'group').map(l => ({ z: idx(l), s: +l.start || 0, e: (+l.start || 0) + (+l.duration || 0) }));
    const row = new Set(), loose = [];
    units.forEach(ls => {
      if (ls.some(l => mainSet.has(l.id))) { ls.forEach(l => row.add(l)); return; }
      const vis = ls.filter(xVisual), cap = ls.some(xIsCap);
      const kind = vis.length ? (vis[0].type === 'text' ? 'text' : vis[0].type === 'adjustment' ? 'effect' : 'overlay') : (cap ? 'captions' : 'audio');
      if (vis.length) {
        const d = drawn(ls).length ? drawn(ls) : ls, sp = xSpanOf(d), z = Math.max.apply(null, d.map(idx));   // its bottom-most drawable member (§3.6.1 (1))
        const over = clips.filter(c => Math.min(c.e, sp.e) - Math.max(c.s, sp.s) > 1e-9);
        if (over.length && !over.every(c => z < c.z)) { ls.forEach(l => row.add(l)); return; }   // behind or mixed: kept where the template has it
      }
      loose.push({ layers: ls, kind: kind });
    });
    return { row: block.filter(l => row.has(l)), loose: loose };
  }
  /* Each loose unit by its band (§3.6.1) against the FINAL spans — called after the plan's moves, so the clip after the cut and what
     rides it have already moved along — bottom unit first, so two pieces of one band keep the template's own order (each goes
     directly above the one placed before it when they overlap). The effect band counts the template's own clips as clips. */
  function xPlaceBands(R, loose, mainSet) {
    const isMainNow = id => mainSet.has(id) || R.isMain(id);
    for (let k = loose.length - 1; k >= 0; k--) {
      const u = loose[k], L = FM.scene.layers, vis = u.layers.filter(xVisual), sp = xSpanOf(vis.length ? vis : u.layers);
      let at = 0;
      if (u.kind === 'effect') { for (let i = 0; i < L.length; i++) if (isMainNow(L[i].id) && overlaps(L[i], sp.s, sp.e)) { at = i; break; } }
      else at = xSlot(R, u.kind, sp.s, sp.e);
      FM.scene.layers.splice.apply(FM.scene.layers, [xSnap(at), 0].concat(u.layers));
    }
  }
  /* The files go live with the layers that use them, exactly as FM.storage's pack hydrate does it (the record plays from the pack's
     own key until a save writes the clip's own copy; the runner saves at once, plan.mints); a file this device could not decode is
     still stored, so it is never lost from the project */
  function xMount(pk, layers, plan) {
    const ids = new Set(layers.map(l => l.id)), mounted = [], stored = [];
    pk.used = true;
    /* review #6: a step that fails after this (in fitTails, markCuts, a band placement, or a tail fit that asks first) has its document
       put back by restorePreEdit — but not FM.media, and not IndexedDB. The runner calls plan.unmount on that path: the records go,
       the files written here are removed, and the pack's files are let go (at once when nothing can retry the step; after the retry
       window when its line offers Do it anyway, which mounts them again). Registered first, so a throw half-way is covered too. */
    if (plan) (plan.unmount = plan.unmount || []).push(why => xUnmount(pk, mounted, stored, why));
    pk.recs.forEach((rec, nid) => {
      if (!ids.has(nid)) return;
      rec.fileKey = pk.key;
      FM.media.set(nid, rec); mounted.push(nid);
      if (rec.kind === 'video' && rec.el && !rec._smSeek) { rec._smSeek = true; rec.el.addEventListener('seeked', () => { if (!FM.playing && FM.requestRender) FM.requestRender(); }); }
      if (FM.wireVideoRepaint) FM.wireVideoRepaint(rec);
    });
    pk.lost.forEach(x => { if (ids.has(x.id) && FM.storage && FM.storage.writeMedia) stored.push({ id: x.id, p: FM.storage.writeMedia(x.id, { file: x.file, kind: x.kind }) }); });
  }
  function xUnmount(pk, mounted, stored, why) {
    pk.used = false;
    const drop = () => {
      if (pk.used) return;   // a retry mounted them again and landed
      const live = new Set(FM.scene.layers.map(l => l.id));
      mounted.forEach(nid => { if (!live.has(nid) && FM.media.get(nid) === pk.recs.get(nid)) FM.media.remove(nid); });
      /* after its own write has settled, so the removal can never land before the file it removes */
      stored.forEach(s => { if (!live.has(s.id)) Promise.resolve(s.p).catch(() => {}).then(() => { if (FM.storage && FM.storage.removeMedia && !FM.scene.layers.some(l => l.id === s.id)) FM.storage.removeMedia(s.id); }); });
      xRelease(pk);
    };
    if (why === 'ask') setTimeout(drop, 30000); else drop();
  }
  function xRelease(pk) {
    if (!pk || pk.used || pk.released || !pk.recs) return;   // (#1243 S21: a { missing } pack holds no files)
    pk.released = true;
    pk.recs.forEach(rec => { if (FM.letGoMedia && !rec._released) FM.letGoMedia(rec); });
  }
  /* READ A PACK (before the runner). kind 'element' | 'template'. Resolves the prepared pack, { missing: true } when its data is gone
     (an evicted IndexedDB record: the step then says so), or null when he left the project while it was read. For a template its
     clips are worked out HERE, once, from its own layers before anything is stripped (an adopted template's stored sm.main counts). */
  S.readPack = async function (kind, id) {
    const store = kind === 'template' ? FM.templates : FM.elements;
    const meta = ((store && store.list && store.list()) || []).filter(x => x && x.id === id)[0] || null;
    const name = xName(meta && meta.name);
    if (!store || !store.getPack || !FM.storage || !FM.storage._reIdLayers) return { missing: true, name: name };
    const pickedIn = FM.startedIn ? FM.startedIn() : null;
    let pack = null;
    try { pack = await store.getPack(id); } catch (e) { pack = null; }
    if (!pack || !Array.isArray(pack.layers)) return { missing: true, name: name };
    const re = FM.storage._reIdLayers(pack.layers);
    const recs = new Map(), lost = [];
    /* the pack's files are read under FM._importing, as readPicked and Replace read theirs, so the new-build reload (index.html's
       update hold) waits for them instead of landing mid-read (the 7 Nov landing review) */
    FM._importing = (FM._importing || 0) + 1;
    try {
      for (const oldId of Object.keys(pack.media || {})) {
        const nid = re.map[oldId], md = pack.media[oldId];
        if (!nid || !md || !md.file) continue;
        try {
          const rec = md.kind === 'video' ? await FM.loadVideoFile(md.file) : await FM.loadImageFile(md.file);
          if (rec) recs.set(nid, rec); else lost.push({ id: nid, file: md.file, kind: md.kind });
        } catch (e) { lost.push({ id: nid, file: md.file, kind: md.kind }); }
      }
    } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
    const pk = { kind: kind, id: id, key: (kind === 'template' ? 'tpl:' : 'elem:') + id, name: name, project: pack.project || null,
                 layers: re.layers, recs: recs, lost: lost, used: false, released: false, camera: false,
                 mains: [], mainLayerIds: [], flagIds: [], stayIds: [], p0: 0, hold: 0, relT: 0 };
    if (FM.stillIn && !FM.stillIn(pickedIn)) { xRelease(pk); return null; }
    /* §12.2: a pack's camera is always left out in Simple (a Full-only item that moves the whole picture), and a link to it with it */
    const cams = new Set(pk.layers.filter(l => l && l.type === 'camera').map(l => l.id));
    if (cams.size) {
      pk.camera = true;
      pk.layers = pk.layers.filter(l => !cams.has(l.id));
      pk.layers.forEach(l => { if (l.parent && cams.has(l.parent)) l.parent = null; });
    }
    /* §2.2: the native size and the sound-only fact, as Simple writes them at add, from the file itself */
    pk.layers.forEach(l => {
      const rec = recs.get(l.id);
      if (!rec) return;
      if (rec.width > 0 && rec.height > 0) { l.srcW = rec.width; l.srcH = rec.height; l.srcRev = Number.isInteger(l.mediaRev) && l.mediaRev >= 0 ? l.mediaRev : 0; }
      else if (l.type === 'video') S.setFlag(l, 'snd', true);
    });
    if (kind === 'template') {
      /* review L2-10 (11 Nov): read LINKED, whatever Link said where it was saved: Stay put written into the target is never decided by a
         links-off read (older packs still carry project.sm.unlinked; storage.js drops it at packing now) */
      const PR = S.classify({ project: pk.project || {}, layers: pk.layers }, { media: nid => recs.get(nid) || null, linked: true });
      const byP = new Map(pk.layers.map(l => [l.id, l]));
      const see = l => !!l && l.type !== 'group' && ((!!l.blendMode && l.blendMode !== 'normal' && !/^mask-/.test(l.blendMode)) || (typeof (l.transform && l.transform.opacity) === 'number' && l.transform.opacity < 1));
      const under = gid => pk.layers.filter(l => { let p = l.parent, h = 0; while (p && h++ < 64) { if (p === gid) return true; const q = byP.get(p); p = q ? q.parent : null; } return false; });
      pk.mains = PR.main.filter(e => !e.slot && byP.has(e.id) && !see(byP.get(e.id))).map(e => e.id);
      pk.mains.forEach(id => {
        const l = byP.get(id);
        if (l.type !== 'group') { pk.mainLayerIds.push(id); pk.flagIds.push(id); return; }
        const kids = under(id);
        pk.mainLayerIds.push(id); kids.forEach(k => pk.mainLayerIds.push(k.id));
        let pics = kids.filter(k => k.type === 'video' || k.type === 'image' || k.type === 'shape');
        if (!pics.length) pics = kids.filter(k => k.type === 'text' && !xIsCap(k));
        pics.forEach(k => pk.flagIds.push(k.id));
      });
      const timed = pk.mainLayerIds.map(i => byP.get(i)).filter(l => l && l.type !== 'group');
      pk.p0 = timed.length ? Math.min.apply(null, timed.map(l => +l.start || 0)) : 0;
      /* the template's music: a sound with no clip to follow there (it runs on past its clip, or there are none) stays put (§12.2) */
      Object.keys(PR.units).forEach(uid => { const u = PR.units[uid], l = byP.get(uid); if (u && l && u.kind === 'audio' && !u.host && !(l.sm && l.sm.twin)) pk.stayIds.push(uid); });
    }
    S.onCopy(pk.layers, 'pack', { element: kind !== 'template' });
    /* an element moves as ONE piece: a moves-together group saved inside it (an element made from a Simple project) becomes a plain
       group in the new wrapper, so every layer of it follows the one anchor (js/spine.js 6c reads the nearest sm.unit group) */
    if (kind !== 'template') pk.layers.forEach(l => { if (l.type === 'group' && l.sm && l.sm.unit) S.setFlag(l, 'unit', false); });
    pk.json = JSON.stringify(pk.layers, FM.jsonReplacer);
    pk.layers = null;   // every run of the step builds from pk.json: a re-run (Do it anyway, Keep on the music) starts from the same pack
    packArm(pk);   // a pick nothing ever used lets its files go (a line's retry lives 10 s)
    return pk;
  };
  /* #1243 S21 step 3: A PACK IS HELD while Templates' choice shows it and while a step runs with it (S.holdPack / S.unholdPack, counted):
     the let-go timer is off then, and starts again, whole, when the last hold ends. Before, the timer ran from the tile's tap, so a
     choice looked at for half a minute — or a step still opening his footage — had its template's files let go under it, and its music
     and pictures went in blank. S._packLetGoMs is a suite seam (the wait, 30 s). */
  const packMs = () => (S._packLetGoMs > 0 ? S._packLetGoMs : 30000);
  function packArm(pk) { clearTimeout(pk.relT); pk.relT = setTimeout(() => { pk.relT = 0; if (!pk.used && !pk.hold) xRelease(pk); }, packMs()); }
  S.holdPack = function (pk) { if (!pk || pk.missing || !pk.recs || pk.released) return; pk.hold = (pk.hold || 0) + 1; clearTimeout(pk.relT); pk.relT = 0; };
  S.unholdPack = function (pk) { if (!pk || pk.missing || !pk.recs || !(pk.hold > 0)) return; pk.hold--; if (!pk.hold && !pk.used && !pk.released) packArm(pk); };
  /* ADD SHAPE (Clips › Extras › Shape): `kind` and `o` ({ name, aspect, extra }) are the tile's own (js/addmenu.js shp()) */
  S.planAddShape = function (R, kind, o, t) {
    if (!kind || typeof kind !== 'string') return refusePlan('shapeGone');
    o = o || {};
    const name = String(o.name || (kind.charAt(0).toUpperCase() + kind.slice(1)));
    const plan = newPlan('Add shape'); plan.arranges = false; plan.adopts = false;
    plan.pre.push(async () => {
      const P = FM.scene.project, c = S.clampToTrack(R, Math.max(0, +t || 0), FM.defaultLayerDuration());
      const d = Math.round(Math.min(P.width, P.height) / 3), asp = o.aspect || (FM.SHAPE_ASPECT && FM.SHAPE_ASPECT[kind]) || [1, 1];
      const l = FM.makeLayer('shape', { name: name, shape: kind, x: P.width / 2, y: P.height / 2, shapeW: Math.round(d * asp[0]), shapeH: Math.round(d * asp[1]),
        start: c.start, duration: c.duration, extra: o.extra });
      const keepRow = addRowMark();
      FM.scene.layers.splice(xSnap(xSlot(R, 'overlay', c.start, c.start + c.duration)), 0, l);
      keepRow();
      plan.selectId = l.id;
    });
    plan.live = line('shapeAdded');
    return plan;
  };
  /* An element, or a template with no clips: at the playhead held inside the video, never spliced, one piece at its band */
  function xLoose(R, pk, t, label) {
    const layers0 = JSON.parse(pk.json);
    if (!layers0.length) return refusePlan('packEmpty');
    const sp = xSpanOf(layers0), clips = R.main.filter(e => !e.slot), want = Math.max(0, +t || 0);
    const at = clips.length ? S.clampToTrack(R, want, Math.max(MINLEN(), sp.e - sp.s)).start : want;
    const d = at - sp.s, end = clips.length ? R.trackEnd : Infinity;
    const plan = newPlan(label); plan.arranges = false; plan.adopts = false;
    plan.pre.push(async () => {
      if (pk.released) throw new Error('the pack’s files were let go before it was used');
      const layers = JSON.parse(pk.json), byNew = new Map(layers.map(l => [l.id, l]));
      xShift(layers, d, end);
      pk.stayIds.forEach(id => { const l = byNew.get(id); if (l) S.setFlag(l, 'stay', true); });
      const block = pk.kind === 'template' ? xWrapRuns(layers, new Set(), pk.name) : (xTies(layers) ? xWrapAll(layers, pk.name) : layers);
      const top = block.filter(xVisual)[0] || null, bs = xSpanOf(block);
      const kind = top ? (top.type === 'text' ? 'text' : top.type === 'adjustment' ? 'effect' : 'overlay') : (block.some(xIsCap) ? 'captions' : 'audio');
      const keepRow = addRowMark();
      FM.scene.layers.splice.apply(FM.scene.layers, [xSnap(xSlot(R, kind, bs.s, bs.e)), 0].concat(block));
      keepRow();
      xMount(pk, block, plan);
      if (pk.recs.size || pk.lost.length) plan.mints = true;
      plan.selectId = top ? top.id : (block[0] ? block[0].id : null);
    });
    return plan;
  }
  /* ADD ELEMENT (Clips › Extras › Elements) */
  S.planAddElement = function (R, pk, t) {
    if (!pk || pk.missing) return refusePlan('packMissing');
    const plan = xLoose(R, pk, t, 'Add element');
    if (plan.refuse) return plan;
    plan.live = line('elementAdded', pk.name);
    if (pk.camera) plan.say = plan.live + ' · ' + line('packCamera');
    return plan;
  };
  /* ADD TEMPLATE (Clips › Extras › Template): Insert's own shape (planInsert), with the template's clips in place of picked files */
  S.planAddTemplate = function (R, pk, t) {
    if (!pk || pk.missing) return refusePlan('packMissing');
    if (!pk.mains.length) {
      const loose = xLoose(R, pk, t, 'Add template');
      if (loose.refuse) return loose;
      loose.live = line('templateAdded', pk.name, 0);
      if (pk.camera) loose.say = loose.live + ' · ' + line('packCamera');
      return loose;
    }
    const map = byIdMap(), layers0 = JSON.parse(pk.json), mainSet = new Set(pk.mainLayerIds);
    const j = S.insertIndexAt(R, +t || 0);
    if (j < R.main.length && R.main[j].seam && R.main[j].seam.kind === 'blend') return refusePlan('insertFade', { a: j, b: j + 1 });
    const at = j === 0 ? (R.main[0] ? R.main[0].start : 0) : R.main[j - 1].end;
    /* the template's clips' end exactly as the step writes it (each start = at + its offset from the first, duration as stored), so the
       ripple lands the clip after the cut there when its seam was a join or a hairline (§3.1), and the tail follows it */
    let newEnd = at;
    layers0.forEach(l => { if (mainSet.has(l.id) && l.type !== 'group') newEnd = Math.max(newEnd, (at + ((+l.start || 0) - pk.p0)) + (+l.duration || 0)); });
    const span = newEnd - at;
    if (!(span > 0)) return refusePlan('packEmpty');
    const rd = riderPlan(R, map, tmShift(at, span));
    const plan = newPlan('Add template');
    const rp = ripple(plan, R, j, span, new Set(), newEnd, true);
    tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);
    rd.attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    const anchor = S.rowAnchor(R, j);
    plan.pre.push(async () => {
      if (pk.released) throw new Error('the template’s files were let go before it was used');
      const layers = JSON.parse(pk.json), byNew = new Map(layers.map(l => [l.id, l]));
      layers.forEach(l => { const s0 = +l.start || 0, ns = at + (s0 - pk.p0); l.start = ns; if (ns !== s0) S.shiftKeys(l, ns - s0); });
      pk.flagIds.forEach(id => { const l = byNew.get(id); if (l && S.setFlag(l, 'main', true)) muteIfMode(l); });   // §12.2 step 3: written back on exactly the clips it splices
      pk.stayIds.forEach(id => { const l = byNew.get(id); if (l) S.setFlag(l, 'stay', true); });
      const block = xWrapRuns(layers, mainSet, pk.name);
      /* review #3 (§12.2): only its clips, and what it keeps under or between them, go in as one piece above the clip before the cut;
         every other unit goes to its own band once the ripple has moved what it moves (plan.post: §3.6.1 measures against FINAL spans).
         Before, the whole template went in that one place, so its title sat under a long title it lies over, and its caption track
         under every overlay above the clip before the cut. */
      const parts = xTemplateParts(block, mainSet);
      const keepRow = addRowMark();
      const ai = anchor ? FM.scene.layers.findIndex(l => l.id === anchor) : -1;
      FM.scene.layers.splice.apply(FM.scene.layers, [ai >= 0 ? xSnap(ai) : 0, 0].concat(parts.row));
      if (ai < 0) placeFirstMain(parts.row, at, newEnd, R);   // the first clips of a project with none (§3.6.1)
      plan.post.push(() => { try { xPlaceBands(R, parts.loose, mainSet); } finally { keepRow(); } });
      xMount(pk, block, plan);
      plan.mints = true;
      plan.selectId = pk.mains[0];
    });
    plan.time = at;
    plan.live = line('templateAdded', pk.name, pk.mains.length);
    if (pk.camera) plan.say = plan.live + ' · ' + line('packCamera');
    return plan;
  };
  /* ═══ #1243 S21 step 3: USE MY CLIPS (1243-C §S21 3: "fills the template's clip slots with the project's clips in order, as one step:
     insert the template, then fillReplace each slot with the next clip's media, trimmed to the slot's length. Clips left over stay after
     it"; the boards UMC-1…3: Use my clips beside Use template, then the editor with his clips in the template's places, "5 clips placed ·
     Undo"). ═══
     THE PLACES are the template's own clips that are one picture each (a video or a photo; never a block, a text card or a sound), in
     its clip order. HIS CLIPS are the clip row from its first clip, in order, while each is one picture with its footage on this device,
     and as many as there are places. The template goes in where his first clip was (its row takes his clips' place in the stack), and
     his clips go INTO it: place k plays clip k's footage from his own in-point for the place's length (Swap media's clamp, S.fillLength:
     footage shorter than the place shortens it, and the template's later pieces close up behind it); a place with no clip of his keeps
     the template's own. His clips leave the row (their footage lives on in the places, nothing is in the video twice); the clips after
     them close up behind the template; what rode a clip he used rides the place that took its footage, at the same offset; a sound taken
     out of a used clip goes with it (the place plays the file's own sound). A caption track, the camera and the loop go through one map
     that sends each used clip's time to its place. ONE step, labelled Use my clips: one Undo puts the project back exactly. */
  const xPic = l => !!l && (l.type === 'video' || l.type === 'image') && l.audioOnly !== true && !(l.sm && l.sm.snd === true);
  S.packSlots = function (pk) {
    if (!pk || pk.missing || !pk.json || !(pk.mains && pk.mains.length)) return [];
    const byP = new Map(JSON.parse(pk.json).map(l => [l.id, l]));
    return pk.mains.map(id => byP.get(id)).filter(xPic).map(l => ({ id: l.id, start: +l.start || 0, dur: +l.duration || 0 }));
  };
  S.myClips = function (R, max) {
    const out = [], map = byIdMap();
    for (let i = 0; R && i < R.main.length && out.length < max; i++) {
      const e = R.main[i], l = e.slot ? null : map.get(e.id), m = l && FM.media && FM.media.get ? FM.media.get(l.id) : null;
      if (!xPic(l) || !m || !m.file || !(m.width > 0 && m.height > 0)) break;
      out.push(l);
    }
    return out;
  };
  S.planUseMyClips = function (R, pk) {
    if (!pk || pk.missing) return refusePlan('packMissing');
    const slots = S.packSlots(pk);
    if (!slots.length) return refusePlan('tplNoPlaces');
    const mine = S.myClips(R, slots.length), n = mine.length;
    if (!n) return refusePlan('tplNoClips');
    const fade = S.mineFades(R, n); if (fade) return refusePlan('tplFade', fade);
    const map = byIdMap(), mainSet = new Set(pk.mainLayerIds);
    const byP = new Map(JSON.parse(pk.json).map(l => [l.id, l]));
    const fills = mine.map((L, k) => {
      const s = slots[k], P0 = byP.get(s.id), m = FM.media.get(L.id), video = m.kind === 'video';
      let tr = 0, nd = s.dur;
      if (video && m.duration > 0) {
        tr = Math.max(0, Math.min(+L.trimStart || 0, m.duration - 0.05));
        const avail = FM.maxDurForSource ? FM.maxDurForSource(P0, m.duration - tr) : (m.duration - tr) / (FM.speedAt(P0, +P0.start || 0) || 1);
        nd = Math.max(0.1, Math.min(s.dur, avail));
      }
      /* what he hears from this clip: its own sound, or the sound taken out of it (its twin) when there is one */
      const twins = twinsOf(R, R.main[k], map);
      return { L: L, rec: m, id: s.id, start0: s.start, d0: s.dur, nd: nd, tr: tr, video: video, twins: twins, ear: twins[0] || L };
    });
    /* THE TEMPLATE'S OWN TIMING (the review's fix 2): per place his footage shortens, in time order and cumulatively, every piece of the
       template that starts at or after the place's NEW end moves back by the shortening (an overlap into the next place, a crossfade, keeps
       its length: nothing opens over black), and a piece that starts before that end and runs past it is cut back by the part of the
       shortening it spans, so nothing runs past the template's new end over his next clip (its music included). A place an earlier one
       cut back keeps that length at most (his footage never stretches it again). */
    const adj = new Map();
    byP.forEach(l => adj.set(l.id, { s: +l.start || 0, d: +l.duration || 0 }));
    fills.slice().sort((a, b) => a.start0 - b.start0).forEach(f => {
      const me = adj.get(f.id), nd = Math.min(f.nd, me.d), cut = me.d - nd, ne = me.s + nd, oe = me.s + me.d;
      if (cut > 1e-9) adj.forEach((x, id) => {
        if (id === f.id) return;
        if (x.s >= ne - 1e-6) x.s -= cut;
        else if (x.s + x.d > ne + 1e-6) x.d = Math.max(MINLEN(), (x.s + x.d > oe + 1e-6 ? x.s + x.d - cut : ne) - x.s);
      });
      me.d = nd; f.nd = nd;
    });
    if (fills.some(f => f.nd < MINLEN() - SLACK)) return refusePlan('shortSource');
    const at = R.main[0].start;
    const toRow = l => at + (adj.get(l.id) ? adj.get(l.id).s : (+l.start || 0)) - pk.p0;
    let newEnd = at;
    byP.forEach(l => { if (mainSet.has(l.id) && l.type !== 'group') newEnd = Math.max(newEnd, toRow(l) + adj.get(l.id).d); });
    if (!(newEnd > at)) return refusePlan('packEmpty');
    const u1 = R.main[n] ? R.main[n].start : R.main[n - 1].end;   // his clips' span (with the gap after the last): the clips after close up
    const plan = newPlan('Use my clips');
    const twinIds = new Set(), skip = new Set(mine.map(L => L.id));
    mine.forEach((L, k) => {
      plan.touched.add(L.id);
      unitLayers(L.id, map).forEach(x => plan.removes.add(x.id));
      twinsOf(R, R.main[k], map).forEach(t => { twinIds.add(t.id); plan.touched.add(t.id); unitLayers(t.id, map).forEach(x => plan.removes.add(x.id)); });
    });
    /* (fix 3) each rider's side of its clip in the stack, so it keeps that side of the template's row: a backdrop or a light leak under clip 2
       must not end up over the places because clip 1 sat lower */
    const zi = new Map(FM.scene.layers.map((l, i) => [l.id, i])), sides = [];
    fills.forEach(f => {
      const s0 = toRow(byP.get(f.id));
      (R.followers[f.L.id] || []).forEach(fid => {
        const x = map.get(fid);
        if (!x || twinIds.has(fid) || plan.removes.has(fid)) return;
        const off = Math.max(0, (+x.start || 0) - (+f.L.start || 0)), xd = +x.duration || 0;
        addLand(plan, fid, off < f.nd - R.eps ? s0 + off : Math.max(s0, s0 + f.nd - xd));   // past the place's end: slides back onto it (D6)
        sides.push({ id: fid, z: zi.get(fid), below: zi.get(fid) > zi.get(f.L.id) });
      });
    });
    const rp = ripple(plan, R, n, newEnd - u1, skip, newEnd, true);
    tailMove(plan, R, rp.end != null ? rp.end : newEnd, map);
    const pieces = [{ lo: 0, hi: at, i0: 0, k: 1 }];
    fills.forEach((f, k) => {
      const a = R.main[k].start, b = k + 1 < n ? R.main[k + 1].start : u1, keep = Math.max(0, Math.min(f.nd, b - a)), s0 = toRow(byP.get(f.id));
      pieces.push({ lo: a, hi: a + keep, i0: s0, k: 1 });
      if (a + keep < b) pieces.push({ lo: a + keep, hi: b, i0: s0 + keep, k: 0 });
    });
    pieces.push({ lo: u1, hi: BIG, i0: newEnd, k: 1 });
    riderPlan(R, map, tmMake(pieces, false)).attach(plan);
    const cb = couplingBlock(plan, R, map); if (cb) return refusePlan(cb.kind, cb);
    const anchor = mine[0].id;
    plan.pre.push(async () => {
      if (pk.released) throw new Error('the template’s files were let go before it was used');
      /* each place gets a record of its own of his file (as Duplicate's copy does: where it is stored is carried with it) */
      const recs = [];
      (plan.unmount = plan.unmount || []).push(() => recs.forEach(r => { if (FM.media.get(r.id) === r.rec && !FM.layerById(FM.scene, r.id)) FM.media.remove(r.id); if (FM.letGoMedia) FM.letGoMedia(r.rec); }));
      FM._importing = (FM._importing || 0) + 1;
      try {
        for (const f of fills) {
          let r = null;
          try { r = f.video ? await FM.loadVideoFile(f.rec.file) : await FM.loadImageFile(f.rec.file); } catch (e) { r = null; }
          if (!r) throw new Error('a clip’s footage would not open');
          if (FM._carryStoredFile) FM._carryStoredFile(f.rec, r);
          recs.push({ id: f.id, rec: r, f: f });
        }
      } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
      /* (fix 1) the files were held through those loads; if they went anyway, nothing is mounted blank: the step fails whole */
      if (pk.released) throw new Error('the template’s files were let go while his footage opened');
      const layers = JSON.parse(pk.json), byNew = new Map(layers.map(l => [l.id, l]));
      const box = new Map(fills.map(f => { const r0 = pk.recs.get(f.id), L0 = byNew.get(f.id); return [f.id, r0 && r0.width > 0 ? { width: r0.width, height: r0.height } : (L0 && L0.srcW > 0 ? { width: L0.srcW, height: L0.srcH } : null)]; }));
      layers.forEach(l => {
        const s0 = +l.start || 0, ns = toRow(l), a = adj.get(l.id);
        l.start = ns; if (ns !== s0) S.shiftKeys(l, ns - s0);
        if (a && Math.abs(a.d - (+l.duration || 0)) > 1e-12) l.duration = a.d;   // cut back by the shortenings it spans (fix 2)
      });
      recs.forEach(r => {
        const P = byNew.get(r.id), f = r.f;
        if (!P) return;
        P.duration = f.nd;
        if (f.video) P.trimStart = f.tr;
        P.type = r.rec.kind;
        if (f.L.name) P.name = f.L.name;
        if (FM._fitReplacedMedia) FM._fitReplacedMedia(P, box.get(r.id), r.rec);   // his file in the box the template's drew (queue 690)
        if (r.rec.width > 0 && r.rec.height > 0) { P.srcW = r.rec.width; P.srcH = r.rec.height; P.srcRev = Number.isInteger(P.mediaRev) && P.mediaRev >= 0 ? P.mediaRev : 0; }
        /* (fix 8) his clip's sound comes with its footage: muted stays muted, and unmuted plays at his volume (a curve moved with it) even
           in a place the template muted; with its sound taken out, the sound's own mute and volume, since that is what he heard */
        if (f.video && r.rec.kind === 'video') {
          const e = f.ear, v = e.volume, dv = (+P.start || 0) - (+f.L.start || 0);
          P.muted = !!e.muted;
          if (v && typeof v === 'object' && Array.isArray(v.kf)) { const c = JSON.parse(JSON.stringify(v)); c.kf.forEach(k => { k.t += dv; }); P.volume = c; }
          else P.volume = typeof v === 'number' ? v : 1;
          S.setFlag(P, 'muteByMode', !!(e === f.L && e.muted && e.sm && e.sm.muteByMode));
        }
      });
      pk.flagIds.forEach(id => { const l = byNew.get(id); if (l && S.setFlag(l, 'main', true)) muteIfMode(l); });
      pk.stayIds.forEach(id => { const l = byNew.get(id); if (l) S.setFlag(l, 'stay', true); });
      const block = xWrapRuns(layers, mainSet, pk.name), parts = xTemplateParts(block, mainSet);
      const keepRow = addRowMark();
      const ai = FM.scene.layers.findIndex(l => l.id === anchor);
      FM.scene.layers.splice.apply(FM.scene.layers, [ai >= 0 ? xSnap(ai) : 0, 0].concat(parts.row));
      plan.post.push(() => {
        try {
          /* (fix 3) each rider keeps its side of its clip: one that was under its clip goes directly under the template's row, one that
             was over it goes over the row; one already on its side stays where it is. Over the row top-most first and under it bottom-most
             first, so several keep their own order. */
          const row = parts.row, first = row[0], last = row[row.length - 1];
          if (first && last) {
            sides.slice().sort((p, q) => p.z - q.z).filter(sd => !sd.below).concat(sides.slice().sort((p, q) => q.z - p.z).filter(sd => sd.below)).forEach(sd => {
              const L = FM.scene.layers, x = FM.layerById(FM.scene, sd.id), xi = x ? L.indexOf(x) : -1, fi = L.indexOf(first), li = L.indexOf(last);
              if (xi < 0 || fi < 0 || li < 0 || !FM.moveLayers) return;
              const unit = unitLayers(sd.id, byIdMap()).map(l => l.id);
              if (sd.below && xi < fi) { const nx = L.slice(li + 1).find(l => unit.indexOf(l.id) < 0); FM.moveLayers(unit, nx ? nx.id : null); }
              else if (!sd.below && xi > li) FM.moveLayers(unit, first.id);
            });
          }
          xPlaceBands(S.classify(FM.scene), parts.loose, mainSet);
        } finally { keepRow(); }
      });
      /* the places he filled never show the template's own files: those are not mounted, and let go once the step is in */
      const filled = new Set(fills.map(f => f.id)), recs0 = pk.recs, lost0 = pk.lost;
      pk.recs = new Map(Array.from(recs0).filter(e => !filled.has(e[0])));
      pk.lost = lost0.filter(x => !filled.has(x.id));
      try { xMount(pk, block, plan); } finally { pk.recs = recs0; pk.lost = lost0; }
      plan.after = () => filled.forEach(id => { const r0 = recs0.get(id); if (r0 && FM.letGoMedia) FM.letGoMedia(r0); });
      recs.forEach(r => {
        FM.media.set(r.id, r.rec);
        if (r.rec.kind === 'video' && r.rec.el && !r.rec._smSeek) { r.rec._smSeek = true; r.rec.el.addEventListener('seeked', () => { if (!FM.playing && FM.requestRender) FM.requestRender(); }); }
        if (FM.wireVideoRepaint) FM.wireVideoRepaint(r.rec);
      });
      plan.mints = true;
    });
    plan.selectNone = true;   // the board UMC-3: the project row and the line, nothing picked
    plan.time = at;
    plan.say = line('clipsPlaced', n) + (pk.camera ? ' · ' + line('packCamera') : '');
    plan.sayUndo = true;
    return plan;
  };
  /* read first (S.reading holds the editor switch shut, as a pick does), then ONE step; the playhead is the one at the tap (§3.7).
     #1243 S21: `pre` ({ pk, t }) is a pack Templates already read for its choice (and the playhead at that tap), used once */
  function xRun(kind, id, label, mk, pre) {
    const t = pre && pre.t != null ? pre.t : (FM.time || 0);
    /* (fix 1) the pack is held while its step runs (its own loads included), and its timer starts again when the step is over, which is the
       window a line's retry has always had. A step that waited in the runner's queue past the timer finds the pack let go: it reads it
       again, as this does, instead of failing */
    const go = pk => {
      S.holdPack(pk);
      const p = S.edit(label, R => {
        if (pk.released) { setTimeout(() => { xRun(kind, id, label, mk, { t: t }); }, 0); return null; }
        return mk(R, pk, t);
      });
      Promise.resolve(p).then(() => S.unholdPack(pk), () => S.unholdPack(pk));
      return p;
    };
    if (pre && pre.pk && !pre.pk.missing && !pre.pk.released && !pre.pk.used) return go(pre.pk);
    return (async () => {
      S.reading++;
      let pk = null;
      try { pk = await S.readPack(kind, id); } finally { S.reading--; }
      if (!pk) return false;
      if (pk.missing) return S.edit(label, R => mk(R, pk, t));   // refuses in its own words
      return go(pk);
    })();
  }
  S.letGoPack = function (pk) { if (pk && !pk.missing && pk.recs && !(pk.hold > 0)) xRelease(pk); };   // a pack read for Templates' choice that nothing used (fix 4: a { missing } one holds nothing)
  /* (fix 6) his first clips fade into each other ({ a, b }, the two clip numbers), or null: Use my clips is not offered then */
  S.mineFades = function (R, n) {
    for (let k = 1; R && k <= n && k < R.main.length; k++) { const sm = R.main[k].seam; if (sm && sm.kind === 'blend') return { a: k, b: k + 1 }; }
    return null;
  };
  Object.assign(S.cmd, {
    addShape(kind, o, t) { t = t == null ? FM.time : t; return S.edit('Add shape', R => S.planAddShape(R, kind, o, t)); },
    addElement(eid) { return xRun('element', eid, 'Add element', S.planAddElement); },
    addTemplate(tid, pre) { return xRun('template', tid, 'Add template', S.planAddTemplate, pre); },
    useMyClips(tid, pre) { return xRun('template', tid, 'Use my clips', S.planUseMyClips, pre); }
  });
  /* ═══ review #4: THE LAST PIECE OF AN INSERTED ELEMENT TAKES ITS GROUP WITH IT (DESIGN §2.5 "When a Simple delete removes the last
     member it removes the empty group in the same step"). The tray's 🗑 on anything that is not a clip runs Full's own delete
     (FM.deleteLayer; FM.deleteSelected for several), and Full's delete never removes a parent it empties, so deleting the bar and then
     the words of a lower third left an empty "Lower third" group in the document — nothing in Simple, an empty group row in Full.
     When the delete would leave a moves-together wrapper (sm.unit) with no layer in it but groups (a sound still counts as a piece), it
     now runs as ONE Simple step: Full's
     own delete, unchanged, inside the runner (history is muted there, so its own commit adds nothing), then the emptied wrapper and any
     group left empty inside it, in the same step (one Undo brings the piece back inside its group). Every other item delete is exactly
     today's Full call, outside the runner. Not arranging, not adopting: it moves nothing, so it works with a friend in the session, and
     a locked or leased piece asks first, like Delete effect. No Full file changes. */
  const xDrawnLeft = (gid, gone) => (FM.groupDescendants ? FM.groupDescendants(gid) : []).filter(d => d && d.type !== 'group' && !gone.has(d.id)).length;
  function unitsEmptiedBy(ids) {
    const gone = new Set();
    (ids || []).forEach(id => {
      const l = FM.layerById(FM.scene, id); if (!l) return;
      gone.add(id);
      if (l.type === 'group' && FM.groupDescendants) FM.groupDescendants(id).forEach(d => { if (d) gone.add(d.id); });
    });
    return FM.scene.layers.filter(g => g && g.type === 'group' && g.sm && g.sm.unit === true && !gone.has(g.id) &&
      xDrawnLeft(g.id, new Set()) > 0 && xDrawnLeft(g.id, gone) === 0).map(g => g.id);
  }
  S.unitsEmptiedBy = unitsEmptiedBy;
  S.planDeleteItems = function (R, ids, many) {
    const live = (ids || []).filter(id => FM.layerById(FM.scene, id) && !R.isMain(id));
    if (!live.length) return refusePlan('gone');
    const wrappers = unitsEmptiedBy(live);
    const plan = newPlan('Delete'); plan.arranges = false; plan.adopts = false; plan.selectNone = true;
    live.forEach(id => plan.touched.add(id));
    plan.pre.push(async () => {
      /* Full's own delete of the pieces picked at the tap (several: its multi-delete, over exactly those) */
      if (many && FM.deleteSelected) { FM.scene.selectedIds = live.slice(); FM.scene.selectedId = live[0]; FM.deleteSelected(); }
      else live.forEach(id => { if (FM.layerById(FM.scene, id) && FM.deleteLayer) FM.deleteLayer(id); });
      const drop = new Set();
      wrappers.forEach(gid => {
        if (!FM.layerById(FM.scene, gid) || xDrawnLeft(gid, new Set()) > 0) return;
        drop.add(gid);
        (FM.groupDescendants ? FM.groupDescendants(gid) : []).forEach(d => { if (d) drop.add(d.id); });
      });
      if (drop.size) FM.scene.layers = FM.scene.layers.filter(l => !drop.has(l.id));
    });
    return plan;
  };
  Object.assign(S.cmd, {
    /* the tray's 🗑 for what is not a clip: `ids` as picked at the tap, `many` from the several-selected tray */
    deleteItems(ids, many) {
      ids = (ids || []).slice();
      /* nothing would be left empty: Full's own delete, exactly as the tray has always called it */
      if (!unitsEmptiedBy(ids).length) {
        if (many) { if (FM.deleteSelected) FM.deleteSelected(); }
        else if (ids[0] && FM.deleteLayer) FM.deleteLayer(ids[0]);
        return Promise.resolve(true);
      }
      return S.edit('Delete', R => S.planDeleteItems(R, ids, many));
    }
  });

  /* ═══ PHASE 3 · TEMPLATE REPLACE (queue 980; his #619 / #343: pressing a template should offer to SWAP THE MEDIA. DESIGN §0.4 B28
     "template fill routes through Simple's Replace … only while Simple is on screen"; §3.6 Replace row "Template fill
     (js/template-fill.js:261-270) routes each slot through this command only while Simple is on screen (1 Oct, §0.4 B28), one step per
     slot, so a Simple template filled with shorter phone clips has no gaps and every title stays on its clip; in Full it keeps today's
     FM.replaceMedia exactly"; §7.3; §14.2 the template-fill row). ═══
     Insert your Media's Replace Media calls FM.spine.cmd.fillReplace while Simple is on screen (js/template-fill.js; in Full it is
     today's FM.replaceMedia). The picker runs AT THE TAP, outside the runner (FM.pickReplacement always settles; nothing awaits before
     it, so the tap's gesture reaches the picker on an iPhone), then ONE step labelled Replace clip through the tray's own plan
     (planReplace: the slot kept, a shorter clip a tail trim that closes up behind it, a title cut off sliding back onto its clip (D6), a
     sound twin given the same file, the gate, the locks and the refusals). One rule more than the tray needs, because the sheet lists
     layers the tray never reaches: a slot INSIDE a block (a photo in a masking frame; §9.1 "no trim … inside") takes a file that keeps
     its length, as Full does, and refuses a shorter one with Open in Full. Every line goes where he is looking: the sheet covers #sm-say,
     so js/simple-tools.js shows Simple's lines on the sheet (FM.spine.sayOver, js/spine.js). No DOM here. */
  /* the length the slot keeps with this file: replaceMediaWith's own clamp, as planReplace works it out */
  S.fillLength = function (L, nrec) {
    const d0 = +L.duration || 0;
    if (!(nrec && nrec.kind === 'video' && nrec.duration > 0)) return d0;
    const tr = Math.max(0, Math.min(+L.trimStart || 0, nrec.duration - 0.05));
    const avail = FM.maxDurForSource ? FM.maxDurForSource(L, nrec.duration - tr) : (nrec.duration - tr) / (FM.speedAt(L, +L.start || 0) || 1);
    return Math.max(0.1, Math.min(d0, avail));
  };
  S.planFillReplace = function (R, id, nrec) {
    const L = byIdMap().get(id);
    if (!L || !nrec) return refusePlan('gone');
    /* a picture or a video with no item of its own and no place in the clip row is a layer inside a block (js/spine.js §1: a block's
       members are not units) */
    const inBlock = !R.isMain(id) && !R.units[id] && (L.type === 'video' || L.type === 'image');
    if (inBlock && S.fillLength(L, nrec) < (+L.duration || 0) - 1e-9) return refusePlan('replaceInGroup');
    return S.planReplace(R, id, nrec);
  };
  Object.assign(S.cmd, {
    /* Insert your Media's Replace Media over Simple: resolves true when the swap is in, false when nothing was picked or the step refused */
    async fillReplace(id) {
      const pid = FM.startedIn ? FM.startedIn() : null;
      const nrec = await FM.pickReplacement(id);
      if (!nrec) return false;
      if (FM.stillIn && !FM.stillIn(pid)) { if (FM.letGoMedia) FM.letGoMedia(nrec); return false; }
      return S.edit('Replace clip', R => S.planFillReplace(R, id, nrec));
    }
  });

  /* ═══ #1243 R RELEASE 10 · S27 A, SLIDE (1243-R (c) row 10; 1243-B "S27"; R (a) "Slide: ‹ · filmstrip · ±1 frame"). His words, 8 Nov:
     "it should have a button on the layer or it should have a button in the settings menu that lets you actually slide it along, because we
     have the slide option in the complex editor. I feel like the simple editor should have that as well. So instead of like you want to like
     get a different scene and like for the clip to like start a second earlier, you now have to drag and extend both sides and like blah blah
     blah. Instead you can just slide it and then it's like super simple and easy."
     SLIDE changes WHICH part of the footage a video shows (its trimStart) and nothing else: the clip keeps its place and its length, its keys
     stay where they are, nothing ripples (a look, not an arrangement). The maths is Full's ⇄ pill's (js/timeline.js, the SLIP block:
     max = m.duration − FM.layerSourceAdvance(layer, layer.duration), the drag clamped to [0, max], shown only past 0.05 s of spare footage);
     Full's own code is not touched. What Simple adds, because "the clip's own sound slips with it": the sound taken out of the clip (its
     twin, §4.6, matched by the clip's exact clock) gets the same trimStart, so sound and picture stay together and it stays the clip's twin;
     and a copy that plays in a sound's place (Full's Reduce noise, Quieter background's copy, or Remove vocals: the WHOLE file on the same
     clock, tied by karaokeOf) goes with its sound — exactly when Full's own history sync would carry it (its clock still the sound's). ═══ */
  const SLIDE_MIN = 0.05;   // Full's pill: `m.duration - advTotal > 0.05`, nothing to slip otherwise
  const isSlideKind = L => !!L && L.type === 'video' && L.audioOnly !== true && !(L.sm && (L.sm.snd === true || L.sm.twin === true));
  /* the range a video's trimStart can take, [0, max] (max: the footage the clip does not show), or null with no footage of known length */
  S.slideRange = function (L) {
    if (!isSlideKind(L)) return null;
    const m = FM.media && FM.media.get ? FM.media.get(L.id) : null;
    if (!m || !(m.duration > 0) || !isFinite(m.duration)) return null;
    const d = +L.duration || 0, adv = FM.layerSourceAdvance ? FM.layerSourceAdvance(L, d) : d * FM.speedAt(L, +L.start || 0);
    if (!isFinite(adv) || !(adv > 0)) return null;
    return { src: m.duration, adv: adv, max: Math.max(0, m.duration - adv), trim: Math.max(0, +L.trimStart || 0) };
  };
  /* null (not a video picture), 'unknown' (its footage not read yet), 'missing' (no footage on this device and none being read in: spine.js
     mediaState's 'missing', e.g. a file saved without it — waiting will not bring it, review R10-4/R10-5), 'whole' (it already shows all of
     its footage: nothing spare on either side, so it cannot slide), or 'ok' */
  S.slideState = function (L) {
    if (!isSlideKind(L)) return null;
    const r = S.slideRange(L);
    if (r) return r.max > SLIDE_MIN ? 'ok' : 'whole';
    const m = FM.media && FM.media.get ? FM.media.get(L.id) : null, hyd = !!(FM.storage && FM.storage.hydrating && FM.storage.hydrating());
    return !m && !hyd ? 'missing' : 'unknown';
  };
  /* the copies that play in place of `src` on its own clock (history.js commit's FM.syncKaraokeTimingFrom rule: an untouched copy) */
  const slideClock = l => [+l.start || 0, +l.duration || 0, +l.trimStart || 0, !!l.reversed, JSON.stringify(l.speed == null ? 1 : l.speed)].join('|');
  function sameClockCopies(src) {
    const k = slideClock(src);
    return FM.scene.layers.filter(c => c && c !== src && c.karaokeOf === src.id && c.type === 'video' && slideClock(c) === k);
  }
  /* THE LAYERS A SLIDE MOVES TOGETHER: the clip, its own taken-out sound wherever that sound is — a main clip's, a lifted clip's, one set to
     Stay put (S.isTwinOf, found in the whole scene as planIntoRow finds them: R.followers lists only a main clip's, review R10-1) — and the
     copies that play in place of either on its clock. Slide's row previews all of them and the command writes all of them, so the picture
     and its sound never part, not even mid-drag (a redraw then still reads the sound as the clip's own, review R10-4). */
  S.slideMovers = function (L, eps) {
    const twins = FM.scene.layers.filter(t => S.isTwinOf(t, L, eps));
    const movers = [L].concat(twins), copies = [];
    movers.forEach(x => sameClockCopies(x).forEach(c => { if (movers.indexOf(c) < 0 && copies.indexOf(c) < 0) copies.push(c); }));
    return movers.concat(copies);
  };
  S.planSlide = function (R, id, ts) {
    const map = byIdMap(), L = map.get(id);
    if (!L) return refusePlan('gone');
    const st = S.slideState(L);
    if (!st) return refusePlan('noSlide');
    if (st !== 'ok') return refusePlan(st === 'whole' ? 'slideWhole' : st === 'missing' ? 'slideMissing' : 'slideUnknown');
    if (typeof ts !== 'number' || !isFinite(ts)) return refusePlan('gone');
    const r = S.slideRange(L), to = Math.max(0, Math.min(r.max, ts));
    if (Math.abs(to - r.trim) < 1e-6) return refusePlan(ts < -1e-9 || ts > r.max + 1e-9 ? 'slideEnd' : 'nothingChanged');
    const all = S.slideMovers(L, R.eps);
    const plan = newPlan('Slide'); plan.arranges = false; plan.adopts = false; plan.keepSel = true;
    all.forEach(x => plan.touched.add(x.id));
    plan.writes.push(() => { all.forEach(x => { x.trimStart = to; }); });
    plan.after = () => { if (FM.seekVideosToTime) FM.seekVideosToTime(); if (FM.requestRender) FM.requestRender(); if (FM.reconcileAudio) FM.reconcileAudio(); };
    const from = L.reversed ? to + r.adv : to;
    plan.live = line('slid', from);
    /* a caption track that follows this clip was timed to the words it showed: say so, change nothing (1243-B S27 change 1) */
    if ((R.followers[id] || []).some(f => R.units[f] && R.units[f].kind === 'captions')) plan.say = line('slid', from) + ' · ' + line('slideCaptions');
    return plan;
  };
  Object.assign(S.cmd, {
    slide(id, ts) { return S.edit('Slide', R => S.planSlide(R, id, ts)); },
    /* ±n frames (the project's frames) in the order the picture plays: a reversed clip shows its footage backwards, so the frame after its
       first is EARLIER in the file, and "+1 frame" moves its window down the file */
    slideFrames(id, n) {
      return S.edit('Slide', R => {
        const L = FM.layerById(FM.scene, id), r = L ? S.slideRange(L) : null;
        if (!L || !r) return S.planSlide(R, id, NaN);
        return S.planSlide(R, id, r.trim + (L.reversed ? -n : n) / fps());
      });
    }
  });
})(window.FM);
