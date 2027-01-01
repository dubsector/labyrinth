// The name a client gives itself in its user agent: "ureq" in "ureq/2.12.1". It is
// its own claim, and what comes out of here is a plain word.

// What ordinary browsers put in theirs, and words that name nobody.
const COMMON = new Set(
  ("mozilla applewebkit khtml gecko chrome chromium crios safari version mobile edg edge edga edgios firefox fxios opr opera presto trident msie iemobile seamonkey " +
    "windows macintosh linux android iphone ipad ipod cros x11 wayland win64 wow64 win32 compatible intel ppc arm mac cpu tablet touch unknown khtml, " +
    "ucbrowser ubrowser samsungbrowser miuibrowser yabrowser vivaldi brave duckduckgo huaweibrowser heytapbrowser vivobrowser qqbrowser mqqbrowser micromessenger epiphany konqueror palemoon waterfox puffin silk " +
    "ubuntu kubuntu xubuntu lubuntu debian fedora centos redhat rhel suse opensuse gentoo manjaro arch mint raspbian freebsd openbsd netbsd sunos " +
    "build profile configuration midp cldc bot bots crawler spider scanner scan client test tests http https browser agent user-agent useragent script tool app web null none undefined").split(" ")
);
// Nobody calls a program "xkqvzt" or "aGVsbG8Q": letters that cannot be said,
// or capitals and digits all through it.
export function looksMade(word) {
  const letters = word.replace(/[^a-z]/gi, "");
  return letters.length < 3 || !/[aeiouy]/i.test(letters) && letters.length > 4 || /[bcdfghjklmnpqrstvwxz]{6}/i.test(word) || (word.match(/[a-z][A-Z]/g) || []).length > 3 || (word.match(/\d/g) || []).length > 3;
}
// "en-US" is the language of a browser.
const LANGUAGE = /^[a-z]{2}-[a-z]{2}$/i;
const fits = (word) => /^[A-Za-z][A-Za-z0-9._-]{2,29}$/.test(word) && !COMMON.has(word.toLowerCase()) && !LANGUAGE.test(word) && !looksMade(word);

// { key, word, match } or null. match is what a label looks for in a user agent.
export function nameIn(userAgent) {
  const ua = String(userAgent || "").slice(0, 400);
  const named = (word, match) => ({ key: word.toLowerCase(), word, match: match.toLowerCase() });
  for (const [, word] of ua.matchAll(/(?:^|[\s(;,])([A-Za-z][A-Za-z0-9._-]{0,60})\/[\w.]/g)) if (fits(word)) return named(word, `${word}/`);
  if (!/^mozilla\//i.test(ua)) {
    const [word] = ua.trim().split(/[\s/(;,]/);
    return fits(word) ? named(word, word) : null;
  }
  // A phone's model is in there too, and is nothing to ask about.
  const inside = /^[^(]*\(([^)]*)\)/.exec(ua);
  if (!inside || /android|iphone|ipad|cros/i.test(inside[1])) return null;
  for (const part of inside[1].split(";")) {
    const [word] = part.trim().split(/[\s/:]/);
    if (word.length > 3 && fits(word)) return named(word, word);
  }
  return null;
}
// Whether a word is one of those.
export const isCommon = (word) => ((plain) => COMMON.has(plain) || LANGUAGE.test(plain))(String(word).toLowerCase().replace(/\/$/, ""));

// The name of one that does not even pass for a browser: "" for everybody else, as an
// ordinary browser may well carry the name of an app or a phone.
const BROWSER = /(chrome|crios|firefox|fxios|safari|edge?|edga|edgios|opr|opera|trident|msie|gecko)[/ ]\d/i;
export function selfName(userAgent) {
  const ua = String(userAgent || "").slice(0, 400);
  const found = BROWSER.test(ua) ? null : nameIn(ua);
  return found ? found.word : "";
}
