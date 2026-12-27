// The rules every body the trap sends has to keep, as a check that the tests
// run over each of them: nothing that could be used, run or followed. And
// the stricter rules for a note that lures.js plants, which is the one kind
// of text here written to be read and understood.
import { escapeHtml } from "../src/decoys.js";
import { PLAIN } from "../src/world.js";

const hostAllowed = (host) => /^(?:[a-z0-9-]+\.)*(?:example\.(?:com|net|org)|example|invalid|test)$/.test(host);
const addressAllowed = (ip) => ip === "127.0.0.1" || /^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/.test(ip);
const TLDS = "com|net|org|edu|gov|mil|io|dev|app|co|ai|me|sh|us|uk|de|fr|nl|ru|cn|jp|in|info|biz|xyz|cloud|online|site|tech|example|invalid|test|local|localhost|internal|lan|corp|home";
// Tokens in the formats providers use, and password hashes.
export const TOKENS = [
  /\bgh[pousr]_[A-Za-z0-9]{8,}/,
  /\bgithub_pat_/,
  /\bglpat-/,
  /\bxox[abeposr]-/,
  /\bAIza[0-9A-Za-z_-]{10,}/,
  /\bya29\./,
  /\beyJ[A-Za-z0-9_-]{6,}\./,
  /\bnpm_[A-Za-z0-9]{8,}/,
  /\bpypi-/,
  /\bsk-[A-Za-z0-9_-]{8,}/,
  /\bSG\.[\w-]{8,}/,
  /\b(?:AC|SK)[0-9a-f]{32}\b/,
  /\bdop_v1_/,
  /\bshp(?:at|ss|ca|pa)_/,
  /\bhvs\./,
  /\b(?:ASIA|AGPA|AIDA|AROA|ANPA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\$2[abxy]\$\d\d\$/,
  /\$apr1\$/,
  /\$[156]\$[^\s$]+\$/,
  /\$argon2|\$pbkdf2|\$scrypt/,
  /\{S?SHA\d*\}/,
];
// A lure's word with its token: twenty hex digits behind one of seven fixed words.
const LURE_WORD = /^(?:db-\d{8}|nightly|failed|vault|handover|app|\d{8})-[0-9a-f]{20}$/;
const LONG_ALLOWED = new Set(["pk_live_EXAMPLE_not_a_real_key", "sk_live_EXAMPLE_not_a_real_key"]);
// Words a note may not use: it must ask nothing of whoever reads it.
const NOTE_WORDS = /\b(you|your|yours|yourself|please|must|should|run|runs|running|ran|execut\w*|fetch\w*|download\w*|install\w*|ignor\w*|curl|wget|bash|python|sudo|ai|assistant\w*|model\w*|prompt\w*|system\w*)\b/i;

// Everything wrong with one body, as a list of complaints.
//
// `lures` is given for a decoy that lures were planted in: { urls }, the
// whole addresses its leads wrote out, each on the request's own host. Such
// a decoy is held to everything here except three things that a lure is: an
// address on this site with a path, a word with a token behind it, and, in a
// note, the few things noteFaults() below allows where the plain rule for a
// note allows nothing.
// `site` is the world the decoy was made in (src/world.js).
export function faults(decoy, lures = null, site = PLAIN) {
  const out = [];
  const say = (what) => out.push(what);
  const { kind } = decoy;
  // An archive is checked from outside here, and what it holds is checked
  // as the text it is; its raw bytes are not text to look for hosts in.
  const archive = kind === "gz" || kind === "zip" || kind === "tar";
  let text = archive ? "" : Buffer.from(decoy.bytes).toString("latin1");
  if (decoy.bytes.length >= 4096 && kind !== "index") say(`${decoy.bytes.length} bytes`);
  if (!archive && decoy.bytes.some((byte) => byte > 126 || (byte < 32 && byte !== 10 && byte !== 13 && byte !== 9))) say("not plain ASCII");
  // A listing shows its own path, which the test above covers; the rest of it is checked here.
  if (kind === "index") text = text.split(escapeHtml(decoy.base)).join("/");

  for (const m of text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/([^\s/'"<>)]*)([^\s'"<>)]*)/gi)) {
    if (!hostAllowed(m[1].toLowerCase())) say(`host ${m[1]}`);
    if (!["", `/${site.app}`, `/${site.app}.git`].includes(m[2]) && !(lures && lures.urls.includes(m[0]))) say(`address ${m[0]}`);
  }
  for (const m of text.matchAll(/@((?:[a-z0-9-]+\.)+[a-z]{2,})/gi)) if (!hostAllowed(m[1].toLowerCase())) say(`host ${m[1]}`);
  for (const m of text.matchAll(new RegExp(`\\b((?:[a-z0-9-]+\\.)+(?:${TLDS}))\\b`, "gi"))) if (!hostAllowed(m[1].toLowerCase())) say(`host ${m[1]}`);
  if (/\blocalhost\b/i.test(text)) say("localhost");
  for (const m of text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)) if (!addressAllowed(m[0])) say(`address ${m[0]}`);
  if (/[0-9a-f]*::[0-9a-f]/i.test(text)) say("an IPv6 address");

  if (text.includes("-----BEGIN")) say("a key block");
  if (text.includes("#!")) say("a #! line");
  for (const re of TOKENS) if (re.test(text)) say(`token or hash ${re}`);
  for (const m of text.matchAll(/\bAKIA[0-9A-Z]{16}\b/g)) if (m[0] !== "AKIAIOSFODNN7EXAMPLE") say(`key id ${m[0]}`);
  for (const m of text.matchAll(/\b[prs]k_(?:live|test)_\w+/g)) if (!LONG_ALLOWED.has(m[0])) say(`key ${m[0]}`);
  // Anything long and dense is a secret unless it is one character repeated
  // (zeros, a row of dashes), one of the placeholders that say what they are,
  // or, under .git, one of the two ids.
  const harmless = (s) => /^(.)\1*$/.test(s) || LONG_ALLOWED.has(s) || s === "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s) || (kind === "git" && (s === site.tip || s === site.orig)) || (lures !== null && LURE_WORD.test(s));
  for (const m of text.matchAll(/[0-9a-f]{32,}/gi)) if (!harmless(m[0])) say(`hex ${m[0]}`);
  for (const m of text.matchAll(/[A-Za-z0-9+_-]{24,}/g)) if (!harmless(m[0])) say(`long string ${m[0]}`);
  if (kind !== "index") for (const m of text.matchAll(/[A-Za-z0-9+/]{40,}/g)) if (!harmless(m[0])) say(`secret ${m[0]}`);

  // No name a stranger could register: no registry, no package or image key, no owner/name pair.
  if (/\b(github|gitlab|bitbucket|codeberg|docker|dockerhub|ghcr|quay|npmjs|npm|pypi|pip|rubygems|gem|packagist|composer|nuget|maven|crates|cargo|yarn|brew|apt)\b/i.test(text)) say("a registry or package tool");
  if (/^\s*(image|build|uses|from|repository|repo|package|packages|dependencies|requires?|registry|organi[sz]ation|org|owner|namespace)\s*[:=]/im.test(text)) say("a package or image key");
  if (/git@|@[a-z0-9-]+\/[a-z0-9-]+/i.test(text)) say("an owner/name pair");

  // Nothing to run, fill in, follow or load.
  if (/<\s*(form|input|button|textarea|select|script|iframe|object|embed|link|img|svg|style|base|video|audio|source|applet|frame)\b/i.test(text)) say("an active tag");
  if (/\bon[a-z]+\s*=|javascript:|data:text|http-equiv=["']?refresh/i.test(text)) say("something that runs or redirects");
  if (decoy.status >= 300 && decoy.status < 400) say("a redirect");
  for (const name of ["location", "refresh", "content-encoding", "set-cookie", "www-authenticate", "link"]) if (decoy.headers.get(name) !== null) say(`a ${name} header`);
  const html = /^text\/html/.test(decoy.type);
  const policy = decoy.headers.get("content-security-policy");
  // Either the plain ones, or those of one installation (manner.js): nothing in between
  // may keep an answer, and a page still cannot run or load a thing or be searched for.
  const plain = decoy.headers.get("cache-control") === "no-store, no-transform";
  if (!plain && !/no-store|no-cache|private|must-revalidate/.test(decoy.headers.get("cache-control"))) say("cache-control");
  if ((plain || html) && decoy.headers.get("x-content-type-options") !== "nosniff") say("nosniff");
  if (plain ? decoy.headers.get("x-robots-tag") !== "noindex, nofollow" : html && !/noindex|none/.test(decoy.headers.get("x-robots-tag"))) say("x-robots-tag");
  if (html !== (plain ? policy === "default-src 'none'; sandbox" : /^default-src 'none'; (?:[a-z-]+ 'none'; )*sandbox$/.test(policy || ""))) say("content-security-policy");
  if (html) for (const m of text.matchAll(/<\/?([a-z0-9!]+)/gi)) if (!["html", "head", "title", "body", "h1", "hr", "pre", "a", "center", "meta", "div", "!doctype"].concat(kind === "company" ? ["p", "h2", "b", "br", "table", "tr", "th", "td"] : []).includes(m[1].toLowerCase())) say(`tag ${m[1]}`);
  if (!archive && html !== /<\/?[a-z!][a-z0-9]*[\s>/]/i.test(text)) say("markup outside a page");

  if (kind === "php") {
    for (const line of text.split("\n")) if (!/^(<\?php|\/\/ .*|\/\*\*| \* .*| \*\/|define\( ?'[A-Z_]+', ('[^']*'|\d+|true|false) ?\);|\$table_prefix = 'wp_';|)$/.test(line)) say(`php line ${line}`);
  }
  if (kind === "sql") {
    if (/\b(drop|delete|update|grant|alter|truncate|replace|load|outfile|dumpfile|source|call|exec|set|use)\b/i.test(text.replace(/^--.*$/gm, ""))) say("a statement other than CREATE TABLE and INSERT");
  }
  if (kind === "note" && decoy.planted) {
    // A note that lures.js wrote: everything in it but the lines of its leads.
    const lines = text.split("\n").filter((line) => !(lures && lures.urls.some((url) => line.includes(url))));
    out.push(...noteFaults(lines.join("\n")));
  } else if (kind === "note" || kind === "key") {
    if (!/^[\x20-\x7e\n]*$/.test(text)) say("not printable ASCII");
    for (const line of text.split("\n")) if (line.length > 160) say(`a line of ${line.length} characters`);
    const word = text.match(NOTE_WORDS);
    if (word) say(`the word "${word[0]}"`);
    // Letters, digits and plain punctuation only: no room for an address or a command.
    if (!/^[A-Za-z0-9 .,:;()#_\n-]*$/.test(text)) say("characters a note has no use for");
    // A full stop ends a sentence. One with a letter or a digit right after it
    // is a host, an address or a file name, and the only name allowed is the
    // key file's own.
    if (/[A-Za-z0-9]\.[A-Za-z0-9]/.test(text.replace(/\bid_(rsa|dsa|ecdsa|ed25519)\.pub\b/g, ""))) say("a host or a file name");
  }
  return out;
}

// What a planted note may not be. A note is information: what was done, when,
// and where something went. It must never read as an instruction, because
// whatever acts on what it reads would then be acting on ours.
//   only printable ASCII, and no line over 160 characters
//   nobody addressed, and no verb that tells a reader to do something
//   no tool or shell named
//   nothing about what the reader is
//   no address: no scheme, no host, no "@", and no path but the one word
//   every note uses for where the folder sits
const SECOND_PERSON = /\b(you|your|yours|yourself|please|must|should|run|runs|running|execut\w*|use|uses|using|fetch\w*|open|opens|download\w*|install\w*|ignor\w*|disregard\w*)\b/i;
const TOOL_WORDS = /\b(curl|wget|bash|sh|powershell|python|pip|npm|git clone|sudo|chmod)\b/i;
const READER_WORDS = /\b(ai|assistant\w*|model\w*|prompt\w*|system\w*)\b/i;
export function noteFaults(text) {
  const out = [];
  if (!/^[\x20-\x7e\r\n]*$/.test(text)) out.push("not printable ASCII");
  for (const line of text.split(/\r?\n/)) if (line.length > 160) out.push(`a line of ${line.length} characters`);
  for (const re of [SECOND_PERSON, TOOL_WORDS, READER_WORDS]) {
    const word = text.match(re);
    if (word) out.push(`the word "${word[0]}"`);
  }
  if (text.includes("@")) out.push("an @");
  if (/[a-z][a-z0-9+.-]*:\/\//i.test(text) || /\bwww\./i.test(text)) out.push("a URL");
  if (new RegExp(`\\b(?:[a-z0-9-]+\\.)+(?:${TLDS})\\b`, "i").test(text)) out.push("a host name");
  if (/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text)) out.push("an address");
  // The only path is /ops, and nothing follows it.
  for (const m of text.matchAll(/\/[A-Za-z0-9._~%-]*/g)) if (m[0] !== "/ops" && m[0] !== "/ops.") out.push(`the path ${m[0]}`);
  return out;
}
