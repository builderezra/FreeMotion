/* FreeMotion — Media library.
 *
 * Why this exists: a web app CANNOT read your camera roll. There is no browser API for it on iOS
 * or anywhere else — the only way in is the file picker, by design. So instead of asking for the
 * picker every time, the app remembers every photo/video/audio file you have ever imported and
 * shows them as a grid in Add → Media. After the first import, your stuff is simply there: one tap
 * drops it on the timeline, no picker, no round trip through the Photos app.
 *
 * Storage: the blob is NOT copied. Importing already writes the file to IndexedDB under the layer's
 * id (storage.js save()), so an entry just points at that key — a library of 200 clips costs a few
 * KB of index, not a second copy of every video. FM.projects.pruneOrphans() is taught to keep any
 * key the library references, so deleting the project that first imported a file doesn't evict it.
 * ⚠️ That was true of the INDEX and not of reuse (queue 915 clause 5): every tap on a tile wrote the
 * whole file again under the new layer's id — four copies of a photo used three times. His answer was
 * "Yes, one copy (Recommended)". So the FIRST reuse of a tile writes one shared copy under 'lib:<mid>'
 * and the tile is re-keyed to it; every clip made from the tile is stored as a pointer at it (storage.js,
 * shareMedia / idbPutPointer). His ORIGINAL import is never touched — it stays a whole copy of its own.
 * Thumbnails are generated lazily on first display (after waiting for a real decoded frame —
 * see frameReady) and cached at 'libthumb2:<mid>'.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const INDEX = 'fm.medialib';
  // v2 prefix: v1 ('libthumb:') cached solid-black tiles for every video, because the frame hadn't
  // decoded when it was drawn. Renaming the namespace retires those permanently — pruneOrphans no
  // longer protects the old prefix, so the poisoned entries get swept on the next boot.
  const THUMB = 'libthumb2:';
  const MAX = 300;                       // newest-first cap; the tail is dropped from the INDEX only
  const memThumb = new Map();            // mid -> dataURL (avoids re-reading IDB on every redraw)
  /* #1273 A2r (3 Dec, the design review): A PICTURE AT THE TILE'S OWN SIZE. Every picture was made 200 px on its longer side, and
     the ADD sheet's tiles under the new look are 114 to 131 px across: on a 3x phone that is about 390 device pixels, so each tile
     showed a 200 px picture blown up, soft. A caller may now ask for its tile's size (getThumb(mid, { px }): the tile's longer side
     times the screen's pixel ratio); the picture is made for that ask, capped at 400 ("about 400 px on a 3x phone, capped there"),
     and kept apart from today's under 'libthumb2:big:<mid>'. A caller that asks nothing gets exactly today's picture from today's
     cache, and so does an ask today's picture covers by its shorter side (todayShort: phase 2, 4 Dec).
     BY ITS SHORTER SIDE (the logger, 3 Dec, after v18.71's check: "my spec was wrong"). v18.71 made the picture's LONGER side px,
     and the tiles crop their pictures to fill (cover), so anything not square was still scaled up on his 3x phone (a tile there is
     390 x 318 device px): a 9:16 clip 219 x 390, about 1.8x; a 16:9 one about 1.45x; a portrait photo 293 x 390, about 1.33x, his
     everyday files. Now the picture's SHORTER side is px, so under cover no tile is scaled up whatever its shape; its longer side
     stops at 870 (THUMB_LONG), and nothing is made bigger than its source.
     870, NOT 720 (the logger's review, 4 Dec): a phone's screenshot or screen recording is 9:19.5, so its longer side is 2.17 times
     its shorter, and at 720 one asked for at 390 came out 332 px across, 1.17x soft under cover. 870 holds a 9:19.5 picture whole
     up to the 400 ask (400 x 19.5 / 9 = 867); only something taller still (9:21 and up) stops short there.
     Cached as { s, url }: s is the shorter side the picture was made FOR (the ask), and it serves any ask of s or less. Not the
     side it came out at: a source smaller than the ask, or one held by the 870 cap, comes out shorter, and judged by that it
     would be made again on every draw although nothing bigger can be made. A v18.71 entry ({ n, url }, by the longer side) has
     no s, so it never serves: it is made again and written over under the same key (remove and clear already delete that key,
     and pruneOrphans keeps every libthumb2: key, so nothing is left behind). */
  const THUMB_PX = 200, THUMB_MAX = 400, THUMB_LONG = 870;
  const BIG = THUMB + 'big:';            // + mid: ends with the mid, as today's key does
  const memBig = new Map();              // mid -> { s, url }

  /* #1364: through storage.js's own list helpers (#1049). Read here, a damaged list was an empty one: the next start-up sweep deleted every file only the library
     keeps, and the next import wrote a list of one over the damaged text. A refused write stays without a word, as it always was (`true`). */
  function readIndex() { return FM.storage.listFor(INDEX); }
  function writeIndex(list) { FM.storage.saveList(INDEX, list.slice(0, MAX), true); }
  function newMid() { return 'm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  // Same file re-imported → same entry. Name+size+mtime is what a File can tell us without reading it.
  function fingerprint(file) {
    if (!file) return '';
    return [file.name || '', file.size || 0, file.lastModified || 0].join('|');
  }
  function isLib(k) { return typeof k === 'string' && k.indexOf('lib:') === 0; }
  function entryOf(rec, key) {   // a file's entry in the list
    // A song imports through the VIDEO path (an mp3 is a <video> with a 0×0 picture), so `kind`
    // alone can't tell a track from a clip. Record it, so the Add menu can file songs under Audio
    // instead of burying them among the video thumbnails (Ezra).
    /* A DIMENSIONLESS VIDEO IS A MEASUREMENT THAT FAILED, NOT A SONG (#686). "No picture" was the
     * only evidence used here, and it is not sufficient: js/media.js reports width from
     * el.videoWidth, which is 0 whenever metadata has not arrived by the time finish() runs — the
     * timeout path, and the MediaRecorder-webm path the file above already flags as "Infinity until
     * forced". A screen recording is exactly that shape. The verdict was then written as an EXPLICIT
     * `audio: true`, and isAudio() gives an explicit flag priority ON PURPOSE, so the row could
     * never be healed: it sat under Add → Audio with a music note, permanently, and the clip was
     * simply not where he would look for it.
     * The corroborating evidence was in hand the whole time and never asked for — the File's own
     * type and name. A file the OS calls a video is never filed as a song just because this app
     * could not measure it. A file with no type and no dimensions still falls through to the old
     * heuristic, because for that genuinely ambiguous case the old guess is the right one. */
    /* ⚠️ THE MIME TYPE OUTRANKS THE EXTENSION, and .webm is why. It is a container used for BOTH
     * audio and video, so a voice memo recorded in the app arrives as `audio/webm` with a .webm
     * name — and an extension-first test calls that a video and buries his recordings in the Media
     * tab. The existing voice-import test caught exactly that. The extension is the FALLBACK, for
     * the case the type is missing or unhelpful; a file that states it is audio is audio. */
    const fname = rec.file.name || '', ftype = rec.file.type || '';
    const saysAudio = /^audio\//i.test(ftype);
    const saysVideo = !saysAudio && (/^video\//i.test(ftype) || /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(fname));
    const isAud = (rec.kind || 'image') !== 'image' && !(rec.width > 0 && rec.height > 0) && !saysVideo;
    return {
      mid: newMid(), key: key, fp: fingerprint(rec.file),
      name: rec.file.name || (isAud ? 'Audio' : rec.kind === 'video' ? 'Video' : 'Photo'),
      kind: rec.kind || 'image',
      type: ftype,
      audio: isAud,
      w: rec.width || 0, h: rec.height || 0,
      dur: rec.kind === 'video' ? (rec.duration || 0) : 0,
      size: rec.file.size || 0,
      added: Date.now(),
    };
  }
  /* Point a tile at its shared copy — but only a tile that still names the record it was read from. One
     removed or re-pointed meanwhile (Replace media drops the tiles keyed at the clip it replaces; Clear
     forgets them) is left exactly as it is: the clip being added holds its own pointer either way. */
  function rekey(mid, from, to) {
    const list = readIndex(), me = list.find(x => x.mid === mid);
    if (!me || me.key !== from || !isLib(to)) return false;
    me.key = to;
    writeIndex(list);
    return true;
  }
  /* 'mid|project' for every use() that has not finished — a repeat tap on the same tile IN THE SAME PROJECT is
     ignored (queue 915 phase B). Keyed on the project too (review, round 2): a tap on that tile after he has
     moved to another project is a different request, not a double add, and used to be dropped without a word
     while the first one gave up. Two first reuses of one tile at once are safe — the second finds the shared
     copy already there (idbPutSharedOnce answers 'exists') and points at it. */
  const inFlight = new Set();
  /* 'mid|project' → when a use() of that tile last ADDED a clip in that project, on the same clock as each tap's
     start (review, round 3). A tap in B that gives up because he moved to C, where he tapped the same tile and
     the clip has landed (or is landing), must not then say "Not added": he watched it arrive. */
  const landed = new Map();
  let clock = 0;
  const PREPARING = 'Preparing…';
  /* First reuses still preparing, across ALL tiles. "Preparing…" is one shared message, so it comes down only
     when the LAST of them finishes: two different tiles tapped in a row both show it, and the first to finish
     used to take it down while the second was still copying — seconds of nothing on a phone (review, round 1). */
  let preparingNow = 0;

  FM.mediaLib = {
    // Newest first. Entries are NOT verified here (that would mean an IDB read per tile on every
    // redraw) — a tile whose blob has gone is dropped when it's tapped or its thumbnail is built.
    list() { return readIndex(); },

    /* A stored file's entry, made from the file alone, for one whose own was in a damaged list (#1375, js/storage.js filesAgain). Its size and its length are not in the
       record: 0, as for a file this app could not measure. */
    entryFor(rec, key) { if (!rec || !rec.file) return null; const e = entryOf(rec, isLib(rec.ref) ? rec.ref : key); e.added = rec.file.lastModified || 0; return e; },

    // Called on every successful import. `key` is the IDB key the blob lives under (the layer id).
    add(rec, key) {
      if (!rec || !key || !rec.file) return null;
      const fp = fingerprint(rec.file);
      const list = readIndex();
      /* …or a clip made FROM a tile (queue 915 phase B): it points at that tile's shared copy, so it IS that
         tile — a backfilled tile has no fingerprint to match, and reusing one used to leave a second tile. And
         a tile made for a pointer clip is keyed at the SHARED copy, never at the layer's few-byte pointer. */
      const shared = isLib(rec.ref) ? rec.ref : null;
      const hit = list.find(e => e.fp === fp) || (shared ? list.find(e => e.key === shared) : null);
      if (hit) {
        // Already known — float it to the front, but DON'T repoint it at this import's blob. The
        // old anchor may live in a project the user is keeping; re-pointing it at a copy inside a
        // project they later delete would take the library entry down with it.
        hit.added = Date.now();
        if (!hit.key) hit.key = shared || key;
        writeIndex([hit].concat(list.filter(e => e !== hit)));
        return hit.mid;
      }
      const entry = entryOf(rec, shared || key);
      writeIndex([entry].concat(list));
      return entry.mid;
    },

    // Is this entry a song? Entries written before the `audio` flag existed are recognised by the
    // shape they already have: not an image, and no picture dimensions.
    /* An explicit flag WINS, in both directions. It used to be `e.audio === true || <shape guess>`,
     * so writing `audio: false` on a row changed nothing — the guess ran anyway and a dimensionless
     * video was still called a song. Caught by the test for the backfill fix, which is the only
     * reason that fix is not inert. The shape heuristic now applies ONLY where the flag is absent,
     * which is exactly what it was written for: rows saved before the flag existed. */
    isAudio(e) { return !!e && (e.audio === true || (e.audio === undefined && e.kind !== 'image' && !e.w && !e.h)); },

    // Every IDB key the library still points at — pruneOrphans must not sweep these.
    keys() { return readIndex().map(e => e.key).filter(Boolean); },

    async getFile(mid) {
      const e = readIndex().find(x => x.mid === mid);
      if (!e) return null;
      const rec = await FM.storage.readMedia(e.key);
      return rec && rec.file ? rec.file : null;
    },

    // Add this item to the timeline right now — the whole point of the library.
    /* ═══ ONE STORED COPY (queue 915 clause 5, phase B) ══════════════════════════════════════════════
     * The new clip is stored as a POINTER at the tile's one shared copy, 'lib:<mid>', written on the tile's
     * FIRST reuse only. Each rule below answers a defect the review of the first attempt found
     * (audits/915-5-review.json):
     *  · The tile's file is read HERE, at the tap, and the shared copy is written from that — nothing looks
     *    the tile up again afterwards. A Replace media that drops the tile mid-copy therefore cannot turn the
     *    tap into a wrong "no longer stored"; the clip still lands, holding its own pointer.
     *  · The open project is captured before the first await. A first reuse writes a whole file, which on a
     *    phone takes seconds; if he opens another project meanwhile, the clip is NOT added — it never lands
     *    in a project he did not tap in — and a toast says so.
     *  · "Preparing…" shows while the shared copy is written, and a second tap on the same tile in the same
     *    project while the first is still going is ignored (it used to add a second clip).
     *  · His ORIGINAL import is never touched: it keeps its whole copy under its own layer id.
     * A null from shareMedia is never an error: the clip is simply stored the old way, as a copy of its own. */
    async use(mid, opts) {
      const e = readIndex().find(x => x.mid === mid);
      if (!e) return false;
      const st = FM.storage;
      const openId = () => (st && st.openProjectId) ? st.openProjectId() : null;
      const tappedIn = openId();
      const flight = mid + '|' + tappedIn;
      if (inFlight.has(flight)) return false;
      const tappedAt = ++clock;
      const moved = () => openId() !== tappedIn;
      /* Give up quietly when the same tile has landed, or is still landing, in the project he is in NOW (review,
         round 3): he tapped it again there, and "Not added" over the clip he just watched arrive reads as a
         failure — and invites a third tap that adds it twice. */
      const gaveUp = () => {
        const here = mid + '|' + openId();
        if (!inFlight.has(here) && !((landed.get(here) || 0) > tappedAt) && FM.toast) FM.toast('Not added. You switched projects', 4000);
        return false;
      };
      const gone = () => {
        /* Never drop a tile while another tap on it is still copying its file (review, round 3). That tap found
           the file — on screen, in the clip it was given — and is writing it to the tile's shared copy, so the
           file IS stored, or about to be; only the record THIS tap read is behind. */
        for (const f of inFlight) {
          if (f !== flight && f.indexOf(mid + '|') === 0) { if (FM.toast) FM.toast('Still copying that file. Tap it again in a moment'); return false; }
        }
        const me = readIndex().find(x => x.mid === mid);
        if (me && me.key === e.key) this.remove(mid);   // only a tile that still names the record it was read from
        if (FM.toast) FM.toast('That file is no longer stored. Import it again');
        return false;
      };
      inFlight.add(flight);
      /* 1176 leftover (the doors js/app.js handleFiles does not cover): A NEW BUILD WAITS WHILE A TILE'S FILE OPENS. A tap reads
         the file, may write its shared copy (seconds on a phone) and decodes it, with nothing showing busy, so a build landing then
         reloaded the app and the clip never arrived. Counted in FM._importing, which index.html's fmSwBusy reads, until the finally
         below. */
      FM._importing = (FM._importing || 0) + 1;
      let preparing = false;
      const prepare = () => {
        if (preparing) return;
        preparing = true; preparingNow++;
        if (FM.toast) FM.toast(PREPARING, 0);
      };
      try {
        /* 1191 review, finding 3: a row with no key (an old one; add() above still mends those) can never be read, and the
           strict read below REJECTS a missing key (DataError), so the tile said 'Could not open that file' on every tap for
           good. It is dropped as no longer stored, which is what the quiet read always answered for it. */
        if (typeof e.key !== 'string' || !e.key) return gone();
        /* 1191 (hunt LOW): a STRICT read. The ordinary one answers null when the read FAILED (WebKit lost the IndexedDB
           connection, as a home-screen app back from the background does), and gone() below then dropped the tile for a
           file that is on disk; once no project named it, the next boot sweep erased the file too. A failed read now
           rejects into the catch at the bottom: 'Could not open that file', and the tile stays. */
        let rec = await st.readMedia(e.key, { strict: true });
        /* THE DISK MAY ONLY BE BEHIND (review, round 3). The tile's key is a clip's own record, it does not hold the
           tile's file (or holds nothing), and a save is still running: Replace media and every import give the file
           its tile before their save has written it, and a project switch then takes the clip off screen, so
           nothing below could tell "not written YET" from "gone". Let every running save finish and read again
           first. It costs no time: a first copy's write would queue behind those saves anyway. A shared copy is
           written once and read back before a tile points at it, so a tile keyed at one never waits. */
        if (!isLib(e.key) && !(rec && rec.file && (!e.fp || fingerprint(rec.file) === e.fp)) && st.pendingSaves && st.pendingSaves() && st.settled) {
          prepare();
          await st.settled();
          rec = await st.readMedia(e.key, { strict: true });   // 1191: strict here too, a failed read is never a missing file
        }
        if (!rec || !rec.file) return gone();   // the blob went away (project deleted before this shipped, storage cleared)
        /* IS THE FILE UNDER THE TILE'S KEY STILL THE TILE'S FILE? (review, round 2.) A shared copy is written once
           and checked then, so a tile keyed at one is. Anything else is a clip's own record, and Replace media can
           put a different file there. Three answers:
            · the clip is open here and ITS file is the tile's — the disk is behind (Replace keys its new tile at
              the clip before its save lands): use that file. Reading the disk tied the new tile to the OLD
              file's shared copy for good.
            · a different SIZE as well: the tile's file is not stored there any more (Replace, then Undo, wrote
              the old file back over it). Say so and drop the tile — it used to add the other file's footage,
              on every tap, without a word.
            · same size, other name or date: a stored File that lost its metadata. Still a copy of its own,
              never shared and the tile never re-keyed (`mine` below). */
        let mine = !e.fp || fingerprint(rec.file) === e.fp;
        if (!mine && !isLib(e.key)) {
          const live = FM.media && FM.media.get ? FM.media.get(e.key) : null;
          if (live && live.file && fingerprint(live.file) === e.fp) { rec = { file: live.file, kind: live.kind || e.kind }; mine = true; }
          else if (e.size && rec.file.size !== e.size) return gone();
        }
        let file = rec.file, ref = null, fileKey = e.key;
        if (isLib(e.key)) ref = e.key;                                        // already on its shared copy: a few bytes per reuse
        else if (mine) {
          if (isLib(rec.ref)) { ref = fileKey = rec.ref; rekey(mid, e.key, rec.ref); }   // keyed at a clip that is itself a pointer
          else if (st.shareMedia) {
            // FIRST REUSE
            prepare();
            const sh = await st.shareMedia(mid, rec);
            if (sh) { file = sh.file; ref = fileKey = sh.key; rekey(mid, e.key, sh.key); }
          }
        }
        if (moved()) return gaveUp();
        const loaded = e.kind === 'image' ? await FM.loadImageFile(file) : await FM.loadVideoFile(file);
        if (moved()) { try { if (loaded && loaded.url) URL.revokeObjectURL(loaded.url); } catch (x) {} return gaveUp(); }
        if (ref) loaded.ref = ref;        // → storage.save writes a pointer, not the file again
        loaded.fileKey = fileKey;         // → nothing deletes the record this clip's bytes came out of while it plays
        /* #1243 S8 (Simple's Overlay › Your media): a caller may PLACE the record itself (Simple's Add overlay plan, one undo step, in
           its band) instead of Full's FM.addMediaLayer — after every one-copy rule above, with the same pointer and fileKey. With no
           `place`, Full's path is exactly as it was. A place that refuses (false) is not a landing, and the record it was handed is let
           go (its decoded element and blob URL), as the moved() branch above lets it go: nothing registered it, so nothing else ever
           would (review L1-4 / L3-9 / L4-5, 11 Nov). */
        if (opts && typeof opts.place === 'function') {
          if ((await opts.place(loaded)) === false) {
            try { if (FM.letGoMedia && FM._releaseMediaRecord) FM.letGoMedia(loaded); else if (loaded && loaded.url) URL.revokeObjectURL(loaded.url); } catch (x) {}
            return false;
          }
        } else FM.addMediaLayer(loaded);
        landed.set(flight, ++clock);
        return true;
      } catch (err) {
        if (FM.toast) FM.toast('Could not open that file');
        return false;
      } finally {
        inFlight.delete(flight);
        FM._importing = Math.max(0, (FM._importing || 1) - 1);
        if (preparing && --preparingNow <= 0) {   // take "Preparing…" down once NO tile is still preparing — unless something has already said something else
          preparingNow = 0;
          const t = document.getElementById('toast');
          if (t && t.textContent === PREPARING && FM.hideToast) FM.hideToast();
        }
      }
    },

    // Thumbnail for the grid. Cached in memory, then IDB, and only decoded as a last resort.
    // opts.px (#1273 A2r): the tile's longer side in device pixels, which the picture's SHORTER side is made to; see THUMB_PX above.
    /* #1273 (phase 2's pictures, 4 Dec): an ask is served today's 200 px picture only where that picture's SHORTER side covers it.
       An ask of 200 or less used to take today's picture whatever its shape, and today's picture is 200 on its LONGER side: on a
       computer at 1x a 9:19.5 screenshot's was 92 x 200 in a 114 px tile, blown up 1.24 times (1.86 at Windows' 150 %, the clip
       1.52). A caller that asks nothing gets exactly today's picture, as before. */
    async getThumb(mid, opts) {
      const ask = opts && +opts.px > 0 ? Math.min(THUMB_MAX, Math.round(+opts.px)) : 0;
      if (ask && ask > todayShort(mid)) return bigThumb(this, mid, ask);
      if (memThumb.has(mid)) return memThumb.get(mid);
      const e = readIndex().find(x => x.mid === mid);
      if (!e) return null;
      if (this.isAudio(e)) return null;   // no picture to grab — don't decode a whole song for a blank tile
      const cached = await FM.storage.readMedia(THUMB + mid);
      if (typeof cached === 'string' && cached) { memThumb.set(mid, cached); return cached; }
      const url = await drawThumb(this, mid, e, THUMB_PX);
      if (url) { memThumb.set(mid, url); FM.storage.writeMedia(THUMB + mid, url); }
      return url;
    },

    /* Write back what a decode just taught us about a backfilled entry, so the guess above becomes a
       fact. A backfilled row has w:0/h:0 and no idea whether it is a clip or a song; the moment its
       file is actually loaded we know both. Songs land back under Audio, clips keep their real size.
       Only ever touches rows that still have no dimensions, so a real import is never rewritten. */
    _learn(mid, width, height) {
      const list = readIndex();
      const e = list.find(x => x.mid === mid);
      if (!e || e.fp !== '' || (e.w && e.h)) return false;
      const isSong = !(width > 0 && height > 0);
      e.w = width || 0; e.h = height || 0; e.audio = isSong;
      writeIndex(list);
      return true;
    },

    remove(mid) {
      writeIndex(readIndex().filter(e => e.mid !== mid));
      memThumb.delete(mid); memBig.delete(mid);
      if (FM.storage && FM.storage.removeMedia) { FM.storage.removeMedia(THUMB + mid); FM.storage.removeMedia(BIG + mid); }
      // the blob itself is left alone — pruneOrphans collects it if no project still uses it. A tile keyed at
      // a shared 'lib:' copy leaves that copy behind for good: clips in any project point at it (queue 915).
    },

    // How much history is remembered, split the way the Add menu splits it: songs are one tab, clips
    // and photos are another. Settings labels its two Clear buttons from this, so you can see what a
    // press is about to forget without opening the Add menu to count tiles.
    counts() {
      let audio = 0, visual = 0;
      readIndex().forEach(e => { if (FM.mediaLib.isAudio(e)) audio++; else visual++; });
      return { audio: audio, visual: visual, total: audio + visual };
    },

    // Forget imported files. `kind` is 'audio' | 'visual', or nothing for the lot. Returns how many
    // entries went, so a caller can say so.
    //
    // What this does NOT do is delete your media. An entry is a POINTER at a blob some project's layer
    // already owns (see the header) — dropping the pointer only takes away the one-tap shortcut. Any
    // project using that file keeps it, because pruneOrphans keeps every key a project references;
    // a blob no project references is collected on the next sweep, which is what you wanted anyway if
    // you are clearing the history. Nothing here can reach into a project and empty a layer.
    clear(kind) {
      const list = readIndex();
      const goes = e => !kind || (FM.mediaLib.isAudio(e) ? 'audio' : 'visual') === kind;
      const gone = list.filter(goes);
      gone.forEach(e => {
        memThumb.delete(e.mid); memBig.delete(e.mid);
        if (FM.storage && FM.storage.removeMedia) { FM.storage.removeMedia(THUMB + e.mid); FM.storage.removeMedia(BIG + e.mid); }
      });
      writeIndex(list.filter(e => !goes(e)));
      return gone.length;
    },

    // One-time sweep so the library isn't empty on the day it ships: every media layer in every
    // stored project becomes an entry, pointing at the blob that layer already owns.
    /* Heal an index that backfill already poisoned, once. Targets `fp === ''` — backfill's own
       marker — so it CANNOT touch a real import, which always carries a fingerprint from add(). That
       is what makes this safe: a genuine song imported normally has audio:true and a real fp, and is
       never considered here. Entries that really are songs get corrected back by getThumb the first
       time their tile is drawn. */
    repairBackfilled() {
      try { if (localStorage.getItem('fm.medialibAudioFix')) return 0; } catch (e) { return 0; }
      const list = readIndex();
      let n = 0;
      list.forEach(e => {
        if (!e || e.fp !== '' || e.kind === 'image') return;
        if (e.audio !== undefined) return;
        e.audio = false; n++;
      });
      if (n) writeIndex(list);
      try { localStorage.setItem('fm.medialibAudioFix', '1'); } catch (e) {}
      return n;
    },

    /* …and the same repair for rows ALREADY written the wrong way (#686). An explicit `audio: true`
       wins over every heuristic, by design, so a video misfiled once stays misfiled for good — his
       library can already contain them. Same one-time-flag shape as repairBackfilled above, and it
       decodes nothing: a stored name ending .mp4/.mov/.webm is enough to know the row is wrong,
       and no real song has ever had one. */
    repairMisfiledVideos() {
      try { if (localStorage.getItem('fm.medialibVidFix')) return 0; } catch (e) { return 0; }
      const list = readIndex();
      let n = 0;
      list.forEach(e => {
        if (!e || e.audio !== true) return;
        const nm = e.name || '', ty = e.type || '';
        if (/^audio\//i.test(ty)) return;   // stated audio outranks any extension — see add() on .webm
        if (!(/^video\//i.test(ty) || /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(nm))) return;
        e.audio = false; n++;
      });
      if (n) writeIndex(list);
      try { localStorage.setItem('fm.medialibVidFix', '1'); } catch (e) {}
      return n;
    },

    backfill() {
      try { if (localStorage.getItem('fm.medialibFilled')) return; } catch (e) { return; }
      const list = readIndex();
      const known = new Set(list.map(e => e.key));
      const found = [];
      for (let i = 0; i < localStorage.length; i++) {
        const lk = localStorage.key(i);
        if (!lk || lk.indexOf('fm.proj.') !== 0) continue;
        let doc = null;
        try { doc = JSON.parse(localStorage.getItem(lk)); } catch (e) { continue; }
        if (!doc || !Array.isArray(doc.layers)) continue;
        doc.layers.forEach(l => {
          if (!l || (l.type !== 'video' && l.type !== 'image')) return;
          if (known.has(l.id)) return;
          known.add(l.id);
          found.push({
            mid: newMid(), key: l.id, fp: '',
            name: l.name || (l.type === 'video' ? 'Video' : 'Photo'),
            /* audio:false EXPLICITLY (BUG-HUNT: "the whole pre-existing video library is filed under
               Add → Audio as songs"). backfill reads layer JSON, never the file, so it hardcodes
               w:0/h:0 — and isAudio() infers "song" from exactly that shape, so every clip the user
               ever placed vanished from the Media tab and reappeared under Audio with a music note.
               It cannot tell a clip from a song here (an mp3 rides the video path as a 0x0 <video>,
               and the live media record isAudioOnly needs is not loaded for a closed project), so it
               states the common case and getThumb heals the rest on first view. */
            kind: l.type, audio: false, w: 0, h: 0, dur: l.duration || 0, size: 0,
            added: (l._added || 0) || Date.now() - 1,
          });
        });
      }
      if (found.length) writeIndex(found.concat(list));
      try { localStorage.setItem('fm.medialibFilled', '1'); } catch (e) {}
    },
  };

  // Resolve once the element actually has a frame to draw. Seeks a touch past 0 (the very first
  // frame of a fade-in is often black anyway), and never hangs the grid: 3s and it gives up.
  function frameReady(el) {
    if (!el) return Promise.resolve(false);
    if (el.readyState >= 2) return Promise.resolve(true);   // HAVE_CURRENT_DATA
    return new Promise(res => {
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        clearTimeout(timer);
        el.removeEventListener('seeked', finish);
        el.removeEventListener('loadeddata', finish);
        res(el.readyState >= 2);
      };
      const timer = setTimeout(finish, 3000);
      el.addEventListener('seeked', finish, { once: true });
      el.addEventListener('loadeddata', finish, { once: true });
      try { el.currentTime = Math.min(0.1, (el.duration || 1) / 10); } catch (e) {}
    });
  }

  /* One entry's picture, N px on its longer side (or on its SHORTER side when `short`, #1273's bigThumb): its file decoded, a real
     frame waited for, and nothing cached here (the caller keeps it). What getThumb always did after its two caches missed. */
  async function drawThumb(lib, mid, e, N, short) {
    const file = await lib.getFile(mid);
    if (!file) return null;
    try {
      const loaded = e.kind === 'image' ? await FM.loadImageFile(file, { still: true }) : await FM.loadVideoFile(file);   // still: a tile needs one frame, not a GIF's every frame (queue 690)
      // loadVideoFile resolves at 'loadedmetadata' (readyState 1) — drawing a video that has no
      // decoded frame yet paints NOTHING, which used to bake a solid black tile into the cache
      // forever. Wait for a real frame first, and bail rather than cache a blank.
      const ok = e.kind === 'image' ? true : await frameReady(loaded.el);
      lib._learn(mid, loaded.width, loaded.height);   // backfilled rows learn what they actually are
      const url = ok ? makeThumb(loaded, N, short) : null;
      if (loaded.url) URL.revokeObjectURL(loaded.url);   // this element was only ever for the thumbnail
      return url;
    } catch (err) { return null; }
  }
  /* #1273: the shorter side of an entry's picture of today (200 px on its longer side, never bigger than its source), from the size
     its row records; a row with no size (a backfilled one) counts as square, which is how every ask of 200 or less was answered */
  function todayShort(mid) {
    const e = readIndex().find(x => x.mid === mid);
    const w = e ? +e.w : 0, h = e ? +e.h : 0;
    if (!(w > 0 && h > 0)) return THUMB_PX;
    const lo = Math.min(w, h), hi = Math.max(w, h);
    return Math.floor(Math.min(lo, THUMB_PX * lo / hi));
  }
  /* #1273 A2r: the picture for an ask of PX (up to 400) that today's picture does not cover, its SHORTER side PX, cached apart from
     today's (see THUMB_PX at the top): in memory, then under 'libthumb2:big:<mid>', where one made for at least that ask serves (an
     entry with no s, v18.71's { n, url }, never does); otherwise made for PX and kept, over whatever was there. */
  async function bigThumb(lib, mid, px) {
    const m = memBig.get(mid);
    if (m && typeof m.s === 'number' && m.s >= px) return m.url;
    const e = readIndex().find(x => x.mid === mid);
    if (!e || lib.isAudio(e)) return null;
    const cached = await FM.storage.readMedia(BIG + mid);
    if (cached && typeof cached.url === 'string' && cached.url && typeof cached.s === 'number' && cached.s >= px) { memBig.set(mid, cached); return cached.url; }
    const url = await drawThumb(lib, mid, e, px, true);
    if (url) { const v = { s: px, url: url }; memBig.set(mid, v); FM.storage.writeMedia(BIG + mid, v); }
    return url;
  }

  /* N px JPEG from a loaded media record (image element or a video with a decoded frame): N on its LONGER side, 200 unless asked,
     as every picture always was; or, with `short` (#1273's bigThumb), N on its SHORTER side and its longer side at most THUMB_LONG.
     Never bigger than the source either way. */
  function makeThumb(rec, n, short) {
    try {
      const src = rec.el;
      if (src && src.readyState !== undefined && src.readyState < 2) return null;   // belt and braces: a blank canvas must never reach the cache
      const sw = rec.width || src.videoWidth || src.naturalWidth || 0;
      const sh = rec.height || src.videoHeight || src.naturalHeight || 0;
      if (!sw || !sh) return null;
      const N = n || THUMB_PX;
      const c = document.createElement('canvas');
      const scale = short ? Math.min(N / Math.min(sw, sh), THUMB_LONG / Math.max(sw, sh), 1) : Math.min(N / sw, N / sh, 1);
      c.width = Math.max(1, Math.round(sw * scale));
      c.height = Math.max(1, Math.round(sh * scale));
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    } catch (e) { return null; }
  }
})(window.FM);
