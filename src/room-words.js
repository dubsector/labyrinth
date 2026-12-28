// @ts-check
// Turns what the room knows of a visit into what the Live page draws. Apart from room.js,
// as it brings the map and the lists along, and is needed only while somebody watches.
import { afterFor } from "./classify.js";
import { withDecisions } from "./decide.js";
import { normalizeRules } from "./rules.js";
import { drawnFrom } from "./live.js";
import { CHECK_IP, KEYS, isIgnored, normalizeMine, readDoc } from "./store.js";
import { settings } from "./index.js";

export async function wordsFor(plain) {
  const env = settings(plain);
  const [rules, decisions, mine] = await Promise.all([KEYS.rules, KEYS.decisions, KEYS.mine].map((key) => (env.LABYRINTH_KV ? readDoc(env, key) : null)));
  const after = afterFor(withDecisions(normalizeRules(rules), decisions));
  const own = { LABYRINTH_IGNORE_IPS: env.LABYRINTH_IGNORE_IPS, LABYRINTH_MINE: normalizeMine(mine) };
  return (visits) => {
    const seen = visits.filter((v) => v.ip !== CHECK_IP && !isIgnored(own, v.ip));
    return drawnFrom(seen, after).map(({ t, id, ...drawn }, i) => ({ ...drawn, id: `v${seen[i].id}`, from: t, until: seen[i].until || 0, account: seen[i].account }));
  };
}
