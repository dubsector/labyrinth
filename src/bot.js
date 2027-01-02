// One bot, or one gang: who it is, what it cost it, and everything it did here,
// step by step. Reached by pressing an address or a gang anywhere on the
// dashboard. It only reads what was recorded. What it asks outside is the
// address's host name, which LABYRINTH_LOOKUP_OFF turns off, and, when the owner
// presses the button, the services switched on (outside.js).
import { BREAK_IN, BROWSER, DRIVEN, SCRIPT, SWEEP, TOOK_PAGES, aimOf, browserIn, dressOf, isLogin, reachOf, wornIn } from "./aims.js";
import { esc, page, htmlResponse, secure, heading, freshNonce, BUSY_JS } from "./shell.js";
import { mayBe, mayOpen, mayPress } from "./people.js";
import { ARRIVED, COPY_IDS, readShown, happened, sql, canQuery, readDoc, readDocForChange, withoutIgnored, isIgnored, ignoredIps, datasetOf, KEYS, ofAccount } from "./store.js";
import { card, note, table, cell, numCell, when, fmt, duration, trapName, lureText, addressCell, badges, REPORT_CSS, REPORT_JS } from "./report.js";
import { targetFor, afterFor, wantedAs, UNSAID, shownAs, isScript } from "./classify.js";
import { providerFor } from "./providers.js";
import { normalizeRules, saysId } from "./rules.js";
import { siteNames, normalizeSites, nameOf, oneSite } from "./sites-list.js";
import { knownBy } from "./signs.js";
import { placeName } from "./planted.js";
import { handedWhere, usesOf, useInWords, paceOf, paceInWords, readsOf } from "./reaction.js";
import { withDecisions } from "./decide.js";
import { kitInWords, kitName, kitOf } from "./kits.js";
import { gangBy, normalizeGangs, gangName, nameTesters, reasonFor, LEVELS } from "./gangs.js";
import { readBadges, badgeOne } from "./badges.js";
import { BY_REDIRECT } from "./onward.js";
import { othersPanel, peekOf, OTHERS_CSS } from "./others.js";
import { liftedBy, score } from "./score.js";
import { farInWords, judge } from "./distance.js";
import { knownAs, knownIn, readKnown, numberOf, hostNames, knownBot } from "./known.js";
import { normalizeNames } from "./names.js";
import { nameIn } from "./self-name.js";
import { shareMenu, sharingOn, normalizeShares, shareBot, stopSharing, makerOf, ledTo, ownWords, mentions, COPY_JS } from "./share.js";
import { answersHeld } from "./arrive.js";
import { normalizeOutside, switchesOf, askingOf, lookUp } from "./outside.js";
import { findIn, onIpsum } from "./ipsum.js";

// The number of what was sent, of this account only: in another one it means something else.
// Both sides of an if() have to be the same kind of number for Analytics Engine, and a plain 0 is not.
const PAYLOAD = "if(double10 < 2, double20, double20 * 0) AS payload";

const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const TOKEN = /^[0-9a-f]{20}$/;
const HEX = /^[0-9a-f]{16}$/;
const DAYS = 90;
// A pause longer than this, in seconds, ends a visit.
const PAUSE = 1800;
export const BOT_LIMITS = { steps: 300, visits: 20, groups: 300, tokens: 20, twins: 1000 };

const text = (v) => (v === undefined || v === null ? "" : String(v));
const num = (v) => Number(v) || 0;

// ---- asking -----------------------------------------------------------------

// Every address has been checked to be nothing but an address, so it is safe
// in a query.
export async function collectBot(run, { ips, dataset, except = "", alone = false, time = ARRIVED }) {
  const list = ips.filter((ip) => ADDRESS.test(ip) && numberOf(ip)).map((ip) => `'${ip}'`);
  if (!list.length) return { steps: [], who: [], did: [], totals: {}, origins: [], twins: [], handed: [] };
  const recent = `FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${DAYS}' DAY`;
  const from = `${recent} AND index1 IN (${list.join(", ")})${except}`;
  const n = "sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms";
  const seen = `min(${time}) AS first, max(${time}) AS last`;
  const [[totals = {}], who, did, steps] = await Promise.all([
    run(`SELECT ${n}, sum(double3 * _sample_interval) AS stayed, sumIf(_sample_interval, double2 > 0) AS timed, max(double2) AS longest, ${seen} ${from} LIMIT 1`),
    run(
      `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob12 AS sig, blob13 AS stack, blob14 AS headers, blob15 AS transport, blob5 AS asn, blob6 AS org, blob7 AS country, blob8 AS city, ${n}, ${seen} ` +
        `${from} GROUP BY ip, tool, ua, sig, stack, headers, transport, asn, org, country, city ORDER BY n DESC LIMIT ${BOT_LIMITS.groups}`
    ),
    run(`SELECT blob1 AS path, blob2 AS kind, max(double6) AS lure, max(double3) AS stayed, max(double2) AS longest, ${n}, max(${time}) AS last ${from} GROUP BY path, kind ORDER BY ms DESC LIMIT ${BOT_LIMITS.groups}`),
    run(
      `SELECT ${time} AS t, index1 AS ip, blob1 AS path, blob2 AS kind, double2 AS ms, double3 AS stayed, blob9 AS site, blob20 AS sent, ` +
        `double6 AS lure, double7 AS flags, blob19 AS token, double13 AS net, double14 AS used, double15 AS from_net, double16 AS tests, double19 AS far, ${PAYLOAD} ${from} ORDER BY t DESC LIMIT ${BOT_LIMITS.steps}`
    ),
  ]);
  for (const s of steps) s.from = num(s.from_net);
  if (alone) return { steps, who, did, totals, origins: [], twins: [], handed: [] };
  const keys = handedWhere(steps);
  // Who was first shown what it used, and who else runs the same software.
  const tokens = [...new Set(steps.map((s) => text(s.token)).filter((t) => TOKEN.test(t)))].slice(0, BOT_LIMITS.tokens);
  const sig = who.length ? text(who[0].sig) : "";
  const [origins, twins, handed] = await Promise.all([

    tokens.length
      ? run(`SELECT blob18 AS token, index1 AS ip, min(${time}) AS first ${recent} AND blob18 IN (${tokens.map((t) => `'${t}'`).join(", ")})${except} GROUP BY token, ip ORDER BY first LIMIT 200`).catch(() => [])
      : [],
    HEX.test(sig) ? run(`SELECT index1 AS ip, sum(_sample_interval) AS n ${recent} AND blob12 = '${sig}' AND index1 NOT IN (${list.join(", ")})${except} GROUP BY ip ORDER BY n DESC LIMIT ${BOT_LIMITS.twins}`).catch(() => []) : [],
    // Who was shown the planted keys it used, and when.
    keys ? run(`SELECT ${time} AS t, double12 AS place, double13 AS net, blob9 AS site, blob5 AS asn, blob6 AS org ${recent} AND ${keys}${except} ORDER BY t DESC LIMIT ${BOT_LIMITS.steps}`).catch(() => []) : [],
  ]);
  return { steps, who, did, totals, origins, handed, twins: twins.map((r) => text(r.ip)).filter((other) => ADDRESS.test(other)) };
}

// The same for many addresses, as far as their scores need it: a map of what collectBot
// gives for each alone. An answer that was cut short may leave out what somebody did, so
// those who did not get their full share of it are asked about again.
const EACH = { steps: 6000, groups: 6000 };
export async function collectEach(run, { ips, dataset, except = "" }) {
  const list = [...new Set(ips)].filter((ip) => ADDRESS.test(ip) && numberOf(ip));
  if (!list.length) return new Map();
  const from = `FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${DAYS}' DAY AND index1 IN (${list.map((ip) => `'${ip}'`).join(", ")})${except}`;
  const n = "sum(_sample_interval) AS n";
  const last = "max(toUnixTimestamp(timestamp)) AS last";
  const steps = Math.min(EACH.steps, BOT_LIMITS.steps * list.length);
  const groups = Math.min(EACH.groups, BOT_LIMITS.groups * list.length);
  const answers = await Promise.all([
    run(`SELECT index1 AS ip, ${n}, ${last} ${from} GROUP BY ip LIMIT ${list.length}`),
    run(`SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob12 AS sig, blob13 AS stack, blob14 AS headers, blob15 AS transport, blob5 AS asn, blob6 AS org, ${n} ${from} GROUP BY ip, tool, ua, sig, stack, headers, transport, asn, org ORDER BY n DESC LIMIT ${groups}`),
    run(`SELECT index1 AS ip, blob1 AS path, blob2 AS kind, max(double3) AS stayed, max(double2) AS longest, sum(double2 * _sample_interval) AS ms, ${n}, ${last} ${from} GROUP BY ip, path, kind ORDER BY ms DESC LIMIT ${groups}`),
    run(`SELECT toUnixTimestamp(timestamp) AS t, index1 AS ip, blob1 AS path, blob2 AS kind, blob9 AS site, blob20 AS sent, double6 AS lure, double7 AS flags, ${PAYLOAD} ${from} ORDER BY t DESC LIMIT ${steps}`),
  ]);
  const out = new Map();
  for (const r of answers[0]) if (num(r.n)) out.set(text(r.ip), { totals: r, who: [], did: [], steps: [] });
  const share = { who: BOT_LIMITS.groups, did: BOT_LIMITS.groups, steps: BOT_LIMITS.steps };
  Object.keys(share).forEach((what, i) => {
    for (const r of answers[i + 1]) {
      const mine = out.get(text(r.ip));
      if (mine && mine[what].length < share[what]) mine[what].push(r);
    }
  });
  const cut = Object.keys(share).filter((what, i) => answers[i + 1].length >= (what === "steps" ? steps : groups));
  const short = list.length > 1 ? list.filter((ip) => out.has(ip) && cut.some((what) => out.get(ip)[what].length < share[what])) : [];
  if (short.length) {
    // One that is loud is out of the way now. Where nobody is, they are too many.
    const half = short.length < list.length ? short.length : Math.ceil(short.length / 2);
    for (const some of [short.slice(0, half), short.slice(half)]) for (const [ip, data] of await collectEach(run, { ips: some, dataset, except })) out.set(ip, data);
  }
  return out;
}

// Visits from before the network was recorded have none. It is filled in from
// the address's other visits, or as the Activity page does, from what the public
// registry said (daily.js), or else from what AbuseIPDB said.
export function fillWho(who, networks, abuse = null) {
  const known = new Map();
  for (const r of who) if ((text(r.asn) || text(r.org)) && !known.has(text(r.ip))) known.set(text(r.ip), r);
  const registry = networks && networks.ips && typeof networks.ips === "object" ? networks.ips : {};
  for (const r of who) {
    if (text(r.asn) || text(r.org)) continue;
    const ip = text(r.ip);
    const e = Object.hasOwn(registry, ip) ? registry[ip] : null;
    const from = known.get(ip) || (e && num(e.a) ? { asn: String(num(e.a)), org: text(e.o) } : { asn: "", org: abuse ? abuse.isp : "" });
    Object.assign(r, { asn: text(from.asn), org: text(from.org), country: text(r.country) || text(from.country) || (abuse ? abuse.country : ""), city: text(r.city) || text(from.city) });
  }
}

// ---- words ------------------------------------------------------------------

const COUNTRIES = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code) {
  try {
    return /^[A-Z]{2}$/.test(code) && code !== "XX" ? COUNTRIES.of(code) : "";
  } catch {
    return "";
  }
}

// Adds up what one word stands for, the biggest first.
function ranked(rows, wordOf, value) {
  const sums = new Map();
  for (const r of rows) {
    const word = wordOf(r);
    if (word) sums.set(word, (sums.get(word) || 0) + num(r[value]));
  }
  return [...sums].sort((a, b) => b[1] - a[1]).map(([word]) => word);
}
export const few = (words, most = 3) => words.slice(0, most).map(esc).join(", ") + (words.length > most ? ` and ${fmt(words.length - most)} more` : "");
const networkName = (r) => {
  const p = providerFor(r.asn, r.org);
  return p ? p.name : text(r.org) || (num(r.asn) ? `AS${num(r.asn)}` : "");
};
const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

// Steps, the latest first, as visits: runs without a long pause, each in the
// order things happened. In a gang a visit is whatever any of them did.
export function visitsOf(steps) {
  const visits = [];
  for (const s of [...steps].sort((a, b) => num(b.t) - num(a.t))) {
    const last = visits[visits.length - 1];
    if (last && num(last[0].t) - num(s.t) <= PAUSE) last.unshift(s);
    else visits.push([s]);
  }
  return visits;
}

const SENT = {
  initialize: "said hello",
  "tools/list": "asked which tools there are",
  "login refused": "tried a password",
  notification: "said it is ready",
  "not a call": "sent something that is no call",
  "not read": "sent something too big or broken",
  "(other)": "asked for something unknown",
  schema: "asked how the data is laid out",
  change: "tried to change something",
  hello: "asked if it is GraphQL",
  "empty query": "sent an empty question",
  "unknown field": "asked for something unknown",
};
// What it asked for, in words where there are any. What was sent is stored as
// "POST|mcp|tools/call read_file|call", all of it from our own lists.
function asked(s) {
  const [method, , action] = text(s.sent).split("|");
  const path = `<code>${esc(s.path)}</code>`;
  if (s.hidden) return `<span class="faint">Not shown here</span>`;
  if (!method) return path;
  const said = text(action)
    .split(",")
    .filter(Boolean)
    .map((a) => (Object.hasOwn(SENT, a) ? SENT[a] : a.startsWith("break-in ") ? `tried a known attack: ${a.slice(9)}` : a.startsWith("tools/call ") ? `ran ${a.slice(11)}` : a));
  return `${path} ${esc([...new Set(said)].join(", ") || `sent something (${method})`)}`;
}

// What the score goes by, of what was recorded here. Which files it was after
// comes from everything there is, the rest from the latest steps.
// The secret things it asked for by itself. Once a site has shown it a page with links of
// ours, what it asks for there may be one of those, which following them explains. Nor did
// it ask for the door that a redirect of ours sent it to (onward.js).
// The backups have no names that could be guessed, so whoever asks for one of them, or
// opens the page that lists them, was shown the way. Only one that is not there is a guess.
const SHOWN = (s) => text(s.kind) === "ask" || (text(s.kind) === "store" && !text(s.sent).includes("that is not there"));
const SECRET = new Set(["Passwords and keys", "Backups and database dumps"]);
const LINKING = new Set(["front", "company", "trail", "rest", "login", "mail", "index", "locked", "part", "folder"]);
function secretsIn(steps) {
  const linked = new Set();
  const out = new Map();
  for (const s of [...steps].sort((a, b) => num(a.t) - num(b.t))) {
    const what = targetFor(s.path, text(s.kind));
    if (LINKING.has(text(s.kind))) linked.add(text(s.site));
    else if (SECRET.has(what) && !SHOWN(s) && !num(s.lure) && !text(s.sent).includes(BY_REDIRECT) && !linked.has(text(s.site))) out.set(s.path, { path: s.path, what, last: num(s.t) });
  }
  return [...out.values()];
}

function seenHere({ who, steps, did, totals, holes = [] }, clients) {
  const last = num(totals.last);
  const latest = (rows, is) => rows.reduce((most, r) => (is(r) ? Math.max(most, num(r.t) || num(r.last) || last) : most), 0);
  const after = new Map();
  for (const r of did) if (r.path) after.set(targetFor(r.path, text(r.kind)), Math.max(after.get(targetFor(r.path, text(r.kind))) || 0, num(r.last) || last));
  const marked = (s) => num(s.lure) === 20;
  return {
    total: num(totals.n),
    last,
    days: new Set(steps.map((s) => Math.floor(num(s.t) / 86400))).size,
    after: [...after].map(([what, at]) => ({ what, last: at })),
    marked: latest(steps, marked),
    markedOther: steps.some((s) => marked(s) && !(num(s.flags) & 1)),
    secrets: secretsIn(steps),
    attack: latest(did, (r) => text(r.kind) === "exploit"),
    holes,
    login: latest(steps, isLogin),
    followed: latest(steps, (s) => num(s.lure) && !marked(s) && num(s.flags) & 6),
    person: latest(steps, (s) => num(s.flags) & 8),
    browser: clients[0] === BROWSER && (dressIn(who) || {}).how === SCRIPT ? last : 0,
    took: reachOf({ did, steps }).pages >= TOOK_PAGES ? last : 0,
  };
}

// How one that says it is a browser is dressed, and by what that shows.
function dressIn(who) {
  const mine = who.filter((r) => browserIn(r.ua)).map((r) => ({ r, how: dressOf({ ua: r.ua, ...wornIn(r.headers, r.transport) }) }));
  const best = mine.find((e) => e.how === SCRIPT) || mine.find((e) => e.how);
  if (!best) return null;
  const sent = text(best.r.headers).split(",").filter(Boolean).length;
  return { how: best.how, why: `says ${browserIn(best.r.ua).name}, sent ${times(sent, "header", "headers")}` };
}
const PAUSED = 3600;
const cameBack = (steps) => {
  const at = steps.map((s) => num(s.t)).sort((a, b) => a - b);
  return at.filter((t, i) => i && t - at[i - 1] > PAUSED).length;
};
function howFar({ step, attck, why, tried }, back, gang) {
  const read = why.path ? ` <code>${esc(why.path)}</code>${why.ms ? `, ${duration(why.ms)}` : ""}` : "";
  const known = (name) => (gang ? "" : ` <span class="faint">${name} in MITRE ATT&amp;CK</span>`);
  return (
    `<b>${step}</b>: ${esc(why.say)}${read}.${known(attck)}` +
    (tried ? `<br><b>${BREAK_IN[0]}</b>: ${esc(tried.say)}.${known(tried.attck)}` : "") +
    (back && !gang ? `<br><span class="faint">Came back ${times(back, "time", "times")} after more than an hour.</span>` : "")
  );
}
const goesFor = (aim) =>
  `<b>${aim.name}</b>: ${aim.what ? `${fmt(aim.n)} of ${fmt(aim.of)} asks were for ${esc(aim.what)}` : aim.name === SWEEP ? `no one kind of thing makes up most of its ${fmt(aim.of)} asks` : `only ${times(aim.of, "ask", "asks")} so far`}.`;

// What it goes by, as a sentence would say it.
const saysOf = (client) => (client.startsWith("Says: ") ? client.slice(6) : "");
function looksLike(clients, dress, person) {
  const words = clients.map((c, i) => (saysOf(c) ? `${i ? "also calls" : "Calls"} itself ${saysOf(c)}` : c === BROWSER ? (dress ? `${dress.how === DRIVEN && person ? "Real browser" : dress.how} (${dress.why})` : `${i ? "pretends" : "Pretends"} to be a browser`) : c.replace(/^Looks like (an? )?/, "")));
  return few(words);
}

export const VERDICT = { real: "yes, checked", fake: `<span class="fake">no, it only pretends</span>`, open: "cannot be checked", "": "is being checked" };
const registeredTo = (who) => ranked(who, (r) => (text(r.org) === networkName(r) ? "" : text(r.org)), "n");

// Everything the page of one bot (or of a campaign) is drawn from. A shared page
// is drawn from the same, once factsToShare has taken out what is the owner's.
function modelOf(data, { ip = "", gang = null, inGang = null, kit = null, known = null, hosts = null, worn = null, outside = null, whatItIs = () => null, rules = null, sign = null }) {
  const { steps, who, did, totals, twins = [] } = data;
  const clients = ranked(who, (r) => shownAs(r.tool, r.ua, rules, text(r.sig), text(r.stack)), "n");
  const networks = ranked(who, networkName, "n");
  const all = ranked(did, (r) => afterFor(rules)(r.path, text(r.kind)), "n");
  const { on = {}, said = null, ipsum = null } = outside || {};
  const { listed, seen, rated } = ratingOf(data, { ip, known, inGang, worn, outside, rules, network: networks[0] || "" });
  return {
    ip, clients, networks, steps, totals, twins, known,
    countries: ranked(who, (r) => countryName(text(r.country)), "n"), cities: ranked(who, (r) => text(r.city), "n"),
    asn: gang || !who.length ? 0 : num(who[0].asn), registered: registeredTo(who),
    after: all.some((word) => !UNSAID.has(word)) ? all.filter((word) => word !== "Other") : all,
    byWhat: gang ? "" : knownBy(who, sign),
    sentKinds: data.sentKinds || [],
    signs: who.some((r) => text(r.headers).split(",").includes("signature-agent")),
    distance: gang ? null : farInWords(judge(steps.map((s) => s.far)), countryName(text((who.find((r) => text(r.country)) || {}).country))),
    // How fast it uses what it reads (reaction.js). A checked crawler is no mystery.
    ...(known && known.verdict === "real" && known.role === "crawler" ? { uses: [], pace: "", reads: null } : { uses: usesOf(steps, data.handed).map((u) => useInWords(u, { asn: who.length ? text(who[0].asn) : "", nameOf: networkName })), pace: gang ? "" : paceInWords(paceOf(steps)), reads: gang ? null : readsOf(steps, { script: clients.length > 0 && (isScript(clients[0]) || clients[0] === "Unknown") }) }),
    dress: dressIn(who), reach: did.length ? reachOf(data) : null, back: cameBack(steps),
    aim: !gang && clients[0] === BROWSER ? aimOf(did.map((r) => [afterFor(rules)(r.path, text(r.kind)), r.n])) : null,
    traps: ranked(did, (r) => (num(r.ms) ? trapName(text(r.kind)) : ""), "ms"),
    person: steps.some((s) => num(s.lure) && num(s.flags) & 8),
    campaign: inGang ? gangName(inGang) : "",
    kit: kit ? [kitName(kit, rules), kitInWords(kit)] : null,
    what: gang ? null : whatItIs(ranked(who, (r) => (nameIn(r.ua) || {}).key || "", "n")[0]),
    mark: worn && worn.ips[ip] ? num(worn.ips[ip][0]) : 0,
    panel: { rated, used: Boolean(seen.marked), tor: listed(1), drop: listed(2), on, said, ipsum, hosts },
  };
}

// What a shared link shows (share.js): the same page, without what is the
// owner's. Which trap answered, what was planted, other bots' addresses and
// anything with a word of the owner's in it stay behind.
export function factsToShare(data, { words = [], ...more }) {
  const m = modelOf(data, more);
  const clean = (list) => (list || []).filter((name) => !mentions(name, words));
  const led = ledTo([...data.did, ...data.steps]);
  const { rated, on, said, ipsum, hosts } = m.panel;
  return {
    ...m, traps: [], kit: null, byWhat: "", signs: false, distance: null, sentKinds: null, uses: [], pace: "", reads: null, reach: null, aim: null, back: 0, clients: clean(m.clients), registered: clean(m.registered), networks: clean(m.networks), campaign: clean([m.campaign])[0] || "", twins: m.twins.length,
    what: m.what && !mentions(Object.values(m.what).join(" "), words) ? m.what : null,
    steps: m.steps.map((s) => {
      const base = { t: s.t, ms: s.ms, stayed: s.stayed };
      if (led(s) || mentions(s.path, words)) return { ...base, hidden: true };
      const [method, , action] = text(s.sent).split("|");
      // What our own answers are called would tell what they are.
      const told = text(action).split(",").filter((a) => a === "login refused" || a.startsWith("break-in ")).join(",");
      return { ...base, path: s.path, sent: method ? `${method}||${told}` : "" };
    }),
    panel: {
      ...m.panel, hosts: hosts && clean(hosts),
      // Words that would give a trap away are put another way.
      rated: { ...rated, reasons: rated.reasons.map((r) => ({ from: r.from, text: r.tell || r.text, strength: r.strength })) },
      said: said && { shodan: on.shodan ? said.shodan : null, abuse: on.abuse ? said.abuse : null }, ipsum: on.ipsum ? ipsum : null,
    },
  };
}

// Words that would give the owner away, for what must stay out of a shared page.
async function wordsOf(env, { sites, steps, host, email = "" }) {
  const list = normalizeSites(sites);
  const sharer = await readDoc(env, KEYS.sharer);
  return ownWords({
    hosts: [...[...list.sites.map((s) => s.host), ...list.gone].flatMap((name) => [`www.${name}`, name]), ...steps.map((s) => text(s.site)), host],
    names: list.sites.map((s) => s.name),
    emails: [email, ...((sharer && sharer.emails) || []), ...String(env.LABYRINTH_ALLOWED_EMAILS || "").split(",")],
    addresses: ignoredIps(env).map((ip) => ip.replace(/::$/, ":")),
  });
}
const docOf = (env, key) => (key === KEYS.badges ? readBadges(env) : key === KEYS.known ? readKnown(env) : readShown(env, key));

// What a shared page says of one address as of now, or null if nothing is left
// of it. Read from what is recorded here: nobody else is asked, but for the
// address's host name where that is not known yet.
export async function factsNow(env, ip, { host, hosts = [] }) {
  if (!canQuery(env) || !ADDRESS.test(ip) || !numberOf(ip) || isIgnored(env, ip)) return null;
  const [docs, data, held, named] = await Promise.all([
    Promise.all([KEYS.gangs, KEYS.known, KEYS.rules, KEYS.decisions, KEYS.sites, KEYS.badges, KEYS.outside, KEYS.others, KEYS.networks, KEYS.names].map((key) => docOf(env, key))),
    collectBot((query) => sql(env, query), { ips: [ip], dataset: datasetOf(env), time: happened(env), except: withoutIgnored(env) }),
    answersHeld(env, ip),
    hosts.length || env.LABYRINTH_LOOKUP_OFF ? hosts : hostNames(ip).catch(() => []),
  ]);
  if (!num(data.totals.n)) return null;
  const [gangsDoc, knownDoc, rulesDoc, decisions, sites, badges, switches, others, networks, names] = docs;
  const on = switchesOf(switches, env);
  data.holes = await holesNow(env, data, on).catch(() => []);
  const said = saidOf(normalizeOutside(others).ips[ip], held[ip]);
  fillWho(data.who, networks, on.abuse && said ? said.abuse : null);
  nameTesters(data.who, gangsDoc);
  return factsToShare(data, {
    ip, known: knownAs(knownDoc, ip), inGang: normalizeGangs(gangsDoc).gangs.find((g) => Object.hasOwn(g.members, ip)) || null,
    hosts: named, whatItIs: foundOf(names, rulesDoc),
    rules: withDecisions(normalizeRules(rulesDoc), decisions), words: await wordsOf(env, { sites, steps: data.steps, host }),
    worn: badges, outside: { on, ipsum: on.ipsum ? await onIpsum(env, ip).catch(() => null) : null, said },
  });
}

// What Claude found for the name a bot goes by: { label, what, url }, or null. Without a
// label nobody is sure of it.
const foundOf = (namesDoc, rulesDoc) => (key) => {
  const looked = normalizeNames(namesDoc).names;
  const found = key && Object.hasOwn(looked, key) ? looked[key] : null;
  if (!found || !(found.state === "clear" || (found.state === "unsure" && found.what)) || [key, `${key}/`].some((match) => normalizeRules(rulesDoc).dismissed.includes(saysId(match)))) return null;
  return { label: found.state === "clear" ? found.label : "", what: found.what, url: found.url };
};

// The score of one address, from what was seen here and what others say.
// listed(bit) is true, false or null for nobody looked: a "no" only counts for a
// visit that fell in the time that was compared with the lists.
function ratingOf(data, { ip, known, inGang, worn, outside, rules, network }) {
  // What it was called by its test names does not change what it did.
  const clients = ranked(data.who, (r) => shownAs(r.tester ? "" : r.tool, r.ua, rules, text(r.sig), text(r.stack)), "n");
  const last = num(data.totals.last);
  const mark = worn && worn.ips[ip] ? num(worn.ips[ip][0]) : 0;
  const { on = {}, said = null, ipsum = null } = outside || {};
  const listed = (bit) => (!worn || on[bit === 1 ? "tor" : "drop"] === false ? false : mark & bit ? true : (last <= worn.at && last >= worn.since) || last <= num((worn.one || {})[ip]) + 86400 ? false : null);
  const seen = seenHere(data, clients);
  return { listed, seen, rated: score({ seen, known, gang: inGang, network, tor: listed(1), drop: listed(2), abuse: (on.abuse && said && said.abuse) || null, shodan: (on.shodan && said && said.shodan) || null, ipsum: on.ipsum ? ipsum : null }) };
}

// ---- the page ---------------------------------------------------------------

const facts = (rows) => `<dl class="facts">${rows.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl>`;

const words = (list, most = 1) => list.slice(0, most).join(", ") + (list.length > most ? ` and ${fmt(list.length - most)} more` : "");
// What it says it is, without the "Says it's" of a headline.
const claimOf = (known) => known.name.replace(/^Says it's /, "");
// Who it is, as the start of a sentence and as text.
function whoItIs(m, gang = null) {
  const { known, clients: [client] } = m;
  const is = known && !gang ? (known.role === "network" ? known.name : known.verdict === "fake" ? `A bot that falsely says it is ${claimOf(known)}` : known.verdict === "real" ? `${known.name}, verified` : `A bot that says it is ${claimOf(known)}`)
    : gang ? `${times(Object.keys(gang.members).length, "address", "addresses")} that look like the same people`
    : isScript(client) ? (/^[A-Z.]/.test(client) && client !== "Other script" ? `A ${client}` : client === "Other script" ? "A script" : `A script that uses ${client}`) : client === "Unknown" || !client ? "A bot" : client === "No user agent" ? "A bot that gives no name" : client === "Claims to be a browser" ? "A bot dressed up as a browser" : client.startsWith("Looks like ") ? `A bot that l${client.slice(1)}` : saysOf(client) ? `A bot that calls itself ${saysOf(client)}` : client;
  return `${is}${m.networks.length ? `, from ${words(m.networks)}` : ""}${m.countries.length ? ` in ${words(m.countries)}` : ""}`;
}
export const aboutBot = (m) => `${whoItIs(m)}. It lost ${duration(m.totals.ms)} in a trap over ${times(num(m.totals.n), "request", "requests")}.`;

// Who was first shown the things it used, if that was somebody else.
function handedBy({ steps, who, origins }) {
  const first = new Map();
  for (const o of origins) if (!first.has(o.token)) first.set(o.token, text(o.ip));
  const mine = new Set(who.map((r) => text(r.ip)));
  return [...new Set(steps.filter((s) => num(s.lure)).map((s) => first.get(text(s.token))).filter((from) => from && !mine.has(from)))];
}

// gang and known are the documents' entries for it, if there are any.
export function drawBot(data, options) {
  const { ip = "", gang = null, inGang = null, worn = null, rules = null, bot, home } = options;
  const marks = worn && new Map(Object.entries(worn.ips).map(([address, [n]]) => [address, n]));
  if (!num(data.totals.n)) return `<div class="whois"><h2>${gang ? esc(gangName(gang)) : `<span class="m">${esc(ip)}</span>`}</h2></div>` + card("Nothing recorded", `<p>Nothing from ${gang ? "these addresses" : "this address"} in the last ${DAYS} days. <a href="${home}">Back to Activity</a></p>`, "full");
  const members = gang
    ? card(
        "Its addresses",
        table(
          "members",
          "campaign-addresses",
          [{ name: "IP" }, { name: "Network" }, { name: "Country" }, { name: "Looks like" }, { name: "Probes", num: true, sorted: true }, { name: "Time wasted", key: "Time wasted (ms)", num: true }, { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true }],
          byAddress(data.who).map((m) => [addressCell(m.ip, bot, marks), cell(networkName(m)), cell(countryName(text(m.country))), cell(shownAs(m.tool, m.ua, rules, text(m.sig), text(m.stack))), numCell(m.n), { html: duration(m.ms), sort: m.ms }, { html: when(m.last), sort: m.last }])
        ),
        "full"
      )
    : "";
  const places = few(ranked(data.who, (r) => [networkName(r), num(r.asn) ? `AS${num(r.asn)}` : ""].filter(Boolean).join(", "), "n"));
  return drawModel(modelOf(data, options), { ...options, marks, members, places, handed: handedBy(data), campaign: inGang && inGang.id });
}

// The page, from a model (modelOf). shared: { updated, until } on a page for
// somebody without a login, which links to nothing on the dashboard.
export function drawModel(m, { gang = null, look = () => "", share = "", names = new Map(), bot = "", home = "", gangsPage = "", worn = null, marks = null, members = "", places = "", handed = [], campaign = 0, shared = null }) {
  const { ip, steps, totals, known, twins, person, clients, networks, countries, after, mark, what } = m;
  const visits = visitsOf(steps);
  const cut = steps.length >= BOT_LIMITS.steps;
  const sites = [...new Set(steps.map((s) => oneSite(text(s.site))).filter(Boolean))];
  const line =
    `${esc(whoItIs(m, gang))}. ` +
    `It lost <b class="big-word">${duration(totals.ms)}</b> here over ${times(num(totals.n), "request", "requests")} in ${cut ? "at least " : ""}${times(visits.length, "visit", "visits")}` +
    `${after.some(wantedAs) ? `, most often after ${esc(wantedAs(after.find(wantedAs)))}` : ""}.` +
    (person ? ` <span class="person">A person probably looked too.</span>` : "");

  const others = Array.isArray(twins) ? twins.length : num(twins);
  const saw = facts([
    ["Time wasted", `${duration(totals.ms)} over ${times(num(totals.n), "request", "requests")}`],
    ["Stayed to the end", num(totals.timed) ? `${Math.round((num(totals.stayed) / num(totals.timed)) * 100)}% of the time` : ""],
    ["Longest wait", num(totals.longest) ? duration(totals.longest) : ""],
    ["Seen", `${when(totals.first)} to ${when(totals.last)}`],
    ["Went after", few(after, 4)],
    ["Held longest by", few(m.traps)],
    [gang ? "How far they got" : "How far it got", m.reach ? howFar(m.reach, m.back, gang) : ""],
    ["Focus", m.aim ? goesFor(m.aim) : ""],
    ["Looks like", looksLike(clients, m.dress, person)],
    ["Known by", esc(m.byWhat || "")],
    ["Sent", m.sentKinds && m.sentKinds.length ? `${m.sentKinds.map(([kind, n]) => `${esc(kind)}${n > 1 ? ` (${fmt(n)})` : ""}`).join(", ")}${home ? `. <a href="${home === "/" ? "" : home}/payloads">Payloads</a>` : ""}` : ""],
    ["Signature", m.signs ? "It signs its requests, as some AI agents do. Who signed was not checked" : ""],
    ["Distance", m.distance ? `${m.distance[0] ? `<b>${esc(m.distance[0])}</b>. ` : ""}${esc(m.distance[1])}` : ""],
    ["Used keys from", (m.uses || []).slice(0, 3).map(([strong, rest]) => `${strong ? `<b>${esc(strong)}</b>: ` : ""}${esc(rest)}`).join("<br>") + ((m.uses || []).length > 3 ? `<br><span class="faint">and ${fmt(m.uses.length - 3)} more</span>` : "")],
    ["How it reads", [m.reads && m.reads.is ? `<b>${m.reads.is}</b>` : "", ...((m.reads && m.reads.lines) || []), m.pace].filter(Boolean).join("<br>")],
    ["What it is", what ? `${what.label ? `<b>${esc(what.label)}</b>.` : "Not certain."} ${esc(what.what)}${what.url ? ` <a href="${esc(what.url)}" rel="noopener noreferrer" target="_blank">Source</a>` : ""}` : ""],
    ["Kit", m.kit ? `<b>${esc(m.kit[0])}</b>: ${esc(m.kit[1])}` : ""],
    ["Same tool", !gang && !m.kit && others ? `${others === 1 ? "1 other address seems" : `${fmt(others)} other addresses seem`} to run the same program${shared ? "." : `: ${twins.slice(0, 3).map((other) => addressCell(other, bot, marks).html).join(", ")}${others > 3 ? ` and ${fmt(others - 3)} more` : ""}`}` : ""],
    ["Used what was shown to", handed.length ? handed.slice(0, 3).map((from) => addressCell(from, bot, marks).html).join(", ") : ""],
    ["Person", person ? `<span class="person">Probably.${shared ? "" : " A planted address was opened in what looks like an ordinary browser."}</span>` : ""],
    ["Campaign", campaign ? `<a href="${bot}?campaign=${campaign}">${esc(m.campaign)}</a>` : esc(m.campaign)],
    ["Tied together by", gang ? reasonFor(gang) : ""], ["How sure", gang ? LEVELS[gang.level] : ""],
    ["Threat score", gang && !gang.old ? `${fmt(gang.score)}, the highest among its addresses, from what Labyrinth saw itself` : ""],
  ]);
  const { rated, on, said, ipsum, hosts, used, tor, drop } = m.panel;
  const panel = othersPanel({
    ip, gang, known, look, mark, on, said, ipsum, used, rated: gang ? null : rated,
    who: {
      network: networks[0] || "", networks: places, registered: few(m.registered), hosts, asn: m.asn,
      place: few(countries), city: gang ? "" : m.cities[0] || "", country: countries[0] || "",
    },
    listed: (bit) => (bit === 1 ? tor : drop),
    verdictWord: known ? VERDICT[known.verdict] : "",
  });

  const stepTable = (visit, i) =>
    table(
      `visit-${i + 1}`,
      `visit-${i + 1}`,
      [
        { name: "Time", key: "Time (UTC)", x: "t", sorted: "ascending" },
        ...(gang ? [{ name: "IP" }] : []),
        ...(sites.length > 1 ? [{ name: "Site" }] : []),
        { name: "It asked for", wide: true },
        ...(shared ? [] : [{ name: "Labyrinth answered" }]),
        { name: "Held for", key: "Held for (ms)", num: true },
        { name: "Worth knowing", wide: true },
      ],
      visit.map((s) => [
        { html: when(s.t), sort: num(s.t) },
        ...(gang ? [addressCell(s.ip, bot, marks)] : []),
        ...(sites.length > 1 ? [cell(nameOf(names, s.site))] : []),
        { html: asked(s) },
        ...(shared ? [] : [cell(trapName(text(s.kind)))]),
        { html: num(s.ms) ? duration(s.ms) : "", sort: num(s.ms) || "" },
        cell([placeName(s.used) ? `Used ${num(s.from) && num(s.from) !== num(s.net) ? "somebody else's" : "the"} key from ${placeName(s.used)}` : num(s.lure) ? lureText(s) : "", num(s.flags) & 8 ? "Probably a person" : "", num(s.stayed) ? "Stayed to the end" : num(s.ms) ? "Hung up" : ""].filter(Boolean).join(". ")),
      ])
    );
  const visitCard = (visit, i) => {
    const ms = visit.reduce((sum, s) => sum + num(s.ms), 0);
    const about = `${when(visit[0].t)}, ${times(visit.length, "step", "steps")}, held ${duration(ms)}`;
    return i ? `<details class="visit"><summary>${about}</summary>${stepTable(visit, i)}</details>` : `<p class="lead">${about}</p>${stepTable(visit, i)}`;
  };
  const older = visits.slice(1, BOT_LIMITS.visits);

  return (
    `<div class="whois"><h2>${gang ? esc(gangName(gang)) : `<span class="m">${esc(ip)}</span>`}${badges(mark)}</h2>${shared ? "" : `<div class="ways">${share}<a href="${gang ? gangsPage : home}">${gang ? "All campaigns" : "Back to Activity"}</a></div>`}</div>` +
    `<p class="card sum">${line}</p>${shared ? `<p class="lead">This address did this, and whoever owns it may not know: the computer may be hacked, or shared by many. Paths that would give away a trap are not shown.</p>` : ""}<div class="grid two">` +
    card("What Labyrinth saw", saw) +
    card(gang ? "Who and where" : "Threat score", panel) +
    `</div><div class="grid">` +
    members +
    (visits.length ? card("Its last visit, step by step", visitCard(visits[0], 0), "full") : "") +
    (older.length ? card("Earlier visits", older.map((v, i) => visitCard(v, i + 1)).join(""), "full") : "") +
    `</div>` +
    note(
      `${shared ? `Last updated ${when(shared.updated)}. This page keeps itself up to date until ${when(shared.until)}, when the link stops. ` : ""}${!gang && said ? "Reports by AbuseIPDB and open ports by Shodan, where shown. " : ""}${(worn || shared) && !gang ? "Tor exits as listed by the Tor Project, criminal networks by The Spamhaus Project. " : ""}From the last ${DAYS} days. A pause of more than half an hour starts a new visit.` +
        (cut || visits.length > BOT_LIMITS.visits ? ` Only the latest ${fmt(BOT_LIMITS.steps)} steps and ${BOT_LIMITS.visits} visits are listed; the numbers above count everything.` : "")
    )
  );
}

// What the services the owner switched on said about it (outside.js).
// One row for each address, named after what it was seen as most often.
function byAddress(who) {
  const out = new Map();
  for (const r of who) {
    const had = out.get(r.ip);
    if (!had) out.set(r.ip, { ...r, n: num(r.n), ms: num(r.ms), last: num(r.last) });
    else {
      had.n += num(r.n);
      had.ms += num(r.ms);
      had.last = Math.max(had.last, num(r.last));
    }
  }
  return [...out.values()].sort((a, b) => b.n - a.n);
}

export const BOT_CSS =
  OTHERS_CSS +
  // The Share button (share.js).
  `.ways{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem 1.25rem;margin:0 0 .75rem}.share>div{width:min(24rem,calc(100vw - 3rem));white-space:normal}.share form{margin:0}.share p{color:var(--dim);margin:.75rem 0 0}.share>div p:first-child{margin:0 0 .5rem}.share .address{width:100%;height:auto;min-height:40px;margin:0;font:inherit;font-size:.9rem}.share .btn.main{background:var(--go);border-color:var(--go);color:var(--bg);font-weight:600}` +
  `.faint{color:var(--dim)}` +
  `.whois{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.25rem 1.5rem}.whois .badge{margin:0;font-size:.9rem}.whois h2{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .75rem;font-size:1.6rem;margin:0 0 .75rem;color:var(--green);overflow-wrap:anywhere}` +
  `.sum{margin:0 0 1.25rem;font-size:1.1rem}.big-word{color:var(--green)}.person{color:var(--warn)}.fake{color:var(--bad);font-weight:600}` +
  `.two{grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));align-items:start;margin-bottom:1.25rem}.facts{display:grid;grid-template-columns:minmax(8rem,auto) 1fr;gap:.45rem 1.25rem;margin:0}.facts dt{color:var(--dim)}.facts dd{margin:0;min-width:0;overflow-wrap:anywhere}` +
  `.look{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem;margin:0;font-size:.95rem;color:var(--dim)}.look button.again{min-height:32px;padding:0;border:0;background:none;color:var(--link);text-decoration:underline;text-underline-offset:.2em;font:inherit;cursor:pointer}` +
  `.visit{border-top:1px solid var(--line)}.visit:first-of-type{border-top:0}.visit summary{display:list-item;padding:.5rem 0}` +
  // On a phone each fact is under its name, and how bad it is comes first.
  `@media (max-width:640px){.facts{grid-template-columns:minmax(0,1fr);gap:0}.facts dd{margin:0 0 .6rem}.sum~.two>.card:last-child{order:-1}}`;

// The services that are switched on, and the lists that are compared here.
// What was answered when it arrived, unless something newer is kept.
function saidOf(kept, held) {
  const out = { ...kept };
  for (const [what, answer] of Object.entries(held || {})) if (!out[what] || out[what].at < answer.at) out[what] = answer;
  return Object.keys(out).length ? out : null;
}

async function lookUpAll(env, ip) {
  const [asked, compared] = await Promise.all([lookUp(env, { only: ip }), badgeOne(env, ip).catch(() => "failed")]);
  const failed = [...(asked.failed || []), ...(compared === "failed" ? ["the lists of Tor and Spamhaus"] : [])];
  // With every service off, the lists are all there is to look at.
  if (asked.error && !(asked.note === "switched off" && compared !== "skipped")) return { error: asked.error };
  return { looked: asked.looked || compared === "compared", failed };
}

// What shows over an address in Activity (PEEK_JS in report.js): a piece of a page.
// It is worked out from the same things as the page itself, so the number is the same.
async function peek(env, ip) {
  const piece = (html, status = 200) => htmlResponse(html, status);
  if (!ADDRESS.test(ip) || !numberOf(ip) || isIgnored(env, ip) || !canQuery(env)) return piece("Nothing to show.", 404);
  try {
    const [data, held, gangsDoc, knownDoc, rulesDoc, decisions, worn, switches, others, networks] = await Promise.all([
      collectBot((query) => sql(env, query), { ips: [ip], dataset: datasetOf(env), time: happened(env), except: withoutIgnored(env), alone: true }),
      answersHeld(env, ip),
      ...[KEYS.gangs, KEYS.known, KEYS.rules, KEYS.decisions, KEYS.badges, KEYS.outside, KEYS.others, KEYS.networks].map((key) => docOf(env, key)),
    ]);
    if (!num(data.totals.n)) return piece("Nothing recorded.", 404);
    const on = switchesOf(switches, env);
    data.holes = await holesNow(env, data, on).catch(() => []);
    const said = saidOf(normalizeOutside(others).ips[ip], held[ip]);
    fillWho(data.who, networks, on.abuse && said ? said.abuse : null);
    nameTesters(data.who, gangsDoc);
    const m = modelOf(data, {
      ip, known: knownAs(knownDoc, ip), inGang: normalizeGangs(gangsDoc).gangs.find((g) => Object.hasOwn(g.members, ip)) || null,
      worn, rules: withDecisions(normalizeRules(rulesDoc), decisions), outside: { on, said, ipsum: on.ipsum ? await onIpsum(env, ip).catch(() => null) : null },
    });
    return piece(peekOf({ ...m.panel, mark: m.mark, known: m.known, network: m.networks[0] || "", who: whoItIs(m) }));
  } catch (err) {
    console.log("labyrinth", "preview:", String(err && err.message));
    return piece("No answer just now.", 502);
  }
}

// The scores of many addresses, for a page that lists them (known.js), each the one on
// its own page: { address: [score, what lifted the cap of a verified crawler, or ""] }.
export async function scoresFor(env, ips) {
  const list = ips.filter((ip) => ADDRESS.test(ip) && numberOf(ip) && !isIgnored(env, ip));
  const [each, held, gangsDoc, knownDoc, rulesDoc, decisions, worn, switches, others, networks] = await Promise.all([
    collectEach((query) => sql(env, query), { ips: list, dataset: datasetOf(env), time: happened(env), except: withoutIgnored(env) }),
    answersHeld(env, list),
    ...[KEYS.gangs, KEYS.known, KEYS.rules, KEYS.decisions, KEYS.badges, KEYS.outside, KEYS.others, KEYS.networks].map((key) => docOf(env, key)),
  ]);
  const on = switchesOf(switches, env);
  const [blocked, dates, sent] = await Promise.all([
    on.ipsum ? env.LABYRINTH_KV.get(KEYS.ipsum).catch(() => null) : null,
    on.cisa ? import("./cisa.js").then(({ cisaDates }) => cisaDates(env, on)).catch(() => null) : null,
    on.cisa ? sentWith(env, [...each.values()].flatMap((data) => data.steps)) : [],
  ]);
  const { holesTried } = dates ? await import("./cisa.js") : {};
  const { gangs } = normalizeGangs(gangsDoc);
  const kept = normalizeOutside(others).ips;
  const rules = withDecisions(normalizeRules(rulesDoc), decisions);
  const known = knownIn(knownDoc);
  nameTesters([...each.values()].flatMap((data) => data.who), gangsDoc);
  const out = {};
  for (const [ip, data] of each) {
    data.holes = dates ? holesOf(data, dates, sent, holesTried) : [];
    const said = saidOf(kept[ip], held[ip]);
    fillWho(data.who, networks, on.abuse && said ? said.abuse : null);
    const one = known(ip);
    const { seen, rated } = ratingOf(data, {
      ip, known: one, worn, rules, network: ranked(data.who, networkName, "n")[0] || "",
      inGang: gangs.find((g) => Object.hasOwn(g.members, ip)) || null,
      outside: { on, said, ipsum: on.ipsum ? findIn(blocked, ip) : null },
    });
    out[ip] = [rated.score, liftedBy({ seen, known: one })];
  }
  return out;
}

// What was sent with its steps, where that was kept.
async function sentWith(env, steps) {
  const ids = [...new Set(steps.map((s) => num(s.payload)).filter(Boolean))];
  return ids.length ? (await import("./payloads.js")).readPayloads(env, { ids }).catch(() => []) : [];
}
// Which of the holes on CISA's list it tried (cisa.js), for the score.
async function holesNow(env, data, on, sent = null) {
  if (!on.cisa) return [];
  const { cisaDates, holesTried } = await import("./cisa.js");
  const dates = await cisaDates(env, on);
  return dates ? holesOf(data, dates, sent || (await sentWith(env, data.steps)), holesTried) : [];
}
function holesOf({ steps, did, totals }, dates, sent, holesTried) {
  const at = new Map();
  for (const s of steps) at.set(num(s.payload), Math.max(at.get(num(s.payload)) || 0, num(s.t)));
  const asked = [...did.map((r) => ({ kind: r.kind, path: text(r.path), last: num(r.last) || num(totals.last) })), ...steps.map((s) => ({ kind: s.kind, path: text(s.path), sent: text(s.sent), last: num(s.t) }))].filter((r) => text(r.kind) === "exploit");
  return holesTried({ asked, payloads: sent.flatMap((p) => [p.id, p.was].filter((id) => id && at.has(id)).map((id) => ({ ...p, last: at.get(id) }))) }, dates);
}
// The attacks among its steps, by kind, the most first. What was sent is on the
// Payloads page.
async function kindsSent(steps, sent) {
  const ids = steps.map((s) => num(s.payload)).filter(Boolean);
  if (!sent.length) return [];
  const { KINDS } = await import("./attacks.js");
  const kinds = new Map(sent.flatMap((p) => [p.id, p.was].filter(Boolean).map((id) => [id, KINDS[p.kind].name])));
  const counts = new Map();
  for (const id of ids) if (kinds.has(id)) counts.set(kinds.get(id), (counts.get(kinds.get(id)) || 0) + 1);
  return [...counts].sort((x, y) => y[1] - x[1]);
}

const madeBy = (link, session) => Boolean(link.by) && link.by === makerOf(session.email);
const LOOKED = { looked: "Looked up just now.", fresh: "That is less than an hour ago, so nobody was asked again." };

export async function bot(request, env, ctx) {
  const { url, base, home, pages } = ctx;
  const nonce = freshNonce();
  const show = (inner, status = 200) =>
    htmlResponse(page("Labyrinth: bot", heading(ctx.session, base, "bot") + inner + `<div id="tip" hidden></div>`, { app: base, css: REPORT_CSS + BOT_CSS, script: REPORT_JS + BUSY_JS + COPY_JS, nonce }), status, [secure(nonce)]);
  const back = `<a href="${home}">Back to Activity</a>`;
  const ip = text(ctx.form ? ctx.form.get("ip") : url.searchParams.get("ip")).toLowerCase();
  if (!ctx.form && url.searchParams.get("peek") === "1") return peek(env, ip);
  let failure = "";
  let unshared = "";
  const act = ctx.form ? ctx.form.get("do") : "";
  const again = (done = "") => new Response(null, { status: 303, headers: { location: `${pages.bot}?ip=${encodeURIComponent(ip)}${done}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  if (act === "unshare") {
    // An owner turns off any link, others only one they made.
    const key = text(ctx.form.get("key"));
    if (!mayBe(ctx.session.role || "owner", "owner") && !normalizeShares(await readDocForChange(env, KEYS.shares)).some((l) => l.key === key && madeBy(l, ctx.session))) return show(card("Not your link", `<p>Only an owner, or whoever made it, can turn off a shared link. ${back}</p>`, "full"), 403);
    await stopSharing(env, key);
    return again();
  }
  if (ctx.form && act !== "share") {
    let result;
    try {
      result = canQuery(env) && env.LABYRINTH_KV ? await lookUpAll(env, ip) : { error: "Labyrinth is not set up to look anything up." };
    } catch {
      result = { error: "That could not be looked up just now. Try again in a moment." };
    }
    failure = result.error || (result.failed.length ? `Not everything was answered: ${result.failed.join(", ")}. Try again later.` : "");
    // Back with a plain GET, so that a reload asks nobody anything.
    if (!failure) return new Response(null, { status: 303, headers: { location: `${pages.bot}?ip=${encodeURIComponent(ip)}&done=${result.looked ? "looked" : "fresh"}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  const wanted = Number(url.searchParams.get("campaign") || url.searchParams.get("gang"));
  // Its number says whether it is one of this account or of all of them (all-accounts.js).
  if (wanted && !ip) env = ofAccount(env, wanted < COPY_IDS ? "home" : "all");
  const [gangsDoc, knownDoc, rulesDoc, decisions, sites, worn, switches, others, namesDoc, sharesDoc, networksDoc] = await Promise.all([KEYS.gangs, KEYS.known, KEYS.rules, KEYS.decisions, KEYS.sites, KEYS.badges, KEYS.outside, KEYS.others, KEYS.names, KEYS.shares, KEYS.networks].map((key) => docOf(env, key)));
  const campaigns = normalizeGangs(gangsDoc);
  const { gangs } = campaigns;
  const gang = !ip && wanted ? gangBy(campaigns, wanted) : null;
  if (!gang && !(ADDRESS.test(ip) && numberOf(ip))) return show(card("Which bot?", `<p>${wanted && !ip ? "That campaign is not on the list any more." : "Press an address or a campaign to see everything it did."} ${back}</p>`, "full"), 404);
  if (!gang && isIgnored(env, ip)) return show(card("Left out", `<p>This address is one of yours, so nothing is recorded or shown about it. ${back}</p>`, "full"));
  if (!canQuery(env)) return show(card("Not set up", `<p>Analytics is not configured: set CF_ACCOUNT_ID and the LABYRINTH_AE_TOKEN secret.</p>`, "full"));

  const known = gang ? null : knownAs(knownDoc, ip);
  try {
    const [data, hosts, held] = await Promise.all([

      collectBot((query) => sql(env, query), { ips: gang ? Object.keys(gang.members) : [ip], dataset: datasetOf(env), time: happened(env), except: withoutIgnored(env) }),
      gang || env.LABYRINTH_LOOKUP_OFF ? null : hostNames(ip).catch(() => null),
      gang ? {} : answersHeld(env, ip),
    ]);
    const role = ctx.session.role || "owner";
    const on = switchesOf(switches, env);
    const sent = await sentWith(env, data.steps);
    data.sentKinds = mayOpen(role, "payloads") ? await kindsSent(data.steps, sent).catch(() => []) : [];
    data.holes = gang ? [] : await holesNow(env, data, on, sent).catch(() => []);
    const inGang = gang ? null : gangs.find((g) => Object.hasOwn(g.members, ip)) || null;
    const rules = withDecisions(normalizeRules(rulesDoc), decisions);
    const outside = { on, ipsum: on.ipsum && !gang ? await onIpsum(env, ip).catch(() => null) : null, said: saidOf(normalizeOutside(others).ips[ip], held[ip]) };
    const kit = gang ? null : kitOf(gangsDoc && gangsDoc.kits, rules).get(ip) || null;
    const sharing = sharingOn(switches, normalizeShares(sharesDoc));
    fillWho(data.who, networksDoc, !gang && on.abuse && outside.said ? outside.said.abuse : null);
    nameTesters(data.who, gangsDoc);
    if (act === "share" && sharing && !gang && env.LABYRINTH_ACCOUNT) {
      // Only what this account recorded itself is ever shown to others.
      const facts = await factsNow(ofAccount(env, "home"), ip, { host: url.hostname, hosts: hosts || [] });
      unshared = facts ? await shareBot(env, facts, ctx.form.get("days"), { email: ctx.session.email }).catch(() => "The link could not be saved just now. Try again in a moment.") : "Only visits to sites of this account can be shared, and there are none from this address.";
      if (!unshared) return again("&done=shared");
    } else if (act === "share" && sharing && !gang && num(data.totals.n)) {
      const words = await wordsOf(env, { sites, steps: data.steps, host: url.hostname, email: ctx.session.email });
      unshared = await shareBot(env, factsToShare(data, { ip, known, inGang, rules, words, worn, outside, hosts, whatItIs: foundOf(namesDoc, rulesDoc) }), ctx.form.get("days"), { email: ctx.session.email }).catch(() => "The link could not be saved just now. Try again in a moment.");
      if (!unshared) return again("&done=shared");
    }
    const link = normalizeShares(sharesDoc).find((l) => l.bot.ip === ip);
    const share = gang || !sharing || !mayPress(role, "bot", "share") || !env.LABYRINTH_KV || !num(data.totals.n) ? "" : shareMenu({ link, stop: mayBe(role, "owner") || Boolean(link && madeBy(link, ctx.session)), origin: url.origin, pages, ip, token: ctx.token, failure: unshared, made: url.searchParams.get("done") === "shared" });
    const done = text(url.searchParams.get("done"));
    // When it was last asked says that it worked, so a word of its own is only
    // for when that is not shown, or when nobody was asked again. `last` comes
    // from the panel as markup; what went wrong is text.
    const look = (last, again) => {
      const said = failure ? esc(failure) : [last, Object.hasOwn(LOOKED, done) && (!last || done === "fresh") ? LOOKED[done] : ""].filter(Boolean).join(" ");
      return askingOf(env, on).length || on.tor || on.drop ? `<form method="post" action="${pages.bot}" class="look"><input type="hidden" name="token" value="${esc(ctx.token)}"><input type="hidden" name="ip" value="${esc(ip)}">${said ? `<span role="status"${failure ? ` class="person"` : ""}>${said}</span>` : ""}<button type="submit" data-busy="Looking it up..."${again ? ` class="again"` : ""}>${again ? "Refresh" : "Look up now"}</button></form>` : "";
    };
    return show(
      drawBot(data, {
        look, whatItIs: foundOf(namesDoc, rulesDoc), share, inGang, kit, rules, sign: normalizeGangs(gangsDoc).signs[ip] || null,
        ip, gang, known, hosts, home,
        worn, outside,
        names: siteNames(sites),
        bot: pages.bot,
        gangsPage: pages.gangs,
      })
    );
  } catch (err) {
    console.log("labyrinth", "bot page:", String(err && err.message));
    return show(card("No answer", `<p>The records could not be read just now. Try again in a moment. ${back}</p>`, "full"), 502);
  }
}
