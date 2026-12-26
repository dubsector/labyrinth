// The backups and the builds of a made-up company, on names of their own (stores.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeNumber } from "../src/planted.js";
import { forgetJobs } from "../src/jobs.js";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";

const SEED = "0123456789abcdef".repeat(4);
const A = "203.0.113.9";
const FAR = "198.51.100.4";
const people = ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" }));
const STORY = { name: "Example Co", app: "floor", people, servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-ci-1", use: "Builds" }] };
const START = Date.UTC(2026, 11, 26, 12);
console.log = () => {};
let now = START;
const real = Date.now;
test.beforeEach(() => (forget(), forgetJobs(), (now = START), (Date.now = () => now)));
test.after(() => void (Date.now = real));

async function ask(path, { ip = A, on = "", names = ["backup", "ci"], headers = {}, body, seed = SEED } = {}) {
  const rows = [];
  const waits = [];
  const env = {
    LABYRINTH_SEED: seed, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test",
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }] } : null) },
  };
  const request = new Request(`https://${on}firm.test${path}`, { method: body ? "POST" : "GET", body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } : {}), ...headers } });
  const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: STORY }).fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  return { text, status: res.status, headers: res.headers, to: res.headers.get("location"), keys: rows.length ? rows[0].doubles.slice(11, 15) : null, action: rows.length ? rows[0].blobs[19].split("|")[2] : "" };
}
const form = (fields) => new URLSearchParams(fields).toString();
const backup = (path, more) => ask(path, { on: "backup.", ...more });
const ci = (path, more) => ask(path, { on: "ci.", ...more });

async function signedIn(name, password, ip = A) {
  const second = await ask("/login", { ip, body: form({ username: name, password }) });
  const code = /^[0-9a-f]{4}-[0-9a-f]{4}$/m.exec((await ask("/backup/staff-backup-codes.txt", { ip })).text)[0];
  const inside = await ask("/sso/verify", { ip, body: form({ ticket: /name="ticket" value="([^"]+)"/.exec(second.text)[1], code }) });
  return { cookie: inside.headers.get("set-cookie").split(";")[0], second };
}

test("a backup is waited for, and then it is a small sample with a login that says where it lay", async () => {
  const list = await backup("/");
  const rows = [...list.text.matchAll(/<a href="\/(floor-(\d{4}-\d{2}-\d{2})\.sql\.gz)">[^\n]* (\d{9})\n/g)];
  assert.ok(rows.length >= 10 && rows.length <= 14, String(rows.length));
  assert.ok(rows.every(([, , day]) => day <= "2026-12-26"));
  const name = rows.at(-1)[1];
  const first = await backup(`/${name}`);
  assert.equal(first.status, 302);
  assert.equal((await backup(`/${name}`)).to, first.to, "one at a time");
  assert.notEqual((await backup(`/${rows[0][1]}`)).to.split("/")[3], undefined);
  assert.equal((await backup(first.to)).status, 202);
  now += 5000;
  assert.equal((await backup(first.to)).status, 429);
  now += 12 * 60 * 1000;
  const got = await backup(first.to);
  assert.equal(got.status, 200);
  assert.ok(got.text.length < 100000 && got.text.startsWith("Restore sample"));
  assert.equal(got.text.split("\n").filter((line) => /^\d+\t/.test(line)).length, 200);
  assert.equal(got.keys[0], placeNumber("backup"));
  const [, login, password] = /runs as (\S+) with (\S+) since/.exec(got.text);
  const { second } = await signedIn(login, password, FAR);
  assert.deepEqual(second.keys.slice(2), [placeNumber("backup"), got.keys[1]]);
  // A job counts for its own file only, and an hour later it is gone.
  assert.equal((await backup(first.to.replace(name, rows[0][1]))).status, 404);
  now += 3600 * 1000;
  assert.equal((await backup(first.to)).status, 302);
  assert.equal((await backup("/floor-2020-01-01.sql.gz")).status, 404);
});

test("on the main name the backup folder leads there, where there is one", async () => {
  assert.equal((await ask("/backup/")).to, "https://backup.firm.test/");
  assert.equal((await ask("/backup/floor-2026-12-25.sql.gz")).to, "https://backup.firm.test/floor-2026-12-25.sql.gz");
  assert.equal((await ask("/backup/staff-backup-codes.txt")).status, 200);
  assert.equal((await ask("/backup/", { names: [] })).to, null);
  assert.equal((await backup("/", { names: [] })).text, "the site");
});

test("anybody sees the builds, only staff the logs, and one of them holds the token for the code", async () => {
  const page = await ci("/");
  const rows = [...page.text.matchAll(/<a href="(\/builds\/\d+)">\d+<\/a>.*?(passed|failed)/g)];
  assert.equal(rows.length, 20);
  assert.ok(!/dep-|commit:/.test(page.text));
  assert.equal((await ci(rows[0][1])).to, "/login");
  const env = await ask("/.env.bak");
  const { cookie } = await signedIn(/STAFF_LOGIN=(\S+)/.exec(env.text)[1], /STAFF_PASSWORD=(\S+)/.exec(env.text)[1]);
  const with_ = [];
  for (const [, path, result] of rows) {
    const log = await ci(path, { headers: { cookie } });
    const lines = log.text.trim().split("\n");
    assert.ok(lines.length >= 300 && lines.length <= 910, String(lines.length));
    assert.ok(log.text.length < 262144);
    assert.match(lines.at(-1), new RegExp(result));
    const token = /dep-[0-9a-f]{20}/.exec(log.text);
    if (token) with_.push([token[0], lines.findIndex((l) => l.includes(token[0])) / lines.length, log.keys]);
  }
  assert.equal(with_.length, 1);
  const [token, where, keys] = with_[0];
  assert.ok(where > 0.55 && where < 0.75);
  assert.equal(keys[0], placeNumber("log"));
  const code = await ask("/git/floor.git/HEAD", { ip: FAR, headers: { authorization: `Basic ${btoa(`x:${token}`)}` } });
  assert.deepEqual([code.status, code.keys[2]], [200, placeNumber("log")]);
  for (const path of ["/console/", "/script", "/manage"]) assert.equal((await ci(path)).status, 404);
  assert.match((await ci("/console/")).action, /well-known build server/);
});

test("another seed has other backups and other builds", async () => {
  const other = { seed: "f".repeat(64) };
  assert.notEqual((await backup("/")).text, (await backup("/", other)).text);
  assert.notEqual((await ci("/")).text, (await ci("/", other)).text);
});
