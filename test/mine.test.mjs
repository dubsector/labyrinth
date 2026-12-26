// The address of whoever is signed in stays out of everything (src/mine.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { KEYS, isIgnored, ignoredIps, withoutIgnored, netOf, prefixesOf, normalizeMine } from "../src/store.js";
import { loadMine, noteOwner, setMine, mineCount, without } from "../src/mine.js";
import { blockable } from "../src/feed.js";
import { labyrinthFetch } from "../src/index.js";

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
  assert.equal(await noteOwner(env, HOME, NOW), "added");
  assert.ok(isIgnored(env, HOME) && !isIgnored(env, other));
  assert.deepEqual(doc(KEYS.others).ips, { [other]: { a: 2 } });
  assert.deepEqual(doc(KEYS.gangs).gangs, [{ id: "x", members: { [other]: 2 } }]);
  assert.deepEqual(doc(KEYS.badges).ips, {});
  assert.deepEqual(deleted, [["DELETE FROM arrived WHERE ip = ?", HOME], ["DELETE FROM compared WHERE ip = ?", HOME]]);
  assert.ok(withoutIgnored(env).endsWith(` AND NOT ((index1 = '${HOME}'))`));
  // The next page writes nothing, the next day only the date.
  assert.equal(await noteOwner(env, HOME, NOW + 1000), "known");
  assert.equal(await noteOwner(env, HOME, NOW + 2 * DAY), "seen again");
  assert.equal(deleted.length, 2);
});

test("an IPv6 address counts as its whole network", async () => {
  const { env } = world();
  await loadMine(env);
  await noteOwner(env, SIX, NOW);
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
  assert.equal(await noteOwner(env, "192.0.2.50", NOW), "added");
  assert.deepEqual(Object.keys(doc(KEYS.mine).nets), ["192.0.2.50", HOME], "long gone ones are dropped");
});

test("shared, broken and already known addresses are not noted", async () => {
  const { env, doc } = world({}, { LABYRINTH_IGNORE_IPS: HOME });
  await loadMine(env);
  for (const ip of [HOME, "", "not an address", "192.168.1.4", "127.0.0.1", "104.16.0.1", "2a06:98c0:3600::103"]) assert.equal(await noteOwner(env, ip, NOW), "nothing to do", ip);
  assert.equal(doc(KEYS.mine), null);
});

test("it can be switched off, and the other addresses removed", async () => {
  const { env, doc } = world();
  await loadMine(env);
  await noteOwner(env, HOME, NOW);
  await noteOwner(env, SIX, NOW + 1);
  assert.equal(mineCount(env), 2);
  await setMine(env, { only: HOME });
  assert.deepEqual(Object.keys(doc(KEYS.mine).nets), [HOME]);
  await setMine(env, { on: false });
  assert.ok(!isIgnored(env, HOME) && !withoutIgnored(env).includes(HOME));
  assert.equal(await noteOwner(env, SIX, NOW), "known");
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
  const visit = async (more) => {
    const { env, doc } = world({}, login);
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response("no", { status: 500 });
    try {
      await labyrinthFetch(new Request("https://s.test/lab/settings", { headers: { "cf-connecting-ip": HOME, ...more } }), env, { waitUntil() {} });
    } finally {
      globalThis.fetch = real;
    }
    return doc(KEYS.mine);
  };
  const email = "owner@site.test";
  assert.deepEqual(Object.keys((await visit({ cookie: cookie({ email, exp }) })).nets), [HOME]);
  for (const more of [{}, { cookie: cookie({ email, exp }, "x".repeat(40)) }, { cookie: cookie({ email, exp: 1 }) }, { cookie: cookie({ email: "other@site.test", exp }) }, { "x-forwarded-for": HOME, "cf-access-authenticated-user-email": email }]) assert.equal(await visit(more), null, JSON.stringify(Object.keys(more)));
});
