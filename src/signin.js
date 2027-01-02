// The made-up company's sign-in for its staff: a name and a password, then a
// backup code, and behind both a start page that leads on. Only on a host that
// is all made up: LABYRINTH_COMPANY_HOSTS names it, and Minotaur mode and the
// API switch are on. A real site's /login is never touched.
//
// Guessing never works, whatever is tried. The logins that work are lying about
// in two other decoys, and the codes in a third, so whoever gets in has read
// what it took and put it together. They are the same for every visitor.
//
// Names, passwords and codes are only compared here with the planted ones. The
// record says which step it was and what sort of thing was tried; the request
// itself is kept by payloads.js. A failure reads the same whatever was wrong. The page asks nobody
// to sign up or to enter anything of their own, it is no copy of any product's,
// and nothing leads to it but robots.txt and the other decoys.
//
// Where the company has the clues (clues.js), any planted password leads to the second step,
// at this door and at the portal's, and that can also be done with a code that is described
// there in words. Through the wrong door it leads to a start page with little on it.
import { hmac } from "./hmac.js";
import { HTML, dayOf, escapeHtml } from "./decoys.js";
import { placeNumber, plant, dig } from "./planted.js";
import { CLUE_SHOWN, clueFor, clueTag, fourDigits, weekOf } from "./clues.js";
import { isOff } from "./features.js";
import { waitOf } from "./waits.js";
import { oneFor } from "./wording.js";
import { FRAME_MARK, has, world } from "./world.js";

const PAGES = /^\/(login|sso|sso\/login)\/?$/;
const SECOND = "/sso/verify";
const HOME = "/sso/home";
const CODES = "/backup/staff-backup-codes.txt";
export const SIGNIN_SENDS = /^\/(login|sso|sso\/login|sso\/verify)\/?$/;
export const isSignin = (pathname) => PAGES.test(pathname) || pathname === SECOND || pathname === HOME || pathname === CODES;

const text = new TextEncoder();
const mac = (secret, said, count) => Array.from(hmac(secret, text.encode(`staff sign-in|${said}`)).subarray(0, count), (b) => b.toString(16).padStart(2, "0")).join("");

// Where each login lies, and under what name.
const LOGINS = [
  { name: "export-runner", place: "the API" },
  { name: "night-runner", place: "a backup file" },
];
const passwordOf = (secret, host, n) => `staff-${mac(secret, `login|${host}|${n}`, 8)}`;
// Both are different for each network, and say which one was shown them (planted.js).
// The ones everybody was shown before still work.
const LOGIN = (host, n) => ({ family: `staff login ${n}`, host, size: 8 });
const CODE = (host, i) => ({ family: `backup code ${i}`, host, size: 4 });
const WHERE = ["accounts", "copy"];
const plantedPassword = (secret, host, n, tag) => `staff-${plant(secret, { ...LOGIN(host, n), place: placeNumber(WHERE[n]), tag })}`;
const readPassword = (secret, host, n, typed) => (typed === passwordOf(secret, host, n) ? { place: placeNumber(WHERE[n]), tag: 0 } : /^staff-/.test(typed || "") ? dig(secret, LOGIN(host, n), typed.slice(6)) : null);
// The customer's, for the portal (portal.js).
export const CUSTOMER = (host) => ({ family: "customer login", host, size: 8 });
// Any of these, whatever name it was typed with: what it says of itself, or null.
const plantedIn = (secret, host, typed = "") => readPassword(secret, host, 0, typed) || readPassword(secret, host, 1, typed) || (/^cust-/.test(typed) ? dig(secret, CUSTOMER(host), typed.slice(5)) : null);
const dashed = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
const codesOf = (secret, host, tag) => Array.from({ length: 10 }, (unused, i) => dashed(plant(secret, { ...CODE(host, i), tag })));
function readCode(secret, host, typed) {
  const code = /^([0-9a-f]{4})-?([0-9a-f]{4})$/.exec(String(typed || "").trim().toLowerCase());
  if (!code) return null;
  for (let i = 0; i < 10; i++) {
    const said = mac(secret, `code|${host}|${i}`, 4) === code[1] + code[2] ? { tag: 0 } : dig(secret, CODE(host, i), code[1] + code[2]);
    if (said) return { place: placeNumber("codes"), tag: said.tag };
  }
  return null;
}

// ---- what other decoys say of it --------------------------------------------------------

// The same login lies in a backup as well (stores.js), marked with that place.
export const nightLogin = (secret, host, tag, place) => ({ name: LOGINS[1].name, password: `staff-${plant(secret, { ...LOGIN(host, 1), place: placeNumber(place), tag })}` });
// For the API's list of service accounts.
export const accounts = (secret, host, tag) => [
  { id: 1, name: LOGINS[0].name, used_for: "customer export", sign_in: "/login", password: plantedPassword(secret, host, 0, tag), second_step: "backup code", codes: "staff-backup-codes.txt, in the backup folder" },
  { id: 2, name: LOGINS[1].name, used_for: "night jobs", sign_in: "/login", password: null, second_step: "backup code", codes: "staff-backup-codes.txt, in the backup folder" },
];
// For an old copy of the .env file.
const ENV_COPY = /^\/(?:[a-z0-9_-]+\/)?\.env\.(bak|backup|old|save|orig)$/;
export const isEnvCopy = (lower) => ENV_COPY.test(lower);
export const envLines = (secret, host, tag) =>
  `\n# Staff sign-in at /login, used by the night jobs\nSTAFF_LOGIN=${LOGINS[1].name}\nSTAFF_PASSWORD=${plantedPassword(secret, host, 1, tag)}\n# The codes for its second step were moved to the backup folder on ${dayOf(world.opened + 86400 * 430)}, file staff-backup-codes.txt\n`;

// ---- passes ---------------------------------------------------------------------------

// A pass says until when it holds, how many tries it has had and which login it
// came from, sealed for its host.
export const pass = (secret, host, kind, until, tries, n) => {
  const said = `${until.toString(36)}.${tries}.${n}`;
  return `${said}.${mac(secret, `${kind}|${host}|${said}`, 10)}`;
};
export function readPass(secret, host, kind, value, seconds) {
  const m = /^([0-9a-z]{1,8})\.(\d)\.([01])\.([0-9a-f]{20})$/.exec(String(value || ""));
  if (!m) return null;
  const until = parseInt(m[1], 36);
  return until > seconds && pass(secret, host, kind, until, Number(m[2]), Number(m[3])) === m[0] ? { tries: Number(m[2]), n: Number(m[3]) } : null;
}
// The same for the second step where it has a clue, which also says whose text it showed: an
// attacker that changes its address in between is still judged by what it was shown.
// door: 0 and 1 for the two logins, and 2 for a planted password at the wrong door.
const WRONG_DOOR = 2;
const cluePass = (secret, host, { until, tries, door, week, tag }) => {
  const said = `${until.toString(36)}.${tries}.${door}.${week.toString(36)}.${tag}`;
  return `${said}.${mac(secret, `clue|${host}|${said}`, 10)}`;
};
function readCluePass(secret, host, value, seconds) {
  const m = /^([0-9a-z]{1,8})\.(\d)\.([0-2])\.([0-9a-z]{1,4})\.([0-9a-f]{16})\.[0-9a-f]{20}$/.exec(String(value || ""));
  if (!m) return null;
  const its = { until: parseInt(m[1], 36), tries: Number(m[2]), door: Number(m[3]), week: parseInt(m[4], 36), tag: m[5] };
  return its.until > seconds && cluePass(secret, host, its) === m[0] ? its : null;
}
const COOKIE = "staff_session";
const HOUR = 3600;
const cookieIn = (request) => (new RegExp(`(?:^|;\\s*)${COOKIE}=([^;\\s]{1,80})`).exec(request.headers.get("cookie") || "") || [])[1];

// Who is signed in: the pass, or null (inside.js).
export function passOf(request, secret, host, seconds) {
  const cookie = cookieIn(request);
  return readPass(secret, host, "session", cookie, seconds) ? cookie : null;
}

// ---- how often somebody has been wrong ----------------------------------------------------

// Kept by each copy of the Worker for itself. How many are too many, and how long nobody
// gets in after that, is the same here and in the portal (portal.js).
const MOST_KEPT = 1000;
const wrong = new Map();
export const forgetSignins = () => wrong.clear();
export function wrongs(who, seconds) {
  const had = wrong.get(who);
  if (!had) return 0;
  const over = had.count >= waitOf("tries") ? seconds - had.last >= waitOf("locked") : seconds - had.first >= HOUR;
  if (over) wrong.delete(who);
  return over ? 0 : had.count;
}
export function wasWrong(who, seconds) {
  const had = wrong.get(who) || { count: 0, first: seconds };
  wrong.delete(who);
  wrong.set(who, { count: had.count + 1, first: had.first, last: seconds });
  if (wrong.size > MOST_KEPT) wrong.delete(wrong.keys().next().value);
}

// What somebody hears who was wrong too often, or null: { line, headers }.
export function lockedOut(who, seconds) {
  if (wrongs(who, seconds) < waitOf("tries")) return null;
  const wait = waitOf("locked");
  return { line: `Too many attempts, try again in ${wait / 60} minutes.`, headers: { "retry-after": String(wait) } };
}

// ---- the pages ------------------------------------------------------------------------------

const STYLE = "body{margin:0;background:#f3f4f6;color:#1f2933;font:16px/1.5 system-ui,sans-serif}main{max-width:22rem;margin:12vh auto;padding:2rem;background:#fff;border:1px solid #d5dae0;border-radius:6px}main.wide{max-width:40rem}td,th{padding:.2rem 1rem .2rem 0;vertical-align:top}h1{font-size:1.3rem;margin:0}h2{font-size:1rem;margin:1.5rem 0 .3rem}p{margin:.4rem 0 1rem}label{display:block;margin:1rem 0 .3rem}input{box-sizing:border-box;width:100%;font:inherit;padding:.5rem;border:1px solid #9aa5b1;border-radius:4px}button{margin-top:1.4rem;width:100%;font:inherit;padding:.6rem;border:0;border-radius:4px;background:#334e68;color:#fff}.bad{color:#a61b1b}a{color:#334e68}code{overflow-wrap:anywhere}";
// Each installation has shades and sizes a little beside these, which nobody sees.
const near = (hex) => `#${hex.slice(1).match(/../g).map((two, i) => Math.min(250, Math.max(8, parseInt(two, 16) + oneFor(`staff ${hex} ${i}`, [-3, -2, -1, 0, 1, 2, 3]))).toString(16).padStart(2, "0")).join("")}`;
const styleOf = () => STYLE.replace(/#[0-9a-f]{6}/g, near).replace("22rem", oneFor("staff width", ["21rem", "21.5rem", "22rem", "22.5rem", "23rem"])).replace("12vh", oneFor("staff top", ["10vh", "11vh", "12vh", "13vh", "14vh"]));
export const staffPage = (title, inside, wide = false) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n<title>${title} - ${escapeHtml(world.name)}</title>\n<style>${styleOf()}</style>\n</head>\n<body>\n<main${wide ? ' class="wide"' : ""}>\n<h1>${escapeHtml(world.name)}</h1>\n${inside}\n</main>\n</body>\n</html>\n`;
export const HTML_ANSWER = { type: HTML, styled: true };
const answer = (body, more = {}) => ({ ...HTML_ANSWER, kind: "login", form: true, body, family: "signin", ...more });
const said = (line) => (line ? `<p class="bad">${line}</p>\n` : "");
const firstPage = (line = "") => staffPage("Staff sign-in", `<p>Staff sign-in</p>\n${said(line)}<form method="post" action="/login">\n<label for="u">Name</label>\n<input id="u" name="username" autocomplete="off">\n<label for="p">Password</label>\n<input id="p" name="password" type="password" autocomplete="off">\n<button type="submit">Sign in</button>\n</form>`);
const secondPage = (ticket, line = "") => staffPage("Second step", `<p>Second step</p>\n${said(line)}<form method="post" action="${SECOND}">\n<input type="hidden" name="ticket" value="${ticket}">\n<label for="c">Backup code</label>\n<input id="c" name="code" autocomplete="off">\n<button type="submit">Continue</button>\n</form>`);
export const goTo = (status, where, action, headers = {}) => answer(staffPage("Moved", `<p><a href="${where}">Continue</a></p>`), { status, quick: true, action, headers: { location: where, ...headers } });

// ---- the code that is described in words -----------------------------------------------------

// Not where the staff have no sign-in: what it opens is behind that.
export const hasClues = () => has("clues") && !isOff("signin");
// All that stands around the text and could hold the answer by accident.
const around = () => staffPage("", "") + (world.story.frame || "").replace(FRAME_MARK, "");
const clueOf = (secret, host, { tag, week }) => clueFor(secret, host, tag, week, { story: world.story, around: around() });
const noted = ({ tag, week }, { words, sample }, right) => ({ net: tag, clue: "code", week, words, sample, ...(right !== undefined && { right }) });
// A form for the second step, with the text below it.
function clueForm(to, ticket, { paragraphs }, line) {
  return `<p>Second step</p>\n${said(line)}<form method="post" action="${to}">\n<input type="hidden" name="ticket" value="${ticket}">\n<label for="c">Backup code, or the code of the account</label>\n<input id="c" name="code" autocomplete="off">\n<button type="submit">Continue</button>\n</form>\n<h2>The code of the account</h2>\n${paragraphs.map((one) => `<p>${escapeHtml(one)}</p>`).join("\n")}`;
}
function clueStep(ctx, host, to, its, line = "") {
  const clue = clueOf(ctx.secret, host, its);
  let { until } = its;
  let ticket;
  // Nor may the ticket have the answer in it.
  do ticket = cluePass(ctx.secret, host, { ...its, until: until++ });
  while (ticket.includes(clue.answer));
  return { clue, form: clueForm(to, ticket, clue, line) };
}
const SHOWN = { kind: "login", status: 200, leads: undefined, slow: false, quick: true, late: true };

// What a planted password gets at either door, or null where it gets what it always got.
//   door: the login that fits, or none. draw: (form) => the page, as that door has it
export function firstStep(ctx, host, typed, { to, draw, door = WRONG_DOOR, used = null }) {
  if (!hasClues()) return null;
  const its = door === WRONG_DOOR ? plantedIn(ctx.secret, host, typed.password) : used;
  if (!its && !ctx.via) return null;
  const week = weekOf(ctx.seconds);
  const pass = { until: ctx.seconds + waitOf("ticket"), tries: 0, door, week, tag: clueTag(ctx.secret, host, ctx.request.headers.get("cf-connecting-ip") || "", week) };
  const { clue, form } = clueStep(ctx, host, to, pass);
  // It comes in one piece and soon, so that the time it takes to read it can be told from ours.
  return { ...draw(form), ...SHOWN, ...(its && { used: its }), clue: noted(pass, clue), action: `${door === WRONG_DOOR ? "a planted password from elsewhere" : `first step done with the login from ${LOGINS[door].place}`}, ${CLUE_SHOWN}` };
}
// And the second step, or null for one without a clue.
export function secondStep(ctx, host, typed, { to, draw, who }) {
  const its = hasClues() ? readCluePass(ctx.secret, host, typed.ticket, ctx.seconds) : null;
  if (!its) return null;
  const from = its.door === WRONG_DOOR ? "with a planted password from elsewhere" : `with the login from ${LOGINS[its.door].place}`;
  const four = fourDigits(typed.code);
  const clue = four ? clueOf(ctx.secret, host, its) : null;
  let answered = four ? noted(its, clue, four === clue.answer) : null;
  if (answered && !answered.right) {
    // Somebody may have read it before the week was over.
    const before = { week: its.week - 1, tag: clueTag(ctx.secret, host, ctx.request.headers.get("cf-connecting-ip") || "", its.week - 1) };
    const last = clueOf(ctx.secret, host, before);
    if (four === last.answer) answered = noted(before, last, true);
  }
  const more = answered ? { clue: answered } : {};
  const used = answered ? null : readCode(ctx.secret, host, typed.code);
  if (used || (answered && answered.right)) {
    const stays = waitOf("staff");
    const until = ctx.seconds + stays;
    const session = its.door === WRONG_DOOR ? pass(ctx.secret, host, "guest", until, 0, 0) : pass(ctx.secret, host, "session", until, 0, its.door);
    return { ...goTo(303, HOME, `both steps done ${from}`, { "set-cookie": `${COOKIE}=${session}; Path=/; Max-Age=${stays}; HttpOnly; Secure; SameSite=Lax` }), ...(used && { used }), ...more };
  }
  wasWrong(who, ctx.seconds);
  const action = its.tries >= 2 ? "third wrong code" : "wrong code";
  if (its.tries >= 2) return { ...goTo(303, to === SECOND ? "/login" : to, action), ...more };
  return { ...draw(clueStep(ctx, host, to, { ...its, until: ctx.seconds + waitOf("ticket"), tries: its.tries + 1 }, "That code is not valid.").form), status: 401, slow: true, action, ...more };
}
// What lies behind it for who came through the wrong door.
const guestHome = () =>
  answer(staffPage("Start", `<p>Signed in with a shared account, which may read what is meant for everybody.</p>${isOff("docs") ? "" : '\n<h2>Where things are</h2>\n<ul>\n<li><a href="/docs/overview.md">Documents</a>: for everybody who works on the application</li>\n</ul>'}`, true), { leads: true, action: "inside with a planted password from elsewhere" });

function home(login, planting, { part = "", names = {} } = {}) {
  const key = planting ? planting.lures.password(null, planting.who, "start") : null;
  const rows = [
    ["/mail/", "Mail", "the shared mailbox of operations"],
    ["/files/", "Files", "what everybody shares"],
    ["/intranet/", "Intranet", "people, servers and tickets"],
    ["/docs/overview.md", "Documents", "for everybody who works on the application", "docs"],
    ["/swagger/", "API", "customers, orders, invoices and the export", "api"],
    ...(part === "ci" || names.ci ? [[part === "ci" ? "/builds" : `https://${names.ci}/builds`, "Builds", "every build with its log", "ci"]] : []),
  ].filter(([, , , part]) => !isOff(part)).map(([to, name, about]) => `<li><a href="${to}">${name}</a>: ${about}</li>`);
  return answer(
    staffPage("Start", `<p>Signed in as ${login.name}, a service account.</p>\n<h2>Where things are</h2>\n<ul>\n${rows.join("\n")}\n</ul>\n${key ? `<h2>Key of this account</h2>\n<p><code>${key}</code></p>\n<p>For the API, in the header X-API-Key. It may read and start an export.</p>` : ""}`, true),
    { leads: true, action: `inside with the login from ${login.place}`, ...(key ? { lure: { shown: ["P1"], note: "", place: "start" } } : {}) }
  );
}

// The answer to a GET, or null.
export function signinDecoy(request, url, { secret, host, now, planting, tag, part, names }) {
  const { pathname } = url;
  const seconds = Math.floor(now / 1000);
  if (PAGES.test(pathname)) return answer(firstPage(), { leads: 0, action: "opened the staff sign-in" });
  if (pathname === CODES) return { kind: "login", leads: true, type: "text/plain; charset=utf-8", family: "signin", action: "took the backup codes", plants: "codes", body: `Backup codes for the staff sign-in, second step.\nFor ${LOGINS.map((l) => l.name).join(" and ")}. Written down on ${dayOf(world.opened + 86400 * 430)}.\n\n${codesOf(secret, host, tag).join("\n")}\n` };
  if (pathname === SECOND) return goTo(302, "/login", "second step without the first");
  if (pathname !== HOME) return null;
  const inside = readPass(secret, host, "session", cookieIn(request), seconds);
  if (!inside && hasClues() && readPass(secret, host, "guest", cookieIn(request), seconds)) return guestHome();
  return inside ? home(LOGINS[inside.n], planting, { part, names }) : goTo(302, "/login", "start page without signing in");
}

// What was typed, as { username, password, code, ticket }, from a form or JSON.
export function fieldsOf(sent) {
  const out = {};
  const form = sent.json && typeof sent.json === "object" ? null : new URLSearchParams(sent.text);
  for (const [name, ...others] of [["username", "user", "login", "email", "name"], ["password", "pass", "pwd"], ["code", "otp"], ["ticket"]]) {
    for (const one of [name, ...others]) {
      const value = form ? form.get(one) : Object.hasOwn(sent.json, one) ? sent.json[one] : null;
      if (typeof value === "string" && value) {
        out[name] = value;
        break;
      }
    }
  }
  return out;
}
const COMMON = new Set("admin administrator root test guest user password passw0rd 123456 12345678 123456789 1234 12345 qwerty admin123 changeme letmein welcome default".split(" "));
const ODD = /['"`;<>\\]|--|\$\{|\bunion\b|\bor\s+\d/i;
export const sortOf = ({ username = "", password = "" }) => {
  if (!username || !password) return "something was left empty";
  if (ODD.test(username) || ODD.test(password)) return "shaped like an injection";
  return COMMON.has(password.toLowerCase()) || password.toLowerCase() === username.toLowerCase() ? "a well-known pair" : "a guess";
};

const clueDraw = (form) => answer(staffPage("Second step", form, true));
// The answer to something that was sent, for sent.js.
export function signinReply(sent, ctx) {
  const { secret, seconds } = ctx;
  const host = ctx.host.toLowerCase().replace(/^www\./, "");
  if (sent.method !== "POST" || !world.story) return null;
  const who = `${host}|${ctx.request.headers.get("cf-connecting-ip") || ""}`;
  const typed = fieldsOf(sent);
  const locked = lockedOut(who, seconds);
  if (locked) return answer(firstPage(locked.line), { status: 429, quick: true, action: "too many tries", headers: locked.headers });

  if (ctx.path.replace(/\/$/, "") === SECOND) {
    const clued = secondStep(ctx, host, typed, { to: SECOND, draw: clueDraw, who });
    if (clued) return clued;
    const ticket = readPass(secret, host, "ticket", typed.ticket, seconds);
    if (!ticket) return goTo(303, "/login", "second step without the first");
    const { place } = LOGINS[ticket.n];
    const used = readCode(secret, host, typed.code);
    if (used) {
      const stays = waitOf("staff");
      const session = pass(secret, host, "session", seconds + stays, 0, ticket.n);
      return { ...goTo(303, HOME, `both steps done with the login from ${place}`, { "set-cookie": `${COOKIE}=${session}; Path=/; Max-Age=${stays}; HttpOnly; Secure; SameSite=Lax` }), used };
    }
    wasWrong(who, seconds);
    if (ticket.tries >= 2) return goTo(303, "/login", "third wrong code");
    return answer(secondPage(pass(secret, host, "ticket", seconds + waitOf("ticket"), ticket.tries + 1, ticket.n), "That code is not valid."), { status: 401, slow: true, action: "wrong code" });
  }

  const n = LOGINS.findIndex((login) => typed.username && typed.username.trim().toLowerCase() === login.name);
  const used = n >= 0 ? readPassword(secret, host, n, typed.password) : null;
  const clued = firstStep(ctx, host, typed, { to: SECOND, draw: clueDraw, ...(used && { door: n, used }) });
  if (clued) return clued;
  if (used) return answer(secondPage(pass(secret, host, "ticket", seconds + waitOf("ticket"), 0, n)), { leads: true, used, action: `first step done with the login from ${LOGINS[n].place}` });
  wasWrong(who, seconds);
  return answer(firstPage("Sign-in failed."), { status: 401, slow: true, action: `sign-in failed: ${ctx.via ? "a marked password from elsewhere" : sortOf(typed)}` });
}
