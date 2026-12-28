// Messages about another account. All records in here are harmless and made up.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { TELL, noteAccountAlerts } from "../src/account-alerts.js";
import { normalizeOptions, setOption } from "../src/options.js";
import { KEYS } from "../src/store.js";
import { mayPress } from "../src/people.js";

const NOW = Date.parse("2027-03-02T01:00:00Z"), HOUR = 3600000;
const sec = (ms) => Math.floor(ms / 1000);
function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({ bind: (...more) => prepare(text, more), all: async () => ({ results: db.prepare(text).all(...args) }), run: async () => ({ results: db.prepare(text).all(...args) }) });
  return { db, prepare };
}
const account = (id, more = {}) => ({ id, name: `Number ${id}`, sites: [`made${id}.test`], gone: 0, heard: sec(NOW), added: 5, ...more });
const envOf = (accounts, ntfy = {}) => {
  const kv = new Map([[KEYS.settings, JSON.stringify({ v: 1, ntfy: { on: true, server: "https://ntfy.test", topic: "t", ...ntfy } })]]);
  return { LABYRINTH_ACCOUNT: "home", LABYRINTH_ACCOUNTS: accounts, LABYRINTH_DB: d1(), CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { kv, get: async (key) => JSON.parse(kv.get(key) || "null"), put: async (key, text) => void kv.set(key, text) } };
};
let sent = [], rows = [], refuse = false, queries = 0;
beforeEach(() => void ([sent, rows, refuse, queries] = [[], [], false, 0]));
const phone = (t) =>
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (!String(url).startsWith("https://ntfy.test")) return queries++, assert.match(init.body, /floor\(double10 \/ 2\) IN \(\d/), Response.json({ data: rows.filter((r) => r.last > Number(/toUnixTimestamp\(timestamp\) > (\d+)/.exec(init.body)[1])) });
    if (refuse) return new Response("", { status: 500 });
    sent.push(JSON.parse(init.body));
    return Response.json({ event: "message" });
  });

test("nothing is told until the owner switches it on, and nothing is asked either", async (t) => {
  phone(t);
  const env = envOf([account(1, { heard: 5 })]);
  assert.equal(await noteAccountAlerts(env, { now: NOW }), "off");
  assert.equal(await noteAccountAlerts({ ...env, LABYRINTH_ACCOUNTS: [account(1, { gone: 5 })] }, { now: NOW }), "no other account");
  assert.deepEqual([sent.length, queries], [0, 0]);
  assert.deepEqual(Object.keys(normalizeOptions({}).ntfy), ["on", "server", "topic"]);
  assert.equal(await setOption(env, "quiet", true), "");
  assert.equal(normalizeOptions(await env.LABYRINTH_KV.get(KEYS.settings)).ntfy.quiet, true);
  assert.ok(mayPress("owner", "settings", "tell") && !mayPress("analyst", "settings", "tell"));
});

test("quiet is told once, and once more when it is back", async (t) => {
  phone(t);
  const env = envOf([account(1), account(2, { heard: 0 })], { quiet: true });
  const at = async (h) => noteAccountAlerts(env, { now: NOW + h * HOUR });
  await at(0);
  assert.equal(sent.length, 0, "one that never called is only waiting");
  refuse = true;
  assert.match(await at(3), /^failed/);
  refuse = false;
  for (const h of [4, 5, 6]) await at(h);
  assert.equal(sent.length, 1);
  assert.match(sent[0].message, /^Number 1 has not called for 4 hours/);
  env.LABYRINTH_ACCOUNTS = [account(1, { heard: sec(NOW + 7 * HOUR) })];
  await at(7);
  await at(7.2);
  assert.deepEqual(sent.map((m) => m.title), ["Labyrinth: an account has gone quiet", "Labyrinth: an account is back"]);
  assert.match(sent[1].message, /last message about this account today/);
  assert.equal(queries, 0);
});

test("a marked password: never more than the limits, and nothing out of a record", async (t) => {
  phone(t);
  const env = envOf([1, 2, 3, 4, 5].map((id) => account(id)), { used: true });
  rows = [{ account: 1, site: "made1.test", last: sec(NOW) - 50 }];
  await noteAccountAlerts(env, { now: NOW });
  assert.equal(sent.length, 0, "what came before it was switched on is old news");
  for (let h = 1; h <= 20; h++) {
    // Made up by whoever has the account: a site that is not its own, with words in it.
    rows = [1, 2, 3, 4, 5].map((account) => ({ account, site: account === 1 ? "www.made1.test" : "call-this-number.test", last: sec(NOW + h * HOUR) - 9 }));
    await noteAccountAlerts(env, { now: NOW + h * HOUR });
  }
  assert.equal(sent.length, TELL.all);
  assert.equal(sent[0].message, "Number 1 reports it, on made1.test. It opens nothing.");
  assert.ok(sent.every((m) => !JSON.stringify(m).includes("call-this")));
  assert.match(sent.at(-1).message, /last message about (this account|other accounts) today/);
  for (const id of [1, 2, 3, 4, 5]) assert.ok(sent.filter((m) => m.message.startsWith(`Number ${id} `)).length <= TELL.each);
  // A new day.
  rows = [{ account: 5, site: "made5.test", last: sec(NOW + 24 * HOUR) }];
  await noteAccountAlerts(env, { now: NOW + 24 * HOUR + 60000 });
  assert.match(sent.at(-1).message, /^Number 5 reports it, on made5.test/);
});

test("off for a while and on again: what happened meanwhile is not told, and one account can't fill the answer", async (t) => {
  let asked = "";
  phone(t);
  const env = envOf([account(1), account(2)], { used: true }), there = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, init) => (String(url).startsWith("https://ntfy") || (asked = init.body), there(url, init)));
  await noteAccountAlerts(env, { now: NOW });
  assert.ok(Number(/LIMIT (\d+)/.exec(asked)[1]) >= 8 * 20 * 13, "room for every name of every site of every account");
  const doc = await env.LABYRINTH_KV.get(KEYS.settings);
  await env.LABYRINTH_KV.put(KEYS.settings, JSON.stringify({ ...doc, ntfy: { ...doc.ntfy, used: false } }));
  assert.equal(await noteAccountAlerts(env, { now: NOW + HOUR }), "off");
  await env.LABYRINTH_KV.put(KEYS.settings, JSON.stringify(doc));
  rows = [{ account: 1, site: "made1.test", last: sec(NOW + 1.5 * HOUR) }];
  await noteAccountAlerts(env, { now: NOW + 2 * HOUR });
  await noteAccountAlerts(env, { now: NOW + 3 * HOUR });
  assert.equal(sent.length, 0);
  rows = [{ account: 1, site: "made1.test", last: sec(NOW + 3.5 * HOUR) }];
  // Settings that can't be read are not switched off: nothing is forgotten.
  const get = env.LABYRINTH_KV.get;
  env.LABYRINTH_KV.get = async () => { throw new Error("limit exceeded"); };
  assert.match(await noteAccountAlerts(env, { now: NOW + 3.8 * HOUR }), /^failed/);
  env.LABYRINTH_KV.get = get;
  await noteAccountAlerts(env, { now: NOW + 4 * HOUR });
  assert.equal(sent.length, 1);
});
