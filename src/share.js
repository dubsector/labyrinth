// A link to one bot, for somebody without a login: a frozen copy of a few facts
// at an address that cannot be guessed. It stops by itself after some days, or
// when the owner turns it off.
//
// The copy holds only what the page shows. What is left out (the owner's sites
// and login, which traps caught it, what was planted, what other services
// said) is never saved here, so no mistake in drawing the page can show it. The
// score is the one from the bot's own page: what others said counts in it, and
// is not told.
import { esc, page, plain, htmlResponse, secure, freshNonce, LOGO, TIME_JS } from "./shell.js";
import { readDoc, readDocForChange, writeDoc, KEYS } from "./store.js";
import { card, when, fmt, duration, REPORT_CSS } from "./report.js";
import { ring, LEVELS } from "./others.js";
import { BOT_CSS } from "./bot.js";

export const SHARE = { days: [1, 7, 30], usual: 7, most: 30, paths: 25 };
const DAY = 86400;
const KEY = /^[0-9a-f]{40}$/;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const num = (value) => Math.max(0, Number(value) || 0);
const word = (value, max = 100) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, max);
const now = () => Math.floor(Date.now() / 1000);

// Field by field, going in and coming out: nothing else can be in a copy.
function cleanCopy(bot) {
  const b = bot && typeof bot === "object" ? bot : {};
  return {
    ip: ADDRESS.test(b.ip) ? b.ip : "",
    client: word(b.client), network: word(b.network), asn: num(b.asn), country: word(b.country), campaign: word(b.campaign),
    after: (Array.isArray(b.after) ? b.after : []).slice(0, 6).map((a) => word(a, 60)),
    n: num(b.n), ms: num(b.ms), visits: num(b.visits), first: num(b.first), last: num(b.last),
    score: Math.min(100, Math.round(num(b.score))), level: Object.hasOwn(LEVELS, b.level || "") ? b.level : "unknown", says: word(b.says, 80),
    paths: (Array.isArray(b.paths) ? b.paths : []).slice(0, SHARE.paths).map((p) => ({ path: word(p.path, 160), n: num(p.n), last: num(p.last) })),
  };
}
// The links that still work, the newest first.
export function normalizeShares(doc, at = now()) {
  const list = doc && doc.v === 1 && Array.isArray(doc.links) ? doc.links : [];
  return list.filter((l) => l && KEY.test(l.key) && num(l.until) > at && l.bot && ADDRESS.test(l.bot.ip)).slice(0, SHARE.most).map((l) => ({ key: l.key, at: num(l.at), until: num(l.until), bot: cleanCopy(l.bot) }));
}
// KV throws the copies away by itself once the last of them has run out.
const save = (env, links, at) => writeDoc(env, KEYS.shares, { v: 1, links }, { expirationTtl: Math.max(60, ...links.map((l) => l.until - at)) });

// Both return what is wrong, or "".
export async function shareBot(env, bot, days, at = now()) {
  const long = Number(days);
  if (!SHARE.days.includes(long)) return "A link can last 1, 7 or 30 days.";
  const links = normalizeShares(await readDocForChange(env, KEYS.shares), at);
  if (links.length >= SHARE.most) return `There are already ${SHARE.most} shared links. Turn one off in the Settings first.`;
  const key = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await save(env, [{ key, at, until: at + long * DAY, bot: cleanCopy(bot) }, ...links], at);
  return "";
}
export async function stopSharing(env, key, at = now()) {
  const links = normalizeShares(await readDocForChange(env, KEYS.shares), at);
  const left = links.filter((l) => l.key !== key);
  if (left.length < links.length) await save(env, left, at);
  return "";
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
export function ownPaths(steps, words) {
  const led = new Set(steps.filter((s) => num(s.lure) || /\{t\}/.test(s.path) || s.kind === "company" || s.kind === "note").map((s) => String(s.path)));
  const folders = steps.filter((s) => s.kind === "index" && /^\/.+\/$/.test(s.path)).map((s) => String(s.path));
  const paths = new Map();
  for (const s of steps) {
    const path = String(s.path || "");
    if (!path || led.has(path) || folders.some((f) => path !== f && path.startsWith(f)) || mentions(path, words)) continue;
    const had = paths.get(path) || { path, n: 0, last: 0 };
    paths.set(path, { path, n: had.n + 1, last: Math.max(had.last, num(s.t)) });
  }
  return [...paths.values()].sort((a, b) => b.last - a.last).slice(0, SHARE.paths);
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
    ? `<input class="address" type="text" readonly aria-label="The link" value="${esc(linkOf(origin, pages, link))}">${copyButton(linkOf(origin, pages, link), true)}<p>Anybody with this link sees a copy of a few facts, made ${when(link.at, "minute")}. It stops ${when(link.until, "minute")}.</p><p><a href="${esc(linkOf(origin, pages, link))}" target="_blank" rel="noopener">Open the shared page</a></p>${form(input("do", "unshare") + input("key", link.key), `<button type="submit" class="btn" data-busy="Turning it off...">Turn off</button>`)}`
    : made
    ? `<p>The link is made, and takes a moment to show up here.</p><a class="btn" href="${pages.bot}?ip=${encodeURIComponent(ip)}&amp;done=shared">Show it</a>`
    : form(
        input("do", "share"),
        `<p>Makes a link to a copy of a few facts about this bot. Whoever has the link needs no login. Your sites, your traps and what other services said are not in it, only the score.</p>${failure ? `<p class="person" role="alert">${esc(failure)}</p>` : ""}` +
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

export function drawShared({ at, until, bot: b }) {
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
      `<div class="rated ${b.level}"><div class="scored">${ring(b)}<span class="say"><span class="level">${LEVELS[b.level]}</span>${b.says ? `<strong>${esc(b.says)}</strong>` : ""}</span></div></div>` +
        `<div class="sources"><p class="note">This address did this. Whoever owns it may not know: the computer may be hacked, or shared by many.</p><a href="https://www.abuseipdb.com/check/${encodeURIComponent(b.ip)}" target="_blank" rel="noopener noreferrer">Look it up on AbuseIPDB</a></div>`
    ) +
    `</div>` +
    card("What it asked for",
      b.paths.length
        ? `<div class="scroll"><table><thead><tr><th>Path</th><th class="num">Times</th><th>Last</th></tr></thead><tbody>${b.paths.map((p) => `<tr><td class="wide"><code>${esc(p.path)}</code></td><td class="num">${fmt(p.n)}</td><td>${when(p.last)}</td></tr>`).join("")}</tbody></table></div><p class="note">The latest ones, not all of them.</p>`
        : `<p class="empty">Nothing that can be shown here.</p>`,
      "full") +
    `<p class="note">A copy made ${when(at)}. It does not change, and this link stops ${when(until)}.</p>`
  );
}
export const SHARED_CSS = `.scored{display:flex;align-items:center;gap:1.25rem}`;

// A link that never was, one that ran out and one that was turned off get the
// same answer. Nobody is asked who they are, and nothing is told about it.
export async function shared(request, env, key) {
  const link = KEY.test(key) ? normalizeShares(await readDoc(env, KEYS.shares)).find((l) => l.key === key) : null;
  const nonce = freshNonce();
  const res = link
    ? htmlResponse(page(`Labyrinth: ${link.bot.ip}`, drawShared(link), { css: REPORT_CSS + BOT_CSS + SHARED_CSS, script: TIME_JS, nonce, about: aboutShared(link) }), 200, [secure(nonce)])
    : htmlResponse(plain("There is nothing here. The link may be wrong, or it has stopped working."), 404);
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  return res;
}
