// What the maze tries (places.js, trials.js), as visitors get it: which choice, that it stays
// the same, that without a plan nothing changed, and what is written down of it.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { whoIs } from "../src/memory.js";
import { NAMES } from "../src/onward.js";
import { OLD_WAYS } from "../src/old.js";
import { MAP_WAYS } from "../src/portal-map.js";
import { PARTS, PLACES, valueOf } from "../src/places.js";
import { clientOf } from "../src/record.js";
import { KEYS } from "../src/store.js";
import { groupOf, pack, readCode, unpack } from "../src/trials.js";
import { VITE_WAYS } from "../src/vite.js";
import { TOKENS } from "./lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const DAY = 86400000;
const STORY = {
  name: "Example Co", app: "floor", on: ["vite", "shell", "onward"],
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const HERE = ["api", "staging", "docs", "dev", "status", "intranet", "backup", "ci", "old", "portal"];
console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
// Nobody waits here. How long it would have been is added up.
const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
let waited = [];
globalThis.setTimeout = (run, ms, ...more) => (/took too long/.test(run) ? real.set(run, ms, ...more) : (waited.push(ms), setImmediate(run, ...more)));
globalThis.clearTimeout = (timer) => (timer && timer.constructor.name === "Immediate" ? clearImmediate(timer) : real.clear(timer));
// The same chance in every run.
let seed = 1;
Math.random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
test.beforeEach(() => (forget(), (seed = 1), mock.timers.setTime(TUESDAY)));

function d1() {
  const db = new DatabaseSync(":memory:");
  const count = { reads: 0 };
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => (count.reads++, { results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, count, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}

// One company. `docs` is what lies in the store, and can be changed in between.
function firm({ plan = null, db = d1(), off = [], names = HERE, secret = SEED } = {}) {
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }, { host: "real.test", name: "", at: 1, minotaur: true, api: true }] };
  const docs = { [KEYS.sites]: sites, [KEYS.maze]: { v: 1, day: 1, trials: plan } };
  const reads = {};
  const kv = { down: false, get: async (key) => {
    reads[key] = (reads[key] || 0) + 1;
    if (kv.down) throw new Error("the store is down");
    return docs[key] || null;
  } };
  const requestOf = (path, { ip, method, ua, headers, body }) => {
    const [, name, rest] = /^([a-z]*)(\/.*)$/.exec(path);
    const sent = body === undefined ? {} : { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) };
    return new Request(name === "real" ? `https://real.test${rest}` : `https://${name ? `${name}.` : ""}firm.test${rest}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": ua, ...sent, ...headers } });
  };
  const ask = async (path, { ip = "203.0.113.9", method = "GET", ua = "x/1", headers = {}, body, more = {} } = {}) => {
    const rows = [];
    const waits = [];
    const env = {
      LABYRINTH_SEED: secret, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db, LABYRINTH_KV: kv,
      LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000", LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) }, ...more,
    };
    waited = [];
    const story = path.startsWith("real/") ? {} : { story: { ...STORY, off } };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, story).fetch(requestOf(path, { ip, method, ua, headers, body }), env, { waitUntil: (p) => waits.push(p) });
    const pieces = [];
    if (res.body) for await (const piece of res.body) pieces.push(Buffer.from(piece));
    const times = waited;
    await Promise.all(waits);
    const row = rows.at(-1);
    const text = Buffer.concat(pieces).toString();
    const double = row ? row.doubles[15] : 0;
    return { status: res.status, headers: Object.fromEntries(res.headers), text, none: text === "the site", pieces, times, row, ms: row ? row.doubles[3] : 0, tests: double % 4, code: Math.floor(double / 4), tried: readCode(Math.floor(double / 4)), said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "" };
  };
  return { ask, docs, kv, reads, db, requestOf };
}

const SALT = "0123456789abcdef0123456789abcdef";
// Everybody but the tenth that is left alone gets these choices: { "old.wait": 1 }. The rest gets the first.
const planOf = (choices, more = {}) => ({ v: 1, salt: SALT, on: true, research: 0, from: 0, now: Object.fromEntries(Object.entries(PLACES).map(([key, { choices: all }]) => [key, { "*": all.map((_, c) => (c === (choices[key] || 0) ? 1 : 0)) }])), ...more });
const even = (more = {}) => ({ v: 1, salt: SALT, on: true, research: 2, from: 0, now: Object.fromEntries(Object.entries(PLACES).map(([key, { choices: all }]) => [key, { "*": all.map(() => 1 / all.length) }])), ...more });
const inGroup = (group, research = 0, skip = 0) => {
  for (let i = 0; ; i++) if (groupOf(`10.7.${i % 256}.9`, research) === group && skip-- === 0) return `10.7.${i % 256}.9`;
};
const LEARNED = inGroup(3);
const lines = Object.keys(NAMES);
// A name that sends on somewhere else than to the sign-in, and its door.
const awayOf = async (ask) => {
  for (const name of lines) {
    const got = await ask(name);
    if (got.status === 302 && !got.headers.location.startsWith("/login")) return name;
  }
  return "";
};
const VITE_FILE = "staging/@fs/root/.aws/credentials?raw??";
const VITE_LONG = "staging/@fs/root/.bash_history?raw??";
// By the part: where it can be seen, with the places that show there.
const SEEN = {
  sent: [["/phpinfo.php", ["wait"]], ["/.bash_history", ["wait"]]],
  old: [["old/info.php", ["wait", "names"]], ["old/logs/error.log", ["wait", "lead"]], ["old/.bash_history", ["wait", "lead"]], ["old/server-status", ["wait"]], ["old/", []]],
  files: [["/.env", ["beside"]], ["/config.json", ["beside"]], ["/.claude/settings.json", ["beside"]], ["docs/.env", ["beside"]]],
  map: [["/portal/app.js.map", ["wait", "lead"]], ["/portal/app.js", []]],
  vite: [[VITE_FILE, ["wait"]], [VITE_LONG, ["wait", "lead"]], ["staging/@vite/client", []], ["staging/@fs/etc/hosts?raw??", ["wait"]], ["docs/@fs/etc/passwd", []]],
  line: [["/api/v1/export/invoices.csv", ["way"]]],
};
const only = (part, tried) => PARTS[part].places.filter((_, i) => tried.choices[i] !== null).map(({ id }) => id);

test("every choice of every place passes the rules of its answer, and shows what was chosen", async () => {
  const cases = Object.values(PLACES).filter(({ part }) => SEEN[part] || part === "onward").flatMap((place) => place.choices.map((_, c) => [place, c]));
  for (const [place, c] of cases) {
    forget();
    const { ask } = firm({ plan: planOf({ [place.key]: c }) });
    const paths = place.part === "onward" ? [await awayOf(ask)] : SEEN[place.part].map(([path]) => path);
    for (const path of paths) {
      const got = await ask(path, { ip: LEARNED });
      const what = `${place.key} ${c} ${path}`;
      assert.ok(!got.none && got.status < 500 && got.text.length < 65536, what);
      if (place.part !== "files") assert.ok(got.ms <= 30000, `${what} takes ${got.ms}`);
      assert.ok(!/undefined|NaN|\[object/.test(got.text), what);
      for (const re of TOKENS) assert.ok(!re.test(got.text), `${what} ${re}`);
      for (const [, host] of got.text.matchAll(/https?:\/\/([^/\s"'<\\]+)/g)) assert.match(host, /^(?:[a-z]+\.)?firm\.test(?::\d+)?$|^(?:www\.)?w3\.org$|^vite\.dev$/, what);
      assert.deepEqual([got.tried.part, got.tried.group], [place.part, 3], what);
      const at = PLACES[place.key].at;
      if (got.tried.choices[at] !== null) assert.equal(got.tried.choices[at], c, what);
      if (place.id === "wait" && got.tried.choices[at] !== null) {
        const ms = valueOf(place.part, "wait", c);
        assert.ok(ms ? got.ms >= 0.6 * ms && got.ms <= 1.4 * ms : got.ms < 3000, `${what} takes ${got.ms}`);
      }
    }
  }
});

test("without a plan it is all as it was, and whoever had a variant keeps it", async () => {
  const paths = Object.values(SEEN).flat().map(([path]) => path);
  const its = async (ask, ip) => {
    const out = [];
    for (const path of paths) {
      seed = 7;
      const { status, headers, text, ms, pieces, tag } = await ask(path, { ip });
      out.push({ path, status, headers, text, ms, pieces: pieces.map((one) => one.length), tag });
    }
    return out;
  };
  const ip = LEARNED;
  const none = await its(firm().ask, ip);
  // Nobody has a plan before the daily job wrote one, or while it is off, or damaged.
  for (const plan of [{ on: true }, planOf({ "old.wait": 1, "sent.wait": 1 }, { on: false }), "x"]) {
    forget();
    assert.deepEqual(await its(firm({ plan }).ask, ip), none);
  }
  const modules = Object.entries({ old: OLD_WAYS, map: MAP_WAYS, vite: VITE_WAYS });
  for (const way of [0, 1, 2]) {
    // Under the name of today, and under the one with the program in it.
    for (const older of [false, true]) {
      const seen = {};
      for (const plan of [null, planOf({ "old.wait": 1, "old.names": 2, "old.lead": 1, "map.wait": 1, "map.lead": 1, "vite.wait": 1, "vite.lead": 1 })]) {
        forget();
        const { ask, db, requestOf } = firm({ plan });
        await ask("old/", { ip });
        const { headerNames, transport } = clientOf(requestOf("old/", { ip, method: "GET", ua: "x/1", headers: {} }));
        db.db.exec("DELETE FROM maze_visits");
        for (const [part] of modules) db.db.prepare("INSERT INTO maze_visits VALUES (?, ?, '', ?, ?, 5, 0, 0, 0, '{}')").run(whoIs(SEED, "firm.test", ip, older && part !== "vite" ? { headerNames, transport } : {}), part, way, TUESDAY / 1000 - 3600);
        for (const [part, ways] of modules) {
          const [path] = SEEN[part][0];
          seed = 7;
          const got = await ask(path, { ip });
          const what = `${part} ${way} ${older}`;
          assert.equal(got.tag, `maze:${part}:${way + 1}`, what);
          assert.deepEqual([got.tried.group, got.tried.part, got.tried.choices], [0, part, [null, null, null, null]], what);
          assert.ok(got.ms > 0.6 * ways[way].holdMs && got.ms < 1.4 * ways[way].holdMs, `${what} takes ${got.ms}`);
          const told = JSON.stringify([got.text, got.ms, got.pieces.map((one) => one.length), got.headers]);
          assert.equal((seen[part] ||= told), told, `${what} is the same with a plan`);
          if (way === 0) assert.equal(got.text, none.find((one) => one.path === path).text, what);
        }
        // What it had is kept under the name of today, as it was.
        const rows = db.db.prepare("SELECT part, variant, n FROM maze_visits WHERE who = ?").all(whoIs(SEED, "firm.test", ip, {}));
        assert.deepEqual(rows.map((r) => [r.part, r.variant, r.n]).sort(), modules.map(([part]) => [part, way, 6]).sort());
      }
    }
  }
});

test("a HEAD says what the GET would, and several at once and other programs get the same", async () => {
  for (const [group, research] of [[1, 2], [2, 2], [3, 2]]) {
    for (let k = 0; k < 6; k++) {
      forget();
      const ip = inGroup(group, research, k);
      const { ask } = firm({ plan: even() });
      for (const [path] of Object.values(SEEN).flat().filter(([path]) => path !== "/api/v1/export/invoices.csv")) {
        const head = await ask(path, { ip, method: "HEAD" });
        const got = await ask(path, { ip });
        assert.equal(head.status, got.status, path);
        assert.equal(head.code, 0, "and nothing is written down of it");
        for (const name of ["content-length", "etag", "last-modified", "location", "content-type"]) if (head.headers[name] && got.headers[name]) assert.equal(head.headers[name], got.headers[name], `${path} ${name}`);
        if (head.headers["content-length"] && got.status === 200) assert.equal(Number(head.headers["content-length"]), Buffer.byteLength(got.text), path);
      }
    }
  }
  // All at once, before there is any row, and by two programs.
  for (let k = 0; k < 8; k++) {
    forget();
    const ip = inGroup(2, 2, k);
    const { ask, db } = firm({ plan: even() });
    const all = await Promise.all([0, 1, 2, 3].map((i) => ask("old/info.php", { ip, ua: i % 2 ? "y/2" : "x/1", headers: i % 2 ? { accept: "*/*", "accept-language": "en" } : {} })));
    assert.equal(new Set(all.map((got) => got.text)).size, 1);
    assert.equal(new Set(all.map((got) => got.code)).size, 1);
    assert.equal(db.db.prepare("SELECT count(*) AS n FROM maze_visits").get().n, 1);
  }
});

test("whoever has a choice keeps it, however the lists move", async () => {
  const { ask, docs, db } = firm({ plan: planOf({ "old.names": 1, "old.wait": 2 }) });
  const first = await ask("old/info.php", { ip: LEARNED });
  assert.deepEqual(unpack(db.db.prepare("SELECT variant FROM maze_visits").get().variant), { group: 3, choices: [2, 1, 0, 0], old: null });
  docs[KEYS.maze] = { v: 1, trials: planOf({ "old.names": 2, "old.wait": 1, "old.lead": 1 }) };
  mock.timers.setTime(TUESDAY + 6 * 3600000);
  forget();
  const later = await ask("old/info.php", { ip: LEARNED });
  assert.deepEqual([later.text, later.code], [first.text, first.code]);
  assert.notEqual((await ask("old/info.php", { ip: inGroup(3, 0, 1) })).text, first.text);
});

test("the log and the history of two visitors differ in nothing but a key", async () => {
  const { ask } = firm({ plan: even() });
  for (const path of ["old/logs/error.log", "old/.bash_history", "old/server-status"]) {
    const all = [];
    for (let k = 0; k < 12; k++) all.push(await ask(path, { ip: inGroup(2, 2, k) }));
    assert.equal(new Set(all.map((got) => got.text.replace(/app-[0-9a-f]{20}/g, "key"))).size, 1, path);
    if (path !== "old/server-status") assert.equal(new Set(all.map((got) => [got.headers["last-modified"], got.text.length].join())).size, 1, path);
  }
  const names = new Set();
  for (let k = 0; k < 12; k++) names.add((await ask("old/info.php", { ip: inGroup(2, 2, k) })).text.replace(/app-[0-9a-f]{20}/g, "key"));
  assert.equal(names.size, 3, "only the settings page does");
});

// What a program has when it gives up after so many seconds or bytes: how long it was held,
// and whether the last thing planted reached it.
function leaves(got, ends, { seconds = Infinity, bytes = Infinity }) {
  let at = 0;
  let size = 0;
  for (let i = 0; i < got.pieces.length && size < bytes; i++) {
    const wait = got.times[i + got.times.length - got.pieces.length] / 1000;
    if (at + wait > seconds) return { held: seconds, has: size >= ends };
    at += wait;
    size += got.pieces[i].length;
  }
  return { held: at, has: Math.min(size, bytes) >= ends };
}
const planted = (path, text) => {
  const marks = path.includes("info") ? [/app-[0-9a-f]{20}/g, /https:\/\/(?:backup|ci)\.firm\.test[^\s"<]*/g, /invoices\.csv|floor\.git/g] : [/app-[0-9a-f]{20}/g, /https:\/\/backup\.firm\.test/g];
  if (path.includes("log")) marks.splice(0, 2, /https:\/\/(?:backup|ci)\.firm\.test[^\s"<]*/g);
  return Math.max(...marks.flatMap((mark) => [...text.matchAll(mark)].map((m) => Buffer.byteLength(text.slice(0, m.index + m[0].length)))), 0);
};

test("no choice is worse than the first for every kind of bot, and no first piece gives itself away", async () => {
  const bots = [{ seconds: 1 }, { seconds: 3 }, { seconds: 8 }, { seconds: 15 }, { bytes: 1024 }, {}];
  for (const key of ["sent.wait", "old.wait", "old.lead", "map.wait", "map.lead", "vite.wait", "vite.lead"]) {
    const { part, choices, id } = PLACES[key];
    const [path] = SEEN[part].find(([, shows]) => shows.includes(id));
    const got = [];
    for (const c of choices.keys()) {
      forget();
      seed = 3;
      got.push(await firm({ plan: planOf({ [key]: c, ...(key === "old.lead" && { "old.wait": 2 }) }) }).ask(path, { ip: LEARNED }));
    }
    const ends = part === "sent" ? 1 : planted(path, got[0].text);
    assert.ok(ends > 0, path);
    const at = got.map((one) => bots.map((bot) => leaves(one, ends, bot)));
    for (const c of [...choices.keys()].slice(1)) assert.ok(bots.some((_, b) => at[c][b].held > at[0][b].held + 0.01 || (at[c][b].has && !at[0][b].has)), `${key} ${c}: ${JSON.stringify(at)}`);
  }
  const shares = new Set();
  for (const secret of ["0123456789abcdef", "f00dfeedcafe4321", "1a2b3c4d5e6f7081", "9b8a7c6d5e4f3021"].map((one) => one.repeat(4))) {
    forget();
    const { ask } = firm({ secret, plan: planOf({ "old.lead": 1, "map.lead": 1 }) });
    for (const path of ["old/info.php", "old/logs/error.log", "old/.bash_history", "/portal/app.js.map"]) {
      const got = await ask(path, { ip: LEARNED });
      shares.add(Math.round((100 * got.pieces[0].length) / got.text.length));
    }
  }
  assert.ok(shares.size >= 8, [...shares].join());
});

test("with everything planted first, the first piece holds it, ends with a line, and the time is the same", async () => {
  for (const [path, key] of [["old/info.php", ""], ["old/logs/error.log", "old.lead"], ["old/.bash_history", "old.lead"], ["/portal/app.js.map", "map.lead"], [VITE_FILE, ""], ["staging/@fs/root/.bash_history", "vite.lead"]]) {
    for (const names of path === "old/info.php" ? [0, 1, 2] : [0]) {
      const all = [];
      for (const lead of [0, 1]) {
        forget();
        const { ask } = firm({ plan: planOf({ "old.lead": lead, "map.lead": lead, "vite.lead": lead, "old.names": names }) });
        // The files of the development server are open to whoever opened its lock.
        if (path.startsWith("staging/")) await ask("staging/@id/__vite-browser-external:%60);zq7mark(%60", { ip: LEARNED });
        seed = 5;
        all.push(await ask(path, { ip: LEARNED }));
      }
      const [slow, first] = all;
      const what = `${path} ${names}`;
      assert.equal(first.text, slow.text, what);
      assert.equal(first.ms, slow.ms, `${what}: the time is the same`);
      // Where next to nothing follows the last planted line, it is no different, and not recorded.
      if (!key) {
        assert.deepEqual([first.pieces, first.code], [slow.pieces, slow.code], what);
        continue;
      }
      const head = first.pieces[0].toString();
      assert.ok(first.text.length - head.length >= 100, `${what}: ${first.text.length - head.length} are left to hold it with`);
      const rest = first.text.slice(head.length);
      assert.doesNotMatch(rest, /app-[0-9a-f]{20}/, what);
      assert.ok(head.length > slow.pieces[0].length, what);
      assert.ok(head.endsWith("\n") || rest.length < 2 || !rest.slice(0, 200).includes("\n"), `${what}: ${JSON.stringify(head.slice(-40))}`);
    }
  }
});

test("what is written down says which part, which group and what could be seen, for every choice alike", async () => {
  for (const c of [0, 1]) {
    forget();
    const { ask } = firm({ plan: planOf(Object.fromEntries(Object.entries(PLACES).filter(([, { part }]) => PARTS[part].busy || part === "map" || part === "vite").map(([key]) => [key, c]))) });
    for (const [part, list] of Object.entries(SEEN)) {
      for (const [path, shows] of list) {
        const got = await ask(path, { ip: LEARNED });
        assert.ok(got.tried, path);
        assert.deepEqual([got.tried.part, got.tried.group, only(part, got.tried)], [part, 3, shows], `${path} ${c}`);
        assert.ok(got.tried.choices.every((one) => one === null || one === (part === "line" ? 0 : c)), path);
      }
    }
    const away = await awayOf(firm({ plan: planOf({}) }).ask);
    const sent = await ask(away, { ip: LEARNED });
    assert.deepEqual([sent.tried.part, sent.tried.choices[0]], ["onward", c]);
    // A quiet part has its one way where it takes its time, and nothing in a refusal at once.
    assert.equal((await ask("/api/v1/queue/9999", { ip: LEARNED })).tried.choices[0], null);
    // The tests of a page are still what they were.
    for (const path of ["/portal", "/login", "/swagger/"]) assert.equal((await ask(path, { ip: LEARNED })).code, 0, path);
  }
  const alone = inGroup(1);
  forget();
  const { ask } = firm({ plan: planOf({ "old.names": 1, "sent.wait": 1, "files.beside": 1 }) });
  for (const path of ["old/info.php", "/phpinfo.php", "/.env"]) {
    const { tried } = await ask(path, { ip: alone });
    assert.deepEqual([tried.group, tried.choices.filter((one) => one !== null && one !== 0)], [1, []], path);
  }
});

test("nothing is written down where nothing is tried, and as group 0 where it cannot count", async () => {
  const plan = planOf({ "old.names": 1, "files.beside": 1 });
  const { ask, kv } = firm({ plan });
  const ip = LEARNED;
  for (const path of ["real/.env", "real/phpinfo.php", "/backup.sql", "/swagger.json", "/robots.txt", "/wp-login.php"]) assert.equal((await ask(path, { ip })).code, 0, path);
  const got = await ask("/.env", { ip });
  assert.ok(got.code > 0);
  const same = await ask("/.env", { ip, headers: { "if-none-match": got.headers.etag || "\"x\"" } });
  if (got.headers.etag) assert.deepEqual([same.status, same.code], [304, 0]);
  const log = await ask("old/.bash_history", { ip });
  assert.deepEqual([(await ask("old/.bash_history", { ip, headers: { "if-none-match": log.headers.etag } })).code, Boolean(log.headers.etag)], [0, true]);
  // The database cannot say who it is.
  const down = { prepare: () => ({ bind: () => ({ all: async () => { throw new Error("over the limit"); }, run: async () => { throw new Error("over the limit"); } }) }), batch: async () => {} };
  forget();
  const blind = firm({ plan, db: down });
  // What it saw is known all the same, and it is to keep that.
  assert.deepEqual([(await blind.ask("old/info.php", { ip })).tried, (await blind.ask("/.env", { ip })).tried.group], [{ group: 0, part: "old", choices: [0, 1, null, null] }, 3]);
  // The store does not answer: what is held goes on, for ten minutes with a record.
  forget();
  await ask("/.env", { ip });
  kv.down = true;
  mock.timers.setTime(TUESDAY + 6 * 60000);
  const held = await ask("/.env", { ip });
  assert.deepEqual([held.text, held.code > 0], [got.text, true]);
  mock.timers.setTime(TUESDAY + 11 * 60000);
  const older = await ask("/.env", { ip });
  assert.deepEqual([older.text, older.tried.group, older.tried.choices[0]], [got.text, 0, 1]);
});

test("a request reads nothing more, a copy reads the plan every five minutes, and never for a real site", async () => {
  const plan = planOf({ "files.beside": 1 });
  const { ask, reads, db, docs } = firm({ plan });
  for (const path of ["real/.env", "real/phpinfo.php", "real/admin", "real/old-site"]) await ask(path);
  assert.deepEqual([reads[KEYS.maze], db.count.reads], [undefined, 0]);
  await ask("/phpinfo.php", { ip: LEARNED });
  assert.deepEqual([reads[KEYS.maze], reads[KEYS.usage], db.count.reads], [1, 1, 0], "a cold one");
  const before = { ...reads };
  for (const path of ["/.env", "/config.json", "/phpinfo.php", "/admin", "docs/.env", "/swagger.json"]) await ask(path, { ip: LEARNED });
  assert.deepEqual([reads, db.count.reads], [before, 0], "a warm one");
  await ask("old/info.php", { ip: LEARNED });
  const once = db.count.reads;
  await ask("old/info.php", { ip: LEARNED });
  assert.deepEqual([reads, db.count.reads - once], [before, 1], "a module asks once, as ever");
  // One that was idle for three hours does not serve by what it held.
  assert.match((await ask("/.env", { ip: LEARNED })).text, /^API_URL=/m);
  docs[KEYS.maze] = { v: 1, trials: planOf({}) };
  mock.timers.setTime(TUESDAY + 3 * 3600000);
  const next = await ask("/.env", { ip: LEARNED });
  assert.match(next.text, /^VAULT_PATH=\/mcp$/m);
  assert.equal(reads[KEYS.maze], 2);
});

test("switched off or put back by the owner, it is as it was with the next request", async () => {
  const all = { "old.names": 2, "old.wait": 2, "sent.wait": 1, "files.beside": 1, "onward.door": 1 };
  const { ask, docs } = firm({ plan: planOf(all) });
  const ip = LEARNED;
  const away = await awayOf(firm().ask);
  const its = async () => [(await ask("old/info.php", { ip })).text, (await ask("/phpinfo.php", { ip })).ms > 3000, /^API_URL=/m.test((await ask("/.env", { ip })).text), (await ask(away, { ip })).headers.location.startsWith("/login")];
  forget();
  const tried = await its();
  assert.deepEqual(tried.slice(1), [true, true, true]);
  const pins = Object.fromEntries(Object.keys(all).map((key) => [key, TUESDAY / 1000 + 86400]));
  for (const trials of [planOf(all, { on: false }), planOf(all, { pins })]) {
    docs[KEYS.maze] = { v: 1, trials };
    forget();
    const [page, ...others] = await its();
    assert.deepEqual(others, [false, false, false]);
    assert.match(page, /app-[0-9a-f]{20}/, "the first names the key");
  }
  // On again, a module goes on with what it showed last, so that nobody sees it change twice.
  docs[KEYS.maze] = { v: 1, trials: planOf(all) };
  forget();
  const [page, ...others] = await its();
  assert.match(page, /app-[0-9a-f]{20}/);
  assert.deepEqual(others, tried.slice(1));
});

test("what stands next to the key is the same wherever the file is read, and leads to the API", async () => {
  const ip = LEARNED;
  const [was, now] = [0, 1].map((c) => firm({ plan: planOf({ "files.beside": c }) }));
  const read = async ({ ask }, path, more) => (forget(), ask(path, { ip, ...more }));
  for (const path of ["/.env", "docs/.env", "/.env.production"]) {
    const [a, b] = [await read(was, path), await read(now, path)];
    const at = b.text.split("\n").filter((line, i) => line !== a.text.split("\n")[i]);
    assert.deepEqual([at, a.text.split("\n").length], [["API_URL=https://firm.test/api/v1"], b.text.split("\n").length], path);
    assert.match(b.text, /^APP_ADMIN_PASSWORD=app-[0-9a-f]{20}\nAPI_URL=/m);
  }
  for (const path of ["/config.json", "/.claude/settings.json"]) {
    const [a, b] = [await read(was, path), await read(now, path)];
    for (const one of [a, b]) assert.doesNotThrow(() => JSON.parse(one.text), path);
    assert.ok(a.text.includes('"/mcp"') && !a.text.includes("api_url"), path);
    assert.match(b.text, /"api_url": ?"https:\/\/firm\.test\/api\/v1"/, path);
  }
  // Through the development server.
  const open = await now.ask("docs/.env", { ip });
  const [, root] = /outside of Vite serving allow list[\s\S]*?- ([^\s<]+)/.exec((await now.ask("docs/@fs/etc/passwd", { ip })).text);
  assert.equal((await now.ask(`docs/@fs${root}/.env?raw??`, { ip })).text, `export default ${JSON.stringify(open.text)}\n`, "one file by both of its addresses");
  // The folder of the notes has it as it was.
  const [, note] = /in the (handover-[0-9a-f]+) folder/.exec((await read(now, "/.env")).text);
  const notes = [];
  for (const one of [was, now]) notes.push((await read(one, `/ops/${note}/prod.env`)).text);
  assert.ok(notes[0].length > 50 && notes[0] !== "the site");
  assert.equal(notes[1], notes[0]);
  // The address is the one of an API that answers to this key.
  const [, key] = /APP_ADMIN_PASSWORD=(\S+)/.exec((await now.ask("/.env", { ip })).text);
  assert.equal((await now.ask("/api/v1/orders", { ip, headers: { "x-api-key": key } })).status, 200);
  assert.equal((await now.ask("/api/v1/users", { ip })).status, 200);
  const base = await now.ask(new URL(/^API_URL=(\S+)$/m.exec(open.text)[1]).pathname, { ip });
  assert.deepEqual([base.status, JSON.parse(base.text).base], [200, "/api/v1"]);
  // Without an API there is nothing to point to.
  forget();
  const without = await firm({ plan: planOf({ "files.beside": 1 }), off: ["api"] }).ask("/.env", { ip });
  assert.ok(!without.text.includes("API_URL"));
  assert.ok(!without.none && without.text.includes("VAULT_PATH=/mcp") && without.code === 0);
});

test("both doors of every name are there and know who comes, and the same names send on for all", async () => {
  const seen = new Set();
  for (let i = 0; i < 24; i++) {
    const secret = i.toString(16).padStart(16, "0").repeat(4);
    forget();
    const own = firm({ secret, plan: planOf({}) });
    const other = firm({ secret, plan: planOf({ "onward.door": 1 }) });
    const sent = [];
    for (const { ask } of [own, other]) {
      forget();
      const its = {};
      for (const name of lines) {
        const got = await ask(name, { ip: LEARNED });
        if (got.status === 302 && /sent on from/.test(got.said)) its[name] = got;
      }
      sent.push(its);
    }
    assert.deepEqual(Object.keys(sent[0]), Object.keys(sent[1]));
    for (const name of Object.keys(sent[0])) {
      seen.add(name);
      assert.match(sent[1][name].headers.location, /^\/login\?/, name);
      assert.equal(sent[0][name].code === 0, NAMES[name] === "signin", `${name}: one that has the sign-in as its own door is not in it`);
      for (const [k, its] of sent.entries()) {
        const to = new URL(its[name].headers.location, "https://firm.test");
        const at = to.hostname === "firm.test" ? "" : to.hostname.split(".")[0];
        forget();
        const there = await (k ? other : own).ask(`${at}${to.pathname}${to.search}`, { ip: LEARNED });
        assert.ok(!there.none && there.status < 400, `${name}: ${to}`);
        if (to.search) assert.match(there.said, new RegExp(`by a redirect from ${name}`), String(to));
      }
    }
  }
  assert.ok(seen.size > 12, [...seen].join());
});

test("all visitors of one network get the same, also after the lists moved, at another site and by another program", async () => {
  const { ask, docs, db } = firm({ plan: planOf({ "old.names": 1, "old.wait": 2 }) });
  const other = LEARNED.replace(/\.9$/, ".77");
  const first = await ask("old/info.php", { ip: LEARNED });
  assert.deepEqual(first.tried.choices, [2, 1, null, null]);
  docs[KEYS.maze] = { v: 1, trials: planOf({ "old.names": 2, "old.wait": 1 }) };
  mock.timers.setTime(TUESDAY + 6 * 3600000);
  forget();
  for (const more of [{}, { ua: "y/2", headers: { accept: "*/*", "accept-language": "en" } }]) assert.deepEqual((await ask("old/info.php", { ip: other, ...more })).tried, first.tried);
  assert.deepEqual((await ask("old/info.php", { ip: inGroup(3, 0, 1) })).tried.choices, [1, 2, null, null], "a new network goes by the new lists");
  // One line for a network and a module, without its address, written again only once a day.
  const rows = () => db.db.prepare("SELECT * FROM maze_networks ORDER BY at").all().map((r) => ({ ...r }));
  assert.equal(rows().length, 2);
  assert.ok(rows().every(({ net }) => /^[0-9a-f]{16}$/.test(net)));
  const [was] = rows();
  assert.equal(was.at, TUESDAY / 1000);
  mock.timers.setTime(TUESDAY + 30 * 3600000);
  forget();
  await ask("old/info.php", { ip: other });
  assert.equal(rows().at(-1).at, TUESDAY / 1000 + 30 * 3600);
  assert.equal(rows().at(-1).variant, was.variant);
  // Put back, all of them see that, and go on with it.
  docs[KEYS.maze] = { v: 1, trials: planOf({ "old.names": 2 }, { pins: { "old.names": TUESDAY } }) };
  forget();
  assert.equal((await ask("old/info.php", { ip: other })).tried.choices[1], 0);
  docs[KEYS.maze] = { v: 1, trials: planOf({ "old.names": 2 }) };
  forget();
  for (const ip of [LEARNED, other]) assert.equal((await ask("old/info.php", { ip })).tried.choices[1], 0, ip);
});

test("whoever has a row keeps what it has while the plan is lost, and is still counted by its group", async () => {
  const { ask, docs } = firm({ plan: planOf({ "old.names": 1, "old.wait": 2 }) });
  const first = await ask("old/info.php", { ip: LEARNED });
  for (const trials of [null, { salt: SALT, on: true }]) {
    docs[KEYS.maze] = { v: 1, trials };
    forget();
    const got = await ask("old/info.php", { ip: LEARNED });
    assert.deepEqual([got.text, got.code], [first.text, first.code]);
  }
});

test("a wait that the settings cut short is not written down, as nobody could see it", async () => {
  const { ask } = firm({ plan: planOf({ "old.wait": 2, "sent.wait": 1 }) });
  mock.timers.setTime(TUESDAY);
  const got = await ask("old/info.php", { ip: LEARNED, more: { LABYRINTH_MAX_DELAY_MS: "12000" } });
  assert.ok(got.ms <= 12000);
  assert.deepEqual(got.tried.choices, [null, 0, null, null]);
  assert.equal((await ask("/phpinfo.php", { ip: LEARNED, more: { LABYRINTH_MAX_DELAY_MS: "12000" } })).tried.choices[0], 1, "5 seconds fit into 12");
});

test("while one request asks for the plan anew, the others go on with the one there is", async () => {
  const { ask, reads, kv, docs } = firm({ plan: planOf({ "files.beside": 1 }) });
  await ask("/.env", { ip: LEARNED });
  mock.timers.setTime(TUESDAY + 6 * 60000);
  // The first one never hears from the store, as if its visitor had hung up.
  const { get } = kv;
  let asked = 0;
  kv.get = (key) => (key === KEYS.maze && !asked++ ? new Promise(() => {}) : get(key));
  void ask("/.env", { ip: LEARNED });
  await new Promise((done) => setImmediate(done));
  const all = await Promise.all(Array.from({ length: 8 }, () => ask("/.env", { ip: LEARNED })));
  assert.ok(all.every(({ text }) => /^API_URL=/m.test(text)));
  assert.deepEqual([asked, reads[KEYS.maze]], [1, 1]);
  // And after a few seconds the next one asks.
  docs[KEYS.maze] = { v: 1, trials: planOf({}) };
  mock.timers.setTime(TUESDAY + 6 * 60000 + 6000);
  assert.match((await ask("/.env", { ip: LEARNED })).text, /^VAULT_PATH=/m);
});

test("a copy that nobody asked for a while does not go on with the plan it had, whoever asks for several things at once", async () => {
  const PATHS = ["/.env", "/.env.bak", "/config.json", "/.env.old"];
  for (const [now, says] of [[planOf({}), /vault_path/i], [{ ...planOf({ "files.beside": 1 }), on: false }, /vault_path/i], [planOf({ "files.beside": 1 }), /api_url/i]]) {
    forget();
    mock.timers.setTime(TUESDAY);
    const { ask, docs } = firm({ plan: planOf({ "files.beside": /api/.test(says.source) ? 0 : 1 }) });
    await ask("/.env", { ip: "10.99.9.9" });
    docs[KEYS.maze] = { v: 1, trials: now };
    mock.timers.setTime(TUESDAY + 2 * 3600000);
    const all = await Promise.all(PATHS.map((path) => ask(path, { ip: LEARNED })));
    assert.ok(all.every(({ text }) => says.test(text)), String(says));
    assert.equal(new Set(all.map(({ tried }) => tried.group)).size, 1, "and all of it counts alike");
  }
});

test("whoever only opened the page for approvals has a row, and goes on with what it saw", async () => {
  const { ask, docs, db } = firm({ plan: planOf({ "ask.way": 2 }) });
  const first = await ask("/requests", { ip: LEARNED });
  assert.equal(first.tried && first.tried.part, "ask", first.said);
  assert.deepEqual(db.db.prepare("SELECT part, n FROM maze_visits").all().map((r) => [r.part, r.n]), [["ask", 1]]);
  docs[KEYS.maze] = { v: 1, trials: planOf({ "ask.way": 1 }) };
  forget();
  assert.deepEqual((await ask("/requests", { ip: LEARNED })).tried, first.tried);
});
