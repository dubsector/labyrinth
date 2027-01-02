// Opens each page of the dashboard once after an update, with its real queries and real
// records, and writes down which one is broken. The tests have a stand-in for Cloudflare's
// databases, and that takes queries which Cloudflare refuses.
//
// It has a run of its own every minute, one page each, as a page may need all that the free
// plan allows a run. When every page was opened it only looks whether there was an update.
// Nothing here has an address, and what a page shows is thrown away at once.
//
// How each went is a row in the table of runs.js. So Health shows it and the owner's phone is
// told (health.js), and that costs the hourly run nothing.
import { sql, canQuery, datasetOf, withoutIgnored } from "./store.js";
import { VIEWS, askRuns, watched } from "./runs.js";
import { DASHBOARD_VERSION } from "./version.js";

// One that failed is tried again after the others, and counts as broken the second time.
// From then on once an hour, so it also says when it works again.
const AGAIN = 3600;

// What is not there yet is no mistake: the tables and datasets appear with the first thing in them.
const MISSING = /no such table|unknown table|unable to find table|table .{0,80}(not exist|not found)/i;

// Pages say that the numbers could not be read and go on, so the databases are listened to
// as well. Nothing is saved meanwhile.
export function listening(env) {
  const refused = [];
  const note = (err) => void (MISSING.test(String(err && err.message)) || refused.push(String(err && err.message)));
  const hear = (answer) => answer.catch((err) => { note(err); throw err; });
  const own = (s) => ({ real: s, bind: (...values) => own(s.bind(...values)), all: () => hear(s.all()), first: (...name) => hear(s.first(...name)), run: () => hear(s.run()) });
  const [db, kv] = [env.LABYRINTH_DB, env.LABYRINTH_KV];
  return {
    refused,
    env: {
      ...env,
      // Nobody outside is asked about a bot.
      LABYRINTH_LOOKUP_OFF: "1",
      LABYRINTH_REFUSED: note,
      LABYRINTH_DB: db && { prepare: (text) => own(db.prepare(text)), batch: (list) => hear(db.batch(list.map((s) => s.real))) },
      LABYRINTH_KV: kv && { get: (...asked) => kv.get(...asked), put: async () => {}, delete: async () => {} },
    },
  };
}

// The bot with the most to show. "" on a day without any.
async function busiest(env) {
  const [row] = await sql(env, `SELECT index1 AS ip, sum(_sample_interval) AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '1' DAY${withoutIgnored(env)} GROUP BY ip ORDER BY n DESC LIMIT 1`);
  return String((row && row.ip) || "");
}

async function open(env, name) {
  const [, page, query = ""] = VIEWS[name];
  let asked = query;
  if (page === "bot") {
    const ip = await busiest(env);
    if (!ip) return DASHBOARD_VERSION;
    asked += `ip=${encodeURIComponent(ip)}`;
  }
  const { drawn } = await import("./dashboard.js");
  const { refused, env: heard } = listening(env);
  const status = await drawn(heard, page, asked);
  if (refused.length) throw new Error(refused[0]);
  if (status >= 500) throw new Error(`it answered ${status}`);
  return DASHBOARD_VERSION;
}

// Which page is next, or "" when there is nothing to do.
export function nextView(rows, now) {
  const by = new Map(rows.map((r) => [r.name, r]));
  const due = Object.keys(VIEWS).filter((name) => {
    const r = by.get(name);
    if (!r) return true;
    // One that was stopped partway is only counted as bad at the next try.
    if (!r.bad && r.ended >= r.began) return r.note !== DASHBOARD_VERSION;
    const [, failedIn = DASHBOARD_VERSION] = /^Dashboard ([\d.]+): /.exec(r.error) || [];
    return now - r.began >= (r.bad > 1 && failedIn === DASHBOARD_VERSION ? AGAIN : 60);
  });
  const began = (name) => (by.get(name) || { began: 0 }).began;
  return due.sort((a, b) => began(a) - began(b))[0] || "";
}

// whole: makes the settings complete, which is only worth it when there is a page to open.
export async function checkPages(env, now, whole = async () => env) {
  if (!env.LABYRINTH_DB || !canQuery(env)) return;
  const name = nextView(await askRuns(env, "SELECT name, began, ended, bad, note, error FROM runs WHERE name LIKE 'page:%'"), Math.floor(now / 1000));
  if (!name) return;
  const inThis = (err) => { throw new Error(`Dashboard ${DASHBOARD_VERSION}: ${String(err && err.message)}`); };
  try {
    await watched(env, name, async () => open(await whole(), name).catch(inThis), now);
    console.log("labyrinth", "page check:", VIEWS[name][0], "works in", DASHBOARD_VERSION);
  } catch (err) {
    console.log("labyrinth", "page check:", VIEWS[name][0], "failed:", String(err && err.message));
  }
}
