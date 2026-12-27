// The circle of keys of a made-up company (circle.js): five doors that each send a key on
// to the next, two laps with keys of their own, and an end that holds for a day.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CIRCLE_PER_DAY, CIRCLE_WAYS, answer, CIRCLE_TEXTS } from "../src/circle.js";
import { plainWords } from "./plain-words.mjs";
import { turnWorld } from "../src/decoys.js";
import { withLabyrinth, forget } from "../src/index.js";
import { createLures } from "../src/lures.js";
import { MODULES, moduleAt } from "../src/maze.js";
import { noteVisit } from "../src/memory.js";
import { placeNumber } from "../src/planted.js";
import { KEYS } from "../src/store.js";
import { worldOf } from "../src/world.js";
import { TOKENS } from "./lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const PAYOUTS = "https://firm.test/api/v1/payouts";
const NOTES = "https://backup.firm.test/backup/key-notes.txt";
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
console.log = () => {};
plainWords(CIRCLE_TEXTS);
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
const DOWN = { prepare: () => ({ bind: () => ({ all: async () => { throw new Error("over the limit"); }, run: async () => { throw new Error("over the limit"); }, first: async () => { throw new Error("over the limit"); } }) }) };

function firm({ names = ["backup", "ci", "old", "staging"], off = [], db = d1(), host = "firm.test", env: more = {} } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host, name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }] };
  return async (address, key = "", { ip = "203.0.113.9", method = "GET", body, headers = {} } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db,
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
    const at = (/https:\/\/[^\s"]+/.exec(text) || [""])[0];
    return { status: res.status, text, none: text === "the site", next: at, key: (/app-[0-9a-f]{20}/.exec(text) || [""])[0], row, said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "", places: row ? [row.doubles[11], row.doubles[13]] : [] };
  };
}
const first = async (ask, more) => (await ask("/.env", "", more)).key;
// Goes where each answer sends it, with the newest key it has, until it is told no.
async function walk(ask, key, { most = 30, ip } = {}) {
  const steps = [];
  let at = PAYOUTS;
  for (let i = 0; i < most; i++) {
    const got = await ask(at, key, { ip });
    steps.push({ at, sent: key, ...got });
    if (/revoked/i.test(got.text)) break;
    if (got.key) key = got.key;
    at = got.next;
    later(6000);
  }
  return steps;
}

test("two laps through all doors, with keys that are new each time, and then it is revoked for a day", async () => {
  const ask = firm();
  const steps = await walk(ask, await first(ask));
  const doors = steps.map((s) => /door \d: (.*)\|circle$/.exec(s.said)?.[1] || "end");
  assert.deepEqual([...new Set(doors)].sort(), ["end", "the API", "the API with the token", "the backup notes", "the repository", "the settings file", "the staging API"]);
  assert.equal(doors.filter((d) => d === "the settings file").length, 2);
  const keys = steps.map((s) => s.key).filter(Boolean);
  assert.equal(new Set([steps[0].sent, ...keys]).size, 5, "two in each lap, and none is one it had");
  const end = steps.at(-1);
  assert.deepEqual([end.status, JSON.parse(end.text)], [403, { error: "key revoked for unusual use" }]);
  assert.ok(steps.length >= 13 && steps.length <= 16, String(steps.length));
  for (const s of steps) {
    assert.ok(s.text.length < 2048 && !/undefined|NaN|null/.test(s.text), s.text);
    for (const re of TOKENS) assert.ok(!re.test(s.text), String(re));
    for (const m of s.text.matchAll(/https?:\/\/([^/\s"]+)/g)) assert.match(m[1], /^(backup\.|staging\.)?firm\.test$/);
  }
  for (const s of steps.slice(0, -1)) assert.match(s.tag, /^maze:circle:[123]$/);
  assert.match(steps[0].said, /^GET\|circle\|lap 1 of 2, door 1: the API\|circle$/);
  assert.equal(steps[0].places[1], placeNumber("env"));
  assert.deepEqual(new Set(steps.map((s) => s.places[0]).filter(Boolean)), new Set([placeNumber("notes"), placeNumber("again")]));
  for (const hours of [1, 22]) {
    later(hours * HOUR);
    for (const at of [PAYOUTS, "https://staging.firm.test/api/v1/payouts", "/git/floor/raw/main/deploy/keys.txt", NOTES, `${PAYOUTS}/settings`]) assert.match((await ask(at, keys.at(-1))).text, /^(\{\s*"error":\s*"k|K)ey revoked for unusual use/, at);
  }
  later(2 * HOUR);
  const back = await ask(PAYOUTS, keys.at(-1));
  assert.match(back.text, /Access was given back on 2026-12-30\. Not allowed here\./);
  assert.match(back.said, /lap 1 of 2, door 1/);
  assert.doesNotMatch((await ask(PAYOUTS, keys.at(-1))).text, /given back/);
});

test("a key goes on opening all it opened before, also those of the circle", async () => {
  const ask = firm();
  const key = await first(ask);
  const steps = await walk(ask, key);
  for (const one of [key, ...steps.map((s) => s.key).filter(Boolean)]) for (const path of ["/api/v1/orders", "/api/v1/admin/keys", "/api/v1/admin/accounts"]) assert.equal((await ask(path, one)).status, 200, path);
  const used = await ask("/api/v1/orders", steps.map((s) => s.key).filter(Boolean)[0]);
  assert.equal(used.places[1], placeNumber("notes"));
});

test("without a key it asks for one, a wrong one is refused, and neither is a step", async () => {
  const db = d1();
  const ask = firm({ db });
  assert.equal((await ask(PAYOUTS)).status, 401);
  assert.deepEqual([(await ask(PAYOUTS, "app-00000000000000000000")).status, (await ask(`${PAYOUTS}/settings`, "zq7")).status], [403, 403]);
  assert.equal((await ask(PAYOUTS, await first(ask), { method: "HEAD" })).text, "");
  assert.equal(db.db.prepare("SELECT count(*) AS n FROM maze_visits").get().n, 0);
  // The files are open to whoever finds them, and that is a way in.
  const notes = await ask(NOTES);
  assert.match((await ask(PAYOUTS, notes.key)).text, /read only/);
  assert.match((await ask("/git/floor/raw/main/deploy/keys.txt")).text, /needs the settings token/);
  for (const path of ["/git/other/raw/main/deploy/keys.txt", "/git/floor/raw/main/deploy/other.txt", "/api/v1/payouts/1", "/api/v1/payouts/settings/x"]) assert.ok((await ask(path)).none, path);
});

test("40 answers a day, whichever door it is", async () => {
  const ask = firm();
  const key = await first(ask);
  for (let i = 0; i < CIRCLE_PER_DAY; i++) assert.match((await ask(PAYOUTS, key)).text, /Not allowed here/, String(i));
  assert.match((await ask(PAYOUTS, key)).text, /revoked/);
  later(16 * HOUR); // the next day has begun
  assert.match((await ask(PAYOUTS, key)).text, /revoked/);
  assert.match((await ask(PAYOUTS, await first(ask, { ip: "198.51.100.4" }), { ip: "198.51.100.4" })).text, /Not allowed/);
});

test("what is not there is not named, and the circle still closes", async () => {
  for (const [more, never] of [[{ names: ["backup"] }, /staging\./], [{ off: ["staging"] }, /staging\./], [{ off: ["code"] }, /\/git\//], [{ names: [], off: ["code"] }, /staging\.|\/git\/|backup\.firm/]]) {
    forget();
    mock.timers.setTime(TUESDAY);
    const ask = firm(more);
    const steps = await walk(ask, await first(ask));
    assert.ok(steps.every((s) => !never.test(s.text)), `${never}`);
    assert.match(steps.at(-1).text, /revoked/, `${never}`);
    assert.equal(steps.filter((s) => s.key).length, 4);
  }
});

test("switched off, nothing speaks of it, and a real site never has it", async () => {
  const on = firm();
  const speaks = async (ask, key) => (await Promise.all([ask("/openapi.json"), ask("/swagger/"), ask("/actuator/mappings"), ask("https://backup.firm.test/"), ask("https://old.firm.test/.bash_history"), ask("/api/v1/orders", key, { method: "POST", body: "{}" })])).map((g) => /payouts|key-notes|settings file/.test(g.text));
  assert.deepEqual((await speaks(on, await first(on))).filter((yes, i) => i !== 4), [true, true, true, true, true]);
  for (const off of ["circle", "api"]) {
    forget();
    const ask = firm({ off: [off] });
    const key = await first(ask);
    // The settings page lists the API's addresses even where the API is off, as it always did.
    assert.ok((await speaks(ask, key)).every((yes, i) => !yes || (off === "api" && i === 2)), off);
    for (const at of [PAYOUTS, `${PAYOUTS}/settings`, "/git/floor/raw/main/deploy/keys.txt"]) assert.ok((await ask(at, key)).none, `${off} ${at}`);
    assert.doesNotMatch((await ask(NOTES)).text, /Settings token/);
  }
  forget();
  assert.ok((await firm({ host: "plain.test" })("/api/v1/payouts")).none);
});

test("it goes on without a database, and what a visitor sends is in no answer", async () => {
  const ask = firm({ db: DOWN });
  const steps = await walk(ask, await first(ask));
  assert.match(steps.at(-1).text, /revoked/);
  const key = await first(ask, { ip: "198.51.100.9" });
  for (const [at, how] of [[`${PAYOUTS}?zq7=zq7`, {}], [PAYOUTS, { headers: { authorization: `Basic ${btoa(`zq7:${key}`)}` } }]]) assert.ok(!(await ask(at, key, { ip: "198.51.100.9", ...how })).text.includes("zq7"));
});

test("what the maze says of it is what it is", () => {
  assert.deepEqual([MODULES.circle.variants, MODULES.circle.perDay], [CIRCLE_WAYS.length, CIRCLE_PER_DAY]);
  assert.ok(CIRCLE_WAYS.every((w) => w.holdMs >= 5000 && w.holdMs <= 8000));
  assert.ok(placeNumber("notes") < 32 && placeNumber("again") < 32, "they have to fit into a planted password (lures.js)");
  for (const path of ["/api/v1/orders", "/api/v1/payoutsx", "/git/floor.git/HEAD", "/backup/staff-backup-codes.txt"]) assert.notEqual(moduleAt(path), "circle", path);
});

test("each variant goes round in its own order, and a visitor that comes too late in the day gets the site's answer", () => {
  turnWorld(TUESDAY, true, worldOf(SEED, "firm.test", { story: STORY, hosts: "firm.test", wild: true }));
  const planting = { who: { host: "firm.test", ip: "203.0.113.9", now: TUESDAY }, lures: createLures({ key: "k".repeat(40), mode: "full" }) };
  const key = planting.lures.password(null, planting.who, "env");
  const names = { staging: "staging.firm.test", backup: "backup.firm.test" };
  const ask = (address, more) => {
    const url = new URL(address);
    return answer(new Request(url, { headers: { "x-api-key": key } }), url, { now: TUESDAY / 1000, variant: 0, row: null, over: false, closed: false, next: null, ...more }, { secret: SEED, host: "firm.test", names, part: url.hostname.startsWith("staging.") ? "staging" : "main", planting });
  };
  for (const [variant, { holdMs, order }] of CIRCLE_WAYS.entries()) {
    const seen = [];
    for (let at = PAYOUTS; seen.length < 4; ) {
      const { decoy } = ask(at, { variant });
      assert.deepEqual([decoy.holdMs, decoy.tag], [holdMs, `maze:circle:${variant + 1}`]);
      seen.push(new URL(at));
      at = /https:\/\/[^\s"]+/.exec(decoy.body)[0];
    }
    assert.deepEqual(seen.slice(1).map((u) => (u.hostname.startsWith("staging.") ? "staging" : u.pathname.startsWith("/git/") ? "code" : "notes")), [...order, "notes"]);
  }
  assert.equal(ask(PAYOUTS, { closed: true }), null);
});

test("a change that is sent with the key for writing is one more step, and an attack is still one", async () => {
  const ask = firm();
  let key = await first(ask);
  const steps = await walk(ask, key, { most: 7 });
  key = steps.map((s) => s.key).filter(Boolean).at(-1);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const got = await ask(PAYOUTS, key, { method, body: '{"amount":"zq7"}' });
    assert.equal(got.status, 403, method);
    assert.ok(/\|circle\|lap \d of 2, door \d: the API/.test(got.said) && !got.text.includes("zq7"), got.said);
  }
  assert.match((await ask(PAYOUTS, key, { method: "POST", body: "<?php system($_GET['c']); ?>" })).said, /break-in/);
  assert.equal((await ask(PAYOUTS, "", { method: "POST", body: "{}" })).status, 401);
});

test("asked twice the settings give the same key, dates stay, and only a key is told of the staging API", async () => {
  const ask = firm();
  const notes = await ask(NOTES);
  const day = /on (\d{4}-\d\d-\d\d)/.exec(notes.text)[1];
  later(24 * HOUR);
  assert.ok((await ask(NOTES)).text.includes(`on ${day}`), "a day later it was changed on the same day");
  const one = await ask(`${PAYOUTS}/settings`, notes.key);
  const two = await ask(`${PAYOUTS}/settings`, notes.key);
  assert.deepEqual([one.status, two.text], [200, one.text]);
  for (let i = 1; i < 12; i++) assert.doesNotMatch((await ask("/git/floor/raw/main/deploy/keys.txt", "", { ip: `203.0.${i}.9` })).text, /staging/);
  const res = await ask("/git/floor/raw/main/deploy/keys.txt");
  assert.equal(res.status, 401);
});

test("asking on after the end does not make it longer, and what is written down late does not undo it", async () => {
  const db = d1();
  const ask = firm({ db });
  const key = await first(ask);
  for (let i = 0; i < 41; i++) await ask(PAYOUTS, key);
  const kept = db.db.prepare("SELECT who, state FROM maze_visits WHERE part = 'circle'").get();
  await noteVisit({ LABYRINTH_DB: db }, { who: kept.who, part: "circle", variant: 0, state: { lap: 1, was: "a" }, now: Date.now() / 1000 });
  assert.equal(db.db.prepare("SELECT state FROM maze_visits WHERE part = 'circle'").get().state, kept.state);
  for (let i = 0; i < 46; i++) {
    later(HOUR / 2);
    assert.match((await ask(PAYOUTS, key)).text, /revoked/);
  }
  later(2 * HOUR);
  assert.match((await ask(PAYOUTS, key)).text, /given back/);
  assert.match(db.db.prepare("SELECT state FROM maze_visits WHERE part = 'circle'").get().state, /"lap":1/);
});

test("where no key is planted there is no circle, and nothing speaks of it", async () => {
  const ask = firm({ env: { LABYRINTH_LURES: "off" } });
  assert.ok((await ask(NOTES)).none);
  assert.doesNotMatch((await ask("https://backup.firm.test/")).text, /key-notes/);
  assert.doesNotMatch((await ask("/openapi.json")).text, /payouts/);
});
