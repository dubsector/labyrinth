// How much of the free plan's daily allowance is gone. It is shared by every
// Worker on the account, and when it runs out Labyrinth stops until midnight
// UTC, so the Sites page shows it and every page warns when it runs low.
//
// Read from Cloudflare's own numbers with the token the dashboard has already.
// LABYRINTH_DAILY_REQUESTS is the allowance, for a plan that has another one;
// 0 leaves all of this out.
import { canQuery, readDoc, writeDoc, KEYS } from "./store.js";

const FREE = 100000;
export const LOW = 0.8;
// From here on the maze takes no new visitors (maze.js).
export const FULL_AT = 0.6;
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

export function allowance(env) {
  const set = String(env.LABYRINTH_DAILY_REQUESTS ?? "").trim();
  return /^\d{1,12}$/.test(set) ? Number(set) : FREE;
}

// { used, workers: [{ name, n }] } since midnight UTC, the busiest first.
export async function usedToday(env, now = Date.now()) {
  const account = String(env.CF_ACCOUNT_ID || "");
  if (!/^[0-9a-f]{32}$/i.test(account)) throw new Error("CF_ACCOUNT_ID is not an account id");
  const query = `{ viewer { accounts(filter: { accountTag: "${account}" }) { workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: "${dayOf(now)}T00:00:00Z", datetime_leq: "${new Date(now).toISOString().slice(0, 19)}Z" }) { sum { requests } dimensions { scriptName } } } } }`;
  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${env.LABYRINTH_AE_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Cloudflare answered ${res.status}`);
  const body = await res.json();
  const found = body && body.data && body.data.viewer && Array.isArray(body.data.viewer.accounts) ? body.data.viewer.accounts[0] : null;
  if ((Array.isArray(body.errors) && body.errors.length) || !found || !Array.isArray(found.workersInvocationsAdaptive)) throw new Error("Cloudflare did not give the numbers");
  const by = new Map();
  for (const row of found.workersInvocationsAdaptive) {
    const name = String((row.dimensions && row.dimensions.scriptName) || "unnamed").slice(0, 80);
    by.set(name, (by.get(name) || 0) + count(row.sum && row.sum.requests));
  }
  const workers = [...by].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
  return { used: workers.reduce((sum, w) => sum + w.n, 0), workers };
}

// What the stored note says about today: the share gone once the maze closes, or 0.
export const shareToday = (doc, now = Date.now()) => (doc && typeof doc === "object" && doc.day === dayOf(now) && Number(doc.share) >= FULL_AT ? Math.min(1, Number(doc.share)) : 0);
// The same when it runs low.
export function runningLow(doc, now = Date.now()) {
  const share = shareToday(doc, now);
  return share >= LOW ? share : 0;
}

// Every hour. Written down only on a day that a lot is gone, when the maze closes, it
// runs low or is used up, so that nobody has to ask each time.
export async function noteUsage(env, { now = Date.now() } = {}) {
  const limit = allowance(env);
  if (!limit || !env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const { used } = await usedToday(env, now);
  const share = used / limit;
  if (share >= FULL_AT) {
    const before = shareToday(await readDoc(env, KEYS.usage), now);
    if ([FULL_AT, LOW, 1].some((mark) => share >= mark && before < mark)) await writeDoc(env, KEYS.usage, { v: 1, day: dayOf(now), share: Math.round(share * 1000) / 1000 });
  }
  return `${used} of ${limit} requests today`;
}
