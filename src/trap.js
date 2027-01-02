// Labyrinth - a drop-in trap for the scanners that probe every site on the
// internet for files that only exist on a misconfigured one: /.env,
// /.git/config, /wp-login.php, dropped .sql dumps, backup.zip. On a site where
// none of those exist, the honest answer is a 404, which just tells the
// scanner to move on to the next host. Labyrinth answers slowly and with
// decoys instead, so the scanner wastes its time here and carries away nothing
// but junk.
//
// It is dependency-free and built only on standard web APIs (Request,
// Response, ReadableStream, TextEncoder, setTimeout), so it runs on Cloudflare
// Workers, Deno, Bun, or anywhere else with fetch. It is two files: this one
// and decoys.js beside it, which holds what the decoys say. Bolt it onto a
// site in one line, after your real routes and before your own 404:
//
//     import { labyrinth } from "./labyrinth/trap.js";
//     // ... inside your fetch handler:
//     const trap = labyrinth(request, { onHit });
//     if (trap) return trap;
//     return env.ASSETS.fetch(request);   // your normal response
//
// labyrinth(request, options?) returns a Response when the request is a GET or
// a HEAD for a path only a scanner would ask for, and null for everything
// else - so real visitors and search crawlers pass straight through,
// untouched. A GET gets the decoy, slowly. A HEAD gets the decoy's headers at
// once and nothing else: many scanners ask that way first and only come back
// with a GET for what answered 200.
//
// It is a trap, not a weapon: every response is small and inert. Nothing it
// sends back can harm the machine on the other end. It is also cheap to run -
// the slow trickle is wall-clock time, not CPU, and the fake directory tree is
// linear (one child per level) and dead-ends, so one scanner walking the whole
// thing is a few dozen requests, not thousands.
//
// Options (all optional):
//   manner    what mannerOf() in manner.js returns for the host: how this one
//             installation varies its waits and its headers. Left out, every
//             answer takes exactly its delay and all have the same headers.
//   delayMs   how long to trickle each decoy over, in ms (default 7000)
//   pace      function that picks the delay for this one request instead. It
//             gets { kind: "door" | "lead" | "file", steps, tool, path, via } - a door
//             is a fake folder listing, steps is how many doors of the maze
//             the request has already come through, via is the lure it came
//             through or null - and returns { delayMs } plus anything else it
//             wants handed back in the hit record as hit.pace. If it throws
//             or returns nothing usable, delayMs is used.
//   maxDepth  how deep the fake directory tree goes before it dead-ends (12)
//   patterns  array of extra RegExp (tested against the lowercased path) to
//             treat as bait, on top of the built-in list
//   isBait    function (pathname) => boolean, for bait that is not a pattern
//             (a list kept somewhere, say); also on top of the built-in list
//   allow     function asked once for each request that is about to get an
//             answer, with { method, path, kind }. If it returns false the
//             request falls through (null) as if it were not bait, and
//             nothing is reported. This is where a limit kept outside the
//             trap, such as a budget for each network, has its say. If it
//             throws, the answer goes out.
//   disabled  true to turn Labyrinth off and let every request fall through
//   site      what worldOf() in world.js returns for the host: the people,
//             dates and numbers its decoys have. Left out, the plain ones.
//   lures     what createLures() in lures.js returns: lines planted in the
//             decoys that say where more decoys are, and the addresses those
//             lines lead to. This file does not load lures.js; without the
//             option the trap answers exactly as it does without lures.
//   trials    what trialsOf() in maze.js returns: which of the choices in
//             places.js this visitor gets. Left out, everything is as it was.
//   onHit     function called once per trapped GET with a plain record:
//             { path, kind, tool, ip, userAgent, at, site, steps, delayMs,
//             pace, unknown, lures } - wire it to your logs, analytics, or a metrics
//             store. lures is { shown, note, via }: the ids of the lures
//             this decoy showed, the tripwire token among them, and the lure
//             the request itself came through, or null.
//             unknown is true for a name made of ordinary words that is on
//             no list: one a scanner may have made up to test the site.
//             Errors thrown here are swallowed. delayMs is how long the decoy
//             was planned to take: the delay asked for, except for a small
//             file under .git, which is never sent with long pauses and so
//             can end sooner.
//             Its second argument is a promise for how long the scanner stayed:
//             { heldMs, completed }, settled when the decoy has been sent in
//             full or the scanner hangs up. It never rejects. On a platform
//             that stops work once the response ends (Cloudflare Workers),
//             hand it to waitUntil. Noticing a hang-up early relies on
//             request.signal, which on Workers needs a compatibility date of
//             2026-11-17 or the enable_request_signal flag.
import { exploitOf, exploitDecoy } from "./exploits.js";
import { graphqlAsked, graphqlReply, GRAPHQL_PATHS } from "./graphql.js";
import { besideOf, presented } from "./sent.js";
import { bigPart } from "./download.js";
import { HTML, turnWorld, shutFolder, fileDecoy, gitDecoy, wordpressDecoy, serverDecoy, isServerPath, isAssistantFile, listing } from "./decoys.js";
import { apiDecoy, isSettings } from "./api.js";
import { trailDecoy } from "./trail.js";
import { isSignin, signinDecoy, isEnvCopy, envLines } from "./signin.js";
import { isInside, insideDecoy } from "./inside.js";
import { customerLogin, inPortal, isPortal, portalDecoy } from "./portal.js";
import { isStore, storeDecoy } from "./stores.js";
import { oldDecoy, sentToOld } from "./old.js";
import { onwardDecoy, sentFrom, withFrom } from "./onward.js";
import { viteDecoy } from "./vite.js";
import { mapDecoy, readInMap } from "./portal-map.js";
import { askDecoy } from "./ask.js";
import { moreDecoy, settingsDecoy } from "./more-names.js";
import { shellDecoy } from "./command-line.js";
import { isFolder, isLeftover, isNamed, isOn, leftoverDecoy } from "./leftovers.js";
import { isRepository, repositoryDecoy } from "./repository.js";
import { featureOf, isOff, nameIsOff } from "./features.js";
import { placeNumber, tagOf } from "./planted.js";
import { PARTS, valueOf } from "./places.js";
import { codeOf } from "./trials.js";
import { isPart, noteDecoy, partDecoy, withTests } from "./reading.js";
import { waitOf } from "./waits.js";
import { has, world } from "./world.js";
import { frontPage, linked, LOOSE } from "./parts.js";
import { NOT_ON_MAIL, mayBeExchange, exchangeDecoy, VERSION_FILE } from "./exchange.js";
import { companyDecoy, isCompany } from "./company.js";
import { baitName, madeUpPath } from "./made-up.js";
import { isPh4 } from "./signs.js";
import { ownNames } from "./record.js";

export const DEFAULTS = { delayMs: 7000, maxDepth: 12 };

// A path longer than this is never bait, and neither is one more than a few
// folders deeper than the maze goes. Whole folders are bait (/admin/, /vendor/
// and the like), so anything can be made up under them; these two limits keep
// what is made up from being answered at any length or depth. How many decoys
// one client may draw is for whoever calls the trap to say, through `allow`.
const MAX_PATH = 512;
const SPARE_DEPTH = 4;

// Known scanner fingerprints. A matching request is already caught by the bait
// list (its marker paths are in made-up.js); the fingerprint only *labels* the hit,
// so onHit can tell you which tool it was and a dashboard can break activity
// down by tool. A fingerprint never traps a non-bait path on its own - a
// renamed scanner just shows up as a generic probe, which is the point, since
// user-agent strings are the first thing an operator changes.
const FINGERPRINTS = [
  {
    tool: "artex",
    ua: /artex|norma\/0\.4/i, //        artex-agent, artex-judge-*, ArtexFleet-Recon/1.0, ...
    paths: [/\/\.artex_id$/],
  },
  {
    // OpenHack stamps every pentest request with this header, by design, so a
    // target's owner can recognise the traffic. We take it at its word: a
    // request carrying the header is trapped on any path (marker: true), the
    // strongest and least-spoofable signal we have. The addresses its first look
    // makes up prove it too (signs.js), but only label a request.
    tool: "openhack",
    header: "x-openhack-engagement",
    paths: [{ test: isPh4 }],
    marker: true,
  },
  // Its first look also has a user agent of its own, in words others could use.
  { tool: "openhack-like", ua: /security-assessment/i },
];

// Which known tool, if any, does this request look like? By a self-identifying
// header, a user-agent, or a tool-specific marker path. Returns the name or null.
export function toolFor(request, pathname) {
  const ua = (request.headers.get("user-agent") || "").toLowerCase();
  const p = pathname.toLowerCase();
  for (const f of FINGERPRINTS) {
    if (
      (f.header && request.headers.get(f.header)) ||
      (f.ua && f.ua.test(ua)) ||
      (f.paths && f.paths.some((re) => re.test(p)))
    )
      return f.tool;
  }
  return likeNuclei(request.headers, request.cf, ua) ? "nuclei-like" : null;
}
// What Nuclei sends unless a template or its user says otherwise, whatever
// browser it says it is: these three headers and no more, with these values. No
// browser does. The encoding is what the client asked for, before Cloudflare.
const ITS_OWN = new Set(["accept", "accept-language", "user-agent"]);
function likeNuclei(headers, cf, ua) {
  if (!ua || ua.includes("nuclei") || headers.get("accept") !== "*/*" || headers.get("accept-language") !== "en") return false;
  const encoding = cf && cf.clientAcceptEncoding;
  if (encoding && encoding !== "gzip") return false;
  return ownNames(headers).every((name) => ITS_OWN.has(name));
}

// A request carrying a tool's own self-identifying header is trapped whatever
// the path, not just on the bait list - the request has announced itself as a
// scanner. Returns the tool name or null.
export function markedTool(request) {
  for (const f of FINGERPRINTS) {
    if (f.marker && f.header && request.headers.get(f.header)) return f.tool;
  }
  return null;
}

// Which names those are is in made-up.js, along with the names that nobody has:
// whatever a path is, one of those in it and it is not bait. An honest typo for
// a real page should still get an ordinary 404 as well, not the Labyrinth.
// "known" or "word" as baitName() there has it, or "" for a path left alone.
export function baitAs(pathname, extra, host = "") {
  if (pathname.length > MAX_PATH) return "";
  const p = pathname.toLowerCase();
  if (madeUpPath(p, host)) return "";
  // What AI tools leave behind, and the servers they and their users look
  // for. The lists are in decoys.js, next to what each of them gets.
  if (isAssistantFile(p) || isServerPath(p)) return "known";
  const as = baitName(p, host);
  if (as) return as;
  if (extra) for (const re of extra) if (re.test(p)) return "known";
  return "";
}
export const isBait = (pathname, extra, host) => baitAs(pathname, extra, host) !== "";

// Known file names that carry no extension but that a scanner still expects to
// be a file, not a folder: git plumbing, cloud-credential files, SSH keys, and
// the notes people leave lying about.
const KNOWN_FILES = /(^|\/)(\.git-credentials|\.svn\/(?:entries|format)|\.hg\/(?:hgrc|requires)|config|credentials|head|id_rsa|id_dsa|id_ecdsa|id_ed25519|authorized_keys|known_hosts|readme|handover|notes|todo|changelog)$/;
// A dotenv, whatever follows its name: .env.production and .env.development
// are among the files scanners ask for most.
const DOTENV = /(^|\/)\.env(\.[a-z0-9_-]{0,20})?$/;
// Hidden folders that are bait by name. Each would pass for a file that is all
// extension, so they are told apart here.
const KNOWN_FOLDERS = /(^|\/)\.(git|aws|ssh|docker|svn|hg|vscode|idea)$/;

// Does this path name a file (serve a decoy document) or a place to list
// (serve a directory index)? A dotenv, anything with an extension of up to
// twelve characters, or one of the extensionless names above counts as a file;
// everything else is indexed as a directory.
function looksLikeFile(pathname) {
  const lower = pathname.toLowerCase();
  if (DOTENV.test(lower)) return true;
  if (KNOWN_FOLDERS.test(lower)) return false;
  return /\.[a-z0-9]{1,12}$/.test(lower) || KNOWN_FILES.test(lower);
}

// The folders of the maze, in the order a walk through it meets them: the
// folder offered at a given depth is always the same one.
const MAZE_DIRS = ["app", "config", "backup", "storage", "private", "secrets", "db", "old", "data", "admin", "logs", "tmp"];

// How many doors of the maze this path has already come through: the run of
// folders at its end that are the ones the maze itself would have offered
// there. Read from the path alone, so nothing has to be remembered about a
// scanner between its requests. A leaf file counts as its folder.
export function mazeSteps(pathname) {
  return stepsIn(pathname.split("/").filter(Boolean), looksLikeFile(pathname));
}
function stepsIn(segments, file) {
  let end = segments.length;
  if (end && file) end--;
  let steps = 0;
  for (let i = end - 1; i >= 0 && segments[i] === MAZE_DIRS[i % MAZE_DIRS.length]; i--) steps++;
  return steps;
}

// ---- sending a decoy slowly -----------------------------------------------

// The first bytes leave quickly, some time in this range, as they would from
// a server that is only slow. A scanner that sees nothing for seconds has
// learned nothing yet and loses nothing by leaving.
const FIRST_MS = [300, 500];
// How far a pause may be from the average one, either way.
const VARY = 0.3;
// A scanner whose timeout restarts whenever bytes arrive stays for as long as
// they keep coming, so a long delay needs more pieces, not longer pauses: a
// decoy is cut into enough of them that the longest pause is about this, at
// least PIECES[0] of them and, so that a long delay does not become a stream
// of single bytes, at most PIECES[1].
const GAP_MS = 2000;
const PIECES = [16, 128];
// Under .git no pause is planned longer than this, however many pieces that
// takes. The tools that copy a repository give up on a file when three seconds
// pass with nothing read, and they ask for many small files, so there every
// pause is kept well short of that: 1.4 s as planned, which leaves a late
// timer room under 1.5 s.
export const GIT_GAP_MS = 1400;

// `count` pauses that add up to `total`, each within VARY of the average.
// They are made in pairs, one as far above the average as the other is below
// it, so the sum is exact without any scaling afterwards, and then shuffled so
// that the two of a pair do not follow each other.
function pauses(count, total, random) {
  const out = new Array(count);
  for (let i = 0; i + 1 < count; i += 2) {
    const off = VARY * (2 * random() - 1);
    out[i] = 1 + off;
    out[i + 1] = 1 - off;
  }
  if (count % 2) out[count - 1] = 1;
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const kept = out[i];
    out[i] = out[j];
    out[j] = kept;
  }
  const average = total / count;
  for (let i = 0; i < count; i++) out[i] *= average;
  return out;
}

// Where to cut the body into `count` pieces: the offset each piece ends at.
// Pieces end where lines end for as long as there are lines to go round, the
// way a program writing a file out line by line would send it. When more
// pieces are wanted than there are lines, the longest piece is cut again,
// somewhere near its middle, until there are enough.
function cuts(bytes, count, random) {
  const length = bytes.length;
  const lines = [];
  for (let i = 0; i < length - 1; i++) if (bytes[i] === 10) lines.push(i + 1);
  let ends;
  if (lines.length >= count - 1) {
    ends = new Array(count - 1);
    for (let k = 1; k < count; k++) ends[k - 1] = lines[Math.floor((k * lines.length) / count)];
  } else {
    ends = lines;
    while (ends.length < count - 1) {
      let at = 0;
      let longest = 0;
      for (let i = 0, from = 0; i <= ends.length; i++) {
        const to = i < ends.length ? ends[i] : length;
        if (to - from > longest) {
          longest = to - from;
          at = i;
        }
        from = to;
      }
      const from = at ? ends[at - 1] : 0;
      const part = Math.round(longest * (0.35 + 0.3 * random()));
      ends.splice(at, 0, from + Math.max(1, Math.min(longest - 1, part)));
    }
  }
  ends.push(length);
  return ends;
}

// The plan for sending one decoy: { ends, waits, totalMs }. Piece i is the
// bytes up to ends[i] and goes out waits[i] ms after the one before it; the
// response ends with the last piece, totalMs after it began.
//
// The pauses are uneven on purpose. Equal pieces at equal intervals are a
// signature, and a client that times its reads would know this trap by it.
//
// With maxGapMs set, no pause is longer than that, whatever the delay: more
// and smaller pieces are sent instead, down to single bytes. When even single
// bytes cannot fill the delay, the decoy finishes early and totalMs says so.
//
// `lead` is how many bytes at the start have to go out together in the first
// piece: the lines a lure planted. A client that gives the whole answer ten
// seconds has them long before it gives up, and the rest still trickles. At
// least one byte is always held back for the end, so the answer stays open.
export function schedule(bytes, delayMs, maxGapMs = 0, random = Math.random, lead = 0) {
  const first = Math.min(FIRST_MS[0] + random() * (FIRST_MS[1] - FIRST_MS[0]), delayMs / 2);
  let rest = delayMs - first;
  // The longest pause is VARY above the average one, so it is the average
  // that decides how many pieces there have to be.
  let want = Math.max(PIECES[0], Math.min(PIECES[1], Math.ceil((rest * (1 + VARY)) / GAP_MS) + 1));
  const average = maxGapMs / (1 + VARY);
  if (maxGapMs) want = Math.max(want, Math.ceil(rest / average) + 1);
  const head = Math.max(0, Math.min(Math.floor(lead) || 0, bytes.length - 1));
  const count = Math.max(1, Math.min(want, head ? 1 + bytes.length - head : bytes.length));
  if (count === 1) rest = 0;
  else if (maxGapMs && rest > (count - 1) * average) rest = (count - 1) * average;
  const gaps = pauses(count - 1, rest, random);
  // Timers count whole milliseconds. Rounding the times, not the pauses,
  // keeps the total exact.
  const waits = new Array(count);
  let at = first;
  let due = Math.round(at);
  waits[0] = due;
  for (let i = 1; i < count; i++) {
    at += gaps[i - 1];
    const next = Math.round(at);
    waits[i] = next - due;
    due = next;
  }
  if (!head) return { ends: cuts(bytes, count, random), waits, totalMs: due };
  // The first piece is the planted lines, and what follows them is cut up as
  // a body of its own.
  const ends = [head];
  for (const end of cuts(bytes.subarray(head), count - 1, random)) ends.push(head + end);
  return { ends, waits, totalMs: due };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Send the body as the plan says. Each sleep is wall-clock only, so a
// held-open connection costs no CPU budget. If the client gives up and
// disconnects, the next enqueue throws and the stream just ends.
// `breaks` ends the body with a failure, short of what was promised.
function trickle(bytes, plan, stay, breaks = false) {
  let i = 0;
  let from = 0;
  return new ReadableStream({
    async pull(controller) {
      if (plan.waits[i] > 0) await sleep(plan.waits[i]);
      stay.waited += plan.waits[i];
      try {
        const to = plan.ends[i++];
        if (to > from) controller.enqueue(bytes.slice(from, to));
        from = to;
        if (i < plan.ends.length) return;
        stay.end(true);
        if (breaks) controller.error(new Error("cut off"));
        else controller.close();
      } catch {
        stay.end(false);
        try {
          controller.close();
        } catch {
          // Already closed by whoever hung up.
        }
      }
    },
    cancel() {
      stay.end(false);
    },
  });
}

const FLOWS = /event-stream|ndjson/;
const markOf = (text) => text.trim().replace(/^W\//, "");
function hasIt(request, headers) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const named = request.headers.get("if-none-match");
  if (named) return Boolean(headers.etag) && named.length <= 2000 && named.split(",").some((one) => one.trim() === "*" || markOf(one) === markOf(headers.etag));
  const since = Date.parse(request.headers.get("if-modified-since") || "");
  return since > 0 && Date.parse(headers["last-modified"] || "") <= since;
}

async function comesLate(response, ms, stay) {
  for (let left = ms; left > 0; left -= GAP_MS) {
    const part = Math.min(left, GAP_MS);
    await sleep(part);
    stay.waited += part;
  }
  stay.end(true);
  return response;
}

// Times one scanner's stay, from the request arriving to the decoy finishing or
// the scanner hanging up, whichever comes first.
function timeStay(signal, totalMs) {
  const start = Date.now();
  const stay = { waited: 0 };
  stay.done = new Promise((resolve) => {
    // If a hang-up is never reported, settle anyway on the pauses that are known
    // to have run, so the hit is still counted and its time is not overstated.
    const backstop = setTimeout(() => resolve({ heldMs: stay.waited, completed: false }), totalMs + 5000);
    stay.end = (completed) => {
      clearTimeout(backstop);
      // Some runtimes freeze the clock between I/O events; the pauses that have
      // run are a floor under whatever it reads.
      resolve({ heldMs: Math.max(Date.now() - start, stay.waited), completed });
    };
  });
  if (signal) {
    if (signal.aborted) stay.end(false);
    else signal.addEventListener("abort", () => stay.end(false), { once: true });
  }
  return stay;
}

// ---- the trap ---------------------------------------------------------------

// A folder called .git, or ending in it as a bare repository's does.
const GIT = /\.git(?:\/|$)/;
const ENCODER = new TextEncoder();
const QUICK_MS = 1200;
// The longest an answer that comes in one piece (`late`) is waited for: with
// nothing sent at all, a connection is not kept much longer.
const LATE_MS = 60000;

// What to answer a bait path with: { kind, type, body } and a status when it
// is not 200, or null when there is nothing a real server would have there.
// `offered` says whether the trap would answer for a path too. `planting` is
// the lures and what they need to know about the request, or null; a decoy
// that was planted in also has `lure` (what was planted) and `first` (how
// many of its bytes that is).
function decoyFor(request, pathname, lower, depth, file, maxDepth, offered, planting, via, steps) {
  if (!via) {
    const git = GIT.exec(lower);
    if (git) return gitDecoy(lower.slice(git.index + git[0].length));
    const fixed = wordpressDecoy(lower) || serverDecoy(lower);
    if (fixed) return fixed;
  }
  if (file) return fileDecoy(lower, planting && dresser(planting, via));

  // A folder: an index with one more folder inside it, until the maze ends.
  // Nothing is listed that would not be answered, so nothing in a listing
  // leads to the site's own 404.
  const base = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const room = depth < maxDepth + SPARE_DEPTH;
  const fits = (name, always) => room && base.length + name.length <= MAX_PATH && (always || offered(base + name));
  const next = depth < maxDepth ? MAZE_DIRS[depth % MAZE_DIRS.length] : null;
  const options = {
    next: next && fits(`${next}/`, false) ? next : null,
    client: request.headers.get("cf-connecting-ip") || "",
    level: depth,
    offered: fits,
  };
  if (!planting) return { kind: "index", type: HTML, body: listing(pathname, options) };

  // With lures, a file's length and its date depend on who asks, so each
  // file listed is made here to be measured. A decoy is a few hundred bytes
  // of text.
  options.stat = (name) => {
    const child = fileAt(base + name, planting);
    return child ? { size: child.body.length, when: child.when } : { size: 0 };
  };
  // A folder a lure led to lists its own few files, and no folder: only the
  // maze goes deeper.
  if (via && via.list) {
    options.next = null;
    options.only = via.list.filter((name) => fits(name, true));
  }
  const lure = planting.lures.dress({ ...planting.who, kind: "index", via, steps, path: lower });
  if (!lure) return { kind: "index", type: HTML, body: listing(pathname, options) };
  if (lure.shut) {
    const page = shutFolder(lure.shut);
    return { kind: "index", type: HTML, status: 403, body: page, first: page.indexOf(lure.shut) + lure.shut.length, lure };
  }
  // Only what fits is shown, and only what is shown is reported as shown.
  const rows = (lure.rows || []).filter((row) => fits(row.name, row.always));
  const dropped = (lure.rows || []).filter((row) => !rows.includes(row)).map((row) => row.id);
  options.more = rows.map((row) => row.name);
  options.above = lure.above || "";
  const body = listing(pathname, options);
  // Sent first: everything down to the last thing planted, which is the text
  // above the index or, further down, the row of a lead.
  let first = lure.above ? body.indexOf(lure.above) + lure.above.length : 0;
  for (const lead of lure.leads) {
    const at = body.indexOf(`">${lead.path}</a>`);
    if (at >= 0) first = Math.max(first, body.indexOf("\r\n", at) + 2);
  }
  return { kind: "index", type: HTML, body, first, lure: { ...lure, shown: lure.shown.filter((id) => !dropped.includes(id)) } };
}

// What dress() needs to hear about a file, given the kind decoys.js found it
// to be and the name it read.
const dresser = (planting, via, place) => (kind, name) => planting.lures.dress({ ...planting.who, kind, name, via, place });

// The number of the network that asks, as a planted key carries it (planted.js).
const networkTag = (request, planting, secret) => {
  const ip = request.headers.get("cf-connecting-ip") || "";
  return (planting && planting.lures.tagOf && planting.lures.tagOf(ip)) || (secret ? tagOf(secret, ip) : 0);
};
// What a decoy hands out and what was used to get it, or null for most of them.
function keysOf(request, decoy, via, planting, secret) {
  const place = placeNumber(decoy.plants || (decoy.lure && decoy.lure.place) || "");
  const used = decoy.used || (via && via.shape === "password" ? { place: via.place, tag: via.tag } : null);
  return place || used ? { place, tag: networkTag(request, planting, secret), used } : null;
}

// The file a listing is about to show, as it would be served to this client.
function fileAt(path, planting) {
  const via = planting.lures.read(path, planting.who);
  if (via && via.miss) return null;
  return fileDecoy(path.toLowerCase(), dresser(planting, via));
}

// ---- what the maze tries (places.js) ----------------------------------------

// What this visitor gets at a place, and the first choice where nothing is tried.
const triedAt = ({ trials }, part, id) => valueOf(part, id, ((trials && trials(part)) || { choice: {} }).choice[id]);
// The line that Claude wrote for a place of a name, or "". Whoever shows it escapes it.
const lineAt = ({ trials }, part, id) => ((trials && trials(part)) || { texts: {} }).texts[id] || "";
// What an answer has of it: { part, shows, given }, or null. `given` is what choose() in
// trials.js gave, `shows` the places that can be seen in this answer. A decoy says both in
// `trial`. For a module with a single way it is in the tag, and it shows where there is a wait.
// A wait that this installation cuts short (LABYRINTH_MAX_DELAY_MS) shows no difference, so it is left out.
const isTooSlow = (part, id, maxMs) => id === "wait" && maxMs > 0 && PARTS[part].places.some((place) => place.id === id && place.choices.some(({ value }) => value > maxMs));
function trialIn(decoy, trials, maxMs = 0) {
  const { part, shows } = decoy.trial || { part: (/^maze:([a-z]+):/.exec(decoy.tag || "") || [])[1], shows: decoy.holdMs ? ["way"] : [] };
  const given = part && trials ? trials(part) : null;
  // A part with nothing but a line is no part of the experiments before that is in the plan.
  if (given && PARTS[part].places.every(({ id, slot }) => slot && !given.on[id])) return null;
  return given && { part, shows: shows.filter((id) => !isTooSlow(part, id, maxMs)), given };
}
// The first page of a name (front in places.js): what choose() gave for how long it takes, or null where that is not tried. It
// is worked out by the pacing, so without one there is nothing to try, and neither is there where this
// installation wants no answer to be that quick (LABYRINTH_MIN_DELAY_MS) or that slow.
function firstIn(decoy, { trials, pace, minMs = 0, maxMs = 0 }) {
  if (!decoy.front || decoy.quick || !trials || typeof pace !== "function" || isTooSlow("front", "wait", Number(maxMs))) return null;
  return PARTS.front.places[0].choices.some(({ value }) => value && value < Number(minMs)) ? null : trials("front");
}
// One that cannot count is written down as group 0: it did see that, and is to keep it.
const counted = (given) => (given.counts ? given : { ...given, group: 0 });
// How many bytes of a text there are up to the last of `values` in it, and on to the end of
// its line where that is near. 0 where none of them is in it.
const NEAR = 200;
// Where fewer bytes than these would be left to hold it with, it all goes out as it always did: a file that is
// there but for its last few bytes, and then takes many seconds for those, looks like no server at all.
const LEFT = 100;
function leadOf(text, values) {
  const end = Math.max(0, ...values.filter(Boolean).map((value) => (text.includes(value) ? text.lastIndexOf(value) + value.length : 0)));
  const line = end ? text.indexOf("\n", end) : -1;
  return ENCODER.encode(text.slice(0, line >= 0 && line - end <= NEAR ? line + 1 : end)).length;
}

export function labyrinth(request, options = {}) {
  const method = request.method;
  if (options.disabled || (method !== "GET" && method !== "HEAD")) return null;

  turnWorld(options.now || Date.now(), options.wild, options.site);
  const url = new URL(request.url);
  const pathname = url.pathname;
  if (pathname.length > MAX_PATH) return null;
  const { maxDepth = DEFAULTS.maxDepth, patterns } = options;
  let custom = typeof options.isBait === "function" ? options.isBait : null;

  // A lure's address is looked for before anything else is. A path that has
  // the shape of one and is not one gets nothing at all here, whatever the
  // bait list would have made of it: such a path is somebody guessing, or a
  // word lifted from a note, and the site's own 404 is the answer to both.
  const lures = options.lures && typeof options.lures.read === "function" ? options.lures : null;
  const planting = lures && { lures, who: { host: options.home || url.hostname, ip: request.headers.get("cf-connecting-ip") || "", now: Date.now(), ...besideOf(options.trials) } };
  const via = planting ? lures.read(pathname, planting.who) : null;
  if (via && via.miss) return null;
  // The made-up company's mail server, on its own name and pointed to from the others.
  const mail = options.wild === true && options.api ? options.mail : null;
  if (!via && mail && (mayBeExchange(pathname) || (mail.here && pathname === "/"))) {
    const made = exchangeDecoy(request, url, mail, { secret: options.api, home: options.home, ip: request.headers.get("cf-connecting-ip") || "", now: options.now || Date.now() });
    if (made || mail.here) return made && serve(request, url, made, options, { planting });
  }
  // Nowhere else is there anything that could be the version of one.
  if (pathname.toLowerCase() === VERSION_FILE) return null;
  // A command that is typed where there is a page for it is no attack to be recognized.
  if (!via && options.wild === true && options.api && options.maze && options.maze.part === "shell") {
    const typed = shellDecoy(url, options.maze, { manner: options.manner, secret: options.api, host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), names: options.names || {}, planting });
    return typed && serve(request, url, typed, options, { planting });
  }
  // Nor is the one that the open development server is there for (vite.js).
  if (!via && options.wild === true && options.api && options.maze && options.maze.part === "vite") {
    const shown = viteDecoy(url, options.maze, { secret: options.api, host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), names: options.names || {}, planting });
    if (shown) return serve(request, url, shown, options, { planting });
  }
  // A known attack is answered as one, whatever else its address would get.
  // Not from a page of the site itself, which may only look like it.
  const ownPage = /^same-(origin|site)$/i.test(request.headers.get("sec-fetch-site") || "");
  // An address in the import box is no attack to be recognized either. In the portal only
  // for who is signed in, as nobody else gets to the vault.
  const boxed = options.maze && options.maze.part === "import" && !options.maze.closed && (isPortal(pathname) ? inPortal(request, options.api, options.home || url.hostname, options.now || Date.now()) : !isOff("api"));
  const attack = via || ownPage || boxed ? "" : exploitOf(request, url);
  if (attack) return serve(request, url, exploitDecoy(attack), options, { planting });
  if (!via && !ownPage && GRAPHQL_PATHS.test(pathname.toLowerCase()) && graphqlAsked(url)) {
    return serve(request, url, { ...graphqlReply({ json: graphqlAsked(url) }), family: "graphql" }, options, { planting });
  }
  // The made-up company's API, where the owner switched it on. Such a site has
  // no API of its own, so one of its own pages asking changes nothing here.
  const secret = options.wild === true && typeof options.api === "string" ? options.api : "";
  if (!via && secret) {
    const tag = networkTag(request, planting, secret);
    const visit = options.maze || null;
    // The server it forgot, on its own name and pointed to from the others (old.js).
    if (visit && visit.part === "old") {
      const left = oldDecoy(pathname, visit, { secret, host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), names: options.names || {}, planting });
      return left && serve(request, url, left, options, { planting });
    }
    // What the customer portal's script was made from (portal-map.js).
    if (visit && visit.part === "map") {
      const left = mapDecoy(pathname, visit, { host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), names: options.names || {}, planting });
      return left && serve(request, url, left, options, { planting });
    }
    // Somebody has to approve an export first (ask.js).
    if (visit && visit.part === "ask") {
      const left = askDecoy(request, url, visit, { secret });
      return left && serve(request, url, left, options, { planting });
    }
    // A module whose code is only loaded where it is asked for (maze.js).
    if (visit && visit.code && visit.code.answer) {
      const made = visit.code.answer(request, url, visit, { secret, host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), names: options.names || {}, part: options.part, planting });
      if (made && made.none) return null;
      if (made) return serve(request, url, made.decoy, options, { via: made.via, planting });
    }
    // A name that sends on to the door of a module (onward.js).
    const onward = onwardDecoy(pathname, { secret, host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), part: options.part, to: triedAt(options, "onward", "door") });
    if (onward) return serve(request, url, onward, options, { planting });
    const gone = world.story && options.part !== "old" ? sentToOld(pathname, options.names || {}, triedAt(options, "sent", "wait")) : null;
    if (gone) return serve(request, url, gone, options, { planting });
    const made = apiDecoy(request, url, { secret, now: options.now || Date.now(), planting, host: options.home, tag, visit });
    if (made) return serve(request, url, made.decoy, options, { via: made.via, planting });
    const its = { secret, host: (options.home || url.hostname).toLowerCase().replace(/^www\./, ""), path: pathname };
    if (isPart(pathname)) {
      const part = partDecoy(request, pathname, its);
      return part && serve(request, url, part, options, { planting });
    }
    const front = pathname === "/" ? frontPage(options.part, options.now || Date.now(), lineAt(options, "api", "notice")) : null;
    const told = trailDecoy(pathname, url.hostname) || noteDecoy(pathname, planting) || withTests(front && { ...front, front: true }, { ...its, path: options.part, leads: options.part !== "status" });
    if (told) return serve(request, url, told, options, { planting });
    if (pathname.toLowerCase() === "/.env" && Object.hasOwn(LOOSE, options.part || "")) return serve(request, url, fileDecoy(LOOSE[options.part], planting && dresser(planting, null)), options, { planting });
    // The rest of the company, where there is one (signin.js).
    const home = (options.home || url.hostname).toLowerCase().replace(/^www\./, "");
    if (world.story && isSignin(pathname)) {
      const door = signinDecoy(request, url, { secret, host: home, now: options.now || Date.now(), planting, tag, part: options.part, names: options.names || {} });
      if (door) return serve(request, url, withTests(door, { ...its, leads: pathname === "/sso/home" }), options, { planting });
    }
    if (has("portal") && isPortal(pathname)) {
      const made = portalDecoy(request, url, { secret, host: home, now: options.now || Date.now(), planting, visit });
      return made && serve(request, url, made, options, { planting });
    }
    if (world.story && isInside(pathname)) {
      const made = insideDecoy(request, url, { secret, host: home, now: options.now || Date.now(), tag });
      return made && serve(request, url, withTests(made, its), options, { planting });
    }
    if (world.story && (pathname === "/" || isStore(pathname))) {
      const made = storeDecoy(request, pathname, { part: options.part, names: options.names || {}, line: lineAt(options, options.part, "line"), secret, host: home, now: options.now || Date.now(), tag, ip: request.headers.get("cf-connecting-ip") || "" });
      if (made) return serve(request, url, pathname === "/" ? { ...made, front: true } : made, options, { planting });
    }
    if (isOn(pathname) && isNamed(pathname, secret, home)) {
      // A folder that the index file names is bait here, whatever the list says.
      const others = custom;
      custom = (path) => path === pathname || (others !== null && Boolean(others(path)));
    } else if (isOn(pathname) && isLeftover(pathname) && !isFolder(pathname)) {
      const left = leftoverDecoy(pathname, { secret, host: home, planting, offered: (path) => isBait(path, patterns, url.hostname), ip: request.headers.get("cf-connecting-ip") || "" });
      return left && serve(request, url, left, options, { planting });
    }
    if (world.story && (isRepository(pathname.toLowerCase()) || GIT.test(pathname.toLowerCase()))) {
      const made = repositoryDecoy(pathname.toLowerCase(), { secret, host: home, shown: presented(request) });
      return made && serve(request, url, made, options, { planting });
    }
    if (world.story && isEnvCopy(pathname.toLowerCase())) {
      const copy = fileDecoy(pathname.toLowerCase(), planting && dresser(planting, null, "copy"));
      if (copy && typeof copy.body === "string") return serve(request, url, { ...copy, body: copy.body + envLines(secret, home, tag), plants: "copy" }, options, { planting });
    }
    const more = moreDecoy(url, { host: home, planting, dress: planting && dresser(planting, null), notice: lineAt(options, "api", "notice") });
    if (more) return serve(request, url, more, options, { planting });
    if (isSettings(pathname)) {
      const made = fileDecoy(`${pathname.replace(/\.json$/, "")}.json`, planting && dresser(planting, null));
      if (made && typeof made.body === "string" && has("portal")) made.body = `${JSON.stringify({ ...JSON.parse(made.body), portal: { path: "/portal", ...customerLogin(secret, home, tag, options.now || Date.now()) } }, null, 2)}\n`;
      return serve(request, url, made, options, { planting });
    }
    // More settings files where the copies and the builds lie. What is bait already, by the list or by what was learned, stays what it is.
    if (FILED.has(options.part) && !(custom !== null && custom(pathname)) && !isBait(pathname, patterns, url.hostname)) {
      const settings = settingsDecoy(pathname, home);
      if (settings) return serve(request, url, settings, options, { planting });
    }
  }
  // The made-up company, on a site with Minotaur mode on.
  const host = url.hostname;
  const lowerPath = pathname.toLowerCase();
  // What the owner or the daily job settled on is an exact path, and answers
  // whatever it looks like. For all else a made-up name is the end of it.
  const settled = !via && custom !== null && Boolean(custom(pathname));
  if (!via && !settled && madeUpPath(lowerPath, host)) return null;
  const company = !via && options.wild === true && isCompany(lowerPath);
  const as = via || company || settled ? "known" : baitAs(pathname, patterns, host);
  if (!as && !markedTool(request)) return null;

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length > maxDepth + SPARE_DEPTH) return null;
  const lower = pathname.toLowerCase();
  // An address like /graphql or /api/tags may be one that a page of the site
  // itself still asks for by mistake. That gets the honest 404.
  if (!via && isServerPath(lower) && ownPage) return null;
  const file = via ? !via.list : looksLikeFile(pathname);
  // Inside the folder a note led to, the doors are counted from that folder.
  const steps = via && via.steps !== undefined ? via.steps : stepsIn(segments, file);
  const offered = (path) => isBait(path, patterns, host) || (custom !== null && Boolean(custom(path))) || (Boolean(markedTool(request)) && !madeUpPath(path, host));
  const decoy = company ? companyDecoy(lower, options.now || Date.now()) : decoyFor(request, pathname, lower, segments.length, file, maxDepth, offered, planting, via, steps);
  if (!decoy) return null;
  if (company && secret) {
    const made = withTests(decoy, { secret, host: (options.home || host).toLowerCase().replace(/^www\./, ""), path: lower, leads: decoy.action === "start" });
    return serve(request, url, made, options, { steps, planting });
  }
  // One of our marked passwords, shown at a door that asks for none. The
  // answer is the same; the record says whose it was.
  const shownUs = !via && planting && typeof lures.marked === "function" ? presented(request) : "";
  return serve(request, url, decoy, options, { steps, via: via || (shownUs ? lures.marked(shownUs, planting.who) : null), planting, unknown: as === "word" });
}

// The names of a made-up company with an API whose answers wait for a bot as its files do. Bots ask for dozens of files, and each
// takes as long as the bot has shown that it waits. On these names they mostly ask for one or two things, which went out at once
// or nearly so: the first page, a list, a no, or the way to somewhere else.
const WAITING_NAMES = new Set(["api", "backup", "ci"]);
// Those of them where settings files of all kinds are there (settingsDecoy() in more-names.js).
const FILED = new Set(["backup", "ci"]);
// "quick" for what would go out at once, "lead" for a page that leads on, else "". Being over the limit of the day stays quick.
const followsOn = (decoy, { part, api, wild }, status) => (!(wild === true && api && world.story && WAITING_NAMES.has(part)) || status === 304 || status === 429 || decoy.plain || decoy.clue ? "" : decoy.quick ? "quick" : decoy.leads === undefined ? "" : "lead");

// Send a decoy, whoever made it: ask whether it may go out, settle how long it
// takes, report it, and trickle it. What a request that sent something gets
// (sent.js) comes through here too. Such a decoy can have headers of its own,
// an `action` for the record, and `slow` for an answer that is expected to
// take its time. `front` says that it is the first page of a name. `upto` holds what is planted in it, for the visitors that get all
// of that at once.
// Past what one network may see of a made-up company in a day (budget.js).
const pastLimit = () => ({ status: 429, type: "text/plain; charset=utf-8", body: "Too many requests\n", quick: true, action: "past its limit for the day", headers: { "retry-after": String(waitOf("full")) } });
const isDeep = (decoy) => decoy.kind === "rest" || decoy.kind === "trail" || decoy.family === "signin" || decoy.family === "portal" || decoy.family === "exchange" || decoy.family === "inside" || decoy.family === "registry" || decoy.family === "builds" || decoy.family === "line" || decoy.family === "old" || decoy.family === "shell" || decoy.family === "map" || decoy.family === "ask" || decoy.family === "cloud" || decoy.family === "vite" || decoy.family === "circle" || decoy.family === "renew" || decoy.family === "import" || decoy.family === "assist";
export function serve(request, url, made, options = {}, { steps = 0, via = null, planting = null, unknown = false } = {}) {
  const { onHit, pace, allow, manner } = options;
  const { method } = request;
  const { pathname } = url;
  // On its own name a mail server is all there is.
  const asked = options.wild === true && options.mail && options.mail.here && made.kind !== "mail" ? NOT_ON_MAIL : made.framed ? { ...made, body: linked(made.body, options.part, String(options.home || "").replace(/^www\./, "")) } : made;
  const { kind } = asked;
  // What the owner of a made-up company has switched off is not there.
  if (world.story && (nameIsOff(options.part) || isOff(featureOf(asked, pathname, via ? !via.list : looksLikeFile(pathname))))) return null;

  if (typeof allow === "function") {
    let allowed = true;
    try {
      allowed = allow({ method, path: pathname, kind }) !== false;
    } catch {
      // A broken hook must not stop the trap.
    }
    if (!allowed) return asked.full ? new Response("Service Unavailable\n", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "retry-after": String(waitOf("busy")), "cache-control": "no-store" } }) : null;
  }
  // The repository has a limit of its own: a whole copy is a hundred requests.
  const allowed = options.deep && (asked.family === "repo" ? !options.deep("repo") : isDeep(asked) && !options.deep()) ? { ...pastLimit(), ...(asked.full ? { status: 503 } : {}), kind, family: asked.family } : asked;
  // What is known of this bot may have to be fetched first (patience.js).
  const waiting = method !== "HEAD" && options.ready ? options.ready() : null;
  if (waiting) return waiting.then(() => serve(request, url, allowed, { ...options, allow: null, deep: null, ready: null }, { steps, via, planting, unknown }));
  // And a page that leads on may name what it has not seen (unseen.js).
  let { decoy, ways } = method !== "HEAD" && options.point && typeof options.api === "string" && options.api ? options.point(allowed) : { decoy: allowed, ways: 0 };

  const big = decoy.big ? bigPart(request, { when: decoy.when, mostMs: options.maxMs }) : null;
  let status = big ? big.status : decoy.status || 200;
  const headers = {
    "content-type": decoy.type,
    // no-transform: anything in between that compressed or rewrote the body
    // would hold it back to do so, and the slow trickle would arrive as one lump.
    "cache-control": "no-store, no-transform",
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
    ...decoy.headers,
    ...(big ? big.headers : {}),
  };
  // What a server says in passing has nothing on it that a page has.
  if (decoy.plain) delete headers["x-robots-tag"];
  // A page with nothing on it of what a visitor sent, that says no more of itself than its program would (blog.js).
  if (decoy.bare && headers["last-modified"] === "") delete headers["last-modified"];
  if (decoy.bare) for (const name of ["x-robots-tag", "x-content-type-options"]) if (!Object.hasOwn(decoy.headers || {}, name)) delete headers[name];
  if (!decoy.type) delete headers["content-type"];
  // A decoy that is a page may never run or load anything, whatever a path
  // managed to put into it.
  if (decoy.plain || decoy.bare);
  else if (decoy.type === HTML && decoy.form) headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; sandbox allow-forms";
  else if (decoy.type === HTML) headers["content-security-policy"] = `default-src 'none'; ${decoy.styled ? "style-src 'unsafe-inline'; " : ""}sandbox`;
  // The two parts that such a page names (reading.js), and nothing else.
  if (decoy.parts && headers["content-security-policy"]) headers["content-security-policy"] = `${headers["content-security-policy"].replace(/style-src 'unsafe-inline'; /, "").replace("default-src 'none'; ", `default-src 'none'; style-src 'unsafe-inline' 'self'; img-src 'self'; `)}`;
  const isJson = !big && typeof decoy.body === "string" && /^application\/json/.test(decoy.type || "");
  const text = big || typeof decoy.body !== "string" ? null : manner && isJson ? manner.layout(decoy.body) : manner && decoy.styled ? manner.page(decoy.body) : decoy.body;
  let bytes = big ? big.bytes : text === null ? decoy.body : ENCODER.encode(text);
  // And all of it in the way of this one installation (manner.js).
  if (manner && !decoy.plain) manner.dress(headers, { is: kind === "trail" || (decoy.type && /html/.test(decoy.type)) ? "page" : decoy.family === "api" || (isJson && (decoy.family === "ask" || decoy.family === "assist")) || ["rest", "stream", "call", "graphql", "model", "api", "queue"].includes(kind) || options.part === "api" || pathname.startsWith("/api/") ? "api" : "file", own: decoy.headers, php: options.part === "old" ? world.php : "", path: pathname, body: big || status !== 200 ? null : bytes, when: decoy.when, now: options.now || Date.now(), relayed: Boolean(options.relayed) });
  // Whoever names the mark of what it has already is told that nothing changed, as by any
  // server that sends such marks.
  if (!big && status === 200 && hasIt(request, headers)) {
    status = 304;
    bytes = new Uint8Array(0);
    delete headers["content-type"];
    decoy = { ...decoy, quick: true, late: true, holdMs: 0, lure: null };
  }
  // Ways to sign in are offered in a line each.
  const sent = () => {
    const all = new Headers(headers);
    for (const offer of decoy.offers || []) all.append("www-authenticate", offer);
    for (const cookie of decoy.cookies || []) all.append("set-cookie", cookie);
    return all;
  };

  // A HEAD is answered at once: what the GET would say about itself, and the
  // length a server would give for a file. Nothing is held open and nothing is
  // reported; the GET that follows is the probe. For an installation with a manner of its
  // own it takes the moment that looking a file up takes.
  if (method === "HEAD") {
    // No length for what has none on a GET either.
    if (status !== 304 && !FLOWS.test(decoy.type || "")) headers["content-length"] = String(big ? big.promised : bytes.length);
    const answer = new Response(null, { status, headers: sent() });
    return manner ? sleep(manner.head(pathname)).then(() => answer) : answer;
  }

  const tool = toolFor(request, pathname);
  let delayMs = Number(options.delayMs) > 0 ? Number(options.delayMs) : DEFAULTS.delayMs;
  let paced = null;
  let first = firstIn(decoy, options);
  // How long a module of the maze holds an answer is its own to say, and is learned there (maze.js).
  if (decoy.holdMs) {
    delayMs = Math.min(decoy.holdMs, Number(options.maxMs) || decoy.holdMs);
    paced = { delayMs, tag: decoy.tag || "" };
  } else if (typeof pace === "function") {
    try {
      // A page that leads on to others says how far in it is (a number), or
      // that it counts from what this bot has been given (true).
      const chosen = pace({ kind: kind === "index" ? "door" : decoy.leads === undefined ? "file" : "lead", steps: decoy.leads === undefined ? steps : decoy.leads, tool, path: pathname, via, slow: Boolean(decoy.slow), long: Boolean(decoy.long), follows: followsOn(decoy, options, status), ...(first && { about: valueOf("front", "wait", first.choice.wait) }) });
      if (chosen && Number(chosen.delayMs) > 0) {
        delayMs = Number(chosen.delayMs);
        paced = chosen;
      }
    } catch {
      // A broken pacer must not stop the trap; the flat delay stands.
    }
  }

  // Nothing was paced, so nothing was tried.
  if (!paced) first = null;

  // A closed door is not worth a wait: no server takes a minute to say no.
  if (decoy.quick) {
    delayMs = Math.min(delayMs, QUICK_MS);
    if (paced) paced = { ...paced, tag: "" };
  }
  // Nothing is sent before it is over where it would have been quick: many go by the status alone and hang up once they have that.
  // What is learned of the bot goes by what it would have taken, so that no page elsewhere gets longer by it.
  if (paced && paced.shown > delayMs) {
    const late = Boolean(decoy.quick);
    paced = { ...paced, meant: paced.meant || delayMs, most: paced.shownMost, ...(late && { tag: "step:a" }) };
    delayMs = paced.shown;
    if (late) decoy = { ...decoy, quick: false, late: true };
  }
  // What was meant is what is learned from. What it takes is another matter.
  let meantMs = decoy.late ? Math.min(delayMs, LATE_MS) : delayMs;
  if (manner && !big) {
    const bounds = decoy.quick || !paced ? {} : { least: paced.least, most: paced.most };
    delayMs = manner.time(meantMs, pathname, { ...bounds, most: Math.min(bounds.most || Infinity, decoy.late ? LATE_MS : Infinity, Number(options.maxMs) || Infinity) });
  }

  // Only what this answer can show is written down, and by the same rule for all choices.
  const trial = status === 304 ? null : trialIn(decoy, options.trials, Number(options.maxMs));
  const upTo = trial && trial.shows.includes("lead") && text !== null ? leadOf(text, decoy.upto || []) : 0;
  const lead = bytes.length - upTo >= LEFT ? upTo : 0;
  const upFront = decoy.first || (lead && valueOf(trial.part, "lead", trial.given.choice.lead) ? lead : 0);

  const plan = decoy.late ? { waits: [], ends: [], totalMs: Math.min(delayMs, LATE_MS) } : big ? big.plan : schedule(bytes, delayMs, kind === "git" ? GIT_GAP_MS : 0, Math.random, upFront);
  // A decoy that has to finish early reports the time it really planned to
  // take, so that whoever learns from these records is not told a scanner sat
  // through a delay it was never given.
  if (big || plan.totalMs < Math.round(delayMs)) {
    delayMs = plan.totalMs;
    meantMs = big ? delayMs : Math.min(meantMs, delayMs);
  }
  // How long the big download takes is its own business: the pacing picked
  // nothing here, and is not to learn from it.
  if (big && paced) paced = { ...paced, tag: "" };
  const said = big ? `from ${big.share} of 100` : decoy.action;
  // An address that stands in the source map, as it stands there.
  const action = world.story && has("map") && readInMap(url) ? `${said || "asked"}, from the source map` : withFrom(said, sentFrom(url, options.part));

  const stay = timeStay(request.signal, delayMs);
  if (typeof onHit === "function") {
    try {
      onHit(
        {
          path: pathname,
          kind,
          tool,
          ip: request.headers.get("cf-connecting-ip") || null,
          userAgent: request.headers.get("user-agent") || null,
          at: new Date().toISOString(),
          site: url.hostname,
          steps,
          delayMs,
          meantMs,
          pace: paced,
          unknown,
          ...(action ? { sent: { method, family: big ? "download" : decoy.family || "", action } } : {}),
          ...(decoy.clue ? { clue: decoy.clue } : {}),
          tests: decoy.tests || 0,
          trial: trial ? codeOf(trial.part, counted(trial.given), lead ? trial.shows : trial.shows.filter((id) => id !== "lead"), first) : first ? codeOf("front", counted(first), ["wait"]) : 0,
          ways,
          keys: keysOf(request, decoy, via, planting, typeof options.api === "string" ? options.api : ""),
          lures: planting ? { shown: decoy.lure ? decoy.lure.shown : [], note: decoy.lure ? decoy.lure.note : "", via } : null,
        },
        stay.done
      );
    } catch {
      // A broken hook must never take the response down with it.
    }
  }

  // Nothing at first and then all of it: a refusal, whose status is what tells.
  if (decoy.late) return comesLate(new Response(bytes.length ? bytes : null, { status, headers: sent() }), plan.totalMs, stay);
  if (!big) {
    // Programs that take files want to know how long one is before they read it. And where a
    // HEAD says it, the answer itself has to say the same.
    if ((decoy.family !== "cloud" && !manner) || FLOWS.test(decoy.type || "")) return new Response(trickle(bytes, plan, stay), { status, headers: sent() });
    headers["content-length"] = String(bytes.length);
    if (typeof FixedLengthStream !== "function") return new Response(trickle(bytes, plan, stay), { status, headers: sent() });
    const { readable, writable } = new FixedLengthStream(bytes.length);
    trickle(bytes, plan, stay).pipeTo(writable).catch(() => {});
    return new Response(readable, { status, headers: sent() });
  }
  const breaks = bytes.length < big.promised;
  let body = trickle(bytes, plan, stay, breaks);
  // A Worker only sends a length it can vouch for. This is how one is
  // promised, and not kept.
  if (typeof FixedLengthStream === "function") {
    const { readable, writable } = new FixedLengthStream(big.promised);
    body.pipeTo(writable).catch(() => {});
    body = readable;
  } else headers["content-length"] = String(big.promised);
  return new Response(body, { status, headers });
}
