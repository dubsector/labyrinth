// @ts-check
// Known attacks on pages that are really there. The site answers those as it answers
// everybody, and what was sent goes into the vault (payloads.js), once the answer is on its
// way. Off until the owner says so, site by site, on the Sites page.
//
// Real people are on these pages. So only what has the marks of a known attack is kept, and
// nothing is written down of anything else, not even that it was looked at. Some addresses
// are left alone altogether: where people sign in or pay, and where other services call.
// The owner can change that list for each site.
import { kindIn } from "./attacks.js";

// What the list has until its owner changes it.
export const NEVER = ("checkout check-out cart basket order orders pay payment payments billing invoice card stripe paypal klarna purchase buy donate webhook webhooks hook hooks callback ipn notify " +
  "login userlogin loginpage logon signin sign-in signup sign-up register logout password passwd forgot reset verify-email auth authenticate authorize oauth oauth2 sso saml 2fa mfa otp token tokens session sessions account accounts wp-login").split(" ");
export const NEVER_LIMITS = { entries: 100, length: 80 };

// What was typed, one to a line or with commas between them, as a list. An entry that begins
// with "/" is an address and all below it, any other a word anywhere in one.
export function cleanNever(value) {
  const all = Array.isArray(value) ? value : String(value || "").split(/[\s,]+/);
  const good = all.map((one) => String(one).trim().toLowerCase()).filter((one) => one.length <= NEVER_LIMITS.length && /^\/?[a-z0-9][a-z0-9._~%/-]*$|^\/$/.test(one));
  return [...new Set(good)].slice(0, NEVER_LIMITS.entries);
}

const apart = (text) => `/${text.replace(/[._~-]+/g, "/")}/`.replace(/\/{2,}/g, "/");
export function isLeftAlone(never, pathname) {
  let path = pathname.toLowerCase();
  try {
    path = decodeURIComponent(path);
  } catch {
    // As it came, then.
  }
  // What comes after a ";" is no part of the name.
  path = path.replace(/;[^/]*/g, "");
  const words = apart(path);
  return never.some((one) => (one[0] === "/" ? path === one || path.startsWith(one.endsWith("/") ? one : `${one}/`) : words.includes(apart(one))));
}

// Text, a form or JSON. A form with files in it may be anybody's upload.
export const isPlainText = (type) => type === null || /^\s*(text\/|application\/(json|xml|graphql|x-www-form-urlencoded|[\w.-]{1,60}\+(json|xml))\b)/i.test(type);

const PART = 12000;
// Whether a body has the marks of a known attack: at its start or at its end, as some fill it
// up with other text to slip past a filter. A new line is no sign of a command here, or a
// message with "cat" at the start of a line would be one.
export function isAttack(bytes) {
  const read = (part) => kindIn(new TextDecoder().decode(part).replace(/[\r\n]+|(?:%0d)?%0a/gi, " ")) !== "";
  return read(bytes.subarray(0, PART)) || (bytes.length > PART && read(bytes.subarray(Math.max(PART, bytes.length - PART))));
}
