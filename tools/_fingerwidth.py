#!/usr/bin/env python3
"""WHICH FINGER TESTS THE 380 FINGER ROUND MUST STILL RUN ITSELF (29 Nov, #1262 Q4 — his yes, 28 Nov, to "the 380 finger pass
dropped": "idc what the builder does as long as it makes sense and is effecient").

    python3 tools/_fingerwidth.py classify [--tests tests/tests.js] [--from <a pass's driver JSON>]   # free / width / unknown, each
    python3 tools/_fingerwidth.py stamp [<root>]                                                       # the tree stamp of <root>
    python3 tools/_fingerwidth.py self-test

WHY. Off the Mac every real-finger test says NOT RUN HERE in both suite passes, so tests/_touch_pass.py runs each in a browser
of its own twice: after the 1280 pass and again after the 380 pass, about 22 minutes a round (v18.60: 1329 s and 1301 s, 115
and 114 tests). The second round mostly repeats the first. The 380 pass does not give the app a phone: tests/run.html hosts it
in a fixed 900 x 760 frame at every --width (the 24 Nov testing audit), and the app reads no screen, outer window or top page
(js/: no screen.*, outerWidth or window.top). What --width changes is only the runner window AROUND the frame: 1280 px, or
500 px at "380". So a finger test that keeps its frame inside both windows and reads nothing of the runner page runs the same
app, in the same frame, with the same touches, in both rounds.

THE RULE, "covered by 1280" (covers(), below). A finger test the 380 pass could not run leaves its NOT RUN list WITHOUT a second
browser only when all four hold:
  1. it cannot tell the two passes apart: classify() says 'free' (never 'width', never 'unknown');
  2. a 1280 finger round PASSED it, by its exact name, in a page of its own;
  3. that round was GREEN — no red finger test in it at all (a red round covers nothing, and ship.sh refuses on it anyway);
  4. that round ran on THIS tree: its stamp (tree_stamp(): every file git sees but the notes) is this tree's, the same at its
     start and at its end, and the server it tested was serving that tree (tests/_touch_pass.py compares the served files).
Everything else runs at 380 exactly as before. This narrows the WORK, never the proof: every finger test still has a green
result from a page of its own, on the release's exact tree, at every width that can change what it sees.

'free' — ALL of these, read from tests/tests.js itself (the test's code and every tests.js function or value it reaches by name,
followed through each one, an inner binding shadowing an outer one; comments are not code), never from a list kept by hand:
  · every real input it sends (window.__fmWantInput, the driver's one input channel) is sent from inside an atPhoneWidth( … )
    call, whose frame is 390 px (or a literal width of at most PIN_MAX): inside both runner windows across its width — the 1280
    pass's, and the 380 pass's, which headless Chrome makes 500 px (it makes no window narrower; tests/_cdp.py) — so every touch
    lands on the same frame point in both, and the frame is on screen in both (but its last ~3 px of height: see PIN_MAX);
  · nothing it reaches reads the runner page around the frame (top. / parent. innerWidth, outerWidth, document, matchMedia …,
    or window.top / window.parent held as such — its address and the __fm channels excepted), the screen, or the window's outer
    size, or widens the frame (atWideWidth), sizes it some other way (frameElement with a style width / height), or asks for the
    phone page (?phone=, touch_base).
A width read INSIDE the frame (innerWidth, matchMedia, FM.mobile …) does not count: the frame is the same at both widths.
THE REVIEW'S BLIND SPOTS, CLOSED (29 Nov, a read-only review of the first version, its cases P1-P23 in the self-test): every
declarator of a const / let / var is indexed, and every assignment (NAME = …, NAME.p = …) is read with the binding it writes; a
name after a spread (...edge()) is a name; a call to a name tests.js assigns but never declares is undecidable; window['top'],
top / parent held as a value, ownerDocument / defaultView and device-width / device-height queries are runner reads; the frame
moved or restyled by anything but onScreen924's park at 0 (and its put-back) is width, so is a touch step with a literal x of
390 or more; and input that may be sent after the pin's promise settles — a closure made in the pin and called after it, a
timer, an un-awaited call, a .then — is undecidable. THE BACKSTOP (ship.sh): every 4th 380 round runs every finger test in full
(round_kind, .claude/ship/finger-rounds.count) and refuses, by name, one the classifier called width-free that is red there — a
CLASSIFIER MISS — until the classifier is fixed or the test carries MARK ('FINGER-WIDTH: needs 380') in its own code.
'width' — anything else that can be read: a finger sent while the frame is its ambient 900 px (wider than the 380 window, so
where it lands, and what is on screen, depends on the pass), or any of the reads above.
'unknown' (needs 380, like 'width'): the title is not declared in tests.js as a string literal, or is declared more than once;
the test's end cannot be found the same way twice (its matching bracket, and a line at its own indent that starts with '}'); a
definition it reaches cannot be delimited; it reaches more than 3000; or tests.js does not lex.

THE FIRST DRAFT, AND WHY IT IS NOT THE RULE. The brief proposed "depends on the width" as: sets or reads a width (atPhoneWidth,
atWideWidth, innerWidth, matchMedia, visualViewport, kit.phone …) or says 380 / phone / PC / desktop / wide / narrow in its title
or body. Measured on v18.60's 114 finger tests it covers NONE: every one calls atPhoneWidth or atWideWidth, or reaches a helper
that reads innerWidth, and 100 carry one of the words (notes like "measured at 1280 and 380"). But a test that pins its own frame
with atPhoneWidth is the one kind that CANNOT see the pass's width — the frame is 390 px in both — and a word changes nothing the
app or the runner does. What --width changes is the runner window around the frame; the rule above reads exactly that.
"""
import hashlib
import json
import os
import re
import subprocess
import sys

# ---- a small JavaScript lexer: what is code, what is a comment, what is the text of a string -------------------------------
# skel: the source with every comment AND every string / template / regex body blanked (newlines kept, lengths kept), so a
#       bracket or a name found in it is code. nocomm: the source with only the comments blanked (strings kept), for the code
#       signals — matchMedia('(max-width: 700px)') is code, a "(max-width" in a note is not.
_CODE = re.compile(r"""//[^\n]*|/\*.*?\*/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|[`/{}]|[^`/'"{}]+|.""", re.S)
_TPL = re.compile(r"""(?:[^`\\$]|\\.|\$(?!\{))*""", re.S)
_REGEX_AFTER_WORD = {'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw',
                     'instanceof', 'yield', 'await'}
_TRAIL_WORD = re.compile(r'[\w$]+$')


def _blank(s):
    return re.sub(r'[^\n]', ' ', s)


def _regex_end(src, i):
    """src[i] == '/' where an expression may start: the index just past the regex literal's flags, or -1 if it is not one"""
    k, n, cls = i + 1, len(src), False
    while k < n:
        c = src[k]
        if c == '\n':
            return -1
        if c == '\\':
            k += 2
            continue
        if cls:
            if c == ']':
                cls = False
        elif c == '[':
            cls = True
        elif c == '/':
            k += 1
            while k < n and (src[k].isalnum() or src[k] in '_$'):
                k += 1
            return k
        k += 1
    return -1


def lex(src):
    """(skel, nocomm) — see above — or None when the text does not lex (an unterminated comment or template literal)."""
    skel, noc = [], []
    i, n = 0, len(src)
    tpl = []          # one entry per open ${ … }: the brace depth it was opened at
    depth = 0
    regex_ok = True   # where an expression may start, a '/' opens a regex; after an operand it divides

    def template_text(k):
        """scan template text from k; returns (end, kind): 'end' after the closing backtick, 'expr' after a ${"""
        m = _TPL.match(src, k)
        e = m.end()
        if e >= n:
            return -1, None
        txt = src[k:e]
        skel.append(_blank(txt))
        noc.append(txt)
        if src[e] == '`':
            skel.append('`')
            noc.append('`')
            return e + 1, 'end'
        skel.append('${')
        noc.append('${')
        return e + 2, 'expr'

    while i < n:
        m = _CODE.match(src, i)
        t = m.group(0)
        j = m.end()
        c = t[0]
        if t.startswith('//') or t.startswith('/*'):
            if t.startswith('/*') and not t.endswith('*/'):
                return None
            b = _blank(t)
            skel.append(b)
            noc.append(b)
        elif c in '\'"' and len(t) > 1:
            skel.append(c + _blank(t[1:-1]) + c)
            noc.append(t)
            regex_ok = False
        elif c == '`':
            skel.append('`')
            noc.append('`')
            j, kind = template_text(i + 1)
            if j < 0:
                return None
            if kind == 'expr':
                tpl.append(depth)
                depth += 1
                regex_ok = True
            else:
                regex_ok = False
        elif c == '{':
            depth += 1
            skel.append('{')
            noc.append('{')
            regex_ok = True
        elif c == '}':
            depth -= 1
            skel.append('}')
            noc.append('}')
            if tpl and depth == tpl[-1]:
                tpl.pop()                      # the } of a ${ … }: back into the template's text
                j, kind = template_text(j)
                if j < 0:
                    return None
                if kind == 'expr':
                    tpl.append(depth)
                    depth += 1
                    regex_ok = True
                else:
                    regex_ok = False
            else:
                regex_ok = True
        elif c == '/':
            e = _regex_end(src, i) if regex_ok else -1
            if e > 0:
                body = src[i:e]
                close = body.rfind('/')
                skel.append('/' + _blank(body[1:close]) + body[close:])
                noc.append(body)
                j = e
                regex_ok = False
            else:
                skel.append('/')
                noc.append('/')
                regex_ok = True
        else:
            skel.append(t)
            noc.append(t)
            s = t.rstrip()
            if s:
                last = s[-1]
                if last.isalnum() or last in '_$':
                    w = _TRAIL_WORD.search(s)
                    regex_ok = bool(w) and w.group(0) in _REGEX_AFTER_WORD
                else:
                    regex_ok = last not in ')]'
        i = j
    if tpl:
        return None
    return ''.join(skel), ''.join(noc)


def match_brackets(skel):
    """{position of an opening bracket: position of its closing one}; a close that does not fit is listed in `bad`"""
    pairs, stack, bad = {}, [], []
    want = {')': '(', ']': '[', '}': '{'}
    for m in re.finditer(r'[()\[\]{}]', skel):
        ch, p = m.group(0), m.start()
        if ch in '([{':
            stack.append((ch, p))
        elif stack and stack[-1][0] == want[ch]:
            pairs[stack.pop()[1]] = p
        else:
            bad.append(p)
    bad.extend(p for _, p in stack)
    return pairs, sorted(bad)


# ---- the tests, and the tests.js names each one reaches ---------------------------------------------------------------------
_DECL = re.compile(r"""^([ \t]*)test\(\s*(['"])""", re.M)


def _title_at(src, k, q):
    buf = []
    n = len(src)
    while k < n:
        c = src[k]
        if c == '\\' and k + 1 < n:
            buf.append(src[k + 1])
            k += 2
            continue
        if c == q:
            return ''.join(buf)
        if c == '\n':
            return None
        buf.append(c)
        k += 1
    return None


_NOT_FUNC = {'if', 'for', 'while', 'switch', 'catch', 'with'}
_KEYWORDS = {'if', 'for', 'while', 'return', 'typeof', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'in', 'of',
             'instanceof', 'yield', 'await', 'const', 'let', 'var', 'function', 'class', 'this', 'super', 'null', 'true', 'false',
             'async', 'catch', 'try', 'finally', 'switch', 'break', 'continue', 'default', 'export', 'import', 'with', 'debugger'}


class Source:
    """tests.js, lexed once: its test() blocks by title, and its named definitions — functions and const / let / var values —
    each with the block it is visible in (tests.js is 'use strict': a function or a let / const lives in its innermost block,
    a var in its innermost function), so a name a test uses resolves to what that test can reach, not to another test's local."""

    def __init__(self, text):
        self.text = text
        lx = lex(text)
        self.ok = lx is not None
        self.tests = {}
        self.defs = {}
        self.members, self.assigned, self.declared, self.inits, self.fn_starts, self.objlike = {}, set(), set(), {}, set(), set()
        self._edge_cache, self._reach_memo = {}, {}
        if not self.ok:
            return
        self.skel, self.noc = lx
        self.pairs, self.bad = match_brackets(self.skel)
        import bisect
        self._bisect = bisect
        skel = self.skel
        for m in _DECL.finditer(text):
            paren = m.start() + len(m.group(1)) + len('test')
            if skel[paren] != '(':
                continue                       # a test( inside a comment or a string is not a declaration
            t = _title_at(text, m.end(), m.group(2))
            if t is None:
                continue
            self.tests.setdefault(t, []).append((m.start(), paren, m.group(1)))
        rpairs = {c: o for o, c in self.pairs.items()}
        self.rpairs = rpairs
        n = len(skel)
        found = []                             # (position, name, start, end, kind)
        for m in re.finditer(r'(?<![\w$.])(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(', skel):
            p = m.end() - 1
            q = self.pairs.get(p)
            e = None
            if q is not None:
                b = re.compile(r'\s*\{').match(skel, q + 1)
                if b:
                    e = self.pairs.get(b.end() - 1)
            found.append((m.start() + m.group(0).rfind(m.group(1)), m.group(1), m.start(), None if e is None else e + 1, 'function'))
            self.fn_starts.add(m.start())
        # EVERY DECLARATOR of a const / let / var, each with its own initializer (29 Nov review, P1: `const sleep = …, tapAt = …`
        # indexed `sleep` only, so a test calling tapAt read as calling nothing). A pattern ({ a, b } / [a, b]) binds each name in it.
        self.declared, self.inits = set(), {}
        for m in re.finditer(r'(?<![\w$.])(const|let|var)\s+', skel):
            k, first = m.end(), True
            while True:
                while k < n and skel[k] in ' \t\r\n':
                    k += 1
                if k < n and skel[k] in '{[':
                    q = self.pairs.get(k)
                    if q is None:
                        break
                    names, j = [(k + x.start(), x.group(0)) for x in self._ID.finditer(skel[k:q + 1])], q + 1
                else:
                    mm = re.compile(r'[A-Za-z_$][\w$]*').match(skel, k)
                    if not mm:
                        break
                    names, j = [(mm.start(), mm.group(0))], mm.end()
                while j < n and skel[j] in ' \t\r\n':
                    j += 1
                if j < n and skel[j] == '=' and skel[j + 1:j + 2] not in ('=', '>'):
                    end, stop = self._expr_end(j + 1)
                    for pos, nm in names:
                        self.inits[pos] = (j + 1, end, nm)
                    if re.match(r'\s*(?:async\s*)?(?:function\b|\([^()]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)', skel[j + 1:j + 400]):
                        self.fn_starts.add(m.start() if first else names[0][0])
                    elif re.match(r'\s*(?:\{|new\b|await\b|\(|[A-Za-z_$])', skel[j + 1:j + 40]):
                        self.objlike.add(m.start() if first else names[0][0])   # may hold methods: an object, a new, a result
                else:
                    end, stop = j, (skel[j] if j < n else '')
                for pos, nm in names:
                    found.append((pos, nm, m.start() if first else pos, end, m.group(1)))
                    self.declared.add(pos)
                if stop != ',':
                    break
                k, first = end + 1, False
        self.declared.update(f[0] for f in found)

        def func_body(o):
            """is the '{' at o a function's body (after `=>`, or after the ')' of a parameter list)?"""
            k = o - 1
            while k >= 0 and skel[k] in ' \t\r\n':
                k -= 1
            if k >= 1 and skel[k - 1:k + 1] == '=>':
                return True
            if k < 0 or skel[k] != ')':
                return False
            op = rpairs.get(k)
            if op is None:
                return False
            w = _TRAIL_WORD.search(skel[max(0, op - 40):op].rstrip())
            return not (w and w.group(0) in _NOT_FUNC)
        self.func_body = func_body

        # one sweep over the braces and the definitions in order: each definition's scope is the brace it sits in; and each
        # brace's parent, so the braces around any point can be walked outwards
        self.bparent = {}
        self.bopens = sorted(o for o, c in self.pairs.items() if skel[o] == '{')
        ev = [(o, 1) for o in self.bopens] + [(self.pairs[o], 3) for o in self.bopens]
        ev += [(f[0], 2, i) for i, f in enumerate(found)]
        ev.sort()
        stack = []
        for e in ev:
            if e[1] == 1:
                self.bparent[e[0]] = stack[-1] if stack else None
                stack.append(e[0])
            elif e[1] == 3:
                if stack:
                    stack.pop()
            else:
                pos, name, ds, de, kind = found[e[2]]
                scope = None
                if kind == 'var':
                    for o in reversed(stack):
                        if func_body(o):
                            scope = o
                            break
                elif stack:
                    scope = stack[-1]
                lo, hi = (-1, n) if scope is None else (scope, self.pairs[scope])
                self.defs.setdefault(name, []).append((ds, de, lo, hi))

        # ASSIGNMENTS (the review's P2 / P2b: `kit.tap = async function …` hung on `const kit = {}` was never read). A plain
        # `NAME = …` or a member `NAME.p = …` / `NAME[k] = …` is read as part of the binding NAME resolves to there. A plain
        # assignment to a name tests.js never declares (outside a parameter list) is remembered: a CALL to it is undecidable.
        self.members, self.assigned = {}, set()
        cand = re.compile(r'(?<![\w$.])([A-Za-z_$][\w$]*)((?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*(\[|(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*/%&|^])?=(?![=>]))')
        op_at = re.compile(r'\s*(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*/%&|^])?=(?![=>])')
        prop_at = re.compile(r'\s*\.\s*[A-Za-z_$][\w$]*')
        for m in cand.finditer(skel):
            nm, chain, tail = m.group(1), m.group(2), m.group(3)
            if m.start() in self.declared or nm in _KEYWORDS:
                continue
            k = m.end()
            if tail == '[':
                k = m.end() - 1
                while k < n and skel[k] == '[':
                    q = self.pairs.get(k)
                    if q is None:
                        break
                    k = q + 1
                    pm = prop_at.match(skel, k)
                    while pm:
                        k = pm.end()
                        pm = prop_at.match(skel, k)
                    while k < n and skel[k] in ' \t':
                        k += 1
                om = op_at.match(skel, k)
                if not om:
                    continue
                k, chain = om.end(), chain + '[]'
            end, _ = self._expr_end(k)
            vis = self.resolve(nm, m.start())
            if vis:
                for d in vis:
                    self.members.setdefault((nm, d[0]), []).append((m.start(), end))
            elif not chain and not self._in_params(m.start()) and not self._param_of(nm, m.start()):
                self.assigned.add(nm)

    _STMT = re.compile(r'[(\[{;,\n)\]}]')

    def _expr_end(self, k0):
        """(end, the character that ended it) of the expression starting at k0: the first ; or , at its own depth, the bracket
        that closes the group around it, or a newline after a complete operand when the next line does not carry on"""
        skel, n, k = self.skel, len(self.skel), k0
        while k < n:
            s = self._STMT.search(skel, k)
            if not s:
                return n, ''
            ch = s.group(0)
            if ch in '([{':
                q = self.pairs.get(s.start())
                if q is None:
                    return n, ''
                k = q + 1
            elif ch == '\n':
                so_far = skel[k0:s.start()].strip()
                nxt = skel[s.end():s.end() + 120].lstrip()
                if not so_far or so_far[-1] in '=+-*/%&|^!?:<>,.(' or nxt[:1] in ('.', '?', ':', '+', '*', '/', '%', '&', '|', '^'):
                    k = s.end()
                else:
                    return s.start(), '\n'
            else:
                return s.start(), ch
        return n, ''

    def _in_params(self, r):
        """is position r inside a function's parameter list (a default value there is not an assignment)?"""
        k, depth = r - 1, 0
        while k >= 0 and r - k < 4000:
            ch = self.skel[k]
            if ch in ')]}':
                depth += 1
            elif ch in '([{':
                if depth == 0:
                    if ch != '(':
                        return False
                    q = self.pairs.get(k)
                    if q is None:
                        return False
                    after = self.skel[q + 1:q + 40].lstrip()
                    return after.startswith('=>') or (after.startswith('{') and self.func_body(q + 1 + self.skel[q + 1:q + 40].find('{')))
                depth -= 1
            k -= 1
        return False

    def block(self, title):
        """(start, end, why): the text span of the one test() called `title`, or (None, None, why it is undecidable)"""
        decl = self.tests.get(title, [])
        if not decl:
            return None, None, 'no test() in tests/tests.js is declared with exactly this title (as a string literal)'
        if len(decl) > 1:
            return None, None, 'declared %d times in tests/tests.js — which one ran cannot be told' % len(decl)
        start, paren, indent = decl[0]
        close = self.pairs.get(paren)
        if close is None:
            return None, None, "its test( call has no matching ')' — tests/tests.js does not bracket cleanly here"
        i = self._bisect.bisect_left(self.bad, start)
        if i < len(self.bad) and self.bad[i] <= close:
            return None, None, 'a bracket inside it does not pair up — its extent cannot be trusted'
        ls = self.text.rfind('\n', 0, close) + 1
        line = self.text[ls:self.text.find('\n', close) if self.text.find('\n', close) >= 0 else len(self.text)]
        if not line.startswith(indent + '}') or line[len(indent):len(indent) + 1] != '}':
            return None, None, "its end was not found the same way twice (the matching ')' is not on a line at its own indent that starts with '}')"
        return start, close + 1, ''

    def resolve(self, nm, r):
        """the definitions of `nm` that code at position r sees: the visible ones in the innermost scope (an inner binding
        shadows an outer one). A name with no definition here (a parameter, a for-of variable, a global) resolves to the
        definitions further out, which is reading MORE than runs — never less."""
        vis = [d for d in self.defs.get(nm, ()) if d[2] < r < d[3]]
        if not vis:
            return []
        lo = max(d[2] for d in vis)
        return [d for d in vis if d[2] == lo]

    def spans_of(self, nm, d):
        """a definition's text, and the text of every assignment tests.js makes to it or to a member of it"""
        return [(d[0], d[1])] + self.members.get((nm, d[0]), [])

    # A NAME, and a name after a spread (29 Nov review, P19 / P21: `...edge()` read as a property and was never followed). A
    # property after a single '.' is not a name; the object it hangs on is, and that object's whole definition is read.
    _ID = re.compile(r'(?<![\w$])(?:(?<=\.\.\.)|(?<!\.))[A-Za-z_$][\w$]*')

    def reach(self, start, end, limit=3000):
        """(the definitions the code in [start, end) reaches by name — what each name resolves to where it is used, with
        every assignment made to it, followed through every one of them — as [(name, s, e)], complete?)"""
        seen, out, todo = set(), [], [(start, end)]
        while todo:
            s, e = todo.pop()
            for m in self._ID.finditer(self.skel, s, e):
                nm = m.group(0)
                if nm not in self.defs:
                    continue
                for d in self.resolve(nm, m.start()):
                    for ms, me in self.spans_of(nm, d):
                        if (nm, ms) in seen or s <= ms < e:
                            continue             # already read, or inside the span being read
                        seen.add((nm, ms))
                        out.append((nm, ms, me))
                        if me is not None:
                            todo.append((ms, me))
                if len(out) > limit:
                    return out, False
        return out, True

    def pins(self, s, e):
        """the atPhoneWidth( … ) calls in [s, e): [(open, close, width or None when it is not a literal)]"""
        out = []
        for m in re.finditer(r'(?<![\w$.])atPhoneWidth\s*\(', self.skel[s:e]):
            p = s + m.end() - 1
            q = self.pairs.get(p)
            if q is None:
                out.append((p, p, None))
                continue
            comma = self._top_comma(p + 1, q)
            if comma is None:
                out.append((p, q, 390))          # atPhoneWidth(fn): its default, 390 px
            else:
                arg = self.text[comma + 1:q].strip()
                out.append((p, q, int(arg) if re.fullmatch(r'\d{2,4}', arg) else None))
        return out

    def _top_comma(self, k, q):
        """the first ',' at depth 0 in [k, q), or None"""
        while k < q:
            ch = self.skel[k]
            if ch in '([{':
                k = self.pairs.get(k, q - 1) + 1
                continue
            if ch == ',':
                return k
            k += 1
        return None

    def sends_unpinned(self, s, e, memo):
        """True when code in [s, e) can send a real input (window.__fmWantInput) while the frame is NOT pinned to a phone
        width by atPhoneWidth — directly, or through a tests.js definition (or an assignment to it) it uses outside every
        atPhoneWidth( … )."""
        return self._reaches((s, e, True))

    def _edges(self, node):
        """(sends here?, the spans it uses): a raw window.__fmWantInput in [s, e) — outside its pins when `unpinned` — or a
        definition that cannot be delimited is a send here; otherwise every span its names resolve to (with assignments)"""
        if node in self._edge_cache:
            return self._edge_cache[node]
        s, e, unp = node
        pins = [(p, q) for p, q, w in self.pins(s, e)] if unp else []
        inside = lambda r: any(p < r < q for p, q in pins)
        out = None
        for m in re.finditer(r'\b__fmWantInput\b', self.skel[s:e]):
            if not inside(s + m.start()):
                out = (True, [])
                break
        if out is None:
            kids, seen = [], set()
            for m in self._ID.finditer(self.skel, s, e):
                r, nm = m.start(), m.group(0)
                if inside(r) or nm not in self.defs or nm in ('atPhoneWidth', 'atWideWidth'):
                    continue
                vis = self.resolve(nm, r)
                if not self._runs(nm, m.end(), vis):
                    continue                     # reading a value does not run its initializer again
                for d in vis:
                    for ds, de in self.spans_of(nm, d):
                        if s <= ds < e:
                            continue
                        if de is None:
                            out = (True, [])
                            break
                        k = (ds, de, unp)
                        if k not in seen:
                            seen.add(k)
                            kids.append(k)
                    if out:
                        break
                if out:
                    break
            out = out or (False, kids)
        self._edge_cache[node] = out
        return out

    def _reaches(self, root):
        """does the span `root` = (s, e, unpinned) reach a send? Reachability by Tarjan's components, iteratively: a
        component with no way to a send is remembered False when it closes, and True runs back up the path that found it."""
        memo = self._reach_memo
        if root in memo:
            return memo[root]
        index, low, onst, st, work = {}, {}, set(), [], []

        def push(v):
            index[v] = low[v] = len(index)
            st.append(v)
            onst.add(v)
            hit, kids = self._edges(v)
            work.append([v, kids, 0, hit])

        push(root)
        while work:
            fr = work[-1]
            v, kids, i, hit = fr
            if hit:
                for f in work:
                    memo[f[0]] = True            # everything on the path reaches it
                return True
            if i < len(kids):
                fr[2] += 1
                w = kids[i]
                if w in memo:
                    if memo[w]:
                        fr[3] = True
                elif w not in index:
                    push(w)
                elif w in onst:
                    low[v] = min(low[v], index[w])
                continue
            work.pop()
            if work:
                u = work[-1][0]
                low[u] = min(low[u], low[v])
            if low[v] == index[v]:
                while True:                      # a closed component that reaches no send
                    w = st.pop()
                    onst.discard(w)
                    memo[w] = False
                    if w == v:
                        break
        return memo.get(root, False)

    # ---- INPUT SENT LATER THAN IT LOOKS (29 Nov review, P3 / P4 / P14) ----------------------------------------------------
    # Inside atPhoneWidth(fn) the frame is 390 px only until fn's promise settles. A closure made in the pin and called after
    # it, a timer, an un-awaited promise, a .then — each can send its finger after the frame is back to 900 px. So every real
    # input reached from a pin must be AWAITED (or returned) where it is sent, and every function between it and the pin must
    # be one the pin waits for: an argument of an awaited call to a tests.js function that awaits (or returns) that argument,
    # or a function declared inside the pin whose every use is an awaited call there. Anything else is undecidable.
    _DEFER = {'setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'queueMicrotask', 'then', 'catch',
              'finally', 'addEventListener', 'forEach', 'map', 'filter', 'reduce', 'some', 'every', 'find', 'findIndex',
              'sort', 'on', 'once', 'Promise', 'all', 'allSettled', 'race', 'any', 'call', 'apply', 'bind'}

    _CALLED = re.compile(r'\s*(?:\?\.\s*)?\(')
    _METHOD = re.compile(r'\s*\??\.\s*[A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*\s*(?:\?\.\s*)?\(')

    def _runs(self, nm, end, vis):
        """can this use of nm (ending at `end`) run code of what it names? A call of it (or of an element: NAME[i](…)), a
        function handed on as a value, or a method called on an object-like value (an object, a `new`, a call's result) or one
        tests.js assigns members to. Reading a plain value (a number, an array, a result) runs nothing."""
        after = self.skel[end:end + 160]
        if self._CALLED.match(after) or any(d[0] in self.fn_starts for d in vis):
            return True
        bm = re.match(r'\s*\[', after)
        if bm:
            q = self.pairs.get(end + bm.end() - 1)
            if q is not None and re.match(r'\s*(?:\?\.\s*)?\(', self.skel[q + 1:q + 20]):
                return True
        if self._METHOD.match(after):
            return any(d[0] in self.objlike or self.members.get((nm, d[0])) for d in vis)
        return False

    def sends(self, ds, de, memo):
        """can code in [ds, de) send a real input at all — window.__fmWantInput, through anything it reaches?"""
        if de is None:
            return True
        return self._reaches((ds, de, False))

    def sites(self, a, b, memo):
        """where code in [a, b) sends a real input: (position, raw?) — a raw window.__fmWantInput, or a use of a name that
        resolves to something that can send (never the name at its own declaration, nor an object key)"""
        out = [(a + m.start(), True) for m in re.finditer(r'\b__fmWantInput\b', self.skel[a:b])]
        for m in self._ID.finditer(self.skel, a, b):
            nm, r = m.group(0), m.start()
            if nm not in self.defs or nm in ('atPhoneWidth', 'atWideWidth') or r in self.declared:
                continue
            before = self.skel[max(0, r - 12):r].rstrip()
            if before.endswith('function') or (re.match(r'\s*:', self.skel[m.end():m.end() + 3]) and before[-1:] in ('{', ',')):
                continue
            vis = self.resolve(nm, r)
            if not self._runs(nm, m.end(), vis):
                continue
            if any(self.sends(ms, me, memo) for d in vis for ms, me in self.spans_of(nm, d)):
                out.append((r, False))
        return sorted(set(out))

    def awaited_at(self, r):
        """is the expression that starts at r awaited, returned, or an arrow's whole body?"""
        pre = self.skel[max(0, r - 24):r].rstrip()
        return bool(re.search(r'(?<![\w$])(?:await|return)$', pre)) or pre.endswith('=>')

    def _head(self, o):
        """for a function-body brace at o: (where the function starts, its declared name or None)"""
        skel = self.skel
        k = o - 1
        while k >= 0 and skel[k] in ' \t\r\n':
            k -= 1
        if skel[k - 1:k + 1] == '=>':
            j = k - 2
            while j >= 0 and skel[j] in ' \t\r\n':
                j -= 1
            h = self.rpairs.get(j, j) if skel[j] == ')' else self._word_start(j)
            return self._async_before(h), None
        op = self.rpairs.get(k, k)
        pre = skel[max(0, op - 80):op]
        fm = re.search(r'(?:(?<![\w$])async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)?\s*$', pre)
        if fm:
            return max(0, op - 80) + fm.start(), fm.group(1)
        nm = _TRAIL_WORD.search(pre.rstrip())
        return (max(0, op - 80) + nm.start(), None) if nm else (op, None)

    def _word_start(self, j):
        w = _TRAIL_WORD.search(self.skel[max(0, j - 60):j + 1])
        return max(0, j - 60) + w.start() if w else j

    def _async_before(self, h):
        pre = self.skel[max(0, h - 10):h]
        am = re.search(r'(?<![\w$])async\s*$', pre)
        return max(0, h - 10) + am.start() if am else h

    def around(self, r, lo):
        """the functions around position r that start after lo, innermost first: [(head, name, body_start, body_end)]"""
        out = []
        i = self._bisect.bisect_left(self.bopens, r) - 1
        o = self.bopens[i] if i >= 0 else None
        while o is not None and self.pairs[o] < r:
            o = self.bparent.get(o)
        while o is not None and o > lo:
            if self.func_body(o):
                h, nm = self._head(o)
                if h > lo:
                    out.append((h, nm, o, self.pairs[o]))
            o = self.bparent.get(o)
        # arrows with a bare expression for a body: `() => realInput(…)`
        for m in re.finditer(r'=>', self.skel[lo:r]):
            p = lo + m.start()
            body = p + 2
            while body < r and self.skel[body] in ' \t\r\n':
                body += 1
            if self.skel[body:body + 1] == '{':
                continue
            end, _ = self._expr_end(body)
            if end > r:
                j = p - 1
                while j >= 0 and self.skel[j] in ' \t\r\n':
                    j -= 1
                h = self.rpairs.get(j, j) if self.skel[j] == ')' else self._word_start(j)
                h = self._async_before(h)
                if h > lo:
                    out.append((h, None, body, end))
        return sorted(set(out), reverse=True)

    def _awaits_param(self, ds, de, idx):
        """does the tests.js function defined at [ds, de) await (or return) a call of its parameter number idx?"""
        pm = re.compile(r'\(([^()]*)\)').search(self.skel, ds, min(de, ds + 400))
        if not pm:
            return False
        params = [x.strip().split('=')[0].strip() for x in pm.group(1).split(',')]
        if idx >= len(params) or not re.fullmatch(r'[A-Za-z_$][\w$]*', params[idx] or '-'):
            return False
        P = re.escape(params[idx])
        return bool(re.search(r'(?<![\w$])(?:await|return)\s+(?:await\s+)?' + P + r'\s*\(', self.skel[pm.end():de]))

    def waited(self, h, nm, lo, hi, memo):
        """'' when the function starting at h (declared as nm, if it is) is one the code in [lo, hi) waits for — else why not"""
        skel = self.skel
        pre = re.sub(r'(?<![\w$])async\s*$', '', skel[max(0, h - 200):h].rstrip()).rstrip()
        if nm:
            uses = [m.start() for m in re.finditer(r'(?<![\w$.])' + re.escape(nm) + r'(?![\w$])', skel[lo:hi])]
            for u in uses:
                u += lo
                if u in self.declared:
                    continue
                if not (re.match(r'\s*\(', skel[u + len(nm):u + len(nm) + 3]) and self.awaited_at(u)):
                    return 'the function %s, declared in the pin, is used other than as an awaited call (tests.js line %d)' % (nm, self.text.count('\n', 0, u) + 1)
            return ''
        dm = re.search(r'(?<![\w$.])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=$', pre)
        if dm:
            return self.waited(h, dm.group(1), lo, hi, memo)
        if pre[-1:] in ('(', ','):
            k, depth = len(pre) - 1, 0
            base = max(0, h - 200)
            # the call this function is an argument of: its '(' and the callee before it
            j = h - 1
            while j > lo:
                ch = skel[j]
                if ch in ')]}':
                    depth += 1
                elif ch in '([{':
                    if depth == 0:
                        break
                    depth -= 1
                j -= 1
            if skel[j] != '(':
                return 'a function that sends input sits in an array or an object, not in a call the pin waits for'
            cm = re.search(r'([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*$', skel[max(0, j - 200):j])
            if not cm:
                return 'a function that sends input is passed to something that is not a named call'
            callee = re.sub(r'\s+', '', cm.group(1))
            cs = max(0, j - 200) + cm.start()
            last = callee.split('.')[-1]
            if callee == 'test':
                return ''                        # the runner awaits a test's own function
            if last in self._DEFER or callee.startswith('new'):
                return 'a function that sends input is handed to %s, which runs it later' % callee
            if not self.awaited_at(cs):
                return 'the call %s(…) that runs a function sending input is not awaited' % callee
            if '.' in callee:
                return 'a function that sends input is handed to the method %s, which this cannot read' % callee
            idx = 0
            k = j + 1
            while k < h:
                c2 = self._top_comma(k, h)
                if c2 is None:
                    break
                idx, k = idx + 1, c2 + 1
            for d in self.resolve(callee, cs):
                if d[1] is not None and self._awaits_param(d[0], d[1], idx):
                    return ''
            return 'a function that sends input is handed to %s, which this cannot see awaiting it' % callee
        return 'a function that sends input is stored (%s…), not awaited where it is made' % ' '.join(pre[-24:].split())

    def deferred(self, s, e, memo):
        """why some real input reached from [s, e) may be sent outside the time it seems to be sent in — '' when none"""
        # 1. every pin in the span: each input inside it awaited, through functions the pin waits for
        for p, q, w in self.pins(s, e):
            for r, raw in self.sites(p + 1, q, memo):
                ln = self.text.count('\n', 0, r) + 1
                if raw:
                    return 'a raw window.__fmWantInput inside atPhoneWidth (tests.js line %d)' % ln
                if not self.awaited_at(r):
                    return 'a real input inside atPhoneWidth is not awaited where it is sent (tests.js line %d)' % ln
                for h, nm, b0, b1 in self.around(r, p):
                    if h <= p + 1 + len(self.skel[p + 1:q]) - len(self.skel[p + 1:q].lstrip()):
                        continue                 # the pin's own function
                    why = self.waited(h, nm, p, q, memo)
                    if why:
                        return why + ' (tests.js line %d)' % ln
        # 2. outside the pins, a sender must wait for its own input: awaited where it is sent, or a raw send that waits for
        #    the driver's answer (window.__fmInputDone) in the same function
        for r, raw in self.sites(s, e, memo):
            ln = self.text.count('\n', 0, r) + 1
            fns = self.around(r, s)
            if raw:
                b0, b1 = (fns[0][2], fns[0][3]) if fns else (s, e)
                if '__fmInputDone' not in self.skel[b0:b1]:
                    return 'a raw window.__fmWantInput that does not wait for the driver (tests.js line %d)' % ln
                continue
            if not self.awaited_at(r):
                return 'a real input is sent without being awaited (tests.js line %d)' % ln
            for h, nm, b0, b1 in fns:
                pre = re.sub(r'(?<![\w$])async\s*$', '', self.skel[max(0, h - 200):h].rstrip()).rstrip()
                if nm or pre.endswith(('=', ':')):
                    break                        # a function of its own: its callers are read where they call it
                why = self.waited(h, nm, s, e, memo)
                if why:
                    return why + ' (tests.js line %d)' % ln
        return ''

    # ---- the frame's own handle, and what is done with it (29 Nov review, P6 / P7 / P11) ------------------------------------
    def frame_handles(self):
        """(a regex for the frame element — frameElement, or a name tests.js gives it — and the names that hold a saved
        style.left / style.top of it): computed once"""
        if getattr(self, '_fh', None):
            return self._fh
        aliases, saved = set(), set()
        for pos, (i0, i1, nm) in self.inits.items():
            if re.match(r'\s*(?:window\s*\.\s*)?frameElement\b', self.skel[i0:i1]):
                aliases.add(nm)
        H = r'(?:(?:window\s*\.\s*)?frameElement' + ''.join('|' + re.escape(x) for x in sorted(aliases)) + r')'
        for pos, (i0, i1, nm) in self.inits.items():
            if re.fullmatch(r'\s*' + H + r'\s*\.\s*style\s*\.\s*(?:left|top)\s*', self.skel[i0:i1]):
                saved.add(nm)
        self._fh = (H, saved)
        return self._fh

    def frame_moved(self, a, b):
        """the first place in [a, b) that moves or restyles the frame other than parking it at 0 (onScreen924) or putting a
        saved place back: (position, what) or None"""
        H, saved = self.frame_handles()
        rx = re.compile(r'(?<![\w$.])' + H + r'\s*\.\s*(?:style\s*\.\s*(left|top|right|bottom|cssText|transform|translate|rotate|'
                        r'scale|zoom|margin\w*|position|inset\w*)\s*\+?=(?!=)|style\s*=(?!=)|style\s*\.\s*setProperty\s*\(|'
                        r'setAttribute\s*\(\s*[\'"]style|(parentNode|parentElement|offsetParent|getRootNode|closest)\b)'
                        r'|Object\s*\.\s*assign\s*\(\s*' + H + r'\s*\.\s*style\b')
        for m in rx.finditer(self.noc, a, b):
            prop = m.group(1)
            if prop in ('left', 'top'):
                end, _ = self._expr_end(m.end())
                rhs = self.noc[m.end():end].strip()
                if re.fullmatch(r"(['\"])(?:0(?:px)?)?\1|0", rhs) or rhs in saved:
                    continue                     # parked at 0 (onScreen924), its style cleared, or a saved place put back
            return m.start(), ' '.join(m.group(0).split())
        return None

    def far_touch(self, a, b):
        """a touch step in [a, b) whose literal x is past a 390 px frame (or negative): (position, x) or None"""
        for m in re.finditer(r'''(?<![\w$])t\s*:\s*(['"])touch\w*\1''', self.noc[a:b]):
            p = a + m.start()
            i = self._bisect.bisect_left(self.bopens, p) - 1
            o = self.bopens[i] if i >= 0 else None
            while o is not None and self.pairs[o] < p:
                o = self.bparent.get(o)
            if o is None:
                continue
            for xm in re.finditer(r'(?<![\w$.])x\s*:\s*(-?\d+(?:\.\d+)?)(?![\w.$])', self.noc[o:self.pairs[o]]):
                v = float(xm.group(1))
                if v >= 390 or v < 0:
                    return o + xm.start(), v
        return None

    def bare_runner(self, a, b):
        """the global top / parent used as a value in [a, b) (held in a name, passed, compared…) — not a tests.js name of its
        own, not an object key, not only its address: (position, text) or None"""
        for m in re.finditer(r'(?<![\w$.])(top|parent)(?![\w$])', self.skel[a:b]):
            r = a + m.start()
            if self.resolve(m.group(1), r):
                continue                         # a tests.js name that shadows the global
            after = self.skel[r + len(m.group(1)):r + len(m.group(1)) + 40]
            before = self.skel[max(0, r - 6):r].rstrip()
            if re.match(r'\s*:', after) and before[-1:] in ('{', ','):
                continue                         # an object key
            if re.match(r'\s*\.\s*(?:location|__fm\w*)\b', after):
                continue                         # its address, or a __fm channel
            return r, self.noc[r:r + 40].split('\n')[0]
        return None

    def unindexed_call(self, a, b):
        """a call in [a, b) to a name tests.js assigns somewhere but never declares (a global it writes): (position, name) or
        None. A parameter is not one — calling it runs what the caller passed, which is read where it is passed."""
        for m in self._ID.finditer(self.skel, a, b):
            nm = m.group(0)
            if nm in self.assigned and re.match(r'\s*\(', self.skel[m.end():m.end() + 3]) and not self.resolve(nm, m.start()) \
                    and not self._param_of(nm, m.start()):
                return m.start(), nm
        return None

    def _params_text(self, o):
        """the parameter list of the function whose body is the brace at o"""
        skel = self.skel
        k = o - 1
        while k >= 0 and skel[k] in ' \t\r\n':
            k -= 1
        if skel[k - 1:k + 1] == '=>':
            j = k - 2
            while j >= 0 and skel[j] in ' \t\r\n':
                j -= 1
            if skel[j] == ')':
                op = self.rpairs.get(j)
                return skel[op + 1:j] if op is not None else ''
            return skel[self._word_start(j):j + 1]
        if skel[k] == ')':
            op = self.rpairs.get(k)
            return skel[op + 1:k] if op is not None else ''
        return ''

    def _param_of(self, nm, r):
        """is nm a parameter of a function around position r?"""
        rx = re.compile(r'(?<![\w$])' + re.escape(nm) + r'(?![\w$])')
        i = self._bisect.bisect_left(self.bopens, r) - 1
        o = self.bopens[i] if i >= 0 else None
        while o is not None and self.pairs[o] < r:
            o = self.bparent.get(o)
        while o is not None:
            if self.func_body(o) and rx.search(self._params_text(o)):
                return True
            o = self.bparent.get(o)
        lo = max(0, r - 2000)
        for m in re.finditer(r'=>', self.skel[lo:r]):         # an arrow with an expression body: `fn => fn()`
            p = lo + m.start()
            j = p - 1
            while j >= 0 and self.skel[j] in ' \t\r\n':
                j -= 1
            params = self.skel[self.rpairs.get(j, j) + 1:j] if self.skel[j] == ')' else self.skel[self._word_start(j):j + 1]
            if rx.search(params) and self._expr_end(p + 2)[0] > r:
                return True
        return False

# ---- the signals: what can tell the two passes apart ------------------------------------------------------------------------
# The runner page around the frame is the ONE thing --width changes (tests/run.html: the frame is 900 x 760 at every width,
# and the app reads no screen, outer window or top page). So a test depends on the pass's width when it reads that page or the
# screen, or makes the frame wider than the 380 pass's runner window can hold. Read in the test's code and in every tests.js
# definition it reaches; comments are not code.
RUNNER = [
    ('reads the runner page around the frame (its size is the one thing --width changes)',
     re.compile(r'(?<![\w$])(?:window\s*\.\s*)?(?:top|parent)\s*\.\s*(?:innerWidth|innerHeight|outerWidth|outerHeight|'
                r'visualViewport|matchMedia|screen|document|devicePixelRatio|scroll[XY]|page[XY]Offset|frames|getComputedStyle)\b')),
    ('holds the runner window itself (window.top / window.parent, not only its address or a __fm channel)',
     re.compile(r'\bwindow\s*\.\s*(?:top|parent)\b(?!\s*\.\s*(?:location|__fm\w*)\b)(?!\s*\|\|\s*window\s*\)\s*\.\s*location\b)')),
    ('reads the runner page through a computed name (window[…], top[…])',
     re.compile(r'(?<![\w$.])(?:top|parent)\s*\[|(?<![\w$.])(?:window|self|globalThis)\s*\[(?!\s*[\'"`]__fm)')),
    ('reaches the runner window through self / globalThis', re.compile(r'(?<![\w$.])(?:self|globalThis)\s*\.\s*(?:top|parent)\b')),
    ("reads a document's view or an element's owner document (the runner page is one step away)",
     re.compile(r'\b(?:ownerDocument|defaultView)\b')),
    ('asks a device media query (the screen, not the frame)', re.compile(r'device-(?:width|height|aspect-ratio)')),
    ('reads the screen', re.compile(r'(?<![\w$.])(?:window\s*\.\s*)?screen\s*\.\s*(?:width|height|avail\w*|orientation)\b')),
    ("reads the window's outer size", re.compile(r'\b(?:outerWidth|outerHeight)\b')),
    ('widens the frame past the 380 pass window (atWideWidth)', re.compile(r'\batWideWidth\b')),
    ('asks for the phone page (?phone=, touch_base), a device of its own', re.compile(r'[?&]phone=|\btouch_base\b')),
]
_FRAME = re.compile(r'\bframeElement\b')
_SIZE = re.compile(r'\bstyle\s*\.\s*(?:width|height|minWidth|maxWidth|minHeight|maxHeight)\b|setProperty\(\s*[\'"](?:min-|max-)?(?:width|height)[\'"]')
# atPhoneWidth narrows the frame to 390 px (or the width it is given). The 380 pass's runner window is 500 px wide (headless
# Chrome makes no window narrower — tests/_cdp.py, and tests.js's su1 note, measured), the 1280 pass's 1280: a frame of PIN_MAX or
# less is inside both across its whole width. Its HEIGHT is not changed: the same note measured the 380 window 657 px tall at
# --height 800, i.e. 143 px under --height, which at the suite's 900 leaves the 760 px frame's last ~3 px below it. A touch in
# those 3 px would land at 1280 and miss at 380 — a harness reach, not the app (924 and rf690Scrubber already refuse any target
# below 740 as out of reach). Said here so it is not forgotten; no finger test is known to touch there.
PIN_MAX = 480
# THE WORDS THE FIRST DRAFT OF THE RULE USED (the PM's brief: title or body says 380 / phone / PC / desktop / wide / narrow).
# Kept to report, never to decide: read as a decision they make all 114 of v18.60's finger tests width-dependent — the notes
# say "measured at 1280 and 380" and "like his phone" — and a word changes nothing the app or the runner does.
WORDS = re.compile(r'(?i)(?<![A-Za-z0-9])(?:380|phones?|pcs?|desktops?|wide(?:r|st|ns?|ned|ning)?|narrow\w*|mobiles?)(?![A-Za-z0-9])')
# THE HAND MARK (the classifier-miss backstop, ship.sh's audit round): a test whose own text carries this is width-dependent,
# whatever the classifier would say — the way to close a miss the audit round finds while the classifier is being fixed.
MARK = 'FINGER-WIDTH: needs 380'


def classify_one(src, title):
    """('free' | 'width' | 'unknown', why) for the test called `title` in the Source `src`"""
    if not src.ok:
        return 'unknown', 'tests/tests.js does not lex (an unterminated comment or template literal)'
    s, e, why = src.block(title)
    if s is None:
        return 'unknown', why
    if MARK in src.text[s:e]:
        return 'width', 'marked by hand (%s) — it runs its own 380 round whatever the classifier says' % MARK
    reached, complete = src.reach(s, e)
    if not complete:
        return 'unknown', 'it reaches more than %d tests.js definitions — too many to read with confidence' % (len(reached) - 1)
    spans = [('its own code', s, e)]
    for nm, ds, de in reached:
        if de is None:
            return 'unknown', 'it reaches %s, whose definition in tests.js could not be delimited' % nm
        spans.append(('%s (a tests.js helper it reaches)' % nm, ds, de))
    ln = lambda p: src.text.count('\n', 0, p) + 1
    frame = size = None
    for where, a, b in spans:
        for label, rx in RUNNER:
            m = rx.search(src.noc, a, b)
            if m:
                return 'width', '%s %s: %s (tests.js line %d)' % (where, label, m.group(0), ln(m.start()))
        hit = src.bare_runner(a, b)
        if hit:
            return 'width', '%s holds the runner window (the global top / parent as a value): %s (tests.js line %d)' % (where, hit[1].strip(), ln(hit[0]))
        if where.startswith(('atPhoneWidth ', 'atWideWidth ')):
            continue                             # the pin itself sizes the frame: that is what makes the rest comparable
        for p, q, w in src.pins(a, b):
            if w is None or w > PIN_MAX:
                return 'width', '%s pins the frame to %s px — wider than the 380 pass window holds, or not a number this can read' % (where, w)
        hit = src.frame_moved(a, b)
        if hit:
            return 'width', '%s moves or restyles the frame itself: %s (tests.js line %d)' % (where, hit[1][:80], ln(hit[0]))
        hit = src.far_touch(a, b)
        if hit:
            return 'width', '%s sends a touch at x = %g, past a 390 px frame (tests.js line %d)' % (where, hit[1], ln(hit[0]))
        frame = frame or (_FRAME.search(src.noc, a, b) and where)
        size = size or (_SIZE.search(src.noc, a, b) and where)
    if frame and size:
        return 'width', 'it may size the frame itself (frameElement in %s, a style width / height in %s)' % (frame, size)
    for where, a, b in spans:
        hit = src.unindexed_call(a, b)
        if hit:
            return 'unknown', '%s calls %s, which tests.js assigns but never declares — what it runs cannot be read (tests.js line %d)' % (where, hit[1], ln(hit[0]))
    if src.sends_unpinned(s, e, {}):
        return 'width', ('a real finger or click lands while the frame is its ambient 900 px — wider than the 380 pass window '
                         '(500 px), so where it lands depends on the pass')
    memo = {}
    for where, a, b in spans:
        why = src.deferred(a, b, memo)
        if why:
            return 'unknown', '%s: %s — it may land after the frame is back to 900 px' % (where, why)
    return 'free', ('every real input it sends is inside atPhoneWidth (a frame of at most %d px, inside both passes\' windows) '
                    'and waited for there, and nothing it reaches reads the runner page or the screen (%d tests.js helpers read)'
                    % (PIN_MAX, len(spans) - 1))


def classify(text, titles):
    src = Source(text)
    return {t: classify_one(src, t) for t in titles}


# ---- the tree stamp ------------------------------------------------------------------------------------------------------
def _skip(rel):
    # the notes (his record may land during a ship — ship.sh's own tree hash leaves them out too), the design folder, the
    # tools/ bookkeeping dotfiles a ship writes as it goes (.suite-seconds, .spotcheck.log) and .claude/
    return rel.endswith('.md') or rel.startswith(('tools/design/', 'tools/.', '.claude/'))


def tree_stamp(root):
    """A hash of every file git sees in `root` (tracked and untracked, not ignored) but the notes, by path and content — what
    a finger test can read. None when git cannot list the tree (no stamp → it covers nothing)."""
    r = subprocess.run(['git', '-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], capture_output=True)
    if r.returncode != 0:
        return None
    h = hashlib.sha256()
    for rel in sorted(set(x for x in r.stdout.decode('utf-8', 'replace').split('\0') if x)):
        if _skip(rel):
            continue
        h.update(rel.encode() + b'\0')
        try:
            with open(os.path.join(root, rel), 'rb') as f:
                h.update(hashlib.sha256(f.read()).hexdigest().encode())
        except OSError:
            h.update(b'missing')
        h.update(b'\n')
    return h.hexdigest()[:24]


# ---- the rule ------------------------------------------------------------------------------------------------------------
def covering_pass(prev, width, stamp):
    """(names it can cover, '') or (set(), why it covers nothing): `prev` is a finger pass's JSON (tests/_touch_pass.py --out)"""
    if not isinstance(prev, dict):
        return set(), 'there is no 1280 finger pass to lean on'
    if prev.get('width') != 1280:
        return set(), 'the pass it names ran at %s px, not 1280' % prev.get('width')
    if width == 1280:
        return set(), 'this IS the 1280 round'
    if prev.get('mode', 'alone') != 'alone':
        return set(), 'the 1280 pass ran in order (a validation), not each test alone'
    for k in ('pass', 'red', 'notRun'):
        if not isinstance(prev.get(k), list):
            return set(), 'the 1280 pass has no %r list — it did not finish' % k
    if prev['red']:
        return set(), 'the 1280 finger pass was RED (%d red) — a red pass covers nothing' % len(prev['red'])
    if prev.get('total') != len(prev['pass']) + len(prev['red']) + len(prev['notRun']):
        return set(), 'the 1280 pass does not add up (total %s) — it did not finish' % prev.get('total')
    if not stamp:
        return set(), 'this round has no tree stamp (git could not list its tree, or the server is not serving it)'
    if not prev.get('tree'):
        return set(), 'the 1280 pass carries no tree stamp (an older runner, or its tree moved while it ran)'
    if prev['tree'] != stamp:
        return set(), 'the 1280 pass ran on another tree (%s, this one is %s)' % (prev['tree'], stamp)
    return set(x.get('name') for x in prev['pass'] if isinstance(x, dict)), ''


def covers(finger, classes, prev, width, stamp):
    """Split the finger tests this round would run: (covered [(name, why)], to_run [names], why nothing is covered or '')."""
    names, why = covering_pass(prev, width, stamp)
    covered, run = [], []
    for n in finger:
        cls, cwhy = classes.get(n, ('unknown', 'not classified'))
        if names and cls == 'free' and n in names:
            covered.append((n, 'passed alone at 1280 on this tree; ' + cwhy))
        else:
            run.append(n)
    return covered, run, why


# ---- the self-test -------------------------------------------------------------------------------------------------------
FIXTURE = r"""(function () {
  'use strict';
  var T = [];
  function test(name, opts, fn) { T.push(name); }
  async function atPhoneWidth(fn, w) { var fe = window.frameElement; fe.style.width = (w || 390) + 'px'; if (!matchMedia('(max-width: 700px)').matches) throw new Error('no ' + window.innerWidth); return fn(); }
  async function atWideWidth(fn, w) { var fe = window.frameElement; fe.style.width = (w || 1100) + 'px'; return fn(); }
  async function onScreen(fn) { const fe = window.frameElement; fe.style.left = '0px'; try { return await fn(); } finally { fe.style.left = ''; } }
  async function realInput(steps, what) {
    /* the notes about every finger say phone and PC and 380 — words change nothing the runner does */
    if (steps.some(s => /^touch/.test(String(s.t)))) needsTouch();
    window.__fmWantInput = { seq: 1, steps: steps };
    while (window.__fmInputDone !== 1) await new Promise(r => setTimeout(r, 40));
  }
  function needsTouch() { notRunHere('needs real touch emulation (a finger with the phone\'s media state)'); }
  function notRunHere(r) { throw new Error('NOT RUN HERE: ' + r); }
  function reach() { return Math.min(window.innerWidth, (window.top && window.top.innerWidth) || 0) - 8; }
  function tapPinned(x) { return atPhoneWidth(async () => realInput([{ t: 'touchStart', x: x, y: 1 }, { t: 'touchEnd' }], 'a pinned tap')); }
  var QS = new URLSearchParams((window.top || window).location.search);
  const H = { tap: function (x, y) { return realInput([{ t: 'touchStart', x: x, y: y }, { t: 'touchEnd' }], 'a tap'); } };
  const tpl = `a ${ "}" } template with a ${ `nested ${ 1 + 1 } one` } and a /slash/`;
  const re1 = /[)}\]'"`]+/g, half = 4 / 2;

  test('A a finger test pinned to a phone width', { item: '1' }, async function () {
    await atPhoneWidth(async function () {
      await onScreen(async function () {
        await realInput([{ t: 'touchStart', x: 10, y: 10 }, { t: 'touchEnd' }], 'a tap');
        if (!/sel[)(]ected/.test(String(FM.sel))) throw new Error('nothing selected');
      });
    });
  });

  test('B a finger at the ambient 900 px frame', { item: '2' }, async function () {
    await onScreen(async function () { await realInput([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });

  test('C pinned, but a helper reads the runner window', { item: '3' }, async function () {
    await atPhoneWidth(async function () { const x = reach(); await realInput([{ t: 'touchStart', x: x, y: 5 }], 'x'); });
  });

  test('D a finger tap on the PC layout', { item: '4' }, async function () {
    await atWideWidth(async function () { await realInput([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });

  test('E pinned, and every note says phone, PC and 380', { item: '5' }, async function () {
    // measured at 380 and 1280 on the phone and the PC, narrow and wide — the words decide nothing
    await atPhoneWidth(async function () { await realInput([{ t: 'touchStart', x: 5, y: 5 }], 'the phone tap at 380'); });
  });

  test('F pinned with nothing in the pin, then a tap outside it', { item: '6' }, async function () {
    await atPhoneWidth(async () => 1);
    await H.tap(5, 5);
  });

  test('G pinned, through an object of helpers, past a template and a regex', { item: '7' }, async function () {
    await atPhoneWidth(async () => { await H.tap(5, 5); });
    const s = tpl + String(re1) + half + QS.get('x');
  });

  test('H declared twice', async function () { await tapPinned(1); });
  test('H declared twice', async function () { await tapPinned(2); });

  test('I sizes the frame itself', async function () {
    const fe = window.frameElement, w0 = fe.style.width;
    fe.style.width = '500px';
    try { await tapPinned(1); } finally { fe.style.width = w0; }
  });

  test('J pinned wider than the 380 pass window', async function () {
    await atPhoneWidth(async function () { await H.tap(1, 1); }, 600);
  });

  test('K pinned to a width this cannot read', async function () {
    const w = 360;
    await atPhoneWidth(async function () { await H.tap(1, 1); }, w);
  });

  test('L pinned, and reads the runner window inside the pin', async function () {
    await atPhoneWidth(async function () { if (window.top.innerWidth < 600) return; await H.tap(1, 1); });
  });

  test('M a helper that pins and taps inside', async function () {
    await tapPinned(3);
  });

  test('N pinned, a local reach shadows the helper that reads the runner', async function () {
    function reach() { return 5; }
    await atPhoneWidth(async function () { await H.tap(reach(), 1); });
  });
})();
"""

# THE REVIEWER'S CASES (29 Nov, a read-only review of da9e5d30 + ddb4c88a: P1-P21, tools in ~/fm-builder/tmp/rv-q4f-*), each with
# the sender waiting for the driver as the real one does, the deferred ones at x 5 so the deferred rule is what catches them,
# and a control beside every rule that must stay free.
FIXTURE_RV = r"""(function () {
  'use strict';
  function test(name, opts, fn) {}
  async function atPhoneWidth(fn, w) { var fe = window.frameElement; fe.style.width = (w || 390) + 'px'; return await fn(); }
  async function realInput924(steps, what) { window.__fmWantInput = { seq: 1, steps: steps }; while (window.__fmInputDone !== 1) await new Promise(r => setTimeout(r, 40)); }
  async function onScreen924(fn) { const fe = window.frameElement, l0 = fe.style.left, t0 = fe.style.top; fe.style.left = '0px'; fe.style.top = '0px'; try { return await fn(); } finally { fe.style.left = l0; fe.style.top = t0; } }
  const sleep = ms => new Promise(r => setTimeout(r, ms)), tapAt = (x, y) => realInput924([{ t: 'touchStart', x: x, y: y }], 'tap');
  const kit = {};
  kit.tap = async function (x, y) { await realInput924([{ t: 'touchStart', x: x, y: y }], 'kit tap'); };
  const look = {};
  look.wide = function () { return window.top.innerWidth; };
  const T = { w: 0 };
  function setW() { T.w = top.innerWidth; }
  function edge() { return [{ t: 'touchMove', x: top.innerWidth - 5, y: 5 }]; }
  function steps5() { return [{ t: 'touchMove', x: 5, y: 5 }]; }
  function tapNow() { return realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); }
  function helperP(cb) { cb = cb || function () {}; return cb(); }
  g1 = function () { return realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); };

  test('Q0 control: pinned, awaited, the frame parked at 0 and put back', async function () {
    await atPhoneWidth(async function () { await onScreen924(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); }); });
  });
  test('P1 a second declarator sends, outside the pin', async function () {
    await atPhoneWidth(async function () { await sleep(1); });
    await tapAt(5, 5);
  });
  test('P1c control: the same second declarator, inside the pin', async function () {
    await atPhoneWidth(async function () { await tapAt(5, 5); });
  });
  test('P2 a member assigned later sends, outside the pin', async function () {
    await atPhoneWidth(async function () { await sleep(1); });
    await kit.tap(5, 5);
  });
  test('P2c control: the same member, inside the pin', async function () {
    await atPhoneWidth(async function () { await kit.tap(5, 5); });
  });
  test('P2b a member assigned later reads the runner', async function () {
    await atPhoneWidth(async function () { if (look.wide() < 600) return; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P3 a closure made in the pin, called after it', async function () {
    let f;
    await atPhoneWidth(async function () { f = () => realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
    await f();
  });
  test('P3c control: a closure made in the pin and awaited there', async function () {
    await atPhoneWidth(async function () { const f = () => realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); await f(); });
  });
  test('P4 a timer started in the pin fires after it', async function () {
    await atPhoneWidth(async function () { setTimeout(() => realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'), 500); });
    await sleep(1000);
  });
  test('P4c control: a callback handed to a helper that awaits it', async function () {
    await atPhoneWidth(async function () { await helperP(async () => { await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); }); });
  });
  test('P5 window["top"]', async function () {
    await atPhoneWidth(async function () { if (window['top'].innerWidth < 600) return; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P6 the frame moved right inside the pin', async function () {
    const fe = window.frameElement;
    await atPhoneWidth(async function () { fe.style.left = '300px'; await realInput924([{ t: 'touchStart', x: 300, y: 5 }], 'x'); fe.style.left = '0px'; });
  });
  test('P7 the frame resized through cssText', async function () {
    const fe = window.frameElement;
    fe.style.cssText += ';width:1100px';
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P8 a touch past a 390 px frame', async function () {
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }, { t: 'touchMove', x: 900, y: 5 }, { t: 'touchEnd' }], 'x'); });
  });
  test('P8c control: a touch at x 380 is inside it', async function () {
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }, { t: 'touchMove', x: 380, y: 5 }, { t: 'touchEnd' }], 'x'); });
  });
  test('P9 the frame owner document', async function () {
    await atPhoneWidth(async function () { const w = window.frameElement.ownerDocument.defaultView.innerWidth; if (w < 600) return; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P10 a device-width media query', async function () {
    await atPhoneWidth(async function () { if (matchMedia('(max-device-width: 600px)').matches) return; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P11 the frame moved down', async function () {
    const fe = window.frameElement;
    await atPhoneWidth(async function () { fe.style.top = '200px'; await realInput924([{ t: 'touchStart', x: 5, y: 700 }], 'x'); fe.style.top = '0px'; });
  });
  test('P11b the frame moved by where something is (the 690 storage trick)', async function () {
    const fe = window.frameElement, r0 = document.body.getBoundingClientRect();
    await atPhoneWidth(async function () { fe.style.left = Math.round(180 - r0.left) + 'px'; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P12 top held in a variable', async function () {
    const W = top;
    await atPhoneWidth(async function () { if (W.innerWidth < 600) return; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P12c control: a local named top', async function () {
    const top = 5;
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: top, y: 5 }], 'x'); });
  });
  test('P13 a runner read through an object a function nobody names here writes', async function () {
    await atPhoneWidth(async function () { if (T.w < 600) return; await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
  });
  test('P14 a promise from inside the pin awaited after it', async function () {
    let p;
    await atPhoneWidth(async function () { await sleep(1); p = sleep(300).then(() => realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x')); });
    await p;
  });
  test('P19 a spread of a helper that reads the runner', async function () {
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }, ...edge()], 'x'); });
  });
  test('P19c control: a spread of a helper that reads nothing', async function () {
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }, ...steps5()], 'x'); });
  });
  test('P21 a sender reached only through a spread, outside the pin', async function () {
    await atPhoneWidth(async function () { await realInput924([{ t: 'touchStart', x: 5, y: 5 }], 'x'); });
    const ps = [...tapNow()];
  });
  test('P23 a call to a global tests.js writes but never declares', async function () {
    await atPhoneWidth(async function () { await g1(); });
  });
})();
"""
WANT_RV = {
    'Q0 control: pinned, awaited, the frame parked at 0 and put back': 'free',
    'P1 a second declarator sends, outside the pin': 'width',
    'P1c control: the same second declarator, inside the pin': 'free',
    'P2 a member assigned later sends, outside the pin': 'width',
    'P2c control: the same member, inside the pin': 'free',
    'P2b a member assigned later reads the runner': 'width',
    'P3 a closure made in the pin, called after it': 'unknown',
    'P3c control: a closure made in the pin and awaited there': 'free',
    'P4 a timer started in the pin fires after it': 'unknown',
    'P4c control: a callback handed to a helper that awaits it': 'free',
    'P5 window["top"]': 'width',
    'P6 the frame moved right inside the pin': 'width',
    'P7 the frame resized through cssText': 'width',
    'P8 a touch past a 390 px frame': 'width',
    'P8c control: a touch at x 380 is inside it': 'free',
    'P9 the frame owner document': 'width',
    'P10 a device-width media query': 'width',
    'P11 the frame moved down': 'width',
    'P11b the frame moved by where something is (the 690 storage trick)': 'width',
    'P12 top held in a variable': 'width',
    'P12c control: a local named top': 'free',
    'P13 a runner read through an object a function nobody names here writes': 'width',
    'P14 a promise from inside the pin awaited after it': 'unknown',
    'P19 a spread of a helper that reads the runner': 'width',
    'P19c control: a spread of a helper that reads nothing': 'free',
    'P21 a sender reached only through a spread, outside the pin': 'width',
    'P23 a call to a global tests.js writes but never declares': 'unknown',
}


def round_kind(path, every=4):
    """THE CLASSIFIER-MISS BACKSTOP'S COUNTER (29 Nov review, item 8): ('audit' | 'cover', n) for the next 380 finger round,
    the count kept in `path` (.claude/ship/, never a tools/ dotfile). Every `every`-th round is an AUDIT: it runs every finger
    test in full and refuses, by name, any the classifier called width-free that is red there. A counter that cannot be read
    makes this round an audit (a broken count must never skip one)."""
    try:
        with open(path, encoding='utf-8') as f:
            n = int(f.read().strip()) + 1
        bad = n < 1
    except (OSError, ValueError):
        n, bad = every, True
    if bad:
        n = every
    tmp = path + '.tmp'
    try:
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write('%d\n' % n)
        os.replace(tmp, path)
    except OSError:
        return 'audit', n                        # a count that cannot be kept cannot promise the next audit: audit now
    return ('audit' if n % every == 0 else 'cover'), n


def selftest():
    bad = []
    src = Source(FIXTURE)
    if not src.ok:
        print('  ❌ the fixture does not lex')
        return 1
    rv = Source(FIXTURE_RV)
    if not rv.ok:
        bad.append("the reviewer's fixture does not lex")
    else:
        for t, w in WANT_RV.items():
            got_t = classify_one(rv, t)
            if got_t[0] != w:
                bad.append('%r: %s (%s), expected %s' % (t, got_t[0], got_t[1], w))
        # the deferred cases must be caught by the DEFERRED rule (not by some other one that happens to fire)
        for t in ('P3 a closure made in the pin, called after it', 'P4 a timer started in the pin fires after it',
                  'P14 a promise from inside the pin awaited after it'):
            why = classify_one(rv, t)[1]
            if 'after the frame is back to 900 px' not in why:
                bad.append('%r was not read as input sent later: %s' % (t, why))
    # the counter: rounds 1-3 cover, 4 audits, 5-7 cover, 8 audits; garbage or a missing file audits now
    import tempfile
    cd = tempfile.mkdtemp(prefix='fm-fw-count-')
    try:
        cp = os.path.join(cd, 'finger-rounds.count')
        kinds = [round_kind(cp)[0] for _ in range(8)]
        if kinds != ['audit'] + ['cover'] * 3 + ['audit'] + ['cover'] * 3:
            bad.append('the audit counter from no file gave %r (want the first round, and every 4th after it, an audit)' % kinds)
        open(cp, 'w').write('0\n')
        kinds = [round_kind(cp)[0] for _ in range(8)]
        if kinds != ['cover'] * 3 + ['audit'] + ['cover'] * 3 + ['audit']:
            bad.append('the audit counter from 0 gave %r (want every 4th round an audit)' % kinds)
        open(cp, 'w').write('banana\n')
        if round_kind(cp)[0] != 'audit':
            bad.append('a counter that cannot be read did not make the round an audit')
        open(cp, 'w').write('-7\n')
        if round_kind(cp)[0] != 'audit':
            bad.append('a negative count did not make the round an audit')
        if round_kind(os.path.join(cd, 'no-such-dir', 'x.count'))[0] != 'audit':
            bad.append('a counter that cannot be written did not make the round an audit')
    finally:
        import shutil
        shutil.rmtree(cd, ignore_errors=True)
    want = {
        'A a finger test pinned to a phone width': 'free',
        'B a finger at the ambient 900 px frame': 'width',
        'C pinned, but a helper reads the runner window': 'width',
        'D a finger tap on the PC layout': 'width',
        'E pinned, and every note says phone, PC and 380': 'free',
        'F pinned with nothing in the pin, then a tap outside it': 'width',
        'G pinned, through an object of helpers, past a template and a regex': 'free',
        'H declared twice': 'unknown',
        'I sizes the frame itself': 'width',
        'J pinned wider than the 380 pass window': 'width',
        'K pinned to a width this cannot read': 'width',
        'L pinned, and reads the runner window inside the pin': 'width',
        'M a helper that pins and taps inside': 'free',
        'N pinned, a local reach shadows the helper that reads the runner': 'free',
        'Z a finger test tests.js does not declare': 'unknown',
    }
    got = {t: classify_one(src, t) for t in want}
    for t, w in want.items():
        if got[t][0] != w:
            bad.append('%r: %s (%s), expected %s' % (t, got[t][0], got[t][1], w))
    # CONTROLS — each 'free' above must be free for the reason the case is about, so the case could fail:
    #  · E's words would decide it under the brief's first draft (prove the fixture carries them where E is)
    e0 = FIXTURE.find("test('E pinned")
    if not WORDS.search(FIXTURE, e0, FIXTURE.find("test('F pinned")):
        bad.append('CONTROL: case E carries none of the words — it cannot show that words decide nothing')
    #  · N is free only because its local reach shadows the global one: without the local it must read the runner
    n_free = FIXTURE.replace("    function reach() { return 5; }\n", "")
    if n_free == FIXTURE:
        bad.append('CONTROL: removing N\'s local reach changed nothing in the fixture')
    elif classify(n_free, ['N pinned, a local reach shadows the helper that reads the runner'])['N pinned, a local reach shadows the helper that reads the runner'][0] != 'width':
        bad.append('CONTROL: without its local reach, N still read as free — the shadowing case proves nothing')
    #  · A is free only because its finger is inside the pin: the same tap outside it is width
    a_out = FIXTURE.replace("    await atPhoneWidth(async function () {\n      await onScreen(", "    await (async function () {\n      await onScreen(")
    if a_out == FIXTURE:
        bad.append('CONTROL: un-pinning A changed nothing in the fixture')
    elif classify(a_out, ['A a finger test pinned to a phone width'])['A a finger test pinned to a phone width'][0] != 'width':
        bad.append('CONTROL: A with its tap outside atPhoneWidth still read as free')
    # the lexer: brackets inside a template, a nested template, a string and a regex are not code
    s, e, why = src.block('G pinned, through an object of helpers, past a template and a regex')
    if s is None:
        bad.append('the lexer lost the block after a template with "}" in it: %s' % why)
    # an unterminated template does not lex → every test is unknown
    broken = FIXTURE.replace("const re1 = /[)}\\]'\"`]+/g, half = 4 / 2;", "const re1 = `unterminated;")
    if broken == FIXTURE:
        bad.append('CONTROL: the unterminated-template case changed nothing in the fixture')
    elif classify(broken, ['A a finger test pinned to a phone width'])['A a finger test pinned to a phone width'][0] != 'unknown':
        bad.append('tests.js that does not lex must make every test unknown')
    # a mis-bracketed test (its own end not on a line at its indent starting with "}") is unknown
    squashed = FIXTURE.replace("throw new Error('nothing selected');\n      });\n    });\n  });",
                               "throw new Error('nothing selected');\n      });\n    }); });")
    if squashed == FIXTURE:
        bad.append('CONTROL: the squashed-end case changed nothing in the fixture')
    elif classify(squashed, ['A a finger test pinned to a phone width'])['A a finger test pinned to a phone width'][0] != 'unknown':
        bad.append('a test whose end is not where its indent says must be unknown')

    # THE RULE: covers()
    A, B, Z = 'A a finger test pinned to a phone width', 'B a finger at the ambient 900 px frame', 'Z a finger test tests.js does not declare'
    classes = {A: got[A], B: got[B], Z: got[Z]}
    green = {'width': 1280, 'mode': 'alone', 'tree': 'T1', 'total': 3, 'pass': [{'name': A}, {'name': B}, {'name': Z}], 'red': [], 'notRun': []}
    cov, run, why = covers([A, B, Z], classes, green, 380, 'T1')
    if [c[0] for c in cov] != [A] or run != [B, Z]:
        bad.append('a green 1280 pass on this tree: covered %r, ran %r (want A covered; B width and Z unknown run)' % ([c[0] for c in cov], run))
    red = dict(green, red=[{'name': 'Q', 'why': 'x'}], total=4)
    cov, run, why = covers([A, B], classes, red, 380, 'T1')
    if cov or run != [A, B] or 'RED' not in why:
        bad.append('a RED 1280 pass covered %r (%s)' % (cov, why))
    cov, run, why = covers([A, B], classes, None, 380, 'T1')
    if cov or run != [A, B]:
        bad.append('a missing 1280 pass covered %r' % cov)
    cov, run, why = covers([A, B], classes, green, 380, 'T2')
    if cov or 'another tree' not in why:
        bad.append('a 1280 pass on another tree covered %r (%s)' % (cov, why))
    cov, run, why = covers([A], classes, dict(green, tree=None), 380, None)
    if cov:
        bad.append('a pass with no stamp, on a tree with none, covered %r' % cov)
    cov, run, why = covers([A], classes, dict(green, tree=None), 380, 'T1')
    if cov:
        bad.append('a 1280 pass whose tree moved while it ran (no stamp) covered %r' % cov)
    only_b = dict(green)
    only_b['pass'], only_b['total'] = [{'name': B}], 1
    cov, run, why = covers([A], classes, only_b, 380, 'T1')
    if cov or run != [A]:
        bad.append('a 1280 pass that did not pass A by name covered it')
    cov, run, why = covers([A], classes, dict(green, width=380), 380, 'T1')
    if cov:
        bad.append('a 380 pass covered a 380 round')
    cov, run, why = covers([A], classes, green, 1280, 'T1')
    if cov:
        bad.append('the 1280 round covered itself')
    cov, run, why = covers([A], classes, dict(green, total=9), 380, 'T1')
    if cov:
        bad.append('a 1280 pass that does not add up (did not finish) covered %r' % cov)
    cov, run, why = covers([A], classes, dict(green, mode='in-order'), 380, 'T1')
    if cov:
        bad.append('an in-order (validation) 1280 pass covered %r' % cov)
    cov, run, why = covers([A], {A: ('unknown', 'x')}, green, 380, 'T1')
    if cov:
        bad.append('an UNDECIDABLE test was covered')

    # the stamp: a git tree, its hash moves with a file, not with a note
    import tempfile
    d = tempfile.mkdtemp(prefix='fm-fw-')
    try:
        def g(*a):
            return subprocess.run(['git', '-C', d] + list(a), capture_output=True, text=True)
        g('init', '-q')
        os.makedirs(os.path.join(d, 'js'))
        os.makedirs(os.path.join(d, 'tools'))
        open(os.path.join(d, 'js', 'a.js'), 'w').write('1')
        open(os.path.join(d, 'NOTES.md'), 'w').write('a')
        open(os.path.join(d, 'tools', '.suite-seconds'), 'w').write('1')
        s1 = tree_stamp(d)
        open(os.path.join(d, 'NOTES.md'), 'w').write('b')
        open(os.path.join(d, 'tools', '.suite-seconds'), 'w').write('2')
        s2 = tree_stamp(d)
        open(os.path.join(d, 'js', 'a.js'), 'w').write('2')
        s3 = tree_stamp(d)
        open(os.path.join(d, 'js', 'b.js'), 'w').write('new')
        s4 = tree_stamp(d)
        if not s1 or s1 != s2:
            bad.append('a note or a ship bookkeeping file moved the stamp (%s → %s)' % (s1, s2))
        if s3 == s2 or s4 == s3:
            bad.append('an app edit or a new app file did not move the stamp')
        if tree_stamp(os.path.join(d, 'no-such-dir')) is not None:
            bad.append('a folder git cannot list got a stamp')
    finally:
        import shutil
        shutil.rmtree(d, ignore_errors=True)
    print('\n'.join('  ❌ ' + b for b in bad) if bad else
          '  ✅ _fingerwidth: a finger test is width-free only when all its input is inside atPhoneWidth, waited for there, and nothing '
          'it reaches reads the runner page or moves the frame (helpers, every declarator and assignment followed, shadowing honoured, '
          'words decide nothing; the review\'s P1-P23 and their controls); undecidable stays 380; a green 1280 pass on this tree covers '
          'only width-free tests it passed; red, missing, other-tree, moved, unstamped or in-order cover nothing; every 4th round audits')
    return 1 if bad else 0


def _finger_names(path):
    """the finger tests a driver JSON lists as NOT RUN, or a finger pass JSON's every name"""
    raw = open(path, encoding='utf-8').read()
    i = raw.find('{')
    d = json.loads(raw[i:]) if i >= 0 else {}
    if isinstance(d.get('notRun'), list) and 'width' not in d:
        return [x['name'] for x in d['notRun'] if str(x.get('reason', '')).startswith('needs real touch emulation')]
    return [x['name'] for k in ('pass', 'red', 'notRun') for x in (d.get(k) or [])]


def main(argv):
    if argv[:1] == ['self-test']:
        return selftest()
    if argv[:1] == ['round-kind'] and len(argv) == 2:
        kind, n = round_kind(argv[1])
        print('%s %d' % (kind, n))
        return 0
    if argv[:1] == ['stamp']:
        s = tree_stamp(argv[1] if len(argv) > 1 else '.')
        print(s or 'NONE')
        return 0 if s else 1
    if argv[:1] == ['classify']:
        a = argv[1:]
        tj = a[a.index('--tests') + 1] if '--tests' in a else 'tests/tests.js'
        text = open(tj, encoding='utf-8').read()
        if '--from' in a:
            names = _finger_names(a[a.index('--from') + 1])
        else:
            names = [l.rstrip('\n') for l in sys.stdin if l.strip()]
        src = Source(text)
        counts, worded = {}, 0
        for n in names:
            cls, why = classify_one(src, n)
            counts[cls] = counts.get(cls, 0) + 1
            s, e, _ = src.block(n) if src.ok else (None, None, '')
            worded += bool(WORDS.search(n) or (s is not None and WORDS.search(src.text, s, e)))
            print('%s\t%s\t%s' % (cls, n, why))
        print('# %d finger test(s): %s (the words-only first draft would have marked %d of them width)' % (
            len(names), ', '.join('%d %s' % (counts.get(k, 0), k) for k in ('free', 'width', 'unknown')), worded))
        return 0
    print(__doc__.split('\n\n')[1])
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
