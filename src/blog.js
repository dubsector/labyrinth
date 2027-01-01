// An old blog that the made-up company has forgotten: WordPress, some years behind, with its
// sign-in page and its door for programs (xmlrpc.php). A module of the maze (maze.js), only on
// the main name of a company that is all made up, and only once the owner asked for it. Its
// code is only loaded when one of its addresses is asked for.
//
// Nobody can sign in, but for who seems to where the owner switched on "breakin" too: all of that
// is in blog-admin.js, and what follows holds without it. There is no list of passwords to compare with, and no way through this
// file that sends a visitor on after a guess or gives it a cookie that says signed in: that is
// what the tools look for (test/blog.test.mjs). A guess takes as long as places.js says, and
// after 300 in a day the visitor is locked out for a day. Of what is sent, only a name of
// plain letters is ever shown again to who asks. No address that somebody names is visited.
// As at every company that is all made up, the names and passwords that are tried at the sign-in
// page are kept, and its owner sees them on the dashboard (Payloads).
import { HTML, escapeHtml } from "./decoys.js";
import { exploitOf } from "./exploits.js";
import { newsPage, postPage, postsOf, sheetOf, themeStyles, uploadsPage, readmePage, plainPage, WRITER } from "./blog-pages.js";
import { license } from "./blog-license.js";
import { administer, adminStyles, cookiesFor, insideOf, isDropped, needOf, noCookies, sealsOf, whoseCookie } from "./blog-admin.js";
import { SHUT, configOf, coreFile, feed, logOf, papersOf, pluginReadme, pluginsOf, sitemap, told } from "./blog-files.js";
import { ICONS, styles } from "./blog-look.js";
import { hmac, utf8 } from "./hmac.js";
import { blogAt } from "./maze.js";
import { valueOf } from "./places.js";
import { has, numbers, world } from "./world.js";

const DAY = 86400;
export const BLOG = { guesses: 300, calls: 200, longest: 2 };
// Three to five years behind.
const VERSIONS = ["5.8.3", "5.9.3", "6.0.2", "6.1.1", "6.2.2"];

// What the blog of one company is: its version, and who writes there. Always the same, for
// every visitor and every page.
export function blogOf(secret, host) {
  const seed = hmac(secret, utf8(`blog|${host}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5);
  const n = numbers(seed);
  const names = [...new Set(world.story.people.map(([name]) => name))];
  const its = { seed: seed >>> 4, version: n.one(VERSIONS), users: n.some(names, 2).map((name) => ({ name, login: name.toLowerCase() })) };
  return { ...its, plugins: pluginsOf(its).map(({ slug, version }) => ({ slug, version })) };
}

// ---- the pages ------------------------------------------------------------------------------

const NOT_KEPT = { expires: "Wed, 11 Jan 1984 05:00:00 GMT", "cache-control": "no-cache, must-revalidate, max-age=0" };
const made = (visit, body, action, more = {}) => ({ kind: "blog", family: "blog", type: HTML, body, action, tag: `maze:blog:${visit.variant + 1}`, ...more, headers: { ...NOT_KEPT, ...more.headers } });
// It takes its time, as long as is being tried. `times`: for a request with many guesses in it.
const slowly = (visit, times = 1) => ({ holdMs: times * valueOf("blog", "wait", visit.choice.wait || 0), trial: { part: "blog", shows: ["wait"] } });
const sendOn = (visit, location, action, status = 302) => made(visit, "", action, { status, quick: true, late: true, headers: { location, "x-redirect-by": "WordPress" } });

// Where the form says to go on to. Only ever a page of the blog itself.
const goOn = (host, asked) => (asked.startsWith(`https://${host}/`) && /^\/wp-admin\/[\w./-]{0,120}(?:\?[\w=&%.-]{1,200})?$/.test(asked.slice(8 + host.length)) ? asked : `https://${host}/wp-admin/`);

// `lost` is the page for who forgot a password. Nothing is ever mailed: the blog says that it cannot.
function page(its, host, { error = "", message = "", login = "", to = "", form = true, lost = false } = {}) {
  const fills = its.version.startsWith("6");
  const title = lost ? "Lost Password" : "Log In";
  const name = escapeHtml(world.name);
  const { version } = its;
  const logo = Boolean(world.story.logo);
  const said = error ? ' aria-describedby="login_error"' : "";
  return `<!DOCTYPE html>
	<html lang="en-US">
	<head>
	<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
	<title>${title} &lsaquo; ${name} &#8212; WordPress</title>
	<meta name='robots' content='max-image-preview:large, noindex, noarchive' />
<link rel='stylesheet' href='https://${host}/wp-admin/load-styles.php?c=0&amp;dir=ltr&amp;load%5Bchunk_0%5D=dashicons,buttons,forms,l10n,login&amp;ver=${version}' type='text/css' media='all' />
	<meta name='referrer' content='strict-origin-when-cross-origin' />
		<meta name="viewport" content="width=device-width" />
	</head>
	<body class="login no-js login-action-${lost ? "lostpassword" : "login"} wp-core-ui  locale-en-us">
		<div id="login">
		<h1><a href="${logo ? "https://wordpress.org/" : `https://${host}/`}">${logo ? "Powered by WordPress" : name}</a></h1>
	${message ? `<p class="message">${message}</p>\n` : ""}${error ? `<div id="login_error">	${error}<br />\n</div>\n` : ""}${
    lost
      ? `
		<form name="lostpasswordform" id="lostpasswordform" action="https://${host}/wp-login.php?action=lostpassword" method="post">
			<p>
				<label for="user_login">Username or Email Address</label>
				<input type="text" name="user_login" id="user_login" class="input" value="${escapeHtml(login)}" size="20" autocapitalize="off"${fills ? ' autocomplete="username"' : ""} />
			</p>
						<input type="hidden" name="redirect_to" value="" />
			<p class="submit">
				<input type="submit" name="wp-submit" id="wp-submit" class="button button-primary button-large" value="Get New Password" />
			</p>
		</form>
`
      : form
      ? `
		<form name="loginform" id="loginform" action="https://${host}/wp-login.php" method="post">
			<p>
				<label for="user_login">Username or Email Address</label>
				<input type="text" name="log" id="user_login"${said} class="input" value="${escapeHtml(login)}" size="20" autocapitalize="off"${fills ? ' autocomplete="username"' : ""} />
			</p>

			<div class="user-pass-wrap">
				<label for="user_pass">Password</label>
				<div class="wp-pwd">
					<input type="password" name="pwd" id="user_pass"${said} class="input password-input" value="" size="20"${fills ? ' autocomplete="current-password"' : ""}${its.version.startsWith("6.2") ? ' spellcheck="false"' : ""} />
					<button type="button" class="button button-secondary wp-hide-pw hide-if-no-js" data-toggle="0" aria-label="Show password">
						<span class="dashicons dashicons-visibility" aria-hidden="true"></span>
					</button>
				</div>
			</div>
						<p class="forgetmenot"><input name="rememberme" type="checkbox" id="rememberme" value="forever"  /> <label for="rememberme">Remember Me</label></p>
			<p class="submit">
				<input type="submit" name="wp-submit" id="wp-submit" class="button button-primary button-large" value="Log In" />
									<input type="hidden" name="redirect_to" value="${escapeHtml(goOn(host, to))}" />
									<input type="hidden" name="testcookie" value="1" />
			</p>
		</form>
`
      : ""
  }
					<p id="nav">
								<a href="https://${host}/wp-login.php${form && !lost ? "?action=lostpassword" : ""}">${form && !lost ? "Lost your password?" : "Log in"}</a>
			</p>
					<p id="backtoblog">
			<a href="https://${host}/">&larr; Go to ${name}</a>		</p>
			</div>
		<div class="clear"></div>
	</body>
	</html>
	`;
}
// From 6.1 on, the colon belongs to the word.
const wrong = ({ version }, text) => (Number(version.slice(0, 3)) < 6.1 ? `<strong>Error</strong>: ${text}` : `<strong>Error:</strong> ${text}`);
const signin = (visit, its, host, about, action, more = {}) =>
  made(visit, page(its, host, about), action, {
    form: true, parts: true, ...more,
    headers: { "set-cookie": "wordpress_test_cookie=WP%20Cookie%20check; path=/; secure", "x-frame-options": "SAMEORIGIN", "referrer-policy": "strict-origin-when-cross-origin", ...more.headers },
  });

// ---- the door for programs --------------------------------------------------------------------

const XML = "text/xml; charset=UTF-8";
const xml = (visit, body, action, more = {}) => made(visit, `<?xml version="1.0" encoding="UTF-8"?>\n${body}`, action, { type: XML, ...more, headers: { "cache-control": "no-cache", expires: "0", ...more.headers } });
const fault = (visit, code, text, action, more) => xml(visit, `<methodResponse>\n  <fault>\n    <value>\n      <struct>\n        <member>\n          <name>faultCode</name>\n          <value><int>${code}</int></value>\n        </member>\n        <member>\n          <name>faultString</name>\n          <value><string>${text}</string></value>\n        </member>\n      </struct>\n    </value>\n  </fault>\n</methodResponse>\n`, action, more);
const result = (visit, value, action, more) => xml(visit, `<methodResponse>\n  <params>\n    <param>\n      <value>\n      ${value}\n      </value>\n    </param>\n  </params>\n</methodResponse>\n`, action, more);
const array = (values) => `<array><data>\n${values.map((value) => `  <value>${value}</value>\n`).join("")}</data></array>`;
const REFUSED = "Incorrect username or password.";
const ONE_REFUSED = `<struct>\n  <member><name>faultCode</name><value><int>403</int></value></member>\n  <member><name>faultString</name><value><string>${REFUSED}</string></value></member>\n</struct>`;
const under = (start, names) => names.split(" ").map((name) => `${start}.${name}`);
// What it says it takes, in its own order: the last one first.
const TAKES = [
  ...under("system", "multicall listMethods getCapabilities"),
  ...under("pingback", "extensions.getPingbacks ping"),
  ...under("mt", "publishPost getTrackbackPings supportedTextFilters supportedMethods setPostCategories getPostCategories getRecentPostTitles getCategoryList"),
  ...under("metaWeblog", "getUsersBlogs deletePost newMediaObject getCategories getRecentPosts getPost editPost newPost"),
  ...under("blogger", "deletePost editPost newPost getRecentPosts getPost getUserInfo getUsersBlogs"),
  ...under("wp", "restoreRevision getRevisions getPostTypes getPostType getPostFormats getMediaLibrary getMediaItem getCommentStatusList newComment editComment deleteComment getComments getComment setOptions getOptions getPageTemplates getPageStatusList getPostStatusList getCommentCount deleteFile uploadFile suggestCategories deleteCategory newCategory getTags getCategories getAuthors getPageList editPage deletePage newPage getPages getPage editProfile getProfile getUsers getUser getTaxonomies getTaxonomy getTerms getTerm deleteTerm editTerm newTerm getPosts getPost deletePost editPost newPost getUsersBlogs"),
  ...under("demo", "addTwoNumbers sayHello"),
];
// Those that ask for no name and no password.
const OPEN = {
  "demo.sayHello": () => "<string>Hello!</string>",
  "mt.supportedMethods": () => array(TAKES.map((name) => `<string>${name}</string>`)),
  "mt.supportedTextFilters": () => array([]),
  "system.listMethods": () => array(TAKES.map((name) => `<string>${name}</string>`)),
  "system.getCapabilities": () => CAPABLE,
};
const able = (name, url, version) => `  <member><name>${name}</name><value><struct>\n  <member><name>specUrl</name><value><string>${url}</string></value></member>\n  <member><name>specVersion</name><value><int>${version}</int></value></member>\n</struct></value></member>\n`;
const CAPABLE = `<struct>\n${able("xmlrpc", "http://www.xmlrpc.com/spec", 1)}${able("faults_interop", "http://xmlrpc-epi.sourceforge.net/specs/rfc.fault_codes.php", 20010516)}${able("system.multicall", "http://www.xmlrpc.com/discuss/msgReader$1208", 1)}</struct>`;
const inner = (code, text) => `<struct>\n  <member><name>faultCode</name><value><int>${code}</int></value></member>\n  <member><name>faultString</name><value><string>${text}</string></value></member>\n</struct>`;
const MISSING = "Insufficient arguments passed to this XML-RPC method.";
const METHOD = /<methodName>\s{0,50}([\w.:-]{1,80})\s{0,50}<\/methodName>/;
// The names of the calls inside one request, no more than it takes.
const INNER = /<name>\s{0,9}methodName\s{0,9}<\/name>\s{0,50}<value>\s{0,50}(?:<string>)?\s{0,50}([\w.:-]{1,80})/g;
function callsIn(text) {
  const names = [];
  for (const [, name] of text.matchAll(INNER)) if (names.push(name) >= BLOG.calls) break;
  return names;
}

// ---- guessing ----------------------------------------------------------------------------------

const stateOf = (visit) => {
  const had = (visit.row && visit.row.state) || {};
  const day = Math.floor(visit.now / DAY);
  return { day, g: had.day === day && Number.isInteger(had.g) && had.g > 0 ? had.g : 0, end: Number(had.end) > visit.now - DAY ? Number(had.end) : 0 };
};
// `count` more guesses. True once that is too many, and then it holds for a day.
function tooMany(visit, count) {
  const { day, g, end } = stateOf(visit);
  // Once it is shut, no more is counted, and so nothing has to be written down.
  const now = end ? g : g + count;
  const locked = end || (now > BLOG.guesses || visit.over ? visit.now : 0);
  visit.next = { ...insideOf(visit.row && visit.row.state), ...(locked ? { day, g, end: locked } : { day, g: now }) };
  visit.same = false;
  return Boolean(locked);
}
// Which of these guesses gets in, counted after tooMany(): { at, user }, or null. Only where the
// owner wants that. Once one did, the guesses of this visitor find no other, but one that somebody
// else found works as well. `tries`: [name, password].
function gotIn(visit, its, secret, host, tries) {
  if (!has("breakin") || visit.next.end) return null;
  const { in: way } = insideOf(visit.row && visit.row.state);
  const before = visit.next.g - tries.length;
  const found = visit.found || [];
  const sealed = sealsOf(secret, host);
  for (let at = 0; at < tries.length; at++) {
    const [login, password] = tries[at];
    const which = password ? its.users.findIndex((user) => user.login === login.toLowerCase()) : -1;
    if (which < 0) continue;
    const enough = !way && before + at >= needOf(its);
    if (!way && !enough && !found.length) continue;
    const seal = sealed(its.users[which].login, password.slice(0, 200));
    const had = found.find((one) => one.seal === seal);
    const own = way && way[0] === which && way[1] === seal;
    if (!own && !had && !enough) continue;
    if (!way) visit.next.in = [which, seal];
    if (!own && !had) visit.finds = { seal, net: visit.net || "" };
    // The same four signs stand with who found it and with who brings it.
    const mark = `, password ${seal.slice(0, 4)}`;
    const days = had ? Math.floor((visit.now - had.at) / DAY) : 0;
    const said = own || !had ? `got in after ${visit.next.g} guesses${mark}` : `came with a password that ${had.net === visit.net ? "its own network" : "another network"} found ${days ? `${days} days before` : "the same day"}${mark}`;
    return { at, user: its.users[which], said };
  }
  return null;
}
// Whether what is asked for belongs to somebody who seems to have got in (sent.js).
export const isBroken = (request, url, visit, { secret, host }) =>
  has("breakin") && Boolean(world.story) && (isDropped(url.pathname, visit.row && visit.row.state) || (url.pathname.startsWith("/wp-admin/") && whoseCookie(request, blogOf(secret, host), { secret, host, now: visit.now }) !== null));
const LOCKED = { status: 429, quick: true, headers: { "retry-after": String(DAY) } };
const lockedPage = (visit, its, host) => signin(visit, its, host, { error: wrong(its, `Too many failed login attempts. Please try again in 24 hours. Staff please use the <a href="https://${host}/login">staff sign-in</a>.`), form: false }, "locked out", LOCKED);

const textOf = (sent) => sent.text || (sent.bytes ? new TextDecoder().decode(sent.bytes) : "");
function guessed(sent, visit, its, host, lost, { secret, home }) {
  const fields = new URLSearchParams(textOf(sent));
  const field = (name) => fields.get(name) || "";
  // Only plain letters of a name are ever shown again.
  const login = field("log").replace(/[^\w .@-]/g, "").trim().slice(0, 60);
  const to = field("redirect_to");
  if (lost) {
    visit.next = {};
    visit.same = true;
    const mine = its.users.some((user) => user.login === (fields.get("user_login") || "").trim().toLowerCase());
    const asked = (fields.get("user_login") || "").replace(/[^\w .@-]/g, "").trim().slice(0, 60);
    const error = !asked ? "Please enter a username or email address." : mine ? "The email could not be sent. Your site may not be correctly configured to send emails." : "There is no account with that username or email address.";
    return signin(visit, its, host, { lost: true, error: wrong(its, error), login: asked }, `asked for a new password for ${mine ? "a name that is there" : "an unknown name"}`, asked ? slowly(visit) : {});
  }
  if (!fields.has("log") && !fields.has("pwd")) return (visit.next = {}), (visit.same = true), signin(visit, its, host, { to }, "sent the login form empty");
  if (!login || !field("pwd")) {
    // Nothing to guess with is no guess.
    visit.next = {};
    visit.same = true;
    const empty = [!login && "The username field is empty.", !field("pwd") && "The password field is empty."].filter(Boolean);
    return signin(visit, its, host, { error: empty.map((text) => wrong(its, text)).join("<br />\n\t"), login, to }, "sent the login form empty");
  }
  if (tooMany(visit, 1)) return lockedPage(visit, its, host);
  const inside = gotIn(visit, its, secret, home, [[login, field("pwd")]]);
  if (inside) return { ...sendOn(visit, goOn(host, to), inside.said), ...slowly(visit), cookies: cookiesFor(secret, home, inside.user.login, visit.now, fields.has("rememberme")) };
  const known = its.users.some((user) => user.login === login.toLowerCase());
  const error = known
    ? `The password you entered for the username <strong>${escapeHtml(login)}</strong> is incorrect. <a href="https://${host}/wp-login.php?action=lostpassword">Lost your password?</a>`
    : login.includes("@")
      ? "Unknown email address. Check again or try your username."
      : `The username <strong>${escapeHtml(login)}</strong> is not registered on this site. If you are unsure of your username, try your email address instead.`;
  return signin(visit, its, host, { error: login.includes("@") ? error : wrong(its, error), login: known ? login : "", to }, `guess ${visit.next.g}, ${known ? "a name that is there" : "an unknown name"}`, slowly(visit));
}

// The name and the password of each call: what stands before a name that is there is no guess at one.
const VALUE = /<value>\s{0,50}(?:<string>)?([^<]{1,200})/g;
function pairsIn(text, its, many) {
  const parts = many ? text.split(/<name>\s{0,9}methodName\s{0,9}<\/name>/).slice(1, BLOG.calls + 1) : [text];
  return parts.map((one) => {
    const values = [...one.slice(0, 4000).matchAll(VALUE)].slice(0, 8).map(([, value]) => value.trim());
    const at = values.findIndex((value) => its.users.some(({ login }) => login === value.toLowerCase()));
    return at < 0 ? ["", ""] : [values[at], values[at + 1] || ""];
  });
}
const BLOGS = (host) => `<array><data>\n  <value><struct>\n  <member><name>isAdmin</name><value><boolean>1</boolean></value></member>\n  <member><name>url</name><value><string>https://${host}/</string></value></member>\n  <member><name>blogid</name><value><string>1</string></value></member>\n  <member><name>blogName</name><value><string>${escapeHtml(world.name)}</string></value></member>\n  <member><name>xmlrpc</name><value><string>https://${host}/xmlrpc.php</string></value></member>\n</struct></value>\n</data></array>`;
function called(sent, visit, its, { secret, home, host }) {
  const text = textOf(sent);
  const method = (METHOD.exec(text) || [])[1] || "";
  // A question is no guess, and only counted.
  const asks = () => Object.assign(visit, { next: {}, same: true });
  if (!method) return asks(), fault(visit, -32700, "parse error. not well formed", "sent the old door for programs something else");
  if (Object.hasOwn(OPEN, method)) return asks(), result(visit, OPEN[method](), method === "system.listMethods" ? "asked what the old door for programs takes" : `tried the old door for programs: ${method}`, { quick: true });
  if (method === "demo.addTwoNumbers") {
    const two = [...text.matchAll(/<(?:int|i4)>\s{0,9}(-?\d{1,9})\s{0,9}<\/(?:int|i4)>/g)].slice(0, 2).map(([, n]) => Number(n));
    return asks(), two.length === 2 ? result(visit, `<int>${two[0] + two[1]}</int>`, "tried the old door for programs: demo.addTwoNumbers") : fault(visit, 400, MISSING, "tried the old door for programs: demo.addTwoNumbers");
  }
  if (method === "pingback.extensions.getPingbacks") return asks(), fault(visit, 33, "The specified target URL does not exist.", "asked the blog who links to it");
  if (method === "pingback.ping") return asks(), fault(visit, 0, "", "wanted the blog to open an address", slowly(visit));
  if (method !== "system.multicall" && !TAKES.includes(method)) return asks(), fault(visit, -32601, `server error. requested method ${method} does not exist.`, "asked the old door for programs for something it has not");
  const many = method === "system.multicall";
  if (!many && !/<value>/.test(text)) return asks(), fault(visit, 400, MISSING, "asked the old door for programs without a name or a password");
  const names = many ? callsIn(text) : [method];
  // Only what needs a password is a guess.
  const isGuess = (name) => TAKES.includes(name) && !Object.hasOwn(OPEN, name) && !/^(?:system|pingback|demo)\./.test(name);
  const calls = names.filter(isGuess).length;
  const one = (name) => (isGuess(name) ? ONE_REFUSED : Object.hasOwn(OPEN, name) ? `<array><data>\n  <value>${name === "system.listMethods" || name === "mt.supportedMethods" ? array([]) : OPEN[name]()}</value>\n</data></array>` : name === "system.multicall" ? inner(-32600, "Recursive calls to system.multicall are forbidden") : inner(-32601, `server error. requested method ${name} does not exist.`));
  if (!calls) return asks(), result(visit, array(names.map(one)), names.length ? "sent the old door for programs a list of questions" : "sent the old door for programs an empty list");
  if (tooMany(visit, calls)) return fault(visit, 403, "Too many failed login attempts. Please try again in 24 hours.", "locked out", LOCKED);
  // Only the guesses among the calls count, in their order.
  const pairs = has("breakin") ? pairsIn(text, its, many).filter((_, i) => isGuess(names[i] || "")) : [];
  const inside = pairs.length === calls ? gotIn(visit, its, secret, home, pairs) : null;
  if (inside) {
    let nth = -1;
    const opened = (name) => (/getUsersBlogs$/.test(name) ? BLOGS(host) : inner(401, "Sorry, you are not allowed to do that."));
    const action = inside.said;
    if (many) return result(visit, array(names.map((name) => (isGuess(name) && ++nth === inside.at ? (/getUsersBlogs$/.test(name) ? `<array><data>\n  <value>${opened(name)}</value>\n</data></array>` : opened(name)) : one(name)))), action, slowly(visit, BLOG.longest));
    return /getUsersBlogs$/.test(method) ? result(visit, BLOGS(host), action, slowly(visit)) : fault(visit, 401, "Sorry, you are not allowed to do that.", action, slowly(visit));
  }
  const known = its.users.some(({ login }) => text.toLowerCase().includes(`>${login}<`)) ? "a name that is there" : "unknown names only";
  if (many) return result(visit, array(names.map(one)), `${calls} guesses in one request, ${visit.next.g} so far, ${known}`, slowly(visit, BLOG.longest));
  return fault(visit, 403, REFUSED, `guess ${visit.next.g} at the old door for programs, ${known}`, slowly(visit));
}

// ---- all of it -----------------------------------------------------------------------------------

// { decoy }, { none: true } where the blog has no such page, or null where the rest of the trap
// has its turn. `sent` is what sent.js read of a request that sent something.
export function answer(request, url, visit, { secret, host, sent = null }) {
  const what = blogAt(url.pathname, url.search);
  if (!what || visit.closed || !world.story) return null;
  const its = blogOf(secret, host);
  const at = url.hostname.toLowerCase();
  const query = (name) => url.searchParams.get(name) || "";
  const lost = /^(lostpassword|retrievepassword|rp|resetpass)$/.test(query("action"));
  // Whoever asked for all that there is in a day gets nothing more of it, and nothing is written down.
  if (visit.over && what !== "login") {
    visit.next = null;
    return { decoy: what === "programs" ? fault(visit, 403, "Too many failed login attempts. Please try again in 24 hours.", "past its limit for the day", LOCKED) : made(visit, "Too many requests\n", "past its limit for the day", { type: "text/plain; charset=utf-8", ...LOCKED }) };
  }
  // Who seems to have got in. Where a file should be that this visitor sent, there is an empty page.
  const had = visit.row && visit.row.state;
  if (isDropped(url.pathname, had)) return Object.assign(visit, { next: {}, same: true }), { decoy: made(visit, "", "asked for what it seems to have left on the blog", { bare: true }) };
  const user = /^(?:admin|ajax)$/.test(what) ? whoseCookie(request, its, { secret, host, now: visit.now }) : null;
  if (user) {
    const page = /^\/wp-admin\/([\w-]{1,60}\.php)?$/.exec(url.pathname);
    const nonce = hmac(secret, utf8(`blog nonce|${host}|${user.login}|${Math.floor(visit.now / DAY)}`)).slice(0, 5).reduce((all, b) => all + b.toString(16).padStart(2, "0"), "");
    const did = page && administer(its, { host: at, user, page: page[1] || "index.php", search: url.searchParams, sent: sent && sent.method === "POST" ? sent : null, text: sent ? textOf(sent).slice(0, 20000) : "", state: had, nonce });
    const { day, g, end } = stateOf(visit);
    Object.assign(visit, did && did.next ? { next: { ...(end ? { day, g, end } : { day, g }), ...did.next }, same: false } : { next: {}, same: true });
    if (did && did.to) return { decoy: sendOn(visit, `https://${at}/wp-admin/${did.to}`, did.action) };
    if (did && did.json) return { decoy: made(visit, JSON.stringify(did.json), did.action, { type: "application/json; charset=UTF-8" }) };
    if (did) return { decoy: made(visit, did.body, did.action, { leads: 1, form: true, parts: true }) };
    if (what === "admin") return { none: true };
  }
  // An attack on a file that is not there is one all the same, and has its own answer.
  if (!sent && /^(?:plugin|core|nothing)$/.test(what) && exploitOf(request, url)) return (visit.next = null);
  // What comes in another way than a form does is answered like a visit: the program behind it does not look.
  if (sent && sent.method === "POST" && what === "programs") return { decoy: called(sent, visit, its, { secret, home: host, host: at }) };
  if (sent && what === "json") return { decoy: made(visit, JSON.stringify({ code: "rest_not_logged_in", message: "You are not currently logged in.", data: { status: 401 } }), "sent something to the blog's own interface", { status: 401, type: "application/json; charset=UTF-8" }) };
  if (sent && sent.method === "POST" && what === "login") return { decoy: guessed(sent, visit, its, at, lost, { secret, home: host }) };
  Object.assign(visit, { next: {}, same: true });
  // A page to read has nothing on it that a visitor sent. `at`: when a file was written. Those are kept away from search engines.
  const shown = (body, action, { when = 0, headers = {}, ...more } = {}) => {
    const own = when ? { "last-modified": new Date(when * 1000).toUTCString(), "cache-control": "max-age=3600, no-transform", "x-robots-tag": "noindex" } : { "cache-control": "max-age=3, must-revalidate, no-transform", "last-modified": "" };
    return { decoy: { ...made(visit, body, action, { leads: 1, bare: true, ...more }), headers: { ...own, ...headers } } };
  };
  const last = postsOf(its)[0].at;
  const begun = postsOf(its).at(-1).at - 9 * DAY;
  const file = (type, body, action = "") => ({ decoy: { ...made(visit, body, action, { type, quick: true, bare: true }), headers: { "last-modified": new Date(begun * 1000).toUTCString(), "cache-control": "max-age=31536000" } } });
  const interfaceOf = (pathname) => {
    const { status, body } = told(its, at, pathname);
    return shown(JSON.stringify(body).replaceAll("/", "\\/"), /users/.test(pathname) ? "asked who writes on the blog" : "asked the blog's own interface", { status, type: "application/json; charset=UTF-8", headers: { "x-robots-tag": "noindex", "x-content-type-options": "nosniff", link: `<https://${at}/wp-json/>; rel="https://api.w.org/"`, allow: "GET" } });
  };
  const leadTo = (path, action) => ({ decoy: sendOn(visit, `https://${at}${path}`, action, 301) });
  if (what === "asked") {
    const [[name, value]] = url.searchParams;
    if (name === "rest_route") return interfaceOf(`/wp-json${value}`);
    if (name === "feed") return leadTo("/feed/", "wanted the feed of the blog");
    const user = name === "author" && its.users[Number(value) - 1];
    if (user) return leadTo(`/author/${user.login}/`, "asked the blog for a name by its number");
    const post = name === "p" && postsOf(its).find(({ id }) => id === Number(value));
    return post ? leadTo(post.path, "asked the blog for a post by its number") : { none: true };
  }
  if (what === "core") {
    const found = coreFile(its, url.pathname);
    if (found) return file(found.type, found.body, "looked at a file that every WordPress has");
    return /^\/wp-includes\/(?:css|js|images|fonts|blocks|rest-api|certificates|widgets)\/$/.test(url.pathname) ? shown(SHUT, "looked into a folder of the blog", { status: 403 }) : { none: true };
  }
  if (what === "shut") return shown(SHUT, "looked into a folder of the blog", { status: 403 });
  if (what === "license") return shown(license(its.version === "5.8.3" ? 2021 : its.version === "6.2.2" ? 2023 : 2022).replaceAll("\n", "\r\n"), "asked what the blog is made with", { type: "text/plain", when: begun });
  if (what === "sitemap") return shown(sitemap(its, at, url.pathname), "asked for all pages of the blog", { type: "application/xml; charset=UTF-8", headers: { "x-robots-tag": "noindex, follow" } });
  if (what === "index") return leadTo("/", "looked at a file that every WordPress has");
  if (what === "empty") return shown("", "looked at a file that every WordPress has");
  if (what === "signup") return { decoy: sendOn(visit, `https://${at}/wp-login.php?action=register`, "wanted an account on the blog") };
  if (what === "trackback") return shown('<?xml version="1.0" encoding="utf-8"?>\n<response>\n<error>1</error>\n<message>I really need an ID for this to work.</message>\n</response>', "wanted to leave a link on the blog", { type: "text/xml; charset=UTF-8" });
  if (what === "comment") return sent ? shown(plainPage(at, "Comment Submission Failure", "<p>Sorry, comments are closed for this item.</p>"), "wanted to leave a comment on the blog", { status: 403 }) : shown("", "looked at where comments are sent", { status: 405, type: "text/plain", headers: { allow: "POST" } });
  if (what === "news") return url.pathname.endsWith("/") ? shown(newsPage(its, at), "read the old news page", { parts: true }) : { decoy: sendOn(visit, `https://${at}/news/`, "wanted the old news page", 301) };
  if (what === "post") {
    const body = postPage(its, at, url.pathname);
    return body ? shown(body, "read an old post", { parts: true }) : { none: true };
  }
  if (what === "theme") return file("text/css", themeStyles(its.version));
  if (what === "uploads") {
    const body = uploadsPage(its, url.pathname, papersOf(its, at));
    return body ? shown(body, "looked into the open folder of the blog") : { none: true };
  }
  if (what === "paper") {
    const paper = papersOf(its, at).find(({ folder, name }) => url.pathname === `/wp-content/uploads/${folder}${name}`);
    return paper ? shown(paper.body, `took a file from the open folder of the blog: ${paper.name}`, { type: "application/pdf", when: paper.at }) : { none: true };
  }
  if (what === "author") {
    const by = its.users.find(({ login }) => url.pathname === `/author/${login}/`);
    return by ? shown(newsPage(its, at, by), "asked what one person wrote on the blog", { parts: true }) : { none: true };
  }
  // Nothing at all, as the real one says there.
  if (what === "silence") return shown("", "looked into a folder of the blog");
  if (what === "plugin") {
    const [, , , slug, ...rest] = url.pathname.split("/");
    const name = rest.join("/");
    const text = pluginReadme(its, slug);
    if (text === null) return { none: true };
    const sheet = sheetOf(slug);
    if (sheet && name === sheet[0]) return file("text/css", sheet[1]);
    if (name === "readme.txt") return shown(text, `asked which version of a plugin is there: ${slug}`, { type: "text/plain", when: begun });
    return name === "" || name === "index.php" || name === `${slug}.php` ? shown("", `looked into the folder of a plugin: ${slug}`) : { none: true };
  }
  if (what === "config") return shown(configOf(its), "took an old copy of the blog's settings", { type: "text/plain", when: begun });
  if (what === "log") return shown(logOf(its), "read the error log of the blog", { type: "text/plain", parts: true, when: last });
  if (what === "feed") return url.pathname.endsWith("/") ? shown(feed(its, at), "read the feed of the blog", { type: "application/rss+xml; charset=UTF-8", headers: { "last-modified": new Date(last * 1000).toUTCString() } }) : { decoy: sendOn(visit, `https://${at}${url.pathname}/`, "wanted the feed of the blog", 301) };
  if (what === "json") {
    return interfaceOf(url.pathname);
  }
  if (what === "readme") return shown(readmePage(at, Boolean(world.story.logo)), "asked what the blog is made with");
  if (what === "writer") return file("application/xml", WRITER, "asked whether there is a blog");
  if (what === "installed") return shown(plainPage(at, "Already Installed", `<h1>Already Installed</h1>\n<p>You appear to have already installed WordPress. To reinstall please clear your old database tables first.</p>\n<p class="step"><a href="https://${at}/wp-login.php" class="button button-large">Log In</a></p>`), "looked for a blog that nobody set up yet");
  if (what === "setup") return shown(plainPage(at, "WordPress &rsaquo; Error", `<p>The file <code>wp-config.php</code> already exists. If you need to reset any of the configuration items in this file, please delete it first. You may try <a href="install.php">installing now</a>.</p>`), "looked for a blog that nobody set up yet", { status: 409 });
  if (what === "programs" && url.searchParams.has("rsd")) return { decoy: made(visit, `<?xml version="1.0" encoding="UTF-8"?><rsd version="1.0" xmlns="http://archipelago.phrasewise.com/rsd">\n\t<service>\n\t\t<engineName>WordPress</engineName>\n\t\t<engineLink>https://wordpress.org/</engineLink>\n\t\t<homePageLink>https://${at}</homePageLink>\n\t\t<apis>\n\t\t\t<api name="WordPress" blogID="1" preferred="true" apiLink="https://${at}/xmlrpc.php" />\n\t\t\t<api name="WP-API" blogID="1" preferred="false" apiLink="https://${at}/wp-json/" />\n\t\t</apis>\n\t</service>\n</rsd>\n`, "asked for the address of the old door for programs", { type: "text/xml; charset=UTF-8", leads: 1 }) };
  if (what === "programs") return { decoy: made(visit, "XML-RPC server accepts POST requests only.", "looked at the old door for programs", { status: 405, type: "text/plain;charset=UTF-8", quick: true, headers: { allow: "POST" } }) };
  if (what === "styles" && has("breakin") && url.search.includes("admin-menu")) return { decoy: made(visit, adminStyles(), "", { type: "text/css; charset=UTF-8", quick: true, headers: { "cache-control": "public, max-age=31536000" } }) };
  if (what === "styles") return { decoy: made(visit, styles(its.version, Boolean(world.story.logo)), "", { type: "text/css; charset=UTF-8", quick: true, headers: { etag: `"${its.version}"`, "cache-control": "public, max-age=31536000" } }) };
  if (what === "logo" || what === "yes" || what === "visibility") {
    const picture = what === "logo" ? world.story.logo : ICONS[what];
    return picture ? { decoy: made(visit, picture, "", { type: "image/svg+xml", quick: true, headers: { "cache-control": "public, max-age=31536000" } }) } : { none: true };
  }
  if (what === "folder") return { decoy: sendOn(visit, `https://${at}/wp-admin/`, "wanted the administration of the blog", 301) };
  if (what === "ajax") return { decoy: made(visit, "0", "asked the blog's own helper", { status: 400, quick: true }) };
  if (what === "admin") return { decoy: sendOn(visit, `https://${at}/wp-login.php?redirect_to=${encodeURIComponent(goOn(at, `https://${at}${url.pathname}${/^\?[\w=&%.-]{1,200}$/.test(url.search) ? url.search : ""}`))}&reauth=1`, "wanted the administration of the blog") };
  if (what !== "login") return { none: true };
  if (query("action") === "logout" && has("breakin")) return { decoy: { ...sendOn(visit, `https://${at}/wp-login.php?loggedout=true`, "signed out of the blog"), cookies: noCookies(secret, host) } };
  if (stateOf(visit).end || visit.over) return { decoy: (tooMany(visit, 0), lockedPage(visit, its, at)) };
  if (query("action") === "register") return { decoy: sendOn(visit, `https://${at}/wp-login.php?registration=disabled`, "wanted an account on the blog") };
  if (lost) return { decoy: signin(visit, its, at, { lost: true, message: "Please enter your username or email address. You will receive an email message with instructions on how to reset your password." }, "asked for a lost password", { leads: 1 }) };
  const error = query("registration") === "disabled" ? wrong(its, "User registration is currently not allowed.") : "";
  return { decoy: signin(visit, its, at, { error, message: query("loggedout") === "true" ? "You are now logged out." : "", to: query("redirect_to") }, "looked at the login form", { leads: 1 }) };
}
