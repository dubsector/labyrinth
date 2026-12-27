// Reports for hosting companies: who is listed, and that the text gives nothing away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS, REPORTS, drawReports, findBots, normalizeReports, readReports, reportText, reports } from "../src/reports.js";
import { mayOpen, mayPress, saidOf } from "../src/people.js";
import { views } from "../src/shell.js";
import { KEYS } from "../src/store.js";

const T = 1798300000;
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const row = (ip, path, n, more = {}) => ({ ip, asn: "396982", ua: BROWSER, path, n, first: T, last: T + 60, ...more });

test("only bots at the big companies with enough plain requests are listed", () => {
  const rows = [
    row("192.0.2.1", "/.env", 6), row("192.0.2.1", "/.git/config", 6, { last: T + 600 }),
    row("192.0.2.2", "/.env", 9),
    row("192.0.2.3", "/.env", 50, { asn: "64500" }),
    row("192.0.2.4", "/.env", 50),
    row("192.0.2.5", "/only/our/trap-mentions-this", 50),
    row("192.0.2.6", "/.env", 50, { ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }),
    row("not an address", "/.env", 50),
  ];
  const found = findBots(rows, new Set(["192.0.2.4"]));
  assert.deepEqual(found, [{ ip: "192.0.2.1", host: "Google Cloud", n: 12, first: T, last: T + 600, paths: ["/.env", "/.git/config"] }]);
  assert.equal(REPORTS.least, 10);
});

test("the text gives nothing away", () => {
  const text = reportText({ ip: "192.0.2.1", n: 12, first: T, last: T + 600, paths: ["/.env", "/.env.local", "/.git/config"] });
  assert.match(text, /Source address: 192\.0\.2\.1\nFirst request: 2026-12-26 \d\d:\d\d UTC\n/);
  assert.match(text, /at least 12/);
  const all = [text, ...HOSTS.map((h) => h[3])].join(" ");
  assert.doesNotMatch(all, /labyrinth|trap|decoy|bait|honey|fake|planted|lure|maze|caught|\b(200|404)\b|found/i);
  assert.ok(reportText({ ip: "192.0.2.1", n: 1, first: T, last: T, paths: Array.from({ length: 40 }, (_, i) => `/${i}`) }).split("\n  /").length <= REPORTS.shown + 1);
});

const company = { v: 1, sites: [{ host: "a.example", name: "" }, { host: "firm.example", name: "", at: 1, minotaur: true, daedalus: 5 }] };
function setup(docs = {}) {
  const store = new Map(Object.entries({ [KEYS.sites]: company, ...docs }).map(([k, v]) => [k, JSON.stringify(v)]));
  return { CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { store, get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, text) => void store.set(key, String(text)) } };
}
async function withAnswers(answer, work) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(init.body); const data = answer(init.body); return data ? Response.json({ data }) : new Response("no", { status: 500 }); };
  try { return { got: await work(), asked }; } finally { globalThis.fetch = real; }
}
const main = (q) => q.includes("GROUP BY ip, asn");
const there = (q) => q.includes("count() AS n");

test("sites with a fake company stay out, and so does every bot that was on one", async () => {
  const env = setup();
  const answer = (q) => (main(q) ? [row("192.0.2.1", "/.env", 20), row("192.0.2.2", "/.env", 20)] : there(q) ? [{ ip: "192.0.2.2", n: 3 }] : []);
  const { got, asked } = await withAnswers(answer, () => readReports(env, T + 900));
  assert.deepEqual([got.bots.map((b) => b.ip), got.companies], [["192.0.2.1"], 1]);
  const q = asked.find(main);
  for (const part of ["AND NOT (blob9 = 'firm.example' OR blob9 LIKE '%.firm.example')", "double6 = 0", "blob19 = ''", "double14 = 0", "NOT IN"]) assert.ok(q.includes(part), part);
  assert.doesNotMatch(drawReports(got, { here: "/r", token: "t", bot: "/bot" }), /firm\.example|a\.example/);
  // What cannot be told apart is not listed at all.
  await assert.rejects(withAnswers((q) => (there(q) ? null : answer(q)), () => readReports(env, T + 900)));
  await assert.rejects(withAnswers((q) => (there(q) ? Array.from({ length: REPORTS.rows }, () => ({ ip: "x" })) : answer(q)), () => readReports(env, T + 900)));
  await assert.rejects(readReports({ ...env, LABYRINTH_KV: { get: async () => { throw new Error("down"); } } }, T));
});

test("one that was sent moves to the other list, and back", async () => {
  const env = setup();
  const now = Math.floor(Date.now() / 1000);
  const answer = (q) => (main(q) ? [row("192.0.2.1", "/.env", 20, { first: now - 900, last: now - 600 })] : there(q) ? [] : [{ ip: "192.0.2.1", last: now + 7200 }]);
  const press = async (act, ip) => (await withAnswers(answer, () => reports(new Request("https://lab.example/campaigns/reports", { method: "POST" }), env, { form: new URLSearchParams({ do: act, ip }), session: { email: "o@example.com" }, base: "", token: "t" }))).got;
  assert.equal((await press("sent", "192.0.2.9")).status, 400);
  const done = await press("sent", "192.0.2.1");
  assert.deepEqual([done.status, done.headers.get("location")], [303, "/campaigns/reports"]);
  const html = await (await withAnswers(answer, () => reports(new Request("https://lab.example/campaigns/reports"), env, { session: { email: "o@example.com" }, base: "", token: "t" }))).got.text();
  assert.match(html, /Nobody right now/);
  assert.match(html, /Seen again/);
  assert.equal((await press("unsent", "192.0.2.1")).status, 303);
  assert.deepEqual(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.reports)).sent, []);
  assert.deepEqual(normalizeReports({ sent: [{ ip: "<b>", at: 1, host: "AWS" }, { ip: "192.0.2.1", at: 1, host: "Nobody" }] }).sent, []);
});

test("viewers do not see it, and a press is in the change log", () => {
  assert.deepEqual([mayOpen("viewer", "reports"), mayOpen("analyst", "reports"), mayPress("viewer", "reports", "sent"), mayPress("analyst", "reports", "sent")], [false, true, false, true]);
  assert.ok(!views("", "gangs", "viewer").includes("Reports"));
  assert.ok(views("", "gangs").includes("Reports"));
  assert.equal(saidOf("reports", new URLSearchParams({ do: "sent", ip: "192.0.2.1" })), "reported a bot to its hosting company");
});
