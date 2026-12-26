/* FreeMotion — live collaboration (queue 921), STAGE S2: the per-device engine (spec §8–§13).
 *
 * One Session runs on every device in a room. It owns the two trees (`base` and the live document it
 * reaches through a DocAdapter), the tick scheduler (§9), the receive rules (§8), per-person undo
 * (§10), the divergence detector (§11.4), the offline outbox (§13) and the link state machine (§12).
 *
 * ⚠️ PURE OF THE APP, like the Host. It takes a DocAdapter and a Link, so the whole engine can be run
 * against plain objects in a test with no DOM at all — which is what makes the fuzz and the tier-2
 * rules testable without three browsers.
 *
 * The owner's Session wraps an `FM.collab.Host`: its `base` IS `host.base`, because the owner's copy
 * is the authoritative one by definition. A guest's `base` is the host-confirmed state plus its own
 * outstanding ops, which is what makes "the last person to let go wins" (§8) a local decision.
 *
 * WHAT S2 DELIBERATELY DOES NOT DO: no signalling, no WebRTC, no media transfer, no presence, no UI.
 * A session only exists once something outside this file hands it a Link, and in S2 the only things
 * that do are the test agent and the suite.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const C = FM.collab = FM.collab || {};
  const P = C.path, D = C.diff;
  const LIM = C.LIMITS;
  const canon = P.canon, eq = P.eq, clone = P.clone, cyrb53 = P.cyrb53;

  /* §5.1: the owner's workspace pointers are his, not the document's. They must not travel, they must
     not be diffed, and they must not reach the hash — a guest whose copy came from a template would
     otherwise disagree with the host forever about a key it can never be told the value of. */
  const DENY = ['ofTemplate', 'ofTemplateRev', 'ofElement', 'returnTo', 'fromTemplate'];

  function viewOfProject(project) {
    const out = {};
    const ks = Object.keys(project || {});
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      if (DENY.indexOf(k) >= 0) continue;
      if (!P.syncable(k)) continue;                 // `_` keys and anything no path can name
      out[k] = project[k];
    }
    return out;
  }

  function pathOf(op) { return op.p || ['L', op.id]; }
  /* S7: an insert into the comment list or a reply list, or the first list itself — the ops whose value
     the host rewrites (`by`, `at`) on the way through. */
  function commentStamp(op) {
    const p = op && op.p;
    if (!Array.isArray(p) || p[0] !== 'P' || p[1] !== 'comments') return false;
    return op.o === 'ai' || (op.o === 's' && p.length === 2);
  }
  /* queue 987: a new NOTE, whose author the host writes the same way (collab-host.js `stampNotes`). Only the OWNER's
     own tick takes it straight into live, because only there is it synchronous with the diff it came from (below).
     A guest's comes back in its ack through the ordinary rule — NOT past a hold, as a comment's does: a note is typed
     into where it sits, and the ack's copy of its words is older than what is under the finger. */
  function noteStamp(op) {
    const p = op && op.p;
    return Array.isArray(p) && p.length === 2 && p[0] === 'P' && p[1] === 'notes' && (op.o === 'ai' || op.o === 's');
  }
  function isStructuralOp(op) { return op.o === 'lr' || op.o === 'ar'; }
  function isMoveOp(op) { return op.o === 'li' || op.o === 'mv' || op.o === 'ai' || op.o === 'am'; }

  /* The layer-ish part of a path, for the summary the adapter refreshes from. */
  function layerIdOf(op) {
    if (op.o === 'li' || op.o === 'lr' || op.o === 'mv') return op.id || null;
    const p = op.p;
    return (Array.isArray(p) && p[0] === 'L' && p.length > 1) ? p[1] : null;
  }

  /* ═══ §8.5 · THE HOST'S CORRECTION OF A VALUE WE SENT (hunt/fz-clamp, found by the S1 convergence fuzz) ════════════
   * Our own ack carries what the host sequenced (`ack.ops`, the ECHO of our tx) and then `ack.fix`: the invariants it ran
   * on a clone (§7.1 step 8: the sanitiser's clamps, the project clamp, the parent-cycle repair). §8.5 lands all of it in
   * base, and in live "unless a later cid owns that path" — right for an echo, which is OLDER than the later cid's value.
   * ⚠️ A CORRECTION IS NOT OLDER, AND HOLDING IT BACK NEVER ENDS. A guest whose screen holds a value the host will not keep
   * (Tilt Shift's centre at 5.868, range 0–1) with a second tx on that path in flight: the first ack puts the clamped 1 in
   * base and leaves live at 5.868, because the second tx owns the path; the next diff sees base 1 against live 5.868 and
   * sends 5.868 AGAIN, so when the second ack lands the third tx owns the path, and so on, one tx per round trip for as
   * long as the session lasts. Its live tree never shows the 1 every other device shows, its pending never empties, and
   * §11.4's hash cannot heal it (onHash stands down while anything is outstanding). The fuzz caught it at rest after 300
   * rounds (seed 20260923): g2's base and live at 5.868, the host at 1, one pending path.
   * So a correction ALSO lands in live, later cid or not, when this ack echoes our own `s`/`d` at exactly that path and
   * both base and live still hold what that echo wrote — i.e. the later cid on that path is the same value again, which
   * the host will correct the same way. Returns one boolean per `fix` op. Measured BEFORE the ack touches base.
   * What it cannot break:
   *  · a newer value is kept: if the person has moved on (live or base differs from the echo), the correction waits
   *    for that value's own ack exactly as §8.5 always said, so the last to let go still wins;
   *  · it touches only live, and only on a path base is already being given; the later tx's own ack still lands
   *    (echo, then the same correction), so applying it early is idempotent and order-safe;
   *  · a finger is still respected: the caller keeps the held rule (§8.2), so nothing jumps under a drag;
   *  · a refusal's repair is untouched: a refused op is not in `ack.ops`, so it has no echo to match;
   *  · an ack that never arrived (offline) is replayed from the host's ack cache, which keeps the invariant fix, and
   *    this is asked again of the state the device is in by then.
   * The fuzz's own guest model (tests.js guest921) calls this function rather than a copy of it, so the two cannot drift. */
  function ownCorrections(base, live, echo, fix) {
    const wrote = Object.create(null);
    for (let i = 0; i < (echo || []).length; i++) {
      const e = echo[i];
      if (e && (e.o === 's' || e.o === 'd') && Array.isArray(e.p)) wrote[P.key(e.p)] = e;
    }
    const out = [];
    for (let j = 0; j < (fix || []).length; j++) {
      const f = fix[j];
      let take = false;
      if (f && (f.o === 's' || f.o === 'd') && Array.isArray(f.p)) {
        const e = wrote[P.key(f.p)];
        if (e) {
          const v = (e.o === 's') ? e.v : undefined;
          take = eq(D.valueAt(live, f.p), v) && eq(D.valueAt(base, f.p), v);
        }
      }
      out.push(take);
    }
    return out;
  }

  /* ═══ #1296 (hunt MEDIUM): A GUEST CHECKS WHAT THE HOST SENDS BEFORE IT TOUCHES BASE OR LIVE ═══════════════════════════════════
   * The host checks every op a guest sends (validOp, §7.1 step 1) and runs the sanitiser over every layer it touches (§7.1 step 8),
   * but a guest applied the host's batches, tails, acks and later snapshots with collab-diff's apply alone, which looks at the path
   * and the key and never at the value. A host that is not this app (or a modified copy of it) could set a fill picture or a label
   * colour to a remote address, a request out of the guest's device every time the layer is drawn, or a size the compositor would
   * try to allocate, and the guest's autosave kept it.
   * So an incoming op is asked first: the host's own shape check (Host.validOp: a known kind, a path the grammar can name, finite
   * numbers, strings of at most STRING_LEAF but for a fill picture, a value under OP_VALUE_BYTES); whether it writes inside a list no
   * honest host writes inside (atomicReach), or names an entry by another key than its list is kept by (otherKey); and, at any depth
   * and for every kind that writes, whether the sanitiser the host runs over the layer (or the project) keeps what the op wrote,
   * judged on a scratch copy (judgeIn, layerIn). A refused op touches NEITHER tree. Refusing it on
   * screen alone is the trap: base would hold the value, and the next diff would send the screen's old value back as this guest's own
   * edit.
   * An honest host never trips it: what it sequences passed validOp at its door, and its batch carries the sanitiser's repair of any
   * value it took (the `fix` after the ops), which passes, so base and live end where the host's base is. Nothing new travels.
   * A WHOLE value is not refused but taken as the sanitiser keeps it (a new layer, a layer set whole, a gradient or a keyframed size
   * set whole): the host's repair of one is written a level down (a gradient's angle, a layer's fill picture), and refused whole on a
   * guest it would land on nothing ('gone'), leaving that layer or gradient missing there until a resync. Taken as kept, the repair
   * is a no op, and the value the host invented still never lands. */
  const plain1296 = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
  const listOf = function (v) { return Array.isArray(v) ? v : []; };
  /* a copy of an op with another value (own keys only: a `__proto__` key in a peer's message is never copied through a setter) */
  function withValue(op, v) {
    const out = {};
    Object.keys(op).forEach(function (k) { if (k !== '__proto__') out[k] = op[k]; });
    out.v = v;
    return out;
  }
  /* → the op to take (the op itself, or a copy holding what the sanitiser keeps of a whole value), or null to refuse it. `seen`: the
     layer (or the project) as the ops already taken from the same message leave it, which base does not hold yet. */
  function checkIn(op, base, seen, echo, also, bare) {
    const st = FM.storage, H = C.Host;
    if (H && typeof H.validOp === 'function' && H.validOp(op)) return null;
    if (atomicReach(op) || otherKey(op)) return null;
    if (!st || typeof st._sanitizeLayers !== 'function' || typeof st._clampProjectDims !== 'function') return op;
    const p = op.p;
    if (op.o === 'li' || (op.o === 's' && Array.isArray(p) && p.length === 2 && p[0] === 'L')) return layerIn(op, base, seen);
    if (!Array.isArray(p)) return op;
    if (op.o === 'ar' || op.o === 'am') { moveSeen(op, base, seen); return op; }      // a removal or a move brings no value in
    if (op.o !== 's' && op.o !== 'd' && op.o !== 'ai') return op;
    if (p[0] === 'L' && p.length >= 3) return judgeIn(op, base, seen, false, echo, also, bare);
    if (p[0] === 'P' && p.length >= 2) return judgeIn(op, base, seen, true, echo, also, bare);
    return op;
  }
  /* …but it changes the list the next op of the same message is judged in. Somebody takes one mask away and adds another, in a list that is full: judged in
     the list as it was BEFORE the removal, the new one was one too many, and this guest alone went without it until the two copies were next compared. */
  function moveSeen(op, base, seen) {
    const p = op.p, inProject = p[0] === 'P';
    if (p.length < 3 || !(inProject || p[0] === 'L')) return;
    const at = inProject ? 'P' : P.key(p.slice(0, 2));
    const holder = (at in seen) ? seen[at] : (inProject ? (base && base.project) : D.valueAt(base, p.slice(0, 2)));
    if (!plain1296(holder)) return;
    const h = clone(holder);
    if (D.apply(inProject ? { project: h } : { layers: [h] }, op) === 'ok') seen[at] = h;
  }
  /* Is OP one of the ops this guest sent (SENT: the entry its ack answers), come back? The same kind at the same place with the same
     value; the host may have moved its anchor, so that is not asked. An ack's ops were taken for the echo by their count alone, so a host
     could put any value there, for a place base does not hold, and have it written to the screen unjudged. */
  function sentThis(op, sent) {
    return !!op && (sent || []).some(function (e) {
      return !!e && e.o === op.o && e.id === op.id && e.k === op.k && eq(e.p, op.p) && eq(e.v, op.v);
    });
  }
  /* The entries a full list loses when one more goes in. The sanitiser keeps the first N, so a host that puts each new one at the FRONT had
     every one kept, and the last one fell only in the scratch copy: the list here grew without end. An honest host's own repair takes the
     last one out too, right after the op; here it then lands on nothing. Only a name an op can carry counts as one (KEYVAL_RE): a note called
     'bad 0' was asked to go by an op that lands on nothing, so a list of such grew past its end, and five hundred removals went with every entry put in. */
  function shedBy(full, fit, field) {
    if (!Array.isArray(full) || !Array.isArray(fit) || fit.length >= full.length) return [];
    const left = Object.create(null), named = function (e) { return !!e && typeof e[field] === 'string' && P.KEYVAL_RE.test(e[field]); };
    fit.forEach(function (e) { if (named(e)) left[e[field]] = 1; });
    return full.filter(function (e) { return named(e) && !left[e[field]]; }).map(function (e) { return P.keyedSeg(field, e[field]); });
  }
  /* An element op into an array the diff only ever sets whole (collab-path.js ATOMIC: a key list, a mask path, the caption cues, the
     markers…), or a path that reaches inside one by an id. No honest host sends either: those arrays are never keyed (arrayMode), so
     their changes travel as one `s` of the whole list. A host that sends one is reaching past the checks below: an entry of 1e12 put
     into an animated font size, then its value set by its id. */
  function atomicReach(op) {
    const p = op.p, A = P.ATOMIC;
    if (!Array.isArray(p) || !A) return false;
    const atomic = function (k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(A, k); };
    if (op.o === 'ai' && atomic(p[p.length - 1])) return true;
    for (let i = 1; i < p.length; i++) if (P.isKeyedSeg(p[i]) && atomic(p[i - 1])) return true;
    return false;
  }
  /* A list's entries are told apart by the ONE field the list is kept by: `uid` for effects, sound effects and behaviours, `id` for every other
     (collab-path.js KEYED, arrayMode), so an honest op never names one by the other. A host that put a note in under a `uid` slipped past the
     count above: the one a full list lost for it had none, so nothing was taken out here, and its next op took that `uid` away again. */
  function otherKey(op) {
    const p = op.p, K = P.KEYED;
    if (!Array.isArray(p) || !K) return false;
    const other = function (list, seg) {
      return P.isKeyedSeg(seg) && P.keyedField(seg) !== (typeof list === 'string' && Object.prototype.hasOwnProperty.call(K, list) ? K[list] : 'id');
    };
    if (op.o === 'ai' && other(p[p.length - 1], op.k)) return true;
    for (let i = 1; i < p.length; i++) if (other(p[i - 1], p[i])) return true;
    return false;
  }
  /* An order statement puts one keyed list in another order: the layer list (no path), or a list whose entries are told apart by an `id` or a
     `uid` (collab-diff.js orderStatementsFor). It was handed on unread, so a host could name a key list by its times and an animation then
     ran in another order, and an entry that is no statement at all threw half way through the batch. */
  function orderFits(st) {
    if (!plain1296(st) || !Array.isArray(st.k)) return false;
    if (!st.k.every(function (k) { return k == null || typeof k === 'string' || typeof k === 'number'; })) return false;   // an object is asked for its word, and can throw half way
    if (st.p == null) return st.f == null || st.f === 'id';
    return P.valid(st.p) && st.p.length > 1 && (st.f === 'id' || st.f === 'uid') && !atomicReach({ o: 'ai', p: st.p });
  }
  /* EVERY op under a layer key or a project key, at any depth and of any kind that writes (`s`, `d`, `ai`): it is applied to a scratch
     copy of its layer (or of the project), the sanitiser runs over that copy as the host's own invariant runs over a layer it touched
     (collab-host.js applyAndFix; clampProjectDims for the project), and the op is taken only when the sanitiser keeps what it wrote, at
     the place it wrote it: a key list's entry, an effect's parameter, a transform taken away. Asked at the op's own place, a part of
     the layer the op did not touch cannot refuse it. A whole value (an `s` of a layer or project key, an element put into a keyed
     list) that the sanitiser changes is taken as it keeps it, because the honest host's repair of one is written a level down and
     would land on nothing here; one it drops is refused. */
  /* `echo()`: is the op this guest's own, coming back at the head of its ack (sentThis)? Base can lack its place by then (renamed, then
     deleted before the ack), and it lands on nothing; it is taken as before, so §8.5's echo count is not cut. Any OTHER op whose place base
     lacks ('gone', or a layer base does not hold) or that apply calls 'bad' is refused: in base it lands on nothing anyway, and live
     may hold that place on its own (an edit not sent yet), where an unjudged value would land. 'noop' is taken.
     `also`: the removals that go with the op (shedBy), put after it by admitIncoming. `bare`: the parents a delete left empty, for its last look. */
  function judgeIn(op, base, seen, inProject, echo, also, bare) {
    const st = FM.storage, p = op.p;
    const at = inProject ? 'P' : P.key(p.slice(0, 2));
    const holder = (at in seen) ? seen[at] : (inProject ? (base && base.project) : D.valueAt(base, p.slice(0, 2)));
    if (!plain1296(holder)) return (echo && echo()) ? op : null;
    const box = function (h) { return inProject ? { project: h } : { layers: [h] }; };
    const scratch = clone(holder);
    const tried = D.apply(box(scratch), op);
    if (tried !== 'ok') return (tried === 'noop' || (echo && echo())) ? op : null;
    const judged = clone(scratch);
    try { if (inProject) st._clampProjectDims(judged); else st._sanitizeLayers([judged]); } catch (e) { return null; }
    const where = (op.o === 'ai') ? p.concat(op.k) : p;
    const wrote = D.valueAt(box(scratch), where), kept = D.valueAt(box(judged), where);
    let out = [];
    if (op.o === 'ai' && kept !== undefined) {
      const full = D.valueAt(box(scratch), p), fit = listOf(D.valueAt(box(judged), p));
      out = shedBy(full, fit, P.keyedField(op.k));
      if (full.length - fit.length > out.length) return null;   // one with no name of its own fell out: it cannot be taken out here, so the new one stays out
    }
    const shed = function (h) { out.forEach(function (k) { const ar = { o: 'ar', p: p.concat(k) }; D.apply(box(h), ar); if (also) also.push(ar); }); return h; };
    /* a delete leaves nothing at its place, and nothing is also what is left there when the sanitiser drops the whole container (an
       effect whose type was deleted is dropped by sanitizeEffects): so the place's parent has to survive the sanitiser as well,
       wherever it was there before. A delete whose parent the sanitiser drops is refused. One that took the LAST thing out of its parent is not such a
       delete (#1296, L85): an overlay that stayed put becomes a main clip, its one mark goes and the other comes right after it, and refused here
       the clip was a main clip for everyone but the friends. What is still empty when the whole message is in goes too (admitIncoming). */
    const up = where.slice(0, -1), left = (op.o === 'd') ? D.valueAt(box(scratch), up) : undefined;
    const parentLost = left !== undefined && D.valueAt(box(judged), up) === undefined, emptied = parentLost && plain1296(left) && !Object.keys(left).length;
    if (emptied && bare) bare.push(up);
    if ((!parentLost || emptied) && (eq(wrote, kept) || holdsAlready(base, op))) { seen[at] = shed(scratch); return op; }
    /* an object or a list, at any depth (a keyframed effect parameter carrying the clip's loopMode on its first key: the host's repair
       deletes the loopMode under it, which lands on nothing here if the object itself was refused) */
    const whole = (op.o === 'ai') || (op.o === 's' && op.v !== null && typeof op.v === 'object');
    if (!whole || kept === undefined) return null;
    const fixed = withValue(op, clone(kept));
    const again = clone(holder);
    D.apply(box(again), fixed);
    seen[at] = shed(again);
    return fixed;
  }
  /* a whole layer (an `li`, or an `s` on the layer itself): taken as the sanitiser keeps the whole layer, which is what the host's own
     invariant leaves in its base (collab-host.js applyAndFix), so an honest one comes through unchanged. Every part of it, not only the
     probed keys: a layer set whole as {name} would otherwise lose its transform and timing to patchObject, and the timeline throws on a
     layer with no transform. This guest's own layer coming back in its ack is taken as it is (holdsAlready). */
  function layerIn(op, base, seen) {
    const v = op.v;
    if (!plain1296(v)) return op;                      // validOp and apply refuse a layer that is not an object
    const id = (op.o === 'li') ? op.id : op.p[1];
    /* the layer as the op it hands back leaves it (an upsert and a whole set both leave exactly v, with its id), for judgeIn's look at
       a later op of the same message: an animated size set whole, then an entry of 1e12 set inside it, in one batch */
    const note = function (taken) {
      const want = {};
      Object.keys(taken.v).forEach(function (k) { if (k !== '__proto__') want[k] = taken.v[k]; });
      want.id = id;
      seen[P.key(['L', id])] = clone(want);
      return taken;
    };
    if (holdsAlready(base, op)) return note(op);
    const st = FM.storage;
    if (!st || typeof st._sanitizeLayers !== 'function') return null;
    const c = clone(v);
    try { st._sanitizeLayers([c]); } catch (e) { return null; }
    return note(eq(c, v) ? op : withValue(op, c));
  }
  /* A value the sanitiser would change, written where base ALREADY holds that value, brings nothing new in: it is this guest's own
     edit coming back in its ack (a size dragged past a bound, sent before the host's repair arrived), and §8.5 needs that echo to
     match the repair after it (ownCorrections), or the hunt/fz-clamp loop returns. Base holds only what was cleaned or checked on the
     way in, or what this device wrote itself, so nothing a host invents can pass this way. Never for a failed shape check. */
  function holdsAlready(base, op) {
    if (op.o === 's') return eq(D.valueAt(base, op.p), op.v);
    if (op.o === 'li') {
      const cur = D.valueAt(base, ['L', op.id]);
      if (cur === undefined || !plain1296(op.v)) return false;
      const want = {};
      Object.keys(op.v).forEach(function (k) { if (k !== '__proto__') want[k] = op.v[k]; });
      want.id = op.id;
      return eq(cur, want);
    }
    return false;
  }
  /* The ops a guest takes, and §8.5's echo count (ownCorrections' split) counted again over what is left.
     ⚠️ A REFUSED ONE IS ASKED ONCE MORE (#1296, L85). Each op is judged in the layer as the ops before it leave it, and one edit can write two things of which
     the first is nothing without the second (a Mask effect names its mask, and the effects come before the masks): the host judges the whole edit at its end,
     so the friends went without half of it until the copies were next compared. Asked again once the rest of the edit is in, and before the host's repair of it
     (`opsN`), which has the last word. That opens no door: a host could always send the same op last. Once and no more, or a message made for it would be
     judged again for every op in it. Never an op of this guest's own echo: its place in the count is what §8.5 goes by. */
  function admitIncoming(ops, opts, stats, base) {
    if (!Array.isArray(ops)) return { ops: [], opts: opts };
    const echoN = (opts && typeof opts.echoN === 'number' && opts.echoN >= 0) ? opts.echoN : -1;
    const opsN = echoN >= 0 ? echoN : (opts && typeof opts.opsN === 'number') ? opts.opsN : ops.length;
    const out = [], seen = Object.create(null), sent = opts && opts.sent, bare = [];
    let echoKept = 0, changed = false, later = [];
    const take = function (op, echo) {
      const also = [], took = checkIn(op, base, seen, echo, also, bare);
      if (!took) { changed = true; return 0; }
      if (took !== op) { stats.keptIn = (stats.keptIn || 0) + 1; changed = true; }
      if (also.length) { stats.shedIn = (stats.shedIn || 0) + also.length; changed = true; }
      out.push(took); also.forEach(function (ar) { out.push(ar); });
      return 1 + also.length;
    };
    const refuse = function () { stats.refusedIn = (stats.refusedIn || 0) + 1; };
    const askAgain = function () { later.forEach(function (op) { if (!take(op, null)) refuse(); }); later = []; };
    for (let i = 0; i < ops.length; i++) {
      if (i === opsN) askAgain();
      const n = take(ops[i], i < echoN ? function () { return sentThis(ops[i], sent); } : null);
      if (i < echoN) { echoKept += n; if (!n) refuse(); }
      else if (!n) later.push(ops[i]);
    }
    askAgain();
    /* a parent a delete left empty, and nothing after it filled: the sanitiser would not keep it, and the host's own repair takes it away. `bare` grows here: its parent can be next */
    for (let i = 0; i < bare.length; i++) {
      const p = bare[i], inP = p[0] === 'P', h = seen[inP ? 'P' : P.key(p.slice(0, 2))], v = D.valueAt(inP ? { project: h } : { layers: [h] }, p);
      if (plain1296(v) && !Object.keys(v).length && take({ o: 'd', p: p }, null)) changed = true;
    }
    if (!changed) return { ops: ops, opts: opts };
    return { ops: out, opts: echoN >= 0 ? Object.assign({}, opts, { echoN: echoKept }) : opts };
  }
  /* Can OP close a loop of parents? A loop is a hang, not a picture (js/scene.js repairParentCycles). The host never lets one into its own document
     (js/collab-host.js), and a copy of the room is repaired on its way in (cleanRoomDoc); a batch was taken as it came. */
  function setsParent(op) {
    return !!op && (op.o === 'li' || (op.o === 's' && Array.isArray(op.p) && op.p[0] === 'L' && (op.p.length === 2 || op.p[2] === 'parent')));
  }
  /* A copy of the room goes through what the join's copy goes through (storage.js createLinked: the layer sanitiser, the parent
     repair, the project clamp), on a clone, before it is diffed into base and live. An honest host's document is already a fixed point
     of all three (tidyOnArm), so this changes nothing there. An entry of the layer list that is not an object, or whose id no op could
     name (a layer's id is also written into the timeline's own lookups), is left out. null when the copy is not a document at all (a word, no
     list of layers: diffed, it took every layer off the screen) or a sanitiser threw: that copy is not taken. */
  function cleanRoomDoc(D0) {
    const st = FM.storage;
    if (!plain1296(D0) || !plain1296(D0.project) || !Array.isArray(D0.layers)) return null;
    if (!st || typeof st._sanitizeLayers !== 'function' || typeof st._clampProjectDims !== 'function') return D0;
    try {
      const named = function (l) { return plain1296(l) && typeof l.id === 'string' && P.KEYVAL_RE.test(l.id); };
      const out = { project: clone(viewOfProject(D0.project)), layers: clone(D0.layers).filter(named) };   // without §5.1's pointers: validOp (js/collab-host.js) takes none from an op either
      st._clampProjectDims(out.project);
      st._sanitizeLayers(out.layers);
      if (FM.repairParentCycles) FM.repairParentCycles(out.layers);
      return out;
    } catch (e) { return null; }
  }
  /* A guest's starting base after a reload (the stored one): cleaned the way createLinked cleaned the open copy, so base
     and the screen start equal. If the cleaning threw, the screen itself (the adapter's view, cleaned on its way in), never the raw copy:
     a Viewer's refused change is reverted TO base, so a raw base is a way back onto the screen. */
  function guestBaseOf(D0, A) {
    const c = cleanRoomDoc(D0);
    const from = (c !== null) ? c : ((A && typeof A.view === 'function') ? A.view() : { project: {}, layers: [] });
    return clone({ project: from.project, layers: from.layers });
  }

  function Session(opts) {
    const o = opts || {};
    const A = o.adapter;
    if (!A || typeof A.doc !== 'function' || typeof A.view !== 'function') {
      throw new Error('FM.collab.Session needs a DocAdapter with doc() and view()');
    }
    const now = o.now || function () { return Date.now(); };
    const isOwner = o.role === 'owner';
    const host = o.host || null;
    if (isOwner && !host) throw new Error('an owner Session needs a Host');

    const S = {
      role: o.role || 'editor',
      mid: o.mid || (isOwner ? 'o' : 'g'),
      isOwner: isOwner,
      host: host,
      hostOffset: null,
      adapter: A,
      /* base: the host-confirmed document plus our own outstanding ops. On the owner it IS the host's
         authoritative tree — one object, never a copy, so they can never drift. */
      base: isOwner ? host.base : (o.base || { project: {}, layers: [] }),
      epoch: isOwner ? host.epoch : (o.epoch || null),
      bs: 0,                       // the last host seq this device has applied
      cid: 0,
      online: true,
      active: true,
      /* diagnostics / assertions */
      othersSeq: 0,   // 2.6 (§5.3)
      stats: { tx: 0, batches: 0, skipped: 0, deferredN: 0, adopted: 0, reasserted: 0, structWins: 0, resyncs: 0, queued: 0, forcedN: 0 }
    };

    /* ── outstanding work (§8.1 pending, §13.1 outbox) ───────────────────────────────────────────
       One structure for both, because §13.2 treats them identically on reconnect ("outbox and pending
       count as pending"). An entry is a tx we have applied to our own base and the host has not yet
       acknowledged — whether that is because it is in flight or because there is nothing to fly. */
    const outstanding = [];                       // [{cid, ops, sent}]
    // A reconnect is not caught up when the link reopens; the host's tail/snapshot still has to land.
    // New work in that interval was written against a stale base and must use the same CAS as the outbox.
    let catchingUp = false;
    let catchupCopySeen = false;
    let roomHeard = false;                        // #1109: has the host said where the room is (a tail or a copy) since this link came up? A guess waits for it (flushOutstanding)
    /* #1109, the other way it came back: THE LAYERS THE ROOM HAS HAD, by id, from the moment the host hands one on until the stored copy holds it (that write
       waits two quiet seconds, and a full device refuses it). A reload takes them for this person's own unsent work. A room that answers with its batches
       names the one its owner deleted (dropGuessed); one that answers with a whole copy (the owner reloaded too, or a long time went by) names nobody. So the
       ids are kept at once, small and by themselves (the adapter's saveRoomIds), and asked when such a copy lands without one of them (onSnap). One whose
       deletion came here stays on it (`roomGone`) until the stored project has lost the layer too: that save comes later, or never on a full device, and a
       reload before it found the layer there and no word about it. A layer this person puts back under such an id (an Undo) is theirs, and off the list. */
    let roomHad = [], roomGone = [];
    function keepRoomHad() { if (A.saveRoomIds) { try { A.saveRoomIds(roomHad.concat(roomGone), S.gpid); } catch (e) {} } }
    function ownAgain(ops) {
      const off = function (id) { return ops.some(function (op) { return op.o === 'li' && op.id === id; }); };
      if (!roomHad.concat(roomGone).some(off)) return;
      roomHad = roomHad.filter(function (id) { return !off(id); }); roomGone = roomGone.filter(function (id) { return !off(id); });
      keepRoomHad();
    }
    function noteRoomHad(ops) {
      if (isOwner) return;
      let changed = false;
      ops.forEach(function (op) {
        if (op.o !== 'li' && op.o !== 'lr') return;
        const to = op.o === 'li' ? roomHad : roomGone, from = op.o === 'li' ? roomGone : roomHad, at = from.indexOf(op.id);
        if (at >= 0) { from.splice(at, 1); changed = true; }
        if (to.indexOf(op.id) < 0) { to.push(op.id); changed = true; }
      });
      if (!changed) return;
      if (roomHad.length > LIM.LAYERS) roomHad = roomHad.slice(-LIM.LAYERS);
      if (roomGone.length > LIM.LAYERS) roomGone = roomGone.slice(-LIM.LAYERS);
      keepRoomHad();
    }
    const catchupEcho = Object.create(null);         // latest local leaf value per path until the host settles it
    function rememberCatchup(ops, cid) {
      if (!catchingUp) return;
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.o !== 's' && op.o !== 'd') continue;
        const k = P.key(op.p), old = catchupEcho[k];
        if (!old || old.cid <= cid) catchupEcho[k] = { cid: cid, op: op };
      }
    }
    function isCatchupEcho(op) {
      if (!catchingUp || (op.o !== 's' && op.o !== 'd')) return false;
      const latest = catchupEcho[P.key(op.p)];
      return !!(latest && latest.op.o === op.o && (op.o === 'd' || eq(latest.op.v, op.v)));
    }
    function endCatchup() {
      catchingUp = false;
      catchupCopySeen = false;
      Object.keys(catchupEcho).forEach(function (k) { delete catchupEcho[k]; });
    }
    const pending = Object.create(null);          // pathKey -> cid, for `s` and `d` ONLY (§8.1)
    const forceIds = Object.create(null);         // S7: layer ids whose next `lr` is a confirmed delete-anyway
    let refusedAt = 0;                            // S7: the §16.3 toast, said once rather than every tick
    let outboxOps = 0, outboxBytes = 0;
    function enqueue(entry) {
      outstanding.push(entry);
      counted(entry);
    }
    /* What an entry costs the outbox, and the cap it may trip. Split from enqueue so a caller that pushes for itself (runStep's
       undo and redo) counts the same way. */
    function counted(entry) {
      entry.bytes = canon(entry.ops).length;
      outboxOps += entry.ops.length;
      outboxBytes += entry.bytes;
      if (!S.outboxFull && (outboxOps > LIM.OUTBOX_OPS || outboxBytes > LIM.OUTBOX_BYTES)) {
        S.outboxFull = true;
        keepMyVersion();
        if (A.onOutboxFull) { try { A.onOutboxFull(true); } catch (e) {} }
      }
    }

    /* ── the local interaction (§8.2) ────────────────────────────────────────────────────────── */
    let held = Object.create(null);               // pathKey -> {b: the value before the interaction}
    let deferred = Object.create(null);           // pathKey -> op held back from live
    let forced = [];                              // ops refused by role/lease: applied at release anyway
    let deferredOrd = null;                       // §8.3a S2 note: an order adoption waiting for a finger
    let heldStructural = false;

    /* ── undo (§10) ──────────────────────────────────────────────────────────────────────────── */
    let step = newStep();
    const undoStack = [], redoStack = [];
    let recording = true;
    let preSnaps = null, preIdx = -1, preMetas = null;   // preMetas: Simple mode P2, history's {label, ed, arr} beside each snapshot
    let keepIds = null;                           // memoised reachable() answer

    /* ── frozen / busy (§8.9) ────────────────────────────────────────────────────────────────── */
    const msgQueue = [];                          // guests: whole messages; owner replays the host ring.
    let msgQueueBytes = 0, msgQueueGap = false, queueGapSeq = null, firstHeldSeq = null;
    function documentMessage(entry) {
      return ['b', 'tail', 'snap', 'hash'].indexOf(entry.msg.t) !== -1;
    }
    /* #1020: what a guest reads while it waits, beside the document's own four words: of each of these only the newest says anything, and an ack
       answers one edit of his. Nothing here reads any other word (guestMessage), so none is held: past the cap they had no ceiling, and a host
       could go on sending them for as long as an export ran */
    const HELD_NEWEST = ['role', 'settings', 'bye', 'deny', 'ask-no'], HELD_WORD_BYTES = 65536;   // …and none is long: an honest one is a few hundred characters
    function ackOwed(entry) {
      const cid = entry.msg.cid;
      return outstanding.some(function (e) { return e.cid === cid; }) &&
        !msgQueue.some(function (q) { return q !== entry && q.msg.t === 'ack' && q.msg.cid === cid; });
    }
    function holdMessage(entry) {
      if (isOwner) {
        if (firstHeldSeq === null) firstHeldSeq = entry.seq;
        S.stats.queued++;
        return;
      }
      if (msgQueueGap && documentMessage(entry)) return;
      const newest = HELD_NEWEST.indexOf(entry.msg.t) !== -1, ack = entry.msg.t === 'ack';
      if (!newest && !ack && !documentMessage(entry)) return;
      const bytes = P.rawSize(entry);
      if (newest && bytes > HELD_WORD_BYTES) return;   // five padded to the line's own end would hold 80 MB and leave no room for an ack
      if (newest) {
        for (let i = msgQueue.length - 1; i >= 0; i--) {
          if (msgQueue[i].msg.t === entry.msg.t) {
            msgQueueBytes -= P.rawSize(msgQueue[i]);
            msgQueue.splice(i, 1);
          }
        }
      }
      if (!msgQueueGap && (msgQueue.length + 1 > LIM.HELD_MESSAGES || msgQueueBytes + bytes > LIM.HELD_BYTES)) {
        for (let i = msgQueue.length - 1; i >= 0; i--) {
          if (documentMessage(msgQueue[i]) || (msgQueue[i].msg.t === 'ack' && !ackOwed(msgQueue[i]))) msgQueue.splice(i, 1);
        }
        msgQueueBytes = msgQueue.reduce(function (n, e) { return n + P.rawSize(e); }, 0);
        msgQueueGap = true;
        if (queueGapSeq === null) queueGapSeq = S.bs;   // the first gap's seq: a second overflow must not skip it
        if (documentMessage(entry)) return;
      }
      /* past the cap a copy is on its way that holds whatever an ack says: one for each edit still waiting, while there is room. An edit whose ack is
         not kept stays outstanding, and the drain sends it again */
      if (msgQueueGap && ack && (!ackOwed(entry) || msgQueueBytes + bytes > LIM.HELD_BYTES)) return;
      msgQueue.push(entry);
      msgQueueBytes += bytes;
      S.stats.queued++;
    }

    /* ── links ───────────────────────────────────────────────────────────────────────────────── */
    const peers = Object.create(null);            // owner: mid -> endpoint
    let link = null;                              // guest: the host endpoint
    /* ⚠️ NOT FROM ZERO EVERY TIME (S7 review). A comment's author is the mid the host stamped (`by.mid`), and
       the comment outlives the session — so a new session that minted m1, m2… again in arrival order handed
       Sam's comments to whoever reconnected first. The owner starts past every mid the document or the room
       has ever used (`C.share` works it out), and a returning member is given back its own (collab-ui.js). */
    let nextMid = Math.max(0, Math.floor(+o.midFloor || 0));
    /* S6: what the owner granted each member when it was let in — the id its token is filed under and
       the token itself — so its `welcome` can carry them (§20 `you:{mid, role, color, tok?}`). */
    const grants = Object.create(null);
    /* S6 (§20 ping/pong, §21 liveness): off unless the link is a real one. A LoopLink or a PostLink in the
       suite never goes quiet by itself, and a guest ticked by hand in a test would read a long pause
       between two ticks as the host going silent. The UI turns it on for the links it makes. */
    let liveness = false, lastHeard = now(), lastPing = 0, pingN = 0, lastTick = 0;
    let quiet = null;                          // #967: the link this guest went Offline on by SILENCE and kept open

    /* ── hot set (§9) ────────────────────────────────────────────────────────────────────────── */
    let hotLast = Object.create(null);

    /* ── divergence (§11.4) ──────────────────────────────────────────────────────────────────── */
    let lastBatchAt = 0, lastHashAt = 0, resyncAt = [];
    const reports = S.reports = [];

    function newStep() { return { ops: [], recs: [], orders: [], byKey: Object.create(null), cids: [] }; }
    function doc() { return A.doc(); }
    function view() { return A.view(); }
    /* ⚠️ #996: NEVER WRITE ONE PROJECT'S ROOM INTO ANOTHER. The incoming twin of pushLocal's lock below. Every
       write the room makes reaches the scene through doc(), and doc() is FM.scene — WHATEVER project is open. A
       snapshot or a batch that lands after the app has moved to another project (a reconnect whose stored base
       was still being read when he switched, a late message on a link not yet closed) diffed THAT project against
       the room's document, applied the difference in place and autosaved it: his other project replaced by the
       shared one. Found as a test leak three times (the 921 S6 copy's "Shared A"/"Shared B" left under every later
       test, 5, 7 and 11 Oct) and only ever under load. Off its own project the session keeps its BASE (so the
       protocol state stays true) and touches nothing on screen and nothing on disk. */
    function offProject() {
      /* only a session that writes the APP's scene has a project to be off: an adapter with a document of its own (the
         921 suites' plainAdapter, a test's stand-in) is never on screen, so the open project says nothing about it — the
         first build of this gate dropped 921 S2's join-window replay that way (the cloud pre-flight, preflight-996) */
      if (!A.doc || A.doc() !== FM.scene) return false;
      /* bughunt8 #2b: the project THIS tab has open (FM.storage.openProjectId), not the shared fm.currentProject: with another tab on a
         project of its own, every snapshot and batch the room sent was kept out of the shared project open here. */
      if (!S.pid || !FM.storage || !FM.storage.openProjectId) return false;
      if (FM.storage.openProjectId() === S.pid) return false;
      S.stats.offProject = (S.stats.offProject || 0) + 1;
      return true;
    }
    function frozen() { return !!(A.frozen && A.frozen()); }
    function busy() { return !!(A.busy && A.busy()); }
    function interacting() { return !!(A.interacting && A.interacting()); }
    function toast(m, ms) { if (A.toast) try { A.toast(m, ms); } catch (e) {} }
    function liveOpts() { return { live: true, teardown: A.teardown }; }

    /* ═══ SENDING ═══════════════════════════════════════════════════════════════════════════════ */

    function sendToHost(msg) {
      if (!link || !link.open) return false;
      return link.send('ctl', msg);
    }
    function sendTo(mid, msg) {
      const ep = peers[mid];
      if (!ep || !ep.open) return false;
      return ep.send('ctl', msg);
    }
    function broadcast(msg, exceptMid) {
      Object.keys(peers).forEach(function (mid) {
        if (mid === exceptMid) return;
        const ep = peers[mid];
        if (ep && ep.open) ep.send('ctl', msg);
      });
    }

    /* ═══ §9 — WHEN DIFFS RUN ═══════════════════════════════════════════════════════════════════
     * One funnel. Everything that wants to send local work — the commit hook, the active tick, the
     * idle sweep, the flush before a remote apply — arrives here, so the release rules, the undo
     * recording and the held bookkeeping cannot be forgotten by one caller and remembered by another. */
    function hotSet() {
      const h = new Set();
      h.add('P');
      const live = view();
      const sel = A.selectedIds ? A.selectedIds() : [];
      for (let i = 0; i < sel.length; i++) h.add(sel[i]);
      Object.keys(hotLast).forEach(function (id) { h.add(id); });
      /* The id LIST is always compared by diffDoc regardless of `hot`, so a layer appearing or
         vanishing can never be missed by a hot tick (collab-diff.js:487). */
      if (live && live.layers && live.layers.length <= 12) live.layers.forEach(function (l) { if (l && l.id) h.add(l.id); });
      return h;
    }

    function diffNow(scope) {
      const opt = (scope === 'hot') ? { hot: hotSet() } : null;
      return D.diffDoc(S.base, view(), opt);
    }

    /* The whole local step. Returns the number of ops sent.
     *
     * ═══ AFTER THE END, ↶ IS STILL THIS SESSION'S — SO WHAT HE DOES THEN IS RECORDED HERE TOO (queue 690, sixth hunt) ═══
     * §10.5 keeps undo delegated to a session that has stopped — the owner's after Stop sharing (collab-core.js
     * `handoverSession`), a guest's after the owner ends it (the session stays attached for the Ended banner) — so a
     * solo undo can never revert a friend's work with a snapshot. But this returned at once on a stopped session, and
     * nothing he did afterwards was recorded anywhere: ↶ popped the last SESSION step instead. Measured on v16.99: he
     * stopped sharing, renamed Gamma, pressed ↶ — Gamma kept its new name and Alpha lost the name he gave it during the
     * session; the phone the same with Sam's own renames. The newest change could not be undone at all until another
     * project was opened. So a stopped session goes on RECORDING: the same diff and the same undo step, applied to its
     * own base so the next diff and every undo check see the document as it now stands — and nothing is sent, held,
     * refused or queued, because there is nobody left to send it to and the copy is his (§16's roles end with it). */
    function pushLocal(scope) {
      const over = !S.active;
      if (frozen() || busy()) return 0; // §8.9: ticks and sweeps stand down
      /* ⚠️ NEVER DIFF ONE PROJECT AGAINST ANOTHER (queue 921). `FM.projects.open()` empties the live
         scene and THEN awaits `storage.load()` — IndexedDB plus a media hydrate, hundreds of ms — and
         the 100 ms ticker fires right through it. Nothing on that path is `jobWrapped` and nothing
         mutes history, so the barrier above is wide open, and a tick that lands mid-switch sees every
         layer as removed: one `lr` each, accepted by the host (an editor may delete), broadcast, and
         the whole room — including the owner's real project, via `applyIncoming`'s autosave — is
         emptied. A few ticks later the OTHER project is uploaded into the room as `li`s.
         `projects.open()` now stands the session down before it tears the scene, and this is the lock
         on that door, because an ordering one line long is a thing anyone could move. */
      /* bughunt8 #2b: …and "the open project" is THIS tab's: asked of the shared pointer, nothing he did here reached the room once
         another tab had opened a project of its own. */
      if (S.pid && FM.storage && FM.storage.openProjectId && FM.storage.openProjectId() !== S.pid) return 0;
      if (A.normalizeDerived) A.normalizeDerived();  // §11.1 — deterministic, so it is a no-op on peers
      P.stampIds(doc());                             // §5.4 — before every diff
      let res = diffNow(scope);
      if (!isOwner && catchingUp && res.ops.length) {
        // A rejected offline value can remain in live while an earlier cid still owns that path.
        // Do not turn that unchanged value into a fresh tx with a new "before" from the host's
        // newer base: CAS would then accept the echo and overwrite the owner's edit after all.
        const keepOps = [], keepRecs = [];
        for (let i = 0; i < res.ops.length; i++) if (!isCatchupEcho(res.ops[i])) {
          keepOps.push(res.ops[i]); keepRecs.push(res.recs[i]);
        }
        res.ops = keepOps; res.recs = keepRecs;
      }
      if (!res.ops.length) return 0;
      if (!isOwner) ownAgain(res.ops);               // #1109
      if (over) {                                    // the session has stopped — see the note above this function
        if (recording) record(res);
        for (let i = 0; i < res.ops.length; i++) D.apply(S.base, res.ops[i]);
        keepIds = null;
        return res.ops.length;
      }
      /* ═══ S7 · §16.3 THE STRUCTURAL BACKSTOP ════════════════════════════════════════════════════════
         Every op this device's role may not send is written back from base into live, here, before it is
         recorded, held or sent — whatever slipped past the UI's courtesies (a shortcut, a context menu, a
         paste, a tool nobody guarded). The rule is the HOST's own (`Host.allowed`), asked of the same base
         the host will judge it against, so the two can never disagree about what a Viewer may do.
         ⚠️ FOR EVERY GUEST, NOT ONLY THE READ-ONLY ROLES. An Editor's device may not rewrite a comment's
         `by`/`at` either (collab-host.js `editorCommentOp`), and the one way it could try is a stamp the
         host rewrote arriving while the finger was still down. Sending it would earn a refusal toast that
         says "you can only comment" to an Editor; writing base back says nothing, which is right — it is a
         repair, not a person being told no. */
      if (!isOwner) {
        res = backstop(res);
        if (!res.ops.length) return 0;
        /* A guest whose outbox is full holds no more (§13.1, S8 review): what was just done is written back from
           base, the way a Viewer's edit is — before it is recorded, held or queued — until the queue drains. */
        if (S.outboxFull) { revertToBase(res.ops); return 0; }
      }
      /* §17.2 delete-anyway (S7): a delete the person confirmed carries `f:1`, which the host reads as
         "revoke the lease and take it". Only the layer he said yes for, and only once. */
      for (let i = 0; i < res.ops.length; i++) {
        const op = res.ops[i];
        if (op.o === 'lr' && forceIds[op.id]) { op.f = 1; delete forceIds[op.id]; }
      }

      hotLast = Object.create(null);
      for (let i = 0; i < res.ops.length; i++) {
        const lid = layerIdOf(res.ops[i]);
        if (lid) hotLast[lid] = 1;
      }

      const took = recording ? record(res) : 1;
      if (interacting()) markHeld(res);
      keepIds = null;

      if (isOwner) {
        const r = host.local(res.ops);
        if (r.b) {
          S.epoch = host.epoch;
          broadcast(r.b, null);
          lastBatchAt = now();
          /* The ops came OUT of live, so live already has them. The invariant fix did not — it was
             computed on a clone of base (§11.2) and has to reach live like any other remote change,
             which means through the receive rules so it cannot yank a control under a finger. */
          if (r.b.fix && r.b.fix.length) applyIncoming(r.b.fix, { by: S.mid, own: true });
          if (r.b.ord) adoptOrder(r.b.ord);
          /* S7: the host STAMPED every comment it just took (`by` and `at` are its to write, §16.2) — so
             his own screen shows what everybody else's does, rather than the time his tap happened to be
             read. Straight into live: this is his own comment coming back, and no finger is on its `at`. */
          for (let i = 0; i < r.b.ops.length; i++) if (commentStamp(r.b.ops[i]) || noteStamp(r.b.ops[i])) D.apply(doc(), r.b.ops[i], liveOpts());   // …and a note's (queue 987)
        }
        if (r.rej && r.rej.length) refuseLocal(r.rej, res.ops);
        S.stats.tx++;
        return res.ops.length;
      }

      /* A guest: apply to our own base, remember what is outstanding, and send (or park it). */
      const ops = res.ops.map(function (op, i) { return withBefore(op, res.recs[i]); });
      for (let i = 0; i < res.ops.length; i++) D.apply(S.base, res.ops[i]);
      S.cid += 1;
      const entry = { cid: S.cid, ops: ops, sent: false, queued: !S.online || catchingUp };
      rememberCatchup(ops, S.cid);
      step.cids.push(S.cid);   // 2.6 (Q29): which txs this undo step went out as, so a whole-tx refusal can drop it
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        /* §8.1 correction: ONLY `s` and `d`. A structural op's key is the whole layer, so recording it
           would mark that layer's subtree pending and the skip rule would throw away every remote
           content op underneath it, in base as well as live, with nothing to bring them back. */
        if (op.o === 's' || op.o === 'd') pending[P.key(op.p)] = S.cid;
      }
      if (!took) step.cids.pop();   // #1199: …but not one that only says what a panel filled in: refused, it would take a step of this person's with it
      enqueue(entry);
      if (S.online) flushOutstanding();
      S.stats.tx++;
      return res.ops.length;
    }

    /* §16.3's backstop as one function, because it has THREE callers and it had one (S7 review): a guest's
       Undo and Redo (runStep) and the reload outbox (recoverOutbox) diffed, applied to base and sent without
       it — so an Editor demoted to Viewer who pressed Cmd+Z sent the ops anyway, and a Commenter's Undo of
       her own Resolve was refused with "you can only comment". Every op the role may not send is written
       back from base into live, BEFORE it is applied to base, recorded or queued. */
    function backstop(res) {
      const keep = { ops: [], recs: [], orders: res.orders }, bad = [];
      for (let i = 0; i < res.ops.length; i++) {
        if (C.Host.allowed(S.role, res.ops[i], S.base, S.mid)) { keep.ops.push(res.ops[i]); keep.recs.push(res.recs[i]); }
        else bad.push(res.ops[i]);
      }
      if (!bad.length) return res;
      /* An order statement describes the stack this diff SAW; a refused move never happened, so the
         step must not remember one (undo would "restore" an order nobody made). */
      if (bad.some(function (op) { return op.o === 'li' || op.o === 'lr' || op.o === 'mv' || op.o === 'am'; })) {
        keep.orders = (res.orders || []).filter(function (st) { return keep.ops.some(function (op) { return op.o === 'ai' && st.p && P.key(st.p) === P.key(op.p); }); });
      }
      revertToBase(bad);
      if (S.role === 'viewer' || S.role === 'commenter') refusedOnce();
      return keep;
    }

    /* Every op we may have to replay carries the value its author saw (§6.1), because the host's CAS
       is stateless: a reconnect after a host reload has nothing to compare against but this. */
    function withBefore(op, rec) {
      const out = {};
      Object.keys(op).forEach(function (k) { out[k] = op[k]; });
      if (!rec) return out;
      if (op.o === 'lr' || op.o === 'ar') { if (rec.bh != null) out.bh = rec.bh; else if (rec.b !== undefined) out.bh = cyrb53(canon(rec.b)); }
      else if (rec.b === undefined) out.b = { $u: 1 };
      else out.b = clone(rec.b);
      return out;
    }

    let flushTimer = null, flushAt = 0;
    let txTokens = LIM.TX_BURST / 2, txTokenAt = now();
    function clearFlush() {
      if (flushTimer != null) clearTimeout(flushTimer);
      flushTimer = null;
      flushAt = 0;
    }
    S._clearTxFlush = clearFlush;
    S._txRefill = function (n) { txTokens = n == null ? LIM.TX_BURST / 2 : n; txTokenAt = now(); };   // tests: refill (or empty) this pace
    function scheduleFlush(ms) {
      clearFlush();
      flushAt = now() + ms;
      flushTimer = setTimeout(function () {
        clearFlush();
        if (S.active && S.online) flushOutstanding();
      }, ms);
    }
    function flushOutstanding() {
      if (!S.active || !S.online || (flushTimer != null && now() < flushAt)) return;
      for (let i = 0; i < outstanding.length; i++) {
        const e = outstanding[i];
        if (e.sent) continue;
        if (e.guessed && !roomHeard) return;   // #1109: see dropGuessed. Sent before the answer, it brought back a layer the owner had deleted; what comes after it waits too, the host reads them in order
        const t = now();
        txTokens = Math.min(LIM.TX_BURST / 2, txTokens + (t - txTokenAt) / 1000 * (LIM.TX_PER_SEC / 2));
        txTokenAt = t;
        if (txTokens < 1) { scheduleFlush(Math.ceil((1 - txTokens) * 1000 / (LIM.TX_PER_SEC / 2))); return; }
        txTokens -= 1;
        /* q:1 marks a tx the host must CAS, i.e. one written against a base the host may have moved
           past. Anything that waited out an offline stretch qualifies, and so does a re-send. */
        const q = (e.queued || e.replay) ? 1 : 0;
        const ops = q ? e.ops : e.ops.map(stripBefore);
        if (!sendToHost({ t: 'tx', cid: e.cid, ops: ops, q: q })) { markOffline(); return; }
        e.sent = true;
      }
    }
    function stripBefore(op) {
      if (op.b === undefined && op.bh === undefined) return op;
      const out = {};
      Object.keys(op).forEach(function (k) { if (k !== 'b' && k !== 'bh') out[k] = op[k]; });
      return out;
    }

    /* ═══ §8.2 — HELD AND DEFERRED ══════════════════════════════════════════════════════════════ */

    function markHeld(res) {
      for (let i = 0; i < res.ops.length; i++) {
        const op = res.ops[i];
        const k = P.key(pathOf(op));
        if (!(k in held)) held[k] = { b: (res.recs[i] && res.recs[i].b !== undefined) ? clone(res.recs[i].b) : undefined };
        if (op.o === 'li' || op.o === 'lr' || op.o === 'mv') heldStructural = true;
      }
    }
    function overlapsHeld(p) {
      const keys = Object.keys(held);
      for (let i = 0; i < keys.length; i++) { const q = P.fromWire(keys[i]); if (q && P.overlaps(p, q)) return true; }
      return false;
    }
    /* ⚠️ `deferred` IS KEYED BY THE INCOMING OP'S PATH, `held` BY THE LOCAL ONE (queue 921), and the
       test that pairs them — `overlapsHeld` → `P.overlaps` — is a prefix match in EITHER direction.
       So clearing a deferral by the held key alone leaves every deferral at a different depth behind:
       a remote rename under a held `mv`, a remote effect parameter under a held `ai`. Both callers
       below mean "everything under this path", so both have to say it in the deferred map's own
       terms. */
    function dropDeferredUnder(p) {
      Object.keys(deferred).forEach(function (k) {
        const q = P.fromWire(k);
        if (q && P.overlaps(p, q)) delete deferred[k];
      });
    }
    function dropHeldUnder(p) {
      Object.keys(held).forEach(function (k) {
        const q = P.fromWire(k);
        if (q && P.overlaps(p, q)) delete held[k];
      });
      dropDeferredUnder(p);
    }

    /* §8.2's release, run at the commit hook and at settle.
     *
     * 📐 DECIDED AGAINST §9's STATED ORDER, and §9 has been updated. It lists "normalizeDerived, then
     * stampIds, then diff, then release rules". Measured: with the diff first, a gesture that was
     * ROLLED BACK (a pinch cancel, timeline.js's restoreGestures) diffs live-back-at-`b` against a base
     * that already holds the remote value, so the diff emits `s{p, v:b}` — which UNDOES the other
     * person's change and sends it. Release has to run BEFORE the diff for the rollback half of the
     * rule to mean anything; the re-assert half then falls out of the very next diff for free, because
     * a held path whose live value differs from base is exactly what the diff emits. */
    function release() {
      /* ⚠️ THE §8.9 BARRIER APPLIES HERE TOO (queue 921). `S.tick` runs drainQueue, then this settle,
         then pushLocal — and the two neighbours stand down while an export or a job is in flight
         while this one did not. So a deferred remote op, plus everything in `forced` and the parked
         order, were written into FM.scene mid-export (a frame rendered from a document that changed
         under it) or mid-job (a write into a tree the job is halfway through rebuilding), and
         afterApply then rebuilt the timeline and could restart audio. Nothing is lost by waiting:
         held/deferred/forced are left exactly as they are, and the very next tick after the barrier
         lifts finds the same settle condition and runs. */
      if (frozen() || busy()) return false;
      let did = false, parents = false;
      /* ⚠️ WALK `deferred`, NOT `held`. The two maps are keyed from DIFFERENT paths — `held` by the
         local op's (`pathOf`, so `['L',id]` for an `li`/`lr`/`mv` and the ARRAY path for an `ai`) and
         a deferral by the incoming op's — while the test that created the deferral matches a prefix in
         either direction. The keys are therefore equal only when the two paths are identical, and this
         loop looked its entries up by exact key: a remote rename arriving during a local reorder, or a
         remote effect parameter arriving during a local "add effect", was parked under a key nothing
         could find, dropped when the maps were cleared below, and then REVERTED on every device by the
         next diff — base had the value, live did not, so the diff sent live's. Silently, with no clash
         count and nothing in the reports. A deferred op now has exactly two fates (queue 921).
         The rollback question — "did the person let go without changing it?" — can only be asked of
         the path the held record was taken for. §8.2 protects the value under the finger; an op on a
         different path is not that value, so it is taken rather than thrown away. */
      Object.keys(deferred).forEach(function (k) {
        const d = deferred[k];
        const p = P.fromWire(k);
        if (!p) return;
        const h = held[k];
        if (h && !eq(D.valueAt(doc(), p), h.b)) {
          S.stats.reasserted++;        // the diff below emits the live value; the host sequences it last
          return;
        }
        /* Rolled back — or never held at this path at all: either way the value they were protected
           from is the value they should now see. Nothing is sent. */
        D.apply(doc(), d, liveOpts());
        parents = parents || setsParent(d);
        S.stats.adopted++; did = true;
      });
      for (let i = 0; i < forced.length; i++) { D.apply(doc(), forced[i], liveOpts()); parents = parents || setsParent(forced[i]); did = true; }
      if (forced.length) S.stats.forcedN += forced.length;
      if (deferredOrd) { if (!offProject()) D.applyOrder(doc(), deferredOrd); deferredOrd = null; did = true; }
      /* #1296: a parent that waited while a finger held its layer lands here, long after its message was asked for a loop (applyIncoming), and only in what
         is on screen: two layers were then each other's parent there, and the next walk up the groups never ended. On the owner's screen as on a guest's:
         the host keeps its base free of loops, but the half of one that waits under the owner's finger is in no base */
      if (parents && !offProject() && FM.repairParentCycles) FM.repairParentCycles(doc().layers);
      held = Object.create(null);
      deferred = Object.create(null);
      forced = [];
      heldStructural = false;
      if (did && A.afterApply) A.afterApply({ wasSelected: A.selected ? A.selected() : null, paths: [], layerIds: {}, removed: [], structural: true, projectKeys: {}, release: true });
      return did;
    }

    /* ═══ §8 — RECEIVING ════════════════════════════════════════════════════════════════════════ */

    function strictAncestorOfClaimed(p) {
      const seen = Object.keys(pending).concat(Object.keys(held));
      for (let i = 0; i < seen.length; i++) {
        const q = P.fromWire(seen[i]);
        if (q && q.length > p.length && P.overlaps(p, q)) return true;
      }
      return false;
    }
    function overlapsPending(p) {
      const keys = Object.keys(pending);
      for (let i = 0; i < keys.length; i++) { const q = P.fromWire(keys[i]); if (q && P.overlaps(p, q)) return true; }
      return false;
    }
    function laterPending(p, cid) {
      const keys = Object.keys(pending);
      for (let i = 0; i < keys.length; i++) {
        if (pending[keys[i]] <= cid) continue;
        const q = P.fromWire(keys[i]);
        if (q && P.overlaps(p, q)) return true;
      }
      return false;
    }
    function dropPendingUnder(p) {
      Object.keys(pending).forEach(function (k) { const q = P.fromWire(k); if (q && P.overlaps(p, q)) delete pending[k]; });
    }

    function classify(op) {
      if (isStructuralOp(op)) return 'struct';
      if (isMoveOp(op)) return 'move';
      return strictAncestorOfClaimed(pathOf(op)) ? 'struct' : 'leaf';
    }

    /* opts: {own:true, cid} for our own ack echo; {by:mid} otherwise. Returns the summary §8.6 needs. */
    function applyIncoming(ops, opts) {
      if (!isOwner) { const kept = admitIncoming(ops, opts, S.stats, S.base); ops = kept.ops; opts = kept.opts; }   // #1296: see refusedIn
      const oo = opts || {};
      if (!oo.own && oo.by !== S.mid) S.othersSeq += ops.length;   // 2.6 (§5.3): what anyone ELSE has written, counted, so adoption is not undone under their work
      const sum = {
        wasSelected: A.selected ? A.selected() : null,
        paths: [], layerIds: Object.create(null), removed: [], inserted: [],
        structural: false, projectKeys: Object.create(null), by: oo.by || null
      };
      /* hunt/fz-clamp: which of the ack's corrections (the ops after `echoN`) reach live past a later cid — see
         ownCorrections. Asked of base and live as they are BEFORE this ack touches them. */
      const echoN = (oo.own && typeof oo.echoN === 'number' && oo.echoN >= 0) ? oo.echoN : -1;
      const corrects = (echoN >= 0) ? ownCorrections(S.base, doc(), ops.slice(0, echoN), ops.slice(echoN)) : null;
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        const p = pathOf(op);
        const kind = classify(op);

        if (oo.own) {
          /* §8.5: our own ack repairs any host-side resolution difference. It always lands in base;
             it lands in live unless a later cid or the current interaction owns that path. */
          D.apply(S.base, op);
          /* …except that a later cid does not hold back the host's CORRECTION of a value it is only sending again
             (hunt/fz-clamp, ownCorrections): held back, the next diff sends that value once more, for ever. */
          const later = laterPending(p, oo.cid);
          const corrected = later && !!corrects && i >= echoN && corrects[i - echoN] === true;
          /* S7: a comment the host stamped is our own comment coming back with its real author and time
             — taken even while `P/comments` is held (the Post tap is still "interacting" for 250 ms), or
             live keeps our guess at `at` and the next diff tries to send it. */
          if ((!later || corrected) && (!overlapsHeld(p) || commentStamp(op))) {
            if (corrected) S.stats.corrected = (S.stats.corrected || 0) + 1;
            applyLive(op, sum);
          }
          continue;
        }

        if (kind === 'leaf' && overlapsPending(p)) { S.stats.skipped++; continue; }   // §8.1

        if (kind !== 'struct' && overlapsHeld(p)) {                                    // §8.2
          D.apply(S.base, op);
          deferred[P.key(p)] = op;
          S.stats.deferredN++;
          continue;
        }

        D.apply(S.base, op);
        applyLive(op, sum);
        if (kind === 'struct') {                                                       // §8.3
          dropPendingUnder(p);
          dropHeldUnder(p);
          S.stats.structWins++;
          const lid = layerIdOf(op);
          if (lid && A.cancelGesturesOn) { try { A.cancelGesturesOn(lid); } catch (e) {} }
        }
      }
      if (FM.repairParentCycles && ops.some(setsParent)) {   // asked once the whole message is in: an honest one may pass through a loop on its way
        if (!isOwner) FM.repairParentCycles(S.base.layers);   // the owner's is the host's, which asks for itself (invariantFix)
        if (!offProject()) FM.repairParentCycles(doc().layers);
      }
      noteRoomHad(ops);
      keepIds = null;
      if (A.afterApply) A.afterApply(sum);
      if (A.autosave && !offProject()) { try { A.autosave(); } catch (e) {} }        // §8.6 step 6 / §7.1 step 12
      return sum;
    }

    function applyLive(op, sum) {
      if (offProject()) return 'off';                // #996: the room's change stays in base only
      const removes = (op.o === 'lr');
      const r = D.apply(doc(), op, liveOpts());
      if (r === 'ok' || r === 'noop') {
        const p = pathOf(op);
        sum.paths.push(P.key(p));
        const lid = layerIdOf(op);
        if (lid) sum.layerIds[lid] = 1;
        if (removes) sum.removed.push(op.id);
        if (op.o === 'li') sum.inserted.push(op.id);
        if (op.o === 'li' || op.o === 'lr' || op.o === 'mv') sum.structural = true;
        if (p[0] === 'P' && p.length > 1) sum.projectKeys[p[1]] = 1;
      }
      return r;
    }

    /* §8.3a: a batch that reordered something states the resulting order. Adopting it while the layer
       list is HELD would make the stack jump under a finger mid-drag, so it waits for the release. */
    function adoptOrder(ord, remote) {
      if (!Array.isArray(ord)) return;
      for (let i = 0; i < ord.length; i++) {
        const st = ord[i];
        if (!orderFits(st)) { S.stats.refusedIn = (S.stats.refusedIn || 0) + 1; continue; }
        D.applyOrder(S.base, st);
        /* ⚠️ ONLY THE LAYER LIST WAITS, AND ONLY IT EVER COULD (queue 921). `heldStructural` means a
           finger is on the LAYER STACK, so that is the one array an adoption could yank out from under
           it — §8.3a's whole reason for the deferral. This used to park `ord[0]` and apply every other
           statement to BASE ONLY: a batch that both moved a layer and touched a keyed array (one
           statement per disturbed array, collab-diff.js orderStatementsFor) left live holding a stale
           effect order for good, and the next diff then dragged base back to it and undid the other
           person's reorder on every device. A second batch also overwrote the single slot before the
           first had been released, losing that one too. Order statements are absolute, so the newest
           layer statement replacing a parked one is exactly right. */
        if (remote && heldStructural && st.p == null) { deferredOrd = st; continue; }
        if (!offProject()) D.applyOrder(doc(), st);
      }
    }

    /* §8.4: turn any local in-flight change into a pending or held path BEFORE remote values land. */
    function flushBefore(scope) {
      if (A.flushPendingCommit) { try { A.flushPendingCommit(); } catch (e) {} }
      pushLocal(scope || 'hot');
    }

    /* ═══ MESSAGES ══════════════════════════════════════════════════════════════════════════════ */

    S.onMessage = function (ch, msg, fromMid) {
      /* Any byte from the host is proof it is there — `pres` every 2 s, `bulk` during a transfer — so the
         silence clock resets on every channel, BEFORE §8.9's queue can hold the message back: an export
         must not read as the host going quiet. */
      if (!isOwner) {
        lastHeard = now();
        /* #967: …and a guest that went Offline on silence alone, with its link still open, is back the moment the
           owner says anything — a pong, a presence frame, a batch. setOnline says hello again, which gets the tail
           (or the snapshot) of whatever it missed, exactly as a reconnect does. */
        if (quiet && quiet === link && link.open && !S.online) { quiet = null; S.setOnline(true); }
      }
      /* §15.5's media bytes (S4). They carry no document and no ops, so they go straight to the media
         module — including while §8.9 has the document frozen, because the PARTS are inert records
         under `collab:` and only the APPLY has to wait (see collab-media.js `complete`). Holding the
         bytes as well would stall a transfer for the length of an export and then need the whole
         window re-sent. */
      if (ch === 'bulk') {
        if (isOwner && !mayOffer(fromMid)) return;           // S7 review: see `mayOffer`
        if (C.media) C.media.onBulk(S, fromMid || (isOwner ? null : 'h'), msg);
        return;
      }
      /* §18 (S5): presence has its own channel and its own module, and it never touches the document —
         so it is answered here, before §8.9's frozen/busy queue, exactly like the media bytes above. */
      if (ch === 'pres') { if (C.presence) { try { C.presence.onPres(S, isOwner ? fromMid : 'h', msg); } catch (e) { C.lastError = e; } } return; }
      if (ch !== 'ctl') return;
      if (!msg || typeof msg !== 'object') return;
      if (isOwner) return hostMessage(fromMid, msg);
      return guestMessage(msg);
    };

    function hostMessage(mid, msg) {
      switch (msg.t) {
        case 'hello': return onHello(mid, msg);
        /* §20: answered from onmessage, never queued — its whole meaning is "I am here right now". */
        case 'ping': sendTo(mid, { t: 'pong', n: (typeof msg.n === 'number' && isFinite(msg.n)) ? msg.n : 0, hc: now() }); return;
        case 'tx': {
          const r = host.receive(mid, msg);
          if (r.ack) sendTo(mid, r.ack);
          if (r.b) {
            broadcast(r.b, mid);
            lastBatchAt = now();
            const all = r.b.ops.concat(r.b.fix || []);
            if (frozen() || busy() || firstHeldSeq !== null) { holdMessage({ seq: r.b.seq }); }
            else { applyIncoming(all, { by: mid }); adoptOrder(r.b.ord, true); }
          }
          return;
        }
        case 'ask': return onAsk(mid, msg);
        case 'resync':
          /* Only a member is owed a copy of the document — and only as fast as `catchUp` allows (S8). */
          if (!host.members[mid]) { strangerNote(mid, 'resync'); return; }
          S.stats.resyncs++;
          catchUp(mid, null);
          return;
        case 'bye':
          host.part(mid);
          /* ⚠️ CLOSE IT, don't just forget it. postMessage and a data channel both go quiet without
             saying so, so the peer's endpoint is still "open" from this side and whatever created it
             will hand the same one back on a reconnect — with its onmessage bound to a mid this host
             has just removed. The next hello then reaches `sendTo(deadMid, …)`, which has no endpoint
             to send through, and the welcome and the snapshot are never sent: the rejoin simply hangs
             (queue 921 S2, found by the leave-then-rejoin test). */
          if (peers[mid]) { try { peers[mid].close(); } catch (e) {} }
          delete peers[mid];
          delete grants[mid];
          delete catchBudget[mid];
          askGone(mid);                    // #967 B5: an ask to edit leaves with its asker
          if (C.media && C.media.forget) C.media.forget(S, mid);
          /* S8 review: the UI owns the room's member table, and a member who LEFT is not coming back on that
             token (their copy became their own). `paused` and a dropped link are not this. */
          if (A.onPeerLeft) { try { A.onPeerLeft(mid, typeof msg.why === 'string' ? msg.why.slice(0, 16) : ''); } catch (e) {} }
          return;
        default:
          /* ⚠️ OFFERING A FILE IS AN EDIT (S7 review). A peer's `ann` makes it the SOURCE of a file for a layer,
             and the file it sends is written over that layer's record on this device — so a Viewer who named
             one of his clips at `mediaRev + 1` could replace it with any bytes she liked, with no document op,
             nothing kept in `prev:` and nothing any role check would ever see. Only a member who may change
             the document may offer it media; everybody may still ASK for it (`want`, `ok`, `have`). */
          if ((msg.t === 'ann' || msg.t === 'mf') && !mayOffer(mid)) return;
          if (C.media && C.media.onCtl(S, mid, msg)) return;      // mf / ann / want / ok / have (§15, S4)
          return;
      }
    }
    function mayOffer(mid) {
      const m = host && mid != null ? host.members[mid] : null;
      return !!m && m.role === 'editor';
    }

    /* ═══ #967 BATCH 5 · ASKING FOR EDIT (J4-15, his pick A) ══════════════════════════════════════════════════════════
     * A Viewer's banner said "ask for edit access" and there was no way to ask. Now there is — a message from another
     * phone, so it is treated like one (§14.9):
     *  · it carries NOTHING the owner reads. The name on his card is the one his own member table holds (set when he let
     *    them in); a `name` or `role` in the message is ignored, and `w` must be exactly 'edit';
     *  · only a MEMBER who is a Viewer or a Commenter may ask — a stranger's is counted and dropped, an Editor's ignored;
     *  · it never changes a role. It raises a card (A.onAsk), and only the owner's Allow changes anything, through
     *    `setPeerRole` — the same call as his role menu;
     *  · one open ask per member, and after Not now none for ASK_COOLDOWN. A flood from a hostile phone costs one card,
     *    and one `ask-no` per cooldown for somebody asking again too soon, so an honest phone that lost track (a reload)
     *    is still told rather than left waiting on nothing.
     * The cooldown outlives a dropped link on purpose: a member keeps its mid when it comes back (addPeer), so dropping
     * and rejoining is not a way round it. */
    const asks = Object.create(null);             // mid -> {open, noUntil, told}
    function onAsk(mid, msg) {
      const m = host.members[mid];
      if (!m) { strangerNote(mid, 'ask'); return; }
      if (msg.w !== 'edit') return;
      if (m.role !== 'viewer' && m.role !== 'commenter') return;
      const a = asks[mid] || (asks[mid] = { open: false, noUntil: 0, told: false });
      if (a.open) return;
      if (now() < a.noUntil) {
        if (!a.told) { a.told = true; sendTo(mid, { t: 'ask-no' }); }
        return;
      }
      if (!A.onAsk) return;
      a.open = true;
      /* `false` back means nothing could show it (no UI) — then it is not open, or every later ask would be swallowed. */
      try { if (A.onAsk(mid, { name: typeof m.name === 'string' ? m.name.slice(0, LIM.NAME) : '', role: m.role }) === false) a.open = false; }
      catch (e) { a.open = false; C.lastError = e; }
    }
    /* The owner's answer: 'yes' (the caller has made them an Editor, or is about to), 'no' (Not now — told, and held
       off), 'timeout' (nobody answered — told, and free to ask again), anything else (called off: they left, the
       session stood down) says nothing. */
    S.answerAsk = function (mid, how) {
      const a = isOwner ? asks[mid] : null;
      if (!a || !a.open) return false;
      a.open = false;
      if (how === 'no') { a.noUntil = now() + LIM.ASK_COOLDOWN; a.told = false; sendTo(mid, { t: 'ask-no' }); }
      else if (how === 'timeout') sendTo(mid, { t: 'ask-no', why: 'timeout' });
      return true;
    };
    function askGone(mid) {
      const a = asks[mid];
      if (!a || !a.open) return;
      a.open = false;
      if (A.onAskCancel) { try { A.onAskCancel(mid); } catch (e) {} }
    }
    S._asks = function () { return asks; };        // suite seam: the cooldown is not a thing a suite waits out

    function onHello(mid, msg) {
      /* ⚠️ A HELLO NEVER MAKES A MEMBER, AND NEVER NAMES ITS OWN ROLE (queue 921 S8, found by the adversarial
         fuzz). It used to be `members[mid] || host.join(mid, {role: msg.role || 'editor'})` — so a hello from an
         endpoint whose member had been dropped (`dropPeer` forgets the member and leaves the endpoint bound; a
         transport that delivers one more message after its close is all it takes) came back as a member with
         whatever role it SAID: `{t:'hello', role:'owner'}` was an owner, whose next tx the host took whole —
         layers, the project, anybody's comments. Membership is minted in exactly one place, `addPeer`, from what
         the owner's UI decided, and a hello from anywhere else is a stranger's and is not answered. */
      const m = host.members[mid];
      if (!m) { strangerNote(mid, 'hello'); return; }
      /* #1218: this guest resends from a rate hole when told (`rl`), so the host may hold it to that hole. A build that says nothing
         keeps the old rule (collab-host.js). */
      m.rl = msg.rl === 1;
      const have = (msg.have && typeof msg.have === 'object') ? msg.have : {};
      /* S5: a member who says hello (joined, or came back) is owed the roster and everybody's state now. */
      if (C.presence) { try { C.presence.onJoin(S, mid); } catch (e) {} }
      const welcome = { t: 'welcome', mid: mid, epoch: host.epoch, seq: host.seq, role: m.role, proto: C.PROTO, schema: C.SCHEMA_REV };
      /* S6: the member's own token, to THAT member only. It is what lets the phone come back after a lock
         without the owner being asked again (D5), so it goes nowhere else — not in the roster, not in a
         broadcast. */
      if (grants[mid]) {
        welcome.rid = grants[mid].rid; welcome.tok = grants[mid].tok;
        /* S6 review: …and the room's hub, the members-only topic its reconnect goes through. */
        if (typeof grants[mid].hub === 'string') welcome.hub = grants[mid].hub;
      }
      if (host.ownerSelf && typeof host.ownerSelf.name === 'string') welcome.hostName = host.ownerSelf.name.slice(0, LIM.NAME);
      sendTo(mid, welcome);
      /* S7: …and the room's switches, as they apply to this member, before a byte of the document. */
      sendSettings(mid);
      catchUp(mid, have);
    }

    /* ═══ S8 · A COPY OF THE DOCUMENT IS THE ONE THING A PEER CAN MAKE THE OWNER PAY FOR ═══════════════════
     * A `hello` and a `resync` are each one small message, and each makes the owner clone, hash and send the
     * whole document — or a tail of up to the ring's 2000 batches / 8 MB. Nothing limited them: the
     * adversarial fuzz had a VIEWER ask for a copy on every message it sent, and the owner's device spent the
     * minute making copies (§14.9 — treat every peer as untrusted, and a Viewer is a peer). An honest device
     * asks once per connection and once per divergence, which §11.4 already spaces to one per ten seconds;
     * so each member gets CATCHUP_BURST copies at once and one more every CATCHUP_EVERY. A request over the
     * budget is not refused — it is OWED, and the newest one wins: the next tick with a token sends it. A
     * guest that really fell behind therefore still gets exactly one current copy, a little later, and a
     * flood costs the owner three copies and then one every two seconds, whatever its rate. */
    const catchBudget = Object.create(null);         // mid -> {tokens, at, owed}
    function catchToken(mid) {
      const t = now();
      let b = catchBudget[mid];
      if (!b) b = catchBudget[mid] = { tokens: LIM.CATCHUP_BURST, at: t, owed: null };
      b.tokens = Math.min(LIM.CATCHUP_BURST, b.tokens + (t - b.at) / LIM.CATCHUP_EVERY);
      b.at = t;
      if (b.tokens < 1) return false;
      b.tokens -= 1;
      return true;
    }
    function catchUp(mid, have) {
      if (!catchToken(mid)) { catchBudget[mid].owed = { have: have }; return false; }
      catchBudget[mid].owed = null;
      sendCopy(mid, have);
      return true;
    }
    function sendCopy(mid, have) {
      if (have && have.epoch === host.epoch) {
        const tail = host.tail(have.seq || 0);
        if (tail) { sendTo(mid, tail); return; }
      }
      sendTo(mid, host.snapshot());
    }
    function serveOwed() {
      const ks = Object.keys(catchBudget);
      for (let i = 0; i < ks.length; i++) {
        const mid = ks[i], b = catchBudget[mid];
        if (!host.members[mid] || !peers[mid]) { delete catchBudget[mid]; continue; }
        if (b.owed && catchToken(mid)) { const o = b.owed; b.owed = null; sendCopy(mid, o.have); }
      }
    }
    S._catchUp = function (mid) { const b = catchBudget[mid]; return b ? { tokens: b.tokens, owed: !!b.owed } : null; };
    /* A message from an endpoint with no member behind it — dropped, removed or never let in. Counted, once a
       second at most, so a flood of them is visible in the diagnostics without being able to fill them. */
    let strangerAt = 0, strangerN = 0;
    function strangerNote(mid, what) {
      strangerN++;
      const t = now();
      if (t - strangerAt < 1000) return;
      strangerAt = t;
      reports.push({ what: 'stranger', at: t, mid: mid, msg: what, n: strangerN });
      while (reports.length > 20) reports.shift();       // the same ceiling onHash keeps
    }

    function guestMessage(msg) {
      /* §15's media conversation does not touch the document, so it is answered BEFORE the §8.9 queue
         rather than parked in it (S4). Queueing `want` for the length of an export would stall the
         other device's transfer; queueing `mf` would hide files the export dialog has to ask about. */
      if (C.media && C.media.onCtl(S, 'h', msg)) return;
      /* …and so is presence's half of `ctl` (S5): who is here (`roster`) and a refused lease (`lease-no`).
         Queued behind an export, a `lease-no` would leave the text editor open on a layer somebody else
         holds for as long as the export runs. */
      if (C.presence && C.presence.onCtl(S, 'h', msg)) return;
      if (msg.t === 'pong') {
        const t = now();
        if (lastPing && msg.n === pingN && typeof msg.hc === 'number' && isFinite(msg.hc) && t >= lastPing) {
          const offset = msg.hc - (lastPing + (t - lastPing) / 2);
          S.hostOffset = S.hostOffset == null ? offset : S.hostOffset + (offset - S.hostOffset) / 4;
        }
        return;
      }
      if (msg.t === 'rl') {
        if (!outstanding.some(function (e) { return e.cid === msg.cid; })) return;
        for (let i = 0; i < outstanding.length; i++) {
          if (outstanding[i].cid >= msg.cid) { outstanding[i].sent = false; outstanding[i].replay = true; }
        }
        const at = typeof msg.at === 'number' && isFinite(msg.at) ? msg.at : 50;
        /* The host is dry, so the resend starts from an EMPTY bucket and goes at half its refill: a burst would open new holes. */
        txTokens = 0; txTokenAt = now();
        scheduleFlush(Math.max(50, Math.min(2000, at)));
        return;
      }
      /* §8.9: a guest queues WHOLE incoming messages while frozen or busy, so an export or a half-built
         paste never sees a document somebody else is changing underneath it. */
      /* #1343 (c): …but a refusal for the VERSION is heard at once. It changes nothing in the document (the UI closes this link and says whose
         FreeMotion is older), and held until an export ended it left the copy dialling again every three seconds, refused each time, each one
         putting the owner's dismissed line back. Every other refusal may end the copy, so it waits as before. */
      const oldVersion = msg.t === 'deny' && (msg.why === 'host-older' || msg.why === 'guest-older');
      if ((frozen() || busy() || msgQueueGap) && msg.t !== 'welcome' && !oldVersion) { holdMessage({ kind: 'msg', msg: msg }); return; }
      switch (msg.t) {
        case 'welcome':
          S.mid = msg.mid || S.mid;
          S.epoch = msg.epoch;
          S.role = msg.role || S.role;
          if (typeof msg.hostName === 'string' && msg.hostName) S.hostName = msg.hostName.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, LIM.NAME);
          /* S6 review: the owner has ADMITTED this hello — the one moment "back in sync" is true. */
          if (A.onWelcome) try { A.onWelcome(msg); } catch (e) {}
          /* #1186: …and the moment a transfer cut by the link change can be asked for again (collab-media.js M.relink). */
          if (C.media && C.media.relink) { try { C.media.relink(S); } catch (e) { C.lastError = e; } }
          return;
        case 'snap': return onSnap(msg);
        case 'tail': {
          listOf(msg.batches).forEach(function (b) { if (plain1296(b)) onBatch(b); });
          queueGapSeq = null;
          catchupCopySeen = roomHeard = true;
          replayOutstanding();
          return;
        }
        case 'b': return onBatch(msg);
        case 'ack': return onAck(msg);
        case 'hash': return onHash(msg);
        /* ⚠️ A DEMOTION HAS TO TRAVEL (queue 921 S3 review). `H.setRole` moved a number in the owner's
           own member table and nothing else: the guest kept the full editing UI, the view-only banner
           never appeared, and the first they knew of it was a refusal toast one edit at a time. */
        case 'role': {
          const r = typeof msg.role === 'string' ? msg.role : '';
          if (r !== 'editor' && r !== 'commenter' && r !== 'viewer') return;
          if (r === S.role) return;
          S.role = r;
          if (A.onRole) try { A.onRole(r); } catch (e) {}
          return;
        }
        /* S7 (§20 `settings`): the owner's room switches as they apply to THIS member — export for viewers
           and commenters, the invite for editors. A stranger's string all of it: the booleans are booleans,
           the number is a number, and the link is kept only if it is an invite link to this app. */
        case 'settings': {
          const x = msg.s && typeof msg.s === 'object' ? msg.s : {};
          const rs = { roExport: x.roExport !== false, editorsInvite: x.editorsInvite === true, max: (typeof x.max === 'number' && isFinite(x.max)) ? Math.max(2, Math.min(12, Math.round(x.max))) : null };
          if (typeof x.link === 'string' && x.link.length <= 400 && /^https?:\/\/[^\s#]+#j=[A-Za-z0-9_-]{44}$/.test(x.link)) {
            rs.link = x.link;
            rs.ask = x.ask !== false;
            rs.linkRole = (x.linkRole === 'viewer' || x.linkRole === 'commenter') ? x.linkRole : 'editor';
          }
          if (typeof x.owner === 'string') rs.owner = x.owner.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, LIM.NAME);
          S.roomSettings = rs;
          if (rs.owner) S.hostName = rs.owner;
          if (A.onSettings) try { A.onSettings(rs); } catch (e) {}
          return;
        }
        /* ⚠️ `paused` IS NOT AN END (S6). The owner sends it when he opens ANOTHER project (§12.1 `paused`),
           and sharing comes back the moment he reopens this one (resume on reopen). Read as `ended` it
           marked this copy finished — its reconnect never started, and the next open DETACHED it into a
           project of its own, so an owner glancing at another project cut every guest loose for good.
           It is the wire going, said politely: the link is closed here, and the reconnect takes it. */
        case 'bye':
          if (msg.why === 'paused') { if (link) { try { link.close('paused'); } catch (e) {} } return; }
          S.ended = msg.why || 'ended'; S.active = false; if (A.onEnd) A.onEnd(msg.why); return;
        /* S6: the owner's answer to a RECONNECT's hello can be a refusal (§14.7's version gate, removed,
           full). The app decides what it means — stop trying, or try again later. */
        case 'deny': if (A.onDeny) { try { A.onDeny(typeof msg.why === 'string' ? msg.why.slice(0, 16) : 'auth'); } catch (e) {} } return;
        /* #967 B5: the owner's answer to an ask to edit — Not now, or nobody answered. Only two shapes mean anything, and
           the UI ignores one that answers nothing it asked (collab-ui.js U.onAskAnswer). */
        case 'ask-no': if (A.onAskAnswer) { try { A.onAskAnswer(msg.why === 'timeout' ? 'timeout' : 'no'); } catch (e) {} } return;
        default: return;
      }
    }
    /* #967 B5: a Viewer's or a Commenter's ask to edit — one message with nothing in it but what it is. */
    S.askEdit = function () {
      if (isOwner || !S.active || S.ended) return false;
      if (S.role !== 'viewer' && S.role !== 'commenter') return false;
      return !!sendToHost({ t: 'ask', w: 'edit' });
    };

    function onBatch(b) {
      flushBefore();
      S.stats.batches++;
      lastBatchAt = now();
      /* ⚠️ A GAP IS KNOWABLE THE MOMENT IT LANDS (queue 921). `S.bs = b.seq` below was assigned blind,
         so a batch that never arrived — dropped in the join handshake, lost on a flaky link — left no
         trace at all, and the ONLY thing that could ever notice was §11.4's divergence hash: 2 s of
         quiet, at most once per 10 s, and skipped entirely while this device has anything outstanding,
         which during an edit is always. Ten seconds of two people disagreeing about the layer stack,
         at best; for ever when the dropped batch was the host's last one, because `onHash` bails
         unless `msg.seq === S.bs`. One comparison costs one snapshot instead. */
      if (S.bs && b.seq != null && b.seq > S.bs + 1) {
        S.stats.gaps = (S.stats.gaps || 0) + 1;
        sendToHost({ t: 'resync', seq: S.bs, h: S.baseHash() });
      }
      const all = listOf(b.ops).concat(listOf(b.fix));
      applyIncoming(all, { by: b.by, opsN: listOf(b.ops).length });
      adoptOrder(b.ord, true);
      dropGuessed(all);
      S.bs = b.seq;
      persistSoon();
    }

    /* #1109: A LAYER SOMEBODY ELSE DELETED IS NOT BROUGHT BACK BY A GUESS. After a reload, recoverOutbox takes whatever this device shows and its stored copy
       does not hold for this person's own unsent work. That copy is written two seconds after a batch (and not at all on a full device), so a layer
       that only ARRIVED in between looked like their own. The host's answer says the owner deleted it, and the guess still went out as a new
       layer: the deletion was undone for everybody by a phone that had only watched. Only what recoverOutbox made is touched. */
    function dropGuessed(ops) {
      const gone = ops.filter(function (op) { return op && op.o === 'lr'; }).map(function (op) { return op.id; });
      for (let i = outstanding.length - 1; gone.length && i >= 0; i--) {
        const e = outstanding[i], keep = e.guessed ? e.ops.filter(function (op) { return !(op.o === 'li' && gone.indexOf(op.id) >= 0); }) : e.ops;
        if (keep.length === e.ops.length) continue;
        outboxOps -= e.ops.length; outboxBytes -= e.bytes;
        e.ops = keep; e.bytes = keep.length ? canon(keep).length : 0;
        outboxOps += keep.length; outboxBytes += e.bytes;
        if (!keep.length) outstanding.splice(i, 1);
        roomAgain();
      }
    }
    function roomAgain() {
      if (!S.outboxFull || outboxOps > LIM.OUTBOX_OPS || outboxBytes > LIM.OUTBOX_BYTES) return;
      S.outboxFull = false;
      if (A.onOutboxFull) { try { A.onOutboxFull(false); } catch (e) {} }
    }

    function onAck(ack) {
      const pairs = function (v) { return listOf(v).filter(Array.isArray); };
      ack = Object.assign({}, ack, { ops: listOf(ack.ops), fix: listOf(ack.fix), rej: pairs(ack.rej), lost: pairs(ack.lost) });   // #1296: a word where a list belongs threw half way through, with base already changed
      const i = outstanding.findIndex(function (e) { return e.cid === ack.cid; });
      const entry = i >= 0 ? outstanding[i] : null;
      if (entry) rememberCatchup(entry.ops, entry.cid);
      if (entry) {
        outboxOps -= entry.ops.length;
        outboxBytes -= entry.bytes;
        outstanding.splice(i, 1);
        roomAgain();
      }
      Object.keys(pending).forEach(function (k) { if (pending[k] <= ack.cid) delete pending[k]; });
      flushBefore();
      /* `echoN` splits the echo of our tx from the host's corrections, for §8.5's correction rule (hunt/fz-clamp). */
      applyIncoming(ack.ops.concat(ack.fix), { own: true, cid: ack.cid, echoN: ack.ops.length, sent: entry ? entry.ops : [] });
      adoptOrder(ack.ord);
      if (ack.seq != null) S.bs = Math.max(S.bs, ack.seq);
      if ((ack.lost && ack.lost.length) || (ack.rej && ack.rej.length)) { forceRefused(ack, entry); onClash(ack, entry); }
      /* 2.6 (§10.1, Q29): a whole-tx refusal of a SIMPLE step. The host answers `rej [['*','bad']]` with no ops and no fix, repair skips '*', and nothing here
         noticed: the guest kept an edit nobody else had, in base and on screen, until the hash check next found it. So: copy now, one line, and no undo of it. */
      const star = !!(entry && entry.ed === 's' && (ack.rej || []).some(function (r) { return r[0] === '*'; }));
      if (star) wholeRefused(ack);      /* S8 review: the host's repair of what it refused did not all fit its budget (collab-host.js FIX_OPS), so
         the rest of the truth comes as a copy — asked for once, and paced by the owner's `catchUp`. */
      if (ack.resync === 1 && !star) sendToHost({ t: 'resync', seq: S.bs, h: S.baseHash() });
      // Keep later local diffs on CAS until every reconnect-era tx has been acknowledged and its
      // repair has reached live. Clearing on tail arrival alone lets flushBefore() send a stale q:0.
      if (catchingUp && catchupCopySeen && !outstanding.length) endCatchup();
      persistSoon();
    }

    function wholeRefused(ack) {
      sendToHost({ t: 'resync', seq: S.bs, h: S.baseHash() });   // the snapshot reverts the refused ops (the entry is already out of `outstanding`)
      [undoStack, redoStack].forEach(function (stk) {
        for (let i = stk.length - 1; i >= 0; i--) if (stk[i].cids && stk[i].cids.indexOf(ack.cid) >= 0) stk.splice(i, 1);
      });
      if (A.syncUndoButtons) { try { A.syncUndoButtons(); } catch (e) {} }
      S.stats.wholeRefused = (S.stats.wholeRefused || 0) + 1;
      simpleSay('That change couldn’t be sent to your friends, so it was put back.');
    }
    /* Simple speaks through its own line; anywhere else it is the toast every other collab message uses. */
    function simpleSay(text) {
      if (window.FM && FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.spine && FM.spine.say) { try { FM.spine.say(text); return; } catch (e) {} }
      toast(text);
    }

    /* §8.2's last rule, and it is not cosmetic: "rejected paths are put into `forced` and applied to
       live at release regardless".
       ⚠️ WITHOUT IT A REFUSED EDIT MID-GESTURE LOOPS FOREVER. The ack carries the host's value for the
       refused path (§7.1 step 11), but a HELD path does not take it — that is what held means — so at
       release the live value still differs from base, the re-assert fires, the host refuses it again,
       and a viewer who merely rests a finger on a slider produces a tx every hundred milliseconds for
       as long as they hold it. `forced` is the exception to held: the refusal wins whatever the finger
       is doing, and dropping the held entry is what stops the re-assert (queue 921 S2). */
    function forceRefused(ack, entry) {
      if (!entry) return;
      const refused = (ack.rej || []).concat(ack.lost || []);
      for (let i = 0; i < refused.length; i++) {
        const op = (refused[i][0] === '*') ? null : entry.ops[refused[i][0]];
        if (!op) continue;
        const k = P.key(pathOf(op));
        if (!(k in held)) continue;
        delete held[k];
        const p = P.fromWire(k);
        if (!p) continue;
        dropDeferredUnder(p);          // the deferred map is keyed by the INCOMING path — see dropHeldUnder

        const cur = D.valueAt(S.base, p);
        /* S8: a keyed element that is back in base goes back on screen as an upsert with its place — an `s` on
           an element this screen has already removed is 'gone' (see collab-host.js `presentOp`). */
        const last = p[p.length - 1];
        if (cur !== undefined && p.length >= 3 && P.isKeyedSeg(last) && cur && typeof cur === 'object' && !Array.isArray(cur)) {
          const arr = D.valueAt(S.base, p.slice(0, -1));
          const field = P.keyedField(last);
          const at = Array.isArray(arr) ? P.indexOfKey(arr, field, P.keyedValue(last)) : -1;
          forced.push({ o: 'ai', p: p.slice(0, -1), k: last, a: at > 0 ? P.keyedSeg(field, arr[at - 1][field]) : null, v: clone(cur) });
          continue;
        }
        forced.push(cur === undefined ? { o: 'd', p: p } : { o: 's', p: p, v: clone(cur) });
      }
    }

    /* §13.4: the clashes are counted and named, and "Save my version as a copy" is offered. `myVersion`
       was taken before the reconnect, so the offer is real rather than a phrase. */
    function onClash(ack, entry) {
      const lost = (ack.lost || []).length, gone = (ack.rej || []).filter(function (r) { return r[1] === 'gone'; }).length;
      const role = (ack.rej || []).filter(function (r) { return r[1] === 'role'; }).length;
      const lease = (ack.rej || []).filter(function (r) { return r[1] === 'lease'; }).length;
      const big = (entry && entry.ed === 's') ? (ack.rej || []).filter(function (r) { return r[1] === 'limit' && r[0] !== '*'; }).length : 0;
      S.clashes = (S.clashes || 0) + lost + gone;
      /* The WORDING follows S.role, not the reason code: a viewer told "you can only comment" is being
         given the wrong permission to ask for (queue 921 S3 review). */
      /* …and an Editor is not a Commenter: the one thing an Editor is refused is a comment's author, time or
         pin, which only the host writes (S7 review). */
      if (role) toast(S.role === 'viewer' ? 'View only. Ask for edit access' : S.role === 'commenter' ? 'You can only comment in this project' : 'That change to a comment wasn’t allowed, so it was put back');
      else if (lease) leaseToast(ack.rej, entry && entry.ops, 'that layer');
      else if (big) simpleSay('Part of that change was too big to share, so it was put back.');   // 2.6 (Q29 item 4); the host's own repair already fixed the data
      if (lost || gone) {
        S.lastClash = { lost: lost, gone: gone, at: now() };
        /* §13.4 (S8 review): [Save my version as a copy] — a real offer now, because the version was kept
           before the flush. Ten seconds, and only while that version is under ten minutes old. */
        const mv = S.myVersionKept && (now() - S.myVersionKept.at) < 600000 ? S.myVersionKept : null;
        const said = lost + gone + ' of your offline changes clashed with newer edits and were not applied';
        /* 1176 leftover: …and not on a WATCH-ONLY copy (the adapter's watchOnly, the question its saveVersion asks): there the
           tap could only refuse, so the toast says what happened and offers nothing. */
        const keepsNone = !!(A.watchOnly && A.watchOnly());
        if (mv && A.toastAction && A.saveVersion && !keepsNone) {
          try { A.toastAction(said + '. Tap to save your version as a copy', function () { A.saveVersion(mv.D); }, 10000); } catch (e) {}
        } else toast(said);
      }
    }

    function onSnap(snap) {
      const linked = S.online;
      /* #1296: a guest's later copy of the room is cleaned as the join's copy was (cleanRoomDoc), BEFORE anything below reads it. One
         that cannot be cleaned is not taken: base, live, the epoch and the seq stay as they are. */
      if (!isOwner) {
        const cleanD = cleanRoomDoc(snap && snap.D);
        if (cleanD === null) { S.stats.refusedIn = (S.stats.refusedIn || 0) + 1; return; }
        snap = Object.assign({}, snap, { D: cleanD });
        /* #1372: …and what this person did since the last tick is taken in first, as before a batch. A batch touches what it names; the copy is compared
           with the whole screen, so a change no tick had seen yet read as the room's old value and was put back. Hence 'full': not the layers in hand
           only. Never for the owner, whose base IS the room: there it would hand back everything that waited for a job of his to end. */
        flushBefore('full');
      }
      queueGapSeq = null;
      const mine = Object.create(null);
      Object.keys(pending).forEach(function (k) { mine[k] = 1; });
      Object.keys(held).forEach(function (k) { mine[k] = 1; });
      S.epoch = snap.epoch;
      S.bs = snap.seq;
      const snapD = snap.D;
      /* §11.4 step 3 / §13.2 step 4: the snapshot reaches base and live as a DIFF applied IN PLACE, not
         as a replacement. Replacing FM.scene.layers would detach the inspector, the mask tool and every
         kfDrag alias in one go — the exact thing §6.4 exists to prevent. */
      const toBase = D.diffDoc(S.base, snapD);
      for (let i = 0; i < toBase.ops.length; i++) D.apply(S.base, toBase.ops[i]);
      /* #1296 (L85): the copy's own order. What a diff carries in `orders` is the order from BEFORE it (an Undo goes back to that one), and put here it undid
         every move the owner had made meanwhile, in base and on the screen alike, so nothing was left to show the difference but the hash. */
      D.orderStatementsFor(snapD, toBase.ops).forEach(function (st) { D.applyOrder(S.base, st); });
      /* #1109: a guess about a layer the room has had, when the room no longer has it, is no edit of this person's */
      const inRoom = Object.create(null);
      listOf(snapD.layers).forEach(function (l) { if (l) inRoom[l.id] = 1; });
      const left = roomHad.filter(function (id) { return !inRoom[id]; }).map(function (id) { return { o: 'lr', id: id }; });
      dropGuessed(left);
      /* #1296 (L85): what is leaving base here can also be a layer this person made and the room has not had yet. It is no layer the room deleted: put
         on the list as one, it was thrown away the next time the app was opened, and a link that died right after the copy was enough for that. */
      const unsent = Object.create(null);
      outstanding.forEach(function (e) { e.ops.forEach(function (op) { if (op.o === 'li') unsent[op.id] = 1; }); });
      noteRoomHad(left.concat(toBase.ops.filter(function (op) { return op.o !== 'lr' || !unsent[op.id]; })));
      /* …then re-apply what is still ours, so an offline edit is not silently discarded by the catch-up. */
      for (let i = 0; i < outstanding.length; i++) {
        for (let j = 0; j < outstanding[i].ops.length; j++) D.apply(S.base, stripBefore(outstanding[i].ops[j]));
      }
      /* #1296: the copy has no loop of parents (cleanRoomDoc), but one this person set while away, put back over it, can close one with a parent somebody
         else set meanwhile: an honest room. Asked of both trees, as after a batch; the room's own answer to that parent comes with its ack. */
      const loops = !isOwner && FM.repairParentCycles;
      if (loops) FM.repairParentCycles(S.base.layers);
      const toLive = D.diffDoc(view(), S.base);
      const sum = { wasSelected: A.selected ? A.selected() : null, paths: [], layerIds: Object.create(null), removed: [], inserted: [], structural: true, projectKeys: Object.create(null) };
      for (let i = 0; i < toLive.ops.length; i++) {
        const op = toLive.ops[i];
        if (mine[P.key(pathOf(op))]) continue;
        applyLive(op, sum);
      }
      adoptOrder(D.orderStatementsFor(S.base, toLive.ops), true);
      if (loops && !offProject()) FM.repairParentCycles(doc().layers);
      keepIds = null;
      if (A.afterApply) A.afterApply(sum);
      if (A.autosave && !offProject()) { try { A.autosave(); } catch (e) {} }
      if (S.online === linked) catchupCopySeen = roomHeard = true;   // a link that died in the flush above has the room still to hear (#1109)
      replayOutstanding();
      persistSoon();
      S.stats.snaps = (S.stats.snaps || 0) + 1;
    }

    /* §13.2 step 6: everything outstanding goes back out as q:1, in cid order. */
    function replayOutstanding() {
      for (let i = 0; i < outstanding.length; i++) { outstanding[i].sent = false; outstanding[i].replay = true; }
      if (S.online) {
        flushOutstanding();
        if (catchingUp && catchupCopySeen && !outstanding.length) endCatchup();
      }
    }

    /* ═══ §11.4 — DIVERGENCE ════════════════════════════════════════════════════════════════════ */

    S.hash = function () {
      const v = view();
      return cyrb53(canon({ project: viewOfProject(v.project), layers: v.layers }));
    };
    S.baseHash = function () { return cyrb53(canon({ project: S.base.project, layers: S.base.layers })); };

    function onHash(msg) {
      if (Object.keys(pending).length || outstanding.length) return;
      if (frozen() || busy() || Object.keys(held).length) return;
      if (msg.seq !== S.bs) return;
      if (S.baseHash() === msg.h) return;
      if (S.hashPausedUntil && now() < S.hashPausedUntil) return;
      const t = now();
      resyncAt = resyncAt.filter(function (x) { return t - x < LIM.HASH_WINDOW; });
      resyncAt.push(t);
      reports.push({ what: 'resync', at: t, seq: msg.seq, theirs: msg.h, mine: S.baseHash(), epoch: S.epoch, schema: C.SCHEMA_REV, paths: differingPaths(msg) });
      while (reports.length > 20) reports.shift();
      S.stats.resyncs++;
      sendToHost({ t: 'resync', seq: S.bs, h: S.baseHash() });
      if (resyncAt.length >= LIM.HASH_ESCALATE) {
        S.hashPausedUntil = t + LIM.HASH_WINDOW;
        toast('Sync had trouble. A report was saved');
      }
    }
    function differingPaths() {
      /* The host's document is not here to compare against yet — the snap is what answers that. What IS
         knowable now is where OUR base and OUR live disagree, which is the local half of the report. */
      const res = D.diffDoc(S.base, view());
      return res.ops.slice(0, 50).map(function (op) { return P.key(pathOf(op)); });
    }

    /* The host's side: a hash when it has been quiet (§11.4 trigger). */
    function maybeHash() {
      if (!isOwner) return;
      const t = now();
      if (t - lastBatchAt < LIM.HASH_IDLE) return;
      if (t - lastHashAt < LIM.HASH_MIN) return;
      lastHashAt = t;
      broadcast({ t: 'hash', seq: host.seq, h: host.hash() }, null);
    }

    /* ═══ §10 — UNDO AND REDO (per person) ══════════════════════════════════════════════════════ */

    /* #1199: WHAT A PANEL FILLS IN WHILE IT DRAWS (js/history.js drew) IS NO STEP OF THIS PERSON'S. It goes out with the next look like any change,
       because base has to say what the room has; but recorded, the next commit that changed nothing made a step of it and took Redo away. Kept by
       path, with the value the panel put there: one changed since then is an edit. */
    let drawn = Object.create(null);
    S.drew = function (was, now) {
      const of = function (l) { return { project: {}, layers: [l] }; };
      D.diffDoc(of(was), of(now)).ops.forEach(function (op) { if (op.o === 's') drawn[P.key(op.p)] = canon(op.v); });
    };
    /* → how many of them are this person's */
    function record(res) {
      let took = 0;
      for (let i = 0; i < res.ops.length; i++) {
        const op = res.ops[i], rec = res.recs[i] || {};
        const k = P.key(pathOf(op));
        if (k in drawn) {
          const filled = op.o === 's' && drawn[k] === canon(op.v) && step.byKey[k] === undefined;
          delete drawn[k];
          if (filled) continue;
        }
        took++;
        if (op.o === 's' || op.o === 'd') {
          const had = step.byKey[k];
          if (had !== undefined) {
            /* §10.1: within the open step, recs merge per path — keep the EARLIEST `b` and the LATEST
               after-value, so a 60-tick slider drag undoes in one move to where it started. */
            step.ops[had] = op;
            step.recs[had].after = (op.o === 's') ? clone(op.v) : undefined;
            step.recs[had].o = op.o;
            continue;
          }
          step.byKey[k] = step.ops.length;
          step.ops.push(op);
          step.recs.push({ p: rec.p || pathOf(op), o: op.o, b: rec.b === undefined ? undefined : clone(rec.b), after: (op.o === 's') ? clone(op.v) : undefined });
          continue;
        }
        step.ops.push(op);
        step.recs.push(rec);
      }
      for (let i = 0; i < res.orders.length; i++) step.orders.push(res.orders[i]);
      return took;
    }

    function closeStep(meta) {
      if (!step.ops.length) { step = newStep(); return; }
      const st = { ops: step.ops, recs: step.recs, orders: step.orders };
      if (meta && meta.arr === true) st.arr = true;   // Simple mode P2: an arranging Simple step (§10.2 door 2); Full's steps carry none
      /* 2.6 (§10.1, Q29): a step Simple made is tagged, and so are the txs it went out as (still outstanding: the ack has not come yet), so that
         a whole-tx refusal of one of THEM (and only them; a Full tx keeps today's handling) is answered. */
      if (meta && typeof meta.label === 'string' && meta.label) st.label = meta.label.slice(0, 80);   // 2.6 (§11): the step keeps its name, so a session's undo can say what it undid
      if (meta && meta.ed === 's') {
        st.ed = 's';
        (step.cids || []).forEach(function (cid) { const e = outstanding.find(function (x) { return x.cid === cid; }); if (e) e.ed = 's'; });
      }
      st.cids = (step.cids || []).slice();
      st.seq = S.othersSeq;
      if (meta && Array.isArray(meta.adopt) && meta.adopt.length) st.adopt = meta.adopt.slice(0, 400).map(String);
      undoStack.push(st);
      while (undoStack.length > LIM.UNDO_STEPS) undoStack.shift();
      redoStack.length = 0;
      step = newStep();
      keepIds = null;
    }

    /* §10.4: the owner's pre-session steps, computed lazily from the snapshot stack. Only he edited
       before the session started, so attribution is exact and no rec is needed. */
    function preSessionStep() {
      if (!preSnaps || preIdx <= 0) return null;
      const to = docOfSnapshot(preSnaps[preIdx]);
      const from = docOfSnapshot(preSnaps[preIdx - 1]);
      const meta = preMetas ? preMetas[preIdx] : null;   // Simple mode P2
      preIdx--;
      if (!to || !from) return null;
      const res = D.diffDoc(from, to);
      res.recs.forEach(function (r, i) { if (res.ops[i].o === 's') r.after = clone(res.ops[i].v); });
      const st = { ops: res.ops, recs: res.recs, orders: res.orders, pre: true };
      if (meta && meta.arr === true) st.arr = true;
      if (meta && typeof meta.label === 'string' && meta.label) st.label = meta.label.slice(0, 80);
      if (meta && meta.ed === 's') st.ed = 's';
      st.seq = 0;   // 2.6 (§5.3): written before anyone else was here
      if (meta && Array.isArray(meta.adopt) && meta.adopt.length) st.adopt = meta.adopt.slice(0, 400).map(String);
      return st;
    }
    function docOfSnapshot(str) {
      try { const s = JSON.parse(str); return { project: viewOfProject(s.project), layers: s.layers }; }
      catch (e) { return null; }
    }

    /* Who to name in a refusal — or null when the last change on record is THIS device's own (queue 690, sixth hunt):
       it used to answer "someone else" for that too, and told him a friend had changed a layer nobody but he had
       touched. The callers then say it changed, without blaming anybody. */
    function whoChanged(pathKey) {
      const by = isOwner ? host.lastBy.get(pathKey) : (S.lastBy && S.lastBy.get(pathKey));
      if (by && by === S.mid) return null;
      if (!by) return 'someone else';
      const m = isOwner ? host.members[by] : null;
      return (m && m.name) || 'someone else';
    }

    /* 2.6 (§11): ONE WRAPPER, so every exit of the step sets `S.lastStep` (a plain boolean is still what undo returns, so no caller changes): {label, ed, arr, soft, who} of the step
       that ran, null when none did. A soft skip says its line itself only where Simple is not on screen; in Simple the caller builds the one #sm-say line (§3.12). */
    function runStep(st, intoRedo) {
      S._softNow = null; S._adoptKept = false;
      const ok = runStep0(st, intoRedo);
      S.lastStep = ok ? { label: st.label || null, ed: st.ed || null, arr: !!st.arr, soft: !!S._softNow, who: S._softNow ? S._softNow.who : null, adoptKept: !!S._adoptKept } : null;
      return ok;
    }
    /* a path adoption wrote, or the object around it (`P/sm` created whole, `L/<id>/sm`) */
    function adoptHit(list, key) {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (a === key || key.indexOf(a + '/') === 0) return true;
        if (a.indexOf(key + '/') === 0 && (key === 'P/sm' || /^L\/[^/]+\/sm$/.test(key))) return true;
      }
      return false;
    }
    function simpleOnScreen() { return !!(window.FM && FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.spine && FM.spine.say); }
    function runStep0(st, intoRedo) {
      /* SIMPLE MODE P2 — THE UNDO DOOR (DESIGN.md §10.2 door 2, his D14). Undoing or redoing a step that moved clips would send
         a ripple while someone else can edit — exactly what the runner refuses. Put back unconsumed, as the backstop refusal
         below does, before anything is applied or sent. Only steps Simple's runner tagged `arr` ever reach this. */
      if (st.arr && window.FM && FM.spine && FM.spine.undoGate) {
        const why = FM.spine.undoGate();
        if (why) {
          if (st.pre) preIdx++;
          else (intoRedo ? undoStack : redoStack).push(st);
          if (FM.spine.undoRefused) FM.spine.undoRefused(why);
          return false;
        }
      }
      if (A.flushPendingCommit) { try { A.flushPendingCommit(); } catch (e) {} }
      pushLocal('hot');
      if (!isOwner && S.active && S.outboxFull) {
        if (st.pre) preIdx++;
        else (intoRedo ? undoStack : redoStack).push(st);
        return false;
      }
      const keepOps = [], keepRecs = [];
      let soft = 0, hardFail = null, undoCids = null;
      for (let i = 0; i < st.ops.length; i++) {
        const op = st.ops[i], rec = st.recs[i] || {};
        const p = rec.p || pathOf(op);
        /* 2.6 (§5.3): ADOPTION IS NOT UNDONE ONCE ANYONE ELSE HAS WRITTEN SINCE, in a session and after one (whether or not `S.active`: a stopped session still holds undo). The
           edit it rode on still undoes. Without this Ezra's ⌘Z after Sam made an overlay a main clip un-adopted the project on every device and demoted Sam's clip. */
        if (st.adopt && S.othersSeq > (st.seq || 0) && adoptHit(st.adopt, P.key(p))) { S._adoptKept = true; continue; }
        const cur = D.valueAt(S.base, p);
        if (op.o === 's' || op.o === 'd') {
          /* §10.2: undo only what is still as this person left it. Anything a peer has changed since is
             left alone and reported — an undo that silently reverted somebody else's later edit would
             be the single most damaging thing this feature could do. */
          if (eq(cur, rec.after)) { keepOps.push(op); keepRecs.push(rec); }
          else { soft++; hardFail = hardFail || null; S.lastSoftPath = P.key(p); }
          continue;
        }
        if (op.o === 'li') {
          if (cur !== undefined && D.maskLayer(cur) === rec.after) {
            keepOps.push(op); keepRecs.push(rec);
            /* the mask hid a difference (somebody moved or pinned it since): the add is still taken back, and it is SAID, not silent (§11) */
            if (rec.afterRaw !== undefined && canon(cur) !== rec.afterRaw) { soft++; S.lastSoftPath = P.key(p); }
          }
          else hardFail = P.key(p);
          continue;
        }
        if (op.o === 'lr' || op.o === 'ar') {
          if (cur === undefined) { keepOps.push(op); keepRecs.push(rec); }
          else hardFail = P.key(p);
          continue;
        }
        if (op.o === 'ai') {
          const at = D.valueAt(S.base, op.p.concat(op.k));
          if (at !== undefined) { keepOps.push(op); keepRecs.push(rec); }
          else hardFail = P.key(p);
          continue;
        }
        /* mv / am: order is restated absolutely by invertStep, so the only question is existence. */
        if (cur !== undefined) { keepOps.push(op); keepRecs.push(rec); }
        else hardFail = P.key(p);
      }
      if (hardFail) {
        /* All-or-nothing when a structural rec cannot be honoured, so an ungroup is never half-undone.
           The step is consumed either way (§10.2) — offering it again would just fail again. */
        const who = whoChanged(hardFail);
        toast(who ? "Can't undo: " + who + ' changed it since' : "Can't undo: it has changed since");
        return false;
      }
      /* 2.6 (§10.2 door 2a): THE LEASE HALF OF UNDO'S PRE-FLIGHT, for every step Simple made while a session runs, arranging or not. A split is live and not arranging, so
         its undo never reached the `st.arr` door: with a guest who had just opened Crop on B (a lease that has not written yet, so the `li` check passes) the owner's host
         refused the `lr B` per op and applied A's duration restore, so A grew back over B on every device and the step was used up. A step with an `li` / `lr` op or one that
         writes more than one layer asks `FM.spine.blockersForLayers`; a single-layer, non-structural step stays per-op as today, and a Full step (no `ed`) skips it. */
      if (st.ed === 's' && S.active && window.FM && FM.spine && FM.spine.blockersForLayers) {
        const lids = Object.create(null); let structural = false;
        for (let i = 0; i < keepOps.length; i++) {
          if (keepOps[i].o === 'li' || keepOps[i].o === 'lr') structural = true;
          const lid = C.Host && C.Host.layerOf ? C.Host.layerOf(keepOps[i]) : null;
          if (lid) lids[lid] = 1;
        }
        const ids = Object.keys(lids);
        if (structural || ids.length > 1) {
          const blocked = FM.spine.blockersForLayers(ids);
          if (blocked) {
            if (st.pre) preIdx++;
            else (intoRedo ? undoStack : redoStack).push(st);
            if (FM.spine.undoBlocked) FM.spine.undoBlocked(blocked);
            return false;
          }
        }
      }
      const inv = D.invertStep({ ops: keepOps, recs: keepRecs, orders: st.orders || [] });
      const sum = { wasSelected: A.selected ? A.selected() : null, paths: [], layerIds: Object.create(null), removed: [], inserted: [], structural: false, projectKeys: Object.create(null) };
      for (let i = 0; i < inv.length; i++) applyLive(inv[i], sum);
      keepIds = null;
      if (A.afterApply) A.afterApply(sum);

      /* The inverse reaches everyone the ordinary way: an immediate full diff. Nothing special travels
         for an undo, which is why an undo can be received by a peer with no undo-specific rule at all. */
      recording = false;
      let res = diffNow('full');
      recording = true;
      const over = !S.active;   // a stopped session: nobody to send it to, and no role to check it against (see pushLocal)
      if (!isOwner && !over && res.ops.length) {
        res = backstop(res);
        /* Refused whole — nothing was undone, so the step is NOT used up: an Editor made a Viewer who presses
           Undo has it back when he is an Editor again, rather than losing one step per press. */
        if (!res.ops.length) {
          if (st.pre) preIdx++;
          else (intoRedo ? undoStack : redoStack).push(st);
          return false;
        }
      }
      if (res.ops.length) {
        /* Once it has stopped, straight into base — the same way pushLocal now records what he does after the end. The
           host's rules and lease table belong to the session that is over, and the copy is his (queue 690, sixth hunt). */
        if (over) {
          for (let i = 0; i < res.ops.length; i++) D.apply(S.base, res.ops[i]);
        } else if (isOwner) {
          const r = host.local(res.ops);
          if (r.b) { broadcast(r.b, null); lastBatchAt = now(); if (r.b.fix && r.b.fix.length) applyIncoming(r.b.fix, { by: S.mid, own: true }); adoptOrder(r.b.ord); }
        } else {
          const ops = res.ops.map(function (op, i) { return withBefore(op, res.recs[i]); });
          ownAgain(res.ops);                             // #1109: the Undo that puts a layer back comes through here, never through pushLocal
          for (let i = 0; i < res.ops.length; i++) D.apply(S.base, res.ops[i]);
          S.cid += 1;
          for (let i = 0; i < ops.length; i++) if (ops[i].o === 's' || ops[i].o === 'd') pending[P.key(ops[i].p)] = S.cid;
          outstanding.push({ cid: S.cid, ops: ops, sent: false, queued: !S.online || catchingUp, ed: st.ed === 's' ? 's' : undefined });
          counted(outstanding[outstanding.length - 1]);   // #1019: an undo or redo counts toward the outbox cap, as an edit does
          rememberCatchup(ops, S.cid);
          undoCids = [S.cid];
          if (S.online) flushOutstanding();
        }
        res.recs.forEach(function (r, i) { if (res.ops[i].o === 's') r.after = clone(res.ops[i].v); });
        const inv = { ops: res.ops, recs: res.recs, orders: res.orders };
        if (st.ed === 's') inv.ed = 's';
        if (st.label) inv.label = st.label;   // 2.6: redo keeps the name
        if (undoCids) inv.cids = undoCids;   // 2.6 (Q29): the inverse step carries the tx it went out as
        if (st.arr) inv.arr = true;   // Simple mode P2: redoing an arranging step is arranging too
        (intoRedo ? redoStack : undoStack).push(inv);
        while (redoStack.length > LIM.UNDO_STEPS) redoStack.shift();
        while (undoStack.length > LIM.UNDO_STEPS) undoStack.shift();
      }
      if (A.autosave && !offProject()) { try { A.autosave(); } catch (e) {} }
      if (soft) {
        const who = whoChanged(S.lastSoftPath);
        S._softNow = { who: who || null };
        if (!simpleOnScreen()) toast(who ? 'Part of this was changed by ' + who + ' since, so it was left alone' : 'Part of this has changed since, so it was left alone');
      }
      return true;
    }

    S.undo = function () {
      const st = undoStack.pop() || preSessionStep();
      if (!st) return false;
      const ok = runStep(st, true);
      if (A.syncUndoButtons) A.syncUndoButtons();
      return ok;
    };
    S.redo = function () {
      const st = redoStack.pop();
      if (!st) return false;
      const ok = runStep(st, false);
      if (A.syncUndoButtons) A.syncUndoButtons();
      return ok;
    };
    S.canUndo = function () { return undoStack.length > 0 || (!!preSnaps && preIdx > 0); };
    S.canRedo = function () { return redoStack.length > 0; };
    S.seedPreSession = function (snaps, metas) { preSnaps = snaps || null; preMetas = metas || null; preIdx = preSnaps ? preSnaps.length - 1 : -1; };
    S._undoDepth = function () { return { undo: undoStack.length, redo: redoStack.length, open: step.ops.length, pre: preIdx }; };

    /* ═══ HOOKS THE APP CALLS (§4.2) ════════════════════════════════════════════════════════════ */

    S.beforeSnap = function () {
      /* ⚠️ DRAIN FIRST. §8.9 says "when both clear, drain the queue in order, then run a full diff",
         and the only thing that noticed they had cleared was the 100 ms tick — so a commit that
         happened in between (the very next thing a paste or a split does) snapshotted a document that
         was missing everything queued during the job, and the diff below then had nothing to say about
         it either. A commit is by definition the moment the app is coherent again, which is exactly
         when the queue is safe to apply (queue 921 S2). */
      drainQueue();
      release();
      pushLocal('full');
    };
    S.afterCommit = function (meta) { closeStep(meta); };
    S.beforeFlush = function () { release(); pushLocal('full'); S.persist(); };

    /* The scheduled work of §9, in one call so the app has one timer and the suite has one entry. */
    S.tick = function (scope) {
      if (!S.active) return 0;
      /* #1218: a paced flush that is already due runs here as well, so neither a fake clock nor a throttled timer can strand it. */
      if (flushTimer != null && now() >= flushAt) { clearFlush(); flushOutstanding(); }
      if (isOwner) serveOwed();
      drainQueue();
      if (!interacting() && (Object.keys(held).length || deferredOrd)) release();   // settle
      const n = pushLocal(scope || 'hot');
      maybeHash();
      liveTick();
      /* §15's reconcile (S4). It is deliberately the LAST thing the tick does and it is asynchronous
         inside, so a slow IndexedDB read can never delay the document half of the tick. */
      if (C.media) { try { C.media.tick(S); } catch (e) { C.lastError = e; } }
      return n;
    };

    function drainQueue() {
      if (frozen() || busy()) return;
      if (firstHeldSeq !== null) {
        const tail = host.tail(firstHeldSeq - 1);
        firstHeldSeq = null;
        if (tail === null) {
          // The host ring evicted the held range; only a snapshot can recover it now.
          S.stats.resyncs++;
          onSnap(host.snapshot());
        } else {
          for (let i = 0; i < tail.batches.length; i++) {
            const b = tail.batches[i];
            if (b.by === S.mid) continue;
            applyIncoming(b.ops.concat(b.fix || []), { by: b.by });
            adoptOrder(b.ord, true);
          }
        }
        pushLocal('full');
      }
      if (msgQueueGap) {
        msgQueueGap = false;
        S.stats.resyncs++;
        catchingUp = true;
        catchupCopySeen = false;
        outstanding.forEach(function (e) { e.queued = true; rememberCatchup(e.ops, e.cid); });
        sendToHost({ t: 'resync', seq: S.bs, h: S.baseHash() });
        pushLocal('full');
      }
      if (!msgQueue.length) return;
      const q = msgQueue.splice(0, msgQueue.length);
      msgQueueBytes = 0;
      for (let i = 0; i < q.length; i++) {
        guestMessage(q[i].msg);
      }
      pushLocal('full');                       // §8.9: drain, then a full diff
    }
    S._queued = function () { return msgQueue.length + (firstHeldSeq === null ? 0 : 1); };
    S._outboxSize = function () { return { ops: outboxOps, bytes: outboxBytes }; };

    /* §12.4: the guest's base, so a reload can compute an outbox instead of losing the offline work. */
    let persistTimer = null, persistFails = 0;
    function persistSoon() {
      if (isOwner || !A.persistBase) return;
      if (Object.keys(pending).length || outstanding.length) return;
      if (persistTimer) return;
      persistTimer = setTimeout(function () { persistTimer = null; S.persist(); }, 2000);
    }
    /* A write that did not happen is a real condition, not a shrug: this guest currently has NO
       recovery point, so §12.4's reload would compute no outbox and the offline work would be
       overwritten by the next snapshot. Back off, keep trying, and say so once (queue 921). */
    function persistFailed() {
      persistFails++;
      if (persistFails === 3) toast('Your offline backup could not be saved. This device is low on storage');
      if (persistTimer || isOwner || !A.persistBase) return false;
      const wait = Math.min(30000, 2000 * Math.pow(2, Math.min(4, persistFails)));
      persistTimer = setTimeout(function () { persistTimer = null; S.persist(); }, wait);
      return false;
    }
    S.persist = function () {
      if (isOwner || !A.persistBase) return false;
      /* ⚠️ ONLY WHEN NOTHING IS OUTSTANDING, and the guard lives HERE rather than only in the 2-second
         scheduler. `base` is the confirmed document PLUS our own unsent ops, so persisting it mid-flight
         records work as if the host had already taken it — and §12.4's reload recovery, which is
         `diffDoc(persistedBase, live)`, then finds no difference and the offline edit is gone with no
         trace anywhere. The scheduler already checked; a direct caller (a reload, a visibilitychange,
         a test) did not (queue 921 S2). */
      if (Object.keys(pending).length || outstanding.length) return false;
      /* ⚠️ `cid` TRAVELS WITH IT. The host dedupes by "cid ≤ the last one I saw from you" (§7.1 step 3),
         so a guest that came back from a reload counting from zero has every recovered op silently
         DROPPED as a duplicate — the acks even look right, because a cached one is resent. Persisting
         the counter makes the recovery start where the connection left off, and it is what makes the
         replay idempotent in the other direction too: an op that WAS delivered comes back under the
         same cid the host already answered (queue 921 S2). */
      /* ⚠️ ANSWER FOR THE WRITE, NOT FOR HAVING ASKED FOR IT (queue 921). The bridge's `persistBase`
         goes to IndexedDB, which is async and which swallows a quota failure into a resolved `false`.
         The promise was dropped and `true` returned on the next line, so on a nearly-full phone the
         one thing that could have said the recovery point does not exist said it worked — and the
         failure only shows up much later as the guest's offline edits being quietly overwritten by a
         snapshot. The `catch` below could never see it either: an async rejection is not a throw. */
      const had = roomHad.slice(), gpid = S.gpid;   // #1109: the copy holds these from now on; the project's id as it is now, because another can be open when the write ends
      const kept = function () {
        persistFails = 0;
        if (!S.active || !(had.length || roomGone.length)) return true;   // over: its project may be gone by now, and a list too long says nothing wrong
        roomHad = roomHad.filter(function (id) { return had.indexOf(id) < 0; });
        if (roomGone.length) { try { roomGone = A.stillStored ? listOf(A.stillStored(roomGone, gpid)) : []; } catch (e) {} }
        keepRoomHad();
        return true;
      };
      let r;
      try { r = A.persistBase({ epoch: S.epoch, seq: queueGapSeq !== null ? queueGapSeq : S.bs, cid: S.cid, D: clone({ project: S.base.project, layers: S.base.layers }) }, gpid); }
      catch (e) { return persistFailed(); }
      if (r && typeof r.then === 'function') {
        return r.then(function (ok) { return ok ? kept() : persistFailed(); },
          function () { return persistFailed(); });
      }
      if (r === false) return persistFailed();
      return kept();
    };

    /* §12.4 guest reload recovery: whatever the live document holds that the persisted base does not
       becomes the outbox. A stale base is safe, because the host's CAS is idempotent (§13.3). */
    S.recoverOutbox = function (persisted) {
      if (!persisted || !persisted.D) return 0;
      if (!isOwner && A.readRoomIds) { try { roomHad = listOf(A.readRoomIds(S.gpid)).filter(function (id) { return typeof id === 'string'; }); } catch (e) {} }   // #1109
      const pb = persisted.D;
      /* #1296: cleaned as a join's copy is. A base stored before the guest checked what the host sent can hold a remote fill picture
         the load took off the screen, and a Viewer's refused recovery diff is reverted TO base (backstop, revertToBase). */
      S.base = guestBaseOf(pb, A);
      S.epoch = persisted.epoch;
      S.bs = persisted.seq || 0;
      let res = D.diffDoc(S.base, view());
      if (!res.ops.length) return 0;
      if (!isOwner) { res = backstop(res); if (!res.ops.length) return 0; }
      const ops = res.ops.map(function (op, i) { return withBefore(op, res.recs[i]); });
      for (let i = 0; i < res.ops.length; i++) D.apply(S.base, res.ops[i]);
      S.cid += 1;
      for (let i = 0; i < ops.length; i++) if (ops[i].o === 's' || ops[i].o === 'd') pending[P.key(ops[i].p)] = S.cid;
      enqueue({ cid: S.cid, ops: ops, sent: false, queued: true, guessed: true });   // guessed: see dropGuessed (#1109)
      keepMyVersion();                          // §13.2 step 5: a reload's recovered work is offline work too
      return ops.length;
    };

    /* §13.1: offline is a state the link reports, never one we infer from silence and hope about. */
    function markOffline() {
      clearFlush();
      if (!S.online) return;
      S.online = false;
      catchingUp = true;
      catchupCopySeen = roomHeard = false;
      for (let i = 0; i < outstanding.length; i++) { outstanding[i].sent = false; outstanding[i].queued = true; }
      for (let i = 0; i < outstanding.length; i++) rememberCatchup(outstanding[i].ops, outstanding[i].cid);
      if (A.onOffline) try { A.onOffline(); } catch (e) {}
    }
    S.setOnline = function (on) {
      if (on === S.online) return;
      /* ⚠️ DELEGATE — DO NOT PRE-ASSIGN (queue 921). `S.online = !!on` ran BEFORE markOffline(), whose
         own first line is `if (!S.online) return;`, so from this caller the body never ran at all:
         nothing was marked `queued`, and `queued` is what makes the re-send a `q:1` the host must CAS.
         The offline edits therefore went back out as `q:0`, which collab-host.js applies
         unconditionally — silently overwriting the newer edits made while this device was away, with
         `rej:[]`, `lost:[]`, no clash count and no toast: exactly the loss §13.3/§13.4 exist to stop.
         The entries already in flight were not re-sent at all, because they kept `sent:true`. Invisible
         because the link's own `onclose` path calls markOffline() while `S.online` is still true, and
         because `replayOutstanding()` sets `replay` when a tail happens to arrive first. */
      if (!on) { markOffline(); return; }
      S.online = true;
      lastHeard = now();
      keepMyVersion();
      /* Reconnect (§13.2): say where we are and let the host choose tail or snap. */
      sendToHost(helloMsg());
      if (A.onOnline) try { A.onOnline(); } catch (e) {}
    };
    S.myVersion = function () { return clone({ project: view().project, layers: view().layers }); };
    /* §13.2 step 5 (S8 review): "before sending, keep myVersion = clone(D live) for 10 minutes". Nothing kept it —
       `myVersion()` above had no caller, and by the time a clash toast could have used it the acks had already
       put the other editor's values into live. Kept at the one moment it is still this device's version: when
       there is offline work to send and it has not gone yet. */
    S.myVersionKept = null;
    function keepMyVersion() {
      if (isOwner || !outstanding.some(function (e) { return !e.sent; })) return;
      S.myVersionKept = { D: S.myVersion(), at: now() };
    }

    /* §4.2 storage hook: media a deleted layer still needs, because undo can bring it back. */
    S.reachable = function (id) {
      if (!keepIds) {
        keepIds = Object.create(null);
        const add = function (l) { if (l && l.id) keepIds[l.id] = 1; };
        (S.base.layers || []).forEach(add);
        const scan = function (stack) {
          for (let i = 0; i < stack.length; i++) {
            const st = stack[i];
            for (let j = 0; j < st.recs.length; j++) {
              const r = st.recs[j];
              if (r && r.b && r.b.id) keepIds[r.b.id] = 1;
              if (st.ops[j] && st.ops[j].id) keepIds[st.ops[j].id] = 1;
            }
          }
        };
        scan(undoStack); scan(redoStack); scan([step]);
      }
      return !!keepIds[id];
    };

    /* ═══ LINKS AND LIFECYCLE ═══════════════════════════════════════════════════════════════════ */

    S.setLink = function (ep) {
      /* #967: a link kept open through a silence (liveTick) is let go of the moment a reconnect brings a new one —
         two open links to the same owner would each deliver his every message. */
      const q = quiet;
      quiet = null;
      if (q && q !== ep) { q.onmessage = null; q.onclose = null; try { q.close('replaced'); } catch (e) {} }
      link = ep;
      lastHeard = now();
      if (!ep) return;
      ep.onmessage = function (ch, msg) { S.onMessage(ch, msg, null); };
      /* ⚠️ ONLY THE CURRENT LINK MAY SAY THE WIRE WENT (S6). A reconnect hands the session a NEW link while
         the old one may still be closing; its late `onclose` used to reach markOffline() and put a session
         that had just come back straight offline again, with the replacement link open and ignored. */
      ep.onclose = function () { if (link === ep) { if (quiet === ep) quiet = null; markOffline(); } };
      ep.onopen = function () { S.online = true; sendToHost(helloMsg()); };
    };
    S.hello = function (info) {
      const i = info || {};
      return sendToHost(helloMsg({ name: i.name, color: i.color }));
    };
    /* S6 (§20 `hello`): who this device is, carried on EVERY hello — the first one and each reconnect —
       so the owner's knock card, the version gate and the member table all read the same fields. */
    function helloMsg(extra) {
      const me = S.me || {};
      // A kept ack may be newer than discarded batches; reconnect must still request the missing range.
      const m = { t: 'hello', role: S.role, have: { epoch: S.epoch, seq: queueGapSeq === null ? S.bs : queueGapSeq }, proto: C.PROTO, schema: C.SCHEMA_REV, rl: 1 };   // rl: #1218
      if (typeof me.name === 'string') m.name = me.name;
      if (typeof me.color === 'string') m.color = me.color;
      if (typeof me.mk === 'string') m.mk = me.mk;
      if (me.dev === 'phone' || me.dev === 'pc') m.dev = me.dev;
      if (typeof me.app === 'string') m.app = me.app;
      const x = extra || {};
      Object.keys(x).forEach(function (k) { if (x[k] !== undefined) m[k] = x[k]; });
      return m;
    }
    S._helloMsg = helloMsg;
    /* §21 liveness, guest side: a ping every 2 s, and six seconds with nothing at all from the host
       closes the link — which is what starts the reconnect. Without it a host whose phone locked leaves
       the data channel open-but-dead for the thirty-odd seconds ICE takes to call it failed, and the
       guest sits on "Live" typing into nothing. */
    S.setLiveness = function (on) { liveness = !!on; lastHeard = now(); lastPing = 0; lastTick = 0; return liveness; };
    /* #967: SILENCE THAT IS THIS DEVICE'S OWN IS NOT THE OWNER GOING AWAY. A phone in the background runs no timers, and
       an owner with nothing to say only speaks when pinged — so a guest who glanced at Messages for six seconds came
       back, ticked once, found "nothing heard for 7 s" and closed a link that was fine (measured on a 7 s main-thread
       stall with an owner answering every ping: offline, closedWhy 'silence'). A code-joined guest has no way back
       from that but a fresh code. A gap between two ticks well over PING (the tick runs every 100-125 ms; a hidden
       tab's is throttled to 1 s) means THIS device was paused: the clock starts again, a ping goes at once, and the
       owner gets a whole OFFLINE_AFTER to answer it. A dead owner is still found — six seconds after that. */
    /* #967 round 2: BEING TOLD IS NOT BEING CUT OFF. Six seconds of silence used to CLOSE the link — right for a dead
       owner, and wrong for an owner whose phone was in Messages for ten seconds: measured with two Chromes and the
       owner's SIGSTOPped, the friend went Offline at 6 s and stayed out for good after he came back (a code-joined
       friend has no way back but a fresh code); v17.05, with no liveness on that route, rode the same pause out. Now
       six seconds of silence says Offline (the banner, everyone greyed — the same markOffline as a closed link, so a
       relay copy's reconnect starts as before) and KEEPS the link and keeps pinging; the first thing heard from the
       owner brings it back (S.onMessage). Only a silence as long as LINK_GRACE — the same grace a 'failed' peer
       connection gets in collab-link.js — closes it. */
    function linkGrace() { return (C.link && C.link.grace) ? C.link.grace() : (LIM.LINK_GRACE || 120000); }
    function liveTick() {
      if (!liveness || isOwner || !link || !link.open || (!S.online && quiet !== link)) { lastTick = 0; return; }
      const t = now();
      const gap = lastTick ? t - lastTick : 0;
      lastTick = t;
      if (gap > 2 * LIM.PING) { lastHeard = t; lastPing = t; sendToHost({ t: 'ping', n: ++pingN }); return; }
      const silent = t - lastHeard;
      if (silent > linkGrace()) { quiet = null; try { link.close('silence'); } catch (e) {} return; }
      if (S.online && silent > LIM.OFFLINE_AFTER) { quiet = link; markOffline(); }
      if (t - lastPing >= LIM.PING) { lastPing = t; sendToHost({ t: 'ping', n: ++pingN }); }
    }
    /* The owner side: one endpoint per member. The mid is minted HERE and never taken from the peer —
       a guest that could name its own mid could name the owner's and inherit his permissions. */
    S.addPeer = function (ep, info) {
      /* ⚠️ A CLOSED ENDPOINT IS NOT A MEMBER (queue 921 S3 review). The owner's knock card waited two
         minutes while the joining device gave up after thirty seconds and closed its link — so "Let in"
         could land on a connection that was already gone. `join` then added the member, the welcome and
         the whole snapshot were pushed into a closed channel, and because `onclose` had already fired
         before anything bound it the row NEVER went away: a person in his people list who was never
         there. Answer with null instead so the caller can say so; the deadlines were made one number at
         the same time (C.LIMITS.JOIN_WAIT), and this is the lock on that door. */
      if (ep && ep.open === false) return null;
      const i = info || { role: 'editor' };
      /* S6: a MEMBER coming back (token-verified by the owner's UI, never claimed by the peer) keeps the
         mid it had, so its presence, its leases and every "changed by" the host remembers still point at
         the same person. Only an id the host itself minted this session, and only when free. */
      const again = (typeof i.mid === 'string' && /^m\d{1,6}$/.test(i.mid) && !peers[i.mid] && +i.mid.slice(1) <= nextMid) ? i.mid : null;
      const mid = again || ('m' + (++nextMid));
      peers[mid] = ep;
      host.join(mid, i);
      if (typeof i.rid === 'string' && typeof i.tok === 'string') grants[mid] = { rid: i.rid, tok: i.tok, hub: typeof i.hub === 'string' ? i.hub : undefined };
      else delete grants[mid];
      ep.onmessage = function (ch, msg) { S.onMessage(ch, msg, mid); };
      ep.onclose = function () { };
      return mid;
    };
    /* The owner's half of a role change: the table AND the person. One call, so a panel cannot do the
       first and forget the second — which is exactly what shipped (queue 921 S3 review). */
    S.midTop = function () { return nextMid; };
    S.setPeerRole = function (mid, role) {
      if (!isOwner || !host.members[mid]) return false;
      host.setRole(mid, role);
      askGone(mid);                    // #967 B5: his own role change is the answer to an ask still on screen
      const now_ = host.members[mid].role;
      sendTo(mid, { t: 'role', role: now_ });
      /* S7: what the settings say depends on the role — an Editor gets the invite when he allows it, and
         loses it the moment he is not one. */
      sendSettings(mid);
      return now_ === role;
    };
    /* ═══ S7 · THE ROOM'S SWITCHES (§16.1, §20 `settings`) ════════════════════════════════════════
       The owner's UI keeps them (the host record); the session is only the wire. Each member is told what
       applies to IT: the link travels only to an Editor, and only while "Editors can invite others" is on
       — §20's broadcast of one `s` to everybody would have handed the room's key to every Viewer. */
    S.roomSettings = isOwner ? { roExport: true, editorsInvite: false, max: LIM.PEOPLE_DEFAULT } : null;
    function settingsFor(mid) {
      const rs = S.roomSettings || {};
      const m = host && host.members[mid];
      const out = { roExport: rs.roExport !== false, editorsInvite: rs.editorsInvite === true, max: rs.max || LIM.PEOPLE_DEFAULT };
      if (host && host.ownerSelf && host.ownerSelf.name) out.owner = host.ownerSelf.name;
      /* …with what the link does (S7 review): an Editor's panel promised "the owner still says yes to each new
         person" while the owner's link let people straight in. */
      if (out.editorsInvite && m && m.role === 'editor' && typeof rs.link === 'string') { out.link = rs.link; out.ask = rs.ask !== false; out.linkRole = rs.linkRole || 'editor'; }
      return out;
    }
    function sendSettings(mid) { if (isOwner && host && host.members[mid]) sendTo(mid, { t: 'settings', s: settingsFor(mid) }); }
    S.setRoomSettings = function (rs) {
      if (!isOwner || !rs || typeof rs !== 'object') return false;
      S.roomSettings = { roExport: rs.roExport !== false, editorsInvite: rs.editorsInvite === true, max: rs.max || LIM.PEOPLE_DEFAULT, link: typeof rs.link === 'string' ? rs.link : null,
        ask: rs.ask !== false, linkRole: (rs.linkRole === 'viewer' || rs.linkRole === 'commenter') ? rs.linkRole : 'editor' };
      Object.keys(peers).forEach(sendSettings);
      return true;
    };
    S._settingsFor = settingsFor;
    S.dropPeer = function (mid) {
      host.part(mid); delete peers[mid]; delete grants[mid]; delete catchBudget[mid];
      askGone(mid);
      if (C.media && C.media.forget) C.media.forget(S, mid);     // S8: nothing keyed by a member outlives it
    };
    S.peerIds = function () { return Object.keys(peers); };

    /* ── the seams §15's media module reaches the wire through (S4) ───────────────────────────────
     * They exist so `collab-media.js` never has to know whether it is running on the owner or on a
     * guest: it names a peer and sends. On a guest the name is ignored, because a guest has exactly
     * one peer — and that asymmetry belongs HERE, beside the endpoints, rather than as an `isOwner`
     * branch at every call site in the other file. */
    S.sendMsg = function (mid, msg) { return isOwner ? sendTo(mid, msg) : sendToHost(msg); };
    S.sendBulk = function (mid, buf) {
      const ep = isOwner ? peers[mid] : link;
      if (!ep || !ep.open) return false;
      return ep.send('bulk', buf);
    };
    S.endpoint = function (mid) { return isOwner ? peers[mid] : link; };

    S.stop = function (why) {
      clearFlush();
      S.active = false;
      /* S6 review: WHY it stopped, for whoever tidies up after it — a knock still on the owner's screen is
         answered "paused" when he merely opened another project, and "ended" when he stopped sharing. */
      S.stopWhy = why || (isOwner ? 'ended' : 'left');
      /* §12.4: the parts of anything half-arrived are left on disk on purpose — a rejoin to the same
         room resumes from them (§15.7). What is collected is the abandoned ones, and only once the
         session that could still have wanted them is over. */
      if (C.media) { try { C.media.detach(S); } catch (e) {} }
      if (isOwner) broadcast({ t: 'bye', why: why || 'ended' }, null);
      else sendToHost({ t: 'bye', why: why || 'left' });
      if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
      Object.keys(peers).forEach(function (m) { if (peers[m]) peers[m].close(); delete peers[m]; });
      if (link) { link.close(); link = null; }
    };

    /* Read-only windows into the state, for the suite and for S3's banner. */
    S._pending = function () { return Object.assign(Object.create(null), pending); };
    S._held = function () { return Object.keys(held); };
    S._deferred = function () { return Object.keys(deferred); };
    S._outstanding = function () { return outstanding.map(function (e) { return { cid: e.cid, n: e.ops.length, sent: e.sent }; }); };
    S._release = release;
    S._pushLocal = pushLocal;
    S._forced = function () { return forced.length; };
    S._onClash = onClash;   // 1176 leftover suite seam: what a clash says, without staging one through a host

    /* ═══ S7 · WRITING BASE BACK INTO LIVE (§16.3, §7.2, §17.2) ══════════════════════════════════
       Live changed in ways the room will not take (a role, a lease), so live goes back to base on exactly
       those paths. The ops that do it are the diff FROM live TO base, filtered to the paths that were
       refused — not a hand-built inverse per op kind. That matters for the one case the old version got
       wrong: a refused DELETE. `s ['L', id]` cannot put back a layer live no longer has (apply answers
       'gone'), so an owner whose delete of a leased layer was refused lost the layer on his own screen while
       base kept it, and the next diff sent the delete again, and again. The reverse diff says `li` with the
       anchor base really has. A refused reorder puts the whole stack back to base's order, because two
       LIS walks over the same move need not pick the same layers to move. */
    function revKey(op) {
      if (op.o === 'li' || op.o === 'lr' || op.o === 'mv') return 'L*';
      if (op.o === 'am') return 'A:' + P.key(op.p.slice(0, -1));
      if (op.o === 'ai') return P.key(op.p.concat(op.k));
      return P.key(op.p);
    }
    function revertToBase(bad) {
      if (!bad || !bad.length) return 0;
      const want = Object.create(null);
      for (let i = 0; i < bad.length; i++) want[revKey(bad[i])] = 1;
      const sum = { wasSelected: A.selected ? A.selected() : null, paths: [], layerIds: Object.create(null), removed: [], inserted: [], structural: false, projectKeys: Object.create(null) };
      const back = D.diffDoc(view(), S.base);
      let n = 0;
      for (let i = 0; i < back.ops.length; i++) {
        const op = back.ops[i];
        if (!want[revKey(op)]) continue;
        applyLive(op, sum);
        n++;
      }
      if (want['L*'] && Array.isArray(S.base.layers)) {
        if (!offProject()) D.applyOrder(doc(), { p: null, f: 'id', k: S.base.layers.map(function (l) { return l && l.id; }) });
        sum.structural = true;
      }
      keepIds = null;
      if (A.afterApply) A.afterApply(sum);
      S.stats.reverted = (S.stats.reverted || 0) + n;
      return n;
    }
    S._revertToBase = revertToBase;
    /* ⚠️ SAID EVERY TIME A CHANGE IS PUT BACK, NOT ONCE PER FOUR SECONDS (S7 review). A Viewer who flipped a
       clip and then flipped it the other way two seconds later watched the second one snap back with no
       word: the first toast had gone and the throttle swallowed the second. The toast now outlives the
       throttle, so there is a message on screen for every change that is put back — and a drag that is
       refused every tick still re-shows one toast rather than stacking them. */
    function refusedOnce() {
      const t = now();
      if (t - refusedAt < 1500) return;
      refusedAt = t;
      toast(S.role === 'viewer' ? 'View only. Ask ' + ownerWord() + ' for edit access' : 'You can comment here. Ask ' + ownerWord() + ' for edit access to change the project', 3000);
    }
    function ownerWord() { return (S.hostName && typeof S.hostName === 'string') ? S.hostName : 'the owner'; }

    /* §7.2: an owner op the host refuses (a lease) is put back to the host's value and named, rather
       than left sitting at a number only this device believes in. */
    function refuseLocal(rej, ops) {
      const bad = [];
      for (let i = 0; i < rej.length; i++) { const op = ops[rej[i][0]]; if (op) bad.push(op); }
      revertToBase(bad);
      /* queue 1002 review F4: only a LEASE refusal names somebody. A change the host could not apply (a rolled-back tx,
         a limit) had no holder, and holderSaid's fallback blamed "Someone else" who did not exist. */
      if (rej.some(function (x) { return x[1] === 'lease'; })) leaseToast(rej, ops, 'this');
      else toast('That change could not be made, so it was put back');
    }
    /* §17.2's words, and for a refused DELETE its one action: "Sam is editing 'Logo' — it wasn't deleted
       [Delete anyway]". The whole toast is the button (FM.toast's onTap), so it can be pressed on a phone
       without a third control. */
    function leaseToast(rej, ops, what) {
      const who = holderSaid(rej, ops);
      const r = (rej || []).filter(function (x) { return x[1] === 'lease'; });
      let del = null;
      for (let i = 0; i < r.length; i++) { const op = ops && ops[r[i][0]]; if (op && op.o === 'lr') { del = op.id; break; } }
      if (del && A.toastAction) {
        const L = D.valueAt(S.base, ['L', del]);
        const nm = (L && typeof L.name === 'string' && L.name) ? '“' + L.name.slice(0, 40) + '”' : 'that layer';
        try { A.toastAction(who + ' is editing ' + nm + '. It wasn’t deleted. Tap to delete anyway', function () { S.forceDelete(del); }); } catch (e) {}
        return;
      }
      toast(who + ' is editing ' + (what || 'this'));
    }
    /* Delete-anyway (§17.2): the layer goes through the app's own delete (its undo step, its playback
       teardown, its selection repair), and the diff that carries it marks it `f:1` — see pushLocal. */
    S.forceDelete = function (id) {
      if (typeof id !== 'string') return false;
      forceIds[id] = 1;
      if (A.deleteLayer) { try { A.deleteLayer(id); } catch (e) {} }
      pushLocal('hot');
      return true;
    };
    S._forceIds = function () { return Object.keys(forceIds); };
    /* §22's "Sam is editing this" (S5 review). Before S5 nothing granted a lease, so "Someone else" was
       all a refusal could say; presence now knows who holds every layer, so the toast names them. The
       first refused op's layer is the one asked about; a name nobody knows stays "Someone else". */
    function holderSaid(rej, ops) {
      const r = (rej || []).filter(function (x) { return x[1] === 'lease'; })[0];
      const op = r && ops ? ops[r[0]] : null;
      const lid = op ? layerIdOf(op) : null;
      let name = null;
      if (lid && C.presence && C.presence.holderName) { try { name = C.presence.holderName(lid); } catch (e) { name = null; } }
      return name || 'Someone else';
    }

    return S;
  }

  C.Session = Session;
  Session.ownCorrections = ownCorrections;   // §8.5's correction rule, shared with the S1 fuzz's guest model
  C._viewOfProject = viewOfProject;
  C.DENY = DENY;

  /* ── S6 helpers for the three doors below ─────────────────────────────────────────────────────── */
  const CTRL_ = /[\u0000-\u001f\u007f-\u009f]/g;
  function cleanStr(s, n) { return typeof s === 'string' ? s.replace(CTRL_, '').trim().slice(0, n) : ''; }
  function meOf(o) { return { name: o.name, color: o.color, mk: o.mk, dev: o.dev, app: o.app }; }
  function joinHello(o) {
    const m = { t: 'hello', role: o.role || 'editor', name: o.name, color: o.color, have: { epoch: null, seq: 0 }, proto: C.PROTO, schema: C.SCHEMA_REV, rl: 1 };
    if (typeof o.mk === 'string') m.mk = o.mk;
    if (o.dev === 'phone' || o.dev === 'pc') m.dev = o.dev;
    if (typeof o.app === 'string') m.app = o.app;
    return m;
  }
  /* The same comparison the owner makes, turned round: an owner who is NEWER means this device is the
     older one. */
  function guestGate(w) {
    const g = C.signal && C.signal.schemaGate ? C.signal.schemaGate(w) : null;
    return g === 'host-older' ? 'guest-older' : g === 'guest-older' ? 'host-older' : null;
  }

  /* ═══ ARM, JOIN AND LEAVE (§12.1, §12.2, §12.3) ═══════════════════════════════════════════════
   *
   * These are the three things the Share panel and the Join sheet will call in S3. They are here, in
   * product code, rather than in the test rig, because the alternative is that the suite's join flow
   * and the UI's join flow are two different pieces of code and only one of them is ever tested —
   * which is how the same-device refusal ends up proved against a mock.
   *
   * What is deliberately NOT here: the Labs check, the profile prompt, the storage-room dialog, the
   * knock and every piece of signalling. All of those are S3 and every one of them is a UI decision;
   * `share()` and `join()` take a Link that somebody else has already opened.
   */

  /* §7.3 / §12.1 step 4: make base a fixed point of the sanitiser BEFORE anybody can join it. After
     this the guests' own defensive sanitise changes nothing and the hashes agree; without it every
     device disagrees forever about a document nobody can see a difference in. */
  function tidyOnArm(A, inv, base) {
    const out = { ops: [], recs: [] };
    const ls = base.layers || [];
    for (let i = 0; i < ls.length; i++) {
      if (!ls[i] || !ls[i].id) continue;
      const c = clone(ls[i]);
      inv.layer(c);
      D.diffNode(['L', ls[i].id], ls[i], c, out);
    }
    if (base.project) {
      const pc = clone(base.project);
      inv.project(pc);
      D.diffNode(['P'], base.project, pc, out);
    }
    /* ⚠️ A COMMENT LIST IS A SET BEFORE ANYBODY CAN JOIN (hunt/fz-seeds, FZ3 of hunt/fuzz-seeds). A comment's id, and a
       reply's inside its comment, is its KEY on the wire (`#i:<id>`), so a list that holds one id twice has two elements
       no op can tell apart: after one new comment the host filed it as ['cdup','cnew','cdup'] and a guest as
       ['cnew','cdup','cdup'], with nothing left to send — only §11.4's hash could ever notice (measured at model level on
       v17.34). Real clients cannot make such a list (ids come from `rid`/`uid`); a hand-edited or buggy-build file can,
       and storage.js never looks at project.comments. The host already de-duplicates a guest's FIRST list and the replies
       inside a comment it is sent (collab-host.js stampList, sanitizeComment) — this is the one door it did not cover: the
       owner's own document as it is armed. The FIRST of a repeated id stays, in place; the later ones go (an element
       nobody could address by id — not edit, resolve or delete — is not a comment anybody can keep), written as one
       ordinary `s P/comments` applied to base AND the open document, like every other tidy here. A list with no repeat
       writes nothing. */
    const cm = base.project && base.project.comments;
    if (Array.isArray(cm)) {
      const seenC = Object.create(null), want = [];
      let changed = false;
      for (let i = 0; i < cm.length; i++) {
        const c = cm[i];
        if (!c || typeof c !== 'object' || typeof c.id !== 'string') { want.push(c); continue; }
        if (seenC[c.id]) { changed = true; continue; }
        seenC[c.id] = true;
        if (!Array.isArray(c.replies)) { want.push(c); continue; }
        const seenR = Object.create(null), rr = [];
        let cut = false;
        for (let j = 0; j < c.replies.length; j++) {
          const r = c.replies[j];
          if (r && typeof r === 'object' && typeof r.id === 'string') {
            if (seenR[r.id]) { cut = true; continue; }
            seenR[r.id] = true;
          }
          rr.push(r);
        }
        if (!cut) { want.push(c); continue; }
        changed = true;
        const cc = clone(c);
        cc.replies = clone(rr);
        want.push(cc);
      }
      if (changed) {
        out.ops.push({ o: 's', p: ['P', 'comments'], v: clone(want) });
        out.recs.push({ p: ['P', 'comments'], o: 's', b: clone(cm) });
      }
    }
    const cl = clone(base.layers || []);
    if (inv.layers) inv.layers(cl);
    for (let i = 0; i < cl.length; i++) {
      const want = cl[i];
      const j = P.indexOfKey(base.layers || [], 'id', want.id);
      if (j < 0) continue;
      if (!eq((base.layers[j] || {}).parent, want.parent)) {
        out.ops.push({ o: 's', p: ['L', want.id, 'parent'], v: clone(want.parent) });
        out.recs.push({ p: ['L', want.id, 'parent'], o: 's', b: clone(base.layers[j].parent) });
      }
    }
    for (let i = 0; i < out.ops.length; i++) {
      D.apply(base, out.ops[i]);
      D.apply(A.doc(), out.ops[i], { live: true });
    }
    return out.ops.length;
  }

  /* The highest `m<n>` any comment or reply in a document was stamped with — a new session mints past it, so
     no newcomer is ever handed somebody else's comments by number (S7 review). */
  function midsUsed(doc) {
    let top = 0;
    const see = function (by) {
      const m = by && typeof by.mid === 'string' ? /^m(\d{1,6})$/.exec(by.mid) : null;
      if (m) top = Math.max(top, +m[1]);
    };
    const l = doc && doc.project && Array.isArray(doc.project.comments) ? doc.project.comments : [];
    for (let i = 0; i < l.length; i++) {
      if (!l[i] || typeof l[i] !== 'object') continue;
      see(l[i].by);
      if (Array.isArray(l[i].replies)) for (let j = 0; j < l[i].replies.length; j++) see(l[i].replies[j] && l[i].replies[j].by);
    }
    /* queue 987: a note names its author by mid too — a newcomer handed Sam's old number would not inherit anything
       (a note's author is only a label), but two people under one mid is the muddle this floor exists to prevent. */
    const n = doc && doc.project && Array.isArray(doc.project.notes) ? doc.project.notes : [];
    for (let i = 0; i < n.length; i++) if (n[i] && typeof n[i] === 'object') see(n[i].by);
    return top;
  }

  C.share = function (opts) {
    const o = opts || {};
    const A = o.adapter || C.bridge;
    const inv = o.invariants || A.invariants();
    if (A.normalizeDerived) A.normalizeDerived();
    const v = A.view();
    const base = clone({ project: v.project, layers: v.layers });
    const tidied = tidyOnArm(A, inv, base);
    const host = C.Host({ base: base, invariants: inv, ownerInfo: o.ownerInfo, now: o.now, rand: o.rand });
    const S = Session({ adapter: A, role: 'owner', mid: 'o', host: host, now: o.now, rand: o.rand, midFloor: Math.max(+o.midFloor || 0, midsUsed(base)) });
    S.tidied = tidied;
    S.pid = (FM.storage && FM.storage.openProjectId) ? FM.storage.openProjectId() : null;   // bughunt8 #2b: the project THIS tab is sharing, not the one another tab opened last
    /* §15: the owner serves media AND receives it (a guest adding a clip), so the controller is the
       same one on both sides. The room id keys the resume parts; before S6 mints one, the project is
       as unique and as stable. */
    if (C.media) C.media.install(S, { sid: o.sid || S.pid });
    /* "Tidy-up for sharing" is an ordinary owner step, committed BEFORE the pre-session stack is read
       so that undoing past the session start can undo it too — it is a change to his document and he
       did not ask for it. Safe to commit with no session attached yet: the ops went to base and live
       together, so there is nothing for a diff to find. */
    if (tidied && FM.history && FM.history.commit) FM.history.commit();
    /* §10.4: only he edited before the session, so his pre-session undo steps are exactly the snapshot
       stack, and attribution for them is exact. */
    if (FM.history && FM.history._snapshotsUpTo) S.seedPreSession(FM.history._snapshotsUpTo(), FM.history._metasUpTo ? FM.history._metasUpTo() : null);
    C.attach(S, o);
    return S;
  };

  /* §12.2 check 3, the half that protects HIS data: a document whose layer ids are already on this
     device is the same document, and writing a second copy of it would give this device two projects
     with the same layer ids — which is how media gets released out from under a project that is still
     using it. The caller decides what to do; the default is to refuse and say which project. */
  /* `spares` (#1233): what FM.storage.spareDocs() found, the newest text of a project whose document the small store refused. The open project's newest is on this screen. */
  C.sameDeviceCopy = function (D_, exceptPid, spares) {
    const here = FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null;
    const ids = Object.create(null);
    const ls = (D_ && D_.layers) || [];
    for (let i = 0; i < ls.length; i++) if (ls[i] && ls[i].id) ids[ls[i].id] = 1;
    const list = (FM.projects && FM.projects.list()) || [];
    for (let i = 0; i < list.length; i++) {
      const pid = list[i].id;
      if (pid === exceptPid) continue;
      let doc = null;
      try { doc = JSON.parse(localStorage.getItem('fm.proj.' + pid) || 'null'); } catch (e) { doc = null; }
      const sp = ((spares && spares.docs) || []).filter(function (d) { return d.id === pid; })[0];
      const dl = ((doc && doc.layers) || []).concat((sp && sp.doc.layers) || [], (pid === here && FM.scene && FM.scene.layers) || []);
      for (let j = 0; j < dl.length; j++) {
        if (dl[j] && ids[dl[j].id]) return { pid: pid, linked: !!list[i].collab, name: list[i].name };
      }
    }
    return null;
  };

  /* Returns a promise for {gpid, session}, or rejects with {why}. `onConflict`:
       'refuse'  (default) — stop and say which project already holds these layers
       'replace'           — remove that copy and take the live one (§12.2's "Replace it")
       'keepFirst'         — detach that copy into his own project first, then join (§12.2's "Keep it") */
  C.join = function (opts) {
    const o = opts || {};
    const ep = o.link;
    if (!ep) return Promise.reject({ why: 'no-link' });
    const A = o.adapter || C.bridge;
    return new Promise(function (resolve, reject) {
      let welcome = null, settled = false;
      const early = [];
      /* §19.3's knock card is what this is waiting on, so the deadline comes from the knock rather than
         from a second number that could drift away from it (queue 921 S3 review). */
      const timer = setTimeout(function () { if (!settled) { settled = true; reject({ why: 'timeout' }); } },
        o.timeoutMs || (C.LIMITS && C.LIMITS.JOIN_WAIT) || 140000);
      /* ⚠️ A LINK THAT DIES WHILE WE WAIT IS SAID AT ONCE (S6 review). Only `onmessage` was listened to, so a
         phone that locked, or Wi-Fi that dropped, during the up-to-two-minute knock left the sheet on
         "Waiting…" for the whole JOIN_WAIT — and then it blamed the owner for not answering. */
      ep.onclose = function () { if (!settled) { settled = true; clearTimeout(timer); reject({ why: 'closed' }); } };
      ep.onmessage = function (ch, msg) {
        if (ch !== 'ctl' || !msg) return;
        if (msg.t === 'welcome') {
          /* §14.7 from THIS side too (S6): an owner on a build before S6 never gates a hello, so the
             joiner is the only one that can notice the two devices run different document rules. */
          const g = guestGate(msg);
          if (g) { if (!settled) { settled = true; clearTimeout(timer); reject({ why: g, app: cleanStr(msg.app, 16) }); } return; }
          welcome = msg;
          return;
        }
        /* `refused` is S3's word for a knock the owner turned down; `deny` is §20's, and what the relay
           path sends — declined, full, removed, ended, and the two version refusals, each with its own
           sentence on the joining device (§22). */
        if (msg.t === 'refused' || msg.t === 'deny') {
          if (!settled) { settled = true; clearTimeout(timer); reject({ why: cleanStr(msg.why, 16) || 'refused', app: cleanStr(msg.app, 16) }); }
          return;
        }
        if (msg.t === 'snap') { finish(msg); return; }
        /* ⚠️ EVERYTHING ELSE IS KEPT, NOT DROPPED (queue 921). The host puts a joiner in its broadcast
           set the moment its `hello` arrives, so every batch it sequences from then on is addressed
           here — and this handler stays bound through the whole async tail below: sameDeviceCopy, a
           possible remove/detachLinked, createLinked, and an AWAITED `projects.open()` that loads
           media out of IndexedDB. Those batches used to fall off the end of this function. Nothing
           noticed, because the session then started at `S.bs = snap.seq` and `onBatch` assigned the
           next seq blind: the guest simply edited a document missing several seconds of the owner's
           work. `reopen()` re-says hello after setLink and so heals itself; join never did. */
        early.push({ ch: ch, msg: msg });
      };
      ep.send('ctl', joinHello(o));

      function finish(snap) {
        if (settled) return;
        settled = true; clearTimeout(timer);
        Promise.resolve().then(function () {
          /* #1296: the copy is cleaned here too, before anything is made of it: an empty entry among its layers was saved with the copy, which
             then never opened, and a card that cannot be opened was all the join left behind. */
          snap = Object.assign({}, snap, { D: cleanRoomDoc(snap.D) });
          if (!snap.D) return Promise.reject({ why: 'failed' });
          return FM.storage && FM.storage.spareDocs ? FM.storage.spareDocs(null).catch(function () { return null; }) : { docs: [], all: true };   // #1233
        }).then(function (spares) {
          const clash = C.sameDeviceCopy(snap.D, null, spares);
          /* #1233: …and while the newest text of some project here is not known (the big store did not answer, or another window is still putting one away), that may be the very project he is
             joining: no second one is made beside it. Asked again, it is known. 'here-busy': this device's own reason, with its own sentence ('busy' is one an owner may give) */
          if (!(spares && spares.all) && (!clash || o.onConflict === 'replace' || o.onConflict === 'keepFirst')) return Promise.reject({ why: 'here-busy' });
          if (!clash) return null;
          if (o.onConflict === 'replace') return FM.projects.remove(clash.pid).then(function (r) { return r === false ? Promise.reject({ why: 'here-busy' }) : null; });   // #1233: false = another window has it open
          if (o.onConflict === 'keepFirst') return FM.projects.detachLinked(clash.pid).then(function (nid) {
            /* The detached copy carries NEW layer ids, so it no longer collides — but the linked copy
               it came from is gone, and any OTHER project might still hold them. Check again rather
               than assume; this is the path that runs when he says "keep my old one". */
            return C.sameDeviceCopy(snap.D, null, spares) ? Promise.reject({ why: 'same-device', pid: clash.pid }) : null;
          });
          return Promise.reject({ why: 'same-device', pid: clash.pid, linked: clash.linked, name: clash.name });
        }).then(function () {
          if (o.cancelled && o.cancelled()) return Promise.reject({ why: 'cancelled' });
          /* S6: what this device needs to find the room again on its own — the invite's sid/sk or the
             room code it joined with, and the member token the owner granted (`welcome.tok`, filed under
             `welcome.rid`). A connection-code join has neither rendezvous, so it keeps neither. */
          const gpid = FM.projects.createLinked({
            sid: o.sid, sk: o.sk, code: o.code || null,
            hostName: cleanStr((welcome && welcome.hostName) || o.hostName, 32), hostColor: o.hostColor,
            mid: welcome && welcome.mid, role: (welcome && welcome.role) || o.role || 'editor',
            rid: welcome && typeof welcome.rid === 'string' ? welcome.rid.slice(0, 32) : null,
            tok: welcome && typeof welcome.tok === 'string' ? welcome.tok.slice(0, 64) : null,
            hub: welcome && typeof welcome.hub === 'string' ? welcome.hub.slice(0, 32) : null,
            epoch: snap.epoch, seq: snap.seq, name: o.name
          }, snap.D);
          if (!gpid) return Promise.reject({ why: 'no-room' });
          /* bughunt8 #2b: the project THIS tab has open, not the shared fm.currentProject another tab may have moved. */
          const tabPid = function () { return FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null; };
          const previous = tabPid();
          return FM.projects.open(gpid).then(function (opened) {
            /* queue 690: false = storage is full, his open project is not saved, and he chose to stay in it. The
               session must not attach: it would apply the room's edits into HIS project. Take back the copy just
               made (nothing of his is in it) and say what is true — there is no room. */
            const cancelled = o.cancelled && o.cancelled();
            /* A cancel that landed while open() was loading the copy: put him back on the project he was in, then take
               the copy away. `confirmed`, because what is being left is the copy being thrown away — a full store must
               not ask him about it (Stay would leave him in the copy, and the remove below would land him anywhere).
               What comes back is his project as it was last saved (open() saved it first); its undo history, playhead
               and selection went with the switch to the copy. */
            if (opened === false || cancelled) {
              const back = cancelled && tabPid() === gpid ? FM.projects.open(previous, { confirmed: true }) : null;
              return Promise.resolve(back).catch(function () {}).then(function () { return FM.projects.remove(gpid); }).catch(function () {}).then(function () { return Promise.reject({ why: cancelled ? 'cancelled' : 'no-room' }); });
            }
            const S = Session({
              adapter: A, role: (welcome && welcome.role) || o.role || 'editor',
              mid: (welcome && welcome.mid) || 'g',
              base: clone({ project: snap.D.project, layers: snap.D.layers }),   // #1296: the cleaned copy (finish, above), as the open one is: base holds no value the screen refused
              epoch: snap.epoch, now: o.now, rand: o.rand
            });
            S.bs = snap.seq;
            S.gpid = gpid;
            S.pid = gpid;                 // what pushLocal checks the open project against
            S.sid = o.sid || gpid;
            S.me = meOf(o);
            if (C.media) C.media.install(S, { sid: S.sid });   // §15: request media once the copy exists
            S.setLink(ep);
            C.attach(S, o);
            /* …and now replay what arrived while this was being built, in order. A batch the snapshot
               already contains is dropped by seq rather than applied twice (queue 921). */
            for (let i = 0; i < early.length; i++) {
              const m = early[i];
              if (m.msg.t === 'b' && m.msg.seq != null && m.msg.seq <= snap.seq) continue;
              try { S.onMessage(m.ch, m.msg, null); } catch (e) { C.lastError = e; }
            }
            early.length = 0;
            /* 1194 (hunt LOW #9): A LINK THAT CLOSED DURING THE COPY SETUP IS SAID HERE. It closed inside the async tail above
               (sameDeviceCopy, createLinked, the awaited projects.open), before setLink bound its onclose, so nothing heard it:
               S.online stayed true, liveTick skips a closed link, and the banner read 'Live' over a copy that never changed
               again (a Viewer or Commenter until a reload). This link delivered the snap, so false here can only mean it closed
               since, never 'still connecting'. The check is here and not in setLink, because setLink is also handed links that
               open LATER (it binds their onopen: a LoopLink's heal, and the suite's own rigs), where false means 'not yet', not
               'gone'. Down the same markOffline -> A.onOffline path a close after the join takes (the banner, the reconnect). */
            if (ep.open === false && S.active) S.setOnline(false);
            resolve({ gpid: gpid, session: S });
          });
        }).catch(function (e) { reject(e && e.why ? e : { why: 'failed', err: String(e) }); });
      }
    });
  };

  /* §12.3. `keep` is the recommended answer and the default: his copy becomes his, with new layer ids
     so a later rejoin cannot collide with it. */
  let leaving = 0;
  /* A Leave is still copying the project into his own (collab-ui.js resumeOpen must not start a second copy). */
  C.leaving = function () { return leaving > 0; };
  C.leave = function (opts) {
    const o = opts || {};
    const s = C.session;
    if (!s) return Promise.resolve(null);
    /* ⚠️ THE OWNER'S DOOR IS end(), NOT THIS ONE (queue 921). An owner Session never carries `gpid` —
       `share()` sets `pid` — so `s.gpid || currentId()` resolved to HIS OWN, REAL project: the default
       `keep` duplicated it with a new project id and new layer ids and deleted the original (undo
       stack reset, media re-keyed), and `keep:false` simply removed it. One Leave button wired to the
       wrong session, or one crossed pair of buttons, is all that would take — so the refusal lives
       here rather than in the panel that will call it. */
    if (s.isOwner) { C.end(); return Promise.resolve(null); }
    /* bughunt8 #2b: with no gpid on the session, the copy THIS tab has open, not the shared pointer: with another tab on a shared copy
       of its own, Leave here marked THAT copy left and deleted (or detached) it, and the copy left here stayed linked. */
    const gpid = s.gpid || (FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null);
    /* …and the destructive branch may only ever run on a copy THIS DEVICE made as a guest. A project
       whose card carries no `collab` record is not a linked copy, whatever the session believes. */
    const card = ((FM.projects && FM.projects.list()) || []).filter(function (p) { return p.id === gpid; })[0];
    if (!card || !card.collab) { s.stop('left'); C.detach(); return Promise.resolve(null); }
    /* #1091 (decided: make “Viewer: can only watch” TRUE): a watch-only copy — a Viewer's or Commenter's while the owner
       has exporting off — is never kept, whatever the caller asked for. Read now, while the session still says what it
       is; the room's sid too, for the parts the delete collects (C.dropCopy). */
    const watchOnly = !!(C.watchOnly && C.watchOnly(gpid));
    const roomSid = (s._media && s._media.sid) || s.sid || (card.collab && card.collab.sid) || null;
    /* ⚠️ S8 review: THE CARD IS MARKED LEFT FIRST, AND A WAITING APP UPDATE WAITS FOR THE COPY. `C.detach` runs a
       deferred service-worker reload synchronously, so an update that had landed during the session reloaded
       the page before `detachLinked` had copied a byte — and the linked card, untouched, reconnected on the
       next open (the owner still accepts its token): he was back in the room he had just left, sending his
       edits into Ezra's project. A failed copy (a full phone) did the same without any update. Marked `ended`
       before anything else, a copy that never finishes becoming his is still never dialled again, and the
       reload runs once the copy has settled either way. */
    try { if (FM.projects.patchCollab) FM.projects.patchCollab(gpid, { ended: 'left' }); } catch (e) {}
    leaving++;
    s.stop('left');
    C.detach({ holdReload: true });
    const settled = function (v) { leaving = Math.max(0, leaving - 1); C.runPendingReload(); return v; };
    const job = (o.keep === false || watchOnly) ? C.dropCopy(gpid, roomSid) : FM.projects.detachLinked(gpid);
    return Promise.resolve(job).then(settled, function (e) { settled(); throw e; });
  };
  /* #1091: A COPY THAT IS DELETED TAKES ITS ROOM'S LEFTOVERS WITH IT. projects.remove takes the doc, its clips, its base
     and its save points; the 4 MiB parts of a clip that never finished arriving stayed — §12.4 keeps a room's own parts
     as somebody's resume point, and a deleted copy is nobody's. The open copy is flushed first, so a layer added in the
     last 600 ms is in the doc remove reads, and its clip goes with the rest. Resolves null. */
  C.dropCopy = function (gpid, sid) {
    /* bughunt8 #2: "the open copy" is the one THIS tab has open (FM.storage.openProjectId), not the shared fm.currentProject a second
       tab moves; asked of that pointer, a Leave with another tab on a project of its own skipped the flush and kept a clip added in
       the last 600 ms on the device. */
    if (FM.storage && FM.storage.openProjectId && FM.storage.openProjectId() === gpid && FM.storage.flushSync) {
      try { FM.storage.flushSync(); } catch (e) {}
    }
    return Promise.resolve(FM.projects.remove(gpid)).then(function () {
      if (!sid || !C.media || !C.media.gcParts) return null;
      return Promise.resolve(C.media.gcParts({ sid: sid, force: true })).then(function () { return null; }, function () { return null; });
    });
  };

  /* §12.4's guest reload recovery, and the only piece of §12.2 that runs when nothing was clicked: the
     linked project is already open (the app reopened it like any other), a link has been re-established,
     and the question is what this device still owes the host. The answer is the difference between the
     persisted base and what is on screen — and it is safe to be wrong about, because the host's CAS is
     stateless and idempotent (§13.3): an op that already landed comes back 'noop', not applied twice. */
  C.reopen = function (opts) {
    const o = opts || {};
    const ep = o.link;
    const A = o.adapter || C.bridge;
    const gpid = o.gpid || (FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null);   // bughunt8 #2b: the copy THIS tab has open
    return Promise.resolve(A.readBase ? A.readBase(gpid) : null).then(function (stored) {
      /* ⚠️ #996: THE BASE IS READ ASYNC, AND HE CAN OPEN ANOTHER PROJECT WHILE IT IS. Attaching then put a session for the
         linked copy over whatever was open instead: its snapshot was diffed against THAT project and written into it.
         Still the linked copy, or no session at all (null is already "nothing to reopen" to every caller). */
      /* bughunt8 #2b: still open in THIS tab — asked of the shared pointer, another tab opening a project of its own dropped this
         tab's reconnect to the copy it still has open. */
      if (FM.storage && FM.storage.openProjectId && FM.storage.openProjectId() !== gpid) return null;
      let saved = stored;
      /* S6: a guest that never had two quiet seconds to persist a base (§12.4) still has a linked copy
         and a token, and the reconnect must not strand it. With no base there is nothing to diff
         against, so it asks for a SNAPSHOT (`epoch: null`) and takes the host's document — the one
         case in which work made since the join and never confirmed is not recoverable, and the only
         alternative is never reconnecting at all. Only when the caller asks for it. */
      if ((!saved || !saved.D) && o.fallbackLive) {
        const v = A.view();
        saved = { D: clone({ project: v.project, layers: v.layers }), epoch: null, seq: 0, cid: 0 };
      }
      if (!saved || !saved.D) return null;
      const S = Session({ adapter: A, role: o.role || 'editor', mid: o.mid || 'g', base: clone(saved.D), epoch: saved.epoch, now: o.now, rand: o.rand });
      S.gpid = gpid;
      S.pid = gpid;                         // what pushLocal checks the open project against
      S.bs = saved.seq || 0;
      S.cid = saved.cid || 0;                 // see the note on persist(): the host dedupes by cid
      /* §15.7's resume is what makes a reload cheap: the parts already on disk are keyed by the ROOM
         and the file's fingerprint, so the very first `want` after coming back asks for `from` rather
         than for the whole file again. */
      S.sid = o.sid || saved.sid || gpid;
      if (C.media) C.media.install(S, { sid: S.sid });
      const owed = S.recoverOutbox(saved);
      S.me = meOf(o);
      S.setLink(ep);
      C.attach(S, o);
      ep.send('ctl', S._helloMsg({ name: o.name }));
      /* 1194: the same check as C.join's tail. The dialled link can close while the base is read; its onclose was bound
         only now, so say it, rather than sit on 'Live' over a closed link. */
      if (S.active && ep.open === false) S.setOnline(false);
      return { session: S, owed: owed, gpid: gpid };
    });
  };

  /* bughunt7 #5 (N2): `opts.holdReload` passes C.detach's own hold through — Stop sharing runs the waiting update itself once
     its last save point has landed (collab-ui.js stopSharingNow). Every other caller passes nothing, as before. */
  C.end = function (opts) {
    const s = C.session;
    if (!s) return null;
    s.stop('ended');
    C.detach(opts && opts.holdReload ? { holdReload: true } : undefined);
    return s;
  };

})(window.FM);
