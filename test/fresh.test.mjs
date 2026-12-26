// One press is enough: what was just saved is what is read next, and "Look up
// now" goes on by itself until nothing is waiting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withFresh } from "../src/fresh.js";
import { lookUp, OUTSIDE_LIMITS } from "../src/outside.js";
import { settings, LOOK_JS } from "../src/settings.js";
import { dashboardPages, KEYS } from "../src/store.js";

// D1, as far as it is used here.
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: () => db.prepare(text).run(...args),
  });
  return { db, prepare, batch: async (list) => list.map((s) => s.run()) };
}
// KV that goes on giving out what it held at the start, as it may for a minute.
function oldKv(docs = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  const first = new Map(store);
  return { store, get: async (key, how) => (first.has(key) ? (how ? JSON.parse(first.get(key)) : first.get(key)) : null), put: async (key, text) => void store.set(key, text) };
}

test("what was just saved is read back, by another request too", async () => {
  for (const db of [d1(), null]) {
    const kv = oldKv({ a: { n: 1 }, b: { n: 7 } });
    const env = { LABYRINTH_KV: kv, ...(db ? { LABYRINTH_DB: db } : {}), OTHER: 5 };
    assert.deepEqual(await withFresh(env).LABYRINTH_KV.get("a", { type: "json" }), { n: 1 });
    await withFresh(env).LABYRINTH_KV.put("a", '{"n":2}');
    const next = withFresh(env);
    assert.equal(next.OTHER, 5);
    assert.deepEqual([await next.LABYRINTH_KV.get("a", { type: "json" }), await next.LABYRINTH_KV.get("a"), await next.LABYRINTH_KV.get("b", { type: "json" })], [{ n: 2 }, '{"n":2}', { n: 7 }]);
    assert.equal(kv.store.get("a"), '{"n":2}', "KV has it as well, for the sites");
  }
});

test("after a few minutes KV is believed again, and old copies are cleared away", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  const env = { LABYRINTH_KV: oldKv({ a: { n: 1 } }), LABYRINTH_DB: d1() };
  await withFresh(env).LABYRINTH_KV.put("a", '{"n":2}');
  t.mock.timers.tick(11 * 60000);
  assert.deepEqual(await withFresh(env).LABYRINTH_KV.get("a", { type: "json" }), { n: 1 });
  await withFresh(env).LABYRINTH_KV.put("b", "{}");
  assert.deepEqual(env.LABYRINTH_DB.db.prepare("SELECT name FROM fresh").all().map((r) => r.name), ["b"]);
});

test("a database that fails changes nothing, and what KV refuses is not saved", async () => {
  const broken = { prepare: () => { throw new Error("down"); }, batch: async () => { throw new Error("down"); } };
  const kv = oldKv({ a: { n: 1 } });
  const { LABYRINTH_KV } = withFresh({ LABYRINTH_KV: kv, LABYRINTH_DB: broken });
  await LABYRINTH_KV.put("a", '{"n":2}');
  assert.deepEqual([await LABYRINTH_KV.get("a", { type: "json" }), kv.store.get("a")], [{ n: 1 }, '{"n":2}']);
  const env = { LABYRINTH_KV: { ...kv, put: async () => { throw new Error("full"); } }, LABYRINTH_DB: d1() };
  await assert.rejects(withFresh(env).LABYRINTH_KV.put("a", '{"n":3}'), /full/);
  assert.deepEqual(await withFresh(env).LABYRINTH_KV.get("a", { type: "json" }), { n: 1 });
  assert.equal(withFresh({}).LABYRINTH_KV, undefined);
});

// The whole press: the page's own script against the page's own answers.
async function press({ ips, down = () => 0, on = { shodan: true, abuse: true }, asked = 0, kinds = "bots", names = [], lists = false }) {
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", ABUSEIPDB_API_KEY: "SECRET", LABYRINTH_DB: d1(), LABYRINTH_KV: oldKv({ [KEYS.outside]: { v: 1, ...on }, [KEYS.others]: { v: 1, day: new Date().toISOString().slice(0, 10), asked, ips: {} } }) };
  const said = [];
  const outside = [];
  let most = 0;
  const service = async (url, init = {}) => {
    const { host } = new URL(url);
    if (host === "api.cloudflare.com") return Response.json({ data: ips.map((ip) => ({ ip, n: 1, first: Math.floor(Date.now() / 1000) - 9, last: Math.floor(Date.now() / 1000) })) });
    if (lists === "no tor" && /torproject/.test(host)) return new Response("", { status: 403 });
    if (lists && /torproject|spamhaus/.test(host)) return new Response(/torproject/.test(host) ? `${many(60).join("\n")}\n` : /v4/.test(url) ? Array.from({ length: 60 }, (_, i) => `{"cidr":"10.${i}.0.0/16"}`).join("\n") : '{"cidr":"2001:db8::/32"}');
    outside.push(url);
    const status = down(host, url, outside.length);
    if (status) return new Response("", { status });
    return Response.json(host.includes("abuse") ? { data: { abuseConfidenceScore: 1, totalReports: 1 } } : { ports: [22] });
  };
  const real = globalThis.fetch;
  globalThis.fetch = service;
  const out = { set textContent(text) { said.push(text); }, className: "" };
  const button = { disabled: false };
  let submit;
  const line = { textContent: "9 bots waiting.", className: "wait" };
  const form = { dataset: { look: kinds, lists: "drop tor", asks: "Shodan and AbuseIPDB" }, querySelector: (what) => (what === "button" ? button : out), getAttribute: () => "/settings", addEventListener: (_, then) => (submit = then) };
  const page = async (path, { body }) => {
    if (body.get("step") === "names") return Response.json(names.shift());
    const before = outside.length;
    const url = new URL("https://lab.test/settings");
    const res = await settings(new Request(url), withFresh(env), { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "t", form: body });
    most = Math.max(most, outside.length - before);
    return res;
  };
  try {
    new Function("document", "fetch", "FormData", LOOK_JS)({ querySelectorAll: () => [form], getElementById: () => line }, page, function () { return [["do", "look"], ["token", "t"]]; });
    await submit({ preventDefault() {} });
  } finally {
    globalThis.fetch = real;
  }
  return { said, last: said.at(-1), cls: out.className, outside, most, line: `${line.className}|${line.textContent}`, saved: JSON.parse(env.LABYRINTH_KV.store.get(KEYS.others)), button };
}
const many = (n) => Array.from({ length: n }, (_, i) => `198.51.${100 + Math.floor(i / 250)}.${(i % 250) + 1}`);

test("one press looks up all that wait, though KV is a minute behind", async () => {
  const { said, last, cls, outside, saved, most, button, line } = await press({ ips: many(42) });
  assert.equal(line, "wait|42 bots waiting.", "no list was compared");
  assert.deepEqual(said, ["Looking for addresses that are waiting...", "Looked up 15 of 42...", "Looked up 30 of 42...", "Looked up 42 bots at Shodan and AbuseIPDB. The answers are on each bot's page."]);
  assert.deepEqual([last === said.at(-1), cls, button.disabled], [true, "result good", false]);
  assert.equal(outside.length, 84, "nobody was asked about the same address twice");
  assert.equal(Object.keys(saved.ips).length, 42);
  assert.ok(Object.values(saved.ips).every((e) => e.shodan && e.abuse));
  assert.ok(most <= 45, "within what one request may ask");
  assert.match((await press({ ips: [] })).last, /Nothing is waiting/);
});

test("it stops at the daily limit, and says so", async () => {
  const { last, saved } = await press({ ips: many(42), asked: OUTSIDE_LIMITS.perDay - 20 });
  assert.match(last, /^Looked up 20 of 42 bots at Shodan and AbuseIPDB\. That is enough for today/);
  assert.equal(saved.asked, OUTSIDE_LIMITS.perDay);
});

test("a service that refuses is named, and the other one still finishes", async () => {
  const { last, saved, outside, most } = await press({ ips: many(42), down: (host) => (host.includes("abuse") ? 429 : 0) });
  assert.match(last, /Some answers are missing: AbuseIPDB has had enough questions for now\. Try again later\./);
  assert.equal(Object.values(saved.ips).filter((e) => e.shodan).length, 42);
  assert.ok(outside.filter((url) => url.includes("abuse")).length <= 30, "left alone after two rounds");
  assert.ok(most <= 45);
  const none = await press({ ips: many(42), down: () => 503 });
  assert.match(none.last, /^Looked up 0 of 42 bots at Shodan and AbuseIPDB\. Some answers are missing/);
  assert.ok(none.outside.length <= 90 && none.most <= 45);
});

test("one address that never gets an answer does not go on for ever", async () => {
  const { last, outside } = await press({ ips: many(42), down: (host, url) => (url.endsWith("198.51.100.3") ? 500 : 0) });
  assert.match(last, /^Looked up 41 of 42 bots at Shodan and AbuseIPDB\. Some answers are missing/);
  assert.ok(outside.length < 110, String(outside.length));
});

test("a fault is tried once more, a refusal is not", async () => {
  const once = await press({ ips: many(1), down: (host, url, n) => (n === 1 ? 502 : 0) });
  assert.match(once.last, /^Looked up 1 bot at Shodan and AbuseIPDB\. The answers/);
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: oldKv({ [KEYS.outside]: { shodan: true } }) };
  for (const [status, retries, times] of [[429, 8, 1], [500, 8, 2], [500, 0, 1]]) {
    let asked = 0;
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => (url.includes("cloudflare") ? Response.json({ data: [{ ip: "192.0.2.7", n: 1 }] }) : (asked++, new Response("", { status })));
    try {
      assert.deepEqual((await lookUp(env, { retries })).down, ["shodan"]);
    } finally {
      globalThis.fetch = real;
    }
    assert.equal(asked, times);
  }
});

test("the lists are part of the press, and it says what came of it", async () => {
  const both = await press({ ips: [...many(2), "10.3.0.9", "192.0.2.1"], kinds: "bots lists", lists: true });
  assert.equal(both.last, "Looked up 4 bots at Shodan and AbuseIPDB. Compared 4 bots with Spamhaus and Tor: 3 new badges. The answers are on each bot's page.");
  assert.equal(both.line, "|Nothing is waiting.", "said without a reload");
  const only = await press({ ips: ["192.0.2.1"], kinds: "lists", lists: true });
  assert.equal(only.last, "Compared 1 bot with Spamhaus and Tor: no new badges. The answers are on each bot's page.");
  assert.match((await press({ ips: many(1), kinds: "bots lists" })).last, /^Looked up 1 bot at Shodan and AbuseIPDB\. The lists of Tor and Spamhaus did not come\. That is tried again within the hour\.$/);
  assert.match((await press({ ips: ["10.3.0.9"], kinds: "lists", lists: "no tor" })).last, /^Compared 1 bot with Spamhaus: 1 new badge\. The list of Tor did not come\./);
});

test("after the addresses come the names, a few at a time, and what went wrong is said", async () => {
  const both = await press({ ips: many(2), kinds: "bots names", names: [{ asked: 4, left: 1, error: "" }, { asked: 1, left: 0, error: "" }] });
  assert.equal(both.last, "Looked up 2 bots at Shodan and AbuseIPDB. Claude looked up 5 names. The answers are on each bot's page.");
  const only = await press({ ips: many(2), kinds: "names", names: [{ asked: 0, left: 0, error: "" }] });
  assert.deepEqual([only.last, only.outside.length], ["Nothing is waiting: everything has been looked up.", 0]);
  const enough = await press({ ips: [], kinds: "names", names: [{ asked: 0, left: 0, error: "That is enough for Claude today." }] });
  assert.equal(enough.last, "That is enough for Claude today.");
  assert.equal(enough.button.disabled, false);
});
