// The forgotten server of a made-up company, on a name of its own (old.js, files.js).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { OLD_PER_DAY, OLD_WAYS } from "../src/old.js";
import { placeNumber } from "../src/planted.js";
import { isAdded, normalizeSites, partOf } from "../src/sites-list.js";
import { KEYS } from "../src/store.js";
import { TOKENS } from "./lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const FILES = ["/info.php", "/server-status", "/logs/error.log", "/.bash_history"];
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
test.beforeEach(() => (forget(), mock.timers.setTime(TUESDAY)));

// A database, for visitors from before there were places (places.js): they keep their variant.
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}

function firm({ names = ["backup", "ci", "old"], off = [], host = "firm.test", db } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host, name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }] };
  return async (path, { on = "old.", ip = "203.0.113.9", ua = "x/1", headers = {} } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
    };
    const before = rows.length;
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, off } }).fetch(new Request(`https://${on}${host}${path}`, { headers: { "cf-connecting-ip": ip, "user-agent": ua, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows.length > before ? rows.at(-1) : null;
    return { status: res.status, text, headers: res.headers, none: text === "the site", row, said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "" };
  };
}
const all = async (ask, more) => Object.fromEntries(await Promise.all(FILES.map(async (path) => [path, (await ask(path, more)).text])));

test("four files on its own name, small, the same all day, and each says where to go on", async () => {
  const ask = firm();
  const front = await ask("/");
  assert.equal(front.status, 200);
  for (const path of FILES.slice(0, 3)) assert.ok(front.text.includes(`href="${path}"`), path);
  const got = await all(ask);
  for (const [path, text] of Object.entries(got)) {
    assert.ok(text.length > 500 && text.length < 8192, `${path}: ${text.length}`);
    for (const re of TOKENS) assert.ok(!re.test(text), `${path} ${re}`);
    assert.ok(!text.includes("undefined") && !text.includes("NaN"), path);
    // Every address in it is the company's own.
    for (const m of text.matchAll(/https?:\/\/([^/\s"<]+)/g)) assert.match(m[1], /^(backup\.|ci\.)?firm\.test$/, path);
  }
  assert.ok(got["/info.php"].includes("floor-db-1.internal") && /<h1>PHP Version 7\.4\.(?:28|29|30|32|33)<\/h1>/.test(got["/info.php"]), "a release that there was");
  const lines = got["/.bash_history"].trim().split("\n");
  assert.ok(lines.length >= 30 && lines.length <= 46, String(lines.length));
  assert.ok(got["/logs/error.log"].includes(".internal"));
  mock.timers.setTime(TUESDAY + 40000);
  assert.equal((await ask("/info.php")).text, got["/info.php"]);
  assert.equal((await ask("/.bash_history")).text, got["/.bash_history"]);
  // No line is from a time that has not come yet.
  const times = [...got["/logs/error.log"].matchAll(/^\[(\S+) (\S+)\]/gm)].map((m) => Date.parse(`${m[1]}T${m[2]}Z`));
  assert.ok(times.length > 20 && times.every((at, i) => at < TUESDAY && (!i || at >= times[i - 1])));
  // Yesterday's lines are still in tomorrow's log.
  const today = got["/logs/error.log"].split("\n").filter((l) => l.startsWith("[2026-12-29") && !l.includes("https://"));
  mock.timers.setTime(TUESDAY + 24 * HOUR);
  const next = (await ask("/logs/error.log")).text;
  assert.ok(today.length > 5 && today.every((line) => next.includes(line)));
  assert.equal((await ask("/something-else.txt")).none, true);
});

test("the variants move the pointers, and what a file lies about is the maze itself", async () => {
  const db = d1();
  const ask = firm({ db });
  const where = new Map();
  for (let i = 0; i < OLD_WAYS.length; i++) {
    const ip = `198.51.100.${i}`;
    await ask("/", { ip });
    db.db.prepare("UPDATE maze_visits SET variant = ? WHERE variant > 100").run(i);
    assert.equal((await ask("/info.php", { ip })).tag, `maze:old:${i + 1}`);
    const got = await all(ask, { ip });
    const key = Object.keys(got).filter((path) => /app-[0-9a-z]/i.test(got[path]));
    assert.equal(key.length, 1, "one file holds the key");
    const joined = Object.values(got).join("\n");
    for (const to of ["https://backup.firm.test/", "https://ci.firm.test/builds", "https://firm.test/api/v1/export/invoices.csv", "https://firm.test/git/floor.git"]) assert.ok(joined.includes(to), to);
    where.set(key[0], got);
  }
  assert.deepEqual([...where.keys()].sort(), ["/.bash_history", "/info.php", "/logs/error.log"]);
  assert.equal(OLD_WAYS.length, 3);
  // The key opens the API, and the record says where it lay.
  for (const [path, got] of where) {
    const key = /app-[0-9A-Za-z_-]+/.exec(got[path])[0];
    const used = await ask("/api/v1/orders", { on: "", headers: { "x-api-key": key } });
    assert.equal(used.status, 200, path);
    assert.equal(used.row.doubles[13], placeNumber({ "/info.php": "info", "/logs/error.log": "errors", "/.bash_history": "shell" }[path]));
  }
  for (const to of ["/api/v1/export/invoices.csv", "/git/floor.git"]) assert.equal((await ask(to, { on: "" })).none, false, to);
});

test("it is noted which one was read, and in which order", async () => {
  const ask = firm();
  assert.match((await ask("/.bash_history")).said, /the command history of the old server, number 1 of 4/);
  assert.match((await ask("/info.php")).said, /the settings of the old server, number 2 of 4/);
  const again = await ask("/.bash_history");
  assert.match(again.said, /the command history of the old server, again/);
  assert.match(again.tag, /^maze:old:[123]$/);
});

test("30 answers a day, then the server is gone until tomorrow", async () => {
  const ask = firm();
  for (let i = 0; i < OLD_PER_DAY; i++) assert.equal((await ask(FILES[i % 4])).status, 200, String(i));
  const gone = await ask("/info.php");
  assert.deepEqual([gone.status, gone.text], [503, "This server is switched off for the day.\n"]);
  assert.ok(Number(gone.headers.get("retry-after")) > 80000);
  assert.equal((await ask("/info.php", { ip: "198.51.100.77" })).status, 200, "for this one only");
  mock.timers.setTime(TUESDAY + 25 * HOUR);
  assert.equal((await ask("/info.php")).status, 200);
});

test("the domain itself sends on to it, and only while it is there", async () => {
  for (const [path, to] of [["/phpinfo.php", "/info.php"], ["/server-status", "/server-status"], ["/error_log", "/logs/error.log"], ["/.bash_history", "/.bash_history"]]) {
    const got = await firm()(path, { on: "" });
    assert.deepEqual([got.status, got.headers.get("location")], [302, `https://old.firm.test${to}`], path);
  }
  forget();
  assert.equal((await firm({ names: ["backup"] })("/phpinfo.php", { on: "" })).none, true, "not added");
  forget();
  const off = firm({ off: ["old"] });
  assert.equal((await off("/phpinfo.php", { on: "" })).none, true, "switched off");
  assert.equal((await off("/info.php")).none, true);
  // What is off or was never added is not named by the others.
  forget();
  const alone = Object.values(await all(firm({ names: ["old"], off: ["line", "code", "api"] }))).join("\n");
  assert.ok(!/https:\/\/(backup|ci)\.|invoices\.csv|\/git\/|app-[0-9a-z]{6}/i.test(alone));
  forget();
  assert.equal((await firm({ host: "plain.test" })("/info.php")).none, true, "never on a site that is real");
});

test("nothing points to a name that is only next on offer", () => {
  const names = ["api", "staging", "docs", "dev", "status", "intranet", "mail", "backup", "ci"].map((name) => ({ name, at: 1 }));
  normalizeSites({ v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names }] });
  assert.deepEqual([partOf("old.firm.test"), isAdded("old.firm.test"), isAdded("ci.firm.test")], ["old", false, true]);
});
