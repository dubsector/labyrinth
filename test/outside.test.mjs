// Asking others about a bot: off by default, few, never the owner's address,
// and never in anything that leaves the dashboard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { lookUp, noteOutside, normalizeOutside, setSwitch, switchesOf, OUTSIDE_LIMITS } from "../src/outside.js";
import { bot } from "../src/bot.js";
import { settings } from "../src/settings.js";
import { dashboardPages, KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 16, 17);
const S = NOW / 1000;
const EVIL = '"><img src=x>';
const abuse = { abuseConfidenceScore: 100, totalReports: 52, numDistinctUsers: 9, lastReportedAt: "2026-12-25T10:00:00+00:00", usageType: `Data Center ${EVIL}` };
const shodan = { ports: [22, 80, "x", 99999], tags: ["scanner", EVIL], hostnames: ["a.example", EVIL], vulns: ["CVE-1", "CVE-2"] };

function kvOf(docs) {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, text) => void store.set(key, text) };
}

async function run({ press = null, on = {}, others = null, ips = ["192.0.2.7"], now = NOW, down = "", page = "", env: more = {} } = {}) {
  const kv = kvOf({ [KEYS.outside]: { v: 1, ...on }, ...(others ? { [KEYS.others]: others } : {}) });
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const { host } = new URL(url);
    if (host === "api.cloudflare.com") {
      const one = /index1 = '([^']+)'/.exec(init.body);
      return Response.json({ data: ips.filter((ip) => !one || ip === one[1]).map((ip) => ({ ip, n: 5 })) });
    }
    asked.push([host, String(url), init.headers]);
    if (host === page) return new Response("<!doctype html><p>SECRET");
    if (host === down) return new Response("SECRET", { status: 429 });
    return Response.json(host === "api.abuseipdb.com" ? { data: abuse } : shodan);
  };
  try {
    const said = await (press ? (env, how) => lookUp(env, { ...how, ...press }) : noteOutside)({ CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_IGNORE_IPS: "192.0.2.200", ABUSEIPDB_API_KEY: "SECRET", LABYRINTH_KV: kv, ...more }, { now });
    return { said, asked, saved: kv.store.has(KEYS.others) ? JSON.parse(kv.store.get(KEYS.others)) : null };
  } finally {
    globalThis.fetch = real;
  }
}

// What is on until somebody says otherwise: the lists of old, and the names.
const OFF = { shodan: false, abuse: false, ipsum: false, drop: true, tor: true, cisa: true, names: true, unknown: false, paths: true, texts: false, note: false };

test("a key alone asks nobody anything", async () => {
  const { said, asked, saved } = await run();
  assert.deepEqual([said, asked.length, saved], ["switched off", 0, null]);
  assert.deepEqual(switchesOf(null), OFF);
  assert.deepEqual(switchesOf({ abuse: "yes", ipsum: 1 }), OFF);
  assert.deepEqual(switchesOf({ tor: false }, { LABYRINTH_LISTS_OFF: "1" }), { ...OFF, tor: false, drop: false, cisa: false });
});

test("each service is asked only when it is on, and the key goes in no address", async () => {
  const one = await run({ on: { shodan: true } });
  assert.deepEqual(one.asked.map(([host]) => host), ["internetdb.shodan.io"]);
  assert.deepEqual(one.saved.ips["192.0.2.7"], { shodan: { at: S, ports: [22, 80], tags: ["scanner"], hostnames: ["a.example"], vulns: 2 } });
  const both = await run({ on: { shodan: true, abuse: true } });
  assert.equal(both.asked.length, 2);
  assert.ok(both.asked.every(([, url]) => !url.includes("SECRET")));
  assert.ok(!JSON.stringify(both.asked.find(([host]) => host.includes("shodan"))).includes("SECRET"));
  assert.deepEqual([both.saved.ips["192.0.2.7"].abuse.score, both.saved.ips["192.0.2.7"].abuse.reports], [100, 52]);
  assert.equal((await run({ on: { abuse: true }, env: { ABUSEIPDB_API_KEY: "" } })).asked.length, 0);
});

test("a few at a time, never the owner's address, never what is no address", async () => {
  const many = Array.from({ length: 40 }, (_, i) => `198.51.100.${i + 1}`);
  const { asked } = await run({ on: { shodan: true }, ips: ["192.0.2.200", "labyrinth-check", "1.2.3", "x/../y", ...many] });
  assert.equal(asked.length, OUTSIDE_LIMITS.perRun[1]);
  assert.ok(asked.every(([, url]) => /\/198\.51\.100\.\d+$/.test(url)));
  for (const hour of [17, 18]) assert.equal((await run({ on: { shodan: true }, ips: many, now: Date.UTC(2026, 11, 25, hour, 17) })).asked.length, OUTSIDE_LIMITS.perRun[hour % 3]);
});

test("answers are kept for days, not asked for twice, and dropped when switched off", async () => {
  const others = { v: 1, ips: { "192.0.2.7": { shodan: { at: S, ports: [22] }, abuse: { at: S - 2 * 86400, score: 0, reports: 0 } } } };
  assert.equal((await run({ on: { shodan: true, abuse: true }, others })).asked.length, 0);
  const later = await run({ on: { shodan: true, abuse: true }, others, now: NOW + 29 * 86400000 });
  assert.deepEqual(later.asked.map(([host]) => host), ["api.abuseipdb.com"]);
  assert.deepEqual(Object.keys((await run({ on: { shodan: true }, others })).saved.ips["192.0.2.7"]), ["shodan"]);
  assert.deepEqual((await run({ others })).saved.ips, {});
});

test("a service that refuses is said so, without its words", async () => {
  const { said, saved } = await run({ on: { shodan: true, abuse: true }, down: "api.abuseipdb.com" });
  assert.match(said, /1 addresses looked up; AbuseIPDB has had enough questions for now/);
  assert.ok(!said.includes("SECRET"));
  assert.deepEqual(Object.keys(saved.ips["192.0.2.7"]), ["shodan"]);
});

test("a web page instead of an answer is no answer, and stays waiting", async () => {
  const { said, saved } = await run({ on: { shodan: true, abuse: true }, page: "internetdb.shodan.io" });
  assert.match(said, /Shodan did not answer properly$/);
  assert.deepEqual(Object.keys(saved.ips["192.0.2.7"]), ["abuse"]);
});

test("damaged documents are read as nothing", () => {
  for (const doc of [null, 7, { ips: [] }, { ips: { "<b>": { shodan: { at: S } }, "192.0.2.1": 4, "192.0.2.2": { abuse: "x" } } }]) assert.deepEqual(normalizeOutside(doc, NOW).ips, {});
});

test("the bot page shows what was said, as text", async () => {
  const at = Math.floor(Date.now() / 1000) - 60;
  const open = async (docs) => {
    const real = globalThis.fetch;
    const row = { t: at, ip: "192.0.2.7", path: "/.env", kind: "env", ms: 7000, stayed: 1, site: "a.test", sent: "", lure: 0, flags: 0, token: "", tool: "", ua: "curl/8", sig: "", stack: "", asn: "1", org: "X", country: "DE", city: "", n: 3, first: at, last: at, timed: 1, longest: 7000 };
    globalThis.fetch = async (url) => Response.json(new URL(url).host === "api.cloudflare.com" ? { data: [row] } : { Status: 0 });
    try {
      const url = new URL("https://lab.test/bot?ip=192.0.2.7");
      const res = await bot(new Request(url), { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key) => docs[key] || null } }, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "t" });
      return await res.text();
    } finally {
      globalThis.fetch = real;
    }
  };
  const others = { v: 1, ips: { "192.0.2.7": { shodan: { ...shodan, at }, abuse: { at, score: 100, reports: 52, people: 9, usage: `Data ${EVIL}` } } } };
  const html = await open({ [KEYS.outside]: { shodan: true, abuse: true }, [KEYS.others]: others });
  for (const part of ["9 people reported it 52 times in 30 days", "Known attacker", "Remote login (SSH)", "known to scan the internet", "https://www.abuseipdb.com/check/192.0.2.7", "2 known holes"]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes("<img"));
  assert.match(await open({ [KEYS.outside]: { abuse: true } }), /not looked up yet/i);
  const off = await open({ [KEYS.others]: others });
  assert.ok(!off.includes("reported it") && !off.includes("Runs</h3>"));
});

test("the switch saves its own document, and AbuseIPDB waits for a key", async () => {
  const press = async (fields, env = {}) => {
    const kv = kvOf({ [KEYS.sites]: { v: 1, sites: [] } });
    const url = new URL("https://lab.test/settings");
    const res = await settings(new Request(url), { LABYRINTH_KV: kv, LABYRINTH_COOKIE_SECRET: "k".repeat(40), ...env }, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "t", form: new Map(Object.entries({ do: "outside", ...fields })) });
    return { status: res.status, saved: kv.store.has(KEYS.outside) ? JSON.parse(kv.store.get(KEYS.outside)) : null, sites: kv.store.get(KEYS.sites) };
  };
  const on = await press({ what: "shodan", on: "1" });
  assert.deepEqual([on.status, on.saved, on.sites], [303, { v: 1, ...OFF, shodan: true }, '{"v":1,"sites":[]}']);
  assert.deepEqual([(await press({ what: "abuse", on: "1" })).saved, (await press({ what: "__proto__", on: "1" })).saved], [null, null]);
  assert.equal((await press({ what: "abuse", on: "1" }, { ABUSEIPDB_API_KEY: "k" })).saved.abuse, true);
});

test("only the bot page and the hourly run touch the answers", async () => {
  const src = new URL("../src/", import.meta.url);
  const users = [];
  for (const file of await readdir(src)) if (/KEYS\.others/.test(await readFile(new URL(file, src), "utf8"))) users.push(file);
  // mine.js only takes the owner's own address out of them.
  assert.deepEqual(users.sort(), ["bot.js", "mine.js", "outside.js"]);
});

test("Look up now: one address, asked again after an hour, and only if it was trapped", async () => {
  const on = { shodan: true, abuse: true };
  const one = await run({ on, press: { only: "192.0.2.7" }, ips: ["192.0.2.7", "192.0.2.8"] });
  assert.deepEqual([one.said.looked, one.asked.length, Object.keys(one.saved.ips)], [1, 2, ["192.0.2.7"]]);
  const had = (ago) => ({ v: 1, ips: { "192.0.2.7": { shodan: { at: S - ago, ports: [22] }, abuse: { at: S - ago, score: 5, reports: 1 } } } });
  assert.equal((await run({ on, others: had(600), press: { only: "192.0.2.7" } })).asked.length, 0, "just looked up");
  assert.equal((await run({ on, others: had(7200), press: { only: "192.0.2.7" } })).asked.length, 2, "the owner wants to know again");
  for (const only of ["198.51.100.1", "192.0.2.200", "x' OR 1=1", "1.2.3", EVIL]) {
    const { said, asked } = await run({ on, press: { only } });
    assert.ok(said.error, only);
    assert.equal(asked.length, 0, only);
  }
  assert.match((await run({ press: { only: "192.0.2.7" } })).said.error, /switched off/);
});

test("Look up now cannot use up the day", async () => {
  const many = Array.from({ length: 60 }, (_, i) => `198.51.100.${i + 1}`);
  const first = await run({ on: { shodan: true }, press: {}, ips: many });
  assert.deepEqual([first.asked.length, first.saved.asked], [OUTSIDE_LIMITS.perPress, OUTSIDE_LIMITS.perPress]);
  const others = (asked, day = "2026-12-25") => ({ v: 1, day, asked, ips: {} });
  assert.equal((await run({ on: { shodan: true }, press: {}, ips: many, others: others(OUTSIDE_LIMITS.perDay - 2) })).asked.length, 2);
  const full = await run({ on: { shodan: true }, press: {}, ips: many, others: others(OUTSIDE_LIMITS.perDay) });
  assert.match(full.said.error, /enough for today/);
  assert.equal(full.asked.length, 0);
  assert.equal((await run({ on: { shodan: true }, press: {}, ips: many, others: others(OUTSIDE_LIMITS.perDay, "2026-12-24") })).asked.length, OUTSIDE_LIMITS.perPress, "a new day");
});

test("the worst that are still about are asked about once a day, and only in the room that is left", async () => {
  const old = S - 2 * 86400;
  const ips = Array.from({ length: 60 }, (_, i) => `198.51.100.${i + 1}`);
  const had = (at) => Object.fromEntries(ips.map((ip, i) => [ip, { abuse: { at, score: i + 1, reports: 3 } }]));
  const asked = async (how) => (await run({ on: { abuse: true }, ips, ...how })).asked.map(([, url]) => new URL(url).searchParams.get("ipAddress"));
  const most = OUTSIDE_LIMITS.perRun[new Date(NOW).getUTCHours() % 3];
  assert.deepEqual(await asked({ others: { v: 1, ips: had(old) } }), ips.slice(-most).reverse());
  assert.deepEqual(await asked({ others: { v: 1, ips: had(S - 3600) } }), []);
  // Those nobody asked about yet come first, and a press of the button asks about them alone.
  assert.ok((await asked({ others: { v: 1, ips: Object.fromEntries(Object.entries(had(old)).slice(10)) } })).every((ip) => ips.indexOf(ip) < 10));
  assert.deepEqual(await asked({ press: {}, others: { v: 1, ips: had(old) } }), []);
  // The ten below the fifty worst are left alone.
  const fresh = had(S - 3600);
  for (const ip of ips.slice(0, 10)) fresh[ip].abuse.at = old;
  assert.deepEqual(await asked({ others: { v: 1, ips: fresh } }), []);
});
