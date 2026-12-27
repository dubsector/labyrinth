// The tables of the experiments (trials.js), in the database that LABYRINTH_DB names, and what
// every writer of the plan goes through. trial-day.js fills them, experiments.js shows them and
// export.js hands them out.
//
// No table holds an address, a network or the salt that the names of the visitors are made with.
// The tables make themselves on the first use. A column that comes later goes to the end, with an
// ALTER TABLE where the database says "no such column", as the tables are there by then.
import { normalizeMaze } from "./maze.js";
import { KEYS, readDocForChange, writeDoc } from "./store.js";
import { TRAP_VERSION } from "./version.js";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS experiment_visitors (day TEXT NOT NULL, part TEXT NOT NULL, visitor TEXT NOT NULL, version TEXT NOT NULL, grp INTEGER NOT NULL, at INTEGER NOT NULL,
  c1 INTEGER, c2 INTEGER, c3 INTEGER, c4 INTEGER, l1 INTEGER, l2 INTEGER, l3 INTEGER, l4 INTEGER, p1 REAL, p2 REAL, p3 REAL, p4 REAL, mixed INTEGER NOT NULL, fresh INTEGER NOT NULL,
  kind_first TEXT NOT NULL, kind TEXT NOT NULL, kit INTEGER NOT NULL, campaign INTEGER NOT NULL, network INTEGER NOT NULL, provider INTEGER NOT NULL, country TEXT NOT NULL,
  addresses INTEGER NOT NULL, programs INTEGER NOT NULL, requests INTEGER NOT NULL, answers INTEGER NOT NULL, ms INTEGER NOT NULL, capped INTEGER NOT NULL, planned INTEGER NOT NULL,
  hangups INTEGER NOT NULL, quit_first INTEGER, quit_least INTEGER, stayed_most INTEGER,
  all_requests INTEGER NOT NULL, all_ms INTEGER NOT NULL, all_capped INTEGER NOT NULL, rooms INTEGER NOT NULL, onward INTEGER NOT NULL, key_used INTEGER NOT NULL, person INTEGER NOT NULL,
  week_days INTEGER, week_requests INTEGER, week_ms INTEGER, week_key INTEGER, week_person INTEGER, PRIMARY KEY (day, part, visitor)) STRICT, WITHOUT ROWID`,
  "CREATE INDEX IF NOT EXISTS experiment_visitors_who ON experiment_visitors (visitor, part, day)",
  `CREATE TABLE IF NOT EXISTS experiment_days (day TEXT NOT NULL, part TEXT NOT NULL, place TEXT NOT NULL, choice INTEGER NOT NULL, grp INTEGER NOT NULL, kind TEXT NOT NULL,
  visitors INTEGER NOT NULL, networks INTEGER NOT NULL, firsts INTEGER NOT NULL, mixed INTEGER NOT NULL, requests INTEGER NOT NULL, answers INTEGER NOT NULL,
  ms INTEGER NOT NULL, capped INTEGER NOT NULL, capped_sq REAL NOT NULL, whole INTEGER NOT NULL, whole_sq REAL NOT NULL, capped_n INTEGER NOT NULL, log_sum REAL NOT NULL, log_sq REAL NOT NULL,
  hangups INTEGER NOT NULL, onward INTEGER NOT NULL, chance REAL, state TEXT NOT NULL, PRIMARY KEY (day, part, place, choice, grp, kind)) STRICT, WITHOUT ROWID`,
  "CREATE TABLE IF NOT EXISTS experiment_plans (at INTEGER PRIMARY KEY, version TEXT NOT NULL, live INTEGER NOT NULL, research INTEGER NOT NULL, lists TEXT NOT NULL, why TEXT NOT NULL) STRICT",
  `CREATE TABLE IF NOT EXISTS experiment_log (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, part TEXT NOT NULL, place TEXT NOT NULL, what TEXT NOT NULL,
  choice INTEGER, kind TEXT NOT NULL, note TEXT NOT NULL, numbers TEXT NOT NULL, who TEXT NOT NULL) STRICT`,
  `CREATE TABLE IF NOT EXISTS experiment_choices (part TEXT NOT NULL, place TEXT NOT NULL, choice INTEGER NOT NULL, print TEXT NOT NULL, version TEXT NOT NULL, says TEXT NOT NULL,
  written_by TEXT NOT NULL, first TEXT NOT NULL, gone TEXT NOT NULL, PRIMARY KEY (part, place, choice, print)) STRICT, WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS experiment_steps (day TEXT NOT NULL, step TEXT NOT NULL, slice INTEGER NOT NULL, slices INTEGER NOT NULL, n INTEGER NOT NULL, done INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (day, step, slice)) STRICT, WITHOUT ROWID`,
];

// What is in each table that can be downloaded, column by column, in the order they are there: the one
// list behind the files and the text that says what they mean. experiment_steps is only the notebook
// of the daily work, and is not handed out.
const PLACE_OF_IT = "the place, one thing in the module that can differ";
const CHOICE_OF_IT = "the number of the choice, 0 is how it was before there were any";
const GROUP = "0 does not count, 1 everything as it was, 2 research, 3 learned";
const KIND = "the kind of bot, as Labyrinth names it. \"Unknown\" also for a name with unusual signs";
const four = (name, say) => [1, 2, 3, 4].map((i) => [`${name}${i}`, say(["first", "second", "third", "fourth"][i - 1])]);
export const COLUMNS = {
  experiment_visitors: [
    ["day", "the day, in UTC"],
    ["part", "the module of the maze this line is about, or \"maze\" for everything the visitor did that day"],
    ["visitor", "a name for the visitor's network, the same on all days. No address can be worked out from it"],
    ["version", "the version of the maze that gave the first answer"],
    ["grp", `the group of the visitor: ${GROUP}`],
    ["at", "the first request of that day, in seconds since 1970"],
    ...four("c", (nth) => `the choice it got first that day at the ${nth} place of the module. Empty: it was not shown that day`),
    ...four("l", (nth) => `the choice it got last that day at the ${nth} place. It goes on with that one the next time`),
    ...four("p", (nth) => `the chance with which it got the choice at the ${nth} place, 0 to 1. Always 1 in group 1, empty in group 0`),
    ["mixed", "1 if a place showed two choices that day. The first one is what it is counted for"],
    ["fresh", "1 if it was not seen at this module in the 30 days before"],
    ["kind_first", `${KIND}. At the first request, which is what the choice went by`],
    ["kind", `${KIND}. The one with the most requests that day`],
    ["kit", "the number of the kit, a program without a name that several visitors use. 0: none known"],
    ["campaign", "the number of the campaign, visitors who work together. 0: none known"],
    ["network", "a number for its network that thousands of networks share. It is also in the recorded rows. 0: no key was shown"],
    ["provider", "the number of the network it came from (AS number). 0: not known"],
    ["country", "the country, in two letters"],
    ["addresses", "how many addresses of that network came"],
    ["programs", "how many different programs they used"],
    ["requests", "requests in this module"],
    ["answers", "those that showed one of the places"],
    ["ms", "how long they were held in this module, in milliseconds"],
    ["capped", "the same, but 600,000 at the most"],
    ["planned", "how long the answers were meant to take, in milliseconds"],
    ["hangups", "how often it left before an answer was done"],
    ["quit_first", "after how many milliseconds it left the first time. Empty: it never did"],
    ["quit_least", "the shortest time after which it left. Empty: it never did"],
    ["stayed_most", "the longest answer it waited for to the end, in milliseconds. Empty: none"],
    ["all_requests", "requests in the whole maze that day"],
    ["all_ms", "how long they were held in the whole maze that day, in milliseconds"],
    ["all_capped", "the same, but 600,000 at the most. This is what the experiments go by"],
    ["rooms", "how many modules of the maze it saw that day"],
    ["onward", "1 if it was seen in another module after its first request here"],
    ["key_used", "1 if it used a planted key that day, anywhere"],
    ["person", "1 if a planted address was opened that day in what looks like a person's browser"],
    ["week_days", "on how many of the 7 days after it came back. Empty: those days are not over"],
    ["week_requests", "its requests in those 7 days"],
    ["week_ms", "how long they were held in those 7 days, in milliseconds"],
    ["week_key", "1 if it used a planted key in those 7 days"],
    ["week_person", "1 if a planted address was opened in those 7 days in what looks like a person's browser"],
  ],
  experiment_days: [
    ["day", "the day, in UTC"],
    ["part", "the module of the maze, or \"maze\" for all of it"],
    ["place", `${PLACE_OF_IT}. Empty for the whole maze`],
    ["choice", `${CHOICE_OF_IT}. Always 0 for the whole maze, where it means nothing`],
    ["grp", GROUP],
    ["kind", `${KIND}. At the first request`],
    ["visitors", "how many visitors, a campaign counted once"],
    ["networks", "the same, with every network of a campaign"],
    ["firsts", "how many of the networks were not there in the 30 days before"],
    ["mixed", "how many of the networks were shown two choices"],
    ["requests", "their requests in this module"],
    ["answers", "those that showed one of the places"],
    ["ms", "how long they were held in this module, in milliseconds"],
    ["capped", "the same, but 600,000 at the most for each network"],
    ["capped_sq", "the sum of the squares of that"],
    ["whole", "how long they were held in the whole maze, 600,000 at the most for each network"],
    ["whole_sq", "the sum of the squares of that"],
    ["capped_n", "how many networks came to the 600,000"],
    ["log_sum", "the sum of ln(1 + seconds in the whole maze), which a few long visits do not move"],
    ["log_sq", "the sum of the squares of that"],
    ["hangups", "how often they left before an answer was done"],
    ["onward", "how many networks were seen in another module afterwards"],
    ["chance", "the average chance with which they got this choice, 0 to 1. Empty in group 0"],
    ["state", "how the place stood that day: quiet, taken, waiting, running, won or ended. Empty: not started"],
  ],
  experiment_plans: [
    ["at", "from when on it held, in seconds since 1970. It holds until the next one"],
    ["version", "the version of Labyrinth that made it"],
    ["live", "1 if the experiments were on. 0: everybody got choice 0"],
    ["research", "how many networks in 10 were in the research group, which gets every choice evenly"],
    ["lists", "the shares of the choices for the learned group, by place and kind of bot, as JSON. \"*\" is for all other kinds"],
    ["why", "daily: made from the scores of the day. switch: an owner changed something. back: an owner put a place back, or the time for that was over"],
  ],
  experiment_log: [
    ["id", "a number"],
    ["key", "what makes the line the only one of its kind"],
    ["at", "when, in seconds since 1970"],
    ["part", "the module of the maze. Empty: all of it"],
    ["place", `${PLACE_OF_IT}. Empty: the whole module`],
    ["what", "what happened, in one word"],
    ["choice", `${CHOICE_OF_IT}. Empty: it is about no single one`],
    ["kind", "the kind of bot it is about. Empty: all of them"],
    ["note", "why, in words"],
    ["numbers", "the numbers it was decided by, as JSON"],
    ["who", "\"itself\", or a person who pressed a button"],
  ],
  experiment_choices: [
    ["part", "the module of the maze"],
    ["place", PLACE_OF_IT],
    ["choice", CHOICE_OF_IT],
    ["print", "a fingerprint of what it is, so that a change to it would show"],
    ["version", "the version of the maze it came with"],
    ["says", "what it is, in words"],
    ["written_by", "who wrote it"],
    ["first", "the day it was first known here, in UTC"],
    ["gone", "the day from which nobody new gets it. Empty: it is in use"],
  ],
};

// ---- asking and writing --------------------------------------------------------------------

async function made(env, work) {
  try {
    return await work(env.LABYRINTH_DB);
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
    await env.LABYRINTH_DB.batch(TABLES.map((text) => env.LABYRINTH_DB.prepare(text)));
    return work(env.LABYRINTH_DB);
  }
}
const ready = (db, [text, ...values]) => (values.length ? db.prepare(text).bind(...values) : db.prepare(text));
// The rows of one question. Values are always bound, never written into the text.
export const askTables = async (env, text, ...values) => (await made(env, (db) => ready(db, [text, ...values]).all())).results || [];
// Several changes at once, all of them or none: [[text, ...values], ...]
export const putTables = (env, list) => made(env, (db) => db.batch(list.map((one) => ready(db, one))));

// One line of the log, for putTables(). A second one with the same key is left out, so whatever is
// done again after it was stopped partway does not write its lines twice.
//   { key, at: unix seconds, part, place, what, choice, kind, note, numbers: {}, who: "itself" or an email }
export const logLine = ({ key, at, part = "", place = "", what, choice = null, kind = "", note = "", numbers = {}, who = "itself" }) => [
  "INSERT OR IGNORE INTO experiment_log (key, at, part, place, what, choice, kind, note, numbers, who) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  key, at, part, place, what, choice, kind, note, JSON.stringify(numbers), who,
];

// A plan as a line for experiment_plans, for putTables(). From these the chance of every visitor is worked
// out, so each plan needs one, and so does each change of `on` or `pins` by hand.
//   force   the plan itself, or its `was`: { research, now }
//   at      unix seconds from which it holds
//   why     "daily", "switch" or "back"
// A place that was put back stands there as choice 0 only. Research is dealt by the length of a list, so
// it is the same for research.
const onlyFirst = (list) => list.map((_, c) => (c ? 0 : 1));
export function planLine(plan, force, at, why) {
  const lists = Object.fromEntries(Object.entries(force.now).map(([key, kinds]) => [key, Object.hasOwn(plan.pins, key) ? { "*": onlyFirst(kinds["*"]) } : kinds]));
  return ["INSERT OR REPLACE INTO experiment_plans (at, version, live, research, lists, why) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", at, TRAP_VERSION, plan.on ? 1 : 0, force.research, JSON.stringify(lists), why];
}
// What a press on the page has to write, given the plan after it, for putTables(). In the minutes before a new plan
// holds, the press changes both the one before it and the new one.
//   now   milliseconds
export function pressLines(plan, now, why) {
  const at = Math.floor(now / 1000);
  return plan.was && now < plan.from ? [planLine(plan, plan.was, at, why), planLine(plan, plan, Math.ceil(plan.from / 1000), why)] : [planLine(plan, plan, at, why)];
}

// Whether a person changed something in the last few minutes, seconds since 1970. The store can give a copy that is up to a minute
// old, in which that is missing, and whoever writes the document back then would undo it. The database knows.
export const LATELY = 300;
export const pressedLately = async (env, at) => (await askTables(env, "SELECT 1 FROM experiment_log WHERE at >= ?1 AND who != 'itself' LIMIT 1", at - LATELY)).length > 0;

// ---- the document --------------------------------------------------------------------------

// The only way to write KEYS.maze: it is read anew, `change` gets a safe copy of all of it, and what
// that changed is written. So a press on the page and the hourly work do not undo each other. A read
// that fails throws, and nothing is written then.
//   change   (doc) => anything. doc.trials is the plan, or null where there is none. false: write nothing
// Returns the document as it is now.
export async function changeMaze(env, change) {
  const stored = await readDocForChange(env, KEYS.maze);
  const doc = normalizeMaze(stored);
  if ((await change(doc)) !== false) await writeDoc(env, KEYS.maze, doc);
  return doc;
}
