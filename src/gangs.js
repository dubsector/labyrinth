// Gangs: addresses on different networks that look like the same people at
// work. The hourly run groups them, the Gangs page shows them and lets the
// owner name them. A gang only names: it never changes what is trapped.
//
// What puts two addresses in one gang, strongest first:
//   marker  one used an address or a password that was made for the other
//   paths   the same client signature and exactly the same list of paths
//   hours   the same client and connection signature from the same provider,
//           three networks or more, starting and stopping in the same hours
//
// A scanning service that says who it is, and a search engine, is never part of
// a gang however many addresses it has: everybody knows who that is. Those have
// a page of their own (known.js).
//
// The groups are kept in one document. A gang keeps its number and its name
// as members come and go; two that turn out to be one become the older one.
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { addressCell, card, note, table, cell, numCell, when, fmt, duration, REPORT_CSS, REPORT_JS } from "./report.js";
import { marksOf } from "./badges.js";
import { networkOf } from "./budget.js";
import { shownAs, isCrawler, serviceFor } from "./classify.js";
import { providerFor } from "./providers.js";
import { normalizeRules } from "./rules.js";
import { withDecisions } from "./decide.js";

const DAY = 86400;
export const WINDOW = 14;
export const GANG_LIMITS = { gangs: 60, members: 60, name: 40, keepDays: 90, leastPaths: 4, pathRows: 3000 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
export const GANG_WHY = {
  marker: "One used what another was shown",
  paths: "Same program, same list of paths",
  hours: "Same program, same provider, same hours",
};
const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

export function normalizeGangs(doc) {
  const out = { v: 1, next: 1, at: 0, gangs: [] };
  if (!doc || typeof doc !== "object") return out;
  out.at = count(doc.at);
  for (const g of Array.isArray(doc.gangs) ? doc.gangs : []) {
    if (!g || typeof g !== "object" || !(count(g.id) > 0) || out.gangs.some((had) => had.id === count(g.id)) || out.gangs.length >= GANG_LIMITS.gangs) continue;
    const members = {};
    for (const [ip, last] of Object.entries(g.members && typeof g.members === "object" ? g.members : {}).slice(0, GANG_LIMITS.members)) if (ADDRESS.test(ip) && count(last)) members[ip] = count(last);
    const words = (list, most) => (Array.isArray(list) ? list : []).slice(0, most).map((w) => clean(w, 200)).filter(Boolean);
    out.gangs.push({
      id: count(g.id), name: clean(g.name, GANG_LIMITS.name), first: count(g.first), last: count(g.last), probes: count(g.probes), ms: count(g.ms), person: g.person === true,
      why: words(g.why, 3).filter((w) => Object.hasOwn(GANG_WHY, w)), tools: words(g.tools, 3), providers: words(g.providers, 3), paths: words(g.paths, 5), members,
    });
  }
  out.next = Math.max(count(doc.next), 1, ...out.gangs.map((g) => g.id + 1));
  return out;
}

const isKnown = (r) => isCrawler(r.ua) || serviceFor(r.ua) !== "";

// Which addresses belong together: [{ ips, why }].
//   nets    { ip, sig, stack, asn, ua, first, last }
//   paths   { ip, sig, path }, all of one address next to each other
//   used    { ip, token }, issued { ip, token }
export function findGangs({ nets = [], paths = [], used = [], issued = [] }) {
  const known = new Set(nets.filter(isKnown).map((r) => String(r.ip)));
  const usable = (r) => ADDRESS.test(String(r.ip)) && !known.has(String(r.ip));
  const parent = new Map();
  const find = (ip) => {
    if (!parent.has(ip)) parent.set(ip, ip);
    let at = ip;
    while (parent.get(at) !== at) at = parent.get(at);
    parent.set(ip, at);
    return at;
  };
  const reasons = [];
  const join = (why, keyed, least) => {
    for (const ips of keyed.values()) {
      if (new Set([...ips].map(networkOf)).size < least) continue;
      const [first, ...rest] = ips;
      for (const ip of rest) parent.set(find(ip), find(first));
      reasons.push([first, why]);
    }
  };
  const under = () => {
    const map = new Map();
    return { map, add: (key, ip) => (map.has(key) ? map.get(key).add(ip) : map.set(key, new Set([ip]))) };
  };

  // Only a token somebody used: being shown one is no sign of anything.
  const tokens = under();
  for (const r of used) if (r.token && usable(r)) tokens.add(r.token, String(r.ip));
  for (const r of issued) if (tokens.map.has(r.token) && usable(r)) tokens.add(r.token, String(r.ip));
  join("marker", tokens.map, 2);

  const lists = new Map();
  for (const r of paths) {
    if (!r.sig || !usable(r)) continue;
    const key = `${r.ip} ${r.sig}`;
    if (!lists.has(key)) lists.set(key, { ip: String(r.ip), sig: r.sig, asked: new Set() });
    lists.get(key).asked.add(String(r.path));
  }
  const same = under();
  for (const { ip, sig, asked } of lists.values()) if (asked.size >= GANG_LIMITS.leastPaths) same.add(`${sig}\n${[...asked].sort().join("\n")}`, ip);
  join("paths", same.map, 2);

  const hours = under();
  for (const r of nets) if (r.sig && r.stack && r.asn && usable(r)) hours.add([r.sig, r.stack, r.asn, Math.floor(r.first / 3600), Math.floor(r.last / 3600)].join("|"), String(r.ip));
  join("hours", hours.map, 3);

  const groups = new Map();
  for (const [ip, why] of reasons) {
    const root = find(ip);
    if (!groups.has(root)) groups.set(root, { ips: [], why: new Set() });
    groups.get(root).why.add(why);
  }
  for (const ip of parent.keys()) if (groups.has(find(ip))) groups.get(find(ip)).ips.push(ip);
  return [...groups.values()].map((g) => ({ ips: g.ips, why: Object.keys(GANG_WHY).filter((w) => g.why.has(w)) }));
}

// What is stored after a run: the gangs there were, with what was found now.
export function mergeGangs(before, found, rows, rules, now) {
  const doc = normalizeGangs(before);
  const known = new Set(rows.nets.filter(isKnown).map((r) => String(r.ip)));
  for (const g of doc.gangs) for (const ip of Object.keys(g.members)) if (known.has(ip)) delete g.members[ip];
  const seen = new Map();
  for (const r of rows.nets) seen.set(String(r.ip), Math.max(seen.get(String(r.ip)) || 0, count(r.last)));
  for (const group of found) {
    const ours = doc.gangs.filter((g) => group.ips.some((ip) => Object.hasOwn(g.members, ip))).sort((a, b) => a.id - b.id);
    const gang = ours[0] || { id: doc.next++, name: "", first: 0, last: 0, probes: 0, ms: 0, person: false, why: [], tools: [], providers: [], paths: [], members: {} };
    if (!ours.length) doc.gangs.push(gang);
    for (const other of ours.slice(1)) {
      Object.assign(gang.members, other.members);
      gang.name = gang.name || other.name;
      gang.first = Math.min(gang.first || other.first, other.first || gang.first);
      gang.person = gang.person || other.person;
      gang.why.push(...other.why);
      doc.gangs.splice(doc.gangs.indexOf(other), 1);
    }
    gang.why = Object.keys(GANG_WHY).filter((w) => gang.why.includes(w) || group.why.includes(w));
    for (const ip of group.ips) gang.members[ip] = seen.get(ip) || now;
  }

  const most = (list, limit) => {
    const sums = new Map();
    for (const [name, n] of list) if (name) sums.set(name, (sums.get(name) || 0) + n);
    return [...sums].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name]) => clean(name, 200));
  };
  const people = new Set(rows.used.filter((r) => Number(r.flags) & 8).map((r) => String(r.ip)));
  const owner = new Map();
  for (const g of doc.gangs) for (const ip of Object.keys(g.members)) owner.set(ip, g);
  const active = new Map();
  for (const r of rows.nets) {
    const g = owner.get(String(r.ip));
    if (!g) continue;
    if (!active.has(g)) active.set(g, []);
    active.get(g).push(r);
  }
  for (const g of doc.gangs) {
    const mine = active.get(g) || [];
    g.probes = mine.reduce((sum, r) => sum + count(r.n), 0);
    g.ms = mine.reduce((sum, r) => sum + count(r.ms), 0);
    for (const r of mine) {
      g.members[r.ip] = Math.max(g.members[r.ip] || 0, count(r.last));
      g.first = Math.min(g.first || count(r.first), count(r.first));
      g.last = Math.max(g.last, count(r.last));
    }
    g.person = g.person || Object.keys(g.members).some((ip) => people.has(ip));
    // One that has gone quiet keeps what was last known about it.
    if (mine.length) {
      g.tools = most(mine.map((r) => [shownAs(r.tool, r.ua, rules, r.sig || "", r.stack || ""), count(r.n)]), 3);
      g.providers = most(mine.map((r) => [(providerFor(r.asn, r.org) || {}).name || clean(r.org, 80), count(r.n)]), 3);
      const paths = most(rows.paths.filter((r) => Object.hasOwn(g.members, r.ip)).map((r) => [r.path, count(r.n)]), 5);
      if (paths.length) g.paths = paths;
    }
    // No address is kept longer than the probes it came from.
    g.members = Object.fromEntries(Object.entries(g.members).filter(([, last]) => now - last < GANG_LIMITS.keepDays * DAY).sort((a, b) => b[1] - a[1]).slice(0, GANG_LIMITS.members));
  }
  // What is left of one after members went is only a gang on two networks or more.
  doc.gangs = doc.gangs.filter((g) => new Set(Object.keys(g.members).map(networkOf)).size > 1).sort((a, b) => b.last - a.last).slice(0, GANG_LIMITS.gangs);
  doc.at = now;
  return doc;
}

export async function noteGangs(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const from = `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${WINDOW}' DAY${withoutIgnored(env)}`;
  const n = "sum(_sample_interval) AS n";
  const [nets, paths, used, issued] = await Promise.all([
    sql(
      env,
      `SELECT index1 AS ip, blob3 AS tool, blob4 AS ua, blob5 AS asn, blob6 AS org, blob12 AS sig, blob13 AS stack, ${n}, sum(double2 * _sample_interval) AS ms, ` +
        `min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ${from} GROUP BY ip, tool, ua, asn, org, sig, stack ORDER BY n DESC LIMIT 1000`
    ),
    sql(env, `SELECT index1 AS ip, blob12 AS sig, blob1 AS path, ${n} ${from} GROUP BY ip, sig, path ORDER BY ip LIMIT ${GANG_LIMITS.pathRows}`),
    sql(env, `SELECT index1 AS ip, blob19 AS token, double7 AS flags, ${n} ${from} AND blob19 != '' GROUP BY ip, token, flags ORDER BY n DESC LIMIT 300`),
    sql(env, `SELECT index1 AS ip, blob18 AS token, ${n} ${from} AND blob18 != '' GROUP BY ip, token ORDER BY n DESC LIMIT 1000`),
  ]);
  // A list that was cut short ends in the middle of an address: leave that one out.
  if (paths.length >= GANG_LIMITS.pathRows) {
    const last = paths[paths.length - 1].ip;
    while (paths.length && paths[paths.length - 1].ip === last) paths.pop();
  }
  const [rules, decisions] = await Promise.all([readDoc(env, KEYS.rules), readDoc(env, KEYS.decisions)]);
  const found = findGangs({ nets, paths, used, issued });
  const before = await readDocForChange(env, KEYS.gangs);
  if (!found.length && !normalizeGangs(before).gangs.length) return "none yet";
  const doc = mergeGangs(before, found, { nets, paths, used }, withDecisions(normalizeRules(rules), decisions), Math.floor(now / 1000));
  await writeDoc(env, KEYS.gangs, doc);
  return `${doc.gangs.length} known, ${found.length} seen in ${WINDOW} days`;
}

// ---- the page --------------------------------------------------------------

// Until the owner names a gang it goes by a nickname, worked out from its
// number: it stays the same for good, and no two of the first 600 share one.
const HOW = ["Soggy", "Confused", "Sleepy", "Grumpy", "Wobbly", "Caffeinated", "Lost", "Sneaky", "Clumsy", "Overpaid", "Unpaid", "Bargain-Bin", "Damp", "Nervous", "Discount", "Moldy", "Dizzy", "Feral", "Suspicious", "Underslept", "Crusty", "Jittery", "Forgetful", "Squeaky"];
const WHO = ["Raccoons", "Pigeons", "Interns", "Noodles", "Goblins", "Hamsters", "Pickles", "Burglars", "Ferrets", "Waffles", "Lobsters", "Possums", "Muffins", "Pirates", "Turnips", "Weasels", "Sock Thieves", "Meatballs", "Geese", "Gremlins", "Dumplings", "Seagulls", "Bandits", "Potatoes", "Llamas"];
export const nickname = (id) => `The ${HOW[(id * 7) % HOW.length]} ${WHO[(id * 11) % WHO.length]}`;
export const gangName = (g) => g.name || nickname(g.id);

export function drawGangs(doc, { here, token, bot = "", marks = null }) {
  const { gangs, at } = normalizeGangs(doc);
  const lead = `<p class="lead">Addresses on different networks that look like the same people at work, from the probes of the last ${WINDOW} days.</p>`;
  if (!gangs.length) return card("No gangs yet", `<p>Nothing recorded so far ties two networks together. This is looked at every few hours.</p>`, "full");
  const list = (words, wrap) => words.map(wrap).join(", ");
  const row = (g) => {
    const ips = Object.entries(g.members);
    const networks = new Set(ips.map(([ip]) => networkOf(ip))).size;
    return [
      {
        html:
          `<form method="post" action="${here}" class="line"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="id" value="${g.id}">` +
          `<input name="name" value="${esc(g.name)}" placeholder="${nickname(g.id)}" maxlength="${GANG_LIMITS.name}" aria-label="Name for ${nickname(g.id)}"><button type="submit" class="quiet">Save</button>${bot ? `<a href="${bot}?gang=${g.id}">Open</a>` : ""}</form>`,
        sort: gangName(g),
      },
      { html: when(g.last), sort: g.last },
      { html: `${fmt(ips.length)}<details><summary>Show</summary>${ips.map(([ip]) => addressCell(ip, bot, marks).html).join("<br>")}</details>`, sort: ips.length },
      numCell(networks),
      numCell(g.probes),
      { html: duration(g.ms), sort: g.ms },
      cell([...g.why.map((w) => GANG_WHY[w]), ...(g.person ? ["A person probably looked"] : [])].join(". ")),
      cell(g.tools.join(", ")),
      cell(g.providers.join(", ")),
      { html: list(g.paths, (p) => `<code>${esc(p)}</code>`), sort: g.paths.join(" ") },
    ];
  };
  return (
    lead +
    card(
      "Gangs",
      table(
        "gangs",
        "gangs",
        [
          { name: "Name" },
          { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true },
          { name: "Addresses", num: true },
          { name: "Networks", num: true },
          { name: "Probes", num: true },
          { name: "Time wasted", key: "Time wasted (ms)", num: true },
          { name: "What ties them together", wide: true },
          { name: "Tools", wide: true },
          { name: "Providers", wide: true },
          { name: "Mostly asked for", wide: true },
        ],
        gangs.map(row)
      ) +
        note(
          `One using what another was shown is close to proof. The other two are good signs, no more: people who never met can run the same program with the same list. ` +
            `Probes and time are of the last ${WINDOW} days. A gang only gives them a name, and changes nothing about what is trapped.${at ? ` Last looked at ${when(at)}.` : ""}`
        ),
      "full"
    )
  );
}

export const GANGS_CSS = `.line{display:flex;align-items:center;gap:.5rem;margin:0}.line input{min-width:17rem}td details summary{display:list-item;cursor:pointer;color:var(--dim)}.flash{border:1px solid var(--bad);border-left-width:3px;border-radius:4px;padding:.6rem .9rem}`;

export async function gangs(request, env, ctx) {
  const here = `${ctx.base}/gangs`;
  let failure = "";
  if (ctx.form) {
    try {
      const doc = normalizeGangs(await readDocForChange(env, KEYS.gangs));
      const gang = doc.gangs.find((g) => String(g.id) === String(ctx.form.get("id")));
      if (gang) {
        gang.name = clean(ctx.form.get("name"), GANG_LIMITS.name);
        await writeDoc(env, KEYS.gangs, doc);
        return new Response(null, { status: 303, headers: { location: here, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
      failure = "That gang is not on the list any more.";
    } catch {
      failure = "The name could not be saved just now. Try again in a moment.";
    }
  }
  const body = heading(ctx.session, ctx.base, "gangs") + (failure ? `<p class="flash">${esc(failure)}</p>` : "") + drawGangs(await readDoc(env, KEYS.gangs), { here, token: ctx.token, bot: `${ctx.base}/bot`, marks: marksOf(await readDoc(env, KEYS.badges)) }) + `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: gangs", body, { css: REPORT_CSS + GANGS_CSS, script: REPORT_JS, nonce }), failure ? 400 : 200, [secure(nonce)]);
}
