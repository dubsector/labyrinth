import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveOneDay, planParts, normalizeArchive } from "../src/archive.js";
import { KEYS } from "../src/store.js";

const NOW = Date.parse("2026-12-25T06:17:00Z");
const START = Date.parse("2026-12-23T00:00:00Z") / 1000;
const HOUR = 3600;

// perHour: rows recorded in each hour of every day. short: rows held back.
function setup({ perHour = () => 1, short = 0, ...more } = {}) {
  const kv = new Map();
  const files = new Map();
  const asked = [];
  const env = {
    CF_ACCOUNT_ID: "a",
    LABYRINTH_AE_TOKEN: "t",
    LABYRINTH_IGNORE_IPS: "192.0.2.77",
    LABYRINTH_KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) },
    LABYRINTH_ARCHIVE: { put: async (k, v) => void files.set(k, typeof v === "string" ? v : new TextDecoder().decode(v)) },
    ...more,
  };
  const answer = (q) => {
    const [, from, to] = /timestamp\) >= (\d+) AND toUnixTimestamp\(timestamp\) < (\d+)/.exec(q) || [];
    if (/min\(/.test(q)) return Response.json({ data: [{ n: 9, t: START + 5000 }] });
    const list = [];
    for (let h = Number(from) / HOUR; h < Number(to) / HOUR; h++) list.push({ h, n: perHour(h % 24) });
    if (/AS h,/.test(q)) return Response.json({ data: list.filter((r) => r.n) });
    const rows = list.reduce((sum, r) => sum + r.n, 0) - short;
    return new Response('{"path":"/.env"}\n'.repeat(rows));
  };
  const run = async (now = NOW) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => (asked.push(String(init.body)), answer(String(init.body)));
    try {
      return await archiveOneDay(env, { now });
    } finally {
      globalThis.fetch = real;
    }
  };
  return { env, kv, files, asked, run };
}

test("each finished day is copied once, with a manifest written last", async () => {
  const { files, asked, run, kv } = setup();
  assert.equal(await run(), "copied 2026-12-23: 24 rows");
  assert.equal(await run(), "copied 2026-12-24: 24 rows");
  assert.equal(await run(), "every day is copied");
  assert.deepEqual([...files.keys()], ["probes/2026/12/2026-12-23/00-24.ndjson", "probes/2026/12/2026-12-23/manifest.json", "probes/2026/12/2026-12-24/00-24.ndjson", "probes/2026/12/2026-12-24/manifest.json"]);
  const manifest = JSON.parse(files.get("probes/2026/12/2026-12-23/manifest.json"));
  assert.deepEqual([manifest.rows, manifest.parts.length], [24, 1]);
  // Addresses are neither asked for nor kept, and the owner's own appear only
  // in the queries that leave them out.
  assert.ok(asked.filter((q) => /JSONEachRow/.test(q)).every((q) => !/index1 AS/.test(q) && /index1 NOT IN/.test(q)));
  assert.ok(![...files.values(), ...kv.values()].some((text) => text.includes("192.0.2.77")));
});

test("addresses are kept only when that was asked for", async () => {
  const { asked, run } = setup({ LABYRINTH_ARCHIVE_IPS: "full" });
  await run();
  assert.ok(asked.some((q) => /index1 AS ip/.test(q)));
});

test("a busy day is copied in parts over several runs", async () => {
  const { files, run } = setup({ perHour: () => 4000 });
  assert.equal(await run(), "copied 2026-12-23 up to 04:00, 16000 rows");
  assert.ok(!files.has("probes/2026/12/2026-12-23/manifest.json"));
  for (let i = 0; i < 4; i++) await run();
  assert.equal(await run(), "copied 2026-12-23: 96000 rows");
  assert.equal(JSON.parse(files.get("probes/2026/12/2026-12-23/manifest.json")).parts.length, 24);
  assert.deepEqual(planParts(new Map([[0, 9000], [5, 10]])).map((p) => [p.from, p.to, p.rows]), [[0, 1, 9000], [1, 24, 10]]);
});

test("an answer cut short is not kept, and the size limit holds", async () => {
  const cut = setup({ short: 1 });
  await assert.rejects(cut.run(), /23 rows came back of 24/);
  assert.equal(cut.files.size, 0);
  const small = setup({ LABYRINTH_ARCHIVE_MAX_GB: "0.0000001" });
  assert.match(await small.run(), /reached its limit/);
  assert.equal(small.files.size, 0);
  assert.equal(await archiveOneDay({}), "no bucket bound, skipped");
  assert.deepEqual(normalizeArchive({ v: 1, days: { "../x": 1, "2026-12-01": "7" }, open: { day: "x" } }), { v: 1, days: { "2026-12-01": 7 }, bytes: 0, open: null });
  assert.ok(KEYS.archive);
});

test("a refused query says why, and rows are sorted by a name that is selected", async () => {
  const { env, files, asked, run } = setup();
  await run();
  const rows = asked.find((q) => /JSONEachRow/.test(q));
  const [, by] = /ORDER BY (\w+) FORMAT/.exec(rows);
  assert.ok(rows.includes(` AS ${by},`));
  files.clear();
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/JSONEachRow/.test(init.body) ? new Response("no such column", { status: 422 }) : Response.json({ data: [{ h: START / HOUR + 24, n: 9 }] }));
  try {
    await assert.rejects(archiveOneDay(env, { now: NOW }), /SQL 422: no such column/);
    assert.equal(files.size, 0);
  } finally {
    globalThis.fetch = real;
  }
});
