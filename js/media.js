/* FreeMotion — Media registry.
 * Holds the live, non-serializable media objects (video/image elements, decoded audio)
 * keyed by layer id, separate from the scene document. Loading a file returns the
 * intrinsic metadata the scene needs (size, duration).
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const store = {};   // layerId -> { kind, el, width, height, duration, file, url, audioBuffer? }

  /* PINNED records are never swept. FM.media is keyed by layer id, but not every entry belongs to a
   * layer in FM.scene: js/fx-thumbs.js registers '_fxthumb*' entries for layers that live in its own
   * private sample scene, so a sweep that only asks "is this id in the scene or in history" would
   * free them and every effect thumbnail would break. Found exactly that way — a mutation run showed
   * the filters tab falling back to the same picture sixteen times.
   * An explicit pin rather than a naming convention: '_' prefixes are a habit, and the next module to
   * park a record here will not know about the habit. */
  const pinned = new Set();

  /* GIVE BACK WHAT A RECORD IS HOLDING.
   *
   * `set()` used to be a bare assignment, and ALL the teardown lived in `remove()` — which
   * "Replace media…" never calls. It captures the outgoing record, clears its frame cache and audio
   * graph, then assigns the new one straight over the top and drops the old on the floor with its blob
   * URL still valid. The old <video> still has that URL as its src, so the browser keeps the entire
   * source file resident; if the timeline had ever drawn a waveform for that clip, its decoded audio is
   * still there too — roughly 46MB per stereo minute. Nothing ever frees any of it: not deleting the
   * layer, not switching projects, not closing it. Audition four takes for one slot on a phone and that
   * is hundreds of megabytes of unreleasable memory, which is what kills mobile Safari mid-edit.
   *
   * Revoking the URL is not enough on its own — an element still pointing at a blob keeps its decode
   * buffers, which is the same lesson the v8.44 media-release work recorded. So the element is detached
   * as well, and `remove()` now goes through here too rather than doing half of it.
   *
   * NEVER FREE A RECORD SOMETHING ELSE IS STILL USING. Records are keyed by layer id and today every
   * path stores a fresh one, but that is a property of the callers, not a guarantee — and a wrongly
   * freed record is a clip that silently goes blank. So a record still reachable under another id is
   * left completely alone. */
  function sharedElsewhere(rec, exceptId) {
    if (!rec) return false;
    for (const k in store) { if (k !== exceptId && store[k] === rec) return true; }
    return false;
  }
  function release(rec, id) {
    if (!rec || sharedElsewhere(rec, id)) return false;
    /* MARKED, so work already queued for it can stand down (queue 690, hunt f). A filmstrip build queued
       for this clip before he left its project still ran, one at a time in the app's single strip queue,
       and waited out a 3 s "loadeddata" (or 500 ms a frame) on an element that will never load again —
       while the clips of the project he had just opened waited behind it as blank bars. js/frames.js
       reads this. Set before the src goes, so nothing can see an emptied element that is not marked. */
    rec._released = true;
    if (rec.url) { try { URL.revokeObjectURL(rec.url); } catch (e) {} }
    if (rec.el) {
      try { rec.el.pause(); } catch (e) {}
      try { rec.el.removeAttribute('src'); rec.el.load(); } catch (e) {}
    }
    if (rec.frameCache && FM.clearFrameCache) { try { FM.clearFrameCache(rec); } catch (e) {} }
    closeAnim(rec);   // an animated GIF's decoded frames (queue 690, HUNT-a) — the biggest thing an image record can hold
    rec.audioBuffer = null;
    rec._mixAudio = null;   // the export's own 48 kHz decode (queue 1172, js/exporter.js mixAudioOf) — as big as the one above
    return true;
  }
  FM._releaseMediaRecord = release;   // suite seam

  FM.media = {
    set(id, rec) {
      const prev = store[id];
      if (prev && prev !== rec) release(prev, id);   // whatever this displaces is freed, not orphaned
      store[id] = rec;
    },
    get(id) { return store[id]; },
    // Mark a record as owned by something other than the live scene, so the media GC leaves it alone.
    pin(id) { pinned.add(id); },
    isPinned(id) { return pinned.has(id); },
    remove(id) {
      release(store[id], id);   // was revoking the URL only, and leaving the element holding the blob
      delete store[id];
      pinned.delete(id);
    },
    all() { return store; },
  };


  /* A SPED-UP CLIP SOUNDS SPED UP (queue 916, clause 1). His answer, verbatim: "Idk if you speed
   * something up it should sound sped up. That simple".
   * `preservesPitch` defaults to TRUE, so a media element answers `playbackRate = 2` with a
   * time-stretcher: twice as fast, same pitch. The export has never worked that way — makeClipBuffer
   * resamples, so the same clip came out an octave up in the file (measured: a 440 Hz tone at 2x
   * exports at 880 Hz) while the preview played it at 440. The reversed preview (audio-play.js) and a
   * speed ramp's comment ("pitch/tempo follow the curve") already resample too, so the forward preview
   * was the one path out of step. Turning it off makes preview and file agree, and it is a property
   * of the ELEMENT, so every later rate write — a speed edit, a ramp driven by the tick, the preview-
   * rate menu — inherits it without each site having to remember. Every prefixed spelling, because
   * older Safari only knows `webkitPreservesPitch` and older Firefox `mozPreservesPitch`. */
  FM.pitchFollowsSpeed = function (el) {
    if (!el) return el;
    try { el.preservesPitch = false; } catch (e) {}
    try { el.webkitPreservesPitch = false; } catch (e) {}
    try { el.mozPreservesPitch = false; } catch (e) {}
    return el;
  };
  /* …EXCEPT AT 1x, WHERE A RATE CHANGE IS A SYNC TRIM AND NOT A SPEED (queue 690, audio hunt).
   * The playback tick holds each element to the transport by nudging playbackRate up to +-10% for a
   * second or so (js/app.js FM.mediaSyncPlan). That was designed when preservesPitch was on, so a nudge
   * was a time-stretch nobody could hear. With pitch following speed, the same nudge is a RESAMPLE: +10%
   * is the song 1.65 semitones sharp — measured 1.3 s of it after one 200 ms stall — and on his phone,
   * where the element falls behind constantly, songs kept going out of tune while he edited.
   * His rule (queue 916) was about SPEED: "if you speed something up it should sound sped up". A clip at
   * 1x has not been sped up, so it keeps its pitch through a trim; any other speed, or a preview rate
   * other than 1x, still resamples exactly as queue 916 asked. `base` is the rate the clip should play
   * at (its speed x the preview rate), not the trimmed rate — the trim is the thing being hidden.
   * Written only when it changes, because the tick calls this every frame. */
  FM.pitchForRate = function (el, base) {
    if (!el) return el;
    const keep = Math.abs((base || 1) - 1) < 1e-4;
    const now = el.preservesPitch !== undefined ? el.preservesPitch : el.webkitPreservesPitch;
    if (now === keep) return el;
    try { el.preservesPitch = keep; } catch (e) {}
    try { el.webkitPreservesPitch = keep; } catch (e) {}
    try { el.mozPreservesPitch = keep; } catch (e) {}
    return el;
  };

  /* Load a video file -> { kind:'video', el, width, height, duration, url } */
  FM.loadVideoFile = function (file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const el = document.createElement('video');
      FM.pitchFollowsSpeed(el);   // queue 916 — see above: the preview's pitch follows speed, like the export
      el.src = url;
      el.muted = true;            // preview is muted; export decodes audio separately
      el.playsInline = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      let settled = false;
      // A file that fires NEITHER 'loadedmetadata' NOR 'error' leaves this promise pending for the
      // life of the page, and every importer AWAITS it — so the import does nothing at all, with no
      // layer, no error and no message. That reads as "the app is broken", which is the one thing a
      // failure must never look like. Bounded, so an unreadable file becomes a NAMED failure that
      // handleFiles() already knows how to show.
      const metaTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { URL.revokeObjectURL(url); } catch (e) {}
        reject(new Error('Could not read “' + file.name + '”. The browser never reported its size or length.'));
      }, 20000);
      /* `trustOverride` — THE DECODE IS THE TRUTH FOR AN AUDIO FILE, NOT A SECOND OPINION (queue 96).
       * `Math.max(own, override)` was written for the direction queue 72 had a file for: a VBR mp3 whose
       * missing Xing header makes the browser UNDER-estimate (liar.mp3 claims 11.2s, is really 26.4s),
       * where taking the larger is exactly right and a failed decode can never shorten a clip.
       * 🚨 **THE OPPOSITE DIRECTION WAS NEVER TESTED, BECAUSE NOBODY HAD A FILE THAT DID IT** — the
       * entry says so: *"the app cannot MAKE an mp3 to test with"*. One built by hand from raw MPEG-1
       * Layer III frames does: Chrome accepts it, plays it, and reports **29.439s for a file that is
       * really 10.449s**. MEASURED: the decoder answered **10.448875s in 15ms** — right, and fast — and
       * `Math.max` threw it away. The clip was born **19 seconds longer than the sound in it**, and the
       * project with it, so the tail is silence the user cannot explain and a playhead parked in it
       * plays nothing. That is *"adding a song is really buggy and sometimes will not play at all"*.
       * So: when the decode SUCCEEDS it wins outright, in either direction. When it returns nothing —
       * it is bounded by a size ceiling and wrapped in a try/catch — the old rule applies unchanged, so
       * the v12.36 guarantee that a clip can never be born with no length is untouched. */
      const finish = (override, trustOverride) => {
        if (settled) return;
        settled = true;
        clearTimeout(metaTimer);
        const own = (isFinite(el.duration) && el.duration > 0) ? el.duration : 0;
        const dec = (isFinite(override) && override > 0) ? override : 0;
        resolve({
          kind: 'video', el, url, file,
          width: el.videoWidth, height: el.videoHeight,
          duration: (trustOverride && dec) ? dec : Math.max(own, dec),
        });
      };
      el.addEventListener('loadedmetadata', async () => {
        const meta = el.duration;
        const bogus = !isFinite(meta) || isNaN(meta) || meta === 0;   // MediaRecorder webm: Infinity until forced
        if (bogus) {
          finish(await FM._bogusDuration(el, file));
        } else if (!el.videoWidth) {
          /* AUDIO-ONLY: TRUST THE DECODE, NOT THE CONTAINER (queue 72). A VBR mp3 whose Xing/VBRI
           * header is missing or clobbered — a stream rip, a concatenation, a tag editor that ate the
           * info frame — makes the browser ESTIMATE the length from the first frame's bitrate. That
           * estimate is finite and positive, so the old guard waved it through, addMediaLayer turned
           * it into layer.duration (js/app.js:1268), and the clip was born shorter than the song with
           * the tail simply gone. It is the only one of queue 72's two causes that really loses audio.
           *
           * I tried the seek-past-the-end trick here first, because that is what the bogus branch
           * above already does, and MEASURED it against a fixture that is 26.384s long and claims
           * 11.210s: the seek recovered only 13.453s and cost 600ms. Decoding at 8kHz returned
           * 26.384s exactly, in 25ms — right, and 24x cheaper. The decode is not extra work either;
           * getWaveform performs the same one lazily a moment later and the result is cached on the
           * record, so this mostly moves it earlier.
           *
           * Bounded three ways: only for audio, only under the waveform's own size ceiling, and inside
           * a try/catch that falls back to the container figure. Whichever is LARGER wins, so a decode
           * that learns nothing can never SHORTEN a clip.
           * ⚠️ AND THE DECODE NOW WINS IN BOTH DIRECTIONS — see the note on `finish`. Until v13.88
           * this passed its answer into a Math.max, which is right for a file that under-claims and
           * silently wrong for one that over-claims by 19 seconds. */
          finish(await FM._audioDurationFromDecode(file), true);
        } else {
          finish();
        }
      }, { once: true });
      el.addEventListener('error', () => { if (settled) return; settled = true; clearTimeout(metaTimer); try { FM.saveBlankClipReport({ file: file, el: el }, FM.blankClipFacts({ file: file, el: el }), 'refused at load: the browser raised an error before metadata (queue 129)'); } catch (e3) {} try { URL.revokeObjectURL(url); } catch (e2) {} reject(new Error('Could not load video: ' + file.name)); }, { once: true });   // failed imports must not pin the whole file blob for the page lifetime
    });
  };

  /* ASK THE FILE ITSELF HOW LONG IT IS, by decoding it at 8kHz (queue 72, reused by queue 96).
   * Pulled out of the audio branch below so BOTH duration paths can use it — see the note in the
   * bogus branch for why that matters. Bounded the same three ways it always was: audio only, under
   * the waveform's size ceiling, and inside a try/catch, so a file it cannot read costs nothing and
   * returns 0 rather than throwing into an import. */
  /* HOW LONG IS A FILE WHOSE ELEMENT WILL NOT SAY? (queue 96.)
   * `loadedmetadata` can report Infinity, NaN or 0 — MediaRecorder webm always does until you seek it,
   * and a VBR mp3 with a missing Xing header can too. Pulled out as its own function because the
   * element's behaviour is the one thing that cannot be synthesised in a test: Chromium recovers a
   * correct length from every malformed WAV that can be built in the browser, so the only way to drive
   * this path is to hand it an element that lies. That is what the suite does.
   *
   * ⚠️ AUDIO ASKS THE DECODER FIRST, and that is the fix. This branch was written for webm and applied
   * its seek-to-the-end trick to everything, including audio — where queue 72 had ALREADY measured the
   * trick as worse and slower: on a 26.384s fixture it recovered 13.453s in 600ms, against an 8kHz
   * decode returning 26.384s exactly in 25ms.
   * The part that loses the song is what happened when the trick landed nothing: after 1500ms this
   * resolved 0, and the element's own figure is bogus too, so the record carried **duration 0**,
   * addMediaLayer made a clip with no length, and pressing play did nothing whatsoever. That is his
   * report word for word — *"it's really buggy and won't even play at all sometimes, and it's the only
   * thing in the timeline"* — and "sometimes" is exactly right, because whether the seek trick lands
   * depends on how quickly the file decodes. */
  FM._bogusDuration = function (el, file) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => { if (settled) return; settled = true; resolve((isFinite(v) && v > 0) ? v : 0); };
      const seekTrick = () => {
        let best = 0;
        const cleanup = () => {
          el.removeEventListener('durationchange', onResolve);
          el.removeEventListener('timeupdate', onResolve);
          el.removeEventListener('seeked', onResolve);
        };
        function onResolve() {
          if (isFinite(el.duration) && el.duration > best) best = el.duration;
          if (isFinite(el.duration) && el.duration > 0) { cleanup(); try { el.currentTime = 0; } catch (e) {} done(best); }
        }
        el.addEventListener('durationchange', onResolve);
        el.addEventListener('timeupdate', onResolve);
        el.addEventListener('seeked', onResolve);
        try { el.currentTime = 1e7; } catch (e) {}
        setTimeout(() => { cleanup(); try { el.currentTime = 0; } catch (e) {} done(best); }, 1500);   // never hang
      };
      if (!el.videoWidth) {
        FM._audioDurationFromDecode(file).then((d) => { if (d > 0) done(d); else seekTrick(); });
        return;
      }
      seekTrick();
    });
  };

  FM._audioDurationFromDecode = async function (file) {
    if (!file || await FM.soundTooBig(file, WAVE_RATE)) return 0;
    try {
      const ab = await FM.decodeAudio(file, { rate: WAVE_RATE });
      if (ab && isFinite(ab.duration) && ab.duration > 0) return ab.duration;
    } catch (e) {}
    return 0;
  };

  /* ---- Repaint the preview when a clip becomes DECODABLE -----------------------------------------
   * The preview renders on demand — there is no idle loop — and the compositor SKIPS a video whose
   * element is below HAVE_CURRENT_DATA (readyState 2). loadVideoFile resolves on 'loadedmetadata',
   * which promises the file's dimensions and NOTHING about a decoded frame, so the render that
   * follows an import can legitimately arrive too early and draw nothing. Without a listener for the
   * moment the frame arrives, nothing ever asks the canvas to try again: the clip sits in the
   * timeline at the right length, "visible" at the playhead, and the canvas stays black.
   *
   * Measured on v5.79, 390x844, with a 14s 1170x2532 clip held at HAVE_METADATA across the import:
   * preview ink 0.00% at import, 0.00% after 3s, and STILL 0.00% five seconds after readyState
   * reached 4 — renderScene frozen at 14 calls the whole time. Only a manual scrub brought it back
   * (99.94%). On a fast machine the timeline's filmstrip build happens to seek the element and its
   * 'seeked' events hide the hole; a phone decoding a big clip is exactly the case where it doesn't.
   *
   * 'seeked' cannot cover this on its own: seeking an element to the time it is ALREADY at fires no
   * event, which is precisely the first clip of a project (playhead 0, clip starts at 0).
   *
   * 'loadeddata' is the exact complement of the compositor's gate — it fires when readyState reaches
   * 2. 'canplay' is the belt to its braces. Added ALONGSIDE each call site's existing 'seeked'
   * listener rather than replacing it, so nothing that works today changes. */
  /* How long a clip may sit without producing a single frame before we admit it is not going to
   * (queue 129). Generous, because a phone decoding a big file is slow — but bounded, because the
   * alternative is the app waiting forever and saying nothing. Exposed so the suite can shorten it;
   * a fifteen-second sleep in a test is not a test. */
  FM.decodeWait = 15000;

  /* ═══ SAY "H.265" AT IMPORT, NOT AFTER FIFTEEN SECONDS OF NOTHING (queue 129).
   *
   * What shipped at v7.62 was right and incomplete. It waits `decodeWait` for a frame, then toasts
   * "No picture … this browser can't decode it" — and puts THE PART THAT HELPS ("re-export as H.264,
   * or open it in Safari") in `console.warn`. He reported this from a phone, twice. **He is never
   * going to see a console line**, so the app knew the answer and still did not tell him.
   *
   * Both halves are fixable without waiting on him:
   *  · The wait. When the browser says outright that it cannot decode HEVC, and the file's own bytes
   *    carry the `hvc1`/`hev1` sample-entry tag, there is nothing to wait FOR — that clip will never
   *    produce a frame. Say so at once.
   *  · The advice. The toast is tappable now (v11.83), so the fix can live one tap away instead of
   *    in a console.
   *
   * ⚠️ BOTH CONDITIONS ARE REQUIRED, and that is deliberate. Guessing "this is probably H.265" from a
   * filename, or from the browser's capabilities alone, would put a confident wrong diagnosis on
   * screen for any clip that failed for some other reason — worse than the silence it replaces. If
   * either check is unsure, nothing happens here and the existing fifteen-second path runs exactly as
   * before. */
  let _hevcOK = null;
  /* THE DECISION, SEPARATED FROM THIS MACHINE'S CODECS (queue 486). The first test for this could not
     fail: it asked the real browser, and the suite's browser has no H.265 at all, so every branch sat
     idle and a mutation putting the bug straight back went unnoticed. Given a `canPlayType`-shaped
     function, this returns the answer — so the suite can hand it a FAKE Chromium (says "" to a bare
     fourcc, "probably" to a full codec string) and assert what the app concludes, on any machine. */
  FM._hevcFromProbe = function (canPlayType) {
    const PROBES = [
      'video/mp4; codecs="hvc1"',                 // Safari answers these two…
      'video/mp4; codecs="hev1"',
      'video/mp4; codecs="hvc1.1.6.L93.B0"',      // …Chromium needs these. Main profile, level 3.1
      'video/mp4; codecs="hev1.1.6.L93.B0"',
      'video/mp4; codecs="hvc1.2.4.L120.B0"',     // Main 10 — iPhone HDR
      'video/mp4; codecs="hev1.2.4.L120.B0"'
    ];
    return PROBES.some(c => !!canPlayType(c));
  };

  FM.canDecodeHEVC = function () {
    if (_hevcOK !== null) return _hevcOK;
    let ok = false;
    try {
      const v = document.createElement('video');
      /* ⚠️ ASK WITH THE FULL CODEC STRING, NOT THE BARE FOURCC (queue 486).
         `hvc1` and `hev1` are the two sample-entry flavours, and asking for them by name alone is what
         this used to do. Safari answers that question. CHROMIUM DOES NOT — it treats a bare HEVC fourcc
         as under-specified and returns "", which is the same answer it gives for a codec it has never
         heard of. MEASURED in Chrome on this Mac: "hvc1" -> "", while "hvc1.1.6.L93.B0" -> "probably",
         and navigator.mediaCapabilities reports supported AND powerEfficient, i.e. hardware decode.
         So the old probe returned false on a browser that plays H.265 perfectly, and importing an
         ordinary iPhone clip accused it of being unplayable and told him to re-export it or switch to
         Safari. The two profiles below are the ones a phone actually produces: Main (an ordinary
         recording) and Main 10 (anything shot in HDR). The bare pair stays first for Safari. */
      ok = FM._hevcFromProbe(c => v.canPlayType(c));
    } catch (e) { ok = false; }
    _hevcOK = ok;
    return ok;
  };

  /* Look for the HEVC sample-entry fourcc in the file's own bytes. Head AND tail, because an iOS
   * recording is written with its moov at the END (it is being appended to while you record), which
   * is precisely the case this exists for — a head-only sniff would miss every screen recording and
   * find only the files that were never the problem. */
  const SNIFF_BYTES = 256 * 1024;
  FM.sniffHevc = async function (file) {
    if (!file || !file.slice || !file.size) return false;
    const look = async (blob) => {
      const buf = new Uint8Array(await blob.arrayBuffer());
      // 'hvc1' = 68 76 63 31, 'hev1' = 68 65 76 31
      for (let i = 0; i + 3 < buf.length; i++) {
        if (buf[i] !== 0x68) continue;
        if (buf[i+1] === 0x76 && buf[i+2] === 0x63 && buf[i+3] === 0x31) return true;
        if (buf[i+1] === 0x65 && buf[i+2] === 0x76 && buf[i+3] === 0x31) return true;
      }
      return false;
    };
    try {
      if (await look(file.slice(0, Math.min(SNIFF_BYTES, file.size)))) return true;
      if (file.size > SNIFF_BYTES) return await look(file.slice(Math.max(0, file.size - SNIFF_BYTES)));
      return false;
    } catch (e) { return false; }   // unreadable → unsure → say nothing
  };

  /* WHAT WE ACTUALLY KNOW ABOUT A BLANK CLIP (queue 129, 27 Aug).
   * Ezra was asked for months whether his file was .mov or .mp4 so the cause could be narrowed. His
   * answer: **"I have no idea"** — which is fair, and which means asking was always the wrong move.
   * Everything needed is already in hand at import, so the app reports it instead of him.
   * ⚠️ This exists because `hevcAdvice()` ASSERTS H.265 on a path where nothing confirmed it. That
   * diagnosis was measured on 27 Aug and does not hold up: this browser reports H.265 as "probably"
   * playable while refusing `video/quicktime` outright — so a blank .mov would be blamed on the codec
   * when the container is the likelier culprit. A guess stated as fact sends him re-exporting for
   * nothing. */
  /* ⚠️ THE BROWSER'S OWN STATED REASON WAS BEING THROWN AWAY (queue 129, 28 Aug). This read only
   * `rec.file` — name, type, extension, canPlayType — all of which are guesses from the OUTSIDE. The
   * element knows why it refused the file and says so in `el.error.code`, and that one number is what
   * separates the entry's two live theories: **MEDIA_ERR_DECODE (3) means the container parsed and the
   * CODEC was refused; MEDIA_ERR_SRC_NOT_SUPPORTED (4) means the CONTAINER was.** Repo-wide `el.error`
   * was read in exactly one place (js/exporter.js) as a truthiness guard, and `MEDIA_ERR_*` appeared
   * nowhere at all. A NULL error is itself a fact worth printing — "the decode produced nothing and the
   * element raised no error" is a different situation from a refusal, and the difference matters. */
  const MEDIA_ERR = { 1: 'ABORTED', 2: 'NETWORK', 3: 'DECODE', 4: 'SRC_NOT_SUPPORTED' };
  FM.blankClipFacts = function (rec) {
    const f = rec && rec.file;
    const name = String((f && f.name) || 'that clip');
    const type = (f && f.type) || 'unknown';
    let can = 'unknown';
    try {
      const v = document.createElement('video');
      can = (type && type !== 'unknown') ? (v.canPlayType(type) || 'no') : 'unknown';
    } catch (e) {}
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
    // Guarded: the suite's stand-in elements are plain objects with no `error` property at all.
    let err = null, errText = 'none raised';
    try {
      err = (rec && rec.el && rec.el.error) || null;
      if (err) errText = (MEDIA_ERR[err.code] || ('code ' + err.code)) + (err.message ? ': ' + err.message : '');
    } catch (e) { errText = 'unreadable'; }
    return { name: name, ext: ext, type: type, canPlay: can,
             errCode: err ? err.code : 0, err: errText,
             line: name + ': type "' + type + '", extension .' + (ext || '?') +
                   ', browser says canPlayType: "' + can + '", element error: ' + errText + '.' };
  };

  /* ═══ WHAT THIS BROWSER WILL ACTUALLY ACCEPT — asked of the device it matters on ════════════════
   * Queue 129 measured this table by hand on 27 Aug and the measurement is the most useful thing in
   * the entry: H.265 came back "probably" while `video/quicktime` came back NOT SUPPORTED AT ALL —
   * which points at the CONTAINER rather than the codec and needs a completely different fix.
   * ⚠️ AND IT SETTLES NOTHING, because it was measured in Chrome and his phone runs a Safari-based
   * PWA, where the two are roughly reversed. Codec support is per-browser, so a table taken here
   * cannot speak for there. Asked on HIS device it is the whole answer. */
  FM.codecSupport = function () {
    /* THE BARE TAGS LIE (queue 129, found by the #778 audit — the #486 bug one function down). Chromium answers "" to
       codecs="hvc1" and "probably" to "hvc1.1.6.L93.B0" on the same machine that just decoded the file; FM._hevcFromProbe
       above already knows that and asks with the full profile strings. This table asked the bare ones and reported a
       confident NO — the "whole answer" this entry sent him to fetch was wrong before it left the phone. A bare "" for
       video/quicktime is not proof of a container refusal either; the row says so. */
    const rows = [
      ['H.265 hvc1 Main', 'video/mp4; codecs="hvc1.1.6.L93.B0"'],
      ['H.265 hev1 Main', 'video/mp4; codecs="hev1.1.6.L93.B0"'],
      ['H.265 hvc1 Main10', 'video/mp4; codecs="hvc1.2.4.L120.B0"'],
      ['H.264 avc1', 'video/mp4; codecs="avc1.42E01E"'],
      ['mp4 generic', 'video/mp4'],
      ['quicktime (.mov, bare: "" here is not a refusal)', 'video/quicktime'],
    ];
    const v = document.createElement('video');
    let any = '?';
    try { any = FM._hevcFromProbe ? (FM._hevcFromProbe(function (c) { return v.canPlayType(c); }) ? 'yes' : 'NO') : '?'; } catch (e) {}
    return ['H.265 (any profile): ' + any].concat(rows.map(function (r) {
      let can = '?', mse = '?';
      try { can = v.canPlayType(r[1]) || 'NO'; } catch (e) {}
      try { mse = (window.MediaSource && MediaSource.isTypeSupported) ? String(MediaSource.isTypeSupported(r[1])) : 'n/a'; } catch (e) { mse = 'n/a'; }
      return r[0] + ': "' + can + '" (MSE ' + mse + ')';
    })).join('  ·  ');
  };

  /* ═══ AND IT IS WRITTEN DOWN, NOT ONLY FLASHED (queue 129) ═══════════════════════════════════════
   * The entry's remaining question is put to HIM: *"what does the FILE say — .mov or .mp4? A .mov
   * points at the container, an .mp4 at the codec, and the two need different fixes."*
   * ⚠️ THE APP ALREADY WORKS THAT OUT AND THROWS IT AWAY. `blankClipFacts` computes the extension,
   * the MIME type and `canPlayType` every time this happens, and sends them to a toast that vanishes
   * in 8 seconds and a `console.warn` nobody can read on a phone. He has reported this from a phone
   * TWICE. Asking a man for a fact your own code just calculated is the failure this project keeps
   * repeating — #215's warnings behind an overlay, #661's probe nobody could reach, #662's export
   * values with no readers. Same cure each time: write it where he can copy it. */
  FM.saveBlankClipReport = function (rec, facts, extra) {
    try {
      const rep = [
        'FreeMotion blank-clip report',
        'when       ' + new Date().toISOString(),
        'file       ' + facts.name + '   extension .' + (facts.ext || '?') + '   type "' + facts.type + '"',
        'browser    canPlayType "' + facts.canPlay + '"   element error: ' + facts.err,
        'extra      ' + (extra || 'none'),
        'codecs     ' + FM.codecSupport(),
        'device     ' + (navigator.userAgent || '').slice(0, 120),
      ].join('\n');
      localStorage.setItem('fm.lastBlankClip', rep);
    } catch (e) {}
  };

  /* The one message, in one place, so the toast and the console cannot drift apart. */
  FM.hevcAdvice = function () {
    return 'This looks like an iPhone screen recording (H.265). This browser cannot play H.265: ' +
           're-export it as H.264, or open FreeMotion in Safari, which can.';
  };

  FM.wireVideoRepaint = function (rec) {
    if (!rec || rec.kind !== 'video' || !rec.el || rec._repaintWired) return;
    rec._repaintWired = true;
    /* …but not while PLAYING (#202 H8). The playback tick renders every animation frame itself, and 'canplay' fires each time a
       playback stall clears, so this was a second full render in the same frame as the tick's own. The `arrived` mark below, which
       draws a clip that was being skipped as undecodable, is separate and still asks. */
    const repaint = () => { if (FM.requestRender && !FM.playing) FM.requestRender(); };
    rec.el.addEventListener('loadeddata', repaint);
    rec.el.addEventListener('canplay', repaint);
    /* ⚠️ A DECODE ERROR ARRIVING AFTER METADATA WAS SWALLOWED ENTIRELY (queue 129, 28 Aug).
     * `FM.loadVideoFile`'s own error listener is `{once:true}` and opens with `if (settled) return`,
     * and `finish()` sets `settled = true` on `loadedmetadata` — which is exactly the shape this whole
     * section is about: **the container parses, so metadata arrives and settles the load, and THEN the
     * decoder refuses the codec.** Nothing was listening for that, so the user sat through the full
     * 15-second `decodeWait` for a toast that never mentioned the error the browser had already
     * raised. Say it as soon as it happens, with the same facts line. */
    rec.el.addEventListener('error', () => {
      if (rec._blankSaid) return;
      rec._blankSaid = true;
      clearTimeout(rec._decodeTimer); rec._decodeTimer = 0;
      rec.undecodable = true;
      const facts = FM.blankClipFacts(rec);
      const nm = String((rec.file && rec.file.name) || 'that clip');
      const shortNm = nm.length > 16 ? nm.slice(0, 15) + '…' : nm;
      if (FM.toast) FM.toast('No picture from “' + shortNm + '”. Tap to see why', 8000,
                             () => { if (FM.toast) FM.toast('FreeMotion could not get a picture out of this file. ' + facts.line, 14000); });
      console.warn('FreeMotion BLANK CLIP FACTS (error event) — ' + facts.line);
      FM.saveBlankClipReport(rec, facts, 'decoder raised an error before any frame arrived');
      if (FM.requestRender) FM.requestRender();
    });

    /* ---- …AND SAY SO WHEN THE FRAME NEVER COMES (queue 129) ---------------------------------
     * Ezra, on a two-second screen recording, for the second time: "it still has the issue of being
     * on the timeline but not actually showing any video."
     *
     * There are two ways a clip can be present and blank, and only one of them was covered. If the
     * browser cannot read a video track AT ALL, videoWidth is 0, and js/app.js already catches that
     * and says "no picture — audio only". The other way has nothing watching it: the container parses
     * fine, so the file reports honest dimensions and a duration and lands on the timeline looking
     * completely normal — and then the DECODER cannot do anything with it, readyState never reaches
     * HAVE_CURRENT_DATA, and the compositor (which skips any video below that) draws nothing. Forever,
     * with no error, no toast and no console line. That is a screen recording all over: iOS records
     * H.265, and a browser without HEVC support parses the container happily and decodes none of it.
     *
     * The source is a blob: URL, so there is no network to be slow — nothing buffered after fifteen
     * seconds means the decoder is not going to produce anything, not that it is still trying.
     *
     * This does NOT throw the clip away. The audio may be perfectly good, and a clip the user can
     * still hear and trim is worth more than a refused import. It marks the record and tells them
     * what happened, which is the whole of the complaint: the app knew and did not say. */
    if (rec.el.readyState >= 2) return;
    let settled = false;
    /* A LATE FRAME STILL COUNTS (queue 399). Ezra: "I add a clip and make an edit but then load it again
       and it says my browser can't decode the image then the video goes blank."
       The `if (settled) return` here was the whole bug, and the shape of his report is what points at it:
       the clip decodes fine when he IMPORTS it and fails when he RELOADS. An unsupported codec would fail
       both times. What differs on a reload is that every video in the project decodes from cold at once,
       so one of them can take longer than the 15s budget — and once the timer had fired, `settled` was
       true, so the `loadeddata` that arrived a moment later hit this early return and `undecodable` stayed
       set FOREVER. The compositor skips a record marked undecodable, which is the blank video.
       So the flag is now a verdict that can be overturned by the evidence arriving late: the listeners are
       still attached (they are `once` per event, and neither has fired yet), and a frame landing at any
       point clears the mark and asks for a repaint. The toast has already been and gone, which is honest —
       it said no picture had arrived, and at the time none had. */
    const arrived = () => {
      const wasMarked = rec.undecodable === true;
      settled = true; clearTimeout(rec._decodeTimer); rec._decodeTimer = 0;
      rec.undecodable = false;
      if (wasMarked && FM.requestRender) FM.requestRender();   // it was being skipped; draw it now
    };
    rec.el.addEventListener('loadeddata', arrived, { once: true });
    rec.el.addEventListener('canplay', arrived, { once: true });

    /* THE EARLY, CERTAIN CASE (queue 129). Only when the browser has said it cannot decode HEVC AND
     * the file's bytes carry the tag — see the note by FM.sniffHevc for why both are required. The
     * sniff is async and deliberately not awaited: if it comes back after a frame has already
     * arrived, `settled` is true and nothing is said. It can only ever make the existing verdict
     * EARLIER and more specific, never different. */
    if (!FM.canDecodeHEVC() && rec.file) {
      FM.sniffHevc(rec.file).then(isHevc => {
        if (!isHevc || settled || !rec.el || rec.el.readyState >= 2) return;
        settled = true;
        clearTimeout(rec._decodeTimer); rec._decodeTimer = 0;
        rec.undecodable = true;
        rec.undecodableReason = 'hevc';
        const nm = String((rec.file && rec.file.name) || 'that clip');
        const shortNm = nm.length > 14 ? nm.slice(0, 13) + '…' : nm;
        if (FM.toast) FM.toast('“' + shortNm + '” is H.265. Tap to see the fix', 8000,
                               () => { if (FM.toast) FM.toast(FM.hevcAdvice(), 12000); });
        console.warn('FreeMotion: "' + nm + '" — ' + FM.hevcAdvice());
        if (FM.requestRender) FM.requestRender();
      });
    }

    rec._decodeTimer = setTimeout(async () => {
      rec._decodeTimer = 0;
      if (settled || !rec.el || rec.el.readyState >= 2 || rec._blankSaid) return;
      settled = true;
      rec._blankSaid = true;
      rec.undecodable = true;
      /* ⚠️ THE ONE FACT THAT DECIDES THIS ENTRY WAS NEVER GATHERED ON HIS DEVICE (queue 129, 28 Aug).
       * The sniff above is gated behind `!FM.canDecodeHEVC()` — deliberately, because that branch
       * ACCUSES, and accusing needs both the browser's refusal and the file's bytes to agree. **But his
       * phone is a Safari-based PWA, where `canDecodeHEVC()` is TRUE**, so on the exact device where
       * this happens the sniff never ran and the facts line he would be asked to send could not say
       * whether the file is H.265 — the only thing that separates the codec theory from the container
       * theory, since an .mp4 may be either.
       * Here it is a FACT, not an accusation: it runs unconditionally, it changes no verdict, it only
       * adds a line. The accusing gate above is untouched.
       * `settled` and the timer are cleared BEFORE the await, so nothing can race in behind it. */
      let hevcFact = '';
      try {
        if (FM.sniffHevc && rec.file) hevcFact = (await FM.sniffHevc(rec.file)) ? ' Bytes carry the H.265 tag.' : ' Bytes do NOT carry the H.265 tag.';
      } catch (e) { hevcFact = ''; }
      const nm = String((rec.file && rec.file.name) || 'that clip');
      // Same width budget as the audio-only toast next door: #toast shrink-fits inside ~190px at 380px.
      const shortNm = nm.length > 16 ? nm.slice(0, 15) + '…' : nm;
      /* The advice is one TAP away now rather than console-only (queue 129). He reported this from a
         phone twice; a console.warn was never going to reach him. */
      /* ⚠️ NOTHING HAS CONFIRMED H.265 ON THIS PATH — the sniff above is the one that can, and it did
         not fire. So say what is KNOWN and stop asserting a cause (queue 129). */
      const facts = FM.blankClipFacts(rec);
      facts.line += hevcFact;
      if (FM.toast) FM.toast('No picture from “' + shortNm + '”. Tap to see why', 8000,
                             () => { if (FM.toast) FM.toast(
                               'FreeMotion could not get a picture out of this file. ' + facts.line +
                               ' If it came from a screen recording, re-exporting it as H.264 usually fixes it.',
                               14000); });
      // The untruncated name and the actionable half, which will not fit in a phone toast.
      console.warn('FreeMotion BLANK CLIP FACTS — ' + facts.line);
      FM.saveBlankClipReport(rec, facts, 'no frame after ' + Math.round(FM.decodeWait / 1000) + 's' + hevcFact);
      console.warn('FreeMotion: "' + nm + '" gave no video frame after ' + Math.round(FM.decodeWait / 1000) +
                   's (readyState ' + rec.el.readyState + ', ' + rec.width + 'x' + rec.height + '). The container ' +
                   'parsed, so this is a codec the decoder will not take. Screen recordings are usually H.265/HEVC. ' +
                   'Re-exporting as H.264, or opening the project in Safari, is the usual fix.');
      if (FM.requestRender) FM.requestRender();
    }, FM.decodeWait);
  };

  /* ---- AN ANIMATED GIF MOVES (queue 690, HUNT-a) ------------------------------------------------
   * A GIF used to load into a detached <img> and nothing else. An image that is not in the page never
   * advances its animation, and drawImage of an animated image paints its first frame anyway — so a
   * reaction GIF or animated sticker he added sat frozen on frame 0, in the preview and in every export
   * (the exporter renders through the same FM.renderScene), and nothing said so.
   *
   * So the frames are decoded ONCE, on load, and kept on the record as `anim`: one bitmap per frame and
   * the time each one starts. The compositor picks the frame from the clip's own time (FM.animFrameAt),
   * looping, the way it already picks a reversed clip's frame out of its frame cache — so scrubbing, the
   * export and a speed change all agree with no clock of their own.
   *
   * THE DECODER IS PLAIN JS, NOT ImageDecoder, ON PURPOSE. ImageDecoder is WebCodecs, which iPhone Safari —
   * his device — has not shipped; a fix that only worked on the PC would leave his phone exactly where it
   * was. A GIF is a small format (LZW plus three disposal rules), so this is the same code on every
   * device, and the suite in Chrome runs what his phone runs.
   *
   * TWO CEILINGS, because decoded frames are w x h x 4 bytes EACH and mobile Safari kills a tab over its
   * bitmaps long before the phone is out of memory (the v4.70 lesson FM.frameCacheLimits encodes): at most
   * GIF_MAX_FRAMES frames, and half the device's frame-cache budget for all of them (80 MB on a phone,
   * never more than 160) — past that the frames are kept SMALLER (softer, never dropped), and the
   * compositor already samples a source by its real size (the crop path rescales by it). A reaction GIF
   * or a sticker is far inside it at full size. Anything the decoder cannot read leaves the picture
   * exactly as it was before this existed — the first frame — and says so, instead of failing the import. */
  const GIF_MAX_FRAMES = 1000;
  const MB = 1024 * 1024;
  function gifBudget() {
    const lim = (FM.frameCacheLimits && FM.frameCacheLimits().maxBytes) || 128 * MB;
    return Math.max(32 * MB, Math.min(160 * MB, lim / 2));
  }
  FM._gifBudget = gifBudget;   // suite seam (#860 hunt #6): the one-GIF figure

  /* #860 hunt #6, THE GIF HALF: ONE TOTAL FOR EVERY ANIMATED GIF'S DECODED FRAMES. gifBudget() was handed to EACH GIF, so ten big
   * GIF stickers held ten times it (about 1.6 GB of bitmaps on his PC at 160 MB each), and nothing gave any of it back until the
   * project was left. There is now one TOTAL for all of them (FM.gifFrameTotal: four of gifBudget() on the machines where the
   * preview frame caches get four of theirs, a fine pointer with the full 384 MB, which js/frames.js FM.previewFrameTotal decides
   * for both; gifBudget() itself everywhere else, a phone above all, where running out of memory is a crash), and no one GIF takes
   * more than gifBudget(), as before. decodeGifAnimation asks FM.gifFrameShare how many bytes a new GIF may decode into, and a
   * GIF that needs less than that takes less, as it always did.
   *
   * THE RULE.
   *   1. Counted: every GIF record the open scene holds (a layer whose record has decoded frames; split halves share one record and
   *      count once), every decode still running (its ask, held in gifAsks until that decode ends, so two at once cannot both take
   *      the whole room), and the asker. fair = total / that count, never more than gifBudget(). A deleted GIF that still holds its
   *      frames for an undo takes up room too, though no share of it (#1238).
   *   2. A new GIF may take all the room that is left (the total less what 1 holds), up to gifBudget(). The frames of a GIF already
   *      decoded are never given back or thinned (4), so holding a newcomer to fair while that room sits unused would only make it
   *      softer for nothing (the video half lends its room the same way, review F2). So one GIF alone decodes exactly as before,
   *      and on his PC four big ones do too.
   *   3. When the room left is under a quarter of fair, the new GIF still gets a quarter of fair: it always decodes, every frame,
   *      only smaller (k from its share, the way gifBudget() always made a big GIF softer, never shorter). The total then runs
   *      over by that quarter, once for each GIF that found it full: ten big GIFs on his PC hold 640 MB plus about 135 MB, against
   *      1.6 GB before. That is the price of 4, and it is bounded.
   *   4. A GIF ALREADY DECODED IS NEVER RE-DECODED, THINNED OR GIVEN BACK. Nothing decodes a GIF again after its load, so frames
   *      given back would leave it frozen on its first frame for the rest of the session (the queue 690 bug this decoder fixed),
   *      and dropping frames would change how it moves on screen. That is the rule for every GIF a layer of the scene holds.
   *   5. #1238: ONE HE DELETED GIVES ITS FRAMES BACK WHEN ANOTHER NEEDS THE ROOM. Its record stays for an undo, and it used to keep its
   *      frames there uncounted: on a phone every big sticker tried and deleted held up to 64 MB more, until the browser closed the
   *      page. Now a new GIF takes the room it lacks from those first, the longest undrawn first (gifMakeRoom), so it is as sharp as
   *      the first one was. The record and its file stay. When an undo puts the layer back, its frames are made again (FM.gifBack,
   *      asked for by the draw and waited for by an export and a still), and until they are, its first frame stands. The release path
   *      (FM.media.remove, the media sweep, leaving the project: closeAnim below) frees whatever the record still holds.
   *      A record is also without a layer while the layers it is loaded for are on their way: the GIFs of a duplicated group, of a template,
   *      of an imported project come in together after the last of them is read. So while such a load runs (FM._mediaBusy) one that was
   *      never drawn is left alone: it is counted, and not taken for a deleted one.
   * WHY IT CANNOT THRASH OR CLOSE A BITMAP IN USE. Only the frames of a record no layer of the scene holds are ever closed, so the
   * compositor can never draw a closed one; and only a record a layer does hold is decoded again, so two can never take the room
   * from each other in turn: each change of hands takes an undo or a redo of his.
   * WHY IT IS NOT THE VIDEO ACCOUNT'S TOTAL. One pool for both was weighed and left out: a preview frame cache can be thinned and
   * rebuilt (FM.requestPlay builds whatever is missing), a GIF's frames cannot (4), so in one pool the GIFs would be the part
   * that never gives back, and a reversed clip would be thinned to pay for a sticker it can never reclaim from, with the load
   * order (GIFs decode while the project loads, reverse caches warm after) deciding which. The two halves were also measured and
   * reviewed on their own numbers (r860d F1 to F3); one pool would change all of them, and on a phone one GIF would halve what
   * the first reversed clip gets. So they are separate totals with the same shape, from the same device test. */
  const gifAsks = new Set();
  function animBytes(a) { return (a && a.frames && a.width > 0 && a.height > 0) ? a.width * a.height * 4 * a.frames.length : 0; }
  FM.gifFrameTotal = function () {
    const per = gifBudget();
    const lim = FM.frameCacheLimits ? FM.frameCacheLimits() : null;
    if (!lim || !(lim.maxBytes > 0) || typeof FM.previewFrameTotal !== 'function') return per;
    return per * Math.max(1, Math.round(FM.previewFrameTotal(lim) / lim.maxBytes));
  };
  /* (review F1, F2) THE SAME GIF IS NOT ITS OWN RIVAL. A Split half, a Duplicate and a paste each decode a FRESH record of the file a
     layer already holds, so the account counted the original against its own copy, and a split sticker's tail came out at half the
     size of its head. A copy of a GIF the scene already holds decodes at that one's size (gifTwin), taking no share of its own, so
     the two always match. And Replace media, or its undo, does not count the record it is about to put away (`skip`). */
  /* (#860 hunt #6, review G7; the PM's call) …AND TWO DIFFERENT GIFS ARE NEVER ONE FILE. "The same GIF" used to mean the same name, size
     and type, so two stickers both called sticker.gif of one byte length were taken for one: the second decoded at the first's size,
     and the export, which keeps one copy per file, could draw ONE GIF's frames for BOTH layers in his file. Now it means the same
     CONTENT: a SHA-256 of every byte, taken once per Blob where a decode already holds the bytes, and kept in gifDigests. Every byte,
     not the first and last few KB: two GIFs cut from one source share the header, the palette, the first frames and the trailer and
     differ only in the middle, which is the realistic false match a partial hash keeps. Where crypto.subtle is missing (it needs a
     secure context) a full-length FNV-1a stands in. A file never hashed matches nothing but itself. */
  const gifDigests = new WeakMap();
  async function gifDigest(file, bytes) {
    if (!file || typeof file !== 'object') return null;
    if (gifDigests.has(file)) return gifDigests.get(file);
    let hex = null;
    try {
      if (window.crypto && crypto.subtle && typeof crypto.subtle.digest === 'function') {
        const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        hex = Array.prototype.map.call(d, x => (x < 16 ? '0' : '') + x.toString(16)).join('');
      }
    } catch (e) { hex = null; }
    if (!hex) { let h = 0x811c9dc5; for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); } hex = 'fnv' + (h >>> 0).toString(16) + ':' + bytes.length; }
    gifDigests.set(file, hex);
    return hex;
  }
  FM._gifDigest = gifDigest;   // suite seam (G7)
  function sameGifFile(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    const da = gifDigests.get(a), db = gifDigests.get(b);
    return !!(da && db && da === db);
  }
  function gifTwin(file, skip) {
    const layers = (FM.scene && FM.scene.layers) || [];
    for (const l of layers) {
      const m = (l && FM.media) ? FM.media.get(l.id) : null;
      if (m && m !== skip && !m._released && m.anim && !m.anim.gone && m.anim.width > 0 && sameGifFile(m.file, file)) return m;
    }
    return null;
  }
  FM._gifTwin = gifTwin;   // suite seam
  // The records that hold a GIF's frames: `here`, a layer of the open scene has them; `gone`, the deleted ones an undo would need (#1238); and the bytes of every one and of every decode running
  function gifsHeld(skip) {
    const here = new Set(), rest = new Set(), store = FM.media ? FM.media.all() : {};
    const ok = m => !!m && m !== skip && !m._released && !!m.anim && m.anim.frames.length > 0;
    ((FM.scene && FM.scene.layers) || []).forEach(l => { const m = l && FM.media ? FM.media.get(l.id) : null; if (ok(m)) here.add(m); });
    for (const id in store) { if (ok(store[id]) && !here.has(store[id]) && !FM.media.isPinned(id)) rest.add(store[id]); }
    const gone = new Set(Array.from(rest).filter(m => !(FM._mediaBusy && !m._gifDrawnAt)));   // the others are on their way in (5)
    let bytes = 0;
    here.forEach(m => { bytes += animBytes(m.anim); }); rest.forEach(m => { bytes += animBytes(m.anim); });
    gifAsks.forEach(a => { bytes += a.bytes; });
    return { here: here, gone: gone, bytes: bytes };
  }
  FM.gifFrameShare = function (skip) {
    const per = gifBudget(), total = FM.gifFrameTotal(), g = gifsHeld(skip);
    const fair = Math.min(per, Math.floor(total / (g.here.size + gifAsks.size + 1)));
    return Math.max(1, Math.floor(fair / 4), Math.min(per, total - g.bytes));
  };
  function gifMakeRoom(bytes, skip) {   // #1238, rule 5
    const g = gifsHeld(skip);
    let over = g.bytes + bytes - FM.gifFrameTotal();
    Array.from(g.gone).filter(m => m.file).sort((a, b) => (a._gifDrawnAt || 0) - (b._gifDrawnAt || 0)).forEach(m => {
      if (over <= 0) return;
      const a = m.anim;
      over -= animBytes(a);
      closeAnim(m);
      m.anim = { frames: [], starts: a.starts, total: a.total, width: a.width, height: a.height, gone: true };   // still a picture that moves, to whoever asks
    });
  }
  /* #1238: the frames of a GIF that gave them back, made again now that a layer of the scene holds it: a promise, or null when there is nothing to
     do. One decode at a time for each record; where it fails the GIF stays its first frame, said as a load that fails says it. */
  FM.gifBack = function (rec) {
    if (!rec || !rec.anim || !rec.anim.gone || rec._released) return null;
    if (rec._gifBack) return rec._gifBack;
    if (!((FM.scene && FM.scene.layers) || []).some(l => l && FM.media.get(l.id) === rec)) return null;
    return (rec._gifBack = decodeGifAnimation(rec.file).catch(e => { gifUnread(rec.file, e); return null; }).then(a => {
      rec._gifBack = null; rec.anim = a;
      if (rec._released) closeAnim(rec);
      else if (FM.requestRender) FM.requestRender();
    }));
  };
  FM.gifsBack = function (scene) {   // every one of them in `scene`, for a render that goes to a file (js/exporter.js mediaBack)
    const asks = new Set(((scene && scene.layers) || []).map(l => FM.gifBack(l && FM.media.get(l.id))).filter(Boolean));
    return asks.size ? Promise.all(Array.from(asks)) : null;
  };
  // By its type or its name — and, when a phone hands over neither (an empty type is common from Files), by its first bytes.
  async function looksLikeGif(file) {
    if (!file) return false;
    const t = String(file.type || '').toLowerCase();
    if (t === 'image/gif' || /\.gif$/i.test(String(file.name || ''))) return true;
    if (t && t !== 'application/octet-stream') return false;   // a PNG or a JPEG that says so is not read at all
    try { const h = new Uint8Array(await file.slice(0, 4).arrayBuffer()); return h[0] === 0x47 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x38; } catch (e) { return false; }
  }
  // Walk the blocks: the frames' rectangles, palettes, disposal and delay, and where each one's pixel data sits.
  function parseGif(b) {
    if (b.length < 13 || b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46 || b[3] !== 0x38) return null;   // "GIF8"
    const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8), pk = b[10];
    let p = 13, gct = null, gce = null;
    if (pk & 0x80) { const n = 3 << ((pk & 7) + 1); gct = b.subarray(p, p + n); p += n; }
    const frames = [];
    const skipBlocks = () => { while (p < b.length) { const n = b[p++]; if (!n) break; p += n; } };
    while (p < b.length && frames.length < GIF_MAX_FRAMES) {
      const tag = b[p++];
      if (tag === 0x3B) break;                                   // trailer
      if (tag === 0x21) {                                        // an extension
        const label = b[p++];
        if (label === 0xF9 && b[p] >= 4 && p + 4 < b.length) {  // graphic control: disposal, transparency, delay
          const q = p + 1;
          gce = { disposal: (b[q] >> 2) & 7, transparent: (b[q] & 1) ? b[q + 3] : -1, delay: b[q + 1] | (b[q + 2] << 8) };
        }
        skipBlocks();
        continue;
      }
      if (tag !== 0x2C || p + 10 > b.length) break;              // not an image either: keep what was read
      const x = b[p] | (b[p + 1] << 8), y = b[p + 2] | (b[p + 3] << 8), w = b[p + 4] | (b[p + 5] << 8), h = b[p + 6] | (b[p + 7] << 8), ipk = b[p + 8];
      p += 9;
      let pal = gct;
      if (ipk & 0x80) { const n = 3 << ((ipk & 7) + 1); pal = b.subarray(p, p + n); p += n; }
      const minCode = b[p++], from = p;
      skipBlocks();
      frames.push({ x: x, y: y, w: w, h: h, interlaced: !!(ipk & 0x40), pal: pal, minCode: minCode, from: from, to: p,
                    disposal: gce ? gce.disposal : 0, transparent: gce ? gce.transparent : -1, delay: gce ? gce.delay : 0 });
      gce = null;
    }
    return { width: W, height: H, frames: frames };
  }
  // One frame's colour indices, out of its LZW sub-blocks. A short or corrupt stream stops early, as a browser does.
  function gifIndices(b, f) {
    const npix = f.w * f.h, out = new Uint8Array(npix);
    let len = 0;
    for (let q = f.from; q < f.to;) { const n = b[q++]; if (!n) break; len += n; q += n; }
    const data = new Uint8Array(len);
    for (let q = f.from, o = 0; q < f.to;) { const n = b[q++]; if (!n) break; data.set(b.subarray(q, Math.min(q + n, b.length)), o); o += n; q += n; }
    const minCode = Math.max(2, Math.min(11, f.minCode)), clear = 1 << minCode, eoi = clear + 1;
    const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), lens = new Uint16Array(4096);
    for (let i = 0; i < clear; i++) { suffix[i] = i; first[i] = i; lens[i] = 1; }
    let size = minCode + 1, next = eoi + 1, prev = -1, acc = 0, bits = 0, di = 0, op = 0;
    const emit = code => {
      const L = lens[code];
      for (let k = L - 1, c = code; k >= 0; k--) { if (op + k < npix) out[op + k] = suffix[c]; c = prefix[c]; }
      op += L;
    };
    while (op < npix) {
      while (bits < size && di < data.length) { acc |= data[di++] << bits; bits += 8; }
      if (bits < size) break;
      const code = acc & ((1 << size) - 1); acc >>>= size; bits -= size;
      if (code === clear) { size = minCode + 1; next = eoi + 1; prev = -1; continue; }
      if (code === eoi) break;
      if (prev < 0) { if (code >= clear) break; emit(code); prev = code; continue; }
      if (code < next) {
        emit(code);
        if (next < 4096) { prefix[next] = prev; suffix[next] = first[code]; first[next] = first[prev]; lens[next] = lens[prev] + 1; next++; }
      } else if (code === next && next < 4096) {
        prefix[next] = prev; suffix[next] = first[prev]; first[next] = first[prev]; lens[next] = lens[prev] + 1; next++;
        emit(code);
      } else break;                                              // a code from nowhere: the stream is damaged
      prev = code;
      if (next === (1 << size) && size < 12) size++;
    }
    return out;
  }
  // Every frame, composed the way a browser shows it (disposal 2 clears to transparent, 3 restores), as bitmaps.
  async function decodeGifAnimation(file, opts) {
    const b = new Uint8Array(await file.arrayBuffer());
    const g = parseGif(b);
    if (!g || g.frames.length < 2 || !(g.width > 0 && g.height > 0)) return null;
    await gifDigest(file, b);   // (G7) its identity, before gifTwin asks whether the scene already holds it
    const W = g.width, H = g.height, n = g.frames.length;
    // a header claiming a picture this big is damaged (or hostile) — the arrays below would be gigabytes
    if (W * H > 64e6 || g.frames.some(f => f.w * f.h > 64e6)) throw new Error('a GIF of ' + W + 'x' + H + ' is too big to animate');
    /* #860 hunt #6: the bytes this GIF may decode into are its SHARE of one total for every GIF (FM.gifFrameShare, above, holds the
       rule): gifBudget() for a GIF alone, as before, never more, never 0. Held in gifAsks until the decode ends, so a decode that
       starts meanwhile counts this one. */
    const skip = (opts && opts.gifSkip) || null;
    const twin = gifTwin(file, skip), need = W * H * 4 * n;
    gifMakeRoom(twin ? animBytes(twin.anim) : Math.min(need, gifBudget()), skip);   // #1238
    if (twin) return await composeGifFrames(b, g, Math.min(1, twin.anim.width / W));   // (review F1) the copy matches the one it was made from
    const budget = Math.max(1, Math.floor(FM.gifFrameShare ? FM.gifFrameShare(skip) : gifBudget()));
    const ask = { bytes: Math.min(need, budget) };
    gifAsks.add(ask);
    try { return await composeGifFrames(b, g, Math.min(1, Math.sqrt(budget / need))); } finally { gifAsks.delete(ask); }
  }
  /* When each frame starts and how long one loop lasts, from the header alone (no pixel is decoded). composeGifFrames times its
     frames with this, and the export's GIF step (js/exporter.js gifCopyStep) reads it through FM.gifFullSize to know, before it
     decodes anything, which frame a still's instant shows (#860 hunt #6 GIF F3), so the two can never disagree. */
  function gifTiming(g) {
    const starts = [];
    let t = 0;
    for (let i = 0; i < g.frames.length; i++) {
      starts.push(t);
      // centiseconds; 0 or 1 is shown at 100 ms by every browser, so a GIF plays here at the speed it plays there
      const d = g.frames[i].delay;
      t += (d <= 1 ? 10 : d) / 100;
    }
    return { starts: starts, total: t };
  }
  /* decodeGifAnimation's frames, kept at scale k of the GIF's own size (1 is full size): every frame, never fewer.
     (#860 hunt #6 GIF F3) …unless `keep` (frame indices) is given: then only those frames are made into bitmaps. That is the still's
     copy (This frame (PNG) draws one instant, so it needs the frame or two its layers show at it, not a whole animation of them).
     Every frame up to the last one kept is still COMPOSED on the one full-size screen, because a GIF frame is drawn over what the
     frames before it left (disposal), so a kept frame is exactly the frame the whole animation shows; the frames after it are not
     read at all. The copy keeps the whole animation's starts and total, so FM.animFrameAt finds a kept frame at the very slot it
     has in the whole animation; every other slot is empty, `kept` lists the full ones, and no frame stands in for an empty one. */
  async function composeGifFrames(b, g, k, keep) {
    const W = g.width, H = g.height, n = g.frames.length;
    let only = null;
    if (Array.isArray(keep) && keep.length) {
      only = new Set(keep.filter(i => i >= 0 && i < n && i === Math.floor(i)));
      if (!only.size) only.add(0);
    }
    const last = only ? Math.max.apply(null, Array.from(only)) : n - 1;
    const ow = Math.max(1, Math.round(W * k)), oh = Math.max(1, Math.round(H * k));
    const screen = new Uint8ClampedArray(W * H * 4);
    const work = document.createElement('canvas'); work.width = W; work.height = H;
    const wctx = work.getContext('2d');
    const small = (ow !== W || oh !== H) ? document.createElement('canvas') : null;
    if (small) { small.width = ow; small.height = oh; }
    const frames = only ? new Array(n) : [], timing = gifTiming(g);
    let saved = null, before = null;
    for (let i = 0; i <= last; i++) {
      const f = g.frames[i];
      if (before) {                                             // the previous frame's disposal, applied now
        if (before.disposal === 2) {
          for (let yy = Math.max(0, before.y); yy < Math.min(H, before.y + before.h); yy++) {
            screen.fill(0, (yy * W + Math.max(0, before.x)) * 4, (yy * W + Math.min(W, before.x + before.w)) * 4);
          }
        } else if (before.disposal === 3 && saved) screen.set(saved);
      }
      saved = f.disposal === 3 ? screen.slice() : null;
      const idx = gifIndices(b, f), pal = f.pal;
      if (pal) {
        // interlaced rows arrive in four passes: every 8th from 0, every 8th from 4, every 4th from 2, every 2nd from 1
        const rows = new Int32Array(f.h);
        if (f.interlaced) { let r = 0; [[0, 8], [4, 8], [2, 4], [1, 2]].forEach(ps => { for (let yy = ps[0]; yy < f.h; yy += ps[1]) rows[r++] = yy; }); }
        else for (let yy = 0; yy < f.h; yy++) rows[yy] = yy;
        for (let r = 0; r < f.h; r++) {
          const sy = f.y + rows[r];
          if (sy < 0 || sy >= H) continue;
          for (let xx = 0; xx < f.w; xx++) {
            const sx = f.x + xx;
            if (sx >= W) break;
            const ci = idx[r * f.w + xx];
            if (ci === f.transparent) continue;
            const pi = ci * 3;
            if (pi + 2 >= pal.length) continue;
            const o = (sy * W + sx) * 4;
            screen[o] = pal[pi]; screen[o + 1] = pal[pi + 1]; screen[o + 2] = pal[pi + 2]; screen[o + 3] = 255;
          }
        }
      }
      before = f;
      if (!only || only.has(i)) {
        wctx.putImageData(new ImageData(screen, W, H), 0, 0);
        let src = work;
        if (small) { const sc = small.getContext('2d'); sc.clearRect(0, 0, ow, oh); sc.drawImage(work, 0, 0, ow, oh); src = small; }
        let bm = null;
        if (window.createImageBitmap) { try { bm = await createImageBitmap(src); } catch (e) { bm = null; } }
        if (!bm) { bm = document.createElement('canvas'); bm.width = ow; bm.height = oh; bm.getContext('2d').drawImage(src, 0, 0); }
        frames[i] = bm;
      }
      if (i % 8 === 7) await new Promise(r => setTimeout(r, 0));   // a long GIF must not freeze the page while it decodes
    }
    const out = { frames: frames, starts: timing.starts, total: timing.total, width: ow, height: oh };
    if (only) out.kept = Array.from(only).sort((x, y) => x - y);
    return out;
  }
  FM._decodeGifAnimation = decodeGifAnimation;   // suite seam (queue 690)
  /* #860 hunt #6 F3 (the PM's decision, 24 Oct, his to correct): THE EXPORT DRAWS A GIF AT ITS OWN FULL SIZE. The preview can hold a
     GIF smaller (its share of the GIF total above, or gifBudget() for a big one), and the export drew those very frames, so the
     squeeze reached his file. js/exporter.js prepareCaches now decodes its own copy at full size (k = 1) for the length of one export,
     inside the export's byte total, and closes it when the export ends; rec.anim is never touched. These are its tools: what a full
     copy costs, read from the header before anything is decoded, and the full-size decode itself, which takes no share of the GIF
     total (the copy is not the preview's). A GIF the decoder refuses (damaged, too big to animate) answers null to both. */
  async function gifFullBytes(file) {
    const b = new Uint8Array(await file.arrayBuffer());
    const g = parseGif(b);
    if (!g || g.frames.length < 2 || !(g.width > 0 && g.height > 0)) return null;
    if (g.width * g.height > 64e6 || g.frames.some(f => f.w * f.h > 64e6)) return null;
    await gifDigest(file, b);   // (G7) cached per Blob: a file the preview decoded is not hashed twice
    return { b: b, g: g };
  }
  // (#860 hunt #6 GIF F3) starts and total too, the frame timing (gifTiming), so the still can say which frames it needs before decoding
  FM.gifFullSize = async function (file) {
    const r = await gifFullBytes(file);
    if (!r) return null;
    const tm = gifTiming(r.g);
    return { width: r.g.width, height: r.g.height, frames: r.g.frames.length, need: r.g.width * r.g.height * 4 * r.g.frames.length, starts: tm.starts, total: tm.total };
  };
  // `k` (review G4): the scale to decode at, when the export can afford less than full size but more than the preview holds (1 = full)
  // `opts.keep` (#860 hunt #6 GIF F3): the still's frames, the only ones made (composeGifFrames); the video exports pass none and get every frame
  FM.decodeGifFullSize = async function (file, k, opts) {
    const r = await gifFullBytes(file);
    return r ? await composeGifFrames(r.b, r.g, (k > 0 && k < 1) ? k : 1, (opts && opts.keep) || null) : null;
  };
  FM.sameGifFile = sameGifFile;   // the export's copies are one per GIF FILE: a Split's two halves are two records of one file
  /* Which frame (its index) shows `local` seconds into the clip, looping. One lookup for the compositor's draw (FM.animFrameAt) and for
     the still's GIF step (js/exporter.js), which asks it of FM.gifFullSize's timing before anything is decoded (#860 hunt #6 GIF F3). */
  function animFrameIndex(anim, local) {
    const s = anim && anim.starts;
    if (!s || !s.length) return 0;
    const total = anim.total > 0 ? anim.total : 0;
    let pos = total > 0 ? (+local || 0) % total : 0;
    if (pos < 0) pos += total;
    let lo = 0, hi = s.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (s[mid] <= pos + 1e-9) lo = mid; else hi = mid - 1; }
    return lo;
  }
  FM.animFrameIndexAt = animFrameIndex;
  /* The frame showing `local` seconds into the clip, looping — a sticker keeps moving for as long as its clip lasts. */
  /* (#860 hunt #6 GIF F3) A still's copy keeps only the frames its instant shows (`kept`), and never stands one of them in for a frame
     it did not keep: a moment it was not made for (a Motion Blur slice, an Echo) is drawn from `rest`, the GIF the preview holds, the
     right frame at the preview's size. Every other animation answers exactly as before. */
  function animFrameAt(anim, local) {
    if (!anim || !anim.frames || !anim.frames.length) return null;
    const f = anim.frames[animFrameIndex(anim, local)];
    if (f) return f;
    if (anim.kept) return (anim.rest && anim.rest !== anim) ? animFrameAt(anim.rest, local) : null;
    return anim.frames[0];
  }
  FM.animFrameAt = animFrameAt;
  function closeAnim(rec) {
    if (!rec || !rec.anim) return;
    const a = rec.anim; rec.anim = null;
    (a.frames || []).forEach(f => { if (f && f.close) { try { f.close(); } catch (e) {} } });
  }

  function gifUnread(file, e) {
    console.warn('[media] the frames of ' + (file.name || 'a GIF') + ' could not be read — it will show as a still', e);
    if (FM.toast) FM.toast('“' + (file.name || 'That GIF') + '” will play as a still. Its frames could not be read', 4200);
  }

  /* Load an image file -> { kind:'image', el, width, height, url, anim? }
     `opts.still` — only the first frame is wanted (a thumbnail), so an animated GIF is not decoded. */
  FM.loadImageFile = function (file, opts) {
    const still = new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const el = new Image();
      el.onload = () => resolve({ kind: 'image', el, url, file, width: el.naturalWidth, height: el.naturalHeight });
      el.onerror = () => { try { URL.revokeObjectURL(url); } catch (e2) {} reject(new Error('Could not load image: ' + file.name)); };
      el.src = url;
    });
    if (opts && opts.still) return still;
    return still.then(async rec => {
      if (!(await looksLikeGif(file))) return rec;
      try {
        const anim = await decodeGifAnimation(file, opts);   // opts.gifSkip: the record a Replace is putting away (#860 #6, review F2)
        if (anim) rec.anim = anim;
      } catch (e) { gifUnread(file, e); }
      return rec;
    });
  };

  /* Decode a file's audio track into an AudioBuffer (used by the exporter for
   * mixing / reversing). Returns null if the file has no decodable audio.
   *
   * `opts.rate` decodes into an OfflineAudioContext at that sample rate instead of at the device rate.
   * decodeAudioData resamples to the CONTEXT's rate, and the decoded buffer — not the file — is what
   * kills a phone: PCM costs rate x channels x 4 bytes per second, so its size is set by DURATION and
   * is the same for a 4K master and a phone clip of the same length. Measured (tests/_audiomem.html):
   *   10 min -> 219.7 MB      20 min -> 439.5 MB      60 min -> 1318.4 MB
   * against a mobile tab ceiling of roughly 1-2 GB. Ask for a low rate unless you need real fidelity. */
  FM.decodeAudio = async function (file, opts) {
    opts = opts || {};
    let ctx = null;
    try {
      // #1087: out of a big video its sound alone is read, a few MB where the file is hundreds (FM.soundAlone, below)
      const alone = file.size >= SOUND_ALONE_FROM ? await FM.soundAlone(file) : null;
      if (!alone && file.size >= SOUND_ALONE_FROM && await FM.soundTrackInFile(file) === false) return null;   // a silent recording: nothing to read it all for
      const buf = await (alone || file).arrayBuffer();
      const AC = window.AudioContext || window.webkitAudioContext;
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      ctx = (opts.rate && OAC) ? new OAC(1, Math.ceil(opts.rate), opts.rate) : new AC();
      // No .slice() — that copy doubled the transient cost (the whole file a second time) to guard a
      // buffer nothing reads afterwards. decodeAudioData may detach `buf`; that is fine, it is local.
      if (!alone) return await ctx.decodeAudioData(buf);
      try { return await ctx.decodeAudioData(buf); }
      catch (e) { if (file.size > WAVE_MAX_BYTES && !opts.whole) throw e; return await ctx.decodeAudioData(await file.arrayBuffer()); }   // the whole of it, as before, where that cannot take the tab down (opts.whole: an export on a computer, js/exporter.js)
    } catch (e) {
      return null;   // no decodable audio track (screen recordings etc.)
    } finally {
      // OfflineAudioContext has no close() on older Safari, hence the guard as well as the try.
      if (ctx && ctx.close) { try { ctx.close(); } catch (e2) {} }   // iOS caps live AudioContexts (~4) — a leak per silent video eventually kills ALL audio
    }
  };

  /* The rate a plain FM.decodeAudio(file) comes back at: the device's own, because decodeAudioData resamples to its context's
   * rate and the plain path decodes in a live AudioContext (queue 1172: the export mixes at 48 kHz, and asks this before it
   * decodes so a device at another rate never pays for a decode it would throw away). Read from a context made and closed on
   * the spot, exactly as decodeAudio makes its own, so the answer is the one its next decode gets; 0 when there is none here. */
  FM.deviceAudioRate = function () {
    let ctx = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      return ctx.sampleRate || 0;
    } catch (e) {
      return 0;
    } finally {
      if (ctx && ctx.close) { try { const p = ctx.close(); if (p && p.catch) p.catch(() => {}); } catch (e2) {} }   // the same iOS cap as above
    }
  };

  /* ---- "Does the FILE list a sound track at all?" ------------------------------ (queue 690) ----
   * decodeAudio answers null for two very different files: one whose sound track will not decode (a
   * real loss, which the export must say out loud — #215), and one that simply HAS no sound track (an
   * iPhone time-lapse, a screen recording with the sound off), which is ordinary and must not. It cannot
   * tell them apart — decodeAudioData rejects both the same way — so the export called every time-lapse
   * "NO SOUND — none of the audio clips could be read", in the warning colour, on a file that was exactly
   * right. The container can tell them apart: an MP4 / MOV / M4A lists its tracks in the `moov` box, and
   * each track's `mdia/hdlr` names what it carries — 'soun' for sound, 'vide' for picture.
   *
   * Answers true (a sound track is listed), false (the track list was read in full and none of it is
   * sound) or null (not an MP4-family file, or not one this can read — WebM, a damaged header). Only a
   * definite false is ever used to stay quiet; anything else is left to report exactly as before.
   * Reads the box HEADERS with Blob.slice and then only the `moov` box itself — never the media data,
   * which is the whole size of the file — so a 500 MB time-lapse costs a few kilobytes to ask. */
  const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  /* The `moov` of an MP4-family file: { b: its bytes, kids(from, to): the boxes directly inside, or null where they do not add up,
     ftyp: where the file's first box says what it is }. null: not such a file, or not one this can read. */
  async function moovOf(file) {
    if (!file || typeof file.slice !== 'function' || !(file.size >= 16)) return null;
    const isTag = s => /^[\x20-\x7e]{4}$/.test(s);                   // printable, as every top-level box type is
    // the top-level boxes, header by header, until `moov`
    let pos = 0, moov = null, ftyp = null, n = 0;
    while (pos + 8 <= file.size && n++ < 64) {
      const h = new Uint8Array(await file.slice(pos, pos + 16).arrayBuffer());
      let size = u32(h, 0), head = 8;
      const type = tag(h, 4);
      if (!isTag(type)) return null;                                     // not an ISO box — not a file this reads
      if (size === 1) { if (h.length < 16) return null; size = u32(h, 8) * 4294967296 + u32(h, 12); head = 16; }
      else if (size === 0) size = file.size - pos;                       // "runs to the end of the file"
      if (size < head || pos + size > file.size) return null;            // a torn or foreign header
      if (type === 'ftyp') ftyp = { at: pos, end: pos + size };
      if (type === 'moov') { moov = { at: pos + head, len: size - head }; break; }
      pos += size;
    }
    if (!moov || moov.len > (64 << 20)) return null;                     // no track list, or an absurd one
    const b = new Uint8Array(await file.slice(moov.at, moov.at + moov.len).arrayBuffer());
    const kids = (s, e) => {                                             // the boxes directly inside [s, e)
      const out = [];
      for (let p = s; p + 8 <= e;) {
        const sz = u32(b, p), ty = tag(b, p + 4);
        if (sz < 8 || p + sz > e) return null;
        out.push({ type: ty, at: p + 8, end: p + sz });
        p += sz;
      }
      return out;
    };
    return { b: b, kids: kids, ftyp: ftyp };
  }
  const handlerOf = (M, trak) => {                                       // 'soun', 'vide', …; null: a track this cannot name
    const mdia = (M.kids(trak.at, trak.end) || []).find(k => k.type === 'mdia');
    const hdlr = mdia && (M.kids(mdia.at, mdia.end) || []).find(k => k.type === 'hdlr');
    return hdlr && hdlr.end - hdlr.at >= 12 ? tag(M.b, hdlr.at + 8) : null;   // version/flags (4), pre_defined (4), handler_type
  };
  FM.soundTrackInFile = async function (file) {
    try {
      const M = await moovOf(file), top = M && M.kids(0, M.b.length);
      if (!top) return null;
      const traks = top.filter(k => k.type === 'trak');
      if (!traks.length) return null;                                    // a compressed or empty moov — cannot say
      const what = traks.map(t => handlerOf(M, t));
      if (what.includes(null)) return null;                              // do not guess
      return what.includes('soun');
    } catch (e) {
      return null;
    }
  };

  /* ---- THE SOUND OF A BIG VIDEO, WITHOUT THE VIDEO ------------------------------------ (#1087) ----
   * decodeAudioData takes the whole file in one buffer. A phone's 4K clip is 170 to 400 MB a minute, so a clip of two or three
   * minutes asked a phone for half a gigabyte or more at once, at the very start of an export, and the tab was gone; over 300 MB it
   * had no waveform either. Its sound is 2 MB a minute, and the file says where every piece of it lies.
   * So the sound is put in a file of its own: the same boxes, with the sound's track alone in the `moov` and its table of places
   * pointing at the pieces, which follow one after the other. Nothing is decoded or rewritten, and the track's own times, its edit
   * list and the codec's lead-in come along, so it decodes to the very samples the whole file does.
   * Answers a Blob, or null where the whole file must be read as before: not an MP4 or MOV, one written in fragments (the pieces are
   * listed elsewhere), no sound, a track switched off, a table that does not add up, or a file that is mostly sound anyway. The Blob is
   * made of slices of the file, so nothing is read until it is; .secs is how long the sound runs.
   * Packed sound (AAC, ALAC, Opus, MP3…) lists the bytes of every packet; plain samples (a ProRes clip's) are counted one by one, and
   * their size stands in the sound's description. */
  const SOUND_ALONE_FROM = 16e6;   // bytes: a smaller file is read whole, as ever
  const PLAIN_SOUND = ['lpcm', 'sowt', 'twos', 'in24', 'in32', 'fl32', 'raw '];
  const _alone = new WeakMap();    // file → its answer, so asking twice reads the table once
  FM.soundAlone = function (file) {
    if (!file || typeof file !== 'object') return Promise.resolve(null);
    if (!_alone.has(file)) _alone.set(file, soundAloneOf(file).catch(() => null));
    return _alone.get(file);
  };
  async function soundAloneOf(file) {
    const M = await moovOf(file), top = M && M.kids(0, M.b.length);
    if (!top || top.some(k => k.type === 'mvex')) return null;
    const b = M.b, one = (list, type) => (list || []).find(k => k.type === type), kidsOf = k => k ? M.kids(k.at, k.end) : null;
    const on = t => { const h = one(kidsOf(t), 'tkhd'); return !!h && !!(b[h.at + 3] & 1); };   // a second sound an iPhone adds for headphones is switched off
    const trak = top.filter(k => k.type === 'trak').find(t => handlerOf(M, t) === 'soun' && on(t));
    const inTrak = kidsOf(trak), mdia = one(inTrak, 'mdia'), inMdia = kidsOf(mdia), minf = one(inMdia, 'minf');
    const inMinf = kidsOf(minf), stbl = one(inMinf, 'stbl'), T = kidsOf(stbl);
    const stsd = one(T, 'stsd'), stsc = one(T, 'stsc'), stsz = one(T, 'stsz'), stco = one(T, 'stco') || one(T, 'co64'), mdhd = one(inMdia, 'mdhd');
    if (!stsd || !stsc || !stsz || !stco || !mdhd || one(T, 'saio')) return null;   // saio: protected, with more places of its own
    // the size of a plain sample, from its description (versions 0, 1 and 2 of it)
    const d = stsd.at + 8, codec = tag(b, d + 4), ver = (b[d + 16] << 8) | b[d + 17];
    let each = u32(b, stsz.at + 4);
    if (PLAIN_SOUND.includes(codec)) each = ver === 2 ? u32(b, d + 64) : ver === 1 ? u32(b, d + 44) : ((b[d + 24] << 8) | b[d + 25]) * ((b[d + 26] << 8) | b[d + 27]) / 8;
    const packets = u32(b, stsz.at + 8), runs = u32(b, stsc.at + 4), chunks = u32(b, stco.at + 4), wide = stco.type === 'co64';
    if (!packets || !runs || !chunks || (PLAIN_SOUND.includes(codec) && !(each >= 1))) return null;
    if (stsc.at + 8 + runs * 12 > stsc.end || stco.at + 8 + chunks * (wide ? 8 : 4) > stco.end || (!each && stsz.at + 12 + packets * 4 > stsz.end)) return null;
    // where each piece lies, and how long it is
    const pieces = [], starts = [];
    let packet = 0, run = 0, total = 0;
    for (let c = 0; c < chunks; c++) {
      while (run + 1 < runs && u32(b, stsc.at + 8 + (run + 1) * 12) <= c + 1) run++;
      const n = u32(b, stsc.at + 8 + run * 12 + 4), o = stco.at + 8 + c * (wide ? 8 : 4), at = wide ? u32(b, o) * 4294967296 + u32(b, o + 4) : u32(b, o);
      let len = 0;
      if (packet + n > packets) return null;
      if (each) len = n * each; else for (let i = 0; i < n; i++) len += u32(b, stsz.at + 12 + (packet + i) * 4);
      packet += n;
      if (!(len >= 0) || at + len > file.size) return null;
      const last = pieces[pieces.length - 1];
      if (last && last.end === at) last.end = at + len; else pieces.push({ at: at, end: at + len });
      starts.push(total); total += len;
    }
    if (packet !== packets || total * 2 > file.size || total > 0xf0000000) return null;
    // the boxes again, the sound's track alone among them
    const be = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], code = s => [0, 1, 2, 3].map(i => s.charCodeAt(i));
    const join = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; parts.forEach(p => { out.set(p, o); o += p.length; }); return out; };
    const box = (type, parts) => { const body = join(parts); return join([be(body.length + 8), code(type), body]); };
    const asIs = k => b.subarray(k.at - 8, k.end), swap = (list, type, made) => list.map(k => k.type === type ? made : asIs(k));
    const ftyp = M.ftyp ? new Uint8Array(await file.slice(M.ftyp.at, M.ftyp.end).arrayBuffer()) : box('ftyp', [code('qt  '), be(0), code('qt  ')]);
    const moovAt = from => {   // the places count from the file's start
      const places = new Uint8Array(chunks * 4);
      starts.forEach((s, c) => places.set(be(s + from), c * 4));
      const table = box('stco', [be(0), be(chunks), places]);
      const track = box('trak', swap(inTrak.filter(k => k.type !== 'tref'), 'mdia', box('mdia', swap(inMdia, 'minf', box('minf', swap(inMinf, 'stbl', box('stbl', swap(T, stco.type, table))))))));
      return box('moov', top.filter(k => k.type !== 'trak' || k === trak).map(k => k === trak ? track : asIs(k)));
    };
    const moov = moovAt(ftyp.length + moovAt(0).length + 8);   // the same length whatever the numbers in it
    const out = new Blob([ftyp, moov, new Uint8Array(be(total + 8).concat(code('mdat')))].concat(pieces.map(p => file.slice(p.at, p.end))), { type: 'audio/mp4' });
    const v1 = b[mdhd.at] === 1, scale = u32(b, mdhd.at + (v1 ? 20 : 12)), span = v1 ? u32(b, mdhd.at + 24) * 4294967296 + u32(b, mdhd.at + 28) : u32(b, mdhd.at + 16);
    out.secs = scale ? span / scale : 0;
    return out;
  }
  /* Is this file's sound too much for this device to read? A file up to 300 MB never was, and still is not. Over that, only one whose sound
     can be read by itself, and not for so long that the decoded sound alone fills the tab (500 MB: 21 minutes at 48 kHz, 2 hours at 8). */
  FM.soundTooBig = async function (file, rate) {
    if (!file || !(file.size > WAVE_MAX_BYTES)) return false;
    const alone = await FM.soundAlone(file);
    return !alone || alone.size > WAVE_MAX_BYTES || alone.secs * (rate || 48000) * 8 > 500e6;
  };

  /* Above this, decoding the audio track to draw a waveform is not worth the risk of losing the tab:
   * file.arrayBuffer() alone has to hold the whole file in RAM before decoding even starts. A clip with
   * no waveform is a small cosmetic loss; a browser that kills the tab loses the project. */
  const WAVE_MAX_BYTES = 300 * 1024 * 1024;
  FM.media.WAVE_MAX_BYTES = WAVE_MAX_BYTES;   // queue 834 (u9): one ceiling, shared with the audio import in js/app.js
  const WAVE_RATE = 8000;   // 600 peaks are drawn from this — 8kHz is ample, and 6x smaller than 48k

  /* ---- "Does this layer actually carry SOUND?" -------------------------------------------------
   * NOT "is it a video". Silent screen recordings are ordinary, and the audio half of the effect
   * browser greys itself on this answer — keying that off the layer TYPE would offer reverb on a clip
   * with nothing to reverberate. The truth is in the file: a decodable audio track, or none.
   *
   * Three answers, because sometimes the honest one is "not yet":
   *   hasAudioTrack(layer)  → true | false | null   synchronous, FREE. It only reads what is already
   *     known: a cached probe result, the full-fidelity buffer the exporter/reverse path decodes, or
   *     the timeline's waveform peaks (which can only exist if a track decoded). null = unknown.
   *   probeAudioTrack(layer) → Promise<true|false|null>   resolves the unknown by decoding at 8 kHz
   *     and keeping ONLY the yes/no. A probe must never pay for full-rate PCM (see decodeAudio's
   *     memory note: an hour of 48k stereo is 1.3 GB), and must never park it on the record either.
   *
   * Callers treat null as "assume yes": greying out a control that would have worked is worse than
   * offering one that turns out to do nothing, and the probe demotes it a moment later either way. */
  const PROBE_RATE = 8000;
  FM.hasAudioTrack = function (layer) {
    if (!layer || layer.type !== 'video') return false;   // only the video/audio path carries sound (mp3/wav ride it)
    const rec = store[layer.id];
    if (!rec) return null;
    if (typeof rec.hasAudioTrack === 'boolean') return rec.hasAudioTrack;
    if (rec.audioBuffer) return true;
    if (rec._mixAudio && rec._mixAudio.buf) return true;                   // the export's 48 kHz decode (queue 1172) found one
    if (rec.audioBuffer === null) return false;                            // a full decode already came back empty
    if (Array.isArray(rec.waveform) && rec.waveform.length) return true;   // peaks exist ⇒ a track decoded
    return null;
  };
  FM.probeAudioTrack = async function (layer) {
    const known = FM.hasAudioTrack(layer);
    const rec = layer ? store[layer.id] : null;
    if (known !== null) {
      if (rec && typeof rec.hasAudioTrack !== 'boolean') rec.hasAudioTrack = known;
      return known;
    }
    if (!rec || !rec.file) return null;                                    // nothing to look at — stays unknown
    if (rec._audioProbe) return rec._audioProbe;                           // one decode per record, however many callers ask
    rec._audioProbe = (async () => {
      /* THE TRACK LIST FIRST (#202 H7). Opening Effects asks this (js/inspector.js probeAudioSide), and the decode below reads the
         WHOLE file into memory (decodeAudio's file.arrayBuffer(), up to the 300 MB ceiling) and decodes its entire sound track, a
         spike beside the video decoder on a phone, while an MP4 / MOV / M4A header answers the same yes or no in a few KB. A listed
         sound track reads as yes, which is what every caller already does with "not known yet"; only a file the header reader cannot
         read (WebM, WAV, a torn header) is decoded, exactly as before. */
      const listed = FM.soundTrackInFile ? await FM.soundTrackInFile(rec.file) : null;
      if (listed === true || listed === false) { rec.hasAudioTrack = listed; return listed; }
      if (await FM.soundTooBig(rec.file, PROBE_RATE)) return null;         // same tab-safety ceiling as the waveform
      const ab = await FM.decodeAudio(rec.file, { rate: PROBE_RATE });
      // Deliberately NOT cached as rec.audioBuffer: that slot means full-fidelity PCM to the exporter
      // and the audio-reactive tools, and an 8 kHz stand-in would silently degrade both.
      rec.hasAudioTrack = !!(ab && ab.length && ab.numberOfChannels);
      return rec.hasAudioTrack;
    })();
    return rec._audioProbe;
  };

  /* Compute (and cache on the media rec) a peak array for drawing the clip waveform.
   *
   * Two rules here, both bought with a bug. Ezra imported a full song and the strip came back with
   * clean vertical holes at regular spacing — "it's missing parts". The audio was fine: the decoded
   * buffer was sample-exact against the source and the export mix correlated 1.00000. Only the
   * PICTURE was lossy. So:
   *
   * 1. SCAN EVERY SAMPLE. The old loop stepped each bin with `stride = max(1, floor(block/200))`,
   *    which at this rate is floor(duration/15): 1 up to 29 s, then 2, 4 at a minute, 20 at five
   *    minutes — i.e. a 5-minute song had each bar decided by 5% of its samples. Decimation is not
   *    a small error, it is an ALIAS: a fixed stride lands every inspected sample at nearly the same
   *    phase of any content near a multiple of the decimated rate, and when that phase sits near a
   *    zero crossing the bar reads as SILENCE. Measured against a full scan of the very same buffer
   *    (only the sampling differed), a 300 s constant-amplitude fixture — whose true envelope is a
   *    dead-flat band — drew 30 of 600 bars under half their true height, worst 5.2%, with a dip
   *    every 10 s. Broadband content aliased the same way, so it was not an artefact of a pure tone.
   *    A max over a CONTIGUOUS run cannot do that; it can only ever read too high, never too low.
   *    The stride was never worth it — a full scan of 5 minutes at 8 kHz is 2.4M compares (~4 ms).
   *
   * 2. RESOLUTION FOLLOWS DURATION. A fixed 600 peaks is one bar per 32 CSS pixels once a 5-minute
   *    clip is stretched along the timeline — a comb, not a waveform. Peaks are cheap in a way PCM
   *    is not (that is why the decode above stays at 8 kHz): the array is bounded at WAVE_MAX_PEAKS
   *    plain numbers, ~64 KB, whatever the file.
   *
   * The cap degrades HONESTLY. Past ~5.5 minutes each peak simply covers more time; it is still the
   * max of a contiguous span, so a quiet moment reads shorter — no span of the song ever vanishes. */
  const WAVE_PEAKS_PER_SEC = 25;
  const WAVE_MIN_PEAKS = 600;      // what short clips have always drawn; keeps their look identical
  const WAVE_MAX_PEAKS = 8192;     // the clip canvas is itself capped at 8192 backing px (iOS), so more can never be drawn

  FM.getWaveform = async function (rec) {
    if (rec.waveform) return rec.waveform;
    if (rec._wfPending) return null;
    rec._wfPending = true;
    try {
      if (rec.file && await FM.soundTooBig(rec.file, WAVE_RATE)) { rec.waveform = []; rec._wfPending = false; return rec.waveform; }
      // Deliberately NOT cached on rec.audioBuffer. That slot is full-fidelity PCM the exporter and the
      // audio-reactive effects want, and parking a half-gigabyte of it there for the whole session — to
      // draw 600 peaks, on import, for every clip — is what made long videos impossible to add on a
      // phone. Those callers decode for themselves when the feature is actually used.
      const ab = rec.audioBuffer !== undefined && rec.audioBuffer !== null
        ? rec.audioBuffer
        : await FM.decodeAudio(rec.file, { rate: WAVE_RATE });
      if (!ab) { rec.waveform = []; rec._wfPending = false; return rec.waveform; }
      /* EVERY channel, not just the left one. This drew the peak of channel 0 alone while playback and
       * export mix the lot, so any span where the left is quiet but the right is not — a hard-panned
       * intro, a one-sided 60s/70s stereo mix, an interview whose single mic was muxed to the right,
       * a file with a dead left channel — rendered as a flat line under audio you can plainly hear.
       * That is Ezra's "you can see how it's missing parts" (queue 72), and the file was never damaged:
       * only the picture of it was. Measured on a 180s stereo file carrying full-scale tone on the
       * RIGHT throughout with the left zeroed from 60s to 120s: 120 of 360 half-second windows read
       * silent on channel 0 and ZERO read silent across both channels, drawing a 60-second hairline
       * through the middle of the clip.
       * tests/_audiogaps.html could never have caught it — its makeWav() writes `setUint16(22, 1)`,
       * i.e. MONO, so the probe that "re-verified this from scratch" cannot express the failure. */
      const chans = [];
      for (let c = 0; c < ab.numberOfChannels; c++) chans.push(ab.getChannelData(c));
      const ch = chans[0];
      const len = ch.length;
      const dur = ab.duration || (len / (ab.sampleRate || WAVE_RATE));
      // never more bins than samples — a sub-second clip would otherwise get empty bins between real ones
      const N = Math.max(1, Math.min(len || 1, Math.max(WAVE_MIN_PEAKS,
        Math.min(WAVE_MAX_PEAKS, Math.round(dur * WAVE_PEAKS_PER_SEC)))));
      const peaks = new Array(N);
      for (let i = 0; i < N; i++) {
        // Bin edges from the FULL length, so the tail can't be dropped: the old `s = i*block` with
        // block = floor(len/600) left up to 599 samples past the last bin unlooked-at.
        const s = Math.floor(i * len / N);
        const e = (i === N - 1) ? len : Math.max(s + 1, Math.floor((i + 1) * len / N));
        let max = 0;
        for (let c = 0; c < chans.length; c++) {
          const d = chans[c];
          for (let j = s; j < e; j++) { const v = d[j] < 0 ? -d[j] : d[j]; if (v > max) max = v; }
        }
        peaks[i] = max;
      }
      rec.waveform = peaks;
      // Peaks CHANGED. The timeline caches a rendered strip and used to key it on the peak COUNT
      // alone, so a recomputed waveform of the same length silently kept the old canvas on screen.
      rec.waveformV = (rec.waveformV || 0) + 1;
    } catch (e) { rec.waveform = []; rec.waveformV = (rec.waveformV || 0) + 1; }
    rec._wfPending = false;
    return rec.waveform;
  };
})(window.FM);
