// @ts-check
// Campaigns, Known bots and Most wanted of all accounts together. They are worked out from
// the records of this account as ever, and a lot rests on that: the block list, the feed,
// the pacing, the messages. So nothing of another account goes in there. Once one is
// connected, the same is worked out a second time from the records of all of them and kept
// under a key of its own (shownKey() in store.js), which only pages read.
import { TWICE, canQuery, datasetOf, isTogether, ofAccount, sql, withoutIgnored } from "./store.js";
import { askRuns } from "./runs.js";

const WINDOW = 30;
const active = (env) => ((env && env.LABYRINTH_ACCOUNTS) || []).filter((a) => !a.gone);
// The settings for a run over all of them, without those that were withdrawn.
export const together = (env) => ofAccount(env, [0, ...active(env).map((a) => a.id)].join(","));

// Which accounts each of these addresses was seen in: { address: [0, 2] }, 0 is this one.
export async function seenIn(env, ips) {
  /** @type {Map<string, number[]>} */
  const out = new Map();
  if (!canQuery(env)) return out;
  const some = [];
  for (let i = 0; i < ips.length; i += 800) some.push(ips.slice(i, i + 800));
  /** @type {any[][]} */
  const rows = await Promise.all(some.map((part) => sql(env, `SELECT index1 AS ip, floor(double10 / 2) AS account FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)} AND index1 IN (${part.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, account LIMIT 5000`)))
    // Without it the page only says less.
    .catch((err) => {
      console.log("labyrinth", "which account saw whom could not be told:", String(err && err.message));
      return [];
    });
  for (const r of rows.flat()) out.set(String(r.ip), [...(out.get(String(r.ip)) || []), Math.floor(Number(r.account) || 0)].sort((a, b) => a - b));
  return out;
}
export const allOf = (seen, ips) => [...new Set(ips.flatMap((ip) => seen.get(ip) || []))].sort((a, b) => a - b).slice(0, 12);
export const readIn = (list) => (Array.isArray(list) ? { in: list.filter((id) => Number.isInteger(id) && id >= 0 && id < 1000).slice(0, 12) } : {});

// As words for a page, or "" where there is nothing to tell apart.
export const inWords = (env) => (ids) =>
  isTogether(env) && ids ? ids.map((id) => (id ? (env.LABYRINTH_ACCOUNTS.find((a) => a.id === id) || { name: `Account ${id}` }).name : "This account")).join(", ") : "";
// The first hours after an account was connected.
export const notYet = (env, doc) =>
  isTogether(env) && (!doc || doc.alone) ? `<p class="flash">All accounts together are worked out within a few hours. Until then this shows only this account.</p>` : "";

// A campaign keeps the name it goes by on this account's own list: that of the one it
// shares the most members with, and each name goes to one of them.
export function nameAlike(gangs, own, nameOf) {
  const at = new Map();
  /** @type {{ g: any, o: any, shared: number }[]} */
  const pairs = [];
  for (const o of own) for (const ip of Object.keys(o.members)) at.set(ip, [...(at.get(ip) || []), o]);
  for (const g of gangs) {
    const shared = new Map();
    for (const ip of Object.keys(g.members)) for (const o of at.get(ip) || []) shared.set(o, (shared.get(o) || 0) + 1);
    for (const [o, n] of shared) pairs.push({ g, o, shared: n });
  }
  const [named, used] = [new Set(), new Set()];
  for (const { g, o } of pairs.sort((a, b) => b.shared - a.shared || a.o.id - b.o.id)) {
    if (named.has(g) || used.has(o)) continue;
    named.add(g);
    used.add(o);
    g.name = nameOf(o);
  }
}

const RUNS = {
  campaigns: async (env, now) => (await import("./gangs.js")).noteGangs(env, { now }),
  "known bots": async (env, now) => (await import("./known.js")).noteKnown(env, { now }),
  "most wanted": async (env, now) => (await import("./wanted.js")).noteWanted(env, { now }),
};
// In the hours the pieces of the hourly run have left: the campaigns every three hours, and
// the other two in turns, also when one of them fails.
export async function noteCopies(env, now, step, names) {
  if (!active(env).length || !env.LABYRINTH_KV) return "not now";
  const all = together(env);
  const name = names[Math.floor(new Date(now).getUTCHours() / 3) % names.length];
  return `${name}: ${await step(`${name}, all accounts`, () => RUNS[name](all, now))}`;
}

// After an account was withdrawn they are made anew without it, while there is another.
// What is left of an old one is not read either (wholeOf() in store.js).
export async function dropCopies(env) {
  // When they ran last goes too, or they would count as late once one is connected again.
  if (env.LABYRINTH_DB) await askRuns(env, "DELETE FROM runs WHERE name LIKE '%, all accounts'").catch((err) => console.log("labyrinth", "the old runs are still listed:", String(err && err.message)));
  if (!env.LABYRINTH_KV) return;
  for (const key of TWICE) {
    try {
      await env.LABYRINTH_KV.delete(`${key}-all`);
    } catch {
      console.log("labyrinth", `${key} of all accounts could not be deleted`);
    }
  }
}
