// The list of sites the owner keeps: addresses, what they are called, and for
// a site that is not on Cloudflare the hash of its key. Pure logic, no
// platform APIs; it keeps the list well-formed whatever was stored or sent.
export const LIMITS = { sites: 50, name: 40, gone: 200 };
const HOST = /^(?=.{4,100}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

// An address as somebody would paste it, down to its host name, or "".
export function cleanHost(value) {
  let text = String(value || "").trim().toLowerCase().slice(0, 300);
  text = text.replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
  return HOST.test(text) && !/^[0-9.]+$/.test(text) ? text : "";
}
// A domain and its www address are one site: one entry, one name, one switch,
// their hits added up. What is recorded keeps the address that was asked.
export const oneSite = (host) => String(host || "").replace(/^www\.(?=[^.]+\.)/, "");
// The address to reach an entry at: www only if that is all the owner gave.
export const addressOf = (site) => (site.www ? `www.${site.host}` : site.host);
// What to call the site an address belongs to.
export const nameOf = (names, host) => names.get(oneSite(host)) || oneSite(host);
const cleanLabel = (value) => String(value || "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, LIMITS.name);

export function normalizeSites(doc) {
  // gone: sites taken off the list. What they recorded would put them back on
  // it by their address, so that they are gone has to be remembered.
  const out = { v: 1, sites: [], gone: [] };
  if (!doc || typeof doc !== "object" || doc.v !== 1 || !Array.isArray(doc.sites)) return out;
  const seen = new Set();
  for (const s of doc.sites) {
    const asked = s && typeof s === "object" ? cleanHost(s.host) : "";
    if (!asked || seen.has(asked)) continue;
    seen.add(asked);
    const host = oneSite(asked);
    const key = typeof s.key === "string" && /^[0-9a-f]{64}$/.test(s.key) ? s.key : "";
    const site = { host, ...(s.www === true || asked !== host ? { www: true } : {}), name: cleanLabel(s.name), at: Math.max(0, Number(s.at) || 0), ...(s.minotaur === true ? { minotaur: true } : {}), ...(s.api === true ? { api: true } : {}), ...(Number(s.daedalus) > 0 ? { daedalus: Math.floor(Number(s.daedalus)) } : {}), ...(key ? { key, keyAt: Math.max(0, Number(s.keyAt) || 0), paused: s.paused === true } : {}) };
    const twin = out.sites.find((other) => other.host === host);
    if (twin && !(twin.key && key)) merge(twin, site);
    // Two web servers with a key each: neither may stop working.
    else if (out.sites.length < LIMITS.sites) out.sites.push(twin ? apart(site, asked) : site);
  }
  for (const value of Array.isArray(doc.gone) ? doc.gone : []) {
    const host = oneSite(cleanHost(value));
    if (!host || seen.has(host) || out.sites.some((s) => s.host === host) || out.gone.length >= LIMITS.gone) continue;
    seen.add(host);
    out.gone.push(host);
  }
  return out;
}
const apart = ({ www, ...site }, host) => ({ ...site, host });
// Two entries from before a domain and its www address were one. Minotaur mode
// stays on only if it was on for both: nothing but the owner turns it on.
function merge(into, other) {
  into.name ||= other.name;
  into.at = Math.min(into.at, other.at);
  if (!other.minotaur) delete into.minotaur;
  if (!other.api) delete into.api;
  if (other.daedalus) into.daedalus ||= other.daedalus;
  if (!other.www) delete into.www;
  if (other.key) Object.assign(into, { key: other.key, keyAt: other.keyAt, paused: other.paused });
}
// daedalus is when a made-up company was put on a site (daedalus.js). It is on
// for as long as Minotaur mode is.
// The sites with Minotaur mode on: every trap with a real chance of getting a
// site flagged as dangerous asks for this first. Nothing turns it on but the
// owner, site by site. Ask it with oneSite().
export const wildSites = (doc) => new Set(normalizeSites(doc).sites.filter((s) => s.minotaur).map((s) => s.host));
// The sites that also play the made-up company's API (api.js). A switch of its
// own, off until the owner says that the site has no API itself.
export const apiSites = (doc) => new Set(normalizeSites(doc).sites.filter((s) => s.minotaur && s.api).map((s) => s.host));
// What the owner calls each site, for the other pages: a Map by host.
export const siteNames = (doc) => new Map(normalizeSites(doc).sites.filter((s) => s.name).map((s) => [s.host, s.name]));

export function applySite(current, action, now = 0) {
  const doc = normalizeSites(current);
  const asked = cleanHost(action.host);
  if (!asked) return { error: "That does not look like a site's address. It should be like example.com or shop.example.com." };
  const held = doc.sites.find((s) => s.host === asked) || doc.sites.find((s) => s.host === oneSite(asked));
  const host = held ? held.host : oneSite(asked);
  const fresh = () => ({ host, ...(asked !== host ? { www: true } : {}), name: "", at: now });
  if (action.do === "save") {
    const name = cleanLabel(action.name);
    if (held) {
      held.name = name;
      if (asked === host) delete held.www;
    }
    else if (doc.sites.length >= LIMITS.sites) return { error: `There are already ${LIMITS.sites} sites. Remove one first.` };
    else doc.sites.push({ ...fresh(), name });
    doc.gone = doc.gone.filter((h) => h !== host);
    return { doc };
  }
  if (action.do === "remove") {
    if (held && held.daedalus) return { error: "That is a fake company. Remove it on its own page, under Manage." };
    doc.sites = doc.sites.filter((s) => s.host !== host);
    doc.gone = [host, ...doc.gone.filter((h) => h !== host)].slice(0, LIMITS.gone);
    return { doc };
  }
  if (action.do === "minotaur" || action.do === "calm") {
    if (!held && action.do === "calm") return { doc };
    if (!held && doc.sites.length >= LIMITS.sites) return { error: `There are already ${LIMITS.sites} sites. Remove one first.` };
    const site = held || fresh();
    if (!held) doc.sites.push(site);
    if (action.do === "minotaur") site.minotaur = true;
    else delete site.minotaur;
    doc.gone = doc.gone.filter((h) => h !== host);
    return { doc };
  }
  if (action.do === "api" || action.do === "noapi") {
    if (!held || !held.minotaur) return { error: "The fake API needs Minotaur mode. Turn that on for the site first." };
    if (action.do === "api") held.api = true;
    else delete held.api;
    return { doc };
  }
  // The key itself is made by the page and never comes here: only its hash.
  if (action.do === "key") {
    if (!/^[0-9a-f]{64}$/.test(action.key || "")) return { error: "That key could not be made. Try again." };
    if (!held && doc.sites.length >= LIMITS.sites) return { error: `There are already ${LIMITS.sites} sites. Remove one first.` };
    if (!held) doc.sites.push(fresh());
    Object.assign(doc.sites.find((s) => s.host === host), { key: action.key, keyAt: now, paused: false });
    doc.gone = doc.gone.filter((h) => h !== host);
    return { doc };
  }
  if (!held || !held.key) return { error: "That site has no key." };
  if (action.do === "pause" || action.do === "resume") {
    held.paused = action.do === "pause";
    return { doc };
  }
  if (action.do === "dropkey") {
    for (const field of ["key", "keyAt", "paused"]) delete held[field];
    return { doc };
  }
  return { error: "Unknown action." };
}
