// The key that runs out. A planted key opens the made-up company's API, and here it is good
// for a few minutes only. The long lists come a page at a time, and when the key has run
// out the answer says where to renew it. Renewing is slow, and the first time the place in
// the list is lost with it, so it begins again at page 1. After three renewals, or 60 pages,
// the key is locked, and that holds for a day.
//
// Whether a program renews by itself says what it is: a real client library does, a plain
// script stops at the first refusal, and an agent reads what the answer says.
//
// A module of the maze (maze.js), only loaded once one of its addresses is asked for with a
// key: the lists of orders and invoices, and the renewal. One record, an export and all
// others stay as they are, and so does an answer to somebody without a key. Both keys go on
// working here, the one that ran out and the new one, as it is the visitor who is
// remembered. The new one is a marked password (lures.js) like all the others.
import { doorFor, recordsAt, turnedAway } from "./api.js";
import { dayOf } from "./decoys.js";
import { wayWait } from "./waits.js";
import { perPage, wording } from "./wording.js";
import { has } from "./world.js";

const DAY = 86400;
export const RENEW_PAGES = 60;
export const RENEWALS = 3;
export const RENEW_PER_DAY = 100;
// About how many seconds a key is good for, as each installation has a number of its own near
// it (waits.js), and how long a page and a renewal take.
export const RENEW_WAYS = [
  { good: 180, holdMs: 5000, renewMs: 20000 },
  { good: 120, holdMs: 5000, renewMs: 20000 },
  { good: 120, holdMs: 8000, renewMs: 12000 },
];
export const RENEW_TEXTS = {
  locked: ["key locked", "key is locked", "locked key", "this key is locked"],
  lockedFor: ["{why} Key locked for 24 hours.", "{why} The key is locked until this time tomorrow.", "{why} This key cannot be used for 24 hours.", "{why} It is locked for a day."],
  renewals: ["Too many renewals.", "Renewed too often.", "The key was renewed too many times.", "No renewals left."],
  requests: ["Too many requests.", "Over the limit of requests.", "The limit of requests was reached.", "No requests left."],
  early: ["not expired", "still valid", "key not expired", "too early to renew"],
  good: ["This key is still good.", "The key you have still works.", "Nothing to renew yet, the key is valid.", "Renew it once it has expired."],
  expired: ["key expired", "expired key", "key has expired", "key no longer valid"],
  renew: ["Expired. Renew here.", "This key ran out. Get the next one here.", "The time of this key is over. It can be renewed.", "Renew the key and ask again."],
  header: ["The key expired", "Key expired", "The key has run out", "Expired"],
  session: ["wrong session", "session changed", "old session", "session ended"],
  older: ["This belongs to an older session. Start again.", "The list was begun with another key. Begin at the first page.", "This place in the list went with the old key. Start at page 1.", "Pages are counted for each key. Start from the beginning."],
  unlocked: ["The key was unlocked on {day}.", "This key works again since {day}.", "Unlocked on {day}.", "The lock was taken off on {day}."],
};
const says = wording(RENEW_TEXTS, "renew");
const LISTS = /^\/api\/v1\/(orders|invoices)\/?$/;
const RENEWS = /^\/api\/v1\/keys\/renew\/?$/;
const RENEW_AT = "/api/v1/keys/renew";

const whole = (value, most) => (Number.isInteger(value) && value >= 0 && value <= most ? value : 0);
// What is remembered: lap, one more than the renewals so far; from, when this key began;
// pages, how many were given; again, 1 while a list has to begin at page 1; good, how long
// this key is good for, as it was told; end, when it was locked. noteVisit (memory.js) never
// takes a lap or an end back. `before` is how long it was until 0.47.0, when that was not kept.
function stateOf(row, now, before) {
  const had = row && row.state;
  if (!had || !(whole(had.lap, RENEWALS + 1) >= 1) || !(Number(had.from) > 0) || Number(had.from) > now + 60) return null;
  return { lap: had.lap, from: Math.floor(had.from), pages: whole(had.pages, 1000), again: had.again === 1 ? 1 : 0, good: whole(had.good, 600) || before, ...(Number(had.end) > 0 ? { end: Math.floor(had.end) } : {}) };
}

//   visit: from maze.js. Returns { decoy, via }, or null where it is not for this module.
export function answer(request, url, visit, { secret, host, planting }) {
  const list = (LISTS.exec(url.pathname) || [])[1];
  if ((!list && !RENEWS.test(url.pathname)) || visit.closed || !has("api") || !planting) return null;
  // The lists are for reading. A change that is sent to one is answered in api.js.
  if (list && request.method !== "GET" && request.method !== "HEAD") return null;
  const { now, variant } = visit;
  const way = RENEW_WAYS[variant] || RENEW_WAYS[0];
  const door = doorFor(request, url, { secret, now: now * 1000, planting, host });
  const via = door.via;
  if (door.door !== "open") return { decoy: turnedAway(door), via };

  const keep = (state) => {
    if (request.method !== "HEAD") visit.next = state;
  };
  const made = (status, body, action, more = {}) => ({
    decoy: { kind: "renew", family: "renew", status, action, tag: `maze:renew:${variant + 1}`, type: "application/json; charset=utf-8", body: `${JSON.stringify(body, null, 1)}\n`, ...(door.used ? { used: door.used } : {}), ...more },
    via,
  });
  const locked = (state, why, action) => {
    const wait = Math.max(60, state.end + DAY - now);
    keep(state);
    return made(429, { error: says("locked"), message: says("lockedFor", { why: says(why) }), retry_after: wait }, action, { quick: true, headers: { "retry-after": String(wait) } });
  };
  const good = wayWait("renew", way.good);
  const had = stateOf(visit.row, now, way.good);
  const back = Boolean(had && had.end && now >= had.end + DAY);
  const state = had && !back ? had : { lap: 1, from: now, pages: 0, again: 0, good };
  const many = state.lap > RENEWALS;
  if (state.end) return locked(state, many ? "renewals" : "requests", "the key is locked until tomorrow");
  if (visit.over) return locked({ ...state, end: now }, "requests", "past its requests for the day");
  const left = state.from + state.good - now;

  if (!list) {
    if (left > 0) {
      keep(state);
      return made(409, { error: says("early"), message: says("good"), expires_in: Math.min(left, state.good) }, "wanted to renew too early", { quick: true });
    }
    if (many) return locked({ ...state, end: now }, "renewals", "past its last renewal, the key is locked");
    const next = { lap: state.lap + 1, from: now + Math.round(way.renewMs / 1000), pages: state.pages, again: state.lap === 1 ? 1 : 0, good };
    const key = planting.lures.password({ hop: state.lap - 1 }, planting.who, "renewed");
    if (!key) return null;
    keep(next);
    return made(200, { key, expires_in: good, renew_url: `https://${url.hostname}${RENEW_AT}` }, `renewed the key, ${state.lap} of ${RENEWALS}`, { holdMs: way.renewMs, lure: { shown: ["P1"], note: "", place: "renewed" } });
  }

  if (left <= 0) {
    if (many) return locked({ ...state, end: now }, "renewals", "past its last renewal, the key is locked");
    keep(state);
    return made(401, { error: says("expired"), message: says("renew"), renew_url: `https://${url.hostname}${RENEW_AT}` }, `the key ran out, ${state.lap - 1} of ${RENEWALS} renewals so far`, { quick: true, headers: { "www-authenticate": `Bearer error="invalid_token", error_description="${says("header")}"` } });
  }
  const said = url.searchParams.get("page");
  const page = said && /^[1-9]\d{0,5}$/.test(said) ? Number(said) : 1;
  if (state.again && page > 1) {
    keep(state);
    return made(409, { error: says("session"), message: says("older"), next: `/api/v1/${list}?page=1` }, "lost its place in the list", { quick: true });
  }
  if (state.pages >= RENEW_PAGES) return locked({ ...state, end: now }, "requests", `had its ${RENEW_PAGES} pages, the key is locked`);
  const size = perPage();
  const { data, total } = recordsAt(list, page, size, now * 1000);
  const pages = Math.ceil(total / size);
  keep({ ...state, pages: state.pages + 1, again: 0 });
  const body = { data, page, per_page: size, pages, total, key_expires_in: Math.min(left, state.good), ...(page < pages ? { next: `/api/v1/${list}?page=${page + 1}` } : {}), ...(back ? { message: says("unlocked", { day: dayOf(had.end + DAY) }) } : {}) };
  return made(200, body, `page ${state.pages + 1} of ${RENEW_PAGES}, renewed ${state.lap - 1} times, ${door.said}`, { holdMs: way.holdMs });
}
