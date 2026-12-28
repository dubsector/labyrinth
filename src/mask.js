// @ts-check
// A path as it may be written down anywhere (copy.js has the rest of what may be known of
// a request). Apart from there because every hit and every miss needs it, and that one is
// a lot of code.

const WORDS = /^(?:[a-z]+|\d+)$/i;
// Letters and digits in one run, long enough to be a key. A name made of words and
// numbers, such as backup-2024-01-01-website, is none.
export const isKey = (run) => run.length >= 20 && /\d/.test(run) && /[a-z]/i.test(run) && !run.split(/[-_]+/).every((part) => part === "" || WORDS.test(part));
export const hole = (what) => `{${what.length}}`;
export const plain = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
// One part of an address: whatever may be somebody's own is only a length.
export function maskPart(part) {
  const open = plain(part);
  if (/[\w.+-]@[a-z0-9-]+\.[a-z0-9.-]+/i.test(open) || /^[^@\s]+@[^@\s]+$/.test(open)) return hole(open);
  const masked = open
    .replace(/eyJ[\w-]{5,}(?:\.[\w-]*){1,2}/g, hole)
    .replace(/(?<![0-9a-f])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![0-9a-f])/gi, hole)
    .replace(/(?<![a-z0-9])[0-9a-f]{16,}(?![a-z0-9])/gi, hole)
    .replace(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, hole)
    .replace(/[\w-]{20,}/g, (run) => (isKey(run) ? hole(run) : run))
    .replace(/[a-z0-9+=~]{20,}/gi, (run) => (isKey(run) ? hole(run) : run));
  return masked === open ? part : masked;
}
// A path as it may be written down anywhere. A brace cannot occur in a path that came through
// a URL parser, so a masked one is never mistaken for one that was asked for.
export const maskPath = (path) => String(path).slice(0, 2000).split("/").map(maskPart).join("/");
export const isMasked = (path) => /\{\d+\}/.test(String(path));
