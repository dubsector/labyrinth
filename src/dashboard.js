// @ts-check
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
// The session is a short HMAC-signed cookie. Who it belongs to, and whether it
// was signed out, is looked up at every request (people.js).
//
// Safety, by construction:
//   - Fail-closed: with login not configured it returns 403 and never touches
//     the data, so it cannot be left accidentally public.
//   - The id_token's signature (against the provider's JWKS), issuer, audience,
//     expiry and nonce are all checked before a session is issued.
//   - LABYRINTH_ALLOWED_EMAILS, if set, restricts who may sign in, together
//     with the people an owner added. What each may open and press is checked
//     here, before a page's own code runs.
//   - A POST needs the session cookie (SameSite=Lax, so another site cannot
//     send it), a token tied to that session, and an Origin that is this site.
//   - What lets others in or sends data away asks to sign in once more first
//     (asksAgain in people.js), so a stolen session cannot do it.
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
import { esc, page, plain, htmlResponse, secure, heading } from "./shell.js";
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, dashboardBase, dashboardPages, trimSlash, KEYS, ofAccount, oneOf, happened, readShown } from "./store.js";
import { normalizeRules } from "./rules.js";
import { withDecisions } from "./decide.js";
import { newerVersion } from "./update.js";
import { b64urlJson, signedBy } from "./jwt.js";
import { accessOf, accessWho, accessLogout, cameFromAccess } from "./access.js";
import { ROLES, asA, ownersOf, loginName, whoIs, letIn, endSession, noteSignIn, browserOf, mayBe, mayOpen, mayPress, asksAgain, seenAs, forRole, saidOf, noteChange } from "./people.js";


const SESSION_TTL = 8 * 3600; // seconds
// How long signing in again counts, in milliseconds; how much older than the question the
// login's answer may be (Pocket ID takes a passkey used up to a minute before; the rest is
// for clocks that differ); and how long a form is carried along meanwhile.
const AGAIN = { ms: 5 * 60_000, before: 90_000, form: 1500 };
const LOGIN_TTL = 600; // seconds the login round-trip cookie lives
// How long a browser is remembered after somebody signed in with it (browsers keep no
// cookie longer), and for how many people.
const DEVICE = { ttl: 400 * 86400, people: 5 };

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
  if (![payload.aud].flat().includes(clientId)) return null;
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

// What a session goes by when it has been signed out: a piece of its signature,
// which cannot be turned back into the cookie.
const nameOf = (value) => String(value || "").split(".").slice(-1)[0].slice(0, 22);
// Why somebody who proved who they are is not let in all the same.
/** @type {(email: string, why: { other?: boolean, always?: boolean, down?: boolean }) => string} */
const notIn = (email, { other, always, down }) =>
  down
    ? "The list of who may sign in could not be read just now. Try again in a minute. If this stays, take the database LABYRINTH_DB out of the Worker's settings: without it the owners named there can sign in."
    : other
      ? `Signed in as ${email}, but with another account than before. ${always ? "If that is right, give the Worker a new LABYRINTH_COOKIE_SECRET. That signs everybody out, and the next sign-in counts." : "If that is right, an owner can remove you on the Settings page and add you again."}`
      : `Signed in as ${email}, but that account is not allowed here.`;

// The token a form must carry: only this session can have made it.
export const formToken = (secret, session) => hmac(secret, `form.${session.email}.${session.exp}`);

/** @param {any} ctx */
export async function dashboard(request, env, ctx = null) {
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
  const entry = name && Object.hasOwn(PAGES, name) ? PAGES[name] : {};
  // Where a sign-in goes back to: the page it started from if that page asks
  // for it, the activity page otherwise.
  const backTo = (address) => (Object.keys(PAGES).some((key) => PAGES[key].back && pages[key] === address) ? address : HOME);
  const posting = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !(posting && entry.post)) {
    return new Response("Method not allowed", { status: 405, headers: { allow: entry.post ? "GET, POST" : "GET", "x-robots-tag": "noindex" } });
  }

  // The phone app's icons: no data, and asked for without a cookie (app.js).
  if (entry.open) return entry.show(request);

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
  if (access && access.problem !== undefined) return locked(`Dashboard locked: ${access.problem}`);
  if (!cfg.cookieSecret || (!access && (!cfg.issuer || !cfg.clientId || !cfg.clientSecret))) {
    return htmlResponse(plain("Dashboard locked: no login is set up yet. ", `<a href="${HELP}" rel="noopener noreferrer">How to set it up</a>.`), 403);
  }
  if (isShare) return (await import("./share.js")).shared(request, env, path.slice(pages.share.length + 1));
  const redirectUri = `${url.origin}${pages.callback}`;

  const cookie = readCookie(request, "labyrinth_session") || readCookie(request, "labrynth_session");
  if (path === pages.logout) {
    const over = await unseal(cfg.cookieSecret, cookie);
    if (over && over.exp * 1000 > Date.now()) await endSession(env, nameOf(cookie), over.exp).catch((err) => console.log("labyrinth", "a session could not be ended:", String(err && err.message)));
    // Their open Live page goes with it.
    if (over) await import("./beside.js").then(async ({ askRoom }) => askRoom(env, "close", { session: await formToken(cfg.cookieSecret, over) }));
    // Access remembers who signed in, so signing out there is a step of its own.
    const there = access ? ` To be asked who you are next time, <a href="${accessLogout(access)}" rel="noopener noreferrer">sign out of Cloudflare Access</a> too.` : "";
    return htmlResponse(plain("Signed out. ", `<a href="${HOME}">Sign in again</a>.${there}`), 200, [
      ["set-cookie", setCookie("labyrinth_session", "", 0, BASE)],
      ["set-cookie", setCookie("labyrinth_as", "", 0, BASE)],
    ]);
  }

  // An owner's own address is left out (mine.js), from where they signed in. Not anybody
  // else's: whoever is only invited could hide an address that way, and everything that
  // came from it.
  const noteThere = async (session) => {
    try {
      const who = await whoIs(env, session, "");
      if (who && mayBe(who.role, "owner")) await noteOwner(env, request.headers.get("cf-connecting-ip") || "", { email: session.email });
    } catch {
      console.log("labyrinth", "the owner's address could not be noted");
    }
  };
  // Signed in: a session of the dashboard's own, and on to where it began.
  // proved is when they last showed the login who they are, or 0 if it did not say.
  const enter = async (email, next, device, proved = 0) => {
    const to = backTo(next);
    const session = { email, at: Date.now(), exp: Math.floor(Date.now() / 1000) + SESSION_TTL, ...(proved ? { proved } : {}) };
    await noteThere(session);
    return htmlResponse(`<!DOCTYPE html><meta http-equiv="refresh" content="0;url=${to}">`, 302, [
      ["location", to],
      ["set-cookie", setCookie("labyrinth_session", await seal(cfg.cookieSecret, session), SESSION_TTL, BASE)],
      ["set-cookie", setCookie("labyrinth_oidc", "", 0, BASE)],
      ["set-cookie", device],
    ]);
  };

  // Signed in once more, in the middle of a press (askAgain below): the same session goes
  // on under a new name, and the old one ends, also for a copy somebody else may have. The
  // press itself is not done here. It is shown, and one more click does it.
  const goOn = async (email, { form, to, of }, device) => {
    const before = await unseal(cfg.cookieSecret, cookie);
    const drop = ["set-cookie", setCookie("labyrinth_oidc", "", 0, BASE)];
    const same = before && nameOf(cookie) === of && before.exp * 1000 > Date.now() && String(before.email).toLowerCase() === email.toLowerCase() && (await whoIs(env, before, of).catch(() => null));
    if (!same) return htmlResponse(plain("That was another account, or your session has ended meanwhile. Nothing was changed. ", `<a href="${HOME}">Back to Activity</a>.`), 403, [drop]);
    const now = { email: before.email, at: before.at, exp: before.exp, proved: Date.now() };
    const next = await seal(cfg.cookieSecret, now);
    await endSession(env, of, before.exp);
    await import("./beside.js").then(async ({ askRoom }) => askRoom(env, "close", { session: await formToken(cfg.cookieSecret, before) }));
    await noteThere(now);
    const fields = new URLSearchParams(form);
    const page = Object.keys(pages).find((key) => pages[key] === to.split("?")[0]);
    const what = asksAgain(page, fields);
    fields.set("token", await formToken(cfg.cookieSecret, now));
    const cookies = [["set-cookie", setCookie("labyrinth_session", next, Math.max(1, before.exp - Math.floor(Date.now() / 1000)), BASE)], ["set-cookie", device], drop];
    // That was all they wanted (heading() in shell.js), and it is done.
    if (page === "settings" && fields.get("do") === "here") return htmlResponse(plain("Signed in again."), 302, [["location", HOME], ...cookies]);
    const button = form && what ? `</p><form class="act" method="post" action="${esc(to)}">${[...fields].map(([key, value]) => `<input type="hidden" name="${esc(key)}" value="${esc(value)}">`).join("")}<button type="submit">${esc(what)}</button></form><p>` : "";
    return htmlResponse(plain(`Signed in again. ${button ? "One more click does it." : "Now you can make that change."}`, `${button}<a href="${esc(to)}">${button ? "Leave it as it is" : "Go back"}</a>`), 200, cookies);
  };
  const notAgain = () => htmlResponse(plain("Your login did not say that it just asked who you are, so nothing was changed. Sign out there first, then try once more. If it stays like this, the login is too old for this: Pocket ID can do it since version 2.10. ", `<a href="${HOME}">Back to Activity</a>.`), 403, [["set-cookie", setCookie("labyrinth_oidc", "", 0, BASE)]]);

  // Written down only once the login has said who it is: before that anybody
  // could fill the list with whatever they like.
  // A browser that signed in as this person before has a cookie that says so, which
  // opens nothing. Without it, or from a new country, the owner's phone is told
  // (alerts.js). Returns the cookie that remembers this browser from now on.
  /** @type {(email: string, admitted: { ok: boolean, other?: boolean, down?: boolean }) => Promise<string>} */
  const noteThem = async (email, { ok, other, down }) => {
    if (down) return "";
    const mark = (await hmac(cfg.cookieSecret, `device|${email}`)).slice(0, 22);
    const had = await unseal(cfg.cookieSecret, readCookie(request, "labyrinth_device"));
    const seen = had && Array.isArray(had.seen) ? had.seen.map(String) : [];
    const country = String((request.cf && request.cf.country) || "");
    const ua = request.headers.get("user-agent");
    const { id, fresh } = await noteSignIn(env, { email, ip: request.headers.get("cf-connecting-ip") || "", country, ua, refused: ok ? "" : other ? "other" : "list", known: seen.includes(mark) });
    if (!ok) return "";
    if (fresh.length) {
      const told = import("./alerts.js")
        .then(({ tellSignIns }) => tellSignIns(env, id ? {} : { just: { id, email, country, browser: browserOf(ua), fresh } }))
        .catch((err) => console.log("labyrinth", "a new sign-in could not be told:", String(err && err.message)));
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(told);
      else await told;
    }
    return setCookie("labyrinth_device", await seal(cfg.cookieSecret, { seen: [mark, ...seen.filter((m) => m !== mark)].slice(0, DEVICE.people) }), DEVICE.ttl, BASE);
  };

  if (path === pages.callback && access) {
    let email, made;
    try {
      ({ email, at: made } = (await accessWho(request, access)) || {});
    } catch (err) {
      return htmlResponse(plain(`Sign-in failed: ${err.message}. `, `<a href="${HOME}">Try again</a>.`), 502);
    }
    if (!email) {
      return locked(cameFromAccess(request) ? "Cloudflare Access sent a sign-in that is not for this dashboard. Check LABYRINTH_ACCESS_TEAM and LABYRINTH_ACCESS_AUD." : `Cloudflare Access does not guard this address yet. In its application, set the address to ${url.host}${pages.callback}`);
    }
    const admitted = await letIn(env, email);
    const device = await noteThem(email, admitted);
    if (!admitted.ok) return locked(notIn(email, admitted));
    const stash = await unseal(cfg.cookieSecret, readCookie(request, "labyrinth_oidc"));
    // Access was signed out first, so only a new sign-in brings a newer token.
    if (stash && stash.again) return made * 1000 >= stash.began - 5000 ? goOn(email, stash.again, device) : notAgain();
    return enter(email, stash && stash.next, device);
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
      if (!tok.ok) throw new Error(`your login server did not answer as expected (${tok.status})`);
      const claims = await verifyIdToken((await tok.json()).id_token, doc, cfg.clientId, stash.nonce);
      if (!claims) throw new Error("id_token did not verify");
      // Without it nobody can say whose account this is (people.js).
      if (!claims.sub || typeof claims.sub !== "string") throw new Error("the login did not say which account this is");
      const email = loginName(claims.email || claims.preferred_username || claims.sub);
      if (!email) throw new Error("the address has letters that are not plain ones");
      // Only the login's own e-mail field counts for the list: a user name is
      // chosen by whoever has it, and could be somebody else's address.
      // (email_verified is not asked for. Pocket ID says false unless told
      // otherwise, and that would lock its owner out.)
      // So the account behind an address is remembered instead, and another
      // one that turns up with the same address is not let in (people.js).
      const mark = (await hmac(cfg.cookieSecret, `login|${cfg.issuer}|${cfg.clientId}`)).slice(0, 12);
      const account = `${mark}.${await hmac(cfg.cookieSecret, `account|${claims.sub}`)}`;
      const admitted = ownersOf(env).length && !claims.email ? { ok: false } : await letIn(env, email, { account, name: claims.preferred_username });
      const device = await noteThem(email, admitted);
      if (!admitted.ok) {
        return htmlResponse(
          plain(notIn(email, admitted)),
          403,
          [["set-cookie", setCookie("labyrinth_oidc", "", 0, BASE)]]
        );
      }
      // When they last showed who they are, as the login says. It was asked for (max_age), so
      // one that says nothing about it counts as one that did not ask.
      const now = Number(claims.auth_time) * 1000 >= Number(stash.began) - AGAIN.before;
      if (stash.again) return !now ? notAgain() : await goOn(email, stash.again, device);
      // Signing in with nothing but a one-time code is enough to come in, but not for what
      // asks again: that takes the passkey. Not looked at above, where the login has just
      // asked for it, and still names how its own session began. One that does not say how is
      // believed. More than a code, such as a password and one, is fine.
      const ways = [claims.amr || []].flat();
      const onlyCode = ways.length > 0 && ways.every((way) => way === "otp");
      return await enter(email, stash.next, device, now && !onlyCode ? Date.now() : 0);
    } catch (err) {
      return htmlResponse(plain(`Sign-in failed: ${err.message}. `, `<a href="${HOME}">Try again</a>.`), 502);
    }
  }

  // Where the login asks who somebody is: once, or once more although it still knows.
  /** @type {(again: boolean) => Promise<[string, object]>} */
  const loginAt = async (again) => {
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
      // A login asked for max_age has to say when they signed in.
      ...(again ? { prompt: "login", max_age: String(AGAIN.ms / 1000) } : {}),
    }).toString();
    return [auth.toString(), { state, nonce, verifier }];
  };

  // Everything from here on needs a valid session.
  // A session started before the name was corrected is still good.
  const session = await unseal(cfg.cookieSecret, cookie);
  // Somebody taken off the list is out at once, not when the session ends.
  /** @type {any} */
  let who = null;
  if (session && session.exp && session.exp * 1000 >= Date.now()) {
    try {
      who = await whoIs(env, session, nameOf(cookie));
    } catch {
      return htmlResponse(plain("Who may sign in could not be read just now. ", `<a href="${HOME}">Try again</a>.`), 503);
    }
  }
  if (!who) {
    // A form sent without a session is refused, not sent off to sign in, and
    // so is a request for a page that says so: a download, or a script's
    // fetch, has no use for a sign-in page.
    if (posting || entry.refuse) return htmlResponse(plain("Your session has ended. ", `<a href="${backTo(path)}">Sign in again</a>.`), 403);
    const signIn = async (to, stash) =>
      new Response(null, {
        status: 302,
        headers: new Headers([
          ["location", to],
          ["set-cookie", setCookie("labyrinth_oidc", await seal(cfg.cookieSecret, { ...stash, began: Date.now(), next: backTo(path) }), LOGIN_TTL, BASE)],
          ["cache-control", "no-store"],
          ["x-robots-tag", "noindex"],
        ]),
      });
    if (access) return signIn(pages.callback, {});
    try {
      return await signIn(...(await loginAt(false)));
    } catch (err) {
      return locked(`Login unavailable: ${err.message}`);
    }
  }

  // An owner may look through a lower role, to see what it opens. From here on they
  // are that role, on every page and for every button, until they go back. The cookie
  // counts for this one session, and can only take rights away.
  const as = seenAs(who.role, await unseal(cfg.cookieSecret, readCookie(request, "labyrinth_as")), nameOf(cookie));
  const role = as || who.role;
  // Not for this role: nothing of the page is made, whatever was typed or sent.
  const refused = (what) => htmlResponse(plain(`${what} ${as ? `You are viewing this as ${asA(as)}. ` : ""}`, `<a href="${HOME}">Back to Activity</a>.`), 403);
  if (!mayOpen(role, name)) return refused("That page is not for your role.");

  // An owner is still at the address they signed in from, or at a new one. Right after
  // signing in, the note of it may not have reached this part of the network yet.
  const lately = Math.max(Number(session.at) || 0, Number(session.proved) || 0) > Date.now() - AGAIN.ms;
  let elsewhere = false;
  try {
    if (mayBe(who.role, "owner")) elsewhere = (await noteOwner(env, request.headers.get("cf-connecting-ip") || "", { email: session.email, visit: true })) === "new" && !lately;
  } catch {
    console.log("labyrinth", "the owner's address could not be noted");
  }

  const token = await formToken(cfg.cookieSecret, session);
  /** @type {any} */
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
    // A choice of two sends its own value, and what it is for in the address (wizard.js).
    // Put where the others have it, so that nothing below is asked about another press.
    if (!form.get("do") && url.searchParams.get("do")) form.set("do", String(url.searchParams.get("do")));
    // The one press that asks for the real role: into another one, and back.
    if (name === "settings" && form.get("do") === "as" && mayBe(who.role, "owner")) {
      const to = String(form.get("role") || "");
      if (!Object.hasOwn(ROLES, to)) return htmlResponse(plain("There is no such role."), 400);
      await noteChange(env, session.email, saidOf(name, form));
      const back = to === "owner";
      return new Response(null, {
        status: 303,
        headers: new Headers([
          ["location", back ? `${path}?show=users` : HOME],
          ["set-cookie", setCookie("labyrinth_as", back ? "" : await seal(cfg.cookieSecret, { role: to, of: nameOf(cookie) }), back ? 0 : SESSION_TTL, BASE)],
          ["cache-control", "no-store"],
          ["x-robots-tag", "noindex"],
        ]),
      });
    }
    if (!mayPress(role, name, String(form.get("do") || ""))) return refused("That is not for your role.");
    if (asksAgain(name, form) && !(Number(session.proved) > Date.now() - AGAIN.ms)) {
      form.delete("token");
      const kept = form.toString();
      const again = { form: kept.length > AGAIN.form ? "" : kept, to: url.pathname + url.search.slice(0, 400), of: nameOf(cookie) };
      try {
        /** @type {[string, object]} */
        const [to, stash] = access ? [`${accessLogout(access)}?returnTo=${encodeURIComponent(redirectUri)}`, {}] : await loginAt(true);
        // A page and not a redirect: a form of ours may only lead to our own address.
        return htmlResponse(plain("Please confirm it's you to continue.", `</p><p class="act"><a class="btn" href="${esc(to)}">Sign in again</a></p><p><a href="${esc(again.to)}">Not now</a>`), 403, [
          ["set-cookie", setCookie("labyrinth_oidc", await seal(cfg.cookieSecret, { ...stash, began: Date.now(), again }), LOGIN_TTL, BASE)],
        ]);
      } catch (err) {
        return htmlResponse(plain(`The login could not be reached, so nothing was changed: ${err.message}. `, `<a href="${esc(again.to)}">Back</a>.`), 502);
      }
    }
  }
  // The one line about a newer version is on every page, so it travels with
  // the session to where the pages get their top (shell.js).
  const [owner, analyst] = ["owner", "analyst"].map((least) => mayBe(role, least));
  const newer = entry.refuse || !owner ? "" : await newerVersion(env);
  // So does the one that says a site is on a list of dangerous ones (flags.js).
  const low = entry.refuse || !analyst ? 0 : await import("./usage.js").then(async ({ allowance, runningLow }) => (allowance(env) ? runningLow(await readDoc(env, KEYS.usage)) : 0));
  const danger = entry.refuse || !analyst || env.LABYRINTH_FLAG_CHECK_OFF ? [] : await import("./flags.js").then(async ({ flagged }) => flagged(await readDoc(env, KEYS.flags)));
  // And how many things stopped working (health.js).
  const wrong = entry.refuse || !owner || !env.LABYRINTH_DB ? 0 : await import("./runs.js").then(async ({ wrongNow }) => wrongNow(await readDoc(env, KEYS.health), Math.floor(Date.now() / 1000))).catch(() => 0);
  // And the typeface, what is left of the setup, and whether the key still works.
  let own = {};
  if (!entry.refuse) {
    const [{ readOptions }, { setupLeft, refusedSince }] = await Promise.all([import("./options.js"), import("./setup.js")]);
    const [options, keyDoc] = await Promise.all([readOptions(env), readDoc(env, KEYS.key)]);
    own = { font: who.font || options.font, theme: who.theme || options.theme, refused: owner && refusedSince(keyDoc), bare: owner && !canQuery(env), setup: name === "setup" || !owner ? 0 : await setupLeft(env, options, { email: session.email, host: url.host }) };
    // Nothing to show yet, so the way to get there instead.
    if (name === "home" && own.bare) return new Response(null, { status: 302, headers: { location: pages.setup, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  // Which account's records the page shows, where there is more than one (accounts.js).
  let shown = env;
  let picked = "";
  if (env.LABYRINTH_ACCOUNT) {
    const { SHOWN, CHOICE, chosenAccount } = await import("./accounts.js");
    if (name && SHOWN.includes(name)) {
      const asked = url.searchParams.get("account");
      // The page of a bot is reached from everywhere, so it shows all of them.
      const which = chosenAccount(env, asked ?? (name === "bot" ? "" : readCookie(request, CHOICE) || ""));
      shown = ofAccount(env, which);
      if (asked !== null && ["home", "live", "gangs", "known", "wanted", "history", "payloads"].includes(name) && !url.searchParams.has("piece") && !env.LABYRINTH_ACCOUNTS_UNREAD) picked = setCookie(CHOICE, which, 90 * 86400, BASE);
    }
  }
  const answer = await entry.show(request, shown, { url, session: { ...session, role, as: as && { role: as, token }, name: who.name, elsewhere: owner && elsewhere ? token : "", newer, danger, low, wrong, ...own }, token, base: BASE, home: HOME, pages, form });
  if (picked) answer.headers.append("set-cookie", picked);
  // The app's description and its icons, and no other file: Chrome loads them as the page would.
  const policy = answer.headers.get("content-security-policy") || "";
  if (policy.includes("img-src data:")) answer.headers.set("content-security-policy", policy.replace("img-src data:", `manifest-src ${url.origin}${pages.app}; img-src data: ${ICONS.map((name) => url.origin + pages[name]).join(" ")}`));
  // A press that worked ends in a way back to the page, and a download in a file.
  if (form && answer.status === 303) await noteChange(env, session.email, saidOf(name, form));
  if (entry.logs && request.method === "GET" && answer.status === 200) await noteChange(env, session.email, entry.logs(url.searchParams), { once: isFurther(url.searchParams) ? 3600 : 0 });
  // A new key is shown on the page that answers, so there is no way back from it.
  if (form && name === "sites" && form.get("do") === "key" && answer.status === 200) await noteChange(env, session.email, saidOf(name, form));
  if (owner || !(answer.headers.get("content-type") || "").startsWith("text/html")) return answer;
  return new Response(request.method === "HEAD" ? null : forRole(await answer.text(), role, name), answer);
}

const ICONS = ["icon192", "icon512", "maskable"];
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
//   open    true for a file that holds no data and asks for no login.
//   logs    what a download from it is called in the change log, "" for one that is
//           not worth a line: the research data comes in pages, and is one download.
// Who may open it and press what is in people.js. A page not named there is an
// owner's.
// A page that should also be a tab is one more line in NAV, in shell.js.
const PAGES = {
  home: { show: activity },
  live: { back: true, show: async (request, env, context) => (await import("./live.js")).live(request, env, context) },
  liveNew: { refuse: true, show: async (request, env) => (await import("./live.js")).liveNew(request, env) },
  liveRoom: { refuse: true, show: async (request, env, context) => (await import("./live.js")).liveRoom(request, env, context) },
  learn: { post: true, back: true, show: async (request, env, context) => (await import("./learn.js")).learn(request, env, context) },
  history: { back: true, show: async (request, env, context) => (await import("./history.js")).history(request, env, context) },
  sites: { post: true, back: true, show: async (request, env, context) => (await import("./sites.js")).sites(request, env, context) },
  daedalus: { post: true, back: true, show: async (request, env, context) => (await import("./wizard.js")).wizard(request, env, context) },
  payloads: { back: true, post: true, show: async (request, env, context) => (await import("./payloads.js")).payloads(request, env, context) },
  known: { back: true, show: async (request, env, context) => (await import("./known.js")).known(request, env, context) },
  bot: { post: true, show: async (request, env, context) => (await import("./bot.js")).bot(request, env, context) },
  gangs: { post: true, back: true, show: async (request, env, context) => (await import("./gangs.js")).gangs(request, env, context) },
  reports: { post: true, back: true, show: async (request, env, context) => (await import("./reports.js")).reports(request, env, context) },
  wanted: { post: true, back: true, show: async (request, env, context) => (await import("./wanted.js")).wanted(request, env, context) },
  way: { back: true, show: async (request, env, context) => (await import("./way.js")).way(request, env, context) },
  trials: { post: true, back: true, show: async (request, env, context) => (await import("./experiments.js")).trials(request, env, context) },
  inter: { refuse: true, show: async (request) => (await import("./fonts.js")).font(request, "inter") },
  mono: { refuse: true, show: async (request) => (await import("./fonts.js")).font(request, "mono") },
  app: { refuse: true, show: async (request, env, { base }) => (await import("./app.js")).manifest(request, base) },
  ...Object.fromEntries(ICONS.map((name) => [name, { open: true, show: async (request) => (await import("./app.js")).icon(request, name) }])),
  feed: { refuse: true, logs: (asked) => (asked.get("what") === "block" ? "downloaded the block list" : "read the data feed"), show: async (request, env, context) => (await import("./feed.js")).feed(request, env, context) },
  settings: { post: true, back: true, show: async (request, env, context) => (await import("./settings.js")).settings(request, env, context) },
  setup: { back: true, show: async (request, env, context) => (await import("./settings.js")).setup(request, env, context) },
  export: { refuse: true, logs: (asked) => `downloaded ${Object.hasOwn(FILES, asked.get("what") || "") ? FILES[asked.get("what")] : "raw data"}${asked.has("all") && asked.get("what") === "experiment-texts" ? ", with those in use" : ""}`, show: async (request, env, context) => (await import("./export.js")).exportPage(request, env, context) },
};

// Draws a page for the check after an update (page-check.js) and gives back its status and
// nothing else. No address leads here: only the Worker's own clock asks for it.
export async function drawn(env, name, query) {
  const base = dashboardBase(env);
  const pages = dashboardPages(base);
  const url = new URL(`https://${String(env.LABYRINTH_DASHBOARD_HOST || "").trim() || "localhost"}${pages[name]}?${query}`);
  let shown = env;
  if (env.LABYRINTH_ACCOUNT) {
    const { SHOWN, chosenAccount } = await import("./accounts.js");
    if (SHOWN.includes(name)) shown = ofAccount(env, chosenAccount(env, ""));
  }
  const session = { email: "", role: "owner", name: "" };
  const answer = await PAGES[name].show(new Request(url), shown, { url, session, token: "", base, home: pages.home, pages, form: null });
  if (answer.body) await answer.body.cancel();
  return answer.status;
}

const FILES = {
  probes: "every probe", misses: "every miss", addresses: "the list of addresses", columns: "the list of columns",
  "experiment-visitors": "research data: visitors", "experiment-days": "research data: sums of each day", "experiment-plans": "research data: who got what", "experiment-log": "research data: what was changed", "experiment-choices": "research data: all ways", "experiment-texts": "research data: lines that Claude wrote", "experiment-notes": "research data: the weekly notes", "experiment-note": "a weekly note", "experiment-columns": "the meanings of the research data",
};
// Its other pages. They belong to the line of the first one, but who begins with one of them gets a line too.
const isFurther = (asked) => /^experiment-/.test(asked.get("what") || "") && Number(asked.get("page")) > 1;

const VIEW_COOKIE = "labyrinth_view";
async function activity(request, env, { url, session, base, home, pages }) {
  const started = Date.now();
  // The page's own address answers with its top, and the browser asks for the rest in
  // pieces (report.js). Each reads only the documents it needs.
  const asked = url.searchParams.get("piece") || "";
  // Without a choice in the address the last one counts, which the page's script wrote
  // down (report.js). It is checked like any other below.
  const chosen = ["range", "site", "known", "only"].some((name) => url.searchParams.has(name)) ? url.searchParams : new URLSearchParams((readCookie(request, VIEW_COOKIE) || "").slice(0, 300));
  const top = !["who", "latest", "busiest"].includes(asked);
  const piece = top ? "first" : asked;
  // The bots of one tool are found by their names, which takes the campaigns' document.
  const byTool = (chosen.get("only") || "").startsWith("tool:");
  const only = (needed, key) => (needed ? readShown(env, key) : null);
  const [{ report, REPORT_CSS, REPORT_JS, PEEK_JS }, { RATED_CSS, PEEK_CSS }, { forOwner }, { siteNames, normalizeSites }, { withoutKnown, verdictsOf }, { marksOf }, { nameTesters, normalizeGangs }, { normalizeNews }, rulesDoc, inbox, networks, decisions, sites, knownBots, gangsDoc, badges, newsDoc, looked] = await Promise.all([
    import("./report.js"),
    import("./others.js"),
    import("./suggest.js"),
    import("./sites-list.js"),
    import("./known.js"),
    import("./badges.js"),
    import("./gangs.js"),
    import("./news.js"),
    readDoc(env, KEYS.rules),
    only(top, KEYS.inbox),
    only(piece !== "who" || (chosen.get("only") || "").startsWith("provider:"), KEYS.networks),
    readDoc(env, KEYS.decisions),
    readDoc(env, KEYS.sites),
    import("./known.js").then(({ readKnown }) => readKnown(env)),
    only(!top || byTool, KEYS.gangs),
    top ? null : import("./badges.js").then(({ readBadges }) => readBadges(env)),
    only(piece === "who", KEYS.news),
    only(top, KEYS.looked),
  ]);
  const rules = withDecisions(normalizeRules(rulesDoc), decisions);
  const { kitOf, kitName } = await import("./kits.js");
  const kits = top && !byTool ? null : new Map([...kitOf(gangsDoc && gangsDoc.kits, rules)].map(([ip, kit]) => [ip, kitName(kit, rules)]));
  const head = !top ? "" : heading(session, base, "home", { learn: mayBe(session.role, "owner") ? forOwner(inbox, rules, { research: Boolean(env.LABYRINTH_CLAUDE_KEY), paths: looked }).total : 0 });

  // Not for the records of another account: the answers are kept for everybody.
  // Addresses recorded without a network are looked up at the public registry
  // as the page is drawn, and remembered, unless that has been switched off.
  const lookup =
    env.LABYRINTH_LOOKUP_OFF || !env.LABYRINTH_KV || (env.LABYRINTH_ACCOUNT && env.LABYRINTH_ACCOUNT !== "home")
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
  const hiding = chosen.get("known") === "hide";
  // A site that was taken off the list since is no choice any more.
  const site = chosen !== url.searchParams && (/** @type {any[]} */ (normalizeSites(sites).gone)).includes(chosen.get("site")) ? "" : chosen.get("site");
  const body = head + (top ? (await import("./accounts.js")).accountNav(env, home) : "") + (await report((text) => sql(env, text), { dataset: datasetOf(env), base: home, botPage: pages.bot, livePage: pages.live, marks: marksOf(badges), verdicts: verdictsOf(knownBots), exportBase: mayOpen(session.role, "export") ? pages.export : "", range: chosen.get("range"), site, rules, names: siteNames(sites), listed: normalizeSites(sites), own: oneOf(env), time: happened(env), account: env.LABYRINTH_ACCOUNT || "", except: withoutIgnored(env) + (hiding ? withoutKnown(knownBots) : ""), hiding, only: chosen.get("only") || "", networks, lookup, remember: true, piece, kits, news: piece === "who" ? normalizeNews(newsDoc) : null, testers: (rows) => nameTesters(rows, gangsDoc), signs: top && !byTool ? {} : normalizeGangs(gangsDoc).signs }));
  // How long the page took to draw, nearly all of it waiting for answers.
  console.log("labyrinth", "activity drawn:", JSON.stringify({ piece, range: chosen.get("range") || "", ms: Date.now() - started }));
  if (!top) return htmlResponse(body, 200, [secure(randB64url(16))]);
  const nonce = randB64url(16);
  return htmlResponse(page("Labyrinth", body, { app: base, css: REPORT_CSS + RATED_CSS + PEEK_CSS, script: REPORT_JS + PEEK_JS, nonce }), 200, [secure(nonce, true)]);
}
