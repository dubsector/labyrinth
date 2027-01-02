// The activity page of the Labyrinth dashboard: the queries, the graphs and the
// sortable lists. dashboard.js owns the login and the page around it; this
// file only needs a function that runs SQL and returns rows.
//
// It works in two steps, so that the page can be drawn from rows that came
// from somewhere else (tools/preview.mjs draws it from made-up ones):
//   collect()  asks the questions and returns the answers
//   render()   turns answers into the page body, and asks nothing
// report() is the two together.
//
// The page reads top to bottom as: the headline numbers, then the charts,
// then the tables, then the raw data. Every chart shows how much of one
// thing, so every chart is drawn in the one colour (--mark in shell.js) and
// carries its numbers as text beside it or in a table under it.
//
// Everything here except the numbers was chosen by whoever was scanning (paths,
// user agents) or comes from a registry (network names), so every value goes
// through esc() on its way into the page.
import { ARRIVED } from "./store.js";
import { placeName } from "./planted.js";
import { esc, grouped, SEG_CSS } from "./shell.js";
import { aiAttackers, suspectsSql } from "./ai-attackers.js";
import { EXPORT_LIB, TABLE_JS, tableTools } from "./tables.js";
import { providerFor } from "./providers.js";
import { findPicked, pickOf, pickValue, PICK_LIMIT } from "./picked.js";
import { isNewer } from "./update.js";
import { afterFor, shownAs } from "./classify.js";
import { BACK, BREAK_IN, BROWSER, DRESS_SQL, DRIVEN, REACH_SQL, SCRIPT, STEPS, TOOK_SQL, TOOK_WHERE, backOf, namesFor, seenSql, stepOf, verdictFor } from "./aims.js";
import { oneSite, nameOf, placeOf, isName, addressesOf } from "./sites-list.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
// Analytics Engine keeps three months, so 90 days is everything there is.
export const RANGES = {
  "24h": { label: "24 hours", days: 1, bucket: HOUR, per: "hour" },
  "7d": { label: "7 days", days: 7, bucket: 6 * HOUR, per: "6 hours" },
  "30d": { label: "30 days", days: 30, bucket: DAY, per: "day" },
  "90d": { label: "90 days", days: 90, bucket: DAY, per: "day" },
};
const DEFAULT_RANGE = "7d";
const RECENT_LIMIT = 300;
const SOURCE_LIMIT = 100;
// Rows fetched for a breakdown that is worked out here rather than in SQL.
const FOLD_LIMIT = 500;
// Rows for one address and one thing it did, of which there are more.
const EACH_LIMIT = 3000;

// What each decoy is, by the kind the trap gives it.
export const TRAPS = {
  env: "Fake secrets file",
  git: "Fake git repo",
  json: "Fake JSON credentials",
  index: "Fake folder maze",
  sql: "Fake database dump",
  yml: "Fake settings file",
  toml: "Fake settings file",
  settings: "Fake settings file",
  api: "Fake server",
  stream: "Fake tool server",
  call: "Fake tool server call",
  model: "Fake AI model",
  login: "Fake login",
  locked: "Zip that never opens",
  company: "Fake company",
  rest: "Fake company API",
  trail: "Fake developer notes",
  part: "Part of a fake page",
  front: "Fake front page",
  mail: "Fake mail server",
  registry: "Fake image registry",
  health: "Fake settings page",
  folder: "Fake folder index file",
  store: "Fake backups",
  builds: "Fake build server",
  queue: "Fake waiting line",
  map: "Fake source map",
  ask: "Fake approval",
  old: "Fake forgotten server",
  shell: "Fake command line",
  cloud: "Fake cloud storage",
  vite: "Fake development server",
  circle: "Circle of keys",
  renew: "Key that runs out",
  import: "Fake import box",
  assist: "Fake support assistant",
  onward: "Redirect to another trap",
  blog: "Fake old blog",
  graphql: "Fake GraphQL server",
  exploit: "Break-in attempt, held",
  php: "Fake PHP config",
  note: "Fake note",
  html: "Fake WordPress page",
  key: "Emptied key or password file",
  gz: "Fake gzip archive",
  tar: "Fake archive (tar, rar, 7z)",
  big: "Download that breaks",
  zip: "Fake zip archive",
};
export const trapName = (kind) => (Object.hasOwn(TRAPS, kind) ? TRAPS[kind] : kind || "(none)");

const text = (v) => (v == null ? "" : String(v));
export const fmt = grouped;
// Milliseconds as "3h 12m", "4m 10s" or "6.8s".
export function duration(ms) {
  const s = Number(ms) / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${Math.floor(s % 60)}s`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}
// A time that is none (a damaged document) must not cost the whole page.
const utc = (t) => (Math.abs(t) < 8e12 ? new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") : "?");
// A whole day is one of UTC everywhere, so it is never switched: "Dec 18".
export const dayOf = (t) => (Math.abs(t) < 8e12 ? new Date(t * 1000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : "?");
// Shown in UTC, then switched to the reader's own time zone by the script.
export const when = (t, style) => `<time data-t="${Number(t)}"${style ? ` data-style="${style}"` : ""}>${utc(t)}</time>`;

// A site name that is safe to put in a query and in a link: a plain host name.
const SITE = /^[a-z0-9][a-z0-9.-]{0,99}$/;

// blob9 is the site the probe hit. Rows from before sites were recorded have none.
const hereOf = (site) => (site ? ` AND blob9 IN (${addressesOf(site).map((host) => `'${host}'`).join(", ")})` : "");
const fromOf = (dataset, range, site, except) => `FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${range.days}' DAY${except}${hereOf(site)}`;

// except is a ready-made piece of WHERE clause from the caller (the owner's
// own addresses to leave out), or nothing.
function queries(dataset, range, site, except, only = null, busiest = FOLD_LIMIT, now = 0, time = ARRIVED, who = {}) {
  const these = only ? ` AND index1 IN (${only.map((ip) => `'${ip}'`).join(", ")})` : "";
  const recent = fromOf(dataset, range, "", except + these);
  const here = hereOf(site);
  const from = recent + here;
  // As long a time once more, before it.
  const twice = `FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${range.days * 2}' DAY`;
  const earlier = `${twice} AND timestamp <= NOW() - INTERVAL '${range.days}' DAY${except}${here}`;
  const since = now - range.days * DAY;
  // Analytics Engine samples under load; _sample_interval is how many real
  // probes a stored row stands for. double2 is how long the scanner was held, in
  // ms (0 on rows stored before that was measured); double3 is 1 if it stayed
  // for the whole decoy.
  const n = "SUM(_sample_interval) AS n";
  const ms = "SUM(double2 * _sample_interval) AS ms";
  return {
    totals:
      `SELECT ${n}, ${ms}, count(DISTINCT index1) AS ips, SUM(double3 * _sample_interval) AS stayed, ` +
      `sumIf(_sample_interval, double2 > 0) AS timed ${from} LIMIT 1`,
    // What the numbers on top are held against, and what each address lost, then and now.
    was: `SELECT blob5 AS asn, blob6 AS org, blob7 AS country, ${n}, ${ms}, count(DISTINCT index1) AS ips, min(${time}) AS began ${earlier} GROUP BY asn, org, country ORDER BY n DESC LIMIT 2000`,
    each:
      `SELECT index1 AS ip, sum(if(${time} > ${since}, double2, double2 * 0) * _sample_interval) AS held, ` +
      `sum(if(${time} > ${since}, double2 * 0, double2) * _sample_interval) AS before ${twice}${except}${here} AND double2 > 0 GROUP BY ip LIMIT ${EACH_LIMIT}`,
    // The versions of the maze that these probes met, and since when.
    versions: `SELECT blob16 AS v, min(${time}) AS t ${from} GROUP BY v ORDER BY t LIMIT 300`,
    // Probes stored before the network was recorded, by address (see backfill()).
    blank: `SELECT index1 AS ip, ${n}, ${ms} ${from} AND blob5 = '' GROUP BY ip ORDER BY n DESC LIMIT ${FOLD_LIMIT}`,
    sites: `SELECT blob9 AS k, ${n} ${recent} GROUP BY k ORDER BY n DESC LIMIT 30`,
    time: `SELECT intDiv(toUInt32(${time === ARRIVED ? "timestamp" : time}), ${range.bucket}) * ${range.bucket} AS t, ${n}, ${ms} ${from}${time === ARRIVED ? "" : ` AND ${time} > ${now - range.days * DAY}`} GROUP BY t ORDER BY t LIMIT 1000`,
    networks: `SELECT blob5 AS asn, blob6 AS org, ${n}, ${ms} ${from} GROUP BY asn, org ORDER BY n DESC LIMIT ${FOLD_LIMIT}`,
    countries: `SELECT blob7 AS k, ${n} ${from} GROUP BY k ORDER BY n DESC LIMIT 300`,
    paths: `SELECT blob1 AS k, blob2 AS kind, ${n} ${from} GROUP BY k, kind ORDER BY n DESC LIMIT ${FOLD_LIMIT}`,
    traps: `SELECT blob2 AS k, ${ms} ${from} GROUP BY k ORDER BY ms DESC LIMIT 12`,
    clients:
      `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob12 AS sig, blob13 AS stack, ${DRESS_SQL}, ${n} ${from} ` +
      `GROUP BY ip, tool, ua, sig, stack ORDER BY n DESC LIMIT ${EACH_LIMIT}`,
    // Whoever could be an AI that attacks (ai-attackers.js).
    ais: suspectsSql({ from, time, signs: who.signs, verdicts: who.verdicts }),
    // What each of those that only claim to be a browser asked for, and how far
    // every address got (aims.js).
    asks: `SELECT index1 AS ip, blob1 AS path, blob2 AS kind, ${n} ${from} AND blob3 = '' AND blob10 = '${BROWSER}' GROUP BY ip, path, kind ORDER BY n DESC LIMIT ${EACH_LIMIT}`,
    reach: `SELECT index1 AS ip, ${REACH_SQL} ${from} GROUP BY ip LIMIT ${EACH_LIMIT}`,
    took: `SELECT index1 AS ip, ${TOOK_SQL} ${from} AND ${TOOK_WHERE} GROUP BY ip LIMIT ${EACH_LIMIT}`,
    // When each address was here last, before this time and in it. Whoever was here most
    // recently comes first, so those of this time are never the ones left out for others.
    seen: `SELECT index1 AS ip, ${seenSql(since)} FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '90' DAY${except}${here} GROUP BY ip ORDER BY last DESC LIMIT ${EACH_LIMIT}`,
    // One row per IP, as long as the IP stays on one network.
    sources:
      `SELECT index1 AS ip, blob5 AS asn, blob6 AS org, blob7 AS country, ${n}, ${ms}, count(DISTINCT blob1) AS paths, ` +
      `min(${time}) AS first, max(${time}) AS last ` +
      `${from} GROUP BY ip, asn, org, country ORDER BY n DESC LIMIT ${busiest}`,
    // Lures (lures.js): how many addresses were shown a note, and who came
    // back through a lure. double6 is the lure, double7 says how (record.js).
    noted: `SELECT count(DISTINCT index1) AS ips ${from} AND blob18 != '' LIMIT 1`,
    followed:
      `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob12 AS sig, blob13 AS stack, blob5 AS asn, blob6 AS org, double6 AS lure, double7 AS flags, blob19 AS token, ${n}, ` +
      `max(${time}) AS last ${from} AND double6 > 0 GROUP BY ip, tool, ua, sig, stack, asn, org, lure, flags, token ORDER BY last DESC LIMIT 100`,
    // Which planted keys came back, by where they had been lying (planted.js).
    keys: `SELECT double14 AS place, count(DISTINCT index1) AS ips ${from} AND double14 > 0 GROUP BY place ORDER BY ips DESC LIMIT 20`,
    // Who each note was first shown to, to tell where one that was handed on
    // came from. A note's token is the same for a whole network and week.
    issued:
      `SELECT blob18 AS issued, blob5 AS asn, blob6 AS org, min(${time}) AS first ${from} AND blob18 != '' ` +
      `GROUP BY issued, asn, org ORDER BY first DESC LIMIT ${FOLD_LIMIT}`,
    recent:
      `SELECT ${time} AS t, index1 AS ip, blob1 AS path, blob2 AS kind, blob3 AS tool, ` +
      `blob4 AS ua, blob5 AS asn, blob6 AS org, blob7 AS country, blob8 AS city, double2 AS ms, ` +
      `blob9 AS site, blob11 AS pace, blob12 AS sig, blob13 AS stack, double4 AS planned ` +
      `${from} ORDER BY t DESC LIMIT ${RECENT_LIMIT}`,
  };
}

// ---- pieces --------------------------------------------------------------

const empty = `<p class="empty">No activity yet.</p>`;
export const card = (title, inner, cls = "") => `<section class="card${cls ? ` ${cls}` : ""}"><h2>${title}</h2>${inner}</section>`;

// A failed query or an unexpected row breaks its own card, not the whole page.
function guarded(result, draw) {
  if (result.error) return `<p class="empty">Query failed: ${esc(result.error)}</p>`;
  try {
    return draw(result.rows);
  } catch (err) {
    return `<p class="empty">Could not show this: ${esc(err.message)}</p>`;
  }
}

// `most`: what a full bar stands for, where that is not the largest of these.
export function bars(rows, show = fmt, most = 0) {
  if (!rows.length) return "";
  const max = Math.max(most, ...rows.map((r) => r.n)) || 1;
  const lines = rows
    .map(
      (r) =>
        `<div class="row"><span class="lbl${String(r.label)[0] === "/" ? " m" : ""}" title="${esc(r.about || r.label)}">${r.href ? `<a href="${r.href}">${esc(r.label)}</a>` : esc(r.label)}</span>` +
        `<span class="bar"><span style="width:${Math.max(1, (r.n / max) * 100).toFixed(1)}%"></span></span>` +
        `<span class="n">${show(r.n)}</span></div>`
    )
    .join("");
  return `<div class="rows">${lines}</div>`;
}
// Add rows up under a label worked out here, biggest first.
function fold(rows, labelOf, value = (r) => r.n) {
  const totals = new Map();
  for (const r of rows) {
    const label = labelOf(r);
    totals.set(label, (totals.get(label) || 0) + Number(value(r)));
  }
  return [...totals].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
}
export const note = (html) => `<p class="note">${html}</p>`;
// One number with a word about it, for the row on top of a page.
export const bigTile = (title, value, text, cls = "") => `<section class="card tile${cls}"><h2>${title}</h2><div class="big">${value}</div>${note(text)}</section>`;
const topRows = (rows) => rows.map((r) => ({ label: text(r.k) || "(none)", n: Number(r.n) }));

// The next round number up, so the axis tops out somewhere readable.
function niceMax(n) {
  if (n <= 4) return 4;
  const mag = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 4, 5, 10].map((m) => m * mag).find((m) => m >= n);
}

// The same for a time in ms, and how it is written there: "30m" or "12h".
const MIN = 60000;
const niceTime = (ms) => [1, 2, 4, 10, 20, 30, 60, 120, 240, 480, 720, 1440, 2880, 5760, 14400, 28800, 57600].map((m) => m * MIN).find((m) => m >= ms) || Math.ceil(ms / (14400 * MIN)) * 14400 * MIN;
const span = (ms) => (ms < MIN ? `${ms / 1000}s` : ms < 60 * MIN ? `${ms / MIN}m` : `${ms / MIN / 60}h`);

// One column per bucket, including the quiet ones: a gap in the scanning is
// something to see, not something to skip.
const PROBES = { id: "timeline", file: "probes", name: "Probes", most: (n) => `<b>${fmt(n)}</b> ${n === 1 ? "probe" : "probes"}`, max: niceMax, tick: fmt, cell: (n) => numCell(n) };
const WASTED = { id: "wasted", file: "time-wasted", name: "Time wasted", key: "Time wasted (ms)", most: (n) => `<b>${duration(n)}</b> wasted`, max: niceTime, tick: span, cell: (n) => ({ html: duration(n), sort: n }), say: duration };
// marks: a word for each column that has one, by when the column starts.
export function timeline(rows, range, now, what = PROBES, marks = new Map()) {
  const counts = new Map();
  for (const r of rows) counts.set(Number(r.t) - (Number(r.t) % range.bucket), (counts.get(Number(r.t) - (Number(r.t) % range.bucket)) || 0) + Number(what === WASTED ? r.ms : r.n));
  const floor = (t) => t - (t % range.bucket);
  const points = [];
  for (let t = floor(now - range.days * DAY); t <= floor(now); t += range.bucket) points.push({ t, n: counts.get(t) || 0 });
  if (!points.some((p) => p.n)) return empty;
  const max = what.max(Math.max(...points.map((p) => p.n)));
  const style = range.bucket < DAY ? "hour" : "day";
  const label = (t) => (style === "day" ? dayOf(t) : when(t, style));
  // Under the axis there is only room for the day and the hour.
  const tick = (t) => (style === "day" ? dayOf(t) : when(t, "tick"));
  const middle = points.length >> 1;
  // The one column worth a label of its own is the tallest.
  const peak = points.reduce((best, p) => (p.n > best.n ? p : best));
  return (
    `<p class="peak">Busiest ${range.per}: ${what.most(peak.n)}, from ${label(peak.t)}${style === "day" ? " UTC" : ""}</p>` +
    `<div class="plot"><div class="ticks"><span>${what.tick(max)}</span><span>${what.tick(max / 2)}</span><span>0</span></div>` +
    `<div class="cols" role="img" aria-label="${what.name} per ${range.per}; the same numbers are in the table below">` +
    points
      .map(
        (p) =>
          `<div class="col${marks.has(p.t) ? " new" : ""}" data-t="${p.t}" data-n="${p.n}" data-style="${style}"${what.say ? ` data-say="${what.say(p.n)}"` : ""}${marks.has(p.t) ? ` data-new="${esc(marks.get(p.t))}"` : ""}>` +
          (p.n ? `<span style="height:${((p.n / max) * 100).toFixed(1)}%"></span>` : "") +
          `</div>`
      )
      .join("") +
    `</div></div><div class="xaxis"><span>${tick(points[0].t)}</span><span class="mid" style="left:${(((middle + 0.5) / points.length) * 100).toFixed(1)}%">${tick(points[middle].t)}</span>` +
    `<span>${tick(points[points.length - 1].t)}</span></div>` +
    `<details><summary>Show as a table</summary>` +
    table(
      what.id,
      `${what.file}-per-${range.per.replace(" ", "-")}`,
      [{ name: style === "day" ? "Day (UTC)" : "From", key: "From (UTC)", x: "t", sorted: "ascending" }, { name: what.name, key: what.key, num: true }, ...(marks.size ? [{ name: "New version" }] : [])],
      points.map((p) => [{ html: label(p.t), sort: p.t }, what.cell(p.n), ...(marks.size ? [cell(marks.get(p.t) || "")] : [])])
    ) +
    `</details>`
  );
}

// Fold networks into providers: AWS alone is several AS numbers.
function byProvider(rows) {
  const known = [];
  let hosted = 0;
  let total = 0;
  let unknown = 0;
  for (const r of rows) {
    const p = providerFor(r.asn, r.org);
    if (!p) {
      unknown += Number(r.n);
      continue;
    }
    total += Number(r.n);
    if (p.hosted) hosted += Number(r.n);
    known.push({ name: p.name, n: r.n, ms: r.ms });
  }
  return { known, hosted, total, unknown };
}
function providerChart({ known, unknown }, field, show, linked = (of, rows) => rows) {
  const list = fold(known, (r) => r.name, (r) => r[field]).filter((r) => r.n > 0);
  const shown = linked("provider", list.slice(0, 10));
  const rest = list.slice(10);
  if (rest.length) shown.push({ label: `Other (${rest.length} networks)`, n: rest.reduce((sum, r) => sum + r.n, 0) });
  if (!shown.length && !unknown) return empty;
  return bars(shown, show) + (unknown ? note(`${fmt(unknown)} earlier probes have no network recorded.`) : "");
}

// A table whose headers sort it, with its filter box, the count of rows
// shown, and the two buttons that save it as it stands (the script that does
// that is in tables.js). Each cell is { html, sort? }: `sort` is what to
// order by when that differs from the text shown, and it is also what an
// export writes for a column of numbers or times.
//   file  what a saved copy is called, before its date
//   cut   set when the list was cut short on the way here: says so by the buttons
// A column is { name, num?, desc?, sorted?, wide?, x?, key?, spare? }: spare says in
// which order columns are left out while the table is too wide, 1 first; x is "t" for a
// time (unix seconds in `sort`), and key is its name in an export when the
// name on screen would not say enough, as with a time span held in ms.
export function table(id, file, columns, rows, cut = "") {
  if (!rows.length) return empty;
  const open = columns.map((c) => `<td${c.num ? ` class="num"` : c.wide ? ` class="${c.wide === true ? "wide" : c.wide}"` : ""}`);
  let body = "";
  for (const cells of rows) {
    body += "<tr>";
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      body += `${open[i]}${c.sort === undefined ? "" : ` data-v="${esc(c.sort)}"`}${c.title ? ` title="${c.title}"` : ""}>${c.html}</td>`;
    }
    body += "</tr>";
    // More about it, under the row and as wide as the table: shown when the
    // details in the row is opened, and no row of its own to sort or save.
    if (cells.more) body += `<tr class="more" hidden><td colspan="${columns.length}">${cells.more}</td></tr>`;
  }
  return (
    tableTools(id, fmt(rows.length), { cut }) +
    `<div class="scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><table id="${id}" class="sortable" data-file="labyrinth-${file}"><thead><tr>` +
    columns
      .map((c) => {
        const x = c.x || (c.num ? "n" : "");
        return (
          `<th${c.num ? ` class="num"` : ""}${x ? ` data-x="${x}"` : ""}${c.key ? ` data-key="${c.key}"` : ""}${c.spare ? ` data-spare="${c.spare}"` : ""}` +
          `${c.sorted ? ` aria-sort="${c.sorted === true ? "descending" : c.sorted}"` : ""}>` +
          `<button type="button"${c.num || c.desc ? " data-desc" : ""}>${c.name}</button></th>`
        );
      })
      .join("") +
    `</tr></thead><tbody>${body}</tbody></table></div>`
  );
}
export const cell = (v) => ({ html: esc(text(v)) });
// For a "line" column: what may not fit is there in full when pointed at.
export const longCell = (v) => {
  const html = esc(text(v));
  return html.length > 24 ? { html, title: html } : { html };
};
export const numCell = (n) => ({ html: fmt(n), sort: Number(n) });
// An address, as a link to everything it did (bot.js) when the page has that.
// marks says which of them have a badge (badges.js).
const BADGES = [[1, "Tor exit", "Traffic from the Tor network comes out here: whoever it is, this is not where they are"], [2, "Criminal network", "On Spamhaus's DROP list: a network that was hijacked, or is leased by spam or cybercrime operations. It says nothing about this one address"]];
// Who a bot is, as a cell: name is what shownAs() calls it, and one says what was
// found out about its address (verdictsOf in known.js), if anything was.
const PROVED = { real: ["sure", "Verified", "Its address is on the list its maker publishes, or has a host name that only its maker can give"], fake: ["false", "Fake", "Its maker says that all of its own bots can be recognized, and this is none of them"] };
export function whoCell(name, verdicts) {
  const one = verdictFor(verdicts, name);
  if (!one) return cell(name);
  if (one.role === "network") return { html: `${esc(name)} <span class="badge" title="It comes from this company's own network. That says where it runs, not who sent it">${esc(one.name)}</span>`, sort: `${name} (${one.name})` };
  if (!Object.hasOwn(PROVED, one.verdict)) return cell(name);
  const [cls, word, title] = PROVED[one.verdict];
  return { html: `${esc(one.name)} <span class="badge ${cls}" title="${title}">${word}</span>`, sort: `${one.name} (${word.toLowerCase()})` };
}
export const badges = (n) => BADGES.map(([bit, name, title]) => (n & bit ? ` <span class="badge" title="${title}">${name}</span>` : "")).join("");
export function addressCell(ip, bot, marks) {
  const link = bot && /^[0-9a-f:.]{3,45}$/.test(text(ip)) ? `<a href="${bot}?ip=${encodeURIComponent(ip)}">${esc(ip)}</a>` : esc(text(ip));
  const worn = marks ? badges(marks.get(text(ip))) : "";
  // A saved copy of the table has the address alone.
  return worn ? { html: `<span class="ip">${link}${worn}</span>`, sort: text(ip) } : { html: link };
}
const heldCell = (ms) => ({ html: Number(ms) ? duration(ms) : "", sort: Number(ms) || "" });
const timeCell = (t) => ({ html: when(t), sort: Number(t) });
function networkCells(r) {
  const p = providerFor(r.asn, r.org);
  const asn = Number(r.asn) ? `AS${Number(r.asn)}` : "";
  return [cell(p ? p.name : ""), longCell([asn, text(r.org)].filter(Boolean).join(" "))];
}

// How a probe was paced, in the words the learning page uses.
const DOOR_WAYS = { steady: "steady doors", under: "doors just under their patience", quick: "quick first doors", long: "long doors" };
const FILE_WAYS = { steady: "steady files", under: "files just under their patience", long: "long files" };
function paceCell(r) {
  const planned = Number(r.planned);
  if (!planned) return { html: "", sort: "" };
  const [door, file] = text(r.pace).split(":");
  const how = door === "deep" ? "as long as this bot stays" : door === "lead" ? "quick at first, slower with every step" : Object.hasOwn(DOOR_WAYS, door) && Object.hasOwn(FILE_WAYS, file) ? `${DOOR_WAYS[door]}, ${FILE_WAYS[file]}` : "the flat delay";
  return { html: `<span title="${esc(how)}">${duration(planned)}</span>`, sort: planned };
}

// A scanner sends the same user agent many times over, and naming it runs a
// long list of patterns. So each distinct client is named once for a page.
function namer(rules) {
  const seen = new Map();
  return (r) => {
    const key = [r.tool, r.ua, r.sig, r.stack].map(text).join("\n");
    let name = seen.get(key);
    if (name === undefined) seen.set(key, (name = shownAs(r.tool, r.ua, rules, text(r.sig), text(r.stack))));
    return name;
  };
}

const recentTable = (rows, rules, manySites, file, names, bot, marks, verdicts, name = namer(rules), after = afterFor(rules)) =>
  table(
    "recent",
    `latest-probes-${file}`,
    [
      { name: "Time", key: "Time (UTC)", x: "t", desc: true, sorted: true },
      ...(manySites ? [{ name: "Site" }] : []),
      { name: "IP", wide: "clip" },
      { name: "Provider", wide: "clip" },
      { name: "Network", wide: "clip m", spare: 1 },
      { name: "Country", spare: 5 },
      { name: "City", wide: "clip", spare: 2 },
      { name: "Path", wide: "clip m" },
      { name: "After", wide: "clip" },
      { name: "Trap", wide: "clip", spare: 6 },
      { name: "Delay", key: "Delay (ms)", num: true, spare: 3 },
      { name: "Held for", key: "Held for (ms)", num: true },
      { name: "Tool", wide: "clip" },
      { name: "User agent", wide: "line", spare: 4 },
    ],
    rows.map((r) => [
      timeCell(r.t),
      ...(manySites ? [cell(placeOf(names, r.site))] : []),
      addressCell(r.ip, bot, marks),
      ...networkCells(r),
      cell(r.country),
      cell(r.city),
      longCell(r.path),
      cell(after(r.path, text(r.kind))),
      cell(trapName(text(r.kind))),
      paceCell(r),
      heldCell(r.ms),
      whoCell(name(r), verdicts && verdicts.get(text(r.ip))),
      longCell(r.ua),
    ]),
    rows.length >= RECENT_LIMIT ? `Only the latest ${fmt(RECENT_LIMIT)} probes are listed here. The raw data below has them all.` : ""
  );

// Who followed a lure. A note is a sentence that has to be understood before
// the path it describes can be asked for, so following one says that something
// read the page. It does not say what: a language model and a person look the
// same from here, and the text on the page claims no more than that.
const has = (r, bit) => (Number(r.flags) & bit) > 0;
export const lureText = (r) =>
  Number(r.lure) === 20 ? (has(r, 1) ? "Used a marked password" : "Used a marked password shown to someone else") : has(r, 4) ? "Followed two hints in a row" : has(r, 2) ? (has(r, 1) ? "Followed a hint" : "Used a hint shown to someone else") : has(r, 1) ? "Followed a planted link" : "Used a link shown to someone else";

const VISITORS = "AI attackers";
const SURE = { proven: "AI, proven", certain: "AI, almost certain", likely: "AI, likely", open: "A person or an AI" };
const upper = (words) => words.replace(/^./, (c) => c.toUpperCase());
// ais is the answer about who could be an AI that attacks (ai-attackers.js). Those come
// first, and one that followed no lure has a row of its own.
function luresCard(noted, followed, issued, keys, ais, signs, rules, file, bot, marks, verdicts) {
  if (noted.error || followed.error) return `<p class="empty">Query failed: ${esc(noted.error || followed.error)}</p>`;
  const shown = Number((noted.rows[0] || {}).ips) || 0;
  const rows = followed.rows;
  const used = ((keys && keys.rows) || []).filter((r) => placeName(r.place));
  const { found, named, clues } = aiAttackers({ rows: ais ? ais.rows : [], verdicts, signs });
  const is = new Map(found.map((a) => [a.ip, a]));
  const sure = (level) => found.filter((a) => a.level === level).length;
  const counts = [[sure("proven"), "proven"], ...(sure("certain") ? [[sure("certain"), "almost certain"]] : []), [sure("likely"), "likely"], ...(sure("open") ? [[sure("open"), "a person or an AI"]] : [])].map(([n, word]) => `<b>${fmt(n)}</b> ${word}`);
  if (!shown && !rows.length && !used.length && !found.length) return `<p class="empty">No bot has been shown a hint yet.</p>`;
  const from = new Map();
  for (const r of (issued && issued.rows) || []) if (!from.has(r.issued) || Number(r.first) < Number(from.get(r.issued).first)) from.set(r.issued, r);
  const people = new Set(rows.filter((r) => has(r, 8)).map((r) => r.ip)).size;
  // How long after it was shown, and to which network that was.
  const origin = (r) => {
    const first = from.get(text(r.token));
    if (!first) return cell("");
    const provider = providerFor(first.asn, first.org);
    const hours = Math.max(0, Number(r.last) - Number(first.first)) / 3600;
    const lag = hours < 1 ? "within the hour" : hours < 48 ? `${Math.round(hours)} h earlier` : `${Math.round(hours / 24)} days earlier`;
    return cell(`${provider ? provider.name : text(first.org) || "unknown network"}, ${lag}`);
  };
  const readers = new Set(rows.filter((r) => has(r, 2)).map((r) => r.ip)).size;
  return (
    `<p class="lead">${ais && ais.error ? "Who of them was an AI could not be looked up just now." : `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}.`} ${fmt(readers)} of ${fmt(shown)} ${shown === 1 ? "bot" : "bots"} followed a written hint.${clues.shown ? ` ${fmt(clues.shown)} ${clues.shown === 1 ? "attacker was" : "attackers were"} shown a code in words, ${fmt(clues.answered)} answered.` : ""}</p>` +
    (used.length ? `<p class="lead">Planted keys that were used, by where they lay: ${used.map((r) => `${esc(placeName(r.place))} <b>${fmt(r.ips)}</b>`).join(", ")}.</p>` : "") +
    (people ? `<p class="lead"><b>A person probably looked.</b> ${fmt(people)} ${people === 1 ? "bot" : "bots"} opened a planted link in what looks like an ordinary browser.</p>` : "") +
    (rows.length || found.length
      ? table(
          "lures",
          `lures-${file}`,
          [{ name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: !found.length }, { name: "What it did" }, { name: "By", ...(found.length ? {} : { spare: 3 }) }, { name: "IP", wide: "clip" }, { name: "Tool", wide: "clip" }, { name: "Provider", wide: "clip", spare: found.length ? 3 : 2 }, { name: "First shown to", wide: "clip", ...(found.length ? { spare: 2 } : {}) }, { name: "Times", num: true }, { name: "User agent", wide: "line", spare: 1 }],
          [...found.flatMap((a) => (rows.some((r) => text(r.ip) === a.ip) ? rows.filter((r) => text(r.ip) === a.ip) : [{ ...a, did: upper(a.did[0]) }])), ...rows.filter((r) => !is.has(text(r.ip)))].map((r) => {
            const provider = providerFor(r.asn, r.org);
            const ai = is.get(text(r.ip));
            return [{ html: when(r.last), sort: Number(r.last) }, cell(r.did || lureText(r)), ai ? { ...cell(SURE[ai.level]), title: esc(`${upper(ai.why.join(", "))}.`) } : cell(has(r, 8) ? "Probably a person" : "A program"), addressCell(r.ip, bot, marks), whoCell(shownAs(r.tool, r.ua, rules, text(r.sig), text(r.stack)), verdicts && verdicts.get(text(r.ip))), cell(provider ? provider.name : ""), r.did ? cell("") : origin(r), r.did ? { html: "", sort: 0 } : numCell(r.n), longCell(r.ua)];
          })
        )
      : "") +
    note(`${found.length ? "Point at \"AI\" to see why. A person with good tools can look the same." : "A written hint is a sentence in a fake file that says where to look next. A simple script can't understand it."}${named ? ` ${fmt(named)} more ${named === 1 ? "attacker" : "attackers"} only gave an AI's name.` : ""}`)
  );
}

const sourceTable = (rows, file, bot, marks, cut, called, stepAt, triedIn) =>
  table(
    "sources",
    `busiest-ips-${file}`,
    [
      { name: "IP", wide: "clip" },
      { name: "Probes", num: true, sorted: true },
      { name: "Time wasted", key: "Time wasted (ms)", num: true },
      { name: "Paths tried", num: true },
      { name: "Tool", wide: "clip" },
      { name: "Dressed as", spare: 3 },
      { name: "How far it got" },
      { name: "Provider", wide: "clip" },
      { name: "Network", wide: "clip m", spare: 1 },
      { name: "Country", spare: 4 },
      { name: "First seen", key: "First seen (UTC)", x: "t", desc: true, spare: 2 },
      { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true },
    ],
    rows.map((r) => [
      addressCell(r.ip, bot, marks),
      numCell(r.n),
      heldCell(r.ms),
      numCell(r.paths),
      cell(called.of(r.ip)),
      cell({ [SCRIPT]: "Browser, by a script", [DRIVEN]: "Browser, driven by a program" }[called.dress(r.ip)] || ""),
      cell([stepAt.get(text(r.ip)), triedIn.has(text(r.ip)) ? BREAK_IN[0].toLowerCase() : ""].filter(Boolean).join(", ")),
      ...networkCells(r),
      cell(r.country),
      timeCell(r.first),
      timeCell(r.last),
    ]),
    cut
  );

// Older probes were stored without their network. The address was kept, so
// when the same address has been seen again since, what is known about it now
// is applied to its older probes as the page is drawn. For an address that
// never came back, the hourly run looks its network up at a public registry
// (see fillNetworks in daily.js) and that answer is used here.
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const LOOKUP_WAIT = 700;
async function backfill(run, dataset, results, lookedUp, lookup, own) {
  const blank = (r) => !text(r.asn) && ADDRESS.test(text(r.ip));
  const wanted = new Set();
  const listed = [results.recent, results.sources].filter(Boolean).map((r) => r.rows);
  const unplaced = results.blank ? results.blank.rows : [];
  for (const r of unplaced) if (ADDRESS.test(text(r.ip))) wanted.add(text(r.ip));
  for (const rows of listed) for (const r of rows) if (blank(r)) wanted.add(text(r.ip));
  if (!wanted.size) return;
  let known = [];
  try {
    known = await run(
      `SELECT index1 AS ip, blob5 AS asn, blob6 AS org, blob7 AS country, blob8 AS city, SUM(_sample_interval) AS n FROM ${dataset} ` +
        `WHERE timestamp > NOW() - INTERVAL '90' DAY AND blob5 != '' AND index1 IN (${[...wanted].slice(0, 400).map((ip) => `'${ip}'`).join(", ")})${own} ` +
        `GROUP BY ip, asn, org, country, city ORDER BY n DESC LIMIT 1000`
    );
  } catch {
    // The page is complete without it.
  }
  const byIp = new Map();
  for (const k of known) if (!byIp.has(text(k.ip))) byIp.set(text(k.ip), k);
  // Then what has been looked up at the public registry. An address nobody
  // has asked about yet is asked about now, a few at a time, so the page does
  // not have to wait for the hourly run to name it.
  const registry = { ...((lookedUp && lookedUp.ips) || {}) };
  const unasked = [...wanted].filter((ip) => !byIp.has(ip) && !Object.hasOwn(registry, ip));
  if (lookup && unasked.length) {
    try {
      // The registry can be slow, and the page does not wait for it for long.
      // What it says too late is asked again by the hourly run.
      Object.assign(registry, (await Promise.race([lookup(unasked), new Promise((done) => setTimeout(done, LOOKUP_WAIT))])) || {});
    } catch {
      // The page is complete without it.
    }
  }
  for (const ip of wanted) {
    const e = Object.hasOwn(registry, ip) ? registry[ip] : null;
    if (e && Number(e.a) > 0 && !byIp.has(ip)) byIp.set(ip, { asn: String(e.a), org: text(e.o), country: "", city: "" });
  }
  for (const rows of listed) {
    for (const r of rows) {
      const k = blank(r) && byIp.get(text(r.ip));
      if (k) Object.assign(r, { asn: k.asn, org: k.org, country: text(r.country) || k.country, city: text(r.city) || k.city });
    }
  }
  // Move what can now be placed out of the "no network" row of the totals.
  if (!unplaced.length || !results.networks) return;
  const none = results.networks.rows.find((r) => !text(r.asn) && !text(r.org));
  for (const b of unplaced) {
    const k = byIp.get(text(b.ip));
    if (!k || !none) continue;
    none.n = Number(none.n) - Number(b.n);
    none.ms = Number(none.ms) - Number(b.ms);
    results.networks.rows.push({ asn: k.asn, org: k.org, n: Number(b.n), ms: Number(b.ms) });
  }
  if (none && !(Number(none.n) > 0)) results.networks.rows.splice(results.networks.rows.indexOf(none), 1);
}

// ---- the report ----------------------------------------------------------

// Cloudflare's free plan gives a request 10 ms of computing, and all of this page
// takes several times that on a busy day. So the browser asks for it in pieces, each
// a request of its own: first what the top of the page needs, then the rest at once.
// ask: the questions of a piece. then: those asked about the addresses in the
// answers to `by`, and nobody else's.
const PIECES = {
  first: { ask: ["totals", "was", "each", "versions", "blank", "sites", "time", "networks", "countries", "traps"] },
  who: { ask: ["paths", "clients", "asks", "reach", "took", "noted", "followed", "issued", "keys", "ais"] },
  latest: { ask: ["recent", "sites", "seen"], by: "recent", then: ["asks"] },
  busiest: { ask: ["sources"], by: "sources", then: ["clients", "asks", "reach", "took"] },
};
export const isPiece = (name) => Object.hasOwn(PIECES, name || "");

// Who was found for a name, for a minute and by this copy of the Worker only.
const found = new Map();
function foundOnce(name, look) {
  const had = found.get(name);
  if (had && Date.now() - had.at < FRESH) return had.answer;
  const one = { at: Date.now(), answer: look() };
  found.delete(name);
  if (found.size >= MOST_KEPT) found.delete(found.keys().next().value);
  found.set(name, one);
  one.answer.catch(() => { if (found.get(name) === one) found.delete(name); });
  return one.answer;
}

// run(sql) resolves to an array of rows. Asks every question the page has, or those
// of one piece, and returns the answers: { key, range, site, results }, where
// results holds { rows, error? } under each query's name. A question that
// fails leaves its own card saying so; the rest of the page is still drawn.
export async function collect(run, { dataset, range: wanted, site: wantedSite, except = "", own = "", time = ARRIVED, networks, lookup, piece = "", only = "", rules = null, kits = null, verdicts = null, signs = {}, remember = false, now = Math.floor(Date.now() / 1000) }) {
  const key = Object.hasOwn(RANGES, wanted || "") ? wanted : DEFAULT_RANGE;
  const range = RANGES[key];
  const site = SITE.test(wantedSite || "") ? oneSite(wantedSite) : "";
  const results = {};
  const part = isPiece(piece) ? PIECES[piece] : null;
  const answer = (all, names) =>
    names.map(async (name) => {
      const sql = all[name];
      try {
        results[name] = { rows: await run(sql) };
      } catch (err) {
        results[name] = { rows: [], error: err.message };
        console.log("labyrinth", "activity, question failed:", name, String(err && err.message).slice(0, 200));
      }
    });
  const chosen = pickOf(only);
  // The longest time has nothing before it, so nobody in it is new or came back.
  const pick = chosen && chosen.of === "back" && range.days >= 90 ? null : chosen;
  let picked = null;
  if (pick) {
    // If they can't be found the page fails: with everyone on it, it would say what is not so.
    // The pieces of a page are asked for at once, and look for the same bots.
    const from = fromOf(dataset, range, site, except);
    const look = () => findPicked(run, from, pick, { rules, kits, verdicts, signs, traps: TRAPS, networks, ever: fromOf(dataset, RANGES["90d"], site, except), since: now - range.days * DAY });
    picked = { ...pick, ...(await (remember ? foundOnce(JSON.stringify([from, pick.of, pick.name]), look) : look())) };
    except += picked.where;
  }
  const all = queries(dataset, range, site, except, null, piece === "busiest" ? SOURCE_LIMIT + 1 : FOLD_LIMIT, now, time, { signs, verdicts });
  await Promise.all(answer(all, part ? part.ask : Object.keys(all)));
  if (part && part.then) {
    const ips = [...new Set(results[part.by].rows.map((r) => text(r.ip)).filter((ip) => ADDRESS.test(ip)))];
    if (ips.length) await Promise.all(answer(queries(dataset, range, site, except, ips, FOLD_LIMIT, now, time), part.then));
    else for (const name of part.then) results[name] = { rows: [] };
  }
  if (part ? piece !== "who" : results.blank.rows.length) await backfill(run, dataset, results, networks, lookup, own);
  return { key, range, site, results, picked };
}

// One headline number. extra is markup of our own between the number and
// the line under it.
const tile = (label, result, value, detail, cls = "", extra = "") =>
  `<div class="card tile${cls ? ` ${cls}` : ""}"><h2>${label}</h2><div class="big">${result.error ? "?" : value}</div>${extra}${note(detail)}</div>`;
const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "n/a");

// How a number compares with the same length of time before, in words. Nothing is said
// where that time is not all on record, or too little happened in it.
const LEAST = 20;
export function against(now, was, before) {
  if (!(now > 0) || !(was > 0)) return "";
  const times = now / was;
  if (times >= 2) return `<b>${times < 10 ? times.toFixed(1).replace(".0", "") : fmt(Math.round(times))} times</b> ${before}.`;
  const change = Math.round((times - 1) * 100);
  return change ? `<b>${change > 0 ? "Up" : "Down"} ${Math.abs(change)}%</b> from ${before}.` : `The same as ${before}.`;
}
// The middle one: as many lost less as lost more.
const middle = (list) => (list.length < LEAST ? 0 : list.sort((a, b) => a - b)[list.length >> 1]);
// When a newer version of the maze than any before was first met, for the column it was in.
export function newVersions(rows, bucket) {
  const out = new Map();
  let newest = "";
  for (const r of [...rows].sort((a, b) => a.t - b.t)) {
    if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(text(r.v))) continue;
    const first = !newest;
    if (!first && !isNewer(r.v, newest)) continue;
    newest = r.v;
    if (first) continue;
    const t = Number(r.t) - (Number(r.t) % bucket);
    const had = out.get(t);
    out.set(t, had ? { from: had.from, to: r.v } : { from: r.v, to: r.v });
  }
  return new Map([...out].map(([t, { from, to }]) => [t, from === to ? `Maze ${to}` : `Maze ${from} to ${to}`]));
}

// The raw data, for research: every stored row in the range, not the few
// hundred the tables above list. The links go to the export page (export.js).
function rawCard(exportBase, key, range, site, account = "") {
  const row = (what, label, about) => {
    const ranged = what === "probes" || what === "misses";
    const href = `${exportBase}?what=${what}${ranged ? `&amp;range=${key}${site ? `&amp;site=${encodeURIComponent(site)}` : ""}${account ? `&amp;account=${account}` : ""}` : ""}`;
    const file = `labyrinth-${what}${ranged ? `-${key}${site ? `-${site}` : ""}${account ? `-account-${account}` : ""}` : ""}`;
    return (
      `<div class="raw"><div class="what"><b>${label}</b><span>${about}</span></div>` +
      // No download attribute: the answer says itself that it is a file to keep,
      // and when the session has ended the refusal should be read, not saved.
      `<a class="btn" href="${href}">NDJSON</a>` +
      `<button type="button" class="btn" data-raw="${href}" data-file="${file}">CSV</button><span class="status" role="status"></span></div>`
    );
  };
  return card(
    "Raw data, for research",
    `<p class="lead">Every row recorded in the last ${range.label}${site ? ` on ${esc(site)}` : ""}, with every column. CSV opens in a spreadsheet, NDJSON is for programs.</p>` +
      row("probes", "Probes", "One row per trapped request.") +
      row("misses", "Misses", "One row per request that found nothing, trapped or not.") +
      row("addresses", "Addresses", "One row per address: its campaign, known bot, Tor, Spamhaus, and whether it came back. For all sites and times.") +
      row("columns", "Column guide", "What every column in these files means.") +
      note(
        "In the CSV, cells that a spreadsheet could run as a formula are made harmless."
      ),
    "full"
  );
}

// How many of the probes came from a disguise, and from which.
function dressed(rows, called) {
  const sums = new Map();
  for (const r of rows) if (called.dress(r.ip)) sums.set(called.dress(r.ip), (sums.get(called.dress(r.ip)) || 0) + Number(r.n));
  const said = [
    [SCRIPT, "came from scripts dressed as a browser, without the headers a browser sends"],
    [DRIVEN, "from real browsers driven by a program"],
  ].filter(([how]) => sums.has(how)).map(([how, words]) => `${fmt(sums.get(how))} ${words}`);
  return said.length ? ` ${said.join(", ")}.` : "";
}

// What was first seen here in the last seven days (news.js), on any site and
// whatever range is chosen.
function newsPart(news) {
  if (!news) return "";
  const up = news.up.length ? ` At least three times as many probes as the week before: ${news.up.map(esc).join(", ")}.` : "";
  const about = "Seen here for the first time in the last 7 days, with the number of IPs. The first day of a new site is left out.";
  return '<h2 class="next">New this week</h2>' + (news.rows.length ? bars(news.rows.map((r) => ({ label: r.name, n: r.n }))) : `<p class="empty">${news.at ? "Nothing new." : "Fills in within three hours."}</p>`) + note(about + up);
}

// Turns what collect() returned into the page body. base is the activity
// page's own address, exportBase the export page's (leave it out and the raw
// data card is left out), rules the owner's learned names (optional), and now
// the time the page is drawn for, in unix seconds.
export function render({ key, range, site, results, picked = null }, { base, botPage = "", livePage = "", marks = null, verdicts = null, exportBase, rules, names = new Map(), listed = null, hiding, kits = null, news = null, signs = {}, account = "", now = Math.floor(Date.now() / 1000), piece = "" }) {
  const file = `${key}${site ? `-${site}` : ""}`;
  // Whether this answer draws what belongs to that piece.
  const draws = (name) => !piece || piece === name;
  // A card of another piece stands on the page by its name until that piece is there.
  const later = (of, id, title, draw, cls = "") => {
    if (draws(of)) return draw();
    return piece === "first" ? `<section class="card${cls ? ` ${cls}` : ""}" data-piece="${of}" data-card="${id}"${title ? `><h2>${title}</h2><p class="empty">Loading</p>` : " hidden>"}</section>` : "";
  };
  const named = (id, title, inner, cls = "") => card(title, inner, cls).replace("<section", `<section data-card="${id}"`);
  const after = afterFor(rules);
  const called = piece === "first" ? null : namesFor({ clients: results.clients ? results.clients.rows : [], asks: results.asks.rows, kits, verdicts, rules, after, signs });
  const reach = piece === "first" || piece === "latest" ? null : results.reach.error ? results.reach : results.took.error ? results.took : results.reach;
  const pages = new Map(reach ? results.took.rows.map((r) => [text(r.ip), r.pages]) : []);
  const stepAt = new Map(reach ? results.reach.rows.map((r) => [text(r.ip), stepOf({ ...r, pages: pages.get(text(r.ip)) })]) : []);
  const triedIn = new Set(reach ? results.reach.rows.filter((r) => Number(r.tried)).map((r) => text(r.ip)) : []);
  const ofBusiest = (rows, what) => (rows.length >= FOLD_LIMIT ? ` Covers the ${fmt(FOLD_LIMIT)} busiest ${what}.` : "");
  // One line in the box about behavior, until there is somebody to list.
  const visitors = draws("who") && results.noted && results.followed ? luresCard(results.noted, results.followed, results.issued, results.keys, results.ais, signs, rules, file, botPage, marks, verdicts) : "";
  const quiet = visitors && !visitors.includes("<table");

  // The address of this page with something about it changed, and rows that lead to the
  // page for the bots behind their name.
  const link = (rangeKey, siteName, hide = hiding, only = picked && pickValue(picked.of, picked.name)) =>
    `${base}?range=${rangeKey}${siteName ? `&amp;site=${encodeURIComponent(siteName)}` : ""}${hide ? "&amp;known=hide" : ""}${only ? `&amp;only=${encodeURIComponent(only)}` : ""}${account ? `&amp;account=${account}` : ""}`;
  const linked = (of, rows) => rows.map((r) => (pickValue(of, r.label) ? { ...r, href: link(key, site, hiding, pickValue(of, r.label)) } : r));

  const whatFor = () =>
    named(
      "after",
      "What they were after",
      guarded(results.paths, (rows) =>
        rows.length ? bars(linked("after", fold(rows, (r) => after(r.k, text(r.kind))))) + note(`Judged by the path asked for, then by the trap that answered, then by what else the same bots were after.${ofBusiest(rows, "paths")}`) : empty
      )
    );
  const tools = () =>
    named(
      "tools",
      "Tools",
      guarded(results.clients, (rows) =>
        rows.length
          ? bars(linked("tool", fold(rows, called.tool).slice(0, 16))) + note(`A tool is named only on a real match. A bot that only claims to be a browser is named by its kit, or by what it goes for. A kit is one program that strangers run: it connects the same way and asks for the same list.${dressed(rows, called)}`)
          : empty
      )
    );
  const howFar = () =>
    named(
      "far",
      "How far they got (IPs)",
      guarded(reach, () => {
        if (!stepAt.size) return empty;
        const steps = STEPS.map(([label, , about]) => ({ label, about, n: [...stepAt.values()].filter((step) => step === label).length })).filter((r) => r.n);
        const [label, about] = BREAK_IN;
        return (
          bars(linked("far", steps)) + note("Each IP counts once, at the furthest step it reached.") +
          (triedIn.size ? '<h2 class="next">At any step</h2>' + bars(linked("far", [{ label, about, n: triedIn.size }]), fmt, Math.max(...steps.map((r) => r.n))) + note("These IPs are in the steps above too.") : "")
        );
      }) + newsPart(news) + (visitors && quiet ? `<h2 class="next">${VISITORS}</h2>${visitors}` : "")
    );
  // Whether they had been here before. The longest range has nothing before it.
  const cameBack = () => {
    const since = now - range.days * DAY;
    const labels = results.seen && range.days < 90 ? results.seen.rows.filter((r) => Number(r.last) > since).map(backOf) : [];
    const had = labels.filter((label) => label !== BACK[0][0]).length;
    if (!results.seen || (!results.seen.error && !labels.length)) return "";
    return named(
      "back",
      "New and returning (IPs)",
      guarded(results.seen, () => `<p class="peak"><b>${percent(had, labels.length)}</b> had been here before</p>` +
        bars(linked("back", BACK.map(([label, , about]) => ({ label, about, n: labels.filter((one) => one === label).length })).filter((r) => r.n))) +
        note(`Compared with the time before the last ${range.label}. A bot that returns from another IP counts as new.`))
    );
  };
  const topPaths = () => named("paths", "Top paths", guarded(results.paths, (rows) => bars(linked("path", topRows(fold(rows, (r) => r.k).slice(0, 12).map((r) => ({ k: r.label, n: r.n }))))) || empty));
  const visited = () => (visitors && !quiet ? named("visitors", VISITORS, visitors, "full") : "");
  const busiest = () =>
    named(
      "busiest",
      "Busiest IPs",
      guarded(results.sources, (rows) =>
        sourceTable(
          rows.slice(0, SOURCE_LIMIT),
          file,
          botPage,
          marks,
          rows.length > SOURCE_LIMIT ? `Only the ${fmt(SOURCE_LIMIT)} IPs with the most probes are listed here. The raw data below has every probe.` : "",
          called,
          stepAt,
          triedIn
        )
      ),
      "full"
    );
  if (piece === "who") return whatFor() + tools() + howFar() + topPaths() + visited();
  if (piece === "busiest") return busiest();

  const choice = (href, label, current) => `<a href="${href}"${current ? ` aria-current="true"` : ""}>${label}</a>`;
  const nav = Object.entries(RANGES)
    .map(([k, r]) => choice(picked && picked.of === "back" && r.days >= 90 ? link(k, site, hiding, "") : link(k, site), r.label, k === key))
    .join("");
  // Whether bots that say who they are count (known.js).
  const knownNav = hiding === undefined ? "" : `<nav class="seg" aria-label="Known bots">${choice(link(key, site, false), "All bots", !hiding)}${choice(link(key, site, true), "Hide known bots", hiding)}</nav>`;
  // Which bots the page is about, when a name in a list was pressed.
  const pickedNav = picked
    ? `<nav class="seg" aria-label="Only these bots">${choice(link(key, site, hiding, ""), "Everyone", false)}${choice(link(key, site), `Only ${esc(picked.name)}${picked.cut ? ` <span class="n">${PICK_LIMIT} busiest</span>` : ""}`, true)}</nav>`
    : "";
  // Offer the site filter once more than one site has reported in.
  const caught = new Map();
  for (const r of results.sites.rows) caught.set(oneSite(text(r.k)), (caught.get(oneSite(text(r.k))) || 0) + (Number(r.n) || 0));
  const sites = [...caught.keys()].filter((name) => SITE.test(name) && !(listed && listed.gone.includes(name)));
  // A site on the owner's list is offered before it has caught anything, so
  // that one just added does not seem to be missing.
  if (listed) for (const s of listed.sites) if (!sites.includes(s.host)) sites.push(s.host);
  if (site && !sites.includes(site)) sites.push(site);
  // The busiest first, with everything under one domain added up.
  sites.sort((a, b) => (caught.get(b) || 0) - (caught.get(a) || 0));
  const manySites = sites.length > 1;
  const latest = () =>
    named("latest", "Latest probes", guarded(results.recent, (rows) => recentTable(rows, rules, (manySites && !site) || rows.some((r) => isName(text(r.site))), file, names, botPage, marks, verdicts, called.name, after)), "full");
  if (piece === "latest") return cameBack() + latest();
  const providers = byProvider(results.networks.rows);
  const totals = results.totals.rows[0] || {};
  const count = (k) => Number(totals[k]) || 0;
  const siteNav = manySites
    ? `<nav class="seg" aria-label="Site">` +
      [["", "All sites"], ...sites.map((name) => [name, nameOf(names, name)])]
        .map(([name, label]) => choice(link(key, name), esc(label) + (name && !results.sites.error ? ` <span class="n">${fmt(caught.get(name) || 0)}</span>` : ""), name === site))
        .join("") +
      `</nav>`
    : "";
  const countries = results.countries.rows.filter((r) => text(r.k));
  // An address is on one network and in one country, so the sums of these are the whole.
  const then = results.was ? results.was.rows : [];
  const sum = (field) => then.reduce((all, r) => all + Number(r[field]), 0);
  const was = { n: sum("n"), ms: sum("ms"), ips: sum("ips"), countries: new Set(then.map((r) => text(r.country)).filter(Boolean)).size };
  const start = now - 2 * range.days * DAY;
  // Bots found by what they do now say nothing about the time before.
  const compared = !(picked && picked.list) && was.n >= LEAST && Math.min(...then.map((r) => Number(r.began))) <= start + range.days * DAY * 0.1;
  const before = range.days === 1 ? "the day before" : `the ${range.days} days before`;
  const than = (value, had) => (compared ? against(value, had, before) : "");
  const hostedBefore = compared ? byProvider(then) : null;
  const losses = (field) => (results.each ? middle(results.each.rows.map((r) => Number(r[field])).filter((ms) => ms > 0)) : 0);
  const typical = losses("held");
  const typicalBefore = compared ? losses("before") : 0;
  const wastedPer = range.days === 1 ? range : { ...range, bucket: DAY, per: "day" };
  const untimed = count("n") - count("timed");
  const stayed = count("timed") ? Math.round((count("stayed") / count("timed")) * 100) : 0;
  const heldDetail = count("timed")
    ? `${stayed}% stayed to the end. ${duration(count("ms") / count("timed"))} per probe on average.`
    : "Nothing timed yet.";
  // How many stayed, as a filled part of a whole.
  const stayedMeter = count("timed")
    ? `<div class="meter" role="img" aria-label="${stayed}% of timed probes stayed to the end"><span style="width:${stayed}%"></span></div>`
    : "";
  return (
    `<div class="filters">${siteNav}<nav class="seg" aria-label="Time range">${nav}</nav>${knownNav}${pickedNav}${livePage ? `<a class="btn watch" href="${livePage}">Watch live</a>` : ""}</div>` +
    `<div class="tiles">` +
    tile(
      "Bot time wasted",
      results.totals,
      duration(count("ms")),
      [than(count("ms"), was.ms), heldDetail, untimed > 0 ? `${fmt(untimed)} earlier probes were not timed.` : ""].filter(Boolean).join(" ") +
        (typical ? `<br><b>A typical bot lost ${duration(typical)}</b> (the middle one)${typicalBefore ? `, ${duration(typicalBefore)} ${before}` : ""}.` : ""),
      "hero",
      stayedMeter
    ) +
    tile("Probes", results.totals, fmt(count("n")), than(count("n"), was.n) || "Every trapped request counts as one.") +
    tile("Different IPs", results.totals, fmt(count("ips")), than(count("ips"), was.ips) || "One IP can send many probes.") +
    tile("Countries", results.countries, fmt(countries.length), than(countries.length, was.countries) || "Where the IPs are located.") +
    tile("From known hosts", results.networks, percent(providers.hosted, providers.total), hostedBefore && hostedBefore.total ? `Clouds and hosting companies. ${percent(hostedBefore.hosted, hostedBefore.total)} ${before}.` : "Clouds and hosting companies.") +
    `</div><div class="grid">` +
    `<div class="grid full">` +
    card(`Probes per ${range.per}`, guarded(results.time, (rows) => timeline(rows, range, now))) +
    card(
      `Time wasted per ${wastedPer.per}`,
      guarded(results.time, (rows) => {
        const marks = results.versions ? newVersions(results.versions.rows, wastedPer.bucket) : new Map();
        return timeline(rows, wastedPer, now, WASTED, marks) + (marks.size ? note("A line marks when a new version of the maze went live. Point at it to see which.") : "");
      })
    ) +
    `</div><div class="grid full pack">` +
    card(
      "Time wasted by trap",
      guarded(results.traps, (rows) =>
        bars(linked("trap", fold(rows.filter((r) => Number(r.ms)), (r) => trapName(text(r.k)), (r) => r.ms)), duration) || empty
      )
    ) +
    card("Time wasted by provider", guarded(results.networks, () => providerChart(providers, "ms", duration, linked))) +
    card("Probes by provider", guarded(results.networks, () => providerChart(providers, "n", fmt, linked))) +
    later("who", "after", "What they were after", whatFor) +
    later("who", "tools", "Tools", tools) +
    later("who", "far", "How far they got (IPs)", howFar) +
    card("Countries", guarded(results.countries, () => bars(linked("country", topRows(countries.slice(0, 12)))) || empty)) +
    (range.days < 90 ? later("latest", "back", "New and returning (IPs)", cameBack) : "") +
    later("who", "paths", "Top paths", topPaths) +
    "</div>" +
    later("who", "visitors", "", visited, "full") +
    later("latest", "latest", "Latest probes", latest, "full") +
    later("busiest", "busiest", "Busiest IPs", busiest, "full") +
    (exportBase ? rawCard(exportBase, key, range, site, account) : "") +
    `</div><div id="tip" hidden></div>`
  );
}

// run(sql) resolves to an array of rows. rules are the owner's learned names
// (optional). Returns the HTML for the page body.
export async function report(run, options) {
  const answers = await remembered(run, options);
  // The lists that name an address can say which scanner it is (gangs.js).
  if (options.testers) for (const list of [answers.results.recent, answers.results.followed]) if (list) options.testers(list.rows);
  return render(answers, options);
}

// Answers are used again for a minute, by this copy of the Worker and in its
// memory only: going back and forth between two ranges asks nothing twice.
// Only a complete set is kept.
const FRESH = 60000;
const MOST_KEPT = 16;
const kept = new Map();
async function remembered(run, options) {
  if (!options.remember) return collect(run, options);
  const { dataset, range, site, except = "", piece = "", only = "" } = options;
  const name = JSON.stringify([dataset, range, site, except, piece, only]);
  const had = kept.get(name);
  if (had && Date.now() - had.at < FRESH) return had.answers;
  const answers = await collect(run, options);
  if (!Object.values(answers.results).some((r) => r.error)) {
    kept.delete(name);
    if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value);
    kept.set(name, { at: Date.now(), answers });
  }
  return answers;
}

export const REPORT_CSS =
  `.card[data-piece]{min-height:20rem}.card[data-piece][hidden]{display:none}` +
  // Boxes of different heights, laid without gaps (lay in the script).
  `.pack.laid{grid-auto-rows:1px;row-gap:0;margin-bottom:-1.25rem}.pack.laid>.card{margin-bottom:1.25rem}` +
  `.tiles,.grid{transition:opacity .12s}[aria-busy=true] .tiles,[aria-busy=true] .grid{opacity:.4;pointer-events:none}` +
  `.filters{display:flex;flex-wrap:wrap;gap:.75rem 1.5rem;margin:0 0 1.25rem}` +
  SEG_CSS +
  // The headline numbers. Time wasted is the one the page is for, so it is
  // the largest thing on it and takes two places.
  `.tiles{display:grid;gap:1.25rem;grid-template-columns:minmax(0,2fr) repeat(4,minmax(0,1fr));margin:0 0 1.25rem}` +
  `.tile h2{margin-bottom:.5rem}.big{font-size:2rem;line-height:1.2;font-weight:600;color:var(--green);white-space:nowrap}` +
  `.hero .big{font-size:3.5rem;line-height:1.1}.tile .note{margin-top:.5rem}` +
  `.meter{height:8px;margin:.75rem 0 0;background:var(--track);border-radius:4px;overflow:hidden}.meter>span{display:block;height:100%;background:var(--mark)}` +
  // Ranked bars: one colour, square where they start and rounded where they
  // end, the number at the end of each row.
  // The names take the room they need, and the bars what is left.
  `.rows{display:grid;grid-template-columns:fit-content(68%) minmax(2.5rem,1fr) auto;gap:0 .75rem}.row{display:grid;grid-template-columns:subgrid;grid-column:1/-1;align-items:center;min-height:28px}` +
  `.row .lbl{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` +
  `.bar{flex:1;min-width:0;height:10px}.bar>span{display:block;height:100%;background:var(--mark);border-radius:0 4px 4px 0}` +
  `.row .n{min-width:3.2em;text-align:right;font-variant-numeric:tabular-nums}` +
  `.row .lbl a{color:inherit;text-decoration:none}.row .lbl a:hover{color:var(--link);text-decoration:underline}` +
  // Probes over time: thin columns with a gap between them, on two hairlines.
  `.btn.rest{display:none}.peak{color:var(--dim);margin:0 0 1rem}.peak b{color:var(--text);font-weight:600}` +
  `.plot{display:flex;gap:.6rem;height:200px}.ticks{display:flex;flex-direction:column;justify-content:space-between;` +
  `text-align:right;color:var(--dim);font-size:14px;line-height:1;font-variant-numeric:tabular-nums}` +
  `.cols{flex:1;min-width:0;display:flex;border-bottom:1px solid var(--edge);` +
  `background:linear-gradient(var(--line),var(--line)) 0 0/100% 1px no-repeat,linear-gradient(var(--line),var(--line)) 0 50%/100% 1px no-repeat}` +
  `.col{flex:1;min-width:0;display:flex;align-items:flex-end;justify-content:center;padding:0 1px}` +
  `.col>span{width:100%;max-width:24px;min-height:2px;background:var(--mark);border-radius:3px 3px 0 0}` +
  `.col.new{background:linear-gradient(var(--dim),var(--dim)) 0 0/1px 1rem no-repeat}.col:hover{background-color:var(--hover)}.col:hover>span{background:var(--link)}` +
  `.xaxis .mid{position:absolute;transform:translateX(-50%)}.xaxis{position:relative;display:flex;justify-content:space-between;gap:.5rem;white-space:nowrap;color:var(--dim);font-size:14px;margin:.5rem 0 .5rem 2.2rem}` +
  `summary{display:inline-flex;align-items:center;min-height:40px;cursor:pointer;color:var(--link)}details[open] summary{margin-bottom:.5rem}` +
  `details .scroll{max-height:max(360px,50vh)}` +
  `#tip{position:fixed;z-index:2;pointer-events:none;background:var(--raised);border:1px solid var(--edge);border-radius:4px;padding:.4rem .6rem;color:var(--dim)}` +
  `#tip b{display:block;color:var(--text)}` +
  `.lead{margin:0 0 1.25rem}.card .lead{margin-bottom:.5rem}.raw{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;padding:.75rem 0;border-top:1px solid var(--line)}` +
  `.raw .what{flex:1 1 16rem;min-width:0}.raw .what b{display:block;font-weight:600}.raw .what span,.raw .status{color:var(--dim);font-size:15px}.raw .status{flex-basis:100%}.raw .status:empty{display:none}` +
  `.card h2.next{margin-top:1.75rem}.ip{display:inline-flex;flex-wrap:wrap;align-items:baseline;gap:.2rem .9rem}.ip .badge{margin:0}.badge.sure{color:var(--green);border-color:var(--green)}.badge.false{color:var(--bad);border-color:var(--bad)}.badge{display:inline-block;margin-left:.35rem;padding:0 .45em;border:1px solid var(--warn);border-radius:4px;line-height:1.45;color:var(--warn);font-size:.85em;white-space:nowrap}` +
  `td details summary{display:list-item;min-height:24px;cursor:pointer;color:var(--dim)}td details[open] summary{margin:0}tr.open td,tr.more td{background:var(--raised)}` +
  `code{background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:0 .3em}` +
  // A badge goes under its address. From a laptop on: what is long is cut, and there in
  // full when pointed at (tables.js). On a big screen also four boxes beside each other, and
  // the lists closer together, so that what is left over goes to the user agent.
  `@media (min-width:641px){td.clip{max-width:13rem;overflow:hidden;text-overflow:ellipsis}#recent td .ip,#sources td .ip,#lures td .ip{max-width:11rem}}#recent td .ip,#sources td .ip,#lures td .ip{flex-wrap:wrap}#recent td .ip a,#sources td .ip a,#lures td .ip a{max-width:100%;overflow:hidden;text-overflow:ellipsis}` +
  `@media (min-width:1700px){.grid{grid-template-columns:repeat(auto-fit,minmax(520px,1fr))}#recent td,#recent th button,#sources td,#sources th button,#lures td,#lures th button{padding-left:.6rem;padding-right:.6rem}` +
  `#recent td:last-child,#lures td:last-child{width:100%;max-width:0;min-width:9rem}#recent th:last-child,#lures th:last-child{min-width:9rem}}` +
  `.tiles.four{grid-template-columns:2fr 1fr 1fr 1fr}@media (max-width:1100px){.tiles{grid-template-columns:repeat(4,minmax(0,1fr))}.hero{grid-column:1/-1}.tiles.four{grid-template-columns:repeat(3,minmax(0,1fr))}}` +
  `@media (max-width:640px){.tiles,.tiles.four{grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}.tiles.four .tile:last-child{grid-column:1/-1}.grid{gap:.75rem}.big{font-size:1.6rem}.hero .big{font-size:3rem}` +
  `.seg{flex:1 1 100%}.seg a{flex:1 1 auto;justify-content:center;padding:0 .6rem}.plot{height:160px}.rows{grid-template-columns:fit-content(60%) minmax(2.5rem,1fr) auto}.rows.many:not(.all) .row:nth-child(n+7){display:none}.btn.rest{display:inline-flex;margin-top:.5rem}#sources{font-size:14px}#recent td .ip,#sources td .ip,#lures td .ip{max-width:8.5rem}#sources td,#sources th button{padding-left:.45rem;padding-right:.45rem}}`;

// Runs in the browser, after the table script from tables.js. Text from the
// page only ever goes back in through textContent, so nothing a scanner sent
// can turn into markup here either.
//
// The script that lays boxes of different heights without gaps, at any width and with
// lists of any length. Without it they stand in ordinary rows.
export const LAY_JS = `
// Which box goes to which column: the shortest one so far, and then whatever makes
// the tallest column shorter.
function share(tall, count) {
  const sums = Array(count).fill(0);
  const at = tall.map((h) => { const c = sums.indexOf(Math.min(...sums)); sums[c] += h; return c; });
  for (let again = true, left = 60; again && left; left--) {
    again = false;
    const top = Math.max(...sums), from = sums.indexOf(top);
    let best = top, todo = null;
    for (let i = 0; i < tall.length; i++) if (at[i] === from) for (let c = 0; c < count; c++) if (c !== from) {
      for (let j = -1; j < tall.length; j++) if (j < 0 || at[j] === c) {
        const less = tall[i] - (j < 0 ? 0 : tall[j]);
        const now = Math.max(top - less, sums[c] + less);
        if (now < best) { best = now; todo = [i, j, c, less]; }
      }
    }
    if (todo) {
      const [i, j, c, less] = todo;
      at[i] = c;
      if (j >= 0) at[j] = from;
      sums[from] -= less;
      sums[c] += less;
      again = true;
    }
  }
  const end = Math.max(...sums);
  const order = [...new Set(at)];
  return { end, waste: 1 - sums.reduce((all, one) => all + one, 0) / (end * count), has: order.map((c) => tall.map((h, i) => i).filter((i) => at[i] === c)) };
}
function lay(pack) {
  pack.classList.remove("laid");
  pack.style.gridTemplateColumns = "";
  const boxes = [...pack.children].filter((el) => !el.hidden);
  for (const el of boxes) el.style.gridArea = "";
  const style = getComputedStyle(pack);
  const fit = style.gridTemplateColumns.split(" ").filter((w) => parseFloat(w) > 0).length;
  const gap = parseFloat(style.columnGap) || 0;
  if (fit < 2 || boxes.length < 3) return;
  const most = Math.min(boxes.length, Math.max(fit, Math.floor((pack.clientWidth + gap) / (340 + gap))));
  // As many columns as usual, or one that leaves clearly less room empty.
  let best = null;
  pack.style.alignItems = "start";
  for (const count of [fit, ...Array.from({ length: most - fit }, (_, i) => fit + 1 + i), ...(fit > 2 ? [fit - 1] : [])]) {
    const columns = "repeat(" + count + ",minmax(0,1fr))";
    pack.style.gridTemplateColumns = columns;
    const tall = boxes.map((el) => Math.ceil(el.getBoundingClientRect().height + gap));
    const one = { ...share(tall, count), tall, columns };
    if (!best || one.waste < best.waste - 0.08) best = one;
  }
  pack.style.alignItems = "";
  pack.style.gridTemplateColumns = best.columns;
  // What is left at the end of a column is shared by its boxes, so that all end together.
  best.has.forEach((has, c) => {
    const left = Math.floor((best.end - has.reduce((all, i) => all + best.tall[i], 0)) / has.length);
    let row = 1;
    has.forEach((i, k) => {
      const next = k === has.length - 1 ? best.end + 1 : row + best.tall[i] + left;
      boxes[i].style.gridArea = row + " / " + (c + 1) + " / " + next + " / " + (c + 2);
      row = next;
    });
  });
  pack.classList.add("laid");
}
function layAll() {
  for (const pack of document.querySelectorAll(".pack")) {
    let wide = pack.clientWidth;
    lay(pack);
    new ResizeObserver(() => { if (pack.clientWidth !== wide) { wide = pack.clientWidth; lay(pack); } }).observe(pack);
    document.fonts.ready.then(() => lay(pack));
  }
}
`;

// Everything that ties the script to what is on the page is in wire(), because
// the page can be swapped for another range or site without being loaded anew.
export const REPORT_JS =
  EXPORT_LIB +
  LAY_JS +
  "\nfunction wire() {\n" +
  TABLE_JS +
  `
const show = (t, style) => new Date(t * 1000).toLocaleString([], style === "tick"
  ? { month: "short", day: "numeric", hour: "numeric" }
  : style === "minute" ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
  : style === "hour" ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
  : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
for (const el of document.querySelectorAll("time[data-t]")) {
  el.title = el.textContent + " UTC";
  el.textContent = show(Number(el.dataset.t), el.dataset.style);
}

layAll();

// A phone shows the first six bars of a long list, and the rest when asked.
for (const rows of document.querySelectorAll(".rows:not(.many)")) {
  if (rows.children.length < 9) continue;
  rows.classList.add("many");
  const rest = document.createElement("button");
  rest.type = "button";
  rest.className = "btn rest";
  rest.textContent = "Show all " + rows.children.length;
  rest.addEventListener("click", () => { rows.classList.add("all"); rest.remove(); });
  rows.after(rest);
}
const tip = document.getElementById("tip");
for (const cols of document.querySelectorAll(".cols")) {
  cols.addEventListener("pointermove", (e) => {
    const col = e.target.closest(".col");
    if (!col) return;
    const n = Number(col.dataset.n);
    const t = Number(col.dataset.t);
    const strong = document.createElement("b");
    strong.textContent = col.dataset.say || n.toLocaleString() + (n === 1 ? " probe" : " probes");
    tip.replaceChildren(strong, col.dataset.style === "day"
      ? new Date(t * 1000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) + " UTC" : show(t, "hour"), col.dataset.new ? ", new: " + col.dataset.new : "");
    tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)) + "px";
    tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 10) + "px";
  });
  cols.addEventListener("pointerleave", () => { tip.hidden = true; });
}
}

// Another range or site. The button changes the moment it is pressed, and what
// is on screen fades until the new numbers are there. Resting on a button fetches
// what is behind it already. Anything out of the ordinary (signed out, an error)
// is left to an ordinary page load.
const KEEP = 60000;
// Each page's content as nodes, by address. Only copies are ever put on screen.
const pages = new Map();
const wrap = document.querySelector(".wrap");
const picks = () => (wrap ? [...wrap.querySelectorAll(PICKED)] : []);
// Not the choice of an account: that is a page of its own.
const PICKED = ".filters nav:not([aria-label=Account]) a";
const PICK = PICKED + ", .rows .lbl a";
const nodesOf = (text) => new DOMParser().parseFromString(text, "text/html");
async function textAt(href) {
  const res = await fetch(href, { credentials: "same-origin" });
  if (!res.ok || res.redirected) throw new Error("not a page to show");
  return res.text();
}
// The cards that come in a request of their own (PIECES in report.js) are put where
// the page left room for them. One that fails is asked for once more.
async function whole(page, href) {
  const names = new Set([...page.querySelectorAll("[data-piece]")].map((el) => el.dataset.piece));
  await Promise.all([...names].map(async (name) => {
    const at = new URL(href, location.href);
    at.searchParams.set("piece", name);
    const text = await textAt(at.href).catch(() => new Promise((done) => setTimeout(done, 1500)).then(() => textAt(at.href))).catch(() => null);
    const cards = text === null ? null : nodesOf(text);
    for (const el of page.querySelectorAll('[data-piece="' + name + '"]')) {
      const card = cards && cards.querySelector('[data-card="' + el.dataset.card + '"]');
      if (card) el.replaceWith(document.importNode(card, true));
      else if (cards || el.hidden) el.remove();
      else {
        page.dataset.partly = "1";
        el.querySelector("p").textContent = "This part did not load. Load the page again to see it.";
      }
    }
  }));
  return page;
}
function pageAt(href) {
  const had = pages.get(href);
  if (had && Date.now() - had.at < KEEP) return had.page;
  return keepPage(href, textAt(href).then((text) => {
    const found = nodesOf(text).querySelector(".wrap");
    if (!found || !found.querySelector(".filters")) throw new Error("not a page to show");
    return whole(found, href);
  }));
}
// One that failed, or came without a piece, is not kept.
function keepPage(href, page) {
  const kept = { at: Date.now(), page };
  const drop = () => { if (pages.get(href) === kept) pages.delete(href); };
  pages.set(href, kept);
  page.then((found) => { if (found.dataset.partly) drop(); }, drop);
  return page;
}
let asked = 0;
// What was chosen is there again after a look at another page.
const remember = (href) => {
  const at = new URL(href, location.href);
  at.searchParams.delete("only");
  at.searchParams.delete("account");
  if (!at.search) return;
  document.cookie = "labyrinth_view=" + encodeURIComponent(at.search.slice(1)) + "; Path=" + at.pathname + "; Max-Age=31536000; Secure; SameSite=Lax";
};
async function go(href, push, quietly, fromList) {
  const mine = ++asked;
  for (const link of picks()) {
    const nav = link.closest("nav");
    if (link.href === href) {
      for (const other of nav.querySelectorAll("[aria-current]")) other.removeAttribute("aria-current");
      link.setAttribute("aria-current", "true");
    }
  }
  if (!quietly) wrap.setAttribute("aria-busy", "true");
  let next;
  try {
    next = document.importNode(await pageAt(href), true);
  } catch {
    if (mine === asked) location.href = href;
    return;
  }
  // Pressed again in the meantime: only the last one counts.
  if (mine !== asked) return;
  const label = !fromList && document.activeElement && document.activeElement.closest(".filters nav") ? document.activeElement.closest("nav").getAttribute("aria-label") : "";
  wrap.replaceChildren(...next.childNodes);
  wrap.removeAttribute("aria-busy");
  if (push) history.pushState(null, "", href);
  if (!quietly) remember(href);
  wire();
  const back = label && (wrap.querySelector('nav[aria-label="' + label + '"] [aria-current]') || wrap.querySelector('nav[aria-label="Time range"] [aria-current]'));
  if (back) back.focus({ preventScroll: true });
  // A name in a list: what changed is said at the top.
  else if (fromList) { scrollTo(0, 0); const chosen = wrap.querySelector('nav[aria-label="Only these bots"] [aria-current]'); if (chosen) chosen.focus({ preventScroll: true }); }
}
if (picks().length) {
  // The address says what is shown, also where the last choice was taken up.
  if (![...new URLSearchParams(location.search).keys()].some((name) => name !== "account")) {
    const shown = wrap.querySelector('.filters nav[aria-label="Time range"] a[aria-current]');
    if (shown) history.replaceState(null, "", shown.href);
  } else remember(location.href);
  const href = location.href;
  const first = asked;
  const page = keepPage(href, whole(wrap.cloneNode(true), href));
  if (wrap.querySelector("[data-piece]")) page.then(() => { if (first === asked) go(href, false, true); });
  wrap.addEventListener("click", (e) => {
    const link = e.target.closest(PICK);
    if (!link || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(link.href, link.href !== location.href, false, Boolean(link.closest(".lbl")));
  });
  // A moment's head start, for a button that is rested on and not only passed.
  let resting = 0;
  wrap.addEventListener("pointerover", (e) => {
    clearTimeout(resting);
    const link = e.target.closest(PICKED);
    if (link) resting = setTimeout(() => pageAt(link.href).catch(() => {}), 120);
  });
  addEventListener("popstate", () => go(location.href, false));
}
wire();
`;

// On the Activity page: resting on an address shows its score, who it is and the
// first reason (peek() in bot.js), and so does reaching it with the keyboard. Each
// is asked for once in ten minutes, and only when somebody rests there.
export const PEEK_JS = `
{
const HELD = 600000;
const peeks = new Map();
let over = null;
let timer = 0;
const box = () => document.getElementById("tip");
const close = () => {
  clearTimeout(timer);
  if (!over) return;
  over.removeAttribute("aria-describedby");
  over = null;
  const tip = box();
  tip.hidden = true;
  tip.classList.remove("peek");
};
const place = (link, nodes) => {
  const tip = box();
  const at = link.getBoundingClientRect();
  tip.classList.add("peek");
  tip.replaceChildren(...nodes);
  tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(at.left, innerWidth - tip.offsetWidth - 8)) + "px";
  const above = at.top - tip.offsetHeight - 8;
  tip.style.top = (above >= 8 ? above : at.bottom + 8) + "px";
};
const ask = (href) => {
  const had = peeks.get(href);
  if (had && Date.now() - had.at < HELD) return had.answer;
  const answer = fetch(href + "&peek=1", { credentials: "same-origin" }).then(async (res) => {
    if (res.redirected || !res.ok) throw new Error("no answer");
    return new DOMParser().parseFromString(await res.text(), "text/html").body;
  });
  const kept = { at: Date.now(), answer };
  peeks.set(href, kept);
  answer.catch(() => { if (peeks.get(href) === kept) peeks.delete(href); });
  return answer;
};
const open = (link) => {
  if (link === over) return;
  close();
  over = link;
  timer = setTimeout(async () => {
    place(link, ["One moment..."]);
    link.setAttribute("aria-describedby", "tip");
    let nodes;
    try { nodes = [...document.importNode(await ask(link.href), true).childNodes]; } catch { nodes = ["No answer just now."]; }
    if (over === link && link.isConnected) place(link, nodes);
  }, 300);
};
const address = (e) => e.target.closest && e.target.closest('td a[href*="/bot?ip="]');
document.addEventListener("pointerover", (e) => {
  if (e.pointerType === "touch") return;
  const link = address(e);
  if (link) open(link); else if (over && over !== document.activeElement) close();
});
document.addEventListener("focusin", (e) => {
  const link = address(e);
  if (link && link.matches(":focus-visible")) open(link); else close();
});
document.addEventListener("focusout", close);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
document.addEventListener("click", close, true);
addEventListener("scroll", close, { passive: true, capture: true });
}
`;
