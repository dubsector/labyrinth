// @ts-check
// Signing in with Cloudflare Access, for an owner with no login server.
//
// Access guards one address only, the dashboard's callback. A visitor without
// a session is sent there, Access asks who they are, and passes the request on
// with a signed token that says so. That token is checked here, and from then
// on the dashboard's own session cookie is used, as with any other login.
//
// Only that one address, because this Worker is on the way to whole sites: a
// login in front of all of it would stop their visitors, and no bot could
// reach a trap either.
//
// Two settings, neither of them secret:
//   LABYRINTH_ACCESS_TEAM  the team name, as in TEAM.cloudflareaccess.com
//   LABYRINTH_ACCESS_AUD   the "Application Audience (AUD) Tag" of the
//                          application, which ties the token to this dashboard
import { b64urlJson, signedBy } from "./jwt.js";
import { loginName } from "./people.js";

const HEADER = "cf-access-jwt-assertion";
// Cloudflare changes its keys every six weeks.
const KEYS_MS = 3600_000;
// A key that is not known is looked for again, but not for every request.
const AGAIN_MS = 60_000;
// Clocks may differ by this many seconds.
const SLACK = 60;

// { team, aud } if both are set and look right; { problem } in words if only
// one is, or one is something else; null if Access is not used at all.
/** @returns {{ issuer: string, aud: string, problem?: undefined } | { problem: string } | null} */
export function accessOf(env) {
  const team = String((env && env.LABYRINTH_ACCESS_TEAM) || "").trim().toLowerCase();
  const aud = String((env && env.LABYRINTH_ACCESS_AUD) || "").trim().toLowerCase();
  if (!team && !aud) return null;
  if (!team || !aud) return { problem: `${team ? "LABYRINTH_ACCESS_AUD" : "LABYRINTH_ACCESS_TEAM"} is not set.` };
  // The whole address may have been pasted.
  const name = /^(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.cloudflareaccess\.com\/?)?$/.exec(team);
  if (!name) return { problem: "LABYRINTH_ACCESS_TEAM is not a team name." };
  if (!/^[0-9a-f]{64}$/.test(aud)) return { problem: "LABYRINTH_ACCESS_AUD is not an AUD tag, which is 64 letters and digits." };
  return { issuer: `https://${name[1]}.cloudflareaccess.com`, aud };
}
export const accessLogout = (access) => `${access.issuer}/cdn-cgi/access/logout`;

/** @type {{ issuer: string, at: number, keys: any[] }} */
let held = { issuer: "", at: 0, keys: [] };
async function keyFor(issuer, kid) {
  const find = () => (held.issuer === issuer ? held.keys.find((k) => k && k.kid === kid) : null);
  const age = held.issuer === issuer ? Date.now() - held.at : Infinity;
  if (age < KEYS_MS && (find() || age < AGAIN_MS)) return find();
  const res = await fetch(`${issuer}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Cloudflare Access answered ${res.status}`);
  const { keys } = await res.json();
  held = { issuer, at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return find();
}

// The e-mail address Access vouches for and when it made the token, in seconds:
// { email, at }. Or null: no token, one for something
// else, one that ran out, a wrong signature, or a machine's token, which has no
// address. Throws only if the keys could not be had.
export async function accessWho(request, { issuer, aud }, now = Date.now()) {
  const parts = String(request.headers.get(HEADER) || "").split(".");
  if (parts.length !== 3) return null;
  let header, claims;
  try {
    [header, claims] = [b64urlJson(parts[0]), b64urlJson(parts[1])];
  } catch {
    return null;
  }
  if (!header || !claims || header.alg !== "RS256" || !header.kid) return null;
  const seconds = now / 1000;
  if (claims.iss !== issuer || ![claims.aud].flat().includes(aud) || claims.type !== "app") return null;
  if (!(claims.exp > seconds) || Number(claims.nbf || 0) > seconds + SLACK) return null;
  if (typeof claims.email !== "string" || !claims.email.includes("@")) return null;
  const jwk = await keyFor(issuer, header.kid);
  if (!jwk) return null;
  try {
    const email = (await signedBy(jwk, parts)) && loginName(claims.email);
    return email ? { email, at: Number(claims.iat) || 0 } : null;
  } catch {
    return null;
  }
}
export const cameFromAccess = (request) => request.headers.has(HEADER);
