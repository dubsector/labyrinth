// How one installation answers. This code is public, so whatever it always does the same
// is a sign to look for: a wait of exactly so many seconds, or a set of headers that no
// other program sends. What is here comes from the installation's own secret and the name
// that is asked, so that no two answer alike and nobody can work out from the code how one
// of them does.
//
// Waits: the pacing (pacing.js) and the modules (maze.js) say how long an answer should
// take. What it takes is up to three tenths more or less, most of it settled by the address
// and the rest by chance, and as much on average. It is never more than this visitor
// is known to wait for. What is learned goes by what was meant.
//
// A HEAD is held for a moment too, as looking a file up takes some time.
import { hmac, utf8 } from "./hmac.js";
import { writerOf } from "./markup.js";

export const SPREAD = 0.3;
// Where there is no room above, as at the longest wait allowed.
const BELOW = 0.18;
const HEAD_MS = [90, 640];

const pick = (list, unit) => list[Math.min(list.length - 1, Math.floor(unit * list.length))];
// None of these lets anybody in between keep an answer: what is in it can be one visitor's own.
const PAGE_KEEP = ["no-store", "no-cache", "private, no-cache", "no-store, no-cache, must-revalidate", "private, max-age=0", "no-cache, private", "max-age=0, private, must-revalidate", "no-cache, no-store, max-age=0, must-revalidate"];
const FILE_KEEP = ["no-cache", "private", "private, max-age=0", "max-age=0, must-revalidate", "private, no-cache", "no-store"];
const API_KEEP = ["no-store", "no-cache", "private, no-store", "no-cache, private", "max-age=0, private, must-revalidate", "no-store, max-age=0"];
const ROBOTS = ["noindex", "noindex, nofollow", "none", "noindex, nofollow, noarchive", "nofollow, noindex", "noindex, noarchive"];
const REQUEST_ID = ["x-request-id", "x-correlation-id", "x-trace-id", "request-id", ""];
// What a file says of itself, as the usual web servers do it.
const STAMP = ["nginx", "apache", "date", "plain"];
// How a program lays out its JSON.
const INDENT = [0, 0, 2, 4, "\t"];
// What the decoys are written with, and nothing else is.
const OURS = /^[[{]\n [^ ]/;
// Things a page of ours has no use for anyway, named one by one.
const POLICY = ["base-uri 'none'", "img-src 'none'", "object-src 'none'", "frame-ancestors 'none'", "connect-src 'none'", "font-src 'none'"];

const MOST = 500;
const known = new Map();
let knownFor = "";

// `secret` is the installation's own, and "" where it has none: then only the name counts.
// `home` is the site the name belongs to: one program writes the JSON on all of its names.
export function mannerOf(secret, hostname, home = hostname) {
  const host = String(hostname).toLowerCase();
  if (knownFor !== secret || known.size > MOST) {
    known.clear();
    knownFor = secret;
  }
  if (!known.has(host)) known.set(host, made(secret, host, String(home).toLowerCase()));
  return known.get(host);
}

function made(secret, host, home) {
  const draw = (about, name = host) => hmac(secret || "labyrinth", utf8(`manner|${name}|${about}`));
  // Numbers from 0 up to 1 that go with a word, always the same ones.
  const units = (about, name) => {
    const b = draw(about, name);
    return Array.from({ length: 8 }, (_, i) => ((b[4 * i] << 24) | (b[4 * i + 1] << 16) | (b[4 * i + 2] << 8) | b[4 * i + 3]) >>> 0).map((n) => n / 2 ** 32);
  };
  const [a, b, c, d, e, f] = units("headers");
  const order = units("policy");
  const extra = POLICY.map((text, i) => ({ text, at: order[i] })).filter((one) => one.at < 0.5).sort((x, y) => x.at - y.at).map((one) => one.text);
  const page = pick(PAGE_KEEP, a);
  const file = pick(FILE_KEEP, b);
  const api = pick(API_KEEP, c);
  const robots = pick(ROBOTS, d);
  const stamp = pick(STAMP, e);
  const idName = pick(REQUEST_ID, f);
  const sniff = order[6] < 0.5;
  const varies = order[7] < 0.5;
  const indent = pick(INDENT, units("layout", home)[0]);

  return {
    // What it says to search engines, on every answer of a made-up company.
    robots,
    // How long an answer takes that should take `ms`: at least `least` and at most `most`.
    time(ms, path, { least = 0, most = Infinity, random = Math.random } = {}) {
      const top = Math.max(Math.min(ms * (1 + SPREAD), most), least);
      const low = Math.max(least, Math.min(top, Math.min(ms, most) * (1 - BELOW), Math.max(ms * (1 - SPREAD), 2 * ms - top)));
      return Math.round(low + (top - low) * (0.75 * units(`time|${path}`)[0] + 0.25 * random()));
    },
    head: (path, random = Math.random) => Math.round(HEAD_MS[0] + (HEAD_MS[1] - HEAD_MS[0]) * (0.6 * units(`time|${path}`)[1] + 0.4 * random())),
    // The JSON of an answer the way this installation writes it. Files that a tool wrote keep its way.
    layout: (body) => (OURS.test(body) ? `${JSON.stringify(JSON.parse(body), null, indent)}${body.endsWith("\n") && indent !== 0 ? "\n" : ""}` : body),
    // A page of the made-up company, written the way this installation writes them (markup.js).
    page: writerOf((about) => units(`page ${about}`, home)),
    // What the trap sets for all of its answers, made this installation's own. What a decoy
    // sets by itself (`own`, in small letters) stays as it is.
    //   is: "page", "file" or "api"; php: the version that an old server names, or ""; body: its bytes.
    //   when: the second a file was written, where that is known.
    //   relayed: where another web server passes it on, which may hold a slow answer back to compress it.
    dress(headers, { is, own = {}, php = "", path, body, when = 0, now = Date.now(), relayed = false }) {
      const set = (name, value) => {
        if (Object.hasOwn(own, name)) return;
        if (value) headers[name] = value;
        else delete headers[name];
      };
      const keep = is === "page" ? page : is === "api" ? api : file;
      set("cache-control", relayed ? `${keep}, no-transform` : keep);
      if (headers["x-robots-tag"]) set("x-robots-tag", is === "page" ? robots : "");
      if (is !== "page" && !sniff) set("x-content-type-options", "");
      if (is === "page" && headers["content-security-policy"] && !Object.hasOwn(own, "content-security-policy")) {
        const had = headers["content-security-policy"];
        const more = extra.filter((text) => !had.includes(text.split(" ")[0]));
        const at = had.lastIndexOf("sandbox");
        headers["content-security-policy"] = `${had.slice(0, at)}${more.map((text) => `${text}; `).join("")}${had.slice(at)}`;
      }
      if (php) set("x-powered-by", `PHP/${php}`);
      if (is === "api") {
        if (idName) set(idName, hexed(draw(`id|${now}|${Math.random()}`), idName === "x-trace-id" ? 16 : 8));
        if (varies) set("vary", "Origin");
      }
      if (is === "file" && stamp !== "plain" && body) stampOf(headers, own, { stamp, body, when, now, unit: units(`file|${path}`) });
    },
  };
}

const hexed = (bytes, count) => Array.from(bytes.subarray(0, count), (b) => b.toString(16).padStart(2, "0")).join("");
const DAY = 86400000;
// When a file was last written, and the mark that goes with it. A file that names a moment
// was written at the last one it names, as anything else could not be true, and one that
// only names a day at some time of that day.
const MOMENT = /\b(20\d\d-[01]\d-[0-3]\d)(?!\d)(?:(?:T| at |\s{1,3})(\d{1,2}:\d\d:\d\d))?/g;
function stampOf(headers, own, { stamp, body, when, now, unit }) {
  if (Object.hasOwn(own, "last-modified") || Object.hasOwn(own, "etag")) return;
  let day = 0;
  let exact = when > 1e9 && when * 1000 <= now ? when * 1000 : 0;
  if (!exact && body.length <= 65536) {
    let text = "";
    for (let i = 0; i < body.length; i += 4096) text += String.fromCharCode(...body.subarray(i, i + 4096));
    for (const [, date, clock] of text.matchAll(MOMENT)) {
      const at = Date.parse(date);
      if (at > day && at <= now) day = at;
      const moment = clock ? Date.parse(`${date}T${clock.padStart(8, "0")}Z`) : 0;
      if (moment > exact && moment <= now) exact = moment;
    }
    // A day later than any moment in it: the moment is of something else.
    if (day > exact) exact = 0;
  }
  // Counted from the start of the year, so that it stays what it was.
  if (!exact && !day) day = Date.UTC(new Date(now).getUTCFullYear() - 1, 0, 1) + Math.floor(unit[0] * 360) * DAY;
  let at = exact || day + Math.floor(unit[1] * 86400) * 1000;
  if (at > now) at = day;
  headers["last-modified"] = new Date(at).toUTCString();
  if (stamp === "nginx") headers.etag = `"${(at / 1000).toString(16)}-${body.length.toString(16)}"`;
  if (stamp === "apache") headers.etag = `"${body.length.toString(16)}-${(at * 1000).toString(16)}"`;
}
