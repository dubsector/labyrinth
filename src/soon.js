// @ts-check
// On a Labyrinth in another account: each visit goes to the dashboard as soon as it is
// over, so that the Live page there shows it as early as one of its own. Visits that end
// within the same second go together. What was sent is saved here with a mark next to
// double10, and what could not be sent without it: the round of every minute (node.js)
// sends that later. So nothing is lost when the line is down or there are many at once, up
// to a hundred in one second (cutRows in node.js).
//
// Called after the bot has gone, so no bot waits for it.
import { HEADER, LINK, readLink, signed } from "./link.js";

export const SOON = { gather: 1000, apart: 2000, rows: 50, rest: 60000, wait: 5000 };
// Of this copy of the Worker. A request only takes plain records out of it, never the
// work of another request.
let queue = [], took = 0, restUntil = 0;
export const forgetSoon = () => void ([queue, took, restUntil] = [[], 0, 0]);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const rowOf = ({ point, t }) => ({ t, i: point.indexes[0], b: point.blobs, d: point.doubles });
const marked = (point) => ({ ...point, doubles: point.doubles.map((n, i) => (i === 9 ? n + 2 : n)) });

async function sent(link, rows, now) {
  const body = JSON.stringify({ rows });
  if (body.length > LINK.bytes) return false;
  const head = await signed(link, { door: "now", at: Math.floor(now / 1000), turn: now, body });
  // Without an answer nobody knows whether the visits were saved there. The very same call
  // is made once more then: it is good for one time only, so "again" says that they were.
  const first = await called(link, head, body);
  if (first === 200) return true;
  if (first && first < 500) return false;
  const second = await called(link, head, body);
  return second === 200 || second === 409;
}
async function called(link, head, body) {
  try {
    const res = await fetch(`${link.url}/node/now`, {
      method: "POST",
      headers: { "content-type": "application/json", [HEADER]: head },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(SOON.wait),
    });
    if (res.body) await res.body.cancel();
    return res.status;
  } catch {
    return 0;
  }
}

async function soon(env, link, point) {
  const mine = { point, t: Math.floor(Date.now() / 1000) };
  if (Date.now() < restUntil || queue.length >= SOON.rows * 4) return env.LABYRINTH_AE.writeDataPoint(point);
  queue.push(mine);
  await sleep(SOON.gather);
  while (queue.includes(mine)) {
    const now = Date.now(), wait = took + SOON.apart - now;
    if (wait > 0) {
      await sleep(Math.min(wait, SOON.apart));
      continue;
    }
    took = now;
    const all = queue.splice(0, SOON.rows);
    const gone = now >= restUntil && (await sent(link, all.map(rowOf), now));
    if (!gone && now >= restUntil) restUntil = now + SOON.rest;
    for (const one of all) env.LABYRINTH_AE.writeDataPoint(gone ? marked(one.point) : one.point);
  }
}

// The settings, with a store for visits that sends them on first.
export function sendingSoon(env, ctx) {
  const link = readLink(env.LABYRINTH_LINK);
  if (!link || !env.LABYRINTH_AE) return env;
  return { ...env, LABYRINTH_AE: { writeDataPoint: (point) => ctx.waitUntil(soon(env, link, point)) } };
}
