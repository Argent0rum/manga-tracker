"""Builds the small files the website reads (docs/data/library.json and a first releases.json)
from the full library (data/library.json). Re-run after the library is rebuilt or edited."""
import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FULL = ROOT / "data" / "library.json"
EXTRA = ROOT / "data" / "manual.json"      # hand-added series / overrides
OUT = ROOT / "docs" / "data" / "library.json"
REL = ROOT / "docs" / "data" / "releases.json"


def covers(e):
    """Cover picture and a backup. MangaDex blocks its pictures on other websites (Dec 2026), so MangaUpdates
    and AniList pictures come first and MangaDex's is only a last resort."""
    md = lambda u: bool(u) and "mangadex.org" in u
    c = [u for u in (e.get("cover") if not md(e.get("cover")) else None, e.get("mu_cover"), e.get("al_cover"), e.get("cover")) if u]
    c = list(dict.fromkeys(c))
    return (c + [None, None])[:2]


def join_same(entries, same):
    """One series imported twice (different sites use different names) becomes one entry: the extra entry's site links and
    reading progress move to the one that stays, and its id is remembered so the site can move your own marks over too."""
    by = {}
    for e in entries:
        by.setdefault(e.get("id") or key(e), e)
    gone = set()
    for old, keep in same.items():
        a, b = by.get(old), by.get(keep)
        if not a or not b or a is b:
            continue
        for site, link in (a.get("sources") or {}).items():
            have = b.setdefault("sources", {}).get(site)
            if not have:
                b["sources"][site] = link
            elif link.get("url") and link["url"] != have.get("url"):
                have["also"] = sorted(set((have.get("also") or []) + (link.get("also") or []) + [link["url"]]))
        for f in ("last_read", "latest"):
            v = [x for x in (num(a.get(f)), num(b.get(f))) if x is not None]
            b[f] = max(v) if v else None
        b["progress_known"] = bool(a.get("progress_known") or b.get("progress_known"))
        b["merged"] = (b.get("merged") or []) + [old]
        gone.add(id(a))
    return [e for e in entries if id(e) not in gone]


def num(v):
    m = re.search(r"(\d+(?:\.\d+)?)", str(v or ""))
    return float(m.group(1)) if m else None


def key(e):
    if e.get("md_id"):
        return "md-" + e["md_id"][:8]
    if e.get("mu_id"):
        return "mu-" + str(e["mu_id"])
    return "x-" + re.sub(r"[^a-z0-9]+", "-", (e.get("title") or "").lower()).strip("-")[:40]


def kind(e):
    c = e.get("country") or {"ja": "JP", "ko": "KR", "zh": "CN", "zh-hk": "CN"}.get(e.get("lang") or "", "")
    return {"JP": "manga", "KR": "manhwa", "CN": "manhua", "TW": "manhua"}.get(c, "")


def status(e):
    s = (e.get("al_status") or e.get("status") or "").lower()
    if e.get("mu_completed") or s in ("finished", "completed"):
        return "finished"
    if s in ("hiatus",):
        return "hiatus"
    if s in ("cancelled",):
        return "cancelled"
    if s in ("not_yet_released",):
        return "upcoming"
    return "ongoing" if s else ""


def adaptations(e):
    """Anime and light novel versions, from AniList's relations of the manga."""
    rel = e.get("al_relations") or []
    anime = [r for r in rel if r.get("type") == "ANIME" and r.get("rel") in ("ADAPTATION", "ALTERNATIVE", "SPIN_OFF", "SOURCE", "PARENT", "SEQUEL", "PREQUEL", "SIDE_STORY", "OTHER")]
    main_anime = [r for r in anime if r.get("rel") == "ADAPTATION" and r.get("format") in ("TV", "TV_SHORT", "ONA", "MOVIE")] or \
                 [r for r in anime if r.get("format") in ("TV", "TV_SHORT", "ONA", "MOVIE")]
    out = {}
    if main_anime:
        st = [r.get("status") for r in main_anime]
        out["anime"] = {
            "status": "airing" if "RELEASING" in st else "announced" if "NOT_YET_RELEASED" in st else "aired",
            "seasons": sum(1 for r in main_anime if r.get("format") in ("TV", "TV_SHORT", "ONA")),
            "movies": sum(1 for r in main_anime if r.get("format") == "MOVIE"),
            "episodes": sum(r.get("episodes") or 0 for r in main_anime),
            "year": max((r.get("year") or 0) for r in main_anime) or None,
            "url": next((r.get("url") for r in sorted(main_anime, key=lambda r: r.get("year") or 0, reverse=True) if r.get("url")), None),
        }
    novel = [r for r in rel if r.get("format") == "NOVEL" and r.get("rel") in ("SOURCE", "ADAPTATION", "ALTERNATIVE", "PARENT")]
    if novel:
        out["novel"] = {"status": (novel[0].get("status") or "").lower(), "url": novel[0].get("url")}
    return out


def calm_numbers(out, meta):
    """Popularity counts and scores move a little at every check. They are taken over once a day, so that the
    library file stays the same in between and a phone doesn't download it again (400 KB) for nothing."""
    today = time.strftime("%Y-%m-%d", time.gmtime())
    meta["numbers"] = today
    try:
        old = json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    if (old.get("status") or {}).get("numbers") != today:
        return
    before = {s["id"]: s for s in old["series"]}
    for r in out:
        o = before.get(r["id"])
        if not o:
            continue
        if r["popularity"] and o.get("popularity"):
            r["popularity"] = o["popularity"]
        was = o.get("rating") or {}
        r["rating"] = {k: (was[k] if v is not None and was.get(k) is not None else v) for k, v in r["rating"].items()}


def main():
    full = json.loads(FULL.read_text(encoding="utf-8"))["series"]
    extra = json.loads(EXTRA.read_text(encoding="utf-8")) if EXTRA.exists() else {"series": [], "overrides": {}}
    out, rel_seed, seen = [], {}, set()
    removed = set(extra.get("removed", []))
    for e in join_same(full + extra.get("series", []), extra.get("same", {})):
        k = e.get("id") or key(e)
        if k in removed or k in seen:
            continue
        seen.add(k)
        e.update(extra.get("overrides", {}).get(k, {}))
        for site_name, link in (extra.get("attach", {}).get(k) or {}).items():   # site links added by "Add all"
            have = e.setdefault("sources", {}).get(site_name)
            if not have:
                e["sources"][site_name] = link
            elif link.get("url") and link["url"] != have.get("url"):   # a second page for the same series on that site
                e["sources"][site_name] = {**have, "also": sorted(set((have.get("also") or []) + [link["url"]]))}
        title = e.get("al_title_en") or e.get("en_title") or e.get("title")
        src = {name: {kk: vv for kk, vv in s.items() if kk in ("url", "last_read", "latest", "shelf", "also") and vv not in (None, "", [])}
               for name, s in (e.get("sources") or {}).items() if s.get("url")}
        rec = {
            "id": k, "title": title, "orig": e.get("title") if e.get("title") != title else None,
            "alt": [a for a in (e.get("alt") or [])[:8] if a and a.isascii()][:4],
            "cover": covers(e)[0], "cover2": covers(e)[1], "kind": kind(e), "status": status(e),
            "year": e.get("year") or e.get("mu_year"),
            "genres": list(dict.fromkeys((e.get("mu_genres") or []) + (e.get("al_genres") or []) or (e.get("tags") or [])))[:8],
            "tags": list(dict.fromkeys((e.get("al_tags") or []) + [t for t in (e.get("tags") or []) if t not in ("Long Strip", "Full Color", "Web Comic", "Official Colored")]))[:12],
            "desc": (e.get("description") or "")[:400],
            "rating": {"mu": e.get("mu_rating"), "al": e.get("al_score"), "md": round(e["md_rating"], 2) if e.get("md_rating") else None},
            "md_id": e.get("md_id"), "mu_id": e.get("mu_id"), "al_id": e.get("al_id"),
            "links": {"mangadex": f"https://mangadex.org/title/{e['md_id']}" if e.get("md_id") else None,
                      "mangaupdates": e.get("mu_url"), "anilist": e.get("al_url")},
            "sources": src,
            "official": [{"site": l["site"], "url": l["url"], **({"lang": l["lang"]} if l.get("lang") else {})} for l in (e.get("official") or [])],
            **({"merged": e["merged"]} if e.get("merged") else {}),
            "chapters": num(e.get("latest")), "volumes": e.get("al_volumes"), "popularity": e.get("al_popularity") or e.get("md_follows"),
            **adaptations(e),
            "imported_last_read": e.get("last_read"),
            "progress_known": bool(e.get("progress_known")),
            # where progress starts: what MangaDex / mgeko / Weeb Central say you have read; only assume caught up if nothing is known
            "start": (num(e.get("last_read")) or 0) if e.get("progress_known") else (num(e.get("latest")) or 0),
        }
        out.append(rec)
        latest = num(e.get("latest"))
        if latest:
            mdl = e.get("md_latest") or {}
            exact = mdl.get("chapter") and num(mdl.get("chapter")) == latest
            rel_seed[k] = {"latest": latest, "chapter": str(latest).rstrip("0").rstrip("."), "date": mdl.get("date") if exact else None,
                           "group": mdl.get("group") if exact else None, "url": mdl.get("url") if exact else None,
                           "exact": bool(exact), "history": []}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    details = {r["id"]: {"desc": r.pop("desc"), "genres": r["genres"]} for r in out}   # loaded only when a series is opened
    (OUT.parent / "details.json").write_text(json.dumps(details, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with_al = [e for e in full if e.get("al_id")]
    meta = {"anilist": {"done": sum(1 for e in with_al if e.get("al_refreshed")), "total": len(with_al)}}
    calm_numbers(out, meta)
    OUT.write_text(json.dumps({"series": out, "status": meta}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if REL.exists():   # keep what the release checker already found, only fill gaps
        rel = json.loads(REL.read_text(encoding="utf-8"))
        for old, keep in extra.get("same", {}).items():   # joined entries: keep the newest of what was found for either
            a, b = rel["series"].pop(old, None), rel["series"].get(keep)
            if a and keep in rel_seed:
                best = a if not b or (a.get("latest") or 0) > (b.get("latest") or 0) else b
                sites = dict((b or {}).get("sites") or {})
                for s, n in (a.get("sites") or {}).items():
                    sites[s] = max(n, sites.get(s) or 0)
                rel["series"][keep] = {**best, **({"sites": sites} if sites else {})}
        for k, v in rel_seed.items():
            cur = rel["series"].get(k)
            if not cur or (cur.get("latest") or 0) < v["latest"]:
                rel["series"][k] = {**v, "history": (cur or {}).get("history", [])}
    else:
        rel = {"checked": None, "series": rel_seed}
    REL.write_text(json.dumps(rel, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(out), "series written")


if __name__ == "__main__":
    main()
