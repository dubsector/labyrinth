// "Is Labyrinth in front of this site?" The Sites page answers that with a
// request from the owner's browser to an address on the site itself, so it
// takes the same way in as everybody else's. (The Worker could not ask: its
// own requests to a site in the same zone go past the routes.)
//
// The address carries a seal that only the dashboard can make, for one site
// and for five minutes. Without a good one the path is like any other, so
// nobody else can use it to find out that Labyrinth is here.
import { isNodeRole } from "./store.js";
import { readLink } from "./link.js";
import { recordHit } from "./record.js";
import { CHECK_IP } from "./store.js";

const PREFIX = "/labyrinth-check/";
const LIVES = 300;
const te = new TextEncoder();

async function seal(secret, text) {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, te.encode(`site check|${text}`)));
  let out = "";
  for (let i = 0; i < 16; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

// "Does this address lead here?", for a domain that is to become a made-up
// company (wizard.js). Nothing is behind it yet, so no site is asked: with a
// good seal the answer is a receipt, which the owner's browser hands to the
// wizard. Only this Worker can make either.
const DOOR = "/labyrinth-door/";
export const isDoor = (pathname) => pathname.startsWith(DOOR);
const same = (a, b) => {
  let differs = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) differs |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return !differs;
};
// The secret of a Worker in another account, for this and nothing else (accounts.js).
export const sealOf = (open) => `labyrinth-door|${open}`;
export async function doorFor(secret, host, now = Date.now()) {
  const until = Math.floor(now / 1000) + LIVES;
  return `${DOOR}${until}-${await seal(secret, `door|${host}|${until}`)}`;
}
export async function answerDoor(request, env, url, now = Date.now()) {
  const link = isNodeRole(env) ? readLink(env.LABYRINTH_LINK) : null;
  const secret = link ? sealOf(link.open) : env.LABYRINTH_COOKIE_SECRET;
  const m = /^\/labyrinth-door\/(\d{10})-([0-9a-f]{32})$/.exec(url.pathname);
  const left = m ? Number(m[1]) - now / 1000 : 0;
  const host = url.hostname.toLowerCase();
  if (!secret || !m || request.method !== "GET" || left <= 0 || left > LIVES + 5 || !same(await seal(secret, `door|${host}|${m[1]}`), m[2])) return null;
  return Response.json(
    { labyrinth: true, receipt: `${m[1]}-${await seal(secret, `receipt|${host}|${m[1]}`)}` },
    { headers: { "access-control-allow-origin": request.headers.get("origin") || "null", vary: "origin", "cache-control": "no-store", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" } }
  );
}
export async function goodReceipt(secret, host, receipt, now = Date.now()) {
  const m = /^(\d{10})-([0-9a-f]{32})$/.exec(String(receipt || ""));
  if (!secret || !m || Number(m[1]) < now / 1000 || Number(m[1]) > now / 1000 + LIVES + 5) return false;
  return same(await seal(secret, `receipt|${host}|${m[1]}`), m[2]);
}

export const isCheck = (pathname) => pathname.startsWith(PREFIX);

// The path to ask a site for, and the id its test hit is saved under.
export async function checkFor(secret, host, now = Date.now()) {
  const until = Math.floor(now / 1000) + LIVES;
  const mark = await seal(secret, `${host}|${until}`);
  return { path: `${PREFIX}${until}-${mark}`, id: mark.slice(0, 16) };
}

// Answers a check, or returns null when this is not one. `status` is what the
// site itself said to the same address. Anything but a 404 there means the
// trap would never get a turn, which is worth telling the owner.
export async function answerCheck(request, env, url, status, now = Date.now()) {
  const secret = env.LABYRINTH_COOKIE_SECRET;
  const m = /^\/labyrinth-check\/(\d{10})-([0-9a-f]{32})$/.exec(url.pathname);
  const left = m ? Number(m[1]) - now / 1000 : 0;
  if (!secret || !m || request.method !== "GET" || left <= 0 || left > LIVES + 5) return null;
  const good = await seal(secret, `${url.hostname.toLowerCase()}|${m[1]}`);
  let differs = 0;
  for (let i = 0; i < good.length; i++) differs |= good.charCodeAt(i) ^ m[2].charCodeAt(i);
  if (differs) return null;
  const saving = Boolean(env.LABYRINTH_AE);
  // Saved like any hit, under an address no visitor can have. Every query
  // leaves that one out (withoutIgnored), so it is never counted.
  if (status === 404) {
    recordHit(env, { path: PREFIX, kind: "check", ip: CHECK_IP, site: url.hostname, userAgent: "", heldMs: 0, delayMs: 0, steps: 0 }, request, { sig: m[2].slice(0, 16) });
  }
  return Response.json(
    { labyrinth: true, status, saving, off: Boolean(env.LABYRINTH_OFF) },
    // Whoever holds the seal is the dashboard's own page, on another host.
    { headers: { "access-control-allow-origin": request.headers.get("origin") || "null", vary: "origin", "cache-control": "no-store", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" } }
  );
}
