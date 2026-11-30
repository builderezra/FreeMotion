/* ═══ WHY THE SOUND CUTS OUT — measured on the device it happens on ══════════════════════════════
 *
 * Ezra, 28 Aug 2026, on his phone, after the scratchy-popping fix landed:
 *     "Seems fixed for the scratchy popping but audio still doesn't play consistently on mobile,
 *      it cuts in and out"
 * And earlier, the same complaint from two other directions:
 *     "Timeline on my phone is still really laggy and the audios don't play smoothly, I just
 *      tested adding a voice memo."   (#95)
 *     "Adding a SONG is really buggy and sometimes will not play at all."   (#96)
 *
 * ⚠️ ALL THREE ENTRIES END ON THE SAME SENTENCE — "what this half needs is a number from HIS phone,
 * not another pass here" — and have done for weeks. Everything measurable has been measured on this
 * Mac, at 4x and 6x CPU throttle, and none of it reproduces the thing he describes. A throttled
 * desktop rules out algorithmic blow-up; it cannot rule out iOS Safari unloading a media element.
 *
 * THE APP ALREADY KNEW MOST OF THIS AND HAD NO WAY TO SAY IT. `FM.playbackStats` has counted syncs,
 * seeks, trims, rate-writes and dropped frames for months, with no reader outside the suite. That is
 * the same shape as the export bug (#215/#662), where five separate "no audio" warnings all fired
 * behind a dimmed overlay, and the same shape as the lag reports, which only ever moved once
 * `fm.lastPerfReport` gave him something to paste. So this does not invent a new diagnosis — it
 * records what happens and writes it somewhere he can reach.
 *
 * WHAT IT ADDS THAT NOTHING ELSE MEASURED: whether an element that is SUPPOSED to be making sound
 * actually advanced. A stall is invisible to every counter here — no seek, no trim, no dropped
 * frame, no hole in the waveform — and "cuts in and out" is exactly what a stall sounds like.
 *
 * Two rules this file obeys, both learned the hard way in this project:
 *   · IT MUST NOT COST ANYTHING. It runs inside the playback tick, once per sounding element. It is
 *     a handful of number comparisons and no allocation on the common path.
 *   · IT MUST NEVER BE ABLE TO BREAK PLAYBACK. Every entry point is wrapped, and a throw here is
 *     swallowed rather than allowed to take the transport down. An instrument that can break the
 *     thing it measures is worse than no instrument.
 */
(function () {
  'use strict';
  const FM = window.FM = window.FM || {};

  /* A sounding element must advance at roughly its playback rate. Below a QUARTER of that, over a
     window long enough not to be jitter, it is not playing — it is stalled. Both numbers are
     deliberately forgiving: the point is to catch a sound that STOPPED, not to grade its timing,
     which `FM.playbackStats.errs` already does far more precisely. */
  const STALL_WINDOW_MS = 150;   // shorter than this and ordinary frame jitter reads as a stall
  /* ═══ #1270: A CUT-OUT IS JUDGED FROM THE LAST TIME THE ELEMENT ADVANCED, NOT FROM THE GAP BETWEEN TWO FRAMES ═══
     His first outside tester, on an iPad: a song kept cutting out while the clock ran on, three total silences of several
     seconds each in the first ~10 s. This watcher read CUT OUT 0 in every probe of that shape (3-8 s of silence). It judged a
     stall over the gap since the previous FRAME and ignored gaps under STALL_WINDOW_MS, so at 60 fps, where every gap is 16 ms,
     it only ever counted a frozen main thread, never a frozen element. Its tests fed 250-300 ms gaps, which is why they passed.
     Now each element keeps the wall time it last ADVANCED (its own currentTime moving forward the way playback moves it: not a
     seek, not while seeking) while it was meant to be heard; more than STALL_WINDOW_MS since then is one cut-out, and it is
     measured until the element advances again, through any number of frames. A frame gap the element played through is not a
     cut-out (it advanced), and one it did not play through still is.
     A restart (noteRestart: entering a clip, or the app starting a stopped element) is judged only once the element has advanced:
     a start-up is not a cut-out (its own line, RESTARTED, already says when a restart was a fault). */
  const ADVANCE_MIN_S = 1e-4;    // a move smaller than this is not progress (currentTime is a float, not a stepped clock)
  const RING_KEEP = 60;          // #1270: the last things the transport and the elements did, for the copied report

  /* The events a media element fires when it is unambiguously in trouble.
     ⚠️ `pause` AND `ended` ARE DELIBERATELY NOT IN THIS LIST, and the reason is the whole design of
     this file. The first version had them, on the reasoning that on iOS an element can be paused by
     the SYSTEM — a route change, memory pressure, another app taking the audio session — which really
     is the most likely shape of "it cuts in and out" on a phone. Telling THAT pause from an ordinary
     one was done with a flag the transport set before pausing deliberately… and the transport pauses
     elements in FOUR places, not one. Three of them are inside the playback tick (the frame-cache
     guard, the reversed-clip silencer, and the ordinary clip-exit at js/app.js:1673) and none of them
     set the flag. So every clip ending and every loop lap would have been recorded as a pause nobody
     asked for — the exact signature of the iOS bug this file was written to find. The instrument
     would have manufactured evidence of its own subject, and this file's own rule says why that is
     the worst possible outcome: a report full of false alarms is a report he stops reading.
     A flag that four call sites must remember to set is a safeguard held shut by remembering. So the
     flag is gone, and what remains is judged from state the watcher can see for itself — see
     `noteRestart`, which is one call site and decides for itself whether a restart was ordinary. */
  const TROUBLE = ['waiting', 'stalled', 'suspend', 'emptied', 'abort', 'error'];

  const S = {
    playMs: 0, soundingMs: 0,
    stalls: 0, stalledMs: 0, worstStallMs: 0, restarts: 0,
    events: Object.create(null),
    firstAt: null, lastAt: null,
    clips: Object.create(null),
    clockSrc: null,        // what the transport was running on WHILE it played — see the report
    ring: [],              // #1270: { t, id, text }, oldest first, at most RING_KEEP
    gen: 0,                // #1270: bumped by reset(), so an element's tracking from an earlier play is started afresh
  };
  FM._audioHealth = S;                      // suite hook — see tests

  function reset() {
    S.playMs = 0; S.soundingMs = 0; S.stalls = 0; S.stalledMs = 0; S.worstStallMs = 0; S.restarts = 0;
    S.events = Object.create(null); S.firstAt = null; S.lastAt = null; S.refused = 0;
    S.clips = Object.create(null); S.clockSrc = null;
    S.ring = []; S.gen++;
  }

  /* #1270: ONE LINE PER THING THE TRANSPORT OR AN ELEMENT DID — play() calls and how they ended, seeks with where from and where
     to, rate writes, holds, waiting / stalled / playing / pause and the other element events, readyState changes, and where a
     cut-out began and ended. The counters say how often; this says in what order, which is what a report from a device that is
     not here has to carry. Never more than RING_KEEP entries, so it costs nothing to keep. */
  function ring(t, id, text) {
    try {
      S.ring.push({ t: +t || 0, id: id ? String(id).slice(-6) : '', text: String(text) });
      if (S.ring.length > RING_KEEP) S.ring.shift();
    } catch (e) {}
  }
  const RING_EVENTS = ['waiting', 'stalled', 'playing', 'pause', 'emptied', 'abort', 'error', 'ended'];
  function f3(v) { return (isFinite(v) ? +v : 0).toFixed(3); }

  function bump(name, id) {
    S.events[name] = (S.events[name] || 0) + 1;
    if (id) {
      const c = S.clips[id] || (S.clips[id] = { stalls: 0, stalledMs: 0, ev: Object.create(null) });
      c.ev[name] = (c.ev[name] || 0) + 1;
    }
  }

  /* Attached ONCE per element, lazily, the first time the tick reports on it. Doing it here rather
     than at element-creation time means nothing else in the app has to know this file exists — and a
     media element that never plays never pays for a listener it does not need. */
  /* ⚠️ THE CLIP ID HAS TO BE PASSED IN (queue 849). This read `m.layerId || m.id || 'clip'`, and a
     media record has NEITHER field — js/media.js keys its store by id and the record itself carries
     none. So every clip in the project hashed to the literal string 'clip': one bucket, all stalls
     merged, and the "per clip" line gated on `ids.length > 1` could never print. That is the line his
     report most needed on 10 Sep, when he said "pretty much all of the audio files … glitch out". */
  function idOf(m) { return (m && (m._ahId || m.layerId || m.id)) || 'clip'; }
  function wire(m) {
    if (!m || !m.el || m._ahWired) return;
    m._ahWired = true;
    const id = idOf(m);
    TROUBLE.forEach(function (name) {
      try {
        m.el.addEventListener(name, function () { if (FM.playing) bump(name, id); }, false);
      } catch (e) {}
    });
    /* #1270: the same element's events, in order, for the log (pause and playing included: the log judges nothing) */
    RING_EVENTS.forEach(function (name) {
      try {
        m.el.addEventListener(name, function () {
          if (!FM.playing) return;
          const el = m.el;
          ring(performance.now(), id, name + ' (readyState ' + el.readyState + ', at ' + f3(el.currentTime) + ')');
        }, false);
      } catch (e) {}
    });
  }

  /* A refused play() (queue 786): the error's NAME is the diagnosis — NotAllowedError is the missing gesture,
     NotSupportedError the codec, AbortError a torn-down element — so it is counted by name, per clip, and the
     report is saved even though nothing played, because "nothing played" is exactly the thing to report. */
  /* ⚠️ queue 820: THE REPORT IS BUILT ONCE A SECOND, NOT ONCE A FRAME. A refusal is not a one-off: the
     element stays paused, so the transport's resume branch re-runs on the very next frame, calls play()
     again, is refused again — and this function used to build the whole report (which sorts a 600-entry
     array and stamps a date) and write it to localStorage synchronously EVERY TIME. On a phone whose
     first play() lands outside the user gesture that is roughly sixty synchronous storage writes a
     second, for as long as the transport is running. It is a real cause of the lag he has reported since
     August, and it comes from the diagnostics rather than from the editor.
     The COUNT is still exact — only the persisting is throttled, and the first one always lands so the
     report exists the moment he goes to copy it. */
  let lastSaveAt = 0;
  const SAVE_EVERY_MS = 1000;
  function saveReport(force) {
    const t = Date.now();
    if (!force && t - lastSaveAt < SAVE_EVERY_MS) return false;
    lastSaveAt = t;
    try { localStorage.setItem('fm.lastAudioReport', FM.audioHealth.report()); } catch (_) {}
    return true;
  }
  function refused(m, e) {
    const id = idOf(m);
    bump('play() refused: ' + ((e && e.name) || 'error'), id);
    S.refused = (S.refused || 0) + 1;
    if (!S.firstAt) S.firstAt = Date.now();
    saveReport(S.refused === 1);
  }
  FM._audioHealthSaveCount = () => lastSaveAt;   // suite seam: the test watches the WRITES, not the counter
  FM.audioHealth = {
    refused: refused,
    /* Called from the playback tick for every element that is inside its clip window. `sounding` is
       the app's own view of whether this element ought to be audible right now. */
    note: function (m, now, sounding, layerId) {
      try {
        if (!m || !m.el) return;
        if (layerId && !m._ahId) m._ahId = layerId;
        wire(m);
        if (S.clockSrc == null && FM.clockSource) { try { S.clockSrc = FM.clockSource(); } catch (_) {} }
        const el = m.el;
        if (S.firstAt == null) S.firstAt = now;
        S.lastAt = now;
        if (m._ahGen !== S.gen) {   // #1270: first look since reset() (a new play): nothing carried over from the last one
          m._ahGen = S.gen; m._ahCt = null; m._ahAt = null; m._ahAdvAt = null; m._ahCut = null; m._ahRs = undefined;
        }
        const ct = el.currentTime || 0;
        const rs = el.readyState;
        if (rs !== m._ahRs) {   // #1270: readyState changes go in the log (there is no event for every one of them)
          if (m._ahRs !== undefined) ring(now, idOf(m), 'readyState ' + m._ahRs + ' -> ' + rs + ' (at ' + f3(ct) + ')');
          m._ahRs = rs;
        }
        const was = m._ahCt, at = m._ahAt;
        m._ahCt = ct; m._ahAt = now;
        // when this element was last BOTH tracked and meant to be audible — noteRestart reads it
        if (sounding && !el.muted && el.volume > 0 && !el.paused) m._ahSoundAt = now;
        if (was == null || at == null) return;
        const dt = now - at;
        if (dt > 2000) { m._ahAdvAt = null; m._ahCut = null; return; }   // the tab was away; that gap is not playback
        /* ⚠️ "played" USED TO MEAN "TIME SPENT IN SLOW FRAMES" (queue 849). The 150ms floor below is
           the anti-jitter rule for judging a STALL, and it used to sit above these two lines as well —
           so on a healthy phone, where frames are 16ms apart, playMs and soundingMs never counted
           anything at all, and the only time they moved was during a freeze. His report then read
           "played 1.2s with sound: 1.2s / CUT OUT 1 time(s), 1.2s total" and looked like a clip that
           was silent for its whole length, when what it actually recorded was ONE 1205ms gap between
           two ticks. Every sample counts toward played/sounding now; only the stall judgement keeps
           the floor, so "cut out 1.2s of the 40s you played" finally means what it says. */
        S.playMs += dt;
        if (!sounding || el.muted || !(el.volume > 0) || el.paused) {
          /* not meant to be heard right now: nothing to judge. An open cut-out stays open (a one-tick de-click dip at a seek is
             not the sound coming back) but adds no time; with none open, the clock starts again when it is meant to sound. */
          if (!m._ahCut) m._ahAdvAt = null;
          return;
        }
        S.soundingMs += dt;
        const rate = (el.playbackRate > 0 ? el.playbackRate : 1);
        const moved = ct - was;
        /* #1270: ADVANCED = moved forward the way playback moves it. A seek moves currentTime too, and is not sound: not while
           el.seeking, and never a jump of more than four times what the rate allows plus a quarter-second. */
        const advanced = el.seeking !== true && moved > ADVANCE_MIN_S && moved <= (dt / 1000) * rate * 4 + 0.25;
        const id = idOf(m);
        if (advanced) {
          if (m._ahCut) ring(now, id, 'sound back: advancing again after ' + Math.round(m._ahCut.ms) + 'ms (at ' + f3(ct) + ')');
          m._ahCut = null; m._ahStarting = false; m._ahAdvAt = now;
          return;
        }
        if (m._ahStarting) return;                       // started and not yet advanced: a start-up, not a cut-out (noteRestart)
        if (m._ahAdvAt == null) m._ahAdvAt = at;          // meant to sound since the previous look, and has not moved since
        const bucket = () => S.clips[id] || (S.clips[id] = { stalls: 0, stalledMs: 0, ev: Object.create(null) });
        if (m._ahCut) {                                   // still cut out: measured on, look by look, until it advances
          m._ahCut.ms += dt; S.stalledMs += dt; bucket().stalledMs += dt;
        } else {
          const silent = now - m._ahAdvAt;
          if (silent <= STALL_WINDOW_MS) return;          // too soon to call it (frame jitter, a block boundary)
          const c = bucket();
          m._ahCut = { ms: silent };
          S.stalls++; S.stalledMs += silent;
          c.stalls++; c.stalledMs += silent;
          ring(now, id, 'CUT OUT: no progress for ' + Math.round(silent) + 'ms (at ' + f3(ct) + ', readyState ' + el.readyState + (el.seeking ? ', seeking' : '') + ')');
        }
        if (m._ahCut.ms > S.worstStallMs) S.worstStallMs = m._ahCut.ms;
      } catch (e) {}
    },

    /* #1270: one line in the log, from the transport (js/app.js) — m may be null for a transport action */
    log: function (m, now, text) {
      try { ring(now == null ? performance.now() : now, m ? idOf(m) : '', text); } catch (e) {}
    },

    /* THE SOUND STOPPED AND THE APP HAD TO START IT AGAIN — the honest version of the signal the
       first draft got wrong. Called from the one place the transport resumes a paused element
       mid-playback (js/app.js), and it decides FOR ITSELF whether that restart was ordinary, so no
       other call site has to remember anything.
       Two conditions must BOTH hold for it to count, and each rules out a different innocent case:
         · the element was being tracked as audible moments ago — so first entry into a clip, which
           always resumes a never-played element, is not a fault;
         · the element was already sitting within a quarter-second of where it was supposed to be — so
           entering a clip, a loop wrap and any real seek, which all move it somewhere new, are not
           faults either.
       What survives both is an element that was playing, was in the right place, and had stopped on
       its own. On a phone that is precisely "it cuts in and out". */
    noteRestart: function (m, now, local) {
      try {
        if (!m || !m.el) return;
        m._ahStarting = true; m._ahCut = null; m._ahAdvAt = null;   // #1270: judged for cut-outs again once it has advanced
        const seen = m._ahSoundAt;
        if (seen == null || now - seen > 400) return;                       // was not audible just now
        if (!(Math.abs((m.el.currentTime || 0) - local) < 0.25)) return;     // moved — a seek, not a stop
        S.restarts++;
        const id = idOf(m);
        const c = S.clips[id] || (S.clips[id] = { stalls: 0, stalledMs: 0, ev: Object.create(null) });
        c.ev['restart'] = (c.ev['restart'] || 0) + 1;
      } catch (e) {}
    },

    reset: reset,

    /* Plain text, because the whole point is that he can paste it to me from the phone. Same shape
       as the export report in Settings, for the same reason. */
    report: function () {
      const p = FM.playbackStats || {};
      const errs = (p.errs || []).slice().sort(function (a, b) { return a - b; });
      const med = errs.length ? errs[errs.length >> 1] : null;
      const worstErr = errs.length ? errs[errs.length - 1] : null;
      const secs = function (ms) { return (ms / 1000).toFixed(1) + 's'; };
      const lines = [
        'FreeMotion audio report',
        'when       ' + new Date().toISOString(),
        'played     ' + secs(S.playMs) + '   with sound: ' + secs(S.soundingMs),
        'CUT OUT    ' + S.stalls + ' time(s), ' + secs(S.stalledMs) + ' total, worst ' + Math.round(S.worstStallMs) + 'ms',
        'RESTARTED  ' + S.restarts + ' time(s)   (the sound stopped on its own and the app started it again)',
      ];
      const ev = Object.keys(S.events);
      lines.push('events     ' + (ev.length ? ev.map(function (k) { return k + ' x' + S.events[k]; }).join(', ') : 'none'));
      const ids = Object.keys(S.clips);
      if (ids.length) {
        lines.push('per clip   ' + ids.map(function (id) {
          const c = S.clips[id];
          return String(id).slice(-6) + ': ' + c.stalls + ' cut(s)';
        }).join(', '));
      }
      /* `syncs` is the DENOMINATOR and was counted but never printed (queue 849): "trims 94" says
         nothing without it — 94 of 96 ticks is a controller pinned against the stops, 94 of 3000 is
         housekeeping. It was the first number I wanted when he pasted his report. */
      /* #1270: and the seeks the resume path makes (a paused element sought to the playhead and started), counted since #1270 */
      lines.push('sync       ' + (p.syncs | 0) + ' ticks: seeks ' + (p.seeks | 0) + ', trims ' + (p.trims | 0) + ', rate writes ' + (p.rateWrites | 0) + ', resume seeks ' + (p.resumeSeeks | 0));
      /* #663: which clips went through Web Audio (iOS routes a clip's sound there for its effects), and how its sync behaved: a
         routed clip's seeks apart from a plain clip's, the latency the routed seek loop adopted, how often the filmstrip stood
         down for playback, and how many seams were primed early. One line, so a pasted report says it without a second sample. */
      lines.push(p.routedClips ? 'routed     ' + p.routedClips + ' clip' + (p.routedClips === 1 ? '' : 's') + ' through Web Audio · seeks ' + (p.routedSeeks | 0) + ' routed / ' + (p.plainSeeks | 0) + ' plain · ' + (p.adoptions | 0) + ' latency adopted · filmstrip stood down ' + (p.filmstripStandDowns | 0) + '× · ' + (p.seamPrimes | 0) + ' seam primed' : 'routed     no clips through Web Audio · filmstrip stood down ' + (p.filmstripStandDowns | 0) + '× · ' + (p.seamPrimes | 0) + ' seam primed');
      lines.push('timing     median |err| ' + (med == null ? '-' : Math.round(med * 1000) + 'ms') +
                 ', worst ' + (worstErr == null ? '-' : Math.round(worstErr * 1000) + 'ms'));
      lines.push('frames     drawn ' + (p.renders | 0) + ', dropped ' + (p.drops | 0));
      /* ⚠️ THE CLOCK WHILE IT PLAYED, not the clock now (queue 849). This asked FM.clockSource() at
         REPORT time, and the report is written when playback stops — where the answer is always the
         literal string "stopped". Every report ever pasted said "clock stopped", which is why his
         said it too, and it destroyed the one field that would say whether the transport was running
         on the audio clock or on wall time. */
      lines.push('clock      ' + (S.clockSrc || (FM.clockSource ? FM.clockSource() : '?')));
      lines.push('drawing    ' + (FM.glWarp && FM.glWarp.available && FM.glWarp.available() ? 'GPU' : 'CPU (no WebGL)') +
                 ', ' + (FM.fxHealth ? FM.fxHealth().line : 'canvas fx ?'));   // v14.33 — one writer, see FM.fxHealth
      lines.push('device     ' + (navigator.userAgent || '').slice(0, 120));
      /* #1270: what happened, in order — seconds from the first line, then the clip, then what. */
      if (S.ring.length) {
        const t0 = S.ring[0].t;
        lines.push('log        the last ' + S.ring.length + ' things the transport and the clips did (seconds from the first):');
        S.ring.forEach(function (r) {
          lines.push('  ' + ('+' + ((r.t - t0) / 1000).toFixed(3)).padStart(8) + '  ' + (r.id || 'play').padEnd(6) + '  ' + r.text);
        });
      } else lines.push('log        nothing recorded');
      return lines.join('\n');
    },

    /* Written when playback STOPS rather than continuously: a localStorage write per frame would be
       the very main-thread stall this file exists to detect. */
    save: function () {
      try {
        if (!S.playMs && !S.refused) return;          // nothing played AND nothing refused: nothing to say (a refusal is the story — queue 786)
        localStorage.setItem('fm.lastAudioReport', FM.audioHealth.report());
      } catch (e) {}
    }
  };

  /* ⚠️ …AND ALSO WHEN HE LEAVES WITHOUT PRESSING STOP, which on a phone is the LIKELY case.
   * The report is written by FM.pause. Picture what he actually does: he plays it, hears the sound
   * break up, and switches away to tell me — home button, app switcher, another tab. Playback is torn
   * down without the stop button ever being pressed, and the one recording of the fault he was trying
   * to report goes with it. An instrument that only survives the tidy path is an instrument that
   * misses the case it was built for.
   * `pagehide` and a hidden `visibilitychange` are the two events iOS Safari actually delivers on the
   * way out; `beforeunload` is unreliable there. Both go through the same guarded save, which is a
   * no-op when nothing played. */
  try {
    const bail = function () { try { FM.audioHealth.save(); } catch (e) {} };
    window.addEventListener('pagehide', bail, false);
    document.addEventListener('visibilitychange', function () { if (document.hidden) bail(); }, false);
  } catch (e) {}
})();
