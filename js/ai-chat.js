/* FreeMotion — the AI you can TALK TO (queue 856 clause 1).
 *
 * Ezra, 10 Sep: "we probably should make that more like [another app] one where you can just talk to her and
 * say what you want and then it goes and does it for you inside the edit". The Director (ai.js) builds
 * a WHOLE SCENE from one prompt and then stops. This is the other half — a conversation that edits the
 * project you already have, one sentence at a time, remembering what you said before it.
 *
 * ⚠️ IT DOES NOT GET ITS OWN ROUTE INTO THE SCENE. Every edit goes through FM.aiOps.applyOps — the same
 * closed, validated op vocabulary the Director uses, which ai-ops.js's own header calls "the ONLY code
 * that turns AI output into FM.scene mutations". The tempting shortcut was to let this file call
 * FM.deleteLayer / FM.cloneLayer straight from model output, because the op list has no word for
 * "delete that" and "delete that" is exactly what people say to [another app]. That would put a second,
 * UNVALIDATED path around the safety boundary — raw ids, no clamping, no cascade rules — and "an AI
 * wrecked my project, how do I undo it" is a question he has already had to ask once. So the four verbs
 * a conversation needs and a scene BUILDER never did — delete, duplicate, select, move the playhead —
 * were added to the VOCABULARY (ai-manifest.js OP_NAMES, validated in ai-ops.js) instead.
 *
 * ONE SENTENCE = ONE UNDO STEP. FM.history.mute() wraps the batch and one commit() closes it, so Ctrl+Z
 * takes back what you asked for rather than a third of it. (FM.deleteLayer commits on its own; inside
 * the mute that commit returns early, which is what mute is for.)
 *
 * THE SCENE IT CAN SEE is rebuilt from FM.scene on every turn and sent in the USER message, never in the
 * system prompt — the system block carries the 205-effect capability digest and is marked
 * cache_control: ephemeral, so keeping it byte-identical between turns is what stops every turn re-paying
 * for it. Volatile state in the user turn, stable vocabulary in the system turn.
 *
 * BYOK: the same key as the Director (FM.aiKey), the same endpoint, no backend, no server of ours.
 * Nothing leaves the device except a request to api.anthropic.com, and only when you press send.
 * Every string the model produces is rendered with textContent — never innerHTML.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  /* Sonnet, read from the Director's own table rather than written again here — one place decides what
     model this app talks to. A chat turn is short and has to follow a long instruction list exactly, so
     it wants the middle tier: Haiku drops ops, Opus costs several times the price for a sentence. */
  function model() { return (FM.ai && FM.ai.MODELS && FM.ai.MODELS.esc) || 'claude-sonnet-4-6'; }

  var MAX_TURNS = 24;          // transcript entries kept (12 exchanges) — older ones fall off the front
  var panelEl, listEl, inputEl, sendBtn, statusEl;
  var messages = [];           // the real Anthropic message array, tool_use/tool_result pairs and all
  var pendingResults = [];     // tool_result blocks owed to the model, prepended to the next user turn
  var busy = false;

  var PERSONA =
    'You are the editing assistant inside FreeMotion, a mobile-first motion-graphics editor. The user ' +
    'talks to you about the project they already have open and you make the edit for them.\n\n' +
    'HOW TO ANSWER:\n' +
    '· To CHANGE the project, call emit_ops with the operations that do it. Say in one short sentence ' +
    'what you did, in plain words — "Made the title bigger and gave it a soft glow." Never list op names ' +
    'or ids back at the user; they are looking at the screen, not at JSON.\n' +
    '· To ANSWER A QUESTION, or when you need to know which layer they mean, just reply in words and ' +
    'call nothing. Asking "which one — the title or the subtitle?" is better than guessing on a project ' +
    'you cannot undo for them.\n' +
    '· If something is genuinely outside what the operations can do (importing a video or a song, ' +
    'splitting a clip, grouping, audio effects), SAY SO plainly and name the manual route. Do not ' +
    'pretend with a near-miss edit.\n\n' +
    'WHICH LAYER THEY MEAN: "this", "it", "that" mean the SELECTED layer when there is one — its id is ' +
    'in selectedId. Otherwise match on name or on the text it shows. Pass the layer\'s real id as `ref`.\n\n' +
    'TASTE: keep text inside safe margins and legible against what is behind it. Prefer one confident ' +
    'change over five timid ones. When they ask for a feeling ("make it pop", "calmer") pick concrete ' +
    'values and tell them what you picked, so they can ask for more or less.\n\n' +
    'Times are seconds. Colours are #rrggbb. z is the stacking index and 0 is the FRONT. A layer\'s `animated` lists its ' +
    'keyframed transform channels and what each reads at the playhead.';

  /* What is on screen RIGHT NOW. layerSummary() in ai.js emits {id,type,name,x,y}, which cannot answer
     "make this bigger" — no selection, no time, no duration, no text, no effect list. This is the block
     that makes a pronoun resolvable. */
  function sceneBlock() {
    var s = FM.scene, P = s.project;
    var layers = s.layers.map(function (l, i) {
      var o = { id: l.id, z: i, type: l.type, name: l.name, start: r2(l.start), duration: r2(l.duration) };
      if (l.type === 'text' && l.text) o.text = String(l.text).slice(0, 120);
      if (l.parent) o.parent = l.parent;
      var fx = (l.effects || []).map(function (e) { return e.type; });
      if (fx.length) o.effects = fx;
      /* queue 690 (hunt d): WHICH CHANNELS MOVE, and what each reads at the playhead. Without this the model had no way
         to know a Director title's size was keyframed, so "make it bigger" flattened its pop-in. A setProp on one of
         these now moves the whole animation to read that value here (js/ai-ops.js setNumericPath), so the number it
         is measured against is the one worth sending. Only animated channels, so a still project costs nothing. */
      var tr = l.transform || {}, anim = null;
      Object.keys(tr).forEach(function (k) { if (FM.isAnimated && FM.isAnimated(tr[k])) { anim = anim || {}; anim[k] = r2(FM.evalProp(tr[k], FM.time)); } });
      if (anim) o.animated = anim;
      if (l.visible === false) o.hidden = true;
      if (l.locked) o.locked = true;
      if (l.id === s.selectedId) o.selected = true;
      return o;
    });
    return 'CURRENT PROJECT — live, this is what is on their screen this second:\n' +
      JSON.stringify({
        project: { width: P.width, height: P.height, fps: P.fps, duration: r2(P.duration), background: P.background },
        playhead: r2(FM.time),
        selectedId: s.selectedId || null,
        layers: layers,
      });
  }

  // ---------- transcript UI ----------
  function bubble(who, text) {
    var b = el('div', 'aic-msg aic-' + who);
    b.appendChild(el('div', 'aic-bubble', text));   // textContent — nothing the model says can inject markup
    listEl.appendChild(b);
    listEl.scrollTop = listEl.scrollHeight;
    return b;
  }
  function note(text, cls) {
    var n = el('div', 'aic-note' + (cls ? ' ' + cls : ''), text);
    listEl.appendChild(n);
    listEl.scrollTop = listEl.scrollHeight;
    return n;
  }

  function setBusy(on) {
    busy = on;
    if (sendBtn) sendBtn.disabled = on;
    if (inputEl) inputEl.disabled = on;
    if (statusEl) statusEl.textContent = on ? 'Thinking…' : '';
  }

  /* A turn's edits, applied as ONE undo step through the one validated door. Returns a plain-English
     line about what landed, or null when the model only talked. */
  function applyTurn(ops) {
    if (!ops || !ops.length) return null;
    var res;
    FM.history.mute();
    /* queue 921 S0: …and bracketed as a JOB (spec §8.9). A turn is a batch of edits with the document
       part-changed between them, exactly like a paste — collab stands down while jobDepth is up, so a
       diff cannot send half a turn. Costs a counter when no session is running. */
    var job = FM.jobBegin ? FM.jobBegin('ai applyTurn') : null;
    try {
      res = FM.aiOps.applyOps(ops, {});
    } finally {
      if (FM.jobEnd) FM.jobEnd(job);
      FM.history.unmute();
    }
    FM.refreshAll();
    FM.history.commit();
    var n = res.appliedCount, d = res.dropped.length;
    if (!n && !d) return null;
    var line = n + (n === 1 ? ' change' : ' changes') + ' applied';
    if (d) {
      /* Say WHAT was skipped and why. A silent drop is how "I asked for it and nothing happened"
         happens, and applyOps already knows the reason — it just had nowhere to say it. */
      var why = res.dropped.slice(0, 3).map(function (x) { return (x.op || 'op') + ': ' + x.reason; }).join('; ');
      line += ' · ' + d + ' skipped (' + why + (d > 3 ? '; …' : '') + ')';
    }
    return line;
  }

  async function send() {
    var text = (inputEl.value || '').trim();
    if (!text || busy) return;
    if (KEYLIKE.test(text)) {
      inputEl.value = ''; autosize();
      note('That looks like your API key — it goes in Settings → AI key, never in the chat. Nothing was sent.', 'aic-warn');
      var kb = el('button', 'aic-linkbtn', 'Open Settings → AI key');
      kb.type = 'button'; kb.addEventListener('click', openKeySettings);
      listEl.appendChild(kb); listEl.scrollTop = listEl.scrollHeight;
      return;
    }

    if (!FM.ai.DRY_RUN && !FM.aiKey.has()) {
      note('Connect your Anthropic key first — it goes in Settings → AI key, and the Director uses the same one.', 'aic-warn');
      var b = el('button', 'aic-linkbtn', 'Add your key in Settings');
      b.type = 'button';
      b.addEventListener('click', openKeySettings);   // queue 930: Settings, not the Director
      listEl.appendChild(b);
      listEl.scrollTop = listEl.scrollHeight;
      return;
    }

    inputEl.value = '';
    autosize();
    bubble('me', text);
    setBusy(true);

    // the user turn: any tool_result we still owe, then the live scene, then what they said
    var owed = pendingResults;   // kept until this turn has an answer — see the catch below (queue 690, hunt d)
    var content = owed.slice();
    pendingResults = [];
    content.push({ type: 'text', text: sceneBlock() + '\n\nTHEY SAID: ' + text });
    var turn = { role: 'user', content: content };
    messages.push(turn);

    /* queue 690 (hunt f): the project this sentence was about. The reply takes seconds, the Assistant can be
       closed while it thinks, and Home → another project in that time used to get this project's edits applied
       to IT (anything that adds a layer lands; ops naming this project's layers are dropped). */
    var home = FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null;
    try {
      var r;
      if (FM.ai.DRY_RUN) {
        r = FM.aiMock.chat(text, FM.scene);
      } else {
        r = await FM.ai.call(model(), FM.aiManifest.digest + '\n\n' + PERSONA, messages,
          FM.aiManifest.tools.ops, { toolChoice: { type: 'auto' }, maxTokens: 1600 });
      }

      var blocks = r.content || [];
      var said = blocks.filter(function (b) { return b.type === 'text'; })
                       .map(function (b) { return b.text; }).join('\n').trim();
      var uses = blocks.filter(function (b) { return b.type === 'tool_use'; });

      messages.push({ role: 'assistant', content: blocks });

      var ops = [];
      uses.forEach(function (u) { if (u.input && Array.isArray(u.input.ops)) ops = ops.concat(u.input.ops); });
      var moved = home != null && FM.storage.openProjectId() !== home;   // queue 690: he opened another project meanwhile
      var summary = moved ? null : applyTurn(ops);

      // every tool_use must be answered, or the NEXT request is rejected by the API
      uses.forEach(function (u) {
        pendingResults.push({ type: 'tool_result', tool_use_id: u.id, content: moved ? 'not applied: the user opened a different project before this arrived' : (summary || 'applied') });
      });

      if (said) bubble('ai', said);
      else if (!summary && !moved) bubble('ai', 'Done.');
      if (moved && ops.length) note('Not applied — you opened another project while I was answering. Ask again here if you want it in this one.', 'aic-warn');
      if (summary) note(summary, 'aic-applied');

      trim();
    } catch (e) {
      /* The turn failed, so the transcript must not keep a user message the model never answered —
         the next send would post two user turns in a row and the API would reject the lot.
         ⚠️ AND THE ANSWERS IT WAS CARRYING GO BACK WHERE THEY CAME FROM (queue 690, hunt d). That user turn was the
         ONLY copy of the tool_result owed for the edit Claude made one turn earlier (pendingResults was emptied into
         it above). Popping it threw that away, and the history was left ending in an edit nothing answered — which
         the API refuses with a 400 on EVERY later request ("tool_use ids were found without tool_result blocks").
         So one dropped connection, one overloaded reply or one cut-off answer broke the Assistant until the app was
         restarted: nothing in the app calls reset(). Cut back to exactly where this turn began (by identity, so it
         also takes a reply that landed before something later threw) and owe the same answers again; a result for a
         reply that is now cut away is dropped with it, since answering an edit the history no longer holds is also
         a 400. */
      var at = messages.indexOf(turn);
      if (at >= 0) messages.length = at;
      pendingResults = owed;
      note((e && e.message) || 'Something went wrong reaching Claude.', 'aic-err');
    } finally {
      setBusy(false);
      /* ⚠️ ONLY WHEN IT IS OPEN (queue 930 security review, high). A reply that lands while the Assistant is hidden — he
         tapped "API key" while it was thinking — used to focus this hidden box, so the key he then pasted for Settings
         went HERE, and Enter sent his key to the model as a chat message. */
      if (canTakeFocus()) inputEl.focus();
    }
  }

  /* Keep the transcript bounded, and never cut between an assistant tool_use and its tool_result —
     a dangling pair is rejected by the API, which would break the chat for the rest of the session. */
  function trim() {
    while (messages.length > MAX_TURNS) {
      messages.shift();
      while (messages.length && messages[0].role !== 'user') messages.shift();
      var first = messages[0];
      if (first && Array.isArray(first.content) && first.content.length && first.content[0].type === 'tool_result') {
        first.content = first.content.filter(function (b) { return b.type !== 'tool_result'; });
        if (!first.content.length) messages.shift();
      }
    }
  }

  // ---------- panel ----------
  function autosize() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(120, inputEl.scrollHeight) + 'px';
  }

  function build() {
    panelEl = el('div'); panelEl.id = 'ai-chat';
    panelEl.setAttribute('role', 'dialog');
    panelEl.setAttribute('aria-label', 'AI assistant');

    var grab = el('button', 'aic-grab'); grab.type = 'button'; grab.setAttribute('aria-label', 'Close assistant');
    grab.appendChild(el('span', 'grab-bar'));
    grab.addEventListener('click', hide);
    panelEl.appendChild(grab);

    var head = el('div', 'aic-head');
    var title = el('div', 'aic-title');
    title.appendChild(el('span', 'aic-spark', '✦'));
    title.appendChild(el('span', null, 'Assistant'));
    head.appendChild(title);
    statusEl = el('span', 'aic-status', '');
    head.appendChild(statusEl);
    /* The key's door, always in the header (queue 930: "a button in both pages that takes you to app settings"). */
    var keyBtn = el('button', 'aic-keybtn', 'API key');
    keyBtn.type = 'button'; keyBtn.title = 'Your Anthropic key — in Settings'; keyBtn.setAttribute('aria-label', 'API key settings');
    keyBtn.addEventListener('click', openKeySettings);
    head.appendChild(keyBtn);
    var close = el('button', 'aic-close', '✕');
    close.type = 'button'; close.title = 'Close'; close.setAttribute('aria-label', 'Close assistant');
    if (FM.drawnX) FM.drawnX(close, 22);   // queue 965: one drawn ✕ for the app
    close.addEventListener('click', hide);
    head.appendChild(close);
    panelEl.appendChild(head);

    listEl = el('div', 'aic-list');
    panelEl.appendChild(listEl);

    var comp = el('div', 'aic-compose');
    inputEl = document.createElement('textarea');
    inputEl.className = 'aic-input';
    inputEl.rows = 1;
    inputEl.placeholder = 'Tell me what to change…';
    inputEl.setAttribute('aria-label', 'Tell the assistant what to change');
    inputEl.addEventListener('input', autosize);
    inputEl.addEventListener('keydown', function (e) {
      // Enter sends, Shift+Enter is a new line. Never send mid-IME composition.
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    comp.appendChild(inputEl);
    sendBtn = el('button', 'aic-send');
    sendBtn.type = 'button'; sendBtn.title = 'Send'; sendBtn.setAttribute('aria-label', 'Send');
    sendBtn.textContent = '↑';
    sendBtn.addEventListener('click', send);
    comp.appendChild(sendBtn);
    panelEl.appendChild(comp);

    document.body.appendChild(panelEl);
    panelEl.inert = true;   // built closed, so unreachable from the start — not only after the first hide (queue 930 review)

    /* The on-screen keyboard does not change window.innerHeight, only the visual viewport — so a bottom
       sheet whose text field is at the bottom sits UNDER the keyboard without this. FM.kbInset is the
       app's existing answer (queue 814) and is exported precisely so a headless suite can drive it. */
    if (window.visualViewport) {
      var kb = function () { panelEl.style.setProperty('--aic-kb', (FM.kbInset ? FM.kbInset() : 0) + 'px'); };
      window.visualViewport.addEventListener('resize', kb);
      window.visualViewport.addEventListener('scroll', kb);
    }

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !panelEl.classList.contains('open')) return;
      e.stopPropagation();
      hide();
    });

    greet();
  }

  function greet() {
    note('Tell me what to change and I will do it — "make the title bigger", "give it a soft glow", ' +
         '"start it half a second later". Tap a layer first and "this" means that one.');
  }

  /* THE CHAT BOX TAKES THE FOCUS ONLY WHEN NOTHING ELSE HAS IT (queue 930 review, round 2). "Only when open" was not enough:
     opened through the cog → App settings, Settings covers an OPEN Assistant, and a reply landing then pulled the focus out of
     the Settings key field — a pasted key and Enter would go to the chat. So: open, Settings not up, and the focus is on
     nothing or already in this panel. */
  function canTakeFocus() {
    if (!inputEl || !isOpen()) return false;
    if (FM.settings && FM.settings.isOpen && FM.settings.isOpen()) return false;
    var a = document.activeElement;
    return !a || a === document.body || a === document.documentElement || panelEl.contains(a);
  }
  /* A KEY IS NEVER A CHAT MESSAGE (queue 930 review, round 2). js/ai-key.js promises the key is never put in a message body;
     a key pasted here by mistake — the note above the box says "connect your key" — would have been sent to the model, shown
     as a bubble and re-sent with every later turn. */
  var KEYLIKE = /\bsk-ant-[A-Za-z0-9_\-]{16,}/;
  function openKeySettings() {
    hide();
    if (FM.settings && FM.settings.openAt) FM.settings.openAt('aikey', { onClose: show });   // and it comes back when Settings closes
  }
  function show() {
    if (!panelEl) build();
    // ONE AI PANEL AT A TIME (queue 930) — see js/ai-panel.js show()
    if (FM.aiPanel && FM.aiPanel.isOpen && FM.aiPanel.isOpen()) FM.aiPanel.hide();
    if (FM.mobile && FM.mobile.isPhone && FM.mobile.isPhone() && FM.mobile.close) FM.mobile.close();
    panelEl.classList.add('open');
    panelEl.inert = false;
    document.body.classList.add('aic-open');
    setTimeout(function () { if (canTakeFocus()) inputEl.focus(); }, 120);
  }
  function hide() {
    if (!panelEl) return;
    panelEl.classList.remove('open');
    panelEl.inert = true;   // closed = unreachable: nothing can focus or type into it off screen (queue 930 review)
    document.body.classList.remove('aic-open');
    if (inputEl) inputEl.blur();
  }
  function toggle() { (panelEl && panelEl.classList.contains('open')) ? hide() : show(); }
  function isOpen() { return !!(panelEl && panelEl.classList.contains('open')); }

  /* Ask about a specific layer: select it first so "this" resolves, then open with the composer primed. */
  function askAbout(id) {
    if (id && FM.selectLayer) FM.selectLayer(id);
    show();
  }

  function reset() {
    messages = []; pendingResults = [];
    if (listEl) { listEl.textContent = ''; greet(); }
  }

  FM.aiChat = {
    show: show, hide: hide, toggle: toggle, isOpen: isOpen, askAbout: askAbout, reset: reset,
    send: send, _messages: function () { return messages; }, _scene: sceneBlock, _apply: applyTurn,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})(window.FM);
