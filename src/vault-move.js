// @ts-check
// Moves what was kept before there was a vault into it, a few at a time (the vault's cron).
// While that lasts the vault has the dashboard's database as well, as LABYRINTH_OLD_DB. The
// binding and the cron are taken away again when it is done.
//
// It only ever copies. The old table goes when the owner says so. The dashboard offers
// that once this here has looked in the vault for every one of them, and has written the
// count into the dashboard's database (moved.js).
import { vaultOf, keysOf, lockedRow, putRow, sentOf } from "./vault.js";
import { COPIES, isEndless, putCopy } from "./copies.js";
import { copyOf } from "./copy.js";
import { wholeOf } from "./cut.js";
import { MOVED, STUCK } from "./moved.js";
import { isBait } from "./trap.js";
import { companyHosts, isCompanyHost } from "./world.js";

// perRun, bytes: a run has 10 ms, and a long one takes most of it. It may also ask its
// databases only fifty times.
// perDay: an account may write 100,000 rows a day into all its databases, and the traps
// need them. One payload takes about nine, the indexes counted.
// rest: seconds until it looks again once it got to the end, as a look reads every row.
// page, pages: how many are counted at a time, and how often in a run.
export const MOVE = { perRun: 5, bytes: 60000, perDay: 4000, rest: 1800, page: 500, pages: 4 };
const FAMILY = { command: "shell", prompt: "assist", model: "models", tool: "mcp", fetch: "import" };

// The request as it was kept: { url, method, headers }.
function requestOf(head) {
  const [line, ...rest] = String(head).split("\n");
  const [, method = "GET", path = "/"] = /^(\w{1,10}) (.*)$/.exec(line) || [];
  const headers = new Headers();
  for (const one of rest) {
    const at = one.indexOf(": ");
    try {
      if (at > 0) headers.append(one.slice(0, at), one.slice(at + 2));
    } catch {}
  }
  const host = /^[a-z0-9.:[\]-]{1,253}$/i.test(headers.get("host") || "") ? headers.get("host") : "unknown.invalid";
  let url;
  try {
    url = new URL(`https://${host}${path.startsWith("/") ? path : `/${path}`}`);
  } catch {
    url = new URL("https://unknown.invalid/");
  }
  return { url, method, headers };
}

// One old row, taken apart as it would be if it came now, or null.
async function takenApart(env, row) {
  const body = Uint8Array.from(row.body);
  const { url, method, headers } = requestOf(row.head);
  let meta = {};
  try {
    meta = JSON.parse(row.meta) || {};
  } catch {}
  const length = Math.max(body.length, Number(meta.length) || 0);
  const sent = sentOf(body, length, method);
  const made = isCompanyHost(madeUpOf(env), url.hostname);
  // What it is was found out when it came, and stands. Taken apart once more, it gets
  // the number that the same request gets now.
  const again = (attack) => wholeOf(/** @type {any} */ ({ method, headers }), url, { sent, family: FAMILY[row.kind] || "", attack });
  const now = (await again(row.kind === "hole" ? "known" : "")) || (await again("known"));
  return now && { url, method, headers, json: sent.json, made, whole: { ...now, kind: row.kind, head: String(row.head), meta: { ...now.meta, length } } };
}

async function moveOne(env, db, old, row) {
  const taken = await takenApart(env, row);
  if (!taken) return false;
  const { url, method, headers, json, made, whole } = taken;
  // With what is known of it today: who sent it is not, so one that is no known attack
  // and went to no bait is its owner's alone.
  const { copy, hot } = await copyOf(whole, { url, method, headers, json, attack: row.kind === "hole", made, bait: isBait(url.pathname, undefined, url.hostname), caught: false, plant: null, all: shownAll(env).has(url.hostname) }, keysOf(env));
  const at = { first: Number(row.first), last: Number(row.last), endless: Number(row.endless) || isEndless(row.kind) };
  // Two old ones can be the same but for who sent them, and get the same number now. The
  // later one gets a number of its own then, so that neither is lost.
  if (await db.prepare("SELECT 1 AS is_there FROM rows WHERE id = ?").bind(copy.id).first()) copy.id = await keysOf(env).number(`old|${Number(row.id)}`);
  const { sealed, there } = await putRow(env, db, { id: copy.id, whole, url: url.href.slice(0, 8000), made, hot, ...at, moved: 1 });
  if (!there || !sealed) return false;
  await putCopy(old, { ...copy, sealed, before: Number(row.skeleton) }, { ...at, was: Number(row.id) }).run();
  return true;
}

// The hosts that are all made up: "" when there are none, and null when nobody has said.
// What was sent to them stays readable in the vault, and all else is locked for its owner
// alone. That cannot be done over, so nothing is moved before it is settled.
function madeUpOf(env) {
  const said = String(env.LABYRINTH_VAULT_MADE_UP || "").trim();
  if (/^none$/i.test(said)) return "";
  return said && companyHosts(said).size === said.split(",").length ? said : null;
}

// The hosts of which the owner wants to read everything, as with "Show all" on the Sites page.
const shownAll = (env) => companyHosts(String(env.LABYRINTH_VAULT_SHOW_ALL || ""));

// Old ones of such a host that were moved while it was not on that list are locked for their
// owner alone. As long as they lie open in the old table they can be locked once more, now
// so that the vault opens them too. Gives how many were.
const SHUT = "SELECT r.*, p.id AS now FROM requests r JOIN payloads p ON p.was > 0 AND p.was = r.id AND p.account = 0 AND p.sealed > 0 WHERE json_extract(p.copy, '$.hot') = 0 AND json_extract(p.copy, '$.read') IS NULL AND json_extract(p.copy, '$.host') IN (SELECT value FROM json_each(?)) ORDER BY r.id LIMIT ?";
async function openUp(env, db, old) {
  const hosts = [...shownAll(env)];
  const { results } = hosts.length ? await old.prepare(SHUT).bind(JSON.stringify(hosts), MOVE.perRun).all() : { results: [] };
  let done = 0;
  for (const row of results) {
    const id = Number(row.now);
    // Not here yet, where another vault is still being copied into this one.
    if (!(await db.prepare("SELECT 1 AS is_there FROM rows WHERE id = ?").bind(id).first())) continue;
    const taken = await takenApart(env, row);
    if (taken) {
      const { sealed, owner, box, size } = await lockedRow(env, { id, whole: taken.whole, url: taken.url.href.slice(0, 8000), hot: true });
      await db.batch([
        db.prepare("UPDATE rows SET sealed = ?2, owner = ?3, box = ?4, size = ?5 WHERE id = ?1").bind(id, sealed, owner, box, size),
        db.prepare("INSERT INTO opened (at, what, id, who, ticket, told) VALUES (unixepoch(), 'all', ?, '', '', 1)").bind(id),
      ]);
    }
    await old.prepare("UPDATE payloads SET copy = json_set(copy, '$.read', ?2) WHERE account = 0 AND id = ?1").bind(id, taken ? 1 : 0).run();
    done++;
  }
  return done;
}

const NOT_MOVED = "NOT EXISTS (SELECT 1 FROM payloads WHERE was > 0 AND was = requests.id AND sealed > 0)";
const NEXT = `SELECT id, length(body) AS size FROM requests WHERE id > ?1 AND id NOT IN (SELECT id FROM stuck) AND ${NOT_MOVED} ORDER BY id LIMIT ?2`;
// One that ended a run, for a run of its own: it may only have been the last straw.
const ALONE = `SELECT id, length(body) AS size FROM requests WHERE id IN (SELECT id FROM stuck WHERE tries = 1) AND ${NOT_MOVED} ORDER BY id LIMIT 1`;
const say = (what) => console.log("the vault", "moving in:", what);
const TO_COUNT = "SELECT was, id FROM payloads WHERE was > 0 AND was > ?1 AND was IN (SELECT id FROM requests) ORDER BY was LIMIT ?2";

// Looks in the vault itself for every one of them, a page after the other, and writes down
// what it found where the dashboard sees it.
async function count(db, old, state, seconds) {
  let { "count-from": from = 0, "count-there": there = 0 } = state;
  for (let i = 0; i < MOVE.pages; i++) {
    const { results } = await old.prepare(TO_COUNT).bind(from, MOVE.page).all();
    if (results.length) {
      const { n } = await db.prepare("SELECT count(*) AS n FROM rows WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(results.map((row) => Number(row.id)))).first();
      from = Number(results[results.length - 1].was);
      there += Number(n);
    }
    if (results.length === MOVE.page) continue;
    const { n } = await old.prepare("SELECT count(*) AS n FROM requests").first();
    await old.batch([old.prepare(MOVED), old.prepare("INSERT INTO moved VALUES (1, ?1, ?2, ?3) ON CONFLICT (one) DO UPDATE SET at = excluded.at, old = excluded.old, there = excluded.there").bind(seconds, Number(n), there)]);
    await setAll(db, { "count-from": 0, "count-there": 0, "move-rest": seconds + MOVE.rest, "count-old": Number(n), "count-found": there });
    return countSaid(Number(n), there);
  }
  await setAll(db, { "count-from": from, "count-there": there });
  return `all of them were moved, and ${there} are counted in the vault so far`;
}
const countSaid = (n, there) => (n === there ? `all of them are in the vault: ${n} old ones, and ${there} counted there` : `NOT all of them are in the vault: ${n} old ones, but ${there} counted there`);
const setAll = (db, all) => db.prepare("INSERT INTO state SELECT value ->> 0, value ->> 1 FROM json_each(?) WHERE true ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(JSON.stringify(Object.entries(all))).run();

// One run. Those that did not fit are tried again once the end is reached, so that it
// is done only when none is left.
export async function moveSome(env, now = Date.now()) {
  const old = env.LABYRINTH_OLD_DB;
  if (!old) return "nothing to move";
  if (madeUpOf(env) === null) return "not started: LABYRINTH_VAULT_MADE_UP has to name the hosts that are all made up, with commas between them, or say none";
  const db = await vaultOf(env);
  const seconds = Math.floor(now / 1000);
  const today = Math.floor(seconds / 86400);
  const opened = await openUp(env, db, old);
  if (opened) return `${opened} that were locked for their owner alone can be shown now`;
  const { results: kept } = await db.prepare("SELECT name, value FROM state WHERE name GLOB 'move*' OR name GLOB 'count-*'").all();
  const state = Object.fromEntries(kept.map((row) => [row.name, Number(row.value)]));
  if (seconds < (state["move-rest"] || 0)) return state["count-old"] < 0 ? "some are left, which are tried again within half an hour" : `${countSaid(state["count-old"] || 0, state["count-found"] || 0)}. It looks again within half an hour`;
  const moved = state["moved-day"] === today ? state["moved-count"] || 0 : 0;
  if (moved >= MOVE.perDay) return "enough for today";
  if (!moved) {
    await old.batch([...COPIES, STUCK].map((sql) => old.prepare(sql)));
    await setAll(db, { "moved-day": today, "moved-count": 0 });
  }
  // The one that the last run was at, if that run never got to its end.
  const ended = state["move-now"] || 0;
  if (ended) {
    const { meta } = await old.prepare("INSERT INTO stuck VALUES (?, 1) ON CONFLICT (id) DO NOTHING").bind(ended).run();
    await setAll(db, { "move-now": 0 });
    say(`old payload ${ended} ended the run it was in. ${meta.changes ? "It is left out, and gets a run of its own when all others are done" : "It cannot be moved, and stays where it is"}`);
  }
  const from = state["moved-to"] || 0;
  const look = (after, most) => old.prepare(NEXT).bind(after, most).all().catch(() => ({ results: null }));
  let { results: next } = await look(from, MOVE.perRun);
  if (!next) return "no old ones";
  if (!next.length && from) {
    // At the end. Those that came meanwhile are next, and those that failed after a rest.
    ({ results: next } = await look(0, MOVE.perRun));
    const rest = next && next.length && state["move-failed"];
    await setAll(db, { "moved-to": 0, "move-failed": 0, ...(rest ? { "move-rest": seconds + MOVE.rest, "count-old": -1 } : {}) });
    if (rest) return "some are left, which are tried again in half an hour";
  }
  const alone = next && !next.length;
  if (alone) {
    ({ results: next } = await old.prepare(ALONE).all());
    if (next.length) await old.prepare("UPDATE stuck SET tries = 2 WHERE id = ?").bind(Number(next[0].id)).run();
  }
  if (!next || !next.length) return count(db, old, state, seconds);
  let size = 0;
  const ids = next.filter((row, i) => (size += Number(row.size)) <= MOVE.bytes || i === 0).map((row) => Number(row.id));
  // Written down first: one that fails, or takes all the time there is, does not hold up
  // the others.
  await setAll(db, { "moved-count": moved + ids.length, "moved-to": alone ? 0 : ids[ids.length - 1], "move-now": ids[0], "count-from": 0, "count-there": 0 });
  const { results } = await old.prepare("SELECT id, skeleton, first, last, endless, kind, meta, head, body FROM requests WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id").bind(JSON.stringify(ids)).all();
  let done = 0;
  for (const [i, row] of results.entries()) {
    if (i) await setAll(db, { "move-now": Number(row.id) });
    if (await moveOne(env, db, old, row).catch(() => false)) done++;
  }
  await setAll(db, { "move-now": 0, ...(done < results.length ? { "move-failed": 1 } : {}) });
  return `${done} of ${results.length} moved, ${moved + ids.length} tried today`;
}
