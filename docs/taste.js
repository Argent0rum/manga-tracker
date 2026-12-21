/* Next Chapter: Taste map.
   A map of everything you've read (and, with AniList connected, watched), arranged so that similar works sit together,
   plus a plain-language taste profile, what you tend to drop, blind spots, "try something new" picks and how your
   taste changed over time.

   Privacy: all of it is worked out here, in your own browser. Your scores, lists and notes stay in this browser, and your
   AniList lists are read with your own login and kept in memory only. Nothing is uploaded or saved to GitHub.
   The only thing sent out is a request to AniList for popular titles (public information) to compare against and pick from.

   Loaded by index.html the first time the Taste map is opened; it uses the helpers index.html puts in window.NC. */
(() => {
  const NC = window.NC, { $, esc } = NC;
  const DAY = 864e5;
  const tick = () => new Promise(r => setTimeout(r, 0));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  const pct = x => Math.round(x * 100) + "%";
  const list = a => a.length <= 1 ? (a[0] || "") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

  // ---------- genres and themes
  // the same idea under different names on MangaUpdates and AniList
  const SYN = { "Sci-fi": "Sci-Fi", "School": "School Life", "Shounen Ai": "Boys' Love", "Yaoi": "Boys' Love", "Shoujo Ai": "Girls' Love", "Yuri": "Girls' Love", "Gender Bender": "Gender Bending", "Martial arts": "Martial Arts" };
  const AUD = new Set(["Shounen", "Seinen", "Shoujo", "Josei", "Kids"]);   // who it's written for: counts a little
  const WEAK = new Set(["Male Protagonist", "Female Protagonist", "Primarily Adult Cast", "Primarily Teen Cast", "Primarily Female Cast", "Primarily Male Cast", "Ensemble Cast", "Primarily Child Cast"]);
  // labels about format or content ratings, not about what a story is like
  const SKIP = new Set(["Mature", "Adult", "Hentai", "Lolicon", "Shotacon", "Smut", "Doujinshi", "Long Strip", "Web Comic", "Full Color", "Adaptation", "Award Winning", "Heterosexual",
    "4-koma", "Anthology", "Oneshot", "Official Colored", "Nudity", "Explicit", "CGI", "Full CGI", "Rotoscoping", "Stop Motion", "Flash", "Promotional", "Primarily Animal Cast"]);
  const isTheme = n => !AUD.has(n) && !WEAK.has(n);
  const GENRES = ["Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Horror", "Mahou Shoujo", "Mecha", "Music", "Mystery", "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller"];
  function featsOf(genres, tags) {   // tags: [[name, rank 0-100 or null]]
    const v = new Map();
    const put = (n, w) => {
      n = SYN[n] || n; if (!n || SKIP.has(n)) return;
      if (AUD.has(n)) w = Math.min(w, .4); else if (WEAK.has(n)) w = Math.min(w, .3);
      if (w > (v.get(n) || 0)) v.set(n, w);
    };
    for (const g of genres || []) put(g, 1);
    for (const [n, r] of tags || []) put(n, .75 * (r == null ? .8 : r / 100));
    return v;
  }
  const mediaTags = m => (m.tags || []).filter(t => !t.isMediaSpoiler && t.rank >= 40).map(t => [t.name, t.rank]);

  // moods: each is a mix of genres and themes
  const MOODS = [
    ["Hype action", { Action: 1, "Martial Arts": .8, "Super Power": .8, Swordplay: .6, Cultivation: .6, Wuxia: .6, Dungeon: .5, "Video Games": .4, Sports: .5, Battle: .5 }],
    ["Big adventure", { Adventure: 1, Fantasy: .6, Travel: .6, Mythology: .6, Isekai: .4, Magic: .4, Dragons: .5, Gods: .4, "Lost Civilization": .5 }],
    ["Dark & heavy", { Tragedy: 1, Psychological: .7, Gore: .8, Revenge: .7, "Body Horror": .7, War: .5, Survival: .4, "Post-Apocalyptic": .5, Thriller: .5, "Anti-Hero": .5, Crime: .5 }],
    ["Mind games & mystery", { Mystery: 1, Thriller: .7, Detective: .8, Conspiracy: .8, "Death Game": .7, Politics: .6, Psychological: .5 }],
    ["Romantic", { Romance: 1, "Love Triangle": .7, "Boys' Love": .8, "Girls' Love": .8, Harem: .4, "Female Harem": .3, Shoujo: .5, Josei: .5 }],
    ["Light & funny", { Comedy: 1, Parody: .8, "Surreal Comedy": .8, Slapstick: .8, Gyaru: .3 }],
    ["Cozy & calm", { "Slice of Life": .9, Iyashikei: 1, Food: .6, "Family Life": .6, "Found Family": .6, Animals: .5, Rural: .7, "Cute Girls Doing Cute Things": .7, Camping: .7 }],
    ["Eerie & supernatural", { Supernatural: .8, Horror: .7, Ghost: .8, Demons: .4, Youkai: .7, "Cosmic Horror": .8, Exorcism: .7 }]
  ];
  function moodOf(v) {
    const out = MOODS.map(([, w]) => { let s = 0; for (const [f, x] of Object.entries(w)) if (v.has(f)) s += x * v.get(f); return s; });
    const tot = out.reduce((a, b) => a + b, 0);
    return tot ? out.map(x => x / tot) : out;
  }

  // ---------- your works
  const ALS = { CURRENT: "reading", REPEATING: "reading", COMPLETED: "completed", PAUSED: "hold", DROPPED: "dropped", PLANNING: "plan" };
  const STATUS = [["reading", "Reading"], ["completed", "Completed"], ["hold", "On hold"], ["dropped", "Dropped"], ["plan", "Plan to read / watch"]];
  const STATUS_NAME = Object.fromEntries(STATUS);
  const MF = "id type format title{english romaji} coverImage{large medium} countryOfOrigin genres averageScore popularity chapters episodes status startDate{year} siteUrl description(asHtml:false) isAdult tags{name rank isMediaSpoiler}";
  // picks also need to know what a title is related to: sequels, and adaptations of things you already know, are left out
  const PF = MF + " relations{edges{relationType node{id format}}}";
  const SEQUEL_TITLE = /\b(season|part|cour)\s*\d|\b\d+(st|nd|rd|th) (season|stage)|final season|\bthe (very )?final\b|\b(II|III|IV)\b|\s\d$/i;
  const C_TO_KIND = { JP: "manga", KR: "manhwa", CN: "manhua", TW: "manhua" };
  const fuzzy = d => d && d.year ? Date.UTC(d.year, (d.month || 1) - 1, d.day || 1) : null;
  const dayOf = t => new Date(t).toISOString().slice(0, 10);
  const trim = m => Object.assign({}, m, { description: (m.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 700), tags: (m.tags || []).filter(t => !t.isMediaSpoiler && t.rank >= 40).slice(0, 16),
    relations: undefined, rel: m.relations ? m.relations.edges.map(e => [e.relationType, e.node && e.node.id, e.node && e.node.format]) : undefined });

  const T = {
    built: false, items: [], al: null, alNote: "", pool: null, poolNote: "", Y: null, sig: "", clusters: [], vis: null,
    view: null, hover: -1, busy: false, focus: null, adv: 35, showList: false,
    F: { type: "both", status: new Set(["reading", "completed", "hold", "dropped"]), score: "any", basis: "", period: "all", color: "", q: "" }
  };

  async function loadAniList() {
    let AL = NC.AL;
    for (let i = 0; i < 40 && AL.token && !AL.user && AL.busy; i++) { await new Promise(r => setTimeout(r, 500)); AL = NC.AL; }
    if (!AL.token) return { note: "Connect AniList in Settings to add the anime you've watched (and your AniList manga scores and dates)." };
    if (!AL.user) return { note: "AniList isn't connected right now (Settings → AniList), so anime is left out." };
    const q = `query($u:Int,$t:MediaType){ MediaListCollection(userId:$u, type:$t){ lists { entries { status score(format:POINT_10_DECIMAL) progress startedAt{year month day} completedAt{year month day} createdAt media { ${MF} } } } } }`;
    try {
      const res = [];
      for (const t of ["ANIME", "MANGA"]) res.push(await NC.alQuery(q, { u: AL.user.id, t }));
      const flat = d => { const seen = new Set(), out = []; for (const l of (d.MediaListCollection || {}).lists || []) for (const e of l.entries) if (e.media && !seen.has(e.media.id)) { seen.add(e.media.id); out.push(e); } return out; };
      const anime = flat(res[0]), manga = flat(res[1]);
      return { anime, manga, note: anime.length ? "" : "Your AniList has no anime yet, so the map is manga only. Anime you add on AniList shows up here." };
    } catch (e) { return { note: `Couldn't read your AniList lists (${e.message}), so anime is left out this time.` }; }
  }

  function buildItems(al) {
    const st = NC.st, items = [], used = new Set();
    let at = {}; try { at = (JSON.parse(localStorage.getItem("nc.altags") || "null") || {}).data || {}; } catch (e) {}
    // dates: AniList's start/finish dates, or the day it was added there (not when many were added on one day: that's an import),
    // or the first day you marked a chapter here
    const allE = [...((al && al.anime) || []), ...((al && al.manga) || [])];
    const perDay = new Map(); for (const e of allE) if (e.createdAt) { const d = dayOf(e.createdAt * 1000); perDay.set(d, (perDay.get(d) || 0) + 1); }
    const whenE = e => fuzzy(e.startedAt) || fuzzy(e.completedAt) || (e.createdAt && (perDay.get(dayOf(e.createdAt * 1000)) || 0) < 15 ? e.createdAt * 1000 : null);
    const firstLog = new Map();
    for (const d of Object.keys(st.log || {}).sort()) for (const id of Object.keys(st.log[d])) if (!firstLog.has(id)) firstLog.set(id, Date.parse(d + "T12:00:00Z"));
    const alManga = new Map(((al && al.manga) || []).map(e => [e.media.id, e]));
    const eng = (p, len) => len ? .6 * Math.min(1, p / len) + .4 * Math.min(1, p / 150) : Math.min(1, p / 120);
    const minT = (...a) => { const x = a.filter(v => v != null); return x.length ? Math.min(...x) : null; };

    for (const s of NC.LIB) {
      if (st.hidden[s.id]) continue;
      const e = s.al_id && alManga.get(s.al_id);
      const p = Math.max(0, +NC.progressOf(s) || 0);
      let status = st.lists[s.id] || (e && ALS[e.status] && ALS[e.status] !== "reading" ? ALS[e.status] : null) || NC.listOf(s);
      if (p <= 0 && status === "reading") status = "plan";
      const tg = at[s.al_id] && at[s.al_id][1] && at[s.al_id][1].length ? at[s.al_id][1] : (s.tags || []).map(n => [n, null]);
      const len = NC.lengthOf(s);
      items.push({
        key: s.id, type: "manga", kind: s.kind || "manga", title: s.title, cover: s.cover,
        score: st.score[s.id] || (e && e.score > 0 ? e.score : null), status, prog: p, len, eng: eng(p, len),
        year: parseInt(s.year, 10) || null, when: minT(firstLog.get(s.id), e && whenE(e)),
        v: featsOf(s.genres, tg), s, m: null, ongoing: !["finished", "cancelled"].includes(s.status),
        community: (s.rating && s.rating.al) || null, id: s.al_id || null
      });
      if (s.al_id) used.add(s.al_id);
    }
    const fromAL = (e, type) => {
      const m = trim(e.media); if (used.has(m.id) || m.isAdult) return;
      used.add(m.id);
      const len = type === "anime" ? m.episodes : m.chapters, p = e.progress || 0;
      items.push({
        key: "al-" + m.id, type, kind: type === "anime" ? "anime" : (C_TO_KIND[m.countryOfOrigin] || "manga"), title: m.title.english || m.title.romaji, cover: m.coverImage && m.coverImage.medium,
        score: e.score > 0 ? e.score : null, status: ALS[e.status] || "reading", prog: p, len, eng: eng(p, len), year: (m.startDate && m.startDate.year) || null, when: whenE(e),
        v: featsOf(m.genres, mediaTags(m)), s: null, m, ongoing: m.status === "RELEASING", community: m.averageScore || null, id: m.id
      });
    };
    for (const e of ((al && al.manga) || [])) if (e.media.format !== "NOVEL") fromAL(e, "manga");
    for (const e of ((al && al.anime) || [])) fromAL(e, "anime");
    for (const it of items) it.mood = moodOf(it.v);
    return items;
  }

  // ---------- the map: works that share genres and themes are pulled together, everything else is pushed apart
  // (a small version of the UMAP method). Same data in = same map out.
  async function layout(items, onStep) {
    const n = items.length;
    const cnt = new Map(); for (const it of items) for (const f of it.v.keys()) cnt.set(f, (cnt.get(f) || 0) + 1);
    const vocab = [...cnt].filter(([, c]) => c >= 2).map(([f]) => f), fid = new Map(vocab.map((f, i) => [f, i])), d = vocab.length;
    const idf = vocab.map(f => Math.log(1 + n / cnt.get(f)));   // rare themes say more about a work than common ones
    const rows = items.map(it => {
      const ix = [], w = [];
      for (const [f, x] of it.v) { const j = fid.get(f); if (j != null) { ix.push(j); w.push(x * idf[j]); } }
      const nr = Math.hypot(...w) || 1; return { ix, w: w.map(x => x / nr) };
    });
    // nearest neighbours via an index of which works have which feature
    const post = Array.from({ length: d }, () => []);
    rows.forEach((r, i) => r.ix.forEach((j, k) => post[j].push(i, r.w[k])));
    const K = Math.min(12, n - 1), acc = new Float32Array(n), edges = new Map();
    for (let i = 0; i < n; i++) {
      const touched = [], r = rows[i];
      for (let k = 0; k < r.ix.length; k++) { const wi = r.w[k], p = post[r.ix[k]]; for (let q = 0; q < p.length; q += 2) { const j = p[q]; if (j === i) continue; if (acc[j] === 0) touched.push(j); acc[j] += wi * p[q + 1]; } }
      touched.sort((a, b) => acc[b] - acc[a]);
      const top = touched.slice(0, K), best = top.length ? acc[top[0]] : 1;
      for (const j of top) { const w = clamp(acc[j] / Math.max(best, 1e-6), 0.05, 1), key = i < j ? i * n + j : j * n + i, o = edges.get(key) || 0; edges.set(key, o + w - o * w); }
      for (const j of touched) acc[j] = 0;
      if (i % 150 === 0) { onStep(null, .1 * i / n); await tick(); }
    }
    const m = edges.size, EI = new Int32Array(m), EJ = new Int32Array(m), EW = new Float32Array(m);
    let e = 0; for (const [key, w] of edges) { EI[e] = Math.floor(key / n); EJ[e] = key % n; EW[e] = w; e++; }
    // start from the two main directions of the data, so the result doesn't depend on chance
    const mean = new Float64Array(d); for (const r of rows) for (let k = 0; k < r.ix.length; k++) mean[r.ix[k]] += r.w[k] / n;
    const pcs = [];
    for (let c = 0; c < 2; c++) {
      let v = Float64Array.from({ length: d }, (_, j) => Math.sin(j * (c + 1) * 1.7 + c + 1));
      for (let it = 0; it < 40; it++) {
        let mv = 0; for (let j = 0; j < d; j++) mv += mean[j] * v[j];
        const out = new Float64Array(d); let sd = 0;
        for (const r of rows) { let dot = -mv; for (let k = 0; k < r.ix.length; k++) dot += r.w[k] * v[r.ix[k]]; for (let k = 0; k < r.ix.length; k++) out[r.ix[k]] += dot * r.w[k]; sd += dot; }
        for (let j = 0; j < d; j++) out[j] -= sd * mean[j];
        for (const p of pcs) { let pr = 0; for (let j = 0; j < d; j++) pr += out[j] * p[j]; for (let j = 0; j < d; j++) out[j] -= pr * p[j]; }
        const nr = Math.hypot(...out) || 1; v = out.map(x => x / nr);
      }
      pcs.push(v);
    }
    const Y = new Float32Array(2 * n);
    for (let c = 0; c < 2; c++) {
      let mv = 0; for (let j = 0; j < d; j++) mv += mean[j] * pcs[c][j];
      const xs = rows.map(r => { let s = -mv; for (let k = 0; k < r.ix.length; k++) s += r.w[k] * pcs[c][r.ix[k]]; return s; });
      const sd = Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / n) || 1;
      xs.forEach((x, i) => { Y[2 * i + c] = 4 * x / sd; });
    }
    const R = rng(7); for (let i = 0; i < 2 * n; i++) Y[i] += (R() - .5) * .2;
    const a = 1.929, b = 0.7915, EP = 220, cl = x => x > 4 ? 4 : x < -4 ? -4 : x;
    for (let ep = 0; ep < EP; ep++) {
      const al = 1 - ep / EP;
      for (let q = 0; q < m; q++) {
        if (R() > EW[q]) continue;
        const i = EI[q], j = EJ[q];
        let dx = Y[2 * i] - Y[2 * j], dy = Y[2 * i + 1] - Y[2 * j + 1], d2 = dx * dx + dy * dy;
        if (d2 > 0) { const g = (-2 * a * b * Math.pow(d2, b - 1)) / (1 + a * Math.pow(d2, b)), gx = cl(g * dx) * al, gy = cl(g * dy) * al; Y[2 * i] += gx; Y[2 * i + 1] += gy; Y[2 * j] -= gx; Y[2 * j + 1] -= gy; }
        for (let p = 0; p < 4; p++) {
          const k = (R() * n) | 0; if (k === i) continue;
          dx = Y[2 * i] - Y[2 * k]; dy = Y[2 * i + 1] - Y[2 * k + 1]; d2 = dx * dx + dy * dy;
          if (d2 > 0) { const g = (2 * b) / ((0.001 + d2) * (1 + a * Math.pow(d2, b))); Y[2 * i] += cl(g * dx) * al; Y[2 * i + 1] += cl(g * dy) * al; }
        }
      }
      if (ep % 6 === 0) { onStep(Y, .1 + .9 * ep / EP); await tick(); }
    }
    return Y;
  }

  // groups on the map, named after what sets each one apart
  function cluster(items, Y) {
    const n = items.length; if (n < 8) return [];
    const k = clamp(Math.round(Math.sqrt(n / 10)), 4, 10), R = rng(11), C = [];
    C.push([Y[0], Y[1]]);
    while (C.length < k) {   // k-means++: start far from the centres already picked
      const d = items.map((_, i) => Math.min(...C.map(c => (Y[2 * i] - c[0]) ** 2 + (Y[2 * i + 1] - c[1]) ** 2)));
      let r = R() * d.reduce((a, b) => a + b, 0), i = 0; for (; i < n - 1; i++) { r -= d[i]; if (r <= 0) break; }
      C.push([Y[2 * i], Y[2 * i + 1]]);
    }
    const lab = new Int32Array(n);
    for (let it = 0; it < 30; it++) {
      for (let i = 0; i < n; i++) { let bi = 0, bd = Infinity; C.forEach((c, j) => { const dd = (Y[2 * i] - c[0]) ** 2 + (Y[2 * i + 1] - c[1]) ** 2; if (dd < bd) { bd = dd; bi = j; } }); lab[i] = bi; }
      const s = C.map(() => [0, 0, 0]); for (let i = 0; i < n; i++) { const t = s[lab[i]]; t[0] += Y[2 * i]; t[1] += Y[2 * i + 1]; t[2]++; }
      s.forEach((t, j) => { if (t[2]) C[j] = [t[0] / t[2], t[1] / t[2]]; });
    }
    const all = new Map(); for (const it of items) for (const f of it.v.keys()) if (isTheme(f)) all.set(f, (all.get(f) || 0) + 1);
    return C.map((c, j) => {
      const mem = []; for (let i = 0; i < n; i++) if (lab[i] === j) mem.push(i);
      const cc = new Map(); for (const i of mem) for (const f of items[i].v.keys()) if (isTheme(f)) cc.set(f, (cc.get(f) || 0) + 1);
      const top = [...cc].filter(([, x]) => x >= 3 && x / mem.length >= .3).map(([f, x]) => [f, (x / mem.length) / (all.get(f) / n) * Math.sqrt(x / mem.length)]).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
      return { c, mem, name: top.join(" · ") || "Mixed" };
    }).map((g, j) => { for (const i of g.mem) items[i].group = j; return g; });
  }

  // ---------- filters
  const bucket = y => !y ? null : y >= 2015 ? String(y) : y >= 2000 ? `${y - y % 5}–${String(y - y % 5 + 4).slice(2)}` : `${y - y % 10}s`;
  const periodOf = it => T.F.basis === "started" ? (it.when ? String(new Date(it.when).getUTCFullYear()) : null) : bucket(it.year);
  function pass(it, ignorePeriod, ignoreStatus) {
    const F = T.F;
    if (F.type !== "both" && it.type !== F.type) return false;
    if (!ignoreStatus && !F.status.has(it.status)) return false;
    if (F.score === "rated" && it.score == null) return false;
    if (F.score === "unrated" && it.score != null) return false;
    if (/^\d+$/.test(F.score) && !(it.score >= +F.score)) return false;
    if (!ignorePeriod && F.period !== "all" && periodOf(it) !== F.period) return false;
    return true;
  }
  const liked = it => it.score != null ? clamp((it.score - 4) / 6, 0, 1) * 1.5 + .15 : .35 + .65 * it.eng;   // how much a work says about what you like

  // ---------- page
  function shell() {
    $("taste-out").innerHTML = `
      <div class="panel tm-filters">
        <div class="seg" role="group" aria-label="Show" id="tm-type">
          <button data-tmtype="both" aria-pressed="true">Both</button><button data-tmtype="manga" aria-pressed="false">Manga only</button><button data-tmtype="anime" aria-pressed="false">Anime only</button>
        </div>
        <div class="fopts" style="margin-top:0">
          <span class="lbl">Status</span>${STATUS.map(([k, l]) => `<button class="chip" data-tmstatus="${k}" aria-pressed="${T.F.status.has(k)}">${esc(l.replace(" / watch", ""))}</button>`).join("")}
        </div>
        <div class="filters2" style="margin:12px 0 0">
          <span class="lbl">Score</span>
          <select id="tm-score" aria-label="Score"><option value="any">Any</option><option value="rated">Rated only</option><option value="7">7 and up</option><option value="8">8 and up</option><option value="9">9 and up</option><option value="unrated">Not rated yet</option></select>
          <span class="lbl">Time</span>
          <select id="tm-basis" aria-label="Time by"><option value="released">When it came out</option><option value="started">When I started it</option></select>
          <select id="tm-period" aria-label="Period"></select>
          <span class="lbl">Colour</span>
          <select id="tm-color" aria-label="Colour dots by"><option value="type">Manga / anime</option><option value="status">Status</option></select>
          <input id="tm-q" type="search" placeholder="Find on the map…" autocomplete="off" aria-label="Find a series on the map">
        </div>
      </div>
      <div class="tmap-wrap" id="tm-wrap" style="margin-top:14px">
        <canvas id="tm-canvas" role="img" aria-label="Map of your reading and watching taste. Similar works sit close together."></canvas>
        <div class="tm-status" id="tm-status"></div>
        <div class="tm-tools"><button class="ibtn" id="tm-in" aria-label="Zoom in" title="Zoom in">+</button><button class="ibtn" id="tm-out" aria-label="Zoom out" title="Zoom out">−</button><button class="ibtn" id="tm-fit" aria-label="Show everything" title="Show everything">⤢</button></div>
        <div class="tm-tip" id="tm-tip" hidden></div>
      </div>
      <div class="tm-legend" id="tm-legend"></div>
      <p class="sub" id="tm-note" style="margin:6px 0 0"></p>
      <div id="tm-list" hidden></div>
      <div class="stats" style="margin-top:16px">
        <div class="panel"><h3 style="margin:0 0 10px">Your taste</h3><div class="tprof" id="tm-profile"></div></div>
        <div class="panel"><h3 style="margin:0 0 10px">What you tend to drop</h3><div class="tprof" id="tm-drops"></div></div>
        <div class="panel"><h3 style="margin:0 0 4px">Blind spots</h3><p class="sub" style="margin:0 0 10px">Common on AniList, rare in what you read. Tap one for picks.</p><div id="tm-blind"></div></div>
      </div>
      <div class="panel" style="margin-top:14px">
        <div class="shead" style="margin-bottom:6px"><h3 style="margin:0">Try something new</h3><span class="sub" id="tm-focus"></span></div>
        <label class="tm-slider" for="tm-adv"><span>Close to my taste</span><input id="tm-adv" type="range" min="0" max="100" step="1" value="${T.adv}" aria-label="How adventurous"><span>Far outside it</span></label>
        <div class="tsug" id="tm-sug"><p class="fstatus">Loading picks from AniList…</p></div>
      </div>
      <div class="panel" style="margin-top:14px">
        <h3 style="margin:0 0 4px">Taste over time</h3><p class="sub" id="tm-time-sub" style="margin:0 0 10px"></p>
        <div id="tm-time"></div>
      </div>
      <p class="sub" style="margin:14px 0 40px">Worked out in this browser from your library, your scores and lists, and your AniList (if connected). None of it is uploaded or saved to GitHub.</p>`;
    wire();
  }

  function periodOptions() {
    const seen = new Map();
    for (const it of T.items) if (pass(it, true)) { const p = periodOf(it); if (p) seen.set(p, (seen.get(p) || 0) + 1); }
    const keys = [...seen.keys()].sort((a, b) => parseInt(b) - parseInt(a));
    if (T.F.period !== "all" && !seen.has(T.F.period)) T.F.period = "all";
    $("tm-period").innerHTML = `<option value="all">All time</option>` + keys.map(k => `<option value="${esc(k)}"${k === T.F.period ? " selected" : ""}>${esc(k)} (${seen.get(k)})</option>`).join("");
  }

  function refresh() {
    periodOptions();
    T.vis = T.items.map(it => pass(it));
    draw(); legend(); renderList(); renderProfile(); renderDrops(); renderBlind(); renderSug(); renderTime();
  }

  function wire() {
    const root = $("taste-out");
    root.addEventListener("click", e => {
      const ty = e.target.closest("[data-tmtype]");
      if (ty) { T.F.type = ty.dataset.tmtype; root.querySelectorAll("[data-tmtype]").forEach(b => b.setAttribute("aria-pressed", b === ty)); refresh(); return; }
      const sb = e.target.closest("[data-tmstatus]");
      if (sb) { const k = sb.dataset.tmstatus; if (T.F.status.has(k)) T.F.status.delete(k); else T.F.status.add(k); sb.setAttribute("aria-pressed", T.F.status.has(k)); refresh(); return; }
      const bl = e.target.closest("[data-tmblind]");
      if (bl) { T.focus = T.focus === bl.dataset.tmblind ? null : bl.dataset.tmblind; renderBlind(); renderSug(true); $("tm-sug").scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
      if (e.target.closest("#tm-unfocus")) { T.focus = null; renderBlind(); renderSug(); return; }
      const sg = e.target.closest("[data-tmmedia]");
      if (sg) { const m = (T.pool || []).find(x => x.id === +sg.dataset.tmmedia); if (m) NC.openMedia(m); return; }
      const li = e.target.closest("[data-tmitem]");
      if (li) { openItem(T.items[+li.dataset.tmitem]); return; }
      if (e.target.closest("#tm-listbtn")) { T.showList = !T.showList; renderList(); legend(); return; }
      if (e.target.id === "tm-in") zoom(1.4);
      if (e.target.id === "tm-out") zoom(1 / 1.4);
      if (e.target.id === "tm-fit") { fit(); draw(); }
    });
    $("tm-score").addEventListener("change", e => { T.F.score = e.target.value; refresh(); });
    $("tm-basis").addEventListener("change", e => { T.F.basis = e.target.value; T.F.period = "all"; refresh(); });
    $("tm-period").addEventListener("change", e => { T.F.period = e.target.value; refresh(); });
    $("tm-color").addEventListener("change", e => { T.F.color = e.target.value; draw(); legend(); });
    $("tm-q").addEventListener("input", e => { T.F.q = e.target.value.trim().toLowerCase(); draw(); });
    let advT = null;
    $("tm-adv").addEventListener("input", e => { T.adv = +e.target.value; clearTimeout(advT); advT = setTimeout(() => renderSug(), 90); });
    mapEvents();
    new ResizeObserver(() => { if (!$("sec-taste").hidden) draw(); }).observe($("tm-wrap"));
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => draw());
    new MutationObserver(() => draw()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  function openItem(it) {
    if (!it) return;
    if (it.s) NC.openDrawer(it.s.id); else if (it.m) NC.openMedia(it.m);
  }

  // ---------- drawing
  const ok = i => T.vis && T.vis[i] && T.Y && !T.items[i].nofeat;
  function fit() {
    const c = $("tm-canvas"), W = c.clientWidth, H = c.clientHeight, xs = [], ys = [];
    T.items.forEach((it, i) => { if (!it.nofeat && T.Y) { xs.push(T.Y[2 * i]); ys.push(T.Y[2 * i + 1]); } });
    if (!xs.length) { T.view = { cx: 0, cy: 0, k: 20, k0: 20 }; return; }
    const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
    const x0 = q(xs, .002), x1 = q(xs, .998), y0 = q(ys, .002), y1 = q(ys, .998);
    const k = Math.min((W - 60) / Math.max(1e-3, x1 - x0), (H - 50) / Math.max(1e-3, y1 - y0));
    T.view = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k, k0: k };
  }
  const toS = (x, y, W, H) => [(x - T.view.cx) * T.view.k + W / 2, (y - T.view.cy) * T.view.k + H / 2];
  function radius(it) {
    const z = clamp(Math.sqrt(T.view.k / T.view.k0), .8, 2.4);
    return (it.score != null ? 3.6 + (it.score - 1) / 9 * 6.4 : 2.4 + it.eng * 3.4) * z;
  }
  function colorOf(it, css) {
    const by = T.F.color || "type";
    if (by === "type") return it.type === "anime" ? css.s2 : css.s1;
    return it.status === "reading" ? css.s1 : it.status === "completed" ? css.s3 : it.status === "dropped" ? css.s2 : css.muted;
  }
  function cssVals() {
    const cs = getComputedStyle($("tm-wrap"));
    const g = n => cs.getPropertyValue(n).trim();
    return { s1: g("--s1"), s2: g("--s2"), s3: g("--s3"), muted: g("--muted"), ink: g("--ink"), panel: g("--panel"), accent: g("--accent"), line: g("--line"), font: g("--f-display") };
  }
  function draw() {
    const c = $("tm-canvas"); if (!c || !c.clientWidth) return;
    const W = c.clientWidth, H = c.clientHeight, dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    if (!T.view) fit();
    const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!T.Y) return;
    const css = cssVals(), q = T.F.q, items = T.items;
    // works hidden by the filters stay as faint specks, so the shape of the map doesn't jump around
    ctx.fillStyle = css.muted; ctx.globalAlpha = .16;
    for (let i = 0; i < items.length; i++) { if (items[i].nofeat || ok(i)) continue; const [x, y] = toS(T.Y[2 * i], T.Y[2 * i + 1], W, H); ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    const order = items.map((_, i) => i).filter(ok).sort((a, b) => (items[a].score || 0) - (items[b].score || 0) || items[a].eng - items[b].eng);
    ctx.lineWidth = 1.5; ctx.strokeStyle = css.panel;
    for (const i of order) {
      const it = items[i], [x, y] = toS(T.Y[2 * i], T.Y[2 * i + 1], W, H);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const hit = q && it.title.toLowerCase().includes(q);
      ctx.globalAlpha = q && !hit ? .12 : it.score != null ? .6 + .4 * (it.score - 1) / 9 : .4 + .35 * it.eng;
      ctx.fillStyle = colorOf(it, css);
      ctx.beginPath(); ctx.arc(x, y, radius(it), 0, 7); ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      if (hit) { ctx.strokeStyle = css.accent; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, radius(it) + 3, 0, 7); ctx.stroke(); ctx.lineWidth = 1.5; ctx.strokeStyle = css.panel; }
    }
    if (T.hover >= 0 && ok(T.hover)) {
      const [x, y] = toS(T.Y[2 * T.hover], T.Y[2 * T.hover + 1], W, H);
      ctx.strokeStyle = css.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, radius(items[T.hover]) + 3, 0, 7); ctx.stroke();
    }
    // group names at the middle of each group's visible works
    ctx.font = `800 13px ${css.font}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    const boxes = [];
    for (const g of [...T.clusters].sort((a, b) => b.mem.length - a.mem.length)) {
      const vis = g.mem.filter(ok); if (vis.length < 3) continue;
      let sx = 0, sy = 0; for (const i of vis) { sx += T.Y[2 * i]; sy += T.Y[2 * i + 1]; }
      const txt = g.name.toUpperCase(), w = ctx.measureText(txt).width, [x0, y0] = toS(sx / vis.length, sy / vis.length, W, H);
      if (x0 < -w / 2 || x0 > W + w / 2 || y0 < 0 || y0 > H) continue;
      const x = clamp(x0, w / 2 + 6, W - w / 2 - 6), y = clamp(y0, 14, H - 14);   // keep names inside the map
      const box = [x - w / 2 - 4, y - 10, x + w / 2 + 4, y + 10];
      if (box[2] < 0 || box[0] > W || boxes.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
      boxes.push(box);
      ctx.lineWidth = 5; ctx.strokeStyle = css.panel; ctx.strokeText(txt, x, y); ctx.fillStyle = css.ink; ctx.fillText(txt, x, y);
    }
    ctx.textAlign = "start";
  }
  function zoom(f, px, py) {
    const c = $("tm-canvas"), W = c.clientWidth, H = c.clientHeight;
    if (px == null) { px = W / 2; py = H / 2; }
    const wx = (px - W / 2) / T.view.k + T.view.cx, wy = (py - H / 2) / T.view.k + T.view.cy;
    T.view.k = clamp(T.view.k * f, T.view.k0 * .5, T.view.k0 * 20);
    T.view.cx = wx - (px - W / 2) / T.view.k; T.view.cy = wy - (py - H / 2) / T.view.k;
    draw();
  }
  function nearest(px, py, slack) {
    const c = $("tm-canvas"), W = c.clientWidth, H = c.clientHeight; let best = -1, bd = Infinity;
    for (let i = 0; i < T.items.length; i++) {
      if (!ok(i)) continue;
      const [x, y] = toS(T.Y[2 * i], T.Y[2 * i + 1], W, H), d = Math.hypot(x - px, y - py), lim = Math.max(slack, radius(T.items[i]) + 4);
      if (d < lim && d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function showTip(i, px, py) {
    const tip = $("tm-tip");
    if (i < 0) { tip.hidden = true; return; }
    const it = T.items[i], g = T.clusters[it.group], mi = it.mood.indexOf(Math.max(...it.mood));
    const lenTxt = it.type === "anime" ? (it.len ? `ep ${it.prog}/${it.len}` : `ep ${it.prog}`) : (it.prog ? `ch ${Math.floor(it.prog)}${it.len ? "/" + Math.floor(it.len) : ""}` : "");
    tip.innerHTML = `<b>${esc(it.title)}</b><span>${esc([it.kind, STATUS_NAME[it.status].replace(" / watch", ""), lenTxt, it.score != null ? "your score " + it.score : ""].filter(Boolean).join(" · "))}</span>` +
      `<span>${esc([it.mood[mi] > 0 ? MOODS[mi][0] : "", g ? "group: " + g.name.toLowerCase() : ""].filter(Boolean).join(" · "))}</span>`;
    tip.hidden = false;
    const wrap = $("tm-wrap").getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = clamp(px + 14, 6, wrap.width - tw - 6) + "px"; tip.style.top = clamp(py + 14, 6, wrap.height - th - 6) + "px";
    if (px + 14 + tw > wrap.width - 6) tip.style.left = clamp(px - tw - 14, 6, wrap.width - tw - 6) + "px";
  }
  function mapEvents() {
    const c = $("tm-canvas"), pts = new Map();
    let drag = null, pinch = null;
    const pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener("pointerdown", e => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, pos(e));
      if (pts.size === 1) drag = { p: pos(e), cx: T.view.cx, cy: T.view.cy, moved: false };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: T.view.k }; drag = null; } });
    c.addEventListener("pointermove", e => {
      const p = pos(e);
      if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom((pinch.k * d / pinch.d) / T.view.k, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
      if (drag) {
        const dx = p[0] - drag.p[0], dy = p[1] - drag.p[1];
        if (Math.hypot(dx, dy) > 5) drag.moved = true;
        if (drag.moved) { T.view.cx = drag.cx - dx / T.view.k; T.view.cy = drag.cy - dy / T.view.k; c.style.cursor = "grabbing"; showTip(-1); draw(); return; }
      }
      if (e.pointerType === "mouse") { const i = nearest(p[0], p[1], 10); c.style.cursor = i >= 0 ? "pointer" : "grab"; if (i !== T.hover) { T.hover = i; draw(); } showTip(i, p[0], p[1]); }
    });
    const up = e => {
      const p = pos(e), wasDrag = drag && drag.moved;
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (drag && !wasDrag && pts.size === 0) { const i = nearest(p[0], p[1], e.pointerType === "mouse" ? 10 : 16); if (i >= 0) openItem(T.items[i]); }
      if (pts.size === 0) drag = null; c.style.cursor = "grab";
    };
    c.addEventListener("pointerup", up); c.addEventListener("pointercancel", e => { pts.delete(e.pointerId); drag = null; pinch = null; });
    c.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { T.hover = -1; showTip(-1); draw(); } });
    c.addEventListener("wheel", e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); const p = pos(e); zoom(Math.exp(-e.deltaY * .0025), p[0], p[1]); }, { passive: false });
  }

  function legend() {
    const by = T.F.color || "type", vis = T.items.filter((it, i) => ok(i));
    const sw = (v, l, n) => `<span><i class="sw" style="background:var(${v})"></i>${esc(l)} <em>${n}</em></span>`;
    const parts = by === "type"
      ? [sw("--s1", "Manga", vis.filter(x => x.type === "manga").length), sw("--s2", "Anime", vis.filter(x => x.type === "anime").length)]
      : [sw("--s1", "Reading", vis.filter(x => x.status === "reading").length), sw("--s3", "Completed", vis.filter(x => x.status === "completed").length), sw("--s2", "Dropped", vis.filter(x => x.status === "dropped").length), sw("--muted", "On hold / plan", vis.filter(x => x.status === "hold" || x.status === "plan").length)];
    $("tm-legend").innerHTML = parts.join("") + `<span>Bigger, brighter = higher score · not rated yet: sized by how far you got</span><button class="link" id="tm-listbtn">${T.showList ? "Hide list" : "Show as a list"}</button>`;
    const nofeat = T.items.filter(it => it.nofeat).length, rated = T.items.filter(it => it.score != null).length;
    $("tm-note").textContent = [`${vis.length} of ${T.items.filter(x => !x.nofeat).length} works shown. Drag to move, pinch or Ctrl + scroll to zoom, click a dot to open it.`,
      rated ? "" : "You haven't rated anything yet: rate series in their panel (stars) and the map, profile and picks get sharper.",
      nofeat ? `${nofeat} works have no genre info yet and aren't on the map.` : "", T.alNote].filter(Boolean).join(" ");
  }
  function renderList() {
    const box = $("tm-list"); box.hidden = !T.showList; if (!T.showList) return;
    const rows = T.items.map((it, i) => [it, i]).filter(([, i]) => ok(i)).sort((a, b) => (a[0].group ?? 99) - (b[0].group ?? 99) || (b[0].score || 0) - (a[0].score || 0) || b[0].eng - a[0].eng);
    box.innerHTML = `<div class="panel" style="margin-top:10px;overflow-x:auto"><table class="tm-table"><thead><tr><th>Title</th><th>Type</th><th>Status</th><th>Your score</th><th>Group on the map</th></tr></thead><tbody>${rows.slice(0, 400).map(([it, i]) =>
      `<tr><td><button class="link" data-tmitem="${i}">${esc(it.title)}</button></td><td>${esc(it.kind)}</td><td>${esc(STATUS_NAME[it.status].replace(" / watch", ""))}</td><td>${it.score ?? "–"}</td><td>${esc(T.clusters[it.group] ? T.clusters[it.group].name : "")}</td></tr>`).join("")}</tbody></table>${rows.length > 400 ? `<p class="sub">Showing 400 of ${rows.length}; narrow it down with the filters.</p>` : ""}</div>`;
  }

  // ---------- profile
  const visItems = () => T.items.filter(it => pass(it) && it.status !== "plan");
  function themeShares(items, wf) {
    const sh = new Map(); let tot = 0;
    for (const it of items) { const w = wf ? wf(it) : 1; tot += w; for (const f of it.v.keys()) if (isTheme(f)) sh.set(f, (sh.get(f) || 0) + w); }
    for (const [f, v] of sh) sh.set(f, v / (tot || 1));
    return sh;
  }
  function poolShares() {
    if (!T.pool) return null;
    const P = T.pool.filter(m => T.F.type === "both" || (T.F.type === "anime") === (m.type === "ANIME"));
    const sh = new Map(); for (const m of P) for (const f of featsOf(m.genres, mediaTags(m)).keys()) if (isTheme(f)) sh.set(f, (sh.get(f) || 0) + 1);
    for (const [f, v] of sh) sh.set(f, v / (P.length || 1));
    return sh;
  }
  function renderProfile() {
    const X = visItems(), box = $("tm-profile");
    if (X.length < 5) { box.innerHTML = `<p class="sub">Not enough here yet. Widen the filters, or read and rate a few more.</p>`; return; }
    const mine = themeShares(X, liked), top = [...mine].sort((a, b) => b[1] - a[1]).slice(0, 5), out = [];
    out.push(`<p><b>What you like.</b> ${esc(list(top.slice(0, 3).map(x => x[0])))} come up the most, in ${esc(list(top.slice(0, 3).map(x => pct(x[1]))))} of ${T.F.type === "anime" ? "what you watch" : T.F.type === "both" && X.some(it => it.type === "anime") ? "what you read and watch" : "what you read"} (counting what you rated higher or read further in more).${top.length > 3 ? ` Then ${esc(list(top.slice(3).map(x => x[0])))}.` : ""}</p>`);
    const P = poolShares();
    if (P) {
      const lean = [...mine].filter(([f, v]) => v >= .08 && (P.get(f) || 0) > 0).map(([f, v]) => [f, v / P.get(f)]).filter(x => x[1] >= 1.6).sort((a, b) => b[1] - a[1]).slice(0, 4);
      if (lean.length) out.push(`<p><b>More than most fans.</b> Compared with popular titles on AniList, you lean much further into ${esc(list(lean.map(x => x[0])))}.</p>`);
    }
    const md = MOODS.map((_, k) => X.reduce((a, it) => a + it.mood[k] * liked(it), 0)), mt = md.reduce((a, b) => a + b, 0) || 1;
    const mo = md.map((v, k) => [MOODS[k][0], v / mt]).sort((a, b) => b[1] - a[1]);
    out.push(`<p><b>Mood.</b> Mostly <i>${esc(mo[0][0].toLowerCase())}</i> (${pct(mo[0][1])}) and <i>${esc(mo[1][0].toLowerCase())}</i> (${pct(mo[1][1])}); hardly ever <i>${esc(mo[mo.length - 1][0].toLowerCase())}</i>.</p>`);
    const M = X.filter(it => it.type === "manga" && it.len), A = X.filter(it => it.type === "anime" && it.len);
    if (M.length >= 5) {
      const ml = median(M.map(it => it.len)), long = M.filter(it => it.len > 150).length / M.length, short = M.filter(it => it.len < 50).length / M.length;
      out.push(`<p><b>Length.</b> A typical series of yours runs about ${Math.round(ml)} chapters. ${long >= .35 ? `You like long ones: ${pct(long)} are over 150 chapters.` : short >= .35 ? `You lean short: ${pct(short)} are under 50 chapters.` : `A good mix of short and long.`}${A.length >= 3 ? ` Anime: usually ${Math.round(median(A.map(it => it.len)))} episodes.` : ""}</p>`);
    } else if (A.length >= 3) out.push(`<p><b>Length.</b> Anime you watch usually run ${Math.round(median(A.map(it => it.len)))} episodes.</p>`);
    const R = X.filter(it => it.s && it.status === "reading");
    if (R.length >= 5) {
      const on = R.filter(it => it.ongoing).length / R.length, caught = R.filter(it => it.ongoing && NC.behindOf(it.s) <= 1).length / Math.max(1, R.filter(it => it.ongoing).length);
      const rh = R.filter(it => it.ongoing).map(it => NC.rhythmOf(it.s)).filter(h => h.med != null), weekly = rh.filter(h => h.med >= 5 && h.med <= 9).length / Math.max(1, rh.length);
      out.push(`<p><b>Pace.</b> ${pct(on)} of what you're reading is still coming out, and you're caught up on ${pct(caught)} of those${caught >= .5 ? ", so you mostly read along as new chapters drop" : ", so you tend to let chapters pile up and binge"}${rh.length >= 5 && weekly >= .4 ? `. Most of them update weekly` : ""}.</p>`);
    }
    const kinds = new Map(); for (const it of X) kinds.set(it.kind, (kinds.get(it.kind) || 0) + 1);
    out.push(`<p><b>Type.</b> ${esc([...kinds].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${pct(v / X.length)} ${k}`).join(", "))}.</p>`);
    const sc = X.filter(it => it.score != null);
    if (sc.length >= 3) { const av = sc.reduce((a, it) => a + it.score, 0) / sc.length; out.push(`<p><b>Scores.</b> You've rated ${sc.length}, averaging ${av.toFixed(1)}${av >= 8 ? ": you rate generously" : av <= 6 ? ": you're a tough critic" : ""}.</p>`); }
    box.innerHTML = out.join("");
  }

  function renderDrops() {
    const box = $("tm-drops"), X = T.items.filter(it => pass(it, false, true));   // drops are compared with everything else, whatever the status filter
    let D = X.filter(it => it.status === "dropped"), implicit = false;
    if (D.length < 4) {
      implicit = true;
      const recent = it => it.s && NC.st.readAt[it.s.id] && Date.now() - Date.parse(NC.st.readAt[it.s.id]) < 21 * DAY;
      D = X.filter(it => ["reading", "hold", "dropped"].includes(it.status) && it.len >= 30 && it.prog > 0 && (it.status === "dropped" || it.prog / it.len < .15) && !recent(it));
    }
    const K = X.filter(it => !D.includes(it) && it.status !== "plan" && (it.status === "completed" || (it.len && it.prog / it.len >= .5) || it.score >= 7));
    if (D.length < 3 || K.length < 5) { box.innerHTML = `<p class="sub">Not enough to go on yet. Mark series as <b>Dropped</b> in their panel (My list) and this fills in.</p>`; return; }
    const out = [];
    out.push(`<p class="sub" style="margin:0">${implicit ? `You haven't marked much as dropped yet, so this looks at ${D.length} series you stopped early (read under 15% of what's out, not touched lately), next to ${K.length} you finished or got far into.` : `Based on ${D.length} dropped series, next to ${K.length} you finished or got far into.`}</p>`);
    const cnt = (arr, f) => arr.filter(it => it.v.has(f)).length;
    const fs = new Set(); for (const it of D) for (const f of it.v.keys()) if (isTheme(f)) fs.add(f);
    const lift = [...fs].map(f => { const a = cnt(D, f), b = cnt(K, f); return [f, a, ((a + .5) / (D.length + 1)) / ((b + .5) / (K.length + 1))]; })
      .filter(([, a, l]) => a >= Math.max(3, D.length * .15) && l >= 1.4).sort((x, y) => y[2] - x[2]).slice(0, 3);
    const bul = [];
    const times = x => x >= 5 ? "far more often" : `${x.toFixed(1)}× as often`;
    if (lift.length) bul.push(`<b>${esc(list(lift.map(x => x[0])))}</b> show${lift.length === 1 ? "s" : ""} up ${times(lift[0][2])} in what you drop as in what you keep reading. Maybe ${lift.length === 1 ? "it's a theme" : "these are themes"} you like the idea of more than the usual execution.`);
    const ld = median(D.filter(it => it.len).map(it => it.len)), lk = median(K.filter(it => it.len).map(it => it.len));
    if (ld && lk && ld > lk * 1.4) bul.push(`Dropped ones are longer (about ${Math.round(ld)} vs ${Math.round(lk)} ${D[0].type === "anime" ? "episodes" : "chapters"}). A big commitment might put you off before it pays off.`);
    else if (ld && lk && ld < lk / 1.4) bul.push(`Dropped ones are shorter (about ${Math.round(ld)} vs ${Math.round(lk)}). Short series may not have time to get you attached.`);
    const early = median(D.filter(it => it.len).map(it => it.prog / it.len));
    if (!implicit && early != null && early < .25) bul.push(`Most drops happen early (in the first ${pct(Math.max(.05, early))} of a series), so it's usually the opening that doesn't grab you.`);
    const kd = new Map(), kk = new Map(); for (const it of D) kd.set(it.kind, (kd.get(it.kind) || 0) + 1); for (const it of K) kk.set(it.kind, (kk.get(it.kind) || 0) + 1);
    const kl = [...kd].map(([k, v]) => [k, (v / D.length) / (((kk.get(k) || 0) + .5) / K.length)]).filter(([k, l]) => l >= 1.5 && kd.get(k) >= 3).sort((a, b) => b[1] - a[1])[0];
    if (kl) bul.push(`You drop ${esc(kl[0])} more often than other types (${kl[1] >= 5 ? "by a lot" : kl[1].toFixed(1) + "× as likely"}).`);
    const qd = D.filter(it => it.s).map(it => NC.rhythmOf(it.s)).filter(h => ["stalled", "hiatus", "late"].includes(h.state)).length, qk = K.filter(it => it.s).map(it => NC.rhythmOf(it.s)).filter(h => ["stalled", "hiatus", "late"].includes(h.state)).length;
    if (qd / D.length >= .25 && qd / D.length > 1.5 * qk / K.length) bul.push(`${pct(qd / D.length)} of them have gone quiet (late or on hiatus). Long waits might break the habit.`);
    const cd = median(D.map(it => it.community).filter(Boolean)), ck = median(K.map(it => it.community).filter(Boolean));
    if (cd && ck && ck - cd >= 5) bul.push(`Other readers rate them lower too (${Math.round(cd)}% vs ${Math.round(ck)}% on AniList), so some may just be weaker series.`);
    if (!bul.length) bul.push(`No clear pattern: what you drop looks a lot like what you finish, so it's probably more about timing than taste.`);
    box.innerHTML = out.join("") + `<ul class="tlist">${bul.map(b => `<li>${b}</li>`).join("")}</ul>`;
  }

  function renderBlind() {
    const box = $("tm-blind"), P = poolShares();
    if (!P) { box.innerHTML = `<p class="sub">${esc(T.poolNote || "Loading from AniList…")}</p>`; return; }
    const X = visItems(); if (X.length < 5) { box.innerHTML = `<p class="sub">Not enough here yet.</p>`; return; }
    const mine = themeShares(X), cand = new Set([...GENRES, ...[...P].filter(([, v]) => v >= .04).map(x => x[0])]);
    const rows = [...cand].filter(isTheme).map(f => [f, mine.get(f) || 0, P.get(f) || 0, X.filter(it => it.v.has(f)).length]).filter(x => x[2] >= .03);
    const never = rows.filter(x => x[3] === 0).sort((a, b) => b[2] - a[2]).slice(0, 8);
    const rare = rows.filter(x => x[3] > 0 && x[1] < .35 * x[2]).sort((a, b) => a[1] / a[2] - b[1] / b[2]).slice(0, 8);
    const chip = ([f, m, p, c]) => `<button class="chip" data-tmblind="${esc(f)}" aria-pressed="${T.focus === f}" title="In ${pct(p)} of popular titles · ${c} of yours">${esc(f)} <em>${c}</em></button>`;
    box.innerHTML = (never.length ? `<p class="sub" style="margin:0 0 6px"><b>Never tried</b></p><div class="tchips">${never.map(chip).join("")}</div>` : "") +
      (rare.length ? `<p class="sub" style="margin:12px 0 6px"><b>Rarely</b> (the number is how many of yours have it)</p><div class="tchips">${rare.map(chip).join("")}</div>` : "") +
      (!never.length && !rare.length ? `<p class="sub">You've tried a bit of everything: no big gaps compared with popular titles.</p>` : "");
  }

  // ---------- picks
  async function loadPool() {
    try { const c = JSON.parse(localStorage.getItem("nc.tastepool") || "null"); if (c && c.v === 3 && Date.now() - c.at < 7 * DAY) { T.pool = c.media; return; } } catch (e) {}
    const q = `query($t:MediaType,$p:Int,$s:[MediaSort]){Page(page:$p,perPage:50){media(type:$t,isAdult:false,sort:$s){${PF}}}}`;
    const jobs = []; for (const t of ["MANGA", "ANIME"]) { for (const p of [1, 2, 3]) jobs.push([t, p, ["POPULARITY_DESC"]]); for (const p of [1, 2]) jobs.push([t, p, ["SCORE_DESC"]]); }
    const seen = new Map();
    for (const [t, p, s] of jobs) {
      try { const d = await NC.alPub(q, { t, p, s }); for (const m of d.Page.media) if (!m.isAdult && m.format !== "NOVEL") seen.set(m.id, trim(m)); }
      catch (e) { T.poolNote = `Couldn't reach AniList (${e.message}). Blind spots and picks need it; try again in a minute.`; }
    }
    if (seen.size) { T.pool = [...seen.values()]; try { localStorage.setItem("nc.tastepool", JSON.stringify({ v: 3, at: Date.now(), media: T.pool })); } catch (e) {} }
  }
  async function loadFocus(f) {   // a blind spot with few picks in the pool: ask AniList for the best of it
    const isG = GENRES.includes(f), types = T.F.type === "both" ? ["MANGA", "ANIME"] : [T.F.type.toUpperCase()];
    const q = `query($t:MediaType,$g:[String],$tag:[String]){Page(perPage:30){media(type:$t,isAdult:false,sort:[SCORE_DESC],${isG ? "genre_in:$g" : "tag_in:$tag,minimumTagRank:60"}, popularity_greater:5000){${PF}}}}`;
    for (const t of types) { try { const d = await NC.alPub(q, isG ? { t, g: [f] } : { t, tag: [f] }); for (const m of d.Page.media) if (!m.isAdult && m.format !== "NOVEL" && !T.pool.some(x => x.id === m.id)) T.pool.push(trim(m)); } catch (e) {} }
  }
  function cos(a, b) { let s = 0, na = 0, nb = 0; for (const [f, x] of a) { na += x * x; const y = b.get(f); if (y) s += x * y; } for (const y of b.values()) nb += y * y; return na && nb ? s / Math.sqrt(na * nb) : 0; }
  async function renderSug(fetchFocus) {
    const box = $("tm-sug");
    $("tm-focus").innerHTML = T.focus ? `Only: <b>${esc(T.focus)}</b> <button class="link" id="tm-unfocus">show all</button>` : "";
    if (!T.pool) { box.innerHTML = `<p class="fstatus">${esc(T.poolNote || "Loading picks from AniList…")}</p>`; return; }
    const X = visItems(); if (X.length < 5) { box.innerHTML = `<p class="fstatus">Not enough here yet to suggest anything.</p>`; return; }
    const okType = m => T.F.type === "both" || (T.F.type === "anime") === (m.type === "ANIME");
    const mine = new Set(T.items.map(it => it.id).filter(Boolean));
    // not something you know already: no sequels (anything with a prequel), nothing related to your own works (e.g. the anime of a manga you read)
    let C = T.pool.filter(m => okType(m) && !mine.has(m.id) && !SEQUEL_TITLE.test(m.title.english || m.title.romaji || "") &&
      !(m.rel || []).some(([t, id, f]) => (t === "PREQUEL" && (["TV", "TV_SHORT", "MANGA"].includes(f) || ["MOVIE", "OVA", "SPECIAL", "ONA"].includes(m.format))) || t === "PARENT" || mine.has(id)));
    if (T.focus) {
      C = C.filter(m => featsOf(m.genres, mediaTags(m)).has(T.focus));
      if (C.length < 6 && fetchFocus) { box.innerHTML = `<p class="fstatus">Looking for good ${esc(T.focus)} titles…</p>`; await loadFocus(T.focus); return renderSug(false); }
    }
    if (!C.length) { box.innerHTML = `<p class="fstatus">Nothing new to suggest with these filters.</p>`; return; }
    // your taste as one mix of themes: liked works count more, dropped ones count against
    const tv = new Map(); for (const it of X) { const w = it.status === "dropped" ? -.5 : liked(it); for (const [f, x] of it.v) tv.set(f, (tv.get(f) || 0) + w * x); }
    for (const [f, x] of tv) if (x <= 0) tv.delete(f);
    const share = themeShares(X), favs = [...share].filter(([f]) => isTheme(f)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const cv = C.map(m => featsOf(m.genres, mediaTags(m)));
    const sims = cv.map(v => cos(tv, v)), order = sims.map((s, i) => i).sort((a, b) => sims[a] - sims[b]), rank = new Float32Array(C.length);
    order.forEach((i, r) => { rank[i] = C.length > 1 ? r / (C.length - 1) : 1; });
    const target = 1 - T.adv / 100;
    const score = C.map((m, i) => -Math.abs(rank[i] - target) * 4 + (m.averageScore || 60) / 100 * .9 + Math.log10(1 + (m.popularity || 0)) / 6 * .3);
    const picked = [], left = C.map((_, i) => i).sort((a, b) => score[b] - score[a]).slice(0, 80);
    while (picked.length < 12 && left.length) {   // keep the picks different from each other
      let bi = 0, bs = -Infinity;
      left.forEach((i, k) => { const pen = picked.length ? Math.max(...picked.map(j => cos(cv[i], cv[j]))) : 0, s = score[i] - 1.4 * Math.max(0, pen - .55); if (s > bs) { bs = s; bi = k; } });
      picked.push(left.splice(bi, 1)[0]);
    }
    const likedItems = X.filter(it => it.status !== "dropped" && liked(it) >= .55);
    box.innerHTML = `<div class="tgrid">${picked.map(i => {
      const m = C[i], v = cv[i], title = m.title.english || m.title.romaji;
      const shared = favs.filter(f => v.has(f)).slice(0, 2), novel = [...v].filter(([f]) => isTheme(f) && (share.get(f) || 0) < .05).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 2);
      let near = null, nb = 0; for (const it of likedItems) { const s = cos(it.v, v); if (s > nb) { nb = s; near = it; } }
      let why;
      if (T.adv < 34 || !novel.length) why = near ? `Close to ${near.title}${near.score != null ? ` (your ${near.score})` : ""}${shared.length ? `: ${list(shared).toLowerCase()}` : ""}.` : `Lots of the ${list(shared).toLowerCase()} you like.`;
      else if (T.adv < 67) why = shared.length ? `Has the ${list(shared).toLowerCase()} you like, plus ${list(novel).toLowerCase()}, which you rarely go for.` : `New ground for you: ${list(novel).toLowerCase()}.`;
      else why = shared.length ? `Mostly new ground (${list(novel).toLowerCase()}), but the ${shared[0].toLowerCase()} might keep you hooked.` : `Something different: ${list(novel).toLowerCase()}${m.averageScore ? `, and AniList fans rate it ${m.averageScore}%` : ""}.`;
      const meta = [m.type === "ANIME" ? "anime" : C_TO_KIND[m.countryOfOrigin] || "manga", m.startDate && m.startDate.year, m.type === "ANIME" ? (m.episodes ? m.episodes + " ep" : "") : (m.chapters ? m.chapters + " ch" : ""), m.averageScore ? "★" + m.averageScore + "%" : ""].filter(Boolean).join(" · ");
      return `<div class="cardwrap"><button class="card" data-tmmedia="${m.id}"><div class="cover">${m.coverImage && m.coverImage.large ? `<img src="${esc(m.coverImage.large)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</div><div class="ctitle">${esc(title)}</div><div class="cmeta"><span>${esc(meta)}</span></div><div class="why">${esc(why)}</div></button></div>`;
    }).join("")}</div>`;
  }

  // ---------- over time
  function renderTime() {
    const basis = T.F.basis, X = T.items.filter(it => pass(it, true) && it.status !== "plan");
    const key = it => basis === "started" ? (it.when ? new Date(it.when).getUTCFullYear() : null) : (it.year ? bucket(it.year) : null);
    const dated = X.filter(it => key(it) != null);
    const firstLog = Object.keys(NC.st.log || {}).sort()[0];
    $("tm-time-sub").textContent = basis === "started"
      ? `By the year you started each one. Only ${dated.length} of ${X.length} have a date (from AniList${firstLog ? `, and what you've marked here since ${firstLog}` : ""}); this fills in as you go. Switch Time to “When it came out” above for the full picture.`
      : `By when each work came out (${dated.length} of ${X.length} have a year). Switch Time to “When I started it” to see your own timeline.`;
    const groups = new Map(); for (const it of dated) { const k = String(key(it)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    // each row covers the years from..to; years with very few works are folded into the row before
    const span = k => { const a = parseInt(k, 10); return [a, /s$/.test(k) ? a + 9 : /–/.test(k) ? a + 4 : a]; };
    const merged = [];
    for (const [k, its] of [...groups].sort((a, b) => parseInt(a[0]) - parseInt(b[0]))) {
      const [a, b] = span(k), last = merged[merged.length - 1];
      if (last && groups.size > 4 && (last.its.length < 3 || its.length < 3)) { last.to = b; last.its = last.its.concat(its); }
      else merged.push({ from: a, to: b, its: its.slice() });
    }
    let rows = merged.map(r => [r.from === r.to ? String(r.from) : `${r.from}–${String(r.to).slice(2)}`, r.its]);
    if (!rows.length) { $("tm-time").innerHTML = `<p class="sub">Nothing dated yet.</p>`; return; }
    const overall = themeShares(dated, liked), mx = Math.max(...rows.map(r => r[1].length));
    let prev = null; const html = [];
    for (const [label, its] of rows) {
      const sh = themeShares(its, liked), need = Math.max(2, its.length * .2), top = [...sh].filter(([f]) => its.filter(it => it.v.has(f)).length >= need).sort((a, b) => b[1] * Math.sqrt(b[1] / (overall.get(b[0]) || 1)) - a[1] * Math.sqrt(a[1] / (overall.get(a[0]) || 1))).slice(0, 3).map(x => x[0]);
      let ch = "";
      if (prev && its.length >= 3) {
        const diff = [...new Set([...sh.keys(), ...prev.keys()])].map(f => [f, (sh.get(f) || 0) - (prev.get(f) || 0)]);
        const up = diff.filter(x => x[1] >= .1).sort((a, b) => b[1] - a[1])[0], dn = diff.filter(x => x[1] <= -.1).sort((a, b) => a[1] - b[1])[0];
        ch = [up ? `↑ ${up[0]}` : "", dn ? `↓ ${dn[0]}` : ""].filter(Boolean).join("  ");
      }
      const rated = its.filter(it => it.score != null), avg = rated.length >= 2 ? (rated.reduce((a, it) => a + it.score, 0) / rated.length).toFixed(1) : "";
      html.push(`<div class="trow"><b>${esc(label)}</b><span class="tbar"><i style="width:${Math.max(2, Math.round(its.length / mx * 100))}%"></i></span><em>${its.length}${avg ? ` · ★${avg}` : ""}</em><span>${esc(top.join(", "))}</span><span class="tchg">${esc(ch)}</span></div>`);
      if (its.length >= 3) prev = sh;
    }
    let sum = "";
    if (rows.length >= 3) {
      const third = Math.max(1, Math.floor(rows.length / 3)), early = themeShares(rows.slice(0, third).flatMap(r => r[1]), liked), late = themeShares(rows.slice(-third).flatMap(r => r[1]), liked);
      const fs = [...new Set([...early.keys(), ...late.keys()])].map(f => [f, (late.get(f) || 0) - (early.get(f) || 0)]);
      const up = fs.filter(x => x[1] >= .08).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]), dn = fs.filter(x => x[1] <= -.08).sort((a, b) => a[1] - b[1]).slice(0, 2).map(x => x[0]);
      if (up.length || dn.length) sum = `<p style="margin:0 0 10px">${basis === "started" ? "Over time you've moved" : "Compared with the older works you read, the newer ones lean"} ${up.length ? `towards <b>${esc(list(up))}</b>` : ""}${up.length && dn.length ? " and " : ""}${dn.length ? `away from <b>${esc(list(dn))}</b>` : ""}.</p>`;
    }
    $("tm-time").innerHTML = sum + `<div class="ttime"><div class="trow thead"><b>${basis === "started" ? "Started" : "Came out"}</b><span>How many</span><em></em><span>Stands out</span><span>vs before</span></div>${html.join("")}</div>`;
  }

  // ---------- open
  async function show() {
    if (T.busy) return;
    if (!T.built) { shell(); T.built = true; }
    T.busy = true;
    const status = $("tm-status");
    try {
      status.textContent = "Reading your lists…";
      const al = await loadAniList(); T.alNote = al.note || "";
      T.items = buildItems(al);
      for (const it of T.items) it.nofeat = it.v.size === 0;
      const mapItems = T.items.filter(it => !it.nofeat);
      if (!T.F.basis) { const dated = T.items.filter(it => it.when).length; T.F.basis = dated >= .3 * T.items.length ? "started" : "released"; $("tm-basis").value = T.F.basis; }
      if (!T.F.color) { T.F.color = T.items.some(it => it.type === "anime") ? "type" : "status"; $("tm-color").value = T.F.color; }
      // the map only depends on which works there are and what they're about, so it's kept until that changes
      const sig = hash(mapItems.map(it => it.key + ":" + [...it.v.keys()].sort().join(",")).join("|"));
      let pos = null;
      try { const c = JSON.parse(localStorage.getItem("nc.tastemap") || "null"); if (c && c.sig === sig) pos = Float32Array.from(c.y); } catch (e) {}
      if (pos && pos.length === 2 * mapItems.length) T.Y = scatter(pos);
      else if (sig !== T.sig || !T.Y) {
        T.Y = null; T.view = null;
        const y = await layout(mapItems, (Y, p) => { status.textContent = `Arranging your map… ${Math.round(p * 100)}%`; if (Y) { T.Y = scatter(Y); T.vis = T.items.map(it => pass(it)); if (!T.view || p < .3) fit(); draw(); } });
        T.Y = scatter(y);
        try { localStorage.setItem("nc.tastemap", JSON.stringify({ sig, y: Array.from(y, v => Math.round(v * 100) / 100) })); } catch (e) {}
      }
      T.sig = sig; T.view = null; fit();
      T.clusters = cluster(T.items.map((it, i) => it).filter((it, i) => !it.nofeat), compact());
      remapGroups();
      status.textContent = "";
      refresh();
      if (!T.pool) { await loadPool(); renderProfile(); renderBlind(); renderSug(); }
    } catch (e) { status.textContent = "Something went wrong: " + e.message; console.error(e); }
    T.busy = false;
  }
  // map positions are computed for works with genre info; spread them over the full item list (others get none)
  function scatter(Y) {
    const out = new Float32Array(2 * T.items.length); let k = 0;
    T.items.forEach((it, i) => { if (!it.nofeat) { out[2 * i] = Y[2 * k]; out[2 * i + 1] = Y[2 * k + 1]; k++; } });
    return out;
  }
  function compact() { const idx = T.items.map((it, i) => i).filter(i => !T.items[i].nofeat), Y = new Float32Array(2 * idx.length); idx.forEach((i, k) => { Y[2 * k] = T.Y[2 * i]; Y[2 * k + 1] = T.Y[2 * i + 1]; }); T._idx = idx; return Y; }
  function remapGroups() { for (const g of T.clusters) g.mem = g.mem.map(k => T._idx[k]); }

  window.NCTaste = { show, redraw: () => draw() };
})();
