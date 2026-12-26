// Keeping the numbers for good. Analytics Engine forgets a probe after about
// three months, so once an hour, when the day's learning is done, one day that
// is over is added up and saved in a D1 database. Oldest day first: that one
// is the next to be lost.
//
// What is kept is sums: how many probes, how much bot time, by site, kind of
// bot, decoy, provider, country and path. No address is kept, in any form, so
// this can stay for years. It is optional: without a LABYRINTH_DB binding
// nothing here runs.
//
// Everything read back began as something a scanner sent. It is cut to size,
// stripped of control characters and only ever bound to a statement, never
// written into one; and a day has a fixed number of rows however many
// different values were sent to fill it.
import { sql, canQuery, withoutIgnored, datasetOf, missesOf } from "./store.js";
import { providerFor } from "./providers.js";

export const LIMITS = { groups: 300, paths: 100, missed: 100, sites: 50, missedIps: 3, days: 89 };
const DAY = 86400;
// Rows can arrive a little late, so a day is left alone for its first hours.
const SETTLE = 3 * 3600;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS saved (day TEXT PRIMARY KEY, probes INTEGER NOT NULL, at INTEGER NOT NULL) STRICT, WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS days (day TEXT NOT NULL, site TEXT NOT NULL, probes INTEGER NOT NULL, ms INTEGER NOT NULL, stayed INTEGER NOT NULL, ips INTEGER NOT NULL, PRIMARY KEY (day, site)) STRICT, WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS groups (day TEXT NOT NULL, site TEXT NOT NULL, bot TEXT NOT NULL, decoy TEXT NOT NULL, provider TEXT NOT NULL, country TEXT NOT NULL, probes INTEGER NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (day, site, bot, decoy, provider, country)) STRICT, WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS paths (day TEXT NOT NULL, site TEXT NOT NULL, path TEXT NOT NULL, probes INTEGER NOT NULL, ips INTEGER NOT NULL, PRIMARY KEY (day, site, path)) STRICT, WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS missed (day TEXT NOT NULL, site TEXT NOT NULL, path TEXT NOT NULL, requests INTEGER NOT NULL, ips INTEGER NOT NULL, PRIMARY KEY (day, site, path)) STRICT, WITHOUT ROWID`,
];

const count = (value) => Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(Number(value) || 0)));
const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
const siteOf = (value) => (/^[a-z0-9.-]{1,100}$/.test(String(value)) ? String(value) : "(other)");
const countryOf = (value) => (/^[A-Z0-9]{2}$/.test(String(value)) ? String(value) : "");
export const dayName = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

// Add rows that came out under the same key together.
function merge(rows, keyOf) {
  const out = new Map();
  for (const row of rows) {
    const key = JSON.stringify(keyOf(row));
    const held = out.get(key);
    if (!held) out.set(key, { ...row });
    else for (const [name, value] of Object.entries(row)) if (typeof value === "number") held[name] += value;
  }
  return [...out.values()];
}

// The rows to save for one day, from what the queries gave. The biggest
// groups are kept by name and the rest becomes one row a site, so that adding
// a day's groups up always gives the day's total.
export function rowsFor({ sites = [], groups = [], paths = [], missed = [] }) {
  const days = merge(
    sites.map((r) => ({ site: siteOf(r.site), probes: count(r.n), ms: count(r.ms), stayed: count(r.stayed), ips: count(r.ips) })),
    (r) => r.site
  ).slice(0, LIMITS.sites);
  const named = merge(
    groups.map((r) => {
      const provider = providerFor(r.asn, r.org);
      return { site: siteOf(r.site), bot: clean(r.bot, 80) || "Unknown", decoy: clean(r.decoy, 20), provider: clean(provider ? provider.name : "", 80) || "(unknown)", country: countryOf(r.country), probes: count(r.n), ms: count(r.ms) };
    }),
    (r) => [r.site, r.bot, r.decoy, r.provider, r.country]
  )
    .filter((r) => days.some((d) => d.site === r.site))
    .sort((a, b) => b.probes - a.probes)
    .slice(0, LIMITS.groups);
  for (const day of days) {
    const kept = named.filter((r) => r.site === day.site);
    const probes = day.probes - kept.reduce((sum, r) => sum + r.probes, 0);
    const ms = day.ms - kept.reduce((sum, r) => sum + r.ms, 0);
    if (probes > 0) named.push({ site: day.site, bot: "(other)", decoy: "(other)", provider: "(other)", country: "", probes, ms: Math.max(0, ms) });
  }
  const byPath = (rows, most, least = 0) =>
    merge(
      rows.filter((r) => count(r.ips) >= least).map((r) => ({ site: siteOf(r.site), path: clean(r.path, 200), n: count(r.n), ips: count(r.ips) })),
      (r) => [r.site, r.path]
    ).slice(0, most);
  return { days, groups: merge(named, (r) => [r.site, r.bot, r.decoy, r.provider, r.country]), paths: byPath(paths, LIMITS.paths), missed: byPath(missed, LIMITS.missed, LIMITS.missedIps) };
}

// Which day to save next, as unix seconds, or null when all are saved.
export function nextDay(saved, oldest, now) {
  const last = Math.floor((now - SETTLE) / DAY) * DAY - DAY;
  const from = Math.max(Math.floor(oldest / DAY) * DAY, Math.floor(now / DAY) * DAY - LIMITS.days * DAY);
  const have = new Set(saved);
  for (let day = from; day <= last; day += DAY) if (!have.has(dayName(day))) return day;
  return null;
}

// Save one day. Returns what happened, for the log.
export async function keepOneDay(env, { now = Date.now() } = {}) {
  const db = env.LABYRINTH_DB;
  if (!db) return "no database bound, skipped";
  if (!canQuery(env)) return "skipped";
  const seconds = Math.floor(now / 1000);
  await db.batch(TABLES.map((text) => db.prepare(text)));
  const saved = ((await db.prepare("SELECT day FROM saved ORDER BY day").all()).results || []).map((r) => String(r.day));

  const mine = withoutIgnored(env);
  const probes = datasetOf(env);
  // Where to begin: the first day ever saved, or else the oldest probe there is.
  let oldest = saved.length ? Date.parse(`${saved[0]}T00:00:00Z`) / 1000 : 0;
  if (!oldest) {
    const [first] = await sql(env, `SELECT count() AS n, min(toUnixTimestamp(timestamp)) AS t FROM ${probes} WHERE timestamp > NOW() - INTERVAL '90' DAY${mine}`);
    if (!first || !Number(first.n) || !Number(first.t)) return "nothing to save yet";
    oldest = Number(first.t);
  }
  const start = nextDay(saved, oldest, seconds);
  if (start === null) return "every day is saved";
  const day = dayName(start);

  // The bounds are numbers worked out here, never text from anywhere.
  const that = `toUnixTimestamp(timestamp) >= ${start} AND toUnixTimestamp(timestamp) < ${start + DAY}${mine}`;
  const n = "sum(_sample_interval) AS n";
  const ms = "sum(double2 * _sample_interval) AS ms";
  const [sites, groups, paths, missed] = await Promise.all([
    sql(env, `SELECT blob9 AS site, ${n}, ${ms}, sum(double3 * _sample_interval) AS stayed, count(DISTINCT index1) AS ips FROM ${probes} WHERE ${that} GROUP BY site ORDER BY n DESC LIMIT 100`),
    sql(env, `SELECT blob9 AS site, blob10 AS bot, blob2 AS decoy, blob5 AS asn, blob6 AS org, blob7 AS country, ${n}, ${ms} FROM ${probes} WHERE ${that} GROUP BY site, bot, decoy, asn, org, country ORDER BY n DESC LIMIT 500`),
    sql(env, `SELECT blob9 AS site, blob1 AS path, ${n}, count(DISTINCT index1) AS ips FROM ${probes} WHERE ${that} GROUP BY site, path ORDER BY n DESC LIMIT ${LIMITS.paths}`),
    // Paths several addresses missed. One that a single visitor asked for may
    // say something about that visitor, so it is not kept.
    env.LABYRINTH_MISS_AE
      ? sql(env, `SELECT blob8 AS site, blob1 AS path, ${n}, count(DISTINCT index1) AS ips FROM ${missesOf(env)} WHERE ${that} GROUP BY site, path ORDER BY ips DESC, n DESC LIMIT ${LIMITS.missed}`)
      : [],
  ]);
  const rows = rowsFor({ sites, groups, paths, missed });
  const total = rows.days.reduce((sum, r) => sum + r.probes, 0);

  // One transaction: a day is there whole or not at all, and saving it again
  // replaces it.
  const put = {
    days: db.prepare("INSERT INTO days (day, site, probes, ms, stayed, ips) VALUES (?, ?, ?, ?, ?, ?)"),
    groups: db.prepare("INSERT INTO groups (day, site, bot, decoy, provider, country, probes, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    paths: db.prepare("INSERT INTO paths (day, site, path, probes, ips) VALUES (?, ?, ?, ?, ?)"),
    missed: db.prepare("INSERT INTO missed (day, site, path, requests, ips) VALUES (?, ?, ?, ?, ?)"),
  };
  await db.batch([
    ...["days", "groups", "paths", "missed"].map((table) => db.prepare(`DELETE FROM ${table} WHERE day = ?`).bind(day)),
    ...rows.days.map((r) => put.days.bind(day, r.site, r.probes, r.ms, r.stayed, r.ips)),
    ...rows.groups.map((r) => put.groups.bind(day, r.site, r.bot, r.decoy, r.provider, r.country, r.probes, r.ms)),
    ...rows.paths.map((r) => put.paths.bind(day, r.site, r.path, r.n, r.ips)),
    ...rows.missed.map((r) => put.missed.bind(day, r.site, r.path, r.n, r.ips)),
    db.prepare("INSERT OR REPLACE INTO saved (day, probes, at) VALUES (?, ?, ?)").bind(day, total, seconds),
  ]);
  return `saved ${day}: ${total} probes`;
}
