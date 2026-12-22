"""Finds out what the unidentified series are (entries with no MangaDex, MangaUpdates or AniList match).

Their names came from site links, which drop words ("m being misunderstood as a soccer genius"). This reads the
series' own page for its real name and other names, searches MangaUpdates and AniList with them, and writes the
candidates to data/identify_report.json. It changes nothing else: matches checked by a person go into
data/identified.json ({entry: {mu, al, title}}), whose details this script fetches into the report too, and from there
to data/manual.json ("overrides" for the missing info, "same" if the series is already in the library under another name).
Runs in GitHub Actions ("Identify series"), by hand.
"""
import html
import json
import re
import sys
from pathlib import Path

import build_library as B
import make_site_data as M

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "identify_report.json"
PICKS = ROOT / "data" / "identified.json"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
text = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def read_page(url):
    r = B.get(url, "page", 2.0, headers=UA)
    if r is None or r.status_code != 200:
        return {"status": getattr(r, "status_code", None)}
    h = r.text
    meta = dict(re.findall(r'<meta[^>]+property=["\']og:(title|image|description)["\'][^>]+content=["\']([^"\']*)', h))
    alt = [text(x) for x in re.findall(r'<[^>]+class=["\'][^"\']*(?:alternative|alter|other-name|story-alternative)[^"\']*["\'][^>]*>(.*?)</', h, flags=re.S | re.I)]
    h1 = [text(x) for x in re.findall(r"<h1[^>]*>(.*?)</h1>", h, flags=re.S)]
    title = re.search(r"<title[^>]*>(.*?)</title>", h, flags=re.S)
    genres = list(dict.fromkeys(text(x) for x in re.findall(r'<a[^>]+href=["\'][^"\']*(?:genre|categor)[^"\']*["\'][^>]*>(.*?)</a>', h, flags=re.S | re.I)))
    return {"status": 200, "h1": h1[:3], "title": text(title[1]) if title else None, "og": {k: text(v) for k, v in meta.items()}, "alt": alt[:4], "genres": genres[:12]}


def names_of(e, p):
    raw = list(p.get("h1") or []) + [(p.get("og") or {}).get("title"), p.get("title")]
    raw += [n for a in p.get("alt") or [] for n in re.split(r"\s*[;•|/]\s*|,\s+(?=[A-Z])", a)]
    clean = [re.sub(r"(?i)^\s*(read|alternative\w*\s*:?)\s+|\s*[-|–]\s*(read|manga\w*|mgeko|chapter).*$|\s+manga( online)?.*$", "", n or "").strip() for n in raw]
    out = []
    for n in clean + [e["title"]]:
        if n and len(B.norm(n)) >= 3 and B.norm(n) not in ("manga", "updating") and B.norm(n) not in [B.norm(x) for x in out]:
            out.append(n)
    return out[:7]


def mu_candidates(name):
    r = B.post(f"{B.MU}/series/search", "mu", 1.0, json={"search": name, "perpage": 5})
    if r is None or not r.ok:
        return []
    return [{"id": (x.get("record") or {}).get("series_id"), "title": (x.get("record") or {}).get("title"), "hit": x.get("hit_title"), "type": (x.get("record") or {}).get("type"),
             "year": (x.get("record") or {}).get("year"), "score": round(max(B.sim(name, (x.get("record") or {}).get("title")), B.sim(name, x.get("hit_title"))), 2)} for x in r.json().get("results", [])]


def main():
    B.AL_DEADLINE[0] = B.time.time() + 1200
    manual = json.loads(M.EXTRA.read_text(encoding="utf-8"))
    picks = json.loads(PICKS.read_text(encoding="utf-8")) if PICKS.exists() else {}
    known = set(picks) | set(manual.get("same", {})) | {k for k, v in manual.get("overrides", {}).items() if v.get("mu_id") or v.get("al_id")}
    lib = json.loads(M.FULL.read_text(encoding="utf-8"))["series"]
    todo = [e for e in lib if not (e.get("md_id") or e.get("mu_id") or e.get("al_id")) and M.key(e) not in known]
    rep = []
    for e in todo:
        url = next((s["url"] for s in e["sources"].values() if s.get("url")), None)
        p = read_page(url) if url else {}
        names, best = names_of(e, p), {}
        for n in names:
            for c in mu_candidates(n):
                if c["id"] and c["score"] > best.get(c["id"], {}).get("score", 0.55):
                    best[c["id"]] = c
        mu = sorted(best.values(), key=lambda c: -c["score"])[:4]
        al = next((a for a in (B.al_search(n) for n in names[:4]) if a), None)
        rep.append({"key": M.key(e), "old": e["title"], "url": url, "page": p, "names": names, "mu": mu, "al": al,
                    "mu_info": B.mu_series(mu[0]["id"]) if mu and mu[0]["score"] >= 0.8 else None})
        print(f"{e['title']!r} -> {names[0]!r} | MU {mu[0]['title'] if mu else None} {mu[0]['score'] if mu else ''} | AL {al}", file=sys.stderr, flush=True)
    info = B.al_media(sorted({r["al"] for r in rep if r["al"]}))
    for r in rep:
        r["al_info"] = info.get(r["al"])
    pick_al = B.al_media(sorted({p["al"] for p in picks.values() if p.get("al")}))
    details = {k: {**({a: v for a, v in (B.mu_series(p["mu"]) or {}).items() if v not in (None, [])} if p.get("mu") else {}), **pick_al.get(p.get("al"), {})} for k, p in picks.items()}
    rep = {"unidentified": rep, "details": details}
    OUT.write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
