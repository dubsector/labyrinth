// Learning in an account of its own, and what it is given of the time before its sites
// moved there. All records in here are harmless and made up.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { LEARNED, LINK, freshPair, signed, HEADER } from "../src/link.js";
import { atDoor, changeAccount, readAccounts } from "../src/accounts.js";
import { nodeScheduled } from "../src/node.js";
import { LASTS, addNetworks, addPacing, beforeOf, countLearned, pieceFor, takePaths, takeSwitches } from "../src/before.js";
import { HANDED, cutLearned, learnedFor, mayAsk, noteLearned, readLearned, sitesSql } from "../src/learned.js";
import { drawAccounts } from "../src/accounts-page.js";
import { PACING_DAYS } from "../src/daily.js";
import { RETURNING_DAYS, noteReturning } from "../src/returning.js";
import { learn, normalizePolicy } from "../src/pacing.js";
import { baitId, labelId, normalizeRules, saysId } from "../src/rules.js";
import { normalizeDecisions } from "../src/decide.js";
import { KEYS } from "../src/store.js";

const NOON = Date.parse("2027-03-02T12:01:00Z"), MIN = 60000, DAY = 86400000;
const sec = (ms) => Math.floor(ms / 1000);
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => {
    const all = () => ({ results: db.prepare(text).all(...args), meta: { changes: Number(db.prepare("SELECT changes() AS n").get().n) } });
    return { bind: (...more) => prepare(text, more), all: async () => all(), run: async () => all(), first: async () => db.prepare(text).get(...args) || null };
  };
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
const kvOf = (docs = {}) => {
  const kv = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { kv, puts: [], doc: (key) => JSON.parse(kv.get(key) || "null"), async get(key, how) { return kv.has(key) ? ((how && (how.type || how)) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null; }, async put(key, text) { this.puts.push(key); kv.set(key, text); }, async delete(key) { kv.delete(key); } };
};
const SITES = { v: 1, sites: [{ host: "shop.test", name: "Shop", at: 5 }, { host: "madeup.test", name: "Made up", at: 6 }], gone: [] };
const SIG = { ours: "aaaaaaaaaaaa", theirs: "bbbbbbbbbbbb" };
const RULES = { v: 1, bait: [{ path: "/moved-one", target: "Other" }, { path: "/shop-one", target: "Other" }, { path: "/moved-dir/", prefix: true, target: "Other" }], labels: [{ sig: SIG.ours, name: "Tool one" }, { sig: SIG.theirs, name: "Shop tool" }], dismissed: [baitId("/moved-no"), baitId("/shop-no"), labelId(SIG.theirs), saysId("toolfour")], paused: { pacing: true } };
const DECISIONS = { v: 1, began: 5, bait: [{ path: "/moved-two", target: "Other", at: 7, why: "Asked for on shop.test" }, { path: "/shop-two", target: "Other", at: 7, why: "x" }], labels: [{ ua: "toolfour", name: "Tool four", at: 8, why: "x" }, { ua: "shopbot", name: "Shop bot", at: 8, why: "x" }] };
const home = () => ({ LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf({ [KEYS.sites]: SITES, [KEYS.rules]: RULES, [KEYS.decisions]: DECISIONS }), LABYRINTH_AE: { writeDataPoint() {} }, LABYRINTH_MISS_AE: { writeDataPoint() {} }, CF_ACCOUNT_ID: "home", LABYRINTH_AE_TOKEN: "t", LABYRINTH_SEED: "made-up-".repeat(5) });
const connect = (env, open) => changeAccount(env, "connect", new URLSearchParams({ name: "Second", sites: "madeup.test", daily: "1000", open }), NOON);

let asked = [], last = 0, forgotten = false;
// What the store of either account says. Only questions that name the moved sites alone
// get an answer from the dashboard's.
function answer(account, q) {
  asked.push([account, q]);
  if (forgotten && account === "home") return [];
  if (account === "home" && !(q.includes("IN ('madeup.test', 'www.madeup.test'") && !q.includes("shop.test") && q.includes("double10 < 2"))) return [];
  if (/max\(toUnixTimestamp\(timestamp\)\) AS last FROM labyrinth .*GROUP BY path/.test(q)) return [{ path: "/moved-one", ips: 3, last }, { path: "/moved-dir/x", ips: 1, last: 5 }];
  if (/AS path, count\(DISTINCT index1\) AS ips FROM labyrinth_misses/.test(q)) return [{ path: "/Moved-Two", ips: 2 }, { path: "/moved-no", ips: 2 }];
  if (/AS sig, blob13 AS stack, blob4 AS ua, count/.test(q)) return [{ sig: SIG.ours, stack: "", ua: "x", ips: 1 }, { sig: "", stack: "", ua: "ToolFour/1.0", ips: 1 }];
  if (/quits/.test(q)) return account === "home" ? [{ ip: "192.0.2.7", first: sec(NOON) - 20 * 86400, last: sec(NOON) - 5 * 86400, quits: 0, least: 1e9, most: 0 }] : [{ ip: "192.0.2.7", first: sec(NOON), last: sec(NOON), quits: 0, least: 1e9, most: 0 }];
  return [];
}
const mocked = (t, env) =>
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://lab.test/")) return worker.fetch(new Request(url, { ...init, headers: { ...init.headers, "content-length": String(init.body.length) } }), env, ctx);
    const account = /accounts\/(\w+)\/analytics_engine/.exec(url);
    assert.ok(account, `nobody else is asked: ${url}`);
    return Response.json({ data: answer(account[1], init.body) });
  });
const worker = withLabyrinth({ fetch: async () => new Response("nothing here", { status: 404 }) });
const ctx = { waitUntil: (p) => void Promise.resolve(p).catch(() => {}), passThroughOnException() {} };
beforeEach(() => (forget(), (asked = []), (last = 0), (forgotten = false)));

test("only what concerns the paths and tools of these sites goes along", () => {
  const said = cutLearned({ rules: RULES, decisions: DECISIONS }, new Set(["/moved-one", "/moved-two", "/moved-no", "/moved-dir/x"]), [{ sig: SIG.ours, stack: "", ua: "toolfour/1.0" }]);
  assert.deepEqual(said.rules.bait.map((b) => b.path), ["/moved-one", "/moved-dir/"]);
  assert.deepEqual(said.rules.labels.map((l) => l.name), ["Tool one"]);
  assert.deepEqual(said.rules.dismissed, [baitId("/moved-no"), saysId("toolfour")]);
  assert.deepEqual([said.decisions.bait.map((b) => b.path), said.decisions.labels.map((l) => l.name)], [["/moved-two"], ["Tool four"]]);
  assert.doesNotMatch(JSON.stringify(said), /shop/i);
  assert.ok(!said.rules.dismissed.includes(baitId("/shop-no")) && !JSON.stringify(said).includes(SIG.theirs));
  assert.equal(sitesSql(["a.test"]).includes("'www.a.test'"), true);
});

test("learned from both, it comes to what it would have come to in one place", () => {
  const arms = (n) => [{ type: "tool", tag: "a", bots: 40 * n, sum: 900000 * n, sq: 3e10 * n }, { type: "tool", tag: "b", bots: 30 * n, sum: 200000 * n, sq: 2e9 * n }, { type: "browser", tag: "a", bots: 5 * n, sum: 5000 * n, sq: 1e7 * n }];
  const waits = (n) => [5, 9, 14].map((s) => ({ type: "tool", completed: s < 10 ? 1 : 0, sec: s, n: 10 * n }));
  const of = (n) => ({ arms: arms(n), waits: waits(n), says: arms(n) });
  const options = { now: sec(NOON), seed: 7 };
  const start = () => normalizePolicy(null, { minMs: 1000, maxMs: 60000 });
  // As text, which is how it travels.
  const added = addPacing(of(1), JSON.parse(JSON.stringify(of(2))));
  assert.deepEqual(added, of(3));
  assert.deepEqual(learn(start(), added, options), learn(start(), of(3), options));
  assert.deepEqual(LASTS, { pacing: PACING_DAYS, networks: RETURNING_DAYS });
  const row = (ip, first, end, more = {}) => ({ ip, first, last: end, quits: 0, least: 1e9, most: 0, ...more });
  const now = sec(NOON);
  assert.deepEqual(
    addNetworks([row("a", now - 10, now, { quits: 1, least: 5, most: 5 })], { rows: [row("a", now - 9000, now - 8000, { quits: 2, least: 4, most: 9 }), row("b", 1, now - 5), row("c", 1, now - 40 * 86400)] }, NOON),
    [row("a", now - 9000, now, { quits: 3, least: 4, most: 9 }), row("b", 1, now - 5)]
  );
});

test("what is damaged or too old counts for nothing", async () => {
  const kept = { pacing: { at: sec(NOON) - 29 * 86400 }, networks: { at: sec(NOON) - 29 * 86400, rows: "x" } };
  const before = beforeOf(async (what) => kept[what] || null, NOON);
  assert.equal(await before("pacing"), null);
  assert.deepEqual(addNetworks([], await before("networks"), NOON), []);
  assert.deepEqual(addPacing({ arms: [], waits: [], says: [] }, { arms: [null, 5], waits: {} }), { arms: [], waits: [], says: [] });
});

test("both ends: the time before comes over once a day until the sites have moved", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const env = home();
  const pair = await freshPair();
  assert.equal(await connect(env, pair.open), "");
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf(), CF_ACCOUNT_ID: "node", LABYRINTH_AE_TOKEN: "t", LABYRINTH_CLAUDE_KEY: "never-used" };
  mocked(t, env);
  last = sec(NOON);
  const hours = async (n) => {
    for (let i = 0; i < n * 60; i++) {
      await nodeScheduled(node, Date.now());
      t.mock.timers.tick(MIN);
    }
  };
  const given = () => node.LABYRINTH_DB.db.prepare("SELECT name, at FROM link WHERE name LIKE 'before%' ORDER BY name").all().map((r) => r.name);
  await hours(1);
  assert.ok(given().includes("before paths") && !given().includes("before pacing"), "one an hour");
  const rules = normalizeRules(node.LABYRINTH_KV.doc(KEYS.rules));
  assert.deepEqual([rules.bait.map((b) => b.path), rules.paused.pacing], [["/moved-one", "/moved-dir/"], true]);
  assert.deepEqual(normalizeDecisions(node.LABYRINTH_KV.doc(KEYS.decisions)).bait.map((b) => b.path), ["/moved-two"]);
  await hours(3);
  for (const what of LEARNED) assert.ok(given().includes(`before ${what}`));
  assert.ok(!given().includes("before done"), "bots still come to the old place");
  // Seen for three weeks there and today here: that is one that keeps coming back.
  assert.equal(Object.values(node.LABYRINTH_KV.doc(KEYS.returning).networks)[0], 3);
  assert.doesNotMatch(JSON.stringify([...node.LABYRINTH_KV.kv]) + JSON.stringify(node.LABYRINTH_DB.db.prepare("SELECT * FROM link").all()), /shop/i);
  assert.ok(asked.some(([who]) => who === "home") && asked.filter(([who]) => who === "home").every(([, q]) => !q.includes("shop.test")));
  // A quiet day is no move, and what comes there afterwards is handed over as well.
  await hours(48);
  assert.ok(!given().includes("before done"));
  // An emptied store gets back what was learned there.
  node.LABYRINTH_KV.kv.delete(KEYS.rules);
  await hours(5);
  assert.equal(normalizeRules(node.LABYRINTH_KV.doc(KEYS.rules)).bait.length, 2);
  // Nothing from there counts any more: that was the last round.
  t.mock.timers.setTime(NOON + 32 * DAY);
  await hours(4);
  assert.ok(given().includes("before done"));
  asked = [];
  await hours(24);
  assert.equal(asked.filter(([who]) => who === "home").length, 0);
  const said = (await readLearned(env)).get(1);
  assert.deepEqual([said.traps, said.names, said.networks], [1, 1, 0], "the network of a month ago counts no more");
  const page = drawAccounts(await readAccounts(env, Date.now()), { learned: await readLearned(env), row: (...parts) => parts.join(""), hidden: () => "", here: "/settings", card: (a, b) => b, ago: () => "today" });
  assert.match(page, /It has learned 1 traps?, 1 names? and 0 networks?/);
  assert.equal(node.LABYRINTH_KV.puts.length < 300, true, `${node.LABYRINTH_KV.puts.length} writes in four days`);
  // One more site that moves there has a time before of its own.
  const had = normalizeRules(node.LABYRINTH_KV.doc(KEYS.rules));
  assert.ok(had.bait.length === 2 && had.labels.length && had.dismissed.length);
  await env.LABYRINTH_KV.put(KEYS.sites, JSON.stringify({ ...SITES, sites: [...SITES.sites, { host: "later.test", name: "Later", at: 9 }] }));
  assert.equal(await changeAccount(env, "accountsave", new URLSearchParams({ id: "1", name: "Second", sites: "madeup.test later.test", daily: "1000" }), Date.now()), "");
  forget();
  asked = [];
  // The dashboard no longer sees what was asked for on the first site.
  forgotten = true;
  await hours(4);
  const now = normalizeRules(node.LABYRINTH_KV.doc(KEYS.rules));
  assert.deepEqual(now.bait.map((b) => b.path).sort(), had.bait.map((b) => b.path).sort(), "what an earlier round came to stays");
  assert.deepEqual([now.labels.length, now.dismissed.length, now.paused.pacing], [had.labels.length, had.dismissed.length, true]);
  assert.ok(!given().includes("before done"));
  assert.ok(asked.some(([who, q]) => who === "home" && q.includes("'later.test'")));
});

test("one of the three that fails holds up neither of the others", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  const node = { LABYRINTH_ROLE: "node", LABYRINTH_LINK: `${pair.open}.${pair.secret}@lab.test`, LABYRINTH_DB: d1(), LABYRINTH_KV: kvOf(), CF_ACCOUNT_ID: "node", LABYRINTH_AE_TOKEN: "t" };
  mocked(t, env);
  const there = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, init) => (String(url).endsWith("/node/learned") && init.body.includes("paths") ? new Response("", { status: 503 }) : there(url, init)));
  for (let i = 0; i < 4 * 60; i++) {
    await nodeScheduled(node, Date.now());
    t.mock.timers.tick(MIN);
  }
  const names = node.LABYRINTH_DB.db.prepare("SELECT name FROM link WHERE name LIKE 'before %'").all().map((r) => r.name);
  assert.ok(names.includes("before pacing") && names.includes("before networks") && !names.includes("before paths"));
});

test("a name under a site that is a site of its own stays out, and what can't be read is not guessed", async (t) => {
  const env = home();
  await env.LABYRINTH_KV.put(KEYS.sites, JSON.stringify({ ...SITES, sites: [...SITES.sites, { host: "docs.madeup.test", name: "Docs", at: 9 }] }));
  await env.LABYRINTH_KV.put(KEYS.mine, JSON.stringify({ v: 1, on: true, nets: { "198.51.100.9": sec(NOON) } }));
  const pair = await freshPair();
  await connect(env, pair.open);
  mocked(t, env);
  const ask = async (turn) => {
    const body = JSON.stringify({ what: "networks" }), url = new URL("https://lab.test/node/learned");
    const headers = { [HEADER]: await signed(pair, { door: "learned", at: sec(turn), turn, body }), "content-length": String(body.length) };
    return (await atDoor(new Request(url, { method: "POST", headers, body }), env, url, turn)).status;
  };
  assert.equal(await ask(NOON + 1000), 200);
  assert.ok(asked[0][1].includes("'api.madeup.test'") && !asked[0][1].includes("docs.madeup.test"));
  assert.ok(asked[0][1].includes("198.51.100.9"), "the owner's own address is left out");
  asked = [];
  const get = env.LABYRINTH_KV.get;
  env.LABYRINTH_KV.get = async (key, how) => { if (key === KEYS.mine) throw new Error("limit exceeded"); return get.call(env.LABYRINTH_KV, key, how); };
  assert.equal(await ask(NOON + 2000), 503);
  assert.equal(asked.length, 0);
  // A call too many costs no row of the accounts.
  env.LABYRINTH_KV.get = get;
  for (let i = 3; i <= HANDED.perDay; i++) await ask(NOON + i * 1000);
  const turnOf = () => env.LABYRINTH_DB.db.prepare("SELECT turn FROM accounts").get().turn;
  const before = turnOf();
  assert.equal(await ask(NOON + 60000), 429);
  assert.equal(turnOf(), before);
});

test("the largest handover stays small to work out", () => {
  const paths = new Set(Array.from({ length: 2 * HANDED.paths }, (_, i) => `/made-up-${i % 50}/page-${i}`));
  const tools = Array.from({ length: HANDED.tools }, (_, i) => ({ sig: i.toString(16).padStart(12, "0"), stack: "", ua: `made up tool ${i}` }));
  const rules = { v: 1, bait: Array.from({ length: 250 }, (_, i) => ({ path: `/made-up-${i}/`, prefix: true, target: "Other" })), labels: Array.from({ length: 200 }, (_, i) => ({ ua: `tool ${i * 7}`, name: `T${i}` })), dismissed: [baitId("/made-up-1/page-1"), baitId("/elsewhere")] };
  const cut = cutLearned({ rules, decisions: null }, paths, tools);
  assert.deepEqual(cut.rules.bait.map((b) => b.path), Array.from({ length: 50 }, (_, i) => `/made-up-${i}/`));
  assert.deepEqual(cut.rules.dismissed, [baitId("/made-up-1/page-1")]);
  let best = Infinity;
  for (let i = 0; i < 15; i++) { const at = performance.now(); cutLearned({ rules, decisions: null }, paths, tools); best = Math.min(best, performance.now() - at); }
  console.log("cutLearned, ms:", best.toFixed(1));
});

test("an account may ask a few times a day, and only for one of the three", async (t) => {
  const env = home();
  const pair = await freshPair();
  await connect(env, pair.open);
  mocked(t, env);
  const ask = async (content, turn) => {
    const body = JSON.stringify(content), url = new URL("https://lab.test/node/learned");
    const headers = { [HEADER]: await signed(pair, { door: "learned", at: sec(turn), turn, body }), "content-length": String(body.length) };
    return (await atDoor(new Request(url, { method: "POST", headers, body }), env, url, turn)).status;
  };
  assert.equal(await ask({ what: "rules" }, NOON), 400);
  const got = [];
  for (let i = 1; i <= HANDED.perDay + 2; i++) got.push(await ask({ what: "pacing" }, NOON + i * 1000));
  assert.deepEqual(got, [...Array(HANDED.perDay).fill(200), 429, 429]);
  assert.equal(await ask({ what: "pacing" }, NOON + 1000), 403, "the same call again");
  assert.equal(await mayAsk(env, 1, NOON + DAY), true);
  assert.equal(await mayAsk(env, 2, NOON), true, "each has its own");
  // An account that has no site is told nothing.
  asked = [];
  assert.deepEqual(await learnedFor(env, [], "paths", NOON), { at: sec(NOON), last: 0 });
  assert.equal(asked.length, 0);
});

test("the numbers an account gives of itself are numbers and nothing else", async () => {
  const env = home();
  await noteLearned(env, 1, { traps: "<b>", names: -5, networks: 1e9, at: 1e12, more: "x" }, NOON);
  assert.deepEqual((await readLearned(env)).get(1), { traps: 0, names: 0, networks: 1000, at: sec(NOON) });
  await noteLearned(env, 1, null, NOON);
  assert.equal((await readLearned(env)).size, 1);
});

test("what was decided there stays when the time before comes again", async () => {
  const env = { LABYRINTH_KV: kvOf({ [KEYS.decisions]: { v: 1, began: 9, bait: [{ path: "/here-one", target: "Other", at: 9000, why: "Clear" }], labels: [] } }) };
  const said = cutLearned({ rules: RULES, decisions: DECISIONS }, new Set(["/moved-two"]), []);
  for (let i = 0; i < 2; i++) await takePaths(env, said);
  assert.deepEqual(normalizeDecisions(env.LABYRINTH_KV.doc(KEYS.decisions)).bait.map((b) => b.path), ["/here-one", "/moved-two"]);
  assert.equal(env.LABYRINTH_KV.puts.filter((key) => key === KEYS.decisions).length, 1);
  await takeSwitches(env, { v: 1, paused: { learning: true } });
  assert.equal(normalizeRules(env.LABYRINTH_KV.doc(KEYS.rules)).paused.learning, true);
  assert.deepEqual([(await countLearned(env)).traps, (await countLearned(env)).at], [2, 9]);
});

test("each piece has a minute that nothing else has, and the dashboard is as it was", async (t) => {
  const minutes = Array.from({ length: 60 }, (_, m) => m).filter((m) => pieceFor({}, m, 3600000) || m === 28);
  assert.deepEqual(minutes, [28, 33, 38, 43, 48]);
  assert.ok(minutes.every((m) => m % 5 && m % 5 !== 2 && m !== 24 && 187 % 60 !== m));
  mocked(t, null);
  const env = { ...home(), LABYRINTH_DB: undefined };
  await noteReturning(env, NOON);
  assert.ok(asked.length === 1 && !/blob\d IN/.test(asked[0][1]), "no other condition than ever");
});
