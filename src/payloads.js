// What bots send, as far as the dashboard knows it: a cleaned copy (copy.js) of every
// different request that carried something, and the page that shows them. attacks.js says
// which kind it is and explain.js what it means.
//
// The request itself goes to the vault (vault.js), over a binding that can only put things
// in. Its owner reads on this page what a trap caught: the vault gives the text of one at a
// time (vault-show.js), and it is neither kept here nor made part of a page. One that a real
// person might have sent is opened in the vault, with a ticket from here (vault-link.js). Without a vault, or when it does not answer, only the copy is
// kept. What was sent is never written down open.
//
// The copies are in D1, which every site's Worker writes to itself. How often
// each was sent, when and by whom is not kept with it: every recorded hit
// carries the number of its payload (double20 in record.js).
import { accountNav } from "./accounts.js";
import { KINDS } from "./attacks.js";
import { COPIES, isEndless, putCopy } from "./copies.js";
import { cleanCopy, copyOf, defang } from "./copy.js";
import { carries, wholeOf } from "./cut.js";
import { told, WOULD } from "./explain.js";
import { gather, levelOf, rankOf, sentence, talkOf } from "./plain.js";
import { cisaDates } from "./cisa.js";
import { esc, page, plain, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, missesOf, dashboardPages, KEYS } from "./store.js";
import { card, note, table, cell, numCell, when, fmt, duration, addressCell, REPORT_CSS, REPORT_JS } from "./report.js";
import { gangBy, GANGS_CSS, normalizeGangs, gangName } from "./gangs.js";
import { marksOf, readBadges } from "./badges.js";
import { mayBe, noteChange, saidOf } from "./people.js";
import { placeName } from "./planted.js";
import { switchesOf } from "./outside.js";

const DAY = 86400;
// bytes: the most that all copies may take, half of what a free database holds.
// perDay, perMinute: for attacks, for those of which there is no end, and for what no trap
// caught, where there is no vault to say so.
export const PAYLOADS = { perDay: [2000, 500, 1000], perMinute: [300, 30, 60], days: 90, bytes: 250e6, again: DAY / 4, remember: 2000, shown: 200, variants: 50, senders: 5000, back: 400, wait: 8000 };

// ---- keeping ----------------------------------------------------------------

const fresh = () => ({ seen: new Map(), full: [0, 0, 0], minute: 0, inMinute: [0, 0, 0], tables: false, since: 0, sinceMissed: 0 });
let held = fresh();
export const forgetPayloads = () => void (held = fresh());

// Hands a request to the vault, whole. Gives what add() there answers, or null.
async function toVault(env, request, url, how, seconds) {
  const { framed } = await import("./frame.js");
  const { sent, family = "", attack = false, made = false, bait = false, caught = false, plant = null, all = false, missed = false, stands = false } = how;
  const meta = { v: 1, at: seconds, method: request.method, url: url.href.slice(0, 16000), headers: [...request.headers], family, attack: Boolean(attack), length: sent ? sent.length : 0, made, bait, caught, plant, all, missed, stands };
  const res = await env.LABYRINTH_VAULT.fetch("https://vault/", { method: "POST", body: framed(meta, (sent && sent.bytes) || new Uint8Array(0)), signal: AbortSignal.timeout(PAYLOADS.wait) });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`the vault answered ${res.status}`);
  const got = await res.json();
  return { copy: cleanCopy(got.copy), endless: [0, 1, 2].includes(got.endless) ? got.endless : 1, full: got.full === true, since: num(got.since), sinceMissed: num(got.sinceMissed === undefined ? got.since : got.sinceMissed) };
}
// The copy alone, for where there is no vault.
async function without(request, url, how) {
  const whole = await wholeOf(request, url, how);
  if (!whole) return null;
  const { copy } = await copyOf(whole, { url, method: request.method, headers: request.headers, json: how.sent ? how.sent.json : undefined, ...how, attack: Boolean(how.attack) });
  return { copy, endless: isEndless(copy.kind, whole.typed, how.missed), full: false, since: 0, sinceMissed: 0 };
}

// Keeps what a request carried, if it carried something, and gives its number
// for the hit's own record; 0 for nothing.
//   sent, family, attack     as wholeOf() in cut.js takes them
//   made, bait, caught       whether the host is all made up, the address a trap's own, and
//                            the sender one that was caught before (copy.js)
//   all                      whether the owner wants to read everything of this site
//   missed                   whether no trap caught it
//   stands                   whether it was sent to a page that is there (standing.js)
//   plant                    { place, weeks, value } of a planted password that is in it
export async function keepPayload(env, request, how = {}, now = Date.now()) {
  const url = new URL(request.url);
  if (!carries(request, url, how)) return 0;
  const mine = held;
  const seconds = Math.floor(now / 1000);
  let got;
  let locked = Boolean(env.LABYRINTH_VAULT);
  if (locked) {
    try {
      got = await toVault(env, request, url, how, seconds);
    } catch (err) {
      console.log("labyrinth", "the vault did not take a payload:", err instanceof Error ? err.name : "error");
      locked = false;
    }
  }
  if (!locked) got = await without(request, url, how);
  if (!got || !got.copy.id) return 0;
  const { copy, endless } = got;
  const today = seconds - (seconds % DAY);
  const known = endless === 2 ? -copy.id : copy.id;
  if (seconds - (mine.seen.get(known) || 0) < PAYLOADS.again || mine.full[endless] === today) return copy.id;
  const db = env.LABYRINTH_DB;
  if (!mine.tables) {
    await db.batch(COPIES.map((text) => db.prepare(text)));
    mine.tables = true;
  }
  let { full } = got;
  // Whoever sends a lot of different things is counted and no more, once the day's or the
  // minute's are used up. The vault counts for itself.
  if (!locked) {
    const minute = Math.floor(seconds / 60);
    if (mine.minute !== minute) Object.assign(mine, { minute, inMinute: [0, 0, 0] });
    if (mine.inMinute[endless]++ >= PAYLOADS.perMinute[endless]) return copy.id;
    const { n } = await db.prepare("SELECT count(*) AS n FROM payloads WHERE account = 0 AND endless = ? AND first >= ?").bind(endless, today).first();
    full = n >= PAYLOADS.perDay[endless];
  }
  await putCopy(db, copy, { first: seconds, last: seconds, endless, full, again: PAYLOADS.again }).run();
  if (full && !locked && !(await db.prepare("SELECT 1 AS is_there FROM payloads WHERE account = 0 AND id = ?").bind(copy.id).first())) {
    mine.full[endless] = today;
    return copy.id;
  }
  // What the vault has dropped is dropped here too.
  if (got.since > mine.since || got.sinceMissed > mine.sinceMissed) {
    const drop = (which, since) => db.prepare(`DELETE FROM payloads WHERE endless IN (${which}) AND last < ? AND account = 0 AND sealed > 0`).bind(since);
    await db.batch([drop("0, 1", got.since), drop("2", got.sinceMissed)]);
    Object.assign(mine, { since: got.since, sinceMissed: got.sinceMissed });
  }
  if (mine.seen.size >= PAYLOADS.remember) mine.seen.clear();
  mine.seen.set(known, seconds);
  return copy.id;
}

// Once a day, those nobody has sent for a while, and the oldest of the rest once all
// of them take too much room (hourly run in index.js). What no trap caught goes first then,
// as in the vault.
export async function dropOldPayloads(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_DB) return "no database";
  if (new Date(now).getUTCHours() !== 3) return "not now";
  const db = env.LABYRINTH_DB;
  const drop = (query, value) => db.prepare(query).bind(value).run().then((done) => done.meta.changes);
  const before = Math.floor(now / 1000) - PAYLOADS.days * DAY;
  // Those from before there was a vault (moved.js), for as long as they are here.
  await drop("DELETE FROM requests WHERE last < ?", before).catch(() => 0);
  try {
    // When there is no room for all, those of other accounts go before this one's, and of both
    // what no trap caught goes first.
    const old = await drop("DELETE FROM payloads WHERE last < ?", before);
    const over = await drop("DELETE FROM payloads WHERE (account, id) IN (SELECT account, id FROM (SELECT account, id, sum(length(copy) + 150) OVER (ORDER BY endless = 2, account > 0, last DESC, id) AS so_far FROM payloads) WHERE so_far > ?)", PAYLOADS.bytes);
    return `${old + over} old ones dropped`;
  } catch {
    return "nothing kept yet";
  }
}

// ---- reading ----------------------------------------------------------------

const num = (v) => Number(v) || 0;
// A copy as the page needs it. It is read as carefully as if a stranger had written it.
function readRow(row) {
  let kept;
  try {
    kept = JSON.parse(row.copy);
  } catch {
    return null;
  }
  const c = cleanCopy({ ...kept, id: row.id, skeleton: row.skeleton, kind: row.kind, sealed: num(row.sealed) });
  return c.id ? { ...c, account: num(row.account), was: num(row.was), first: num(row.first), last: num(row.last), before: num(c.before), said: talkOf(c.talk) } : null;
}
// The numbers that a hit may have been recorded with.
export const numbersOf = (row) => [row.id, row.was].filter(Boolean);

const COLUMNS = "account, id, skeleton, first, last, kind, sealed, was, copy";
// accounts: of which, 0 is this one. The others are for the page only (account-payloads.js).
export async function readPayloads(env, { ids = null, limit = PAYLOADS.shown, missed = true, accounts = [0] } = {}) {
  if (!env.LABYRINTH_DB) return [];
  const some = (where, ...values) => env.LABYRINTH_DB.prepare(`SELECT ${COLUMNS} FROM payloads WHERE ${where}`).bind(...values).all();
  const asked = ids && JSON.stringify(ids.slice(0, 200));
  const queries = ids ? [some("account = 0 AND id IN (SELECT value FROM json_each(?))", asked), some("account = 0 AND was > 0 AND was IN (SELECT value FROM json_each(?))", asked)] : accounts.flatMap((account) => (missed ? [0, 1, 2] : [0, 1]).map((endless) => some("account = ? AND endless = ? ORDER BY last DESC LIMIT ?", account, endless, limit)));
  // No table yet means that nothing was kept.
  const found = await Promise.all(queries).catch(() => []);
  return found.flatMap(({ results = [] }) => results).map(readRow).filter(Boolean);
}

// Every address that attacks tell a machine to download from, the latest first. The
// database takes them out of the newest attacks, so no copy is read here.
export async function readSources(env, { limit = 300, accounts = [0] } = {}) {
  if (!env.LABYRINTH_DB) return [];
  const { results = [] } = await env.LABYRINTH_DB.prepare(
    "SELECT json_extract(f.value, '$.host') AS host, json_extract(f.value, '$.port') AS port, json_extract(f.value, '$.path') AS path, min(r.first) AS first, max(r.last) AS last, group_concat(DISTINCT r.id || ',' || r.was) AS ids, r.account AS account " +
      "FROM (SELECT account, id, was, first, last, kind, copy FROM payloads WHERE endless IN (0, 2) AND account IN (SELECT value FROM json_each(?)) ORDER BY last DESC LIMIT 5000) r, json_each(r.copy, '$.fetches') f WHERE json_extract(f.value, '$.role') = 'load' OR (r.kind = 'fetch' AND json_extract(f.value, '$.role') = 'call') GROUP BY 1, 2, 3, r.account ORDER BY last DESC LIMIT ?"
  ).bind(JSON.stringify(accounts), limit).all().catch(() => ({}));
  return results.map((r) => ({ account: num(r.account), host: String(r.host), port: num(r.port), path: String(r.path || ""), first: num(r.first), last: num(r.last), ids: String(r.ids || "").split(",").map(num).filter(Boolean) }));
}

// The attacks that were new after a time, the oldest of them first.
export async function readNewer(env, after, limit = 40) {
  if (!env.LABYRINTH_DB) return [];
  const { results = [] } = await env.LABYRINTH_DB.prepare(`SELECT ${COLUMNS} FROM payloads WHERE account = 0 AND endless = 0 AND first > ? ORDER BY first LIMIT ?`).bind(after, limit).all().catch(() => ({}));
  return results.map(readRow).filter(Boolean);
}

// The kind that most of the attacks new after a time were, or "".
export async function mostSince(env, after) {
  const row = env.LABYRINTH_DB && (await env.LABYRINTH_DB.prepare("SELECT kind, count(*) AS n FROM payloads WHERE account = 0 AND endless = 0 AND first > ? GROUP BY kind ORDER BY n DESC LIMIT 1").bind(after).first().catch(() => null));
  return row && Object.hasOwn(KINDS, row.kind) ? KINDS[row.kind].name : "";
}

// Who sent which, how often and at what cost.
export const sendersQuery = (env, limit = PAYLOADS.senders) =>
  `SELECT double20 AS id, floor(double10 / 2) AS account, index1 AS ip, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ` +
  `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${PAYLOADS.days}' DAY AND double20 > 0${withoutIgnored(env)} GROUP BY id, account, ip ORDER BY last DESC LIMIT ${limit}`;
// A number means something only together with its account.
const keyOf = (account, id) => `${num(account)}:${num(id)}`;
// The same for what no trap caught.
export const missedQuery = (env, limit = PAYLOADS.senders) =>
  `SELECT double3 AS id, floor(double10 / 2) AS account, index1 AS ip, sum(_sample_interval) AS n, sum(_sample_interval) AS missed, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ` +
  `FROM ${missesOf(env)} WHERE timestamp > NOW() - INTERVAL '${PAYLOADS.days}' DAY AND double3 > 0${withoutIgnored(env)} GROUP BY id, account, ip ORDER BY last DESC LIMIT ${limit}`;

// Those with the same skeleton as one, the newest of them standing for all.
export function groupPayloads(rows, senders) {
  const by = new Map();
  for (const s of senders) {
    const id = keyOf(s.account, s.id);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(s);
  }
  const groups = new Map();
  for (const row of [...rows].sort((a, b) => b.last - a.last)) {
    const g = groups.get(keyOf(row.account, row.skeleton)) || { ...row, variants: 0, n: 0, missed: 0, ms: 0, ips: new Map(), sentAt: new Map(), fetches: [], ids: [], here: [], own: 0, tried: new Map() };
    groups.set(keyOf(row.account, row.skeleton), g);
    g.variants++;
    g.first = Math.min(g.first, row.first);
    if (!g.ids.includes(row.id)) g.ids.push(row.id);
    // Of this account, as the vault of another one cannot be asked. here: what can be read
    // on this page. own: one that takes its owner's key.
    if (!row.account && row.sealed && (row.hot || row.read)) g.here.push({ id: row.id, last: row.last });
    else if (!row.account && row.sealed) g.own ||= row.id;
    g.before ||= row.before;
    for (const one of row.secrets) g.tried.set(`${row.user || ""}\n${one.in}\n${one.mark || one.shown || one.band || one.length}`, { ...one, user: row.user || "" });
    for (const f of row.fetches) if (!g.fetches.some((had) => had.host === f.host && had.path === f.path)) g.fetches.push(f);
    for (const s of numbersOf(row).flatMap((id) => by.get(keyOf(row.account, id)) || [])) {
      g.n += num(s.n);
      g.missed += num(s.missed);
      g.ms += num(s.ms);
      g.last = Math.max(g.last, num(s.last));
      g.ips.set(String(s.ip), (g.ips.get(String(s.ip)) || 0) + num(s.n));
      const at = num(s.first) || num(s.last);
      g.sentAt.set(String(s.ip), Math.min(g.sentAt.get(String(s.ip)) || at, at));
    }
  }
  return [...groups.values()].sort((a, b) => b.last - a.last);
}

// ---- showing ----------------------------------------------------------------

// Text of a stranger's for a reader: characters that hide or turn around what follows are
// spelled out, and no address in it can be followed or pasted by mistake.
export const shownSafely = (text) =>
  defang(
    String(text)
      .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
      .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb]|\udb40[\udc00-\udfff]/g, (c) => [...c].map((one) => `\\u${/** @type {number} */ (one.codePointAt(0)).toString(16).padStart(4, "0")}`).join(""))
  );
const DOES = { load: "to download a program", call: "to be called back", test: "a service for testing, to see whether the attack worked", inside: "inside the server's own network", cloud: "where a cloud hands a server its keys", address: "named in the payload" };
// What was cut out of an address says how long it was.
const lengths = (n) => (n === 1 ? "1 character" : `${fmt(n)} characters`);

export const PAYLOADS_CSS = `.doors{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;margin:0 0 1rem}.doors form{display:inline}.facts code{overflow-wrap:anywhere}.facts form{display:inline}.sent pre{margin:0;padding:.6rem .75rem;max-height:28rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--bg);border:1px solid var(--line);border-radius:4px;font-size:.9em}.sent p{margin:.5rem 0 0;display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .75rem}.sent button:disabled{opacity:.45;cursor:default}`;

// Runs in the browser. It asks for what was sent when its row is opened, and puts it in as
// text and never as part of the page.
export const SENT_JS = `
for (const at of document.querySelectorAll(".sent[data-ids]")) {
  const row = at.closest("tr").previousElementSibling, details = row && row.querySelector("details");
  if (!details) continue;
  const ids = at.dataset.ids.split(" "), pre = at.querySelector("pre"), which = at.querySelector("span"), [newer, older] = at.querySelectorAll("button"), had = new Map();
  let i = 0;
  const show = async () => {
    const id = ids[i];
    if (which) { which.textContent = (i + 1) + " of " + ids.length + ", the latest first"; newer.disabled = i === 0; older.disabled = i === ids.length - 1; }
    if (!had.has(id)) {
      pre.textContent = "Loading";
      let said = "It could not be read just now. Close the row and open it again.";
      try {
        const res = await fetch(location.pathname + "?sent=" + id, { credentials: "same-origin", redirect: "manual", cache: "no-store" });
        if (res.type === "opaqueredirect") said = "You are signed out. Reload the page.";
        else if ((res.headers.get("content-type") || "").startsWith("text/plain")) said = await res.text();
        if (res.ok) had.set(id, said);
      } catch {}
      if (ids[i] !== id) return;
      pre.textContent = said;
    } else pre.textContent = had.get(id);
    pre.scrollTop = 0;
  };
  details.addEventListener("toggle", () => { if (details.open) show(); });
  if (details.open) show();
  if (which) { newer.addEventListener("click", () => { i--; show(); }); older.addEventListener("click", () => { i++; show(); }); }
}`;

const GUESSED = { steered: "The text tried to steer the lookup. Nothing it led to is kept.", nothing: "Claude looked it up and found nothing certain." };
// What Claude made of one that nothing here explains (unknown.js).
function guessLines(one, { here, token, id, why }) {
  if (why) return [["Looked up", why]];
  if (!one) return [];
  if (Object.hasOwn(GUESSED, one.state)) return [["Looked up", GUESSED[one.state]]];
  if (one.state !== "guess" && one.state !== "right") return [];
  const press = (word, label) => `<form method="post" action="${here}"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="id" value="${id}"><input type="hidden" name="word" value="${word}"><button type="submit" class="quiet">${label}</button></form>`;
  const said = [esc(one.what || ""), one.goes ? `Aimed at ${esc(one.goes)}.` : "", one.kind ? `${esc(KINDS[one.kind].name)}.` : "", one.did ? esc(`It would have ${WOULD[one.did][0].toLowerCase()}${WOULD[one.did].slice(1)}`) : "", one.cve ? `Possibly <code>${one.cve}</code>, not confirmed.` : ""].filter(Boolean).join(" ");
  const from = one.sources.map((url) => `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(new URL(url).hostname)}</a>`).join(", ");
  return [[one.state === "right" ? "Looked up by Claude" : "A guess by Claude", `${said}${from ? ` Found at ${from}.` : " No source was found for it."}${one.sure ? ` How sure: ${one.sure}.` : ""}${one.state === "guess" ? `<div class="line">${press("right", "Mark as right")}${press("wrong", "Mark as wrong")}</div>` : ""}`]];
}

// Whether whoever sent something was at a trap again later. A visit goes on for a while,
// so only what comes half an hour after it counts.
const LATER = 1800;
export const againQuery = (env, ips) =>
  `SELECT index1 AS ip, max(toUnixTimestamp(timestamp)) AS last FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${PAYLOADS.days}' DAY AND index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")})${withoutIgnored(env)} GROUP BY ip LIMIT ${ips.length}`;
const WORDS = { Attack: "Would have done harm where it works.", "Not clear": "No rule here knows it.", Password: "A password was tried.", Test: "Harmless by itself: it finds out where an attack would work.", Message: "Written to the support chat.", Looking: "Asks what there is. No attack by itself." };

// What somebody was let in with, or would have been: [[the name, what is known of the password], ...].
const IN = { password: "", key: "a key", text: "somewhere in the text", authorization: "in the sign-in header", "proxy-authorization": "in the sign-in header", "x-api-key": "a key in a header", "api-key": "a key in a header", "x-goog-api-key": "a key in a header", "x-auth-token": "a key in a header", "x-access-token": "a key in a header" };
function triedLine(one) {
  const long = one.length ? lengths(one.length) : one.band ? `${one.band} characters` : "";
  const value = one.shown !== undefined ? `<code>${esc(shownSafely(one.shown)) || "(empty)"}</code>` : one.in === "text" ? "" : `Unknown password${long ? `, ${long}` : ""}${one.mark ? `, sign <code>${esc(one.mark)}</code>` : ""}`;
  const where = IN[one.in] ? `${value ? ", " : ""}${IN[one.in]}` : "";
  const planted = one.plant ? `<strong>${value || where ? ". " : ""}Planted by us</strong>${placeName(one.plant.place) ? `, in ${esc(placeName(one.plant.place))}` : ""}${one.plant.weeks ? `, ${one.plant.weeks === 1 ? "a week" : `${one.plant.weeks} weeks`} before` : ""}` : "";
  return `${one.user ? `<code>${esc(shownSafely(one.user))}</code> / ` : ""}${value}${where}${planted}`;
}

// groups: of groupPayloads. seen: when each address was last at a trap, or null when that
// could not be read. open: whether the reader may go to the vault. reads: whether this page
// can show what a trap caught.
export function drawPayloads(groups, { here = "", token = "", unknown = {}, bot = "", marks = null, gangs = [], asking = false, whyOpen = () => "", dates = null, seen = null, now = Date.now(), open = false, reads = false, others = new Map() } = {}) {
  const intro = `<p class="lead">What bots sent, the worst first. The same thing sent to many addresses is one row. Nothing was run. ${reads ? "Press a row to read what was sent. What is locked for your own key opens only in the vault." : "What they really sent is locked in the vault, and this page only knows what kind of thing it was. Press a row to read it."}</p>`;
  const where = new Map(gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, g])));
  const known = groups.map((g) => ({ ...g, it: told(g, dates) }));
  const place = (g) => `<code>${esc(shownSafely(`${g.host}${g.path}`))}</code>`;
  const row = (g) => {
    const kind = KINDS[g.kind];
    const { it } = g;
    const level = levelOf({ kind: g.kind, outcome: it.outcome });
    const tried = [...g.tried.values()];
    const what = shownSafely(sentence({ kind: g.kind, outcome: it.outcome, goes: it.goes, title: it.title, wants: g.wants, said: g.said, pairs: tried.length }));
    const ips = [...g.ips].sort((a, b) => b[1] - a[1]).map(([ip]) => ip);
    const from = [...new Set(ips.map((ip) => where.get(ip)).filter(Boolean))];
    // Those nobody could say anything about are not counted as gone.
    const looked = seen ? ips.filter((ip) => seen.has(ip)) : [];
    const again = seen ? ips.filter((ip) => (seen.get(ip) || 0) - (g.sentAt.get(ip) || g.last) > LATER) : [];
    const waiting = now / 1000 - g.last < LATER;
    const back = !looked.length && !(seen && waiting && ips.length) ? "–" : again.length ? (ips.length > 1 ? `${fmt(again.length)} of ${fmt(looked.length)}` : "Yes") : waiting ? "Not yet" : "No";
    const guess = g.all.find((one) => guessOf(unknown, one)) || g.all[0];
    const said = guessOf(unknown, guess);
    const inOrder = [...g.all].sort((a, b) => a.first - b.first);
    const clients = [...new Set(g.all.map((one) => one.said && one.said.client).filter(Boolean))];
    const names = (list) => list.map((name) => `<code>${esc(name)}</code>`).join(" ");
    const ids = [...new Set(g.all.flatMap((one) => one.ids))];
    // What was sent, the latest first, and the way to the vault for what is only there.
    const ready = reads ? [...new Map(g.all.flatMap((one) => one.here).sort((a, b) => b.last - a.last).map((one) => [one.id, one])).keys()].slice(0, PAYLOADS.variants) : [];
    const own = (g.all.find((one) => one.own) || {}).own;
    const inVault = ready.length ? own : g.sealed && g.id;
    // Another account has a vault of its own, and reading is done there (account-payloads.js).
    const other = g.account ? others.get(g.account) || { name: `Account ${g.account}`, address: "" } : null;
    const button = other && !other.address ? (open ? ` To read it, give the address of that vault in Settings, Accounts.` : "") : open && inVault ? ` <form method="post" action="${here}" target="_blank"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="do" value="open"><input type="hidden" name="id" value="${inVault}">${other ? `<input type="hidden" name="account" value="${g.account}">` : ""}<button type="submit" class="quiet">${other ? `Open the vault of ${esc(other.name)}` : others.size ? "Open the main vault" : "Open the vault"}</button></form>` : "";
    const size = g.length ? `${fmt(g.length)} bytes and its headers` : "Only a request, with its headers";
    const sent = ready.length
      ? `<div class="sent" data-ids="${ready.join(" ")}"><pre tabindex="0" aria-label="What was sent">Loading</pre>${ready.length > 1 ? `<p><button type="button" class="btn">Newer</button><button type="button" class="btn">Older</button><span class="faint" role="status"></span></p>` : ""}</div>${own ? `Others like it might be from a real person, and are only in the vault.${button}` : ""}`
      : g.sealed ? `${size}, locked in the vault${other ? ` of ${esc(other.name)}` : ""}.${g.hot || g.read ? "" : " A real person might have sent it, so it is not shown here. The vault asks for its passkey, and for your own key as well."}${button}` : "Not kept. Only what is on this page is known of it.";
    const lines = [
      ["What it is", esc(it.is)],
      ["What was sent", sent],
      ["Account", other ? esc(other.name) : ""],
      ...(other || it.goes || (g.said && g.said.looks) || (g.missed && g.missed >= g.n) ? [] : guessLines(said, { here, token, id: unknown[guess.skeleton] ? guess.skeleton : guess.before, why: whyOpen(guess, said, asking) })),
      ["Would have done", esc(it.did)],
      ["Calls itself", clients.slice(0, 5).map((name) => `<code>${esc(shownSafely(name))}</code>`).join(" ")],
      ["What it said, in order", g.said ? inOrder.slice(0, 20).map((one) => `${when(one.first)} ${esc(shownSafely(`${one.said.did}${one.said.name ? ` ${one.said.name}` : ""}`))}, at ${place(one)}`).join("<br>") + (inOrder.length > 20 ? `<br><span class="faint">and ${fmt(inOrder.length - 20)} more</span>` : "") : ""],
      ["Came back", !looked.length && !(seen && waiting && ips.length) ? "" : again.length ? `${ips.length > 1 ? `${fmt(again.length)} of ${fmt(looked.length)}${looked.length < ips.length ? " that were looked up" : ""} were` : "Yes, it was"} at a trap again more than half an hour later, last ${when(Math.max(...again.map((ip) => seen.get(ip))))}` : waiting ? "Not yet. It was here in the last half hour" : `No, ${looked.length < ips.length ? `none of the ${fmt(looked.length)} that were looked up was` : ips.length > 1 ? "none of them was" : "it was not"} seen again`],
      ["Goes after", it.goes ? esc(it.goes) : g.said ? "Servers that lend their tools to AI programs, by a standard called MCP" : "Nothing in particular. The kind of attack fits many products."],
      ["CVE", it.cves.length ? `${it.cves.length > 1 ? "One of " : ""}${it.cves.map((id) => `<code>${id}</code>`).join(" ")}` : level === "Attack" ? "None matched. No number is shown without a match." : ""],
      ["How serious", it.serious ? esc(it.serious) : level === "Attack" ? "Not rated" : ""],
      ["Used in real attacks", it.since ? `Yes, on CISA's list since ${esc(it.since)}` : it.cves.length ? "Not on CISA's list" : ""],
      ["Sent to", `<code>${esc(g.method)}</code> ${place(g)}`],
      ["Also sent to", !g.said && g.all.length > 1 ? g.all.slice(1, 13).map(place).join("<br>") + (g.all.length > 13 ? `<br><span class="faint">and ${fmt(g.all.length - 13)} more</span>` : "") : ""],
      ["In the address", g.query.map(([name, n]) => `<code>${esc(name)}</code> with ${lengths(n)}`).join(", ")],
      ["Fields", `${names(g.fields)}${g.others ? `${g.fields.length ? ` <span class="faint">and ${fmt(g.others)} more</span>` : `${fmt(g.others)}, with names that no attack tool uses`}` : ""}`],
      ["Attack in the header", names(g.heads)],
      [tried.length > 1 ? "Names and passwords" : "Name and password", tried.slice(0, 40).map(triedLine).join("<br>") + (tried.length > 40 ? `<br><span class="faint">and ${fmt(tried.length - 40)} more</span>` : "")],
      ["File", g.file ? `${esc(g.file.is)}, ${fmt(g.length)} bytes${g.file.print ? `. SHA-256 <code>${esc(g.file.print)}</code>` : ""}` : ""],
      ["Hidden part", g.inner.length ? `It was wrapped up as ${esc(g.inner.join(", then "))}` : ""],
      ["Points to", g.fetches.slice(0, 8).map((f) => `<code>${esc(shownSafely(f.host))}${f.port ? `:${f.port}` : ""}${esc(shownSafely(f.path))}</code> ${DOES[f.role]}`).join("<br>") + (g.fetches.length > 8 ? `<br><span class="faint">and ${fmt(g.fetches.length - 8)} more</span>` : "")],
      ["Here", `Nothing was run.${g.ms ? ` It got a slow answer that says nothing, and lost ${duration(g.ms)}.` : ""}${g.missed ? ` ${g.missed < g.n ? `${fmt(g.missed)} of ${fmt(g.n)} times no` : "No"} trap caught it, and it got the answer of the site itself.` : ""}`],
      ["Variants", ids.length > g.all.length ? `${fmt(ids.length)} that differ only in ${tried.length > 1 ? "the name and password" : "addresses, numbers or random names"}` : ""],
      ["Technique", `${esc(kind.name)}, ${esc(kind.attck)} in MITRE ATT&amp;CK`],
      ["First seen", when(g.first)],
      ["Campaigns", from.slice(0, 5).map((c) => `<a href="${bot}?campaign=${c.id}">${esc(gangName(c))}</a>`).join(", ")],
      ["From", ips.length ? `<span class="ips">${ips.slice(0, 12).map((ip) => `<span>${addressCell(ip, bot, marks).html}</span>`).join("")}</span>${ips.length > 12 ? `<span class="faint">and ${fmt(ips.length - 12)} more</span>` : ""}` : ""],
    ];
    const paths = new Set(g.all.map((one) => one.path));
    const aim = shownSafely(paths.size > 1 ? `${g.path} and ${fmt(paths.size - 1)} more` : g.path);
    const cells = [
      { html: `<details><summary>${esc(what)}</summary></details>`, sort: what },
      { html: level === "Attack" ? `<span class="ip"><span class="badge">${level}</span></span>` : level, sort: rankOf({ kind: g.kind, outcome: it.outcome }), title: WORDS[level] },
      cell(it.cves.length > 1 ? "several" : it.cves[0] || "–"),
      { html: esc(aim.length > 60 ? `${aim.slice(0, 60)}…` : aim), title: esc(aim) },
      numCell(g.n || g.all.length),
      numCell(ips.length || 1),
      { html: back, sort: back === "–" ? "" : again.length },
      { html: when(g.last, "minute"), sort: g.last },
    ];
    cells.more = `<div><dl class="facts">${lines.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl></div>`;
    return cells;
  };
  return (
    intro +
    `<div class="grid">` +
    (known.length
      ? card(
          "Payloads",
          table(
            "payloads",
            "payloads",
            [
              { name: "What it tried" },
              { name: "Kind", desc: true, sorted: true },
              { name: "CVE", spare: 2 },
              { name: "Sent to", wide: true, spare: 1 },
              { name: "Times", num: true },
              { name: "Bots", num: true, spare: 3 },
              { name: "Came back", desc: true, spare: 4 },
              { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true },
            ],
            gather(known).map(row)
          ) + note(`A CVE is the public number of a known hole. It is only shown when the payload matches the exploit for it. How serious a hole is comes from the U.S. National Vulnerability Database or from the maker's own notice, and which are used in real attacks from the U.S. agency CISA. In an address, {24} stands for 24 characters that may be somebody's own, and the same unknown password always has the same sign. Kept for ${PAYLOADS.days} days after it was last sent, the oldest for less once there is no room. Of one request, the first 64 KB are kept. Of what no trap caught, up to ${fmt(PAYLOADS.perDay[2])} different ones a day.`),
          "full"
        )
      : card("Nothing yet", `<p>As soon as a bot sends an attack, it is here. Older visits were recorded without one.</p>`, "full")) +
    `</div>`
  );
}
const guessOf = (unknown, one) => one.account ? undefined : unknown[one.skeleton] || (one.before && unknown[one.before]) || undefined;
// The way to a vault: only a ticket opens it. places: { id, account, name } with the payload
// the ticket is for. At the top of the page are the vaults of other accounts, as nothing of
// theirs is read on the page. What the page can't show of this account has its button on its
// own row, and passkeys are also made from Settings, Accounts.
export const doorTo = ({ id, account, name }, { here, token, quiet = false }) =>
  `<form method="post" action="${here}" target="_blank"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="do" value="open"><input type="hidden" name="id" value="${id}">${account ? `<input type="hidden" name="account" value="${account}">` : ""}<button type="submit" class="${quiet ? "quiet" : "btn"}">${account ? `Vault of ${esc(name)}` : "Main vault"}</button></form>`;
export function drawDoors(places, { here, token }) {
  const theirs = places.filter((p) => p.account);
  return theirs.length ? `<div class="doors"><span>What came to another account is read in the vault of that account.</span>${theirs.map((p) => doorTo(p, { here, token })).join("")}</div>` : "";
}
// The newest payload of each vault, for a way to it from the settings.
export async function newestOf(env) {
  const { results = [] } = await env.LABYRINTH_DB.prepare("SELECT account, max(id) AS id FROM payloads WHERE sealed > 0 GROUP BY account").all().catch(() => ({}));
  return new Map(results.map((one) => [num(one.account), num(one.id)]));
}
// For each vault one that it can show: the newest that is only there, or else the newest.
export function doorsOf(rows, accounts) {
  return accounts.flatMap(({ account, name }) => {
    const all = rows.filter((row) => row.account === account && row.sealed).sort((a, b) => b.last - a.last);
    const one = (!account && all.find((row) => !(row.hot || row.read))) || all.find((row) => row.hot || row.read) || all[0];
    return one ? [{ id: one.id, account, name }] : [];
  });
}

// Where the malware comes from, on a card of its own.
export function drawSources(sources, senders) {
  if (!sources.length) return "";
  const by = new Map();
  for (const s of senders) {
    const key = keyOf(s.account, s.id);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(s);
  }
  const rows = sources.map((s) => {
    const sent = s.ids.flatMap((id) => by.get(keyOf(s.account, id)) || []);
    const whole = shownSafely(`${s.host}${s.port ? `:${s.port}` : ""}${s.path}`);
    const last = Math.max(s.last, ...sent.map((one) => num(one.last)));
    return [
      { html: `<code>${esc(whole)}</code>`, wide: true },
      numCell(sent.reduce((n, one) => n + num(one.n), 0) || 1),
      numCell(new Set(sent.map((one) => String(one.ip))).size || 1),
      { html: when(s.first, "minute"), sort: s.first },
      { html: when(last, "minute"), sort: last },
    ];
  });
  return `<div class="grid">${card(
    "Servers behind the attacks",
    table("sources", "malware-sources", [{ name: "Address", wide: true }, { name: "Times", num: true }, { name: "Bots", num: true }, { name: "First seen", key: "First seen (UTC)", x: "t", desc: true }, { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true }], rows) +
      note("Where the attacks above would have made a machine download its malware, or a server that a made-up company was asked to fetch from. Often it is another machine that was broken into. The addresses are written so that nobody opens one by mistake, in the files too. Labyrinth never opens them."),
    "full"
  )}</div>`;
}

// The way to the vault for one of them: a page with a ticket, which the browser hands over
// (vault-link.js). The vault is told nothing by this Worker, and tells it nothing back here.
async function toTheVault(env, ctx, id) {
  if (Number(ctx.form.get("account"))) return toAnother(env, ctx, id, Number(ctx.form.get("account")));
  const { giveTicket, windowOf } = await import("./vault-link.js");
  const back = `<a href="${ctx.base}/payloads">Back to all of them</a>`;
  if (!windowOf(env)) return htmlResponse(plain("The dashboard does not know where the vault is, or has no key for its tickets. ", back), 503);
  const { results = [] } = await env.LABYRINTH_DB.prepare("SELECT id FROM payloads WHERE account = 0 AND sealed > 0 AND (id = ?1 OR skeleton = (SELECT skeleton FROM payloads WHERE account = 0 AND id = ?1)) ORDER BY id = ?1 DESC, last DESC LIMIT 50").bind(id).all().catch(() => ({}));
  if (!results.length || num(results[0].id) !== id) return htmlResponse(plain("That one is not in the vault. ", back), 404);
  const { to, ticket } = await giveTicket(env, { ids: results.map((r) => num(r.id)), who: String(ctx.session.email).toLowerCase() });
  return handOver(env, ctx, to, ticket);
}
// The same with the vault of another account.
async function toAnother(env, ctx, id, number) {
  const back = `<a href="${ctx.base}/payloads">Back to all of them</a>`;
  const account = (env.LABYRINTH_ACCOUNTS || []).find((a) => a.id === number && !a.gone);
  if (!account) return htmlResponse(plain("That account is not connected. ", back), 404);
  const { bad, to, ticket } = await (await import("./account-payloads.js")).ticketFor(env, account, id, String(ctx.session.email).toLowerCase());
  return bad ? htmlResponse(plain(`${bad} `, back), 404) : handOver(env, ctx, to, ticket);
}
async function handOver(env, ctx, to, ticket) {
  const back = `<a href="${ctx.base}/payloads">Back to all of them</a>`;
  await noteChange(env, ctx.session.email, saidOf("payloads", ctx.form));
  const nonce = freshNonce();
  const form = `</p><form id="go" method="post" action="${esc(to)}/ticket"><input type="hidden" name="ticket" value="${esc(ticket)}"><p><button type="submit" class="go">Go to the vault</button></p></form><script nonce="${nonce}">document.getElementById("go").submit()</script><p>${back}`;
  return htmlResponse(plain("The vault is on an address of its own, and asks for the passkey you made for it. This ticket is good for one minute.", form), 200, [secure(nonce, false, to)]);
}

// The text of one that a trap caught, for its owner and nobody else. It is an answer of its
// own that no browser takes for a page.
const NOT_SHOWN = { 403: "A real person might have sent this one, so it is only in the vault.", 404: "That one is not in the vault, or not any more.", 429: "That is enough for one hour. Try again later, or open it in the vault." };
async function sentText(request, env, ctx, id) {
  const say = (status, text) =>
    new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; sandbox; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer", "cross-origin-resource-policy": "same-origin" } });
  if (!mayBe(ctx.session.role, "owner")) return say(403, "Only an owner can read what was sent.");
  // Only this page asks for it, or an owner who typed the address.
  if (!["same-origin", "none", null].includes(request.headers.get("sec-fetch-site"))) return say(403, "That request did not come from this page.");
  if (!env.LABYRINTH_VAULT_SHOW) return say(503, "The dashboard cannot read from the vault.");
  if (!Number.isSafeInteger(id) || id < 1) return say(404, NOT_SHOWN[404]);
  const res = await env.LABYRINTH_VAULT_SHOW.fetch(`https://vault/?id=${id}`, { signal: AbortSignal.timeout(PAYLOADS.wait) }).catch(() => null);
  if (!res || !res.ok) return say(res && NOT_SHOWN[res.status] ? res.status : 502, (res && NOT_SHOWN[res.status]) || "The vault did not answer. Try again in a moment.");
  await noteChange(env, ctx.session.email, "read what bots sent, on the Payloads page", { once: 3600 });
  return say(200, await res.text());
}

export async function payloads(request, env, ctx) {
  if (!ctx.form && ctx.url && ctx.url.searchParams.has("sent")) return sentText(request, env, ctx, Number(ctx.url.searchParams.get("sent")));
  if (ctx.form && ctx.form.get("do") === "open") return toTheVault(env, ctx, Number(ctx.form.get("id")));
  let failure = "";
  const [{ judge, normalizeUnknown, whyOpen }, { windowOf }] = await Promise.all([import("./unknown.js"), import("./vault-link.js")]);
  if (ctx.form) {
    failure = await judge(env, String(ctx.form.get("id") || ""), ctx.form.get("word")).catch(() => "That could not be saved just now. Try again in a moment.");
    if (!failure) return new Response(null, { status: 303, headers: { location: `${ctx.base}/payloads`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  // Those of the account that is looked at, or of all of them.
  const which = env.LABYRINTH_ACCOUNT || "home";
  const connected = env.LABYRINTH_ACCOUNTS || [];
  const accounts = which === "all" ? [0, ...connected.map((a) => a.id)] : [Number(which) || 0];
  const apart = accounts.some(Boolean) && env.LABYRINTH_DB;
  const others = apart ? await import("./account-payloads.js").then(({ readVaults }) => readVaults(env)).catch(() => new Map()).then((vaults) => new Map(connected.map((a) => [a.id, { name: a.name, address: a.gone ? "" : (vaults.get(a.id) || {}).address || "" }]))) : new Map();
  const [rows, sources, senders, campaigns, badges, unknown, switches] = await Promise.all([
    readPayloads(env, { accounts }),
    readSources(env, { accounts }),
    canQuery(env)
      ? Promise.all([
          sql(env, sendersQuery(env)).catch(() => ((failure = "How often each was sent could not be read just now."), [])),
          // Without any there is no such list yet.
          env.LABYRINTH_MISS_AE ? sql(env, missedQuery(env)).catch(() => []) : [],
        ]).then((all) => all.flat())
      : [],
    readDoc(env, KEYS.gangs).then(normalizeGangs, () => normalizeGangs(null)),
    readBadges(env).catch(() => null),
    readDoc(env, KEYS.unknown).catch(() => null),
    readDoc(env, KEYS.outside).catch(() => null),
  ]);
  const { gangs } = campaigns;
  const owner = mayBe(ctx.session.role, "owner");
  const reads = owner && Boolean(env.LABYRINTH_VAULT_SHOW);
  const asking = Boolean(env.LABYRINTH_CLAUDE_KEY) && switchesOf(switches).unknown;
  const dates = await cisaDates(env, switchesOf(switches, env));
  // Of one campaign only, from its row on the Campaigns page.
  const one = ctx.url && ctx.url.searchParams.has("campaign") ? gangBy(campaigns, Number(ctx.url.searchParams.get("campaign"))) : undefined;
  let groups = groupPayloads(rows, senders);
  if (one) groups = groups.filter((g) => [...g.ips.keys()].some((ip) => Object.hasOwn(one.members, ip)));
  // Which of them came back. The page is there without it.
  const ips = [...new Set(groups.flatMap((g) => [...g.ips.keys()]))].filter((ip) => /^[0-9a-f:.]{3,45}$/.test(ip)).slice(0, PAYLOADS.back);
  const seen = ips.length ? await sql(env, againQuery(env, ips)).then((found) => new Map(found.map((r) => [String(r.ip), num(r.last)])), () => null) : null;
  const body =
    heading(ctx.session, ctx.base, "payloads") +
    accountNav(env, `${ctx.base}/payloads`) +
    (failure ? `<p class="flash">${failure}</p>` : "") +
    (one === undefined ? "" : `<p class="flash">${one ? `Only what ${esc(gangName(one))} sent, as far as it was kept.` : "That campaign is not on the list any more, so this is everything."} <a href="${ctx.base}/payloads">Show everything</a></p>`) +
    (owner ? drawDoors(doorsOf(rows, [...others].filter(([, its]) => its.address).map(([account, { name }]) => ({ account, name }))), { here: `${ctx.base}/payloads`, token: ctx.token }) : "") +
    (env.LABYRINTH_DB ? drawPayloads(groups, { here: `${ctx.base}/payloads`, token: ctx.token, unknown: normalizeUnknown(unknown, Date.now()).seen, bot: dashboardPages(ctx.base).bot, marks: badges && marksOf(badges), gangs, asking, whyOpen, dates, seen, open: owner, reads, others }) + (one ? "" : drawSources(sources, senders)) : card("Not set up", `<p>Bind a D1 database as <code>LABYRINTH_DB</code>, and what bots send is kept there.</p>`, "full")) +
    `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: payloads", body, { app: ctx.base, css: REPORT_CSS + GANGS_CSS + PAYLOADS_CSS, script: REPORT_JS + (reads ? SENT_JS : ""), nonce }), 200, [secure(nonce, reads)]);
}
