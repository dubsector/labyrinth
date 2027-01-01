// The daily work of the experiments (trial-day.js) against a real SQLite, for the tables and for what
// is asked of Analytics Engine as well: the statements themselves are tried, not only what is made of
// their answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { networkOf } from "../src/budget.js";
import { noteMaze } from "../src/maze-day.js";
import { normalizeMaze } from "../src/maze.js";
import { PARTS, PLACES, SLOTS } from "../src/places.js";
import { KEYS } from "../src/store.js";
import { SCORES, WORK, linesOf, noteTrials, sliceSql } from "../src/trial-day.js";
import { COLUMNS, askTables, changeMaze, planLine, pressLines, putTables, takeOut } from "../src/trial-tables.js";
import { TRIALS, choose, codeOf, groupOf, judge, namer, normalizeBoard, normalizePlan } from "../src/trials.js";
import { TRAP_VERSION } from "../src/version.js";

const HOUR = 3600;
const DAY = 86400;
const at = (text) => Date.parse(text) / 1000;
const dayOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
const NEW = "0.47.0";

// ---- the database, and Analytics Engine over another one ----------------------------------------

// D1's interface.
function d1() {
  const db = new DatabaseSync(":memory:");
  const its = { raw: db, asked: 0, texts: [] };
  const wrap = (text, values = []) => ({
    text,
    bind: (...v) => wrap(text, v),
    all: async () => (its.asked++, its.texts.push(text), { results: db.prepare(text).all(...values).map((r) => ({ ...r })) }),
    first: async () => (its.asked++, { ...db.prepare(text).get(...values) } || null),
    run: async () => (its.asked++, db.prepare(text).run(...values), { results: [] }),
    now: () => void db.prepare(text).run(...values),
  });
  return Object.assign(its, {
    prepare: (text) => wrap(text),
    async batch(list) {
      its.asked++;
      db.exec("BEGIN");
      try {
        for (const one of list) (its.texts.push(one.text), one.now());
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
      return list.map(() => ({ results: [] }));
    },
  });
}

const BLOBS = Array.from({ length: 20 }, (_, i) => `blob${i + 1}`);
const DOUBLES = Array.from({ length: 20 }, (_, i) => `double${i + 1}`);
function engine() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE labyrinth (timestamp INTEGER, index1 TEXT, _sample_interval INTEGER, ${BLOBS.map((b) => `${b} TEXT`).join(", ")}, ${DOUBLES.map((d) => `${d} REAL`).join(", ")}); CREATE INDEX t ON labyrinth (timestamp)`);
  db.function("toUnixTimestamp", { deterministic: true }, (t) => t);
  db.function("startsWith", { deterministic: true }, (a, b) => (String(a).startsWith(b) ? 1 : 0));
  const put = db.prepare(`INSERT INTO labyrinth VALUES (?, ?, ?, ${[...BLOBS, ...DOUBLES].map(() => "?").join(", ")})`);
  return {
    raw: db,
    // One recorded answer, as record.js writes it.
    hit({ ip, t, kind = "front", host = "firm.test", bot = "Nmap", stack = "s1", version = NEW, held = 1000, planned = held, stayed = held >= planned, code = 0, tests = 0, shown = 0, net = 0, used = 0, flags = 0, asn = "64500", country = "US", sent = "", times = 1 }) {
      const blobs = { blob2: kind, blob5: asn, blob7: country, blob9: host, blob10: bot, blob13: stack, blob16: version, blob20: sent };
      const doubles = { double2: held, double3: stayed ? 1 : 0, double4: planned, double7: flags, double12: shown, double13: net, double14: used, double16: tests + 4 * code };
      put.run(t, ip, times, ...BLOBS.map((b) => blobs[b] || ""), ...DOUBLES.map((d) => doubles[d] || 0));
    },
    ask: (text) => db.prepare(text.replace(/ FORMAT JSON$/, "")).all().map((r) => ({ ...r })),
  };
}

const SITES = { v: 1, sites: [{ host: "firm.test", at: 1, daedalus: true, names: [] }, { host: "shop.test", at: 1 }] };
function world(now, docs = {}) {
  const store = new Map(Object.entries({ [KEYS.sites]: SITES, ...docs }).map(([k, v]) => [k, JSON.stringify(v)]));
  const ae = engine();
  const db = d1();
  const its = { ae, db, store, now, queries: [], reads: 0, writes: [], broken: 0 };
  // Counts down the things written. At 1 the run is stopped: from there on nothing is written any more.
  const writing = (what) => {
    if (its.broken === 1) throw new Error("stopped partway");
    if (its.broken) its.broken--;
    its.writes.push(what);
  };
  const batch = db.batch;
  db.batch = async (list) => (writing("db"), batch(list));
  its.env = {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_IGNORE_IPS: "192.0.2.77", LABYRINTH_DB: db,
    LABYRINTH_KV: {
      get: async (key, how) => (its.reads++, store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null),
      put: async (key, value) => (writing(key), void store.set(key, value)),
    },
  };
  its.doc = (key) => (store.has(key) ? JSON.parse(store.get(key)) : null);
  its.plan = () => normalizePlan((its.doc(KEYS.maze) || {}).trials);
  its.board = () => normalizeBoard(its.doc(KEYS.trials));
  its.rows = (text, ...values) => db.raw.prepare(text).all(...values).map((r) => ({ ...r }));
  its.table = (name) => its.rows(`SELECT * FROM ${name}`);
  // One hourly run, and then an hour goes by.
  its.run = async () => {
    const { fetch: real, setTimeout: waiting } = globalThis;
    // A write that fails is tried once more after a second, which nobody has to wait for here.
    globalThis.setTimeout = (work) => waiting(work, 0);
    globalThis.fetch = async (url, init) => {
      its.queries.push(String(init.body));
      return Response.json({ data: ae.ask(String(init.body)) });
    };
    try {
      return await noteTrials(its.env, { now: its.now * 1000 });
    } finally {
      Object.assign(globalThis, { fetch: real, setTimeout: waiting });
      its.now += HOUR;
    }
  };
  its.until = async (is, most = 80) => {
    for (let i = 0; i < most; i++) {
      const said = await its.run();
      if (is(said)) return said;
    }
    throw new Error(`it never came to that in ${most} hours`);
  };
  return its;
}
// A visitor that is served by the plan of that moment, as the maze does it, and what is recorded of it.
const KINDS = { sent: "old", files: "env", onward: "onward", old: "old", map: "map", line: "queue" };
function visit(its, { ip, part, t, plan = its.plan(), held = () => 1000, bot = "Nmap", stored = null, ...more }) {
  const got = choose(plan, part, { ip, bot, stored, now: t * 1000 });
  its.ae.hit({ ip, t, bot, kind: KINDS[part], host: part === "old" ? "old.firm.test" : "firm.test", code: codeOf(part, got, PARTS[part].places.map(({ id }) => id)), held: held(got), ...more });
  return got;
}
const ipOf = (i) => `10.${Math.floor(i / 62500) % 250}.${Math.floor(i / 250) % 250}.${1 + (i % 250)}`;
// Each a network of its own.
const netIp = (i, d = 7) => `10.${Math.floor(i / 250) % 250}.${i % 250}.${d}`;

const KNOWN = { v: 2, at: 1, bots: [{ name: "Googlebot", role: "crawler", ips: { "198.51.100.4": ["real", 1, "dns"], "198.51.100.5": ["real", 1, "dns"] } }] };
// ---- the tests ------------------------------------------------------------------------------------

const SALT = "5a17".repeat(8);
const NIGHT = at("2027-01-06T05:10:00Z");
const PLAN = {
  v: 1, salt: SALT, on: true, asOf: "2027-01-02", research: 2, from: at("2027-01-03T12:00:00Z") * 1000, was: { research: 2, now: {} },
  now: { "old.wait": { "*": [0.1, 0.2, 0.7] }, "old.names": { "*": [0.5, 0.25, 0.25], Nmap: [0.2, 0.2, 0.6] }, "old.lead": { "*": [0.5, 0.5] }, "sent.wait": { "*": [0.3, 0.7] }, "files.beside": { "*": [0.5, 0.5] } },
};
// A world that begins to write on a day, with these plans in force one after the other.
async function settled(now, start, plans = [PLAN], docs = {}) {
  const its = world(now, { [KEYS.maze]: { trials: normalizePlan(plans.at(-1)) }, [KEYS.trials]: { v: 1, salt: SALT }, ...docs });
  await its.run();
  its.now -= HOUR;
  its.db.raw.prepare("UPDATE experiment_steps SET day = ? WHERE step = 'start'").run(start);
  await putTables(its.env, plans.map((plan) => planLine(normalizePlan(plan), normalizePlan(plan), Math.ceil(plan.from / 1000), "daily")));
  return its;
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)), `${what}: ${a} and ${b}`);
// Every run until nothing is left to do.
const allDone = (its) => its.until((said) => said === "nothing new");
const dump = (its) => Object.fromEntries(["experiment_visitors", "experiment_days", "experiment_plans", "experiment_log", "experiment_choices", "experiment_steps"].map((name) => [name, its.table(name)]));
let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

test("the columns are described as they are, in the same order", async () => {
  const its = world(NIGHT);
  await its.run();
  for (const [name, columns] of Object.entries(COLUMNS)) assert.deepEqual(columns.map(([column]) => column), its.rows(`SELECT name FROM pragma_table_info('${name}')`).map((r) => r.name), name);
});

const WORKED = "2027-01-05";
function worked(its) {
  const t = (clock) => at(`${WORKED}T${clock}:00Z`);
  const old = (group, choice, shows) => codeOf("old", { group, choice }, shows);
  const hit = (one) => its.ae.hit({ host: "old.firm.test", kind: "old", ...one });
  const v = { ip: "10.1.1.7" };
  hit({ ...v, t: t("08:00"), kind: "old", host: "firm.test", code: codeOf("sent", { group: 3, choice: { wait: 1 } }, ["wait"]), held: 2000 });
  hit({ ...v, t: t("09:00"), code: old(3, { wait: 2, names: 1, lead: 0 }, ["wait", "names"]), held: 5000, planned: 20000 });
  hit({ ip: "10.1.1.8", t: t("09:05"), code: old(3, { wait: 2, names: 1, lead: 0 }, ["wait", "lead"]), held: 8000, bot: "curl", stack: "s2", times: 3 });
  // Nobody reported that it left, so that is no hang-up.
  hit({ ...v, t: t("09:10"), code: old(3, { wait: 2 }, ["wait"]), held: 9600, planned: 10000 });
  hit({ ...v, t: t("09:20"), code: old(3, { wait: 0 }, ["wait"]), held: 3000, planned: 9000 });
  hit({ ...v, t: t("10:00"), host: "firm.test", kind: "git", held: 1000, used: 4, net: 77 });
  hit({ ip: "10.1.2.7", t: t("13:00"), code: old(2, { wait: 2 }, ["wait"]) });
  hit({ ip: "10.1.3.7", t: t("13:00"), code: old(1, { wait: 0 }, ["wait"]) });
  hit({ ip: "10.1.4.7", t: t("13:00"), version: "0.45.0" });
  hit({ ip: "10.1.4.7", t: t("13:01"), version: "0.45.0", host: "firm.test", kind: "env", shown: 1 });
  hit({ ip: "10.1.5.7", t: t("13:00"), host: "firm.test", kind: "front", held: 700000 });
}
const SECOND = { ...PLAN, from: at("2027-01-05T12:00:00Z") * 1000, now: { ...PLAN.now, "old.wait": { "*": [0.7, 0.2, 0.1] } } };
const THIRD = { ...PLAN, from: at("2027-01-05T23:59:59Z") * 1000 + 6e7, now: { "old.wait": { "*": [0.2, 0.6, 0.2] } } };

test("a day by hand: what each visitor saw, with which chance, how long it stayed and when it left", async () => {
  const its = await settled(NIGHT, WORKED, [PLAN, SECOND]);
  worked(its);
  assert.match(await its.run(), /^2027-01-05: 5 visitors written down$/);
  const name = namer(SALT);
  const line = (ip, part) => its.rows("SELECT * FROM experiment_visitors WHERE visitor = ? AND part = ?", name(ip), part)[0];
  const pick = (row, names) => names.split(" ").map((one) => row[one]);

  const v = line("10.1.1.7", "old");
  assert.deepEqual(pick(v, "version grp at c1 c2 c3 c4 mixed fresh"), [NEW, 3, at(`${WORKED}T09:00:00Z`), 2, 1, 0, null, 1, 1]);
  near(v.p1, (2 / 3 + 7 * 0.7) / 9, "the chance under the first plan");
  near(v.p2, (2 / 3 + 7 * 0.2) / 9, "the chance from the list of that kind of bot");
  near(v.p3, 0.5, "an even chance");
  assert.equal(v.p4, null);
  assert.deepEqual(pick(v, "kind_first kind addresses programs requests answers ms capped planned hangups"), ["Nmap", "Nmap", 2, 2, 6, 6, 41600, 41600, 63000, 2]);
  assert.deepEqual(pick(v, "quit_first quit_least stayed_most"), [5000, 3000, 8000]);
  assert.deepEqual(pick(v, "all_requests all_ms all_capped rooms onward key_used person network provider country"), [8, 44600, 44600, 2, 1, 1, 0, 77, 64500, "US"]);

  const sent = line("10.1.1.7", "sent");
  assert.deepEqual(pick(sent, "c1 c2 mixed requests hangups quit_first quit_least stayed_most onward"), [1, null, 0, 1, 0, null, null, 2000, 1]);
  near(sent.p1, (2 * 0.5 + 7 * 0.7) / 9, "the chance of the redirect");
  assert.deepEqual(pick(line("10.1.1.7", "maze"), "grp at c1 p1 mixed kind_first kind requests answers ms planned hangups quit_first quit_least stayed_most rooms onward"), [3, at(`${WORKED}T08:00:00Z`), null, null, 1, "Nmap", "Nmap", 8, 7, 44600, 66000, 2, 5000, 3000, 8000, 2, 1]);

  // After noon another plan held.
  near(line("10.1.2.7", "old").p1, (2 / 3 + 7 * 0.1) / 9, "the chance under the second plan");
  assert.deepEqual(pick(line("10.1.3.7", "old"), "grp c1 p1"), [1, 0, 1]);
  // From before there were places: a file is choice 0, a module had ways that are none of these.
  assert.deepEqual(pick(line("10.1.4.7", "old"), "version grp c1 p1 answers"), ["0.45.0", 0, null, null, 0]);
  assert.deepEqual(pick(line("10.1.4.7", "files"), "grp c1 p1 answers onward"), [0, 0, null, 1, 0]);
  assert.equal(line("10.1.4.7", "maze").grp, 0, "a version without groups has none");
  // Who met nothing that is tried is in its group all the same.
  assert.deepEqual(pick(line("10.1.5.7", "maze"), "grp rooms onward ms capped answers"), [groupOf("10.1.5.7", 2), 0, 0, 700000, 600000, 0]);
  assert.equal(its.table("experiment_visitors").length, 11);
});

test("a day that is made up weeks later has the same lines", async () => {
  const [soon, late] = [await settled(NIGHT, WORKED, [PLAN, SECOND]), await settled(NIGHT + 20 * DAY, WORKED, [PLAN, SECOND, THIRD])];
  for (const its of [soon, late]) (worked(its), await its.run());
  assert.deepEqual(late.table("experiment_visitors"), soon.table("experiment_visitors"));
});

// ---- from the update on -----------------------------------------------------------------------------

const UPDATE = at("2027-01-10T05:10:00Z");
// Before the update: files, redirects and names that send on, all of them as they were.
function before(its, { days = 34, each = 12, first = 0 } = {}) {
  const midnight = Math.floor(UPDATE / DAY) * DAY;
  for (let d = days; d >= 1; d--) {
    for (let i = 0; i < each; i++) {
      const kind = ["env", "old", "onward", "map"][i % 4];
      its.ae.hit({ ip: netIp(first + d * each + i), t: midnight - d * DAY + 60 + i * 3000, kind, version: "0.45.0", shown: kind === "env" ? 1 : 0, held: 1000 + 700 * i, planned: 20000 });
    }
  }
}

async function updated() {
  const its = world(UPDATE);
  before(its);
  const said = [];
  const got = new Map();
  const rowsOf = new Map();
  let others = 0;
  for (let hour = 0; hour < 24 * 6; hour++) {
    said.push(await its.run());
    const plan = its.plan();
    for (let k = 0; k < 10; k++) {
      // Half of them were here before, from the last days or from long before the update.
      const again = k % 2 === 0;
      const ip = again ? netIp(12 * (1 + ((hour * 5 + k) % 30)) + (hour % 12)) : netIp(3000 + hour * 10 + k);
      const part = again ? ["files", "sent", "onward"][(hour % 12) % 4] || "map" : ["files", "sent", "onward", "old"][(k + hour) % 4];
      const { row } = PARTS[part];
      const key = `${part}|${networkOf(ip)}`;
      const one = visit(its, { ip, part, t: its.now - HOUR + 60 + k * 300, plan, stored: rowsOf.get(key) ?? null, held: () => 500 + Math.floor(random() * 60000), planned: 61000 });
      if (row) rowsOf.set(key, one.pack);
      const seen = JSON.stringify(one.choice);
      if (!plan || !plan.from) assert.ok(Object.values(one.choice).every((c) => c === 0) && one.group === 0, "before there is a plan everybody gets it as it was");
      if (again && !row) assert.ok(Object.values(one.choice).every((c) => c === 0), `${part} of somebody who was here before the update`);
      if (got.has(key)) assert.equal(seen, got.get(key), `${part} is the same as the last time`);
      got.set(key, seen);
      if (Object.values(one.choice).some((c) => c > 0)) others++;
    }
  }
  assert.match(said[0], /ways to try are written down/);
  const writing = said.slice(1).findIndex((one) => !/written down/.test(one));
  assert.ok(writing >= 31, "31 days came first");
  assert.match(said[1 + writing], /^added up to 2027-01-1\d: /);
  assert.match(said[2 + writing], /^getting ready for the plan from 2027-01-1\d, piece 1 of \d+$/);
  assert.match(said.slice(2 + writing).find((one) => !one.startsWith("getting ready")), /^new plan from 2027-01-1\d: \d+ visitors keep what they had$/);
  assert.ok(others > 50, "newcomers do get other ways");
  assert.deepEqual(its.rows("SELECT DISTINCT day FROM experiment_visitors ORDER BY day").map((r) => r.day).slice(0, 3), ["2026-12-10", "2026-12-11", "2026-12-12"]);
  return { its, said };
}

test("after the update the last 31 days are written first, all of it stays as it was, and whoever was here keeps what it had", async () => {
  const { said } = await updated();
  assert.ok(said.filter((one) => one.startsWith("getting ready")).every((one) => one.endsWith("piece 1 of 1")));
});

test("with many visitors they are looked through a page at a time, and keep what they had all the same", async () => {
  const { page } = WORK;
  try {
    WORK.page = 50;
    const { its, said } = await updated();
    const pieces = said.filter((one) => one.startsWith("getting ready"));
    assert.match(pieces[0], /piece 1 of [5-9]$/);
    assert.ok(new Set(pieces).size === pieces.length && pieces.length > 15, "each of them once a day");
    await its.until(() => its.plan().asOf === its.board().day, 24);
    for (const key of ["sent.wait", "files.beside", "onward.door"]) assert.ok(its.plan().now[key], key);
  } finally {
    WORK.page = page;
  }
});

// ---- stopped partway, and done again --------------------------------------------------------------------

// A few days with everything in them, from the update on.
async function through(its, stopped, hours = 24 * 4 + 40) {
  seed = 7;
  const all = [];
  let stops = 0;
  for (let hour = 0; hour < hours; hour++) {
    for (let writes = 1; ; writes++) {
      its.broken = stopped ? writes : 0;
      try {
        all.push(await its.run());
        break;
      } catch (err) {
        assert.equal(err.message, "stopped partway");
        stops++;
        its.now -= HOUR;
        // Here every stop would count as one more run that was too much, and the next would do less.
        if (its.plan()) its.db.raw.exec("UPDATE experiment_steps SET n = 0 WHERE step LIKE 'try %'");
      }
    }
    its.broken = 0;
    if (its.plan().from) for (let k = 0; k < 6; k++) visit(its, { ip: netIp(5000 + hour * 6 + k), part: ["files", "sent", "old", "map"][(hour + k) % 4], t: its.now - HOUR + 1500 + k * 60, held: () => 500 + Math.floor(random() * 60000), planned: 61000 });
  }
  return { all, stops };
}

test("every step can be stopped after each thing it writes, and done again", async () => {
  const docs = { [KEYS.trials]: { v: 1, salt: SALT } };
  const [whole, broken] = [world(UPDATE, docs), world(UPDATE, docs)];
  for (const its of [whole, broken]) before(its, { each: 24 });
  const once = await through(whole, false);
  const often = await through(broken, true);
  assert.ok(often.stops > once.all.filter((said) => said !== "nothing new").length, "every step was stopped");
  // A plan that is in its document is made, though the run was stopped before its line was written. So what comes after it
  // is done an hour sooner, and only the notes of the work itself say another time.
  const [a, b] = [dump(broken), dump(whole)].map((all) => ({ ...all, experiment_steps: all.experiment_steps.filter((one) => !one.step.startsWith("try ")).map(({ at: _, ...one }) => one) }));
  assert.deepEqual(a, b);
  assert.deepEqual([broken.doc(KEYS.maze), broken.doc(KEYS.trials)], [whole.doc(KEYS.maze), whole.doc(KEYS.trials)]);
  for (const what of ["written down", "added up", "getting ready", "new plan", "looked what became"]) assert.ok(once.all.some((said) => said.includes(what)), what);
  const started = whole.rows("SELECT * FROM experiment_log WHERE what = 'started'");
  assert.ok(started.length >= 3, "places began to learn");
  assert.equal(new Set(started.map((r) => r.part + r.place)).size, started.length);
});

test("a plan whose line was not written gets it before anything else", async () => {
  const its = await settled(NIGHT, WORKED, [PLAN]);
  its.db.raw.exec("DELETE FROM experiment_plans");
  worked(its);
  await its.run();
  assert.equal(its.table("experiment_plans")[0].at, PLAN.from / 1000);
  assert.ok(its.rows("SELECT p1 FROM experiment_visitors WHERE part = 'old' AND grp = 3")[0].p1 > 0.5);
});

// ---- busy days ---------------------------------------------------------------------------------------

test("a busy day in slices, some of them split again, gives the same lines as in one go", async () => {
  const had = { ...WORK };
  const day = (its) => {
    seed = 11;
    for (let i = 0; i < 330; i++) {
      const ip = i % 9 === 0 ? `2001:db8:${(i % 40).toString(16)}::${1 + (i % 3)}` : i % 5 === 0 ? `10.9.${i % 20}.${1 + (i % 200)}` : netIp(i, 1 + (i % 3));
      visit(its, { ip, part: ["old", "sent", "files", "map"][i % 4], t: at(`${WORKED}T00:00:00Z`) + ((i * 7919) % 86000), plan: normalizePlan(PLAN), held: () => Math.floor(random() * 50000), planned: 50000, stack: `s${i % 6}` });
    }
  };
  try {
    const [one, many] = [await settled(NIGHT, WORKED), await settled(NIGHT, WORKED)];
    day(one);
    day(many);
    await one.run();
    Object.assign(WORK, { aim: 70, most: 60, rows: 4, texts: 5 });
    const said = [];
    while (!isWritten(many)) said.push(await many.run());
    assert.ok(said.some((s) => /too much for one run, so it is split/.test(s)), "one was split");
    assert.ok(said.some((s) => /piece 1 of 5: .*not all of them yet/.test(s)) || said.some((s) => /not all of them yet/.test(s)), "one needed several runs to write");
    assert.deepEqual(many.table("experiment_visitors"), one.table("experiment_visitors"));
    assert.ok(one.table("experiment_visitors").length > 300);
    assert.equal(many.rows("SELECT * FROM experiment_log WHERE what = 'gap'").length, 0);
  } finally {
    Object.assign(WORK, had);
  }
});
const isWritten = (its) => its.rows("SELECT done FROM experiment_steps WHERE step = 'rows'").length > 0 && its.rows("SELECT 1 FROM experiment_steps WHERE step = 'rows' AND done = 0").length === 0;

test("the slices of a day hold every address once, and each network in one of them", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE t (index1 TEXT)");
  const put = db.prepare("INSERT INTO t VALUES (?)");
  const ips = ["2001:db8::1", "::ffff:10.0.0.1"];
  for (let i = 0; i < 256; i++) ips.push(`10.0.${i}.1`, `10.${i}.7.9`, `203.${i}.${255 - i}.200`, `10.0.${i}.99`);
  for (const ip of new Set(ips)) put.run(ip);
  for (const size of [1, 2, 5, 10, 20, 50, 100]) {
    const seen = new Map();
    for (let slice = 0; slice < size; slice++) {
      for (const { ip } of db.prepare(`SELECT index1 AS ip FROM t WHERE 1${sliceSql(slice, size)}`).all()) {
        assert.ok(!seen.has(ip), `${ip} is in two of ${size}`);
        seen.set(ip, slice);
      }
    }
    assert.equal(seen.size, new Set(ips).size, `all of them in ${size}`);
    const nets = new Map();
    for (const [ip, slice] of seen) assert.equal(nets.set(networkOf(ip), nets.get(networkOf(ip)) ?? slice).get(networkOf(ip)), slice);
  }
});

test("a day that is too much even in the smallest slices leaves a line in the log", async () => {
  const had = { ...WORK };
  try {
    const its = await settled(NIGHT, WORKED);
    for (let i = 0; i < 30; i++) visit(its, { ip: `10.9.${i % 3}.${i + 1}`, part: "sent", t: at(`${WORKED}T08:00:00Z`) + i, plan: normalizePlan(PLAN) });
    Object.assign(WORK, { aim: 1, most: 5 });
    await its.until(() => isWritten(its), 300);
    const gaps = its.rows("SELECT * FROM experiment_log WHERE what = 'gap'");
    assert.ok(gaps.length >= 1 && gaps.every((r) => /too busy to write down all of its visitors/.test(r.note)));
  } finally {
    Object.assign(WORK, had);
  }
});

// ---- what is missed, lost or pressed ----------------------------------------------------------------------

test("days that were missed are made up, the oldest first, and one that is gone for good is told of", async () => {
  const its = world(UPDATE);
  before(its, { each: 4 });
  await allDone(its);
  assert.equal(its.rows("SELECT DISTINCT day FROM experiment_steps WHERE step = 'rows'").length >= 32, true);
  // Nothing ran for three days.
  its.now += 3 * DAY;
  const said = [];
  for (let i = 0; i < 5; i++) said.push(await its.run());
  const days = said.map((one) => (one.match(/^(\d{4}-\d\d-\d\d): \d+ visitors/) || [])[1]).filter(Boolean);
  assert.ok(days.length >= 3);
  assert.deepEqual(days, [...days].sort());
  await allDone(its);
  const last = its.board().day;
  its.now += 95 * DAY;
  assert.match(await its.run(), /: 0 visitors written down$/);
  const gaps = its.rows("SELECT * FROM experiment_log WHERE what = 'gap'");
  assert.equal(gaps.length, 1);
  assert.match(gaps[0].note, /could not be written down in time/);
  assert.ok(gaps[0].numbers > `{"day":"${last}"}`);
});

test("a press while the new plan is made counts, and is not undone", async () => {
  for (const press of ["off", "back"]) {
    const its = world(UPDATE);
    before(its, { each: 24 });
    await its.until((said) => said.startsWith("new plan"));
    its.now += DAY - 5 * HOUR;
    await its.until((said) => said.startsWith("getting ready"));
    const until = its.now + 30 * DAY;
    // It comes after the step has read the plan, and before it writes.
    let done = false;
    const batch = its.env.LABYRINTH_KV.get;
    let reads = 0;
    its.env.LABYRINTH_KV.get = async (key, how) => {
      if (key === KEYS.maze && ++reads === 2 && !done) {
        done = true;
        await changeMaze(its.env, (doc) => {
          if (press === "off") doc.trials = { ...doc.trials, on: false, want: { ...doc.trials.want, on: false } };
          else Object.assign(doc.trials, { pins: { "sent.wait": until }, pressed: { at: its.now, why: "back", key: "sent.wait" } });
        });
      }
      return batch(key, how);
    };
    const day = its.board().day;
    const said = await its.run();
    assert.ok(done);
    const plan = its.plan();
    assert.equal(plan.asOf, day);
    assert.equal(plan.on, press !== "off");
    assert.equal(plan.want.on, press !== "off");
    if (press === "back") assert.deepEqual([plan.pins, plan.pressed.key], [{ "sent.wait": until }, "sent.wait"]);
    assert.match(said, press === "off" ? /as everybody gets it as it was/ : /^new plan/);
    const [line] = its.rows("SELECT live, lists FROM experiment_plans ORDER BY at DESC LIMIT 1");
    assert.equal(line.live, press === "off" ? 0 : 1);
    if (press === "back") assert.deepEqual(JSON.parse(line.lists)["sent.wait"], { "*": [1, 0] });
  }
});

test("off and on again, and the end of a place that was put back", async () => {
  const its = world(UPDATE);
  before(its, { each: 24 });
  await its.until((said) => said.startsWith("new plan"));
  await allDone(its);
  await changeMaze(its.env, (doc) => void (doc.trials = { ...doc.trials, on: false, want: { ...doc.trials.want, on: false } }));
  await putTables(its.env, pressLines(its.plan(), its.now * 1000, "switch"));
  await its.until((said) => /as everybody gets it as it was/.test(said));
  assert.equal(its.plan().on, false);
  await changeMaze(its.env, (doc) => void (doc.trials.want.on = true));
  assert.equal(its.plan().on, false, "it starts with the next daily step");
  await its.until((said) => said.startsWith("new plan"));
  assert.equal(its.plan().on, true);
  assert.deepEqual(its.plan().was.now, {}, "until it holds everybody gets it as it was");
  assert.equal(its.rows("SELECT why FROM experiment_plans ORDER BY at DESC LIMIT 1")[0].why, "switch");

  await changeMaze(its.env, (doc) => void (doc.trials.pins = { "sent.wait": its.now + DAY }));
  await putTables(its.env, pressLines(its.plan(), its.now * 1000, "back"));
  await its.until(() => !Object.keys(its.plan().pins).length, 100);
  assert.deepEqual(its.plan().was.now["sent.wait"], { "*": [1, 0] });
  const [back] = its.rows("SELECT * FROM experiment_log WHERE what = 'back'");
  assert.deepEqual([back.part, back.place, back.who], ["sent", "wait", "itself"]);
});

test("one of the two documents can be lost, and everybody keeps the name it had", async () => {
  const its = world(UPDATE);
  before(its, { each: 8 });
  await its.until((said) => said.startsWith("new plan"));
  const { salt } = its.plan();
  assert.match(salt, /^[0-9a-f]{32}$/);
  assert.equal(its.board().salt, salt);
  for (const key of [KEYS.maze, KEYS.trials]) {
    its.store.delete(key);
    await its.run();
    assert.equal(its.plan().salt, salt, key);
    assert.equal(its.board().salt, salt, key);
  }
  // An "Off" is known from the plans that were written down.
  await putTables(its.env, [planLine({ ...its.plan(), on: false }, its.plan(), its.now, "switch")]);
  its.store.delete(KEYS.maze);
  await its.run();
  assert.equal(its.plan().on, false);
  assert.equal(its.plan().salt, salt);
  // A read that fails is no document that is gone.
  const { get } = its.env.LABYRINTH_KV;
  for (const lost of [KEYS.maze, KEYS.trials, KEYS.sites]) {
    its.env.LABYRINTH_KV.get = async (key, how) => {
      if (key === lost) throw new Error("KV is not there");
      return get(key, how);
    };
    const writes = its.writes.length;
    await assert.rejects(its.run(), /KV is not there/, lost);
    assert.equal(its.writes.length, writes);
  }
});

// ---- the sums --------------------------------------------------------------------------------------------

const COLUMN = COLUMNS.experiment_visitors.map(([name]) => name);
function putVisitors(its, list) {
  const put = its.db.raw.prepare(`INSERT INTO experiment_visitors VALUES (${COLUMN.map(() => "?").join(", ")})`);
  its.db.raw.exec("BEGIN");
  for (const one of list) put.run(...COLUMN.map((c) => (c in one ? one[c] : /^(c|l|p)\d$|^quit|^stayed|^week/.test(c) ? null : ["version", "country", "kind", "kind_first"].includes(c) ? "x" : 0)));
  its.db.raw.exec("COMMIT");
}

test("the sums are those of a plain calculation, with campaigns that were only found later", async () => {
  seed = 5;
  const its = world(NIGHT);
  await its.run();
  const first = at("2026-10-01T00:00:00Z");
  const seen = new Map();
  const list = [];
  for (let d = 0; d < 97; d++) {
    const here = new Set();
    for (let i = 0; i < 40; i++) {
      const n = Math.floor(random() * 1500);
      if (here.has(n)) continue;
      here.add(n);
      const last = seen.has(n) ? seen.get(n) : -99;
      seen.set(n, d);
      const [c1, c2] = [Math.floor(random() * 3), random() < 0.3 ? null : Math.floor(random() * 3)];
      list.push({ day: dayOf(first + d * DAY), part: "old", visitor: `v${n}`, grp: 1 + Math.floor(random() * 3), c1, p1: [0.2, 0.3, 0.5][c1], c2, p2: c2 === null ? null : 1 / 3, fresh: d - last > 30 ? 1 : 0, all_capped: Math.floor(random() * 600000), onward: n % 3 ? 0 : 1, campaign: 0, n, d });
    }
  }
  // Every tenth of them turns out to belong together, with some of the others.
  for (const one of list) if (one.n % 10 === 0) one.campaign = 1 + ((one.n / 10) % 4);
  putVisitors(its, list);
  const newest = dayOf(first + 96 * DAY);
  const oldest = dayOf(first + 7 * DAY);
  const counts = { 1: dayOf(first + 40 * DAY), 2: null };
  const got = await askTables(its.env, SCORES, newest, oldest, JSON.stringify({ "old.1": counts[1] }));

  for (const pos of [1, 2]) {
    const rows = list.filter((r) => r.day >= oldest && r.fresh && r.grp > 1 && r[`c${pos}`] !== null);
    const groups = new Map();
    for (const id of new Set(rows.map((r) => r.campaign))) {
      const all = rows.filter((r) => r.campaign === id);
      const day = all.map((r) => r.day).sort()[0];
      const members = id ? all.filter((r) => r.day === day) : all;
      for (const r of members) {
        const key = id ? `c${id}|${r[`c${pos}`]}` : `${r.visitor}|${r.day}|${r[`c${pos}`]}`;
        if (!groups.has(key)) groups.set(key, { choice: r[`c${pos}`], day: r.day, d: r.d, campaign: id, size: members.length, list: [] });
        groups.get(key).list.push(r);
      }
    }
    const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    const want = [0, 1, 2].map(() => ({ n: 0, f1: 0, f2: 0, fx: 0, fxx: 0, gn: 0, g1: 0, g2: 0, gx: 0, gxx: 0, gz: 0, rn: 0, r1: 0, r2: 0, nets: 0 }));
    for (const g of groups.values()) {
      const one = mean(g.list.map((r) => r[`p${pos}`]));
      const p = g.campaign ? 1 - (1 - one) ** g.size : one;
      const x = mean(g.list.map((r) => r.all_capped));
      const research = g.list.filter((r) => r.grp === 2);
      const f = 0.5 ** ((96 - g.d) / TRIALS.half) / p;
      const w = want[g.choice];
      w.n++, (w.f1 += f), (w.f2 += f * f), (w.fx += f * x), (w.fxx += f * x * x);
      if (!counts[pos] || g.day < counts[pos]) continue;
      w.gn++, (w.g1 += 1 / p), (w.g2 += 1 / p ** 2), (w.gx += x / p), (w.gxx += (x * x) / p), (w.gz += mean(g.list.map((r) => r.onward)) / p), (w.nets += research.length);
      if (research.length) w.rn++, (w.r1 += mean(research.map((r) => r.all_capped))), (w.r2 += mean(research.map((r) => r.all_capped)) ** 2);
    }
    const its3 = got.filter((r) => r.pos === pos);
    assert.equal(its3.length, 3);
    for (const r of its3) for (const [name, value] of Object.entries(want[r.choice])) near(r[name], value, `${pos} ${r.choice} ${name}`);
  }
  assert.ok(list.some((r) => r.campaign));
});

test("the days add up to the visitors, and a campaign that is found later is put in after a week", async () => {
  const its = world(UPDATE);
  before(its, { each: 24 });
  const two = [netIp(2 * 24), netIp(2 * 24 + 4)];
  its.ae.hit({ ip: two[0], t: at("2027-01-11T10:00:00Z"), held: 4000, used: 3, times: 2 });
  await allDone(its);
  const day = "2026-12-20";
  const lines = its.rows("SELECT * FROM experiment_visitors WHERE day = ? AND part = 'files'", day);
  const [sum] = its.rows("SELECT sum(visitors) AS visitors, sum(networks) AS networks, sum(ms) AS ms, sum(capped_sq) AS sq, sum(log_sum) AS log FROM experiment_days WHERE day = ? AND part = 'files'", day);
  assert.deepEqual([sum.visitors, sum.networks, sum.ms], [lines.length, lines.length, lines.reduce((a, r) => a + r.ms, 0)]);
  near(sum.sq, lines.reduce((a, r) => a + r.capped ** 2, 0), "squares");
  near(sum.log, lines.reduce((a, r) => a + Math.log(1 + r.all_ms / 1000), 0), "logs");
  assert.equal(its.rows("SELECT count(*) AS n FROM experiment_visitors WHERE day <= '2027-01-02' AND week_days IS NULL")[0].n, 0);

  // 2027-01-08 is not a week over yet. Now it turns out that two of its visitors belong together. One of them has come again since.
  its.store.set(KEYS.gangs, JSON.stringify({ v: 1, gangs: [{ id: 31, last: its.now, why: [], paths: [], members: Object.fromEntries(two.map((ip) => [ip, its.now])) }], kits: { next: 9, list: [{ id: 8, key: "k", core: [], last: its.now, members: { [two[0]]: its.now } }] } }));
  its.now += 4 * DAY;
  await allDone(its);
  const name = namer(its.plan().salt);
  const line = (ip) => its.rows("SELECT * FROM experiment_visitors WHERE day = '2027-01-08' AND part = 'maze' AND visitor = ?", name(ip))[0];
  assert.deepEqual(two.map((ip) => [line(ip).campaign, line(ip).kit]), [[31, 8], [31, 0]]);
  assert.deepEqual([line(two[0])].map((r) => [r.week_days, r.week_requests, r.week_ms, r.week_key, r.week_person])[0], [1, 2, 8000, 1, 0]);
  assert.equal(line(two[1]).week_days, 0);
});

// ---- what must not get in -----------------------------------------------------------------------------------

test("no table holds an address, a network or the salt", async () => {
  const its = world(UPDATE);
  before(its, { each: 24 });
  its.store.set(KEYS.gangs, JSON.stringify({ gangs: [{ id: 3, last: 5, members: { [netIp(24 * 9)]: 5 } }] }));
  its.ae.hit({ ip: "2001:db8:77:1::5", t: UPDATE - 3 * DAY, kind: "env", shown: 1, version: "0.45.0" });
  await through(its, false, 100);
  const text = JSON.stringify(dump(its));
  assert.ok(text.length > 100000);
  assert.ok(!text.includes(its.plan().salt));
  assert.ok(!/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(text), "an address");
  assert.ok(!/2001:|db8:/.test(text));
  for (const ip of its.ae.raw.prepare("SELECT DISTINCT index1 AS ip FROM labyrinth").all().map((r) => r.ip)) assert.ok(!text.includes(ip) && !text.includes(`"${networkOf(ip)}"`), ip);
  // The document of the board is read by the page, and holds the salt but nobody's address.
  assert.ok(!/\b10\.\d+\.\d+\.\d+/.test(JSON.stringify(its.doc(KEYS.trials)) + JSON.stringify(its.doc(KEYS.maze))));
});

test("the owner, crawlers that are what they say and known services are left out, and hostile names do no harm", async () => {
  const its = await settled(NIGHT, WORKED, [PLAN], { [KEYS.known]: KNOWN });
  const t = at(`${WORKED}T10:00:00Z`);
  const plan = normalizePlan(PLAN);
  visit(its, { ip: "192.0.2.77", part: "sent", t, plan });
  for (const ip of Object.keys(KNOWN.bots[0].ips)) visit(its, { ip, part: "sent", t, plan });
  // Another site of the owner's, with no made-up company.
  its.ae.hit({ ip: "10.3.3.3", t, host: "shop.test" });
  const names = ["=1+1", "'); DROP TABLE experiment_visitors; --", "<script>alert(1)</script>", "__proto__", "x\ny", "a".repeat(400), "-2", "@cmd"];
  names.forEach((bot, i) => visit(its, { ip: netIp(i), part: "old", t: t + i, plan, bot, country: i % 2 ? "'; --" : "DE", version: i % 2 ? "1'--" : NEW, asn: i % 2 ? "x'" : "64500" }));
  its.ae.hit({ ip: "' OR 1=1 --", t });
  its.ae.hit({ ip: "10.4.4.4", t, kind: "constructor", bot: "toString" });
  await its.run();
  await its.until((said) => said.startsWith("added up"));
  const lines = its.table("experiment_visitors");
  assert.equal(new Set(lines.map((r) => r.visitor)).size, names.length + 1);
  for (const r of lines) {
    assert.match(r.kind, /^(Unknown|toString|a{60})$/);
    assert.match(r.kind_first, /^(Unknown|toString|a{60})$/);
    assert.match(r.country, /^(DE|US|)$/);
    assert.match(r.version, /^(0\.47\.0|)$/);
    assert.match(r.visitor, /^[0-9a-f]{12}$/);
  }
});

// ---- its place in the hourly run ----------------------------------------------------------------------------

test("without a database, a company or time of its own nothing is done", async () => {
  const its = world(NIGHT);
  const now = NIGHT * 1000;
  assert.equal(await noteTrials({ ...its.env, LABYRINTH_DB: undefined }, { now }), "skipped");
  assert.equal(await noteTrials({ ...its.env, LABYRINTH_AE_TOKEN: "" }, { now }), "skipped");
  const none = world(NIGHT, { [KEYS.sites]: { v: 1, sites: [{ host: "firm.test", at: 1 }] } });
  assert.equal(await noteTrials(none.env, { now }), "no company");
  assert.equal(its.db.asked + none.db.asked, 0);
});

test("the experiments wait for what else the run has to do, and one that fails does not take the rest with it", async () => {
  const its = world(NIGHT);
  const heard = [];
  const step = async (name, work) => {
    try {
      const said = await work();
      heard.push([name, said]);
      return said;
    } catch (err) {
      heard.push([name, "failed"]);
      throw err;
    }
  };
  its.ae.hit({ ip: "10.1.1.7", t: NIGHT - DAY });
  const go = () => noteMaze(its.env, { now: (its.now += HOUR) * 1000, step });
  const { log } = console;
  const { fetch: real } = globalThis;
  globalThis.fetch = async (url, init) => Response.json({ data: its.ae.ask(String(init.body)) });
  await noteMaze(its.env, { now: its.now * 1000 });
  assert.equal(heard.length, 0, "called once an hour, with everything else, it does none of them");
  assert.equal(its.plan(), null);
  assert.match(await go(), /^experiments: \d+ ways to try are written down$/);
  // The first run of a day looks after the old visitors.
  its.now = at("2027-01-07T00:10:00Z") - HOUR;
  assert.match(await go(), /cleared away/);
  // So do the lines that Claude writes and the weekly note, which come after them.
  assert.deepEqual(heard.slice(-3), [["experiments", "not now"], ["new versions", "not now"], ["weekly note", "not now"]]);
  assert.ok(its.plan(), "and leaves the plan as it is");
  const lines = [];
  console.log = (...parts) => lines.push(parts.join(" "));
  globalThis.fetch = async () => new Response("no", { status: 500 });
  try {
    assert.equal(await go(), "nothing new");
  } finally {
    console.log = log;
    globalThis.fetch = real;
  }
  assert.deepEqual(heard.slice(-3), [["experiments", "failed"], ["new versions", "not now"], ["weekly note", "not now"]]);
  assert.equal(lines.length, 1);
  assert.deepEqual(normalizeMaze(its.doc(KEYS.maze)).shares, {});
});

// ---- where it begins, and what a run does that was cut short before ----------------------------------------

const startOf = (its) => its.rows("SELECT day FROM experiment_steps WHERE step = 'start'")[0].day;
test("it begins with the first day there is anything of, or with today", async () => {
  const its = world(UPDATE);
  before(its, { days: 5, each: 4 });
  assert.match(await its.run(), /ways to try/);
  assert.equal(startOf(its), "2027-01-05");
  await its.until((said) => said.startsWith("added up"), 8);
  // Longer ago than the numbers are kept, there is nothing to ask for.
  const old = world(UPDATE);
  before(old, { days: 60, each: 1 });
  await old.run();
  assert.equal(startOf(old), "2026-12-10");
  const none = world(UPDATE);
  none.ae.hit({ ip: "192.0.2.77", t: UPDATE - 9 * DAY });
  none.ae.hit({ ip: "10.1.1.7", t: UPDATE - 9 * DAY, host: "shop.test" });
  await none.run();
  assert.equal(startOf(none), "2027-01-10", "the owner and the other sites do not count");
  assert.equal(await none.run(), "nothing new");
});

test("a plan that was lost comes back with what was put back", async () => {
  const its = await settled(NIGHT, WORKED);
  const until = its.now + 20 * DAY;
  const said = (key, place, ends, who) => ["INSERT INTO experiment_log (key, at, part, place, what, kind, note, numbers, who) VALUES (?, ?, 'old', ?, 'back', '', '', ?, ?)", key, its.now - DAY, place, JSON.stringify({ until: ends }), who];
  await putTables(its.env, [said("a", "wait", until, "somebody"), said("b", "names", its.now - 5, "somebody"), said("c", "lead", until, "itself")]);
  its.store.delete(KEYS.maze);
  await its.run();
  assert.deepEqual(its.plan().pins, { "old.wait": until });
});

// The run is stopped without a word once it has written down that it begins.
async function cutShort(its) {
  its.broken = 2;
  await assert.rejects(its.run(), /stopped partway/);
  its.broken = 0;
  its.now -= HOUR;
}
test("a day that was too much for two runs is split, and the count begins anew", async () => {
  const its = await settled(NIGHT, WORKED);
  worked(its);
  const plain = await settled(NIGHT, WORKED);
  worked(plain);
  await plain.run();
  const mark = () => its.rows("SELECT n FROM experiment_steps WHERE step = 'try rows' AND slice = 0")[0].n;
  await cutShort(its);
  assert.equal(mark(), 1);
  // One that says what went wrong is none of those.
  const { ask } = its.ae;
  its.ae.ask = () => { throw new Error("down"); };
  await assert.rejects(its.run(), /down/);
  its.ae.ask = ask;
  assert.equal(mark(), 1);
  await cutShort(its);
  assert.equal(mark(), 2);
  const asked = its.queries.length;
  assert.match(await its.run(), /too much for one run, so it is split/);
  assert.ok(!its.queries.slice(asked).some((text) => /GROUP BY ip, /.test(text) && /ORDER BY ip/.test(text)), "it does not ask for all of them once more");
  assert.equal(mark(), 0);
  while (!isWritten(its)) await its.run();
  assert.deepEqual(its.table("experiment_visitors"), plain.table("experiment_visitors"));
});

test("adding up and looking back do less after two runs that were too much", async () => {
  const its = await settled(NIGHT, WORKED);
  worked(its);
  await its.run();
  const tried = (step, day) => its.db.raw.prepare("INSERT OR REPLACE INTO experiment_steps VALUES (?, ?, 0, 1, 2, 1, 1)").run(day, `try ${step}`);
  const texts = async () => {
    const from = its.db.texts.length;
    await its.run();
    return its.db.texts.slice(from).join("\n");
  };
  tried("scores", WORKED);
  const added = await texts();
  assert.ok(added.includes("sum(g > 0) AS gn") && !added.includes("GROUP BY part, pos, kind, choice"), "without the kinds of bot");
  assert.equal(its.board().day, WORKED);
});

test("no answer is not taken for an empty day", async () => {
  const its = await settled(NIGHT, WORKED);
  worked(its);
  const { ask } = its.ae;
  its.ae.ask = () => [];
  await assert.rejects(its.run(), /did not come/);
  // The count came, and the visitors did not.
  its.ae.ask = (text) => (/^SELECT count\(\) AS n FROM/.test(text) ? ask(text) : []);
  await assert.rejects(its.run(), /did not come/);
  assert.ok(!isWritten(its));
  const early = world(NIGHT);
  early.ae.ask = () => [];
  await assert.rejects(early.run(), /the first day did not come/);
  assert.equal(early.plan(), null);
});

test("each if() that is asked of the numbers has two answers of one kind", async () => {
  const its = await settled(NIGHT, WORKED);
  worked(its);
  await its.run();
  const text = its.queries.join("\n");
  assert.ok(text.includes("AS firstQuit"));
  // The outside numbers do not mix whole ones with others: a whole one stands alone, or next to another whole one.
  assert.match(text, /if\([^\n]*?, 1, 0\) \* _sample_interval\) AS hangups/);
  assert.match(text, /\(double2 \* 0 \+ toUnixTimestamp\(timestamp\)\) \* 1000000 \+ double2, \(double2 \* 0 \+ 1000000000\) \* 9000000\)\) AS firstQuit/);
});

test("a visitor of the API's front page has not gone on into the maze by that, as before there were lines on it", () => {
  const day = "2027-01-10";
  const row = (decoy, code, first) => ({ ip: "10.1.1.7", decoy, portal: 0, code: 4 * code, kind: "Nmap", stack: "s1", version: "0.49.0", asn: 64500, country: "US", n: 1, ms: 5000, planned: 5000, hangups: 0, least: 1e9, firstQuit: 9e15, stayed: 5000, shown: 0, net: 0, used: 0, flags: 0, first, last: first + 5 });
  const old = codeOf("old", { group: 2, choice: { wait: 1 } }, ["wait"]);
  const api = codeOf("api", { group: 2, choice: { notice: 0 } }, ["notice"]);
  const onwardOf = (rows, part) => {
    // Whether somebody is new is only found out in the database.
    const names = COLUMNS.experiment_visitors.map(([name]) => name).filter((name) => name !== "fresh");
    const line = linesOf(rows, { day, name: namer(SALT), plans: [], campaigns: new Map(), kits: new Map() }).find((one) => one[names.indexOf("part")] === part);
    return line[names.indexOf("onward")];
  };
  assert.equal(onwardOf([row("old", old, 100), row("front", api, 200)], "old"), 0);
  assert.equal(onwardOf([row("old", old, 100), row("rest", api, 200)], "old"), 1, "its other pages are a module");
  assert.equal(onwardOf([row("old", old, 100), row("env", codeOf("files", { group: 2, choice: { beside: 0 } }, ["beside"]), 200)], "old"), 1);
});

test("a first page counts for its own part and for the line on it, as one answer, and only what comes after it is going on", () => {
  const day = "2027-01-10";
  const at0 = at("2027-01-10T08:00:00Z");
  const row = (decoy, code, after, more = {}) => ({ ip: "10.1.1.7", decoy, portal: 0, code: 4 * code, kind: "Nmap", stack: "s1", version: "0.50.0", asn: 64500, country: "US", n: 1, ms: 2500, planned: 2500, hangups: 0, least: 1e9, firstQuit: 9e15, stayed: 2500, shown: 0, net: 0, used: 0, flags: 0, first: at0 + after, last: at0 + after + 3, ...more });
  const front = (c) => ({ group: 2, choice: { wait: c } });
  const [docs, both] = [codeOf("front", front(1), ["wait"]), codeOf("backup", { group: 2, choice: { line: 0 } }, ["line"], front(1))];
  const names = COLUMNS.experiment_visitors.map(([name]) => name).filter((name) => name !== "fresh");
  const linesFor = (rows) => Object.fromEntries(linesOf(rows, { day, name: namer(SALT), plans: [{ at: at("2027-01-09T12:00:00Z"), on: true, research: 2, now: { "front.wait": { "*": [0.5, 0.5] }, "backup.line": { 0: 1 } } }], campaigns: new Map(), kits: new Map() }).map((one) => [one[names.indexOf("part")], Object.fromEntries(names.map((name, i) => [name, one[i]]))]));
  const pick = (one, list) => list.split(" ").map((name) => one[name]);

  const alone = linesFor([row("store", both, 0)]);
  assert.deepEqual(Object.keys(alone).sort(), ["backup", "front", "maze"]);
  assert.deepEqual(pick(alone.front, "grp c1 c2 c3 c4 requests answers ms onward all_ms"), [2, 1, null, null, null, 1, 1, 2500, 0, 2500]);
  assert.deepEqual(pick(alone.backup, "grp c1 c4 requests answers ms onward"), [2, 0, null, 1, 1, 2500, 0]);
  assert.deepEqual(pick(alone.maze, "requests answers ms rooms"), [1, 1, 2500, 1]);

  // The first page of one name after the other is no going on. A page behind one is, and a hang-up is less time.
  const more = linesFor([row("trail", docs, 0), row("store", both, 10)]);
  assert.deepEqual(pick(more.front, "requests answers ms onward"), [2, 2, 5000, 0]);
  const on = linesFor([row("trail", docs, 0, { ms: 900, hangups: 1, stayed: 0 }), row("trail", 0, 10, { ms: 4000 })]);
  assert.deepEqual(pick(on.front, "requests hangups ms onward all_ms"), [1, 1, 900, 1, 4900]);
  assert.equal(on.maze.rooms, 1, "the first page of the documents and a page behind it are one module");
});

// What 0.49.0 left behind: nothing of the new part, neither in the documents nor in the tables.
async function fromOlder() {
  const its = world(UPDATE);
  before(its);
  await its.until((said) => said.startsWith("new plan"));
  const older = (doc) => JSON.parse(JSON.stringify(doc, (key, value) => (key === "front" || key === "front.wait" ? undefined : value)));
  for (const key of [KEYS.maze, KEYS.trials]) its.store.set(key, JSON.stringify(older(its.doc(key))));
  its.db.raw.exec("DELETE FROM experiment_choices WHERE part = 'front'; DELETE FROM experiment_log WHERE part = 'front'; UPDATE experiment_steps SET day = 'older' WHERE step = 'register'");
  return its;
}
// A visitor of the first page of a name, some of them with a line on it.
function opens(its, ip, t, name = "docs") {
  const got = choose(its.plan(), "front", { ip, now: its.now * 1000 });
  const code = name === "docs" ? codeOf("front", got, ["wait"]) : codeOf(name, { group: got.group, choice: { line: 0 } }, ["line"], got);
  its.ae.hit({ ip, t, kind: name === "docs" ? "trail" : "store", host: `${name}.firm.test`, version: "0.50.0", code });
  return got;
}

test("a plan and a board from before there were first pages take them in, and nothing that was is lost", async () => {
  const its = await fromOlder();
  const [plan, board] = [its.plan(), its.board()];
  assert.ok(!plan.now["front.wait"] && !board.places["front.wait"] && plan.now["sent.wait"]);
  const log = its.table("experiment_log");

  let n = 0;
  const seen = new Map();
  const from = its.now;
  for (let hour = 0; hour < 24 * 8 && !its.plan().now["front.wait"]; hour++) {
    await its.run();
    for (let k = 0; k < 3; k++) {
      const ip = netIp(8000 + n++);
      const got = opens(its, ip, its.now - 600 + k, k ? "docs" : "backup");
      if (!its.plan().now["front.wait"]) assert.deepEqual([got.group, got.choice.wait], [0, 0], "as it was until it is tried");
      seen.set(ip, got.choice.wait);
    }
  }
  const now = its.plan();
  assert.deepEqual(now.now["front.wait"], { "*": [0.5, 0.5] }, `after ${(its.now - from) / DAY} days`);
  assert.equal(its.board().places["front.wait"].state, "running");
  const [started] = its.rows("SELECT * FROM experiment_log WHERE part = 'front' AND what = 'started'");
  assert.ok(started && started.place === "wait", "its start is written down");
  // Three every hour. So few days are counted as three, and the line does not say that this is all there were.
  const [, said] = /^At least (\d+) new visitors a day come here/.exec(started.note) || [];
  assert.ok(Number(said) >= 5 && Number(said) <= 72, started.note);
  assert.equal(its.rows("SELECT * FROM experiment_choices WHERE part = 'front'").length, 2);
  // All that was there is still there and goes on.
  assert.equal(now.salt, plan.salt);
  for (const key of Object.keys(plan.now)) assert.ok(now.now[key], key);
  for (const [key, entry] of Object.entries(board.places)) assert.equal(its.board().places[key].since || entry.since, entry.since || its.board().places[key].since, key);
  assert.deepEqual(its.table("experiment_log").slice(0, log.length), log);
  // Whoever saw one keeps it.
  const later = (now.from || 0) + 1000;
  for (const [ip, choice] of seen) assert.equal(choose(now, "front", { ip, now: Math.max(later, its.now * 1000) }).choice.wait, choice, ip);
});

test("where more things are tried than may, all but the three busiest are paused, and nothing they counted is lost", async () => {
  const counted = { "files.beside": 60, "sent.wait": 40, "old.wait": 30, "old.names": 20, "old.lead": 10 };
  const places = Object.fromEntries(Object.entries(counted).map(([place, visitors]) => {
    const { entry } = judge(null, { place, day: "2026-12-27", next: "2026-12-28", count: PLACES[place].choices.length, sums: [], perDay: 20 });
    return [place, { ...entry, visitors }];
  }));
  const its = await settled(NIGHT, "2027-01-03", [PLAN], { [KEYS.trials]: { v: 1, salt: SALT, at: 1, day: "2027-01-02", sums: "2027-01-02", places } });
  const come = (day, from) => {
    for (const [part, many] of [["files", 20], ["sent", 15], ["old", 12]]) for (let i = 0; i < many; i++) visit(its, { ip: netIp(from + 100 * part.length + i), part, t: at(`${day}T09:00:00Z`) + i });
  };
  for (const [i, day] of ["2027-01-03", "2027-01-04", "2027-01-05"].entries()) come(day, 1000 * (i + 1));
  await its.until((said) => said.startsWith("new plan"));
  const states = () => Object.fromEntries(Object.keys(counted).map((key) => [key, its.board().places[key].state]));
  assert.deepEqual(states(), { "files.beside": "running", "sent.wait": "running", "old.wait": "running", "old.names": "paused", "old.lead": "paused" });
  assert.equal(its.board().tiles.running, 3);
  const plan = its.plan();
  for (const [key, state] of Object.entries(states())) assert.equal(Object.hasOwn(plan.now, key), state === "running", key);
  // Who comes now gets those as they were, in the research group too, and is not counted for them.
  const now = plan.from + 1000;
  for (let i = 0; i < 300; i++) {
    const { choice, on } = choose(plan, "old", { ip: netIp(9000 + i), now });
    assert.deepEqual([choice.names, choice.lead, on.names, on.lead, on.wait], [0, 0, false, false, true]);
  }
  assert.deepEqual(its.rows("SELECT part, place FROM experiment_log WHERE what = 'paused' ORDER BY place"), [{ part: "old", place: "lead" }, { part: "old", place: "names" }]);
  assert.match(its.rows("SELECT note FROM experiment_log WHERE what = 'paused'")[0].note, /^3 places are tried at a time/);
  // A day later nothing has changed but that the days do not count.
  const { since } = its.board().places["old.names"];
  its.now = Math.max(its.now, at("2027-01-07T05:10:00Z"));
  await its.until((said) => said.startsWith("added up to 2027-01-06"));
  const after = its.board().places["old.names"];
  assert.deepEqual([after.state, after.since, after.held], ["paused", since, 1]);
  assert.ok(after.visitors > 0);
});

test("a handful of visitors on the first day of first pages does not start them", async () => {
  const its = await fromOlder();
  // A whole day of them, and then the scores of that day. Twelve on one day are four a day over three.
  const day = dayOf(its.now + DAY);
  for (let i = 0; i < 12; i++) its.ae.hit({ ip: netIp(8000 + i), t: at(`${day}T09:00:00Z`) + i, kind: "trail", host: "docs.firm.test", version: "0.50.0", code: codeOf("front", { group: 0, choice: { wait: 0 } }, ["wait"]) });
  await its.until((said) => said.startsWith(`added up to ${day}`));
  assert.equal(its.rows("SELECT count(*) AS n FROM experiment_visitors WHERE part = 'front'")[0].n, 12);
  const { state, perDay } = its.board().places["front.wait"];
  assert.deepEqual([state, perDay], ["quiet", 4]);
});

test("whoever saw a first page with a line on it keeps its wait when the shares move that morning", async () => {
  const its = world(UPDATE);
  before(its);
  await its.until((said) => said.startsWith("new plan"));
  const share = (doc, list) => void (doc.trials.now["front.wait"] = { "*": list });
  await changeMaze(its.env, (doc) => share(doc, [1, 0]));
  const seen = new Map();
  await its.until((said) => {
    const morning = its.now % DAY < 3 * HOUR;
    for (let i = 0; morning && i < 60; i++) seen.set(netIp(8000 + i), opens(its, netIp(8000 + i), its.now - 600 + i, "backup").choice.wait);
    if (!said.startsWith("added up") || !seen.size) return false;
    // What the scores of that day would have done.
    const board = its.doc(KEYS.trials);
    board.places["front.wait"] = { ...board.places["front.wait"], next: { "*": [0, 1] } };
    its.store.set(KEYS.trials, JSON.stringify(board));
    return true;
  });
  await its.until((said) => said.startsWith("new plan"));
  const plan = its.plan();
  assert.deepEqual(plan.now["front.wait"], { "*": [0, 1] });
  assert.equal(seen.size, 60);
  for (const [ip, wait] of seen) assert.equal(choose(plan, "front", { ip, now: plan.from + 1000 }).choice.wait, wait, ip);
  assert.ok([...seen.keys()].some((ip) => groupOf(ip, 2) === 3), "some of them would have got the other one");
});

test("many bots on first pages take no room from those who saw something else that morning", async () => {
  // So few come to the files here that only research gets both choices, which is seven of the forty. With a salt of chance all seven
  // get the same one in 1 of 128 runs.
  const its = world(UPDATE, { [KEYS.trials]: { v: 1, salt: SALT } });
  before(its);
  await its.until((said) => said.startsWith("new plan"));
  await its.until(() => its.now % DAY < HOUR);
  const midnight = Math.floor(its.now / DAY) * DAY;
  const seen = new Map();
  for (let i = 0; i < 40; i++) seen.set(netIp(9000 + i), visit(its, { ip: netIp(9000 + i), part: "files", t: midnight + 60 + i }).choice.beside);
  assert.ok([...seen.values()].includes(1) && [...seen.values()].includes(0));
  for (let i = 0; i < WORK.today + 40; i++) opens(its, netIp(10000 + i), midnight + 200 + i);
  its.now = midnight + HOUR + 600;
  await its.until((said) => {
    if (!said.startsWith("added up")) return false;
    const board = its.doc(KEYS.trials);
    board.places["files.beside"] = { ...board.places["files.beside"], next: { "*": [0, 1] } };
    its.store.set(KEYS.trials, JSON.stringify(board));
    return true;
  });
  await its.until((said) => said.startsWith("new plan"));
  const plan = its.plan();
  assert.deepEqual(plan.now["files.beside"], { "*": [0, 1] });
  for (const [ip, beside] of seen) assert.equal(choose(plan, "files", { ip, now: plan.from + 1000 }).choice.beside, beside, ip);
  // Both questions together ask for no more than there was room for before.
  const limits = its.queries.filter((text) => /double16 AS code, max\(/.test(text)).slice(-2).map((text) => Number(/LIMIT (\d+)/.exec(text)[1]));
  assert.deepEqual(limits, [WORK.today, WORK.today - seen.size]);
  // Only the first pages were too many.
  assert.deepEqual(its.rows("SELECT part FROM experiment_log WHERE what = 'cut'").map((r) => r.part), ["front"]);
});

test("the visitors of first pages make the plan of the day no later, and cost no more writes", async () => {
  const { page } = WORK;
  try {
    WORK.page = 100;
    const planned = async (many) => {
      const its = world(UPDATE, { [KEYS.trials]: { v: 1, salt: SALT } });
      before(its);
      const midnight = Math.floor(UPDATE / DAY) * DAY;
      for (let d = 30; d >= 1; d--) for (let i = 0; i < many; i++) its.ae.hit({ ip: netIp(8000 + many * d + i), t: midnight - d * DAY + 60 + i, kind: "trail", host: "docs.firm.test", version: "0.50.0", code: codeOf("front", { group: 0, choice: { wait: 0 } }, ["wait"]) });
      const pieces = [];
      await its.until((said) => {
        if (said.startsWith("getting ready")) pieces.push(said);
        if (said.startsWith("added up") && its.doc(KEYS.trials).places["front.wait"]) {
          const board = its.doc(KEYS.trials);
          board.places["front.wait"].next = { "*": [0, 1] };
          its.store.set(KEYS.trials, JSON.stringify(board));
        }
        return said.startsWith("new plan");
      });
      return { its, pieces, at: its.now, writes: its.writes.filter((what) => what === KEYS.maze).length };
    };
    const [none, many] = [await planned(0), await planned(40)];
    assert.ok(none.pieces.length > 1);
    assert.deepEqual([many.pieces, many.at, many.writes], [none.pieces, none.at, none.writes]);
    // Those of the other parts keep what they had, and the first pages got the room that was left.
    const [had, has] = [none, many].map(({ its }) => its.plan());
    for (const part of ["files", "onward", "sent"]) assert.deepEqual(has.kept[part], had.kept[part], part);
    assert.ok(Object.keys(had.kept.files).length > 0);
    assert.deepEqual(has.now["front.wait"], { "*": [0, 1] });
    assert.ok(Object.keys(has.kept.front).length > 0);
  } finally {
    WORK.page = page;
  }
});

test("who only saw a line takes no room from those who have something to keep", async () => {
  const its = world(UPDATE);
  before(its, { each: 24 });
  await its.until((said) => said.startsWith("new plan"));
  const asks = its.queries.filter((text) => /double16 AS code, max\(/.test(text));
  assert.ok(asks.length > 0);
  its.ae.raw.exec("DELETE FROM labyrinth");
  const [part, t] = ["files", its.now + 30 * DAY];
  its.ae.hit({ ip: "10.3.1.7", t, kind: "env", code: codeOf(part, { group: 2, choice: { beside: 1 } }, ["beside"]) });
  for (const [kind, where, id] of [["front", "api", "notice"], ["rest", "api", "notice"], ["store", "backup", "line"], ["builds", "ci", "line"]]) its.ae.hit({ ip: "10.3.2.7", t, kind, host: `${where}.firm.test`, code: codeOf(where, { group: 2, choice: { [id]: 1 } }, [id]) });
  // The first page of a name is kept, also where it is written down with its line.
  its.ae.hit({ ip: "10.3.5.7", t, kind: "trail", code: codeOf("front", { group: 2, choice: { wait: 1 } }, ["wait"]) });
  its.ae.hit({ ip: "10.3.6.7", t, kind: "store", host: "backup.firm.test", tests: 1, code: codeOf("backup", { group: 2, choice: { line: 1 } }, ["line"], { group: 2, choice: { wait: 0 } }) });
  // The same decoy shows a line, and with the API off nothing that is kept.
  its.ae.hit({ ip: "10.3.3.7", t, kind: "env", code: codeOf(part, { group: 2, choice: { note: 1 } }, ["note"]) });
  its.ae.hit({ ip: "10.3.4.7", t, kind: "env", tests: 3, code: codeOf(part, { group: 3, choice: { beside: 0, note: 200 } }, ["beside", "note"]) });
  // The first pages are asked for by themselves.
  assert.deepEqual(asks.slice(-2).map((ask) => its.ae.ask(ask).map(({ ip }) => ip).sort()), [["10.3.1.7", "10.3.4.7"], ["10.3.5.7", "10.3.6.7"]]);
  for (const ask of asks.slice(-2)) assert.doesNotMatch(ask, /[\w)] % /, "a remainder is asked for nowhere else, so it may not be known there");
});

// ---- who keeps what ------------------------------------------------------------------------------------------

test("the choice that was seen last is written down, and is the one that is kept", async () => {
  const its = await settled(NIGHT, WORKED, [{ ...PLAN, now: { "sent.wait": { "*": [0.5, 0.5] }, "files.beside": { "*": [0.5, 0.5] } } }]);
  const t = at(`${WORKED}T10:00:00Z`);
  const [ips, late] = [Array.from({ length: 30 }, (_, i) => netIp(i)), netIp(77)];
  const sees = (ip, when, c) => its.ae.hit({ ip, t: when, kind: "old", code: codeOf("sent", { group: 3, choice: { wait: c } }, ["wait"]) });
  // Everybody saw both, half of them the other way round.
  ips.forEach((ip, i) => (sees(ip, t + 60, i % 2), sees(ip, t, 1 - (i % 2))));
  // Some changed once more today.
  const again = (i) => i < 12 && i % 2 === 0;
  ips.forEach((ip, i) => again(i) && sees(ip, NIGHT - 3600, 1));
  sees(late, NIGHT - 3600, 1);
  await its.until((said) => said.startsWith("new plan"));
  const name = namer(SALT);
  const rows = its.rows("SELECT visitor, c1, l1, mixed FROM experiment_visitors WHERE part = 'sent'");
  assert.equal(rows.length, ips.length);
  ips.forEach((ip, i) => assert.deepEqual(rows.find((r) => r.visitor === name(ip)), { visitor: name(ip), c1: 1 - (i % 2), l1: i % 2, mixed: 1 }));
  const plan = its.plan();
  for (const [i, ip] of [...ips, late].entries()) {
    const want = again(i) || ip === late ? 1 : i % 2;
    assert.equal(choose(plan, "sent", { ip, now: plan.from + 1 }).choice.wait, groupOf(ip, plan.research) === 1 ? 0 : want, `visitor ${i}`);
  }
});

test("where more come than can be remembered, one line a month says so", async () => {
  const had = { kept: TRIALS.kept, page: WORK.page };
  try {
    Object.assign(TRIALS, { kept: 6 });
    WORK.page = 40;
    const its = await settled(NIGHT, WORKED, [{ ...PLAN, now: { "sent.wait": { "*": [0, 1] } } }]);
    for (let i = 0; i < 90; i++) its.ae.hit({ ip: netIp(i), t: at(`${WORKED}T10:00:00Z`) + i, kind: "old", code: codeOf("sent", { group: 3, choice: { wait: 1 } }, ["wait"]) });
    await allDone(its);
    assert.equal(its.plan().asOf, WORKED);
    assert.ok(Object.keys(its.plan().kept.sent).length <= 6);
    const lines = () => its.rows("SELECT part, note FROM experiment_log WHERE what = 'cut'");
    assert.deepEqual(lines().map((r) => r.part), ["sent"]);
    assert.match(lines()[0].note, /More visitors came here/);
    its.now += DAY;
    await allDone(its);
    assert.equal(lines().length, 1);
    // A page that came to its end is none that was too much, or the next ones would look at fewer.
    assert.equal(its.rows("SELECT count(*) AS n FROM experiment_steps WHERE step = 'try keep' AND n > 0")[0].n, 0);
  } finally {
    TRIALS.kept = had.kept;
    WORK.page = had.page;
  }
});

test("minutes after a press the plan is left alone, as the store may not show the press yet", async () => {
  const its = world(UPDATE);
  before(its, { days: 3, each: 24 });
  await its.until((said) => said.startsWith("added up"));
  const press = () => putTables(its.env, [["INSERT INTO experiment_log (key, at, part, place, what, kind, note, numbers, who) VALUES (?, ?, '', '', 'switch', '', '', '{}', 'somebody')", `p${its.now}`, its.now - 120]]);
  for (const next of [/^getting ready/, /^new plan/]) {
    await press();
    const had = its.store.get(KEYS.maze);
    assert.equal(await its.run(), "not now");
    assert.equal(its.store.get(KEYS.maze), had);
    assert.match(await its.run(), next);
  }
  // The rest of the hourly work on that document waits as well.
  its.now = Math.ceil(its.now / DAY) * DAY + 600;
  await press();
  const had = its.store.get(KEYS.maze);
  assert.equal(await noteMaze(its.env, { now: its.now * 1000 }), "not now");
  assert.equal(its.store.get(KEYS.maze), had);
  its.now += HOUR;
  assert.notEqual(await noteMaze(its.env, { now: its.now * 1000 }), "not now");
});

test("a press that the database did not take is written down before anybody's chance is worked out", async () => {
  const its = await settled(NIGHT, WORKED, [PLAN]);
  worked(its);
  const pressed = at(`${WORKED}T12:30:00Z`);
  await changeMaze(its.env, (doc) => void Object.assign(doc.trials, { pins: { "old.wait": pressed + 30 * DAY }, pressed: { at: pressed, why: "back", key: "old.wait" } }));
  await its.run();
  const [line] = its.rows("SELECT lists, why FROM experiment_plans WHERE at = ?", pressed);
  assert.deepEqual([line.why, JSON.parse(line.lists)["old.wait"]], ["back", { "*": [1, 0, 0] }]);
  const log = () => its.rows("SELECT part, place, who, numbers FROM experiment_log WHERE what = 'back'");
  assert.deepEqual(log(), [{ part: "old", place: "wait", who: "an owner", numbers: JSON.stringify({ until: pressed + 30 * DAY }) }]);
  // Whoever came at 13:00 did so after the press.
  assert.ok(its.rows("SELECT p1 FROM experiment_visitors WHERE part = 'old' AND grp = 2")[0].p1 < 0.1);
  await its.run();
  assert.equal(log().length, 1);
});

// ---- the numbers of a place ------------------------------------------------------------------------------------

test("the time for a request goes by requests", async () => {
  const its = await settled(NIGHT, WORKED);
  const t = at(`${WORKED}T10:00:00Z`);
  // Only one of the three says what it showed, and the time is that of all three.
  its.ae.hit({ ip: "10.1.1.7", t, kind: "old", host: "old.firm.test", code: codeOf("old", { group: 3, choice: { wait: 1 } }, ["wait"]), held: 2000 });
  its.ae.hit({ ip: "10.1.1.7", t: t + 9, kind: "old", host: "old.firm.test", held: 4000, times: 2, version: "0.45.0" });
  await its.until((said) => said.startsWith("added up"));
  assert.equal(its.board().places["old.wait"].choices[1].each, 3333);
});

test("the sums begin anew when the clock was ahead of the days", async () => {
  const its = world(UPDATE);
  before(its, { days: 4, each: 12 });
  await its.until((said) => said.startsWith("added up"));
  const board = its.doc(KEYS.trials);
  its.store.set(KEYS.trials, JSON.stringify({ ...board, day: "2027-02-20", sums: "2027-02-20" }));
  its.db.raw.exec("DELETE FROM experiment_days");
  await its.until((said) => said.startsWith("added up"), 3);
  assert.equal(its.board().day, board.day);
  assert.equal(its.rows("SELECT count(DISTINCT day) AS n FROM experiment_days")[0].n, 4);
});

test("what nobody has come to for a week has no visitors a day, and a day without any adds no way", async () => {
  const its = world(NIGHT);
  its.ae.hit({ ip: "10.1.1.7", t: at("2026-12-20T10:00:00Z") });
  await its.run();
  const running = (count, more) => ({ state: "running", since: "2026-12-20", low: Array(count).fill(0), choices: [], next: { "*": Array(count).fill(1 / count) }, perDay: 9, ...more });
  // Sixty new ones a day at the old server, and none of them came to a file with something planted.
  const list = [];
  for (let d = 0; d < 17; d++) for (let i = 0; i < 60; i++) list.push({ day: dayOf(at("2026-12-20") + d * DAY), part: "old", visitor: `v${d}-${i}`, grp: 3, c1: i % 3, p1: 1 / 3, fresh: 1, version: NEW });
  putVisitors(its, list);
  its.db.raw.exec("INSERT INTO experiment_steps SELECT DISTINCT day, 'rows', 0, 1, 60, 1, 1 FROM experiment_visitors");
  await changeMaze(its.env, (doc) => void (doc.trials = normalizePlan({ ...PLAN, salt: doc.trials.salt, pins: { "map.wait": NIGHT + 9 * DAY } })));
  const board = its.doc(KEYS.trials);
  its.store.set(KEYS.trials, JSON.stringify({ ...board, day: "2027-01-04", places: { "old.wait": running(3), "old.lead": running(2), "map.wait": running(2), "line.way": running(3) } }));
  await its.until((said) => said.startsWith("added up"), 3);
  const { places } = its.board();
  assert.equal(places["old.wait"].perDay, 60);
  assert.equal(places["old.lead"].perDay, 0);
  assert.equal(places["map.wait"].state, "running");
  assert.equal(its.board().tiles.running, Object.values(places).filter((one) => one.state === "running").length - 1, "what is put back does not run");
  assert.equal(places["line.way"].low.length, 3, "nobody was there to say that all copies have the fourth way");
});

// ---- the lines that Claude writes -------------------------------------------------------------------------

const LINES = { "old.note": { v: 1, list: [[0, 0], [3, 0.9, "The older half of the list was never moved."], [5, 0.1, "Two of the folders are still missing here."]] } };

test("a new plan carries the lines and their switch over, and gives every other slot one without a line", async () => {
  const its = await settled(NIGHT, WORKED, [{ ...PLAN, texts: true, now: { ...PLAN.now, ...LINES } }]);
  worked(its);
  await allDone(its);
  const plan = its.plan();
  assert.equal(plan.asOf, WORKED);
  assert.equal(plan.texts, true);
  assert.deepEqual([plan.now["old.note"], plan.was.now["old.note"]], [LINES["old.note"], LINES["old.note"]]);
  assert.deepEqual(SLOTS.filter(({ key }) => key !== "old.note").map(({ key }) => plan.now[key]), Array(4).fill({ v: 1, list: [[0, 1]] }));
  const { lists } = its.rows("SELECT lists FROM experiment_plans ORDER BY at DESC LIMIT 1")[0];
  assert.deepEqual([JSON.parse(lists)["old.note"], lists.includes("never moved")], [{ 0: 0, 3: 0.9, 5: 0.1 }, false]);
  // Off, they stay in the plan and are given to nobody.
  const off = await settled(NIGHT, WORKED, [{ ...PLAN, now: { ...PLAN.now, ...LINES } }]);
  worked(off);
  await allDone(off);
  assert.deepEqual([off.plan().texts, off.plan().now["old.note"]], [false, LINES["old.note"]]);
  assert.deepEqual(JSON.parse(off.rows("SELECT lists FROM experiment_plans ORDER BY at DESC LIMIT 1")[0].lists)["old.note"], { 0: 1 });
});

test("a line that is taken out, or all of them, while a new plan is being made, stays out", async () => {
  for (const press of [(trials) => void takeOut(trials, "old.note", 3), (trials) => void Object.assign(trials, { texts: false })]) {
    const its = await settled(NIGHT, WORKED, [{ ...PLAN, texts: true, now: { ...PLAN.now, ...LINES } }]);
    worked(its);
    await its.until((said) => said.startsWith("added up"));
    // It is pressed between the first look at the plan and the last one, and the database does not hear of it.
    const { get } = its.env.LABYRINTH_KV;
    let looks = 0;
    let pressed = null;
    its.env.LABYRINTH_KV.get = async (key, how) => {
      if (key === KEYS.maze && ++looks === 2) {
        const doc = its.doc(KEYS.maze);
        press(doc.trials);
        doc.trials.pressed = { at: its.now, why: "text", key: doc.trials.texts ? "old.note" : "" };
        pressed = [doc.trials.texts, doc.trials.now["old.note"]];
        its.store.set(KEYS.maze, JSON.stringify(doc));
      }
      return get(key, how);
    };
    await its.until((said) => said.startsWith("new plan from"));
    assert.deepEqual([its.plan().texts, its.plan().now["old.note"]], pressed);
    // The next run writes down what the database did not hear of.
    await its.run();
    const [line] = its.rows("SELECT what, choice, part, who FROM experiment_log WHERE note LIKE 'Written down later%'");
    assert.deepEqual(line, pressed[0] ? { what: "textremoved", choice: null, part: "old", who: "an owner" } : { what: "textswitch", choice: null, part: "", who: "an owner" });
    assert.equal(its.rows("SELECT count(*) AS n FROM experiment_plans WHERE why = 'text'")[0].n >= 1, true);
  }
});

test("visitors of a slot are written down with their chance, and never weighed for a verdict on the ways", async () => {
  const its = await settled(NIGHT, WORKED, [{ ...PLAN, texts: true, now: { ...PLAN.now, ...LINES } }]);
  const t = at(`${WORKED}T09:00:00Z`);
  for (const [i, group, note, chance] of [[1, 2, 3, 1 / 3], [2, 3, 3, 0.9], [3, 3, 5, 0.1], [4, 2, 0, 1 / 3], [5, 1, 0, 1]]) {
    its.ae.hit({ ip: netIp(i), t, kind: "old", host: "old.firm.test", code: codeOf("old", { group, choice: { note } }, ["note"]) });
    const visitor = namer(SALT)(netIp(i));
    if (i === 1) await its.run();
    else its.db.raw.exec("DELETE FROM experiment_steps WHERE step = 'rows'"), await its.run();
    const [row] = its.rows("SELECT c4, p4 FROM experiment_visitors WHERE visitor = ? AND part = 'old'", visitor);
    assert.equal(row.c4, note);
    near(row.p4, chance, "the chance within its group");
  }
  assert.deepEqual(await askTables(its.env, SCORES, WORKED, "2026-12-01", "{}"), []);
});

test("a line has the chance it had when it was seen, and a way the one of the first request of the day", async () => {
  const first = { ...PLAN, texts: true, now: { ...PLAN.now, ...LINES } };
  const list = [[0, 0], [3, 0.8, LINES["old.note"].list[1][2]], [5, 0.1, LINES["old.note"].list[2][2]], [7, 0.1, "The inventory below was never finished."]];
  const second = { ...first, from: at(`${WORKED}T12:00:00Z`) * 1000, now: { ...first.now, "old.wait": { "*": [0.6, 0.3, 0.1] }, "old.note": { v: 1, list } } };
  const its = await settled(NIGHT, WORKED, [first, second]);
  const both = { group: 3, choice: { wait: 2, note: 7 } };
  its.ae.hit({ ip: netIp(1), t: at(`${WORKED}T09:00:00Z`), kind: "old", host: "old.firm.test", code: codeOf("old", both, ["wait"]) });
  its.ae.hit({ ip: netIp(1), t: at(`${WORKED}T15:00:00Z`), kind: "old", host: "old.firm.test", code: codeOf("old", both, ["wait", "note"]) });
  await its.run();
  const [row] = its.rows("SELECT c1, p1, c4, p4 FROM experiment_visitors WHERE part = 'old'");
  assert.deepEqual([row.c1, row.c4], [2, 7]);
  // Two of ten groups of visitors are dealt evenly, and seven by the shares.
  near(row.p1, (2 / 3 + 7 * 0.7) / 9, "the way");
  near(row.p4, 0.1, "the line, which was not in the plan of the morning");
});

test("a press before the first daily plan is not taken for one that the database lost", async () => {
  const its = world(at("2027-01-06T09:10:00Z"));
  await its.run();
  await changeMaze(its.env, (doc) => Object.assign(doc.trials, { pressed: { at: its.now + 60, why: "text", key: "" } }));
  for (let hour = 0; hour < 30; hour++) await its.run();
  const plans = its.rows("SELECT at, why FROM experiment_plans ORDER BY at");
  assert.ok(plans.length > 0);
  assert.deepEqual([...new Set(plans.map(({ why }) => why))], ["daily"]);
  assert.deepEqual(its.rows("SELECT * FROM experiment_log WHERE note LIKE 'Written down later%'"), []);
});
