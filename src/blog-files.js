// The files of the old blog of the made-up company (blog.js): its plugins, what was left in the
// open folder, its log, its feed, and what it tells programs (/wp-json/). None of it is a key
// that is looked out for, and nothing that is asked for here is ever run.
//
// The first lines of each readme are those that the plugin itself publishes at
// wordpress.org/plugins/, under the license that is named in them. Its authors are named there.
import { escapeHtml } from "./decoys.js";
import { postsOf } from "./blog-pages.js";
import { numbers, world } from "./world.js";

// [name in the address, title, tags, needs WordPress, needs PHP, license, what it does, the two versions]. A version:
// [number, tested up to, what it says is new]. The first one has a well-known hole, and is only
// told where the owner wants that (`marked` in the story). The second has the best known of them mended.
const PLUGINS = [
  ["translatepress-multilingual", "Translate Multilingual sites - TranslatePress", "translate, translation, multilingual, automatic translation, bilingual, front-end translation, google translate, language", "3.1.0", "5.6.20", "GPLv2 or later",
    "Translate your entire site directly from the front-end and go multilingual, with full support for WooCommerce and page builders + Google Translate integration.",
    [["2.3.2", "6.0.1", "= 2.3.2 =\n* Added Translate Page button in Gutenberg Editor\n* Improved TranslatePress General settings UI on smaller screens"], ["2.5.0", "6.1.1", "= 2.5.0 =\n* Improved converting urls in different languages\n* Fixed language switcher directing to page not found in some edge cases"]]],
  ["my-calendar", "My Calendar", "calendar, dates, times, event, events, scheduling, schedule, event manager, event calendar, class, concert, venue, location, box office, tickets, registration", "4.7", "7.0", "GPLv2 or later",
    "Accessible WordPress event calendar plugin. Show events from multiple calendars on pages, in posts, or in widgets.",
    [["3.4.0", "6.1", "= 3.4.0 =\n\n* Feature: import and export calendar settings.\n* Feature: Migrate CSS to custom file locations."], ["3.4.25", "6.4", "= 3.4.25 =\n\n* Security: Fixes a severe unauthenticated privilege escalation flaw."]]],
  ["elementskit-lite", "ElementsKit Elementor addons", "elementor addons, mega menu builder, header footer builder, elementor widgets, Accordion tab, elementor modules, page builder addons, elementor addon", "5.0", "7.0", "GPLv3 or later",
    "Elementor Addons come with Header Footer Builder, Elementor Mega Menu Builder, Free Elementor addons Widgets, Elementor Templates Library.",
    [["2.7.0", "6.0", "Version: 2.7.0 (2022-08-24)\nAdded: Mega menu ajax load for better performance\nAdded: Icon for Image box and Image swap widget\nAdded: Hover color for Heading Widget"], ["2.9.0", "6.3", "Version: 2.9.0 (2023-06-21)\nAdded: Category filter in Post List Widget\nFixed: Piechart Widget responsive issues"]]],
  ["backwpup", "BackWPup - WordPress Backup Plugin", "backup, database backup, cloud backup, restore, wordpress backup", "3.9", "5.6", "GPLv2+",
    "Schedule complete automatic backups of your WordPress installation. Decide which content will be stored (Dropbox, S3\u2026). This is the free version",
    [["3.10.0", "6.1", "= Version 3.10.0 =\nRelease Date: September 1, 2021\n\n* Added: Support for Dropbox short-lived access tokens"], ["4.0.2", "6.3", "= 4.0.2 =\nRelease date: November 22, 2023\n\n* Fixed: Disallow backups or logs directories from being outside of wp-content directory for security purposes"]]],
  ["litespeed-cache", "LiteSpeed Cache", "caching, optimize, performance, pagespeed, core web vitals, seo, speed, image optimize, compress, object cache, redis, memcached, database cleaner", "4.0", "", "GPLv3",
    "All-in-one unbeatable acceleration & PageSpeed improvement: caching, image/CSS/JS optimization...",
    [["4.6", "5.9.2", "= 4.6 - Mar 29 2022 =\n* **Page Optimize** Improved compatibility for JS Delay.\n* **Localization** Added query string compatibility for Resource URLs."], ["5.7.0.1", "6.3.2", "= 5.7.0.1 - Oct 25 2023 =\n* **GUI** Improvements to admin banner messaging.\n* **CDN** Improvements to CDN Setup."]]],
];
// Four of them, always the same for one company.
export const pluginsOf = (its) => PLUGINS.filter((_, i) => i !== its.seed % PLUGINS.length).map((plugin) => ({ slug: plugin[0], version: plugin[7][world.story.marked ? 0 : 1][0], plugin }));

export function pluginReadme(its, slug) {
  const found = pluginsOf(its).find((one) => one.slug === slug);
  if (!found) return null;
  const [, title, tags, needs, php, license, about, versions] = found.plugin;
  const [version, tested, news] = versions[world.story.marked ? 0 : 1];
  return `=== ${title} ===\nTags: ${tags}\nRequires at least: ${needs}\nTested up to: ${tested}\n${php ? `Requires PHP: ${php}\n` : ""}Stable tag: ${version}\nLicense: ${license}\n\n${about}\n\n== Description ==\n\n${about}\n\n== Installation ==\n\n1. Upload the folder \`${slug}\` to the \`/wp-content/plugins/\` directory\n2. Activate the plugin through the 'Plugins' menu in WordPress\n\n== Changelog ==\n\n${news}\n`;
}

// ---- the open folder ----------------------------------------------------------------------------

// A document of one page with a few lines on it.
function pdf(lines) {
  const text = (line) => line.replace(/[^ -~]/g, "-").replace(/[\\()]/g, "\\$&");
  const page = `BT /F1 12 Tf 72 760 Td 18 TL ${lines.map((line) => `(${text(line)}) Tj T*`).join(" ")} ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>", `<< /Length ${page.length} >>\nstream\n${page}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const at = objects.map((object, i) => {
    const here = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return here;
  });
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${out.length}\n%%EOF\n`;
}
const PAPERS = [
  ["opening-hours.pdf", ["Opening hours", "", "Monday to Thursday  8:00 - 17:00", "Friday  8:00 - 15:00"]],
  ["staff-handbook.pdf", ["Staff handbook", "", "This copy is out of date. The handbook is kept with the staff pages now.", "Sign in at {login} to read it."]],
  ["guide-to-exports.pdf", ["Exports in five steps", "", "1. Open the list", "2. Choose Export", "3. Pick the columns", "4. Save the file", "5. Open it in a spreadsheet"]],
  ["floor-plan.pdf", ["Third floor", "", "Support: rooms 301 to 304", "Meeting room: 305", "Kitchen: 306"]],
  ["holiday-notice.pdf", ["Notice", "", "The office is closed between the holidays."]],
];
// What lies in the folder of each month that has a post: { folder: "2022/09/", name, at, body }.
export const papersOf = (its, host = "") =>
  postsOf(its).map((post, i) => {
    const [name, lines] = PAPERS[i % PAPERS.length];
    const body = pdf([world.name, "", ...lines.map((line) => line.replace("{login}", `https://${host}/login`))]);
    return { folder: post.path.split("/").slice(1, 3).join("/") + "/", name, at: post.at - 1260, body };
  });

// ---- its log ------------------------------------------------------------------------------------

// The warnings that an old WordPress writes again and again. It ends where the last post was written.
const prefixOf = (its) => `wp${(its.seed % 90) + 10}_`;
export function logOf(its) {
  const root = "/var/www/html/wp-content/plugins";
  const plugins = pluginsOf(its);
  const last = postsOf(its)[0].at;
  const lines = Array.from({ length: 180 }, (_, i) => {
    const day = new Date((last - (180 - i) * 13931 - ((its.seed >> (i % 13)) % 4000)) * 1000).toUTCString().split(" ");
    const { slug } = plugins[(its.seed + i * 7) % plugins.length];
    const said = [
      `PHP Deprecated:  Required parameter $args follows optional parameter $id in ${root}/${slug}/includes/functions.php on line ${100 + (i % 9) * 31}`,
      `PHP Warning:  Undefined array key "page" in ${root}/${slug}/includes/admin.php on line ${40 + (i % 5) * 17}`,
      "Cron reschedule event error for hook: wp_version_check, Error code: could_not_set, Error message: The cron event list could not be saved.",
      `PHP Warning:  mail(): Could not execute mail delivery program '/usr/sbin/sendmail -t -i' in /var/www/html/wp-includes/PHPMailer/PHPMailer.php on line 878`,
      `WordPress database error Lock wait timeout exceeded; try restarting transaction for query UPDATE \`${prefixOf(its)}options\` SET \`option_value\` = '${Math.floor((last - (180 - i) * 13931) / 60) * 60}' WHERE \`option_name\` = '_transient_doing_cron' made by do_action('init'), WP_Hook->do_action, WP_Hook->apply_filters, wp_cron`,
    ][(i * 3 + (its.seed % 5)) % 5];
    return `[${day[1]}-${day[2]}-${day[3]} ${day[4]} UTC] ${said}`;
  });
  return `${lines.join("\n")}\n`;
}

// The eight phrases that every such file has. They open nothing: they are worked out from the
// number of this blog, and nobody looks out for them.
const SIGNS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#%^&*()-_ []{}<>~+=,.;:/?|";
function saltsOf(its) {
  const n = numbers(its.seed + 11);
  return ["AUTH_KEY", "SECURE_AUTH_KEY", "LOGGED_IN_KEY", "NONCE_KEY", "AUTH_SALT", "SECURE_AUTH_SALT", "LOGGED_IN_SALT", "NONCE_SALT"]
    .map((name) => `define( '${name}',${" ".repeat(17 - name.length)}'${Array.from({ length: 64 }, () => n.one(SIGNS.split(""))).join("")}' );`)
    .join("\n");
}
// An old copy of its settings. The password is the made-up one that every settings file here gives.
export const configOf = (its) => `<?php
/**
 * The base configuration for WordPress
 *
 * @link https://wordpress.org/support/article/editing-wp-config-php/
 *
 * @package WordPress
 */

// ** Database settings - You can get this info from your web host ** //
/** The name of the database for WordPress */
define( 'DB_NAME', '${world.app}_news' );

/** Database username */
define( 'DB_USER', '${world.app}_news' );

/** Database password */
define( 'DB_PASSWORD', '${world.word}' );

/** Database hostname */
define( 'DB_HOST', 'localhost' );

/** Database charset to use in creating database tables. */
define( 'DB_CHARSET', 'utf8mb4' );

/** The database collate type. Don't change this if in doubt. */
define( 'DB_COLLATE', '' );

/**#@+
 * Authentication unique keys and salts.
 *
 * Change these to different unique phrases! You can generate these using
 * the {@link https://api.wordpress.org/secret-key/1.1/salt/ WordPress.org secret-key service}.
 */
${saltsOf(its)}
/**#@-*/

/**
 * WordPress database table prefix.
 */
$table_prefix = '${prefixOf(its)}';

define( 'WP_DEBUG', true );
define( 'WP_DEBUG_LOG', true );
define( 'WP_DEBUG_DISPLAY', false );

/* That's all, stop editing! Happy publishing. */

/** Absolute path to the WordPress directory. */
if ( ! defined( 'ABSPATH' ) ) {
	define( 'ABSPATH', __DIR__ . '/' );
}

/** Sets up WordPress vars and included files. */
require_once ABSPATH . 'wp-settings.php';
`;

// ---- for programs ---------------------------------------------------------------------------------

export function feed(its, host) {
  const from = `https://${host}`;
  const when = (at) => new Date(at * 1000).toUTCString().replace("GMT", "+0000");
  const posts = postsOf(its);
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"
	xmlns:content="http://purl.org/rss/1.0/modules/content/"
	xmlns:dc="http://purl.org/dc/elements/1.1/"
	xmlns:atom="http://www.w3.org/2005/Atom"
	xmlns:sy="http://purl.org/rss/1.0/modules/syndication/"
	>

<channel>
	<title>${escapeHtml(world.name)}</title>
	<atom:link href="${from}/feed/" rel="self" type="application/rss+xml" />
	<link>${from}</link>
	<description>News from the office</description>
	<lastBuildDate>${when(posts[0].at)}</lastBuildDate>
	<language>en-US</language>
	<sy:updatePeriod>
	hourly	</sy:updatePeriod>
	<sy:updateFrequency>
	1	</sy:updateFrequency>
	<generator>https://wordpress.org/?v=${its.version}</generator>
${posts.map((post) => `	<item>
		<title>${escapeHtml(post.title)}</title>
		<link>${from}${post.path}</link>

		<dc:creator><![CDATA[${post.by.login}]]></dc:creator>
		<pubDate>${when(post.at)}</pubDate>
				<category><![CDATA[Uncategorized]]></category>
		<guid isPermaLink="false">${from}/?p=${post.id}</guid>

					<description><![CDATA[${post.text[0]}]]></description>
										<content:encoded><![CDATA[${post.text.map((text) => `\n<p>${escapeHtml(text)}</p>\n`).join("")}]]></content:encoded>
	</item>
`).join("")}	</channel>
</rss>
`;
}

// What /wp-json/ and the addresses below it say: { status, body }.
export function told(its, host, pathname) {
  const from = `https://${host}`;
  const api = `${from}/wp-json/wp/v2`;
  const path = pathname.replace(/^\/wp-json/, "").replace(/\/$/, "");
  const error = (code, message, status) => ({ status, body: { code, message, data: { status } } });
  const users = its.users.map((user, i) => ({ id: i + 1, name: user.login, url: "", description: "", link: `${from}/author/${user.login}/`, slug: user.login, meta: [], _links: { self: [{ href: `${api}/users/${i + 1}` }], collection: [{ href: `${api}/users` }] } }));
  const day = (at) => new Date(at * 1000).toISOString().slice(0, 19);
  const posts = postsOf(its).map((post) => ({
    id: post.id, date: day(post.at), date_gmt: day(post.at), guid: { rendered: `${from}/?p=${post.id}` }, modified: day(post.at), modified_gmt: day(post.at), slug: post.path.split("/")[3], status: "publish", type: "post", link: `${from}${post.path}`,
    title: { rendered: post.title }, content: { rendered: post.text.map((text) => `\n<p>${escapeHtml(text)}</p>\n`).join("\n"), protected: false }, excerpt: { rendered: `<p>${escapeHtml(post.text[0])}</p>\n`, protected: false },
    author: its.users.indexOf(post.by) + 1, featured_media: 0, comment_status: "closed", ping_status: "closed", sticky: false, template: "", format: "standard", meta: [], categories: [1], tags: [],
  }));
  const route = (methods, namespace = "wp/v2") => ({ namespace, methods, endpoints: [{ methods, args: [] }] });
  if (path === "") return { status: 200, body: { name: world.name, description: "News from the office", url: from, home: from, gmt_offset: "0", timezone_string: "", namespaces: ["oembed/1.0", "wp/v2", "wp-site-health/v1"], authentication: [], routes: { "/": route(["GET"], ""), "/wp/v2": route(["GET"]), "/wp/v2/posts": route(["GET", "POST"]), "/wp/v2/users": route(["GET", "POST"]), "/wp/v2/users/me": route(["GET", "POST", "PUT", "PATCH", "DELETE"]), "/wp/v2/plugins": route(["GET", "POST"]), "/wp/v2/settings": route(["GET", "POST", "PUT", "PATCH"]) }, _links: { help: [{ href: "https://developer.wordpress.org/rest-api/" }] } } };
  if (path === "/wp/v2/users") return { status: 200, body: users };
  if (path === "/wp/v2/posts") return { status: 200, body: posts };
  if (path === "/wp/v2/users/me") return error("rest_not_logged_in", "You are not currently logged in.", 401);
  if (path === "/wp/v2/plugins") return error("rest_cannot_view_plugins", "Sorry, you are not allowed to manage plugins for this site.", 401);
  if (path === "/wp/v2/settings") return error("rest_forbidden", "Sorry, you are not allowed to do that.", 401);
  if (path === "/wp/v2" || path === "/oembed/1.0") return { status: 200, body: { namespace: path.slice(1), routes: path === "/wp/v2" ? { "/wp/v2": route(["GET"]), "/wp/v2/posts": route(["GET", "POST"]), "/wp/v2/pages": route(["GET", "POST"]), "/wp/v2/users": route(["GET", "POST"]) } : { "/oembed/1.0": route(["GET"], "oembed/1.0"), "/oembed/1.0/embed": route(["GET"], "oembed/1.0") }, _links: { up: [{ href: `${from}/wp-json/` }] } } };
  if (path === "/oembed/1.0/embed") return { status: 400, body: { code: "rest_missing_callback_param", message: "Missing parameter(s): url", data: { status: 400, params: ["url"] } } };
  if (/^\/wp\/v2\/(?:pages|comments|media|tags)$/.test(path)) return { status: 200, body: [] };
  if (path === "/wp/v2/categories") return { status: 200, body: [{ id: 1, count: posts.length, description: "", link: `${from}/category/uncategorized/`, name: "Uncategorized", slug: "uncategorized", taxonomy: "category", parent: 0, meta: [] }] };
  if (path === "/wp/v2/types") return { status: 200, body: Object.fromEntries([["post", "Posts", "posts"], ["page", "Pages", "pages"], ["attachment", "Media", "media"]].map(([slug, name, base]) => [slug, { description: "", hierarchical: slug === "page", name, slug, taxonomies: slug === "post" ? ["category", "post_tag"] : [], rest_base: base, rest_namespace: "wp/v2", _links: { collection: [{ href: `${api}/types` }] } }])) };
  const one = /^\/wp\/v2\/(users|posts)\/(\d{1,9})$/.exec(path);
  if (one) {
    const found = (one[1] === "users" ? users : posts).find(({ id }) => id === Number(one[2]));
    if (found) return { status: 200, body: found };
    return one[1] === "users" ? error("rest_user_invalid_id", "Invalid user ID.", 404) : error("rest_post_invalid_id", "Invalid post ID.", 404);
  }
  return error("rest_no_route", "No route was found matching the URL and request method.", 404);
}

// What the files say that every WordPress has, as far as anybody looks: its programs for
// browsers begin with the line that names their version. null for any other.
export function coreFile(its, pathname) {
  const js = (body) => ({ type: "application/javascript", body });
  if (pathname === "/wp-includes/js/jquery/jquery.min.js") return js(`/*! jQuery v${its.version.startsWith("6.2") ? "3.6.4" : its.version.startsWith("6.1") ? "3.6.1" : "3.6.0"} | (c) OpenJS Foundation and other contributors | jquery.org/license */\n`);
  if (pathname === "/wp-includes/js/jquery/jquery-migrate.min.js") return js(`/*! jQuery Migrate v${its.version.startsWith("6.2") ? "3.4.0" : "3.3.2"} | (c) OpenJS Foundation and other contributors | jquery.org/license */\n`);
  if (pathname === "/wp-includes/js/wp-embed.min.js" || pathname === "/wp-includes/js/wp-emoji-release.min.js") return js("/*! This file is auto-generated */\n");
  if (pathname === "/wp-includes/css/dist/block-library/style.min.css") return { type: "text/css", body: '@charset "UTF-8";.wp-block-archives-dropdown label{display:block}.wp-block-avatar{box-sizing:border-box}.has-text-align-center{text-align:center}.has-text-align-left{text-align:left}.has-text-align-right{text-align:right}.aligncenter{clear:both}\n' };
  if (/^\/wp-includes\/(?:version|functions|load|plugin|pluggable|post|user|class-wp|class-wpdb|wp-db|formatting|option|cron|rest-api)\.php$/.test(pathname)) return { type: "text/html; charset=UTF-8", body: "" };
  return null;
}
export const SHUT = "<html>\r\n<head><title>403 Forbidden</title></head>\r\n<body>\r\n<center><h1>403 Forbidden</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n";

export function sitemap(its, host, pathname) {
  const from = `https://${host}`;
  const whole = (tag, rows) => `<?xml version="1.0" encoding="UTF-8"?>\n<${tag} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows.join("")}</${tag}>\n`;
  if (pathname.includes("posts")) return whole("urlset", postsOf(its).map(({ path }) => `<url><loc>${from}${path}</loc></url>`));
  if (pathname.includes("users")) return whole("urlset", its.users.map(({ login }) => `<url><loc>${from}/author/${login}/</loc></url>`));
  return whole("sitemapindex", ["posts-post", "users"].map((of) => `<sitemap><loc>${from}/wp-sitemap-${of}-1.xml</loc></sitemap>`));
}
