// @ts-check
// What a Labyrinth in another account is given (accounts.js, "config"): a fixed list of
// fields, made for that account alone. Its own sites with their switches, its own made-up
// companies, the plan of the experiments for them, and whether learning is switched off. They have the names and the shape
// they have here, so over there nothing reads them differently.
//
// Anything else stays here, among it the names of other sites, paths and tools learned
// on them, networks seen on them, users, keys, and the addresses of the owners.
import { KEYS, readDocForChange } from "./store.js";
import { normalizeSites } from "./sites-list.js";
import { normalizeMaze } from "./maze.js";
import { companyKey, readCompany } from "./daedalus.js";
import { normalizeRules } from "./rules.js";

const only = (from, names) => Object.fromEntries(names.filter((name) => from[name] !== undefined).map((name) => [name, from[name]]));
export function cutSites(doc, hosts) {
  const { sites } = normalizeSites(doc);
  return { v: 1, sites: sites.filter((s) => hosts.includes(s.host)).map((s) => only(s, ["host", "www", "minotaur", "api", "showAll", "look", "never", "names", "daedalus"])) };
}
// Which visitors keep an earlier choice is in the plan by a number that hides the
// address, but whoever has the plan can try addresses out. So that goes along only where
// no other account's visitors are in it.
export function cutMaze(doc, hosts, alone) {
  const { day, flagged, trials } = normalizeMaze(doc);
  const own = Object.fromEntries(Object.entries(flagged).filter(([name]) => hosts.some((host) => name === host || name.endsWith(`.${host}`))));
  return { v: 1, day, flagged: own, trials: trials && { ...only(trials, ["v", "salt", "on", "texts", "research", "now", "from", "was", "pins"]), kept: alone ? trials.kept : {} } };
}
// Only the switches of the Learning page: a pause holds in every account.
export const cutRules = (doc) => ({ v: 1, paused: normalizeRules(doc).paused });
export const cutCompany = (doc) => only(doc, ["v", "host", "story", "contact", "pages", "missing", "robots"]);

// { name: text } for each document, as it is to be stored.
export async function cutFor(env, hosts) {
  const [sitesDoc, maze, rules] = await Promise.all([KEYS.sites, KEYS.maze, KEYS.rules].map((key) => readDocForChange(env, key)));
  const companies = normalizeSites(sitesDoc).sites.filter((s) => s.daedalus).map((s) => s.host);
  const own = companies.filter((host) => hosts.includes(host));
  /** @type {Record<string, any>} */
  const docs = { [KEYS.sites]: cutSites(sitesDoc, hosts), [KEYS.rules]: cutRules(rules) };
  if (own.length) docs[KEYS.maze] = cutMaze(maze, own, own.length === companies.length);
  for (const host of own) {
    const company = await readDocForChange(env, companyKey(host));
    if (readCompany(company, host)) docs[companyKey(host)] = cutCompany(company);
  }
  return Object.fromEntries(Object.entries(docs).map(([key, doc]) => [key, JSON.stringify(doc)]));
}
