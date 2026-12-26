// What a probe was after: by its address, by the trap that answered, and by what
// else the same bots wanted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterFor, targetFor, wantedAs, BY_TRAP } from "../src/classify.js";
import { votes, noteSorts } from "../src/sort.js";
import { TRAPS } from "../src/report.js";
import { TARGETS, applyAction, emptyRules, sortId } from "../src/rules.js";
import { normalizeDecisions, withDecisions } from "../src/decide.js";
import { KEYS } from "../src/store.js";
import { score } from "../src/score.js";
import { cleanCopy } from "../src/share.js";

test("every trap has its place, or is known to answer to any name", () => {
  assert.deepEqual(Object.keys(TRAPS).filter((kind) => !Object.hasOwn(BY_TRAP, kind)), [], "add the new trap to BY_TRAP");
  for (const what of Object.values(BY_TRAP)) assert.ok(what === null || TARGETS.includes(what), what);
  const kinds = {
    "Passwords and keys": ["/.git-credentials", "/.composer/auth.json", "/aws-credentials.json", "/gcp-service-account.json", "/.aws/ecs-task-credentials.json"],
    "Config files": ["/docker-compose.yml", "/docker-compose.prod.yaml", "/compose.yml"],
    "AI tools and models": ["/AGENTS.md", "/CLAUDE.md", "/.github/copilot-instructions.md"],
    "Admin logins": ["/console/", "/login.action", "/login", "/___proxy_subdomain_whm/login", "/___proxy_subdomain_cpanel"],
    "Mail server": ["/owa/auth/logon.aspx", "/ecp/Current/exporttool/x.application", "/autodiscover/autodiscover.xml"],
    "Source code": ["/README.md", "/vendor/"],
    Other: ["/", "/intranet/", "/something", "/docs/deploy.md"],
  };
  for (const [kind, paths] of Object.entries(kinds)) for (const path of paths) assert.equal(targetFor(path), kind, path);
  assert.equal(targetFor("/", "mail"), "Mail server");
  assert.equal(targetFor("/", "front"), "Exploring the fake company");
  assert.equal(targetFor("/.env", "company"), "Passwords and keys", "an address that says it goes first");
  for (const odd of ["constructor", "__proto__", "", null, undefined]) assert.equal(targetFor("/x", odd), "Other");
  assert.deepEqual([wantedAs("API details"), wantedAs("Source code"), wantedAs("Other"), wantedAs("Exploring the fake company")], ["API details", "source code", "", ""]);
});

const ip = (n) => `198.51.${n}.7`;
const plain = afterFor(emptyRules());
const did = (n, path, times = 5, kind = "") => ({ ip: ip(n), path, kind, n: times });

test("an unknown address goes by what else its bots wanted, and only when that is clear", () => {
  const asked = (path, list) => list.map((n) => ({ path, ip: ip(n) }));
  const git = [1, 2, 3].flatMap((n) => [did(n, "/.git/config"), did(n, "/.env", 1), did(n, "/odd", 1)]);
  assert.deepEqual([...votes(asked("/odd", [1, 2, 3]), git, plain)], [["/odd", { target: "Source code", of: 3, all: 3 }]]);
  assert.equal(votes(asked("/odd", [1, 2]), git, plain).size, 0, "two are not enough");
  assert.equal(votes(asked("/odd", [1, 2, 3, 4, 5]), git, plain).size, 0, "nor three of five");
  // One network with many addresses has one vote.
  const same = [1, 2, 3].map((n) => ({ path: "/odd", ip: `198.51.1.${n}` }));
  assert.equal(votes(same, same.map((r) => ({ ...r, path: "/.git/config", n: 5 })), plain).size, 0);
  // Those that ask for everything say nothing, nor do walks through the made-up company.
  const all = [1, 2, 3].flatMap((n) => [did(n, "/.git/config"), did(n, "/.env"), did(n, "/wp-login.php")]);
  assert.equal(votes(asked("/odd", [1, 2, 3]), all, plain).size, 0);
  assert.equal(votes(asked("/odd", [1, 2, 3]), [1, 2, 3].map((n) => did(n, "/intranet/", 50, "company")), plain).size, 0);
});

test("once an hour the unknown ones are sorted, which can be undone", async () => {
  const store = new Map();
  const asks = [];
  const rows = [1, 2, 3, 4].flatMap((n) => [did(n, "/.git/config"), did(n, "/Odd/thing", 1), did(n, "/it's", 1)]);
  const env = {
    CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t",
    LABYRINTH_KV: { get: async (k, how) => (store.has(k) ? (how ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) },
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, { body }) => {
    asks.push(body);
    assert.ok(!body.includes("it's"), "no odd address gets into a query");
    if (/count\(DISTINCT index1\)/.test(body)) return Response.json({ data: ["/.git/config", "/Odd/thing", "/it's", "/"].map((path) => ({ path, kind: "env", ips: "4" })) });
    if (/blob1 IN/.test(body)) return Response.json({ data: rows.filter((r) => r.path === "/Odd/thing") });
    return Response.json({ data: rows });
  };
  try {
    assert.equal(await noteSorts(env, { now: 5 }), "1 of 1 sorted");
    const doc = JSON.parse(store.get(KEYS.decisions));
    assert.deepEqual(doc.sorts, [{ id: sortId("/odd/thing"), path: "/odd/thing", target: "Source code", at: 5, why: "Of 4 networks that asked for it, 4 were mostly after this." }]);
    const after = (rules) => afterFor(withDecisions(rules, doc));
    assert.equal(after(emptyRules())("/odd/Thing", "env"), "Source code");
    // The second hour asks once and finds nothing left.
    asks.length = 0;
    assert.equal(await noteSorts(env), "nothing to sort");
    assert.equal(asks.length, 1);
    // Undone, it stays that way.
    const { rules } = applyAction(emptyRules(), { do: "dismiss", id: doc.sorts[0].id });
    assert.equal(after(rules)("/odd/thing", "env"), "Other");
    store.set(KEYS.rules, JSON.stringify(rules));
    assert.equal(await noteSorts(env), "nothing to sort");
    store.set(KEYS.rules, JSON.stringify({ ...rules, dismissed: [], paused: { deciding: true } }));
    assert.equal(await noteSorts(env), "switched off");
    // What the owner said about a path goes first.
    const said = applyAction(emptyRules(), { do: "bait", path: "/odd/thing", target: "Admin logins" }).rules;
    assert.equal(after(said)("/odd/thing", "env"), "Admin logins");
  } finally {
    globalThis.fetch = real;
  }
  for (const bad of [{ path: "x" }, { path: "/a b", target: "Source code" }, { path: "/a", target: "Other" }, { path: "/a", target: "<b>" }, null]) assert.deepEqual(normalizeDecisions({ v: 1, sorts: [bad] }).sorts, []);
});

test("walking through the made-up company is no threat by itself, and is on no shared page", () => {
  const at = Math.floor(Date.now() / 1000);
  const of = (what) => JSON.stringify(score({ seen: { total: 3, last: at, days: 1, after: [{ what, last: at }] } }, at));
  assert.equal(of("Exploring the fake company"), of("Other"));
  assert.deepEqual(cleanCopy({ after: ["Exploring the fake company", "Source code"] }).after, ["Source code"]);
});
