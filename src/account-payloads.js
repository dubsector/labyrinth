// @ts-check
// What bots sent to the sites of another Cloudflare account (accounts.js), as far as the
// dashboard knows it. That account has a vault of its own, and what was really sent stays
// there. Its Labyrinth sends on the cleaned copies (copy.js) and nothing else, and its owner
// reads one in the window of that vault, with a ticket from here.
//
// None of it is trusted. A copy is cleaned again, as text of a stranger's, and whether a site
// is all made up is for this dashboard to say. The other account can't delete anything here:
// its copies go when they are old, and before those of this account when room is short. They
// are on the Payloads page only: no alert, no lookup and not Claude gets to see them.
//
// The address of the window is typed in by the owner. It never comes from the other account:
// whoever took that over could otherwise send the owner to a window that only looks like it.
import { cleanCopy } from "./copy.js";
import { COPIES, putCopy } from "./copies.js";
import { belongsTo } from "./link.js";
import { normalizeSites } from "./sites-list.js";
import { KEYS, readDoc } from "./store.js";
import { signTicket } from "./tickets.js";

// rows, record: in one push, and how long one of them may be. perDay, allPerDay: of one
// account and of all of them together. They count among the account's records too.
// missed, allMissed: the same for what no trap caught. It is counted by itself, so that a
// flood of it never takes the place of what the traps catch.
// lines: of what its vault says, in one push and kept of each.
export const THEIRS = { rows: 20, record: 12000, perDay: 2000, allPerDay: 4000, missed: 1000, allMissed: 2000, days: 90, lines: 20, kept: 200, shown: 5 };
const DAY = 86400;
const TABLES = [
  "CREATE TABLE IF NOT EXISTS account_vaults (account INTEGER PRIMARY KEY, address TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', copies INTEGER NOT NULL DEFAULT 0) STRICT",
  "CREATE TABLE IF NOT EXISTS account_missed (account INTEGER PRIMARY KEY, day TEXT NOT NULL, copies INTEGER NOT NULL) STRICT",
  "CREATE TABLE IF NOT EXISTS account_tickets (n TEXT PRIMARY KEY, account INTEGER NOT NULL, at INTEGER NOT NULL, who TEXT NOT NULL, id INTEGER NOT NULL) STRICT, WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS account_opened (account INTEGER NOT NULL, at INTEGER NOT NULL, what TEXT NOT NULL, id INTEGER NOT NULL, ticket TEXT NOT NULL, known INTEGER NOT NULL, PRIMARY KEY (account, at, what, id, ticket)) STRICT, WITHOUT ROWID",
];
const made = new WeakSet();
async function tablesOf(env) {
  const db = env.LABYRINTH_DB;
  if (!made.has(db)) {
    await db.batch([...COPIES, ...TABLES].map((text) => db.prepare(text)));
    made.add(db);
  }
  return db;
}
const isNumber = (n) => Number.isSafeInteger(n) && n > 0 && n <= 2 ** 48;

// ---- what comes in -----------------------------------------------------------------

// The row as it is kept here, or null for one that is dropped. companies: the sites that are
// all made up, as this dashboard has them.
export function takeCopy(row, { sites, companies, now }) {
  if (!row || typeof row !== "object" || !row.copy || typeof row.copy !== "object" || Array.isArray(row.copy)) return null;
  const seconds = Math.floor(now / 1000);
  const { id, skeleton, first, last } = row;
  if (!isNumber(id) || !isNumber(skeleton) || !Number.isInteger(first) || !Number.isInteger(last)) return null;
  if (first > last || last > seconds || last < seconds - THEIRS.days * DAY) return null;
  if (JSON.stringify(row).length > THEIRS.record) return null;
  const host = typeof row.copy.host === "string" ? row.copy.host : "";
  if (!belongsTo(host, sites)) return null;
  const { user, ask, before, ...rest } = row.copy;
  const copy = cleanCopy({ ...rest, id, skeleton, made: belongsTo(host, companies) ? 1 : 0 });
  // One that is in no vault can't be read, but that it came is worth knowing.
  return { copy, first: Math.max(first, seconds - THEIRS.days * DAY), last, endless: row.endless === 1 || row.endless === 2 ? row.endless : 0 };
}

// What an account may still send today, of its own and of all of them together: { caught, missed }.
async function roomFor(db, account, today) {
  const [caught, missed] = await db.batch(["account_vaults", "account_missed"].map((table) => db.prepare(`SELECT account, copies FROM ${table} WHERE day = ?`).bind(today)));
  return { caught: left(caught, account, THEIRS.perDay, THEIRS.allPerDay), missed: left(missed, account, THEIRS.missed, THEIRS.allMissed) };
}
function left({ results = [] }, account, perDay, allPerDay) {
  const sum = results.reduce((n, r) => n + Number(r.copies), 0);
  return Math.min(perDay - Number((results.find((r) => Number(r.account) === account.id) || { copies: 0 }).copies), allPerDay - sum);
}

// { kind: "payloads", rows }. count: counts the call and its rows among the account's own,
// in one step, and says whether it may (accounts.js). One that may not loses nothing: the
// other side sends the same rows again.
export async function takeCopies(env, account, rows, now, count) {
  if (rows.length > THEIRS.rows) return { status: 400, said: { error: "form" } };
  const db = await tablesOf(env);
  const today = new Date(now).toISOString().slice(0, 10);
  const companies = normalizeSites(await readDoc(env, KEYS.sites)).sites.filter((s) => s.daedalus).map((s) => s.host);
  const good = rows.map((row) => takeCopy(row, { sites: account.sites, companies, now })).filter(Boolean);
  const missed = good.filter((one) => one.endless === 2).length;
  const caught = good.length - missed;
  const room = await roomFor(db, account, today);
  if ((caught && caught > room.caught) || (missed && missed > room.missed) || !(await count(good.length, rows.length - good.length))) return { status: 429, said: { error: "often" } };
  await db.batch([
    ...[["account_vaults", caught], ["account_missed", missed]].filter(([, n]) => n).map(([table, n]) =>
      db.prepare(`INSERT INTO ${table} (account, day, copies) VALUES (?1, ?2, ?3) ON CONFLICT (account) DO UPDATE SET copies = CASE WHEN day = excluded.day THEN copies ELSE 0 END + excluded.copies, day = excluded.day`).bind(account.id, today, n)),
    ...good.map(({ copy, first, last, endless }) => putCopy(db, copy, { first, last, endless, account: account.id })),
  ]);
  return { status: 200, said: { taken: good.length } };
}

// What its vault says was done there. It is that account's word, so it is shown as such next
// to the account and not in the change log: that holds the tickets, which were made here.
const WORDS = { came: "let a ticket in", opened: "showed a payload", key: "gave out locked keys", hot: "made a payload readable", wrong: "refused a passkey", added: "took a new passkey", refused: "refused a ticket" };
export const inWords = (what) => WORDS[what] || "";
// { kind: "opened", rows }. Gives strange: how many of them no ticket from here explains.
export async function takeLines(env, account, rows, now, count) {
  if (rows.length > THEIRS.lines) return { status: 400, said: { error: "form" }, strange: 0 };
  const seconds = Math.floor(now / 1000);
  const good = rows.filter((r) => r && typeof r === "object" && Object.hasOwn(WORDS, r.what) && Number.isInteger(r.at) && r.at <= seconds + 300 && r.at > seconds - THEIRS.days * DAY && Number.isSafeInteger(r.id) && r.id >= 0 && /^[\w-]{0,40}$/.test(r.ticket));
  if (!(await count(good.length, rows.length - good.length))) return { status: 429, said: { error: "often" }, strange: 0 };
  const db = await tablesOf(env);
  const list = JSON.stringify(good.map((r) => [r.at, r.what, r.id, r.ticket]));
  const [added] = await db.batch([
    db.prepare(
      "INSERT INTO account_opened (account, at, what, id, ticket, known) SELECT ?1, value ->> 0, value ->> 1, value ->> 2, value ->> 3, EXISTS (SELECT 1 FROM account_tickets t WHERE t.n = value ->> 3 AND t.account = ?1) FROM json_each(?2) WHERE true " +
        "ON CONFLICT DO NOTHING RETURNING known"
    ).bind(account.id, list),
    db.prepare("DELETE FROM account_opened WHERE account = ?1 AND at < (SELECT min(at) FROM (SELECT at FROM account_opened WHERE account = ?1 ORDER BY at DESC LIMIT ?2))").bind(account.id, THEIRS.kept),
  ]);
  return { status: 200, said: { taken: good.length }, strange: (added.results || []).filter((r) => !Number(r.known)).length };
}

// ---- for its owner ----------------------------------------------------------------------

// { account: { address, lines: [{ at, what, id, known }] } } of all accounts.
export async function readVaults(env, { lines = false } = {}) {
  const out = new Map();
  if (!env.LABYRINTH_DB) return out;
  const db = await tablesOf(env);
  const [vaults, said] = await db.batch([
    db.prepare("SELECT account, address FROM account_vaults"),
    db.prepare("SELECT account, at, what, id, known FROM (SELECT *, row_number() OVER (PARTITION BY account ORDER BY at DESC) AS place FROM account_opened) WHERE place <= ? ORDER BY at DESC").bind(lines ? THEIRS.shown : 0),
  ]);
  const of = (id) => out.get(Number(id)) || out.set(Number(id), { address: "", lines: [] }).get(Number(id));
  for (const r of vaults.results || []) of(r.account).address = addressOf(r.address);
  for (const r of said.results || []) of(r.account).lines.push({ at: Number(r.at), what: String(r.what), id: Number(r.id), known: Boolean(Number(r.known)) });
  return out;
}
// "https://vault.example.workers.dev", or "" for what is no such address.
export function addressOf(value) {
  const said = String(value || "").trim().toLowerCase().replace(/\/$/, "");
  const [, host] = /^(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)$/.exec(said) || [];
  return host && host.length <= 200 && !/^[\d.]+$/.test(host) ? `https://${host}` : "";
}
// Where the window of its vault is. Gives a sentence about what is wrong, or "".
export async function setAddress(env, account, value, others) {
  const given = String(value || "").trim();
  const address = addressOf(given);
  if (given && !address) return "That is not the address of a window, like https://labyrinth-vault.example.workers.dev.";
  const host = address.slice(8);
  const near = (site) => site && (host === site || host.endsWith(`.${site}`));
  const own = normalizeSites(await readDoc(env, KEYS.sites)).sites.map((s) => s.host);
  const dashboard = String(env.LABYRINTH_DASHBOARD_HOST || "").toLowerCase();
  if ([...own, ...others.flatMap((a) => a.sites), dashboard].some(near)) return "The window has to be on another domain than the dashboard and all sites.";
  if (address && address === addressOf(env.LABYRINTH_VAULT_URL)) return "That is the vault of this account. The other one has its own.";
  const db = await tablesOf(env);
  const had = address && (await db.prepare("SELECT account FROM account_vaults WHERE address = ?1 AND account <> ?2").bind(address, account.id).first());
  if (had) return "That is already the vault of another account here.";
  await db.prepare("INSERT INTO account_vaults (account, address) VALUES (?1, ?2) ON CONFLICT (account) DO UPDATE SET address = excluded.address").bind(account.id, address).run();
  return "";
}
// What the vault of another account checks tickets with. It is the public half of the key the
// dashboard signs them with, and opens nothing.
export const publicHalf = (env) => {
  const [, x] = /^sign1\.[\w-]{43}\.([\w-]{43})$/.exec(String((env && env.LABYRINTH_VAULT_SIGN) || "").trim()) || [];
  return x ? `check1.${x}` : "";
};

// A ticket for one of its payloads, or { bad } with what is missing. One that its vault can
// show comes with those before it, to go through them one after the other. One that is locked
// for its owner alone comes with the others of the same trick, as in this account.
export async function ticketFor(env, account, id, who, now = Date.now()) {
  const db = await tablesOf(env);
  const row = await db.prepare("SELECT id, last, skeleton, coalesce(json_extract(copy, '$.hot'), 0) = 1 OR coalesce(json_extract(copy, '$.read'), 0) = 1 AS shown FROM payloads WHERE account = ?1 AND id = ?2 AND sealed > 0").bind(account.id, id).first();
  if (!row) return { bad: "That one is not in the vault." };
  const { address = "" } = (await readVaults(env)).get(account.id) || {};
  if (!address || !publicHalf(env)) return { bad: "The dashboard does not know where the vault of that account is. Settings, Accounts has a place for its address." };
  const list = Number(row.shown) === 1;
  const { results = [] } = list
    ? await db.prepare("SELECT id FROM payloads WHERE account = ?1 AND sealed > 0 AND (coalesce(json_extract(copy, '$.hot'), 0) = 1 OR coalesce(json_extract(copy, '$.read'), 0) = 1) AND (last < ?3 OR (last = ?3 AND id < ?2)) ORDER BY last DESC, id DESC LIMIT 49").bind(account.id, id, Number(row.last)).all()
    : await db.prepare("SELECT id FROM payloads WHERE account = ?1 AND sealed > 0 AND skeleton = ?3 AND id <> ?2 ORDER BY last DESC LIMIT 49").bind(account.id, id, Number(row.skeleton)).all();
  const { n, ticket } = await signTicket(env.LABYRINTH_VAULT_SIGN, { ids: [id, ...results.map((r) => Number(r.id))], who, to: address, account: account.id, list }, now);
  const seconds = Math.floor(now / 1000);
  // Written down before it is given away.
  await db.batch([
    db.prepare("INSERT INTO account_tickets (n, account, at, who, id) VALUES (?1, ?2, ?3, ?4, ?5)").bind(n, account.id, seconds, who, id),
    db.prepare("DELETE FROM account_tickets WHERE at < ?").bind(seconds - 400 * DAY),
  ]);
  return { to: address, ticket };
}
