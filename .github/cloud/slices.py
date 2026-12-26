#!/usr/bin/env python3
"""slices.py <tests.js> <of> <part>: the runner's address for one slice of the suite, in the suite's own order (?after=…&upto=…: tests.js cuts there).
   slices.py --reds <out.json>: the address that asks a run's reds again, alone (nothing if there are none, or more than sixty).
   slices.py <tests.js> <of>: every slice's borders, how many of the titles written out in full lie in it and how long it should take.
   The cuts are made by TIME where pace.json lies beside this file (what each stretch of the suite took in the last run, read.py writes it), by number without it.
   A border is a title that is written out in full and stands in no other one: the runner looks for the FIRST test whose name holds the text. Tests made in loops lie between two borders and go along."""
import io, json, os, re, sys, urllib.parse
BASE = 'http://localhost:8777/tests/run.html?'; PACE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pace.json')
def said(s): return re.sub(r"\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)", lambda m: chr(int(m.group(1)[1:], 16)) if m.group(1)[0] in 'ux' and len(m.group(1)) > 1 else {'n': '\n', 't': '\t'}.get(m.group(1), m.group(1)), s)
def titles(p): return [said(m.group(1)) for m in re.finditer(r"^\s{0,6}test\('((?:[^'\\]|\\.)*)'\s*,", io.open(p, encoding='utf-8').read(), re.M)]
def cost(L):   # seconds for every title: pace.json is [[how a title begins, seconds from it to the next of them], …] in the suite's order
    if not os.path.exists(PACE): return [1.0] * len(L)
    at = []; i = 0
    for t, s in json.load(io.open(PACE, encoding='utf-8')):
        k = next((j for j in range(i, len(L)) if L[j].startswith(t)), None)
        if k is None:
            if at: at[-1][1] += s   # that test is gone: its stretch goes to the one before
            continue
        at.append([k, s]); i = k + 1
    if not at: return [1.0] * len(L)
    at[0][0] = 0; W = [0.0] * len(L)
    for n, (k, s) in enumerate(at):
        e = at[n + 1][0] if n + 1 < len(at) else len(L)
        for j in range(k, e): W[j] = s / (e - k)
    return W
def borders(p, n):
    L = titles(p); W = cost(L); out = []; whole = '\n'.join(L); total = sum(W); run = 0.0; i = 0
    for k in range(1, n):
        while i < len(L) - 1 and run < total * k / n: run += W[i]; i += 1
        while len(L[i]) < 25 or '\n' in L[i] or whole.count(L[i]) != 1: run += W[i]; i += 1
        out.append((i, L[i]))
    return L, out, W
def main():
    if sys.argv[1] == '--reds':
        try: d = json.load(io.open(sys.argv[2], encoding='utf-8'))
        except ValueError: return
        R = [r['name'] for r in d.get('ran') or [] if not r['ok'] and not r['notRun'] and not r['pending']]
        if 0 < len(R) <= 60: print(BASE + 'only=' + urllib.parse.quote('\n'.join(R)))
        return
    p, n = sys.argv[1], int(sys.argv[2]); L, B, W = borders(p, n)
    if len(sys.argv) < 4:
        at = [0] + [i for i, _ in B] + [len(L) - 1]
        for k in range(n): print('%2d  %4d titles  %5.1f min  up to: %s' % (k + 1, at[k + 1] - at[k], sum(W[at[k]:at[k + 1]]) / 60, L[at[k + 1]][:100]))
        return
    k = int(sys.argv[3]); q = []
    if k > 1: q.append('after=' + urllib.parse.quote(B[k - 2][1]))
    if k < n: q.append('upto=' + urllib.parse.quote(B[k - 1][1]))
    print(BASE + '&'.join(q))
main()