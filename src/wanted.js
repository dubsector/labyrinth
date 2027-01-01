// Most wanted: the ten most dangerous visitors of the last thirty days, and why
// each of them is on the list. Dangerous means what it did, not how loud it was,
// and only what Labyrinth saw itself counts. A campaign (gangs.js) is one entry.
//
// It is worked out every few hours, into one small document, which the page draws. The
// reasons are sentences of our own with the entry's numbers in them: nothing a bot sent
// is ever part of one. It changes nothing about what is trapped, and it is on
// no shared page and in no feed.
import { esc, page, htmlResponse, secure, heading, freshNonce, views, VIEWS_CSS } from "./shell.js";
import { ARRIVED, happened, isTogether, madeFrom, readShown, wholeOf, shownKey, sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, isIgnored, datasetOf, dashboardPages, KEYS } from "./store.js";
import { accountNav } from "./accounts.js";
import { allOf, inWords, notYet, readIn, seenIn } from "./all-accounts.js";
import { card, note, table, cell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { gangBy, gangName, GANGS_CSS, normalizeGangs, nowOf } from "./gangs.js";
import { normalizeKnown, readKnown } from "./known.js";
import { normalizeRules, applyAction } from "./rules.js";
import { networkOf } from "./budget.js";
import { providerFor } from "./providers.js";
import { mayOpen, mayPress } from "./people.js";
import { companiesIn, hostsSql, PORTAL_SQL, roomFor } from "./way.js";

const DAY = 86400;
const WEEK = 7 * DAY;
export const WANTED = { days: 30, shown: 10, kept: 25, weeks: 8, gone: 10, addresses: 400, acts: 1500, rows: 4000, least: 10 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

// An entry's name for good: a campaign by its number, an address by itself. As the
// owner's decision it has only the letters that rules.js keeps.
export const decisionOf = (id) => `wanted:${id.replace(/\./g, "-")}`;
const DECISION = /^wanted:(?:campaign-(\d{1,9})|((?:\d{1,3}-){3}\d{1,3}|[0-9a-f:]{3,45}))$/;
// Those the owner took off the list, for the Learning page: [{ decision, gang, ip }]
export const unwanted = (rules) =>
  rules.dismissed
    .map((decision) => [decision, DECISION.exec(decision)])
    .filter(([, m]) => m)
    .map(([decision, [, gang, ip]]) => ({ decision, gang: Number(gang) || 0, ip: ip ? (ip.includes(":") ? ip : ip.replace(/-/g, ".")) : "" }));

// ---- how dangerous ---------------------------------------------------------------

// What each thing counts at most. The page shows this table.
export const POINTS = [
  ["keys", "Used a planted key or password", 30],
  ["tried", "Sent a break-in attempt", 20],
  ["typed", "Typed commands, or an address of its own into the import box", 15],
  ["deep", "How deep it got into the maze", 15],
  ["days", "Came back on other days", 10],
  ["person", "New addresses after a pause, or a person looked", 5],
  ["loud", "How many requests it sent", 5],
];
// What happened this week counts in full, and then less.
export const fading = (last, now) => [1, 2 / 3, 1 / 3][Math.max(0, Math.floor((now - last) / WEEK))] || 1 / 6;

// did: what one entry did, each with when it did so last:
//   keys { n, other, last }, tried { kinds: [names], last }, typed { n, last }, box { n, last },
//   deep { n, last }, days, back (last time new addresses came), person (last time), n, last
// Gives { danger, reasons }, the strongest reason first.
export function danger(did, now) {
  const lines = [];
  const add = (points, last, text) => points > 0 && lines.push({ points: points * fading(last, now), text });
  const { keys, tried, typed, box, deep } = did;
  if (keys.n) add(Math.min(30, 15 + 5 * (keys.n - 1 + (keys.other ? 1 : 0))), keys.last, `Used ${keys.n === 1 ? (keys.password ? "a planted password" : "a planted key") : `${fmt(keys.n)} planted keys`}${keys.other ? (keys.n === 1 ? " that another address was shown" : ", one of them shown to another address") : ""}`);
  if (tried.kinds.length) add(Math.min(20, 12 + 4 * (tried.kinds.length - 1)), tried.last, tried.kinds.length === 1 ? `Sent a break-in attempt: ${tried.kinds[0]}` : `Sent ${fmt(tried.kinds.length)} kinds of break-in attempts, such as ${tried.kinds[0]}`);
  const both = typed.n + box.n;
  if (both) add(Math.min(15, 7 + both), Math.max(typed.last, box.last), [typed.n ? `Typed ${times(typed.n, "command", "commands")} on the old server` : "", box.n ? `${typed.n ? "put" : "Put"} ${times(box.n, "address", "addresses")} of its own into the import box` : ""].filter(Boolean).join(", and "));
  if (deep.n > 1) add(Math.min(15, 3 * (deep.n - 1)), deep.last, `Got through ${fmt(deep.n)} modules of the maze`);
  if (did.days > 1) add(Math.min(10, 2 * (did.days - 1)), did.last, `Came back on ${fmt(did.days)} days`);
  if (did.back) add(5, did.back, "Came back with new addresses");
  else if (did.person) add(5, did.person, "A person probably looked too");
  add(Math.min(5, (Math.log10(Math.max(1, did.n)) * 5) / 3), did.last, `Sent ${times(did.n, "request", "requests")}`);
  lines.sort((a, b) => b.points - a.points);
  return { danger: Math.min(100, Math.round(lines.reduce((sum, l) => sum + l.points, 0))), reasons: lines.map((l) => l.text) };
}

// Who is on the list, from the rows of the database.
//   acts   { ip, kind, sent, place, shown, net, lure, n, last } of what counts the most
//   rows   { ip, room, day, asn, org, country, n, ms, flags, last } of everything else
//   gangs  as normalizeGangs() gives them; skip(ip, crossed): one that never belongs here
export function rank({ acts = [], rows = [], gangs = [], skip = () => false }, now) {
  const gangOf = new Map(gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, g])));
  const entries = new Map();
  const of = (ip) => {
    const gang = gangOf.get(ip);
    const id = gang ? `campaign-${gang.id}` : ip;
    if (!entries.has(id)) {
      entries.set(id, { id, ...(gang ? { gang } : { ip }), keyed: new Set(), nets: new Map(), rooms: new Set(), daysSeen: new Set(), at: null, ms: 0, did: { keys: { n: 0, other: false, last: 0 }, tried: { kinds: [], last: 0 }, typed: { n: 0, last: 0 }, box: { n: 0, last: 0 }, deep: { n: 0, last: 0 }, days: 0, back: 0, person: 0, n: 0, last: 0 } });
    }
    return entries.get(id);
  };
  // Who used, tried or typed something, however it introduces itself.
  const crossed = new Set(acts.map((r) => String(r.ip)));
  const wanted = (ip) => ADDRESS.test(ip) && !skip(ip, crossed.has(ip));
  for (const r of [...acts].sort((a, b) => count(b.last) - count(a.last))) {
    const ip = String(r.ip);
    if (!wanted(ip)) continue;
    const { did, keyed } = of(ip);
    const last = count(r.last);
    const [, family = "", action = ""] = String(r.sent || "").split("|");
    if (count(r.place)) {
      keyed.add(`${count(r.place)} ${count(r.shown)}`);
      if (count(r.shown) && count(r.shown) !== count(r.net)) did.keys.other = true;
      did.keys.last = Math.max(did.keys.last, last);
    }
    if (count(r.lure) === 20) {
      keyed.add("a marked password");
      did.keys.password = true;
      did.keys.last = Math.max(did.keys.last, last);
    }
    if (r.kind === "exploit") {
      const name = /^break-in ([A-Za-z0-9 .()/+-]{2,60})(?:,|$)/.exec(action);
      if (name && !did.tried.kinds.includes(name[1])) did.tried.kinds.push(name[1]);
      if (name) did.tried.last = Math.max(did.tried.last, last);
    }
    if (/^typed command/.test(action)) Object.assign(did.typed, { n: did.typed.n + count(r.n), last: Math.max(did.typed.last, last) });
    if (family === "import" && /^try \d+ of \d+/.test(action) && !/not an address/.test(action)) Object.assign(did.box, { n: did.box.n + count(r.n), last: Math.max(did.box.last, last) });
  }
  for (const r of rows) {
    const ip = String(r.ip);
    if (!wanted(ip)) continue;
    const e = of(ip);
    const last = count(r.last);
    e.did.n += count(r.n);
    e.ms += count(r.ms);
    e.did.last = Math.max(e.did.last, last);
    e.daysSeen.add(count(r.day));
    if (count(r.flags) >= 8) e.did.person = Math.max(e.did.person, last);
    if (r.room && r.room !== "website") {
      e.rooms.add(String(r.room));
      e.did.deep.last = Math.max(e.did.deep.last, last);
    }
    if (!e.at || last >= e.at.last) e.at = { last, asn: String(r.asn || ""), org: String(r.org || ""), country: String(r.country || "") };
  }
  const out = [];
  for (const e of entries.values()) {
    const { did, gang } = e;
    if (!did.last) continue;
    did.keys.n = e.keyed.size;
    did.deep.n = e.rooms.size;
    did.days = e.daysSeen.size;
    // Somebody new in one that was known for a week.
    if (gang) did.back = Math.max(0, ...Object.values(gang.came || {}).filter((t) => t - gang.first >= WEEK));
    const is = danger(did, now);
    if (is.danger < WANTED.least) continue;
    out.push({
      id: e.id, danger: is.danger, reasons: is.reasons.slice(0, 4), ms: e.ms, last: did.last,
      ...(gang ? { gang: gang.id, name: gangName(gang), addresses: Object.keys(gang.members).length } : { ip: e.ip, from: [(providerFor(e.at.asn, e.at.org) || {}).name || e.at.org, e.at.country].map((v) => String(v || "").slice(0, 60)) }),
    });
  }
  return out.sort((a, b) => b.danger - a.danger || b.last - a.last).slice(0, WANTED.kept);
}

// ---- what is kept ------------------------------------------------------------------

const text = (value, max = 160) => String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
const ID = /^(campaign-\d{1,9}|[0-9a-f:.]{3,45})$/;
export function normalizeWanted(doc) {
  const d = doc && typeof doc === "object" && doc.v === 1 ? doc : {};
  const list = (from, most) => (Array.isArray(from) ? from : []).filter((r) => r && typeof r === "object").slice(0, most);
  const who = (r) => (count(r.gang) ? { gang: count(r.gang), name: text(r.name, 60), addresses: count(r.addresses) } : { ip: ADDRESS.test(r.ip || "") ? r.ip : "", from: (Array.isArray(r.from) ? r.from : []).slice(0, 2).map((v) => text(v, 60)) });
  return {
    v: 1,
    at: count(d.at),
    list: list(d.list, WANTED.kept).filter((r) => ID.test(r.id || "")).map((r) => ({ id: r.id, danger: Math.min(100, count(r.danger)), reasons: (Array.isArray(r.reasons) ? r.reasons : []).slice(0, 4).map((v) => text(v)), ms: count(r.ms), last: count(r.last), ...who(r), ...readIn(r.in) })),
    // Who was on the list at the end of each week, the latest first.
    weeks: list(d.weeks, WANTED.weeks + 1).filter((w) => count(w.week)).map((w) => ({ week: count(w.week), ids: (Array.isArray(w.ids) ? w.ids : []).filter((id) => typeof id === "string" && ID.test(id)).slice(0, WANTED.shown) })),
    gone: list(d.gone, WANTED.gone).filter((r) => ID.test(r.id || "")).map((r) => ({ id: r.id, was: count(r.was), at: count(r.at), why: text(r.why), ...who(r) })),
  };
}
const weekOf = (seconds) => Math.floor(seconds / WEEK);
// Since last week: { move, by }, or null while there is no week before this one.
export function movement(id, place, weeks, now) {
  const before = weeks.filter((w) => w.week < weekOf(now));
  if (!before.length) return null;
  const at = before[0].week === weekOf(now) - 1 ? before[0].ids.indexOf(id) + 1 : 0;
  if (at) return at === place ? { word: "Same", by: 0 } : { word: `${at > place ? "Up" : "Down"} ${Math.abs(at - place)}`, by: at - place };
  return before.some((w) => w.ids.includes(id)) ? { word: "Back", by: 50 } : { word: "New", by: 100 };
}

// The document after a run. whyGone(entry): why one that is not among the found left.
export function merge(before, found, now, whyGone = () => "") {
  const had = normalizeWanted(before);
  const top = found.slice(0, WANTED.shown).map((e) => e.id);
  const left = had.list.slice(0, WANTED.shown).map((e, i) => ({ ...e, was: i + 1 })).filter((e) => !top.includes(e.id));
  const gone = [
    ...left.map(({ id, was, gang, name, addresses, ip, from, last }) => ({
      id, was, at: now, ...(gang ? { gang, name, addresses } : { ip, from }),
      why: whyGone({ id, gang, ip }) || (now - last >= WEEK ? `Not seen for ${times(Math.floor((now - last) / DAY), "day", "days")}` : "Others passed it"),
    })),
    ...had.gone.filter((e) => now - e.at < WEEK && !top.includes(e.id) && !left.some((l) => l.id === e.id)),
  ].slice(0, WANTED.gone);
  const weeks = [{ week: weekOf(now), ids: top }, ...had.weeks.filter((w) => w.week < weekOf(now) && w.week >= weekOf(now) - WANTED.weeks)];
  return { v: 1, at: now, list: found, weeks, gone };
}

export async function noteWanted(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const seconds = Math.floor(now / 1000);
  const from = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${WANTED.days}' DAY${withoutIgnored(env)}`;
  // Of all accounts together, for the page (all-accounts.js).
  const both = isTogether(env);
  const [t, n] = [both ? happened(env) : ARRIVED, "sum(_sample_interval) AS n"];
  const [acts, busy, gangsDoc, knownDoc, rulesDoc, sitesDoc] = await Promise.all([
    sql(
      env,
      `SELECT index1 AS ip, blob2 AS kind, blob20 AS sent, double14 AS place, double15 AS shown, double13 AS net, double6 AS lure, ${n}, max(${t}) AS last ${from} ` +
        `AND (double14 > 0 OR double6 = 20 OR blob2 = 'exploit' OR blob20 LIKE '%|typed command%' OR blob20 LIKE '%|import|try %') GROUP BY ip, kind, sent, place, shown, net, lure ORDER BY last DESC LIMIT ${WANTED.acts}`
    ),
    sql(env, `SELECT index1 AS ip, count(DISTINCT blob2) AS kinds, ${n} ${from} GROUP BY ip ORDER BY kinds DESC, n DESC LIMIT 200`),
    readShown(env, KEYS.gangs),
    readKnown(env),
    readDoc(env, KEYS.rules),
    readDoc(env, KEYS.sites),
  ]);
  // Its campaigns have other numbers than those of this account, so those won't do.
  if (both && !wholeOf(env, gangsDoc)) return "not now, the campaigns of all accounts come first";
  const campaigns = normalizeGangs(gangsDoc);
  const { gangs } = campaigns;
  const verdicts = new Map();
  for (const b of normalizeKnown(knownDoc).bots) if (b.role !== "network") for (const [ip, [verdict]] of Object.entries(b.ips)) verdicts.set(ip, verdict);
  const dismissed = new Set(normalizeRules(rulesDoc).dismissed);
  const gangOf = new Map(gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, `campaign-${g.id}`])));
  // One that is who it says it is, never. One that says so and cannot be checked, only
  // when it did what no honest one would.
  const isKnown = (ip, crossed) => verdicts.get(ip) === "real" || (!crossed && verdicts.has(ip) && verdicts.get(ip) !== "fake");
  const skip = (ip, crossed) => isIgnored(env, ip) || isKnown(ip, crossed) || dismissed.has(decisionOf(gangOf.get(ip) || ip));
  const ips = [...new Set([...acts.map((r) => String(r.ip)).slice(0, 1000), ...gangs.flatMap((g) => Object.keys(g.members)), ...busy.map((r) => String(r.ip))])].filter((ip) => ADDRESS.test(ip) && !skip(ip, true)).slice(0, WANTED.addresses);
  const companies = companiesIn(sitesDoc);
  const room = companies.length ? `if(${hostsSql(companies.map((s) => s.host))}, 1, 0) AS inside, blob2 AS kind, ${PORTAL_SQL} AS portal, ` : "";
  const rows = ips.length
    ? await sql(
        env,
        `SELECT index1 AS ip, ${room}intDiv(toUInt32(timestamp), 86400) AS day, blob5 AS asn, blob6 AS org, blob7 AS country, ${n}, sum(double2 * _sample_interval) AS ms, max(double7) AS flags, max(${t}) AS last ` +
          `${from} AND index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, ${room && "inside, kind, portal, "}day, asn, org, country ORDER BY last DESC LIMIT ${WANTED.rows}`
      )
    : [];
  const found = rank({ acts, rows: rows.map((r) => ({ ...r, room: Number(r.inside) ? roomFor(r.kind, r.portal) : "" })), gangs, skip }, seconds);
  // The campaign that one is part of now, when it was none of its own or had another number.
  const joined = ({ gang, ip }) => {
    const now = gang ? gangBy(campaigns, gang) : gangs.find((g) => Object.hasOwn(g.members, ip));
    return now && now.id !== gang ? now : null;
  };
  const held = await readDocForChange(env, shownKey(env, KEYS.wanted));
  const doc = merge(both ? wholeOf(env, held) : held, found, seconds, ({ id, gang, ip }) =>
    dismissed.has(decisionOf(id)) ? "You took it off the list" : joined({ gang, ip }) ? `Is part of ${gangName(joined({ gang, ip }))} now` : ip && verdicts.get(ip) === "real" ? "Turned out to be a known service" : ""
  );
  if (both) {
    const seen = await seenIn(env, doc.list.filter((e) => e.ip).map((e) => e.ip));
    for (const e of doc.list) e.in = e.gang ? (gangs.find((g) => g.id === e.gang) || {}).in || [] : allOf(seen, [e.ip]);
    doc.all = madeFrom(env);
  }
  await writeDoc(env, shownKey(env, KEYS.wanted), doc);
  return `${doc.list.length} on the list, from ${acts.length} and ${rows.length} rows`;
}

// ---- the page ------------------------------------------------------------------------

export function drawWanted(value, { here, token, bot = "", base = "", may = {}, off = new Set(), gangs = null, accounts = () => "", now = Math.floor(Date.now() / 1000) }) {
  const doc = normalizeWanted(value);
  const list = doc.list.filter((e) => !off.has(decisionOf(e.id))).slice(0, WANTED.shown);
  const looked = doc.at ? ` Last worked out ${when(doc.at, "minute")}.` : "";
  const lead = `<p class="lead">The ${WANTED.shown === list.length ? "ten " : ""}most dangerous visitors of the last ${WANTED.days} days, and why each one is on the list. The points are for what it did here, not for how loud it was.</p>`;
  // The number on its own page. A campaign's is kept with it. An address's is worked out
  // when somebody looks, so the page asks for it (SCORES_JS): it is never another one.
  const scores = new Map(normalizeGangs(gangs).gangs.filter((g) => !g.old).map((g) => [g.id, g.score]));
  const scoreOf = (e, after = "") => (e.gang ? (scores.has(e.gang) ? scores.get(e.gang) + after : "–") : bot ? `<span data-score="${esc(linkTo(e))}"${after && ` data-after="${after}"`}>...</span>` : "–");
  const nameOf = (e) => (e.gang ? e.name || `Campaign ${e.gang}` : e.ip);
  const linkTo = (e) => (e.gang ? `${bot}?campaign=${e.gang}` : `${bot}?ip=${encodeURIComponent(e.ip)}`);
  const named = (e) => (bot ? `<a href="${linkTo(e)}">${esc(nameOf(e))}</a>` : esc(nameOf(e)));
  const what = (e) => (e.gang ? `Campaign, ${times(e.addresses, "address", "addresses")}` : ["One address", ...e.from.filter(Boolean)].join(", ")) + (accounts(e.in) && ` · ${accounts(e.in)}`);
  const isNew = (move) => (move && (move.word === "New" || move.word === "Back") ? ` <span class="badge">${move.word}</span>` : "");
  const buttons = (e) =>
    [bot ? `<a class="btn" href="${linkTo(e)}">Open its page</a>` : "", may.feed && e.gang ? `<a class="btn" href="${base}/feed?what=block&amp;campaign=${e.gang}" download>Block list</a>` : ""].filter(Boolean).join("");
  const poster = (e, i) =>
    card(
      `Wanted · No. ${i + 1}`,
      `<div class="big">${esc(nameOf(e))}${isNew(movement(e.id, i + 1, doc.weeks, now))}</div><p>${esc(what(e))}.</p>` +
        `<dl class="facts"><dt>Wanted for</dt><dd>${e.reasons.map(esc).join("<br>")}</dd><dt>Points</dt><dd>${e.danger}</dd><dt>Threat score</dt><dd>${scoreOf(e, e.gang ? " of 100, the highest among its addresses" : " of 100")}</dd><dt>Time wasted</dt><dd>${duration(e.ms)}</dd><dt>Last seen</dt><dd>${when(e.last, "minute")}, ${nowOf(e, now).toLowerCase()}</dd></dl>` +
        `<p class="line">${buttons(e)}</p>`,
      "poster"
    );
  const row = (e, i) => {
    const move = movement(e.id, i + 1, doc.weeks, now);
    const cells = [
      { html: String(i + 1), sort: i + 1 },
      may.unwant ? { html: `<details><summary>${esc(nameOf(e))}</summary></details><span class="sub">${esc(what(e))}</span>`, sort: nameOf(e) } : { html: `${named(e)}<br><span class="sub">${esc(what(e))}</span>`, sort: nameOf(e) },
      move ? { html: isNew(move).trim() || move.word, sort: move.by } : { html: "–", sort: "" },
      numCell(e.danger),
      { html: scoreOf(e), sort: scores.has(e.gang) ? scores.get(e.gang) : "" },
      cell(e.reasons.slice(0, 2).join(". ")),
      { html: nowOf(e, now), sort: e.last },
      { html: duration(e.ms), sort: e.ms },
    ];
    if (may.unwant) {
      cells.more =
        `<div><dl class="facts"><dt>Wanted for</dt><dd>${e.reasons.map(esc).join("<br>")}</dd></dl><div class="line">${buttons(e)}` +
        `<form method="post" action="${here}"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="do" value="unwant"><input type="hidden" name="id" value="${esc(e.id)}"><button type="submit">Not wanted</button></form></div>` +
        `<p class="note">Not wanted takes it off this list for good. Nothing else changes, and the Learning page can put it back.</p></div>`;
    }
    return cells;
  };
  const main = list.length
    ? `<div class="grid posters">${list.slice(0, 3).map(poster).join("")}</div><div class="grid">` +
      card(
        "The list",
        table(
          "wanted",
          "most-wanted",
          [{ name: "No.", num: true, sorted: "ascending" }, { name: "Who" }, { name: "This week", desc: true, spare: 2 }, { name: "Points", num: true }, { name: "Threat score", num: true }, { name: "Wanted for", wide: true }, { name: "Now", desc: true }, { name: "Time wasted", key: "Time wasted (ms)", num: true, spare: 1 }],
          list.map(row)
        ) + note(`A campaign counts as one entry. Verified crawlers, known services and your own addresses are never on the list. An address may be a hacked or a shared machine, so this says what was done from it, not who sits there. The threat score is the one on its own page, of 100. A campaign has the highest one among its addresses.${looked}`),
        "full"
      )
    : `<div class="grid">${card("Nobody yet", `<p>Nobody has done anything dangerous enough so far. The list is worked out every three hours.${looked}</p>`, "full")}`;
  return (
    lead +
    main +
    `</div><div class="grid last">` +
    card(
      "What gives points",
      table("points", "points", [{ name: "What it did", wide: true }, { name: "Up to", num: true, sorted: true }], POINTS.map(([, name, most]) => [cell(name), numCell(most)])) +
        note("It fades: what happened this week counts in full, last week two thirds, the week before a third, and older things a sixth. Being loud alone gives 5 at most. The points only put this list in order. How bad an address looks overall, also by what others say about it, is its threat score."),
      doc.gone.length ? "" : "full"
    ) +
    (doc.gone.length
      ? card(
          "Fell off the list this week",
          table("gone", "fell-off", [{ name: "Who" }, { name: "Was No.", num: true }, { name: "Why it left" }, { name: "When", key: "When (UTC)", x: "t", desc: true, sorted: true }], doc.gone.map((e) => [{ html: named(e), sort: nameOf(e) }, numCell(e.was), cell(e.why), { html: when(e.at, "minute"), sort: e.at }]))
        )
      : "") +
    `</div>`
  );
}
// Fills in the threat scores of single addresses, from what the hover card on Activity
// shows (peek() in bot.js). Two at a time, as each is a few questions to the database.
const SCORES_JS = `
{
const spots = new Map();
for (const el of document.querySelectorAll("[data-score]")) spots.set(el.dataset.score, [...(spots.get(el.dataset.score) || []), el]);
const waiting = [...spots];
const next = async () => {
  for (let one = waiting.shift(); one; one = waiting.shift()) {
    let score = "";
    try {
      const res = await fetch(one[0] + "&peek=1", { credentials: "same-origin" });
      const n = !res.redirected && res.ok && new DOMParser().parseFromString(await res.text(), "text/html").querySelector(".ring .n");
      if (n && /^\\d{1,3}$/.test(n.textContent)) score = n.textContent;
    } catch {}
    for (const el of one[1]) {
      el.textContent = score ? score + (el.dataset.after || "") : "–";
      const cell = el.closest("td");
      if (cell) cell.dataset.v = score;
    }
  }
};
next();
next();
}
`;
export const WANTED_JS = REPORT_JS + SCORES_JS;
export const WANTED_CSS =
  `.posters{margin:0 0 1.25rem}.last{margin:1.25rem 0 0}.poster{display:flex;flex-direction:column}.poster .big{font-size:1.6rem;white-space:normal;overflow-wrap:anywhere;margin:0 0 .5rem}.poster .big .badge{font-size:.55em;vertical-align:middle}.poster .line{flex-wrap:wrap;margin-top:auto}` +
  `#wanted td .sub{margin:0;font-size:14px}.scroll:has(#wanted){max-height:none}`;

export async function wanted(request, env, ctx) {
  const pages = dashboardPages(ctx.base);
  const here = pages.wanted;
  const role = ctx.session.role || "owner";
  let failure = "";
  if (ctx.form && isTogether(env)) failure = "Choose This account first. What you take off is taken off the list of this account.";
  else if (ctx.form) {
    try {
      const { rules, error } = applyAction(await readDocForChange(env, KEYS.rules), { do: "dismiss", id: ID.test(ctx.form.get("id") || "") ? decisionOf(ctx.form.get("id")) : "" }, Date.now());
      if (!error) {
        await writeDoc(env, KEYS.rules, rules);
        return new Response(null, { status: 303, headers: { location: here, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
      failure = "That one is not on the list any more.";
    } catch {
      failure = "This could not be saved just now. Try again in a moment.";
    }
  }
  const [doc, rulesDoc, gangs] = await Promise.all([KEYS.wanted, KEYS.rules, KEYS.gangs].map((key) => readShown(env, key)));
  const off = new Set(normalizeRules(rulesDoc).dismissed);
  const nonce = freshNonce();
  const body =
    heading(ctx.session, ctx.base, "gangs") + views(ctx.base, "wanted", ctx.session.role) + (failure ? `<p class="flash">${esc(failure)}</p>` : "") +
    accountNav(env, here, true) + notYet(env, doc) +
    drawWanted(doc, { accounts: inWords(env), here, token: ctx.token, bot: pages.bot, base: ctx.base, off, gangs, may: { feed: !isTogether(env) && mayOpen(role, "feed"), unwant: !isTogether(env) && mayPress(role, "wanted", "unwant") } }) + `<div id="tip" hidden></div>`;
  return htmlResponse(page("Labyrinth: most wanted", body, { app: ctx.base, css: REPORT_CSS + GANGS_CSS + VIEWS_CSS + WANTED_CSS, script: WANTED_JS, nonce }), failure ? 400 : 200, [secure(nonce, true)]);
}
