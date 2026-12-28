// The owners' own addresses, found by themselves. Whoever signs in to the
// dashboard as an owner runs it, so the address they come from is left out of
// everything from then on, and what was recorded from it is hidden. A session
// alone does not add one: somebody may have a copy of it, and would hide
// themself that way. Visits only keep an address that is there. Home
// addresses change and are handed on to somebody else, and people sign in from
// a phone or a cafe: 30 days after the last visit from it, an address counts
// as anybody's again. What came from it before that day stays hidden.
//
// The addresses are kept in KV, and in the sign-in history (people.js), and never go
// to the log. Only
// a request that carries a valid session gets here (dashboard.js), and its
// address is the one Cloudflare saw, which nobody can make up.
import { KEYS, TWICE, MINE_DAYS, readDoc, readDocForChange, writeDoc, normalizeMine, activeMine, ignoredIps, netOf, prefixesOf } from "./store.js";
import { blockable } from "./feed.js";

const DAY = 86400;
const MOST = 40;
// Rows are kept for 90 days, so that long after it lapsed nothing is left to hide.
const GONE = (MINE_DAYS + 92) * DAY;
// The documents that name addresses, each of them as a key.
const NAMING = [KEYS.gangs, KEYS.known, KEYS.badges, KEYS.others, KEYS.networks];
// And those of all accounts together, where there are more (all-accounts.js).
const namingIn = (env) => [...NAMING, ...(env.LABYRINTH_ACCOUNT ? TWICE.map((key) => `${key}-all`) : [])];

export async function loadMine(env) {
  if (env && env.LABYRINTH_KV) env.LABYRINTH_MINE = normalizeMine(await readDoc(env, KEYS.mine));
  return env;
}

// Notes that somebody of the team is here. Saves once a day for each address.
//   visit   they only have a session, and did not sign in just now: "new" for an
//           address that is not left out yet, and nothing is noted
export async function noteOwner(env, ip, { email = "", now = Date.now(), visit = false } = {}) {
  const at = Math.floor(now / 1000);
  // Not Cloudflare's own addresses: those are shared with everybody.
  const net = blockable(ip) && netOf(ip);
  if (!env.LABYRINTH_KV || !net || ignoredIps({ LABYRINTH_IGNORE_IPS: env.LABYRINTH_IGNORE_IPS }).some((one) => netOf(one) === net)) return "nothing to do";
  const held = env.LABYRINTH_MINE || normalizeMine(null);
  const had = held.nets[net];
  if (!held.on || (had && at - had < DAY)) return "known";
  if (visit && !(had && at - had < MINE_DAYS * DAY)) return "new";
  const doc = normalizeMine(await readDocForChange(env, KEYS.mine));
  if (!doc.on) return "off";
  doc.nets[net] = at;
  doc.nets = Object.fromEntries(Object.entries(doc.nets).filter(([, seen]) => at - seen < GONE).sort((a, b) => b[1] - a[1]).slice(0, MOST));
  doc.who = Object.fromEntries(Object.entries({ ...doc.who, [net]: String(email).toLowerCase() }).filter(([key, one]) => one && doc.nets[key]));
  await writeDoc(env, KEYS.mine, doc);
  env.LABYRINTH_MINE = doc;
  if (had && at - had < MINE_DAYS * DAY) return "seen again";
  await dropStored(env, net);
  return "added";
}

// Forgets the other addresses of the one who asks (all: also those that were
// noted before it was kept whose they are), or switches the whole thing.
const isOf = (doc, net, email, all) => (doc.who && doc.who[net] ? doc.who[net] === String(email).toLowerCase() : all);
export async function setMine(env, { on, only, email = "", all = true }) {
  const doc = normalizeMine(await readDocForChange(env, KEYS.mine));
  if (on !== undefined) doc.on = on;
  if (only !== undefined) doc.nets = Object.fromEntries(Object.entries(doc.nets).filter(([net]) => net === netOf(only) || !isOf(doc, net, email, all)));
  await writeDoc(env, KEYS.mine, doc);
  env.LABYRINTH_MINE = doc;
  return "";
}
export const mineCount = (env, { now = Date.now(), email = "", all = true } = {}) => activeMine(env, now).filter((net) => isOf(env.LABYRINTH_MINE, net, email, all)).length;

// A copy of a document without anything kept under an address of this network.
export function without(value, net) {
  if (Array.isArray(value)) return value.map((v) => without(v, net));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => netOf(key) !== net).map(([key, v]) => [key, without(v, net)]));
}
async function dropStored(env, net) {
  for (const key of namingIn(env)) {
    try {
      const doc = await readDocForChange(env, key);
      const left = without(doc, net);
      if (doc && JSON.stringify(left) !== JSON.stringify(doc)) await writeDoc(env, key, left);
    } catch {
      console.log("labyrinth", `one of the owner's addresses could not be taken out of ${key}`);
    }
  }
  if (!env.LABYRINTH_DB) return;
  for (const table of ["arrived", "compared"]) {
    try {
      const starts = prefixesOf(net);
      if (starts) for (const start of starts) await env.LABYRINTH_DB.prepare(`DELETE FROM ${table} WHERE substr(ip, 1, ${start.length}) = ?`).bind(start).run();
      else await env.LABYRINTH_DB.prepare(`DELETE FROM ${table} WHERE ip = ?`).bind(net).run();
    } catch {
      // No such table yet, so there is nothing in it.
    }
  }
}
