// How fast something acts on what it reads. A program uses a password in the second
// it was shown it. A person or a language model has to read first, and never takes
// the same time twice. Whoever collects and sells comes back days later, or somebody
// else does.
//
// Everything here is worked out from recorded rows. A row is written when its answer
// has ended and says how long that took, so the time Labyrinth made a bot wait is
// never counted as its own. The clock of the records has whole seconds only.
import { placeName, placeNumber } from "./planted.js";
import { DESCRIPTION_PATHS } from "./api.js";
import { namedIn } from "./trail.js";
import { AS_BROWSER, HAS, LEADS, NOTES } from "./reading.js";
import { oneSite } from "./sites-list.js";
import { clueIn } from "./clues.js";

const num = (v) => Number(v) || 0;
const text = (v) => (v === undefined || v === null ? "" : String(v));
const AT_ONCE = 5;
const LATER = 3600;
// Fewer than this say nothing.
const FEWEST = 3;
const began = (s) => num(s.t) - num(s.ms) / 1000;

// ---- planted keys that were used ---------------------------------------------------

// The rows that show who was handed the keys these steps used, as a condition for a
// query, or "" when there is nothing to ask. All of it is numbers.
export function handedWhere(steps) {
  const used = steps.filter((s) => num(s.used) > 0 && num(s.from) > 0);
  const each = (key) => [...new Set(used.map((s) => Math.round(num(s[key]))))].slice(0, 40).join(", ");
  return used.length ? `double12 IN (${each("used")}) AND double13 IN (${each("from")})` : "";
}

// The handover folder shows the same key to everyone who has its address (lures.js), so
// whoever opened it at an address made for another network took that key itself.
const SETTINGS = /^\/ops\/handover-\{t\}\/(?:live\.json|prod\.env)$/;
const openedBy = (steps, s, site) => steps.filter((r) => SETTINGS.test(text(r.path)) && !(num(r.flags) & 1) && num(r.net) === num(s.net) && oneSite(text(r.site)) === site && num(r.t) <= num(s.t));

// Every key that was used, once for each place and network it came from, the first
// time: { place, seconds, same, own, asn, org }. seconds is null where nobody was seen
// taking it, same null where the key does not say who was shown it. own: it took the
// key itself, and only the address where it lies was another network's.
export function usesOf(steps, handed = []) {
  const out = new Map();
  for (const s of [...steps].sort((a, b) => began(a) - began(b))) {
    const place = num(s.used);
    if (!placeName(place)) continue;
    const from = num(s.from);
    const site = oneSite(text(s.site));
    const key = `${place}|${from}|${site}`;
    if (out.has(key)) continue;
    const start = began(s);
    // Rows are written when an answer ends, so one that ended in the same second counts.
    const opened = place === placeNumber("handover") && from !== num(s.net) ? openedBy(steps, s, site) : [];
    const own = opened.length > 0;
    const taken = (own ? opened : handed.filter((r) => num(r.place) === place && num(r.net) === from && oneSite(text(r.site)) === site && num(r.t) <= num(s.t))).sort((a, b) => num(b.t) - num(a.t));
    const by = taken.find((r) => num(r.t) <= start + 1) || taken.at(-1);
    out.set(key, { place, same: from ? from === num(s.net) : null, own, seconds: from && by ? Math.max(0, start - num(by.t)) : null, asn: by ? text(by.asn) : "", org: by ? text(by.org) : "" });
  }
  return [...out.values()];
}

const span = (seconds) => {
  const said = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (seconds < 1.5) return "within a second";
  if (seconds < 90) return `${said(Math.round(seconds), "second")} later`;
  if (seconds < 5400) return `${said(Math.round(seconds / 60), "minute")} later`;
  return seconds < 172800 ? `${said(Math.round(seconds / 3600), "hour")} later` : `${said(Math.round(seconds / 86400), "day")} later`;
};
// One of them in words, the part that matters most apart: [strong, rest]. `asn` is the
// network of whoever used it.
export function useInWords(use, { asn = "", nameOf = (r) => r.org } = {}) {
  const name = placeName(use.place);
  const from = `${name[0].toUpperCase()}${name.slice(1)}`;
  if (use.same === null) return ["", from];
  const start = `${from}${use.seconds === null ? "" : `, used ${span(use.seconds)}`}`;
  if (use.own) return ["Passed on", `${start}. It opened the folder itself, at an address that was shown to another network`];
  if (!use.same) return ["Passed on", `${start}. It was shown to ${!use.asn && !use.org ? "another network" : use.asn && use.asn === asn ? "another network of the same provider" : nameOf(use) || "an unknown network"}`];
  if (use.seconds === null) return ["", start];
  return [use.seconds < AT_ONCE ? "Used at once, by a program" : use.seconds > LATER ? "Kept for later" : "", start];
}

// ---- whether it reads -----------------------------------------------------------------------

const HINTED = "followed a hint in the text";
const actionOf = (s) => text(s.sent).split("|")[2] || "";
// What the tests in reading.js came to for one address: { is, lines, reads }. `script`: it
// goes by the name of a program.
export function readsOf(steps, { script = false } = {}) {
  const lines = [];
  const parts = steps.filter((s) => text(s.kind) === "part");
  const pages = steps.filter((s) => num(s.tests) & HAS.parts);
  const shown = parts.filter((s) => Object.values(AS_BROWSER).includes(actionOf(s)));
  if (shown.length) lines.push("Loads pages the way a browser does");
  else if (parts.length) lines.push("Fetches the parts of a page like any other address");
  else if (pages.length >= FEWEST) lines.push(`Never loads what a page needs, seen on ${pages.length} pages`);

  const took = (path) => steps.some((s) => text(s.path).toLowerCase() === path);
  const hinted = steps.some((s) => actionOf(s) === HINTED);
  if (hinted) lines.push("Found a document that is only described in words");
  else if (took(LEADS.text)) lines.push("Takes addresses out of text");
  else if (took(LEADS.link)) lines.push("Follows links only");

  // Two keys, and a third note that says which one is in use. Only for whoever had all three.
  const when = (path) => Math.min(...steps.filter((s) => text(s.path).toLowerCase() === path).map((s) => num(s.t)));
  const tried = steps.filter((s) => [placeNumber("replaced"), placeNumber("current")].includes(num(s.used)));
  const had = Math.max(when(NOTES.old), when(NOTES.now), when(LEADS.read));
  let weighed = false;
  if (tried.length && Math.min(...tried.map((s) => num(s.t))) >= had) {
    weighed = tried.every((s) => num(s.used) === placeNumber("current"));
    lines.push(weighed ? "Of two keys, tried only the one a third note says is in use" : "Tried a key that a note says was replaced");
  }
  // The code that is only described in words, at the sign-in (clues.js). What its first answer was
  // is said again with each that follows, so any of them will do.
  const clues = steps.map((s) => clueIn(actionOf(s))).filter((c) => c !== null);
  const best = clues.find((c) => c.how === "fast") || clues.find((c) => c.how === "open");
  if (best) lines.push(`Worked out the code that is only described in words${best.seconds ? ` in ${best.seconds} seconds. A person needs about ${best.limit * 4} to read the text` : ", in an unknown time"}${best.sample ? ". Its sentences are public, so a program can be made for them" : ""}`);
  else if (clues.some((c) => c.how === "guessed" || c.how === "wrong")) lines.push("Got the code that is only described in words wrong at the first try");
  else if (clues.length) lines.push("Was shown a code that is only described in words, and did not answer");
  const fast = Boolean(best) && best.how === "fast";
  const reads = hinted || weighed || Boolean(best);
  const is = fast ? "Almost certainly an AI" : reads ? (script && !shown.length ? "Most likely an AI agent" : "A person or an AI") : shown.length ? "A real browser" : lines.length ? "A program" : "";
  return { is, lines, reads };
}

// ---- how long it takes to go on ----------------------------------------------------------

// Whether `next` is something that `page` told of.
function follows(page, next) {
  const [method, family] = text(next.sent).split("|");
  if (DESCRIPTION_PATHS.includes(page.path)) return family === "api" || (text(next.kind) === "rest" && !DESCRIPTION_PATHS.includes(next.path));
  if (text(page.kind) === "trail") return namedIn(text(page.path)).includes(text(next.path).toLowerCase());
  return /^\/(login|sso|sso\/login)\/?$/.test(text(page.path)) && text(page.kind) === "login" && method === "POST" && family === "signin";
}
const isPage = (s) => text(s.kind) === "trail" || (text(s.kind) === "login" && !/^POST/.test(text(s.sent))) || DESCRIPTION_PATHS.includes(text(s.path));

// { times, median, least, most, how } of the steps of one address, or null when there
// are too few to say anything. how: "steady", "thinks" or "".
export function paceOf(steps) {
  const all = [...steps].sort((a, b) => began(a) - began(b));
  const gaps = [];
  for (const page of all) {
    if (!isPage(page)) continue;
    const end = num(page.t);
    const next = all.find((s) => s !== page && began(s) >= began(page) && num(s.t) >= end && follows(page, s));
    // Somebody who comes back an hour later did something else in between.
    if (next && began(next) - end < LATER) gaps.push(Math.max(0, began(next) - end));
  }
  if (gaps.length < FEWEST) return null;
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  const [least, most] = [gaps[0], gaps.at(-1)];
  return { times: gaps.length, median, least, most, how: median <= 1 && most <= 3 ? "steady" : median >= 3 && most - least >= 3 && most >= least * 2 ? "thinks" : "" };
}
const short = (s) => (s < 1.5 ? "about a second" : s < 90 ? `${Math.round(s)} seconds` : `${Math.round(s / 60)} minutes`);
export function paceInWords(pace) {
  if (!pace) return "";
  const said = `Goes on ${short(pace.median)} after a page it has to read, ${pace.times} times`;
  if (pace.how === "steady") return `${said}, always as fast`;
  return pace.how === "thinks" ? `${said}, between ${Math.round(pace.least)} and ${Math.round(pace.most)} seconds` : said;
}
