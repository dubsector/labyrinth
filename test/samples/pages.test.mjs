// Every page of the dashboard, drawn twice from the same made-up records: once with plain
// letters, once with signs in their places that mean something in a page. Sign by sign the
// two have to be the same, but for each sign written in a form that means nothing. So both
// have the same tags, attributes, styles and scripts, and this finds a sign left as it is
// anywhere, also where it would do no harm yet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { withAccounts } from "../../src/accounts.js";
import { dashboard } from "../../src/dashboard.js";
import { forgetMakers } from "../../src/known.js";
import { forgetLive } from "../../src/live.js";
import { forgetPayloads } from "../../src/payloads.js";
import { COPY_IDS, KEYS, dashboardPages } from "../../src/store.js";

// A sign, and the letter that stands for it in the plain text.
const SIGNS = { '"': "Q", "'": "J", "<": "Z", ">": "X", "&": "V", "`": "K", "\u202e": "U" };
const plainly = (text) => text.replace(/["'<>&`\u202e]/g, (sign) => SIGNS[sign]);
// The last has a line break, in both, as many a value may have none, and the sign nobody
// sees that turns round how the rest is read.
const TEXTS = {
  tag: `ab"c'd><made-up odd="1" even='2'>e</made-up>&f\``,
  ends: `a--><!--b--></script></style></title>"c'&d`,
  unseen: "ab\ncd\u202eef",
};
// How each may be written: as text, in an address, and in a script. "" is left out.
const WRITTEN = {
  Q: ["&quot;", "&#34;", "%22", '\\"', "\\u0022"],
  J: ["&#39;", "&#x27;", "%27", "\\u0027"],
  Z: ["&lt;", "&#60;", "%3C", "\\u003c", ""],
  X: ["&gt;", "&#62;", "%3E", "\\u003e", ""],
  V: ["&amp;", "&#38;", "%26", "\\u0026"],
  // Means nothing in a page, whose every value stands in double quotes.
  K: ["`", "&#96;", "%60"],
  U: ["%E2%80%AE", "\\u202e", " ", ""],
};

const SECRET = "k".repeat(40);
const NOW = Math.floor(Date.UTC(2026, 0, 15, 12) / 1000);
const ip = "192.0.2.1";
const SHARED = "a1".repeat(20);
const NUMBERS = /^(n|ms|t|first|last|probes|ips|requests|stayed|timed|longest|lure|flags|people|hour|day|heldMs|plannedMs)$/;

const cookieFor = (email) => {
  const payload = Buffer.from(JSON.stringify({ email, exp: NOW + 600 })).toString("base64url");
  return `labyrinth_session=${payload}.${createHmac("sha256", SECRET).update(payload).digest("base64url")}`;
};

// Every record the pages read, with the text wherever a scanner's or a person's words go.
function records(text) {
  const at = NOW * 1000;
  const docs = {
    [KEYS.gangs]: { v: 1, at: NOW, gangs: [{ id: 1, name: text, first: NOW - 9, last: NOW, probes: 3, ms: 9, why: ["paths", text], tools: [text], providers: [text], paths: [text], members: { [ip]: NOW, [text]: NOW } }] },
    [KEYS.known]: { v: 1, at: NOW, bots: [{ name: text, kind: text, about: text, addresses: 1, probes: 1, ms: 1, last: NOW, ips: { "192.0.2.2": ["fake", NOW], [text]: ["real", NOW] } }] },
    [KEYS.badges]: { v: 1, at: NOW, ips: { [ip]: [3, NOW], [text]: [3, NOW] } },
    [KEYS.networks]: { v: 1, ips: { [ip]: { asn: text, org: text, country: text } } },
    [KEYS.usage]: { v: 1, at: NOW, day: "2026-01-15", used: 99999, workers: [{ name: text, n: 5 }] },
    [KEYS.flags]: { v: 1, at: NOW, sites: { [text]: { at: NOW, on: ["cloudflare", text] }, "a.test": { at: NOW, on: ["cloudflare"] } } },
    [KEYS.release]: { v: 1, at: NOW, version: text },
    [KEYS.outside]: { v: 1, shodan: true, abuse: true, texts: true, note: true },
    [KEYS.maze]: { v: 1, trials: { v: 1, salt: "a".repeat(32), on: true, texts: true, research: 0.2 } },
    [KEYS.trials]: { v: 1, salt: "a".repeat(32), at: NOW, day: "2026-01-14", places: {}, tiles: {} },
    [KEYS.others]: { v: 1, ips: { [ip]: { shodan: { at: NOW, ports: [22, text], tags: [text], vulns: 1 }, abuse: { at: NOW, score: 5, reports: 2, people: 1, usage: text } } } },
    [KEYS.sites]: { v: 1, sites: [{ host: "a.test", name: text }, { host: text, name: text }, { host: "company.test", name: text, daedalus: NOW }], gone: [text] },
    [KEYS.wanted]: {
      v: 1, at: NOW, weeks: [],
      list: [{ id: "campaign-1", danger: 50, reasons: [text, text], ms: 9, last: NOW, gang: 1, name: text, addresses: 2 }, { id: ip, danger: 40, reasons: [text], ms: 9, last: NOW, ip, from: [text, text] }],
      gone: [{ id: "campaign-2", was: 3, at: NOW, why: text, gang: 2, name: text, addresses: 2 }, { id: "192.0.2.3", was: 4, at: NOW, why: text, ip: "192.0.2.3", from: [text] }],
    },
    [KEYS.way]: { v: 1, at: NOW, since: NOW - 99, seen: 9, shown: 8, used: 7, depth: [6, 5, 4], lost: 9, deepest: { n: 5, at: NOW, gang: 1, name: text }, parts: [{ id: "panel", v: 5, on: 2, ms: 9 }], stops: [{ what: text, n: 3 }], ways: [{ way: ["panel"], n: 2, ms: 9, who: text }] },
    [KEYS.inbox]: { v: 1, labels: [{ id: "l1", name: text, ua: text, why: text, examples: [text], bots: 3, probes: 9, at }], bait: [{ id: "b1", path: `/${text}`, target: text, ips: 9, days: 3, n: 20, why: text, asked: [text], after: text, at }] },
    [KEYS.job]: { v: 1, log: [{ at, step: text, ok: true, note: text }] },
    [KEYS.rules]: { v: 1, labels: [{ name: text, ua: text, at }], bait: [{ path: `/${text}`, target: text, at }], dismissed: [text] },
    [KEYS.pacing]: { v: 1, at, mix: { [text]: 1 } },
    [KEYS.looked]: { v: 1, held: text, paths: { [`/${text}`]: { at, state: "found", goes: text, what: text, who: text, sure: text, sources: ["https://made-up.test/a"] } } },
    [KEYS.news]: { v: 1, at: NOW, rows: [{ name: text, n: 3 }] },
    [KEYS.spend]: { v: 1, day: "2026-01-15", month: "2026-01", kinds: { [text]: { month: 1, day: 1, n: 1, usd: 1 } }, open: [text] },
    [KEYS.names]: { v: 1, day: "2026-01-15", held: text, names: { "made-up": { at, state: "clear", label: text, what: text, url: "https://made-up.test/a" } } },
    [KEYS.unknown]: { v: 1, held: text, seen: { 5: { at, state: "guess", kind: text, goes: text, what: text, sure: text, did: text, cve: text, sources: ["https://made-up.test/a"] } } },
    [KEYS.companies]: { v: 1, companies: { "company.test": { name: text, kind: text, made: NOW, site: "full", checks: { at: NOW, list: text, live: text, dns: text }, contact: text, texts: { headline: text, intro: text } } } },
    [KEYS.reports]: { v: 1, sent: [{ ip: "192.0.2.9", at: NOW - 99, host: "AWS" }] },
    [KEYS.cisa]: { v: 1, at: NOW, count: 1, dates: { [text]: text } },
    [KEYS.alerts]: { v: 1, day: "2026-01-15", sent: 1, last: at, known: [text], wrong: [text], failed: text },
    [KEYS.feed]: { v: 1, at: NOW },
    [KEYS.key]: { v: 1, refused: 0 },
    [KEYS.settings]: { v: 1, font: text, theme: text, ntfy: { on: true, server: "https://made-up.test", topic: "made-up-topic" }, feed: { on: true } },
    [KEYS.health]: { v: 1, at: NOW, levels: {}, sites: [{ host: text, day: 1, week: 2 }], open: [{ id: text, title: text, about: text, since: NOW }] },
    [KEYS.returning]: { v: 1, networks: { "192.0.2": 2, [text]: 3 }, limits: {}, groups: {} },
    [KEYS.shares]: { v: 1, links: [{ key: SHARED, at: NOW, until: NOW + 999, by: "", bot: { ip } }] },
    [KEYS.sharer]: { v: 1, emails: [text] },
    [`${KEYS.shares}/${SHARED}`]: {
      v: 3, updated: NOW, checked: NOW,
      bot: { ip, clients: [text], networks: [text], countries: [text], cities: [text], registered: [text], after: [text], campaign: text, known: { name: text, kind: text, role: text, given: text, verdict: "" }, what: { label: text, what: text, url: `https://made-up.test/${text}` }, totals: { n: 1, first: NOW, last: NOW }, steps: [{ t: NOW, path: text }], panel: { rated: { score: 5, level: text, reasons: [{ from: "Shodan", text, strength: "weak" }] }, hosts: [text] } },
    },
    [KEYS.decisions]: { v: 1, day: "", today: {}, labels: [{ name: text, ua: text, why: text, at }], bait: [{ path: `/${text}`, target: text, why: text, at }] },
  };
  // The same of all accounts together, each entry seen in this one and in the other
  // (all-accounts.js). A campaign has a number of its own there.
  const both = (list, more = (e) => (e.gang ? { gang: COPY_IDS + e.gang } : {})) => list.map((e) => ({ ...e, ...more(e), in: [0, 1] }));
  const [gangs, known, wanted] = [docs[KEYS.gangs], docs[KEYS.known], docs[KEYS.wanted]];
  return {
    ...docs,
    [`${KEYS.gangs}-all`]: { ...gangs, all: [0, 1], gangs: both(gangs.gangs, (g) => ({ id: COPY_IDS + g.id })) },
    [`${KEYS.known}-all`]: { ...known, v: 2, all: [0, 1], bots: both(known.bots) },
    [`${KEYS.wanted}-all`]: { ...wanted, all: [0, 1], list: both(wanted.list), gone: both(wanted.gone) },
  };
}

// The documents that were asked for and are not among the records.
const without = new Set();
function settings(text) {
  const docs = records(text);
  const get = async (key, how) => {
    if (!Object.hasOwn(docs, key)) without.add(key);
    return !docs[key] ? null : how && how.type === "json" ? structuredClone(docs[key]) : JSON.stringify(docs[key]);
  };
  // A payload as the dashboard keeps it: its cleaned copy, with the text in every place.
  const copy = {
    made: 1, hot: 1, kind: "script", outcome: "script", how: text, method: "POST", host: text, path: `/${text}`, query: [[text, 3]], heads: [text], fields: [text], size: 9, length: 900, file: { is: text, print: text }, inner: [text], user: text, wants: text,
    fetches: ["load", "call", "test", "inside", "cloud", "address"].map((role) => ({ host: "made-up.test", port: 0, path: `/${text}`, role })), secrets: [{ in: "password", length: 9, mark: text, shown: text }], talk: { method: text, name: text },
  };
  const sent = (id) => ({ account: 0, id, skeleton: id, was: 0, sealed: 1, first: NOW - 50, last: NOW, kind: "script", copy: JSON.stringify(copy), host: text, port: 1, path: text, ids: "5,7", ip, n: 3, at: NOW });
  const account = { id: 1, name: text, open: "a", version: text, day: "2026-01-15", sites: JSON.stringify([text, "far.test"]), gone: 0, daily: 9, added: NOW, heard: NOW, turn: 1, taken: 1, dropped: 1, probes: 1, misses: 1, calls: 1, asked: 1, recent: "" };
  const team = (query) => {
    if (/FROM signins/.test(query)) return [{ at: NOW, email: text, ip: text, country: text, browser: text, refused: text }];
    if (/FROM changes/.test(query)) return [{ at: NOW, who: text, what: text }];
    if (/FROM people ORDER/.test(query)) return [{ email: text, role: "viewer", added: 1, by: text, seen: NOW * 1000, name: text }];
    if (/FROM accounts\b/.test(query)) return [account];
    if (/email, name FROM people/.test(query)) return [{ email: text, name: text }];
    return /FROM (people|ended)/.test(query) ? [] : null;
  };
  // The saved days, and the log of the experiments, by the names of their columns.
  const saved = { k: text, path: text, day: "2026-01-14", days: 3, n: 5, probes: 5, ms: 9, stayed: 1, last: "2026-01-14", before: 0, ever: 0, ips: 4 };
  const tried = { at: NOW, part: "old", place: "names", what: text, choice: 0, note: text, who: text };
  const line = { day: "2026-01-14", part: "old", place: "note", slot: 1, choice: 1, text, idea: text, written_by: text, checked_by: text, state: "out", counts_from: "2026-01-14", proved: 0, why: text, usd: 1 };
  const week = { week: "2026-01-05", written_by: text, note: JSON.stringify({ headline: text, changed: [text], worth_trying: [text], doubt: text }), names: "{}", unsure: JSON.stringify([text]) };
  const rowsFor = (query) => team(query) || (/FROM (days|groups|paths|missed)\b/.test(query) ? [saved] : /FROM experiment_log\b/.test(query) ? [tried] : /FROM experiment_texts\b/.test(query) ? [line, { ...line, choice: null, state: "failed" }] : /FROM experiment_notes\b/.test(query) ? [week] : /group_concat/.test(query) ? [{ b: 0, n: 1, text: `"${text.replaceAll('"', '""')}"` }] : /FROM experiment_/.test(query) ? [] : null);
  const statement = (query, id = 5) => ({ query, bind: (first) => statement(query, first), all: async () => ({ results: rowsFor(query) || [sent(5), sent(7)] }), first: async () => sent(id), run: async () => ({ meta: {} }) });
  return {
    LABYRINTH_ROLE: "dashboard", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_CLAUDE_KEY: "k",
    LABYRINTH_KV: { get, put: async () => {} },
    LABYRINTH_VAULT: {}, LABYRINTH_VAULT_SHOW: { fetch: async () => new Response(text) },
    LABYRINTH_DB: { prepare: (query) => statement(query), batch: async (all) => all.map(({ query }) => ({ results: rowsFor(query) || [sent(5)] })) },
  };
}

let drawings = 0;
// One page, at one fixed time. Every query is answered with rows made of its own column names.
async function drawn(address, text, numbers, form = null) {
  // Nothing may be left of the drawing before: what is remembered for a minute goes by the
  // name of the dataset too, so each has its own.
  for (const forget of [forgetLive, forgetPayloads, forgetMakers]) forget();
  const env = await withAccounts({ ...settings(text), LABYRINTH_DATASET: `drawing_${++drawings}` });
  const [real, clock] = [globalThis.fetch, Date.now];
  Date.now = () => NOW * 1000;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
    if (!String(url).includes("analytics_engine/sql")) return new Response("{}", { status: 404 });
    const names = [...String(init.body).split(" FROM ")[0].matchAll(/\bAS (\w+)/g)].map((m) => m[1]);
    const row = Object.fromEntries(names.map((name) => [name, numbers && NUMBERS.test(name) ? NOW : numbers && name === "ip" ? ip : text]));
    return Response.json({ data: [row, { ...row }] });
  };
  try {
    const body = form && new URLSearchParams(form).toString();
    const sent = body && { method: "POST", body, headers: { origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } };
    const headers = { cookie: cookieFor(text), ...(sent && sent.headers) };
    const res = await dashboard(new Request(`https://lab.test${address.replaceAll("TEXT", encodeURIComponent(text))}`, { ...sent, headers }), env);
    return { status: res.status, headers: res.headers, body: await res.text() };
  } finally {
    globalThis.fetch = real;
    Date.now = clock;
  }
}

// Two things are new on every page: the mark on its script, and the form's own.
const settled = (html) => html.replace(/(nonce="|name="token" value=")[\w.-]+"/g, '$1"');

// Where the two differ in more than a sign that is written safely, or "" if nowhere.
// `met` counts the signs there were.
function difference(even, odd, met) {
  let j = 0;
  for (let i = 0; i < even.length; i++) {
    if (even[i] === odd[j]) {
      j++;
      continue;
    }
    // Some pages write all of a text small.
    const forms = WRITTEN[even[i].toUpperCase()] || [];
    const rest = odd.slice(j, j + 12).toLowerCase();
    let way = forms.find((form) => rest.startsWith(form.toLowerCase()));
    // In an address a single quote may stay, as every value stands in double ones.
    if (!way && forms === WRITTEN.J && rest[0] === "'" && odd.lastIndexOf("<", j) > odd.lastIndexOf(">", j)) way = "'";
    // The name of a client goes back to the dashboard as it is, or no rule made from it would fit.
    if (!way && forms === WRITTEN.U && rest[0] === "\u202e" && /<input [^<>]*name="ua" value="[^"<>]*$/.test(odd.slice(0, j))) way = "\u202e";
    if (way === undefined) return `...${even.slice(Math.max(0, i - 60), i + 40)}...\n...${odd.slice(Math.max(0, j - 60), j + 40)}...`;
    j += way.length;
    met.n++;
  }
  return j === odd.length ? "" : `more at the end: ${odd.slice(j, j + 80)}`;
}

const unescaped = (value) => value.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
// Every place a page leads to is on the dashboard, at an address with https, or a picture in the page.
const LEADS = /^(\/(?!\/)|[?#]|https:\/\/[a-z0-9.-]+(\/|$)|data:image\/)/;

// What each page is asked for, by its name in dashboardPages(), and how many of the signs
// have to be there at least, over all three texts. TEXT stands for the text.
const SETTINGS = ["appearance", "tables", "signin", "health", "lookups", "claude", "alerts", "sharing", "users", "signins", "changes", "about", "accounts"];
const ASKED = [
  ["home", 3400, "", "?range=30d", "?site=TEXT", "?known=hide", "?only=tool:TEXT", "?only=provider:TEXT", "?account=1", "?account=TEXT"],
  ["home", 1400, "?piece=who", "?piece=who&only=tool:TEXT"],
  ["home", 950, "?piece=latest"],
  ["home", 380, "?piece=busiest"],
  // It asks for its bots by itself, see liveNew. The top of a page alone has 52.
  ["live", 52, ""],
  ["learn", 380, "", "?done=TEXT"],
  ["way", 150, ""],
  ["trials", 1200, "", "?done=TEXT"],
  ["wanted", 2200, "", "?account=home"],
  // Its words all come from lists, so only its top has the text.
  ["reports", 52, ""],
  ["history", 1600, "", "?account=home", "?account=1"],
  ["sites", 850, "", "?done=TEXT", "?add=TEXT", "?sure=a.test", "?sure=TEXT", "?all=a.test", "?all=TEXT", "?look=a.test", "?look=TEXT"],
  ["daedalus", 220, "", "?host=a.test", "?host=company.test", "?host=TEXT", "?host=company.test&do=TEXT"],
  ["gangs", 1080, "", "?done=TEXT", "?account=home"],
  ["payloads", 1850, "", "?campaign=1", "?campaign=TEXT"],
  ["known", 430, "", "?account=home"],
  ["bot", 620, `?ip=${ip}`, `?ip=${ip}&done=TEXT`],
  ["bot", 1500, "?campaign=1", "?gang=1", `?campaign=${COPY_IDS + 1}`, `?gang=${COPY_IDS + 1}`],
  // What shows when the pointer rests on a bot.
  ["bot", 52, `?ip=${ip}&peek=1`],
  ["settings", 1080, ...SETTINGS.map((show) => `?show=${show}`), "?show=accounts&ask=1", "?show=TEXT&done=TEXT"],
  ["setup", 100, ""],
  ["share", 930, `/${SHARED}`],
];
// The files that hold what was sent, or numbers about it, and what they are.
const FILES = [
  ["liveNew", "application/json", "", `?after=${NOW - 60}`],
  ["known", "application/json", "?scores=1"],
  ["payloads", "text/plain", "?sent=5"],
  // Says true, false or null.
  ["sites", "application/json", "?arrived=0123456789abcdef"],
  ["export", "application/x-ndjson", "?what=addresses", "?what=columns", "?what=probes&range=7d", "?what=misses&range=7d&site=a.test"],
  ["export", "text/csv", "?what=experiment-log&month=2026-01&page=1", "?what=experiment-texts&month=2026-01&all=1"],
  ["export", "text/plain", "?what=experiment-note&week=2026-01-05", "?what=experiment-columns"],
  ["feed", "application/x-ndjson", "?what=events", "?what=events&since=1"],
  ["feed", "text/plain", "?what=block", "?what=block&format=nft", "?what=block&campaign=1"],
];
// The records whose words no page shows: they are for the traps, or for the hourly work.
const UNREAD = ["archive", "ended", "ipsum", "lists", "makers", "mine", "seen"];
// Options that are for signing in.
const SIGNING = ["code", "state"];
// The way in and out, and files that are the same for everybody.
const FIXED = ["callback", "logout", "inter", "mono", "app", "icon192", "icon512", "maskable"];
// Not a page: a connection for the Live page (room.test.mjs has what it does).
const DOORS = ["liveRoom"];

// Everything but the text that has to be so on every page.
function faultsOf({ headers, body }) {
  const faults = [];
  for (const [, , lead] of body.matchAll(/<[^>]*?\s(href|src|action|formaction)="([^"]*)"/g)) if (!LEADS.test(unescaped(lead))) faults.push(`leads to ${lead}`);
  const policy = headers.get("content-security-policy") || "";
  for (const part of ["default-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action "]) if (!policy.includes(part)) faults.push(`no ${part} in "${policy}"`);
  if (/script-src[^;]*('unsafe|\*|https?:)/.test(policy)) faults.push(`scripts from elsewhere in "${policy}"`);
  if (headers.get("x-content-type-options") !== "nosniff") faults.push("no nosniff");
  if (headers.get("cache-control") !== "no-store") faults.push("may be kept");
  return faults;
}

for (const [name, least, ...all] of ASKED) {
  test(`${name}${all[0].replace(SHARED, "...")}: signs change nothing but how they are written`, async () => {
    const met = { n: 0 };
    for (const asked of all) {
      for (const [which, text] of Object.entries(TEXTS)) {
        for (const numbers of [false, true]) {
          const address = dashboardPages("/lab")[name] + asked;
          const what = `${address}, ${which}`;
          const [even, odd] = [await drawn(address, plainly(text), numbers), await drawn(address, text, numbers)];
          // A bot without a number of requests.
          const status = asked.endsWith("&peek=1") && !numbers ? 404 : 200;
          assert.deepEqual([even.status, odd.status], [status, status], what);
          assert.equal(difference(settled(even.body), settled(odd.body), met), "", what);
          assert.deepEqual(faultsOf(odd), [], what);
        }
      }
    }
    assert.ok(met.n >= least, `the text did reach the page: ${met.n} signs, not ${least}`);
  });
}

// What a press is for can stand in the address, for a form that does not say it itself.
test("daedalus: what a press is for is taken from the address only without one in the form, and not shown", async () => {
  const page = `${dashboardPages("/lab").daedalus}?host=company.test`;
  const tokenFor = async (text) => /name="token" value="([\w.-]+)"/.exec((await drawn(page, text, true)).body)[1];
  const press = async (act, form, text) => drawn(`${dashboardPages("/lab").daedalus}?do=${act}`, text, true, { token: await tokenFor(text), host: "company.test", ...form });
  const met = { n: 0 };
  for (const [which, text] of Object.entries(TEXTS)) {
    assert.equal(settled((await drawn(`${page}&do=TEXT`, text, true)).body), settled((await drawn(page, text, true)).body), `${which}: an address alone changes nothing`);
    const [even, odd] = [await press("TEXT", {}, plainly(text)), await press("TEXT", {}, text)];
    // There is no such press, so the page comes back and says so.
    assert.deepEqual([even.status, odd.status], [400, 400], which);
    assert.deepEqual(faultsOf(odd), [], which);
    assert.equal(difference(settled(even.body), settled(odd.body), met), "", which);
  }
  // To remove a company somebody has to sign in again, so there it shows which one counted.
  const asksAgain = ({ status, body }) => status === 403 && body.includes(">Sign in again</a>");
  const text = plainly(TEXTS.tag);
  assert.equal(asksAgain(await press("remove", {}, text)), true, "the one in the address");
  assert.equal(asksAgain(await press("remove", { do: "kind" }, text)), false, "the one in the form");
  assert.equal(asksAgain(await press("kind", { do: "remove" }, text)), true, "nobody gets around it with an address");
});

const LINES = /^(#.*|[0-9a-f:.]+(\/\d+)?|(add|flush) (table|set|element) inet labyrinth\b.*|)$/;
for (const [name, type, ...all] of FILES) {
  test(`${name}, as ${type}: can be read, and has a plain name`, async () => {
    for (const asked of all) {
      for (const text of Object.values(TEXTS)) {
        const what = dashboardPages("/lab")[name] + asked;
        const { status, headers, body } = await drawn(what, text, true);
        assert.equal(status, 200, what);
        assert.equal((headers.get("content-type") || "").split(";")[0], type, what);
        assert.equal(headers.get("cache-control"), "no-store", what);
        if (name !== "sites") assert.equal(headers.get("x-content-type-options"), "nosniff", what);
        assert.match(headers.get("content-disposition") || 'attachment; filename="a.txt"', /^attachment; filename="[\w-]+(\.[\w-]+)*"$/, what);
        if (type === "application/json") JSON.parse(body);
        if (type === "application/x-ndjson") for (const line of body.trim().split("\n")) assert.equal(typeof JSON.parse(line), "object", what);
        // A firewall reads these, so no name may begin a line of its own.
        if (name === "feed" && type === "text/plain") for (const line of body.split("\n")) assert.match(line, LINES, what);
      }
    }
  });
}

for (const name of DOORS) {
  test(`${name}: is shut without a session, and says nothing of what it was asked`, async () => {
    const at = dashboardPages("/lab")[name];
    for (const text of Object.values(TEXTS)) {
      const env = await withAccounts(settings(text));
      const res = await dashboard(new Request(`https://lab.test${at}?account=${encodeURIComponent(text)}`, { headers: { upgrade: "websocket", origin: "https://lab.test" } }), env);
      const body = await res.text();
      assert.equal(res.status, 403);
      assert.match(body, /Your session has ended/, "refused, and not sent off to sign in");
      assert.deepEqual(faultsOf({ headers: res.headers, body }), []);
      assert.doesNotMatch(body, /made-up/);
      // Signed in, but not from the Live page.
      const inside = await drawn(`${at}?account=TEXT`, text, true);
      assert.ok([404, 426].includes(inside.status), String(inside.status));
      assert.doesNotMatch(inside.body, /made-up/);
    }
  });
}

// These come last, as the first of them looks at what the pages above have asked for.
test("no record that a page reads is missing here", () => {
  const there = Object.keys(records("a"));
  assert.deepEqual([...without].filter((key) => !there.includes(key)), []);
  assert.deepEqual(Object.values(KEYS).filter((key) => !there.includes(key)).sort(), UNREAD.map((name) => KEYS[name]).sort());
});

test("no page, and nothing that a page can be asked for, is missing here", () => {
  assert.deepEqual([...new Set([...ASKED, ...FILES].map(([name]) => name)), ...FIXED, ...DOORS].sort(), Object.keys(dashboardPages("")).sort());
  const code = (file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), "utf8");
  const own = code("dashboard.js");
  const files = ["dashboard.js", ...new Set([...own.matchAll(/import\("\.\/([\w-]+\.js)"\)/g)].map(([, file]) => file))];
  const read = files.flatMap((file) => [...code(file).matchAll(/\b(?:searchParams|asked|chosen)\.(?:get|has)\("(\w+)"\)/g)].map(([, option]) => option));
  const given = [...ASKED, ...FILES].flat().flatMap((asked) => [...String(asked).matchAll(/[?&](\w+)/g)].map(([, option]) => option));
  assert.ok(read.length > 30, "the options are still read this way");
  assert.deepEqual([...new Set(read)].filter((option) => !given.includes(option) && !SIGNING.includes(option)), []);
});

test("a sign that is left as it is would be found", () => {
  const met = { n: 0 };
  const page = (text) => `<p title="${text}">x</p>`;
  for (const text of Object.values(TEXTS)) assert.equal(difference(page(plainly(text)), page(text.replace(/["'<>&]/g, (sign) => `&#${sign.charCodeAt(0)};`).replace(/\u202e/g, "")), met), "");
  assert.ok(met.n > 20);
  for (const sign of `"<>&\u202e`) assert.notEqual(difference(page(SIGNS[sign]), page(sign), met), "", JSON.stringify(sign));
  assert.notEqual(difference("<p>J</p>", "<p>'</p>", met), "");
  assert.notEqual(difference(page("ab"), `${page("ab")}<b>`, met), "");
});
