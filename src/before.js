// @ts-check
// Learning in an account of its own (node.js). It runs the same steps as the dashboard
// does for its sites, on the records of this account, and keeps what comes out in its own
// store, where the trap reads it. Nobody is asked and nothing is paid for: what is not
// clear stays open. The dashboard gets four numbers of it.
//
// A site that moved here was trapping before, and its older records are in the other
// account. The dashboard hands over their sums (learned.js), which are added to those of
// this account for as long as they would count there.
import { KEYS, readDocForChange, writeDoc } from "./store.js";
import { normalizeRules } from "./rules.js";
import { normalizeDecisions } from "./decide.js";

const DAY = 86400;
// For how many days each counts, as in daily.js and returning.js.
export const LASTS = { pacing: 28, networks: 30 };
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const listOf = (value) => (Array.isArray(value) ? value.filter((r) => r && typeof r === "object") : []);

// Rows with the same of `by` become one, each other number as `how` says.
function together(rows, by, how) {
  const out = new Map();
  for (const r of rows) {
    const key = by.map((k) => String(r[k])).join("\n");
    const had = out.get(key);
    if (!had) out.set(key, { ...r });
    else for (const [k, put] of Object.entries(how)) had[k] = had[k] === undefined || r[k] === undefined ? undefined : put(num(had[k]), num(r[k]));
  }
  return [...out.values()];
}
const plus = (a, b) => a + b;
export const addPacing = (own, had) => ({
  arms: together([...own.arms, ...listOf(had.arms)], ["type", "tag"], { bots: plus, sum: plus, sq: plus }),
  waits: together([...own.waits, ...listOf(had.waits)], ["type", "completed", "sec"], { n: plus }),
  says: together([...own.says, ...listOf(had.says)], ["type", "tag"], { bots: plus, sum: plus, sq: plus }),
});
export const addNetworks = (own, had, now) =>
  together([...own, ...listOf(had.rows).filter((r) => num(r.last) > now / 1000 - LASTS.networks * DAY)], ["ip"], { first: Math.min, last: Math.max, quits: plus, least: Math.min, most: Math.max }).sort((a, b) => num(b.last) - num(a.last));

// What was handed over, for a step that adds it to its own rows, or null.
export const beforeOf = (kept, now) => async (what) => {
  const had = await kept(what);
  return had && num(had.at) > now / 1000 - LASTS[what] * DAY ? had : null;
};

// The rules and decisions that were handed over. The rules are the dashboard's to say, and
// what was decided here since stays.
/** @type {(env: any, said: any, base?: any) => Promise<void>} */
export async function takePaths(env, said, base = null) {
  const rules = normalizeRules(await readDocForChange(env, KEYS.rules));
  // base: what an earlier round came to. The dashboard looks back only so far, and what it
  // can't see any more must not be lost here.
  const both = Object.fromEntries(["bait", "labels", "dismissed"].map((k) => [k, [...((said.rules && said.rules[k]) || []), ...((base && base[k]) || [])]]));
  const given = normalizeRules({ v: 1, ...both });
  const next = { ...rules, bait: given.bait, labels: given.labels, dismissed: given.dismissed };
  if (JSON.stringify(next) !== JSON.stringify(rules)) await writeDoc(env, KEYS.rules, next);
  const mine = normalizeDecisions(await readDocForChange(env, KEYS.decisions));
  const theirs = normalizeDecisions(said.decisions);
  const all = normalizeDecisions({ ...mine, ...Object.fromEntries(["bait", "labels", "sorts"].map((k) => [k, [...mine[k], ...theirs[k]]])) });
  if (JSON.stringify(all) !== JSON.stringify(mine)) await writeDoc(env, KEYS.decisions, all);
}
// What the rounds came to so far, for takePaths.
export async function baseOf(env) {
  const { bait, labels, dismissed } = normalizeRules(await readDocForChange(env, KEYS.rules));
  return { bait, labels, dismissed };
}
// The switches on the Learning page hold for every account.
export async function takeSwitches(env, doc) {
  const had = await readDocForChange(env, KEYS.rules);
  const rules = normalizeRules(had);
  const { paused } = normalizeRules(doc);
  if (!had || JSON.stringify(paused) !== JSON.stringify(rules.paused)) await writeDoc(env, KEYS.rules, { ...rules, paused });
}

// { traps, names, networks, at }: how much was learned here, for the dashboard.
export async function countLearned(env) {
  const [decisions, returning] = await Promise.all([KEYS.decisions, KEYS.returning].map((key) => readDocForChange(env, key)));
  /** @type {any} */
  const { bait, labels } = normalizeDecisions(decisions);
  const networks = returning && returning.networks && typeof returning.networks === "object" ? Object.keys(returning.networks).length : 0;
  return { traps: bait.length, names: labels.length, networks, at: Math.floor(Math.max(0, ...[...bait, ...labels].map((d) => d.at)) / 1000) };
}

// One piece in a minute of its own, as each may take most of what a run is allowed.
// minute: of the hour. Returns [what the log calls it, the work] or null.
export function pieceFor(env, minute, now) {
  const hour = Math.floor(now / 3600000);
  // What is paid for is asked only by the dashboard.
  const own = { ...env, LABYRINTH_CLAUDE_KEY: "" };
  if (minute === 33) return ["learning", async () => (await import("./daily.js")).tick(own, { now }).then((r) => r.note)];
  if (minute === 38 && hour % 3 === 1) return ["campaigns", async () => (await import("./gangs.js")).noteGangs(own, { now })];
  if (minute === 43) return ["coming back", async () => (await import("./returning.js")).noteReturning(own, now)];
  if (minute === 48)
    return ["new patterns", async () => {
      const { dayDone, tick } = await import("./daily.js");
      return dayDone(await readDocForChange(own, KEYS.job), now) ? (await tick(own, { now, check: true })).note : "";
    }];
  return null;
}
