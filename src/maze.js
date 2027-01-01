// The maze behind a made-up company: modules that keep a bot busy for as long as it
// goes on asking. Each has a switch in the feature list (features.js) and an entry
// in MODULES below, and all of them hold to the same limits:
//
//   - 150 requests a day for one visitor, over all modules together
//   - no new visitors once 60 in 100 of the day's free requests are gone (usage.js)
//   - every way ends in a plain message, and that holds for a day
//   - what is waited for is between 3 and 30 seconds
//
// This file looks up who asks before an answer is made (openMaze), since making
// one never waits for anything, and by which plan the maze tries things (trialsOf).
// It switches itself off on a domain that is on a list of dangerous sites (maze-day.js).
import { IMPORT_PER_DAY, IMPORT_WAYS, importAt } from "./fetch-box.js";
import { showsKey } from "./api.js";
import { KEYS } from "./store.js";
import { nearAt } from "./near.js";
import { MEMORY, whoIs, visitsOf, noteVisit, noteWord, foundAt, noteFound, dayOf, forgetVisits } from "./memory.js";
import { LINE_WAYS } from "./line.js";
import { OLD_PER_DAY, OLD_WAYS, leftAt } from "./old.js";
import { SHELL_COMMANDS, SHELL_WAYS, shellAt } from "./command-line.js";
import { MAP_PER_DAY, MAP_WAYS, mapAt } from "./portal-map.js";
import { ASK_PER_DAY, ASK_WAYS, askAt } from "./ask.js";
import { VITE_NAMES, VITE_WAYS, viteAt } from "./vite.js";
import { PARTS } from "./places.js";
import { TRIALS, choose, normalizePlan, unpack } from "./trials.js";
import { networkOf } from "./budget.js";
import { FULL_AT, shareToday } from "./usage.js";

const DAY = 86400;
const FRESH_MS = 5 * 60 * 1000;

// Where a cloud key lies, by what kind of file it is, and where the storage is that it opens
// (cloud.js): any signed request on the name backup., and the one folder without a key.
const KEY_FILE = /^\/(?:(?:root|home\/(?:ubuntu|ec2-user|admin|user|deploy)|app|api|www|web|admin|backend|var\/www(?:\/html)?)\/)?(?:\.?aws\/(credentials|config)|\.(s3cfg)|(?:\.boto|boto\.cfg))(?:\.(?:bak|old|backup|save|orig|txt))?$/;
const STORE = /^\/[a-z]{2,12}-files(?:\/.{0,200})?$/;
export const isSigned = (request) => /^AWS(?:4-[A-Z0-9-]{4,30})? /.test(request.headers.get("authorization") || "") || /[?&](?:X-Amz-Credential|AWSAccessKeyId)=/.test(request.url);
export function cloudAt(pathname, part, request) {
  const file = KEY_FILE.exec(pathname.toLowerCase());
  if (file) return file[1] || file[2] || "boto";
  return part === "backup" && (STORE.test(pathname) || isSigned(request)) ? "store" : "";
}

// What the old blog has (blog.js), on the domain itself: its sign-in page and what that is
// made of, its door for programs, and all that lies behind the sign-in.
const BLOG = {
  "/wp-login.php": "login", "/xmlrpc.php": "programs", "/wp-admin": "folder", "/wp-admin/load-styles.php": "styles", "/wp-admin/admin-ajax.php": "ajax",
  "/wp-admin/images/wordpress-logo.svg": "logo", "/wp-includes/images/yes.svg": "yes", "/wp-includes/images/visibility.svg": "visibility",
  "/wp-admin/install.php": "installed", "/wp-admin/setup-config.php": "setup", "/news": "news", "/news/": "news", "/readme.html": "readme", "/license.txt": "license", "/wp-includes/": "shut", "/index.php": "index", "/wp-cron.php": "empty", "/wp-load.php": "empty", "/wp-blog-header.php": "empty", "/wp-comments-post.php": "comment", "/wp-trackback.php": "trackback", "/wp-signup.php": "signup", "/wp-includes/wlwmanifest.xml": "writer", "/wp-content/themes/twentytwentyone/style.css": "theme",
};
const BLOG_ASKS = /^\?(?:(?:author|p)=\d{1,9}|feed=(?:rss2?|feed|atom)|rest_route=\/[\w/.%-]{0,120})$/i;
// `search`: what was asked of the front page, the old way.
export function blogAt(pathname, search = "") {
  if (pathname === "/") return BLOG_ASKS.test(search) ? "asked" : "";
  if (Object.hasOwn(BLOG, pathname)) return BLOG[pathname];
  // What is hidden there was never the blog's, and has its own answer.
  if (/^\/wp-(?:includes|content\/(?:plugins|themes))\/[^.]/.test(pathname) && !pathname.includes("/.")) {
    if (/^\/wp-content\/plugins\/[a-z0-9-]{2,60}\/[\w./-]{0,120}$/.test(pathname)) return "plugin";
    return pathname.startsWith("/wp-includes/") ? "core" : /^\/wp-content\/themes\/twentytwentyone\/$/.test(pathname) ? "silence" : "nothing";
  }
  if (/^\/wp-sitemap(?:-posts-post-1|-users-1)?\.xml$/.test(pathname)) return "sitemap";
  if (/^\/20\d\d\/[01]\d\/[a-z0-9-]{3,70}\/$/.test(pathname)) return "post";
  if (/^\/wp-content\/uploads\/(?:20\d\d\/(?:[01]\d\/)?)?$/.test(pathname)) return "uploads";
  if (/^\/wp-content\/uploads\/20\d\d\/[01]\d\/[a-z-]{3,40}\.pdf$/.test(pathname)) return "paper";
  if (/^\/(?:news\/)?feed\/?$/.test(pathname)) return "feed";
  if (/^\/wp-json(?:\/|$)/.test(pathname)) return "json";
  if (/^\/author\/[a-z]{2,20}\/$/.test(pathname)) return "author";
  if (/^\/wp-content\/(?:plugins\/|themes\/)?$/.test(pathname)) return "silence";
  if (pathname === "/wp-content/debug.log") return "log";
  if (/^\/wp-config\.php(?:\.(?:bak|old|save|orig|txt)|~)$/.test(pathname)) return "config";
  if (/^\/wp-admin\/(?:php_?info|info|test)\.php$/.test(pathname)) return "nothing";
  if (!pathname.startsWith("/wp-admin/")) return "";
  return /^\/wp-admin\/(?:[\w-]{1,60}\/){0,4}(?:[\w-]{1,60}\.php)?$/.test(pathname) ? "admin" : "nothing";
}

// By the name of its switch: which addresses it has, how many ways it had before there were
// places (places.js), which rows from then still go by, and how many
// answers a visitor gets in a day where that is less than all of them together.
// `part` is for one that has a name of its own (parts.js), or several, and `load` for one whose code is
// only loaded when it is asked for: it gives { answer }, which trap.js calls. `together` is
// for one that a visitor goes through with more than one program: they count as one. `moved`
// says that this was not so before 0.47.0 (memory.js). `apart`: its requests are counted by themselves,
// as whoever guesses passwords would else use up all that a visitor has for the others.
export const MODULES = {
  line: { at: (pathname) => /^\/(?:portal\/export|api\/v1\/(?:export\/invoices\.csv|queue))(?:\/[1-9]\d{3})?\/?$/.test(pathname), variants: LINE_WAYS.length },
  old: { part: "old", at: leftAt, variants: OLD_WAYS.length, perDay: OLD_PER_DAY, together: true, moved: true },
  shell: { part: "old", at: shellAt, variants: SHELL_WAYS.length, perDay: 2 * SHELL_COMMANDS },
  map: { at: mapAt, variants: MAP_WAYS.length, perDay: MAP_PER_DAY, together: true, moved: true },
  ask: { at: askAt, variants: ASK_WAYS.length, perDay: ASK_PER_DAY },
  // The storage on backup. (cloud.js) has every signed request there, whatever it asks for.
  vite: { part: VITE_NAMES, at: (pathname, part, request) => viteAt(pathname) && !(part === "backup" && request !== null && cloudAt(pathname, part, request)), variants: VITE_WAYS.length, together: true },
  cloud: { at: cloudAt, variants: 3, perDay: 30, together: true, load: () => import("./cloud.js") },
  // What it says of itself here is the same as in circle.js (test/circle.test.mjs).
  circle: { at: (pathname) => /^\/(?:api\/v1\/payouts(?:\/settings)?\/?|git\/[a-z]{2,12}\/raw\/main\/deploy\/keys\.txt|backup\/key-notes\.txt)$/.test(pathname), variants: 3, perDay: 40, together: true, load: () => import("./circle.js") },
  // The lists only for whoever shows a key, right or wrong: all others get the API's own answer.
  renew: { at: (pathname, part, request) => /^\/api\/v1\/(?:orders|invoices|keys\/renew)\/?$/.test(pathname) && (/renew/.test(pathname) || (request !== null && showsKey(request))), variants: 3, perDay: 100, together: true, load: () => import("./renew.js") },
  import: { at: importAt, variants: IMPORT_WAYS.length, perDay: IMPORT_PER_DAY, together: true },
  blog: { part: "main", at: (pathname, part, request) => blogAt(pathname, pathname === "/" && request ? new URL(request.url).search : "") !== "", variants: 2, perDay: 450, together: true, apart: true, load: () => import("./blog.js") },
  assist: { at: (pathname) => /^\/portal\/(?:assist|tickets(?:\/[1-9]\d{0,7})?)\/?$/.test(pathname), variants: 3, perDay: 50, together: true, load: () => import("./assist.js") },
};
export const MAZE = Object.keys(MODULES);
const isFor = (own, part) => !own || own === part || (Array.isArray(own) && own.includes(part));
export const moduleAt = (pathname, part = "", request = null) => MAZE.find((id) => isFor(MODULES[id].part, part) && MODULES[id].at(pathname, part, request)) || "";

// ---- what is known for all visitors --------------------------------------------------

// { day, shares: {}, flagged: { host: at }, trials }. `trials` is the plan (trials.js), or null. `shares` is always
// empty: a site with a version before 0.47.0 looks there, and then deals its variants evenly.
export function normalizeMaze(doc) {
  const its = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const d = its(doc);
  const numbers = (from) => Object.fromEntries(Object.entries(its(from)).filter(([k, v]) => k !== "__proto__" && Number.isInteger(v) && v > 0));
  return { v: 1, day: Number.isInteger(d.day) ? d.day : 0, shares: {}, flagged: numbers(d.flagged), trials: normalizePlan(d.trials) };
}

// `at` is when it was last asked for, and `read` when an answer last came.
const NOTHING = { kv: null, at: 0, read: 0, doc: normalizeMaze(null), usage: null };
let held = NOTHING;
export function forgetMaze() {
  held = NOTHING;
  asking = 0;
  forgetVisits();
}
// Since when a request asks for it anew. The others go on with what there is meanwhile. They do not wait for its
// answer: if its visitor hangs up, that never comes. But a copy of the Worker that nobody asked anything for a while
// has a plan that may not hold any more, and then each asks for itself.
let asking = 0;
const ASKING_MS = 5000;
async function known(env) {
  const kv = env.LABYRINTH_KV;
  const now = Date.now();
  if (kv && (held.kv !== kv || now - held.at > FRESH_MS) && !(held.kv === kv && now - held.read <= TRIALS.maxAgeMs && now - asking < ASKING_MS)) {
    asking = now;
    try {
      const { at, docs: [doc, usage] } = await nearAt(env, [KEYS.maze, KEYS.usage]);
      held = { kv, at: Date.now(), read: at, fetched: doc ? doc.fetched : 0, doc: normalizeMaze(doc), usage };
    } catch (err) {
      console.log("labyrinth", "could not read what the maze learned:", String(err && err.message));
      held = { ...held, kv, at: Date.now() };
    }
  }
  return held;
}

// In another account (node.js) the plan is a copy, and `fetched` is when the dashboard gave
// it. A new one begins 20 minutes after it is made, so an older copy may not be in force.
const FETCHED_MS = 19 * 60 * 1000;

// ---- one visitor ---------------------------------------------------------------------

// Which choices one visitor gets, for one request: a function (part) => what choose() in
// trials.js returns, worked out once for each part, and `counts`: whether it may go into the
// record. That is not so where the plan could not be read for a while, or the database could
// not say who it is. For a part with rows only openMaze() knows what is stored, and gives it
// along as `its`: { stored, bot, unseen }. Until then, and for all others, it is null.
//   can: (need) => whether that is there at this host, as in trials.js
//   host: the name that was asked. One that is on a list of dangerous sites, or under one that is, has no line that Claude
//     wrote, and nothing is written down of it, as it had no chance of one either
export async function trialsOf(env, { ip, can, host = "", now = Date.now() }) {
  const { doc, read, fetched } = await known(env);
  const fresh = Date.now() - read <= TRIALS.maxAgeMs && !(fetched && Date.now() - fetched > FETCHED_MS);
  const isListed = Object.keys(doc.flagged).some((name) => host === name || host.endsWith(`.${name}`));
  const made = new Map();
  return (part, its = null) => {
    if (!made.has(part) && Object.hasOwn(PARTS, part) && (its || !PARTS[part].row)) {
      const given = choose(doc.trials, part, { ip, can, now, ...its });
      made.set(part, { ...(isListed ? withoutLines(part, given) : given), counts: fresh && !(its && its.unseen) });
    }
    return made.get(part) || null;
  };
}
function withoutLines(part, given) {
  const slots = PARTS[part].places.filter(({ slot }) => slot);
  const all = (value) => Object.fromEntries(slots.map(({ id }) => [id, value]));
  return { ...given, choice: { ...given.choice, ...all(0) }, on: { ...given.on, ...all(false) }, texts: all("") };
}

// Who asks a module and what it did before:
//   { part, who, now, variant, choice, on, texts, old, group, row, over, closed, next, save() }
// row is null for one that is new. A module puts what is to be remembered in
// `next`, and save() writes it down. With `same` only the request is counted.
// `old` is the way of a visitor from before there were places, or null, and then `choice` holds
// (places.js). `variant` is one of the two, for modules with a single place and for the tag.
// `texts` are the lines that Claude wrote, as choose() gives them. The command line has those of the old server, as
// it shows the front page of that one as a file.
export async function openMaze(env, { part, secret, host, ip, client, bot = "", trials = null, guesses = false, now = Date.now() }) {
  const seconds = Math.floor(now / 1000);
  const { together, moved, variants } = MODULES[part];
  const who = whoIs(secret, host, ip, together ? {} : client);
  const network = networkOf(ip);
  const net = network ? whoIs(secret, "network", network) : "";
  // The command line shows the front page of the old server as a file, so it has to know what its visitor has there. That lies under the
  // name for all programs, and is not counted here.
  // What opened the old blog for anybody, for who tries a password there (blog-admin.js).
  const blog = guesses && part === "blog" ? whoIs(secret, host, "found") : "";
  const [found, { usage }, rows] = await Promise.all([blog ? foundAt(env, blog, seconds) : [], known(env), visitsOf(env, who, moved ? whoIs(secret, host, ip, client) : part === "shell" ? whoIs(secret, host, ip) : "", net)]);
  const atOld = rows.get("old") || null;
  if (part === "shell" && atOld && atOld.moved) rows.delete("old");
  const row = rows.get(part) || null;
  const { apart = false } = MODULES[part];
  const today = [...rows].reduce((sum, [id, r]) => sum + (r.day === dayOf(seconds) && !(MODULES[id] && MODULES[id].apart) ? r.today : 0), 0);
  const here = [...rows.values()].some((r) => r.at > seconds - DAY);
  const visit = { part, who, now: seconds, row, variant: 0, over: (!apart && today >= MEMORY.perDay) || (row !== null && row.day === dayOf(seconds) && row.today >= (MODULES[part].perDay || Infinity)), closed: !here && shareToday(usage, now) >= FULL_AT, code: null, next: null, choice: {}, on: {}, texts: {}, old: null, group: 0, save: async () => "nothing to save" };
  if (visit.closed) return visit;
  if (MODULES[part].load) visit.code = await MODULES[part].load();
  // What its network has comes first, but for a visitor from before there were places: that one keeps its way.
  const storedOf = (its, own) => (its && !(own && unpack(own.variant).old !== null) ? its.variant : own && own.variant);
  const shared = rows.networks.get(part) || null;
  const stored = storedOf(shared, row);
  const unseen = rows.unseen === true;
  const deal = trials || (await trialsOf(env, { ip, host, now }));
  const { choice, on, texts, old, group, pack } = deal(part, { stored, bot, unseen });
  const isNews = !unseen && old === null && (!shared || shared.variant !== pack || shared.at < seconds - DAY);
  Object.assign(visit, { choice, on, texts, group, found, net, old: old === null || old < variants ? old : 0 });
  // The group that is written down for the network counts there, and not the one of its address: they differ once the owner
  // changed how many are for research, and the page and the file have to say the same.
  if (part === "shell") visit.texts = deal("old", { stored: storedOf(rows.networks.get("old") || null, atOld), bot, unseen }).texts;
  visit.variant = visit.old ?? Object.values(choice)[0];
  // Asking on after the end is not counted, or that would make for the next one.
  const stays = () => visit.next.end > 0 && row !== null && JSON.stringify(row.state) === JSON.stringify(visit.next);
  visit.save = () => (visit.next && !stays() ? noteVisit(env, { who, part, bot, variant: pack, state: visit.same ? null : visit.next, now: seconds, had: row, unseen, net: isNews ? net : "" }).then((said) => (visit.word ? noteWord(env, visit.word, seconds).then(() => said) : said)) : "nothing to save");
  // And one more of those. It works from anywhere as soon as the answer is on its way.
  if (blog) {
    const save = visit.save;
    visit.save = () => (visit.finds ? Promise.all([save(), noteFound(env, blog, visit.finds, seconds)]).then(([said]) => said) : save());
  }
  return visit;
}
