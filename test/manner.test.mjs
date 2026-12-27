// Every installation answers in its own way (manner.js).
import test from "node:test";
import assert from "node:assert/strict";
import { mannerOf } from "../src/manner.js";
import { roomFor } from "../src/patience.js";
import { withLabyrinth } from "../src/index.js";

console.log = () => {};
const A = "a".repeat(40);
const B = "b".repeat(40);
const headers = (secret, host, is = "file", more = {}) => {
  const out = { "content-type": "text/plain", "cache-control": "no-store, no-transform", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff", ...(is === "page" ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox allow-forms" } : {}) };
  mannerOf(secret, host).dress(out, { is, path: "/.env", body: new TextEncoder().encode("X=1\n"), now: Date.UTC(2026, 11, 27), ...more });
  return out;
};

test("waits differ by installation, name and address, and are as long on average as was meant", () => {
  const at = (secret, host, path, random = () => 0.5) => mannerOf(secret, host).time(45000, path, { random });
  const all = [at(A, "one.test", "/.env"), at(B, "one.test", "/.env"), at(A, "two.test", "/.env"), at(A, "one.test", "/.env.local")];
  assert.equal(new Set(all).size, 4);
  assert.equal(at(A, "one.test", "/.env"), all[0]);
  assert.notEqual(at(A, "one.test", "/.env", () => 0.9), all[0], "nor is it twice the same");
  const many = Array.from({ length: 4000 }, (_, i) => mannerOf(A, "one.test").time(10000, `/${i}`));
  const mean = many.reduce((sum, one) => sum + one, 0) / many.length;
  assert.ok(mean > 9800 && mean < 10200, String(mean));
  assert.ok(Math.min(...many) < 7600 && Math.max(...many) > 12400 && Math.min(...many) >= 7000 && Math.max(...many) <= 13000);
});

test("never past what a bot is known to wait for, and past it where that is tried", () => {
  const manner = mannerOf(A, "one.test");
  const spread = (ms, room) => Array.from({ length: 500 }, (_, i) => manner.time(ms, `/${i}`, room));
  const limit = { limit: 20000 };
  const known = spread(18000, roomFor(limit, 18000, { longest: 60000 }));
  assert.ok(Math.max(...known) <= 18000 && Math.min(...known) >= 14700, `${Math.min(...known)} ${Math.max(...known)}`);
  assert.ok(Math.min(...spread(26000, roomFor(limit, 26000, { longest: 60000 }))) > 20000 * 1.05);
  assert.ok(Math.max(...spread(60000, roomFor(null, 60000, { longest: 60000 }))) <= 60000);
  assert.ok(Math.max(...spread(10000, roomFor(null, 10000, { door: true, longest: 60000 }))) <= 11000, "a door hardly longer than it has sat through");
});

test("no set of headers is the same everywhere, and none lets an answer be kept", () => {
  for (const is of ["file", "page", "api"]) {
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      const got = headers(A, `site${i}.test`, is);
      assert.match(got["cache-control"], /no-store|no-cache|private|must-revalidate/);
      assert.doesNotMatch(got["cache-control"], /no-transform/);
      if (is === "page") {
        assert.match(got["content-security-policy"], /^default-src 'none'; style-src 'unsafe-inline'; (?:[a-z-]+ 'none'; )*sandbox allow-forms$/);
        assert.match(got["x-robots-tag"], /noindex|none/);
        assert.equal(got["x-content-type-options"], "nosniff");
      } else assert.equal(got["x-robots-tag"], undefined);
      seen.add(JSON.stringify([got["cache-control"], got["x-robots-tag"], got["content-security-policy"], got["x-content-type-options"], Object.keys(got).sort()]));
    }
    assert.ok(seen.size >= 15, `${is}: ${seen.size}`);
  }
  assert.deepEqual(headers(A, "one.test"), headers(A, "one.test"), "one name answers the same way each time");
  assert.match(headers(A, "one.test", "file", { relayed: true })["cache-control"], /, no-transform$/);
  const own = { "cache-control": "no-cache", etag: 'W/"1"' };
  const kept = { ...own };
  mannerOf(A, "one.test").dress(kept, { is: "file", own, path: "/x", body: new Uint8Array(3) });
  assert.deepEqual([kept["cache-control"], kept.etag, kept["last-modified"]], ["no-cache", 'W/"1"', undefined]);
});

test("a file was written on the last day it names, and never in the future", () => {
  const body = new TextEncoder().encode("# made 2026-03-04, checked 2026-05-06, next 2027-01-01\n");
  const dates = Array.from({ length: 40 }, (_, i) => headers(A, `s${i}.test`, "file", { body })["last-modified"]).filter(Boolean);
  assert.ok(dates.length > 10 && dates.every((one) => /06 May 2026/.test(one)), dates[0]);
  // With a time of day it is that moment, however it is written.
  const at = (text, more = {}) => new Set(Array.from({ length: 40 }, (_, i) => headers(A, `s${i}.test`, "file", { body: new TextEncoder().encode(text), ...more })["last-modified"]).filter(Boolean));
  for (const text of ["# made on 2026-05-06 at 07:08:09 UTC, before that on 2026-03-04\n", '{"updated_at":"2026-05-06T07:08:09Z"}\n', "-- Dump completed on 2026-05-06  7:08:09\n", "[2026-05-05 23:00:00] a\n[2026-05-06 07:08:09] b\n"]) assert.deepEqual([...at(text)], ["Wed, 06 May 2026 07:08:09 GMT"], text);
  assert.ok([...at("at 2026-05-05 10:00:00, looked at again 2026-05-06\n")].every((one) => /06 May 2026/.test(one)), "a later day wins");
  assert.deepEqual([...at("ref: refs/heads/main\n", { when: 1778051289 })], ["Wed, 06 May 2026 07:08:09 GMT"]);
});

test("on a whole request: a HEAD takes a moment and says what the GET says", async () => {
  const env = { LABYRINTH_KEY: "k".repeat(40), LABYRINTH_DELAY_MS: "60", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "100" };
  const site = withLabyrinth({ fetch: async () => new Response("", { status: 404 }) });
  const ask = async (method) => {
    const began = Date.now();
    const res = await site.fetch(new Request("https://one.test/.env", { method, headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x" } }), env, { waitUntil() {} });
    return { ms: Date.now() - began, length: (await res.arrayBuffer()).byteLength, headers: Object.fromEntries(res.headers) };
  };
  const [head, get] = [await ask("HEAD"), await ask("GET")];
  assert.ok(head.ms >= 85 && head.ms < 900, String(head.ms));
  assert.equal(head.headers["content-length"], String(get.length));
  delete head.headers["content-length"];
  delete get.headers["content-length"];
  assert.deepEqual(head.headers, get.headers);
});
