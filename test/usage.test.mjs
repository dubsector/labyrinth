// How much of the day's free requests is gone?
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowance, usedToday, runningLow, shareToday, noteUsage, noteStore } from "../src/usage.js";
import { heading } from "../src/shell.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 16, 30);
const ENV = { CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "SECRET" };
const rows = (list) => ({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: list.map(([scriptName, requests]) => ({ sum: { requests }, dimensions: { scriptName } })) }] } } });

async function answering(body, work, status = 200) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => (asked.push([String(url), init]), Response.json(body, { status }));
  try {
    return { out: await work(), asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("today's requests are added up by Worker, from midnight UTC", async () => {
  const { out, asked } = await answering(rows([["site", 10], ["labyrinth", 500], ["site", 15]]), () => usedToday(ENV, NOW));
  assert.deepEqual(out, { used: 525, workers: [{ name: "labyrinth", n: 500 }, { name: "site", n: 25 }] });
  const { query } = JSON.parse(asked[0][1].body);
  assert.match(query, /datetime_geq: "2026-12-25T00:00:00Z", datetime_leq: "2026-12-25T16:30:00Z"/);
  assert.ok(!query.includes("SECRET") && !asked[0][0].includes("SECRET"));
});

test("an answer without the numbers is a failure, never a zero", async () => {
  for (const [body, status] of [[{ data: null, errors: [{ message: "SECRET" }] }, 200], [{}, 200], [{ data: { viewer: { accounts: [] } } }, 200], [{}, 403]])
    await assert.rejects(answering(body, () => usedToday(ENV, NOW), status), (err) => !err.message.includes("SECRET"));
  await assert.rejects(usedToday({ ...ENV, CF_ACCOUNT_ID: '" }) { x' }, NOW));
});

test("written down only when it runs low, and gone the next day", async () => {
  const run = async (n, before = null) => {
    let saved = null;
    const env = { ...ENV, LABYRINTH_KV: { get: async (key, how) => (key === KEYS.usage && before ? (how ? before : JSON.stringify(before)) : null), put: async (key, text) => void (saved = JSON.parse(text)) } };
    const { out } = await answering(rows([["a", n]]), () => noteUsage(env, { now: NOW }));
    return { out, saved };
  };
  assert.deepEqual(await run(59000), { out: "59000 of 100000 requests today", saved: null });
  // From 60 in 100 on the maze closes, and the pages say nothing yet.
  const { saved: closing } = await run(61000);
  assert.deepEqual([shareToday(closing, NOW), shareToday(closing, NOW + 86400000), runningLow(closing, NOW)], [0.61, 0, 0]);
  assert.equal((await run(70000, closing)).saved, null);
  assert.equal(runningLow((await run(81000, closing)).saved, NOW), 0.81);
  const { saved } = await run(85000);
  assert.equal(runningLow(saved, NOW), 0.85);
  assert.equal(runningLow(saved, NOW + 86400000), 0);
  assert.equal((await run(90000, saved)).saved, null);
  assert.equal(runningLow((await run(120000, saved)).saved, NOW), 1);
  for (const bad of [null, 5, {}, { day: "2026-12-25", share: "x" }]) assert.equal(runningLow(bad, NOW), 0);
});

test("another plan, or none of it", async () => {
  assert.deepEqual([{}, { LABYRINTH_DAILY_REQUESTS: "500000" }, { LABYRINTH_DAILY_REQUESTS: "0" }, { LABYRINTH_DAILY_REQUESTS: "lots" }].map(allowance), [100000, 500000, 0, 100000]);
  assert.equal(await noteUsage({ ...ENV, LABYRINTH_KV: {}, LABYRINTH_DAILY_REQUESTS: "0" }), "skipped");
});

test("the warning is on every page, only while it is true", () => {
  assert.match(heading({ email: "o@example.com", low: 0.85 }, "", "home"), /Over 85% of today's free Cloudflare requests/);
  assert.match(heading({ email: "o@example.com", low: 1 }, "", "home"), /used up/);
  assert.ok(!heading({ email: "o@example.com", low: 0 }, "", "home").includes("requests"));
});

test("what was read from the store and written to it, and a warning before it runs out", async () => {
  const told = (list) => ({ data: { viewer: { accounts: [{ kvOperationsAdaptiveGroups: list.map(([date, actionType, requests]) => ({ sum: { requests }, dimensions: { date, actionType } })) }] } } });
  const usual = [["2026-12-25", "read", 40000], ["2026-12-25", "read", 1000], ["2026-12-25", "write", 300], ["2026-12-24", "read", 9], ["2026-12-22", "write", 7], ["2026-12-01", "read", 5], ["2026-12-25", "other", 5]];
  const { out, asked } = await answering(told(usual), () => noteStore(ENV, { now: NOW }));
  assert.equal(out, "today 41000 of 100000 reads, 300 of 1000 writes; before: 9 and 0, 0 and 0, 0 and 7");
  assert.match(JSON.parse(asked[0][1].body).query, /kvOperationsAdaptiveGroups\(limit: 1000, filter: \{ date_geq: "2026-12-22", date_leq: "2026-12-25" \}\)/);
  await assert.rejects(answering(told([...usual, ["2026-12-25", "write", 500]]), () => noteStore(ENV, { now: NOW })), /800 of 1000 free writes of the store are gone/);
  await assert.rejects(answering({ data: null }, () => noteStore(ENV, { now: NOW })), /did not give the numbers/);
  assert.equal(await noteStore({ ...ENV, LABYRINTH_DAILY_REQUESTS: "500000" }, { now: NOW }), "skipped", "another plan has other limits");
});
