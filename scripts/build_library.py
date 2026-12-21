"""One-off (re-runnable) import: turns the lists read from MangaDex, WeebCentral and mgeko
(import/sources.json) into one merged library (data/library.json).

For every series it finds the MangaDex entry, the MangaUpdates entry and the AniList entry,
plus rating, status, cover and the latest chapter. Runs in GitHub Actions ("Build library").
"""
import difflib
import json
import re
import sys
import time
import unicodedata
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "import" / "sources.json"
OUT = ROOT / "data" / "library.json"
REPORT = ROOT / "data" / "import_report.json"
MD = "https://api.mangadex.org"
MU = "https://api.mangaupdates.com/v1"
AL = "https://graphql.anilist.co"
UA = {"User-Agent": "manga-tracker (github.com/Argent0rum/manga-tracker)"}
RATINGS = ["safe", "suggestive", "erotica", "pornographic"]

S = requests.Session()
S.headers.update(UA)
_last = {}


def throttle(key, gap):
    t = time.time() - _last.get(key, 0)
    if t < gap:
        time.sleep(gap - t)
    _last[key] = time.time()


def get(url, key, gap, **kw):
    for attempt in range(5):
        throttle(key, gap)
        try:
            r = S.get(url, timeout=40, **kw)
            if r.status_code == 429:
                time.sleep(10 * (attempt + 1)); continue
            if r.status_code >= 500:
                time.sleep(5 * (attempt + 1)); continue
            return r
        except requests.RequestException:
            time.sleep(5 * (attempt + 1))
    return None


def post(url, key, gap, **kw):
    for attempt in range(5):
        throttle(key, gap)
        try:
            r = S.post(url, timeout=40, **kw)
            if r.status_code == 429:
                time.sleep(10 * (attempt + 1)); continue
            if r.status_code >= 500:
                time.sleep(5 * (attempt + 1)); continue
            return r
        except requests.RequestException:
            time.sleep(5 * (attempt + 1))
    return None


def norm(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def sim(a, b):
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0
    if a == b:
        return 1
    r = difflib.SequenceMatcher(None, a, b).ratio()
    if len(a) >= 12 and (b.startswith(a) or a.startswith(b)):   # truncated titles
        r = max(r, 0.92)
    return r


def first_title(d):
    if not d:
        return ""
    return d.get("en") or d.get("ja-ro") or d.get("ko-ro") or d.get("zh-ro") or next(iter(d.values()), "")


# ---------------- MangaDex
def md_parse(m):
    a = m["attributes"]
    alts = [v for t in a.get("altTitles", []) for v in t.values()]
    cover = next((r["attributes"]["fileName"] for r in m.get("relationships", []) if r["type"] == "cover_art" and r.get("attributes")), None)
    return {
        "md_id": m["id"], "title": first_title(a.get("title")), "alt": alts[:25],
        "en_title": next((t["en"] for t in a.get("altTitles", []) if "en" in t), None),
        "links": a.get("links") or {}, "status": a.get("status"), "year": a.get("year"),
        "lang": a.get("originalLanguage"), "md_last_chapter": a.get("lastChapter") or None,
        "tags": [t["attributes"]["name"].get("en") for t in a.get("tags", [])][:12],
        "description": (a.get("description") or {}).get("en", "")[:600],
        "cover": f"https://uploads.mangadex.org/covers/{m['id']}/{cover}.256.jpg" if cover else None,
        "content_rating": a.get("contentRating"),
    }


def md_by_ids(ids):
    out = {}
    for i in range(0, len(ids), 100):
        chunk = ids[i:i + 100]
        params = [("ids[]", x) for x in chunk] + [("limit", 100), ("includes[]", "cover_art")] + [("contentRating[]", c) for c in RATINGS]
        r = get(f"{MD}/manga", "md", 0.25, params=params)
        if r is not None and r.ok:
            for m in r.json()["data"]:
                out[m["id"]] = md_parse(m)
    return out


def md_stats(ids):
    out = {}
    for i in range(0, len(ids), 100):
        r = get(f"{MD}/statistics/manga", "md", 0.25, params=[("manga[]", x) for x in ids[i:i + 100]])
        if r is not None and r.ok:
            for k, v in r.json().get("statistics", {}).items():
                out[k] = {"md_rating": (v.get("rating") or {}).get("bayesian"), "md_follows": v.get("follows")}
    return out


def md_search(title):
    params = [("title", title), ("limit", 8), ("includes[]", "cover_art"), ("order[relevance]", "desc")] + [("contentRating[]", c) for c in RATINGS]
    r = get(f"{MD}/manga", "md", 0.25, params=params)
    if r is None or not r.ok:
        return None, 0
    best, score = None, 0
    for m in r.json()["data"]:
        p = md_parse(m)
        s = max([sim(title, p["title"])] + [sim(title, x) for x in p["alt"]])
        if s > score:
            best, score = p, s
    return best, score


def md_latest_chapter(md_id):
    params = [("translatedLanguage[]", "en"), ("order[chapter]", "desc"), ("limit", 1), ("includes[]", "scanlation_group")] + [("contentRating[]", c) for c in RATINGS]
    r = get(f"{MD}/manga/{md_id}/feed", "md", 0.25, params=params)
    if r is None or not r.ok or not r.json().get("data"):
        return None
    c = r.json()["data"][0]
    a = c["attributes"]
    grp = next((g["attributes"]["name"] for g in c.get("relationships", []) if g["type"] == "scanlation_group" and g.get("attributes")), None)
    return {"chapter": a.get("chapter"), "date": a.get("publishAt") or a.get("readableAt"), "group": grp,
            "url": a.get("externalUrl") or f"https://mangadex.org/chapter/{c['id']}"}


# ---------------- MangaUpdates
def mu_id_from_link(v):
    v = str(v or "").strip()
    if not v:
        return None
    if re.fullmatch(r"\d{1,6}", v):      # old-style id, can't be converted
        return None
    try:
        return int(v, 36)
    except ValueError:
        return None


def mu_series(sid):
    r = get(f"{MU}/series/{sid}", "mu", 1.0)
    if r is None or not r.ok:
        return None
    d = r.json()
    return {"mu_id": d.get("series_id"), "mu_url": d.get("url"), "mu_title": d.get("title"),
            "mu_rating": d.get("bayesian_rating"), "mu_latest": d.get("latest_chapter"),
            "mu_status": d.get("status"), "mu_completed": d.get("completed"), "mu_type": d.get("type"),
            "mu_year": d.get("year"), "mu_genres": [g.get("genre") for g in d.get("genres", [])][:10],
            "mu_cover": (d.get("image") or {}).get("url", {}).get("original"),
            "mu_alt": [a.get("title") for a in d.get("associated", [])][:25]}


def mu_search(title):
    r = post(f"{MU}/series/search", "mu", 1.0, json={"search": title, "perpage": 8})
    if r is None or not r.ok:
        return None, 0
    best, score = None, 0
    for res in r.json().get("results", []):
        rec = res.get("record", {})
        s = max(sim(title, rec.get("title")), sim(title, res.get("hit_title")))
        if s > score:
            best, score = rec.get("series_id"), s
    return best, score


# ---------------- AniList
# external links that are not places to read the series
NOT_READING = {"Twitter", "X", "Instagram", "YouTube", "Facebook", "TikTok", "Official Site", "Wikipedia", "Pixiv", "Fanbox", "Patreon",
               "Weibo", "Bilibili Space", "Discord", "Reddit", "Threads", "Bluesky", "Amazon", "BookWalker", "Kindle"}
AL_DEADLINE = [None]   # AniList lookups give up after this many seconds in one run, keeping what they have


def al_post(q, budget=1500):
    """One AniList query. Waits as long as AniList asks when it is busy (429); gives up after 3 tries or when the run's AniList time is used up."""
    if AL_DEADLINE[0] is None:
        AL_DEADLINE[0] = time.time() + budget
    for attempt in range(3):
        if time.time() > AL_DEADLINE[0]:
            return None
        throttle("al", 2.2)
        try:
            r = S.post(AL, json={"query": q}, timeout=(10, 25))
        except Exception as ex:
            print("AniList:", type(ex).__name__, file=sys.stderr); time.sleep(5); continue
        if r.status_code != 200:
            print("AniList: HTTP", r.status_code, r.headers.get("Retry-After"), file=sys.stderr, flush=True)
        if r.status_code == 429:
            time.sleep(min(90, int(r.headers.get("Retry-After") or 60))); continue
        try:
            return r.json() or {}
        except Exception:
            return None
    return None


def al_media(ids):
    out = {}
    ids = [int(i) for i in ids if str(i).isdigit()]
    main_q = lambda x: (f'm{x}: Media(id: {x}, type: MANGA) {{ id averageScore popularity status chapters volumes countryOfOrigin siteUrl genres '
                        f'tags {{ name rank isMediaSpoiler }} title {{ english romaji }} coverImage {{ large }} '
                        f'relations {{ edges {{ relationType node {{ id type format status episodes siteUrl startDate {{ year }} title {{ english romaji }} }} }} }} }}')
    for i in range(0, len(ids), 10):
        j = al_post("query {" + " ".join(main_q(x) for x in ids[i:i + 10]) + "}")
        if j and j.get("errors") and not any((j.get("data") or {}).values()):
            print("AniList details query:", str(j["errors"])[:300], file=sys.stderr)
        data = (j or {}).get("data") or {}
        for v in data.values():
            if v:
                out[v["id"]] = {"al_id": v["id"], "al_score": v.get("averageScore"), "al_status": v.get("status"),
                                "al_chapters": v.get("chapters"), "al_volumes": v.get("volumes"), "al_url": v.get("siteUrl"),
                                "country": v.get("countryOfOrigin"), "al_popularity": v.get("popularity"),
                                "al_title_en": (v.get("title") or {}).get("english"), "al_genres": v.get("genres") or [],
                                "al_cover": (v.get("coverImage") or {}).get("large"),
                                "al_tags": [t["name"] for t in (v.get("tags") or []) if (t.get("rank") or 0) >= 60 and not t.get("isMediaSpoiler")][:12],
                                "al_relations": [{"rel": e.get("relationType"), "type": (e.get("node") or {}).get("type"), "format": (e.get("node") or {}).get("format"),
                                                  "status": (e.get("node") or {}).get("status"), "episodes": (e.get("node") or {}).get("episodes"),
                                                  "year": ((e.get("node") or {}).get("startDate") or {}).get("year"), "url": (e.get("node") or {}).get("siteUrl"),
                                                  "title": ((e.get("node") or {}).get("title") or {}).get("english") or ((e.get("node") or {}).get("title") or {}).get("romaji")}
                                                 for e in ((v.get("relations") or {}).get("edges") or [])
                                                 if (e.get("node") or {}).get("type") == "ANIME" or (e.get("node") or {}).get("format") == "NOVEL"]}
    got = [x for x in ids if x in out]
    for i in range(0, len(got), 25):   # official links, in a separate light query so a problem here can't cost the rest
        j = al_post("query {" + " ".join(f"m{x}: Media(id: {x}, type: MANGA) {{ id externalLinks {{ site url type language }} }}" for x in got[i:i + 25]) + "}")
        if j and j.get("errors") and i == 0:
            print("AniList links query:", str(j["errors"])[:300], file=sys.stderr)
        for v in ((j or {}).get("data") or {}).values():
            if v and v["id"] in out:
                out[v["id"]]["al_links"] = [{"site": l.get("site"), "url": l.get("url"), "lang": l.get("language")} for l in (v.get("externalLinks") or [])
                                            if l.get("url") and l.get("type") != "SOCIAL" and l.get("site") not in NOT_READING]
    print(f"AniList: details for {len(out)}/{len(ids)}", file=sys.stderr)
    return out


def al_search(title):
    q = "query($s:String){ Page(perPage:5){ media(search:$s, type:MANGA){ id title { english romaji native } synonyms } } }"
    throttle("al", 1.5)
    try:
        r = S.post(AL, json={"query": q, "variables": {"s": title}}, timeout=40)
        media = r.json()["data"]["Page"]["media"]
    except Exception:
        return None
    best, score = None, 0
    for m in media:
        names = [m["title"].get("english"), m["title"].get("romaji")] + (m.get("synonyms") or [])
        s = max(sim(title, n) for n in names if n) if any(names) else 0
        if s > score:
            best, score = m["id"], s
    return best if score >= 0.88 else None


# ---------------- helpers for the source lists
SLUG_JUNK = re.compile(r"-(mg\d*|mx\d*|g|c|s|young|asd|kenasd|dieasd|sop|gnn|li|okxdz|frjzo|\d{3,5}|[a-z]{1,2}\d{1,3}[a-z]*|manhwa|manhwa-\d+)$")


def slug_title(slug):
    s = slug
    for _ in range(2):
        s = SLUG_JUNK.sub("", s)
    return s.replace("-", " ").strip()


def chap_num(v):
    m = re.search(r"(\d+(?:\.\d+)?)", "" if v is None else str(v))   # 0 is a real value (not started)
    return float(m.group(1)) if m else None


def main():
    src = json.loads(SRC.read_text(encoding="utf-8"))
    report = {"unmatched": [], "low_confidence": []}
    lib = {}   # key -> entry

    # 1) MangaDex library
    md_ids = [x["md_id"] for x in src["mangadex"]]
    md_lr = {x["md_id"]: x.get("last_read") for x in src["mangadex"]}
    md = md_by_ids(md_ids)
    for mid in md_ids:
        e = md.get(mid)
        if not e:
            report["unmatched"].append({"source": "mangadex", "md_id": mid}); continue
        e["sources"] = {"mangadex": {"url": f"https://mangadex.org/title/{mid}", "shelf": "reading", "last_read": md_lr.get(mid)}}
        lib["md:" + mid] = e
    print(f"MangaDex: {len(md)}/{len(md_ids)}")

    names = {}   # normalised title -> key

    def index(k):
        e = lib[k]
        for n in [e.get("title"), e.get("en_title")] + list(e.get("alt", [])):
            n = norm(n)
            if n and n not in names:
                names[n] = k

    for k in list(lib):
        index(k)

    def lookup(title):
        n = norm(title)
        if n in names:
            return names[n]
        close = difflib.get_close_matches(n, list(names), n=1, cutoff=0.9)
        return names[close[0]] if close else None

    def attach(title, source_key, payload):
        k0 = lookup(title)
        if k0:
            lib[k0]["sources"][source_key] = payload
            return
        found, score = md_search(title)
        if found and score >= 0.82:
            k = "md:" + found["md_id"]
            if k in lib:
                lib[k]["sources"][source_key] = payload
            else:
                found["sources"] = {source_key: payload}
                lib[k] = found
                index(k)
            if score < 0.9:
                report["low_confidence"].append({"source": source_key, "title": title, "matched": found["title"], "score": round(score, 2)})
            return
        mu, mscore = mu_search(title)
        if mu and mscore >= 0.85:
            k = f"mu:{mu}"
            lib.setdefault(k, {"title": title, "alt": [], "links": {}, "mu_id": mu, "sources": {}})["sources"][source_key] = payload
            index(k)
            return
        k = "x:" + norm(title)
        lib.setdefault(k, {"title": title, "alt": [], "links": {}, "sources": {}})["sources"][source_key] = payload
        index(k)
        report["unmatched"].append({"source": source_key, "title": title})

    # 2) WeebCentral (has reading progress)
    for w in src["weebcentral"]:
        attach(w["title"], "weebcentral", {"url": f"https://weebcentral.com/series/{w['wc_id']}", "latest": w["latest"],
                                          "last_read": {"None": "0", "?": None}.get(w["last_read"], w["last_read"])})   # Weeb Central "None" = not started
    print("WeebCentral done")

    # 3) mgeko
    for g in src["mgeko"]:
        t = g.get("title") or slug_title(g["slug"])
        if not g.get("title") and re.fullmatch(r"manga [a-z0-9]+", t) or len(t) < 3:
            lib.setdefault("mg:" + g["slug"], {"title": g["slug"], "alt": [], "links": {}, "sources": {}})["sources"]["mgeko"] = {"url": f"https://www.mgeko.cc/manga/{g['slug']}/", "latest": g["latest"], "last_read": g.get("last_read")}
            report["unmatched"].append({"source": "mgeko", "title": g["slug"]}); continue
        attach(t, "mgeko", {"url": f"https://www.mgeko.cc/manga/{g['slug']}/", "latest": g["latest"], "last_read": g.get("last_read")})
    print("mgeko done")

    # 4) comix (gives MangaDex / MangaUpdates / AniList ids directly), mangakakalot, comick
    def by_hint(h):
        """'md-1234abcd' / 'mu-123' ids from the previous library (lists read in the browser were matched against it)."""
        if not h:
            return None
        if h.startswith("md-"):
            return next((k for k in lib if k.startswith("md:" + h[3:])), None)
        if h.startswith("mu-"):
            k = "mu:" + h[3:]
            return k if k in lib else next((k2 for k2, e in lib.items() if str(e.get("mu_id")) == h[3:]), None)
        return None

    def hint_links(k, mu=None, al=None):
        links = lib[k].setdefault("links", {})
        if mu and not links.get("mu"):
            links["mu"] = mu
        if al and not str(links.get("al", "")).isdigit():
            links["al"] = str(al)

    cx = src.get("comix", [])
    missing = [x["md_id"] for x in cx if x.get("md_id") and "md:" + x["md_id"] not in lib]
    for mid, e in md_by_ids(missing).items():
        e["sources"] = {}
        lib["md:" + mid] = e
        index("md:" + mid)
    for x in cx:
        payload = {"url": f"https://comix.li/title/{x['slug']}", "latest": x.get("latest"), "last_read": x.get("last_read"), "shelf": x.get("shelf")}
        k = "md:" + x["md_id"] if x.get("md_id") and "md:" + x["md_id"] in lib else None
        if k:
            lib[k]["sources"]["comix"] = payload
        else:
            attach(x["title"], "comix", payload)
            k = lookup(x["title"])
        if k:
            hint_links(k, x.get("mu"), x.get("al"))
    print("comix done")

    for x in src.get("mangakakalot", []):
        slug = x.get("slug")
        payload = {"url": f"https://www.mangakakalot.gg/manga/{slug}" if slug else None, "last_read": x.get("last_read")}
        k = by_hint(x.get("lib"))
        if k:
            if slug:
                lib[k]["sources"]["mangakakalot"] = payload
            continue
        if slug:
            attach(x.get("title") or slug_title(slug), "mangakakalot", payload)
    print("mangakakalot done")

    for x in src.get("comick", []):
        payload = {"url": f"https://comick.dev/comic/{x['slug']}", "shelf": x.get("shelf")}
        k = by_hint(x.get("lib"))
        if k:
            lib[k]["sources"]["comick"] = payload
            continue
        title = x.get("title") or slug_title(x["slug"])
        k0 = lookup(title) or (lookup(x["alt"]) if x.get("alt") else None)
        if k0:
            lib[k0]["sources"]["comick"] = payload
        else:
            attach(x.get("alt") or title, "comick", payload)
    print("comick done")

    for x in src.get("manhuarmtl", []):   # machine translations: often far ahead of the scanlations
        attach(x["title"], "manhuarmtl", {"url": f"https://manhuarmtl.com/manga/{x['slug']}/", "latest": x.get("latest"), "last_read": x.get("last_read")})
    print("manhuarmtl done")

    # 5) enrich: MangaDex stats + latest English chapter, MangaUpdates, AniList
    prev = {}
    if OUT.exists():
        for e in json.loads(OUT.read_text(encoding="utf-8")).get("series", []):
            for kk in ([e.get("md_id")] if e.get("md_id") else []) + [norm(e.get("title"))]:
                if kk:
                    prev.setdefault(kk, e)
    for e in lib.values():
        old = prev.get(e.get("md_id")) or prev.get(norm(e.get("title")))
        if old:
            for f in ("mu_id", "al_id"):
                if not e.get(f) and old.get(f):
                    e[f] = old[f]
            if old.get("al_id") and old.get("al_id") == e.get("al_id"):   # keep last time's AniList details if AniList is slow this run
                for f, v in old.items():
                    if (f.startswith("al_") or f == "al_refreshed") and f not in e:
                        e[f] = v
    mids = [e["md_id"] for e in lib.values() if e.get("md_id")]
    stats = md_stats(mids)
    al_ids = set()
    for k, e in lib.items():
        if e.get("md_id"):
            e.update(stats.get(e["md_id"], {}))
            e["md_latest"] = md_latest_chapter(e["md_id"])
        links = e.get("links") or {}
        if not e.get("mu_id"):
            e["mu_id"] = mu_id_from_link(links.get("mu"))
        if not e.get("mu_id"):
            sid, sc = mu_search(e.get("en_title") or e["title"])
            if sid and sc >= 0.88:
                e["mu_id"] = sid
        if e.get("mu_id"):
            e.update({k2: v for k2, v in (mu_series(e["mu_id"]) or {}).items() if v is not None})
        if str(links.get("al", "")).isdigit():
            e["al_id"] = int(links["al"])
        if not e.get("al_id"):
            e["al_id"] = al_search(e.get("en_title") or e["title"])
        if e.get("al_id"):
            al_ids.add(e["al_id"])
    al = al_media(sorted(al_ids))
    for e in lib.values():
        if e.get("al_id") in al:
            e.update(al[e["al_id"]])

    # 6) derived fields: latest known chapter, progress, how far behind
    for e in lib.values():
        cands = [chap_num(e.get("mu_latest")), chap_num((e.get("md_latest") or {}).get("chapter")), chap_num(e.get("md_last_chapter"))]
        cands += [chap_num(s.get("latest")) for s in e["sources"].values()]
        cands = [c for c in cands if c]
        e["latest"] = max(cands) if cands else None
        reads = [chap_num(s.get("last_read")) for s in e["sources"].values() if s.get("last_read") is not None]
        reads = [r for r in reads if r is not None]
        e["last_read"] = max(reads) if reads else None
        e["progress_known"] = bool(reads)   # MangaDex read markers, mgeko "continue" chapter, Weeb Central last read
        if e["progress_known"] and e["latest"]:
            e["behind"] = round(e["latest"] - (e["last_read"] or 0), 1)
        # official places to read it (backup if the reading sites get taken down): AniList's links + MangaDex's official English / raw links
        off, seen = [], set()
        for l in e.get("al_links") or []:
            if l["url"] not in seen:
                seen.add(l["url"]); off.append({"site": l["site"], "url": l["url"], "lang": l.get("lang")})
        ml = e.get("links") or {}
        for key, site, lang in (("engtl", "Official English", "English"), ("raw", "Original (raw)", None)):
            u = ml.get(key)
            if u and u.startswith("http") and u not in seen:
                seen.add(u); off.append({"site": site, "url": u, "lang": lang})
        e["official"] = sorted(off, key=lambda l: (l.get("lang") not in (None, "English"), l.get("lang") != "English"))[:6]
        e.pop("links", None)

    OUT.parent.mkdir(exist_ok=True)
    entries = sorted(lib.values(), key=lambda x: norm(x.get("title")))
    OUT.write_text(json.dumps({"generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "series": entries}, ensure_ascii=False, indent=1), encoding="utf-8")
    report["counts"] = {"series": len(entries), "with_mu": sum(1 for e in entries if e.get("mu_id")), "with_al": sum(1 for e in entries if e.get("al_id")),
                        "with_md": sum(1 for e in entries if e.get("md_id"))}
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report["counts"]))


if __name__ == "__main__":
    main()
