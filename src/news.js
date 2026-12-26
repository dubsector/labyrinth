// "New this week": what was seen here for the first time in the last seven days. A
// kind of break-in, an address or a group of addresses asked for, a tool, and what is
// asked for at least three times as often as the week before. Only from Labyrinth's own
// records, every three hours: nobody is asked and nothing is spent.
//
// What has been seen before is kept in one list with a limit: shapes of addresses, with
// numbers and long codes taken out, and names. No IP address is in it.
import { afterFor, isScript, shownAs, UNSAID } from "./classify.js";
import { withDecisions } from "./decide.js";
import { normalizeRules } from "./rules.js";
import { KEYS, canQuery, datasetOf, readDocForChange, sql, withoutIgnored, writeDoc } from "./store.js";

const DAY = 86400;
export const NEWS = { week: 7 * DAY, young: DAY, addresses: 3, shown: 8, shapes: 2500, names: 300, rise: 3, least: 30, rows: 3000 };
const num = (v) => Math.max(0, Number(v) || 0);

// Addresses that belong to one program, by the name people know it by.
const GROUPS = [
  [/^\/(owa|ecp|ews|mapi|oab|rpc|autodiscover|microsoft-server-activesync)(\/|$)/, "Exchange mail server"],
  [/(^|\/)((agents|claude|gemini|copilot-instructions)\.md|llms(-full)?\.txt|\.cursorrules|\.?mcp\.json|\.(cursor|claude|codex|continue|aider)[^/]*)(\/|$)/, "AI agent files"],
  [/^\/(@vite|@fs|@id)(\/|$)/, "Vite dev server"],
  [/(^|\/)telescope(\/|$)/, "Laravel Telescope"],
  [/(^|\/)actuator(\/|$)/, "Spring Boot Actuator"],
];
// The pages Labyrinth made up are found by following its own links.
const OURS = ["company", "trail", "front", "rest", "index", "locked", "exploit"];
const NOBODY = ["Claims to be a browser", "Generic script", "No user agent", "Unknown", "Other self-named bot"];
const ATTACKS = { "way out of the folder": "Folder escape", router: "Router", database: "Database", command: "Command" };

export function shapeOf(path) {
  const p = String(path || "").toLowerCase().slice(0, 120);
  const group = GROUPS.find(([re]) => re.test(p));
  if (group) return group[1];
  return p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|(?=[a-f]*\d)[0-9a-f]{8,}/g, "*").replace(/\d+/g, "#").replace(/(.)\/$/, "$1");
}
export const attackIn = (sent) => {
  const name = (/break-in ([^,|]{1,40})/.exec(String(sent || "")) || [])[1];
  return name ? `${Object.hasOwn(ATTACKS, name) ? ATTACKS[name] : name} break-in` : "";
};

// name -> [first, last, 1 if it was first seen on the first day of a new site]
const entries = (map, most) =>
  Object.fromEntries(
    Object.entries(map && typeof map === "object" ? map : {})
      .filter(([, e]) => Array.isArray(e) && num(e[0]))
      .map(([name, e]) => [name.slice(0, 120), [num(e[0]), num(e[1]), e[2] ? 1 : 0]])
      // The ones not seen for longest go first.
      .sort((a, b) => b[1][1] - a[1][1])
      .slice(0, most)
  );
export function normalizeSeen(doc) {
  const d = doc && typeof doc === "object" ? doc : {};
  return { v: 1, at: num(d.at), shapes: entries(d.shapes, NEWS.shapes), tools: entries(d.tools, NEWS.names), attacks: entries(d.attacks, NEWS.names) };
}
export function normalizeNews(doc) {
  const d = doc && typeof doc === "object" ? doc : {};
  const clean = (v) => String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
  return {
    v: 1, at: num(d.at),
    rows: (Array.isArray(d.rows) ? d.rows : []).filter((r) => r && clean(r.name) && num(r.n)).slice(0, NEWS.shown).map((r) => ({ name: clean(r.name), n: num(r.n) })),
    up: (Array.isArray(d.up) ? d.up : []).map(clean).filter(Boolean).slice(0, 5),
  };
}

// Notes one sighting. began: site -> when it was first heard from.
export function noteSeen(map, name, { site, first, last }, began) {
  const at = num(first);
  if (!name || !at) return;
  const had = Object.hasOwn(map, name) ? map[name] : null;
  // The first day of a site brings everybody who tries every new name.
  const quiet = at - num(began.get(String(site || ""))) < NEWS.young ? 1 : 0;
  if (!had) map[name] = [at, num(last) || at, quiet];
  else map[name] = at < had[0] ? [at, Math.max(had[1], num(last)), quiet] : [had[0], Math.max(had[1], num(last) || at), had[2]];
}
const isNew = (e, now) => e && !e[2] && now - e[0] < NEWS.week;

export async function noteNews(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const sec = Math.floor(now / 1000);
  const [before, rulesDoc, decisions] = await Promise.all([KEYS.seen, KEYS.rules, KEYS.decisions].map((key) => readDocForChange(env, key)));
  const seen = normalizeSeen(before);
  const rules = withDecisions(normalizeRules(rulesDoc), decisions);
  const from = (days) => `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${days}' DAY${withoutIgnored(env)}`;
  const span = "min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last";
  // The first time, everything there is; then what came since, with an hour to spare.
  const back = seen.at ? 7 : 90;
  const since = seen.at ? ` AND toUnixTimestamp(timestamp) > ${Math.floor(seen.at) - 3600}` : "";
  const ours = `blob2 NOT IN (${OURS.map((k) => `'${k}'`).join(", ")})`;
  const [sites, paths, tools, attacks, asked] = await Promise.all([
    sql(env, `SELECT blob9 AS site, min(toUnixTimestamp(timestamp)) AS first ${from(90)} GROUP BY site LIMIT 500`),
    sql(env, `SELECT blob1 AS path, blob9 AS site, ${span} ${from(back)}${since} AND ${ours} GROUP BY path, site ORDER BY first LIMIT ${NEWS.rows}`),
    sql(env, `SELECT blob3 AS tool, blob4 AS ua, blob12 AS sig, blob13 AS stack, blob9 AS site, count(DISTINCT index1) AS ips, ${span} ${from(back)} AND blob10 NOT IN (${NOBODY.slice(0, 4).map((k) => `'${k}'`).join(", ")}) GROUP BY tool, ua, sig, stack, site ORDER BY first LIMIT 1000`),
    sql(env, `SELECT blob20 AS sent, blob9 AS site, count(DISTINCT index1) AS ips, ${span} ${from(back)} AND blob2 = 'exploit' GROUP BY sent, site ORDER BY first LIMIT 500`),
    sql(env, `SELECT blob1 AS path, count(DISTINCT index1) AS ips ${from(7)} AND ${ours} GROUP BY path ORDER BY ips DESC LIMIT 500`),
  ]);
  const began = new Map(sites.map((r) => [String(r.site || ""), num(r.first)]));
  for (const r of paths) noteSeen(seen.shapes, shapeOf(r.path), r, began);

  // The same name from two sites may be the same addresses, so the larger counts.
  const most = (rows, nameOf, map) => {
    const by = new Map();
    for (const r of rows) {
      const name = nameOf(r);
      noteSeen(map, name, r, began);
      if (!name) continue;
      if (!by.has(name)) by.set(name, new Map());
      const site = by.get(name);
      site.set(r.site, (site.get(r.site) || 0) + num(r.ips));
    }
    return [...by].filter(([name]) => isNew(map[name], sec)).map(([name, site]) => ({ name, n: Math.max(...site.values()) })).sort((a, b) => b.n - a.n);
  };
  const newAttacks = most(attacks, (r) => attackIn(r.sent), seen.attacks);
  const newTools = most(
    tools,
    (r) => {
      const name = shownAs(r.tool, r.ua, rules, r.sig, r.stack);
      return NOBODY.includes(name) || isScript(name) ? "" : name.startsWith("Says: ") ? `New name: ${name.slice(6)}` : `New tool: ${name}`;
    },
    seen.tools
  );

  // Every address of a new group that was asked for, to count who asked just once.
  const groups = new Map();
  for (const r of asked) {
    const shape = shapeOf(r.path);
    if (!isNew(seen.shapes[shape], sec)) continue;
    if (!groups.has(shape)) groups.set(shape, { name: shape, n: 0, paths: [] });
    const g = groups.get(shape);
    g.n = Math.max(g.n, num(r.ips));
    if (/^\/[A-Za-z0-9._~@/-]{0,150}$/.test(r.path) && g.paths.length < 20) g.paths.push(r.path);
  }
  const newPaths = [...groups.values()].filter((g) => g.n >= NEWS.addresses || g.paths.length > 1).sort((a, b) => b.n - a.n).slice(0, NEWS.shown);
  const listed = [...new Set(newPaths.flatMap((g) => g.paths))];
  if (listed.length) {
    const who = await sql(env, `SELECT blob1 AS path, index1 AS ip ${from(7)} AND blob1 IN (${listed.map((p) => `'${p}'`).join(", ")}) GROUP BY path, ip LIMIT 2000`);
    for (const g of newPaths) g.n = Math.max(g.n, new Set(who.filter((r) => g.paths.includes(r.path)).map((r) => r.ip)).size);
  }

  // Against the week before, on the sites that were there for all of both.
  const old = [...began].filter(([site, first]) => /^[a-z0-9.-]{1,100}$/.test(site) && sec - first >= 2 * NEWS.week - DAY).map(([site]) => `'${site}'`);
  let up = [];
  if (old.length) {
    const count = (where) => sql(env, `SELECT blob1 AS path, blob2 AS kind, sum(_sample_interval) AS n ${where} AND blob9 IN (${old.join(", ")}) GROUP BY path, kind ORDER BY n DESC LIMIT 1000`);
    const [week, prior] = await Promise.all([count(from(7)), count(`${from(14)} AND timestamp <= NOW() - INTERVAL '7' DAY`)]);
    const after = afterFor(rules);
    const sum = (rows) => rows.reduce((m, r) => m.set(after(r.path, r.kind), (m.get(after(r.path, r.kind)) || 0) + num(r.n)), new Map());
    const was = sum(prior);
    up = [...sum(week)].filter(([what, n]) => !UNSAID.has(what) && n >= NEWS.least && n >= NEWS.rise * (was.get(what) || 0)).sort((a, b) => b[1] - a[1]).map(([what]) => what);
  }

  // Cut off by the limit, the next run goes on from there.
  seen.at = paths.length >= NEWS.rows ? num(paths.at(-1).first) + 3600 : sec;
  // One kind must not push out the others.
  const rows = [...newAttacks.slice(0, 3), ...newTools.slice(0, 2)];
  rows.push(...newPaths.filter((g) => g.n >= NEWS.addresses).slice(0, NEWS.shown - rows.length).map(({ name, n }) => ({ name, n })));
  await Promise.all([writeDoc(env, KEYS.seen, normalizeSeen(seen)), writeDoc(env, KEYS.news, normalizeNews({ at: sec, rows: rows.sort((a, b) => b.n - a.n), up }))]);
  return `${rows.length} new, ${up.length} up`;
}
