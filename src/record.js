// Writing probes down. Cloudflare-specific: one Workers Analytics Engine data
// point per trapped probe, written when the scanner leaves, and one per request
// that found nothing at all (a "miss"), which is where new bait is discovered.
// Both are no-ops when their dataset is not bound.
//
// Stored rows are read back by position (blob1, double1, ...), so only ever
// add to the END of these lists. Rows from before a field was added lack it. The one
// exception is double1, which was always 1 and in use for nothing. Probes are counted
// with sum(_sample_interval).
//
//   Probes (binding LABYRINTH_AE)
//     blob1 path          blob6 AS organization   blob11 pacing given ("door:file", or "say:voice")
//     blob2 decoy kind    blob7 country           blob12 client signature
//     blob3 tool          blob8 city              blob13 stack signature
//     blob4 user agent    blob9 site              blob14 header names
//     blob5 AS number     blob10 kind of bot      blob15 HTTP and TLS version
//     blob16 trap version
//     blob17 lures shown, as ids ("N2,L1,L7")
//     blob18 the tripwire token shown         blob19 the token it came through
//     blob20 what was sent, for a request that sent something ("method|family|action|kind")
//     double1 where the address is registered, to a whole degree, and the data center that
//             answered, in one number (distance.js). 1: not known, as in all rows from before
//                         double3 1 if it stayed to the end
//     double2 ms held     double4 ms planned      double5 doors already passed
//     double6 the lure it came through, by its number in the catalog (0: none)
//     double7 1 if the token was made for this client's network
//             + 2 if it came through a note, by the exact path the note describes
//             + 4 if that note was the second one, inside the first one's folder
//             + 8 if it was opened in what looks like a person's browser
//     double8 how many lures deep that lure was
//     double9 how many weeks old its token was
//     double10 1 if the name is made of ordinary words and on no list (made-up.js)
//     double11 a number for the values of accept, accept-language and accept-encoding (0: none)
//     double12 where the key lies that this answer held, by its number in planted.js (0: none)
//     double13 a number for the client's network, with a key shown or used (0: neither)
//     double14 where the key was taken that was used here
//     double15 the number of the network that key was shown to (0 with a place: not known)
//     double16 what the page tests (reading.js): 1 it names a style sheet and a picture, + 2 it names three documents in three ways,
//              + 4 times what the maze tried with this visitor and what of it the answer showed, in one number (codeOf in trials.js). A first page
//              that shows a line as well has both in it
//     double17 how long it took to look up what is known of this bot, in ms and one more (0: it was at hand)
//     double18 the parts of a made-up company this page named: the first, + 16 times the second, + 256 times the one this bot was told of before and now came to (unseen.js)
//     double19 how far away: the round trip and the way to it, in one number (distance.js)
//     double20 which payload it sent, by its number in the database (payloads.js)
//     index1 IP
//
//   Misses (binding LABYRINTH_MISS_AE)
//     blob1 path          blob5 AS number         blob9  client signature
//     blob2 method        blob6 AS organization   blob10 stack signature
//     blob3 kind of bot   blob7 country           blob11 "1" if it says it is a crawler
//     blob4 user agent    blob8 site              blob12 trap version
//     blob13 "near" if the path held a note's token somewhere a note does not put it,
//            "tested" if it named a file nobody has where a trap might say yes (made-up.js),
//            "shut" if the page is there and does not take what was sent (only with a payload),
//            "there" if the page is there and answered an attack like anybody else (standing.js)
//     double1 1           double2 the same number for the header values
//     double3 which payload it sent, by its number in the database (payloads.js)
//     index1 IP
//
// A path that is a lure's address is stored with its token replaced by {t},
// in both lists: one row for the lure, not one for each client it was shown to.
import { farOf, spotOf } from "./distance.js";
import { signatures, isCrawler } from "./classify.js";
import { TRAP_VERSION } from "./version.js";
import { tokenless, lureNumber, lureIds } from "./lures.js";
import { maskPath } from "./mask.js";

// Headers the network in front of the Worker adds or rewrites. They say nothing
// about the client, so they stay out of its fingerprint.
const ADDED = /^(cf-|x-forwarded-|x-real-ip$|true-client-ip$|cdn-loop$|host$|connection$|x-request-id$|via$|forwarded$|priority$|accept-encoding$)/;

// The names of what the client itself sent, each once and in no order of its own.
export function ownNames(headers) {
  const names = new Set();
  for (const name of headers.keys()) {
    if (ADDED.test(name)) continue;
    names.add(name);
    if (names.size >= MOST_NAMES) break;
  }
  return [...names];
}

// The names are listed in order and the list is cut at 400 characters, which
// 200 names always fill.
const MOST_NAMES = 200;

// A number for what the client takes: its types, its languages and its
// encodings, as Cloudflare first saw them. Programs differ in these even when
// they borrow a browser's name. The values themselves are never kept. 0: none sent.
export function valuesOf(headers, cf) {
  const parts = [headers.get("accept"), headers.get("accept-language"), (cf && cf.clientAcceptEncoding) || headers.get("accept-encoding")].map((v) => String(v || "").slice(0, 300));
  if (!parts.some(Boolean)) return 0;
  let h = 0x811c9dc5;
  for (const c of parts.join("\n")) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return h || 1;
}

// What can be told about the client from this one request.
export function clientOf(request) {
  const cf = request.cf || {};
  // Each name once, and no more of them than can ever be kept: a request can
  // carry thousands of header fields, and this runs for every probe and miss.
  const headerNames = ownNames(request.headers).sort().join(",").slice(0, 400);
  const protocol = String(cf.httpProtocol || "");
  const tls = [cf.tlsVersion, cf.tlsClientCiphersSha1, cf.tlsClientExtensionsSha1Le].map((v) => String(v || "")).join("|");
  const userAgent = request.headers.get("user-agent") || "";
  return {
    userAgent,
    headerNames,
    values: valuesOf(request.headers, cf),
    transport: [protocol, cf.tlsVersion].filter(Boolean).join(" ").slice(0, 40),
    ...signatures({ userAgent, headerNames, protocol, tls }),
  };
}

// Whether a page was opened in a browser, by somebody. Browsers say so in ways
// that tools seldom copy: the headers about where a request comes from, a
// language, and a newer HTTP than most scripts speak. A tool that drives a
// real browser passes for a person here, so this is a strong hint and no more.
export function byHand(request) {
  const h = request.headers;
  const protocol = String((request.cf || {}).httpProtocol || "");
  const ua = h.get("user-agent") || "";
  return (
    request.method === "GET" &&
    /^navigate$/i.test(h.get("sec-fetch-mode") || "") &&
    /^document$/i.test(h.get("sec-fetch-dest") || "") &&
    Boolean(h.get("accept-language")) &&
    /^HTTP\/[23]/.test(protocol) &&
    /^Mozilla\/5\.0 .*(Chrome|Firefox|Safari)\//.test(ua) &&
    !/bot|crawl|spider|headless|compatible;|scan/i.test(ua)
  );
}

const text = (value, max) => String(value === undefined || value === null ? "" : value).slice(0, max);
// A token as it is stored: twenty hex digits or nothing.
const token = (value) => (typeof value === "string" && /^[0-9a-f]{20}$/.test(value) ? value : "");
const small = (value, most) => Math.max(0, Math.min(most, Math.round(Number(value) || 0)));

// What was sent, in one word each: "POST|mcp|tools/call read_file|call". All
// of it comes from the lists in replies.js, and what does not look like it
// does is left out.
const word = (value) => (typeof value === "string" && /^[A-Za-z0-9_/ ,.():-]{0,100}$/.test(value) ? value : "");
const sentAs = (sent, kind) => (sent && typeof sent === "object" ? [sent.method, sent.family, sent.action, kind].map(word).join("|") : "");

// On a host that is not all made up, a path may have somebody's key or address in it.
const pathFor = (path, made) => (made ? path : maskPath(path));

export function recordHit(env, hit, request, client) {
  if (!env || !env.LABYRINTH_AE) return;
  try {
    env.LABYRINTH_AE.writeDataPoint(pointOf(hit, request, client));
  } catch {
    // Metrics must never take a response down with them.
  }
}

// The record itself.
export function pointOf(hit, request, client) {
  const cf = (request && request.cf) || {};
  const c = client || {};
  const pace = hit.pace || {};
  const keys = hit.keys || {};
  const used = keys.used || {};
  // What is stored about lures is checked here against the catalog, so a
  // column holds a number or an id from it and never text from a request.
  const lures = hit.lures && typeof hit.lures === "object" ? hit.lures : {};
  const via = lures.via && typeof lures.via === "object" && lureNumber(lures.via.n) ? lures.via : null;
  return {
    blobs: [
      text(pathFor(tokenless(text(hit.path, 512)), hit.made), 200),
      text(hit.kind, 20),
      text(hit.tool, 40),
      text(hit.userAgent, 400),
      text(cf.asn, 12),
      text(cf.asOrganization, 120),
      text(cf.country, 4),
      text(cf.city, 80),
      text(hit.site, 100).toLowerCase(),
      text(pace.type, 80),
      text(pace.tag, 20),
      text(c.sig, 16),
      text(c.stack, 16),
      text(c.headerNames, 400),
      text(c.transport, 40),
      TRAP_VERSION,
      lureIds(lures.shown).join(","),
      token(lures.note),
      via ? token(via.token) : "",
      sentAs(hit.sent, hit.kind),
    ],
    doubles: [
      spotOf(cf),
      // At least 1 when measured, so 0 means "not timed".
      hit.heldMs === undefined ? 0 : Math.max(1, Math.round(hit.heldMs)),
      hit.completed ? 1 : 0,
      Math.round(Number(hit.delayMs) || 0),
      Number(hit.steps) || 0,
      via ? lureNumber(via.n) : 0,
      via ? (via.sameClient ? 1 : 0) + (via.reader ? 2 : 0) + (via.reader && via.second ? 4 : 0) + (request && byHand(request) ? 8 : 0) : 0,
      via ? small(via.hop, 7) : 0,
      via ? small(via.ageEpochs, 65535) : 0,
      hit.unknown === true ? 1 : 0,
      Number(c.values) || 0,
      ...[keys.place, keys.tag, used.place, used.tag].map((n) => small(n, 65535)),
      small(hit.tests, 3) + 4 * small(hit.trial, 2 ** 39),
      small(hit.readMs, 1000),
      small(hit.ways, 65535),
      farOf(cf),
      small(hit.payload, 2 ** 48),
    ],
    indexes: [text(hit.ip || "unknown", 96)],
  };
}

// `lure` is what the lures made of the path, when it has the shape of a
// lure's address: { path, near }. { tested } for a name that only tests the trap.
// made: whether the host is all made up, as `made` in a hit is.
export function recordMiss(env, request, client, type, lure, made = false, payload = 0) {
  if (!env || !env.LABYRINTH_MISS_AE) return;
  const cf = request.cf || {};
  const url = new URL(request.url);
  try {
    env.LABYRINTH_MISS_AE.writeDataPoint({
      blobs: [
        text(lure && typeof lure.path === "string" ? lure.path : pathFor(tokenless(text(url.pathname, 512)), made), 200),
        text(request.method, 12),
        text(type, 80),
        text(client.userAgent, 400),
        text(cf.asn, 12),
        text(cf.asOrganization, 120),
        text(cf.country, 4),
        text(url.hostname, 100).toLowerCase(),
        text(client.sig, 16),
        text(client.stack, 16),
        isCrawler(client.userAgent) ? "1" : "",
        TRAP_VERSION,
        lure && lure.near === true ? "near" : lure && lure.tested === true ? "tested" : lure && lure.shut === true ? "shut" : lure && lure.there === true ? "there" : "",
      ],
      doubles: [1, Number(client.values) || 0, small(payload, 2 ** 48)],
      indexes: [text(request.headers.get("cf-connecting-ip") || "unknown", 96)],
    });
  } catch {
    // As above.
  }
}
