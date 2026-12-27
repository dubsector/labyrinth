// What the Maze reads from the store, shared by all copies of the Worker in one data
// center. There are many copies, most of them live for minutes, and each reads all of it
// when it starts. Every one of those reads counts against the free plan's 100,000 a day,
// also when the answer comes from KV's own cache. Cloudflare's cache costs nothing, so
// the first copy leaves what it read there for the others.
//
// The two times together are the five minutes that KV's cache was given before, so
// nothing is older than it was. The dashboard does not come here: it needs the latest.
import { datasetOf } from "./store.js";

// last: how long it stays for when the store gives no answer, as on a day that the free
// reads are used up. All in seconds.
export const NEAR = { cache: 240, store: 60, slow: 3600, last: 86400 };
const theCache = () => (typeof caches === "object" && caches && caches.default) || null;
// On a name nobody can ask for. Two Labyrinths on one domain have datasets of their own.
const addressOf = (env, keys) => `https://store.labyrinth.invalid/${datasetOf(env)}/${keys.map(encodeURIComponent).join(",")}`;

async function keptAt(cache, address, count) {
  try {
    const res = cache && (await cache.match(address));
    const kept = res ? await res.json() : null;
    return kept && Number.isFinite(kept.at) && Array.isArray(kept.docs) && kept.docs.length === count ? kept : null;
  } catch {
    return null;
  }
}

// The documents of these keys, in that order, null for one that is not there. Throws what
// the store threw when there is no copy either. slow: for what changes once a day.
export const near = async (env, keys, how) => (await nearAt(env, keys, how)).docs;
// The same, with the time in ms at which the store gave them.
export async function nearAt(env, keys, { ctx = null, slow = false } = {}) {
  const cache = theCache();
  const address = addressOf(env, keys);
  const kept = await keptAt(cache, address, keys.length);
  if (kept && Date.now() - kept.at < (slow ? NEAR.slow : NEAR.cache) * 1000) return kept;
  const at = Date.now();
  let docs;
  try {
    docs = await Promise.all(keys.map((key) => env.LABYRINTH_KV.get(key, { type: "json", cacheTtl: slow ? NEAR.slow : NEAR.store })));
  } catch (err) {
    if (!kept) throw err;
    console.log("labyrinth", "the store gives no answer, so an older copy is used:", String(err && err.message));
    return kept;
  }
  if (cache) {
    const put = (async () => cache.put(address, new Response(JSON.stringify({ at, docs }), { headers: { "content-type": "application/json", "cache-control": `max-age=${NEAR.last}` } })))().catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  }
  return { at, docs };
}
export const nearOne = async (env, key, how) => (await near(env, [key], how))[0];
