// What bots send: every different request that carried something, kept once and
// whole, and the page that shows them. cut.js takes it apart, attacks.js says which
// kind it is and explain.js what it means.
//
// The copies are in D1, which every site's Worker writes to itself. How often
// each was sent, when and by whom is not kept with it: every recorded hit
// carries the number of its payload (double20 in record.js).
//
// Nothing here ever opens an address that a payload names, or runs any of it. Files
// leave this page only as a download without a type.
import { KINDS, actionKind, isLook, kindIn } from "./attacks.js";
import { coreOf, wholeOf } from "./cut.js";
import { explain, WOULD } from "./explain.js";
import { LEVELS, gather, levelOf, mcpIn, rankOf, sentence } from "./plain.js";
import { cisaDates } from "./cisa.js";
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, dashboardPages, KEYS } from "./store.js";
import { card, note, table, cell, numCell, when, fmt, duration, addressCell, REPORT_CSS, REPORT_JS } from "./report.js";
import { gangBy, GANGS_CSS, normalizeGangs, gangName } from "./gangs.js";
import { marksOf, readBadges } from "./badges.js";
import { switchesOf } from "./outside.js";

const DAY = 86400;
// bytes: the most that all of them may take, half of what a free database holds.
// perDay, perMinute: for attacks, and for those of which there is no end.
export const PAYLOADS = { perDay: [2000, 500], perMinute: [300, 30], days: 90, bytes: 250e6, again: DAY / 4, remember: 2000, shown: 200, senders: 5000, back: 400 };
// How much of what was inside a list shows (cut.js).
const BEGIN = 4000;
// Those of which there is no end. They have a day's most of their own, and a share of
// the page, so that they never push out an attack.
const ENDLESS = ["pair", "guess", "prompt", "other"];
export const TABLES = [
  "CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY, skeleton INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, endless INTEGER NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, meta TEXT NOT NULL, head TEXT NOT NULL, body BLOB NOT NULL) STRICT",
  "CREATE INDEX IF NOT EXISTS requests_first ON requests (endless, first)",
  "CREATE INDEX IF NOT EXISTS requests_last ON requests (endless, last)",
  "CREATE INDEX IF NOT EXISTS requests_size ON requests (last, size)",
];

// ---- keeping ----------------------------------------------------------------

const fresh = () => ({ seen: new Map(), full: [0, 0], minute: 0, inMinute: [0, 0], tables: false });
let held = fresh();
export const forgetPayloads = () => void (held = fresh());

// Keeps what a request carried, if it carried something, and gives its number
// for the hit's own record; 0 for nothing. Whoever sends a lot of different
// things is counted and no more once the day's or the minute's are used up.
export async function keepPayload(env, request, how, now = Date.now()) {
  const made = await wholeOf(request, new URL(request.url), how);
  if (!made) return 0;
  const mine = held;
  const seconds = Math.floor(now / 1000);
  const today = seconds - (seconds % DAY);
  const endless = made.typed || ENDLESS.includes(made.kind) ? 1 : 0;
  if (seconds - (mine.seen.get(made.id) || 0) < PAYLOADS.again || mine.full[endless] === today) return made.id;
  const minute = Math.floor(seconds / 60);
  if (mine.minute !== minute) Object.assign(mine, { minute, inMinute: [0, 0] });
  if (mine.inMinute[endless] >= PAYLOADS.perMinute[endless]) return made.id;
  mine.inMinute[endless]++;
  const db = env.LABYRINTH_DB;
  if (!mine.tables) {
    await db.batch(TABLES.map((text) => db.prepare(text)));
    mine.tables = true;
  }
  const meta = JSON.stringify(made.meta);
  const done = await db
    .prepare(
      "INSERT INTO requests (id, skeleton, first, last, endless, size, kind, meta, head, body) SELECT ?1, ?2, ?3, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE EXISTS (SELECT 1 FROM requests WHERE id = ?1) OR (SELECT count(*) FROM requests WHERE endless = ?4 AND first >= ?10) < ?11 " +
        "ON CONFLICT (id) DO UPDATE SET last = excluded.last WHERE requests.last < ?12"
    )
    .bind(made.id, made.skeleton, seconds, endless, meta.length + made.head.length + made.body.length, made.kind, meta, made.head, made.body, today, PAYLOADS.perDay[endless], seconds - PAYLOADS.again)
    .run();
  if (!done.meta.changes) {
    const row = await db.prepare("SELECT 1 AS is_there FROM requests WHERE id = ?").bind(made.id).first();
    if (!row) {
      mine.full[endless] = today;
      return made.id;
    }
  }
  if (mine.seen.size >= PAYLOADS.remember) mine.seen.clear();
  mine.seen.set(made.id, seconds);
  return made.id;
}

// Once a day, those nobody has sent for a while, and the oldest of the rest once all
// of them take too much room (hourly run in index.js).
export async function dropOldPayloads(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_DB) return "no database";
  if (new Date(now).getUTCHours() !== 3) return "not now";
  const db = env.LABYRINTH_DB;
  const drop = (query, value) => db.prepare(query).bind(value).run().then((done) => done.meta.changes);
  try {
    const old = await drop("DELETE FROM requests WHERE last < ?", Math.floor(now / 1000) - PAYLOADS.days * DAY);
    const over = await drop("DELETE FROM requests WHERE id IN (SELECT id FROM (SELECT id, sum(size) OVER (ORDER BY last DESC, id) AS so_far FROM requests) WHERE so_far > ?)", PAYLOADS.bytes);
    return `${old + over} old ones dropped`;
  } catch {
    return "nothing kept yet";
  }
}

// ---- reading ----------------------------------------------------------------

const num = (v) => Number(v) || 0;
const ROLES = new Set(["load", "call", "test", "inside", "cloud", "address"]);
// A row is read as carefully as it was written: it is what strangers sent.
function readRow(row) {
  let meta;
  try {
    meta = JSON.parse(row.meta);
  } catch {
    return null;
  }
  if (!meta || typeof meta !== "object") return null;
  const inner = meta.inner && typeof meta.inner.text === "string" && Array.isArray(meta.inner.how) ? { text: meta.inner.text, how: meta.inner.how.map(String), more: meta.inner.more === true } : null;
  const fetches = (Array.isArray(meta.fetches) ? meta.fetches : []).filter((f) => f && typeof f.host === "string" && ROLES.has(f.role)).map((f) => ({ host: f.host, port: num(f.port), path: String(f.path || ""), role: f.role }));
  const file = meta.file && typeof meta.file.is === "string" ? { is: meta.file.is, print: String(meta.file.print) } : null;
  const pair = Array.isArray(meta.pair) && meta.pair.length === 2 ? meta.pair.map(String) : null;
  // The bytes are only there where one is read alone: a list goes by how they began.
  const bytes = row.body ? Uint8Array.from(row.body) : null;
  const got = num(row.got);
  const length = Math.max(got, num(meta.length));
  const start = String(meta.start || "");
  const plain = file ? "" : bytes ? new TextDecoder().decode(bytes) : start;
  const left = length - (bytes ? got : Math.min(got, BEGIN));
  const more = left > 0 ? `\n[and ${left.toLocaleString("en-US")} more bytes]` : "";
  const head = String(row.head);
  // A server action says so in a header, which is short and was not among the odd ones.
  const action = /\nnext-action: [^\n]*/i.exec(head);
  const talk = mcpIn(start, pathOf(head));
  // A greeting with an attack in it is that attack.
  const said = talk && (!talk.looks || row.kind === "other") ? talk : null;
  const kind =
    action && row.kind === "object" && !kindIn(start) ? actionKind(start)
    : said && said.looks ? "look"
    : said && row.kind === "other" && ["tools/call", "resources/read", "prompts/get"].includes(said.method) ? "tool"
    : row.kind === "other" && isLook(`${head.split("\n")[0]}\n${start}`) ? "look"
    // Sent to a page that runs it at once: a file would have a name, or be put in a place.
    : row.kind === "upload" && /^post /i.test(head) && !/filename=/i.test(start) && !file ? "code"
    : row.kind;
  return {
    id: num(row.id), skeleton: num(row.skeleton), first: num(row.first), last: num(row.last), kind: Object.hasOwn(KINDS, kind) ? kind : "other",
    text: head + (file ? `\n\n[${file.is}, ${length.toLocaleString("en-US")} bytes]` : plain ? `\n\n${plain}${more}` : ""),
    core: coreOf({ line: head.split("\n")[0], odd: [...(action ? [action[0].slice(1, 200)] : []), ...(Array.isArray(meta.odd) ? meta.odd : []).map(String)], body: start }),
    inner, fetches, pair, file, bytes, got, length, said,
    // Whether what is shown here is all of it.
    whole: !file && length <= BEGIN && got >= length,
    host: (/\nhost: ([^\n]{1,253})/i.exec(head) || ["", ""])[1], agent: (/\nuser-agent: ([^\n]{1,200})/i.exec(head) || ["", ""])[1],
  };
}

// The newest of them, each with the start of what was inside.
const COLUMNS = "id, skeleton, first, last, kind, meta, head, length(body) AS got";
export async function readPayloads(env, { ids = null, limit = PAYLOADS.shown } = {}) {
  if (!env.LABYRINTH_DB) return [];
  const some = (where, ...values) => env.LABYRINTH_DB.prepare(`SELECT ${COLUMNS} FROM requests WHERE ${where}`).bind(...values).all();
  const queries = ids ? [some("id IN (SELECT value FROM json_each(?))", JSON.stringify(ids.slice(0, 200)))] : [0, 1].map((endless) => some("endless = ? ORDER BY last DESC LIMIT ?", endless, limit));
  // No table yet means that nothing was kept.
  const found = await Promise.all(queries).catch(() => []);
  return found.flatMap(({ results = [] }) => results).map(readRow).filter(Boolean);
}
// One of them, all of it, or null.
export async function readPayload(env, id) {
  if (!env.LABYRINTH_DB || !Number.isSafeInteger(id)) return null;
  const row = await env.LABYRINTH_DB.prepare(`SELECT ${COLUMNS}, body FROM requests WHERE id = ?`).bind(id).first().catch(() => null);
  return row && readRow(row);
}

// Every address that attacks tell a machine to download from, the latest first. The
// database takes them out of the newest attacks, so no request is read here.
export async function readSources(env, { limit = 300 } = {}) {
  if (!env.LABYRINTH_DB) return [];
  const { results = [] } = await env.LABYRINTH_DB.prepare(
    "SELECT json_extract(f.value, '$.host') AS host, json_extract(f.value, '$.port') AS port, json_extract(f.value, '$.path') AS path, min(r.first) AS first, max(r.last) AS last, group_concat(DISTINCT r.id) AS ids " +
      "FROM (SELECT id, first, last, kind, meta FROM requests WHERE endless = 0 ORDER BY last DESC LIMIT 5000) r, json_each(r.meta, '$.fetches') f WHERE json_extract(f.value, '$.role') = 'load' OR (r.kind = 'fetch' AND json_extract(f.value, '$.role') = 'call') GROUP BY 1, 2, 3 ORDER BY last DESC LIMIT ?"
  ).bind(limit).all().catch(() => ({}));
  return results.map((r) => ({ host: String(r.host), port: num(r.port), path: String(r.path || ""), first: num(r.first), last: num(r.last), ids: String(r.ids || "").split(",").map(num) }));
}

// The attacks that were new after a time, the oldest of them first.
export async function readNewer(env, after, limit = 40) {
  if (!env.LABYRINTH_DB) return [];
  const { results = [] } = await env.LABYRINTH_DB.prepare(`SELECT ${COLUMNS} FROM requests WHERE endless = 0 AND first > ? ORDER BY first LIMIT ?`).bind(after, limit).all().catch(() => ({}));
  return results.map(readRow).filter(Boolean);
}

// The kind that most of the attacks new after a time were, or "".
export async function mostSince(env, after) {
  const row = env.LABYRINTH_DB && (await env.LABYRINTH_DB.prepare("SELECT kind, count(*) AS n FROM requests WHERE endless = 0 AND first > ? GROUP BY kind ORDER BY n DESC LIMIT 1").bind(after).first().catch(() => null));
  return row && Object.hasOwn(KINDS, row.kind) ? KINDS[row.kind].name : "";
}

// Who sent which, how often and at what cost.
export const sendersQuery = (env, limit = PAYLOADS.senders) =>
  `SELECT double20 AS id, index1 AS ip, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, min(toUnixTimestamp(timestamp)) AS first, max(toUnixTimestamp(timestamp)) AS last ` +
  `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${PAYLOADS.days}' DAY AND double20 > 0${withoutIgnored(env)} GROUP BY id, ip ORDER BY last DESC LIMIT ${limit}`;

// Those with the same skeleton as one, the newest of them standing for all.
export function groupPayloads(rows, senders) {
  const by = new Map();
  for (const s of senders) {
    const id = num(s.id);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(s);
  }
  const groups = new Map();
  for (const row of [...rows].sort((a, b) => b.last - a.last)) {
    const g = groups.get(row.skeleton) || { ...row, variants: 0, n: 0, ms: 0, ips: new Map(), sentAt: new Map(), fetches: [], pairs: new Map() };
    groups.set(row.skeleton, g);
    g.variants++;
    g.first = Math.min(g.first, row.first);
    if (row.pair) g.pairs.set(row.pair.join("\n"), row.pair);
    for (const f of row.fetches) if (!g.fetches.some((had) => had.host === f.host && had.path === f.path)) g.fetches.push(f);
    for (const s of by.get(row.id) || []) {
      g.n += num(s.n);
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

// Hostile text for a reader: characters that hide or turn around what follows are
// spelled out, and no address in it can be followed or pasted by mistake.
export function shownSafely(text) {
  return String(text)
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
    .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb]|\udb40[\udc00-\udfff]/g, (c) => [...c].map((one) => `\\u${one.codePointAt(0).toString(16).padStart(4, "0")}`).join(""))
    .replace(/\bhttp(s?)(:\/\/|%3a%2f%2f)/gi, "hxxp$1$2")
    .replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})\b/g, "$1[.]$2")
    .replace(/((?::\/\/|%3a%2f%2f)(?:[a-z0-9-]{1,63}\.){0,6}[a-z0-9-]{1,63})\.([a-z][a-z0-9-]{1,23})(?=[:/\s"'<>)}?&%;]|$)/gi, "$1[.]$2");
}
export const hostShown = (host) => host.replace(/\.(?=[^.]*$)/, "[.]");
const DOES = { load: "to download a program", call: "to be called back", test: "a service for testing, to see whether the attack worked", inside: "inside the server's own network", cloud: "where a cloud hands a server its keys", address: "named in the payload" };
const pathOf = (text) => (/^\w+ ([^\s?]{1,200})/.exec(text) || ["", ""])[1];

const COPY = `<button type="button" class="btn copy">Copy, made safe</button>`;
export const PAYLOADS_CSS =
  `.sent{margin:0;padding:.6rem .8rem;border:1px solid var(--edge);border-radius:4px;background:var(--bg);font:inherit;font-size:14.5px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:26rem;overflow:auto}.sent.whole{max-height:none}` +
  `.sent+.under{margin:.4rem 0 0;color:var(--dim)}.facts code{overflow-wrap:anywhere}`;
export const COPY_SENT_JS = String.raw`
for (const button of document.querySelectorAll("button.copy")) button.addEventListener("click", () => {
  navigator.clipboard.writeText(button.closest("td").querySelector(".sent").textContent).then(() => {
    const was = button.textContent;
    button.textContent = "Copied";
    setTimeout(() => { button.textContent = was; }, 1500);
  }, () => {});
});
`;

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

// groups: of groupPayloads. seen: when each address was last at a trap, or null when that
// could not be read.
export function drawPayloads(groups, { here = "", token = "", unknown = {}, bot = "", marks = null, gangs = [], asking = false, whyOpen = () => "", dates = null, seen = null, now = Date.now() } = {}) {
  const intro = `<p class="lead">What bots sent, the worst first. The same thing sent to many addresses is one row. It is kept as it came, with the passwords they tried, and nothing was run. Press a row to read it.</p>`;
  const where = new Map(gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, g])));
  const known = groups.map((g) => {
    const it = explain({ kind: g.kind, text: g.core, inner: g.inner ? g.inner.text : "", fetches: g.fetches, said: g.said, whole: g.whole !== false }, dates);
    // A greeting sent to a hole is that attack, and no greeting.
    return { ...g, it, said: g.said && g.said.looks && (it.goes || it.outcome !== "look") ? null : g.said };
  });
  const place = (g) => `<code>${esc(shownSafely(`${g.host || ""}${pathOf(g.text)}`))}</code>`;
  const row = (g) => {
    const kind = KINDS[g.kind];
    const { it } = g;
    const level = levelOf({ kind: g.kind, outcome: it.outcome });
    const what = shownSafely(sentence({ kind: g.kind, outcome: it.outcome, goes: it.goes, title: it.title, text: g.core, said: g.said, pairs: g.pairs.size }));
    const ips = [...g.ips].sort((a, b) => b[1] - a[1]).map(([ip]) => ip);
    const from = [...new Set(ips.map((ip) => where.get(ip)).filter(Boolean))];
    // Those nobody could say anything about are not counted as gone.
    const looked = seen ? ips.filter((ip) => seen.has(ip)) : [];
    const again = seen ? ips.filter((ip) => (seen.get(ip) || 0) - (g.sentAt.get(ip) || g.last) > LATER) : [];
    const waiting = now / 1000 - g.last < LATER;
    const back = !looked.length && !(seen && waiting && ips.length) ? "–" : again.length ? (ips.length > 1 ? `${fmt(again.length)} of ${fmt(looked.length)}` : "Yes") : waiting ? "Not yet" : "No";
    const guess = g.all.find((one) => unknown[one.skeleton]) || g.all[0];
    const inOrder = [...g.all].sort((a, b) => a.first - b.first);
    const clients = [...new Set(g.all.map((one) => one.said && one.said.client).filter(Boolean))];
    const lines = [
      ["What it is", esc(it.is)],
      ...(it.goes || (g.said && g.said.looks) ? [] : guessLines(unknown[guess.skeleton], { here, token, id: guess.skeleton, why: whyOpen(guess, unknown[guess.skeleton], asking) })),
      ["Would have done", esc(it.did)],
      ["Calls itself", clients.slice(0, 5).map((name) => `<code>${esc(shownSafely(name))}</code>`).join(" ")],
      ["What it said, in order", g.said ? inOrder.slice(0, 20).map((one) => `${when(one.first)} ${esc(shownSafely(`${one.said.did}${one.said.name ? ` ${one.said.name}` : ""}`))}, at ${place(one)}`).join("<br>") + (inOrder.length > 20 ? `<br><span class="faint">and ${fmt(inOrder.length - 20)} more</span>` : "") : ""],
      ["Came back", !looked.length && !(seen && waiting && ips.length) ? "" : again.length ? `${ips.length > 1 ? `${fmt(again.length)} of ${fmt(looked.length)}${looked.length < ips.length ? " that were looked up" : ""} were` : "Yes, it was"} at a trap again more than half an hour later, last ${when(Math.max(...again.map((ip) => seen.get(ip))))}` : waiting ? "Not yet. It was here in the last half hour" : `No, ${looked.length < ips.length ? `none of the ${fmt(looked.length)} that were looked up was` : ips.length > 1 ? "none of them was" : "it was not"} seen again`],
      ["Goes after", it.goes ? esc(it.goes) : g.said ? "Servers that lend their tools to AI programs, by a standard called MCP" : "Nothing in particular. The kind of attack fits many products."],
      ["CVE", it.cves.length ? `${it.cves.length > 1 ? "One of " : ""}${it.cves.map((id) => `<code>${id}</code>`).join(" ")}` : level === "Attack" ? "None matched. No number is shown without a match." : ""],
      ["How serious", it.serious ? esc(it.serious) : level === "Attack" ? "Not rated" : ""],
      ["Used in real attacks", it.since ? `Yes, on CISA's list since ${esc(it.since)}` : it.cves.length ? "Not on CISA's list" : ""],
      ["Sent", `<pre class="sent">${esc(shownSafely(g.text))}</pre>`],
      ["Also sent to", !g.said && g.all.length > 1 ? g.all.slice(1, 13).map(place).join("<br>") + (g.all.length > 13 ? `<br><span class="faint">and ${fmt(g.all.length - 13)} more</span>` : "") : ""],
      ["Name and password", [...g.pairs.values()].slice(0, 40).map((pair) => `<code>${pair.map((p) => esc(shownSafely(p)) || "(empty)").join(" / ")}</code>`).join("<br>") + (g.pairs.size > 40 ? `<br><span class="faint">and ${fmt(g.pairs.size - 40)} more</span>` : "")],
      ["File", g.file ? `${esc(g.file.is)}, ${fmt(g.length)} bytes${g.got < g.length ? `, of which the first ${fmt(g.got)} are kept` : ""}. SHA-256 <code>${esc(g.file.print)}</code>` : ""],
      ["Hidden part, decoded", g.inner ? `<pre class="sent">${esc(shownSafely(g.inner.text))}</pre><p class="under">${esc(g.inner.how.join(", then "))}. Decoded for reading only, nothing was run.${g.inner.more ? " There are more layers, not opened." : ""}</p>` : ""],
      ["Points to", g.fetches.slice(0, 8).map((f) => `<code>${esc(shownSafely(hostShown(f.host)))}${f.port ? `:${f.port}` : ""}${esc(shownSafely(f.path))}</code> ${DOES[f.role]}`).join("<br>") + (g.fetches.length > 8 ? `<br><span class="faint">and ${fmt(g.fetches.length - 8)} more</span>` : "")],
      ["Here", `Nothing was run.${g.ms ? ` It got a slow answer that says nothing, and lost ${duration(g.ms)}.` : ""}`],
      ["Variants", g.variants > g.all.length ? `${fmt(g.variants)} that differ only in ${g.pairs.size > 1 ? "the name and password" : "addresses, numbers or random names"}` : ""],
      ["Technique", `${esc(kind.name)}, ${esc(kind.attck)} in MITRE ATT&amp;CK`],
      ["First seen", when(g.first)],
      ["Campaigns", from.slice(0, 5).map((c) => `<a href="${bot}?campaign=${c.id}">${esc(gangName(c))}</a>`).join(", ")],
      ["From", ips.length ? `<span class="ips">${ips.slice(0, 12).map((ip) => `<span>${addressCell(ip, bot, marks).html}</span>`).join("")}</span>${ips.length > 12 ? `<span class="faint">and ${fmt(ips.length - 12)} more</span>` : ""}` : ""],
    ];
    const paths = new Set(g.all.map((one) => pathOf(one.text)));
    const aim = shownSafely(paths.size > 1 ? `${pathOf(g.text)} and ${fmt(paths.size - 1)} more` : pathOf(g.text));
    const cells = [
      { html: `<details><summary>${esc(what)}</summary></details>`, sort: what },
      { html: level === "Attack" ? `<span class="ip"><span class="badge">${level}</span></span>` : level, sort: rankOf({ kind: g.kind, outcome: it.outcome }), title: WORDS[level] },
      cell(it.cves.length > 1 ? "several" : it.cves[0] || "–"),
      { html: esc(aim.length > 60 ? `${aim.slice(0, 60)}…` : aim), title: esc(aim) },
      numCell(g.n || g.all.length),
      numCell(ips.length || 1),
      { html: back, sort: back === "–" ? "" : again.length },
      { html: when(g.last), sort: g.last },
    ];
    cells.more = `<div><dl class="facts">${lines.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl><p class="line">${COPY}${!g.file && g.got > BEGIN ? `<a class="btn" href="${here}?id=${g.id}">Show all of it</a>` : ""}${g.got ? `<a class="btn" href="${here}?id=${g.id}&amp;get=1" download>Download what was inside</a>` : ""}</p></div>`;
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
          ) + note(`A CVE is the public number of a known hole. It is only shown when the payload matches the exploit for it. How serious a hole is comes from the U.S. National Vulnerability Database or from the maker's own notice, and which are used in real attacks from the U.S. agency CISA. Kept for ${PAYLOADS.days} days after it was last sent, the oldest for less once all of them take ${PAYLOADS.bytes / 1e6} MB. Of one request, the first 64 KB are kept. A file that a bot sent may be a real virus: it only leaves this page as a download that does not open by itself.`),
          "full"
        )
      : card("Nothing yet", `<p>As soon as a bot sends an attack, a copy of it is here. Older visits were recorded without one.</p>`, "full")) +
    `</div>`
  );
}
// Where the malware comes from, on a card of its own.
export function drawSources(sources, senders) {
  if (!sources.length) return "";
  const by = new Map();
  for (const s of senders) (by.get(num(s.id)) || by.set(num(s.id), []).get(num(s.id))).push(s);
  const rows = sources.map((s) => {
    const sent = s.ids.flatMap((id) => by.get(id) || []);
    const whole = shownSafely(`${hostShown(s.host)}${s.port ? `:${s.port}` : ""}${s.path}`);
    const last = Math.max(s.last, ...sent.map((one) => num(one.last)));
    return [
      { html: `<code>${esc(whole)}</code>`, wide: true },
      numCell(sent.reduce((n, one) => n + num(one.n), 0) || 1),
      numCell(new Set(sent.map((one) => String(one.ip))).size || 1),
      { html: when(s.first), sort: s.first },
      { html: when(last), sort: last },
    ];
  });
  return `<div class="grid">${card(
    "Servers behind the attacks",
    table("sources", "malware-sources", [{ name: "Address", wide: true }, { name: "Times", num: true }, { name: "Bots", num: true }, { name: "First seen", key: "First seen (UTC)", x: "t", desc: true }, { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true }], rows) +
      note("Where the attacks above would have made a machine download its malware, or a server that a made-up company was asked to fetch from. Often it is another machine that was broken into. The addresses are written so that nobody opens one by mistake, in the files too. Labyrinth never opens them."),
    "full"
  )}</div>`;
}

// One request, whole: on a page of its own, or what was inside it as a file. That one
// never has a type or a name that something would open.
async function onePayload(env, ctx, id) {
  const one = await readPayload(env, id);
  if (one && ctx.url.searchParams.has("get"))
    return new Response(one.bytes, {
      headers: {
        "content-type": "application/octet-stream", "content-disposition": `attachment; filename="payload-${one.id}.bin"`, "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox", "cache-control": "no-store", "x-robots-tag": "noindex",
      },
    });
  const nonce = freshNonce();
  const back = `<p><a href="${ctx.base}/payloads">Back to all of them</a></p>`;
  const body = heading(ctx.session, ctx.base, "payloads") + back + (one ? card("All of it", `<pre class="sent whole">${esc(shownSafely(one.text))}</pre>`, "full") : card("Not here", "<p>That one is not kept any more.</p>", "full"));
  return htmlResponse(page("Labyrinth: payload", body, { app: ctx.base, css: REPORT_CSS + PAYLOADS_CSS, script: "", nonce }), one ? 200 : 404, [secure(nonce)]);
}

export async function payloads(request, env, ctx) {
  if (ctx.url && ctx.url.searchParams.has("id")) return onePayload(env, ctx, Number(ctx.url.searchParams.get("id")));
  let failure = "";
  const { judge, normalizeUnknown, whyOpen } = await import("./unknown.js");
  if (ctx.form) {
    failure = await judge(env, String(ctx.form.get("id") || ""), ctx.form.get("word")).catch(() => "That could not be saved just now. Try again in a moment.");
    if (!failure) return new Response(null, { status: 303, headers: { location: `${ctx.base}/payloads`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  const [rows, sources, senders, campaigns, badges, unknown, switches] = await Promise.all([
    readPayloads(env),
    readSources(env),
    canQuery(env) ? sql(env, sendersQuery(env)).catch(() => ((failure = "How often each was sent could not be read just now."), [])) : [],
    readDoc(env, KEYS.gangs).then(normalizeGangs, () => normalizeGangs(null)),
    readBadges(env).catch(() => null),
    readDoc(env, KEYS.unknown).catch(() => null),
    readDoc(env, KEYS.outside).catch(() => null),
  ]);
  const { gangs } = campaigns;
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
    (failure ? `<p class="flash">${failure}</p>` : "") +
    (one === undefined ? "" : `<p class="flash">${one ? `Only what ${esc(gangName(one))} sent, as far as it was kept.` : "That campaign is not on the list any more, so this is everything."} <a href="${ctx.base}/payloads">Show everything</a></p>`) +
    (env.LABYRINTH_DB ? drawPayloads(groups, { here: `${ctx.base}/payloads`, token: ctx.token, unknown: normalizeUnknown(unknown, Date.now()).seen, bot: dashboardPages(ctx.base).bot, marks: badges && marksOf(badges), gangs, asking, whyOpen, dates, seen }) + (one ? "" : drawSources(sources, senders)) : card("Not set up", `<p>Bind a D1 database as <code>LABYRINTH_DB</code>, and what bots send is kept there.</p>`, "full")) +
    `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: payloads", body, { app: ctx.base, css: REPORT_CSS + GANGS_CSS + PAYLOADS_CSS, script: REPORT_JS + COPY_SENT_JS, nonce }), 200, [secure(nonce)]);
}
