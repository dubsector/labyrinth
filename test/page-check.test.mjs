// The check that opens each page once after an update: that it finds a query Cloudflare refuses,
// says on which page, leaves everything as it was, and opens nothing to anybody.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EVERY_MINUTE, OFTEN, labyrinthScheduled } from "../src/index.js";
import { VIEWS } from "../src/runs.js";
import { listening, nextView } from "../src/page-check.js";
import { readRuns, sickRuns } from "../src/health.js";
import { drawHealth, healthNow } from "../src/health-page.js";
import { dashboardPages } from "../src/store.js";
import { DASHBOARD_VERSION } from "../src/version.js";

const START = Date.UTC(2027, 0, 2, 12);
const MINUTE = 60_000;
const COUNT = Object.keys(VIEWS).length;

function world() {
  const db = new DatabaseSync(":memory:");
  const used = { statements: 0, most: 0, outside: [], saved: [] };
  const prepare = (text, args = []) => {
    const now = () => (used.statements++, db.prepare(text).all(...args));
    return { now, bind: (...more) => prepare(text, more), all: async () => ({ results: now(), meta: {} }), first: async () => now()[0] || null, run: async () => (now(), { meta: { changes: 0 } }) };
  };
  const env = {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.example.com", LABYRINTH_DASHBOARD_PATH: "/", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_MISS_AE: {},
    LABYRINTH_DB: { prepare, batch: async (list) => list.map((s) => ({ results: s.now(), meta: {} })) },
    LABYRINTH_KV: { get: async () => null, put: async (key) => void used.saved.push(key), delete: async (key) => void used.saved.push(key) },
  };
  // refuse: says which queries Cloudflare does not take.
  const its = { env, used, db, said: [], refuse: () => false, now: START };
  its.minutes = async (many, cron = EVERY_MINUTE) => {
    const [fetching, log] = [globalThis.fetch, console.log];
    globalThis.fetch = async (url, init) => {
      used.outside.push(String(url));
      if (!String(url).endsWith("/analytics_engine/sql")) throw new Error("nobody else is asked");
      const query = String(init.body);
      if (its.refuse(query)) return new Response("cannot unify types Float64 and UInt64 in if()", { status: 422 });
      return Response.json({ data: /^SELECT index1 AS ip, sum\(_sample_interval\) AS n FROM \w+ WHERE timestamp > NOW\(\) - INTERVAL '1' DAY/.test(query) ? [{ ip: "192.0.2.7", n: 9 }] : [] });
    };
    console.log = (...parts) => its.said.push(parts.join(" "));
    try {
      for (let i = 0; i < many; i++, its.now += MINUTE) {
        used.statements = 0;
        used.outside = [];
        await labyrinthScheduled({ cron, scheduledTime: its.now }, env, { waitUntil() {} });
        used.most = Math.max(used.most, used.statements, used.outside.length);
      }
    } finally {
      [globalThis.fetch, console.log] = [fetching, log];
    }
  };
  its.sick = async () => sickRuns(await readRuns(env), Math.floor(its.now / 1000));
  return its;
}

test("every page behind the sign-in is on the list", () => {
  const files = ["inter", "mono", "app", "icon192", "icon512", "maskable"];
  const apart = ["callback", "logout", "liveRoom", "share"];
  const listed = new Set(Object.values(VIEWS).map(([, page]) => page));
  assert.deepEqual(Object.keys(dashboardPages("")).filter((name) => !listed.has(name) && ![...files, ...apart].includes(name)), []);
});

test("after an update each page is opened once, and then it rests", async () => {
  const its = world();
  await its.minutes(COUNT);
  assert.deepEqual(its.said.filter((s) => s.includes("failed")), []);
  const runs = await readRuns(its.env);
  assert.deepEqual([...runs.values()].map((r) => r.note), Array(COUNT).fill(DASHBOARD_VERSION));
  assert.deepEqual(await its.sick(), []);
  assert.deepEqual(its.used.saved, [], "nothing was saved");
  assert.ok(its.used.most <= 45, `${its.used.most} in one run`);
  const said = its.said.length;
  await its.minutes(5);
  assert.equal(its.said.length, said);
  assert.deepEqual([its.used.statements, its.used.outside.length], [1, 0]);
  // The next update.
  its.db.exec("UPDATE runs SET note = '0.1.0'");
  await its.minutes(COUNT);
  assert.ok([...(await readRuns(its.env)).values()].every((r) => r.note === DASHBOARD_VERSION));
});

test("the mistake of Dashboard 0.110.0 is found, with the name of the page, and is over when it is mended", async () => {
  const its = world();
  // Only the page of a bot and its preview ask for one address.
  its.refuse = (query) => /index1 (IN \(|= )'192\.0\.2\.7'/.test(query);
  await its.minutes(COUNT);
  assert.deepEqual(await its.sick(), [], "once may be chance");
  await its.minutes(4);
  const sick = await its.sick();
  assert.deepEqual(sick.map((p) => p.title), ["The page of a bot is broken", "The preview of a bot is broken"]);
  assert.match(sick[0].about, new RegExp(`^Dashboard ${DASHBOARD_VERSION.replaceAll(".", "\\.")}: SQL 422: cannot unify`));
  const html = drawHealth(its.env, await healthNow(its.env, Math.floor(its.now / 1000)), { row: (a, b) => `<div>${a}|${b}</div>`, titled: (a, b, c) => a + b + c });
  for (const part of ["The page of a bot is broken", `${COUNT - 2} of ${COUNT} work in ${DASHBOARD_VERSION}`]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes("The History page"), "those that are well have no line of their own");
  its.refuse = () => false;
  await its.minutes(62);
  assert.deepEqual(await its.sick(), []);
});

test("a page that swallows what went wrong is found as well", async () => {
  const its = world();
  const { env, refused } = listening(its.env);
  await env.LABYRINTH_DB.prepare("SELECT nothing FROM sqlite_master").all().catch(() => null);
  await env.LABYRINTH_DB.batch([env.LABYRINTH_DB.prepare("SELECT ?1 AS a, b").bind(1)]).catch(() => null);
  await env.LABYRINTH_DB.prepare("SELECT 1 FROM not_there_yet").first().catch(() => null);
  assert.equal(refused.length, 2, "a table that is not there yet is no mistake");
});

test("one that failed under an older version is tried at once after the update", () => {
  const now = START / 1000;
  const rows = (error, began) => Object.keys(VIEWS).map((name) => ({ name, began: now - 7200, ended: now - 7200, bad: 0, note: DASHBOARD_VERSION, error: "", ...(name === "page:bot" ? { began, ended: began, bad: 5, note: "0.1.0", error } : {}) }));
  assert.equal(nextView(rows("Dashboard 0.1.0: SQL 422", now - 120), now), "page:bot");
  assert.equal(nextView(rows(`Dashboard ${DASHBOARD_VERSION}: SQL 422`, now - 120), now), "");
  assert.equal(nextView(rows("It was stopped partway", now - 120), now), "");
  assert.equal(nextView(rows(`Dashboard ${DASHBOARD_VERSION}: SQL 422`, now - 3600), now), "page:bot");
});

test("the pages do not hide that nothing runs any more, and the jobs never open one", async () => {
  const its = world();
  await its.minutes(2);
  await its.minutes(1, OFTEN);
  assert.ok(its.said.filter((s) => s.includes("page check")).length === 2);
  its.now += 9 * 3600 * 1000;
  assert.deepEqual((await its.sick()).map((p) => p.id), ["all"]);
});
