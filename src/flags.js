// Is any of the owner's own sites on a list of dangerous ones? Asked about
// once a week, and every day for a site that is on one. This matters most with
// Minotaur mode, whose traps look like the real thing to whoever keeps such a
// list.
//
//   Cloudflare  its resolver for families and offices, which answers 0.0.0.0
//               for a name it has down as malware or phishing. No key.
//   Google      Safe Browsing, which is where the red page in Chrome, Firefox
//               and Safari comes from. Asked when there is a key for it, in the
//               secret LABYRINTH_SAFE_BROWSING_KEY; it is free for a site that
//               is not a business.
//
// Only the sites' own names are sent. LABYRINTH_FLAG_CHECK_OFF stops it.
import { sql, canQuery, readDoc, readDocForChange, writeDoc, datasetOf, KEYS, onlyHere } from "./store.js";
import { normalizeSites, cleanHost, oneSite, addressOf } from "./sites-list.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
export const FLAG_LIMITS = { sites: 60, perRun: 10 };
export const LISTS = { cloudflare: "Cloudflare", google: "Google Safe Browsing" };
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const known = (list) => (Array.isArray(list) ? [...new Set(list.filter((name) => Object.hasOwn(LISTS, name)))] : []);

// { sites: { host: { at, asked: [lists that answered], on: [lists it is on] } } }
export function normalizeFlags(doc) {
  const out = { v: 1, sites: {} };
  const sites = doc && typeof doc === "object" && doc.sites && typeof doc.sites === "object" ? doc.sites : {};
  for (const [host, had] of Object.entries(sites).slice(0, FLAG_LIMITS.sites)) {
    if (cleanHost(host) === host && had && typeof had === "object") out.sites[host] = { at: count(had.at), asked: known(had.asked), on: known(had.on) };
  }
  return out;
}
export const flagged = (doc) => Object.entries(normalizeFlags(doc).sites).filter(([, s]) => s.on.length).map(([host]) => host);

async function atCloudflare(host) {
  const res = await fetch(`https://security.cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const body = await res.json();
  if (body.Status !== 0) throw new Error(`status ${count(body.Status)}`);
  return (Array.isArray(body.Answer) ? body.Answer : []).some((a) => a && a.data === "0.0.0.0");
}

// All of them in one question. Resolves to the hosts that are on the list.
async function atGoogle(hosts, key) {
  const res = await fetch("https://safebrowsing.googleapis.com/v4/threatMatches:find", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      client: { clientId: "labyrinth", clientVersion: "1" },
      threatInfo: {
        threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
        platformTypes: ["ANY_PLATFORM"],
        threatEntryTypes: ["URL"],
        threatEntries: hosts.map((host) => ({ url: `https://${host}/` })),
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  // Never the answer's own words: they could repeat the key.
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const body = await res.json();
  const urls = (Array.isArray(body.matches) ? body.matches : []).map((m) => String(m && m.threat && m.threat.url));
  return new Set(hosts.filter((host) => urls.includes(`https://${host}/`)));
}

export async function noteFlags(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || env.LABYRINTH_FLAG_CHECK_OFF) return "skipped";
  const stored = await readDocForChange(env, KEYS.flags);
  // Its own hours, so that it never shares a run's limit on requests with the
  // other jobs that ask outside.
  if (stored && new Date(now).getUTCHours() % 6 !== 4) return "not due";
  const before = normalizeFlags(stored);
  const seconds = Math.floor(now / 1000);
  const list = normalizeSites(await readDoc(env, KEYS.sites));
  // Each site with the addresses it is known by: a domain, its www address, or both.
  const hosts = new Map(list.sites.map((s) => [s.host, new Set([addressOf(s)])]));
  if (canQuery(env)) {
    try {
      for (const row of await sql(env, `SELECT blob9 AS host, count() AS n FROM ${datasetOf(env)} WHERE timestamp > NOW() - INTERVAL '30' DAY AND blob9 != ''${onlyHere(env)} GROUP BY host ORDER BY n DESC LIMIT 30`)) {
        const host = cleanHost(row.host);
        const site = oneSite(host);
        if (host && !list.gone.includes(site)) hosts.set(site, (hosts.get(site) || new Set()).add(host));
      }
    } catch {
      // The sites on the owner's own list are checked all the same.
    }
  }
  const all = [...hosts.keys()].slice(0, FLAG_LIMITS.sites);
  const next = { v: 1, sites: {} };
  for (const host of all) next.sites[host] = before.sites[host] || { at: 0, asked: [], on: [] };
  const key = String(env.LABYRINTH_SAFE_BROWSING_KEY || "");
  const due = all
    .filter((host) => {
      const s = next.sites[host];
      return seconds - s.at >= (s.on.length ? DAY : 7 * DAY) - HOUR || (key && !s.asked.includes("google"));
    })
    .sort((a, b) => next.sites[a].at - next.sites[b].at)
    .slice(0, FLAG_LIMITS.perRun);
  if (!all.length) return "no sites yet";
  if (!due.length && stored) return "not due";

  const google = key && due.length ? await atGoogle(due.flatMap((host) => [...hosts.get(host)]), key).catch((err) => (console.log("labyrinth", "Safe Browsing did not answer:", String(err && err.message)), null)) : null;
  await Promise.all(
    due.map(async (host) => {
      const said = await Promise.all([...hosts.get(host)].map((address) => atCloudflare(address).catch(() => null)));
      const cloudflare = said.includes(true) || (said.includes(null) ? null : false);
      const had = next.sites[host];
      const answers = [["cloudflare", cloudflare], ["google", google && [...hosts.get(host)].some((address) => google.has(address))]];
      const asked = answers.filter(([, answer]) => answer !== null).map(([name]) => name);
      // A list that did not answer says nothing new: what it said before stands.
      const on = answers.filter(([name, answer]) => (answer === null ? had.on.includes(name) && (name !== "google" || key) : answer)).map(([name]) => name);
      if (asked.length) next.sites[host] = { at: seconds, asked, on };
    })
  );
  await writeDoc(env, KEYS.flags, next);
  const bad = flagged(next).length;
  return `${due.length} sites checked, ${bad ? `${bad} on a list of dangerous sites` : "none on a list"}`;
}
