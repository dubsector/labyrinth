// @ts-check
// On a Labyrinth in another account: each visit goes to the dashboard as soon as it is
// over, so that the Live page there shows it as early as one of its own. Visits that end
// within the same second go together. What was sent is saved here with a mark next to
// double10, and what could not be sent without it: the round of every minute (node.js)
// sends that later. So nothing is lost when the line is down or there are many at once, up
// to a hundred in one second (cutRows in node.js).
//
// Called after the bot has gone, so no bot waits for it.
//
// That a visit has begun is sent as well, for as long as somebody has the Live page open
// there. The dashboard says so in its answers. Nothing of that is ever saved or sent again.
import { HEADER, LINK, readLink, signed } from "./link.js";
import { freshNumber, isLong } from "./beside.js";

export const SOON = { gather: 1000, apart: 2000, rows: 50, rest: 60000, wait: 5000, unwatched: 60000, unheard: 600000 };
// Of this copy of the Worker. A request only takes plain records out of it, never the
// work of another request.
let queue = [], took = 0, restUntil = 0, quietUntil = 0;
export const forgetSoon = () => void ([queue, took, restUntil, quietUntil] = [[], 0, 0, 0]);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const rowOf = ({ point, t, v, u }) => ({ t, i: point.indexes[0], b: point.blobs, d: point.doubles, v, ...(u ? { u } : {}) });
const marked = (point) => ({ ...point, doubles: point.doubles.map((n, i) => (i === 9 ? n + 2 : n)) });

async function sent(link, all, now) {
  const rows = all.filter((one) => !one.u).map(rowOf), starts = all.filter((one) => one.u).map(rowOf);
  const body = JSON.stringify({ rows, ...(starts.length ? { starts } : {}) });
  if (body.length > LINK.bytes) return false;
  const head = await signed(link, { door: "now", at: Math.floor(now / 1000), turn: now, body });
  // Without an answer nobody knows whether the visits were saved there. The very same call
  // is made once more then: it is good for one time only, so "again" says that they were.
  const first = await called(link, head, body);
  if (first === 200) return true;
  // A dashboard from before there were starts wants none.
  if (first && !rows.length) quietUntil = now + SOON.unheard;
  if (!rows.length) return true;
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
    if (res.status === 200) {
      const { watching } = await res.json().catch(() => ({}));
      if (!watching) quietUntil = Date.now() + (watching === false ? SOON.unwatched : SOON.unheard);
      else quietUntil = 0;
    } else if (res.body) await res.body.cancel();
    return res.status;
  } catch {
    return 0;
  }
}

async function soon(env, link, point, v) {
  const mine = { point, v, t: Math.floor(Date.now() / 1000) };
  if (Date.now() < restUntil || queue.length >= SOON.rows * 4) return env.LABYRINTH_AE.writeDataPoint(point);
  queue.push(mine);
  await sleep(SOON.gather);
  await sendWith(env, link, mine);
}
async function sendWith(env, link, mine) {
  while (queue.includes(mine)) {
    const now = Date.now(), wait = took + SOON.apart - now;
    if (wait > 0) {
      await sleep(Math.min(wait, SOON.apart));
      continue;
    }
    took = now;
    const all = queue.splice(0, SOON.rows);
    const gone = now >= restUntil && (await sent(link, all, now));
    if (!gone && now >= restUntil) restUntil = now + SOON.rest;
    for (const one of all) if (!one.u) env.LABYRINTH_AE.writeDataPoint(gone ? marked(one.point) : one.point);
  }
}

// The settings, with a store for visits that sends them on first. number: of the visit,
// where its start was sent as well.
export function sendingSoon(env, ctx, number = freshNumber()) {
  const link = readLink(env.LABYRINTH_LINK);
  if (!link || !env.LABYRINTH_AE) return env;
  return { ...env, LABYRINTH_AE: { writeDataPoint: (point) => ctx.waitUntil(soon(env, link, point, number)) } };
}

// A visit has begun. Told once it has lasted a moment, and only while somebody watches.
export async function startSoon(env, number, point, mostMs, stay) {
  const link = readLink(env.LABYRINTH_LINK), t = Date.now();
  const deaf = () => Date.now() < Math.max(quietUntil, restUntil) || queue.length >= SOON.rows * 2;
  if (!link || !env.LABYRINTH_AE || deaf() || !(await isLong(stay)) || deaf()) return;
  const mine = { point, v: number, t: Math.floor(t / 1000), u: t + mostMs + 5000 };
  queue.push(mine);
  await sendWith(env, link, mine);
}
