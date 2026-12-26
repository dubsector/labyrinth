// A link to one bot, for somebody without a login: the facts about it, at an
// address that cannot be guessed. It stops by itself after some days, or when the
// owner turns it off.
//
// What a visitor gets is a copy that was saved. Somebody opening the page brings
// it up to date when it is some minutes old, and never more often, so that a link
// in many hands costs no more than in one. That reads only what is recorded here.
//
// The copy holds only what the page shows. What is left out (the owner's sites
// and login, which traps caught it, what was planted) is never saved here, so no
// mistake in drawing the page can show it. The score and its panel are those of
// the bot's own page, with what the outside services said. AbuseIPDB's terms ask
// for permission to pass that on, so all of it is off until the owner switches
// it on in the Settings.
import { esc, page, plain, htmlResponse, secure, freshNonce, LOGO, TIME_JS } from "./shell.js";
import { readDoc, readDocForChange, writeDoc, KEYS } from "./store.js";
import { card, when, fmt, duration, REPORT_CSS } from "./report.js";
import { othersPanel, ring, LEVELS } from "./others.js";
import { cleanShodan, cleanAbuse, cleanSans, switchesOf } from "./outside.js";
import { OWN } from "./score.js";
import { BOT_CSS, VERDICT, few, factsNow } from "./bot.js";

export const SHARE = { days: [1, 7, 30], usual: 7, most: 30, paths: 100, minutes: 15 };
const DAY = 86400;
const KEY = /^[0-9a-f]{40}$/;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const num = (value) => Math.max(0, Number(value) || 0);
const word = (value, max = 100) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, max);
const now = () => Math.floor(Date.now() / 1000);

// The rest of the threat score. Links from before it was copied have none.
const FROM = [OWN, "AbuseIPDB", "Shodan", "SANS", "IPsum", "Spamhaus", "Tor", "Others"];
function cleanPanel(p) {
  if (!p || typeof p !== "object") return null;
  const known = (is) => (is === true || is === false ? is : null);
  const list = (names) => (Array.isArray(names) ? names : []).slice(0, 10).map((name) => word(name));
  const on = switchesOf(p.on);
  return {
    reasons: (Array.isArray(p.reasons) ? p.reasons : []).filter((r) => r && FROM.includes(r.from) && ["strong", "medium", "weak"].includes(r.strength)).slice(0, 30).map((r) => ({ from: r.from, text: word(r.text, 200), strength: r.strength })),
    held: p.held === true, city: word(p.city), tor: known(p.tor), drop: known(p.drop),
    open: Math.min(100, num(p.open)), used: p.used === true, known: p.known && Object.hasOwn(VERDICT, p.known.verdict || "") ? { name: word(p.known.name), verdict: p.known.verdict || "" } : null,
    registered: list(p.registered), hosts: list(p.hosts),
    on, shodan: cleanShodan(p.shodan), abuse: cleanAbuse(p.abuse), sans: cleanSans(p.sans), ipsum: Number.isInteger(p.ipsum) ? num(p.ipsum) : null,
  };
}

// Field by field, going in and coming out: nothing else can be in a copy.
function cleanCopy(bot) {
  const b = bot && typeof bot === "object" ? bot : {};
  return {
    ip: ADDRESS.test(b.ip) ? b.ip : "",
    client: word(b.client), network: word(b.network), asn: num(b.asn), country: word(b.country), campaign: word(b.campaign),
    after: (Array.isArray(b.after) ? b.after : []).slice(0, 6).map((a) => word(a, 60)),
    n: num(b.n), ms: num(b.ms), visits: num(b.visits), first: num(b.first), last: num(b.last),
    score: Math.min(100, Math.round(num(b.score))), level: Object.hasOwn(LEVELS, b.level || "") ? b.level : "unknown", says: word(b.says, 80), panel: cleanPanel(b.panel),
    paths: (Array.isArray(b.paths) ? b.paths : []).slice(0, SHARE.paths).map((p) => ({ path: word(p.path, 160), n: num(p.n), last: num(p.last) })),
    more: b.more === true,
  };
}
// Off until the owner switches it on. Where links were made before there was a
// switch, it is on until the owner chooses.
export const sharingOn = (switches, links) => (switches && typeof switches.share === "boolean" ? switches.share : links.length > 0);
// The links that still work, the newest first.
export function normalizeShares(doc, at = now()) {
  const list = doc && doc.v === 1 && Array.isArray(doc.links) ? doc.links : [];
  return list.filter((l) => l && KEY.test(l.key) && num(l.until) > at && l.bot && ADDRESS.test(l.bot.ip)).slice(0, SHARE.most).map((l) => ({ key: l.key, at: num(l.at), until: num(l.until), bot: cleanCopy(l.bot) }));
}
// The list says which links there are, and only the owner changes it. What each
// shows is in a document of its own, so that bringing one up to date can never
// bring back a link that was turned off meanwhile.
const copyOf = (key) => `${KEYS.shares}/${key}`;
// KV throws all of it away by itself once it has run out.
const save = (env, links, at) => writeDoc(env, KEYS.shares, { v: 1, links }, { expirationTtl: Math.max(60, ...links.map((l) => l.until - at)) });

// Both return what is wrong, or "".
export async function shareBot(env, bot, days, { at = now(), email = "" } = {}) {
  const long = Number(days);
  if (!SHARE.days.includes(long)) return "A link can last 1, 7 or 30 days.";
  const links = normalizeShares(await readDocForChange(env, KEYS.shares), at);
  if (links.length >= SHARE.most) return `There are already ${SHARE.most} shared links. Turn one off in the Settings first.`;
  const key = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, "0")).join("");
  // Whoever shares is kept out of the page, also when it is brought up to date.
  if (email) {
    const had = await readDocForChange(env, KEYS.sharer);
    await writeDoc(env, KEYS.sharer, { v: 1, emails: [...new Set([word(email), ...((had && had.emails) || [])])].slice(0, 5) }, { expirationTtl: 32 * DAY });
  }
  await writeDoc(env, copyOf(key), { v: 2, updated: at, checked: at, bot: cleanCopy(bot) }, { expirationTtl: long * DAY });
  await save(env, [{ key, at, until: at + long * DAY, bot: { ip: bot.ip } }, ...links], at);
  return "";
}
export async function stopSharing(env, key, at = now()) {
  const links = normalizeShares(await readDocForChange(env, KEYS.shares), at);
  const left = links.filter((l) => l.key !== key);
  if (left.length === links.length) return "";
  await save(env, left, at);
  await writeDoc(env, copyOf(key), null, { expirationTtl: 60 });
  return "";
}

// When this copy of the Worker last tried, so that a fault is not tried again at
// every visit.
const tried = new Map();
// The copy to show: { updated, bot }, brought up to date if it is time, or null.
async function latest(env, link, host, links, at = now()) {
  const doc = await readDoc(env, copyOf(link.key));
  // Links from before 0.20.0 have theirs in the list.
  const had = doc && doc.v >= 1 && doc.bot && doc.bot.ip === link.bot.ip ? { updated: num(doc.updated), checked: num(doc.checked), bot: cleanCopy(doc.bot) } : link.bot.n ? { updated: link.at, checked: link.at, bot: link.bot } : null;
  // The more links, the less often each: KV has only so many writes a day.
  // One from before 0.22.0 lacks what the panel is drawn from now.
  if (had && doc && doc.v === 2 && at - had.checked < Math.max(SHARE.minutes, links * 2) * 60) return had;
  if (at - (tried.get(link.key) || 0) < 300) return had;
  // Without knowing who shared it, their name could not be kept out.
  if (!(await readDoc(env, KEYS.sharer)) && !String(env.LABYRINTH_ALLOWED_EMAILS || "").trim()) return had;
  if (tried.size > 500) tried.clear();
  tried.set(link.key, at);
  let timer;
  try {
    const bot = await Promise.race([factsNow(env, link.bot.ip, { host }), new Promise((_, no) => (timer = setTimeout(() => no(new Error("took too long")), 8000)))]);
    // The host name is asked for only when the owner looks.
    if (bot && had && had.bot.panel) bot.panel.hosts = had.bot.panel.hosts;
    // Nothing left in the records: the last copy stays.
    const fresh = bot ? { updated: at, checked: at, bot: cleanCopy(bot) } : had && { ...had, checked: at };
    if (fresh) await writeDoc(env, copyOf(link.key), { v: 2, ...fresh }, { expirationTtl: Math.max(60, link.until - at) });
    return fresh;
  } catch (err) {
    console.log("labyrinth", "shared page not brought up to date:", String(err && err.message));
    return had;
  } finally {
    clearTimeout(timer);
  }
}

// ---- what must not be in a path that is shown ---------------------------------------

const bare = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
function decoded(path) {
  let out = String(path);
  for (let i = 0; i < 3; i++) {
    try {
      out = decodeURIComponent(out);
    } catch {
      break;
    }
  }
  return out;
}
// Bots try a site's own name as a file name ("/example.com.zip"), so a path that
// holds any of these words is left out. Rather one too many than one too few.
export function ownWords({ hosts = [], names = [], emails = [], addresses = [] }) {
  const words = new Set();
  const add = (value) => bare(value).length > 3 && words.add(bare(value));
  for (const host of hosts) {
    add(host);
    for (const label of String(host).split(".").slice(0, -1)) add(label);
  }
  for (const email of emails) for (const part of [email, ...String(email).split("@")]) add(part);
  for (const name of [...names, ...addresses]) add(name);
  return [...words];
}
export const mentions = (value, words) => {
  const inside = [bare(value), bare(decoded(value))];
  return words.some((w) => inside.some((text) => text.includes(w)));
};

// The paths a bot came up with by itself. What it was led to is left out: an
// address that was planted, and whatever lies in a folder made up for it.
export function ownPaths(steps, words, more = false) {
  const led = new Set(steps.filter((s) => num(s.lure) || /\{t\}/.test(s.path) || s.kind === "company" || s.kind === "note").map((s) => String(s.path)));
  const folders = steps.filter((s) => s.kind === "index" && /^\/.+\/$/.test(s.path)).map((s) => String(s.path));
  const paths = new Map();
  for (const s of steps) {
    const path = String(s.path || "");
    if (!path || led.has(path) || folders.some((f) => path !== f && path.startsWith(f)) || mentions(path, words)) continue;
    const had = paths.get(path) || { path, n: 0, last: 0 };
    paths.set(path, { path, n: had.n + (num(s.n) || 1), last: Math.max(had.last, num(s.last) || num(s.t)) });
  }
  const all = [...paths.values()].sort((a, b) => b.last - a.last);
  return { paths: all.slice(0, SHARE.paths), more: more || all.length > SHARE.paths };
}

// ---- the owner's side ------------------------------------------------------------------

const input = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
export const linkOf = (origin, pages, link) => `${origin}${pages.share}/${link.key}`;
export const copyButton = (address, main = false) => `<button type="button" class="btn${main ? " main" : ""}" data-copy="${esc(address)}">Copy link</button>`;

// The button on a bot's page: makes a link, or shows the one there is. made: it
// was made just now, so the menu is open with the link ready to copy.
export function shareMenu({ link, origin, pages, ip, token, failure = "", made = false }) {
  const form = (fields, inner) => `<form method="post" action="${pages.bot}">${input("token", token)}${input("ip", ip)}${fields}${inner}</form>`;
  const inner = link
    ? `<input class="address" type="text" readonly aria-label="The link" value="${esc(linkOf(origin, pages, link))}">${copyButton(linkOf(origin, pages, link), true)}<p>Anybody with this link sees the facts about this bot, kept up to date. It stops ${when(link.until, "minute")}.</p><p><a href="${esc(linkOf(origin, pages, link))}" target="_blank" rel="noopener">Open the shared page</a></p>${form(input("do", "unshare") + input("key", link.key), `<button type="submit" class="btn" data-busy="Turning it off...">Turn off</button>`)}`
    : made
    ? `<p>The link is made, and takes a moment to show up here.</p><a class="btn" href="${pages.bot}?ip=${encodeURIComponent(ip)}&amp;done=shared">Show it</a>`
    : form(
        input("do", "share"),
        `<p>Makes a link to a page with the facts about this bot, which keeps itself up to date. Whoever has the link needs no login. Your sites and your traps are not in it.</p>${failure ? `<p class="person" role="alert">${esc(failure)}</p>` : ""}` +
          `<label>Stops after <select name="days">${SHARE.days.map((d) => `<option value="${d}"${d === SHARE.usual ? " selected" : ""}>${d === 1 ? "1 day" : `${d} days`}</option>`).join("")}</select></label><button type="submit" class="btn" data-busy="Making the link...">Make the link</button>`
      );
  return `<details class="columns share"${failure || made ? " open" : ""}><summary class="btn">${link ? "Shared" : "Share"}</summary><div>${inner}</div></details>`;
}

export const COPY_JS = String.raw`
// The menu is open because a link was just made. A reload finds it shut.
if (new URLSearchParams(location.search).get("done") === "shared" && document.querySelector(".share .address")) {
  const plain = new URL(location.href);
  plain.searchParams.delete("done");
  history.replaceState(null, "", plain);
  document.querySelector(".share button[data-copy]").focus();
}
for (const box of document.querySelectorAll(".address")) box.addEventListener("focus", () => box.select());
for (const button of document.querySelectorAll("button[data-copy]")) {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(button.dataset.copy); button.textContent = "Copied"; }
    catch { prompt("Copy this link:", button.dataset.copy); }
    setTimeout(() => { button.textContent = label; }, 2000);
  });
}
`;

// ---- the page anybody with the link sees -------------------------------------------------

const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const list = (rows) => `<dl class="facts">${rows.filter(([, html]) => html).map(([name, html]) => `<dt>${name}</dt><dd>${html}</dd>`).join("")}</dl>`;

const summary = (b) => `${b.client || "A bot"}${b.network ? `, from ${b.network}` : ""}${b.country ? ` in ${b.country}` : ""}`;
export const aboutShared = ({ bot: b }) => `${summary(b)}. It lost ${duration(b.ms)} in a trap over ${times(b.n, "request", "requests")}.`;

const MAYBE = "<p class=\"note\">This address did this. Whoever owns it may not know: the computer may be hacked, or shared by many.</p>";
// The panel of the bot's own page, or the score alone for a link from before.
function threat(b) {
  const p = b.panel;
  if (!p) return `<div class="rated ${b.level}"><div class="scored">${ring(b)}<span class="say"><span class="level">${LEVELS[b.level]}</span>${b.says ? `<strong>${esc(b.says)}</strong>` : ""}</span></div></div><div class="sources">${MAYBE}<a href="https://www.abuseipdb.com/check/${encodeURIComponent(b.ip)}" target="_blank" rel="noopener noreferrer">Look it up on AbuseIPDB</a></div>`;
  return othersPanel({
    ip: b.ip, who: { network: b.network, city: p.city, country: b.country, asn: b.asn, registered: few(p.registered), hosts: p.hosts },
    mark: (p.tor ? 1 : 0) | (p.drop ? 2 : 0), listed: (bit) => (bit === 1 ? p.tor : p.drop), known: p.known, verdictWord: p.known ? VERDICT[p.known.verdict] : "",
    on: p.on, said: { shodan: p.shodan, abuse: p.abuse, sans: p.sans }, ipsum: p.ipsum, used: p.used,
    rated: { score: b.score, level: b.level, reasons: p.reasons, held: p.held, open: p.open },
  }) + MAYBE;
}

export function drawShared({ updated, until, bot: b }) {
  return (
    `<header class="top"><h1 class="brand">${LOGO}Labyrinth</h1><p class="who"><span>Shared page</span></p></header>` +
    `<div class="whois"><h2>${esc(b.ip)}</h2></div>` +
    `<p class="card sum">${esc(summary(b))}. It went looking for things that should not be on a website, and lost <b class="big-word">${duration(b.ms)}</b> in a trap over ${times(b.n, "request", "requests")}.</p>` +
    `<div class="grid two">` +
    card("What it did", list([
      ["Time wasted", duration(b.ms)],
      ["Requests", `${fmt(b.n)} in ${times(b.visits, "visit", "visits")}`],
      ["Seen", b.first ? `${when(b.first)} to ${when(b.last)}` : ""],
      ["Went after", b.after.map(esc).join(", ")],
      ["Provider", `${esc(b.network)}${b.asn ? ` (AS${b.asn})` : ""}`],
      ["Country", esc(b.country)],
      ["Campaign", esc(b.campaign)],
    ])) +
    card("Threat score",
      threat(b)
    ) +
    `</div>` +
    card("What it asked for",
      b.paths.length
        ? `<div class="scroll"><table><thead><tr><th>Path</th><th class="num">Times</th><th>Last</th></tr></thead><tbody>${b.paths.map((p) => `<tr><td class="wide"><code>${esc(p.path)}</code></td><td class="num">${fmt(p.n)}</td><td>${when(p.last)}</td></tr>`).join("")}</tbody></table></div>${b.more ? `<p class="note">The latest ones, not all of them.</p>` : ""}`
        : `<p class="empty">Nothing that can be shown here.</p>`,
      "full") +
    `<p class="note">Last updated ${when(updated)}. This page keeps itself up to date until ${when(until)}, when the link stops.</p>`
  );
}
export const SHARED_CSS = `.scored{display:flex;align-items:center;gap:1.25rem}`;

// A link that never was, one that ran out and one that was turned off get the
// same answer. Nobody is asked who they are, and nothing is told about it.
export async function shared(request, env, key) {
  const links = KEY.test(key) ? normalizeShares(await readDoc(env, KEYS.shares)) : [];
  // If the switch cannot be read, it counts as off.
  const on = links.length > 0 && (await readDocForChange(env, KEYS.outside).then((switches) => sharingOn(switches, links), () => false));
  const link = on && links.find((l) => l.key === key);
  const copy = link && (await latest(env, link, new URL(request.url).hostname, links.length));
  const nonce = freshNonce();
  const res = copy
    ? htmlResponse(page(`Labyrinth: ${link.bot.ip}`, drawShared({ ...copy, until: link.until }), { css: REPORT_CSS + BOT_CSS + SHARED_CSS, script: TIME_JS, nonce, about: aboutShared(copy) }), 200, [secure(nonce)])
    : htmlResponse(plain("There is nothing here. The link may be wrong, or it has stopped working."), 404);
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  return res;
}
