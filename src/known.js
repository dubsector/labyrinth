// Known bots: the search engines, AI crawlers and scanning services that say
// who they are. The hourly run lists them and checks whether they are, and the
// Known bots page shows them. Nothing here changes what is trapped: a known bot
// that asks for bait gets it like any other.
//
// A user agent is a claim, and anybody can write "Googlebot" there. Two things
// can prove it:
//   list   the operator publishes the addresses its bot uses, and this is one
//   name   the address has a name under the operator's own domain, and that name
//          leads back to the same address, which only the operator can arrange
// An address that fails both is only called a fake where the operator says that all
// of its own would pass (`strict`). Otherwise it is shown as one that cannot be checked.
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, canQuery, readDoc, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { addressCell, card, note, table, cell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { serviceFor } from "./classify.js";

const DAY = 86400;
export const KNOWN_WINDOW = 30;
export const KNOWN_LIMITS = { bots: 60, addresses: 80, hidden: 300, names: 8, lists: 3 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;

const SEARCH = "Search engine";
const AI = "AI crawler";
const SCAN = "Scanning service";
const LINKS = "Link previews";
const SEO = "Search marketing";
const UP = "Site monitoring";
const GOOGLE = ["https://developers.google.com/static/search/apis/ipranges/googlebot.json", "https://developers.google.com/static/search/apis/ipranges/special-crawlers.json"];
// First match wins. `at` is the operator's own domains.
const BOTS = [
  { name: "Google", kind: SEARCH, re: /googlebot|google-inspectiontool|googleother|google-extended|storebot-google|apis-google|adsbot-google|mediapartners-google/i, about: "Reads pages for Google search and ads", at: ["googlebot.com", "google.com"], lists: GOOGLE, strict: true },
  { name: "Bing", kind: SEARCH, re: /bingbot|bingpreview|msnbot|adidxbot/i, about: "Reads pages for Microsoft's search", at: ["search.msn.com"], lists: ["https://www.bing.com/toolbox/bingbot.json"], strict: true },
  { name: "DuckDuckGo", kind: SEARCH, re: /duckduckbot|duckassistbot/i, about: "Reads pages for DuckDuckGo", at: ["duckduckgo.com"], lists: ["https://duckduckgo.com/duckduckbot.json"] },
  { name: "Apple", kind: SEARCH, re: /applebot/i, about: "Reads pages for Siri and Spotlight", at: ["applebot.apple.com"], lists: ["https://search.developer.apple.com/applebot.json"], strict: true },
  { name: "Yandex", kind: SEARCH, re: /yandex(bot|images|mobilebot|accessibilitybot)/i, about: "Reads pages for a Russian search engine", at: ["yandex.ru", "yandex.net", "yandex.com"], strict: true },
  { name: "Baidu", kind: SEARCH, re: /baiduspider/i, about: "Reads pages for a Chinese search engine", at: ["baidu.com", "baidu.jp"], strict: true },
  { name: "Petal", kind: SEARCH, re: /petalbot/i, about: "Reads pages for Huawei's search", at: ["petalsearch.com"] },
  { name: "Other search engine", kind: SEARCH, re: /slurp|sogou|seznambot|qwant|naverbot|yeti\//i, about: "A smaller search engine", at: [] },
  { name: "OpenAI", kind: AI, re: /gptbot|chatgpt-user|oai-searchbot/i, about: "Reads pages for ChatGPT", at: ["openai.com"], lists: ["https://openai.com/gptbot.json", "https://openai.com/searchbot.json", "https://openai.com/chatgpt-user.json"], strict: true },
  { name: "Anthropic", kind: AI, re: /claudebot|claude-user|claude-searchbot|anthropic-ai/i, about: "Reads pages for Claude", at: ["anthropic.com"], lists: ["https://claude.com/crawling/bots.json"] },
  { name: "Perplexity", kind: AI, re: /perplexitybot|perplexity-user/i, about: "Reads pages for an AI search engine", at: ["perplexity.ai"], lists: ["https://www.perplexity.com/perplexitybot.json"] },
  { name: "Common Crawl", kind: AI, re: /ccbot/i, about: "Copies the web for research and AI training", at: ["commoncrawl.org"], lists: ["https://index.commoncrawl.org/ccbot.json"] },
  { name: "Amazon", kind: AI, re: /amazonbot/i, about: "Reads pages for Alexa and Amazon's AI", at: ["amazonbot.amazon"] },
  { name: "ByteDance", kind: AI, re: /bytespider/i, about: "Reads pages for the makers of TikTok", at: ["bytedance.com"] },
  { name: "Meta", kind: LINKS, re: /meta-externalagent|facebookexternalhit|facebookbot|whatsapp/i, about: "Looks at links shared on Facebook, Instagram and WhatsApp", at: ["facebook.com", "fbsv.net"] },
  { name: "Link preview", kind: LINKS, re: /twitterbot|linkedinbot|slackbot|slack-imgproxy|discordbot|telegrambot|pinterestbot|redditbot/i, about: "Looks at a link somebody shared in a chat or a post", at: [] },
  { name: "Ahrefs", kind: SEO, re: /ahrefsbot/i, about: "Maps who links to whom, and sells it", at: ["ahrefs.com", "ahrefs.net"], lists: ["https://api.ahrefs.com/v3/public/crawler-ip-ranges"] },
  { name: "Semrush", kind: SEO, re: /semrushbot/i, about: "Maps search results and links, and sells it", at: ["semrush.com"] },
  { name: "Other marketing bot", kind: SEO, re: /mj12bot|dotbot|rogerbot|blexbot|dataforseobot/i, about: "Collects links for a marketing tool", at: [] },
  { name: "Internet Archive", kind: SEARCH, re: /archive\.org_bot|ia_archiver/i, about: "Keeps old copies of pages", at: ["archive.org"] },
  { name: "Uptime check", kind: UP, re: /uptimerobot|pingdom|statuscake|site24x7|better ?uptime|hetrixtools|freshping|cloudflare-healthchecks/i, about: "Checks that a site is up", at: [] },
];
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
  const bot = BOTS.find((b) => b.re.test(ua));
  if (bot) return bot;
  const service = serviceFor(ua);
  if (!service) return null;
  if (Object.hasOwn(SCANNERS, service)) {
    const [about, ...at] = SCANNERS[service];
    return { name: service, kind: SCAN, about, at };
  }
  return { name: service, kind: "Gives its own address", about: "", at: service.includes("/") ? [] : [service] };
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

// "real", "fake" or "open" for one address. Throws when something that was
// asked did not answer: then nothing is concluded, and it is tried again.
async function verdictOf(ip, bot, listOf) {
  if (!numberOf(ip)) return "open";
  // A list that cannot be read proves nothing against anybody.
  let sure = bot.strict === true;
  for (const url of bot.lists || []) {
    const ranges = await listOf(url);
    if (!ranges) sure = false;
    else if (ranges.some((range) => inRange(ip, range))) return "real";
  }
  if (bot.at.length) {
    for (const name of (await dns(reversed(ip), "PTR")).slice(0, 2)) {
      if (!HOST.test(name) || !under(name, bot.at)) continue;
      const back = await dns(name, ip.includes(":") ? "AAAA" : "A");
      const mine = numberOf(ip)[1];
      if (back.some((a) => numberOf(a) && numberOf(a)[1] === mine)) return "real";
    }
  }
  return sure ? "fake" : "open";
}

// ---- the hourly run ---------------------------------------------------------

const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const VERDICTS = new Set(["real", "fake", "open"]);

export function normalizeKnown(doc) {
  const out = { v: 1, at: 0, bots: [] };
  if (!doc || typeof doc !== "object") return out;
  out.at = count(doc.at);
  for (const b of (Array.isArray(doc.bots) ? doc.bots : []).slice(0, KNOWN_LIMITS.bots)) {
    if (!b || typeof b !== "object" || !clean(b.name, 60)) continue;
    const ips = {};
    for (const [ip, had] of Object.entries(b.ips && typeof b.ips === "object" ? b.ips : {}).slice(0, KNOWN_LIMITS.addresses)) {
      if (ADDRESS.test(ip)) ips[ip] = Array.isArray(had) && VERDICTS.has(had[0]) ? [had[0], count(had[1])] : ["", 0];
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
  const before = await readDoc(env, KEYS.known);
  if (before && new Date(now).getUTCHours() % 3 !== 0 && !normalizeKnown(before).bots.some((b) => Object.values(b.ips).some(([v]) => !v))) return "not due";
  const seconds = Math.floor(now / 1000);
  const rows = await sql(
    env,
    `SELECT index1 AS ip, blob4 AS ua, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, max(toUnixTimestamp(timestamp)) AS last ` +
      `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${KNOWN_WINDOW}' DAY AND blob4 != ''${withoutIgnored(env)} GROUP BY ip, ua ORDER BY n DESC LIMIT 1500`
  );
  const was = new Map(normalizeKnown(before).bots.map((b) => [b.name, b.ips]));
  const bots = new Map();
  for (const r of rows) {
    const bot = ADDRESS.test(String(r.ip)) ? knownBot(r.ua) : null;
    if (!bot) continue;
    if (!bots.has(bot.name)) bots.set(bot.name, { bot, probes: 0, ms: 0, last: 0, ips: new Set() });
    const b = bots.get(bot.name);
    b.probes += count(r.n);
    b.ms += count(r.ms);
    b.last = Math.max(b.last, count(r.last));
    b.ips.add(String(r.ip));
  }
  const listed = [...bots.values()].sort((a, b) => b.probes - a.probes).slice(0, KNOWN_LIMITS.bots);

  // The free plan allows a run only so many questions to the outside, so a few
  // addresses are checked each time and the answers are kept: what was proved
  // for a month, the rest for three days.
  const lists = new Map();
  const listOf = (url) => {
    if (!lists.has(url)) {
      if (lists.size >= KNOWN_LIMITS.lists) throw new Error("enough for this run");
      lists.set(url, published(url).catch(() => null));
    }
    return lists.get(url);
  };
  let left = KNOWN_LIMITS.names;
  let checked = 0;
  const out = [];
  for (const { bot, probes, ms, last, ips } of listed) {
    const kept = {};
    const had = was.get(bot.name) || {};
    for (const ip of [...ips].slice(0, KNOWN_LIMITS.addresses)) {
      const [verdict, at] = had[ip] || ["", 0];
      kept[ip] = [verdict, at];
      if (verdict && seconds - at < (verdict === "real" ? 30 : 3) * DAY) continue;
      if (!bot.at.length && !bot.lists) {
        kept[ip] = ["open", seconds];
        continue;
      }
      if (left <= 0) continue;
      left--;
      try {
        kept[ip] = [await verdictOf(ip, bot, listOf), seconds];
        checked++;
      } catch {
        // No answer is not an answer: what was known stands.
      }
    }
    out.push({ name: bot.name, kind: bot.kind, about: bot.about, addresses: ips.size, probes, ms, last, ips: kept });
  }
  await writeDoc(env, KEYS.known, { v: 1, at: seconds, bots: out });
  return `${out.length} bots, ${checked} addresses checked`;
}

// ---- the page ---------------------------------------------------------------

function realness(ips) {
  const all = Object.values(ips).map(([v]) => v);
  const [real, fake] = ["real", "fake"].map((v) => all.filter((x) => x === v).length);
  const parts = [];
  if (real) parts.push(`<span class="real">${fake || real < all.length ? `${fmt(real)} real` : "Real"}</span>`);
  if (fake) parts.push(`<span class="fake">${fake < all.length ? `${fmt(fake)} fake` : "Fake"}</span>`);
  if (!parts.length) parts.push(`<span class="open">${all.some((v) => !v) ? "Being checked" : "Cannot be checked"}</span>`);
  return { html: parts.join(", "), sort: fake ? 2 : real ? 0 : 1 };
}
const SAYS = { real: "real", fake: "fake", open: "cannot be checked", "": "being checked" };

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
          { name: "Real or fake" },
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
          `Anybody can call a bot Googlebot. <b>Real</b> means the address is on the list its owner publishes, or has a name that only the owner can give it. ` +
            `<b>Fake</b> means it is neither, for an owner whose own bots always pass. The rest cannot be told either way.${at ? ` Last looked at ${when(at)}.` : ""}`
        ),
      "full"
    )
  );
}

export const KNOWN_CSS = `.real{color:var(--green)}.fake{color:var(--bad);font-weight:600}.open{color:var(--dim)}td details summary{display:list-item;cursor:pointer;color:var(--dim)}`;

export async function known(request, env, ctx) {
  const [doc, badges, { marksOf }] = await Promise.all([readDoc(env, KEYS.known), readDoc(env, KEYS.badges), import("./badges.js")]);
  const body = heading(ctx.session, ctx.base, "known") + drawKnown(doc, `${ctx.base}/bot`, marksOf(badges)) + `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: known bots", body, { css: REPORT_CSS + KNOWN_CSS, script: REPORT_JS, nonce }), 200, [secure(nonce)]);
}
