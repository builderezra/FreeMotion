#!/usr/bin/env python3
"""THE FINGER TESTS A LINUX FULL PASS COULD NOT RUN, EACH IN A BROWSER OF ITS OWN (7 Oct, #1097).

    python3 tests/_cdp.py --port 8777 [--width 380] > full.json                # a full pass: its finger tests say NOT RUN HERE
    python3 tests/_touch_pass.py --port 8777 --from full.json [--width 380] --out touch.json --remaining remaining.tsv

On Linux headless Chrome the first touch-emulation OFF takes the PAGE's mouse for good, so a full pass cannot give its ~90 real-finger
tests the phone's media state (tests/_platform.py). A fresh browser can: each finger test runs alone (?only=<its exact name>), with
FM_TOUCH_PAGE=1 — real emulation, as on the Mac — and the browser is thrown away. The cloud helper's H17 measured 84 of 88 green
this way at both widths (hunt/1097-linux-touch, lead 2).

A finger test COUNTS only when the test with exactly that name ran in its page and passed: ?only= matches substrings, so a name that
is a prefix of another runs both, and the verdict read is the exact one's. A run that reached no verdict (no JSON, a crashed Chrome,
the exact name missing from what ran) is RED here, never a pass, and so is a test that answers NOT RUN for some other reason — it
stays in the remaining list, with that reason.

--remaining writes the full pass's NOT RUN list minus the finger tests that passed here, one "name<TAB>reason" line each, in exactly
the form tools/_testfloor.sh notrun_list prints, so ship.sh's feature gate reads it unchanged: green finger tests leave the list
(they RAN here), everything else stays. Exit 0 = every finger test passed; 1 = at least one was red; 2 = nothing could be judged.

COVERED BY 1280 (29 Nov, #1262 Q4 — his yes to "the 380 finger pass dropped"). --covered-by <a 1280 round's --out> leaves out of
THIS round the finger tests that cannot tell the two widths apart (tools/_fingerwidth.py: all their input inside atPhoneWidth,
nothing reading the runner page) and that the 1280 round PASSED, alone, green, on this same tree — they leave the NOT RUN list as
"covered", said by name in --out. Every other finger test runs here exactly as before; and a 1280 round that was red, did not
finish, ran in order, carries no tree stamp or another tree's covers nothing. So --out now carries "tree": the stamp of --root
(every file git sees but the notes; tools/_fingerwidth.py tree_stamp), taken at the start and again at the end — null if the tree
moved meanwhile, or if the server on --port is not serving --root (its index.html and tests/tests.js are compared byte for byte).
"""
import argparse, hashlib, json, os, subprocess, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
TOUCH_REASON = "needs real touch emulation"


def fingerwidth():
    """tools/_fingerwidth.py from this script's own checkout, or None (a copy of this file with no tools/ beside it)"""
    sys.path.insert(0, os.path.join(os.path.dirname(HERE), "tools"))
    try:
        import _fingerwidth
        return _fingerwidth
    except ImportError:
        return None
    finally:
        sys.path.pop(0)


SERVED_FILES = ("index.html", "sw.js", "manifest.json", "tests/tests.js")


def serves(port, root):
    """is the server on `port` serving `root`? ship.sh uses whatever already answers on 8777, so the stamp of --root is only
    true of what was tested when the two agree. WHAT IT PROVES: the server hands out --root's own index.html, sw.js,
    manifest.json and tests/tests.js, byte for byte (each that --root has; one it has and the server does not hand out is a
    no). WHAT IT DOES NOT: that every OTHER file comes from --root too — a server rooted elsewhere with identical copies of
    those four would pass. That needs a deliberate copy, and the stamp still names --root's every file, so it is said here
    rather than paid for with a fetch of the whole tree."""
    try:
        checked = 0
        for rel in SERVED_FILES:
            path = os.path.join(root, rel)
            if not os.path.isfile(path):
                continue
            with urllib.request.urlopen("http://127.0.0.1:%d/%s" % (port, rel), timeout=20) as r:
                got = hashlib.sha256(r.read()).hexdigest()
            with open(path, "rb") as f:
                if got != hashlib.sha256(f.read()).hexdigest():
                    return False
            checked += 1
        return checked > 0
    except Exception:
        return False


def stamp_of(fw, port, root):
    """the tree stamp of --root, or None — never an exception: a stamp that cannot be had covers nothing, and a crash here
    would exit 1, which ship.sh reads as A REAL-FINGER TEST IS RED"""
    try:
        if fw is None or not serves(port, root):
            return None
        return fw.tree_stamp(root)
    except Exception:
        return None


def flat(s):
    return " ".join(str(s).split())


def tsv(name, reason):
    # the same flattening and lengths as tools/_testfloor.sh notrun_list — the feature gate compares these lines
    return flat(name)[:200] + "\t" + flat(reason)[:240]


def load(path):
    raw = open(path, encoding="utf-8").read()
    dec = json.JSONDecoder()
    for i in [0] + [k + 1 for k, c in enumerate(raw) if c == "\n"]:
        if raw.startswith("{", i):
            try:
                o, _ = dec.raw_decode(raw, i)
            except ValueError:
                continue
            if isinstance(o, dict) and "ok" in o:
                return o
    return None


def run_one(name, a, after=None):
    # alone (?only=<name>), or IN ORDER: every test after the previous finger test up to this one, as the full pass runs them
    if a.in_order:
        q = "upto=%s" % urllib.parse.quote(name) + ("&after=%s" % urllib.parse.quote(after) if after else "")
    else:
        q = "only=%s" % urllib.parse.quote(name)
    url = "http://localhost:%d/tests/run.html?%s" % (a.port, q)
    env = dict(os.environ, FM_TOUCH_PAGE="1")
    try:
        p = subprocess.run([sys.executable, os.path.join(HERE, "_cdp.py"), "--port", str(a.port), "--width", str(a.width),
                            "--names", "--timeout", str(a.timeout), "--url", url],
                           env=env, capture_output=True, text=True, timeout=a.timeout + 120)
        out = p.stdout
    except subprocess.TimeoutExpired:
        return "red", "the driver did not return within %ss" % (a.timeout + 120)
    i = out.find("{")
    try:
        r = json.loads(out[i:]) if i >= 0 else None
    except ValueError:
        r = None
    if not isinstance(r, dict):
        return "red", "no verdict: " + flat(out[-160:] + " " + p.stderr[-160:])
    if r.get("error"):
        return "red", "no verdict: " + flat(r["error"])[:300]
    ran = [x for x in (r.get("ran") or []) if x.get("name") == name]
    if len(ran) != 1:
        return "red", "the exact test did not run once in its page (ran: %d match(es) of %d)" % (len(ran), len(r.get("ran") or []))
    x = ran[0]
    if x.get("notRun"):
        return "notrun", flat(x["notRun"])
    if not x.get("ok"):
        fails = [f for f in (r.get("failures") or []) if name[:60] in f]
        return "red", flat(fails[0] if fails else "failed")[:400]
    return "pass", ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8777)
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--from", dest="src", required=True, help="the full pass's tests/_cdp.py JSON")
    ap.add_argument("--timeout", type=int, default=None, help="seconds per finger test (default 300; 3600 with --in-order)")
    ap.add_argument("--out", default=None, help="write the per-test verdicts here (JSON)")
    ap.add_argument("--remaining", default=None, help="write the NOT RUN list minus the finger tests that passed (name<TAB>reason)")
    # A VALIDATION, NOT A SHIP STEP (the PM, 7 Oct): a page of its own is CLEANER than the suite's — no earlier test's scene,
    # selection or settings — so a finger test that only passes alone would be a false green. --in-order gives each finger test
    # the tests that run before it in the full pass (from the previous finger test on) in the same fresh browser. About one full
    # pass of time; compare its verdicts with the alone run's.
    ap.add_argument("--in-order", action="store_true", help="run each finger test after its suite-order predecessors")
    ap.add_argument("--root", default=os.path.dirname(HERE), help="the tree the server on --port serves (default: this checkout)")
    ap.add_argument("--covered-by", default=None, metavar="JSON",
                    help="a 1280 round's --out: its green, width-free tests on this same tree are not run again (#1262 Q4)")
    # THE CLASSIFIER-MISS BACKSTOP (29 Nov review, item 8; ship.sh asks for it every 4th 380 round): the cover is worked out as
    # usual but NOTHING is left out — every finger test runs — and a test the cover would have skipped that is red here is a
    # CLASSIFIER MISS, refused by name (exit 1, as any red), until tools/_fingerwidth.py is fixed or the test is marked.
    ap.add_argument("--audit", action="store_true", help="with --covered-by: run every finger test, and name a red one it would have covered")
    a = ap.parse_args()
    if a.covered_by and a.in_order:
        # in order, a slice runs every test between two finger tests — a covered one left out would still run in the next
        # one's page and take its finger (one finger test per page), so the two modes do not mix
        print("touch pass: --covered-by and --in-order do not mix (a slice would run the covered test anyway)")
        return 2
    # IN ORDER, THE FIRST SLICE IS MOST OF THE SUITE (7 Oct, measured): the first finger test is test 1770 of 2287, so its slice
    # is ~3/4 of a full pass (~1970 s on the laptop) — a per-test cap of 300 s, or even 1500, ends it as "no verdict" for the
    # wrong reason. Later slices are short (at most 61 tests between two finger tests).
    if a.timeout is None:
        a.timeout = 3600 if a.in_order else 300
    d = load(a.src)
    if d is None or not isinstance(d.get("notRun"), list):
        print("touch pass: %s has no driver result with a NOT RUN list — nothing can be judged" % a.src)
        return 2
    touch = [x for x in d["notRun"] if str(x.get("reason", "")).startswith(TOUCH_REASON)]
    fw = fingerwidth()
    tree0 = stamp_of(fw, a.port, a.root) if touch else None
    res = {"width": a.width, "from": a.src, "mode": "in-order" if a.in_order else "alone", "total": len(touch), "pass": [], "red": [], "notRun": [],
           "covered": [], "tree": tree0}
    run_list = touch
    if a.covered_by and touch:
        # COVERED BY 1280 (#1262 Q4): the width-free tests the 1280 round passed alone, green, on this same tree
        names = [x["name"] for x in touch]
        if fw is None:
            covered, why = [], "tools/_fingerwidth.py is not beside this runner"
        else:
            try:
                try:
                    with open(a.covered_by, encoding="utf-8") as f:
                        before = json.load(f)
                except (OSError, ValueError):
                    before = None
                try:
                    with open(os.path.join(a.root, "tests", "tests.js"), encoding="utf-8") as f:
                        classes = fw.classify(f.read(), names)
                except OSError:
                    classes = {}
                covered, _, why = fw.covers(names, classes, before, a.width, tree0)
            except Exception as e:
                # A FAULT IN THE CLASSIFIER IS NOT A RED FINGER TEST: it covers nothing and the whole round runs, as before Q4 —
                # never a crash here, which ship.sh would read as a red and refuse the release for
                covered, why = [], "the width classifier failed (%s: %s)" % (type(e).__name__, flat(e)[:160])
        res["coveredBy"], res["coverWhy"] = a.covered_by, why
        if a.audit:
            # the audit round: the would-be cover is only remembered, and every finger test runs
            res["audit"], res["wouldCover"] = True, [n for n, _ in covered]
            print("   AUDIT ROUND: the 1280 round would cover %d width-free finger test(s) here; every one runs anyway, and a red one "
                  "is a classifier miss" % len(covered), flush=True)
            covered = []
        res["covered"] = [{"name": n, "why": w} for n, w in covered]
        gone = set(n for n, _ in covered)
        run_list = [x for x in touch if x["name"] not in gone]
        if covered:
            print("   covered by the 1280 round (%d width-free finger tests it passed alone, green, on this same tree): not run again "
                  "here — by name in --out" % len(covered), flush=True)
        elif not a.audit:
            print("   nothing is covered by the 1280 round: %s — every finger test runs here" % why, flush=True)
    t_all = time.time()
    prev = None
    for x in run_list:
        n = x["name"]
        t0 = time.time()
        verdict, why = run_one(n, a, prev)
        prev = n
        res["pass" if verdict == "pass" else "red" if verdict == "red" else "notRun"].append({"name": n, "why": why})
        print("   %-6s %3ds  %s%s" % ({"pass": "pass", "red": "RED", "notrun": "NOTRUN"}[verdict], time.time() - t0, flat(n)[:100],
                                    "" if verdict == "pass" else "  — " + why[:200]), flush=True)
    res["seconds"] = round(time.time() - t_all)
    # THE STAMP IS TRUE OF THE WHOLE ROUND OR OF NONE OF IT: taken again at the end, a tree that moved meanwhile is no tree's
    tree1 = stamp_of(fw, a.port, a.root) if touch else None
    if not (tree0 and tree0 == tree1):
        res["tree"] = None
        # SAY WHICH (the review's nit 4): a stamp that could not be read at the end (the server slow or gone, git failing) is
        # not a tree that moved — either way the round carries no stamp and its cover, if any, is void
        if tree0 and tree1:
            res["treeMoved"], lost = True, "the tree moved during this round"
        elif tree0:
            res["stampUnreadable"], lost = True, ("the end-of-round stamp could not be read (the server did not answer with "
                                                  "--root's files, or git could not list the tree)")
        else:
            lost = "this round had no stamp at its start"
        if res["covered"]:
            # …and a coverage claimed for a tree that moved is no coverage: those tests stay NOT RUN, under the touch reason, so
            # the feature gate refuses a shipped-source change for them exactly as it would with no finger pass at all
            why = TOUCH_REASON + " — not run at %d px: %s, so the 1280 round's cover is void" % (a.width, lost)
            void = len(res["covered"])
            res["notRun"] += [{"name": x["name"], "why": why} for x in res["covered"]]
            res["covered"] = []
            print("   ❗ %s: the %d covered finger test(s) stay NOT RUN" % (lost, void), flush=True)
    if res.get("audit"):
        # THE BACKSTOP'S VERDICT: a width-free test (by the classifier) that the 1280 round passed and that is red at 380
        res["misses"] = [x["name"] for x in res["red"] if x["name"] in set(res.get("wouldCover") or [])]
        for nm in res["misses"]:
            print("❌ CLASSIFIER MISS: '%s' — tools/_fingerwidth.py read it as width-free and the 1280 round passed it, but at "
                  "%d px it is RED. Fix the classifier, or mark the test (put %s in its own code); the release cannot ship "
                  "until one is done." % (flat(nm)[:160], a.width, "'FINGER-WIDTH: needs 380'"), flush=True)
    passed = set(x["name"] for x in res["pass"]) | set(x["name"] for x in res["covered"])
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump(res, f, indent=1, ensure_ascii=False)
    if a.remaining:
        with open(a.remaining, "w", encoding="utf-8") as f:
            for x in d["notRun"]:
                if x.get("name") in passed:
                    continue
                own = [y for y in res["notRun"] if y["name"] == x.get("name")]
                f.write(tsv(x.get("name", ""), own[0]["why"] if own else x.get("reason", "")) + "\n")
    print("finger tests at %d px, one page each: %d pass, %d red, %d not run%s%s, of %d (%ds)" % (
        a.width, len(res["pass"]), len(res["red"]), len(res["notRun"]),
        ", %d covered by the 1280 round" % len(res["covered"]) if res["covered"] else "",
        ", an AUDIT round: %d would have been covered, %d classifier miss(es)" % (len(res.get("wouldCover") or []), len(res.get("misses") or []))
        if res.get("audit") else "", len(touch), res["seconds"]))
    if not touch:
        return 0
    return 1 if res["red"] else 0


if __name__ == "__main__":
    sys.exit(main())
