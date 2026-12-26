// A message to the owner's phone, through an ntfy server they chose, when
// something happens that is worth one: a marked password was used, a new campaign
// turned up, or a site is on a list of dangerous ones. Off until switched on.
//
// The message names no address and nothing a scanner sent. Whoever wants to
// know more opens the dashboard. At most ALERTS.perDay go out in a day.
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, datasetOf, dashboardBase, KEYS } from "./store.js";
import { normalizeOptions } from "./options.js";
import { normalizeGangs, gangName } from "./gangs.js";
import { flagged } from "./flags.js";
import { cleanHost, oneSite } from "./sites-list.js";

export const ALERTS = { perDay: 20, told: 100 };
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

// What has been told already. `since` is 0 until the first run, which only
// takes note of how things are.
export function normalizeAlerts(doc, now = Date.now()) {
  const had = doc && typeof doc === "object" ? doc : {};
  return {
    v: 1,
    day: dayOf(now),
    sent: had.day === dayOf(now) ? count(had.sent) : 0,
    last: count(had.last),
    since: count(had.since),
    gang: count(had.gang),
    flagged: (Array.isArray(had.flagged) ? had.flagged : []).map(cleanHost).filter(Boolean).slice(0, ALERTS.told),
    failed: String(had.failed || "").slice(0, 300),
  };
}

// ---- sending one -------------------------------------------------------------------

// What went wrong, in words the owner can do something with; "" when it went out.
export async function sendAlert(env, { server, topic }, message) {
  const token = String(env.LABYRINTH_NTFY_TOKEN || "").trim();
  const host = String(env.LABYRINTH_DASHBOARD_HOST || "").trim().toLowerCase();
  const body = { topic, ...message, ...(host ? { click: `https://${host}${dashboardBase(env) || "/"}` } : {}) };
  let res;
  try {
    res = await fetch(server, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      // Never followed: the token is for this server and no other.
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return "The server did not answer. Is the address right, and can it be reached from the internet?";
  }
  const html = /text\/html/i.test(res.headers.get("content-type") || "");
  const said = (await res.text().catch(() => "")).slice(0, 4000);
  if ((res.status >= 300 && res.status < 400) || (html && res.status < 500 && res.status !== 404)) {
    const access = /cloudflareaccess\.com|cdn-cgi\/access/i.test(`${res.headers.get("location") || ""} ${said}`);
    return access
      ? "Cloudflare's login page answered instead of ntfy. In Cloudflare Access, add a Bypass policy for the server's address; ntfy checks its own access token."
      : "A web page answered instead of ntfy: a login, a bot check, or another program at that address.";
  }
  if (res.status === 401 || res.status === 403) return token ? "ntfy refused the access token. It has to be allowed to write to this topic." : "ntfy wants an access token. Put it in the secret LABYRINTH_NTFY_TOKEN.";
  if (res.status === 404) return "Nothing is there: this address answers, but not as an ntfy server.";
  if (res.status === 429) return "ntfy says there have been too many messages. Try again later.";
  if (res.status >= 520 && res.status <= 530) return `Cloudflare answers for this address, but cannot reach the server behind it (error ${res.status}).`;
  if (!res.ok) return `The server answered with error ${res.status}.`;
  try {
    if (JSON.parse(said).event === "message") return "";
  } catch {
    // Not ntfy's answer.
  }
  return "Something answered, but not the way ntfy does. Is the address right?";
}

export const TEST = { title: "Labyrinth: test", message: "Alerts reach this phone.", tags: ["white_check_mark"], priority: 3 };

// ---- the hourly run ----------------------------------------------------------------

const many = (n, one, more) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
const names = (list) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", "));

export async function noteAlerts(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings));
  if (!ntfy.on) return "off";
  const had = normalizeAlerts(await readDocForChange(env, KEYS.alerts), now);
  const seconds = Math.floor(now / 1000);
  const [gangsDoc, flagsDoc, used] = await Promise.all([
    readDoc(env, KEYS.gangs),
    readDoc(env, KEYS.flags),
    had.since
      ? sql(env, `SELECT blob9 AS site, sum(_sample_interval) AS n, max(toUnixTimestamp(timestamp)) AS last FROM ${datasetOf(env)} WHERE double6 = 20 AND toUnixTimestamp(timestamp) > ${Math.max(had.since, seconds - 2 * 86400)}${withoutIgnored(env)} GROUP BY site ORDER BY n DESC LIMIT 50`)
      : [],
  ]);
  const gangs = normalizeGangs(gangsDoc).gangs;
  const on = flagged(flagsDoc);
  const next = { ...had, since: Math.max(had.since || seconds, ...used.map((r) => count(r.last))), gang: Math.max(had.gang, ...gangs.map((g) => g.id)), flagged: on };
  const out = [];
  if (had.since) {
    const bad = on.filter((site) => !had.flagged.includes(site));
    if (bad.length) out.push({ title: "Labyrinth: a site is flagged", message: `${names(bad)} is on a list of dangerous sites. Visitors may be warned away.`, tags: ["rotating_light"], priority: 5 });
    if (used.length) {
      const n = used.reduce((sum, r) => sum + count(r.n), 0);
      out.push({ title: "Labyrinth: a marked password was used", message: `${many(n, "time", "times")}, on ${names([...new Set(used.map((r) => oneSite(cleanHost(r.site)) || "a site"))])}. It opens nothing.`, tags: ["key"], priority: 4 });
    }
    const fresh = gangs.filter((g) => g.id > had.gang);
    if (fresh.length) out.push({ title: fresh.length === 1 ? "Labyrinth: a new campaign" : `Labyrinth: ${fresh.length} new campaigns`, message: `${names(fresh.map((g) => `${gangName(g)} (${many(Object.keys(g.members).length, "address", "addresses")})`))}.`, tags: ["busts_in_silhouette"], priority: 3 });
  }
  let sent = 0;
  for (const message of out) {
    if (next.sent >= ALERTS.perDay) break;
    const failed = await sendAlert(env, ntfy, message);
    // Not told, so it is told next hour.
    if (failed) {
      await writeDoc(env, KEYS.alerts, { ...had, sent: next.sent, last: next.last, failed });
      return `failed: ${failed}`;
    }
    sent++;
    next.sent++;
    next.last = seconds;
  }
  next.failed = "";
  if (JSON.stringify(next) !== JSON.stringify(had)) await writeDoc(env, KEYS.alerts, next);
  return out.length ? `${sent} of ${out.length} sent` : "nothing new";
}
