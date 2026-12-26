// Writes the dashboard's pages as plain HTML files, drawn from made-up data,
// so the look can be judged (and screenshots taken) without a Cloudflare
// account, a login or a single real probe: "npm run preview". Nothing here
// touches the network. The files land in preview-out/, which git ignores.
//
//   activity.html           the Activity page, as served at /lab inside a site
//   learning.html           the Learning page, at the root of its own host
//   plain-signed-out.html   the plain pages: signed out,
//   plain-locked.html       locked (login not configured),
//   plain-error.html        and a failed sign-in
//
// tools/screenshots.mjs turns them into pictures.
import { mkdir, writeFile } from "node:fs/promises";
import { page, plain, heading } from "../src/shell.js";
import { render, RANGES, REPORT_CSS, REPORT_JS } from "../src/report.js";
import { learn } from "../src/learn.js";
import { drawGangs, GANGS_CSS, RENAME_JS } from "../src/gangs.js";
import { drawKnown, KNOWN_CSS } from "../src/known.js";
import { drawBot, factsToShare, BOT_CSS } from "../src/bot.js";
import { normalizeRules } from "../src/rules.js";
import { forOwner } from "../src/suggest.js";
import { withDecisions } from "../src/decide.js";
import { KEYS } from "../src/store.js";
import { FONTS } from "../src/fonts.js";
import { world, answers } from "./fixtures.mjs";

const out = new URL("../preview-out/", import.meta.url);
const session = { email: "owner@example.com", exp: 9e9 };
// A fixed moment, so the pages come out the same every time.
const nowMs = Date.UTC(2026, 11, 20, 14, 0);
const now = Math.floor(nowMs / 1000);
const HOUR = 3600_000;

// ---- what the owner has decided, and what is waiting ----------------------

const sig = (seed) => seed.repeat(16).slice(0, 16);
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const rulesDoc = {
  v: 1,
  labels: [
    { name: "Go probe kit", ua: "go-http-client", at: nowMs - 9 * 24 * HOUR },
    { name: "Nameless sweeper", sig: sig("4be1"), at: nowMs - 6 * 24 * HOUR },
    { name: "Shape-shifter 9c1d", stack: sig("9c1d"), at: nowMs - 2 * 24 * HOUR },
  ],
  bait: [
    { path: "/.env.old", target: "Passwords and keys", at: nowMs - 8 * 24 * HOUR },
    { path: "/dump/", prefix: true, target: "Backups and database dumps", at: nowMs - 3 * 24 * HOUR },
  ],
  dismissed: [],
  paused: { pacing: false, learning: false },
};
const inboxDoc = {
  v: 1,
  at: nowMs - 5 * HOUR,
  labels: [
    {
      id: `label:${sig("3fa2")}`,
      kind: "sig",
      sig: sig("3fa2"),
      stack: sig("77c0"),
      ua: CHROME,
      family: "Claims to be a browser",
      name: "Browser look-alike 3fa2",
      headers: "accept,user-agent",
      transport: "HTTP/1.1 TLSv1.3",
      probes: 64,
      ips: 8,
      paths: ["/.env", "/.env.production", "/.aws/credentials", "/config.json"],
      networks: ["Alibaba Cloud", "Tencent Cloud"],
      research: {
        tool: "env-sweeper",
        confidence: "medium",
        evidence: "Asks for the same four files in the same order as the tool's default word list, and sends only two headers, which a real browser never does.",
        repo: "https://github.com/example/env-sweeper",
        sources: ["https://blog.example.com/2026/env-sweeper-in-the-wild"],
        alsoProbes: ["/.env.backup", "/.env.dev"],
        label: "env-sweeper",
      },
    },
    {
      id: `stack:${sig("c41d")}`,
      kind: "stack",
      stack: sig("c41d"),
      sig: "",
      ua: "",
      family: "Changes its user agent",
      name: "Shape-shifter c41d",
      userAgents: 23,
      probes: 141,
      ips: 5,
      samples: ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", "Opera/9.80 (Windows NT 6.1) Presto/2.12", "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:122.0) Gecko/20100101 Firefox/122.0"],
    },
    {
      id: "says:5d0e",
      kind: "says",
      says: "scanner.example",
      sig: sig("a90b"),
      stack: sig("12ee"),
      ua: "Mozilla/5.0 (compatible; ExampleScan/2.0; +https://scanner.example/about)",
      family: "Other self-named bot",
      name: "scanner.example",
      headers: "accept,accept-encoding,user-agent",
      transport: "HTTP/2 TLSv1.3",
      probes: 37,
      ips: 4,
      clients: 3,
      samples: ["Mozilla/5.0 (compatible; ExampleScan/2.0; +https://scanner.example/about)", "ExampleScan/1.9 (+https://scanner.example/about)"],
      paths: ["/.git/config", "/.env"],
      networks: ["Google Cloud"],
    },
  ],
  bait: [
    {
      id: "bait:71aa",
      path: "/.env.staging",
      probes: 19,
      ips: 6,
      target: "Passwords and keys",
      clients: [{ name: "Generic script", n: 12 }, { name: "LeakIX", n: 7 }],
      careful: false,
    },
    {
      id: "bait:0c52",
      path: "/old/",
      probes: 11,
      ips: 4,
      target: "Other",
      clients: [{ name: "Claims to be a browser", n: 8 }, { name: "Generic script", n: 3 }],
      careful: true,
    },
  ],
  research: { month: "2026-12", spentUsd: 1.84, runs: 6, day: "2026-12-20", last: { at: nowMs - 5 * HOUR, status: "done", note: "1 of 3 patterns matched a public tool" }, seen: [] },
};
const way = (bots, avgMs) => ({ bots, avgMs });
const pacingDoc = {
  v: 1,
  at: now - 9 * 3600,
  types: {
    "*": {
      underMs: 4200,
      bots: 212,
      door: { steady: 0.2, under: 0.45, quick: 0.25, long: 0.1 },
      file: { steady: 0.25, under: 0.55, long: 0.2 },
      stats: { door: { steady: way(41, 6100), under: way(96, 9800), quick: way(55, 7400), long: way(20, 3900) }, file: { steady: way(52, 5200), under: way(118, 8100), long: way(42, 4400) } },
      patience: { known: true, cliff: true, sec: 4.2, hangups: 87 },
    },
    LeakIX: {
      underMs: 28000,
      bots: 31,
      door: { steady: 0.1, under: 0.15, quick: 0.1, long: 0.65 },
      file: { steady: 0.15, under: 0.2, long: 0.65 },
      stats: { door: { steady: way(3, 7000), under: way(5, 21000), quick: way(3, 9000), long: way(20, 46000) }, file: { steady: way(5, 7100), under: way(6, 22000), long: way(20, 30400) } },
      patience: { known: true, cliff: false, sec: 28, hangups: 4 },
    },
    "Generic script": {
      underMs: 6000,
      bots: 74,
      door: { steady: 0.3, under: 0.4, quick: 0.2, long: 0.1 },
      file: { steady: 0.3, under: 0.5, long: 0.2 },
      stats: { door: { steady: way(22, 6800), under: way(30, 9100), quick: way(15, 6400), long: way(7, 5200) }, file: { steady: way(22, 6900), under: way(37, 8800), long: way(15, 6100) } },
      patience: { known: true, cliff: true, sec: 6, hangups: 29 },
    },
    Censys: {
      underMs: 2800,
      bots: 18,
      door: { steady: 0.25, under: 0.25, quick: 0.25, long: 0.25 },
      file: { steady: 0.34, under: 0.33, long: 0.33 },
      patience: { known: false, cliff: false, sec: null, hangups: 2 },
    },
  },
  log: [
    { at: now - 9 * 3600, text: "LeakIX: long doors now go to 65% of bots (they stay 46 s on average)." },
    { at: now - 9 * 3600, text: "Everyone else: just under their patience is now 4.2 s, read off 87 hang-ups." },
    { at: now - 33 * 3600, text: "Generic script: quick first doors down to 20% of bots." },
  ],
};
const jobDoc = {
  v: 1,
  day: "2026-12-20",
  step: 3,
  tries: 0,
  log: [
    { at: nowMs - 1 * HOUR, step: "pacing", ok: true, note: "4 kinds of bot updated" },
    { at: nowMs - 2 * HOUR, step: "bait", ok: true, note: "2 suggestions" },
    { at: nowMs - 3 * HOUR, step: "names", ok: true, note: "3 suggestions" },
    { at: nowMs - 21 * HOUR, step: "research", ok: true, note: "1 of 3 patterns matched a public tool" },
  ],
};

const decisionsDoc = {
  v: 1,
  day: "2026-12-20",
  today: { bait: 3, labels: 1 },
  bait: [
    { path: "/actuator/env", target: "Other", at: nowMs - 2 * HOUR, why: "6 addresses asked for it, and only a scanner would." },
    { path: "/server-status", target: "Other", at: nowMs - 2 * HOUR, why: "6 addresses asked for it, and only a scanner would." },
    { path: "/info.php", target: "Other", at: nowMs - 26 * HOUR, why: "9 addresses asked for it, and only a scanner would." },
  ],
  labels: [{ name: "probe.example (own claim)", ua: "probe.example", at: nowMs - 2 * HOUR, why: "5 addresses carry this link in their user agent. It is the bot's own claim." }],
};

// Where learn() reads its documents from: a Map, standing in for the store.
const stored = new Map([
  [KEYS.rules, rulesDoc],
  [KEYS.inbox, inboxDoc],
  [KEYS.pacing, pacingDoc],
  [KEYS.job, jobDoc],
  [KEYS.decisions, decisionsDoc],
]);
const env = {
  LABYRINTH_KV: { get: async (key) => (stored.has(key) ? structuredClone(stored.get(key)) : null) },
  // Present, so the page does not ask for them to be set up. Never used: a
  // page that is only being read sends nothing anywhere.
  CF_ACCOUNT_ID: "preview",
  LABYRINTH_AE_TOKEN: "preview",
  LABYRINTH_MISS_AE: {},
  LABYRINTH_CLAUDE_KEY: "preview",
};

// ---- the pages -------------------------------------------------------------

const rules = normalizeRules(rulesDoc);
const waitingCount = forOwner(inboxDoc, withDecisions(rules, decisionsDoc), { research: true }).total;
const range = "7d";
// Which addresses have a badge.
const marks = new Map([["192.0.2.14", 1], ["198.51.100.77", 2], ["203.0.113.9", 3], ["192.0.2.1", 1], ["203.0.113.2", 2], ["198.51.100.41", 1], ["203.0.113.50", 2]]);
const results = answers(world({ now, days: RANGES[range].days, probes: 420 }), { bucket: RANGES[range].bucket });
// QUIET=1: nobody followed a hint, as on most sites on most days.
if (process.env.QUIET) results.followed = { rows: [] };
const activity = page(
  "Labyrinth",
  heading(session, "/lab", "home", { learn: waitingCount }) +
    render({ key: range, range: RANGES[range], site: "", results }, { base: "/lab", botPage: "/lab/bot", marks, exportBase: "/lab/export", rules, hiding: false, now }),
  { css: REPORT_CSS, script: REPORT_JS, nonce: "preview" }
);

// The page counts what its new bait caught. Answered from here, so that
// drawing a preview still sends nothing anywhere.
globalThis.fetch = async () => Response.json({ data: [{ path: "/actuator/env", n: 41 }, { path: "/server-status", n: 12 }, { path: "/info.php", n: 167 }] });
const learning = await (
  await learn(new Request("https://lab.example.com/learn"), env, { base: "", home: "/", url: new URL("https://lab.example.com/learn?done=saved"), session, token: "preview" })
).text();

const ago = (hours) => now - hours * 3600;
const gangsPage = page(
  "Labyrinth: campaigns",
  heading(session, "/lab", "gangs", { learn: waitingCount }) +
    drawGangs(
      {
        v: 1,
        next: 36,
        at: ago(1),
        gangs: [
          { id: 1, name: "The dotenv crew", first: ago(300), last: ago(2), probes: 184, ms: 2472000, person: true, level: "confirmed", why: ["marker", "list", "tool"], same: 6, within: 400, score: 92, waves: { n: 9, gap: 93600, last: ago(2) }, tools: ["Go probe kit"], providers: ["DigitalOcean", "OVH"], paths: ["/.env", "/.env.production", "/.aws/credentials"], members: { "192.0.2.15": ago(2), "198.51.100.76": ago(5), "203.0.113.8": ago(40), "203.0.113.60": ago(41) } },
          { id: 13, name: "", first: ago(80), last: ago(5), probes: 96, ms: 1120000, level: "likely", why: ["list", "order", "wave"], same: 16, within: 118, score: 71, waves: { n: 4, gap: 86000, last: ago(5) }, tools: ["Generic script"], providers: ["Sample Cloud"], paths: ["/.git/config", "/.svn/entries", "/.hg/dirstate"], members: { "192.0.2.80": ago(5), "192.0.2.14": ago(5), "198.51.100.3": ago(5), "198.51.100.77": ago(5), "203.0.113.9": ago(5), "203.0.113.200": ago(6) } },
          { id: 21, name: "", first: ago(17), last: ago(16), probes: 17, ms: 365000, level: "likely", why: ["spread", "wave", "tool"], same: 16, within: 120, score: 64, waves: { n: 1, gap: 0, last: ago(17) }, tools: ["Claims to be a browser"], providers: ["Example Hosting"], paths: ["/.git/HEAD", "/.git/index", "/.git/config"], members: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`${["192.0.2", "198.51.100", "203.0.113"][i % 3]}.${100 + i}`, ago(16)])) },
          { id: 35, name: "", first: ago(50), last: ago(44), probes: 21, ms: 231000, level: "possible", why: ["rare", "tool"], same: 2, within: 20000, score: 38, waves: { n: 2, gap: 20000, last: ago(44) }, tools: ["Python script"], providers: ["Example Hosting"], paths: ["/wp-config.php.bak", "/credentials.json"], members: { "192.0.2.201": ago(44), "198.51.100.202": ago(50) } },
        ],
        tools: [
          { name: "Nuclei-style fake browser", ua: "", addresses: 9, networks: 8, probes: 61, ms: 512000, last: ago(3) },
          { name: "Python script", ua: "python-requests/2.32.3", addresses: 5, networks: 5, probes: 24, ms: 190000, last: ago(11) },
        ],
      },
      { here: "/lab/campaigns", token: "preview", bot: "/lab/bot", marks }
    ),
  { css: REPORT_CSS + GANGS_CSS, script: REPORT_JS + RENAME_JS, nonce: "preview" }
);
const knownPage = page(
  "Labyrinth: known bots",
  heading(session, "/lab", "known", { learn: waitingCount }) +
    drawKnown({
      at: ago(1),
      bots: [
        { name: "Censys", kind: "Scanning service", about: "Keeps a searchable map of everything on the internet", addresses: 4, probes: 96, ms: 5200000, last: ago(3), ips: { "192.0.2.31": ["real", 1], "192.0.2.32": ["real", 1], "192.0.2.33": ["real", 1], "192.0.2.34": ["real", 1] } },
        { name: "Google", kind: "Search engine", about: "Reads pages for Google search and ads", addresses: 3, probes: 71, ms: 3900000, last: ago(5), ips: { "198.51.100.21": ["real", 1], "203.0.113.50": ["fake", 1], "203.0.113.51": ["fake", 1] } },
        { name: "LeakIX", kind: "Scanning service", about: "Looks for data that was left open, and tells the owner", addresses: 3, probes: 58, ms: 2700000, last: ago(9), ips: { "192.0.2.61": ["real", 1], "192.0.2.62": ["real", 1], "192.0.2.63": ["real", 1] } },
        { name: "OpenAI", kind: "AI crawler", about: "Reads pages for ChatGPT", addresses: 1, probes: 17, ms: 640000, last: ago(20), ips: { "203.0.113.77": ["fake", 1] } },
        { name: "scanner.example", kind: "Gives its own address", about: "", addresses: 2, probes: 12, ms: 410000, last: ago(31), ips: { "198.51.100.90": ["open", 1], "198.51.100.91": ["open", 1] } },
      ],
    }, "/lab/bot", marks),
  { css: REPORT_CSS + KNOWN_CSS, script: REPORT_JS, nonce: "preview" }
);
// One bot: it read a file, talked to the tool server, gave up on a download,
// and came back with what it had found. Then somebody had a look.
const at = (minutes) => now - 2 * 86400 + Math.round(minutes * 60);
const step = (minutes, path, kind, ms, more = {}) => ({ t: at(minutes), ip: "203.0.113.47", path, kind, ms, stayed: 1, site: "example.com", sent: "", lure: 0, flags: 0, token: "", ...more });
const marked = "0123456789abcdef0123";
const steps = [
  step(-9100, "/.git/config", "git", 7000),
  step(-9099, "/.env", "env", 7100, { stayed: 0 }),
  step(-4300, "/backup/", "index", 12000),
  step(0, "/.env", "env", 9000),
  step(0.5, "/mcp", "call", 7000, { sent: "POST|mcp|initialize|call" }),
  step(0.8, "/mcp", "call", 14000, { sent: "POST|mcp|tools/list|call" }),
  step(1.3, "/mcp", "stream", 58000, { sent: "POST|mcp|tools/call run_job|stream" }),
  step(3, "/mcp", "stream", 60000, { sent: "POST|mcp|tools/call job_status|stream", stayed: 0 }),
  step(5, "/backup/site-backup.tar", "big", 118000, { stayed: 0 }),
  step(8, "/backup/site-backup.tar", "big", 117000, { stayed: 0 }),
  step(12, "/wp-login.php", "login", 16000, { sent: "POST|login|login refused|login", lure: 20, flags: 0, token: marked }),
  step(24, "/vault-{t}/", "index", 12000, { lure: 10, flags: 11, token: marked }),
].reverse();
const total = steps.reduce((sum, s) => sum + s.ms, 0);
const client = { ip: "203.0.113.47", tool: "", ua: "python-requests/2.32.3", sig: sig("ab12"), stack: sig("cd34"), asn: "64500", org: "Example Broadband", country: "BR", city: "Sao Paulo", n: steps.length, ms: total, first: steps.at(-1).t, last: steps[0].t };
const { shareMenu, normalizeShares, drawShared, aboutShared, SHARED_CSS } = await import("../src/share.js");
const { TIME_JS: TIME } = await import("../src/shell.js");
const sharePages = { bot: "/lab/bot", share: "/lab/share" };
const whatItIs = () => `<b>ureq (Rust HTTP library)</b>. A small library that programs written in Rust use to fetch web pages. <a href="https://github.com/algesten/ureq" rel="noopener noreferrer">Source</a>`;
const botPage = page(
  "Labyrinth: bot",
  heading(session, "/lab", "bot", { learn: waitingCount }) +
    drawBot(
      { steps, who: [{ ...client, ua: CHROME }, { ...client, n: 3, ua: "Mozilla/5.0 (compatible; +https://example.org/about)" }], did: steps.map((s) => ({ ...s, n: 1 })), totals: { n: steps.length, ms: total, stayed: 8, timed: steps.length, longest: 118000, first: client.first, last: client.last }, origins: [{ token: marked, ip: "198.51.100.9" }], twins: Array.from({ length: 11 }, (_, i) => `198.51.100.${i + 20}`) },
      { ip: "203.0.113.47", whatItIs, ...(process.env.NAMED ? {} : { whatItIs: () => "" }), share: shareMenu({ origin: "https://lab.example.com", pages: sharePages, ip: "203.0.113.47", token: "preview", ...(process.env.SHARED ? { made: true, link: { key: "1dfcd1284365fadccf1a0d0535b412eecc475b5d", at: now, until: now + 7 * 86400 } } : {}) }), inGang: { id: 3, name: "" }, worn: { at: now, since: now - 30 * 86400, ips: { "203.0.113.47": [2, now], "198.51.100.9": [1, now] } }, outside: { on: { shodan: true, abuse: true, sans: true, ipsum: true, tor: true, drop: true }, ipsum: 5, said: { sans: { at: now - 600, reports: 9120, targets: 143, last: now - 86400 },  shodan: { at: now - 600, ports: [22, 80, 3389], tags: ["scanner"], hostnames: [], vulns: 4 }, abuse: { at: now - 600, score: 100, reports: 52, people: 9, usage: "Data Center/Web Hosting/Transit" } } }, hosts: ["203-0-113-47.dsl.example.net"], rules, bot: "/lab/bot", home: "/lab", gangsPage: "/lab/campaigns" }
    ),
  { css: REPORT_CSS + BOT_CSS, script: REPORT_JS, nonce: "preview" }
);
const facts = factsToShare({ steps, who: [{ ...client, ua: CHROME }, { ...client, n: 3, ua: "Mozilla/5.0 (compatible; +https://example.org/about)" }], did: steps.map((s) => ({ ...s, n: 1 })), totals: { n: steps.length, ms: total, first: client.first, last: client.last } }, { ip: client.ip, hosts: ["203-0-113-47.dsl.example.net"], inGang: { id: 3, name: "" }, words: ["mysite"], worn: { at: now, since: now - 30 * 86400, ips: { "203.0.113.47": [2, now], "198.51.100.9": [1, now] } }, outside: { on: { shodan: true, abuse: true, sans: true, ipsum: true, tor: true, drop: true }, ipsum: 5, said: { sans: { at: now - 600, reports: 9120, targets: 143, last: now - 86400 },  shodan: { at: now - 600, ports: [22, 80, 3389], tags: ["scanner"], hostnames: [], vulns: 4 }, abuse: { at: now - 600, score: 100, reports: 52, people: 9, usage: "Data Center/Web Hosting/Transit" } } } });
const shares = normalizeShares({ v: 1, links: [{ key: "5e".repeat(20), at: now, until: now + 7 * 86400, bot: facts }, { key: "7a".repeat(20), at: now - 86400, until: now + 2 * 86400, bot: { ...facts, ip: "198.51.100.9" } }] }, now);
const sharedPage = page(`Labyrinth: ${shares[0].bot.ip}`, drawShared({ ...shares[0], updated: now - 240 }), { css: REPORT_CSS + BOT_CSS + SHARED_CSS, script: TIME, nonce: "preview", about: aboutShared(shares[0]) });
// Settings, and Setup part way through and done.
const { drawSettings, drawSetup, SETTINGS_CSS } = await import("../src/settings.js");
const { setupState } = await import("../src/setup.js");
const { normalizeOptions } = await import("../src/options.js");
const { normalizeAlerts } = await import("../src/alerts.js");
const { dashboardPages } = await import("../src/store.js");
const { sites } = await import("../src/sites.js");
const { TIME_JS } = await import("../src/shell.js");
const pages = dashboardPages("/lab");
const secret = "k".repeat(40);
const whole = { ...env, LABYRINTH_CLAUDE_KEY: secret, LABYRINTH_AE: {}, LABYRINTH_DB: {}, LABYRINTH_DASHBOARD_HOST: "lab.example.com", LABYRINTH_ALLOWED_EMAILS: "owner@example.com", ABUSEIPDB_API_KEY: secret, LABYRINTH_NTFY_TOKEN: secret, LABYRINTH_FEED_KEY: secret };
const stateOf = (env, rows) => setupState(env, { email: session.email, host: "lab.example.com", active: { rows }, switches: { shodan: rows.length > 0 } });
const two = [{ host: "example.com", seen: now }, { host: "shop.example.com", seen: now }];
const seen = { options: normalizeOptions({ ntfy: { on: true, server: "https://ntfy.example.com", topic: "labyrinth-alerts" }, feed: { on: true } }), bots: 2, names: { today: 4, waiting: 3 }, on: { shodan: true, abuse: true, sans: true, ipsum: true, drop: true, tor: true, names: true }, alerts: normalizeAlerts({ day: new Date().toISOString().slice(0, 10), sent: 3, last: Math.floor(Date.now() / 1000) - 7 * 3600, since: 1 }), read: Math.floor(Date.now() / 1000) - 240, asked: 212, state: stateOf(whole, two), shares, sharing: true, origin: "https://lab.example.com" };
const shell = (title, top, body) => page(`Labyrinth: ${title}`, heading({ ...session, ...top }, "/lab", title) + body, { css: REPORT_CSS + SETTINGS_CSS, script: TIME_JS, nonce: "preview" });
const fresh = stateOf({ ...whole, LABYRINTH_AE_TOKEN: "", LABYRINTH_DB: undefined }, []);
stored.set(KEYS.sites, { v: 1, sites: [{ host: "example.com", name: "Main site" }, { host: "shop.example.com", name: "Shop" }] });
const sitesPage = await (await sites(new Request("https://lab.example.com/sites"), { ...env, LABYRINTH_COOKIE_SECRET: secret }, { url: new URL("https://lab.example.com/sites"), base: "/lab", home: "/lab", pages, session, token: "preview" })).text();
const files = {
  "settings.html": shell("settings", {}, drawSettings(whole, seen, { here: pages.settings, token: "preview", pages })),
  "settings-inter.html": shell("settings", { font: "inter" }, drawSettings(whole, { ...seen, options: { ...seen.options, font: "inter" } }, { here: pages.settings, token: "preview", pages })),
  "setup.html": shell("setup", { setup: fresh.left, bare: true }, drawSetup({}, fresh, { pages, host: "lab.example.com" })),
  "setup-done.html": shell("setup", {}, drawSetup(whole, seen.state, { pages, host: "lab.example.com" })),
  "sites.html": sitesPage,
  "bot.html": botPage,
  "shared.html": sharedPage,
  "known.html": knownPage,
  "campaigns.html": gangsPage,
  "activity.html": activity,
  "learning.html": learning,
  "plain-signed-out.html": plain("Signed out. ", `<a href="/lab">Sign in again</a>.`),
  "plain-locked.html": plain("Dashboard locked: no login is set up yet."),
  "plain-error.html": plain("Sign-in failed: token 503. ", `<a href="/lab">Try again</a>.`),
};
await mkdir(out, { recursive: true });
for (const [name, data] of Object.entries(FONTS)) await writeFile(new URL(`${name}.woff2`, out), Buffer.from(data, "base64"));
for (const [name, html] of Object.entries(files)) {
  await writeFile(new URL(name, out), html.replace(/url\([^)]*?(\w+\.woff2)\)/g, "url($1)"));
  console.log(`preview-out/${name}  ${html.length} characters`);
}
