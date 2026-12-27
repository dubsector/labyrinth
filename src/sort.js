// What an address is after that nothing here knows by its name: judged by what else
// the bots that ask for it were after. Once an hour, and mostly there is none.
// Nobody is asked and nothing is spent. It changes how a probe is listed and never
// what a bot gets, and each one can be undone on the Learning page.
import { afterFor, UNSAID } from "./classify.js";
import { normalizeDecisions, withDecisions } from "./decide.js";
import { normalizeRules, neverBait, sortId } from "./rules.js";
import { KEYS, canQuery, datasetOf, readDocForChange, sql, withoutIgnored, writeDoc } from "./store.js";
import { networkOf } from "./budget.js";

export const SORT = { days: 7, networks: 3, share: 2 / 3, own: 0.5, perRun: 5, kept: 200, ips: 60 };

// A path that can stand in a query as it is.
const PLAIN_PATH = /^\/[A-Za-z0-9._~/-]{1,150}$/;
const list = (values) => values.map((v) => `'${v}'`).join(", ");

// asked: { path, ip } for the addresses in question, did: { ip, path, kind, n } for all
// those bots asked for. Each network has one vote, and only if it was mostly after one
// kind of thing: a bot that asks for everything says nothing. Returns path -> { target, of, all }.
export function votes(asked, did, after, least = SORT.networks) {
  const mine = new Map();
  for (const r of did) {
    const what = after(r.path, r.kind);
    if (UNSAID.has(what)) continue;
    const network = networkOf(String(r.ip));
    if (!mine.has(network)) mine.set(network, new Map());
    const sums = mine.get(network);
    sums.set(what, (sums.get(what) || 0) + (Number(r.n) || 0));
  }
  const vote = new Map();
  for (const [network, sums] of mine) {
    const [first] = [...sums].sort((a, b) => b[1] - a[1]);
    if (first[1] > SORT.own * [...sums.values()].reduce((a, b) => a + b, 0)) vote.set(network, first[0]);
  }
  const by = new Map();
  for (const { path, ip } of asked) {
    if (!by.has(path)) by.set(path, new Set());
    by.get(path).add(networkOf(String(ip)));
  }
  const out = new Map();
  for (const [path, networks] of by) {
    const n = new Map();
    for (const network of networks) if (vote.has(network)) n.set(vote.get(network), (n.get(vote.get(network)) || 0) + 1);
    const [first] = [...n].sort((a, b) => b[1] - a[1]);
    // Out of all that asked, those who say nothing included.
    if (first && first[1] >= least && first[1] >= SORT.share * networks.size) out.set(path, { target: first[0], of: first[1], all: networks.size });
  }
  return out;
}

// The same for the paths that wait on the Learning page and that nothing here knows by
// name. One network is enough there, as it is only said to be likely. rows: { path } as
// they were asked for; missed: the query for those that found nothing. Changes the
// suggestions in place, and says how many.
export async function guessTargets(env, open, rows, missed, rules) {
  const unknown = new Map(open.filter((s) => s.target === "Other").slice(0, 2 * SORT.perRun).map((s) => [s.path, s]));
  const paths = [...new Set(rows.map((r) => String(r.path)))].filter((path) => PLAIN_PATH.test(path) && unknown.has(path.toLowerCase())).slice(0, 40);
  if (!paths.length) return 0;
  const asked = await sql(env, `SELECT blob1 AS path, index1 AS ip ${missed} AND blob1 IN (${list(paths)}) GROUP BY path, ip LIMIT 400`);
  const ips = [...new Set(asked.map((r) => String(r.ip)))].filter((ip) => /^[0-9a-f.:]{3,45}$/i.test(ip)).slice(0, SORT.ips);
  if (!ips.length) return 0;
  const did = await sql(env, `SELECT index1 AS ip, blob1 AS path, blob2 AS kind, sum(_sample_interval) AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${SORT.days}' DAY${withoutIgnored(env)} AND index1 IN (${list(ips)}) GROUP BY ip, path, kind ORDER BY n DESC LIMIT 1500`);
  const known = new Set(ips);
  const found = votes(asked.filter((r) => known.has(String(r.ip))).map((r) => ({ path: String(r.path).toLowerCase(), ip: r.ip })), did, afterFor(rules), 1);
  for (const [path, { target }] of found) Object.assign(unknown.get(path), { target, guess: true });
  return found.size;
}

export async function noteSorts(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const [rulesDoc, before] = await Promise.all([KEYS.rules, KEYS.decisions].map((key) => readDocForChange(env, key)));
  const own = normalizeRules(rulesDoc);
  if (own.paused.learning || own.paused.deciding) return "switched off";
  const after = afterFor(withDecisions(own, before));
  const from = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${SORT.days}' DAY${withoutIgnored(env)}`;
  const seen = await sql(env, `SELECT blob1 AS path, blob2 AS kind, count(DISTINCT index1) AS ips ${from} GROUP BY path, kind ORDER BY ips DESC LIMIT 400`);
  const open = seen
    .filter((r) => Number(r.ips) >= SORT.networks && PLAIN_PATH.test(r.path) && !neverBait(r.path) && after(r.path, r.kind) === "Other" && !own.dismissed.includes(sortId(r.path)))
    .slice(0, SORT.perRun);
  if (!open.length) return "nothing to sort";
  const asked = await sql(env, `SELECT blob1 AS path, index1 AS ip ${from} AND blob1 IN (${list([...new Set(open.map((r) => r.path))])}) GROUP BY path, ip LIMIT 400`);
  const ips = [...new Set(asked.map((r) => String(r.ip)))].filter((ip) => /^[0-9a-f.:]{3,45}$/i.test(ip)).slice(0, SORT.ips);
  if (!ips.length) return "nothing to sort";
  const did = await sql(env, `SELECT index1 AS ip, blob1 AS path, blob2 AS kind, sum(_sample_interval) AS n ${from} AND index1 IN (${list(ips)}) GROUP BY ip, path, kind ORDER BY n DESC LIMIT 1500`);
  const known = new Set(ips);
  const found = votes(asked.filter((r) => known.has(String(r.ip))), did, after);
  if (!found.size) return `0 of ${open.length} sorted`;
  const next = normalizeDecisions(before);
  for (const [path, { target, of, all }] of found) {
    const id = sortId(path);
    if (next.sorts.some((s) => s.id === id)) continue;
    next.sorts.unshift({ id, path: path.toLowerCase(), target, at: now, why: `Of ${all} networks that asked for it, ${of} were mostly after this.` });
  }
  await writeDoc(env, KEYS.decisions, normalizeDecisions(next));
  return `${found.size} of ${open.length} sorted`;
}
