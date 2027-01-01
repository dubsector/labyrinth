// @ts-check
// The vault: where the payloads are, whole, and locked. It is a Worker of its own (vault.js
// at the root) with a database of its own, and nothing else can read that.
//
//   putting in   the Workers that catch bots hand it a request over a binding inside the
//                account (`add`). That binding can only add. What comes back is the
//                cleaned copy (copy.js), which is all that anything outside ever keeps.
//   reading      one at a time, for its owner: what a trap caught on the dashboard, which
//                asks for the text over a binding of its own (vault-show.js), and all of
//                them in a window of its own (vault-window.js).
//
// Every row is locked before it is written (seal.js). One that a real person might have
// sent is locked for its owner alone: no secret in this account opens it. That is so unless
// the owner said of a site that everything sent there is to be shown (Sites on the dashboard).
//
// Secrets: LABYRINTH_VAULT_OWNER_KEY   the public half of the owner's pair
//          LABYRINTH_VAULT_SECRET      32 characters or more, for all the vault does itself
// and those of the window. tools/vault-keys.mjs makes all of them.
import { copyOf } from "./copy.js";
import { isEndless } from "./copies.js";
import { wholeOf } from "./cut.js";
import { framed, unframed } from "./frame.js";
import { TABLE as PASSKEYS } from "./passkey.js";
import { macOf, sealRow, toBase64 } from "./seal.js";

const DAY = 86400;
// perDay, perMinute: for attacks, for those of which there is no end, and for what no trap caught.
export const VAULT = { perDay: [2000, 500, 1000], perMinute: [300, 30, 60], days: 90, bytes: 400e6, again: DAY / 4, remember: 2000, call: 200000, json: 8192 };
const TABLES = [
  // moved: whether it was there before the vault was. sealed, owner, box: as in seal.js.
  "CREATE TABLE IF NOT EXISTS rows (id INTEGER PRIMARY KEY, first INTEGER NOT NULL, last INTEGER NOT NULL, endless INTEGER NOT NULL, size INTEGER NOT NULL, made INTEGER NOT NULL, moved INTEGER NOT NULL DEFAULT 0, sealed BLOB NOT NULL, owner BLOB NOT NULL, box BLOB) STRICT",
  "CREATE INDEX IF NOT EXISTS rows_first ON rows (endless, first)",
  "DROP INDEX IF EXISTS rows_last",
  "CREATE INDEX IF NOT EXISTS rows_room ON rows (endless, last, size)",
  // Every opening, written down before the answer is given. told: whether the dashboard knows.
  "CREATE TABLE IF NOT EXISTS opened (n INTEGER PRIMARY KEY, at INTEGER NOT NULL, what TEXT NOT NULL, id INTEGER NOT NULL, who TEXT NOT NULL, ticket TEXT NOT NULL, told INTEGER NOT NULL DEFAULT 0) STRICT",
  "CREATE INDEX IF NOT EXISTS opened_untold ON opened (n) WHERE told = 0",
  PASSKEYS,
  // Tickets, and questions to a passkey, that were used.
  "CREATE TABLE IF NOT EXISTS once (n TEXT PRIMARY KEY, ends INTEGER NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT, WITHOUT ROWID",
];

const fresh = () => ({ db: /** @type {any} */ (null), seen: new Map(), full: [0, 0, 0], minute: 0, inMinute: [0, 0, 0], day: 0, since: 0, sinceMissed: 0 });
let held = fresh();
export const forgetVault = () => void (held = fresh());

// The database, with its tables made once for each copy of this Worker.
export async function vaultOf(env) {
  const db = env.LABYRINTH_VAULT_DB;
  if (!db) throw new Error("the vault has no database");
  if (held.db !== db) {
    await db.batch(TABLES.map((sql) => db.prepare(sql)));
    held = { ...fresh(), db };
  }
  return db;
}
export const stateOf = async (db, name) => Number(((await db.prepare("SELECT value FROM state WHERE name = ?").bind(name).first()) || {}).value) || 0;
export const setState = (db, name, value) => db.prepare("INSERT INTO state VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(name, value).run();

// ---- what goes through the binding ------------------------------------------------------

// What readSent() in sent.js made of a body, made of its bytes again.
export function sentOf(bytes, length, method) {
  /** @type {any} */
  const out = { method, read: false, length, text: "", bytes, json: undefined };
  if (length > VAULT.json) return out;
  out.text = new TextDecoder().decode(bytes);
  out.read = true;
  if (/^\s*[[{]/.test(out.text)) {
    try {
      out.json = JSON.parse(out.text);
    } catch {}
  }
  return out;
}

// A number and a short mark that say nothing to anybody without the secret of the vault.
export const keysOf = (env) => ({
  number: async (said) => {
    let n = 0;
    for (const b of (await macOf(env.LABYRINTH_VAULT_SECRET, "numbers", said)).subarray(0, 6)) n = n * 256 + b;
    return n || 1;
  },
  markOf: async (said) => toBase64((await macOf(env.LABYRINTH_VAULT_SECRET, "marks", said)).subarray(0, 9)),
});

// ---- putting in ------------------------------------------------------------------------------

// A payload as it is written down: locked for its owner, and where it is hot for this vault too.
export async function lockedRow(env, { id, whole, url, hot }) {
  const locked = await sealRow(framed({ v: 1, url, head: whole.head, length: whole.meta.length }, whole.body), { publicKey: env.LABYRINTH_VAULT_OWNER_KEY, secret: env.LABYRINTH_VAULT_SECRET, about: String(id), open: hot });
  return { ...locked, size: locked.sealed.length + locked.owner.length + (locked.box ? locked.box.length : 0) };
}
// Locks a payload and writes it down, one already there only as seen again. Gives how it
// is locked: 0 when it could not be, and then it is not kept. Nothing is ever kept open.
// One that no trap caught, and that a trap catches later, counts with those from then on.
export async function putRow(env, db, { id, whole, url, made, hot, first, last, endless, full = false, moved = 0, again = 0 }) {
  const locked = await lockedRow(env, { id, whole, url, hot });
  const done = await db
    .prepare(
      "INSERT INTO rows (id, first, last, endless, size, made, moved, sealed, owner, box) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE EXISTS (SELECT 1 FROM rows WHERE id = ?1) OR (?11 = 0 AND (?7 = 1 OR (SELECT count(*) FROM rows WHERE endless = ?4 AND first >= ?12 AND moved = 0) < ?13)) " +
        "ON CONFLICT (id) DO UPDATE SET first = min(first, excluded.first), last = max(last, excluded.last), endless = CASE WHEN endless = 2 THEN excluded.endless ELSE endless END WHERE last < excluded.last - ?14 OR first > excluded.first OR (endless = 2 AND excluded.endless < 2)"
    )
    .bind(id, first, last, endless, locked.size, made ? 1 : 0, moved, locked.sealed, locked.owner, locked.box, full ? 1 : 0, last - (last % DAY), VAULT.perDay[endless], again)
    .run();
  const there = done.meta.changes > 0 || Boolean(await db.prepare("SELECT 1 AS is_there FROM rows WHERE id = ?").bind(id).first());
  return { sealed: there ? locked.owner[0] : 0, there };
}

const HOW_LONG = 8000;
// meta: { at, method, url, headers: [[name, value]], family, attack, length, made, bait,
// caught, plant, all, missed, stands }. Gives { copy, endless, full, since, sinceMissed }, or null when nothing was in it.
export async function keep(env, { meta, body }, { later = (/** @type {Promise<any>} */ work) => void work } = {}) {
  const url = new URL(String(meta.url));
  const headers = new Headers(meta.headers.map(([name, value]) => [String(name), String(value)]));
  const method = String(meta.method);
  const sent = sentOf(body, Math.max(body.length, Number(meta.length) || 0), method);
  const whole = await wholeOf(/** @type {any} */ ({ method, headers }), url, { sent, family: String(meta.family || ""), attack: meta.attack || "", made: Boolean(meta.made), missed: Boolean(meta.missed) });
  if (!whole) return null;
  const how = { url, method, headers, json: sent.json, attack: Boolean(meta.attack), made: Boolean(meta.made), bait: Boolean(meta.bait), caught: Boolean(meta.caught), plant: meta.plant || null, all: Boolean(meta.all), stands: Boolean(meta.stands) };
  const { copy, hot } = await copyOf(whole, how, keysOf(env));
  const endless = isEndless(copy.kind, whole.typed, Boolean(meta.missed));

  const db = await vaultOf(env);
  const mine = held;
  const seconds = Number(meta.at) || Math.floor(Date.now() / 1000);
  const today = seconds - (seconds % DAY);
  if (mine.day !== today) {
    mine.day = today;
    mine.since = await stateOf(db, "since");
    mine.sinceMissed = await stateOf(db, "since-missed");
    later(dropOld(env, seconds).catch((err) => console.log("the vault", "nothing dropped:", String(err && err.message))));
  }
  const from = () => ({ since: mine.since, sinceMissed: mine.sinceMissed });
  const known = endless === 2 ? -copy.id : copy.id;
  const had = mine.seen.get(known);
  if (had && seconds - had.at < VAULT.again) return { copy: { ...copy, sealed: had.sealed }, endless, full: false, ...from() };
  const minute = Math.floor(seconds / 60);
  if (mine.minute !== minute) Object.assign(mine, { minute, inMinute: [0, 0, 0] });
  // Whoever sends a lot of different things is counted and no more, once the day's or
  // the minute's are used up.
  if (mine.full[endless] === today || mine.inMinute[endless]++ >= VAULT.perMinute[endless]) return { copy, endless, full: true, ...from() };
  const { sealed, there } = await putRow(env, db, { id: copy.id, whole, url: url.href.slice(0, HOW_LONG), made: how.made, hot, first: seconds, last: seconds, endless, again: VAULT.again });
  if (!there) {
    mine.full[endless] = today;
    return { copy, endless, full: true, ...from() };
  }
  if (mine.seen.size >= VAULT.remember) mine.seen.clear();
  mine.seen.set(known, { at: seconds, sealed });
  return { copy: { ...copy, sealed }, endless, full: false, ...from() };
}

// Once a day: those nobody has sent for a while, and the oldest of the rest once all of
// them take too much room. What no trap caught goes first then, so that a flood of it never
// takes the room of what the traps catch. Whoever keeps the copies drops the same ones, by
// `since`, and by `sinceMissed` for what no trap caught.
export async function dropOld(env, seconds) {
  const db = await vaultOf(env);
  const today = seconds - (seconds % DAY);
  const mine = await db.prepare("INSERT INTO state VALUES ('dropped', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value WHERE value < excluded.value").bind(today).run();
  if (!mine.meta.changes) return 0;
  const over = await db.prepare("SELECT max(last) FILTER (WHERE endless < 2) AS caught, max(last) FILTER (WHERE endless = 2) AS missed FROM (SELECT endless, last, sum(size) OVER (ORDER BY endless = 2, last DESC, id) AS so_far FROM rows) WHERE so_far > ?").bind(VAULT.bytes).first();
  const from = async (name, last) => Math.max(seconds - VAULT.days * DAY, Number(last) + 1 || 0, await stateOf(db, name));
  const since = await from("since", over && over.caught);
  const sinceMissed = await from("since-missed", over && over.missed);
  await setState(db, "since", since);
  await setState(db, "since-missed", sinceMissed);
  Object.assign(held, { since, sinceMissed });
  // That a row was opened with the owner's own key is known for as long as there is the row:
  // it keeps such a one from the dashboard (vault-show.js).
  const [caught, missed] = await db.batch([db.prepare("DELETE FROM rows WHERE endless IN (0, 1) AND last < ?").bind(since), db.prepare("DELETE FROM rows WHERE endless = 2 AND last < ?").bind(sinceMissed), db.prepare("DELETE FROM once WHERE ends < ?").bind(seconds - DAY), db.prepare("DELETE FROM opened WHERE at < ? AND told = 1 AND NOT (what = 'hot' AND id IN (SELECT id FROM rows))").bind(seconds - 400 * DAY)]);
  return caught.meta.changes + missed.meta.changes;
}

const refused = (status) => new Response(null, { status });
// For the Workers that catch bots, as a service binding with the entrypoint "add". It has
// no address. Whatever is asked of it, all it ever gives is the copy of what it was given.
export const add = {
  async fetch(request, env, ctx) {
    if (request.method !== "POST" || !(Number(request.headers.get("content-length") || 0) <= VAULT.call)) return refused(400);
    try {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > VAULT.call) return refused(400);
      const done = await keep(env, unframed(bytes), { later: (work) => ctx.waitUntil(work) });
      const { tellAgain } = await import("./vault-window.js");
      ctx.waitUntil(tellAgain(env).catch(() => {}));
      return done ? Response.json(done) : refused(204);
    } catch (err) {
      // Only what went wrong, and nothing of what was sent.
      console.log("the vault", "not kept:", err instanceof Error ? err.name : "error");
      return refused(500);
    }
  },
};
