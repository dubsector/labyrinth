// A budget for each network, kept in memory by the Worker. Nothing in the
// trap itself limits how many decoys one client can draw: every fake folder
// has another inside it, and something that follows links without tiring (a
// crawler with no depth limit, a tool stuck in a loop) would go on drawing
// them, each one a held connection, a recorded row and a request off the
// day's allowance.
//
// These are safety valves, not throttles. The point of Labyrinth is to waste
// a scanner's time, and a scanner working through a long word list should get
// a decoy for every bait path on it, so the limits sit far above anything an
// ordinary scan reaches. Past them the trap says nothing and the site's own
// 404 goes out, which is the cheapest answer there is.
//
// A network is the /24 an IPv4 address is in, or the /48 for IPv6: a scanner
// that spreads over neighbouring addresses shares one budget. The counts live
// in this isolate only. Cloudflare runs many isolates and restarts them when
// it likes, so across the whole network a client can draw several times these
// numbers. That is fine for a valve: its job is to stop a loop, not to count.

const WINDOW_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const BUDGET = {
  burst: 600, //    decoys for one network in ten minutes (LABYRINTH_NET_BURST)
  day: 5000, //     decoys for one network in a day (LABYRINTH_NET_DAY)
  deep: 400, //     of those, from inside a made-up company (LABYRINTH_DEEP_DAY)
  repo: 250, //     and from its code repository, which is two whole copies
  misses: 600, //   miss rows written for one network in ten minutes
  networks: 4096, // networks remembered at once
};

// The network an address is in, as a key. An address that is neither kind is
// its own key, cut short. No address at all gives "", which is never counted:
// with nothing to tell clients apart, one budget would be everybody's.
export function networkOf(ip) {
  const text = String(ip || "").trim().toLowerCase().slice(0, 64);
  if (!text.includes(":")) {
    const end = text.lastIndexOf(".");
    return end > 0 ? text.slice(0, end) : text;
  }
  // An IPv4 address written inside an IPv6 one is still that IPv4 address.
  if (text.includes(".")) return networkOf(text.slice(text.lastIndexOf(":") + 1));
  // The first three groups, with a "::" written out as the zeros it stands for.
  const [head, tail] = text.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(":") : [];
    for (let zeros = 8 - groups.length - after.length; zeros > 0; zeros--) groups.push("0");
    groups.push(...after);
  }
  return groups
    .slice(0, 3)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

// Counts are kept in ten-minute and one-day stretches that start with a
// network's first request in them. `most` networks are remembered; when one
// more turns up, the one that has gone longest without a request is dropped.
export function createBudget(most = BUDGET.networks) {
  const seen = new Map();

  // The network's counts, moved to the newest end of the Map: a Map keeps its
  // keys in the order they were set, so the oldest end is who to forget.
  function counts(network, now) {
    let entry = seen.get(network);
    if (entry) seen.delete(network);
    else {
      entry = { since: now, decoys: 0, misses: 0, day: now, today: 0 };
      if (seen.size >= most) seen.delete(seen.keys().next().value);
    }
    seen.set(network, entry);
    if (now - entry.since >= WINDOW_MS) {
      entry.since = now;
      entry.decoys = 0;
      entry.misses = 0;
    }
    if (now - entry.day >= DAY_MS) {
      entry.day = now;
      entry.today = 0;
    }
    return entry;
  }
  const limit = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);

  return {
    // May this address have a decoy? Counts it when the answer is yes.
    spend(ip, limits = {}, now = Date.now()) {
      const network = networkOf(ip);
      if (!network) return true;
      const entry = counts(network, now);
      if (entry.decoys >= limit(limits.burst, BUDGET.burst) || entry.today >= limit(limits.day, BUDGET.day)) return false;
      entry.decoys++;
      entry.today++;
      return true;
    },
    // The same question without counting anything, for an answer that costs
    // nothing to give (a HEAD): it should still agree with what a GET gets.
    open(ip, limits = {}, now = Date.now()) {
      const entry = seen.get(networkOf(ip));
      if (!entry) return true;
      const decoys = now - entry.since >= WINDOW_MS ? 0 : entry.decoys;
      const today = now - entry.day >= DAY_MS ? 0 : entry.today;
      return decoys < limit(limits.burst, BUDGET.burst) && today < limit(limits.day, BUDGET.day);
    },
    // May a miss from this address be written down? Counts it when yes.
    miss(ip, now = Date.now()) {
      const network = networkOf(ip);
      if (!network) return true;
      const entry = counts(network, now);
      if (entry.misses >= BUDGET.misses) return false;
      entry.misses++;
      return true;
    },
    get size() {
      return seen.size;
    },
  };
}
