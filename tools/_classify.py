"""ONE definition of "can this be worked on?", shared by tools/next.sh and tools/status.sh.

WHY IT LIVES HERE. next.sh classifies every open entry so the loop knows what to pick up. status.sh
writes that same verdict into REQUESTS.md so Ezra can see it without running anything. Those are two
readers of ONE rule, and a rule that lives in two places is the single most expensive bug shape in
this project — it has caused, among others, the caption re-base (v11.06), the group-carry (v11.12),
the ramp integral (v11.13) and the link rewiring (v11.16). So neither tool owns the regexes: this
file does, and both import it.

Deliberately conservative, exactly as next.sh always was: anything it cannot classify is ACTIONABLE,
so the failure mode is being handed work rather than being told there is none.
"""
import re

HELD    = re.compile(r'⚠️ *HELD|Held because|Log don.t do yet|held at (his|your) request|deliberately not being done', re.I)
BLOCKED = re.compile(r'one word from (him|you)|need one photo|worth one line from (him|you)|your call|your word|'
                     r'needs? (his|your) (decision|word|call)|decision for you|say the word|Ask him|'
                     r'would settle it|from you would close it|LEFT OPEN for your eye|still worth your ears|'
                     r'waiting on (his|your)|ASKED HIM|(?-i:STAYS OPEN)|is his call|his call alone|'
                     # ⚠️ (?-i:STAYS OPEN) — CASE-SENSITIVE ON PURPOSE (10 Sep). It is a shouted marker, and
                     # matched case-insensitively it also catches ordinary prose: #857 is a bug report whose
                     # clause read "the edit stays open while you do it", and the whole entry was filed as
                     # blocked on Ezra and taken out of the queue. That is the exact failure this file's own
                     # header warns about — a phrase in a note about an item making the item unreachable.
                     # …and the plain ways a PARTIAL SHIP says it, which the list above all missed:
                     # "waiting on him" (not "his"), and a decision named as still outstanding.
                     r'waiting on (him|ezra)|decisions? only ezra can|decision (he|you) still owes?|'
                     r'his verdict|still waiting on|only he can (decide|answer|say)|'
                     # …and the big one the first version missed: items that are FIXED and left open only
                     # until he confirms on his own device. They read as actionable and are not — there is
                     # nothing to build, only something for him to look at.
                     r'Left OPEN rather than ticked|left open until|until (he|you) confirm|say so and (it|this) is live|'
                     r'if it still|next time it happens|one line from (him|you)|REAL-DEVICE report|'
                     # …and the plainest block of all: the thing the request refers to never arrived.
                     r'IS NOT IN THE INBOX|did not come through|never arrived|no screenshot|reference image', re.I)
BIG     = re.compile(r'wants a session of its own|Not started deliberately|days of work', re.I)
# …and entries that are NOT WORK AT ALL. Some exist as a receipt — a standing instruction he has had to
# repeat, kept so it does not live only in a chat log — and some say in their own words that they no
# longer hold the queue. Both used to land in ACTIONABLE, because nothing about them looks blocked, and
# that sends the next session to read a reminder instead of building something.
# TWO KINDS OF "not work", and conflating them hid five real items (21 Aug).
# An entry that IS a standing note says so in its HEADER — #353 "Standing instructions for the loop".
# An entry that merely MENTIONS one does not: logging his answers added the words "his standing
# instruction of the same day" to #342, #395, #419, #432 and #456, and all five instantly read as
# "nothing to build" and vanished from the actionable list. Real work, made unreachable by a phrase in
# a note about it — the same shape as the `[0-9]` bug tools/next.sh was written to kill, and caused by
# the logging that this file's own rules demand. So the header phrases are matched in the HEADER only.
STANDING_HEAD = re.compile(r'Standing reminder|Standing instruction', re.I)
# …and these say outright that the entry has no work in it, wherever they appear.
# ⚠️ "Nothing to build UNTIL …" is a PARK, not a standing note (25 Sep): #202 said "WAITING ON EZRA — one performance readout
# taken WHILE PLAYING … nothing to build until that reading arrives", matched this pattern, and was filed as a standing note —
# hidden from next.sh's waiting list, from asks.sh and from the unblock page, with his ask never shown to him. The completeness
# sweep of 25 Sep found it; the same trap the BUILT_OUT note below records for the capitalised wording.
# ⚠️ "Nothing to build YET" IS A NOTE ABOUT TIMING, AND A PHRASE IN ONE NOTE MUST NOT OUTVOTE AN UNTICKED CLAUSE (18 Nov).
# Twice more the same trap: #1254's clause 2 said "so (d) needs nothing to build" while clause 3 was still open, and the logger's
# line "BUILDER: nothing to build yet." sat in #1243 - his big list, dozens of open clauses - from about 9 Nov. Each filed the
# WHOLE entry as a standing note: off next.sh's list and stamped "NOTE - nothing to build" for him to read, which was false.
# The same fix brought #352 back: an open question to him from 17 Aug, hidden because its audit note QUOTES the classifier's
# own words ("treats 'standing instruction' as 'nothing to build'").
# So: "yet" is excluded like "until", and "Nothing to build" only counts when the entry has no unticked clause left - a
# numbered one ("3. [ ] ...") or a listed one ("- S12 ✏️ [ ] ...", "- [ ] ..."). The two phrases that SAY the entry is a note
# ("this is the receipt", "no longer holds the queue") still count wherever they are, clauses or not: #1121's three unticked
# clauses are standing rules, and its "📌 Standing note - this is the receipt" line is deliberate. A HEADER one counts as before.
STANDING_BODY = re.compile(r'Nothing to build(?! (?:until|yet))|this is the receipt|no longer holds the queue', re.I)
STANDING_SAID = re.compile(r'this is the receipt|no longer holds the queue', re.I)
OPEN_CLAUSE_ANY = re.compile(r'^\s*(?:\d+[a-z]?\.|[-*])\s[^\[\n]{0,24}\[ \]')


def _standing(body):
    head, _, rest = body.partition('\n')
    if STANDING_HEAD.search(head) or STANDING_SAID.search(body): return True
    if not STANDING_BODY.search(body): return False
    return not any(OPEN_CLAUSE_ANY.match(l) for l in rest.split('\n'))


# …and entries whose REMAINING clauses are all marked by him as ideas rather than requests. #277 had
# nine of ten clauses shipped with the last one written "potentially"; #343's two open clauses both say
# "(long term)". Both were topping the actionable list looking like days of work. If every unticked
# clause is hedged that way, the entry is not queued work — the ticked ones are the real state.
CLAUSE  = re.compile(r'^\s*\d+\. \[ \]')
HEDGED  = re.compile(r'\(long term\)|\(Idea|potentially|eventually|one day', re.I)


BUCKETS = ['ACTIONABLE', 'blocked on Ezra', 'built out — waiting on him', 'waiting on the logging chat', 'held by Ezra', 'needs its own session',
           'standing note (no build)', 'only long-term ideas left']


def classify(body):
    """body = the entry's full text, header line included. Returns one of BUCKETS."""
    # ⚠️ IGNORE OUR OWN STATUS STAMP, OR THE VERDICT FEEDS ITSELF FOREVER (24 Aug).
    # tools/status.sh writes a line into each entry from THIS function's answer, and the line it
    # writes for a blocked item is "STATUS: 🟠 NEEDS YOU — waiting on your answer". That text matches
    # the BLOCKED pattern below. So the moment an entry was stamped blocked it could never become
    # actionable again: the stamp kept it blocked, no matter what was written underneath it.
    # Found on #456 — Ezra chased it ("why haven't you done any of that?"), the entry was rewritten to
    # say UNBLOCKED and "Just build it", and `next.sh` went on hiding it, because the stale stamp was
    # still in the body. An item that cannot be un-blocked is exactly the unreachable-request failure
    # this whole file exists to prevent, and the call was coming from inside the house.
    body = '\n'.join(l for l in body.split('\n') if '**STATUS:' not in l)
    open_clauses = [l for l in body.split('\n') if CLAUSE.match(l)]
    hedged_only = bool(open_clauses) and all(HEDGED.search(l) for l in open_clauses)
    # AN ANSWER FROM HIM OUTRANKS EVERY "waiting on him" PHRASE IN THE ENTRY (21 Aug). The blocked
    # test matches prose anywhere in the body — "your call", "say the word", "would settle it". When
    # he finally answers, that prose is still sitting there, in the history this file exists to keep.
    # Six entries he had just answered still counted as blocked, and every oldest-first listing
    # skipped them: answered, and unreachable. Held still wins (he can answer and still say "not
    # yet"), and so does a standing note, which never had work in it.
    # 'HE ANSWERED' in capitals counts too (2 Sep): two entries (#98, #560) recorded his answer that way,
    # got no credit, and sat as blocked for a day each. Lowercase prose ("he answered a different question")
    # deliberately does NOT count — see the #250 case below.
    answered = bool(_reply_re(body, strict=True).search(body))   # ANSWERED BY EZRA / HE ANSWERED, or his own reply formats (5 Sep)
    # A HOLD CAN BE LIFTED, and the words that placed it stay in the entry forever (this file keeps its
    # history on purpose). #419 carried "⚠️ HELD AT HIS REQUEST — Log don't do yet" from 18 Aug and was
    # still reading as held after he said "just make it what I want" on the 21st. Held rightly outranks
    # a mere answer — he can answer and still say not yet — so lifting one has to be explicit rather
    # than inferred. Same shape as the answered-beats-blocked rule above.
    lifted = 'HOLD LIFTED' in body
    # AN EXPLICIT UNBLOCK BEATS THE PROSE THAT PLACED THE BLOCK (24 Aug). Same shape as the two rules
    # above, and needed for the same reason: this file keeps its history on purpose, so the words that
    # once made an entry blocked are still sitting in it afterwards. #456 carried an old clause reading
    # "⏳ WAITING ON EZRA — a letter, or a mix", and #507 QUOTES my own past mistake ("I marked it
    # 'waiting on your answer' and left it") — both live blocks as far as a regex is concerned, and both
    # long since decided. Ezra had chased #456 with "why haven't you done any of that?", which is the
    # opposite of waiting on him. So a decision to proceed has to be sayable in a way the tool honours.
    unblocked = 'UNBLOCKED' in body
    # LOOKING IS NOT ANSWERING. #250's measurable bug was fixed and the entry says plainly that only his
    # EYE is outstanding — but he had also answered a different question about it ("still want it at
    # all?" / "yes i want it"), and `answered` promoted it to actionable. The next loop tick would then
    # have rebuilt a working effect on the strength of a report predating its own fix. An entry that
    # says it needs him to LOOK stays waiting on him however many other questions he has answered.
    # Generalised from "his eye" to anything still needed FROM him (21 Aug). #202 wants a performance
    # readout taken while playing, #215 the toast text if a silent export recurs, #387 whether he was
    # playing or scrubbing, #342 what "more effort" means. All four had ANSWERED BY EZRA somewhere in
    # their history — he HAS answered things about them — so `answered` promoted every one to
    # actionable, and each topped the oldest-first list again on the next tick with nothing that could
    # be done. An explicit marker beats inference, exactly as HOLD LIFTED does.
    needs_eye = ('WAITING ON HIS EYE' in body or 'LEFT OPEN for your eye' in body
                 or 'WAITING ON EZRA' in body)
    # A NEW QUESTION OUTRANKS AN OLD ANSWER — the fourth outing for one bug shape (22 Aug, #392).
    # `answered` is STICKY FOREVER: once an entry contains "ANSWERED BY EZRA" anywhere, every blocking
    # phrase in it is treated as stale history, so the entry can never block again. That is right for
    # the prose his answer superseded, and wrong the moment a PARTIAL SHIP raises a fresh question —
    # #392 shipped one of four clauses, asked him to choose between cloud TTS and recording a voiceover,
    # and came back ACTIONABLE with nothing that could be done. The three previous cures were all
    # explicit markers a future session had to REMEMBER to write, which is precisely the kind of
    # safeguard this project treats as no safeguard at all.
    # The fix uses a property the file already has: entries are append-only, so they are chronological.
    # Blocking prose written AFTER his last answer has not been superseded by it — nothing came later.
    # So the answer only silences what precedes it. When there is no answer, `tail` is the whole body and
    # this is exactly the old rule.
    tail = _reply_re(body, strict=True).split(body)[-1] if answered else body   # after his LAST answer, whichever wording or format
    # A LIFT IS A POINT IN TIME TOO (21 Oct). `unblocked` was read anywhere in the entry and beat every parking line, earlier or
    # later, so a "BUILT OUT UNTIL HE …" written AFTER an old UNBLOCKED never parked the entry (#982: UNBLOCKED 11 Oct, then a
    # 16 Oct parking line, stamped READY), and a builder's note that only mentioned the word kept #980 READY (the 21 Oct audit).
    # A lift now silences what precedes it, exactly as his answer does: the parking line is read after the later of the two.
    ptail = body.split('UNBLOCKED')[-1] if unblocked else body
    # SO IS A "WANTS A SESSION OF ITS OWN" MARK (6 Nov). It was read anywhere in the entry and nothing could lift it, so
    # "Editing lags" stayed BIG after its 6 Nov UNBLOCKED line, which a long-running session wrote while working it. Only a
    # later UNBLOCKED lifts it: his answer does not make an item smaller.
    btail = body.split('UNBLOCKED')[-1] if unblocked else body
    if len(ptail) > len(tail):
        ptail = tail
    return ('only long-term ideas left' if hedged_only else
            'standing note (no build)' if _standing(body) else
            'held by Ezra' if (HELD.search(body) and not lifted) else
            'waiting on the logging chat' if (PLAN_PENDING.search(body) and 'PLAN LANDED' not in body) else
            'built out — waiting on him' if BUILT_OUT.search(ptail) else
            'blocked on Ezra' if (not unblocked and (needs_eye or BLOCKED.search(tail))) else
            'needs its own session' if BIG.search(btail) else 'ACTIONABLE')


# ── WHICH ITEM SHOULD BE WORKED NEXT ────────────────────────────────────────────────────────────────
# WHY THIS IS HERE AND NOT IN A NOTE. CLAUDE.md has said "work the list oldest first" for weeks, and on
# 26 Aug the loop shipped v12.69 closing #556, #557 and #558 while #524, #539, #545, #548 and #550 sat
# ACTIONABLE and untouched — five items jumped, by the very session that had just re-read the rule.
# Nothing was wrong with next.sh: it printed the right answer. The answer was simply not obeyed, because
# obeying it was a thing to REMEMBER, and this project treats that as no safeguard at all.
# The reason it is so easy to get wrong is written in CLAUDE.md too: an item parked on a decision feels
# blocked even when the tool says READY, and a request he typed yesterday feels more urgent than one from
# three weeks ago. Both feelings are wrong and both are persistent. So the check moves into ship.sh,
# which refuses.
ENTRY = re.compile(r'^- \[[ x]\] \*\*')
OPEN  = re.compile(r'^- \[ \] \*\*')
NUM   = re.compile(r'^- \[ \] \*\*(\d+)([a-z]?) ')
# THE ESCAPE HATCH, and it has to exist. CLAUDE.md names two things that legitimately jump the queue:
# something he says to do now ("do this asap"), and a real emergency like a broken build. Neither can be
# inferred, so it is declared — put `JUMPED:` in the skipped entry with the reason, and the gate honours
# it. A reason written down is the point: it turns a silent reordering into a line he can read.
JUMPED = re.compile(r'JUMPED:')

# ── BUILT OUT: EVERYTHING THAT DOES NOT NEED HIM IS DONE, AND THE ENTRY SAYS SO (2 Sep) ─────────────
# His 28 Aug rule (queue 660) makes a blocked item still WORK — build the half that does not need the
# answer. Right. But the three oldest items in the file (an unnumbered lag report, #95, #96) had that
# half built on 29 Aug: the instrument exists, and each entry ends "15 seconds from you: paste it". Every
# loop tick since then has re-read 500 lines to rediscover that, or — worse — skipped them as "blocked"
# by feel, which is what he caught on 2 Sep ("you arent doing it in order like i asked").
# So the state gets a phrase the tool honours, written WITH the date and the ask: an entry whose tail says
# BUILT OUT UNTIL HE … leaves the work queue and is listed under its own heading instead — never
# hidden, because a hidden item is the failure this file exists to prevent. An answer from him after the
# phrase lifts it (same tail rule as BLOCKED); UNBLOCKED lifts it too.
# (The first wording was "NOTHING TO BUILD UNTIL HE" — and its own self-test caught it matching STANDING_BODY's
# "Nothing to build", which would have filed all three entries as standing notes: hidden, the exact failure.)
BUILT_OUT = re.compile(r'BUILT OUT UNTIL (HE|YOU|EZRA)\b|[Nn]othing to build until')   # the lowercase park: see STANDING_BODY (25 Sep, #202)

# ── WAITING ON THE LOGGING CHAT'S PLAN (26 Sep) ─────────────────────────────────────────────────────
# Since 26 Sep a second chat LOGS his requests and writes a ready-to-build plan under each (#949; his words: "your job
# in this chat is to actually plan these things, not just log them"). For several blocks it wrote "don't start
# building before its plan block lands" — and to this file those entries were plain ACTIONABLE: next.sh handed them
# out as the next work, and ship.sh's queue gate refused every other release while they sat open below it. That is
# the "an item parked on a decision FEELS blocked" confusion again, from the other side: it IS blocked, on somebody
# other than him. So it gets a phrase the tool honours — `PLAN PENDING:` — and its own bucket, LISTED every tick
# (never hidden), not handed out, not holding the queue. `PLAN LANDED` lifts it, like HOLD LIFTED does a hold.
PLAN_PENDING = re.compile(r'PLAN PENDING:')


# ── WHICH UNTICKED CLAUSES INSIDE A DONE ENTRY ARE ACTUALLY A MISS ─────────────────────────────────
# next.sh warns when an entry is ticked DONE while a clause inside it is not. That warning caught two
# genuine half-shipped requests (#418, #352) and is worth keeping. But it fired on #615 forever, and
# #615 is FINISHED — because the house style writes HIS clause list first, as he asked for it, and then
# a second ticked list under the DONE marker. The first list is the request, not the state.
# A banner that is wrong every tick is a banner you stop reading, so the rule is:
#   · a clause is HEDGED if it says why it is unticked (his own "potentially", "until he confirms") —
#     that is a decision, not a miss;
#   · a clause is SUPERSEDED if it sits above a DONE marker and its NUMBER comes back ticked below it —
#     that is the same clause, restated as finished.
# Everything else is a real miss and gets shouted about.
_CLAUSE_OPEN = re.compile(r'^\s*(\d+[a-z]?)\. \[ \]')
_CLAUSE_DONE = re.compile(r'^\s*(\d+[a-z]?)\. \[x\]', re.I)
_DONE_MARK = re.compile(r'(✅|═══).*(DONE|BUILT|SHIPPED|FIXED)', re.I)
_HEDGE = re.compile(r'\(idea|potentially|long term|eventually|one day|until (he|you) confirm|'
                    r'unticked until|his call|your call|held\b|deliberately left', re.I)
# A clause can also be resolved by MOVING it: #579's first clause is not a to-do, it is a finding that
# the complaint belongs to #572 and must be fixed there. That is a decision too. Kept DELIBERATELY
# NARROW — it needs a redirect phrase AND another entry's number in the same clause, because a loose
# rule here is how five real items were hidden by a passing mention (see _standing's comment).
_REDIRECT = re.compile(r'(?:not here|not a separate|belongs (?:to|in)|tracked (?:in|as|under)|'
                       r'covered by|fix it there|duplicate of)', re.I)
_ENTRYREF = re.compile(r'#\d+')


def live_clauses(body):
    """Unticked clauses in a DONE entry that are genuinely unaccounted for."""
    lines = body.split('\n')
    mark = next((i for i, l in enumerate(lines) if _DONE_MARK.search(l)), None)
    resolved = set()
    if mark is not None:
        for l in lines[mark:]:
            m = _CLAUSE_DONE.match(l)
            if m:
                resolved.add(m.group(1))
    live = []
    for i, l in enumerate(lines):
        m = _CLAUSE_OPEN.match(l)
        if not m:
            continue
        if mark is not None and i < mark and m.group(1) in resolved:
            continue                      # the request, restated as finished below
        blk = [l]
        for nxt in lines[i + 1:]:         # the reason is usually on the wrapped lines under it
            if _CLAUSE_OPEN.match(nxt) or _CLAUSE_DONE.match(nxt) or not nxt.startswith('    '):
                break
            blk.append(nxt)
        txt = ' '.join(blk)
        if _HEDGE.search(txt) or (_REDIRECT.search(txt) and _ENTRYREF.search(txt)):
            continue
        live.append(l)
    return live


# Each case is a real entry shape, and the first one is the false alarm that cost this rule its credibility.
_LIVE = [
    ('1. [ ] white background\n2. [ ] keep grain\n      ✅ **BUILT v13.57 — every clause done.**\n'
     '1. [x] white background\n2. [x] grain kept', 0,
     '#615: his clause list restated as ticked under the DONE marker is not a miss'),
    ('1. [ ] white background\n2. [ ] keep grain\n      ✅ **BUILT v13.57.**\n1. [x] white background', 1,
     'a clause that never comes back ticked IS a miss (#418, #352 shipped half a request)'),
    ('1. [ ] add a cloud voice (long term)', 0, 'a clause that says why it is parked is a decision'),
    ('2. [ ] alpha-only bounds for Letterbox. **Deliberately left (6 Sep):** a dirty plate cannot reach the scan', 0,
     '#789: next.sh tells you to say why a clause is deliberately left, so those words must count (16 Oct)'),
    ('2. [ ] alpha-only bounds for Letterbox, deliberately', 1,
     'the word alone, with no left, is not a reason'),
    ('1. [ ] the thing he asked for', 1, 'a bare unticked clause with no DONE block anywhere is a miss'),
    ('1. [ ] rename it\n      unticked until he confirms the wording', 0,
     'the reason lives on the WRAPPED line under the clause, not the clause itself (#426)'),
    ('1. [ ] saturation does not work\n      so this clause is #572, not here. Fix it there.', 0,
     '#579: a clause moved to another entry is resolved, not missing'),
    ('1. [ ] saturation does not work\n      this is like #572 and also like #593', 1,
     'MENTIONING another entry must not hide a clause — only an explicit redirect does'),
    ('1. [ ] do the thing\n      not here', 1,
     'a redirect with no entry number to redirect TO is not a resolution'),
]


def entries(md):
    """Split REQUESTS.md into whole entries, header line first. Shared so the gate and the listing
       can never disagree about where one request ends and the next begins."""
    out, cur = [], None
    for line in md.split('\n'):
        if ENTRY.match(line):
            if cur is not None: out.append('\n'.join(cur))
            cur = [line]
        elif cur is not None:
            cur.append(line)
    if cur is not None: out.append('\n'.join(cur))
    return out


# ── HIS WORDS BEFORE MY FINDINGS (2 Sep) ──────────────────────────────────────────────────────────
# A read-only audit logged 42 items (#718–#759) and FIVE of his own messages arrived minutes later
# (#760–#764). By raw number the audit sat ahead of him, and the ordering gate would have REFUSED to
# ship his requests until my findings were done — the exact inverse of what oldest-first is for ("I want
# the oldest things in the list done first" is about HIS list not rotting, not about my notes to
# myself). Writing JUMPED: into 42 entries would have released them from the queue forever; this keeps
# them queued, in order, behind everything in his own words. The marker is read from the HEADER line
# only: an entry of his that mentions an audit item in its prose is still his.
AUDIT = re.compile(r'\(hunt (?:HIGH|MEDIUM|LOW) #\d+\)')

# ── (team) HAND-OFF NOTES, AND HUNT FINDINGS THAT ALREADY SHIPPED, DO NOT HOLD THE QUEUE (20 Oct) ──────────────────
# The PM's rule. A hand-off between sessions ("Helper lane: branch X is ready", "PM → builder: …") is logged as an entry
# so nothing is lost, but it is not a request of his: about fifty sat open ahead of his own words, and ticking ones that
# had long shipped was refused because #980 is open. `(team)` in the HEADER files a note after everything else and out
# of next_up, so it neither holds the queue nor waits on it.
# ⚠️ NEVER ON AN ENTRY THAT CARRIES HIS WORDS OR HIS ANSWERS (#1135, #1140, #1155, #1162). The marker is IGNORED when the
# entry records them (_HIS below), so a wrong tag cannot demote him: the note just stays where it was, and
# team_conflicts() names it so next.sh can shout.
# And a hunt finding whose fix already shipped may be ticked late — but only on a claim the gate can check: the entry
# DECLARES `SHIPPED IN vX.YY`, that release has its own POLISH-LOG line, and it is older than the one being shipped.
TEAM = re.compile(r'\(team\)')
SHIPPED_IN = re.compile(r'SHIPPED IN (v\d+\.\d+)\b')
# "NOT his words" is how most PM notes label themselves, so it must not count; "quoting Ezra" does (#1150).
_HIS = re.compile(r'(?<!not )(?:his words|his answer)|he answered|answered by ezra|ezra answered|quoting (?:ezra|him)', re.I)


def sort_key(num, suffix, audit=False, team=False):
    """Unnumbered items sort FIRST — they predate the numbering, so they are the oldest. Letter
       suffixes sort inside their number (#31b after #31), which the first version of next.sh got
       wrong by sorting it to the bottom. Audit findings sort AFTER every request in his own words,
       and (team) notes after those (20 Oct)."""
    if num is None: return (0, 0, '')
    return (3 if team else 2 if audit else 1, num, suffix)


def is_audit(body):
    return bool(AUDIT.search(body.split('\n', 1)[0]))


def is_team(body):
    """`(team)` in the header — and nothing of his recorded in the entry, or the tag does not count."""
    return bool(TEAM.search(body.split('\n', 1)[0])) and not _HIS.search(body)


def team_conflicts(md):
    """Open entries tagged (team) whose tag is ignored because they record his words or his answers."""
    out = []
    for body in entries(md):
        if OPEN.match(body) and TEAM.search(body.split('\n', 1)[0]) and _HIS.search(body):
            out.append(body.split('\n', 1)[0][:100])
    return out


def key_of(md, num, suf=''):
    """The sort key of entry #num in md, ticked or not — the gate asks about entries a release has
       JUST ticked, so it cannot use the open-only readers. -1 / None is an unnumbered entry."""
    if num is None or num == -1: return (0, 0, '')
    for body in entries(md):
        m = re.match(r'- \[[ x]\] \*\*(\d+)([a-z]?)[ —]', body)
        if m and int(m.group(1)) == num and m.group(2) == (suf or ''):
            return sort_key(num, suf or '', is_audit(body), is_team(body))
    return sort_key(num, suf or '')


def _entry_of(md, num, suf=''):
    for body in entries(md):
        m = re.match(r'- \[[ x]\] \*\*(\d+)([a-z]?)[ —]', body)
        if m and int(m.group(1)) == num and m.group(2) == (suf or ''):
            return body
    return None


def _ver(v):
    return tuple(int(x) for x in v.lstrip('v').split('.'))


# ── A REQUEST OF HIS THAT IS FULLY DONE MAY BE TICKED LATE TOO — ON THE SAME CHECKABLE CLAIM (4 Dec, his yes) ──────────
# This LOOSENS the oldest-first gate, with his yes of 4 Dec. #1258 (60 FPS, the Simple or Full choice) and #1259 (Simple's
# effect pictures) had every clause shipped by v18.52 and sat open behind ~100 older items: ticking them was refused, so
# next.sh shouted "OPEN [ ] BUT EVERY CLAUSE IS TICKED" at a finished entry it could never let go. The logger asked him:
# "Can a request that's fully done be ticked off out of order, as long as it names the release it went live in? I
# recommend yes: anything unfinished still goes oldest first." His answer: "Do whatever you thinks best" - the logger
# decided yes, no wider than this. An entry in his own words is released ONLY when (1) it has numbered clauses and every
# one is ticked, with no listed clause open either, AND (2) it declares SHIPPED IN a release that has its own POLISH-LOG
# line and is older than the one being shipped - the same check a hunt finding gets. Unfinished work, or a claim the gate
# cannot check, still goes oldest first.
def _all_clauses_ticked(body):
    rest = body.split('\n', 1)[1] if '\n' in body else ''
    lines = rest.split('\n')
    return any(_CLAUSE_DONE.match(l) for l in lines) and not any(_CLAUSE_OPEN.match(l) or OPEN_CLAUSE_ANY.match(l) for l in lines)


def may_close_late(md, num, version='', polish=''):
    """May this release tick #num although an older workable item is open? A (team) note; or, on a claim the gate can
       check (the entry declares SHIPPED IN a release that has its own POLISH-LOG line and is older than `version`), a
       hunt finding, or (his yes of 4 Dec) an entry in his own words whose every clause is ticked."""
    body = None if num is None or num == -1 else _entry_of(md, num)
    if body is None: return False
    if is_team(body): return True
    if not re.match(r'v\d+\.\d+$', version or ''): return False
    audit = is_audit(body)
    if not audit and not _all_clauses_ticked(body): return False
    # one line per release: its version -> the whole line. For his words the claim is also checked against what that
    # release SAYS it shipped (the logger's review of 4 Dec): its line must name the item, #NNNN or queue NNNN.
    line_of = {m.group(1): m.group(0) for m in re.finditer(r'^- (v\d+\.\d+) — .*$', polish or '', re.M)}
    names = re.compile(r'(?:#|queue )%d\b' % num)
    return any(v in line_of and _ver(v) < _ver(version) and (audit or names.search(line_of[v]))
               for v in SHIPPED_IN.findall(body))


def late_closes(md, closes, version='', polish=''):
    """What ship.sh's oldest-first gate refuses: the items in `closes` (numbers, -1 for unnumbered) ranked after
       next_up and not released by may_close_late. Returns (late, next_up)."""
    nxt = next_up(md)
    if not nxt or not closes: return [], nxt
    lim = key_of(md, nxt[0], nxt[1])
    return [n for n in closes if key_of(md, n) > lim and not may_close_late(md, n, version, polish)], nxt



# ═══ WHAT A RELEASE ACTUALLY CLOSES — READ FROM THE DIFF, NOT FROM THE PROSE ══════════════════════
# 29 Aug. ship.sh's oldest-first gate worked out which items a release closes by grepping the
# POLISH-LOG line for the words "queue 651". That is a rule about PHRASING, and phrasing is not a
# thing a gate can rely on: five releases in a row (v14.31, v14.34, v14.35, v14.36, v14.37) wrote
# "#651" instead, so `CLOSES` came back EMPTY and the gate — the one added on 26 Aug precisely because
# "obeying it was a thing to remember" — sat there matching nothing and passing everything.
#
# This is the same defect shape ship.sh's own header already names about its backtick check: "A
# safeguard that reads like protection and cannot fire is worse than none, because it stops you being
# careful." It fired accidentally on v14.32 and v14.33, because those log lines happened to quote a
# code comment containing the words "queue 650" — which is worse again, because it looked alive.
#
# So the question is asked of the thing that cannot be phrased around: REQUESTS.md's own diff. An item
# is CLOSED by this release exactly when its checkbox goes from `- [ ]` to `- [x]` in it. No convention
# to remember, no words to get right, and it stays true if the log entry is written in any style at all.
def closed_in_diff(diff):
    """Numbers whose entry checkbox goes `- [ ]` -> `- [x]` in a `git diff` of REQUESTS.md.

    Returns a sorted list of (num, suffix). Unnumbered entries come back as (None, '') — they are the
    oldest in the file, so a release closing one still has to satisfy the ordering gate.

    ⚠️ REWRITTEN 12 Sep, after it accused a release of closing an item the release was UN-closing.
    The old version bucketed every '-' line's checkbox state into one set and every '+' line's into
    another, with no memory of which line replaced which — so "old ' ', new 'x'" (a genuine close) and
    "old 'x', new ' '" (reverting a premature tick, exactly what happened correcting #863 tonight)
    produced IDENTICAL membership in both sets, because both directions put 'x' in one bucket and ' '
    in the other. The gate cannot ask "did this go the right way" of a bucket that has already thrown
    the direction away. Fixed by keeping the OLD state and the NEW state as separate per-item facts —
    a close is now, explicitly, `old-state was open AND new-state is closed`, which a bucket cannot
    accidentally satisfy backwards. See the two_directions case below: a genuine close and the exact
    reverse must not produce the same answer, and this is the test that would have caught it."""
    old_state, new_state = {}, {}   # key -> ' ' or 'x', from '-' lines and '+' lines respectively
    for line in (diff or '').split('\n'):
        if not line or line[0] not in '+-':
            continue
        # `---`/`+++` are the file headers, not content
        if line.startswith('---') or line.startswith('+++'):
            continue
        side = old_state if line[0] == '-' else new_state
        body = line[1:]
        m = re.match(r'- \[( |x)\] \*\*(\d+)([a-z]?)[ —]', body)
        if not m:
            # …and the unnumbered entries, which have no number at all
            m2 = re.match(r'- \[( |x)\] \*\*(?!\d)', body)
            if not m2:
                continue
            # ⚠️ THE KEY MUST START **AFTER** THE CHECKBOX, OR OLD AND NEW NEVER MATCH. body[:60] here
            # would include `- [ ] ` / `- [x] ` itself — the very thing that DIFFERS between the old and
            # new line — so a genuine unnumbered close produced two keys that never compared equal and
            # silently vanished. Caught by the regression test above it, not by inspection: this half of
            # the function had no test before tonight and the bug had been here since the function was
            # first written.
            side[(None, body[m2.end():m2.end() + 60])] = m2.group(1)
            continue
        side[(int(m.group(2)), m.group(3))] = m.group(1)
    # Closed = the NEW line says 'x' AND the OLD line (if this key had one at all) said ' '. A key with
    # no OLD line — a brand-new entry logged already-ticked — has old_state.get(key) return None, not
    # ' ', so it is excluded by the same comparison rather than needing a separate case for it.
    # unnumbered keys carry their body prefix only to MATCH old against new; the caller gets (None, '')
    # for all of them, same as a numbered close returns its real (num, suffix).
    out = [(None, '') if k[0] is None else k
           for k, new in new_state.items() if new == 'x' and old_state.get(k) == ' ']
    return sorted(set(out), key=lambda t: sort_key(t[0], t[1]))


def next_up(md):
    """The single lowest OPEN + ACTIONABLE entry — the one CLAUDE.md says to work.
       Returns (num, suffix, header) or None. `num` is None for an unnumbered entry."""
    best = None
    for body in entries(md):
        if not OPEN.match(body): continue
        if JUMPED.search(body): continue          # declared, with a reason, so it does not hold the queue
        if is_team(body): continue                # a hand-off note, not a request (20 Oct)
        if classify(body) != 'ACTIONABLE': continue
        m = NUM.match(body)
        num = int(m.group(1)) if m else None
        suf = m.group(2) if m else ''
        k = sort_key(num, suf, is_audit(body))
        if best is None or k < best[0]:
            best = (k, num, suf, body.split('\n', 1)[0])
    return None if best is None else (best[1], best[2], best[3])


# ── STALE ASKS ────────────────────────────────────────────────────────────────────────────────────
# AN ANSWERED QUESTION THAT IS STILL WRITTEN AS A QUESTION KEEPS THE ENTRY BLOCKED (2 Sep). #98's last
# open clause was the default text size. He answered it on 1 Sep — "160pt — what you have now" — and the
# entry recorded that answer in full. It ALSO still carried the line "❓ASK: how big should text start?",
# because striking the ask is a thing a session has to remember, and the answer had been written as "HE
# ANSWERED", not the literal "ANSWERED BY EZRA" the rule above credits. So an item with nothing left to do
# sat in "blocked on Ezra" for a day, and every oldest-first listing walked past it.
# This does NOT reclassify (the #250 case shows an unrelated answer must not promote an entry). It NAMES
# the contradiction — an unstruck ❓ASK beside any record of an answer — so next.sh can shout it, and the
# fix is one edit: strike the ask, or say plainly that the answer was to something else.
# An ask is any of the three shapes a session writes one in: the literal ❓ASK line, the older "❓ **QUESTION FOR HIM"
# heading, and a "BUILT OUT UNTIL HE …" parking line — that last one IS a question by construction (it names what he
# owes), and it is the shape that sat under #570's answer for three days (5 Sep).
_ASK = re.compile(r'^\s*(❓\s*ASK|❓\s*\*{0,2}\s*QUESTION FOR HIM|.{0,12}BUILT OUT UNTIL HE)', re.M)
_ANSWERED = re.compile(r'ANSWERED BY EZRA|HE ANSWERED|EZRA ANSWERED|He answered|he answered', re.M)
# HIS OWN REPLY FORMATS COUNT AS AN ANSWER (5 Sep). #570 carried his reply "> 570 stepped" (the INBOX shape: the item
# number, then the answer, quoted into the entry) from 26 Aug, and a session on 2 Sep wrote "BUILT OUT UNTIL HE picks:
# Smooth · Stepped · Leave it" under it — the answer was two lines above the re-ask and nothing shouted, because only
# the words ANSWERED BY EZRA / HE ANSWERED were credited. The unblock page's Copy-my-answers button emits the other
# shape, "#454 → A". Both are recognised ONLY for the entry's own number: a quoted "> 571 stepped" inside #570 is a
# different item's answer. Plain "#570: …" is deliberately not a reply — that is how prose refers to an item.
_ANSWERED_STRICT = r'ANSWERED BY EZRA|HE ANSWERED'   # what classify() credits — lowercase prose must NOT promote (the #250 case)
def _reply_re(body, strict=False):
    base = _ANSWERED_STRICT if strict else _ANSWERED.pattern
    m = re.match(r'- \[[ x]\] \*\*(\d+[a-z]?)', body or '')
    if not m: return re.compile(base, re.M)
    n = re.escape(m.group(1))
    return re.compile(base + r'|^\s*>\s*' + n + r'(?![\dа-я])\s*[:—–-]?\s*\S|#' + n + r'\s*→\s*\S', re.M)
def stale_asks(md):
    out = []
    for chunk in re.split(r'(?m)^(?=- \[[ x]\] \*\*)', md):
        m = re.match(r'- \[( |x)\] \*\*(\d+[a-z]?)?', chunk)
        if not m or m.group(1) == 'x': continue
        # `✔ reply checked <date>` on an ask line (queue 792): a session READ the recorded reply and it answers an
        # OLDER ask, so this one stands. Five parked entries were shouted every tick for three days without it.
        asks = [l for l in chunk.split('\n') if _ASK.match(l) and '~~' not in l and not l.lstrip().startswith('✅') and '✔ reply checked' not in l]
        if asks and _reply_re(chunk).search(chunk):
            out.append((m.group(2) or '(unnumbered)', asks[0].strip()[:110]))
    return out

# ── SELF-TEST ───────────────────────────────────────────────────────────────────────────────────────
# `python3 tools/_classify.py` and it checks its own rules. tools/ship.sh runs this and REFUSES to
# push when it fails, because every rule in this file was written to cure a specific bug and nothing
# else would notice if one stopped working. Each case below IS one of those bugs, in its own words.
_CASES = [
    # "nothing to build until …" PARKS an entry; it must not hide it as a standing note (25 Sep, #202).
    ("""- [ ] **202 — one video layer lags**
      ⏳ **WAITING ON EZRA — one performance readout taken WHILE PLAYING. There is nothing to build until that reading arrives.**""",
     'built out — waiting on him',
     "a lowercase 'nothing to build until' is a park with an ask in it — listed as waiting on him, never hidden as a standing note"),
    ("""- [ ] **999 — standing**
      Nothing to build here; this is a reminder the loop reads.""",
     'standing note (no build)',
     "control: a plain 'Nothing to build' with no 'until' is still a standing note"),
    # A PHRASE IN ONE NOTE MUST NOT HIDE AN ENTRY THAT STILL HAS AN UNTICKED CLAUSE (18 Nov, #1254 and #1243).
    ("""- [ ] **1254 — the site shows only the app**
      1. [x] ✅ the private notes are off the site
      2. [x] ✅ the name is out of every served file, so (d) needs nothing to build
      3. [ ] blank the number plates in the served photos""",
     'ACTIONABLE',
     "'nothing to build' inside a ticked clause's note, with a numbered clause still open: the entry is work, not a standing note"),
    ("""- [ ] **1243 — his big list for Simple**
      R's order: release 7 next. Nothing to build for the plan itself.
      - S11 ✏️ [x] the look per clip
      - S12 ✏️ [ ] a look for the whole project""",
     'ACTIONABLE',
     "the same with a LISTED clause still open (the '- S12 ✏️ [ ]' shape of #1243): the phrase does not file the entry"),
    ("""- [ ] **1243 — his big list for Simple**
      BUILDER: nothing to build yet. The plan lands first.""",
     'ACTIONABLE',
     "'nothing to build yet' is a note about timing, not the standing-note phrase (the logger's line in #1243)"),
    ("""- [ ] **998 — a receipt**
      Nothing to build here.
      1. [x] ✅ logged
      - S1 ✏️ [x] kept""",
     'standing note (no build)',
     "control: the phrase with every clause ticked is still a standing note"),
    ("""- [ ] **997 — Standing reminder: raise this before any public release**
      1. [ ] make the look our own""",
     'standing note (no build)',
     "control: a standing note named in its HEADER stays one even with an unticked clause"),
    ("""- [ ] **1121 — tell him anything blocking Simple; while tests run, do meaningful work**
      📌 **Standing note — this is the receipt** (20 Oct hand-off audit): the rule lives in LOOP.md.
      1. [ ] Anything blocking the release of Simple mode is SAID to him""",
     'standing note (no build)',
     "control: 'this is the receipt' SAYS the entry is a note, so it stays one even with unticked clauses (#1121: they are standing rules)"),
    # ORDINARY PROSE MUST NOT LOOK LIKE A SHOUTED MARKER (10 Sep). #857 is a bug report — "tapping the
    # canvas while editing text should move it" — and one of its clauses said "the edit stays open while
    # you do it". Matched case-insensitively, `STAYS OPEN` filed the whole entry as blocked on Ezra and
    # took a real bug out of the queue. The marker is shouted where it is meant; the prose is not.
    ("""- [ ] **857 — editing text closes when you tap the canvas**
      1. [ ] Dragging on the canvas during a text edit moves the text.
      2. [ ] The edit stays open while you do it.""",
     'ACTIONABLE',
     "ordinary prose containing 'stays open' is not the shouted STAYS OPEN marker"),
    ("""- [ ] **900 — something he must look at**
      STAYS OPEN until he checks it on his own phone.""",
     'blocked on Ezra',
     "the shouted marker still blocks, which is what it was written for"),
    # HIS REPLY FORMATS ARE ANSWERS (5 Sep). "> 570 stepped" sat under a block for weeks and above a re-ask for days.
    ("""- [ ] **570 — the switch does not update live**
      it is your call: smooth or stepped.
      > 570 stepped""",
     'ACTIONABLE',
     "an inbox-shaped reply ('> 570 stepped') after the question lifts it, like HE ANSWERED does"),
    ("""- [ ] **454 — presets**
      it is your call: A, B or C.
      #454 → A   (remove it)""",
     'ACTIONABLE',
     "an unblock-page pick ('#454 → A') after the question lifts it"),
    ("""- [ ] **570 — the switch does not update live**
      > 571 stepped
      it is your call: smooth or stepped.""",
     'blocked on Ezra',
     "a reply quoted for ANOTHER number does not lift this entry's question"),
    ("""- [ ] **570 — the switch does not update live**
      > 570 stepped
      ⏸ **2 Sep — BUILT OUT UNTIL HE picks: Smooth (recommended) · Stepped · Leave it.**""",
     'built out — waiting on him',
     "a re-ask written AFTER his reply still parks the entry (the tail rule) — next.sh's STALE ASKS banner is what shouts, not a promotion"),
    # AN EXPLICIT UNBLOCK BEATS BOTH THE PROSE AND THE "needs his eye" MARKER (24 Aug). Real cases:
    # #456 carried an old "WAITING ON EZRA — a letter, or a mix" clause and #507 quotes my own past
    # "waiting on your answer" as history. Both were decided; both stayed invisible.
    ("""- [ ] **456 — two buttons should differ**
      ⏳ **WAITING ON EZRA — a letter, or a mix.**
      **UNBLOCKED 24 Aug — he chased it, so build it.**""",
     'ACTIONABLE',
     "an explicit UNBLOCKED must beat WAITING ON EZRA — otherwise a decided item can never be worked"),
    # …and without it, that same marker must still block.
    ("""- [ ] **998 — something**
      ⏳ **WAITING ON EZRA — a letter, or a mix.**""",
     'blocked on Ezra',
     "WAITING ON EZRA still blocks when nothing has un-blocked it"),
    # THE STAMP MUST NOT DECIDE THE VERDICT (24 Aug). status.sh writes this line from classify()'s own
    # answer; if classify() then reads it, a blocked item is blocked forever. Real case: #456.
    ("""- [ ] **456 — two buttons should differ**
      **STATUS: 🟠 NEEDS YOU — waiting on your answer**
      He chased it on 24 Aug. Just build it — nothing is outstanding from him.""",
     'ACTIONABLE',
     "a stale STATUS stamp must not keep an entry blocked — that loop made #456 permanently invisible"),
    # …and a REAL blocked phrase in the prose must still block.
    ("""- [ ] **999 — something**
      **STATUS: 🟢 READY — nothing is stopping this**
      This one genuinely needs one word from you before it can be built.""",
     'blocked on Ezra',
     "stripping the stamp must not stop real blocked prose from counting"),
    # The bug this file was extracted to fix: two copies of the rule drifting apart. Nothing to assert
    # there — but these are the behaviours that must survive any future edit.
    ('- [ ] **1 — plain** something to build', 'ACTIONABLE',
     'an ordinary entry with no signals must be workable — the conservative default'),
    ('- [ ] **2 — x** it is your call whether to do this', 'blocked on Ezra',
     'an unanswered question blocks'),
    ('- [ ] **3 — x** it is your call.\nANSWERED BY EZRA: do it', 'ACTIONABLE',
     'his answer un-blocks the prose that came BEFORE it (21 Aug: six answered entries were unreachable)'),
    ('- [ ] **4 — x** ANSWERED BY EZRA: do it\nlater: shipped half; the rest is waiting on him',
     'blocked on Ezra',
     'a question raised AFTER his answer still blocks (22 Aug, #392: a partial ship came back actionable)'),
    ('- [ ] **5 — x** ⚠️ HELD AT HIS REQUEST\nANSWERED BY EZRA: yes', 'held by Ezra',
     'held outranks answered — he can answer and still say not yet'),
    ('- [ ] **6 — x** ⚠️ HELD AT HIS REQUEST\nHOLD LIFTED', 'ACTIONABLE',
     'a lifted hold is workable again (#419 stayed held after "just make it what I want")'),
    ('- [ ] **7 — x** ANSWERED BY EZRA: yes\nWAITING ON EZRA to look at it', 'blocked on Ezra',
     'looking is not answering (#250: fixed, needs only his eye, promoted by an unrelated answer)'),
    ('- [ ] **3b — x** it is your call.\n✅ HE ANSWERED, 1 Sep: do it', 'ACTIONABLE',
     'an uppercase HE ANSWERED is an answer (2 Sep: #98 and #560 each sat blocked a day for the wording)'),
    ('- [ ] **3c — x** it is your call.\nhe answered a different question about it', 'blocked on Ezra',
     'lowercase prose about answering is NOT the marker — an unrelated answer must not promote an entry'),
    ('- [ ] **95 — x**\n      ➡️ what I need from you: paste the report\n      ⏸ 2 Sep: BUILT OUT UNTIL HE pastes it.',
     'built out — waiting on him',
     'an entry that SAYS its buildable half is built leaves the work queue (2 Sep: three 500-line entries re-read every tick)'),
    ('- [ ] **95 — x**\n      ⏸ BUILT OUT UNTIL HE pastes it.\n      ANSWERED BY EZRA: here is the paste …',
     'ACTIONABLE',
     'his answer AFTER the built-out line lifts it — the paste is the thing it was waiting for'),
    ('- [ ] **95 — x**\n      ⏸ BUILT OUT UNTIL HE pastes it.\n      UNBLOCKED 3 Sep: he said skip the paste and guess.',
     'ACTIONABLE',
     'UNBLOCKED lifts a built-out line like it lifts a block'),
    # …but only the lines BEFORE it (21 Oct): #982's shape, an old lift and a newer parking line, must park.
    ('- [ ] **982 — x**\n      UNBLOCKED 11 Oct: decided under his rule.\n      ⏸ 16 Oct: BUILT OUT UNTIL HE answers the sheet.',
     'built out — waiting on him',
     'a parking line written after an old UNBLOCKED parks the entry, as one written after his answer does (#982)'),
    ('- [ ] **980 — x**\n      a note: if a part is buildable it is written here as UNBLOCKED.\n      ⏸ BUILT OUT UNTIL HE answers the two sheets.',
     'built out — waiting on him',
     'a note that only mentions the lift word, followed by a parking line, parks (#980, 21 Oct)'),
    ('- [ ] **8 — Standing reminder** about the thing', 'standing note (no build)',
     'a standing note in the HEADER is not work'),
    ('- [ ] **957 — x**\n      ⏳ PLAN PENDING: the logging chat is drawing the plan', 'waiting on the logging chat',
     'a request whose plan the logging chat is still drawing is not handed out, and does not hold the queue (26 Sep)'),
    ('- [ ] **957 — x**\n      ⏳ PLAN PENDING: the logging chat is drawing the plan\n      PLAN LANDED 27 Sep: tools/design/plans/x/plan.md', 'ACTIONABLE',
     'PLAN LANDED lifts it — the plan is the thing it was waiting for'),
    # The phrase must sit in the BODY here, not the header — that distinction IS the rule. Writing this
    # case with "standing instruction" in the header line failed, correctly, and is worth recording: a
    # header saying it IS a standing note should match; a body merely quoting one must not.
    ('- [ ] **9 — x** real work\n      per his standing instruction of the same day, logged here',
     'ACTIONABLE',
     'MENTIONING a standing note must not hide the entry (21 Aug: it hid five real items)'),
    ('- [ ] **10 — x** wants a session of its own', 'needs its own session', 'big items are flagged, not hidden'),
    ('- [ ] **10b — x** wants a session of its own\n      UNBLOCKED 6 Nov: the long-running session works it now.', 'ACTIONABLE',
     'a later UNBLOCKED lifts the session-of-its-own mark (Editing lags, 6 Nov)'),
    ('- [ ] **10c — x**\n      UNBLOCKED 1 Nov: decided.\n      then it was found that it wants a session of its own', 'needs its own session',
     'a mark written after the lift still flags the entry'),
    ('- [ ] **10d — x** wants a session of its own\n      ANSWERED BY EZRA: yes do it', 'needs its own session',
     'his answer does not lift the mark: answering does not make an item smaller'),
    ('- [ ] **11 — x**\n 1. [ ] do this (long term)\n 2. [ ] and this (long term)', 'only long-term ideas left',
     'an entry whose every open clause is hedged is not queued work (#277, #343)'),
]

# ── SELF-TEST FOR THE QUEUE-ORDER GATE ──────────────────────────────────────────────────────────────
# Each case is the ordering bug it prevents, in the terms it actually happened in.
_ORDER = [
    # THE ONE IT WAS WRITTEN FOR (26 Aug). Three items shipped together while five lower-numbered ones
    # sat ACTIONABLE. Everything about the tooling was right; the order simply was not obeyed.
    ("""- [ ] **524 — drag past the end**
      nothing is stopping this
- [x] **556 — delete clears selection**
      done
- [ ] **558 — lens flare colours**
      nothing is stopping this""",
     (524, ''),
     'the LOWEST open actionable item wins, and a ticked entry in between is not a candidate'),
    # Unnumbered entries predate the numbering, so they are OLDER than #1 and must sort first. The
    # first version of next.sh got the mirror of this wrong and made ten of them unreachable.
    ("""- [ ] **an old one with no number**
      nothing is stopping this
- [ ] **12 — a numbered one**
      nothing is stopping this""",
     (None, ''),
     'an unnumbered entry is the oldest thing in the file and outranks every number'),
    # A letter suffix belongs INSIDE its number: #31b is older than #32, not younger than everything.
    ("""- [ ] **32 — later**
      nothing is stopping this
- [ ] **31b — earlier**
      nothing is stopping this""",
     (31, 'b'),
     '#31b sorts inside 31, not at the bottom — the exact bug the first next.sh shipped'),
    # A BLOCKED lower item does NOT hold the queue. CLAUDE.md: "say so and move to the next-oldest".
    ("""- [ ] **10 — blocked one**
      waiting on your answer
- [ ] **20 — a workable one**
      nothing is stopping this""",
     (20, ''),
     'a lower item that is blocked on Ezra must not hold the queue behind it'),
    # THE ESCAPE HATCH. Declared, with a reason, so it stops holding the queue — and the reason is
    # written down instead of the reordering being silent.
    ("""- [ ] **10 — skipped one**
      JUMPED: he said do #20 right now
- [ ] **20 — the one he asked for**
      nothing is stopping this""",
     (20, ''),
     'a declared JUMPED: skip releases the queue; without it, #10 would still be next'),
    # HIS WORDS BEFORE MY FINDINGS (2 Sep). 42 audit items were numbered minutes before five of his own
    # messages arrived; by raw number they would have held the queue against him.
    ("""- [ ] **718 — undo wipes the draw-from keyframes** (hunt HIGH #1)
      nothing is stopping this
- [ ] **760 — bigger shape buttons, in his own words**
      nothing is stopping this""",
     (760, ''),
     'an audit finding numbered LOWER does not hold the queue against a request in his own words'),
    ("""- [ ] **730 — a later finding** (hunt MEDIUM #13)
      nothing is stopping this
- [ ] **718 — an earlier finding** (hunt HIGH #1)
      nothing is stopping this""",
     (718, ''),
     'audit findings keep oldest-first AMONG THEMSELVES — the tier reorders his against mine, nothing else'),
    ("""- [ ] **718 — a finding** (hunt HIGH #1)
      nothing is stopping this
- [ ] **761 — his request**
      the body mentions (hunt HIGH #1) in passing, which must not demote it""",
     (761, ''),
     'the marker counts in the HEADER only — a request of his that mentions an audit item is still his'),
    ("""- [ ] **an old one with no number**
      nothing is stopping this
- [ ] **760 — his**
      nothing is stopping this
- [ ] **718 — finding** (hunt HIGH #1)
      nothing is stopping this""",
     (None, ''),
     'an unnumbered entry still outranks everything, his and mine alike'),
    # (team) NOTES (20 Oct): a hand-off note numbered lower does not become the next item — his request does.
    ('''- [ ] **1100 — Helper lane: branch ready** (team)
      nothing is stopping this
- [ ] **1101 — his request**
      nothing is stopping this''',
     (1101, ''),
     'a (team) note does not hold the queue — next_up passes it by'),
    ('''- [ ] **1100 — Hand-off and his call** (team)
      HE ANSWERED: keep it
- [ ] **1101 — his request**
      nothing is stopping this''',
     (1100, ''),
     'a (team) tag on an entry that records his answer is ignored — it stays in his tier and keeps its place'),
    ('''- [ ] **1100 — PM decision on the gate** (14 Oct — the PM lane, NOT his words) (team)
      nothing is stopping this
- [ ] **1101 — his request**
      nothing is stopping this''',
     (1101, ''),
     '“NOT his words” — how PM notes label themselves — does not void the (team) tag'),
    ('''- [ ] **1100 — PM → builder: own the lanes** (13 Oct — the PM lane, quoting Ezra) (team)
      nothing is stopping this
- [ ] **1101 — his request**
      nothing is stopping this''',
     (1100, ''),
     '“quoting Ezra” carries his words, so the (team) tag is ignored'),
]

# The gate ranks the item a release has JUST TICKED against next_up. Each case: (file, closed, expect late?)
_KEY = [
    ("""- [ ] **718 — finding** (hunt HIGH #1)
      nothing is stopping this
- [x] **760 — his**
      done""", 760, False,
     'closing his #760 while audit #718 is open is IN ORDER — his words before my findings'),
    ("""- [ ] **718 — finding** (hunt HIGH #1)
      nothing is stopping this
- [x] **730 — later finding** (hunt MEDIUM #13)
      done""", 730, True,
     'closing audit #730 while audit #718 is open is OUT of order — the tier does not free my own list'),
    ("""- [ ] **715 — his, older**
      nothing is stopping this
- [x] **718 — finding** (hunt HIGH #1)
      done""", 718, True,
     'closing a finding while an older request of his is open is OUT of order'),
]

# late_closes (20 Oct): (file, closes, version, polish, expected late list, why). #980 stands for his open item.
_POL = '- v17.47 — the release that shipped it\n- v17.83 — this one\n'
# his words (4 Dec): the SHIPPED IN release's own line must name the item — #1041 and queue 1049 are named, #1047 is not, and #10480
# must not count as #1048
_POLH = ('- v17.47 — the release that shipped #1041, queue 1049 (partial) and #10480\n- v17.49x — not a version line\n'
         '- v17.83 — this one\n')
_HIS980 = '- [ ] **980 — his request, still open**\n      nothing is stopping this\n'
_LATE = [
    (_HIS980 + '- [x] **1100 — Helper lane: branch ready** (team)\n      done', [1100], 'v17.83', _POL, [],
     'a (team) note behind his open #980 closes'),
    (_HIS980 + '- [x] **1001 — his other request**\n      done', [1001], 'v17.83', _POL, [1001],
     'CONTROL: an item in his words behind #980 is still refused'),
    (_HIS980 + '- [x] **1014 — a finding** (hunt HIGH #3)\n      SHIPPED IN v17.47 (the fix and its test)', [1014], 'v17.83', _POL, [],
     'a hunt finding that declares SHIPPED IN an older release in POLISH-LOG closes'),
    (_HIS980 + '- [x] **1015 — a finding** (hunt HIGH #4)\n      done', [1015], 'v17.83', _POL, [1015],
     'CONTROL: a hunt finding with no shipped fix declared is still refused'),
    (_HIS980 + '- [x] **1016 — a finding** (hunt HIGH #5)\n      SHIPPED IN v17.49', [1016], 'v17.83', _POL, [1016],
     'CONTROL: SHIPPED IN a version POLISH-LOG has no line for is refused — a fake version proves nothing'),
    (_HIS980 + '- [x] **1016 — a finding** (hunt HIGH #5)\n      SHIPPED IN v17.83', [1016], 'v17.83', _POL, [1016],
     'CONTROL: SHIPPED IN the release being shipped is not an EARLIER release'),
    (_HIS980 + '- [x] **1040 — his words** \n      1. [x] ✅ v17.47 the first part\n      2. [ ] the second part\n      SHIPPED IN v17.47',
     [1040], 'v17.83', _POLH, [1040],
     'CONTROL: an item in his words with SHIPPED IN but an unticked clause is still refused'),
    (_HIS980 + '- [x] **1041 — his words** \n      1. [x] ✅ v17.47 the first part\n      2. [x] ✅ v17.47 the second part\n'
     '      SHIPPED IN v17.47', [1041], 'v17.83', _POLH, [],
     'his words, every clause ticked, SHIPPED IN an older release whose POLISH-LOG line names it, closes (his yes of 4 Dec, #1258)'),
    (_HIS980 + '- [x] **1049 — his words** \n      1. [x] ✅ the first part\n      SHIPPED IN v17.47', [1049], 'v17.83', _POLH, [],
     'his words, every clause ticked, SHIPPED IN an older release whose line names it as queue NNNN (partial), closes'),
    (_HIS980 + '- [x] **1047 — his words** \n      1. [x] ✅ the first part\n      SHIPPED IN v17.47', [1047], 'v17.83', _POLH, [1047],
     'CONTROL: his words, every clause ticked, SHIPPED IN an older release whose line does NOT name the item is refused'),
    (_HIS980 + '- [x] **1048 — his words** \n      1. [x] ✅ the first part\n      SHIPPED IN v17.47', [1048], 'v17.83', _POLH, [1048],
     'CONTROL: a line naming #10480 does not name #1048 (a word boundary after the number)'),
    (_HIS980 + '- [x] **1042 — his words** \n      1. [x] ✅ the first part\n      2. [x] ✅ the second part\n      done', [1042], 'v17.83',
     _POLH, [1042], 'CONTROL: his words with every clause ticked but no SHIPPED IN declared is still refused'),
    (_HIS980 + '- [x] **1043 — his words** \n      1. [x] ✅ the first part\n      SHIPPED IN v17.49', [1043], 'v17.83', _POLH, [1043],
     'CONTROL: his words, every clause ticked, SHIPPED IN a version POLISH-LOG has no line for is refused'),
    (_HIS980 + '- [x] **1044 — his words** \n      1. [x] ✅ the first part\n      SHIPPED IN v17.83', [1044], 'v17.83', _POLH, [1044],
     'CONTROL: his words, every clause ticked, SHIPPED IN the release being shipped is not an EARLIER release'),
    (_HIS980 + '- [x] **1045 — his words** \n      1. [x] ✅ the first part\n      - S2 ✏️ [ ] a listed clause still open\n'
     '      SHIPPED IN v17.47', [1045], 'v17.83', _POLH, [1045],
     'CONTROL: his words with every numbered clause ticked but a LISTED clause open is still refused'),
    (_HIS980 + '- [x] **1046 — his words** \n      SHIPPED IN v17.47', [1046], 'v17.83', _POLH, [1046],
     'CONTROL: his words with no clause list at all is still refused: nothing says it is finished'),
    (_HIS980 + '- [x] **1135 — Hand-off** (team)\n      His words, 12 Oct: do it this way', [1135], 'v17.83', _POL, [1135],
     'CONTROL: a (team) tag on an entry carrying his words is ignored, so it is refused like his'),
    (_HIS980 + '- [x] **1101 — his later request**\n      done\n- [ ] **1100 — Helper lane** (team)\n      nothing is stopping this', [1101], 'v17.83',
     _POL, [1101], 'CONTROL: an open (team) note does not hide #980 — closing his #1101 is still out of order'),
]


# ═══ WHAT THE LOOP WORKS NEXT — AND "BLOCKED" IS IN IT (queue 660, 28 Aug) ═════════════════════════
# Ezra: *"Dont ask questions like that dont stop to ask questions, log ur question and ask it me when
# i ask for me, just keep going, also ur not doing oldest first"*.
# He said both halves in one breath because they are one fault. `next.sh` built its START HERE list
# from ACTIONABLE alone, and the classifier files **43 of 76 open items as "blocked on Ezra"** — so
# more than half the list was invisible and the loop worked the newest third while believing it was
# working oldest-first. #47, #95, #96, #98, #125, #129, #148 and #202 all sat open and unreachable
# while 610/631/632 were being offered as "START HERE (oldest first)".
# "Blocked" was only ever a reason to skip because ASKING was treated as a precondition. It is not one
# any more: write the question into the entry, build every part that does not depend on the answer,
# move on. So a blocked item is WORK, and it goes back in the queue.
# ⚠️ THIS IS NOT `next_up`, AND THE TWO MUST NOT BE MERGED. `next_up` decides what may be CLOSED, and
# it still excludes blocked items — a gate that demanded an unanswerable item be closed first would
# stop every release. WORK includes blocked; CLOSE does not. Same file, different question.
# 'held by Ezra' stays out: he has said explicitly not to do those, which is an answer, not a gap.
WORKABLE = ('ACTIONABLE', 'blocked on Ezra')


def work_queue(buckets, audit=(), team=()):
    """buckets = {bucket_name: [(tag, title, line), ...]}. Returns [(tag, title, line, bucket), ...]
    oldest first — unnumbered entries before every number, letter suffixes sorted inside their number,
    tags in `audit` (my findings, not his words) after all of them, and `team` (hand-off notes) last."""
    items = []
    for k in WORKABLE:
        for row in buckets.get(k, []):
            items.append((row[0], row[1], row[2], k))
    audit = set(str(a) for a in audit)
    team = set(str(a) for a in team)

    def key(t):
        m = re.match(r'(\d+)([a-z]?)$', str(t[0]))
        return sort_key(int(m.group(1)), m.group(2), str(t[0]) in audit, str(t[0]) in team) if m else (0, 0, '')
    return sorted(items, key=key)


_WORK = [
    # THE BUG ITSELF: a blocked #47 must come out AHEAD of an actionable #610, not be hidden by it.
    ({'ACTIONABLE': [('610', 'border and shadow', 5)],
      'blocked on Ezra': [('47', 'export on a crash', 9)]},
     ['47', '610'],
     'a blocked older item leads the WORK queue — hiding it is what made the loop stop being oldest-first'),
    # Unnumbered entries predate the numbering, so they are older than #1 — same rule next.sh already has.
    ({'ACTIONABLE': [('12', 'a numbered one', 3), ('(unnumbered)', 'an old one', 1)],
      'blocked on Ezra': []},
     ['(unnumbered)', '12'],
     'an unnumbered entry outranks every number in the work queue too'),
    # Letter suffixes sort INSIDE their number, not at the bottom. This bug shipped once already.
    ({'ACTIONABLE': [('32', 'later', 3)], 'blocked on Ezra': [('31b', 'earlier', 1)]},
     ['31b', '32'],
     '#31b sorts inside 31 — the same mis-sort the first next.sh shipped'),
    # HELD is not a gap in my knowledge, it is his decision. It must stay OUT of the work queue.
    ({'ACTIONABLE': [('610', 'border', 5)], 'held by Ezra': [('206', 'shape edit points', 1)]},
     ['610'],
     'an item HE held must not be handed back as work — that would be ignoring him, not obeying him'),
    ({'ACTIONABLE': [('610', 'border', 5)], 'built out — waiting on him': [('95', 'audio paste', 1)]},
     ['610'],
     'a built-out item is not work either — it is listed under its own heading, never handed out and never hidden'),
    # HIS WORDS BEFORE MY FINDINGS: the listing he reads must show the same order the gate enforces.
    ({'ACTIONABLE': [('718', 'a finding', 1), ('760', 'his request', 2)], 'blocked on Ezra': [],
      'audit': ['718']},
     ['760', '718'],
     'an audit finding lists AFTER his request even though its number is lower'),
    ({'ACTIONABLE': [('1100', 'a hand-off', 1), ('1176', 'a finding', 2), ('1177', 'his request', 3)], 'blocked on Ezra': [],
      'audit': ['1176'], 'team': ['1100']},
     ['1177', '1176', '1100'],
     'a (team) note lists after his words AND after my findings (20 Oct)'),
]


# Each of these is the bug that made this function necessary, or one it must not cause.
_DIFF = [
    ('-- [ ] **651 — Explain what templates ARE.**\n+- [x] **651 — Explain what templates ARE.**',
     [(651, '')], 'a plain tick is a close'),
    ('+- [x] **674 — a brand new entry, logged already done.**',
     [], 'an entry ADDED already-ticked is not closing anything that was open'),
    ('-- [ ] **31b — a letter-suffixed item.**\n+- [x] **31b — a letter-suffixed item.**',
     [(31, 'b')], 'letter suffixes survive — mis-sorting one is a bug this repo has already had'),
    ('-      some prose about #642 and queue 650\n+      more prose about #642',
     [], 'a number mentioned in prose is not a close — the whole point of not reading prose'),
    ('-- [ ] **215 — no audio.**\n+- [ ] **215 — no audio.** extra note',
     [], 'an entry edited but left OPEN is not a close'),
    ('-- [ ] **648 — a tap.**\n+- [x] **648 — a tap.**\n-- [ ] **650 — hover.**\n+- [x] **650 — hover.**',
     [(648, ''), (650, '')], 'two closes in one release, in order'),
    # 12 Sep: reverting a premature tick on #863 read as "this release closes #863" and blocked a
    # ship the OTHER way — the release was un-closing it, not closing it. The bucket-based version put
    # 'x' and ' ' in the same two sets whichever direction the change ran, so a genuine close and its
    # exact reverse were indistinguishable. This pair is the regression test: run the SAME diff text
    # forwards and backwards and demand opposite, not identical, answers.
    ('-- [ ] **863 — a photo badge.**\n+- [x] **863 — a photo badge.**',
     [(863, '')], 'the forward direction: open to closed IS a close'),
    ('-- [x] **863 — a photo badge.**\n+- [ ] **863 — a photo badge.**',
     [], 'the exact reverse of the line above: closed to open must NOT read as a close — this is the bug'),
    # the same pair again for an unnumbered entry, since it is keyed differently (by body prefix, not number)
    ('-- [ ] **Standing reminder about the thing**\n+- [x] **Standing reminder about the thing**',
     [(None, '')], 'an unnumbered close, forward direction'),
    ('-- [x] **Standing reminder about the thing**\n+- [ ] **Standing reminder about the thing**',
     [], 'an unnumbered entry reverted must not read as a close either'),
]

_STALE_CASES = [
    ("- [ ] **98 — x**\n      ✅ HE ANSWERED THE SIZE QUESTION, 1 Sep: 160pt.\n      ❓ASK: how big should text start?", True,
     "an unstruck ❓ASK beside a recorded answer is stale — #98 sat blocked for a day this way"),
    ("- [ ] **570 — the switch**\n      His reply, 26 Aug:\n      > 570 stepped\n      ❓ASK: Smooth (recommended) · Stepped but finer · Leave it?", True,
     "his INBOX-shaped reply ('> 570 stepped') is an answer; the 2 Sep re-ask under it went unshouted for three days (5 Sep)"),
    ("- [ ] **570 — the switch**\n      > 570 stepped\n        ⏸ **2 Sep — BUILT OUT UNTIL HE picks: Smooth (recommended) · Stepped · Leave it.**", True,
     "a BUILT OUT UNTIL HE line is an ask; under his reply it is a stale one — #570's exact shape"),
    ("- [ ] **571 — x**\n      HE ANSWERED: yes\n      ❓ **QUESTION FOR HIM, WITH A RECOMMENDATION:** which colour?", True,
     "the older '❓ **QUESTION FOR HIM' heading is an ask too"),
    ("- [ ] **572 — x**\n        ⏸ **2 Sep — BUILT OUT UNTIL HE pastes the report.**", False,
     "a parking line with no reply recorded is simply parked"),
    ("- [ ] **454 — presets**\n      From the unblock page:\n      #454 → A   (Save whole look)\n      ❓ASK: A, B or C?", True,
     "the unblock page's '#454 → A' is an answer"),
    ("- [ ] **570 — the switch**\n      > 571 stepped\n      ❓ASK: Smooth or stepped?", False,
     "a quoted reply to a DIFFERENT number is not this entry's answer"),
    ("- [ ] **570 — the switch**\n      see #570: the switch is accurate\n      ❓ASK: Smooth or stepped?", False,
     "plain '#570:' is how prose refers to an item, not a reply"),
    ("- [ ] **99 — x**\n      ❓ASK: which file failed?", False,
     "an open ask with no answer recorded is simply open"),
    ("- [ ] **98 — x**\n      ✅ ~~ASK: how big should text start?~~ ANSWERED 1 Sep: 160pt.", False,
     "a struck ask is not stale — striking it is the fix"),
    ("- [ ] **95 — x**\n      ✅ HE ANSWERED, 27 Aug: the feel, not the sound.\n        ⏸ **2 Sep — BUILT OUT UNTIL HE pastes the report.** ✔ reply checked 5 Sep — his answer was to the older ask", False,
     "an ask marked '✔ reply checked' stands beside a recorded answer — a session read the reply and it answers something older (queue 792: five parked entries shouted for three days)"),
    ("- [ ] **95 — x**\n      ✅ HE ANSWERED, 27 Aug: the feel, not the sound.\n        ⏸ **2 Sep — BUILT OUT UNTIL HE pastes the report.**", True,
     "…and without the marker the same entry still shouts — the marker is a record of a check, not a mute"),
    ("- [x] **98 — x**\n      HE ANSWERED it.\n      ❓ASK: how big?", False,
     "a closed entry is nobody's queue; do not shout about it"),
    ("- [ ] **7 — x**\n      He answered a different question about it.\n      ✅ ASK (struck): resolved", False,
     "an ask already marked ✅ does not count as open"),
]

if __name__ == '__main__':
    import sys as _s
    bad = 0
    for body, want, why in _CASES:
        got = classify(body)
        if got != want:
            bad += 1
            print('FAIL: expected %-26s got %-26s — %s' % (want, got, why))
    for md, want, why in _ORDER:
        got = next_up(md)
        got2 = None if got is None else (got[0], got[1])
        if got2 != want:
            bad += 1
            print('FAIL: next_up expected %-14s got %-14s — %s' % (want, got2, why))
    for buckets, want, why in _WORK:
        got = [r[0] for r in work_queue(buckets, buckets.get('audit', ()), buckets.get('team', ()))]
        if got != want:
            bad += 1
            print('FAIL: work_queue expected %-22s got %-22s — %s' % (want, got, why))
    for body, want, why in _LIVE:
        got = len(live_clauses(body))
        if got != want:
            bad += 1
            print('FAIL: live_clauses expected %d got %d — %s' % (want, got, why))
    for diff, want, why in _DIFF:
        got = closed_in_diff(diff)
        if got != want:
            bad += 1
            print('FAIL: closed_in_diff expected %-16s got %-16s — %s' % (want, got, why))
    for md, closed, want, why in _KEY:
        nxt = next_up(md)
        got = key_of(md, closed) > key_of(md, nxt[0], nxt[1])
        if got != want:
            bad += 1
            print('FAIL: key_of late expected %-5s got %-5s — %s' % (want, got, why))
    for md, closes, ver, pol, want, why in _LATE:
        got = late_closes(md, closes, ver, pol)[0]
        if got != want:
            bad += 1
            print('FAIL: late_closes expected %-10s got %-10s — %s' % (want, got, why))
    _total = len(_CASES) + len(_ORDER) + len(_WORK) + len(_LIVE) + len(_DIFF) + len(_KEY) + len(_LATE)
    if bad:
        print('\n%d of %d classifier rules are broken. Each one was a real bug; do not push this.' % (bad, _total))
        _s.exit(1)
    # the stale-ask detector's own cases (2 Sep) — a rule with no test is a rule that rots
    sbad = 0
    for body, expect, why in _STALE_CASES:
        got = bool(stale_asks(body))
        if got != expect:
            sbad += 1; print('STALE-ASK RULE BROKEN: expected %s, got %s — %s' % (expect, got, why))
    if sbad:
        print('\n%d stale-ask rule(s) broken; do not push this.' % sbad)
        _s.exit(1)
    print('classifier self-test: %d/%d ok (+%d stale-ask cases)' % (_total, _total, len(_STALE_CASES)))
