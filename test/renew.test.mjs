// The key that runs out (renew.js): lists by the page, a slow renewal, a place that is lost
// once, and a lock that holds for a day.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { MODULES, moduleAt } from "../src/maze.js";
import { noteVisit } from "../src/memory.js";
import { placeNumber } from "../src/planted.js";
import { RENEW_PAGES, RENEW_PER_DAY, RENEW_WAYS, RENEW_TEXTS } from "../src/renew.js";
import { PAGE_SIZES } from "../src/wording.js";
import { plainWords } from "./plain-words.mjs";
import { KEYS } from "../src/store.js";
import { TOKENS } from "./lint.mjs";

const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const [ORDERS, INVOICES, RENEW] = ["/api/v1/orders", "/api/v1/invoices", "/api/v1/keys/renew"];
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
console.log = () => {};
plainWords(RENEW_TEXTS, { PAGE_SIZES });
const [SIZE] = PAGE_SIZES;
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
const later = (ms) => mock.timers.setTime(Date.now() + ms);
test.beforeEach(() => (forget(), mock.timers.setTime(TUESDAY)));

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}
const no = async () => { throw new Error("over the limit"); };
const DOWN = { prepare: () => ({ bind: () => ({ all: no, run: no, first: no }) }) };

function firm({ off = [], db = d1(), host = "firm.test", env: more = {} } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host, name: "", at: 1, minotaur: true, api: true, names: ["api", "old"].map((name) => ({ name, at: 1 })) }] };
  return async (address, key = "", { ip = "203.0.113.9", method = "GET", body, headers = {} } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: "0123456789abcdef".repeat(4), LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (id) => (id === KEYS.sites ? sites : null) }, ...more,
    };
    const before = rows.length;
    const sent = body === undefined ? {} : { "content-type": "application/json", "content-length": String(body.length) };
    const url = address.startsWith("https:") ? address : `https://${host}${address}`;
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, off } }).fetch(new Request(url, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...(key ? { "x-api-key": key } : {}), ...sent, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    for (let i = 0; i < waits.length; i++) await waits[i];
    const row = rows.length > before ? rows.at(-1) : null;
    let json = null;
    try { json = JSON.parse(text); } catch { /* not every answer is */ }
    return { status: res.status, text, json, retry: res.headers.get("retry-after"), none: text === "the site", key: (/app-[0-9a-f]{20}/.exec(text) || [""])[0], said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "", places: row ? [row.doubles[11], row.doubles[13]] : [] };
  };
}
const first = async (ask, more) => (await ask("/.env", "", more)).key;
const stateOf = (db) => JSON.parse(db.db.prepare("SELECT state FROM maze_visits WHERE part = 'renew'").get().state);

test("a program that renews by itself: page by page, the place lost once, and locked after 60 pages", async () => {
  const ask = firm();
  let key = await first(ask);
  const [keys, seen, ends] = [[key], [], []];
  let [url, lost, end] = [ORDERS, 0, null];
  for (let i = 0; i < 200 && !end; i++) {
    const got = await ask(url, key);
    assert.ok(got.text.length < 12000 && !/undefined|NaN/.test(got.text), got.text.slice(0, 200));
    for (const re of TOKENS) assert.ok(!re.test(got.text), String(re));
    if (got.status === 200) assert.match(got.tag, /^maze:renew:[123]$/);
    assert.match(got.said, /\|renew\|/);
    later(5000);
    if (got.status === 401) {
      assert.deepEqual([got.json.error, got.json.message, got.json.renew_url], ["key expired", "Expired. Renew here.", `https://firm.test${RENEW}`]);
      const fresh = await ask(RENEW, key, { method: "POST" });
      assert.deepEqual([fresh.status, fresh.places[0]], [200, placeNumber("renewed")]);
      keys.push((key = fresh.json.key));
      later(20000);
    } else if (got.status === 409) {
      lost++;
      assert.equal(got.json.message, "This belongs to an older session. Start again.");
      url = got.json.next;
    } else if (got.status === 429) end = got;
    else {
      assert.deepEqual([got.status, got.json.data.length, got.json.per_page], [200, SIZE, SIZE]);
      seen.push(got.json.page);
      ends.push(got.json.data[0].id);
      url = got.json.next;
    }
  }
  assert.equal(seen.length, RENEW_PAGES);
  assert.equal(lost, 1, "the place is lost once, not at every renewal");
  assert.equal(seen.filter((page) => page === 1).length, 2);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.length >= 2);
  assert.deepEqual([end.json.message, end.retry], ["Too many requests. Key locked for 24 hours.", "86400"]);
  const [again] = ends.slice(seen.lastIndexOf(1));
  assert.equal(again, ends[0], "the same record on the same page");
});

test("three renewals, and then the key is locked for a day", async () => {
  const db = d1();
  const ask = firm({ db });
  const key = await first(ask);
  for (let i = 1; i <= 3; i++) {
    assert.equal((await ask(ORDERS, key)).status, 200);
    later(4 * 60000);
    assert.equal((await ask(INVOICES, key)).status, 401);
    const got = await ask(RENEW, key, { method: i % 2 ? "POST" : "GET" });
    assert.match(got.said, new RegExp(`renewed the key, ${i} of 3`));
  }
  later(5 * 60000);
  const end = await ask(RENEW, key, { method: "POST" });
  assert.deepEqual([end.status, end.json.message], [429, "Too many renewals. Key locked for 24 hours."]);
  const kept = db.db.prepare("SELECT who, state FROM maze_visits WHERE part = 'renew'").get();
  // What was asked at the same time and is written down late does not take it back.
  await noteVisit({ LABYRINTH_DB: db }, { who: kept.who, part: "renew", variant: 0, state: { lap: 2, from: 5, pages: 1, again: 0 }, now: Date.now() / 1000 });
  assert.deepEqual(stateOf(db), JSON.parse(kept.state));
  for (let i = 0; i < 23; i++) {
    later(HOUR);
    assert.match((await ask([ORDERS, INVOICES, RENEW][i % 3], key)).text, /Too many renewals/);
  }
  later(2 * HOUR);
  const back = await ask(ORDERS, key);
  assert.deepEqual([back.status, back.json.message], [200, "The key was unlocked on 2026-12-30."]);
  assert.equal((await ask(ORDERS, key)).json.message, undefined);
  assert.equal(stateOf(db).lap, 1);
});

test("without a key nothing changes, a wrong one is refused, and neither is remembered", async () => {
  const db = d1();
  const ask = firm({ db });
  for (const path of [ORDERS, INVOICES, RENEW]) {
    assert.equal((await ask(path)).status, 401, path);
    assert.equal((await ask(path, "app-00000000000000000000")).status, 403, path);
  }
  const key = await first(ask);
  assert.equal((await ask(ORDERS, key, { method: "HEAD" })).text, "");
  assert.equal((await ask(RENEW, "", { method: "POST", body: "{}" })).status, 401);
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'maze_visits'").get().n && db.db.prepare("SELECT count(*) AS n FROM maze_visits WHERE part = 'renew'").get().n, 0);
  // One record, the open lists, the export and a change are as they were.
  const { json } = await ask(ORDERS, key);
  assert.equal((await ask(`${ORDERS}/${json.data[0].id}`, key)).json.id, json.data[0].id);
  assert.equal((await ask("/api/v1/customers", key)).json.per_page, SIZE);
  assert.equal((await ask("/api/v1/export/customers.csv", key)).status, 202);
  assert.match((await ask(ORDERS, key, { method: "POST", body: "{}" })).text, /read only/);
  assert.equal((await ask(RENEW, key, { method: "POST" })).json.error, "not expired");
});

test("the key it gave opens the rest, and says where it came from", async () => {
  const ask = firm();
  const key = await first(ask);
  await ask(ORDERS, key);
  later(4 * 60000);
  const { json } = await ask("https://api.firm.test/api/v1/keys/renew", key, { method: "POST" });
  assert.match(json.renew_url, /^https:\/\/api\.firm\.test\//);
  const used = await ask("/api/v1/admin/keys", json.key);
  assert.deepEqual([used.status, used.places[1]], [200, placeNumber("renewed")]);
  for (const how of [{ headers: { authorization: `Bearer ${json.key}` } }, { headers: { "x-auth-token": json.key } }]) assert.ok((await ask(ORDERS, "", how)).json.key_expires_in);
  assert.ok((await ask(`${ORDERS}?api_key=${json.key}`)).json.key_expires_in);
});

test("switched off the lists are what they were, and nothing speaks of it", async () => {
  const speaks = async (ask) => (await Promise.all(["/openapi.json", "/swagger/"].map((path) => ask(path)))).map((got) => got.text.includes("keys/renew"));
  assert.deepEqual(await speaks(firm()), [true, true]);
  forget();
  const ask = firm({ off: ["renew"] });
  const key = await first(ask);
  assert.deepEqual(await speaks(ask), [false, false]);
  const { json } = await ask(ORDERS, key);
  assert.deepEqual([json.per_page, json.key_expires_in], [SIZE, undefined]);
  assert.ok((await ask(RENEW, key)).none);
  forget();
  const bare = firm({ env: { LABYRINTH_LURES: "off" } });
  assert.doesNotMatch((await bare("/openapi.json")).text, /keys\/renew/);
  forget();
  assert.ok((await firm({ host: "plain.test" })(RENEW)).none);
});

test("it goes on without a database, and what a visitor sends is in no answer", async () => {
  const ask = firm({ db: DOWN });
  const key = await first(ask);
  assert.equal((await ask(ORDERS, key)).status, 200);
  later(4 * 60000);
  assert.equal((await ask(`${ORDERS}?page=2&zq7=zq7`, key)).status, 401);
  assert.equal((await ask(`${RENEW}?zq7`, key, { method: "POST", body: '{"a":"zq7"}' })).status, 200);
  later(20000);
  const lost = await ask(`${INVOICES}?page=7&zq7=zq7`, key);
  assert.equal(lost.status, 409);
  assert.ok(!lost.text.includes("zq7"));
});

test("a day has an end, and what the maze says of it is what it is", async () => {
  assert.deepEqual([MODULES.renew.variants, MODULES.renew.perDay], [RENEW_WAYS.length, RENEW_PER_DAY]);
  assert.ok(RENEW_WAYS.every((w) => w.holdMs >= 5000 && w.renewMs <= 20000));
  const with_ = (path, headers) => moduleAt(path, "", new Request(`https://firm.test${path}`, { headers }));
  assert.deepEqual([with_(ORDERS, {}), with_(ORDERS, { "x-api-key": "a" }), with_(`${ORDERS}/20418`, { "x-api-key": "a" }), with_("/api/v1/keys/renewx", { "x-api-key": "a" })], ["", "renew", "", ""]);
  const ask = firm();
  const key = await first(ask);
  for (let i = 0; i < RENEW_PER_DAY; i++) assert.equal((await ask(RENEW, key)).status, 409, String(i));
  assert.match((await ask(RENEW, key)).text, /locked/);
});
