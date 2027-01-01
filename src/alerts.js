// @ts-check
// A message to the owner's phone, through an ntfy server they chose, when
// something happens that is worth one: a marked password was used, a new campaign
// turned up, an attack came that never came before, a site is on a list of dangerous
// ones, somebody signed in from a new device or country, or something of Labyrinth's own stopped working (health.js). Mondays it says how the week was. Off until switched on.
//
// The message names no address and nothing a scanner sent. Whoever wants to
// know more opens the dashboard. At most ALERTS.perDay go out in a day.
import { sql, canQuery, readDoc, readDocForChange, writeDoc, withoutIgnored, datasetOf, dashboardBase, dashboardPages, KEYS } from "./store.js";
import { normalizeOptions } from "./options.js";
import { normalizeGangs, gangName } from "./gangs.js";
import { flagged } from "./flags.js";
import { tellHealth } from "./health.js";
import { mostSince, readNewer } from "./payloads.js";
import { told } from "./explain.js";
import { KINDS } from "./attacks.js";
import { duration } from "./report.js";
import { cleanHost, oneSite } from "./sites-list.js";
import { readUntold, markTold, readNames, FRESH } from "./people.js";

// hour: of Mondays, in UTC, for the week's report.
export const ALERTS = { read: 40, perDay: 20, told: 100, hour: 13 };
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
    // The attacks that came before, by name, and how far they were looked through.
    known: (Array.isArray(had.known) ? had.known : []).filter((k) => typeof k === "string" && k).map((k) => k.slice(0, 120)).slice(0, 400),
    through: count(had.through),
    // Whether it got to the end of what was there already: until then nothing is new.
    learned: had.learned === true,
    week: String(had.week || "").slice(0, 10),
    // What stopped working and was told, by the names health.js gives it.
    wrong: (Array.isArray(had.wrong) ? had.wrong : []).map((id) => String(id).slice(0, 120)).slice(0, 40),
    failed: String(had.failed || "").slice(0, 300),
  };
}

// ---- sending one -------------------------------------------------------------------

// What went wrong, in words the owner can do something with; "" when it went out.
export async function sendAlert(env, { server, topic }, message) {
  const token = String(env.LABYRINTH_NTFY_TOKEN || "").trim();
  const host = String(env.LABYRINTH_DASHBOARD_HOST || "").trim().toLowerCase();
  const { page = "", ...what } = message;
  const body = { topic, ...what, ...(host ? { click: `https://${host}${page || dashboardBase(env) || "/"}` } : {}) };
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

// ---- a new sign-in ------------------------------------------------------------------

// Sent at the sign-in itself, and by the hourly run for one that did not go out. It
// counts apart from ALERTS.perDay: no number of other messages may keep this one back.
// The user name is the login's own, or none: an address does not leave the dashboard.
const NEW = { device: "That browser is new for this account", place: "That country is new for this account" };
async function signInMessage(env, { email, country, browser, fresh }, names) {
  const { countryName } = await import("./bot.js");
  const { settings } = dashboardPages(dashboardBase(env));
  const where = countryName(country);
  return {
    title: `Labyrinth: a sign-in from a new ${fresh.map((f) => FRESH[f]).join(" and ")}`,
    message: `${names.get(email) || "Somebody on your list"} signed in with ${browser === "Unknown" ? "an unknown browser" : browser}${where ? ` from ${where}` : ""}. ${fresh.length > 1 ? "Both are new for this account" : NEW[fresh[0]]}. If that was not them, open the sign-in history now.`,
    tags: ["bust_in_silhouette"],
    priority: 4,
    page: `${settings}?show=signins`,
  };
}
//   now    in milliseconds
//   just   the sign-in that just happened, if it could not be written down
/** @type {(env: any, how?: { now?: number, just?: any }) => Promise<number>} */
export async function tellSignIns(env, { now = Date.now(), just = null } = {}) {
  if (!env.LABYRINTH_KV) return 0;
  const rows = just ? [just] : await readUntold(env, now);
  if (!rows.length) return 0;
  const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings));
  // Switched on later, the phone is not told of old ones.
  if (!ntfy.on) return (await markTold(env, rows.map((r) => r.id).filter(Boolean)), 0);
  const names = await readNames(env).catch(() => new Map());
  const went = [];
  for (const row of rows) if (!(await sendAlert(env, ntfy, await signInMessage(env, row, names)))) went.push(row);
  await markTold(env, went.map((r) => r.id).filter(Boolean));
  return went.length;
}

// ---- the hourly run ----------------------------------------------------------------

const many = (n, one, more) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
const names = (list) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", "));

// Mondays: the seven days before, next to the seven before those.
async function weekOf(env, now, gangs) {
  const start = Math.floor(now / 1000) - 7 * 86400;
  const about = (from, to) => sql(env, `SELECT sum(_sample_interval) AS n, count(DISTINCT index1) AS ips, sum(double2 * _sample_interval) AS ms FROM ${datasetOf(env)} WHERE toUnixTimestamp(timestamp) > ${from} AND toUnixTimestamp(timestamp) <= ${to}${withoutIgnored(env)}`);
  const [[week = {}], [before = {}], most] = await Promise.all([about(start, start + 7 * 86400), about(start - 7 * 86400, start), mostSince(env, start)]);
  const n = (v) => count(v).toLocaleString("en-US");
  if (!count(week.n)) return null;
  const change = count(before.ms) ? Math.round((count(week.ms) / count(before.ms) - 1) * 100) : null;
  const fresh = gangs.filter((g) => g.first > start).length;
  return {
    title: "Labyrinth: your week",
    message: [
      `${n(week.ips)} bots lost ${duration(count(week.ms))} in ${n(week.n)} visits${change === null ? "" : change === 0 ? ", as much time as the week before" : `, ${n(Math.abs(change))}% ${change > 0 ? "more" : "less"} time than the week before`}.`,
      fresh ? `${many(fresh, "new campaign", "new campaigns")}.` : "",
      most ? `Most new attacks were of the kind "${most}".` : "",
    ].filter(Boolean).join(" "),
    tags: ["bar_chart"],
    priority: 3,
  };
}

export async function noteAlerts(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !canQuery(env)) return "skipped";
  const { ntfy } = normalizeOptions(await readDoc(env, KEYS.settings));
  if (!ntfy.on) return "off";
  await import("./vault-link.js").then(({ lostTickets }) => lostTickets(env, now)).catch((err) => console.log("labyrinth", "the tickets could not be looked at:", String(err && err.message)));
  await tellSignIns(env, { now }).catch((err) => console.log("labyrinth", "a new sign-in could not be told:", String(err && err.message)));
  const had = normalizeAlerts(await readDocForChange(env, KEYS.alerts), now);
  const seconds = Math.floor(now / 1000);
  const [came, gangsDoc, flagsDoc, healthDoc, used] = await Promise.all([
    // After a pause those of long ago are old news.
    readNewer(env, had.learned ? Math.max(had.through, seconds - 2 * 86400) : had.through, ALERTS.read),
    readDoc(env, KEYS.gangs),
    readDoc(env, KEYS.flags),
    readDoc(env, KEYS.health),
    had.since
      ? sql(env, `SELECT blob9 AS site, sum(_sample_interval) AS n, max(toUnixTimestamp(timestamp)) AS last FROM ${datasetOf(env)} WHERE double6 = 20 AND toUnixTimestamp(timestamp) > ${Math.max(had.since, seconds - 2 * 86400)}${withoutIgnored(env)} GROUP BY site ORDER BY n DESC LIMIT 50`)
      : [],
  ]);
  const gangs = normalizeGangs(gangsDoc).gangs;
  const on = flagged(flagsDoc);
  const next = { ...had, since: Math.max(had.since || seconds, ...used.map((r) => count(r.last))), gang: Math.max(had.gang, ...gangs.map((g) => g.id)), flagged: on };
  // Only ever names from this program's own lists: nothing a bot sent.
  next.through = Math.max(had.through, ...came.map((p) => p.first));
  next.learned = had.learned || came.length < ALERTS.read;
  // Written down first: what a bot sent can be a lot of work to read, and a run that is
  // stopped over it must not get stuck on the same ones every hour.
  if (came.length) await writeDoc(env, KEYS.alerts, { ...had, through: next.through });
  const attacks = new Map();
  for (const p of came) {
    /** @type {any} */
    const it = told(p);
    const name = it.goes || KINDS[p.kind].name;
    if (!had.known.includes(name)) attacks.set(name, it.cves.length === 1 ? `${name} (${it.cves[0]})` : name);
  }
  next.known = [...attacks.keys(), ...had.known].slice(0, 400);
  const out = [];
  // What stopped working is told from the first run on.
  const health = tellHealth(healthDoc, had.wrong, seconds);
  next.wrong = health.told;
  for (const message of health.messages) out.push({ settles: ["wrong"], ...message });
  if (had.since) {
    const bad = on.filter((site) => !had.flagged.includes(site));
    if (bad.length) out.push({ settles: ["flagged"], title: "Labyrinth: a site is flagged", message: `${names(bad)} is on a list of dangerous sites. Visitors may be warned away.`, tags: ["rotating_light"], priority: 5 });
    if (used.length) {
      const n = used.reduce((sum, r) => sum + count(r.n), 0);
      out.push({ settles: ["since"], title: "Labyrinth: a marked password was used", message: `${many(n, "time", "times")}, on ${names([...new Set(used.map((r) => oneSite(cleanHost(r.site)) || "a site"))])}. It opens nothing.`, tags: ["key"], priority: 4 });
    }
    const fresh = gangs.filter((g) => g.id > had.gang);
    if (fresh.length) out.push({ settles: ["gang"], title: fresh.length === 1 ? "Labyrinth: a new campaign" : `Labyrinth: ${fresh.length} new campaigns`, message: `${names(fresh.map((g) => `${gangName(g)} (${many(Object.keys(g.members).length, "address", "addresses")})`))}.`, tags: ["busts_in_silhouette"], priority: 3 });
  }
  if (had.learned && attacks.size) out.push({ settles: ["known", "through"], title: attacks.size === 1 ? "Labyrinth: an attack not seen before" : `Labyrinth: ${attacks.size} attacks not seen before`, message: `${names([...attacks.values()])}. Nothing was run. It is on the Payloads page.`, tags: ["new"], priority: 3 });
  const monday = new Date(now).getUTCDay() === 1 && new Date(now).getUTCHours() >= ALERTS.hour && had.week !== dayOf(now);
  if (monday) {
    const report = await weekOf(env, now, gangs).catch(() => null);
    if (report) {
      next.week = dayOf(now);
      out.push({ settles: ["week"], ...report });
    }
  }
  let sent = 0;
  // What each message is about counts as told once that message is out.
  const pick = (from, keys) => Object.fromEntries(keys.map((key) => [key, from[key]]));
  const settled = { ...next, ...pick(had, out.flatMap((m) => m.settles)) };
  for (const { settles, ...message } of out) {
    if (next.sent >= ALERTS.perDay) break;
    const failed = await sendAlert(env, ntfy, message);
    // Not told, so it is told next hour.
    if (failed) {
      await writeDoc(env, KEYS.alerts, { ...settled, sent: next.sent, last: next.last, failed });
      return `failed: ${failed}`;
    }
    Object.assign(settled, pick(next, settles));
    sent++;
    next.sent++;
    next.last = seconds;
  }
  next.failed = "";
  if (JSON.stringify(next) !== JSON.stringify(had)) await writeDoc(env, KEYS.alerts, next);
  return out.length ? `${sent} of ${out.length} sent` : "nothing new";
}
