/* FreeMotion — service worker (queue 112).
 *
 * This file was ZERO BYTES. Registration still succeeded, because an empty script is a perfectly valid
 * service worker that does nothing, so the app has been advertising itself as an installable PWA while
 * having no offline story at all. He edits on a phone; a PWA that cannot open on a train is a PWA in
 * name only.
 *
 * THE CONSTRAINT THAT SHAPES EVERYTHING HERE: this app already has an update mechanism, and a careless
 * service worker would break it. index.html's version label is the source of truth, every script is
 * loaded with a `?v=N` cache-buster, and tapping the version chip unregisters the worker and reloads
 * from a brand-new URL. A worker that served a stale index.html would pin someone to an old build with
 * no way back except that chip — worse than no worker. So:
 *
 *   · NAVIGATIONS ARE NETWORK-FIRST. index.html is the one file whose contents change without its URL
 *     changing, so the network always gets first refusal. The cache is the fallback for when there is
 *     no network — which is the entire point of the feature.
 *   · VERSIONED ASSETS ARE CACHE-FIRST, keyed on the FULL url including `?v=`. That query is a promise
 *     that a given URL's bytes never change, so a hit can be served without asking. Bumping the version
 *     changes the URL, which is a miss, which fetches. The update mechanism does the invalidation for
 *     free and there is nothing to keep in sync.
 *   · THERE IS NO PRECACHE LIST. A hand-maintained list of files would be a second copy of what
 *     index.html already says, and it would go stale the moment a `?v=` bumped — the exact class of
 *     two-sources-of-truth bug this codebase keeps getting bitten by. The cache fills as the app loads,
 *     so the second launch is the offline-capable one.
 *     ONE EXCEPTION (#1255): the new look's four font files, FONTS below, which no page may fetch before
 *     the look is on. A fixed set of stamped files, held equal to the look's stylesheets by the suite.
 *
 * Nothing here touches IndexedDB or blob: URLs, so imported media is unaffected — that lives in
 * storage.js and never goes through fetch.
 */
'use strict';

const CACHE = 'freemotion-v1';
/* Where the fallback path leaves its note for the page (queue 306). A cache entry rather than a
 * postMessage: the page boots long after the navigation was answered, so there is no live worker
 * conversation to join, and a message sent to nobody is exactly the kind of thing that would make
 * this warning fail to appear on the one occasion it mattered. */
const STALE_KEY = 'served-stale-shell';
/* bughunt6 #2 — HOW LONG A LAUNCH WAITS FOR THE NETWORK before it opens the offline copy instead. The page fetch had no
 * limit: on one bar, or on Wi-Fi that reaches nothing, the installed app showed a blank screen until the platform gave
 * up (about a minute on iOS), then as long again for the blip retry, with a complete offline copy in the cache.
 * 8 s is the app's own number (FM.latestBuild and fmCanFetchLatest give up there too), and it is generous on purpose:
 * #306 is what a short timer brings back, an older build served on a connection that was only slow. When it runs out the
 * launch takes the ordinary offline path, stale marker and all, so the app still says what it served.
 * self.FM_NAV_TIMEOUT_MS is a seam for tests/tests.js, which runs this file in a stub scope with a few hundred ms.
 * Nothing sets it in a real worker. */
const NAV_BUDGET_MS = (typeof self.FM_NAV_TIMEOUT_MS === 'number' && self.FM_NAV_TIMEOUT_MS > 0) ? self.FM_NAV_TIMEOUT_MS : 8000;

/* #1255 — THE NEW LOOK'S TYPEFACE IS FETCHED WHEN THE WORKER INSTALLS. A rule of the identity he chose (1255-PICKS.md 40):
 * "Self-host both fonts and precache them in sw.js"; his yes to the files, 27 Nov: "Yes to the font".
 * Newsreader (his one typeface for the look, 28 Nov: "just do newsreader", then "a") is four woff2 files in fonts/, declared ONLY by
 * the new look's two generated stylesheets (tools/look/layout/fonts.css), which a page fetches only while New look (preview) is
 * on, so no page ever asks for one with the preview off. A browser fetches a face only when text in it is first drawn: without
 * this, the look switched on with no signal would draw in its fallbacks, and a latin-ext face would stay missing until a name
 * with a character of its range (a ł, an ő) had once been shown online.
 * Each address carries ?v= (the first ten hex of the file's sha256), so these are versioned assets like any other: the asset
 * branch at the bottom answers them from this same cache, and they never go stale. The list is a second copy of the
 * stylesheets' addresses, on purpose, and the suite holds the two equal ('1255 fonts' tests).
 * NEVER FATAL, NEVER LONG: a font that cannot be fetched (no signal, a full disk) is skipped and the install goes on, the asset
 * branch caching it the first time the look asks for it; one already cached is not fetched again; and the install waits for
 * them at most NAV_BUDGET_MS (the app's own 8 s), so a network that never answers cannot hold a new worker back. A copy under
 * fonts/ that this list no longer names is a superseded one and is deleted, as pruneSuperseded does for the page's files: the
 * origin's storage is one budget, shared with his projects' media.
 * KEPT ONLY WITH ITS KEY'S BYTES (#1340), as an effect picture is (#1253 clause 5, picAnswer below): Pages answers every ?v= with the
 * newest bytes, and an edge of its network may answer a new address with the previous release's file for some minutes, so bytes fetched
 * while a release goes up could be stored under a key they are not, and an asset the cache holds is answered from it for good. Bytes
 * that are not their key's still reach the page that asked (the same typeface, another cut of it) and are not stored: the next ask
 * fetches them again. A worker that cannot hash stores what it is given, as for the pictures. The copies already held need no pass over
 * them: the four files have not changed since the release that added them, so no worker can have fetched others. */
const FONTS = [
  'fonts/newsreader-italic-latin-ext.woff2?v=bb24f6648f',
  'fonts/newsreader-italic-latin.woff2?v=5dfcd10d24',
  'fonts/newsreader-latin-ext.woff2?v=45683de03d',
  'fonts/newsreader-latin.woff2?v=6e4f2958c3',
];

async function precacheFonts() {
  const c = await caches.open(CACHE);
  const want = new Set(FONTS.map((f) => new URL(f, self.location.href).href));
  await Promise.all(Array.from(want).map(async (u) => {
    try {
      if (await c.match(u)) return;
      const res = await fetch(u);
      if (res && res.ok) await fontKeep(c, u, new URL(u).searchParams.get('v'), res);
    } catch (_) { /* skipped: the asset branch caches it the first time the look asks for it */ }
  }));
  let keys = [];
  try { keys = await c.keys(); } catch (_) { return; }
  const dir = new URL('fonts/', self.location.href).href;
  await Promise.all(keys.map((r) => (r.url.indexOf(dir) === 0 && !want.has(r.url) ? Promise.resolve(c.delete(r)).catch(() => {}) : null)));
}

/* Stores the font `res` at `at`, unless its bytes are not the ones its key `v` promises (#1340, above). */
async function fontKeep(c, at, v, res) {
  if (!/^[0-9a-f]{10}$/.test(v || '')) return;   // a key of another shape, or none, promises no bytes: the page has the font, the cache keeps nothing under it
  const buf = await res.arrayBuffer();
  if ((await picKeyHolds(v, buf)) === false) return;
  await c.put(at, new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers }));
}

self.addEventListener('install', (e) => {
  // Take over immediately. index.html reloads once on controllerchange (and deliberately skips that on
  // a first install), so waiting would only delay the worker by one launch for no benefit.
  self.skipWaiting();
  // …once the new look's typefaces are in (#1255, above), for at most NAV_BUDGET_MS; nothing here can fail the install.
  e.waitUntil(Promise.race([precacheFonts().catch(() => {}), new Promise((r) => setTimeout(r, NAV_BUDGET_MS))]));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => (k.startsWith('freemotion-') && k !== CACHE ? caches.delete(k) : null)));
    await self.clients.claim();
  })());
});

/* DROP SUPERSEDED COPIES (queue 430). Versioned assets are cached cache-first and keyed on the full
 * URL, which is right — but nothing ever removed the OLD ones, so every release's copy of every changed
 * file stayed forever. On a phone that matters more than disk: the origin's storage is ONE budget shared
 * with IndexedDB, where his imported media lives, and under pressure a browser evicts the whole origin.
 *
 * PRUNED AFTER A GOOD NAVIGATION, not on `activate`: activate only fires when sw.js itself changes
 * byte-wise, which is not most releases, so it would prune rarely and unpredictably.
 *
 * BY PATH, NOT BY PRESENCE — and this is the safety that matters. "Delete anything index.html does not
 * name" would evict assets referenced from CSS (the wordmark is `url('brand-wordmark.png?v=2')`, which
 * appears in no HTML), and offline they would be gone. So: for each versioned URL the live page names,
 * remember its PATH and its `v`. Delete a cached entry only when its path is one of those AND its `v`
 * differs — a superseded copy of a file still in use. Anything whose path the page never mentions is
 * left alone, because this cannot know who needs it.
 * Parsing nothing deletes nothing, so a surprise in the HTML is a no-op rather than a wipe. */
/* bughunt6 #1 — RESOLVED AGAINST THE PAGE, NOT THE ORIGIN. The live app is a GitHub Pages project site: the worker's
 * scope is /FreeMotion/, index.html names its files relatively (`js/app.js?v=490`), and the cache keys are what the page
 * fetched, /FreeMotion/js/app.js?v=490. The names used to be resolved against `self.location.origin`, so `live` held
 * /js/app.js, matched no key, and from v10.69 on nothing but old lessons was ever deleted on his phone. Every check of
 * queue 430 ran at a site root, where the origin and the page's folder are the same place.
 * What that left behind, measured from git (each path?v=N sized as it first shipped): about 170 MB for opening the app
 * once a day since v10.69, 605 MB for opening it after every release, 768 MB as the ceiling since v7.19 (compositor.js
 * alone: 197 versions, 249 MB). The refuter's estimate for his iPhone is 0.2 to 0.4 GB, in the one storage budget his
 * projects' media shares in IndexedDB.
 * THE BASE IS THE NAVIGATION'S OWN URL (`req.url`), the address the browser resolves the page's links against. A
 * redirect never gets here: a navigation is fetched with redirect 'manual', so its answer is not `ok`. Not
 * `registration.scope` or `location.href`: the test stubs carry only `location.origin`. At a site root this resolves
 * every name exactly as before, and a missing base throws inside the try, which parses nothing and deletes nothing.
 * THE BACKLOG GOES IN ONE PASS, BY THE SAME RULE. This walks EVERY key in the cache, not only the ones added since the
 * last load, so the first good navigation under this worker (the reload index.html makes on `controllerchange`, right
 * after it activates) deletes every superseded copy already on the phone. Nothing is added to `activate`: a fetch waits
 * for activation to finish, so a sweep there would hold up that reload, and activate has no page of its own to read.
 * A second pass deletes nothing; a pass the browser cuts short is finished by the next launch. It keeps what it always
 * kept: the version the page names, every path the page does not name (the CSS wordmark, the fx-art thumbnails), this
 * release's lessons and index-fallback. What that rule cannot reach: files index.html stopped naming altogether
 * (js/statusbar.js in 4 versions, js/tts.js in 2, brand-wordmark.png?v=2), about 0.1 MB together. */
async function pruneSuperseded(res, c, pageUrl) {
  let html = '';
  try { html = await res.text(); } catch (_) { return; }
  const live = new Map();                      // path -> the v= this build uses
  const re = /(?:src|href)="([^"]+\?v=[^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const u = new URL(m[1], pageUrl);
      live.set(u.pathname, u.searchParams.get('v'));
    } catch (_) {}
  }
  if (!live.size) return;                      // parsed nothing → touch nothing
  /* THE TUTORIALS (#1082) are named by no HTML: js/tutorials.js fetches each lesson with the app's VERSION LABEL as
     its ?v=, so they are judged against that label instead — a lesson cached by an older release is superseded. */
  const label = (html.match(/>\s*v(\d+\.\d+)\s*<\/span>/) || [])[1] || null;
  /* #1253 clause 5: the key the page fetches the pictures' manifest under, the first ten hex of the manifest's own sha256 written
     as a thirteen-digit number, which tools/fx-pics-stamp.py writes into index.html (meta fm-pics). A page that gives none
     fetches it under the label. This pattern, js/fx-thumbs.js's picManifestKey and the stamp's META all read that one line, and
     the suite holds them to the same key on the index.html that ships: one that missed it would fall back to the label here. */
  const manV = (html.match(/<meta name="fm-pics" content="[^"?]*\?v=(\d{13})">/) || [])[1] || label;
  let reqs;
  try { reqs = await c.keys(); } catch (_) { return; }
  const pics = label ? await picPlan(c, reqs, manV, label, pageUrl) : null;
  await Promise.all(reqs.map((r) => {
    let u;
    try { u = new URL(r.url); } catch (_) { return null; }
    if (!isVersionedAsset(u)) return null;     // index-fallback and the stale marker are not assets
    if (label && /\/tutorials\//.test(u.pathname)) return u.searchParams.get('v') === label ? null : c.delete(r);
    /* THE EFFECT PICTURES (#1253) are named by no HTML either: js/fx-thumbs.js fetches fx-pics/manifest.json under the key
       index.html gives it, and kit.js and each tile file under the key that manifest gives it, so a release keeps every
       picture it did not redraw (#1253 clause 5, picSuperseded below). */
    if (label && /\/fx-pics\//.test(u.pathname)) return picSuperseded(u, r.url, label, manV, pics) ? c.delete(r) : null;
    const want = live.get(u.pathname);
    if (want == null) return null;             // this page never mentions that path — not ours to judge
    return u.searchParams.get('v') === want ? null : c.delete(r);
  }));
}

/* #1253 CLAUSE 5 — EVERY PICTURE A RELEASE DID NOT REDRAW STAYS. The effect pictures were fetched with the build as their ?v=,
 * so each release fetched all ~1.6 MB of them again, and the rule here dropped every copy an older build had fetched. Now
 * js/fx-thumbs.js fetches kit.js and each tile file under its OWN key, the first ten hex of the file's sha256, which
 * fx-pics/manifest.json gives, and the manifest under ITS own key, which index.html gives (meta fm-pics; tools/fx-pics-stamp.py
 * writes both, and the suite fails while one is stale):
 *   · with this release's manifest in the cache (an effects menu has opened since the update), a file's copy stays while its
 *     key is the one that manifest gives it (a file given no key of that shape is fetched under the label, as before), and
 *     goes when it is not: redrawn since, or no longer listed. Once the cache holds EVERY copy that manifest keys, that is all
 *     that stays, and every other manifest goes. Until then (round 4, 11 Dec), the fallback stays too: the newest other manifest
 *     that keys kit.js under a key whose copy the cache holds, with every copy it keys. A redrawn file's older copy is not
 *     deleted while its new one is not held: the refuter's sequence was a release that redrew kit.js, the signal lost right
 *     after its manifest came, a launch with no menu that deleted the old kit.js, and offline then no kit at all, 0 of 290
 *     pictures. It is kept as part of a whole set, because kit.js runs every tile file: offline, picAnswer answers the menu with
 *     that manifest, and the page fetches the old kit.js with the tile files drawn for it, never with this release's. The
 *     storage stays bounded: two sets at most, and the older one goes at the first launch after this release's is all held;
 *   · without it (no menu opened yet, or its fetch failed, or it cannot be read or gives no keys), only the copies fetched
 *     under an older BUILD go, and the copies only a manifest dropped here keys (round 5). Any other keyed copy waits for the
 *     manifest, since most of them are this release's too, and so does the fallback above: offline, the menu is answered with it
 *     and the files it keys (round 3, 11 Dec: a launch of the new release without the menu used to drop the old manifest, and
 *     offline the menu then showed none of the pictures it held). A manifest
 *     from before keys (v18.77's, fetched under its build) is never the fallback, and goes with its copies: this release's page
 *     asks for the files such a manifest names under ITS OWN build, so that set serves it nothing. (On the first update from
 *     v18.77, that worker answers the first launch and its own rule drops them first anyway: offline before the first online
 *     open of a menu, its tiles are live ones.)
 * Before any of it, the first launch of each release checks every keyed copy's bytes once (picSweep, round 5): the worker before
 * this one stored whatever came. Nothing here deletes a file this release fetches. A file the cache does not hold is fetched; one
 * that cannot be had is answered only with a copy of the same set (picAnswer), and with none its effects show their live tiles. */
const PIC_HEX = /^[0-9a-f]{10}$/, PIC_BUILD = /^\d+\.\d+$/;

/* A manifest the cache holds, read as the loader reads it: each copy it has the page fetch, path -> ?v= (kit.js and every tile
   file it lists, under the key it gives, or under `build` where it gives none of that shape), or null where it cannot be read
   or lists no tile file, or gives no keys at all while `needKeys` is set or there is no `build` to fall back on. */
async function picReadManifest(c, href, dir, build, needKeys) {
  try {
    const res = await c.match(href);
    const man = res ? await res.clone().json() : null;
    const files = (man && Array.isArray(man.files) ? man.files : []).map(String).filter((f) => /^tiles-[a-z0-9-]+\.js$/.test(f));
    if (!files.length) return null;
    const v = (man.v && typeof man.v === 'object') ? man.v : null;
    if (!v && (needKeys || !build)) return null;
    const set = new Map();
    ['kit.js'].concat(files).forEach((f) => {
      const k = v && Object.prototype.hasOwnProperty.call(v, f) ? String(v[f]) : '';
      const at = PIC_HEX.test(k) ? k : build;
      if (at) set.set(dir + f, at);
    });
    return set;
  } catch (_) { return null; }                 // unreadable: judged as if it were not held
}

/* What the clean-up keeps of the effect pictures (above): this release's manifest read (`keys`, null where the cache does not
   hold it or cannot read it), whether the cache holds every copy it keys (`whole`), and while it does not, the fallback: the
   newest other manifest that keys kit.js under a key whose copy the cache holds (`keep`, and the copies it keys in `keepSet`),
   with the copies only the manifests dropped here key (`drop`). Any other manifest serves no menu of this release (one cut
   short, one from before keys, one whose kit.js is gone), so none is kept: round 3 kept the newest whatever it was. First, once
   a release, the pass over the keys (picSweep below) deletes each copy whose bytes are not its key's, and those count as gone. */
async function picPlan(c, reqs, manV, label, pageUrl) {
  const plan = { keys: null, whole: false, keep: null, keepSet: null, drop: new Set() };
  let dir;
  try { dir = new URL('fx-pics/', pageUrl).pathname; } catch (_) { return plan; }
  const gone = await picSweep(c, reqs, dir, pageUrl, label);
  const held = new Set(), mans = [];
  reqs.forEach((q) => {
    try {
      const u = new URL(q.url), v = u.searchParams.get('v') || '';
      if (u.pathname.indexOf(dir) !== 0 || gone.has(q.url)) return;
      held.add(u.pathname + '?v=' + v);
      if (u.pathname === dir + 'manifest.json') mans.push({ url: q.url, v: v });
    } catch (_) {}
  });
  const cur = mans.find((m) => m.v === manV);
  if (cur) plan.keys = await picReadManifest(c, cur.url, dir, label, true);
  if (plan.keys) { plan.whole = true; plan.keys.forEach((v, p) => { if (!held.has(p + '?v=' + v)) plan.whole = false; }); }
  if (plan.whole) return plan;
  const others = mans.filter((m) => m.v !== manV).reverse();   // newest first: Cache Storage lists its keys in the order stored
  for (const m of others) {
    const set = await picReadManifest(c, m.url, dir, null, true);
    const kit = set ? set.get(dir + 'kit.js') : null;
    if (kit && held.has(dir + 'kit.js?v=' + kit)) { plan.keep = m.url; plan.keepSet = set; break; }
  }
  /* MORE THAN TWO SETS (round 5, 11 Dec). Every manifest but this release's and the fallback goes (picSuperseded), and while this
     release's manifest is not held the rule there keeps every keyed copy: a copy only such a manifest keys would be keyed by no
     manifest the cache holds, serve no menu, and stay until a launch with this release's set whole, so a run of releases with one
     launch each held a set more every time. So the copies a dropped manifest keys go with it, unless the fallback keys them too.
     A copy this release reverted to is fetched again once. (With this release's manifest held, the rule there drops them
     already.) */
  if (!plan.keys) {
    for (const m of others) {
      if (m.url === plan.keep) continue;
      const dropped = await picReadManifest(c, m.url, dir, null, true);
      if (dropped) dropped.forEach((k, p) => plan.drop.add(p + '?v=' + k));
    }
  }
  return plan;
}

/* ONE PASS A RELEASE OVER THE KEYS (round 5, 11 Dec). The worker before this one (v18.77) stores whatever comes under any key,
   and it still answers the first session after the update, when the page already asks for the new keys: a copy a CDN edge
   answered with the previous deploy's bytes mid-deploy would be kept under a key that lasts until that file is redrawn, and
   picAnswer serves a hit as it is. A kit.js of other bytes is 0 of 290 pictures at every menu, for good. So the first good launch
   of each release hashes every picture copy the cache holds under a key of a checked shape (ten hex, or a manifest's thirteen
   digits), once, and deletes the ones whose bytes are not their key's: the next menu fetches them again, checked. It only
   deletes. A copy put back would move to the end of Cache.keys(), which picPlan and picStandIn read as its age. The release a
   pass last finished for is kept at PIC_SWEPT, an entry with no ?v= that no clean-up drops. Once a release, not once for good:
   a rollback to a release before keys and forward again brings that worker back for a session. A pass cut short (a killed
   worker, a read that fails, a delete or a full disk that refuses) deletes no copy it could not read, writes no mark, and is
   run again whole at a later launch, never in a loop. A worker that cannot hash runs none: it stores what it is given. With no
   keyed copy held there is nothing to check and nothing is written. Returns the cache keys it deleted. */
const PIC_SWEPT = 'fm-pics-checked';
async function picSweep(c, reqs, dir, pageUrl, label) {
  const gone = new Set(), todo = [];
  reqs.forEach((q) => {
    try {
      const u = new URL(q.url), v = u.searchParams.get('v') || '';
      if (u.pathname.indexOf(dir) === 0 && /^(?:[0-9a-f]{10}|\d{13})$/.test(v)) todo.push({ url: q.url, v: v });
    } catch (_) {}
  });
  if (!todo.length) return gone;
  let mark;
  try {
    mark = new URL(PIC_SWEPT, pageUrl).href;
    const done = await c.match(mark);
    if (done && (await done.clone().text()) === label) return gone;   // this release's pass has run
  } catch (_) { return gone; }
  if ((await picHash(new ArrayBuffer(0))) === null) return gone;      // a worker that cannot hash checks nothing
  let whole = true;
  for (const t of todo) {
    const ok = await picStoredHolds(c, t.url, t.v);
    if (ok === false) {
      try { await c.delete(t.url); gone.add(t.url); } catch (_) { whole = false; }
    } else if (ok !== true) whole = false;   // not read: kept, and checked by a later launch's pass
  }
  if (whole) { try { await c.put(mark, new Response(label)); } catch (_) {} }
  return gone;
}

/* Whether the clean-up deletes the effect picture copy at `u` (cache key `href`), by the plan above. */
function picSuperseded(u, href, label, manV, plan) {
  const v = u.searchParams.get('v') || '';
  const kept = !!plan.keepSet && plan.keepSet.get(u.pathname) === v;   // a copy of the fallback's set, kept with it
  if (/\/manifest\.json$/.test(u.pathname)) return v !== manV && href !== plan.keep;
  if (plan.keys) return v !== (plan.keys.get(u.pathname) || label) && !kept;
  return ((PIC_BUILD.test(v) && v !== label) || plan.drop.has(u.pathname + '?v=' + v)) && !kept;
}

/* #1253 CLAUSE 5 — A PICTURE FILE IS STORED UNDER A KEY ONLY WITH THAT KEY'S BYTES, AND THE PAGE IS HANDED ONE SET. Every fx-pics/
 * address comes here (the asset branch, at the bottom); a copy the cache holds is answered from it, as any versioned asset is.
 * THE KEY IS A PROMISE ONLY THE RELEASE THAT WROTE IT KEEPS: GitHub Pages answers every ?v= with the newest bytes, so a page still
 * open on an older release that fetches a tile file after a redraw has shipped gets the redrawn bytes under the old key. Stored,
 * they would answer that key for good, and after a revert (which brings the old bytes and their old key back) the phone would
 * show the drawing he reverted away from. So a copy fetched under a key of that shape (ten hex) is stored only when the first ten
 * hex of the sha256 of its bytes are that key. That holds for the manifest too, now that it has a key of its own (round 3,
 * 11 Dec), the same ten hex written as a thirteen-digit number (the shape index.html keeps it in, picKeyHolds below): a stale copy
 * that a CDN or another window's release hands back is never kept under this release's key, so it cannot pin the old keys.
 * ONE SET (round 4, 11 Dec). kit.js runs every tile file, so a redraw that needs a new kit helper would throw or draw wrong under
 * an older kit.js, and a tile file drawn for an older kit could do the same under a newer one. So the page is never handed a
 * kit.js and tile files from two sets:
 *   · the manifest the cache holds is answered from it only while the cache holds the kit.js it keys. When it does not (the signal
 *     lost right after the manifest came), the network is asked; when that fails too, the page is handed the newest other
 *     manifest whose kit.js the cache holds (picStandIn), and fetches that whole set;
 *   · a file this release's copy of cannot be had (offline, a drop, an error answer, bytes that are not its key's) is answered
 *     only with an older copy that a manifest the cache holds keys together with the same kit.js as the copy asked for: a tile
 *     file's old drawing for the same kit. Never a kit.js under another key. With none, the page gets an error (what came, when
 *     that was an error), and js/fx-thumbs.js shows that file's live tiles (the whole menu's, for kit.js) and every other picture.
 *     Nothing answered so is ever stored under the asked key. A manifest whose bytes are not its key's goes to the page when no
 *     manifest is held (a manifest keys a whole set of its own); a picture file's never does.
 * A WORKER THAT CANNOT HASH (no crypto.subtle.digest, an older iOS) stores what it is given, as every worker before this one
 * did, rather than storing nothing and fetching every picture again at each menu. */
async function picAnswer(e, c, req, url) {
  const k = url.searchParams.get('v') || '', man = /\/manifest\.json$/.test(url.pathname);
  const hit = await c.match(req);
  if (hit && (!man || await picKitHeld(c, url, hit, PIC_BUILD.test(k) ? k : null))) return hit;
  let res = null, buf = null;
  try {
    res = await fetch(req);
    if (res && res.ok) buf = await res.arrayBuffer();
  } catch (err) {
    const old = await picStandIn(c, url, hit);
    if (old) return old;
    throw err;
  }
  if (!buf) return (await picStandIn(c, url, hit)) || res;
  const copy = () => new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
  const own = await picKeyHolds(k, buf);   // true or false, or null: a key of no checked shape, or a worker that cannot hash
  if (own !== false) {
    keepCacheWorkAlive(e, [c.put(req, copy())]);
    return copy();
  }
  return (await picStandIn(c, url, hit)) || (man ? copy() : Response.error());
}

/* Whether `buf` holds the bytes the key `k` promises: true or false for a key of a shape tools/fx-pics-stamp.py writes (ten hex for
   a picture file; for the manifest the same first ten hex as a thirteen-digit number, the shape a buster's number has, so that the
   release tools take a re-stamp of index.html for a re-numbering), null for any other ?v= (a build) or where this worker cannot
   hash. */
async function picKeyHolds(k, buf) {
  const hex = /^[0-9a-f]{10}$/.test(k), dec = /^\d{13}$/.test(k);
  if (!hex && !dec) return null;
  const h = await picHash(buf);
  if (h === null) return null;
  return k === (hex ? h : String(parseInt(h, 16)).padStart(13, '0'));
}

/* Whether the copy the cache holds at `href` has the bytes the key `k` promises (picKeyHolds), or null where it cannot tell. */
async function picStoredHolds(c, href, k) {
  try {
    const res = await c.match(href);
    return res ? await picKeyHolds(k, await res.clone().arrayBuffer()) : null;
  } catch (_) { return null; }
}

/* The first ten hex of the sha256 of `buf`, or null where this worker cannot hash. */
async function picHash(buf) {
  let d;
  try {
    if (typeof crypto === 'undefined' || !crypto || !crypto.subtle || typeof crypto.subtle.digest !== 'function') return null;
    d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  } catch (_) { return null; }
  let h = '';
  for (let i = 0; i < 5; i++) h += (d[i] < 16 ? '0' : '') + d[i].toString(16);
  return h;
}

/* Whether the cache holds the kit.js the manifest `res` (fetched at `url`) has the page fetch: under the key it gives, or, given
   none of that shape, under `build` (the page's build, which a request shows only when the manifest itself was asked under it).
   True where this cannot tell, false for a manifest it cannot read. */
async function picKitHeld(c, url, res, build) {
  let man;
  try { man = await res.clone().json(); } catch (_) { return false; }
  const k = man && man.v && typeof man.v === 'object' && man.v['kit.js'] != null ? String(man.v['kit.js']) : '';
  const at = PIC_HEX.test(k) ? k : build;
  if (!at) return true;
  try { return !!(await c.match(new URL('kit.js?v=' + at, url).href)); } catch (_) { return false; }
}

/* What answers a picture file whose copy under the asked key cannot be had, from the cache and of ONE SET (picAnswer above), or
   null. The manifest: the newest other one that keys kit.js under a key whose copy the cache holds (it keys a whole set), else
   the copy asked for, when held. A file: the newest older copy that a manifest the cache holds keys together with the same
   kit.js as every manifest held that keys the copy asked for (so never another kit.js: a kit.js copy goes only with itself). */
async function picStandIn(c, url, hit) {
  try {
    const dir = url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1), v = url.searchParams.get('v') || '';
    const mans = [], copies = [];
    (await c.keys()).forEach((q) => {
      try {
        const u = new URL(q.url), qv = u.searchParams.get('v') || '';
        if (u.origin !== url.origin) return;
        if (u.pathname === dir + 'manifest.json') mans.push({ url: q.url, v: qv });
        if (u.pathname === url.pathname && qv !== v) copies.push({ url: q.url, v: qv });
      } catch (_) {}
    });
    if (/\/manifest\.json$/.test(url.pathname)) {
      for (let i = mans.length - 1; i >= 0; i--) {
        if (mans[i].v === v) continue;
        const res = await c.match(mans[i].url);
        if (res && await picKitHeld(c, url, res, null) && (await picReadManifest(c, mans[i].url, dir, null, true))) return res;
      }
      return hit || null;
    }
    const sets = [];
    for (const m of mans) {
      const set = await picReadManifest(c, m.url, dir, PIC_BUILD.test(m.v) ? m.v : null, false);
      if (set) sets.push(set);
    }
    const kits = new Set(sets.filter((s) => s.get(url.pathname) === v).map((s) => s.get(dir + 'kit.js')));
    if (kits.size !== 1 || kits.has(undefined)) return null;
    const kit = kits.values().next().value;
    for (let i = copies.length - 1; i >= 0; i--) {
      const cv = copies[i].v;
      if (sets.some((s) => s.get(url.pathname) === cv && s.get(dir + 'kit.js') === kit)) return (await c.match(copies[i].url)) || null;
    }
    return null;
  } catch (_) { return null; }
}

function isVersionedAsset(url) {
  // Same-origin static assets only. `?v=` is the contract that these bytes are immutable for this URL;
  // anything without it is treated as changeable and goes to the network.
  return url.origin === self.location.origin && url.searchParams.has('v');
}

function keepCacheWorkAlive(e, tasks) {
  // The response can finish before these writes do. Keep the worker alive until every task settles,
  // even when Cache Storage rejects a write (for example because the phone is out of space).
  const settled = Promise.allSettled(tasks);
  if (e && typeof e.waitUntil === 'function') e.waitUntil(settled);
}

/* bughunt6 #2 — THE ANSWER THAT LANDS AFTER THE BUDGET STILL REFRESHES THE OFFLINE COPY, for the next launch: the fetch
 * keeps running under waitUntil after the page was served from the cache. Three things it does NOT do, on purpose.
 * It does not clear the stale marker: this launch WAS the offline copy, and the app must still say so.
 * It does not prune: the open page is that offline copy, still loading its own files from the cache.
 * And it replaces the copy only when every script and stylesheet the new page names is already cached. That page never
 * ran, so a release's new files were never fetched, and an offline copy naming files the phone does not hold would hang
 * on them at the next launch instead of opening. A copy of the same release (the usual case) is replaced. */
async function refreshFallbackLate(attempts, c, pageUrl) {
  const res = await attempts;
  if (!res || !res.ok) return;
  let html = '';
  try { html = await res.clone().text(); } catch (_) { return; }
  const need = [];
  const re = /(?:src|href)="([^"]+\?v=[^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const u = new URL(m[1], pageUrl);
      if (isVersionedAsset(u) && /\.(?:js|css)$/.test(u.pathname)) need.push(u.href);
    } catch (_) {}
  }
  const held = await Promise.all(need.map((href) => c.match(href)));
  if (held.some((r) => !r)) return;
  await c.put('index-fallback', res);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // never cache a write
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;   // blob:/data: media — not ours
  if (url.origin !== self.location.origin) return;        // CDN scripts keep their own caching rules

  /* The page itself: network first, cache as a fallback for offline.
   *
   * QUEUE 306 — THE SILENT DOWNGRADE. Ezra, repeatedly and for weeks: *"an older version of our
   * project shows up when you refresh"*, *"The glitch that shows the old version of FreeMotion that has
   * a more [the reference app] look STILL shows up when I press refresh… it's such a big issue, PLEASE"*.
   * Nobody has reproduced it on this machine, and this is the one untested path that fits the whole
   * description rather than part of it: serve a stale index.html and every `?v=` URL it names is an OLD
   * url, which the asset branch below then answers CACHE-FIRST — so a single failed fetch does not give
   * you a slightly-off page, it hands you a complete older build of the app.
   *
   * Two changes, and the second matters more than the first.
   *
   * 1. ONE RETRY BEFORE GIVING UP. The trigger is `fetch` THROWING, and on a phone that is a momentary
   *    radio blip on refresh, not a train tunnel. A single immediate retry costs nothing when the
   *    network is fine and removes the entire class of "it did it again for one second".
   *
   * 2. IT SAYS SO WHEN IT HAPPENS. The real damage here is that the downgrade is SILENT — the app just
   *    looks wrong, with no way for him or me to tell whether the service worker did it. So the
   *    fallback path now records that it fired, and which build it served, and the app reads that on
   *    boot and tells him in plain words. That turns "I cannot reproduce it" into one observation from
   *    his own phone: if the message appears, this was the cause and the guessing stops; if it never
   *    appears while the glitch does, this path is exonerated and the search moves elsewhere.
   *    The marker is CLEARED on every good navigation, so it can only ever describe this load.
   */
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      let fresh = null;
      /* REVALIDATE — do not accept the browser's own HTTP cache for the page (queue 306).
       *
       * A plain `fetch(req)` for a navigation is allowed to be answered from the HTTP cache, and GitHub
       * Pages serves HTML with `Cache-Control: max-age=600`. So for TEN MINUTES after a deploy, a refresh
       * can return the PREVIOUS index.html without ever touching the network — and that response is `ok`,
       * so none of the machinery below fires: no stale marker, no warning, nothing to see. Every `?v=`
       * inside that old page then names an old asset URL, which the asset branch answers CACHE-FIRST.
       * The result is a complete older build of the app, arriving silently, on a perfectly good
       * connection. That matches his report better than the offline path does — and it explains why the
       * offline warning has never appeared while the glitch has.
       * `cache: 'no-cache'` still uses the network and still allows a 304, so it costs a revalidation
       * round trip and nothing more. The blip retry is unchanged. */
      const attempts = (async () => {
        try {
          return await fetch(req, { cache: 'no-cache' });
        } catch (_) {
          try { return await fetch(req, { cache: 'no-cache' }); } catch (_2) { return null; }   // the blip retry
        }
      })();
      /* bughunt6 #2 — ONE BUDGET FOR BOTH TRIES (NAV_BUDGET_MS, at the top). The timer starts with the first fetch and is
         not restarted for the retry, so a retry gets only the time the first try left and the wait cannot double. Past
         it, with an offline copy, the page comes from the cache below and the fetch carries on in the background. With
         nothing cached (a first launch) it keeps waiting, as it always did: there is nothing better to show. */
      let timer = null;
      const outOfTime = {};
      const first = await Promise.race([attempts, new Promise((r) => { timer = setTimeout(() => r(outOfTime), NAV_BUDGET_MS); })]);
      clearTimeout(timer);
      if (first !== outOfTime) fresh = first;
      else if (await c.match('index-fallback') || await c.match(req)) keepCacheWorkAlive(e, [refreshFallbackLate(attempts, c, req.url)]);
      else fresh = await attempts;
      // Only keep a good response; a 404 or an opaque error cached here would BE the offline page.
      if (fresh && fresh.ok) {
        keepCacheWorkAlive(e, [
          c.put('index-fallback', fresh.clone()),
          c.delete(STALE_KEY),         // this load is current — nothing to warn about
          pruneSuperseded(fresh.clone(), c, req.url),
        ]);
        return fresh;
      }
      if (fresh) return fresh;        // a real error response is the server's answer, not ours to replace
      const cached = await c.match('index-fallback') || await c.match(req);
      if (!cached) return Response.error();
      /* Stamp what we are about to hand over. Read from a CLONE — the body can only be consumed once,
         and consuming it here would serve an empty page, which is a far worse bug than the one this is
         trying to diagnose. A version we cannot parse still records the fact, as '?'. */
      try {
        const html = await cached.clone().text();
        const m = html.match(/>\s*(v\d+\.\d+)\s*<\/span>/);
        await c.put(STALE_KEY, new Response(m ? m[1] : '?'));
      } catch (_) { /* the warning is a nicety; never let it stop the page loading */ }
      return cached;
    })());
    return;
  }

  if (!isVersionedAsset(url)) return;                     // unversioned → straight to the network

  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (/\/fx-pics\//.test(url.pathname)) return picAnswer(e, c, req, url);   // an effect picture file (#1253 clause 5, above)
    const hit = await c.match(req);
    if (hit) return hit;
    try {
      const fresh = await fetch(req);
      const font = /\/fonts\//.test(url.pathname);       // kept only with its key's bytes (#1340, at FONTS)
      if (fresh && fresh.ok) keepCacheWorkAlive(e, [font ? fontKeep(c, req, url.searchParams.get('v'), fresh.clone()) : c.put(req, fresh.clone())]);
      return fresh;
    } catch (err) {
      // Offline and never seen: nothing useful to give back, so fail honestly rather than
      // returning an empty 200 that the app would try to execute as a script.
      throw err;
    }
  })());
});
