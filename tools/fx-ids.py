#!/usr/bin/env python3
"""tools/fx-ids.py: the effects a commit's own source registers (#1338, for tools/rollback.sh's warning before its question).

  python3 tools/fx-ids.py <ref>                          one line per effect FM.EFFECTS holds at <ref>: its id, a tab, its label
  python3 tools/fx-ids.py --missing <target> [<base>]    the same lines for each effect <base> (default HEAD) has and <target> lacks

WHY. An older build drops every effect whose type its registry does not know when it opens a project (js/storage.js
sanitizeEffects), and the project is then saved without it, so rolling forward again does not bring it back. The registry is
FM.EFFECTS (js/compositor.js; js/fx-registry.js derives from it), so the ids are read from each commit's OWN files with
`git show <ref>:<file>`, never from a list kept by hand.

HOW. Every js/ file at <ref> that names EFFECTS is read with a small JavaScript scanner (strings, comments, template literals
and regular expressions skipped), and every row that reaches the list is taken: the elements of `FM.EFFECTS = [ … ]`, the
arguments of `FM.EFFECTS.push(…)` / `.unshift(…)` (an object, `...ROWS`, or the parameter of a `ROWS.forEach(r => …)` around
it, ROWS being one `const ROWS = [ … ]` that nothing else changes), and each row's own top-level `type: '…'` and `label: '…'`.
Anything else that changes the list, or a row whose type is not a plain string, is not guessed at: exit 2 with the reason on
stderr, so the caller can say it could not check rather than print a wrong list. Exit 0: the lines were printed."""
import re, subprocess, sys


class Unreadable(Exception):
    pass


def git(*args):
    r = subprocess.run(['git'] + list(args), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        why = r.stderr.decode('utf-8', 'replace').strip().splitlines()
        raise Unreadable('git ' + ' '.join(args[:3]) + ': ' + (why[-1] if why else 'exit ' + str(r.returncode)))
    return r.stdout.decode('utf-8', 'replace')


# ── the scanner ────────────────────────────────────────────────────────────────────────────────────────────────────────
SIMPLE = re.compile(r'[A-Za-z_$\u0080-￿][\w$\u0080-￿]*|\d[\w.]*|\.\d\w*|\.\.\.|===|!==|>>>=|\*\*=|<<=|>>=|>>>|=>|==|!=|<=|>=|&&=|\|\|=|\?\?=|&&|\|\||\?\?|\?\.|\+\+|--|<<|>>|\*\*|[-+*%&|^]=|[{}()\[\];,.<>+\-*%&|^!~?:=@#]')
EXPR_KW = {'return', 'typeof', 'case', 'do', 'else', 'in', 'instanceof', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'of'}
ESC = {'n': '\n', 't': '\t', 'r': '\r', 'b': '\b', 'f': '\f', 'v': '\v', '0': '\0'}


def unquote(s):
    out, i = [], 1
    while i < len(s) - 1:
        c = s[i]
        if c == '\\':
            d = s[i + 1]
            if d == 'u' and s[i + 2] == '{':
                j = s.index('}', i)
                out.append(chr(int(s[i + 3:j], 16)))
                i = j + 1
                continue
            if d == 'u':
                out.append(chr(int(s[i + 2:i + 6], 16)))
                i += 6
                continue
            if d == 'x':
                out.append(chr(int(s[i + 2:i + 4], 16)))
                i += 4
                continue
            if d == '\n':
                i += 2
                continue
            out.append(ESC.get(d, d))
            i += 2
            continue
        out.append(c)
        i += 1
    return ''.join(out)


def lex(src, i=0, in_template=False):
    """tokens of src from i: ('id' | 'num' | 'str' | 'tmpl' | 're' | 'p', text) — str's text is its value. In a template's ${ },
    stops at the } that closes it and returns (tokens, index after it)."""
    T, n, depth = [], len(src), 0
    while i < n:
        c = src[i]
        if c.isspace() or c == '﻿':
            i += 1
            continue
        if src.startswith('//', i):
            j = src.find('\n', i)
            i = n if j < 0 else j
            continue
        if src.startswith('/*', i):
            j = src.find('*/', i + 2)
            if j < 0:
                raise Unreadable('a comment that never ends')
            i = j + 2
            continue
        if c in '\'"':
            j = i + 1
            while j < n and src[j] != c:
                if src[j] == '\\':
                    j += 1
                elif src[j] == '\n':
                    raise Unreadable('a string that runs past its line')
                j += 1
            if j >= n:
                raise Unreadable('a string that never ends')
            T.append(('str', unquote(src[i:j + 1])))
            i = j + 1
            continue
        if c == '`':
            j, parts = i + 1, False
            while True:
                if j >= n:
                    raise Unreadable('a template literal that never ends')
                if src[j] == '\\':
                    j += 2
                    continue
                if src[j] == '`':
                    j += 1
                    break
                if src.startswith('${', j):
                    _, j = lex(src, j + 2, True)
                    parts = True
                    continue
                j += 1
            T.append(('tmpl', None if parts else src[i + 1:j - 1]))
            i = j
            continue
        if c == '/':
            prev = T[-1] if T else None
            regex = prev is None or (prev[0] == 'p' and prev[1] not in (')', ']', '}', '++', '--')) or (prev[0] == 'id' and prev[1] in EXPR_KW)
            if regex:
                j, cls = i + 1, False
                while True:
                    if j >= n or src[j] == '\n':
                        raise Unreadable('a regular expression that never ends')
                    ch = src[j]
                    if ch == '\\':
                        j += 2
                        continue
                    if ch == '[':
                        cls = True
                    elif ch == ']':
                        cls = False
                    elif ch == '/' and not cls:
                        break
                    j += 1
                j += 1
                while j < n and (src[j].isalnum() or src[j] in '_$'):
                    j += 1
                T.append(('re', src[i:j]))
                i = j
                continue
            if src.startswith('/=', i):
                T.append(('p', '/='))
                i += 2
            else:
                T.append(('p', '/'))
                i += 1
            continue
        m = SIMPLE.match(src, i)
        if not m:
            raise Unreadable('a character the scanner does not know (%r)' % c)
        t = m.group(0)
        if in_template and t == '{':
            depth += 1
        elif in_template and t == '}':
            if depth == 0:
                return T, m.end()
            depth -= 1
        kind = 'id' if (t[0].isalpha() or t[0] in '_$' or ord(t[0]) > 127) else ('num' if t[0].isdigit() or (t[0] == '.' and len(t) > 1 and t[1].isdigit()) else 'p')
        T.append((kind, t))
        i = m.end()
    if in_template:
        raise Unreadable('a template literal whose ${ never closes')
    return T, i


# ── the rows ───────────────────────────────────────────────────────────────────────────────────────────────────────────
OPEN, CLOSE = {'(': ')', '[': ']', '{': '}'}, {')', ']', '}'}
CHANGES = {'splice', 'pop', 'shift', 'fill', 'copyWithin'}


def close_of(T, i):
    d = 0
    for j in range(i, len(T)):
        k, t = T[j]
        if k == 'p' and t in OPEN:
            d += 1
        elif k == 'p' and t in CLOSE:
            d -= 1
            if d == 0:
                return j
    raise Unreadable('brackets that never close')


def items(T, i, j):
    """the comma-separated items between the opener at i and its closer at j, as (start, end) token ranges"""
    out, s, d = [], i + 1, 0
    for k in range(i + 1, j):
        kind, t = T[k]
        if kind == 'p' and t in OPEN:
            d += 1
        elif kind == 'p' and t in CLOSE:
            d -= 1
        elif kind == 'p' and t == ',' and d == 0:
            out.append((s, k))
            s = k + 1
    out.append((s, j))
    return [r for r in out if r[0] < r[1]]


def prop(T, a, b, name):
    """the plain string a top-level `name:` of the object in T[a..b) holds, None when it has none, Unreadable when it is not one"""
    d = 0
    for k in range(a + 1, b - 1):
        kind, t = T[k]
        if kind == 'p' and t in OPEN:
            d += 1
        elif kind == 'p' and t in CLOSE:
            d -= 1
        elif d == 0 and kind in ('id', 'str') and t == name and T[k + 1] == ('p', ':') and (T[k - 1] == ('p', '{') or T[k - 1] == ('p', ',')):
            if T[k + 2][0] == 'str' and T[k + 3] in (('p', ','), ('p', '}')):
                return T[k + 2][1]
            if T[k + 2][0] == 'tmpl' and T[k + 2][1] is not None and T[k + 3] in (('p', ','), ('p', '}')):
                return T[k + 2][1]
            raise Unreadable('a row whose %s is not a plain string' % name)
    return None


class Reader:
    def __init__(self, T, where):
        self.T, self.where, self.rows, self.at = T, where, [], {}
        for k, (kind, t) in enumerate(T):
            if kind == 'id':
                self.at.setdefault(t, []).append(k)

    def array_named(self, name):
        T, hits = self.T, []
        for k in self.at.get(name, []):
            if 0 < k < len(T) - 3 and T[k - 1] != ('p', '.'):
                if T[k + 1] == ('p', '=') and T[k - 1] in (('id', 'const'), ('id', 'let'), ('id', 'var')) and T[k + 2] == ('p', '['):
                    hits.append(k + 2)
                elif (T[k + 1] == ('p', '=') or (T[k + 1] == ('p', '.') and T[k + 2][1] in CHANGES | {'push', 'unshift'})
                      or (T[k + 1] == ('p', '.') and T[k + 2][1] == 'length' and T[k + 3][1] in ('=', '-=', '+='))):
                    raise Unreadable('%s: %s is changed after it is made' % (self.where, name))
        if len(hits) != 1:
            raise Unreadable('%s: %d lists called %s' % (self.where, len(hits), name))
        return hits[0]

    def rows_of_array(self, i):
        for a, b in items(self.T, i, close_of(self.T, i)):
            self.row(a, b)

    def row(self, a, b):
        T = self.T
        if T[a] == ('p', '{') and close_of(T, a) == b - 1:
            t = prop(T, a, b, 'type')
            if t is None:
                raise Unreadable('%s: a row with no type' % self.where)
            self.rows.append((t, prop(T, a, b, 'label') or t))
        elif T[a] == ('p', '...') and b - a == 2 and T[a + 1][0] == 'id':
            self.rows_of_array(self.array_named(T[a + 1][1]))
        else:
            raise Unreadable('%s: a row that is not an object (%s)' % (self.where, ' '.join(str(x[1]) for x in T[a:min(b, a + 4)])))

    def pushed(self, k, i):
        """the arguments of FM.EFFECTS.push( at i, the FM of it at k"""
        T = self.T
        for a, b in items(T, i, close_of(T, i)):
            if b - a == 1 and T[a][0] == 'id':
                self.rows_of_array(self.array_named(self.loop_over(k, T[a][1])))
            else:
                self.row(a, b)

    def loop_over(self, k, param):
        """the list whose forEach hands `param` to the push at k"""
        T = self.T
        for j in range(k - 1, max(1, k - 60), -1):
            if T[j] == ('id', 'forEach') and T[j - 1] == ('p', '.') and T[j - 2][0] == 'id' and T[j + 1] == ('p', '('):
                if ((T[j + 2] == ('id', param) and T[j + 3] == ('p', '=>'))
                        or (T[j + 2] == ('p', '(') and T[j + 3] == ('id', param) and T[j + 4] in (('p', ')'), ('p', ',')))
                        or (T[j + 2] == ('id', 'function') and T[j + 3] == ('p', '(') and T[j + 4] == ('id', param))):
                    if close_of(T, j + 1) > k:
                        return T[j - 2][1]
        raise Unreadable('%s: FM.EFFECTS.push(%s) outside a forEach over a list' % (self.where, param))

    def made(self):
        T = self.T
        return any(k + 4 < len(T) and T[k + 1] == ('p', '.') and T[k + 2] == ('id', 'EFFECTS') and T[k + 3] == ('p', '=') for k in self.at.get('FM', []))

    def read(self):
        T = self.T
        for k in self.at.get('FM', []):
            if not (k + 5 < len(T) and T[k + 1] == ('p', '.') and T[k + 2] == ('id', 'EFFECTS')):
                continue
            nx = T[k + 3]
            if nx == ('p', '='):
                if T[k + 4] != ('p', '['):
                    raise Unreadable('%s: FM.EFFECTS is set to something that is not a list' % self.where)
                self.rows_of_array(k + 4)
            elif nx == ('p', '.') and k + 5 < len(T):
                m = T[k + 4][1]
                if m in ('push', 'unshift') and T[k + 5] == ('p', '('):
                    self.pushed(k, k + 5)
                elif m in CHANGES or (m == 'length' and T[k + 5][1] in ('=', '-=', '+=')):
                    raise Unreadable('%s: FM.EFFECTS.%s changes the list in a way this does not read' % (self.where, m))
            elif nx == ('p', '['):
                j = close_of(T, k + 3)
                if j + 1 < len(T) and T[j + 1][0] == 'p' and T[j + 1][1].endswith('=') and T[j + 1][1] not in ('==', '===', '!=', '!==', '<=', '>=', '=>'):
                    raise Unreadable('%s: FM.EFFECTS[…] is assigned' % self.where)
        return self.rows


def effects(ref):
    """[(id, label)] in the order FM.EFFECTS gets them at ref"""
    if subprocess.run(['git', 'rev-parse', '--verify', '-q', ref + '^{commit}'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0:
        raise Unreadable('no commit called %s' % ref)
    r = subprocess.run(['git', 'grep', '-l', '-F', 'EFFECTS', ref, '--', 'js'], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode not in (0, 1):
        raise Unreadable('git grep at %s: %s' % (ref, r.stderr.decode('utf-8', 'replace').strip()[-140:]))
    files = [ln.split(':', 1)[1] for ln in r.stdout.decode('utf-8', 'replace').splitlines() if ':' in ln and ln.endswith('.js')]
    rows, seen, any_list = [], set(), False
    for f in files:
        src = git('show', ref + ':' + f)
        if 'FM.EFFECTS' not in src.replace(' ', ''):
            continue
        T, _ = lex(src)
        R = Reader(T, f)
        got = R.read()
        any_list = any_list or R.made()
        for t, label in got:
            if t not in seen:
                seen.add(t)
                rows.append((t, label))
    if not any_list or not rows:
        raise Unreadable('no js/ file at %s makes FM.EFFECTS' % ref)
    return rows


def main(argv):
    try:
        if len(argv) >= 2 and argv[0] == '--missing':
            have = set(t for t, _ in effects(argv[1]))
            out = [r for r in effects(argv[2] if len(argv) > 2 else 'HEAD') if r[0] not in have]
        elif len(argv) == 1 and not argv[0].startswith('-'):
            out = effects(argv[0])
        else:
            print('\n\n'.join(__doc__.split('\n\n')[:2]), file=sys.stderr)
            return 2
    except Unreadable as e:
        print('fx-ids: ' + str(e), file=sys.stderr)
        return 2
    for t, label in out:
        print(t + '\t' + ' '.join(label.split()))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
