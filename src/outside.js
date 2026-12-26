// What others know about a bot, for the bot page. Off until the owner switches
// it on, on the Settings page, one service at a time:
//
//   Shodan InternetDB  what is open on the machine. No key; free for
//                      non-commercial use.
//   AbuseIPDB          how often others have reported the address. With the
//                      owner's own free key, in the secret ABUSEIPDB_API_KEY.
//   SANS               attacks its volunteers around the world have recorded.
//                      No key; not to be sold on. https://isc.sans.edu
//
// Three more are lists that are downloaded, so that no address is sent: those of
// Tor and Spamhaus (badges.js), which are on, and IPsum (ipsum.js), which is off.
//
// Only an address that hit a trap is ever sent: when it first does (arrive.js),
// by the hourly run for those that were missed, or when the owner presses "Look
// up now". Never one of the owner's own. The answers
// are for this dashboard alone: they are in no export and no archive, and are dropped after a few days. They
// are other people's words about a scanner, which can choose its host names,
// so they are checked here and escaped where they are shown.
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, isIgnored, datasetOf, KEYS } from "./store.js";
import { numberOf } from "./known.js";

const DAY = 86400;
export const OUTSIDE = {
  shodan: { name: "Shodan", days: 7 },
  abuse: { name: "AbuseIPDB", days: 3 },
  sans: { name: "SANS", days: 3 },
};
// A run of a free Worker may ask 50 things outside in all, so how many
// addresses fit depends on what else that hour does. With three services on it
// is fewer of them (fits). perRun is for the hour of
// three with the known bots, the quiet one, and the one with the gangs. That
// is about 96 a day. perPress is for each request the button makes, which goes on
// by itself until nothing is waiting, with `retries` to ask again where nothing
// came back. perDay is for all of it together, well under the 1,000 that
// AbuseIPDB allows.
export const OUTSIDE_LIMITS = { perRun: [2, 6, 4], perPress: 15, retries: 8, perDay: 400, again: 3600, kept: 400, ports: 20, words: 8 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const plain = (value, max) => String(value ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, max);
const words = (list, shape) => (Array.isArray(list) ? list : []).map((w) => plain(w, 80)).filter((w) => shape.test(w)).slice(0, OUTSIDE_LIMITS.words);

// ---- the switches ------------------------------------------------------------
// A document of their own, which the hourly run never writes. names is whether
// Claude is asked about an unknown name (names.js): on, unless it was switched
// off, because it already takes a key of the owner's. So are the lists of Tor and
// Spamhaus.
export const hasKey = (env) => Boolean(String(env.ABUSEIPDB_API_KEY || "").trim());
export function switchesOf(doc, env = {}) {
  const is = (what) => Boolean(doc && typeof doc === "object" && doc[what] === true);
  const unless = (what) => !(doc && doc[what] === false);
  const lists = !env.LABYRINTH_LISTS_OFF;
  return { shodan: is("shodan"), abuse: is("abuse"), sans: is("sans"), ipsum: is("ipsum"), drop: lists && unless("drop"), tor: lists && unless("tor"), names: unless("names") };
}
// The services that are asked about an address, of those that are on.
export const askingOf = (env, on) => Object.keys(OUTSIDE).filter((what) => on[what] && (what !== "abuse" || hasKey(env)));
const fits = (most, asking) => Math.max(1, Math.floor((most * 2) / Math.max(2, asking.length)));
export async function setSwitch(env, what, on) {
  if (!Object.hasOwn(switchesOf(null), what) && what !== "share") return "There is no such service.";
  if (on && what === "abuse" && !hasKey(env)) return "AbuseIPDB needs your own free key first, in the secret ABUSEIPDB_API_KEY.";
  if (on && what === "names" && !env.LABYRINTH_CLAUDE_KEY) return "This needs your own Claude key first, in the secret LABYRINTH_CLAUDE_KEY.";
  const had = await readDocForChange(env, KEYS.outside);
  // share.js: until the owner chose, it says nothing.
  const share = had && typeof had.share === "boolean" ? { share: had.share } : {};
  await writeDoc(env, KEYS.outside, { v: 1, ...switchesOf(had), ...share, [what]: Boolean(on) });
  // The lists come and go with their switch.
  try {
    if (what === "tor" || what === "drop") await (await import("./badges.js")).relist(env);
    if (what === "ipsum") {
      const { fetchIpsum, dropIpsum } = await import("./ipsum.js");
      await (on ? fetchIpsum : dropIpsum)(env);
    }
  } catch (err) {
    console.log("labyrinth", `${what}:`, String(err && err.message));
    return "It is saved, but the list could not be fetched just now. It is tried again within half a day.";
  }
  return "";
}

// ---- the answers ---------------------------------------------------------------
// { ips: { address: { shodan: {...}, abuse: {...} } } }, each with its time.
export function cleanShodan(had) {
  if (!had || typeof had !== "object") return null;
  const ports = (Array.isArray(had.ports) ? had.ports : []).filter((p) => Number.isInteger(p) && p > 0 && p < 65536);
  return {
    at: count(had.at),
    ports: ports.slice(0, OUTSIDE_LIMITS.ports),
    tags: words(had.tags, /^[a-z0-9-]{2,30}$/i),
    hostnames: words(had.hostnames, /^[a-z0-9._-]{3,80}$/i),
    vulns: count(Array.isArray(had.vulns) ? had.vulns.length : had.vulns),
  };
}
export function cleanAbuse(had) {
  if (!had || typeof had !== "object") return null;
  return { at: count(had.at), score: Math.min(100, count(had.score)), reports: count(had.reports), people: count(had.people), last: count(had.last), usage: plain(had.usage, 60) };
}
export function cleanSans(had) {
  if (!had || typeof had !== "object") return null;
  return { at: count(had.at), reports: count(had.reports), targets: count(had.targets), last: count(had.last) };
}
export const CLEAN = { shodan: cleanShodan, abuse: cleanAbuse, sans: cleanSans };
export function normalizeOutside(doc, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  // How many addresses were asked about today.
  const out = { v: 1, day, asked: doc && typeof doc === "object" && doc.day === day ? count(doc.asked) : 0, ips: {} };
  const seconds = now / 1000;
  const ips = doc && typeof doc === "object" && doc.ips && typeof doc.ips === "object" ? doc.ips : {};
  for (const [ip, had] of Object.entries(ips)) {
    if (!ADDRESS.test(ip) || !had || typeof had !== "object") continue;
    const entry = {};
    for (const what of Object.keys(OUTSIDE)) {
      const answer = CLEAN[what](had[what]);
      if (answer && seconds - answer.at < OUTSIDE[what].days * DAY) entry[what] = answer;
    }
    if (Object.keys(entry).length) out.ips[ip] = entry;
  }
  const newest = ([, e]) => Math.max(...Object.values(e).map((answer) => answer.at));
  const all = Object.entries(out.ips);
  if (all.length > OUTSIDE_LIMITS.kept) out.ips = Object.fromEntries(all.sort((a, b) => newest(b) - newest(a)).slice(0, OUTSIDE_LIMITS.kept));
  return out;
}

// How many addresses were asked about today, for the Settings page.
export async function askedToday(env) {
  const { arrivedToday } = await import("./arrive.js");
  const [doc, came] = await Promise.all([readDoc(env, KEYS.others), arrivedToday(env)]);
  return normalizeOutside(doc).asked + came;
}

// How many addresses of the last day are waiting, for the Settings page.
export async function botsWaiting(env, now = Date.now()) {
  const asking = askingOf(env, switchesOf(await readDoc(env, KEYS.outside)));
  if (!asking.length || !canQuery(env)) return 0;
  const { answersHeld } = await import("./arrive.js");
  const [doc, held, rows] = await Promise.all([readDoc(env, KEYS.others), answersHeld(env), trappedLately(env)]);
  const { ips } = normalizeOutside(doc, now);
  return rows.filter((ip) => asking.some((what) => !(ips[ip] || {})[what] && !(held[ip] || {})[what])).length;
}
const mayAsk = (env, ip) => ADDRESS.test(ip) && Boolean(numberOf(ip)) && !isIgnored(env, ip);
async function trappedLately(env, only = "") {
  const rows = await sql(env, `SELECT index1 AS ip, sum(_sample_interval) AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${only ? 90 : 1}' DAY${only ? ` AND index1 = '${only}'` : ""}${withoutIgnored(env)} GROUP BY ip ORDER BY n DESC LIMIT 500`);
  return rows.map((r) => String(r.ip || "").toLowerCase()).filter((ip) => mayAsk(env, ip));
}

// One question to one service.
export const ask = (what, ip, at, key) => (what === "abuse" ? askAbuse(ip, at, key) : what === "sans" ? askSans(ip, at) : askShodan(ip, at));

async function askShodan(ip, at) {
  const res = await fetch(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  // It says 404 for an address it has nothing on, which is an answer too.
  if (res.status === 404) return cleanShodan({ at });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return cleanShodan({ ...(await res.json()), at });
}

async function askAbuse(ip, at, key) {
  const res = await fetch(`https://api.abuseipdb.com/api/v2/check?maxAgeInDays=30&ipAddress=${encodeURIComponent(ip)}`, { headers: { accept: "application/json", key }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const { data } = await res.json();
  if (!data || typeof data !== "object") throw new Error("gave no data");
  return cleanAbuse({ at, score: data.abuseConfidenceScore, reports: data.totalReports, people: data.numDistinctUsers, last: Date.parse(data.lastReportedAt) / 1000, usage: data.usageType });
}

async function askSans(ip, at) {
  const res = await fetch(`https://isc.sans.edu/api/ip/${encodeURIComponent(ip)}?json`, { headers: { accept: "application/json", "user-agent": "labyrinth" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const said = (await res.json()).ip;
  if (!said || typeof said !== "object") throw new Error("gave no data");
  // Its names: count is the packets that were reported, attacks the machines hit.
  return cleanSans({ at, reports: said.count, targets: said.attacks, last: Date.parse(said.maxdate) / 1000 });
}

export async function noteOutside(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const { note } = await lookUp(env, { now, most: OUTSIDE_LIMITS.perRun[new Date(now).getUTCHours() % 3], retries: 0 });
  return note;
}

// Asks about up to `most` addresses that are waiting, or about the one in
// `only`, which is then asked about again unless that was within the hour.
// `without` names services to leave alone, because they just did not answer.
// Returns { note, looked, waiting, left, failed, down, asking }: how many
// addresses were waiting before and are after, what failed in words, and the
// services that answered nothing at all, of those that were asked. Or { error },
// in words for the owner.
export async function lookUp(env, { now = Date.now(), most = OUTSIDE_LIMITS.perPress, only = "", without = [], retries = OUTSIDE_LIMITS.retries } = {}) {
  const on = switchesOf(await readDoc(env, KEYS.outside));
  const key = String(env.ABUSEIPDB_API_KEY || "").trim();
  const asking = askingOf(env, on).filter((what) => !without.includes(what));
  const stored = await readDocForChange(env, KEYS.others);
  if (!asking.length && (!stored || only)) return { note: "switched off", looked: 0, failed: [], error: "Every service is switched off. Turn one on, on the Settings page." };
  const doc = normalizeOutside(stored, now);
  // What was asked the moment a bot arrived is put with the rest here.
  const { answersHeld, arrivedToday, putAway } = await import("./arrive.js");
  const [held, came] = await Promise.all([answersHeld(env), arrivedToday(env, now)]);
  for (const [ip, said] of Object.entries(held)) {
    const had = doc.ips[ip] || {};
    const newer = Object.entries(said).filter(([what, answer]) => !had[what] || had[what].at < answer.at);
    if (newer.length) doc.ips[ip] = { ...had, ...Object.fromEntries(newer) };
  }
  // What a service said goes when it is switched off.
  for (const [ip, entry] of Object.entries(doc.ips)) {
    for (const what of Object.keys(entry)) if (!on[what]) delete entry[what];
    if (!Object.keys(entry).length) delete doc.ips[ip];
  }
  let looked = 0;
  let waited = 0;
  let left = 0;
  const failed = new Set();
  const silent = new Set();
  const answered = new Set();
  const seconds = Math.floor(now / 1000);
  const known = (ip, what) => {
    const had = doc.ips[ip] && doc.ips[ip][what];
    return Boolean(had) && !(only && seconds - had.at >= OUTSIDE_LIMITS.again);
  };
  const room = Math.max(0, OUTSIDE_LIMITS.perDay - doc.asked - came);
  if (asking.length && !room) return { note: "enough for today", looked: 0, failed: [], error: `That is enough for today: ${OUTSIDE_LIMITS.perDay} addresses were looked up. It goes on after midnight UTC.` };
  if (asking.length) {
    // `only` is from the owner's form. It goes into the query as an address or
    // not at all, and an address that never hit a trap is not asked about.
    if (only && !mayAsk(env, only)) return { note: "no address", looked: 0, failed: [], error: "That address cannot be looked up." };
    const rows = await trappedLately(env, only);
    if (only && !rows.length) return { note: "not trapped", looked: 0, failed: [], error: "That address never hit a trap, so it is not looked up." };
    const at = seconds;
    const waiting = rows.filter((ip) => asking.some((what) => !known(ip, what)));
    const todo = waiting.slice(0, Math.min(only ? 1 : fits(most, asking), room));
    // No answer at all, or a fault on their side, is worth asking once more. A
    // refusal ("too many requests") is not.
    let again = retries;
    const askTwice = async (what, ip) => {
      const once = () => ask(what, ip, at, key);
      try {
        return await once();
      } catch (err) {
        if (/^answered 4/.test(String(err && err.message)) || again-- <= 0) throw err;
        return once();
      }
    };
    waited = waiting.length;
    looked = todo.length;
    doc.asked += looked;
    await Promise.all(
      todo.flatMap((ip) =>
        asking
          .filter((what) => !known(ip, what))
          .map(async (what) => {
            try {
              const answer = await askTwice(what, ip);
              answered.add(what);
              doc.ips[ip] = { ...doc.ips[ip], [what]: answer };
            } catch (err) {
              silent.add(what);
              failed.add(`${OUTSIDE[what].name} ${err && err.name === "TimeoutError" ? "did not answer in time" : plain(err && err.message, 40)}`);
            }
          })
      )
    );
    left = waiting.filter((ip) => asking.some((what) => !(doc.ips[ip] && doc.ips[ip][what]))).length;
  }
  // Nothing new is nothing to write: an hour with no new bot costs no write.
  if (looked || JSON.stringify(doc) !== JSON.stringify(stored)) await writeDoc(env, KEYS.others, normalizeOutside(doc, now));
  await putAway(env, Object.keys(held), now);
  const note = asking.length ? `${looked} addresses looked up${failed.size ? `; ${[...failed].join(", ")}` : ""}` : "switched off, and what was known is dropped";
  return { note, looked, failed: [...failed], down: [...silent].filter((what) => !answered.has(what)), waiting: waited, left, asking };
}
