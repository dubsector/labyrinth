// @ts-check
// Whether the vault (vault.js) works, and how far the payloads from before it have been moved
// in, for the Health section of the Settings page. The old ones lie open in this
// database until its owner takes them out, which is only offered once every one of
// them is in the vault, and the vault itself has counted them (vault-move.js). This database
// alone cannot say that, and the dashboard cannot ask the vault.
const DAY = 86400;
// What the vault found the last time it looked for all of them. old: how many there were
// here, there: how many of those it has.
export const MOVED = "CREATE TABLE IF NOT EXISTS moved (one INTEGER PRIMARY KEY, at INTEGER NOT NULL, old INTEGER NOT NULL, there INTEGER NOT NULL) STRICT";
const one = (env, sql, ...values) => env.LABYRINTH_DB.prepare(sql).bind(...values).first().catch(() => null);

// Those that ended a run of the move before it was through. tries: 1 for one that gets a run
// of its own once all others are done, 2 for one that had it. Taken out of here, it is
// tried again like any other.
export const STUCK = "CREATE TABLE IF NOT EXISTS stuck (id INTEGER PRIMARY KEY, tries INTEGER NOT NULL) STRICT";
const NOT_MOVED = "NOT EXISTS (SELECT 1 FROM payloads WHERE was > 0 AND was = requests.id AND sealed > 0)";

// { vault, old, left, stuck, sure, open, plain }:
//   vault   whether there is one
//   old     how many from before are still here, null where there is no such table
//   left    how many of those are not in the vault yet
//   stuck   how many of those cannot be moved
//   sure    whether the vault has counted all of them, and none came since
//   open    since when what comes is in no vault, though there is one: 0 when all is well
//   plain   since when it is locked without the lock against quantum computers
export async function vaultNow(env, now = Math.floor(Date.now() / 1000)) {
  if (!env.LABYRINTH_DB) return null;
  const vault = Boolean(env.LABYRINTH_VAULT);
  const [old, left, stuck, counted, last] = await Promise.all([
    one(env, "SELECT count(*) AS n FROM requests"),
    one(env, `SELECT count(*) AS n FROM requests WHERE ${NOT_MOVED}`),
    one(env, `SELECT count(*) AS n FROM requests WHERE id IN (SELECT id FROM stuck WHERE tries > 1) AND ${NOT_MOVED}`),
    one(env, "SELECT old, there FROM moved WHERE one = 1"),
    vault
      ? env.LABYRINTH_DB.prepare("SELECT sealed, min(first) AS since, max(first) AS last FROM payloads WHERE account = 0 AND was = 0 AND first > ? GROUP BY sealed").bind(now - 7 * DAY).all().then(({ results }) => new Map(results.map((r) => [Number(r.sealed), r])), () => new Map())
      : new Map(),
  ]);
  const best = last.get(2) ? Number(last.get(2).last) : 0;
  const worse = (kind) => {
    const it = last.get(kind);
    return it && Number(it.last) > best ? Math.max(Number(it.since), best) : 0;
  };
  // Without the old table there is nothing to count. Without the new one all of them are left.
  const [here, missing] = [old ? Number(old.n) : null, left ? Number(left.n) : old ? Number(old.n) : 0];
  // Fewer than were counted are fine: very old ones go by themselves (payloads.js).
  const sure = here !== null && missing === 0 && (here === 0 || Boolean(counted && Number(counted.there) === Number(counted.old) && here <= Number(counted.old)));
  return { vault, old: here, left: missing, stuck: stuck ? Number(stuck.n) : 0, sure, open: worse(0), plain: worse(1) };
}

// What is wrong with it, as health.js lists it.
export function sickVault(state) {
  if (!state) return [];
  return [
    ...(state.open ? [{ id: "vault", title: "The vault does not take what bots send", about: "Only the cleaned copies are kept. Look at the Worker of the vault and at the keys it has.", since: state.open }] : []),
    ...(state.plain ? [{ id: "quantum", title: "The lock against quantum computers is off", about: "Payloads are still locked, with the other lock alone. Cloudflare may have changed how it works.", since: state.plain }] : []),
  ];
}

// The old table goes, for good. Gives what went wrong, or "".
export async function dropOld(env) {
  const state = await vaultNow(env);
  if (!state || state.old === null) return "They are gone already.";
  if (state.left) return `${state.vault ? "Not all of them are in the vault yet" : "They are in no vault"}, so nothing was removed.`;
  if (!state.sure) return "The vault has not counted all of them yet, so nothing was removed.";
  await env.LABYRINTH_DB.prepare("DROP TABLE requests").run();
  return "";
}
