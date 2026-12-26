// How far the setup of this dashboard has got: which steps are done, and what
// is in the way of the next one. It only looks: at which settings are there
// (never at what a secret holds), and at whether the numbers can be read.
//
//   deployed  the Worker runs, and has somewhere to record and to remember
//   login     somebody signed in, or nobody would be looking at this
//   numbers   the account id and the token are there, and Cloudflare takes them
//   site      a site besides the dashboard's own address has sent something
import { accessOf } from "./access.js";
import { switchesOf } from "./outside.js";
import { sql, canQuery, readDoc, writeDoc, datasetOf, KEYS } from "./store.js";
import { oneSite } from "./sites-list.js";

const has = (value) => Boolean(String(value || "").trim());

// active: what sites.js says about who recorded anything, { rows, error }.
// host is the one the dashboard answers on; switches the document outside.js
// keeps.
export function setupState(env, { email = "", host = "", active = { rows: [] }, switches = null } = {}) {
  const deployed = [
    ["LABYRINTH_KV", env.LABYRINTH_KV],
    ["LABYRINTH_AE", env.LABYRINTH_AE],
    ["LABYRINTH_MISS_AE", env.LABYRINTH_MISS_AE],
  ].filter(([, bound]) => !bound);
  const access = accessOf(env);

  const absent = ["CF_ACCOUNT_ID", "LABYRINTH_AE_TOKEN"].filter((name) => !has(env[name]));
  // What Cloudflare said stays out of it: the page needs to know which of
  // three things to tell the owner, not the words.
  const error = String(active.error || "");
  const status = Number((/^SQL (\d{3})\b/.exec(error) || [])[1]);
  const numbers = absent.length ? "missing" : !error ? "" : [400, 401, 403, 404].includes(status) ? "refused" : "away";

  const own = oneSite(String(env.LABYRINTH_DASHBOARD_HOST || host).trim().toLowerCase());
  const sites = active.rows.filter((s) => s.host !== own && s.seen > 0);
  // Without its own host set, a Worker in front of a site hands everything on.
  const site = numbers ? "unknown" : sites.length ? "" : has(env.LABYRINTH_DASHBOARD_HOST) ? "none" : "host";

  const steps = [
    { id: "deployed", done: !deployed.length, why: deployed.length ? "missing" : "", missing: deployed.map(([name]) => name) },
    // open: nothing here limits who may sign in, so it is up to the login.
    { id: "login", done: true, why: "", how: access && !access.problem ? "access" : "server", email, open: !has(env.LABYRINTH_ALLOWED_EMAILS) },
    { id: "numbers", done: !numbers, why: numbers, missing: absent },
    { id: "site", done: !site, why: site, sites: sites.length },
  ];
  const on = switchesOf(switches);
  return {
    steps,
    left: steps.filter((s) => !s.done).length,
    next: (steps.find((s) => !s.done) || { id: "" }).id,
    extras: {
      history: Boolean(env.LABYRINTH_DB),
      lures: String(env.LABYRINTH_KEY || "").length >= 32,
      raw: Boolean(env.LABYRINTH_ARCHIVE),
      outside: on.shodan || on.ipsum || (on.abuse && has(env.ABUSEIPDB_API_KEY)),
    },
  };
}

// Whether Cloudflare still takes the key, looked at every hour so that every
// page can say so without asking. Written down only when that changes.
export async function noteKey(env, { now = Date.now(), refused = null } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  let bad = refused;
  if (bad === null) {
    try {
      await sql(env, `SELECT count() AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '1' DAY`);
      bad = false;
    } catch (err) {
      // Only a plain no counts: Cloudflare being away says nothing about the key.
      if (!/^SQL 40[13]\b/.test(String(err && err.message))) return "Cloudflare did not answer";
      bad = true;
    }
  }
  const since = refusedSince(await readDoc(env, KEYS.key));
  if (bad !== Boolean(since)) await writeDoc(env, KEYS.key, { v: 1, refused: bad ? Math.floor(now / 1000) : 0 });
  return bad ? "refused" : "works";
}
export const refusedSince = (doc) => Math.max(0, Math.round(Number(doc && doc.refused) || 0));

// How many steps are left, for the pages' top. Once none were, nobody asks again.
export async function setupLeft(env, options, facts) {
  if (options.ready) return 0;
  const [{ activity }, { setOption }] = await Promise.all([import("./sites.js"), import("./options.js")]);
  const { left } = setupState(env, { ...facts, active: await activity(env) });
  if (!left && env.LABYRINTH_KV) await setOption(env, "ready", true).catch(() => {});
  return left;
}
