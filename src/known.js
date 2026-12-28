// Known bots: the search engines, AI crawlers and scanning services that say
// who they are. Whether that is true is checked as one arrives (arrive.js), and by
// the hourly run, which lists them all for the Known bots page. Nothing here changes what is trapped: a known bot
// that asks for bait gets it like any other.
//
// A user agent is a claim, and anybody can write "Googlebot" there. Any
// of these proves it:
//   list   the operator publishes the addresses its bot uses, and this is one
//   name   the address has a name under the operator's own domain, and that name
//          leads back to the same address, which only the operator can arrange
// That the network belongs to the operator (`owner`) proves less: whoever uses its AI
// or its machines comes from there too. And a link in a user agent is no name at all.
// An address that fails both is only called a fake where the operator says that all
// of its own would pass (`strict`). Otherwise it is shown as one that cannot be checked.
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { nearOne } from "./near.js";
import { ARRIVED, happened, isTogether, madeFrom, ofAccount, readShown, shownKey, sql, canQuery, readDoc, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { allOf, inWords, notYet, readIn, seenIn } from "./all-accounts.js";
import { addressCell, card, note, table, cell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { serviceFor } from "./classify.js";
import { BOTS, makerAt, makerIn, ownerOf } from "./makers.js";

const DAY = 86400;
export const KNOWN_WINDOW = 30;
export const KNOWN_LIMITS = { bots: 60, addresses: 80, hidden: 300, questions: 20, lists: 5, scored: 40 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;

const SCAN = "Scanner";
const UNKNOWN = "Unknown";
const SCANNERS = {
  LeakIX: ["Looks for data that was left open, and tells the owner", "leakix.org", "leakix.net"],
  Censys: ["Keeps a searchable map of everything on the internet", "censys-scanner.com", "censys.io"],
  "Palo Alto Xpanse": ["Maps what companies have facing the internet", "paloaltonetworks.com"],
  InternetMeasurement: ["Maps what is reachable on the internet", "internet-measurement.com"],
  Driftnet: ["Maps what is reachable on the internet", "driftnet.io"],
  Netcraft: ["Counts web servers and hunts for phishing", "netcraft.com"],
  Onyphe: ["Searches the internet for open servers", "onyphe.io", "onyphe.net"],
  ZoomEye: ["A Chinese search engine for open servers", "zoomeye.org"],
  BinaryEdge: ["Searches the internet for open servers", "binaryedge.ninja", "binaryedge.io"],
  Shadowserver: ["A charity that warns network owners about holes", "shadowserver.org"],
  Odin: ["Searches the internet for open servers", "getodin.com"],
  Modat: ["Maps devices that face the internet", "modat.io"],
  BitSight: ["Scores companies on their security", "bitsight.com"],
  "Recorded Future": ["Maps what companies have facing the internet", "recordedfuture.com"],
};

// Which known bot a user agent says it is, or null. One that only gives an
// address of its own is known by that address.
// `claim` is what it says, before anything is checked, and the name shownAs() gives it.
// One that says nothing, from a network that is a maker's own (org), is somebody there.
export function knownBot(userAgent, org = "") {
  const ua = String(userAgent || "").slice(0, 400);
  const bot = ua && makerIn(ua);
  if (bot) return { ...bot, claim: bot.name };
  const service = ua && serviceFor(ua);
  if (!service) {
    const owner = org && ownerOf(org);
    return owner ? { ...fromNetwork(owner.maker || owner.name, owner.ai), claim: "", at: [] } : null;
  }
  if (Object.hasOwn(SCANNERS, service)) {
    const [about, ...at] = SCANNERS[service];
    return { name: service, kind: SCAN, about, at, claim: service, given: service };
  }
  const maker = makerAt(service);
  return { name: service, kind: UNKNOWN, about: "", role: "link", maker, claim: service, given: "", at: service.includes("/") ? [] : maker ? BOTS.find((b) => b.maker === maker).at : [registered(service)] };
}
const fromNetwork = (maker, ai) => ({ name: ai ? `Probably somebody using ${maker}'s AI` : `From ${maker}'s network`, kind: ai ? "AI agent" : UNKNOWN, about: "", role: "network", given: "" });
// The part of a host that somebody registered: example.org for bots.example.org.
// Three parts are kept where the second is as short as the one of example.co.uk.
function registered(host) {
  const parts = host.split(".");
  if (parts.length < 2) return host;
  return parts.slice(-1 - (parts.at(-2).length > 3 ? 1 : 2)).join(".");
}
// What goes with a name that verdictOf() gave.
function partsOf(name) {
  const bot = BOTS.find((b) => b.name === name);
  if (bot) return { kind: bot.kind, role: bot.role || "crawler" };
  if (Object.hasOwn(SCANNERS, name)) return { kind: SCAN, role: "crawler" };
  const owner = BOTS.find((b) => b.own && fromNetwork(b.maker || b.name, b.ai).name === name);
  if (owner) return { kind: fromNetwork("", owner.ai).kind, role: "network" };
  if (!name.startsWith("Says it's ") || name.startsWith("Says it's from ")) return { kind: UNKNOWN, role: "link" };
  // A borrowed name is of the type it claims to be.
  const claimed = name.slice("Says it's ".length);
  const is = makerIn(claimed) || BOTS.find((b) => b.name === claimed);
  return { kind: is ? is.kind : Object.hasOwn(SCANNERS, claimed) ? SCAN : UNKNOWN, role: "" };
}

// ---- real or fake -----------------------------------------------------------

// An address as [bits, number], or null.
export function numberOf(ip) {
  const text = String(ip);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) {
    const parts = text.split(".").map(Number);
    return parts.every((p) => p < 256) ? [32, parts.reduce((n, p) => n * 256n + BigInt(p), 0n)] : null;
  }
  if (!/^[0-9a-f:]{2,39}$/i.test(text) || !text.includes(":")) return null;
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const [head, tail] = [halves[0], halves[1] || ""].map((half) => (half ? half.split(":") : []));
  const gap = 8 - head.length - tail.length;
  if (halves.length === 2 ? gap < 1 : gap !== 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? gap : 0).fill("0"), ...tail];
  return groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? [128, BigInt(`0x${groups.map((g) => g.padStart(4, "0")).join("")}`)] : null;
}
export function inRange(ip, range) {
  const [base, size] = String(range).split("/");
  const a = numberOf(ip);
  const b = numberOf(base);
  const bits = Number(size);
  if (!a || !b || a[0] !== b[0] || !/^\d{1,3}$/.test(size || "") || bits > a[0]) return false;
  const rest = BigInt(a[0] - bits);
  return a[1] >> rest === b[1] >> rest;
}
// The same for a long list: whether any holds it. Most are told apart by how they
// begin, which costs next to nothing.
export function inAny(ip, ranges) {
  const starts = ip.includes(":") ? `${ip.split(":")[0].toLowerCase()}:` : `${ip.split(".")[0]}.`;
  return ranges.some((range) => (range.startsWith(starts) || Number(range.split("/")[1]) < (ip.includes(":") ? 16 : 8)) && inRange(ip, range));
}
const reversed = (ip) => {
  const [bits, value] = numberOf(ip);
  return bits === 32 ? `${String(ip).split(".").reverse().join(".")}.in-addr.arpa` : `${[...value.toString(16).padStart(32, "0")].reverse().join(".")}.ip6.arpa`;
};
// Whether a name is one of these domains or under one.
const under = (name, domains) => domains.some((d) => name === d || name.endsWith(`.${d}`));

const HOST = /^(?=.{4,200}$)[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
async function dns(name, type) {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`DNS ${res.status}`);
  const body = await res.json();
  if (body.Status !== 0 && body.Status !== 3) throw new Error(`DNS status ${body.Status}`);
  return (body.Answer || []).map((a) => String(a.data).toLowerCase().replace(/\.$/, ""));
}
// The names an address goes by, for the bot page.
export const hostNames = async (ip) => (await dns(reversed(ip), "PTR")).filter((name) => HOST.test(name));
async function published(url) {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "labyrinth" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`list ${res.status}`);
  const { prefixes } = await res.json();
  if (!Array.isArray(prefixes) || !prefixes.length) throw new Error("an empty list");
  return prefixes.map((p) => p.ipv4Prefix || p.ipv6Prefix).filter(Boolean);
}

// [verdict, how, name] for one address: "real", "fake" or "open", what proved it, and who
// it is then. org is who its network is registered to. Throws when something that was
// asked did not answer: then nothing is concluded, and it is tried again.
async function verdictOf(ip, bot, listOf, org = "", ask = dns) {
  if (bot.role === "network") return ["open", "owner", bot.name];
  const unsure = `Says it's ${bot.role === "link" ? "from " : ""}${bot.given || bot.name}`;
  if (!numberOf(ip)) return ["open", "", unsure];
  // A list that cannot be read proves nothing against anybody.
  let sure = bot.strict === true;
  // Its own list first, then those of what else its maker sends out: the list says
  // which of them it is, whatever name it gives.
  const family = bot.maker ? BOTS.filter((b) => b.maker === bot.maker).sort((a, b) => (b.name === bot.name) - (a.name === bot.name)) : [bot];
  const read = new Set();
  for (const one of family) {
    for (const url of one.lists || []) {
      if (read.has(url)) continue;
      read.add(url);
      const ranges = await listOf(url);
      if (!ranges) sure = false;
      else if (inAny(ip, ranges)) return ["real", "list", one.name];
    }
  }
  const at = [...new Set(family.flatMap((one) => one.at).concat(bot.at))];
  if (at.length) {
    for (const name of (await ask(reversed(ip), "PTR")).slice(0, 2)) {
      if (!HOST.test(name) || !under(name, at)) continue;
      const back = await ask(name, ip.includes(":") ? "AAAA" : "A");
      const mine = numberOf(ip)[1];
      if (!back.some((a) => numberOf(a) && numberOf(a)[1] === mine)) continue;
      // Google gives the machines that fetch for a person a name of their own.
      if (bot.maker === "Google") return ["real", "name", family.find((one) => one.role === (/^google-proxy-|\.gae\.googleusercontent\.com$/.test(name) ? "asked" : bot.role === "agent" ? "agent" : "crawler")).name];
      return ["real", "name", bot.name];
    }
  }
  if (bot.own && bot.own.test(org)) return ["open", "owner", unsure];
  return [sure ? "fake" : "open", "", unsure];
}

// The lists operators publish, as last read: { url: { at, ranges } }. The hourly run
// reads them anew once a day, and whoever arrives is compared with what is kept.
function normalizeMakers(doc, now) {
  const lists = {};
  const had = doc && typeof doc === "object" && doc.lists && typeof doc.lists === "object" ? doc.lists : {};
  for (const url of LISTS) {
    const one = Object.hasOwn(had, url) ? had[url] : null;
    if (one && Array.isArray(one.ranges) && now / 1000 - count(one.at) < 7 * DAY) lists[url] = { at: count(one.at), ranges: one.ranges.filter((r) => typeof r === "string").slice(0, 3000) };
  }
  return { v: 1, lists };
}
const LISTS = [...new Set(BOTS.flatMap((b) => b.lists || []))];

// ---- as one arrives ---------------------------------------------------------

// Many copies of the Worker write here at once, so it is a table. The hourly run
// puts what it says into the document, and rows go after a month.
export const CLAIMS = "CREATE TABLE IF NOT EXISTS said (ip TEXT NOT NULL, claim TEXT NOT NULL, at INTEGER NOT NULL, name TEXT NOT NULL, verdict TEXT NOT NULL, proof TEXT NOT NULL, PRIMARY KEY (ip, claim)) STRICT, WITHOUT ROWID";
let makers = { doc: null, at: 0 };
export const forgetMakers = () => void (makers = { doc: null, at: 0 });

// Checks what a new bot says it is, and writes it down. No list is read from its
// operator here. One that would be a fake, but for a list that is not kept, waits
// for the hourly run.
export async function checkClaim(env, bot, ip, org, now = Date.now()) {
  if (!makers.doc || now - makers.at > 3600000) makers = { doc: normalizeMakers(await nearOne(env, KEYS.makers, { slow: true }), now), at: now };
  let missing = false;
  const listOf = (url) => {
    const one = makers.doc.lists[url];
    if (!one) missing = true;
    return one ? one.ranges : null;
  };
  let found = ["", "", bot.name];
  try {
    found = await verdictOf(ip, bot, listOf, org);
    if (missing && found[0] !== "real" && bot.role !== "network") found = ["", "", bot.name];
  } catch {
    // Nobody answered, so nothing is known yet.
  }
  await env.LABYRINTH_DB.prepare("INSERT OR REPLACE INTO said (ip, claim, at, name, verdict, proof) VALUES (?, ?, ?, ?, ?, ?)").bind(ip, bot.claim, Math.floor(now / 1000), found[2], found[0], found[1]).run();
  return found[0];
}

// The document, with who was checked on arrival since.
export async function readKnown(env) {
  const [had, rows] = await Promise.all([
    readShown(env, KEYS.known),
    // No table yet means nobody arrived.
    env.LABYRINTH_DB ? env.LABYRINTH_DB.prepare("SELECT ip, claim, at, name, verdict, proof FROM said ORDER BY at DESC LIMIT 500").all().then((r) => r.results || [], () => []) : [],
  ]);
  if (!rows.length) return had;
  const doc = { ...normalizeKnown(had), ...(had && had.alone ? { alone: true } : {}) };
  for (const r of rows) {
    const [ip, at, name] = [String(r.ip), count(r.at), clean(r.name, 60)];
    if (!ADDRESS.test(ip) || !name) continue;
    const claim = clean(r.claim, 60);
    // Under another name than when it was looked at last.
    const before = doc.bots.find((b) => Object.hasOwn(b.ips, ip) && b.ips[ip][3] === claim);
    if (before && before.name !== name) {
      if (before.ips[ip][0] && before.ips[ip][1] >= at) continue;
      delete before.ips[ip];
      before.addresses = Math.max(0, before.addresses - 1);
    }
    let bot = doc.bots.find((b) => b.name === name);
    if (!bot) {
      if (doc.bots.length >= KNOWN_LIMITS.bots) continue;
      doc.bots.push((bot = { name, ...partsOf(name), about: "", given: "", addresses: 0, probes: 0, ms: 0, last: at, ips: {} }));
    }
    const mine = bot.ips[ip];
    if (mine && mine[0] && mine[1] >= at) continue;
    if (!mine && at > doc.at) {
      bot.addresses++;
      bot.probes++;
      bot.last = Math.max(bot.last, at);
    }
    bot.ips[ip] = [VERDICTS.has(r.verdict) ? r.verdict : "", at, PROOFS.has(r.proof) ? r.proof : "", claim];
  }
  return { ...doc, bots: doc.bots.filter((b) => Object.keys(b.ips).length) };
}

// What was found out about each address, for a page that lists them. Several come
// from one address now and then, and `all` holds what each of them says it is.
export function verdictsOf(doc) {
  const out = new Map();
  for (const b of normalizeKnown(doc).bots) {
    for (const [ip, [verdict, , , claim]] of Object.entries(b.ips)) {
      if (!verdict) continue;
      const one = { name: b.name, verdict, claim: claim === undefined ? b.name : claim, role: b.role };
      const all = [...((out.get(ip) || {}).all || []), one];
      out.set(ip, { ...one, all });
    }
  }
  return out;
}
// The one that says the most against an address, for a page about nothing else. What it
// is held to is never less than what any other client there would be.
const WORST = (one) => (one.verdict === "fake" ? 0 : one.role === "network" ? 1 : one.verdict !== "real" ? 2 : one.role !== "crawler" ? 3 : 4);
export const knownAs = (doc, ip) => knownIn(doc)(ip);
export const knownIn = (doc) => {
  const { bots } = normalizeKnown(doc);
  return (ip) => {
    const all = bots.filter((b) => Object.hasOwn(b.ips, ip)).map((b) => ({ name: b.name, kind: b.kind, role: b.role, given: b.given, verdict: b.ips[ip][0], proof: b.ips[ip][2] || "" }));
    return all.sort((a, b) => WORST(a) - WORST(b))[0] || null;
  };
};

// ---- the hourly run ---------------------------------------------------------

const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const VERDICTS = new Set(["real", "fake", "open"]);
const PROOFS = new Set(["owner", "list", "name"]);
const ROLE = new Set(["crawler", "asked", "agent", "network", "link", ""]);

export function normalizeKnown(doc) {
  const out = { v: 2, at: 0, bots: [] };
  if (!doc || typeof doc !== "object") return out;
  out.at = count(doc.at);
  for (const b of (Array.isArray(doc.bots) ? doc.bots : []).slice(0, KNOWN_LIMITS.bots)) {
    if (!b || typeof b !== "object" || !clean(b.name, 60)) continue;
    const ips = {};
    for (const [ip, had] of Object.entries(b.ips && typeof b.ips === "object" ? b.ips : {}).slice(0, KNOWN_LIMITS.addresses)) {
      if (ADDRESS.test(ip)) ips[ip] = Array.isArray(had) && VERDICTS.has(had[0]) ? [had[0], count(had[1]), PROOFS.has(had[2]) ? had[2] : "", ...(typeof had[3] === "string" ? [clean(had[3], 60)] : [])] : ["", 0, ""];
    }
    out.bots.push({ name: clean(b.name, 60), kind: clean(b.kind, 40), role: ROLE.has(b.role) ? b.role : "crawler", given: clean(b.given, 40), about: clean(b.about, 120), addresses: count(b.addresses), probes: count(b.probes), ms: count(b.ms), ...readIn(b.in), last: count(b.last), ips });
  }
  return out;
}

// The addresses to leave out when known bots are hidden. One that only
// pretends is not a known bot, and stays in sight, like somebody who only comes from
// a maker's network.
export function knownAddresses(doc) {
  const out = [];
  for (const b of normalizeKnown(doc).bots) for (const [ip, [verdict]] of Object.entries(b.ips)) if (verdict !== "fake" && b.role !== "network" && out.length < KNOWN_LIMITS.hidden) out.push(ip);
  return out;
}

// The same as a piece of a WHERE clause. Each has been checked to be nothing
// but an address, so it is safe there.
export function withoutKnown(doc) {
  const list = knownAddresses(doc);
  return list.length ? ` AND index1 NOT IN (${list.map((ip) => `'${ip}'`).join(", ")})` : "";
}

export async function noteKnown(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  // Of all accounts together, for the page (all-accounts.js): what is known about an address here
  // counts there too, and nobody outside is asked about the others.
  const both = isTogether(env);
  const [had, before] = await Promise.all([both ? null : readDoc(env, KEYS.known), readKnown(ofAccount(env, "home"))]);
  if (!both && before && had && had.v === 2 && new Date(now).getUTCHours() % 3 !== 0 && !normalizeKnown(before).bots.some((b) => Object.values(b.ips).some(([v]) => !v))) return "not due";
  const seconds = Math.floor(now / 1000);
  const rows = await sql(
    env,
    `SELECT index1 AS ip, blob4 AS ua, blob6 AS org, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, max(${both ? happened(env) : ARRIVED}) AS last ` +
      `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${KNOWN_WINDOW}' DAY${withoutIgnored(env)} GROUP BY ip, ua, org ORDER BY n DESC LIMIT 1500`
  );
  // What each address said it was, and what came of it.
  const was = new Map(normalizeKnown(before).bots.flatMap((b) => Object.entries(b.ips).map(([ip, one]) => [`${ip} ${one[3] ?? b.name}`, [...one.slice(0, 3), b.name]])));
  const claims = new Map();
  for (const r of rows) {
    const bot = ADDRESS.test(String(r.ip)) ? knownBot(r.ua, String(r.org || "")) : null;
    if (!bot) continue;
    const key = `${r.ip} ${bot.claim}`;
    const c = claims.get(key) || { bot, ip: String(r.ip), org: "", probes: 0, ms: 0, last: 0 };
    claims.set(key, c);
    c.org ||= String(r.org || "");
    c.probes += count(r.n);
    c.ms += count(r.ms);
    c.last = Math.max(c.last, count(r.last));
  }

  // The free plan allows a run only so many questions to the outside, so the answers
  // are kept: what was proved for a month, the rest for three days. Being on a list
  // that is here costs no question. Those never checked come first, and one of every
  // bot before the second of any: some have dozens of addresses.
  const lists = new Map();
  const kept = normalizeMakers(await readDoc(env, KEYS.makers), now);
  let read = 0;
  const listOf = (url) => {
    if (!lists.has(url)) {
      const had = kept.lists[url];
      if (both) {
        if (had) return had.ranges;
        throw new Error("not for all accounts");
      }
      if (had && seconds - had.at < DAY) return had.ranges;
      if (read >= KNOWN_LIMITS.lists) {
        if (had) return had.ranges;
        throw new Error("enough for this run");
      }
      read++;
      lists.set(url, published(url).then((ranges) => ((kept.lists[url] = { at: seconds, ranges }), ranges), () => (had ? had.ranges : null)));
    }
    return lists.get(url);
  };
  let questions = 0;
  const ask = (name, type) => {
    if (both || questions >= KNOWN_LIMITS.questions) throw new Error("enough for this run");
    questions++;
    return dns(name, type);
  };
  let checked = 0;
  const bots = new Map();
  const turns = new Map();
  for (const c of [...claims.values()].sort((a, b) => b.probes - a.probes)) {
    c.had = was.get(`${c.ip} ${c.bot.claim}`) || ["", 0, "", c.bot.name];
    c.due = !c.had[0] || seconds - c.had[1] >= (c.had[0] === "real" ? 30 : 3) * DAY;
    if (c.due) turns.set(c.bot.claim, (c.turn = (turns.get(c.bot.claim) || 0) + 1));
  }
  const order = (c) => (c.had[0] ? 1e6 : 0) + (c.turn || 0);
  for (const { bot, ip, org, probes, ms, last, had, due } of [...claims.values()].sort((a, b) => order(a) - order(b) || b.probes - a.probes)) {
    let [verdict, at, how, name] = had;
    if (due) {
      // Where there is nothing to ask, the answer is free.
      const free = bot.role === "network" || (!bot.at.length && !bot.lists);
      try {
        [verdict, how, name] = await verdictOf(ip, bot, listOf, org, ask);
        at = seconds;
        if (!free) checked++;
      } catch {
        // No answer is not an answer: what was known stands.
        if (both) verdict ||= "open";
      }
    }
    if (!bots.has(name)) bots.set(name, { name, ...partsOf(name), about: (BOTS.find((b) => b.name === name) || (name === bot.name ? bot : { about: "" })).about, given: "", addresses: 0, probes: 0, ms: 0, last: 0, ips: {} });
    const b = bots.get(name);
    b.given ||= bot.given || "";
    b.addresses++;
    b.probes += probes;
    b.ms += ms;
    b.last = Math.max(b.last, last);
    if (Object.keys(b.ips).length < KNOWN_LIMITS.addresses) b.ips[ip] = [verdict, at, how, bot.claim];
  }
  const out = [...bots.values()].sort((a, b) => b.probes - a.probes).slice(0, KNOWN_LIMITS.bots);
  if (both) {
    const seen = await seenIn(env, [...new Set(out.flatMap((b) => Object.keys(b.ips)))]);
    for (const b of out) b.in = allOf(seen, Object.keys(b.ips));
    await writeDoc(env, shownKey(env, KEYS.known), { v: 2, at: seconds, bots: out, all: madeFrom(env) });
    return `${out.length} bots`;
  }
  // Whatever room is left goes to the lists that are a day old, so that they are
  // here when somebody arrives.
  if (env.LABYRINTH_DB) await Promise.all(LISTS.filter((url) => !kept.lists[url] || seconds - kept.lists[url].at >= DAY).slice(0, Math.max(0, KNOWN_LIMITS.lists - read)).map((url) => listOf(url)));
  if (read) await writeDoc(env, KEYS.makers, kept);
  if (env.LABYRINTH_DB) await env.LABYRINTH_DB.prepare("DELETE FROM said WHERE at < ?").bind(seconds - 30 * DAY).run().catch(() => null);
  await writeDoc(env, KEYS.known, { v: 2, at: seconds, bots: out });
  return `${out.length} bots, ${checked} addresses checked`;
}

// ---- the page ---------------------------------------------------------------

const CHECKED = { real: ["real", "Verified"], fake: ["fake", "Fake"], open: ["open", "Not verified"], "": ["open", "Being checked"] };
const HOW = { list: "Published list", name: "Name leads back", owner: "Network owner only" };
function checkedOf({ ips, role }) {
  const all = Object.values(ips);
  const verdict = ["fake", "real", "open", ""].find((v) => all.some(([had]) => had === v)) || (role === "link" ? "open" : "");
  const [cls, word] = role === "network" ? ["open", "From its network"] : CHECKED[verdict];
  const how = [...new Set(all.map(([, , proof]) => HOW[proof]).filter(Boolean))].join(", ") || (verdict === "fake" ? "On no list" : verdict !== "open" ? "" : role === "link" ? "A link proves nothing" : "Nothing to check it by");
  return { word: { html: `<span class="${cls}">${word}</span>`, sort: word }, how };
}

export function drawKnown(doc, bot = "", marks = null, accounts = () => "") {
  const { bots, at } = normalizeKnown(doc);
  const lead = `<p class="lead">Bots that say who they are, what each is here for, and whether that could be checked. From the probes of the last ${KNOWN_WINDOW} days: they are trapped and counted like any other bot.</p>`;
  if (!bots.length) return lead + card("No known bots yet", `<p>${at ? "None has asked for bait so far." : "The list is made within the hour."}</p>`, "full");
  return (
    lead +
    card(
      "Known bots",
      table(
        "known",
        "known-bots",
        [
          { name: "Who" },
          { name: "Type" },
          { name: "Calls itself" },
          { name: "Checked" },
          { name: "Score", x: "n", desc: true },
          { name: "Addresses", num: true },
          { name: "Probes", num: true, sorted: true },
          { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true },
        ],
        bots.map((b, i) => {
          const is = checkedOf(b);
          const cells = [
            { html: `<details><summary>${esc(b.name)}</summary></details>`, sort: b.name },
            cell(partsOf(b.name).kind),
            cell(b.given || "-"),
            is.word,
            { html: bot ? `<span data-score="${i}">...</span>` : "–", sort: "" },
            numCell(b.addresses),
            numCell(b.probes),
            { html: when(b.last), sort: b.last },
          ];
          const lines = [
            ["What it does", esc(b.about)],
            ["How it was checked", is.how],
            ["Time wasted", duration(b.ms)],
            ["Account", esc(accounts(b.in))],
            ["Addresses", `<span class="ips"${bot ? ` data-bot="${i}"` : ""}>${Object.keys(b.ips).map((ip) => `<span${bot ? ` data-ip="${esc(ip)}"` : ""}>${addressCell(ip, bot, marks).html}</span>`).join("")}</span>`],
          ];
          cells.more = `<div><dl class="facts">${lines.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl></div>`;
          return cells;
        })
      ) +
        note(
          `Anybody can call a bot Googlebot. <b>Verified</b> means the address is on the list its maker publishes, or has a host name that only its maker can give it. ` +
            `<b>Fake</b> means it is neither, for a maker whose own bots always are. The score is the highest among its addresses, each the one on its own page. A verified crawler's is held at 15 or less until it does what no crawler does, such as trying a known attack. Then the score says what it did.${at ? ` Last looked at ${when(at)}.` : ""}`
        ),
      "full"
    )
  );
}

export const KNOWN_CSS = `#known td .sub{display:block;margin:0;font-size:14px;white-space:normal;max-width:9.5rem}.real{color:var(--green)}.fake{color:var(--bad);font-weight:600}.open{color:var(--dim)}td details summary{display:list-item;cursor:pointer;color:var(--dim)}`;

// Which addresses are scored together: all of them, in the order of the page.
const scoredIn = (doc) => [...new Set(normalizeKnown(doc).bots.flatMap((b) => Object.keys(b.ips)))];
async function scoresPart(env, part) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
  if (!canQuery(env) || !Number.isInteger(part) || part < 0) return json({}, 404);
  try {
    const all = scoredIn(await readKnown(env));
    const { scoresFor } = await import("./bot.js");
    const from = part * KNOWN_LIMITS.scored;
    return json({ scores: await scoresFor(env, all.slice(from, from + KNOWN_LIMITS.scored)), next: from + KNOWN_LIMITS.scored < all.length ? part + 1 : 0 });
  } catch (err) {
    console.log("labyrinth", "known bots, scores:", String(err && err.message));
    return json({}, 502);
  }
}
// Fills them in. A bot gets its number once all of its addresses have one.
export const SCORES_JS = `
(async () => {
  const got = new Map();
  const fill = (done) => {
    for (const el of document.querySelectorAll("[data-score]:not([data-done])")) {
      const ips = [...document.querySelectorAll('[data-bot="' + el.dataset.score + '"] [data-ip]')];
      if (!done && !ips.every((ip) => got.has(ip.dataset.ip))) continue;
      const all = ips.map((ip) => [ip, got.get(ip.dataset.ip)]).filter(([, one]) => one).sort((a, b) => b[1][0] - a[1][0]);
      el.dataset.done = "";
      el.textContent = all.length ? all[0][1][0] : "\u2013";
      el.closest("td").dataset.v = all.length ? all[0][1][0] : "";
      const why = all.find(([, one]) => one[1]);
      if (why) {
        const said = document.createElement("span");
        said.className = "sub";
        const same = all.filter(([, one]) => one[1] === why[1][1]).length;
        said.textContent = ips.length > 1 ? same + " of " + ips.length + " " + why[1][1] : why[1][1][0].toUpperCase() + why[1][1].slice(1);
        el.after(said);
      }
      for (const [ip, one] of all) {
        const n = document.createElement("span");
        n.className = "open";
        n.textContent = " " + one[0];
        ip.append(n);
      }
      if (all.length) all[0][0].parentNode.prepend(...all.map(([ip]) => ip));
    }
  };
  try {
    for (let part = 0, more = true; more; ) {
      const res = await fetch("?scores=" + part, { credentials: "same-origin", headers: { accept: "application/json" } });
      if (res.redirected || !res.ok) break;
      const { scores, next } = await res.json();
      for (const [ip, one] of Object.entries(scores)) got.set(ip, one);
      fill(!next);
      more = next > part;
      part = next;
    }
  } catch {}
  fill(true);
})();
`;

export async function known(request, env, ctx) {
  const wanted = new URL(request.url).searchParams.get("scores");
  if (wanted !== null) return scoresPart(env, wanted === "" ? -1 : Number(wanted));
  const [{ marksOf, readBadges }, { GANGS_CSS }, { accountNav }] = await Promise.all([import("./badges.js"), import("./gangs.js"), import("./accounts.js")]);
  const [doc, badges] = await Promise.all([readKnown(env), readBadges(env)]);
  const body = heading(ctx.session, ctx.base, "known") + accountNav(env, `${ctx.base}/known`, true) + notYet(env, doc) + drawKnown(doc, `${ctx.base}/bot`, marksOf(badges), inWords(env)) + `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: known bots", body, { app: ctx.base, css: REPORT_CSS + GANGS_CSS + KNOWN_CSS, script: REPORT_JS + SCORES_JS, nonce }), 200, [secure(nonce)]);
}
