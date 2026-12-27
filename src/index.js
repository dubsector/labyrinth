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
//         if (response.status === 404) labyrinthMiss(request, env);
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
import { labyrinth, serve, isBait, markedTool, toolFor } from "./trap.js";
import { pace, voiceFor, normalizePolicy, defaultPolicy, DEFAULTS } from "./pacing.js";
import { normalizeRules, emptyRules, learnedBait, neverBait } from "./rules.js";
import { withDecisions } from "./decide.js";
import { clientFor, firmTool, isCrawler } from "./classify.js";
import { clientOf, recordHit, recordMiss } from "./record.js";
import { KEYS, readDoc, isIgnored, normalizeMine, isDashboardRole, dashboardBase, dashboardPages, onDashboardHost, trimSlash } from "./store.js";
import { createBudget, BUDGET } from "./budget.js";
import { exploitOf } from "./exploits.js";
import { isCheck, answerCheck, isDoor, answerDoor } from "./check.js";
import { takeCopy, dropCopy, sentDecoy } from "./sent.js";
import { isRelay, relayed } from "./relay.js";
import { createLures, tokenless } from "./lures.js";
import { isPart } from "./reading.js";
import { spotTest, isTest } from "./selftest.js";
import { stagesOf, limitsOf, groupsOf } from "./returning.js";
import { pointed } from "./unseen.js";
import { createPatience, isHeldOut, waitFor, capFor, probeFor } from "./patience.js";
import { isSignin, forgetSignins } from "./signin.js";
import { forgetJobs } from "./jobs.js";
import { isInside, forgetInside } from "./inside.js";
import { isLeftover } from "./leftovers.js";
import { isPortal } from "./portal.js";
import { isStore } from "./stores.js";
import { leftAt } from "./old.js";
import { shellAt } from "./command-line.js";
import { mapAt } from "./portal-map.js";
import { askAt } from "./ask.js";
import { moduleAt, openMaze, forgetMaze } from "./maze.js";
import { companyAt, answerFor, hidden, forgetCompanies } from "./daedalus.js";
import { wildSites, apiSites, oneSite, homeOf, partOf, isAdded, PARTS } from "./sites-list.js";
import { worldOf, usableSeed, isCompanyHost, isOffIn } from "./world.js";
import { mayBeExchange, isService, nothingHere, buildFrom } from "./exchange.js";
import { turnWorld } from "./decoys.js";
import { madeUpPath, testsTheTrap } from "./made-up.js";

// Settings saved under the project's first spelling (LABRYNTH_...) still count,
// so a secret set before the name was corrected does not have to be set again.
// The corrected name wins when both exist.
export function settings(env) {
  if (!env) return env;
  const out = {};
  for (const key of Object.keys(env)) out[key] = env[key];
  for (const key of Object.keys(env)) {
    if (!key.startsWith("LABRYNTH_")) continue;
    const now = `LABYRINTH_${key.slice(9)}`;
    if (out[now] === undefined || out[now] === null || out[now] === "") out[now] = env[key];
  }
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
        reading = refresh(env, kv, false).finally(() => (reading = null));
        ctx.waitUntil(reading);
      }
      return held;
    }
  }
  return refresh(env, kv, fresh);
}

async function refresh(env, kv, fresh) {
  const now = Date.now();
  try {
    const options = fresh ? { type: "json" } : { type: "json", cacheTtl: 300 };
    const [rules, policy, decisions, returning, sites, mine] = await Promise.all([KEYS.rules, KEYS.pacing, KEYS.decisions, KEYS.returning, KEYS.sites, KEYS.mine].map((key) => kv.get(key, options)));
    held = { at: now, kv, rules: withDecisions(normalizeRules(rules), decisions), policy: normalizePolicy(policy, bounds(env)), stages: stagesOf(returning), limits: limitsOf(returning), groups: groupsOf(returning), wild: wildSites(sites), api: apiSites(sites), mine: normalizeMine(mine) };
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
    return await dashboard(request, await loadMine(withFresh(env)), ctx);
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
  const visit = await relay(request, env, url, ctx);
  if (visit) return visit;
  // The site has said already that nothing is there. If it read the body to
  // find that out, the address is all there is to go by.
  const taken = takeCopy(request, url, env);
  return taken ? trapSent(request, env, url, ctx, taken) : trap(request, env, url, ctx);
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
// A name the owner has taken back (sites-list.js) is no site's.
const belongs = (sites, hostname) => partOf(hostname.toLowerCase()) !== "" && sites.has(oneSite(hostname.toLowerCase()));
const isWild = (hostname) => belongs(held.wild, hostname);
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
  return Object.fromEntries(["backup", "ci", "old"].map((name) => [name, `${name}.${home}`]).filter(([name, host]) => isAdded(host) && !offIn(env, name)));
}
// Where the made-up company has its mail server (exchange.js), or null: only for one
// that is all made up, and once that name is on the list.
function mailOf(env, hostname) {
  if (!isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, hostname) || !apiOf(env, hostname)) return null;
  const host = `mail.${homeOf(hostname.toLowerCase()).replace(/^www\./, "")}`;
  return partOf(host) === "mail" && !offIn(env, "mail") ? { host, here: hostname.toLowerCase() === host, build: buildFrom(env.LABYRINTH_MAIL_BUILD, Date.now()) } : null;
}
const siteOf = (env, hostname) => worldOf(env.LABYRINTH_SEED, homeOf(hostname.toLowerCase()), { story: env[STORY] || null, hosts: env.LABYRINTH_COMPANY_HOSTS, wild: isWild(hostname) });

// A request handed over by a site that is not on Cloudflare (relay.js): the
// same trap, for the request its visitor made. Null when there is no good
// key, and the address is then one like any other.
async function relay(request, env, url, ctx) {
  if (!isRelay(url.pathname) || !isDashboardRole(env) || !onDashboardHost(env, url.hostname)) return null;
  const visit = await relayed(request, env, url);
  if (!visit) return null;
  const at = new URL(visit.url);
  try {
    // The site has already said that it has nothing there.
    if (isCheck(at.pathname)) {
      const answer = await answerCheck(visit, env, at, 404);
      if (answer) return answer;
    }
    const taken = takeCopy(visit, at, env);
    const trapped = await (taken ? trapSent(visit, env, at, ctx, taken) : trap(visit, env, at, ctx));
    if (trapped) return trapped;
    noteMiss(visit, env, at);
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

// Who asks a module of the maze (maze.js), and what it did there before. Looked up here,
// as nothing is waited for once an answer is made. null for any other address.
async function visitAt(request, env, url, rules) {
  const part = moduleAt(url.pathname, partOf(url.hostname.toLowerCase()));
  const secret = part && apiOf(env, url.hostname);
  if (!secret || !env[STORY] || offIn(env, part) || !isWild(url.hostname) || !isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) return null;
  const c = clientOf(request);
  const ip = request.headers.get("cf-connecting-ip") || "";
  // The owner's own tests are remembered, and nothing is learned from them.
  const bot = isOwn(env, request, ip) ? "" : clientFor(firmTool(toolFor(request, url.pathname)), c.userAgent, rules, c.sig, c.stack);
  return openMaze(env, { part, secret, host: homeOf(url.hostname.toLowerCase()).replace(/^www\./, ""), ip, client: c, bot, look: request.method === "HEAD" });
}

// The trap alone: a decoy for a scanner's probe, null for anything else.
async function trap(request, env, url, ctx) {
  await spotTest(request, env, url.hostname);
  const head = request.method === "HEAD";
  if (request.method === "OPTIONS" && isService(url.pathname) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) request = new Request(request, { method: "GET" });
  if (env.LABYRINTH_OFF || (request.method !== "GET" && !head)) return null;

  // Paths that browsers and crawlers ask for on their own can never be bait,
  // so the common misses (a favicon, robots.txt) cost no lookup at all.
  const builtIn = isBait(url.pathname, undefined, url.hostname);
  // The front page of a name like docs.example.com may be one of ours (parts.js).
  const front = url.pathname === "/" && PARTS.includes(url.hostname.split(".")[0].toLowerCase());
  // So may the sign-in of a company that is all made up (signin.js), what lies
  // behind it (inside.js) and its code repository (repository.js).
  // And what it left readable (leftovers.js), and the parts of its pages (reading.js).
  const door = (isPart(url.pathname) || isSignin(url.pathname) || isPortal(url.pathname) || isInside(url.pathname) || isLeftover(url.pathname) || isStore(url.pathname) || leftAt(url.pathname) || shellAt(url.pathname) || mapAt(url.pathname) || askAt(url.pathname) || url.pathname.startsWith("/git/")) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
  // So may the mail server of a company that is all made up.
  const mail = mayBeExchange(url.pathname) && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname);
  if (!builtIn && !front && !door && !mail && neverBait(url.pathname) && !markedTool(request) && !exploitOf(request, url)) return null;

  const { rules, policy } = await learned(env, { ctx });
  const maze = await visitAt(request, env, url, rules);
  const answer = labyrinth(request, {
    ...hooks(request, env, ctx, rules, policy),
    maze,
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
// it before the site was asked.
async function trapSent(request, env, url, ctx, taken) {
  await spotTest(request, env, url.hostname);
  const { rules, policy, wild } = await learned(env, { ctx });
  if (taken.family.wild && !(wild && isWild(url.hostname))) {
    dropCopy(taken);
    return null;
  }
  const secret = apiOf(env, url.hostname);
  if (taken.family.api && !secret) {
    dropCopy(taken);
    return null;
  }
  // How the answer sounds is learned along with the pacing, and stays as it
  // was where that is switched off.
  let said = { voice: "wordy", tag: "" };
  if (policy && !rules.paused.pacing) {
    const c = clientOf(request);
    said = voiceFor(policy, { type: clientFor(firmTool(toolFor(request, url.pathname)), c.userAgent, rules, c.sig, c.stack), ip: request.headers.get("cf-connecting-ip") || "" });
  }
  const maze = await visitAt(request, env, url, rules);
  const made = await sentDecoy(taken, request, url, { visit: maze, names: namesOf(env, url.hostname), bait: isBait, lures: luresOf(env), voice: said.voice, wild: isWild(url.hostname), site: siteOf(env, url.hostname), secret, home: homeOf(url.hostname), mail: mailOf(env, url.hostname) });
  if (made && maze) ctx.waitUntil(maze.save());
  return made ? serve(request, url, made.decoy, hooks(request, env, ctx, rules, policy, said.tag, made.sent), { via: made.via, planting: made.planting }) : null;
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
    delayMs: bounds(env).baseMs,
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
      : ({ kind, steps, tool, via, slow, long }) => {
          const reader = Boolean(via && via.reader);
          if (!policy && !reader) return null;
          const c = who();
          const type = clientFor(firmTool(tool), c.userAgent, rules, c.sig, c.stack);
          const patience = reader ? undefined : patient();
          // A page that leads on without a number of its own (counted in patience.js).
          if (steps === true) steps = 1;
          const chosen = { ...pace(policy || defaultPolicy(bounds(env)), { type, ip, kind, steps, long, reader, patient: patience }), type };
          // An answer to what was sent goes by how it sounded (voiceFor), not
          // by its pace: nobody expects a job on a server to be quick, so a
          // slow one takes twice as long as the pacing picked.
          if (said !== undefined) chosen.tag = reader || !said ? "" : `${said}:${known ? "a" : "b"}`;
          // Not for one whose limit is known: twice as long is past it.
          return slow && !(known && (known.state.limit || known.state.low)) ? { ...chosen, delayMs: Math.min(chosen.delayMs * 2, longest) } : chosen;
        },
    onHit: (hit, stay) => {
      // The owner's own address stays out of the log as well.
      const own = isOwn(env, request, hit.ip);
      console.log("labyrinth", JSON.stringify({ path: tokenless(hit.path), kind: hit.kind, tool: hit.tool, ip: own ? "(own)" : hit.ip, site: hit.site, delayMs: hit.delayMs }));
      const c = who();
      // Without pacing the kind of bot is still worth recording.
      if (!hit.pace || !hit.pace.type) hit.pace = { tag: "", ...hit.pace, type: clientFor(firmTool(hit.tool), c.userAgent, rules, c.sig, c.stack) };
      // The owner testing the trap is not a scanner: trapped, but not counted.
      if (own) return;
      // Who else knows this one, if the owner has that switched on. Not only the
      // dashboard's Worker: a site with one of its own binds the same database.
      if (env.LABYRINTH_DB) ctx.waitUntil(import("./arrive.js").then(({ arrived }) => arrived(env, hit.ip, { ua: c.userAgent, org: (request.cf && request.cf.asOrganization) || "" })).catch((err) => console.log("labyrinth", "not looked up on arrival:", String(err && err.message).slice(0, 120))));
      // What it sent, whole, each different one once (payloads.js).
      const payload = env.LABYRINTH_DB && !head ? import("./payloads.js").then(({ keepPayload }) => keepPayload(env, request, { sent, family: hit.kind === "shell" ? "shell" : (hit.sent && hit.sent.family) || "", attack: hit.kind === "exploit" })).catch((err) => (console.log("labyrinth", "payload not kept:", String(err && err.message).slice(0, 120)), 0)) : 0;
      // Stored once the scanner has left, so the row says how long it stayed.
      ctx.waitUntil(
        Promise.all([stay, payload]).then(([how, id]) => {
          // An answer that was not paced says nothing about patience.
          if (known && !head && hit.pace.tag && !hit.pace.tag.startsWith("maze:")) {
            const kept = patienceOf().note(known, { plannedMs: hit.delayMs, ...how, lead: hit.pace.tag.startsWith("lead:") }, longest);
            if (kept) ctx.waitUntil(kept);
          }
          return recordHit(env, { ...hit, ...how, readMs, payload: id }, request, c);
        })
      );
    },
  };
}

// A request nothing answered. Its path may be tomorrow's bait.
export function labyrinthMiss(request, rawEnv) {
  const env = settings(rawEnv);
  if (env) noteMiss(request, env);
}

function noteMiss(request, env, known) {
  if (!env.LABYRINTH_MISS_AE || env.LABYRINTH_OFF) return;
  try {
    const url = known || new URL(request.url);
    const ip = request.headers.get("cf-connecting-ip");
    if (neverBait(url.pathname) || isDashboard(env, url) || isOwn(env, request, ip)) return;
    // One network asking for thousands of missing pages adds nothing after
    // the first few hundred, and every row is a write.
    if (!budget.miss(ip)) return;
    const client = clientOf(request);
    const rules = held.rules || emptyRules();
    // A path shaped like a lure's address is written down without its token,
    // and one that carries a note's token in the wrong place is marked.
    turnWorld(Date.now(), false, siteOf(env, url.hostname));
    const lure = luresOf(env).read(url.pathname, { host: homeOf(url.hostname), ip, now: Date.now() });
    recordMiss(env, request, client, clientFor(null, client.userAgent, rules, client.sig, client.stack), lure ? { path: lure.path, near: Boolean(lure.near) } : testsTheTrap(url.pathname, url.hostname) ? { tested: true } : null);
  } catch {
    // Bookkeeping must never break the site's own 404.
  }
}

// Finished days are kept for good in the runs that had nothing to learn, one
// piece of work a run: the day's sums first, and once those are up to date,
// the raw copy.
async function keepForGood(env, now) {
  if (env.LABYRINTH_DB) {
    try {
      const { keepOneDay } = await import("./keep.js");
      const note = await keepOneDay(env, { now });
      console.log("labyrinth", "history:", note);
      if (note.startsWith("saved")) return;
    } catch (err) {
      console.log("labyrinth", "history failed:", String(err && err.message));
    }
  }
  if (env.LABYRINTH_ARCHIVE) {
    try {
      const { archiveOneDay } = await import("./archive.js");
      console.log("labyrinth", "raw copy:", await archiveOneDay(env, { now }));
    } catch (err) {
      console.log("labyrinth", "raw copy failed:", String(err && err.message));
    }
  }
}

export async function labyrinthScheduled(controller, rawEnv, ctx) {
  const plain = settings(rawEnv) || {};
  if (!isDashboardRole(plain) || !plain.LABYRINTH_KV) return;
  const env = await (await import("./mine.js")).loadMine((await import("./fresh.js")).withFresh(plain));
  const { tick, fillNetworks } = await import("./daily.js");
  const now = (controller && controller.scheduledTime) || Date.now();
  // What each run did goes to the log, so a job that cannot run is not silent.
  let idle = false;
  try {
    const done = await tick(env, { now });
    idle = Boolean(done.idle);
    console.log("labyrinth", "hourly run:", done.ok ? "ok" : "not done", "-", done.note);
    if (done.idle) await keepForGood(env, now);
  } catch (err) {
    console.log("labyrinth", "hourly run failed:", String(err && err.message));
  }
  try {
    console.log("labyrinth", "network lookup:", await fillNetworks(env, { now }));
  } catch (err) {
    console.log("labyrinth", "network lookup failed:", String(err && err.message));
  }
  try {
    const { noteReturning } = await import("./returning.js");
    console.log("labyrinth", "coming back:", await noteReturning(env));
  } catch (err) {
    console.log("labyrinth", "coming back failed:", String(err && err.message));
  }
  try {
    const { noteKnown } = await import("./known.js");
    console.log("labyrinth", "known bots:", await noteKnown(env, { now }));
  } catch (err) {
    console.log("labyrinth", "known bots failed:", String(err && err.message));
  }
  try {
    const { noteBadges } = await import("./badges.js");
    console.log("labyrinth", "badges:", await noteBadges(env, { now }));
  } catch (err) {
    console.log("labyrinth", "badges failed:", String(err && err.message));
  }
  try {
    const { noteIpsum } = await import("./ipsum.js");
    console.log("labyrinth", "ipsum:", await noteIpsum(env, { now }));
  } catch (err) {
    console.log("labyrinth", "ipsum failed:", String(err && err.message));
  }
  try {
    const { noteKey } = await import("./setup.js");
    console.log("labyrinth", "the key:", await noteKey(env, { now }));
  } catch (err) {
    console.log("labyrinth", "the key failed:", String(err && err.message));
  }
  try {
    const { dropOldPayloads } = await import("./payloads.js");
    console.log("labyrinth", "payloads:", await dropOldPayloads(env, { now }));
  } catch (err) {
    console.log("labyrinth", "payloads failed:", String(err && err.message));
  }
  try {
    const { noteUsage } = await import("./usage.js");
    console.log("labyrinth", "allowance:", await noteUsage(env, { now }));
  } catch (err) {
    console.log("labyrinth", "allowance failed:", String(err && err.message));
  }
  try {
    const { noteOutside } = await import("./outside.js");
    console.log("labyrinth", "outside lookups:", await noteOutside(env, { now }));
  } catch (err) {
    console.log("labyrinth", "outside lookups failed:", String(err && err.message));
  }
  try {
    const { noteFlags } = await import("./flags.js");
    console.log("labyrinth", "dangerous site lists:", await noteFlags(env, { now }));
  } catch (err) {
    console.log("labyrinth", "dangerous site lists failed:", String(err && err.message));
  }
  if (new Date(now).getUTCHours() % 3 === 2) {
    try {
      const { noteGangs } = await import("./gangs.js");
      console.log("labyrinth", "gangs:", await noteGangs(env, { now }));
    } catch (err) {
      console.log("labyrinth", "gangs failed:", String(err && err.message));
    }
  }
  if (new Date(now).getUTCHours() % 3 === 1 || !(await readDoc(env, KEYS.news))) {
    try {
      const { noteNews } = await import("./news.js");
      console.log("labyrinth", "new this week:", await noteNews(env, { now }));
    } catch (err) {
      console.log("labyrinth", "new this week failed:", String(err && err.message));
    }
  }
  try {
    const { noteMaze } = await import("./maze-day.js");
    console.log("labyrinth", "maze:", await noteMaze(env, { now }));
  } catch (err) {
    console.log("labyrinth", "maze failed:", String(err && err.message));
  }
  try {
    const { noteAlerts } = await import("./alerts.js");
    console.log("labyrinth", "alerts:", await noteAlerts(env, { now }));
  } catch (err) {
    console.log("labyrinth", "alerts failed:", String(err && err.message));
  }
  try {
    const { checkRelease } = await import("./update.js");
    console.log("labyrinth", "newer version:", await checkRelease(env, { now }));
  } catch (err) {
    console.log("labyrinth", "version check failed:", String(err && err.message));
  }
  try {
    const { noteSaid } = await import("./names.js");
    console.log("labyrinth", "names bots go by:", await noteSaid(env, { now }));
  } catch (err) {
    console.log("labyrinth", "names bots go by failed:", String(err && err.message));
  }
  try {
    const { noteSorts } = await import("./sort.js");
    console.log("labyrinth", "sorted:", await noteSorts(env, { now }));
  } catch (err) {
    console.log("labyrinth", "sorting failed:", String(err && err.message));
  }
  try {
    const { noteNames } = await import("./names.js");
    console.log("labyrinth", "new names:", await noteNames(env, { now }));
  } catch (err) {
    console.log("labyrinth", "new names failed:", String(err && err.message));
  }
  try {
    const { noteUnknown } = await import("./unknown.js");
    console.log("labyrinth", "unknown attacks:", await noteUnknown(env, { now }));
  } catch (err) {
    console.log("labyrinth", "unknown attacks failed:", String(err && err.message));
  }
  // Last, so that a run out of time costs nothing else, and only once the
  // day's own steps are done: those look at the same documents.
  if (idle) {
    try {
      console.log("labyrinth", "new patterns:", (await tick(env, { now, check: true })).note);
    } catch (err) {
      console.log("labyrinth", "new patterns failed:", String(err && err.message));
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
      if (story) env[STORY] = story;
      const url = new URL(request.url);
      if (isDashboard(env, url)) {
        const page = await dashboardPage(request, env, ctx);
        if (page) return page;
      }
      const visit = await relay(request, env, url, ctx);
      if (visit) return visit;
      // The dashboard's own Worker may be the whole of a site: a made-up company
      // (daedalus.js). No site is asked for then.
      let company = null;
      if (isDashboardRole(env) && !onDashboardHost(env, url.hostname)) {
        if (isDoor(url.pathname)) {
          const opened = await answerDoor(request, env, url);
          if (opened) return opened;
        }
        company = await companyAt(env, url.hostname, ctx);
        if (company && company.story) {
          env[STORY] = company.story;
          env.LABYRINTH_COMPANY_HOSTS = `${company.host},www.${company.host}`;
        }
      }
      // Nor has the trap a turn where the company, or that name of it, is off.
      const part = partOf(url.hostname.toLowerCase());
      if (company && (company.off || !part)) return answerFor(company, request, url, part);
      const site = company ? { fetch: async () => answerFor(company, request, url, part) } : handler;
      const answer = await inFront(site, request, rawEnv, env, url, ctx);
      return company && answer ? hidden(answer) : answer;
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
  const taken = takeCopy(request, url, env);
  let response;
  try {
    response = await site.fetch(request, rawEnv, ctx);
  } finally {
    // Unless the site said that nothing is there, the copy goes unread.
    if (!response || response.status !== 404) dropCopy(taken);
  }
  if (response && isCheck(url.pathname)) {
    try {
      const answer = await answerCheck(request, env, url, response.status);
      if (answer) return answer;
    } catch (err) {
      console.log("labyrinth", "check failed:", String(err && err.message));
    }
  }
  if (!response || response.status !== 404) return response;
  let trapped = null;
  try {
    trapped = await (taken ? trapSent(request, env, url, ctx, taken) : trap(request, env, url, ctx));
  } catch (err) {
    // Whatever goes wrong in here, the site still answers as it would have.
    console.log("labyrinth", "skipped:", String(err && err.message));
  }
  if (!trapped) {
    labyrinthMiss(request, rawEnv);
    // Which names there are is only known once the list has been read.
    if (url.hostname.toLowerCase().startsWith("mail.") && isCompanyHost(env.LABYRINTH_COMPANY_HOSTS, url.hostname)) await learned(env, { ctx });
    const mail = mailOf(env, url.hostname);
    return mail && mail.here && !env.LABYRINTH_OFF ? nothingHere() : response;
  }
  if (response.body) ctx.waitUntil(response.body.cancel().catch(() => {}));
  return trapped;
}
