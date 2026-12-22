/* Next Chapter: sync between your devices (phone and PC).
   Your marks (progress, lists, scores, favourites, notes, removed series, reading log, site order) are kept in one
   secret file in your own GitHub account (a "gist"), encrypted before they leave the browser. Every device you connect reads it,
   joins it with its own marks and writes the result back. For each mark, the newest change wins.
   The GitHub key can only touch gists. It stays in this browser; a phone gets it through a one-time QR code. */
window.NCDevSync = (st, hooks) => {
  const K = "nc.sync", FILE = "next-chapter-sync.txt", PAIR = "next-chapter-pair.txt", API = "https://api.github.com";
  const MAPS = ["progress", "lists", "score", "fav", "notes", "readAt", "hidden", "srcLatest", "down"];
  const KEY_PAGE = "https://github.com/settings/tokens/new?scopes=gist&description=Next%20Chapter%20sync";
  const J = JSON.stringify, enc = new TextEncoder(), dec = new TextDecoder();
  let cfg = { token: null, gist: null, mt: {}, at: null, pairs: [] };
  const readCfg = () => { try { return JSON.parse(localStorage.getItem(K) || "null"); } catch (e) { return null; } };
  Object.assign(cfg, readCfg() || {});
  const keep = () => { try { localStorage.setItem(K, J(cfg)); } catch (e) {} };
  let shadow = new Map(), state = "", error = "", running = null, again = false, timer = null, pairUrl = "", dirty = false;

  // ----- noticing what changed on this device, and when
  function* marks() {
    for (const m of MAPS) for (const k in st[m] || {}) if (st[m][k] != null) yield [m + "|" + k, st[m][k]];
    yield ["cfg|pref", st.pref];
  }
  const snap = () => { shadow = new Map(); for (const [k, v] of marks()) shadow.set(k, J(v)); };
  snap(); let logShadow = J(st.log);
  function changed() {
    const now = Date.now(), seen = new Set(); let any = false;
    for (const [k, v] of marks()) { seen.add(k); const s = J(v); if (shadow.get(k) !== s) { shadow.set(k, s); cfg.mt[k] = now; any = true; } }
    for (const k of [...shadow.keys()]) if (!seen.has(k)) { shadow.delete(k); cfg.mt[k] = now; any = true; }
    const l = J(st.log); if (l !== logShadow) { logShadow = l; any = true; }
    if (!any || !cfg.token) { if (!cfg.token) cfg.mt = {}; return; }
    dirty = true; keep(); clearTimeout(timer); timer = setTimeout(sync, 4000);
  }
  // two entries of one series were joined: the mark keeps the time it was really made
  function fold(old, id) {
    if (!cfg.token) return;
    for (const m of MAPS) {
      const a = m + "|" + old, b = m + "|" + id;
      if (!shadow.has(a)) continue;
      cfg.mt[b] = Math.max(cfg.mt[a] || 0, cfg.mt[b] || 0); cfg.mt[a] = Date.now();
      shadow.delete(a); if (st[m][id] != null) shadow.set(b, J(st[m][id]));
    }
    keep();
  }

  // ----- joining two copies
  function build() {
    const d = { v: 1, m: {}, log: st.log };
    for (const [k, v] of marks()) d.m[k] = [v, cfg.mt[k] || 0];
    for (const k in cfg.mt) if (!d.m[k]) d.m[k] = [null, cfg.mt[k]];
    return d;
  }
  function pick(k, a, b) {
    if (!a) return b; if (!b) return a;
    if (k.startsWith("progress|") && a[0] != null && b[0] != null && (!a[1] || !b[1])) return [Math.max(a[0], b[0]), Math.max(a[1], b[1])];   // marks from before sync: furthest wins
    if (a[1] !== b[1]) return a[1] > b[1] ? a : b;
    if (k.startsWith("progress|") && a[0] != null && b[0] != null) return a[0] >= b[0] ? a : b;
    return J(a[0]) >= J(b[0]) ? a : b;
  }
  function join(a, b) {
    const out = { v: 1, m: {}, log: {} };
    for (const k of new Set([...Object.keys(a.m), ...Object.keys(b.m)])) out.m[k] = pick(k, a.m[k], b.m[k]);
    for (const x of [a.log || {}, b.log || {}]) for (const day in x) { const o = out.log[day] || (out.log[day] = {}); for (const id in x[day]) o[id] = Math.max(o[id] || 0, x[day][id]); }
    return out;
  }
  // time 0 = made before this device ever synced. After the first sync it becomes 1, so any later change (also a lower number) wins.
  const settle = d => { for (const k in d.m) if (!d.m[k][1]) d.m[k] = [d.m[k][0], 1]; return d; };
  const canon = d => J([Object.keys(d.m).sort().map(k => [k, d.m[k]]), Object.keys(d.log).sort().map(x => [x, Object.keys(d.log[x]).sort().map(i => [i, d.log[x][i]])])]);
  function apply(d) {
    for (const k in d.m) {
      const i = k.indexOf("|"), m = k.slice(0, i), id = k.slice(i + 1), [v, t] = d.m[k];
      if (t) cfg.mt[k] = t;
      if (m === "cfg") { if (id === "pref" && Array.isArray(v)) st.pref.splice(0, st.pref.length, ...v, ...st.pref.filter(x => !v.includes(x))); continue; }
      if (!MAPS.includes(m) || id === "__proto__") continue;
      if (v == null) delete st[m][id]; else st[m][id] = v;
    }
    for (const day in d.log) st.log[day] = d.log[day];
    snap(); logShadow = J(st.log);
  }

  // ----- encryption and GitHub
  const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
  const pipe = async (u, t) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(t)).arrayBuffer());
  const aes = async secret => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("next-chapter|" + secret)), "AES-GCM", false, ["encrypt", "decrypt"]);
  async function lock(text, secret) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), body = await pipe(enc.encode(text), new CompressionStream("gzip"));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(secret), body)), out = new Uint8Array(12 + c.length);
    out.set(iv); out.set(c, 12); return b64(out);
  }
  async function unlock(s, secret) {
    const u = un64(s), p = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, await aes(secret), u.subarray(12)));
    return dec.decode(await pipe(p, new DecompressionStream("gzip")));
  }
  async function gh(method, path, body, token = cfg.token) {
    let r;
    try { r = await fetch(API + path, { method, cache: "no-store", headers: Object.assign({ Accept: "application/vnd.github+json" }, token ? { Authorization: "Bearer " + token } : {}), body: body ? J(body) : undefined }); }
    catch (e) { throw Object.assign(new Error("No connection to GitHub. It tries again by itself."), { code: 0 }); }
    if (r.ok) return r.status === 204 ? null : r.json();
    const msg = r.status === 401 ? "GitHub didn't accept the key. It may have expired or been deleted: make a new one." : r.status === 403 ? "GitHub refused: the key needs the “gist” permission, or it's being asked too often." : "GitHub answered with error " + r.status + ".";
    throw Object.assign(new Error(msg), { code: r.status });
  }
  async function findGist() {
    const l = (await gh("GET", "/gists?per_page=100")).filter(g => g.files && g.files[FILE]).sort((a, b) => a.created_at.localeCompare(b.created_at));
    return l.length ? l[0].id : null;
  }
  async function pull() {
    if (!cfg.gist) cfg.gist = await findGist();
    if (!cfg.gist) return null;
    let g; try { g = await gh("GET", "/gists/" + cfg.gist); } catch (e) { if (e.code !== 404) throw e; cfg.gist = await findGist(); if (!cfg.gist) return null; g = await gh("GET", "/gists/" + cfg.gist); }
    const f = g.files[FILE]; if (!f) return null;
    const text = f.truncated ? await (await fetch(f.raw_url, { cache: "no-store" })).text() : f.content;
    try { return JSON.parse(await unlock(text, cfg.token)); } catch (e) { throw Object.assign(new Error("The saved copy was made with a different key."), { code: "key" }); }
  }
  async function push(d) {
    const files = { [FILE]: { content: await lock(J(d), cfg.token) } };
    if (cfg.gist) await gh("PATCH", "/gists/" + cfg.gist, { files });
    else cfg.gist = (await gh("POST", "/gists", { public: false, description: "Next Chapter: synced marks (encrypted)", files })).id;
  }

  // ----- one sync: read, join, save here, write back only if something is new
  function sync(force) {
    if (!cfg.token) return Promise.resolve();
    if (running) { again = true; return running; }
    clearTimeout(timer); state = "busy"; draw();
    running = (async () => {
      try {
        const remote = force === true ? null : await pull(), mine = build(), both = settle(join(mine, remote || { m: {}, log: {} }));
        dirty = false;
        if (canon(both) !== canon(mine)) { apply(both); hooks.applied(); }
        const now = build();
        if (!remote || canon(join(now, remote)) !== canon(remote)) await push(now);
        cfg.at = new Date().toISOString(); state = "ok"; error = "";
      } catch (e) { state = e.code === "key" ? "key" : "error"; error = e.message; dirty = true; }
      keep(); running = null; draw();
      if (again) { again = false; sync(); }
    })();
    return running;
  }
  document.addEventListener("visibilitychange", () => { if (cfg.token && (document.visibilityState === "visible" || dirty)) sync(); });
  addEventListener("online", () => sync());
  setInterval(() => { if (document.visibilityState === "visible") sync(); }, 5 * 60 * 1000);

  // ----- connecting a phone: the QR holds a one-time code, not the key itself
  async function pair() {
    const code = b64(crypto.getRandomValues(new Uint8Array(18))).replace(/\+/g, "-").replace(/\//g, "_");
    const g = await gh("POST", "/gists", { public: false, description: "Next Chapter: one-time code for connecting a device (removes itself)", files: { [PAIR]: { content: await lock(cfg.token, code) } } });
    cfg.pairs.push([g.id, Date.now()]); keep();
    pairUrl = location.origin + location.pathname + "#pair=" + g.id + "." + code;
    setTimeout(() => { tidy(); pairUrl = ""; draw(); }, 10 * 60 * 1000 + 1000);
    if (!window.qrcode) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "qr.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); }).catch(() => {});
    draw();
  }
  function tidy() {   // remove one-time codes older than 10 minutes
    for (const p of cfg.pairs.slice()) if (Date.now() - p[1] > 10 * 60 * 1000) gh("DELETE", "/gists/" + p[0]).catch(e => { if (e.code !== 404) throw e; }).then(() => { cfg.pairs = cfg.pairs.filter(x => x[0] !== p[0]); keep(); }).catch(() => {});
  }
  async function readPair() {
    const m = location.hash.match(/^#pair=([0-9a-f]+)\.([\w-]+)$/); if (!m) return false;
    history.replaceState(null, "", location.pathname); hooks.settings();
    state = "busy"; draw();
    try {
      const g = await gh("GET", "/gists/" + m[1], null, null), t = await unlock(g.files[PAIR].content, m[2]);
      cfg.token = t; cfg.gist = null; keep();
      gh("DELETE", "/gists/" + m[1]).catch(() => {});
      await sync(); if (state === "ok") hooks.toast("This device is connected");
    } catch (e) { if (!cfg.token) { state = "error"; error = e.code === 404 || !e.code ? "That code has expired or was already used. Make a new one on your other device." : e.message; } draw(); }
    return true;
  }

  // ----- the Settings panel
  function draw() {
    const el = document.getElementById("dev-sync"); if (!el) return;
    const typing = document.getElementById("ds-key"); if (typing && typing.value && !cfg.token && state !== "error") return;
    const err = state === "error" || state === "key" ? `<p class="warnline" style="margin:0 0 10px">${hooks.esc(error)}</p>` : "";
    if (!cfg.token) {
      el.innerHTML = `<p class="sub" style="margin:0 0 10px">Keeps progress, lists, scores, favourites and notes the same on your phone and PC, automatically. Saved encrypted in your own GitHub account. Set it up once, on the device that has your marks:</p>${err}
        <ol class="steps"><li><a class="btn sm" href="${KEY_PAGE}" target="_blank" rel="noopener">Open GitHub's key page</a> “gist” is already ticked. Under Expiration choose <b>No expiration</b>, then press <b>Generate token</b> at the bottom and copy it.</li>
        <li><label for="ds-key">Paste it here:</label> <input id="ds-key" type="password" autocomplete="off" spellcheck="false" placeholder="ghp_…" style="width:100%;margin-top:6px;padding:9px 11px;border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--ink)"></li></ol>
        <div class="prog"><button class="btn primary" id="ds-on"${state === "busy" ? " disabled" : ""}>${state === "busy" ? "Connecting…" : "Turn on sync"}</button></div>
        <p class="sub" style="margin:10px 0 0">Second device? Don't repeat this. Use <b>Connect my phone</b> on the first one.</p>`;
      return;
    }
    let qr = "";
    if (pairUrl) {
      if (window.qrcode) { const q = window.qrcode(0, "M"); q.addData(pairUrl); q.make(); qr = `<div style="background:#fff;padding:12px;border-radius:12px;width:220px;margin:12px 0 8px">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>`; }
      qr += `<p class="sub" style="margin:0 0 8px">Scan with your phone's camera and open the link. Works once, for 10 minutes. <button class="link" id="ds-copy">Copy the link instead</button></p>`;
    }
    el.innerHTML = `<p class="sub" style="margin:0 0 10px">${state === "busy" ? "Syncing…" : cfg.at ? `On. Last synced ${Date.now() - Date.parse(cfg.at) < 90000 ? "just now" : hooks.esc(hooks.ago(cfg.at))}.` : "On."} Changes go out a few seconds after you make them, and come in when you open or return to the page.</p>${err}${qr}
      <div class="prog"><button class="btn primary" id="ds-pair">${pairUrl ? "New code" : "Connect my phone"}</button><button class="btn" id="ds-now">Sync now</button>${state === "key" ? `<button class="btn" id="ds-force">Replace it with this device's marks</button>` : ""}<button class="btn" id="ds-off">Turn off here</button></div>`;
  }
  document.addEventListener("click", async e => {
    const id = e.target.id;
    if (id === "ds-on") {
      const v = document.getElementById("ds-key").value.trim(); if (!v) { hooks.toast("Paste the key first"); return; }
      document.getElementById("ds-key").value = ""; cfg.token = v; cfg.gist = null; await sync();
      if (state === "ok") hooks.toast("Sync is on"); else if (state !== "key") { cfg.token = null; keep(); draw(); }
    } else if (id === "ds-now") { await sync(); hooks.toast(state === "ok" ? "Synced" : error); }
    else if (id === "ds-pair") { e.target.disabled = true; try { await pair(); } catch (x) { state = "error"; error = x.message; draw(); } }
    else if (id === "ds-copy") { try { await navigator.clipboard.writeText(pairUrl); hooks.toast("Link copied: open it on your phone"); } catch (x) { hooks.toast("Couldn't copy, scan the code instead"); } }
    else if (id === "ds-force") sync(true);
    else if (id === "ds-off") { cfg = { token: null, gist: null, mt: {}, at: null, pairs: [] }; keep(); state = ""; pairUrl = ""; draw(); hooks.toast("Sync is off here. Your marks stay on this device."); }
  });
  return { changed, fold, draw, sync, start: async () => { if (!await readPair()) { if (cfg.token) { tidy(); await sync(); } } } };
};
