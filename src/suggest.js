// Turning what was recorded into suggestions for the owner: clients worth a
// name, and paths worth trapping. Pure logic over rows the daily job has read
// back; no platform APIs. Nothing here takes effect: the clear ones are acted
// on by decide.js, and the owner approves or dismisses the rest on the
// dashboard, because all of it is built from what scanners chose to send.
import { cleanName, cleanBait, labelFor, learnedBait, neverBait, labelId, stackId, saysId, baitId } from "./rules.js";
import { clientFor, targetFor, declared, MADE_UP, VAGUE } from "./classify.js";
import { judgeBait, judgeLabel, caughtOf, pathReading, worthAsking } from "./decide.js";
import { reserved } from "./lures.js";
import { madeUpPath } from "./made-up.js";
import { isMasked } from "./mask.js";
import { isBait } from "./trap.js";

// clear: how many paths that need nobody's approval are carried to the next
// step, besides the ones for the owner.
export const LIMITS = { labels: 12, bait: 60, clear: 60, seen: 400 };
// A client is worth naming once this many addresses, or this many probes, share
// it. A bot that says who it is has already told its clients apart from the
// rest, so two addresses are enough (saysIps). Probes alone never are: one
// address can send any number of them under any name it likes, which is also
// why these suggestions get only some of the places (saysMost).
export const ENOUGH = { ips: 3, probes: 20, baitIps: 3, userAgents: 5, saysIps: 2, saysMost: 4 };

// Has this client a name already, from the owner or from decide.js?
const named = (rules, sig, stack, ua) => labelFor(rules, sig, stack, ua) || (rules.named ? labelFor({ labels: rules.named }, sig, stack, ua) : null);

// Is this the user agent of a bot that has a name? Software that such a bot is
// built on is not the mark of any single client.
const knownBot = (ua, rules) => {
  const name = clientFor(null, ua, rules, "", "");
  return !VAGUE.has(name) && name !== MADE_UP;
};

const text = (value, max = 400) => String(value === undefined || value === null ? "" : value).slice(0, max);
const count = (value) => Math.max(0, Math.round(Number(value) || 0));

export const emptyInbox = () => ({
  v: 1,
  at: 0,
  labels: [],
  bait: [],
  more: 0,
  research: { month: "", spentUsd: 0, runs: 0, day: "", last: null, seen: [] },
});

// Whatever was stored, hand back an inbox in the expected shape. Everything in
// it is shown on a page, so nothing here is trusted beyond being text and numbers.
export function normalizeInbox(doc) {
  const inbox = emptyInbox();
  if (!doc || typeof doc !== "object" || doc.v !== 1) return inbox;
  inbox.at = count(doc.at);
  if (Array.isArray(doc.labels)) inbox.labels = doc.labels.filter((s) => s && typeof s === "object" && typeof s.id === "string").slice(0, LIMITS.labels * 2);
  if (Array.isArray(doc.bait)) inbox.bait = doc.bait.filter((s) => s && typeof s === "object" && typeof s.id === "string").slice(0, LIMITS.bait + LIMITS.clear);
  inbox.more = count(doc.more);
  const r = doc.research && typeof doc.research === "object" ? doc.research : {};
  inbox.research = {
    month: text(r.month, 7),
    spentUsd: Number(r.spentUsd) > 0 ? Number(r.spentUsd) : 0,
    runs: count(r.runs),
    day: text(r.day, 10),
    last: r.last && typeof r.last === "object" ? r.last : null,
    seen: Array.isArray(r.seen) ? r.seen.filter((id) => typeof id === "string").slice(0, LIMITS.seen) : [],
  };
  return inbox;
}

// The suggestions still waiting: not dismissed, and not already covered by
// something the owner has approved since they were made, or by the trap itself.
// looked: the document of looked.js, for what the research found about a path.
export function waiting(inboxDoc, rules, looked) {
  const inbox = normalizeInbox(inboxDoc);
  const dismissed = new Set(rules.dismissed);
  const known = (looked && looked.paths) || {};
  const labels = inbox.labels.filter((s) => !dismissed.has(s.id) && !(s.kind === "stack" && (Array.isArray(s.samples) ? s.samples : []).some((ua) => knownBot(ua, rules))) && !named(rules, s.sig, s.stack, s.kind === "stack" ? "" : s.ua));
  const bait = inbox.bait.filter((s) => !dismissed.has(s.id) && !learnedBait(rules, s.path) && !isBait(s.path) && cleanBait(s.path)).map((s) => ({ ...s, target: s.target && s.target !== "Other" ? s.target : targetFor(s.path), found: Object.hasOwn(known, s.path) ? known[s.path] : null }));
  return { labels, bait, total: labels.length + bait.length, inbox };
}

// A path that is not clear goes to the owner only with something to go by. The
// rest is watched, with how far it is from being settled, or left alone.
function judgePath(s) {
  const verdict = judgeBait(s);
  if (verdict.clear || verdict.later || worthAsking(s)) return verdict;
  const { caught, ips, needed } = caughtOf(s);
  return { ...verdict, later: true, alone: !needed, why: needed ? `${verdict.why} ${caught} of ${ips} asking for it were caught in other traps, and it takes ${needed}.` : verdict.why };
}

// The same, split by who settles them: the ones that need the owner, each with
// the reason it was held back, and the ones Labyrinth will act on, is still
// watching or leaves alone (handled). total counts only what needs the owner.
// unsure: the paths that research could still settle (looked.js).
export function forOwner(inboxDoc, rules, { now = Date.now(), research = false, paths = null } = {}) {
  const open = waiting(inboxDoc, rules, paths);
  if (rules.paused.deciding) return { ...open, handled: [], unsure: open.bait };
  const looked = new Set(open.inbox.research.seen);
  const handled = [];
  const sort = (list, judge) =>
    list.flatMap((s) => {
      const verdict = judge(s);
      if (!verdict.clear && !verdict.later) return [{ ...s, held: verdict.why }];
      handled.push({ id: s.id, what: s.path || s.name, bait: Boolean(s.path), clear: verdict.clear, why: verdict.why, ...(verdict.alone ? { alone: true } : {}) });
      return [];
    });
  const labels = sort(open.labels, (s) => judgeLabel(s, { now, research, looked }));
  const bait = sort(open.bait, judgePath);
  const unsure = open.bait.filter((s) => {
    const [verdict, reading] = [judgeBait(s), pathReading(s.path)];
    return !verdict.clear && !verdict.later && !reading.never && !reading.page;
  });
  return { labels, bait, handled, unsure, total: labels.length + bait.length, inbox: open.inbox };
}

// A first guess at a name, for the owner to edit: what the bot says it is, or
// the product its user agent names itself as, or failing that something that
// at least tells clients apart. A client already recognised as a particular
// tool (a family that is not VAGUE) needs no suggestion at all.
export function nameGuess(userAgent, family, sig, says = "") {
  if (says) {
    // "github.com/owner/name" reads best as "owner/name".
    const slash = says.indexOf("/");
    const name = cleanName((slash > 0 ? says.slice(slash + 1) : says).slice(0, 40));
    if (name) return name;
  }
  const product = /^([A-Za-z][A-Za-z0-9._+-]{1,30})(?:[\/ ]|$)/.exec(String(userAgent || "").trim());
  const tail = String(sig || "").slice(0, 4);
  if (product && !/^mozilla$/i.test(product[1])) {
    const name = cleanName(`${product[1]} client ${tail}`.trim());
    if (name) return name;
  }
  if (family === "Claims to be a browser") return `Browser look-alike ${tail}`;
  if (family === "No user agent") return `Nameless client ${tail}`;
  return `Unknown client ${tail}`;
}

// groups: one row per client signature that has no fingerprinted tool:
//   { sig, stack, ua, headers, transport, n, ips, paths, first, last }
// stacks: one row per software stack: { stack, uas, ips, n, first, last }
// details: { paths: [{ sig, path, n }], networks: [{ sig, name, n }], agents: [{ stack, ua, n }] }
// previous: the inbox as it was, so notes already attached to a suggestion stay.
export function labelSuggestions({ groups = [], stacks = [], details = {} }, rules, previous, now = 0) {
  const before = new Map(normalizeInbox(previous).labels.map((s) => [s.id, s]));
  const dismissed = new Set(rules.dismissed);
  const out = [];
  const keep = (suggestion) => {
    const old = before.get(suggestion.id);
    out.push({ ...suggestion, since: (old && count(old.since)) || now, ...(old && old.research ? { research: old.research } : {}) });
  };
  const top = (rows, key, value, field, max) =>
    (rows || [])
      .filter((r) => r[key] === value)
      .sort((a, b) => Number(b.n) - Number(a.n))
      .slice(0, max)
      .map((r) => text(r[field], 200));

  // Bots that say who they are, by the link in their user agent. Every client
  // carrying the same link is one bot, whatever version or library each run of
  // it used, so they are offered once, under that link.
  const claims = new Map();
  for (const g of groups) {
    const sig = text(g.sig, 32);
    const ua = text(g.ua);
    if (!/^[0-9a-f]{8,32}$/.test(sig) || !VAGUE.has(clientFor(null, ua)) || named(rules, sig, text(g.stack, 32), ua)) continue;
    const says = declared(ua);
    if (!says) continue;
    if (!claims.has(says)) claims.set(says, { says, rows: [], probes: 0, ips: 0, paths: 0, first: 0, last: 0 });
    const c = claims.get(says);
    c.rows.push(g);
    c.probes += count(g.n);
    // The rows are counted apart, so the same address may be in several of
    // them: the largest row is the number of addresses there are at least.
    c.ips = Math.max(c.ips, count(g.ips));
    c.paths = Math.max(c.paths, count(g.paths));
    c.first = c.first ? Math.min(c.first, count(g.first) || c.first) : count(g.first);
    c.last = Math.max(c.last, count(g.last));
  }
  for (const c of [...claims.values()].sort((a, b) => b.ips - a.ips || b.probes - a.probes)) {
    if (out.length >= ENOUGH.saysMost) break;
    const id = saysId(c.says);
    if (dismissed.has(id) || c.ips < ENOUGH.saysIps) continue;
    const busiest = [...c.rows].sort((a, b) => count(b.ips) - count(a.ips) || count(b.n) - count(a.n));
    const sig = text(busiest[0].sig, 32);
    const ua = text(busiest[0].ua);
    const family = clientFor(null, ua);
    keep({
      id,
      kind: "says",
      says: c.says,
      sig,
      stack: text(busiest[0].stack, 32),
      ua,
      family,
      name: nameGuess(ua, family, sig, c.says),
      headers: text(busiest[0].headers),
      transport: text(busiest[0].transport, 40),
      probes: c.probes,
      ips: c.ips,
      clients: c.rows.length,
      distinctPaths: c.paths,
      first: c.first,
      last: c.last,
      samples: [...new Set(busiest.map((g) => text(g.ua, 200)))].slice(0, 3),
      paths: top(details.paths, "sig", sig, "path", 6),
      networks: top(details.networks, "sig", sig, "name", 3),
    });
  }

  for (const g of groups) {
    if (out.length >= LIMITS.labels) break;
    const sig = text(g.sig, 32);
    const stack = text(g.stack, 32);
    if (!/^[0-9a-f]{8,32}$/.test(sig)) continue;
    const id = labelId(sig);
    const ua = text(g.ua);
    const family = clientFor(null, ua);
    if (!VAGUE.has(family) || dismissed.has(id) || named(rules, sig, stack, ua)) continue;
    // Offered above by what it says it is, or dismissed there.
    if (declared(ua)) continue;
    if (count(g.ips) < ENOUGH.ips && count(g.n) < ENOUGH.probes) continue;
    keep({
      id,
      kind: "sig",
      sig,
      stack,
      ua,
      family,
      name: nameGuess(ua, family, sig),
      headers: text(g.headers),
      transport: text(g.transport, 40),
      probes: count(g.n),
      ips: count(g.ips),
      distinctPaths: count(g.paths),
      first: count(g.first),
      last: count(g.last),
      paths: top(details.paths, "sig", sig, "path", 6),
      networks: top(details.networks, "sig", sig, "name", 3),
    });
  }

  // One piece of software giving many different names: a scanner that changes
  // its user agent as it goes. Named by what stays the same, unless a bot that
  // has a name already is built on it too.
  const shared = new Set((details.agents || []).filter((a) => knownBot(text(a.ua), rules)).map((a) => a.stack));
  for (const s of stacks) {
    if (out.length >= LIMITS.labels) break;
    const stack = text(s.stack, 32);
    if (!/^[0-9a-f]{8,32}$/.test(stack)) continue;
    const id = stackId(stack);
    if (shared.has(stack) || dismissed.has(id) || count(s.uas) < ENOUGH.userAgents || count(s.ips) < ENOUGH.ips) continue;
    if (rules.labels.some((l) => l.stack === stack)) continue;
    keep({
      id,
      kind: "stack",
      stack,
      sig: "",
      ua: "",
      family: "Changes its user agent",
      name: `Shape-shifter ${stack.slice(0, 4)}`,
      userAgents: count(s.uas),
      probes: count(s.n),
      ips: count(s.ips),
      first: count(s.first),
      last: count(s.last),
      samples: top(details.agents, "stack", stack, "ua", 4),
    });
  }
  return out;
}

// rows: requests that found nothing, by path and by kind of client:
//   { path, type, n, ips, first, last }
// crawled: paths that a self-declared search or AI crawler also asked for.
// caught: a Map from path to how many of the addresses asking for it had been
// caught in other traps (daily.js).
// tally, when given, is told how many paths were looked at, and how many more
// are for the owner than the list has room for.
export function baitSuggestions({ rows = [], crawled = [], caught = new Map() }, rules, previous, now = 0, tally = {}) {
  Object.assign(tally, { looked: 0, more: 0 });
  const before = new Map(normalizeInbox(previous).bait.map((s) => [s.id, s]));
  const dismissed = new Set(rules.dismissed);
  const linked = new Set(crawled.map((r) => text(r.path, 200).toLowerCase()));
  const byPath = new Map();
  for (const r of rows) {
    const path = text(r.path, 200);
    if (!byPath.has(path)) byPath.set(path, { path, probes: 0, ips: 0, sure: 0, first: 0, last: 0, types: new Map() });
    const p = byPath.get(path);
    p.probes += count(r.n);
    // One address seen as two kinds of client is counted twice here; rare
    // enough not to matter for a suggestion. What is decided without the
    // owner goes by the largest row alone: there are at least that many.
    p.ips += count(r.ips);
    p.sure = Math.max(p.sure, count(r.ips));
    p.first = p.first ? Math.min(p.first, count(r.first) || p.first) : count(r.first);
    p.last = Math.max(p.last, count(r.last));
    const type = text(r.type, 80) || "Unknown";
    p.types.set(type, (p.types.get(type) || 0) + count(r.n));
  }
  // The clear ones and the ones for the owner each have their own places, so
  // a pile of either never keeps the other out.
  const clear = [];
  const unsure = [];
  for (const p of [...byPath.values()].sort((a, b) => b.ips - a.ips || b.probes - a.probes)) {
    // A lure's own address, however many came asking, is never offered as
    // bait: those requests are the lures working, or near misses of them.
    // Nor is a name that a scanner made up to test the site.
    // Of one with something cut out nobody knows the address any more.
    if (reserved(p.path) || madeUpPath(p.path) || isMasked(p.path)) continue;
    const clean = cleanBait(p.path);
    if (!clean || p.ips < ENOUGH.baitIps) continue;
    const id = baitId(clean.path);
    // Something links to a path that crawlers fetch, so it is not only scanners asking.
    if (dismissed.has(id) || linked.has(clean.path) || neverBait(clean.path) || learnedBait(rules, clean.path)) continue;
    const types = [...p.types].sort((a, b) => b[1] - a[1]);
    const browsers = p.types.get("Claims to be a browser") || 0;
    const old = before.get(id);
    const suggestion = {
      id,
      path: clean.path,
      probes: p.probes,
      ips: p.ips,
      sure: p.sure,
      caught: count(caught.get(clean.path)),
      browsers: p.probes > 0 ? Math.round((browsers / p.probes) * 100) / 100 : 0,
      first: p.first,
      last: p.last,
      target: targetFor(clean.path),
      clients: types.slice(0, 3).map(([name, n]) => ({ name, n })),
      // Mostly browser-like clients can mean a broken link somewhere, not a scan.
      careful: p.probes > 0 && browsers / p.probes > 0.5,
      since: (old && count(old.since)) || now,
    };
    tally.looked++;
    if (judgeBait(suggestion).clear) {
      if (clear.length < LIMITS.clear) clear.push(suggestion);
    } else if (unsure.length < LIMITS.bait) unsure.push(suggestion);
    else tally.more++;
  }
  return [...clear, ...unsure];
}
