// The lines that Claude writes for the maze: who gets which one, what is learned from that, and which slot is next. A slot is a
// place whose choices are such lines (SLOT in places.js). It does not go through the verdicts of trials.js: a line comes and
// goes every few days, while a way written by hand stays for good.
//
// As in trials.js all of it is worked out from what is handed in: nothing here asks for the time, throws dice or reads
// anything. trials.js imports this file, so what is needed from there (pickBy, sureOf) is handed in.
//
// Words used in all files of this:
//   line        one text of a slot, with a number from 1 to 254 that is never used again. Number 0 is no line
//   living      in the plan. Number 0 always is, for research
//   leader      the number that most visitors get, 0 at the start
//   challenger  a living line that is not the leader
//   entry       what the plan has of a slot, in plan.now["old.note"] and plan.was.now["old.note"]:
//     { v: 1, list: [[0, 0], [7, 0.8, "The line."], [9, 0.1, "Another one."], [12, 0.1, "A third."]] }
//                 v is that of the slot in places.js. Each in the list is [number, share for the learned group, line]. 0 is always first
//                 and has no line. The shares make 1. A slot without any line is { v: 1, list: [[0, 1]] }
//   shares      the same without the lines, { "0": 0, "7": 0.8, "9": 0.1, "12": 0.1 }: what experiment_plans has of a slot
//
// Who gets what, by the group (trials.js): 0 and 1 always number 0, 2 every number in the entry alike, 3 by the shares. With `texts` off
// in the plan, or without an entry, it is number 0 for all.
import { SLOTS } from "./places.js";

export const TEXTS = {
  living: 3, each: 0.1, everyDays: 5, days: 28, //         with the leader; share of a challenger; days between two new ones in a slot; days for each
  least: 30, prior: 100, win: 0.95, out: 0.3, end: 0.8, // visitors on each side; the weight of the common mean, in visitors; how sure
  proof: 0.99, proofDays: 7,
  perDay: 10, capMs: 60000, windowDays: 89, //             new visitors a day a slot needs; the measure, in the question to the database
  numbers: 254, most: 240, failed: 3, pauseDays: 14, //    the last number; characters; drafts in a row that did not pass
};

// ---- in the plan ----------------------------------------------------------------------------

const SIGNS = /^[A-Za-z0-9 .,:;()'-]+$/;
const isNumber = (value) => Number.isInteger(value) && value >= 0 && value <= TEXTS.numbers;
const isShare = (value) => typeof value === "number" && value >= 0 && value <= 1;

// A safe copy of an entry, or null where there is nothing to go by: no list, one that does not begin with number 0, or one for other
// surroundings than those of today.
//   place   the slot, from placeOf()
// A line with another sign than these, one that is too long, a number that is there twice and whatever comes after the fourth are left out. The shares do not
// make 1 any more then, and number 0 leads: { v: 1, list: [[0, 1], [9, 0, "..."]] }.
export function safeText(place, value) {
  if (!value || typeof value !== "object" || value.v !== place.slot.v || !Array.isArray(value.list)) return null;
  const [first, ...others] = value.list;
  if (!Array.isArray(first) || first[0] !== 0) return null;
  const list = [[0, isShare(first[1]) ? first[1] : 0]];
  for (const one of others) {
    if (list.length > TEXTS.living) break;
    if (!Array.isArray(one) || !isNumber(one[0]) || !isShare(one[1]) || list.some(([number]) => number === one[0])) continue;
    if (typeof one[2] === "string" && one[2].length <= TEXTS.most && SIGNS.test(one[2])) list.push([one[0], one[1], one[2]]);
  }
  const sum = list.reduce((all, [, share]) => all + share, 0);
  return { v: value.v, list: Math.abs(sum - 1) < 0.001 ? list : list.map(([number, , ...text], i) => [number, i ? 0 : 1, ...text]) };
}

// What one visitor gets: [number, its share for the learned group, the line], the line "" for number 0.
//   entry     from the plan, or null
//   group     0 to 3
//   visitor   its name, 12 hex digits
//   key       the key of the slot
//   pickBy    the one of trials.js
// Each number draws for itself, so when a line comes or goes the others keep nearly all of their visitors.
export function textFor(entry, group, visitor, key, pickBy) {
  if (!entry || !(group > 1)) return [0, 1, ""];
  const { list } = entry;
  const shares = Array(1 + Math.max(...list.map(([number]) => number))).fill(0);
  for (const [number, share] of list) shares[number] = group === 2 ? 1 : share;
  const picked = pickBy(shares, visitor, key);
  const [number, share, text = ""] = list.find(([one]) => one === picked);
  return [number, share, text];
}

// The shares for an entry: sharesOf([7, 9, 12], 7) gives [[0, 0], [7, 0.8], [9, 0.1], [12, 0.1]], by the numbers. The lines are to be added.
//   living   the numbers that are in the plan, with the leader. 0 need not be among them. No more than two may be challengers
//   leader   its number, or 0
export function sharesOf(living, leader) {
  const numbers = [...new Set([0, leader, ...living])].sort((a, b) => a - b);
  const challengers = numbers.filter((number) => number && number !== leader).length;
  return numbers.map((number) => [number, number === leader ? Math.round((1 - TEXTS.each * challengers) * 1e4) / 1e4 : number ? TEXTS.each : 0]);
}

// An entry as shares, for a row of experiment_plans and for chanceOfText().
//   on   plan.texts. While that is off everybody gets number 0, and so do they without an entry: { "0": 1 }
export const sharesIn = (entry, on = true) => (entry && on ? Object.fromEntries(entry.list.map(([number, share]) => [number, share])) : { 0: 1 });

// The chance with which a visitor got number `c`, 0 to 1, within its own group and not over both as with a way written by hand. A challenger
// is rare in group 3, and that group stays longer because of other places. Taken together, a line would look worse or better than it is.
//   shares   { "0": 0, "7": 0.8, ... }
//   group    1, 2 or 3. null for any other, as those do not count
export function chanceOfText(shares, group, c) {
  if (group === 1) return c === 0 ? 1 : 0;
  if (group !== 2 && group !== 3) return null;
  if (!Object.hasOwn(shares, c)) return 0;
  return group === 2 ? 1 / Object.keys(shares).length : shares[c];
}

// ---- days --------------------------------------------------------------------------------------

// The number of a day like "2026-12-28", to count from one to another. The year begins in March here, so that a leap day is its last.
export function dayNo(day) {
  const [y, m, d] = day.split("-").map(Number);
  const year = m < 3 ? y - 1 : y;
  return 365 * year + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d;
}

// ---- verdicts -----------------------------------------------------------------------------------
//
// `rows` are always the answer to the question for one slot, one row for each day, group and number:
//   { day, grp: 2 or 3, c: the number, n, f1, f2, fx, fxx, whole }
//     n       visitors, a campaign as one
//     f1, f2  the sums of 1 / chance and of its square, the chance being that of chanceOfText()
//     fx, fxx   the sums of time / chance and of time * time / chance. The time is that in the whole maze on the first day, TEXTS.capMs at the most
//     whole   the sum of the times up to ten minutes, which only the page shows
// `off` are days that do not count although they are over: those on which the lines or the experiments were off, if only for an hour.
// `sureOf` is the one of trials.js.

const COLUMNS = ["n", "f1", "f2", "fx", "fxx"];
const addUp = (rows, number, counts) => rows.filter((r) => r.c === number && counts(r)).reduce((sums, r) => Object.fromEntries(COLUMNS.map((name) => [name, sums[name] + (Number(r[name]) || 0)])), { n: 0, f1: 0, f2: 0, fx: 0, fxx: 0 });
const isEnough = (sums) => sums.every(({ n, f1 }) => n >= TEXTS.least && f1 > 0);
const four = (value) => Math.round(value * 1e4) / 1e4;

// Every challenger of a slot against its leader, once a day.
//   days   { last,             the last day that is written down, "2026-12-27"
//            lead,             the number of the leader, 0 where no line leads
//            from: { "7": "2026-12-01", "9": "2026-12-20" },   for each living line the first whole day on which it was given (counts_from).
//                              Every number in it but `lead` is judged. 0 may be missing: it was always given
//            off: [] }         see above, may be left out
// Returns [{ number, what, sure, n, nLead, days }], only those about which something is to be done:
//   what   "lead"  it leads from now on, and the old leader leaves. At most one a day, the surest: any other that would lead as well is
//                  not named, and is held against the new one tomorrow
//          "out"   it leaves, as the leader is likely to be better
//          "end"   it leaves after TEXTS.days days. sure is a number: no difference was seen. sure is null: too few visitors
//   sure   how likely it is better than the leader, 0 to 1, or null while one of them has fewer than TEXTS.least visitors
//   n, nLead   the visitors of both on the days that count, and days: how many days those are
// "lead" is no proof that a line is better: see proofOf().
export function judgeSlot(rows, { last, lead, from, off = [] }, sureOf) {
  const found = [];
  for (const number of Object.keys(from).map(Number)) {
    const first = [from[number], from[lead] || ""].sort()[1];
    if (number === lead || !from[number] || first > last) continue;
    const counts = ({ day }) => day >= first && day <= last && !off.includes(day);
    const days = dayNo(last) - dayNo(first) + 1 - new Set(off.filter((day) => day >= first && day <= last)).size;
    const sums = [lead, number].map((one) => addUp(rows, one, counts));
    const sure = isEnough(sums) ? four(sureOf(sums)) : null;
    const isOver = days >= TEXTS.days;
    const what = sure !== null && sure >= (isOver ? TEXTS.end : TEXTS.win) ? "lead" : sure !== null && sure <= TEXTS.out ? "out" : isOver ? "end" : "";
    if (what) found.push({ number, what, sure, n: sums[1].n, nLead: sums[0].n, days });
  }
  const surest = found.filter(({ what }) => what === "lead").reduce((best, one) => (best && best.sure >= one.sure ? best : one), null);
  return found.filter((one) => one.what !== "lead" || one === surest);
}

// Whether the leader is proved better than no line, which is what may be called better. Only research visitors who came since it leads
// count, as the days before are those that made it the leader. It is looked at once a week, or luck would prove one sooner or later.
//   days   { last, lead, off } as above, and led: the day on which it took the lead
// Returns null on a day without a look and where no line leads, otherwise { proved, sure, n, nNone }. sure is null, and nothing proved, under
// TEXTS.least visitors on either side.
export function proofOf(rows, { last, lead, led, off = [] }, sureOf) {
  const age = lead && led ? dayNo(last) - dayNo(led) + 1 : 0;
  if (age <= 0 || age % TEXTS.proofDays) return null;
  const sums = [0, lead].map((one) => addUp(rows, one, ({ day, grp }) => grp === 2 && day >= led && day <= last && !off.includes(day)));
  const sure = isEnough(sums) ? four(sureOf(sums)) : null;
  return { proved: sure !== null && sure >= TEXTS.proof, sure, n: sums[1].n, nNone: sums[0].n };
}

// ---- whose turn it is --------------------------------------------------------------------------

const LIVING = ["ready", "in", "lead"];
const FAILED = ["failed", "declined"];

// How it stands with each slot: whether it may get a new line today, and if not, why. In the order in which they are served.
//   rows     all rows of experiment_texts, in any order: { day, part, place, slot, choice, state }. Those of another version of a slot are
//            passed over. choice is null for a draft that never got a number
//   perDay   { "old.note": 12.5 }, new visitors a day over the last 14 days. One that is missing had none
//   today    "2026-12-28"
// Returns [{ key, why, wait, last, living, perDay }]:
//   why      ""        it may have one
//            "over"    all numbers are used
//            "paused"  TEXTS.failed drafts in a row did not pass. After the pause each further one pauses it again, until one passes
//            "full"    TEXTS.living are living, with the leader
//            "early"   its last line is not TEXTS.everyDays days old
//            "quiet"   too few visitors
//   wait     for "paused" and "early" how many days that still takes, otherwise 0
//   last     the day of its last line that passed, "" for none
//   living   how many are living, the leader among them, be it a line or none
// Those that may have one come first, the one whose last line is the oldest before the others, and of two alike the busier one.
export function turnsOf(rows, perDay, today) {
  const turns = SLOTS.map(({ key, part, id, slot }) => {
    const mine = rows.filter((r) => r.part === part && r.place === id && r.slot === slot.v).sort((a, b) => (a.day < b.day ? 1 : -1));
    const passed = mine.filter((r) => r.choice !== null && r.choice !== undefined);
    const last = passed.length ? passed[0].day : "";
    const living = mine.filter((r) => LIVING.includes(r.state)).length + (mine.some((r) => r.state === "lead") ? 0 : 1);
    // One that never came to an answer says nothing about the slot.
    const drafts = mine.filter((r) => r.state !== "asked" && r.state !== "broken");
    const good = drafts.findIndex((r) => !FAILED.includes(r.state));
    const failed = good < 0 ? drafts.length : good;
    const pause = failed >= TEXTS.failed ? TEXTS.pauseDays - (dayNo(today) - dayNo(drafts[0].day)) : 0;
    const early = last ? TEXTS.everyDays - (dayNo(today) - dayNo(last)) : 0;
    const many = Object.hasOwn(perDay, key) ? perDay[key] : 0;
    const why = passed.some((r) => r.choice >= TEXTS.numbers) ? "over" : pause > 0 ? "paused" : living >= TEXTS.living ? "full" : early > 0 ? "early" : !(many >= TEXTS.perDay) ? "quiet" : "";
    return { key, why, wait: why === "paused" ? pause : why === "early" ? early : 0, last, living, perDay: many };
  });
  return turns.sort((a, b) => (a.why ? 1 : 0) - (b.why ? 1 : 0) || (a.last < b.last ? -1 : a.last > b.last ? 1 : 0) || b.perDay - a.perDay);
}

// The keys of the slots that may have a new line today, the next one first.
export const freeSlots = (rows, perDay, today) => turnsOf(rows, perDay, today).filter(({ why }) => !why).map(({ key }) => key);
