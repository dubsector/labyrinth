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
  assert.deepEqual(limitsOf(null, env), { month: 35, day: 2, texts: 8, note: 2 });
  assert.deepEqual(limitsOf(null, {}), { month: 20, day: 2, texts: 8, note: 2 });
  assert.match(await setOption(env, "claude", { month: "20", day: "lots" }), /in dollars/);
  assert.equal(await setOption(env, "claude", { month: "5", day: "0.50" }), "");
  assert.deepEqual(limitsOf(JSON.parse(env.store.get(KEYS.settings)), env), { month: 5, day: 0.5, texts: 8, note: 2 });
  assert.deepEqual(limitsOf({ claude: { month: 5, day: 0.5, texts: 1.5, note: 0 } }, env), { month: 5, day: 0.5, texts: 1.5, note: 0 });
  assert.deepEqual(limitsOf({ claude: { month: 5, day: 0.5, texts: null, note: "lots" } }, env), { month: 5, day: 0.5, texts: 8, note: 2 }, "those of their own were not set yet");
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

test("what the maze has written stays under its own limit, and leaves a piece of the shared ones", async () => {
  const at = { v: 1, day: "2026-12-27", month: "2026-12" };
  const spent = (kinds, limits = { month: 20, day: 2, texts: 8, note: 2 }) => world({ [KEYS.settings]: { claude: limits }, [KEYS.spend]: { ...at, kinds: Object.fromEntries(Object.entries(kinds).map(([kind, [month, day]]) => [kind, { month, day, n: 9, usd: 0.9 }])) } });
  assert.deepEqual(await roomFor(spent({}), "texts", NOW), { fit: 3, full: "" }, "the most it can cost counts, and not the 10 cents it usually does");
  assert.equal((await roomFor(spent({ texts: [7.5, 0] }), "texts", NOW)).fit, 1, "to the last cent");
  assert.deepEqual(await roomFor(spent({ texts: [7.51, 0] }), "texts", NOW), { fit: 0, full: "Less than $0.50 is left of its own limit of $8.00 for this month, and one can cost that much." });
  assert.deepEqual(await roomFor(spent({ note: [1.6, 0] }), "note", NOW), { fit: 0, full: "Less than $0.45 is left of its own limit of $2.00 for this month, and one can cost that much." });
  assert.equal((await roomFor(spent({ texts: [8, 0] }), "note", NOW)).fit, 3, "each has its own");
  const kept = { fit: 0, full: "Too little is left of the shared limits, or it is kept for the lookups." };
  assert.deepEqual(await roomFor(spent({ names: [19.6, 0] }), "texts", NOW), kept);
  assert.deepEqual(await roomFor(spent({ names: [2, 1.6] }), "texts", NOW), kept);
  assert.equal((await roomFor(spent({ names: [2, 1.5] }), "texts", NOW)).fit, 1, "the lookups had more than their piece, so nothing is kept for them");
  assert.deepEqual(await roomFor(spent({ note: [1.1, 1.1] }), "texts", NOW), kept, "they had none of it yet");
  // The lookups never notice.
  for (const texts of [[0, 0], [8, 0]]) assert.equal((await roomFor(spent({ texts }), "names", NOW)).fit, 15);
  assert.equal((await roomFor(spent({ names: [17.6, 0] }), "names", NOW)).fit, 20, "and what is kept is theirs");
});

test("until what is written had its turn, the lookups leave enough of the day to it", async () => {
  const SUNDAY = NOW, MONDAY = NOW + 86400000;
  const its = (now, { on = { texts: true, note: true }, kinds = {}, day = 2, key = "a key" } = {}) =>
    world({ ...settings(20, day), [KEYS.outside]: { v: 1, ...on }, [KEYS.spend]: { v: 1, day: new Date(now).toISOString().slice(0, 10), month: "2026-12", kinds } }, { LABYRINTH_CLAUDE_KEY: key });
  const names = (usd) => ({ names: { month: usd, day: usd, n: 0, usd: 0 } });
  const fit = async (now, more) => (await roomFor(its(now, more), "names", now)).fit;
  const all = Math.floor(2 / PAID.names.each);
  assert.equal(await fit(SUNDAY), Math.floor(1.4 / PAID.names.each));
  assert.equal(await fit(MONDAY), Math.floor((2 - 0.95 * 1.2) / PAID.names.each), "on a Monday there is the note as well");
  assert.deepEqual(await roomFor(its(SUNDAY, { kinds: names(1.35) }), "names", SUNDAY), { fit: 0, full: "The rest of today's limit of $2.00 waits for what is written for the maze." });
  assert.deepEqual(await roomFor(its(SUNDAY, { kinds: names(1.95) }), "names", SUNDAY), { fit: 0, full: "Today's limit of $2.00 is used up." });
  // The lookups had all they can, and both still have their turn.
  assert.equal((await roomFor(its(SUNDAY, { kinds: names(1.4) }), "texts", SUNDAY)).fit, 1);
  assert.equal((await roomFor(its(MONDAY, { kinds: { ...names(0.86), texts: { month: 0.5, day: 0.5, n: 1, usd: 0.5 } } }), "note", MONDAY)).fit, 1);
  // Nothing is held for one that is off, had its turn, has nothing left of its own, cannot be asked, or did not come until the evening.
  assert.equal(await fit(SUNDAY, { on: { texts: false } }), all);
  assert.equal(await fit(SUNDAY, { kinds: { texts: { month: 0.1, day: 0.1, n: 1, usd: 0.1 } } }), Math.floor(1.9 / PAID.names.each));
  assert.equal(await fit(SUNDAY, { kinds: { texts: { month: 7.9, day: 0, n: 9, usd: 7.9 } } }), all);
  assert.equal(await fit(SUNDAY, { key: "" }), all);
  assert.equal(await fit(SUNDAY + 15 * 3600000), all);
  // With a small limit the lookups keep their own piece.
  assert.equal(await fit(SUNDAY, { day: 0.8 }), Math.floor(0.5 / PAID.names.each));
});

test("for what the maze has written, the most it can cost stands in the books until the real cost is known", async () => {
  for (const kind of ["texts", "note"]) {
    const env = world();
    const settle = await charge(env, kind, 1, NOW);
    assert.equal(totalsOf(await readSpend(env, NOW)).month, PAID[kind].worst);
    await settle(undefined);
    assert.equal(totalsOf(await readSpend(env, NOW)).month, PAID[kind].worst);
    await (await charge(env, kind, 1, NOW))(0.2);
    assert.equal(totalsOf(await readSpend(env, NOW)).month, Math.round((PAID[kind].worst + 0.2) * 1e4) / 1e4);
  }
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

test("a copy of the books from before the charge does not make the real cost disappear", async () => {
  const env = world();
  await (await charge(env, "texts", 1, NOW))(0.1);
  const old = env.store.get(KEYS.spend);
  const settle = await charge(env, "texts", 1, NOW);
  env.store.set(KEYS.spend, old);
  await settle(0.2);
  assert.deepEqual((await readSpend(env, NOW)).kinds.texts, { month: 0.3, day: 0.3, n: 2, usd: 0.3 });
  const first = world();
  const settled = await charge(first, "note", 1, NOW);
  first.store.delete(KEYS.spend);
  await settled(0.2);
  assert.deepEqual((await readSpend(first, NOW)).kinds.note, { month: 0.2, day: 0.2, n: 1, usd: 0.2 }, "not even where there was none");
});

test("two of a kind at the same time leave the books at what both cost, whichever ends first", async () => {
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    const env = world();
    const settles = [await charge(env, "names", 4, NOW), await charge(env, "names", 4, NOW), await charge(env, "names", 4, NOW)];
    for (const i of order) await settles[i](0.2);
    assert.deepEqual((await readSpend(env, NOW)).kinds.names, { month: 0.6, day: 0.6, n: 12, usd: 0.6 }, `${order}`);
    assert.deepEqual((await readSpend(env, NOW)).open, [], "and none is left open");
  }
  // One that never ends keeps what was written down for it, and only that.
  const env = world();
  await charge(env, "names", 1, NOW);
  await (await charge(env, "names", 1, NOW))(0.2);
  assert.equal((await readSpend(env, NOW)).kinds.names.month, Math.round((PAID.names.each + 0.2) * 1e4) / 1e4);
  for (let i = 0; i < 30; i++) await charge(env, "names", 1, NOW);
  assert.equal((await readSpend(env, NOW)).open.length, 20, "the list of those does not grow for ever");
  assert.deepEqual(normalizeSpend({ v: 1, open: [7, null, "a"] }, NOW).open, ["a"]);
  assert.deepEqual(normalizeSpend({ v: 1, open: "abc" }, NOW).open, []);
});

test("a cost that is known after midnight leaves the new day and the new month alone", async () => {
  const late = Date.UTC(2026, 11, 30, 23, 59, 50);
  for (const [days, month] of [[0, 0.3], [1, 0.1]]) {
    const [begun, next] = [late + days * 86400000, late + days * 86400000 + 60000];
    const env = world();
    const settle = await charge(env, "texts", 1, begun);
    await (await charge(env, "names", 1, next))(0.1);
    await settle(0.2);
    const spend = await readSpend(env, next);
    assert.deepEqual([spend.kinds.texts.day, spend.kinds.names.day, totalsOf(spend).day], [0, 0.1, 0.1], "what others spent today is still there");
    assert.ok(Math.abs(totalsOf(spend).month - month) < 1e-9, `${totalsOf(spend).month}`);
    assert.deepEqual([spend.kinds.texts.usd, spend.kinds.texts.n], [0.2, 1]);
  }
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
