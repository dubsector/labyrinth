// @ts-check
// Tells the room behind the Live page (room.js) that a visit began, and that it is over.
// Both go out beside the answer: no bot and no site ever waits for the room. Where it is
// slow, full, switched off or gone, this copy of the Worker leaves it alone for a while,
// and the Live page shows the records instead, as it does without a room.
import { ROOM } from "./room.js";

//   first   a visit that is over within this time is told of once, at its end
export const BESIDE = { first: 1000, wait: 2000, rest: 60000, most: 600000 };
let restUntil = 0, fails = 0;
export const forgetBeside = () => void ([restUntil, fails] = [0, 0]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export const hasRoom = (env) => Boolean(env && env.LABYRINTH_ROOM && typeof env.LABYRINTH_ROOM.idFromName === "function");
const roomOf = (env) => env.LABYRINTH_ROOM.get(env.LABYRINTH_ROOM.idFromName(ROOM.name));
/** @param {any} [init] */
export const joinRoom = (env, init) => roomOf(env).fetch("https://room.invalid/socket", init);

// How the room knows whose connection it is: a seal of the address, never the address.
export async function personMark(env, email) {
  const bytes = (text) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey("raw", bytes(String(env.LABYRINTH_COOKIE_SECRET || "none")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const seal = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes(`room.${String(email).toLowerCase()}`)));
  return [...seal.slice(0, 16)].map((n) => n.toString(16).padStart(2, "0")).join("");
}

// { status, said }, or status 0 where there was no answer in time.
/** @type {(env: any, what: string, body?: any, wait?: number) => Promise<{ status: number, said: any }>} */
export async function askRoom(env, what, body = null, wait = BESIDE.wait) {
  if (!hasRoom(env)) return { status: 0, said: null };
  let timer;
  try {
    const answer = roomOf(env)
      .fetch(`https://room.invalid/${what}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined)
      .then(async (res) => ({ status: res.status, said: await res.json() }));
    // Not by a signal: a room that hangs may not listen to one.
    return await Promise.race([answer, new Promise((done) => (timer = setTimeout(done, wait, { status: 0, said: null })))]);
  } catch {
    return { status: 0, said: null };
  } finally {
    clearTimeout(timer);
  }
}

// What came and went. Says whether somebody is watching, or null where nobody knows.
export async function tellRoom(env, visits, wait = BESIDE.wait) {
  if (!hasRoom(env) || Date.now() < restUntil) return null;
  const { status, said } = await askRoom(env, "visits", visits, wait);
  if (status === 200) {
    fails = 0;
    return Boolean(said && said.watching);
  }
  // Full lasts until midnight. Off may be switched on again, and anything else may be over
  // in a minute. Many visits can fail at once, and that counts as one failure.
  if (status === 429) restUntil = Date.now() + BESIDE.most;
  else if (Date.now() >= restUntil) restUntil = Date.now() + (status === 403 ? BESIDE.rest : Math.min(BESIDE.most, BESIDE.rest * 2 ** fails++));
  return null;
}

// Its number: 40 bits by chance, with the number of the account in front.
const WIDE = 2 ** 40;
export const freshNumber = () => parseInt([...crypto.getRandomValues(new Uint8Array(5))].map((byte) => byte.toString(16).padStart(2, "0")).join(""), 16);
export const isNumber = (n) => Number.isInteger(n) && n >= 0 && n < WIDE;

// A visit as the room keeps it, out of its record (record.js).
//   from, until   when it began and when it is over at the latest, in ms. until is 0 for
//                 one that is over
export function visitOf(point, { number, from, until = 0 }) {
  const { blobs, doubles, indexes } = point;
  const account = Math.floor(doubles[9] / 2);
  return {
    id: account * WIDE + number, account, t: from, until, ip: indexes[0], path: blobs[0], kind: blobs[1], asn: blobs[4], country: blobs[6], city: blobs[7],
    spot: doubles[0], ms: doubles[1], stayed: doubles[2],
  };
}

// Whether a visit is still going on a moment after it began.
export const isLong = (stay) => Promise.race([stay.then(() => false), sleep(BESIDE.first).then(() => true)]);

//   point   its record, as far as it is known at the start
//   mostMs  how long the answer takes, if the bot stays
//   stay    settles once the bot has left: { heldMs, completed }
export async function besideVisit(env, point, mostMs, stay) {
  const from = Date.now(), number = freshNumber();
  if (await isLong(stay)) await tellRoom(env, { enter: [visitOf(point, { number, from, until: from + mostMs + 5000 })] });
  const how = await stay;
  const doubles = [...point.doubles];
  // The same numbers as in the record, by which the page tells that both are one visit.
  doubles[1] = how.heldMs === undefined ? 0 : Math.max(1, Math.round(how.heldMs));
  doubles[2] = how.completed ? 1 : 0;
  await tellRoom(env, { leave: [visitOf({ ...point, doubles }, { number, from })] });
}
