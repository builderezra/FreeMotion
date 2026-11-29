#!/usr/bin/env python3
"""The APP SOURCE files a change touches substantively — used by tools/spotcheck.sh and tools/prove.sh to decide
whether there is a fix to revert. index.html counts only if its diff has a line that is not the version label
or a ?v= cache-buster bump: a tests-only release bumps both and has nothing to prove (v15.48 was accused of a
DEAD test for exactly that on 5 Sep). Prints one path per line.

    python3 tools/_srcfiles.py <commit>        # the commit's changes
    python3 tools/_srcfiles.py --worktree      # uncommitted changes against HEAD (tracked and untracked)
"""
import re, subprocess, sys
h = sys.argv[1]
# theme-*.css (#1262, the test audit of 28 Nov, his yes): the new look's two generated stylesheets (theme-cutline.css and
# theme-light.css, #1255) are served beside styles.css and were missing here, so a release that changed only the look (v18.56,
# v18.57, v18.59) read "no app source changed" and prove.sh proved none of its tests.
SRC = re.compile(r'^(index\.html|styles\.css|theme-[a-z]+\.css|sw\.js|manifest\.json|js/[^/]+\.js)$')
# …and the fm-build stamp (#1180, v17.98): `<meta name="fm-build" content="vX.YY">` is bumped with the label in every
# release, so without it here every version-only release read as app source and was refused NO TEST (v17.99's first ship).
# A ?v= may be a hex content stamp too (the look's stylesheets, #1255: `theme-cutline.css?v=fba671c1ce`): it was only by luck
# (a stamp beginning with a digit) that such a line read as a bump.
TRIVIAL = re.compile(r'class="ver"|\?v=[0-9a-f.]+|name="fm-build" content="v[0-9.]+"')
def run(*a):
    # A git that FAILS must not read as "no app source changed" (6 Oct): that empty answer is prove.sh's "nothing to prove,
    # exit 0" and spotcheck.sh's "tests-only" — a silent pass. It happens for real off the Mac: git refuses a repo owned by
    # another user ("dubious ownership") when a tool runs as root, or over \\wsl.localhost from Windows. Exit 2 = no answer.
    r = subprocess.run(list(a), capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write("_srcfiles.py: `%s` failed: %s\n" % (" ".join(a), r.stderr.strip()[:400]))
        sys.exit(2)
    return r.stdout
if h == '--worktree':
    files = [l[3:].split(' -> ')[-1].strip() for l in run('git', 'status', '--porcelain').splitlines()]
    def diff(f): return run('git', 'diff', 'HEAD', '--', f)
else:
    # Against the FIRST PARENT, not `git show` / plain diff-tree: for a MERGE those print nothing (a combined diff
    # lists only files that differ from every parent), so a merged branch read as "no app source changed" and was
    # never proved (22 Sep, #912 — two merges of real CSS/JS came back "TESTS/DOCS ONLY"). For an ordinary
    # commit h^1..h is exactly what `show` printed, so nothing else moves.
    files = run('git', 'diff', '--name-only', h + '^1', h).split()
    def diff(f): return run('git', 'diff', h + '^1', h, '--', f)
for f in sorted(set(files)):
    if not SRC.match(f): continue
    if f == 'index.html':
        body = [l for l in diff(f).splitlines() if (l.startswith('+') or l.startswith('-')) and not l.startswith('+++') and not l.startswith('---')]
        if body and all(TRIVIAL.search(l) for l in body): continue   # version label / busters only
    print(f)
