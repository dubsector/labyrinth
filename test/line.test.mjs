// The waiting line, and what every module of the maze shares: the memory of who
// asks, the limits, the variants and what is learned from them.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { LINE_CHECKS, LINE_TEXTS, LINE_WAYS, NEARLY, inLine, placesOf } from "../src/line.js";
import { plainWords } from "./plain-words.mjs";
import { MEMORY, noteVisit, visitsOf, clearOld, sumsOf } from "../src/memory.js";
import { LEARN, learnShares, pickVariant } from "../src/variants.js";
import { MAZE, moduleAt, normalizeMaze, openMaze } from "../src/maze.js";
import { noteMaze } from "../src/maze-day.js";
import { companyKey } from "../src/daedalus.js";
import { SWITCHED } from "../src/world.js";
import { sealFor, TEST_HEADER } from "../src/selftest.js";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const DAY = 86400000;
const START = "/api/v1/export/invoices.csv";
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }],
};
const SITES = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, daedalus: 1 }, { host: "plain.test", name: "", at: 1, minotaur: true, api: true }] };
console.log = () => {};
plainWords(LINE_TEXTS, { NEARLY });
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
const wait = (ms) => mock.timers.setTime(Date.now() + ms);
test.beforeEach(() => (forget(), mock.timers.setTime(TUESDAY)));

function d1() {
  const db = new DatabaseSync(":memory:");
  const count = { reads: 0, writes: 0 };
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => (count.reads++, { results: db.prepare(text).all(...args) }),
    first: async () => (count.writes++, db.prepare(text).get(...args) || null),
    run: async () => (count.writes++, { meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, count, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}
const DOWN = { prepare: () => ({ bind: () => ({ all: async () => { throw new Error("over the limit"); }, run: async () => { throw new Error("over the limit"); }, first: async () => { throw new Error("over the limit"); } }) }) };
const only = (rows) => rows.filter((r) => r.part === "line");

// One made-up company with a database of its own.
function firm({ db = d1(), docs = {}, story = STORY, more = {} } = {}) {
  const rows = [];
  const ask = async (path, { host = "firm.test", ip = "203.0.113.9", method = "GET", headers = {}, body } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db, ...more,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? SITES : docs[key] || null) },
    };
    const sent = body === undefined ? {} : { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story }).fetch(new Request(`https://${host}${path}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...sent, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows.at(-1);
    return { status: res.status, text, headers: res.headers, none: text === "the site", json: () => JSON.parse(text), row, said: row ? row.blobs[19] : "" };
  };
  return { ask, rows, db };
}

test("a line of 20 looks that gets better, falls back twice and ends for the day", async () => {
  const { ask, rows } = firm();
  const first = await ask(START);
  const { id, position, status_url: at, retry_after: again } = first.json();
  assert.deepEqual([first.status, at, again, first.headers.get("retry-after"), first.headers.get("location")], [202, `/api/v1/queue/${id}`, 30, "30", at]);
  assert.match(first.json().message, /^Queued\. You are number \d+\.$/);
  const seen = [position];
  const said = [];
  for (let i = 1; i <= LINE_CHECKS; i++) {
    wait(31000);
    const got = await ask(at);
    assert.equal(got.status, 200);
    said.push(got.json().message);
    seen.push(got.json().position ?? 0);
  }
  const back = said.findIndex((s) => s.startsWith("The worker was restarted."));
  assert.ok(back > 1 && back < 10 && seen[back + 1] > position, "it goes far back once");
  for (let i = 1; i < 18; i++) if (i !== back + 1) assert.ok(seen[i] < seen[i - 1] && seen[i] > 0, `look ${i}: ${seen}`);
  assert.deepEqual(said.slice(17), ["Preparing the file, 96 percent.", "The storage was full. Queued again, you are number 3.", "You are number 2."]);
  // Asking for another one in between shows the same one.
  wait(31000);
  const end = await ask(at);
  assert.deepEqual([end.status, end.json().error], [503, "Exports are down for maintenance until tomorrow."]);
  for (const hours of [1, 22]) {
    wait(hours * 3600000);
    for (const path of [START, `${START}?again=1`, at]) assert.equal((await ask(path)).status, 503, `${path}, ${hours} hours on`);
  }
  assert.ok(rows.every((r) => r.blobs[1] === "queue" && /^(maze:line:[1-4])?$/.test(r.blobs[10]) && r.blobs[19].split("|")[1] === "line"));
  assert.match(rows[1].blobs[10], /^maze:line:[1-4]$/);
  assert.match(rows[1].blobs[19], /^GET\|line\|look 1 of 20, number \d+\|queue$/);

  // The day after, it is told what became of it, and starts again.
  wait(2 * 3600000);
  const later = (await ask(START)).json();
  assert.deepEqual([later.id, later.state, later.message, later.question], [id, "cancelled", `Your export ${id} was cancelled by maintenance. You were number 2.`, "Queue it again?"]);
  const anew = await ask(later.again_url);
  assert.equal(anew.status, 202);
  assert.notEqual(anew.json().id, id);
});

test("one left alone for a day is cancelled too, and its place is remembered", async () => {
  const { ask } = firm();
  const { status_url: at, id } = (await ask(START)).json();
  wait(30000);
  const { position } = (await ask(at)).json();
  assert.equal((await ask(START)).json().message, `Already queued. You are number ${position}.`);
  wait(3 * DAY);
  assert.equal((await ask(at)).json().message, `Your export ${id} was cancelled by maintenance. You were number ${position}.`);
  // Whoever does not take the hint gets a new one all the same.
  assert.match((await ask(START)).json().message, /^Queued\./);
});

test("early looks are written down, and nobody sees the line of another", async () => {
  const { ask } = firm();
  const { status_url: at, id } = (await ask(START)).json();
  wait(3000);
  assert.match((await ask(at)).said, /look 1 of 20, number \d+, early/);
  const others = await ask(`/api/v1/queue/${id === 1234 ? 1235 : 1234}`);
  assert.deepEqual([others.status, others.json().error], [404, "This export is not in the line."]);
  // One that was given out to another address is taken as its own there.
  const other = await ask(at, { ip: "198.51.100.8" });
  assert.equal(other.status, 200);
  assert.match(other.json().message, /^You are number/);
  for (const path of ["/api/v1/queue", "/api/v1/queue/", "/api/v1/queue/12", "/api/v1/queue/0123", "/api/v1/queue/99999", `${at}/x`, "/api/v1/export/orders.csv", "/portal/export/12"]) assert.ok((await ask(path)).none, path);
});

test("a HEAD only looks", async () => {
  const { ask, db } = firm();
  assert.equal((await ask(START, { method: "HEAD" })).status, 202);
  assert.equal(db.count.writes, 3, "only the tables were made");
  assert.match((await ask(START)).json().message, /^Queued\./);
});

test("the portal shows the same line behind its sign-in", async () => {
  const { ask } = firm();
  assert.equal((await ask("/portal/export")).headers.get("location"), "/portal");
  const { test_customer: username, test_password: password } = (await ask("/api/config")).json().portal;
  const cookie = (await ask("/portal", { method: "POST", body: new URLSearchParams({ username, password }).toString() })).headers.get("set-cookie").split(";")[0];
  assert.match((await ask("/portal/invoices", { headers: { cookie } })).text, /<a href="\/portal\/export">Export all invoices<\/a>/);
  assert.doesNotMatch((await ask("/portal/orders", { headers: { cookie } })).text, /portal\/export"/);
  const page = await ask("/portal/export", { headers: { cookie } });
  const [, at, id] = /<a href="(\/portal\/export\/(\d{4}))">Check again<\/a> in 30 seconds\./.exec(page.text);
  assert.match(page.text, /<p>Queued\. You are number \d+\.<\/p>/);
  assert.equal(page.headers.get("refresh"), `30; url=${at}`);
  assert.match((await ask(at, { headers: { cookie } })).text, /You are number \d+\./);
  assert.equal((await ask(START)).json().id, Number(id), "and the API says the same");
  wait(2 * DAY);
  const again = (await ask("/api/config")).json().portal;
  const fresh = (await ask("/portal", { method: "POST", body: new URLSearchParams({ username: again.test_customer, password: again.test_password }).toString() })).headers.get("set-cookie").split(";")[0];
  const back = await ask("/portal/export", { headers: { cookie: fresh } });
  assert.match(back.text, /was cancelled by maintenance\. You were number \d+\.<\/p>\n<p>Queue it again\? <a href="\/portal\/export\?again=1">/);
  assert.equal(back.headers.get("refresh"), null);
});

test("off, or on a site that is no company, nothing is there and nothing points to it", async () => {
  assert.ok(MAZE.every((id) => SWITCHED.includes(id)));
  const paths = [START, "/api/v1/queue/4021", "/portal/export"];
  for (const off of [["line"], ["api", "portal"]]) {
    const { ask, db } = firm({ story: { ...STORY, off } });
    for (const path of paths) assert.ok((await ask(path)).none, `${path} with ${off} off`);
    if (off[0] === "line") {
      for (const path of ["/openapi.json", "/swagger/", "/swagger.yaml"]) assert.doesNotMatch((await ask(path)).text, /queue|export\/invoices/, path);
      assert.throws(() => db.db.prepare("SELECT 1 FROM maze_visits"), /no such table/, "and nobody is looked up");
    }
  }
  const plain = firm({ story: null });
  for (const path of paths) assert.ok((await plain.ask(path, { host: "plain.test" })).none, path);
  assert.doesNotMatch((await plain.ask("/openapi.json", { host: "plain.test" })).text, /queue/);
  assert.match((await firm().ask("/openapi.json")).text, /"\/export\/invoices\.csv"[^]*"\/queue\/\{id\}"/);
});

test("150 requests a day and no more, over all modules, and the count is the database's", async () => {
  const { ask, db } = firm();
  await ask(START);
  db.db.prepare("UPDATE maze_visits SET today = ?").run(MEMORY.perDay - 1);
  assert.equal((await ask(START)).status, 202);
  assert.equal((await ask(START)).status, 503);
  wait(3600000);
  assert.equal((await ask(START)).status, 503, "and it stays so");
  // Another module's requests count as well.
  const two = firm();
  await two.ask(START);
  two.db.db.prepare("UPDATE maze_visits SET part = 'other', today = 150").run();
  assert.equal((await two.ask(START)).status, 503);
  // Several at once are all counted.
  const many = firm();
  await many.ask(START);
  await Promise.all(Array.from({ length: 9 }, () => many.ask(START)));
  assert.equal(many.db.db.prepare("SELECT n, today FROM maze_visits").get().today, 10);
});

test("a request reads once and writes once at most, and other traffic does neither", async () => {
  const { ask, db } = firm();
  await ask(START);
  const before = { ...db.count };
  await ask(START);
  assert.deepEqual([db.count.reads - before.reads, db.count.writes - before.writes], [1, 1]);
  const plan = db.db.prepare("EXPLAIN QUERY PLAN SELECT part FROM maze_visits WHERE who = 'x'").all().map((r) => r.detail).join();
  assert.match(plan, /SEARCH .*PRIMARY KEY/);
  assert.equal(moduleAt("/api/v1/invoices"), "");
});

test("no new visitors once 60 in 100 of the day's requests are gone", async () => {
  const docs = {};
  const { ask } = firm({ docs });
  const { status_url: at } = (await ask(START)).json();
  docs[KEYS.usage] = { v: 1, day: "2026-12-29", share: 0.61 };
  wait(6 * 60000);
  assert.ok((await ask(START, { ip: "198.51.100.8" })).none, "a new one finds nothing");
  assert.equal((await ask(at)).status, 200, "and one that is in the line goes on");
  docs[KEYS.usage] = { v: 1, day: "2026-12-28", share: 0.9 };
  wait(6 * 60000);
  assert.equal((await ask(START, { ip: "198.51.100.8" })).status, 202, "yesterday does not count");
});

test("without a database, or with one that fails, it answers all the same and still ends", async () => {
  for (const db of [undefined, DOWN]) {
    forget();
    const { ask } = firm({ more: { LABYRINTH_DB: db } });
    const { status_url: at } = (await ask(START)).json();
    for (let i = 0; i < LINE_CHECKS; i++) assert.equal((await ask(at)).status, 200);
    assert.equal((await ask(at)).status, 503);
  }
});

test("the owner's own test is remembered, but nothing is learned from it", async () => {
  const key = "t".repeat(40);
  const { ask, db, rows } = firm({ more: { LABYRINTH_TEST_KEY: key } });
  await ask(START, { headers: { [TEST_HEADER]: await sealFor(key, "firm.test") } });
  assert.equal(rows.length, 0);
  assert.equal(db.db.prepare("SELECT bot FROM maze_visits").get().bot, "");
  assert.deepEqual(await sumsOf({ LABYRINTH_DB: db }, TUESDAY / 1000), []);
  // Nor from what the same visitor did without the seal. Others count as before.
  const env = { LABYRINTH_DB: db }, [{ who }] = db.db.prepare("SELECT who FROM maze_visits").all();
  for (const one of [who, "somebody else"]) await noteVisit(env, { who: one, part: "map", bot: "Claims to be a browser", variant: 1, state: {}, now: TUESDAY / 1000 });
  assert.deepEqual((await sumsOf(env, TUESDAY / 1000)).map((r) => [r.part, r.visitors]), [["map", 1]]);
});

test("the places fit every variant, whoever asks, and are more on a Monday", () => {
  const monday = (TUESDAY - DAY) / 1000;
  for (const way of LINE_WAYS) for (let i = 0; i < 300; i++) {
    const [usual, busy] = [TUESDAY / 1000, monday].map((at) => placesOf(SEED, `who${i}`, 1000 + i, way, at));
    for (const places of [usual, busy]) {
      assert.equal(places.length, LINE_CHECKS + 1);
      assert.ok(places.every((p) => Number.isInteger(p) && p > 0), String(places));
      for (let s = 1; s < 18; s++) assert.ok(s === way.back ? places[s] > places[0] : places[s] < places[s - 1], `${places} at ${s}`);
    }
    assert.ok(busy[0] > usual[0]);
    assert.ok(way.holdMs >= 3000 && way.holdMs <= 30000);
  }
  // What is remembered may be damaged.
  for (const state of [{}, { id: "4021" }, { id: 4021, step: 99, began: 1 }, { id: 5, step: 1, began: 1 }]) assert.equal(inLine({ now: TUESDAY / 1000, who: "a", variant: 0, row: { state, at: 1 } }, { secret: SEED }).state, "queued");
});

test("variants: even at first, by campaign in turn, and by what was learned", async () => {
  const pick = (more) => Array.from({ length: 4000 }, (_, i) => pickVariant({ part: "line", count: 4, who: `w${i}`, bot: "Nmap", ...more })).reduce((n, v) => (n[v]++, n), [0, 0, 0, 0]);
  for (const n of pick()) assert.ok(n > 850 && n < 1150, "about a quarter each");
  const [best, ...rest] = pick({ shares: { line: { Nmap: [0.7, 0.1, 0.1, 0.1] } } });
  assert.ok(best > 2650 && best < 2950 && rest.every((n) => n > 300 && n < 500));
  // Shares outside the limits are not used, whoever wrote them.
  for (const bad of [[1, 0, 0, 0], [0.8, 0.1, 0.05, 0.05], [0.5, 0.5], "x", [NaN, 0.4, 0.3, 0.3]]) for (const n of pick({ shares: { line: { Nmap: bad } } })) assert.ok(n > 850 && n < 1150);

  const ips = ["203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4"];
  const { ask, db } = firm({ docs: { [KEYS.maze]: { v: 1, day: 1, groups: Object.fromEntries(ips.map((ip) => [ip, 7])) } } });
  for (const ip of ips) await ask(START, { ip });
  assert.deepEqual(db.db.prepare("SELECT variant FROM maze_visits ORDER BY variant").all().map((r) => r.variant), [0, 1, 2, 3], "no two of a campaign get the same while another is unused");
  await ask(START, { ip: ips[0] });
  assert.equal(db.db.prepare("SELECT n FROM maze_groups").get().n, 4, "each keeps the one it has");
});

test("learning stays inside its limits, whatever the numbers say", () => {
  const row = (variant, visitors, ms, n, bot = "Nmap", part = "line") => ({ part, bot, variant, visitors, ms, n });
  const four = (visitors) => [0, 1, 2, 3].map((v) => row(v, visitors, 1000 * (v === 2 ? 90 : 10), 10));
  assert.deepEqual(learnShares(four(30), { line: 4 }), { line: { Nmap: [0.1, 0.1, 0.7, 0.1] } });
  assert.deepEqual(learnShares(four(29), { line: 4 }), {}, "too few have seen them");
  assert.deepEqual(learnShares(four(30).slice(1), { line: 4 }), {}, "one was never seen");
  assert.deepEqual(learnShares([...four(30), row(9, 900, 1e12, 1), row(0, 900, 1e12, 1, "x", "other")], { line: 4 }).line.Nmap, [0.1, 0.1, 0.7, 0.1]);
  for (const wild of [0, 1e15]) for (const bots of learnShares([0, 1, 2].map((v) => row(v, 1e6, v ? wild : 5, 1)), { line: 3 }).line.Nmap) assert.ok(bots >= LEARN.floor && bots <= LEARN.best);
});

test("old visitors go, and there are never too many", async () => {
  const db = d1();
  const env = { LABYRINTH_DB: db };
  const now = TUESDAY / 1000;
  await visitsOf(env, "x");
  const put = db.db.prepare("INSERT INTO maze_visits VALUES (?, 'line', 'Nmap', 0, ?, 1, 0, 1, 1, '{}')");
  db.db.exec("BEGIN");
  for (let i = 0; i < 5200; i++) put.run(`w${i}`, now - i);
  put.run("old", now - 31 * 86400);
  db.db.exec("COMMIT");
  await clearOld(env, now);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM maze_visits").get().n, MEMORY.rows);
  assert.ok(db.db.prepare("SELECT 1 FROM maze_visits WHERE who = 'w0'").get(), "the newest stay");
  // Time between two requests counts as held, up to ten minutes.
  for (const at of [now, now + 40, now + 90000]) await noteVisit(env, { who: "m", part: "line", bot: "Nmap", variant: 1, state: {}, now: at });
  assert.deepEqual({ ...db.db.prepare("SELECT n, ms, today FROM maze_visits WHERE who = 'm'").get() }, { n: 3, ms: 640000, today: 1 });
});

test("once a day it learns, and a domain that is listed is switched off until the owner says so", async () => {
  const db = d1();
  const store = new Map(Object.entries({
    [KEYS.sites]: SITES,
    [companyKey("firm.test")]: { v: 1, host: "firm.test", story: { ...STORY, off: ["mail"] }, pages: { "/": "x" } },
    [KEYS.companies]: { v: 1, companies: { "firm.test": { host: "firm.test", off: ["mail"] } } },
    [KEYS.gangs]: { v: 1, gangs: [{ id: 3, members: { "203.0.113.9": 5 } }] },
  }).map(([k, v]) => [k, JSON.stringify(v)]));
  const writes = [];
  const env = { LABYRINTH_DB: db, LABYRINTH_KV: { get: async (k, how) => (store.has(k) ? (how ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => (writes.push(k), void store.set(k, v)) } };
  await visitsOf(env, "x");
  const put = db.db.prepare("INSERT INTO maze_visits VALUES (?, 'line', 'Nmap', ?, ?, 10, ?, 1, 1, '{}')");
  for (let i = 0; i < 120; i++) put.run(`w${i}`, i % 4, TUESDAY / 1000 - i, i % 4 === 1 ? 900000 : 1000);
  const run = () => noteMaze(env, { now: Date.now() });
  const kept = (key) => JSON.parse(store.get(key));
  assert.equal(await run(), "1 kinds of bot learned");
  assert.deepEqual([kept(KEYS.maze).shares, kept(KEYS.maze).groups], [{ line: { Nmap: [0.1, 0.7, 0.1, 0.1] } }, { "203.0.113.9": 3 }]);
  wait(3600000);
  assert.equal(await run(), "nothing new");
  assert.deepEqual(writes, [KEYS.maze], "one write a day");

  store.set(KEYS.flags, JSON.stringify({ v: 1, sites: { "firm.test": { at: 1, asked: ["cloudflare"], on: ["cloudflare"] } } }));
  assert.match(await run(), /switched off at firm\.test/);
  assert.deepEqual([kept(companyKey("firm.test")).story.off, kept(KEYS.companies).companies["firm.test"].off], [["mail", ...MAZE], ["mail", ...MAZE]]);
  // The owner's word counts, listed or not.
  store.set(companyKey("firm.test"), JSON.stringify({ v: 1, host: "firm.test", story: STORY }));
  assert.equal(await run(), "nothing new");
  store.delete(KEYS.flags);
  await run();
  assert.equal(kept(companyKey("firm.test")).story.off, undefined, "off the list, nothing is switched on or off");
  assert.deepEqual(kept(KEYS.maze).flagged, {});
  assert.equal(await noteMaze({ LABYRINTH_KV: { get: async () => null } }, {}), "no company");
});

test("a damaged document costs nothing", async () => {
  for (const doc of [null, 5, "x", [], { shares: 5, groups: [], flagged: "x" }, { shares: { line: null, other: {} }, groups: { a: "x", b: -1 } }]) {
    const got = normalizeMaze(doc);
    assert.deepEqual([got.groups, got.flagged], [{}, {}]);
    assert.ok(Object.keys(got.shares).every((id) => id === "line"));
  }
  const visit = await openMaze({}, { part: "line", secret: SEED, host: "firm.test", ip: "" });
  assert.equal(await visit.save(), "nothing to save");
});
