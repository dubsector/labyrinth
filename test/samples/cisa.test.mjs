// CISA's list of holes used in real attacks: how it is read, which attacks match it,
// and what that adds to the score.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cisaDates, datesIn, fetchCisa, holesTried, noteCisa, readList } from "../../src/cisa.js";
import { bot } from "../../src/bot.js";
import { BY_NAME, CVES, explain, judged, holeOf } from "../../src/explain.js";
import { mergeGangs } from "../../src/gangs.js";
import { setSwitch } from "../../src/outside.js";
import { emptyRules } from "../../src/rules.js";
import { score } from "../../src/score.js";
import { dashboardPages, KEYS } from "../../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 7, 17);
const S = NOW / 1000;
const HEAD = "cveID,vendorProject,product,vulnerabilityName,dateAdded,shortDescription,requiredAction,dueDate,knownRansomwareCampaignUse,notes,cwes\n";
const row = (id, day, name = "A, name") => `${id},Maker,Thing,"${name}",${day},"What it is, on 1999-01-01,\nin two lines",Apply it,2030-01-01,Unknown,see CVE-2017-5638,CWE-1\n`;
const many = Array.from({ length: 1200 }, (_, i) => row(`CVE-2001-${10000 + i}`, "2022-01-01")).join("");
const LIST = HEAD + row("CVE-2025-53770", "2025-07-20", 'A ""quoted"" one') + many + row("CVE-2017-9841", "2022-02-15") + row("CVE-2026-140097", "2026-12-11").replaceAll("\n", "\r\n");
const DATES = { "CVE-2025-53770": "2025-07-20", "CVE-2017-9841": "2022-02-15", "CVE-2026-140097": "2026-12-11" };

const kvOf = (docs = {}) => {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, text) => void store.set(key, text) };
};
const envOf = (docs, more) => ({ LABYRINTH_KV: kvOf(docs), ...more });
async function during(work, body = LIST, status = 200) {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    asked.push([String(url), init.body]);
    return new Response(body, { status });
  };
  try {
    return { got: await work(), asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("only the day a known hole was put on the list is read from it", async () => {
  assert.deepEqual(readList(LIST), { dates: DATES, count: 1203 });
  assert.deepEqual(readList(""), { dates: {}, count: 0 });
  assert.deepEqual(readList(`${HEAD}CVE-2017-9841,no day\nCVE-2001-0001,x,2022-01-01,\n`).dates, {});
  const env = envOf();
  const { asked } = await during(() => fetchCisa(env, NOW));
  assert.deepEqual(asked, [["https://www.cisa.gov/sites/default/files/csv/known_exploited_vulnerabilities.csv", undefined]]);
  assert.deepEqual(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.cisa)), { v: 1, at: S, count: 1203, dates: DATES });
});

test("it is fetched twice a day and when there is none, and a broken list replaces nothing", async () => {
  const has = { [KEYS.cisa]: { v: 1, at: S - 3600, count: 1203, dates: DATES } };
  const off = { [KEYS.outside]: { v: 1, cisa: false } };
  const { got, asked } = await during(async () => [await noteCisa(envOf(off), { now: NOW }), await noteCisa(envOf({}, { LABYRINTH_LISTS_OFF: "1" }), { now: NOW }), await noteCisa(envOf(has), { now: NOW + 3600e3 }), await noteCisa(envOf(has), { now: NOW }), await noteCisa(envOf(), { now: NOW + 3600e3 })]);
  const done = "1203 holes on the list, 3 of them known here";
  assert.deepEqual([got, asked.length], [["switched off", "switched off", "not due", done, done], 2]);
  for (const [body, status] of [["", 200], ["<html>".repeat(500), 200], [HEAD + row("CVE-2017-9841", "2022-02-15"), 200], [LIST, 403]]) {
    const env = envOf(has);
    await assert.rejects(during(() => noteCisa(env, { now: NOW }), body, status));
    assert.deepEqual(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.cisa)), has[KEYS.cisa]);
  }
});

test("switched off, or with a list from long ago, it says nothing", async () => {
  const doc = { v: 1, at: S, count: 1203, dates: { ...DATES, "CVE-1999-0001": "2022-01-01", "CVE-2014-6271": "<b>" } };
  assert.deepEqual(datesIn(doc, NOW), DATES);
  for (const bad of [null, "x", {}, { ...doc, dates: null }, { ...doc, at: "x" }, { ...doc, at: S - 31 * 86400 }]) assert.equal(datesIn(bad, NOW), null);
  assert.equal(await cisaDates(envOf({ [KEYS.cisa]: { ...doc, at: Date.now() / 1000 } }), { cisa: false }), null);
  const env = envOf();
  const { got } = await during(() => setSwitch(env, "cisa", true));
  assert.ok(!got && env.LABYRINTH_KV.store.has(KEYS.cisa));
  const { asked } = await during(() => setSwitch(env, "cisa", false));
  assert.equal(asked.length, 0);
});

test("an attack matches the hole it is made for, by its address, its name or what was sent", () => {
  const all = Object.fromEntries(Object.entries(CVES).map(([id, [, day]]) => [id, day]).filter(([, day]) => day));
  const names = (asked, payloads = [], dates = all) => holesTried({ asked, payloads }, dates).map((h) => h.name);
  assert.deepEqual(names([{ path: "/_layouts/15/ToolPane.aspx", last: 5 }, { path: "/_layouts/15/toolpane.aspx/x", last: 9 }]), ["Microsoft SharePoint, CVE-2025-53770"]);
  assert.equal(holesTried({ asked: [{ path: "/_layouts/15/ToolPane.aspx", last: 9 }, { path: "/_layouts/15/ToolPane.aspx", last: 5 }] }, all)[0].last, 9);
  assert.deepEqual(names([{ path: "/", sent: "POST|exploit|break-in React server action|script", last: 5 }]), ["React and Next.js servers, CVE-2025-55182"]);
  assert.deepEqual(names([{ path: "/cgi-bin/x", sent: "GET|exploit|break-in command|script", last: 5 }, { path: "/goform/set", last: 5 }]), []);
  assert.deepEqual(names([], [{ skeleton: 1, ...judged({ kind: "hole", text: "POST /user/register\n\n#post_render=x" }), last: 5 }]), ["Drupal, CVE-2018-7600"]);
  // Two holes share an address: both have to be on the list.
  assert.deepEqual(names([{ path: "/gponform/diag", last: 5 }]), ["Fiber routers with the GPON web page, CVE-2018-10561 or CVE-2018-10562"]);
  assert.deepEqual(names([{ path: "/gponform/diag", last: 5 }], [], { "CVE-2018-10561": "2022-03-31" }), []);
  assert.deepEqual(names([{ path: "/_layouts/15/ToolPane.aspx", last: 5 }], [], null), []);
  assert.equal(holeOf({ path: "/.env" }), null);
  for (const [, cves] of Object.values(BY_NAME)) for (const id of cves) assert.ok(Object.hasOwn(CVES, id), id);
});

test("the Payloads page goes by the list as it is now", () => {
  const sent = { kind: "code", text: "POST /vendor/phpunit/src/Util/PHP/eval-stdin.php" };
  assert.deepEqual([explain(sent).since, explain(sent, { "CVE-2017-9841": "2027-01-02" }).since, explain(sent, {}).since], ["2022-02-15", "2027-01-02", ""]);
});

const rate = (seen, more = {}) => score({ seen: { total: 1, last: S, days: 1, after: [], ...seen }, known: null, gang: null, tor: false, drop: false, abuse: null, shodan: null, ipsum: null, network: "", ...more }, S);
test("a hole on the list adds more than any other, and the most while it is new there", () => {
  const old = { name: "PHPUnit, CVE-2017-9841", since: "2022-02-15", last: S };
  const fresh = { name: "Vite, CVE-2026-140097", since: "2026-12-11", last: S };
  assert.deepEqual([rate({ attack: S }), rate({ attack: S, holes: [] }), rate({ attack: S, holes: [old] }), rate({ attack: S, holes: [old, fresh] })].map((r) => r.score), [70, 70, 78, 86]);
  const { reasons, open } = rate({ attack: S, holes: [old, fresh] });
  assert.deepEqual([reasons.map((r) => r.text), open], [["Tried a hole that attackers took up lately: Vite, CVE-2026-140097, on CISA's list since 2026-12-11"], 86]);
  assert.match(rate({ attack: S, holes: [old] }).reasons[0].text, /^Tried a hole used in real attacks: PHPUnit/);
  // It fades like the rest, and never takes away from another attack.
  const before = { ...fresh, last: S - 20 * 86400 };
  assert.deepEqual([rate({ attack: before.last, holes: [before] }).score, rate({ attack: S, holes: [before] }).score, rate({ attack: 0, holes: [{ ...fresh, last: S - 40 * 86400 }] }).score], [43, 70, 0]);
  assert.equal(rate({ holes: [fresh] }, { known: { name: "Googlebot", verdict: "real", role: "crawler" } }).held, false);
});

test("the bot page, its preview and the campaign say which hole, and nothing without the list", async () => {
  const T = Math.floor(Date.now() / 1000) - 600;
  const open = async (query, on) => {
    const docs = { [KEYS.outside]: { v: 1, cisa: on }, [KEYS.cisa]: { v: 1, at: T, count: 1203, dates: DATES } };
    const step = { t: T, ip: "192.0.2.7", path: "/vendor/phpunit/src/Util/PHP/eval-stdin.php", kind: "exploit", ms: 7000, stayed: 1, site: "a.test", sent: "POST|exploit|break-in PHPUnit|script", lure: 0, flags: 0, token: "" };
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const q = String(init && init.body);
      if (!/^https:\/\/api\.cloudflare\.com\//.test(String(url))) return Response.json({ Status: 0 });
      return Response.json({ data: /AS longest, min/.test(q) ? [{ n: 1, ms: 7000, stayed: 1, timed: 1, longest: 7000, first: T, last: T }] : /AS ua/.test(q) ? [{ ip: "192.0.2.7", tool: "", ua: "curl/8", n: 1, ms: 7000, first: T, last: T }] : /AS stayed, blob9/.test(q) ? [step] : /AS lure/.test(q) ? [{ path: step.path, kind: "exploit", n: 1, ms: 7000, last: T }] : [] });
    };
    try {
      const url = new URL(`https://lab.test/bot${query}`);
      const res = await bot(new Request(url), { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key) => docs[key] || null } }, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "t" });
      const html = await res.text();
      return [Number(/Score (\d+) of 100/.exec(html)[1]), html.includes("PHPUnit, CVE-2017-9841, on CISA")];
    } finally {
      globalThis.fetch = real;
    }
  };
  const [page, peek, off] = [await open("?ip=192.0.2.7", true), await open("?ip=192.0.2.7&peek=1", true), await open("?ip=192.0.2.7", false)];
  assert.deepEqual([page[1], peek, off[1], page[0] > off[0]], [true, page, false, true]);

  const net = (ip) => ({ ip, tool: "", ua: "x", asn: "64500", org: "Example", sig: "a", n: 1, ms: 1, first: S - 60, last: S });
  const paths = (hole) => ["192.0.2.7", "198.51.100.7"].map((ip) => ({ ip, path: "/", kind: "exploit", n: 1, first: S - 60, last: S, ...hole }));
  const campaign = (rows, dates) => mergeGangs(null, [{ ips: ["192.0.2.7", "198.51.100.7"], why: ["list"], level: "possible" }], { nets: [net("192.0.2.7"), net("198.51.100.7")], paths: rows, used: [], dates }, emptyRules(), S).gangs[0].score;
  const at = Object.keys(BY_NAME).indexOf("React server action");
  const react = { "CVE-2025-55182": "2025-12-05" };
  assert.ok(campaign(paths({ [`hole${at}`]: 1 }), react) > campaign(paths({ [`hole${at}`]: 1 }), null));
  assert.equal(campaign(paths({}), react), campaign(paths({}), null));
});
