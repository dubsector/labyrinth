// Campaigns: addresses that look like the same people at work. The hourly run groups
// them, the Campaigns page shows them and lets the owner name them. A campaign only
// names: it never changes what is trapped.
// (They were called gangs until Dashboard 0.12.0, and still are in here, in the
// stored document and in what is exported, so that nothing recorded changes.)
//
// What two addresses can have in common, strongest first:
//   marker  one used an address or a password that was made for the other
//   list    nearly the same list of paths, where a rare one counts for more
//   order   the same first four paths, in the same order
//   rare    paths hardly anybody else asks for
//   wave    they started and stopped at about the same time
//   tool    the same program: user agent, header names and connection
//   test    they test for a trap with the same kind of name (made-up.js)
//   network neighbors on one small network, each after many files, begun within the hour
//           with the same program or within two minutes with any
// The first three and the last two tie two together; rare needs wave or tool with it. And
// there is spread: one list shared out over many addresses of one provider.
//
// A crew can share one list out over a few machines and come back with new addresses each
// time. Nobody in it is like most of the others then, so two groups are also one when
// everybody in the smaller has a counterpart of their own in the other, at one provider and
// with one program.
//
// Neighbors are otherwise no campaign: strangers rent addresses beside each other too.
//
// The client signature is not used. One tool can show dozens of them.
//
// A scanning service that says who it is, and a search engine, is never part of
// one however many addresses it has: everybody knows who that is. Those have
// a page of their own (known.js).
//
// The groups are kept in one document. One keeps its number and its name as
// members come and go; two that turn out to be one become the older one.
import { esc, page, htmlResponse, secure, heading, freshNonce, views, VIEWS_CSS } from "./shell.js";
import { ARRIVED, COPY_IDS, happened, isTogether, madeFrom, readShown, shownKey, wholeOf, sql as ask, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, datasetOf, missesOf, dashboardPages, KEYS } from "./store.js";
import { addressCell, bigTile, card, note, table, cell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { marksOf, readBadges } from "./badges.js";
import { networkOf } from "./budget.js";
import { shownAs, isCrawler, serviceFor, targetFor, wantedAs } from "./classify.js";
import { score } from "./score.js";
import { switchesOf } from "./outside.js";
import { BY_NAME } from "./explain.js";
import { cisaDates, holesTried } from "./cisa.js";
import { testerOf, TESTERS } from "./made-up.js";
import { agentIn, cleanSigns, DESCRIBED, saysMore, signsOf } from "./signs.js";
import { TOGETHER, namesSince, visitsOf, sameWave, meetingsOf, togetherness, cleanTies, pairOf } from "./together.js";
import { accountNav } from "./accounts.js";
import { allOf, inWords, nameAlike, notYet, readIn, seenIn } from "./all-accounts.js";
import { findKits, kitAfter, kitName, kitsIn, mergeKits, normalizeKits } from "./kits.js";
import { providerFor } from "./providers.js";
import { DATA, LOGIN_SQL, SECRETS, TOOK_PAGES } from "./aims.js";
import { mayOpen, mayPress } from "./people.js";
import { normalizeRules } from "./rules.js";
import { withDecisions } from "./decide.js";

const BREAK_INS = Object.keys(BY_NAME);

const DAY = 86400;
export const WINDOW = 14;
export const GANG_LIMITS = { gangs: 60, members: 60, name: 40, keepDays: 90, leastPaths: 4, pathRows: 3000, addresses: 400, tools: 20, testers: 300, rows: 2000, loud: 25, loudRows: 400, into: 100 };
// Starting points, from 31 hours of one site's probes.
export const TIES = { list: 0.6, rareShare: 0.4, rareOf: 0.05, rareLeast: 3, wave: 900, spreadNetworks: 3, spreadPaths: 3, spreadApart: 0.8, neighborPaths: 10, neighborTime: 3600, neighborSoon: 120, crew: 3, sameList: 0.9, bucket: 80, pairs: 20000 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
export const GANG_WHY = {
  marker: "One used what only another was shown",
  together: "The same things in the same minutes",
  network: "Neighbors on one network",
  provider: "The same provider",
  spread: "One list shared out between them",
  list: "The same paths",
  order: "The same order",
  rare: "Paths hardly anybody else asks for",
  wave: "The same minutes",
  tool: "The same program",
  test: "The same kind of test name",
  // Found by the rules before 0.12.0.
  paths: "Same program, same list of paths",
  hours: "Same program, same provider, same hours",
};
export const LEVELS = { confirmed: "Confirmed", likely: "Likely", possible: "Possible" };
const levelOf = (why) => (why.includes("marker") ? "confirmed" : why.includes("paths") ? "likely" : "possible");
// How far a campaign got, the furthest last. What is stored is the word in front.
export const GOT = {
  asked: "Only asked for files", read: "Read a fake secret", folder: "Opened a bait folder", took: "Took fake data", tried: "Tried to break in",
  key: "Used a planted key", signed: "Signed in", typed: "Typed commands",
};
const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

// A record from another account came later than it happened.
const sql = (env, text) => ask(env, isTogether(env) ? text.replaceAll(ARRIVED, happened(env)) : text);

export function normalizeGangs(doc) {
  const out = { v: 1, next: 1, at: 0, gangs: [], tools: [], testers: {}, signs: {}, ties: [], kits: normalizeKits(null), into: {} };
  if (!doc || typeof doc !== "object") return out;
  out.at = count(doc.at);
  for (const g of Array.isArray(doc.gangs) ? doc.gangs : []) {
    if (!g || typeof g !== "object" || !(count(g.id) > 0) || out.gangs.some((had) => had.id === count(g.id)) || out.gangs.length >= GANG_LIMITS.gangs) continue;
    const members = {};
    for (const [ip, last] of Object.entries(g.members && typeof g.members === "object" ? g.members : {}).slice(0, GANG_LIMITS.members)) if (ADDRESS.test(ip) && count(last)) members[ip] = count(last);
    const words = (list, most) => (Array.isArray(list) ? list : []).slice(0, most).map((w) => clean(w, 200)).filter(Boolean);
    out.gangs.push({
      id: count(g.id), name: clean(g.name, GANG_LIMITS.name), first: count(g.first), last: count(g.last), probes: count(g.probes), ms: count(g.ms), person: g.person === true,
      mark: TESTERS.includes(g.mark) ? g.mark : "", why: words(g.why, 8).filter((w) => Object.hasOwn(GANG_WHY, w)), tools: words(g.tools, 3), providers: words(g.providers, 3), paths: words(g.paths, 5), members,
      level: Object.hasOwn(LEVELS, g.level || "") ? g.level : levelOf(words(g.why, 8)), old: !Object.hasOwn(LEVELS, g.level || ""),
      same: count(g.same), within: count(g.within), score: Math.min(100, count(g.score)),
      // Not there in a document from before 0.69.0, until the next run.
      ...(Object.hasOwn(GOT, g.got || "") ? { got: g.got } : {}), ...(typeof g.sent === "boolean" ? { sent: g.sent } : {}),
      ...(Number.isFinite(g.day) && Number.isFinite(g.eve) ? { day: count(g.day), eve: count(g.eve) } : {}),
      ...(g.came && typeof g.came === "object" ? { came: Object.fromEntries(Object.entries(g.came).filter(([ip, t]) => Object.hasOwn(members, ip) && count(t)).map(([ip, t]) => [ip, count(t)])) } : {}),
      ...(g.met && typeof g.met === "object" && count(g.met.paths) ? { met: { paths: count(g.met.paths), apart: count(g.met.apart), times: Math.max(1, count(g.met.times)) } } : {}),
      ...readIn(g.in),
      waves: g.waves && typeof g.waves === "object" ? { n: count(g.waves.n), gap: count(g.waves.gap), last: count(g.waves.last) } : { n: 0, gap: 0, last: 0 },
    });
  }
  for (const t of Array.isArray(doc.tools) ? doc.tools.slice(0, GANG_LIMITS.tools) : []) {
    if (t && typeof t === "object") out.tools.push({ name: clean(t.name, 80), ua: clean(t.ua, 200), addresses: count(t.addresses), networks: count(t.networks), probes: count(t.probes), ms: count(t.ms), last: count(t.last) });
  }
  for (const [ip, mark] of Object.entries(doc.testers && typeof doc.testers === "object" ? doc.testers : {}).slice(0, GANG_LIMITS.testers)) if (ADDRESS.test(ip) && TESTERS.includes(mark)) out.testers[ip] = mark;
  out.signs = cleanSigns(doc.signs, (ip) => ADDRESS.test(ip), GANG_LIMITS.testers);
  out.ties = cleanTies(doc.ties);
  out.kits = normalizeKits(doc.kits);
  // Whether the probes of its campaigns were counted for each address by itself.
  if (doc.counted === true) out.counted = true;
  out.next = Math.max(count(doc.next), 1, ...out.gangs.map((g) => g.id + 1));
  // { number: the number it goes by now }, of those that turned out to be part of another.
  const ids = new Set(out.gangs.map((g) => g.id));
  const into = Object.entries(doc.into && typeof doc.into === "object" ? doc.into : {}).filter(([id, to]) => /^\d{1,9}$/.test(id) && !ids.has(Number(id)) && ids.has(count(to)));
  out.into = Object.fromEntries(into.slice(-GANG_LIMITS.into).map(([id, to]) => [id, count(to)]));
  return out;
}

// The campaign that goes by this number, also when the number became part of another one.
//   doc  as normalizeGangs() gives it
export const gangBy = (doc, id) => doc.gangs.find((g) => g.id === id) || doc.gangs.find((g) => g.id === doc.into[id]) || null;

// Which of the two scanners an address is, by the names it tested with.
//   rows { ip, path }
export function testersIn(rows) {
  const out = {};
  for (const r of rows) {
    const mark = testerOf(r.path);
    if (mark && ADDRESS.test(String(r.ip))) out[r.ip] = mark;
  }
  return out;
}
// The same on the rows of a page: what such an address is called where nothing
// else says which tool it is.
export function nameTesters(rows, doc) {
  const { testers, signs } = normalizeGangs(doc);
  for (const r of rows || []) {
    const ip = String(r.ip);
    if (!r.tool && Object.hasOwn(testers, ip)) Object.assign(r, { tool: testers[ip], tester: true });
    else if (Object.hasOwn(signs, ip) && saysMore(signs[ip].tool, r.tool)) Object.assign(r, { was: r.tool || "", tool: signs[ip].tool, tester: true });
  }
}

// What gives away a tool that hides (signs.js): the made-up addresses and the
// order of the API addresses are mostly among the misses, the rest among the probes.
async function signsNow(env, { nets, paths }) {
  const asks = await sql(
    env,
    `SELECT index1 AS ip, blob1 AS path, min(toUnixTimestamp(timestamp)) AS first FROM ${missesOf(env)} WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)} ` +
      `AND (blob1 LIKE '%/ph4-%' OR blob1 IN (${DESCRIBED.map((path) => `'${path}'`).join(", ")})) GROUP BY ip, path ORDER BY first DESC LIMIT 2000`
  ).catch((err) => void console.log("labyrinth", "gangs: the signs of tools could not be read:", String(err && err.message)) || []);
  // Whoever came with something that had been found here, or read about the API. Asked for
  // by itself, as the newest visitors alone would leave out one that came yesterday.
  const where = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)}`;
  const failed = (err) => void console.log("labyrinth", "gangs: who acted on what it read could not be told:", String(err && err.message)) || [];
  const acted = (await sql(env, `SELECT index1 AS ip, sum(_sample_interval) AS n ${where} AND (double6 > 0 OR double14 > 0 OR (blob2 = 'rest' AND (blob1 LIKE '%openapi%' OR blob1 LIKE '%swagger%' OR blob1 LIKE '%api-docs%'))) GROUP BY ip ORDER BY n DESC LIMIT 300`).catch(failed))
    .map((r) => String(r.ip)).filter((ip) => ADDRESS.test(ip));
  // Only one that looks like several programs is looked at closely, and no known service.
  const faces = acted.length ? await sql(env, `SELECT index1 AS ip, blob4 AS ua, count(DISTINCT blob12) AS prints ${where} AND index1 IN (${acted.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, ua ORDER BY prints DESC LIMIT 2000`).catch(failed) : [];
  const services = new Set(faces.filter(isKnown).map((r) => String(r.ip)));
  const prints = new Map();
  for (const r of faces) prints.set(String(r.ip), (prints.get(String(r.ip)) || 0) + count(r.prints));
  const close = acted.filter((ip) => !services.has(ip) && prints.get(ip) > 1).sort((x, y) => prints.get(y) - prints.get(x)).slice(0, 20);
  const agents = new Map();
  if (close.length) {
    const rows = await sql(
      env,
      `SELECT index1 AS ip, toUnixTimestamp(timestamp) AS t, blob3 AS tool, blob4 AS ua, blob14 AS headers, blob1 AS path, blob2 AS kind, blob12 AS sig, double14 AS used, double6 AS lure, double7 AS flags, double3 AS stayed FROM ${datasetOf(env)} ` +
        `WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)} AND index1 IN (${close.map((ip) => `'${ip}'`).join(", ")}) ORDER BY t DESC LIMIT 4000`
    ).catch((err) => void console.log("labyrinth", "gangs: what each one did could not be read:", String(err && err.message)) || []);
    for (const ip of close) {
      const found = agentIn(rows.filter((r) => String(r.ip) === ip));
      if (found) agents.set(ip, found);
    }
  }
  return signsOf({ asks: [...asks, ...paths], wears: new Set(nets.filter((r) => r.tool === "openhack-like").map((r) => String(r.ip))), agents });
}

const isKnown = (r) => isCrawler(r.ua) || serviceFor(r.ua) !== "";
const MADE_UP = "Nuclei-style fake browser";

// Everything recorded about each address, in one place:
//   nets    { ip, ua, names, http, asn, n, ms, first, last }
//   paths   { ip, path, first }
// tools are all it used, by user agent and header names. tool is the first of them, with how it
// connected, which changes with whether a site was asked over plain HTTP. It is "" for one that
// used more than one user agent, and none counts as one once it is a tenth.
function addressesOf(nets, paths) {
  const known = new Set(nets.filter(isKnown).map((r) => String(r.ip)));
  const by = new Map();
  for (const r of nets) {
    const ip = String(r.ip);
    if (!ADDRESS.test(ip) || known.has(ip)) continue;
    if (!by.has(ip)) by.set(ip, { ip, net: networkOf(ip), asn: String(r.asn || ""), ua: "", tool: "", first: Infinity, last: 0, asked: new Map(), order: [], n: 0, blank: 0, many: false, tools: new Set() });
    const a = by.get(ip);
    const n = Number(r.n) || 1;
    a.n += n;
    if (!r.ua) a.blank += n;
    else {
      a.tools.add([r.ua, r.names || ""].join("\n"));
      if (!a.ua) Object.assign(a, { ua: String(r.ua), tool: [r.ua, r.names || "", r.http || ""].join("\n") });
      else if (String(r.ua) !== a.ua) a.many = true;
    }
    a.first = Math.min(a.first, Number(r.first));
    a.last = Math.max(a.last, Number(r.last));
  }
  // A few requests without a user agent say nothing about the others. Many are a program of their own.
  for (const a of by.values()) if (a.many || a.blank * 10 > a.n) a.tool = "";
  for (const r of paths) {
    const a = by.get(String(r.ip));
    if (!a) continue;
    const path = String(r.path);
    a.asked.set(path, Math.min(a.asked.has(path) ? a.asked.get(path) : Infinity, Number(r.first) || 0));
  }
  for (const a of by.values()) a.order = [...a.asked].sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1)).map(([path]) => path);
  return by;
}

const neighborly = (a) => a.asked.size >= TIES.neighborPaths;
const begunWithin = (seconds, mine, theirs) => mine.some((a) => theirs.some((b) => Math.abs(a.first - b.first) <= seconds));

// What ties two addresses together, as a list of the names in GANG_WHY.
function tiesOf(a, b, { weight, rare, visits, met, came }) {
  const out = [];
  const [short, long] = a.asked.size <= b.asked.size ? [a, b] : [b, a];
  let shared = 0;
  let few = 0;
  for (const path of short.order) {
    if (!long.asked.has(path)) continue;
    shared += weight.get(path);
    if (rare.has(path)) few++;
  }
  if (short.asked.size >= GANG_LIMITS.leastPaths && shared / (a.total + b.total - shared) >= TIES.list) out.push("list");
  if (short.order.length >= GANG_LIMITS.leastPaths && short.order.slice(0, GANG_LIMITS.leastPaths).every((path, i) => long.order[i] === path)) out.push("order");
  if (few >= 2 && few >= TIES.rareShare * short.asked.size) out.push("rare");
  if (Math.abs(a.first - b.first) <= TIES.wave && Math.abs(a.last - b.last) <= TIES.wave || sameWave(visits.get(a.ip), visits.get(b.ip), TIES.wave)) out.push("wave");
  if (a.tool && a.tool === b.tool) out.push("tool");
  if (a.mark && a.mark === b.mark) out.push("test");
  if (met && met.ok) out.push("together");
  // Of two with the same program an hour will do. A provider full of bots has strangers at
  // work within any hour, but hardly within the same two minutes. When a new name draws
  // everybody at once they are, so there only the first time each came counts, unless
  // something else speaks for it.
  if (a.net === b.net && neighborly(a) && neighborly(b)) {
    const first = (x) => ({ first: Math.min(x.first, came.get(x.ip) || Infinity) });
    const starts = (x) => [first(x), x, ...(visits.get(x.ip) || [])];
    const soon = out.some((w) => w !== "wave") ? begunWithin(TIES.neighborSoon, starts(a), starts(b)) : begunWithin(TIES.neighborSoon, [first(a)], [first(b)]);
    if (soon || (out.includes("tool") && begunWithin(TIES.neighborTime, starts(a), starts(b)))) out.push("network");
  }
  if (a.asn && a.asn === b.asn && (out.includes("together") || out.includes("test"))) out.push("provider");
  return out;
}
// Many who do not know each other test with the same scanner, so its names only
// count beside something else.
const tied = (why, met) => why.includes("marker") || why.includes("together") || why.includes("network") || (why.includes("test") && (Boolean(met) || why.includes("wave") || why.includes("provider"))) || why.includes("list") || why.includes("order") || (why.includes("rare") && (why.includes("wave") || why.includes("tool")));
const under = () => {
  const map = new Map();
  return { map, add: (key, ip) => (map.has(key) ? map.get(key).add(ip) : map.set(key, new Set([ip]))) };
};

// Which addresses belong together: [{ ips, why, level, same, within }]. same is
// how many paths they all asked for, within how many seconds apart they began.
//   used { ip, token }, issued { ip, token }, testers { ip: mark }; the rest as in addressesOf
//   steps { ip, site, path, at } of the last two days, since: when each name began,
//   held: what earlier runs found (together.js), ties: a list to put what is to be
//   remembered in
export function findGangs({ nets = [], paths = [], used = [], issued = [], testers = {}, steps = [], since = new Map(), held = [], ties = [], came = new Map() }) {
  const all = addressesOf(nets, paths);
  for (const a of all.values()) a.mark = Object.hasOwn(testers, a.ip) ? testers[a.ip] : "";
  const often = new Map();
  for (const a of all.values()) for (const path of a.order) often.set(path, (often.get(path) || 0) + 1);
  const many = [...all.values()].filter((a) => a.order.length).length;
  const weight = new Map([...often].map(([path, n]) => [path, Math.log((many + 1) / n)]));
  const rare = new Set([...often].filter(([, n]) => n <= Math.max(TIES.rareLeast, TIES.rareOf * many)).map(([path]) => path));
  for (const a of all.values()) a.total = a.order.reduce((sum, path) => sum + weight.get(path), 0);

  const seenBy = visitsOf(steps.filter((s) => all.has(String(s.ip))));
  const visits = new Map();
  for (const v of seenBy.all) visits.set(v.ip, [...(visits.get(v.ip) || []), v]);
  const meetings = meetingsOf(seenBy.steps);
  const before = new Map(held.map((t) => [t.pair, t]));
  const together = new Map();
  for (const pair of new Set([...meetings.keys(), ...before.keys()])) {
    const [a, b] = pair.split("|").map((ip) => all.get(ip));
    if (a && b) together.set(pair, togetherness(meetings.get(pair), { sameProvider: Boolean(a.asn) && a.asn === b.asn, rare, since, held: before.get(pair) || null }));
  }

  // Comparing everybody with everybody is too much work, so only those are
  // compared that share one of their rarest paths, or began the same way.
  const near = under();
  for (const a of all.values()) {
    const rarest = a.order.filter((path) => often.get(path) > 1).sort((x, y) => often.get(x) - often.get(y) || (x < y ? -1 : 1)).slice(0, 3);
    for (const path of rarest) near.add(path, a.ip);
    if (a.order.length >= GANG_LIMITS.leastPaths) near.add(a.order.slice(0, GANG_LIMITS.leastPaths).join("\n"), a.ip);
  }
  for (const a of all.values()) if (a.mark) near.add(`test\n${a.mark}`, a.ip);
  for (const a of all.values()) if (neighborly(a)) near.add(`network\n${a.net}`, a.ip);
  // Only a token somebody used: being shown one is no sign of anything.
  const tokens = under();
  for (const r of used) if (r.token && all.has(String(r.ip))) tokens.add(r.token, String(r.ip));
  for (const r of issued) if (tokens.map.has(r.token) && all.has(String(r.ip))) tokens.add(r.token, String(r.ip));

  const links = new Map();
  const why = (a, b) => (links.get(a) && links.get(a).get(b)) || null;
  const tie = (a, b, list) => {
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!links.has(from)) links.set(from, new Map());
      links.get(from).set(to, list);
    }
  };
  const pairs = [];
  let compared = 0;
  const each = (keyed, then) => {
    for (const set of keyed.values()) {
      const ips = [...set].slice(0, TIES.bucket);
      for (let i = 0; i < ips.length; i++) for (let j = i + 1; j < ips.length; j++) then(ips[i], ips[j]);
    }
  };
  const compare = (a, b, proof) => {
    if (why(a, b) || compared >= TIES.pairs) return;
    compared++;
    const met = together.get(pairOf(a, b)) || null;
    const list = [...(proof ? ["marker"] : []), ...tiesOf(all.get(a), all.get(b), { weight, rare, visits, met, came })];
    if (!tied(list, met)) return void (proof || tie(a, b, []));
    tie(a, b, list);
    pairs.push([a, b, list]);
  };
  each(tokens.map, (a, b) => compare(a, b, true));
  for (const [pair, met] of together) if (met.ok) compare(...pair.split("|"), false);
  each(near.map, (a, b) => compare(a, b, false));

  // Best tied first. One joins a group only if it is tied to half of it or
  // more, so that one weak tie cannot chain strangers together.
  const strong = ([, , list]) => (list.includes("marker") ? 2 : ["list", "order", "together"].some((w) => list.includes(w)) ? 1 : 0);
  pairs.sort((x, y) => strong(y) - strong(x) || y[2].length - x[2].length);
  const inGroup = new Map();
  const groupOf = (ip) => inGroup.get(ip) || [ip];
  const fits = (from, to) => from.every((a) => to.filter((b) => (why(a, b) || []).length).length * 2 >= to.length);
  // A group is only ever replaced, so two that did not fit never will.
  const apart = new Map();
  for (let round = 0; round < 2; round++) {
    for (const [a, b] of pairs) {
      const [g, h] = [groupOf(a), groupOf(b)];
      if (g === h || g.length + h.length > GANG_LIMITS.members || (apart.has(g) && apart.get(g).has(h))) continue;
      if (!fits(g, h) || !fits(h, g)) {
        for (const [one, other] of [[g, h], [h, g]]) apart.set(one, (apart.get(one) || new Set()).add(other));
        continue;
      }
      const both = [...g, ...h];
      for (const ip of both) inGroup.set(ip, both);
    }
  }

  // A crew that shares its list out over a few machines and comes back with new addresses:
  // each address has the list of one in every wave, and began with one of every share. It is
  // never tied to half of them. So two groups of one provider are one as well when each in
  // the smaller has somebody of its own in the other, and half of the other has somebody too.
  // Strangers at one provider ask for much of the same popular lists. So all of both have to
  // use one program, and somebody of its own is one with the same list, one that asked for the
  // same paths that hardly anybody else does, or a neighbor that began within the same minutes.
  // Two that share none of their three rarest paths were not compared yet.
  const paired = (a, b) => {
    const [x, y] = [all.get(a), all.get(b)];
    if (!x.asn || x.asn !== y.asn) return false;
    compare(a, b, false);
    const list = why(a, b) || [];
    if (list.includes("rare")) return true;
    if (list.includes("network") && Math.abs(x.first - y.first) <= TIES.neighborSoon) return true;
    return x.order.filter((path) => y.asked.has(path)).length >= TIES.sameList * Math.max(x.order.length, y.order.length);
  };
  const matched = (small, large) => {
    const both = [...small, ...large].map((ip) => all.get(ip));
    if (both.some((a) => !a.tool) || ![...both[0].tools].some((tool) => both.every((a) => a.tools.has(tool)))) return false;
    if (small.length < TIES.crew || large.filter((b) => small.some((a) => paired(a, b))).length * 2 < large.length) return false;
    const of = new Map();
    const place = (a, tried) =>
      large.some((b) => {
        if (tried.has(b) || !paired(a, b)) return false;
        tried.add(b);
        if (of.has(b) && !place(of.get(b), tried)) return false;
        of.set(b, a);
        return true;
      });
    return small.every((a) => place(a, new Set()));
  };
  const crewed = new Set();
  for (let more = true; more; ) {
    more = false;
    const tried = new Map();
    for (const [a, b] of pairs) {
      const [g, h] = [groupOf(a), groupOf(b)];
      if (g === h || g.length + h.length > GANG_LIMITS.members || (tried.has(g) && tried.get(g).has(h))) continue;
      for (const [one, other] of [[g, h], [h, g]]) tried.set(one, (tried.get(one) || new Set()).add(other));
      if (!(g.length <= h.length ? matched(g, h) : matched(h, g))) continue;
      const both = [...g, ...h];
      for (const ip of both) inGroup.set(ip, both);
      for (const old of [g, h]) crewed.delete(old);
      crewed.add(both);
      more = true;
    }
  }

  const out = [];
  const networks = (ips) => new Set(ips.map((ip) => all.get(ip).net)).size;
  const facts = (ips) => {
    const [head, ...rest] = ips.map((ip) => all.get(ip));
    const firsts = ips.map((ip) => all.get(ip).first);
    return { same: head.order.filter((path) => rest.every((a) => a.asked.has(path))).length, within: Math.max(...firsts) - Math.min(...firsts) };
  };
  for (const ips of new Set(inGroup.values())) {
    // What most of its pairs have in common is what is said about it.
    const seen = {};
    let n = 0;
    for (let i = 0; i < ips.length; i++) {
      for (let j = i + 1; j < ips.length; j++) {
        n++;
        for (const w of why(ips[i], ips[j]) || []) seen[w] = (seen[w] || 0) + 1;
      }
    }
    const held = Object.keys(GANG_WHY).filter((w) => (w === "marker" ? seen[w] : seen[w] * 2 >= n));
    const best = Object.keys(GANG_WHY).filter((w) => seen[w]);
    let signs = held.length ? held : best.slice(0, 1);
    // In a crew it is what most of them have in common with somebody in it. Where each has
    // only its share of the list, that is said instead.
    let list = 0;
    if (crewed.has(ips)) {
      // One used what another was shown is proof however few did. And they began together only
      // within a wave, which is not when the whole crew did.
      signs = best.filter((w) => w === "marker" || w !== "wave" && ips.filter((ip) => ips.some((to) => to !== ip && (why(ip, to) || []).includes(w))).length * 2 >= ips.length);
      const asked = ips.flatMap((ip) => all.get(ip).order);
      const apart = new Set(asked).size;
      if (signs.includes("list") && apart * ips.length >= 2 * asked.length) {
        list = apart;
        signs[signs.indexOf("list")] = "spread";
      }
    }
    // Neighbors that share a list too, but began hours apart, are held by those that did not.
    const near = networks(ips) < 2;
    if (near && !seen.network) continue;
    if (near && !signs.includes("network")) signs.push("network");
    // How close they were, as most of them were, and how often at the most.
    const met = [];
    for (let i = 0; i < ips.length; i++) for (let j = i + 1; j < ips.length; j++) {
      const one = (why(ips[i], ips[j]) || []).includes("together") && together.get(pairOf(ips[i], ips[j]));
      if (one) met.push(one);
    }
    const middle = (name) => met.map((m) => m[name]).sort((a, b) => a - b)[Math.floor(met.length / 2)];
    const close = signs.includes("together") && met.length ? { paths: middle("paths"), apart: middle("apart"), times: Math.max(...met.map((m) => m.times)) } : null;
    const others = signs.filter((w) => !["together", "network", "provider", "wave"].includes(w));
    const sure = Boolean(close) && (others.length > 0 || met.filter((m) => m.sure).length * 2 >= met.length || (ips.length >= 4 && ips.every((ip) => ips.filter((to) => (why(ip, to) || []).includes("together")).length >= 3)));
    const mark = signs.includes("test") ? TESTERS.find((name) => ips.filter((ip) => all.get(ip).mark === name).length * 2 >= ips.length) || "" : "";
    out.push({ ips, why: signs, mark, level: signs.includes("marker") ? "confirmed" : sure || (["list", "spread", "test"].some((w) => signs.includes(w)) && signs.length > 1) || (signs.includes("network") && signs.some((w) => !["network", "wave"].includes(w))) ? "likely" : "possible", ...facts(ips), ...(list ? { same: list } : {}), ...(close ? { met: close } : {}) });
  }

  // One list shared out: many addresses of one provider with one program, in
  // the same minutes, a few paths each and hardly any of them twice.
  const crews = under();
  for (const a of all.values()) if (a.tool && a.asn && a.order.length && a.order.length <= TIES.spreadPaths && !inGroup.has(a.ip)) crews.add(`${a.asn}\n${a.tool}`, a.ip);
  for (const set of crews.map.values()) {
    const line = [...set].map((ip) => all.get(ip)).sort((a, b) => a.first - b.first);
    while (line.length) {
      const start = line[0].first;
      const crew = line.filter((a) => a.last - start <= TIES.wave).slice(0, GANG_LIMITS.members);
      if (!crew.length) {
        line.shift();
        continue;
      }
      for (const a of crew) line.splice(line.indexOf(a), 1);
      const asked = crew.flatMap((a) => a.order);
      const ips = crew.map((a) => a.ip);
      const apart = new Set(asked).size;
      if (networks(ips) >= TIES.spreadNetworks && apart >= TIES.spreadApart * asked.length) out.push({ ips, why: ["spread", "wave", "tool"], level: "likely", ...facts(ips), same: apart });
    }
  }
  // What to remember of it, the surest and then the newest first.
  ties.push(...[...together].map(([pair, t]) => ({ pair, ...t })).sort((a, b) => b.ok - a.ok || b.at - a.at).slice(0, TOGETHER.kept));
  return out;
}

// The same program on three networks or more, and in no campaign: worth
// knowing, and no sign that they are the same people.
export function findTools({ nets = [], paths = [] }, taken = new Set()) {
  const all = addressesOf(nets, paths);
  const sums = new Map();
  for (const r of nets) {
    const had = sums.get(String(r.ip)) || { n: 0, ms: 0 };
    sums.set(String(r.ip), { n: had.n + count(r.n), ms: had.ms + count(r.ms) });
  }
  const by = under();
  for (const a of all.values()) {
    if (taken.has(a.ip)) continue;
    const name = shownAs("", a.ua);
    if (name === MADE_UP) by.add(name, a.ip);
    else if (a.tool) by.add(a.tool, a.ip);
  }
  const out = [];
  for (const [key, set] of by.map) {
    const mine = [...set].map((ip) => all.get(ip));
    const networks = new Set(mine.map((a) => a.net)).size;
    if (networks < 3) continue;
    const sum = (what) => mine.reduce((total, a) => total + sums.get(a.ip)[what], 0);
    out.push({ name: shownAs("", mine[0].ua), ua: key === MADE_UP ? "" : clean(mine[0].ua, 200), addresses: mine.length, networks, probes: sum("n"), ms: sum("ms"), last: Math.max(...mine.map((a) => a.last)) });
  }
  return out.sort((a, b) => b.probes - a.probes).slice(0, GANG_LIMITS.tools);
}

// When they came: how many times with an hour or more in between, how long
// that usually was, and when the last time began.
function wavesOf(times) {
  const starts = [];
  let before = -Infinity;
  for (const t of times.filter((t) => t > 0).sort((a, b) => a - b)) {
    if (t - before > 3600) starts.push(t);
    before = t;
  }
  const gaps = starts.slice(1).map((t, i) => t - starts[i]).sort((a, b) => a - b);
  return { n: starts.length, gap: gaps[Math.floor(gaps.length / 2)] || 0, last: starts[starts.length - 1] || 0 };
}

// The score of one address from what Labyrinth saw itself (score.js), as far as
// these rows tell.
function openScore({ mine = [], asked = [], used = [], all = null }, gang, now, dates = null) {
  const last = Math.max(0, ...mine.map((r) => count(r.last)));
  const when = (is) => (is ? last : 0);
  return score(
    {
      seen: {
        total: all ? count(all.n) : mine.reduce((sum, r) => sum + count(r.n), 0), last,
        days: new Set(asked.flatMap((r) => [Math.floor(count(r.first) / DAY), Math.floor(count(r.last || r.first) / DAY)])).size,
        after: asked.map((r) => ({ what: targetFor(r.path, r.kind), last })),
        marked: when(used.some((r) => count(r.lure) === 20)), markedOther: gang.why.includes("marker"),
        attack: when(asked.some((r) => r.kind === "exploit")),
        holes: dates ? holesTried({ asked: asked.filter((r) => r.kind === "exploit").map((r) => ({ path: r.path, sent: BREAK_INS.filter((name, i) => count(r[`hole${i}`])).map((name) => `break-in ${name}`)[0], last: count(r.last) })) }, dates) : [],
        login: when(asked.some((r) => count(r.login))),
        person: when(used.some((r) => count(r.flags) & 8)), followed: when(used.some((r) => count(r.flags) & 2)), browser: 0,
      },
      known: null, gang, tor: null, drop: null, abuse: null, shodan: null, network: "",
    },
    now
  ).open;
}

// How far these got, from what each asked for and what each used that was planted.
export function gotTo(asked, used) {
  if (asked.some((r) => count(r.typed))) return "typed";
  if (asked.some((r) => count(r.signed))) return "signed";
  if (asked.some((r) => count(r.planted)) || used.some((r) => count(r.lure) === 20)) return "key";
  if (asked.some((r) => r.kind === "exploit" || count(r.login))) return "tried";
  if (new Set(asked.filter((r) => DATA.includes(r.kind)).map((r) => r.path)).size >= TOOK_PAGES) return "took";
  if (used.some((r) => count(r.lure))) return "folder";
  return asked.some((r) => SECRETS.includes(r.kind) && count(r.stayed)) ? "read" : "asked";
}

// Which addresses gave their tool away, for the kits: proof, or a hint only.
const PROVEN = { openhack: "OpenHack", artex: "Artex", nuclei: "Nuclei", agent: "an AI agent" };
function toolSigns({ nets = [], testers = {}, signs = {} }) {
  const out = new Map();
  const add = (ip, tool, proof) => {
    const name = PROVEN[String(tool).replace(/-like$/, "")];
    if (name) (out.get(ip) || out.set(ip, []).get(ip)).push({ name, proof: proof && !String(tool).endsWith("-like") });
  };
  for (const r of nets) add(String(r.ip), r.tool, true);
  for (const [ip, s] of Object.entries(signs)) add(ip, s.tool, true);
  for (const [ip, mark] of Object.entries(testers)) (out.get(ip) || out.set(ip, []).get(ip)).push({ name: mark, proof: true });
  return out;
}

// What is left of one after members went is only one on two networks or more, or as neighbors.
const stands = ({ members, why }) => new Set(Object.keys(members).map(networkOf)).size > 1 || (why.includes("network") && Object.keys(members).length > 1);

// Which number each one that is gone became part of: the one that has half of its people or more.
function intoAfter(into, had, gangs) {
  const ids = new Set(gangs.map((g) => g.id));
  const now = {};
  for (const [id, ips] of had) {
    if (ids.has(id)) continue;
    const shared = gangs.map((g) => [g.id, ips.filter((ip) => Object.hasOwn(g.members, ip)).length]).sort((a, b) => b[1] - a[1])[0];
    if (shared && shared[1] && shared[1] * 2 >= ips.length) now[id] = shared[0];
  }
  // One that had taken in others can become part of another itself.
  const before = Object.entries(into).map(([id, to]) => [id, ids.has(to) ? to : now[to]]).filter(([, to]) => to);
  return { ...Object.fromEntries(before), ...now };
}

// What is stored after a run: the ones there were, with what was found now.
//   rows.nets  the newest visitors, which may not reach back far
//   rows.sums  what each member did in the whole window, one row for each address.
//              A campaign that is not among the newest is counted from these.
//   rows.looked  whose paths were compared; nobody else can have left a campaign
export function mergeGangs(before, found, rows, rules, now) {
  const doc = normalizeGangs(before);
  const had = doc.gangs.map((g) => [g.id, Object.keys(g.members)]);
  const known = new Set(rows.nets.filter(isKnown).map((r) => String(r.ip)));
  for (const g of doc.gangs) for (const ip of Object.keys(g.members)) if (known.has(ip)) delete g.members[ip];
  const seen = new Map();
  for (const r of rows.nets) seen.set(String(r.ip), Math.max(seen.get(String(r.ip)) || 0, count(r.last)));

  // A group found now goes on under the number it shares the most members with,
  // and each number goes to one group. One that is here now and in another
  // group, or in none, has left.
  const claims = [];
  for (const group of found) for (const g of doc.gangs) {
    const shared = group.ips.filter((ip) => Object.hasOwn(g.members, ip)).length;
    if (shared) claims.push({ group, g, shared });
  }
  claims.sort((a, b) => b.shared - a.shared || a.g.id - b.g.id);
  const became = new Map();
  const taken = new Set();
  for (const { group, g } of claims) {
    if (became.has(group) || taken.has(g)) continue;
    became.set(group, g);
    taken.add(g);
  }
  const grouped = new Set(found.flatMap((group) => group.ips));
  const here = (ip) => seen.has(ip) && (!rows.looked || rows.looked.has(ip));
  for (const g of doc.gangs) for (const ip of Object.keys(g.members)) if (grouped.has(ip) || (taken.has(g) && here(ip))) delete g.members[ip];
  for (const group of found) {
    let gang = became.get(group);
    if (!gang) {
      gang = { id: doc.next++, name: "", first: 0, last: 0, probes: 0, ms: 0, person: false, tools: [], providers: [], paths: [], members: {}, waves: { n: 0, gap: 0, last: 0 }, score: 0 };
      doc.gangs.push(gang);
    }
    Object.assign(gang, { mark: group.mark || "", why: group.why, level: group.level, same: count(group.same), within: count(group.within), old: false });
    if (group.met) gang.met = group.met;
    else delete gang.met;
    for (const ip of group.ips) gang.members[ip] = seen.get(ip) || now;
  }
  // One whose people all went to another is that other one from now on.
  for (const g of doc.gangs) {
    const to = claims.filter((c) => c.g === g).map((c) => became.get(c.group)).find((other) => other && other !== g);
    if (!to || taken.has(g) || stands(g)) continue;
    Object.assign(to.members, g.members);
    to.name = to.name || g.name;
    to.first = Math.min(to.first || g.first, g.first || to.first);
    to.person = to.person || g.person;
    g.members = {};
  }
  // What the rules before 0.12.0 found, and these do not, was mostly chance.
  doc.gangs = doc.gangs.filter((g) => !g.old || g.name || g.why.includes("marker"));

  const most = (list, limit) => {
    const sums = new Map();
    for (const [name, n] of list) if (name) sums.set(name, (sums.get(name) || 0) + n);
    return [...sums].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name]) => clean(name, 200));
  };
  const each = new Map();
  const put = (list, name) => {
    for (const r of list) {
      const ip = String(r.ip);
      if (!each.has(ip)) each.set(ip, { mine: [], asked: [], used: [] });
      each.get(ip)[name].push(r);
    }
  };
  put(rows.nets, "mine");
  put(rows.paths, "asked");
  put(rows.used, "used");
  const sums = rows.sums ? new Map(rows.sums.map((r) => [String(r.ip), r])) : null;
  if (sums) for (const [ip, one] of each) one.all = sums.get(ip) || null;
  const people = new Set(rows.used.filter((r) => Number(r.flags) & 8).map((r) => String(r.ip)));
  const owner = new Map();
  for (const g of doc.gangs) for (const ip of Object.keys(g.members)) owner.set(ip, g);
  const active = new Map();
  for (const r of rows.nets) {
    const g = owner.get(String(r.ip));
    if (!g) continue;
    if (!active.has(g)) active.set(g, []);
    active.get(g).push(r);
  }
  for (const g of doc.gangs) {
    delete g.old;
    const mine = active.get(g) || [];
    const did = sums ? Object.keys(g.members).filter((ip) => sums.has(ip)).map((ip) => sums.get(ip)) : mine;
    // Without the sums, one that is not among the newest says nothing about how much it did.
    if (sums || mine.length) {
      g.probes = did.reduce((sum, r) => sum + count(r.n), 0);
      g.ms = did.reduce((sum, r) => sum + count(r.ms), 0);
      // The last day, and the one before it.
      g.day = did.reduce((sum, r) => sum + count(r.day), 0);
      g.eve = did.reduce((sum, r) => sum + count(r.both), 0) - g.day;
    }
    g.came = g.came || {};
    for (const r of did) {
      if (count(r.first)) g.came[r.ip] = Math.min(g.came[r.ip] || count(r.first), count(r.first));
      g.members[r.ip] = Math.max(g.members[r.ip] || 0, count(r.last));
      g.first = Math.min(g.first || count(r.first), count(r.first));
      g.last = Math.max(g.last, count(r.last));
    }
    g.person = g.person || Object.keys(g.members).some((ip) => people.has(ip));
    // One that has gone quiet keeps what was last known about it.
    if (mine.length) {
      g.tools = most(mine.map((r) => [shownAs(r.tool, r.ua, rules, r.sig || "", r.stack || ""), count(r.n)]), 3);
      g.providers = most(mine.map((r) => [(providerFor(r.asn, r.org) || {}).name || clean(r.org, 80), count(r.n)]), 3);
      const asked = Object.keys(g.members).flatMap((ip) => (each.has(ip) ? each.get(ip).asked : []));
      if (asked.length) {
        g.got = gotTo(asked, Object.keys(g.members).flatMap((ip) => (each.has(ip) ? each.get(ip).used : [])));
        g.sent = asked.some((r) => count(r.payload));
      }
      const paths = most(asked.map((r) => [r.path, count(r.n)]), 5);
      if (paths.length) {
        g.paths = paths;
        g.waves = wavesOf(asked.flatMap((r) => [count(r.first), count(r.last)]));
      }
      const here = new Set(mine.map((r) => String(r.ip)));
      g.score = Math.max(...[...here].map((ip) => openScore(each.get(ip), g, now, rows.dates)));
    }
    // No address is kept longer than the probes it came from.
    g.members = Object.fromEntries(Object.entries(g.members).filter(([, last]) => now - last < GANG_LIMITS.keepDays * DAY).sort((a, b) => b[1] - a[1]).slice(0, GANG_LIMITS.members));
    if (g.came) g.came = Object.fromEntries(Object.entries(g.came).filter(([ip]) => Object.hasOwn(g.members, ip)));
  }
  doc.gangs = doc.gangs.filter((g) => stands(g)).sort((a, b) => b.last - a.last).slice(0, GANG_LIMITS.gangs);
  doc.into = intoAfter(doc.into, had, doc.gangs);
  doc.tools = findTools(rows, new Set(doc.gangs.flatMap((g) => Object.keys(g.members))));
  doc.testers = rows.testers || {};
  doc.signs = rows.signs || {};
  doc.ties = cleanTies(rows.ties, now);
  // The programs behind them, where that is not simply the campaign's own (kits.js).
  const kits = findKits({ nets: rows.nets, paths: rows.paths, gangs: doc.gangs.map((g) => Object.keys(g.members)), known: (ip) => known.has(ip) });
  doc.kits = mergeKits(doc.kits, kits, { now, signs: toolSigns(rows) });
  doc.at = now;
  doc.counted = Boolean(sums);
  return doc;
}

// What each of these addresses did, counted over the whole window.
async function sumsFor(env, ips, { from, n, did }) {
  const parts = [];
  for (let i = 0; i < ips.length; i += 800) parts.push(ips.slice(i, i + 800));
  return (await Promise.all(parts.map((some) => sql(env, `SELECT index1 AS ip, ${n}, ${did} ${from} AND index1 IN (${some.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip LIMIT 800`)))).flat();
}

// The addresses to look at, the newest first, as far as their paths fit in the rows there
// are. One that would need a quarter of them for itself is passed over.
export function whoFits(ips, sizes, rows = GANG_LIMITS.pathRows - 1) {
  let left = rows;
  return ips.filter((ip) => (sizes.get(ip) || 0) <= Math.min(left, rows / 4) && ((left -= sizes.get(ip) || 0), true));
}

export async function noteGangs(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const from = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)}`;
  const n = "sum(_sample_interval) AS n";
  const day = Math.floor(now / 1000) - DAY;
  const did =
    `sum(double2 * _sample_interval) AS ms, sum(if(toUnixTimestamp(timestamp) > ${day}, 1, 0) * _sample_interval) AS day, sum(if(toUnixTimestamp(timestamp) > ${day - DAY}, 1, 0) * _sample_interval) AS both, ` +
    "min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last";
  // One that changes how it looks with every request fills a row each time. Those get
  // rows of their own, so that they do not push everybody else out.
  const loud = (await sql(env, `SELECT index1 AS ip, count(DISTINCT blob12) AS prints ${from} GROUP BY ip ORDER BY prints DESC LIMIT 100`).catch((err) => void console.log("labyrinth", "gangs: the loud ones could not be told:", String(err && err.message)) || []))
    .filter((r) => count(r.prints) > GANG_LIMITS.loud && ADDRESS.test(String(r.ip))).map((r) => `'${r.ip}'`).join(", ");
  const visitors = (which, limit) =>
    sql(
      env,
      `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob5 AS asn, blob6 AS org, blob12 AS sig, blob13 AS stack, blob14 AS names, blob15 AS http, max(double11) AS vals, ${n}, ${did} ` +
        `${from}${which} GROUP BY ip, tool, ua, asn, org, sig, stack, names, http ORDER BY last DESC LIMIT ${limit}`
    );
  const [quiet, noisy, used, issued, tests] = await Promise.all([
    visitors(loud && ` AND index1 NOT IN (${loud})`, GANG_LIMITS.rows - (loud ? GANG_LIMITS.loudRows : 0)),
    loud ? visitors(` AND index1 IN (${loud})`, GANG_LIMITS.loudRows) : [],
    sql(env, `SELECT index1 AS ip, blob19 AS token, double6 AS lure, double7 AS flags, ${n} ${from} AND blob19 != '' GROUP BY ip, token, lure, flags ORDER BY n DESC LIMIT 300`),
    sql(env, `SELECT index1 AS ip, blob18 AS token, ${n} ${from} AND blob18 != '' GROUP BY ip, token ORDER BY n DESC LIMIT 1000`),
    // Tests for a trap found nothing, so they are among the misses (record.js).
    sql(env, `SELECT index1 AS ip, blob1 AS path, ${n} FROM ${missesOf(env)} WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)} AND blob13 = 'tested' GROUP BY ip, path ORDER BY n DESC LIMIT 1000`).catch(() => []),
  ]);
  const nets = [...quiet, ...noisy].sort((a, b) => count(b.last) - count(a.last));
  // The paths of the latest visitors, without those everybody knows.
  const known = new Set(nets.filter(isKnown).map((r) => String(r.ip)));
  const ips = [...new Set(nets.map((r) => String(r.ip)))].filter((ip) => ADDRESS.test(ip) && !known.has(ip)).slice(0, GANG_LIMITS.addresses);
  // There are only so many rows of them. The newest whose paths all fit are looked at, not
  // whoever comes first by the digits of an address.
  const sizes = ips.length
    ? await sql(env, `SELECT index1 AS ip, blob2 AS kind, count(DISTINCT blob1) AS paths ${from} AND index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, kind LIMIT 8000`).catch((err) => void console.log("labyrinth", "gangs: how much each one asked for could not be told:", String(err && err.message)) || [])
    : [];
  // One path can be there under two kinds, and is two rows then.
  const rowsOf = new Map();
  for (const r of sizes) rowsOf.set(String(r.ip), (rowsOf.get(String(r.ip)) || 0) + count(r.paths));
  const looked = whoFits(ips, rowsOf);
  const paths = looked.length
    ? await sql(env, `SELECT index1 AS ip, blob1 AS path, blob2 AS kind, ${n}, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last, max(if(${LOGIN_SQL}, 1, 0)) AS login, max(double3) AS stayed, max(double20) AS payload, ` +
        `max(if(blob20 LIKE '%|typed command%', 1, 0)) AS typed, max(if(blob20 LIKE '%|signed in%', 1, 0)) AS signed, max(double14) AS planted${BREAK_INS.map((name, i) => `, max(if(blob20 LIKE '%|break-in ${name}%', 1, 0)) AS hole${i}`).join("")} ${from} AND index1 IN (${looked.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, path, kind ORDER BY ip LIMIT ${GANG_LIMITS.pathRows}`)
    : [];
  // A list that was cut short ends in the middle of an address: leave that one out.
  if (paths.length >= GANG_LIMITS.pathRows) {
    const last = paths[paths.length - 1].ip;
    while (paths.length && paths[paths.length - 1].ip === last) paths.pop();
    looked.splice(0, looked.length, ...looked.filter((ip) => ip < last));
  }
  // When each of them asked for what, of the last two days: for who was there together.
  const steps = ips.length
    ? await sql(env, `SELECT index1 AS ip, blob9 AS site, blob1 AS path, intDiv(toUInt32(timestamp), 60) AS minute, min(toUnixTimestamp(timestamp)) AS at FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${TOGETHER.hours}' HOUR${withoutIgnored(env)} AND index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, site, path, minute ORDER BY at DESC LIMIT ${TOGETHER.rows}`).catch((err) => void console.log("labyrinth", "gangs: who was there together could not be read:", String(err && err.message)) || [])
    : [];
  const [rules, decisions, sites, dates] = await Promise.all([readDoc(env, KEYS.rules), readDoc(env, KEYS.decisions), readDoc(env, KEYS.sites), readDoc(env, KEYS.outside).then((doc) => cisaDates(env, switchesOf(doc, env)))]);
  const testers = testersIn([...tests, ...paths]);
  const signs = await signsNow(env, { nets, paths });
  // Of all accounts together, for the pages (all-accounts.js), under numbers of its own.
  const both = isTogether(env);
  const held = await readDocForChange(env, shownKey(env, KEYS.gangs));
  // One that starts anew takes none of the numbers the last one had: whoever was taken off
  // Most wanted is known by the number. It goes on from the hour, a round of names for each.
  const next = COPY_IDS + 600 * Math.max(0, Math.floor((now - Date.UTC(2026, 0, 1)) / 3600000));
  const before = both ? wholeOf(env, held) || { v: 1, next, gangs: [], kits: { next, list: [] } } : held;
  if (both) for (const g of before.gangs || []) g.name = "";
  const ties = [];
  const found = findGangs({ nets, paths, used, issued, testers, steps, ties, since: namesSince(sites), came: new Map(normalizeGangs(before).gangs.flatMap((g) => Object.entries(g.came || {}))), held: cleanTies(before && before.ties, Math.floor(now / 1000)) });
  if (!found.length && !Object.keys(testers).length && !Object.keys(signs).length && !normalizeGangs(before).gangs.length && !kitsIn(before && before.kits).length && !findKits({ nets, paths, known: (ip) => known.has(ip) }).length) return "none yet";
  const theirs = [...new Set([...normalizeGangs(before).gangs.flatMap((g) => Object.keys(g.members)), ...found.flatMap((g) => g.ips)])].filter((ip) => ADDRESS.test(ip));
  const sums = await sumsFor(env, theirs, { from, n, did });
  const doc = mergeGangs(before, found, { nets, sums: sums.length || !theirs.length ? sums : null, paths, used, testers, signs, ties, dates, looked: new Set(looked) }, withDecisions(normalizeRules(rules), decisions), Math.floor(now / 1000));
  if (both) {
    nameAlike(doc.gangs, normalizeGangs(await readDoc(env, KEYS.gangs)).gangs, gangName);
    const seen = await seenIn(env, [...new Set(doc.gangs.flatMap((g) => Object.keys(g.members)))]);
    for (const g of doc.gangs) g.in = allOf(seen, Object.keys(g.members));
    doc.all = madeFrom(env);
  }
  await writeDoc(env, shownKey(env, KEYS.gangs), doc);
  return `${doc.gangs.length} known, ${found.length} seen in ${WINDOW} days, ${ties.filter((t) => t.ok).length} pairs together among ${steps.length} rows, ${nets.length} kinds of visitors back to ${nets.length ? new Date(count(nets[nets.length - 1].last) * 1000).toISOString().slice(5, 16) : "nowhere"} (${loud ? loud.split(",").length : 0} loud), ${Object.keys(signs).length} known by what they do, ${doc.kits.list.length} kits`;
}

// ---- the page --------------------------------------------------------------

// Until the owner names a gang it goes by a nickname, worked out from its
// number: it stays the same for good, and no two of the first 600 share one.
// One known by its test names goes by those.
const HOW = ["Soggy", "Confused", "Sleepy", "Grumpy", "Wobbly", "Caffeinated", "Lost", "Sneaky", "Clumsy", "Overpaid", "Unpaid", "Bargain-Bin", "Damp", "Nervous", "Discount", "Moldy", "Dizzy", "Feral", "Suspicious", "Underslept", "Crusty", "Jittery", "Forgetful", "Squeaky"];
const WHO = ["Raccoons", "Pigeons", "Interns", "Noodles", "Goblins", "Hamsters", "Pickles", "Burglars", "Ferrets", "Waffles", "Lobsters", "Possums", "Muffins", "Pirates", "Turnips", "Weasels", "Sock Thieves", "Meatballs", "Geese", "Gremlins", "Dumplings", "Seagulls", "Bandits", "Potatoes", "Llamas"];
export const nickname = (id) => `The ${HOW[(id * 7) % HOW.length]} ${WHO[(id * 11) % WHO.length]}`;
const unnamed = (g) => (g.mark ? `The ${g.mark} scanners` : nickname(g.id));
export const gangName = (g) => g.name || unnamed(g);

const some = (n, one, more) => `${fmt(n)} ${n === 1 ? one : more}`;
const around = (seconds) => (seconds < 90 ? "the same minute" : seconds < 5400 ? `${Math.round(seconds / 60)} minutes` : `${Math.round(seconds / 3600)} hours`);

// Why these are taken for one, in a line.
export function reasonFor(g) {
  if (g.why.includes("marker")) return "Proof: one used an address or a password that only another was shown";
  const same = g.same > 1 ? some(g.same, "path", "paths") : "";
  const met = g.met || { paths: 0, apart: 0, times: 1 };
  const parts = {
    together: `${met.paths ? `${met.paths} of the same paths` : "the same paths"}, typically ${met.apart < 2 ? "in the same second" : `${met.apart} seconds apart`}${met.times > 1 ? `, seen together ${met.times === 2 ? "twice" : `${met.times} times`}` : ""}`,
    network: "neighbors on one network",
    provider: "same provider",
    spread: `one list of ${same || "paths"} shared out between them`,
    list: g.same > 3 ? `the same ${same}` : "nearly the same list of paths",
    order: "same order",
    rare: "paths hardly anybody else asks for",
    wave: `within ${around(g.within)}`,
    tool: "same program",
    test: `the same kind of test name${g.mark ? `, ${g.mark}- and random digits` : ""}`,
    paths: "the same list of paths, same program",
    hours: "the same program and provider, same hours",
  };
  const said = g.why.filter((w) => parts[w]).map((w) => parts[w]).join(", ");
  return said ? `${said[0].toUpperCase()}${said.slice(1)}` : "";
}

// What most of the paths it asked for the most are.
const afterOf = (g) => {
  const n = new Map();
  for (const path of g.paths) if (targetFor(path) !== "Other") n.set(targetFor(path), (n.get(targetFor(path)) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([what]) => what)[0] || "Other";
};

// Whether it is still at it.
export function nowOf(g, now) {
  const days = Math.floor((now - g.last) / DAY);
  return days < 1 ? "Active now" : days < 7 ? `Quiet for ${some(days, "day", "days")}` : "Gone quiet";
}
// The last day beside the one before it. Within a tenth is the same.
export function trendOf(g) {
  if (g.day === undefined) return "";
  if (!g.eve) return !g.day ? "" : g.last - g.first < DAY ? "new" : "up from 0";
  return Math.abs(g.day - g.eve) * 10 <= g.eve ? "about the same" : `${g.day > g.eve ? "up" : "down"} from ${fmt(g.eve)}`;
}
const list = (paths) => `<span class="many">${paths.map((p) => `<code>${esc(p)}</code>`).join(" ")}</span>`;

//   may   what the reader may open: { payloads, feed }
export function drawGangs(doc, { here, token, bot = "", marks = null, naming = true, rules = null, base = "", may = {}, accounts = () => "", now = Math.floor(Date.now() / 1000) }) {
  const { gangs, tools, at, kits: stored } = normalizeGangs(doc);
  const kits = kitsIn(stored, rules);
  const lead = `<p class="lead">Addresses that look like the same people at work, from the probes of the last ${WINDOW} days. Press a name to see why.</p>`;
  const addresses = (ips) => `<span class="ips">${ips.map((ip) => `<span>${addressCell(ip, bot, marks).html}</span>`).join("")}</span>`;
  const networksOf = (ips) => new Set(ips.map(networkOf)).size;
  const kitsOf = (g) => kits.filter((k) => Object.keys(k.members).some((ip) => Object.hasOwn(g.members, ip)));
  const active = gangs.filter((g) => now - g.last < DAY);
  const fresh = gangs.filter((g) => now - g.first < 7 * DAY).length;
  const busier = active.filter((g) => trendOf(g).startsWith("up")).length;
  const tiles =
    `<div class="tiles">` +
    bigTile("Active now", `${fmt(active.length)} of ${fmt(gangs.length)}`, `${gangs.length === 1 ? "campaign was" : "campaigns were"} here in the last day. ${fmt(fresh)} new this week, ${fmt(busier)} getting busier.`, " hero") +
    bigTile("Addresses", fmt(new Set(gangs.flatMap((g) => Object.keys(g.members))).size), "In all campaigns together.") +
    bigTile("Time wasted", duration(gangs.reduce((sum, g) => sum + g.ms, 0)), `In the last ${WINDOW} days.`) +
    bigTile("New this week", fmt(fresh), "Campaigns not seen before.") +
    bigTile("Kits", fmt(kits.length), "Programs that strangers share.") +
    `</div>`;
  const row = (g) => {
    const ips = Object.keys(g.members);
    const networks = networksOf(ips);
    const after = wantedAs(afterOf(g));
    const mine = kitsOf(g);
    const came = Object.values(g.came || {}).filter((t) => now - t < 7 * DAY).length;
    const trend = trendOf(g);
    const lines = [
      ["In short", `${some(ips.length, "address", "addresses")} on ${some(networks, "network", "networks")}${after && `, after ${after}`}.${g.got ? ` ${GOT[g.got]}.` : ""}${g.ms ? ` Lost ${duration(g.ms)} here.` : ""}`],
      ["Why", reasonFor(g)],
      ["Asks for", g.paths.length ? list(g.paths) : ""],
      ["When", g.waves.n > 1 ? `At least ${fmt(g.waves.n)} times, about ${around(g.waves.gap)} apart, last ${when(g.waves.last, "minute")}` : g.first ? `Once, ${when(g.first, "minute")}` : ""],
      ["Account", esc(accounts(g.in))],
      ["From", `${g.providers.length ? `${esc(g.providers.join(", "))}, ` : ""}${some(networks, "network", "networks")}`],
      ["Looks like", esc(g.tools.join(", "))],
      ["Kit", mine.map((k) => `<a href="#kit-${k.id}">${esc(kitName(k, rules))}</a>`).join(", ")],
      // Of one that is new itself, everybody is.
      ["New addresses", g.came && now - g.first >= 7 * DAY ? `${fmt(came)} of ${fmt(ips.length)} were not seen before this week` : ""],
      ["Person", g.person ? "Probably one of them looked too" : ""],
      ["Probes", `${fmt(g.probes)} in the last ${WINDOW} days`],
      ["Addresses", addresses(ips)],
    ];
    const cells = [
      { html: `<div class="named"><details><summary>${esc(gangName(g))}</summary></details>${naming ? `<button type="button" class="rename" aria-label="Rename ${esc(gangName(g))}">Rename</button>` : ""}</div>`, sort: gangName(g) },
      { html: `${nowOf(g, now)}${now - g.first < DAY ? ` <span class="badge" title="First seen less than a day ago">New</span>` : ""}`, sort: g.last },
      cell(LEVELS[g.level]),
      g.got ? { html: GOT[g.got], sort: Object.keys(GOT).indexOf(g.got) } : { html: "–", sort: "" },
      cell(mine.map((k) => k.tool || `Kit ${k.id}`).join(", ")),
      numCell(ips.length),
      g.day === undefined ? { html: "–", sort: "" } : { html: `${fmt(g.day)}${trend ? ` ${trend}` : ""}`, sort: g.day },
      { html: duration(g.ms), sort: g.ms },
      { html: when(g.last, "minute"), sort: g.last },
    ];
    const buttons = [
      bot ? `<a class="btn" href="${bot}?campaign=${g.id}">See every visit</a>` : "",
      may.payloads && g.sent ? `<a class="btn" href="${base}/payloads?campaign=${g.id}">What they sent</a>` : "",
      may.feed ? `<a class="btn" href="${base}/feed?what=block&amp;campaign=${g.id}" download>Block list of this campaign</a>` : "",
    ].filter(Boolean);
    cells.more =
      `<div><form method="post" action="${here}" class="line" hidden><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="id" value="${g.id}">` +
      `<label>New name <input name="name" value="${esc(gangName(g))}" maxlength="${GANG_LIMITS.name}"></label><button type="submit">Save</button></form>` +
      `<dl class="facts">${lines.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl>` +
      `${buttons.length ? `<p class="line">${buttons.join("")}</p>` : ""}</div>`;
    return cells;
  };
  const kitRow = (k) => {
    const ips = Object.keys(k.members);
    const using = gangs.filter((g) => ips.some((ip) => Object.hasOwn(g.members, ip)));
    const cells = [
      { html: `<details id="kit-${k.id}"><summary>${esc(kitName(k, rules))}</summary></details>`, sort: k.id },
      cell(kitAfter(k, rules)),
      numCell(ips.length),
      numCell(networksOf(ips)),
      cell(using.map(gangName).join(", ") || "None, only strangers"),
      numCell(k.days),
      { html: when(k.first, "minute"), sort: k.first },
      { html: when(k.last, "minute"), sort: k.last },
    ];
    const lines = [
      ["Its list", list(k.core)],
      ["Campaigns", using.map((g) => (bot ? `<a href="${bot}?campaign=${g.id}">${esc(gangName(g))}</a>` : esc(gangName(g)))).join(", ")],
      ["Addresses", addresses(ips)],
    ];
    cells.more = `<div><dl class="facts">${lines.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl></div>`;
    return cells;
  };
  const looked = at ? ` Last looked at ${when(at)}.` : "";
  return (
    lead +
    (gangs.length || kits.length ? tiles : "") +
    `<div class="grid">` +
    (gangs.length
      ? card(
          "Campaigns",
          table(
            "campaigns",
            "campaigns",
            [
              { name: "Name" },
              { name: "Now", desc: true },
              { name: "How sure" },
              { name: "Got to", desc: true },
              { name: "Kit" },
              { name: "Addresses", num: true },
              { name: "Last day", key: "Probes in the last day", num: true },
              { name: "Time wasted", key: "Time wasted (ms)", num: true },
              { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true },
            ],
            gangs.map(row)
          ) +
            note(
              `Confirmed means proof: one used what only another was shown. Likely means the same list, or neighbors on one network, and at least one more sign, or that they were clearly there together. Possible means less than that. ` +
                `Last day counts the probes of the 24 hours before Labyrinth last looked, beside the 24 hours before those. Time is of the last ${WINDOW} days. A campaign only gives them a name, and changes nothing about what is trapped.${looked}`
            ),
          "full"
        )
      : card("No campaigns yet", `<p>Nothing recorded so far ties two addresses together. This is looked at every few hours.${looked}</p>`, "full")) +
    (kits.length
      ? card(
          "Kits",
          `<p class="lead">A kit is the program a bot runs. Strangers on different days who connect the same way and ask for the same list run the same kit. A campaign is who works together.</p>` +
            table(
              "kits",
              "kits",
              [
                { name: "Kit" },
                { name: "Looks for" },
                { name: "Addresses", num: true },
                { name: "Networks", num: true },
                { name: "Campaigns using it", wide: true },
                { name: "Days seen", num: true },
                { name: "First seen", key: "First seen (UTC)", x: "t", desc: true },
                { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true },
              ],
              kits.map(kitRow)
            ) +
            note("A kit is only a name. Nothing is trapped, scored or tied together by it."),
          "full"
        )
      : "") +
    (tools.length
      ? card(
          "Same tool",
          `<p class="lead">These run the same program, and nothing else ties them together. People who never met can use the same tool, so they are not a campaign.</p>` +
            table(
              "tools",
              "same-tool",
              [
                { name: "Tool" },
                { name: "Addresses", num: true },
                { name: "Networks", num: true },
                { name: "Probes", num: true, sorted: true },
                { name: "Time wasted", key: "Time wasted (ms)", num: true },
                { name: "How it is told apart", wide: true },
                { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true },
              ],
              tools.map((t) => [
                cell(t.name || "Unknown"),
                numCell(t.addresses),
                numCell(t.networks),
                numCell(t.probes),
                { html: duration(t.ms), sort: t.ms },
                cell(t.ua ? `The same headers and connection, as ${t.ua}` : "Browser names nobody has, from a public list"),
                { html: when(t.last), sort: t.last },
              ])
            ),
          "full"
        )
      : "") +
    `</div>`
  );
}

export const GANGS_CSS = `.line{display:flex;align-items:center;gap:.5rem;margin:0}.line label{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;color:var(--dim)}.line input{color:var(--text)}.named{display:flex;justify-content:space-between;gap:1.25rem}.rename{padding:0;border:0;background:none;color:var(--link);cursor:pointer;text-decoration:underline;text-underline-offset:.2em}.rename:hover{color:var(--green)}.line[hidden]{display:none}.more .line{margin:0 0 .9rem}.facts{display:grid;grid-template-columns:minmax(8rem,auto) 1fr;gap:.45rem 1.25rem;margin:0 0 .9rem}.facts dt{color:var(--dim)}.facts dd{margin:0;min-width:0;white-space:normal;overflow-wrap:anywhere}.many{display:flex;flex-wrap:wrap;gap:.3rem .5rem}.more td>div{position:sticky;left:.9rem;max-width:calc(100vw - 6.5rem)}.more .line{flex-wrap:wrap}.more input{min-width:0;width:17rem;max-width:100%}.ips{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));gap:.3rem 1rem}@media (max-width:640px){.facts{grid-template-columns:minmax(0,1fr);gap:.1rem}.facts dd{margin:0 0 .5rem}}.flash{border:1px solid var(--bad);border-left-width:3px;border-radius:4px;padding:.6rem .9rem}`;

// Rename opens the row and puts the cursor in the box with its name.
export const RENAME_JS = String.raw`
for (const button of document.querySelectorAll("button.rename")) button.addEventListener("click", () => {
  const row = button.closest("tr");
  row.querySelector("details").open = true;
  row.classList.add("open");
  row.nextElementSibling.hidden = false;
  row.nextElementSibling.querySelector("form").hidden = false;
  row.nextElementSibling.querySelector("input[name=name]").select();
});
// A link to a kit opens its row too.
for (const link of document.querySelectorAll('a[href^="#kit-"]')) link.addEventListener("click", () => {
  const kit = document.getElementById(link.hash.slice(1));
  if (!kit) return;
  const row = kit.closest("tr");
  kit.open = true;
  row.classList.add("open");
  row.nextElementSibling.hidden = false;
});
`;

export async function gangs(request, env, ctx) {
  const here = dashboardPages(ctx.base).gangs;
  let failure = "";
  if (ctx.form) {
    try {
      const doc = normalizeGangs(await readDocForChange(env, KEYS.gangs));
      const gang = doc.gangs.find((g) => String(g.id) === String(ctx.form.get("id")));
      if (gang) {
        // Left empty, or as it was, it goes by its nickname.
        gang.name = clean(ctx.form.get("name"), GANG_LIMITS.name);
        if (gang.name === unnamed(gang)) gang.name = "";
        // One of the old rules stays one until the next run has looked at it.
        for (const g of doc.gangs) {
          if (g.old) delete g.level;
          delete g.old;
        }
        await writeDoc(env, KEYS.gangs, doc);
        return new Response(null, { status: 303, headers: { location: here, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
      failure = "That campaign is not on the list any more.";
    } catch {
      failure = "The name could not be saved just now. Try again in a moment.";
    }
  }
  const role = ctx.session.role || "owner";
  const [doc, badges, rulesDoc, decisions] = await Promise.all([readShown(env, KEYS.gangs), readBadges(env), readDoc(env, KEYS.rules), readDoc(env, KEYS.decisions)]);
  // Names are given, and block lists and payloads kept, for the campaigns of this account.
  const own = !isTogether(env);
  const body = heading(ctx.session, ctx.base, "gangs") + views(ctx.base, "gangs", ctx.session.role) + accountNav(env, here, true) + notYet(env, doc) + (failure ? `<p class="flash">${esc(failure)}</p>` : "") + drawGangs(doc, { here, token: ctx.token, bot: `${ctx.base}/bot`, base: ctx.base, marks: marksOf(badges), accounts: inWords(env), naming: own && mayPress(role, "gangs", ""), rules: withDecisions(normalizeRules(rulesDoc), decisions), may: { payloads: own && mayOpen(role, "payloads"), feed: own && mayOpen(role, "feed") } }) + `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: campaigns", body, { app: ctx.base, css: REPORT_CSS + GANGS_CSS + VIEWS_CSS, script: REPORT_JS + RENAME_JS, nonce }), failure ? 400 : 200, [secure(nonce)]);
}
