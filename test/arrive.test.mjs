// Asking about a bot as it arrives: once, only when switched on, never the
// owner's address, never too many, and the answers end up with the others.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readBadges, relist, compare } from "../src/badges.js";
import { ARRIVE, answersHeld, arrived, arrivedToday, forget } from "../src/arrive.js";
import { askedToday, lookUp, lookups, OUTSIDE_LIMITS } from "../src/outside.js";
import { bot } from "../src/bot.js";
import { forgetMakers, noteKnown, readKnown, verdictsOf } from "../src/known.js";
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
beforeEach(() => (forget(), forgetMakers()));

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
  // One that comes back a day later is asked about again, even by the same copy.
  await w.run(async () => {
    await arrived(w.env, "192.0.2.7", { now: NOW });
    assert.equal(await arrived(w.env, "192.0.2.7", { now: NOW + 23 * 3600000 }), new Date(NOW).getUTCHours() ? "not now" : "skipped");
    forget();
    assert.equal(await arrived(w.env, "192.0.2.7", { now: NOW + 25 * 3600000 }), "asked");
  });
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
    for (let i = 50; i < 750; i++) {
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

const LISTS = (at = Math.floor(NOW / 1000)) => ({ tor: { at, ips: ["192.0.2.7", "2001:db8:5::1"] }, drop: { at, of: "(c)", four: [[3221225984, 3221226111]], six: [["42540766411282592856903984951653826560" , 80]] } });
const keep = (w, lists) => Object.entries(lists).forEach(([what, list]) => w.store.set(`${KEYS.lists}/${what}`, JSON.stringify(list)));

test("a new bot gets its badges as it arrives, from the lists that are kept, and nobody is asked", async () => {
  const w = world({ on: {} });
  keep(w, LISTS());
  await w.run(async () => {
    for (const ip of ["192.0.2.7", "192.0.2.250", "198.51.100.1"]) assert.equal(await arrived(w.env, ip), "asked");
    const { reads } = w;
    assert.equal(await arrived(w.env, "192.0.2.7"), "skipped");
    assert.equal(w.reads, reads, "its next request costs nothing");
    const { ips, one } = await readBadges(w.env);
    assert.deepEqual([Object.fromEntries(Object.entries(ips).map(([ip, [marks]]) => [ip, marks])), Object.keys(one).length], [{ "192.0.2.7": 3 }, 3]);
    // Switched off, its mark is not shown, and does not come back with the switch.
    w.store.set(KEYS.outside, JSON.stringify({ v: 1, tor: false }));
    assert.equal((await readBadges(w.env)).ips["192.0.2.7"][0], 2);
    await relist(w.env);
    w.store.set(KEYS.outside, JSON.stringify({ v: 1 }));
    assert.deepEqual((await readBadges(w.env)).ips, {});
  });
  assert.equal(w.asked.length, 0);
});

test("without a list, or with an old one, the comparing is left to the hourly run", async () => {
  for (const lists of [null, LISTS(1), { tor: LISTS().tor }]) {
    forget();
    const w = world();
    keep(w, lists || {});
    await w.run(async () => assert.equal(await arrived(w.env, "192.0.2.7"), "asked"));
    assert.deepEqual([w.asked.length, (await readBadges(w.env)).one], [2, {}]);
  }
  // Every list off, and no service on: nothing to do at all.
  forget();
  const off = world({ on: {}, more: { LABYRINTH_LISTS_OFF: "1" } });
  assert.equal(await arrived(off.env, "192.0.2.7"), "switched off");
  assert.equal(await compare(off.env), null);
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
    // A site with a Worker of its own does the same, if it has the database.
    await hit({ ...w.env, LABYRINTH_ROLE: "" }, "192.0.2.8").then((r) => r.text());
    await hit({ ...w.env, LABYRINTH_ROLE: "", LABYRINTH_DB: undefined }, "192.0.2.9").then((r) => r.text());
    await hit(w.env, "192.0.2.200").then((r) => r.text());
    await Promise.allSettled(waits);
  });
  assert.deepEqual([...new Set(w.asked.map((u) => /192\.0\.2\.\d+/.exec(u)[0]))].sort(), ["192.0.2.7", "192.0.2.8"]);
});

test("what a site's own Worker has no key for is asked by the hourly run", async () => {
  const w = world({ rows: ["192.0.2.7"] });
  await w.run(async () => {
    await arrived({ ...w.env, LABYRINTH_ROLE: "", ABUSEIPDB_API_KEY: undefined }, "192.0.2.7");
    assert.ok(!w.asked.some((u) => u.includes("abuseipdb")));
    w.asked.length = 0;
    await lookUp(w.env, { retries: 0 });
  });
  assert.deepEqual(w.asked.map((u) => new URL(u).host), ["api.abuseipdb.com"]);
});

test("a site without the key has the dashboard's Worker ask, and gets the answer alone", async () => {
  const w = world();
  const tied = (more = {}) => ({ ...w.env, ABUSEIPDB_API_KEY: undefined, LABYRINTH_LOOKUPS: { fetch: (url, init) => lookups.fetch(new Request(url, init), { ...w.env, ...more }) } });
  await w.run(async () => {
    assert.equal(await arrived(tied(), "192.0.2.7"), "asked");
    assert.equal(w.asked.length, 2);
    const { shodan, abuse } = (await answersHeld(w.env))["192.0.2.7"];
    assert.deepEqual([shodan.ports, abuse.score, Object.keys(abuse)], [[22], 90, ["at", "score", "reports", "people", "last", "usage", "isp", "country"]]);
    // Without an answer the rest is kept, and the hourly run asks again.
    for (const [ip, more] of [["192.0.2.8", { ABUSEIPDB_API_KEY: "" }], ["192.0.2.9", { LABYRINTH_IGNORE_IPS: "192.0.2.9" }]]) {
      forget();
      assert.equal(await arrived(tied(more), ip), "asked, and not all answered");
      assert.deepEqual(Object.keys((await answersHeld(w.env))[ip]), ["shodan"]);
    }
    // Not tied, it goes as before.
    forget();
    w.asked.length = 0;
    await arrived({ ...w.env, ABUSEIPDB_API_KEY: undefined }, "192.0.2.10");
    assert.equal(w.asked.length, 1);
    // What is no address, or switched off, is not asked about.
    w.asked.length = 0;
    const say = async (body, method = "POST") => (await lookups.fetch(new Request("https://lookups/", { method, ...(method === "POST" ? { body } : {}) }), w.env)).status;
    assert.deepEqual([await say(EVIL), await say(""), await say("", "GET"), await say("192.0.2.200")], [400, 400, 400, 400]);
    w.store.set(KEYS.outside, JSON.stringify({ v: 1, shodan: true }));
    assert.equal(await say("192.0.2.7"), 400);
    assert.equal(w.asked.length, 0);
  });
});

test("the limits stay under what the services allow", () => {
  assert.ok(ARRIVE.perDay < OUTSIDE_LIMITS.perDay && OUTSIDE_LIMITS.perDay < 1000);
});

// What a bot says it is, checked as it comes. names: what an address is called, back:
// where that name leads.
const GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const CLAUDE = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)";
function claimant({ names = {}, back = {}, lists = null, down = false } = {}) {
  const w = world({ on: {} });
  if (lists) w.store.set(KEYS.makers, JSON.stringify({ v: 1, lists }));
  const plain = w.fetch;
  w.dns = 0;
  w.fetch = async (url) => {
    const at = new URL(url);
    if (at.host !== "cloudflare-dns.com") return plain(url);
    w.dns++;
    if (down) return new Response("", { status: 503 });
    const found = (at.searchParams.get("type") === "PTR" ? names : back)[at.searchParams.get("name")];
    return Response.json({ Status: found ? 0 : 3, Answer: found ? [{ data: found }] : undefined });
  };
  w.said = async (ip) => {
    const bot = (await readKnown(w.env))?.bots.find((b) => Object.hasOwn(b.ips, ip));
    return bot ? [bot.name, bot.ips[ip][0], bot.ips[ip][2]] : null;
  };
  return w;
}
const GOOGLE_LISTS = (ranges, at = NOW / 1000 - 60) => Object.fromEntries(["googlebot", "special-crawlers"].map((n) => [`https://developers.google.com/static/search/apis/ipranges/${n}.json`, { at, ranges }]));

test("a bot is what it says when its network is its maker's own, and nobody is asked", async () => {
  const w = claimant();
  await w.run(() => arrived(w.env, "192.0.2.7", { ua: CLAUDE, org: "Anthropic, PBC" }));
  assert.deepEqual([await w.said("192.0.2.7"), w.dns, w.asked.length], [["Anthropic", "real", "owner"], 0, 0]);
  await w.run(() => arrived(w.env, "192.0.2.8", { ua: CLAUDE, org: "Not Anthropic Hosting" }));
  assert.notEqual((await w.said("192.0.2.8"))[1], "real");
  // Google rents its network out, so being in it proves nothing.
  await w.run(() => arrived(w.env, "192.0.2.9", { ua: GOOGLE, org: "Google LLC" }));
  assert.notEqual((await w.said("192.0.2.9"))[1], "real");
});

test("a false claim is only called one when every list was at hand", async () => {
  const w = claimant({ lists: GOOGLE_LISTS(["198.51.100.0/24"]) });
  await w.run(async () => {
    await arrived(w.env, "198.51.100.5", { ua: GOOGLE });
    await arrived(w.env, "192.0.2.7", { ua: GOOGLE, org: "A Hoster" });
  });
  assert.deepEqual([await w.said("198.51.100.5"), await w.said("192.0.2.7")], [["Google", "real", "list"], ["Google", "fake", ""]]);
  assert.deepEqual(verdictsOf(await readKnown(w.env)).get("192.0.2.7"), { name: "Google", verdict: "fake" });
  forgetMakers();
  for (const how of [{}, { lists: GOOGLE_LISTS(["198.51.100.0/24"]), down: true }]) {
    forget();
    const unsure = claimant(how);
    await unsure.run(() => arrived(unsure.env, "192.0.2.7", { ua: GOOGLE }));
    assert.deepEqual(await unsure.said("192.0.2.7"), ["Google", "", ""]);
    forgetMakers();
  }
});

test("a maker nobody has heard of proves itself by name, and a look-alike is only itself", async () => {
  const w = claimant({
    names: { "7.2.0.192.in-addr.arpa": "crawl-1.probe.example.", "8.2.0.192.in-addr.arpa": "crawl-2.probe.example.", "9.2.0.192.in-addr.arpa": "a.anthropic-ai.example." },
    back: { "crawl-1.probe.example": "192.0.2.7", "crawl-2.probe.example": "203.0.113.1", "a.anthropic-ai.example": "192.0.2.9" },
  });
  await w.run(async () => {
    for (const ip of ["192.0.2.7", "192.0.2.8"]) await arrived(w.env, ip, { ua: "NewBot/1.0; +https://www.probe.example/bot" });
    await arrived(w.env, "192.0.2.9", { ua: "NewBot/1.0; +x@anthropic-ai.example" });
    await arrived(w.env, "192.0.2.10", { ua: "curl/8" });
  });
  assert.deepEqual([await w.said("192.0.2.7"), await w.said("192.0.2.8"), await w.said("192.0.2.9"), await w.said("192.0.2.10")], [["probe.example", "real", "name"], ["probe.example", "open", ""], ["anthropic-ai.example", "real", "name"], null]);
});

test("the hourly run takes over what was found on arrival, and keeps the lists for the next one", async () => {
  const w = claimant();
  await w.run(() => arrived(w.env, "192.0.2.7", { ua: CLAUDE, org: "Anthropic, PBC" }));
  const plain = w.fetch;
  w.fetch = async (url) => {
    if (new URL(url).host === "api.cloudflare.com") return Response.json({ data: [{ ip: "192.0.2.7", ua: CLAUDE, org: "", n: 4, ms: 9, last: NOW / 1000 }] });
    return new URL(url).host === "cloudflare-dns.com" ? plain(url) : Response.json({ prefixes: [{ ipv4Prefix: "198.51.100.0/24" }] });
  };
  const midnight = NOW - (NOW % 86400000) + 86400000;
  await w.run(() => noteKnown(w.env, { now: midnight }));
  const doc = JSON.parse(w.store.get(KEYS.known));
  assert.deepEqual([doc.bots[0].ips["192.0.2.7"][0], doc.bots[0].ips["192.0.2.7"][2], w.dns], ["real", "owner", 0]);
  assert.equal(Object.keys(JSON.parse(w.store.get(KEYS.makers)).lists).length, 3);
});
