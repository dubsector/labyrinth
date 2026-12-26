// Badges: what is on a list, what is kept, and what never leaves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rangesOf, within, noteBadges, normalizeBadges, marksOf } from "../src/badges.js";
import { addressCell } from "../src/report.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 13);
const S = NOW / 1000;
const DAY = 86400;
// Sixty ranges that hold nothing of ours, and two that do.
const four = [...Array.from({ length: 60 }, (_, i) => `10.${i}.0.0/24`), "198.51.100.0/25", "192.0.2.64/26"].map((cidr) => `{"cidr":"${cidr}","sblid":"x"}`).join("\n");
const six = '{"cidr":"2001:db8:5::/48","sblid":"x"}\n{"type":"metadata"}';
const tor = [...Array.from({ length: 60 }, (_, i) => `10.9.9.${i}`), "192.0.2.70", "203.0.113.4", "2001:db8:5::1"].join("\n");

test("an address is found in the ranges, and its neighbour is not", () => {
  const ranges = { four: rangesOf(four).four, six: rangesOf(six).six };
  for (const ip of ["198.51.100.0", "198.51.100.127", "192.0.2.64", "192.0.2.127", "10.0.0.5", "10.59.0.255", "2001:db8:5:9::1"]) assert.ok(within(ip, ranges), ip);
  for (const ip of ["198.51.100.128", "198.51.99.255", "192.0.2.63", "192.0.2.128", "9.255.255.255", "255.255.255.255", "2001:db8:6::1", "x", ""]) assert.ok(!within(ip, ranges), ip);
  // Ranges so wide they must be a mistake.
  assert.deepEqual(rangesOf('{"cidr":"0.0.0.0/0"}{"cidr":"::/0"}{"cidr":"1.2.3.4/99"}'), { four: [], six: [] });
});

async function run({ before = null, now = NOW, lists = {}, rows = ["192.0.2.70", "203.0.113.4", "198.51.100.9", "203.0.113.5", "2001:db8:5::1", "x'"], env: more = {} } = {}) {
  const asked = [];
  let stored = null;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    asked.push([String(url), init && init.body]);
    const at = new URL(url);
    if (at.host === "api.cloudflare.com") return Response.json({ data: rows.map((ip) => ({ ip, last: S - 60 })) });
    const body = { "/torbulkexitlist": tor, "/drop/drop_v4.json": four, "/drop/drop_v6.json": six, ...lists }[at.pathname];
    return body === undefined ? new Response("", { status: 404 }) : new Response(body);
  };
  try {
    const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key) => (key === KEYS.badges && before ? JSON.stringify(before) : null), put: async (key, text) => (stored = JSON.parse(text)) }, ...more };
    return { said: await noteBadges(env, { now }), stored, asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("the run marks what is on a list, and sends no address to anybody", async () => {
  const { stored, asked } = await run();
  assert.deepEqual(Object.fromEntries(marksOf(stored)), { "192.0.2.70": 3, "203.0.113.4": 1, "198.51.100.9": 2, "2001:db8:5::1": 3 });
  const outside = asked.filter(([url]) => !url.includes("api.cloudflare.com"));
  assert.deepEqual(outside.map(([url, body]) => [new URL(url).search, body]), [["", undefined], ["", undefined], ["", undefined]]);
  assert.match(asked[0][1], /INTERVAL '30' DAY/);
});

test("it comes round every six hours, looks at the latest, and keeps what it found", async () => {
  const before = { v: 1, at: S - 6 * 3600, since: S - 20 * DAY, ips: { "203.0.113.5": [1, S - 40 * DAY], "203.0.113.6": [1, S - 91 * DAY] } };
  assert.equal((await run({ before, now: NOW + 3600e3 })).said, "not due");
  const { stored, asked } = await run({ before });
  assert.match(asked[0][1], /INTERVAL '2' DAY/);
  assert.deepEqual([stored.ips["203.0.113.5"], stored.ips["203.0.113.6"], stored.since], [[1, S - 60], undefined, S - 20 * DAY]);
  assert.equal((await run({ env: { LABYRINTH_LISTS_OFF: "1" } })).said, "skipped");
});

test("a list that is missing or empty changes nothing", async () => {
  for (const lists of [{ "/torbulkexitlist": undefined }, { "/torbulkexitlist": "<html>" }, { "/drop/drop_v4.json": "{}" }, { "/drop/drop_v6.json": "" }]) await assert.rejects(run({ lists }));
});

test("a damaged document is no badge, and a badge stays out of a saved table", () => {
  for (const doc of [null, 7, { ips: [] }, { ips: { "<b>": [1, 1], "192.0.2.1": 1, "192.0.2.2": [9, 1] } }]) assert.deepEqual(normalizeBadges(doc).ips, {});
  const cell = addressCell("192.0.2.70", "/bot", new Map([["192.0.2.70", 3]]));
  assert.equal(cell.sort, "192.0.2.70");
  assert.match(cell.html, /Tor exit.*Spamhaus/);
  assert.equal(addressCell("192.0.2.71", "", new Map()).html, "192.0.2.71");
});
