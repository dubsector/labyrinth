// Whether everything the dashboard does by itself still works. Each piece of the
// hourly run writes down when it began and how it ended (runs.js), so one that
// fails, is stopped partway or does not run at all is noticed. Once an hour the numbers
// themselves are looked at too: one that was there and is suddenly 0 is wrong, even
// where nothing failed.
//
// It shows on the Settings page under Health, in a line on every page while something
// is wrong, and through the owner's alerts (alerts.js). It needs the LABYRINTH_DB database.
import { belongsTo } from "./link.js";
import { sql, canQuery, readDoc, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { normalizeGangs } from "./gangs.js";
import { normalizeKnown } from "./known.js";
import { normalizeWanted } from "./wanted.js";
import { cleanHost, normalizeSites, oneSite } from "./sites-list.js";
import { vaultNow, sickVault } from "./moved.js";
import { CHECKS, askRuns, isView } from "./runs.js";

const HOUR = 3600;
const DAY = 86400;
const num = (value) => Math.max(0, Math.round(Number(value) || 0));
const fmt = (n) => num(n).toLocaleString("en-US");
const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

// Numbers of the pages, and how few of them can go to nothing without being wrong.
const LEVELS = { campaigns: ["Campaigns", 3], known: ["Known bots", 3], wanted: ["Most wanted", 3] };
// late: seconds a run may come late. quiet: how many different addresses should have come to
// a site since its last one, going by the week before, for that to be odd. One address that
// asks for a lot says nothing about the days after it. accept: days after which a lower number is
// simply what it is now.
// note: how long a text is kept.
export const HEALTH = { late: 900, quiet: 30, accept: 3, note: 200 };

// ---- looking ----------------------------------------------------------------

// The rows of the table, by name: { name, began, ended, good, bad, state, note, error }.
export async function readRuns(env) {
  if (!env.LABYRINTH_DB) return null;
  // What is worked out for all accounts together stops when the last one is withdrawn.
  const many = (env.LABYRINTH_ACCOUNTS || []).some((a) => !a.gone);
  return new Map((await askRuns(env, "SELECT * FROM runs")).filter((r) => Object.hasOwn(CHECKS, r.name) && (many || !/, all accounts$/.test(r.name))).map((r) => [r.name, r]));
}

// How one is doing now: "good", "off", "new", "once" (failed, and may be fine the next
// time), "bad" or "late" (it should have run and did not).
export function stateOf(name, run, now) {
  if (!run) return "new";
  const [, , every, calm] = CHECKS[name];
  if (run.state === "off" && now - run.began <= every * HOUR + HEALTH.late + HOUR) return "off";
  if (now - run.began > (every + 1) * HOUR + HEALTH.late) return "late";
  // Still at it, or cut off: the next run tells.
  const fails = run.bad + (run.ended < run.began && now - run.began > HEALTH.late ? 1 : 0);
  if (!fails) return run.good ? "good" : "new";
  return fails >= 2 || (every > 1 && !calm) ? "bad" : "once";
}

// ago, for a message that is read later: no time of day, as whose would it be.
const lasted = (seconds) => (seconds < 1.5 * HOUR ? "an hour" : seconds < 2 * DAY ? `${Math.round(seconds / HOUR)} hours` : `${Math.round(seconds / DAY)} days`);

// What was wrong with the runs: [{ id, title, about, since }].
export function sickRuns(runs, now) {
  const all = Object.keys(CHECKS).filter((name) => runs.has(name));
  const late = all.filter((name) => stateOf(name, runs.get(name), now) === "late");
  // All of them at once is one thing: nothing is started any more.
  if (late.length && late.length === all.filter((name) => !isView(name)).length) return [{ id: "all", title: "Nothing runs any more", about: "Cloudflare no longer starts what Labyrinth does by itself. Look at the Worker's Cron Triggers.", since: Math.max(...all.map((name) => runs.get(name).began)) }];
  // The experiments run inside the maze's own piece. Stopped together, it was them that took too long.
  const cut = (name) => runs.has(name) && runs.get(name).ended < runs.get(name).began;
  const inside = cut("maze") && cut("experiments") && Math.abs(runs.get("maze").began - runs.get("experiments").began) < HEALTH.late;
  return all.filter((name) => !(inside && name === "maze")).flatMap((name) => {
    const run = runs.get(name);
    const state = stateOf(name, run, now);
    if (state === "late") return [{ id: `run:${name}`, title: `${CHECKS[name][0]} did not run`, about: "", since: run.began }];
    if (state !== "bad") return [];
    return [{ id: `run:${name}`, title: / are gone\. /.test(run.error) ? `${CHECKS[name][0]} is nearly used up` : `${CHECKS[name][0]} ${isView(name) ? "is broken" : "fails"}`, about: run.ended < run.began ? "It was stopped partway" : run.error, since: run.good || run.began }];
  });
}

// levels: { name: [now, what it was while all was well, since when it is low] }.
export function moved(before, found, now) {
  const out = {};
  for (const [name, value] of Object.entries(found)) {
    const had = Array.isArray(before[name]) ? before[name].map(num) : [value, value, 0];
    const fell = (value === 0 && had[1] >= LEVELS[name][1]) || (had[1] >= 10 && value < had[1] / 3);
    out[name] = fell && !(had[2] && now - had[2] > HEALTH.accept * DAY) ? [value, had[1], had[2] || now] : [value, value, 0];
  }
  return out;
}

export function normalizeHealth(doc) {
  const had = doc && typeof doc === "object" ? doc : {};
  const text = (v, most) => String(v || "").slice(0, most);
  return {
    v: 1,
    at: num(had.at),
    levels: Object.fromEntries(Object.entries(had.levels && typeof had.levels === "object" ? had.levels : {}).filter(([name, l]) => Object.hasOwn(LEVELS, name) && Array.isArray(l)).map(([name, l]) => [name, [num(l[0]), num(l[1]), num(l[2])]])),
    sites: (Array.isArray(had.sites) ? had.sites : []).map((s) => ({ host: cleanHost(s && s.host), day: num(s && s.day), week: num(s && s.week) })).filter((s) => s.host).slice(0, 40),
    open: (Array.isArray(had.open) ? had.open : []).filter((p) => p && p.id && p.title).map((p) => ({ id: text(p.id, 120), title: text(p.title, 160), about: text(p.about, HEALTH.note), since: num(p.since) })).slice(0, 40),
  };
}

// What the numbers say: { levels, sites, sick }.
function lookAt({ gangs, known, wanted, rows, gone, before }, now) {
  const campaigns = normalizeGangs(gangs).gangs;
  const found = { ...(gangs ? { campaigns: campaigns.length } : {}), ...(known ? { known: normalizeKnown(known).bots.length } : {}), ...(wanted ? { wanted: normalizeWanted(wanted).list.length } : {}) };
  const levels = moved(before.levels, found, now);
  const sick = Object.entries(levels).filter(([, l]) => l[2]).map(([name, [is, was, since]]) => ({ id: `level:${name}`, title: `${LEVELS[name][0]} fell from ${fmt(was)} to ${fmt(is)}`, about: "Nothing said that it failed, so look at the page itself.", since }));
  // Here within the window it is counted over, so it cannot have done nothing.
  const empty = campaigns.filter((g) => !g.probes && now - g.last < 13 * DAY);
  if (empty.length) sick.push({ id: "empty", title: `${times(empty.length, "campaign shows", "campaigns show")} 0 probes`, about: "Each was here in the last two weeks, so its count is wrong.", since: (before.open.find((p) => p.id === "empty") || { since: now }).since });
  const by = new Map();
  for (const r of rows || []) {
    const host = oneSite(cleanHost(r.site));
    if (!host || gone.includes(host)) continue;
    const s = by.get(host) || { host, day: 0, week: 0, who: 0, last: 0 };
    by.set(host, { host, day: s.day + num(r.day), week: s.week + num(r.week), who: s.who + num(r.who), last: Math.max(s.last, num(r.last)) });
  }
  const sites = [...by.values()].sort((a, b) => b.day - a.day || b.week - a.week).slice(0, 40);
  for (const s of sites) {
    // `who` came in what is left of eight days without the silent ones.
    const silent = (now - s.last) / DAY;
    if (s.day || silent < 1 || silent >= 8 || (s.who / (8 - silent)) * silent < HEALTH.quiet) continue;
    sick.push({ id: `site:${s.host}`, title: `Nothing was trapped on ${s.host} for ${times(Math.floor(silent), "day", "days")}`, about: `${times(s.who, "address", "different addresses")} came in the days before. Look whether its route in Cloudflare is still there.`, since: (before.open.find((p) => p.id === `site:${s.host}`) || { since: now }).since });
  }
  return { levels, sites: rows ? sites : before.sites, sick };
}

// Once an hour, before the alerts go out. Written down only when it changed, or once a day.
// Without the sites that another account traps for by now: here they are quiet for a good reason.
const withoutMoved = (env, rows, listed) => rows && rows.filter((r) => !((env && env.LABYRINTH_ACCOUNTS) || []).some((a) => !a.gone && belongsTo(String(r.site), a.sites) && !(listed.includes(String(r.site)) && !a.sites.includes(String(r.site)))));

export async function noteHealth(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !env.LABYRINTH_DB) return "no database, skipped";
  const at = Math.floor(now / 1000);
  const [stored, gangs, known, wanted, sitesDoc, runs, rows, vault] = await Promise.all([
    ...[KEYS.health, KEYS.gangs, KEYS.known, KEYS.wanted, KEYS.sites].map((key) => readDoc(env, key)),
    readRuns(env),
    canQuery(env) ? sql(env, `SELECT blob9 AS site, sum(if(toUnixTimestamp(timestamp) > ${at - DAY}, 1, 0) * _sample_interval) AS day, sum(if(toUnixTimestamp(timestamp) > ${at - DAY}, 0, 1) * _sample_interval) AS week, count(DISTINCT index1) AS who, max(toUnixTimestamp(timestamp)) AS last FROM ${datasetOf(env)} WHERE toUnixTimestamp(timestamp) > ${at - 8 * DAY}${withoutIgnored(env)} GROUP BY site ORDER BY week DESC LIMIT 200`).catch(() => null) : null,
    vaultNow(env, at).catch(() => null),
  ]);
  const shape = (doc) => JSON.stringify([doc.open.map((p) => p.id), doc.levels, doc.sites.map((s) => s.host)]);
  const before = normalizeHealth(stored), was = shape(before);
  // What moved to another account runs out here in the weeks after, and that is no fault.
  if ((env.LABYRINTH_ACCOUNTS || []).some((a) => !a.gone && at - a.added < 35 * DAY)) before.levels = {};
  const { levels, sites, sick } = lookAt({ gangs, known, wanted, rows: withoutMoved(env, rows, normalizeSites(sitesDoc).sites.map((s) => s.host)), gone: normalizeSites(sitesDoc).gone, before }, at);
  const open = [...sickRuns(runs, at), ...sickVault(vault), ...sick];
  const next = normalizeHealth({ at, levels, sites, open });
  if (!stored || was !== shape(next) || at - before.at >= DAY / 4) await writeDoc(env, KEYS.health, next);
  return open.length ? `${open.length} wrong: ${open.map((p) => p.title).join(", ")}` : `all well, ${runs.size} looked at`;
}

// For the alerts: those that are open and were not told, and those that were told and
// are over. told: the ids. Returns { messages, told }. No error text goes out, as it may
// hold anything.
export function tellHealth(doc, told, now) {
  const { open } = normalizeHealth(doc);
  const fresh = open.filter((p) => !told.includes(p.id));
  const left = told.filter((id) => open.some((p) => p.id === id));
  const list = (all) => (all.length > 3 ? `${all.slice(0, 3).join(". ")}. And ${all.length - 3} more` : all.join(". "));
  const messages = [];
  if (fresh.length) messages.push({ title: "Labyrinth: something stopped working", message: `${list(fresh.map((p) => (now - p.since > HOUR ? `${p.title}, for ${lasted(now - p.since)}` : p.title)))}. See Health in the Settings.`, tags: ["warning"], priority: 4 });
  if (!open.length && told.length) messages.push({ title: "Labyrinth: all works again", message: "Whatever stopped working is running again.", tags: ["white_check_mark"], priority: 3 });
  return { messages, told: [...left, ...fresh.map((p) => p.id)] };
}
