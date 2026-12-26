// Is there a newer dashboard? Asked once a day of the project's own releases
// page, and said in one line at the top of every page when there is. Nothing
// is updated by itself, and the request carries nothing about this dashboard.
// LABYRINTH_UPDATE_CHECK_OFF stops it.
import { KEYS, readDoc, writeDoc } from "./store.js";
import { DASHBOARD_VERSION } from "./version.js";

const NEWEST = "https://github.com/dubsector/labyrinth/releases/latest";
export const HOW = "https://github.com/dubsector/labyrinth#updating-a-dashboard";
const DAY_MS = 86400000;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export function isNewer(there, here = DASHBOARD_VERSION) {
  if (!VERSION.test(there)) return false;
  const [a, b] = [there, here].map((v) => v.split(".").map(Number));
  const first = a.findIndex((part, i) => part !== b[i]);
  return first >= 0 && a[first] > b[first];
}

export async function checkRelease(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || env.LABYRINTH_UPDATE_CHECK_OFF) return "skipped";
  const held = await readDoc(env, KEYS.release);
  // A little under a day, so that an hourly run that comes early still counts.
  if (held && now - (Number(held.at) || 0) < DAY_MS - 1800000) return "asked already today";
  // The page answers with the address of the newest dashboard release. Only
  // its version is taken from there, and only when it looks like one.
  let version = "";
  try {
    const res = await fetch(NEWEST, { method: "HEAD", redirect: "manual", headers: { "user-agent": "labyrinth" }, signal: AbortSignal.timeout(8000) });
    const m = /\/releases\/tag\/dashboard-v(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(res.headers.get("location") || "");
    if (m) version = m[1];
  } catch {
    // Not reachable just now. What was known stays, and it is asked again
    // tomorrow rather than every hour.
  }
  await writeDoc(env, KEYS.release, { v: 1, at: now, version: version || (held && VERSION.test(held.version) ? held.version : "") });
  return version ? `newest is ${version}` : "no answer";
}

// The newer version there is, or "".
export async function newerVersion(env) {
  if (env.LABYRINTH_UPDATE_CHECK_OFF) return "";
  const held = await readDoc(env, KEYS.release);
  const there = String((held && held.version) || "");
  return isNewer(there) ? there : "";
}
