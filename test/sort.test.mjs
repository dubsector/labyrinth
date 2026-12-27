// What a probe was after: by its address, by the trap that answered, and by what
// else the same bots wanted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterFor, targetFor, wantedAs, BY_TRAP } from "../src/classify.js";
import { votes, noteSorts, guessTargets } from "../src/sort.js";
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
    "Passwords and keys": ["/.git-credentials", "/.composer/auth.json", "/aws-credentials.json", "/gcp-service-account.json", "/.aws/ecs-task-credentials.json", "/blog.env", "/.env.dev.local", "/.env~", "/.bash_history", "/.s3cfg", "/%2f%2eenv", "/secrets.txt_old", "/config/aws.yml", "/api_keys.json"],
    "Config files": ["/docker-compose.yml", "/docker-compose.prod.yaml", "/compose.yml", "/WEB-INF/web.xml", "/env-config.js", "/firebase-config.json", "/config.php~", "/vite.config.js", "/wrangler.toml"],
    "Server details": ["/storage/logs/laravel.log", "/actuator;/heapdump", "/old_phpinfo.php", "/phpinfo.php~", "/_ignition/health-check"],
    "AI tools and models": ["/AGENTS.md", "/CLAUDE.md", "/.github/copilot-instructions.md", "/mcp_config.json", "/bedrock.yml"],
    "Admin logins": ["/console/", "/login.action", "/login", "/___proxy_subdomain_whm/login", "/___proxy_subdomain_cpanel", "/auth/realms/master/protocol/openid-connect/certs", "/admin.php", "/adminer.php", "/Shibboleth.sso/SAML2/POST"],
    "Mail server": ["/owa/auth/logon.aspx", "/ecp/Current/exporttool/x.application", "/autodiscover/autodiscover.xml"],
    "Source code": ["/README.md", "/vendor/", "/.gitmodules", "/.github/workflows/deploy.yml", "/package.json", "/node_modules/vite/bin/vite.js", "/.vite/manifest.json", "/CVS/Root", "/%2egit/%63onfig", "/api/composer.json"],
    "Planted backdoors": ["/ok.php", "/mini.php", "/_layouts/15/spinstall0.aspx", "/images/images/cache.php", "/comments/feed/index.php", "/css/index.php", "/alfanew.PhP7", "/87.php"],
    "Break-in attempts": ["/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php", "/s/123/_/;/META-INF/maven/x/pom.properties", "/_layouts/15/ToolPane.aspx", "/@id/__vite-browser-external:x", "/proc/self/environ"],
    Other: ["/", "/intranet/", "/something", "/docs/deploy.md", "/index.php", "/contact.php", "/blog/index.php", "/shop", "/%c0", "/2024", "/keyboard", "/ok", "/awesome", "/documentary", "/s3cret-garden", "/monkey"],
  };
  for (const [kind, paths] of Object.entries(kinds)) for (const path of paths) assert.equal(targetFor(path), kind, path);
  assert.equal(targetFor("/", "mail"), "Mail server");
  assert.equal(targetFor("/", "front"), "Fake company");
  assert.equal(targetFor("/.env", "company"), "Passwords and keys", "an address that says it goes first");
  assert.equal(targetFor("/odd.php", "exploit"), "Break-in attempts", "a trap that is sure goes before a program nobody knows");
  assert.equal(targetFor("/ok.php", "php"), "Planted backdoors");
  for (const odd of ["constructor", "__proto__", "", null, undefined]) assert.equal(targetFor("/x", odd), "Other");
  assert.deepEqual([wantedAs("API details"), wantedAs("Source code"), wantedAs("Other"), wantedAs("Fake company")], ["API details", "source code", "", ""]);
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

test("a waiting path nobody knows is guessed by the company it keeps", async () => {
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t" };
  const open = [{ path: "/odd/thing", target: "Other" }, { path: "/ok.php", target: "Planted backdoors" }, { path: "/it's", target: "Other" }, { path: "/walk", target: "Other" }];
  const rows = [{ path: "/Odd/thing" }, { path: "/ok.php" }, { path: "/it's" }, { path: "/walk" }];
  const real = globalThis.fetch;
  const asks = [];
  globalThis.fetch = async (url, { body }) => {
    asks.push(body);
    assert.ok(!body.includes("it's") && !body.includes("ok.php"));
    // One network of three addresses is one bot, and that is enough for a guess.
    if (/blob1 IN/.test(body)) return Response.json({ data: [1, 2, 3].map((n) => ({ path: "/Odd/thing", ip: `198.51.1.${n}` })).concat({ path: "/walk", ip: ip(9) }) });
    return Response.json({ data: [did(1, "/.git/config"), did(1, "/.env", 1), did(9, "/intranet/", 9, "company")] });
  };
  try {
    assert.equal(await guessTargets(env, open, rows, "FROM misses WHERE blob2 = 'GET'", emptyRules()), 1);
    assert.deepEqual(open.map((s) => [s.target, Boolean(s.guess)]), [["Source code", true], ["Planted backdoors", false], ["Other", false], ["Other", false]]);
    asks.length = 0;
    assert.equal(await guessTargets(env, [open[1]], rows, "", emptyRules()), 0);
    assert.equal(asks.length, 0, "nothing is asked when every name is known");
  } finally {
    globalThis.fetch = real;
  }
});

test("walking through the made-up company is no threat by itself, and is on no shared page", () => {
  const at = Math.floor(Date.now() / 1000);
  const of = (what) => JSON.stringify(score({ seen: { total: 3, last: at, days: 1, after: [{ what, last: at }] } }, at));
  assert.equal(of("Fake company"), of("Other"));
  assert.deepEqual(cleanCopy({ after: ["Fake company", "Source code"] }).after, ["Source code"]);
});
