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
// The answers are put with the others by the hourly run (lookUp). Until then
// only that bot's own page reads them here.
import { KEYS, isIgnored } from "./store.js";
import { CLAIMS, checkClaim, knownBot, numberOf } from "./known.js";
import { loadMine } from "./mine.js";
import { withFresh } from "./fresh.js";
import { COMPARED, keptLists, noteCompared } from "./badges.js";
import { ask, askingOf, askThere, CLEAN, hasKey, switchesOf } from "./outside.js";

const DAY = 86400;
export const ARRIVE = { perDay: 600, perMinute: 20, again: DAY, days: 3, switchesFor: 60000, listsFor: 3600000, remember: 5000 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const TABLES = [
  "CREATE TABLE IF NOT EXISTS arrived (ip TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS arrived_at ON arrived (at)",
  COMPARED,
  CLAIMS,
];
const midnight = (seconds) => seconds - (seconds % DAY);

// What this copy of the Worker remembers, so that a bot asking for its
// hundredth file costs nothing here.
const fresh = () => ({ seen: new Set(), day: 0, full: 0, minute: 0, inMinute: 0, on: null, onAt: 0, lists: null, listsAt: 0, tables: false });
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
  if (!db || !env.LABYRINTH_KV || mine.seen.has(ip) || !ADDRESS.test(ip) || !numberOf(ip) || isIgnored(env, ip)) return "skipped";
  if (mine.full === today) return "enough for today";
  if (!mine.on || now - mine.onAt > ARRIVE.switchesFor) {
    mine.on = switchesOf(await env.LABYRINTH_KV.get(KEYS.outside, { type: "json", cacheTtl: 300 }), env);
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
  // Read anew, as the owner may have signed in from it a moment ago.
  if (isIgnored(await loadMine(withFresh({ ...env })), ip)) return "skipped";
  if (mine.seen.size >= ARRIVE.remember) mine.seen.clear();
  mine.seen.add(ip);

  if (!mine.tables) {
    await db.batch(TABLES.map((text) => db.prepare(text)));
    mine.tables = true;
  }
  const claim = await db
    .prepare("INSERT INTO arrived (ip, at, body) SELECT ?1, ?2, '' WHERE (SELECT count(*) FROM arrived WHERE at >= ?3) < ?4 ON CONFLICT (ip) DO UPDATE SET at = excluded.at, body = '' WHERE arrived.at < ?5")
    .bind(ip, seconds, today, ARRIVE.perDay, seconds - ARRIVE.again)
    .run();
  if (!claim.meta.changes) {
    if ((await arrivedToday(env, now)) >= ARRIVE.perDay) mine.full = today;
    return "not now";
  }
  const said = {};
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
  const answers = await Promise.allSettled([...(listed ? [compare()] : []), ...(claims ? [checkClaim(env, claims, ip, String(org || ""), now)] : []), ...asking.map(async (what) => void (said[what] = await (what === "abuse" && there ? askThere(there, ip) : ask(what, ip, seconds, key))))]);
  // Who did not answer is asked again by the hourly run.
  if (Object.keys(said).length) await db.prepare("UPDATE arrived SET body = ? WHERE ip = ?").bind(JSON.stringify(said), ip).run();
  return answers.every((a) => a.status === "fulfilled") ? "asked" : "asked, and not all answered";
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

// The answers nobody has put away yet, by address; or the one of a single bot.
export async function answersHeld(env, ip = "") {
  if (!env.LABYRINTH_DB) return {};
  const query = ip ? env.LABYRINTH_DB.prepare("SELECT ip, body FROM arrived WHERE ip = ? AND body != ''").bind(ip) : env.LABYRINTH_DB.prepare("SELECT ip, body FROM arrived WHERE body != '' LIMIT 400");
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
  ]);
}
