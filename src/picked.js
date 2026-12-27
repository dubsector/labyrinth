// "Only these bots": a name pressed in one of the lists of the Activity page. The whole
// page is then about the bots behind that name, and shows everything else they did too.
//
// A provider and a country are a property of the address, so the questions are narrowed
// by it. For all the rest the addresses are found first, and the page asks about those.
import { afterFor } from "./classify.js";
import { BREAK_IN, BROWSER, DRESS_SQL, REACH_SQL, TOOK_SQL, TOOK_WHERE, backOf, namesFor, seenSql, stepOf } from "./aims.js";
import { providerFor } from "./providers.js";

export const PICKS = ["provider", "country", "trap", "path", "after", "tool", "far", "back"];
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
// A path goes into a question as it stands, so only one of plain characters is a link.
const PATH = /^\/[A-Za-z0-9/._~@+=:-]{0,190}$/;
const COUNTRY = /^[A-Z][A-Z0-9]$/;
// As many addresses as a piece of the page has always asked about at once (report.js).
export const PICK_LIMIT = 300;
const ROWS = 3000;
const PATHS = 500;
const quoted = (list) => list.map((value) => `'${value}'`).join(", ");
const text = (v) => (v == null ? "" : String(v));

// "tool:LeakIX" as { of, name }, or null for anything that is none.
export function pickOf(value) {
  const said = text(value);
  if (said.length > 220 || !said.isWellFormed()) return null;
  const at = said.indexOf(":");
  const of = said.slice(0, Math.max(at, 0));
  const name = said.slice(at + 1);
  if (!PICKS.includes(of) || !name || /[\u0000-\u001f\u007f]/.test(name)) return null;
  if ((of === "path" && !PATH.test(name)) || (of === "country" && !COUNTRY.test(name))) return null;
  return { of, name };
}
export const pickValue = (of, name) => (pickOf(`${of}:${name}`) ? `${of}:${name}` : "");

// { where, list, cut }: the piece of WHERE clause, whether it is a list of addresses, and
// whether there were more than it holds. from is the FROM and WHERE of the page as it is.
export async function findPicked(run, from, pick, { rules = null, kits = null, verdicts = null, signs = {}, traps = {}, networks = null, ever = from, since = 0 } = {}) {
  const { of, name } = pick;
  const n = "SUM(_sample_interval) AS n";
  if (of === "country") return { where: ` AND blob7 = '${name}'`, list: false, cut: false };
  if (of === "provider") {
    // All its networks on record, not only those of this time: the time before is held
    // against it. Older probes without a network are found by their address, as on the
    // page itself (backfill() in report.js).
    const theirs = (r) => (providerFor(r.asn, r.org) || {}).name === name;
    const [rows, blank] = await Promise.all([
      run(`SELECT blob5 AS asn, blob6 AS org, ${n} ${ever} AND blob5 != '' GROUP BY asn, org ORDER BY n DESC LIMIT ${ROWS}`),
      run(`SELECT index1 AS ip, ${n} ${from} AND blob5 = '' GROUP BY ip ORDER BY n DESC LIMIT ${PATHS}`),
    ]);
    const asns = new Set(rows.filter((r) => /^\d{1,10}$/.test(text(r.asn)) && theirs(r)).map((r) => text(r.asn)));
    const unplaced = blank.map((r) => text(r.ip)).filter((ip) => ADDRESS.test(ip)).slice(0, 400);
    const placed = new Map();
    if (unplaced.length) {
      const seen = await run(`SELECT index1 AS ip, blob5 AS asn, blob6 AS org, ${n} ${ever} AND blob5 != '' AND index1 IN (${quoted(unplaced)}) GROUP BY ip, asn, org ORDER BY n DESC LIMIT 1000`);
      for (const r of seen) if (!placed.has(text(r.ip))) placed.set(text(r.ip), r);
      const looked = (networks && networks.ips) || {};
      for (const ip of unplaced) if (!placed.has(ip) && Object.hasOwn(looked, ip)) placed.set(ip, { asn: looked[ip].a, org: looked[ip].o });
    }
    const older = unplaced.filter((ip) => placed.has(ip) && theirs(placed.get(ip)));
    const known = `blob5 IN (${quoted([...asns, "none"])})`;
    return { where: older.length ? ` AND (${known} OR index1 IN (${quoted(older)}))` : ` AND ${known}`, list: false, cut: false };
  }
  // By address as well, so that each piece of the page takes the same ones of many alike.
  const asking = (which) => `SELECT index1 AS ip, ${n} ${from} AND ${which} GROUP BY ip ORDER BY n DESC, ip LIMIT ${PICK_LIMIT + 1}`;
  const kinds = of === "trap" ? Object.keys(traps).filter((kind) => traps[kind] === name) : [];
  let cut = false;
  const seen = new Map();
  const add = (r) => seen.set(text(r.ip), (seen.get(text(r.ip)) || 0) + Number(r.n || 0));
  if (of === "trap" || of === "path") {
    const which = of === "path" ? `blob1 = '${name}'` : `blob2 IN (${quoted([...kinds, "none"])})`;
    (await run(asking(which))).forEach(add);
  } else if (of === "after") {
    const after = afterFor(rules);
    const mine = (r) => /^[a-z]{1,20}$/.test(text(r.kind)) && after(r.path, text(r.kind)) === name;
    // The paths first, from the same question as the list, then who asked for them.
    const paths = (await run(`SELECT blob1 AS k, blob2 AS kind, ${n} ${from} GROUP BY k, kind ORDER BY n DESC LIMIT ${PATHS}`)).map((r) => ({ path: text(r.k), kind: text(r.kind) })).filter(mine);
    const plain = Map.groupBy(paths.filter((r) => PATH.test(r.path)), (r) => r.kind);
    const odd = [...new Set(paths.filter((r) => !PATH.test(r.path)).map((r) => r.kind))];
    const [some, others] = await Promise.all([
      plain.size ? run(asking(`(${[...plain].map(([kind, list]) => `(blob2 = '${kind}' AND blob1 IN (${quoted(list.map((r) => r.path))}))`).join(" OR ")})`)) : [],
      // A path with other characters in it is never put in a question: those are read here.
      odd.length ? run(`SELECT index1 AS ip, blob1 AS path, blob2 AS kind, ${n} ${from} AND blob2 IN (${quoted(odd)}) GROUP BY ip, path, kind ORDER BY n DESC LIMIT ${ROWS}`) : [],
    ]);
    some.forEach(add);
    cut = others.length >= ROWS;
    others.filter((r) => !PATH.test(text(r.path)) && mine(r)).forEach(add);
  } else if (of === "tool") {
    const [clients, asks] = await Promise.all([
      run(`SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob12 AS sig, blob13 AS stack, ${DRESS_SQL}, ${n} ${from} GROUP BY ip, tool, ua, sig, stack ORDER BY n DESC LIMIT ${ROWS}`),
      run(`SELECT index1 AS ip, blob1 AS path, blob2 AS kind, ${n} ${from} AND blob3 = '' AND blob10 = '${BROWSER}' GROUP BY ip, path, kind ORDER BY n DESC LIMIT ${ROWS}`),
    ]);
    const called = namesFor({ clients, asks, kits, verdicts, rules, signs });
    clients.filter((r) => called.tool(r) === name).forEach(add);
  } else if (of === "back") {
    // ever: the same without the start of this time.
    const rows = await run(`SELECT index1 AS ip, ${n}, ${seenSql(since)} ${ever} GROUP BY ip ORDER BY last DESC LIMIT ${ROWS}`);
    rows.filter((r) => Number(r.last) > since && backOf(r) === name).forEach(add);
  } else {
    const [reach, took] = await Promise.all([
      run(`SELECT index1 AS ip, ${n}, ${REACH_SQL} ${from} GROUP BY ip ORDER BY n DESC LIMIT ${ROWS}`),
      run(`SELECT index1 AS ip, ${TOOK_SQL} ${from} AND ${TOOK_WHERE} GROUP BY ip LIMIT ${ROWS}`),
    ]);
    const pages = new Map(took.map((r) => [text(r.ip), r.pages]));
    reach.filter((r) => (name === BREAK_IN[0] ? Number(r.tried) > 0 : stepOf({ ...r, pages: pages.get(text(r.ip)) }) === name)).forEach(add);
  }
  const ips = [...seen].filter(([ip]) => ADDRESS.test(ip)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([ip]) => ip);
  // No address is "none", so a name that nobody has any more shows an empty page.
  const kept = ips.length ? ips.slice(0, PICK_LIMIT) : ["none"];
  return { where: ` AND index1 IN (${quoted(kept)})`, list: true, cut: cut || ips.length > PICK_LIMIT };
}
