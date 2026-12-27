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
// mistake in drawing the page can show it. Apart from that it is the bot's own
// page, drawn by the same code (drawModel in bot.js), with what the outside
// services said. AbuseIPDB's terms ask
// for permission to pass that on, so all of it is off until the owner switches
// it on in the Settings.
import { sha256, utf8 } from "./hmac.js";
import { esc, page, plain, htmlResponse, secure, freshNonce, LOGO } from "./shell.js";
import { readDoc, readDocForChange, writeDoc, KEYS } from "./store.js";
import { when, REPORT_CSS, REPORT_JS } from "./report.js";
import { LEVELS } from "./others.js";
import { cleanShodan, cleanAbuse, switchesOf } from "./outside.js";
import { OWN } from "./score.js";
import { UNSAID } from "./classify.js";
import { BOT_CSS, BOT_LIMITS, VERDICT, drawModel, aboutBot, factsNow } from "./bot.js";

export const SHARE = { days: [1, 7, 30], usual: 7, most: 30, minutes: 15 };
const DAY = 86400;
const KEY = /^[0-9a-f]{40}$/;
const ADDRESS = /^[0-9a-f:.]{3,45}$/;
const num = (value) => Math.max(0, Number(value) || 0);
const word = (value, max = 100) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, max);
const now = () => Math.floor(Date.now() / 1000);

const FROM = [OWN, "AbuseIPDB", "Shodan", "IPsum", "Spamhaus", "Tor"];
const list = (names, most = 20) => (Array.isArray(names) ? names : []).slice(0, most).map((name) => word(name)).filter(Boolean);
const known = (is) => (is === true || is === false ? is : null);
const part = (value) => (value && typeof value === "object" ? value : {});
// What was sent, as factsToShare leaves it: "POST||login refused".
const SENT = /^[A-Z]{1,10}\|\|((login refused|break-in [\w .:/()-]{1,60})(,|$))*$/;

// Field by field, going in and coming out: nothing else can be in a copy.
export function cleanCopy(bot) {
  const b = part(bot);
  const t = part(b.totals);
  const p = part(b.panel);
  const r = part(p.rated);
  const what = part(b.what);
  return {
    ip: ADDRESS.test(b.ip) ? b.ip : "",
    clients: list(b.clients), networks: list(b.networks), countries: list(b.countries), cities: list(b.cities), registered: list(b.registered), after: list(b.after).filter((what) => !UNSAID.has(what)), traps: [],
    asn: num(b.asn), campaign: word(b.campaign), person: b.person === true, twins: num(b.twins), mark: num(b.mark) & 3,
    known: b.known && Object.hasOwn(VERDICT, b.known.verdict || "") ? { name: word(b.known.name), kind: word(b.known.kind), role: word(b.known.role), given: word(b.known.given), verdict: b.known.verdict || "" } : null,
    what: what.label && /^https:\/\//.test(what.url) ? { label: word(what.label), what: word(what.what, 400), url: word(what.url, 400) } : null,
    totals: { n: num(t.n), ms: num(t.ms), stayed: num(t.stayed), timed: num(t.timed), longest: num(t.longest), first: num(t.first), last: num(t.last) },
    steps: (Array.isArray(b.steps) ? b.steps : []).slice(0, BOT_LIMITS.steps).map((s) => ({ t: num(s.t), ms: num(s.ms), stayed: num(s.stayed), ...(s.hidden === true || !s.path ? { hidden: true } : { path: word(s.path, 300), sent: SENT.test(s.sent) ? s.sent : "" }) })),
    panel: {
      rated: {
        score: Math.min(100, Math.round(num(r.score))), level: Object.hasOwn(LEVELS, r.level || "") ? r.level : "unknown", held: r.held === true, open: Math.min(100, num(r.open)),
        reasons: (Array.isArray(r.reasons) ? r.reasons : []).filter((one) => one && FROM.includes(one.from) && ["strong", "medium", "weak"].includes(one.strength)).slice(0, 30).map((one) => ({ from: one.from, text: word(one.text, 200), strength: one.strength })),
      },
      used: p.used === true, tor: known(p.tor), drop: known(p.drop), hosts: list(p.hosts), on: switchesOf(p.on),
      said: p.said ? { shodan: cleanShodan(p.said.shodan), abuse: cleanAbuse(p.said.abuse) } : null, ipsum: Number.isInteger(p.ipsum) ? num(p.ipsum) : null,
    },
  };
}
// Who made a link, as a fingerprint: enough for them to turn it off again, and no
// address in the list.
export const makerOf = (email) => (email ? [...sha256(utf8(`shared by|${String(email).toLowerCase()}`)).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("") : "");

// Off until the owner switches it on. Where links were made before there was a
// switch, it is on until the owner chooses.
export const sharingOn = (switches, links) => (switches && typeof switches.share === "boolean" ? switches.share : links.length > 0);
// The links that still work, the newest first.
export function normalizeShares(doc, at = now()) {
  const list = doc && doc.v === 1 && Array.isArray(doc.links) ? doc.links : [];
  return list.filter((l) => l && KEY.test(l.key) && num(l.until) > at && l.bot && ADDRESS.test(l.bot.ip)).slice(0, SHARE.most).map((l) => ({ key: l.key, at: num(l.at), until: num(l.until), by: /^[0-9a-f]{16}$/.test(l.by) ? l.by : "", bot: { ip: l.bot.ip } }));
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
    await writeDoc(env, KEYS.sharer, { v: 1, emails: [...new Set([word(email), ...((had && had.emails) || [])])].slice(0, 40) }, { expirationTtl: 32 * DAY });
  }
  await writeDoc(env, copyOf(key), { v: 3, updated: at, checked: at, bot: cleanCopy(bot) }, { expirationTtl: long * DAY });
  await save(env, [{ key, at, until: at + long * DAY, by: makerOf(email), bot: { ip: bot.ip } }, ...links], at);
  return "";
}
// All links of somebody who is no longer here, or may not share any more.
export async function stopTheirs(env, email, at = now()) {
  const links = normalizeShares(await readDocForChange(env, KEYS.shares), at);
  const theirs = links.filter((l) => l.by && l.by === makerOf(email));
  if (!theirs.length) return "";
  await save(env, links.filter((l) => !theirs.includes(l)), at);
  for (const l of theirs) await writeDoc(env, copyOf(l.key), null, { expirationTtl: 60 });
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
  // A copy from before 0.22.0 is of another page, so it is made anew.
  const had = doc && doc.v === 3 && doc.bot && doc.bot.ip === link.bot.ip ? { updated: num(doc.updated), checked: num(doc.checked), bot: cleanCopy(doc.bot) } : null;
  // The more links, the less often each: KV has only so many writes a day.
  if (had && at - had.checked < Math.max(SHARE.minutes, links * 2) * 60) return had;
  if (at - (tried.get(link.key) || 0) < 300) return had;
  // Without knowing who shared it, their name could not be kept out.
  if (!(await readDoc(env, KEYS.sharer)) && !String(env.LABYRINTH_ALLOWED_EMAILS || "").trim()) return had;
  if (tried.size > 500) tried.clear();
  tried.set(link.key, at);
  let timer;
  try {
    const bot = await Promise.race([factsNow(env, link.bot.ip, { host, hosts: had ? had.bot.panel.hosts : [] }), new Promise((_, no) => (timer = setTimeout(() => no(new Error("took too long")), 8000)))]);
    // Nothing left in the records: the last copy stays.
    const fresh = bot ? { updated: at, checked: at, bot: cleanCopy(bot) } : had && { ...had, checked: at };
    if (fresh) await writeDoc(env, copyOf(link.key), { v: 3, ...fresh }, { expirationTtl: Math.max(60, link.until - at) });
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

// Whether a bot was led to a path rather than coming up with it by itself: an
// address that was planted, and whatever lies in a folder made up for it.
export function ledTo(steps) {
  const led = new Set(steps.filter((s) => num(s.lure) || /\{t\}/.test(s.path) || s.kind === "company" || s.kind === "trail" || s.kind === "note").map((s) => String(s.path)));
  // Nobody comes up with the inside of a made-up company either (signin.js, jobs.js).
  const inside = /^\/sso\/(home|verify)$|\/staff-backup-codes\.txt$|^\/api\/v\d+\/(admin\/)?export\/|^\/api\/v\d+\/admin\/export$|^\/git\/|\.git\/objects\//;
  const folders = [...new Set(steps.filter((s) => s.kind === "index" && /^\/.+\/$/.test(s.path)).map((s) => String(s.path)))];
  return ({ path }) => led.has(String(path)) || inside.test(String(path)) || folders.some((f) => path !== f && String(path).startsWith(f));
}

// ---- the owner's side ------------------------------------------------------------------

const input = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
export const linkOf = (origin, pages, link) => `${origin}${pages.share}/${link.key}`;
export const copyButton = (address, main = false) => `<button type="button" class="btn${main ? " main" : ""}" data-copy="${esc(address)}">Copy link</button>`;

// The button on a bot's page: makes a link, or shows the one there is. made: it
// was made just now, so the menu is open with the link ready to copy.
export function shareMenu({ link, origin, pages, ip, token, failure = "", made = false, stop = true }) {
  const form = (fields, inner) => `<form method="post" action="${pages.bot}">${input("token", token)}${input("ip", ip)}${fields}${inner}</form>`;
  const inner = link
    ? `<input class="address" type="text" readonly aria-label="The link" value="${esc(linkOf(origin, pages, link))}">${copyButton(linkOf(origin, pages, link), true)}<p>${stop ? "" : "Somebody else of the team made this link. "}Anybody with it sees the facts about this bot, kept up to date. It stops ${when(link.until, "minute")}.</p><p><a href="${esc(linkOf(origin, pages, link))}" target="_blank" rel="noopener">Open the shared page</a></p>${!stop ? "" : form(input("do", "unshare") + input("key", link.key), `<button type="submit" class="btn" data-busy="Turning it off...">Turn off</button>`)}`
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

export const aboutShared = ({ bot }) => aboutBot(bot);
export const drawShared = ({ updated, until, bot }) =>
  `<header class="top"><h1 class="brand">${LOGO}Labyrinth</h1><p class="who"><span>Shared page</span></p></header>` + drawModel(bot, { shared: { updated, until } });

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
    ? htmlResponse(page(`Labyrinth: ${link.bot.ip}`, drawShared({ ...copy, until: link.until }), { css: REPORT_CSS + BOT_CSS, script: REPORT_JS, nonce, about: aboutShared(copy) }), 200, [secure(nonce)])
    : htmlResponse(plain("There is nothing here. The link may be wrong, or it has stopped working."), 404);
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  return res;
}
