// Campaigns, Known bots and Most wanted of all accounts together, beside those of this one.
// All records in here are harmless and made up.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { KEYS, COPY_IDS, TWICE, isTogether, ofAccount, readShown, readSole, shownKey, withoutIgnored } from "../src/store.js";
import { accountNav } from "../src/accounts.js";
import { allOf, dropCopies, inWords, nameAlike, noteCopies, notYet, seenIn, together } from "../src/all-accounts.js";
import { drawGangs, gangName, normalizeGangs, noteGangs, nickname } from "../src/gangs.js";
import { drawKnown, noteKnown, normalizeKnown } from "../src/known.js";
import { drawWanted, normalizeWanted, noteWanted, wanted } from "../src/wanted.js";
import { withFresh } from "../src/fresh.js";
import { askRuns } from "../src/runs.js";
import { noteHealth } from "../src/health.js";
import { JOBS } from "../src/index.js";
import { DatabaseSync } from "node:sqlite";
import { OTHERS, keepAnother, keepOneDay } from "../src/keep.js";
import { history, sourceOf } from "../src/history.js";
import { SHOWN } from "../src/accounts.js";

const NOW = Date.parse("2027-03-02T10:10:00Z"), at = NOW / 1000;
const kvOf = (docs = {}) => {
  const kv = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { kv, puts: [], reads: [], doc: (key) => JSON.parse(kv.get(key) || "null"), async get(key, how) { this.reads.push(key); return kv.has(key) ? ((how && (how.type || how)) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null; }, async put(key, text) { this.puts.push(key); kv.set(key, text); }, async delete(key) { kv.delete(key); } };
};
const second = { id: 1, name: "<b>Second</b>", sites: ["madeup.test"], gone: 0, added: at - 86400 };
const envOf = (docs, accounts = [second]) => ({ CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: kvOf(docs), ...(accounts ? { LABYRINTH_ACCOUNT: "home", LABYRINTH_ACCOUNTS: accounts } : {}) });

// Visitors, each in an account. Two pairs ask for the same few pages at the same time.
const PAGES = ["/old-page-a", "/old-page-b", "/old-page-c", "/old-page-d", "/old-page-e"];
const HERE = ["192.0.2.1", "198.51.100.1"], THERE = ["203.0.113.1", "198.18.7.1"];
const visits = (ips, account, pages) => ips.flatMap((ip, i) => pages.map((path, k) => ({ ip, account, path, site: "shop.test", last: at - 3600 + 20 * k + i })));
let rows = [];
function answer(query) {
  const only = / AND double10 < 2/.test(query) ? [0] : [...query.matchAll(/floor\(double10 \/ 2\) = (\d+)/g)].map((m) => Number(m[1]));
  const mine = rows.filter((r) => !only.length || only.includes(r.account));
  const ips = [...new Set(mine.map((r) => r.ip))];
  const asked = /index1 IN \(([^)]*)\)/.exec(query);
  const some = ips.filter((ip) => !asked || asked[1].includes(`'${ip}'`));
  const of = (ip) => mine.filter((r) => r.ip === ip);
  const base = (ip) => ({ ip, n: of(ip).length, ms: 1000 * of(ip).length, first: Math.min(...of(ip).map((r) => r.last)), last: Math.max(...of(ip).map((r) => r.last)), day: of(ip).length, both: of(ip).length });
  if (/AS account FROM/.test(query)) return some.flatMap((ip) => [...new Set(of(ip).map((r) => r.account))].map((account) => ({ ip, account })));
  if (/count\(DISTINCT blob12\) AS prints/.test(query)) return [];
  if (/blob3 AS tool, blob4 AS ua, blob5/.test(query)) return some.map((ip) => ({ ...base(ip), tool: "", ua: "MadeUp/1.0", asn: "64500", org: "Made up", sig: "s", stack: "x", names: "n", http: "2", vals: 0 }));
  if (/count\(DISTINCT blob1\) AS paths/.test(query)) return some.map((ip) => ({ ip, kind: "page", paths: of(ip).length }));
  if (/blob1 AS path, intDiv/.test(query)) return some.flatMap((ip) => of(ip).map((r) => ({ ip, site: r.site, path: r.path, minute: Math.floor(r.last / 60), at: r.last })));
  if (/blob1 AS path, blob2 AS kind/.test(query)) return some.flatMap((ip) => of(ip).map((r) => ({ ip, path: r.path, kind: "page", n: 1, first: r.last, last: r.last, login: 0, stayed: 1, payload: 0, typed: 0, signed: 0, planted: 0 })));
  if (/blob4 AS ua, blob6 AS org/.test(query)) return some.map((ip) => ({ ...base(ip), ua: ip.startsWith("203.") ? "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)" : "MadeUp/1.0", org: "Made up" }));
  if (/count\(DISTINCT blob2\) AS kinds/.test(query)) return some.map((ip) => ({ ip, kinds: 1, n: of(ip).length }));
  if (/double15 AS shown/.test(query)) return some.map((ip) => ({ ip, kind: "vault", sent: "", place: 3, shown: 0, net: 0, lure: 20, n: 2, last: base(ip).last }));
  if (/AS day, blob5 AS asn/.test(query)) return some.map((ip) => ({ ...base(ip), day: Math.floor(at / 86400), asn: "64500", org: "Made up", country: "DE", flags: 0 }));
  if (/^SELECT index1 AS ip, sum\(_sample_interval\) AS n, sum\(double2/.test(query)) return some.map(base);
  return [];
}
let queries = [];
const mocked = (t) => t.mock.method(globalThis, "fetch", async (url, init) => {
  assert.match(String(url), /analytics_engine/, "nobody else is asked");
  queries.push(init.body);
  return Response.json({ data: answer(init.body) });
});
beforeEach(() => ((queries = []), (rows = [...visits(HERE, 0, PAGES), ...visits(THERE, 1, PAGES.map((p) => `${p}-x`))])));

test("the second one has keys of its own, and nothing that decides gets it", async () => {
  const env = envOf({ [KEYS.gangs]: { v: 1, next: 9 }, [`${KEYS.gangs}-all`]: { v: 1, next: 7, all: [0, 1] } });
  assert.equal(shownKey(env, KEYS.gangs), KEYS.gangs);
  assert.equal(shownKey(ofAccount(env, "only"), KEYS.gangs), KEYS.gangs);
  for (const which of ["all", "1", 1, "0,1"]) assert.equal(shownKey(ofAccount(env, which), KEYS.gangs), `${KEYS.gangs}-all`);
  assert.equal(shownKey(ofAccount(env, "all"), KEYS.rules), KEYS.rules);
  assert.equal(shownKey(envOf({}, null), KEYS.gangs), KEYS.gangs);
  assert.equal((await readShown(env, KEYS.gangs)).next, 9);
  assert.equal((await readShown(ofAccount(env, "all"), KEYS.gangs)).next, 7);
  // All of them withdrawn, and none of it is read any more.
  assert.ok(!isTogether(ofAccount(envOf({}, [{ ...second, gone: 5 }]), "all")));
  assert.equal(withoutIgnored(together(envOf({}, [second, { ...second, id: 2, gone: 5 }, { ...second, id: 3 }]))).startsWith(" AND (floor(double10 / 2) = 0 OR floor(double10 / 2) = 1 OR floor(double10 / 2) = 3) AND"), true);
  // The experiments of one account never count with campaigns another one had a say in.
  assert.equal((await readSole(ofAccount(env, 1), KEYS.gangs)).next, 7);
  assert.equal((await readSole(ofAccount({ ...env, LABYRINTH_ACCOUNTS: [second, { ...second, id: 2 }] }, 1), KEYS.gangs)).next, 9);
  // Made with one that was withdrawn since, so it is not used, wherever it is left.
  const left = { ...env, LABYRINTH_ACCOUNTS: [{ ...second, gone: 5 }, { ...second, id: 2 }] };
  for (const read of [readShown, readSole]) assert.deepEqual([(await read(ofAccount(left, 2), KEYS.gangs)).next, (await read(ofAccount(left, 2), KEYS.gangs)).alone], [9, true]);
  const empty = envOf({ [KEYS.gangs]: { v: 1, next: 9 } });
  assert.equal((await readShown(ofAccount(empty, "all"), KEYS.gangs)).alone, true);
  assert.match(notYet(ofAccount(empty, "all"), await readShown(ofAccount(empty, "all"), KEYS.gangs)), /only this account/);
  assert.equal(notYet(env, null), "");
});

test("the results of this account are the same, whatever another one sends", async (t) => {
  mocked(t);
  const results = async () => {
    const env = envOf({});
    for (const note of [noteGangs, noteKnown, noteWanted]) await note(env, { now: NOW });
    return Object.fromEntries([KEYS.gangs, KEYS.known, KEYS.wanted].map((key) => [key, env.LABYRINTH_KV.kv.get(key)]));
  };
  const before = await results();
  assert.equal(JSON.parse(before[KEYS.gangs]).gangs.length, 1);
  assert.ok(!before[KEYS.gangs].includes(THERE[0]));
  for (let i = 0; i < 3000; i++) rows.push({ ip: `198.18.${i >> 8}.${i & 255}`, account: 1, path: PAGES[i % 5], site: "shop.test", last: at - 3600 + (i % 100) });
  for (const ip of HERE) rows.push(...visits([ip], 1, ["/something-else"]));
  assert.deepEqual(await results(), before);
});

test("campaigns of all accounts: numbers of their own, the same names, and which account", async (t) => {
  mocked(t);
  const env = envOf({});
  await noteGangs(env, { now: NOW });
  const own = env.LABYRINTH_KV.doc(KEYS.gangs);
  own.gangs[0].name = "The <i>first";
  await env.LABYRINTH_KV.put(KEYS.gangs, JSON.stringify(own));
  const kept = env.LABYRINTH_KV.kv.get(KEYS.gangs);
  await noteGangs(together(env), { now: NOW });
  await noteGangs(together(env), { now: NOW + 3 * 3600000 });
  assert.equal(env.LABYRINTH_KV.kv.get(KEYS.gangs), kept, "those of this account are not touched");
  const all = normalizeGangs(env.LABYRINTH_KV.doc(`${KEYS.gangs}-all`));
  assert.equal(all.gangs.length, 2);
  assert.ok(all.gangs.every((g) => g.id >= COPY_IDS));
  const [here, there] = [HERE, THERE].map(([ip]) => all.gangs.find((g) => Object.hasOwn(g.members, ip)));
  assert.equal(here.name, "The <i>first");
  assert.deepEqual([here.in, there.in], [[0], [1]]);
  assert.equal(gangName(there), nickname(there.id));
  assert.ok(queries.some((q) => q.includes("floor(double17 / 1024)")), "counted from when it happened");
  const page = drawGangs(all, { here: "/gangs", token: "t", bot: "/bot", naming: false, accounts: inWords(ofAccount(env, "all")), now: at });
  assert.match(page, /<dt>Account<\/dt><dd>&lt;b&gt;Second/);
  assert.match(page, /<dt>Account<\/dt><dd>This account/);
  assert.doesNotMatch(page, /class="rename"|feed\?what|payloads\?campaign/);
  assert.doesNotMatch(drawGangs(own, { here: "/gangs", token: "t", now: at }), /<dt>Account/);
});

test("known bots of all accounts: what is known here counts, and nobody outside is asked", async (t) => {
  mocked(t);
  const env = envOf({ [KEYS.known]: { v: 2, at, bots: [] } });
  await noteKnown(together(env), { now: NOW });
  assert.deepEqual(env.LABYRINTH_KV.puts, [`${KEYS.known}-all`]);
  const doc = normalizeKnown(env.LABYRINTH_KV.doc(`${KEYS.known}-all`));
  assert.equal(doc.bots.length, 1);
  assert.equal(doc.bots[0].ips[THERE[0]][0], "open");
  assert.deepEqual(doc.bots[0].in, [1]);
  const page = drawKnown(doc, "/bot", null, inWords(ofAccount(env, "all")));
  assert.match(page, /Not verified/);
  assert.match(page, /<dt>Account<\/dt><dd>&lt;b&gt;Second/);
  // Verified here, so verified there as well.
  const [bot] = doc.bots;
  await env.LABYRINTH_KV.put(KEYS.known, JSON.stringify({ v: 2, at, bots: [{ ...bot, ips: { [THERE[0]]: ["real", at - 86400, "name", bot.ips[THERE[0]][3]] } }] }));
  await noteKnown(together(env), { now: NOW });
  assert.equal(normalizeKnown(env.LABYRINTH_KV.doc(`${KEYS.known}-all`)).bots[0].ips[THERE[0]][0], "real");
});

test("most wanted of all accounts: from the campaigns of all, with the account beside it", async (t) => {
  mocked(t);
  const env = envOf({});
  await noteGangs(env, { now: NOW });
  await noteGangs(together(env), { now: NOW });
  await noteWanted(together(env), { now: NOW });
  assert.equal(env.LABYRINTH_KV.doc(KEYS.wanted), null);
  const doc = normalizeWanted(env.LABYRINTH_KV.doc(`${KEYS.wanted}-all`));
  assert.equal(doc.list.length, 2);
  assert.ok(doc.list.every((e) => e.gang >= COPY_IDS));
  assert.deepEqual(doc.list.map((e) => e.in[0]).sort(), [0, 1]);
  assert.match(drawWanted(doc, { here: "/wanted", token: "t", accounts: inWords(ofAccount(env, "all")), now: at }), /2 addresses · &lt;b&gt;Second/);
});

test("a name goes to one campaign, the one that shares the most", () => {
  const g = (id, ips, name = "") => ({ id, name, members: Object.fromEntries(ips.map((ip) => [ip, 1])) });
  const all = [g(901, ["a", "b", "c"]), g(902, ["d"]), g(903, ["x"])];
  nameAlike(all, [g(1, ["a", "b", "d"], "One"), g(2, ["c"], "Two")], (o) => o.name);
  assert.deepEqual(all.map((one) => one.name), ["One", "", ""]);
  assert.deepEqual(allOf(new Map([["a", [0, 2]], ["b", [1]]]), ["a", "b", "c"]), [0, 1, 2]);
});

test("they are made in the hours that are free, and never where no account is connected", async (t) => {
  mocked(t);
  const names = [];
  const step = async (name, work) => (names.push(name), work());
  const job = (name) => JOBS.find(([is]) => is === name)[1];
  const day = async (env) => {
    names.length = 0;
    for (let h = 0; h < 24; h++) for (const name of ["gangs", "what is new"]) await job(name)(env, Date.parse("2027-03-02T00:05:00Z") + h * 3600000, step);
    return names.filter((n) => n.endsWith(", all accounts"));
  };
  const docs = { [KEYS.wanted]: { v: 1 }, [KEYS.news]: { v: 1 } };
  // With and without a made-up company: that one's page stays empty where there is none.
  for (const way of [{}, { [KEYS.way]: { v: 1 } }]) {
    const env = envOf({ ...docs, ...way });
    const made = await day(env);
    assert.deepEqual(["campaigns", "known bots", "most wanted"].map((n) => made.filter((m) => m === `${n}, all accounts`).length), [8, 4, 4]);
    for (const key of TWICE) assert.deepEqual(env.LABYRINTH_KV.doc(`${key}-all`).all, [0, 1]);
  }
  for (const none of [null, [{ ...second, gone: 5 }]]) {
    const env = envOf({ ...docs, [KEYS.way]: { v: 1 } }, none);
    assert.deepEqual(await day(env), []);
    assert.ok(![...env.LABYRINTH_KV.puts, ...env.LABYRINTH_KV.reads].some((key) => key.endsWith("-all")));
  }
});

test("withdrawing an account takes the second one away", async () => {
  // The way the dashboard has it, with the copies that say what was saved a moment ago.
  for (const db of [{}, { LABYRINTH_DB: d1() }]) {
    const plain = { ...envOf({ [KEYS.gangs]: { v: 1, next: 9 } }), ...db };
    const env = withFresh(plain);
    await env.LABYRINTH_KV.put(`${KEYS.gangs}-all`, JSON.stringify({ v: 1, next: 7, all: [0, 1] }));
    if (db.LABYRINTH_DB) {
      await askRuns(env, "SELECT * FROM runs");
      for (const name of ["campaigns", "campaigns, all accounts"]) db.LABYRINTH_DB.db.prepare("INSERT INTO runs (name, began, ended, good, bad, state, note, error) VALUES (?, 1, 1, 1, 0, 'good', '', '')").run(name);
    }
    const shown = (from) => readShown(ofAccount(from, "all"), KEYS.gangs);
    assert.equal((await shown(env)).next, 7);
    await dropCopies(env);
    assert.deepEqual([...plain.LABYRINTH_KV.kv.keys()], [KEYS.gangs]);
    for (const from of [env, withFresh(plain)]) {
      assert.deepEqual([(await shown(from)).next, (await shown(from)).alone], [9, true]);
      assert.equal(await from.LABYRINTH_KV.get(`${KEYS.gangs}-all`), null);
    }
    if (db.LABYRINTH_DB) assert.deepEqual((await askRuns(env, "SELECT name FROM runs")).map((r) => r.name), ["campaigns"]);
    await env.LABYRINTH_KV.put(`${KEYS.gangs}-all`, JSON.stringify({ v: 1, next: 8, all: [0, 1] }));
    assert.equal((await shown(env)).next, 8);
  }
});

test("one that starts anew has numbers nobody had, and Most wanted waits for it", async (t) => {
  mocked(t);
  const env = envOf({});
  await noteGangs(env, { now: NOW });
  assert.match(await noteWanted(together(env), { now: NOW }), /^not now/);
  assert.equal(env.LABYRINTH_KV.doc(`${KEYS.wanted}-all`), null);
  const numbers = async (now) => (await noteGangs(together(env), { now }), normalizeGangs(env.LABYRINTH_KV.doc(`${KEYS.gangs}-all`)).gangs.map((g) => g.id));
  const first = await numbers(NOW);
  assert.deepEqual(await numbers(NOW + 3600000), first);
  env.LABYRINTH_KV.kv.delete(`${KEYS.gangs}-all`);
  const later = await numbers(NOW + 2 * 3600000);
  assert.ok(later.length === 2 && !later.some((id) => first.includes(id)));
  assert.ok([...first, ...later].every((id) => id >= COPY_IDS && id < 1e9));
});

test("taking one off is for the list of this account", async () => {
  const ctx = { session: { email: "a@example.com", role: "owner" }, base: "", token: "t" };
  const list = { v: 1, at, list: [{ id: "x", ip: HERE[0], score: 50, since: at, last: at, n: 3 }] };
  const env = envOf({ [KEYS.wanted]: list, [`${KEYS.wanted}-all`]: { ...list, all: [0, 1] } });
  const res = await wanted(null, ofAccount(env, "all"), { ...ctx, form: new URLSearchParams({ do: "unwant", id: HERE[0] }) });
  assert.match(await res.text(), /Choose This account first/);
  assert.deepEqual(env.LABYRINTH_KV.puts, []);
  const page = async (which) => (await wanted(null, ofAccount(env, which), ctx)).text();
  assert.doesNotMatch(await page("all"), /value="unwant"/);
});

test("the choice on these pages is all of them or this one", () => {
  const env = envOf({});
  assert.deepEqual([...accountNav(ofAccount(env, "1"), "/gangs", true).matchAll(/account=(\w+)"( aria-current)?/g)].map((m) => [m[1], Boolean(m[2])]), [["all", true], ["home", false]]);
  assert.match(accountNav(env, "/gangs", true), /account=home" aria-current/);
  assert.equal(accountNav(envOf({}, [{ ...second, gone: 5 }]), "/gangs", true), "");
  assert.equal(accountNav(envOf({}, null), "/gangs", true), "");
});

test("bots that moved to another account are no fault here", async (t) => {
  mocked(t);
  const LABYRINTH_DB = { prepare: () => ({ bind() { return this; }, all: async () => ({ results: [] }), run: async () => ({}) }) };
  const docs = { [KEYS.health]: { v: 1, at: at - 3600, levels: { campaigns: [30, 30, 0] }, sites: [], open: [] }, [KEYS.gangs]: { v: 1, gangs: [] } };
  const said = async (added) => noteHealth({ ...envOf(docs, [{ ...second, added }]), LABYRINTH_DB }, { now: NOW });
  assert.match(await said(at - 90 * 86400), /Campaigns fell from 30 to 0/);
  assert.match(await said(at - 86400), /all well/);
  // And it is not written down again every hour for that.
  const env = { ...envOf({ [KEYS.gangs]: { v: 1, gangs: [{ id: 1, ips: [], members: { [HERE[0]]: { n: 1 } }, probes: 1, first: at, last: at }] } }), LABYRINTH_DB };
  for (let h = 0; h < 5; h++) await noteHealth(env, { now: NOW + h * 3600000 });
  assert.equal(env.LABYRINTH_KV.puts.length, 1);
});

const d1 = () => {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({ bind: (...more) => prepare(text, more), all: async () => ({ results: db.prepare(text).all(...args) }), run: async () => ({ results: db.prepare(text).all(...args) }) });
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
};
const DAY = 86400000;
// The day of another account, as the store would say it: 20 probes, more sites and paths than are kept.
const ofDay = (t, n = 20) =>
  t.mock.method(globalThis, "fetch", async (url, init) => {
    queries.push(init.body);
    const q = init.body, mine = / AND double10 < 2/.test(q) || !/double10/.test(q);
    const many = (row) => Array.from({ length: mine ? 1 : 200 }, (_, i) => ({ n: mine ? 7 : n, ms: 1000, stayed: 1, ips: 4, ...row(i) }));
    if (/min\(toUnixTimestamp/.test(q)) return Response.json({ data: [{ n: 1, t: NOW / 1000 - 86400 }] });
    if (/AS bot/.test(q) && /AS asn/.test(q)) return Response.json({ data: many((i) => ({ site: "madeup.test", bot: `Bot ${i}`, decoy: "page", asn: "", org: "", country: "DE" })) });
    if (/AS path/.test(q)) return Response.json({ data: many((i) => ({ site: "madeup.test", path: `/old-${i}` })) });
    if (/AS site/.test(q)) return Response.json({ data: many((i) => ({ site: i ? `s${i}.madeup.test` : "madeup.test" })) });
    return Response.json({ data: [] });
  });

test("the days of another account are kept beside those of this one, and fewer rows of them", async (t) => {
  ofDay(t);
  const env = { ...envOf({}), LABYRINTH_DB: d1(), LABYRINTH_MISS_AE: {} };
  const table = (name) => env.LABYRINTH_DB.db.prepare(`SELECT * FROM ${name}`).all();
  assert.equal(await keepAnother(envOf({}, null)), "");
  assert.match(await keepOneDay(env, { now: NOW }), /^saved 2027-03-01: 7 probes/);
  const own = ["saved", "days", "groups", "paths", "missed"].map(table);
  queries = [];
  assert.match(await keepAnother(env, { now: NOW }), /^saved 2027-03-01 of account 1: /);
  assert.ok(queries.every((q) => q.includes("floor(double10 / 2) = 1")), "nothing but its own");
  assert.ok(queries.filter((q) => q.includes("floor(double17 / 1024)")).length >= 3);
  assert.deepEqual(["saved", "days", "groups", "paths", "missed"].map(table), own, "the days of this account are as they were");
  assert.equal(table("others_days").length, OTHERS.sites);
  assert.ok(table("others_groups").length <= OTHERS.groups + OTHERS.sites);
  assert.deepEqual([table("others_paths").length, table("others_missed").length], [OTHERS.paths, OTHERS.missed]);
  assert.equal(await keepAnother(env, { now: NOW }), "", "once is enough for now");
  // Two days later the days in between, and then the first one again, for good.
  const said = [];
  for (let i = 0; i < 6; i++) said.push((await keepAnother(env, { now: NOW + 2 * DAY })).slice(0, 16));
  assert.deepEqual(said, ["saved 2027-03-02", "saved 2027-03-03", "saved 2027-03-01", "", "", ""]);
  assert.equal(table("others_days").length, 3 * OTHERS.sites);
});

test("History shows this account, another one, or all of them", async (t) => {
  ofDay(t, 1);
  const env = { ...envOf({}), LABYRINTH_DB: d1() };
  await keepOneDay(env, { now: NOW });
  const page = async (which) => (await history(new Request("https://lab.test/history"), ofAccount(env, which), { session: { email: "a@example.com", role: "owner" }, base: "" })).text();
  const probes = (html) => Number(/<h2>Probes<\/h2><div class="big">([\d,]+)/.exec(html)?.[1].replace(/,/g, "") ?? /Probes[^\d]{0,60}([\d,]+)/.exec(html)[1].replace(/,/g, ""));
  // Before the first day of another account was added up.
  assert.equal(probes(await page("all")), 7);
  assert.match(await page("1"), /Nothing saved yet/);
  await keepAnother(env, { now: NOW });
  assert.deepEqual([probes(await page("home")), probes(await page("1")), probes(await page("all"))], [7, 25, 32]);
  assert.match(await page("1"), /account=1" aria-current="true">&lt;b&gt;Second/);
  assert.ok(SHOWN.includes("history"));
  const same = sourceOf(envOf({}, null));
  assert.equal(same("SELECT day FROM days"), "SELECT day FROM days");
  assert.equal(sourceOf(ofAccount(envOf({}, [{ ...second, gone: 5 }]), "all"))("SELECT day FROM days"), "SELECT day FROM days");
  assert.doesNotMatch(sourceOf(ofAccount(env, "1) OR (1=1"))("SELECT day FROM days"), /1=1/);
});

test("which account saw whom", async (t) => {
  mocked(t);
  rows.push(...visits([HERE[0]], 1, ["/x"]));
  assert.deepEqual([...(await seenIn(together(envOf({})), [HERE[0], THERE[0]]))], [[HERE[0], [0, 1]], [THERE[0], [1]]]);
});
