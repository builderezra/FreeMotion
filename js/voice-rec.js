/* FreeMotion — voice recorder (Add ▸ Audio ▸ Record voice…).
 *
 * Ezra: "Add a record voice button in the audio section that allows you to create a voice recording
 * in the app."
 *
 * PRIVACY, stated here and on the panel itself: the audio NEVER LEAVES THE DEVICE. It is captured by
 * MediaRecorder, wrapped in a File, and handed to the SAME importer an imported song goes through —
 * so it lands in the same IndexedDB media store, in the same media library, as an ordinary audio
 * layer. There is no network call in this file and there must never be one.
 *
 * ONE PATH, NOT TWO. commit() does exactly what js/app.js handleFiles() does for an audio file:
 *   FM.loadVideoFile(file)  →  FM.addMediaLayer(rec)
 * An mp3 rides the pictureless-video path (a <video> with a 0×0 picture) and gets the waveform lane,
 * the live mix, keyframed volume and the export mix for free. A recording is not special, so it does
 * not get a second code path that could drift from the imported one.
 *
 * THE MICROPHONE IS RELEASED ON EVERY EXIT. There is exactly one function that can end a capture —
 * releaseMic() — and every exit routes through it: stop, cancel, add, retake, close, Escape, the
 * backdrop, an error, a denial, the tab being hidden, and pagehide. A live mic indicator left burning
 * on a phone is a privacy problem and a battery drain, and it is the easiest thing here to get wrong.
 * The tracks are kept (stopped) on `micTracks` so the suite can assert readyState === 'ended' after
 * each of those paths rather than trusting the code to have done it.
 *
 * NO HARDCODED MIME TYPE. Chrome hands back audio/webm;codecs=opus, iOS Safari hands back audio/mp4;
 * asking for the wrong one throws NotSupportedError. pickMime() walks a candidate list through
 * MediaRecorder.isTypeSupported() and falls back to '' — the browser's own default — if none match.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  /* ---- constants ------------------------------------------------------------------------------ */

  /* Preference order, best-first. Opus in WebM is the smallest good-sounding container Chrome/Android
     offer; audio/mp4 (AAC) is the only one iOS Safari supports at all, so it has to be in the list and
     BELOW webm — otherwise Chrome, which supports both, would write the bigger AAC file. */
  var MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  /* Extension per container. The name matters twice over: FM.addMediaLayer takes the layer's name
     from it, and js/app.js mediaKind() classifies by extension whenever a File's type is empty. */
  var EXT = [
    [/^audio\/webm/, '.webm'],
    [/^audio\/mp4/, '.m4a'],
    [/^audio\/ogg/, '.ogg'],
    [/^audio\/wav|^audio\/x-wav/, '.wav'],
  ];

  /* THE LENGTH CAP, and why it is ten minutes.
     Decoded PCM — not the file — is what kills a phone tab: rate × channels × 4 bytes/sec, which is
     set by DURATION and nothing else (see js/media.js decodeAudio's measured table; that is the same
     cost that made long video imports fail before v5.59). A mic track is mono, and decodeAudioData
     resamples to the device rate, so 48 kHz × 1 × 4 = 192 KB/s:
        1 min → 11.5 MB      10 min → 115 MB      20 min → 230 MB      60 min → 691 MB
     The exporter holds that buffer alongside the video decode and the muxer's output, against a
     mobile tab ceiling of roughly 1–2 GB. 115 MB leaves that headroom intact; 20 minutes starts
     competing with the picture for it. Ten minutes is also far longer than any voice-over anyone
     records in one unbroken take in a motion-graphics app — and this CAPS rather than discards: at
     the limit the recording STOPS and you keep every second of it. */
  var MAX_SECONDS = 600;
  var WARN_AT = 30;          // seconds left when the readout starts warning
  /* Below this, "you tapped stop straight away" — never make a layer out of it. A quarter second is
     comfortably longer than a double-tap and far shorter than the shortest deliberate word. */
  var MIN_SECONDS = 0.25;
  var SILENT_RMS = 0.006;    // below this the mic is hearing nothing worth calling signal
  var SILENT_AFTER = 3;      // …and after this many seconds of it, say so
  var MIC_GONE = 'The microphone stopped, so the take stopped there.';

  /* ---- module state --------------------------------------------------------------------------- */

  var state = 'closed';      // closed | idle | recording | review | error
  var root = null, ui = {};
  var stream = null, micTracks = [];
  var trackListeners = [], trackMuted = false;
  var recorder = null, chunks = [], mime = '';
  var ac = null, analyser = null, srcNode = null, levelBuf = null, rafId = 0;
  var startedAt = 0, seconds = 0, tickId = 0, watchId = 0, silentFor = 0, lastLevelAt = 0;
  var blob = null, blobUrl = null;
  var wasPlaying = false;
  var onVis = null, onKey = null, onHide = null;
  var landsAt = 0, landsFirst = false;

  /* ---- helpers -------------------------------------------------------------------------------- */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;   // textContent, never innerHTML — see the #r3 rule
    return e;
  }
  function clock(s) {
    s = Math.max(0, s || 0);
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  /* The LANDING time gets a tenth. A playhead at 0.9s printed as "0:00" by the whole-second clock
     is not a rounding nicety — it is the panel telling you the take starts at the beginning when it
     does not, on the exact number the placement rule has already confused Ezra over once. */
  function clockFine(s) {
    s = Math.max(0, s || 0);
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  // "10 minutes" / "45 seconds" — derived, so the cap and the words it is described in cannot drift.
  function capWords() {
    return MAX_SECONDS >= 60 ? (Math.round(MAX_SECONDS / 60 * 10) / 10) + ' minute' + (MAX_SECONDS >= 120 ? 's' : '')
                             : (Math.round(MAX_SECONDS * 10) / 10) + ' seconds';
  }
  function stamp() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + '-' + p(d.getMinutes()) + '-' + p(d.getSeconds());
  }
  function extFor(type) {
    var t = String(type || '').toLowerCase();
    for (var i = 0; i < EXT.length; i++) if (EXT[i][0].test(t)) return EXT[i][1];
    return '.webm';   // the browser default we could not name; webm is what every default we know is
  }

  /* Pick a container this browser will actually record. Pure and injectable, because it is the one
     piece of this file that behaves differently on Ezra's iPhone than on any machine I can run.
     Returns '' when nothing matches — which is a VALID mimeType option meaning "your default", not a
     failure, and is also what a browser with no isTypeSupported at all should get. */
  function pickMime(isSupported, candidates) {
    var list = candidates || MIME_CANDIDATES;
    if (typeof isSupported !== 'function') return '';
    for (var i = 0; i < list.length; i++) {
      try { if (isSupported(list[i])) return list[i]; } catch (e) {}
    }
    return '';
  }

  function haveRecorder() { return typeof window.MediaRecorder === 'function'; }

  /* ---- the microphone: one acquire, ONE release ------------------------------------------------ */

  // The seam the suite drives. Default: the real thing. A test replaces this with an
  // AudioContext.createMediaStreamDestination() stream — a REAL MediaStream carrying a REAL
  // MediaStreamTrack, so stop() / readyState / MediaRecorder / createMediaStreamSource are all the
  // browser's own, and only the permission prompt is avoided.
  /* The acquisition is published so a caller can WAIT ON IT rather than poll for its side effects
     (queue 226). The suite's recorder test polled `readyState` on a 6s budget and went red about one
     run in twenty when the machine was busy — a test that is red one run in twenty is worse than no
     test, because it trains you to re-run instead of read, and it cost this session real doubt during
     a release. A promise is the signal itself: it cannot be raced, and a genuinely dead mic still
     rejects rather than hanging. */
  var micPending = null;
  /* Is a request for the mic still waiting on its answer, and which request is the newest (queue 916)?
     `arming` stops a return-from-background asking twice; `armGen` lets a late answer to an older
     request know it has been superseded. */
  var arming = false, armGen = 0;
  function openMic() {
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) {
      var e = new Error('getUserMedia unavailable');
      e.name = window.isSecureContext === false ? 'SecurityError' : 'NotFoundError';
      micPending = Promise.reject(e);
      micPending.catch(function () {});   // a rejected promise nobody awaits is an unhandled rejection
      return micPending;
    }
    micPending = md.getUserMedia({ audio: true });
    return micPending;
  }
  /* Is a microphone track still live — or being asked for? Read from the tracks themselves rather than a
     flag, so it cannot disagree with what the browser is actually holding (queue 690 — the audio session
     reads it). A request still waiting on the permission prompt counts: the session must not be turned
     back to playback between asking for the mic and getting it. */
  function micLive() {
    if (arming) return true;
    var tr = (stream && stream.getTracks) ? stream.getTracks() : [];
    for (var i = 0; i < tr.length; i++) if (tr[i] && tr[i].readyState === 'live') return true;
    for (var j = 0; j < micTracks.length; j++) if (micTracks[j] && micTracks[j].readyState === 'live') return true;
    return false;
  }

  /* EVERY exit path calls this. It is deliberately total and idempotent: stopping a stopped track,
     closing a closed context and cancelling a dead rAF are all no-ops, so calling it twice is safe
     and calling it from a path that never acquired anything is safe. */
  function releaseMic() {
    unlistenTracks();
    if (rafId) { try { cancelAnimationFrame(rafId); } catch (e) {} rafId = 0; }
    if (srcNode) { try { srcNode.disconnect(); } catch (e) {} srcNode = null; }
    analyser = null; levelBuf = null;
    // iOS caps live AudioContexts at about four; leaking one per recording eventually kills ALL audio
    // in the app (the same trap js/media.js decodeAudio documents).
    if (ac) { try { if (ac.close) ac.close(); } catch (e) {} ac = null; }
    /* ONE pass over the UNION of "the stream we are holding" and "every track we were handed". They
       are the same objects today (arm() sets both together), and an earlier cut stopped each list in
       its own loop — a mutation check proved that redundant: deleting either loop changed nothing,
       which means neither loop was really the thing being tested. Deduped, there is exactly one place
       a track can be stopped, and removing it is immediately visible.
       micTracks is NOT cleared: a stopped track costs nothing to hold, and it is what lets the suite
       assert readyState === 'ended' instead of trusting this function to have run. */
    var tr = (stream && stream.getTracks) ? stream.getTracks().slice() : [];
    stream = null;
    for (var i = 0; i < micTracks.length; i++) if (tr.indexOf(micTracks[i]) < 0) tr.push(micTracks[i]);
    for (var j = 0; j < tr.length; j++) { try { tr[j].stop(); } catch (e) {} }
    // The mic is gone, so Web Audio goes back to the playback session (queue 690 — see arm).
    if (FM.playbackSession) FM.playbackSession();
  }

  /* ---- level meter ---------------------------------------------------------------------------- */

  function startMeter() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !stream) return;
    /* ONE meter at a time (queue 916, clause 6). A second call used to overwrite `ac` without closing it
       and start a second drawLevel loop whose rAF id then overwrote the first — so releaseMic closed one
       context and cancelled one loop, and the other of each ran until the page was reloaded. iOS allows
       about four live contexts; this file's release note says what leaking them does. */
    if (rafId) { try { cancelAnimationFrame(rafId); } catch (e) {} rafId = 0; }
    if (srcNode) { try { srcNode.disconnect(); } catch (e) {} srcNode = null; }
    if (ac) { try { if (ac.close) ac.close(); } catch (e) {} ac = null; }
    try {
      ac = new AC();
      if (ac.resume) { try { ac.resume(); } catch (e) {} }   // iOS hands back a suspended context
      srcNode = ac.createMediaStreamSource(stream);
      analyser = ac.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.4;
      srcNode.connect(analyser);
      // NOT connected to ac.destination — monitoring your own mic through the speakers is a feedback
      // loop, and on a phone it is a howl.
      levelBuf = new Uint8Array(analyser.fftSize);
    } catch (e) { analyser = null; return; }
    lastLevelAt = Date.now();
    silentFor = 0;
    drawLevel();
  }

  function drawLevel() {
    rafId = requestAnimationFrame(drawLevel);
    if (!analyser || !levelBuf) return;
    analyser.getByteTimeDomainData(levelBuf);
    var sum = 0;
    for (var i = 0; i < levelBuf.length; i++) { var v = (levelBuf[i] - 128) / 128; sum += v * v; }
    var rms = Math.sqrt(sum / levelBuf.length);
    // A voice sits well below full scale, so show it on a curve rather than linearly — otherwise the
    // bar never leaves the left-hand tenth and reads as "the mic is dead".
    var shown = Math.max(0, Math.min(1, Math.pow(rms * 4.2, 0.62)));
    if (ui.level) ui.level.style.width = (shown * 100).toFixed(1) + '%';
    if (ui.card) ui.card.dataset.level = shown.toFixed(3);   // the probe/suite reads this, not a pixel

    var now = Date.now(), dt = (now - lastLevelAt) / 1000; lastLevelAt = now;
    silentFor = rms < SILENT_RMS ? silentFor + dt : 0;
    if (ui.quiet) ui.quiet.classList.toggle('hidden', !(trackMuted || silentFor > SILENT_AFTER));
  }

  function unlistenTracks() {
    trackListeners.forEach(function (l) { l.track.removeEventListener(l.type, l.fn); });
    trackListeners = []; trackMuted = false;
  }
  function listenTracks() {
    unlistenTracks();
    var tracks = stream.getAudioTracks();
    function quiet() {
      trackMuted = tracks.some(function (t) { return t.muted; });
      silentFor = 0;
      if (ui.quiet) ui.quiet.classList.toggle('hidden', !trackMuted);
    }
    tracks.forEach(function (track) {
      function listen(type, fn) {
        track.addEventListener(type, fn);
        trackListeners.push({ track: track, type: type, fn: fn });
      }
      listen('ended', function () { stop(MIC_GONE); });
      listen('mute', quiet);
      listen('unmute', quiet);
    });
    quiet();
  }

  /* ---- the panel ------------------------------------------------------------------------------- */

  function build() {
    /* The geometry comes from the ID, and there is deliberately no `.vr-overlay` class beside it.
       js/elements-browser.js gives its root a class that has no rules anywhere, and that is exactly
       why "#el-browser opens with a 0x247 box" was so hard to see by reading (there is a regression
       test about it). One name, one place it is styled. */
    root = el('div', 'hidden');
    root.id = 'vr-overlay';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Record voice');

    var card = el('div', 'vr-card'); ui.card = card;
    /* The signature travelling edge-light (queue 291) — the same ring the sound-effects sheet and the
       open project card use, not a copy of it. */
    FM.glintRing(card, 'vr-glint');

    var top = el('div', 'vr-top');
    top.appendChild(el('div', 'vr-title', 'Record voice'));
    var x = el('button', 'vr-close', '✕');
    x.type = 'button'; x.setAttribute('aria-label', 'Close');
    if (FM.drawnX) FM.drawnX(x, 22);   // queue 965: one drawn ✕ for the app
    x.addEventListener('click', function () { close(); });
    top.appendChild(x);
    card.appendChild(top);

    // Said on the panel, not only in a changelog: this is the question anyone sensible asks before
    // letting an app hear them.
    card.appendChild(el('div', 'vr-privacy', 'Stays on this device — stored beside your imported files. Nothing is uploaded.'));

    ui.msg = el('div', 'vr-msg hidden');
    card.appendChild(ui.msg);

    var meter = el('div', 'vr-meter');
    meter.setAttribute('aria-hidden', 'true');
    ui.level = el('div', 'vr-meter-fill');
    meter.appendChild(ui.level);
    card.appendChild(meter);
    ui.meter = meter;

    ui.quiet = el('div', 'vr-quiet hidden', 'No sound is reaching the mic — check it isn’t muted or in use by another app.');
    card.appendChild(ui.quiet);

    var timeRow = el('div', 'vr-timerow');
    ui.time = el('div', 'vr-time', '0:00');
    ui.time.setAttribute('role', 'timer');
    timeRow.appendChild(ui.time);
    ui.cap = el('div', 'vr-cap', '/ ' + clock(MAX_SECONDS));
    timeRow.appendChild(ui.cap);
    card.appendChild(timeRow);

    ui.status = el('div', 'vr-status', '');
    card.appendChild(ui.status);

    ui.rec = el('button', 'vr-rec');
    ui.rec.type = 'button';
    ui.rec.appendChild(el('span', 'vr-rec-mark'));
    ui.rec.addEventListener('click', onRecTap);
    ui.recwrap = el('div', 'vr-recwrap');
    ui.recwrap.appendChild(ui.rec);
    card.appendChild(ui.recwrap);

    /* PLAYBACK. The <audio> element is the engine but never the UI: a native `controls` bar paints a
       white pill across the middle of a dark glass card (screenshotted at 390x844 — it is the one
       thing on the panel that does not look like this app), and it renders differently again on iOS.
       So it is hidden and driven by a play button, a progress bar and a readout in the panel's own
       language. The play button also gives iOS the user gesture it needs before a blob URL will
       sound at all. */
    ui.audio = el('audio', 'vr-audio');
    ui.audio.preload = 'metadata';
    ui.audio.setAttribute('hidden', '');
    card.appendChild(ui.audio);

    ui.playrow = el('div', 'vr-playrow hidden');
    ui.playBtn = el('button', 'vr-playbtn');
    ui.playBtn.type = 'button';
    ui.playBtn.setAttribute('aria-label', 'Play the recording');
    ui.playBtn.innerHTML = PLAY_ICON;   // a literal constant, never user text — see el()'s note
    ui.playBtn.addEventListener('click', togglePlayback);
    ui.playrow.appendChild(ui.playBtn);
    ui.playBar = el('div', 'vr-playbar');
    ui.playFill = el('div', 'vr-playfill');
    ui.playBar.appendChild(ui.playFill);
    // Tap or DRAG anywhere along the bar to scrub — a ten-minute take needs it. Pointer capture is
    // what makes the drag survive a finger that wanders off the 8px track it started on.
    var scrub = function (ev) {
      var r = ui.playBar.getBoundingClientRect();
      var d = ui.audio.duration;
      if (!(d > 0) || !isFinite(d)) d = seconds;
      if (!(d > 0) || !r.width) return;
      ui.audio.currentTime = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * d;
      paintPlayback();
    };
    ui.playBar.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      try { ui.playBar.setPointerCapture(ev.pointerId); } catch (e) {}
      scrub(ev);
    });
    ui.playBar.addEventListener('pointermove', function (ev) {
      if (ui.playBar.hasPointerCapture && ui.playBar.hasPointerCapture(ev.pointerId)) scrub(ev);
    });
    ui.playrow.appendChild(ui.playBar);
    ui.playTime = el('div', 'vr-playtime', '0:00');
    ui.playrow.appendChild(ui.playTime);
    card.appendChild(ui.playrow);
    ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata'].forEach(function (k) {
      ui.audio.addEventListener(k, paintPlayback);
    });

    ui.lands = el('div', 'vr-lands hidden', '');
    card.appendChild(ui.lands);

    /* Two rows, not three-across. "Add to timeline" wrapped to two lines at 390px in a 3-up row
       (measured: 100px columns), and the primary action was the same size as the two it competes
       with. Full width on its own row, with the pair beneath it. */
    ui.add = el('button', 'vr-btn vr-btn--add', 'Add to timeline');
    ui.add.type = 'button';
    ui.add.addEventListener('click', commit);
    ui.addrow = el('div', 'vr-actions vr-actions--primary');
    ui.addrow.appendChild(ui.add);
    card.appendChild(ui.addrow);

    var acts = el('div', 'vr-actions');
    ui.retake = el('button', 'vr-btn', 'Retake');
    ui.retake.type = 'button';
    ui.retake.addEventListener('click', retake);
    ui.cancel = el('button', 'vr-btn', 'Cancel');
    ui.cancel.type = 'button';
    ui.cancel.addEventListener('click', function () { close(); });
    acts.appendChild(ui.cancel); acts.appendChild(ui.retake);
    ui.actions = acts;
    card.appendChild(acts);

    // Tap the backdrop to dismiss, the same as the effect browser. The card's own taps must not
    // count, hence the target check.
    root.addEventListener('pointerdown', function (ev) { if (ev.target === root) close(); });
    root.appendChild(card);
    document.body.appendChild(root);
  }

  var PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6L19 12z"/></svg>';
  var PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="5" width="3.6" height="14" rx="1"/><rect x="13.4" y="5" width="3.6" height="14" rx="1"/></svg>';
  function togglePlayback() {
    if (!ui.audio || !ui.audio.src) return;
    if (ui.audio.paused) { var pr = ui.audio.play(); if (pr && pr.catch) pr.catch(function () {}); }
    else ui.audio.pause();
  }
  function paintPlayback() {
    if (!ui.audio) return;
    var d = ui.audio.duration, t = ui.audio.currentTime || 0;
    // A MediaRecorder blob can report Infinity here for the same reason it does to the importer;
    // fall back to the length we measured rather than drawing a bar that never moves.
    if (!(d > 0) || !isFinite(d)) d = seconds || 0;
    ui.playFill.style.width = (d > 0 ? Math.max(0, Math.min(1, t / d)) * 100 : 0).toFixed(1) + '%';
    ui.playTime.textContent = clock(t) + ' / ' + clock(d);
    var playing = !ui.audio.paused && !ui.audio.ended;
    ui.playBtn.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
    ui.playBtn.setAttribute('aria-label', playing ? 'Pause the recording' : 'Play the recording');
  }

  function say(text, kind) {
    if (!ui.msg) return;
    ui.msg.textContent = text || '';
    ui.msg.classList.toggle('hidden', !text);
    ui.msg.classList.toggle('vr-msg--bad', kind === 'bad');
  }

  function paint() {
    if (!root) return;
    var rec = state === 'recording', rev = state === 'review', bad = state === 'error';
    var arming = state === 'idle' && !stream;
    root.dataset.state = state;                       // the probe and the suite read this, not pixels
    ui.rec.classList.toggle('rec', rec);
    ui.rec.disabled = bad || rev || arming;           // no "armed" button before the mic is actually up
    ui.rec.setAttribute('aria-label', rec ? 'Stop recording' : 'Start recording');
    ui.rec.title = rec ? 'Stop recording' : 'Start recording';
    ui.meter.classList.toggle('hidden', rev || bad);
    ui.recwrap.classList.toggle('hidden', rev || bad);
    ui.playrow.classList.toggle('hidden', !rev);
    ui.lands.classList.toggle('hidden', !rev);
    ui.addrow.classList.toggle('hidden', !rev);
    // Retake is also the way back from a failure, so it survives the error state (relabelled there).
    ui.retake.classList.toggle('hidden', !(rev || bad));
    // CANCEL STAYS THROUGHOUT, including mid-take: changing your mind halfway through a recording is
    // the commonest thing you do here, and it must not need the ✕ or a tap-out to find.
    ui.cancel.textContent = rec ? 'Discard' : 'Cancel';
    // Re-enabled here, not only in commit(): commit() disables it so one tap cannot fire two adds,
    // and paint() is the one place that owns control state — leaving the reset to commit() left the
    // button dead for every LATER recording in the session.
    ui.add.disabled = !rev;
    ui.time.classList.toggle('warn', rec && (MAX_SECONDS - seconds) <= WARN_AT);
    ui.cap.classList.toggle('hidden', rev || bad);
    ui.time.classList.toggle('hidden', rev || bad);
    if (!rec) ui.quiet.classList.add('hidden');
    ui.status.textContent =
      arming ? 'Asking for the microphone…'
      : state === 'idle' ? 'Mic is live — tap to record'
      : rec ? 'Recording…'
      : rev ? 'Recorded ' + seconds.toFixed(1) + 's — mic released'
      : '';
  }

  /* ---- open / close ---------------------------------------------------------------------------- */

  function open() {
    if (state !== 'closed') return;          // a second tap on Record voice… must not stack panels
    if (!root) build();
    chunks = []; blob = null; seconds = 0; silentFor = 0;
    say('');
    root.classList.remove('hidden');
    state = 'idle';
    ui.time.textContent = '0:00';
    if (ui.level) ui.level.style.width = '0%';

    // Recording over live playback would put the project's own audio into the take and fight for the
    // decoder. Pause rather than refuse: pausing is what you were about to do anyway, and refusing
    // would just be a control that does nothing until you guess why.
    wasPlaying = !!FM.playing;
    if (wasPlaying && FM.pause) {
      try { FM.pause(); } catch (e) {}
      say('Playback paused so the take is clean.');
    }

    listen();
    paint();
    arm();
    vr2Begin();   // #1255 MRV2: under the look in the Full editor the recorder takes the add-layer row's place
  }

  /* The panel's three window listeners, put on by open() and taken off by close(). Its own function since 1193 (hunt LOW
     #8), because a take whose add failed re-opens the panel into review (reviewAgain) and needs exactly these back. */
  function listen() {
    /* Hidden → stop the take and let go of the mic. VISIBLE AGAIN → put the mic back, but only if
       the panel is sitting idle without one. That second half is not symmetry for its own sake: the
       too-short branch below re-arms, and if the app was backgrounded at that moment it would open
       the microphone again while the app is not even on screen. So the too-short path refuses to
       re-arm while hidden, and this is what makes the panel usable again when you come back. */
    /* NOT while an acquisition is already in flight (queue 916, clause 6). `idle && !stream` is also
       exactly the state of a panel whose permission prompt is still up — paint() calls it "Asking for
       the microphone…" — so switching apps and back during the prompt used to ask a SECOND time. Both
       requests resolved, both became "the" stream, and only the second was ever released: the first
       mic stayed live (recording light on until a reload) and its meter AudioContext leaked. */
    onVis = function () {
      if (document.hidden) bgStop();
      else if (state === 'idle' && !stream && !arming) arm(true);
    };
    document.addEventListener('visibilitychange', onVis);
    onHide = function () { releaseMic(); };   // the page is going away; nothing else will run
    window.addEventListener('pagehide', onHide);
    onKey = function (e) {
      if (!root || root.classList.contains('hidden')) return;
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault(); e.stopPropagation();   // document CAPTURE, so app.js's window handler never sees it
        close();
      }
    };
    document.addEventListener('keydown', onKey, true);
  }

  /* Acquire the mic and start the meter. Separate from open() because Retake — and the too-short
     path — run it again. `keepMsg` matters: re-arming after "Too short, nothing was recorded" used
     to WIPE that sentence on its way past, so the one state where the panel has something important
     to say was the one state it said nothing. */
  function arm(keepMsg) {
    if (!haveRecorder()) {
      fail('This browser can’t record audio (no MediaRecorder). Import an audio file instead.');
      return;
    }
    if (!keepMsg) say('');
    /* micPending is published SYNCHRONOUSLY here, and it resolves only once the tracks are actually
     * in hand (queue 256). Both halves matter and both were wrong.
     * The acquisition runs on a microtask, so anyone asking for the pending promise in the same turn
     * as open() got NULL — which is exactly what the suite does. v7.98 added "await the real signal
     * instead of polling" to fix a flake, and that await was silently never taken: it saw null, fell
     * through to the poll it was replacing, and the flake stayed. It cost a release, because
     * tools/ship.sh correctly refused to push on the red run.
     * And it resolves AFTER the tracks are assigned rather than when getUserMedia returns, so
     * awaiting it means "the mic is ready" rather than "the request came back" — otherwise a waiter
     * can wake before micTracks is set and find nothing, which is the same race one level down. */
    var gen = ++armGen;
    arming = true;
    /* HAND THE AUDIO SESSION BACK TO WEBKIT BEFORE ASKING FOR THE MIC (queue 690). js/audio-fx.js sets
       navigator.audioSession to 'playback' so Web Audio is not muted by the silent switch — but on an iPhone
       that override wins over WebKit's own choice for a capture (play-and-record), and a playback-only
       session cannot record. 'auto' is exactly what a recording had before the override existed;
       FM.playbackSession leaves it there while a mic track is live (micLive) and puts 'playback' back
       from releaseMic. Here rather than inside openMic so the suite's permission-free mic, which replaces
       openMic, still goes through it. */
    try { if (navigator.audioSession && navigator.audioSession.type === 'playback') navigator.audioSession.type = 'auto'; } catch (e) {}
    var chain = Promise.resolve().then(FM.voiceRec._openMic).then(function (s) {
      if (gen === armGen) arming = false;
      /* Closed while the permission prompt was up — or a mic is ALREADY held, because a second request
         (an older one outliving a close-and-reopen, or any path that re-arms) resolved after the first
         had delivered (queue 916). Either way this stream is surplus: stop it here, or nothing ever will —
         releaseMic only knows the one in `stream`. */
      if (state === 'closed' || stream) {
        try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        return s;
      }
      stream = s;
      micTracks = s.getTracks ? s.getTracks() : [];
      state = 'idle';
      startMeter();
      paint();
      return s;
    });
    micPending = chain;
    chain.catch(function (err) {
      if (gen === armGen) arming = false;
      // A superseded request failing must not tear down a mic a newer one already delivered (queue 916).
      if (gen !== armGen || stream) return;
      var n = (err && err.name) || '';
      var m = n === 'NotAllowedError' || n === 'PermissionDeniedError' ? 'Microphone blocked. Allow mic access for this site, then tap ' + AGAIN + '.'
        : n === 'SecurityError' ? 'Recording needs a secure page (https, or localhost). Import an audio file instead.'
        : n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError' ? 'No microphone found. Connect one, then tap ' + AGAIN + '.'
        : n === 'NotReadableError' || n === 'TrackStartError' ? 'The microphone is busy — another app is using it. Close it, then tap ' + AGAIN + '.'
        : 'Could not open the microphone' + (n ? ' (' + n + ')' : '') + '.';
      fail(m);
    });
  }

  /* What the way back from a failure reads, on the button and in the messages that send him to it: one word for both, here, so they
     cannot drift apart again (#1351 item 4: the messages said tap Retake while the button under them read Try again). */
  var AGAIN = 'Try again';

  // Never a control that silently does nothing: every failure says what happened, in words, and
  // leaves one way forward.
  function fail(msg) {
    releaseMic();
    state = 'error';
    say(msg, 'bad');
    ui.retake.textContent = AGAIN;
    paint();
  }

  function close() {
    if (state === 'closed') return;
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
    recorder = null;
    stopTick(); stopWatch();
    releaseMic();                        // the exit path that catches every other one
    revoke();
    chunks = []; blob = null;
    state = 'closed';
    if (root) root.classList.add('hidden');
    if (onVis) { document.removeEventListener('visibilitychange', onVis); onVis = null; }
    if (onHide) { window.removeEventListener('pagehide', onHide); onHide = null; }
    if (onKey) { document.removeEventListener('keydown', onKey, true); onKey = null; }
    if (ui.retake) ui.retake.textContent = 'Retake';
  }

  function revoke() {
    if (ui.audio) { try { ui.audio.pause(); } catch (e) {} ui.audio.removeAttribute('src'); try { ui.audio.load(); } catch (e) {} }
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} blobUrl = null; }
  }

  /* ---- record / stop ---------------------------------------------------------------------------- */

  function onRecTap() {
    if (state === 'recording') { stop(''); return; }
    if (state === 'idle') start();
  }

  /* Backgrounded mid-take: iOS suspends the recorder, so anything after this moment is lost anyway.
     Stop and KEEP what was captured rather than throwing the take away, and let go of the mic — a
     recording indicator burning while the app is not even on screen is the worst case here.
     Module-level rather than a closure inside open(), so the suite can drive this exact path without
     having to redefine document.hidden. */
  function bgStop() {
    if (state === 'recording') stop('The app went to the background, so the take stopped there.');
  }

  function start() {
    if (state !== 'idle' || !stream) return;
    ui._note = '';
    if (FM.playing && FM.pause) { try { FM.pause(); } catch (e) {} }   // belt and braces
    mime = pickMime(window.MediaRecorder && MediaRecorder.isTypeSupported
      ? MediaRecorder.isTypeSupported.bind(MediaRecorder) : null);
    chunks = [];
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch (e) {
      try { recorder = new MediaRecorder(stream); mime = ''; }   // the chosen type was refused anyway
      catch (e2) { fail('This browser refused to start a recording (' + (e2.name || 'error') + ').'); return; }
    }
    recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onerror = function () { fail('The recording stopped with an error.'); };
    recorder.onstop = finish;
    try { recorder.start(250); } catch (e) { fail('This browser refused to start a recording.'); return; }
    startedAt = Date.now(); seconds = 0; silentFor = 0;
    state = 'recording';
    listenTracks();
    say('');
    paint();
    startTick();
  }

  function startTick() {
    stopTick();
    tickId = setInterval(function () {
      seconds = (Date.now() - startedAt) / 1000;
      ui.time.textContent = clock(seconds);
      var left = MAX_SECONDS - seconds;
      ui.time.classList.toggle('warn', left <= WARN_AT);
      if (left <= WARN_AT && left > 0) say(Math.ceil(left) + 's left — ' + capWords() + ' is the limit for one take.');
      if (seconds >= MAX_SECONDS) stop('Stopped at the ' + capWords() + ' limit — everything up to here is kept.');
    }, 200);
  }
  function stopTick() { if (tickId) { clearInterval(tickId); tickId = 0; } }

  // `note` is shown after the take lands in review — used by the cap and by the backgrounding path.
  function stop(note) {
    if (state !== 'recording' || watchId) return;
    unlistenTracks();
    seconds = (Date.now() - startedAt) / 1000;
    stopTick();
    ui._note = note || '';
    if (recorder) {
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch (e) {}
      /* onstop is the FAST path, not the only one. A MediaRecorder stopped in the same tick it
         started has no encoded data to flush, and there is no guarantee across browsers that it
         still fires 'stop' — and if it does not, the panel sits on "Recording…" with a stop button
         that does nothing, forever. That is the worst failure this screen can have, so it gets a
         watchdog: finish() runs either way, and whichever arrives second is a no-op because
         finish() only acts while the state is still 'recording'. */
      watchId = setTimeout(function () { watchId = 0; finish(); }, 900);
      return;
    }
    finish();
  }
  function stopWatch() { if (watchId) { clearTimeout(watchId); watchId = 0; } }

  function finish() {
    if (state !== 'recording') return;
    stopWatch();
    if (tickId) { seconds = (Date.now() - startedAt) / 1000; stopTick(); }
    if (!ui._note && micTracks.some(function (t) { return t && t.readyState === 'ended'; })) ui._note = MIC_GONE;
    recorder = null;
    // THE MIC GOES DOWN THE INSTANT THE TAKE ENDS. Review, retake and Add all work off the blob, so
    // there is no reason to keep the indicator lit while you listen back.
    releaseMic();
    blob = chunks.length ? new Blob(chunks, { type: mime || (chunks[0] && chunks[0].type) || '' }) : null;
    chunks = [];

    // Zero-length: tapped stop the instant you tapped record, or a recorder that produced nothing.
    // This must NOT become a layer — an empty audio clip on the timeline is worse than no clip.
    if (!blob || !blob.size || seconds < MIN_SECONDS) {
      blob = null;
      state = 'idle';
      say('Too short — nothing was recorded. Hold the take for at least a moment.', 'bad');
      ui.time.textContent = '0:00';
      paint();
      // Put the mic back so the next tap works — keeping the message. NOT while the page is hidden:
      // this same branch runs when a backgrounded take turns out to be too short, and re-arming there
      // would re-open the microphone with the app off screen. The visibilitychange handler above
      // re-arms instead, the moment you come back.
      if (!document.hidden) arm(true);
      return;
    }

    blobUrl = URL.createObjectURL(blob);
    ui.audio.src = blobUrl;
    paintPlayback();
    paintLands();
    state = 'review';
    say(ui._note || '');
    ui._note = '';
    paint();
  }
  function paintLands() {
    landsFirst = !!(FM.scene && FM.scene.layers && FM.scene.layers.length === 0);
    landsAt = FM.time || 0;
    ui.lands.textContent = landsFirst
      ? 'Will start the composition at 0:00.'
      : 'Lands at ' + clockFine(landsAt) + ' — where the playhead is, same as an import.';
  }

  /* 1193 (hunt LOW #8): A TAKE WHOSE ADD FAILED COMES BACK, IT IS NOT THROWN AWAY. commit() closes the panel before the add
     settles (and close() drops the blob), so an add that rejected (FM.loadVideoFile's 20 s metadata timer across an iOS
     suspension, the element's 'error', an addMediaLayer throw) left a toast and nothing else: no layer, no retry, no library
     copy, and the take existed nowhere. The panel goes back into review with the same bytes, Add enabled, so one more tap
     tries again (and while it is in review the update hold in index.html fmSwBusy keeps a new build from reloading it).
     Only into a panel still closed: one opened again for a new take meanwhile is his, and is left alone. */
  function reviewAgain(b, secs) {
    if (state !== 'closed' || !root || !b || !b.size) return false;
    blob = b; seconds = secs || 0; chunks = [];
    root.classList.remove('hidden');
    listen();
    blobUrl = URL.createObjectURL(b);
    ui.audio.src = blobUrl;
    paintPlayback();
    /* Paused FIRST (1193 review #1). He may have pressed play while the add was in flight: open() pauses for exactly this
       reason, and addMediaLayer places the take at FM.time at the next Add, so a sentence painted over a running playhead
       names a place the take will not go, and the take's own Play doubles the project's audio. Before paintLands, because
       pause() can move FM.time (it snaps to a frame). */
    if (FM.pause && FM.playing) { try { FM.pause(); } catch (e) {} }
    paintLands();
    state = 'review';
    say('It did not go in, so the take is still here — tap Add to timeline to try again.', 'bad');
    paint();
    vr2Begin();
    return true;
  }

  function retake() {
    revoke();
    blob = null; chunks = []; seconds = 0;
    ui.time.textContent = '0:00';
    ui.retake.textContent = 'Retake';
    state = 'idle';
    say('');
    paint();
    arm();
  }

  /* ---- commit: the SAME path an import takes ---------------------------------------------------- */

  function commit() {
    if (state !== 'review' || !blob) return;
    var b = blob, secs = seconds;
    ui.add.disabled = true;
    var name = 'Voice ' + stamp() + extFor(b.type || mime);
    var file;
    try {
      file = new File([b], name, { type: b.type || mime || 'audio/webm', lastModified: Date.now() });
    } catch (e) {   // very old Safari has no File constructor — the Blob still imports, just unnamed
      file = b; try { file.name = name; } catch (e2) {}
    }
    close();          // the panel is done; the mic is already down, and close() proves it
    /* b and secs are held by this closure until the add settles (1193): on a failure the take goes back into review. */
    FM.voiceRec.addFile(file, secs).catch(function (err) {
      /* NOT when the take went in after all (1193 review #2). Most of what addMediaLayer can throw runs AFTER FM.insertLayer
         (refreshAll, seekVideosToTime, history.commit, the save), so the layer is in the scene: bringing the take back would
         say it did not go in over a layer that did, and Add would put in a second copy. Found by this very File on a layer's
         media record (FM.loadVideoFile puts the File it was handed on its record, and FM.media.set stores that record); a
         throw before the insert finds none, so the take comes back. */
      var landed = false;
      try {
        landed = ((FM.scene && FM.scene.layers) || []).some(function (l) { var m = FM.media && FM.media.get(l.id); return !!(m && m.file === file); });
      } catch (e) {}
      if (!landed) { try { reviewAgain(b, secs); } catch (e) {} }
      if (FM.reportError) FM.reportError('adding a voice recording', err);   // queue 674
      if (FM.toast) FM.toast('Could not add the recording \u2014 the details are in Settings \u2192 Last error \u2192 Copy', 6000);
    });
  }

  /* Exactly js/app.js handleFiles()'s audio branch, plus one correction that only a recording needs:
     a MediaRecorder blob often reports duration 0 or Infinity until the whole file is scanned, and
     FM.addMediaLayer would then give it the 5-second default from Settings instead of its real
     length. We MEASURED the take, so hand that number over when the file will not say. */
  async function addFile(file, measured) {
    /* 1176 leftover (the doors js/app.js handleFiles does not cover): A NEW BUILD WAITS UNTIL THE TAKE IS IN. commit() closes the
       panel first, so from there to the clip landing the hold's voice-take check (index.html fmSwBusy, 'recording' / 'review')
       no longer saw it and nothing else showed busy: a build landing then reloaded the app, and the take exists nowhere but here.
       Counted in FM._importing, which fmSwBusy reads, until the finally. The try is not re-indented, so its lines keep their
       history. */
    FM._importing = (FM._importing || 0) + 1;
    try {
    var rec = await FM.loadVideoFile(file);
    if (!(rec.duration > 0) && measured > 0) rec.duration = measured;
    FM.addMediaLayer(rec);
    if (FM.toast) FM.toast('Recording added — ' + (rec.duration || measured || 0).toFixed(1) + 's');
    return rec;
    } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
  }

  /* ═══ #1255 MRV2: RECORD ON THE TIMELINE (1255-PICKS row 176, the recommended by his default rule; boards menus2/MRV2-dark-phone and
     MRV-REC-{light-phone,dark-desk,light-desk}) ═══════════════════════════════════════════════════════════════════════════════════
     ONLY UNDER THE NEW LOOK IN THE FULL EDITOR (FM._fullLook). UI ONLY: the capture, the encoding, the mic's release on every exit,
     the take's review, Retake, Cancel and Add are this file's own functions above, untouched; their panel is laid out again.
     THE RECORDER TAKES THE ADD-LAYER ROW'S PLACE, SO THE SCREEN DOES NOT MOVE: the panel's controls become one bar exactly where the
     timeline's add-layer row is (the row grows to the recorder's height, so the lanes under it move down as the board draws them),
     and under the bar a Voice lane where the take grows from where it will land while it records. Recording, the bar is Discard,
     the red dot with the time and the cap, and the stop key; on a computer also the level and Recording, and the stop key says Stop
     (Space starts and stops). After a take: its play key, the scrub with its knob on a track in sight (rule 12) and the times, then
     Cancel, Retake and Add to timeline; the lane shows the take dashed where it lands, with Lands at and the time. The panel's
     privacy line, its how-to status line and its sentence about where a take lands go (rule 14: "Lands at" on the take says it);
     the messages that report a state or an error stay, under the bar. The rest of the editor stays in sight and does not take a
     tap while the recorder is up (as the panel's scrim did not), and the top of a phone's screen is not dimmed (no scrim).
     With the look off, or in the Simple editor, the panel is today's, and its controls are put back in today's order. */
  var vr2 = null;   // the parts it adds, built once: { bar, lane, gut, trk, take, cv, tn, wedge, dot, word, stat, shield, ... }
  var MIC_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.8 11.2v.6a6.2 6.2 0 0 0 12.4 0v-.6M12 18v3M8.8 21h6.4"/></svg>';
  function vr2Build() {
    vr2 = { wrapped: false, raf: 0, peaks: [], pps: 0, t0: 0, was: 'closed', on: false, gutW: 0 };
    vr2.shield = el('div', 'vr2-shield');
    vr2.bar = el('div', 'vr2-bar');
    vr2.dot = el('i', 'vr2-dot');
    vr2.word = el('span', 'vr2-word', '');
    vr2.stat = el('span', 'vr2-stat', '');
    vr2.lane = el('div', 'vr2-lane');
    vr2.gut = el('div', 'vr2-gut');
    vr2.gut.innerHTML = '<span class="vr2-mic">' + MIC_ICO + '</span>';   // a literal constant, never user text
    vr2.gut.appendChild(el('span', 'vr2-voice', 'Voice'));
    vr2.trk = el('div', 'vr2-trk');
    vr2.take = el('div', 'vr2-take');
    vr2.cv = el('canvas', 'vr2-cv');
    vr2.cv.setAttribute('aria-hidden', 'true');
    vr2.take.appendChild(vr2.cv);
    vr2.wedge = el('i', 'vr2-wedge');
    vr2.tn = el('span', 'vr2-tn', '');
    vr2.trk.append(vr2.take, vr2.wedge, vr2.tn);
    vr2.lane.append(vr2.gut, vr2.trk);
    vr2.onKey = function (e) {
      if (!vr2 || !vr2.on || state === 'closed') return;
      var tag = (e.target && e.target.tagName) || '';
      if ((e.key === ' ' || e.code === 'Space') && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag) && (state === 'recording' || state === 'idle')) {
        e.preventDefault(); e.stopPropagation();
        if (e.repeat) return;   // a held Space starts the take once; its repeats must not stop it half a second in
        if (!ui.rec.disabled) onRecTap();
      }
    };
  }
  // the panel's controls, from the privacy line's next sibling to its end, go into the bar in their own order (and back)
  function vr2Wrap(on) {
    var card = ui.card;
    if (on && !vr2.wrapped) {
      var first = ui.msg, nodes = [];
      for (var n = first; n; n = n.nextSibling) nodes.push(n);
      nodes.forEach(function (x) { vr2.bar.appendChild(x); });
      ui.timerow = ui.time.parentNode;
      ui.timerow.insertBefore(vr2.dot, ui.time);
      ui.rec.appendChild(vr2.word);
      vr2.bar.appendChild(vr2.stat);
      card.append(vr2.bar, vr2.lane);
      root.insertBefore(vr2.shield, root.firstChild);
      vr2.wrapped = true;
    } else if (!on && vr2.wrapped) {
      [vr2.dot, vr2.word, vr2.stat, vr2.shield].forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      while (vr2.bar.firstChild) card.insertBefore(vr2.bar.firstChild, vr2.bar);
      card.removeChild(vr2.bar); card.removeChild(vr2.lane);
      vr2.wrapped = false;
    }
  }
  function vr2Begin() {
    if (!root || !ui.card) return;
    var on = !!(FM._fullLook && FM._fullLook());
    if (!vr2) { if (!on) return; vr2Build(); }
    vr2Wrap(on);
    root.classList.toggle('vr2', on);
    vr2.on = on;
    if (!on) { vr2End(); return; }
    document.body.classList.add('vr2-open');
    window.removeEventListener('keydown', vr2.onKey, true);
    window.addEventListener('keydown', vr2.onKey, true);
    vr2.was = '';
    vr2.landsFirst = !!(FM.scene && FM.scene.layers && FM.scene.layers.length === 0);
    if (!vr2.raf) vr2.raf = requestAnimationFrame(vr2Frame);
    vr2Place(true);
  }
  function vr2End() {
    if (!vr2) return;
    if (vr2.raf) { cancelAnimationFrame(vr2.raf); vr2.raf = 0; }
    window.removeEventListener('keydown', vr2.onKey, true);
    document.body.classList.remove('vr2-open');
    document.body.style.removeProperty('--vr2-h');
  }
  // where the add-layer row is, and the column its + sits in (the lanes' heads), in screen px
  function vr2Anchor() {
    var tl = document.getElementById('timeline'), tracks = document.getElementById('tl-tracks');
    if (!tl || !tracks) return null;
    var row = tracks.querySelector('.tl-addrow'), head = row && row.querySelector('.tl-addrow-head');
    var tr = tl.getBoundingClientRect(), rr = row ? row.getBoundingClientRect() : null;
    var hr = head ? head.getBoundingClientRect() : null;
    return { tl: tl, tr: tr, row: row, top: rr && rr.height > 0 ? rr.top : tracks.getBoundingClientRect().top, headRight: hr && hr.width > 0 ? hr.right : tr.left + (FM._tlHeadW ? FM._tlHeadW() : 72) };
  }
  function vr2Place(first) {
    var a = vr2Anchor(), card = ui.card;
    if (!a) return;
    var h = Math.ceil(card.getBoundingClientRect().height) || 0;
    if (h && document.body.style.getPropertyValue('--vr2-h') !== h + 'px') document.body.style.setProperty('--vr2-h', h + 'px');
    // the row in sight: the timeline's own vertical scroll, never its horizontal one (that is the playhead)
    if (a.row) {
      var rr = a.row.getBoundingClientRect();
      if (rr.top < a.tr.top - 0.5) a.tl.scrollTop -= Math.ceil(a.tr.top - rr.top);
      else if (first && rr.bottom > a.tr.bottom + 0.5) a.tl.scrollTop += Math.ceil(Math.min(rr.bottom - a.tr.bottom, rr.top - a.tr.top));
      a = vr2Anchor();
    }
    // written only when they move: a style written every frame would lay the page out again every frame while it records
    var at = [Math.round(a.top), Math.round(a.tr.left), Math.round(a.tl.clientWidth || a.tr.width)].join(',');
    if (at !== vr2.at) {
      vr2.at = at;
      card.style.setProperty('--vr2-top', Math.round(a.top) + 'px');
      card.style.setProperty('--vr2-left', Math.round(a.tr.left) + 'px');
      card.style.setProperty('--vr2-width', Math.round(a.tl.clientWidth || a.tr.width) + 'px');
    }
    var lr = vr2.lane.getBoundingClientRect(), gw = Math.max(40, Math.round(a.headRight - lr.left));
    if (gw !== vr2.gutW) { vr2.gutW = gw; vr2.lane.style.setProperty('--vr2-gut', gw + 'px'); }
  }
  // where a moment sits across the lane's track, in its own px
  function vr2X(t) {
    var inner = document.getElementById('tl-inner');
    if (!inner || !FM.timeline || !FM.timeline.timeToX) return null;
    return inner.getBoundingClientRect().left + FM.timeline.timeToX(t) - vr2.trk.getBoundingClientRect().left;
  }
  function vr2Frame() {
    vr2.raf = requestAnimationFrame(vr2Frame);
    if (state === 'closed') { vr2End(); return; }
    if (!(FM._fullLook && FM._fullLook())) { vr2Begin(); return; }   // the look turned off (or the Simple editor): today's panel
    if (state !== vr2.was) {
      if (state === 'recording') { vr2.peaks = []; vr2.pps = FM.timeline && FM.timeline.pxPerSec ? FM.timeline.pxPerSec() : 40; vr2.t0 = vr2.landsFirst ? 0 : (FM.time || 0); }
      vr2.was = state;
    }
    var rec = state === 'recording', rev = state === 'review';
    vr2.word.textContent = rec ? 'Stop' : 'Record';
    vr2.stat.textContent = (state === 'idle' && !stream) ? 'Asking for the microphone…' : rec ? 'Recording' : '';
    vr2.stat.classList.toggle('hidden', !vr2.stat.textContent);
    // the take's length now: the clock while it records (the readout's tick is a fifth of a second), its measured length after
    vr2.secs = rec ? Math.max(0, (Date.now() - startedAt) / 1000) : seconds;
    if (rec) {
      var lv = parseFloat(ui.card.dataset.level) || 0, b = Math.floor(vr2.secs * vr2.pps / 3);
      if (b >= 0 && b < 20000) vr2.peaks[b] = Math.max(vr2.peaks[b] || 0, lv);
    }
    vr2Place(false);
    vr2Draw(rec, rev);
  }
  // the take on the lane: growing while it records, dashed where it lands after, nothing before the first take
  var VR2_FOLLOW = 24;   // px the growing end keeps from the track's right edge once the lane follows it (vr2Draw)
  function vr2Draw(rec, rev) {
    var show = (rec || rev) && vr2.pps > 0;
    vr2.take.classList.toggle('hidden', !show);
    vr2.take.classList.toggle('vr2-ghost', rev);
    vr2.wedge.classList.toggle('hidden', !rec);
    vr2.tn.classList.toggle('hidden', !rev);
    if (!show) return;
    var t0 = rev ? (landsFirst ? 0 : landsAt) : vr2.t0, x0 = vr2X(t0);
    if (x0 == null) { vr2.take.classList.add('hidden'); return; }
    var w = Math.max(2, vr2.secs * vr2.pps), tw = vr2.trk.clientWidth || 0;
    /* while it records the lane follows the take (the logger's call, 11 Dec): its growing end, the wedge, stops VR2_FOLLOW px short of
       the track's right edge and the take's start runs off the left edge instead, as a timeline scrolls with a take (on a phone at a
       raised zoom it ran past the edge, the wedge with it). Where it lands is not moved: after the take it is drawn where it lands. */
    if (rec && tw > 0) { var over = x0 + w - (tw - VR2_FOLLOW); if (over > 0) x0 -= over; }
    vr2.take.style.left = x0.toFixed(1) + 'px';
    vr2.take.style.width = w.toFixed(1) + 'px';
    vr2.wedge.style.left = (x0 + w).toFixed(1) + 'px';
    if (rev) {
      vr2.tn.textContent = 'Lands at ' + clockFine(t0);
      vr2.tn.style.left = Math.max(8, Math.min(tw - (vr2.tn.offsetWidth || 0) - 8, x0 + 8)).toFixed(1) + 'px';
    }
    // the bars: the level the meter measured, one each 3 px of the take, in what is on screen of it (drawn again only when it moved)
    var from = Math.max(0, -x0), to = Math.min(w, tw - x0), vis = Math.max(0, Math.ceil(to - from));
    var cv = vr2.cv, H = Math.max(1, vr2.take.clientHeight), dpr = window.devicePixelRatio || 1;
    var ink = getComputedStyle(vr2.take).color;
    var sig = [rec, rev, x0.toFixed(1), w.toFixed(1), tw, H, dpr, ink, vr2.peaks.length, rec ? vr2.peaks[vr2.peaks.length - 1] : 0].join('|');
    if (sig === vr2.sig) return;
    vr2.sig = sig;
    cv.style.left = from.toFixed(1) + 'px'; cv.style.width = vis + 'px';
    if (cv.width !== Math.round(vis * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.max(1, Math.round(vis * dpr)); cv.height = Math.round(H * dpr); }
    var g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, vis, H);
    g.fillStyle = ink;
    for (var bi = Math.floor(from / 3); bi * 3 < to; bi++) {
      var v = vr2.peaks[bi] || 0, bh = Math.max(2, v * (H - 6));
      g.fillRect(bi * 3 - from, (H - bh) / 2, 2, bh);
    }
  }

  /* ---- public ---------------------------------------------------------------------------------- */

  FM.voiceRec = {
    open: open,
    // Read by the suite: the in-flight (or settled) mic acquisition, so a test can await the real
    // signal instead of polling for readyState on a timeout. See openMic (queue 226).
    _micPending: function () { return micPending; },
    close: close,
    isOpen: function () { return state !== 'closed'; },
    addFile: addFile,

    /* --- exposed for the suite (and for a future bug report) --- */
    _openMic: openMic,            // replaced by the suite with a real, permission-free MediaStream
    micLive: micLive,             // queue 690: js/audio-fx.js leaves the audio session to WebKit while this is true
    _pickMime: pickMime,
    _mimeCandidates: MIME_CANDIDATES.slice(),
    _extFor: extFor,
    _state: function () { return state; },
    _tracks: function () { return micTracks.slice(); },   // stopped tracks are kept so 'ended' is provable
    _stop: function (note) { stop(note); },
    _hidden: bgStop,                                      // the visibilitychange path, drivable directly
    MAX_SECONDS: MAX_SECONDS,
    MIN_SECONDS: MIN_SECONDS,
    // Shorten the cap so the suite can actually reach it — ten minutes of real time is not a test.
    // Returns the previous value so the caller can put it back.
    _setMax: function (n) {
      var was = MAX_SECONDS;
      MAX_SECONDS = n;
      if (ui.cap) ui.cap.textContent = '/ ' + clock(MAX_SECONDS);
      return was;
    },
  };
})(window.FM);
