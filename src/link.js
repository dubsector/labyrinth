// @ts-check
// The line between the dashboard and a Labyrinth in another Cloudflare account.
// The other account always calls, and only these doors answer it: "now" and "push" take the
// records it made, "config" gives it what it needs to know, and "learned" what was learned
// on its sites before they moved. This file holds what
// both ends share: the signature and the shape of a record.
//
// The owner makes a pair of keys (tools/account-key.mjs). The private half goes into the
// other account as a secret, and the dashboard keeps the public half only, so whoever
// reads the dashboard's database still cannot speak for the account. Every call is
// signed over the door, the key, the time, a number that only ever rises, and the body.
import { PARTS } from "./sites-list.js";

export const DOORS = ["now", "push", "config", "learned"];
// What the last of them gives, one at a time (learned.js).
export const LEARNED = ["paths", "pacing", "networks"];
export const LINK = {
  // How far the time of a call may be off, in seconds.
  old: 300,
  // Records in one call, how large one of them may be, and the call.
  rows: 100,
  record: 4096,
  bytes: 256000,
  // Visits that the records of one call may stand for. Cloudflare takes 250 points from one
  // run of a Worker, and each visit becomes one.
  visits: 240,
  // The least time between two calls of an account, in seconds. It calls once a minute.
  // Records wait this many seconds, until all of the same second have been saved.
  settle: 120,
  // The oldest that is still taken.
  back: 48 * 3600,
};
const bytesOf = (text) => new TextEncoder().encode(text);
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text) => Uint8Array.from(text.match(/../g), (h) => parseInt(h, 16));
export const PUBLIC = /^[0-9a-f]{64}$/;

// What the owner puts into the other account, as one secret (LABYRINTH_LINK):
// "<public half>.<private half>@lab.example.com/lab".
export function readLink(value) {
  const m = /^([0-9a-f]{64})\.([0-9a-f]{96})@([a-z0-9.-]{4,100})((?:\/[A-Za-z0-9_-]+)*)\/?$/.exec(String(value || "").trim());
  return m ? { open: m[1], secret: m[2], url: `https://${m[3]}${m[4]}` } : null;
}
export async function freshPair() {
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  return { open: hex(await crypto.subtle.exportKey("raw", pair.publicKey)), secret: hex(await crypto.subtle.exportKey("pkcs8", pair.privateKey)) };
}
const said = async ({ door, open, at, turn, body }) => bytesOf(`labyrinth ${door}\n${open}\n${at}\n${turn}\n${hex(await crypto.subtle.digest("SHA-256", bytesOf(body)))}`);

// The header that goes with a call: "<public half>.<seconds>.<number>.<signature>".
export const HEADER = "x-labyrinth-account";
export async function signed({ open, secret }, { door, at, turn, body }) {
  const key = await crypto.subtle.importKey("pkcs8", unhex(secret), "Ed25519", false, ["sign"]);
  return `${open}.${at}.${turn}.${hex(await crypto.subtle.sign("Ed25519", key, await said({ door, open, at, turn, body })))}`;
}
export function readHeader(value) {
  const m = /^([0-9a-f]{64})\.(\d{10})\.(\d{13})\.([0-9a-f]{128})$/.exec(String(value || ""));
  return m ? { open: m[1], at: Number(m[2]), turn: Number(m[3]), mark: m[4] } : null;
}
export const isRecent = (at, now) => Math.abs(now / 1000 - at) <= LINK.old;
export async function isSigned({ door, open, at, turn, mark, body }) {
  try {
    const key = await crypto.subtle.importKey("raw", unhex(open), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, unhex(mark), await said({ door, open, at, turn, body }));
  } catch {
    return false;
  }
}

// ---- a record --------------------------------------------------------------------

// Records travel as they are stored (record.js): { t, i, b, d }, the second it was
// saved, the address, the texts and the numbers. There is no place in it for what a bot
// sent, whole, and there never will be. Each text has its longest length and what it may
// be made of, and each number its largest, by place.
const WORD = /^[a-z0-9 _.:-]*$/i;
const HEX = /^[0-9a-f]*$/;
const PATH = /^\/[^\s?#]*$/;
const NUMBER = /^\d*$/;
const SENT = /^[A-Za-z0-9_/ ,.():|-]*$/;
const NAMES = /^[!#$%&'*+.^_`|~0-9a-z,-]*$/i;
const LAND = /^[A-Z0-9]*$/;
// before: how many numbers a record had until Maze 0.57.0, where there are more now.
export const KINDS = {
  probes: {
    host: 8,
    texts: [[200, PATH], [20, WORD], [40], [400], [12, NUMBER], [120], [4, LAND], [80], [100], [80], [20, WORD], [16, HEX], [16, HEX], [400, NAMES], [40, SENT], [20, WORD], [200, /^[A-Z0-9,]*$/], [20, HEX], [20, HEX], [403, SENT]],
    numbers: [1e10, 1e10, 1, 1e10, 1e6, 1000, 15, 7, 65535, 1, 2 ** 32, 65535, 65535, 65535, 65535, 2 ** 42, 1000, 65535, 1e10, 2 ** 48],
  },
  misses: { host: 7, texts: [[200, PATH], [12, WORD], [80], [400], [12, NUMBER], [120], [4, LAND], [100], [16, HEX], [16, HEX], [1, NUMBER], [20, WORD], [6, WORD]], numbers: [1, 2 ** 32, 2 ** 48], before: 2 },
};
// How many visits a record stands for. When one address comes very often, Cloudflare stores
// only some of its visits, each with this number. An older Maze does not send it.
export const visitsOf = (row) => (row && Number.isInteger(row.n) && row.n > 1 ? Math.min(row.n, LINK.visits) : 1);
// How often each record is saved here: as often as it says, as long as all of them together
// stay within `most`. Otherwise each gets its part of what there is, and never less than once.
export function timesOf(counts, most) {
  const more = counts.reduce((sum, n) => sum + n - 1, 0);
  const room = Math.max(0, most - counts.length);
  return more <= room ? counts : counts.map((n) => 1 + Math.floor(((n - 1) * room) / more));
}
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
export function isAddress(ip) {
  if (ip === "unknown") return true;
  const four = V4.exec(ip);
  if (four) return four.slice(1).every((n) => Number(n) < 256);
  if (!/^[0-9a-f:]{3,39}$/.test(ip) || ip.includes(":::")) return false;
  const halves = ip.split("::");
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half ? half.split(":") : []));
  return groups.every((g) => /^[0-9a-f]{1,4}$/.test(g)) && (halves.length === 2 ? groups.length < 8 : groups.length === 8);
}
// The names a site may be asked by: itself, its www address and the names a made-up
// company can have.
export const belongsTo = (host, sites) => sites.some((site) => host === site || host === `www.${site}` || PARTS.some((name) => host === `${name}.${site}`));
// Characters nobody sees, or that turn the text around them.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

// The record as this account saves it, or null for one that is dropped. The number of
// the account goes next to double10, and how late the record came next to double17: both
// have room, and a record of this account looks as it always did (0 for both).
export function takeRecord(kind, row, { account, sites, now }) {
  const shape = KINDS[kind];
  if (!row || typeof row !== "object" || !Array.isArray(row.b) || !Array.isArray(row.d) || typeof row.i !== "string") return null;
  if (row.b.length !== shape.texts.length || ![shape.numbers.length, shape.before].includes(row.d.length) || !Number.isInteger(row.t)) return null;
  const late = Math.floor(now / 1000) - row.t;
  if (late < 0 || late > LINK.back) return null;
  if (!row.d.every((n, at) => Number.isInteger(n) && n >= 0 && n <= shape.numbers[at])) return null;
  if (!row.b.every((text, at) => typeof text === "string" && text.length <= shape.texts[at][0])) return null;
  const blobs = row.b.map((text) => text.replace(HIDDEN, " "));
  if (!blobs.every((text, at) => !shape.texts[at][1] || shape.texts[at][1].test(text))) return null;
  if (!isAddress(row.i) || !belongsTo(blobs[shape.host], sites) || blobs.join("").length > LINK.record) return null;
  const doubles = [...row.d];
  while (doubles.length < 10) doubles.push(0);
  doubles[9] += 2 * account;
  if (kind === "probes") {
    doubles[16] += 1024 * late;
  }
  return { indexes: [row.i], blobs, doubles };
}
