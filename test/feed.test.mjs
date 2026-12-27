// The feed other programs read, and the block list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboard } from "../src/dashboard.js";
import { eventsSince, blockList, blockable, asFormat, FEED } from "../src/feed.js";
import { KEYS } from "../src/store.js";

const KEY = "k".repeat(40);
const NOW = Date.parse("2026-12-25T12:00:00Z");
const END = NOW / 1000 - FEED.settle;
const kvOf = (docs) => ({ get: async (key, how) => (docs[key] === undefined ? null : how ? structuredClone(docs[key]) : JSON.stringify(docs[key])), put: async (key, body) => void (docs[key] = JSON.parse(body)) });
const envWith = (docs = {}, more = {}) => ({ LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_FEED_KEY: KEY, LABYRINTH_IGNORE_IPS: "192.0.2.77, 2001:db8:9:9::1", LABYRINTH_KV: kvOf({ [KEYS.settings]: { feed: { on: true } }, ...docs }), ...more });
async function withRows(rows, run) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => (asked.push(String(init.body)), rows ? Response.json({ data: rows }) : new Response("no", { status: 500 }));
  try {
    return [await run(), asked];
  } finally {
    globalThis.fetch = real;
  }
}
const ask = (env, query, authorization) => dashboard(new Request(`https://lab.test/feed?${query}`, { headers: authorization ? { authorization } : {} }), env);

test("only the right key opens it, only when it is switched on, and never from the address", async () => {
  await withRows([], async () => {
    assert.equal((await ask(envWith(), "what=events", `Bearer ${KEY}`)).status, 200);
    assert.equal((await ask(envWith(), "what=events", `Basic ${btoa(`any:${KEY}`)}`)).status, 200);
    const off = { [KEYS.settings]: { feed: { on: false } } };
    for (const [env, query, auth] of [
      [envWith(), "what=events", `Bearer ${KEY}x`],
      [envWith(), "what=events", "Basic %%%"],
      [envWith(), "what=events", ""],
      [envWith(), `what=events&key=${KEY}`, ""],
      [envWith(off), "what=events", `Bearer ${KEY}`],
      [envWith({}, { LABYRINTH_FEED_KEY: "short" }), "what=events", "Bearer short"],
      [envWith({}, { LABYRINTH_FEED_KEY: "" }), "what=events", "Bearer "],
    ])
      assert.equal((await ask(env, query, auth)).status, 403);
  });
});

const row = (t, more = {}) => ({ t, ip: "203.0.113.5", site: "example.com", path: '/.env"\n<b>', ms: 900.4, lure: 0, ...more });
test("events are lines of JSON, without the owner's addresses, and say what to ask for next", async () => {
  const docs = { [KEYS.gangs]: { next: 5, gangs: [{ id: 4, name: "Night owls", first: 1, last: END, probes: 6, ms: 1, why: ["paths"], members: { "203.0.113.5": END } }] } };
  const [res, asked] = await withRows([row(5), row(6, { lure: 20, ip: "203.0.113.6" })], () => ask(envWith(docs), "what=events&since=5;DROP", `Bearer ${KEY}`));
  const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual([lines.length, lines[0].gang, lines[0].event, lines[1].event, lines[1].gang, lines[0].path], [2, "Night owls", "trapped", "marked_password_used", "", '/.env"\n<b>']);
  assert.match(res.headers.get("x-labyrinth-next"), /^\d{10}$/);
  assert.ok(asked[0].includes("NOT IN ('192.0.2.77'") && !asked[0].includes("DROP"));
});

test("a long list is cut between two seconds, and nothing older than a week or newer than two minutes is asked for", async () => {
  const many = Array.from({ length: FEED.rows + 1 }, (_, i) => row(END - 5000 + Math.floor(i / 2)));
  const [cut] = await withRows(many, () => eventsSince(envWith(), END - 5000, NOW));
  assert.deepEqual([cut.more, cut.next, cut.rows.length], [true, Number(many[FEED.rows].t), FEED.rows]);
  const [one] = await withRows(many.map((r) => ({ ...r, t: END - 9 })), () => eventsSince(envWith(), END - 9, NOW));
  assert.deepEqual([one.rows.length, one.next], [FEED.rows, END - 8], "it moves on even then");
  const [, old] = await withRows([], () => eventsSince(envWith(), 5, NOW));
  assert.ok(old[0].includes(`>= ${END - FEED.back} `) && old[0].includes(`< ${END} `));
  const [ahead] = await withRows([], () => eventsSince(envWith(), END + 9999, NOW));
  assert.equal(ahead.next, END);
});

test("what is never blocked: Cloudflare, private and shared addresses", () => {
  for (const ip of ["104.16.1.1", "172.70.0.1", "2606:4700::1", "10.0.0.1", "192.168.1.1", "127.0.0.1", "224.0.0.1", "255.255.255.255", "::1", "fe80::1", "labyrinth-check", "", "1.2.3.4; rm"]) assert.equal(blockable(ip), "", ip);
  assert.deepEqual([blockable("203.0.113.5"), blockable("2001:db8:0:2:3::4")], ["203.0.113.5", "2001:db8:0:2::/64"]);
});

test("the block list spares known bots, people, Cloudflare's network and the owner, but not a fake", async () => {
  const google = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  const r = (ip, n, more = {}) => ({ ip, n, ua: "python-requests/2", asn: "64500", flags: 0, ...more });
  const docs = { [KEYS.known]: { v: 1, at: 1, bots: [{ name: "Google", ips: { "198.51.100.1": ["real", 1], "198.51.100.2": ["fake", 1] } }] } };
  const [list] = await withRows(
    [r("203.0.113.1", 9), r("203.0.113.2", 2), r("203.0.113.3", 2), r("203.0.113.3", 1, { ua: "curl" }), r("198.51.100.1", 9), r("198.51.100.2", 9, { ua: google }), r("198.51.100.3", 9, { ua: google }), r("203.0.113.4", 9, { flags: 9 }), r("203.0.113.5", 9, { asn: "13335" }), r("2001:db8:1:1::1", 2), r("2001:db8:1:1::2", 2), r("2001:db8:9:9::5", 9)],
    () => blockList(envWith(docs))
  );
  assert.deepEqual(list, ["203.0.113.1", "203.0.113.3", "198.51.100.2", "2001:db8:1:1::/64"]);
});

test("the three formats, and no empty list when something goes wrong", async () => {
  const list = ["203.0.113.1", "2001:db8:1:1::/64"];
  assert.match(asFormat(list, "txt", NOW), /^(#.*\n){2}203\.0\.113\.1\n2001:db8:1:1::\/64\n$/);
  assert.match(asFormat(list, "ipset", NOW), /create labyrinth4 hash:net family inet\nflush labyrinth4\nadd labyrinth4 203\.0\.113\.1\n/);
  assert.match(asFormat(list, "nft", NOW), /flush set inet labyrinth block6\nadd element inet labyrinth block6 \{ 2001:db8:1:1::\/64 \}/);
  assert.ok(!asFormat([], "nft", NOW).includes("add element"));
  const [res] = await withRows(null, () => ask(envWith(), "what=block", `Bearer ${KEY}`));
  assert.equal(res.status, 503);
  await withRows([], async () => assert.equal((await ask(envWith(), "what=block&format=exe", `Bearer ${KEY}`)).status, 400));
});

test("the block list of one campaign is its addresses, without the owner's own", async () => {
  const members = Object.fromEntries(["203.0.113.8", "198.51.100.7", "192.0.2.77", "2001:db8:1:1::5", "104.16.0.9"].map((ip) => [ip, 1798300000]));
  const env = envWith({ [KEYS.gangs]: { gangs: [{ id: 4, name: "Caf\u00e9", first: 1, last: 1798300000, why: ["list"], level: "likely", members }] } });
  // Nothing has to be counted for it.
  const [res, asked] = await withRows([], () => ask(env, "what=block&campaign=4", `Bearer ${KEY}`));
  const text = await res.text();
  assert.equal(asked.length, 0);
  assert.deepEqual(text.split("\n").filter((line) => line && !line.startsWith("#")), ["203.0.113.8", "198.51.100.7", "2001:db8:1:1::/64"]);
  assert.match(text, /^# Labyrinth: 3 addresses of the campaign Caf\?\n/);
  for (const id of ["9", "", "x"]) assert.equal((await ask(env, `what=block&campaign=${id}`, `Bearer ${KEY}`)).status, 404, id);
});
