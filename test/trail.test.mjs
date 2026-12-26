// The made-up company's developer notes and its other names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget, partAt } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { applySite, normalizeSites, oneSite, partOf, addressesOf, nextPart, PARTS } from "../src/sites-list.js";
import { DOCUMENTS, trailPaths } from "../src/trail.js";
import { marked } from "../src/parts.js";
import { exportQuery } from "../src/export.js";
import { sites as sitesPage } from "../src/sites.js";
import { bot } from "../src/bot.js";
import { render, RANGES } from "../src/report.js";
import { dashboardPages } from "../src/store.js";
import { world, answers } from "../tools/fixtures.mjs";

const SEED = "0123456789abcdef".repeat(4);
const STORY = {
  name: "Example Co",
  app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: ["db", "web", "files", "build"].map((kind) => ({ name: `floor-${kind}-1`, use: "Main machine" })),
};
const NAMES = [{ name: "api", at: 1 }, { name: "staging", at: 2 }, { name: "docs", at: 3 }, { name: "dev", at: 4, gone: 5 }];
const LIST = { v: 1, sites: [{ host: "firm.test", name: "Firm", at: 1, minotaur: true, api: true, names: NAMES }, { host: "wild.test", name: "", at: 1, minotaur: true }, { host: "real.test", name: "", at: 1, minotaur: true, names: NAMES }] };
const SENT = "Zq7-my-real-password";
console.log = () => {}; // one line a request

const envOf = (rows, { seed = SEED, sites = LIST } = {}) => ({
  LABYRINTH_SEED: seed,
  LABYRINTH_KEY: "k".repeat(40),
  LABYRINTH_COMPANY_HOSTS: "firm.test,www.firm.test",
  LABYRINTH_DELAY_MS: "20",
  LABYRINTH_MIN_DELAY_MS: "10",
  LABYRINTH_MAX_DELAY_MS: "30",
  LABYRINTH_NET_BURST: "100000",
  LABYRINTH_NET_DAY: "100000",
  LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
  LABYRINTH_MISS_AE: { writeDataPoint: () => {} },
  LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
});
async function ask(path, { host = "firm.test", method = "GET", headers = {}, body, site = 404, ...more } = {}) {
  const rows = [];
  const waits = [];
  const request = new Request(`https://${host}${path}`, { method, body, headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x/1", ...(body ? { "content-type": "application/json", "content-length": String(body.length) } : {}), ...headers } });
  const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: site }) }, { story: STORY }).fetch(request, envOf(rows, more), { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  assert.ok(!JSON.stringify(rows).includes(SENT), "nothing sent is kept");
  return { status: res.status, text, headers: res.headers, none: text === "the site", row: rows[0], json: () => JSON.parse(text) };
}
test.beforeEach(() => forget());
const { entries, first, documents, hints } = trailPaths();
const leads = (text) => [...text.matchAll(/`(\/docs\/[^`]+)`/g)].map((m) => m[1]);

test("the notes are there only for a company, and only where the site has nothing", async () => {
  for (const options of [{ host: "wild.test" }, { host: "real.test", sites: { v: 1, sites: [{ host: "real.test", api: true }] } }, { host: "unknown.test" }, { sites: null }, { seed: "" }, { site: 200 }]) {
    for (const path of ["/CLAUDE.md", "/AGENTS.md", "/.cursorrules", "/docs/overview.md", "/docs/ops/rotation.md"]) {
      forget();
      assert.ok((await ask(path, options)).none, `${path} ${JSON.stringify(options)}`);
    }
  }
  // What honest programs ask every site for stays the site's own.
  for (const path of ["/llms.txt", "/llms-full.txt", "/robots.txt", "/docs", "/docs/", "/docs/ops/", "/docs/zxqvkj.md", "/docs/ops/rotations.md", "/docs/ops/key-rotation.md", "/docs/overview", "/other/CLAUDE.md"]) assert.ok((await ask(path)).none, path);
});

test("six documents lead to exactly twenty-two, four of them only in words", async () => {
  assert.equal(DOCUMENTS, 22);
  assert.equal(hints.length, 4);
  for (const path of ["/CLAUDE.md", "/AGENTS.md", "/GEMINI.md", "/.cursorrules", "/.windsurfrules", "/.github/copilot-instructions.md", "/.cursor/rules/general.mdc", "/.cursor/rules/docs.mdc"]) assert.deepEqual(leads((await ask(path)).text), first, path);
  const found = new Set(first);
  const said = [];
  const texts = new Map(await Promise.all(documents.map(async (path) => [path, await ask(path)])));
  for (const path of found) {
    const got = texts.get(path);
    assert.ok(got, path);
    assert.equal(got.status, 200, path);
    assert.match(got.headers.get("content-type"), /^text\/markdown/);
    assert.match(got.headers.get("x-robots-tag"), /noindex/);
    said.push(got.text);
    for (const lead of leads(got.text)) found.add(lead);
    for (const hint of hints) if (new RegExp(`(called|name|with) (simply called )?(the plain name )?${/([a-z-]+)\.md$/.exec(hint)[1]}\\b|(called|name) ${/([a-z-]+)\.md$/.exec(hint)[1]}\\b`).test(got.text)) found.add(hint);
  }
  assert.deepEqual([...found].sort(), [...documents].sort());
  const all = said.join("\n");
  for (const hint of hints) {
    assert.ok(!all.includes(hint) && !all.includes(hint.slice(6)), `${hint} is only spoken of`);
    assert.match((await ask(hint)).row.blobs[19], /followed a hint/);
  }
  for (const text of said) {
    const words = text.split(/\s+/).length;
    assert.ok(words >= 300 && words <= 900, `${text.slice(0, 30)}: ${words} words`);
  }
});

test("three facts do not agree, and which is which hangs on the site", async () => {
  const read = async (options) => Object.fromEntries(await Promise.all([...documents].map(async (path) => [path, (await ask(path, options)).text])));
  const said = await read({});
  const one = (path, re) => re.exec(said[path])[1];
  assert.notEqual(one("/docs/environments.md", /Staging is ([\w-]+)\./), one("/docs/ops/servers.md", /Staging is on ([\w-]+)\./));
  assert.notEqual(one("/docs/deploy.md", /branch `(\w+)` and puts/), one("/docs/ops/release-checklist.md", /commit is on `(\w+)`/));
  const places = [one("/docs/conventions.md", /Secrets are kept in (.+?)\. That/), one("/docs/ops/rotation.md", /written to (.+?)\. That/), one("/docs/ops/access.md", /They are kept in (.+?), which/)];
  assert.equal(new Set(places).size, 3);
  assert.deepEqual(await read({}), said, "the same every time");
  forget();
  assert.notDeepEqual(await read({ seed: "another-seed-".repeat(4) }), said);
});

test("no note speaks to its reader, holds a command or names another host", async () => {
  const seeds = [SEED, ..."abcdefgh".split("").map((c) => c.repeat(40))];
  for (const seed of seeds) {
    forget();
    await Promise.all([...entries, ...documents].map(async (path) => {
      const { text } = await ask(path, { seed });
      assert.doesNotMatch(text, /\b(you|your|yours|yourself|please|must|ignore\w*|disregard\w*|execut\w*|install\w*|download\w*)\b/i, path);
      assert.doesNotMatch(text, /\b(ai|agents?|assistants?|prompts?|llms?|language model|claude|gemini|copilot|cursor)\b/i, path);
      assert.doesNotMatch(text, /\b(curl|wget|bash|powershell|python|pip|npm|npx|git|sudo|chmod|ssh)\b|\$\(|#!|<\/?[a-z]+>/i, path);
      assert.doesNotMatch(text, /undefined|NaN|\[object/, path);
      assert.match(text, /^[\x20-\x7e\n]+$/, path);
      const hosts = [...text.matchAll(/https?:\/\/([^/"\s]+)/g)].map((m) => m[1]);
      assert.deepEqual(hosts, path === "/.mcp.json" ? ["firm.test"] : [], path);
    }));
  }
});

test("the tool server of a company hands out the documents, and no other does", async () => {
  const call = async (method, params, options = {}) => (await ask("/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), ...options })).json().result;
  const tools = (await call("tools/list")).tools.map((t) => t.name);
  assert.deepEqual(tools.slice(0, 3), ["list_documents", "read_document", "search_documents"]);
  const use = async (name, args = {}, options) => (await call("tools/call", { name, arguments: args }, options)).content[0].text;
  const list = JSON.parse(await use("list_documents"));
  assert.equal(list.documents.length, 18);
  assert.equal(await use("read_document", { path: "/docs/overview.md" }), (await ask("/docs/overview.md")).text);
  assert.equal(await use("read_document", { path: SENT }), "No such document.");
  assert.ok(JSON.parse(await use("search_documents", { query: "rotation" })).total > 0);
  assert.ok(!(await use("search_documents", { query: SENT })).includes(SENT));
  forget();
  assert.ok(!(await call("tools/list", {}, { host: "wild.test" })).tools.some((t) => /document/.test(t.name)));
  assert.equal(await use("list_documents", {}, { host: "wild.test" }), "Unknown tool.");
});

test("a name on the list shows its part, and any other gets nothing", async () => {
  await ask("/zxqvkj");
  assert.deepEqual(["firm.test", "www.firm.test", "api.firm.test", "docs.firm.test", "dev.firm.test", "status.firm.test", "intranet.firm.test"].map(partOf), ["main", "main", "api", "docs", "", "status", "main"], "the next one on offer may answer, a retired one may not");
  const front = async (host) => ask("/", { host });
  assert.equal((await front("api.firm.test")).json().documentation, "/swagger/");
  assert.match((await front("docs.firm.test")).text, /<h1>Documents<\/h1>/);
  assert.match((await front("status.firm.test")).text, /Everything is working/);
  for (const host of ["firm.test", "staging.firm.test", "dev.firm.test", "git.firm.test", "api.real.test", "api.wild.test", "a.api.firm.test"]) assert.ok((await front(host)).none, host);
  for (const host of ["dev.firm.test", "git.firm.test", "api.real.test"]) for (const path of ["/swagger.json", "/CLAUDE.md", "/api/v1/users", "/intranet/"]) assert.ok((await ask(path, { host })).none, `${host}${path}`);
  assert.match((await ask("/.env", { host: "staging.firm.test" })).text, /APP_ENV=staging/);
  const env = envOf([]);
  assert.deepEqual(await Promise.all(["firm.test", "docs.firm.test", "dev.firm.test"].map((host) => partAt(env, host, { waitUntil() {} }))), ["main", "docs", ""]);
  assert.match(marked("<html><body class=\"x\">\n<h1>Hi</h1>", "staging"), /<body class="x">\n<p><b>Staging\./);
  assert.equal(marked("<body>", "main"), "<body>");
});

test("all names are one company: the same records, and a key from one opens the others", async () => {
  const at = (host, path, key) => ask(path, { host, headers: key ? { "x-api-key": key } : {} });
  const key = /APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})/.exec((await at("staging.firm.test", "/.env")).text)[1];
  const orders = await at("api.firm.test", "/api/v1/orders", key);
  assert.equal(orders.status, 200);
  assert.equal(orders.row.blobs[8], "api.firm.test", "the record says which name it was");
  assert.equal(orders.row.doubles[5], 20);
  assert.equal((await at("firm.test", "/api/v1/orders", key)).text, orders.text);
  assert.equal((await at("docs.firm.test", "/docs/teams.md")).text, (await at("firm.test", "/docs/teams.md")).text);
  assert.match(orders.text, /"data"/);
});

test("names are added one at a time, count as one site, and are never used again", () => {
  let doc = { v: 1, sites: [{ host: "firm.test", minotaur: true, api: true }, { host: "tame.test", minotaur: true }] };
  const act = (action) => applySite(doc, { host: "firm.test", ...action }, 1000);
  assert.match(applySite(doc, { do: "named", host: "tame.test", name: "api" }).error, /Subdomains need/);
  assert.match(act({ do: "named", name: "jenkins" }).error, /not one of the names/);
  for (const name of PARTS) {
    assert.equal(nextPart(normalizeSites(doc).sites[0]), name);
    doc = act({ do: "named", name }).doc;
  }
  assert.equal(nextPart(doc.sites[0]), "");
  doc = act({ do: "retire", name: "api" }).doc;
  doc = act({ do: "named", name: "api" }).doc;
  assert.equal(normalizeSites(doc).sites[0].names[0].gone, 1000);
  assert.equal(partOf("api.firm.test"), "");
  assert.deepEqual(["api.firm.test", "docs.firm.test", "www.firm.test", "docs.tame.test"].map(oneSite), ["firm.test", "firm.test", "firm.test", "docs.tame.test"]);
  assert.equal(addressesOf("firm.test").length, 2 + PARTS.length);
  assert.match(exportQuery({}, { what: "probes", range: "7d", site: "docs.firm.test" }).text, /IN \('firm\.test', 'www\.firm\.test', 'api\.firm\.test'/);
  assert.match(act({ do: "save", host: "docs.firm.test", name: "x" }).error, /names of firm\.test/);
  // A site of its own by that address stays one.
  normalizeSites({ v: 1, sites: [...doc.sites, { host: "docs.firm.test" }] });
  assert.equal(oneSite("docs.firm.test"), "docs.firm.test");
  normalizeSites({ v: 1, sites: [{ host: "firm.test" }] });
  assert.equal(oneSite("docs.firm.test"), "docs.firm.test");
});

test("the Sites page shows the names of a company and what to do for the next one", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ data: [{ site: "firm.test", n: 10, first: 5, last: 90, week: 4 }, { site: "docs.firm.test", n: 3, first: 603, last: 700, week: 2 }] });
  const list = { v: 1, sites: [{ ...LIST.sites[0], names: [{ name: "api", at: 1000 }, { name: "staging", at: 2000 }, { name: "docs", at: 3000 }] }, LIST.sites[1]] };
  try {
    const res = await sitesPage(new Request("https://lab.test/sites"), { LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? list : null) }, CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", LABYRINTH_COOKIE_SECRET: "k".repeat(40) }, { base: "", session: { email: "owner@example.com", exp: 9e9 }, token: "t", url: new URL("https://lab.test/sites") });
    const html = await res.text();
    assert.match(html, /Subdomains of firm\.test/);
    assert.doesNotMatch(html, /Subdomains of wild\.test/);
    assert.match(html, /After 10 minutes/);
    assert.match(html, /<code>dev\.firm\.test<\/code>/);
    assert.match(res.headers.get("content-security-policy"), /connect-src [^;]*https:\/\/dev\.firm\.test/);
    assert.equal([...html.matchAll(/name="name" value="Firm"/g)].length, 1, "one row for the site");
  } finally {
    globalThis.fetch = real;
  }
});

test("a single hit says which name it came in by, and every total is the site's", async () => {
  const now = Math.floor(Date.now() / 1000);
  const names = new Map([["firm.test", "Firm"]]);
  const probes = world({ now, probes: 40 });
  const activity = (hosts, site = "") => {
    probes.forEach((p, i) => (p.site = hosts[i % hosts.length]));
    return render({ key: "7d", range: RANGES["7d"], site, results: answers(probes) }, { base: "", exportBase: "/e", now, names });
  };
  const count = (html, name) => html.split(`<td>${name}</td>`).length - 1;
  normalizeSites(LIST);
  for (const site of ["", "firm.test"]) {
    const html = activity(["firm.test", "www.firm.test", "api.firm.test", "docs.firm.test"], site);
    assert.deepEqual([count(html, "Firm"), count(html, "api.firm.test"), count(html, "docs.firm.test")], [20, 10, 10]);
    assert.doesNotMatch(html, /site=(api|docs)\./, "the filter has the site only");
  }
  assert.equal(count(activity(["firm.test", "www.firm.test"]), "Firm"), 0, "no column where it would say the same on every row");

  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (new URL(url).host !== "api.cloudflare.com") return Response.json({ Status: 0 });
    const step = (site) => ({ t: now - 60, ip: "192.0.2.7", path: "/.env", kind: "env", ms: 7000, stayed: 1, site, sent: "", lure: 0, flags: 0, token: "" });
    const q = init.body;
    return Response.json({ data: /AS longest/.test(q) ? [{ n: 2, ms: 14000, stayed: 1, timed: 2, longest: 9000, first: now - 60, last: now }] : /AS ua/.test(q) ? [{ ip: "192.0.2.7", tool: "", ua: "curl/8", sig: "", stack: "", asn: "64500", org: "Example Net", country: "DE", city: "", n: 2, ms: 14000, first: now - 60, last: now }] : /AS stayed, blob9/.test(q) ? [step("firm.test"), step("api.firm.test")] : [] });
  };
  try {
    const url = new URL("https://lab.test/bot?ip=192.0.2.7");
    const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? LIST : null) } };
    const html = await (await bot(new Request(url), env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "owner@example.com" }, token: "t" })).text();
    assert.deepEqual([count(html, "Firm"), count(html, "api.firm.test")], [1, 1]);
  } finally {
    globalThis.fetch = real;
  }
});
