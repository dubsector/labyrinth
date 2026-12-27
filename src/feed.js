// What other programs may read, at {base}/feed:
//
//   ?what=events&since=1766700000   new probes, one JSON object per line, for a
//                                   log collector such as Wazuh. The header
//                                   x-labyrinth-next says what to ask for next.
//   ?what=block&format=txt          addresses to block, for a firewall: txt,
//                                   ipset or nft.
//
// They come and fetch; nothing is ever sent to them, so nothing has to be
// opened where they run. A program shows the key in LABYRINTH_FEED_KEY, as a
// Bearer token or as the password of basic authentication, never in the
// address. It is for reading these two and nothing else. The owner can fetch
// the same from the Settings page without it.
//
// Both hold only what Labyrinth saw itself. What Shodan and AbuseIPDB said is
// theirs to give out, and the owner's own addresses are in neither.
import { sql, canQuery, readDoc, writeDoc, withoutIgnored, ignoredIps, datasetOf, KEYS } from "./store.js";
import { feedKey, readOptions } from "./options.js";
import { normalizeKnown, readKnown, knownBot, numberOf } from "./known.js";
import { rangesOf, within } from "./badges.js";
import { normalizeGangs, gangName } from "./gangs.js";

export const FEED = { rows: 500, settle: 120, back: 7 * 86400, days: 7, least: 3, block: 5000 };
export const FORMATS = { txt: "Plain list", ipset: "ipset", nft: "nftables" };
const PASSWORD = 20; // the marked password's number in lures.js

// ---- who may read --------------------------------------------------------------

async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (v) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))));
  let off = 0;
  for (let i = 0; i < x.length; i++) off |= x[i] ^ y[i];
  return off === 0;
}
function shown(request) {
  const [, kind, value] = /^(bearer|basic) +(\S{1,600})$/i.exec(request.headers.get("authorization") || "") || [];
  if (!kind) return "";
  if (kind.toLowerCase() === "bearer") return value;
  try {
    const text = atob(value);
    return text.slice(text.indexOf(":") + 1);
  } catch {
    return "";
  }
}
export async function mayRead(request, env) {
  const key = feedKey(env);
  const given = shown(request);
  return Boolean(key && given) && (await same(given, key)) && (await readOptions(env)).feed.on;
}

// ---- new probes ------------------------------------------------------------------

const iso = (seconds) => new Date(seconds * 1000).toISOString();
const text = (v) => String(v ?? "");

// { rows, next, more } from `since` on. Rows are written when a scanner leaves
// and take a moment to turn up, so the last two minutes wait for the next time.
export async function eventsSince(env, since, now = Date.now()) {
  const end = Math.floor(now / 1000) - FEED.settle;
  const asked = Math.floor(Number(since) || 0);
  // Never asked before: from here on. Long away: the last week.
  const from = asked > 0 ? Math.min(Math.max(asked, end - FEED.back), end) : end - 3600;
  const [found, gangs] = await Promise.all([
    sql(
      env,
      `SELECT toUnixTimestamp(timestamp) AS t, index1 AS ip, blob9 AS site, blob1 AS path, blob2 AS decoy, blob3 AS tool, blob4 AS ua, blob5 AS asn, blob6 AS org, blob7 AS country, ` +
        `blob10 AS bot, blob20 AS sent, double2 AS ms, double6 AS lure FROM ${datasetOf(env)} WHERE toUnixTimestamp(timestamp) >= ${from} AND toUnixTimestamp(timestamp) < ${end}${withoutIgnored(env)} ORDER BY t LIMIT ${FEED.rows + 1}`
    ),
    readDoc(env, KEYS.gangs),
  ]);
  let rows = found;
  let next = end;
  const more = found.length > FEED.rows;
  if (more) {
    // Cut between two seconds, so that none is told twice or left out. When all
    // of it is one second there is no such place, and the rest of it is lost.
    const last = Number(found[FEED.rows].t);
    const whole = found.filter((r) => Number(r.t) < last);
    rows = whole.length ? whole : found.slice(0, FEED.rows);
    next = whole.length ? last : last + 1;
  }
  const gangOf = new Map(normalizeGangs(gangs).gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, gangName(g)])));
  return {
    next,
    more,
    rows: rows.map((r) => ({
      integration: "labyrinth",
      event: Number(r.lure) === PASSWORD ? "marked_password_used" : "trapped",
      seen_at: iso(Number(r.t)),
      srcip: text(r.ip),
      site: text(r.site),
      path: text(r.path),
      decoy: text(r.decoy),
      tool: text(r.tool),
      user_agent: text(r.ua),
      asn: text(r.asn),
      network: text(r.org),
      country: text(r.country),
      bot_kind: text(r.bot),
      sent: text(r.sent),
      held_ms: Math.round(Number(r.ms) || 0),
      gang: gangOf.get(text(r.ip)) || "",
    })),
  };
}

// ---- the block list ----------------------------------------------------------------

// Cloudflare's own addresses (cloudflare.com/ips). Somebody who scans from a
// Worker or through WARP comes from one of them, and so does every visitor of
// a site behind Cloudflare: a firewall that blocked them would close the site.
// With them, everything that is nobody's address on the internet.
const NEVER = rangesOf(
  [
    "173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22",
    "10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 0.0.0.0/8",
    "2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32",
  ]
    .join(" ")
    .split(" ")
    .map((cidr) => `"cidr":"${cidr}"`)
    .join(",")
);
const CLOUDFLARE = "13335";

// An address as a firewall takes it: an IPv6 one with the 64 bits its owner
// can change at will left off. "" for what is never to be blocked.
export function blockable(ip) {
  const n = numberOf(ip);
  if (!n || within(ip, NEVER)) return "";
  if (n[0] === 32) return n[1] >> 24n < 224n ? ip : "";
  if (n[1] >> 125n !== 1n) return "";
  const groups = (n[1] >> 64n).toString(16).padStart(16, "0").match(/.{4}/g).map((g) => g.replace(/^0+(?=.)/, ""));
  return `${groups.join(":")}::/64`;
}

// Who is on it: whoever fell into at least three traps in the last week. Not
// on it: known bots such as search engines, unless they turned out to be fake,
// and anybody who looked like a person in a browser. It is a week long because
// addresses change hands.
export async function blockList(env) {
  const [rows, known] = await Promise.all([
    sql(
      env,
      `SELECT index1 AS ip, blob4 AS ua, blob5 AS asn, sum(_sample_interval) AS n, max(double7) AS flags FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${FEED.days}' DAY${withoutIgnored(env)} GROUP BY ip, ua, asn ORDER BY n DESC LIMIT ${FEED.block}`
    ),
    readKnown(env),
  ]);
  const fake = new Set();
  const spared = new Set(ignoredIps(env).map(blockable));
  for (const b of normalizeKnown(known).bots) for (const [ip, [verdict]] of Object.entries(b.ips)) verdict === "fake" ? fake.add(ip) : b.role === "network" || spared.add(blockable(ip));
  const nets = new Map();
  for (const r of rows) {
    const net = blockable(text(r.ip));
    if (!net) continue;
    if (text(r.asn) === CLOUDFLARE || Number(r.flags) >= 8 || (knownBot(text(r.ua)) && !fake.has(text(r.ip)))) spared.add(net);
    nets.set(net, (nets.get(net) || 0) + Number(r.n));
  }
  return [...nets].filter(([net, n]) => n >= FEED.least && !spared.has(net)).map(([net]) => net);
}

// The addresses of one campaign, all of them: what is never to be blocked is
// left off, and so are the owner's own.
export async function campaignList(env, id) {
  const gang = normalizeGangs(await readDoc(env, KEYS.gangs)).gangs.find((g) => String(g.id) === String(id));
  const own = new Set(ignoredIps(env).map(blockable));
  return gang ? { name: gangName(gang), list: [...new Set(Object.keys(gang.members).map(blockable))].filter((net) => net && !own.has(net)) } : null;
}

export function asFormat(list, format, at, campaign = "") {
  const four = list.filter((net) => !net.includes(":"));
  const six = list.filter((net) => net.includes(":"));
  const head = `# Labyrinth: ${list.length} addresses ${campaign ? `of the campaign ${campaign.replace(/[^\x20-\x7e]/g, "?")}` : `that fell into at least ${FEED.least} traps in the last ${FEED.days} days`}\n# Made ${iso(Math.floor(at / 1000))}. Fetch it again every hour or so: old addresses drop off.\n`;
  const set = (name, kind, items) => `add set inet labyrinth ${name} { type ${kind}; flags interval; }\nflush set inet labyrinth ${name}\n${items.length ? `add element inet labyrinth ${name} { ${items.join(", ")} }\n` : ""}`;
  if (format === "nft") return `${head}add table inet labyrinth\n${set("block4", "ipv4_addr", four)}${set("block6", "ipv6_addr", six)}`;
  if (format === "ipset") {
    const one = (name, family, items) => `create ${name} hash:net family ${family}\nflush ${name}\n${items.map((net) => `add ${name} ${net}\n`).join("")}`;
    return head + one("labyrinth4", "inet", four) + one("labyrinth6", "inet6", six);
  }
  return head + list.map((net) => `${net}\n`).join("");
}

// ---- the answer --------------------------------------------------------------------

const HOUR = 3600;
// When it was last read, for the Settings page: written down twice an hour at
// most, because every write counts toward the free plan's thousand a day.
async function noteRead(env, now) {
  const seconds = Math.floor(now / 1000);
  const had = await readDoc(env, KEYS.feed);
  if (!had || seconds - Number(had.at) >= HOUR / 2) await writeDoc(env, KEYS.feed, { v: 1, at: seconds });
}

const answer = (body, status, type, more = {}) =>
  new Response(body, { status, headers: { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", ...more } });

// Whatever goes wrong is said with a status that is not 200: an empty list with
// a 200 would make a firewall let everybody back in.
export async function feed(request, env, ctx, { program = false, now = Date.now() } = {}) {
  const asked = ctx.url.searchParams;
  const what = asked.get("what");
  const format = asked.get("format") || "txt";
  if (what !== "events" && !(what === "block" && Object.hasOwn(FORMATS, format))) return answer("Ask for what=events or what=block, the second with format=txt, ipset or nft.\n", 400, "text/plain");
  if (what === "block" && asked.has("campaign")) {
    const one = await campaignList(env, asked.get("campaign")).catch(() => undefined);
    if (!one) return answer(one === null ? "That campaign is not on the list any more.\n" : "The list could not be read just now. Try again later.\n", one === null ? 404 : 503, "text/plain");
    return answer(asFormat(one.list, format, now, one.name), 200, "text/plain", program ? {} : { "content-disposition": `attachment; filename="labyrinth-campaign.${format}"` });
  }
  if (!canQuery(env)) return answer("Not set up yet: the dashboard cannot read its numbers.\n", 503, "text/plain");
  let out;
  try {
    if (what === "events") {
      const { rows, next, more } = await eventsSince(env, asked.get("since"), now);
      out = answer(rows.map((r) => `${JSON.stringify(r)}\n`).join(""), 200, "application/x-ndjson", { "x-labyrinth-next": String(next), "x-labyrinth-more": more ? "1" : "0" });
    } else {
      const saved = program ? {} : { "content-disposition": `attachment; filename="labyrinth-block.${format}"` };
      out = answer(asFormat(await blockList(env), format, now), 200, "text/plain", saved);
    }
  } catch (err) {
    console.log("labyrinth", "feed failed:", String(err && err.message));
    return answer("The numbers could not be read just now. Try again later.\n", 503, "text/plain");
  }
  if (program) await noteRead(env, now).catch(() => {});
  return out;
}
