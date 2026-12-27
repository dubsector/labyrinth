// What asking Claude has cost, and the two limits in dollars the owner sets on the
// Settings page. All ways of asking (new names, tools without a name, attacks
// that nothing explains, paths left to the owner, and what the maze has written) share them. The amounts are
// estimates, from the usage each answer reports.
//
// The new lines for the maze (text-day.js) and the weekly note (the same file) have a limit a month of their own besides, and leave a
// piece of the shared ones to the lookups. They cannot go past any of these: one of them only begins where the most it can cost
// still fits, not what it usually does, and that much stands in the books until the real amount is known.
//
// Nothing is asked unless what it usually costs still fits both limits, and that much is
// written down before the call. What it really cost takes its place after. So a run that
// is cut short is paid for in the books, and is not paid for again and again.
import { KEYS, readDocForChange, writeDoc } from "./store.js";
import { dollarsOf, normalizeOptions } from "./options.js";

// keep: how much of both limits those with a limit of their own leave to the others.
export const SPEND = { month: 20, day: 2, most: 1000, sure: 3, keep: { month: 2, day: 0.5 } };
// What one usually costs, until a few have shown it. own: the limit a month that only these have, until the owner sets another.
// worst: the most one can cost, with every token used that its questions allow (text-ask.js).
export const PAID = {
  names: { name: "Unknown names", each: 0.13 }, tools: { name: "Tools without a name", each: 0.06 }, attacks: { name: "Unknown attacks", each: 0.06 }, paths: { name: "Unknown paths", each: 0.06 },
  // The one who writes and the one who checks, together.
  texts: { name: "New versions for the maze", each: 0.2, own: 8, worst: 0.5 },
  note: { name: "The weekly note", each: 0.2, own: 2, worst: 0.45 },
};

const num = (value) => (Number(value) > 0 ? Number(value) : 0);
const money = (value) => Math.round(num(value) * 10000) / 10000;

// What the page says counts. LABYRINTH_CLAUDE_BUDGET_USD is only where the month
// starts from, until the owner has saved limits of their own.
// Returns { month, day, texts, note }: the two shared limits, and those of their own.
export function limitsOf(options, env) {
  const { month = null, day = null } = normalizeOptions(options).claude || {};
  const shared = month === null || day === null ? { month: Math.min(num(env && env.LABYRINTH_CLAUDE_BUDGET_USD) || SPEND.month, SPEND.most), day: SPEND.day } : { month, day };
  const saved = (options && typeof options === "object" && options.claude) || {};
  const own = Object.entries(PAID).filter(([, one]) => one.own).map(([kind, one]) => [kind, dollarsOf(saved[kind]) ?? one.own]);
  return { ...shared, ...Object.fromEntries(own) };
}

export function normalizeSpend(doc, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const from = doc && typeof doc === "object" && doc.v === 1 ? doc : {};
  const had = from.kinds && typeof from.kinds === "object" ? from.kinds : {};
  const kinds = {};
  for (const kind of Object.keys(PAID)) {
    const k = Object.hasOwn(had, kind) && had[kind] && typeof had[kind] === "object" ? had[kind] : {};
    kinds[kind] = { month: from.month === month ? money(k.month) : 0, day: from.day === day ? money(k.day) : 0, n: Math.round(num(k.n)), usd: money(k.usd) };
  }
  // open: the charges whose real amount is not known yet, the newest twenty. Some never get one.
  const open = (Array.isArray(from.open) ? from.open : []).filter((id) => typeof id === "string").slice(-20);
  return { v: 1, day, month, kinds, open };
}

// Before there was one document for it, each way of asking kept its own count.
function fromBefore([names, inbox, unknown], now) {
  const { day, month } = normalizeSpend(null, now);
  const of = (doc) => (doc && typeof doc === "object" ? doc : {});
  const [n, r, u] = [of(names), of(of(inbox).research), of(unknown)];
  const last = of(r.last);
  const tried = Object.values(of(n.names)).reduce((sum, one) => sum + num(of(one).tries), 0);
  const one = (doc, today, count, usd) => ({ month: doc.month === month ? doc.spentUsd : 0, day: doc.day === day ? today : 0, n: count, usd });
  // How many the older research asked about is known only of its last run.
  return normalizeSpend({ v: 1, day, month, kinds: { names: one(n, n.usdToday, tried, tried ? n.spentUsd : 0), tools: one(r, last.usd, last.asked, last.usd), attacks: one(u, 0, 0, 0) } }, now);
}
export async function readSpend(env, now = Date.now()) {
  const doc = await readDocForChange(env, KEYS.spend);
  return doc ? normalizeSpend(doc, now) : fromBefore(await Promise.all([KEYS.names, KEYS.inbox, KEYS.unknown].map((key) => readDocForChange(env, key))), now);
}

export function totalsOf(spend) {
  const all = Object.values(spend.kinds);
  return { month: money(all.reduce((sum, k) => sum + k.month, 0)), day: money(all.reduce((sum, k) => sum + k.day, 0)) };
}
// What one costs: the average of the real ones, once there are a few.
export const eachOf = (spend, kind) => (spend.kinds[kind].n >= SPEND.sure && spend.kinds[kind].usd > 0 ? spend.kinds[kind].usd / spend.kinds[kind].n : PAID[kind].each);

export const dollars = (value) => `$${num(value).toFixed(2)}`;

// How many of a kind still fit. `full` says which limit is in the way when none does.
export async function roomFor(env, kind, now = Date.now()) {
  const [spend, options] = await Promise.all([readSpend(env, now), readDocForChange(env, KEYS.settings)]);
  const limits = limitsOf(options, env);
  const spent = totalsOf(spend);
  const { own, worst = 0 } = PAID[kind];
  const each = Math.max(worst, eachOf(spend, kind));
  const fit = (left) => Math.max(0, Math.floor(left / each + 1e-9));
  if (own) {
    const { keep } = SPEND;
    const [mine, others] = [fit(limits[kind] - spend.kinds[kind].month), Math.min(fit(limits.month - keep.month - spent.month), fit(limits.day - keep.day - spent.day))];
    return { fit: Math.min(mine, others), full: !mine ? `Less than ${dollars(each)} is left of its own limit of ${dollars(limits[kind])} for this month, and one can cost that much.` : !others ? "The rest of the shared limit is kept for the lookups." : "" };
  }
  const [month, day] = [fit(limits.month - spent.month), fit(limits.day - spent.day)];
  return { fit: Math.min(month, day), full: !month ? `This month's limit of ${dollars(limits.month)} is used up.` : !day ? `Today's limit of ${dollars(limits.day)} is used up.` : "" };
}

// Writes down what `count` of a kind will cost, and gives back what to call with the
// real amount. Never called, or with nothing, that much stands: what one usually costs, or the most it can for those with
// a limit of their own.
export async function charge(env, kind, count, now = Date.now()) {
  const spend = await readSpend(env, now);
  const guess = (PAID[kind].worst || eachOf(spend, kind)) * count;
  const mine = spend.kinds[kind];
  for (const key of ["month", "day", "usd"]) mine[key] = money(mine[key] + guess);
  mine.n += count;
  const id = crypto.randomUUID();
  spend.open.push(id);
  await writeDoc(env, KEYS.spend, spend);
  // Minutes may lie in between. The store can still give out the copy from before the charge, so what was written then is the least there
  // is. That goes for such a copy alone. In one that has this charge, others of its kind may have been settled since, and the guesses that
  // were taken off for them must not come back. And a new day or month may have begun in the books, which then has nothing to take back.
  const correct = async (usd) => {
    const stored = await readDocForChange(env, KEYS.spend);
    const had = stored ? normalizeSpend(stored, Math.max(now, Date.parse(stored.day) || 0)) : spend;
    const k = had.kinds[kind];
    const isIn = had.open.includes(id);
    const least = (key) => (isIn ? k[key] : Math.max(k[key], mine[key]));
    had.open = had.open.filter((one) => one !== id);
    for (const key of ["month", "day", "usd"]) if (key === "usd" || had[key] === spend[key]) k[key] = money(least(key) + num(usd) - guess);
    // One that cost nothing was not answered, and says nothing about what one costs.
    k.n = Math.max(0, least("n") - (num(usd) ? 0 : count));
    await writeDoc(env, KEYS.spend, had);
  };
  // Whatever goes wrong here must not lose the answer that was paid for.
  return async (usd) => (usd === undefined ? null : correct(usd).catch(() => null));
}
