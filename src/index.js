// Labyrinth on Cloudflare Workers. The short way in is withLabyrinth(), at the
// end of this file. The three calls it is made of can also be used directly:
//
//     import { labyrinthFetch, labyrinthMiss, labyrinthScheduled } from "@dubsector/labyrinth";
//
//     export default {
//       async fetch(request, env, ctx) {
//         // ... the site's own routes first ...
//         const trapped = await labyrinthFetch(request, env, ctx);
//         if (trapped) return trapped;
//         const response = await env.ASSETS.fetch(request);   // the site's own answer
//         if (response.status === 404) labyrinthMiss(request, env, ctx);
//         return response;
//       },
//       scheduled: labyrinthScheduled,
//     };
//
// labyrinthFetch serves the private dashboard (on the Worker whose role that
// is) and springs the trap; it returns null for everything that is neither,
// so real visitors pass straight through.
// labyrinthMiss notes a request that found nothing, which is how new bait is
// discovered. labyrinthScheduled runs the daily learning job a step at a time.
//
// Everything is optional. With no bindings at all the trap still works, with a
// flat delay, exactly as trap.js does on its own. Each binding adds a part:
//   LABYRINTH_AE        Analytics Engine dataset: probes are recorded
//   LABYRINTH_MISS_AE   Analytics Engine dataset: misses are recorded
//   LABYRINTH_KV        KV namespace: what has been learned (names, bait, pacing)
//   LABYRINTH_DB        D1 database: each day's totals, kept for good (keep.js)
//   LABYRINTH_ARCHIVE   R2 bucket: the raw probes of each day, kept for good (archive.js)
// Several sites can share the same three and so feed one dashboard and learn
// together. One Worker among them has LABYRINTH_ROLE = "dashboard": it serves
// the dashboard and runs the daily job. Every other one only traps.
//
// Each network has a budget of decoys, so that something stuck in a loop
// cannot draw them without end: LABYRINTH_NET_BURST in ten minutes (600) and
// LABYRINTH_NET_DAY in a day (5000). budget.js says why they are that high.
//
// With a secret LABYRINTH_KEY of 32 characters or more, decoys carry lures:
// lines that say where more decoys are (lures.js says how and why).
// LABYRINTH_LURES picks how much is planted: "notes" (the default), "full" or
// "off". LABYRINTH_KEY_OLD keeps tokens made under an earlier key readable.
// Without the key nothing is planted.
//
// With a secret LABYRINTH_SEED of 32 characters or more, every host has decoys
// of its own: other people, servers, dates, numbers and words (world.js). One
// seed covers all the sites of a Worker. It is best set before a site is put
// behind the trap and then left alone, since changing it changes every decoy.
// Without it all sites give the same ones.
//
// Only the trap and what it needs on every request are loaded up front. The
// dashboard and the daily job are imported when they are first asked for, so a
// scanner's request, or a visitor's, never pays for code it does not use.
import { near } from "./near.js";
import { HEADER } from "./link.js";
import { labyrinth, serve, isBait, markedTool, toolFor } from "./trap.js";
import { pace, voiceFor, normalizePolicy, defaultPolicy, DEFAULTS, READER_FILE_MS } from "./pacing.js";
import { normalizeRules, emptyRules, learnedBait, neverBait } from "./rules.js";
import { withDecisions } from "./decide.js";
import { clientFor, firmTool, isCrawler } from "./classify.js";
import { sendingSoon } from "./soon.js";
import { besideVisit, freshNumber, hasRoom } from "./beside.js";
import { clientOf, pointOf, recordHit, recordMiss } from "./record.js";
import { KEYS, readDoc, isIgnored, normalizeMine, isDashboardRole, isNodeRole, dashboardBase, dashboardPages, onDashboardHost, trimSlash } from "./store.js";
import { createBudget, BUDGET } from "./budget.js";
import { exploitOf, SERVER_ACTION } from "./exploits.js";
import { isCheck, answerCheck, isDoor, answerDoor } from "./check.js";
import { MOST_KEPT, takeCopy, takeOther, mayKeep, readSent, dropCopy, fromOwnPage, presented, sentDecoy } from "./sent.js";
import { carries } from "./cut.js";
import { isAttack, isLeftAlone, isPlainText } from "./standing.js";
import { isRelay, relayed } from "./relay.js";
import { createLures, tokenless } from "./lures.js";
import { isPart } from "./reading.js";
import { spotTest, isTest } from "./selftest.js";
import { stagesOf, limitsOf, groupsOf } from "./returning.js";
import { pointed } from "./unseen.js";
import { createPatience, firstFor, shownFor, isHeldOut, waitFor, capFor, probeFor, roomFor } from "./patience.js";
import { isSignin, forgetSignins } from "./signin.js";
import { forgetJobs } from "./jobs.js";
import { isInside, forgetInside } from "./inside.js";
import { isLeftover } from "./leftovers.js";
import { isPortal } from "./portal.js";
import { isStore } from "./stores.js";
import { leftAt } from "./old.js";
import { isOnward } from "./onward.js";
import { shellAt } from "./command-line.js";
import { mapAt } from "./portal-map.js";
import { askAt } from "./ask.js";
import { mannerOf } from "./manner.js";
import { isViteHost, viteAt } from "./vite.js";
import { clueSaid } from "./clues.js";
import { noteClue } from "./memory.js";
import { blogAt, cloudAt, moduleAt, openMaze, trialsOf, forgetMaze } from "./maze.js";
import { companyAt, answerFor, hidden, forgetCompanies } from "./daedalus.js";
import { wildSites, apiSites, openSites, lookedSites, oneSite, homeOf, partOf, isAdded, PARTS } from "./sites-list.js";
import { worldOf, usableSeed, isCompanyHost, isOffIn, turnFor } from "./world.js";
import { mayBeExchange, isService, nothingHere, buildFrom } from "./exchange.js";
import { turnWorld } from "./decoys.js";
import { madeUpPath, testsTheTrap } from "./made-up.js";

// Settings saved under the project's first spelling (LABRYNTH_...) still count,
// so a secret set before the name was corrected does not have to be set again.
// The corrected name wins when both exist.
//
// A site that still has the vault under its name from Maze 0.52.0, the box, goes on putting
// things in there. Without this what bots sent to it would be gone, and nothing would say so.
export function settings(env) {
  if (!env) return env;
  const out = {};
  for (const key of Object.keys(env)) out[key] = env[key];
  for (const key of Object.keys(env)) {
    if (!key.startsWith("LABRYNTH_")) continue;
    const now = `LABYRINTH_${key.slice(9)}`;
    if (out[now] === undefined || out[now] === null || out[now] === "") out[now] = env[key];
  }
  if (!out.LABYRINTH_VAULT && out.LABYRINTH_BOX) out.LABYRINTH_VAULT = out.LABYRINTH_BOX;
  return out;
}

const number = (value) => (Number(value) > 0 ? Number(value) : undefined);
// The delays the owner allows, from the Worker's settings.
export const bounds = (env) => ({
  baseMs: number(env.LABYRINTH_DELAY_MS),
  minMs: number(env.LABYRINTH_MIN_DELAY_MS),
  maxMs: number(env.LABYRINTH_MAX_DELAY_MS),
});

// What has been learned, kept in memory between requests for a few minutes so
// that most requests read nothing. Anything that goes wrong reading it (no
// namespace, a daily limit reached, a damaged document) leaves the trap running
// on what it had, or on nothing learned at all.
const FRESH_MS = 5 * 60 * 1000;
let held = { at: 0, kv: null, rules: null, policy: null, stages: new Map(), wild: new Set(), api: new Set() };

let reading = null;
export async function learned(env, { fresh = false, ctx = null } = {}) {
  const kv = env && env.LABYRINTH_KV;
  if (!kv) return { rules: emptyRules(), policy: null };
  const now = Date.now();
  if (!fresh && held.kv === kv && held.rules) {
    if (now - held.at < FRESH_MS) return held;
    // Gone stale: a scanner's request does not wait for the read. It gets
    // what is held, and one read for the whole isolate runs behind it.
    if (ctx && typeof ctx.waitUntil === "function") {
      if (!reading) {
        held = { ...held, at: now };
        reading = refresh(env, kv, false, ctx).finally(() => (reading = null));
        ctx.waitUntil(reading);
      }
      return held;
    }
  }
  return refresh(env, kv, fresh, ctx);
}

async function refresh(env, kv, fresh, ctx) {
  const now = Date.now();
  try {
    const keys = [KEYS.rules, KEYS.pacing, KEYS.decisions, KEYS.returning, KEYS.sites, KEYS.mine];
    const [rules, policy, decisions, returning, sites, mine] = fresh ? await Promise.all(keys.map((key) => kv.get(key, { type: "json" }))) : await near(env, keys, { ctx });
    held = { at: now, kv, rules: withDecisions(normalizeRules(rules), decisions), policy: normalizePolicy(policy, bounds(env)), stages: stagesOf(returning), limits: limitsOf(returning), groups: groupsOf(returning), wild: wildSites(sites), api: apiSites(sites), open: openSites(sites), looked: lookedSites(sites), mine: normalizeMine(mine) };
  } catch (err) {
    console.log("labyrinth", "could not read what was learned:", String(err && err.message));
    if (held.kv !== kv || !held.rules) held = { at: now, kv, rules: emptyRules(), policy: null, stages: new Map(), wild: new Set(), api: new Set() };
    else held = { ...held, at: now };
  }
  return held;
}
// The owner's own address, as far as this isolate knows (mine.js), or a test
// of theirs from elsewhere (selftest.js).
const isOwn = (env, request, ip) => isTest(request) || isIgnored({ LABYRINTH_IGNORE_IPS: env.LABYRINTH_IGNORE_IPS, LABYRINTH_MINE: held.mine }, ip);
// After the dashboard changes the rules, this isolate should use them at once.
export function forget() {
  held = { at: 0, kv: null, rules: null, policy: null, stages: new Map(), wild: new Set(), api: new Set() };
  forgetCompanies();
  forgetJobs();
  forgetMaze();
  deep = createBudget();
  copies = createBudget();
  forgetInside();
  forgetSignins();
  caught.clear();
}

// Whether a request is for one of the dashboard's own pages, on the Worker
// that serves the dashboard and on the host it answers on.
const isDashboard = (env, url) =>
  isDashboardRole(env) && onDashboardHost(env, url.hostname) && ([...Object.values(dashboardPages(dashboardBase(env))), `${dashboardBase(env)}/gangs`].includes(trimSlash(url.pathname)) || url.pathname.startsWith(`${dashboardBase(env)}/share/`));

// Closed, never passed on: whatever goes wrong in the dashboard, the answer is
// a plain error, so a sign-in or a form is not handed to the site instead.
async function dashboardPage(request, env, ctx) {
  try {
    const [{ dashboard }, { withFresh }, { loadMine }] = await Promise.all([import("./dashboard.js"), import("./fresh.js"), import("./mine.js")]);
    return await dashboard(request, await (await import("./accounts.js")).withAccounts(await loadMine(withFresh(env))), ctx);
  } catch (err) {
    console.log("labyrinth", "dashboard failed:", String(err && err.message));
    return failed();
  }
}

export async function labyrinthFetch(request, rawEnv, ctx) {
  const env = settings(rawEnv) || {};
  const url = new URL(request.url);
  if (isDashboard(env, url)) {
    const page = await dashboardPage(request, env, ctx);
    if (page) return page;
  }
  const called = await door(request, env, url);
  if (called) return called;
  const visit = await relay(request, env, url, ctx);
  if (visit) return visit;
  // The site has said already that nothing is there. If it read the body to
  // find that out, the address is all there is to go by.
  const taken = takeCopy(request, url, env);
  if (!taken) return trap(request, env, url, ctx);
  const trapped = await trapSent(request, env, url, ctx, taken);
  if (!trapped) dropCopy(taken);
  return trapped;
}

// What each network may draw before the trap goes quiet for it (budget.js
// says why the numbers are generous). One count for the whole isolate.
const budget = createBudget();
let deep = createBudget();
let copies = createBudget();
const limits = (env) => ({ burst: number(env.LABYRINTH_NET_BURST), day: number(env.LABYRINTH_NET_DAY) });

// How long each bot here has turned out to wait (patience.js), for the whole
// isolate like the budget.
let patience = null;
const patienceOf = () => (patience ||= createPatience({ cache: (typeof caches === "object" && caches && caches.default) || null }));

// The lures, made once for each key and mode this isolate is given. Making
// them takes a few hashes of the key, and that is not paid on every request.
// Without a usable key they plant nothing, and only see to it that a path
// shaped like a lure's address gets the site's own 404.
let planted = { key: undefined, old: undefined, mode: undefined, lures: null };
export function luresOf(env) {
  const key = env.LABYRINTH_KEY;
  const old = env.LABYRINTH_KEY_OLD;
  const mode = env.LABYRINTH_LURES;
  if (!planted.lures || planted.key !== key || planted.old !== old || planted.mode !== mode) {
    planted = { key, old, mode, lures: createLures({ key, oldKey: old, mode: String(mode || "").trim().toLowerCase(), stageOf: (network) => held.stages.get(network) || 1 }) };
  }
  return planted.lures;
}

// What the decoys of a site are made of (world.js). A company's story comes with
// the code of the Worker it belongs to, in withLabyrinth(site, { story }), and
// travels in the settings under a name that no setting can have.
const STORY = Symbol("story");
// Where no key is planted, the features that are nothing but keys are off as well, so
// that nothing points to them. One object for each story, as world.js goes by that.
const keyless = new WeakMap();
function storyFor(env, story) {
  if (String(env.LABYRINTH_LURES || "").trim().toLowerCase() !== "off" && String(env.LABYRINTH_KEY || "").length >= 32) return story;
  if (!keyless.has(story)) keyless.set(story, { ...story, off: [...(Array.isArray(story.off) ? story.off : []), "cloud", "circle", "renew"] });
  return keyless.get(story);
}
// A name the owner has taken back (sites-list.js) is no site's.
const belongs = (sites, hostname) => partOf(hostname.toLowerCase()) !== "" && sites.has(oneSite(hostname.toLowerCase()));
const isWild = (hostname) => belongs(held.wild, hostname);
// Without the list, what a real person might have sent is locked.
const isOpen = (hostname) => Boolean(held.open) && belongs(held.open, hostname);
// For a site's own Worker: which part of a made-up company a host shows
// (parts.js), "main" for the domain itself and "" for one that is not in use.
export async function partAt(rawEnv, hostname, ctx) {
  const host = hostname.toLowerCase();
  await learned(settings(rawEnv) || {}, { ctx });
  return partOf(host) === "main" ? "main" : isWild(host) ? partOf(host) : "";
}
// What the made-up API is worked out with, on a site that plays one (api.js), and
// "" on any other. It takes a seed: without one every Labyrinth would have the
// same records.
const apiOf = (env, hostname) => (belongs(held.api, hostname) && usableSeed(env.LABYRINTH_SEED) ? env.LABYRINTH_SEED : "");
// The names on which it has its backups and its builds (stores.js), those there are.
// None that its owner has switched off (features.js).
const offIn = (env, id) => Boolean(env[STORY]) && isOffIn(env[STORY], id);
function namesOf(env, hostname) {
  const home = homeOf(hostname.toLowerCase()).replace(/^www\./, "");
  return Object.fromEntries(["backup", "ci", "old", "staging"].map((name) => [name, `${name}.${home}`]).filter(([name, host]) => isAdded(host) && !offIn(env, name)));
}
// Where the made-up company has its mail server (exchange.js), or null: only for one
// that is all made up, and once that name is on the list.
function mailOf(env, hostname) {
  if (!isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, hostname) || !apiOf(env, hostname)) return null;
  const host = `mail.${homeOf(hostname.toLowerCase()).replace(/^www\./, "")}`;
  const here = hostname.toLowerCase() === host;
  return partOf(host) === "mail" && (here || isAdded(host)) && !offIn(env, "mail") ? { host, here, build: buildFrom(env.LABYRINTH_MAIL_BUILD, Date.now()) } : null;
}
const ownSecret = (env) => (usableSeed(env.LABYRINTH_SEED) && env.LABYRINTH_SEED) || env.LABYRINTH_KEY || "";
export const mannerFor = (env, hostname) => mannerOf(ownSecret(env), hostname, homeOf(hostname.toLowerCase()));
// What settles the times that a site names (waits.js), where no world is in force.
const turnAt = (env, hostname) => turnFor(ownSecret(env), homeOf(hostname.toLowerCase()));
const siteOf = (env, hostname) => worldOf(env.LABYRINTH_SEED, homeOf(hostname.toLowerCase()), { story: env[STORY] || null, hosts: env.LABYRINTH_COMPANY_HOSTS, wild: isWild(hostname), key: env.LABYRINTH_KEY });

// A Labyrinth in another account that sends its records or asks what was learned
// (accounts.js). Null for everybody else.
async function door(request, env, url) {
  if (!request.headers.has(HEADER) || !isDashboardRole(env)) return null;
  return (await import("./accounts.js")).atDoor(request, env, url);
}

// Those that another web server passes on.
const passedOn = new WeakSet();
// A request handed over by a site that is not on Cloudflare (relay.js): the
// same trap, for the request its visitor made. Null when there is no good
// key, and the address is then one like any other.
async function relay(request, env, url, ctx) {
  if (!isRelay(url.pathname) || !isDashboardRole(env) || !onDashboardHost(env, url.hostname)) return null;
  const visit = await relayed(request, env, url);
  if (!visit) return null;
  const at = new URL(visit.url);
  passedOn.add(visit);
  try {
    // The site has already said that it has nothing there.
    if (isCheck(at.pathname)) {
      const answer = await answerCheck(visit, env, at, 404);
      if (answer) return answer;
    }
    const taken = takeCopy(visit, at, env);
    const trapped = await (taken ? trapSent(visit, env, at, ctx, taken) : trap(visit, env, at, ctx));
    if (trapped) return trapped;
    noteMiss(visit, env, at, { ctx, taken: taken || takeOther(visit, at, env) });
  } catch (err) {
    console.log("labyrinth", "relay failed:", String(err && err.message));
  }
  return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

// Whether the owner or the daily job made bait of a path. One given in full
// answers whatever it looks like; the start of one does not reach names that
// nobody has (made-up.js).
function settledBait(rules, pathname, host) {
  if (!learnedBait(rules, pathname)) return false;
  return !madeUpPath(pathname, host) || Boolean(learnedBait({ bait: rules.bait.filter((b) => !b.prefix) }, pathname));
}

// What the maze tries with whoever asks (trialsOf in maze.js), on a host that is all made up,
// and null on any other: nothing is read for one that is real.
async function trialsAt(request, env, url) {
  if (!env[STORY] || !apiOf(env, url.hostname) || !isWild(url.hostname) || !isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) return null;
  return trialsOf(env, { ip: request.headers.get("cf-connecting-ip") || "", host: url.hostname.toLowerCase(), can: (need) => (need === "backup" || need === "ci" ? Boolean(namesOf(env, url.hostname)[need]) : !offIn(env, need)) });
}
// Who asks a module of the maze (maze.js), and what it did there before. Looked up here,
// as nothing is waited for once an answer is made. null for any other address.
async function visitAt(request, env, url, rules, trials) {
  const part = trials && moduleAt(url.pathname, partOf(url.hostname.toLowerCase()), request);
  if (!part || offIn(env, part)) return null;
  const secret = apiOf(env, url.hostname);
  const c = clientOf(request);
  const ip = request.headers.get("cf-connecting-ip") || "";
  // The owner's own tests are remembered, and nothing is learned from them.
  const bot = isOwn(env, request, ip) ? "" : clientFor(firmTool(toolFor(request, url.pathname)), c.userAgent, rules, c.sig, c.stack);
  return openMaze(env, { part, secret, host: homeOf(url.hostname.toLowerCase()).replace(/^www\./, ""), ip, client: c, bot, trials, guesses: request.method === "POST" && !offIn(env, "breakin") && /^\/(?:wp-login|xmlrpc)\.php$/.test(url.pathname) });
}

// An address of the open development server (vite.js). On the names it did not always have,
// only where it is switched on, so that nothing is different there without it.
const devAt = (env, url) => isViteHost(url.hostname) && viteAt(url.pathname) && (/^staging\./i.test(url.hostname) || (Boolean(env[STORY]) && !offIn(env, "vite")));

// The old blog of a company that is all made up (blog.js).
const blogOn = (env) => Boolean(env[STORY]) && !offIn(env, "blog");
// It has one name, and with "www." in front it sends there. null for anything else.
async function toBlog(request, env, url, ctx) {
  const host = url.hostname.toLowerCase();
  const main = host.slice(4);
  if (env.LABYRINTH_OFF || !host.startsWith("www.") || !blogOn(env) || blogAt(url.pathname, url.search) === "" || !isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, main)) return null;
  await learned(env, { ctx });
  if (!apiOf(env, main) || !isWild(main)) return null;
  noteMiss(request, env, url);
  return new Response(null, { status: 301, headers: { location: `https://${main}${url.pathname}${url.search}` } });
}

// The trap alone: a decoy for a scanner's probe, null for anything else.
async function trap(request, env, url, ctx) {
  await spotTest(request, env, url.hostname);
  const head = request.method === "HEAD";
  if (request.method === "OPTIONS" && isService(url.pathname) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) request = new Request(request, { method: "GET" });
  // Its doors for programs answer that question like any other (blog.js).
  if (request.method === "OPTIONS" && blogOn(env) && /^\/(?:xmlrpc\.php|wp-json(?:\/.*)?)$/.test(url.pathname) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) request = new Request(request, { method: "GET" });
  if (env.LABYRINTH_OFF || (request.method !== "GET" && !head)) return null;
  const moved = await toBlog(request, env, url, ctx);
  if (moved) return moved;

  // Paths that browsers and crawlers ask for on their own can never be bait,
  // so the common misses (a favicon, robots.txt) cost no lookup at all.
  const builtIn = isBait(url.pathname, undefined, url.hostname);
  // The front page of a name like docs.example.com may be one of ours (parts.js).
  const front = url.pathname === "/" && PARTS.includes(url.hostname.split(".")[0].toLowerCase());
  // So may the sign-in of a company that is all made up (signin.js), what lies
  // behind it (inside.js) and its code repository (repository.js).
  // And what it left readable (leftovers.js), and the parts of its pages (reading.js).
  const door = (isPart(url.pathname) || isSignin(url.pathname) || isPortal(url.pathname) || isInside(url.pathname) || isLeftover(url.pathname) || isStore(url.pathname) || leftAt(url.pathname) || shellAt(url.pathname) || mapAt(url.pathname) || cloudAt(url.pathname, url.hostname.split(".")[0].toLowerCase(), request) || askAt(url.pathname) || devAt(env, url) || (blogOn(env) && blogAt(url.pathname, url.search) !== "" && partOf(url.hostname.toLowerCase()) === "main") || (isOnward(url.pathname) && Boolean(env[STORY]) && !offIn(env, "onward")) || url.pathname.startsWith("/git/")) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
  // So may the mail server of a company that is all made up.
  const mail = mayBeExchange(url.pathname) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
  if (!builtIn && !front && !door && !mail && neverBait(url.pathname) && !markedTool(request) && !exploitOf(request, url)) return null;

  const { rules, policy } = await learned(env, { ctx });
  const trials = await trialsAt(request, env, url);
  const maze = await visitAt(request, env, url, rules, trials);
  const answer = labyrinth(request, {
    ...hooks(request, env, ctx, rules, policy),
    maze,
    trials,
    isBait: (pathname) => settledBait(rules, pathname, url.hostname),
    lures: luresOf(env),
  });
  if (answer && maze && !head) ctx.waitUntil(maze.save());
  // A HEAD answered here used to reach the site's 404 and be noted as a miss.
  // It still is, with its method, so the data loses nothing: the probe row
  // belongs to the GET that follows.
  if (answer && head) noteMiss(request, env, url);
  return answer;
}

// The same for a request that sent something: `taken` is what sent.js kept of
// it before the site was asked. Without an answer the copy is still there to be read.
async function trapSent(request, env, url, ctx, taken) {
  await spotTest(request, env, url.hostname);
  const { rules, policy, wild } = await learned(env, { ctx });
  if (taken.family.wild && !(wild && isWild(url.hostname))) return null;
  const secret = apiOf(env, url.hostname);
  if (taken.family.api && !secret) return null;
  // How the answer sounds is learned along with the pacing, and stays as it
  // was where that is switched off.
  let said = { voice: "wordy", tag: "" };
  if (policy && !rules.paused.pacing) {
    const c = clientOf(request);
    said = voiceFor(policy, { type: clientFor(firmTool(toolFor(request, url.pathname)), c.userAgent, rules, c.sig, c.stack), ip: request.headers.get("cf-connecting-ip") || "" });
  }
  const trials = await trialsAt(request, env, url);
  const maze = await visitAt(request, env, url, rules, trials);
  const made = await sentDecoy(taken, request, url, { visit: maze, trials, names: namesOf(env, url.hostname), bait: isBait, lures: luresOf(env), voice: said.voice, wild: isWild(url.hostname), site: siteOf(env, url.hostname), secret, home: homeOf(url.hostname), mail: mailOf(env, url.hostname), manner: mannerFor(env, url.hostname) });
  if (made && maze) ctx.waitUntil(maze.save());
  return made ? serve(request, url, made.decoy, { ...hooks(request, env, ctx, rules, policy, said.tag, made.sent), trials }, { via: made.via, planting: made.planting }) : null;
}

// Who asked for bait or tried an attack in the last half hour, as far as this isolate
// knows. What comes next from there comes from a bot too (hot and cold, copy.js).
const CAUGHT = { ms: 30 * 60 * 1000, most: 5000 };
const caught = new Map();
export function caughtBefore(ip, now, at = Date.now()) {
  const was = at - (caught.get(ip) || -Infinity) < CAUGHT.ms;
  if (now && ip) {
    if (caught.size >= CAUGHT.most) caught.clear();
    caught.set(ip, at);
  }
  return was;
}
// A password or a key that only our decoys hold, in what was sent: { place, weeks, value },
// or null. value is "" where only the number of the place is known.
function plantedIn(env, request, url, sent, hit) {
  const used = hit.keys && hit.keys.used;
  const said = [presented(request), url.search, sent && sent.bytes ? new TextDecoder().decode(sent.bytes) : ""].join("\n");
  const [value] = /(?<![0-9A-Za-z])app-[0-9a-f]{20}(?![0-9A-Za-z])/.exec(said) || [];
  const via = value ? luresOf(env).marked(value, { host: homeOf(url.hostname), ip: hit.ip, now: Date.now() }) : null;
  return via ? { place: via.place, weeks: via.ageEpochs, value } : used && used.place ? { place: used.place, weeks: 0, value: "" } : null;
}

// A code that is only described in words (clues.js): when the text arrived, or what the answer to it
// was. Nobody waits for it. Gives what the record says of an answer, and "" for a text.
async function clueNoted(env, { clue, sent }, stay) {
  const at = Date.now();
  if (clue.right === undefined) {
    const { completed } = await stay;
    // Whoever hung up before has not seen it.
    if (completed) await noteClue(env, clue, Date.now());
    return "";
  }
  return `${sent.action}, ${clueSaid(clue.right, await noteClue(env, clue, at), clue.sample)}`;
}

// What every decoy goes through on its way out: the budget, the pacing and
// the record.
function hooks(request, env, ctx, rules, policy, said, sent = null) {
  const head = request.method === "HEAD";
  let client;
  const who = () => (client ||= clientOf(request));
  const ip = request.headers.get("cf-connecting-ip") || "";
  const longest = bounds(env).maxMs || DEFAULTS.maxMs;
  // What is known of this bot's patience, once it is asked for.
  let known = null;
  let readMs = 0;
  const patient = () => {
    if (isHeldOut(ip)) return "";
    known ||= patienceOf().of(ip, who().stack, { limitOf: (network) => held.limits && held.limits.get(network), groupOf: (network) => held.groups && held.groups.get(network) });
    return { wait: (how) => waitFor(known.state, how), cap: (ms) => capFor(known.state, ms), probe: (maxMs) => (head ? 0 : probeFor(known.state, maxMs)) };
  };
  return {
    // Minotaur mode, for the site this request is for (sites-list.js).
    wild: isWild(new URL(request.url).hostname),
    site: siteOf(env, new URL(request.url).hostname),
    api: apiOf(env, new URL(request.url).hostname),
    // A name like api.example.com has the keys of its domain, and a part to show.
    home: homeOf(new URL(request.url).hostname),
    part: partOf(new URL(request.url).hostname),
    mail: mailOf(env, new URL(request.url).hostname),
    names: namesOf(env, new URL(request.url).hostname),
    // How this installation differs from any other (manner.js).
    manner: mannerFor(env, new URL(request.url).hostname),
    relayed: passedOn.has(request),
    delayMs: bounds(env).baseMs,
    minMs: bounds(env).minMs,
    maxMs: longest,
    // Asked only once a decoy is about to go out, so a request that is not
    // bait never touches the budget. A HEAD is not charged, since it holds
    // nothing open, but it gets the same answer a GET would. A decoy reached
    // through a lure is a decoy like any other and is counted the same.
    allow: () => (head ? budget.open(ip, limits(env)) : budget.spend(ip, limits(env))),
    // And how much of it may be from inside a made-up company.
    deep: (what) => {
      const [from, day] = what === "repo" ? [copies, BUDGET.repo] : [deep, number(env.LABYRINTH_DEEP_DAY) || BUDGET.deep];
      const most = { day, burst: Infinity };
      return head ? from.open(ip, most) : from.spend(ip, most);
    },
    // What other copies of the Worker know of this bot, before its answer is timed.
    ready: () => {
      if (rules.paused.pacing || !policy || head || !patient()) return null;
      const asked = patienceOf().ready(known, { later: ctx && typeof ctx.waitUntil === "function" ? (work) => ctx.waitUntil(work) : null });
      return asked && asked.then((ms) => void (readMs = ms + 1));
    },
    // Two parts this bot has not seen, on a page that leads on. Not for one that is
    // left as it was, nor for a crawler that says so: they get the same page each time.
    point: (decoy) => pointed(decoy, known && !isCrawler(who().userAgent) ? known.state : null, { mail: mailOf(env, new URL(request.url).hostname), names: namesOf(env, new URL(request.url).hostname) }),
    // With nothing to learn into, or with pacing switched off, every decoy
    // takes the flat delay as before. The one exception is a request that
    // came through a note: it is paced as a reader even before anything has
    // been learned. The kind of bot stays the client's own either way.
    pace: rules.paused.pacing
      ? undefined
      : ({ kind, steps, tool, via, slow, long, about = 0, follows = false }) => {
          const reader = Boolean(via && via.reader);
          if (!policy && !reader) return null;
          const c = who();
          const type = clientFor(firmTool(tool), c.userAgent, rules, c.sig, c.stack);
          const patience = reader ? undefined : patient();
          // A page that leads on without a number of its own (counted in patience.js).
          if (steps === true) steps = 1;
          const chosen = { ...pace(policy || defaultPolicy(bounds(env)), { type, ip, kind, steps, long, reader, patient: patience }), type };
          Object.assign(chosen, reader ? { most: READER_FILE_MS } : roomFor(known && patience ? known.state : null, chosen.delayMs, { door: kind === "door", longest }));
          // The first page of a name, where that is to take longer (places.js). What is learned of this bot goes by
          // what it would have taken (`meant`), so that the pages after it are paced as they always were.
          if (about && known && patience) {
            const first = firstFor(known.state, about, chosen.delayMs);
            if (first) Object.assign(chosen, { meant: chosen.delayMs, delayMs: first.delayMs, most: Math.min(longest, first.most) });
          }
          // On some names of a made-up company such an answer takes as long as this bot has waited for a file (trap.js).
          const shown = follows && known && patience ? shownFor(known.state) : 0;
          if (shown > chosen.delayMs || (shown && follows === "quick")) Object.assign(chosen, { shown, shownMost: Math.min(longest, roomFor(known.state, shown, { door: true }).most) });
          // An answer to what was sent goes by how it sounded (voiceFor), not
          // by its pace: nobody expects a job on a server to be quick, so a
          // slow one takes twice as long as the pacing picked.
          if (said !== undefined) chosen.tag = reader || !said ? "" : `${said}:${known ? "a" : "b"}`;
          // Not for one whose limit is known: twice as long is past it.
          return slow && !(known && (known.state.limit || known.state.low)) ? { ...chosen, delayMs: Math.min(chosen.delayMs * 2, longest), most: longest } : chosen;
        },
    onHit: (hit, stay) => {
      // Nothing of the request itself is ever logged.
      const own = isOwn(env, request, hit.ip);
      const clue = hit.clue ? clueNoted(env, hit, stay) : null;
      if (clue) ctx.waitUntil(clue);
      console.log("labyrinth", JSON.stringify({ kind: hit.kind, tool: hit.tool, site: hit.site, delayMs: hit.delayMs }));
      const c = who();
      // Without pacing the kind of bot is still worth recording.
      if (!hit.pace || !hit.pace.type) hit.pace = { tag: "", ...hit.pace, type: clientFor(firmTool(hit.tool), c.userAgent, rules, c.sig, c.stack) };
      // The owner testing the trap is not a scanner: trapped, but not counted.
      if (own) return;
      // Who else knows this one, if the owner has that switched on. Not only the
      // dashboard's Worker: a site with one of its own binds the same database.
      if (env.LABYRINTH_DB && !isNodeRole(env)) ctx.waitUntil(import("./arrive.js").then(({ arrived }) => arrived(env, hit.ip, { ua: c.userAgent, org: (request.cf && request.cf.asOrganization) || "" })).catch((err) => console.log("labyrinth", "not looked up on arrival:", String(err && err.message).slice(0, 120))));
      const url = new URL(request.url);
      const made = isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
      // The Live page hears of it now, and again when it is over (beside.js). Never the bot.
      const node = isNodeRole(env), number = node ? freshNumber() : 0;
      if (!head && ctx && typeof ctx.waitUntil === "function" && (node || hasRoom(env))) {
        const told = () => {
          const point = pointOf({ ...hit, made, heldMs: undefined }, request, c), most = Math.max(0, Number(hit.delayMs) || 0);
          return node ? import("./soon.js").then(({ startSoon }) => startSoon(env, number, point, most, stay)) : besideVisit(env, point, most, stay);
        };
        try {
          ctx.waitUntil(told().catch((err) => console.log("labyrinth", "the Live page was not told:", String(err && err.message))));
        } catch {
          // As with a record: never at the cost of the answer.
        }
      }
      // What it sent goes into the vault, whole, each different one once (payloads.js).
      const attack = hit.kind === "exploit";
      const via = hit.lures && hit.lures.via;
      const bait = Boolean(via) || isBait(url.pathname, undefined, url.hostname) || settledBait(rules, url.pathname, url.hostname);
      const before = caughtBefore(hit.ip, bait || attack);
      const payload = env.LABYRINTH_DB && !head ? import("./payloads.js").then(({ keepPayload }) => keepPayload(env, request, { sent, family: ["shell", "import"].includes(hit.kind) ? hit.kind : (hit.sent && hit.sent.family) || "", attack, made, bait, caught: before, all: isOpen(url.hostname), plant: plantedIn(env, request, url, sent, hit) })).catch((err) => (console.log("labyrinth", "payload not kept:", String(err && err.name)), 0)) : 0;
      // Stored once the scanner has left, so the row says how long it stayed.
      ctx.waitUntil(
        Promise.all([stay, payload, clue]).then(([how, id, said]) => {
          // An answer that was not paced says nothing about patience.
          if (known && !head && hit.pace.tag && !hit.pace.tag.startsWith("maze:")) {
            const kept = patienceOf().note(known, { plannedMs: hit.delayMs, meantMs: hit.pace.meant || hit.meantMs, ...how, lead: hit.pace.tag.startsWith("lead:") }, longest);
            if (kept) ctx.waitUntil(kept);
          }
          return recordHit(isNodeRole(env) ? sendingSoon(env, ctx, number) : env, { ...hit, ...(said && { sent: { ...hit.sent, action: said } }), ...how, readMs, made, payload: id }, request, c);
        })
      );
    },
  };
}

// A request nothing answered. Its path may be tomorrow's bait. With `ctx`, what it carried
// goes into the vault, if there is one: what it sent as well, where the site has not read it.
export function labyrinthMiss(request, rawEnv, ctx) {
  const env = settings(rawEnv);
  if (!env) return;
  try {
    const url = new URL(request.url);
    noteMiss(request, env, url, { ctx, taken: ctx ? takeOther(request, url, env) : null });
  } catch {}
}

// What a request carried that no trap caught, into the vault (payloads.js). It gives the number
// of the payload, or 0. The site has its answer by then, and nothing in that says so.
async function keepMissed(request, env, url, ctx, taken, ip, made) {
  try {
    // Which sites are shown in full is only known once the list has been read.
    await learned(env, { ctx });
    const sent = taken ? await readSent(taken, request.method) : null;
    // A server action is what a page of the site itself sends too, for whoever reads it.
    const what = exploitOf(request, url);
    const attack = what !== "" && !(what === SERVER_ACTION && fromOwnPage(request, url.hostname));
    // Whoever sent an attack counts as caught at the traps. Here it does not: other people may
    // have the same address, and nothing says that a page that is missing was a trap for them.
    caughtBefore(ip, attack);
    const { keepPayload } = await import("./payloads.js");
    return await keepPayload(env, request, { sent, attack, made, missed: true, all: isOpen(url.hostname), plant: plantedIn(env, request, url, sent, { ip }) });
  } catch (err) {
    console.log("labyrinth", "payload not kept:", String(err && err.name));
    return 0;
  }
}

// taken: what sent.js has of what was sent, or null. shut: whether the page is there and only
// does not take what was sent. That is no miss, and is written down only with a payload.
function noteMiss(request, env, url, { ctx = null, taken = null, shut = false } = {}) {
  let read = false;
  try {
    if (env.LABYRINTH_OFF) return;
    const ip = request.headers.get("cf-connecting-ip");
    if (isDashboard(env, url) || isOwn(env, request, ip)) return;
    const made = isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
    // As in the trap, a HEAD belongs to the request that follows it.
    const keeps = Boolean(ctx && request.method !== "HEAD" && mayKeep(request, url, env) && (taken || carries(request, url, { attack: exploitOf(request, url), made })));
    // What every browser asks for by itself says nothing, unless something came with it.
    if (!keeps && (shut || neverBait(url.pathname))) return;
    // One network asking for thousands of missing pages adds nothing after
    // the first few hundred, and every row is a write.
    if (!budget.miss(ip)) return;
    const client = clientOf(request);
    const rules = held.rules || emptyRules();
    // A path shaped like a lure's address is written down without its token,
    // and one that carries a note's token in the wrong place is marked.
    turnWorld(Date.now(), false, siteOf(env, url.hostname));
    const lure = luresOf(env).read(url.pathname, { host: homeOf(url.hostname), ip, now: Date.now() });
    const said = shut ? { shut } : lure ? { path: lure.path, near: Boolean(lure.near) } : testsTheTrap(url.pathname, url.hostname) ? { tested: true } : null;
    const write = (payload = 0) => recordMiss(env, request, client, clientFor(null, client.userAgent, rules, client.sig, client.stack), said, made, payload);
    read = keeps;
    if (keeps) ctx.waitUntil(keepMissed(request, env, url, ctx, taken, ip, made).then((payload) => void (shut && !payload ? 0 : write(payload))));
    else write();
  } catch {
    // Bookkeeping must never break the site's own 404.
  } finally {
    if (!read) dropCopy(taken);
  }
}

// A known attack on a page that is there (standing.js). The visitor has the site's answer by
// then, and nothing here is waited for. Gives whether it sees to the copy of what was sent.
function lookAt(request, env, url, ctx, taken) {
  try {
    if (!ctx || env.LABYRINTH_OFF || request.method === "HEAD" || request.method === "OPTIONS" || !mayKeep(request, url, env) || isDashboard(env, url)) return false;
    // A server action by itself is what a page sends that is made that way.
    const what = exploitOf(request, url);
    const attack = what !== "" && what !== SERVER_ACTION;
    const text = taken && taken.copy && taken.length <= MOST_KEPT && isPlainText(request.headers.get("content-type")) ? taken : null;
    if (!attack && !text) return false;
    ctx.waitUntil(keepStanding(request, env, url, ctx, text, attack).catch((err) => console.log("labyrinth", "payload not kept:", String(err && err.name))).finally(() => dropCopy(text)));
    return Boolean(text);
  } catch {
    return false;
  }
}
async function keepStanding(request, env, url, ctx, taken, attack) {
  await learned(env, { ctx });
  const ip = request.headers.get("cf-connecting-ip") || "";
  // Nobody real is on a host that is all made up.
  const made = isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
  const never = made ? [] : held.looked && belongs(held.looked, url.hostname) ? held.looked.get(oneSite(url.hostname.toLowerCase())) : null;
  if (!never || isLeftAlone(never, url.pathname) || isOwn(env, request, ip)) return;
  const sent = taken ? await readSent(taken, request.method) : null;
  if (!attack && !(sent && sent.bytes && isAttack(sent.bytes))) return;
  if (!budget.miss(ip)) return;
  const { keepPayload } = await import("./payloads.js");
  const payload = await keepPayload(env, request, { sent, attack: true, made, missed: true, stands: true, all: isOpen(url.hostname), plant: plantedIn(env, request, url, sent, { ip }) });
  if (!payload) return;
  const c = clientOf(request);
  recordMiss(env, request, c, clientFor(null, c.userAgent, held.rules || emptyRules(), c.sig, c.stack), { there: true }, made, payload);
}

// What the dashboard's own Worker does by itself. Every piece of it is a run of its own,
// three minutes after the one before, because Cloudflare's free plan gives a run 10 ms
// of computing and 50 questions to other servers, and all of it together takes more.
// Those that Claude is paid for stand well apart, so that none overlooks what another
// has just spent. [what the log calls it, what it does], from the start of the hour. The last
// argument says whether the job has the run to itself.
const idle = async (env, now) => (await import("./daily.js")).dayDone(await readDoc(env, KEYS.job), now);
const every3 = (now, at) => new Date(now).getUTCHours() % 3 === at;
// Campaigns that were counted before 0.79.1 are counted again at once.
const recount = async (env) => {
  const doc = await readDoc(env, KEYS.gangs);
  return Boolean(doc && Array.isArray(doc.gangs) && doc.gangs.length && doc.counted !== true);
};
export const JOBS = [
  ["hourly run", async (env, now) => {
    const done = await (await import("./daily.js")).tick(env, { now });
    return `${done.ok ? "ok" : "not done"} - ${done.note}`;
  }],
  ["network lookup", async (env, now) => (await import("./daily.js")).fillNetworks(env, { now })],
  ["coming back", async (env) => (await import("./returning.js")).noteReturning(env)],
  ["known bots", async (env, now) => (await import("./known.js")).noteKnown(env, { now })],
  ["badges", async (env, now) => (await import("./badges.js")).noteBadges(env, { now })],
  ["lists", async (env, now, step) => {
    const said = [];
    for (const [name, work] of [
      ["ipsum", async () => (await import("./ipsum.js")).noteIpsum(env, { now })],
      ["cisa", async () => (await import("./cisa.js")).noteCisa(env, { now })],
    ]) said.push(`${name}: ${await step(name, work).catch((err) => `failed: ${String(err && err.message)}`)}`);
    return said.join("; ");
  }],
  ["the key", async (env, now) => (await import("./setup.js")).noteKey(env, { now })],
  ["payloads", async (env, now) => (await import("./payloads.js")).dropOldPayloads(env, { now })],
  ["allowance", async (env, now) => (await import("./usage.js")).noteUsage(env, { now })],
  ["outside lookups", async (env, now) => (await import("./outside.js")).noteOutside(env, { now })],
  ["dangerous site lists", async (env, now) => (await import("./flags.js")).noteFlags(env, { now })],
  // Every three hours: who works together, and then who of them is wanted most. A page
  // that is still empty is tried every hour.
  ["gangs", async (env, now, step) => {
    if (every3(now, 2) || (await recount(env))) return step("campaigns", async () => (await import("./gangs.js")).noteGangs(env, { now }));
    if (every3(now, 0) || !(await readDoc(env, KEYS.wanted))) return `most wanted: ${await step("most wanted", async () => (await import("./wanted.js")).noteWanted(env, { now }))}`;
    return (await import("./all-accounts.js")).noteCopies(env, now, step, ["campaigns"]);
  }],
  ["what is new", async (env, now, step) => {
    // One that stays empty leaves the other its turn.
    if (every3(now, 1) || (!every3(now, 0) && !(await readDoc(env, KEYS.news)))) return step("new this week", async () => (await import("./news.js")).noteNews(env, { now }));
    if (every3(now, 0) || !(await readDoc(env, KEYS.way))) {
      const said = await step("through the maze", async () => (await import("./way.js")).noteWay(await (await import("./accounts.js")).forMaze(env), { now }));
      // Without a company it stays empty for good.
      if (every3(now, 0) || said !== "no company" || !(env.LABYRINTH_ACCOUNTS || []).some((a) => !a.gone)) return `through the maze: ${said}`;
    }
    return (await import("./all-accounts.js")).noteCopies(env, now, step, ["known bots", "most wanted"]);
  }],
  ["maze", async (env, now, step, alone) => (await import("./maze-day.js")).noteMaze(await (await import("./accounts.js")).forMaze(env), { now, step: alone ? step : null })],
  ["names bots go by", async (env, now) => (await import("./names.js")).noteSaid(env, { now })],
  ["sorted", async (env, now) => (await import("./sort.js")).noteSorts(env, { now })],
  ["new names", async (env, now) => (await import("./names.js")).noteNames(env, { now })],
  // Finished days are kept for good once the day's own steps are done: the sums first,
  // and when those are up to date, the raw copy.
  ["finished days", async (env, now, step) => {
    if (!(await idle(env, now))) return "not now";
    const said = env.LABYRINTH_DB ? await step("history", async () => {
      const { keepOneDay, keepAnother } = await import("./keep.js");
      const own = await keepOneDay(env, { now });
      // Those of another account, once there is nothing to do for this one.
      return own.startsWith("saved") ? own : (await keepAnother(env, { now })) || own;
    }).catch((err) => `failed: ${String(err && err.message)}`) : "";
    if (!env.LABYRINTH_ARCHIVE || said.startsWith("saved")) return said || "nothing to keep it in";
    return `${said ? `${said}; ` : ""}raw copy: ${await step("raw copy", async () => (await import("./archive.js")).archiveOneDay(env, { now }))}`;
  }],
  // The day's own steps look at the same documents, so this comes after them.
  ["new patterns", async (env, now) => ((await idle(env, now)) ? await (await import("./daily.js")).tick(env, { now, check: true }).then(({ ok, note }) => (ok ? note : `not done - ${note}`)) : "not now")],
  ["last checks", async (env, now, step) => {
    const said = [];
    for (const [name, work] of [
      ["unknown attacks", async () => (await import("./unknown.js")).noteUnknown(env, { now })],
      ["unknown paths", async () => (await import("./looked.js")).notePaths(env, { now })],
      ["health", async () => (await import("./health.js")).noteHealth(env, { now })],
      ["store", async () => (await import("./usage.js")).noteStore(env, { now })],
      ["alerts", async () => (await import("./alerts.js")).noteAlerts(env, { now })],
      ...((env.LABYRINTH_ACCOUNTS || []).some((a) => !a.gone) ? [["alerts, other accounts", async () => (await import("./account-alerts.js")).noteAccountAlerts(env, { now })]] : []),
      ["newer version", async () => (await import("./update.js")).checkRelease(env, { now })],
    ]) said.push(`${name}: ${await step(name, work).catch((err) => `failed: ${String(err && err.message)}`)}`);
    return said.join("; ");
  }],
];
export const OFTEN = "*/3 * * * *";
// Another clock, for opening each page once after an update (page-check.js). It takes nothing from the jobs.
export const EVERY_MINUTE = "* * * * *";

export async function labyrinthScheduled(controller, rawEnv, ctx) {
  const plain = settings(rawEnv) || {};
  if (isNodeRole(plain)) return (await import("./node.js")).nodeScheduled(plain, (controller && controller.scheduledTime) || Date.now());
  if (!isDashboardRole(plain) || !plain.LABYRINTH_KV) return;
  const whole = async () => (await import("./accounts.js")).withAccounts(await (await import("./mine.js")).loadMine((await import("./fresh.js")).withFresh(plain)));
  const now = (controller && controller.scheduledTime) || Date.now();
  if (controller && controller.cron === EVERY_MINUTE) return (await import("./page-check.js")).checkPages(plain, now, whole);
  const env = await whole();
  // An installation that still calls once an hour gets all of it in one go.
  const jobs = controller && controller.cron === OFTEN ? JOBS.slice(Math.floor(new Date(now).getUTCMinutes() / 3), Math.floor(new Date(now).getUTCMinutes() / 3) + 1) : JOBS;
  const { watched } = await import("./runs.js");
  const step = (name, work) => watched(env, name, work, now);
  // What each did goes to the log and to the Health section (health.js), so a job that
  // cannot run is not silent.
  for (const [name, work] of jobs) {
    try {
      console.log("labyrinth", `${name}:`, await step(name, () => work(env, now, step, jobs.length === 1)));
    } catch (err) {
      console.log("labyrinth", `${name} failed:`, String(err && err.message));
    }
  }
}

// The one-line way to add Labyrinth to a site's Worker:
//
//     import { withLabyrinth } from "@dubsector/labyrinth";
//     export default withLabyrinth({ fetch(request, env, ctx) { ... } });
//
// It takes an object with a fetch method (other handlers on it are kept) or a
// plain function. The site's own handler always runs first, and Labyrinth
// only ever looks at requests it answered with a 404: a scanner's probe
// becomes a decoy, and anything else gets the site's own 404 back, noted as a
// miss. So nothing the site really serves can be shadowed or slowed. A
// scheduled handler of the site's own keeps running.
//
// The one exception is on the Worker whose role is "dashboard": the
// dashboard's own few pages are answered before the site is asked. Their
// owner gave those addresses to Labyrinth on purpose, and a sign-in or a
// saved form must never be handed on to whatever the site forwards to.
function failed() {
  return new Response("Something went wrong.\n", { status: 500, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

//
// `story` is for a made-up company that has this Worker to itself: its name, the
// people and the servers (readStory() in world.js). It shows only on a host
// that LABYRINTH_COMPANY_HOSTS names, with LABYRINTH_SEED set and Minotaur mode on.
export function withLabyrinth(site, { story = null } = {}) {
  if (typeof site === "function" && site.prototype && typeof site.prototype.fetch === "function") {
    throw new TypeError("withLabyrinth() wraps an object with a fetch method, or a plain function. In a class, call labyrinthFetch and labyrinthMiss from its fetch method instead.");
  }
  const handler = typeof site === "function" ? { fetch: site } : site;
  if (!handler || typeof handler.fetch !== "function") throw new TypeError("withLabyrinth() needs a fetch handler to wrap.");
  return {
    ...handler,
    async fetch(request, rawEnv, ctx) {
      const env = settings(rawEnv) || {};
      if (story) env[STORY] = storyFor(env, story);
      const url = new URL(request.url);
      if (isDashboard(env, url)) {
        const page = await dashboardPage(request, env, ctx);
        if (page) return page;
      }
      const called = await door(request, env, url);
      if (called) return called;
      const visit = await relay(request, env, url, ctx);
      if (visit) return visit;
      // The dashboard's own Worker may be the whole of a site: a made-up company
      // (daedalus.js). No site is asked for then.
      let company = null;
      if (isNodeRole(env) || (isDashboardRole(env) && !onDashboardHost(env, url.hostname))) {
        if (isDoor(url.pathname)) {
          const opened = await answerDoor(request, env, url);
          if (opened) return opened;
        }
        company = await companyAt(env, url.hostname, ctx);
        if (company && company.story) {
          env[STORY] = storyFor(env, company.story);
          env.LABYRINTH_COMPANY_HOSTS = `${company.host},www.${company.host}`;
        }
      }
      // Nor has the trap a turn where the company, or that name of it, is off.
      const part = partOf(url.hostname.toLowerCase());
      if (company && (company.off || !part)) return answerFor(company, request, url, part, mannerFor(env, url.hostname), turnAt(env, url.hostname));
      // The old blog of a company is asked for a post or a writer at the front page ("/?p=9").
      // There the page of the website must not be in its way.
      const at = company && part === "main" && url.pathname === "/" && blogOn(env) && blogAt("/", url.search) !== "" ? new URL("/-", url) : url;
      const site = company ? { fetch: async () => answerFor(company, request, at, part, mannerFor(env, url.hostname), turnAt(env, url.hostname)) } : handler;
      const answer = await inFront(site, request, rawEnv, env, url, ctx);
      return company && answer ? hidden(answer, mannerFor(env, url.hostname).robots) : answer;
    },
    async scheduled(controller, env, ctx) {
      if (typeof handler.scheduled === "function") await handler.scheduled(controller, env, ctx);
      await labyrinthScheduled(controller, env, ctx);
    },
  };
}

// The site first, and the trap where the site has nothing.
async function inFront(site, request, rawEnv, env, url, ctx) {
  // Nearly always null (sent.js): only a request that sends something, to
  // an address on its short list, is copied before the site is asked.
  let taken = null;
  let other = null;
  try {
    taken = takeCopy(request, url, env);
    other = taken ? null : takeOther(request, url, env);
  } catch (err) {
    console.log("labyrinth", "nothing copied:", String(err && err.name));
  }
  let response;
  try {
    response = await site.fetch(request, rawEnv, ctx);
  } finally {
    // Unless the site said that nothing is there, or that this is not taken there, the copy
    // goes unread, but where its owner has known attacks looked for.
    if (!response || (response.status !== 404 && response.status !== 405 && !lookAt(request, env, url, ctx, taken || other))) dropCopy(taken || other);
  }
  if (response && isCheck(url.pathname)) {
    try {
      const answer = await answerCheck(request, env, url, response.status);
      if (answer) {
        dropCopy(taken || other);
        return answer;
      }
    } catch (err) {
      console.log("labyrinth", "check failed:", String(err && err.message));
    }
  }
  if (response && response.status === 405) noteMiss(request, env, url, { ctx, taken: taken || other, shut: true });
  if (!response || response.status !== 404) return response;
  let trapped = null;
  try {
    trapped = await (taken ? trapSent(request, env, url, ctx, taken) : trap(request, env, url, ctx));
  } catch (err) {
    // Whatever goes wrong in here, the site still answers as it would have.
    console.log("labyrinth", "skipped:", String(err && err.message));
  }
  if (!trapped) {
    noteMiss(request, env, url, { ctx, taken: taken || other });
    // Which names there are is only known once the list has been read.
    if (/^(?:mail|api)\./i.test(url.hostname) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) await learned(env, { ctx });
    if (env.LABYRINTH_OFF) return response;
    const mail = mailOf(env, url.hostname);
    if (mail && mail.here) return nothingHere();
    // An API says so in JSON, whatever the pages of the site do.
    const host = url.hostname.toLowerCase();
    if (partOf(host) !== "api" || !isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, host) || offIn(env, "api")) return response;
    const manner = mannerFor(env, host);
    const headers = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" };
    manner.dress(headers, { is: "api", path: url.pathname });
    return new Response(request.method === "HEAD" ? null : manner.layout('{\n "error": "not found"\n}\n'), { status: 404, headers });
  }
  dropCopy(other);
  if (response.body) ctx.waitUntil(response.body.cancel().catch(() => {}));
  return trapped;
}
