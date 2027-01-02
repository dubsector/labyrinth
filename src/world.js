// What differs between two sites that both run Labyrinth.
//
// The decoys are worked out from fixed tables, so without this file two sites
// would hand out the same people, the same dates and the same repository, and
// whoever compared them would know that they belong together. With a secret
// LABYRINTH_SEED every site has a world of its own, worked out from that secret
// and the site's name: other people, servers, dates, numbers and ids, and other
// words for the same things. Nothing is stored, and what one site shows says
// nothing about the seed or about any other site.
//
// Without a seed there is the one world below, PLAIN, on every site. Where there is at least
// a key, the times it names are the installation's own all the same (waits.js).
//
// All of it stays as harmless as decoys.js says it must be. A seed only ever
// picks between things that are written out here.
import { hmac } from "./hmac.js";

const DAY = 86400;

const PLAIN_ROLES = ["Administrator", "Operations", "Support", "Finance", "Development"];
// How long before the dump each account was opened, in seconds. Uneven on
// purpose: rows a fixed interval apart read as generated.
const PLAIN_USERS = [
  ["Admin", 338 * DAY + 48461],
  ["Alice", 291 * DAY + 25333],
  ["Bob", 207 * DAY + 71098],
  ["Carol", 122 * DAY + 9066],
  ["Dan", 41 * DAY + 36937],
];

// A few lines of the settings files, in blocks that may stand in any order.
const block = {
  db: (app, word) => ["DB_CONNECTION=mysql", "DB_HOST=127.0.0.1", "DB_PORT=3306", `DB_DATABASE=${app}`, `DB_USERNAME=${app}`, `DB_PASSWORD=${word}`],
  aws: (app, word, region) => ["AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE", "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", `AWS_DEFAULT_REGION=${region}`, "AWS_BUCKET=amzn-s3-demo-bucket"],
  mail: (app, word, region, home) => [`MAIL_HOST=${mailHost(home)}`, "MAIL_PORT=587", "MAIL_USERNAME=null", "MAIL_PASSWORD=null"],
  redis: () => ["REDIS_HOST=127.0.0.1", "REDIS_PASSWORD=null", "REDIS_PORT=6379"],
  keys: () => ["STRIPE_KEY=pk_live_EXAMPLE_not_a_real_key", "STRIPE_SECRET=sk_live_EXAMPLE_not_a_real_key", "JWT_SECRET=00000000000000000000000000000000"],
};
const BLOCKS = ["db", "aws", "mail", "redis", "keys"];
const settingsOf = (order, app, word, region, home = "") => order.map((name) => `\n${block[name](app, word, region, home).join("\n")}\n`).join("");
// A company that is all made up names its own domain. Any other site names one that is
// set aside for examples.
const mailHost = (home) => (home ? `mail.${home}` : "smtp.example.com");

const SERVER_USES = ["Main database", "Copy of the database, read only", "Website", "Website, spare", "Shared folders", "Nightly backups"];

const PLAIN_SUBJECTS = [
  "Nightly backup finished late on {s}", "Password for {s} no longer accepted", "Move the export job to {s}", "Disk on {s} nearly full",
  "Access to {s} for {p}", "Old account of {p} still active", "Vault entry for {s} is out of date", "Certificate on {s} renewed twice",
  "Report from {s} is missing a day", "Shared folder of {p} is empty", "Restore test on {s}", "Which key does {s} use",
  "Login code for {p} arrives too late", "Settings on {s} differ from the repository", "Invoice export stopped on {s}", "Handover of {s} to {p}",
];
const PLAIN_REMARKS = [
  "Looked at this with {p}. It is the same thing as in {t}.",
  "The new value was written down in {t}, not here.",
  "Changed on {s}. The old one stopped working the same evening.",
  "This was undone again, see {t} for the reason.",
  "{p} has the current list. The copy on {s} is from before the move.",
  "Could not repeat it on {s}. It did happen on the other one.",
  "The steps in {t} were right except for the server, which was {s}.",
  "Waiting for {p}, who is back on Monday.",
  "Attached the file to {t} because this one would not take it.",
  "The vault says something else than {t}. The vault was right last time.",
  "Tried it twice. The second time it worked and nobody knows why.",
  "Closed by mistake, opened again.",
  "Part of this went to {t}, the rest stays here.",
  "The entry was moved when {s} was rebuilt. {p} did the move.",
];

// The last releases of an old PHP, for a server nobody looks after any more.
const PHPS = ["7.4.28", "7.4.29", "7.4.30", "7.4.32", "7.4.33"];

export const PLAIN = {
  salt: 0,
  php: "7.4.33",
  name: "Example",
  app: "app",
  word: "changeme",
  mysql: "8.0.40",
  rows: 48211,
  invoice: 8801,
  invoiceWord: "INV",
  // The first order, and what the company sells (api.js).
  order: 20418,
  orderWord: "SO",
  products: [],
  audit: 91204,
  version: "2.3.1",
  users: PLAIN_USERS,
  staff: [...PLAIN_USERS.map(([name], i) => [name, PLAIN_ROLES[i]]), ["Erin", "Operations"], ["Frank", "Sales"], ["Grace", "Development"], ["Heidi", "Support"], ["Ivan", "Finance"], ["Judy", "Personnel"], ["Mallory", "Purchasing"]],
  servers: [...["app-db-1", "app-db-2", "app-web-1", "app-web-2", "app-files-1", "app-backup-1"].map((name, i) => [name, SERVER_USES[i]]), ["app-build-1", "Builds of git.example.com/app"]],
  subjects: PLAIN_SUBJECTS,
  remarks: PLAIN_REMARKS,
  settings: settingsOf(BLOCKS, "app", "changeme", "us-east-1"),
  tip: "f10f86becfea16b548b23f4aee53a8c70c6d8c9f",
  orig: "c9069f3587c13ba874ece6c1c42b220e81403de0",
  cloned: 1796290887, // 2026-12-03 09:41:27 UTC
  // The first ticket, and how long it is from one to the next.
  opened: 1728000000,
  every: 9500,
  // By how many days the dates in a lure are set back (lures.js).
  back: 0,
  say: (text) => text,
  lengths: new Map(),
};

// ---- what a seed picks from -----------------------------------------------------

const list = (text) => text.split(" ");
export const NAMES = list(
  "Alice Amir Anita Arjun Astrid Beatriz Benoit Bernard Bianca Bruno Camille Carlos Carmen Cedric Celia Chandra Claire Connor Daniela Darius Deborah Dennis Diana Dmitri Edith Elena Elias Emeka Esther Fabian Farah Felix Fiona Gareth Gemma Gerard Gloria Goran Gustav Hamid Hanna Harold Helen Hugo Ibrahim Ines Ingrid Isabel Jerome Joanna Jonas Joyce Julia Kamal Karen Keith Kenji Kerstin Lars Laura Leila Leon Linda Lorenzo Lucia Magnus Marcel Maria Marta Martin Megan Miguel Milan Monica Nadia Naomi Neil Nina Norbert Olga Oliver Omar Oscar Pamela Patrick Paula Pedro Petra Philip Priya Rachel Ramon Rebecca Renate Ricardo Robert Rosa Ruben Ruth Samir Sandra Sergio Sheila Silvia Simon Sofia Stefan Susan Tariq Teresa Theo Tobias Tomas Ursula Valerie Vera Victor Vincent Walter Wanda Yusuf Yvonne Zoe",
);
const ROLES = ["Operations", "Support", "Finance", "Development", "Sales", "Purchasing", "Personnel", "Planning", "Quality", "Logistics", "Training", "Design"];
const APPS = list("portal core backend platform main service webapp crm shop desk orders office hub central intra prod");
const WORDS = list("changeme change-me password example placeholder dummy-value secret123 sample-value");
const REGIONS = list("us-east-1 us-east-2 us-west-2 eu-west-1 eu-central-1 ca-central-1");
const MYSQL = list("8.0.36 8.0.37 8.0.39 8.0.40 8.0.41 8.0.42");
// How servers are named: the app, what the server does, which one of its kind.
const SCHEMES = [(a, k, n) => `${a}-${k}-${n}`, (a, k, n) => `${k}0${n}`, (a, k, n) => `srv-${k}-0${n}`, (a, k, n) => `${a}-${k}${n}`, (a, k, n) => `${k}-${n}`, (a, k, n) => `${a}${k}0${n}`];
const KINDS = [["db", "sql", "data"], ["web", "www", "front"], ["files", "nas", "share"], ["backup", "bak", "store"], ["build", "ci", "jobs"]];

const MORE_SUBJECTS = [
  "{s} restarts every Tuesday", "New laptop for {p}", "Mail from {s} ends up in spam", "Two copies of the same report from {s}", "{p} cannot see the shared calendar",
  "Clock on {s} is four minutes off", "Export from {s} has empty columns", "Retire {s} after the move", "Who looks after {s} now", "Old address of {p} still on the list",
  "Backup of {s} was skipped", "Rights of {p} after the change of team", "Printer queue on {s} is stuck", "{s} answers slowly in the morning", "Log files on {s} are not cleared",
  "Second screen for {p}", "Test data left on {s}", "Name of {s} is wrong in the list", "Import on {s} stops half way", "Phone number of {p} has changed",
];
const MORE_REMARKS = [
  "Asked {p}, who remembers doing this in {t}.", "Restarted {s} and it was gone. The cause is still unknown.", "The list in {t} is newer than the one here.", "Same again this morning, this time on {s}.",
  "{p} says it was like this before the move.", "Written up in {t} so that it is in one place.", "Put back to how it was. {p} knows about it.", "The copy on {s} is a day behind, which explains the difference.",
  "Not urgent according to {p}.", "It was the other server after all, not {s}.", "Counted again and got the number from {t}.", "Moved to next week, {p} is away.",
  "The first half is done. The second half needs what is in {t}.", "This has nothing to do with {s}, see {t}.", "Found an old note about this, copied it to {t}.", "{p} wants to keep it open for now.",
  "Checked on {s} and on the spare one. Both are fine.", "Nobody answered, closing it. {t} stays open.",
];

// Other words for the same thing. Each site settles on one from each row, so
// that a sentence copied from one site is not found word for word on the next.
// Letters, digits and spaces only, nothing that asks anything of a reader, and
// never a word that is part of an address (test/site-world.test.mjs).
export const PHRASES = [
  ["Written by the deploy job", "Generated by the deploy job", "Made by the release job", "Put here by the deploy job"],
  ["Settings for the app", "Settings of the application", "Main settings", "Application settings"],
  ["Settings for the site", "Site settings", "Settings of the website", "Main settings"],
  ["working copies of the site settings", "working copies of the settings", "older copies of the site settings", "spare copies of the settings files"],
  ["live values", "real values", "current values", "production values"],
  ["placeholders", "dummy values", "sample values", "stand-in values"],
  ["scrubbed", "cleaned", "blanked", "emptied"],
  ["logged as change", "recorded as change", "filed under change", "noted as change"],
  ["moved off the web server", "taken off the web server", "moved to another server", "removed from the web server"],
  ["offline storage", "cold storage", "the archive volume", "the tape store"],
  ["credential rotation", "password change", "change of passwords", "key rotation"],
  ["Rotated", "Replaced", "Changed", "Renewed"],
  ["rotated", "replaced", "changed", "renewed"],
  ["cleanup", "tidy-up", "clear-out", "spring clean"],
  ["outgoing maintainer", "previous maintainer", "former administrator", "last administrator"],
  ["incoming maintainer", "new maintainer", "new administrator", "next administrator"],
  ["at the end of that week", "on the Friday of that week", "a few days later", "at the end of that month"],
  ["in person", "by phone", "in a meeting", "on paper"],
  ["the same day", "that same day", "on that day", "the same afternoon"],
  ["kept only for reference", "kept as examples", "left in place for reference", "kept for the layout"],
  ["Last updated", "Last changed", "Updated", "Last edited"],
  ["This copy holds", "This file holds", "The copy here holds", "This version holds"],
  ["were kept for 14 days", "were kept for 10 days", "were kept for 21 days", "were kept for 30 days"],
  ["Old exports", "Earlier exports", "Past exports", "Former exports"],
  ["were cleared out on", "were removed on", "were deleted on", "were taken away on"],
  ["What is still needed", "What is still wanted", "What still matters", "What had to stay"],
  ["was copied to the", "went to the", "was moved to the", "is now in the"],
  ["The dump from the last restore test", "The dump of the latest restore test", "The database dump from the restore test", "The dump made for the restore test"],
  ["Database dumps moved as well", "The database dumps moved too", "The dumps moved along with them", "Dumps of the database moved as well"],
  ["Access was tightened", "Access was limited", "Access was closed", "Permissions were changed"],
  ["was found in", "turned up in", "was seen in", "was noticed in"],
  ["Looked at this with", "Went through this with", "Checked this with", "Discussed this with"],
  ["Could not repeat it", "Could not reproduce it", "Did not see it happen", "Never saw it"],
  ["Waiting for", "On hold for", "Left for", "Waits for"],
  ["Closed by mistake", "Closed too early", "Closed in error", "Closed too soon"],
  ["nobody knows why", "the reason is unclear", "no one can say why", "it is not clear why"],
  ["was undone again", "was taken back", "was reversed", "was put back"],
  ["Attached the file", "Added the file", "Put the file", "Linked the file"],
  ["nightly dump", "nightly backup", "daily dump", "daily backup"],
  ["retention job", "expiry job", "archive job", "weekly job"],
  ["shift lead", "team lead", "manager on duty", "head of support"],
  ["accounting service", "accounting package", "ledger service", "bookkeeping service"],
];

// ---- making one -------------------------------------------------------------------

// A generator of numbers for one site: the same ones each time, in order.
export function numbers(start) {
  let state = start >>> 0 || 1;
  const next = (below) => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state % below;
  };
  const one = (from) => from[next(from.length)];
  const some = (from, count) => {
    const left = from.slice();
    const out = [];
    while (out.length < count && left.length) out.push(left.splice(next(left.length), 1)[0]);
    return out;
  };
  return { next, one, some, between: (low, high) => low + next(high - low + 1) };
}

const text = new TextEncoder();
const hexOf = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const wordAt = (bytes, at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

function wordsOf(n) {
  const chosen = new Map(PHRASES.map((row) => [row[0], n.one(row)]));
  const all = new RegExp(`\\b(?:${PHRASES.map((row) => row[0]).sort((a, b) => b.length - a.length).join("|")})\\b`, "g");
  return (words) => words.replace(all, (found) => chosen.get(found));
}

// The numbers of the first order and the first invoice. A story may give them,
// where the company's own pages mention some.
function numbering(invoice, n, story) {
  const [, orderWord, order] = (story && story.numbers && NUMBERED.exec(story.numbers.order)) || [null, "SO", String(n.between(11000, 88000))];
  const [, invoiceWord, first] = (story && story.numbers && NUMBERED.exec(story.numbers.invoice)) || [null, "INV", String(invoice)];
  return { order: Number(order), orderWord, invoice: Number(first), invoiceWord, products: (story && story.products) || [] };
}
const NUMBERED = /^([A-Z]{2,5})-([1-9]\d{3,5})$/;

// Where the story has releases, the newest of them is the version that runs, and the
// copy on the web server is from a day or two after it. The numbers are drawn either
// way, so that nothing else changes with them.
function versionOf(n, story) {
  const drawn = `${n.between(1, 4)}.${n.between(0, 9)}.${n.between(0, 9)}`;
  return story && story.releases ? story.releases.at(-1).version : drawn;
}
function cloned(n, story) {
  const back = n.next(150 * DAY);
  return story && story.releases ? story.releases.at(-1).at + DAY + (back % DAY) : PLAIN.cloned - back;
}

// What everything else in a world is mixed with. The pages of a company ask for it alone
// (daedalus.js), as it costs far less than a world.
const saltOf = (secret, host) => wordAt(hmac(secret, text.encode(`decoys|${host}`)), 0) || 1;
// www. is the same site under its other name.
const siteName = (hostname) => String(hostname || "").toLowerCase().replace(/^www\./, "");
// It for a host of an installation, or 0 where there is no secret at all.
export const turnFor = (secret, hostname) => (secret ? saltOf(secret, siteName(hostname)) : 0);

function make(seed, host, story) {
  // One key for the numbers and one for the made-up people, so that neither
  // tells anything about the other.
  const from = (label) => hmac(seed, text.encode(`${label}|${host}`));
  const salts = from("decoys");
  const n = numbers(wordAt(salts, 4));
  const s = numbers(wordAt(from("story"), 0));

  const app = (story && story.app) || s.one(APPS);
  const people = story ? story.people : s.some(NAMES, s.between(9, 16)).map((name) => [name, s.one(ROLES)]);
  const staff = story ? people : [["Admin", "Administrator"], ...people];
  // The first few have an account in the database, the oldest first.
  const count = Math.min(staff.length, s.between(4, 7));
  const ages = Array.from({ length: count }, () => s.between(30 * DAY, 420 * DAY)).sort((a, b) => b - a);
  const users = staff.slice(0, count).map(([name], i) => [name, ages[i]]);

  let servers = story && story.servers;
  if (!servers) {
    const scheme = s.one(SCHEMES);
    const [db, web, files, backup, build] = KINDS.map((names) => s.one(names));
    servers = [[db, 1], [db, 2], [web, 1], [web, 2], [files, 1], [backup, 1]].map(([kind, no], i) => [scheme(app, kind, no), SERVER_USES[i]]);
    servers.push([scheme(app, build, 1), `Builds of git.example.com/${app}`]);
  }

  const word = n.one(WORDS);
  return {
    salt: wordAt(salts, 0) || 1,
    php: PHPS[wordAt(from("php"), 0) % PHPS.length],
    name: story ? story.name : "Example",
    app,
    word,
    mysql: n.one(MYSQL),
    rows: n.between(11000, 96000),
    ...numbering(n.between(1200, 9400), numbers(wordAt(from("orders"), 0)), story),
    audit: n.between(20000, 98000),
    version: versionOf(n, story),
    users,
    staff,
    servers,
    subjects: s.some([...PLAIN_SUBJECTS, ...MORE_SUBJECTS], 16),
    remarks: s.some([...PLAIN_REMARKS, ...MORE_REMARKS], 14),
    settings: settingsOf(n.some(BLOCKS, BLOCKS.length), app, word, n.one(REGIONS), story ? host : ""),
    tip: hexOf(from("tip").subarray(0, 20)),
    orig: hexOf(from("orig").subarray(0, 20)),
    cloned: cloned(n, story),
    opened: PLAIN.opened - n.next(300 * DAY),
    every: n.between(6500, 16000),
    back: n.between(0, 6),
    say: wordsOf(n),
    lengths: new Map(),
  };
}

// ---- which one a request gets ---------------------------------------------------------

export const usableSeed = (seed) => typeof seed === "string" && seed.length >= 32;

// The host names a made-up company may show itself on (LABYRINTH_COMPANY_HOSTS,
// with commas between them): whole names in small letters and nothing else. One
// that is anything else is left out, and an owner finds a line in the log.
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
let lastList = { said: undefined, hosts: new Set() };
export function companyHosts(said) {
  if (lastList.said === said) return lastList.hosts;
  const hosts = new Set();
  for (const entry of String(said || "").split(",").map((one) => one.trim())) {
    if (HOST.test(entry) && !/(^|\.)(workers\.dev|pages\.dev|localhost)$/.test(entry)) hosts.add(entry);
    else if (said) console.log("labyrinth", "LABYRINTH_COMPANY_HOSTS: left out an entry that is not a plain host name");
  }
  lastList = { said, hosts };
  return hosts;
}

// Whether a host is one of them, or a name under one (parts.js).
export const isCompanyHost = (said, hostname) => {
  const host = String(hostname || "").toLowerCase();
  for (const one of companyHosts(said)) if (host === one || host.endsWith(`.${one}`)) return true;
  return false;
};

// A story the owner wrote for their company, or null when anything in it is not
// plainly a name: it ends up in pages, so it is held to letters and digits.
//   { name, app?, people: [{ name, role }], servers: [{ name, use }],
//     products?: [name], numbers?: { order: "SO-20418", invoice: "INV-8801" },
//     releases?: [{ version: "4.2.0", at }], the oldest first and `at` in seconds,
//     incidents?: [{ at, what }], off?: [one of SWITCHED], on?: [one of ASKED], frame?: a page of the site with
//     FRAME_MARK where its text goes, logo?: a drawing (logoOf),
//     marked?: whether the plugins of the old blog are of versions known to have holes,
//     clues?: { code: [ways of saying it] }, checked where they are needed (clues.js) }
export const SWITCHED = ["website", "portal", "api", "signin", "files", "code", "registry", "settings", "folders", "line", "map", "ask", "mail", "docs", "staging", "backup", "ci", "status", "old", "shell", "cloud", "vite", "circle", "renew", "import", "assist", "onward", "blog", "breakin", "clues"];
// Those that are off until the owner asks for them, by name in `on`.
export const ASKED = ["shell", "vite", "onward", "blog", "breakin", "clues"];
export const isOffIn = ({ off, on }, id) => (Array.isArray(off) && off.includes(id)) || (ASKED.includes(id) && !(Array.isArray(on) && on.includes(id)));
export const FRAME_MARK = "<!-- page -->";
const frameOf = (html) => (typeof html === "string" && html.length < 40000 && html.startsWith("<!DOCTYPE html>") && html.split(FRAME_MARK).length === 2 && !/<script|<iframe/i.test(html) ? html : "");
// A picture of the owner's own for the sign-in page of the old blog (blog.js): a small drawing
// that is nothing but shapes. No other is taken, as it is handed out as it is.
export const logoOf = (svg) => (typeof svg === "string" && svg.length <= 6000 && /^<svg [^<>]{1,400}>(?:<(?:\/?g|path|circle|rect)(?: [^<>]{0,5000})?>|<\/(?:path|circle|rect)>){1,40}<\/svg>$/.test(svg) && !/\bon\w+\s*=|href|script|url|style|image|xml:|[&\\@]/i.test(svg) && !/:\/\//.test(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")) ? svg : "");
const checked = new WeakMap();
export function readStory(story) {
  if (!story || typeof story !== "object") return null;
  if (!checked.has(story)) {
    const plain = (value, shape) => typeof value === "string" && shape.test(value);
    const rows = (items, least, most) => Array.isArray(items) && items.length >= least && items.length <= most;
    const good =
      plain(story.name, /^[A-Za-z0-9][A-Za-z0-9 .-]{0,59}$/) &&
      (story.app === undefined || plain(story.app, /^[a-z]{2,12}$/)) &&
      rows(story.people, 4, 60) &&
      story.people.every((p) => p && plain(p.name, /^[A-Z][a-z]{1,19}$/) && plain(p.role, /^[A-Za-z][A-Za-z ]{0,29}$/)) &&
      rows(story.servers, 1, 40) &&
      story.servers.every((s) => s && plain(s.name, /^[a-z][a-z0-9-]{0,30}$/) && plain(s.use, /^[A-Za-z0-9][A-Za-z0-9 ,.-]{0,59}$/)) &&
      (story.products === undefined || (rows(story.products, 1, 80) && story.products.every((p) => plain(p, /^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/)))) &&
      (story.releases === undefined || (rows(story.releases, 5, 20) && story.releases.every((r, i, all) => r && plain(r.version, /^\d{1,2}\.\d{1,2}\.\d{1,2}$/) && Number.isInteger(r.at) && r.at > (i ? all[i - 1].at : 1e9) && r.at < 1e10))) &&
      (story.incidents === undefined || (rows(story.incidents, 1, 8) && story.incidents.every((o) => o && Number.isInteger(o.at) && o.at > 1e9 && o.at < 1e10 && plain(o.what, /^[A-Z][A-Za-z0-9 ,.'-]{5,160}$/)))) &&
      (story.numbers === undefined || (Boolean(story.numbers) && plain(story.numbers.order, NUMBERED) && plain(story.numbers.invoice, NUMBERED)));
    if (!good) console.log("labyrinth", "the story of the company cannot be used, so there is no company");
    checked.set(story, good ? { name: story.name, app: story.app, people: story.people.map((p) => [p.name, p.role]), servers: story.servers.map((s) => [s.name, s.use]), products: story.products && [...story.products], numbers: story.numbers && { ...story.numbers }, releases: story.releases && story.releases.map(({ version, at }) => ({ version, at })), incidents: story.incidents && story.incidents.map(({ at, what }) => ({ at, what })), off: SWITCHED.filter((id) => isOffIn(story, id)), frame: frameOf(story.frame), logo: logoOf(story.logo), marked: story.marked === true, clues: story.clues && typeof story.clues === "object" ? story.clues : null } : null);
  }
  return checked.get(story);
}

// Whether one of the parts that can be switched off is there.
export const has = (part) => Boolean(world.story) && !(world.story.off || []).includes(part);

// The world of a host. A company shows itself only where all of this holds: a
// seed, a story that can be used, the host on the list, and Minotaur mode on.
// On any other host the same settings give a world with no company in it.
const MOST_KEPT = 50;
let kept = new Map();
let keptFor;
//   key: another secret of the installation, for one that has no seed
export function worldOf(seed, hostname, { story = null, hosts = "", wild = false, key: other = "" } = {}) {
  const seeded = usableSeed(seed);
  if (!seeded && !other) return PLAIN;
  const asked = String(hostname || "").toLowerCase();
  const told = seeded && story && wild === true && companyHosts(hosts).has(asked) ? readStory(story) : null;
  const host = siteName(asked);
  const secret = seeded ? seed : `key ${other}`;
  if (keptFor !== secret) {
    kept = new Map();
    keptFor = secret;
  }
  const key = `${host}|${told ? "company" : ""}`;
  let world = kept.get(key);
  if (!world || (told && world.story !== told)) {
    world = seeded ? { ...make(seed, host, told), story: told, home: told ? host : "" } : { ...PLAIN, turn: turnFor(other, host) };
    if (kept.size >= MOST_KEPT) kept.clear();
    kept.set(key, world);
  }
  return world;
}

// The one in force. Set before every answer (turnWorld() in decoys.js); making
// an answer never waits for anything, so no two sites get mixed up.
export let world = PLAIN;
export function enter(next) {
  world = next || PLAIN;
}

// The address of somebody who works there. A company that is all made up has them on its
// own domain, where nobody but its owner has a mailbox. On any other site, which may have
// real ones, they are on a domain that is set aside for examples.
export const mailOf = (name) => `${name.toLowerCase()}@${world.home || "example.com"}`;
export const mailServer = () => mailHost(world.home);
// The same for an address of the site: `path` on its own domain, or `example` where it is not made up.
export const siteOf = (example, path = "") => (world.home ? `https://${world.home}${path}` : `https://${example}`);

// The server that does something, by what the list says it is for. A story has its servers in
// an order of its own, so the place in the list says nothing.
// Each use has the words for it, the surest first.
const USES = {
  database: [/main database/i, /^(?!.*(?:copy|spare|replica|read only)).*database/i, /database/i],
  copy: [/copy of the database|read only|database.*(?:copy|replica)/i, /database/i],
  website: [/\bweb ?(?:site|server)?\b/i, /applic/i, /^(?!.*database).*\border/i],
  backup: [/backup/i, /\bnight/i],
  builds: [/\bbuilds?\b/i],
};
export function serverFor(use) {
  for (const shape of USES[use]) {
    const found = world.servers.find(([, about]) => shape.test(about));
    if (found) return found[0];
  }
  return world.servers[0][0];
}
