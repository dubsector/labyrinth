// A Labyrinth in another Cloudflare account and the dashboard, both whole, talking to each
// other through the two doors. All records in here are harmless and made up.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { HEADER, KINDS, LINK, belongsTo, freshPair, isAddress, readLink, signed, takeRecord, timesOf, visitsOf } from "../src/link.js";
import { ACCOUNTS, accountNav, changeAccount, chosenAccount, forMaze, readAccounts, withAccounts } from "../src/accounts.js";
import { cutFor } from "../src/handed.js";
import { cutRows, cutVisits, nodeScheduled } from "../src/node.js";
import { drawAccounts, stateOf } from "../src/accounts-page.js";
import { KEYS, ofAccount, onlyHere, withoutIgnored } from "../src/store.js";
import { mayPress } from "../src/people.js";
import { LIVE, forgetLive, inStep, newest } from "../src/live.js";
import { SOON, forgetSoon, sendingSoon } from "../src/soon.js";
import { collectBot } from "../src/bot.js";
import { collect, render } from "../src/report.js";
import { answerDoor, doorFor, goodReceipt } from "../src/check.js";
import { doorSecret } from "../src/accounts.js";
import { TRAP_VERSION } from "../src/version.js";

// 12:01 on a day: neither the minute for the settings nor one for other work.
const NOON = Date.parse("2027-03-02T12:01:00Z");
const MIN = 60000;
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => {
    const all = () => {
      const results = db.prepare(text).all(...args);
      return { results, meta: { changes: Number(db.prepare("SELECT changes() AS n").get().n) } };
    };
    return { bind: (...more) => prepare(text, more), all: async () => all(), run: async () => all(), first: async () => db.prepare(text).get(...args) || null };
  };
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
function kvOf(docs = {}) {
  const kv = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  const seen = { puts: 0, keys: [] };
  return { kv, seen, get: async (key, how) => (kv.has(key) ? ((how && (how.type || how)) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null), put: async (key, text) => void (seen.puts++, seen.keys.push(key), kv.set(key, text)), delete: async (key) => void kv.delete(key) };
}
const dataset = () => ({ rows: [], writeDataPoint(p) { this.rows.push(p); } });
const SITES = { v: 1, sites: [{ host: "shop.test", name: "The real shop", at: 5, key: "a".repeat(64), keyAt: 5 }, { host: "madeup.test", name: "Made up", at: 6, minotaur: true, api: true }], gone: ["former.test"] };
const home = (more = {}) => ({ LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf({ [KEYS.sites]: SITES }), LABYRINTH_AE: dataset(), LABYRINTH_MISS_AE: dataset(), ...more });
const form = (fields) => new URLSearchParams(fields);
const connect = (env, open, more = {}) => changeAccount(env, "connect", form({ name: "Second", sites: "madeup.test", daily: "1000", open, ...more }), NOON);
const probe = (t, more = {}) => {
  const b = KINDS.probes.texts.map(() => ""), d = KINDS.probes.numbers.map(() => 0);
  Object.assign(b, { 0: "/old-page", 1: "page", 3: "a tool", 4: "64500", 6: "DE", 8: "madeup.test", 15: TRAP_VERSION, ...more.b });
  Object.assign(d, { 1: 7000, 16: 3, 19: 77, ...more.d });
  return { t, i: more.i || "192.0.2.10", b, d };
};
const worker = withLabyrinth({ fetch: async () => new Response("nothing here", { status: 404 }) });
const ctx = { waitUntil: (p) => void Promise.resolve(p).catch(() => {}), passThroughOnException() {} };
const now = { at: NOON };
async function ask(env, link, door, content, { at = now.at, turn = at, body = JSON.stringify(content), mark = {}, late = body } = {}) {
  const { atDoor } = await import("../src/accounts.js");
  const headers = { [HEADER]: await signed({ ...link, ...mark }, { door, at: Math.floor(at / 1000), turn, body }), "content-length": String(late.length) };
  const url = new URL(`https://lab.test/node/${door}`);
  const res = await atDoor(new Request(url, { method: "POST", headers, body: late }), env, url, now.at);
  return { status: res.status, said: await res.json() };
}
const sec = (ms) => Math.floor(ms / 1000);
beforeEach(() => {
  forget();
  now.at = NOON;
});

test("the secret of the other account is read back, and nothing else passes for one", async () => {
  const pair = await freshPair();
  assert.deepEqual(readLink(`${pair.open}.${pair.secret}@lab.test/lab/`), { ...pair, url: "https://lab.test/lab" });
  for (const bad of ["", "x", `${pair.open}@lab.test`, `${pair.open}.${pair.secret}@lab.test?x=1`, `${pair.open}.${pair.secret}@http://lab.test`]) assert.equal(readLink(bad), null);
});

test("only a signed call that is new gets in", async () => {
  const env = home();
  const pair = await freshPair(), other = await freshPair();
  assert.equal(await connect(env, pair.open), "");
  const good = { kind: "probes", from: 0, to: sec(NOON) - 120, rows: [probe(sec(NOON) - 300)] };
  assert.equal((await ask(env, other, "push", good)).said.error, "withdrawn", "a key nobody connected");
  assert.equal((await ask(env, pair, "push", good, { mark: { secret: other.secret } })).said.error, "signature");
  assert.equal((await ask(env, pair, "push", good, { late: JSON.stringify({ ...good, from: 1 }) })).said.error, "signature", "a changed body");
  assert.equal((await ask(env, pair, "push", good, { at: NOON - 301000 })).said.error, "clock");
  assert.equal(env.LABYRINTH_AE.rows.length, 0);
  assert.deepEqual((await ask(env, pair, "push", good)).said, { at: sec(NOON) - 120, taken: 1 });
  assert.equal((await ask(env, pair, "push", good)).said.error, "again", "the same call once more");
  now.at = NOON + MIN;
  assert.deepEqual((await ask(env, pair, "push", good)).said, { error: "place", at: sec(NOON) - 120 }, "records that came before");
  assert.equal(env.LABYRINTH_AE.rows.length, 1);
  now.at = NOON + 2 * MIN;
  assert.equal(await changeAccount(env, "withdraw", form({ id: "1" }), now.at), "");
  assert.equal((await ask(env, pair, "push", { ...good, from: good.to, to: good.to + 60 })).status, 403, "out at once");
  assert.match(await connect(env, pair.open), /used here before/);
});

test("the doors are not there for anybody else", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  const { atDoor } = await import("../src/accounts.js");
  const url = new URL("https://lab.test/node/push");
  assert.equal(await atDoor(new Request(url, { method: "POST", body: "{}" }), env, url, NOON), null);
  assert.equal(await atDoor(new Request(url, { headers: { [HEADER]: "x" } }), env, url, NOON), null);
  const elsewhere = new URL("https://shop.test/node/push");
  const headers = { [HEADER]: await signed(pair, { door: "push", at: sec(NOON), turn: NOON, body: "{}" }) };
  assert.equal(await atDoor(new Request(elsewhere, { method: "POST", headers, body: "{}" }), env, elsewhere, NOON), null);
  assert.equal((await atDoor(new Request(url, { method: "POST", headers: { ...headers, "content-length": String(LINK.bytes + 1) }, body: "{}" }), env, url, NOON)).status, 413);
});

test("a record is marked by the dashboard, and says how late it came", () => {
  const its = { account: 3, sites: ["madeup.test"], now: NOON };
  const taken = takeRecord("probes", probe(sec(NOON) - 90, { d: { 9: 1 } }), its);
  assert.equal(taken.doubles[9], 7);
  assert.equal(taken.doubles[16], 3 + 1024 * 90);
  assert.equal(taken.doubles[19], 77, "which payload of that account it was");
  const miss = { t: sec(NOON) - 90, i: "2001:db8::1", b: ["/old-page", "GET", "", "", "", "", "", "madeup.test", "", "", "", TRAP_VERSION, ""], d: [1, 5] };
  assert.deepEqual(takeRecord("misses", miss, its).doubles, [1, 5, 0, 0, 0, 0, 0, 0, 0, 6]);
});

test("what no Labyrinth would write is dropped", () => {
  const its = { account: 1, sites: ["madeup.test"], now: NOON };
  const t = sec(NOON) - 90;
  assert.ok(takeRecord("probes", probe(t), its));
  for (const [why, row] of Object.entries({
    "another site": probe(t, { b: { 8: "shop.test" } }),
    "a name that only ends alike": probe(t, { b: { 8: "notmadeup.test" } }),
    "no address": probe(t, { i: "' OR 1" }),
    "the name of the dashboard's own tests": probe(t, { i: "labyrinth-check" }),
    "too long": probe(t, { b: { 0: `/${"a".repeat(200)}` } }),
    "a path with a query": probe(t, { b: { 0: "/old-page?mail=x" } }),
    "a kind with odd characters": probe(t, { b: { 1: "<b>" } }),
    "a number that is none": probe(t, { d: { 1: 1.5 } }),
    "one that is too large": probe(t, { d: { 9: 2 } }),
    "tomorrow": probe(sec(NOON) + 60),
    "three days ago": probe(sec(NOON) - 3 * 86400),
    "a field too many": { ...probe(t), b: [...probe(t).b, "more"] },
    "nothing": null,
  })) assert.equal(takeRecord("probes", row, its), null, why);
  assert.equal(takeRecord("probes", { ...probe(t), raw: "all of it" }, its).raw, undefined);
  assert.equal(takeRecord("probes", probe(t, { b: { 3: "a\u202etool\u200b" } }), its).blobs[3], "a tool ");
  for (const ip of ["192.0.2.1", "2001:db8::1", "::1", "unknown"]) assert.ok(isAddress(ip), ip);
  for (const ip of ["", ":::", "1.2.3", "300.1.1.1", "1:2:3", "::1::"]) assert.ok(!isAddress(ip), ip);
  assert.ok(belongsTo("api.madeup.test", ["madeup.test"]) && belongsTo("www.madeup.test", ["madeup.test"]) && !belongsTo("else.madeup.test", ["madeup.test"]));
});

test("an account stops at its limit, and all of them at theirs", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open, { daily: "100" });
  const rows = (n) => Array.from({ length: n }, () => probe(sec(now.at) - 200));
  const first = await ask(env, pair, "push", { kind: "probes", from: 0, to: sec(now.at) - 120, rows: rows(70) });
  assert.equal(first.said.taken, 70);
  now.at += 5 * MIN;
  assert.equal((await ask(env, pair, "push", { kind: "probes", from: first.said.at, to: sec(now.at) - 120, rows: rows(70) })).said.taken, 30);
  const [a] = await readAccounts(env, now.at);
  assert.deepEqual([a.taken, a.dropped, env.LABYRINTH_AE.rows.length], [100, 40, 100]);
  assert.equal(stateOf(a, sec(now.at))[0], "Limit reached");
  const [next] = await readAccounts(env, now.at + 86400000);
  assert.deepEqual([next.taken, next.dropped], [0, 0]);
  const second = await freshPair();
  await connect(env, second.open, { name: "Third", sites: "other.test", daily: "15000" });
  env.LABYRINTH_DB.db.prepare("UPDATE accounts SET taken = ? WHERE id = 1").run(ACCOUNTS.all - 10);
  assert.equal((await ask(env, second, "push", { kind: "probes", from: 0, to: sec(now.at) - 120, rows: Array.from({ length: 30 }, () => probe(sec(now.at) - 200, { b: { 8: "other.test" } })) })).said.taken, 10);
  assert.equal((await ask(env, pair, "push", { kind: "probes", from: 0, to: 5, rows: rows(LINK.rows + 1) }, { turn: now.at + MIN })).status, 400);
});

test("only what belongs to the account is handed down", async () => {
  const env = home();
  for (const key of [KEYS.rules, KEYS.decisions, KEYS.mine, KEYS.returning, KEYS.pacing, KEYS.usage]) await env.LABYRINTH_KV.put(key, JSON.stringify({ v: 1, secret: "learned-on-shop" }));
  await env.LABYRINTH_KV.put(KEYS.maze, JSON.stringify({ v: 1, day: 3, flagged: { "madeup.test": 5, "shop.test": 6 }, trials: null }));
  const docs = await cutFor(env, ["madeup.test"]);
  assert.deepEqual(Object.keys(docs), [KEYS.sites, KEYS.rules]);
  assert.deepEqual(JSON.parse(docs[KEYS.rules]), { v: 1, paused: { pacing: false, learning: false, deciding: false } });
  assert.deepEqual(JSON.parse(docs[KEYS.sites]), { v: 1, sites: [{ host: "madeup.test", minotaur: true, api: true }] });
  assert.doesNotMatch(JSON.stringify(docs), /shop|former|learned|aaaa|Made up/);
  await env.LABYRINTH_KV.put(KEYS.sites, JSON.stringify({ ...SITES, sites: SITES.sites.map((s) => (s.host === "madeup.test" ? { ...s, daedalus: 9 } : s)) }));
  const more = await cutFor(env, ["madeup.test"]);
  assert.deepEqual(JSON.parse(more[KEYS.maze]).flagged, { "madeup.test": 5 });
});

test("records of other accounts count for nothing here, unless a page asks for them", async () => {
  const env = home();
  const before = withoutIgnored(env);
  assert.equal(withoutIgnored(await withAccounts(env)), before, "with no account connected nothing changes");
  assert.equal(onlyHere(await withAccounts(env)), "");
  assert.equal(accountNav(await withAccounts(env), "/"), "");
  await connect(env, (await freshPair()).open, { name: "<b>Second</b>" });
  const more = await withAccounts(env);
  assert.equal(withoutIgnored(more), ` AND double10 < 2${before}`);
  assert.equal(onlyHere(ofAccount(more, "all")), " AND double10 < 2", "what decides something never asks for all");
  assert.equal(withoutIgnored(ofAccount(more, "all")), before);
  assert.equal(withoutIgnored(ofAccount(more, "1")), ` AND floor(double10 / 2) = 1${before}`);
  assert.deepEqual(["1", "home", "9", "1 OR 1", ""].map((asked) => chosenAccount(more, asked)), ["1", "home", "all", "all", "all"]);
  assert.match(accountNav(more, "/"), /&lt;b&gt;Second/);
  const broken = await withAccounts({ ...env, LABYRINTH_DB: { prepare: () => ({ all: async () => { throw new Error("down"); } }) } });
  assert.equal(onlyHere(broken), " AND double10 < 2", "left out as well when it cannot be told");
  // The made-up company lies in account 1, and no other is anywhere else.
  assert.equal((await forMaze(more)).LABYRINTH_ACCOUNT, "home");
  await env.LABYRINTH_KV.put(KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "madeup.test", at: 1, minotaur: true, api: true, daedalus: 9 }], gone: [] }));
  assert.equal((await forMaze(more)).LABYRINTH_ACCOUNT, 1);
  await env.LABYRINTH_KV.put(KEYS.sites, JSON.stringify({ v: 1, sites: ["madeup.test", "second.test"].map((host) => ({ host, at: 1, minotaur: true, api: true, daedalus: 9 })), gone: [] }));
  assert.equal((await forMaze(more)).LABYRINTH_ACCOUNT, "home");
});

test("both ends together: settings come down, records go up, each once", async (t) => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  const saved = { labyrinth: [], labyrinth_misses: [] };
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf(), CF_ACCOUNT_ID: "b", LABYRINTH_AE_TOKEN: "t" };
  let down = false;
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://lab.test/")) {
      if (down) throw new Error("no way through");
      return worker.fetch(new Request(url, { ...init, headers: { ...init.headers, "content-length": String(init.body.length) } }), env, ctx);
    }
    const [, table, from, to] = /FROM (\w+) WHERE toUnixTimestamp\(timestamp\) >= (\d+) AND toUnixTimestamp\(timestamp\) < (\d+)/.exec(init.body);
    const rows = saved[table].filter((r) => (table !== "labyrinth" || r.d[9] < 2) && r.t >= Number(from) && r.t < Number(to)).sort((a, b) => a.t - b.t).slice(0, LINK.rows + 1);
    return Response.json({ data: rows.map((r) => ({ t: String(r.t), index1: r.i, n: String(r.n || 1), ...Object.fromEntries(r.b.map((v, i) => [`blob${i + 1}`, v])), ...Object.fromEntries(r.d.map((v, i) => [`double${i + 1}`, v])) })) });
  });
  const run = async (minutes) => {
    for (let i = 0; i < minutes; i++) {
      await nodeScheduled(node, Date.now());
      t.mock.timers.tick(MIN);
    }
  };
  await run(1);
  assert.deepEqual(JSON.parse(node.LABYRINTH_KV.kv.get(KEYS.sites)).sites, [{ host: "madeup.test", minotaur: true, api: true }]);
  for (let i = 0; i < 250; i++) saved.labyrinth.push(probe(sec(Date.now()) - 200 + Math.floor(i / 3), { b: { 0: `/old-page-${i}` } }));
  await run(12);
  const paths = () => env.LABYRINTH_AE.rows.map((r) => r.blobs[0]);
  assert.equal(paths().length, 250);
  assert.equal(new Set(paths()).size, 250);
  // The line breaks for three hours. What came in meanwhile is there afterwards, with its own time.
  down = true;
  const lost = sec(Date.now());
  saved.labyrinth.push(probe(lost, { b: { 0: "/while-it-was-down" } }));
  await run(180);
  assert.equal(paths().length, 250);
  down = false;
  await run(6);
  const late = env.LABYRINTH_AE.rows.at(-1);
  assert.equal(late.blobs[0], "/while-it-was-down");
  assert.ok(Math.floor(late.doubles[16] / 1024) >= 3 * 3600 && late.doubles[16] % 1024 === 3);
  const [account] = await readAccounts(env, Date.now());
  assert.equal(account.version, TRAP_VERSION);
  // One that stands for seven visits there counts as seven here.
  saved.labyrinth.push({ ...probe(sec(Date.now()), { b: { 0: "/loud" } }), n: 7 });
  await run(6);
  assert.equal(paths().filter((path) => path === "/loud").length, 7);
  assert.equal((await readAccounts(env, Date.now()))[0].taken, 258);
  assert.deepEqual(node.LABYRINTH_KV.seen.keys.filter((key) => key !== KEYS.job), [KEYS.sites, KEYS.rules], "stored only when something changed");
});

test("rows are cut between two seconds", () => {
  const rows = (list) => list.map((t) => ({ t }));
  assert.deepEqual(cutRows(rows([1, 2, 3]), 9, 3), { rows: rows([1, 2, 3]), next: 9 });
  assert.deepEqual(cutRows(rows([1, 2, 3, 3]), 9, 3), { rows: rows([1, 2]), next: 3 });
  assert.deepEqual(cutRows(rows([4, 4, 4, 4]), 9, 3), { rows: rows([4, 4, 4]), next: 5 });
});

test("a record that stands for many visits is counted as often, within the limits", async () => {
  assert.deepEqual([undefined, 0, 1, 1.5, "9", -3, 7, 1e9].map((n) => visitsOf({ n })), [1, 1, 1, 1, 1, 1, 7, LINK.visits]);
  assert.deepEqual(timesOf([1, 5, 1], 240), [1, 5, 1]);
  const shared = timesOf([1, 200, 200, 1], 104);
  assert.deepEqual(shared, [1, 51, 51, 1]);
  assert.deepEqual(timesOf([3, 3], 1), [1, 1], "never less than once");
  // Whole seconds only, and always at least the first one.
  const rows = (list) => list.map(([t, n]) => ({ t, n }));
  assert.deepEqual(cutVisits({ rows: rows([[1, 4], [2, 4], [3, 4]]), next: 9 }, 12), { rows: rows([[1, 4], [2, 4], [3, 4]]), next: 9 });
  assert.deepEqual(cutVisits({ rows: rows([[1, 4], [2, 4], [2, 5], [3, 1]]), next: 9 }, 12), { rows: rows([[1, 4]]), next: 2 });
  assert.deepEqual(cutVisits({ rows: rows([[1, 9], [1, 9], [1, 1], [2, 1]]), next: 9 }, 12), { rows: rows([[1, 9], [1, 9], [1, 1]]), next: 2 });
  assert.deepEqual(cutVisits({ rows: rows([[1, 9], [1, 9]]), next: 9 }, 12), { rows: rows([[1, 9], [1, 9]]), next: 9 });
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  const t = sec(NOON) - 300, to = sec(NOON) - 120;
  const send = (from, until, list) => ask(env, pair, "push", { kind: "probes", from, to: until, rows: list });
  const loud = (n, path, at = t) => ({ ...probe(at, { b: { 0: path } }), n });
  assert.equal((await send(0, to, [loud(5, "/five"), loud(1, "/one"), loud("x", "/odd")])).said.taken, 7);
  const count = (path) => env.LABYRINTH_AE.rows.filter((r) => r.blobs[0] === path).length;
  assert.deepEqual(["/five", "/one", "/odd"].map(count), [5, 1, 1]);
  // More than one run of a Worker may save.
  now.at += MIN;
  assert.equal((await send(to, to + 60, [loud(1e6, "/a", to), loud(1e6, "/b", to)])).said.taken, LINK.visits);
  now.at += MIN;
  assert.equal((await send(to + 60, to + 120, [loud(1e6, "/c", to + 60)])).said.taken, LINK.visits);
  // Half of the thousand a day is for that: 487 are gone, so 13 are left, and then each counts once.
  now.at += MIN;
  assert.equal((await send(to + 120, to + 180, [loud(200, "/d", to + 120)])).said.taken, 13);
  now.at += MIN;
  assert.equal((await send(to + 180, to + 240, [loud(200, "/e", to + 180), loud(1, "/f", to + 180)])).said.taken, 2);
  assert.equal((await readAccounts(env, now.at))[0].taken, 502);
  assert.equal(env.LABYRINTH_AE.rows.length, 502);
});

test("only an owner may press anything there, and what is wrong is said", async () => {
  for (const act of ["connect", "accountsave", "newkey", "withdraw"]) {
    assert.ok(mayPress("owner", "settings", act));
    for (const role of ["analyst", "viewer"]) assert.ok(!mayPress(role, "settings", act), `${role} ${act}`);
  }
  const env = home();
  const { open } = await freshPair();
  assert.match(await connect(env, "short"), /not a public key/);
  assert.match(await connect(env, open, { name: " " }), /name/);
  assert.match(await connect(env, open, { sites: "bad_name!" }), /bad_name! is not the name of a site/);
  assert.match(await connect(env, open, { daily: "15001" }), /between 100 and 15000/);
  assert.equal(await connect(env, open), "");
  assert.match(await connect(env, (await freshPair()).open), /already belongs/);
  assert.match(await changeAccount(env, "withdraw", form({ id: "7" }), NOON), /no such account/);
});

test("the section shows each account, and asks before one is withdrawn", async () => {
  const parts = { row: (name, about, does, more = "") => `[${name}|${about}|${does}|${more}]`, hidden: (f) => JSON.stringify(f), here: "/settings", card: (title, inner) => inner, ago: () => "a while ago", now: 100000 };
  const one = { id: 1, name: "<i>Second", sites: ["madeup.test"], daily: 1000, taken: 5, dropped: 2, gone: 0, heard: 99990, version: "0.1.0" };
  const shown = drawAccounts([one], parts);
  assert.match(shown, /&lt;i&gt;Second/);
  assert.match(shown, /Reporting/);
  assert.match(shown, new RegExp(`${TRAP_VERSION.replaceAll(".", "\\.")} is out`));
  assert.doesNotMatch(shown, /"do":"withdraw"/);
  assert.match(drawAccounts([one], { ...parts, ask: 1 }), /"do":"withdraw"/);
  assert.deepEqual([{ ...one, heard: 0 }, { ...one, heard: 1 }, { ...one, gone: 5 }].map((a) => stateOf(a, 100000)[0]), ["Waiting", "Quiet", "Withdrawn"]);
});

test("on the Live page the bots of another account come in one after another, as they did there", async (t) => {
  const env = { ...home({ CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t" }) };
  await connect(env, (await freshPair()).open);
  const seconds = sec(NOON), asked = [];
  // Three that happened ten seconds apart and came together, up to four minutes late, and one from here.
  const rows = [0, 10, 20].map((i) => ({ t: seconds - 30, tag: 2, late: 1024 * (180 - i) + 5, ip: `192.0.2.${i + 1}`, path: "/old-page", kind: "page", ms: 4000 }));
  rows.push({ t: seconds - 40, tag: 1, late: 7, ip: "192.0.2.99", path: "/old-page", kind: "page", ms: 4000 });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    asked.push(init.body);
    return Response.json({ data: init.body.includes("index1 AS ip") ? rows : [{ n: 4, ms: 16000 }] });
  });
  forgetLive();
  const { bots } = await newest(ofAccount(await withAccounts(env), "all"), NOON, seconds + 100);
  const at = Object.fromEntries(bots.map((b) => [b.ip, b.t]));
  assert.deepEqual([at["192.0.2.11"] - at["192.0.2.1"], at["192.0.2.21"] - at["192.0.2.11"]], [10, 10]);
  // None is before what the page shows at that moment, or it would never be seen coming in.
  for (const b of bots) assert.ok(b.t >= seconds - LIVE.behind, b.ip);
  assert.equal(at["192.0.2.99"], seconds - 40);
  // What came in here a while ago is asked for again, though the page knows a later time.
  assert.ok(Number(/>= (\d+)/.exec(asked.find((q) => q.includes("AS ip")))[1]) <= seconds - LIVE.over);
  assert.deepEqual(inStep({ t: 5, ip: "x" }), { t: 5, ip: "x" });
  // The longest way: saved just after a call, two minutes to settle, and two to the next one.
  assert.ok(LINK.settle + 60 < LIVE.away);
});

test("right after a visit: calls at the same moment get in, each once, and never past a limit", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open, { daily: "100" });
  const fresh = () => ({ rows: [probe(sec(now.at) - 1)] });
  const many = await Promise.all([0, 1, 2, 3].map((i) => ask(env, pair, "now", fresh(), { turn: NOON - i })));
  assert.deepEqual(many.map((a) => a.status), [200, 200, 200, 200]);
  assert.equal((await ask(env, pair, "now", fresh(), { turn: NOON - 2 })).status, 409, "the same call once more");
  assert.equal((await ask(env, pair, "now", fresh(), { turn: NOON - 20000 })).status, 403, "an old number");
  const rows = Array.from({ length: 60 }, () => probe(sec(now.at) - 1));
  const big = await Promise.all([10, 11, 12].map((i) => ask(env, pair, "now", { rows }, { turn: NOON - i })));
  assert.deepEqual(big.map((a) => a.status).sort(), [200, 429, 429]);
  const [a] = await readAccounts(env, now.at);
  assert.deepEqual([a.taken, a.calls, env.LABYRINTH_AE.rows.length], [64, 5, 64]);
  env.LABYRINTH_DB.db.prepare("UPDATE accounts SET calls = ?").run(ACCOUNTS.calls);
  assert.equal((await ask(env, pair, "now", fresh(), { turn: NOON - 14 })).status, 429);
  // The round of every minute still gets in, at the same time as well, and keeps the limit.
  const push = { kind: "probes", from: 0, to: sec(now.at) - 120, rows: Array.from({ length: 50 }, () => probe(sec(now.at) - 200)) };
  const both = await Promise.all([ask(env, pair, "push", push), ask(env, pair, "push", { ...push, kind: "misses", rows: [] }, { turn: NOON + 1 })]);
  assert.equal(both.filter((r) => r.status === 200).length >= 1, true);
  assert.ok(env.LABYRINTH_AE.rows.length <= 100);
});

test("the kind of a push is a word, and a call says how long it is", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  assert.equal((await ask(env, pair, "push", { kind: ["probes"], from: 0, to: sec(NOON) - 120, rows: [probe(sec(NOON) - 300)] })).status, 400);
  const { atDoor } = await import("../src/accounts.js");
  const url = new URL("https://lab.test/node/push");
  const headers = { [HEADER]: await signed(pair, { door: "push", at: sec(NOON), turn: NOON, body: "{}" }) };
  assert.equal((await atDoor(new Request(url, { method: "POST", headers, body: "{}" }), env, url, NOON)).status, 413);
  assert.equal(await atDoor(new Request(url, { method: "POST", headers, body: "{}" }), home(), url, NOON), null, "no door where nothing was ever connected");
});

test("a site under the site of another account is refused, both ways", async () => {
  const env = home();
  assert.equal(await connect(env, (await freshPair()).open), "");
  assert.match(await connect(env, (await freshPair()).open, { sites: "api.madeup.test" }), /already belongs/);
  assert.equal(await connect(env, (await freshPair()).open, { name: "Third", sites: "staging.other.test" }), "");
  assert.match(await connect(env, (await freshPair()).open, { sites: "other.test" }), /already belongs/);
  assert.match(await connect(env, (await freshPair()).open, { sites: "good.test, not_a_site!" }), /not_a_site/);
});

test("a list of sites that can't be read is not handed down as an empty one", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  await env.LABYRINTH_KV.put(KEYS.sites, JSON.stringify({ v: 9 }));
  assert.equal((await ask(env, pair, "config", { version: TRAP_VERSION })).status, 503);
});

test("each visit is sent on a second after it ended, together with the others, or kept for the round", async (t) => {
  const pair = await freshPair();
  const bodies = [], work = [], store = dataset();
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url, init) => (bodies.push([String(url), JSON.parse(init.body)]), Response.json({}, { status })));
  const env = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_AE: store };
  const point = (i) => ({ blobs: probe(0).b, doubles: probe(0).d, indexes: [`192.0.2.${i}`] });
  const late = { waitUntil: (p) => void work.push(p) };
  forgetSoon();
  for (const i of [1, 2, 3]) sendingSoon(env, late).LABYRINTH_AE.writeDataPoint(point(i));
  assert.equal(store.rows.length, 0);
  await Promise.all(work);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0][0], "https://lab.test/node/now");
  assert.deepEqual(bodies[0][1].rows.map((r) => r.i), ["192.0.2.1", "192.0.2.2", "192.0.2.3"]);
  assert.deepEqual(store.rows.map((r) => r.doubles[9]), [2, 2, 2], "marked, so the round leaves them out");
  // Refused: kept without the mark, and nothing is tried again for a minute.
  forgetSoon();
  status = 429;
  sendingSoon(env, late).LABYRINTH_AE.writeDataPoint(point(4));
  await Promise.all(work);
  sendingSoon(env, late).LABYRINTH_AE.writeDataPoint(point(5));
  await Promise.all(work);
  assert.equal(bodies.length, 2);
  assert.deepEqual(store.rows.slice(3).map((r) => r.doubles[9]), [0, 0]);
  forgetSoon();
  assert.ok(SOON.gather <= 1000);
});

test("the wizard can tell that a domain leads to the Worker of another account", async () => {
  const pair = await freshPair();
  const env = home({ LABYRINTH_COOKIE_SECRET: "s".repeat(40) });
  await connect(env, pair.open);
  const more = await withAccounts(env);
  const at = Date.now();
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test` };
  const visit = async (who, host) => {
    const url = new URL(`https://${host}${await doorFor(doorSecret(more, "madeup.test"), host, at)}`);
    const res = await answerDoor(new Request(url), who, url, at);
    return res && goodReceipt(doorSecret(more, "madeup.test"), host, (await res.json()).receipt, at);
  };
  assert.equal(await visit(node, "madeup.test"), true);
  assert.equal(await visit(more, "madeup.test"), null, "this Worker can't stand in for the other");
  assert.equal(doorSecret(more, "shop.test"), more.LABYRINTH_COOKIE_SECRET);
});

test("the other account remembers its visitors over night, and fills an emptied store again", async (t) => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf(), CF_ACCOUNT_ID: "b", LABYRINTH_AE_TOKEN: "t" };
  const night = Date.parse("2027-03-02T03:07:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: night });
  t.mock.method(globalThis, "fetch", async (input, init) => (String(input).startsWith("https://lab.test/") ? worker.fetch(new Request(String(input), { ...init, headers: { ...init.headers, "content-length": String(init.body.length) } }), env, ctx) : Response.json({ data: [] })));
  const real = node.LABYRINTH_DB.prepare, before = [];
  node.LABYRINTH_DB.prepare = (text) => {
    const s = real(text);
    return text.startsWith("DELETE FROM maze_visits WHERE at < ?1") ? { ...s, bind: (at) => (before.push(at), s.bind(at)) } : s;
  };
  await nodeScheduled(node, night);
  assert.ok(before.length > 0 && before.every((at) => at < sec(night)), "nothing of this very night is deleted");
  assert.ok(node.LABYRINTH_KV.kv.has(KEYS.sites));
  node.LABYRINTH_KV.kv.clear();
  t.mock.timers.setTime(night + 3 * MIN);
  await nodeScheduled(node, night + 3 * MIN);
  assert.ok(node.LABYRINTH_KV.kv.has(KEYS.sites));
});

test("no question about a bot or for Activity holds a placeholder that was not filled in", async () => {
  for (const env of [{}, { LABYRINTH_ACCOUNT: "all" }]) {
    const asked = [];
    const run = async (text) => (asked.push(text), []);
    const time = (await import("../src/store.js")).happened(env);
    await collectBot(run, { ips: ["192.0.2.1"], dataset: "labyrinth", time });
    await collect(run, { dataset: "labyrinth", range: "7d", time });
    assert.ok(asked.length > 10);
    assert.deepEqual(asked.filter((text) => /\$\{|undefined|NaN/.test(text)), []);
    assert.equal(asked.some((text) => text.includes("double17 / 1024")), Boolean(env.LABYRINTH_ACCOUNT));
  }
});

test("a call that comes from the day before can't set the counters back", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open, { daily: "100" });
  const late = Date.parse("2027-03-02T23:59:58Z"), next = late + 5000;
  const rows = (at, n) => ({ rows: Array.from({ length: n }, () => probe(sec(at) - 1)) });
  assert.equal((await ask(env, pair, "now", rows(next, 90), { turn: next, at: (now.at = next) })).status, 200);
  assert.equal((await ask(env, pair, "now", rows(late, 1), { turn: late, at: (now.at = late) })).status, 429);
  assert.equal((await ask(env, pair, "now", rows(next, 90), { turn: next + 1, at: (now.at = next) })).status, 429);
  const push = { kind: "probes", from: 0, to: sec(late) - 120, rows: rows(late - 200000, 1).rows };
  assert.notEqual((await ask(env, pair, "push", push, { turn: late + 1, at: (now.at = late) })).status, 200);
  assert.equal((await readAccounts(env, next))[0].taken, 90);
});

test("the settings are handed down once a minute at most", async () => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  const asks = (at) => ask(env, pair, "config", { version: TRAP_VERSION }, { turn: at, at: (now.at = at) });
  assert.equal((await asks(NOON)).status, 200);
  assert.equal((await asks(NOON + 1000)).status, 403);
  assert.equal((await asks(NOON + 5 * MIN)).status, 200);
});

test("when nobody can say which accounts there are, a choice never opens up to all of them", () => {
  const env = { LABYRINTH_ACCOUNT: "home", LABYRINTH_ACCOUNTS: [], LABYRINTH_ACCOUNTS_UNREAD: true };
  assert.deepEqual(["2", "home", "", "all", "2 OR 1"].map((asked) => chosenAccount(env, asked)), ["2", "home", "home", "home", "home"]);
});

test("a visit whose answer got lost is asked about once more, and never sent twice", async (t) => {
  const pair = await freshPair();
  const env = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_AE: dataset() };
  const point = { blobs: probe(0).b, doubles: probe(0).d, indexes: ["192.0.2.4"] };
  const run = async (answers) => {
    forgetSoon();
    const heads = [], work = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      heads.push(init.headers[HEADER] + init.body);
      const next = answers.shift();
      if (!next) throw new Error("no answer");
      return Response.json({}, { status: next });
    });
    sendingSoon(env, { waitUntil: (p) => void work.push(p) }).LABYRINTH_AE.writeDataPoint(point);
    await Promise.all(work);
    return [heads.length, new Set(heads).size, env.LABYRINTH_AE.rows.at(-1).doubles[9]];
  };
  assert.deepEqual(await run([0, 409]), [2, 1, 2], "it was saved there the first time");
  assert.deepEqual(await run([0, 200]), [2, 1, 2]);
  assert.deepEqual(await run([0, 0]), [2, 1, 0], "the round of the minute brings it");
  assert.deepEqual(await run([409]), [1, 1, 0], "somebody else had that number");
  assert.deepEqual(await run([429]), [1, 1, 0]);
  forgetSoon();
});

test("the raw data on Activity is that of the account that is shown", async () => {
  const at = await collect(async () => [], { dataset: "labyrinth", range: "7d" });
  const drawn = (account) => render(at, { base: "/lab", exportBase: "/lab/export", rules: { v: 1 }, hiding: false, account });
  assert.match(drawn("2"), /what=probes&amp;range=7d&amp;account=2/);
  assert.doesNotMatch(drawn(""), /account/);
});

test("the round of the minute has a limit of its own, for one account and for all of them", async () => {
  const env = home();
  const [pair, other] = [await freshPair(), await freshPair()];
  await connect(env, pair.open);
  await connect(env, other.open, { name: "Third", sites: "third.test" });
  const from = async (id) => (await readAccounts(env, now.at)).find((a) => a.id === id);
  let turn = NOON;
  const round = async (link, id) => ask(env, link, "push", { kind: "probes", from: (await from(id)).probes, to: (await from(id)).probes + 1, rows: [] }, { turn: (turn += 1) });
  assert.equal((await round(pair, 1)).status, 200);
  assert.deepEqual([(await from(1)).rounds, (await from(1)).calls], [1, 0]);
  const set = (rounds, id) => env.LABYRINTH_DB.db.prepare("UPDATE accounts SET rounds = ? WHERE id = ?").run(rounds, id);
  set(ACCOUNTS.rounds, 1);
  const at = (await from(1)).probes;
  assert.equal((await round(pair, 1)).status, 429);
  assert.equal((await from(1)).probes, at);
  // Another account goes on, until all of them together are at theirs.
  assert.equal((await round(other, 2)).status, 200);
  set(ACCOUNTS.allRounds, 1);
  assert.equal((await round(other, 2)).status, 429);
  // What is sent right after a visit is counted apart, and neither resets the other.
  set(7, 1);
  assert.equal((await ask(env, pair, "now", { rows: [probe(sec(NOON) - 2)] }, { turn: NOON + 5 })).status, 200);
  assert.deepEqual([(await from(1)).rounds, (await from(1)).calls], [7, 1]);
  // The next day starts at nothing, whichever comes first.
  const next = NOON + 86400e3;
  now.at = next;
  assert.equal((await ask(env, pair, "now", { rows: [probe(sec(next) - 2)] }, { turn: next })).status, 200);
  assert.deepEqual([(await from(1)).rounds, (await from(1)).calls], [0, 1]);
  assert.equal((await ask(env, pair, "push", { kind: "probes", from: (await from(1)).probes, to: (await from(1)).probes + 1, rows: [] }, { turn: next + 1 })).status, 200);
  assert.deepEqual([(await from(1)).rounds, (await from(1)).calls], [1, 1]);
  now.at = NOON;
});
