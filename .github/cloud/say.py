#!/usr/bin/env python3
"""say.py <width> <part> <of> <exit code> <seconds to get ready> <seconds of the slice>: out.json and alone.json as notes of the run (at most ten, each under 3,500 signs), which GitHub's public pages show to anybody.
   `known` = a red that known.txt has a reason for; `pace` = how long each stretch of twenty tests took, for the next cut (part.sh lets the runner keep the time of every test, not only of the eight slowest)."""
import io, json, os, re, sys
W, K, N, RC, READY, SECS = sys.argv[1:7]; H = os.path.dirname(os.path.abspath(__file__)) + '/'
def rd(p):
    try: return json.load(io.open(p, encoding='utf-8'))
    except (OSError, ValueError): return {}
def red(d): return [r['name'] for r in d.get('ran') or [] if not r['ok'] and not r['notRun'] and not r['pending']]
def note(kind, title, text): print('::%s title=%s::%s' % (kind, title, text.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')))
KNOWN = [l.split('\t')[0] for l in io.open(H + 'known.txt', encoding='utf-8').read().split('\n') if l.strip()] if os.path.exists(H + 'known.txt') else []
d, a = rd('out.json'), rd('alone.json'); ran = d.get('ran') or []; R = red(d); still = set(red(a)); why = {}; ms = {t: m for m, t in d.get('slowest') or []}
for f in d.get('failures') or []:
    for t in R:
        if f.startswith('FAIL' + t): why[t] = f[len(t) + 4:].strip(' —\n')[:260]
m = re.search(r'(\d+) of (\d+)\)', d.get('summary', ''))
note('notice' if d.get('ran') is not None else 'error', 'slice %s %s' % (W, K), json.dumps({'width': int(W), 'part': int(K), 'of': int(N), 'exit': int(RC), 'ready': int(READY), 'secs': int(SECS), 'here': int(m.group(1)) if m else None, 'all': int(m.group(2)) if m else None,
     'ran': len(ran), 'ok': sum(r['ok'] for r in ran), 'notRun': len(d.get('notRun') or []), 'red': len(R), 'new': sum(not any(t.startswith(k) for k in KNOWN) for t in R), 'redAlone': len(still), 'browser': d.get('browser'), 'font': (d.get('fontParity') or {}).get('resolved'), 'error': str(d.get('error', ''))[:300],
     'slowest': [[m, t[:140]] for m, t in (d.get('slowest') or [])[:5]]}, ensure_ascii=False)[:3400])
pace = [[ran[i]['name'].split('\n')[0][:70], round(sum(ms.get(r['name'], 0) for r in ran[i:i + 20]) / 1000)] for i in range(0, len(ran), 20)]
while len(json.dumps(pace, ensure_ascii=False)) > 3300: pace = [[pace[i][0], pace[i][1] + (pace[i + 1][1] if i + 1 < len(pace) else 0)] for i in range(0, len(pace), 2)]
if pace: note('notice', 'pace %s %s' % (W, K), json.dumps(pace, ensure_ascii=False))
L = [json.dumps({'t': t[:170], 'alone': t in still, 'known': any(t.startswith(k) for k in KNOWN), 'why': why.get(t, '')[:230]}, ensure_ascii=False) for t in R]; i = 0; k = 0
while i < len(L) and k < 7:
    s = ''
    while i < len(L) and len(s) + len(L[i]) < 3300: s += L[i] + '\n'; i += 1
    note('warning', 'reds %s %s' % (W, K), s.strip()); k += 1
if i < len(L): print('not told: %d more' % (len(L) - i))