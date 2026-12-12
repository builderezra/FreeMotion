#!/usr/bin/env python3
"""tools/fx-pics-stamp.py — EACH EFFECT PICTURE FILE IS FETCHED UNDER ITS OWN KEY (#1253 clause 5).

    python3 tools/fx-pics-stamp.py              write each file's key into fx-pics/manifest.json, and the manifest's into index.html
    python3 tools/fx-pics-stamp.py --check      refuse (exit 1) while a key is not its own file's, here or in the last commit
    python3 tools/fx-pics-stamp.py --live [URL] [--expect vX] [--wait S]
                                                after a ship: once the site shows this build (it waits), every key against
                                                the bytes the site serves (report only)
    python3 tools/fx-pics-stamp.py --self-test  this tool against a made-up fx-pics/ in a temporary folder (exit 1 if wrong)

WHY. js/fx-thumbs.js loads the drawn effect pictures the first time an effects menu opens: fx-pics/manifest.json, then
fx-pics/kit.js and every tile file the manifest lists. Each file used to be fetched with the build label as its ?v=, so every
release made the phone download all ~1.6 MB of them again, changed or not (and sw.js dropped every copy an older build had
fetched). Now kit.js and each tile file are fetched under THEIR OWN key: the first ten hex of the sha256 of their bytes, which
this writes into the manifest's "v". A release that redraws one picture changes one key, so the phone fetches that one file,
and sw.js keeps every copy whose key this release's manifest still gives. The manifest is fetched under its own key too (round 3,
11 Dec), which this writes into index.html, <meta name="fm-pics" content="fx-pics/manifest.json?v=KEY">: under the build it was
one address for a whole release, so a stale copy of it (from a CDN, or another window's release) pinned the old keys until the
next one. sw.js stores a keyed copy only when its bytes hash to its key, the manifest's included. The manifest's KEY is the same
first ten hex written as a thirteen-digit number (mdec): a number, like a buster's, so the release lock's bump mask
(tools/_fu_gate.py) takes a re-stamp of that line for a re-numbering whatever the hex starts with (--self-test asks it).
sw.js's clean-up, js/fx-thumbs.js and META below each read that one line; a suite test holds the three to the same key.

WHEN TO RUN IT. After copying a redrawn tile file into fx-pics/ (cp tools/design/effect-pictures/FILE fx-pics/), or adding one
to the manifest's "files". A key left stale is worse than none: the phone keeps answering that address from the copy it already
holds, which is the OLD picture. So the suite refuses it: the test '1253 · clause 5 · each effect picture file is fetched under
its own key' fails until this has been run, and --check says the same here. A key for a file the manifest no longer lists is
refused too (sw.js would keep a phone's copy under it for good), and a stamp drops it.

THE COMMITTED BYTES. The site serves what is committed. A line-ending or filter rule (.gitattributes, core.autocrlf) can commit
other bytes than this folder holds; no key here would match them, so sw.js would never store a picture and the phone would
fetch them all at every menu. So fx-pics/.gitattributes unsets every attribute git changes bytes by, for the whole folder, and
--check refuses while git check-attr says one is in effect for a picture file: a file changed since the last commit, which --check
cannot hash from git yet, is committed byte for byte too. --check also hashes each file as the last commit holds it, and refuses
one that git counts as unchanged but holds other bytes of. --live is the last word: what the site really serves, under each key,
once the site shows the build it is to check (tools that follow a ship call it; it decides nothing).
"""
import hashlib, json, os, re, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'fx-pics')
NAME = re.compile(r'^tiles-[a-z0-9-]+\.js$')   # the only names js/fx-thumbs.js loads from the manifest
HEX = re.compile(r'^[0-9a-f]{10}$')
DEC = re.compile(r'^\d{13}$')
META = re.compile(r'(<meta name="fm-pics" content="fx-pics/manifest\.json\?v=)([^"]*)(">)')
NAMED = re.compile(r'name\s*=\s*["\']?fm-pics', re.I)   # any line that names fm-pics as a meta's name, a decoy included
BUILD = re.compile(r'<meta name="fm-build" content="(v[0-9][0-9.]*)">')
ATTRS = ('text', 'filter', 'ident', 'working-tree-encoding')   # what git can change a file's bytes by; fx-pics/.gitattributes unsets them
RUN = 'python3 tools/fx-pics-stamp.py'
SITE = 'https://builderezra.github.io/FreeMotion/'


def sha10(data):
    return hashlib.sha256(data).hexdigest()[:10]


def key(path):
    """The address key of one file: the first ten hex of the sha256 of its bytes (the fonts' rule in sw.js)."""
    with open(path, 'rb') as f:
        return sha10(f.read())


def mdec(h):
    """The manifest's key as index.html keeps it: the ten hex `h` as a thirteen-digit number (sw.js's picKeyHolds reads it so)."""
    return '%013d' % int(h, 16)


def wanted(man, d):
    """kit.js and every file the manifest lists, in that order, each with its own key."""
    files = man.get('files')
    if not isinstance(files, list) or not files:
        raise SystemExit('fx-pics-stamp: fx-pics/manifest.json lists no files')
    odd = [str(f) for f in files if not isinstance(f, str) or not NAME.match(f)]
    if odd: raise SystemExit('fx-pics-stamp: the manifest lists names the app never loads: %s' % ', '.join(odd))
    names = ['kit.js'] + files
    gone = [n for n in names if not os.path.isfile(os.path.join(d, n))]
    if gone: raise SystemExit('fx-pics-stamp: not in fx-pics/: %s' % ', '.join(gone))
    return {n: key(os.path.join(d, n)) for n in names}


def text(man):
    return json.dumps(man, indent=1, ensure_ascii=False) + '\n'


def read_index(d):
    """index.html beside fx-pics/, as it is (its line endings kept), and the manifest key its meta fm-pics gives. Refused while the
    text names fm-pics on more than one line: sw.js reads the first line its pattern matches in the page's text, and the loader
    the first meta element, so a second line (a decoy in a comment or a script string above the real one) would have this stamp
    and sw.js read one key and the loader another."""
    path = os.path.join(os.path.dirname(os.path.abspath(d)), 'index.html')
    with open(path, encoding='utf-8', newline='') as f:
        html = f.read()
    named = [l.strip()[:90] for l in html.splitlines() if NAMED.search(l)]
    if len(named) > 1:
        raise SystemExit('fx-pics-stamp: index.html names fm-pics on %d lines (%s): sw.js and this stamp read the first, the loader the '
                         'first element, so keep the one meta line and take the others out' % (len(named), ' | '.join(named)))
    m = META.search(html)
    if not m: raise SystemExit('fx-pics-stamp: index.html has no <meta name="fm-pics" content="fx-pics/manifest.json?v=..."> line to keep the manifest\'s key in')
    return path, html, m.group(2)


class Git:
    """The last commit's bytes of a file, and what changed since, from git in `root` (the self-test hands in its own)."""
    def __init__(self, root):
        self.root = root

    def head(self, rel):
        r = subprocess.run(['git', 'show', 'HEAD:' + rel], cwd=self.root, capture_output=True)
        return r.stdout if r.returncode == 0 else None

    def dirty(self):
        r = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all', '--', 'fx-pics'], cwd=self.root, capture_output=True, text=True)
        if r.returncode != 0: return None
        return {l[3:].split(' -> ')[-1].strip().strip('"') for l in r.stdout.splitlines() if len(l) > 3}

    def attrs(self, rels):
        """{file: {attribute: value}} for ATTRS, as git check-attr gives them (set, unset, unspecified or a value), or None."""
        r = subprocess.run(['git', 'check-attr'] + list(ATTRS) + ['--'] + list(rels), cwd=self.root, capture_output=True, text=True)
        if r.returncode != 0: return None
        out = {}
        for l in r.stdout.splitlines():
            p = l.rsplit(': ', 2)
            if len(p) == 3: out.setdefault(p[0], {})[p[1]] = p[2]
        return out


def converts(git, names):
    """The picture files whose bytes git may change on the way into a commit (text not unset, or a filter, ident or encoding in
    effect): [] when none, None when git cannot say. fx-pics/.gitattributes unsets all four for the folder, so the commit, and so
    the site, holds each file byte for byte, a file changed since the last commit too (the one --check cannot hash from git)."""
    rels = ['fx-pics/' + n for n in names]
    a = git.attrs(rels)
    if a is None: return None
    bad = []
    for rel in rels:
        got = a.get(rel, {})
        if got.get('text') != 'unset' or any(got.get(x, 'unspecified') not in ('unset', 'unspecified') for x in ATTRS[1:]):
            bad.append('%s (%s)' % (rel[len('fx-pics/'):], ', '.join('%s %s' % (x, got.get(x, '?')) for x in ATTRS)))
    return bad


def committed(d, keys, git):
    """([refused], [not committed yet]): each file as the last commit holds it, hashed against its key. None: git cannot answer."""
    dirty = git.dirty()
    if dirty is None: return None
    refused, later = [], []
    for n, k in keys.items():
        rel = 'fx-pics/' + n
        head = git.head(rel)
        if head is None: later.append(n + ' (not committed yet)'); continue
        if sha10(head) == k: continue
        if rel in dirty: later.append(n + ' (changed since the last commit)'); continue
        refused.append('%s (the commit holds bytes that hash to %s, not its key %s)' % (n, sha10(head), k))
    return refused, later


def main(argv, d=DIR, git=None):
    path = os.path.join(d, 'manifest.json')
    raw = open(path, encoding='utf-8').read()
    man = json.loads(raw)
    want = wanted(man, d)
    ipath, html, mkey = read_index(d)
    have = man.get('v') if isinstance(man.get('v'), dict) else {}
    stale = [n for n in want if have.get(n) != want[n]]
    extra = [n for n in have if n not in want]
    if '--check' in argv:
        bad = 0
        if stale: print('❌ fx-pics/manifest.json gives %d file(s) a key that is not their own: %s' % (len(stale), ', '.join(stale))); bad = 1
        if extra: print('❌ fx-pics/manifest.json keys file(s) it does not list: %s' % ', '.join(extra)); bad = 1
        own = key(path)
        if mkey != mdec(own):
            print('❌ index.html gives fx-pics/manifest.json the key %s, but its bytes hash to %s (%s as index.html writes it): sw.js would never store it'
                  % (mkey or 'nothing', own, mdec(own))); bad = 1
        if bad:
            print('   The phone would keep the copy it holds under the old key (the old picture). Run:  %s' % RUN)
            return 1
        keys = dict(want); keys['manifest.json'] = own
        git = git or Git(os.path.dirname(os.path.abspath(d)))
        conv = converts(git, list(keys))
        if conv:
            print('❌ git may change the bytes of %d picture file(s) on the way into a commit, so the site would serve bytes no key matches: %s'
                  % (len(conv), ', '.join(conv[:3]) + (' …' if len(conv) > 3 else '')))
            print('   fx-pics/.gitattributes must hold the line:  * -text -filter -ident -working-tree-encoding')
            return 1
        res = committed(d, keys, git)
        if res is None:
            print('✓ fx-pics-stamp: all %d picture files and the manifest are keyed by their own bytes' % len(want))
            print('   ⚠️ git could not answer, so the bytes the last commit holds (the ones the site serves) were not checked')
            return 0
        refused, later = res
        if refused:
            print('❌ git counts %d picture file(s) as unchanged but holds other bytes of them, which the site serves and no key matches '
                  '(a line-ending or filter rule in .gitattributes or core.autocrlf): %s' % (len(refused), ', '.join(refused)))
            print('   sw.js would never store them, so the phone fetches them at every menu. Commit them byte for byte (git add --renormalize, or drop the rule).')
            return 1
        print('✓ fx-pics-stamp: all %d picture files and the manifest are keyed by their own bytes%s' % (len(want), (', and so is the last commit' if not later else '')))
        if later: print('   not checked against the commit yet, %d: %s. Run --check again after it.' % (len(later), ', '.join(later[:6]) + (' …' if len(later) > 6 else '')))
        return 0
    man['v'] = want
    out = text(man)
    if out != raw:
        with open(path, 'w', encoding='utf-8', newline='\n') as f: f.write(out)
    own = mdec(key(path))
    if own != mkey:
        with open(ipath, 'w', encoding='utf-8', newline='') as f: f.write(META.sub(lambda m: m.group(1) + own + m.group(3), html, count=1))
    print('fx-pics-stamp: %d files keyed, %s; the manifest key in index.html %s' % (
        len(want), ('%d key(s) written: %s' % (len(stale) + len(extra), ', '.join(stale + extra))) if out != raw else 'nothing changed',
        ('written: ' + own) if own != mkey else 'as it was'))
    return 0


def _get(url):
    import urllib.request
    req = urllib.request.Request(url, headers={'User-Agent': 'fx-pics-stamp', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def _opt(argv, name):
    """The value after `name` in argv, or None."""
    return argv[argv.index(name) + 1] if name in argv and argv.index(name) + 1 < len(argv) else None


def _local_build():
    """The build this folder's index.html says (its meta fm-build), or None."""
    try:
        with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as f:
            m = BUILD.search(f.read())
        return m.group(1) if m else None
    except OSError:
        return None


def live(argv, get=None, sleep=None, local=None):
    """--live [URL] [--expect vX] [--wait S]: each key the site gives against the bytes the site serves under it, after a ship. It
    first waits, up to S seconds (240 unless given), for the site to show the build it is to check (--expect, else this folder's
    index.html's meta fm-build), and fails when it never does: right after a push the site still serves the release before, and
    that one's keys would pass for this one's. Report only: it prints what it finds and exits 1 on a mismatch or a site that never
    showed the build, and nothing ships or stops on it."""
    get, sleep = get or _get, sleep or time.sleep
    base = next((a for a in argv if re.match(r'^https?://', a)), SITE)
    base = base if base.endswith('/') else base + '/'
    want = _opt(argv, '--expect') or (local or _local_build)()
    if not want:
        print('❌ fx-pics-stamp --live: no build to wait for (no --expect vX, and no meta fm-build in index.html here): nothing checked'); return 1
    try:
        wait = max(0, int(_opt(argv, '--wait') or 240))
    except ValueError:
        print('❌ fx-pics-stamp --live: --wait takes a number of seconds'); return 1
    waited = 0
    while True:
        try:
            html = get(base + 'index.html?cb=%d' % int(time.time() * 1000)).decode('utf-8', 'replace')
        except Exception as e:
            print('⚠️  fx-pics-stamp --live: could not fetch %sindex.html (%s)' % (base, str(e)[:120])); return 1
        b = BUILD.search(html)
        shown = b.group(1) if b else None
        if shown == want: break
        if waited >= wait:
            print('❌ fx-pics-stamp --live: %s still serves %s after %d s, not %s: nothing checked. Run it again once the site shows %s.'
                  % (base, shown or 'no build it names', waited, want, want))
            return 1
        sleep(15); waited += 15
    m = META.search(html)
    if not m or not DEC.match(m.group(2)):
        print('○ fx-pics-stamp --live: %s gives no manifest key (a release before #1253 clause 5 round 3): nothing to check' % base); return 0
    mkey, bad = m.group(2), []
    try:
        mb = get(base + 'fx-pics/manifest.json?v=' + mkey)
    except Exception as e:
        print('❌ fx-pics-stamp --live: the manifest could not be fetched (%s)' % str(e)[:120]); return 1
    if mdec(sha10(mb)) != mkey: bad.append('manifest.json (keyed %s, served bytes hash to %s)' % (mkey, mdec(sha10(mb))))
    try:
        man = json.loads(mb.decode('utf-8'))
        keys = man['v'] if isinstance(man.get('v'), dict) else {}
        names = ['kit.js'] + [f for f in man.get('files', []) if isinstance(f, str) and NAME.match(f)]
    except Exception as e:
        print('❌ fx-pics-stamp --live: the manifest the site serves under %s cannot be read (%s)' % (mkey, str(e)[:120])); return 1
    for n in names:
        k = str(keys.get(n, ''))
        if not HEX.match(k): bad.append('%s (no key)' % n); continue
        try:
            b = get(base + 'fx-pics/' + n + '?v=' + k)
        except Exception as e:
            bad.append('%s (not fetched: %s)' % (n, str(e)[:60])); continue
        if sha10(b) != k: bad.append('%s (keyed %s, served bytes hash to %s)' % (n, k, sha10(b)))
    if bad:
        print('❌ fx-pics-stamp --live: %d of %d keys do not match what %s serves, so the phone never stores those pictures: %s'
              % (len(bad), len(names) + 1, base, ', '.join(bad[:6]) + (' …' if len(bad) > 6 else '')))
        return 1
    print('✓ fx-pics-stamp --live: the manifest (%s) and all %d picture files match their keys on %s' % (mkey, len(names), base))
    return 0


def self_test():
    """--self-test: the stamp, --check and --live above, run on a made-up fx-pics/ and index.html in a temporary folder (the real
    ones are never touched), so a change to this tool cannot quietly stop catching a missing, stale or extra key. One line per
    case; exit 1 if any is wrong."""
    import contextlib, io, tempfile
    bad = []

    def case(ok, what):
        print(('  ok    ' if ok else '  WRONG ') + what)
        if not ok: bad.append(what)

    case(sha10(b'abc') == 'ba7816bf8f', 'CONTROL: python hashes abc to the published ba7816bf8f')
    with tempfile.TemporaryDirectory() as root:
        d = os.path.join(root, 'fx-pics')
        os.mkdir(d)
        mp, ip = os.path.join(d, 'manifest.json'), os.path.join(root, 'index.html')

        class FakeGit:
            def __init__(self): self.files, self.changed, self.broken, self.attr = {}, set(), False, {}
            def head(self, rel): return self.files.get(rel)
            def dirty(self): return None if self.broken else set(self.changed)
            def attrs(self, rels):   # as fx-pics/.gitattributes has it, unless a case sets self.attr
                return None if self.broken else {r: dict({a: 'unset' for a in ATTRS}, **self.attr.get(r, {})) for r in rels}
            def commit_all(self):
                for n in os.listdir(d): self.files['fx-pics/' + n] = open(os.path.join(d, n), 'rb').read()
                self.changed = set()
        git = FakeGit()

        def put(name, data):
            with open(os.path.join(d, name), 'wb') as f: f.write(data)

        def write(man): put('manifest.json', text(man).encode('utf-8'))

        def read(): return json.loads(open(mp, encoding='utf-8').read())

        def index(): return open(ip, encoding='utf-8', newline='').read()

        def run(*argv):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                try: code = main(list(argv), d, git)
                except SystemExit as e: code = 'refused: %s' % e
            return code, out.getvalue()

        def own(data): return sha10(data)

        IDX = '<head>\r\n<meta name="fm-build" content="v1.00">\r\n<meta name="fm-pics" content="fx-pics/manifest.json?v=0000000000000">\r\n</head>\r\n'
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(IDX)
        put('kit.js', b'kit'); put('tiles-a.js', b'a, as drawn'); put('tiles-b.js', b'b, as drawn')
        write({'about': 'made up', 'files': ['tiles-a.js', 'tiles-b.js']})
        code, out = run('--check')
        case(code == 1 and 'kit.js' in out and 'tiles-b.js' in out, 'no key at all: --check refuses and names every file')
        code, out = run()
        man = read()
        case(code == 0 and man.get('v') == {'kit.js': own(b'kit'), 'tiles-a.js': own(b'a, as drawn'), 'tiles-b.js': own(b'b, as drawn')},
             'a stamp gives each file the first ten hex of its own sha256')
        case(man.get('about') == 'made up' and man.get('files') == ['tiles-a.js', 'tiles-b.js'], 'a stamp keeps the rest of the manifest as it was')
        case(index() == IDX.replace('?v=0000000000000', '?v=' + mdec(own(open(mp, 'rb').read()))),
             'a stamp writes the manifest\'s own key, as thirteen digits, into index.html\'s meta fm-pics, and nothing else there (its CRLF line endings kept)')
        git.commit_all()
        code, out = run('--check')
        case(code == 0 and 'so is the last commit' in out, 'stamped and committed: --check passes, the last commit included')
        before, ibefore = open(mp, 'rb').read(), index()
        code, out = run()
        case(code == 0 and open(mp, 'rb').read() == before and index() == ibefore and 'nothing changed' in out and 'as it was' in out,
             'a second stamp changes nothing')
        put('tiles-b.js', b'b, redrawn')
        code, out = run('--check')
        case(code == 1 and 'tiles-b.js' in out and 'tiles-a.js' not in out, 'a redrawn file: --check refuses and names it alone')
        run()
        case(read()['v'].get('tiles-b.js') == own(b'b, redrawn'), 'a stamp gives the redrawn file its new key')
        case(('?v=' + mdec(own(open(mp, 'rb').read()))) in index(), 'and index.html the manifest\'s new key')
        git.changed = {'fx-pics/tiles-b.js', 'fx-pics/manifest.json'}
        code, out = run('--check')
        case(code == 0 and 'tiles-b.js (changed since the last commit)' in out and 'manifest.json (changed since the last commit)' in out,
             'changed since the last commit: --check passes and names them as not checked against the commit yet')
        git.commit_all()
        man = read(); man['v']['tiles-old.js'] = '0123456789'; write(man)
        code, out = run('--check')
        case(code == 1 and 'tiles-old.js' in out, 'a key for a file the manifest does not list: --check refuses and names it')
        run()
        case('tiles-old.js' not in read()['v'], 'a stamp drops the key for a file the manifest does not list')
        git.commit_all()
        stale = index().replace(mdec(own(open(mp, 'rb').read())), '0123456789012')
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(stale)
        code, out = run('--check')
        case(code == 1 and 'index.html gives fx-pics/manifest.json the key 0123456789012' in out, 'a stale manifest key in index.html: --check refuses')
        hexed = index().replace('0123456789012', own(open(mp, 'rb').read()))
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(hexed)
        code, out = run('--check')
        case(code == 1, 'the manifest key written as hex, the line\'s first shape: --check refuses it')
        run()
        code, out = run('--check')
        case(code == 0, 'a stamp writes the right one back')
        git.files['fx-pics/tiles-a.js'] = b'a, as drawn'.replace(b',', b';')
        code, out = run('--check')
        case(code == 1 and 'tiles-a.js (the commit holds bytes that hash to ' in out,
             'git counts a file as unchanged but holds other bytes of it (a line-ending rule): --check refuses and names it')
        git.commit_all()
        git.attr = {'fx-pics/tiles-b.js': {'text': 'auto'}}
        code, out = run('--check')
        case(code == 1 and 'git may change the bytes of 1 picture file' in out and 'tiles-b.js (text auto' in out,
             'git would convert a picture file\'s line endings (text not unset): --check refuses and names it')
        git.attr = {'fx-pics/kit.js': {'filter': 'lfs'}}
        code, out = run('--check')
        case(code == 1 and 'kit.js (' in out and 'filter lfs' in out, 'a filter in effect for a picture file: --check refuses and names it')
        git.attr = {'fx-pics/kit.js': {'filter': 'unspecified', 'ident': 'unspecified', 'working-tree-encoding': 'unspecified'}}
        code, out = run('--check')
        case(code == 0, 'CONTROL: with text unset and the rest unset or unspecified, --check passes')
        git.attr = {}
        git.broken = True
        code, out = run('--check')
        case(code == 0 and 'git could not answer' in out, 'git cannot answer: --check passes on this folder and says the commit was not checked')
        git.broken = False
        # a second line naming fm-pics (a decoy in a comment above the real one): sw.js and the stamp would read it, the loader the element
        decoy = index().replace('<meta name="fm-pics"', '<!-- <meta name="fm-pics" content="fx-pics/manifest.json?v=0123456789012"> -->\r\n<meta name="fm-pics"', 1)
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(decoy)
        before = open(mp, 'rb').read()
        code, out = run()
        code2, out2 = run('--check')
        case(isinstance(code, str) and 'names fm-pics on 2 lines' in code and isinstance(code2, str) and index() == decoy and open(mp, 'rb').read() == before,
             'a decoy line naming fm-pics above the real one: the stamp and --check refuse, and nothing is written')
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(decoy.replace('<!-- <meta name="fm-pics"', '<!-- <meta name=fm-pics', 1))
        code, out = run('--check')
        case(isinstance(code, str) and 'names fm-pics on 2 lines' in code, 'and one with its name unquoted, which the page\'s element lookup would take: refused too')
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(decoy.replace('<!-- <meta name="fm-pics" content="fx-pics/manifest.json?v=0123456789012"> -->\r\n', '', 1))
        code, out = run('--check')
        case(code == 0, 'CONTROL: the real line alone passes')
        man = read(); man['files'] = ['tiles-a.js', '../tiles-b.js']; write(man)
        code, out = run('--check')
        case(isinstance(code, str) and '../tiles-b.js' in code, 'a listed name the app never loads: refused')
        man['files'] = ['tiles-a.js', 'tiles-c.js']; write(man)
        code, out = run()
        case(isinstance(code, str) and 'tiles-c.js' in code, 'a listed file that is not there: refused, nothing written')
        case(read()['files'] == ['tiles-a.js', 'tiles-c.js'] and 'tiles-c.js' not in read()['v'], 'the refused stamp left the manifest as it was')
        man['files'] = ['tiles-a.js', 'tiles-b.js']; write(man); run()
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write('<head></head>\n')
        put('tiles-a.js', b'a, redrawn')
        before = open(mp, 'rb').read()
        code, out = run()
        case(isinstance(code, str) and 'meta name="fm-pics"' in code and open(mp, 'rb').read() == before,
             'an index.html with no meta fm-pics: the stamp refuses before writing anything')
        with open(ip, 'w', encoding='utf-8', newline='') as f: f.write(IDX)
        run()
        # --live, against a made-up site: the bytes it serves are this folder's, unless a case changes one
        site = {}

        def serve():
            site.clear()
            site['index.html'] = index().encode('utf-8')
            for n in os.listdir(d): site['fx-pics/' + n] = open(os.path.join(d, n), 'rb').read()

        def get(url):
            path = url.split('://', 1)[1].split('/', 2)[2].split('?')[0]
            if path not in site: raise OSError('404 ' + path)
            return site[path]

        slept = []

        def lv(*argv, local=None):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = live(['https://example.test/app/'] + list(argv), get, sleep=lambda s: (slept.append(s), on_sleep and on_sleep()), local=local or (lambda: 'v1.00'))
            return code, out.getvalue()
        on_sleep = None
        serve()
        code, out = lv()
        case(code == 0 and 'all 3 picture files match' in out and not slept, '--live: a site that serves this folder (and shows its build, v1.00) matches every key, at once')
        site['fx-pics/tiles-b.js'] = b'b, as the site has it'
        code, out = lv()
        case(code == 1 and 'tiles-b.js (keyed' in out and 'kit.js' not in out, '--live: a file the site serves other bytes of is named alone')
        serve(); site['fx-pics/manifest.json'] = site['fx-pics/manifest.json'] + b' '
        code, out = lv()
        case(code == 1 and 'manifest.json (keyed' in out, '--live: a manifest the site serves other bytes of is named')
        serve(); site['index.html'] = b'<head><meta name="fm-build" content="v1.00"></head>'
        code, out = lv()
        case(code == 0 and 'nothing to check' in out, '--live: a site that shows the build but gives no manifest key (a release before keys) is said, not failed')
        # the site still serving the release before: it waits, and fails if the build never shows; it checks once it does
        serve(); fresh = site['index.html']; site['index.html'] = fresh.replace(b'content="v1.00"', b'content="v0.99"')
        del slept[:]
        code, out = lv('--wait', '60')
        case(code == 1 and 'still serves v0.99 after 60 s, not v1.00' in out and 'nothing checked' in out and len(slept) == 4,
             '--live: a site still on the release before fails after the wait (4 waits of 15 s for 60), checking nothing')
        del slept[:]
        on_sleep = lambda: site.__setitem__('index.html', fresh)
        code, out = lv('--expect', 'v1.00')
        on_sleep = None
        case(code == 0 and 'all 3 picture files match' in out and len(slept) == 1, '--live: a site that shows the build after one wait is checked then')
        code, out = lv(local=lambda: None)
        case(code == 1 and 'no build to wait for' in out, '--live: with no build to wait for (no --expect, none in index.html here) it checks nothing and says so')
    # THE LINE THIS WRITES IS A RE-NUMBERING TO THE RELEASE LOCK. tools/_fu_gate.py masks a buster's number (bump_mask): a hunk whose
    # only change is one is nobody's (bump_only), so the next release that re-stamps a line a Simple release last re-stamped does
    # not fire the lock. The lock's own code is asked: two stamps of the line that differ only in the key, from hex that starts
    # with a letter and from hex that starts with a digit, must read as one line; the same keys written as hex must not.
    gate = os.path.join(ROOT, 'tools', '_fu_gate.py')
    if not os.path.isfile(gate):
        case(False, 'tools/_fu_gate.py is not there to ask whether a re-stamp reads as a re-numbering')
    else:
        import importlib.util
        was, sys.dont_write_bytecode = sys.dont_write_bytecode, True   # no __pycache__ left in tools/
        try:
            spec = importlib.util.spec_from_file_location('_fu_gate_asked_by_the_stamp', gate)
            g = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(g)
        finally:
            sys.dont_write_bytecode = was
        line = lambda k: '<meta name="fm-pics" content="fx-pics/manifest.json?v=%s">' % k
        a, b = 'ab3f0c9d12', '8ef8550199'
        case(g.bump_only([line(mdec(a))], [line(mdec(b))]),
             'the release lock (tools/_fu_gate.py bump_only) reads a re-stamp of the meta fm-pics line as a re-numbering, from hex starting with a letter (ab3f…) and with a digit (8ef8…)')
        case(not g.bump_only([line(a)], [line(b)]) and not g.bump_only([line(b)], [line('8ab1234567')]),
             'CONTROL: the same keys written as hex (the line\'s first shape) are not read as a re-numbering, so the thirteen digits are what does it')
        case(not g.bump_only([line(mdec(a))], [line(mdec(a)).replace('fm-pics', 'fm-pix')]),
             'CONTROL: a change to the rest of that line is still a change to the lock')
    print(('fx-pics-stamp --self-test: %d case(s) WRONG' % len(bad)) if bad else 'fx-pics-stamp --self-test: all cases ok')
    return 1 if bad else 0


if __name__ == '__main__':
    a = sys.argv[1:]
    sys.exit(self_test() if '--self-test' in a else live(a) if '--live' in a else main(a))
