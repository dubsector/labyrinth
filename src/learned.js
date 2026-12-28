// @ts-check
// What was learned here on the sites that another account traps for now, so that it need
// not start from nothing (before.js is the other end). The finished documents would not
// do: they hold paths, tools and networks seen on the other sites as well. So this gives
// the sums behind them, asked for once more and only from records of the account's own
// sites, made here before they moved. What was decided here goes along only for a path
// that was asked for on them, or a tool that came to them.
//
// The other account asks for the three of them once a day until the sites have moved.
import { ARRIVED, KEYS, datasetOf, missesOf, ofAccount, readDocForChange, sql, withoutIgnored } from "./store.js";
import { PARTS } from "./sites-list.js";
import { baitId, labelId, normalizeRules, saysId, sortId, stackId } from "./rules.js";
import { normalizeDecisions } from "./decide.js";
import { pacingRows } from "./daily.js";
import { returningRows } from "./returning.js";

// perDay: how often an account may ask. days: how far back what was asked for goes. The rest
// is how much goes along, the most frequent first: a run has 10 ms of computing here and there.
export const HANDED = { perDay: 9, days: 90, paths: 1000, tools: 300, networks: 2000, arms: 500, waits: 1500, says: 300 };

// The records of these sites and of nothing beside them, by the names belongsTo() knows
// (link.js). column: where a dataset has the name of the site. stay: sites of their own on
// the owner's list, one of which may have such a name and is none of the account's.
export const sitesSql = (sites, column = "blob9", stay = []) => ` AND ${column} IN (${sites.flatMap((site) => [site, `www.${site}`, ...PARTS.map((name) => `${name}.${site}`)]).filter((host) => !stay.includes(host)).map((host) => `'${host}'`).join(", ")})`;

// Which of the owner's rules and of the decisions made here concern paths and tools that
// were seen on these sites. asked: a Set of paths. tools: [{ sig, stack, ua }].
export function cutLearned({ rules, decisions }, asked, tools) {
  /** @type {any} */
  const own = normalizeRules(rules);
  /** @type {any} */
  const made = normalizeDecisions(decisions);
  const paths = [...asked].sort();
  // Whether one of them begins like this: the first that does not come before it.
  const begins = (start) => {
    let [low, high] = [0, paths.length];
    while (low < high) {
      const at = (low + high) >> 1;
      if (paths[at] < start) low = at + 1;
      else high = at;
    }
    return low < paths.length && paths[low].startsWith(start);
  };
  const [sigs, stacks, agents] = [new Set(tools.map((t) => t.sig)), new Set(tools.map((t) => t.stack)), [...new Set(tools.map((t) => t.ua))].join("\n")];
  const uses = (l) => (l.sig ? sigs.has(l.sig) : l.stack ? stacks.has(l.stack) : Boolean(l.ua) && agents.includes(l.ua));
  // What the owner said no to is known by a number made of the path or the tool.
  const hashed = own.dismissed.some((id) => /^(bait|sort):/.test(id));
  const ids = new Set([...(hashed ? paths.flatMap((path) => [baitId(path), sortId(path)]) : []), ...tools.flatMap((t) => [labelId(t.sig), stackId(t.stack)]), ...made.labels.filter((l) => l.ua && uses(l)).map((l) => saysId(l.ua))]);
  // Why it was decided may tell of the other sites.
  const plain = (list) => list.map(({ path, target, sig, ua, name, at }) => ({ ...(path ? { path, target } : { name, ...(sig ? { sig } : { ua }) }), at, why: "Learned before the move" }));
  return {
    rules: { v: 1, bait: own.bait.filter((b) => (b.prefix ? begins(b.path) : asked.has(b.path))), labels: own.labels.filter(uses), dismissed: own.dismissed.filter((id) => ids.has(id)) },
    decisions: { v: 1, bait: plain(made.bait.filter((b) => asked.has(b.path))), labels: plain(made.labels.filter(uses)), sorts: plain(made.sorts.filter((s) => asked.has(s.path))) },
  };
}

// One of the three, with when it was made. env as the dashboard has it, with the owner's
// own addresses in it. last: when a bot was last trapped here on one of these sites.
/** @type {(env: any, sites: string[], what: string, now: number, stay?: string[]) => Promise<any>} */
export async function learnedFor(env, sites, what, now, stay = []) {
  const own = ofAccount(env, "home");
  const at = Math.floor(now / 1000);
  if (!sites.length) return { at, last: 0 };
  if (what === "pacing") {
    const { arms, waits, says } = await pacingRows(own, sitesSql(sites, "blob9", stay));
    return { at, arms: arms.slice(0, HANDED.arms), waits: waits.slice(0, HANDED.waits), says: says.slice(0, HANDED.says) };
  }
  if (what === "networks") return { at, rows: (await returningRows(own, sitesSql(sites, "blob9", stay))).slice(0, HANDED.networks) };
  const from = (dataset, column) => `FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${HANDED.days}' DAY${withoutIgnored(own)}${sitesSql(sites, column, stay)}`;
  const [caught, missed, tools, rules, decisions] = await Promise.all([
    sql(own, `SELECT blob1 AS path, count(DISTINCT index1) AS ips, max(${ARRIVED}) AS last ${from(datasetOf(own), "blob9")} GROUP BY path ORDER BY ips DESC LIMIT ${HANDED.paths}`),
    sql(own, `SELECT blob1 AS path, count(DISTINCT index1) AS ips ${from(missesOf(own), "blob8")} GROUP BY path ORDER BY ips DESC LIMIT ${HANDED.paths}`),
    sql(own, `SELECT blob12 AS sig, blob13 AS stack, blob4 AS ua, count(DISTINCT index1) AS ips ${from(datasetOf(own), "blob9")} GROUP BY sig, stack, ua ORDER BY ips DESC LIMIT ${HANDED.tools}`),
    readDocForChange(own, KEYS.rules),
    readDocForChange(own, KEYS.decisions),
  ]);
  const asked = new Set([...caught, ...missed].map((r) => String(r.path).toLowerCase()));
  return {
    at,
    last: caught.reduce((most, r) => Math.max(most, Number(r.last) || 0), 0),
    ...cutLearned({ rules, decisions }, asked, tools.map((t) => ({ sig: String(t.sig || ""), stack: String(t.stack || ""), ua: String(t.ua || "").toLowerCase() }))),
  };
}

// ---- how often it was asked for, and what an account has learned by itself ---------------

const TABLE = "CREATE TABLE IF NOT EXISTS learned (account INTEGER PRIMARY KEY, day TEXT NOT NULL, asked INTEGER NOT NULL, traps INTEGER NOT NULL, names INTEGER NOT NULL, networks INTEGER NOT NULL, at INTEGER NOT NULL) STRICT";
async function run(env, text, ...values) {
  const go = () => env.LABYRINTH_DB.prepare(text).bind(...values).run();
  try {
    return await go();
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
    await env.LABYRINTH_DB.prepare(TABLE).run();
    return go();
  }
}
// Whether it may be answered once more today. The looking and the counting are one step.
export async function mayAsk(env, account, now) {
  const { meta } = await run(
    env,
    `INSERT INTO learned (account, day, asked, traps, names, networks, at) VALUES (?1, ?2, 1, 0, 0, 0, 0) ON CONFLICT (account) DO UPDATE SET asked = CASE WHEN day = ?2 THEN asked + 1 ELSE 1 END, day = ?2 WHERE day <> ?2 OR asked < ?3`,
    account, new Date(now).toISOString().slice(0, 10), HANDED.perDay
  );
  return Boolean(meta && meta.changes === 1);
}
// Four numbers for the Accounts section, and nothing else of what it learned comes here.
export async function noteLearned(env, account, said, now) {
  if (!said || typeof said !== "object") return;
  const number = (value, most) => (Number.isInteger(value) && value > 0 ? Math.min(value, most) : 0);
  await run(
    env,
    `INSERT INTO learned (account, day, asked, traps, names, networks, at) VALUES (?1, '', 0, ?2, ?3, ?4, ?5) ON CONFLICT (account) DO UPDATE SET traps = ?2, names = ?3, networks = ?4, at = ?5 WHERE traps <> ?2 OR names <> ?3 OR networks <> ?4 OR at <> ?5`,
    account, number(said.traps, 1000), number(said.names, 1000), number(said.networks, 1000), number(said.at, Math.floor(now / 1000))
  );
}
export async function readLearned(env) {
  if (!env.LABYRINTH_DB) return new Map();
  const { results } = await env.LABYRINTH_DB.prepare("SELECT * FROM learned").all().catch(() => ({ results: [] }));
  return new Map((results || []).map((r) => [Number(r.account), { traps: Number(r.traps) || 0, names: Number(r.names) || 0, networks: Number(r.networks) || 0, at: Number(r.at) || 0 }]));
}
