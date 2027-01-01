// Networks that come back find that something was done since: at stage 2 the
// password they were shown has been changed, at stage 3 some folders are shut
// as well. Everyone else is at stage 1 and finds things as they are.
//
// The dashboard's hourly run works out who that is, from the probes already
// recorded, and keeps it in one small document. The trap reads it together
// with the learned rules, a few times an hour at most.
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { networkOf } from "./budget.js";
import { PATIENCE } from "./patience.js";

const DAY = 86400;
const MOST = 500;
// Days between a network's first and last probe of the past thirty.
const STAGE_2 = 1;
const STAGE_3 = 4;
const NETWORK = /^[0-9a-f:.]{1,45}$/;

// The document as a Map from network to where it gives up, in ms: the starting
// point for a bot nothing else is known of yet (patience.js).
export function limitsOf(doc) {
  const out = new Map();
  const list = doc && typeof doc === "object" && doc.limits && typeof doc.limits === "object" ? doc.limits : {};
  for (const [network, ms] of Object.entries(list)) {
    if (out.size >= MOST) break;
    if (NETWORK.test(network) && Number.isFinite(ms) && ms >= PATIENCE.earlyMs && ms <= 3600000) out.set(network, ms);
  }
  return out;
}

// The same for networks of a campaign that have shown nothing themselves: where
// the others in it give up.
export const groupsOf = (doc) => limitsOf({ limits: doc && typeof doc === "object" ? doc.groups : null });

// groups: lists of addresses, one for each campaign. Its limit is the middle one
// of those its networks have, when three or more do.
export const GROUP_LEAST = 3;
export function groupLimits(groups, limits) {
  const out = {};
  let kept = 0;
  for (const ips of groups) {
    const networks = [...new Set(ips.map(networkOf))].filter((network) => NETWORK.test(network));
    const known = networks.map((network) => (Object.hasOwn(limits, network) ? limits[network] : 0)).filter(Boolean).sort((a, b) => a - b);
    if (known.length < GROUP_LEAST) continue;
    for (const network of networks) {
      if (Object.hasOwn(limits, network) || Object.hasOwn(out, network) || kept >= MOST) continue;
      out[network] = known[Math.floor((known.length - 1) / 2)];
      kept++;
    }
  }
  return out;
}
// Who is in each campaign, from the document gangs.js keeps.
// The campaigns come first, then the kits: one program often has one limit.
const listsIn = (list) => (Array.isArray(list) ? list : []).slice(0, 60).map((g) => Object.keys((g && g.members) || {}).slice(0, 60));
const campaignsIn = (doc) => (doc ? [...listsIn(doc.gangs), ...listsIn(doc.kits && doc.kits.list)] : []);

// rows: { ip, quits, least, most } of the hang-ups that were not early ones, the
// latest seen first. A network counts when it hung up at least twice, always at
// about the same point.
export function limitsFrom(rows) {
  const seen = new Map();
  for (const row of rows) {
    const network = networkOf(row.ip);
    const [quits, least, most] = [Number(row.quits), Number(row.least), Number(row.most)];
    if (!NETWORK.test(network) || !(quits > 0) || !(least >= PATIENCE.earlyMs) || !(most >= least)) continue;
    const had = seen.get(network);
    if (had) Object.assign(had, { quits: had.quits + quits, least: Math.min(had.least, least), most: Math.max(had.most, most) });
    else seen.set(network, { quits, least, most });
  }
  const limits = {};
  let kept = 0;
  for (const [network, { quits, least, most }] of seen) {
    if (quits < 2 || most > least * (1 + PATIENCE.close)) continue;
    // To the half second, so that the document is not written for nothing.
    limits[network] = Math.floor(least / 500) * 500;
    if (++kept >= MOST) break;
  }
  return limits;
}

// The document as a Map from network to stage. It holds nothing else, and a
// damaged one holds nobody.
export function stagesOf(doc) {
  const out = new Map();
  const list = doc && typeof doc === "object" && doc.networks && typeof doc.networks === "object" ? doc.networks : {};
  for (const [network, stage] of Object.entries(list)) {
    if (out.size >= MOST) break;
    if (NETWORK.test(network) && (stage === 2 || stage === 3)) out.set(network, stage);
  }
  return out;
}

// rows: { ip, first, last } in unix seconds, the latest seen first.
export function stagesFrom(rows) {
  const seen = new Map();
  for (const row of rows) {
    const network = networkOf(row.ip);
    const [first, last] = [Number(row.first), Number(row.last)];
    if (!NETWORK.test(network) || !(first > 0) || !(last >= first)) continue;
    const had = seen.get(network);
    if (had) {
      had.first = Math.min(had.first, first);
      had.last = Math.max(had.last, last);
    } else seen.set(network, { first, last });
  }
  const networks = {};
  let kept = 0;
  for (const [network, { first, last }] of seen) {
    const days = (last - first) / DAY;
    if (days < STAGE_2) continue;
    networks[network] = days < STAGE_3 ? 2 : 3;
    if (++kept >= MOST) break;
  }
  return networks;
}

export const RETURNING_DAYS = 30;
// Each address with its first and last day, and where it gave up. only: one more
// condition, for the records of some sites.
export function returningRows(env, only = "") {
  // double2 is ms held, double3 whether it stayed to the end. Both answers of
  // an if() have to be of one type, so the plain numbers are made from the column.
  const quit = `double3 = 0 AND double2 >= ${PATIENCE.earlyMs}`;
  return sql(
    env,
    `SELECT index1 AS ip, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last, ` +
      `sum(if(${quit}, 1, 0)) AS quits, min(if(${quit}, double2, double2 * 0 + 1000000000)) AS least, max(if(${quit}, double2, double2 * 0)) AS most FROM ${datasetOf(env)} ` +
      `WHERE timestamp > NOW() - INTERVAL '${RETURNING_DAYS}' DAY${withoutIgnored(env)}${only} GROUP BY ip ORDER BY last DESC LIMIT 2000`
  );
}

export async function noteReturning(env, now = Date.now()) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  let rows = await returningRows(env);
  // What the site saw before it moved to this account (before.js).
  const had = env.LABYRINTH_BEFORE ? await env.LABYRINTH_BEFORE("networks") : null;
  if (had) rows = (await import("./before.js")).addNetworks(rows, had, now);
  const networks = stagesFrom(rows);
  const limits = limitsFrom(rows);
  const [doc, campaigns] = await Promise.all([readDocForChange(env, KEYS.returning), readDoc(env, KEYS.gangs).catch(() => null)]);
  const groups = groupLimits(campaignsIn(campaigns), limits);
  const same = (now, before) => Object.keys(now).length === before.size && Object.entries(now).every(([network, value]) => before.get(network) === value);
  // Written only when something changed for somebody.
  if (!same(networks, stagesOf(doc)) || !same(limits, limitsOf(doc)) || !same(groups, groupsOf(doc))) await writeDoc(env, KEYS.returning, { v: 1, networks, limits, groups });
  return `${Object.keys(networks).length} networks came back, ${Object.keys(limits).length} always give up at the same point, ${Object.keys(groups).length} go by their campaign or kit`;
}
