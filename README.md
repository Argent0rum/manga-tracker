# Next Chapter

My manga / manhwa / manhua tracker: **https://argent0rum.github.io/manga-tracker/**

- **New chapters** – GitHub checks every hour from about 06:50 to 01:40 Riga time (MangaUpdates, MangaDex, and your pages on Weeb Central, mgeko and Mangakakalot). The ↻ **Check now** button starts a check straight away.
- **Read** – opens your page for that series on your first site that has it (Comix → MangaDex → Weeb Central → mgeko → Mangakakalot → Comick by default, order set in Settings); if another of your sites is known to have a later chapter, that one wins. One chapter behind with a direct link → opens that chapter. Opening a chapter marks it read.
- **Progress** – saved in the browser, and on AniList once connected (Settings).
- **My lists** – Reading / Plan to read / On hold / Completed / Dropped, favourites, your own score (1–10) and notes, per series.
- **Library filters** – genre, tag, status, release pace, anime / novel, length, site; sort by length, year, popularity, your score or recently read.
- **Release pace** – how often chapters usually come, when the next is expected, and a "possibly on hiatus" flag.
- **Anime / novel** – whether the series has an anime (aired, airing or announced) or a novel, from AniList.
- **Reading stats** – chapters per week and month, streak, lists, genres you read most.
- **Find → For you** – suggestions from what you rate highly, favourite or read most.
- **Phone and PC sync** – progress, lists, scores, favourites and notes stay the same on every connected device (Settings). Saved encrypted in a secret gist in your own GitHub account; the newest change to each mark wins (`docs/devsync.js`).
- **Taste map** – everything you've read (and, with AniList connected, watched) on one map where similar works sit together; bigger, brighter dots for higher scores. Filters for manga / anime, status, score and time; a plain-language taste profile, what you tend to drop, blind spots, "try something new" picks with an adventurousness slider, and taste over time. Worked out in your browser only (`docs/taste.js`): your scores, lists and AniList data are never uploaded.

## Files
- `import/sources.json` – the lists read from MangaDex, Weeb Central, mgeko, Comix, Mangakakalot, Comick and ManhuaRMTL.
- `data/library.json` – merged library (built by the "Build library" action, which also refreshes `docs/data`).
- `data/manual.json` – hand fixes and extra series.
- `docs/` – the website; `docs/data/releases.json` is updated by the "Check releases" action.

## Adding a series
Add it to `data/manual.json` under `series` (title, `mu_id` from its MangaUpdates page, and `sources` with your link), then run `python scripts/make_site_data.py` — or just ask Claude.
