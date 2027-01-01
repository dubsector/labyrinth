// What bots sent to the sites of another Cloudflare account: from its Labyrinth to the
// Payloads page here, and from there into the window of its own vault. Everything in here is
// harmless and made up.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { HEADER, freshPair, signed, takeRecord } from "../src/link.js";
import { atDoor, changeAccount, readAccounts, withAccounts } from "../src/accounts.js";
import { THEIRS, addressOf, publicHalf, readVaults, setAddress, takeCopy, ticketFor } from "../src/account-payloads.js";
import { keepLines } from "../src/node-payloads.js";
import { nodeScheduled } from "../src/node.js";
import { COPIES, putCopy } from "../src/copies.js";
import { cleanCopy } from "../src/copy.js";
import { KEYS, ofAccount } from "../src/store.js";
import { PAYLOADS, doorsOf, doorTo, drawDoors, dropOldPayloads, groupPayloads, keepPayload, mostSince, newestOf, payloads, readNewer, readPayloads } from "../src/payloads.js";
import { asksAgain, saidOf } from "../src/people.js";
import { makeTicketPair, readTicket, signTicket } from "../src/tickets.js";
import { putRow, sentOf, vaultOf } from "../src/vault.js";
import { WINDOW, vaultWindow } from "../src/vault-window.js";
import { lock, makePair, secretFor, toBase64 } from "../src/seal.js";

const NOON = Date.parse("2027-03-02T12:01:00Z");
const MIN = 60000;
const sec = (ms) => Math.floor(ms / 1000);
function d1() {
  const db = new DatabaseSync(":memory:");
  const plain = (v) => (v instanceof Uint8Array ? [...v] : v);
  const prepare = (text, args = []) => {
    const all = () => {
      const results = db.prepare(text).all(...args).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, plain(v)])));
      return { results, meta: { changes: Number(db.prepare("SELECT changes() AS n").get().n) } };
    };
    return { bind: (...more) => prepare(text, more), all: async () => all(), run: async () => all(), first: async () => all().results[0] || null };
  };
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
function kvOf(docs = {}) {
  const kv = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { kv, get: async (key, how) => (kv.has(key) ? ((how && (how.type || how)) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null), put: async (key, text) => void kv.set(key, text), delete: async (key) => void kv.delete(key) };
}
const dataset = () => ({ rows: [], writeDataPoint(p) { this.rows.push(p); } });
const pair = await makeTicketPair();
const SITES = { v: 1, sites: [{ host: "shop.test", name: "Real", at: 5 }, { host: "madeup.test", name: "Made up", at: 6, daedalus: true }], gone: [] };
const WINDOW_AT = "https://vault-two.example.dev";
const home = (more = {}) => ({ LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf({ [KEYS.sites]: SITES }), LABYRINTH_AE: dataset(), LABYRINTH_MISS_AE: dataset(), LABYRINTH_VAULT_SIGN: pair.private, LABYRINTH_VAULT_URL: "https://vault-one.example.dev", ...more });
const form = (fields) => new URLSearchParams(fields);
const worker = withLabyrinth({ fetch: async () => new Response("nothing here", { status: 404 }) });
const ctx = { waitUntil: (p) => void Promise.resolve(p).catch(() => {}), passThroughOnException() {} };
const copy = (id, more = {}) => ({ made: 1, hot: 1, sealed: 2, kind: "guess", outcome: "guess", method: "POST", host: "madeup.test", path: "/login", fields: ["username", "password"], length: 24, id, skeleton: id + 1000, same: id + 2000, ...more });
const row = (id, at, more = {}) => ({ id, skeleton: id + 1000, first: at, last: at, endless: 1, copy: copy(id, more) });
async function connected(env, daily = "1000") {
  const link = await freshPair();
  assert.equal(await changeAccount(env, "connect", form({ name: "Second", sites: "madeup.test", daily, open: link.open }), NOON), "");
  return link;
}
let turn = NOON;
async function push(env, link, content, now = NOON) {
  const body = JSON.stringify(content);
  const url = new URL("https://lab.test/node/push");
  const headers = { [HEADER]: await signed(link, { door: "push", at: sec(now), turn: ++turn, body }), "content-length": String(body.length) };
  const res = await atDoor(new Request(url, { method: "POST", headers, body }), env, url, now);
  return { status: res.status, said: await res.json() };
}
beforeEach(() => {
  forget();
  turn = NOON;
});

test("a copy is cleaned here again, and whose site it is and what it is are for the dashboard to say", () => {
  const its = { sites: ["madeup.test", "real.test"], companies: ["madeup.test"], now: NOON };
  const at = sec(NOON) - 300;
  const good = takeCopy(row(5, at, { user: "somebody", ask: "a text", before: 9, odd: "x" }), its);
  assert.equal(good.copy.id, 5);
  assert.equal(good.copy.made, 1);
  for (const name of ["user", "ask", "before", "odd"]) assert.ok(!good.copy[name], name);
  assert.equal(takeCopy(row(5, at, { host: "real.test" }), its).copy.made, 0, "it may not say that a real site is made up");
  for (const bad of [null, {}, row(5, at, { host: "shop.test" }), row(5, at, { host: "madeup.test.shop.test" }), row(0, at), row(1.5, at), row(5, sec(NOON) + 60), row(5, at - THEIRS.days * 86400), { ...row(5, at), first: at + 1 }, { ...row(5, at), copy: [] }, row(5, at, { path: `/${"a".repeat(THEIRS.record)}` })]) assert.equal(takeCopy(bad, its), null);
});

test("what comes in is kept apart, and nothing of this account is touched or used up", async () => {
  const env = home();
  const link = await connected(env);
  const at = sec(NOON) - 300;
  await env.LABYRINTH_DB.batch(COPIES.map((text) => env.LABYRINTH_DB.prepare(text)));
  await putCopy(env.LABYRINTH_DB, cleanCopy(copy(5, { host: "shop.test", made: 0, path: "/mine" })), { first: at, last: at, endless: 1 }).run();
  assert.deepEqual(await push(env, link, { kind: "payloads", rows: [row(5, at), row(6, at), row(7, at, { host: "shop.test" })] }), { status: 200, said: { taken: 2 } });
  const mine = await readPayloads(env);
  assert.deepEqual(mine.map((r) => [r.account, r.id, r.path]), [[0, 5, "/mine"]], "nobody gets the others without asking for them");
  assert.deepEqual((await readPayloads(env, { ids: [5, 6] })).map((r) => [r.account, r.id]), [[0, 5]]);
  assert.deepEqual((await readPayloads(env, { accounts: [0, 1] })).map((r) => `${r.account}:${r.id}`).sort(), ["0:5", "1:5", "1:6"]);
  const [account] = await readAccounts(env, NOON);
  assert.deepEqual([account.taken, account.dropped], [2, 1]);
  // Nor do they get into a message, or count as the most common attack.
  assert.equal(await mostSince(env, at - 10), "");
  assert.deepEqual(await readNewer(env, at - 10), []);
});

test("one account can send only so many a day, and a call that is refused changes nothing", async () => {
  const env = home();
  const link = await connected(env, "100");
  const at = sec(NOON) - 300;
  const some = (from, n) => ({ kind: "payloads", rows: Array.from({ length: n }, (_, i) => row(from + i, at)) });
  assert.equal((await push(env, link, some(1, 21))).status, 400);
  assert.equal((await push(env, link, some(1, 20))).status, 200);
  env.LABYRINTH_DB.db.prepare("UPDATE accounts SET taken = 81").run();
  assert.equal((await push(env, link, some(50, 20))).status, 429, "the account's own limit counts these too");
  assert.equal((await readPayloads(env, { accounts: [1] })).length, 20);
  await changeAccount(env, "accountsave", form({ id: "1", name: "Second", sites: "madeup.test", daily: "15000" }), NOON);
  env.LABYRINTH_DB.db.prepare("UPDATE account_vaults SET copies = ?").run(THEIRS.perDay - 5);
  assert.equal((await push(env, link, some(50, 6))).status, 429);
  assert.equal((await push(env, link, some(50, 5))).status, 200);
  assert.equal((await push(env, link, some(80, 1))).status, 429);
  assert.equal((await push(env, link, some(80, 1), NOON + 86400e3)).status, 200, "and the next day it goes on");
});

test("what no trap caught there has a limit of its own, and takes no room from the rest", async () => {
  const env = home();
  const links = [await connected(env, "15000")];
  const at = sec(NOON) - 300;
  const some = (from, n, endless) => ({ kind: "payloads", rows: Array.from({ length: n }, (_, i) => ({ ...row(from + i, at), endless })) });
  const db = env.LABYRINTH_DB.db;
  assert.equal((await push(env, links[0], some(1, 20, 2))).status, 200);
  assert.deepEqual(db.prepare("SELECT endless, count(*) AS n FROM payloads GROUP BY endless").all().map((r) => [r.endless, r.n]), [[2, 20]]);
  assert.deepEqual([db.prepare("SELECT sum(copies) AS n FROM account_missed").get().n, db.prepare("SELECT sum(copies) AS n FROM account_vaults").get().n], [20, null]);
  db.prepare("UPDATE account_missed SET copies = ?").run(THEIRS.missed - 5);
  assert.equal((await push(env, links[0], some(50, 6, 2))).status, 429);
  assert.equal((await push(env, links[0], some(50, 5, 2))).status, 200);
  assert.equal((await push(env, links[0], some(60, 1, 2))).status, 429);
  assert.equal((await push(env, links[0], some(70, 20, 0))).status, 200, "what the traps catch goes on");
  // And the other way round. All accounts together have a limit too.
  db.prepare("UPDATE account_missed SET copies = 0").run();
  db.prepare("UPDATE account_vaults SET copies = ?").run(THEIRS.perDay);
  assert.equal((await push(env, links[0], some(90, 1, 0))).status, 429);
  assert.equal((await push(env, links[0], some(90, 1, 2))).status, 200);
  db.prepare("INSERT INTO account_missed (account, day, copies) VALUES (7, '2027-03-02', ?)").run(THEIRS.allMissed - 1);
  assert.equal((await push(env, links[0], some(95, 1, 2))).status, 429);
  assert.equal((await push(env, links[0], some(95, 1, 2), NOON + 86400e3)).status, 200, "and the next day it goes on");
  assert.equal((await readAccounts(env, NOON + 86400e3))[0].taken, 1, "they count among the account's records as well");
});

test("the number of the payload comes along with a visit that no trap caught, and an older Maze has none", () => {
  const its = { account: 3, sites: ["madeup.test"], now: NOON };
  const miss = (d) => ({ t: sec(NOON) - 200, i: "192.0.2.1", b: ["/gone", "POST", "", "a", "1", "", "US", "madeup.test", "", "", "", "0.57.0", "shut"], d });
  assert.deepEqual(takeRecord("misses", miss([1, 5, 77]), its).doubles, [1, 5, 77, 0, 0, 0, 0, 0, 0, 6]);
  assert.deepEqual(takeRecord("misses", miss([1, 5]), its).doubles, [1, 5, 0, 0, 0, 0, 0, 0, 0, 6]);
  for (const d of [[1], [1, 5, 77, 1], [1, 5, 2 ** 49], [1, 5, -1]]) assert.equal(takeRecord("misses", miss(d), its), null);
});

test("without a vault, what other accounts sent does not use up this one's day", async () => {
  const env = home();
  const db = env.LABYRINTH_DB;
  await db.batch(COPIES.map((text) => db.prepare(text)));
  const at = sec(NOON);
  for (let i = 0; i < PAYLOADS.perDay[1]; i++) await putCopy(db, cleanCopy(copy(100 + i)), { first: at, last: at, endless: 1, account: 1 }).run();
  const body = "username=admin&password=admin";
  await keepPayload({ ...env, LABYRINTH_VAULT: undefined }, new Request("https://shop.test/login", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } }), { sent: sentOf(new TextEncoder().encode(body), body.length, "POST"), bait: true }, NOON);
  assert.equal((await readPayloads(env)).length, 1);
});

test("what no trap caught goes before what one caught, whoever it was sent to", async () => {
  const env = home();
  const at = sec(NOON);
  const db = env.LABYRINTH_DB;
  await db.batch(COPIES.map((text) => db.prepare(text)));
  const put = db.db.prepare("INSERT INTO payloads (account, id, skeleton, first, last, endless, kind, sealed, was, copy) VALUES (?, ?, 1, ?, ?, ?, 'guess', 2, 0, ?)");
  const big = "x".repeat(60e6);
  for (const [account, id, ago, endless] of [[0, 1, 900, 0], [1, 2, 800, 0], [0, 3, 10, 2], [0, 4, 20, 2], [1, 5, 0, 2]]) put.run(account, id, at - ago, at - ago, endless, big);
  await dropOldPayloads(env, { now: Date.parse("2027-03-03T03:10:00Z") });
  assert.deepEqual(db.db.prepare("SELECT account || ':' || id AS k FROM payloads ORDER BY id").all().map((r) => r.k), ["0:1", "1:2", "0:3", "0:4"]);
});

test("when there is no room for all, those of other accounts go first", async () => {
  const env = home();
  const at = sec(NOON);
  const db = env.LABYRINTH_DB;
  await db.batch(COPIES.map((text) => db.prepare(text)));
  const put = db.db.prepare("INSERT INTO payloads (account, id, skeleton, first, last, endless, kind, sealed, was, copy) VALUES (?, ?, 1, ?, ?, 0, 'guess', 2, 0, ?)");
  const big = "x".repeat(60e6);
  put.run(0, 1, at - 900, at - 900, big);
  put.run(0, 2, at - 800, at - 800, big);
  for (let i = 0; i < 3; i++) put.run(1, 10 + i, at - i, at - i, big);
  await dropOldPayloads(env, { now: Date.parse("2027-03-03T03:10:00Z") });
  assert.deepEqual(db.db.prepare("SELECT account || ':' || id AS k FROM payloads ORDER BY 1").all().map((r) => r.k), ["0:1", "0:2", "1:10", "1:11"]);
});

test("rows with the same number in two accounts are two, each with its own senders", () => {
  const rows = [0, 1].map((account) => ({ ...cleanCopy(copy(5)), account, was: 0, first: 10, last: 20, before: 0, said: null }));
  const groups = groupPayloads(rows, [{ id: 5, account: 0, ip: "192.0.2.1", n: 3, ms: 1, last: 30 }, { id: 5, account: 1, ip: "192.0.2.2", n: 4, ms: 1, last: 40 }]);
  assert.deepEqual(groups.map((g) => [g.account, g.n, [...g.ips.keys()].join(), g.here.length]), [[1, 4, "192.0.2.2", 0], [0, 3, "192.0.2.1", 1]], "the text of the other one is never asked for here");
});

test("the address of a window is an https one on a domain of its own", async () => {
  for (const [given, is] of [["Vault.Example.dev/", "https://vault.example.dev"], ["https://vault.example.dev", "https://vault.example.dev"], ["http://vault.example.dev", ""], ["https://vault.example.dev/x", ""], ["https://a@vault.example.dev", ""], ["https://vault.example.dev:8443", ""], ["https://192.0.2.1", ""], ["localhost", ""], ["javascript:alert(1)", ""]]) assert.equal(addressOf(given), is, given);
  const env = home();
  await connected(env);
  const all = await readAccounts(env, NOON);
  for (const bad of ["nonsense", "https://x.shop.test", "https://madeup.test", "https://deep.lab.test", "https://vault-one.example.dev"]) assert.notEqual(await setAddress(env, all[0], bad, all), "", bad);
  assert.equal(await changeAccount(env, "window", form({ id: "1", window: WINDOW_AT }), NOON), "");
  assert.equal((await readVaults(env)).get(1).address, WINDOW_AT);
  const asked = form({ do: "window", id: "1", window: WINDOW_AT });
  assert.ok(asksAgain("settings", asked), "it takes a new sign-in");
  assert.match(saidOf("settings", asked), /vault of account number 1 is at https:\/\/vault-two\.example\.dev/);
});

test("a ticket names the account and the address, and is for what that account has", async () => {
  const env = home();
  const link = await connected(env);
  const [account] = await readAccounts(env, NOON);
  const at = sec(NOON) - 300;
  await push(env, link, { kind: "payloads", rows: [row(5, at), row(6, at - 10), row(7, at - 20, { hot: 0, host: "madeup.test" }), row(8, at - 30)] });
  assert.match((await ticketFor(env, account, 5, "owner@example.com", NOON)).bad, /does not know where/);
  await setAddress(env, account, WINDOW_AT, [account]);
  assert.match((await ticketFor(env, account, 99, "owner@example.com", NOON)).bad, /not in the vault/);
  const { to, ticket } = await ticketFor(env, account, 5, "owner@example.com", NOON);
  assert.equal(to, WINDOW_AT);
  const said = await readTicket(publicHalf(env), ticket);
  assert.deepEqual([said.account, said.to, said.ids[0], said.list], [1, WINDOW_AT, 5, true]);
  assert.ok(said.ids.includes(6) && said.ids.includes(8));
  const n = (sql) => env.LABYRINTH_DB.db.prepare(sql).get().n;
  assert.equal(n("SELECT count(*) AS n FROM account_tickets"), 1);
  assert.equal(publicHalf(env), pair.public, "the half that checks is the one the dashboard's own vault has");
  assert.equal(publicHalf({}), "");
});

test("what the other vault says is kept as its word, and an opening without a ticket goes to the phone", async (t) => {
  const env = home();
  const link = await connected(env);
  const [account] = await readAccounts(env, NOON);
  await push(env, link, { kind: "payloads", rows: [row(5, sec(NOON) - 300)] });
  await setAddress(env, account, WINDOW_AT, [account]);
  const { ticket } = await ticketFor(env, account, 5, "owner@example.com", NOON);
  const { n } = await readTicket(pair.public, ticket);
  await env.LABYRINTH_KV.put(KEYS.settings, JSON.stringify({ v: 1, ntfy: { on: true, server: "https://ntfy.test", topic: "a-topic-of-mine" } }));
  const sent = [];
  t.mock.method(globalThis, "fetch", async (input, init) => (sent.push(String(init && init.body)), new Response('{"event":"message"}')));
  const line = (what, ticket, more = {}) => ({ at: sec(NOON) - 5, what, id: 5, ticket, ...more });
  assert.deepEqual((await push(env, link, { kind: "opened", rows: [line("came", n), line("opened", n), line("nonsense", n), line("opened", "a b")] })).said, { taken: 2 });
  assert.equal(sent.length, 0);
  assert.equal((await push(env, link, { kind: "opened", rows: [line("opened", "zzz")] })).status, 200);
  assert.equal((await push(env, link, { kind: "opened", rows: [line("opened", "zzz")] })).status, 200, "told twice is known once");
  assert.equal(sent.length, 1);
  assert.match(sent[0], /without a ticket/);
  const { lines } = (await readVaults(env, { lines: true })).get(1);
  assert.deepEqual(lines.map((l) => l.known).sort(), [false, true, true]);
  // A flood of them stops at the few messages a day.
  for (let i = 0; i < 4; i++) await push(env, link, { kind: "opened", rows: [line("opened", `y${i}`)] });
  assert.equal(sent.length, 2);
});

test("from the other Labyrinth to the page here, by itself", async (t) => {
  const env = home();
  const link = await connected(env);
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${link.open}.${link.secret}@lab.test`, LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf(), CF_ACCOUNT_ID: "b", LABYRINTH_AE_TOKEN: "t" };
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const wire = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://lab.test/")) return Response.json({ data: [] });
    wire.push(init.body);
    return worker.fetch(new Request(url, { ...init, headers: { ...init.headers, "content-length": String(init.body.length) } }), env, ctx);
  });
  const run = async (minutes) => {
    for (let i = 0; i < minutes; i++) {
      await nodeScheduled(node, Date.now());
      t.mock.timers.tick(MIN);
    }
  };
  await node.LABYRINTH_DB.batch(COPIES.map((text) => node.LABYRINTH_DB.prepare(text)));
  const at = sec(NOON) - 3600;
  for (let i = 0; i < 45; i++) await putCopy(node.LABYRINTH_DB, { ...cleanCopy(copy(100 + i)), ask: "stays there" }, { first: at, last: at + Math.floor(i / 7), endless: 1 }).run();
  await keepLines(node, [{ at: at + 5, what: "opened", id: 100, who: "owner@example.com", ticket: "zzz" }]);
  await run(20);
  assert.equal((await readPayloads(env, { accounts: [1] })).length, 45);
  assert.ok(!wire.join("").includes("stays there") && !wire.join("").includes("owner@example.com"));
  const calls = wire.filter((body) => body.includes('"kind":"payloads"')).length;
  assert.equal(calls, 3);
  assert.equal((await readVaults(env, { lines: true })).get(1).lines.length, 1);
  // One that came again is sent again, with its new time.
  await putCopy(node.LABYRINTH_DB, cleanCopy(copy(100)), { first: sec(Date.now()), last: sec(Date.now()), endless: 1 }).run();
  await run(8);
  assert.equal(wire.filter((body) => body.includes('"kind":"payloads"')).length, 4);
  assert.ok((await readPayloads(env, { accounts: [1] })).find((r) => r.id === 100).last > at + 1000);
});

test("what no trap caught there comes after the rest, and a limit that is reached holds up nothing else", async (t) => {
  const env = home();
  const link = await connected(env);
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${link.open}.${link.secret}@lab.test`, LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf(), CF_ACCOUNT_ID: "b", LABYRINTH_AE_TOKEN: "t" };
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const wire = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    if (!String(input).startsWith("https://lab.test/")) return Response.json({ data: [] });
    const body = JSON.parse(init.body);
    if (body.kind === "payloads") wire.push([...new Set(body.rows.map((r) => r.endless))].join() + `:${body.rows.length}`);
    return worker.fetch(new Request(String(input), { ...init, headers: { ...init.headers, "content-length": String(init.body.length) } }), env, ctx);
  });
  const run = async (minutes) => {
    for (let i = 0; i < minutes; i++) {
      await nodeScheduled(node, Date.now());
      t.mock.timers.tick(MIN);
    }
  };
  const db = node.LABYRINTH_DB;
  await db.batch(COPIES.map((text) => db.prepare(text)));
  const at = sec(NOON) - 3600;
  const put = (id, last, endless) => putCopy(db, cleanCopy(copy(id)), { first: last, last, endless }).run();
  for (let i = 0; i < 25; i++) await put(100 + i, at, 2);
  for (let i = 0; i < 25; i++) await put(200 + i, at + 5, 1);
  await run(10);
  assert.deepEqual(wire.splice(0), ["1:20", "1:5", "2:20", "2:5"]);
  const kinds = () => env.LABYRINTH_DB.db.prepare("SELECT endless, count(*) AS n FROM payloads WHERE account = 1 GROUP BY endless ORDER BY endless").all().map((r) => [r.endless, r.n]);
  assert.deepEqual(kinds(), [[1, 25], [2, 25]]);
  // With its limit reached, what the traps catch goes on, and the others wait for the next day.
  env.LABYRINTH_DB.db.prepare("UPDATE account_missed SET copies = ?").run(THEIRS.missed);
  const now = sec(Date.now());
  await put(300, now, 2);
  await put(301, now, 0);
  // One that a trap caught after all is one of those from then on.
  await put(100, now, 0);
  await run(8);
  assert.deepEqual(kinds(), [[0, 2], [1, 25], [2, 24]]);
  await run(13 * 60);
  assert.deepEqual(kinds(), [[0, 2], [1, 25], [2, 25]]);
});

test("the page shows both, and its button leads to the right vault", async (t) => {
  const env = home();
  const link = await connected(env);
  const [account] = await readAccounts(env, NOON);
  const at = sec(Date.now()) - 300;
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
  await push(env, link, { kind: "payloads", rows: [row(5, at)] }, Date.now());
  const shown = await withAccounts(env);
  const look = async (which, more = {}) => (await payloads(new Request("https://lab.test/payloads"), ofAccount(shown, which), { base: "", url: new URL("https://lab.test/payloads"), session: { email: "owner@example.com", role: "owner" }, token: "tok", ...more }));
  const before = await (await look("all")).text();
  assert.match(before, /locked in the vault of Second\. To read it, give the address of that vault/);
  await setAddress(env, account, WINDOW_AT, [account]);
  const html = await (await look("all")).text();
  assert.match(html, /name="id" value="5"><input type="hidden" name="account" value="1">/);
  assert.match(html, /Vault of Second<\/button>/);
  assert.ok(!/class="sent"/.test(html), "nothing of it is read on the page");
  assert.match(html, /Open the vault of Second<\/button>/);
  // The settings have a way to it too.
  assert.equal((await newestOf(env)).get(1), 5);
  assert.match(doorTo({ id: 5, account: 1, name: "Second" }, { here: "/payloads", token: "t", quiet: true }), /value="open">.*name="account" value="1">.*class="quiet">Vault of Second</);
  assert.ok(!(await (await look("home")).text()).includes("Vault of Second"));
  const res = await look("all", { form: form({ do: "open", id: "5", account: "1" }) });
  assert.match(await res.text(), /action="https:\/\/vault-two\.example\.dev\/ticket"/);
  assert.match(res.headers.get("content-security-policy"), /form-action[^;]*https:\/\/vault-two\.example\.dev/);
  assert.equal((await look("all", { form: form({ do: "open", id: "5", account: "2" }) })).status, 404);
});

test("the door to a vault is there without a locked row too", () => {
  const rows = [{ account: 0, id: 1, sealed: 2, hot: 1, last: 9 }, { account: 0, id: 2, sealed: 2, hot: 0, last: 5 }, { account: 1, id: 3, sealed: 2, hot: 1, last: 7 }];
  const both = [{ account: 0, name: "" }, { account: 1, name: "Second" }];
  assert.deepEqual(doorsOf(rows, both).map((d) => d.id), [2, 3]);
  assert.deepEqual(doorsOf(rows.slice(0, 1), both).map((d) => d.id), [1]);
  assert.deepEqual(doorsOf([], both), []);
  // What came to this account is read on the page, so its vault is not at the top.
  const named = (places) => [...drawDoors(places, { here: "/payloads", token: "t" }).matchAll(/>([^<>]+)<\/button>/g)].map((m) => m[1]);
  assert.deepEqual(named(doorsOf(rows, both)), ["Vault of Second"]);
  assert.deepEqual(named(doorsOf(rows, both.slice(0, 1))), []);
});

test("the window lets in tickets of its own account only, and goes from one to the next", async () => {
  const [owner, own] = [await makePair(), await makePair()];
  const secret = "a secret of the vault that is long enough for it";
  const env = { LABYRINTH_VAULT_DB: d1(), LABYRINTH_VAULT_SECRET: secret, LABYRINTH_VAULT_OWNER_KEY: owner.public, LABYRINTH_VAULT_PAIR: `${own.private} ${own.public}`, LABYRINTH_VAULT_TICKETS: pair.public, LABYRINTH_VAULT_OWNER: "owner@example.com", LABYRINTH_VAULT_ACCOUNT: "1" };
  const db = await vaultOf(env);
  const at = sec(NOON);
  const url = new URL("https://madeup.test/login");
  for (const [id, hot] of [[5, true], [6, true], [7, false]]) {
    const body = new TextEncoder().encode(`a harmless text, number ${id}`);
    await putRow(env, db, { id, whole: { head: "POST /login HTTP/1.1", body, meta: { length: body.length } }, url, made: hot, hot, first: at, last: at, endless: 1 });
  }
  const ask = (path, { method = "GET", fields = null, cookies = "" } = {}) =>
    vaultWindow(new Request(WINDOW_AT + path, { method, headers: { origin: WINDOW_AT, cookie: cookies, ...(fields ? { "content-type": "application/x-www-form-urlencoded", "content-length": String(form(fields).toString().length) } : {}) }, body: fields ? form(fields).toString() : undefined }), env, ctx, NOON);
  const good = { ids: [5, 6, 7], who: "owner@example.com", to: WINDOW_AT, account: 1, list: true };
  for (const wrong of [{ account: 2 }, { account: 0 }, { to: "https://vault-one.example.dev" }, { who: "other@example.com" }]) {
    const { ticket } = await signTicket(pair.private, { ...good, ...wrong }, NOON);
    assert.equal((await ask("/ticket", { method: "POST", fields: { ticket } })).status, 403, JSON.stringify(wrong));
  }
  const { n, ticket } = await signTicket(pair.private, good, NOON);
  const come = await ask("/ticket", { method: "POST", fields: { ticket } });
  assert.equal(come.status, 303);
  assert.equal((await ask("/ticket", { method: "POST", fields: { ticket } })).status, 403, "once only");
  const visit = come.headers.get("set-cookie").split(";")[0];
  assert.match(await (await ask("/list", { cookies: visit })).text(), /setup key|passkey/, "nothing without the passkey");
  // Without one yet, the page says which vault it is and why it asks.
  assert.match(await (await ask("/open", { cookies: visit })).text(), /This is the vault of account 1\. It opens only with a passkey/);
  env.LABYRINTH_VAULT_NAME = "Second <one>";
  const named = await (await ask("/open", { cookies: visit })).text();
  assert.match(named, /This is the vault of Second &#60;one&#62;\./);
  delete env.LABYRINTH_VAULT_NAME;
  const bare = await ask("/open?at=0", { cookies: visit });
  assert.equal(bare.status, 403);
  // As it is after the passkey (passkey.js has tests of its own).
  const proof = `__Host-proof=${toBase64(await lock(await secretFor(secret, "cookies"), new TextEncoder().encode(JSON.stringify({ who: good.who, n, ends: at + 600 })), "proof"))}`;
  const cookies = `${visit}; ${proof}`;
  assert.equal((await ask("/open", { cookies })).headers.get("location"), "/list");
  const list = await ask("/list?at=1", { cookies });
  const html = await list.text();
  assert.match(html, /2 of 3/);
  assert.match(html, /<iframe src="\/open\?at=1" sandbox=""/);
  assert.ok(!html.includes("harmless text"), "the page around it has nothing of what was sent");
  assert.match(list.headers.get("content-security-policy"), /frame-src 'self'.*frame-ancestors 'none'/);
  const one = await ask("/open?at=1", { cookies });
  assert.match(await one.text(), /a harmless text, number 6/);
  assert.match(one.headers.get("content-type"), /^text\/plain/);
  assert.match(one.headers.get("content-security-policy"), /sandbox; frame-ancestors 'self'/);
  assert.equal((await ask("/open?at=2", { cookies })).status, 403, "one for the owner's key alone stays shut");
  const opened = env.LABYRINTH_VAULT_DB.db.prepare("SELECT id FROM opened WHERE what = 'opened'").all().map((r) => Number(r.id));
  assert.deepEqual(opened, [6], "each one that was shown is written down");
  env.LABYRINTH_VAULT_DB.db.prepare(`INSERT INTO opened (at, what, id, who, ticket) SELECT ${at}, 'opened', 6, '', value FROM json_each(?)`).run(JSON.stringify(Array.from({ length: WINDOW.apart - 1 }, (_, i) => `t${i}`)));
  assert.equal((await ask("/open?at=0", { cookies })).status, 429);
});
