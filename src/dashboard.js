// The private Labyrinth dashboard: the login, and the routes behind it.
//
// dashboard(request, env) answers the /lab pages and returns null for any
// other path so the caller can carry on.
//
// There are two ways to sign in. Cloudflare Access, which needs no server of
// one's own, is in access.js. The other is a standard OpenID Connect
// authorization-code flow with PKCE, done here in the Worker against any
// provider, such as Pocket ID:
// (shown here at /lab; LABYRINTH_DASHBOARD_PATH moves it, and "/" puts it at
// the root of a host of its own)
//   GET  /lab            no session -> redirect to the provider to sign in;
//                        signed in -> the activity page (report.js)
//   GET  /lab/callback   exchange the code, verify the id_token, set a signed
//                        session cookie, bounce back to /lab
//   GET  /lab/logout     clear the session cookie
//   GET  /lab/learn      what Labyrinth has learned and what it suggests (learn.js)
//   POST /lab/learn      the owner approves, renames, dismisses or switches
//   GET  /lab/export     every recorded probe or miss in a range (export.js)
// The pages behind the login are listed once, in PAGES below.
// The session is a short HMAC-signed cookie; nothing is stored server-side.
//
// Safety, by construction:
//   - Fail-closed: with login not configured it returns 403 and never touches
//     the data, so it cannot be left accidentally public.
//   - The id_token's signature (against the provider's JWKS), issuer, audience,
//     expiry and nonce are all checked before a session is issued.
//   - LABYRINTH_ALLOWED_EMAILS, if set, restricts who may sign in.
//   - A POST needs the session cookie (SameSite=Lax, so another site cannot
//     send it), a token tied to that session, and an Origin that is this site.
//   - Everything shown comes from scanners (probed paths, user agents); all of
//     it is HTML-escaped, and a Content-Security-Policy backs that up.
//
// Config (see the README):
//   LABYRINTH_ACCESS_TEAM and LABYRINTH_ACCESS_AUD, for Cloudflare Access, or:
//   OIDC_ISSUER             e.g. https://auth.example.com
//   OIDC_CLIENT_ID          the client registered at that provider
//   OIDC_CLIENT_SECRET      that client's secret             (Worker secret)
//   LABYRINTH_COOKIE_SECRET  random string, signs the session cookie (secret)
//   LABYRINTH_ALLOWED_EMAILS optional comma-separated allow-list
//   CF_ACCOUNT_ID           account id, for the SQL API
//   LABYRINTH_AE_TOKEN       API token (Account Analytics: Read)  (Worker secret)

import { noteOwner } from "./mine.js";
import { page, plain, htmlResponse, secure, heading } from "./shell.js";
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, dashboardBase, dashboardPages, trimSlash, KEYS } from "./store.js";
import { normalizeRules } from "./rules.js";
import { withDecisions } from "./decide.js";
import { newerVersion } from "./update.js";
import { b64urlToBytes, b64urlJson, signedBy } from "./jwt.js";
import { accessOf, accessEmail, accessLogout, cameFromAccess } from "./access.js";


const SESSION_TTL = 8 * 3600; // seconds
const LOGIN_TTL = 600; // seconds the login round-trip cookie lives

// ---- encoding / crypto helpers ------------------------------------------

const te = new TextEncoder();

function bytesToB64url(bytes) {
  let s = "";
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const jsonToB64url = (obj) => bytesToB64url(te.encode(JSON.stringify(obj)));
const randB64url = (n = 32) => bytesToB64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256B64url = async (str) => bytesToB64url(await crypto.subtle.digest("SHA-256", te.encode(str)));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytesToB64url(await crypto.subtle.sign("HMAC", key, te.encode(data)));
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
// A value signed with the cookie secret: "<payload>.<sig>".
async function seal(secret, obj) {
  const p = jsonToB64url(obj);
  return `${p}.${await hmac(secret, p)}`;
}
async function unseal(secret, value) {
  if (!value || !value.includes(".")) return null;
  const i = value.lastIndexOf(".");
  const p = value.slice(0, i);
  const sig = value.slice(i + 1);
  if (!timingSafeEqual(sig, await hmac(secret, p))) return null;
  try {
    return b64urlJson(p);
  } catch {
    return null;
  }
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // A cookie that is not ours to read is no cookie at all.
      return null;
    }
  }
  return null;
}
function setCookie(name, value, maxAge, base) {
  return `${name}=${encodeURIComponent(value)}; Path=${base || "/"}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// ---- OIDC discovery + id_token verification ------------------------------

let disco = { issuer: null, at: 0, doc: null };
async function discover(issuer) {
  if (disco.doc && disco.issuer === issuer && Date.now() - disco.at < 3600_000) return disco.doc;
  const res = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  if (!res.ok) throw new Error(`discovery ${res.status}`);
  const doc = await res.json();
  disco = { issuer, at: Date.now(), doc };
  return doc;
}

let jwksCache = { uri: null, at: 0, keys: null };
async function jwks(uri) {
  if (jwksCache.keys && jwksCache.uri === uri && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(uri);
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const { keys } = await res.json();
  jwksCache = { uri, at: Date.now(), keys };
  return keys;
}

async function verifyIdToken(idToken, doc, clientId, nonce) {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  const header = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (payload.iss !== doc.issuer) return null;
  if (![].concat(payload.aud || []).includes(clientId)) return null;
  if (!(payload.exp * 1000 > Date.now())) return null;
  if (!nonce || payload.nonce !== nonce) return null;
  const keys = await jwks(doc.jwks_uri);
  const jwk = keys.find((k) => k.kid === header.kid) || keys[0];
  if (!jwk) return null;
  return (await signedBy(jwk, parts)) ? payload : null;
}

// ---- the handler ---------------------------------------------------------

const HELP = "https://github.com/dubsector/labyrinth/wiki/The-dashboard#the-login";
const locked = (message) => htmlResponse(plain(message), 403);

// Who may sign in: LABYRINTH_ALLOWED_EMAILS, or everybody the login lets
// through when it is not set.
const allowList = (env) =>
  String(env.LABYRINTH_ALLOWED_EMAILS || "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const allowed = (env, email) => !allowList(env).length || allowList(env).includes(String(email || "").toLowerCase());

// The token a form must carry: only this session can have made it.
export const formToken = (secret, session) => hmac(secret, `form.${session.email}.${session.exp}`);

export async function dashboard(request, env) {
  const url = new URL(request.url);
  const path = trimSlash(url.pathname);
  const BASE = dashboardBase(env);
  const pages = dashboardPages(BASE);
  const HOME = pages.home;
  const name = Object.keys(pages).find((key) => pages[key] === path);
  // What the Campaigns page was called until 0.12.0.
  if (!name && path === `${BASE}/gangs`) return new Response(null, { status: 301, headers: { location: pages.gangs, "x-robots-tag": "noindex" } });
  // The one page that asks for no login: whoever has its address may read it.
  const isShare = path === pages.share || path.startsWith(`${pages.share}/`);
  if (!name && !isShare) return null;
  // Never unencrypted: a program's key or a shared link would be readable on the
  // way. cf-ray says that Cloudflare passed it on, which a test at home has not.
  if (url.protocol === "http:" && request.headers.has("cf-ray")) {
    url.protocol = "https:";
    return new Response(null, { status: 308, headers: { location: url.href, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  // The sign-in's own two addresses have no entry: they are answered below.
  const entry = Object.hasOwn(PAGES, name) ? PAGES[name] : {};
  // Where a sign-in goes back to: the page it started from if that page asks
  // for it, the activity page otherwise.
  const backTo = (address) => (Object.keys(PAGES).some((key) => PAGES[key].back && pages[key] === address) ? address : HOME);
  const posting = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !(posting && entry.post)) {
    return new Response("Method not allowed", { status: 405, headers: { allow: entry.post ? "GET, POST" : "GET", "x-robots-tag": "noindex" } });
  }

  // A program that reads the feed has a key and no session (feed.js). Without
  // a good key it is like anybody else who is not signed in.
  if (name === "feed" && request.headers.has("authorization")) {
    const { mayRead, feed } = await import("./feed.js");
    if (await mayRead(request, env)) return feed(request, env, { url }, { program: true });
  }

  const cfg = {
    issuer: env.OIDC_ISSUER,
    clientId: env.OIDC_CLIENT_ID,
    clientSecret: env.OIDC_CLIENT_SECRET,
    cookieSecret: env.LABYRINTH_COOKIE_SECRET,
  };
  // Fail closed: no login configured, no data served.
  const access = accessOf(env);
  if (access && access.problem) return locked(`Dashboard locked: ${access.problem}`);
  if (!cfg.cookieSecret || (!access && (!cfg.issuer || !cfg.clientId || !cfg.clientSecret))) {
    return htmlResponse(plain("Dashboard locked: no login is set up yet. ", `<a href="${HELP}" rel="noopener noreferrer">How to set it up</a>.`), 403);
  }
  if (isShare) return (await import("./share.js")).shared(request, env, path.slice(pages.share.length + 1));
  const redirectUri = `${url.origin}${pages.callback}`;

  if (path === pages.logout) {
    // Access remembers who signed in, so signing out there is a step of its own.
    const there = access ? ` To be asked who you are next time, <a href="${accessLogout(access)}" rel="noopener noreferrer">sign out of Cloudflare Access</a> too.` : "";
    return htmlResponse(plain("Signed out. ", `<a href="${HOME}">Sign in again</a>.${there}`), 200, [
      ["set-cookie", setCookie("labyrinth_session", "", 0, BASE)],
    ]);
  }

  // Signed in: a session of the dashboard's own, and on to where it began.
  const enter = async (email, next) => {
    const to = backTo(next);
    return htmlResponse(`<!DOCTYPE html><meta http-equiv="refresh" content="0;url=${to}">`, 302, [
      ["location", to],
      ["set-cookie", setCookie("labyrinth_session", await seal(cfg.cookieSecret, { email, exp: Math.floor(Date.now() / 1000) + SESSION_TTL }), SESSION_TTL, BASE)],
      ["set-cookie", setCookie("labyrinth_oidc", "", 0, BASE)],
    ]);
  };

  if (path === pages.callback && access) {
    let email;
    try {
      email = await accessEmail(request, access);
    } catch (err) {
      return htmlResponse(plain(`Sign-in failed: ${err.message}. `, `<a href="${HOME}">Try again</a>.`), 502);
    }
    if (!email) {
      return locked(cameFromAccess(request) ? "Cloudflare Access sent a sign-in that is not for this dashboard. Check LABYRINTH_ACCESS_TEAM and LABYRINTH_ACCESS_AUD." : `Cloudflare Access does not guard this address yet. In its application, set the address to ${url.host}${pages.callback}`);
    }
    if (!allowed(env, email)) return locked(`Signed in as ${email}, but that account is not allowed here.`);
    const stash = await unseal(cfg.cookieSecret, readCookie(request, "labyrinth_oidc"));
    return enter(email, stash && stash.next);
  }

  if (path === pages.callback) {
    const stash = await unseal(cfg.cookieSecret, readCookie(request, "labyrinth_oidc"));
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!stash || !code || !state || state !== stash.state) {
      return htmlResponse(plain("Login expired or mismatched. ", `<a href="${HOME}">Try again</a>.`), 400);
    }
    try {
      const doc = await discover(cfg.issuer);
      const tok = await fetch(doc.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code_verifier: stash.verifier,
        }),
      });
      if (!tok.ok) throw new Error(`token ${tok.status}`);
      const claims = await verifyIdToken((await tok.json()).id_token, doc, cfg.clientId, stash.nonce);
      if (!claims) throw new Error("id_token did not verify");
      const email = String(claims.email || claims.preferred_username || claims.sub || "").toLowerCase();
      // Only the login's own e-mail field counts for the list: a user name is
      // chosen by whoever has it, and could be somebody else's address.
      // (email_verified is not asked for. Pocket ID says false unless told
      // otherwise, and that would lock its owner out.)
      if (!allowed(env, email) || (allowList(env).length && !claims.email)) {
        return htmlResponse(
          plain(`Signed in as ${email}, but that account is not allowed here.`),
          403,
          [["set-cookie", setCookie("labyrinth_oidc", "", 0, BASE)]]
        );
      }
      return await enter(email, stash.next);
    } catch (err) {
      return htmlResponse(plain(`Sign-in failed: ${err.message}. `, `<a href="${HOME}">Try again</a>.`), 502);
    }
  }

  // Everything from here on needs a valid session.
  // A session started before the name was corrected is still good.
  const session = await unseal(cfg.cookieSecret, readCookie(request, "labyrinth_session") || readCookie(request, "labrynth_session"));
  // Somebody taken off the list is out at once, not when the session ends.
  if (!session || !session.exp || session.exp * 1000 < Date.now() || !allowed(env, session.email)) {
    // A form sent without a session is refused, not sent off to sign in, and
    // so is a request for a page that says so: a download, or a script's
    // fetch, has no use for a sign-in page.
    if (posting || entry.refuse) return htmlResponse(plain("Your session has ended. ", `<a href="${backTo(path)}">Sign in again</a>.`), 403);
    const signIn = async (to, stash) =>
      new Response(null, {
        status: 302,
        headers: new Headers([
          ["location", to],
          ["set-cookie", setCookie("labyrinth_oidc", await seal(cfg.cookieSecret, { ...stash, next: backTo(path) }), LOGIN_TTL, BASE)],
          ["cache-control", "no-store"],
          ["x-robots-tag", "noindex"],
        ]),
      });
    if (access) return signIn(pages.callback, {});
    try {
      const doc = await discover(cfg.issuer);
      const state = randB64url(16);
      const nonce = randB64url(16);
      const verifier = randB64url(32);
      const auth = new URL(doc.authorization_endpoint);
      auth.search = new URLSearchParams({
        response_type: "code",
        client_id: cfg.clientId,
        redirect_uri: redirectUri,
        scope: "openid email profile",
        state,
        nonce,
        code_challenge: await sha256B64url(verifier),
        code_challenge_method: "S256",
      }).toString();
      return await signIn(auth.toString(), { state, nonce, verifier });
    } catch (err) {
      return locked(`Login unavailable: ${err.message}`);
    }
  }

  // Whoever is signed in is the owner: their own address is left out (mine.js).
  try {
    await noteOwner(env, request.headers.get("cf-connecting-ip") || "");
  } catch {
    console.log("labyrinth", "the owner's address could not be noted");
  }

  const token = await formToken(cfg.cookieSecret, session);
  let form = null;
  if (posting) {
    // Three checks before anything is changed: the request comes from this
    // site, it is an ordinary form of sane size, and it carries this
    // session's token.
    const site = request.headers.get("sec-fetch-site");
    if (request.headers.get("origin") !== url.origin || (site && site !== "same-origin")) return htmlResponse(plain("That request did not come from this page."), 403);
    if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return htmlResponse(plain("Unsupported form."), 415);
    // Refuse a large body by its declared size, before reading any of it.
    if (!(Number(request.headers.get("content-length")) <= 8192)) return htmlResponse(plain("That form is too large."), 413);
    const body = await request.text();
    if (body.length > 8192) return htmlResponse(plain("That form is too large."), 413);
    form = new URLSearchParams(body);
    if (!timingSafeEqual(String(form.get("token") || ""), token)) return htmlResponse(plain("That form has expired. ", `<a href="${path}">Reload the page</a> and try again.`), 403);
  }
  // The one line about a newer version is on every page, so it travels with
  // the session to where the pages get their top (shell.js).
  const newer = entry.refuse ? "" : await newerVersion(env);
  // So does the one that says a site is on a list of dangerous ones (flags.js).
  const low = entry.refuse ? 0 : await import("./usage.js").then(async ({ allowance, runningLow }) => (allowance(env) ? runningLow(await readDoc(env, KEYS.usage)) : 0));
  const danger = entry.refuse || env.LABYRINTH_FLAG_CHECK_OFF ? [] : await import("./flags.js").then(async ({ flagged }) => flagged(await readDoc(env, KEYS.flags)));
  // And the typeface, what is left of the setup, and whether the key still works.
  let own = {};
  if (!entry.refuse) {
    const [{ readOptions }, { setupLeft, refusedSince }] = await Promise.all([import("./options.js"), import("./setup.js")]);
    const [options, keyDoc] = await Promise.all([readOptions(env), readDoc(env, KEYS.key)]);
    own = { font: options.font, theme: options.theme, refused: refusedSince(keyDoc), bare: !canQuery(env), setup: name === "setup" ? 0 : await setupLeft(env, options, { email: session.email, host: url.host }) };
    // Nothing to show yet, so the way to get there instead.
    if (name === "home" && own.bare) return new Response(null, { status: 302, headers: { location: pages.setup, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  return entry.show(request, env, { url, session: { ...session, newer, danger, low, ...own }, token, base: BASE, home: HOME, pages, form });
}

// The pages behind the login, by their name in dashboardPages() (store.js).
// Adding a page is its address there, and one entry here:
//   show    answers it: (request, env, context) => Response. context carries
//           the address asked for (url), the session, the form token, the
//           base, the dashboard's addresses (pages) and, after a POST that
//           passed its checks, the form.
//   post    true if the page also takes a form. Every other method but GET
//           and HEAD is refused before anything else happens.
//   back    true if a sign-in that started on this page returns to it.
//   refuse  true if a request without a session is refused outright instead
//           of being sent to sign in.
// A page that should also be a tab is one more line in NAV, in shell.js.
const PAGES = {
  home: { show: activity },
  learn: { post: true, back: true, show: async (request, env, context) => (await import("./learn.js")).learn(request, env, context) },
  history: { back: true, show: async (request, env, context) => (await import("./history.js")).history(request, env, context) },
  sites: { post: true, back: true, show: async (request, env, context) => (await import("./sites.js")).sites(request, env, context) },
  daedalus: { post: true, back: true, show: async (request, env, context) => (await import("./wizard.js")).wizard(request, env, context) },
  payloads: { back: true, post: true, show: async (request, env, context) => (await import("./payloads.js")).payloads(request, env, context) },
  known: { back: true, show: async (request, env, context) => (await import("./known.js")).known(request, env, context) },
  bot: { post: true, show: async (request, env, context) => (await import("./bot.js")).bot(request, env, context) },
  gangs: { post: true, back: true, show: async (request, env, context) => (await import("./gangs.js")).gangs(request, env, context) },
  inter: { refuse: true, show: async (request) => (await import("./fonts.js")).font(request, "inter") },
  mono: { refuse: true, show: async (request) => (await import("./fonts.js")).font(request, "mono") },
  feed: { refuse: true, show: async (request, env, context) => (await import("./feed.js")).feed(request, env, context) },
  settings: { post: true, back: true, show: async (request, env, context) => (await import("./settings.js")).settings(request, env, context) },
  setup: { back: true, show: async (request, env, context) => (await import("./settings.js")).setup(request, env, context) },
  export: { refuse: true, show: async (request, env, context) => (await import("./export.js")).exportPage(request, env, context) },
};

async function activity(request, env, { url, session, base, home, pages }) {
  const started = Date.now();
  const [{ report, REPORT_CSS, REPORT_JS, PEEK_JS }, { RATED_CSS, PEEK_CSS }, { forOwner }, { siteNames, normalizeSites }, { withoutKnown, verdictsOf }, { marksOf }, { nameTesters, normalizeGangs }, { normalizeNews }, rulesDoc, inbox, networks, decisions, sites, knownBots, gangsDoc, badges, newsDoc] = await Promise.all([
    import("./report.js"),
    import("./others.js"),
    import("./suggest.js"),
    import("./sites-list.js"),
    import("./known.js"),
    import("./badges.js"),
    import("./gangs.js"),
    import("./news.js"),
    readDoc(env, KEYS.rules),
    readDoc(env, KEYS.inbox),
    readDoc(env, KEYS.networks),
    readDoc(env, KEYS.decisions),
    readDoc(env, KEYS.sites),
    import("./known.js").then(({ readKnown }) => readKnown(env)),
    readDoc(env, KEYS.gangs),
    import("./badges.js").then(({ readBadges }) => readBadges(env)),
    readDoc(env, KEYS.news),
  ]);
  const rules = withDecisions(normalizeRules(rulesDoc), decisions);
  const { kitOf, kitName } = await import("./kits.js");
  const kits = new Map([...kitOf(gangsDoc && gangsDoc.kits, rules)].map(([ip, kit]) => [ip, kitName(kit, rules)]));
  const head = heading(session, base, "home", { learn: forOwner(inbox, rules, { research: Boolean(env.LABYRINTH_CLAUDE_KEY) }).total });

  // Addresses recorded without a network are looked up at the public registry
  // as the page is drawn, and remembered, unless that has been switched off.
  const lookup =
    env.LABYRINTH_LOOKUP_OFF || !env.LABYRINTH_KV
      ? null
      : async (ips) => {
          const { lookupNetworks, rememberNetworks } = await import("./daily.js");
          const found = await lookupNetworks(ips);
          try {
            await rememberNetworks(env, found);
          } catch {
            // Shown this once all the same, and looked up again next time.
          }
          return found;
        };
  const hiding = url.searchParams.get("known") === "hide";
  const body = head + (await report((text) => sql(env, text), { dataset: datasetOf(env), base: home, botPage: pages.bot, marks: marksOf(badges), verdicts: verdictsOf(knownBots), exportBase: pages.export, range: url.searchParams.get("range"), site: url.searchParams.get("site"), rules, names: siteNames(sites), listed: normalizeSites(sites), except: withoutIgnored(env) + (hiding ? withoutKnown(knownBots) : ""), hiding, networks, lookup, remember: true, kits, news: normalizeNews(newsDoc), testers: (rows) => nameTesters(rows, gangsDoc), signs: normalizeGangs(gangsDoc).signs }));
  // How long the page took to draw, nearly all of it waiting for answers.
  console.log("labyrinth", "activity drawn:", JSON.stringify({ range: url.searchParams.get("range") || "", ms: Date.now() - started }));
  const nonce = randB64url(16);
  return htmlResponse(page("Labyrinth", body, { css: REPORT_CSS + RATED_CSS + PEEK_CSS, script: REPORT_JS + PEEK_JS, nonce }), 200, [secure(nonce, true)]);
}
