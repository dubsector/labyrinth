// The decoys as weeks go by: some of it changes, none of it within a week, and
// what was there before is still there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { labyrinth } from "../src/trap.js";
import { faults } from "./lint.mjs";

const WEEK = 7 * 86400 * 1000;
const MONDAY = Date.UTC(2027, 0, 4);
const ask = async (path, now) => {
  let kind;
  const res = labyrinth(new Request(`https://site.test${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } }), { delayMs: 1, maxMs: 5, now, onHit: (h) => (kind = h.kind) });
  return res && { kind, headers: res.headers, type: res.headers.get("content-type"), status: res.status, text: await res.text() };
};
const PATHS = Array.from({ length: 80 }, (_, i) => `/app${i}/backup.sql`);

test("nothing changes within a week, and an eighth of it at the end of one", async () => {
  const at = async (now) => Promise.all(PATHS.map(async (path) => (await ask(path, now)).text));
  const first = await at(MONDAY);
  assert.deepEqual(await at(MONDAY + WEEK - 1000), first);
  let last = first;
  let turned = 0;
  for (let i = 1; i <= 8; i++) {
    const next = await at(MONDAY + i * WEEK);
    const changed = next.filter((text, j) => text !== last[j]).length;
    assert.ok(changed > 0 && changed < 30, String(changed));
    turned += changed;
    last = next;
  }
  assert.equal(turned, PATHS.length, "each of them once in eight weeks");
});

test("a folder of backups has a new dump every week, and the old ones still answer", async () => {
  const dumps = async (now) => [...(await ask("/admin/backup/", now)).text.matchAll(/href="(db-\d{8}\.sql)"/g)].map((m) => m[1]);
  assert.deepEqual(await dumps(MONDAY), ["db-20261227.sql", "db-20270103.sql"]);
  assert.deepEqual(await dumps(MONDAY + WEEK), ["db-20270103.sql", "db-20270110.sql"]);
  assert.equal((await ask("/admin/backup/db-20261227.sql", MONDAY + 9 * WEEK)).kind, "sql");
});

test("the repository's log grows by a line a week, up to half a year, and never runs ahead", async () => {
  const log = async (now) => (await ask("/.git/logs/HEAD", now)).text.trim().split("\n");
  const [a, b, late] = [await log(MONDAY), await log(MONDAY + WEEK), await log(MONDAY + 200 * WEEK)];
  assert.equal(b.length, a.length + 1);
  assert.deepEqual(b.slice(0, a.length), a);
  assert.equal(late.length, 27);
  assert.match((await ask("/.git/COMMIT_EDITMSG", MONDAY)).text, /^release 2027\.01\n$/);
  for (const [lines, now] of [[a, MONDAY], [late, MONDAY + 200 * WEEK]]) {
    const times = lines.map((line) => Number(/> (\d+) /.exec(line)[1]));
    assert.deepEqual([...times].sort((x, y) => x - y), times);
    // Written within half an hour of the week's start at the latest.
    assert.ok(times.at(-1) * 1000 <= now + 1800 * 1000);
  }
  const page = await ask("/.git/logs/HEAD", MONDAY + 200 * WEEK);
  const bytes = new TextEncoder().encode(page.text);
  assert.deepEqual(faults({ ...page, bytes: bytes.subarray(0, 4000) }), []);
});
