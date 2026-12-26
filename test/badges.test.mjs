// Badges: what is on a list, what is kept, and what never leaves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rangesOf, within, noteBadges, notCompared, normalizeBadges, marksOf } from "../src/badges.js";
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

async function run({ before = null, now = NOW, lists = {}, rows = ["192.0.2.70", "203.0.113.4", "198.51.100.9", "203.0.113.5", "2001:db8:5::1", "x'"], env: more = {}, held = null } = {}) {
  const asked = [];
  let stored = null;
  let kept = null;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    asked.push([String(url), init && init.body]);
    const at = new URL(url);
    if (at.host === "api.cloudflare.com") return Response.json({ data: rows.map((ip) => ({ ip, last: S - 60 })) });
    const body = { "/torbulkexitlist": tor, "/drop/drop_v4.json": four, "/drop/drop_v6.json": six, ...lists }[at.pathname];
    return body === undefined ? new Response("", { status: 404 }) : new Response(body);
  };
  try {
    const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key, how) => { const had = key === KEYS.badges ? before : key.startsWith(KEYS.lists) ? held && held[key.split("/").at(-1)] : null; return had && (how ? had : JSON.stringify(had)); }, put: async (key, text) => void (key.startsWith(KEYS.lists) ? (kept = { ...kept, [key.split("/").at(-1)]: JSON.parse(text) }) : (stored = JSON.parse(text))) }, ...more };
    return { said: await noteBadges(env, { now }), stored, asked, kept };
  } finally {
    globalThis.fetch = real;
  }
}

test("the run marks what is on a list, and sends no address to anybody", async () => {
  const { stored, asked } = await run();
  assert.deepEqual(Object.fromEntries(marksOf(stored)), { "192.0.2.70": 3, "203.0.113.4": 1, "198.51.100.9": 2, "2001:db8:5::1": 3 });
  const outside = asked.filter(([url]) => new URL(url).host !== "api.cloudflare.com");
  assert.deepEqual(outside.map(([url, body]) => [new URL(url).search, body]), [["", undefined], ["", undefined], ["", undefined]]);
  assert.match(asked.at(-1)[1], /INTERVAL '720' HOUR/);
});

test("it comes round every hour, looks at who came since, and keeps what it found", async () => {
  const before = { v: 1, at: S - 6 * 3600, since: S - 20 * DAY, ips: { "203.0.113.5": [1, S - 40 * DAY], "203.0.113.6": [1, S - 91 * DAY] } };
  const { stored, asked } = await run({ before });
  assert.match(asked.at(-1)[1], /INTERVAL '48' HOUR/);
  assert.deepEqual([stored.ips["203.0.113.5"], stored.ips["203.0.113.6"], stored.since], [[1, S - 60], undefined, S - 20 * DAY]);
  assert.equal((await run({ env: { LABYRINTH_LISTS_OFF: "1" } })).said, "skipped");
});

test("the lists are kept, Tor's for six hours and Spamhaus's for a day", async () => {
  const { kept: held, stored: first } = await run();
  const hosts = ({ asked }) => asked.map(([url]) => new URL(url).host).filter((host) => host !== "api.cloudflare.com").sort();
  const hour = await run({ before: first, held, now: NOW + 3600e3 });
  assert.deepEqual([hosts(hour), hour.kept], [[], null]);
  assert.match(hour.asked[0][1], /INTERVAL '2' HOUR/);
  assert.equal(marksOf(hour.stored).get("2001:db8:5::1"), 3, "a kept list says the same");
  assert.deepEqual(hosts(await run({ before: first, held, now: NOW + 6 * 3600e3 })), ["check.torproject.org"]);
  assert.deepEqual(hosts(await run({ before: first, held, now: NOW + 24 * 3600e3 })), ["check.torproject.org", "www.spamhaus.org", "www.spamhaus.org"]);
  // The last list serves when a new one cannot be had, but not for ever.
  const gone = { "/drop/drop_v4.json": undefined };
  assert.equal(marksOf((await run({ before: first, held, now: NOW + 24 * 3600e3, lists: gone })).stored).get("198.51.100.9"), 2);
  assert.match((await run({ before: first, held, now: NOW + 5 * 86400e3, lists: gone })).said, /without the list of drop$/);
  assert.match(held.drop.of, /^\(c\) The Spamhaus Project SLU, \d+$/);
});

test("a list that is missing or empty stops neither the other one nor the next run", async () => {
  const before = { v: 1, at: S - 7200, since: S - DAY, ips: { "203.0.113.5": [2, S - 9000] } };
  for (const [lists, name, marks] of [[{ "/torbulkexitlist": undefined }, "tor", 2], [{ "/torbulkexitlist": "<html>" }, "tor", 2], [{ "/drop/drop_v4.json": "{}" }, "drop", 1], [{ "/drop/drop_v6.json": "" }, "drop", 1]]) {
    const { said, stored, kept } = await run({ before, lists });
    assert.match(said, new RegExp(`without the list of ${name}$`));
    assert.deepEqual([stored.ips["192.0.2.70"][0], stored.ips["203.0.113.5"][0], stored.at, stored.since], [marks, 2, before.at, before.since]);
    assert.deepEqual(Object.keys(kept), [name === "tor" ? "drop" : "tor"]);
    // So whoever came since still waits.
    const isNew = await notCompared({ LABYRINTH_KV: { get: async (key) => (key === KEYS.badges ? stored : null) } });
    assert.ok(isNew("192.0.2.70", S - 60));
  }
});

test("a damaged document is no badge, and a badge stays out of a saved table", () => {
  for (const doc of [null, 7, { ips: [] }, { ips: { "<b>": [1, 1], "192.0.2.1": 1, "192.0.2.2": [9, 1] } }]) assert.deepEqual(normalizeBadges(doc).ips, {});
  const cell = addressCell("192.0.2.70", "/bot", new Map([["192.0.2.70", 3]]));
  assert.equal(cell.sort, "192.0.2.70");
  assert.match(cell.html, /Tor exit.*Criminal network/);
  assert.equal(addressCell("192.0.2.71", "", new Map()).html, "192.0.2.71");
});
