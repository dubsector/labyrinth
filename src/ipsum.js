// IPsum: addresses that several public block lists agree on, put together once
// a day by Miroslav Stampar and free for any use.
//
//   https://github.com/stamparm/ipsum
//
// The list is downloaded twice a day and kept here as the text it is, because
// finding one line in it is far less work than reading all of it. So no address
// is sent to anybody. Off until the owner switches it on.
import { readDoc, KEYS } from "./store.js";
import { switchesOf } from "./outside.js";

const FROM = "https://raw.githubusercontent.com/stamparm/ipsum/master/levels/";
const LEVELS = [5, 3];
const DAYS = 4;
const FOUR = /^\d{1,3}(\.\d{1,3}){3}$/;

async function download(level) {
  const res = await fetch(`${FROM}${level}.txt`, { headers: { "user-agent": "labyrinth" }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`list ${res.status}`);
  const text = await res.text();
  // One address a line, and at least some hundred of them.
  if (text.length > 2e6 || text.length < 1000 || !/^(\d{1,3}(\.\d{1,3}){3}\r?\n){5}/.test(text)) throw new Error("a list that does not look right");
  return text.replaceAll("\r", "").trim();
}

export async function fetchIpsum(env, now = Date.now()) {
  const texts = await Promise.all(LEVELS.map(download));
  await env.LABYRINTH_KV.put(KEYS.ipsum, `at ${Math.floor(now / 1000)}\n${LEVELS.map((level, i) => `lists ${level}\n${texts[i]}\n`).join("")}`, { expirationTtl: DAYS * 86400 });
  return "downloaded";
}
export const dropIpsum = (env) => env.LABYRINTH_KV.put(KEYS.ipsum, "at 0\n", { expirationTtl: 86400 });

export async function noteIpsum(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV || !switchesOf(await readDoc(env, KEYS.outside), env).ipsum) return "switched off";
  if (new Date(now).getUTCHours() % 12 !== 7) return "not due";
  return fetchIpsum(env, now);
}

// 5 or 3: on at least so many lists. 0 for on fewer, null for no list here.
export function findIn(text, ip) {
  const middle = String(text || "").indexOf("\nlists 3\n");
  if (middle < 0) return null;
  if (!FOUR.test(ip)) return 0;
  const at = text.indexOf(`\n${ip}\n`);
  return at < 0 ? 0 : at < middle ? 5 : 3;
}
export const onIpsum = async (env, ip) => findIn(await env.LABYRINTH_KV.get(KEYS.ipsum), ip);
