// The download that keeps breaking: always short of what it promised, the
// same file from wherever it is picked up, and nothing that swells.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { bigBytes, bigPart, rangeOf, BIG_NAME, BIG_SIZE } from "../src/download.js";
import { labyrinth } from "../src/trap.js";
import { faults } from "./lint.mjs";

const PATH = `/backup/${BIG_NAME}`;
const get = (range, { method = "GET", more = {}, ...options } = {}) => {
  const hits = [];
  const res = labyrinth(new Request(`https://site.test${PATH}`, { method, headers: { ...(range ? { range } : {}), ...more } }), { delayMs: 10, maxMs: 1500, onHit: (h) => hits.push(h), ...options });
  return { res, hits };
};
async function read(res) {
  const parts = [];
  let broke = false;
  try {
    for await (const part of res.body) parts.push(part);
  } catch {
    broke = true;
  }
  return { bytes: Buffer.concat(parts), broke };
}

test("it breaks off, and picks up again from where it was", async () => {
  const { res, hits } = get();
  assert.deepEqual([res.status, res.headers.get("content-length"), res.headers.get("accept-ranges")], [200, String(BIG_SIZE), "bytes"]);
  const first = await read(res);
  assert.ok(first.broke && first.bytes.length > 0 && first.bytes.length < BIG_SIZE);
  assert.deepEqual([hits[0].kind, hits[0].sent], ["big", { method: "GET", family: "download", action: "from 0 of 100" }]);
  assert.ok(hits[0].delayMs <= 1500);

  const from = first.bytes.length;
  const next = get(`bytes=${from}-`).res;
  assert.deepEqual([next.status, next.headers.get("content-range"), next.headers.get("etag")], [206, `bytes ${from}-${BIG_SIZE - 1}/${BIG_SIZE}`, res.headers.get("etag")]);
  const more = await read(next);
  assert.ok(more.broke);
  assert.deepEqual(Buffer.concat([first.bytes, more.bytes]).subarray(10), Buffer.from(bigBytes(10, from + more.bytes.length)));

  // The end of it comes whole, and past the end there is nothing.
  const last = await read(get("bytes=-100").res);
  assert.deepEqual([last.broke, last.bytes.length], [false, 100]);
  assert.equal(get(`bytes=${BIG_SIZE}-`).res.status, 416);
  const head = get(null, { method: "HEAD" }).res;
  assert.deepEqual([head.status, head.headers.get("content-length")], [200, String(BIG_SIZE)]);
  // Changed since, as far as the client knows: the whole thing again.
  assert.equal(get("bytes=5-", { more: { "if-range": '"other"' } }).res.status, 200);
  assert.equal(get("bytes=5-", { allow: () => false }).res, null);
});

test("no answer is held longer than anything may be", () => {
  for (const mostMs of [5000, 20000, 60000]) for (const random of [() => 0, () => 0.999]) {
    const part = bigPart(new Request("https://site.test/"), { mostMs, random });
    assert.ok(part.plan.totalMs <= mostMs && part.plan.totalMs >= mostMs * 0.45, `${mostMs}: ${part.plan.totalMs}`);
    assert.equal(part.plan.ends.at(-1), part.bytes.length);
  }
});

test("the whole file is one gzip that swells to nothing and does not check out", () => {
  const all = bigBytes(0, BIG_SIZE, 1700000000);
  assert.throws(() => zlib.gunzipSync(all), /incorrect data check/);
  const inside = zlib.gunzipSync(all.subarray(0, BIG_SIZE - 8), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  assert.ok(inside.length < BIG_SIZE, "no bigger than the file it came in");
  const text = inside.toString("latin1");
  assert.equal(text.split("\n").length, 512 * 64 + 1);
  for (const at of [0, 1000000, inside.length - 4000]) assert.deepEqual(faults({ kind: "sql", type: "text/plain", status: 200, headers: new Headers({ "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow" }), bytes: inside.subarray(at, at + 4000) }), []);
  for (const [a, b] of [[0, 5], [9, 17], [40960, 40990], [BIG_SIZE - 20, BIG_SIZE]]) assert.deepEqual(bigBytes(a, b, 1700000000), all.slice(a, b));
});

test("ranges are read as a server reads them, and nonsense is the whole file", () => {
  assert.deepEqual(rangeOf("bytes=0-0", 100), { from: 0, to: 1 });
  assert.deepEqual(rangeOf("bytes=90-500", 100), { from: 90, to: 100 });
  assert.deepEqual(rangeOf("bytes=-500", 100), { from: 0, to: 100 });
  for (const bad of ["", null, "bytes=-", "bytes=5-2", "bytes=1-2,4-5", "lines=1-2", "bytes=x-", `bytes=${"9".repeat(40)}-`]) assert.equal(rangeOf(bad, 100), null, String(bad));
  assert.equal(rangeOf("bytes=100-", 100), "none");
});
