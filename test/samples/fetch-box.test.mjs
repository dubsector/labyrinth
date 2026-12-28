// The box of a made-up company that takes an address, and never opens it (fetch-box.js).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { IMPORT_LOOKS, IMPORT_PER_DAY, IMPORT_TRIES, IMPORT_WAYS, addressIn, inBox, placeOf } from "../../src/fetch-box.js";
import { withLabyrinth, forget } from "../../src/index.js";
import { placesOf } from "../../src/line.js";
import { drawSources, forgetPayloads, readSources } from "../../src/payloads.js";
import { KEYS } from "../../src/store.js";
import { waitOf } from "../../src/waits.js";
import { turnFor } from "../../src/world.js";
import { TOKENS } from "../lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const API = "/api/v1/import/orders";
const PAGE = "/portal/import";
const LOOK = waitOf("look", turnFor(SEED, "firm.test"));
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }],
};
const SITES = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, daedalus: 1 }, { host: "plain.test", name: "", at: 1, minotaur: true, api: true }] };
console.log = () => {};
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

function firm({ db = d1(), off = [] } = {}) {
  const rows = [];
  const ask = async (path, { host = "firm.test", ip = "203.0.113.9", method = "GET", headers = {}, body, type = "application/x-www-form-urlencoded" } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? SITES : null) },
    };
    const before = rows.length;
    const sent = body === undefined ? {} : { "content-type": type, "content-length": String(new TextEncoder().encode(body).length) };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, off } }).fetch(new Request(`https://${host}${path}`, { method, body, redirect: "manual", headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...sent, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    for (let i = 0; i < waits.length; i++) await waits[i];
    const row = rows.length > before ? rows.at(-1) : null;
    return { status: res.status, text, headers: res.headers, none: text === "the site", json: () => JSON.parse(text), said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "" };
  };
  const give = (url, more = {}) => ask(API, { method: "POST", type: "application/json", body: JSON.stringify({ url }), ...more });
  const signIn = async () => {
    const { test_customer: username, test_password: password } = (await ask("/api/config")).json().portal;
    return { cookie: (await ask("/portal", { method: "POST", body: new URLSearchParams({ username, password }).toString() })).headers.get("set-cookie").split(";")[0] };
  };
  const rowsOf = () => (db.db.prepare("SELECT name FROM sqlite_master WHERE name = 'maze_visits'").get() ? db.db.prepare("SELECT * FROM maze_visits WHERE part = 'import'").all() : []);
  return { ask, give, signIn, db, rowsOf };
}

const ITSELF = ["127.0.0.1", "2130706433", "0x7f000001", "0177.0.0.1", "017700000001", "127.1", "0", "127.0.0.1.", "127%2e0%2e0%2e1", "a@127.0.0.1", "evil.test@127.0.0.1", "127.0.0.1\\@evil.test", "127.0.0.1#@evil.test", "[::1]", "[::]", "[::ffff:127.0.0.1]", "[2002:7f00:1::]", "１２７.０.０.１", "localhost", "localhost.", "foo.localhost", "localtest.me", "127.0.0.1.nip.io", "app.127-0-0-1.sslip.io", "7f000001.nip.io"];
const KEYS_AT = ["169.254.169.254", "2852039166", "0xa9fea9fe", "0251.0376.0251.0376", "[::ffff:a9fe:a9fe]", "[64:ff9b::a9fe:a9fe]", "metadata.google.internal", "169.254.169.254.nip.io", "a9fea9fe.nip.io", "[fd00:ec2::254]"];

test("every way to write one address is one place, and each is a spelling of its own", () => {
  for (const [list, sort] of [[ITSELF, "inner"], [KEYS_AT, "cloud"]]) {
    const read = list.map((host) => placeOf(`http://${host}/`));
    list.forEach((host, i) => assert.deepEqual([read[i].sort, read[i].place], [sort, read[0].place], host));
    assert.equal(new Set(read.map((r) => r.spelling)).size, list.length);
  }
  const one = placeOf("http://127.0.0.1/");
  for (const same of ["http://127.0.0.1:8080/", "https://127.0.0.1/admin?a=b", "gopher://127.0.0.1:6379/_x", "//127.0.0.1", "127.0.0.1", "http://127.0.0.1?a", "http://127.0.0.1?b"]) {
    const { place, spelling } = placeOf(same);
    assert.deepEqual([place, spelling], [one.place, one.spelling], same);
  }
});

test("an address is sorted by where it leads, without a lookup", () => {
  const sort = (said) => (placeOf(said, "firm.test") || { sort: null }).sort;
  for (const said of ["http://10.0.0.5/", "http://172.16.3.4", "192.168.1.1", "http://100.64.1.1/", "http://[fe80::1%25eth0]/", "http://[fc00::1]/", "redis:6379", "http://floor-db-1.internal/", "http://intranet.firm.test/", "https://firm.test./", "file:///etc/passwd"]) assert.equal(sort(said), "inner", said);
  for (const said of ["http://172.32.3.4", "http://203.0.113.4/x", "http://203.0.113.4.nip.io/", "https://evil.test/a.csv", "http://7f3a9c21.oast.example/", "http://[2001:db8::1]/"]) assert.equal(sort(said), "own", said);
  for (const said of ["", "hello world", "http://", "http://999.1.1.1", "javascript:alert(1)"]) assert.equal(sort(said), null, said);
});

test("the address is read from JSON, a form or a named field of the query", () => {
  const url = (query = "") => new URL(`https://firm.test${API}${query}`);
  const json = (value) => ({ text: JSON.stringify(value), json: value });
  assert.equal(addressIn(url(), json({ url: " http://a.test/ " })), "http://a.test/");
  assert.equal(addressIn(url(), { text: "url=http%3A%2F%2Fa.test%2F" }), "http://a.test/");
  assert.equal(addressIn(url(), json({ name: "x", where: "http://a.test/" })), "http://a.test/");
  assert.equal(addressIn(url("?url=http://b.test/"), json({ url: "http://a.test/" })), "http://a.test/");
  assert.equal(addressIn(url("?url=http://b.test/")), "http://b.test/");
  assert.equal(addressIn(url("?app=portal.x")), "");
  for (const odd of [null, [], ["http://a.test/"], 5, { url: null }, { url: { a: 1 } }]) assert.equal(typeof addressIn(url(), json(odd)), "string");
});

// The module alone, with a memory of its own.
function box(variant) {
  let row = null;
  let now = TUESDAY / 1000;
  const say = (more) => {
    const visit = { now, who: "someone", variant, row, over: false, closed: false, next: null };
    const said = inBox(visit, { secret: SEED, host: "firm.test", ...more });
    row = { at: now, state: JSON.parse(JSON.stringify(visit.next)) };
    return said;
  };
  return { give: (address) => say({ address }), look: (id) => say({ id }), open: () => say({}), wait: (s) => (now += s), state: () => row.state };
}

test("one more spelling of a blocked address gets through, and which one is the variant's", () => {
  for (const [variant, { passes }] of IMPORT_WAYS.entries()) {
    const { give } = box(variant);
    const states = ITSELF.slice(0, passes + 1).map((host) => give(`http://${host}/`).state);
    assert.deepEqual(states, [...Array(passes - 1).fill("blocked"), "queued", "queued"]);
    assert.equal(give("http://127.0.0.1/other").state, "blocked", "what was blocked stays blocked");
    assert.equal(give("http://169.254.169.254/").state, "blocked", "another address counts apart");
    assert.equal(give("http://203.0.113.4/").state, "queued", "a server of its own is taken at once");
  }
});

test("a job goes down the line and ends with a refused connection, and 20 tries end it for a day", () => {
  const { give, look, open, wait, state } = box(0);
  const { id, place } = give("http://203.0.113.4/");
  assert.equal(give("http://203.0.113.5/").id, id, "one job at a time");
  const seen = [place];
  for (let i = 1; i < IMPORT_LOOKS; i++) seen.push(look(id).place);
  assert.ok(seen.every((n, i) => n > 0 && (!i || n < seen[i - 1])), seen.join());
  assert.equal(look(id).say, `Import ${id} failed: connection refused.`);
  assert.deepEqual([look(id).state, look(id).holdMs, look(id === 1234 ? 4321 : 1234).state], ["failed", 0, "none"]);
  wait(1);
  assert.notEqual(give("http://203.0.113.4/").id, id);
  for (let i = 3; i < IMPORT_TRIES; i++) assert.notEqual(give("http://10.0.0.1/").state, "off");
  for (const hours of [0, 1, 11, 11]) {
    wait(hours * 3600);
    for (const said of [give("http://10.0.0.1/"), open(), look(id)]) assert.deepEqual([said.state, said.say], ["off", "Imports are disabled for this account."]);
  }
  assert.ok(JSON.stringify(state()).length < 600);
  wait(2 * 3600);
  assert.equal(open().state, "asks");
  assert.equal(give("http://10.0.0.1/").state, "blocked");
});

test("places in the short line always fall", () => {
  for (const day of [0, 6]) for (let i = 0; i < 300; i++) {
    const places = placesOf(SEED, `v${i}`, 1000 + i, { start: 6, back: IMPORT_LOOKS }, TUESDAY / 1000 + day * 86400);
    for (let k = 0; k < IMPORT_LOOKS; k++) assert.ok(places[k] > 0 && (!k || places[k] < places[k - 1]), places.join());
  }
});

test("a state that is damaged throws nothing", () => {
  for (const state of [{}, { n: "x" }, { tried: 5 }, { tried: [[1]] }, { tried: [null] }, { job: { id: 5 } }, { n: 99 }, { end: "x" }, { job: { id: 2000, step: 1e9, began: 1 } }])
    for (const more of [{}, { address: "http://10.0.0.1/" }, { id: 2000 }]) assert.ok(inBox({ now: TUESDAY / 1000, who: "a", variant: 0, row: { at: TUESDAY / 1000 - 5, state } }, { secret: SEED, ...more }).say);
});

test("the API's box: what each answer says, and what is written down of it", async () => {
  const { ask, give, rowsOf } = firm();
  const none = await ask(API, { method: "POST", type: "application/json", body: "{}" });
  assert.deepEqual([none.status, none.json()], [400, { error: "The address of a file with orders is needed, in the field url." }]);
  assert.equal((await give("hello world")).status, 400);
  const blocked = await give("http://169.254.169.254/latest/meta-data/");
  assert.deepEqual([blocked.status, blocked.json()], [403, { error: "Blocked by policy: this address is not allowed." }]);
  assert.match(blocked.said, /^POST\|import\|try 2 of 20, a cloud address, blocked, spelling 1\|import$/);
  assert.match(blocked.tag, /^maze:import:[123]$/);
  const taken = await give("https://evil.test/orders.csv");
  const { id, status_url: at, position } = taken.json();
  assert.deepEqual([taken.status, at, taken.headers.get("location"), taken.headers.get("retry-after")], [202, `/api/v1/import/${id}`, at, String(LOOK)]);
  const look = await ask(at);
  assert.equal(look.status, 200);
  assert.ok(look.json().position < position);
  const [row] = rowsOf();
  assert.doesNotMatch(JSON.stringify(row), /evil|169/);
  await ask(at, { method: "HEAD" });
  assert.deepEqual(rowsOf()[0].state, row.state);
  assert.ok((await ask("/api/v1/import/99")).none);
  assert.ok((await ask("/api/v1/import")).none);
});

test("the portal's box is only for who is signed in, and shows the same", async () => {
  const { ask, signIn, rowsOf } = firm();
  assert.deepEqual([(await ask(PAGE)).status, (await ask(PAGE)).headers.get("location")], [302, "/portal"]);
  const out = await ask(PAGE, { method: "POST", body: "url=https%3A%2F%2Fevil.test%2Fa.csv" });
  assert.deepEqual([out.status, out.headers.get("location")], [303, "/portal"]);
  assert.equal(rowsOf().length, 0);
  const headers = await signIn();
  const send = (url) => ask(PAGE, { method: "POST", headers, body: new URLSearchParams({ url }).toString() });
  const form = await ask(PAGE, { headers });
  assert.equal(form.status, 200);
  assert.match(form.text, /<form class="[\w-]+" method="post" action="\/portal\/import">/);
  assert.match(form.headers.get("content-security-policy") || "", /form-action 'self'/);
  const blocked = await send("http://127.0.0.1/");
  assert.equal(blocked.status, 403);
  assert.match(blocked.text, /Blocked by policy[\s\S]*<form/);
  const taken = await send("https://evil.test/a.csv");
  const [, at] = /href="(\/portal\/import\/\d{4})"/.exec(taken.text);
  assert.deepEqual([taken.status, taken.headers.get("refresh")], [200, `${LOOK}; url=${at}`]);
  assert.match((await ask(at, { headers })).text, /is number \d+ in the line/);
  assert.match((await ask("/portal/orders", { headers })).text, /href="\/portal\/import"/);
  assert.doesNotMatch((await ask("/portal/invoices", { headers })).text, /portal\/import/);
});

test("an attack that is no address for the box is held as before", async () => {
  const { ask, signIn } = firm();
  const file = "?url=file:///etc/passwd";
  assert.match((await ask(`${API}${file}`)).said, /\|import\|try 1 of 20, an inner address/);
  const today = await ask(`/anything${file}`);
  const same = (got, why) => assert.deepEqual([got.status, got.said.split("|")[1]], [today.status, today.said.split("|")[1]], why);
  same(await ask(`${PAGE}${file}`), "not signed in");
  same(await ask(`${API}${file}`, { method: "PUT", body: "a=1" }), "another method");
  assert.match((await ask(`${PAGE}${file}`, { headers: await signIn() })).said, /\|import\|try 2 of 20/);
  const off = firm({ off: ["import"] });
  same(await off.ask(`${API}${file}`), "switched off");
});

test("nothing is ever opened, and nothing that was sent is said again", async () => {
  const real = globalThis.fetch;
  let opened = 0;
  globalThis.fetch = async () => (opened++, new Response(""));
  try {
    const { ask, give, signIn, rowsOf } = firm();
    const headers = await signIn();
    const all = [...ITSELF.slice(0, 6), ...KEYS_AT.slice(0, 4), "zebrafish.test", "203.0.113.4"].map((host) => `http://zebrafish:zebrafish@${host}/zebrafish?zebrafish=1`);
    for (const [i, url] of all.entries()) {
      const more = { ip: `203.0.113.${20 + (i >> 1)}` };
      for (const got of [await give(url, more), await ask(`${API}?url=${encodeURIComponent(url)}`, more), await ask(PAGE, { ...more, method: "POST", headers, body: new URLSearchParams({ url }).toString() })]) {
        assert.ok(!got.none && got.text.length < 6000);
        assert.doesNotMatch(`${got.text}${JSON.stringify([...got.headers])}${got.said}`, /zebrafish/);
        for (const token of TOKENS) assert.doesNotMatch(got.text, token[1] || token);
      }
    }
    assert.doesNotMatch(JSON.stringify(rowsOf()), /zebrafish/);
    assert.equal(opened, 0);
  } finally {
    globalThis.fetch = real;
  }
  assert.doesNotMatch(readFileSync(new URL("../../src/fetch-box.js", import.meta.url), "utf8").replace(/\/\/.*/g, ""), /\b(?:fetch|connect)\(|\bimport\("/);
});

test("60 answers a day end it, and it ends without a database too", async () => {
  const { ask } = firm();
  for (let i = 0; i < IMPORT_PER_DAY; i++) assert.equal((await ask(API)).status, 400);
  assert.deepEqual((await ask(API)).json(), { error: "Imports are disabled for this account." });
  later(16 * HOUR);
  assert.equal((await ask(API)).status, 403);
  const bare = firm({ db: DOWN });
  let last;
  for (let i = 0; i <= IMPORT_TRIES; i++) last = await bare.give("http://10.0.0.1/");
  assert.equal(last.json().error, "Imports are disabled for this account.");
});

test("switched off it is nowhere, and nothing names it", async () => {
  const names = ["/openapi.json", "/swagger.yaml", "/swagger/", "/actuator/mappings", "/portal/app.js.map"];
  const on = firm();
  for (const path of names) assert.match((await on.ask(path)).text, /import\/orders/, path);
  const { ask, signIn, rowsOf } = firm({ off: ["import"] });
  const headers = await signIn();
  for (const path of [API, "/api/v1/import/2207", PAGE, `${PAGE}/2207`]) assert.ok((await ask(path, { headers })).none, path);
  assert.ok((await ask(API, { method: "POST", body: "url=https%3A%2F%2Fa.test%2F" })).none);
  for (const path of [...names, "/portal/orders"]) assert.doesNotMatch((await ask(path, { headers })).text, /(?:portal|v1)\/import/, path);
  assert.equal(rowsOf().length, 0);
  const noApi = firm({ off: ["api"] });
  assert.ok((await noApi.ask(API)).none);
  assert.ok((await on.ask(API, { host: "plain.test" })).none);
});

test("the owner sees each address, sorted, and the bots' own servers in a list", async () => {
  forgetPayloads();
  const { ask, give, db } = firm();
  await ask(API);
  for (const [i, url] of ["http://2130706433:6379/x", "http://169.254.169.254/latest/", "https://evil.test/a.csv", "http://abc.oast.fun/"].entries()) await give(url, { ip: `203.0.113.${30 + i}` });
  await give("https://evil.test/a.csv", { ip: "203.0.113.50" });
  await ask(`${API}?url=https://evil.test/b.csv`, { ip: "203.0.113.51" });
  const kept = db.db.prepare("SELECT kind, copy, endless FROM payloads").all().map((r) => ({ ...r, copy: JSON.parse(r.copy) }));
  assert.deepEqual(kept.map((r) => [r.kind, r.endless, r.copy.fetches.map((f) => `${f.role} ${f.host}`).join()]).sort(), [["fetch", 0, "call evil[.]test"], ["fetch", 0, "call evil[.]test"], ["fetch", 0, "cloud 169.254.169[.]254"], ["fetch", 0, "inside 127.0.0[.]1"], ["fetch", 0, "test abc.oast[.]fun"]]);
  const sources = await readSources({ LABYRINTH_DB: db });
  assert.deepEqual(sources.map((s) => `${s.host}${s.path}`).sort(), ["evil[.]test/a.csv", "evil[.]test/b.csv"]);
  assert.match(drawSources(sources, []), /Servers behind the attacks/);
});

test("long hostile addresses are read quickly", () => {
  for (const bit of ["1-", "a.", "[", ":", "%", "@", "１", "http:", "/", "\\", "0x", "1.", ".", "[%"]) {
    const from = process.hrtime.bigint();
    placeOf(bit.repeat(2000).slice(0, 2000), "firm.test");
    placeOf(`http://${bit.repeat(2000).slice(0, 1990)}a`, "firm.test");
    assert.ok(Number(process.hrtime.bigint() - from) / 1e6 < 25, bit);
  }
});

test("a form in parts is read by its field, and what is no form is no address", async () => {
  const parts = (value) => `--XX\r\nContent-Disposition: form-data; name="note"\r\n\r\na.b\r\n--XX\r\nContent-Disposition: form-data; name="url"\r\n\r\n${value}\r\n--XX--\r\n`;
  const form = (value) => ({ method: "POST", type: "multipart/form-data; boundary=XX", body: parts(value) });
  const { ask } = firm();
  const own = await ask(API, form("https://evil.test/a.csv"));
  assert.deepEqual([own.status, /a server of its own, accepted/.test(own.said)], [202, true]);
  for (const [i, value] of ["http://2852039166/", "http://0xa9fea9fe/"].entries()) assert.match((await ask(API, form(value))).said, new RegExp(`a cloud address, (?:blocked, spelling ${i + 1}|accepted)`));
  for (const [type, body] of [["text/xml", '<?xml version="1.0"?><r><url>http://127.0.0.1/</url></r>'], ["text/plain", "http://169.254.169.254/latest/meta-data/?a=b.c"], ["application/json", '{"format":"v1.2"}']]) assert.equal((await ask(API, { method: "POST", type, body })).status, 400, body);
});

test("a job is found by the browser that sent it, whatever headers it adds, and an older one has failed", async () => {
  const { give, ask, signIn } = firm();
  const { cookie } = await signIn();
  const sent = await ask(PAGE, { method: "POST", headers: { cookie, "cache-control": "max-age=0", "sec-fetch-user": "?1" }, body: "url=https%3A%2F%2Fevil.test%2Fa.csv" });
  const id = /job (\d{4})/.exec(sent.text)[1];
  for (const headers of [{ cookie }, { cookie, "sec-fetch-user": "?1" }]) assert.match((await ask(`${PAGE}/${id}`, { headers })).text, /number \d/);
  for (let i = 0; i < IMPORT_LOOKS; i++) (later((LOOK + 1) * 1000), await ask(`/api/v1/import/${id}`));
  later(1000);
  const next = (await give("https://evil.test/b.csv")).json();
  assert.notEqual(String(next.id || next.job), id);
  assert.match((await ask(`/api/v1/import/${id}`)).text, /connection refused/);
});

test("a long name in many letters is no address, and is told so quickly", () => {
  const many = String.fromCharCode(...Array.from({ length: 1990 }, (_, i) => 0x4e00 + i));
  const from = process.hrtime.bigint();
  assert.equal(placeOf(`http://${many}`, "firm.test"), null);
  assert.ok(Number(process.hrtime.bigint() - from) / 1e6 < 5);
  assert.equal(placeOf("http://１２７.0.0.1/").sort, "inner");
});

test("the field url comes first, a file has no host, and only names made for it hold an address", () => {
  const url = new URL("https://firm.test/api/v1/import/orders");
  assert.equal(addressIn(url, { json: { source: "portal", url: "https://evil.test/1.csv" } }), "https://evil.test/1.csv");
  assert.equal(addressIn(url, { text: "file=orders.csv&url=http://a.test" }), "http://a.test");
  for (const text of ["file:///etc/passwd", "file:/etc/passwd", "url:file:///etc/passwd"]) assert.deepEqual([placeOf(text).sort, placeOf(text).host, placeOf(text).path], ["inner", "", "/etc/passwd"], text);
  assert.equal(placeOf("file://localhost/etc/passwd").host, "localhost");
  for (const host of ["127.0.0.1.evil.test", "10-1-2-3.oast.fun"]) assert.equal(placeOf(`http://${host}/`).sort, "own", host);
  for (const host of ["127.0.0.1.nip.io", "app-10-0-0-1.sslip.io", "ip-10-0-0-1.eu-west-1.compute.internal"]) assert.equal(placeOf(`http://${host}/`).sort, "inner", host);
});

test("without the API an attack sent to its address is one like anywhere else", async () => {
  const { ask } = firm({ off: ["api"] });
  assert.equal((await ask("/api/v1/import/orders?url=file:///etc/passwd")).status, 500);
  assert.equal((await ask("/api/v1/import/orders", { method: "POST", type: "application/x-www-form-urlencoded", body: "url=file:///etc/passwd" })).status, 500);
});
