// What bots send: a cleaned copy of every different attack, kept once, and the
// page that shows them. cut.js takes out what must not be kept before anything
// gets here, attacks.js says which kind it is and explain.js what it means.
//
// The copies are in D1, which every site's Worker writes to itself. How often
// each was sent, when and by whom is not kept with it: every recorded hit
// carries the number of its payload (double20 in record.js).
//
// Nothing here ever opens an address that a payload names, or runs any of it.
import { KINDS } from "./attacks.js";
import { payloadOf } from "./cut.js";
import { explain } from "./explain.js";
import { esc, page, htmlResponse, secure, heading, freshNonce } from "./shell.js";
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, dashboardPages, KEYS } from "./store.js";
import { card, note, table, cell, numCell, when, fmt, duration, addressCell, REPORT_CSS, REPORT_JS } from "./report.js";
import { GANGS_CSS, normalizeGangs, gangName } from "./gangs.js";
import { marksOf, readBadges } from "./badges.js";

const DAY = 86400;
export const PAYLOADS = { perDay: 500, perMinute: 30, days: 90, again: DAY / 4, remember: 2000, shown: 300, senders: 5000 };
export const TABLES = [
  "CREATE TABLE IF NOT EXISTS payloads (id INTEGER PRIMARY KEY, skeleton INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL) STRICT",
  "CREATE INDEX IF NOT EXISTS payloads_first ON payloads (first)",
  "CREATE INDEX IF NOT EXISTS payloads_last ON payloads (last)",
];

// ---- keeping ----------------------------------------------------------------

const fresh = () => ({ seen: new Map(), full: 0, minute: 0, inMinute: 0, tables: false });
let held = fresh();
export const forgetPayloads = () => void (held = fresh());

// Keeps what a request carried, if it carried something, and gives its number
// for the hit's own record; 0 for nothing. Whoever sends a lot of different
// things is counted and no more once the day's or the minute's are used up.
export async function keepPayload(env, request, how, now = Date.now()) {
  const made = await payloadOf(request, new URL(request.url), how);
  if (!made) return 0;
  const mine = held;
  const seconds = Math.floor(now / 1000);
  const today = seconds - (seconds % DAY);
  if (seconds - (mine.seen.get(made.id) || 0) < PAYLOADS.again || mine.full === today) return made.id;
  const minute = Math.floor(seconds / 60);
  if (mine.minute !== minute) Object.assign(mine, { minute, inMinute: 0 });
  if (mine.inMinute >= PAYLOADS.perMinute) return made.id;
  mine.inMinute++;
  const db = env.LABYRINTH_DB;
  if (!mine.tables) {
    await db.batch(TABLES.map((text) => db.prepare(text)));
    mine.tables = true;
  }
  const { text, cut, fetches, inner } = made;
  const done = await db
    .prepare(
      "INSERT INTO payloads (id, skeleton, first, last, kind, body) SELECT ?1, ?2, ?3, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM payloads WHERE id = ?1) OR (SELECT count(*) FROM payloads WHERE first >= ?6) < ?7 " +
        "ON CONFLICT (id) DO UPDATE SET last = excluded.last WHERE payloads.last < ?8"
    )
    .bind(made.id, made.skeleton, seconds, made.kind, JSON.stringify({ text, cut, fetches, ...(inner ? { inner } : {}) }), today, PAYLOADS.perDay, seconds - PAYLOADS.again)
    .run();
  if (!done.meta.changes) {
    const row = await db.prepare("SELECT 1 AS is_there FROM payloads WHERE id = ?").bind(made.id).first();
    if (!row) {
      mine.full = today;
      return made.id;
    }
  }
  if (mine.seen.size >= PAYLOADS.remember) mine.seen.clear();
  mine.seen.set(made.id, seconds);
  return made.id;
}

// Once a day, those nobody has sent for a while (hourly run in index.js).
export async function dropOldPayloads(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_DB) return "no database";
  if (new Date(now).getUTCHours() !== 3) return "not now";
  const done = await env.LABYRINTH_DB.prepare("DELETE FROM payloads WHERE last < ?").bind(Math.floor(now / 1000) - PAYLOADS.days * DAY).run().catch(() => null);
  return done ? `${done.meta.changes} old ones dropped` : "nothing kept yet";
}

// ---- reading ----------------------------------------------------------------

const num = (v) => Number(v) || 0;
const ROLES = new Set(["load", "call", "test", "inside", "address"]);
// A row is read as carefully as it was written: it is what strangers sent.
function readRow(row) {
  let body;
  try {
    body = JSON.parse(row.body);
  } catch {
    return null;
  }
  if (!body || typeof body.text !== "string") return null;
  const inner = body.inner && typeof body.inner.text === "string" && Array.isArray(body.inner.how) ? { text: body.inner.text, how: body.inner.how.map(String), more: body.inner.more === true } : null;
  const fetches = (Array.isArray(body.fetches) ? body.fetches : []).filter((f) => f && typeof f.host === "string" && ROLES.has(f.role)).map((f) => ({ host: f.host, port: num(f.port), path: String(f.path || ""), role: f.role }));
  const cut = Object.entries(body.cut && typeof body.cut === "object" ? body.cut : {}).map(([what, n]) => [what, num(n)]);
  return { id: num(row.id), skeleton: num(row.skeleton), first: num(row.first), last: num(row.last), kind: Object.hasOwn(KINDS, row.kind) ? row.kind : "hole", text: body.text, inner, fetches, cut };
}

export async function readPayloads(env, { ids = null, limit = PAYLOADS.shown } = {}) {
  if (!env.LABYRINTH_DB) return [];
  const query = ids
    ? env.LABYRINTH_DB.prepare("SELECT * FROM payloads WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids.slice(0, 200)))
    : env.LABYRINTH_DB.prepare("SELECT * FROM payloads ORDER BY last DESC LIMIT ?").bind(limit);
  // No table yet means that nothing was kept.
  const { results = [] } = await query.all().catch(() => ({}));
  return results.map(readRow).filter(Boolean);
}

// Who sent which, how often and at what cost.
export const sendersQuery = (env) =>
  `SELECT double20 AS id, index1 AS ip, sum(_sample_interval) AS n, sum(double2 * _sample_interval) AS ms, max(toUnixTimestamp(timestamp)) AS last ` +
  `FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '${PAYLOADS.days}' DAY AND double20 > 0${withoutIgnored(env)} GROUP BY id, ip ORDER BY last DESC LIMIT ${PAYLOADS.senders}`;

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
    const g = groups.get(row.skeleton) || { ...row, variants: 0, n: 0, ms: 0, ips: new Map(), fetches: [] };
    groups.set(row.skeleton, g);
    g.variants++;
    g.first = Math.min(g.first, row.first);
    for (const f of row.fetches) if (!g.fetches.some((had) => had.host === f.host && had.path === f.path)) g.fetches.push(f);
    for (const s of by.get(row.id) || []) {
      g.n += num(s.n);
      g.ms += num(s.ms);
      g.last = Math.max(g.last, num(s.last));
      g.ips.set(String(s.ip), (g.ips.get(String(s.ip)) || 0) + num(s.n));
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
    .replace(/[\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff0-\ufffb]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .replace(/\bhttp(s?)(:\/\/|%3a%2f%2f)/gi, "hxxp$1$2")
    .replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})\b/g, "$1[.]$2")
    .replace(/((?::\/\/|%3a%2f%2f)(?:[a-z0-9-]{1,63}\.){0,6}[a-z0-9-]{1,63})\.([a-z][a-z0-9-]{1,23})(?=[:/\s"'<>)}?&%;]|$)/gi, "$1[.]$2");
}
export const hostShown = (host) => host.replace(/\.(?=[^.]*$)/, "[.]");
const DOES = { load: "to download a program", call: "to be called back", test: "a service for testing, to see whether the attack worked", inside: "inside the server's own network", address: "named in the payload" };
const some = (n, one, more) => `${fmt(n)} ${n === 1 ? one : more}`;
const pathOf = (text) => (/^\w+ ([^\s?]{1,200})/.exec(text) || ["", ""])[1];

const COPY = `<button type="button" class="btn copy">Copy, made safe</button>`;
export const PAYLOADS_CSS =
  `.sent{margin:0;padding:.6rem .8rem;border:1px solid var(--edge);border-radius:4px;background:var(--bg);font:inherit;font-size:14.5px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:26rem;overflow:auto}` +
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

export function drawPayloads(groups, { bot = "", marks = null, gangs = [] } = {}) {
  const lead = `<p class="lead">What bots sent, each different thing once, with what it means. Passwords, prompts and personal details are cut out before anything is saved. Press a row to read it.</p>`;
  const where = new Map(gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, g])));
  const row = (g) => {
    const kind = KINDS[g.kind];
    const it = explain({ kind: g.kind, text: g.text, inner: g.inner ? g.inner.text : "", fetches: g.fetches });
    const ips = [...g.ips].sort((a, b) => b[1] - a[1]).map(([ip]) => ip);
    const from = [...new Set(ips.map((ip) => where.get(ip)).filter(Boolean))];
    const lines = [
      ["Sent", `<pre class="sent">${esc(shownSafely(g.text))}</pre>`],
      ["Hidden part, decoded", g.inner ? `<pre class="sent">${esc(shownSafely(g.inner.text))}</pre><p class="under">${esc(g.inner.how.join(", then "))}. Decoded for reading only, nothing was run.${g.inner.more ? " There are more layers, not opened." : ""}</p>` : ""],
      ["What it is", esc(it.is)],
      ["Goes after", it.goes ? esc(it.goes) : `Nothing in particular. The kind of attack fits many products.`],
      ["CVE", it.cves.length ? `${it.cves.length > 1 ? "One of " : ""}${it.cves.map((id) => `<code>${id}</code>`).join(" ")}` : "None matched. No number is shown without a match."],
      ["Would have done", esc(it.did)],
      ["How serious", it.serious ? esc(it.serious) : "Not rated"],
      ["Used in real attacks", it.since ? `Yes, on CISA's list since ${esc(it.since)}` : it.cves.length ? "Not on CISA's list" : ""],
      ["Points to", g.fetches.slice(0, 8).map((f) => `<code>${esc(shownSafely(hostShown(f.host)))}${f.port ? `:${f.port}` : ""}${esc(shownSafely(f.path))}</code> ${DOES[f.role]}`).join("<br>") + (g.fetches.length > 8 ? `<br><span class="faint">and ${fmt(g.fetches.length - 8)} more</span>` : "")],
      ["Here", `Nothing was run.${g.ms ? ` It got a slow answer that says nothing, and lost ${duration(g.ms)}.` : ""}`],
      ["Variants", g.variants > 1 ? `${fmt(g.variants)} that differ only in addresses, numbers or random names` : ""],
      ["Cut out", esc(g.cut.map(([what, n]) => some(n, what, what.endsWith("s") ? what : `${what}s`)).join(", "))],
      ["Technique", `${esc(kind.attck)} in MITRE ATT&amp;CK`],
      ["First seen", when(g.first)],
      ["Campaigns", from.slice(0, 5).map((c) => `<a href="${bot}?campaign=${c.id}">${esc(gangName(c))}</a>`).join(", ")],
      ["From", ips.length ? `<span class="ips">${ips.slice(0, 12).map((ip) => `<span>${addressCell(ip, bot, marks).html}</span>`).join("")}</span>${ips.length > 12 ? `<span class="faint">and ${fmt(ips.length - 12)} more</span>` : ""}` : ""],
    ];
    const aim = it.goes || shownSafely(pathOf(g.text));
    const cells = [
      { html: `<details><summary>${esc(kind.name)}</summary></details>`, sort: kind.name },
      cell(kind.to),
      cell(it.cves.length > 1 ? "several" : it.cves[0] || "–"),
      { html: esc(aim.slice(0, 60)), title: esc(aim) },
      numCell(g.n || 1),
      numCell(ips.length || 1),
      { html: when(g.last), sort: g.last },
    ];
    cells.more = `<div><dl class="facts">${lines.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl>${COPY}</div>`;
    return cells;
  };
  return (
    lead +
    `<div class="grid">` +
    (groups.length
      ? card(
          "Payloads",
          table(
            "payloads",
            "payloads",
            [
              { name: "What was sent" },
              { name: "Trying to" },
              { name: "CVE" },
              { name: "Aimed at" },
              { name: "Times", num: true },
              { name: "Addresses", num: true },
              { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true },
            ],
            groups.map(row)
          ) + note(`A CVE is the public number of a known hole. It is only shown when the payload matches the exploit for it. How serious a hole is comes from the U.S. National Vulnerability Database, and which are used in real attacks from the U.S. agency CISA. Kept for ${PAYLOADS.days} days after it was last sent.`),
          "full"
        )
      : card("Nothing yet", `<p>As soon as a bot sends an attack, a cleaned copy of it is here. Older visits were recorded without one.</p>`, "full")) +
    `</div>`
  );
}

export async function payloads(request, env, ctx) {
  let failure = "";
  const [rows, senders, gangs, badges] = await Promise.all([
    readPayloads(env),
    canQuery(env) ? sql(env, sendersQuery(env)).catch(() => ((failure = "How often each was sent could not be read just now."), [])) : [],
    readDoc(env, KEYS.gangs).then((doc) => normalizeGangs(doc).gangs, () => []),
    readBadges(env).catch(() => null),
  ]);
  const body =
    heading(ctx.session, ctx.base, "payloads") +
    (failure ? `<p class="flash">${failure}</p>` : "") +
    (env.LABYRINTH_DB ? drawPayloads(groupPayloads(rows, senders), { bot: dashboardPages(ctx.base).bot, marks: badges && marksOf(badges), gangs }) : card("Not set up", `<p>Bind a D1 database as <code>LABYRINTH_DB</code>, and what bots send is kept there.</p>`, "full")) +
    `<div id="tip" hidden></div>`;
  const nonce = freshNonce();
  return htmlResponse(page("Labyrinth: payloads", body, { css: REPORT_CSS + GANGS_CSS + PAYLOADS_CSS, script: REPORT_JS + COPY_SENT_JS, nonce }), 200, [secure(nonce)]);
}
