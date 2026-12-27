// Badges: which addresses are Tor exits, and which are on Spamhaus's DROP
// list of networks run by criminals. The dashboard's Worker downloads both,
// Tor's every six hours and Spamhaus's once a day, as they ask. It keeps them
// that long. A new bot is compared with them as it arrives (arrive.js), and every
// hour whoever came since, for those that were missed or listed later. No address is
// sent anywhere. What stays is which of our own addresses were on one, when
// they were here.
//
//   https://check.torproject.org/torbulkexitlist
//   https://www.spamhaus.org/drop/  (c) The Spamhaus Project SLU
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, isIgnored, datasetOf, KEYS } from "./store.js";
import { numberOf } from "./known.js";
import { nearOne } from "./near.js";
import { switchesOf } from "./outside.js";

const DAY = 86400;
export const BADGE_LIMITS = { marks: 3000, days: 90, first: 30, again: 2, one: 100 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const TOR = "https://check.torproject.org/torbulkexitlist";
const DROP = ["https://www.spamhaus.org/drop/drop_v4.json", "https://www.spamhaus.org/drop/drop_v6.json"];
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

// { at, since, ips: { address: [marks, last seen] } }. marks is 1 for a Tor
// exit, 2 for a network on the DROP list, 3 for both. since and at are the
// span of time whose visitors have been looked at.
export function normalizeBadges(doc) {
  const out = { v: 1, at: 0, since: 0, ips: {}, one: {} };
  if (!doc || typeof doc !== "object") return out;
  out.at = count(doc.at);
  out.since = count(doc.since);
  // Addresses the owner had compared by themselves, and when.
  for (const [ip, at] of Object.entries(doc.one && typeof doc.one === "object" ? doc.one : {}).slice(0, BADGE_LIMITS.one)) if (ADDRESS.test(ip) && count(at)) out.one[ip] = count(at);
  let kept = 0;
  for (const [ip, had] of Object.entries(doc.ips && typeof doc.ips === "object" ? doc.ips : {})) {
    if (!ADDRESS.test(ip) || !Array.isArray(had) || ![1, 2, 3].includes(had[0])) continue;
    if (++kept > BADGE_LIMITS.marks) break;
    out.ips[ip] = [had[0], count(had[1])];
  }
  return out;
}
// For the pages: a Map from address to its marks.
export const marksOf = (doc) => new Map(Object.entries(normalizeBadges(doc).ips).map(([ip, [marks]]) => [ip, marks]));

async function download(url) {
  const res = await fetch(url, { headers: { "user-agent": "labyrinth" }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`list ${res.status}`);
  const text = await res.text();
  if (text.length > 2e6) throw new Error("a list too long to be right");
  return text;
}

const toInt = (a, b, c, d) => ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
const v4 = (ip) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  return m ? toInt(+m[1], +m[2], +m[3], +m[4]) : null;
};

// Ranges in order, so that looking one address up takes a dozen steps and not
// one for each range. Anything so wide that it must be a mistake is left out.
export function rangesOf(text) {
  const four = [];
  for (const m of text.matchAll(/"cidr":"(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})"/g)) {
    const bits = +m[5];
    if (bits < 8 || bits > 32) continue;
    const start = toInt(+m[1], +m[2], +m[3], +m[4]);
    four.push([start, start + 2 ** (32 - bits) - 1]);
  }
  four.sort((a, b) => a[0] - b[0]);
  const six = [];
  for (const m of text.matchAll(/"cidr":"([0-9a-f:]{2,39})\/(\d{1,3})"/gi)) {
    const base = m[1].includes(":") && numberOf(m[1]);
    const bits = +m[2];
    if (base && bits >= 16 && bits <= 128) six.push([base[1] >> BigInt(128 - bits), BigInt(128 - bits)]);
  }
  return { four, six };
}
export function within(ip, { four, six }) {
  const n = v4(ip);
  if (n === null) {
    const wide = numberOf(ip);
    return Boolean(wide) && six.some(([start, rest]) => wide[1] >> rest === start);
  }
  let low = 0;
  let high = four.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (four[mid][0] > n) high = mid - 1;
    else if (four[mid][1] < n) low = mid + 1;
    else return true;
  }
  return false;
}

// Which marks are wanted: a switch of the owner's for each list.
async function wanted(env) {
  const on = switchesOf(await readDoc(env, KEYS.outside), env);
  return (on.tor ? 1 : 0) | (on.drop ? 2 : 0);
}
const only = (ips, want) => Object.fromEntries(Object.entries(ips).map(([ip, [marks, at]]) => [ip, [marks & want, at]]).filter(([, [marks]]) => marks));

// After a list was switched on or off: what it said goes, and the next hourly
// run compares everybody anew.
export async function relist(env) {
  const doc = normalizeBadges(await readDocForChange(env, KEYS.badges));
  await writeDoc(env, KEYS.badges, { v: 1, at: 0, since: 0, ips: only(doc.ips, await wanted(env)), one: {} });
  await tidy(env, Number.MAX_SAFE_INTEGER);
}

// Each list is kept in a document of its own: { at, ips } for Tor and
// { at, of, four, six } for Spamhaus.
const HOUR = 3600;
const LISTS = [["tor", 1], ["drop", 2]];
const keptAt = (what) => `${KEYS.lists}/${what}`;
const FETCH = {
  tor: async () => {
    const ips = (await download(TOR)).match(/^[0-9a-f.:]{3,45}$/gim) || [];
    // A list that is all but empty is a mistake, not good news.
    if (ips.length < 50) throw new Error("a list came back almost empty");
    return { ips };
  },
  drop: async () => {
    const lists = await Promise.all(DROP.map(download));
    const [v4, v6] = lists.map(rangesOf);
    if (v4.four.length < 50 || !v6.six.length) throw new Error("a list came back almost empty");
    // Whose it is and of when stays with it, as they ask.
    return { of: `${lists[0].match(/"copyright":"([^"]{1,100})"/)?.[1] || "(c) The Spamhaus Project SLU"}, ${Number(lists[0].match(/"timestamp":(\d{1,12})/)?.[1]) || 0}`, four: v4.four, six: v6.six.map(([start, rest]) => [String(start), Number(rest)]) };
  },
};
const FRESH = { tor: 5 * HOUR, drop: 20 * HOUR };
// One list as it is kept. A new copy is fetched in the hours with the least else
// to do, or when there is none, or an old one, and saved at once. If that fails
// the last one serves for some days. null if there is none at all.
export async function oneList(env, what, now = Date.now()) {
  const seconds = Math.floor(now / 1000);
  const doc = await readDoc(env, keptAt(what));
  const had = doc && seconds - count(doc.at) < 4 * DAY ? doc : null;
  const age = had ? seconds - count(had.at) : Infinity;
  if (age < (new Date(now).getUTCHours() % 6 === 1 ? FRESH[what] : 30 * HOUR)) return had;
  try {
    const list = { v: 1, at: seconds, ...(await FETCH[what]()) };
    await writeDoc(env, keptAt(what), list, { expirationTtl: 4 * DAY });
    return list;
  } catch (err) {
    console.log("labyrinth", `the list of ${what} could not be fetched${had ? ", so the last one is used" : ""}:`, String(err && err.message));
    return had;
  }
}
// The lists, as a question: the marks an address gets from them. missing names
// those that could not be had; the others serve without them.
async function theLists(env, want, now) {
  const held = Object.fromEntries(await Promise.all(LISTS.filter(([, bit]) => want & bit).map(async ([what]) => [what, await oneList(env, what, now)])));
  return { marks: marksFrom(held), missing: Object.keys(held).filter((what) => !held[what]), renewed: Object.values(held).some((list) => list && list.at === Math.floor(now / 1000)) };
}
function marksFrom({ tor, drop }) {
  const exits = tor ? new Set(tor.ips) : null;
  const ranges = drop ? { four: drop.four, six: drop.six.map(([start, rest]) => [BigInt(start), BigInt(rest)]) } : null;
  return (ip) => (exits && exits.has(ip) ? 1 : 0) | (ranges && within(ip, ranges) ? 2 : 0);
}

// ---- on arrival ---------------------------------------------------------------

// The same question for a bot that has just come (arrive.js): from the copies
// that are kept, never by a download. null if one that is switched on is not
// here, and then the hourly run does it.
export async function keptLists(env, on, now = Date.now()) {
  const held = {};
  for (const [what] of LISTS.filter(([name]) => on[name])) {
    held[what] = await nearOne(env, keptAt(what), { slow: true });
    if (!held[what] || now / 1000 - count(held[what].at) > 4 * DAY) return null;
  }
  return marksFrom(held);
}
// What came of it has a table of its own, as many copies of the Worker write at
// once. The hourly run finds the same by itself, so rows go after some days.
export const COMPARED = "CREATE TABLE IF NOT EXISTS compared (ip TEXT PRIMARY KEY, at INTEGER NOT NULL, marks INTEGER NOT NULL) STRICT, WITHOUT ROWID";
export const COMPARED_AT = "CREATE INDEX IF NOT EXISTS compared_at ON compared (at)";
export const noteCompared = (env, ip, at, marks) => env.LABYRINTH_DB.prepare("INSERT OR REPLACE INTO compared (ip, at, marks) VALUES (?, ?, ?)").bind(ip, at, marks).run();
// No table yet means nobody arrived.
async function tidy(env, before) {
  try {
    if (env.LABYRINTH_DB) await env.LABYRINTH_DB.prepare("DELETE FROM compared WHERE at < ?").bind(before).run();
  } catch {
    // Nothing to clear away.
  }
}

// The badges for the pages: the document, and who was compared on arrival since.
export async function readBadges(env) {
  const [had, want] = await Promise.all([readDoc(env, KEYS.badges), wanted(env)]);
  const doc = normalizeBadges(had);
  // Only those since: asked for on many pages, and every row looked at counts.
  const rows = env.LABYRINTH_DB ? await env.LABYRINTH_DB.prepare("SELECT ip, at, marks FROM compared WHERE at > ? ORDER BY at DESC LIMIT 1000").bind(doc.at).all().then((r) => r.results || [], () => []) : [];
  for (const row of rows) {
    const [ip, at, marks] = [String(row.ip), count(row.at), count(row.marks) & want];
    if (at <= doc.at || !ADDRESS.test(ip)) continue;
    doc.one[ip] = Math.max(at, count(doc.one[ip]));
    if (marks) doc.ips[ip] = [marks | (doc.ips[ip] ? doc.ips[ip][0] : 0), at];
  }
  return doc;
}

// Whether an address still waits to be compared, for the Settings page: one that
// first came, of the last day, before the others were compared was among them.
export async function notCompared(env) {
  const { at, one } = await readBadges(env);
  return (ip, first) => first > at && first > count(one[ip]) + DAY;
}

// One address, when the owner asks: compared like the rest, and still sent
// nowhere.
export async function badgeOne(env, ip, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !ADDRESS.test(ip) || !numberOf(ip) || isIgnored(env, ip)) return "skipped";
  const want = await wanted(env);
  if (!want) return "skipped";
  const seconds = Math.floor(now / 1000);
  const doc = normalizeBadges(await readDocForChange(env, KEYS.badges));
  if (seconds - count(doc.one[ip]) < 3600) return "fresh";
  const lists = await theLists(env, want, now);
  const marks = lists.marks(ip);
  if (marks) doc.ips = { [ip]: [marks | (doc.ips[ip] ? doc.ips[ip][0] : 0), seconds], ...Object.fromEntries(Object.entries(doc.ips).filter(([other]) => other !== ip)) };
  // With a list missing it still waits.
  if (!lists.missing.length) doc.one = Object.fromEntries([[ip, seconds], ...Object.entries(doc.one).filter(([other, at]) => other !== ip && seconds - at < 7 * DAY)].slice(0, BADGE_LIMITS.one));
  await writeDoc(env, KEYS.badges, doc);
  return lists.missing.length ? "failed" : "compared";
}

export async function noteBadges(env, { now = Date.now() } = {}) {
  const done = await compare(env, { now });
  return done ? `${done.compared} addresses compared, ${done.marked} have a badge${done.missing.length ? `, without the list of ${done.missing.join(" and ")}` : ""}` : "skipped";
}

// Everybody who came since the last time, or null if both lists are off. found
// is how many got a mark they did not have. With a list missing, all of them
// still wait, and the next run goes over them again.
export async function compare(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return null;
  const want = await wanted(env);
  if (!want) return null;
  const before = normalizeBadges(await readDocForChange(env, KEYS.badges));
  const seconds = Math.floor(now / 1000);
  const lists = await theLists(env, want, now);
  // A list says how things are today, so after the first time only the latest
  // visitors are compared with it: those of two days when it is a new one, and
  // otherwise who came since, with an hour to spare.
  const age = seconds - before.at;
  const hours = !before.at || age >= BADGE_LIMITS.again * DAY ? BADGE_LIMITS.first * 24 : lists.renewed ? BADGE_LIMITS.again * 24 : Math.max(0, Math.ceil(age / HOUR)) + 1;
  const rows = await sql(env, `SELECT index1 AS ip, max(toUnixTimestamp(timestamp)) AS last FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${hours}' HOUR${withoutIgnored(env)} GROUP BY ip ORDER BY last DESC LIMIT 3000`);
  const ips = {};
  for (const [ip, had] of Object.entries(only(before.ips, want))) if (seconds - had[1] < BADGE_LIMITS.days * DAY) ips[ip] = had;
  let found = 0;
  let compared = 0;
  for (const row of rows) {
    const ip = String(row.ip).toLowerCase();
    if (!ADDRESS.test(ip)) continue;
    if (count(row.last) > before.at) compared++;
    const had = ips[ip] ? ips[ip][0] : 0;
    const marks = lists.marks(ip) | had;
    if (marks !== had) found++;
    if (marks) ips[ip] = [marks, count(row.last)];
  }
  const latest = Object.entries(ips).sort((a, b) => b[1][1] - a[1][1]).slice(0, BADGE_LIMITS.marks);
  await writeDoc(env, KEYS.badges, { v: 1, ...(lists.missing.length ? { at: before.at, since: before.since } : { at: seconds, since: Math.min(before.since || seconds, seconds - hours * HOUR) }), ips: Object.fromEntries(latest), one: before.one });
  await tidy(env, seconds - 3 * DAY);
  return { compared, found, marked: latest.length, missing: lists.missing };
}
