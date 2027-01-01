// @ts-check
// The other Cloudflare accounts that send their records here, kept in the dashboard's
// database: what each is called, which sites are its own, how much it may send in a day,
// and the public half of its key. Read anew for every call, so an account that was
// withdrawn is out at once.
//
// None of them is trusted. Whoever takes one over can send made-up records, so all of it
// is checked again here, and nothing it sends changes anything outside that account
// (withoutIgnored() in store.js): not what other sites learn, not the block list or the feed,
// and not a report.
import { isDashboardRole, onDashboardHost, dashboardBase, KEYS, isTogether, normalizeMine, ofAccount, readDoc, readDocForChange } from "./store.js";
import { esc } from "./shell.js";
import { DOORS, HEADER, KINDS, LEARNED, LINK, PUBLIC, belongsTo, isRecent, isSigned, readHeader, takeRecord, timesOf, visitsOf } from "./link.js";
import { sealOf } from "./check.js";
import { cleanHost, normalizeSites } from "./sites-list.js";

// daily: records of one account in a day, and `all` those of all of them together.
// calls: how often one may call in a day right after a visit, and all of them together.
// rounds: the same for the round of every minute, as each call writes a row here.
// Each call is a request and a written row, and the free plan has 100,000 of both.
export const ACCOUNTS = { most: 8, ever: 200, sites: 20, name: 40, daily: 15000, all: 40000, calls: 10000, allCalls: 20000, atOnce: 60, rounds: 2500, allRounds: 20000 };
const TABLE =
  "CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, open TEXT NOT NULL UNIQUE, gone INTEGER NOT NULL, sites TEXT NOT NULL, daily INTEGER NOT NULL, added INTEGER NOT NULL, heard INTEGER NOT NULL, turn INTEGER NOT NULL, version TEXT NOT NULL, day TEXT NOT NULL, taken INTEGER NOT NULL, dropped INTEGER NOT NULL, probes INTEGER NOT NULL, misses INTEGER NOT NULL, calls INTEGER NOT NULL, rounds INTEGER NOT NULL, asked INTEGER NOT NULL, recent TEXT NOT NULL) STRICT";
const isNew = (err) => /no such table/i.test(String(err && err.message));
async function run(env, text, ...values) {
  const go = () => env.LABYRINTH_DB.prepare(text).bind(...values).run();
  try {
    return await go();
  } catch (err) {
    if (!isNew(err)) throw err;
    await env.LABYRINTH_DB.prepare(TABLE).run();
    return go();
  }
}
const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const listOf = (text) => {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((host) => cleanHost(host) === host).slice(0, ACCOUNTS.sites) : [];
  } catch {
    return [];
  }
};
const NUMBERS = ["id", "gone", "daily", "added", "heard", "turn", "taken", "dropped", "probes", "misses", "calls", "rounds", "asked"];
/** @type {(r: any) => any} */
const readRow = (r) => ({ name: String(r.name), open: String(r.open), version: String(r.version), day: String(r.day), sites: listOf(r.sites), ...Object.fromEntries(NUMBERS.map((k) => [k, Number(r[k]) || 0])) });

// All there ever were, with what each sent today. Throws when they cannot be read.
export async function readAccounts(env, now = Date.now()) {
  if (!env.LABYRINTH_DB) return [];
  try {
    const { results } = await env.LABYRINTH_DB.prepare("SELECT * FROM accounts ORDER BY id").all();
    return (results || []).map(readRow).map((a) => (a.day === dayOf(now) ? a : { ...a, taken: 0, dropped: 0, calls: 0, rounds: 0 }));
  } catch (err) {
    // Nothing was ever connected.
    if (isNew(err)) return [];
    throw err;
  }
}

// The settings with word of whether there are records of other accounts, for every
// question about records (withoutIgnored in store.js). When that cannot be read, they
// are left out all the same.
export async function withAccounts(env) {
  const all = await readAccounts(env).catch(() => null);
  return all && !all.length ? env : { ...env, LABYRINTH_ACCOUNT: "home", LABYRINTH_ACCOUNTS: all || [], LABYRINTH_ACCOUNTS_UNREAD: !all };
}

// For the experiments and the ways through the maze. A made-up company in another account
// can only be looked at with the records of that account. That is done where every company
// is in the same one, so that no account ever has a say about the company of another. What
// was learned until then stays when a company is added somewhere else: it is only which
// of our own versions did better.
export async function forMaze(env) {
  if (!env.LABYRINTH_ACCOUNT) return env;
  // Tried once more, and the job fails if it can't be known: it would count the wrong records.
  const known = env.LABYRINTH_ACCOUNTS_UNREAD ? await readAccounts(env) : env.LABYRINTH_ACCOUNTS;
  const companies = normalizeSites(await readDoc(env, KEYS.sites)).sites.filter((s) => s.daedalus).map((s) => s.host);
  const homes = new Set(companies.map((host) => (known.find((a) => !a.gone && a.sites.includes(host)) || { id: 0 }).id));
  const [one] = homes;
  return homes.size === 1 && one ? ofAccount(env, one) : env;
}

// The pages that show records can show all of them or those of one account. What was
// chosen last holds for all these pages, in a cookie.
export const SHOWN = ["home", "live", "liveNew", "liveRoom", "bot", "export", "gangs", "known", "wanted", "history", "payloads"];
export const CHOICE = "labyrinth_account";
export function chosenAccount(env, asked) {
  if (!env.LABYRINTH_ACCOUNT) return "";
  // Which there are can't be read just now, so the choice stays what it was, or this one.
  if (env.LABYRINTH_ACCOUNTS_UNREAD) return /^\d{1,3}$/.test(asked) ? asked : "home";
  return asked === "home" || (env.LABYRINTH_ACCOUNTS || []).some((a) => String(a.id) === asked) ? asked : "all";
}
// two: a page that only has all of them together, or this one (all-accounts.js).
export function accountNav(env, address, two = false) {
  const all = env.LABYRINTH_ACCOUNTS || [];
  if (!env.LABYRINTH_ACCOUNT || !all.length) return "";
  if (two && !all.some((a) => !a.gone)) return "";
  const now = two ? (isTogether(env) ? "all" : "home") : String(env.LABYRINTH_ACCOUNT);
  const one = (value, label) => `<a href="${esc(address)}?account=${value}"${now === value ? ` aria-current="true"` : ""}>${esc(label)}</a>`;
  return `<div class="filters"><nav class="seg" aria-label="Account">${one("all", "All accounts")}${one("home", "This account")}${two ? "" : all.map((a) => one(String(a.id), a.name)).join("")}</nav></div>`;
}

// ---- what the owner does ---------------------------------------------------------

const cleanName = (value) => String(value || "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").trim().slice(0, ACCOUNTS.name);
function sitesFrom(value) {
  const given = String(value || "").split(/[\s,]+/).filter(Boolean);
  const list = [...new Set(given.map((host) => cleanHost(host).replace(/^www\.(?=[^.]+\.)/, "")))];
  if (list.includes("")) return String(given.find((host) => !cleanHost(host))).slice(0, 60);
  return !list.length || list.length > ACCOUNTS.sites ? null : list;
}
function dailyFrom(value) {
  const n = Number(String(value || "").replace(/[ ,.]/g, ""));
  return Number.isInteger(n) && n >= 100 && n <= ACCOUNTS.daily ? n : 0;
}

// A sentence about what is wrong, or "" when it is done.
export async function changeAccount(env, act, form, now = Date.now()) {
  if (!env.LABYRINTH_DB) return "This needs a database: no LABYRINTH_DB is bound.";
  const all = await readAccounts(env, now);
  const id = Number(form.get("id"));
  const its = all.find((a) => a.id === id);
  if (act !== "connect" && !its) return "There is no such account.";
  const others = all.filter((a) => !a.gone && a !== its);
  const seconds = Math.floor(now / 1000);
  // Its bots on the Live page go too (room.js). Without an answer they go by themselves later.
  const forget = async () => (await import("./beside.js")).askRoom(env, "forget", { account: id });
  if (act === "withdraw") {
    await run(env, "UPDATE accounts SET gone = ? WHERE id = ?", seconds, id);
    await (await import("./all-accounts.js")).dropCopies(env);
    await forget();
    return "";
  }
  // Where its vault is read (account-payloads.js).
  if (act === "window") return its.gone ? "There is no such account." : (await import("./account-payloads.js")).setAddress(env, its, form.get("window"), all);
  const open = String(form.get("open") || "").trim().toLowerCase();
  if (act !== "accountsave") {
    if (!PUBLIC.test(open)) return "That is not a public key. It has 64 characters, and the tool shows it first.";
    // One that was withdrawn stays out for good.
    if (all.some((a) => a.open === open)) return "That key was used here before. Make a new one.";
    if (others.length >= ACCOUNTS.most) return `There are already ${ACCOUNTS.most} accounts. Withdraw one first.`;
  }
  const sites = act === "newkey" ? its.sites : sitesFrom(form.get("sites"));
  if (!sites) return `Fill in its sites, like example.com, ${ACCOUNTS.sites} at most.`;
  if (typeof sites === "string") return `${sites} is not the name of a site.`;
  // Nor may one be under the other: an account speaks for the names under its sites too.
  const taken = sites.find((site) => others.some((a) => belongsTo(site, a.sites) || a.sites.some((theirs) => belongsTo(theirs, [site]))));
  if (taken) return `${taken} already belongs to another account here.`;
  if (act === "newkey") {
    // One that was withdrawn has not called yet, as far as anybody is told.
    await run(env, "UPDATE accounts SET open = ?, heard = CASE WHEN gone > 0 THEN 0 ELSE heard END, gone = 0, turn = 0 WHERE id = ?", open, id);
    await forget();
    return "";
  }
  const name = cleanName(form.get("name"));
  const daily = dailyFrom(form.get("daily"));
  if (!name) return "Give the account a name.";
  if (!daily) return `The limit has to be a number between 100 and ${ACCOUNTS.daily}.`;
  if (act === "accountsave") {
    await run(env, "UPDATE accounts SET name = ?, sites = ?, daily = ? WHERE id = ?", name, JSON.stringify(sites), daily, id);
    if (its.sites.some((site) => !sites.includes(site))) await forget();
    return "";
  }
  if (act !== "connect") return "There is no such setting.";
  // A number is never given twice: the records of an account that left keep theirs.
  const next = all.reduce((most, a) => Math.max(most, a.id), 0) + 1;
  if (next > ACCOUNTS.ever) return "No more accounts can be connected here.";
  await run(env, "INSERT INTO accounts (id, name, open, gone, sites, daily, added, heard, turn, version, day, taken, dropped, probes, misses, calls, rounds, asked, recent) VALUES (?, ?, ?, 0, ?, ?, ?, 0, 0, '', '', 0, 0, 0, 0, 0, 0, 0, '[]')", next, name, open, JSON.stringify(sites), daily, seconds);
  return "";
}

// ---- the two doors ---------------------------------------------------------------

const answer = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });

// Null when nobody is at a door, and the address is then one like any other.
export async function atDoor(request, env, url, now = Date.now()) {
  if (!isDashboardRole(env) || !env.LABYRINTH_DB || request.method !== "POST" || !onDashboardHost(env, url.hostname)) return null;
  const door = DOORS.find((name) => url.pathname === `${dashboardBase(env)}/node/${name}`);
  const head = door && readHeader(request.headers.get(HEADER));
  if (!head) return null;
  let row = null;
  try {
    row = await env.LABYRINTH_DB.prepare("SELECT * FROM accounts WHERE open = ? AND gone = 0").bind(head.open).first();
  } catch (err) {
    // Where nothing was ever connected there is no door.
    if (isNew(err)) return null;
    return answer(503, { error: "later" });
  }
  if (!isRecent(head.at, now)) return answer(403, { error: "clock" });
  const size = request.headers.get("content-length") || "";
  if (!/^\d{1,7}$/.test(size) || Number(size) > LINK.bytes) return answer(413, { error: "size" });
  if (!row) return answer(403, { error: "withdrawn" });
  const account = readRow(row);
  if (door === "now" ? Math.abs(now - head.turn) > SECONDS * 1000 : head.turn <= account.turn) return answer(403, { error: "again" });
  if (door === "push" && account.day === dayOf(now) && account.rounds >= ACCOUNTS.rounds) return answer(429, { error: "often" });
  const began = Date.now();
  const body = await request.text();
  // A body may take its time, over midnight as well, and all that follows goes by the clock.
  now += Date.now() - began;
  if (!isRecent(head.at, now) || (door === "now" && Math.abs(now - head.turn) > SECONDS * 1000)) return answer(403, { error: "clock" });
  if (body.length > LINK.bytes) return answer(413, { error: "size" });
  if (!(await isSigned({ door, ...head, body }))) return answer(403, { error: "signature" });
  let asked = null;
  try {
    asked = JSON.parse(body);
  } catch {}
  if (!asked || typeof asked !== "object") return answer(400, { error: "form" });
  try {
    if (door === "now") return await atOnce(env, account, asked, head.turn, now);
    if (door === "learned") return await learned(env, account, asked, head.turn, now);
    return door === "push" ? await push(env, account, asked, head.turn, now) : await config(env, account, asked, head.turn, now);
  } catch (err) {
    console.log("labyrinth", `account ${account.id}, ${door}:`, String(err && err.message));
    return answer(503, { error: "later" });
  }
}

// What a column that counts for a day holds so far on the day `day`.
const TODAY = (column, day) => `(CASE WHEN day = ${day} THEN ${column} ELSE 0 END)`;
// A call right after a visit may come from many places at once, so the numbers need not
// rise. Each is good for this many seconds, and those used are remembered for as long.
const SECONDS = 15;

// { rows, starts }: visits that ended just now, and those that began and are still going on.
// The starts are only for the room behind the Live page (room.js) and are not saved.
// The number, the limits and the counting are one statement, so calls at the same moment
// can't get past any of them together. One that is refused loses nothing: the round of
// every minute brings its records.
async function atOnce(env, account, { rows, starts = [] }, turn, now) {
  if (!Array.isArray(rows) || !Array.isArray(starts) || !(rows.length + starts.length) || rows.length + starts.length > LINK.rows) return answer(400, { error: "form" });
  if (!env.LABYRINTH_AE) return answer(503, { error: "later" });
  const good = rows.map((row) => takeRecord("probes", row, { account: account.id, sites: account.sites, now })).filter(Boolean);
  const { meta } = await run(
    env,
    `UPDATE accounts SET recent = (SELECT json_group_array(value) FROM (SELECT value FROM json_each(accounts.recent) WHERE value > ?1 UNION ALL SELECT ?2)), heard = ?3, ` +
      `taken = ${TODAY("taken", "?4")} + ?5, dropped = ${TODAY("dropped", "?4")} + ?6, calls = ${TODAY("calls", "?4")} + 1, rounds = ${TODAY("rounds", "?4")}, day = ?4 ` +
      `WHERE id = ?7 AND open = ?8 AND gone = 0 AND day <= ?4 AND ${TODAY("taken", "?4")} + ?5 <= daily AND ${TODAY("calls", "?4")} < ?9 ` +
      `AND (SELECT count(*) FROM json_each(accounts.recent) WHERE value > ?1) < ?10 AND NOT EXISTS (SELECT 1 FROM json_each(accounts.recent) WHERE value = ?2) ` +
      `AND (SELECT sum(${TODAY("taken", "?4")}) FROM accounts) + ?5 <= ?11 AND (SELECT sum(${TODAY("calls", "?4")}) FROM accounts) < ?12`,
    now - 2 * SECONDS * 1000, turn, Math.floor(now / 1000), dayOf(now), good.length, rows.length - good.length, account.id, account.open, ACCOUNTS.calls, ACCOUNTS.atOnce, ACCOUNTS.all, ACCOUNTS.allCalls
  );
  if (!meta || meta.changes !== 1) {
    // The other side asks again when it did not hear the answer (soon.js).
    const { results } = await run(env, "SELECT 1 FROM accounts, json_each(accounts.recent) AS used WHERE accounts.id = ?1 AND used.value = ?2 LIMIT 1", account.id, turn);
    return results && results.length ? answer(409, { error: "again" }) : answer(429, { error: "often" });
  }
  for (const record of good) env.LABYRINTH_AE.writeDataPoint(record);
  return answer(200, { taken: good.length, watching: (await onLive(env, account, rows, starts, now)) === true });
}

// Hands them on to the room, with the same checks as a record that is saved, and says
// whether anybody watches there. The number of a visit counts only within its account.
async function onLive(env, account, rows, starts, now) {
  const { hasRoom, isNumber, tellRoom, visitOf } = await import("./beside.js");
  if (!hasRoom(env)) return null;
  const take = (list) => list.filter((row) => row && isNumber(row.v)).map((row) => ({ row, point: takeRecord("probes", row, { account: account.id, sites: account.sites, now }) })).filter((one) => one.point);
  const enter = take(starts).filter(({ row }) => Number.isInteger(row.u) && row.u > now).map(({ row, point }) => visitOf(point, { number: row.v, from: row.t * 1000, until: row.u }));
  const leave = take(rows).map(({ row, point }) => visitOf(point, { number: row.v, from: row.t * 1000 - point.doubles[1] }));
  return tellRoom(env, { enter, leave }, 1500);
}

// { kind, from, to, rows }: everything the account saved from one second up to another.
// The place it has got to is kept here and moves on before anything is saved, in one
// step. So one that breaks off in the middle costs its records but never doubles them.
async function push(env, account, { kind, from, to, rows }, turn, now) {
  if ((kind === "payloads" || kind === "opened") && Array.isArray(rows) && rows.length) return pushOther(env, account, kind, rows, turn, now);
  if (typeof kind !== "string" || !Object.hasOwn(KINDS, kind) || !Array.isArray(rows) || rows.length > LINK.rows) return answer(400, { error: "form" });
  const seconds = Math.floor(now / 1000);
  if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from || to > seconds) return answer(400, { error: "form" });
  const store = kind === "probes" ? env.LABYRINTH_AE : env.LABYRINTH_MISS_AE;
  if (!store) return answer(503, { error: "later" });
  const good = [], counts = [];
  for (const row of rows) {
    const record = row && row.t >= from && row.t < to ? takeRecord(kind, row, { account: account.id, sites: account.sites, now }) : null;
    if (record) good.push(record), counts.push(visitsOf(row));
  }
  const today = dayOf(now);
  const all = await readAccounts(env, now);
  const { taken } = all.find((a) => a.id === account.id) || { taken: 0 };
  const together = all.reduce((sum, a) => sum + a.taken, 0);
  const room = Math.max(0, Math.min(good.length, account.daily - taken, ACCOUNTS.all - together));
  // One that stands for many visits is saved as often. Only the first half of a day's limits is
  // for that, so that one loud address never takes the place of all the others.
  const extra = Math.floor(Math.min(account.daily / 2 - taken, ACCOUNTS.all / 2 - together)) - room;
  const times = timesOf(counts.slice(0, room), Math.min(LINK.visits, room + Math.max(0, extra)));
  const visits = times.reduce((sum, n) => sum + n, 0);
  const column = kind === "probes" ? "probes" : "misses";
  const { meta } = await run(
    env,
    `UPDATE accounts SET ${column} = ?1, heard = ?2, turn = ?3, day = ?4, taken = ${TODAY("taken", "?4")} + ?5, dropped = ${TODAY("dropped", "?4")} + ?6, calls = ${TODAY("calls", "?4")}, rounds = ${TODAY("rounds", "?4")} + 1 WHERE id = ?7 AND ${column} = ?8 AND turn < ?3 AND open = ?9 AND gone = 0 AND day <= ?4 ` +
      `AND (?5 = 0 OR (${TODAY("taken", "?4")} + ?5 <= daily AND (SELECT sum(${TODAY("taken", "?4")}) FROM accounts) + ?5 <= ?10)) ` +
      `AND ${TODAY("rounds", "?4")} < ?11 AND (SELECT sum(${TODAY("rounds", "?4")}) FROM accounts) < ?12`,
    to, seconds, turn, today, visits, rows.length - room, account.id, from, account.open, ACCOUNTS.all, ACCOUNTS.rounds, ACCOUNTS.allRounds
  );
  if (!meta || meta.changes !== 1) return account[column] === from ? answer(429, { error: "often" }) : answer(409, { error: "place", at: account[column] });
  times.forEach((n, at) => {
    for (let i = 0; i < n; i++) store.writeDataPoint(good[at]);
  });
  return answer(200, { at: to, taken: visits });
}

// What bots sent there, cleaned, and what its vault says (account-payloads.js). Both count
// among its records, and a call that is refused loses nothing.
async function pushOther(env, account, kind, rows, turn, now) {
  const count = async (good, bad) => {
    const { meta } = await run(
      env,
      `UPDATE accounts SET heard = ?1, turn = ?2, day = ?3, taken = ${TODAY("taken", "?3")} + ?4, dropped = ${TODAY("dropped", "?3")} + ?5, calls = ${TODAY("calls", "?3")}, rounds = ${TODAY("rounds", "?3")} + 1 WHERE id = ?6 AND turn < ?2 AND open = ?7 AND gone = 0 AND day <= ?3 ` +
        `AND ${TODAY("taken", "?3")} + ?4 <= daily AND (SELECT sum(${TODAY("taken", "?3")}) FROM accounts) + ?4 <= ?8 AND ${TODAY("rounds", "?3")} < ?9 AND (SELECT sum(${TODAY("rounds", "?3")}) FROM accounts) < ?10`,
      Math.floor(now / 1000), turn, dayOf(now), good, bad, account.id, account.open, ACCOUNTS.all, ACCOUNTS.rounds, ACCOUNTS.allRounds
    );
    return Boolean(meta && meta.changes === 1);
  };
  const { takeCopies, takeLines } = await import("./account-payloads.js");
  const { status, said, strange = 0 } = kind === "payloads" ? await takeCopies(env, account, rows, now, count) : await takeLines(env, account, rows, now, count);
  if (strange) await import("./account-alerts.js").then(({ tellOpened }) => tellOpened(env, account, now)).catch((err) => console.log("labyrinth", `account ${account.id}, a message:`, String(err && err.message)));
  return answer(status, said);
}

// What the other account needs to know, and nothing about anybody else (handed.js). Once a
// minute at most, as each answer reads several documents out of the day's allowance.
async function config(env, account, { version, learned: said }, turn, now) {
  const seconds = Math.floor(now / 1000);
  const { meta } = await run(env, "UPDATE accounts SET heard = ?1, asked = ?1, turn = ?2, version = ?3 WHERE id = ?4 AND turn < ?2 AND asked <= ?1 - 60 AND open = ?5 AND gone = 0", seconds, turn, /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(String(version)) ? String(version) : "", account.id, account.open);
  if (!meta || meta.changes !== 1) return answer(403, { error: "again" });
  if (said) await import("./learned.js").then(({ noteLearned }) => noteLearned(env, account.id, said, now)).catch((err) => console.log("labyrinth", `account ${account.id}, what it learned:`, String(err && err.message)));
  const [{ withFresh }, { cutFor }] = await Promise.all([import("./fresh.js"), import("./handed.js")]);
  const from = withFresh(env);
  // A list that can't be read must not look like an empty one: the other account would
  // switch its companies off.
  const doc = await readDocForChange(from, KEYS.sites);
  if (doc && doc.v !== 1) throw new Error("the list of sites is damaged");
  const { sites } = normalizeSites(doc);
  return answer(200, { probes: account.probes, misses: account.misses, docs: await cutFor(from, account.sites.filter((host) => sites.some((s) => s.host === host))) });
}

// { what }: what was learned here on its sites before they moved, a few times a day at most.
async function learned(env, account, { what }, turn, now) {
  const { HANDED, learnedFor, mayAsk } = await import("./learned.js");
  if (!LEARNED.includes(what)) return answer(400, { error: "form" });
  // First of all, as a call too many must not even cost a row.
  if (!(await mayAsk(env, account.id, now))) return answer(429, { error: "often", most: HANDED.perDay });
  const { meta } = await run(env, "UPDATE accounts SET heard = ?1, turn = ?2 WHERE id = ?3 AND turn < ?2 AND open = ?4 AND gone = 0", Math.floor(now / 1000), turn, account.id, account.open);
  if (!meta || meta.changes !== 1) return answer(403, { error: "again" });
  const from = (await import("./fresh.js")).withFresh(env);
  // Whose addresses are left out, and which sites are here. Where that can't be read there
  // is no answer, or it might hold the owner's own address or what came to another site.
  const [mine, doc] = await Promise.all([KEYS.mine, KEYS.sites].map((key) => readDocForChange(from, key)));
  if (doc && doc.v !== 1) throw new Error("the list of sites is damaged");
  from.LABYRINTH_MINE = normalizeMine(mine);
  const stay = normalizeSites(doc).sites.map((s) => s.host).filter((host) => !account.sites.includes(host));
  return answer(200, await learnedFor(await withAccounts(from), account.sites, what, now, stay));
}

// The account that traps for a site, or null when this one does.
export const accountOf = (env, host) => ((env && env.LABYRINTH_ACCOUNTS) || []).find((a) => !a.gone && a.sites.includes(host)) || null;
// What proves that a domain leads to our Worker (check.js), while a company is made on it.
// The Worker of another account does not have the secret of this one, but both know the
// public half of its key, which is shown nowhere.
export const doorSecret = (env, host) => {
  const a = accountOf(env, host);
  return a ? sealOf(a.open) : env.LABYRINTH_COOKIE_SECRET;
};
