#!/usr/bin/env python3
"""Refreshes the AniList part of the library (scores, genres, tags, anime / novel versions, official links)
a bit at a time: AniList often only answers about once a minute when it is busy, so each run does what fits in
its time budget (AL_BUDGET seconds), oldest first, saves, and the next run carries on. The release checks run it
for a few minutes each time, so the whole library stays fresh without a slow full rebuild."""
import json
import os
import signal
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
import build_library as B

ROOT = Path(__file__).resolve().parent.parent
LIBF = ROOT / "data" / "library.json"
budget = int(os.environ.get("AL_BUDGET", "1200"))
end = time.time() + budget
B.AL_DEADLINE[0] = end
lib = json.loads(LIBF.read_text(encoding="utf-8"))
ser = [e for e in lib["series"] if e.get("al_id")]
ser.sort(key=lambda e: e.get("al_refreshed") or "")      # never-refreshed first, then the oldest
by = {}
for e in ser:
    by.setdefault(int(e["al_id"]), []).append(e)
todo = list(dict.fromkeys(int(e["al_id"]) for e in ser))
done = 0


def save():
    LIBF.write_text(json.dumps(lib, ensure_ascii=False, indent=1), encoding="utf-8")


def stop(*_):   # hard stop at the end of the budget, keeping everything fetched so far
    save()
    print(f"AniList: time up after {done} series", file=sys.stderr)
    sys.exit(0)


signal.signal(signal.SIGALRM, stop)
signal.alarm(budget + 30)
for i in range(0, len(todo), 10):
    if time.time() > end - 20:
        break
    chunk = todo[i:i + 10]
    info = B.al_media(chunk)
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    for aid in chunk:
        v = info.get(aid)
        if not v:
            continue
        for e in by[aid]:
            e.update({k: val for k, val in v.items() if val not in (None, "")})
            seen, off = set(), []
            for l in (v.get("al_links") or []) + (e.get("official") or []):
                if l.get("url") and l["url"] not in seen:
                    seen.add(l["url"]); off.append({"site": l.get("site"), "url": l["url"], "lang": l.get("lang")})
            e["official"] = sorted(off, key=lambda l: (l.get("lang") not in (None, "English"), l.get("lang") != "English"))[:6]
            e["al_refreshed"] = now
        done += 1
    print(f"AniList: {done} series refreshed so far ({i + len(chunk)} tried)", file=sys.stderr, flush=True)
    save()
save()
left = sum(1 for e in ser if not e.get("al_refreshed"))
print(f"AniList: refreshed {done} series this run; {left} never refreshed yet", file=sys.stderr)
