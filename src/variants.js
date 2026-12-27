// Which variant of a module a visitor gets, and what is learned from that. Every
// module of the maze (maze.js) comes in a few variants, all of them written
// down in a release: how long an answer is held, and in which order things happen.
// Learning only picks among those. It writes nothing and adds nothing.
//
// Once a day the time that each variant held a visitor for each request it cost is
// added up, for each kind of bot. The best one is given to 70 in 100 from then
// on and the others to the rest, so that a new best can still be found. A kind
// of bot is only compared once 30 of them have seen every variant. Before that
// all variants are given out evenly.
import { hashUnit } from "./pacing.js";

export const LEARN = { least: 30, best: 0.7, floor: 0.1, kinds: 40 };
const even = (count) => Array.from({ length: count }, () => 1 / count);

// Shares that are what they should be: one for each variant, none below the floor or above the best.
const good = (shares, count) => Array.isArray(shares) && shares.length === count && shares.every((s) => Number.isFinite(s) && s >= LEARN.floor - 1e-6 && s <= LEARN.best + 1e-6) && Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 0.01;

//   turn: which one of its campaign this is, or null for one of no campaign. Each gets
//         the variant that the campaign has seen least.
export function pickVariant({ part, count, who, bot = "", shares = {}, group = 0, turn = null }) {
  if (group && turn !== null) return (Math.floor(hashUnit(`${group}|${part}`) * count) + turn) % count;
  const mine = Object.hasOwn(shares, part) && Object.hasOwn(shares[part], bot) ? shares[part][bot] : null;
  const use = good(mine, count) ? mine : even(count);
  let at = hashUnit(`${who}|${part}|variant`);
  for (let i = 0; i < count; i++) {
    at -= use[i];
    if (at < 0) return i;
  }
  return count - 1;
}

// sums: [{ part, bot, variant, visitors, ms, n }], counts: how many variants each module has.
export function learnShares(sums, counts) {
  const out = {};
  for (const [part, many] of Object.entries(counts)) {
    const kinds = new Map();
    for (const s of sums) {
      if (s.part !== part || !s.bot || !(s.variant >= 0 && s.variant < many)) continue;
      if (!kinds.has(s.bot)) kinds.set(s.bot, []);
      kinds.get(s.bot)[s.variant] = s;
    }
    const learned = [...kinds]
      .filter(([bot, rows]) => bot !== "__proto__" && Array.from({ length: many }, (_, i) => rows[i]).every((r) => r && r.visitors >= LEARN.least && r.n > 0))
      .sort((a, b) => b[1].reduce((n, r) => n + r.visitors, 0) - a[1].reduce((n, r) => n + r.visitors, 0))
      .slice(0, LEARN.kinds);
    if (!learned.length) continue;
    out[part] = Object.fromEntries(
      learned.map(([bot, rows]) => {
        const worth = rows.map((r) => r.ms / r.n);
        const best = worth.indexOf(Math.max(...worth));
        const rest = (1 - LEARN.best) / (many - 1);
        return [bot, rows.map((_, i) => Math.round((i === best ? LEARN.best : rest) * 1000) / 1000)];
      })
    );
  }
  return out;
}
