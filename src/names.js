// Optional: ask Claude what a name is the first time a bot turns up with it.
// "ureq/2.12.1" is a program, "Knoppix" in a browser's name is odd: each such
// name is looked up once, by the hourly run after it appeared or when the owner
// presses "Look up those waiting" on the Settings page, where this can be switched
// off too. A Claude lookup takes up to a minute, too long to do it as the bot
// arrives. research.js does the asking, and what it says there about safety
// holds here too.
//
// A clear answer with a source the search really returned becomes a label
// (decide.js), which can be undone and never changes what is trapped. Anything
// else stays unknown.
//
// A name that turns up on three networks is shown as what the bot says it is
// ("Says: Example"), without asking anybody, until Claude finds out more.
//
// Names are free to make up, so there is an end to it: the random-looking are
// passed over, so many names and so much money a day, and the month's budget
// that all research shares.
import { sql, canQuery, readDocForChange, writeDoc, withoutIgnored, datasetOf, KEYS } from "./store.js";
import { clientFor, declared, VAGUE } from "./classify.js";
import { knownBot } from "./known.js";
import { switchesOf } from "./outside.js";
import { networkOf } from "./budget.js";
import { cleanName, normalizeRules, saysId } from "./rules.js";
import { withDecisions, normalizeDecisions } from "./decide.js";
import { normalizeInbox } from "./suggest.js";

export const NAME_LIMITS = { perRun: 4, perDay: 12, usdPerDay: 2, tries: 2, kept: 400, days: 14, networks: 3, saysPerRun: 3, says: 40 };
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const money = (value) => (Number(value) > 0 ? Math.round(Number(value) * 10000) / 10000 : 0);
const text = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);

// ---- which name is worth asking about -----------------------------------------

// What ordinary browsers put in theirs, and words that name nobody.
const COMMON = new Set(
  ("mozilla applewebkit khtml gecko chrome chromium crios safari version mobile edg edge edga edgios firefox fxios opr opera presto trident msie iemobile seamonkey " +
    "windows macintosh linux android iphone ipad ipod cros x11 wayland win64 wow64 win32 compatible intel ppc arm mac cpu tablet touch unknown khtml, " +
    "bot bots crawler spider scanner scan client test tests http https browser agent user-agent useragent script tool app web null none undefined").split(" ")
);
// Nobody calls a program "xkqvzt" or "aGVsbG8Q": letters that cannot be said,
// or capitals and digits all through it.
export function looksMade(word) {
  const letters = word.replace(/[^a-z]/gi, "");
  return letters.length < 3 || !/[aeiouy]/i.test(letters) && letters.length > 4 || /[bcdfghjklmnpqrstvwxz]{5}/i.test(word) || (word.match(/[a-z][A-Z]/g) || []).length > 3 || (word.match(/\d/g) || []).length > 3;
}
const fits = (word) => /^[A-Za-z][A-Za-z0-9._-]{2,29}$/.test(word) && !COMMON.has(word.toLowerCase()) && !looksMade(word);

// { key, word, match } or null. match is what a label looks for in a user agent.
export function nameIn(userAgent) {
  const ua = String(userAgent || "").slice(0, 400);
  const named = (word, match) => ({ key: word.toLowerCase(), word, match: match.toLowerCase() });
  for (const [, word] of ua.matchAll(/(?:^|[\s(;,])([A-Za-z][A-Za-z0-9._-]{0,60})\/[\w.]/g)) if (fits(word)) return named(word, `${word}/`);
  if (!/^mozilla\//i.test(ua)) {
    const [word] = ua.trim().split(/[\s/(;,]/);
    return fits(word) ? named(word, word) : null;
  }
  // A phone's model is in there too, and is nothing to ask about.
  const inside = /^[^(]*\(([^)]*)\)/.exec(ua);
  if (!inside || /android|iphone|ipad|cros/i.test(inside[1])) return null;
  for (const part of inside[1].split(";")) {
    const [word] = part.trim().split(/[\s/:]/);
    if (word.length > 3 && fits(word)) return named(word, word);
  }
  return null;
}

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
  const sameMonth = from.month === day.slice(0, 7);
  const out = { v: 1, day, today: sameDay ? count(from.today) : 0, usdToday: sameDay ? money(from.usdToday) : 0, held: sameDay ? text(from.held, 200) : "", month: day.slice(0, 7), spentUsd: sameMonth ? money(from.spentUsd) : 0, names: {} };
  const all = Object.entries(from.names && typeof from.names === "object" ? from.names : {}).filter(([key, n]) => /^[a-z][a-z0-9._-]{2,29}$/.test(key) && n && typeof n === "object");
  for (const [key, n] of all.sort((a, b) => count(b[1].at) - count(a[1].at)).slice(0, NAME_LIMITS.kept)) {
    out.names[key] = { at: count(n.at), state: ["asking", "clear", "unsure", "failed"].includes(n.state) ? n.state : "unsure", tries: count(n.tries), label: cleanName(n.label) || "", what: text(n.what, 400), url: https(n.url) };
  }
  return out;
}
// Research shares one budget: what both ways of asking have spent this month.
export const spentOnNames = (doc, now) => normalizeNames(doc, now).spentUsd;

// A run that was cut short leaves "asking" behind, which is a failure after a while.
const open = (entry, now) => !entry || ((entry.state === "failed" || (entry.state === "asking" && now - entry.at > 900000)) && entry.tries < NAME_LIMITS.tries);

// ---- asking -----------------------------------------------------------------------

// The names nobody has looked up yet, the latest first, as research.js wants
// them. The common libraries are known for what they are, and so are the
// crawlers: neither is ever in here.
const seenBy = (env) => `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${NAME_LIMITS.days}' DAY AND blob3 = '' AND blob4 != ''${withoutIgnored(env)}`;
async function newNames(env, doc, rules, now) {
  const rows = await sql(env, `SELECT blob4 AS ua, blob12 AS sig, blob13 AS stack, blob14 AS headers, blob15 AS transport, sum(_sample_interval) AS n, count(DISTINCT index1) AS ips, max(toUnixTimestamp(timestamp)) AS last ${seenBy(env)} GROUP BY ua, sig, stack, headers, transport ORDER BY last DESC LIMIT 300`);
  const found = new Map();
  for (const r of rows) {
    const named = nameIn(r.ua);
    if (!named || found.has(named.key) || !open(doc.names[named.key], now) || knownBot(r.ua)) continue;
    const family = clientFor(null, r.ua, rules, r.sig, r.stack);
    if (!(VAGUE.has(family) || SAID.test(family)) || family === "Generic script") continue;
    found.set(named.key, { ...named, id: named.key, kind: "name", ua: r.ua, sig: /^[0-9a-f]{8,32}$/.test(r.sig) ? r.sig : "", headers: r.headers, transport: r.transport, probes: count(r.n), ips: count(r.ips), paths: [] });
  }
  return [...found.values()];
}
const SAID = /^Says: /;
const documents = (env) => Promise.all([KEYS.names, KEYS.inbox, KEYS.rules, KEYS.decisions, KEYS.outside].map((key) => readDocForChange(env, key)));

// For the Settings page: how many names were asked about today, and wait.
export async function namesWaiting(env, now = Date.now()) {
  if (!env.LABYRINTH_CLAUDE_KEY || !env.LABYRINTH_KV || !canQuery(env)) return { today: 0, waiting: 0 };
  const [stored, , rulesDoc, decisions, switches] = await documents(env);
  const doc = normalizeNames(stored, now);
  const own = normalizeRules(rulesDoc);
  const off = own.paused.learning || !switchesOf(switches).names;
  return { today: doc.today, waiting: off ? 0 : (await newNames(env, doc, withDecisions(own, decisions), now)).length };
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
  if (doc.today >= NAME_LIMITS.perDay || doc.usdToday >= NAME_LIMITS.usdPerDay) return { note: "enough for today", error: "That is enough for Claude today. The other names wait until tomorrow." };

  const waiting = await newNames(env, doc, withDecisions(own, decisions), now);
  const asked = waiting.slice(0, Math.min(NAME_LIMITS.perRun, NAME_LIMITS.perDay - doc.today));
  if (!asked.length) return { note: "no new names", asked: 0, left: 0 };

  const { research, DEFAULT_MODEL, DEFAULT_BUDGET_USD, RUN_RESERVE_USD } = await import("./research.js");
  const budget = Number(env.LABYRINTH_CLAUDE_BUDGET_USD) > 0 ? Number(env.LABYRINTH_CLAUDE_BUDGET_USD) : DEFAULT_BUDGET_USD;
  const other = normalizeInbox(inboxDoc).research;
  if (doc.spentUsd + (other.month === doc.month ? other.spentUsd : 0) + RUN_RESERVE_USD > budget) return { note: "monthly budget reached, skipped", error: `This month's budget of $${budget} is used up.` };

  const sigs = asked.map((a) => a.sig).filter(Boolean);
  if (sigs.length) {
    const paths = await sql(env, `SELECT blob12 AS sig, blob1 AS path, sum(_sample_interval) AS n ${seenBy(env)} AND blob12 IN (${sigs.map((s) => `'${s}'`).join(", ")}) GROUP BY sig, path ORDER BY n DESC LIMIT 60`).catch(() => []);
    for (const a of asked) a.paths = paths.filter((p) => p.sig === a.sig).slice(0, 4).map((p) => p.path);
  }

  // Written down before the call: whatever happens next, nobody pays twice.
  doc.today += asked.length;
  for (const a of asked) doc.names[a.key] = { at: now, state: "asking", tries: count((doc.names[a.key] || {}).tries) + 1, label: "", what: "", url: "" };
  await writeDoc(env, KEYS.names, doc);
  let result;
  try {
    result = await (ask || research)(env.LABYRINTH_CLAUDE_KEY, String(env.LABYRINTH_CLAUDE_MODEL || DEFAULT_MODEL), asked);
  } catch (err) {
    result = { status: "failed", note: text(err && err.message, 200), usd: 0 };
  }
  doc.usdToday = money(doc.usdToday + (Number(result.usd) || 0));
  doc.spentUsd = money(doc.spentUsd + (Number(result.usd) || 0));
  if (result.status === "blocked") doc.held = text(result.note, 200) || "blocked";
  const clear = [];
  for (const a of asked) {
    const entry = doc.names[a.key];
    const found = result.findings && result.findings[a.id];
    if (result.status === "failed" || result.status === "blocked") entry.state = "failed";
    else entry.state = "unsure";
    if (!found) continue;
    const url = https(found.repo) || https((found.sources || [])[0]);
    // A name that passes for a crawler that can be checked is not given out.
    const sure = found.confidence === "high" && !result.suspect && found.label && url && !knownBot(found.label);
    Object.assign(entry, sure ? { state: "clear", label: found.label, what: text(found.evidence, 400), url } : { state: "unsure" });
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
  for (const r of rows) {
    const named = nameIn(r.ua);
    if (!named || knownBot(r.ua) || declared(r.ua)) continue;
    const family = clientFor(null, r.ua, rules, r.sig, r.stack);
    if (!VAGUE.has(family) || family === "Generic script") continue;
    if (!found.has(named.key)) found.set(named.key, { ...named, networks: new Set() });
    found.get(named.key).networks.add(networkOf(String(r.ip)));
  }
  let left = Math.min(NAME_LIMITS.saysPerRun, NAME_LIMITS.says - next.labels.filter((l) => SAID.test(l.name)).length);
  let given = 0;
  for (const { word, match, networks } of found.values()) {
    const id = saysId(match);
    const name = cleanName(`Says: ${word}`);
    if (left <= 0) break;
    if (networks.size < NAME_LIMITS.networks || !name || own.dismissed.includes(id) || next.labels.some((l) => l.id === id)) continue;
    next.labels.unshift({ id, name, ua: match, at: now, why: `Bots on ${networks.size} networks call themselves "${word}".` });
    left--;
    given++;
  }
  if (given) await writeDoc(env, KEYS.decisions, normalizeDecisions(next));
  return `${given} names several networks use`;
}

export const noteNames = async (env, options) => (await lookUpNames(env, options)).note;
