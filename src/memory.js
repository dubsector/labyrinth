// What the modules of the maze remember of a visitor (maze.js): one small row for
// each visitor and module, in the database that LABYRINTH_DB names. With it a
// waiting line goes on where it stood, an end holds until tomorrow, and whoever
// comes back next week is told what became of the last time.
//
// A visitor is an address together with how its program asks, kept as a hash. What
// changes from one request to the next, or once it is signed in, is left out of that. Modules that
// several programs of one visitor go through know it by its address alone. A row holds numbers and short words of our own, never
// anything a visitor sent. It is found by its key: one read a request, and at
// most one write. Rows go after 30 days, and there are 20,000 at most.
//
// What a visitor gets of what the maze tries goes by its network (trials.js), and so all
// visitors of one have to get the same. That is a small row of its own, for a network and a
// module: read with the others, and written with them once a day or when it changes.
//
// Without a database, or while it does not answer, this copy of the Worker
// remembers by itself for as long as it runs. No answer ever fails over this.
import { hmac } from "./hmac.js";

const DAY = 86400;
export const MEMORY = { perDay: 150, rows: 20000, keepDays: 30, waitMs: 2000, gap: 600, local: 500, words: 200, found: 40, foundEach: 3, clues: 5000, cluesDay: 500, clueTries: 10 };
const TABLES = [
  "CREATE TABLE IF NOT EXISTS maze_visits (who TEXT NOT NULL, part TEXT NOT NULL, bot TEXT NOT NULL, variant INTEGER NOT NULL, at INTEGER NOT NULL, n INTEGER NOT NULL, ms INTEGER NOT NULL, day INTEGER NOT NULL, today INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY (who, part)) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS maze_networks (net TEXT NOT NULL, part TEXT NOT NULL, variant INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (net, part)) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS maze_words (word TEXT PRIMARY KEY, n INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS maze_found (blog TEXT NOT NULL, seal TEXT NOT NULL, net TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (blog, seal)) STRICT, WITHOUT ROWID",
];
// Made when the first clue is noted, as most sites have none.
const CLUES = [
  "CREATE TABLE IF NOT EXISTS maze_clues (net TEXT NOT NULL, clue TEXT NOT NULL, week INTEGER NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL, words INTEGER NOT NULL, tries INTEGER NOT NULL, good INTEGER NOT NULL, took INTEGER NOT NULL, PRIMARY KEY (net, clue, week)) STRICT, WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS maze_clues_at ON maze_clues (at)",
];
const text = new TextEncoder();
export const dayOf = (seconds) => Math.floor(seconds / DAY);

const PASSING = /^(accept|cache-control|pragma|cookie|authorization|x-api-key|api-key|x-auth-token|referer|origin|content-type|content-length|if-.*|range|x-amz-.*|amz-sdk-.*|x-labyrinth-test)$/;
// client: { headerNames, transport }, as recorded (record.js)
export function whoIs(secret, host, ip, { headerNames = "", transport = "" } = {}) {
  const names = headerNames.split(",").filter((name) => !PASSING.test(name)).join();
  return Array.from(hmac(secret, text.encode(`maze|${host}|${ip}|${names}|${transport}`)).subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The database's answer, or an error once that takes too long. A table that is not
// there yet is made, once.
async function soon(work) {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, no) => (timer = setTimeout(() => no(new Error("the database took too long")), MEMORY.waitMs)))]);
  } finally {
    clearTimeout(timer);
  }
}
async function asked(db, work, tables = TABLES) {
  try {
    return await soon(work());
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
    await soon(db.batch(tables.map((one) => db.prepare(one))));
    return soon(work());
  }
}
const failed = (what, err) => console.log("labyrinth", `the maze ${what}:`, String(err && err.message).slice(0, 120));

// What this copy of the Worker knows by itself.
let local = new Map(); // who: Map of module to row
export const forgetVisits = () => void (local = new Map());
function putLocal(who, part, row) {
  const rows = local.get(who) || new Map();
  rows.set(part, row);
  local.delete(who);
  local.set(who, rows);
  if (local.size > MEMORY.local) local.delete(local.keys().next().value);
}
const newerOf = (a, b) => (!a || (b && (a.at < b.at || (a.at === b.at && a.n < b.n))) ? b : a) || null;

const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
function readRow(r) {
  let state = null;
  try {
    state = JSON.parse(r.state);
  } catch {
    // Then it is as if there were none.
  }
  return { variant: count(r.variant), at: count(r.at), n: count(r.n), day: count(r.day), today: count(r.today), state: state && typeof state === "object" ? state : {} };
}

// Two modules that knew a visitor by its program as well until 0.47.0. For 30 days after that
// version, what they wrote down lies under the older name.
const MOVED = ["old", "map"];
// All rows of one visitor, by module. `before`: the older name, for one of those two. Its
// newest row counts until there is one under the name of today, and says so with `moved`.
// `net`: the name of its network, whose rows are in `networks` of what is returned.
export async function visitsOf(env, who, before = "", net = "") {
  const db = env.LABYRINTH_DB;
  if (db) {
    try {
      const { results = [] } = await asked(db, () => db.prepare("SELECT who, part, variant, at, n, day, today, state FROM maze_visits WHERE who IN (?1, ?2) UNION ALL SELECT '', part, variant, at, 0, 0, 0, '' FROM maze_networks WHERE net = ?3").bind(who, before || who, net).all());
      const own = results.filter((r) => r.who === who || (r.who && MOVED.includes(r.part))).sort((a, b) => a.at - b.at || (a.who === who) - (b.who === who));
      const rows = new Map(own.map((r) => [String(r.part), r.who === who ? readRow(r) : { ...readRow(r), moved: true }]));
      rows.networks = new Map(results.filter((r) => !r.who).map((r) => [String(r.part), { variant: count(r.variant), at: count(r.at) }]));
      // What could not be written down before is only known here.
      for (const [part, row] of local.get(who) || []) rows.set(part, newerOf(rows.get(part), row));
      return rows;
    } catch (err) {
      failed("could not read who this is", err);
    }
  }
  const rows = new Map(local.get(who) || []);
  // What is written down there could not be seen, so it must not be replaced.
  rows.unseen = Boolean(db);
  rows.networks = new Map();
  return rows;
}

// One more request. The counts are added up by the database, so that two requests at
// once both count. Time between two of them counts as held, up to ten minutes. Without a
// `state` the one there is stays, and so does one that is a lap ahead (circle.js): what was
// asked at the same time may be written down in any order. For the same reason an end is not
// taken back for a day. With `unseen` the one there is could not be read, and stays. One that
// was found under an older name goes on under this one, with its counts. `variant` is what it
// got this time, and replaces what it had, or it would jump back to that later on. With `net`
// it is written down for its network too.
export async function noteVisit(env, { who, part, bot = "", variant, state, now, had = null, unseen = false, net = "" }) {
  const day = dayOf(now);
  const db = env.LABYRINTH_DB;
  const here = local.get(who) && local.get(who).get(part);
  const row = newerOf(had, here);
  // The same rules as below, for what this copy remembers by itself.
  const was = (row && row.state) || {};
  const ends = was.end > now - DAY;
  const next = !state || (ends && !state.end) || (was.lap > state.lap && (ends || !was.end)) ? was : state;
  const remember = () => putLocal(who, part, { variant, at: now, n: row ? row.n + 1 : 1, day, today: row && row.day === day ? row.today + 1 : 1, state: next });
  // A state that only this copy knows is written down with the next one that can be.
  const put = state || (row && (row.moved || row === here) && row.state) || null;
  const brought = row && row.moved ? [row.n, row.day === day ? row.today : 0] : [0, 0];
  if (db) {
    try {
      const note = () =>
        db
          .prepare(
            "INSERT INTO maze_visits (who, part, bot, variant, at, n, ms, day, today, state) VALUES (?1, ?2, ?3, ?4, ?5, 1 + ?10, 0, ?6, 1 + ?11, coalesce(?7, '{}')) ON CONFLICT (who, part) DO UPDATE SET " +
              "variant = CASE WHEN ?9 THEN variant ELSE excluded.variant END, n = n + 1, ms = ms + 1000 * min(max(excluded.at - at, 0), ?8), today = CASE WHEN day = excluded.day THEN today + 1 ELSE 1 END, day = excluded.day, at = max(at, excluded.at), state = CASE WHEN ?7 IS NULL OR ?9 OR (json_extract(state, '$.end') > ?5 - 86400 AND json_extract(?7, '$.end') IS NULL) OR (json_extract(state, '$.lap') > json_extract(?7, '$.lap') AND coalesce(json_extract(state, '$.end'), ?5) > ?5 - 86400) THEN state ELSE ?7 END"
          )
          .bind(who, part, String(bot).slice(0, 80), variant, now, day, put && JSON.stringify(put), MEMORY.gap, unseen && !here ? 1 : 0, ...brought);
      const noteNet = () => db.prepare("INSERT INTO maze_networks (net, part, variant, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (net, part) DO UPDATE SET variant = excluded.variant, at = max(at, excluded.at)").bind(net, part, variant, now);
      await asked(db, () => (net ? db.batch([note(), noteNet()]) : note().run()));
      // While it cannot be read, this copy goes on counting.
      if (unseen) remember();
      else if (here) local.get(who).delete(part);
      return "saved";
    } catch (err) {
      failed("could not note a visit", err);
    }
  }
  remember();
  return "remembered here";
}

// Commands that nobody has written an answer for yet (command-line.js): the first word
// alone, and how often it was typed. There are 200 of them at most: a new one takes the
// place of the oldest that was typed only once.
export async function noteWord(env, word, now) {
  const db = env.LABYRINTH_DB;
  if (!db) return;
  try {
    await asked(db, () =>
      db.batch([
        db.prepare("DELETE FROM maze_words WHERE word = (SELECT word FROM maze_words WHERE n = 1 ORDER BY last LIMIT 1) AND (SELECT count(*) FROM maze_words) >= ?2 AND NOT EXISTS (SELECT 1 FROM maze_words WHERE word = ?1)").bind(word, MEMORY.words),
        db
          .prepare(
            "INSERT INTO maze_words (word, n, first, last) SELECT ?1, 1, ?2, ?2 WHERE EXISTS (SELECT 1 FROM maze_words WHERE word = ?1) OR (SELECT count(*) FROM maze_words) < ?3 " +
              "ON CONFLICT (word) DO UPDATE SET n = n + 1, last = excluded.last"
          )
          .bind(word, now, MEMORY.words),
      ])
    );
  } catch (err) {
    failed("could not note a command", err);
  }
}
// The passwords that seemed to open the old blog of a company (blog-admin.js), as seals under its own
// key: [{ seal, net, at }]. They work from any address for 30 days, and only the newest 40 are kept,
// no more than 3 that one network found: else one that guesses a lot at the same moment would push out all others.
// The database counts that itself, in the statement that saves.
// `net` is a name for the network that found one, and no address. Nothing says what was done with it.
export async function foundAt(env, blog, now) {
  const db = env.LABYRINTH_DB;
  if (!db) return [];
  try {
    const { results = [] } = await asked(db, () => db.prepare("SELECT seal, net, at FROM maze_found WHERE blog = ?1 AND at > ?2 ORDER BY at DESC LIMIT ?3").bind(blog, now - MEMORY.keepDays * DAY, MEMORY.found).all());
    return results.map((r) => ({ seal: String(r.seal), net: String(r.net), at: count(r.at) }));
  } catch (err) {
    failed("could not read which passwords were found", err);
    return [];
  }
}
export async function noteFound(env, blog, { seal, net }, now) {
  const db = env.LABYRINTH_DB;
  if (!db) return;
  try {
    await asked(db, () =>
      db.batch([
        db.prepare("INSERT INTO maze_found (blog, seal, net, at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT count(*) FROM maze_found WHERE blog = ?1 AND net = ?3 AND at > ?5) < ?6 ON CONFLICT (blog, seal) DO UPDATE SET net = excluded.net, at = excluded.at WHERE at <= ?5").bind(blog, seal, net, now, now - MEMORY.keepDays * DAY, MEMORY.foundEach),
        db.prepare("DELETE FROM maze_found WHERE blog = ?1 AND seal NOT IN (SELECT seal FROM maze_found WHERE blog = ?1 ORDER BY at DESC, seal LIMIT ?2)").bind(blog, MEMORY.found),
      ])
    );
  } catch (err) {
    failed("could not note a password that was found", err);
  }
}

// The clues that are only described in words (clues.js): when one was first shown to a network, and
// what its first answer was. `net` is a number for the network in that week, and no address. The
// first time stays the first time, also when two requests come at once, as the database settles both.
// No more than 500 new rows a day: past that, and while the database does not answer, there is no
// clock, and nobody is taken for an AI by one. After 10 answers the row is only read, so that
// whoever tries all the codes costs no more writes.
//   at: in milliseconds. right: null where it was only shown, and else whether the answer was right
// Gives { seen, words, right, took } for an answer, which say what the first one was, or null.
export async function noteClue(env, { net, clue, week, words, right = null }, at) {
  const db = env.LABYRINTH_DB;
  if (!db) return null;
  const room = "(SELECT count(*) FROM (SELECT 1 FROM maze_clues WHERE at > ?4 - 86400 LIMIT ?7)) < ?7";
  const columns = "INSERT INTO maze_clues (net, clue, week, at, seen, words, tries, good, took) SELECT ?1, ?2, ?3, ?4,";
  // An answer to something that was never written down leaves a row without a clock.
  const query =
    right === null
      ? `${columns} ?5, ?6, 0, 0, 0 WHERE ${room} ON CONFLICT DO NOTHING`
      : `${columns} 0, ?6, 1, ?8, 0 WHERE ${room} OR EXISTS (SELECT 1 FROM maze_clues WHERE net = ?1 AND clue = ?2 AND week = ?3) ` +
        "ON CONFLICT (net, clue, week) DO UPDATE SET tries = tries + 1, good = CASE WHEN tries = 0 THEN excluded.good ELSE good END, took = CASE WHEN tries = 0 THEN max(0, ?5 - seen) ELSE took END WHERE tries < ?9 RETURNING seen, words, good, took";
  try {
    const { results = [] } = await asked(db, () => db.prepare(query).bind(net, clue, week, Math.floor(at / 1000), at, words, MEMORY.cluesDay, ...(right === null ? [] : [right ? 1 : 0, MEMORY.clueTries])).all(), CLUES);
    let [r] = results;
    if (!r && right !== null) [r] = (await soon(db.prepare("SELECT seen, words, good, took FROM maze_clues WHERE net = ?1 AND clue = ?2 AND week = ?3").bind(net, clue, week).all())).results || [];
    return r ? { seen: count(r.seen), words: count(r.words), right: Number(r.good) === 1, took: count(r.took) } : null;
  } catch (err) {
    failed("could not note a clue", err);
    return null;
  }
}
export async function wordsOf(env, limit = 30) {
  if (!env.LABYRINTH_DB) return [];
  try {
    const { results = [] } = await soon(env.LABYRINTH_DB.prepare("SELECT word, n, last FROM maze_words ORDER BY n DESC, last DESC LIMIT ?1").bind(limit).all());
    return results.map((r) => ({ word: String(r.word), n: count(r.n), last: count(r.last) }));
  } catch {
    return [];
  }
}

// For the daily job.
export async function clearOld(env, now) {
  const db = env.LABYRINTH_DB;
  const before = now - MEMORY.keepDays * DAY;
  await asked(db, () =>
    db.batch([
      db.prepare("DELETE FROM maze_visits WHERE at < ?1").bind(before),
      db.prepare("DELETE FROM maze_visits WHERE at < (SELECT at FROM maze_visits ORDER BY at DESC LIMIT 1 OFFSET ?1)").bind(MEMORY.rows - 1),
      db.prepare("DELETE FROM maze_networks WHERE at < ?1").bind(before),
      db.prepare("DELETE FROM maze_networks WHERE at < (SELECT at FROM maze_networks ORDER BY at DESC LIMIT 1 OFFSET ?1)").bind(MEMORY.rows - 1),
      // In use until 0.47.0.
      db.prepare("DROP TABLE IF EXISTS maze_groups"),
      db.prepare("DELETE FROM maze_words WHERE last < ?1").bind(before),
      db.prepare("DELETE FROM maze_found WHERE at < ?1").bind(before),
    ])
  );
  // One statement for both limits, as the run on the dashboard is close to the 50 it may have.
  try {
    await soon(db.prepare("DELETE FROM maze_clues WHERE at < max(?1, coalesce((SELECT at FROM maze_clues ORDER BY at DESC LIMIT 1 OFFSET ?2), 0))").bind(before, MEMORY.clues - 1).run());
  } catch (err) {
    // Without the table there is nothing to clear away.
    if (!/no such table/i.test(String(err && err.message))) throw err;
  }
}
