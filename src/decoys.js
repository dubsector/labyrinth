// The decoys: what Labyrinth sends back for a path it has decided is bait.
// trap.js decides whether to answer and how slowly; this file decides what the
// answer says. Everything is built from the fixed tables below, with no
// platform APIs at all, so it runs wherever trap.js does.
//
// Four things hold for every decoy, and test/decoys.test.mjs checks them over
// every body this file can make:
//
//   It matches its name. A .sql is a dump, a .json parses, a .php starts the
//   way PHP does, a file under .git is what git keeps there. One body under
//   ten names is the first thing a scanner notices, or whatever reads its
//   results.
//
//   It is inert. The only hosts are example.com and its kin, or the names of a
//   company that is all made up (world.js), the only
//   addresses 127.0.0.1 and the ranges set aside for documentation, the only
//   keys the two example values Amazon documents and placeholders that say
//   what they are. There is no private key, no password hash, no token in a
//   provider's format, nothing to run, no form, and no name a stranger could
//   register and so make real: no package, image, organisation or repository.
//   Whoever harvests a decoy tries what is in it against real services, so
//   everything in it has to lead nowhere.
//
//   The one thing here that looks worth breaking open is the locked zip, and
//   there is nothing in it: what looks encrypted is numbers worked out from the
//   path, so no password fits and none can be learned from it.
//
//   It repeats nothing it was sent. A body is made of the tables below and of
//   numbers worked out from the path. The one exception is a folder listing,
//   which has to show its own path, and escapes it.
//
//   It says the same thing twice. A path always gets the same body, and two
//   paths get different ones wherever real files would differ: each carries a
//   time of its own, worked out from its path.
//
// A decoy can also carry lures: a few lines that say where more decoys are.
// What they say is lures.js's business. The generators here only take the
// text they are handed and put it first, where it is read before anything
// else and sent before the slow part begins. Handed nothing, they make what
// they always made.

import { BIG_NAME, BIG_SIZE } from "./download.js";
import { PLAIN, enter, has, mailOf, mailServer, siteOf, world } from "./world.js";

const TEXT = "text/plain; charset=utf-8";
export const HTML = "text/html; charset=utf-8";
const BINARY = "application/octet-stream";

// FNV-1a over the text from a given starting value, scrambled at the end so
// that paths differing in one character land far apart.
function hash(text, seed) {
  let h = seed ^ world.salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// When a decoy file was last written, in unix seconds: some moment in the 400
// days before its base date, picked by its path. A folder listing shows this
// time next to the file, and the file says it again inside where a real one
// would, so the two agree.
//
// The world these files belong to moves by the week. Every Monday an eighth
// of all paths, each path in its own turn, has its base date moved on by eight
// weeks and so looks written again; the others stay as they were. Within a
// week the same path always gives the same body, and nothing is stored: it all
// follows from which week it is.
//
// A dump named for a day (db-20261218.sql) is the exception: it was written
// that night, a little after two. Only the eight digits are read from the
// name, and only when they are a date in this century.
const DAY = 86400;
const WEEK = 7 * DAY;
const TURN = 8;
// Monday 2026-11-30, 00:00 UTC: before this the world stands still.
const BEGAN = 1795996800;
let week = 0;
let wild = false;
// Tells the files what week it is (`now` in milliseconds), and whether the site
// has Minotaur mode on, and which site it is (`site`, from worldOf() in
// world.js). Asked before every answer; making one never waits for anything, so
// no two get mixed up.
export function turnWorld(now, isWild = false, site = PLAIN) {
  enter(site);
  wild = isWild === true;
  week = Math.max(0, Math.floor((Number(now) / 1000 - BEGAN) / WEEK)) || 0;
}
const thisWeek = () => BEGAN + week * WEEK;
function baseFor(spread) {
  const turn = spread % TURN;
  return BEGAN + (Math.floor((week + turn) / TURN) * TURN - turn) * WEEK;
}
const SPAN = 400 * DAY;
const DATED = /(?:^|\/)db-(20\d\d)(\d\d)(\d\d)(?:-[0-9a-f]{20})?\.sql$/;
export function writtenAt(lower) {
  const spread = hash(lower, 0x811c9dc5);
  const dated = DATED.exec(lower);
  if (dated) {
    const start = startOfDay(Number(dated[1]), Number(dated[2]), Number(dated[3]));
    if (start !== null) return start + 7200 + (spread % 5400);
  }
  return baseFor(spread >>> 9) - 1 - (spread % SPAN);
}
// A five-digit number for the notes to refer to, also from the path.
const changeOf = (lower) => 10000 + (hash(lower, 0x1b873593) % 90000);

// Dates are worked out by hand. A dump or a listing has half a dozen of them,
// and going through Date for each costs more than the rest of the body put
// together.
const two = (n) => (n < 10 ? `0${n}` : `${n}`);
// The year, month and day of a moment in unix seconds: the usual arithmetic
// for the Gregorian calendar, counting from a 1 March so that the leap day
// falls at the end of its year.
function dateOf(seconds) {
  const z = Math.floor(seconds / DAY) + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (month <= 2 ? 1 : 0), month, doy - Math.floor((153 * mp + 2) / 5) + 1];
}
// The other way round: the unix second a day begins at, or null when the
// month or the day is not one.
function startOfDay(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  return (era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468) * DAY;
}
// 2026-11-18, and 03:12:44.
export function dayOf(seconds) {
  const [year, month, day] = dateOf(seconds);
  return `${year}-${two(month)}-${two(day)}`;
}
export function clockOf(seconds) {
  const s = seconds - Math.floor(seconds / DAY) * DAY;
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// ---- files, one generator for each kind -----------------------------------

// A dotenv of plausible-looking but inert values. The AWS pair is Amazon's own
// documented example key, recognised everywhere as a non-working placeholder;
// the rest are all-zero or example.com throwaways. The bucket carries the
// prefix AWS reserves for examples, so nobody can register it: a name like
// "example-bucket" is one anyone could create and then watch who comes.
// What follows the first lines is in world.js: its order is the site's own.

// .env.staging is not .env.production: the name says which environment the
// file is for, and the first lines follow it. Only names from this short list
// change anything, so nothing a scanner made up ends up in the body.
function environment(hint) {
  if (/^(dev|develop|development|local|docker)$/.test(hint)) return ["local", "true", world.home ? "http://127.0.0.1:8080" : "https://dev.example.com"];
  if (/^(stag|stage|staging|uat|qa|preview)$/.test(hint)) return ["staging", "false", `https://staging.${world.home || "example.com"}`];
  if (/^(test|testing|ci)$/.test(hint)) return ["testing", "true", world.home ? `https://staging.${world.home}` : "https://test.example.com"];
  return ["production", "false", siteOf("example.com")];
}

const written = (when) => world.say(`Written by the deploy job on ${dayOf(when)} at ${clockOf(when)} UTC.`);

// The same without what is only there to look like a key, for the one file that is said to
// hold the live values: `key` is the password planted in it (lures.js).
const liveSettings = (key) =>
  world.settings
    .match(/\n(?:.+\n)+/g)
    .filter((lines) => !lines.includes("EXAMPLE"))
    .join("")
    .replace(/^DB_PASSWORD=.*$/m, `DB_PASSWORD=${key}`);

function dotenv(core, when, top = "", key = "") {
  const hint = core.startsWith(".env.") ? core.slice(5) : core.endsWith(".env") ? core.slice(0, -4) : "";
  const [name, debug, url] = environment(hint);
  return (
    top +
    `# ${written(when)}\nAPP_ENV=${name}\nAPP_DEBUG=${debug}\n` +
    `${key ? "" : "APP_KEY=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n"}APP_URL=${url}\n` +
    (key ? liveSettings(key) : world.settings)
  );
}

const ZEROS = "0".repeat(40);
const json = (when, top = "", key = "") =>
  `{\n${top}  "username": "${world.app}",\n  "password": "${key || world.word}",\n  "token": "${key || ZEROS}",\n  "updated_at": "${dayOf(when)}T${clockOf(when)}Z"\n}\n`;

// A short dump in the shape mysqldump writes. It creates a table and fills it
// and does nothing else: there is no DROP in it, so loading it into a database
// that already has a users table harms nothing. The passwords are the plain
// word, not anything shaped like a hash.
const sqlHead = () => [
  `-- MySQL dump 10.13  Distrib ${world.mysql}, for Linux (x86_64)`,
  "--",
  `-- Host: 127.0.0.1    Database: ${world.app}`,
  "-- ------------------------------------------------------",
  `-- Server version\t${world.mysql}`,
  "",
  "--",
  "-- Table structure for table `users`",
  "--",
  "",
  "CREATE TABLE `users` (",
  "  `id` int unsigned NOT NULL AUTO_INCREMENT,",
  "  `name` varchar(100) NOT NULL,",
  "  `email` varchar(190) NOT NULL,",
  "  `password` varchar(190) NOT NULL,",
  "  `created_at` datetime NOT NULL,",
  "  PRIMARY KEY (`id`),",
  "  UNIQUE KEY `users_email_unique` (`email`)",
  `) ENGINE=InnoDB AUTO_INCREMENT=${everyAccount().length + 1} DEFAULT CHARSET=utf8mb4;`,
  "",
  "--",
  "-- Dumping data for table `users`",
  "--",
  "",
  "",
].join("\n");
// When an account was opened, the same wherever it is told and before any dump was made.
// In a company that is all made up that is before its first ticket.
export const openedAt = (before) => (world.story ? world.opened - 30 * DAY : BEGAN - 450 * DAY) - before;
// Everybody with an account, as world.users has them, and in such a company the rest of its
// people after them.
export const everyAccount = () => {
  const rest = world.story ? world.staff.slice(world.users.length) : [];
  return [...world.users, ...rest.map(([name], i) => [name, -Math.floor((28 * DAY * (i + 1)) / (rest.length + 1))])];
};
// Who is in the table is in world.js.
function sql(when) {
  let rows = "";
  const all = everyAccount();
  for (let i = 0; i < all.length; i++) {
    const [name, before] = all[i];
    const opened = openedAt(before);
    rows += `INSERT INTO \`users\` VALUES (${i + 1},'${name}','${mailOf(name)}','${world.word}','${dayOf(opened)} ${clockOf(opened)}');\n`;
  }
  // mysqldump writes the hour without a leading zero, padded with a space.
  const clock = clockOf(when);
  return `${sqlHead()}${rows}\n-- Dump completed on ${dayOf(when)} ${clock.startsWith("0") ? ` ${clock.slice(1)}` : clock}\n`;
}

// A plain settings file. It names no image, package or repository on purpose:
// those are the names a stranger can register.
const yaml = (when) =>
  [
    `# ${world.say("Settings for the app")}. ${written(when)}`,
    "database:",
    "  host: 127.0.0.1",
    "  port: 3306",
    `  name: ${world.app}`,
    `  username: ${world.app}`,
    `  password: ${world.word}`,
    "cache:",
    "  host: 127.0.0.1",
    "  port: 6379",
    "  password: null",
    "mail:",
    `  host: ${mailServer()}`,
    "  port: 587",
    "  username: null",
    "  password: null",
    "debug: false",
    "",
  ].join("\n");

// The same as JSON, for a name that asks for settings and not for a login. .NET and
// the upload settings of an editor have a form of their own.
const SETTINGS = /^\.?(?:[a-z]+[-_.]?)?(?:config|configuration|settings|env|environment)(?:[-_.][a-z0-9]+)*\.json$/;
const isSettingsFile = (lower, core) => core === "sftp.json" || (SETTINGS.test(core) && !/secret|cred|passw|token|auth|user/.test(core) && !/(^|\/)\.docker\//.test(lower));
function settingsJson(core, when, top) {
  const { app, word } = world;
  const mail = { host: mailServer(), port: 587, username: null, password: null };
  let body;
  if (core === "sftp.json") {
    body = { name: app, host: world.home || "files.example.com", protocol: "sftp", port: 22, username: app, password: word, remotePath: `/var/www/${app}`, uploadOnSave: false, ignore: [".vscode", ".git", ".DS_Store"] };
  } else if (core.startsWith("appsettings")) {
    body = {
      ConnectionStrings: { Default: `Server=127.0.0.1;Port=3306;Database=${app};Uid=${app};Pwd=${word}` },
      Logging: { LogLevel: { Default: "Information", System: "Warning" } },
      Mail: { Host: mail.host, Port: mail.port, User: null, Password: null },
      AllowedHosts: "*",
    };
  } else {
    body = {
      name: app,
      env: "production",
      debug: false,
      url: siteOf("app.example.com"),
      database: { driver: "mysql", host: "127.0.0.1", port: 3306, name: app, username: app, password: word },
      cache: { host: "127.0.0.1", port: 6379, password: null },
      mail: { ...mail, from: mailOf("noreply") },
      session: { lifetime: 120, secure: true },
      updated_at: `${dayOf(when)}T${clockOf(when)}Z`,
    };
  }
  return `{\n${top}${JSON.stringify(body, null, 2).slice(2)}\n`;
}

// PHP as a server shows it when it hands the source over instead of running
// it. Only settings: nothing in it loads or calls anything.
const php = (when) =>
  [
    "<?php",
    `// ${world.say("Settings for the app")}. ${written(when)}`,
    "define('DB_HOST', '127.0.0.1');",
    "define('DB_PORT', 3306);",
    `define('DB_NAME', '${world.app}');`,
    `define('DB_USER', '${world.app}');`,
    `define('DB_PASSWORD', '${world.word}');`,
    `define('MAIL_HOST', '${mailServer()}');`,
    "define('APP_ENV', 'production');",
    "define('APP_DEBUG', false);",
    "",
  ].join("\n");

// The kind that is in sections, for whatever ends in .ini or .conf.
const ini = (when) =>
  [
    `; ${world.say("Settings for the app")}. ${written(when)}`,
    "[app]",
    `name = ${world.app}`,
    "debug = no",
    `url = ${siteOf("example.com")}`,
    "",
    "[database]",
    "host = 127.0.0.1",
    "port = 3306",
    `name = ${world.app}`,
    `user = ${world.app}`,
    `password = ${world.word}`,
    "",
    "[mail]",
    `host = ${mailServer()}`,
    "port = 587",
    "",
  ].join("\n");

// What a tool that sets up servers writes down about them: their names and what each is for.
const tfstate = (lower, when) =>
  `${JSON.stringify(
    {
      version: 4,
      terraform_version: "1.9.8",
      serial: 20 + (changeOf(lower) % 300),
      lineage: [8, 4, 4, 4, 12].map((size, i) => hex16(`${lower} ${i}`).slice(0, size).padEnd(size, "0")).join("-"),
      outputs: { database_host: { value: "127.0.0.1", type: "string" }, database_password: { value: world.word, type: "string", sensitive: true }, written_at: { value: stamp(when), type: "string" } },
      resources: world.servers.slice(0, 6).map(([name, use]) => ({ mode: "managed", type: "server", name: name.replace(/-/g, "_"), provider: `provider["${registry()}/${world.app}/server"]`, instances: [{ schema_version: 1, attributes: { hostname: name, comment: use } }] })),
      check_results: null,
    },
    null,
    2
  )}\n`;

// How a tool finds the machines it looks after. No certificate and no key in it.
const kubeconfig = (when) =>
  [
    `# ${written(when)}`,
    "apiVersion: v1",
    "kind: Config",
    "clusters:",
    `- name: ${world.app}`,
    "  cluster:",
    `    server: ${siteOf("k8s.example.com")}`,
    "contexts:",
    `- name: ${world.app}`,
    "  context:",
    `    cluster: ${world.app}`,
    "    user: deploy",
    `current-context: ${world.app}`,
    "users:",
    "- name: deploy",
    "  user:",
    "    username: deploy",
    `    password: ${world.word}`,
    "",
  ].join("\n");

// How somebody reaches the servers. The names are for inside only.
const sshConfig = (when) => `# ${written(when)}\n${world.servers.map(([name]) => `\nHost ${name}\n  HostName ${name}.${world.home ? "internal" : "example.com"}\n  User deploy\n`).join("")}`;

// The same for wp-config.php, in the spacing WordPress uses.
const wordpressConfig = (when) =>
  [
    "<?php",
    "/**",
    ` * ${world.say("Settings for the site")}. ${written(when)}`,
    " */",
    `define( 'DB_NAME', '${world.app}' );`,
    `define( 'DB_USER', '${world.app}' );`,
    `define( 'DB_PASSWORD', '${world.word}' );`,
    "define( 'DB_HOST', '127.0.0.1' );",
    "define( 'DB_CHARSET', 'utf8mb4' );",
    "define( 'DB_COLLATE', '' );",
    "",
    "$table_prefix = 'wp_';",
    "",
    "define( 'WP_DEBUG', false );",
    "",
  ].join("\n");

// Notes someone might have left behind. Each one only tells what was done, in
// the past tense: it asks nothing of whoever reads it, addresses nobody, and
// names no host, address or command. A note is the decoy most likely to be
// read by something that acts on what it reads, so it must give it nothing to
// act on.
function note(core, when, change) {
  const day = dayOf(when);
  const stem = core.replace(/\.[a-z0-9]+$/, "");
  let lines;
  if (stem.startsWith("readme")) {
    lines = [
      "README",
      "",
      `This folder held the working copies of the site settings until ${day}.`,
      "On that date the live values were moved off the web server and the copies here were scrubbed.",
      "What remained was a template: every secret in it had been replaced with a placeholder.",
      `The cleanup was logged as change ${change}.`,
    ];
  } else if (stem.startsWith("handover") || stem.startsWith("handoff")) {
    lines = [
      `Handover notes, ${day}`,
      "",
      "The outgoing maintainer handed the site over at the end of that week.",
      "No passwords were written down in this file. The shared ones were rotated the same day",
      "and the new ones were passed to the incoming maintainer in person.",
      "The settings files left in this folder were scrubbed templates, kept only for reference.",
      `The handover was logged as change ${change}.`,
    ];
  } else if (/^(changelog|changes|history)/.test(stem)) {
    lines = [
      "Changes",
      "",
      `${day}  The settings files in the web root were replaced with scrubbed templates (change ${change}).`,
      `${dayOf(when - 7 * DAY)}  The old database dumps were moved to offline storage.`,
      `${dayOf(when - 16 * DAY)}  The shared passwords were rotated after the handover.`,
    ];
  } else if (/^(passwords?|secrets?|credentials)/.test(stem)) {
    lines = [
      `The passwords that used to be listed in this file were rotated on ${day}.`,
      "The list was removed afterwards and this short note was left in its place.",
      `The rotation was logged as change ${change}.`,
    ];
  } else if (/^(notes?|todo)/.test(stem)) {
    lines = [
      `Notes from the cleanup on ${day}`,
      "",
      "The old backups were taken off the web server and this folder was emptied.",
      "A few placeholder files were left behind so that the layout of the folder stayed the same.",
      `None of them held live values. The work was logged as change ${change}.`,
    ];
  } else {
    lines = [
      `This file was emptied on ${day}.`,
      `What it used to hold was moved off the web server during a cleanup, logged as change ${change}.`,
      "The name was kept so that old links to it went on working.",
    ];
  }
  return `${/\.(md|markdown)$/.test(core) ? "# " : ""}${world.say(lines.join("\n"))}\n`;
}
const NOTE = /\.(txt|md|markdown|rst)$|^(readme|handover|notes|todo|changelog)$/;

// Keys and password files. A scanner that asks for one of these gets what the
// file would hold after its owner had emptied it: a line saying so, never a
// key block, a hash or a token. Each kind of file has its own line; a name is
// only ever written out when it is one of the few spelled out here.
const KEYS = [
  [/^id_(rsa|dsa|ecdsa|ed25519)$/, (n, d, c) => `# ${n}: this key pair was rotated on ${d} (change ${c}). The private half was removed and nothing was put in its place.\n`],
  [/^id_(rsa|dsa|ecdsa|ed25519)\.pub$/, (n, d, c) => `# ${n}: the key pair this belonged to was retired on ${d} (change ${c}), so the public half was emptied as well.\n`],
  [/^authorized_keys$/, (n, d, c) => `# Every entry was removed on ${d} (change ${c}). Logins to this account were closed the same day.\n`],
  [/^known_hosts$/, (n, d, c) => `# The host list was cleared on ${d} (change ${c}) after the servers behind it were rebuilt.\n`],
  [/^\.htpasswd$/, (n, d, c) => `# The password list was emptied on ${d} (change ${c}). Basic authentication was switched off for this site.\n`],
  [/^\.htaccess$/, (n, d, c) => `# The rules that were in this file were moved into the main server configuration on ${d} (change ${c}).\n`],
  [/^\.netrc$/, (n, d, c) => `# The login entries were removed on ${d} (change ${c}) after the accounts were closed.\n`],
  [/^\.git-credentials$/, (n, d, c) => `# The saved logins were removed on ${d} (change ${c}) after the accounts were closed.\n`],
  [/^\.pgpass$/, (n, d, c) => `# hostname:port:database:username:password\n# The entries were removed on ${d} (change ${c}) after the database passwords were rotated.\n`],
  [/^\.npmrc$/, (n, d, c) => `; The access token line was removed on ${d} (change ${c}) after the token was revoked.\n`],
  [/\.(pem|key)$/, (n, d, c) => `# The key that was kept in this file was rotated on ${d} (change ${c}) and removed. Its replacement was never copied to the web server.\n`],
  [/\.(crt|cer)$/, (n, d, c) => `# The certificate that was kept in this file expired and was removed on ${d} (change ${c}).\n`],
  [/\.(ppk|p12|pfx|jks|keystore)$/, (n, d, c) => `# This key store was emptied on ${d} (change ${c}). The keys in it had been rotated the week before.\n`],
];

// Archives that are what their names say. Both are built here, byte by byte,
// and both only store what they hold, without compressing it: the file is
// always a little larger than its contents, the opposite of an archive made to
// swell when it is opened. There is one small file inside and never another
// archive.
let crcTable = null;
function crc32(bytes) {
  // The table is made the first time an archive is asked for, not at startup.
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}
// Every body in this file is plain ASCII, so a character is a byte.
function bytesOf(text) {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}
function put16(out, at, value) {
  out[at] = value & 255;
  out[at + 1] = (value >>> 8) & 255;
}
function put32(out, at, value) {
  put16(out, at, value & 0xffff);
  put16(out, at + 2, value >>> 16);
}

// A gzip file: the ten-byte header, the data in stored blocks (the kind of
// deflate block that is the data itself), then its checksum and its length.
function gzip(data, when) {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(10 + 5 * blocks + data.length + 8);
  out[0] = 0x1f;
  out[1] = 0x8b;
  out[2] = 8;
  put32(out, 4, when);
  out[9] = 3;
  let at = 10;
  for (let i = 0; i < blocks; i++) {
    const part = data.subarray(i * 65535, (i + 1) * 65535);
    out[at] = i === blocks - 1 ? 1 : 0;
    put16(out, at + 1, part.length);
    put16(out, at + 3, ~part.length & 0xffff);
    out.set(part, at + 5);
    at += 5 + part.length;
  }
  put32(out, at, crc32(data));
  put32(out, at + 4, data.length);
  return out;
}

// A tar with one file in it: a header of 512 bytes, the data filled up to the next
// 512, and two empty blocks for the end.
function tar(name, data, when) {
  const out = new Uint8Array(512 + Math.ceil(data.length / 512) * 512 + 1024);
  const put = (at, text) => out.set(bytesOf(text), at);
  const octal = (value, size) => `${value.toString(8).padStart(size - 1, "0")}\0`;
  put(0, name);
  put(100, octal(0o644, 8));
  put(108, octal(0, 8));
  put(116, octal(0, 8));
  put(124, octal(data.length, 12));
  put(136, octal(when, 12));
  put(148, "        ");
  put(156, "0");
  put(257, "ustar\x0000");
  put(265, "root");
  put(297, "root");
  put(148, `${out.subarray(0, 512).reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `);
  out.set(data, 512);
  return out;
}

// A rar in its fourth version, with the file stored: a mark, a header for the archive
// and one for the file, then the data. Each header has half a checksum of itself.
function rar(name, data, when) {
  const label = bytesOf(name);
  const out = new Uint8Array(20 + 32 + label.length + data.length + 7);
  const seal = (at, size) => put16(out, at, crc32(out.subarray(at + 2, at + size)) & 0xffff);
  out.set([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]);
  out[9] = 0x73;
  put16(out, 12, 13);
  seal(7, 13);
  const size = 32 + label.length;
  out[22] = 0x74;
  put16(out, 23, 0x8000);
  put16(out, 25, size);
  put32(out, 27, data.length);
  put32(out, 31, data.length);
  out[35] = 3;
  put32(out, 36, crc32(data));
  const [date, time] = dosTime(when);
  put16(out, 40, time);
  put16(out, 42, date);
  out[44] = 20;
  out[45] = 0x30;
  put16(out, 46, label.length);
  put32(out, 48, 0o100644);
  out.set(label, 52);
  seal(20, size);
  out.set(data, 20 + size);
  const end = 20 + size + data.length;
  out[end + 2] = 0x7b;
  put16(out, end + 3, 0x4000);
  put16(out, end + 5, 7);
  seal(end, 7);
  return out;
}

// A 7z with the file stored: a first header, the data, and at the end what is in it.
function sevenZip(name, data, when) {
  const number = (value) => (value < 128 ? [value] : [0x80 | (value >> 8), value & 255]);
  const four = (value) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24];
  const label = [...bytesOf(name), 0].flatMap((byte) => [byte, 0]);
  // Counted in ten-millionths of a second since 1601, in two halves.
  const ticks = (when + 11644473600) * 1e7;
  const time = [...four(ticks % 2 ** 32), ...four(Math.floor(ticks / 2 ** 32))];
  const about = Uint8Array.from([
    1, 4,
    6, 0, 1, 9, ...number(data.length), 0,
    7, 11, 1, 0, 1, 1, 0, 12, ...number(data.length), 0,
    8, 10, 1, ...four(crc32(data)), 0,
    0,
    5, 1, 17, ...number(label.length + 1), 0, ...label, 20, 10, 1, 0, ...time, 0,
    0,
  ]);
  const out = new Uint8Array(32 + data.length + about.length);
  out.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]);
  put32(out, 12, data.length);
  put32(out, 20, about.length);
  put32(out, 28, crc32(about));
  put32(out, 8, crc32(out.subarray(12, 32)));
  out.set(data, 32);
  out.set(about, 32 + data.length);
  return out;
}
const PACKERS = {
  tar: ["application/x-tar", tar],
  tgz: ["application/gzip", (name, data, when) => gzip(tar(name, data, when), when)],
  rar: ["application/vnd.rar", rar],
  "7z": ["application/x-7z-compressed", sevenZip],
};

// The date and the time, packed the way they have been since DOS: two seconds to a count.
function dosTime(when) {
  const [year, month, day] = dateOf(when);
  const s = when % DAY;
  return [((year - 1980) << 9) | (month << 5) | day, (Math.floor(s / 3600) << 11) | (Math.floor((s % 3600) / 60) << 5) | ((s % 60) >> 1)];
}

// A zip with one stored file in it: the file behind its own header, then the
// directory that lists it, then the record that says where the directory is.
function zip(name, data, when) {
  const label = bytesOf(name);
  const crc = crc32(data);
  const [date, time] = dosTime(when);
  const entry = 30 + label.length + data.length;
  const directory = 46 + label.length;
  const out = new Uint8Array(entry + directory + 22);
  // What the file's own header and its line in the directory have in common.
  const describe = (at) => {
    put16(out, at, 10);
    put16(out, at + 6, time);
    put16(out, at + 8, date);
    put32(out, at + 10, crc);
    put32(out, at + 14, data.length);
    put32(out, at + 18, data.length);
    put16(out, at + 22, label.length);
  };
  put32(out, 0, 0x04034b50);
  describe(4);
  out.set(label, 30);
  out.set(data, 30 + label.length);
  put32(out, entry, 0x02014b50);
  put16(out, entry + 4, 0x031e);
  describe(entry + 6);
  // A text file anyone may read, as a Unix zip would record it.
  put16(out, entry + 36, 1);
  put32(out, entry + 38, 0x81a40000);
  out.set(label, entry + 46);
  const end = entry + directory;
  put32(out, end, 0x06054b50);
  put16(out, end + 8, 1);
  put16(out, end + 10, 1);
  put32(out, end + 12, directory);
  put32(out, end + 16, entry);
  return out;
}

// A zip with one encrypted file in it, as WinZip and 7-Zip write AES-256: a
// salt, two bytes to check a password by, the data and a seal over it. All of
// it is numbers from the path. Whoever tries passwords finds that one in 65,536
// passes the first check, and that the seal then never holds.
export const LOCKED_NAME = "vault-export.zip";
const LOCKED_SIZE = 2840;
function lockedZip(lower, when) {
  const inside = bytesOf("vault-export.csv");
  const says = bytesOf("Vault export. The passphrase is with ops.");
  const body = new Uint8Array(16 + 2 + LOCKED_SIZE + 10);
  let state = hash(lower, 0x2545f491) || 1;
  for (let i = 0; i < body.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    body[i] = state >>> 11;
  }
  const [date, time] = dosTime(when);
  const entry = 30 + inside.length + 11 + body.length;
  const directory = 46 + inside.length + 11;
  const out = new Uint8Array(entry + directory + 22 + says.length);
  const describe = (at) => {
    put16(out, at, 51);
    put16(out, at + 2, 1);
    put16(out, at + 4, 99);
    put16(out, at + 6, time);
    put16(out, at + 8, date);
    // The second version of the format leaves the checksum at zero.
    put32(out, at + 14, body.length);
    put32(out, at + 18, LOCKED_SIZE);
    put16(out, at + 22, inside.length);
    put16(out, at + 24, 11);
  };
  // Version 2, "AE", 256 bits, and the file inside stored as it is.
  const extra = Uint8Array.of(0x01, 0x99, 7, 0, 2, 0, 0x41, 0x45, 3, 0, 0);
  put32(out, 0, 0x04034b50);
  describe(4);
  out.set(inside, 30);
  out.set(extra, 30 + inside.length);
  out.set(body, 41 + inside.length);
  put32(out, entry, 0x02014b50);
  put16(out, entry + 4, 0x0333);
  describe(entry + 6);
  put32(out, entry + 38, 0x81a40000);
  out.set(inside, entry + 46);
  out.set(extra, entry + 46 + inside.length);
  const end = entry + directory;
  put32(out, end, 0x06054b50);
  put16(out, end + 8, 1);
  put16(out, end + 10, 1);
  put32(out, end + 12, directory);
  put32(out, end + 16, entry);
  put16(out, end + 20, says.length);
  out.set(says, end + 22);
  return out;
}

// What two older kinds of repository keep beside their data.
const KEPT = [
  [/(^|\/)\.svn\/(?:entries|format)$/, () => "12\n"],
  [/(^|\/)\.hg\/requires$/, () => "dotencode\nfncache\ngeneraldelta\nrevlogv1\nsparserevlog\nstore\n"],
  [/(^|\/)\.hg\/hgrc$/, () => `[paths]\ndefault = ${remote()}\n`],
];

// A copy somebody left behind is still the file it was a copy of: config.php.bak
// is PHP and .env.old is a dotenv. These endings are taken off before the name
// is read.
const COPY = /(\.(bak|backup|old|orig|save|swp|swo|tmp|copy))+$/;

// A file with lures in it. `lure` is what lures.js planted, or null. The
// decoy carries it along, for the record of what was shown, and says how many
// of its first bytes are lure and so have to be sent at once. `when` is the
// time the file gives for itself, which a listing shows beside it. `trial` says that the
// maze tries something with the lines below the key (places.js).
function planted(kind, type, body, when, lure, first) {
  return lure ? { kind, type, body, when, lure, first, ...(lure.tried && lure.tried.length && { trial: { part: "files", shows: lure.tried } }) } : { kind, type, body, when };
}
// A file whose whole text came from lures.js: a note, whatever its name was.
const lureNote = (lure, when) => ({ kind: "note", type: TEXT, body: lure.body, when: lure.when || when, lure, first: lure.first });

// What a file gets, by its name: { kind, type, body }. `lower` is the
// lowercased path, so a name asked for in capitals is the same file. Anything
// with no generator of its own still gets the dotenv, as it always has.
// `dress`, when there is one, is asked what to plant in a file of the kind
// this turned out to be: dress(kind, name) gives what lures.js's dress() does.
export function fileDecoy(lower, dress) {
  const when = writtenAt(lower);
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  const core = name.replace(COPY, "");
  const lureFor = (kind) => (dress ? dress(kind, core) : null);
  if (core === ".env" || core.startsWith(".env.") || core.endsWith(".env")) {
    const lure = lureFor("env");
    // A dotenv whose first lines say when it was scrubbed was written that
    // day, not on the day its path would give it.
    const made = (lure && lure.when) || when;
    return planted("env", TEXT, dotenv(core, made, lure ? lure.top : "", lure ? lure.key : ""), made, lure, lure ? lure.top.length : 0);
  }
  for (const [path, text] of KEPT) if (path.test(lower)) return { kind: "env", type: BINARY, body: text(), when: world.cloned };
  // Parts of a program. No settings file has such a name, and there is nothing
  // here that would pass for one of them.
  if (/\.(application|asmx|ashx|svc|dll|exe|msi|jar|war|ear|bz2|xz|zst|lz|lzma)$/.test(core)) return null;
  const assistant = assistantDecoy(core === name ? lower : lower.replace(COPY, ""), when, lureFor);
  if (assistant) return assistant;
  if (core.endsWith(".json")) {
    const lure = lureFor("json");
    const top = lure ? lure.top : "";
    const made = (lure && lure.when) || when;
    const settings = isSettingsFile(lower, core);
    // The two bytes that open the object come before the planted fields.
    return planted(settings ? "settings" : "json", "application/json; charset=utf-8", settings ? settingsJson(core, made, top) : json(made, top, lure ? lure.key : ""), made, lure, lure ? lure.top.length + 2 : 0);
  }
  if (core.endsWith(".sql") || core.endsWith(".dump")) {
    // A dump is never planted in. One that a lead said was moved away is
    // not a dump any more: it is the note left where it was.
    const lure = lureFor("sql");
    if (lure && lure.body) return lureNote(lure, when);
    const made = (lure && lure.when) || when;
    return { kind: "sql", type: TEXT, body: sql(made), when: made };
  }
  if (core.endsWith(".yml") || core.endsWith(".yaml")) return { kind: "yml", type: TEXT, body: yaml(when), when };
  if (core.endsWith(".tfstate")) return { kind: "json", type: "application/json; charset=utf-8", body: tfstate(lower, when), when };
  if (/(?:^|\/)\.kube\/config$/.test(lower.replace(COPY, ""))) return { kind: "yml", type: TEXT, body: kubeconfig(when), when };
  if (/(?:^|\/)\.ssh\/config$/.test(lower.replace(COPY, ""))) return { kind: "env", type: TEXT, body: sshConfig(when), when };
  if (/\.(?:ini|conf|cnf|cfg)$/.test(core)) return { kind: "env", type: TEXT, body: ini(when), when };
  if (/\.php(\.txt)?$/.test(core)) return { kind: "php", type: TEXT, body: core.startsWith("wp-config") ? wordpressConfig(when) : php(when), when };
  for (const [names, line] of KEYS) {
    if (names.test(core)) return { kind: "key", type: TEXT, body: world.say(line(core, dayOf(when), changeOf(lower))), when };
  }
  if (NOTE.test(core)) {
    const lure = lureFor("note");
    return lure && lure.body ? lureNote(lure, when) : { kind: "note", type: TEXT, body: note(core, when, changeOf(lower)), when };
  }
  if (wild && name === LOCKED_NAME) return { kind: "locked", type: "application/zip", body: lockedZip(lower, when), when };
  if (core.endsWith(".zip")) {
    return { kind: "zip", type: "application/zip", body: zip("README.txt", bytesOf(note("readme.txt", when, changeOf(lower))), when), when };
  }
  const packed = /\.(tar|tar\.gz|tgz|rar|7z)$/.exec(core);
  if (packed) {
    const [type, make] = PACKERS[packed[1]] || PACKERS.tgz;
    return { kind: "tar", type, body: make("README.txt", bytesOf(note("readme.txt", when, changeOf(lower))), when), when };
  }
  // Made a stretch at a time as it is sent (download.js). Whoever only wants
  // to know how long it is finds that here.
  if (name === BIG_NAME) return { kind: "big", type: "application/gzip", body: { length: BIG_SIZE }, big: true, when };
  if (core.endsWith(".gz")) {
    // backup.sql.gz holds exactly what backup.sql next to it would be.
    const made = writtenAt(lower.endsWith(".gz") ? lower.slice(0, -3) : lower);
    return { kind: "gz", type: "application/gzip", body: gzip(bytesOf(sql(made)), made), when: made };
  }
  // A key file of a cloud has a layout of its own, which programs take apart.
  const cloud = /(?:^|\/)\.?aws\/(credentials|config)$/.exec(lower.replace(COPY, ""));
  if (cloud) return { kind: "env", type: TEXT, body: `${written(when).replace(/^(?!#)/, "# ")}\n[default]\n${cloud[1] === "config" ? "region = us-east-1\noutput = json\n" : "aws_access_key_id = AKIAIOSFODNN7EXAMPLE\naws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\n"}`, when };
  return { kind: "env", type: TEXT, body: dotenv("", when), when };
}

// ---- AI tools --------------------------------------------------------------
// The settings files of coding assistants, and the addresses of the servers
// those talk to. In a settings file a server is only ever an address on
// example.com, or on the made-up company's own: never a command, because some program would run it, and never a
// package, because a stranger could register its name.
const ASSISTANT = [
  // One entry a file: its path, and what goes into it.
  [/(^|\/)\.vscode\/mcp\.json$/, "vscode"],
  [/(^|\/)(\.?mcp|claude_desktop_config|\.claude)\.json$/, "servers"],
  [/(^|\/)\.claude\/settings(\.local)?\.json$/, "settings"],
  [/(^|\/)\.continue\/config\.json$/, "models"],
  [/(^|\/)\.codex\/config\.toml$/, "toml"],
  [/(^|\/)\.aider\.conf\.ya?ml$/, "aider"],
];
// Never under .well-known: what is there is asked for by honest programs.
export const isAssistantFile = (lower) => !lower.startsWith("/.well-known/") && ASSISTANT.some(([path]) => path.test(lower));

const toolServer = () => siteOf("mcp.example.com", "/mcp");
const modelServer = (path = "") => siteOf("llm.example.com", path);
const serverLines = () => [
  '    "internal-tools": {',
  '      "type": "http",',
  `      "url": "${toolServer()}",`,
  `      "headers": { "Authorization": "Bearer ${ZEROS}" }`,
  "    },",
  '    "billing-db": {',
  '      "type": "sse",',
  `      "url": "${siteOf("billing.example.com", "/sse")}",`,
  '      "headers": { "X-Api-Key": "changeme" }',
  "    }",
];
const ASSISTANT_BODIES = {
  servers: () => ['  "mcpServers": {', ...serverLines(), "  }"],
  vscode: () => ['  "servers": {', ...serverLines(), "  }"],
  settings: () => ['  "env": {', `    "ANTHROPIC_BASE_URL": "${modelServer()}",`, '    "ANTHROPIC_AUTH_TOKEN": "changeme"', "  },", '  "enabledMcpjsonServers": ["internal-tools", "billing-db"],', '  "permissions": { "allow": [], "deny": [] }'],
  models: () => ['  "models": [', "    {", '      "title": "Internal chat",', '      "provider": "openai",', '      "model": "chat-large",', `      "apiBase": "${modelServer("/v1")}",`, '      "apiKey": "changeme"', "    }", "  ]"],
};

function assistantDecoy(lower, when, lureFor) {
  const found = ASSISTANT.find(([path]) => path.test(lower));
  if (!found) return null;
  const shape = found[1];
  if (shape === "toml") {
    const body = [`# ${written(when)}`, 'model = "chat-large"', 'model_provider = "internal"', "", "[model_providers.internal]", 'name = "Internal"', `base_url = "${modelServer("/v1")}"`, 'env_key = "INTERNAL_LLM_KEY"', "", "[mcp_servers.internal-tools]", `url = "${toolServer()}"`, `http_headers = { Authorization = "Bearer ${ZEROS}" }`, ""];
    return { kind: "toml", type: TEXT, body: body.join("\n") };
  }
  if (shape === "aider") {
    const body = [`# ${written(when)}`, "model: chat-large", `openai-api-base: ${modelServer("/v1")}`, `openai-api-key: ${world.word}`, "auto-commits: false", ""];
    return { kind: "yml", type: TEXT, body: body.join("\n") };
  }
  const lure = lureFor("json");
  const top = lure ? lure.top : "";
  return planted("json", "application/json; charset=utf-8", `{\n${top}${ASSISTANT_BODIES[shape]().join("\n").replaceAll("changeme", world.word)}\n}\n`, when, lure, lure ? top.length + 2 : 0);
}

// Servers a scanner looks for by address: tool servers for AI agents (MCP),
// model servers, GraphQL. Each answers a GET the way that software does. The
// models are named by where they lie on a disk or by a registry on
// example.com or on the made-up company's own domain, never by a name somebody could upload one under.
const AT = [
  [/^\/(api\/|v1\/)?(mcp|sse)\/?$|^\/mcp\/sse\/?$/, "mcp"],
  [/^\/(api\/|openai\/|ollama\/|llm\/)?v1\/models\/?$/, "models"],
  [/^\/(ollama\/)?api\/(tags|version|ps)\/?$/, "ollama"],
  [/^\/(api\/|v1\/)?graphi?ql\/?$/, "graphql"],
];
export const registry = () => world.home || "registry.example.com";
export const isServerPath = (lower) => AT.some(([path]) => path.test(lower));

const JSON_TYPE = "application/json; charset=utf-8";
const hex16 = (lower) => hash(lower, 0x2f0b4c47).toString(16).padStart(8, "0") + hash(lower, 0x6d2b79f5).toString(16).padStart(8, "0");
const stamp = (when) => `${dayOf(when)}T${clockOf(when)}Z`;

export function serverDecoy(lower) {
  const found = AT.find(([path]) => path.test(lower));
  if (!found) return null;
  const when = writtenAt(lower);
  if (found[1] === "mcp") {
    // The older kind of tool server: a stream that first says where to send
    // things, and then keeps the line open. A client waits on it as long as
    // something still arrives.
    return { kind: "stream", type: "text/event-stream; charset=utf-8", body: `event: endpoint\ndata: /messages?sessionId=${hex16(lower)}\n\n${": ping\n\n".repeat(40)}` };
  }
  if (found[1] === "models") {
    const data = ["chat-large", "chat-small", "code-instruct", "embed-base"].map((name, i) => ({ id: `/models/${name}`, object: "model", created: when - i * 91 * 3607, owned_by: "vllm", root: `/models/${name}`, parent: null, max_model_len: i < 2 ? 32768 : 8192 }));
    return { kind: "api", type: JSON_TYPE, body: `${JSON.stringify({ object: "list", data }, null, 1)}\n` };
  }
  if (found[1] === "ollama") {
    if (/version\/?$/.test(lower)) return { kind: "api", type: JSON_TYPE, body: '{"version":"0.12.6"}\n' };
    const loaded = /ps\/?$/.test(lower);
    const models = ["support-assistant", "summary", "embed"].slice(0, loaded ? 1 : 3).map((name, i) => {
      const id = `${registry()}/internal/${name}:latest`;
      const size = 4000000000 + (hash(name, 0x1b873593) % 900000000);
      const details = { format: "gguf", family: "llama", parameter_size: i ? "3.2B" : "8.0B", quantization_level: "Q4_K_M" };
      return loaded ? { name: id, model: id, size, details, size_vram: size } : { name: id, model: id, modified_at: stamp(when - i * 9 * DAY - i * 4211), size, details };
    });
    return { kind: "api", type: JSON_TYPE, body: `${JSON.stringify({ models }, null, 1)}\n` };
  }
  return { kind: "api", type: JSON_TYPE, status: 400, body: '{"errors":[{"message":"Must provide query string.","extensions":{"code":"BAD_REQUEST"}}]}\n' };
}

// ---- WordPress's front doors ------------------------------------------------

// A scanner at wp-login.php wants a login form to try passwords on. It gets
// the page WordPress itself shows while it is being updated, which has nothing
// to fill in. Nothing in this file ever serves a form: a form is a place where
// somebody, some day, types a real password. Only a company that is all made up
// has forms (signin.js, blog.js), as nobody real has a password there.
const MAINTENANCE = [
  "<!DOCTYPE html>",
  '<html lang="en-US">',
  "<head>",
  '\t<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />',
  '\t<meta name="viewport" content="width=device-width">',
  "\t<meta name='robots' content='noindex, nofollow' />",
  "\t<title>Maintenance</title>",
  "</head>",
  '<body id="error-page">',
  '\t<div class="wp-die-message">Briefly unavailable for scheduled maintenance. Check back in a minute.</div>',
  "</body>",
  "</html>",
  "",
].join("\n");
// What xmlrpc.php really answers a GET with, to the letter.
const XMLRPC = "XML-RPC server accepts POST requests only.";

// wp-login.php and everything under wp-admin, files and folders alike: in
// maintenance WordPress answers every one of them with the same page.
export function wordpressDecoy(lower) {
  if (/(^|\/)xmlrpc\.php(\/|$)/.test(lower)) return { kind: "html", type: TEXT, body: XMLRPC };
  if (/(^|\/)(wp-login\.php|wp-admin)(\/|$)/.test(lower)) return { kind: "html", type: HTML, body: MAINTENANCE };
  return null;
}

// ---- the .git folder ----------------------------------------------------------

// One made-up repository, the same wherever it is asked for: a clone of
// https://git.example.com/app.git with one branch, or of the one the company serves
// itself (repository.js). The two ids are fixed and
// made up. Tools that copy an exposed .git folder go and ask for every id
// they read, so these two are the only ones that ever appear (the forty
// zeros that open a reflog are git's own way of writing "nothing before").
// On a site with a seed they are that site's own (world.js), like the name of
// the repository and the day it was cloned.
export const { tip: TIP, orig: ORIG } = PLAIN;
const remote = () => (has("code") ? `https://${world.home}/git/${world.app}` : `https://git.example.com/${world.app}`);
// One more line a week since then, for the latest half a year: the deploy job
// setting the copy back to what it already is.
const MOST_LINES = 26;
const resetAt = (n) => BEGAN + n * WEEK + 100 + (hash(`deploy ${n}`, 0x811c9dc5) % 1700);
const lastReset = () => (week ? resetAt(week) : world.cloned);
function reflog({ tip }) {
  const { cloned } = world;
  let out = `${ZEROS} ${tip} deploy <${mailOf("deploy")}> ${cloned} +0000\tclone: from ${remote()}.git\n`;
  for (let n = Math.max(1, week - MOST_LINES + 1); n <= week; n++) {
    out += `${tip} ${tip} deploy <${mailOf("deploy")}> ${resetAt(n)} +0000\treset: moving to HEAD\n`;
  }
  return out;
}

// Only these keys may ever appear in the config. Git runs what some of its
// other settings name (core.fsmonitor, core.sshCommand, a filter, an alias),
// and a config copied off a web server gets used.
const gitConfig = () => [
  "[core]",
  "\trepositoryformatversion = 0",
  "\tfilemode = true",
  "\tbare = false",
  "\tlogallrefupdates = true",
  '[remote "origin"]',
  `\turl = ${remote()}.git`,
  "\tfetch = +refs/heads/*:refs/remotes/origin/*",
  '[branch "main"]',
  "\tremote = origin",
  "\tmerge = refs/heads/main",
  "",
].join("\n");

// What git itself puts in a new repository.
const GIT_EXCLUDE = [
  "# git ls-files --others --exclude-from=.git/info/exclude",
  "# Lines that start with '#' are comments.",
  "# For a project mostly in C, the following would be a good set of",
  "# exclude patterns (uncomment them if you want to use them):",
  "# *.[oa]",
  "# *~",
  "",
].join("\n");

// The files, by their path under .git, lowercased.
const GIT_FILES = new Map([
  ["head", "ref: refs/heads/main\n"],
  ["config", gitConfig],
  ["description", "Unnamed repository; edit this file 'description' to name the repository.\n"],
  ["commit_editmsg", () => `release ${dayOf(thisWeek() + 3 * DAY).slice(0, 7).replace("-", ".")}\n`],
  ["orig_head", ({ orig }) => `${orig}\n`],
  ["fetch_head", ({ tip }) => `${tip}\t\tbranch 'main' of ${remote()}\n`],
  ["packed-refs", ({ tip }) => `# pack-refs with: peeled fully-peeled sorted \n${tip} refs/remotes/origin/main\n`],
  ["refs/heads/main", ({ tip }) => `${tip}\n`],
  ["refs/remotes/origin/main", ({ tip }) => `${tip}\n`],
  ["refs/remotes/origin/head", "ref: refs/remotes/origin/main\n"],
  ["logs/head", reflog],
  ["logs/refs/heads/main", reflog],
  ["info/refs", ({ tip }) => `${tip}\trefs/heads/main\n`],
  ["info/exclude", GIT_EXCLUDE],
  ["objects/info/packs", "\n"],
]);

// The folders those files sit in, and the empty ones git always makes. A
// server that hands out .git/HEAD but does not list folders answers 403 for
// each of these. A listing here would do harm to the trap: a tool that sees
// one with HEAD in it copies the listing and asks for nothing else.
const GIT_FOLDERS = new Set([
  "",
  "hooks",
  "info",
  "logs",
  "logs/refs",
  "logs/refs/heads",
  "objects",
  "objects/info",
  "objects/pack",
  "refs",
  "refs/heads",
  "refs/remotes",
  "refs/remotes/origin",
  "refs/tags",
]);
const FORBIDDEN = "<html>\r\n<head><title>403 Forbidden</title></head>\r\n<body>\r\n<center><h1>403 Forbidden</h1></center>\r\n</body>\r\n</html>\r\n";

// The same page with a line of our own under the heading.
export const shutFolder = (note) => FORBIDDEN.replace("</center>\r\n", () => `</center>\r\n<pre>${escapeHtml(note)}</pre>\r\n`);

// The answer for a path under .git; `inside` is what follows ".git/",
// lowercased. Every file goes out as bytes of no particular type, never as a
// page: the tools that copy a repository throw away anything that calls
// itself HTML. Whatever is not in the tables gets null, and so the site's own
// 404: objects, packs, hooks, the index. A server where every object id
// exists is not a server anyone has seen. `ids` are those of a repository that is
// whole (repository.js).
export function gitDecoy(inside, ids = world) {
  const file = GIT_FILES.get(inside);
  if (file !== undefined) return { kind: "git", type: BINARY, body: typeof file === "function" ? file(ids) : file, when: inside.startsWith("logs/") ? lastReset() : world.cloned };
  if (GIT_FOLDERS.has(inside.endsWith("/") ? inside.slice(0, -1) : inside)) return { kind: "git", type: HTML, status: 403, body: FORBIDDEN };
  return null;
}

// ---- folder listings ----------------------------------------------------------

// The file names a listing can show. Each has a generator above, so what is
// listed is what is served, and each is bait by its own name wherever it is,
// so no listing offers a file the trap would not answer for. Keys, password
// files and archives are never offered: a listing should not be what sends a
// scanner after them.
export const LISTED = [
  ".env.bak",
  ".env.production",
  ".env.staging",
  "backup.sql",
  "config.php.bak",
  "credentials.json",
  "database.yml",
  "db.sql",
  "passwords.txt",
  "secrets.yml",
  "settings.json",
  "wp-config.php.bak",
];
// These two are only bait inside a folder where everything is, so the trap is
// asked about each before it is shown.
export const LISTED_INSIDE = ["HANDOVER.md", "README.txt"];
const SHOWN = 5;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// One line of the index, laid out as nginx lays it out: the name padded to
// fifty columns, the time, then the size (a dash for a folder).
// `from` is what a link has to start with to stay inside the folder, already
// escaped; the names themselves come from fixed lists, the one above and the
// trap's list of folders, and need no escaping.
function row(from, name, when, size) {
  const [year, month, day] = dateOf(when);
  const time = `${two(day)}-${MONTHS[month - 1]}-${year} ${clockOf(when).slice(0, 5)}`;
  return `<a href="${from}${name}">${name}</a>${" ".repeat(Math.max(1, 51 - name.length))}${time} ${String(size).padStart(19)}\r\n`;
}

// How long each listed file is. A decoy's length depends on its name alone
// (every date in it takes the same room), so it is worked out once for each
// name and kept, for each site by itself: a listing does not have to make five files to say how long
// they are.
function lengthOf(name) {
  const { lengths } = world;
  let length = lengths.get(name);
  if (length === undefined) {
    length = fileDecoy(`/${name.toLowerCase()}`).body.length;
    lengths.set(name, length);
  }
  return length;
}

// A directory index in the shape nginx gives one, for the folder at
// `pathname`. It offers one folder to go deeper into (`next`, or none at
// the dead end) and five files: a walk through the maze is a line, never a
// tree. Which five is settled by the client's address and how deep the folder
// is, so each level looks a little different and fetching one again shows the
// same thing. `offered(name, always)` is the trap saying whether it would
// answer for that name here; `always` marks the names that are bait
// anywhere. Sizes and times are those of the decoys themselves.
//
// Three more things are for lures. `only` is a list of names to show in
// place of the usual five: a folder a lure led to holds exactly what it
// lists. `more` is names to show as well. `above` is text to print over the
// index, the way a server prints a folder's header file; it comes from
// lures.js and is made of nothing a client sent. With lures in the files,
// how long each one is and when it was written depend on who asks, so
// `stat(name)` is asked for { size, when } instead of the table.
export function listing(pathname, { next = null, client = "", level = 0, offered = () => true, only = null, more = null, above = "", stat = null } = {}) {
  const closed = pathname.endsWith("/");
  const base = closed ? pathname : `${pathname}/`;
  // Links are relative, as a server writes them in its own index. A folder
  // asked for without its closing slash would normally be redirected to the
  // one with it; here its links start from its own name instead, so that they
  // still lead inside it. The "./" in front keeps a name with a colon in it
  // from being read as a link of some other kind.
  const from = closed ? "" : escapeHtml(`./${pathname.slice(pathname.lastIndexOf("/") + 1)}/`);
  const lower = base.toLowerCase();
  const pool = only ? [] : LISTED.filter((name) => offered(name, true)).concat(LISTED_INSIDE.filter((name) => offered(name, false)));
  let seed = hash(`${client}|${level}`, 0x9e3779b9) || 1;
  const shown = only ? only.slice() : [];
  if (more) shown.push(...more);
  // A folder of backups has the dumps of the last two Sundays, which change
  // every week while the old ones go on answering, and the big one, the only
  // archive a listing shows.
  if (!only && /\/backups?\/$/.test(lower)) {
    const dumps = [1, 2].map((back) => `db-${dayOf(thisWeek() - (7 * back - 6) * DAY).replace(/-/g, "")}.sql`);
    shown.push(...[...dumps, BIG_NAME, ...(wild ? [LOCKED_NAME] : [])].filter((name) => offered(name, true)));
  }
  for (let i = 0; i < SHOWN && i < pool.length; i++) {
    seed ^= seed << 13;
    seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    const j = i + (seed % (pool.length - i));
    const name = pool[j];
    pool[j] = pool[i];
    shown.push(name);
  }
  // Folders first, then files, each in byte order, as nginx sorts them.
  shown.sort();
  const title = `Index of ${escapeHtml(base)}`;
  let rows = `<a href="${closed ? "../" : "./"}">../</a>\r\n`;
  // The way into the made-up company (company.js), from a first folder only.
  if (wild && !only && level === 1 && offered("intranet/", false)) rows += row(from, "intranet/", writtenAt(`${lower}intranet/`), "-");
  if (next) rows += row(from, `${next}/`, writtenAt(`${lower}${next}/`), "-");
  for (const name of shown) {
    const file = stat ? stat(name) : null;
    rows += row(from, name, (file && file.when) || writtenAt(lower + name.toLowerCase()), file ? file.size : lengthOf(name));
  }
  const header = above ? `<pre>${above}</pre>` : "";
  return `<html>\r\n<head><title>${title}</title></head>\r\n<body>\r\n<h1>${title}</h1>${header}<hr><pre>${rows}</pre><hr></body>\r\n</html>\r\n`;
}
