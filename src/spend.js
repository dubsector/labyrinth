// What asking Claude has cost, and the two limits in dollars the owner sets on the
// Settings page. All ways of asking (new names, tools without a name, attacks
// that nothing explains, paths left to the owner) share them. The amounts are estimates, from the usage each
// answer reports.
//
// Nothing is asked unless what it usually costs still fits both limits, and that much is
// written down before the call. What it really cost takes its place after. So a run that
// is cut short is paid for in the books, and is not paid for again and again.
import { KEYS, readDocForChange, writeDoc } from "./store.js";
import { normalizeOptions } from "./options.js";

export const SPEND = { month: 20, day: 2, most: 1000, sure: 3 };
// What one usually costs, until a few have shown it.
export const PAID = { names: { name: "Unknown names", each: 0.13 }, tools: { name: "Tools without a name", each: 0.06 }, attacks: { name: "Unknown attacks", each: 0.06 }, paths: { name: "Unknown paths", each: 0.06 } };

const num = (value) => (Number(value) > 0 ? Number(value) : 0);
const money = (value) => Math.round(num(value) * 10000) / 10000;

// What the page says counts. LABYRINTH_CLAUDE_BUDGET_USD is only where the month
// starts from, until the owner has saved limits of their own.
export function limitsOf(options, env) {
  const own = normalizeOptions(options).claude;
  return own || { month: Math.min(num(env && env.LABYRINTH_CLAUDE_BUDGET_USD) || SPEND.month, SPEND.most), day: SPEND.day };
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
  return { v: 1, day, month, kinds };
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
  const each = eachOf(spend, kind);
  const fit = (left) => Math.max(0, Math.floor(left / each + 1e-9));
  const [month, day] = [fit(limits.month - spent.month), fit(limits.day - spent.day)];
  return { fit: Math.min(month, day), full: !month ? `This month's limit of ${dollars(limits.month)} is used up.` : !day ? `Today's limit of ${dollars(limits.day)} is used up.` : "" };
}

// Writes down what `count` of a kind will cost, and gives back what to call with the
// real amount. Never called, or with nothing, the estimate stands.
export async function charge(env, kind, count, now = Date.now()) {
  const spend = await readSpend(env, now);
  const guess = eachOf(spend, kind) * count;
  const add = async (doc, usd, n) => {
    const k = doc.kinds[kind];
    for (const key of ["month", "day", "usd"]) k[key] = money(k[key] + usd);
    k.n = Math.max(0, k.n + n);
    await writeDoc(env, KEYS.spend, doc);
  };
  await add(spend, guess, count);
  // One that cost nothing was not answered, and says nothing about what one costs.
  // Whatever goes wrong here must not lose the answer that was paid for.
  return async (usd) => (usd === undefined ? null : readSpend(env, now).then((had) => add(had, num(usd) - guess, num(usd) ? 0 : -count)).catch(() => null));
}
