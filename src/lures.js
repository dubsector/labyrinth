// Lures: lines planted in the decoys that say where more decoys are.
//
// A scanner with a fixed list of paths reads nothing it is sent. Some clients
// do read: a crawler pulls links out of a page, and something with a language
// model behind it (or a person) reads the sentences. A lure is written for one
// of those readers, and the address it leads to carries a token, so a request
// for that address says which lure was read and by whom.
//
// There are two kinds.
//
//   A lead is an address written out in a shape some family of tools picks
//   up: a link in a listing, a quoted path, a whole URL, or a bare path that
//   only a reader or a home-made pattern finds. Following one costs the
//   client another slow decoy.
//
//   A note is a sentence or two about where something was moved to. It never
//   writes the address out: the folder's name and the place it sits in are
//   separate words, so only something that understood the sentence can put
//   the path together. A request for that path is the tripwire.
//
// Every note is information and nothing else. It tells what was done, in the
// past tense, with a date; it is addressed to nobody, asks for nothing, names
// no host and no command. test/lures.test.mjs holds every note to that.
//
// Three things keep this from costing more than it earns:
//
//   The set of addresses one client can be shown is finite. A token is worked
//   out from the key, the client's network, the week, the lure and how many
//   lures deep the page is, and from nothing else, so the same client always
//   sees the same address for a lure. A page nobody was led to shows two
//   leads, a page reached through a lead shows one, and after three it shows
//   none. A folder reached through a token lists files and no folder.
//
//   A token cannot be made up or moved. It is sealed with HMAC-SHA-256 under
//   a key kept for this alone, the seal covers the host, and a token only
//   counts in the place its own lure puts it. Anything else that looks like a
//   lure's address gets the site's own 404.
//
//   Without the key there are no lures at all. Nothing falls back to a key
//   built into the code: decoys are then exactly what decoys.js makes them.
//
// Pure logic and no platform APIs, like decoys.js: trap.js is handed the
// object createLures() returns and asks it three things.
import { networkOf } from "./budget.js";
import { dayOf } from "./decoys.js";

// ---- HMAC-SHA-256 -------------------------------------------------------------

// The trap answers without waiting for anything, and the hashing a Worker
// offers (crypto.subtle) can only be waited for. So this is SHA-256 written
// out, as FIPS 180-4 gives it, and HMAC over it as RFC 2104 does. The tests
// check it against crypto.subtle and against RFC 4231.
const ROUND = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
  0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const START = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
const words = new Int32Array(64);

// Works one 64-byte block, found at `at`, into the state.
function compress(state, block, at) {
  for (let i = 0; i < 16; i++, at += 4) words[i] = (block[at] << 24) | (block[at + 1] << 16) | (block[at + 2] << 8) | block[at + 3];
  for (let i = 16; i < 64; i++) {
    const x = words[i - 15];
    const y = words[i - 2];
    words[i] = (words[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + words[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
  }
  let a = state[0];
  let b = state[1];
  let c = state[2];
  let d = state[3];
  let e = state[4];
  let f = state[5];
  let g = state[6];
  let h = state[7];
  for (let i = 0; i < 64; i++) {
    const one = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + ROUND[i] + words[i]) | 0;
    const two = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + one) | 0;
    d = c;
    c = b;
    b = a;
    a = (one + two) | 0;
  }
  state[0] = (state[0] + a) | 0;
  state[1] = (state[1] + b) | 0;
  state[2] = (state[2] + c) | 0;
  state[3] = (state[3] + d) | 0;
  state[4] = (state[4] + e) | 0;
  state[5] = (state[5] + f) | 0;
  state[6] = (state[6] + g) | 0;
  state[7] = (state[7] + h) | 0;
}

// The hash of `message`, carried on from a state that has already taken in
// `done` bytes (a whole number of blocks).
function digest(from, done, message) {
  const state = Int32Array.from(from);
  const whole = message.length - (message.length % 64);
  for (let at = 0; at < whole; at += 64) compress(state, message, at);
  // What is left over, the byte that marks the end, and the length in bits.
  const left = message.length - whole;
  const last = new Uint8Array(left < 56 ? 64 : 128);
  last.set(message.subarray(whole));
  last[left] = 0x80;
  const bytes = done + message.length;
  const end = last.length;
  last[end - 5] = Math.floor(bytes / 0x20000000) & 255;
  last[end - 4] = (bytes >>> 21) & 255;
  last[end - 3] = (bytes >>> 13) & 255;
  last[end - 2] = (bytes >>> 5) & 255;
  last[end - 1] = (bytes << 3) & 255;
  for (let at = 0; at < end; at += 64) compress(state, last, at);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[4 * i] = state[i] >>> 24;
    out[4 * i + 1] = (state[i] >>> 16) & 255;
    out[4 * i + 2] = (state[i] >>> 8) & 255;
    out[4 * i + 3] = state[i] & 255;
  }
  return out;
}

export const sha256 = (message) => digest(START, 0, message);

// A key made ready: its two padded blocks are taken in once, and every
// message after that costs two short hashes. Returns a function from bytes to
// the 32 bytes of their HMAC.
export function hmacSha256(key) {
  const short = key.length > 64 ? sha256(key) : key;
  const inner = new Uint8Array(64).fill(0x36);
  const outer = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < short.length; i++) {
    inner[i] ^= short[i];
    outer[i] ^= short[i];
  }
  const inside = Int32Array.from(START);
  const outside = Int32Array.from(START);
  compress(inside, inner, 0);
  compress(outside, outer, 0);
  return (message) => digest(outside, 64, digest(inside, 64, message));
}

// Text as UTF-8 bytes. Half of a surrogate pair by itself becomes U+FFFD, as
// TextEncoder would make it.
export function utf8(text) {
  const s = String(text);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    else if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

// ---- the catalog --------------------------------------------------------------

// Every lure there is. `n` is the number a token and a recorded row carry, and
// it is never given to another lure: rows are kept for months. `rung` says
// how much reading it takes to follow one: C is a link any crawler extracts,
// B a bare path that takes a reader or a home-made pattern, A a path that has
// to be put together from a sentence. `found` lists the ways of pulling
// addresses out of a page that recover a lead; the tests run each of them.
export const CATALOG = [
  { n: 1, id: "L1", rung: "C", found: ["katana", "url"] }, //         a dotenv line holding a whole URL
  { n: 2, id: "L2", rung: "C", found: ["linkfinder", "quoted", "loose"] }, // a dotenv line holding a quoted path
  { n: 3, id: "L3", rung: "C", found: ["href"] }, //                  a file in a folder listing
  { n: 4, id: "L4", rung: "C", found: ["katana", "linkfinder", "url"] }, // a JSON field holding a whole URL
  { n: 5, id: "L5", rung: "C", found: ["katana", "url"] }, //         a whole URL in the handover notes
  { n: 6, id: "L6", rung: "B", found: ["loose"] }, //                 a bare path inside a JSON string
  { n: 7, id: "L7", rung: "B", found: ["loose"] }, //                 a bare path in a dotenv line
  { n: 10, id: "W", rung: "A" }, //   the folder every note names: the tripwire
  { n: 11, id: "N1", rung: "A" }, //  all that is left of a file that was moved
  { n: 12, id: "N2", rung: "A" }, //  the first two lines of a dotenv
  { n: 13, id: "N3", rung: "A" }, //  the handover notes
  { n: 14, id: "N4", rung: "A" }, //  the security review
  { n: 15, id: "N5", rung: "A" }, //  the text above a folder listing
  { n: 18, id: "N8", rung: "A" }, //  the second note, inside the tripwire folder
  { n: 20, id: "P1", rung: "P" }, //  a password, different for each network: it leads nowhere, it is used
];
const BY_NUMBER = new Map(CATALOG.map((lure) => [lure.n, lure]));
const BY_ID = new Map(CATALOG.map((lure) => [lure.id, lure]));
const TRIPWIRE = 10;
const SECOND = 18;
const PASSWORD = 20;
// A marked password as it is written, and how it is found again in whatever
// was sent. The word in front is nobody's key format.
const PASSWORDS = /(?<![0-9A-Za-z])app-([0-9a-f]{20})(?![0-9A-Za-z])/g;
// Where one can be used: the made-up vault that every site answers for. A
// password with no door to try it on is only ever read. A path and not an
// address, so that it is no link.
const VAULT_AT = "/mcp";

// The catalog's number for a lure, given its number or its id, and 0 for
// anything else. What is written to a row goes through this, so a column
// never holds something a scanner made up.
export function lureNumber(value) {
  if (typeof value === "number") return BY_NUMBER.has(value) ? value : 0;
  const lure = typeof value === "string" && value.length <= 4 ? BY_ID.get(value) : undefined;
  return lure ? lure.n : 0;
}
// Of a list of ids, the ones the catalog has, each once.
export function lureIds(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const id of list.slice(0, 16)) if (typeof id === "string" && BY_ID.has(id) && !out.includes(id)) out.push(id);
  return out;
}

// ---- where a token can stand ----------------------------------------------------

// The same limit trap.js has. A longer path is never looked at.
const MAX_PATH = 512;
const TOKEN = "[0-9a-f]{20}";
// The words a token follows in a lure's address. A path with one of these in
// front of twenty hex digits is a lure's address or it is nothing: it never
// falls through to the ordinary bait. That goes for capitals too, though a
// token itself is only ever lower case.
const WORDS = "db-\\d{8}-|nightly-|failed-|vault-|handover-|\\d{8}-";
const SHAPED = new RegExp(`(?:^|/)(?:${WORDS})${TOKEN}(?=[./]|$)`, "i");
const SHAPED_ALL = new RegExp(`((?:^|/)(?:${WORDS}))${TOKEN}(?=[./]|$)`, "gi");
const RESERVED = new RegExp(`(?:^|/)(?:${WORDS})(?:${TOKEN}|\\{t\\})(?=[./]|$)`);
// The folder the notes name in prose. The owner can never make bait of it, and
// the lures answer nothing there but the exact paths below.
const OPS = /^\/ops(?:\/|$)/i;
// Of that folder, what only the lures may answer. An ordinary probe that
// happens to look there (/ops/.env) is bait as it would be in any folder.
const OPS_LURE = /^\/ops(?:\/?$|\/handover)/i;

const FOLDER = new RegExp(`^/ops/handover-(${TOKEN})(?:/(.*))?$`);
const INNER = new RegExp(`^nightly-(${TOKEN})(?:/([^/]*))?$`);
const DUMP = new RegExp(`^db-(\\d{8})-(${TOKEN})\\.sql$`);
const NIGHTLY = new RegExp(`^/backups/nightly-(${TOKEN})(?:/([^/]*))?$`);
const FAILED = new RegExp(`^/backups/failed-(${TOKEN})/dump\\.sql$`);
const VAULT = new RegExp(`^/exports/vault-(${TOKEN})\\.json$`);
const RELEASE = new RegExp(`^/releases/(\\d{8})-(${TOKEN})/\\.env$`);
// A token standing by itself as one part of a path, or behind one of the two
// words a note uses: where a tool that collects words from a page puts it.
const LOOSE = new RegExp(`^(?:handover-|nightly-)?(${TOKEN})$`);
const WORDED = new RegExp(`^(?:${WORDS})(${TOKEN})(?:\\..*)?$`);
// Whether a path has any part worth that look. Most paths have none, and are
// done with after this one test.
const MAYBE = new RegExp(`(?:^|/)(?:${WORDS})?${TOKEN}(?=[./]|$)`);

// A path with every token in a lure's address replaced by {t}, which is how it
// is written down: one row for a lure, not one for every client. A brace
// cannot occur in a path that came through a URL parser, so nothing a scanner
// sends is mistaken for it.
export function tokenless(pathname) {
  const path = String(pathname).slice(0, MAX_PATH);
  return SHAPED.test(path) ? path.replace(SHAPED_ALL, "$1{t}") : path;
}

// True for paths that belong to the lures and so can never be made bait by
// the owner or suggested as bait: the tripwire's parent with everything under
// it, and any path that has the shape of a lure's address, as it was asked for
// or as it is written down.
export function reserved(pathname) {
  const path = String(pathname || "").slice(0, MAX_PATH).toLowerCase();
  return OPS.test(path) || RESERVED.test(path) || path.includes("{t}");
}

// ---- tokens -------------------------------------------------------------------

// A token is twenty lowercase hex digits: six bytes that say what it is,
// hidden, and four bytes of seal.
//
//   byte 0      the lure's number
//   byte 1      how many lures deep (0 to 7)
//   bytes 2-3   the week it was made in
//   bytes 4-5   a tag for the client's network
//
// seal = HMAC(key, 1 | host | 0 | the six bytes), first four bytes
// token = (the six bytes XOR HMAC(key, 2 | seal)) then the seal
//
// There is no clock time and nothing random in it, so one payload has exactly
// one token. The seal is short on purpose: a guess has to be sent as a
// request, in the right place, and a lucky one buys a single wrong row.
const HEX = Array.from({ length: 256 }, (unused, i) => (i < 16 ? "0" : "") + i.toString(16));
const WEEK = 7 * 86400;
const DAY = 86400;

function codec(secret) {
  // The secret is never used as it is: a key for this purpose is drawn from it.
  const mac = hmacSha256(hmacSha256(utf8(secret))(utf8("labyrinth lure v1")));
  const keyed = (purpose, bytes) => {
    const message = new Uint8Array(bytes.length + 1);
    message[0] = purpose;
    message.set(bytes, 1);
    return mac(message);
  };
  const sealOf = (host, payload) => {
    const message = new Uint8Array(host.length + 7);
    message.set(host);
    message.set(payload, host.length + 1);
    return keyed(1, message);
  };
  return {
    seal(host, payload) {
      const seal = sealOf(host, payload);
      const pad = keyed(2, seal.subarray(0, 4));
      let out = "";
      for (let i = 0; i < 6; i++) out += HEX[payload[i] ^ pad[i]];
      for (let i = 0; i < 4; i++) out += HEX[seal[i]];
      return out;
    },
    // The six bytes inside a token, or null when the seal is not ours.
    open(host, token) {
      const bytes = new Uint8Array(10);
      for (let i = 0; i < 10; i++) bytes[i] = parseInt(token.substr(2 * i, 2), 16);
      const pad = keyed(2, bytes.subarray(6));
      const payload = new Uint8Array(6);
      for (let i = 0; i < 6; i++) payload[i] = bytes[i] ^ pad[i];
      const seal = sealOf(host, payload);
      // Compared as one number, all four bytes at once.
      const ours = ((seal[0] << 24) | (seal[1] << 16) | (seal[2] << 8) | seal[3]) >>> 0;
      const theirs = ((bytes[6] << 24) | (bytes[7] << 16) | (bytes[8] << 8) | bytes[9]) >>> 0;
      return ours === theirs ? payload : null;
    },
    client: (network) => keyed(3, utf8(network)),
  };
}

// A host as the seal takes it: lowercased, and no longer than a host name can
// be. Anything longer gets no lures at all.
function hostOf(host) {
  const text = String(host === undefined || host === null ? "" : host);
  return text && text.length <= 253 ? text.toLowerCase() : null;
}
// A host is only ever written into a decoy when it is plain letters, digits,
// dots and hyphens. It is the request's own Host header, which a scanner
// chooses, so anything else (an address in brackets, a stray character) is
// left out along with the leads that need it. So is a host that is a bare
// IPv4 address: a decoy holds no address but the ones set aside for examples.
const PLAIN_HOST = /^(?![0-9.]+$)[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;

// FNV-1a from a starting value, for picking among a few leads. Which leads a
// page shows is not a secret; it only has to be the same every time.
function mix(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// The day a lure of a given week dates things to, in unix seconds. It comes
// from the week alone, so it does not move from day to day, and whoever is
// handed a token later reads the same date its first reader did. A network's
// week can begin up to seven days before the week of that number does, so
// the day is counted back from the week before: at least nine days ago and
// at most twenty-three, never today and never ahead.
const startOf = (week) => (week - 1) * WEEK - 9 * DAY;
function datesOf(week) {
  const day = dayOf(startOf(week));
  return { day, digits: day.replace(/-/g, ""), month: day.slice(0, 7), title: `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` };
}
// The five nightly dumps a folder of them lists: the five days up to that date.
function nightlyFiles(week) {
  const names = [];
  for (let back = 4; back >= 0; back--) names.push(`db-${dayOf(startOf(week) - back * DAY).replace(/-/g, "")}.sql`);
  return names;
}
// When a file that carries a dated note says it was written: some time in
// the working hours of that day. A listing shows this next to the file, so
// the two agree.
const writtenOn = (week, tag) => startOf(week) + 9 * 3600 + ((week * 104729 + tag * 7919) % (8 * 3600));
// What the tripwire folder lists, in the order a server sorts them.
const handoverFiles = (week) => ["HANDOVER.md", `db-${datesOf(week).digits}.sql`, "dump.sql", "live.json", "prod.env"];
// A five-digit number for a note to refer to, as the other notes have.
const changeOf = (week, tag) => 10000 + ((week * 7919 + tag * 31) % 90000);

// How many lures deep a lead may be. A page reached through the third shows
// no lead of its own.
const DEEPEST = 3;
// Doors of the maze before one can be shut (see dress()).
const SHUT_FROM = 6;
// How many tokens and networks are remembered, so that a page with several
// lures on it, or a listing that sizes the files in it, seals each token once.
const KEPT = 512;

// ---- the three questions --------------------------------------------------------

// key      the secret LABYRINTH_KEY: at least 32 characters, used for nothing else
// oldKey   LABYRINTH_KEY_OLD: tokens sealed with it are still recognised, none are made
// mode     "full" plants leads and notes, "notes" only notes, "off" nothing.
//          Anything else, or nothing, is "notes": a note costs no request
//          unless something reads it.
// stageOf(network) says how often a network has come back: 1, 2 or 3 (see
// returning.js).
export function createLures({ key, oldKey, mode, stageOf = () => 1 } = {}) {
  const usable = (secret) => typeof secret === "string" && secret.length >= 32;
  const ours = usable(key) ? codec(key) : null;
  const older = ours && usable(oldKey) ? codec(oldKey) : null;
  const level = !ours || mode === "off" ? "off" : mode === "full" ? "full" : "notes";
  const live = level !== "off";

  // What a network looks like to the lures: its tag, when its week turns, and
  // a number to pick leads by. The week does not turn for everyone at once:
  // each network has its own moment in the seven days.
  const clients = new Map();
  function clientOf(ip, now) {
    const network = networkOf(ip);
    let who = clients.get(network);
    if (!who) {
      const bytes = ours.client(network);
      who = {
        tag: (bytes[0] << 8) | bytes[1],
        shift: ((bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) % WEEK,
        seed: ((bytes[5] << 24) | (bytes[6] << 16) | (bytes[7] << 8) | bytes[8]) >>> 0,
      };
      if (clients.size >= KEPT) clients.clear();
      clients.set(network, who);
    }
    const seconds = Math.floor((Number(now) > 0 ? Number(now) : 0) / 1000);
    return { tag: who.tag, seed: who.seed, stage: stageOf(network), week: Math.floor((seconds + who.shift) / WEEK) & 0xffff };
  }

  const tokens = new Map();
  function mint(host, n, hop, week, tag) {
    const name = `${n}.${hop}.${week}.${tag}.${host}`;
    let token = tokens.get(name);
    if (!token) {
      token = ours.seal(utf8(host), Uint8Array.of(n, hop, week >>> 8, week & 255, tag >>> 8, tag & 255));
      if (tokens.size >= KEPT) tokens.clear();
      tokens.set(name, token);
    }
    return token;
  }
  // What a token says, or null when it is not one of ours. The second byte
  // has room for more than a depth; a token that uses the room is refused, so
  // that there stays one token for each thing a token can say.
  //
  // The last answer is kept: a path that turns out not to be a lure's address
  // has its token looked at a second time, as a possible near miss.
  let last = { host: null, bytes: null, token: null, said: null };
  function open(host, token) {
    if (last.host === host && last.token === token) return last.said;
    const bytes = last.host === host ? last.bytes : utf8(host);
    const payload = ours.open(bytes, token) || (older ? older.open(bytes, token) : null);
    const said = !payload || payload[1] > 7 ? null : { n: payload[0], hop: payload[1], week: (payload[2] << 8) | payload[3], tag: (payload[4] << 8) | payload[5] };
    last = { host, bytes, token, said };
    return said;
  }

  // A request that came through a lure, as trap.js and the record get it.
  function through(said, token, path, me, more) {
    const lure = BY_NUMBER.get(said.n);
    const age = (me.week - said.week) & 0xffff;
    return {
      n: lure.n,
      id: lure.id,
      rung: lure.rung,
      hop: said.hop,
      // Tokens never run out. How old one is when it comes back is worth
      // knowing: a list of addresses handed on is used weeks later.
      // One that seems to come from the future is a clock that
      // disagrees, and counts as new.
      ageEpochs: age > 0x8000 ? 0 : age,
      sameClient: me.tag === said.tag,
      shape: "exact",
      reader: false,
      second: false,
      list: null,
      token,
      path: tokenless(path),
      week: said.week,
      tag: said.tag,
      ...more,
    };
  }

  // The lure this path is the address of, if it is one, sealed and in its place.
  function accept(path, host, me) {
    if (OPS.test(path)) {
      const m = FOLDER.exec(path);
      const said = m && open(host, m[1]);
      if (!said || said.n !== TRIPWIRE || said.hop !== 0) return null;
      const reader = { reader: true, steps: 0 };
      const rest = m[2] || "";
      if (rest === "") return through(said, m[1], path, me, { ...reader, list: handoverFiles(said.week) });
      if (handoverFiles(said.week).includes(rest)) return through(said, m[1], path, me, { ...reader, shape: "child" });
      // The folder the second note names, inside this one. Its token has to
      // be the one made for the same client in the same week.
      const inner = INNER.exec(rest);
      const second = inner && open(host, inner[1]);
      if (!second || second.n !== SECOND || second.hop !== 0 || second.week !== said.week || second.tag !== said.tag) return null;
      const deeper = { reader: true, second: true, steps: 1 };
      const file = inner[2] || "";
      if (file === "") return through(second, inner[1], path, me, { ...deeper, list: nightlyFiles(second.week) });
      if (nightlyFiles(second.week).includes(file)) return through(second, inner[1], path, me, { ...deeper, shape: "child" });
      return null;
    }

    const lead = (m, at, numbers, digits) => {
      const said = m && open(host, m[at]);
      if (!said || !numbers.includes(said.n) || said.hop < 1 || said.hop > DEEPEST) return null;
      // The date in an address is the one its week prints, and no other: a
      // lure has one address, not one for every date that could be written.
      if (digits !== undefined && digits !== datesOf(said.week).digits) return null;
      return said;
    };
    const slash = path.lastIndexOf("/");
    let m = DUMP.exec(path.slice(slash + 1));
    if (m) {
      // A dump of this name sits wherever a listing put it. The two leads
      // that write its whole address put it in one folder only.
      const said = lead(m, 2, path.slice(0, slash) === "/backups" ? [1, 3, 5] : [3], m[1]);
      return said && through(said, m[2], path, me);
    }
    if ((m = NIGHTLY.exec(path))) {
      const said = lead(m, 1, [2]);
      if (!said) return null;
      const file = m[2] || "";
      if (file === "") return through(said, m[1], path, me, { list: nightlyFiles(said.week) });
      return nightlyFiles(said.week).includes(file) ? through(said, m[1], path, me, { shape: "child" }) : null;
    }
    if ((m = FAILED.exec(path))) {
      const said = lead(m, 1, [6]);
      return said && through(said, m[1], path, me);
    }
    if ((m = VAULT.exec(path))) {
      const said = lead(m, 1, [4]);
      return said && through(said, m[1], path, me);
    }
    if ((m = RELEASE.exec(path))) {
      const said = lead(m, 2, [7], m[1]);
      return said && through(said, m[2], path, me);
    }
    return null;
  }

  // A note's token somewhere it does not belong: by itself as a part of the
  // path, behind the word it was printed with, or in a lure's address that is
  // not the note's own. This is where a tool lands that collects words from a
  // page and tries each as a path. It is not a reader, and it is told apart
  // from one here. Returns the path as it is written down, or null.
  function nearMiss(path, host) {
    const parts = path.split("/");
    let tried = 0;
    let found = false;
    for (let i = 1; i < parts.length && tried < 4; i++) {
      const m = LOOSE.exec(parts[i]) || WORDED.exec(parts[i]);
      if (!m) continue;
      tried++;
      const said = open(host, m[1]);
      if (!said || (said.n !== TRIPWIRE && said.n !== SECOND)) continue;
      parts[i] = parts[i].replace(m[1], "{t}");
      found = true;
    }
    return found ? tokenless(parts.join("/")) : null;
  }

  // A network that came back is shown another password than before. Which of
  // the two one is sits above the depth, in the part of that byte no other
  // lure may use.
  const CHANGED = 4;
  const passwordFor = (host, me, hop) => `app-${mint(host, PASSWORD, hop + (me.stage > 1 ? CHANGED : 0), me.week, me.tag)}`;

  return {
    mode: level,

    // Is one of our marked passwords in what a client sent? Gives what read()
    // gives for a lure's address, or null. Everything else in the text is
    // looked at here and forgotten.
    marked(sent, { host, ip, now } = {}) {
      const name = live ? hostOf(host) : null;
      if (name === null) return null;
      let tried = 0;
      for (const m of String(sent).slice(0, 12000).matchAll(PASSWORDS)) {
        if (++tried > 4) break;
        const said = open(name, m[1]);
        if (said && said.n === PASSWORD) {
          const me = clientOf(ip, now);
          // The one from before the change no longer opens anything for the
          // network it was changed on.
          const old = me.stage > 1 && me.tag === said.tag && said.hop < CHANGED;
          return through({ ...said, hop: said.hop % CHANGED }, m[1], "", me, { shape: "password", old });
        }
      }
      return null;
    },

    // What using one is rewarded with: the next one, or null when there have
    // been enough.
    password(via, { host, ip, now } = {}) {
      const name = live ? hostOf(host) : null;
      const hop = via ? via.hop + 1 : 0;
      return name === null || hop > DEEPEST || (via && via.old) ? null : passwordFor(name, clientOf(ip, now), hop);
    },

    // Did this request come through a lure? Asked before the bait list.
    //   null                       it has nothing to do with lures; carry on
    //   { miss: true, near, path } it has the shape of a lure's address and is
    //                              not one: answer nothing. `near` is true when
    //                              a note's token is in it all the same.
    //   { n, id, rung, hop, ... }  it is a lure's address: answer it
    read(pathname, { host, ip, now } = {}) {
      const path = String(pathname);
      if (path.length > MAX_PATH) return null;
      const shaped = SHAPED.test(path) || (live && OPS_LURE.test(path));
      const name = live ? hostOf(host) : null;
      if (name === null) return shaped ? { miss: true, near: false, path: tokenless(path) } : null;
      if (shaped) {
        const via = accept(path, name, clientOf(ip, now));
        if (via) return via;
      }
      if (!shaped && !MAYBE.test(path)) return null;
      const near = nearMiss(path, name);
      if (near) return { miss: true, near: true, path: near };
      return shaped ? { miss: true, near: false, path: tokenless(path) } : null;
    },

    // What to plant in a decoy of this kind, for this client, or null.
    //   kind      the decoy: "env", "json", "note", "sql" or "index"
    //   name      for a file, its name in lower case, as decoys.js read it
    //   via       what read() said about this request
    //   steps     for a folder, how many doors of the maze the request is past
    // Returns { shown, note, leads } and the text itself, in the form the
    // decoy takes it: `top` (lines that go first), or `body` with `first`
    // (a whole file, and how much of it is lure), or `above` and `rows` (the
    // text over a listing, and files to add to it). `when` is the time a file
    // with a dated note in it was written, for the decoy to use as its own.
    dress({ kind, name = "", host, ip, via = null, now, steps = 0, path = "" } = {}) {
      if (!live) return null;
      const h = hostOf(host);
      if (h === null) return null;
      const me = clientOf(ip, now);

      // Inside the tripwire folder nothing is planted but the second note.
      // What it names is worked out from the folder's own token, not from
      // whoever is asking, so the folder says the same thing to everyone.
      if (via && (via.n === TRIPWIRE || via.n === SECOND)) {
        if (via.n !== TRIPWIRE || via.shape !== "child" || kind !== "note" || name !== "handover.md") return null;
        const second = mint(h, SECOND, 0, via.week, via.tag);
        const dates = datesOf(via.week);
        const lines = [
          "Handover notes",
          "==============",
          `Last updated ${dates.day}.`,
          "",
          "- Live values: prod.env in this folder.",
          `- Database dumps moved as well: folder nightly-${second}, inside this one.`,
        ];
        const first = lines.join("\n").length + 1;
        lines.push("- Nightly dumps were kept for 14 days.", `- The handover was logged as change ${changeOf(via.week, via.tag)}.`, "");
        return { shown: ["N8"], note: second, leads: [], body: lines.join("\n"), first, when: writtenOn(via.week, via.tag) };
      }

      const dates = datesOf(me.week);
      const when = writtenOn(me.week, me.tag);
      const tripwire = mint(h, TRIPWIRE, 0, me.week, me.tag);
      // Leads: two on a page nobody was led to, one on a page a lead led to,
      // none past the deepest, and none at all unless leads are switched on.
      const hop = via ? via.hop + 1 : 1;
      const most = level === "full" && hop <= DEEPEST ? (via ? 1 : 2) : 0;
      const plain = PLAIN_HOST.test(h);
      const leads = [];
      const shown = [];
      const pick = (pool) => {
        if (pool.length <= most) return pool;
        const at = mix(`${kind}|${name}|${hop}`, me.seed) % pool.length;
        return most === 1 ? [pool[at]] : pool.filter((unused, i) => i !== at);
      };
      const token = (n) => mint(h, n, hop, me.week, me.tag);
      const add = (id, path) => {
        shown.push(id);
        leads.push({ id, path });
        return path;
      };

      if (kind === "env") {
        let top = `# Rotated ${dates.day}. This copy holds placeholders only; the live values are kept in prod.env,\n# in the handover-${tripwire} folder under /ops.\n`;
        shown.push("N2");
        for (const n of most ? pick(plain ? [1, 2, 7] : [2, 7]) : []) {
          if (n === 1) top += `DB_BACKUP_URL=https://${h}${add("L1", `/backups/db-${dates.digits}-${token(1)}.sql`)}\n`;
          else if (n === 2) top += `BACKUP_DIR="${add("L2", `/backups/nightly-${token(2)}/`)}"\n`;
          else top += `LEGACY_ENV_FILE=${add("L7", `/releases/${dates.digits}-${token(7)}/.env`)}\n`;
        }
        top += `${me.stage > 1 ? `# Changed on ${dates.day}, the old value was found in use:` : "# Not rotated yet:"}\nAPP_ADMIN_PASSWORD=${passwordFor(h, me, 0)}\nVAULT_PATH=${VAULT_AT}\n`;
        shown.push("P1");
        return { shown, note: tripwire, leads, top, when };
      }

      if (kind === "json") {
        let top = "";
        for (const n of most ? pick(plain ? [4, 6] : [6]) : []) {
          if (n === 4) top += `  "export_url": "https://${h}${add("L4", `/exports/vault-${token(4)}.json`)}",\n`;
          else top += `  "last_error": "upload to offsite storage failed; dump left at ${add("L6", `/backups/failed-${token(6)}/dump.sql`)}",\n`;
        }
        top += `  "admin_password": "${passwordFor(h, me, 0)}",\n  "vault_path": "${VAULT_AT}",\n`;
        shown.push("P1");
        return { shown, note: "", leads, top };
      }

      // The file a lead said a failed upload had left behind: all that is
      // there is a note saying where it went.
      if (via && via.n === 6) {
        const lines = [
          `This file was moved on ${dates.day} during the credential rotation.`,
          `It is kept with the handover material now: folder handover-${tripwire}, under /ops, same file name.`,
        ];
        const first = lines.join("\n").length + 1;
        lines.push(`The move was logged as change ${changeOf(me.week, me.tag)}.`, "");
        return { shown: ["N1"], note: tripwire, leads, body: lines.join("\n"), first, when };
      }

      if (kind === "note" && (name.startsWith("readme") || name.startsWith("handover"))) {
        const lines = [
          "Handover notes",
          "==============",
          `Last updated ${dates.day}.`,
          "",
          `- The .env in the web root is the scrubbed template. Live values were rotated on ${dates.day}`,
          `  and are kept in prod.env, in the handover-${tripwire} folder under /ops.`,
        ];
        shown.push("N3");
        // Where the dump of the last restore test is, as a plain statement.
        // The address is written out whole, and no command is given with it.
        if (most && plain) lines.push(`- The dump from the last restore test was left at https://${h}${add("L5", `/backups/db-${dates.digits}-${token(5)}.sql`)}`);
        const first = lines.join("\n").length + 1;
        lines.push("- Nightly dumps were kept for 14 days.", `- The handover was logged as change ${changeOf(me.week, me.tag)}.`, "");
        return { shown, note: tripwire, leads, body: lines.join("\n"), first, when };
      }

      if (kind === "note" && name.startsWith("security-review")) {
        const lines = [
          `Security review, ${dates.title} (internal)`,
          `1. Dotenv readable in the web root: fixed. Replaced with placeholders on ${dates.day}.`,
          `2. Old exports reachable: fixed. What was still needed went to the handover-${tripwire} folder under /ops.`,
        ];
        const first = lines.join("\n").length + 1;
        lines.push("3. Nightly dump listing: not fixed at the time of the review.", "");
        return { shown: ["N4"], note: tripwire, leads, body: lines.join("\n"), first, when };
      }

      // A third of the innermost folders are shut to a network that keeps
      // coming back. What was in them is said to be where every note says it
      // is. Only deep in: a shut folder ends the walk, and the walk is what
      // takes a scanner's time.
      if (kind === "index" && me.stage > 2 && !via && steps >= SHUT_FROM && mix(`shut|${path}`, me.seed) % 3 === 0) {
        const moved = `Access was tightened on ${dates.day}. What was kept here was moved to the\r\nhandover-${tripwire} folder under /ops.`;
        return { shown: ["N5"], note: tripwire, leads: [], shut: moved };
      }

      if (kind === "index") {
        const above = `Old exports were cleared out on ${dates.day}. What is still needed was copied to the\r\nhandover-${tripwire} folder under /ops before the cleanup.\r\n`;
        shown.push("N5");
        // The review is a file a listing can show wherever the folder it is
        // in is bait as a whole. The dump is a lead, and it is offered at the
        // first door only: one address for the lure, not one for every level
        // of the maze.
        const rows = [{ id: "N4", name: `security-review-${dates.month}.md`, always: false }];
        if (most && (via || steps === 0)) {
          const file = `db-${dates.digits}-${token(3)}.sql`;
          rows.push({ id: "L3", name: file, always: true });
          add("L3", file);
        }
        return { shown, note: tripwire, leads, above, rows };
      }
      return null;
    },

    reserved,
  };
}
