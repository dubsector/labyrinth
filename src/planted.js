// Planted keys that say where they were taken. A password, a token or a backup
// code that a decoy holds is made from the place it lies in and a number for the
// network that is shown it, sealed and scrambled so that it looks like any other.
// When one comes back, it says both. Nothing is written down when it is handed out,
// and nobody's address is in it: the number is two bytes of a keyed hash of the
// network, which thousands of networks share.
//
// The same network always finds the same key in the same place. Whatever has one
// character changed is not ours. lures.js does the same for its marked passwords,
// in the room its own tokens have.
import { hmac } from "./hmac.js";
import { networkOf } from "./budget.js";

// Where a key can lie. The number is what a key and a recorded row carry, so it is
// never given to another place. 0 is a key from before they said so, and 31 is the last
// that a marked password has room for (lures.js).
export const PLACES = {
  env: [1, "a .env file"], envs: [2, "a .env file by another name"], copy: [3, "an old copy of the .env file"], json: [4, "a settings file"], keys: [5, "the API's list of keys"],
  start: [6, "the start page behind the sign-in"], vault: [7, "the tool server's vault"], accounts: [8, "the API's list of accounts"], codes: [9, "the list of backup codes"],
  file: [10, "a shared file of the staff"], replaced: [12, "the outdated one of two notes"], current: [13, "the current one of two notes"], history: [11, "the history of the repository"],
  image: [14, "the settings of a container image"], health: [15, "the application's settings page"],
  backup: [16, "a sample of a backup"], log: [17, "the log of a build"],
  portal: [18, "the customer portal"],
  info: [19, "the old server's settings page"], errors: [20, "the old server's error log"], shell: [21, "the old server's command history"],
  map: [23, "the portal's source map"],
  vite: [30, "a file read through the development server"],
  prompt: [22, "a file read on the old server's command line"],
  renewed: [24, "a key that the API renewed"],
  assist: [29, "the support assistant's instructions"],
  notes: [27, "the notes on the backup"], again: [28, "the settings file of the payouts"],
  handover: [31, "the settings in the handover folder"],
  cloud: [25, "a cloud key file"], stored: [26, "a file in the storage, which is on the old server too"],
};
const NAMES = new Map(Object.values(PLACES));
export const placeNumber = (key) => (Object.hasOwn(PLACES, key) ? PLACES[key][0] : 0);
export const placeName = (n) => NAMES.get(Number(n)) || "";

const text = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const mac = (secret, said) => hmac(secret, text.encode(`planted key|${said}`));

// 1 to 65535 for a network; 0 is for nobody in particular.
export function tagOf(secret, ip) {
  const bytes = mac(secret, `network|${networkOf(ip)}`);
  return ((bytes[0] << 8) | bytes[1]) || 1;
}

// `size` bytes as hex: what it says, hidden, and then the seal. The place is left
// out of one too short for it, whose `family` says it.
const said = (size, place, tag) => (size < 8 ? [tag >> 8, tag & 255] : [place, tag >> 8, tag & 255]);
const sealed = (secret, family, host, body, size) => mac(secret, `seal|${family}|${host}|${body.join(".")}`).subarray(0, size - body.length);
export function plant(secret, { family, host, size, place = 0, tag }) {
  const body = said(size, place, tag);
  const seal = sealed(secret, family, host, body, size);
  const pad = mac(secret, `pad|${family}|${host}|${hex(seal)}`);
  return hex(body.map((b, i) => b ^ pad[i])) + hex(seal);
}
// { place, tag }, or null for anything that is not one of ours.
export function dig(secret, { family, host, size }, value) {
  if (typeof value !== "string" || value.length !== size * 2 || !/^[0-9a-f]+$/.test(value)) return null;
  const bytes = value.match(/../g).map((b) => parseInt(b, 16));
  const count = said(size, 0, 0).length;
  const seal = hex(bytes.slice(count));
  const pad = mac(secret, `pad|${family}|${host}|${seal}`);
  const body = bytes.slice(0, count).map((b, i) => b ^ pad[i]);
  if (hex(sealed(secret, family, host, body, size)) !== seal) return null;
  return { place: count > 2 ? body[0] : 0, tag: (body.at(-2) << 8) | body.at(-1) };
}
