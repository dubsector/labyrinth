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
// A page that leads on to others is quick at first, and takes a third longer
// with each one the bot has read to its end.
//
// The trap never pauses for more than two seconds while it sends, so a hang-up
// is the tool's limit for the whole answer and not for a silence.
//
// What is known is kept in memory, and in Cloudflare's cache of the data centre
// the bot comes in through. There are many copies of a Worker, so the cache is
// asked before an answer is timed, for a moment and no longer (ready). Where
// nothing is known of the bot itself, it goes by its network, then by the
// campaign it is part of (returning.js). No key-value writes.
import { networkOf } from "./budget.js";
import { SPREAD } from "./manner.js";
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
  // The next page that leads on, against the last one.
  climb1: 1.33,
  // The longest the first page of a name takes where the experiments make it longer.
  firstMs: 3000,
  // The longest that a page or a no of some names takes for a bot that has waited as long for something else (shownFor).
  shownMs: 60000,
  // How many such pages at the limit before one goes past it: later when the
  // limit was seen twice, since a bot with a fixed one loses a page each time.
  rest: [2, 2, 8],
  // So many times in a row it read the first bytes and left: no use waiting.
  startOnly: 3,
  // The cache is asked for this long, and again after so long.
  readMs: 50,
  againMs: 2000,
  // This share of networks keeps the wait as it was, to compare with.
  holdout: 0.1,
};

const num = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const blank = () => ({ level: 0, sat: 0, limit: 0, agreed: 0, n: 0, door: 0, rest: 0, quick: 0, low: 0, borrowed: 0, t: 0, seen: "", shown: "", shownAt: 0 });
const underLimit = (limit) => Math.max(PATIENCE.floorMs, Math.min(PATIENCE.under * limit, limit - PATIENCE.marginMs));

export const isHeldOut = (ip) => hashUnit(`${networkOf(ip)}|as before`) < PATIENCE.holdout;

const letters = (value) => (typeof value === "string" && /^[a-z]{0,20}$/.test(value) ? value : "");
// What is kept elsewhere is read back as numbers within reason, or not at all.
export function cleanPatience(doc) {
  if (!doc || typeof doc !== "object") return null;
  const within = (value) => Math.min(3600000, Math.round(num(value)));
  const upTo = (value, most) => Math.min(most, Math.round(num(value)));
  return {
    level: within(doc.level), sat: within(doc.sat), limit: within(doc.limit), agreed: upTo(doc.agreed, 2), n: upTo(doc.n, 99),
    door: within(doc.door), rest: upTo(doc.rest, 8), quick: upTo(doc.quick, 99), low: upTo(doc.low, 1), borrowed: upTo(doc.borrowed, 1), t: upTo(doc.t, 1e14),
    // Which parts of a made-up company it has been to, and which it was told of (unseen.js).
    seen: letters(doc.seen), shown: letters(doc.shown), shownAt: upTo(doc.shownAt, 1e14),
  };
}

// How long the next answer is held: `start` is the guess for this kind of bot.
// The way that means "as long as allowed" (bold) is that until the first
// hang-up. Going for the longest again would hold the bot for hardly more than
// it takes to reach the same point, and one that got its answer comes back more
// often than one that gave up. A door is never held for longer than this bot has already sat through:
// behind one that a crawler gives up on is everything it would still have asked
// for. It is the files that find out how much further it goes. A page that is a
// step on the way (`lead`) climbs by itself.
export function waitFor(state, { start, maxMs, bold = false, door = false, lead = false }) {
  const known = state || blank();
  if (known.quick >= PATIENCE.startOnly) return Math.min(maxMs, PATIENCE.floorMs);
  if (lead) return Math.min(maxMs, known.door || start);
  // One that left at once starts low, whatever its way.
  if (bold && !known.agreed && !known.low) return maxMs;
  if (door && !known.limit) return Math.min(maxMs, known.low ? known.level : Infinity, Math.max(start, known.sat));
  return Math.min(maxMs, known.level || start);
}

// The longest a wait picked without any of this may be.
export function capFor(state, ms) {
  if (!state) return ms;
  if (state.quick >= PATIENCE.startOnly) return Math.min(ms, PATIENCE.floorMs);
  if (state.limit) ms = Math.min(ms, underLimit(state.limit));
  return Math.round(state.low && state.level ? Math.min(ms, state.level) : ms);
}

// Whether the next full answer should go past the limit, and how long it then
// takes. Asking counts as doing it.
export function probeFor(state, maxMs) {
  if (!state || !state.limit || state.quick || state.n < PATIENCE.probeAfter[state.agreed]) return 0;
  state.n = 0;
  return Math.min(maxMs, Math.round(state.limit * PATIENCE.probe));
}

// How much longer or shorter than `ms` an answer may take, for the installation's own way
// with it (manner.js): never past what this bot is known to sit through, but well past
// its limit where that is what is being tried.
export function roomFor(state, ms, { door = false, longest = Infinity } = {}) {
  const limit = state && state.limit;
  if (limit && ms > limit) return { least: Math.min(longest, Math.round(limit * 1.12)), most: longest };
  return { most: Math.min(longest, limit ? Math.max(ms, Math.round(underLimit(limit))) : longest, door ? Math.round(ms * 1.1) : Infinity) };
}

// How long the first page of a name takes where the experiments want it to take `about` (front in places.js): { delayMs, most },
// what is meant and the longest that manner.js may make of it, or null where it stays as it is. `ms` is what it would take without them.
// It only ever makes a wait longer. A bot that has read many pages is held for longer than that already, and to give that up
// would mix two questions in one. One that left early gets what it always got, and so does one whose limit has no room for more.
export function firstFor(state, about, ms) {
  // With what manner.js adds to it, `ms` can be past the longest here.
  if (state.quick || state.low || ms * (1 + SPREAD) >= PATIENCE.firstMs) return null;
  const { limit } = state;
  const delayMs = limit ? Math.min(about, Math.round(Math.min(PATIENCE.under * limit, limit - PATIENCE.marginMs))) : about;
  return delayMs > ms ? { delayMs, most: Math.min(PATIENCE.firstMs, roomFor(state, ms).most) } : null;
}

// How long this bot has shown that it waits, for an answer that it would otherwise get at once or nearly so: a page that leads on, a
// no, or being sent on. Files find out how far a bot goes, as it asks for the next one whatever becomes of this one. Those
// answers only ever follow, or a bot that gives up on one would never see what is behind it. 0 where nothing is known.
export function shownFor(state) {
  if (!state || state.quick || state.low) return 0;
  return Math.round(Math.min(PATIENCE.shownMs, state.sat, state.limit ? underLimit(state.limit) : Infinity));
}

// One answer is over: planned for `plannedMs`, where `meantMs` was meant (manner.js), held for `heldMs`, read to the
// end or not, and `lead` for a page that leads on. Returns whether anything
// worth keeping changed.
export function noteAnswer(state, answer, maxMs, now = Date.now()) {
  const before = JSON.stringify(state);
  take(state, answer, maxMs);
  if (JSON.stringify(state) === before) return false;
  state.t = Math.max(now, state.t + 1);
  return true;
}

function take(state, { plannedMs, meantMs, heldMs, completed, lead = false }, maxMs) {
  const planned = num(plannedMs);
  const meant = num(meantMs) || planned;
  if (completed) {
    state.quick = 0;
    state.sat = Math.max(state.sat, planned);
    if (state.limit) {
      state.n = Math.min(99, state.n + 1);
      // Read to the end past where it once gave up: that was not its limit.
      if (planned > state.limit * (state.agreed < 2 ? PATIENCE.under + 0.01 : 1.05)) Object.assign(state, { limit: 0, agreed: 0, n: 0, rest: 0, borrowed: 0 });
    }
    const most = state.limit ? Math.min(maxMs, underLimit(state.limit)) : maxMs;
    // Many come at once, all held for the same: only the first of them says
    // something new, since the rest took less than the level is by then.
    if (lead && meant >= state.door) {
      let next = Math.min(maxMs, meant * PATIENCE.climb1);
      if (state.limit && next > most) {
        if (state.rest > 0) {
          state.rest--;
          next = most;
        }
      }
      state.door = Math.round(next);
    }
    if (meant >= state.level) state.level = Math.round(Math.min(most, meant * PATIENCE.climb));
    return;
  }
  const at = num(heldMs);
  // It read the first bytes and left. That is no limit, but the next one starts
  // low and climbs from there.
  if (at < PATIENCE.earlyMs) {
    state.quick = Math.min(99, state.quick + 1);
    state.low = 1;
    state.level = Math.min(state.level || Infinity, PATIENCE.floorMs);
    state.door = 0;
    return;
  }
  const same = state.limit && !state.borrowed && Math.abs(at - state.limit) <= state.limit * PATIENCE.close;
  state.limit = Math.round(same ? Math.min(state.limit, at) : at);
  state.agreed = same ? Math.min(2, state.agreed + 1) : 1;
  Object.assign(state, { n: 0, quick: 0, low: 0, borrowed: 0, rest: PATIENCE.rest[state.agreed] });
  state.level = Math.min(maxMs, Math.round(underLimit(state.limit)));
  // A page that leads on is not made longer by a hang-up on something else.
  if (state.door) state.door = Math.min(state.door, state.level);
}

const hex = (text) => [0, 1, 2, 3].map((i) => Math.floor(hashUnit(`${i}|${text}`) * 4294967296).toString(16).padStart(8, "0")).join("");

const DAY = 24 * 3600 * 1000;

// cache is Cloudflare's, or null where there is none. Its addresses are on a
// host that does not exist, so no visitor can ask for one.
export function createPatience({ cache = null } = {}) {
  const held = new Map();
  // The lowest limit any program on a network has shown, for the next one there.
  const nets = new Map();
  const addressOf = (key) => `https://patience.labyrinth.invalid/${hex(key)}`;
  const put = (key, doc) => cache.put(addressOf(key), new Response(JSON.stringify(doc), { headers: { "content-type": "application/json", "cache-control": `max-age=${PATIENCE.cacheS}` } })).catch(() => {});
  const get = async (key) => {
    const res = await cache.match(addressOf(key));
    return res ? cleanPatience(await res.json()) : null;
  };
  const bound = (map) => {
    if (map.size > PATIENCE.most) map.delete(map.keys().next().value);
  };
  const lowest = (network, doc, now) => {
    const had = nets.get(network);
    if (!doc || !doc.limit || now - doc.t > DAY || (had && now - had.t <= DAY && had.limit <= doc.limit)) return false;
    nets.delete(network);
    nets.set(network, { limit: doc.limit, t: doc.t });
    bound(nets);
    return true;
  };
  // Where nothing is known of the bot itself.
  const lend = (entry, now) => {
    if (!entry.fresh) return;
    const net = nets.get(entry.network);
    const [limit, agreed] = entry.limit ? [entry.limit, 2] : net && now - net.t <= DAY ? [net.limit, 1] : [entry.group, 1];
    if (limit) Object.assign(entry.state, { limit, agreed, rest: PATIENCE.rest[agreed], borrowed: 1, level: Math.round(underLimit(limit)) });
  };
  return {
    // What is known of this visitor. limitOf(network) says what the hourly run
    // found, and groupOf(network) the same of the campaign it is part of.
    of(ip, stack, { now = Date.now(), limitOf = null, groupOf = null } = {}) {
      const network = networkOf(ip);
      const key = `${network}|${stack || ""}`;
      const had = held.get(key);
      if (had && now - had.at < PATIENCE.forMs) {
        had.at = now;
        return had;
      }
      const entry = { key, network, at: now, read: 0, fresh: true, been: "0", state: blank(), limit: num(limitOf && limitOf(network)), group: num(groupOf && groupOf(network)) };
      lend(entry, now);
      held.delete(key);
      held.set(key, entry);
      bound(held);
      return entry;
    },
    // Asks the cache what other copies of the Worker found out, before an answer
    // is timed. Null where there is nothing to ask, else how many ms it took.
    ready(entry, { now = Date.now(), later = null } = {}) {
      if (!cache || now - entry.read < PATIENCE.againMs) return null;
      entry.read = now;
      const work = Promise.all([get(entry.key), get(`net|${entry.network}`)])
        .then(([own, net]) => {
          lowest(entry.network, net, now);
          if (own && (entry.fresh || own.t > entry.state.t)) {
            // Where it has been since is not lost.
            for (const part of entry.state.seen) own.seen = own.seen.replace(part, "") + part;
            if (entry.state.shownAt > own.shownAt) Object.assign(own, { shown: entry.state.shown, shownAt: entry.state.shownAt });
            entry.state = own;
            entry.fresh = false;
          }
          else lend(entry, now);
        })
        .catch(() => {});
      // What comes too late counts from the next answer on.
      if (later) later(work);
      let timer;
      const enough = new Promise((resolve) => (timer = setTimeout(resolve, PATIENCE.readMs)));
      return Promise.race([work, enough]).then(() => {
        clearTimeout(timer);
        return Math.max(0, Date.now() - now);
      });
    },
    note(entry, answer, maxMs, now = Date.now()) {
      const { seen, shownAt } = entry.state;
      const been = `${seen}${shownAt}`;
      const learned = noteAnswer(entry.state, answer, maxMs, now);
      entry.fresh = false;
      if (!learned && been === entry.been) return null;
      entry.been = been;
      if (!learned) entry.state.t = Math.max(now, entry.state.t + 1);
      const { limit, borrowed } = entry.state;
      const news = !answer.completed && limit && !borrowed && lowest(entry.network, { limit, t: now }, now);
      if (!cache) return null;
      return Promise.all([put(entry.key, entry.state), news ? put(`net|${entry.network}`, { limit, t: now }) : null]);
    },
  };
}
