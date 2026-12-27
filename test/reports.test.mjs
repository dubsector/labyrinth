// Reports for hosting companies: who is listed, and that the text gives nothing away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS, REPORTS, drawReports, findBots, normalizeReports, readReports, reportText, reports } from "../src/reports.js";
import { mayOpen, mayPress, saidOf } from "../src/people.js";
import { views } from "../src/shell.js";
import { KEYS } from "../src/store.js";

const T = 1798300000;
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const row = (ip, path, n, more = {}) => ({ ip, asn: "396982", ua: BROWSER, site: "a.example", path, n, first: T, last: T + 60, ...more });

test("only bots at the big companies with enough plain requests are listed", () => {
  const rows = [
    row("192.0.2.1", "/.env", 6), row("192.0.2.1", "/.git/config", 6, { last: T + 600.4 }),
    row("192.0.2.2", "/.env", 9),
    row("192.0.2.3", "/.env", 50, { asn: "64500" }),
    row("192.0.2.4", "/.env", 50),
    row("192.0.2.5", "/only/our/trap-mentions-this", 50),
    row("192.0.2.6", "/.env", 50, { ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }),
    row("192.0.2.7", "/.env", 50, { site: "" }),
    row("not an address", "/.env", 50),
  ];
  const found = findBots(rows, new Set(["192.0.2.4"]), (site) => !site);
  assert.deepEqual(found, [{ ip: "192.0.2.1", host: "Google Cloud", n: 12, first: T, last: T + 600, paths: ["/.env", "/.git/config"] }]);
  assert.equal(REPORTS.least, 10);
});

test("a report is about one site, never about several added up", () => {
  const five = ["a", "b", "c", "d", "e"].flatMap((s) => [row("192.0.2.1", "/.env", 1, { site: `${s}.example` }), row("192.0.2.1", "/.git/config", 1, { site: `${s}.example` })]);
  assert.deepEqual(findBots(five, new Set()), []);
  const [one] = findBots([...five, row("192.0.2.1", "/.env", 11, { site: "www.a.example", first: T - 50 }), row("192.0.2.1", "/config.json", 10, { site: "b.example", first: T - 9000 })], new Set());
  assert.deepEqual([one.n, one.first, one.paths], [13, T - 50, ["/.env", "/.git/config"]]);
});

test("the text gives nothing away", () => {
  const text = reportText({ ip: "192.0.2.1", n: 12, first: T, last: T + 600, paths: ["/.env", "/.env.local", "/.git/config"] });
  assert.match(text, /IP address of that machine: 192\.0\.2\.1\nSeen from: 2026-12-26 \d\d:\d\d UTC\n/);
  assert.match(text, /at least 12/);
  const all = [text, ...HOSTS.map((h) => h[3])].join(" ");
  assert.doesNotMatch(all, /labyrinth|trap|decoy|bait|honey|fake|planted|lure|maze|caught|\b(200|404)\b|found|example\b/i);
  assert.ok(reportText({ ip: "192.0.2.1", n: 1, first: T, last: T, paths: Array.from({ length: 40 }, (_, i) => `/${i}`) }).split("\n  /").length <= REPORTS.shown + 1);
});

const company = { v: 1, sites: [{ host: "a.example", name: "" }, { host: "firm.example", name: "", at: 1, minotaur: true, daedalus: 5 }] };
function setup(docs = {}) {
  const store = new Map(Object.entries({ [KEYS.sites]: company, ...docs }).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { store, get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, text) => void store.set(key, String(text)) } };
}
async function withAnswers(answer, work) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(init.body); const data = answer(init.body); return data ? Response.json({ data }) : new Response("no", { status: 500 }); };
  try { return { got: await work(), asked }; } finally { globalThis.fetch = real; }
}
const main = (q) => q.includes("GROUP BY ip, asn");
const been = (q) => q.includes("GROUP BY ip, site LIMIT");
const misses = (q) => been(q) && q.includes("FROM labyrinth_misses");
const two = [row("192.0.2.1", "/.env", 20), row("192.0.2.2", "/.env", 20), row("192.0.2.3", "/.env", 20, { site: "old.firm.example" })];
const ips = async (env, answer) => (await withAnswers(answer, () => readReports(env, T + 900))).got.bots.map((b) => b.ip);

test("sites with a fake company stay out, and so does every bot that was ever on one", async () => {
  const answer = (where) => (q) => (main(q) ? two : where(q) ? [{ ip: "192.0.2.1", site: "a.example", n: 20 }, { ip: "192.0.2.2", site: "mail.firm.example", n: 1 }] : []);
  // Trapped there, or only asked for something that was not there, and at any time.
  assert.deepEqual(await ips(setup(), answer((q) => been(q) && !misses(q))), ["192.0.2.1"]);
  assert.deepEqual(await ips(setup(), answer(misses)), ["192.0.2.1"]);
  const { got, asked } = await withAnswers(answer(misses), () => readReports(setup(), T + 900));
  assert.equal(got.companies, 1);
  for (const part of ["double6 = 0", "blob19 = ''", "double14 = 0", "NOT IN", "- double2 / 1000"]) assert.ok(asked.find(main).includes(part), part);
  assert.ok(asked.filter(been).every((q) => !q.includes("timestamp")));
  assert.doesNotMatch(drawReports(got, { here: "/r", token: "t", bot: "/bot" }), /firm\.example|a\.example/);
  // Taken off the list, or still being made: out as well.
  assert.deepEqual(await ips(setup({ [KEYS.sites]: { v: 1, sites: [], gone: ["firm.example"] } }), answer(misses)), ["192.0.2.1"]);
  assert.deepEqual(await ips(setup({ [KEYS.sites]: { v: 1, sites: [] }, [KEYS.companies]: { v: 1, companies: { "firm.example": {} } } }), answer(misses)), ["192.0.2.1"]);
});

test("what cannot be told apart is not listed at all", async () => {
  const answer = (q) => (main(q) ? two : []);
  for (const broken of ['{"v":1,"sites":[{"host":"firm.exam', "null", { v: 2, sites: [] }, { v: 1, sites: 1 }]) await assert.rejects(ips(setup({ [KEYS.sites]: broken }), answer), JSON.stringify(broken));
  await assert.rejects(ips(setup(), (q) => (misses(q) ? null : answer(q))));
  await assert.rejects(ips(setup(), (q) => (been(q) ? Array.from({ length: REPORTS.rows }, () => ({ ip: "x", site: "a.example" })) : answer(q))));
  await assert.rejects(readReports({ ...setup(), LABYRINTH_KV: { get: async () => { throw new Error("down"); } } }, T));
});

test("one that was sent moves to the other list, and back", async () => {
  const env = setup();
  const now = Math.floor(Date.now() / 1000);
  const answer = (q) => (main(q) ? [row("192.0.2.1", "/.env", 20, { first: now - 900, last: now - 600 })] : been(q) ? [] : [{ ip: "192.0.2.1", last: now + 7200 }]);
  // It is noted even while nothing can be read.
  const press = async (act, ip, host = "AWS") => (await withAnswers(() => null, () => reports(new Request("https://lab.example/campaigns/reports", { method: "POST" }), env, { form: new URLSearchParams({ do: act, ip, host }), session: { email: "o@example.com" }, base: "", token: "t" }))).got;
  const log = console.log;
  console.log = () => {};
  try {
    assert.deepEqual([(await press("sent", "<b>")).status, (await press("sent", "192.0.2.9", "Nobody")).status], [400, 400]);
    const done = await press("sent", "192.0.2.1");
    assert.deepEqual([done.status, done.headers.get("location")], [303, "/campaigns/reports"]);
    const html = await (await withAnswers(answer, () => reports(new Request("https://lab.example/campaigns/reports"), env, { session: { email: "o@example.com" }, base: "", token: "t" }))).got.text();
    assert.match(html, /Nobody right now/);
    assert.match(html, /Seen again/);
    assert.equal((await press("unsent", "192.0.2.1")).status, 303);
  } finally {
    console.log = log;
  }
  assert.deepEqual(JSON.parse(env.LABYRINTH_KV.store.get(KEYS.reports)).sent, []);
  assert.deepEqual(normalizeReports({ sent: [{ ip: "<b>", at: 1, host: "AWS" }, { ip: "192.0.2.1", at: 1, host: "Nobody" }] }).sent, []);
});

test("viewers do not see it, and a press is in the change log", () => {
  assert.deepEqual([mayOpen("viewer", "reports"), mayOpen("analyst", "reports"), mayPress("viewer", "reports", "sent"), mayPress("analyst", "reports", "sent")], [false, true, false, true]);
  assert.ok(!views("", "gangs", "viewer").includes("Reports"));
  assert.ok(views("", "gangs").includes("Reports"));
  assert.equal(saidOf("reports", new URLSearchParams({ do: "sent", ip: "192.0.2.1" })), "reported a bot to its hosting company");
});
