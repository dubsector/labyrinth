// Known bots: the search engines, AI crawlers and scanning services that say
// who they are. Whether that is true is checked as one arrives (arrive.js), and by
// the hourly run, which lists them all for the Known bots page. Nothing here changes what is trapped: a known bot
// that asks for bait gets it like any other.
//
// A user agent is a claim, and anybody can write "Googlebot" there. Any
// of these proves it:
//   owner  the network is registered to the operator itself, which Cloudflare says
//          with every request, and the operator rents none of it out (makers.js)
//   list   the operator publishes the addresses its bot uses, and this is one
//   name   the address has a name under the operator's own domain, and that name
//          leads back to the same address, which only the operator can arrange
// An address that fails both is only called a fake where the operator says that all
// of its own would pass (`strict`). Otherwise it is shown as one that cannot be checked.
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, canQuery, readDoc, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { addressCell, card, note, table, cell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { serviceFor } from "./classify.js";
import { BOTS, makerIn } from "./makers.js";

const DAY = 86400;
export const KNOWN_WINDOW = 30;
export const KNOWN_LIMITS = { bots: 60, addresses: 80, hidden: 300, names: 8, lists: 3 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;

const SCAN = "Scanning service";
const OWN_ADDRESS = "Gives its own address";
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
};

// Which known bot a user agent says it is, or null. One that only gives an
// address of its own is known by that address.
export function knownBot(userAgent) {
  const ua = String(userAgent || "").slice(0, 400);
  if (!ua) return null;
  const bot = makerIn(ua);
  if (bot) return bot;
  const service = serviceFor(ua);
  if (!service) return null;
  if (Object.hasOwn(SCANNERS, service)) {
    const [about, ...at] = SCANNERS[service];
    return { name: service, kind: SCAN, about, at };
  }
  return { name: service, kind: OWN_ADDRESS, about: "", at: service.includes("/") ? [] : [registered(service)] };
}
// The part of a host that somebody registered: example.org for bots.example.org.
// Three parts are kept where the second is as short as the one of example.co.uk.
function registered(host) {
  const parts = host.split(".");
  return parts.slice(-1 - (parts.at(-2).length > 3 ? 1 : 2)).join(".");
}
const kindOf = (name) => (BOTS.find((b) => b.name === name) || (Object.hasOwn(SCANNERS, name) ? { kind: SCAN } : { kind: OWN_ADDRESS })).kind;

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

// [verdict, how] for one address: "real", "fake" or "open", and what proved it. org is
// who its network is registered to. Throws when something that was
// asked did not answer: then nothing is concluded, and it is tried again.
async function verdictOf(ip, bot, listOf, org = "") {
  if (!numberOf(ip)) return ["open", ""];
  if (bot.own && bot.own.test(org)) return ["real", "owner"];
  // A list that cannot be read proves nothing against anybody.
  let sure = bot.strict === true;
  for (const url of bot.lists || []) {
    const ranges = await listOf(url);
    if (!ranges) sure = false;
    else if (ranges.some((range) => inRange(ip, range))) return ["real", "list"];
  }
  if (bot.at.length) {
    for (const name of (await dns(reversed(ip), "PTR")).slice(0, 2)) {
      if (!HOST.test(name) || !under(name, bot.at)) continue;
      const back = await dns(name, ip.includes(":") ? "AAAA" : "A");
      const mine = numberOf(ip)[1];
      if (back.some((a) => numberOf(a) && numberOf(a)[1] === mine)) return ["real", "name"];
    }
  }
  return [sure ? "fake" : "open", ""];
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
const LISTS = BOTS.flatMap((b) => b.lists || []);

// ---- as one arrives ---------------------------------------------------------

// Many copies of the Worker write here at once, so it is a table. The hourly run
// puts what it says into the document, and rows go after a month.
export const CLAIMS = "CREATE TABLE IF NOT EXISTS claims (ip TEXT PRIMARY KEY, at INTEGER NOT NULL, name TEXT NOT NULL, verdict TEXT NOT NULL, proof TEXT NOT NULL) STRICT, WITHOUT ROWID";
let makers = { doc: null, at: 0 };
export const forgetMakers = () => void (makers = { doc: null, at: 0 });

// Checks what a new bot says it is, and writes it down. No list is read from its
// operator here. One that would be a fake, but for a list that is not kept, waits
// for the hourly run.
export async function checkClaim(env, bot, ip, org, now = Date.now()) {
  if (!makers.doc || now - makers.at > 3600000) makers = { doc: normalizeMakers(await env.LABYRINTH_KV.get(KEYS.makers, { type: "json", cacheTtl: 3600 }), now), at: now };
  let missing = false;
  const listOf = (url) => {
    const one = makers.doc.lists[url];
    if (!one) missing = true;
    return one ? one.ranges : null;
  };
  let found = ["", ""];
  try {
    found = await verdictOf(ip, bot, listOf, org);
    if (missing && found[0] !== "real") found = ["", ""];
  } catch {
    // Nobody answered, so nothing is known yet.
  }
  await env.LABYRINTH_DB.prepare("INSERT OR REPLACE INTO claims (ip, at, name, verdict, proof) VALUES (?, ?, ?, ?, ?)").bind(ip, Math.floor(now / 1000), bot.name, ...found).run();
  return found[0];
}

// The document, with who was checked on arrival since.
export async function readKnown(env) {
  const [had, rows] = await Promise.all([
    readDoc(env, KEYS.known),
    // No table yet means nobody arrived.
    env.LABYRINTH_DB ? env.LABYRINTH_DB.prepare("SELECT ip, at, name, verdict, proof FROM claims ORDER BY at DESC LIMIT 500").all().then((r) => r.results || [], () => []) : [],
  ]);
  if (!rows.length) return had;
  const doc = normalizeKnown(had);
  for (const r of rows) {
    const [ip, at, name] = [String(r.ip), count(r.at), clean(r.name, 60)];
    if (!ADDRESS.test(ip) || !name) continue;
    let bot = doc.bots.find((b) => b.name === name);
    if (!bot) {
      if (doc.bots.length >= KNOWN_LIMITS.bots) continue;
      doc.bots.push((bot = { name, kind: kindOf(name), about: "", addresses: 0, probes: 0, ms: 0, last: at, ips: {} }));
    }
    const mine = bot.ips[ip];
    if (mine && mine[0] && mine[1] >= at) continue;
    if (!mine && at > doc.at) {
      bot.addresses++;
      bot.probes++;
      bot.last = Math.max(bot.last, at);
    }
    bot.ips[ip] = [VERDICTS.has(r.verdict) ? r.verdict : "", at, PROOFS.has(r.proof) ? r.proof : ""];
  }
  return doc;
}

// What was found out about each address, for a page that lists them.
export function verdictsOf(doc) {
  const out = new Map();
  for (const b of normalizeKnown(doc).bots) for (const [ip, [verdict]] of Object.entries(b.ips)) if (verdict) out.set(ip, { name: b.name, verdict });
  return out;
}

// ---- the hourly run ---------------------------------------------------------

const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const VERDICTS = new Set(["real", "fake", "open"]);
const PROOFS = new Set(["owner", "list", "name"]);

export function normalizeKnown(doc) {
  const out = { v: 1, at: 0, bots: [] };
  if (!doc || typeof doc !== "object") return out;
  out.at = count(doc.at);
  for (const b of (Array.isArray(doc.bots) ? doc.bots : []).slice(0, KNOWN_LIMITS.bots)) {
    if (!b || typeof b !== "object" || !clean(b.name, 60)) continue;
    const ips = {};
    for (const [ip, had] of Object.entries(b.ips && typeof b.ips === "object" ? b.ips : {}).slice(0, KNOWN_LIMITS.addresses)) {
      if (ADDRESS.test(ip)) ips[ip] = Array.isArray(had) && VERDICTS.has(had[0]) ? [had[0], count(had[1]), PROOFS.has(had[2]) ? had[2] : ""] : ["", 0, ""];
    }
    out.bots.push({ name: clean(b.name, 60), kind: clean(b.kind, 40), about: clean(b.about, 120), addresses: count(b.addresses), probes: count(b.probes), ms: count(b.ms), last: count(b.last), ips });
  }
  return out;
}

// The addresses to leave out when known bots are hidden. One that only
// pretends is not a known bot, and stays in sight.
export function knownAddresses(doc) {
  const out = [];
  for (const b of normalizeKnown(doc).bots) for (const [ip, [verdict]] of Object.entries(b.ips)) if (verdict !== "fake" && out.length < KNOWN_LIMITS.hidden) out.push(ip);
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
  const before = await readKnown(env);
  if (before && new Date(now).getUTCHours() % 3 !== 0 && !normalizeKnown(before).bots.some((b) => Object.values(b.ips).some(([v]) => !v))) return "not due";
  const seconds = Math.floor(now / 1000);
  const rows = await sql(
    env,
    `SELECT index1 AS ip, blob4 AS ua, blob6 AS org, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, max(toUnixTimestamp(timestamp)) AS last ` +
      `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${KNOWN_WINDOW}' DAY AND blob4 != ''${withoutIgnored(env)} GROUP BY ip, ua, org ORDER BY n DESC LIMIT 1500`
  );
  const was = new Map(normalizeKnown(before).bots.map((b) => [b.name, b.ips]));
  const bots = new Map();
  for (const r of rows) {
    const bot = ADDRESS.test(String(r.ip)) ? knownBot(r.ua) : null;
    if (!bot) continue;
    if (!bots.has(bot.name)) bots.set(bot.name, { bot, probes: 0, ms: 0, last: 0, ips: new Map() });
    const b = bots.get(bot.name);
    b.probes += count(r.n);
    b.ms += count(r.ms);
    b.last = Math.max(b.last, count(r.last));
    b.ips.set(String(r.ip), String(r.org || "") || b.ips.get(String(r.ip)) || "");
  }
  const listed = [...bots.values()].sort((a, b) => b.probes - a.probes).slice(0, KNOWN_LIMITS.bots);

  // The free plan allows a run only so many questions to the outside, so a few
  // addresses are checked each time and the answers are kept: what was proved
  // for a month, the rest for three days.
  const lists = new Map();
  const kept = normalizeMakers(await readDoc(env, KEYS.makers), now);
  let read = 0;
  const listOf = (url) => {
    if (!lists.has(url)) {
      const had = kept.lists[url];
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
  let left = KNOWN_LIMITS.names;
  let checked = 0;
  const out = [];
  for (const { bot, probes, ms, last, ips } of listed) {
    const said = {};
    const had = was.get(bot.name) || {};
    for (const [ip, org] of [...ips].slice(0, KNOWN_LIMITS.addresses)) {
      const [verdict, at, how] = had[ip] || ["", 0, ""];
      said[ip] = [verdict, at, how];
      if (verdict && seconds - at < (verdict === "real" ? 30 : 3) * DAY) continue;
      if (!bot.at.length && !bot.lists) {
        said[ip] = ["open", seconds, ""];
        continue;
      }
      if (left <= 0) continue;
      left--;
      try {
        const [now, proof] = await verdictOf(ip, bot, listOf, org);
        said[ip] = [now, seconds, proof];
        checked++;
      } catch {
        // No answer is not an answer: what was known stands.
      }
    }
    out.push({ name: bot.name, kind: bot.kind, about: bot.about, addresses: ips.size, probes, ms, last, ips: said });
  }
  // Whatever room is left goes to the lists that are a day old, so that they are
  // here when somebody arrives.
  if (env.LABYRINTH_DB) await Promise.all(LISTS.filter((url) => !kept.lists[url] || seconds - kept.lists[url].at >= DAY).slice(0, Math.max(0, KNOWN_LIMITS.lists - read)).map((url) => listOf(url)));
  if (read) await writeDoc(env, KEYS.makers, kept);
  if (env.LABYRINTH_DB) await env.LABYRINTH_DB.prepare("DELETE FROM claims WHERE at < ?").bind(seconds - 30 * DAY).run().catch(() => null);
  await writeDoc(env, KEYS.known, { v: 1, at: seconds, bots: out });
  return `${out.length} bots, ${checked} addresses checked`;
}

// ---- the page ---------------------------------------------------------------

function realness(ips) {
  const all = Object.values(ips).map(([v]) => v);
  const [real, fake] = ["real", "fake"].map((v) => all.filter((x) => x === v).length);
  const parts = [];
  if (real) parts.push(`<span class="real">${fake || real < all.length ? `${fmt(real)} confirmed` : "Confirmed"}</span>`);
  if (fake) parts.push(`<span class="fake">${fake < all.length ? `${fmt(fake)} false` : "False claim"}</span>`);
  if (!parts.length) parts.push(`<span class="open">${all.some((v) => !v) ? "Being checked" : "Cannot be checked"}</span>`);
  return { html: parts.join(", "), sort: fake ? 2 : real ? 0 : 1 };
}
const SAYS = { real: "confirmed", fake: "false claim", open: "cannot be checked", "": "being checked" };

export function drawKnown(doc, bot = "", marks = null) {
  const { bots, at } = normalizeKnown(doc);
  const lead = `<p class="lead">Search engines, AI crawlers and scanning services that say who they are, from the probes of the last ${KNOWN_WINDOW} days. They are trapped and counted like any other bot.</p>`;
  if (!bots.length) return lead + card("No known bots yet", `<p>${at ? "None has asked for bait so far." : "The list is made within the hour."}</p>`, "full");
  return (
    lead +
    card(
      "Known bots",
      table(
        "known",
        "known-bots",
        [
          { name: "Name" },
          { name: "What it is" },
          { name: "What it does", wide: true },
          { name: "Is it true" },
          { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true },
          { name: "Addresses", num: true },
          { name: "Probes", num: true, sorted: true },
          { name: "Time wasted", key: "Time wasted (ms)", num: true },
        ],
        bots.map((b) => [
          cell(b.name),
          cell(b.kind),
          cell(b.about),
          realness(b.ips),
          { html: when(b.last), sort: b.last },
          { html: `${fmt(b.addresses)}<details><summary>Show</summary>${Object.entries(b.ips).map(([ip, [v]]) => `${addressCell(ip, bot, marks).html}, ${SAYS[v]}`).join("<br>")}</details>`, sort: b.addresses },
          numCell(b.probes),
          { html: duration(b.ms), sort: b.ms },
        ])
      ) +
        note(
          `Anybody can call a bot Googlebot. <b>Confirmed</b> means its network belongs to the owner, or the address is on the list the owner publishes, or has a name that only the owner can give it. ` +
            `<b>False claim</b> means it is none of these, for an owner whose own bots always pass. The rest cannot be told either way.${at ? ` Last looked at ${when(at)}.` : ""}`
        ),
      "full"
    )
  );
}

export const KNOWN_CSS = `.real{color:var(--green)}.fake{color:var(--bad);font-weight:600}.open{color:var(--dim)}td details summary{display:list-item;cursor:pointer;color:var(--dim)}`;

export async function known(request, env, ctx) {
  const { marksOf, readBadges } = await import("./badges.js");
  const [doc, badges] = await Promise.all([readKnown(env), readBadges(env)]);
  const body = heading(ctx.session, ctx.base, "known") + drawKnown(doc, `${ctx.base}/bot`, marksOf(badges)) + `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: known bots", body, { css: REPORT_CSS + KNOWN_CSS, script: REPORT_JS, nonce }), 200, [secure(nonce)]);
}
