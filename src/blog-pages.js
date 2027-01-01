// What the old blog of the made-up company has to read (blog.js): its news page, the posts,
// the open folder of pictures, and the small pages that WordPress itself brings along.
//
// The look is that of the theme Twenty Twenty-One, shortened. The theme and the wording of
// WordPress are Copyright by the contributors of WordPress, licensed under the GNU General
// Public License, version 2 or later. Used here under version 3 of it.
import { escapeHtml } from "./decoys.js";
import { world } from "./world.js";

const DAY = 86400;
// The last post of every such blog is from the second half of 2022. These days do not move on.
const LAST = Date.UTC(2022, 11, 14, 9, 20) / 1000;
// The theme that came with each version.
const THEME = { "5.8": "1.4", "5.9": "1.5", "6.0": "1.6", "6.1": "1.7", "6.2": "1.8" };
export const themeOf = (version) => THEME[version.slice(0, 3)] || "1.4";

// {c} is the company, {a} its program.
const POSTS = [
  ["Closed between the holidays", ["The office is closed from December 24 to January 2. Urgent cases still reach us by phone, everything else is read on the first working day.", "Thank you for a good year with {c}. We wish you and your families a quiet holiday."]],
  ["{a}: a small update this week", ["On Thursday evening we install a small update of {a}. It takes about ten minutes, and nobody has to do anything.", "Lists with many lines open faster, and two mistakes in the printed view are gone. Thanks to everybody who wrote in."]],
  ["We have moved one floor up", ["Since Monday you find {c} on the third floor. The address and all phone numbers stay the same.", "There are still a few boxes in the corridor. Coffee is where it was."]],
  ["New faces in support", ["Two colleagues have joined our support team this month. You will hear them on the phone from next week.", "If an answer takes a little longer in the first days, please be patient with them."]],
  ["Maintenance on Saturday", ["On Saturday between 7 and 11 in the morning we replace a server. {a} can be slow or away for a few minutes in that time.", "Your data is not touched. We post here once it is done.", "Update: everything is back since 9:40."]],
  ["A short guide to exports", ["We are often asked how to get a list out of {a} and into a spreadsheet. Open the list, choose Export and pick the columns you need.", "The file opens in any spreadsheet program. Dates are written year first, so they sort the right way."]],
  ["Our new website", ["Welcome to our new website. In this corner we write about what happens at {c}, when there is something to tell.", "If you miss something from the old pages, send us a line."]],
];
const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const two = (n) => String(n).padStart(2, "0");

// Five posts, newest first: { title, text, at, by, path, id }.
export function postsOf(its) {
  const app = world.story.app || world.app;
  const fill = (text) => text.replaceAll("{c}", world.name).replaceAll("{a}", app[0].toUpperCase() + app.slice(1));
  const welcome = POSTS.length - 1;
  const order = [...POSTS.keys()].slice(0, welcome);
  for (let i = 0, skip = its.seed; i < 2; i++, skip = Math.floor(skip / 7)) order.splice(skip % order.length, 1);
  let at = LAST - (its.seed % 60) * 977;
  return [...order, welcome].map((which, i, all) => {
    // The one about the holidays is from December, and is always the first if it is there.
    if (i) at -= (38 + ((its.seed >> i) % 50)) * DAY + ((its.seed >> (i + 3)) % 300) * 60;
    else if (which !== 0) at -= 40 * DAY;
    const [title, text] = [fill(POSTS[which][0]), POSTS[which][1].map(fill)];
    const day = new Date(at * 1000);
    return { title, text, at, by: its.users[(its.seed >> i) % its.users.length], id: 9 + (all.length - i) * 17, path: `/${day.getUTCFullYear()}/${two(day.getUTCMonth() + 1)}/${slugOf(title)}/` };
  });
}

const longDay = (at) => new Date(at * 1000).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
const iso = (at) => new Date(at * 1000).toISOString().replace(".000Z", "+00:00");

// The style sheet that a plugin adds to every page: where it lies in its folder, and how it
// begins. Not all have one.
const SHEETS = {
  "translatepress-multilingual": ["assets/css/trp-language-switcher.css", ".trp-language-switcher{height:42px;position:relative;box-sizing:border-box;width:200px;text-overflow:ellipsis;white-space:nowrap}\n"],
  "my-calendar": ["css/reset.css", ".mc-main{position:relative}\n.mc-main .screen-reader-text{position:absolute!important;clip:rect(1px,1px,1px,1px)}\n"],
  "elementskit-lite": ["widgets/init/assets/css/widget-styles.css", ".ekit-wid-con .row{display:flex;flex-wrap:wrap;margin-right:-15px;margin-left:-15px}\n"],
};
export const sheetOf = (slug) => (Object.hasOwn(SHEETS, slug) ? SHEETS[slug] : null);

function shell(its, host, { title, classes, body }) {
  const { plugins } = its;
  const name = escapeHtml(world.name);
  const from = `https://${host}`;
  return `<!doctype html>
<html lang="en-US" >
<head>
	<meta charset="UTF-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1" />
	<title>${title} &#8211; ${name}</title>
<meta name='robots' content='max-image-preview:large, noindex' />
<link rel='stylesheet' id='twenty-twenty-one-style-css' href='${from}/wp-content/themes/twentytwentyone/style.css?ver=${themeOf(its.version)}' media='all' />
<link rel="alternate" type="application/rss+xml" title="${name} &raquo; Feed" href="${from}/feed/" />
<link rel='stylesheet' id='wp-block-library-css' href='${from}/wp-includes/css/dist/block-library/style.min.css?ver=${its.version}' media='all' />
${plugins.map(({ slug, version }) => sheetOf(slug) ? `<link rel='stylesheet' id='${slug}-css' href='${from}/wp-content/plugins/${slug}/${sheetOf(slug)[0]}?ver=${version}' media='all' />\n` : "").join("")}<link rel="https://api.w.org/" href="${from}/wp-json/" />
<link rel="EditURI" type="application/rsd+xml" title="RSD" href="${from}/xmlrpc.php?rsd" />
<link rel="wlwmanifest" type="application/wlwmanifest+xml" href="${from}/wp-includes/wlwmanifest.xml" />
<meta name="generator" content="WordPress ${its.version}" />
</head>

<body class="${classes} wp-embed-responsive is-light-theme no-js hfeed">
<div id="page" class="site">
	<a class="skip-link screen-reader-text" href="#content">Skip to content</a>

<header id="masthead" class="site-header has-title-and-tagline">
<div class="site-branding">
	<p class="site-title"><a href="${from}/news/">${name}</a></p>
	<p class="site-description">News from the office</p>
</div><!-- .site-branding -->
</header><!-- #masthead -->

	<div id="content" class="site-content">
		<div id="primary" class="content-area">
			<main id="main" class="site-main">
${body}
			</main><!-- #main -->
		</div><!-- #primary -->
	</div><!-- #content -->

	<aside class="widget-area">
		<section id="recent-posts-2" class="widget widget_recent_entries"><h2 class="widget-title">Recent Posts</h2><nav aria-label="Recent Posts"><ul>
${postsOf(its).map((post) => `			<li><a href="${from}${post.path}">${escapeHtml(post.title)}</a></li>\n`).join("")}		</ul></nav></section>
		<section id="meta-2" class="widget widget_meta"><h2 class="widget-title">Meta</h2><nav aria-label="Meta"><ul>
			<li><a href="${from}/wp-login.php">Log in</a></li>
			<li><a href="https://wordpress.org/">WordPress.org</a></li>
		</ul></nav></section>
	</aside><!-- .widget-area -->

	<footer id="colophon" class="site-footer">
		<div class="site-info">
			<div class="site-name"><a href="${from}/">${name}</a></div><!-- .site-name -->
			<div class="powered-by">Proudly powered by <a href="https://wordpress.org/">WordPress</a>.</div><!-- .powered-by -->
		</div><!-- .site-info -->
	</footer><!-- #colophon -->
</div><!-- #page -->
</body>
</html>
${plugins.some(({ slug }) => slug === "litespeed-cache") ? `<!-- Page optimized by LiteSpeed Cache @${iso(postsOf(its)[0].at).slice(0, 19).replace("T", " ")} -->
` : ""}`;
}
const posted = (post) => `<span class="posted-on">Published <time class="entry-date published updated" datetime="${iso(post.at)}">${longDay(post.at)}</time></span>`;
const paragraphs = (post) => post.text.map((text) => `<p>${escapeHtml(text)}</p>`).join("\n\n\n\n");

// With `by`, only what that one wrote.
export const newsPage = (its, host, by = null) =>
  shell(its, host, {
    title: by ? by.login : "News",
    classes: by ? `archive author author-${by.login}` : "blog",
    body: (by ? `<header class="page-header alignwide"><h1 class="page-title">Author: <span class="vcard">${by.login}</span></h1></header>` : "") + postsOf(its).filter((post) => !by || post.by === by).map((post) => `
<article id="post-${post.id}" class="post-${post.id} post type-post status-publish format-standard hentry category-uncategorized entry">
	<header class="entry-header">
		<h2 class="entry-title default-max-width"><a href="https://${host}${post.path}">${escapeHtml(post.title)}</a></h2>	</header><!-- .entry-header -->

	<div class="entry-content">
		${paragraphs(post)}
	</div><!-- .entry-content -->

	<footer class="entry-footer default-max-width">
		${posted(post)}	</footer><!-- .entry-footer -->
</article><!-- #post-${post.id} -->`).join("\n"),
  });

// Null where there is no such post.
export function postPage(its, host, pathname) {
  const post = postsOf(its).find(({ path }) => path === pathname);
  return post
    ? shell(its, host, {
        title: escapeHtml(post.title),
        classes: `post-template-default single single-post postid-${post.id} single-format-standard singular`,
        body: `
<article id="post-${post.id}" class="post-${post.id} post type-post status-publish format-standard hentry category-uncategorized entry">
	<header class="entry-header alignwide">
		<h1 class="entry-title">${escapeHtml(post.title)}</h1>	</header><!-- .entry-header -->

	<div class="entry-content">
		${paragraphs(post)}
	</div><!-- .entry-content -->

	<footer class="entry-footer default-max-width">
		<div class="posted-by">${posted(post)}<span class="byline">By <a href="https://${host}/author/${post.by.login}/" rel="author">${post.by.login}</a></span></div>	</footer><!-- .entry-footer -->
</article><!-- #post-${post.id} -->

<div id="comments" class="comments-area default-max-width">
	<p class="no-comments">Comments are closed.</p>
</div><!-- #comments -->`,
      })
    : null;
}

export const themeStyles = (version) => `@charset "UTF-8";
/*
Theme Name: Twenty Twenty-One
Theme URI: https://wordpress.org/themes/twentytwentyone/
Author: the WordPress team
Author URI: https://wordpress.org/
Requires at least: 5.3
Requires PHP: 5.6
Version: ${themeOf(version)}
License: GNU General Public License v2 or later
License URI: http://www.gnu.org/licenses/gpl-2.0.html
Text Domain: twentytwentyone
*/
*,*::before,*::after{box-sizing:inherit}html{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen-Sans,Ubuntu,Cantarell,"Helvetica Neue",sans-serif;line-height:1.7}
body{margin:0;background-color:#d1e4dd;color:#28303d;font-size:1.25rem;font-weight:normal;text-align:left;-webkit-font-smoothing:antialiased}a{color:#28303d;text-underline-offset:3px;text-decoration-skip-ink:all}a:hover{text-decoration-style:dotted}p{margin:0;line-height:1.7}h1,h2{margin:0;font-weight:300;line-height:1.3}
.screen-reader-text{border:0;clip:rect(1px,1px,1px,1px);height:1px;margin:-1px;overflow:hidden;padding:0;position:absolute!important;width:1px}
.site-header,.widget-area,.site-footer{max-width:calc(100vw - 50px);margin-left:auto;margin-right:auto}.site-header{padding-top:30px;padding-bottom:90px}.site-title{font-size:1.5rem;line-height:1.3;text-transform:uppercase}.site-title a{color:#39414d;text-decoration:none}.site-title a:hover{text-decoration:underline}.site-description{font-size:1.125rem;line-height:1.4;color:#39414d;margin-top:5px}
.page-header{max-width:min(calc(100vw - 50px),1240px);margin:0 auto 90px;border-bottom:3px solid #28303d;padding-bottom:60px}.page-title{font-size:2.25rem}.entry{margin-bottom:90px}.entry-header,.entry-content,.entry-footer,.comments-area{max-width:calc(100vw - 50px);margin-left:auto;margin-right:auto}.entry-title{font-size:2.25rem;overflow-wrap:break-word}.entry-title a{color:#39414d;text-underline-offset:.15em}.singular .entry-title{font-size:2.5rem}.singular .entry-header{border-bottom:3px solid #28303d;padding-bottom:60px;margin-bottom:90px}.entry-content{margin-top:30px}.entry-content p+p{margin-top:30px}
.entry-footer{margin-top:30px;padding-top:20px;padding-bottom:30px;border-bottom:3px solid #28303d;font-size:1rem}.singular .entry-footer{border-top:3px solid #28303d;border-bottom:0;margin-top:90px}.entry-footer span{display:block}.no-comments{margin-bottom:90px;font-size:1.125rem}
.widget-area{border-top:3px solid #28303d;padding-top:60px;font-size:1.125rem}.widget-title{font-size:1.125rem;font-weight:700;line-height:1.3}.widget ul{list-style:none;margin:20px 0 40px;padding:0}.widget li{line-height:1.4;margin:10px 0}.site-footer{padding:20px 0 30px}.site-info{border-top:3px solid #28303d;padding-top:30px;font-size:1rem}.site-name{font-size:1.25rem;text-transform:uppercase}.site-name a{text-decoration:none}.powered-by{margin-top:10px}
@media only screen and (min-width:482px){.site-header,.widget-area,.site-footer{max-width:min(calc(100vw - 100px),1240px)}.entry-header,.entry-content,.entry-footer,.comments-area{max-width:min(calc(100vw - 100px),610px)}.singular .entry-header{max-width:min(calc(100vw - 100px),1240px)}}
@media only screen and (min-width:652px){.entry-title{font-size:3rem}.singular .entry-title{font-size:6rem;line-height:1.1}.widget-area{display:grid;grid-template-columns:repeat(2,1fr);column-gap:40px}.site-info{display:flex;align-items:center}.powered-by{margin:0 0 0 auto}}
@media only screen and (min-width:822px){.site-header{padding-top:72px}.site-header,.widget-area,.site-footer,.singular .entry-header{max-width:min(calc(100vw - 200px),1240px)}.widget-area{grid-template-columns:repeat(3,1fr)}}
`;

// ---- the open folder ----------------------------------------------------------------------------

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const row = (name, at, size = "-") => `<a href="${name}">${name}</a>${" ".repeat(51 - name.length)}${iso(at).slice(8, 10)}-${MONTHS[new Date(at * 1000).getUTCMonth()]}-${iso(at).slice(0, 4)} ${iso(at).slice(11, 16)}${String(size).padStart(20)}\n`;
// Only folders that hold something are there. Null for any other.
export function uploadsPage(its, pathname, papers) {
  const parts = pathname.split("/").filter(Boolean).slice(2);
  const posts = postsOf(its).filter((post) => parts.every((part, i) => post.path.split("/")[i + 1] === part));
  if (!posts.length) return null;
  const held = new Map();
  for (const post of posts) if (parts.length < 2) held.set(`${post.path.split("/")[parts.length + 1]}/`, Math.max(post.at, held.get(`${post.path.split("/")[parts.length + 1]}/`) || 0));
  return `<html>
<head><title>Index of ${pathname}</title></head>
<body>
<h1>Index of ${pathname}</h1><hr><pre><a href="../">../</a>
${[...held].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, when]) => row(name, when)).join("")}${papers.filter(({ folder }) => pathname.endsWith(`/uploads/${folder}`)).map(({ name, at, body }) => row(name, at, body.length)).join("")}</pre><hr></body>
</html>
`;
}

// ---- what WordPress brings along ------------------------------------------------------------------

export const WRITER = `<?xml version="1.0" encoding="utf-8" ?>

<manifest xmlns="http://schemas.microsoft.com/wlw/manifest/weblog">

  <options>
    <clientType>WordPress</clientType>
	<supportsKeywords>Yes</supportsKeywords>
	<supportsGetTags>Yes</supportsGetTags>
  </options>

  <weblog>
    <serviceName>WordPress</serviceName>
    <imageUrl>images/wlw/wp-icon.png</imageUrl>
    <watermarkImageUrl>images/wlw/wp-watermark.png</watermarkImageUrl>
    <homepageLinkText>View site</homepageLinkText>
    <adminLinkText>Dashboard</adminLinkText>
    <adminUrl>
      <![CDATA[
			{blog-postapi-url}/../wp-admin/
		]]>
    </adminUrl>
    <postEditingUrl>
      <![CDATA[
			{blog-postapi-url}/../wp-admin/post.php?action=edit&post={post-id}
		]]>
    </postEditingUrl>
  </weblog>

</manifest>
`;

const DIE = 'html{background:#f0f0f1}body{background:#fff;border:1px solid #c3c4c7;color:#3c434a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen-Sans,Ubuntu,Cantarell,"Helvetica Neue",sans-serif;margin:2em auto;padding:1em 2em;max-width:700px;box-shadow:0 1px 1px rgba(0,0,0,.04)}h1{border-bottom:1px solid #dadada;clear:both;color:#666;font-size:24px;margin:30px 0 0;padding:0 0 7px}#error-page{margin-top:50px}#error-page p,#error-page .wp-die-message{font-size:14px;line-height:1.5;margin:25px 0 20px}#error-page code{font-family:Consolas,Monaco,monospace}a{color:#0073aa}.button{background:#f3f5f6;border:1px solid #016087;color:#016087;display:inline-block;text-decoration:none;font-size:13px;line-height:2;height:28px;margin:0;padding:0 10px 1px;border-radius:3px;white-space:nowrap;box-sizing:border-box;vertical-align:top}.button.button-large{line-height:2.15384615;min-height:32px;padding:0 12px}';
export const plainPage = (host, title, body) => `<!DOCTYPE html>
<html lang="en-US">
<head>
	<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
	<meta name="viewport" content="width=device-width">
		<meta name='robots' content='max-image-preview:large, noindex, follow' />
	<title>${title}</title>
	<style type="text/css">${DIE}</style>
</head>
<body id="error-page">
	<div class="wp-die-message">${body}</div></body>
</html>
`;
export const readmePage = (host, logo) => `<!DOCTYPE html>
<html lang="en">
<head>
	<meta name="viewport" content="width=device-width" />
	<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
	<title>WordPress &#8250; ReadMe</title>
	<style>${DIE}</style>
</head>
<body>
<h1 id="logo">${logo ? '<a href="https://wordpress.org/"><img alt="WordPress" src="wp-admin/images/wordpress-logo.svg" width="84" /></a>' : "WordPress"}</h1>
<p style="text-align: center">Semantic Personal Publishing Platform</p>

<h2>Installation: Famous 5-minute install</h2>
<ol>
	<li>Unzip the package in an empty directory and upload everything.</li>
	<li>Open <span class="file"><a href="wp-admin/install.php">wp-admin/install.php</a></span> in your browser. It will take you through the process to set up a <code>wp-config.php</code> file with your database connection details.</li>
	<li>Once the configuration file is set up, the installer will set up the tables needed for your site.</li>
	<li><strong>If you did not enter a password, note the password given to you.</strong> If you did not provide a username, it will be <code>admin</code>.</li>
	<li>The installer should then send you to the <a href="wp-login.php">login page</a>.</li>
</ol>

<h2>License</h2>
<p>WordPress is free software, and is released under the terms of the <abbr>GPL</abbr> (GNU General Public License) version 2 or (at your option) any later version.</p>
</body>
</html>
`;
