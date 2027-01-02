// Whether what the dashboard does by itself is noticed when it stops: how a run is written
// down, what counts as wrong, what is told and what the page shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { JOBS, OFTEN, labyrinthScheduled } from "../src/index.js";
import { CHECKS, judge, watched, wrongNow } from "../src/runs.js";
import { moved, normalizeHealth, noteHealth, readRuns, sickRuns, stateOf, tellHealth } from "../src/health.js";
import { drawHealth, healthNow } from "../src/health-page.js";
import { normalizeAlerts } from "../src/alerts.js";
import { heading } from "../src/shell.js";
import { titled } from "../src/settings.js";
import { KEYS } from "../src/store.js";

const H = 3600;
const T = Date.UTC(2026, 11, 27, 12) / 1000;
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
function envOf(docs = {}, more = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  let writes = 0;
  return { LABYRINTH_ROLE: "dashboard", LABYRINTH_DB: d1(), LABYRINTH_KV: { store, writes: () => writes, get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, text) => void (writes++, store.set(key, String(text))) }, ...more };
}
async function quietly(work) {
  const log = console.log;
  const said = [];
  console.log = (...parts) => said.push(parts.join(" "));
  try {
    return { got: await work(), said };
  } finally {
    console.log = log;
  }
}
const run = (env, name, what, at) => watched(env, name, async () => { if (what instanceof Error) throw what; return what; }, at * 1000).catch(() => "threw");
const fail = new Error("SQL 422: recursion limit exceeded");

test("what a piece says about itself is good, bad, off, or not its hour", () => {
  for (const [said, state] of [
    ["15 bots, 102 addresses checked", "good"], ["ok - bait: 12 paths worth trapping", "good"], ["saved 2026-12-26: 4579 probes", "good"], ["works", "good"], ["0 of 3 sorted", "good"],
    ["not done - What is stored could not be read", "bad"], ["failed: list 503", "bad"], ["refused", "bad"], ["Cloudflare did not answer", "bad"], ["failed: asked about 3, about $0.10", "bad"], ["ok - research: failed: asked about 3", "bad"], ["no answer", "bad"],
    ["switched off", "off"], ["skipped", "off"], ["no Claude key set, skipped", "off"], ["no company", "off"], ["The limit is reached. Skipped", "off"],
    ["not due", "quiet"], ["not now", "quiet"], ["ok - Today's run is finished.", "quiet"], ["once a day is enough by now", "quiet"], ["ok - pacing: pacing is switched off", "quiet"], ["nothing new", "good"], ["no new names", "good"],
  ]) assert.equal(judge(said), state, said);
});

test("a run is written down, and the piece goes on without a database or with a broken one", async () => {
  const env = envOf();
  assert.equal(await run(env, "known bots", "15 bots", T), "15 bots");
  assert.deepEqual({ ...(await readRuns(env)).get("known bots") }, { name: "known bots", began: T, ended: T, good: T, bad: 0, state: "good", note: "15 bots", error: "" });
  assert.equal(await run(env, "known bots", fail, T + H), "threw");
  await run(env, "known bots", "not due", T + 2 * H);
  const row = (await readRuns(env)).get("known bots");
  assert.deepEqual([row.good, row.bad, row.state, row.note, row.error], [T, 1, "bad", "15 bots", fail.message], "an hour that is not its own mends nothing");
  await run(env, "known bots", "16 bots", T + 3 * H);
  assert.deepEqual([(await readRuns(env)).get("known bots").bad, (await readRuns(env)).get("known bots").error], [0, ""]);
  // Two failures weeks apart are not two in a row.
  await run(env, "maze", fail, T);
  await run(env, "maze", "nothing new", T + H);
  assert.equal((await readRuns(env)).get("maze").bad, 0);
  await run(env, "somebody else's", "x", T);
  assert.equal((await readRuns(env)).size, 2);
  const broken = { LABYRINTH_DB: { prepare: () => { throw new Error("D1 is down"); } } };
  assert.equal((await quietly(() => run(broken, "known bots", "15 bots", T))).got, "15 bots");
  assert.equal(await run({}, "known bots", "15 bots", T), "15 bots");
});

test("wrong is what failed twice, once where three hours lie between, or did not run", async () => {
  const at = async (name, steps, now) => {
    const env = envOf();
    for (const [what, t] of steps) await run(env, name, what, t);
    return stateOf(name, (await readRuns(env)).get(name), now);
  };
  assert.equal(await at("known bots", [["ok", T]], T + 60), "good");
  assert.equal(await at("known bots", [["ok", T], [fail, T + H]], T + H + 60), "once");
  assert.equal(await at("known bots", [["ok", T], [fail, T + H], [fail, T + 2 * H]], T + 2 * H + 60), "bad");
  assert.equal(await at("campaigns", [["ok", T], [fail, T + 3 * H]], T + 3 * H + 60), "bad");
  assert.equal(await at("cisa", [["ok", T], [fail, T + H]], T + H + 60), "once");
  assert.equal(await at("known bots", [["ok", T]], T + 3 * H), "late");
  assert.equal(await at("campaigns", [["ok", T]], T + 3 * H), "good");
  assert.equal(await at("sorted", [["switched off", T]], T + 60), "off");
  assert.equal(await at("cisa", [["not due", T]], T + 60), "new");
  // Out of computing time: it began and never said another word.
  const env = envOf();
  await run(env, "campaigns", "27 known", T);
  await quietly(() => { watched(env, "campaigns", () => new Promise(() => {}), (T + 3 * H) * 1000); return new Promise((r) => setTimeout(r, 20)); });
  const cut = (await readRuns(env)).get("campaigns");
  assert.deepEqual([stateOf("campaigns", cut, T + 3 * H + 60), stateOf("campaigns", cut, T + 3 * H + 1800)], ["good", "bad"]);
  assert.match(sickRuns(await readRuns(env), T + 3 * H + 1800)[0].about, /stopped partway/);
  await run(env, "campaigns", fail, T + 6 * H);
  assert.equal((await readRuns(env)).get("campaigns").bad, 2);
});

test("experiments that were stopped partway are one thing, and not the fake company as well", async () => {
  const env = envOf();
  for (const name of ["maze", "experiments"]) await run(env, name, "ok", T);
  const stop = (name, at) => quietly(() => { watched(env, name, () => new Promise(() => {}), at * 1000); return new Promise((r) => setTimeout(r, 20)); });
  const ids = async (at) => sickRuns(await readRuns(env), at).map((one) => one.id);
  await run(env, "experiments", "ok", T + H);
  // One time can be chance.
  for (const hour of [1, 2]) await stop("maze", T + hour * H);
  assert.deepEqual(await ids(T + 2 * H + 1800), ["run:maze"]);
  for (const hour of [2, 3]) await stop("experiments", T + hour * H + 1);
  await stop("maze", T + 3 * H);
  assert.deepEqual(await ids(T + 3 * H + 1800), ["run:experiments"]);
});

test("when nothing at all runs any more, that is one thing", async () => {
  const env = envOf();
  for (const name of ["known bots", "badges", "campaigns"]) await run(env, name, "ok", T);
  const sick = sickRuns(await readRuns(env), T + 6 * H);
  assert.deepEqual([sick.length, sick[0].id], [1, "all"]);
  assert.deepEqual([wrongNow({ at: T, open: [] }, T + H), wrongNow({ at: T, open: [] }, T + 10 * H), wrongNow(null, T)], [0, 1, 0]);
});

test("a number that was there and is gone is wrong, until that is what it is", () => {
  const first = moved({}, { campaigns: 25, known: 15, wanted: 2 }, T);
  assert.deepEqual(first, { campaigns: [25, 25, 0], known: [15, 15, 0], wanted: [2, 2, 0] });
  const fell = moved(first, { campaigns: 7, known: 12, wanted: 0 }, T + H);
  assert.deepEqual(fell, { campaigns: [7, 25, T + H], known: [12, 12, 0], wanted: [0, 0, 0] });
  assert.deepEqual(moved(fell, { campaigns: 6 }, T + 2 * H).campaigns, [6, 25, T + H]);
  assert.deepEqual(moved(fell, { campaigns: 24 }, T + 2 * H).campaigns, [24, 24, 0]);
  assert.deepEqual(moved(fell, { campaigns: 6 }, T + 90 * H).campaigns, [6, 6, 0]);
});

const gang = (id, more = {}) => ({ id, name: "", first: T - 9 * H, last: T - H, probes: 5, ms: 1, why: ["list"], members: { [`192.0.2.${id}`]: T - H, [`198.51.100.${id}`]: T - H }, ...more });
test("the hourly look finds campaigns without a count and a site where nothing is trapped", async () => {
  const env = envOf({ [KEYS.gangs]: { v: 1, next: 9, at: T, gangs: [gang(1), gang(2, { probes: 0 }), gang(3, { probes: 0, last: T - 13.5 * 24 * H })] }, [KEYS.sites]: { v: 1, sites: [], gone: ["old.example"] } }, { CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t" });
  await run(env, "known bots", "15 bots", T);
  const real = globalThis.fetch;
  const asked = [];
  const last = T - 25 * H;
  let rows = [{ site: "a.example", day: 0, week: 700, who: 300, last }, { site: "b.example", day: 0, week: 2000, who: 20, last }, { site: "www.c.example", day: 50, week: 0, who: 9, last: T - H }, { site: "old.example", day: 0, week: 900, who: 400, last }];
  globalThis.fetch = async (url, init) => (asked.push(init.body), rows ? Response.json({ data: rows }) : new Response("", { status: 500 }));
  try {
    assert.match(await noteHealth(env, { now: T * 1000 }), /^2 wrong: 1 campaign shows 0 probes, Nothing was trapped on a\.example for 1 day/);
    const doc = JSON.parse(env.LABYRINTH_KV.store.get(KEYS.health));
    assert.deepEqual([doc.open.map((p) => p.id), doc.sites[0]], [["empty", "site:a.example"], { host: "c.example", day: 50, week: 0 }]);
    // No write where nothing changed, and one that cannot be asked keeps what was there.
    await noteHealth(env, { now: (T + H) * 1000 });
    assert.equal(env.LABYRINTH_KV.writes(), 1);
    rows = null;
    await noteHealth(env, { now: (T + 2 * H) * 1000 });
    assert.equal(normalizeHealth(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.health))).sites.length, 3);
    assert.equal(asked.length, 3);
    assert.match(asked[0], /NOT IN/);
    assert.equal(await noteHealth({ ...env, LABYRINTH_DB: undefined }), "no database, skipped");
  } finally {
    globalThis.fetch = real;
  }
});

test("a small site may be quiet for some days, and a burst from one address is no habit", async () => {
  const real = globalThis.fetch;
  const wrong = async (rows) => {
    globalThis.fetch = async () => Response.json({ data: rows });
    const env = envOf({}, { CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t" });
    await noteHealth(env, { now: T * 1000 });
    return normalizeHealth(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.health))).open.map((p) => p.title);
  };
  const site = (who, days, more = {}) => ({ site: "a.example", day: 0, week: 900, who, last: T - days * 24 * H, ...more });
  try {
    assert.deepEqual(await wrong([site(1, 2)]), []);
    assert.deepEqual(await wrong([site(40, 1.4)]), []);
    assert.deepEqual(await wrong([site(40, 3.5)]), ["Nothing was trapped on a.example for 3 days"]);
    assert.deepEqual(await wrong([site(450, 0.9, { day: 1 })]), []);
    assert.deepEqual(await wrong([site(450, 1.1)]), ["Nothing was trapped on a.example for 1 day"]);
    // The same site by its other name counts with it.
    assert.deepEqual(await wrong([site(450, 1.1), site(3, 0.5, { site: "www.a.example", day: 3 })]), []);
  } finally {
    globalThis.fetch = real;
  }
});

test("each thing is told once, without what the error said, and the end of it too", () => {
  const p = (id, title, since = T - 3 * H) => ({ id, title, about: "SQL 422 near 192.0.2.1", since });
  const first = tellHealth({ at: T, open: [p("run:known bots", "Known bots fails"), p("empty", "13 campaigns show 0 probes", T)] }, [], T);
  assert.deepEqual([first.messages.length, first.told], [1, ["run:known bots", "empty"]]);
  assert.equal(first.messages[0].message, "Known bots fails, for 3 hours. 13 campaigns show 0 probes. See Health in the Settings.");
  assert.deepEqual(tellHealth({ at: T, open: [p("empty", "x")] }, first.told, T), { messages: [], told: ["empty"] });
  const over = tellHealth({ at: T, open: [] }, first.told, T);
  assert.deepEqual([over.messages[0].title, over.told], ["Labyrinth: all works again", []]);
  assert.deepEqual(tellHealth(null, [], T), { messages: [], told: [] });
  assert.deepEqual(normalizeAlerts({ wrong: ["a", 5] }).wrong, ["a", "5"]);
});

test("the page says what is wrong, and nothing it shows is markup", async () => {
  const env = envOf();
  await run(env, "known bots", "15 bots", T - 3 * H);
  for (const at of [T - 2 * H, T - H]) await run(env, "known bots", new Error("<img src=x>"), at);
  await run(env, "allowance", "16204 of 100000 requests today", T - 60);
  const at = async (more = {}) => drawHealth(env, { ...(await healthNow(env, T)), doc: normalizeHealth({ at: T, levels: { known: [15, 15, 0] }, sites: [{ host: "a.example", day: 9, week: 70 }], open: [] }), ...more }, { row: (a, b, c) => `<div>${a}|${b}|${c}</div>`, titled, alerts: "/lab/settings?show=alerts" });
  const html = await at();
  for (const part of ["1 thing is wrong", "Known bots fails", "&lt;img src=x&gt;", "16,204 of 100,000 used today, 16%", "15 known bots", "a.example", "Set up alerts"]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes("<img"));
  assert.match(await at({ runs: new Map() }), /within the hour/);
  assert.match(drawHealth({}, null, {}), /LABYRINTH_DB/);
  assert.match(heading({ email: "o@example.com", wrong: 2 }, "/lab", "home"), /2 things stopped working.*settings\?show=health/s);
  assert.ok(!heading({ email: "o@example.com", wrong: 0 }, "/lab", "home").includes("stopped working"));
});

test("every piece of a day's runs that is to be looked at is written down", async () => {
  const env = envOf({}, { LABYRINTH_DASHBOARD_HOST: "lab.example.com" });
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response("", { status: 503 });
  try {
    await quietly(async () => { for (let i = 0; i < 24 * JOBS.length; i++) await labyrinthScheduled({ cron: OFTEN, scheduledTime: Date.UTC(2026, 11, 20) + i * 180000 }, env, { waitUntil() {} }); });
  } finally {
    globalThis.fetch = real;
  }
  const seen = [...(await readRuns(env)).keys()];
  // These wait for the day's own steps, and those for the numbers. What is worked out for
  // all accounts runs only where another one is connected (all-accounts.test.mjs). The pages have
  // a clock of their own (page-check.test.mjs).
  assert.deepEqual(Object.keys(CHECKS).filter((name) => !seen.includes(name) && !["history", "raw copy"].includes(name) && !name.endsWith(", all accounts") && !name.startsWith("page:")), []);
  assert.ok(!seen.some((name) => name.endsWith(", all accounts")));
});
