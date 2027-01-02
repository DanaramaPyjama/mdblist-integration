// MDBList Integration 1.1.1
// Any skin can open the panel for a title:
//   from a page or the player: RunScript(mdblist-pyjama.title,$INFO[Page.Id])
//   from a cast row:          RunScript(mdblist-pyjama.person,$INFO[ListItem.Title]), for someone in what's playing
//   everything that's paused: RunScript(mdblist-pyjama.paused)
//   from an older skin's hold-OK menu: RunScript(mdblist-pyjama.menu,$INFO[Page.Id]) and then Back. Not needed now, as the add-on has its own button there
const API = "https://api.mdblist.com";
const GUID = /^[0-9a-f]{32}$|^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const shown = {};                     // spoilers opened with OK
const setting = (id) => String(app.settings.get(id) || "").trim();
const same = (a, b) => String(a).replace(/-/g, "").toLowerCase() === String(b).replace(/-/g, "").toLowerCase();
const why = (x) => String((x && x.message) || x);
const clean = (v) => String(v === undefined || v === null ? "" : v).trim();
const NO_KEY = "Add your MDBList API key in Settings, Add-ons, MDBList Integration.";

// The panel: its title, status line, message and unsent text.
const p = { typed: "", id: null, noted: "", notedAt: 0, where: "" };
p.status = (t) => app.set("status", String(t));
p.notice = (t) => { p.noted = t; p.notedAt = Date.now(); p.status(t); };
p.normal = (t) => p.status((Date.now() - p.notedAt < 8000 ? p.noted + "  ·  " : "") + t);
p.show = () => app.set("typed", p.typed.length > 40 ? p.typed.slice(0, 40) + "…" : p.typed);

// ---------- What is playing?
let nowId = null, lastId = null;
function findId(v, depth) {
  if (typeof v === "string") return GUID.test(v) ? v : null;
  if (!v || typeof v !== "object" || depth > 3) return null;
  const keys = Object.keys(v).filter((k) => !/user|session|server|source|series|season|parent|device|image|tag/i.test(k));
  for (const k of keys) if (/id$/i.test(k) && GUID.test(String(v[k]))) return String(v[k]);
  for (const k of keys) if (v[k] && typeof v[k] === "object") { const id = findId(v[k], depth + 1); if (id) return id; }
  return null;
}
function remember(id) { if (lastId !== id) { lastId = id; Promise.resolve(app.storage.set("last", id)).catch(() => {}); } }
const restored = Promise.resolve().then(() => app.storage.get("last")).then((id) => { if (id && !lastId) lastId = String(id); }, () => {});
app.on("playback", (...args) => {
  let id = null;
  for (const a of args) id = id || findId(a, 0);
  const e = args[0], over = !!id && !(e && e.state === "stopped");
  app.set("video", over ? "on" : "");
  if (id) remember(id);
  if (id && nowId && same(id, nowId)) return;
  nowId = id;
  seenText = {}; seenId = null;                  // you may have finished something
});
app.on("setting", () => { caches = {}; seenText = {}; seenId = null; rated = null; app.refresh("comments"); if (testedKey !== null && setting("key") !== testedKey) testKey().then(() => { if (setting("key")) app.toast("MDBList: " + app.get("testkey")); }); });      // a new key is tested straight away

// ---------- Jellyfin and MDBList
const asked = {};                               // several parts of the panel want the same title at once: ask once
function item(id) {
  const k = String(id).replace(/-/g, "").toLowerCase(), have = asked[k];
  if (have && Date.now() - have.at < 60000) return have.it;
  const it = fetchItem(id);
  asked[k] = { at: Date.now(), it };
  it.catch(() => { delete asked[k]; });
  return it;
}
async function fetchItem(id) {
  const got = await app.jellyfin("/Items", { ids: id, fields: "ProviderIds" });
  if (!got.Items || !got.Items.length) throw new Error("Jellyfin doesn't know item " + id);
  return got.Items[0];
}

// ---------- MDBList
// Requests this add-on has made since MDBList's daily count last went back to nothing. "until" is when it next does.
const AGENT = "MDBListIntegration/1.1.1 (Realfin add-on; https://github.com/DanaramaPyjama/mdblist-integration)";
let own = { n: 0, until: 0 };
const ownLoaded = Promise.resolve().then(() => app.storage.get("calls")).then((x) => { if (x && x.until > Date.now()) own = { n: own.n + (Number(x.n) || 0), until: x.until }; }, () => {});
function keepOwn() { Promise.resolve(app.storage.set("calls", own)).catch(() => {}); }
function counted(options) {
  if (Date.now() >= own.until) own = { n: own.until ? 0 : own.n, until: Date.now() + 86400000 };
  own.n++; ownLoaded.then(keepOwn);
  return Object.assign({}, options, { headers: Object.assign({ "User-Agent": AGENT }, options && options.headers) });
}
async function mdb(path, query, options) {
  const q = Object.assign({}, query, { apikey: setting("key") });
  const r = await fetch(API + path + "?" + Object.keys(q).map((k) => k + "=" + encodeURIComponent(q[k])).join("&"), counted(options));
  if (r.status === 404) return null;
  if (r.status === 401) throw new Error("MDBList didn't accept the API key");
  if (r.status === 403) throw new Error(options ? "MDBList won't let this account do that" : "MDBList didn't accept the API key");
  if (r.status === 429) throw new Error("MDBList's request limit has been reached. Try again later");
  let j = null;
  try { j = await r.json(); } catch (x) { if (options && r.status < 300) return {}; throw x; }      // some changes answer with nothing
  if (j && j.error) throw new Error("MDBList: " + j.error);
  return j;
}
const provider = (it, name) => { const p = it.ProviderIds || {}; const k = Object.keys(p).find((x) => x.toLowerCase() === name); return k ? p[k] : null; };

async function tmdbOf(it, type) {
  const own = provider(it, "tmdb");
  if (own) return own;
  for (const name of ["imdb", "tvdb"]) {
    const id = provider(it, name);
    if (!id) continue;
    const m = await mdb("/" + name + "/" + type + "/" + id + "/");
    const t = m && ((m.ids && m.ids.tmdb) || m.tmdbid || m.tmdb_id || m.tmdb);
    if (t) return t;
  }
  throw new Error("No TMDb, IMDb or TVDB ID for " + it.Name);
}
const daysApart = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;

async function target(it) {
  if (it.Type === "Series") return { type: "show", id: await tmdbOf(it, "show"), name: it.Name };
  if (it.Type !== "Episode") return { type: "movie", id: await tmdbOf(it, "movie"), name: it.Name };
  const s = it.ParentIndexNumber, e = it.IndexNumber, name = (it.SeriesName || "") + " S" + s + " E" + e;
  const own = provider(it, "tmdb");
  if (own) return { type: "episode", id: own, name };
  const show = await tmdbOf(await item(it.SeriesId), "show");
  const find = async (sh, se, ep) => { const d = await mdb("/shows/" + sh + "/seasons/" + se + "/air-dates"); return d && (d.episodes || []).find((x) => x.episode === ep); };
  let hit = await find(show, s, e);
  const wrong = hit && hit.air_date && it.PremiereDate && daysApart(hit.air_date, it.PremiereDate) > 3;
  if (!hit || wrong) {                // the library may number seasons the TVDB way
    const map = await mdb("/shows/" + show + "/tvdb-map");
    const m = map && (map.episodes || []).find((x) => x.season === s && x.episode === e);
    if (m) hit = (await find(m.show_tmdb || show, m.tmdb_season, m.tmdb_episode)) || hit;
  }
  if (!hit || !hit.tmdb) throw new Error("MDBList has no match for " + name);
  return { type: "episode", id: hit.tmdb, name };
}

function ago(when) {
  const m = Math.max(0, Math.floor((Date.now() - new Date(when)) / 60000));
  return m < 60 ? m + "m ago" : m < 1440 ? Math.floor(m / 60) + "h ago" : m < 43200 ? Math.floor(m / 1440) + "d ago" : m < 525600 ? Math.floor(m / 43200) + "mo ago" : Math.floor(m / 525600) + "y ago";
}
// Profile pictures. The add-on may only load them from the sites allowed in addon.xml.
const FACES = /^https:\/\/([a-z0-9-]+\.)*(mdblist\.com|gravatar\.com)\//i;
let faceSite = "";                              // a site it isn't allowed to use, so it can be added
function face(user) {
  let at = clean(user && (user.avatar_url || user.avatar));
  if (!at) return undefined;
  if (at.startsWith("//")) at = "https:" + at; else if (at.startsWith("/")) at = "https://mdblist.com" + at;
  if (FACES.test(at)) return at;
  faceSite = (at.match(/^https?:\/\/([^/]+)/i) || [null, at.slice(0, 40)])[1];
  return undefined;
}
function row(c) {
  const hide = c.spoiler && !shown[c.id] && !/^(true|1)$/.test(setting("spoilers"));
  const bits = [];
  if (c.user_rating) bits.push((Number(c.user_rating_precise) || c.user_rating) + "/10");
  if (c.like_count) bits.push(c.like_count + (c.like_count === 1 ? " like" : " likes"));
  if (c.reply_count) bits.push(c.reply_count + (c.reply_count === 1 ? " reply" : " replies"));
  bits.push(ago(c.created_at));
  const name = (c.user && (c.user.name || c.user.username)) || "Someone";
  return { id: String(c.id), title: name, meta: Array.from(name)[0].toUpperCase(), thumb: face(c.user), label2: bits.join("  "),
    plot: hide ? "This comment contains spoilers. Press OK to show it." : String(c.content || "").trim(), badge: c.spoiler ? "Spoiler" : "" };
}

// ---------- Loading and posting
let caches = {};
const cacheKey = (id) => String(id).replace(/-/g, "").toLowerCase();
async function load(id) {
  const have = caches[cacheKey(id)];
  if (have && Date.now() - have.at < 600000) return have;
  const t = await target(await item(id));
  let list = [], total = 0;
  for (let page = 0; page < 5; page++) {        // up to 500 comments
    const d = await mdb("/discussion/tmdb/" + t.type + "/" + t.id, { sort: setting("sort") || "popular", limit: 100, offset: page * 100 });
    if (!d) break;
    list = list.concat(d.comments || []); total = d.comment_count || total;
    if (!d.has_more) break;
  }
  return caches[cacheKey(id)] = { at: Date.now(), t, name: t.name, list, total };
}
const count = (c) => { const n = Math.max(c.total, c.list.length); return n ? n + (n === 1 ? " comment" : " comments") : "No comments yet"; };

let busy = false;
async function post(spoiler) {
  const text = p.typed.trim(), id = p.id;
  if (!text) return p.notice("Nothing written yet");
  if (!id) return p.notice("Not posted: I don't know which title this is for");
  if (busy) return;
  busy = true;
  p.notice("Posting…");
  try {
    const c = await load(id);
    const d = await mdb("/discussion/tmdb/" + c.t.type + "/" + c.t.id, {}, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text, spoiler }),
    });
    if (!d || !d.comment) throw new Error("MDBList didn't confirm it. Check the website before trying again");
    shown[d.comment.id] = true;
    c.list.unshift(d.comment); c.total++;
    p.typed = "";
    p.notice("Posted to MDBList");
  } catch (x) { p.notice("Not posted: " + why(x)); }      // the text is kept
  busy = false;
  p.show();
  app.refresh("comments");
}
function reveal(value, it) {                     // open one comment in full; a spoiler is shown from now on too
  if (!it || !it.id) return;
  shown[it.id] = true;
  const have = p.id && caches[cacheKey(p.id)], c = have && have.list.find((x) => String(x.id) === String(it.id));
  if (c) { const r = row(c); app.set("readname", r.title); app.set("readinfo", r.label2); app.set("readtext", r.plot); app.set("readletter", r.meta); app.set("readface", r.thumb || ""); }
  if (c && c.spoiler) app.refresh("comments");
}

// ---------- Writing. Realfin's text box pauses the video until you're done.
app.on("write", async () => {
  const id = p.id;
  if (!id) return p.notice("I don't know which title this is for yet");
  let name = "this"; try { name = (await load(id)).name; } catch (_) {}
  let text;
  try { text = clean(await app.input("Comment on " + name)); } catch (x) { return p.notice("The text box didn't open: " + why(x)); }
  if (!text || p.id !== id) return;
  p.typed = text.slice(0, 5000);
  p.show();
  p.notice("Ready. Choose Post, or Post as a spoiler");
});
app.on("post", (value) => post(clean(value) === "spoiler"));
app.on("pick", reveal);

// ---------- What the panel is about
async function about(id) {
  try {
    const it = await item(id);
    if (p.id !== id) return;
    const ep = it.Type === "Episode";
    app.set("title", (ep && it.SeriesName) || it.Name);
    app.set("episode", ep ? "yes" : ""); app.set("isshow", ep || it.Type === "Series" ? "yes" : "");
    app.set("ratebutton", it.Type === "Movie" ? "Rate film" : ep || it.Type === "Series" || it.SeriesId ? "Rate show" : "");
    p.where = ep ? "S" + it.ParentIndexNumber + " E" + it.IndexNumber + "  ·  " : "";
  } catch (_) {}
}

// ---------- The picture behind the panel
async function backdrop(id) {
  try {
    const it = await item(id);
    const own = it.BackdropImageTags && it.BackdropImageTags.length, up = it.ParentBackdropImageTags && it.ParentBackdropImageTags[0];
    const from = own ? it : it.ParentBackdropItemId && up ? { Id: it.ParentBackdropItemId, BackdropImageTags: [up] } : null;
    const picture = from && app.image(from, "Backdrop");
    if (picture && p.id === id) app.set("art", picture);
  } catch (_) {}
}

// The add-on's own pictures. Each is given by name and by full address, because the guide doesn't say which Realfin wants.
const FILES = "file:///sdcard/Android/data/dev.realjf.tv/files/addons/mdblist-pyjama/";
function picture(info, file) { app.set(info, file); app.set(info + "file", file ? FILES + file : ""); }

// ---------- Every score MDBList has. For an episode, the row is its show's scores, and the episode's own are top right.
const percent = (n) => Math.round(n) + "%", outOf = (n) => String(Math.round(n * 10) / 10);
const SOURCES = [["imdb", "IMDb", (n) => Number(n).toFixed(1)], ["tomatoes", "RT critics", percent], ["popcorn", "RT audience", percent], ["metacritic", "Metacritic", (n) => String(Math.round(n))],
  ["letterboxd", "Letterboxd", (n) => outOf(n > 5 ? n / 2 : n) + "/5"], ["tmdb", "TMDb", percent], ["trakt", "Trakt", percent], ["myanimelist", "MyAnimeList", (n) => Number(n).toFixed(1)], ["anilist", "AniList", percent],
  ["rogerebert", "Ebert", (n) => outOf(n) + "/4"], ["metacriticuser", "MC users", (n) => Number(n).toFixed(1)]];
// Which logo-….png each source uses. Rotten Tomatoes calls anything under 60% rotten.
const LOGOS = { imdb: "imdb", metacritic: "metacritic", letterboxd: "letterboxd", tmdb: "tmdb", trakt: "trakt", myanimelist: "mal", anilist: "anilist" };
const logo = (source, value) => source === "tomatoes" ? (value < 60 ? "rtrotten" : "rtfresh") : source === "popcorn" ? (value < 60 ? "audrotten" : "audfresh") : LOGOS[source] || "";
const SLOTS = 13;
// Columns of { logo or name, top, low }: "top" is the first row (the episode's, or the only one), "low" the show's under it.
function showScores(list) {
  for (let i = 0; i < SLOTS; i++) {
    const x = list[i] || {}, n = i + 1;
    app.set("col" + n, list[i] ? "yes" : ""); app.set("top" + n, x.top || ""); app.set("low" + n, x.low || "");
    app.set("name" + n, x.badge ? "" : x.name || "");
    picture("logo" + n, x.badge ? "logo-" + x.badge + ".png" : "");
  }
}
// MDBList's scores for each episode of a show ("episode_ratings"). Its guide doesn't give the layout, so this finds the
// season and episode whether they come as a list, as seasons holding episodes, or filed under their numbers.
const EPISODE_SOURCES = ["imdb", "tmdb", "trakt"];
const num = (o, ...names) => { for (const n of names) if (o && o[n] !== undefined && o[n] !== null && typeof o[n] !== "object") return Number(o[n]); return NaN; };
function findEpisode(all, s, e) {
  const seasonOf = (x) => num(x, "season", "season_number", "season_num"), episodeNo = (x) => num(x, "episode", "episode_number", "episode_num", "number");
  const walk = (x, season, depth) => {
    if (!x || typeof x !== "object" || depth > 5) return null;
    if (Array.isArray(x)) { for (const y of x) { const hit = walk(y, season, depth + 1); if (hit) return hit; } return null; }
    const inner = x.episodes || x.ratings_by_episode, own = seasonOf(x);
    if (inner) { const at = isNaN(own) ? num(x, "number") : own; return (isNaN(at) ? season : at) === s || (isNaN(at) && season === null) ? walk(inner, s, depth + 1) : null; }
    if ((isNaN(own) ? season : own) === s && episodeNo(x) === e) return x;
    if (season === s && x[e] !== undefined) return x[e];
    if (season === null && x[s] !== undefined) { const hit = Array.isArray(x[s]) || typeof x[s] === "object" ? walk(x[s], s, depth + 1) : null; if (hit) return hit; }
    if (season === null) for (const k of Object.keys(x)) { if (!/^\d+$/.test(k)) { const hit = walk(x[k], season, depth + 1); if (hit) return hit; } }
    return null;
  };
  return walk(all, null, 0);
}
function rawScores(x) {
  const out = {}, value = (v) => v && typeof v === "object" ? num(v, "value", "rating", "score", "average", "vote_average") : Number(v);
  if (typeof x === "number" || typeof x === "string") out.mdblist = Number(x);
  else {
    if (Array.isArray(x.ratings)) x.ratings.forEach((r) => { out[r.source] = value(r); });
    const from = x.ratings && !Array.isArray(x.ratings) ? x.ratings : x;
    EPISODE_SOURCES.forEach((n) => { [n, n + "_rating", n + "rating", "rating_" + n].forEach((k) => { if (!(out[n] > 0) && from[k] !== undefined) out[n] = value(from[k]); }); });
    if (!EPISODE_SOURCES.some((n) => out[n] > 0)) out.mdblist = num(x, "score", "rating", "value", "average", "vote_average");
  }
  return out;
}
function episodeScores(x) {
  const out = rawScores(x);
  const ten = (n) => (n > 10 ? n / 10 : n).toFixed(1);
  const show = (n) => n === "tmdb" || n === "trakt" ? percent(out[n] > 10 ? out[n] : out[n] * 10) : ten(out[n]);   // as in the show's row
  return EPISODE_SOURCES.concat("mdblist").filter((n) => out[n] > 0).map((n) => ({ logo: n, title: show(n) }));
}
const savedScores = {};
async function scoresOf(key, wantsEpisodes) {      // key: "movie949" or "show45782"
  let d = savedScores[key];
  if (d && Date.now() - d.at < 3600000 && (d.asked || !wantsEpisodes)) return d;
  const m = key.match(/^(movie|show)(\d+)$/), path = "/tmdb/" + m[1] + "/" + m[2];
  let got = null;
  if (wantsEpisodes) try { got = await mdb(path, { append_to_response: "episode_ratings" }); } catch (_) {}
  got = got || await mdb(path);
  d = savedScores[key] = { at: Date.now(), asked: wantsEpisodes, score: got && got.score, list: (got && got.ratings) || [], episodes: got && got.episode_ratings };
  return d;
}
async function loadScores(id) {
  try {
    const it = await item(id), to = await rateable(it, false);
    const d = await scoresOf(to.key, it.Type === "Episode");
    const episode = it.Type === "Episode";
    let yours = "", yoursEpisode = "", own = [];    // your scores, and the episode's
    const draw = () => {
      if (p.id !== id) return;
      const of = (logo) => (own.find((x) => x.logo === logo) || {}).title || "", out = [];
      const add = (badge, name, value, one) => { if (value || one) out.push(episode ? { badge, name, top: one || "–", low: value || "–" } : { badge, name, top: value }); };
      add("you", "You", yours, yoursEpisode);
      add("mdblist", "MDBList", d.score > 0 ? String(Math.round(d.score)) : "", of("mdblist"));
      SOURCES.forEach(([source, name, show]) => { const r = d.list.find((x) => x.source === source), l = r && r.value > 0 ? logo(source, r.value) : LOGOS[source] || ""; add(l, name, r && r.value > 0 ? show(r.value) : "", LOGOS[source] ? of(LOGOS[source]) : ""); });
      showScores(out);
    };
    draw();
    if (episode && d.episodes) {
      const at = await episodeOf(it), hit = findEpisode(d.episodes, Number(at.s), Number(at.e));
      if (hit) { own = episodeScores(hit); draw(); }
    }
    const of = await ratings();
    yours = String(of[to.key] || "–");
    if (episode) yoursEpisode = String(of[(await rateable(it, true)).key] || "–");
    draw();
  } catch (_) {}
}

// ---------- Opening the panel
const guid = (value) => (clean(value).match(/[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}/i) || [null])[0];
let openedAt = 0, inside = false;
function sub(page) { openedAt = Date.now(); inside = true; app.open(page); }      // a page opened from the panel: Back returns to it
function use(id) {
  if (!p.id || !id || !same(p.id, id)) p.typed = "";      // unsent text belongs to its own title
  p.id = id; p.notedAt = 0;
  p.status(id ? "Loading…" : "Realfin didn't say which title this is.");
  p.show();
  app.set("seenhere", "");
  app.set("art", "");
  showScores([]);
  app.refresh("comments");
  app.set("title", "MDBList"); app.set("episode", ""); app.set("ratebutton", ""); app.set("isshow", ""); app.set("nocomments", ""); p.where = "";
  if (id) { backdrop(id); about(id); }
  if (id && setting("key")) loadScores(id);
  if (id && setting("key")) lastSeen(id).then((t) => { if (p.id === id) app.set("seenhere", t); }, () => {});
}
app.on("title", (value) => {                     // from a skin, with the title's ID
  openedAt = Date.now(); inside = false;
  app.open("panel");
  use(guid(value) || nowId);
});
app.on("menu", (value) => {                      // the same, once the hold-OK menu has closed
  const id = guid(value) || nowId;
  openedAt = Date.now();
  setTimeout(() => { openedAt = Date.now(); inside = false; app.open("panel"); use(id); }, 400);
});
app.on("mdblist", (id, it) => {                  // our own buttons, in the hold-OK menu and Realfin's player. They work in any skin
  const title = guid(id);
  if (!title) return app.toast("MDBList only works for titles in your library");      // a video from the web
  openedAt = Date.now(); inside = false;
  app.open("panel");
  use(title);
});
app.on("open", async () => {                     // from Settings: whatever is playing, or was last
  if (Date.now() - openedAt < 3000) return;
  if (inside) { inside = false; return; }         // back from the grid: keep the title it was showing
  await restored;
  use(nowId || lastId);
});
app.list("comments", async () => {
  const id = p.id;
  if (!id) return [];
  try {
    if (!setting("key")) { p.status(NO_KEY); return []; }
    const c = await load(id);
    if (p.id !== id) return [];                  // another title was opened meanwhile
    app.set("nocomments", c.list.length ? "" : "yes");
    const rows = c.list.map(row);
    p.normal(p.where + count(c) + (faceSite ? "  ·  pictures are on " + faceSite : ""));
    return rows;
  } catch (x) { if (p.id === id) p.status(why(x)); return []; }
}, { style: "landscape", onSelect: (it) => reveal("", it) });

// ---------- Where an episode is on TMDb: its show, season and number. The library may number seasons the TVDB way.
async function episodeOf(it) {
  const s = it.ParentIndexNumber, e = it.IndexNumber, own = provider(it, "tmdb");
  const show = await tmdbOf(await item(it.SeriesId), "show");
  const d = await mdb("/shows/" + show + "/seasons/" + s + "/air-dates");
  const hit = d && (d.episodes || []).find((x) => x.episode === e);
  const right = hit && (own ? String(hit.tmdb) === String(own) : !(hit.air_date && it.PremiereDate && daysApart(hit.air_date, it.PremiereDate) > 3));
  if (!right) {
    const map = await mdb("/shows/" + show + "/tvdb-map");
    const m = map && (map.episodes || []).find((x) => x.season === s && x.episode === e);
    if (m) return { show: m.show_tmdb || show, s: m.tmdb_season, e: m.tmdb_episode };
  }
  if (!hit) throw new Error("MDBList has no match for this episode");
  return { show, s, e };
}

// ---------- Ratings
let rated = null;                                // everything you've rated, read when you first press Rate
const exact = (x) => Number(x.rating_precise) || x.rating;      // "rating" is rounded to a whole number
async function ratings() {
  if (rated && Date.now() - rated.at < 600000) return rated.of;
  const of = {};
  let cursor = "";
  for (let page = 0; page < 5; page++) {
    const d = await mdb("/sync/ratings", cursor ? { limit: 1000, cursor } : { limit: 1000 });
    if (!d) break;
    const ids = (x) => (x && x.ids) || {};
    (d.movies || []).forEach((x) => { of["movie" + (ids(x.movie).tmdb || ids(x).tmdb)] = exact(x); });
    (d.shows || []).forEach((x) => { of["show" + (ids(x.show).tmdb || ids(x).tmdb)] = exact(x); });
    (d.episodes || []).forEach((x) => { const ep = x.episode || {}; of["show" + (ids(x.show).tmdb || ids(ep.show).tmdb) + "s" + ep.season + "e" + ep.number] = exact(x); });
    const next = d.pagination && d.pagination.next_cursor;
    if (!next || next === cursor) break;
    cursor = next;
  }
  rated = { at: Date.now(), of };
  return of;
}
async function rateable(it, episode) {
  if (it.Type === "Movie") { const tmdb = Number(await tmdbOf(it, "movie")); return { key: "movie" + tmdb, body: (x) => ({ movies: [Object.assign({ ids: { tmdb } }, x)] }) }; }
  if (it.Type === "Episode" && episode) {
    const at = await episodeOf(it), tmdb = Number(at.show);
    return { key: "show" + tmdb + "s" + at.s + "e" + at.e, body: (x) => ({ shows: [{ ids: { tmdb }, seasons: [{ number: at.s, episodes: [Object.assign({ number: at.e }, x)] }] }] }) };
  }
  const show = it.Type === "Series" ? it : it.SeriesId ? await item(it.SeriesId) : null;
  if (!show) throw new Error("Only films, shows and episodes can be rated");
  const tmdb = Number(await tmdbOf(show, "show"));
  return { key: "show" + tmdb, body: (x) => ({ shows: [Object.assign({ ids: { tmdb } }, x)] }) };
}

function rater() {
  let r = null;                                  // what the strip is rating
  const label = (t) => app.set("ratelabel", t);
  let stars = 5, moved = false, had = null;      // stars go up in halves; none at all clears your rating
  function draw() {
    picture("stars", "stars-" + Math.round(stars * 2) + ".png");
    app.set("ratevalue", stars ? String(stars) : "–");
    app.set("ratehint", stars ? "OK to save" : had ? "OK to remove" : "");
  }
  async function look() {
    const mine = r;
    label(r.it.Type === "Movie" ? "Rate this film" : r.episode ? "Rate this episode" : "Rate the show");
    had = null; moved = false; stars = 5; draw();
    mine.to = rateable(mine.it, mine.episode); mine.to.catch(() => {});
    let found = null;
    try { const [to, of] = await Promise.all([mine.to, ratings()]); found = of[to.key]; } catch (_) {}
    if (r !== mine) return;
    had = found || null;
    if (had && !moved) stars = Math.min(10, Math.round(had * 2) / 2);
    draw();
  }
  function step(value) {
    moved = true;
    stars = Math.max(0, Math.min(10, stars + (clean(value) === "down" ? -0.5 : 0.5)));
    draw();
  }
  async function open(value) {
    const id = p.id;
    r = null;
    label("Loading…");
    if (!setting("key")) { label("No key"); return p.notice(NO_KEY); }
    if (!id) { label("Not ready"); return p.notice("I don't know which title this is yet"); }
    try { const it = await item(id); r = { it, episode: clean(value) === "episode" && it.Type === "Episode" }; await look(); }
    catch (x) { label("Can't rate"); p.notice(why(x)); }
  }
  async function set() {
    const n = stars, clear = !n, mine = r;
    if (!mine) return p.notice("Not rated: that title hadn't loaded yet. Try again");
    if (clear && !had) return p.notice("Not rated");
    p.notice(clear ? "Clearing your rating…" : "Rating…");
    try {
      const to = await mine.to;
      const d = await mdb("/sync/ratings" + (clear ? "/remove" : ""), {}, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(to.body(clear ? {} : { rating: n })),
      });
      if (!d) throw new Error("MDBList didn't confirm it");
      const lost = Object.values(d.not_found || {}).some((x) => Array.isArray(x) && x.length);
      if (lost && !clear) throw new Error("MDBList doesn't know this title");
      if (Array.isArray(d.errors) && d.errors.length) throw new Error("MDBList refused it");
      if (rated) { if (clear) delete rated.of[to.key]; else rated.of[to.key] = n; }
      const name = mine.it.Type === "Episode" ? (mine.episode ? "this episode" : mine.it.SeriesName || "the show") : mine.it.Name;
      loadScores(p.id);
      p.notice(clear ? "Cleared your rating for " + name : "You rated " + name + " " + n + "/10");
    } catch (x) { p.notice((clear ? "Not cleared: " : "Not rated: ") + why(x)); }
  }
  return { open, set, step };
}
const rate = rater();
app.on("rate", rate.open); app.on("rateset", rate.set); app.on("ratestep", rate.step);

// ---------- When did you last watch it?
const MONTHS = "January February March April May June July August September October November December".split(" ");
function day(when) {
  const d = new Date(when), now = new Date(), start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86400000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : "on " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
}
let seenText = {};
async function lastSeen(id) {
  const k = cacheKey(id), have = seenText[k];
  if (have && Date.now() - have.at < 600000) return have.text;
  const it = await item(id);
  let kind = "show", tmdb, ep = null, text = "";
  if (it.Type === "Movie") { kind = "movie"; tmdb = await tmdbOf(it, "movie"); }
  else if (it.Type === "Series") tmdb = await tmdbOf(it, "show");
  else if (it.Type === "Episode") { ep = await episodeOf(it); tmdb = ep.show; }
  if (tmdb) {
    const d = await mdb("/sync/history/" + kind + "/tmdb/" + tmdb);
    const plays = ((d && d.plays) || []).filter((x) => x.watched_at && (!ep || (x.season_num === ep.s && x.episode_num === ep.e)))
      .sort((a, b) => new Date(b.watched_at) - new Date(a.watched_at));
    const last = plays[0];
    if (last) text = it.Type === "Series" && last.season_num !== undefined && last.episode_num !== undefined
      ? "You last watched S" + last.season_num + " E" + last.episode_num + " " + day(last.watched_at)
      : it.Type !== "Series" && plays.length > 1 ? "You've watched this " + (plays.length === 2 ? "twice" : plays.length + " times") + ", last " + day(last.watched_at)
      : "You last watched this " + day(last.watched_at);
  }
  seenText[k] = { at: Date.now(), text };
  return text;
}
let seenId = null;
app.on("seen", async (value) => {                // Details, for the title it's showing
  const id = guid(value);
  if (!id || (seenId && same(seenId, id) && seenText[cacheKey(id)])) return;
  if (seenId && same(seenId, id)) return;        // already asking
  seenId = id;
  app.set("seen", "");
  if (!setting("key")) return;
  try { const text = await lastSeen(id); if (same(seenId, id)) app.set("seen", text); }
  catch (_) { if (same(seenId, id)) seenId = null; }
});
// ---------- The grid: a score for every episode
const SEASONS = 30, grid = [];
for (let n = 1; n <= SEASONS; n++) app.list("g" + n, () => grid[n] || [], { style: "poster", onSelect: () => {} });
// Every { s, e, x } in "episode_ratings", in any of the layouts that findEpisode understands.
function allEpisodes(all) {
  const out = [], seasonOf = (x) => num(x, "season", "season_number", "season_num"), episodeNo = (x) => num(x, "episode", "episode_number", "episode_num", "number");
  const walk = (x, season, depth) => {
    if (!x || typeof x !== "object" || depth > 6) return;
    if (Array.isArray(x)) { x.forEach((y) => walk(y, season, depth + 1)); return; }
    const inner = x.episodes || x.ratings_by_episode, own = seasonOf(x);
    if (inner && typeof inner === "object") { const at = isNaN(own) ? num(x, "number") : own; walk(inner, isNaN(at) ? season : at, depth + 1); return; }
    const s = isNaN(own) ? season : own, e = episodeNo(x);
    if (s !== null && !isNaN(e)) { out.push({ s, e, x }); return; }
    for (const k of Object.keys(x)) {
      if (!/^\d+$/.test(k)) { if (season === null) walk(x[k], season, depth + 1); }
      else if (season === null) walk(x[k], Number(k), depth + 1);
      else out.push({ s: season, e: Number(k), x: x[k] });
    }
  };
  walk(all, null, 0);
  return out;
}
const outOfTen = (n) => n > 10 ? n / 10 : n;
// Most scores sit between 7 and 9, so that part gets a shade for every half point.
const band = (n) => n >= 9 ? "b1" : n >= 8.5 ? "b2" : n >= 8 ? "b3" : n >= 7.5 ? "b4" : n >= 7 ? "b5" : n >= 6 ? "b6" : "b7";
// A show is drawn with its seasons across or down, whichever gives bigger squares. The sizes are the ones in grid.xml.
const SIZES = [34, 40, 46, 54, 64, 76, 90, 106, 124], GRID_W = 1670, GRID_H = 834;
let cells = [], gridTop = [], gridSide = [], names = 0;
app.list("cells", () => cells, { style: "poster", onSelect: () => {} });
app.list("gridtop", () => gridTop, { style: "poster", onSelect: () => {} });
app.list("gridside", () => gridSide, { style: "poster", onSelect: () => {} });
const fit = (c, r) => SIZES.filter((x) => c * x <= GRID_W && r * x <= GRID_H).pop() || 0;
function lay(rows) {                              // rows: [{ n, average, row }], one for each season
  const most = Math.max(0, ...rows.map((x) => x.row.length)), across = fit(rows.length, most), down = fit(most, rows.length), size = Math.max(across, down), turn = across > down;
  clearTimeout(names); app.set("gridnames", "");
  cells = []; gridTop = []; gridSide = [];
  if (!rows.length || !size) { app.set("gridshape", ""); ["cells", "gridtop", "gridside"].forEach((n) => app.refresh(n)); return !rows.length; }
  const at = (x, i) => x.row[i] ? x.row[i].item : { id: "gap" + x.n + "-" + i, title: "", badge: "gap", plot: "Season " + x.n + " has " + x.row.length + (x.row.length === 1 ? " episode" : " episodes") };
  if (turn) for (let i = 0; i < most; i++) rows.forEach((x) => cells.push(at(x, i)));
  else rows.forEach((x) => { for (let i = 0; i < most; i++) cells.push(at(x, i)); });
  const seasons = rows.map((x) => ({ id: "s" + x.n, title: "S" + x.n, label2: x.average }));
  const plainly = rows.every((x) => x.row.every((c, i) => c.e === i + 1));       // some shows don't start each season at 1
  const numbers = Array.from({ length: most }, (_, i) => ({ id: "n" + i, title: "", meta: plainly ? String(i + 1) : "" }));
  gridTop = turn ? seasons : numbers; gridSide = turn ? numbers : seasons;
  ["cells", "gridtop", "gridside"].forEach((n) => app.refresh(n));
  app.set("gridshape", (turn ? rows.length : most) + "x" + size);
  names = setTimeout(() => app.set("gridnames", String(size)), 150);             // after the grid, so the grid gets the focus
  return true;
}
function drawGrid(list, here) {
  const seen = {}, seasons = {};
  let best = null;
  list.forEach(({ s, e, x }) => {
    if (!(s > 0) || !(e > 0) || s > SEASONS || seen[s + "." + e]) return;      // no specials
    seen[s + "." + e] = true;
    const raw = rawScores(x), score = outOfTen(["imdb", "tmdb", "trakt", "mdblist"].map((n) => raw[n]).find((n) => n > 0) || 0), name = x && typeof x === "object" ? clean(x.title || x.name || x.episode_title) : "";
    const cell = { e, score, item: { id: "s" + s + "e" + e, title: score ? score.toFixed(1) : "–", badge: score ? band(score) : "", meta: here && here.s === s && here.e === e ? "here" : "",
      plot: "S" + s + " E" + e + (name ? "  " + name : "") + "   ·   " + (episodeScores(x).map((r) => ({ imdb: "IMDb", tmdb: "TMDb", trakt: "Trakt", mdblist: "MDBList" })[r.logo] + " " + r.title).join("   ·   ") || "No scores yet") } };
    (seasons[s] = seasons[s] || []).push(cell);
    if (score && (!best || score > best.score)) best = { s, e, score };
  });
  const rows = [];
  for (let n = 1; n <= SEASONS; n++) {
    const row = (seasons[n] || []).sort((a, b) => a.e - b.e), had = row.filter((c) => c.score);
    if (row.length) rows.push({ n, row, average: had.length ? (had.reduce((t, c) => t + c.score, 0) / had.length).toFixed(1) : "" });
  }
  const laid = lay(rows);
  for (let n = 1; n <= SEASONS; n++) {            // too big for a grid: a line for each season instead
    const x = laid ? null : rows.find((r) => r.n === n);
    grid[n] = x ? x.row.map((c) => c.item) : [];
    app.set("season" + n, x ? "S" + n : ""); app.set("average" + n, x ? x.average : "");
    app.refresh("g" + n);
  }
  return best;
}
app.on("grid", async () => {
  const id = p.id;
  drawGrid([], null);
  app.set("gridnote", "Loading the scores…");
  sub("grid");
  try {
    if (!setting("key")) throw new Error(NO_KEY);
    const it = await item(id), to = await rateable(it, false), d = await scoresOf(to.key, true);
    let here = null;
    if (it.Type === "Episode") try { const at = await episodeOf(it); here = { s: Number(at.s), e: Number(at.e) }; } catch (_) {}
    if (p.id !== id) return;
    const best = drawGrid(allEpisodes(d.episodes), here);
    app.set("gridnote", best ? "" : "MDBList has no episode scores for this show.");
  } catch (x) { app.set("gridnote", why(x)); }
});

// ---------- Your lists. Only static ones: a dynamic list fills itself, so nothing can be added to it.
let myLists = null;
async function staticLists() {
  if (myLists && Date.now() - myLists.at < 600000) return myLists.all;
  const got = await mdb("/lists/user");
  const all = (Array.isArray(got) ? got : (got && got.lists) || []).filter((l) => l && l.id && !l.dynamic && !/dynamic|external|official/i.test(String(l.type || "")));
  myLists = { at: Date.now(), all };
  return all;
}
async function inLists(type, tmdb) {              // the IDs of the lists that already have it
  try {
    const got = await mdb("/lists/user/membership", { mediatype: type, tmdb });
    const found = Array.isArray(got) ? got : (got && (got.lists || got.membership || got.items)) || [];
    return found.map((l) => String(l && typeof l === "object" ? l.id || l.list_id : l));
  } catch (_) { return []; }
}
const send = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
app.on("lists", async () => {
  const id = p.id;
  if (!setting("key")) return p.notice(NO_KEY);
  try {
    p.notice("Getting your lists…");
    const it = await item(id), to = await rateable(it, false), m = to.key.match(/^(movie|show)(\d+)$/), type = m[1], tmdb = Number(m[2]);
    const name = (it.Type === "Episode" && it.SeriesName) || it.Name;
    const [all, inside] = await Promise.all([staticLists(), inLists(type, tmdb)]);
    const fits = all.filter((l) => !/^(movie|show)$/.test(String(l.mediatype || "")) || l.mediatype === type);
    const picked = await app.menu("Add " + name + " to…", fits.map((l) => { const has = inside.includes(String(l.id)); return { title: l.name + (has ? "  ✓" : ""), list: String(l.id), name: l.name, has: has ? "yes" : "" }; }).concat({ title: "New list…", list: "new", name: "", has: "" }));
    if (!picked) { p.notedAt = 0; app.refresh("comments"); return; }
    let list = picked.list, called = picked.name;
    if (list === "new") {
      called = clean(await app.input("Name for the new list"));
      if (!called) { p.notedAt = 0; app.refresh("comments"); return; }
      const made = await mdb("/lists/user/add", {}, send({ name: called, private: true }));
      list = made && (made.id || made.list_id || (made.list && made.list.id));
      myLists = null;
      if (!list) { const l = (await staticLists()).find((x) => x.name === called); list = l && l.id; }
      if (!list) throw new Error("MDBList made the list but didn't say which it is. Try Add to list again");
    }
    const remove = !!picked.has;
    const d = await mdb("/lists/" + list + "/items/" + (remove ? "remove" : "add"), {}, send(type === "movie" ? { movies: [{ tmdb }] } : { shows: [{ tmdb }] }));
    if (!d) throw new Error("MDBList couldn't find that list");
    const n = (x) => x ? Object.values(x).reduce((t, v) => t + (Array.isArray(v) ? v.length : Number(v) || 0), 0) : 0;
    if (n(d.not_found) && !n(d.added) && !n(d.existing) && !remove) throw new Error("MDBList doesn't know this title");
    p.notice(remove ? "Removed from " + called : n(d.existing) && !n(d.added) ? "Already in " + called : "Added to " + called);
  } catch (x) { p.notice("List not changed: " + why(x)); }
});

// ---------- Someone in the cast: their details from Jellyfin, and your MDBList favourites if their ID can be found
let actor = null, films = [], playing = {};      // "playing": the title the actor was opened from
app.list("films", () => films, { style: "poster", onSelect: () => {} });
const years = (from, to) => { const a = new Date(from), b = to ? new Date(to) : new Date(); let n = b.getFullYear() - a.getFullYear(); if (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate())) n--; return n; };
const date = (x) => { const d = new Date(x); return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); };
async function peopleIn(id) {
  const got = await app.jellyfin("/Items", { ids: id, fields: "People" }), it = got && got.Items && got.Items[0];
  playing = it ? { ids: [it.Id, it.SeriesId], name: it.SeriesName || it.Name } : {};
  let all = (it && it.People) || [];
  if (it && it.Type === "Episode" && it.SeriesId) try { const show = await app.jellyfin("/Items", { ids: it.SeriesId, fields: "People" }); all = all.concat((show.Items && show.Items[0] && show.Items[0].People) || []); } catch (_) {}
  return all;
}
async function details(id) {
  for (const ask of [() => app.jellyfin("/Items/" + id), () => app.jellyfin("/Items", { ids: id, fields: "Overview,ProviderIds" })]) {
    try { const got = await ask(), it = got && (got.Items ? got.Items[0] : got); if (it && it.Name) return it; } catch (_) {}
  }
  return null;
}
// MDBList needs a person's TMDb ID. Jellyfin may have it; if not, Wikidata does, and needs no key (P4985 is that ID, P569 a birthday).
function plain(x) {
  let t = clean(x);
  try { t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_) {}
  return t.toLowerCase().replace(/[.,'\u2019"()_-]+/g, " ").replace(/\s+/g, " ").trim();
}
const knownIds = {};
async function wikidata(query) {
  const q = Object.assign({ format: "json" }, query);
  const r = await fetch("https://www.wikidata.org/w/api.php?" + Object.keys(q).map((k) => k + "=" + encodeURIComponent(q[k])).join("&"), { headers: { "User-Agent": "MDBListIntegration/1.1.1 (Realfin add-on)" } });
  if (r.status !== 200) throw new Error("Wikidata answered " + r.status);
  return r.json();
}
async function personId(who, about) {
  const own = about && provider(about, "tmdb");
  if (own) return Number(own);
  const born = clean(about && about.PremiereDate).slice(0, 10), k = who + "|" + born;
  if (k in knownIds) return knownIds[k];
  const found = await wikidata({ action: "query", list: "search", srsearch: "haswbstatement:P4985 " + who, srlimit: 10 });
  const ids = ((found.query && found.query.search) || []).map((x) => x.title).filter((x) => /^Q\d+$/.test(x));
  if (!ids.length) return knownIds[k] = null;
  const got = await wikidata({ action: "wbgetentities", ids: ids.join("|"), props: "labels|aliases|claims", languages: "en|mul" });
  const value = (e, p) => ((e.claims && e.claims[p]) || []).map((c) => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter(Boolean);
  const people = ids.map((q) => got.entities && got.entities[q]).filter(Boolean).map((e) => ({
    tmdb: Number(value(e, "P4985")[0]),
    named: [].concat(Object.values(e.labels || {}), ...Object.values(e.aliases || {})).some((l) => plain(l.value) === plain(who)),
    births: value(e, "P569").map((t) => clean(t.time).replace(/^\+/, "").slice(0, 10)),
  })).filter((x) => x.tmdb > 0 && x.named);
  // The right name isn't enough, as actors share them: the birthday has to match too, or nobody else may have the name.
  const same = born ? people.filter((x) => x.births.includes(born)) : [];
  const sure = same.length === 1 ? same[0] : people.length === 1 && (!born || !people[0].births.length) ? people[0] : null;
  return knownIds[k] = sure ? sure.tmdb : null;
}
// A long biography opens in full, a page at a time. Line counts are estimates (Chinese, Japanese and Korean letters are twice as wide), kept on the safe side.
const wide = (t) => { let n = 0; for (const c of t) n += c.charCodeAt(0) >= 0x2e80 ? 2 : 1; return n; };
const linesOf = (t, across) => Math.max(1, Math.ceil(wide(t) / across));
let bio = "", bioPages = [], bioAt = 0;
function pagesOf(text, across, down) {
  const pages = []; let now = "", used = 0;
  const flush = () => { if (now) pages.push(now); now = ""; used = 0; };
  for (const para of text.split(/\n+/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    let line = "";                                   // the part of this paragraph on the current page
    const put = () => { if (line) { used += linesOf(line, across) + (now ? 1 : 0); now += (now ? "\n\n" : "") + line; line = ""; } };
    const room = (t) => used + (now ? 1 : 0) + linesOf(t, across) <= down;
    for (const sentence of para.match(/[^.!?。！？]+[.!?。！？]*\S*\s*|[.!?。！？]+\S*\s*/g) || [para]) {
      if (room(line + sentence)) { line += sentence; continue; }
      if (line) put();
      flush();
      if (room(sentence)) { line = sentence; continue; }
      const bits = sentence.split(" ").reduce((all, w) => { while (w.length > across) { all.push(w.slice(0, across)); w = w.slice(across); } all.push(w + " "); return all; }, []);
      for (const w of bits) { if (!room(line + w)) { put(); flush(); } line += w; }
    }
    put();
  }
  flush();
  return pages;
}
function bioShow() {
  app.set("biotext", bioPages[bioAt] || "");
  const n = bioPages.length;
  app.set("biopage", n > 1 ? "Page " + (bioAt + 1) + " of " + n + "  ·  " + (bioAt === 0 ? "Down for more" : bioAt === n - 1 ? "Up to go back a page" : "Up and Down to turn") : "");
}
function setBio(text) { bio = text; app.set("actorbio", bio.replace(/\s+/g, " ") || ""); bioPages = pagesOf(bio, 74, 14); bioAt = 0; bioShow(); heart(); }
app.on("bio", () => { bioAt = 0; bioShow(); });
app.on("bioturn", (way) => { const to = bioAt + (clean(way) === "back" ? -1 : 1); if (to >= 0 && to < bioPages.length) { bioAt = to; bioShow(); } });
function heart() { app.set("actorfav", actor && actor.tmdb ? (actor.loved ? "In your favourites" : "Add to favourites") : ""); app.set("actorloved", actor && actor.loved ? "yes" : ""); app.set("biolong", linesOf(bio.replace(/\s+/g, " "), 88) > (app.get("actorfav") ? 5 : 7) ? "yes" : ""); }
app.on("person", async (value) => {
  const who = clean(value), id = nowId || p.id, mine = actor = { who, tmdb: null, loved: false };
  films = []; app.set("filmshead", "Also in"); app.refresh("films");
  app.set("actor", who); app.set("actorinfo", "Loading…"); app.set("actorphoto", ""); setBio("");
  sub("person"); inside = false;
  try {
    const them = (await peopleIn(id)).find((x) => clean(x.Name) === who) || (await peopleIn(id)).find((x) => clean(x.Name).startsWith(who));
    if (actor !== mine) return;
    if (!them || !them.Id) { app.set("actorinfo", "Your server has no details for them."); return; }
    const image = (it) => { try { return app.image(it, "Primary") || ""; } catch (_) { return ""; } };
    if (them.PrimaryImageTag) app.set("actorphoto", image({ Id: them.Id, ImageTags: { Primary: them.PrimaryImageTag } }));
    const part = clean(them.Role);
    const show = details(them.Id).then((it) => {
      if (actor !== mine) return null;
      const bits = [];
      if (part) bits.push("Playing " + part);
      if (it && it.PremiereDate) bits.push(it.EndDate ? date(it.PremiereDate) + " – " + date(it.EndDate) + " (aged " + years(it.PremiereDate, it.EndDate) + ")" : "Born " + date(it.PremiereDate) + " (" + years(it.PremiereDate) + ")");
      if (it && it.ProductionLocations && it.ProductionLocations[0]) bits.push(it.ProductionLocations[0]);
      app.set("actorinfo", bits.join("  ·  "));
      setBio(clean(it && it.Overview) || "No biography.");
      return it;
    });
    app.jellyfin("/Items", { personIds: them.Id, recursive: true, includeItemTypes: "Movie,Series", limit: 100 }).then((got) => {
      if (actor !== mine) return;
      // Not the one you're on. Your watchlist first (Jellyfin calls it favourites), then the newest of the rest.
      const others = ((got && got.Items) || []).filter((f) => !(playing.ids || []).some((x) => x && x === f.Id) && f.Name !== playing.name);
      const mineToo = others.filter((f) => f.UserData && f.UserData.IsFavorite);
      app.set("filmshead", mineToo.length ? "Also in  ·  " + mineToo.length + " on your watchlist" : "Also in");
      films = mineToo.concat(others.filter((f) => !mineToo.includes(f)).slice(0, 24)).map((f, i) => ({ id: "f" + i + "-" + f.Id, title: f.Name, label2: f.ProductionYear ? String(f.ProductionYear) : "", thumb: image(f) || undefined, favorite: mineToo.includes(f) }));
      app.refresh("films");
    }, () => {});
    const it = await show;
    if (!setting("key")) return;
    let tmdb = null;
    try { tmdb = await personId(who, it); }
    catch (x) { if (actor === mine) app.set("actorinfo", app.get("actorinfo") + "  ·  No favourites: " + why(x)); }
    if (!tmdb || actor !== mine) return;
    const loved = await mdb("/people/favorites", { limit: 500 }).catch(() => null);
    const list = Array.isArray(loved) ? loved : (loved && (loved.people || loved.favorites || loved.items || loved.results)) || [];
    if (actor !== mine) return;
    mine.loved = list.some((x) => Number(x.tmdb_id || x.tmdb || x.id || (x.ids && x.ids.tmdb)) === tmdb);
    mine.tmdb = tmdb;
    heart();
  } catch (x) { if (actor === mine && app.get("actorinfo") === "Loading…") app.set("actorinfo", why(x)); }
});
app.on("favourite", async () => {
  const mine = actor;
  if (!mine || !mine.tmdb || mine.busy) return;
  mine.busy = true;
  const add = !mine.loved;
  try {
    const d = await mdb("/people/" + mine.tmdb + "/favorite", {}, { method: add ? "PUT" : "DELETE", headers: { "Content-Type": "application/json" }, ...(add ? { body: "{}" } : {}) });
    if (!d && add) throw new Error("MDBList doesn't know them");
    mine.loved = add;
    if (actor === mine) heart();
    app.toast(add ? mine.who + " is in your MDBList favourites" : "Removed from your MDBList favourites");
  } catch (x) { app.toast("Not changed: " + why(x)); }
  mine.busy = false;
});
["gridnote", "gridshape", "gridnames", "isshow", "actor", "actorinfo", "actorbio", "actorphoto", "actorfav", "actorloved", "biolong", "biotext", "biopage"].forEach((n) => app.set(n, ""));
app.set("seen", ""); app.set("seenhere", ""); app.set("video", "");
["title", "episode", "ratebutton", "nocomments", "readname", "readinfo", "readtext", "readletter", "readface"].forEach((n) => app.set(n, ""));
p.status("Open this from a title, or play something.");
p.show();
app.set("art", "");
showScores([]);
app.set("ready", "yes");                         // skins show their MDBList buttons when this is set

// ---------- Is the key right, and how many requests are left? MDBList counts them by the day.
const number = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
function until(seconds) {
  const m = Math.round((Number(seconds) * 1000 - Date.now()) / 60000);
  if (!(m > 0) || m > 2880) return "";
  return "in " + (m < 60 ? m + (m === 1 ? " minute" : " minutes") : Math.round(m / 60) + (Math.round(m / 60) === 1 ? " hour" : " hours"));
}
async function account() {
  const u = await mdb("/user");
  if (!u || typeof u !== "object" || !(u.username || u.user_id || u.rate_limit || u.api_requests)) throw new Error("MDBList gave an answer this add-on doesn't understand");
  const limit = Number(u.rate_limit) || Number(u.api_requests) || 0;
  const left = Math.max(0, u.rate_limit_remaining !== undefined && u.rate_limit_remaining !== null ? Number(u.rate_limit_remaining) : limit - (Number(u.api_requests_count) || 0));
  await ownLoaded;
  const reset = Number(u.rate_limit_reset) * 1000; if (reset > Date.now()) { own.until = reset; keepOwn(); }
  const used = Math.max(0, limit - left), a = { who: clean(u.username || u.name), plan: clean(u.plan), limit, left, used, mine: Math.min(own.n, used || own.n), resets: until(u.rate_limit_reset) };
  app.set("usage", limit ? number(used) + " of " + number(limit) + " calls used  ·  " + number(left) + " left" + (a.resets ? "  ·  resets " + a.resets : "") : "");
  return a;
}
const usage = () => account().catch(() => app.set("usage", ""));
let testing = 0, testedKey = null;
async function testKey() {                         // gives back what it found, or nothing if the key didn't work
  const mine = ++testing, key = setting("key"), tell = (t) => { if (mine === testing) app.set("testkey", t); };
  testedKey = key;
  if (!key) { tell("Type in your key above first."); return null; }
  tell("Testing…");
  try {
    const a = await account();
    tell("Key works" + (a.limit ? ". " + number(a.left) + " of " + number(a.limit) + " calls left" : ""));
    return a;
  } catch (x) { tell(why(x)); return null; }
}
// Pressed: the same in a box of its own, as Settings has little room for words
async function showAccount() {
  const a = await testKey();
  if (!a) return app.toast(String(app.get("testkey") || "The key didn't work"));
  const lines = ["Account: " + (a.who || "unknown") + (a.plan ? " (" + a.plan + ")" : "")];
  if (a.limit) lines.push("Used: " + number(a.used) + " of " + number(a.limit), "Left: " + number(a.left));
  if (a.resets) lines.push("Resets " + a.resets);
  lines.push("This add-on: " + number(a.mine));
  if (a.limit) lines.push("Your other apps: " + number(Math.max(0, a.used - a.mine)));
  lines.push("App by app: mdblist.com, Preferences, API");
  await app.menu("Your key works", lines.map((title) => ({ title })));
}
app.on("testkey", showAccount);
testedKey = setting("key");
app.set("usage", ""); app.set("testkey", "See if it works, and how many calls you've used.");

// ---------- Everything that's paused on MDBList: mark as watched, or forget where you were
let pausedRows = [], picked = {}, working = false;
const ids = (of) => { const i = (of && of.ids) || {}, out = {}; for (const [k, v] of [["imdb", i.imdb || i.imdbid], ["tmdb", i.tmdb || i.tmdbid], ["tvdb", i.tvdb || i.tvdbid], ["trakt", i.trakt || i.traktid]]) if (v) out[k] = v; return out; };
function pausedRow(x) {
  const film = x && x.movie, show = x && x.show, ep = (x && x.episode) || {};
  if (!x || !x.id || !(film || show)) return null;
  const s = ep.season, e = ep.number !== undefined && ep.number !== null ? ep.number : ep.episode, percent = Math.max(0, Math.min(100, Number(x.progress) || 0)), when = x.paused_at || x.updated_at;
  const of = film || show, name = clean(of.title) || "No title";
  return { id: String(x.id), film: !!film, called: name, epName: clean(ep.title), s, e, ids: ids(of), at: when, name: film ? name : name + " S" + s + " E" + e,
    title: name + (film && of.year ? " (" + of.year + ")" : ""), label2: film ? "Film" : "S" + s + " E" + e + (clean(ep.title) ? "  ·  " + clean(ep.title) : ""), percent, plot: when && !isNaN(new Date(when)) ? ago(when) : "" };
}
const chosen = () => pausedRows.filter((r) => picked[r.id]);
function pausedNote(text) {
  const n = pausedRows.length, c = chosen().length;
  app.set("pausedcount", n ? "yes" : "");
  app.set("pausedall", n && c === n ? "Select none" : "Select all");
  app.set("pausedstatus", text || (!n ? "Nothing is paused." : n + " paused" + (c ? "  ·  " + c + " selected" : "  ·  Press OK on one for what you can do with it")));
}
async function loadPaused() {
  if (!setting("key")) { pausedRows = []; picked = {}; return pausedNote(NO_KEY); }
  pausedNote("Asking MDBList…"); usage();
  try {
    const d = await mdb("/sync/playback");
    if (d && !Array.isArray(d)) throw new Error("MDBList gave an answer this add-on doesn't understand");
    pausedRows = (d || []).map(pausedRow).filter(Boolean).sort((a, b) => (new Date(b.at) - new Date(a.at)) || 0); picked = {};
    pausedNote();
  } catch (x) { pausedNote("Couldn't get the list: " + why(x)); }
  app.refresh("pausedlist");
}
app.list("pausedlist", () => pausedRows.map((r) => ({
  id: r.id, title: r.title, label2: r.label2, meta: Math.round(r.percent) + "%", plot: r.plot, progress: r.percent / 100, badge: picked[r.id] ? "on" : "off",
  menu: [{ title: "Play", onSelect: () => playPaused(r) }, { title: "Mark as Watched", onSelect: () => change([r], true) }, { title: "Remove Progress", onSelect: () => change([r], false) }, { title: "Select", onSelect: () => tick(r.id) }],
})), { style: "landscape", onSelect: (it) => pressed(it && it.id) });
// OK opens a menu. Once something's selected, it selects instead, until nothing is.
async function pressed(id) {
  const r = pausedRows.find((x) => x.id === String(id)); if (!r || working) return;
  if (chosen().length) return tick(r.id);
  const got = await app.menu(r.name, [{ title: "Play", go: "play" }, { title: "Mark as Watched", go: "watched" }, { title: "Remove Progress", go: "remove" }, { title: "Select", go: "select" }]), go = got && got.go;
  if (go === "play") return playPaused(r);
  if (go === "select") return tick(r.id);
  if (go) return change([r], go === "watched");
}
// ---------- Playing one: find it on your server, by the IDs MDBList has for it
const matches = (it, r) => ["imdb", "tmdb", "tvdb"].some((k) => r.ids[k] && String(provider(it, k) || "").toLowerCase() === String(r.ids[k]).toLowerCase());
const itemsOf = (got) => (got && got.Items) || [];
async function onServer(r) {
  const kind = r.film ? "Movie" : "Series", asked = ["imdb", "tmdb", "tvdb"].filter((k) => r.ids[k]).map((k) => k + "." + r.ids[k]).join(",");
  const look = async (q) => { try { return itemsOf(await app.jellyfin("/Items", Object.assign({ recursive: true, includeItemTypes: kind, fields: "ProviderIds", limit: 30 }, q))).find((it) => it.Type === kind && matches(it, r)); } catch (_) { return null; } };
  return (asked && await look({ anyProviderIdEquals: asked })) || await look({ searchTerm: r.called }) || null;      // some servers can't look up an ID, so then by name
}
async function episodeOn(show, r) {
  const get = async (q) => { try { return itemsOf(await app.jellyfin("/Shows/" + show.Id + "/Episodes", q)); } catch (_) { return []; } };
  const named = (x) => r.epName && plain(x.Name) === plain(r.epName), numbered = (x) => x.ParentIndexNumber === r.s && x.IndexNumber === r.e;
  const season = await get({ season: r.s }), there = season.find(numbered);
  if (there && (!r.epName || named(there))) return there;
  const every = season.some(named) ? season : await get({});      // your server may number its seasons another way: go by the episode's name
  const same = every.filter(named);
  return same.length === 1 ? same[0] : there || null;
}
async function playPaused(r) {
  if (working) return;
  working = true; pausedNote("Finding " + r.name + "…");
  let text = "";
  try {
    const title = await onServer(r);
    if (!title) throw new Error("your server doesn't have it");
    const it = r.film ? title : await episodeOn(title, r);
    if (!it) throw new Error("your server has the show, but not that episode");
    await app.play(it.Id);
  } catch (x) { text = "Couldn't play " + r.name + ": " + why(x) + "."; }
  finally { working = false; }
  pausedNote(text);
}
function tick(id) {
  if (working || !id) return;
  if (picked[id]) delete picked[id]; else picked[id] = true;
  pausedNote(); app.refresh("pausedlist");
}
// One request. "gone" means MDBList no longer has it.
async function tellMdb(path, body) {
  const r = await fetch(API + path + "?apikey=" + encodeURIComponent(setting("key")), counted(send(body || {})));
  const stop = (t) => { const x = new Error(t); x.stop = true; throw x; };
  if (r.status === 401 || r.status === 403) stop("MDBList won't let this key do that");
  if (r.status === 429) stop("MDBList's request limit has been reached. Try again later");
  if (r.status === 404) return "gone";
  if (r.status === 409) return "already";          // watched in the last day
  if (r.status >= 300) throw new Error("MDBList answered " + r.status);
  let j = null; try { j = await r.json(); } catch (_) {}
  if (j && j.error) throw new Error("MDBList: " + j.error);
  return j && j.deleted === false ? "gone" : "done";
}
const forget = (r) => tellMdb("/scrobble/clear", { id: Number(r.id) || r.id });
async function finishOne(r) {
  const got = await tellMdb("/sync/playback/" + encodeURIComponent(r.id) + "/watched");
  if (got === "done") return;
  if (got === "gone") {                            // it isn't paused any more, or this way isn't there: put it in the history instead
    if (!Object.keys(r.ids).length) throw new Error("MDBList gave no ID for it");
    const at = { watched_at: new Date().toISOString() };
    if (await tellMdb("/sync/watched", r.film ? { movies: [Object.assign({ ids: r.ids }, at)] } : { shows: [{ ids: r.ids, seasons: [{ number: r.s, episodes: [Object.assign({ number: r.e }, at)] }] }] }) === "gone") throw new Error("MDBList doesn't know this title");
  }
  await forget(r);
}
async function change(rows, watched) {
  if (working || !rows.length) return;
  working = true; let done = 0, failed = 0, last = "";
  try {
    for (const r of rows) {
      pausedNote((watched ? "Marking as watched" : "Removing progress") + (rows.length > 1 ? ": " + (done + failed + 1) + " of " + rows.length + "…" : "…"));
      try { await (watched ? finishOne(r) : forget(r)); done++; pausedRows = pausedRows.filter((x) => x.id !== r.id); delete picked[r.id]; }
      catch (x) { failed++; last = why(x); if (x && x.stop) break; }
    }
  } finally { working = false; }
  if (done && watched) { seenText = {}; seenId = null; }
  const what = rows.length === 1 && done ? rows[0].name : done + (done === 1 ? " title" : " titles"), not = rows.length - done;
  pausedNote((done ? (watched ? "Marked " + what + " as watched" : "Removed the progress for " + what) + ". " : "") + (not ? (done ? not + " not changed: " : "Not changed: ") + last + "." : pausedRows.length ? pausedRows.length + " still paused." : "Nothing else is paused."));
  app.refresh("pausedlist"); usage();
}
async function bulk(watched) {
  if (working) return;
  const rows = chosen(), n = rows.length;
  if (!n) return pausedNote("Nothing is selected. Press OK on a title first.");
  if (n > 1) {                                     // it can't be undone from here, so check
    const yes = await app.menu(watched ? "Mark " + n + " titles as watched?" : "Remove the progress for " + n + " titles?", [{ title: watched ? "Mark as Watched" : "Remove Progress", go: "yes" }, { title: "Cancel", go: "" }]);
    if (!yes || !yes.go) return;
  }
  await change(rows, watched);
}
app.on("pausedwatched", () => bulk(true));
app.on("pausedremove", () => bulk(false));
app.on("pausedselect", () => {
  if (working) return;
  const all = chosen().length === pausedRows.length; picked = {};
  if (!all) pausedRows.forEach((r) => { picked[r.id] = true; });
  pausedNote(); app.refresh("pausedlist");
});
app.on("pausedagain", () => { if (!working) return loadPaused(); });
// The list is fetched before the page opens, so there's something to select on it.
app.on("paused", async () => { p.notice("Asking MDBList what's paused…"); if (!working) await loadPaused(); p.notedAt = 0; sub("paused"); app.refresh("comments"); });      // from the panel, or a skin
const PAGE = "Mark what you left part-way as watched, or remove its progress.";
app.on("pausedpage", async () => { app.set("pausedpage", "Asking MDBList…"); if (!working) await loadPaused(); app.set("pausedpage", PAGE); sub("paused"); inside = false; });      // from Settings
app.set("pausedpage", PAGE);
pausedNote(" ");
