// Asking the services that are switched on (outside.js) about a bot the moment
// it first hits a trap, and comparing it with the lists that are kept here
// (badges.js), instead of at the next hourly run. One that says who it is, like
// "Googlebot", is checked too (known.js).
//
// Many copies of this Worker run at once and none knows what the others did,
// so who asks is settled in D1: the first to write an address down asks about
// it, and nobody else does for a day. One that comes back after that is asked about
// again, as others may have reported it since. Without a LABYRINTH_DB binding
// nothing happens here, and the hourly run does it all as before.
//
// Whoever has many addresses could make this ask a lot, so there is an end to
// it: so many a day in all, and so many from one copy of the Worker a minute.
// Those beyond that wait for the hourly run, which goes by how busy they were.
//
// A site with a Worker of its own has no key for AbuseIPDB and is not to have
// one. Where it is tied to the dashboard's Worker (LABYRINTH_LOOKUPS, a service
// binding), that one is asked to ask (lookups in outside.js).
//
// A free Worker that runs out of time is stopped halfway, and then nobody asks. So
// an address is marked (OPEN) until there are answers, and is asked about again when it
// comes back after a minute, or when the next new bot arrives. Each try adds a mark, and
// there are three at most.
//
// The answers are put with the others by the hourly run (lookUp). Until then
// only that bot's own page reads them here.
import { KEYS, isIgnored } from "./store.js";
import { CLAIMS, checkClaim, knownBot, numberOf } from "./known.js";
import { loadMine } from "./mine.js";
import { nearOne } from "./near.js";
import { withFresh } from "./fresh.js";
import { COMPARED, COMPARED_AT, keptLists, noteCompared } from "./badges.js";
import { ask, askingOf, askThere, CLEAN, hasKey, switchesOf } from "./outside.js";

const DAY = 86400;
export const ARRIVE = { perDay: 600, perMinute: 20, again: DAY, days: 3, switchesFor: 60000, listsFor: 3600000, remember: 5000, retry: 60, later: 600, leftovers: 2 };
const OPEN = "?";
const AGAIN = "('?', '??')";
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const TABLES = [
  "CREATE TABLE IF NOT EXISTS arrived (ip TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS arrived_at ON arrived (at)",
  COMPARED,
  COMPARED_AT,
  CLAIMS,
];
const midnight = (seconds) => seconds - (seconds % DAY);

// What this copy of the Worker remembers, so that a bot asking for its
// hundredth file costs nothing here.
// seen: until when an address is left alone.
const fresh = () => ({ seen: new Map(), day: 0, full: 0, minute: 0, inMinute: 0, on: null, onAt: 0, lists: null, listsAt: 0, tables: false });
let held = fresh();
export const forget = () => void (held = fresh());

// ua and org: its user agent, and who its network is registered to.
export async function arrived(env, address, { now = Date.now(), ua = "", org = "" } = {}) {
  const ip = String(address || "").toLowerCase();
  const db = env.LABYRINTH_DB;
  const mine = held;
  const seconds = Math.floor(now / 1000);
  const today = midnight(seconds);
  if (mine.day !== today) mine.seen.clear();
  mine.day = today;
  if (!db || !env.LABYRINTH_KV || mine.seen.get(ip) > seconds || !ADDRESS.test(ip) || !numberOf(ip) || isIgnored(env, ip)) return "skipped";
  if (mine.full === today) return "enough for today";
  if (!mine.on || now - mine.onAt > ARRIVE.switchesFor) {
    mine.on = switchesOf(await nearOne(env, KEYS.outside), env);
    mine.onAt = now;
  }
  const key = String(env.ABUSEIPDB_API_KEY || "").trim();
  const there = !hasKey(env) && env.LABYRINTH_LOOKUPS;
  const asking = askingOf(env, mine.on, Boolean(there));
  const listed = mine.on.tor || mine.on.drop;
  const bot = knownBot(ua, String(org || ""));
  const claims = bot && (bot.at.length || bot.lists || bot.role === "network") ? bot : null;
  if (!asking.length && !listed && !claims) return "switched off";
  const minute = Math.floor(seconds / 60);
  if (mine.minute !== minute) Object.assign(mine, { minute, inMinute: 0 });
  if (mine.inMinute >= ARRIVE.perMinute) return "enough for this minute";
  mine.inMinute++;
  // Read anew, as the owner may have signed in from it a moment ago. The database knows
  // of what changed in the last ten minutes, and what is older is near.
  if (isIgnored(await loadMine(withFresh({ ...env, LABYRINTH_KV: { get: (name) => nearOne(env, name) } })), ip)) return "skipped";
  if (mine.seen.size >= ARRIVE.remember) mine.seen.clear();
  mine.seen.set(ip, seconds + ARRIVE.retry);

  if (!mine.tables) {
    await db.batch(TABLES.map((text) => db.prepare(text)));
    mine.tables = true;
  }
  const claim = await db
    .prepare("INSERT INTO arrived (ip, at, body) SELECT ?1, ?2, ?6 WHERE (SELECT count(*) FROM arrived WHERE at >= ?3) < ?4 ON CONFLICT (ip) DO UPDATE SET at = excluded.at, body = CASE WHEN arrived.at < ?5 THEN excluded.body ELSE arrived.body || '?' END WHERE arrived.at < ?5 OR (arrived.body IN " + AGAIN + " AND arrived.at <= ?7)")
    .bind(ip, seconds, today, ARRIVE.perDay, seconds - ARRIVE.again, asking.length ? OPEN : "", seconds - ARRIVE.retry)
    .run();
  if (!claim.meta.changes) {
    // Another copy of the Worker asks about it, or has. Only one still open is worth a second look.
    const row = await db.prepare("SELECT body FROM arrived WHERE ip = ?").bind(ip).first();
    const open = !row || row.body === "?" || row.body === "??";
    mine.seen.set(ip, open ? seconds + ARRIVE.later : Infinity);
    if (open && (await arrivedToday(env, now)) >= ARRIVE.perDay) mine.full = today;
    return "not now";
  }
  const askAll = async (one) => {
    const said = {};
    const answers = await Promise.allSettled(asking.map(async (what) => void (said[what] = await twice(() => (what === "abuse" && there ? askThere(there, one) : ask(what, one, seconds, key))))));
    // Also when nobody answered: a service that is down is for the hourly run.
    await db.prepare("UPDATE arrived SET body = ? WHERE ip = ?").bind(Object.keys(said).length ? JSON.stringify(said) : "", one).run();
    return answers.every((a) => a.status === "fulfilled");
  };
  const compare = async () => {
    // Reading the lists is some work, so what came of it is kept for an hour.
    const which = `${mine.on.tor} ${mine.on.drop}`;
    if (!mine.lists || mine.lists.which !== which || now - mine.listsAt > ARRIVE.listsFor) {
      const marks = await keptLists(env, mine.on, now);
      mine.lists = marks && { which, marks };
      mine.listsAt = now;
    }
    if (mine.lists) await noteCompared(env, ip, seconds, mine.lists.marks(ip));
  };
  const answers = await Promise.allSettled([...(listed ? [compare()] : []), ...(claims ? [checkClaim(env, claims, ip, String(org || ""), now)] : []), askAll(ip).then((all) => all || Promise.reject(new Error("not all answered")))]);
  const all = answers.every((a) => a.status === "fulfilled");
  if (all) mine.seen.set(ip, Infinity);
  // Those that were left halfway, each taken by one copy of the Worker alone. One of a
  // few days ago is for the hourly run.
  if (asking.length) {
    const { results = [] } = await db
      .prepare(`UPDATE arrived SET at = ?1, body = body || '?' WHERE ip IN (SELECT ip FROM arrived WHERE body IN ${AGAIN} AND at <= ?2 AND at > ?3 AND ip != ?4 ORDER BY at DESC LIMIT ?5) AND body IN ${AGAIN} AND at <= ?2 RETURNING ip`)
      .bind(seconds, seconds - ARRIVE.retry, seconds - ARRIVE.again, ip, ARRIVE.leftovers)
      .all();
    for (const r of results) await askAll(String(r.ip));
  }
  // Who did not answer is asked again by the hourly run.
  return all ? "asked" : "asked, and not all answered";
}

// Once more for one that did not answer, unless it refused.
async function twice(question) {
  try {
    return await question();
  } catch (err) {
    if (/^answered 4/.test(String(err && err.message))) throw err;
    return question();
  }
}

export async function arrivedToday(env, now = Date.now()) {
  if (!env.LABYRINTH_DB) return 0;
  // No table yet means nobody arrived.
  const row = await env.LABYRINTH_DB.prepare("SELECT count(*) AS n FROM arrived WHERE at >= ?").bind(midnight(Math.floor(now / 1000))).first().catch(() => null);
  return row ? Number(row.n) || 0 : 0;
}

const read = (body) => {
  try {
    const had = JSON.parse(body);
    return Object.fromEntries(Object.entries(CLEAN).map(([what, clean]) => [what, clean(had[what])]).filter(([, answer]) => answer));
  } catch {
    return {};
  }
};

// The answers nobody has put away yet, by address; or those of one bot, or of a list.
export async function answersHeld(env, ip = "") {
  if (!env.LABYRINTH_DB) return {};
  const query = ip ? env.LABYRINTH_DB.prepare("SELECT ip, body FROM arrived WHERE ip IN (SELECT value FROM json_each(?)) AND body LIKE '{%'").bind(JSON.stringify([ip].flat())) : env.LABYRINTH_DB.prepare("SELECT ip, body FROM arrived WHERE body LIKE '{%' LIMIT 400");
  const { results = [] } = await query.all().catch(() => ({}));
  return Object.fromEntries(results.map((r) => [String(r.ip), read(r.body)]));
}

// Once they are put away. That an address was asked about stays known a while.
export async function putAway(env, ips, now = Date.now()) {
  if (!env.LABYRINTH_DB || !ips.length) return;
  const db = env.LABYRINTH_DB;
  await db.batch([
    db.prepare("UPDATE arrived SET body = '' WHERE ip IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ips)),
    db.prepare("DELETE FROM arrived WHERE at < ?").bind(Math.floor(now / 1000) - ARRIVE.days * DAY),
    // No table yet means nobody arrived.
  ]).catch(() => null);
}
