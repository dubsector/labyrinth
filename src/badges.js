// Badges: which addresses are Tor exits, and which are on Spamhaus's DROP
// list of networks run by criminals. Every few hours the dashboard's Worker
// downloads both lists and compares them with the addresses it has recorded.
// No address is sent anywhere, and the lists are not kept: only which of our
// own addresses were on one, when they were here.
//
//   https://check.torproject.org/torbulkexitlist
//   https://www.spamhaus.org/drop/  (c) The Spamhaus Project SLU
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, isIgnored, datasetOf, KEYS } from "./store.js";
import { numberOf } from "./known.js";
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
}

// The lists, as a question: the marks an address gets from them.
async function theLists(want) {
  const [tor, ...drop] = await Promise.all([
    want & 1 ? download(TOR).then((text) => new Set(text.match(/^[0-9a-f.:]{3,45}$/gim) || [])) : null,
    ...(want & 2 ? DROP.map((url) => download(url).then(rangesOf)) : []),
  ]);
  const ranges = want & 2 ? { four: drop[0].four, six: drop[1].six } : null;
  // A list that is all but empty is a mistake, not good news.
  if ((tor && tor.size < 50) || (ranges && (ranges.four.length < 50 || !ranges.six.length))) throw new Error("a list came back almost empty");
  return (ip) => (tor && tor.has(ip) ? 1 : 0) | (ranges && within(ip, ranges) ? 2 : 0);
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
  const marks = (await theLists(want))(ip);
  if (marks) doc.ips = { [ip]: [marks | (doc.ips[ip] ? doc.ips[ip][0] : 0), seconds], ...Object.fromEntries(Object.entries(doc.ips).filter(([other]) => other !== ip)) };
  doc.one = Object.fromEntries([[ip, seconds], ...Object.entries(doc.one).filter(([other, at]) => other !== ip && seconds - at < 7 * DAY)].slice(0, BADGE_LIMITS.one));
  await writeDoc(env, KEYS.badges, doc);
  return "compared";
}

export async function noteBadges(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const want = await wanted(env);
  if (!want) return "skipped";
  const before = normalizeBadges(await readDocForChange(env, KEYS.badges));
  if (before.at && new Date(now).getUTCHours() % 6 !== 1) return "not due";
  const seconds = Math.floor(now / 1000);
  // A list says how things are today, so after the first time only the latest
  // visitors are compared with it.
  const days = before.at && seconds - before.at < BADGE_LIMITS.again * DAY ? BADGE_LIMITS.again : BADGE_LIMITS.first;
  const [rows, lists] = await Promise.all([
    sql(env, `SELECT index1 AS ip, max(toUnixTimestamp(timestamp)) AS last FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${days}' DAY${withoutIgnored(env)} GROUP BY ip ORDER BY last DESC LIMIT 3000`),
    theLists(want),
  ]);
  const ips = {};
  for (const [ip, had] of Object.entries(only(before.ips, want))) if (seconds - had[1] < BADGE_LIMITS.days * DAY) ips[ip] = had;
  for (const row of rows) {
    const ip = String(row.ip).toLowerCase();
    if (!ADDRESS.test(ip)) continue;
    const marks = lists(ip) | (ips[ip] ? ips[ip][0] : 0);
    if (marks) ips[ip] = [marks, count(row.last)];
  }
  const latest = Object.entries(ips).sort((a, b) => b[1][1] - a[1][1]).slice(0, BADGE_LIMITS.marks);
  await writeDoc(env, KEYS.badges, { v: 1, at: seconds, since: Math.min(before.since || seconds, seconds - days * DAY), ips: Object.fromEntries(latest), one: before.one });
  return `${rows.length} addresses compared, ${latest.length} have a badge`;
}
