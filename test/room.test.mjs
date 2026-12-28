// The room behind the Live page (room.js), what is told to it (beside.js, soon.js) and who
// may listen. The room runs here with a small stand-in for what Cloudflare gives it. All
// records are harmless and made up.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import { withLabyrinth, forget } from "../src/index.js";
import { ENDS, LiveRoom, ROOM } from "../src/room.js";
import { BESIDE, askRoom, forgetBeside, freshNumber, personMark, tellRoom, visitOf } from "../src/beside.js";
import { SOON, forgetSoon, sendingSoon, startSoon } from "../src/soon.js";
import { atDoor, changeAccount } from "../src/accounts.js";
import { HEADER, KINDS, freshPair, signed } from "../src/link.js";
import { KEYS } from "../src/store.js";
import { TRAP_VERSION } from "../src/version.js";
import { spotOf } from "../src/distance.js";

const NOON = Date.parse("2027-03-02T12:01:00Z");
const sec = (ms) => Math.floor(ms / 1000);
// Node's own Response knows no 101.
const Plain = globalThis.Response;
globalThis.Response = class extends Plain {
  constructor(body, how = {}) {
    super(body, how.status === 101 ? { ...how, status: 200 } : how);
    if (how.status === 101) Object.defineProperty(this, "status", { value: 101 });
    this.webSocket = how.webSocket;
  }
};
class Socket {
  readyState = 1;
  got = [];
  serializeAttachment(at) { this.at = structuredClone(at); }
  deserializeAttachment() { return structuredClone(this.at); }
  send(text) { if (this.readyState !== 1) throw new Error("closed"); this.got.push(JSON.parse(text)); }
  close(code) { this.readyState = 3; this.code ??= code; }
}
globalThis.WebSocketPair = class { constructor() { const one = new Socket(); this[0] = one; this[1] = one; } };

// sleep(): asleep and awake again, with the storage and the connections it had.
function roomWith(env = {}) {
  const db = new DatabaseSync(":memory:"), sockets = [], calls = [];
  let written = 0;
  const sql = { exec: (text, ...args) => { const rows = db.prepare(text).all(...args); if (!/^(SELECT|CREATE)/.test(text)) written += Number(db.prepare("SELECT changes() AS n").get().n); return { toArray: () => rows }; } };
  const ctx = { storage: { sql }, getWebSockets: () => sockets.filter((s) => s.readyState !== 3), acceptWebSocket: (ws) => void sockets.push(ws) };
  const out = { sockets, calls, written: () => written, env, room: null, sleep: () => void (out.room = new LiveRoom(ctx, env)) };
  out.sleep();
  out.binding = { idFromName: (name) => name, get: () => ({ fetch: (url, init) => (calls.push(new URL(url).pathname), out.room.fetch(new Request(url, init))) }) };
  return out;
}
const visit = (number, more = {}) => ({ ...visitOf({ indexes: ["192.0.2.1"], blobs: ["/old-page", "page", "", "", "64500", "", "DE", "Berlin"], doubles: [spotOf({ latitude: "52", longitude: "13", colo: "FRA" }), 0, 0, 0, 0, 0, 0, 0, 0, 0] }, { number, from: NOON, until: NOON + 60000 }), ...more });
const post = (room, what, body) => room.fetch(new Request(`https://room.invalid/${what}`, { method: "POST", body: JSON.stringify(body) }));
const join = async (it, headers = {}) => {
  const res = await it.room.fetch(new Request("https://room.invalid/socket", { headers: { upgrade: "websocket", "x-room-who": "me", "x-room-session": "s1", "x-room-until": String(Date.now() + 9e6), ...headers } }));
  return res.status === 101 ? res.webSocket : res.status;
};
beforeEach(() => (forget(), forgetBeside(), forgetSoon()));

test("whoever comes and goes is told to all open pages, and who opens one sees who is inside", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const it = roomWith();
  assert.deepEqual(await (await post(it.room, "visits", { enter: [visit(1)] })).json(), { watching: false });
  const page = await join(it);
  assert.equal(page.got[0].list.length, 1);
  assert.deepEqual([page.got[0].list[0].ip, page.got[0].list[0].path, page.got[0].list[0].gate, page.got[0].list[0].from], ["192.0.2.1", "/old-page", "FRA", NOON]);
  assert.deepEqual(await (await post(it.room, "visits", { enter: [visit(2), visit(2)] })).json(), { watching: true });
  assert.deepEqual(page.got[1].enter.map((b) => b.id), ["v2"]);
  // Asleep in between, it still knows who is inside and who listens.
  it.sleep();
  await post(it.room, "visits", { leave: [visit(1, { ms: 7000, stayed: 1 })] });
  assert.deepEqual(page.got[2].leave.map((b) => [b.id, b.ms, b.stayed]), [["v1", 7000, true]]);
  assert.equal((await join(it)).got[0].list.length, 1);
});

test("a visit whose end was never told drops out by itself", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const it = roomWith();
  await post(it.room, "visits", { enter: [visit(1), visit(2, { until: NOON + 9e9 })] });
  t.mock.timers.tick(60000 + ROOM.slack + 1);
  assert.deepEqual((await join(it)).got[0].list.map((b) => b.id), ["v2"]);
  t.mock.timers.tick(ROOM.longest);
  assert.deepEqual((await join(it)).got[0].list, [], "nobody can claim to stay for ever");
});

const from1 = (n, more = {}) => visit(n, { id: 2 ** 40 + n, account: 1, ...more });
const stateOf = async (it) => (await it.room.fetch(new Request("https://room.invalid/state"))).json();

test("the room stays inside what is free, however the visits come, and says so to the pages", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const it = roomWith();
  let last = 200, sent = 0;
  // In bursts, asleep after each: what it had not saved is forgotten then.
  for (let i = 1; last === 200; i++) {
    for (let k = 0; k < 45 && last === 200; k++) for (const body of [{ enter: [visit(i * 100 + k)] }, { leave: [visit(i * 100 + k, { ms: 5 })] }]) {
      last = (await post(it.room, "visits", body)).status;
      if (last === 200) sent++;
    }
    it.sleep();
    assert.ok((await stateOf(it)).count >= sent, "never less than what was used");
  }
  assert.equal(last, 429);
  assert.ok(it.written() < 85000 && sent > 30000, `${it.written()} rows of 100,000 for ${sent} messages`);
  assert.equal(await join(it), 429, "a page goes by the records then");
  t.mock.timers.tick(86400000);
  const page = await join(it);
  assert.equal((await post(it.room, "visits", { enter: [visit(5)] })).status, 200);
  it.room.used[0] = ROOM.day;
  assert.equal((await post(it.room, "visits", { enter: [visit(6)] })).status, 429);
  assert.equal(page.readyState, 3, "and no page goes on saying that it is live");
});

test("other accounts can neither use up the day nor the places", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const it = roomWith();
  await join(it);
  // One whose key was stolen sends as many starts as it can, each over at once.
  let n = 0;
  for (let i = 0; i < 1000; i++) {
    const now = Date.now();
    assert.equal((await post(it.room, "visits", { enter: Array.from({ length: 100 }, () => from1(++n, { until: now + 1 })) })).status, 200);
    t.mock.timers.tick(31000);
  }
  assert.ok(it.written() <= ROOM.one * 1.1, `${it.written()} rows`);
  assert.deepEqual(await (await post(it.room, "visits", { enter: [from1(++n)] })).json(), { watching: false }, "it is told to be quiet");
  await join(it);
  assert.deepEqual(await (await post(it.room, "visits", { enter: [visit(1)] })).json(), { watching: true });
  // Three of them, all full.
  const other = roomWith();
  for (const account of [1, 2, 3]) for (let i = 0; i < 6; i++) await post(other.room, "visits", { enter: Array.from({ length: 50 }, (_, k) => visit(1, { id: account * 2 ** 40 + i * 50 + k, account, until: Date.now() + 60000 })) });
  assert.equal((await stateOf(other)).inside, ROOM.theirs);
  await post(other.room, "visits", { enter: [visit(1, { until: Date.now() + 60000 })] });
  assert.equal((await stateOf(other)).inside, ROOM.theirs + 1);
  // One that is withdrawn takes its bots along.
  const page = await join(other);
  assert.deepEqual(await (await post(other.room, "forget", { account: 1 })).json(), { forgot: ROOM.each });
  assert.equal(page.code, ENDS.again);
  assert.deepEqual(await (await post(other.room, "forget", {})).json(), { forgot: 0 });
  for (let i = 0; i < ROOM.pages; i++) assert.ok((await join(other)).got);
  assert.equal(await join(other), 429);
});

test("whoever is removed or signs out is cut off at once, and nobody stays longer than ten minutes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const it = roomWith();
  const [a, b, c] = [await join(it), await join(it, { "x-room-session": "s2" }), await join(it, { "x-room-who": "other", "x-room-session": "s3" })];
  assert.deepEqual(await (await post(it.room, "close", { session: "s2" })).json(), { closed: 1 });
  assert.deepEqual([a.readyState, b.code, c.readyState], [1, ENDS.out, 1]);
  await post(it.room, "close", { who: "me" });
  assert.deepEqual([a.code, c.readyState], [ENDS.out, 1]);
  assert.deepEqual(await (await post(it.room, "close", {})).json(), { closed: 0 }, "nobody named, nobody closed");
  t.mock.timers.tick(ROOM.open);
  const had = c.got.length;
  await post(it.room, "visits", { enter: [visit(9)] });
  assert.deepEqual([c.code, c.got.length], [ENDS.again, had], "nothing is sent any more once its time is up");
  assert.equal((await post(it.room, "visits", { enter: ["x".repeat(ROOM.body)] })).status, 413);
  const e = await join(it, { "x-room-until": String(Date.now() + 60000) });
  t.mock.timers.tick(60001);
  await post(it.room, "visits", { enter: [visit(10)] });
  assert.equal(e.code, ENDS.again, "nor longer than its session");
  const d = await join(it);
  it.room.webSocketMessage(d);
  assert.equal(d.code, 1008, "a page has nothing to say");
});

test("whatever happens while a page is just being let in counts for it too", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  // Its lists take a while to come.
  const begin = () => { let go; const wait = new Promise((done) => (go = done)); const it = roomWith({ LABYRINTH_KV: { get: async () => (await wait, null) } }); return { it, go }; };
  for (const [what, body] of [["close", { session: "s1" }], ["switch", { on: false }], ["forget", { account: 1 }]]) {
    const { it, go } = begin();
    await post(it.room, "visits", { enter: [visit(1)] });
    const joining = join(it);
    await post(it.room, what, body);
    go();
    assert.equal(await joining, 503, what);
    assert.equal(it.room.pages().length, 0);
  }
  const { it, go } = begin();
  await post(it.room, "visits", { enter: [visit(1)] });
  const all = Array.from({ length: ROOM.pages + 5 }, () => join(it));
  await post(it.room, "visits", { enter: [visit(2)] });
  await post(it.room, "visits", { leave: [visit(1, { ms: 5 })] });
  go();
  const got = await Promise.all(all);
  assert.deepEqual(got[0].got[0].list.map((b) => b.id), ["v2"]);
  assert.equal(got.filter((one) => one === 429).length, 5);
});

test("switched off it takes nothing, lets nobody in and stays off", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const it = roomWith();
  await post(it.room, "visits", { enter: [visit(1)] });
  const page = await join(it);
  assert.equal((await (await post(it.room, "switch", { on: false })).json()).on, false);
  it.sleep();
  assert.deepEqual([page.code, await join(it), (await post(it.room, "visits", { enter: [visit(2)] })).status], [ENDS.off, 403, 403]);
  await post(it.room, "switch", { on: true });
  assert.deepEqual((await join(it)).got[0].list, []);
});

test("the owner's own visits are left out, and a page of one account shows only that one", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const docs = { [KEYS.mine]: { v: 1, on: true, nets: { "198.51.100.9": sec(NOON) } } };
  const it = roomWith({ LABYRINTH_KV: { get: async (key, how) => (!docs[key] ? null : how ? docs[key] : JSON.stringify(docs[key])) } });
  const pages = [await join(it, { "x-room-account": "home" }), await join(it, { "x-room-account": "1" }), await join(it, { "x-room-account": "all" })];
  await post(it.room, "visits", { enter: [visit(1), visit(2, { ip: "198.51.100.9" }), visit(3, { id: 2 ** 40 + 3, account: 1 })] });
  const ids = pages.map((p) => (p.got[1] ? p.got[1].enter.map((b) => b.id) : []));
  assert.deepEqual(ids, [["v1"], [`v${2 ** 40 + 3}`], ["v1", `v${2 ** 40 + 3}`]]);
  // One they came from only now counts soon.
  docs[KEYS.mine].nets["198.51.100.10"] = sec(NOON);
  t.mock.timers.tick(ROOM.own + 1);
  await post(it.room, "visits", { enter: [visit(4, { ip: "198.51.100.10" })] });
  assert.equal(pages[2].got.length, 2);
  // Where that can't be read, nobody is shown whom it might be, and the page is not live.
  it.env.LABYRINTH_KV.get = async (key) => { if (key === KEYS.mine) throw new Error("limit exceeded"); return null; };
  t.mock.timers.tick(ROOM.own + 1);
  await post(it.room, "visits", { enter: [visit(5)] });
  assert.deepEqual([pages[2].got.length, pages[2].code, await join(it)], [2, ENDS.again, 503]);
});

// ---- beside the answer -----------------------------------------------------------------------

const site = withLabyrinth({ fetch: async () => new Response("nothing here", { status: 404 }) });
async function trapped(env, { path = "/.env", ms = 0 } = {}) {
  const work = [], ctx = { waitUntil: (p) => void work.push(p), passThroughOnException() {} };
  const began = performance.now();
  const res = await site.fetch(new Request(`https://shop.test${path}`, { headers: { "cf-connecting-ip": "192.0.2.1", "user-agent": "made-up/1.0" } }), { LABYRINTH_DELAY_MS: "50", LABYRINTH_MIN_DELAY_MS: "50", LABYRINTH_MAX_DELAY_MS: String(ms || 60), ...env }, ctx);
  const head = performance.now() - began;
  const text = await res.text();
  return { status: res.status, headers: [...res.headers], text, head, took: performance.now() - began, work };
}

test("what may be somebody's own is only a length in what the room hears, as in the record", async () => {
  const key = "maya@example.com", path = `/old-shop/${key}`;
  // A trap somebody made for everything under /old-shop.
  const LABYRINTH_KV = { get: async (name) => (name === KEYS.rules ? { v: 1, bait: [{ path: "/old-shop/", prefix: true, target: "Other", at: 6 }] } : null), put: async () => {} };
  for (const own of [false, true]) {
    forgetBeside();
    const told = [], points = [];
    const LABYRINTH_ROOM = { idFromName: String, get: () => ({ fetch: async (url, init) => (told.push(init && init.body ? String(init.body) : await url.text()), Response.json({ ok: true })) }) };
    const got = await trapped({ LABYRINTH_KV, LABYRINTH_ROOM, LABYRINTH_AE: { writeDataPoint: (p) => points.push(p) }, ...(own ? { LABYRINTH_COMPANY_HOSTS: "shop.test" } : {}) }, { path });
    await Promise.all(got.work);
    assert.deepEqual([got.status, told.length > 0, points.length], [200, true, 1], "both hear of it");
    assert.equal(told.join("").includes(key), own, "whole only where the whole company is made up");
    assert.equal(points[0].blobs[0].includes(key), own);
    assert.ok(told.join("").includes(JSON.stringify(points[0].blobs[0]).slice(1, -1)), "the same path in both");
  }
});

test("a site never waits for the room: gone, broken, refusing or without an answer", async () => {
  const plain = await trapped({ LABYRINTH_AE: { writeDataPoint() {} } });
  const rooms = {
    hangs: { idFromName: String, get: () => ({ fetch: () => new Promise(() => {}) }) },
    throws: { idFromName: String, get: () => { throw new Error("over the limit"); } },
    rejects: { idFromName: String, get: () => ({ fetch: async () => { throw new Error("gone"); } }) },
    refuses: { idFromName: String, get: () => ({ fetch: async () => Response.json({ full: true }, { status: 429 }) }) },
    nonsense: { idFromName: String, get: () => ({ fetch: async () => new Response("?") }) },
    odd: {},
  };
  for (const [name, LABYRINTH_ROOM] of Object.entries(rooms)) {
    forgetBeside();
    const points = [];
    const got = await trapped({ LABYRINTH_ROOM, LABYRINTH_AE: { writeDataPoint: (p) => points.push(p) } });
    assert.deepEqual([got.status, got.headers.map(([k]) => k), got.text.length > 0], [plain.status, plain.headers.map(([k]) => k), true], name);
    assert.ok(got.took < plain.took + 400, `${name}: ${Math.round(got.took)} ms, without a room ${Math.round(plain.took)} ms`);
    await Promise.all(got.work);
    assert.equal(points.length, 1, `${name}: the record is written all the same`);
  }
});

test("after a failure the room is left alone for a while, and longer after each", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  let calls = 0, status = 500;
  const env = { LABYRINTH_ROOM: { idFromName: String, get: () => ({ fetch: async () => (calls++, Response.json({ watching: true }, { status })) }) } };
  assert.equal(await tellRoom(env, {}), null);
  for (let i = 0; i < 50; i++) await tellRoom(env, {});
  assert.equal(calls, 1);
  t.mock.timers.tick(BESIDE.rest);
  await tellRoom(env, {});
  t.mock.timers.tick(BESIDE.rest);
  await tellRoom(env, {});
  assert.equal(calls, 2);
  t.mock.timers.tick(BESIDE.rest);
  status = 200;
  assert.equal(await tellRoom(env, {}), true);
  assert.equal(calls, 3);
  // Many at once are one failure.
  status = 500;
  await Promise.all(Array.from({ length: 5 }, () => tellRoom(env, {})));
  t.mock.timers.tick(BESIDE.rest);
  status = 200;
  assert.equal(await tellRoom(env, {}), true);
});

test("a long visit is told of twice and a short one once, with the numbers of its record", async () => {
  const it = roomWith(), points = [];
  const env = { LABYRINTH_ROOM: it.binding, LABYRINTH_AE: { writeDataPoint: (p) => points.push(p) } };
  const page = await join(it);
  await Promise.all((await trapped(env)).work);
  assert.deepEqual(page.got.slice(1).map((m) => [m.enter.length, m.leave.length]), [[0, 1]]);
  const [b] = page.got[1].leave;
  assert.deepEqual([b.ip, b.path, b.ms, b.stayed], ["192.0.2.1", "/.env", points[0].doubles[1], points[0].doubles[2] === 1]);
  await Promise.all((await trapped({ ...env, LABYRINTH_DELAY_MS: "1800", LABYRINTH_MIN_DELAY_MS: "1800" }, { ms: 1800 })).work);
  assert.deepEqual(page.got.slice(2).map((m) => [m.enter.length, m.leave.length]), [[1, 0], [0, 1]]);
  assert.equal(page.got[2].enter[0].id, page.got[3].leave[0].id);
  assert.equal(page.got[3].leave[0].ms, points[1].doubles[1]);
  assert.equal((await (await it.room.fetch(new Request("https://room.invalid/state"))).json()).inside, 0);
});

// ---- the door for the page -------------------------------------------------------------------

const SECRET = "s".repeat(40);
const seal = (obj) => { const body = Buffer.from(JSON.stringify(obj)).toString("base64url"); return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`; };
const cookie = (more = {}) => `labyrinth_session=${seal({ email: "o@site.test", at: Date.now(), exp: sec(Date.now()) + 600, ...more })}`;
const lab = (it) => ({ LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_OWNER_EMAILS: "o@site.test", OIDC_ISSUER: "https://auth.test", OIDC_CLIENT_ID: "a", OIDC_CLIENT_SECRET: "b", LABYRINTH_ROOM: it.binding });
const knock = (env, headers) => site.fetch(new Request("https://lab.test/live/room", { headers }), env, { waitUntil() {}, passThroughOnException() {} });

test("only somebody signed in gets to the room, and only from the page itself", async () => {
  const it = roomWith(), env = lab(it);
  const good = { cookie: cookie(), upgrade: "websocket", origin: "https://lab.test" };
  for (const [why, headers, status] of [
    ["no session", { ...good, cookie: "" }, 403],
    ["a session that ended", { ...good, cookie: cookie({ exp: 5 }) }, 403],
    ["a made-up one", { ...good, cookie: `${cookie()}x` }, 403],
    ["another web page", { ...good, origin: "https://elsewhere.test" }, 403],
    ["no page at all", { cookie: good.cookie, upgrade: "websocket" }, 403],
    ["no socket", { cookie: good.cookie, origin: good.origin }, 426],
  ]) assert.equal((await knock(env, headers)).status, status, why);
  assert.deepEqual(it.calls, [], "none of them costs the room anything");
  const res = await knock(env, good);
  assert.equal(res.status, 101);
  assert.equal(res.webSocket.at.who, await personMark(env, "o@site.test"));
  assert.ok(!JSON.stringify(res.webSocket.at).includes("site.test"), "the room never learns the address");
  assert.equal((await knock({ ...env, LABYRINTH_ROOM: undefined }, good)).status, 404);
  // Signing out ends it.
  await site.fetch(new Request("https://lab.test/logout", { headers: { cookie: good.cookie } }), env, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(res.webSocket.code, ENDS.out);
});

// ---- another account -------------------------------------------------------------------------

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => {
    const all = () => ({ results: db.prepare(text).all(...args), meta: { changes: Number(db.prepare("SELECT changes() AS n").get().n) } });
    return { bind: (...more) => prepare(text, more), all: async () => all(), run: async () => all(), first: async () => db.prepare(text).get(...args) || null };
  };
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
const row = (t, more = {}) => {
  const b = KINDS.probes.texts.map(() => ""), d = KINDS.probes.numbers.map(() => 0);
  Object.assign(b, { 0: "/old-page", 1: "page", 4: "64500", 6: "DE", 8: "madeup.test", 15: TRAP_VERSION });
  return { t, i: "192.0.2.10", b, d, ...more };
};

test("another account can fill its own places, end its own visits, and speak only for its own sites", async () => {
  const it = roomWith(), pair = await freshPair();
  const kv = { [KEYS.sites]: { v: 1, sites: [{ host: "madeup.test", name: "Made up", at: 6 }], gone: [] } };
  const env = { ...lab(it), LABYRINTH_DB: d1(), LABYRINTH_KV: { get: async (key) => kv[key] || null, put: async () => {} }, LABYRINTH_AE: { rows: [], writeDataPoint(p) { this.rows.push(p); } } };
  assert.equal(await changeAccount(env, "connect", new URLSearchParams({ name: "Second", sites: "madeup.test", daily: "1000", open: pair.open }), Date.now()), "");
  const ask = async (content) => {
    const at = Date.now(), body = JSON.stringify(content), url = new URL("https://lab.test/node/now");
    const res = await atDoor(new Request(url, { method: "POST", body, headers: { [HEADER]: await signed(pair, { door: "now", at: sec(at), turn: at, body }), "content-length": String(body.length) } }), env, url, at);
    await new Promise((done) => setTimeout(done, 3));
    return { status: res.status, ...(await res.json()) };
  };
  const now = Date.now(), t = sec(now);
  await post(it.room, "visits", { enter: [visit(7, { until: now + 60000 })] });
  const page = await join(it);
  const other = row(t, { v: 2, u: now + 60000 });
  other.b[8] = "shop.test";
  assert.deepEqual(await ask({ rows: [], starts: [row(t, { v: 7, u: now + 60000 }), other, row(t, { v: -1, u: now + 60000 }), row(t, { v: 3, u: 5 }), row(t, { u: now + 60000 })] }), { status: 200, taken: 0, watching: true });
  assert.equal(env.LABYRINTH_AE.rows.length, 0, "a start is no record");
  assert.deepEqual(page.got[1].enter.map((b) => [b.id, b.account]), [[`v${2 ** 40 + 7}`, 1]]);
  const over = row(t, { v: 7 });
  over.d[1] = 4000;
  assert.equal((await ask({ rows: [over] })).taken, 1);
  assert.deepEqual(page.got[2].leave.map((b) => [b.id, b.ms]), [[`v${2 ** 40 + 7}`, 4000]]);
  assert.deepEqual((await join(it)).got[0].list.map((b) => b.id), ["v7"], "the visit with the same number here goes on");
  assert.equal((await ask({ rows: [], starts: [] })).status, 400);
});

test("the other account sends starts only while somebody watches, and never the same record twice", async (t) => {
  const pair = await freshPair(), bodies = [];
  let said = { taken: 1, watching: true }, status = 200;
  t.mock.method(globalThis, "fetch", async (_url, init) => (bodies.push(JSON.parse(init.body)), Response.json(said, { status })));
  const store = { rows: [], writeDataPoint(p) { this.rows.push(p); } };
  const env = { LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_AE: store };
  const { b, d, i } = row(1), point = { blobs: b, doubles: d, indexes: [i] };
  const visitThere = async (ms) => {
    const work = [], number = freshNumber();
    let leave;
    const stay = new Promise((done) => (leave = done));
    const start = startSoon(env, number, point, 60000, stay);
    await new Promise((done) => setTimeout(done, ms));
    leave({ heldMs: ms, completed: true });
    sendingSoon(env, { waitUntil: (p) => void work.push(p) }, number).LABYRINTH_AE.writeDataPoint(point);
    await Promise.all([start, ...work]);
    return number;
  };
  const long = await visitThere(BESIDE.first + 100);
  assert.deepEqual(bodies.map((x) => [x.rows.length, (x.starts || []).length]), [[0, 1], [1, 0]]);
  assert.deepEqual([bodies[0].starts[0].v, bodies[1].rows[0].v], [long, long]);
  assert.equal(store.rows.length, 1);
  // Nobody watches: only what is saved goes out.
  said = { taken: 1, watching: false };
  bodies.length = 0;
  await visitThere(10);
  await visitThere(BESIDE.first + 100);
  assert.ok(bodies.every((x) => !x.starts));
  // A dashboard from before there were starts refuses one, and records go on as ever.
  forgetSoon();
  bodies.length = 0;
  status = 400;
  const only = startSoon(env, 5, point, 60000, new Promise(() => {}));
  await only;
  status = 200;
  said = { taken: 1 };
  store.rows.length = 0;
  await visitThere(10);
  assert.equal(store.rows[0].doubles[9], 2, "sent at once, not held back by the refused start");
  assert.ok(SOON.unheard > SOON.unwatched);
});
