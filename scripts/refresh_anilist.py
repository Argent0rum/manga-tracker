#!/usr/bin/env python3
"""Refreshes only the AniList part of the library (scores, genres, tags, anime / novel versions, official links)
without the slow full rebuild. Run by the "Refresh AniList info" action."""
import json
from pathlib import Path
import build_library as B

ROOT = Path(__file__).resolve().parent.parent
LIBF = ROOT / "data" / "library.json"
lib = json.loads(LIBF.read_text(encoding="utf-8"))
ser = lib["series"]
info = B.al_media([e["al_id"] for e in ser if e.get("al_id")])
n = 0
for e in ser:
    v = info.get(e.get("al_id"))
    if not v:
        continue
    n += 1
    e.update({k: val for k, val in v.items() if val not in (None, [], "")})
    if v.get("al_relations") is not None:
        e["al_relations"] = v["al_relations"]
    seen, off = set(), []
    for l in (v.get("al_links") or []) + (e.get("official") or []):
        if l.get("url") and l["url"] not in seen:
            seen.add(l["url"]); off.append({"site": l.get("site"), "url": l["url"], "lang": l.get("lang")})
    e["official"] = sorted(off, key=lambda l: (l.get("lang") not in (None, "English"), l.get("lang") != "English"))[:6]
LIBF.write_text(json.dumps(lib, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"updated {n} series from AniList")
