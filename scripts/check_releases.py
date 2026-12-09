"""Looks for new chapters of everything in the library and records them in docs/data/releases.json.

Sources (no login needed):
  * MangaUpdates "today's releases" list: who released which chapter (scanlation groups and official).
  * MangaDex chapter feed: exact chapter links for chapters hosted or linked on MangaDex.
  * Your own series pages on Weeb Central, mgeko and Mangakakalot: chapters only those sites have.
    (Comix, Comick and ManhuaRMTL refuse automatic visitors; the Sync bookmark covers them.)
Runs every two hours in GitHub Actions ("Check releases").
"""
import json
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "docs" / "data" / "library.json"
REL = ROOT / "docs" / "data" / "releases.json"
GROUPS = ROOT / "data" / "groups.json"
MD = "https://api.mangadex.org"
MU = "https://api.mangaupdates.com/v1"
RATINGS = ["safe", "suggestive", "erotica", "pornographic"]
SITES = {"comix": "https://comix.li/", "mangadex": "https://mangadex.org/", "weebcentral": "https://weebcentral.com/", "mgeko": "https://www.mgeko.cc/",
         "mangakakalot": "https://www.mangakakalot.gg/", "comick": "https://comick.dev/", "manhuarmtl": "https://manhuarmtl.com/"}
S = requests.Session()
S.headers["User-Agent"] = "manga-tracker (github.com/Argent0rum/manga-tracker)"


def req(method, url, **kw):
    for attempt in range(4):
        try:
            r = S.request(method, url, timeout=40, **kw)
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(8 * (attempt + 1)); continue
            return r
        except requests.RequestException:
            time.sleep(8 * (attempt + 1))
    return None


def num(v):
    m = re.search(r"(\d+(?:\.\d+)?)", str(v or ""))
    return float(m.group(1)) if m else None


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def add_release(state, key, rel):
    """Keep the newest chapter per series plus a short history."""
    s = state.setdefault(key, {"history": []})
    n = num(rel.get("chapter"))
    if n is None:
        return False
    seen = {(h.get("chapter"), h.get("group")) for h in s["history"]}
    if (rel.get("chapter"), rel.get("group")) in seen:
        # upgrade the link if we now have an exact one
        for h in s["history"]:
            if h.get("chapter") == rel.get("chapter") and h.get("group") == rel.get("group") and rel.get("exact") and not h.get("exact"):
                h.update(rel)
        return False
    s["history"].insert(0, rel)
    s["history"] = sorted(s["history"], key=lambda h: (num(h.get("chapter")) or 0, h.get("date") or ""), reverse=True)[:12]
    top = s["history"][0]
    s.update({"latest": num(top["chapter"]), "chapter": top["chapter"], "date": top.get("date"), "group": top.get("group"),
              "url": top.get("url"), "exact": top.get("exact", False)})
    return True


SITE_NAMES = {"weebcentral": "Weeb Central", "mgeko": "mgeko", "mangakakalot": "Mangakakalot"}
BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"


def fmt(n):
    return str(int(n)) if float(n).is_integer() else str(n)


def page_weebcentral(html, url):
    m = re.search(r'href="((?:https://weebcentral\.com)?/chapters/[A-Z0-9]+)"(.{0,1500}?)(?:Chapter|Episode)\s*([\d.]+)', html, re.S)
    if not m:
        return None
    t = re.search(r'datetime="([^"]+)"', html[m.end():m.end() + 1500])
    link = m.group(1) if m.group(1).startswith("http") else "https://weebcentral.com" + m.group(1)
    return {"chapter": float(m.group(3)), "url": link, "date": (t.group(1)[:19] + "Z") if t else None}


def page_mgeko(html, url):
    slug = url.rstrip("/").split("/")[-1]
    nums = [(float(n.replace("-", ".")), path) for path, n in re.findall(r'href="(/reader/[^"]*?' + re.escape(slug) + r'[^"]*?-chapter-([\d]+(?:[.-]\d+)?)[^"]*)"', html)]
    nums = [(n, p) for n, p in nums if n < 5000]
    if not nums:
        return None
    n, path = max(nums)
    return {"chapter": n, "url": "https://www.mgeko.cc" + path}


def page_mangakakalot(html, url):
    """Mangakakalot loads its chapter list from a small JSON API; url is that API address."""
    try:
        ch = (json.loads(html).get("data") or {}).get("chapters") or []
    except ValueError:
        return None
    if not ch:
        return None
    c = max(ch, key=lambda c: c.get("chapter_num") or 0)
    slug = url.split("/api/manga/")[1].split("/")[0]
    return {"chapter": float(c["chapter_num"]), "url": f"https://www.mangakakalot.gg/manga/{slug}/{c.get('chapter_slug')}",
            "date": (c.get("updated_at") or "")[:19] + "Z" if c.get("updated_at") else None}


PARSERS = {"weebcentral": page_weebcentral, "mgeko": page_mgeko, "mangakakalot": page_mangakakalot}


def check_site_pages(lib, budget=900):
    """Latest chapter on each of your pages on these sites. A site that keeps refusing (bot check) is skipped for this run."""
    import threading
    out, lock, end = {}, threading.Lock(), time.time() + budget

    def run(site):
        sess = requests.Session()
        sess.headers.update({"User-Agent": BROWSER_UA, "Accept-Language": "en"})
        refused = 0
        jobs = [(s["id"], src["url"]) for s in lib for k, src in (s.get("sources") or {}).items() if k == site and src.get("url")]
        if site == "mangakakalot":
            jobs = [(sid, f"https://www.mangakakalot.gg/api/manga/{u.rstrip('/').split('/')[-1]}/chapters?limit=5&offset=0") for sid, u in jobs]
        for sid, url in jobs:
            if time.time() > end or refused >= 5:
                break
            time.sleep(1.0)
            try:
                r = sess.get(url, timeout=25)
            except requests.RequestException:
                refused += 1; continue
            if r.status_code != 200 or "Just a moment" in r.text[:3000]:
                refused += 1; continue
            refused = 0
            try:
                v = PARSERS[site](r.text, url)
            except Exception:
                v = None
            if v:
                with lock:
                    out.setdefault(sid, {})[site] = v
        print(f"{site}: checked {len(jobs)} pages, refused streak {refused}", file=sys.stderr)

    ts = [threading.Thread(target=run, args=(k,)) for k in PARSERS]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    return out


def group_site(gid, cache):
    if not gid:
        return None
    k = str(gid)
    if k in cache:
        return cache[k]
    r = req("GET", f"{MU}/groups/{gid}")
    site = None
    if r is not None and r.ok:
        soc = r.json().get("social") or {}
        site = soc.get("site") or soc.get("discord") or soc.get("twitter") or r.json().get("url")
    cache[k] = site
    time.sleep(1)
    return site


def main():
    lib = json.loads(LIB.read_text(encoding="utf-8"))["series"]
    rel = json.loads(REL.read_text(encoding="utf-8")) if REL.exists() else {"checked": None, "series": {}}
    state = rel["series"]
    groups = json.loads(GROUPS.read_text(encoding="utf-8")) if GROUPS.exists() else {}
    by_mu = {s["mu_id"]: s["id"] for s in lib if s.get("mu_id")}
    by_md = {s["md_id"]: s["id"] for s in lib if s.get("md_id")}
    now = datetime.now(timezone.utc)
    since = now - timedelta(hours=30)
    if rel.get("checked"):
        since = min(since, datetime.strptime(rel["checked"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc) - timedelta(hours=6))
    new = 0

    # 1) MangaUpdates: today's releases (all of MU), keep the ones in the library
    for page in range(1, 40):
        r = req("GET", f"{MU}/releases/days", params={"page": page, "include_metadata": "true"})
        if r is None or not r.ok:
            break
        d = r.json()
        results = d.get("results", [])
        for res in results:
            rec = res.get("record", {})
            sid = (((res.get("metadata") or {}).get("series") or {}).get("series_id"))
            if sid not in by_mu:
                continue
            g = (rec.get("groups") or [{}])[0]
            url = group_site(g.get("group_id"), groups)
            if add_release(state, by_mu[sid], {"chapter": rec.get("chapter"), "volume": rec.get("volume"), "group": g.get("name"),
                                              "date": (rec.get("time_added") or {}).get("as_rfc3339") or rec.get("release_date"),
                                              "url": url, "exact": False, "via": "mangaupdates"}):
                new += 1
        if len(results) < (d.get("per_page") or 40):
            break
        time.sleep(1)

    # 2) MangaDex: English chapters since the last check, 100 series per request
    ids = list(by_md)
    for i in range(0, len(ids), 100):
        params = [("manga[]", x) for x in ids[i:i + 100]] + [("translatedLanguage[]", "en"), ("order[readableAt]", "desc"), ("limit", 100),
                  ("readableAtSince", since.strftime("%Y-%m-%dT%H:%M:%S")), ("includes[]", "scanlation_group")] + [("contentRating[]", c) for c in RATINGS]
        r = req("GET", f"{MD}/chapter", params=params)
        if r is None or not r.ok:
            continue
        for c in r.json().get("data", []):
            a = c["attributes"]
            mid = next((x["id"] for x in c.get("relationships", []) if x["type"] == "manga"), None)
            grp = next((x["attributes"]["name"] for x in c.get("relationships", []) if x["type"] == "scanlation_group" and x.get("attributes")), None)
            if mid in by_md and add_release(state, by_md[mid], {"chapter": a.get("chapter"), "volume": a.get("volume"), "group": grp or "MangaDex",
                                                                 "date": a.get("readableAt") or a.get("publishAt"),
                                                                 "url": a.get("externalUrl") or f"https://mangadex.org/chapter/{c['id']}",
                                                                 "exact": True, "via": "mangadex"}):
                new += 1
        time.sleep(0.3)

    # 3) your series' own pages on Weeb Central, mgeko and Mangakakalot (they answer automatic visitors), to catch
    #    chapters only those sites have. One request per second per site, the three sites at the same time.
    found = check_site_pages(lib)
    site_groups = set(SITE_NAMES.values())

    def known(st):   # newest chapter from MangaUpdates / MangaDex, to sanity-check the sites' own numbering
        return max([num(h.get("chapter")) or 0 for h in st.get("history", []) if h.get("group") not in site_groups] or [0])

    def sane(st, n):
        k = known(st)
        return n < 2000 and (not k or n <= k * 1.5 + 30)

    for sid, per in found.items():
        st = state.setdefault(sid, {"history": []})
        per = {k: v for k, v in per.items() if sane(st, v["chapter"])}   # odd numbering (e.g. 2014 for a chapter) is ignored
        if not per:
            continue
        st["sites"] = {**(st.get("sites") or {}), **{k: v["chapter"] for k, v in per.items()}}
        best = max(per.items(), key=lambda kv: kv[1]["chapter"])
        if best[1]["chapter"] > (st.get("latest") or 0):
            v = best[1]
            if add_release(state, sid, {"chapter": fmt(v["chapter"]), "group": SITE_NAMES[best[0]], "date": v.get("date") or iso(now),
                                        "url": v.get("url"), "exact": bool(v.get("url")), "via": best[0]}):
                new += 1
    print("site pages:", {k: sum(1 for per in found.values() if k in per) for k in SITE_NAMES})
    for sid, st in state.items():   # clean up odd site numbers recorded before this check existed
        bad = [h for h in st.get("history", []) if h.get("group") in site_groups and not sane(st, num(h.get("chapter")) or 0)]
        if bad:
            st["history"] = [h for h in st["history"] if h not in bad]
            st["sites"] = {k: v for k, v in (st.get("sites") or {}).items() if sane(st, v)}
            if st["history"]:
                top = st["history"][0]
                st.update({"latest": num(top["chapter"]), "chapter": top["chapter"], "date": top.get("date"), "group": top.get("group"),
                           "url": top.get("url"), "exact": top.get("exact", False)})

    # 4) are the reading sites still up? (a site counts as down after 3 failed checks in a row: no answer, or "gone")
    sites = rel.setdefault("sites", {})
    for name, url in SITES.items():
        ok, code = True, None
        try:
            r = S.get(url, timeout=25, allow_redirects=True)
            code = r.status_code
            ok = code not in (404, 410, 451) and code < 500
        except requests.RequestException as ex:
            ok, code = False, type(ex).__name__
        cur = sites.setdefault(name, {"fails": 0})
        cur["fails"] = 0 if ok else cur.get("fails", 0) + 1
        cur.update({"code": code, "at": iso(now), "down": cur["fails"] >= 3})

    rel["checked"] = iso(now)
    REL.write_text(json.dumps(rel, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    GROUPS.parent.mkdir(exist_ok=True)
    GROUPS.write_text(json.dumps(groups, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"{new} new releases recorded")


if __name__ == "__main__":
    sys.exit(main())
