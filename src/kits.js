// Kits: the program behind a bot, where nothing gives its name away. A campaign
// (gangs.js) is who works together; a kit is what they run. Strangers on
// different days, whose program connects the same way, sends the same headers and
// asks for the same list, run the same kit.
//
// The signature alone is no kit: it is a library that half the world uses. A kit
// needs a list as well, on three networks, and spread that a campaign cannot
// explain. Where everybody in it is in one campaign, that campaign has said it.
//
// A kit is only a name: nothing is trapped, scored or tied together by it. It has
// a number for good, and is kept with the campaigns, in one document.
import { networkOf } from "./budget.js";
import { afterFor } from "./classify.js";

export const KITS = { most: 60, members: 60, core: 40, keepDays: 90, networks: 3, days: 2, providers: 3, alike: 0.5, same: 0.6, compared: 400 };
const DAY = 86400;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
// What everybody asks for, whatever they run.
const EVERYBODY = new Set(["/", "/robots.txt", "/favicon.ico", "/index.html"]);
const num = (v) => Math.max(0, Math.round(Number(v) || 0));
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
export const kitId = (n) => `kit:${n}`;

export function normalizeKits(value) {
  const out = { next: 1, list: [] };
  const had = value && typeof value === "object" ? value : {};
  for (const k of Array.isArray(had.list) ? had.list : []) {
    if (!k || typeof k !== "object" || !num(k.id) || out.list.length >= KITS.most || out.list.some((one) => one.id === num(k.id))) continue;
    const members = {};
    for (const [ip, last] of Object.entries(k.members && typeof k.members === "object" ? k.members : {}).slice(0, KITS.members)) if (ADDRESS.test(ip) && num(last)) members[ip] = num(last);
    const core = (Array.isArray(k.core) ? k.core : []).slice(0, KITS.core).map((p) => clean(p, 200)).filter(Boolean);
    if (!core.length || !Object.keys(members).length) continue;
    out.list.push({ id: num(k.id), key: clean(k.key, 700), core, members, days: num(k.days), first: num(k.first), last: num(k.last), tool: clean(k.tool, 40), like: clean(k.like, 40) });
  }
  out.next = Math.max(num(had.next), 1, ...out.list.map((k) => k.id + 1));
  return out;
}

const share = (list, set) => list.filter((one) => set.has(one)).length / Math.max(1, list.length);
const alike = (a, b) => share([...a.asked.keys()], b.asked) >= KITS.alike && share([...b.asked.keys()], a.asked) >= KITS.alike;
const fits = (a, b) => !a.values || !b.values || a.values === b.values;

// The kits among these addresses: [{ key, core, ips, days, first, last }].
//   nets { ip, asn, stack, names, http, vals, n }, paths { ip, path, first, last }
//   gangs: lists of addresses, one for each campaign; known(ip): everybody knows who that is
export function findKits({ nets = [], paths = [], gangs = [], known = () => false }) {
  const by = new Map();
  for (const r of nets) {
    const ip = String(r.ip);
    if (!ADDRESS.test(ip) || known(ip) || !r.stack || !r.names) continue;
    // One with several programs goes by the one it used the most.
    const had = by.get(ip);
    if (had && had.n >= num(r.n)) continue;
    by.set(ip, { ip, n: num(r.n), net: networkOf(ip), asn: String(r.asn || ""), key: [r.stack, r.names, r.http || ""].join("|"), values: num(r.vals), asked: new Map() });
  }
  for (const r of paths) {
    const a = by.get(String(r.ip));
    if (!a || EVERYBODY.has(String(r.path))) continue;
    const at = [num(r.first), num(r.last)].filter(Boolean);
    a.asked.set(String(r.path), [...(a.asked.get(String(r.path)) || []), ...at]);
  }
  const bySign = new Map();
  for (const a of by.values()) if (a.asked.size) (bySign.get(a.key) || bySign.set(a.key, []).get(a.key)).push(a);
  const out = [];
  for (const all of bySign.values()) {
    if (all.length < KITS.networks) continue;
    // One joins where it is like half of those there, the longest lists first.
    const groups = [];
    for (const a of all.sort((x, y) => y.asked.size - x.asked.size || (x.ip < y.ip ? -1 : 1)).slice(0, KITS.compared)) {
      const group = groups.find((g) => g.filter((b) => fits(a, b) && alike(a, b)).length * 2 >= g.length);
      if (group) group.push(a);
      else groups.push([a]);
    }
    for (const group of groups) {
      if (new Set(group.map((a) => a.net)).size < KITS.networks) continue;
      const often = new Map();
      for (const a of group) for (const [path, at] of a.asked) (often.get(path) || often.set(path, { n: 0, days: new Set() }).get(path)).n++, at.forEach((t) => often.get(path).days.add(Math.floor(t / DAY)));
      const core = [...often].filter(([, o]) => o.n * 2 >= group.length).sort((x, y) => y[1].n - x[1].n || (x[0] < y[0] ? -1 : 1));
      if (!core.length || (core.length < 2 && core[0][1].days.size < 2)) continue;
      const days = new Set(core.flatMap(([, o]) => [...o.days])).size;
      if (days < KITS.days && new Set(group.map((a) => a.asn).filter(Boolean)).size < KITS.providers) continue;
      if (gangs.some((ips) => group.every((a) => ips.includes(a.ip)))) continue;
      const times = group.flatMap((a) => [...a.asked.values()].flat());
      out.push({ key: group[0].key, core: core.slice(0, KITS.core).map(([path]) => path), ips: group.map((a) => a.ip), days, first: Math.min(...times), last: Math.max(...times), seen: new Map(group.map((a) => [a.ip, Math.max(...[...a.asked.values()].flat())])) });
    }
  }
  return out;
}

// Which tool they run, where its signs are among them: { tool, like }. signs: ip -> [{ name, proof }].
export function toolOf(ips, signs) {
  const proof = new Map();
  let like = "";
  for (const ip of ips) {
    for (const { name, proof: proven } of signs.get(ip) || []) {
      if (proven) proof.set(name, (proof.get(name) || new Set()).add(ip));
      like = like || name;
    }
  }
  const [first] = [...proof].sort((a, b) => b[1].size - a[1].size);
  if (first && first[1].size >= 2) return { tool: first[0], like: "" };
  return { tool: "", like: first ? first[0] : like };
}

// What was found, put with what was known. A kit keeps its number while most of its
// list stays, whoever comes and goes; two that became one are the older one.
export function mergeKits(value, found, { now, signs = new Map() }) {
  const doc = normalizeKits(value);
  for (const f of found) {
    const olds = doc.list.filter((k) => k.key === f.key && k.core.filter((p) => f.core.includes(p)).length >= KITS.same * k.core.length).sort((a, b) => a.id - b.id);
    let kit = olds[0];
    if (!kit) {
      if (doc.list.length >= KITS.most) continue;
      kit = { id: doc.next++, key: f.key, members: {}, first: f.first, days: 0 };
      doc.list.push(kit);
    }
    for (const other of olds.slice(1)) Object.assign(kit.members, other.members);
    doc.list = doc.list.filter((k) => !olds.slice(1).includes(k));
    Object.assign(kit, { core: f.core, days: Math.max(num(kit.days), f.days), first: Math.min(kit.first || f.first, f.first), last: Math.max(num(kit.last), f.last) });
    for (const [ip, last] of f.seen) kit.members[ip] = last;
    // An address runs one kit: the one it was seen with last.
    for (const k of doc.list) if (k !== kit) for (const ip of f.ips) delete k.members[ip];
  }
  for (const k of doc.list) {
    k.members = Object.fromEntries(Object.entries(k.members).filter(([, last]) => now - last < KITS.keepDays * DAY).sort((a, b) => b[1] - a[1]).slice(0, KITS.members));
    const is = toolOf(Object.keys(k.members), signs);
    // Proof stays proof, also when the ones that gave it are gone.
    if (is.tool || is.like) Object.assign(k, k.tool && !is.tool ? {} : is);
  }
  doc.list = doc.list.filter((k) => Object.keys(k.members).length).sort((a, b) => b.last - a.last);
  return doc;
}

// ---- how it is called ---------------------------------------------------------------

const SILENT = new Set(["Other", "Looking around"]);
// What the largest part of its list is after, a third of it or more.
export function kitAfter(kit, rules = null) {
  const after = afterFor(rules);
  const sums = new Map();
  for (const path of kit.core) sums.set(after(path, ""), (sums.get(after(path, "")) || 0) + 1);
  const [first] = [...sums].filter(([what]) => !SILENT.has(what)).sort((a, b) => b[1] - a[1]);
  return first && first[1] * 3 >= kit.core.length ? first[0] : "Wide sweep";
}
export function kitName(kit, rules = null) {
  if (kit.tool) return kit.tool;
  return kit.like ? `Kit ${kit.id}, looks like ${kit.like}` : `Kit ${kit.id} · ${kitAfter(kit, rules)}`;
}

// The ones that stand: not undone on the Learning page.
export const kitsIn = (value, rules = null) => normalizeKits(value).list.filter((k) => !(rules && rules.dismissed && rules.dismissed.includes(kitId(k.id))));
// Address to kit.
export const kitOf = (value, rules = null) => new Map(kitsIn(value, rules).flatMap((k) => Object.keys(k.members).map((ip) => [ip, k])));

// What the Bot page says about it, in a line.
export function kitInWords(kit) {
  const ips = Object.keys(kit.members);
  const networks = new Set(ips.map(networkOf)).size;
  const others = ips.length - 1;
  return `${others > 0 ? `${others} other ${others === 1 ? "address" : "addresses"}, ${networks} networks in all, ${others === 1 ? "connects" : "connect"} the same way and ${others === 1 ? "asks" : "ask"} for the same list` : "Others before it connected the same way and asked for the same list"}, seen on ${kit.days} ${kit.days === 1 ? "day" : "days"}`;
}
