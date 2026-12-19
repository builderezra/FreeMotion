#!/usr/bin/env python3
"""The titles of the tests that only read the app's text (#1230), one a line: tools/ship.sh runs them in its gates phase.

Test 497 reads tests.js, index.html and the scripts as text and answers the same at any width. On 4 Nov it refused v18.19 at
the end of the desktop pass, 61 minutes in, over a name that could have been declared before launching. A test counts as one of
these when its code fetches a file and touches neither the app (FM.) nor the page (document., getComputedStyle) more than once.
The list is worked out from tests/tests.js each time, so a new one joins by itself and a renamed one cannot go stale. It only
decides what ship.sh asks EARLY: every one of them still runs in both passes. Exit 1 when 497 is not on it: then this reader no
longer understands tests.js, and an empty list would read as a green one.

    python3 tools/_texttests.py [tests/tests.js]
"""
import re, sys


def titles(src):
    at = [m.start() for m in re.finditer(r"^  test\('", src, re.M)] + [len(src)]
    out = []
    for a, b in zip(at, at[1:]):
        body = src[a:b]
        m = re.match(r"  test\('((?:[^'\\]|\\.)*)'", body)
        if not m:
            continue
        code = body[m.end():]
        end = re.search(r"^  \}\);?\s*$", code, re.M)
        code = re.sub(r"//[^\n]*|/\*.*?\*/", '', code[:end.start()] if end else code, flags=re.S)
        if 'fetch(' not in code:
            continue
        if len(re.findall(r"\bFM\.", code)) > 1 or len(re.findall(r"\bdocument\.|getComputedStyle", code)) > 1:
            continue
        out.append(re.sub(r"\\(.)", r"\1", m.group(1)))
    return out


if __name__ == '__main__':
    got = titles(open(sys.argv[1] if len(sys.argv) > 1 else 'tests/tests.js', encoding='utf-8').read())
    if not any(t.startswith('497') for t in got):
        sys.stderr.write('_texttests: test 497 is not among the %d it found, so it no longer reads tests/tests.js as it should\n' % len(got))
        sys.exit(1)
    print('\n'.join(got))
