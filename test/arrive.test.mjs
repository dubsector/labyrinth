// Asking about a bot as it arrives: once, only when switched on, never the
// owner's address, never too many, and the answers end up with the others.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ARRIVE, answersHeld, arrived, arrivedToday, forget } from "../src/arrive.js";
import { askedToday, lookUp, OUTSIDE_LIMITS } from "../src/outside.js";
import { bot } from "../src/bot.js";
import { labyrinthFetch } from "../src/index.js";
import { dashboardPages, KEYS } from "../src/store.js";

const NOW = Date.now();
const EVIL = '"><img src=x>';
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: (list) => Promise.all(list.map((s) => s.run())) };
}
function world({ on = { shodan: true, abuse: true }, db = d1(), more = {}, rows = [] } = {}) {
  const store = new Map([[KEYS.outside, JSON.stringify({ v: 1, ...on })]]);
  const w = { asked: [], reads: 0, down: "", store };
  w.env = {
    LABYRINTH_ROLE: "dashboard", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", ABUSEIPDB_API_KEY: "SECRET", LABYRINTH_IGNORE_IPS: "192.0.2.200", LABYRINTH_DB: db, ...more,
    LABYRINTH_KV: { get: async (k, how) => (w.reads++, store.has(k) ? (how ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) },
  };
  w.fetch = async (url) => {
    const { host } = new URL(url);
    if (host === "api.cloudflare.com") return Response.json({ data: rows.map((ip) => ({ ip, n: 2 })) });
    if (host === "cloudflare-dns.com") return Response.json({});
    w.asked.push(String(url));
    if (host === w.down) return new Response("", { status: 500 });
    return Response.json(host === "api.abuseipdb.com" ? { data: { abuseConfidenceScore: 90, totalReports: 5, numDistinctUsers: 4, usageType: EVIL } } : { ports: [22], tags: [EVIL, "scanner"] });
  };
  w.run = async (task) => {
    const real = globalThis.fetch;
    globalThis.fetch = w.fetch;
    try {
      return await task();
    } finally {
      globalThis.fetch = real;
    }
  };
  return w;
}
beforeEach(forget);

test("a new bot is asked about once, whichever copy of the Worker sees it", async () => {
  const w = world();
  await w.run(async () => {
    assert.equal(await arrived(w.env, "192.0.2.7"), "asked");
    assert.equal(await arrived(w.env, "192.0.2.7"), "skipped");
    forget();
    assert.equal(await arrived(w.env, "192.0.2.7"), "not now");
    forget();
    await Promise.all(Array.from({ length: 5 }, () => (forget(), arrived(w.env, "192.0.2.8"))));
  });
  assert.equal(w.asked.length, 4);
  assert.ok(w.asked.every((url) => !url.includes("SECRET")));
  // After three days it is somebody new.
  forget();
  await w.run(async () => assert.equal(await arrived(w.env, "192.0.2.7", { now: NOW + 4 * 86400000 }), "asked"));
});

test("nobody is asked when it is off, for the owner, or without a database", async () => {
  for (const [how, ip] of [[{ on: {} }, "192.0.2.7"], [{}, "192.0.2.200"], [{}, EVIL], [{}, ""], [{ more: { LABYRINTH_DB: undefined } }, "192.0.2.7"], [{ on: { abuse: true }, more: { ABUSEIPDB_API_KEY: "" } }, "192.0.2.7"]]) {
    forget();
    const w = world(how);
    await w.run(() => arrived(w.env, ip));
    assert.equal(w.asked.length, 0, JSON.stringify(how) + ip);
  }
});

test("somebody with many addresses cannot make it ask without end", async () => {
  const w = world({ on: { shodan: true } });
  const at = (i) => `198.51.${Math.floor(i / 250)}.${(i % 250) + 1}`;
  await w.run(async () => {
    for (let i = 0; i < 50; i++) await arrived(w.env, at(i), { now: NOW });
    assert.equal(w.asked.length, ARRIVE.perMinute);
    // Many copies of the Worker, each with a minute of its own.
    for (let i = 50; i < 500; i++) {
      if (i % 10 === 0) forget();
      await arrived(w.env, at(i), { now: NOW });
    }
    assert.equal(w.asked.length, ARRIVE.perDay);
    assert.equal(await arrived(w.env, "203.0.113.1", { now: NOW }), "enough for today");
  });
  assert.equal(await arrivedToday(w.env, NOW), ARRIVE.perDay);
  // What is left of the day's number is all the hourly run and the button have.
  const room = OUTSIDE_LIMITS.perDay - ARRIVE.perDay;
  assert.ok(room > 0);
  assert.equal(await askedToday(w.env), ARRIVE.perDay);
});

test("the hourly run puts the answers with the others, and asks only who is missing", async () => {
  const w = world({ rows: ["192.0.2.7", "192.0.2.9"] });
  await w.run(async () => {
    await arrived(w.env, "192.0.2.7");
    w.asked.length = 0;
    await lookUp(w.env, { retries: 0 });
  });
  assert.ok(w.asked.length === 2 && w.asked.every((url) => url.includes("192.0.2.9")), String(w.asked));
  const { ips } = JSON.parse(w.store.get(KEYS.others));
  assert.deepEqual([ips["192.0.2.7"].abuse.score, ips["192.0.2.7"].shodan.tags], [90, ["scanner"]]);
  assert.deepEqual(await answersHeld(w.env), {});
  // Switched off since: what was said goes.
  forget();
  const off = world();
  await off.run(async () => {
    await arrived(off.env, "192.0.2.7");
    off.store.set(KEYS.outside, JSON.stringify({ v: 1, shodan: true }));
    await lookUp(off.env, { retries: 0 });
  });
  assert.deepEqual(Object.keys(JSON.parse(off.store.get(KEYS.others)).ips["192.0.2.7"]), ["shodan"]);
  assert.deepEqual(await answersHeld(off.env), {});
});

test("who did not answer is left to the hourly run", async () => {
  const w = world({ rows: ["192.0.2.7"] });
  w.down = "api.abuseipdb.com";
  await w.run(async () => {
    assert.equal(await arrived(w.env, "192.0.2.7"), "asked, and not all answered");
    w.down = "";
    w.asked.length = 0;
    await lookUp(w.env, { retries: 0 });
  });
  assert.deepEqual(w.asked.map((url) => new URL(url).host), ["api.abuseipdb.com"]);
});

test("the bot's page shows the answers at once, and as text", async () => {
  const w = world({ rows: ["192.0.2.7"] });
  const url = new URL("https://lab.test/bot?ip=192.0.2.7");
  const html = await w.run(async () => {
    await arrived(w.env, "192.0.2.7");
    return (await bot(new Request(url), w.env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@s.test", exp: 9e9 }, token: "t" })).text();
  });
  assert.ok(html.includes("AbuseIPDB") && /Reported 5 times by 4 people/.test(html));
  assert.ok(!html.includes("<img src=x"));
});

test("a trapped request sets it off, and is not held up by it", async () => {
  const w = world();
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p), passThroughOnException() {} };
  const hit = (env, ip) => labyrinthFetch(new Request("https://site.test/.env", { headers: { "cf-connecting-ip": ip, "user-agent": "x/1" } }), { ...env, LABYRINTH_MAX_DELAY_MS: "1", LABYRINTH_MIN_DELAY_MS: "1" }, ctx);
  await w.run(async () => {
    const res = await hit(w.env, "192.0.2.7");
    assert.equal(res.status, 200);
    await res.text();
    await hit({ ...w.env, LABYRINTH_ROLE: "" }, "192.0.2.8").then((r) => r.text());
    await hit(w.env, "192.0.2.200").then((r) => r.text());
    await Promise.allSettled(waits);
  });
  assert.deepEqual([...new Set(w.asked.map((u) => /192\.0\.2\.\d+/.exec(u)[0]))], ["192.0.2.7"]);
});
