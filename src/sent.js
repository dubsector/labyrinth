// Requests that send something: a POST to /mcp, a chat request, a login. The
// rest of the trap only knows GET, and by the time the site has said "not
// found" the body of a POST is gone. So a copy has to be taken before the site
// is asked, and this file decides when that is allowed and keeps it small.
//
// Almost nothing qualifies. A request is looked at only when its path is one
// that a family below claims, it is short and says how long it is, and nothing
// about it looks like a real sender: a payment or webhook service, or a page
// of the site itself. Everything else reaches the site exactly as it came,
// without a copy ever being made. And whatever the site answers with, other
// than a 404, is the answer.

import { exchangeReply, EXCHANGE_SENDS } from "./exchange.js";
import { partOf } from "./sites-list.js";
import { has, isCompanyHost } from "./world.js";
import { exploitOf, exploitDecoy, SERVER_ACTION } from "./exploits.js";
import { KINDS, kindIn } from "./attacks.js";
import { turnWorld, wordpressDecoy } from "./decoys.js";
import { valueOf } from "./places.js";
import { graphqlReply, GRAPHQL_PATHS } from "./graphql.js";
import { gqlReply } from "./more-names.js";
import { apiReply, apiImport, API_SENDS } from "./api.js";
import { assistAnswer, ASSIST_SENDS, portalReply, portalImport, PORTAL_SENDS } from "./portal.js";
import { PORTAL_BOX } from "./fetch-box.js";
import { signinReply, SIGNIN_SENDS } from "./signin.js";
import { askReply, ASK_SENDS } from "./ask.js";
import { isViteHost, viteReply, VITE_SENDS } from "./vite.js";
import { shellAt, shellDecoy } from "./command-line.js";
import { mcpReply, modelReply, loginReply, MODEL_PATHS, LOGIN_PATHS } from "./replies.js";

// What is trapped, one entry a kind of server being played:
//   { name, path: RegExp, only(url, request), answer(sent, ctx) }
// `path` is matched against the lowercased path, and `only`, where there is
// one, has the last word. `answer` gets what
// readSent() made of the request and gives a decoy as decoys.js makes them
// ({ kind, type, body } and, if needed, status and headers), or null.
const SESSION = /^[0-9a-f]{16}$/;
// An attack like any other, where the module it is sent to is not there.
function attackReply(sent, ctx) {
  const attack = exploitOf(ctx.request, ctx.url) || (kindIn(sent.text) && KINDS[kindIn(sent.text)].name);
  return attack ? { ...exploitDecoy(attack), family: "exploit" } : null;
}
// A command for the page on the old server of a made-up company (command-line.js).
// Where that is switched off, it is an attack like any other.
function shellReply(sent, ctx) {
  if (ctx.visit && ctx.visit.part === "shell") return shellDecoy(ctx.url, ctx.visit, { text: sent.text, secret: ctx.secret, host: ctx.host.toLowerCase().replace(/^www\./, ""), names: ctx.names, planting: ctx.planting, manner: ctx.manner });
  return attackReply(sent, ctx);
}
// A message for the support chat (portal.js).
const assistReply = (sent, ctx) => (sent.method === "POST" && assistAnswer(ctx.visit, { sent, json: /^application\/json/i.test(ctx.request.headers.get("content-type") || ""), host: ctx.host, planting: ctx.planting })) || attackReply(sent, ctx);
// An address for the import box (fetch-box.js).
function boxReply(sent, ctx) {
  const { visit } = ctx;
  if (!visit || visit.part !== "import" || visit.closed || sent.method !== "POST") return /^same-(origin|site)$/i.test(ctx.request.headers.get("sec-fetch-site") || "") && exploitOf(ctx.request, ctx.url) ? null : attackReply(sent, ctx);
  if (!PORTAL_BOX.test(ctx.url.pathname)) return apiImport(sent, ctx) || attackReply(sent, ctx);
  return portalImport(sent, ctx, () => attackReply(sent, ctx));
}
// Something for the storage that the cloud key opens (cloud.js), which only gives, or for a
// door in the circle of keys (circle.js), or for a key that ran out (renew.js).
function moduleReply(sent, ctx) {
  const { visit } = ctx;
  const made = visit && ["cloud", "circle", "renew"].includes(visit.part) && visit.code && visit.code.answer(ctx.request, ctx.url, visit, { secret: ctx.secret, host: ctx.host.toLowerCase().replace(/^www\./, ""), names: ctx.names, part: partOf(ctx.url.hostname.toLowerCase()), planting: ctx.planting });
  return made ? made.decoy : null;
}
// The sign-in page of the old blog and its door for programs (blog.js). Where there is no such
// blog, both are answered as if this family were not there.
const sameSite = (request) => /^same-(origin|site)$/i.test(request.headers.get("sec-fetch-site") || "");
function blogReply(sent, ctx) {
  const { visit } = ctx;
  // An attack on what lies behind the sign-in is answered and noted as one, as everywhere else.
  // Who seems to have broken in is the exception: there it seems to work (blog-admin.js).
  const its = { secret: ctx.secret, host: ctx.host.toLowerCase().replace(/^www\./, "") };
  const broken = Boolean(ctx.secret && visit && visit.part === "blog" && visit.code && visit.code.isBroken(ctx.request, ctx.url, visit, its));
  const attacks = !broken && !/^\/(?:wp-login|xmlrpc)\.php$/.test(ctx.path) && Boolean(exploitOf(ctx.request, ctx.url) || kindIn(sent.text));
  const made = !attacks && ctx.secret && visit && visit.part === "blog" && visit.code ? visit.code.answer(ctx.request, ctx.url, visit, { ...its, sent }) : null;
  if (made) return made.decoy || null;
  // Where the blog is, nothing else may answer for its sign-in page: that other one sometimes says that a password was right.
  // Under another spelling there is no such page, and when the day's requests run low the blog is being updated.
  if (ctx.secret && has("blog") && /^\/wp-login\.php$/.test(ctx.path) && partOf(ctx.url.hostname.toLowerCase()) === "main") {
    if (visit) visit.next = null;
    return ctx.url.pathname === "/wp-login.php" ? { ...wordpressDecoy("/wp-login.php"), family: "blog", action: "sent something to the blog while it was shut" } : null;
  }
  if (visit) visit.next = null;
  if (ctx.path === "/wp-login.php") {
    const old = ctx.wild && !sameSite(ctx.request) ? loginReply(sent, ctx) : null;
    return old && { ...old, family: "login" };
  }
  const attack = exploitOf(ctx.request, ctx.url);
  if (attack) return sameSite(ctx.request) ? null : { ...exploitDecoy(attack), family: "exploit" };
  const other = elseReply(sent, { ...ctx, visit: null });
  return other && { ...other, family: other.family || "exploit" };
}
// Anything that is sent to a made-up company and that nothing else takes.
function elseReply(sent, ctx) {
  const asked = ctx.secret && !ctx.visit ? gqlReply(sent, ctx.path) : null;
  if (asked) return asked;
  const kind = kindIn(sent.text);
  return kind ? exploitDecoy(KINDS[kind].name) : moduleReply(sent, ctx);
}
export const FAMILIES = [
  { name: "mcp", path: /^\/(api\/|v1\/)?(mcp|sse)\/?$|^\/mcp\/sse\/?$/, answer: mcpReply },
  // Where a stream from /sse says to send things. The name alone is too
  // ordinary; with a session of ours behind it, it is not.
  { name: "mcp", path: /^\/messages?\/?$/, only: (url) => SESSION.test(url.searchParams.get("sessionId") || ""), waits: true, answer: mcpReply },
  { name: "models", path: MODEL_PATHS, answer: modelReply },
  // `wild`: only on a site where the owner switched Minotaur mode on (see
  // sites-list.js). Anything that could get a site flagged as dangerous
  // belongs behind it.
  { name: "blog", path: /^\/(?:(?:wp-login|xmlrpc|wp-comments-post|wp-trackback|wp-cron)\.php|wp-admin\/(?:[\w-]{1,60}\.php)?|wp-json(?:\/[\w/.-]{0,120})?)$/, company: true, answer: blogReply },
  // Where a file should be that somebody seems to have left there.
  { name: "blog", path: /^\/wp-content\/(?:plugins|themes)\/[\w-]{2,40}\/[\w./-]{1,120}\.php$/, company: true, answer: blogReply },
  { name: "login", path: LOGIN_PATHS, wild: true, answer: loginReply },
  { name: "graphql", path: GRAPHQL_PATHS, answer: graphqlReply },
  // By the name alone, as the list of sites may not be read yet when a copy is made.
  { name: "shell", path: /\.php$/, company: true, only: (url) => /^old\./i.test(url.hostname) && shellAt(url.pathname) !== "", answer: shellReply },
  // The back door that an attack on the development server leaves behind (vite.js).
  { name: "vite", path: VITE_SENDS, company: true, blind: true, only: (url) => isViteHost(url.hostname), answer: viteReply },
  { name: "import", path: /^\/(?:portal\/import|api\/v1\/import\/orders)\/?$/, api: true, company: true, answer: boxReply },
  // Known attacks, whatever they are aimed at (exploits.js). `blind`: the answer
  // does not depend on what was sent. It is only read to be kept (payloads.js).
  { name: "exploit", path: /^\//, only: (url, request) => exploitOf(request, url) !== "", blind: true, answer: (sent, ctx) => exploitDecoy(ctx.attack) },
  // The made-up company's API (api.js). `api`: only on a site where the owner
  // switched it on. Only a sign-in's answer depends on what is sent.
  { name: "api", path: /^\/api\/v1\/auth\/login\/?$/, api: true, answer: apiReply },
  { name: "api", path: API_SENDS, api: true, blind: true, answer: apiReply },
  // The made-up company's sign-in (signin.js). `company`: only on a host that
  // is all made up. No page there is anybody's own, so its form may be sent
  // with a browser too.
  { name: "signin", path: SIGNIN_SENDS, api: true, company: true, answer: signinReply },
  // And the one for its customers (portal.js).
  { name: "portal", path: PORTAL_SENDS, api: true, company: true, answer: portalReply },
  // And the colleague who approves an export (ask.js).
  { name: "ask", path: ASK_SENDS, api: true, company: true, answer: askReply },
  { name: "assist", path: ASSIST_SENDS, api: true, company: true, answer: assistReply },
  // The made-up company's mail server (exchange.js). `company`: only on a host
  // that is all made up. No page there is anybody's own, so its form may be sent
  // with a browser too.
  { name: "exchange", path: EXCHANGE_SENDS, api: true, company: true, blind: true, answer: exchangeReply },
  // Anything else that is sent to such a host, where what was sent is an attack.
  // Without one it may be for one of the two, and else the site's own 404 stands.
  // Before that, a question for its GraphQL server under another name (more-names.js).
  {
    name: "exploit",
    path: /^\//,
    company: true,
    answer: elseReply,
  },
];

// The most that an answer may depend on, that is kept of a request, and that is
// copied at all: a copy waits in memory until the site has answered.
export const MOST_BYTES = 8192;
export const MOST_KEPT = 65536;
const MOST_COPIED = 1 << 20;
const SENDS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Services that call a site back sign what they send. One that was given a
// wrong address has to get the site's honest 404, or nobody finds out.
const SIGNED = [
  "stripe-signature",
  "x-hub-signature",
  "x-hub-signature-256",
  "x-github-event",
  "x-gitlab-event",
  "x-slack-signature",
  "x-shopify-hmac-sha256",
  "svix-id",
  "webhook-id",
  "x-twilio-signature",
  "paypal-transmission-id",
];
const CALLED_BACK = /(^|[/._-])(webhooks?|hooks?|callback|stripe|paypal|checkout|payments?|billing|ipn|notify)([/._-]|$)/i;

const hostOf = (value) => {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return "";
  }
};

// Sent by a page of the site itself, going by what browsers say about where a
// request comes from.
export function fromOwnPage(request, hostname) {
  const from = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  if (from === "same-origin" || from === "same-site") return true;
  const host = hostname.toLowerCase();
  return hostOf(request.headers.get("origin")) === host || hostOf(request.headers.get("referer")) === host;
}

const listed = (value, hostname) =>
  String(value || "")
    .toLowerCase()
    .split(",")
    .some((host) => host.trim() === hostname.toLowerCase());

const switchedOff = (env, url) => String(env.LABYRINTH_SENT || "").trim().toLowerCase() === "off" || listed(env.LABYRINTH_SENT_SKIP_HOSTS, url.hostname);
const isSigned = (request) => SIGNED.some((name) => request.headers.has(name));

// Anything that has to be left alone, whatever its path.
export function neverSent(request, url, env = {}) {
  if (switchedOff(env, url)) return true;
  if (CALLED_BACK.test(url.pathname)) return true;
  if (isSigned(request)) return true;
  if ((request.headers.get("sec-fetch-mode") || "").toLowerCase() === "navigate") return true;
  return fromOwnPage(request, url.hostname);
}

// A known attack is no page's own request, whatever it says it comes from: tools set
// the referer to the site itself. Only a server action may be a real page's.
const isForged = (family, request, url) => family.name === "exploit" && exploitOf(request, url) !== SERVER_ACTION;
function leaveAlone(family, request, url, env) {
  if (family.company) return switchedOff(env, url) || isSigned(request);
  // In a made-up company every page is ours, so there a referer counts for nothing.
  const ours = isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
  if (!ours && !isForged(family, request, url)) return neverSent(request, url, env);
  return switchedOff(env, url) || isSigned(request) || (!ours && CALLED_BACK.test(url.pathname)) || /^same-(origin|site)$/i.test(request.headers.get("sec-fetch-site") || "");
}

// Before the site is asked: null for a request that is none of our business,
// or { family, copy, length }. `copy` is null when the body is too long or
// does not say how long it is; it is then never read, and the path and the
// headers are all there is to go by.
export function takeCopy(request, url, env = {}) {
  if (!SENDS.has(request.method) || env.LABYRINTH_OFF || url.pathname.length > 512) return null;
  const path = url.pathname.toLowerCase();
  const family = FAMILIES.find((one) => one.path.test(path) && (!one.company || isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) && (!one.only || one.only(url, request)));
  if (!family || leaveAlone(family, request, url, env)) return null;
  const said = request.headers.get("content-length");
  const length = said !== null && /^\d{1,15}$/.test(said) ? Number(said) : -1;
  const readable = length > 0 && length <= MOST_COPIED && request.body && !request.bodyUsed;
  return { family, copy: readable ? request.clone() : null, length };
}

// The same for whatever is sent to an address that no trap has, in case the site has nothing
// there either: then it goes into the vault (payloads.js). Only where there is one. What does
// not fit in a payload is not copied, nor what another service signed: that one was given a
// wrong address, and is no bot.
export function takeOther(request, url, env = {}) {
  if (!SENDS.has(request.method) || env.LABYRINTH_OFF || !env.LABYRINTH_VAULT || !env.LABYRINTH_DB || switchedOff(env, url) || isSigned(request)) return null;
  const said = request.headers.get("content-length");
  const length = said !== null && /^\d{1,15}$/.test(said) ? Number(said) : -1;
  return length > 0 && length <= MOST_KEPT && request.body && !request.bodyUsed ? { family: null, copy: request.clone(), length } : null;
}
// Whether something that no trap caught may be kept at all.
export const mayKeep = (request, url, env) => Boolean(env.LABYRINTH_VAULT && env.LABYRINTH_DB) && !switchedOff(env, url) && !isSigned(request);

// The site answered for itself: let go of the copy unread.
export function dropCopy(taken) {
  if (taken && taken.copy && !taken.sent && taken.copy.body) taken.copy.body.cancel().catch(() => {});
}

async function firstOf(body, most) {
  const reader = body.getReader();
  const parts = [];
  let size = 0;
  while (size < most) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value.subarray(0, most - size));
    size += value.length;
  }
  if (size >= most) reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(size, most));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// What was sent, as plain data. Never throws. Of something long only `bytes` is
// there, the first of it, and the answer goes by the path and the headers. `json` is what the body parsed
// as, or undefined. All of it is hostile text: a family may choose an answer
// by it and never repeat it.
// It can be asked for again: no trap may have had an answer to it.
export const readSent = (taken, method) => (taken.sent ||= readOnce(taken, method));
async function readOnce(taken, method) {
  const out = { method, read: false, length: taken.length, text: "", bytes: null, json: undefined };
  if (!taken.copy) return out;
  try {
    out.bytes = await firstOf(taken.copy.body, MOST_KEPT);
    if (taken.length > MOST_BYTES) return out;
    out.text = new TextDecoder().decode(out.bytes);
    out.read = true;
  } catch {
    return out;
  }
  const start = out.text.trimStart()[0];
  if (start === "{" || start === "[") {
    try {
      out.json = JSON.parse(out.text);
    } catch {}
  }
  return out;
}

// What a client shows to be let in. Only ever searched for a marked password
// of ours: a real one that somebody sends by mistake is neither kept nor
// repeated.
export function presented(request) {
  const out = [];
  for (const name of ["authorization", "x-api-key", "api-key", "x-goog-api-key"]) {
    const value = request.headers.get(name);
    if (!value || value.length > 1000) continue;
    out.push(value);
    const basic = /^basic\s+([a-z0-9+/=]+)$/i.exec(value);
    if (basic) {
      try {
        out.push(atob(basic[1]));
      } catch {}
    }
  }
  return out.join("\n");
}

// What stands next to the key in a file, for dress() in lures.js: { beside, remark }. `beside` is "" where nothing is tried.
// `remark` is the line that Claude wrote for the place below that, "" for who gets none, and null where none is tried.
// All that show such a file ask here, so that a visitor sees the same one everywhere.
export function besideOf(trials) {
  const files = trials && trials("files");
  return { beside: files && files.on.beside ? valueOf("files", "beside", files.choice.beside) : "", remark: files && files.on.note ? files.texts.note : null };
}

// The decoy for a request that sent something, once the site has said that
// nothing is there; null when there is none to give. `who` is the client's
// address with the site, and only ever goes into a number.
// `lures` (lures.js) knows a password of ours when it sees one.
export async function sentDecoy(taken, request, url, { bait, lures = null, voice = "wordy", wild = false, site, secret = "", home = "", mail = null, visit = null, trials = null, names = {}, manner = null, now = Date.now() }) {
  const { family } = taken;
  const sent = await readSent(taken, request.method);
  // From here on nothing is waited for, so the site stays the one in force.
  turnWorld(now, wild, site);
  const session = request.headers.get("mcp-session-id") || "";
  const planting = lures && { lures, who: { host: home || url.hostname, ip: request.headers.get("cf-connecting-ip") || "", now, ...besideOf(trials) } };
  const via = planting && lures.marked(`${presented(request)}\n${sent.text}`, planting.who);
  const made = family.answer(family.blind ? { ...sent, read: false, text: "", json: undefined } : sent, {
    who: `${url.hostname}|${request.headers.get("cf-connecting-ip") || ""}`,
    seconds: Math.floor(now / 1000),
    session: SESSION.test(session) ? session : "",
    accept: request.headers.get("accept") || "",
    waits: Boolean(family.waits),
    site,
    path: url.pathname.toLowerCase(),
    url,
    request,
    secret,
    wild,
    host: home,
    manner,
    mail,
    // Who asks a module of the maze (maze.js), or null.
    visit,
    names,
    attack: family.blind ? exploitOf(request, url) : "",
    sse: url.searchParams.get("alt") === "sse",
    bait,
    voice,
    via,
    planting,
  });
  return made && { decoy: { ...made, family: made.family || family.name }, via, planting, sent };
}
