// The owner's two limits in dollars, and the books they are held to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { charge, eachOf, limitsOf, normalizeSpend, PAID, readSpend, roomFor, totalsOf } from "../src/spend.js";
import { dollarsOf, setOption } from "../src/options.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 27, 5, 17);
function world(docs = {}, env = {}) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, LABYRINTH_KV: { get: async (k, how) => (store.has(k) ? (how ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) }, ...env };
}
const settings = (month, day) => ({ [KEYS.settings]: { claude: { month, day } } });

test("an amount is dollars and cents, or nothing", () => {
  for (const [text, amount] of [["20", 20], ["0.50", 0.5], [" $1.25 ", 1.25], [".5", 0.5], ["0", 0], ["1,50", 1.5], ["1000", 1000], [20, 20]]) assert.equal(dollarsOf(text), amount, String(text));
  for (const bad of ["", null, "-1", "1e3", "1.234", "1001", "abc", "Infinity", "0x10", "<b>5"]) assert.equal(dollarsOf(bad), null, String(bad));
});

test("what the page says counts, and the variable is only where it starts", async () => {
  const env = world({}, { LABYRINTH_CLAUDE_BUDGET_USD: "35" });
  assert.deepEqual(limitsOf(null, env), { month: 35, day: 2 });
  assert.deepEqual(limitsOf(null, {}), { month: 20, day: 2 });
  assert.match(await setOption(env, "claude", { month: "20", day: "lots" }), /in dollars/);
  assert.equal(await setOption(env, "claude", { month: "5", day: "0.50" }), "");
  assert.deepEqual(limitsOf(JSON.parse(env.store.get(KEYS.settings)), env), { month: 5, day: 0.5 });
});

test("nothing starts unless what it usually costs still fits both", async () => {
  const at = { v: 1, day: "2026-12-27", month: "2026-12" };
  const env = (month, day) => world({ ...settings(5, 0.5), [KEYS.spend]: { ...at, kinds: { names: { month, day, n: 10, usd: 1 } } } });
  assert.equal((await roomFor(env(1, 0.1), "names", NOW)).fit, 4);
  assert.deepEqual(await roomFor(env(1, 0.45), "names", NOW), { fit: 0, full: "Today's limit of $0.50 is used up." });
  assert.deepEqual(await roomFor(env(4.95, 0), "names", NOW), { fit: 0, full: "This month's limit of $5.00 is used up." });
  assert.equal((await roomFor(env(4.95, 0.5), "names", NOW + 5 * 86400000)).fit, 5, "a new month, and a new day");
  assert.equal((await roomFor(world(settings(0, 0)), "attacks", NOW)).fit, 0, "nothing means nothing");
});

test("the usual cost is written down before, and the real one after", async () => {
  const env = world();
  const settle = await charge(env, "attacks", 5, NOW);
  assert.equal(totalsOf(await readSpend(env, NOW)).day, PAID.attacks.each * 5, "one that is cut short stays paid for");
  await settle(0.2);
  const spend = await readSpend(env, NOW);
  assert.deepEqual([totalsOf(spend), spend.kinds.attacks.n, eachOf(spend, "attacks")], [{ month: 0.2, day: 0.2 }, 5, 0.04]);
  await (await charge(env, "attacks", 5, NOW))(0);
  assert.deepEqual((await readSpend(env, NOW)).kinds.attacks, { month: 0.2, day: 0.2, n: 5, usd: 0.2 }, "a refused one cost nothing and does not count");
  await (await charge(env, "names", 1, NOW))(undefined);
  assert.equal((await readSpend(env, NOW)).kinds.names.month, PAID.names.each, "nobody knows, so it stands");
});

test("what was spent before there were books is taken over", async () => {
  const names = { v: 1, day: "2026-12-27", usdToday: 0.33, month: "2026-12", spentUsd: 1.63, names: { a: { tries: 1 }, b: { tries: 2 } } };
  const env = world({ [KEYS.names]: names, [KEYS.inbox]: { v: 1, research: { month: "2026-12", day: "2026-12-26", spentUsd: 0.3, last: { usd: 0.3, asked: 6 } } } });
  const spend = await readSpend(env, NOW);
  assert.deepEqual(totalsOf(spend), { month: 1.93, day: 0.33 });
  assert.deepEqual([spend.kinds.names.n, spend.kinds.tools.n, spend.kinds.attacks.n], [3, 6, 0]);
  await (await charge(env, "names", 1, NOW))(0.1);
  env.store.delete(KEYS.names);
  assert.deepEqual(totalsOf(await readSpend(env, NOW)), { month: 2.03, day: 0.43 });
  assert.deepEqual(totalsOf(await readSpend(env, NOW + 31 * 86400000)), { month: 0, day: 0 });
});

test("a damaged document is read as nothing", () => {
  for (const doc of [null, 5, { v: 1, kinds: 7 }, { v: 1, day: "2026-12-27", month: "2026-12", kinds: { names: { month: "x", day: -4, n: NaN, usd: {} }, evil: {} } }]) {
    const spend = normalizeSpend(doc, NOW);
    assert.deepEqual([totalsOf(spend), Object.keys(spend.kinds)], [{ month: 0, day: 0 }, Object.keys(PAID)]);
  }
});
