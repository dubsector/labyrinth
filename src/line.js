// The waiting line: an export of all invoices that never gets ready. Whoever asks
// for it is told its place in a line, and to look again in about half a minute.
// The place gets better with every look. Then the worker is restarted and it is
// far back again, then the file is nearly there and the storage is full. After
// 20 looks the exports are down until tomorrow, and that holds for a day.
//
// Whoever comes back after that hears what became of its export, and may put it
// in the line again. A module of the maze (maze.js), which remembers how far each
// visitor is. Here it is only worked out what to say; the portal (portal.js) and
// the API (api.js) say it. There is no line and no file, and nothing a visitor
// sends is in any answer.
import { hmac } from "./hmac.js";
import { waitOf } from "./waits.js";
import { oneFor, wording } from "./wording.js";
import { numbers } from "./world.js";

export const LINE_CHECKS = 20;
const KIND = 5; // Seconds somebody may be early.
// What everybody was told to wait until 0.47.0, when that was not remembered.
const TOLD = 30;
const DAY = 86400;
// start: the first place. back: the look at which it is far back again. hold: how long an answer takes.
export const LINE_WAYS = [
  { start: 9, back: 4, holdMs: 5000 },
  { start: 14, back: 9, holdMs: 5000 },
  { start: 31, back: 6, holdMs: 5000 },
  { start: 14, back: 5, holdMs: 8000 },
];
const PREPARING = 18;
const FULL = 19;

export const LINE_TEXTS = {
  queued: ["Queued. You are number {n}.", "In the line now. You are number {n}.", "Your export was put in the line. It is number {n}.", "Accepted. {n} in the line."],
  already: ["Already queued. You are number {n}.", "This export is in the line already, as number {n}.", "One of yours is waiting already. It is number {n}.", "Nothing new was queued. Yours is still number {n}."],
  place: ["You are number {n}.", "Number {n} in the line.", "Still waiting, number {n}.", "Your export is number {n}."],
  restarted: ["The worker was restarted. You are number {n}.", "The export service was started again. You are number {n} now.", "The line was built anew after a restart. Yours is number {n}.", "Restart of the worker. Now number {n}."],
  nearly: ["Preparing the file, {done} percent.", "Writing the file, {done} percent done.", "Your file is being made. {done} percent.", "In work, {done} of 100."],
  full: ["The storage was full. Queued again, you are number {n}.", "No room left for the file. It is in the line again, as number {n}.", "Writing failed, the disk was full. Tried again soon, number {n}.", "Out of storage. Back in the line at number {n}."],
  down: ["Exports are down for maintenance until tomorrow.", "No exports until tomorrow, the service is being worked on.", "The export service is off for maintenance. It is back tomorrow.", "Maintenance. Exports go on tomorrow."],
  none: ["This export is not in the line.", "No such export in the line.", "There is no export with this number.", "This number is not waiting here."],
  cancelled: ["Your export {id} was cancelled by maintenance. You were number {n}.", "Export {id} was dropped during maintenance. It was number {n}.", "The maintenance ended your export {id}, which was number {n}.", "Export {id} did not survive the maintenance. Its place was {n}."],
  again: ["Queue it again?", "Put it in the line again?", "Start it once more?", "Should it be queued again?"],
};
const says = wording(LINE_TEXTS, "line");
// How far the file is before the storage is full, and how much longer the line is here than elsewhere.
export const NEARLY = [96, 91, 92, 93, 94, 95, 97, 98];
const nearly = () => oneFor("line|nearly", NEARLY);
const longer = () => oneFor("line|longer", [0, 1, 2, 3, 4, 5, 6, 7]);

const text = new TextEncoder();
const seedOf = (secret, who, id) => {
  const b = hmac(secret, text.encode(`line|${who}|${id}`));
  return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
};
// The place at every look, 0 to 20. The line is longer on Mondays, the day it was begun counts.
export function placesOf(secret, who, id, way, began) {
  const n = numbers(seedOf(secret, who, id));
  const monday = new Date(began * 1000).getUTCDay() === 1;
  const start = way.start + longer() + n.next(3) + (monday ? 6 + n.next(5) : 0);
  // From one place down to another in so many looks, a smaller one each time.
  const down = (from, to, looks) => {
    const between = Array.from({ length: from - to - 1 }, (_, i) => to + 1 + i);
    return [...n.some(between, looks - 1).sort((a, b) => b - a), to];
  };
  const before = way.back - 1;
  const first = down(start, Math.max(1, Math.min(Math.round(start * 0.4), start - before)), before);
  const far = Math.max(start, PREPARING - way.back + 2) + 2 + n.next(4);
  const second = [far, ...down(far, 1, PREPARING - 1 - way.back)];
  return [start, ...first, ...second, 1, 3, 2];
}

export const newId = (secret, who, now) => 1000 + (seedOf(secret, who, `new ${now}`) % 9000);
const sound = (s) => Boolean(s) && [s.id, s.step, s.began].every(Number.isInteger) && s.id >= 1000 && s.id <= 9999 && s.step >= 0 && s.step <= LINE_CHECKS && s.began > 0;

// What to say, or null where there is nothing.
//   visit:  from maze.js. It gets `next`, what is to be remembered.
//   id:     the export looked at, 0 for whoever asks for a new one
//   again:  whether it asked to be put in the line again
// Returns { id, state, say, place, progress, wait, holdMs, action, asks }.
export function inLine(visit, { secret, id = 0, again = false }) {
  if (!visit || visit.closed) return null;
  const { now, who, variant } = visit;
  const way = LINE_WAYS[variant] || LINE_WAYS[0];
  const had = visit.row && sound(visit.row.state) ? visit.row.state : null;
  const last = had ? visit.row.at : 0;
  const wait = waitOf("look");
  const go = (state, out) => {
    visit.next = state.end ? state : { ...state, wait };
    return { id: state.id, wait, holdMs: way.holdMs, progress: 0, ...out };
  };
  const down = (state) => go(state, { state: "down", place: 0, say: says("down"), wait: Math.max(60, (state.end || now) + DAY - now), holdMs: 0, action: "the exports are down until tomorrow" });
  if (visit.over) return down(had ? { ...had, end: had.end || now } : { id: id || newId(secret, who, now), step: 0, began: now, end: now });
  if (had && had.end && now < had.end + DAY) return down(had);

  if (had && id && id !== had.id) return go(had, { state: "none", place: 0, say: says("none"), holdMs: 0, action: "looked for the export of another" });

  const start = () => {
    const state = { id: newId(secret, who, now), step: 0, began: now };
    const [place] = placesOf(secret, who, state.id, way, now);
    return go(state, { state: "queued", place, say: says("queued", { n: place }), action: had ? "put its export in the line again" : "asked for all invoices, put in the line" });
  };
  // It ended, or was left alone for a day.
  if (had && (had.end || now >= last + DAY)) {
    if (again || (had.told && !id)) return start();
    const place = placesOf(secret, who, had.id, way, had.began)[had.step];
    return go({ ...had, end: had.end || last, told: 1 }, { state: "cancelled", place, say: says("cancelled", { id: had.id, n: place }), asks: says("again"), action: "came back for its export another day" });
  }
  if (!id && !had) return start();
  // One that is not known is taken as its own: another copy may have given it out.
  const state = had || { id, step: 0, began: now };
  const places = placesOf(secret, who, state.id, way, state.began);
  // Asking for another one while there is one in the line shows that one.
  if (!id) return go(state, { state: "queued", place: places[state.step], say: says("already", { n: places[state.step] }), action: "asked for all invoices again" });
  if (state.step >= LINE_CHECKS) return down({ ...state, end: now });
  const step = state.step + 1;
  const place = places[step];
  const early = had && now - last < (had.wait || TOLD) - KIND ? ", early" : "";
  const next = { ...state, step };
  const action = `look ${step} of ${LINE_CHECKS}`;
  if (step === way.back) return go(next, { state: "queued", place, say: says("restarted", { n: place }), action: `${action}, far back again${early}` });
  if (step === PREPARING) return go(next, { state: "running", place: 0, progress: nearly(), say: says("nearly", { done: nearly() }), action: `${action}, nearly ready${early}` });
  if (step === FULL) return go(next, { state: "queued", place, say: says("full", { n: place }), action: `${action}, storage full${early}` });
  return go(next, { state: "queued", place, say: says("place", { n: place }), action: `${action}, number ${place}${early}` });
}

// What the record needs of such an answer, whoever words it. An end is said at once.
export const lineDecoy = (visit, said) => ({ kind: "queue", family: "line", action: said.action, tag: `maze:line:${visit.variant + 1}`, ...(said.holdMs ? { holdMs: said.holdMs } : { status: said.state === "down" ? 503 : 404, quick: true }) });
