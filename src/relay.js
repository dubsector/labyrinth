// Sites that are not on Cloudflare. No route can put Labyrinth in front of
// one, so it works the other way round: the site's own web server hands over
// the requests it could not find anything for, and passes back what it gets.
// That is a decoy for a scanner, and a plain 404 for everybody else, which the
// web server replaces with the site's own page.
//
// Each site has a key of its own, sent in a header. Only its hash is stored.
// The key says which site a request belongs to, so a key that leaks can at
// worst add made-up hits to that one site until it is replaced, and the
// address of the visitor is only ever believed from somebody who has it.
import { KEYS } from "./store.js";
import { normalizeSites } from "./sites-list.js";

export const RELAY = "/relay";
export const isRelay = (pathname) => pathname.startsWith(`${RELAY}/`);

const KEY = /^[0-9a-f]{48}$/;
const FRESH_MS = 60000;
let held = { at: 0, kv: null, byKey: new Map() };

export async function hashOf(key) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`labyrinth site|${key}`)));
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}
export function freshKey() {
  let out = "";
  for (const b of crypto.getRandomValues(new Uint8Array(24))) out += b.toString(16).padStart(2, "0");
  return out;
}

// The sites that have a working key. Kept for a minute, so a key that was
// paused or replaced stops counting within a few.
async function byKey(env) {
  const kv = env.LABYRINTH_KV;
  if (!kv) return new Map();
  if (held.kv === kv && Date.now() - held.at < FRESH_MS) return held.byKey;
  try {
    const { sites } = normalizeSites(await kv.get(KEYS.sites, { type: "json", cacheTtl: 60 }));
    held = { at: Date.now(), kv, byKey: new Map(sites.filter((s) => s.key && !s.paused).map((s) => [s.key, s.host])) };
  } catch (err) {
    console.log("labyrinth", "could not read the sites:", String(err && err.message));
    // What was known goes on working. With nothing known, nobody is let in.
    held = { ...held, at: Date.now(), byKey: held.kv === kv ? held.byKey : new Map(), kv };
  }
  return held.byKey;
}

const ADDRESS = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]{2,45}(\d{1,3}(\.\d{1,3}){3})?)$/i;
// Headers that describe the hop from the web server to here, or that only
// this Worker's own platform may set. The rest is the visitor's.
const HOP = /^(cf-|x-labyrinth-|x-forwarded-|x-real-ip$|true-client-ip$|forwarded$|via$|host$|connection$|cookie$|authorization$|content-length$|cdn-loop$)/;

// The visitor's request as the site saw it, or null when there is no good key.
export async function relayed(request, env, url) {
  const key = String(request.headers.get("x-labyrinth-key") || "").trim().toLowerCase();
  if (!KEY.test(key)) return null;
  const host = (await byKey(env)).get(await hashOf(key));
  if (!host) return null;
  const headers = new Headers();
  for (const [name, value] of request.headers) if (!HOP.test(name)) headers.set(name, value);
  const ip = String(request.headers.get("x-labyrinth-ip") || "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
  if (ADDRESS.test(ip)) headers.set("cf-connecting-ip", ip.toLowerCase());
  // The network, country and TLS details Cloudflare saw are those of the web
  // server, not of the visitor, so they are left behind: a request made here
  // has none. The network is looked up later from the address (daily.js).
  const target = new URL(url.pathname.slice(RELAY.length) + url.search, `https://${host}`);
  return new Request(target, { method: request.method, headers, signal: request.signal });
}
