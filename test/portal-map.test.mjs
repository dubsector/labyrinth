// The source map of a made-up company's customer portal (portal-map.js).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { SourceMap } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { MAP_PER_DAY, MAP_WAYS, mapAt } from "../src/portal-map.js";
import { placeNumber } from "../src/planted.js";
import { KEYS } from "../src/store.js";
import { TOKENS } from "./lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const print = console.log;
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

function firm({ names = ["backup", "ci", "old"], off = [], company = "firm.test", db } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }] };
  return async (path, { ip = "203.0.113.9", ua = "x/1", headers = {} } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: company, LABYRINTH_DB: db,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
    };
    const before = rows.length;
    const url = path.startsWith("https:") ? path : `https://firm.test${path}`;
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, off } }).fetch(new Request(url, { headers: { "cf-connecting-ip": ip, "user-agent": ua, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows.length > before ? rows.at(-1) : null;
    return { status: res.status, text, headers: res.headers, none: text === "the site", row, said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "" };
  };
}
const read = async (ask, more) => JSON.parse((await ask("/portal/app.js.map", more)).text);

test("the portal's page names the script, the script its map, and the map is a sound one", async () => {
  const ask = firm();
  const page = await ask("/portal");
  assert.ok(page.text.includes('<script src="/portal/app.js"></script>'));
  assert.match(page.headers.get("content-security-policy"), /default-src 'none'/, "no browser runs it");
  const script = await ask("/portal/app.js");
  assert.match(script.headers.get("content-type"), /^text\/javascript/);
  assert.match(script.text, /\n\/\/# sourceMappingURL=app\.js\.map\n$/);
  assert.doesNotThrow(() => new Function(script.text));
  const map = await ask("/portal/app.js.map");
  assert.match(map.headers.get("content-type"), /^application\/json/);
  assert.match(map.headers.get("cache-control"), /no-store|no-cache|private|must-revalidate/);
  assert.ok(map.text.length < 8192, String(map.text.length));
  const its = JSON.parse(map.text);
  assert.deepEqual([its.version, its.sources.length, its.sourcesContent.length], [3, 5 - 1, 4]);
  assert.equal(new SourceMap(its).findEntry(0, 0).originalSource, "src/main.js");
  for (const text of [script.text, map.text, ...its.sourcesContent]) {
    for (const re of TOKENS) assert.ok(!re.test(text), String(re));
    assert.ok(!/undefined|NaN/.test(text));
    for (const m of text.matchAll(/https?:\/\/([^/\s"<]+)/g)) assert.match(m[1], /^(backup\.|ci\.|old\.)?firm\.test$/);
  }
  assert.match(map.row.blobs[10], /^maze:map:[123]$/);
  assert.equal(map.row.blobs[1], "map");
});

test("every address in it answers, and the record says where it was read", async () => {
  const ask = firm();
  const its = await read(ask);
  const urls = its.sourcesContent.flatMap((text) => [...text.matchAll(/https:\/\/[^\s"]+\?app=portal/g)].map((m) => m[0]));
  assert.ok(urls.length >= 9, String(urls.length));
  for (const url of urls) {
    const got = await ask(url);
    assert.equal(got.none, false, url);
    assert.match(got.said, /, from the source map/, url);
  }
  assert.doesNotMatch((await ask("/swagger/")).said, /source map/);
});

test("only what is there is named, and a key in it says where it was taken", async () => {
  const its = (await read(firm({ names: [], off: ["line", "signin"] }))).sourcesContent.join("\n");
  assert.ok(!/old\.|backup\.|ci\.|export\/|\/files\//.test(its) && its.includes("/api/v1/users"));
  assert.ok(!(await read(firm({ off: ["api"] }))).sourcesContent.join("\n").includes("/api/v1/users"));
  const ask = firm();
  const key = /apiKey: "([^"]+)"/.exec((await read(ask)).sourcesContent.join("\n"))[1];
  const used = await ask("/api/v1/users", { headers: { "x-api-key": key }, ip: "198.51.100.4" });
  assert.equal(used.row.doubles[13], placeNumber("map"));
});

test("the variants differ in what comes first and in how long they take", async () => {
  const db = d1();
  const ask = firm({ db });
  const seen = new Map();
  for (let i = 0; i < MAP_WAYS.length; i++) {
    const ip = `198.51.100.${i}`;
    await ask("/portal/app.js", { ip });
    db.db.prepare("UPDATE maze_visits SET variant = ? WHERE variant > 100").run(i);
    const got = await ask("/portal/app.js.map", { ip });
    const first = /routes = \{\n {2}(\w+)/.exec(JSON.parse(got.text).sourcesContent[1])[1];
    seen.set(got.tag, first);
  }
  assert.deepEqual([...seen].sort(), [["maze:map:1", "exportInvoices"], ["maze:map:2", "customers"], ["maze:map:3", "backups"]]);
  assert.ok(MAP_WAYS.every((w) => w.holdMs >= 3000 && w.holdMs <= 30000));
});

test("after ten answers they are off for a day", async () => {
  const ask = firm();
  for (let i = 0; i < MAP_PER_DAY; i++) assert.equal((await ask(i % 2 ? "/main.js.map" : "/portal/app.js.map")).status, 200, String(i));
  const done = await ask("/portal/app.js.map");
  assert.deepEqual([done.status, done.text], [403, "Source maps are switched off until tomorrow.\n"]);
  mock.timers.setTime(TUESDAY + 23 * HOUR);
  assert.equal((await ask("/portal/app.js.map")).status, 403);
  mock.timers.setTime(TUESDAY + 25 * HOUR);
  assert.equal((await ask("/portal/app.js.map")).status, 200);
});

test("the names bots try lead to it, and it is only on a company that has it", async () => {
  for (const path of ["/main.js.map", "/js/app.js.map", "/static/js/main.js.map", "/assets/index.min.js.map", "/bundle.js.map"]) assert.equal(mapAt(path), "map", path);
  for (const path of ["/env.js", "/js/env.js", "/env-config.js", "/runtime-config.js", "/static/env.js"]) assert.equal(mapAt(path), "settings", path);
  for (const path of ["/config.js", "/js/app.js", "/jquery.js.map", "/a/b/c/d/app.js.map", "/app.js"]) assert.equal(mapAt(path), "", path);
  const settings = await firm()("/js/env.js");
  assert.doesNotThrow(() => new Function(settings.text));
  assert.ok(settings.text.includes("sourceMappingURL=app.js.map"));
  const off = firm({ off: ["map"] });
  assert.equal((await off("/portal/app.js.map")).none, true);
  assert.ok(!(await off("/portal")).text.includes("app.js"));
  const real = firm({ company: "" });
  for (const path of ["/portal/app.js", "/main.js.map", "/env.js"]) assert.equal((await real(path)).none, true, path);
});
