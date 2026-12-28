// What others know about a bot, for the bot page. Off until the owner switches
// it on, on the Settings page, one service at a time:
//
//   Shodan InternetDB  what is open on the machine. No key; free for
//                      non-commercial use.
//   AbuseIPDB          how often others have reported the address. With the
//                      owner's own free key, in the secret ABUSEIPDB_API_KEY.
//
// Four more are lists that are downloaded, so that no address is sent: those of
// Tor and Spamhaus (badges.js) and CISA (cisa.js), which are on, and IPsum (ipsum.js),
// which is off.
//
// Only an address that hit a trap is ever sent: when it first does (arrive.js),
// by the hourly run for those that were missed, or when the owner presses "Look
// up now". Never one of the owner's own. The answers
// are for this dashboard alone: they are in no export and no archive, and are dropped after a month. They
// are other people's words about a scanner, which can choose its host names,
// so they are checked here and escaped where they are shown.
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, isIgnored, datasetOf, KEYS } from "./store.js";
import { numberOf } from "./known.js";
import { nearOne } from "./near.js";

const DAY = 86400;
// days: how long an answer is kept, for the score of a bot that stays away.
export const OUTSIDE = {
  shodan: { name: "Shodan", days: 30 },
  abuse: { name: "AbuseIPDB", days: 30 },
};
// A run of a free Worker may ask 50 things outside in all, so how many
// addresses fit depends on what else that hour does. perRun is for the hour of
// three with the known bots, the quiet one, and the one with the gangs. That
// is about 96 a day. perPress is for each request the button makes, which goes on
// by itself until nothing is waiting, with `retries` to ask again where nothing
// came back. perDay is for all of it together, those that were asked about as
// they arrived too, and stays under the 1,000 that AbuseIPDB allows.
// The `worst` of those that came in the last `active` days are asked about once a
// day by the hourly run, in whatever room it has left.
export const OUTSIDE_LIMITS = { perRun: [2, 6, 4], perPress: 15, retries: 8, perDay: 900, again: 3600, kept: 700, worst: 50, active: 7, ports: 20, words: 8 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const plain = (value, max) => String(value ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, max);
const words = (list, shape) => (Array.isArray(list) ? list : []).map((w) => plain(w, 80)).filter((w) => shape.test(w)).slice(0, OUTSIDE_LIMITS.words);

// ---- the switches ------------------------------------------------------------
// A document of their own, which the hourly run never writes. names is whether
// Claude is asked about an unknown name (names.js): on, unless it was switched
// off, because it already takes a key of the owner's. unknown is the same for attacks
// that nothing here explains (unknown.js), and off until it is switched on. paths is for the
// suggestions left on the Learning page (looked.js), and on like names. So are the lists of Tor,
// Spamhaus and CISA. texts is whether Claude writes lines for the maze, and note the weekly note (text-day.js): both off until
// they are switched on, as bots see what is written there, and both cost money.
export const hasKey = (env) => Boolean(String(env.ABUSEIPDB_API_KEY || "").trim());
export function switchesOf(doc, env = {}) {
  const is = (what) => Boolean(doc && typeof doc === "object" && doc[what] === true);
  const unless = (what) => !(doc && doc[what] === false);
  const lists = !env.LABYRINTH_LISTS_OFF;
  return { shodan: is("shodan"), abuse: is("abuse"), ipsum: is("ipsum"), drop: lists && unless("drop"), tor: lists && unless("tor"), cisa: lists && unless("cisa"), names: unless("names"), unknown: is("unknown"), paths: unless("paths"), texts: is("texts"), note: is("note") };
}
// The services that are asked about an address, of those that are on.
// `there`: the dashboard's Worker can be asked to ask, with its key.
export const askingOf = (env, on, there = false) => Object.keys(OUTSIDE).filter((what) => on[what] && (what !== "abuse" || there || hasKey(env)));
const ASKS_CLAUDE = ["names", "unknown", "paths", "texts", "note"];
//   who   whoever pressed it, for the list of what was changed in the maze
export async function setSwitch(env, what, on, who = "an owner") {
  if (!Object.hasOwn(switchesOf(null), what) && what !== "share") return "There is no such service.";
  if (on && what === "abuse" && !hasKey(env)) return "AbuseIPDB needs your own free key first, in the secret ABUSEIPDB_API_KEY.";
  if (on && ASKS_CLAUDE.includes(what) && !env.LABYRINTH_CLAUDE_KEY) return "This needs your own Claude key first, in the secret LABYRINTH_CLAUDE_KEY.";
  const had = await readDocForChange(env, KEYS.outside);
  // The lines leave the maze first. If the switch cannot be saved after that, the page still says "On" and the daily work
  // puts them back in. The other way round they would stay with nobody knowing.
  if (what === "texts" && !on) await (await import("./text-page.js")).allOut(env, { who });
  // share.js: until the owner chose, it says nothing.
  const share = had && typeof had.share === "boolean" ? { share: had.share } : {};
  await writeDoc(env, KEYS.outside, { v: 1, ...switchesOf(had), ...share, [what]: Boolean(on) });
  // The lists come and go with their switch.
  try {
    if (what === "tor" || what === "drop") await (await import("./badges.js")).relist(env);
    if (what === "cisa" && on) await (await import("./cisa.js")).fetchCisa(env);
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
  return { at: count(had.at), score: Math.min(100, count(had.score)), reports: count(had.reports), people: count(had.people), last: count(had.last), usage: plain(had.usage, 60), isp: plain(had.isp, 80), country: /^[A-Z]{2}$/.test(had.country) ? had.country : "" };
}
export const CLEAN = { shodan: cleanShodan, abuse: cleanAbuse };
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
  const on = switchesOf(await readDoc(env, KEYS.outside), env);
  const asking = askingOf(env, on);
  if (!canQuery(env) || !(asking.length || on.tor || on.drop || on.ipsum)) return 0;
  const { answersHeld } = await import("./arrive.js");
  const { notCompared } = await import("./badges.js");
  const { onIpsum } = await import("./ipsum.js");
  const [doc, held, rows, isNew, listed] = await Promise.all([readDoc(env, KEYS.others), answersHeld(env), trappedRows(env), on.tor || on.drop ? notCompared(env) : () => false, on.ipsum ? onIpsum(env, "") : 0]);
  const { ips } = normalizeOutside(doc, now);
  return rows.filter(({ ip, first }) => listed === null || isNew(ip, first) || asking.some((what) => !(ips[ip] || {})[what] && !(held[ip] || {})[what])).length;
}
const mayAsk = (env, ip) => ADDRESS.test(ip) && Boolean(numberOf(ip)) && !isIgnored(env, ip);
const trappedLately = async (env, only) => (await trappedRows(env, only)).map((r) => r.ip);
async function trappedRows(env, only = "", days = 1, most = 500) {
  const rows = await sql(env, `SELECT index1 AS ip, sum(_sample_interval) AS n, min(toUnixTimestamp(timestamp)) AS first FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${only ? 90 : days}' DAY${only ? ` AND index1 = '${only}'` : ""}${withoutIgnored(env)} GROUP BY ip ORDER BY n DESC LIMIT ${most}`);
  return rows.map((r) => ({ ip: String(r.ip || "").toLowerCase(), first: count(r.first) })).filter((r) => mayAsk(env, r.ip));
}

// What a service said. A web page instead of an answer is no answer.
const jsonOf = (res) =>
  res.json().then(
    (said) => (said && typeof said === "object" ? said : Promise.reject(new Error(NO_ANSWER))),
    () => Promise.reject(new Error(NO_ANSWER))
  );
const NO_ANSWER = "did not answer properly";
// In words of our own: what a fault says of itself is for programmers.
const troubleOf = (err) => {
  const said = String(err && err.message);
  if (err && err.name === "TimeoutError") return "did not answer in time";
  if (said === "answered 429") return "has had enough questions for now";
  if (/^answered 40[13]$/.test(said)) return "refused the question";
  return NO_ANSWER;
};

// One question to one service.
export const ask = (what, ip, at, key) => (what === "abuse" ? askAbuse(ip, at, key) : askShodan(ip, at));

async function askShodan(ip, at) {
  const res = await fetch(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  // It says 404 for an address it has nothing on, which is an answer too.
  if (res.status === 404) return cleanShodan({ at });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return cleanShodan({ ...(await jsonOf(res)), at });
}

async function askAbuse(ip, at, key) {
  const res = await fetch(`https://api.abuseipdb.com/api/v2/check?maxAgeInDays=30&ipAddress=${encodeURIComponent(ip)}`, { headers: { accept: "application/json", key }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const { data } = await jsonOf(res);
  if (!data || typeof data !== "object") throw new Error(NO_ANSWER);
  return cleanAbuse({ at, score: data.abuseConfidenceScore, reports: data.totalReports, people: data.numDistinctUsers, last: Date.parse(data.lastReportedAt) / 1000, usage: data.usageType, isp: data.isp, country: data.countryCode });
}

// For the Worker of a site that has no key: AbuseIPDB's answer about one address,
// asked for by the Worker that has it. Only a Worker that the owner tied to this
// one can come here; it is on no address of its own.
export const lookups = {
  async fetch(request, env) {
    const ip = (await request.text()).toLowerCase();
    if (request.method !== "POST" || !hasKey(env) || !mayAsk(env, ip)) return new Response(null, { status: 400 });
    const on = switchesOf(await nearOne(env, KEYS.outside), env);
    if (!on.abuse) return new Response(null, { status: 400 });
    try {
      return Response.json(await askAbuse(ip, Math.floor(Date.now() / 1000), String(env.ABUSEIPDB_API_KEY).trim()));
    } catch (err) {
      // A refusal is passed on as one, so that it is not asked again at once.
      const [, refused] = /^answered (4\d\d)$/.exec(String(err && err.message)) || [];
      return new Response(null, { status: Number(refused) || 502 });
    }
  },
};
export async function askThere(there, ip) {
  const res = await there.fetch("https://lookups/", { method: "POST", body: ip, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const answer = cleanAbuse(await jsonOf(res));
  if (!answer) throw new Error(NO_ANSWER);
  return answer;
}

export async function noteOutside(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const { note } = await lookUp(env, { now, most: OUTSIDE_LIMITS.perRun[new Date(now).getUTCHours() % 3], retries: 0, worst: OUTSIDE_LIMITS.worst });
  return note;
}

// Asks about up to `most` addresses that are waiting, or about the one in
// `only`, which is then asked about again unless that was within the hour.
// `without` names services to leave alone, because they just did not answer.
// Returns { note, looked, waiting, left, failed, down, asking }: how many
// addresses were waiting before and are after, what failed in words, and the
// services that answered nothing at all, of those that were asked. Or { error },
// in words for the owner.
export async function lookUp(env, { now = Date.now(), most = OUTSIDE_LIMITS.perPress, only = "", without = [], retries = OUTSIDE_LIMITS.retries, worst = 0 } = {}) {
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
  let done = [];
  const failed = new Set();
  const silent = new Set();
  const answered = new Set();
  const seconds = Math.floor(now / 1000);
  const anew = new Set();
  const known = (ip, what) => {
    const had = doc.ips[ip] && doc.ips[ip][what];
    return Boolean(had) && !(anew.has(ip) && seconds - had.at >= DAY) && !(only && seconds - had.at >= OUTSIDE_LIMITS.again);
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
    const todo = waiting.slice(0, Math.min(only ? 1 : most, room));
    const spare = Math.min(most, room) - todo.length;
    if (worst && spare > 0) {
      const badness = (ip) => ((doc.ips[ip] || {}).abuse || {}).score || 0;
      const old = (ip) => asking.some((what) => doc.ips[ip][what] && seconds - doc.ips[ip][what].at >= DAY);
      const active = (await trappedRows(env, "", OUTSIDE_LIMITS.active)).map((r) => r.ip).filter((ip) => badness(ip) && !todo.includes(ip));
      // Those of long ago that nobody ever asked about, as long as there is room to keep them.
      const never = () => (Object.keys(doc.ips).length + todo.length + OUTSIDE_LIMITS.perPress > OUTSIDE_LIMITS.kept ? [] : trappedRows(env, "", 90, 500 + OUTSIDE_LIMITS.kept));
      for (const ip of active.sort((a, b) => badness(b) - badness(a)).slice(0, worst).filter(old).slice(0, spare)) {
        anew.add(ip);
        todo.push(ip);
      }
      if (todo.length < Math.min(most, room)) todo.push(...(await never()).map((r) => r.ip).filter((ip) => !doc.ips[ip] && !todo.includes(ip)).slice(0, Math.min(most, room) - todo.length));
    }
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
    done = todo;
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
              failed.add(`${OUTSIDE[what].name} ${troubleOf(err)}`);
            }
          })
      )
    );
    left = waiting.filter((ip) => asking.some((what) => !(doc.ips[ip] && doc.ips[ip][what]))).length;
  }
  // Nothing new is nothing to write: an hour with no new bot costs no write.
  if (looked || JSON.stringify(doc) !== JSON.stringify(stored)) await writeDoc(env, KEYS.others, normalizeOutside(doc, now));
  await putAway(env, [...Object.keys(held), ...done], now);
  const note = asking.length ? `${looked} addresses looked up${failed.size ? `; ${[...failed].join(", ")}` : ""}` : "switched off, and what was known is dropped";
  return { note, looked, failed: [...failed], down: [...silent].filter((what) => !answered.has(what)), waiting: waited, left, asking };
}
