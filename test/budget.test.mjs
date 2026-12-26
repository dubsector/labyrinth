// The Workers side of the trap: the budget each network has, and what happens
// to a HEAD. The budget is a safety valve against something that never stops
// asking; these tests check that it closes, and that it stays out of the way
// of everything else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createBudget, networkOf, BUDGET } from "../src/budget.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

test("an address belongs to its /24, or its /48", () => {
  const table = [
    ["203.0.113.7", "203.0.113"],
    ["203.0.113.250", "203.0.113"],
    ["203.0.114.7", "203.0.114"],
    ["2001:db8:abcd:12::1", "2001:db8:abcd"],
    ["2001:db8:abcd:ffff:1:2:3:4", "2001:db8:abcd"],
    ["2001:DB8:ABCD::", "2001:db8:abcd"],
    ["2001:0db8:00ab:0000:0000:0000:0000:0001", "2001:db8:ab"],
    ["2001:db8::1", "2001:db8:0"],
    ["2001:db8:0:5::1", "2001:db8:0"],
    ["::1", "0:0:0"],
    ["::ffff:203.0.113.7", "203.0.113"],
    ["", ""],
    [null, ""],
    [undefined, ""],
    ["unknown", "unknown"],
  ];
  for (const [ip, network] of table) assert.equal(networkOf(ip), network, String(ip));
  assert.ok(networkOf("x".repeat(5000)).length <= 64, "a key cannot be made long");
});

test("one network gets its burst and no more until ten minutes have passed", () => {
  const budget = createBudget();
  const t0 = 1700000000000;
  // Ten thousand requests from one /24, spread over ten minutes.
  let decoys = 0;
  for (let i = 0; i < 10000; i++) if (budget.spend(`198.51.100.${i % 256}`, {}, t0 + i * 59)) decoys++;
  assert.equal(decoys, BUDGET.burst);
  assert.equal(BUDGET.burst, 300);
  assert.equal(budget.size, 1);
  // Its neighbours are not held to account for it.
  assert.ok(budget.spend("198.51.101.1", {}, t0 + 9 * MINUTE) && budget.spend("2001:db8:5::1", {}, t0 + 9 * MINUTE));
  // Asking without spending says the same, and changes nothing.
  assert.equal(budget.open("198.51.100.9", {}, t0 + 9 * MINUTE), false);
  assert.equal(budget.open("198.51.101.9", {}, t0 + 9 * MINUTE), true);
  assert.equal(budget.open("192.0.2.1", {}, t0), true);
  assert.equal(budget.size, 3);
  // Ten minutes after its first request the network may draw again.
  assert.equal(budget.spend("198.51.100.1", {}, t0 + 10 * MINUTE - 1), false);
  assert.equal(budget.open("198.51.100.1", {}, t0 + 10 * MINUTE), true);
  assert.equal(budget.spend("198.51.100.1", {}, t0 + 10 * MINUTE), true);
});

test("one network gets its day and no more", () => {
  const budget = createBudget();
  const t0 = 1700000000000;
  // Something that never stops: a request every two seconds for two days.
  const perDay = [0, 0, 0];
  for (let t = 0; t < 48 * HOUR; t += 2000) if (budget.spend("203.0.113.5", {}, t0 + t)) perDay[Math.floor(t / (24 * HOUR))]++;
  assert.deepEqual(perDay, [BUDGET.day, BUDGET.day, 0]);
  assert.equal(BUDGET.day, 2000);
  // The owner's own numbers, from the Worker's settings.
  const small = createBudget();
  let got = 0;
  for (let i = 0; i < 100; i++) if (small.spend("203.0.113.5", { burst: 7, day: 10 }, t0 + i)) got++;
  assert.equal(got, 7);
  for (let i = 0; i < 100; i++) if (small.spend("203.0.113.5", { burst: 7, day: 10 }, t0 + 11 * MINUTE + i)) got++;
  assert.equal(got, 10);
  // Settings that are not numbers leave the defaults in place.
  const odd = createBudget();
  for (let i = 0; i < 400; i++) odd.spend("203.0.113.5", { burst: "many", day: -1 }, t0 + i);
  assert.equal(odd.open("203.0.113.5", { burst: undefined, day: NaN }, t0 + 500), false);
});

test("a hundred thousand networks take no more room than four thousand", () => {
  const budget = createBudget();
  const t0 = 1700000000000;
  // Two networks that have used up their burst. One keeps asking while a
  // hundred thousand others pass through once; the other goes quiet.
  for (const ip of ["203.0.113.77", "192.0.2.77"]) {
    for (let i = 0; i < 400; i++) budget.spend(ip, {}, t0);
    assert.equal(budget.open(ip, {}, t0), false);
  }
  for (let i = 0; i < 100000; i++) {
    budget.spend(`${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}.9`, {}, t0 + i);
    if (i % 1000 === 0) assert.equal(budget.spend("203.0.113.77", {}, t0 + i), false);
    assert.ok(budget.size <= BUDGET.networks);
  }
  assert.equal(budget.size, BUDGET.networks);
  assert.equal(BUDGET.networks, 4096);
  // Still inside the same ten minutes: the one that kept asking was never
  // forgotten, so it is still held to its count. The quiet one was dropped
  // to make room, and would start afresh.
  assert.equal(budget.open("203.0.113.77", {}, t0 + 100000), false);
  assert.equal(budget.open("192.0.2.77", {}, t0 + 100000), true);
  const few = createBudget(3);
  for (const ip of ["192.0.2.1", "198.51.100.1", "203.0.113.1", "192.0.2.2", "203.0.114.1"]) few.miss(ip, t0);
  assert.equal(few.size, 3);
});

test("misses from one network are written down six hundred times in ten minutes", () => {
  const budget = createBudget();
  const t0 = 1700000000000;
  let written = 0;
  for (let i = 0; i < 5000; i++) if (budget.miss(`198.51.100.${i % 256}`, t0 + i * 100)) written++;
  assert.equal(written, BUDGET.misses);
  assert.equal(BUDGET.misses, 600);
  assert.equal(budget.miss("198.51.100.3", t0 + 10 * MINUTE), true);
  // Misses and decoys are counted apart.
  assert.equal(budget.spend("198.51.100.3", {}, t0 + 9 * MINUTE), true);
});

test("with no address to go by, nothing is counted", () => {
  const budget = createBudget();
  for (let i = 0; i < 5000; i++) {
    assert.ok(budget.spend("") && budget.spend(null) && budget.open(undefined) && budget.miss(""));
  }
  assert.equal(budget.size, 0);
});

// ---- through the Worker ------------------------------------------------------

// A site that has nothing, wrapped; rows that would be written; and a way to
// keep the log quiet while thousands of probes go by. The Worker keeps one
// budget for as long as it lives, so each test here asks from a network of
// its own.
async function site(settings = {}) {
  const { withLabyrinth, labyrinthFetch } = await import("../src/index.js");
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  const rows = { hits: [], misses: [] };
  const env = {
    // Short enough that every pause rounds to nothing.
    LABYRINTH_DELAY_MS: "0.2",
    LABYRINTH_AE: { writeDataPoint: (d) => rows.hits.push(d) },
    LABYRINTH_MISS_AE: { writeDataPoint: (d) => rows.misses.push(d) },
    ...settings,
  };
  const wrapped = withLabyrinth(() => new Response("not here", { status: 404 }));
  const ask = (path, ip, method = "GET") => wrapped.fetch(new Request(`https://s.test${path}`, { method, headers: ip ? { "cf-connecting-ip": ip } : {} }), env, ctx);
  const settle = () => Promise.all(waits);
  return { ask, rows, settle, env, ctx, labyrinthFetch };
}
async function quietly(work) {
  const log = console.log;
  console.log = () => {};
  try {
    return await work();
  } finally {
    console.log = log;
  }
}

test("ten thousand probes from one network draw three hundred decoys", async () => {
  const { ask, rows, settle } = await site();
  const seen = { decoys: 0, plain: 0 };
  await quietly(async () => {
    for (let i = 0; i < 10000; i++) {
      const res = await ask(i % 3 ? "/.env" : `/admin/config/${i}/`, `198.51.100.${i % 256}`);
      if (res.status === 200) {
        seen.decoys++;
        await res.arrayBuffer();
      } else {
        assert.deepEqual([res.status, await res.text()], [404, "not here"]);
        seen.plain++;
      }
    }
    await settle();
  });
  assert.deepEqual(seen, { decoys: 300, plain: 9700 });
  // Past the budget nothing is recorded as a probe, and the misses stop at six hundred.
  assert.deepEqual([rows.hits.length, rows.misses.length], [300, 600]);
  // Another network, and a client with no address at all, are trapped as ever.
  await quietly(async () => {
    for (const ip of ["2001:db8:71::1", "2001:db8:72:5::1", undefined]) {
      const res = await ask("/.env", ip);
      assert.equal(res.status, 200, String(ip));
      await res.arrayBuffer();
    }
  });
});

test("the owner can set the budget, and a request that is not bait never spends it", async () => {
  const { ask, rows, settle } = await site({ LABYRINTH_NET_BURST: "5", LABYRINTH_NET_DAY: "8" });
  await quietly(async () => {
    // A thousand ordinary 404s first: none of them counts against the decoys.
    for (let i = 0; i < 1000; i++) assert.equal((await ask(`/no-such-page-${i}`, "2001:db8:81::10")).status, 404);
    // Nor does a bait path the trap has nothing for.
    for (let i = 0; i < 50; i++) assert.equal((await ask("/.git/index", "2001:db8:81::10")).status, 404);
    let decoys = 0;
    for (let i = 0; i < 40; i++) {
      const res = await ask("/backup.sql", "2001:db8:81::11");
      if (res.status === 200) decoys++;
      await res.arrayBuffer();
    }
    assert.equal(decoys, 5);
    await settle();
  });
  assert.equal(rows.hits.length, 5);
  assert.equal(rows.misses.length, 600, "the first six hundred misses, of 1085");
});

test("a HEAD for bait is answered at once and still noted as a miss", async () => {
  const { ask, rows, settle, env, ctx, labyrinthFetch } = await site();
  const ip = "203.0.113.40";
  await quietly(async () => {
    const head = await ask("/.env", ip, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(await head.text(), "");
    const get = await ask("/.env", ip);
    const body = await get.arrayBuffer();
    for (const [name, value] of get.headers) assert.equal(head.headers.get(name), value, name);
    assert.equal(head.headers.get("content-length"), String(body.byteLength));
    await settle();
    // The HEAD is a miss with its method, as it was before; the GET is the probe.
    assert.deepEqual(rows.misses.map((d) => [d.blobs[0], d.blobs[1], d.indexes[0]]), [["/.env", "HEAD", ip]]);
    assert.deepEqual(rows.hits.map((d) => [d.blobs[0], d.blobs[1], d.doubles[2]]), [["/.env", "env", 1]]);

    // The same when the trap is asked before the site, as a Worker written as a class does.
    const direct = await labyrinthFetch(new Request("https://s.test/backup.sql", { method: "HEAD", headers: { "cf-connecting-ip": ip } }), env, ctx);
    assert.deepEqual([direct.status, direct.headers.get("content-type")], [200, "text/plain; charset=utf-8"]);
    assert.deepEqual(rows.misses.map((d) => `${d.blobs[1]} ${d.blobs[0]}`), ["HEAD /.env", "HEAD /backup.sql"]);
    assert.equal(rows.hits.length, 1);

    // A folder under .git says 403 to a HEAD as it does to a GET.
    assert.equal((await ask("/.git/", ip, "HEAD")).status, 403);
    // What is not bait, and what the trap has nothing for, is still the site's 404, noted once.
    for (const path of ["/no-such-page", "/.git/index"]) assert.equal((await ask(path, ip, "HEAD")).status, 404, path);
    assert.deepEqual(rows.misses.slice(2).map((d) => `${d.blobs[1]} ${d.blobs[0]}`), ["HEAD /.git/", "HEAD /no-such-page", "HEAD /.git/index"]);
    // Other methods are left alone.
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await ask("/.env", ip, method)).status, 404, method);
    assert.equal(rows.hits.length, 1);
  });
});

test("a HEAD costs nothing from the budget, and gets nothing once it is spent", async () => {
  const { ask, rows, settle } = await site({ LABYRINTH_NET_BURST: "3" });
  const ip = "2001:db8:a0::80";
  await quietly(async () => {
    for (let i = 0; i < 50; i++) assert.equal((await ask("/.env", ip, "HEAD")).status, 200);
    for (let i = 0; i < 3; i++) {
      const res = await ask("/.env", ip);
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    }
    // Spent: a GET and a HEAD now get the same answer, the site's own.
    assert.equal((await ask("/.env", ip)).status, 404);
    assert.equal((await ask("/.env", ip, "HEAD")).status, 404);
    await settle();
  });
  assert.equal(rows.hits.length, 3);
  assert.deepEqual([...new Set(rows.misses.map((d) => d.blobs[1]))].sort(), ["GET", "HEAD"]);
  assert.equal(rows.misses.length, 52);
});

test("the owner's own addresses and a switched-off trap behave as before", async () => {
  const mine = "192.0.2.200";
  const { ask, rows, settle } = await site({ LABYRINTH_IGNORE_IPS: mine });
  await quietly(async () => {
    const res = await ask("/.env", mine);
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    assert.equal((await ask("/.env", mine, "HEAD")).status, 200);
    assert.equal((await ask("/no-such-page", mine)).status, 404);
    await settle();
  });
  assert.deepEqual([rows.hits.length, rows.misses.length], [0, 0], "trapped, never counted");
  const off = await site({ LABYRINTH_OFF: "1" });
  for (const method of ["GET", "HEAD"]) assert.equal((await off.ask("/.env", "192.0.2.201", method)).status, 404, method);
  assert.deepEqual([off.rows.hits.length, off.rows.misses.length], [0, 0]);
});
