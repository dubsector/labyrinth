// The experiments of the maze: who gets which choice of a place (places.js), and what is
// learned from that. All of it is worked out from what is handed in: nothing here asks for
// the time, throws dice or reads anything, so the same input always gives the same output.
//
// A visitor is a network (networkOf in budget.js). One in ten is left with everything as it
// was, the same networks that the learned waiting leaves alone (isHeldOut in patience.js).
// The next ones are for research and get every choice evenly, for good. All others get the
// choices by today's shares. A choice follows from hashes of the visitor and the place:
// nothing is counted and nothing is stored to pick one.
//
// Words used in all files of the experiments:
//   key      the name of a place with its part, as in "old.wait"
//   group    1 as it was, 2 research, 3 learned, 0 does not count
//   list     the shares of one place, one number for each choice in use, together 1. Its
//            length says how many choices there are, not the catalogue: a release with one
//            more changes nothing until the daily step makes the list longer
//   visitor  12 hex digits, from the salt and the network. It is the only name in the tables
//   day      "2026-12-28", in UTC
//
//   the plan   the field `trials` of KEYS.maze, what serving goes by:
//     { v: 1, salt: "32 hex digits", on: true,
//       texts: false,                  whether lines that Claude wrote are given out. Only `true` is on, and it holds at once, with `was` too
//       asOf: "2026-12-28",            the day whose scores it was made from, or ""
//       research: 2,                   how many networks in 10 are for research, 0 to 3
//       now: { "old.wait": { "*": [0.5, 0.3, 0.2], "Nmap": [0.7, 0.2, 0.1] }, ... },
//                                      "*" is always there. Kinds of bots only in parts with a row.
//                                      For a slot (places.js) it is { v: 1, list: [[0, 0], [7, 0.8, "A line."], ...] } instead: texts.js
//       from: 1798350000000,           milliseconds: until then `was` holds in place of `now` and `research`
//       was: { research: 2, now: {...} } or null,
//       pins: { "old.wait": 1800942000 },   unix seconds, never for a slot. Put back: choice 0 for as long as the entry
//                                      is there. The time is for the plan step, which takes it out
//       kept: { files: { "a1b2c3d4e5f6": 0 }, onward: {}, sent: {}, front: {} },   visitor: choice. Holds with `was` too
//       want: { on: true, research: 2 },   asked for on the page, taken over by the next plan step
//       pressed: { at, why, key } or null }   the last press that held at once: unix seconds, "switch", "back" or "text", and which
//                                      place. If the database did not take it down, the daily work does it (mendPlan). "text" is
//                                      for the lines: with the key of a slot one was taken out, and with "" all were turned off
//     While it is being made ready it is { salt, on: true } and `now` is empty: everybody is group 0.
//
//   the board   KEYS.trials, written by the daily scores step and read by the page. It has no slots:
//     { v: 1, salt, at: unix seconds, day, sums: day,
//       places: { "old.wait": entry, ... },
//       tiles: { mix: { n, from, to } | null, was: { n, from, to } | null, running, won, dropped, visitors } }
//     entry: {
//       state: "quiet" | "taken" | "waiting" | "running" | "paused" | "won" | "ended",
//       ending: "" | "same" | "unclear" | "fewer",   only with "ended"
//       since: day,            the first day that counts for the verdict, "" while it does not run
//       held: 0,               how many days since then everybody got it as it was, by an "Off" or "Put back", or as it was paused. They do not count
//       looks: 3,              weekly looks so far
//       lead: 2 | null,        the choice that is ahead, and once it won, the winner
//       sure: 0.87 | null,     how likely the lead is the best, 0 to 1
//       low: [0, 0, 1],        for each choice, at how many looks running it was under TRIALS.drop. As long as the list
//       lost: 0,               at how many looks running another choice was ahead of a confirmed winner
//       dropped: [1],          choices that only research still gets
//       wonDay: day | null, confirmed: day | null,
//       from: "map.lead" | null,   the place it was taken over from
//       uneven: false,         the research visitors do not split evenly, so there is no verdict
//       perDay: 98,            new visitors a day at this place
//       cv: 2.4 | null,        how uneven their times are, from 100 visitors on
//       visitors: 812,         how many count since `since`
//       next: { "*": [...], "Nmap": [...] } | null,   the lists for the next plan
//       gain: { from: 0.05, to: 0.6 } | null,         parts of 1: from 5 to 60 in 100 longer
//       choices: [{ n, whole, each, onward, share }] }   visitors, milliseconds in the whole maze for one,
//                              milliseconds for a request, 0 to 1 who went on to another module, share for the learned group
import { networkOf } from "./budget.js";
import { hmacSha256, sha256, utf8 } from "./hmac.js";
import { hashUnit } from "./pacing.js";
import { PARTS, PLACES, ROWLESS, WAYS, placeOf } from "./places.js";
import { TEXTS, chanceOfText, dayNo, safeText, sharesIn, textFor } from "./texts.js";

export const TRIALS = {
  atOnce: 3, turnDays: 3, //                              places that run at once; days until a place goes by its own visitors
  asItWas: 0.1, research: 2, researchMost: 3, //          of 10; the first is PATIENCE.holdout
  floor: 0.1, best: 0.7, half: 14, windowDays: 89, //     shares; days
  least: 30, prior: 30, kinds: 40,
  capMs: 600000, quiet: 5, backDays: 31, //               ms; visitors a day; days written down before the start
  lookDays: 7, won: 0.995, wonLeast: 50, drop: 0.002, dropLooks: 2, dropLeast: 60, keepChoices: 2,
  confirmDays: 28, confirm: 0.9, lostLooks: 2, endDays: 90, same: 0.25, leaning: 0.9,
  doorLeast: 200, doorDoubt: 0.7, doorSure: 0.975, //     at a door: visitors for each choice, how likely fewer go on
  uneven: { 2: 10.83, 3: 13.82, 4: 16.27 }, //            chi-square, less likely than 1 in 1,000
  cv: 2.5, need: { 2: { third: 1600, twice: 320 }, 3: { third: 2100, twice: 420 } }, // visitors for each choice
  crowdFrom: 0.1, crowdTo: 0.3, crowdLeast: 20, gainLeast: 300,
  pinDays: 30, keepDays: 30, kept: 1500, settleMs: 1200000, maxAgeMs: 600000,
};

// ---- who it is ------------------------------------------------------------------------------

const NAMES = 500;
let ready = { salt: "", name: null };
// namer(salt) => (ip) => "a1b2c3d4e5f6", the visitor an address belongs to. The key is made
// ready once, and the last names are remembered.
export function namer(salt) {
  if (ready.salt !== salt || !ready.name) {
    const hash = hmacSha256(utf8(salt));
    const known = new Map();
    const name = (ip) => {
      const network = networkOf(ip);
      if (!known.has(network)) {
        if (known.size >= NAMES) known.clear();
        known.set(network, hex(hash(utf8(`visitor|${network}`)), 12));
      }
      return known.get(network);
    };
    ready = { salt, name };
  }
  return ready.name;
}
const hex = (bytes, count) => Array.from(bytes.subarray(0, count / 2), (b) => b.toString(16).padStart(2, "0")).join("");

// The group of an address: 1, 2 or 3. `research` is the plan's, in tenths. With a larger one
// nobody leaves the research group, and group 1 never changes.
export function groupOf(ip, research) {
  const u = hashUnit(`${networkOf(ip)}|as before`);
  return u < TRIALS.asItWas ? 1 : u < TRIALS.asItWas + research / 10 ? 2 : 3;
}

// ---- which choice ----------------------------------------------------------------------------

// The choice of one visitor for a list, a number. Every choice draws a number of its own that
// its share weighs, and the smallest wins. So when shares move, hardly more visitors
// change than the shares did. A choice with a share of 0 is never picked.
//   place: the key
// The draw of a choice nobody gets is left out, as the list of a slot has many of those.
export const pickBy = (list, visitor, place) => pickOf(list, list.map((share, c) => (share > 0 ? drawOf(visitor, place, c) : 0)));
const drawOf = (visitor, place, c) => -Math.log(hashUnit(`${visitor}|${place}|${c}`) + 1e-12);
const drawsOf = (count, visitor, place) => Array.from({ length: count }, (_, c) => drawOf(visitor, place, c));
function pickOf(list, draws) {
  let best = 0;
  let least = Infinity;
  for (let c = 0; c < list.length; c++) {
    if (!(list[c] > 0)) continue;
    const drawn = draws[c] / list[c];
    if (drawn < least) [best, least] = [c, drawn];
  }
  return best;
}

// The name of a kind of bot as it stands in the tables and in the lists. A name can hold what a program said of itself, so one
// with other signs in it is nobody in particular. Whoever writes a kind into a table takes it from here, or a visitor would be
// scored by another list than it was picked by.
export const kindOf = (bot) => {
  const kind = typeof bot === "string" ? bot.slice(0, 60) : "";
  return /^[A-Za-z0-9][A-Za-z0-9 .,:()+/_-]*$/.test(kind) ? kind : "Unknown";
};

// Research gets every choice of a list alike, whatever its shares are, but for those that are gone. A list
// can be longer than the catalogue, where an older version runs again.
const evenly = (place, list) => list.map((_, c) => (!place.choices[c] || place.choices[c].gone ? 0 : 1));
const listOf = (lists, place, bot) => {
  const kind = place.row ? kindOf(bot) : "*";
  return lists[Object.hasOwn(lists, kind) ? kind : "*"];
};
const placesOf = (part) => (Object.hasOwn(PARTS, part) ? PARTS[part].places.map(({ id }) => PLACES[`${part}.${id}`]) : []);
const isMet = (place, can) => place.needs.every((need) => [].concat(need).some((one) => can(one)));

// What one visitor gets at one part.
//   plan    from normalizePlan(), or null
//   part    "old", "sent", ...
//   ip      the address
//   bot     the kind of bot, by which parts with a row have lists of their own
//   stored  the number that is written down for the visitor or its network (memory.js), or null where there is none
//   can     (need) => whether that is there at this host, for the `needs` in places.js
//   now     milliseconds
// Returns { group, choice, on, texts, old, pack }:
//   choice  { wait: 0, names: 2, lead: 1, note: 7 }, for valueOf(part, id, choice.wait). Every place of the part is in it. For a
//           slot it is the number of its line, 0 for none
//   on      { wait: true, names: false, lead: true, note: true }: whether the place is recorded. codeOf() looks at it. A slot is
//           on wherever it is in the plan that holds, so an answer without a line is recorded as well, as number 0
//   texts   { note: "The line." }, for the slots of the part only, {} without one. "" for no line. It still has to be escaped
//   old     null, or the number of a way from before there were places. The part then answers as it
//           did for that visitor (OLD_WAYS[old]), and `choice` is not to be used
//   pack    the number to write down: what it gets now, so that it goes on with what it saw last
//
// Without a plan, or before the part is in it, whoever is new gets choice 0 as group 0, and whoever has something
// written down keeps that. The same goes for a way from before places. With a plan that is off it is choice 0 for
// everybody. All of it is recorded: whoever saw a choice keeps it later on (keptFor).
//
// A slot is dealt anew each time by the plan that holds, in the group that all places go by. What is stored and `kept` say nothing
// about it, and 0 is written down for it. So who comes back can see another line. Only a first visit counts, and nothing has to be remembered.
export function choose(plan, part, { ip, bot = "", stored = null, can = () => true, now }) {
  const places = placesOf(part);
  const had = stored === null || stored === undefined ? null : unpack(stored);
  const force = !plan || !plan.on ? null : plan.was && now < plan.from ? plan.was : plan;
  const running = force !== null && places.some(({ key }) => Object.hasOwn(force.now, key));
  const isOff = Boolean(plan && !plan.on);
  const old = had && !isOff ? had.old : null;
  const holds = had !== null && old === null && !isOff;
  const group = old !== null || !(running || holds) ? 0 : had ? had.group : networkOf(ip) ? groupOf(ip, force.research) : 0;
  const visitor = running && group > 1 && (!had || plan.texts) ? namer(plan.salt)(ip) : "";
  const picked = (place) => {
    if (had) return had.choices[place.at];
    if (group < 2) return 0;
    const kept = !place.row && plan.kept[part];
    if (kept && Object.hasOwn(kept, visitor)) return kept[visitor];
    const list = listOf(force.now[place.key], place, bot);
    return pickBy(group === 2 ? evenly(place, list) : list, visitor, place.key);
  };
  const choice = {};
  const on = {};
  const texts = {};
  const gets = [];
  for (const place of places) {
    if (place.slot) {
      const entry = running && old === null && Object.hasOwn(force.now, place.key) ? force.now[place.key] : null;
      on[place.id] = entry !== null && isMet(place, can);
      const [number, , text] = on[place.id] && plan.texts ? textFor(entry, group, visitor, place.key, pickBy) : [0, 0, ""];
      choice[place.id] = number;
      texts[place.id] = text;
      gets.push(0);
      continue;
    }
    const there = !running || holds || Object.hasOwn(force.now, place.key);
    const pinned = plan && Object.hasOwn(plan.pins, place.key) && group !== 2;
    const c = (running || holds) && old === null && there && !pinned ? picked(place) : 0;
    // What this host has nothing for is not shown here. Another one may have it, so it is written down all the same.
    gets.push(c < place.choices.length ? c : 0);
    on[place.id] = old === null && there && isMet(place, can);
    choice[place.id] = on[place.id] ? gets.at(-1) : 0;
  }
  return { group, choice, on, texts, old, pack: old !== null ? stored : pack(had ? had.group : group, gets) };
}

// The chance with which a visitor of group 2 or 3 got a choice, both groups taken together, or
// null for a place that is not in the plan. It is p1 to p4 in the tables, where it is 1 in
// group 1 and NULL in group 0.
//   plan    { on, research, now, pins }: a plan as `now` and `research` say it, so for a moment before `from`
//           hand in the plan before it. A row of experiment_plans is one with { on: live, research, now: lists }
//   place   the key
//   kind    the kind of bot that serving went by (kind_first)
//   group   only looked at for a slot, and needed there: 1, 2 or 3. A line has the chance within the visitor's own group, as group 3
//           rarely gets a new one and stays longer because of other places (texts.js). null for any other group
export function chanceOf(plan, place, kind, choice, group = 0) {
  const one = placeOf(place);
  const { research, now, pins = {} } = plan;
  if (!one || !Object.hasOwn(now, place)) return null;
  if (one.slot) {
    if (plan.on === false) return choice === 0 ? 1 : 0;
    const its = now[place];
    // In a row of experiment_plans it is { "0": 0, "7": 0.8 } already, as sharesIn() makes it.
    return chanceOfText(Array.isArray(its.list) ? sharesIn(its, plan.texts === true) : its, group, choice);
  }
  const list = listOf(now[place], one, kind);
  if (plan.on === false) return choice === 0 ? 1 : 0;
  if (!(choice >= 0 && choice < list.length)) return 0;
  const dealt = evenly(one, list);
  const sum = (all) => all.reduce((a, b) => a + b, 0);
  const share = Object.hasOwn(pins, place) ? (choice === 0 ? 1 : 0) : list[choice] / sum(list);
  const others = 10 - 10 * TRIALS.asItWas;
  return ((research * dealt[choice]) / sum(dealt) + (others - research) * share) / others;
}

// ---- numbers that are stored ----------------------------------------------------------------

// A visitor's choices as one number, for maze_visits.variant. Below 2 ** 40 is a way from before
// there were places.
//   choices: up to four numbers from 0 to 254, in the order of the part's places
const NEW = 2 ** 40;
const GROUP = 2 ** 41;
const within = (value, most) => (Number.isInteger(value) && value >= 0 && value <= most ? value : 0);
export const pack = (group, choices) => NEW + within(group, 3) * GROUP + choices.slice(0, 4).reduce((sum, c, i) => sum + within(c, 254) * 256 ** i, 0);
// Back again: { group, choices: [c1, c2, c3, c4], old }. `old` is null, or the number of the way from
// before; then it is group 0 with choices 0. What cannot be a stored number is the way 0.
export function unpack(number) {
  if (!Number.isSafeInteger(number) || number < NEW || number >= NEW + 4 * GROUP) return { group: 0, choices: [0, 0, 0, 0], old: Number.isSafeInteger(number) && number > 0 && number < NEW ? number : 0 };
  return { group: Math.floor((number - NEW) / GROUP), choices: [0, 1, 2, 3].map((i) => Math.floor(number / 256 ** i) % 256), old: null };
}

// What an answer showed as one number, for the recorded row: double16 is the page tests, 0 to 3,
// and 4 times this. Under 2 ** 39, and 0 for a part there is none of.
//   given   what choose() returned, or as much of it: { group, choice, on }
//   shows   the places that this answer showed, by their ids: decoy.trial.shows. One whose `on` is false is left out
//   first   what choose() returned for the part "front", where this is also the first page of a name whose wait is tried, or null
//
// A row has room for one part. But the first pages of three names (api., backup. and ci.) can show a line, and how long they take
// is tried as well. Those parts have nothing but the line, so there the wait of the first page stands in the fourth
// place, which they never get themselves. The two are dealt apart from each other, so neither disturbs the other.
const FIRST = "front";
const hasRoom = (part) => PARTS[part].places.every(({ slot }, i) => slot && i < 3);
export function codeOf(part, { group, choice = {}, on = {} }, shows = [], first = null) {
  if (!Object.hasOwn(PARTS, part)) return 0;
  const { no, places } = PARTS[part];
  const shown = places.reduce((sum, { id }, i) => sum + (shows.includes(id) && on[id] !== false ? within(choice[id], 254) + 1 : 0) * 256 ** i, 0);
  const more = first && hasRoom(part) ? (within(first.choice.wait, 254) + 1) * 256 ** 3 : 0;
  return within(group, 3) + 4 * (no + 32 * (shown + more));
}
// Back again, from Math.floor(double16 / 4): { group, part, choices: [c1, c2, c3, c4] }, null for a place that
// was not shown. null for 0 (a row from before, or an answer of no part) and for a part that is not known here.
// Where it was the first page of a name as well, there is `first`: the same for the part "front".
const BY_NO = new Map(Object.entries(PARTS).map(([part, { no }]) => [no, part]));
export function readCode(code) {
  const part = Number.isSafeInteger(code) && code > 0 && code < 2 ** 39 ? BY_NO.get(Math.floor(code / 4) % 32) : "";
  if (!part) return null;
  const group = code % 4;
  const choices = [0, 1, 2, 3].map((i) => Math.floor(code / (128 * 256 ** i)) % 256).map((s) => (s ? s - 1 : null));
  if (choices[3] === null || !hasRoom(part)) return { group, part, choices };
  return { group, part, choices: [...choices.slice(0, 3), null], first: { group, part: FIRST, choices: [choices[3], null, null, null] } };
}

// A fingerprint of one choice, 16 hex digits of the hash of what it is and what it is worth, or "" for
// one there is none of. The version it came with and whether it is gone are no part of it.
export function printOf(part, id, choice) {
  const place = placeOf(`${part}.${id}`);
  const one = place && Number.isInteger(choice) && place.choices[choice];
  return one ? hex(sha256(utf8(JSON.stringify({ say: one.first || one.say, value: one.value }))), 16) : "";
}

// ---- documents made safe ---------------------------------------------------------------------

const its = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
// Only one that there is: with a day that never comes nothing would ever be due again.
function isDay(value) {
  const [y, m, d] = typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) ? value.split("-").map(Number) : [0, 0, 0];
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return m >= 1 && m <= 12 && d >= 1 && d <= (m === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);
}
const saltOf = (value) => (typeof value === "string" && /^[0-9a-f]{32}$/.test(value) ? value : "");
const number = (value, least, most, or) => (typeof value === "number" && value >= least && value <= most ? value : or);
const whole = (value, most = Number.MAX_SAFE_INTEGER, or = 0) => (Number.isInteger(value) && value >= 0 && value <= most ? value : or);
const tenths = (value) => whole(value, TRIALS.researchMost, TRIALS.research);
// Of an object only what is known here, each made safe. What `make` gives null for is left out.
const only = (value, make) => Object.fromEntries(Object.entries(its(value)).map(([name, one]) => [name, make(name, one)]).filter(([name, one]) => one !== null && name !== "__proto__"));

// One list: as many shares as it has, but no more than the catalogue has choices, together 1.
function safeList(place, list) {
  if (!Array.isArray(list) || !list.length || !list.every((share) => number(share, 0, 1e6, null) !== null)) return null;
  const cut = list.slice(0, place.choices.length).map((share, c) => (place.choices[c].gone ? 0 : share));
  const sum = cut.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return cut.map((_, c) => (c ? 0 : 1));
  // Four decimals of each may miss 1 by a little, and are left as they were written.
  return Math.abs(sum - 1) < 0.001 ? cut : cut.map((share) => share / sum);
}
// The lists of one place: { "*": [...], "Nmap": [...] }, or null without a good one for everybody.
function safeLists(key, value) {
  const place = placeOf(key);
  if (place && place.slot) return null;
  const all = place && safeList(place, its(value)["*"]);
  if (!all) return null;
  const kinds = !place.row ? [] : Object.entries(value).filter(([bot]) => bot !== "*" && bot !== "__proto__" && bot.length <= 100).map(([bot, list]) => [bot, safeList(place, list)]);
  return { "*": all, ...Object.fromEntries(kinds.filter(([, list]) => list && list.length === all.length).slice(0, TRIALS.kinds)) };
}

// What `now` has of a place: the lists of a way, or the lines of a slot.
const safePlace = (key, value) => (placeOf(key) && placeOf(key).slot ? safeText(placeOf(key), value) : safeLists(key, value));

const VISITOR = /^[0-9a-f]{12}$/;
// A safe copy of the plan, whole, or null where there is none or its salt is damaged. Only `on: true`
// is on. Places, parts and visitors that cannot be are left out.
export function normalizePlan(value) {
  const d = its(value);
  const salt = saltOf(d.salt);
  if (!salt) return null;
  const was = d.was && typeof d.was === "object" && !Array.isArray(d.was) ? { research: tenths(d.was.research), now: only(d.was.now, safePlace) } : null;
  const on = d.on === true;
  const research = tenths(d.research);
  const kept = {};
  for (const part of ROWLESS) {
    const { places } = PARTS[part];
    const from = its(its(d.kept)[part]);
    const isGood = (visitor) => VISITOR.test(visitor) && Number.isInteger(from[visitor]) && from[visitor] >= 0 && from[visitor] < places[0].choices.length;
    // There can be thousands of them, so what is good already is taken as it is, and nobody changes it in place.
    const all = Object.keys(from);
    kept[part] = all.length <= TRIALS.kept && all.every(isGood) ? from : Object.fromEntries(all.filter(isGood).slice(0, TRIALS.kept).map((visitor) => [visitor, from[visitor]]));
  }
  const { at, why, key } = its(d.pressed);
  return {
    v: 1, salt, on, texts: d.texts === true, asOf: isDay(d.asOf) ? d.asOf : "", research, now: only(d.now, safePlace), from: whole(d.from), was,
    pins: only(d.pins, (key, until) => (placeOf(key) && !placeOf(key).slot && whole(until) ? until : null)), kept,
    want: { on: typeof its(d.want).on === "boolean" ? d.want.on : on, research: whole(its(d.want).research, TRIALS.researchMost, research) },
    pressed: whole(at) && ["switch", "back", "text"].includes(why) ? { at, why, key: placeOf(key) ? key : "" } : null,
  };
}

const STATES = ["quiet", "taken", "waiting", "running", "paused", "won", "ended"];
const dayOr = (value) => (isDay(value) ? value : null);
const amount = (value) => number(value, 0, 1e15, 0);
const range = (value) => number(its(value).from, -1e6, 1e6, null) !== null && number(value.to, -1e6, 1e6, null) !== null;
const tile = (value) => (range(value) ? { n: whole(value.n), from: value.from, to: value.to } : null);
function safeEntry(key, value) {
  const place = placeOf(key);
  const d = its(value);
  if (!place || place.slot || !STATES.includes(d.state)) return null;
  const count = place.choices.length;
  const all = (list) => (Array.isArray(list) ? list.slice(0, count) : []);
  return {
    state: d.state, ending: ["same", "unclear", "fewer"].includes(d.ending) ? d.ending : "", since: isDay(d.since) ? d.since : "", held: whole(d.held), looks: whole(d.looks),
    lead: whole(d.lead, count - 1, null), sure: number(d.sure, 0, 1, null), low: all(d.low).map((n) => whole(n)), lost: whole(d.lost), dropped: [...new Set(all(d.dropped).filter((c) => whole(c, count - 1, null) !== null))],
    wonDay: dayOr(d.wonDay), confirmed: dayOr(d.confirmed), from: placeOf(d.from) ? d.from : null, uneven: d.uneven === true,
    perDay: amount(d.perDay), cv: number(d.cv, 0, 1e6, null), visitors: whole(d.visitors), next: safeLists(key, d.next), gain: range(d.gain) ? { from: d.gain.from, to: d.gain.to } : null,
    choices: all(d.choices).map(its).map((c) => ({ n: whole(c.n), whole: amount(c.whole), each: amount(c.each), onward: number(c.onward, 0, 1, 0), share: number(c.share, 0, 1, 0) })),
  };
}
// A safe copy of the board, whole, or null where there is none. Its salt is "" where it is damaged.
export function normalizeBoard(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const tiles = its(value.tiles);
  return {
    v: 1, salt: saltOf(value.salt), at: whole(value.at), day: isDay(value.day) ? value.day : "", sums: isDay(value.sums) ? value.sums : "", places: only(value.places, safeEntry),
    tiles: { mix: tile(tiles.mix), was: tile(tiles.was), running: whole(tiles.running), won: whole(tiles.won), dropped: whole(tiles.dropped), visitors: whole(tiles.visitors) },
  };
}

// ---- scores, verdicts and the next plan -------------------------------------------------------
//
// In what order the daily work calls these, for every place in the order of WAYS. None of them knows a slot, but for sureOf():
//   0. turnsOf() says, once for all places, which of them may run
//   1. judge() gives the entry and what is to be written into the log
//   2. listsFor() gives entry.next, from the chances (chancesAt) for everybody and for each kind of bot
//   3. gainOf() and tileOf() give the numbers for the page
//
// `sums` always is an array by choice, as long as the list of the place, of the columns of the
// scores query for that choice:
//   { n, f1, f2, fx, fxx }              all visitors, those of long ago for less: for the shares
//   { gn, g1, g2, gx, gxx }             since the first day that counts, nothing forgotten: for the verdict
//   { gz }                              of those with g the ones who went on from there, weighed like g1. Only a door needs it
//   { rn, r1, r2, nets }                of those the research group: visitors, their time, its square, networks. They decide
//                                       whether a winner is confirmed, and whether it is tried anew
// A choice that nobody saw is there with zeros. Times are milliseconds in the whole maze, 600,000 at the most.

const total = (list) => list.reduce((a, b) => a + b, 0);
const four = (value) => Math.round(value * 1e4) / 1e4;
// Nine times in ten the truth lies within so many errors to each side.
const RANGE = 1.645;

// What is believed of each choice.
//   sums   by choice { n, f1, f2, fx, fxx }. For a verdict hand in { n: gn, f1: g1, f2: g2, fx: gx, fxx: gxx }
//   all    for one kind of bot: what beliefsOf() gave for all bots, which is added with the weight of TRIALS.prior
//          visitors. Otherwise null
//   prior  another weight than that
// Returns by choice { n, mean, error }: visitors, milliseconds, and how far the mean may be off (one standard error).
// A choice is never taken for steadier than all of them are, or a few short visits would look like a sure thing.
export function beliefsOf(sums, all = null, prior = TRIALS.prior) {
  const its = sums.map(({ f1, f2, fx, fxx }) => (f1 > 0 ? { f1, size: (f1 * f1) / f2, mean: fx / f1, spread: Math.max(0, fxx / f1 - (fx / f1) ** 2) } : { f1: 0, size: 0, mean: 0, spread: 0 }));
  const weight = total(its.map((one) => one.f1));
  const middle = weight ? total(its.map((one) => one.f1 * one.mean)) / weight : 0;
  const common = weight ? total(its.map((one) => one.f1 * one.spread)) / weight : 0;
  return its.map(({ size, mean, spread }, c) => {
    const n = sums[c].n || 0;
    if (!size && !all) return { n, mean: middle, error: Math.max(middle, 1000) };
    const more = all ? prior : 0;
    const is = more ? (size * mean + more * all[c].mean) / (size + more) : mean;
    return { n, mean: is, error: Math.max(1, Math.sqrt(Math.max(spread, common, (0.25 * is) ** 2) / (size + more))) };
  });
}

// How often a normal draw is under z, to seven digits.
function under(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = 0.3989422804 * Math.exp((-z * z) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - tail : tail;
}

// How likely each choice is the best: numbers by choice that make 1, and 0 for one that is null.
//   beliefs   from beliefsOf(), with null in the place of a choice that was dropped
//   coarse    right to two digits, for one kind of bot, of which there are many. Otherwise it is right to four
// It is added up over what each may truly be, in steps that are finer where others are much surer, and not drawn: drawing
// only comes near that with a hundred times the work, and a verdict would hang on luck.
export function chancesOf(beliefs, { coarse = false } = {}) {
  const alive = beliefs.filter(Boolean);
  if (alive.length === 2) {
    const first = under((alive[0].mean - alive[1].mean) / (Math.hypot(alive[0].error, alive[1].error) || 1));
    return beliefs.map((one) => (!one ? 0 : one === alive[0] ? first : 1 - first));
  }
  const means = alive.map(({ mean }) => mean);
  const errors = alive.map(({ error }) => error || 1);
  const least = Math.min(...errors);
  const [reach, most] = coarse ? [3.5, 0.7] : [4.4, 0.4];
  const wins = errors.map((error, i) => {
    const step = Math.max(0.05, Math.min(most, (3 * most * least) / error));
    let sum = 0;
    for (let z = -reach; z < reach + 0.01; z += step) {
      let part = Math.exp((-z * z) / 2);
      for (let j = 0; j < errors.length; j++) if (j !== i) part *= under((means[i] + z * error - means[j]) / errors[j]);
      sum += part;
    }
    return sum * step;
  });
  const sum = total(wins) || 1;
  return beliefs.map((one) => (one ? wins[alive.indexOf(one)] / sum : 0));
}

// How likely the second of two lines of a slot holds visitors longer than the first, 0 to 1: what judgeSlot() and proofOf() of texts.js
// want as `sureOf`.
//   sums   [first, second], each { f1, f2, fx, fxx } as in beliefsOf(). Neither may be without visitors
// Both begin at the mean of the two with the weight of TEXTS.prior visitors, so a few of them do not decide anything.
export function sureOf(sums) {
  const both = { mean: total(sums.map(({ fx }) => fx)) / (total(sums.map(({ f1 }) => f1)) || 1) };
  return chancesOf(beliefsOf(sums, [both, both], TEXTS.prior))[1];
}

const livingOf = (place, count, dropped) => Array.from({ length: count }, (_, c) => !dropped.includes(c) && !place.choices[c].gone);

// The chances of a place from its sums, or null while a living choice has fewer than TRIALS.least visitors. This is
// what sharesFrom() and listsFor() want.
//   place     the key
//   dropped   entry.dropped
//   sums, all   as in beliefsOf()
export function chancesAt(place, dropped, sums, all = null) {
  const alive = livingOf(placeOf(place), sums.length, dropped);
  if (sums.some(({ n }, c) => alive[c] && !(n >= TRIALS.least))) return null;
  return chancesOf(beliefsOf(sums, all).map((one, c) => (alive[c] ? one : null)), { coarse: all !== null });
}

// Shares with four decimals that make exactly 1. What rounding leaves goes to those that are within the limits.
function rounded(shares, alive, floor, best) {
  const parts = shares.map((share) => Math.round(share * 1e4));
  let left = 1e4 - total(parts);
  // A few turns are enough; more there never are, whatever was handed in.
  for (let turn = 0; left && turn < 10 * parts.length; turn++) {
    const c = turn % parts.length;
    const step = Math.sign(left);
    if (!alive[c] || (step > 0 ? parts[c] >= best * 1e4 : parts[c] <= floor * 1e4)) continue;
    parts[c] += step;
    left -= step;
  }
  return parts.map((part) => part / 1e4);
}

// A list out of chances: four decimals by choice, together 1. A choice that is not alive gets 0, and
// the others from TRIALS.floor to TRIALS.best.
//   chances   from chancesOf(), or null while a living choice has fewer than TRIALS.least visitors: then evenly
//   alive     by choice true or false
export function sharesFrom(chances, alive) {
  const living = alive.filter(Boolean).length;
  if (!living) return alive.map((_, c) => (c ? 0 : 1));
  // More than ten cannot have a tenth each, and a single one has all.
  const floor = Math.min(TRIALS.floor, 1 / living);
  const best = living === 1 ? 1 : TRIALS.best;
  const held = (share) => Math.min(best, Math.max(floor, share));
  let shares = alive.map((yes, c) => (yes ? held(chances ? chances[c] || 0 : 1 / living) : 0));
  for (let turn = 0; turn <= 2 * living; turn++) {
    const off = 1 - total(shares);
    const free = shares.map((share, c) => alive[c] && (off > 0 ? share < best : share > floor));
    const many = free.filter(Boolean).length;
    if (Math.abs(off) < 1e-9 || !many) break;
    shares = shares.map((share, c) => (free[c] ? held(share + off / many) : share));
  }
  return rounded(shares, alive, floor, best);
}

// The lists of a place for the next plan, by its state: { "*": [...], "Nmap": [...] }.
//   place     the key
//   entry     from judge()
//   count     how many choices are in use
//   chances   from chancesAt() for all bots, null while there are too few
//   kinds     { "Nmap": chances }, only kinds of which TRIALS.least visitors saw every living choice
//   crowds    names of the kinds of bot in a new crowd, from crowdOf(): their shares go halfway back to even for this day,
//             and those of "*" in a part without a row
// Running: by the chances. Won and taken: 1 for the winner. Quiet, waiting and ended: 1 for choice 0. null for a paused one, which is
// left out of the plan: then the research group gets it as it was, too, and nobody is counted.
export function listsFor(place, entry, { count, chances = null, kinds = {}, crowds = [] }) {
  const one = placeOf(place);
  const only = (winner) => ({ "*": Array.from({ length: count }, (_, c) => (c === winner ? 1 : 0)) });
  if (entry.state === "paused") return null;
  if (entry.state === "won" || entry.state === "taken") return only(entry.lead);
  if (entry.state !== "running") return only(0);
  const alive = livingOf(one, count, entry.dropped);
  const living = alive.filter(Boolean).length;
  const halfway = (list) => rounded(list.map((share, c) => (alive[c] ? (share + 1 / living) / 2 : 0)), alive, 0, 1);
  const all = sharesFrom(chances, alive);
  if (!one.row) return { "*": crowds.length ? halfway(all) : all };
  const own = Object.entries(kinds).filter(([kind, its]) => kind !== "*" && its).map(([kind, its]) => [kind, sharesFrom(its, alive)]);
  // The new crowds come first, as there is only room for so many.
  const crowd = [...new Set(crowds)].filter((kind) => kind !== "*").map((kind) => [kind, halfway((own.find(([name]) => name === kind) || ["", all])[1])]);
  return { "*": all, ...Object.fromEntries([...crowd, ...own.filter(([kind]) => !crowds.includes(kind))].slice(0, TRIALS.kinds)) };
}

// How many visitors of a door have to have seen each choice before one wins there. Few go on at all, and among a handful nobody
// would see that they are fewer.
export const leastAt = (place) => (place.door ? TRIALS.doorLeast : TRIALS.wonLeast);

// How likely fewer visitors go on from a door with the choice `lead` than with choice 0: { chance, was, now }, the last two as parts of 1.
// null where that is not asked, and without visitors.
function fewerOf(place, sums, lead) {
  if (!place.door || !lead || !(sums[0].g1 > 0 && sums[lead].g1 > 0)) return null;
  const [was, now] = [sums[0], sums[lead]].map(({ g1, g2, gz = 0 }) => ({ part: gz / g1, size: (g1 * g1) / g2 }));
  const both = (was.part * was.size + now.part * now.size) / (was.size + now.size);
  const error = Math.sqrt(both * (1 - both) * (1 / was.size + 1 / now.size));
  return { chance: error > 0 ? under((was.part - now.part) / error) : 0, was: four(was.part), now: four(now.part) };
}

// Whether research did not get every choice alike, which chance alone does less than once in 1,000 times. Then something
// is wrong with the picking, or visitors of one choice are lost more often than others.
function splitOf(place, sums) {
  const nets = sums.filter((_, c) => !place.choices[c].gone).map((one) => one.nets || 0);
  const each = total(nets) / nets.length;
  const chi = each >= 5 ? total(nets.map((many) => (many - each) ** 2)) / each : 0;
  return { uneven: chi > TRIALS.uneven[nets.length], chi: four(chi), networks: nets.join(", ") };
}

// Whether what is left without a winner is the same: only if the range of every difference is within TRIALS.same of the
// mean. { same, from, to }: the difference that may be the largest, as parts of the mean.
function likenessOf(place, dropped, sums) {
  const alive = livingOf(place, sums.length, dropped);
  const beliefs = beliefsOf(sums).filter((_, c) => alive[c]);
  const middle = total(sums.map(({ fx }) => fx || 0)) / (total(sums.map(({ f1 }) => f1 || 0)) || 1);
  if (!middle || beliefs.some(({ n }) => n < TRIALS.wonLeast)) return { same: false };
  const pairs = beliefs.flatMap((a, i) => beliefs.slice(i + 1).map((b) => ({ off: Math.abs(a.mean - b.mean) / middle, by: (RANGE * Math.hypot(a.error, b.error)) / middle })));
  const { off, by } = pairs.reduce((a, b) => (b.off + b.by > a.off + a.by ? b : a), { off: 0, by: 0 });
  return { same: off + by <= TRIALS.same, from: four(off - by), to: four(off + by) };
}

// What was in force when a place started, for the log: from the verdict alone nobody could tell later how it came about.
const RULES = Object.fromEntries(Object.entries(TRIALS).filter(([, value]) => typeof value === "number"));
const MEASURE = "time in the whole maze on the visitor's first day with the part, at most 10 minutes";

// How many visitors a day count at a place: its own, once it has run for a few days, as many who come to a module never see
// what is tried there. Before that it is what comes to it, or to its part.
function rateOf(entry, perDay, day) {
  const days = entry && ["running", "paused"].includes(entry.state) && entry.since ? dayNo(day) - dayNo(entry.since) + 1 - entry.held : 0;
  return { own: days >= TRIALS.turnDays, rate: days >= TRIALS.turnDays ? entry.visitors / days : perDay };
}

// Which places may run: TRIALS.atOnce of them, those with the most visitors. Each visitor is dealt a choice at every place apart from
// the others, so fewer places bring no more visitors to one. But a place that two come to in a day has no answer in
// TRIALS.endDays, and until then it only makes the time in the whole maze more uneven for all others.
//   entries   { key: entry } of the day before
//   perDay    { key: new visitors a day }, as judge() wants it
//   day       the day the sums go up to
// Returns a Set of keys. One that runs is never stopped for another: it only is where more run than may, and then those go last that
// have not shown yet how many come. A paused one goes on, and a new one starts, when there is room and enough visitors come.
export function turnsOf(entries, perDay, day) {
  const state = (key) => (Object.hasOwn(entries, key) ? entries[key].state : "");
  const all = WAYS.map((place) => ({ place, key: place.key, ...rateOf(entries[place.key], perDay[place.key] || 0, day) }));
  const most = (a, b) => b.rate - a.rate;
  const runs = all.filter(({ key }) => state(key) === "running").sort((a, b) => Number(b.own) - Number(a.own) || most(a, b));
  const turns = new Set(runs.slice(0, TRIALS.atOnce).map(({ key }) => key));
  // In a part that tries one thing after the other, one that is paused is still the one whose turn it is.
  const isFree = ({ part, busy, key }) => busy || !placesOf(part).some((one) => one.key !== key && (turns.has(one.key) || ["running", "paused"].includes(state(one.key))));
  for (const { place, key, rate } of all.filter(({ key }) => ["", "quiet", "taken", "waiting", "paused"].includes(state(key))).sort(most)) {
    if (turns.size >= TRIALS.atOnce) break;
    if (rate >= TRIALS.quiet && isFree(place)) turns.add(key);
  }
  return turns;
}

// How a place stands after one more day.
//   before   its entry on the board of the day before, or null
//   facts    { place: key,
//              day,            the day the sums go up to
//              next: day,      the first whole day under the plan made from this: the `since` of a place that starts
//              count,          how many choices are in use. More than before.low has: it starts again
//              sums,           by choice, all columns. The g and r ones from before.since on, and once it won from the
//                              day after before.wonDay on
//              perDay,         new visitors a day over the last 14 days: at the place, or at the part before it has days of its own
//              passed,         how many days since the scores before these
//              others,         { key: entry } of all places: those of today where they are judged already, else those of the day before
//              pinned,         put back by the owner: it is given back as it was
//              turn }          whether it may run, from turnsOf(). One that runs and may not any more is paused: it keeps what was
//                              counted, and goes on from there
// Returns { entry, events }.
//   entry    as on the board, whole, but for next, gain, cv, visitors and choices, which the daily work fills in.
//            lead and sure are new every day, null while a living choice has fewer than TRIALS.least visitors. Verdicts only
//            come once a week since `since`; a week whose last day was missed is judged on the next one. The end
//            after TRIALS.endDays comes on its day. `since` is "" for a place that does not run and has no verdict
//            A winner is confirmed at the first weekly look, from TRIALS.confirmDays after its verdict on, at which it is sure
//            enough again, and tried anew at the first one at which another choice is ahead. Both go by research visitors only,
//            TRIALS.least for each living choice. At a door a choice only wins while no fewer visitors seem to go on from it than
//            from choice 0, and once that is sure the place ends as "fewer", as its own seconds would win every time.
//            Without a research group nothing is decided, and it stays as it is
//   events   [{ place, what, choice, numbers }], for the log. what: "started", "won", "confirmed", "unconfirmed", "open", "dropped",
//            "ended", "taken", "paused", "resumed" or "uneven". choice: a number or null. numbers: an object of plain numbers and texts.
//            All other lines of the log ("share", "crowd", "new", "back", "switch", "research", "gap") are not from here
//
// Too few visitors only keep a place from starting. One that runs goes on when they become fewer, or a place near
// the limit would start anew every few days and never learn anything.
export function judge(before, { place: key, day, next, count, sums, perDay, passed = 1, others = {}, pinned = false, turn = true }) {
  const place = placeOf(key);
  const events = [];
  const say = (what, choice = null, numbers = {}) => events.push({ place: key, what, choice, numbers });
  const blank = (state, more) => ({
    state, ending: "", since: "", held: 0, looks: 0, lead: null, sure: null, low: Array(count).fill(0), lost: 0, dropped: [], wonDay: null, confirmed: null, from: null,
    uneven: false, perDay, cv: null, visitors: 0, next: null, gain: null, choices: [], ...more,
  });
  const runs = (one) => one.key !== key && Object.hasOwn(others, one.key) && others[one.key].state === "running";
  const start = () => {
    if (perDay < TRIALS.quiet) {
      const from = WAYS.find((one) => place.like && one.like === place.like && one.key !== key && Object.hasOwn(others, one.key) && others[one.key].state === "won" && others[one.key].confirmed && others[one.key].lead < count);
      if (!from) return blank("quiet");
      const { lead } = others[from.key];
      if (!before || before.state !== "taken" || before.from !== from.key || before.lead !== lead) say("taken", lead, { from: from.key });
      return blank("taken", { lead, from: from.key });
    }
    if (!turn || (!place.busy && placesOf(place.part).some(runs))) return blank("waiting");
    const prints = Array.from({ length: count }, (_, c) => printOf(place.part, place.id, c)).join(", ");
    say("started", null, { since: next, count, prints, measure: MEASURE, ...RULES });
    return blank("running", { since: next });
  };

  // Nobody learns anything on those days, so they are not counted.
  if (pinned) return { entry: before ? { ...before, held: before.since ? before.held + passed : 0 } : blank("waiting"), events };
  if (!before || ["quiet", "taken", "waiting"].includes(before.state)) return { entry: start(), events };
  // Those days everybody got it as it was. What comes of the day on which it goes on is looked at on the next one.
  if (before.state === "paused") {
    const entry = { ...before, perDay, held: before.held + passed };
    if (!turn) return { entry, events };
    say("resumed", null, { since: next, visitors: before.visitors });
    return { entry: { ...entry, state: "running" }, events };
  }
  if (before.state === "running" && !turn) {
    say("paused", null, { visitors: before.visitors });
    return { entry: { ...before, perDay, state: "paused" }, events };
  }
  const won = before.state === "won";
  // A new choice starts it again, but a winner is not given up for one that too few visitors would see. The rest is
  // an entry that was damaged.
  const grew = count > before.low.length && !(won && perDay < TRIALS.quiet);
  // So does one of whose choices so many are gone that only dropped ones could take their place.
  const living = (dropped) => livingOf(place, count, dropped).filter(Boolean).length;
  const spent = !won && living(before.dropped) < Math.min(TRIALS.keepChoices, living([]));
  if (grew || spent || !before.since || (won && (before.lead === null || !before.wonDay || place.choices[before.lead].gone))) return { entry: start(), events };
  if (before.state === "ended") return { entry: { ...before, perDay }, events };

  const age = dayNo(day) - dayNo(before.since) + 1 - before.held;
  const weeks = Math.floor(age / TRIALS.lookDays);
  const looks = weeks > before.looks;
  // A winner goes by the research visitors alone, as its gain does. All others get hardly anything but the winner, so if they
  // stay longer because of other places, it would have the credit for that.
  const strict = sums.map((one) => (won ? { n: one.rn || 0, f1: one.rn || 0, f2: one.rn || 0, fx: one.r1 || 0, fxx: one.r2 || 0 } : { n: one.gn || 0, f1: one.g1, f2: one.g2, fx: one.gx, fxx: one.gxx }));
  const chances = chancesAt(key, before.dropped, strict);
  const entry = { ...before, perDay, looks: Math.max(before.looks, weeks), low: [...before.low], dropped: [...before.dropped] };
  if (!won) entry.lead = chances ? chances.indexOf(Math.max(...chances)) : null;
  // Of a winner that has just been found nothing new is known yet. Then it stays as sure as it was.
  const sure = chances ? chances[entry.lead] : 0;
  if (chances || !won) entry.sure = chances ? four(sure) : null;
  const visitors = total(strict.map(({ n }) => n));

  if (looks) {
    const { uneven, ...split } = splitOf(place, sums);
    if (uneven && !before.uneven) say("uneven", null, split);
    entry.uneven = uneven;
  }
  // The only one that is left is not the best of any.
  const judged = looks && !entry.uneven && chances && living(before.dropped) > 1;
  const isAhead = judged && sure >= Math.max(...chances);
  if (won) {
    if (!judged) return { entry, events };
    if (!before.confirmed) {
      if (dayNo(day) - dayNo(before.wonDay) < TRIALS.confirmDays) return { entry, events };
      if (sure >= TRIALS.confirm) {
        say("confirmed", entry.lead, { sure: four(sure), visitors });
        return { entry: { ...entry, confirmed: day }, events };
      }
      // Not sure enough yet, but nothing else is ahead: it is looked at again in a week.
      if (isAhead) return { entry, events };
      say("unconfirmed", entry.lead, { sure: four(sure), visitors });
      return { entry: start(), events };
    }
    entry.lost = isAhead ? 0 : before.lost + 1;
    if (entry.lost < TRIALS.lostLooks) return { entry, events };
    say("open", entry.lead, { sure: four(sure), visitors });
    return { entry: start(), events };
  }

  const end = (ending, numbers) => {
    say("ended", entry.lead, { ending, visitors, ...numbers });
    return { entry: { ...entry, state: "ended", ending }, events };
  };
  if (judged) {
    const alive = livingOf(place, count, before.dropped);
    const seen = (least) => strict.every(({ n }, c) => !alive[c] || n >= least);
    const fewer = fewerOf(place, sums, entry.lead);
    if (fewer && fewer.chance >= TRIALS.doorSure && seen(TRIALS.wonLeast)) return end("fewer", { sure: four(fewer.chance), was: fewer.was, now: fewer.now });
    if (sure >= TRIALS.won && seen(leastAt(place)) && !(fewer && fewer.chance >= TRIALS.doorDoubt)) {
      say("won", entry.lead, { sure: four(sure), visitors, running: 1 + WAYS.filter(runs).length, ...(fewer && { was: fewer.was, now: fewer.now }) });
      return { entry: { ...entry, state: "won", wonDay: day }, events };
    }
    chances.forEach((chance, c) => (entry.low[c] = alive[c] && chance < TRIALS.drop && strict[c].n >= TRIALS.dropLeast ? entry.low[c] + 1 : 0));
    // The least likely goes first, as some have to stay.
    const out = chances.map((_, c) => c).filter((c) => entry.low[c] >= TRIALS.dropLooks).sort((a, b) => chances[a] - chances[b]);
    for (const c of out.slice(0, Math.max(0, alive.filter(Boolean).length - TRIALS.keepChoices))) {
      entry.dropped.push(c);
      say("dropped", c, { chance: four(chances[c]), visitors: strict[c].n });
    }
  }
  if (age < TRIALS.endDays) return { entry, events };
  const { same, ...range } = likenessOf(place, entry.dropped, strict);
  return end(same && living(entry.dropped) > 1 ? "same" : "unclear", range);
}

// The kinds of bot that came in a new crowd.
//   yesterday, before   [{ part, kind, kit, n }]: new visitors on that day, and in the 14 days before it. kit is 0 for none
// Returns [{ part, kind, kit, n, share, was }], each kind once for a part: kit is 0 where the kind itself is the crowd, else kind is
// what most visitors of the kit were. n: how many yesterday. share and was: their part of all visitors of the part yesterday and
// before, 0 to 1. A part that nobody came to in those 14 days has no new crowd, as all of its visitors are new.
export function crowdOf(yesterday, before) {
  const tables = [yesterday, before].map((rows) => {
    const parts = new Map();
    for (const { part, kind, kit, n } of rows) {
      if (!parts.has(part)) parts.set(part, { all: 0, kind: new Map(), kit: new Map() });
      const its = parts.get(part);
      its.all += n;
      its.kind.set(kind, (its.kind.get(kind) || 0) + n);
      if (kit) its.kit.set(kit, (its.kit.get(kit) || 0) + n);
    }
    return parts;
  });
  const found = [];
  for (const [part, now] of tables[0]) {
    const past = tables[1].get(part);
    if (!past || !past.all) continue;
    for (const by of ["kind", "kit"]) {
      for (const [name, n] of now[by]) {
        const [share, was] = [n / now.all, (past[by].get(name) || 0) / past.all];
        if (n < TRIALS.crowdLeast || !(share > TRIALS.crowdTo) || !(was < TRIALS.crowdFrom)) continue;
        const kind = by === "kind" ? name : yesterday.filter((row) => row.part === part && row.kit === name).reduce((a, b) => (b.n > a.n ? b : a)).kind;
        if (!found.some((one) => one.part === part && one.kind === kind)) found.push({ part, kind, kit: by === "kit" ? name : 0, n, share: four(share), was: four(was) });
      }
    }
  }
  return found;
}

// Who has to be named in the plan so that nothing changes for them, for the parts without a row (ROWLESS), and there for the first place.
//   plan       the new one, with `was`, `from`, `now` and `research` as they will be written, and its own `kept` still empty.
//              A place whose pin ends now stands in was.now as [1, 0], and after an "Off" was.now is {}
//   visitors   [{ part, visitor, group, choice, research }], the newest first and each once for a part: its group, the choice that it
//              saw last, and the size of the research group in the plan that was in force then
//   most       how many of each part at the most. Whoever comes after those is left out
// Returns { files: { visitor: choice }, onward: {...}, sent: {...}, front: {...} }. In it is whoever would
// get another choice than its last by `now` or by `was`. The tables hold no address, so where the group can have become another one
// (it was 0, the size was another, or `research` was not handed in) both research and learned have to give the same. Leaving
// `research` out is safe, but names far more than needed. Group 1 is never in it.
export function keptFor(plan, visitors, most = TRIALS.kept) {
  const kept = Object.fromEntries(ROWLESS.map((part) => [part, {}]));
  const forces = plan.was ? [plan, plan.was] : [plan];
  const known = Object.fromEntries(Object.keys(kept).map((part) => {
    const [place] = placesOf(part);
    const lists = forces.map((force) => (Object.hasOwn(force.now, place.key) ? force.now[place.key]["*"] : null));
    return [part, { place, lists, even: lists.map((list) => list && evenly(place, list)), long: Math.max(1, ...lists.map((list) => (list ? list.length : 0))), left: most, done: new Set() }];
  }));
  for (const { part, visitor, group, choice, research = null } of visitors) {
    const at = group !== 1 && Object.hasOwn(known, part) && known[part];
    if (!at || !at.left || at.done.has(visitor)) continue;
    at.done.add(visitor);
    // Drawn once for all lists, as that is most of the work.
    const draws = drawsOf(at.long, visitor, at.place.key);
    const stays = forces.every((force, i) => {
      const list = at.lists[i];
      if (!list) return choice === 0;
      const sized = research !== null;
      const studied = force.research > 0 && !(sized && group === 3 && force.research <= research);
      const learned = !studied || !(sized && group === 2 && force.research >= research);
      return (!studied || pickOf(at.even[i], draws) === choice) && (!learned || pickOf(list, draws) === choice);
    });
    if (stays) continue;
    kept[part][visitor] = choice;
    at.left--;
  }
  return kept;
}

// How much longer the first of two groups stays than the second: { from, to } as parts of 1, nine times in ten the
// truth lies within. null where one of them is empty or took no time at all.
//   each: { n, x, xx }: visitors, the sum of their times and of the squares
function againstOf(...two) {
  const [one, other] = two.map(({ n, x, xx }) => ({ mean: x / n, part: Math.sqrt(Math.max((xx * n) / (x * x) - 1, 0.25 ** 2) / n) }));
  if (!(one.mean > 0 && other.mean > 0)) return null;
  const by = Math.exp(RANGE * Math.hypot(one.part, other.part));
  const times = one.mean / other.mean;
  return { from: four(times / by - 1), to: four(times * by - 1) };
}

// How much longer the winner of a place holds a bot: { from, to } as parts of 1, or null for "too early".
//   sums   by choice { rn, r1, r2 }, research visitors who came after the day of the verdict
//   lead   the winner. It is held against choice 0, or where that won against all others together. Each side needs
//          TRIALS.least visitors
export function gainOf(sums, lead) {
  const sides = [sums.filter((_, c) => c === lead), sums.filter((_, c) => (lead ? c === 0 : c > 0))].map((side) => ({ n: total(side.map((one) => one.rn || 0)), x: total(side.map((one) => one.r1 || 0)), xx: total(side.map((one) => one.r2 || 0)) }));
  return sides.every(({ n }) => n >= TRIALS.least) ? againstOf(...sides) : null;
}

// The two comparisons on the first tile: { mix, was }, each { n, from, to } or null under TRIALS.gainLeast.
//   groups   [{ grp, n, x, xx }]: visitors, the sum of their times and of the squares
// mix: the learned group against research. was: the learned group against group 1. n: visitors in the smaller of the two.
// from and to: the range, as parts of 1. While 0 is within it, there is no clear gain.
export function tileOf(groups) {
  const against = (other) => {
    const two = [3, other].map((grp) => groups.find((one) => one.grp === grp) || { n: 0 });
    const n = Math.min(...two.map((one) => one.n));
    const range = n >= TRIALS.gainLeast ? againstOf(...two) : null;
    return range && { n, ...range };
  };
  return { mix: against(2), was: against(1) };
}

// When to expect an answer: { third, twice }, weeks until a choice that is a third better, or twice as good, is found, at
// least 2, or null for "not in sight" (over 90 days).
//   perDay   new visitors a day at this place
//   cv       entry.cv, or null: then TRIALS.cv
//   count    how many choices are in use. More than 3 take as many visitors each as 3
//   least    how many visitors each choice needs at the least, however even their times are: leastAt()
export function whenSure({ perDay, cv = null, count, least = 0 }) {
  const weeks = (visitors) => {
    // Those that are left with everything as it was do not count.
    const days = (Math.max(least, visitors * ((cv ?? TRIALS.cv) / TRIALS.cv) ** 2) * count) / (perDay * (1 - TRIALS.asItWas));
    return days <= TRIALS.endDays ? Math.max(2, Math.ceil(days / 7)) : null;
  };
  const { third, twice } = TRIALS.need[count < 3 ? 2 : 3];
  return { third: weeks(third), twice: weeks(twice) };
}
