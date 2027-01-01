// Through the maze: how far visitors get in a made-up company, and what each of
// its modules is worth. Every answer is recorded with what it belonged to
// (record.js), so a visitor's way is known; here it is added up. That is done
// every few hours, into one small document, and the page only draws it: looking
// at the page asks nothing of anybody.
//
// A visitor is an address, or a whole campaign where one is known (gangs.js).
// Counting over everybody is left to the database. Only those who came to more
// than one place are looked at one by one.
import { esc, page, htmlResponse, secure, heading, freshNonce, views, VIEWS_CSS } from "./shell.js";
import { readSole, sql, canQuery, readDoc, writeDoc, withoutIgnored, datasetOf, addressLists, KEYS } from "./store.js";
import { bars, bigTile, card, note, table, cell, longCell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { normalizeSites } from "./sites-list.js";
import { companyKey } from "./daedalus.js";
import { gangName, normalizeGangs } from "./gangs.js";
import { kitName, kitsIn } from "./kits.js";
import { BY_REDIRECT } from "./onward.js";
import { PARTS } from "./places.js";
import { TRIALS, normalizeBoard } from "./trials.js";
import { VITE_NAMES } from "./vite.js";
import { isOffIn } from "./world.js";
import { INSIDE_CSS, askInside, drawInside, normalizeInside } from "./break-ins.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
export const WAY = { days: 14, visitors: 500, rows: 3000, ways: 20, stops: 10, least: 20, stopped: 6 * HOUR, back: 20 * HOUR };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

// The modules, by the name of their switch (features.js), each with what the owner's
// page calls it (wizard.js), the kinds of answers that are its own, and the places a
// planted key of its own lies in, by their number in planted.js. `on` is the name in
// front of the domain that it needs, or several, of which one is enough.
export const ROOMS = {
  website: { name: "Website", kinds: ["front", "company", "part", "locked"] },
  portal: { name: "Customer portal", kinds: [], places: [18] },
  api: { name: "API", kinds: ["rest", "graphql", "api"], places: [5, 8] },
  signin: { name: "Staff sign-in", kinds: ["login"], places: [6, 9, 10] },
  files: { name: "Files", kinds: ["env", "json", "yml", "toml", "key", "sql", "zip", "gz", "tar", "big", "php", "html", "index", "note", "settings"], places: [1, 2, 3, 4, 12, 13, 31] },
  code: { name: "Code", kinds: ["git"], places: [11] },
  registry: { name: "Image registry", kinds: ["registry"], places: [14] },
  settings: { name: "Settings page", kinds: ["health"], places: [15] },
  folders: { name: "Folder index", kinds: ["folder"] },
  line: { name: "Waiting line", kinds: ["queue"] },
  circle: { name: "Circle of keys", kinds: ["circle"], places: [27, 28] },
  renew: { name: "Key that runs out", kinds: ["renew"], places: [24] },
  import: { name: "Import box", kinds: ["import"] },
  assist: { name: "Support assistant", kinds: ["assist"], places: [29] },
  map: { name: "Source map", kinds: ["map"], places: [23] },
  ask: { name: "Approval by a colleague", kinds: ["ask"] },
  vite: { name: "Development server", kinds: ["vite"], places: [30], on: VITE_NAMES },
  shell: { name: "Command line", kinds: ["shell"], places: [22], on: "old" },
  cloud: { name: "Cloud keys", kinds: ["cloud"], places: [25, 26], on: "backup" },
  blog: { name: "Old blog", kinds: ["blog"] },
  mail: { name: "Mail", kinds: ["mail"], on: "mail" },
  docs: { name: "Docs", kinds: ["trail"], on: "docs" },
  backup: { name: "Backups", kinds: ["store"], places: [16], on: "backup" },
  ci: { name: "Builds", kinds: ["builds"], places: [17], on: "ci" },
  old: { name: "Old server", kinds: ["old"], places: [19, 20, 21], on: "old" },
};
// Reading the company's own pages is no step into the maze yet.
const OUTSIDE = "website";
const nameOf = (id) => (Object.hasOwn(ROOMS, id) ? ROOMS[id].name : "");
const roomOfPlace = new Map(Object.entries(ROOMS).flatMap(([id, room]) => (room.places || []).map((n) => [n, id])));

// The module a recorded answer belongs to: "" for none. The database could not be asked for
// it: it refuses a question with that many cases inside each other.
const roomOfKind = new Map(Object.entries(ROOMS).flatMap(([id, room]) => room.kinds.map((kind) => [kind, id])));
export const roomFor = (kind, inPortal) => (Number(inPortal) ? "portal" : roomOfKind.get(String(kind)) || "");
export const PORTAL_SQL = "if(blob20 LIKE '%|portal|%', 1, 0)";
const listed = (kinds) => kinds.map((kind) => `'${kind}'`).join(", ");
// Those whose visitors have to be counted by themselves, as one visitor may have had
// several of their kinds.
const MANY = Object.entries(ROOMS).filter(([id, room]) => id === "portal" || room.kinds.length > 1).map(([id, room]) => [id, id === "portal" ? "blob20 LIKE '%|portal|%'" : `blob2 IN (${listed(room.kinds)})`]);
// The rows of all kinds, one for each module.
//   kinds { kind, portal, v, ms }, many { room: visitors }
export function partsOf(kinds, many) {
  const out = new Map();
  for (const r of kinds) {
    const room = roomFor(r.kind, r.portal);
    if (!room) continue;
    const one = out.get(room) || out.set(room, { room, v: 0, ms: 0 }).get(room);
    one.v = Object.hasOwn(many, room) ? count(many[room]) : one.v + count(r.v);
    one.ms += count(r.ms);
  }
  return [...out.values()];
}
// The addresses of the made-up companies, with every name in front of them.
export const hostsSql = (hosts) => `(${hosts.map((host) => `blob9 = '${host}' OR blob9 LIKE '%.${host}'`).join(" OR ")})`;
const HOST = /^[a-z0-9][a-z0-9.-]{0,99}$/;
export const companiesIn = (doc) => normalizeSites(doc).sites.filter((s) => s.daedalus && HOST.test(s.host));

// Which modules can be found at all: { id: true }. stories: { host: story }
export function roomsOn(companies, stories) {
  const on = {};
  for (const site of companies) {
    const names = (site.names || []).filter((n) => !n.gone).map((n) => n.name);
    // Some are off until the owner asks for them.
    const isOff = (id) => isOffIn(stories[site.host] || {}, id);
    for (const [id, room] of Object.entries(ROOMS)) if (!isOff(id) && (!room.on || [].concat(room.on).some((name) => names.includes(name) && !isOff(name)))) on[id] = true;
  }
  return on;
}

// That it came by a redirect (onward.js) is no part of what it did.
const REDIRECTED = new RegExp(`(?:^|, )${BY_REDIRECT}.*$`);
// What a visitor did last, in words of our own (they come from the decoys, never from
// a request), without the numbers that would make each one its own.
export function lastWords(room, sent) {
  const action = (String(sent || "").split("|")[2] || "").replace(REDIRECTED, "");
  const short = /^[A-Za-z0-9 ,.:()-]{0,100}$/.test(action) ? action.replace(/^typed command (\d+) of \d+.*$/, (_, n) => (Number(n) === 1 ? "first command" : "after some commands")).split(/[,:]/)[0].trim() : "";
  return `${nameOf(room)}${short ? `: ${short}` : ""}`;
}

// Everything added up.
//   parts   { room, v, ms, n } over everybody, by module
//   all, shown, back   how many addresses came, were shown a key, came back another day
//   used    { ip, place }, who used which key, or 0 for a marked password
//   rows    { ip, room, sent, bot, first, last, ms, shown } of those looked at one by one
//   gangs   [{ id, name, ips }], kits [{ name, ips }], on { room: true }
//   inside  who seemed to break into the old blog (break-ins.js)
//   onward  { sent, came }: how many addresses a name sent on (onward.js), and how many came by that
export function addUp({ parts = [], all = 0, shown = 0, back = null, used = [], rows = [], gangs = [], kits = [], on = {}, onward = null, inside: broke = null, cut = false, since = 0 }, now) {
  const gangOf = new Map(gangs.flatMap((g) => g.ips.map((ip) => [ip, g])));
  const kitOf = new Map(kits.flatMap((k) => k.ips.map((ip) => [ip, k])));
  const idOf = (ip) => (gangOf.has(ip) ? `campaign ${gangOf.get(ip).id}` : ip);
  const visitors = new Map();
  for (const r of rows) {
    const ip = String(r.ip);
    if (!ADDRESS.test(ip)) continue;
    const id = idOf(ip);
    if (!visitors.has(id)) visitors.set(id, { id, ip, ips: new Map(), rooms: new Map(), first: Infinity, last: 0, act: "", bots: new Map() });
    const v = visitors.get(id);
    const [first, last] = [count(r.first), count(r.last)];
    const mine = v.ips.get(ip) || v.ips.set(ip, { first, last, shown: false, rooms: new Set() }).get(ip);
    Object.assign(mine, { first: Math.min(mine.first, first), last: Math.max(mine.last, last), shown: mine.shown || count(r.shown) > 0 });
    v.first = Math.min(v.first, first);
    v.bots.set(String(r.bot || ""), (v.bots.get(String(r.bot || "")) || 0) + 1);
    if (!nameOf(r.room)) continue;
    mine.rooms.add(r.room);
    if (last >= v.last) Object.assign(v, { last, act: lastWords(r.room, r.sent) });
    const room = v.rooms.get(r.room) || v.rooms.set(r.room, { first, last, ms: 0 }).get(r.room);
    Object.assign(room, { first: Math.min(room.first, first), last: Math.max(room.last, last), ms: room.ms + count(r.ms) });
  }
  const list = [...visitors.values()];
  // The addresses of a campaign were counted one by one, and are one visitor.
  const extra = (is) => list.reduce((sum, v) => sum + Math.max(0, [...v.ips.values()].filter(is).length - 1), 0);
  const inside = (v) => [...v.rooms].filter(([id]) => id !== OUTSIDE).sort((a, b) => a[1].first - b[1].first);
  const depth = new Map(list.map((v) => [v, inside(v).length]));
  const deeper = (n) => list.filter((v) => depth.get(v) >= n).length;
  const seen = Math.max(list.length, count(all) - extra(() => true));
  const users = new Map();
  for (const r of used) if (ADDRESS.test(String(r.ip))) (users.get(idOf(String(r.ip))) || users.set(idOf(String(r.ip)), new Set()).get(idOf(String(r.ip)))).add(roomOfPlace.get(count(r.place)) || "");

  const went = new Map();
  for (const v of list) {
    const end = [...v.rooms].reduce((a, b) => (b[1].last > a[1].last ? b : a), ["", { last: -1 }])[0];
    for (const id of v.rooms.keys()) if (id !== end) went.set(id, (went.get(id) || 0) + 1);
  }
  const byRoom = new Map(parts.map((r) => [String(r.room), r]));
  const table = Object.keys(ROOMS)
    .filter((id) => on[id] || byRoom.has(id))
    .map((id) => {
      const r = byRoom.get(id) || {};
      const v = Math.max(went.get(id) || 0, count(r.v) - extra((ip) => ip.rooms.has(id)));
      return { id, v, on: Math.min(v, went.get(id) || 0), ms: count(r.ms), keys: ROOMS[id].places ? [...users.values()].filter((from) => from.has(id)).length : null };
    });

  const mostly = (group) => {
    const n = new Map();
    for (const v of group) {
      const gang = gangOf.get(v.ip);
      const kit = kitOf.get(v.ip);
      const name = gang ? gang.name : kit ? kit.name : [...v.bots].sort((a, b) => b[1] - a[1])[0][0];
      if (name) n.set(name, (n.get(name) || 0) + 1);
    }
    return ([...n].sort((a, b) => b[1] - a[1])[0] || [""])[0];
  };
  const ways = new Map();
  for (const v of list) {
    const way = inside(v).map(([id]) => id);
    if (way.length > 1) (ways.get(way.join(" ")) || ways.set(way.join(" "), []).get(way.join(" "))).push(v);
  }
  const lost = (v) => [...v.rooms.values()].reduce((sum, r) => sum + r.ms, 0);
  const stops = new Map();
  for (const v of list) if (v.act && depth.get(v) > 1 && now - v.last >= WAY.stopped) stops.set(v.act, (stops.get(v.act) || 0) + 1);
  const deepest = list.reduce((a, v) => (!a || depth.get(v) > depth.get(a) || (depth.get(v) === depth.get(a) && v.last > a.last) ? v : a), null);
  return {
    v: 1,
    at: now,
    since: count(since),
    cut: cut === true,
    seen,
    shown: Math.min(seen, Math.max(0, count(shown) - extra((ip) => ip.shown))),
    used: users.size,
    depth: [2, 3, 5].map(deeper),
    back: back === null ? null : Math.max(0, count(back) - extra((ip) => ip.last - ip.first >= WAY.back)),
    lost: list.reduce((sum, v) => sum + inside(v).slice(1).reduce((ms, [, r]) => ms + r.ms, 0), 0),
    deepest: deepest && depth.get(deepest) > 1 ? { n: depth.get(deepest), at: deepest.last, ...(gangOf.has(deepest.ip) ? { gang: gangOf.get(deepest.ip).id, name: gangOf.get(deepest.ip).name } : { ip: deepest.ip }) } : null,
    ...(onward ? { onward } : {}),
    ...(broke ? { inside: broke } : {}),
    parts: table,
    stops: [...stops].sort((a, b) => b[1] - a[1]).slice(0, WAY.stops).map(([what, n]) => ({ what, n })),
    ways: [...ways].map(([way, group]) => ({ way: way.split(" "), n: group.length, ms: Math.round(group.reduce((sum, v) => sum + lost(v), 0) / group.length), who: mostly(group) })).sort((a, b) => b.n - a.n || b.way.length - a.way.length).slice(0, WAY.ways),
  };
}

export async function noteWay(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const companies = companiesIn(await readDoc(env, KEYS.sites));
  if (!companies.length) return "no company";
  const from = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${WAY.days}' DAY${withoutIgnored(env)} AND ${hostsSql(companies.map((s) => s.host))}`;
  const [t, n] = ["toUnixTimestamp(timestamp)", "sum(_sample_interval) AS n"];
  const [kinds, many, busy, all, shown, back, used, gangsDoc, stories] = await Promise.all([
    sql(env, `SELECT blob2 AS kind, ${PORTAL_SQL} AS portal, count(DISTINCT index1) AS v, sum(double2 * _sample_interval) AS ms, ${n} ${from} GROUP BY kind, portal LIMIT 200`),
    Promise.all(MANY.map(async ([id, is]) => [id, ((await sql(env, `SELECT count(DISTINCT index1) AS v ${from} AND ${is}`))[0] || {}).v])),
    // Who came to more than one place is worth a closer look, the furthest first.
    sql(env, `SELECT index1 AS ip, count(DISTINCT blob2) AS kinds, max(${t}) AS last ${from} GROUP BY ip ORDER BY kinds DESC, last DESC LIMIT ${WAY.visitors}`),
    sql(env, `SELECT count(DISTINCT index1) AS v, min(${t}) AS first ${from}`),
    sql(env, `SELECT count(DISTINCT index1) AS v ${from} AND double12 > 0`),
    // The page does without this one if it cannot be asked.
    sql(env, `SELECT count() AS v FROM (SELECT index1 AS ip, min(${t}) AS a, max(${t}) AS b ${from} GROUP BY ip) WHERE b - a >= ${WAY.back}`).catch((err) => void console.log("labyrinth", "way: who came back could not be counted:", String(err && err.message)) || null),
    sql(env, `SELECT index1 AS ip, double14 AS place, ${n} ${from} AND (double14 > 0 OR double6 = 20) GROUP BY ip, place LIMIT 500`),
    readSole(env, KEYS.gangs),
    Promise.all(companies.map(async (s) => [s.host, ((await env.LABYRINTH_KV.get(companyKey(s.host), "json")) || {}).story || {}])),
  ]);
  const doc = normalizeGangs(gangsDoc);
  const gangs = doc.gangs.map((g) => ({ id: g.id, name: gangName(g), ips: Object.keys(g.members) }));
  const kits = kitsIn(doc.kits).map((k) => ({ name: kitName(k), ips: Object.keys(k.members) }));
  const far = busy.filter((r) => count(r.kinds) > 1).map((r) => String(r.ip));
  const ips = [...new Set([...far, ...gangs.flatMap((g) => g.ips)])].filter((ip) => ADDRESS.test(ip)).slice(0, 2 * WAY.visitors);
  const found = await Promise.all(
    addressLists(ips).map((list) => sql(env, `SELECT index1 AS ip, blob2 AS kind, blob20 AS sent, blob10 AS bot, min(${t}) AS first, max(${t}) AS last, sum(double2 * _sample_interval) AS ms, max(double12) AS shown ${from} AND index1 IN (${list}) GROUP BY ip, kind, sent, bot ORDER BY last DESC LIMIT ${WAY.rows}`))
  );
  // The latest of them all, as if it had been one question.
  const rows = found.length > 1 ? found.flat().sort((a, b) => count(b.last) - count(a.last)).slice(0, WAY.rows) : found.flat();
  // Only where a company has names that send on.
  const led = stories.some(([, story]) => !isOffIn(story, "onward"))
    ? await sql(env, `SELECT if(blob2 = 'onward', 1, 0) AS leaving, count(DISTINCT index1) AS v ${from} AND (blob2 = 'onward' OR blob20 LIKE '%${BY_REDIRECT}%') GROUP BY leaving LIMIT 2`).catch((err) => void console.log("labyrinth", "way: who was sent on could not be counted:", String(err && err.message)) || null)
    : null;
  const ledOn = (leaving) => count(((led || []).find((r) => count(r.leaving) === leaving) || {}).v);
  // Where somebody can seem to get in, or could until not long ago.
  const open = stories.some(([, story]) => !isOffIn(story, "blog") && !isOffIn(story, "breakin")) || Boolean(((await readDoc(env, KEYS.way)) || {}).inside?.in);
  const inside = open ? await askInside((query) => sql(env, query), from).catch((err) => void console.log("labyrinth", "way: the fake break-ins could not be counted:", String(err && err.message)) || null) : null;
  const [total = {}] = all;
  const made = addUp(
    {
      parts: partsOf(kinds, Object.fromEntries(many)), all: total.v, since: total.first, shown: (shown[0] || {}).v, back: back ? (back[0] || {}).v || 0 : null, used, gangs,
      rows: rows.map((r) => ({ ...r, room: roomFor(r.kind, String(r.sent).includes("|portal|")) })), kits,
      on: roomsOn(companies, Object.fromEntries(stories)), onward: led && { sent: ledOn(1), came: ledOn(0) }, inside, cut: far.length >= WAY.visitors || rows.length >= WAY.rows,
    },
    Math.floor(now / 1000)
  );
  await writeDoc(env, KEYS.way, made);
  return `${made.seen} visitors, ${made.depth[0]} went on to a second module, from ${rows.length} rows`;
}

// ---- the page ------------------------------------------------------------------

export function normalizeWay(doc) {
  const d = doc && typeof doc === "object" && doc.v === 1 ? doc : {};
  const list = (from, most) => (Array.isArray(from) ? from : []).filter((r) => r && typeof r === "object").slice(0, most);
  const text = (value) => String(value == null ? "" : value).slice(0, 120);
  const gone = d.deepest && typeof d.deepest === "object" ? d.deepest : null;
  return {
    at: count(d.at), since: count(d.since), cut: d.cut === true, seen: count(d.seen), shown: count(d.shown), used: count(d.used),
    depth: [0, 1, 2].map((i) => count(Array.isArray(d.depth) ? d.depth[i] : 0)), back: d.back === null || d.back === undefined ? null : count(d.back), lost: count(d.lost),
    deepest: gone && count(gone.n) ? { n: count(gone.n), at: count(gone.at), gang: count(gone.gang), name: text(gone.name), ip: ADDRESS.test(gone.ip || "") ? gone.ip : "" } : null,
    onward: d.onward && typeof d.onward === "object" ? { sent: count(d.onward.sent), came: count(d.onward.came) } : null,
    inside: normalizeInside(d.inside),
    parts: list(d.parts, 40).filter((r) => nameOf(r.id)).map((r) => ({ id: r.id, v: count(r.v), on: count(r.on), ms: count(r.ms), keys: r.keys === null || r.keys === undefined ? null : count(r.keys) })),
    stops: list(d.stops, WAY.stops).map((r) => ({ what: text(r.what), n: count(r.n) })),
    ways: list(d.ways, WAY.ways).map((r) => ({ way: (Array.isArray(r.way) ? r.way : []).filter(nameOf), n: count(r.n), ms: count(r.ms), who: text(r.who) })).filter((r) => r.way.length),
  };
}

const lower = (name) => (/^[A-Z]{2}/.test(name) ? name : name[0].toLowerCase() + name.slice(1));
const inOrder = (way) => way.map((id, i) => (i ? `then ${lower(nameOf(id))}` : nameOf(id))).join(", ");
// A module in a few words, once enough came to it.
export function verdictOf(part, all, { settled = false } = {}) {
  if (!part.v) return "Nobody has found it";
  if (part.v < WAY.least) return settled ? "Few arrive" : "Too early to say";
  const each = (p) => p.ms / p.v;
  const others = all.filter((p) => p.v >= WAY.least);
  if (others.length > 2 && others.every((p) => p === part || each(p) < each(part))) return "Holds them longest";
  if (part.on * 4 <= part.v) return "Most leave here";
  return part.on * 2 >= part.v ? "Leads on" : "Works";
}

// What the experiments (experiments.js) found to hold bots longest in a module: only what won or is
// likely to, in the words of places.js. "" for none.
export function aheadIn(board, id) {
  const ahead = ({ id: place, choices }) => {
    const entry = board && board.places[`${id}.${place}`];
    const good = entry && entry.lead !== null && !entry.uneven && (["won", "taken"].includes(entry.state) || (entry.state === "running" && entry.sure >= TRIALS.leaning));
    return good ? `${choices[entry.lead].say}${entry.state === "running" ? " (likely)" : ""}` : "";
  };
  return Object.hasOwn(PARTS, id) ? PARTS[id].places.map(ahead).filter(Boolean).join("; ") : "";
}

// board: KEYS.trials as it is stored.
export function drawWay(doc, { bot = "", board = null } = {}) {
  const d = normalizeWay(doc);
  const trials = normalizeBoard(board);
  const days = d.at && d.since ? Math.min(WAY.days, Math.max(1, Math.ceil((d.at - d.since) / DAY))) : WAY.days;
  const lead = `<p class="lead">How far visitors get in your fake company, and what each module of the maze is worth. From the last ${days === 1 ? "day" : `${days} days`}.</p>`;
  if (!d.seen) return `${lead}<div class="grid">${card("Nothing yet", `<p>Nobody has come to your fake company so far, or it has not been added up yet. That is done every three hours.</p>`, "full")}</div>`;
  const looked = d.at ? ` Last added up ${when(d.at)}.` : "";
  const unseen = d.parts.filter((p) => !p.v).map((p) => nameOf(p.id));
  const { deepest } = d;
  const who = deepest && (deepest.gang ? { at: `campaign=${deepest.gang}`, name: deepest.name } : { at: `ip=${encodeURIComponent(deepest.ip)}`, name: deepest.ip });
  const tiles =
    `<div class="tiles">` +
    bigTile("Went deeper", `${fmt(d.depth[0])} of ${fmt(d.seen)}`, "visitors went on to a second module of the maze.", " hero") +
    bigTile("Deepest", deepest ? `${fmt(deepest.n)} modules` : "–", deepest ? `${bot && who.name ? `<a href="${bot}?${who.at}">${esc(who.name)}</a>` : esc(who.name)}, ${when(deepest.at)}.` : "Nobody went on so far.") +
    bigTile("Time lost deeper in", duration(d.lost), "After the first module.") +
    bigTile("Used a key", fmt(d.used), "Visitors who used a planted key or password.") +
    bigTile("Nobody found", fmt(unseen.length), unseen.length ? `${esc(unseen.slice(0, 3).join(", "))}${unseen.length > 3 ? ` and ${unseen.length - 3} more` : ""}.` : "Every module had visitors.") +
    `</div>`;
  const far = [
    { label: "Came to the company", n: d.seen }, { label: "Were shown a planted key", n: d.shown }, { label: "Went on to a second module", n: d.depth[0] }, { label: "Three modules or more", n: d.depth[1] },
    { label: "Five modules or more", n: d.depth[2] }, { label: "Used a planted key or password", n: d.used }, ...(d.back === null ? [] : [{ label: "Came back another day", n: d.back }]),
    ...(d.onward && d.onward.sent ? [{ label: `Followed a redirect, of ${fmt(d.onward.sent)} ${d.onward.sent === 1 ? "address" : "addresses"} sent on`, n: d.onward.came }] : []),
  ];
  const first = Math.max(0, d.seen - d.depth[0]);
  const stops = [{ label: "Before a second module", n: first }, ...d.stops.map((r) => ({ label: r.what, n: r.n }))];
  const cards =
    `<div class="grid whole">` +
    card("How far they get", bars(far) + note("Each line counts visitors, not requests. A visitor is an address, or a campaign where one is known.")) +
    card("Where they give up", bars(stops) + note("The last thing a visitor did before it stayed away for six hours or more.")) +
    `</div>`;
  const settled = d.at - d.since >= (WAY.days - 1) * DAY;
  const modules = card(
    "Each module of the maze",
    table(
      "modules",
      "maze-modules",
      [
        { name: "Module" }, { name: "Visitors", num: true, sorted: true }, { name: "Went on", num: true }, { name: "Left here", num: true }, { name: "Used its key", num: true, spare: 2 },
        { name: "Time lost each", key: "Time lost each (ms)", num: true }, { name: "Ahead", wide: "clip", spare: 1 }, { name: "In a word" },
      ],
      d.parts.map((p) => {
        const each = p.v ? Math.round(p.ms / p.v) : 0;
        return [
          cell(nameOf(p.id)), numCell(p.v), numCell(p.on), numCell(Math.max(0, p.v - p.on)), p.keys === null ? { html: "–", sort: "" } : numCell(p.keys),
          { html: duration(each), sort: each }, longCell(aheadIn(trials, p.id) || "–"), cell(verdictOf(p, d.parts, { settled })),
        ];
      })
    ) +
      note(
        `Went on means it was seen at another module later. Left here means this was the last one. A module that few reach is not broken: something before it may not point to it clearly enough. Ahead is what the experiments found to hold bots longest there. ` +
          `Under ${WAY.least} visitors it is too early for a verdict.${d.cut ? " There were too many visitors to look at each of them, so the ones who went on are the furthest." : ""}${looked}`
      ),
    "full"
  );
  const ways = d.ways.length
    ? card(
        "Ways through the maze, most walked",
        table(
          "ways",
          "maze-ways",
          [{ name: "Way", wide: true }, { name: "Visitors", num: true, sorted: true }, { name: "Time lost each", key: "Time lost each (ms)", num: true }, { name: "Mostly" }],
          d.ways.map((w) => [cell(inOrder(w.way)), numCell(w.n), { html: duration(w.ms), sort: w.ms }, cell(w.who)])
        ) + note("In the order in which they first came to each module. A bot that changes its address on the way, and belongs to no known campaign, is counted as two."),
        "full"
      )
    : "";
  return `${lead}${tiles}${cards}<div class="grid">${modules}${ways}</div>${drawInside(d.inside, { bot, days })}`;
}
// A name that does not fit goes on in the next line, as a cut one says nothing here.
export const WAY_CSS = `.whole{margin:0 0 1.25rem}.whole .row{padding:.15rem 0}.whole .row .lbl{white-space:normal}`;

export async function way(request, env, ctx) {
  const [doc, board] = await Promise.all([KEYS.way, KEYS.trials].map((key) => readDoc(env, key)));
  const nonce = freshNonce();
  const body = heading(ctx.session, ctx.base, "learn") + views(ctx.base, "way") + drawWay(doc, { bot: `${ctx.base}/bot`, board }) + `<div id="tip" hidden></div>`;
  return htmlResponse(page("Labyrinth: through the maze", body, { app: ctx.base, css: REPORT_CSS + VIEWS_CSS + WAY_CSS + INSIDE_CSS, script: REPORT_JS, nonce }), 200, [secure(nonce)]);
}
