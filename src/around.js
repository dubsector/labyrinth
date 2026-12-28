// What a question to Claude may say about the paths a bot asked for (names.js, looked.js).
// One path alone says little, several together often give a product or a tool away. No address
// leaves here, and no path that holds the name of one of the owner's sites: bots try those as
// file names.
import { sql, canQuery, readDoc, withoutIgnored, datasetOf, missesOf, KEYS } from "./store.js";
import { normalizeSites } from "./sites-list.js";
import { mentions, ownWords } from "./share.js";
import { noHosts, noPacks } from "./unknown.js";

export const AROUND = { days: 7, visitors: 40, near: 8, most: 12, rows: 3000 };
// Bots choose the paths, so only a plain one gets into a query.
const PLAIN = /^\/[\w.@~/-]{1,199}$/;
const ADDRESS = /^[0-9a-f.:]{2,45}$/i;

// Gives back the path as it may be told, or "".
export async function tellable(env) {
  const list = normalizeSites(await readDoc(env, KEYS.sites));
  // Only the domain itself: "mail" of mail.example.com is in many a path.
  const hosts = [...list.sites.map((s) => s.host), ...list.gone].map((host) => String(host).split(".").slice(-2).join("."));
  const words = ownWords({ hosts, names: list.sites.map((s) => s.name), emails: String(env.LABYRINTH_ALLOWED_EMAILS || "").split(",") });
  return (path) => (mentions(path, words) ? "" : noPacks(noHosts(String(path))).slice(0, 200));
}

// { path: what the same visitors asked for right before and after it, the most common first }
export async function askedAround(env, all) {
  const paths = all.filter((path) => PLAIN.test(path));
  if (!canQuery(env) || !paths.length) return {};
  try {
    const recent = `timestamp > NOW() - INTERVAL '${AROUND.days}' DAY${withoutIgnored(env)}`;
    const came = await sql(env, `SELECT blob1 AS path, index1 AS ip, max(toUnixTimestamp(timestamp)) AS at FROM ${missesOf(env)} WHERE ${recent} AND blob1 IN (${paths.map((path) => `'${path}'`).join(", ")}) GROUP BY path, ip ORDER BY at DESC LIMIT 200`);
    const ips = [...new Set(came.map((r) => String(r.ip)))].filter((ip) => ADDRESS.test(ip)).slice(0, AROUND.visitors);
    if (!ips.length) return {};
    const asked = (from) => sql(env, `SELECT index1 AS ip, blob1 AS path, min(toUnixTimestamp(timestamp)) AS at FROM ${from} WHERE ${recent} AND index1 IN (${ips.map((ip) => `'${ip}'`).join(", ")}) GROUP BY ip, path ORDER BY at LIMIT ${AROUND.rows}`);
    const [rows, may] = [(await Promise.all([asked(missesOf(env)), asked(datasetOf(env))])).flat().sort((a, b) => a.at - b.at), await tellable(env)];
    const visits = new Map(ips.map((ip) => [ip, []]));
    for (const r of rows) if (visits.has(String(r.ip))) visits.get(String(r.ip)).push(String(r.path));
    const out = {};
    for (const path of paths) {
      const seen = new Map();
      for (const all of visits.values()) {
        const at = all.indexOf(path);
        if (at < 0) continue;
        for (const other of new Set(all.slice(Math.max(0, at - AROUND.near), at + AROUND.near + 1).map(may))) if (other && other !== "/" && other !== may(path)) seen.set(other, (seen.get(other) || 0) + 1);
      }
      out[path] = [...seen].sort((a, b) => b[1] - a[1]).slice(0, AROUND.most).map(([other]) => other);
    }
    return out;
  } catch {
    // The question can be asked without it.
    return {};
  }
}
