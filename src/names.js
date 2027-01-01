// Optional: ask Claude what a name is the first time a bot turns up with it.
// "ureq/2.12.1" is a program, "Knoppix" in a browser's name is odd: each such
// name is looked up once, by the hourly run after it appeared or when the owner
// presses "Look up those waiting" on the Settings page, where this can be switched
// off too. A Claude lookup takes up to a minute, too long to do it as the bot
// arrives. research.js does the asking, and what it says there about safety
// holds here too.
//
// A clear answer with a source the search really returned becomes a label
// (decide.js), which can be undone and never changes what is trapped. What was
// found out short of that is kept as words for the bot's page, and labels nothing.
//
// A name that turns up on three networks is shown as what the bot says it is
// ("Says: Example"), without asking anybody, until Claude finds out more.
//
// Names are free to make up, so there is an end to it: the random-looking are
// passed over, one that fewer than three networks use waits until more do, and the owner's two limits in dollars (spend.js)
// that all research shares.
import { sql, canQuery, readDocForChange, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { clientFor, declared, VAGUE } from "./classify.js";
import { isCommon, nameIn } from "./self-name.js";
import { knownBot } from "./known.js";
import { switchesOf } from "./outside.js";
import { networkOf } from "./budget.js";
import { cleanName, normalizeRules, saysId } from "./rules.js";
import { withDecisions, normalizeDecisions } from "./decide.js";
import { normalizeInbox } from "./suggest.js";
import { charge, roomFor } from "./spend.js";
import { tellable } from "./around.js";

// apart: seconds between two visits that make one address worth a question.
export const NAME_LIMITS = { apart: 43200, perRun: 4, tries: 2, kept: 400, days: 14, networks: 3, saysPerRun: 3, says: 40, paths: 15 };
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const money = (value) => (Number(value) > 0 ? Math.round(Number(value) * 10000) / 10000 : 0);
const text = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);

// ---- what is kept ---------------------------------------------------------------

const https = (value) => {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && !url.username && !url.port ? url.href.slice(0, 200) : "";
  } catch {
    return "";
  }
};
export function normalizeNames(doc, now = Date.now()) {
  const from = doc && typeof doc === "object" && doc.v === 1 ? doc : {};
  const day = new Date(now).toISOString().slice(0, 10);
  const sameDay = from.day === day;
  // The two amounts are from before spend.js kept them, which reads them once.
  const sameMonth = from.month === day.slice(0, 7);
  const out = { v: 1, day, usdToday: sameDay ? money(from.usdToday) : 0, held: sameDay ? text(from.held, 200) : "", month: day.slice(0, 7), spentUsd: sameMonth ? money(from.spentUsd) : 0, names: {} };
  const all = Object.entries(from.names && typeof from.names === "object" ? from.names : {}).filter(([key, n]) => /^[a-z][a-z0-9._-]{2,29}$/.test(key) && n && typeof n === "object");
  for (const [key, n] of all.sort((a, b) => count(b[1].at) - count(a[1].at)).slice(0, NAME_LIMITS.kept)) {
    out.names[key] = { at: count(n.at), state: ["asking", "clear", "unsure", "failed"].includes(n.state) ? n.state : "unsure", tries: count(n.tries), label: cleanName(n.label) || "", what: text(n.what, 400), url: https(n.url) };
  }
  return out;
}

// A run that was cut short leaves "asking" behind, which is a failure after a while.
// One from before what was found out short of certain was kept is asked about once more.
const open = (entry, now) => !entry || (entry.state === "unsure" && !entry.what && entry.tries < NAME_LIMITS.tries) || ((entry.state === "failed" || (entry.state === "asking" && now - entry.at > 900000)) && entry.tries < NAME_LIMITS.tries);

// ---- asking -----------------------------------------------------------------------

// The names nobody has looked up yet, the latest first, as research.js wants
// them. The common libraries are known for what they are, and so are the
// crawlers: neither is ever in here.
const seenBy = (env) => `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${NAME_LIMITS.days}' DAY AND blob3 = '' AND blob4 != ''${withoutIgnored(env)}`;
async function newNames(env, doc, rules, now) {
  const seenAs = (which, most) => sql(env, `SELECT blob4 AS ua, blob12 AS sig, blob13 AS stack, blob14 AS headers, blob15 AS transport, sum(_sample_interval) AS n, count(DISTINCT index1) AS ips, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ${seenBy(env)}${which} GROUP BY ua, sig, stack, headers, transport ORDER BY last DESC LIMIT ${most}`);
  // Those that are asked about once more may have come long before the latest.
  const again = Object.keys(doc.names).filter((key) => doc.names[key].state === "unsure" && open(doc.names[key], now) && /^[a-z0-9.-]+$/.test(key)).slice(0, 40);
  const rows = (await Promise.all([seenAs("", 300), again.length ? seenAs(` AND (${again.map((key) => `lower(blob4) LIKE '%${key}%'`).join(" OR ")})`, 200).catch(() => []) : []])).flat();
  const found = new Map();
  // One address that came by once is most often never seen again, and nobody has written about it.
  const seen = new Map();
  for (const r of rows) {
    const { key } = nameIn(r.ua) || {};
    if (!key) continue;
    const s = seen.get(key) || { ips: 0, first: Infinity, last: 0 };
    seen.set(key, { ips: Math.max(s.ips, count(r.ips)), first: Math.min(s.first, count(r.first) || count(r.last)), last: Math.max(s.last, count(r.last)) });
  }
  const once = ({ ips, first, last }) => ips < 2 && last - first < NAME_LIMITS.apart;
  for (const r of rows) {
    const named = nameIn(r.ua);
    if (!named || (once(seen.get(named.key)) && !doc.names[named.key]) || found.has(named.key) || !open(doc.names[named.key], now) || knownBot(r.ua)) continue;
    const family = clientFor(null, r.ua, rules, r.sig, r.stack);
    if (!(VAGUE.has(family) || SAID.test(family)) || family === "Generic script") continue;
    found.set(named.key, { ...named, id: named.key, kind: "name", again: Boolean(doc.names[named.key]), ua: r.ua, sig: /^[0-9a-f]{8,32}$/.test(r.sig) ? r.sig : "", headers: r.headers, transport: r.transport, probes: count(r.n), ips: count(r.ips), paths: [] });
  }
  return spread(env, [...found.values()]);
}
// Those of them that bots on several networks go by. What a single one calls itself is mostly its own invention: nobody has
// written about it, so Claude finds nothing and is paid all the same. One whose question failed has been through here.
async function spread(env, names) {
  const asked = names.filter(({ key, again }) => !again && /^[a-z0-9._-]+$/.test(key)).slice(0, 40);
  const networks = new Map(asked.map(({ key }) => [key, new Set()]));
  if (asked.length) {
    const rows = await sql(env, `SELECT blob4 AS ua, index1 AS ip, count() AS n ${seenBy(env)} AND (${asked.map(({ key }) => `lower(blob4) LIKE '%${key}%'`).join(" OR ")}) GROUP BY ua, ip ORDER BY n DESC LIMIT 2000`);
    for (const r of rows) {
      const own = networks.get((nameIn(r.ua) || {}).key);
      if (own) own.add(networkOf(String(r.ip)));
    }
  }
  return names.filter(({ key, again }) => again || (networks.has(key) && networks.get(key).size >= NAME_LIMITS.networks));
}
const SAID = /^Says: /;
const documents = (env) => Promise.all([KEYS.names, KEYS.inbox, KEYS.rules, KEYS.decisions, KEYS.outside].map((key) => readDocForChange(env, key)));

// For the Settings page: how many names wait.
export async function namesWaiting(env, now = Date.now()) {
  if (!env.LABYRINTH_CLAUDE_KEY || !env.LABYRINTH_KV || !canQuery(env)) return { waiting: 0 };
  const [stored, , rulesDoc, decisions, switches] = await documents(env);
  const doc = normalizeNames(stored, now);
  const own = normalizeRules(rulesDoc);
  const off = own.paused.learning || !switchesOf(switches).names;
  return { waiting: off ? 0 : (await newNames(env, doc, withDecisions(own, decisions), now)).length };
}

// Asks about a few of them. left: how many are still waiting after that.
export async function lookUpNames(env, { now = Date.now(), ask = null } = {}) {
  if (!env.LABYRINTH_CLAUDE_KEY || !env.LABYRINTH_KV || !canQuery(env)) return { note: "no Claude key set, skipped", error: "Claude is not set up." };
  const [stored, inboxDoc, rulesDoc, decisions, switches] = await documents(env);
  if (!switchesOf(switches).names) return { note: "switched off", error: "Looking up unknown names is switched off." };
  const own = normalizeRules(rulesDoc);
  if (own.paused.learning) return { note: "learning is switched off", error: "Learning is switched off." };
  const doc = normalizeNames(stored, now);
  if (doc.held) return { note: `held until tomorrow: ${doc.held}`, error: "Claude could not be asked today. The names wait until tomorrow." };
  const room = await roomFor(env, "names", now);
  if (!room.fit) return { note: `${room.full} Skipped`, error: `${room.full} The names wait.` };

  const waiting = await newNames(env, doc, withDecisions(own, decisions), now);
  const asked = waiting.slice(0, Math.min(NAME_LIMITS.perRun, room.fit));
  if (!asked.length) return { note: "no new names", asked: 0, left: 0 };

  const { research, DEFAULT_MODEL } = await import("./research.js");

  const sigs = asked.map((a) => a.sig).filter(Boolean);
  if (sigs.length) {
    const paths = await sql(env, `SELECT blob12 AS sig, blob1 AS path, blob4 AS ua, sum(_sample_interval) AS n, min(toUnixTimestamp(timestamp)) AS first ${seenBy(env)} AND blob12 IN (${sigs.map((s) => `'${s}'`).join(", ")}) GROUP BY sig, path, ua ORDER BY n DESC LIMIT 600`).catch(() => []);
    const may = await tellable(env);
    // The most asked for, in the order in which it asked: that too tells tools apart.
    const of = (a) => paths.filter((p) => p.sig === a.sig && (nameIn(p.ua) || {}).key === a.key);
    for (const a of asked) a.paths = [...new Set(of(a).map((p) => ({ ...p, path: may(p.path) })).filter((p) => p.path).slice(0, NAME_LIMITS.paths).sort((x, y) => count(x.first) - count(y.first)).map((p) => p.path))];
  }

  // Written down before the call: whatever happens next, nobody pays twice.
  for (const a of asked) doc.names[a.key] = { at: now, state: "asking", tries: count((doc.names[a.key] || {}).tries) + 1, label: "", what: "", url: "" };
  const settle = await charge(env, "names", asked.length, now);
  await writeDoc(env, KEYS.names, doc);
  let result;
  try {
    result = await (ask || research)(env.LABYRINTH_CLAUDE_KEY, String(env.LABYRINTH_CLAUDE_MODEL || DEFAULT_MODEL), asked);
  } catch (err) {
    result = { status: "failed", note: text(err && err.message, 200), usd: err && err.free ? 0 : undefined };
  }
  await settle(result.usd);
  if (result.status === "blocked") doc.held = text(result.note, 200) || "blocked";
  const clear = [];
  for (const a of asked) {
    const entry = doc.names[a.key];
    const found = result.findings && result.findings[a.id];
    if (result.status === "failed" || result.status === "blocked") entry.state = "failed";
    else Object.assign(entry, { state: "unsure", tries: NAME_LIMITS.tries });
    if (!found) continue;
    const url = https(found.repo) || https((found.sources || [])[0]);
    // A name that passes for a crawler that can be checked is not given out.
    const sure = found.confidence === "high" && !result.suspect && found.label && url && !knownBot(found.label);
    Object.assign(entry, sure ? { state: "clear", label: found.label, what: text(found.evidence, 400), url } : { what: result.suspect || knownBot(found.label) ? "" : text(found.evidence, 400), url });
    if (sure) clear.push({ a, entry });
  }
  await writeDoc(env, KEYS.names, doc);

  // Read again: the owner may have changed something while Claude was looking.
  let labelled = 0;
  if (clear.length) {
    const [rulesNow, before] = await Promise.all([KEYS.rules, KEYS.decisions].map((key) => readDocForChange(env, key)));
    const mine = normalizeRules(rulesNow);
    if (!mine.paused.deciding) {
      const next = normalizeDecisions(before);
      for (const { a, entry } of clear) {
        const id = saysId(a.match);
        if (mine.dismissed.includes(id) || next.labels.some((l) => l.id === id && !SAID.test(l.name))) continue;
        next.labels = next.labels.filter((l) => l.id !== id);
        next.labels.unshift({ id, name: entry.label, ua: a.match, at: now, why: `Claude looked up "${a.word}" and found a source.`, url: entry.url });
        labelled++;
      }
      if (labelled) await writeDoc(env, KEYS.decisions, normalizeDecisions(next));
    }
  }
  const failed = result.status === "failed" || result.status === "blocked";
  return { asked: asked.length, left: waiting.length - asked.length, labelled, note: `${result.status}: asked about ${asked.length}, ${labelled} labelled, about $${(Number(result.usd) || 0).toFixed(2)}`, ...(failed ? { error: "Claude did not answer. Try again later." } : {}) };
}

// The names that bots on several networks (/24, or /48) call themselves. Nobody is asked, and it
// can be undone like any label.
export async function noteSaid(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const [rulesDoc, before] = await Promise.all([KEYS.rules, KEYS.decisions].map((key) => readDocForChange(env, key)));
  const own = normalizeRules(rulesDoc);
  if (own.paused.learning || own.paused.deciding) return "switched off";
  const next = normalizeDecisions(before);
  const rules = withDecisions(own, before);
  const rows = await sql(env, `SELECT blob4 AS ua, blob12 AS sig, blob13 AS stack, index1 AS ip, sum(_sample_interval) AS n ${seenBy(env)} GROUP BY ua, sig, stack, ip ORDER BY n DESC LIMIT 1500`);
  const found = new Map();
  // Many addresses use one program, so each user agent is looked at once.
  const names = new Map();
  const nameOf = (ua) => {
    if (!names.has(ua)) {
      const named = nameIn(ua);
      names.set(ua, named && !knownBot(ua) && !declared(ua) ? named : null);
    }
    return names.get(ua);
  };
  for (const r of rows) {
    const named = nameOf(r.ua);
    if (!named) continue;
    const family = clientFor(null, r.ua, rules, r.sig, r.stack);
    if (!VAGUE.has(family) || family === "Generic script") continue;
    if (!found.has(named.key)) found.set(named.key, { ...named, networks: new Set() });
    found.get(named.key).networks.add(networkOf(String(r.ip)));
  }
  let left = Math.min(NAME_LIMITS.saysPerRun, NAME_LIMITS.says - next.labels.filter((l) => SAID.test(l.name)).length);
  let given = 0;
  // One from before a word was known to be a common one goes again.
  const had = next.labels.length;
  next.labels = next.labels.filter((l) => !(SAID.test(l.name) && isCommon(l.ua)));
  const dropped = had - next.labels.length;
  for (const { word, match, networks } of found.values()) {
    const id = saysId(match);
    const name = cleanName(`Says: ${word}`);
    if (left <= 0) break;
    if (networks.size < NAME_LIMITS.networks || !name || own.dismissed.includes(id) || next.labels.some((l) => l.id === id)) continue;
    next.labels.unshift({ id, name, ua: match, at: now, why: `Bots on ${networks.size} networks call themselves "${word}".` });
    left--;
    given++;
  }
  if (given || dropped) await writeDoc(env, KEYS.decisions, normalizeDecisions(next));
  return `${given} names several networks use`;
}

export const noteNames = async (env, options) => (await lookUpNames(env, options)).note;
