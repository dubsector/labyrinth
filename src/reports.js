// Reports: bots at big hosting companies that asked for files with secrets, with a text the
// owner can send to the company that hosts them. Labyrinth sends nothing by itself.
//
// Hosting companies pass such a text on to their customer, who may be the one behind the
// bot. So it is written for that reader: only plain requests that any website sees, no
// answer and no name of a site, and nothing about how the bot was noticed. What it can say is
// made of our own words, an address, times, a number and paths from the list below. Sites
// with a fake company are left out altogether, and so is every bot that was on one.
import { esc, page, htmlResponse, secure, heading, freshNonce, views, VIEWS_CSS } from "./shell.js";
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, datasetOf, missesOf, dashboardPages, KEYS, onlyHere } from "./store.js";
import { card, note, table, cell, numCell, when, fmt, REPORT_CSS, REPORT_JS } from "./report.js";
import { GANGS_CSS } from "./gangs.js";
import { isCrawler, serviceFor } from "./classify.js";
import { normalizeKnown } from "./known.js";
import { cleanHost, normalizeSites, oneSite } from "./sites-list.js";
import { COPY_JS } from "./share.js";

const DAY = 86400;
// days: how far back it looks, as an address at such a company soon belongs to somebody
// else. least: how many plain requests are worth a report.
export const REPORTS = { days: 3, least: 10, shown: 6, bots: 50, rows: 5000, kept: 200, keep: 90 };
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const num = (value) => Math.max(0, Math.round(Number(value) || 0));

// Who takes reports, by AS number: [name, AS numbers, address of the form, what to know].
export const HOSTS = [
  ["Google Cloud", [396982, 15169], "https://support.google.com/code/contact/compute_engine_report", "Choose Exploit attacks as the type. Google may pass the text on to its customer, but not your name and email."],
  ["AWS", [16509, 14618], "https://aws.amazon.com/forms/report-abuse", "AWS passes the text on to its customer. Use a mail address that does not show your name or your site."],
  ["Microsoft Azure", [8075], "https://msrc.microsoft.com/report/abuse", "Microsoft does not say whether it passes your name on."],
  ["DigitalOcean", [14061], "https://www.digitalocean.com/company/contact/abuse", "DigitalOcean does not say whether it passes your name on."],
  ["OVHcloud", [16276], "https://www.ovhcloud.com/en/abuse/", "OVHcloud wants your full name, and passes the text on to its customer."],
  ["Hetzner", [24940, 212317, 213230], "https://abuse.hetzner.com/issues/new?lang=en", "Hetzner does not say whether it passes your name on."],
];
const hostOf = (asn) => HOSTS.find(([, list]) => list.includes(Number(asn)));

// The only paths a report may name, and the only ones that count for it: what scanners
// ask every website for, and what the text says of them is true for each. Any other could
// be one that only a trap mentions.
const PLAIN = [
  "/.env", "/.env.local", "/.env.production", "/.env.backup", "/.env.old", "/.env.staging", "/.env.dev", "/.env.test", "/.env.bak", "/.env.example", "/.env.save", "/.env.live", "/.env.prod", "/.env.development",
  "/api/.env", "/backend/.env", "/app/.env", "/admin/.env", "/laravel/.env", "/public/.env", "/core/.env", "/web/.env", "/src/.env", "/config/.env",
  "/.git/config", "/.git/HEAD", "/.git/index", "/.git/logs/HEAD", "/.git/packed-refs", "/api/.git/config",
  "/.aws/credentials", "/.aws/config", "/.ssh/id_rsa", "/.npmrc", "/.htpasswd", "/.vscode/sftp.json", "/.DS_Store",
  "/config.json", "/config.js", "/config.php", "/config.yml", "/config.yaml", "/appsettings.json", "/settings.py", "/docker-compose.yml", "/credentials.json", "/secrets.json",
  "/phpinfo.php", "/info.php", "/actuator/env", "/wp-config.php", "/wp-config.php.bak", "/backup.sql", "/dump.sql", "/database.sql", "/backup.zip",
];
const RANK = new Map(PLAIN.map((path, i) => [path, i]));

// ---- who is worth a report ----------------------------------------------------

// Whether a site must stay out of every report: one with a fake company, one that was taken
// off the list, as that may have been one, or one that was not written down.
const outside = (hosts) => (site) => {
  const host = String(site || "").toLowerCase();
  return !host || hosts.some((h) => host === h || host.endsWith(`.${h}`));
};

// rows: { ip, asn, ua, site, path, n, first, last }. leave: the addresses to say nothing
// about. out: whether a site stays out. Each bot is there with the one site it asked most: added
// up, the number would be true for none, and would say that they belong together.
export function findBots(rows, leave, out = () => false) {
  const bots = new Map();
  const known = new Set();
  for (const r of rows) {
    if (isCrawler(r.ua) || serviceFor(r.ua) !== "") known.add(r.ip);
    const host = hostOf(r.asn);
    if (!host || !ADDRESS.test(r.ip || "") || leave.has(r.ip) || out(r.site) || !RANK.has(r.path)) continue;
    const key = `${r.ip} ${oneSite(cleanHost(r.site))}`;
    const b = bots.get(key) || { ip: r.ip, host: host[0], n: 0, first: Infinity, last: 0, paths: new Set() };
    b.n += num(r.n);
    b.first = Math.min(b.first, num(r.first));
    b.last = Math.max(b.last, num(r.last));
    b.paths.add(r.path);
    bots.set(key, b);
  }
  const best = new Map();
  for (const b of bots.values()) if (!known.has(b.ip) && b.n >= REPORTS.least && !(best.has(b.ip) && best.get(b.ip).n >= b.n)) best.set(b.ip, b);
  return [...best.values()]
    .sort((a, b) => b.last - a.last)
    .slice(0, REPORTS.bots)
    .map(({ paths, ...b }) => ({ ...b, paths: [...paths].sort((x, y) => RANK.get(x) - RANK.get(y)) }));
}

const clock = (t) => `${new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
// What goes to the company. Every word that is not ours was checked against a pattern or a
// list above.
export function reportText({ ip, n, first, last, paths }) {
  return [
    "Hello,",
    "",
    "A machine in your network keeps asking my website for files that usually hold passwords and settings. It looks like an automated search for secrets. I did not allow it.",
    "",
    `IP address of that machine: ${ip}`,
    `Seen from: ${clock(first)}`,
    `Seen until: ${clock(last)}`,
    `Number of requests in that time: at least ${n}`,
    "",
    "Among other things it asked for:",
    // Spread over what it asked for, or it would be five times the same file.
    ...paths.filter((_, i) => i % Math.ceil(paths.length / REPORTS.shown) === 0).slice(0, REPORTS.shown).map((path) => `  ${path}`),
    "",
    "Please look into it and stop it.",
    "",
    "Thank you",
  ].join("\n");
}

// What was sent: { v, sent: [{ ip, at, host }] }, the latest first.
export function normalizeReports(doc, now = Infinity) {
  const list = doc && typeof doc === "object" && Array.isArray(doc.sent) ? doc.sent : [];
  return {
    v: 1,
    sent: list
      .filter((s) => s && ADDRESS.test(s.ip || "") && HOSTS.some(([name]) => name === s.host) && (now === Infinity || now - num(s.at) < REPORTS.keep * DAY))
      .slice(0, REPORTS.kept)
      .map((s) => ({ ip: s.ip, at: num(s.at), host: s.host })),
  };
}

// The list of sites as it is stored. One that is damaged throws: without it nobody could tell
// what must stay out. Only none at all is an empty one.
async function readSites(env) {
  const stored = await env.LABYRINTH_KV.get(KEYS.sites);
  if (stored === null || stored === undefined) return normalizeSites(null);
  const doc = JSON.parse(stored);
  if (!doc || doc.v !== 1 || !Array.isArray(doc.sites)) throw new Error("the list of sites is damaged");
  return normalizeSites(doc);
}

// Everything the page needs. Throws when any of it cannot be read.
export async function readReports(env, now = Math.floor(Date.now() / 1000)) {
  const [sites, drafts, knownDoc, sentDoc] = await Promise.all([readSites(env), ...[KEYS.companies, KEYS.known, KEYS.reports].map((key) => readDocForChange(env, key))]);
  const companies = sites.sites.filter((s) => s.daedalus).map((s) => s.host);
  const out = outside([...companies, ...sites.gone, ...Object.keys((drafts && drafts.companies) || {})]);
  const { sent } = normalizeReports(sentDoc, now);
  const t = "toUnixTimestamp(timestamp)";
  // A request is written down when its answer ends, so the time it was held is taken off.
  const asked = `(${t} - double2 / 1000)`;
  const quoted = (list) => list.map((one) => `'${one}'`).join(", ");
  const [rows, again] = await Promise.all([
    // Plain first requests only: none that followed a pointer or used something it was given.
    sql(
      env,
      `SELECT index1 AS ip, blob5 AS asn, blob4 AS ua, blob9 AS site, blob1 AS path, sum(_sample_interval) AS n, min(${asked}) AS first, max(${asked}) AS last FROM ${datasetOf(env)} ` +
        `WHERE ${t} > ${now - REPORTS.days * DAY}${withoutIgnored(env)} AND blob5 IN (${quoted(HOSTS.flatMap(([, list]) => list))}) AND double6 = 0 AND blob19 = '' AND double14 = 0 AND blob1 IN (${quoted(PLAIN)}) ` +
        `GROUP BY ip, asn, ua, site, path ORDER BY last DESC LIMIT ${REPORTS.rows}`
    ),
    sent.length ? sql(env, `SELECT index1 AS ip, max(${t}) AS last FROM ${datasetOf(env)} WHERE index1 IN (${quoted(sent.map((s) => s.ip))})${onlyHere(env)} GROUP BY ip LIMIT ${REPORTS.kept}`) : [],
  ]);
  const known = normalizeKnown(knownDoc).bots.flatMap((b) => Object.keys(b.ips));
  let bots = findBots(rows, new Set([...known, ...sent.map((s) => s.ip)]), out);
  if (bots.length) {
    // Where else each of them was, for as long as anything is kept, also where nothing
    // answered. One that was ever at a fake company is not reported.
    const these = quoted(bots.map((b) => b.ip));
    const been = await Promise.all([[datasetOf(env), "blob9"], [missesOf(env), "blob8"]].map(([from, site]) => sql(env, `SELECT index1 AS ip, ${site} AS site, count() AS n FROM ${from} WHERE index1 IN (${these})${onlyHere(env)} GROUP BY ip, site LIMIT ${REPORTS.rows}`)));
    // More than fit: one could be missing.
    if (been.some((list) => list.length >= REPORTS.rows)) throw new Error("too many to tell apart");
    const there = new Set(been.flat().filter((r) => out(r.site)).map((r) => r.ip));
    bots = bots.filter((b) => !there.has(b.ip));
  }
  const seen = new Map(again.map((r) => [r.ip, num(r.last)]));
  return { bots, sent: sent.map((s) => ({ ...s, last: seen.get(s.ip) || 0 })), companies: companies.length };
}

// ---- the page -------------------------------------------------------------------

export function drawReports(found, { here, token, bot, may = true }) {
  const lead = `<p class="lead">Bots at big hosting companies that searched your sites for secrets in the last ${REPORTS.days} days. Read a report, then send it yourself on the company's own page. The address in it is always the bot's, never yours. Labyrinth sends nothing.</p>`;
  if (!found) return lead + `<div class="grid">${card("Reports", "<p>They could not be read just now. Try again in a moment.</p>", "full")}</div>`;
  const form = (act, ip, label, host = "") => (may ? `<form method="post" action="${here}"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="do" value="${act}"><input type="hidden" name="ip" value="${esc(ip)}"><input type="hidden" name="host" value="${esc(host)}"><button type="submit">${label}</button></form>` : "");
  const link = (ip) => `<a href="${bot}?ip=${encodeURIComponent(ip)}">${esc(ip)}</a>`;
  const row = (b) => {
    const [, , url, about] = HOSTS.find(([name]) => name === b.host);
    const text = reportText(b);
    const cells = [
      { html: `<details><summary>${esc(b.ip)}</summary></details>`, sort: b.ip },
      cell(b.host),
      numCell(b.n),
      cell(b.paths.slice(0, 3).join(", ")),
      { html: when(b.last, "minute"), sort: b.last },
    ];
    cells.more =
      `<div><pre class="sent">${esc(text)}</pre><p class="note">${esc(about)}</p><div class="line">` +
      `<button type="button" class="btn" data-copy="${esc(text)}">Copy the text</button><a class="btn" href="${url}" target="_blank" rel="noopener noreferrer">Open ${esc(b.host)}'s form</a><a class="btn" href="${bot}?ip=${encodeURIComponent(b.ip)}">See what it did</a>${form("sent", b.ip, "I sent it", b.host)}</div></div>`;
    return cells;
  };
  return (
    lead +
    `<div class="grid">` +
    card(
      "Ready to send",
      (found.bots.length
        ? table("reports", "reports", [{ name: "Bot's address" }, { name: "Hosted at" }, { name: "Requests", num: true }, { name: "Asked for", wide: true }, { name: "Last seen", key: "Last seen (UTC)", x: "t", desc: true, sorted: true }], found.bots.map(row))
        : `<p>Nobody right now. A bot is listed once it asked for such files ${REPORTS.least} times.</p>`) +
        note(
          `The company may show the text to its customer, who may be the one behind the bot. So it leaves out your site's name, what your site answered and how the bot was noticed. Whoever runs the bot could still compare the address and the times with their own records. If the company asks you for more, do not mention traps.` +
            (found.companies ? " Bots that were ever at a fake company of yours are not listed." : "")
        ),
      "full"
    ) +
    (found.sent.length
      ? card(
          "Sent",
          table("reported", "reported", [{ name: "Bot's address" }, { name: "Hosted at" }, { name: "Sent", key: "Sent (UTC)", x: "t", desc: true, sorted: true }, { name: "Since then" }, { name: "" }],
            found.sent.map((s) => [{ html: link(s.ip), sort: s.ip }, cell(s.host), { html: when(s.at, "minute"), sort: s.at }, s.last > s.at + 3600 ? { html: `Seen again ${when(s.last, "minute")}`, sort: s.last } : cell("Not seen again"), { html: form("unsent", s.ip, "Undo") }])),
          "full"
        )
      : "") +
    `</div>`
  );
}

export const REPORTS_CSS = `.sent{margin:0;padding:.6rem .8rem;border:1px solid var(--edge);border-radius:4px;background:var(--bg);font:inherit;font-size:14.5px;white-space:pre-wrap;overflow-wrap:anywhere}#reports td .line{flex-wrap:wrap}#reports td .line form,#reported td form{margin:0}`;
export const REPORTS_SCRIPT = REPORT_JS + COPY_JS;

export async function reports(request, env, ctx) {
  const pages = dashboardPages(ctx.base);
  const here = pages.reports;
  const now = Math.floor(Date.now() / 1000);
  let failure = "";
  if (ctx.form) {
    const ip = String(ctx.form.get("ip") || "");
    try {
      const { sent } = normalizeReports(await readDocForChange(env, KEYS.reports), now);
      const left = sent.filter((s) => s.ip !== ip);
      // Not looked up again: it was sent, even if it has left the list since.
      if (ctx.form.get("do") === "sent") {
        const host = String(ctx.form.get("host") || "");
        if (ADDRESS.test(ip) && HOSTS.some(([name]) => name === host)) left.unshift({ ip, at: now, host });
        else failure = "That is not one of the reports.";
      }
      if (!failure) {
        await writeDoc(env, KEYS.reports, { v: 1, sent: left });
        return new Response(null, { status: 303, headers: { location: here, "cache-control": "no-store", "x-robots-tag": "noindex" } });
      }
    } catch {
      failure = "This could not be saved just now. Try again in a moment.";
    }
  }
  const found = canQuery(env) ? await readReports(env, now).catch((err) => void console.log("labyrinth", "reports:", String(err && err.message))) : null;
  const nonce = freshNonce();
  const body = heading(ctx.session, ctx.base, "gangs") + views(ctx.base, "reports", ctx.session.role) + (failure ? `<p class="flash">${esc(failure)}</p>` : "") + drawReports(found, { here, token: ctx.token, bot: pages.bot }) + `<div id="tip" hidden></div>`;
  return htmlResponse(page("Labyrinth: reports", body, { app: ctx.base, css: REPORT_CSS + GANGS_CSS + VIEWS_CSS + REPORTS_CSS, script: REPORTS_SCRIPT, nonce }), failure ? 400 : 200, [secure(nonce, true)]);
}
