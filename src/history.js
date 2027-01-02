// The History page: everything since the first day that was saved, from the
// daily sums keep.js puts in D1. The Activity page shows the probes
// themselves, for as long as Analytics Engine has them.
import { kindLabel } from "./classify.js";
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { readDoc, readShown, KEYS, sql, canQuery, withoutIgnored, datasetOf } from "./store.js";
import { OTHER_TABLES } from "./keep.js";
import { normalizeGangs, gangName } from "./gangs.js";
import { accountNav } from "./accounts.js";
import { normalizeDecisions } from "./decide.js";
import { siteNames, nameOf, oneSite } from "./sites-list.js";
import { dayOf, bigTile, bars, table, timeline, card, note, cell, longCell, numCell, fmt, duration, trapName, REPORT_CSS, REPORT_JS } from "./report.js";

const DAY = 86400;
const top = (column, value = "probes") => `SELECT ${column} AS k, sum(${value}) AS n FROM groups GROUP BY k ORDER BY n DESC LIMIT 12`;
const QUERIES = [
  "SELECT count(DISTINCT day) AS days, min(day) AS first, sum(probes) AS probes, sum(ms) AS ms, sum(stayed) AS stayed FROM days",
  "SELECT day, sum(probes) AS n, sum(ms) AS ms, sum(stayed) AS stayed FROM days GROUP BY day ORDER BY day DESC LIMIT 1100",
  // A domain and its www address are one site (sites-list.js).
  "SELECT CASE WHEN site LIKE 'www.%.%' THEN substr(site, 5) ELSE site END AS k, sum(probes) AS n FROM days GROUP BY k ORDER BY n DESC LIMIT 60",
  top("bot"),
  top("provider"),
  top("country"),
  top("decoy", "ms"),
  "SELECT path, sum(probes) AS n, count(DISTINCT day) AS days, max(day) AS last FROM paths GROUP BY path ORDER BY n DESC LIMIT 200",
  "SELECT path, sum(requests) AS n, count(DISTINCT day) AS days, max(day) AS last FROM missed GROUP BY path ORDER BY n DESC LIMIT 200",
];

// The last seven saved days next to the seven before them, by kind of bot and
// by path. The two dates come from this code, and are bound.
const WEEKLY = [
  "SELECT bot AS k, sum(CASE WHEN day > ?1 THEN probes ELSE 0 END) AS n, sum(CASE WHEN day <= ?1 AND day > ?2 THEN probes ELSE 0 END) AS before, sum(CASE WHEN day <= ?1 THEN probes ELSE 0 END) AS ever FROM groups WHERE bot != '(other)' GROUP BY bot ORDER BY n DESC LIMIT 300",
  "SELECT path AS k, sum(probes) AS n, max(ips) AS ips FROM paths GROUP BY path HAVING min(day) > ?1 AND max(ips) >= 3 ORDER BY n DESC LIMIT 5",
];

// Where the days come from: this account's, those of another one, or all together. The
// number of an account is a number, and comes from the list of them.
export function sourceOf(env) {
  const which = env.LABYRINTH_ACCOUNT;
  const ids = (env.LABYRINTH_ACCOUNTS || []).filter((a) => (which === "all" ? !a.gone : String(a.id) === String(which))).map((a) => Math.floor(Number(a.id)));
  if (!which || which === "home" || (which === "all" && !ids.length)) return (text) => text;
  const columns = { days: "day, site, probes, ms, stayed", groups: "day, bot, decoy, provider, country, probes, ms", paths: "day, path, probes, ips", missed: "day, path, requests" };
  return (text) =>
    text.replace(/FROM (days|groups|paths|missed)\b/g, (_, table) => {
      const others = `SELECT ${columns[table]} FROM others_${table} WHERE account IN (${ids.join(", ") || "-1"})`;
      return `FROM (${which === "all" ? `SELECT ${columns[table]} FROM ${table} UNION ALL ` : ""}${others})`;
    });
}

const stamp = (day) => Date.parse(`${day}T00:00:00Z`) / 1000;

export async function history(request, env, { session, base }) {
  const head = heading(session, base, "history") + accountNav(env, `${base}/history`);
  const source = sourceOf(env);
  const show = (inner) => {
    const nonce = freshNonce();
    return htmlResponse(page("Labyrinth: history", head + inner, { app: base, css: REPORT_CSS, script: REPORT_JS, nonce }), 200, [secure(nonce)]);
  };
  if (!env.LABYRINTH_DB) {
    return show(`<section class="card"><h2>Not set up</h2><p>Bind a D1 database as <code>LABYRINTH_DB</code> and the daily totals are kept for good. Without it, probes can be looked back on for about three months.</p></section>`);
  }
  let results;
  try {
    const read = async () => (await env.LABYRINTH_DB.batch(QUERIES.map((q) => env.LABYRINTH_DB.prepare(source(q))))).map((r) => r.results || []);
    results = await read().catch(async (err) => {
      // The first hours after an account was connected.
      if (!/no such table: others_/i.test(String(err && err.message))) throw err;
      await env.LABYRINTH_DB.batch(OTHER_TABLES.map((text) => env.LABYRINTH_DB.prepare(text)));
      return read();
    });
  } catch (err) {
    console.log("labyrinth", "could not read the history:", String(err && err.message));
    results = null;
  }
  if (!results || !results[0].length || !Number(results[0][0].days)) {
    return show(`<section class="card"><h2>Nothing saved yet</h2><p>Each day is added up once it is over, one day an hour, oldest first. The first totals appear here after the next hourly run.</p></section>`);
  }
  const newest = stamp(results[1][0].day);
  const ago = (days) => new Date((newest - days * DAY) * 1000).toISOString().slice(0, 10);
  let week = null;
  try {
    const db = env.LABYRINTH_DB;
    week = (await db.batch([db.prepare(source(WEEKLY[0])).bind(ago(7), ago(14)), db.prepare(source(WEEKLY[1])).bind(ago(7))])).map((r) => r.results || []);
  } catch (err) {
    console.log("labyrinth", "could not compare the weeks:", String(err && err.message));
  }
  const [sites, best] = await Promise.all([readDoc(env, KEYS.sites), highlights(env)]);
  return show(draw(results, week, siteNames(sites), best));
}

// The best of the last seven days, read from the probes themselves. Without
// it the page is only shorter.
async function highlights(env, now = Math.floor(Date.now() / 1000)) {
  if (!canQuery(env)) return [];
  const from = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '7' DAY${withoutIgnored(env)}`;
  try {
    const [longest, lures, sent, gangs, decisions] = await Promise.all([
      sql(env, `SELECT blob2 AS decoy, blob1 AS path, blob10 AS bot, double2 AS ms ${from} ORDER BY ms DESC LIMIT 1`),
      sql(env, `SELECT index1 AS ip, double6 AS lure, double7 AS flags, double8 AS hop ${from} AND double6 > 0 GROUP BY ip, lure, flags, hop LIMIT 1000`),
      sql(env, `SELECT blob2 AS decoy, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms ${from} AND blob20 != '' GROUP BY decoy ORDER BY ms DESC LIMIT 10`),
      readShown(env, KEYS.gangs),
      readDoc(env, KEYS.decisions),
    ]);
    // Of one other account, only the campaigns that were there.
    const one = Number(env.LABYRINTH_ACCOUNT);
    const there = one ? { ...gangs, gangs: normalizeGangs(gangs).gangs.filter((g) => (g.in || []).includes(one)) } : gangs;
    return bestOf({ longest, lures, sent, gangs: there, decisions, since: now - 7 * DAY });
  } catch (err) {
    console.log("labyrinth", "could not read the week's highlights:", String(err && err.message));
    return [];
  }
}

// Numbers and names only, no addresses.
export function bestOf({ longest = [], lures = [], sent = [], gangs = null, decisions = null, since = 0 }) {
  const lines = [];
  const bold = (v) => `<b>${cell(v).html}</b>`;
  const some = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
  const flag = (r, bit) => (Number(r.flags) & bit) > 0;
  const addresses = (list) => new Set(list.map((r) => String(r.ip))).size;
  const [top] = longest;
  if (top && Number(top.ms) > 0) lines.push(`Longest single stay: ${bold(duration(top.ms))}, ${cell(kindLabel(top.bot) || "an unknown bot").html} on <code>${cell(top.path).html}</code>.`);
  const passwords = lures.filter((r) => Number(r.lure) === 20);
  const used = addresses(passwords);
  if (used) {
    const others = addresses(passwords.filter((r) => !flag(r, 1)));
    lines.push(`${bold(some(used, "address", "addresses"))} used a marked password${others ? `, ${fmt(others)} of them one that was shown to somebody else` : ""}.`);
  }
  const deepest = Math.max(0, ...passwords.map((r) => Number(r.hop) || 0));
  if (deepest) lines.push(`The fake vault was opened ${some(deepest, "time", "times")} in a row, each time for another password that leads nowhere.`);
  const readers = addresses(lures.filter((r) => flag(r, 2)));
  if (readers) lines.push(`${some(readers, "address", "addresses")} followed a written hint, as only an AI or a person would.`);
  const people = addresses(lures.filter((r) => flag(r, 8)));
  if (people) lines.push(`${bold(some(people, "person", "people"))} probably came to look, in an ordinary browser.`);
  const busy = sent.filter((r) => Number(r.ms) > 0);
  if (busy.length) lines.push(`The fake servers and the breaking download held bots for ${bold(duration(busy.reduce((sum, r) => sum + Number(r.ms), 0)))}.`);
  const fresh = normalizeGangs(gangs).gangs.filter((g) => g.first >= since);
  if (fresh.length) lines.push(`${some(fresh.length, "new campaign", "new campaigns")}: ${fresh.slice(0, 5).map((g) => bold(gangName(g))).join(", ")}${fresh.length > 5 ? " and more" : ""}.`);
  const bait = normalizeDecisions(decisions).bait.filter((b) => b.at / 1000 >= since);
  if (bait.length) lines.push(`Learned by itself: ${some(bait.length, "new address", "new addresses")} to trap.`);
  return lines;
}

// What a week was like, in a few lines worked out from the numbers. Something
// is only called new or changed when there is enough on both sides to say so.
const ENOUGH = 20;
// The other names of a made-up company count as its one site.
function asSites(rows) {
  const sums = new Map();
  for (const r of rows) sums.set(oneSite(String(r.k)), (sums.get(oneSite(String(r.k))) || 0) + Number(r.n));
  return [...sums].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n).slice(0, 12);
}
export function recap(days, week) {
  if (!days.length) return [];
  const newest = stamp(days[0].day);
  const within = (from, to) => days.filter((d) => stamp(d.day) <= newest - from * DAY && stamp(d.day) > newest - to * DAY);
  const add = (list, field) => list.reduce((sum, d) => sum + Number(d[field]), 0);
  const now = within(0, 7);
  const before = within(7, 14);
  const probes = add(now, "n");
  const lines = [`${fmt(probes)} ${probes === 1 ? "probe" : "probes"} and ${duration(add(now, "ms"))} of bot time wasted in the seven days to ${dayOf(stamp(days[0].day))}.`];
  // Two whole weeks are needed before one can be held against the other.
  if (before.length < 7) return [...lines, "Comparisons with the week before start once two full weeks are saved."];
  const was = add(before, "n");
  if (was) {
    const change = Math.round((probes / was - 1) * 100);
    lines.push(change === 0 ? "As busy as the week before." : `${Math.abs(change)}% ${change > 0 ? "more" : "fewer"} probes than the week before.`);
  }
  if (!week) return lines;
  const [bots, paths] = week;
  const name = (r) => `<b>${cell(r.k).html}</b>`;
  const n = (r, field = "n") => Number(r[field]);
  const say = (list, text) => list.slice(0, 3).forEach((r) => lines.push(text(r)));
  say(bots.filter((r) => n(r) >= ENOUGH && !n(r, "ever")), (r) => `New: ${name(r)}, never seen before this week, ${fmt(n(r))} probes.`);
  say(bots.filter((r) => n(r, "before") >= ENOUGH && n(r) >= 2 * n(r, "before")), (r) => `${name(r)} got busier: ${fmt(n(r))} probes, up from ${fmt(n(r, "before"))}.`);
  say(bots.filter((r) => n(r, "before") >= ENOUGH && n(r) * 4 <= n(r, "before")), (r) => (n(r) ? `${name(r)} went quiet: ${fmt(n(r))} probes, down from ${fmt(n(r, "before"))}.` : `${name(r)} stopped coming, after ${fmt(n(r, "before"))} probes the week before.`));
  if (paths.length) lines.push(`Paths caught for the first time: ${paths.map((r) => `<code>${cell(r.k).html}</code>`).join(", ")}.`);
  return lines;
}

export function draw([[total], days, sites, bots, providers, countries, decoys, paths, missed], week = null, names = new Map(), best = []) {
  const newest = days[0].day;
  const span = Math.round((stamp(newest) - stamp(days[days.length - 1].day)) / DAY);
  // A column a day while they fit, then a column a week.
  const weekly = span > 120;
  const bucket = weekly ? 7 * DAY : DAY;
  const sums = new Map();
  for (const d of days) {
    const t = stamp(d.day) - (stamp(d.day) % bucket);
    sums.set(t, (sums.get(t) || 0) + Number(d.n));
  }
  const labelled = (rows, name = (k) => k || "(none)") => rows.map((r) => ({ label: name(String(r.k)), n: Number(r.n) }));
  const tile = bigTile;
  const pathTable = (id, file, rows, what) =>
    table(
      id,
      file,
      [{ name: "Path", wide: "line m" }, { name: what, num: true, sorted: true }, { name: "Days", num: true }, { name: "Last (UTC)" }],
      rows.map((r) => [longCell(r.path), numCell(r.n), numCell(r.days), { html: dayOf(stamp(r.last)), sort: r.last }]),
      rows.length >= 200 ? "Only the 200 most asked for are listed." : ""
    );
  const probes = Number(total.probes);
  return (
    `<p class="lead">Every day since ${dayOf(stamp(total.first))}, ${esc(String(total.first).slice(0, 4))}, added up. Today is not in it yet; see Activity for that.</p>` +
    `<div class="tiles four">` +
    tile("Bot time wasted", duration(total.ms), `${probes ? Math.round((Number(total.stayed) / probes) * 100) : 0}% stayed to the end.`, " hero") +
    tile("Probes", fmt(probes), "Every trapped request counts as one.") +
    tile("Days", fmt(total.days), "Days saved so far.") +
    tile("A day", fmt(Math.round(probes / Number(total.days))), "Probes on average.") +
    `</div><div class="grid">` +
    card("The last week", `<ul>${recap(days, week).map((line) => `<li>${line}</li>`).join("")}</ul>`, "full") +
    (best.length ? card("Highlights of the last seven days", `<ul>${best.map((line) => `<li>${line}</li>`).join("")}</ul>`, "full") : "") +
    card(`Probes per ${weekly ? "week" : "day"}`, timeline([...sums].map(([t, n]) => ({ t, n })), { days: Math.max(span, 1), bucket, per: weekly ? "week" : "day" }, stamp(newest)), "full") +
    `<div class="grid full pack">` +
    card("Kinds of bot", bars(labelled(bots, (k) => kindLabel(k || "(none)")))) +
    card("Providers", bars(labelled(providers))) +
    card("Countries", bars(labelled(countries))) +
    card("Time wasted by trap", bars(labelled(decoys, trapName), duration)) +
    (sites.length > 1 ? card("Sites", bars(labelled(asSites(sites), (k) => nameOf(names, k)))) : "") +
    "</div>" +
    card(
      "Day by day",
      table(
        "days",
        "history-days",
        [{ name: "Day (UTC)", desc: true, sorted: true }, { name: "Probes", num: true }, { name: "Time wasted", key: "Time wasted (ms)", num: true }, { name: "Stayed to the end", num: true }],
        days.map((d) => [{ html: dayOf(stamp(d.day)), sort: d.day }, numCell(d.n), { html: duration(d.ms), sort: Number(d.ms) }, numCell(d.stayed)])
      ),
      "full"
    ) +
    card("Paths trapped", pathTable("paths", "history-paths", paths, "Probes"), "full") +
    card("Paths that found nothing", pathTable("missed", "history-missed", missed, "Requests"), "full") +
    `</div><div id="tip" hidden></div>`
  );
}
