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
import { live, drawnFrom } from "../src/live.js";
import { accountNav } from "../src/accounts.js";
import { doorTo, drawDoors } from "../src/payloads.js";
import { inWords } from "../src/all-accounts.js";
import { TRAP_VERSION } from "../src/version.js";
import { spotOf } from "../src/distance.js";
import { mkdir, writeFile } from "node:fs/promises";
import { page, plain, heading, views, VIEWS_CSS } from "../src/shell.js";
import { render, RANGES, REPORT_CSS, REPORT_JS } from "../src/report.js";
import { learn } from "../src/learn.js";
import { drawGangs, GANGS_CSS, RENAME_JS } from "../src/gangs.js";
import { drawWay, WAY_CSS } from "../src/way.js";
import { drawTrials, TRIALS_CSS } from "../src/experiments.js";
import { PLACES } from "../src/places.js";
import { decisionOf, drawWanted, WANTED_CSS, WANTED_JS } from "../src/wanted.js";
import { drawKnown, verdictsOf, KNOWN_CSS, SCORES_JS as KNOWN_JS } from "../src/known.js";
import { drawBot, factsToShare, BOT_CSS } from "../src/bot.js";
import { normalizeRules } from "../src/rules.js";
import { forOwner } from "../src/suggest.js";
import { withDecisions } from "../src/decide.js";
import { KEYS } from "../src/store.js";
import { FONTS } from "../src/fonts.js";
import { world, answers, textsRead, trialDocs } from "./fixtures.mjs";
import { TEXTS_CSS } from "../src/text-page.js";

const out = new URL("../preview-out/", import.meta.url);
// THEME=paper, gray or dark draws them in those colors.
const session = { email: "owner@example.com", exp: 9e9, theme: process.env.THEME || "", font: process.env.FONT || "" };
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
      path: "/portal/debug",
      probes: 19,
      caught: 3,
      ips: 6,
      target: "Passwords and keys",
      clients: [{ name: "Generic script", n: 12 }, { name: "LeakIX", n: 7 }],
      careful: false,
    },
    {
      id: "bait:0c52",
      path: "/old/",
      probes: 11,
      caught: 0,
      ips: 4,
      target: "Other",
      clients: [{ name: "Claims to be a browser", n: 8 }, { name: "Generic script", n: 3 }],
      careful: true,
    },
    {
      id: "bait:5e20",
      path: "/frob/setup",
      probes: 14,
      caught: 1,
      ips: 5,
      target: "Other",
      clients: [{ name: "Generic script", n: 14 }],
      careful: false,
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
    { path: "/auth/user/example", target: "Admin logins", at: nowMs - HOUR, why: "Claude's research is highly certain that only scanners ask for it: Frob Shop, admin login route." },
    { path: "/actuator/env", target: "Other", at: nowMs - 2 * HOUR, why: "6 addresses asked for it, and only a scanner would." },
    { path: "/server-status", target: "Other", at: nowMs - 2 * HOUR, why: "6 addresses asked for it, and only a scanner would." },
    { path: "/info.php", target: "Other", at: nowMs - 26 * HOUR, why: "9 addresses asked for it, and only a scanner would." },
  ],
  labels: [{ name: "probe.example (own claim)", ua: "probe.example", at: nowMs - 2 * HOUR, why: "5 addresses carry this link in their user agent. It is the bot's own claim." }],
};

// Where learn() reads its documents from: a Map, standing in for the store.
const stored = new Map([
  [KEYS.rules, rulesDoc],
  [KEYS.sites, { v: 1, sites: [{ host: "company.example", daedalus: 1, names: [] }] }],
  [KEYS.inbox, inboxDoc],
  [KEYS.pacing, pacingDoc],
  [KEYS.job, jobDoc],
  [KEYS.decisions, decisionsDoc],
  [KEYS.looked, { v: 1, paths: { "/frob/setup": { at: nowMs - HOUR, state: "found", goes: "Frob Shop, setup page", what: "The page that sets up a new shop. Scanners look for shops where it was left open.", who: "scanners", sure: "medium", sources: ["https://nvd.nist.gov/vuln/detail/CVE-2020-1"] }, "/old/": { at: nowMs - HOUR, state: "found", goes: "No product, a common folder name", what: "Where people move the last version of a website before they put up a new one. Scanners try it because such a copy is forgotten and never updated.", who: "both", sure: "medium", sources: ["https://owasp.org/www-project-web-security-testing-guide/"] } } }],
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
const results = answers(world({ now, days: RANGES[range].days, probes: 420 }), { bucket: RANGES[range].bucket, earlier: world({ now: now - RANGES[range].days * 86400, days: RANGES[range].days, probes: 300, seed: 9 }) });
// QUIET=1: nobody followed a written hint, as on most sites on most days.
if (process.env.QUIET) results.followed = { rows: results.followed.rows.filter((r) => !(Number(r.flags) & 2)) };
// Made-up attackers: some that work like an AI, and some that only gave the name of one.
const aiSigns = {
  "192.0.2.14": { tool: "agent-like", why: ["agent"], act: "routes", programs: ["a real browser"], prints: 23 },
  "198.51.100.77": { tool: "agent-like", why: ["agent"], act: "password", programs: ["curl", "python-requests"] },
};
const aiRow = (ip, org, n, more) => ({ ip, asn: "64500", org, n, last: now - n * 9, tool: "", ua: "Mozilla/5.0 (X11; Linux x86_64) Chrome/144.0.0.0 Safari/537.36", found: 1, tried: 0, password: 0, hint: 0, ...more });
results.ais = { rows: [
  aiRow("192.0.2.14", "Example Hosting Ltd", 1204, { password: 1, tried: 1 }),
  aiRow("198.51.100.77", "Sample Cloud LLC", 318, { password: 1 }),
  aiRow("203.0.113.47", "Example Broadband", 212, { password: 1, clue: 1, answered: 1, fast: 1 }),
  aiRow("203.0.113.58", "Sample Cloud LLC", 40, { password: 1, clue: 1, answered: 1, slow: 1 }),
  ...[61, 62, 63].map((n) => aiRow(`203.0.113.${n}`, "Example Hosting Ltd", 30, { password: 1, clue: 1 })),
  ...(process.env.QUIET ? [] : [aiRow("2001:db8:7::21", "Example Broadband", 96, { hint: 1 })]),
  ...Array.from({ length: 5 }, (_, i) => aiRow(`2001:db8:5::${i + 1}`, "Sample Cloud LLC", 4, { ua: "ChatGPT-User/1.0" })),
] };
const aiDoc = { v: 2, at: now, bots: [{ name: "Says it's ChatGPT-User", kind: "Sent by a person", role: "", ips: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`2001:db8:5::${i}`, ["fake", now, "", "OpenAI, asked by a person"]])) }] };
// Two more accounts, made up: one that reports, and one that went quiet on an old version.
const others = [
  { id: 1, name: "Second account", sites: ["shop.example.net", "example.net"], daily: 15000, taken: 1284, dropped: 0, gone: 0, heard: Math.floor(Date.now() / 1000) - 40, version: TRAP_VERSION },
  { id: 2, name: "Old project", sites: ["example.org"], daily: 5000, taken: 5000, dropped: 312, gone: 0, heard: Math.floor(Date.now() / 1000) - 5400, version: "0.49.0" },
];
const choosing = { LABYRINTH_ACCOUNT: "all", LABYRINTH_ACCOUNTS: others };
const drawActivity = (choice = "") => page(
  "Labyrinth",
  heading(session, "/lab", "home", { learn: waitingCount }) +
    choice +
    render({ key: range, range: RANGES[range], site: "", results }, { base: "/lab", botPage: "/lab/bot", marks, verdicts: verdictsOf(aiDoc), signs: aiSigns, exportBase: "/lab/export", rules, hiding: false, now }),
  { css: REPORT_CSS, script: REPORT_JS, nonce: "preview" }
);

// The page counts what its new bait caught. Answered from here, so that
// drawing a preview still sends nothing anywhere.
globalThis.fetch = async () => Response.json({ data: [{ path: "/actuator/env", n: 41 }, { path: "/server-status", n: 12 }, { path: "/info.php", n: 167 }] });
const learning = await (
  await learn(new Request("https://lab.example.com/learn"), env, { base: "", home: "/", url: new URL("https://lab.example.com/learn?done=saved"), session, token: "preview" })
).text();

const ago = (hours) => now - hours * 3600;
const gangsPageOf = (env) => page(
  "Labyrinth: campaigns",
  heading(session, "/lab", "gangs", { learn: waitingCount }) +
    views("/lab", "gangs") + accountNav(env, "/lab/campaigns", true) +
    drawGangs(
      {
        v: 1,
        next: 36,
        at: ago(1),
        gangs: [
          { id: 1, in: [0, 1], got: "key", sent: true, day: 84, eve: 46, came: { "192.0.2.15": ago(300), "198.51.100.76": ago(290), "203.0.113.8": ago(60), "203.0.113.60": ago(50) }, name: "The dotenv crew", first: ago(300), last: ago(2), probes: 184, ms: 2472000, person: true, level: "confirmed", why: ["marker", "list", "tool"], same: 6, within: 400, score: 92, waves: { n: 9, gap: 93600, last: ago(2) }, tools: ["Go probe kit"], providers: ["DigitalOcean", "OVH"], paths: ["/.env", "/.env.production", "/.aws/credentials"], members: { "192.0.2.15": ago(2), "198.51.100.76": ago(5), "203.0.113.8": ago(40), "203.0.113.60": ago(41) } },
          { id: 13, in: [1], got: "folder", day: 96, eve: 0, came: {}, name: "", first: ago(20), last: ago(5), probes: 96, ms: 1120000, level: "likely", why: ["list", "order", "wave"], same: 16, within: 118, score: 71, waves: { n: 4, gap: 86000, last: ago(5) }, tools: ["Generic script"], providers: ["Sample Cloud"], paths: ["/.git/config", "/.svn/entries", "/.hg/dirstate"], members: { "192.0.2.80": ago(5), "192.0.2.14": ago(5), "198.51.100.3": ago(5), "198.51.100.77": ago(5), "203.0.113.9": ago(5), "203.0.113.200": ago(6) } },
          { id: 21, in: [0], got: "asked", day: 0, eve: 0, came: {}, name: "", first: ago(200), last: ago(60), probes: 17, ms: 365000, level: "likely", why: ["spread", "wave", "tool"], same: 16, within: 120, score: 64, waves: { n: 1, gap: 0, last: ago(17) }, tools: ["Claims to be a browser"], providers: ["Example Hosting"], paths: ["/.git/HEAD", "/.git/index", "/.git/config"], members: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`${["192.0.2", "198.51.100", "203.0.113"][i % 3]}.${100 + i}`, ago(16)])) },
          { id: 35, in: [0], got: "read", day: 0, eve: 0, came: {}, name: "", first: ago(280), last: ago(200), probes: 21, ms: 231000, level: "possible", why: ["rare", "tool"], same: 2, within: 20000, score: 38, waves: { n: 2, gap: 20000, last: ago(44) }, tools: ["Python script"], providers: ["Example Hosting"], paths: ["/wp-config.php.bak", "/credentials.json"], members: { "192.0.2.201": ago(44), "198.51.100.202": ago(50) } },
        ],
        kits: {
          next: 4,
          list: [
            { id: 1, key: "a", tool: "", like: "a Go program", core: ["/.env", "/.env.production", "/.env.backup", "/.aws/credentials", "/config.json"], members: { "192.0.2.15": ago(2), "198.51.100.76": ago(5), "203.0.113.8": ago(40), "192.0.2.90": ago(70), "198.51.100.91": ago(200) }, days: 9, first: ago(310), last: ago(2) },
            { id: 2, key: "b", tool: "", like: "", core: ["/.git/config", "/.git/HEAD", "/.git/index", "/.svn/entries"], members: { "192.0.2.80": ago(5), "198.51.100.3": ago(5), "203.0.113.9": ago(6), "192.0.2.93": ago(90) }, days: 5, first: ago(200), last: ago(5) },
            { id: 3, key: "c", tool: "", like: "a Python script", core: ["/wp-login.php", "/xmlrpc.php", "/wp-config.php.bak"], members: { "192.0.2.94": ago(98), "198.51.100.95": ago(140), "203.0.113.96": ago(270) }, days: 3, first: ago(270), last: ago(98) },
          ],
        },
        tools: [
          { name: "Nuclei-style fake browser", ua: "", addresses: 9, networks: 8, probes: 61, ms: 512000, last: ago(3) },
          { name: "Python script", ua: "python-requests/2.32.3", addresses: 5, networks: 5, probes: 24, ms: 190000, last: ago(11) },
        ],
      },
      { here: "/lab/campaigns", token: "preview", bot: "/lab/bot", base: "/lab", marks, naming: !env.LABYRINTH_ACCOUNT, accounts: inWords(env), may: env.LABYRINTH_ACCOUNT ? {} : { payloads: true, feed: true }, now }
    ),
  { css: REPORT_CSS + GANGS_CSS + VIEWS_CSS, script: REPORT_JS + RENAME_JS, nonce: "preview" }
);
const tries = trialDocs(now, PLACES);
const mazePage = page(
  "Labyrinth: through the maze",
  heading(session, "/lab", "learn", { learn: waitingCount }) +
    views("/lab", "way") +
    drawWay(
      {
        v: 1, at: ago(1), since: ago(14 * 24), seen: 312, shown: 118, used: 61, depth: [96, 48, 17], back: 31, lost: 21960000, deepest: { n: 9, at: ago(46), gang: 1, name: "The dotenv crew" },
        parts: [
          ["website", 214, 121, 41, null], ["files", 187, 96, 41, 49], ["api", 61, 38, 96, 7], ["signin", 58, 30, 24, 2], ["old", 44, 19, 52, 6], ["docs", 41, 29, 9, null], ["line", 38, 22, 312, null], ["ask", 22, 5, 405, null], ["shell", 24, 6, 148, 1],
          ["renew", 21, 9, 228, 3], ["cloud", 12, 5, 87, 2], ["vite", 9, 3, 64, 1], ["circle", 7, 4, 190, 2], ["import", 3, 0, 31, null], ["assist", 0, 0, 0, 0],
        ].map(([id, v, on, each, keys]) => ({ id, v, on, ms: v * each * 1000, keys })),
        stops: [["Files", 24], ["Approval by a colleague: question 1 of 5", 13], ["Waiting line: first look", 11], ["Key that runs out: the key ran out", 10], ["Command line: first command", 8], ["API: asked for a key", 6], ["Circle of keys: door 2", 3]].map(([what, n]) => ({ what, n })),
        ways: [
          { way: ["files", "api", "line"], n: 22, ms: 449000, who: "Kit 1, looks like a Go program" }, { way: ["files", "old", "shell"], n: 19, ms: 241000, who: "Claims to be a browser" }, { way: ["files", "api", "renew"], n: 17, ms: 365000, who: "Python script" },
          { way: ["vite", "cloud"], n: 5, ms: 151000, who: "Kit 4 · Break-in attempts" }, { way: ["files", "api", "line", "ask", "circle"], n: 4, ms: 1532000, who: "The dotenv crew" },
        ],
      },
      { bot: "/lab/bot", board: tries.board }
    ),
  { css: REPORT_CSS + VIEWS_CSS + WAY_CSS, script: REPORT_JS, nonce: "preview" }
);
const trialsPage = page(
  "Labyrinth: experiments",
  heading(session, "/lab", "learn", { learn: waitingCount }) +
    views("/lab", "trials") +
    drawTrials({ board: tries.board, plan: tries.plan, log: tries.log, months: ["2026-12", "2026-11"], texts: textsRead(now) }, { here: "/lab/learn/experiments", token: "preview", owner: true, exportAt: "/lab/export", settings: "/lab/settings" }) +
    `<div id="tip" hidden></div>`,
  { css: REPORT_CSS + VIEWS_CSS + TRIALS_CSS + TEXTS_CSS, script: REPORT_JS, nonce: "preview" }
);
const wantedPage = (() => {
  const gang = (id, name, addresses) => ({ id: `campaign-${id}`, gang: id, name, addresses });
  const lone = (ip, ...from) => ({ id: ip, ip, from });
  const entries = [
    [gang(1, "The dotenv crew", 4), 94, ["Used 3 planted keys, one of them shown to another address", "Got through 9 modules of the maze", "Typed 31 commands on the old server", "Came back on 6 days"], 2472000, 2],
    [lone("203.0.113.47", "Example Broadband", "BR"), 88, ["Sent 3 kinds of break-in attempts, such as Vite", "Used a planted key", "Came back on 4 days", "A person probably looked too"], 1310000, 5],
    [gang(20, "The Underslept Geese", 6), 81, ["Used 2 planted keys", "Got through 5 modules of the maze", "Came back on 3 days"], 1120000, 28],
    [lone("198.51.100.9", "Sample Cloud", "NL"), 74, ["Put 4 addresses of its own into the import box", "Used a planted key"], 890000, 30],
    [gang(35, "The Damp Interns", 11), 69, ["Sent a break-in attempt: React server action", "Used a planted key"], 655000, 6],
    [lone("192.0.2.201", "Example Hosting", "US"), 61, ["Used a planted key that another address was shown", "Got through 3 modules of the maze"], 2010000, 75],
    [gang(13, "The Grumpy Pickles", 17), 55, ["Came back on 9 days", "Got through 3 modules of the maze"], 365000, 50],
    [lone("198.51.100.202", "Another Host", "DE"), 52, ["Sent a break-in attempt: PHPUnit", "Typed 4 commands on the old server"], 148000, 9],
    [lone("203.0.113.141", "DigitalOcean", "SG"), 47, ["Used a planted key", "Sent 212 requests"], 96000, 100],
    [gang(21, "The Caffeinated Lobsters", 2), 41, ["Got through 6 modules of the maze", "Came back on 4 days"], 231000, 200],
  ].map(([who, danger, reasons, ms, hours]) => ({ ...who, danger, reasons, ms, last: ago(hours) }));
  const week = Math.floor(now / 604800);
  const ids = entries.map((e) => e.id);
  return page(
    "Labyrinth: most wanted",
    heading(session, "/lab", "gangs", { learn: waitingCount }) +
      views("/lab", "wanted") +
      drawWanted(
        {
          v: 1, at: ago(1), list: entries, weeks: [{ week, ids }, { week: week - 1, ids: ["campaign-20", "campaign-7", ids[5], "192.0.2.77", ids[1], ids[3], ids[9], ids[6], ids[8], "198.51.100.31"] }],
          gone: [{ ...gang(7, "The Sleepy Otters", 3), was: 2, at: ago(30), why: "Not seen for 12 days" }, { ...lone("192.0.2.77", "", ""), was: 4, at: ago(50), why: "Others passed it" }, { ...lone("198.51.100.31", "", ""), was: 10, at: ago(70), why: "Turned out to be a known service" }],
        },
        { here: "/lab/campaigns/wanted", token: "preview", bot: "/lab/bot", base: "/lab", may: { feed: true, unwant: true }, now, gangs: { v: 1, next: 40, gangs: entries.filter((e) => e.gang).map((e, i) => ({ id: e.gang, name: e.name, level: "confirmed", why: ["tool"], members: { "192.0.2.1": now, "192.0.2.2": now }, score: 93 - i * 4 })) } }
      ),
    // Nobody answers here, so the scores of single addresses are made up.
    { css: REPORT_CSS + GANGS_CSS + VIEWS_CSS + WANTED_CSS, script: `let made = 97; window.fetch = async () => new Response('<svg class="ring"><text class="n">' + (made -= 6) + "</text></svg>");` + WANTED_JS, nonce: "preview" }
  );
})();
// Reports for hosting companies, with the first one open.
const reportsPage = await (async () => {
  const { drawReports, REPORTS_CSS, REPORTS_SCRIPT } = await import("../src/reports.js");
  const ago = (hours) => Math.round(now - hours * 3600);
  const env = ["/.env", "/.env.local", "/.env.production", "/.env.backup", "/backend/.env", "/.git/config", "/.aws/credentials", "/config.json", "/phpinfo.php"];
  const bot = (ip, host, n, hours, paths) => ({ ip, host, n, first: ago(hours) - 540, last: ago(hours), paths });
  const found = {
    companies: 1,
    bots: [bot("192.0.2.14", "Google Cloud", 50, 2, env), bot("198.51.100.23", "Microsoft Azure", 77, 7, ["/.git/config", "/wp-config.php", "/backup.sql"]), bot("203.0.113.90", "DigitalOcean", 36, 11, env.slice(0, 5)), bot("192.0.2.201", "Google Cloud", 19, 20, env.slice(5)), bot("203.0.113.8", "AWS", 14, 31, ["/.aws/credentials", "/actuator/env"])],
    sent: [{ ip: "198.51.100.77", host: "Google Cloud", at: ago(50), last: ago(4) }, { ip: "192.0.2.150", host: "AWS", at: ago(75), last: ago(80) }],
  };
  return page("Labyrinth: reports", heading(session, "/lab", "gangs", { learn: waitingCount }) + views("/lab", "reports") + drawReports(found, { here: "/lab/campaigns/reports", token: "preview", bot: "/lab/bot" }), { css: REPORT_CSS + GANGS_CSS + VIEWS_CSS + REPORTS_CSS, script: REPORTS_SCRIPT, nonce: "preview" });
})();
// The Live page asks for its bots by itself. Here the answer is written into it.
const livePageOf = async (env) => {
  const at = [["US", "Ashburn", 39, -77, "IAD"], ["DE", "Frankfurt", 50, 9, "FRA"], ["SG", "Singapore", 1, 104, "SIN"], ["BR", "Sao Paulo", -23, -47, "GRU"], ["NL", "Amsterdam", 52, 5, "AMS"], ["IN", "Mumbai", 19, 73, "BOM"]];
  const asked = [["env", "/.env"], ["git", "/.git/config"], ["sql", "/backup/db.sql"], ["login", "/admin/login"], ["html", "/wp-login.php"]];
  const rows = Array.from({ length: 24 }, (_, i) => {
    const [country, city, latitude, longitude, colo] = at[(i * 5) % at.length];
    return { t: Math.floor(Date.now() / 1000) - 20 - i * 4, ip: `192.0.2.${10 + i}`, path: asked[i % 5][1], kind: asked[i % 5][0], asn: 64500 + i, country, city, spot: spotOf({ latitude, longitude, colo }), ms: [70000, 25000, 400, 48000][i % 4], stayed: i % 2 };
  });
  const html = await (await live(null, env, { session, base: "/lab", pages: { liveNew: "/lab/live/new", bot: "/lab/bot", live: "/lab/live" } })).text();
  const said = JSON.stringify({ bots: drawnFrom(rows), hour: { n: 1214, ms: 6720000 } }).replace(/</g, "\\u003c");
  return html.replace("const HAS =", () => `window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ now: Date.now(), ...${said} }) });const HAS =`);
};
const KNOWN_SCORES = Object.fromEntries([...[31, 32, 33, 34, 62, 63].map((n) => [`192.0.2.${n}`, [15, ""]]), ["192.0.2.61", [99, "tried a known attack"]], ["198.51.100.21", [15, ""]], ["203.0.113.50", [98, ""]], ["203.0.113.51", [91, ""]], ["203.0.113.77", [94, ""]], ["198.51.100.90", [41, ""]], ["198.51.100.91", [36, ""]]]);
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
  { css: REPORT_CSS + GANGS_CSS + KNOWN_CSS, script: REPORT_JS + `window.fetch = async () => ({ ok: true, json: async () => (${JSON.stringify({ next: 0, scores: KNOWN_SCORES })}) });` + KNOWN_JS, nonce: "preview" }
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
  step(14, "/login", "login", 900, { sent: "POST|signin|a planted password from elsewhere, clue 1 shown|login" }),
  step(14.1, "/sso/verify", "login", 800, { sent: "POST|signin|both steps done with a planted password from elsewhere, clue 1 right in time, 6 s of 15|login" }),
  step(24, "/vault-{t}/", "index", 12000, { lure: 10, flags: 11, token: marked }),
].reverse();
const total = steps.reduce((sum, s) => sum + s.ms, 0);
const client = { ip: "203.0.113.47", tool: "", ua: "python-requests/2.32.3", sig: sig("ab12"), stack: sig("cd34"), asn: "64500", org: "Example Broadband", country: "BR", city: "Sao Paulo", n: steps.length, ms: total, first: steps.at(-1).t, last: steps[0].t };
const { shareMenu, normalizeShares, cleanCopy, drawShared, aboutShared } = await import("../src/share.js");
const sharePages = { bot: "/lab/bot", share: "/lab/share" };
const whatItIs = () => ({ label: "ureq (Rust HTTP library)", what: "A small library that programs written in Rust use to fetch web pages.", url: "https://github.com/algesten/ureq" });
const seenBot = { steps, holes: [{ name: "Microsoft SharePoint, CVE-2025-53770", since: "2025-07-20", last: now }], who: [{ ...client, ua: CHROME }, { ...client, n: 3, ua: "Mozilla/5.0 (compatible; +https://example.org/about)" }], did: steps.map((s) => ({ ...s, n: 1 })), totals: { n: steps.length, ms: total, stayed: 8, timed: steps.length, longest: 118000, first: client.first, last: client.last }, origins: [{ token: marked, ip: "198.51.100.9" }], twins: Array.from({ length: 11 }, (_, i) => `198.51.100.${i + 20}`) };
const aboutIt = {
  ip: client.ip, whatItIs: process.env.NAMED ? whatItIs : () => null, inGang: { id: 3, name: "" }, rules, hosts: ["203-0-113-47.dsl.example.net"],
  worn: { at: now, since: now - 30 * 86400, ips: { "203.0.113.47": [2, now], "198.51.100.9": [1, now] } },
  outside: { on: { shodan: true, abuse: true, ipsum: true, cisa: true, tor: true, drop: true }, ipsum: 5, said: { shodan: { at: now - 600, ports: [22, 80, 3389], tags: ["scanner"], hostnames: [], vulns: 4 }, abuse: { at: now - 600, score: 100, reports: 52, people: 9, usage: "Data Center/Web Hosting/Transit" } } },
};
const botPage = page(
  "Labyrinth: bot",
  heading(session, "/lab", "bot", { learn: waitingCount }) +
    drawBot(seenBot, { ...aboutIt, share: shareMenu({ origin: "https://lab.example.com", pages: sharePages, ip: client.ip, token: "preview", ...(process.env.SHARED ? { made: true, link: { key: "1dfcd1284365fadccf1a0d0535b412eecc475b5d", at: now, until: now + 7 * 86400 } } : {}) }), bot: "/lab/bot", home: "/lab", gangsPage: "/lab/campaigns" }),
  { css: REPORT_CSS + BOT_CSS, script: REPORT_JS, nonce: "preview" }
);
const shares = normalizeShares({ v: 1, links: [{ key: "5e".repeat(20), at: now, until: now + 7 * 86400, bot: { ip: client.ip } }, { key: "7a".repeat(20), at: now - 86400, until: now + 2 * 86400, bot: { ip: "198.51.100.9" } }] }, now);
const sharedCopy = { updated: now - 240, until: now + 7 * 86400, bot: cleanCopy(factsToShare(seenBot, { ...aboutIt, words: ["mysite"] })) };
const sharedPage = page(`Labyrinth: ${client.ip}`, drawShared(sharedCopy), { css: REPORT_CSS + BOT_CSS, script: REPORT_JS, nonce: "preview", about: aboutShared(sharedCopy) });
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
const seen = { mine: { on: true, count: 2 }, options: normalizeOptions({ ntfy: { on: true, server: "https://ntfy.example.com", topic: "labyrinth-alerts" }, feed: { on: true } }), bots: 2, names: { today: 4, waiting: 3 }, on: { shodan: true, abuse: true, ipsum: true, cisa: true, drop: true, tor: true, names: true }, alerts: normalizeAlerts({ day: new Date().toISOString().slice(0, 10), sent: 3, last: Math.floor(Date.now() / 1000) - 7 * 3600, since: 1 }), read: Math.floor(Date.now() / 1000) - 240, asked: 212, state: stateOf(whole, two), shares, sharing: true, origin: "https://lab.example.com" };
const shell = (title, top, body) => page(`Labyrinth: ${title}`, heading({ ...session, ...top }, "/lab", title) + body, { css: REPORT_CSS + SETTINGS_CSS, script: TIME_JS, nonce: "preview" });
const fresh = stateOf({ ...whole, LABYRINTH_AE_TOKEN: "", LABYRINTH_DB: undefined }, []);
stored.set(KEYS.sites, { v: 1, sites: [{ host: "example.com", name: "Main site" }, { host: "shop.example.com", name: "Shop" }, { host: "firm.example.com", name: "", at: (now - 40000) * 1000, minotaur: true, api: true, daedalus: (now - 38000) * 1000 }] });
const sitesPage = await (await sites(new Request("https://lab.example.com/sites"), { ...env, LABYRINTH_COOKIE_SECRET: secret }, { url: new URL("https://lab.example.com/sites"), base: "/lab", home: "/lab", pages, session, token: "preview" })).text();
// A made-up team, who signed in, and what they changed.
const teamEnv = { ...whole, LABYRINTH_ALLOWED_EMAILS: session.email };
const team = {
  owners: [{ email: session.email, name: "daedalus", seen: nowMs - 2 * HOUR }],
  people: [{ email: "maya@example.com", name: "maya", role: "analyst", by: session.email, added: 1, seen: nowMs - 26 * HOUR }, { email: "sam@example.com", role: "viewer", by: session.email, added: 2, seen: 0 }],
};
const FF = "Firefox on Windows";
const cameIn = [
  [2, session.email, "203.0.113.20", "US", FF, ""], [9, "someone@example.net", "198.51.100.77", "NL", "Chrome on Linux", "list"], [26, "maya@example.com", "2001:db8:4::19", "DE", "Safari on Mac", ""],
  [27, "maya@example.com", "198.51.100.9", "BR", "Chrome on Windows", "other"], [31, session.email, "203.0.113.20", "US", "Safari on iPhone", ""], [52, session.email, "192.0.2.61", "US", FF, ""],
].map(([h, email, ip, country, browser, refused]) => ({ at: now - h * 3600, email, ip, country, browser, refused, fresh: h === 52 ? ["device"] : [] }));
const changed = [
  [2, session.email, "turned the fake API on for example.com"], [3, session.email, "set Claude's limits to $20 a month and $2 a day"], [25, "maya@example.com", "shared a bot's page"], [26, "maya@example.com", "downloaded every probe"],
  [30, session.email, "added sam@example.com as Viewer"], [31, session.email, "added maya@example.com as Analyst"], [50, session.email, "turned Shodan on"],
].map(([h, who, what]) => ({ at: now - h * 3600, who, what }));
// Health: one that keeps failing, one number that fell to nothing, and the rest well.
const { CHECKS, isView } = await import("../src/runs.js");
const { DASHBOARD_VERSION } = await import("../src/version.js");
const SAID = { "known bots": "15 bots, 102 addresses checked", campaigns: "25 campaigns, 212 addresses", "most wanted": "10 of 212 addresses ranked", allowance: "16204 of 100000 requests today", store: "today 21040 of 100000 reads, 212 of 1000 writes; before: 30112 and 341, 28754 and 302, 26980 and 288", cisa: "1867 holes on the list, 48 of them known here", ipsum: "168204 addresses", "outside lookups": "12 looked up, 4 waiting", "the key": "works", maze: "nothing new", "newer version": "this is the newest", history: "saved 2026-12-26: 4579 probes", "hourly run": "bait: 12 paths worth trapping" };
const runOf = (name) => ({ name, began: now - 1500, ended: now - 1500, good: now - 1500 - (CHECKS[name][2] > 1 ? 3600 : 0), bad: 0, state: "good", note: isView(name) ? DASHBOARD_VERSION : SAID[name] || "nothing new", error: "" });
const health = {
  now,
  vault: { vault: true, old: 1840, left: 610, open: 0, plain: 0 },
  runs: new Map(Object.keys(CHECKS).map((name) => [name, name === "most wanted" ? { ...runOf(name), good: now - 7 * 3600, bad: 2, state: "bad", error: "The numbers could not be read: 422, the question is too long" } : name === "raw copy" ? { ...runOf(name), good: 0, state: "off", note: "skipped" } : name === "dangerous site lists" ? { ...runOf(name), good: now - 5400, bad: 1, state: "bad", error: "No answer within 10 seconds" } : runOf(name)])),
  doc: { at: now, levels: { campaigns: [25, 25, 0], known: [15, 15, 0], wanted: [10, 10, 0] }, sites: [{ host: "example.com", day: 412, week: 2660 }, { host: "shop.example.com", day: 96, week: 742 }], open: [{ id: "empty", title: "13 campaigns show 0 probes", about: "Each was here in the last two weeks, so its count is wrong.", since: now - 9000 }] },
};
const settingsPage = (show, role = "owner", asked = 0, env = teamEnv) => page("Labyrinth: settings", heading({ ...session, role, email: role === "owner" ? session.email : "maya@example.com", name: role === "owner" ? "daedalus" : "maya", wrong: show === "health" ? 2 : 0 }, "/lab", "settings") + drawSettings(env, { ...seen, health, accounts: { all: others, learned: new Map([[1, { traps: 14, names: 3, networks: 6, at: Math.floor(Date.now() / 1000) - 5400 }]]), doors: [doorTo({ id: 1, account: 0, name: "" }, { here: "/lab/payloads", token: "preview", quiet: true }), doorTo({ id: 2, account: 1, name: others[0].name }, { here: "/lab/payloads", token: "preview", quiet: true })].join(" "), half: `check1.${"A".repeat(43)}`, vaults: new Map([[1, { address: "https://labyrinth-vault.example.workers.dev", lines: [{ at: Math.floor(Date.now() / 1000) - 620, what: "opened", id: 5, known: true }, { at: Math.floor(Date.now() / 1000) - 640, what: "came", id: 5, known: true }, { at: Math.floor(Date.now() / 1000) - 7000, what: "opened", id: 8, known: false }] }]]) }, where: "lab.example.com/lab", ask: asked, show, role, people: team, changes: changed, called: new Map([[session.email, "daedalus"], ["maya@example.com", "maya"]]), name: role === "owner" ? "daedalus" : "maya", signins: show === "signin" ? cameIn.filter((s) => s.email === (role === "owner" ? session.email : "maya@example.com")) : cameIn, email: role === "owner" ? session.email : "maya@example.com", options: { ...seen.options, theme: session.theme || "system", font: session.font || "follow" } }, { here: pages.settings, token: "preview", pages }), { css: REPORT_CSS + SETTINGS_CSS, script: REPORT_JS, nonce: "preview" });
// History: thirty days of it, busier each week.
const { draw: drawHistory } = await import("../src/history.js");
const dayAt = (i) => new Date((now - (i + 1) * 86400) * 1000).toISOString().slice(0, 10);
const days = Array.from({ length: 30 }, (_, i) => ({ day: dayAt(i), n: 40 + ((i * 37) % 60) + (30 - i) * 3, ms: 900000 + ((i * 53) % 40) * 90000, stayed: 30 + ((i * 17) % 40) }));
const kept = (...rows) => rows.map(([k, n]) => ({ k, n }));
const sumOf = (key) => days.reduce((sum, d) => sum + d[key], 0);
const historyPageOf = (env) => page(
  "Labyrinth: history",
  heading(session, "/lab", "history", { learn: waitingCount }) + accountNav(env, "/lab/history") +
    drawHistory(
      [
        [{ probes: sumOf("n"), ms: sumOf("ms"), stayed: sumOf("stayed"), days: days.length, first: dayAt(29) }],
        days,
        kept(["example.com", 2100], ["shop.example.com", 940]),
        kept(["LeakIX", 820], ["Claims to be a browser", 640], ["Generic script", 510], ["Censys", 260]),
        kept(["Example Cloud", 1240], ["Example Hosting", 700], ["Example Broadband", 310]),
        kept(["US", 1100], ["NL", 620], ["BR", 330]),
        kept(["env", 9200000], ["index", 7100000], ["git", 4300000], ["login", 1200000]),
        [["/.env", 402, 30], ["/.git/config", 288, 29], ["/backup.sql", 61, 14]].map(([path, n, d]) => ({ path, n, days: d, last: dayAt(0) })),
        [["/old-shop/cart", 24, 9], ["/apple-icon.png", 11, 8]].map(([path, n, d]) => ({ path, n, days: d, last: dayAt(1) })),
      ],
      [[{ k: "LeakIX", n: 300, before: 140, ever: 520 }], [{ k: "/portal/debug", n: 9, ips: 4 }]]
    ),
  { css: REPORT_CSS, script: REPORT_JS, nonce: "preview" }
);
const { drawPayloads, groupPayloads, PAYLOADS_CSS } = await import("../src/payloads.js");
const { cleanCopy: payloadCopy } = await import("../src/copy.js");
const { talkOf } = await import("../src/plain.js");
const sentRow = (id, first, last, copy) => {
  const clean = payloadCopy({ id, skeleton: id + 100, same: id + 200, hot: 1, sealed: 2, host: "example.com", ...copy });
  return { ...clean, account: 0, was: 0, first: ago(first), last: ago(last), said: talkOf(clean.talk) };
};
const sentRows = [
  sentRow(5, 40, 3, { kind: "command", outcome: "load", method: "POST", path: "/cgi-bin/luci/;stok=/locale", query: [["form", 7]], fields: ["operation", "country"], length: 71, fetches: [{ host: "192.0.2.200", port: 0, path: "/x.sh", role: "load" }] }),
  sentRow(8, 9, 9, { kind: "guess", outcome: "guess", method: "POST", path: "/wp-login.php", fields: ["log", "pwd"], length: 24, user: "admin", secrets: [{ in: "password", length: 10, mark: "Zk3vQ0xLw9aB" }] }),
  sentRow(9, 30, 6, { kind: "guess", outcome: "guess", method: "POST", path: "/login", fields: ["username", "password"], length: 41, secrets: [{ in: "password", length: 16, mark: "h7Jd2mPq_4tR", plant: { place: 1, weeks: 2 } }] }),
];
const payloadsPage = page(
  "Labyrinth: payloads",
  heading(session, "/lab", "payloads", { learn: waitingCount }) +
    drawDoors([{ id: 5, account: 0, name: "" }], { here: "/lab/payloads", token: "preview" }) +
    drawPayloads(groupPayloads(sentRows, [{ id: 5, ip: "203.0.113.9", n: 3, ms: 91000, last: ago(3) }, { id: 8, ip: "198.51.100.77", n: 12, ms: 240000, last: ago(9) }, { id: 9, ip: "198.51.100.12", n: 1, ms: 8000, last: ago(6) }]), { here: "/lab/payloads", token: "preview", open: true, bot: "/lab/bot", marks }) +
    `<div id="tip" hidden></div>`,
  { css: REPORT_CSS + GANGS_CSS + PAYLOADS_CSS, script: REPORT_JS, nonce: "preview" }
);
// The same with a second account, whose vault is over there.
const otherRows = sentRows.slice(0, 2).map((row, at) => ({ ...row, account: 1, host: "made-up.example", last: row.last - 3000 * (at + 1) }));
const payloadsTwo = page(
  "Labyrinth: payloads",
  heading(session, "/lab", "payloads", { learn: waitingCount }) +
    accountNav(choosing, "/lab/payloads") +
    drawDoors([{ id: 5, account: 0, name: "" }, { id: 5, account: 1, name: "Second account" }], { here: "/lab/payloads", token: "preview" }) +
    drawPayloads(groupPayloads([...sentRows, ...otherRows], [{ id: 5, account: 0, ip: "203.0.113.9", n: 3, ms: 91000, last: ago(3) }, { id: 5, account: 1, ip: "198.51.100.40", n: 7, ms: 64000, last: ago(4) }]), { here: "/lab/payloads", token: "preview", open: true, reads: true, bot: "/lab/bot", marks, others: new Map([[1, { name: "Second account", address: "https://vault.example.dev" }]]) }) +
    `<div id="tip" hidden></div>`,
  { css: REPORT_CSS + GANGS_CSS + PAYLOADS_CSS, script: REPORT_JS, nonce: "preview" }
);
const files = {
  "settings.html": settingsPage("appearance"),
  "settings-health.html": settingsPage("health"),
  "settings-lookups.html": settingsPage("lookups"),
  "settings-claude.html": settingsPage("claude"),
  "activity-accounts.html": drawActivity(accountNav(choosing, "/lab")),
  "settings-accounts.html": settingsPage("accounts"),
  "settings-alerts-accounts.html": settingsPage("alerts", "owner", 0, { ...teamEnv, ...choosing }),
  "settings-accounts-withdraw.html": settingsPage("accounts", "owner", 1),
  "settings-users.html": settingsPage("users"),
  "settings-signins.html": settingsPage("signins"),
  "settings-changes.html": settingsPage("changes"),
  "settings-signin.html": settingsPage("signin"),
  "settings-analyst.html": settingsPage("signin", "analyst"),
  "history.html": historyPageOf({}),
  "history-accounts.html": historyPageOf(choosing),
  "payloads.html": payloadsPage,
  "payloads-accounts.html": payloadsTwo,
  "setup.html": shell("setup", { setup: fresh.left, bare: true }, drawSetup({}, fresh, { pages, host: "lab.example.com" })),
  "setup-done.html": shell("setup", {}, drawSetup(whole, seen.state, { pages, host: "lab.example.com" })),
  "sites.html": sitesPage,
  "bot.html": botPage,
  "shared.html": sharedPage,
  "known.html": knownPage,
  "campaigns.html": gangsPageOf({}),
  "campaigns-accounts.html": gangsPageOf(choosing),
  "maze.html": mazePage,
  "experiments.html": trialsPage,
  "wanted.html": wantedPage,
  "reports.html": reportsPage,
  "live.html": await livePageOf({}),
  "live-accounts.html": await livePageOf(choosing),
  "activity.html": drawActivity(),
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
