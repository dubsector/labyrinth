// How long one bot will wait, worked out while it is here. The daily learning
// (pacing.js) knows what a kind of bot does; this knows what this one did a
// minute ago.
//
// A tool that gives up does so after a set time, the same on every request. So
// the first time one hangs up says where that is, and from then on its answers
// finish just before it. One that never hangs up is kept a little longer each
// time, up to the longest allowed. Now and then an answer goes past the point
// where it gave up, to see whether that still holds.
//
// The trap never pauses for more than two seconds while it sends, so a hang-up
// is the tool's limit for the whole answer and not for a silence.
//
// What is known is kept in memory, and in Cloudflare's cache of the data centre
// the bot comes in through. What the hourly run worked out for networks that
// came before (returning.js) is the starting point for the rest. No key-value
// writes, and nothing a bot is made to wait for.
import { networkOf } from "./budget.js";
import { hashUnit } from "./pacing.js";

export const PATIENCE = {
  floorMs: 2000,
  climb: 2,
  // Sooner than this is a bot that reads a few bytes and leaves.
  earlyMs: 3000,
  // A hang-up is noticed late, so the answer has to end this much before it.
  under: 0.9,
  marginMs: 1700,
  // Two hang-ups this close together are the same limit.
  close: 0.2,
  // How far past the limit an answer goes to see if it still holds, and after
  // how many answers: sooner while it was seen only once.
  probe: 1.3,
  probeAfter: [4, 4, 8],
  most: 4096,
  forMs: 30 * 60 * 1000,
  cacheS: 24 * 3600,
  // This share of networks keeps the wait as it was, to compare with.
  holdout: 0.1,
};

const num = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const blank = () => ({ level: 0, sat: 0, limit: 0, agreed: 0, n: 0 });
const underLimit = (limit) => Math.max(PATIENCE.floorMs, Math.min(PATIENCE.under * limit, limit - PATIENCE.marginMs));

export const isHeldOut = (ip) => hashUnit(`${networkOf(ip)}|as before`) < PATIENCE.holdout;

// What is kept elsewhere is read back as numbers within reason, or not at all.
export function cleanPatience(doc) {
  if (!doc || typeof doc !== "object") return null;
  const within = (value) => Math.min(3600000, Math.round(num(value)));
  return { level: within(doc.level), sat: within(doc.sat), limit: within(doc.limit), agreed: Math.min(2, Math.round(num(doc.agreed))), n: Math.min(99, Math.round(num(doc.n))) };
}

// How long the next answer is held: `start` is the guess for this kind of bot.
// The way that means "as long as allowed" (bold) is that until the first
// hang-up. Going for the longest again would hold the bot for hardly more than
// it takes to reach the same point, and one that got its answer comes back more
// often than one that gave up. A door is never held for longer than this bot has already sat through:
// behind one that a crawler gives up on is everything it would still have asked
// for. It is the files that find out how much further it goes.
export function waitFor(state, { start, maxMs, bold = false, door = false }) {
  const known = state || blank();
  if (bold && !known.agreed) return maxMs;
  if (door && !known.limit) return Math.min(maxMs, Math.max(start, known.sat));
  return Math.min(maxMs, known.level || start);
}

// Whether the next full answer should go past the limit, and how long it then
// takes. Asking counts as doing it.
export function probeFor(state, maxMs) {
  if (!state || !state.limit || state.n < PATIENCE.probeAfter[state.agreed]) return 0;
  state.n = 0;
  return Math.min(maxMs, Math.round(state.limit * PATIENCE.probe));
}

// One answer is over: planned for `plannedMs`, held for `heldMs`, read to the
// end or not. Returns whether anything worth keeping changed.
export function noteAnswer(state, { plannedMs, heldMs, completed }, maxMs) {
  const planned = num(plannedMs);
  const { level, limit } = state;
  if (completed) {
    state.sat = Math.max(state.sat, planned);
    if (limit) {
      state.n++;
      // Read to the end past where it once gave up: that was not its limit.
      if (planned > limit * (state.agreed < 2 ? PATIENCE.under + 0.01 : 1.05)) Object.assign(state, { limit: 0, agreed: 0, n: 0 });
      else return false;
    }
    // Many come at once, all held for the same: only the first of them says
    // something new, since the rest took less than the level is by then.
    if (planned < level) return false;
    state.level = Math.min(maxMs, Math.round(planned * PATIENCE.climb));
    return state.level !== level || state.limit !== limit;
  }
  const at = num(heldMs);
  if (at < PATIENCE.earlyMs) return false;
  const same = limit && Math.abs(at - limit) <= limit * PATIENCE.close;
  state.limit = Math.round(same ? Math.min(limit, at) : at);
  state.agreed = same ? Math.min(2, state.agreed + 1) : 1;
  state.n = 0;
  state.level = Math.min(maxMs, Math.round(underLimit(state.limit)));
  return state.level !== level || state.limit !== limit;
}

const hex = (text) => [0, 1, 2, 3].map((i) => Math.floor(hashUnit(`${i}|${text}`) * 4294967296).toString(16).padStart(8, "0")).join("");

// cache is Cloudflare's, or null where there is none. Its addresses are on a
// host that does not exist, so no visitor can ask for one.
export function createPatience({ cache = null } = {}) {
  const held = new Map();
  const addressOf = (key) => `https://patience.labyrinth.invalid/${hex(key)}`;
  return {
    // What is known of this visitor. later() is given whatever may finish after
    // the answer has begun, and limitOf(network) says what the hourly run found.
    of(ip, stack, { now = Date.now(), later = null, limitOf = null } = {}) {
      const network = networkOf(ip);
      const key = `${network}|${stack || ""}`;
      const had = held.get(key);
      if (had && now - had.at < PATIENCE.forMs) {
        had.at = now;
        return had;
      }
      const entry = { key, at: now, state: blank() };
      const limit = num(limitOf && limitOf(network));
      if (limit) Object.assign(entry.state, { limit, agreed: 2, level: Math.round(underLimit(limit)) });
      held.delete(key);
      held.set(key, entry);
      if (held.size > PATIENCE.most) held.delete(held.keys().next().value);
      // This answer goes by what is known here; the next one by this as well.
      if (cache && later) {
        const before = entry.state;
        const was = JSON.stringify(before);
        later(
          cache
            .match(addressOf(key))
            .then(async (res) => {
              const found = res && cleanPatience(await res.json());
              if (!found || entry.state !== before || JSON.stringify(before) !== was) return;
              entry.state = found;
              console.log("labyrinth", "remembered how long it waits");
            })
            .catch(() => {})
        );
      }
      return entry;
    },
    note(entry, answer, maxMs) {
      if (!noteAnswer(entry.state, answer, maxMs) || !cache) return null;
      const body = JSON.stringify(entry.state);
      return cache.put(addressOf(entry.key), new Response(body, { headers: { "content-type": "application/json", "cache-control": `max-age=${PATIENCE.cacheS}` } })).catch(() => {});
    },
  };
}
