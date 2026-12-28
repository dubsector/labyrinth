// The address of whoever is signed in stays out of everything (src/mine.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { KEYS, isIgnored, ignoredIps, withoutIgnored, netOf, prefixesOf, normalizeMine } from "../src/store.js";
import { loadMine, noteOwner, setMine, mineCount, without } from "../src/mine.js";
import { blockable } from "../src/feed.js";
import { labyrinthFetch, withLabyrinth } from "../src/index.js";
import { sealFor, TEST_HEADER } from "../src/selftest.js";

const DAY = 86400000;
const NOW = Date.now();
const HOME = "198.51.100.7";
const SIX = "2a01:db8:5:1:aaaa::1";
function world(docs = {}, more = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  const env = { ...more, LABYRINTH_KV: { get: async (k, how) => (store.has(k) ? ((how && how.type) === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) } };
  return { env, doc: (k) => JSON.parse(store.get(k) || "null") };
}

test("a network is told from an address, however it is written", () => {
  assert.equal(netOf(HOME), HOME);
  for (const ip of ["2a01:db8:5:1::1", "2A01:0DB8:5:1:a:b:c:d", SIX]) assert.equal(netOf(ip), "2a01:db8:5:1::/64", ip);
  assert.equal(netOf("2a01:db8:5::1"), "2a01:db8:5:0::/64");
  assert.equal(netOf("2a01:db8:5:0:1:2:3:4"), "2a01:db8:5:0::/64");
  for (const no of ["", null, "x", "1.2.3", "999.1.1.1", "1:2:3", "::1::", "2a01:db8:5:1::/64", "' OR 1"]) assert.equal(netOf(no), "", String(no));
  assert.equal(prefixesOf(HOME), null);
  assert.deepEqual(prefixesOf("2a01:db8:5:1::/64"), ["2a01:db8:5:1:"]);
  assert.deepEqual(prefixesOf("2a01:db8:5:0::/64"), ["2a01:db8:5:0:", "2a01:db8:5::"]);
  assert.deepEqual(prefixesOf("2a01:db8:0:0::/64"), ["2a01:db8:0:0:", "2a01:db8::"]);
});

test("signing in leaves the address out, and takes it out of what is stored", async () => {
  const other = "203.0.113.9";
  const deleted = [];
  const DB = { prepare: (text) => ({ bind: (value) => ({ run: async () => void deleted.push([text, value]) }) }) };
  const { env, doc } = world({
    [KEYS.others]: { v: 1, ips: { [HOME]: { a: 1 }, [other]: { a: 2 } } },
    [KEYS.gangs]: { v: 1, gangs: [{ id: "x", members: { [HOME]: 1, [other]: 2 } }] },
    [KEYS.badges]: { v: 1, ips: { [HOME]: ["tor", 1] }, one: {} },
  }, { LABYRINTH_DB: DB });
  await loadMine(env);
  assert.ok(!isIgnored(env, HOME));
  assert.equal(await noteOwner(env, HOME, { now: NOW }), "added");
  assert.ok(isIgnored(env, HOME) && !isIgnored(env, other));
  assert.deepEqual(doc(KEYS.others).ips, { [other]: { a: 2 } });
  assert.deepEqual(doc(KEYS.gangs).gangs, [{ id: "x", members: { [other]: 2 } }]);
  assert.deepEqual(doc(KEYS.badges).ips, {});
  assert.deepEqual(deleted, [["DELETE FROM arrived WHERE ip = ?", HOME], ["DELETE FROM compared WHERE ip = ?", HOME]]);
  assert.ok(withoutIgnored(env).endsWith(` AND NOT ((index1 = '${HOME}'))`));
  // The next page writes nothing, the next day only the date.
  assert.equal(await noteOwner(env, HOME, { now: NOW + 1000 }), "known");
  assert.equal(await noteOwner(env, HOME, { now: NOW + 2 * DAY }), "seen again");
  assert.equal(deleted.length, 2);
});

test("an IPv6 address counts as its whole network", async () => {
  const { env } = world();
  await loadMine(env);
  await noteOwner(env, SIX, { now: NOW });
  assert.ok(isIgnored(env, "2a01:db8:5:1:ffff:1:2:3") && !isIgnored(env, "2a01:db8:5:2::1"));
  assert.ok(withoutIgnored(env).endsWith(" AND NOT ((startsWith(index1, '2a01:db8:5:1:')))"));
  assert.deepEqual(ignoredIps(env).map(blockable), ["2a01:db8:5:1::/64"], "and the block list spares it");
  assert.deepEqual(without({ ips: { [SIX]: 1, "2a01:db8:5:2::1": 2 } }, netOf(SIX)), { ips: { "2a01:db8:5:2::1": 2 } });
});

test("thirty days after the last visit it is anybody's again, but not what came before", async () => {
  const seen = Math.floor(NOW / 1000) - 31 * 86400;
  const { env, doc } = world({ [KEYS.mine]: { v: 1, nets: { [HOME]: seen, "203.0.113.200": Math.floor(NOW / 1000) - 200 * 86400 } } });
  await loadMine(env);
  assert.ok(!isIgnored(env, HOME));
  assert.equal(mineCount(env), 0);
  assert.ok(withoutIgnored(env).includes(` AND NOT ((index1 = '${HOME}') AND toUnixTimestamp(timestamp) < ${seen + 30 * 86400})`));
  assert.equal(await noteOwner(env, "192.0.2.50", { now: NOW }), "added");
  assert.deepEqual(Object.keys(doc(KEYS.mine).nets), ["192.0.2.50", HOME], "long gone ones are dropped");
});

test("shared, broken and already known addresses are not noted", async () => {
  const { env, doc } = world({}, { LABYRINTH_IGNORE_IPS: HOME });
  await loadMine(env);
  for (const ip of [HOME, "", "not an address", "192.168.1.4", "127.0.0.1", "104.16.0.1", "2a06:98c0:3600::103"]) assert.equal(await noteOwner(env, ip, { now: NOW }), "nothing to do", ip);
  assert.equal(doc(KEYS.mine), null);
});

test("it can be switched off, and the other addresses removed", async () => {
  const { env, doc } = world();
  await loadMine(env);
  await noteOwner(env, HOME, { now: NOW });
  await noteOwner(env, SIX, { now: NOW + 1 });
  assert.equal(mineCount(env), 2);
  await setMine(env, { only: HOME });
  assert.deepEqual(Object.keys(doc(KEYS.mine).nets), [HOME]);
  await setMine(env, { on: false });
  assert.ok(!isIgnored(env, HOME) && !withoutIgnored(env).includes(HOME));
  assert.equal(await noteOwner(env, SIX, { now: NOW }), "known");
});

test("nothing but networks gets into a query", () => {
  const mine = normalizeMine({ nets: { "x' OR '1'='1": 5, "1.2.3.4": "abc", "1.2.3.5": 7 } });
  assert.deepEqual(mine.nets, { "1.2.3.5": 7 });
  assert.equal(normalizeMine("junk").on, true);
});

test("only a valid session counts, never a header or a forged cookie", async () => {
  const secret = "k".repeat(40);
  const login = { LABYRINTH_ROLE: "dashboard", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: secret, LABYRINTH_ALLOWED_EMAILS: "owner@site.test" };
  const cookie = (session, key = secret) => {
    const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
    return `labyrinth_session=${encodeURIComponent(`${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`)}`;
  };
  const exp = Math.floor(Date.now() / 1000) + 600;
  const before = Math.floor(NOW / 1000) - 2 * 86400;
  const visit = async (more, had = { [HOME]: before }) => {
    const { env, doc } = world({ [KEYS.mine]: { v: 1, nets: had } }, login);
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response("no", { status: 500 });
    try {
      await labyrinthFetch(new Request("https://s.test/lab/settings", { headers: { "cf-connecting-ip": HOME, ...more } }), env, { waitUntil() {} });
    } finally {
      globalThis.fetch = real;
    }
    return doc(KEYS.mine).nets;
  };
  const email = "owner@site.test";
  assert.ok((await visit({ cookie: cookie({ email, exp }) }))[HOME] > before + 86400);
  // Not even that one adds an address, or brings one back that lapsed.
  assert.deepEqual(await visit({ cookie: cookie({ email, exp }) }, {}), {});
  assert.deepEqual(await visit({ cookie: cookie({ email, exp }) }, { [HOME]: before - 40 * 86400 }), { [HOME]: before - 40 * 86400 });
  for (const more of [{}, { cookie: cookie({ email, exp }, "x".repeat(40)) }, { cookie: cookie({ email, exp: 1 }) }, { cookie: cookie({ email: "other@site.test", exp }) }, { "x-forwarded-for": HOME, "cf-access-authenticated-user-email": email }]) assert.deepEqual(await visit(more), { [HOME]: before }, JSON.stringify(Object.keys(more)));
});

test("a test with the owner's seal is trapped and not recorded; the name alone changes nothing", async () => {
  const key = "t".repeat(40);
  const rows = [];
  const visit = async (headers, host = "s.test") => {
    rows.length = 0;
    const later = [];
    const env = { LABYRINTH_TEST_KEY: key, LABYRINTH_DELAY_MS: "1", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "5", LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) }, LABYRINTH_MISS_AE: { writeDataPoint: (row) => rows.push(row) } };
    const site = withLabyrinth(() => new Response("no", { status: 404 }));
    const ctx = { waitUntil: (p) => later.push(p) };
    const res = await site.fetch(new Request(`https://${host}/.env`, { headers: { "cf-connecting-ip": "203.0.113.5", "user-agent": "labyrinth-selftest", ...headers } }), env, ctx);
    await res.arrayBuffer();
    await Promise.all(later);
    await site.fetch(new Request(`https://${host}/nothing-here`, { headers: { "cf-connecting-ip": "203.0.113.5", ...headers } }), env, ctx);
    return [res.status, rows.length];
  };
  const now = Date.now();
  const good = await sealFor(key, "s.test", now);
  assert.deepEqual(await visit({ [TEST_HEADER]: good }), [200, 0]);
  assert.deepEqual(await visit({ [TEST_HEADER]: await sealFor(key, "s.test", now, -1) }), [200, 0], "still good a moment later");
  for (const headers of [{}, { [TEST_HEADER]: "1" }, { [TEST_HEADER]: await sealFor("x".repeat(40), "s.test", now) }, { [TEST_HEADER]: await sealFor(key, "s.test", now, -3) }, { [TEST_HEADER]: await sealFor(key, "other.test", now) }])
    assert.deepEqual(await visit(headers), [200, 2]);
});

test("earlier tests are hidden by address, name and time together", () => {
  const t = { ip: "2001:db8::103", ua: "labyrinth-selftest", from: 1000, to: 2000 };
  const LABYRINTH_MINE = normalizeMine({ tests: [t, { ...t, ua: "x' OR 1" }, { ...t, ip: "x'" }, { ...t, to: 1e9 }, { ...t, from: "1 OR 1" }, null] });
  assert.deepEqual(LABYRINTH_MINE.tests, [t]);
  assert.ok(withoutIgnored({ LABYRINTH_MINE }).endsWith(" AND NOT (index1 = '2001:db8::103' AND blob4 = 'labyrinth-selftest' AND toUnixTimestamp(timestamp) >= 1000 AND toUnixTimestamp(timestamp) < 2000)"));
  assert.ok(!isIgnored({ LABYRINTH_MINE }, t.ip), "the address itself is anybody's");
});
