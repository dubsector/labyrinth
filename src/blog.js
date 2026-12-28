// An old blog that the made-up company has forgotten: WordPress, some years behind, with its
// sign-in page and its door for programs (xmlrpc.php). A module of the maze (maze.js), only on
// the main name of a company that is all made up, and only once the owner asked for it. Its
// code is only loaded when one of its addresses is asked for.
//
// Nobody can sign in. There is no list of passwords to compare with, and no way through this
// file that sends a visitor on after a guess or gives it a cookie that says signed in: that is
// what the tools look for (test/blog.test.mjs). A guess takes as long as places.js says, and
// after 300 in a day the visitor is locked out for a day. Of what is sent, only a name of
// plain letters is ever shown again. No address that somebody names is visited.
import { HTML, escapeHtml } from "./decoys.js";
import { ICONS, styles } from "./blog-look.js";
import { hmac, utf8 } from "./hmac.js";
import { blogAt } from "./maze.js";
import { valueOf } from "./places.js";
import { numbers, world } from "./world.js";

const DAY = 86400;
export const BLOG = { guesses: 300, calls: 200, longest: 2 };
// Three to five years behind.
const VERSIONS = ["5.8.3", "5.9.3", "6.0.2", "6.1.1", "6.2.2"];

// What the blog of one company is: its version, and who writes there. Always the same, for
// every visitor and every page.
export function blogOf(secret, host) {
  const n = numbers(hmac(secret, utf8(`blog|${host}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
  const names = [...new Set(world.story.people.map(([name]) => name))];
  return { version: n.one(VERSIONS), users: n.some(names, 2).map((name) => ({ name, login: name.toLowerCase() })) };
}

// ---- the pages ------------------------------------------------------------------------------

const NOT_KEPT = { expires: "Wed, 11 Jan 1984 05:00:00 GMT", "cache-control": "no-cache, must-revalidate, max-age=0" };
const made = (visit, body, action, more = {}) => ({ kind: "blog", family: "blog", type: HTML, body, action, tag: `maze:blog:${visit.variant + 1}`, ...more, headers: { ...NOT_KEPT, ...more.headers } });
// It takes its time, as long as is being tried. `times`: for a request with many guesses in it.
const slowly = (visit, times = 1) => ({ holdMs: times * valueOf("blog", "wait", visit.choice.wait || 0), trial: { part: "blog", shows: ["wait"] } });
const sendOn = (visit, location, action, status = 302) => made(visit, "", action, { status, quick: true, late: true, headers: { location, "x-redirect-by": "WordPress" } });

// Where the form says to go on to. Only ever a page of the blog itself.
const goOn = (host, asked) => (asked.startsWith(`https://${host}/`) && /^\/wp-admin\/[\w./-]{0,120}$/.test(asked.slice(8 + host.length)) ? asked : `https://${host}/wp-admin/`);

function page(its, host, { error = "", login = "", to = "", form = true } = {}) {
  const name = escapeHtml(world.name);
  const { version } = its;
  const logo = Boolean(world.story.logo);
  const said = error ? ' aria-describedby="login_error"' : "";
  return `<!DOCTYPE html>
	<html lang="en-US">
	<head>
	<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
	<title>Log In &lsaquo; ${name} &#8212; WordPress</title>
	<meta name='robots' content='max-image-preview:large, noindex, noarchive' />
<link rel='stylesheet' href='https://${host}/wp-admin/load-styles.php?c=0&amp;dir=ltr&amp;load%5Bchunk_0%5D=dashicons,buttons,forms,l10n,login&amp;ver=${version}' type='text/css' media='all' />
	<meta name='referrer' content='strict-origin-when-cross-origin' />
		<meta name="viewport" content="width=device-width" />
	</head>
	<body class="login no-js login-action-login wp-core-ui  locale-en-us">
		<div id="login">
		<h1><a href="${logo ? "https://wordpress.org/" : `https://${host}/`}">${logo ? "Powered by WordPress" : name}</a></h1>
	${error ? `<div id="login_error">	${error}<br />\n</div>\n` : ""}${
    form
      ? `
		<form name="loginform" id="loginform" action="https://${host}/wp-login.php" method="post">
			<p>
				<label for="user_login">Username or Email Address</label>
				<input type="text" name="log" id="user_login"${said} class="input" value="${escapeHtml(login)}" size="20" autocapitalize="off" />
			</p>

			<div class="user-pass-wrap">
				<label for="user_pass">Password</label>
				<div class="wp-pwd">
					<input type="password" name="pwd" id="user_pass"${said} class="input password-input" value="" size="20" />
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
								<a href="https://${host}/wp-login.php${form ? "?action=lostpassword" : ""}">${form ? "Lost your password?" : "Log in"}</a>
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
];
const METHOD = /<methodName>\s{0,50}([\w.:-]{1,80})\s{0,50}<\/methodName>/;
const INNER = "<name>methodName</name>";
function callsIn(text) {
  let n = 0;
  for (let at = text.indexOf(INNER); at >= 0; at = text.indexOf(INNER, at + INNER.length)) n++;
  return n;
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
  const now = g + count;
  const locked = end || (now > BLOG.guesses || visit.over ? visit.now : 0);
  visit.next = locked ? { day, g, end: locked } : { day, g: now };
  visit.same = false;
  return Boolean(locked);
}
const LOCKED = { status: 429, quick: true, headers: { "retry-after": String(DAY) } };
const lockedPage = (visit, its, host) => signin(visit, its, host, { error: wrong(its, `Too many failed login attempts. Please try again in 24 hours. Staff please use the <a href="https://${host}/login">staff sign-in</a>.`), form: false }, "locked out", LOCKED);

const textOf = (sent) => sent.text || (sent.bytes ? new TextDecoder().decode(sent.bytes) : "");
function guessed(sent, visit, its, host) {
  const fields = new URLSearchParams(textOf(sent));
  const field = (name) => fields.get(name) || "";
  // Only plain letters of a name are ever shown again.
  const login = field("log").replace(/[^\w .@-]/g, "").trim().slice(0, 60);
  const to = field("redirect_to");
  if (!login || !field("pwd")) {
    // Nothing to guess with is no guess.
    visit.next = {};
    visit.same = true;
    const empty = [!login && "The username field is empty.", !field("pwd") && "The password field is empty."].filter(Boolean);
    return signin(visit, its, host, { error: empty.map((text) => wrong(its, text)).join("<br />\n\t"), login, to }, "sent the login form empty");
  }
  if (tooMany(visit, 1)) return lockedPage(visit, its, host);
  const known = its.users.some((user) => user.login === login.toLowerCase());
  const error = known
    ? `The password you entered for the username <strong>${escapeHtml(login)}</strong> is incorrect. <a href="https://${host}/wp-login.php?action=lostpassword">Lost your password?</a>`
    : login.includes("@")
      ? "Unknown email address. Check again or try your username."
      : `The username <strong>${escapeHtml(login)}</strong> is not registered on this site. If you are unsure of your username, try your email address instead.`;
  return signin(visit, its, host, { error: wrong(its, error), login: known ? login : "", to }, `guess ${visit.next.g}, ${known ? "a name that is there" : "an unknown name"}`, slowly(visit));
}

function called(sent, visit, its) {
  const text = textOf(sent);
  const method = (METHOD.exec(text) || [])[1] || "";
  // A question is no guess, and only counted.
  const asks = () => Object.assign(visit, { next: {}, same: true });
  if (!method) return asks(), fault(visit, -32700, "parse error. not well formed", "sent the old door for programs something else");
  if (method === "system.listMethods") return asks(), result(visit, array(TAKES.map((name) => `<string>${name}</string>`)), "asked what the old door for programs takes");
  if (method === "pingback.ping") return asks(), fault(visit, 0, "", "wanted the blog to open an address", slowly(visit));
  if (method !== "system.multicall" && (!TAKES.includes(method) || /^(system|pingback)\.|^mt\.supported/.test(method))) return asks(), fault(visit, -32601, `server error. requested method ${method} does not exist.`, "asked the old door for programs for something it has not");
  const many = method === "system.multicall";
  const calls = many ? Math.min(BLOG.calls, callsIn(text)) : 1;
  if (!calls) return asks(), result(visit, array([]), "sent the old door for programs an empty list");
  if (tooMany(visit, calls)) return fault(visit, 403, "Too many failed login attempts. Please try again in 24 hours.", "locked out", LOCKED);
  const known = its.users.some(({ login }) => text.toLowerCase().includes(`>${login}<`)) ? "a name that is there" : "unknown names only";
  if (many) return result(visit, array(Array(calls).fill(ONE_REFUSED)), `${calls} guesses in one request, ${visit.next.g} so far, ${known}`, slowly(visit, BLOG.longest));
  return fault(visit, 403, REFUSED, `guess ${visit.next.g} at the old door for programs, ${known}`, slowly(visit));
}

// ---- all of it -----------------------------------------------------------------------------------

// { decoy }, { none: true } where the blog has no such page, or null where the rest of the trap
// has its turn. `sent` is what sent.js read of a request that sent something.
export function answer(request, url, visit, { secret, host, sent = null }) {
  const what = blogAt(url.pathname);
  if (!what || visit.closed || !world.story) return null;
  const its = blogOf(secret, host);
  const at = url.hostname.toLowerCase();
  if (sent) return sent.method === "POST" ? { decoy: what === "programs" ? called(sent, visit, its) : guessed(sent, visit, its, at) } : null;
  Object.assign(visit, { next: {}, same: true });
  const query = (name) => url.searchParams.get(name) || "";
  if (what === "programs") return { decoy: made(visit, "XML-RPC server accepts POST requests only.", "looked at the old door for programs", { status: 405, type: "text/plain;charset=UTF-8", quick: true, headers: { allow: "POST" } }) };
  if (what === "styles") return { decoy: made(visit, styles(its.version, Boolean(world.story.logo)), "", { type: "text/css; charset=UTF-8", quick: true, headers: { etag: `"${its.version}"`, "cache-control": "public, max-age=31536000" } }) };
  if (what === "logo" || what === "yes" || what === "visibility") {
    const picture = what === "logo" ? world.story.logo : ICONS[what];
    return picture ? { decoy: made(visit, picture, "", { type: "image/svg+xml", quick: true, headers: { "cache-control": "public, max-age=31536000" } }) } : { none: true };
  }
  if (what === "folder") return { decoy: sendOn(visit, `https://${at}/wp-admin/`, "wanted the administration of the blog", 301) };
  if (what === "ajax") return { decoy: made(visit, "0", "asked the blog's own helper", { status: 400, quick: true }) };
  if (what === "admin") return { decoy: sendOn(visit, `https://${at}/wp-login.php?redirect_to=${encodeURIComponent(goOn(at, `https://${at}${url.pathname}`))}&reauth=1`, "wanted the administration of the blog") };
  if (what !== "login") return { none: true };
  if (stateOf(visit).end || visit.over) return { decoy: (tooMany(visit, 0), lockedPage(visit, its, at)) };
  if (query("action") === "register") return { decoy: sendOn(visit, `https://${at}/wp-login.php?registration=disabled`, "wanted an account on the blog") };
  if (/^(lostpassword|retrievepassword|rp|resetpass)$/.test(query("action"))) return { decoy: signin(visit, its, at, { error: wrong(its, "Password reset is disabled. Contact the administrator."), form: false }, "asked for a lost password") };
  const error = query("registration") === "disabled" ? wrong(its, "User registration is currently not allowed.") : "";
  return { decoy: signin(visit, its, at, { error, to: query("redirect_to") }, "looked at the login form", { leads: 1 }) };
}
