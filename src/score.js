// How sure Labyrinth is that an address is hostile, from 0 to 100: one number
// from what it saw itself and what others say. It is worked out when a page of
// the dashboard is read, and it decides nothing: what is
// trapped, how slowly, and with what never looks at it.
//
// Every piece of evidence has a weight between 0 and 1, how sure it alone would
// make us. Together they leave 1 - (1 - a)(1 - b)... so one strong reason gives a
// high score, many weak ones never quite do, and nothing passes 100. A new
// source is one more line in reasonsFor().
import { UNSAID } from "./classify.js";
import { grouped } from "./shell.js";

const DAY = 86400;
const count = (value) => Math.max(0, Number(value) || 0);
const fmt = grouped;
const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

// What it went after, in the words of classify.js. Only the strongest counts.
const AFTER = {
  "Passwords and keys": 0.35, "Backups and database dumps": 0.35, "Source code": 0.3, "AI tools and models": 0.3, "Admin logins": 0.25, "Config files": 0.25, "Planted backdoors": 0.25, WordPress: 0.2,
};
const ANYTHING = 0.15;
// Days for which a hole counts as one that attackers have only just taken up.
const FRESH = 90;
const HACKED = ["compromised", "malware", "c2", "doublepulsar"];

export const OWN = "Labyrinth saw";
export const strengthOf = (w) => (w >= 0.6 ? "strong" : w >= 0.25 ? "medium" : "weak");

// How much other people's words about this address count. Behind a Tor exit or
// a VPN are many, and the reports may be about any of them; a home or a phone
// gets a new address now and then.
export function sharedBy({ tor, shodan, abuse, network }) {
  const tags = (shodan && shodan.tags) || [];
  if (tor || tags.some((t) => /^(tor|vpn|proxy)$/i.test(t)) || /\b(vpn|proxy)\b/i.test(String(network || ""))) return 0.4;
  return abuse && /fixed line|residential|mobile/i.test(abuse.usage || "") ? 0.6 : 1;
}

// seen: what was recorded here, every time in unix seconds and 0 for never:
//   { total, last, days, after: [{ what, last }], marked, markedOther, attack, login,
//     followed, person, browser, took, holes: [{ name, since, last }] } (cisa.js)
// known: { name, verdict, role, given } from the Known bots page. gang: null or { why }.
// tor and drop: true, false or null for nobody looked. abuse and shodan: an
// answer of outside.js, or null. ipsum: 5, 3, 0 or null (ipsum.js).
function reasonsFor({ seen, known, gang, tor, drop, abuse, shodan, ipsum, network }, now) {
  const out = [];
  // A home address changes hands, so what was seen here fades.
  // tell: how it is put on a shared page, where the words would give a trap away.
  const fade = (last) => (!last || now - count(last) > 30 * DAY ? 0 : now - count(last) > 14 * DAY ? 0.5 : 1);
  const own = (w, last, text, tell = "") => {
    const left = w * fade(last);
    if (left) out.push({ w: left, from: OWN, text, tell, open: true });
  };
  own(0.85, seen.marked, seen.markedOther ? "Used a marked password that was shown to somebody else" : "Used a marked password it found here", "Used a stolen password");
  // An attack on a hole that is on CISA's list says more than one on any other, and the
  // most while it is new there. Of several attacks only the strongest counts.
  const [hole] = (seen.holes || []).map((h) => ({ ...h, w: now - Date.parse(h.since) / 1000 <= FRESH * DAY ? 0.86 : 0.78 })).sort((a, b) => b.w * fade(b.last) - a.w * fade(a.last));
  if (hole && hole.w * fade(hole.last) > 0.7 * fade(seen.attack)) own(hole.w, hole.last, `${hole.w > 0.8 ? "Tried a hole that attackers took up lately" : "Tried a hole used in real attacks"}: ${hole.name}, on CISA's list since ${hole.since}`);
  else own(0.7, seen.attack, "Tried a known attack");
  own(0.5, seen.login, "Tried to log in at a fake login", "Tried to log in where it has no account");
  // The pages of the made-up company are ours: reading them says nothing about others.
  const after = (seen.after || []).filter((a) => a.what).map((a) => (UNSAID.has(a.what) ? { ...a, what: "Other" } : a));
  const weight = ({ what, last }) => (Object.hasOwn(AFTER, what) ? AFTER[what] : ANYTHING) * (now - last > 30 * DAY ? 0 : now - last > 14 * DAY ? 0.5 : 1);
  const first = [...after].sort((a, b) => weight(b) - weight(a))[0];
  if (first) own(Object.hasOwn(AFTER, first.what) ? AFTER[first.what] : ANYTHING, first.last, first.what === "Other" ? "Asked for files that should not be there" : `Went after ${/^(A[IP]|Word)/.test(first.what) ? first.what : first.what.toLowerCase()}`);
  const kinds = new Set(after.filter((a) => a.what !== "Other").map((a) => a.what)).size;
  if (kinds >= 3) own(0.15, seen.last, `Went after ${kinds} different kinds of things`);
  own(0.3, seen.person, "A person probably looked too");
  own(0.25, seen.followed, "Followed a written hint, as an AI or a person would", "Read and understood text, as an AI or a person would");
  own(0.25, seen.took, "Went through page after page of fake company data", "Went through page after page of a company's data");
  // One that is known to lie about its name has that counted already, below.
  // Of one whose maker is known, it is no news either.
  if (!(known && (known.verdict !== "open" || known.role === "network"))) own(0.2, seen.browser, "A script dressed as a browser", "Claims to be a browser, without what a browser sends");
  if (gang) own((gang.why || []).includes("marker") ? 0.3 : 0.2, seen.last, "Belongs to a campaign");
  if (seen.days >= 2) own(seen.days >= 4 ? 0.25 : 0.15, seen.last, `Came back on ${fmt(seen.days)} different days`);
  if (seen.total >= 20) own(seen.total >= 200 ? 0.3 : 0.15, seen.last, `${fmt(seen.total)} trapped requests`);
  if (known && known.verdict === "fake") out.push({ w: 0.6, from: OWN, text: `Pretends to be ${known.given || known.name}`, open: true });

  if (crawler(known) && !crossedBy(seen) && snoops(seen, now)) own(0.2, seen.last, `Verified, but went looking for ${soughtBy(seen)}`);

  const share = sharedBy({ tor, shodan, abuse, network });
  // Two that tell of the same attacks: only the strongest counts in full.
  const told = [];
  const less = share < 1 ? ", counted less because others may use this address" : "";
  if (abuse && abuse.score) {
    const few = abuse.people < 3 ? 0.5 : 1;
    told.push({ w: 0.9 * (Math.min(100, abuse.score) / 100) * few * share, from: "AbuseIPDB", text: `Reported ${times(abuse.reports, "time", "times")} by ${times(abuse.people, "person", "people")}${less}` });
  }
  if (ipsum) told.push({ w: (ipsum >= 5 ? 0.5 : 0.35) * share, from: "IPsum", text: `On at least ${ipsum} public block lists${less}` });
  told.sort((a, b) => b.w - a.w).forEach((r, i) => out.push(i ? { ...r, w: r.w * 0.25 } : r));
  if (drop) out.push({ w: 0.6 * share, from: "Spamhaus", text: "Its network is on the DROP list: hijacked, or leased by spam or cybercrime operations" });
  const tags = (shodan && shodan.tags) || [];
  if (tags.some((t) => HACKED.includes(t.toLowerCase()))) out.push({ w: 0.6, from: "Shodan", text: "Looks hacked, or controls hacked machines" });
  if (tags.some((t) => t.toLowerCase() === "scanner")) out.push({ w: 0.2, from: "Shodan", text: "Known to scan the internet" });
  if (shodan && shodan.vulns && (share === 0.6 || tags.some((t) => t.toLowerCase() === "iot"))) out.push({ w: 0.25, from: "Shodan", text: "A home or a device with known holes, so it may be hacked itself" });
  if (tor) out.push({ w: 0.1, from: "Tor", text: "Comes through Tor, which hides who it is", open: true });
  return out.filter((r) => r.w > 0).sort((a, b) => b.w - a.w);
}

// Only what goes around by itself is held low. Behind a client that fetches for a
// person, or that comes from a company's network without a name, may be anybody.
const crawler = (known) => Boolean(known && known.verdict === "real" && (known.role || "crawler") === "crawler");
const crossedBy = (seen) => Boolean(seen.marked || seen.attack || seen.login || (seen.holes || []).length);
// secrets: [{ path, what, last }], what it asked for that nothing links to and no crawler
// needs. One may be an old link somewhere; two are no accident.
const soughtBy = (seen) => [...new Set(seen.secrets.map((s) => s.what.toLowerCase()))].join(" and ");
const snoops = (seen, now) => new Set((seen.secrets || []).filter((s) => now - s.last <= 30 * DAY).map((s) => s.path)).size >= 2;

// What such a one did that no honest one would, in a few words, or "" where nothing is.
export function liftedBy({ seen, known }, now = Date.now() / 1000) {
  if (!crawler(known)) return "";
  if (seen.marked) return "used a marked password";
  if (seen.attack || (seen.holes || []).length) return "tried a known attack";
  if (seen.login) return "tried to log in at a fake login";
  return snoops(seen, now) ? `went looking for ${soughtBy(seen)}` : "";
}

const together = (reasons) => Math.round(100 * (1 - reasons.reduce((left, r) => left * (1 - r.w), 1)));

// { score, level, reasons, held, open, answered }. `open` is the score from what
// Labyrinth found by itself, without a word from AbuseIPDB, Shodan, IPsum or Spamhaus:
// their terms leave open what may be passed on, so if a score ever leaves this
// dashboard it has to be that one.
export function score(evidence, now = Date.now() / 1000) {
  const { seen, known, abuse, shodan } = evidence;
  const reasons = reasonsFor(evidence, now);
  // One that is who it says it is, is held low, unless it did what no
  // honest one would.
  const held = crawler(known) && !crossedBy(seen) && !snoops(seen, now);
  const cap = (n) => (held ? Math.min(15, n) : n);
  const total = cap(together(reasons));
  const level = held ? "known" : total >= 80 ? "critical" : total >= 60 ? "high" : total >= 25 ? "medium" : (abuse || shodan) && seen.total >= 3 ? "low" : "unknown";
  const alone = reasonsFor({ ...evidence, abuse: null, shodan: null, ipsum: null, drop: null }, now);
  return { score: total, level, held, open: cap(together(alone)), reasons: reasons.map(({ w, from, text, tell }) => ({ from, text, strength: strengthOf(w), ...(tell ? { tell } : {}) })) };
}
