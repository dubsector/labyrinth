// The messages to the owner's phone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { noteAlerts, sendAlert, ALERTS, TEST } from "../../src/alerts.js";
import { normalizeOptions, serverOf } from "../../src/options.js";
import { KEYS } from "../../src/store.js";

const NOW = Date.parse("2026-12-25T12:17:00Z");
const S = NOW / 1000;
const OK = () => Response.json({ id: "x", event: "message" });
const gang = (id, ip) => ({ id, name: "", first: 1, last: S, probes: 6, ms: 1, why: ["paths"], members: { [ip]: S, "203.0.113.9": S } });
function world({ used = [], answer = OK, docs = {} } = {}) {
  const kept = { [KEYS.settings]: { ntfy: { on: true, server: "https://ntfy.example.com", topic: "lab" } }, [KEYS.gangs]: { next: 2, gangs: [gang(1, "203.0.113.1")] }, ...docs };
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_NTFY_TOKEN: "tk_1", LABYRINTH_DASHBOARD_HOST: "lab.example.com", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_KV: { get: async (k, how) => (kept[k] === undefined ? null : how ? structuredClone(kept[k]) : JSON.stringify(kept[k])), put: async (k, b) => void (kept[k] = JSON.parse(b)) } };
  const sent = [];
  const state = { used, answer };
  const run = async (now = NOW) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith("https://api.cloudflare.com/")) return Response.json({ data: state.used });
      sent.push({ url: String(url), init, body: JSON.parse(init.body) });
      return state.answer();
    };
    try {
      return await noteAlerts(env, { now });
    } finally {
      globalThis.fetch = real;
    }
  };
  return { env, kept, sent, state, run };
}

test("the first run only takes note; after that each thing is told once", async () => {
  const w = world({ used: [{ site: "example.com", n: 9, last: S }] });
  assert.equal(await w.run(), "nothing new");
  w.kept[KEYS.gangs].gangs.push(gang(2, "203.0.113.2"));
  w.kept[KEYS.flags] = { v: 1, sites: { "shop.example": { at: S, asked: ["cloudflare"], on: ["cloudflare"] } } };
  w.state.used = [{ site: "<b>evil", n: 2, last: S + 60 }];
  assert.equal(await w.run(NOW + 3600e3), "3 of 3 sent");
  assert.deepEqual(w.sent.map((s) => s.body.priority), [5, 4, 3], "the worst first");
  const all = JSON.stringify(w.sent.map((s) => s.body));
  assert.ok(!/\d+\.\d+\.\d+\.\d+|evil/.test(all), "no address, and nothing a scanner sent");
  assert.ok(/https:\/\/lab\.example\.com\//.test(all) && w.sent[0].init.headers.authorization === "Bearer tk_1" && w.sent[0].init.redirect === "manual");
  w.state.used = [];
  assert.equal(await w.run(NOW + 7200e3), "nothing new");
});

test("one that did not go out is tried again, and a day has a limit", async () => {
  const w = world();
  await w.run();
  w.kept[KEYS.gangs].gangs.push(gang(2, "203.0.113.2"));
  w.state.answer = () => new Response("", { status: 401 });
  assert.match(await w.run(NOW + 3600e3), /^failed: ntfy refused/);
  assert.match(w.kept[KEYS.alerts].failed, /refused/);
  w.state.answer = OK;
  assert.equal(await w.run(NOW + 7200e3), "1 of 1 sent");
  assert.equal(w.kept[KEYS.alerts].failed, "");
  w.kept[KEYS.alerts].sent = ALERTS.perDay;
  w.kept[KEYS.gangs].gangs.push(gang(3, "203.0.113.3"));
  assert.equal(await w.run(NOW + 10800e3), "0 of 1 sent");
});

test("off, or without a server, nothing is asked", async () => {
  const w = world({ docs: { [KEYS.settings]: { ntfy: { on: true, server: "http://ntfy.example.com", topic: "lab" } } } });
  assert.equal(await w.run(), "off");
  for (const bad of ["http://a.example", "https://user:pw@a.example", "https://localhost", "javascript:x", "", null]) assert.equal(serverOf(bad), "");
  assert.equal(serverOf(" https://ntfy.example.com/some/path?x "), "https://ntfy.example.com");
  assert.deepEqual(normalizeOptions({ font: "constructor", ntfy: 5, feed: "on" }), { v: 1, ready: false, font: "follow", theme: "system", ntfy: { on: false, server: "", topic: "" }, feed: { on: false }, claude: null });
});

test("a test that fails says what is wrong", async () => {
  const html = { "content-type": "text/html" };
  const say = async (answer, env = { LABYRINTH_NTFY_TOKEN: "tk" }) => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => answer();
    try {
      return await sendAlert(env, { server: "https://ntfy.example.com", topic: "lab" }, TEST);
    } finally {
      globalThis.fetch = real;
    }
  };
  for (const [answer, words, env] of [
    [OK, /^$/],
    [() => new Response(null, { status: 302, headers: { location: "https://team.cloudflareaccess.com/cdn-cgi/access/login/x" } }), /Cloudflare's login page/],
    [() => new Response("<title>Just a moment</title>", { status: 403, headers: html }), /A web page answered/],
    [() => new Response("<title>hi</title>", { headers: html }), /A web page answered/],
    [() => new Response("{}", { status: 403 }), /refused the access token/],
    [() => new Response("{}", { status: 403 }), /wants an access token/, {}],
    [() => new Response("x", { status: 530, headers: html }), /cannot reach the server behind it/],
    [() => new Response("x", { status: 404, headers: html }), /not as an ntfy server/],
    [() => Response.json({ hello: 1 }), /not the way ntfy does/],
    [() => { throw new Error("no"); }, /did not answer/],
  ])
    assert.match(await say(answer, env), words);
});

const lines = (rows) => ({ prepare: () => ({ bind: (after) => ({ all: async () => ({ results: rows.filter((r) => r.first > after) }) }) }) });
const attack = (id, first, path, kind = "command") => ({ id, skeleton: id, first, last: first, kind, sealed: 2, was: 0, copy: JSON.stringify({ made: 1, hot: 1, outcome: kind, how: "", rule: 0, method: "GET", host: "a.example", path }) });

test("an attack that never came before is told once, by a name of our own", async () => {
  const w = world();
  const rows = [attack(1, S - 50, "/x?a=;id")];
  w.env.LABYRINTH_DB = lines(rows);
  assert.equal(await w.run(), "nothing new", "the first run takes note");
  rows.push(attack(2, S + 50, "/y?evil=;id"), attack(3, S + 60, "/z?q=evil", "database"));
  assert.equal(await w.run(NOW + 3600e3), "1 of 1 sent");
  assert.match(w.sent[0].body.message, /^Database trick\. Nothing was run/);
  assert.ok(!JSON.stringify(w.sent[0].body).includes("evil"));
  rows.push(attack(4, S + 4000, "/w?q=1", "database"));
  assert.equal(await w.run(NOW + 7200e3), "nothing new");
});

test("Mondays there is one report of the week", async () => {
  const w = world();
  await w.run();
  const monday = Date.parse("2026-12-28T13:17:00Z");
  w.state.used = [{ site: "", n: 0, last: 0, ips: 1200, ms: 7200000 }];
  w.state.used[0].n = 3400;
  await w.run(monday - 3600e3);
  const before = w.sent.length;
  await w.run(monday);
  const report = w.sent.slice(before).map((s) => s.body).find((b) => /your week/.test(b.title));
  assert.match(report.message, /^1,200 bots lost 2h.* in 3,400 visits, as much time as the week before\./);
  const so = w.sent.length;
  await w.run(monday + 3600e3);
  assert.ok(!w.sent.slice(so).some((s) => /your week/.test(s.body.title)));
});

test("what was there already is learned first, however much, and only then is one new", async () => {
  const w = world();
  const rows = [attack(1, S - 9000, "/z?q=1", "database"), ...Array.from({ length: 100 }, (_, i) => attack(i + 2, S - 8000 + i, "/x?a=;id"))];
  w.env.LABYRINTH_DB = { prepare: () => ({ bind: (after, limit) => ({ all: async () => ({ results: rows.filter((r) => r.first > after).slice(0, limit) }) }) }) };
  for (let i = 0; i < 4; i++) assert.equal(await w.run(NOW + i * 3600e3), "nothing new");
  rows.push(attack(200, S + 9000, "/w?q=2", "database"));
  assert.equal(await w.run(NOW + 5 * 3600e3), "nothing new", "that one came before");
  rows.push(attack(201, S + 19000, "/w?q=2", "xml"));
  assert.equal(await w.run(NOW + 6 * 3600e3), "1 of 1 sent");
});

test("when one message fails, those that went out are not told again", async () => {
  const w = world();
  await w.run();
  w.kept[KEYS.flags] = { v: 1, sites: { "shop.example": { at: S, asked: ["cloudflare"], on: ["cloudflare"] } } };
  w.kept[KEYS.gangs].gangs.push(gang(2, "203.0.113.2"));
  let n = 0;
  w.state.answer = () => (n++ === 0 ? OK() : new Response("", { status: 429 }));
  assert.match(await w.run(NOW + 3600e3), /^failed/);
  w.state.answer = OK;
  w.sent.length = 0;
  assert.equal(await w.run(NOW + 7200e3), "1 of 1 sent");
  assert.match(w.sent[0].body.title, /campaign/);
});

test("after a pause, old attacks are not told as new", async () => {
  const w = world();
  const rows = [];
  w.env.LABYRINTH_DB = lines(rows);
  await w.run();
  rows.push(attack(1, S + 86400, "/z?q=1", "database"));
  assert.equal(await w.run(NOW + 30 * 86400e3), "nothing new");
});

test("a run that is stopped over what a bot sent does not start on the same again", async () => {
  const w = world();
  const rows = [];
  w.env.LABYRINTH_DB = lines(rows);
  await w.run();
  rows.push(attack(1, S + 60, "/z?q=1", "database"));
  const put = w.env.LABYRINTH_KV.put;
  let first;
  w.env.LABYRINTH_KV.put = async (k, v) => ((first ||= JSON.parse(v)), put(k, v));
  await w.run(NOW + 3600e3);
  assert.equal(first.through, S + 60);
});
