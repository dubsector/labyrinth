// Copies of the Worker in one data center share what they read from the store.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NEAR, near, nearOne } from "../src/near.js";
import { forget, labyrinthFetch } from "../src/index.js";
import { KEYS } from "../src/store.js";

function cloudflare() {
  const kept = new Map();
  const cache = { kept, down: false, match: async (url) => { if (cache.down) throw new Error("down"); return kept.get(url)?.clone(); }, put: async (url, res) => { if (cache.down) throw new Error("down"); kept.set(url, res); } };
  globalThis.caches = { default: cache };
  return cache;
}
function store(docs, more = {}) {
  const kv = { reads: [], full: false, get: async (key, how) => { if (kv.full) throw new Error("KV get() limit exceeded for the day."); kv.reads.push([key, how]); return docs[key] ?? null; } };
  return { kv, env: { ...more, LABYRINTH_KV: kv } };
}
const real = Date.now;
afterEach(() => {
  delete globalThis.caches;
  Date.now = real;
  forget();
});
const later = (seconds) => void (Date.now = () => real() + seconds * 1000);

test("the first copy reads, the others take what it left, for five minutes at most", async () => {
  cloudflare();
  const docs = { a: { n: 1 } };
  const { kv, env } = store(docs);
  assert.deepEqual(await near(env, ["a", "b"]), [{ n: 1 }, null]);
  docs.a = { n: 2 };
  assert.deepEqual(await near(env, ["a", "b"]), [{ n: 1 }, null]);
  assert.equal(kv.reads.length, 2);
  assert.ok(NEAR.cache + NEAR.store <= 300 && kv.reads.every(([, how]) => how.type === "json" && how.cacheTtl === NEAR.store));
  later(NEAR.cache + 1);
  assert.deepEqual(await near(env, ["a", "b"]), [{ n: 2 }, null]);
  assert.deepEqual(await near({ ...env, LABYRINTH_DATASET: "another" }, ["a", "b"]), [{ n: 2 }, null]);
  assert.equal(kv.reads.length, 6, "another Labyrinth on the same domain has its own");
});

test("on a day that the free reads are used up, the last copy goes on", async () => {
  cloudflare();
  const { kv, env } = store({ a: 5 });
  await nearOne(env, "a");
  kv.full = true;
  later(6 * 3600);
  assert.equal(await nearOne(env, "a"), 5);
  await assert.rejects(nearOne(env, "never read"), /limit exceeded/);
});

test("without a cache, with one that is down, or with nonsense in it, the store is read as before", async () => {
  const { kv, env } = store({ a: 5 });
  assert.equal(await nearOne(env, "a"), 5);
  const cache = cloudflare();
  cache.down = true;
  assert.equal(await nearOne(env, "a"), 5);
  cache.down = false;
  await nearOne(env, "a");
  for (const text of ["<html>", "null", "[]", '{"at":1}', '{"at":"x","docs":[1]}', `{"at":${real()},"docs":[1,2]}`]) {
    for (const url of cache.kept.keys()) cache.kept.set(url, new Response(text));
    assert.equal(await nearOne(env, "a"), 5, text);
  }
  assert.equal(kv.reads.length, 9);
});

test("a hundred new copies of a trap cost no more reads than one", async () => {
  cloudflare();
  const { kv, env } = store({ [KEYS.sites]: { v: 1, sites: [{ host: "example.com", name: "", at: 1 }] } }, { LABYRINTH_KEY: "k".repeat(40), LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3" });
  let reads = 0;
  for (let i = 0; i < 100; i++) {
    forget();
    const res = await labyrinthFetch(new Request("https://example.com/.env", { headers: { "cf-connecting-ip": "192.0.2.9" } }), env, { waitUntil: () => {} });
    assert.equal(res.status, 200);
    await res.body.cancel();
    if (i === 0) reads = kv.reads.length;
  }
  assert.ok(reads >= 6 && reads <= 12, String(reads));
  assert.equal(kv.reads.length, reads);
});
