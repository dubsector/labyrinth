import { test } from "node:test";
import assert from "node:assert/strict";
import { pathReading, judgeBait, judgeLabel, decide, standing, withDecisions, normalizeDecisions, LIMITS, caughtOf } from "../src/decide.js";
import { emptyRules, applyAction, learnedBait, baitId, TARGETS } from "../src/rules.js";
import { baitSuggestions, forOwner, waiting } from "../src/suggest.js";
import { clientFor, targetFor } from "../src/classify.js";
import { tick, STEPS } from "../src/daily.js";
import { KEYS } from "../src/store.js";

const NOW = Date.UTC(2026, 11, 25, 12);
const path = (p, more = {}) => ({ id: baitId(p), path: p, probes: 6, ips: 6, sure: 6, browsers: 0, careful: false, target: "Other", clients: [{ name: "Other self-named bot", n: 6 }], ...more });

test("only a path that can be nothing but a probe is clear", () => {
  const clear = ["/console/", "/actuator/env", "/server-status", "/info.php", "/v2/_catalog", "/___proxy_subdomain_whm", "/debug/default/view", "/trace.axd", "/telescope/requests", "/@vite/env", "/login.action", "/ecp/current/exporttool/microsoft.exchange.ediscovery.exporttool.application", "/backup.sql.old", "/.vscode/sftp.json"];
  for (const p of clear) assert.equal(pathReading(p).clear, true, p);
  const held = ["/about", "/server", "/contact.php", "/blog/", "/pricing.aspx", "/autodiscover/autodiscover.xml", "/remote.php/dav", "/apple-app-site-association", "/version.json", "/_next/static/chunks/main.js", "/_nuxt/entry.js", "/old/logo.png", "/js/app.js", "/data.json", "/some-old-article", "/2019/my-post", "/login", "/", ""];
  for (const p of held) {
    assert.equal(pathReading(p).clear, false, p);
    assert.ok(pathReading(p).why.length > 20, p);
  }
});

test("a clear name is not enough: it takes several addresses, and not browsers", () => {
  assert.equal(judgeBait(path("/info.php")).clear, true);
  assert.deepEqual([judgeBait(path("/info.php", { sure: 2 })).clear, judgeBait(path("/info.php", { sure: 2 })).later], [false, true]);
  assert.equal(judgeBait(path("/info.php", { browsers: 0.3 })).clear, false);
  assert.equal(judgeBait(path("/info.php", { careful: true })).clear, false);
  for (const bad of [null, {}, path("/robots.txt"), path("/actuator/*"), path("/.well-known/x.php")]) assert.equal(judgeBait(bad).clear, false);
  // From before the surer count was kept: trusted for one kind of client only.
  const old = path("/info.php");
  delete old.sure;
  assert.equal(judgeBait(old).clear, true);
  assert.equal(judgeBait({ ...old, clients: [{ name: "a", n: 3 }, { name: "b", n: 3 }] }).clear, false);
});

test("bots that pose as browsers are told by what else they asked for", () => {
  const posing = { browsers: 1, careful: true };
  for (const p of ["/config.js", "/api/swagger.json", "/api/config", "/test.php", "/linux.js.map"]) {
    assert.equal(judgeBait(path(p, posing)).clear, false, p);
    assert.equal(judgeBait(path(p, { ...posing, caught: 2 })).clear, false, p);
    assert.equal(judgeBait(path(p, { ...posing, caught: 3 })).clear, true, p);
    assert.equal(judgeBait(path(p, { ...posing, caught: 4, ips: 9 })).clear, false, `${p}: most who ask are not known scanners`);
  }
  for (const p of ["/about", "/remote.php/dav", "/robots.txt", "/version.json"]) assert.equal(judgeBait(path(p, { ...posing, caught: 6 })).clear, false, p);
});

test("what a path is after is read off the path, and nobody has to sort it", () => {
  const kinds = {
    "Config files": ["/config.js", "/api/config", "/api/appsettings.json", "/api/runtime-config.json", "/config.dev.json", "/config.prod.json", "/api/config.js", "/config.json", "/web.config"],
    "API details": ["/api/swagger.json", "/api/graphql", "/api/openapi.json", "/swagger-ui/index.html", "/v2/_catalog", "/api/health", "/api/status", "/api/v1/users", "/api", "/v1/users", "/rest/v2/items", "/api/admin.txt"],
    "Server details": ["/.ds_store", "/phpinfo.php", "/test.php", "/info.php", "/actuator/env", "/server-status"],
    "Passwords and keys": ["/service-account.json", "/.env", "/server.key", "/api/.env", "/api/credentials"],
    "Source code": ["/linux.js.map", "/.git/config", "/api/.git/index"],
    "AI tools and models": ["/mcp", "/v1/models", "/v1/chat/completions", "/.cursor/mcp.json", "/api/tags"],
    WordPress: ["/wp-login.php"],
    Other: ["/", "/about", "/my-config-story", "/testing", "/contest", "/apiary", "/therapist/api-story", "/v1"],
  };
  for (const [kind, paths] of Object.entries(kinds)) for (const p of paths) assert.equal(targetFor(p), kind, p);
  for (const kind of Object.keys(kinds)) assert.ok(TARGETS.includes(kind), kind);
  const { bait } = waiting({ v: 1, bait: [path("/phpinfo.php"), path("/x.axd", { target: "WordPress" })], labels: [] }, emptyRules());
  assert.deepEqual(bait.map((s) => s.target), ["Server details", "WordPress"]);
  assert.equal(normalizeDecisions({ v: 1, bait: [{ path: "/service-account.json", target: "Other" }], labels: [] }).bait[0].target, "Passwords and keys");
});

test("one address under many names does not count as many", () => {
  const rows = ["a", "b", "c", "d", "e"].map((type) => ({ path: "/info.php", type, n: 1, ips: 1 }));
  const [s] = baitSuggestions({ rows }, emptyRules(), null, NOW);
  assert.deepEqual([s.ips, s.sure, judgeBait(s).clear], [5, 1, false]);
});

test("a pile of doubtful paths does not keep the clear ones out", () => {
  const rows = [...Array.from({ length: 90 }, (_, i) => ({ path: `/old-page-${i}`, type: "x", n: 90, ips: 90 })), { path: "/info.php", type: "x", n: 6, ips: 6 }];
  const out = baitSuggestions({ rows }, emptyRules(), null, NOW);
  assert.equal(out[0].path, "/info.php");
  assert.equal(out.length, 61);
});

test("names: a claim is marked as one, and doubt is left to the owner", () => {
  const says = { id: "says:1", kind: "says", says: "scan.example", name: "scan.example", ips: 3, sig: "a".repeat(16) };
  const plain = { id: `label:${"b".repeat(16)}`, kind: "sig", sig: "b".repeat(16), ua: "curl/8", name: "curl client bbbb", ips: 5, since: NOW };
  assert.equal(judgeLabel(says).clear, true);
  assert.equal(judgeLabel({ ...says, ips: 2 }).later, true);
  assert.equal(judgeLabel(plain, { now: NOW }).clear, true);
  assert.equal(judgeLabel(plain, { now: NOW, research: true }).later, true, "research goes first");
  assert.equal(judgeLabel(plain, { now: NOW + 3 * 86400000, research: true }).clear, true, "but not forever");
  assert.equal(judgeLabel(plain, { now: NOW, research: true, looked: new Set([plain.id]) }).clear, true);
  assert.equal(judgeLabel({ ...plain, research: { label: "Tool", confidence: "high", suspect: true } }).clear, false);
  // One piece of software under many names is asked about only when research matched it to a tool.
  const stack = { id: "stack:1", kind: "stack", ips: 50, samples: ["Mozilla/5.0 (X11; Linux x86_64) Firefox/134.0", "odd/1"] };
  const held = (more, options) => judgeLabel({ ...stack, ...more }, { now: NOW, ...options });
  for (const verdict of [held(), held({}, { research: true }), held({ research: { label: "", confidence: "none" } }), held({ research: { label: "Tool", confidence: "medium" } }), held({ research: { label: "Tool", confidence: "high", suspect: true } })]) assert.deepEqual([verdict.clear, verdict.later], [false, true]);
  assert.match(held({}, { research: true }).why, /Waiting for research/);
  assert.match(held({ samples: [stack.samples[0], ""] }, { research: true }).why, /no known tool/, "plain browser names are nothing to look up");
  const matched = held({ research: { label: "Tool", confidence: "high" } });
  assert.deepEqual([matched.clear, matched.later], [false, undefined]);
  const { doc, made } = decide({ bait: [], labels: [says, { ...plain, research: { label: "Env Sweeper", confidence: "high" } }] }, null, emptyRules(), { now: NOW });
  assert.equal(made.labels, 2);
  assert.deepEqual(doc.labels.map((l) => l.name).sort(), ["Env Sweeper", "scan.example (own claim)"]);
  const rules = withDecisions(emptyRules(), doc);
  assert.equal(clientFor(null, "Mozilla/5.0 (compatible; X; +https://scan.example/a)", rules, "", ""), "scan.example (own claim)");
  // It never renames a tool that is known, nor one the owner has named.
  assert.equal(clientFor(null, "Mozilla/5.0 (compatible; Nuclei; +https://scan.example/a)", rules, "", ""), clientFor(null, "Mozilla/5.0 (compatible; Nuclei)", null));
  const own = applyAction(emptyRules(), { do: "label", name: "Mine", match: "ua", ua: "compatible; x" }, 1).rules;
  assert.equal(clientFor(null, "Mozilla/5.0 (compatible; X; +https://scan.example/a)", withDecisions(own, doc), "", ""), "Mine");
});

test("a day and the whole have a limit, and the owner's rules are never touched", () => {
  const many = Array.from({ length: 30 }, (_, i) => path(`/x${i}.php`));
  const rules = emptyRules();
  // The very first run may clear what had piled up, and the next day too.
  const pile = decide({ bait: [...many, path("/about")], labels: [] }, null, rules, { now: NOW });
  assert.deepEqual([pile.made.bait, pile.doc.began], [30, NOW]);
  const running = { v: 1, began: NOW - 30 * 86400000 };
  const first = decide({ bait: many, labels: [] }, running, rules, { now: NOW });
  assert.equal(first.made.bait, LIMITS.baitPerDay);
  // More in the first weeks, once the first two days are over.
  const young = (days) => decide({ bait: Array.from({ length: 150 }, (_, i) => path(`/z${i}.php`)), labels: [] }, { v: 1, began: NOW - days * 86400000 }, emptyRules(), { now: NOW }).made.bait;
  assert.deepEqual([1, 3, 20, 22].map(young), [LIMITS.catchUpBait, LIMITS.youngBait, LIMITS.youngBait, LIMITS.baitPerDay]);
  assert.deepEqual(rules, emptyRules());
  assert.equal(decide({ bait: many, labels: [] }, first.doc, rules, { now: NOW + 3600000 }).made.bait, 0, "not twice in a day");
  const second = decide({ bait: many, labels: [] }, first.doc, rules, { now: NOW + 86400000 });
  assert.equal(second.doc.bait.length, 20);
  let doc = null;
  const lots = Array.from({ length: 400 }, (_, i) => path(`/y${i}.php`));
  for (let day = 0; day < 40; day++) doc = decide({ bait: lots, labels: [] }, doc, rules, { now: NOW + day * 86400000 }).doc;
  assert.equal(doc.bait.length, LIMITS.bait);
});

test("undo takes a decision back, and it is not made again", () => {
  const { doc } = decide({ bait: [path("/info.php"), path("/trace.axd")], labels: [] }, null, emptyRules(), { now: NOW });
  assert.ok(learnedBait(withDecisions(emptyRules(), doc), "/INFO.php"));
  const { rules, error } = applyAction(emptyRules(), { do: "dismiss", id: baitId("/info.php") }, NOW);
  assert.equal(error, undefined);
  assert.equal(learnedBait(withDecisions(rules, doc), "/info.php"), null);
  assert.deepEqual(standing(doc, rules).bait.map((b) => b.path), ["/trace.axd"]);
  const again = decide({ bait: [path("/info.php")], labels: [] }, doc, rules, { now: NOW + 86400000 });
  assert.equal(again.made.bait, 0);
  // The owner can still add it by hand.
  const own = applyAction(rules, { do: "bait", path: "/info.php" }, NOW).rules;
  assert.ok(learnedBait(withDecisions(own, doc), "/info.php"));
});

test("a damaged or hostile document decides nothing", () => {
  for (const bad of [null, 7, [], { v: 2, bait: [{ path: "/a.php" }] }, { v: 1, bait: "x", labels: 3 }, { v: 1, bait: [null, { path: "/robots.txt" }, { path: "/ab*" }, { path: "no" }], labels: [{ name: "<b>", sig: "a".repeat(16) }, { name: "ok", ua: "a b" }, { name: "ok" }] }]) {
    const out = normalizeDecisions(bad);
    assert.deepEqual([out.bait, out.labels], [[], []]);
  }
});

test("the owner is only asked where there is something to go by", () => {
  const inbox = { v: 1, labels: [], bait: [path("/info.php"), path("/about"), path("/server"), path("/x.axd", { sure: 2 })] };
  inbox.bait.push(path("/frob/one", { caught: 1 }), path("/frob/two"), path("/app.js"));
  const found = { state: "found", goes: "Frob", who: "scanners", sure: "medium", sources: ["https://docs.example.org/a"] };
  const ask = (more) => forOwner(inbox, emptyRules(), { now: NOW, paths: { v: 1, paths: Object.fromEntries(["/about", "/frob/two", "/app.js"].map((p) => [p, { ...found, ...more }])) } });
  const out = ask({});
  assert.deepEqual([out.total, out.bait.map((s) => s.path)], [1, ["/frob/two"]]);
  assert.match(out.bait[0].held, /Nothing in the name/);
  assert.deepEqual(out.handled.map((h) => [h.what, h.clear, Boolean(h.alone)]), [["/info.php", true, false], ["/about", false, true], ["/server", false, true], ["/x.axd", false, false], ["/frob/one", false, false], ["/app.js", false, false]]);
  assert.match(out.handled[4].why, /1 of 6 asking for it were caught in other traps, and it takes 3\.$/);
  for (const less of [{ who: "both" }, { sure: "low" }, { sources: [] }, { state: "nothing" }]) assert.equal(ask(less).total, 0);
  // Research is asked only where its answer could settle something.
  assert.deepEqual(out.unsure.map((s) => s.path), ["/frob/one", "/frob/two"]);
  const off = applyAction(emptyRules(), { do: "pause", what: "deciding", on: "1" }).rules;
  assert.equal(forOwner(inbox, off, { now: NOW }).total, waiting(inbox, off).total);
});

test("the daily step saves its own document and leaves the owner's alone", async () => {
  const run = async (rules, failing = false) => {
    const store = new Map([
      [KEYS.inbox, JSON.stringify({ v: 1, labels: [], bait: [path("/info.php"), path("/about"), path("/config.js", { browsers: 1, careful: true })] })],
      [KEYS.job, JSON.stringify({ v: 1, day: "2026-12-25", step: STEPS.indexOf("decide"), tries: 0, log: [] })],
    ]);
    if (rules) store.set(KEYS.rules, JSON.stringify(rules));
    const written = [];
    const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => (written.push(k), void store.set(k, v)) };
    const real = globalThis.fetch;
    const asked = [];
    globalThis.fetch = async (url, init) => {
      asked.push(String(init.body));
      if (failing) return new Response("no", { status: 500 });
      return Response.json({ data: /AS traps/.test(init.body) ? [...[1, 2, 3, 4].map((n) => ({ ip: `192.0.2.${n}`, traps: 3 })), { ip: "192.0.2.9", traps: 1 }, { ip: "x') OR 1=1", traps: 9 }] : [{ path: "/Config.js", caught: 4 }, { path: "/about", caught: 4 }] });
    };
    try {
      const out = await tick({ LABYRINTH_KV: kv, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t" }, { now: NOW });
      return { out, store, written, asked };
    } finally {
      globalThis.fetch = real;
    }
  };
  const { out, store, written, asked } = await run();
  assert.equal(out.note, "decide: 2 paths trapped, 0 clients named");
  assert.deepEqual(JSON.parse(store.get(KEYS.decisions)).bait.map((b) => [b.path, b.target]), [["/config.js", "Config files"], ["/info.php", "Server details"]]);
  // Only checked addresses that met two traps go into the question.
  assert.match(asked[1], /IN \('192\.0\.2\.1', '192\.0\.2\.2', '192\.0\.2\.3', '192\.0\.2\.4'\)/);
  const down = await run(null, true);
  assert.deepEqual(JSON.parse(down.store.get(KEYS.decisions)).bait.map((b) => b.path), ["/info.php"]);
  assert.ok(!written.includes(KEYS.rules));
  const off = await run({ ...emptyRules(), paused: { pacing: false, learning: false, deciding: true } });
  assert.ok(!off.store.has(KEYS.decisions));
});

test("the page lists what was decided with a way back, and asks only about the rest", async () => {
  const { learn } = await import("../src/learn.js");
  const evil = '/a"><img src=x>.php';
  const store = new Map([
    [KEYS.inbox, JSON.stringify({ v: 1, labels: [], bait: [path("/about"), path("/frob/two"), path("/info.php"), path(evil, { sure: 1 })] })],
    [KEYS.decisions, JSON.stringify({ v: 1, bait: [{ path: "/trace.axd", at: NOW, why: "<b>why</b>" }] })],
    [KEYS.looked, JSON.stringify({ v: 1, paths: { "/frob/two": { at: NOW, state: "found", goes: "Frob", what: "A page", who: "scanners", sure: "medium", sources: ["https://docs.example.org/a"] } } })],
  ]);
  const kv = { get: async (k, o) => (store.has(k) ? (o && o.type === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
  const ctx = { base: "", home: "/", url: new URL("https://s.test/learn"), session: { email: "o@s.test", exp: 9e9 }, token: "tok" };
  const env = { LABYRINTH_KV: kv };
  const show = async (form) => await learn(new Request("https://s.test/learn"), env, { ...ctx, form });
  const html = await (await show()).text();
  assert.match(html, /1 suggestion needs you/);
  assert.match(html, /Left to you: Nothing in the name says/);
  assert.match(html, /Left alone<\/td><td><code>\/about</);
  assert.ok(html.includes(`value="${baitId("/trace.axd")}"`));
  assert.ok(!html.includes("<img src=x>") && !html.includes("<b>why</b>"));
  // How much each new bait caught, matched up here and never put in a query.
  const real = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => (sent.push(String(init.body)), Response.json({ data: [{ path: "/Trace.axd", n: 1200 }, { path: "/trace.axd", n: 34 }] }));
  try {
    const counted = await (await learn(new Request("https://s.test/learn"), { ...env, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t" }, ctx)).text();
    assert.match(counted, /data-v="1234">1,234</);
    assert.ok(sent.length === 1 && !sent[0].includes("trace"));
  } finally {
    globalThis.fetch = real;
  }
  // Undo is one press, and changes the owner's document only.
  const before = store.get(KEYS.decisions);
  const res = await show(new Map([["do", "dismiss"], ["id", baitId("/trace.axd")]]));
  assert.equal(res.status, 303);
  assert.equal(store.get(KEYS.decisions), before);
  assert.ok(!(await (await show()).text()).includes("/trace.axd"));
});

test("a path says how far it is from being settled, and a health check never is", () => {
  assert.deepEqual(caughtOf({ path: "/portal/x", ips: 3, caught: 0 }), { caught: 0, ips: 3, needed: 3 });
  assert.deepEqual(caughtOf({ path: "/portal/x", ips: 11, caught: 5 }), { caught: 5, ips: 11, needed: 6 }, "half of them, where there are many");
  for (const p of ["/api/health", "/healthz", "/api/status", "/ping"]) {
    assert.equal(caughtOf({ path: p, ips: 9, caught: 9 }).needed, 0, p);
    assert.equal(judgeBait({ path: p, ips: 9, sure: 9, caught: 9, clients: [] }).clear, false, p);
  }
});
