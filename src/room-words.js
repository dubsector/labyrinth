// @ts-check
// Turns what the room knows of a visit into what the Live page draws. Apart from room.js,
// as it brings the map and the lists along, and is needed only while somebody watches.
import { afterFor } from "./classify.js";
import { withDecisions } from "./decide.js";
import { normalizeRules } from "./rules.js";
import { drawnFrom } from "./live.js";
import { CHECK_IP, KEYS, isIgnored, normalizeMine, readDoc, readDocForChange } from "./store.js";
import { settings } from "./index.js";
import { withFresh } from "./fresh.js";

// Whose addresses are left out, the ones saved a moment ago among them. Throws where they
// can't be read.
export async function ownOf(plain) {
  const env = settings(plain);
  const mine = env.LABYRINTH_KV ? await readDocForChange(withFresh(env), KEYS.mine) : null;
  return { LABYRINTH_IGNORE_IPS: env.LABYRINTH_IGNORE_IPS, LABYRINTH_MINE: normalizeMine(mine) };
}

export async function wordsFor(plain) {
  const env = settings(plain);
  const [rules, decisions] = await Promise.all([KEYS.rules, KEYS.decisions].map((key) => (env.LABYRINTH_KV ? readDoc(env, key) : null)));
  const after = afterFor(withDecisions(normalizeRules(rules), decisions));
  return (visits, own) => {
    const seen = visits.filter((v) => v.ip !== CHECK_IP && !isIgnored(own, v.ip));
    return drawnFrom(seen, after).map(({ t, id, ...drawn }, i) => ({ ...drawn, id: `v${seen[i].id}`, from: t, until: seen[i].until || 0, account: seen[i].account }));
  };
}
