// The daily work of the experiments (trials.js): writing down who saw which choice and how long it
// stayed, adding that up, and making the plan that everybody is served by. It has a place in the
// hourly run (maze-day.js), and each time does the first of these that is due, and only that one,
// as all of them together would take more than one run is given:
//
//   register   names the salt and the choices there are, once for each version
//   rows       one finished day out of Analytics Engine into experiment_visitors, or a piece of a busy one
//   scores     all days added up, the verdicts, and what is to be tried next, onto the board (KEYS.trials)
//   keep       whoever was here in the last 30 days and would get something else by the next plan, a page of them each time
//   plan       from the board into KEYS.maze, so that nothing changes for those
//   week       what became of the visitors of a day in the 7 days after it
//
// The lines that Claude writes for the slots have work of their own (text-day.js), in the hours in which nothing of this is due. Here
// their visitors are written down like all others, and a new plan carries them over as they are.
//
// It begins with the 31 days before it was there, or as many as there are. Until those are written down there is
// no plan, and everything stays as it was. Each step can be stopped at any point and done again: what is
// written together is written in one go, and nothing is written twice.
import { networkOf } from "./budget.js";
import { dayName } from "./keep.js";
import { withoutKnown } from "./known.js";
import { PARTS, ROWLESS, SLOTS, WAYS, placeOf } from "./places.js";
import { grouped } from "./shell.js";
import { sha256, utf8 } from "./hmac.js";
import { ARRIVED, happened, readSole, KEYS, canQuery, datasetOf, readDoc, readDocForChange, sql as ask, withoutIgnored, writeDoc } from "./store.js";
import { askTables, changeMaze, entryOf, logLine, planLine, pressLines, pressedLately, putTables } from "./trial-tables.js";
import { TRIALS, beliefsOf, chanceOf, chancesAt, crowdOf, gainOf, groupOf, judge, keptFor, kindOf, listsFor, namer, normalizeBoard, normalizePlan, printOf, readCode, tileOf, turnsOf } from "./trials.js";
import { TRAP_VERSION } from "./version.js";
import { PORTAL_SQL, ROOMS, companiesIn, hostsSql, roomFor } from "./way.js";

const HOUR = 3600;
const DAY = 86400;
// settle: a day is left alone for its first hours, as rows can arrive late. oldest: Analytics Engine keeps
// rows for about three months. aim, most: how many grouped rows one run asks for, and at how many it takes
// the answer for cut off. rows, texts: how many lines one statement writes, and how many of those a run.
// members: how many networks of campaigns and kits are looked up in a run. today: how many answers of today
// the plan looks at. page, pages: how many visitors of the last 30 days a run looks through for the next plan, and
// how many such runs a day. front: how many days back it looks for those of the first pages. They are many and only get
// the room that is left in a run. Who comes back after that can get the other wait, which nobody notices and which does not count.
// All of it so that a run stays near 5 ms of computing (Cloudflare's free plan has 10).
export const WORK = { settle: 3 * HOUR, oldest: 89, aim: 400, most: 600, rows: 50, texts: 20, members: 500, today: 500, page: 1000, pages: 12, front: 7, week: 7 };

const num = (value) => Math.max(0, Math.round(Number(value) || 0));
const sum = (list) => list.reduce((a, b) => a + b, 0);
export const startOf = (day) => Date.parse(`${day}T00:00:00Z`) / 1000;
export const later = (day, days) => dayName(startOf(day) + days * DAY);
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const lower = (name) => `${name[0].toLowerCase()}${name.slice(1)}`;
// Who is in which campaign or kit, the newest first: [{ id, last, ips }]. The document is cleaned where it is
// written and where a page shows it (normalizeGangs), which takes too long to do here once more. An
// address in it is only looked up or hashed.
const membersOf = (list) => (Array.isArray(list) ? list : []).filter((g) => g && num(g.id) && g.members && typeof g.members === "object").map((g) => ({ id: num(g.id), last: num(g.last), ips: Object.keys(g.members) })).sort((a, b) => b.last - a.last);
const groupsIn = (doc) => ({ campaigns: membersOf(doc && doc.gangs), kits: membersOf(doc && doc.kits && doc.kits.list) });
const numbersOf = (groups) => new Map([...groups].reverse().flatMap(({ id, ips }) => ips.map((ip) => [ip, id])));
export const placeInWords = (key) => `${PARTS[placeOf(key).part].name}, ${lower(placeOf(key).name)}`;

// Notes that a step, or a slice of one, is done. marks: [[day, step, slice, slices, n, done], ...]
export const markLine = (marks, at) => [
  "INSERT OR REPLACE INTO experiment_steps (day, step, slice, slices, n, done, at) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), ?2 FROM json_each(?1)",
  JSON.stringify(marks), at,
];

// Any number of lines for the log as one statement, as the free plan has a limit of 50 of those in a run.
export const logAll = (lines) => [
  `INSERT OR IGNORE INTO experiment_log (key, at, part, place, what, choice, kind, note, numbers, who) SELECT ${Array.from({ length: 10 }, (_, i) => `json_extract(value, '$[${i}]')`).join(", ")} FROM json_each(?1)`,
  JSON.stringify(lines.map((one) => logLine(one).slice(1))),
];

// Cloudflare ends a run that computes for too long, without a word to it, and the next one would do the same again for
// ever. So each of the larger steps writes down that it begins. `work` gets how often in a row it did not come to
// its end, and does less from the second time on. A step that says what went wrong had no need of that.
export const CUT = 2;
export const NOT_NOW = "not now";
export async function trying({ env, at, marks }, step, day, slice, work) {
  const { n: cut } = marks.find((m) => m.step === `try ${step}` && m.day === day && m.slice === slice) || { n: 0 };
  const note = (n) => putTables(env, [markLine([[day, `try ${step}`, slice, 1, n, 1]], at)]);
  await note(cut + 1);
  try {
    const said = await work(cut);
    if (said === NOT_NOW) await note(cut);
    return said;
  } catch (err) {
    await note(cut).catch(() => {});
    throw err;
  }
}
// What a step that can come again for the same day writes with its last lines.
export const ended = (step, day, slice) => [day, `try ${step}`, slice, 1, 0, 1];
// Half as many after two of those runs, a quarter after four.
const fewer = (many, cut) => Math.max(50, Math.round(many / 2 ** Math.floor(cut / CUT)));

// Records of another account come a few minutes late, and say by how much (link.js).
const sql = (env, text) => ask(env, text.replaceAll(ARRIVED, happened(env)));

export async function noteTrials(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !env.LABYRINTH_DB || !canQuery(env)) return "skipped";
  const companies = companiesIn(await readDocForChange(env, KEYS.sites)).map((s) => s.host);
  if (!companies.length) return "no company";
  const at = Math.floor(now / 1000);
  const today = dayName(at);
  const last = dayName(at - WORK.settle - DAY);
  const oldest = later(today, -WORK.oldest);
  const [maze, trials, marks] = await Promise.all([
    readDocForChange(env, KEYS.maze),
    readDocForChange(env, KEYS.trials),
    // All pieces of a day that are done come as one.
    askTables(
      env,
      "SELECT s.day, s.step, min(s.slice) AS slice, max(s.slices) AS slices, sum(s.n) AS n, min(s.done) AS done FROM experiment_steps s WHERE (s.day >= ?1 OR s.step IN ('register', 'start')) AND NOT (s.step LIKE 'try %' AND s.n = 0) AND (s.step IN ('register', 'start', 'rows', 'week', 'try rows', 'try week') OR s.day >= ?2) " +
        "GROUP BY s.day, s.step, CASE WHEN s.step = 'rows' AND s.done = 1 THEN -1 ELSE s.slice END ORDER BY 1, 3",
      later(oldest, -1), last
    ),
  ]);
  const plan = normalizePlan(maze && maze.trials);
  const board = normalizeBoard(trials);
  const its = { env, now, at, today, last, companies, marks, plan, board };

  const version = `${TRAP_VERSION} ${hex(sha256(utf8(JSON.stringify(WAYS.map(({ key, choices }) => [key, choices])))).subarray(0, 8))}`;
  const start = marks.find((m) => m.step === "start");
  if (!plan || !board || !board.salt || !start || !marks.some((m) => m.step === "register" && m.day === version)) return register(its, { version, started: Boolean(start) });
  await mendPlan(its);

  const by = new Map();
  for (const m of marks) if (m.step === "rows") by.set(m.day, [...(by.get(m.day) || []), m]);
  const isDone = (day) => by.has(day) && by.get(day).every((m) => m.done);
  const first = start.day > oldest ? start.day : oldest;
  const days = [];
  for (let day = first; day <= last; day = later(day, 1)) days.push(day);
  const missing = days.find((day) => !isDone(day));
  // The day before those was not done while there were rows of it.
  const lost = first > start.day && !isDone(later(first, -1)) ? later(first, -1) : "";
  if (missing) {
    const mark = (by.get(missing) || []).find((m) => !m.done) || null;
    return trying(its, "rows", missing, mark ? mark.slice : 0, (cut) => rows(its, { day: missing, mark, lost, cut }));
  }
  if (days.length && board.day !== last) return trying(its, "scores", last, 0, (cut) => scores(its, { start: start.day, cut }));
  if (plan.asOf !== board.day && now >= plan.from) return makePlan(its);
  const looked = new Set(marks.filter((m) => m.step === "week").map((m) => m.day));
  const due = days.find((day) => later(day, WORK.week) <= last && !looked.has(day));
  return due ? trying(its, "week", due, 0, (cut) => week(its, due, cut)) : "nothing new";
}

// ---- register --------------------------------------------------------------------------------

// The salt lies in two documents, so that losing one of them loses nobody's name. It is only made where
// both were read and neither has one.
async function register({ env, at, today, companies, plan, board }, { version, started }) {
  // It begins with the first day there is anything of, as nobody has to wait for days that are empty.
  let first = today;
  if (!started) {
    const [seen] = await sql(env, `SELECT count() AS n, min(${TIME}) AS t FROM ${datasetOf(env)} WHERE ${TIME} >= ${startOf(later(today, -TRIALS.backDays))} AND ${hostsSql(companies)}${withoutIgnored(env)}`);
    if (!seen) throw new Error("the first day did not come");
    if (num(seen.n) && num(seen.t)) first = dayName(num(seen.t));
  }
  let salt = (plan && plan.salt) || (board && board.salt) || hex(crypto.getRandomValues(new Uint8Array(16)));
  if (!plan) {
    // Where only the plan was lost, an "Off" still holds, and so does what was put back.
    const [held] = await askTables(env, "SELECT live, research FROM experiment_plans ORDER BY at DESC LIMIT 1");
    const back = await askTables(env, "SELECT part, place, numbers FROM experiment_log WHERE id IN (SELECT max(id) FROM experiment_log WHERE what = 'back' AND who != 'itself' GROUP BY part, place)");
    const pins = Object.fromEntries(back.map((r) => [`${r.part}.${r.place}`, num(JSON.parse(r.numbers).until)]).filter(([, until]) => until > at));
    const doc = await changeMaze(env, (one) => {
      if (one.trials) return false;
      one.trials = normalizePlan({ salt, on: !held || held.live === 1, pins, ...(held && { research: held.research }) });
    });
    salt = doc.trials.salt;
  }
  if (!board || !board.salt) await writeDoc(env, KEYS.trials, { ...normalizeBoard(board || {}), salt });
  const choices = WAYS.flatMap(({ key, part, id, choices: list }) => list.map((one, c) => ({ key, part, id, c, one, print: printOf(part, id, c) })));
  // Choice 0 is how it was, which is no news.
  const news = choices.filter(({ c }) => c > 0).map(({ key, part, id, c, one, print }) => ({ key: `new|${key}|${c}|${print}`, at, part, place: id, what: "new", choice: c, note: `It came with version ${one.since}.`, numbers: { print, version: one.since } }));
  await putTables(env, [
    [
      "INSERT INTO experiment_choices (part, place, choice, print, version, says, written_by, first, gone) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), 'by hand', ?2, json_extract(value, '$[6]') FROM json_each(?1) WHERE true ON CONFLICT DO UPDATE SET gone = excluded.gone WHERE gone = ''",
      JSON.stringify(choices.map(({ part, id, c, one, print }) => [part, id, c, print, one.since, one.say, one.gone ? today : ""])), today,
    ],
    logAll(news),
    markLine([[version, "register", 0, 1, choices.length, 1], ...(started ? [] : [[first, "start", 0, 1, 0, 1]])], at),
  ]);
  return `${choices.length} ways to try are written down`;
}

// The line of a plan is written after the plan itself, and so is that of a press on the page. If that was stopped in
// between, or the database did not take it, it is made up here, before anybody's chance is worked out from it.
const beginOf = (plan) => Math.ceil(plan.from / 1000);
async function mendPlan({ env, plan }) {
  const { from, pressed } = plan;
  if (!from && !pressed) return;
  const there = (await askTables(env, "SELECT at FROM experiment_plans WHERE at IN (?1, ?2)", beginOf(plan), pressed ? pressed.at : 0)).map((r) => r.at);
  const lines = [];
  // Before the first daily plan nothing is written of a press (pressLines), so nothing is missing then either.
  const [before] = pressed && plan.on && !there.includes(pressed.at) ? await askTables(env, "SELECT 1 FROM experiment_plans WHERE at <= ?1 LIMIT 1", pressed.at) : [];
  if (pressed && !there.includes(pressed.at) && (before || !plan.on)) {
    const { part = "", id = "" } = placeOf(pressed.key) || {};
    // Which line it was that an owner took out, the plan does not say any more. text-day.js finds that out.
    const isText = pressed.why === "text";
    lines.push(...pressLines(plan, pressed.at * 1000, pressed.why));
    lines.push(logLine({ key: `${pressed.why}|${pressed.key}|${pressed.at}|later`, at: pressed.at, part, place: id, what: isText ? (id ? "textremoved" : "textswitch") : pressed.why, choice: id && !isText ? 0 : null, note: "Written down later, as the database gave no answer.", numbers: !id ? { on: false } : isText ? {} : { until: plan.pins[pressed.key] || 0 }, who: "an owner" }));
  }
  if (from && !there.includes(beginOf(plan)) && !(lines.length && pressed.at * 1000 < from)) lines.push(planLine(plan, plan, beginOf(plan), "daily"));
  if (lines.length) await putTables(env, lines);
}

// ---- rows ------------------------------------------------------------------------------------

const TIME = ARRIVED;
// Left before it was done. A hang-up that nobody reported is stored near the full length, and says nothing.
const LEFT = "double3 = 0 AND double2 > 0 AND double2 < double4 * 0.95";
const GROUPED = `index1 AS ip, blob2 AS decoy, ${PORTAL_SQL} AS portal, if(blob9 LIKE 'old.%', 1, 0) AS onOld, double16 AS code, blob10 AS kind, blob13 AS stack, blob16 AS version, blob5 AS asn, blob7 AS country`;
const BY = "GROUP BY ip, decoy, portal, onOld, code, kind, stack, version, asn, country";
// Both answers of an if() have to be of one type, so the plain numbers are made from the column, which holds one
// with a point. The first time it left is one number with the second in front of the milliseconds. `shown`: 1 to 4 are the files that
// hold a planted password (planted.js).
const SUMMED =
  `sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, sum(double4 * _sample_interval) AS planned, sum(if(${LEFT}, 1, 0) * _sample_interval) AS hangups, ` +
  `min(if(${LEFT}, double2, double2 * 0 + 1000000000)) AS least, min(if(${LEFT}, (double2 * 0 + ${TIME}) * 1000000 + double2, (double2 * 0 + 1000000000) * 9000000)) AS firstQuit, max(if(double3 = 1, double4, double4 * 0)) AS stayed, ` +
  `max(if(double12 >= 1 AND double12 <= 4, double12, double12 * 0)) AS shown, max(double13) AS net, max(double14) AS used, max(double7) AS flags, min(${TIME}) AS first, max(${TIME}) AS last`;

// A busy day is read in slices, by the last digit of the third number of an address, and above ten slices by those of
// the second and the third. So a network is never in two of them. IPv6 goes with the first. Each size
// divides a larger one, so one slice can be split again and the others stay as they are.
const SIZES = [1, 2, 5, 10, 20, 50, 100];
export function sliceSql(slice, slices) {
  if (slices === 1) return "";
  const own = [];
  for (let i = slice; i < Math.max(10, slices > 10 ? 100 : 10); i += slices) own.push(`index1 LIKE '%.%${slices > 10 ? Math.floor(i / 10) : ""}.%${i % 10}.%'`);
  return slice ? ` AND (${own.join(" OR ")}) AND NOT (index1 LIKE '%:%')` : ` AND (${own.join(" OR ")} OR index1 LIKE '%:%')`;
}

async function rows({ env, at, companies, plan }, { day, mark, lost, cut }) {
  const start = startOf(day);
  const [gangsDoc, known] = await Promise.all([readSole(env, KEYS.gangs), readSole(env, KEYS.known)]);
  const from = `FROM ${datasetOf(env)} WHERE ${TIME} >= ${start} AND ${TIME} < ${start + DAY} AND ${hostsSql(companies)}${withoutIgnored(env)}${withoutKnown(known)}`;
  const marks = [];
  let many = 0;
  if (!mark) {
    const [counted] = await sql(env, `SELECT count() AS n FROM (SELECT ${GROUPED}, count() AS n ${from} ${BY})`);
    // Nothing at all is not the same as none.
    if (!counted) throw new Error(`how many came on ${day} did not come`);
    many = num(counted.n);
    const size = SIZES.find((s) => many <= s * WORK.aim) || SIZES.at(-1);
    for (let slice = 1; slice < size; slice++) marks.push([day, "rows", slice, size, 0, 0]);
    mark = { slice: 0, slices: size, n: 0 };
  }
  const tooMuch = cut >= CUT;
  const got = tooMuch ? [] : await sql(env, `SELECT ${GROUPED}, ${SUMMED} ${from}${sliceSql(mark.slice, mark.slices)} ${BY} ORDER BY ip LIMIT ${WORK.most}`);
  if (many && mark.slices === 1 && !tooMuch && !got.length) throw new Error(`who came on ${day} did not come`);
  const gaps = lost ? [logLine({ key: `gap|${lost}`, at, what: "gap", note: `The visitors of ${lost} could not be written down in time.`, numbers: { day: lost } })] : [];
  const part = mark.slices > 1 ? `, piece ${mark.slice + 1} of ${mark.slices}` : "";
  marks.push(ended("rows", day, mark.slice));
  if (tooMuch || got.length >= WORK.most) {
    const size = SIZES.find((s) => s > mark.slices && s % mark.slices === 0);
    if (size) {
      for (let slice = mark.slice; slice < size; slice += mark.slices) marks.push([day, "rows", slice, size, 0, 0]);
      await putTables(env, [...gaps, markLine(marks, at)]);
      return `${day}${part}: too much for one run, so it is split`;
    }
    gaps.push(logLine({ key: `gap|${day}|${mark.slice}`, at, what: "gap", note: `${day} was too busy to write down all of its visitors.`, numbers: { day, slice: mark.slice, slices: mark.slices } }));
  }
  const plans = await askTables(env, "SELECT at, live, research, lists FROM experiment_plans WHERE at < ?2 AND at >= coalesce((SELECT max(at) FROM experiment_plans WHERE at <= ?1), 0) ORDER BY at", start, start + DAY);
  const { campaigns, kits } = groupsIn(gangsDoc);
  const lines = linesOf(got, { day, name: namer(plan.salt), plans: plans.map(readPlan), campaigns: numbersOf(campaigns), kits: numbersOf(kits) });
  // What does not fit is written the next time.
  const next = mark.n + WORK.rows * WORK.texts;
  const texts = [];
  for (let i = mark.n; i < Math.min(next, lines.length); i += WORK.rows) texts.push([PUT, JSON.stringify(lines.slice(i, Math.min(i + WORK.rows, next))), later(day, -TRIALS.keepDays)]);
  const done = next >= lines.length;
  marks.push([day, "rows", mark.slice, mark.slices, done ? lines.length : next, done ? 1 : 0]);
  await putTables(env, [...gaps, ...texts, markLine(marks, at)]);
  return `${day}${part}: ${lines.filter((line) => line[1] === "maze").length} visitors written down${done ? "" : ", not all of them yet"}`;
}
function readPlan({ at, live, research, lists }) {
  return { at, on: live === 1, research, now: JSON.parse(lists) };
}
const inForce = (plans, at) => plans.findLast((plan) => plan.at <= at) || null;

// The columns in the order of a line. `fresh` is worked out as it is written, from the days before.
const LINE = [
  "day", "part", "visitor", "version", "grp", "at", "c1", "c2", "c3", "c4", "l1", "l2", "l3", "l4", "p1", "p2", "p3", "p4", "mixed", "kind_first", "kind", "kit", "campaign", "network", "provider", "country", "addresses", "programs", "requests", "answers",
  "ms", "capped", "planned", "hangups", "quit_first", "quit_least", "stayed_most", "all_requests", "all_ms", "all_capped", "rooms", "onward", "key_used", "person",
];
const PUT =
  `INSERT OR IGNORE INTO experiment_visitors (${LINE.join(", ")}, fresh) SELECT ${LINE.map((_, i) => `json_extract(j.value, '$[${i}]')`).join(", ")}, ` +
  "NOT EXISTS (SELECT 1 FROM experiment_visitors v WHERE v.visitor = json_extract(j.value, '$[2]') AND v.part = json_extract(j.value, '$[1]') AND v.day < json_extract(j.value, '$[0]') AND v.day >= ?2) FROM json_each(?1) j";

const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const versionOf = (value) => (/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value) ? value : "");
// Whether version a came before b. One that is not known did.
function isBefore(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return !(x[i] > y[i]);
  return false;
}
// The modules of the maze that are parts here, by the kind of their answers.
const byKind = new Map(Object.entries(PARTS).filter(([part, { row }]) => row && Object.hasOwn(ROOMS, part)).flatMap(([part]) => ROOMS[part].kinds.map((kind) => [kind, part])));
const FIRST_VERSION = PARTS.sent.places[0].choices[0].since;
const NOTHING = [null, null, null, null];
const FIRST = [0, null, null, null];
// What an answer from before there were places was. Whoever saw a file, a redirect or a name that sends on saw choice 0
// of it. The modules had several ways then, which are no choices here.
function fromBefore(r) {
  const decoy = String(r.decoy);
  const [part, choices] =
    decoy === "onward" ? ["onward", FIRST] : decoy === "old" && !num(r.onOld) ? ["sent", FIRST] : ["env", "json", "settings"].includes(decoy) && num(r.shown) ? ["files", FIRST] : byKind.has(decoy) ? [byKind.get(decoy), NOTHING] : ["", NOTHING];
  return part && isBefore(versionOf(String(r.version)), PARTS[part].places[0].choices[0].since) ? { part, group: 0, choices } : null;
}

const tally = (group, first) => ({ group, first, n: 0, ms: 0, planned: 0, hangups: 0, least: 1e9, quit: 9e15, stayed: 0, ips: new Set(), stacks: new Set(), kinds: new Map(), choices: [null, null, null, null], since: [0, 0, 0, 0], last: [null, null, null, null], until: [0, 0, 0, 0], mixed: 0, answers: 0 });
function add(t, r, choices) {
  t.n += r.n;
  t.ms += r.ms;
  t.planned += num(r.planned);
  t.hangups += num(r.hangups);
  t.least = Math.min(t.least, num(r.least));
  t.quit = Math.min(t.quit, num(r.firstQuit));
  t.stayed = Math.max(t.stayed, num(r.stayed));
  t.ips.add(r.ip);
  t.stacks.add(r.stack);
  t.kinds.set(r.bot, (t.kinds.get(r.bot) || 0) + r.n);
  let shows = false;
  for (let i = 0; i < 4; i++) {
    if (choices[i] === null) continue;
    shows = true;
    if (t.choices[i] === null) [t.choices[i], t.since[i]] = [choices[i], r.first];
    else if (t.choices[i] !== choices[i]) t.mixed = 1;
    if (r.last >= t.until[i]) [t.last[i], t.until[i]] = [choices[i], r.last];
  }
  if (shows) t.answers += r.n;
}
const most = (kinds) => (kinds.size === 1 ? kinds.keys().next().value : [...kinds].reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a))[0]);
const capped = (ms) => Math.min(TRIALS.capMs, ms);
const byName = (a, b) => (a[0] < b[0] ? -1 : 1);

// The lines for experiment_visitors from the grouped rows of a day: one for each visitor and part, and one with the
// part "maze" for all it did.
//   name        namer() of the salt
//   plans       the plans of that day and the one before it, the oldest first
//   campaigns, kits   Map of address to number
export function linesOf(got, { day, name, plans, campaigns, kits }) {
  const all = [];
  for (const r of got) {
    r.ip = String(r.ip);
    if (!ADDRESS.test(r.ip)) continue;
    // Neighbours come one after the other here, so the name of a network is worked out once.
    r.visitor = name(r.ip);
    for (const what of ["code", "first", "last", "n", "ms"]) r[what] = num(r[what]);
    r.bot = kindOf(r.kind);
    all.push(r);
  }
  // In the order of their first request, and always in the same one.
  all.sort((a, b) => a.first - b.first || a.code - b.code || (`${a.ip} ${a.decoy} ${a.kind} ${a.stack}` < `${b.ip} ${b.decoy} ${b.kind} ${b.stack}` ? -1 : 1));
  const people = new Map();
  for (const r of all) {
    const seen = r.code < 4 ? fromBefore(r) : readCode(Math.floor(r.code / 4));
    // The first page of a name, in a row of its own or next to the line that it showed as well.
    const first = seen && (seen.part === "front" ? seen : seen.first);
    const room = roomFor(r.decoy, r.portal);
    // A redirect is no module, and the company's own pages are no step into the maze. The front page of the API is one of those, although
    // a line is tried on it. The first page of a name belongs to the module that the name is for.
    const module = seen && seen.part !== "api" && seen.part !== "front" ? (seen.part === "sent" || seen.part === "onward" ? "" : seen.part) : room === "website" ? "" : room;
    let v = people.get(r.visitor);
    if (!v) people.set(r.visitor, (v = { whole: tally(0, r), parts: new Map(), modules: new Map(), further: new Map(), both: 0, net: 0, used: 0, person: 0, campaign: 0, kit: 0 }));
    add(v.whole, r, NOTHING);
    v.net = Math.max(v.net, num(r.net));
    v.used = Math.max(v.used, num(r.used) ? 1 : 0);
    v.person = Math.max(v.person, num(r.flags) >= 8 ? 1 : 0);
    v.campaign ||= campaigns.get(r.ip) || 0;
    v.kit ||= kits.get(r.ip) || 0;
    if (module) v.modules.set(module, Math.max(v.modules.get(module) || 0, r.last));
    // Without the first pages, as whoever only opens one twice did not go on from it.
    if (module && !first) v.further.set(module, Math.max(v.further.get(module) || 0, r.last));
    if (!seen) continue;
    v.whole.group ||= seen.group;
    if (seen.first) v.both += r.n;
    for (const one of seen.first ? [seen, seen.first] : [seen]) {
      let t = v.parts.get(one.part);
      if (!t) v.parts.set(one.part, (t = tally(one.group, r)));
      add(t, r, one.choices);
    }
  }
  const lines = [];
  for (const [visitor, v] of [...people].sort(byName)) {
    const { whole } = v;
    const force = inForce(plans, whole.first.first);
    // Whoever met nothing that is tried belongs to its group all the same, or the groups could not be compared.
    // An older version of the maze that still ran that day had no groups.
    if (!whole.group && force && force.on && !isBefore(versionOf(String(whole.first.version)), FIRST_VERSION)) whole.group = groupOf(whole.first.ip, force.research);
    for (const t of v.parts.values()) {
      whole.answers += t.answers;
      whole.mixed ||= t.mixed;
    }
    // One answer that belongs to two parts is one answer.
    whole.answers -= v.both;
    for (const [part, t] of [["maze", whole], ...[...v.parts].sort(byName)]) {
      const { first } = t;
      const under = inForce(plans, first.first);
      // A way is kept from the first request on. A line is dealt anew each time, so it is the plan of the moment it was seen that counts.
      const chances = t.choices.map((c, i) => {
        const place = PARTS[part] && PARTS[part].places[i] ? placeOf(`${part}.${PARTS[part].places[i].id}`) : null;
        const force = place && place.slot ? inForce(plans, t.since[i]) : under;
        return c === null || !t.group ? null : t.group === 1 ? 1 : force && place ? chanceOf(force, place.key, first.kind, c, t.group) : null;
      });
      const onward = part === "maze" ? v.modules.size > 1 : [...(part === "front" ? v.further : v.modules)].some(([module, until]) => module !== part && until > first.first);
      lines.push([
        day, part, visitor, versionOf(String(first.version)), t.group, first.first, ...t.choices, ...t.last, ...chances, t.mixed, first.bot, most(t.kinds), v.kit, v.campaign, v.net, num(first.asn), /^[A-Z0-9]{2}$/.test(first.country) ? first.country : "", t.ips.size, t.stacks.size,
        t.n, t.answers, t.ms, capped(t.ms), t.planned, t.hangups, t.quit < 9e15 ? t.quit % 1e6 : null, t.least < 1e9 ? t.least : null, t.stayed || null, whole.n, whole.ms, capped(whole.ms), v.modules.size, onward ? 1 : 0, v.used, v.person,
      ]);
    }
  }
  return lines;
}

// ---- scores ----------------------------------------------------------------------------------

const FOUR = "(SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4) n";
const nth = (name) => `CASE n.n WHEN 1 THEN ${name}1 WHEN 2 THEN ${name}2 WHEN 3 THEN ${name}3 ELSE ${name}4 END`;
// The sums of all days from ?1 to ?2. ?3 { "old": ["wait", ...] }, ?4 { "old.1": state }
const DAYS =
  "INSERT OR REPLACE INTO experiment_days (day, part, place, choice, grp, kind, visitors, networks, firsts, mixed, requests, answers, ms, capped, capped_sq, whole, whole_sq, capped_n, log_sum, log_sq, hangups, onward, chance, state) " +
  `SELECT v.day, v.part, coalesce(json_extract(?3, '$."' || v.part || '"[' || (n.n - 1) || ']'), ''), coalesce(${nth("c")}, 0), grp, kind_first, count(DISTINCT CASE WHEN campaign > 0 THEN 'c' || campaign ELSE visitor END), count(*), sum(fresh), sum(mixed), sum(requests), sum(answers), ` +
  `sum(ms), sum(capped), sum(1.0 * capped * capped), sum(all_capped), sum(1.0 * all_capped * all_capped), sum(all_capped >= ${TRIALS.capMs}), sum(ln(1 + all_ms / 1000.0)), sum(ln(1 + all_ms / 1000.0) * ln(1 + all_ms / 1000.0)), sum(hangups), sum(onward), avg(${nth("p")}), ` +
  `coalesce(json_extract(?4, '$."' || v.part || '.' || n.n || '"'), '') FROM experiment_visitors v JOIN ${FOUR} WHERE v.day BETWEEN ?1 AND ?2 AND (${nth("c")} IS NOT NULL OR (v.part = 'maze' AND n.n = 1)) GROUP BY 1, 2, 3, 4, 5, 6`;

// Everybody on their first day with a part, a campaign once for each choice, weighed by 1 / their chance. ?1 the
// newest day, ?2 the oldest, ?3 { "old.1": the first day that counts for the verdict }. f forgets: half after 14 days. g does not.
// The slots are left out, as nothing of theirs is decided here.
const WEIGHED =
  `WITH seen AS (SELECT v.part, n.n AS pos, v.day, v.grp, v.kind_first AS kind, v.visitor, v.campaign, v.all_capped AS x, v.onward AS z, ${nth("c")} AS choice, ${nth("p")} AS p FROM experiment_visitors v JOIN ${FOUR} WHERE v.day BETWEEN ?2 AND ?1 AND v.part != 'maze' AND v.fresh = 1 AND v.grp IN (2, 3) AND v.part || n.n NOT IN (${SLOTS.map((slot) => `'${slot.part}${slot.at + 1}'`).join(", ")})), ` +
  "whole AS (SELECT *, min(day) OVER (PARTITION BY part, pos, campaign) AS began FROM seen WHERE choice IS NOT NULL AND p > 0), " +
  // Of a campaign only its first day, and there it has the chance that at least one of its members got the choice.
  "sized AS (SELECT *, count(*) OVER (PARTITION BY part, pos, campaign) AS members FROM whole WHERE campaign = 0 OR day = began), " +
  "one AS (SELECT part, pos, choice, day, min(kind) AS kind, avg(x) AS x, avg(CASE WHEN grp = 2 THEN x END) AS rx, avg(z) AS z, CASE WHEN campaign = 0 THEN avg(p) ELSE 1 - pow(1 - min(avg(p), 0.999999), max(members)) END AS p, sum(grp = 2) AS nets FROM sized GROUP BY part, pos, choice, day, campaign, CASE WHEN campaign = 0 THEN visitor END), " +
  `w AS (SELECT o.*, pow(0.5, (julianday(?1) - julianday(day)) / ${TRIALS.half}) / p AS f, CASE WHEN day >= coalesce(json_extract(?3, '$."' || part || '.' || pos || '"'), '9999') THEN 1 / p ELSE 0 END AS g FROM one o) `;
const FORGETTING = "count(*) AS n, sum(f) AS f1, sum(f * f) AS f2, sum(f * x) AS fx, sum(f * x * x) AS fxx";
export const SCORES =
  `${WEIGHED}SELECT part, pos, choice, ${FORGETTING}, sum(g > 0) AS gn, sum(g) AS g1, sum(g * g) AS g2, sum(g * x) AS gx, sum(g * x * x) AS gxx, sum(g * z) AS gz, ` +
  "sum(g > 0 AND rx IS NOT NULL) AS rn, coalesce(sum(CASE WHEN g > 0 THEN rx END), 0) AS r1, coalesce(sum(CASE WHEN g > 0 THEN rx * rx END), 0) AS r2, sum(CASE WHEN g > 0 THEN nets ELSE 0 END) AS nets FROM w GROUP BY part, pos, choice";
const KINDS = `${WEIGHED}SELECT part, pos, kind, choice, ${FORGETTING} FROM w GROUP BY part, pos, kind, choice HAVING count(*) >= ${TRIALS.least} ORDER BY n DESC LIMIT 600`;
// Who was new at each part, on the day ?1 and in the 14 days before it.
const CROWD = "SELECT part, kind_first AS kind, kit, day = ?1 AS now, count(*) AS n FROM experiment_visitors WHERE day BETWEEN ?2 AND ?1 AND part != 'maze' AND fresh = 1 GROUP BY 1, 2, 3, 4 ORDER BY n DESC LIMIT 2000";
// What each choice did, and since when a place has days of its own. ?3: the first of the last 14 days.
const EACH = "SELECT part, place, choice, min(day) AS first, sum(CASE WHEN day >= ?3 THEN firsts ELSE 0 END) AS new, sum(CASE WHEN grp > 1 THEN ms ELSE 0 END) AS ms, sum(CASE WHEN grp > 1 THEN requests ELSE 0 END) AS requests, sum(CASE WHEN grp > 1 THEN onward ELSE 0 END) AS onward, sum(CASE WHEN grp > 1 THEN networks ELSE 0 END) AS networks FROM experiment_days WHERE day BETWEEN ?2 AND ?1 AND part != 'maze' GROUP BY part, place, choice";
const TILE =
  "SELECT grp, count(*) AS n, sum(x) AS x, sum(x * x) AS xx FROM (SELECT grp, avg(all_capped) AS x FROM experiment_visitors WHERE part = 'maze' AND fresh = 1 AND grp > 0 AND day BETWEEN ?2 AND ?1 GROUP BY grp, CASE WHEN campaign > 0 THEN 'c' || campaign ELSE visitor || day END) GROUP BY grp";
// The shares that were last told of. A place that started again begins with even ones.
const TOLD = "SELECT part, place, what, numbers FROM experiment_log WHERE id IN (SELECT max(id) FROM experiment_log WHERE what IN ('share', 'started') AND substr(key, 1, 10) != ?1 GROUP BY part, place)";

const RECENT = 14;
// A place goes by its own visitors once it has so many days of them. Before that the part's tell more.
const OWN_DAYS = 7;
const ZERO = { n: 0, f1: 0, f2: 0, fx: 0, fxx: 0, gn: 0, g1: 0, g2: 0, gx: 0, gxx: 0, gz: 0, rn: 0, r1: 0, r2: 0, nets: 0 };
const posOf = (place) => `${place.part}.${place.at + 1}`;
const isHeld = (plan, key) => !plan.on || Object.hasOwn(plan.pins, key);
const percent = (share) => Math.round(share * 100);

// The first day that counts for the verdict: when the place started, or for a winner the day after its verdict.
const countsFrom = (entry) => (entry.state === "won" && entry.wonDay ? later(entry.wonDay, 1) : entry.since);

async function scores({ env, now, at, last, plan, board }, { start, cut }) {
  const from = later(last, -TRIALS.windowDays);
  const recent = later(last, 1 - RECENT);
  const had = board.places;
  const named = Object.fromEntries(Object.entries(PARTS).map(([part, { places }]) => [part, places.map(({ id }) => id)]));
  const began = Object.fromEntries(WAYS.filter(({ key }) => had[key] && countsFrom(had[key])).map((place) => [posOf(place), countsFrom(had[place.key])]));
  const states = Object.fromEntries(WAYS.filter(({ key }) => had[key]).map((place) => [posOf(place), had[place.key].state]));
  const passed = board.day && board.day < last ? Math.round((startOf(last) - startOf(board.day)) / DAY) : 1;
  await putTables(env, [[DAYS, board.sums && board.sums <= last ? later(board.sums, 1) : start, last, JSON.stringify(named), JSON.stringify(states)]]);
  const [all, kinds, crowd, each, groups, told, versions] = await Promise.all([
    askTables(env, SCORES, last, from, JSON.stringify(began)),
    // The longest of the answers, and the one that can be missing for a day.
    cut >= CUT ? [] : askTables(env, KINDS, last, from, "{}"),
    askTables(env, CROWD, last, later(last, -RECENT)),
    askTables(env, EACH, last, from, recent),
    askTables(env, TILE, last, later(last, -29)),
    askTables(env, TOLD, last),
    askTables(env, "SELECT DISTINCT part, version FROM experiment_visitors WHERE day = ?1 AND part != 'maze'", last),
  ]);

  const crowds = crowdOf(crowd.filter((r) => r.now), crowd.filter((r) => !r.now));
  const next = later(dayName(Math.ceil((now + HOUR * 1000 + TRIALS.settleMs) / 1000)), 1);
  const places = { ...had };
  const lines = [];
  // A line about a place: the day, what and where it is about make it the only one of its kind.
  const tell = ({ part, id = "", what, choice = null, kind = "", note, numbers = {} }) => lines.push({ key: `${last}|${what}|${part}.${id}|${choice ?? ""}|${kind}`, at, part, place: id, what, choice, kind, note, numbers });
  const newAt = Object.fromEntries(WAYS.map((place) => [place.key, perDayOf(place, { before: Object.hasOwn(had, place.key) ? had[place.key] : null, crowd, did: each.filter((r) => r.part === place.part && r.place === place.id), last, start })]));
  const turns = turnsOf(had, Object.fromEntries(Object.entries(newAt).map(([key, { perDay }]) => [key, perDay])), last);
  for (const place of WAYS) {
    const { key, part, id } = place;
    const mine = (r) => r.part === part && r.pos === place.at + 1;
    const before = Object.hasOwn(had, key) ? had[key] : null;
    const held = isHeld(plan, key);
    const count = countOf(place, before, versions.filter((r) => r.part === part).map((r) => r.version));
    const byChoice = (list) => Array.from({ length: count }, (_, c) => list.find((r) => r.choice === c) || ZERO);
    const sums = byChoice(all.filter(mine));
    const did = byChoice(each.filter((r) => r.part === part && r.place === id));
    const { perDay, least } = newAt[key];
    const { entry, events } = judge(before, { place: key, day: last, next, count, sums, perDay, passed, others: places, pinned: held, turn: turns.has(key) });
    const running = entry.state === "running";
    // The kinds with the most visitors first, as there is only room for so many.
    const kindsOf = running && place.row ? [...new Set(kinds.filter(mine).map((r) => r.kind))] : [];
    const beliefs = kindsOf.length ? beliefsOf(sums) : null;
    entry.next = listsFor(key, entry, {
      count,
      chances: running ? chancesAt(key, entry.dropped, sums) : null,
      kinds: Object.fromEntries(kindsOf.map((kind) => [kind, chancesAt(key, entry.dropped, byChoice(kinds.filter((r) => mine(r) && r.kind === kind)), beliefs)])),
      crowds: running ? crowds.filter((one) => one.part === part).map((one) => one.kind) : [],
    });
    entry.gain = entry.state === "won" && before && before.state === "won" ? gainOf(sums, entry.lead) : null;
    entry.cv = cvOf(sums);
    // Since a winner is known only research visitors after it count for the verdict, and those of all the time say more.
    const [n, one, time] = entry.state === "won" ? ["n", "f1", "fx"] : ["gn", "g1", "gx"];
    entry.visitors = sum(sums.map((s) => s[n]));
    entry.choices = sums.map((s, c) => ({
      n: s[n], whole: s[one] ? Math.round(s[time] / s[one]) : 0, each: did[c].requests ? Math.round(did[c].ms / did[c].requests) : 0, onward: did[c].networks ? did[c].onward / did[c].networks : 0, share: entry.next ? entry.next["*"][c] : c ? 0 : 1,
    }));
    places[key] = entry;

    for (const event of events) tell({ part, id, what: event.what, choice: event.choice, note: whyOf(event, entry, least), numbers: event.numbers });
    if (running && !held && !events.length) {
      const line = told.find((r) => r.part === part && r.place === id);
      const shares = entry.next["*"];
      const was = line && line.what === "share" ? String(JSON.parse(line.numbers).to).split(", ").map(Number) : shares.map(() => 1 / count);
      const moved = shares.map((share, c) => share - (was[c] || 0));
      if (moved.some((by) => Math.abs(by) > 0.1)) {
        const choice = moved.indexOf(Math.max(...moved));
        tell({ part, id, what: "share", choice, note: `Its visitors stayed longer so far. From ${percent(was[choice] || 0)} to ${percent(shares[choice])} in 100.`, numbers: { from: was.join(", "), to: shares.join(", ") } });
      }
    }
  }
  for (const { part, kind, kit, n, share, was } of crowds) {
    if (!WAYS.some((place) => place.part === part && places[place.key].state === "running" && !isHeld(plan, place.key))) continue;
    tell({ part, what: "crowd", kind, note: `${kind} was ${percent(share)} of 100 new visitors, and ${percent(was)} of 100 before. For one day it gets a more even mix.`, numbers: { kit, visitors: n, share, was } });
  }
  if (lines.length) await putTables(env, [logAll(lines)]);

  const list = WAYS.map(({ key }) => places[key]);
  const tiles = {
    ...tileOf(groups), running: WAYS.filter(({ key }) => places[key].state === "running" && !isHeld(plan, key)).length, won: list.filter((entry) => entry.state === "won" && entry.wonDay > later(last, -30)).length,
    dropped: sum(list.map((entry) => entry.dropped.length)), visitors: sum(groups.map((r) => r.n)),
  };
  await writeDoc(env, KEYS.trials, normalizeBoard({ v: 1, salt: plan.salt, at, day: last, sums: last, places, tiles }));
  return `added up to ${last}: ${tiles.running} running, ${tiles.won} won${lines.length ? `, ${lines.length} news` : ""}`;
}

// How many choices of a place are in use. One that came with a release only counts once all of the last day's answers
// of that part come from a version that has it, or an older copy would be taken for somebody who did not get it.
function countOf(place, before, versions) {
  const all = place.choices.length;
  if (!before || before.low.length < 2 || before.low.length >= all) return all;
  // Nobody was there that day to say what runs.
  if (!versions.length) return before.low.length;
  const fresh = place.choices.findIndex(({ since }, c) => c >= before.low.length && versions.some((version) => isBefore(version, since)));
  return fresh < 0 ? all : fresh;
}
// New visitors a day over the last 14 days: { perDay, least }. `least` says that there were more, as they were counted over more days
// than there have been.
function perDayOf(place, { before, crowd, did, last, start }) {
  const days = (first, most) => Math.min(most, Math.round((startOf(last) - startOf(first)) / DAY) + 1);
  const each = (list, over, least = false) => ({ perDay: Math.round((10 * sum(list)) / over) / 10, least });
  const own = did.map((r) => r.first).filter(Boolean).sort()[0];
  if (own && days(own, RECENT) >= OWN_DAYS) return each(did.map((r) => r.new || 0), days(own, RECENT));
  // One that has run for as long and that nobody saw: the module has visitors, but they do not come to this.
  if (!own && before && before.state === "running" && before.since <= last && days(before.since, RECENT) >= OWN_DAYS) return { perDay: 0, least: false };
  // Those were asked for with one day more. A part without a row that came with a later version is not held to the days before it was
  // there, though to three at least, as one busy day says little.
  const all = days(start, RECENT + 1);
  const there = !place.row && own && own > start ? days(own, RECENT + 1) : all;
  const over = Math.min(all, Math.max(3, there));
  return each(crowd.filter((r) => r.part === place.part).map((r) => r.n), over, over > there);
}
// How uneven the times are: their spread, as a part of the mean.
function cvOf(sums) {
  const [n, one, x, xx] = ["n", "f1", "fx", "fxx"].map((name) => sum(sums.map((s) => s[name])));
  return n >= 100 && x > 0 ? Math.round(100 * Math.sqrt(Math.max(0, (xx * one) / (x * x) - 1))) / 100 : null;
}

const goneOn = ({ was, now }) => `${percent(now)} of 100 went on into the maze with the new way, and ${percent(was)} of 100 without it`;
// Why something happened, for the owner. least: the visitors a day are at least that many
export function whyOf({ what, numbers = {} }, entry, least = false) {
  const sure = `${Math.floor(1000 * (numbers.sure || 0)) / 10}%`;
  const visitors = `${grouped(num(numbers.visitors))} visitors`;
  return {
    started: `${least ? "At least" : "About"} ${least ? Math.floor(entry.perDay) : Math.round(entry.perDay)} new visitors a day come here, which is enough to learn from.`,
    won: `It holds bots longest with ${sure} certainty, after ${visitors}.${numbers.was === undefined ? "" : ` ${goneOn(numbers)}, so it does not seem to drive them off.`}`,
    confirmed: `Still the best with ${sure} certainty, among ${visitors} of the research group who came after it won.`,
    unconfirmed: `Another way was ahead among ${visitors} of the research group who came after it won. So it is tried again.`,
    open: "Another way was ahead at two looks in a row. So it is tried again.",
    dropped: "Almost surely not the best, at two looks in a row. Only the research group still gets it.",
    ended: numbers.ending === "fewer" ? `${goneOn(numbers)}. That is fewer with ${sure} certainty, after ${visitors}. So it stays as it was.` : numbers.ending === "same" ? `After ${TRIALS.endDays} days all ways hold bots about equally long. So it stays as it was.` : `After ${TRIALS.endDays} days nobody can tell which way is better. So it stays as it was.`,
    taken: `Too few visitors come here to learn from. It won at another place: ${placeOf(numbers.from) ? placeInWords(numbers.from) : "one like it"}.`,
    paused: `${TRIALS.atOnce} places are tried at a time, and more visitors come to others. ${grouped(num(numbers.visitors))} visitors were counted here, and they stay counted.`,
    resumed: `There is room for it again. It goes on with the ${visitors} it had.`,
    uneven: "The research group did not get the ways evenly. That points to a fault, so nothing is decided here for now.",
  }[what] || "";
}

// ---- plan ------------------------------------------------------------------------------------

// What the visitors of the parts in ROWLESS saw has to be named in the plan where it would change.
const placeIn = (part) => `${part}.${PARTS[part].places[0].id}`;
const listed = (names) => names.map((one) => `'${one}'`).join(", ");
const HERE = `FROM experiment_visitors WHERE day >= ?1 AND part IN (${listed(ROWLESS)}) AND l1 IS NOT NULL`;
// How many there are to look through. Those of the first pages do not count here: each run more makes the plan an hour later for
// everybody, and is one more write.
const MANY = `SELECT count(*) AS n FROM (SELECT DISTINCT part, visitor ${HERE} AND part != 'front')`;
// Everybody of those days with a name from ?3 to ?4, and what it saw last. By the days, as only those can be left out quickly. The first
// pages come last, so that the many visitors there take no room from the others.
const KEPT = `SELECT * FROM (SELECT part, visitor, grp, l1 AS choice, at, max(day) AS last ${HERE} AND (part != 'front' OR day >= ?2) AND +visitor >= ?3 AND +visitor < ?4 GROUP BY part, visitor) WHERE grp != 1 ORDER BY part = 'front', last DESC, at DESC LIMIT ?5`;
const SIZES_OF = "SELECT at, live, research, '{}' AS lists FROM experiment_plans WHERE at >= coalesce((SELECT max(at) FROM experiment_plans WHERE at <= ?1), 0) ORDER BY at";
const pageEdge = (page, pages) => (page === pages ? "g" : Math.ceil((4096 * page) / pages).toString(16).padStart(3, "0"));

// Takes over what the scores of the day said, in several runs. First it looks through everybody of the last 30 days, a page
// of them each time, by the first digits of their names. Whoever would get something else by the new plan is
// named in the one that holds now: there it changes nothing, as it is what they have. In the last run come those
// of today, and the new lists.
async function makePlan(its) {
  const { env, now, at, today, marks, plan, board } = its;
  // A paused place is in no plan.
  const isPaused = (key) => Object.hasOwn(board.places, key) && board.places[key].state === "paused";
  const lists = Object.fromEntries(WAYS.map(({ key }) => [key, (Object.hasOwn(board.places, key) && board.places[key].next) || plan.now[key]]).filter(([key]) => !isPaused(key)).filter(([, one]) => one));
  const { on, research } = plan.want;
  const over = Object.keys(plan.pins).filter((key) => plan.pins[key] <= at);
  // What everybody got until now. After an "Off", and at the very first, that is choice 0.
  const was = { research: plan.research, now: plan.on ? { ...plan.now } : {} };
  for (const key of over) if (Object.hasOwn(was.now, key)) was.now[key] = { "*": was.now[key]["*"].map((_, c) => (c ? 0 : 1)) };
  const next = { ...plan, asOf: board.day, now: lists, research, on, ...(on ? { was, from: now + TRIALS.settleMs } : { was: null }), kept: {} };
  if (on) {
    // What is pressed in between can make it another plan, and then it begins anew.
    const print = hex(sha256(utf8(JSON.stringify([research, was.research, ROWLESS.map((part) => [lists[placeIn(part)] || null, was.now[placeIn(part)] || null])]))).subarray(0, 4));
    const mine = marks.filter((m) => m.step === `keep ${print}` && m.day === board.day);
    const [oldest, front] = [TRIALS.keepDays, WORK.front].map((days) => later(today, -days));
    const pages = mine.length ? mine[0].slices : Math.min(WORK.pages, Math.max(1, Math.ceil((await askTables(env, MANY, oldest))[0].n / WORK.page)));
    const page = Array.from({ length: pages }, (_, i) => i).find((i) => !mine.some((m) => m.slice === i));
    if (page !== undefined) return trying(its, "keep", board.day, page, (cut) => keep(its, next, { step: `keep ${print}`, oldest, front, page, pages, cut }));
  }
  return trying(its, "plan", board.day, 0, (cut) => take(its, next, { over, cut }));
}

// What the slots have in a plan. One that is not there yet begins without a line, also while the lines are off: so its visitors are counted
// from the first day on, and it is known by then which slots are busy.
const slotsIn = (now) => Object.fromEntries(SLOTS.filter(({ key }) => Object.hasOwn(now, key)).map(({ key }) => [key, now[key]]));
const NO_LINES = Object.fromEntries(SLOTS.map((slot) => [slot.key, entryOf(slot, {}, 0)]));

const GONE = "nothing new, as the plan is not there any more";
// More than the plan has room for. Once a month is enough to know.
const cutLine = ({ at, today }, part) => logLine({ key: `cut|${today.slice(0, 7)}|${part}`, at, part, what: "cut", note: `More visitors came here in ${part === "front" ? WORK.front : TRIALS.keepDays} days than can be remembered. Some who come back may see another way.` });

async function keep(its, next, { step, oldest, front, page, pages, cut }) {
  const { env, at, plan, board } = its;
  const [low, high] = [page, page + 1].map((i) => pageEdge(i, pages));
  // Names are spread evenly, but not to the last one.
  const [most, room] = [fewer(WORK.page * 1.2, cut), pages > 1 ? Math.ceil((1.2 * TRIALS.kept) / pages) : TRIALS.kept];
  const [here, plans] = await Promise.all([askTables(env, KEPT, oldest, front, low, high, most), askTables(env, SIZES_OF, startOf(oldest))]);
  const sizes = plans.map(readPlan);
  const found = keptFor(next, here.map((r) => ({ part: r.part, visitor: r.visitor, group: r.grp, choice: r.choice, research: (inForce(sizes, r.at) || { research: null }).research })), room);
  const last = here.length >= most ? here.at(-1).part : "";
  const full = ROWLESS.filter((part) => (last && (part === "front" || last !== "front")) || Object.keys(found[part]).length >= room);
  if (await pressedLately(env, at)) return NOT_NOW;
  let taken = false;
  await changeMaze(env, ({ trials }) => {
    if (!trials || trials.salt !== plan.salt) return false;
    taken = true;
    for (const part of ROWLESS) trials.kept[part] = { ...found[part], ...Object.fromEntries(Object.entries(trials.kept[part]).filter(([visitor]) => visitor < low || visitor >= high)) };
  });
  if (!taken) return GONE;
  await putTables(env, [markLine([[board.day, step, page, pages, here.length, 1], ended("keep", board.day, page)], at), ...full.map((part) => cutLine(its, part))]);
  return `getting ready for the plan from ${board.day}, piece ${page + 1} of ${pages}`;
}

async function take(its, next, { over, cut }) {
  const { env, at, plan, board } = its;
  const why = next.on !== plan.on || next.research !== plan.research ? "switch" : over.length ? "back" : "daily";
  const lines = [];
  if (next.on) {
    const { recent, full } = await seenToday(its, fewer(WORK.today, cut));
    const found = keptFor(next, recent);
    const again = new Set(recent.map(({ part, visitor }) => `${part}|${visitor}`));
    for (const part of ROWLESS) {
      const all = [...Object.entries(found[part]), ...Object.entries(plan.kept[part]).filter(([visitor]) => !again.has(`${part}|${visitor}`))];
      if (full.includes(part) || all.length > TRIALS.kept) lines.push(cutLine(its, part));
      next.kept[part] = Object.fromEntries(all.slice(0, TRIALS.kept));
    }
  }
  if (await pressedLately(env, at)) return NOT_NOW;
  // First, as nobody would write it after a plan that is already there.
  if (over.length) lines.push(logAll(over.map((key) => ({ key: `${board.day}|back|${key}|over`, at, part: placeOf(key).part, place: placeOf(key).id, what: "back", note: "The time for that is over. It is tried again.", numbers: { until: plan.pins[key] } }))));
  if (lines.length) await putTables(env, lines);
  // Whatever was pressed in the meantime is in the copy that is read now, and it counts.
  let taken = false;
  const doc = await changeMaze(env, (one) => {
    const { trials } = one;
    if (!trials || trials.salt !== plan.salt) return false;
    taken = true;
    const pins = Object.fromEntries(Object.entries(trials.pins).filter(([key, until]) => !(over.includes(key) && until === plan.pins[key])));
    // So do the lines and their switch, which are not for this work to decide.
    const slots = slotsIn(trials.now);
    const was = next.was && plan.on ? { ...next.was, now: { ...next.was.now, ...slots } } : next.was;
    one.trials = { ...next, now: { ...next.now, ...NO_LINES, ...slots }, was, texts: trials.texts, on: next.on && trials.want.on && (trials.on || !plan.on), pins, want: trials.want, pressed: trials.pressed };
  });
  if (!taken) return GONE;
  if (next.was) await putTables(env, [planLine(doc.trials, doc.trials, beginOf(next), why)]);
  if (!doc.trials.on) return `the lists of ${board.day} are kept for later, as everybody gets it as it was`;
  return `new plan from ${board.day}: ${sum(Object.values(doc.trials.kept).map((one) => Object.keys(one).length))} visitors keep what they had`;
}

// Who saw which choice last since the days that are written down, the newest first. Answers that belong to a part with a row
// are not asked for, and neither are those that only show a line, which nobody keeps. Only the first place of a part is kept, so an answer that did not show it
// is left out as well: floor(double16 / 512) % 256 is 0 then (codeOf in trials.js). A part with nothing but a line has the first page of a name in
// its fourth place, and else nothing that is kept. The first pages are asked for by themselves and get what room is left, as many more
// come to them than to all others, and those lose more when they get something else. All remainders are written with a minus here, as nothing else asks
// Analytics Engine for one, and nobody knows whether it takes one.
const PART_NO = "floor(double16 / 16) - floor(double16 / 512) * 32";
const ONLY_LINES = Object.values(PARTS).filter(({ places }) => places.every(({ slot }) => slot)).map(({ no }) => `${PART_NO} = ${no}`).join(" OR ");
const IS_FRONT = `${PART_NO} = ${PARTS.front.no}`;
const KEEPS = `floor(double16 / 512) - floor(double16 / 131072) * 256 > 0 AND NOT (${ONLY_LINES} OR ${IS_FRONT})`;
const FRONTS = `(${IS_FRONT} OR (${ONLY_LINES}) AND floor(double16 / ${512 * 256 ** 3}) > 0)`;
async function seenToday({ env, companies, plan, board }, most) {
  const modules = listed([...byKind.keys()].filter((kind) => kind !== "old"));
  const since = startOf(later(board.day, 1));
  const ask = (which, limit) => sql(env, `SELECT index1 AS ip, double16 AS code, max(${TIME}) AS last FROM ${datasetOf(env)} WHERE ${TIME} >= ${since} AND double16 >= 4 AND ${which} AND ${hostsSql(companies)}${withoutIgnored(env)} AND NOT (blob2 IN (${modules})) AND NOT (blob9 LIKE 'old.%') GROUP BY ip, code ORDER BY last DESC LIMIT ${limit}`);
  const [others, plans] = await Promise.all([ask(KEEPS, most), askTables(env, SIZES_OF, since)]);
  const room = most - others.length;
  const fronts = room > 0 ? await ask(FRONTS, room) : [];
  const sizes = plans.map(readPlan);
  const name = namer(plan.salt);
  const recent = [];
  for (const r of [...others, ...fronts]) {
    const read = readCode(Math.floor(num(r.code) / 4));
    const code = read && (read.first || read);
    if (code && ROWLESS.includes(code.part) && code.choices[0] !== null && ADDRESS.test(String(r.ip))) recent.push({ part: code.part, visitor: name(String(r.ip)), group: code.group, choice: code.choices[0], research: (inForce(sizes, num(r.last)) || { research: null }).research });
  }
  return { recent, full: ROWLESS.filter((part) => (part === "front" ? fronts.length >= room : room <= 0)) };
}

// ---- week ------------------------------------------------------------------------------------

const WEEK =
  "UPDATE experiment_visitors AS e SET (week_days, week_requests, week_ms, week_key, week_person) = (SELECT count(*), coalesce(sum(v.requests), 0), coalesce(sum(v.ms), 0), coalesce(max(v.key_used), 0), coalesce(max(v.person), 0) " +
  "FROM experiment_visitors v WHERE v.visitor = e.visitor AND v.part = 'maze' AND v.day > ?1 AND v.day <= ?2) WHERE e.day = ?1 AND e.week_days IS NULL";
const LATE =
  "UPDATE experiment_visitors AS e SET campaign = CASE WHEN m.campaign > 0 THEN m.campaign ELSE e.campaign END, kit = CASE WHEN m.kit > 0 THEN m.kit ELSE e.kit END " +
  "FROM (SELECT json_extract(value, '$[0]') AS visitor, json_extract(value, '$[1]') AS campaign, json_extract(value, '$[2]') AS kit FROM json_each(?2)) AS m WHERE e.day = ?1 AND e.visitor = m.visitor";

// Many campaigns and kits are only found days after somebody came, so both are filled in again.
async function week({ env, at, plan }, day, cut) {
  const { campaigns, kits } = groupsIn(cut >= CUT ? null : await readSole(env, KEYS.gangs));
  const name = namer(plan.salt);
  const found = new Map();
  const networks = new Set();
  const note = (list, column) => {
    for (const { id, ips } of list) {
      for (const ip of ips) {
        const network = networkOf(ip);
        if (!networks.has(network) && networks.size >= WORK.members) continue;
        networks.add(network);
        const visitor = name(ip);
        if (!found.has(visitor)) found.set(visitor, [visitor, 0, 0]);
        found.get(visitor)[column] ||= id;
      }
    }
  };
  note(campaigns, 1);
  note(kits, 2);
  await putTables(env, [[WEEK, day, later(day, WORK.week)], [LATE, day, JSON.stringify([...found.values()])], markLine([[day, "week", 0, 1, found.size, 1], ended("week", day, 0)], at)]);
  return `looked what became of the visitors of ${day}`;
}
