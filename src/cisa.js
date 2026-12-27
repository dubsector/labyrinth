// CISA's list of holes that are used in real attacks (Known Exploited Vulnerabilities),
// kept by the U.S. government and free for any use.
//
//   https://www.cisa.gov/known-exploited-vulnerabilities-catalog
//
// The list is downloaded twice a day, and only the dates of the holes that
// explain.js knows by their number are kept, so nothing about a bot is sent to
// anybody. A bot that tries one of them gets a higher score (score.js). On until the
// owner switches it off.
import { readDoc, writeDoc, KEYS } from "./store.js";
import { switchesOf } from "./outside.js";
import { CVES, holeOf } from "./explain.js";

const FROM = "https://www.cisa.gov/sites/default/files/csv/known_exploited_vulnerabilities.csv";
export const CISA = { least: 1000, bytes: 8e6, days: 30, payloads: 20, text: 2000 };
const DAY = /^\d{4}-\d\d-\d\d$/;

// { CVE: the day it was put on the list }, of those that are known here, and how many
// are on it. A row starts with its number, and the first day in it is that one.
export function readList(text, known = CVES) {
  const dates = {};
  let count = 0;
  for (let at = text.indexOf("\nCVE-"), next; at >= 0; at = next) {
    next = text.indexOf("\nCVE-", at + 5);
    const end = text.indexOf(",", at);
    const id = text.slice(at + 1, end).replaceAll('"', "");
    if (end < 0 || !/^CVE-\d{4}-\d{4,}$/.test(id)) continue;
    count++;
    if (!Object.hasOwn(known, id) || Object.hasOwn(dates, id)) continue;
    const day = /,"?(\d{4}-\d\d-\d\d)"?,/.exec(text.slice(end, next < 0 ? undefined : next));
    if (day) dates[id] = day[1];
  }
  return { dates, count };
}

export async function fetchCisa(env, now = Date.now()) {
  const res = await fetch(FROM, { headers: { "user-agent": "labyrinth" }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`list ${res.status}`);
  const text = await res.text();
  const { dates, count } = text.length > CISA.bytes || !text.startsWith("cveID,") ? { dates: {}, count: 0 } : readList(text);
  if (count < CISA.least || !Object.keys(dates).length) throw new Error("a list that does not look right");
  await writeDoc(env, KEYS.cisa, { v: 1, at: Math.floor(now / 1000), count, dates });
  return `${count} holes on the list, ${Object.keys(dates).length} of them known here`;
}

// Twice a day, and at once where there is none yet.
export async function noteCisa(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !switchesOf(await readDoc(env, KEYS.outside), env).cisa) return "switched off";
  if (new Date(now).getUTCHours() % 12 !== 7 && datesIn(await readDoc(env, KEYS.cisa), now)) return "not due";
  return fetchCisa(env, now);
}

// The dates, or null where there is no list, or only one from long ago.
export function datesIn(doc, now = Date.now()) {
  if (!doc || typeof doc !== "object" || !doc.dates || typeof doc.dates !== "object" || !(now / 1000 - Number(doc.at) < CISA.days * 86400)) return null;
  return Object.fromEntries(Object.entries(doc.dates).filter(([id, day]) => Object.hasOwn(CVES, id) && DAY.test(day)));
}
export const cisaDates = async (env, on) => (on.cisa ? datesIn(await readDoc(env, KEYS.cisa).catch(() => null)) : null);

// Which holes on the list were tried: [{ name, since, last }], each once. asked:
// [{ path, sent, last }] for the requests that were taken for a break-in. payloads:
// [{ kind, core, inner, last }], what was sent, where that was kept.
export function holesTried({ asked = [], payloads = [] }, dates) {
  const out = new Map();
  const add = (hole, last) => {
    // Several numbers mean that it may be any of them, so all have to be on the list.
    if (!hole || !hole.cves.length || !hole.cves.every((id) => Object.hasOwn(dates, id))) return;
    const name = `${hole.goes.split(",")[0]}, ${hole.cves.join(" or ")}`;
    out.set(name, { name, since: hole.cves.map((id) => dates[id]).sort()[0], last: Math.max(last, (out.get(name) || { last: 0 }).last) });
  };
  if (!dates) return [];
  const paths = new Map();
  for (const a of asked) {
    const key = `${a.path}\n${a.sent || ""}`;
    paths.set(key, { ...a, last: Math.max(a.last, (paths.get(key) || { last: 0 }).last) });
  }
  for (const a of paths.values()) add(holeOf({ path: a.path, name: a.sent }), a.last);
  const seen = new Set();
  for (const p of [...payloads].sort((a, b) => b.last - a.last)) {
    if (seen.has(p.skeleton)) continue;
    if (seen.size >= CISA.payloads) break;
    seen.add(p.skeleton);
    add(holeOf({ text: `${p.core.slice(0, CISA.text)}\n${p.inner ? p.inner.text.slice(0, CISA.text) : ""}` }), p.last);
  }
  return [...out.values()];
}
