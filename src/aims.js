// What a disguised bot goes for, how it is dressed, and how far each address got.
// A tool's own name is only ever given on a real match (classify.js). Everything
// here is read off what an address did, and the Bot page shows from what.
import { keptFor } from "./kept.js";
import { EXPLORING, afterFor, isScript, shownAs, wantedAs } from "./classify.js";
import { saysMore } from "./signs.js";

const num = (v) => Number(v) || 0;
const text = (v) => (v == null ? "" : String(v));

// ---- what it goes for --------------------------------------------------------

export const BROWSER = "Claims to be a browser";
export const AIM = { least: 3, share: 0.6 };
export const TOO_LITTLE = "Passing by";
export const SWEEP = "Wide sweep";
const HUNTERS = {
  WordPress: "WordPress scanner", "Passwords and keys": "Secrets hunter", "Source code": "Source code hunter", "Config files": "Config hunter",
  "API details": "API prober", [EXPLORING]: "Site walker", "Mail server": "Site walker", "Backups and database dumps": "Backup hunter",
  "Admin logins": "Login hunter", "AI tools and models": "AI tool hunter", "Server details": "Server prober", "Break-in attempts": "Break-in tool", "Planted backdoors": "Backdoor hunter",
};

// asks: [[what it was after, how often]]. Returns { name, n, of, what }, where n of
// the `of` asks were for `what`.
export function aimOf(asks) {
  const sums = new Map();
  let of = 0;
  for (const [what, n] of asks) {
    of += num(n);
    const name = Object.hasOwn(HUNTERS, what) ? HUNTERS[what] : "";
    if (!name) continue;
    if (!sums.has(name)) sums.set(name, { name, n: 0, what: name === "Site walker" ? "the pages or the mail of the fake company" : wantedAs(what) });
    sums.get(name).n += num(n);
  }
  if (of < AIM.least) return { name: TOO_LITTLE, n: 0, of, what: "" };
  const [first] = [...sums.values()].sort((a, b) => b.n - a.n);
  return first && first.n >= AIM.share * of ? { ...first, of } : { name: SWEEP, n: first ? first.n : 0, of, what: "" };
}

// ---- how it is dressed -------------------------------------------------------

export const SCRIPT = "Script dressed as a browser";
export const DRIVEN = "Real browser, driven by a program";
// Since when each browser sends the sec-fetch headers with everything it asks
// for over an encrypted connection. Of an older one their absence says nothing.
const SENDS = [[/\bChrom(?:e|ium)\/(\d{1,3})/, "Chrome", 80], [/\bFirefox\/(\d{1,3})/, "Firefox", 90], [/\bVersion\/(\d{1,3}(?:\.\d)?)[^ ]* (?:Mobile\/\w+ )?Safari\//, "Safari", 16.4]];
const browserOf = keptFor((ua) => {
  for (const [re, name, since] of SENDS) {
    const hit = re.exec(ua);
    if (hit) return { name: `${name} ${parseInt(hit[1], 10)}`, sends: Number(hit[1]) >= since };
  }
  return null;
});
export const browserIn = (ua) => browserOf(text(ua).slice(0, 400));
// Every browser there has ever been names its languages, encrypted or not.
// The names of the headers are cut at 400 characters (record.js), and in a list
// that long they may have been cut off.
export const DRESS_SQL =
  `max(if(blob14 LIKE '%sec-fetch-%', 1, 0)) AS worn, ` +
  `max(if(blob14 != '' AND blob14 NOT LIKE '%sec-fetch-%' AND blob15 LIKE '%TLS%' AND length(blob14) < 400, 1, 0)) AS bare, ` +
  `max(if(blob14 != '' AND blob14 NOT LIKE '%accept-language%', 1, 0)) AS mute`;
// "" where there is no telling: nothing recorded, no encryption, or an old browser.
export function dressOf({ ua, worn, bare, mute }) {
  const says = browserIn(ua);
  if (num(mute) && says) return SCRIPT;
  if (num(bare)) return says && says.sends ? SCRIPT : "";
  return num(worn) ? DRIVEN : "";
}
export function wornIn(headers, transport) {
  const names = text(headers);
  const worn = names.includes("sec-fetch-");
  return { worn: worn ? 1 : 0, bare: names && !worn && /TLS/.test(text(transport)) && names.length < 400 ? 1 : 0, mute: names && !names.includes("accept-language") ? 1 : 0 };
}

// ---- names for a page of probes ----------------------------------------------

// Of what was found out about an address (verdictsOf in known.js), the one that a client shown as `name` is, or null. Nobody's name and a
// network that is a maker's own go together, so that one fits any client without.
export function verdictFor(one, name) {
  if (!one) return null;
  const says = name.startsWith("Says: ") ? name.slice(6) : name;
  const all = one.all || [one];
  return all.find((v) => v.claim === says) || (name.startsWith("Says: ") ? null : all.find((v) => v.role === "network")) || null;
}

// clients: { ip, tool, ua, sig, stack, n, worn, bare, mute }, asks: { ip, path, kind, n } of those that
// claim to be a browser, kits: ip -> name (kits.js), verdicts: verdictsOf (known.js).
// Returns { name(r), tool(r), dress(ip), of(ip) }: what one probe's bot is called, the same as the
// Tools card puts it, how an address is dressed, and what it is called for the most part.
export function namesFor({ clients = [], asks = [], kits = null, verdicts = null, rules = null, signs = {}, after = afterFor(rules) }) {
  const sorted = new Map();
  const wanted = new Map();
  for (const r of asks) {
    const key = `${text(r.kind)} ${r.path}`;
    let what = sorted.get(key);
    if (what === undefined) sorted.set(key, (what = after(r.path, text(r.kind))));
    const ip = text(r.ip);
    const list = wanted.get(ip);
    if (list) list.push([what, r.n]);
    else wanted.set(ip, [[what, r.n]]);
  }
  const aims = new Map([...wanted].map(([ip, list]) => [ip, aimOf(list).name]));
  const called = new Map();
  const toolOf = (r) => {
    const sign = Object.hasOwn(signs, text(r.ip)) ? signs[text(r.ip)] : null;
    return sign && saysMore(sign.tool, r.tool) ? sign.tool : r.tool;
  };
  const shown = (r, as = toolOf(r)) => {
    const key = `${text(as)}\n${text(r.ua)}\n${text(r.sig)}\n${text(r.stack)}`;
    let kind = called.get(key);
    if (kind === undefined) called.set(key, (kind = shownAs(as, r.ua, rules, text(r.sig), text(r.stack))));
    return kind;
  };
  const name = (r) => {
    const kind = shown(r);
    const ip = text(r.ip);
    if (!OPEN.has(kind) && !isScript(kind)) return kind;
    return (kits && kits.get(ip)) || (kind === BROWSER ? aims.get(ip) || TOO_LITTLE : kind);
  };
  const tool = (r) => {
    const kind = name(r);
    const one = verdictFor(verdicts && verdicts.get(text(r.ip)), kind);
    if (!one) return kind;
    // Nothing better is known of a script or a browser from there. A tool keeps its name.
    if (one.role === "network") return isScript(kind) || OPEN.has(kind) || kind === TOO_LITTLE ? one.name : kind;
    if (one.verdict === "fake") return `${one.name}, fake`;
    return one.verdict === "real" ? `${one.name}, verified` : kind;
  };
  const most = new Map();
  const dressed = new Map();
  for (const r of clients) {
    const ip = text(r.ip);
    if (!most.has(ip) || num(r.n) > num(most.get(ip).n)) most.set(ip, r);
    if (shown(r, "") !== BROWSER) continue;
    const how = dressOf(r);
    // Caught without them once is enough.
    if (how && dressed.get(ip) !== SCRIPT) dressed.set(ip, how);
  }
  return { name, tool, dress: (ip) => dressed.get(text(ip)) || "", of: (ip) => (most.has(text(ip)) ? tool(most.get(text(ip))) : "") };
}
// Kinds that say nothing about who it is.
const OPEN = new Set([BROWSER, "Unknown", "No user agent", "Other self-named bot"]);

// ---- how far it got ----------------------------------------------------------

// The furthest last. The second is what MITRE ATT&CK calls it, where that fits.
export const STEPS = [
  ["Looked", "Active Scanning (T1595)"],
  ["Searched", "Wordlist Scanning (T1595.003)"],
  ["Found something", "Credentials in Files (T1552.001)"],
  ["Took the data", "Data from Information Repositories (T1213)"],
  ["Used what it found", "Valid Accounts (T1078)"],
  ["Tried to get in", "Exploit Public-Facing Application (T1190) or Brute Force (T1110)"],
];
export const TOOK_PAGES = 5;
// What holds a secret, a key, a dump or a repository, and where there is data to take.
export const SECRETS = ["env", "json", "git", "sql", "settings", "yml", "toml", "php", "key"];
export const DATA = ["company", "trail", "rest", "graphql"];
const inList = (list) => list.map((k) => `'${k}'`).join(", ");
export const LOGIN_SQL = `(blob2 = 'login' AND blob20 LIKE 'POST%') OR blob20 LIKE '%login refused%'`;
export const REACH_SQL =
  `count(DISTINCT blob1) AS paths, max(if(blob2 IN (${inList(SECRETS)}) AND double3 = 1, 1, 0)) AS found, max(if(double6 > 0, 1, 0)) AS used, ` +
  `max(if(blob2 = 'exploit' OR (double6 != 20 AND (${LOGIN_SQL})), 1, 0)) AS tried`;
export const TOOK_SQL = `count(DISTINCT blob1) AS pages`;
export const TOOK_WHERE = `blob2 IN (${inList(DATA)})`;

export const stepOf = ({ paths, found, pages, used, tried }) => STEPS[num(tried) ? 5 : num(used) ? 4 : num(pages) >= TOOK_PAGES ? 3 : num(found) ? 2 : num(paths) > 1 ? 1 : 0][0];

// Whether it sent a name and a password. Opening a login page is no more than
// following a link, which every search engine does.
export const isLogin = (s) => (text(s.kind) === "login" && text(s.sent).startsWith("POST")) || text(s.sent).includes("login refused");

// The same for one address, from what the Bot page has read, with what it goes by.
//   did { path, kind, stayed, longest }   steps { sent, lure, path, kind }
export function reachOf({ did, steps }) {
  const paths = new Set(did.map((r) => r.path));
  const read = did.filter((r) => SECRETS.includes(text(r.kind)) && num(r.stayed)).sort((a, b) => num(b.longest) - num(a.longest))[0];
  const pages = new Set(did.filter((r) => DATA.includes(text(r.kind))).map((r) => r.path));
  const used = steps.find((s) => num(s.lure));
  const logins = steps.filter((s) => num(s.lure) !== 20 && isLogin(s)).length;
  const attack = did.find((r) => r.kind === "exploit");
  const step = stepOf({ paths: paths.size, found: read ? 1 : 0, pages: pages.size, used: used ? 1 : 0, tried: logins || attack ? 1 : 0 });
  const named = attack && /break-in ([^,|]{1,40})/.exec(text((steps.find((s) => s.kind === "exploit") || {}).sent));
  const why = {
    Looked: { say: "asked for one address only" },
    Searched: { say: `went through a list of ${paths.size} addresses` },
    "Found something": read && { say: "read", path: read.path, ms: num(read.longest) },
    "Took the data": { say: `went through ${pages.size} different pages of the fake company` },
    "Used what it found": used && { say: num(used.lure) === 20 ? "signed in with a planted password" : "opened an address that was planted for it" },
    "Tried to get in": { say: attack ? `sent a break-in attempt${named ? ` (${named[1]})` : ""}` : `tried ${logins === 1 ? "a password" : `${logins} passwords`}` },
  }[step];
  const [, attck] = STEPS.find(([name]) => name === step);
  return { step, attck: step === "Tried to get in" ? (attack ? "Exploit Public-Facing Application (T1190)" : "Brute Force (T1110)") : attck, why, pages: pages.size };
}
