// What lies behind the sign-in of the old blog (blog.js), for who seems to have guessed a
// password: a picture of WordPress's administration, drawn from the made-up company. It is
// there only while the owner has "breakin" switched on.
//
// The exception to a rule: no answer of the Maze ever shows that an attack worked, but for the
// answers of this file and the sign-in that leads here. All else holds here as well:
//
//   - Nothing that is sent is run, opened or visited, and nothing is changed by it. It is
//     kept for the owner like every payload (payloads.js).
//   - Nothing that is sent is ever given out again. The one thing remembered of a file is the name of
//     its folder, in small letters, digits and dashes. Only who sent it sees that name, and
//     where the file should be there is an empty page, for that visitor alone.
//     A password that got in works for whoever brings it, for 30 days, as it would (memory.js).
//     Nobody learns from that who found it, or what was done with it.
//   - So nothing can be published, mailed, stored or linked here for anybody else.
//
// The look follows wp-admin/css/common.css, admin-menu.css, admin-bar.css and
// dashboard.css of WordPress, Copyright by the contributors of WordPress, licensed under the
// GNU General Public License, version 2 or later. Used here under version 3 of it.
import { escapeHtml } from "./decoys.js";
import { hmac, hmacSha256, utf8 } from "./hmac.js";
import { papersOf, pluginsOf } from "./blog-files.js";
import { postsOf } from "./blog-pages.js";
import { has, mailOf, world } from "./world.js";

const DAY = 86400;
const inHex = (bytes) => bytes.reduce((all, b) => all + b.toString(16).padStart(2, "0"), "");
const hex = (secret, text) => inHex(hmac(secret, utf8(text)));

// ---- getting in -----------------------------------------------------------------------------

// How many wrong passwords it takes, always the same for one blog. The next one for a name that is there gets in.
export const needOf = (its) => 8 + (Math.floor(its.seed / 128) % 18);
// A password is only ever remembered as a seal, which says nothing without the key. One request may
// have 200 of them, so the key is made ready once.
export function sealsOf(secret, host) {
  const keyed = hmacSha256(utf8(secret));
  return (login, password) => inHex(keyed(utf8(`blog password|${host}|${login}|${password}`)).subarray(0, 6));
}

// What is remembered of who got in: [which of the names, the seal of its password, when], the
// folders it sent, and whether it changed a file of the theme.
const FOLDER = /^[a-z0-9][a-z0-9-]{1,39}$/;
export const MOST_FOLDERS = 5;
export function insideOf(state) {
  if (!has("breakin") || !state) return {};
  const { in: way, up, ed } = state;
  const good = Array.isArray(way) && (way[0] === 0 || way[0] === 1) && /^[0-9a-f]{12}$/.test(way[1]);
  return { ...(good ? { in: way.slice(0, 2) } : {}), ...(Array.isArray(up) && up.length ? { up: up.filter((name) => typeof name === "string" && FOLDER.test(name)).slice(0, MOST_FOLDERS) } : {}), ...(ed === 1 ? { ed: 1 } : {}) };
}

// The cookies of WordPress: name|until|token|seal. They are good for two days, or two weeks for
// who asked to be remembered, and open nothing but the pages below.
const sealed = (secret, host, login, until, token) => hex(secret, `blog cookie|${host}|${login}|${until}|${token}`);
const nameOf = (secret, host) => hex(secret, `blog cookie|${host}`).slice(0, 32);
export function cookiesFor(secret, host, login, now, remember) {
  const until = now + (remember ? 14 : 2) * DAY;
  const token = hex(secret, `blog token|${host}|${login}|${now}`).slice(0, 43);
  const value = [login, until, token, sealed(secret, host, login, until, token)].join("%7C");
  const name = nameOf(secret, host);
  const stays = remember ? `; expires=${new Date((until + DAY / 2) * 1000).toUTCString()}; Max-Age=${14.5 * DAY}` : "";
  return [["wordpress_sec_", "/wp-content/plugins"], ["wordpress_sec_", "/wp-admin"], ["wordpress_logged_in_", "/"]].map(([start, path]) => `${start}${name}=${value}${stays}; path=${path}; secure; HttpOnly`);
}
export const noCookies = (secret, host) => [["wordpress_sec_", "/wp-admin"], ["wordpress_logged_in_", "/"]].map(([start, path]) => `${start}${nameOf(secret, host)}=%20; expires=Thu, 01 Jan 2015 00:00:00 GMT; Max-Age=0; path=${path}`);
// Whose cookie it is, one of its.users, or null.
export function whoseCookie(request, its, { secret, host, now }) {
  if (!has("breakin")) return null;
  const sent = (request.headers.get("cookie") || "").slice(0, 8000);
  const found = /(?:^|;\s?)wordpress_(?:logged_in|sec)_([0-9a-f]{32})=([a-z]{2,20})(?:%7C|\|)(\d{10})(?:%7C|\|)([0-9a-f]{43})(?:%7C|\|)([0-9a-f]{64})(?:;|$)/i.exec(sent);
  if (!found || found[1] !== nameOf(secret, host) || Number(found[3]) < now) return null;
  return found[5] === sealed(secret, host, found[2], found[3], found[4]) ? its.users.find(({ login }) => login === found[2]) || null : null;
}

// The folder that a packed file would make, by the first name in it, or "" where it is none.
export function folderIn(bytes) {
  if (!bytes) return "";
  for (let i = 0; i + 30 < bytes.length; i++) {
    if (bytes[i] !== 0x50 || bytes[i + 1] !== 0x4b || bytes[i + 2] !== 3 || bytes[i + 3] !== 4) continue;
    const length = Math.min(200, bytes[i + 26] + 256 * bytes[i + 27]);
    const name = String.fromCharCode(...bytes.subarray(i + 30, i + 30 + length)).split("/")[0].toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return FOLDER.test(name) ? name : "plugin";
  }
  return "";
}
// Whether an address is one where a file of this visitor should be by now.
export function isDropped(pathname, state) {
  const { up = [], ed } = insideOf(state);
  const [, folder] = /^\/wp-content\/plugins\/([a-z0-9-]{2,40})\/[\w./-]{1,120}\.php$/i.exec(pathname) || [];
  if (folder) return up.includes(folder);
  return ed === 1 && /^\/wp-content\/themes\/twentytwentyone\/[\w-]{1,40}\.php$/.test(pathname);
}

// ---- the pages --------------------------------------------------------------------------------

// [address, name, what lies under it]
const MENU = [
  ["index.php", "Dashboard", [["index.php", "Home"], ["update-core.php", "Updates"]]],
  ["edit.php", "Posts", [["edit.php", "All Posts"], ["post-new.php", "Add New"]]],
  ["upload.php", "Media", [["upload.php", "Library"], ["media-new.php", "Add New"]]],
  ["edit.php?post_type=page", "Pages", []],
  ["edit-comments.php", "Comments", []],
  ["themes.php", "Appearance", [["themes.php", "Themes"], ["theme-editor.php", "Theme File Editor"]]],
  ["plugins.php", "Plugins", [["plugins.php", "Installed Plugins"], ["plugin-install.php", "Add New"], ["plugin-editor.php", "Plugin File Editor"]]],
  ["users.php", "Users", [["users.php", "All Users"], ["user-new.php", "Add New"], ["profile.php", "Profile"]]],
  ["tools.php", "Tools", [["tools.php", "Available Tools"], ["import.php", "Import"], ["export.php", "Export"], ["site-health.php", "Site Health"]]],
  ["options-general.php", "Settings", [["options-general.php", "General"], ["options-writing.php", "Writing"], ["options-reading.php", "Reading"], ["options-discussion.php", "Discussion"], ["options-media.php", "Media"], ["options-permalink.php", "Permalinks"]]],
];

// The small drawing in front of each, in the order of MENU. Our own, and not those of WordPress:
// shapes of 20 by 20, filled with the color of the text.
const DRAWN = [
  "M10 3a8 8 0 0 0-8 8c0 2.2.8 4.2 2.2 5.7h11.6A8 8 0 0 0 10 3zm-1.2 9.3 4.7-5.2-3 6.3a1.3 1.3 0 1 1-1.7-1.1z",
  "M12.5 2 18 7.5l-2 .9-3 3 .2 3.2-1.4 1.4-3.5-3.5L3 17.8 2.2 17l5.3-5.3L4 8.2l1.4-1.4 3.2.2 3-3z",
  "M2 4h16v12H2zm2 2v6.5l3.5-3.8 3 3.3 2-2 3.5 3.5V6zm8.5.7a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z",
  "M4 2h8l4 4v12H4zm2 2v12h8V7h-3V4zm1.5 5h5v1.3h-5zm0 2.8h5v1.3h-5z",
  "M3 3h14v10.5H9.5L5.5 17v-3.5H3z",
  "M16.8 2.2 18 3.4l-6.8 8.2-2.6-2.6zM7.6 10l2.5 2.5c0 3-2.3 4.8-7.6 4.8 1.7-1.2 1.5-2.3 1.8-4 .3-1.9 1.5-3.1 3.3-3.3z",
  "M6 2h1.8v4h4.4V2H14v4h1.5v3.5a5.5 5.5 0 0 1-4.5 5.4V18H9v-3.1a5.5 5.5 0 0 1-4.5-5.4V6H6z",
  "M10 3a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM3 17c0-3.5 3-5.5 7-5.5s7 2 7 5.5z",
  "M13.2 2.3a4.5 4.5 0 0 0-5.4 5.9L2.5 13.5a2.1 2.1 0 0 0 0 3l1 1a2.1 2.1 0 0 0 3 0l5.3-5.3a4.5 4.5 0 0 0 5.9-5.4L15 9.5 11.8 8.2 10.5 5z",
  "M3 4.2h14v1.6H3zm0 5h14v1.6H3zm0 5h14v1.6H3zM6 3h2v4H6zm6 5h2v4h-2zm-5 5h2v4H7z",
];
const drawn = (i) => `<div class="wp-menu-image" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20"><path fill="currentColor" fill-rule="evenodd" d="${DRAWN[i]}"/></svg></div>`;

export const adminStyles = () =>
  [
    'html{background:#f0f0f1}body{margin:0;color:#3c434a;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen-Sans,Ubuntu,Cantarell,"Helvetica Neue",sans-serif}a{color:#2271b1}a:hover{color:#135e96}*{box-sizing:border-box}',
    "#wpadminbar{position:fixed;top:0;left:0;right:0;height:32px;background:#1d2327;color:#f0f0f1;z-index:9;line-height:32px;padding:0 10px}#wpadminbar a{color:#f0f0f1;text-decoration:none;margin-right:16px}#wpadminbar .last{float:right;margin:0}",
    "#adminmenu{position:absolute;top:32px;left:0;width:160px;margin:12px 0;padding:0;list-style:none}#adminmenuback{position:fixed;top:0;bottom:0;left:0;width:160px;background:#1d2327}#adminmenu li{margin:0}#adminmenu>li>a{display:block;color:#f0f0f1;text-decoration:none;font-size:14px;line-height:18px;padding:8px 8px 8px 36px;position:relative}.wp-menu-image{position:absolute;left:8px;top:7px;height:20px;opacity:.7}#adminmenu .current .wp-menu-image,#adminmenu a:hover .wp-menu-image{opacity:1}",
    "#adminmenu>li.current>a{background:#2271b1;color:#fff}#adminmenu ul{list-style:none;margin:0;padding:7px 0 8px;background:#2c3338}#adminmenu ul a{display:block;color:#c3c4c7;color:rgba(240,246,252,.7);text-decoration:none;padding:5px 14px}#adminmenu ul .current a{color:#fff;font-weight:600}",
    "#wpcontent{margin-left:160px;padding:42px 20px 60px}h1{font-size:23px;font-weight:400;margin:0;padding:9px 0 4px;line-height:1.3;display:inline-block}.page-title-action,.button{display:inline-block;text-decoration:none;font-size:13px;line-height:2.15;min-height:30px;padding:0 10px;border:1px solid #2271b1;border-radius:3px;background:#f6f7f7;color:#2271b1;margin-left:4px;vertical-align:middle}.button-primary{background:#2271b1;color:#fff}.button-primary:hover{color:#fff}",
    ".notice{background:#fff;border:1px solid #c3c4c7;border-left:4px solid #72aee6;box-shadow:0 1px 1px rgba(0,0,0,.04);margin:5px 0 15px;padding:1px 12px}.notice p{margin:.5em 0;padding:2px}.notice-success{border-left-color:#00a32a}.notice-warning{border-left-color:#dba617}",
    ".boxes{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:12px}.postbox{background:#fff;border:1px solid #c3c4c7;box-shadow:0 1px 1px rgba(0,0,0,.04)}.postbox h2{font-size:14px;margin:0;padding:8px 12px;border-bottom:1px solid #c3c4c7}.inside{padding:0 12px 12px}.inside li{margin-bottom:8px}.inside ul{list-style:none;margin:12px 0;padding:0}",
    "table.widefat{width:100%;border:1px solid #c3c4c7;border-spacing:0;background:#fff;box-shadow:0 1px 1px rgba(0,0,0,.04);margin-top:10px}.widefat th{font-weight:400;font-size:14px;text-align:left;padding:8px 10px;border-bottom:1px solid #c3c4c7}.widefat td{padding:10px;vertical-align:top}.widefat tr.active td{background:#f0f6fc}.widefat tr.active td:first-child{border-left:4px solid #72aee6}.row{padding-top:6px}.row .delete{color:#b32d2e}",
    "#wpfooter{margin-left:160px;padding:10px 20px;color:#50575e}#wpfooter .right{float:right}.upload{max-width:600px;margin:30px auto;padding:30px;background:#f6f7f7;border:1px solid #c3c4c7;text-align:center}",
  ].join("");

const frame = (its, host, user, at, title, body) => {
  const [page] = at.split("?");
  const inside = ([address, , under]) => address === at || under.some(([a]) => a === page);
  return `<!DOCTYPE html>
<html class="wp-toolbar" lang="en-US">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<title>${title} &lsaquo; ${escapeHtml(world.name)} &#8212; WordPress</title>
<meta name='robots' content='noindex, noarchive' />
<link rel='stylesheet' href='https://${host}/wp-admin/load-styles.php?c=0&amp;dir=ltr&amp;load%5Bchunk_0%5D=dashicons,admin-bar,common,forms,admin-menu,dashboard,list-tables&amp;ver=${its.version}' type='text/css' media='all' />
</head>
<body class="wp-admin wp-core-ui no-js ${page.replace(".php", "")}-php version-${its.version.replaceAll(".", "-")} locale-en-us">
<div id="wpwrap">
<div id="adminmenuback"></div>
<ul id="adminmenu">
${MENU.map((item, i) => `<li class="menu-top${inside(item) ? " current" : ""}"><a href="${item[0]}">${drawn(i)}<div class="wp-menu-name">${item[1]}</div></a>${inside(item) && item[2].length ? `<ul class="wp-submenu">${item[2].map(([a, name]) => `<li${a === page ? ' class="current"' : ""}><a href="${a}">${name}</a></li>`).join("")}</ul>` : ""}</li>`).join("\n")}
</ul>
<div id="wpcontent">
<div id="wpadminbar"><a class="last" href="https://${host}/wp-admin/profile.php">Howdy, ${escapeHtml(user.name)}</a><a href="https://${host}/">${escapeHtml(world.name)}</a><a href="update-core.php">${its.plugins.length} updates</a><a href="post-new.php">+ New</a></div>
<div id="wpbody-content">
<div class="wrap">
${body}
</div>
</div>
</div>
<div id="wpfooter"><span class="right">Version ${its.version}</span>Thank you for creating with WordPress.</div>
</div>
</body>
</html>
`;
};

const day = (at) => new Date(at * 1000).toISOString().slice(0, 10).replaceAll("-", "/");
const table = (names, rows) => `<table class="widefat"><thead><tr>${names.map((name) => `<th>${name}</th>`).join("")}</tr></thead><tbody>\n${rows.join("\n")}\n</tbody></table>`;
const row = (cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
const notice = (text, kind = "success") => `<div id="message" class="updated notice notice-${kind} is-dismissible"><p>${text}</p></div>`;
const field = (name, value, label, type = "text") => `<tr><td><label for="${name}">${label}</label></td><td><input type="${type}" id="${name}" name="${name}" value="${escapeHtml(value)}" size="40" /></td></tr>`;
// A form with the hidden mark that the tools look for. It means nothing here, and is never checked.
const form = (v, action, inner, button) => `<form method="post" action="${action}"${/type="file"/.test(inner) ? ' enctype="multipart/form-data"' : ""}>
<input type="hidden" id="_wpnonce" name="_wpnonce" value="${v.nonce}" /><input type="hidden" name="_wp_http_referer" value="/wp-admin/${v.page}" />
${inner}
<p class="submit"><input type="submit" name="submit" id="submit" class="button button-primary" value="${button}" /></p></form>`;
const fields = (rows) => `<table class="form-table">${rows.join("")}</table>`;
const head = (title, [address, name] = [], after = "") => `<h1>${title}</h1>${address ? ` <a href="${address}" class="page-title-action">${name}</a>` : ""}${after}`;
const THEME_FILE = `<?php
/**
 * The template for displaying 404 pages (not found)
 *
 * @package WordPress
 * @subpackage Twenty_Twenty_One
 */

get_header();
?>

	<header class="page-header alignwide">
		<h1 class="page-title"><?php esc_html_e( 'Nothing here', 'twentytwentyone' ); ?></h1>
	</header>

<?php
get_footer();
`;
const editor = (title, file, text, action) => (v) => [title, `${head(title)}${v.said}
<h2>${file}</h2>${form(v, action, `<input type="hidden" name="action" value="update" /><input type="hidden" name="file" value="${file}" /><textarea name="newcontent" id="newcontent" cols="90" rows="22">${escapeHtml(text(v))}</textarea>`, "Update File")}`];
const upload = (title, name, action) => (v) => [title, `${head(title)}
<div class="upload"><p>If you have a ${name === "pluginzip" ? "plugin" : "theme"} in a .zip format, you may install or update it by uploading it here.</p>${form(v, action, `<input type="file" id="${name}" name="${name}" accept=".zip" />`, "Install Now")}</div>`];
const write = (title, post) => (v) => {
  const it = post && (postsOf(v.its).find(({ id }) => id === v.post) || postsOf(v.its)[0]);
  return [title, `${head(title)}${v.said}${form(v, "post.php", `${it ? `<input type="hidden" name="post_ID" value="${it.id}" />` : ""}<input type="hidden" name="action" value="editpost" /><p><input type="text" name="post_title" size="60" id="title" value="${it ? escapeHtml(it.title) : ""}" /></p><textarea name="content" id="content" cols="90" rows="14">${it ? escapeHtml(it.text.join("\n\n")) : ""}</textarea>`, it ? "Update" : "Publish")}`];
};
const settings = (title, page, list) => (v) => [`${title} Settings`, `${head(`${title} Settings`)}${v.said}${form(v, page === "permalink" ? "options-permalink.php" : "options.php", `<input type="hidden" name="option_page" value="${page}" /><input type="hidden" name="action" value="update" />${fields(list.map(([name, value, label]) => field(name, value, label)))}`, "Save Changes")}`];
// The name of each page, and what writes it: [title, what is on it]. v: { its, host, user, page, nonce, said, up, post }.
const PAGES = {
  "index.php": ({ its }) => {
    const posts = postsOf(its);
    return ["Dashboard", `<h1>Dashboard</h1>
<div class="boxes"><div class="postbox"><h2>At a Glance</h2><div class="inside"><ul><li><a href="edit.php">${posts.length} Posts</a></li><li><a href="edit.php?post_type=page">3 Pages</a></li></ul><p>WordPress ${its.version} running <a href="themes.php">Twenty Twenty-One</a> theme.</p></div></div>
<div class="postbox"><h2>Activity</h2><div class="inside"><p>Recently Published</p><ul>${posts.map(({ title, at, id }) => `<li>${day(at)} &nbsp; <a href="post.php?post=${id}&amp;action=edit">${escapeHtml(title)}</a></li>`).join("")}</ul></div></div></div>`];
  },
  "update-core.php": ({ its }) => ["WordPress Updates", `${head("WordPress Updates")}<p>Current version: ${its.version}</p><h2>Plugins</h2><p>The following plugins have new versions available.</p>${table(["Plugin", "You have version"], pluginsOf(its).map(({ version, plugin }) => row([escapeHtml(plugin[1]), version])))}`],
  "edit.php": ({ its, said }) => ["Posts", `${head("Posts", ["post-new.php", "Add New"], said)}${table(["Title", "Author", "Date"], postsOf(its).map(({ title, at, by, id }) => row([`<strong><a href="post.php?post=${id}&amp;action=edit">${escapeHtml(title)}</a></strong>`, escapeHtml(by.name), `Published<br />${day(at)}`])))}`],
  "post.php": write("Edit Post", true),
  "post-new.php": write("Add New Post", false),
  "upload.php": ({ its }) => ["Media Library", `${head("Media Library", ["media-new.php", "Add New"])}<p><a href="/wp-content/uploads/">${papersOf(its).length} files</a></p>`],
  "media-new.php": (v) => ["Upload New Media", `${head("Upload New Media")}${v.said}${form(v, "media-new.php", '<input type="file" name="async-upload" id="async-upload" />', "Upload")}<p>Maximum upload file size: 2 MB.</p>`],
  "edit-comments.php": () => ["Comments", `${head("Comments")}<p>No comments found.</p>`],
  "themes.php": () => ["Themes", `${head("Themes", ["theme-install.php", "Add New"])}<div class="boxes"><div class="postbox"><h2>Active: Twenty Twenty-One</h2><div class="inside"><p><a href="theme-editor.php">Theme File Editor</a></p></div></div></div>`],
  "theme-install.php": upload("Add Themes", "themezip", "update.php?action=upload-theme"),
  "theme-editor.php": editor("Edit Themes", "404.php", () => THEME_FILE, "theme-editor.php"),
  "plugins.php": ({ its, said, up }) => ["Plugins", `${head("Plugins", ["plugin-install.php", "Add New"], said)}
<p>All (${its.plugins.length + up.length}) | Active (${its.plugins.length}) | Update Available (${its.plugins.length})</p>
${table(["Plugin", "Description"], [
  ...pluginsOf(its).map(({ slug, version, plugin }) => `<tr class="active"><td><strong>${escapeHtml(plugin[1])}</strong><div class="row"><a href="plugins.php?action=deactivate&amp;plugin=${slug}">Deactivate</a></div></td><td>${escapeHtml(plugin[6])}<div class="row">Version ${version}</div></td></tr>`),
  ...up.map((name) => `<tr class="inactive"><td><strong>${escapeHtml(name)}</strong><div class="row"><a href="plugins.php?action=activate&amp;plugin=${escapeHtml(name)}">Activate</a></div></td><td></td></tr>`),
])}`],
  "plugin-install.php": upload("Add Plugins", "pluginzip", "update.php?action=upload-plugin"),
  "plugin-editor.php": editor("Edit Plugins", "index.php", () => "<?php\n// Silence is golden.\n", "plugin-editor.php"),
  "users.php": ({ its, said }) => ["Users", `${head("Users", ["user-new.php", "Add New"], said)}${table(["Username", "Name", "Email", "Role", "Posts"], its.users.map(({ login, name }) => row([`<strong><a href="profile.php">${login}</a></strong>`, escapeHtml(name), escapeHtml(mailOf(name)), "Administrator", postsOf(its).filter(({ by }) => by.login === login).length])))}`],
  "user-new.php": (v) => ["Add New User", `${head("Add New User")}${form(v, "user-new.php", `<input type="hidden" name="action" value="createuser" />${fields([field("user_login", "", "Username"), field("email", "", "Email"), field("pass1", "", "Password", "password")])}`, "Add New User")}`],
  "profile.php": (v) => ["Profile", `${head("Profile")}${v.said}${form(v, "profile.php", fields([field("nickname", v.user.name, "Nickname"), field("email", mailOf(v.user.name), "Email")]), "Update Profile")}`],
  "tools.php": () => ["Tools", `${head("Tools")}<div class="postbox"><div class="inside"><p>If you want to convert your categories to tags (or vice versa), use the Categories and Tags Converter available from the Import screen.</p></div></div>`],
  "options-general.php": (v) => ["General Settings", `${head("General Settings")}${v.said}${form(v, "options.php", `<input type="hidden" name="option_page" value="general" /><input type="hidden" name="action" value="update" />${fields([field("blogname", world.name, "Site Title"), field("siteurl", `https://${v.host}`, "WordPress Address (URL)"), field("admin_email", mailOf(v.its.users[0].name), "Administration Email Address")])}`, "Save Changes")}`],
  "options-writing.php": settings("Writing", "writing", [["default_category", "1", "Default Post Category"], ["mailserver_url", "mail.example.com", "Mail Server"]]),
  "options-reading.php": settings("Reading", "reading", [["posts_per_page", "10", "Blog pages show at most"], ["posts_per_rss", "10", "Syndication feeds show the most recent"]]),
  "options-discussion.php": settings("Discussion", "discussion", [["close_comments_days_old", "14", "Close comments on posts older than"], ["comments_per_page", "50", "Top level comments per page"]]),
  "options-media.php": settings("Media", "media", [["thumbnail_size_w", "150", "Thumbnail width"], ["medium_size_w", "300", "Medium max width"], ["large_size_w", "1024", "Large max width"]]),
  "options-permalink.php": settings("Permalink", "permalink", [["permalink_structure", "/%year%/%monthnum%/%postname%/", "Custom Structure"]]),
  "import.php": () => ["Import", `${head("Import")}<p>If you have posts or comments in another system, WordPress can import those into this site. To get started, choose a system to import from below:</p>${table(["System", "Description"], [row(["RSS", "Import posts from an RSS feed."]), row(["WordPress", "Import posts, pages, comments, custom fields, categories, and tags from a WordPress export file."])])}`],
  "export.php": () => ["Export", `${head("Export")}<p>When you click the button below WordPress will create an XML file for you to save to your computer.</p><p>This format, which is called WordPress eXtended RSS or WXR, will contain your posts, pages, comments, custom fields, categories, and tags.</p>`],
  "site-health.php": () => ["Site Health", `${head("Site Health")}<p>Results are still loading&#8230;</p>`],
};
// What a page says once something seems to be done, by the mark in its address.
const SAID = [
  ["activate", "Plugin activated."], ["deactivate", "Plugin deactivated."], ["deleted", "The selected plugin has been deleted."],
  ["settings-updated", "Settings saved."], ["updated", "Profile updated."], ["update", "New user created."], ["message", "Post updated."], ["a", "File edited successfully."],
];
// A page of it, or null where there is none. `page` is the name of the file, `user` one of its.users.
export function adminPage(its, host, user, page, { search = new URLSearchParams(), up = [], nonce = "0123456789", refused = "" } = {}) {
  if (!Object.hasOwn(PAGES, page)) return null;
  const [, text] = SAID.find(([mark]) => search.has(mark)) || [];
  const [title, body] = PAGES[page]({ its, host, user, page, nonce, up, post: Number(search.get("post")) || 0, said: refused ? notice(refused, "error") : text ? notice(text) : "" });
  return frame(its, host, user, page, title, body);
}
// After a packed file was sent: that it is there now, or that it was none.
const unpacked = (its, host, user, good, theme) =>
  frame(its, host, user, theme ? "theme-install.php" : "plugin-install.php", theme ? "Upload Theme" : "Upload Plugin", `<h1>Installing ${theme ? "theme" : "plugin"} from uploaded file</h1>
<p>Unpacking the package&#8230;</p>
${good ? `<p>Installing the ${theme ? "theme" : "plugin"}&#8230;</p>
<p>${theme ? "Theme" : "Plugin"} installed successfully.</p>` : "<p>The package could not be installed. PCLZIP_ERR_BAD_FORMAT (-10) : Unable to find End of Central Dir Record signature</p>"}
<p>${good && !theme ? '<a class="button button-primary" href="plugins.php">Activate Plugin</a> ' : ""}<a class="button" href="${theme ? "theme-install.php" : "plugin-install.php"}">Go to ${theme ? "Theme" : "Plugin"} Installer</a></p>`);

// One request of somebody who is signed in, for one page of it: { body } or { to } with what is
// written down of it, `next` where there is more to remember, or null where there is no such page.
// Nothing is done with what was sent but to look for the name of a folder in it.
export function administer(its, { host, user, page, search, sent, text = "", state, nonce }) {
  const had = insideOf(state);
  const up = had.up || [];
  const show = (name, more = {}) => adminPage(its, host, user, name, { search, up, nonce, ...more });
  // What programs send to, and what says nothing without knowing what is wanted.
  if (page === "admin-post.php") return { body: "", action: "asked the fake administration for nothing it knows" };
  if (!sent) {
    const action = search.get("action") || "";
    if (page === "plugins.php" && /^(?:activate|deactivate|delete-selected)$/.test(action)) return { to: `plugins.php?${action === "delete-selected" ? "deleted" : action}=true`, action: "switched a plugin of the blog on or off" };
    const body = show(page);
    return body && { body, action: `looked at the fake administration: ${page}` };
  }
  if (page === "update.php") {
    const theme = search.get("action") === "upload-theme";
    const folder = folderIn(sent.bytes);
    const next = folder && !theme && !up.includes(folder) ? { ...had, up: [...up, folder].slice(-MOST_FOLDERS) } : null;
    return { body: unpacked(its, host, user, Boolean(folder), theme), next, action: `sent the blog a ${theme ? "theme" : "plugin"}${folder ? "" : " that is no packed file"}` };
  }
  if (page === "media-new.php" || page === "async-upload.php" || page === "upload.php") return { body: show("media-new.php", { refused: "Sorry, you are not allowed to upload this file type." }), action: "sent the blog a file" };
  const edits = page === "theme-editor.php" || page === "plugin-editor.php";
  if (page === "admin-ajax.php") return /(?:^|&|\s|")(?:action=)?edit-theme-plugin-file\b/.test(text) ? { json: { success: true, data: { message: "File edited successfully." } }, next: { ...had, ed: 1 }, action: "changed a file of the blog" } : null;
  if (edits) return { to: `${page}?a=1`, next: page === "theme-editor.php" ? { ...had, ed: 1 } : null, action: "changed a file of the blog" };
  const [to, action] = {
    "options.php": [`options-${(/(?:^|&)option_page=(writing|reading|discussion|media)(?:&|$)/.exec(text) || ["", "general"])[1]}.php?settings-updated=true`, "changed the settings of the blog"],
    "options-permalink.php": ["options-permalink.php?settings-updated=true", "changed the settings of the blog"],
    "user-new.php": ["users.php?update=add", "added somebody to the blog"],
    "profile.php": ["profile.php?updated=1", "changed somebody of the blog"],
    "post.php": [`post.php?post=${postsOf(its)[0].id}&action=edit&message=1`, "wrote something on the blog"],
  }[page] || [Object.hasOwn(PAGES, page) ? page : "", "sent something to the fake administration"];
  return to ? { to, action } : null;
}
