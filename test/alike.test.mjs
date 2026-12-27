// Two installations of this public code must not look alike, or one search finds them all.
// Asks made-up installations for the same addresses and compares what they say.
import test from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { mannerOf } from "../src/manner.js";
import { PLACES } from "../src/places.js";
import { groupOf } from "../src/trials.js";
import { KINDS, makePages, makeStory } from "../src/company-kit.js";

console.log = () => {};
const NOW = Date.UTC(2026, 11, 27, 9, 30);
Date.now = () => NOW;
const HOST = "firm.test";
const NAMES = ["api", "staging", "docs", "backup", "ci", "status", "old", "portal"];
const sites = { v: 1, sites: [{ host: HOST, name: "", at: 1, minotaur: true, api: true, names: NAMES.map((name) => ({ name, at: 1 })) }] };
// The same story for all of them. What differs is then the installation's own doing.
const story = {
  name: "Firm Example",
  app: "orders",
  on: ["vite", "shell"],
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name) => ({ name, role: "Support" })),
  servers: [["db", "Main database"], ["web", "Website"], ["files", "Shared files"]].map(([kind, use]) => ({ name: `orders-${kind}-1`, use })),
};
const SEEDS = ["0123456789abcdef", "f00dfeedcafe4321", "1a2b3c4d5e6f7081", "9b8a7c6d5e4f3021", "77aa66bb55cc44dd"].map((s) => s.repeat(4));
const [A, B] = SEEDS;

async function ask(seed, path, { method = "GET", headers = {}, body: sent, trials = null, ip = "203.0.113.9" } = {}) {
  const waits = [];
  const env = {
    LABYRINTH_SEED: seed, LABYRINTH_KEY: seed.slice(0, 40), LABYRINTH_COMPANY_HOSTS: HOST,
    LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3",
    LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : key === KEYS.maze ? { v: 1, trials } : null) },
  };
  const [, name, rest] = /^([a-z]*)(\/.*)$/.exec(path);
  const request = new Request(`https://${name ? `${name}.` : ""}${HOST}${rest}`, { method, body: sent, headers: { "cf-connecting-ip": ip, "user-agent": "x", ...headers } });
  const site = withLabyrinth({ fetch: async () => new Response("", { status: 404 }) }, { story });
  const res = await site.fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const body = await res.text();
  await Promise.all(waits);
  return { status: res.status, headers: Object.fromEntries(res.headers), body };
}

// How many of a hundred lines may be the same in two installations. This is where the code
// stands, and a number may only go down. Going up needs a reason, written next to it.
const MOST = {
  "/.env": 80, "/.env.bak": 77, "/config.json": 88, "/config.yml": 87, "/wp-config.php": 80, "/backup.sql": 62,
  // What the format or the program itself writes.
  "/.git/config": 100, "/.aws/config": 100, "/.claude/settings.json": 72, "/.cursor/mcp.json": 82, "/wp-login.php": 100, "staging/@vite/client": 96, "staging/package.json": 90,
  "/.git/logs/HEAD": 0, "/.aws/credentials": 67, "/.vscode/sftp.json": 86,
  "/swagger.json": 98, "/openapi.json": 98, "/swagger/": 92, "/api/v1/users": 0, "/api/v1/customers": 0, "/api/v1/orders": 0, "/api/v1/export/invoices.csv": 0, "/api/v1/admin/keys": 0, "/v1/models": 0, "/api/tags": 0, "/actuator/env": 0,
  "/login": 92, "/admin": 38, "/intranet/": 43, "/docs/environments.md": 67,
  "old/": 94, "old/info.php": 96, "old/server-status": 97, "old/logs/error.log": 0,
  // It was 60 for the variant that this visitor used to get, and always 70 for the first one,
  // which is now what everybody gets.
  "old/.bash_history": 70,
  "backup/": 44, "ci/": 50, "status/": 91, "docs/": 91, "api/": 0, "portal/portal": 100,
};
const linesOf = (text) => [...new Set(text.split("\n").map((line) => line.trim()).filter((line) => line.length > 3))];

test("the same address says something else in another installation, and the same in this one", async () => {
  await Promise.all(
    Object.entries(MOST).map(async ([path, most]) => {
      const [one, two, again] = await Promise.all([ask(A, path), ask(B, path), ask(A, path)]);
      assert.equal(one.body, again.body, `${path} changes between visits`);
      assert.ok(one.status !== 404 && one.body, `${path} is not there any more`);
      const theirs = new Set(linesOf(two.body));
      const mine = linesOf(one.body);
      const share = Math.round((100 * mine.filter((line) => theirs.has(line)).length) / mine.length);
      assert.ok(share <= most, `${path}: ${share} of 100 lines are the same, at most ${most} were`);
      for (const got of [one, two]) assert.doesNotMatch(got.body + JSON.stringify(got.headers), /labyrinth|minotaur|daedalus/i, path);
    })
  );
});

test("nor does any of the choices that the maze tries make them more alike", async () => {
  const ip = Array.from({ length: 200 }, (_, i) => `10.7.${i}.9`).find((one) => groupOf(one, 0) === 3);
  const where = { old: ["old/info.php", "old/server-status", "old/logs/error.log", "old/.bash_history"], files: ["/.env", "/.env.bak", "/config.json", "/.claude/settings.json", "/.cursor/mcp.json"] };
  const more = [];
  for (const { key, part, choices } of Object.values(PLACES).filter(({ part }) => where[part])) {
    for (const c of choices.keys()) {
      forget();
      const trials = { salt: "0123456789abcdef".repeat(2), on: true, research: 0, now: { [key]: { "*": choices.map((_, i) => (i === c ? 1 : 0)) } } };
      for (const path of where[part]) {
        const [one, two] = await Promise.all([A, B].map((seed) => ask(seed, path, { trials, ip })));
        const theirs = new Set(linesOf(two.body));
        const mine = linesOf(one.body);
        const share = Math.round((100 * mine.filter((line) => theirs.has(line)).length) / mine.length);
        if (share > MOST[path]) more.push(`${key} ${c}, ${path}: ${share} of 100 lines are the same, at most ${MOST[path]} were`);
      }
    }
  }
  assert.deepEqual(more, []);
});

test("no header is the same in five of them, and JSON is not laid out alike", async () => {
  const layouts = new Set();
  for (const path of ["/.env", "/login", "/api/v1/users", "api/nothing"]) {
    const all = await Promise.all(SEEDS.map((seed) => ask(seed, path)));
    for (const name of new Set(all.flatMap((got) => Object.keys(got.headers)))) {
      if (["content-type", "x-content-type-options", "content-length"].includes(name)) continue;
      assert.ok(new Set(all.map((got) => got.headers[name])).size > 1, `${path}: ${name} is ${all[0].headers[name]} in each`);
    }
    if (path.includes("api")) for (const got of all) layouts.add((/^[[{](\n[ \t]+)?/.exec(got.body) || [])[1] || "one line");
  }
  assert.ok(layouts.size >= 3, [...layouts].map((l) => JSON.stringify(l)).join());
  assert.ok(!layouts.has("\n "), "one space, as nobody writes it");
});

// What a program would search for: the sentences, wherever they stand, without the numbers.
const plainOf = (text) => text.replace(/https?:\/\/\S+|[0-9a-f]{8,}|\d+/gi, "#").trim();
const sentencesOf = ({ body, headers }) => {
  const out = [];
  const walk = (value) => (value && typeof value === "object" ? Object.values(value).forEach(walk) : typeof value === "string" && / /.test(value.trim()) && out.push(plainOf(value)));
  if (/json/.test(headers["content-type"])) walk(JSON.parse(body));
  else for (const line of body.replace(/<style>[\s\S]*?<\/style>|<title>.*<\/title>/g, "").replace(/<[^>]*>/g, "\n").split("\n")) if (/\w \w+ \w/.test(line)) out.push(plainOf(line));
  return [...new Set(out)];
};
test("the modules of the maze do not say the same in every installation", async () => {
  const json = { accept: "application/json" };
  const all = await Promise.all(SEEDS.map(async (seed) => {
    const [, key] = /(app-[0-9a-f]{20})/.exec((await ask(seed, "/.env")).body);
    const has = { "x-api-key": key };
    return {
      "/requests": await ask(seed, "/requests"),
      "/requests as JSON": await ask(seed, "/requests", { headers: json }),
      "a request": await ask(seed, "/requests", { method: "POST", body: '{"reason":"x"}', headers: { ...json, "content-type": "application/json", "content-length": "14" } }),
      "/api/v1/keys/renew": await ask(seed, "/api/v1/keys/renew", { method: "POST", headers: has }),
      "/api/v1/payouts": await ask(seed, "/api/v1/payouts", { headers: has }),
      "/backup/key-notes.txt": await ask(seed, "/backup/key-notes.txt"),
      "/api/v1/export/invoices.csv": await ask(seed, "/api/v1/export/invoices.csv"),
    };
  }));
  for (const what of Object.keys(all[0])) {
    const said = all.map((one) => sentencesOf(one[what]));
    assert.ok(said.every((list) => list.length), `${what} says nothing`);
    for (const sentence of said[0]) assert.ok(!said.every((list) => list.includes(sentence)), `${what}: "${sentence}" in each of them`);
  }
  // An answer that a program made has no day on which it was last changed.
  for (const [i, one] of all.entries()) {
    for (const what of ["/requests as JSON", "a request"]) {
      const { headers, body } = one[what];
      assert.deepEqual([headers["last-modified"], headers.etag], [undefined, undefined], what);
      assert.equal(headers["cache-control"], one["/api/v1/payouts"].headers["cache-control"], what);
      const [layout] = /^[[{](\n[ \t]+)?/.exec(body);
      assert.equal(layout, /^[[{](\n[ \t]+)?/.exec(one["/api/v1/payouts"].body)[0], `${what}, ${i}`);
    }
  }
});

test("the front pages of made-up companies share no line of their stylesheet and no class", () => {
  for (const site of ["full", "small"]) {
    const [{ id: kind }] = KINDS;
    const story = makeStory("s".repeat(40), HOST, { name: "Example Co", kind, site, made: 1798300000 });
    const { "/": html } = makePages(story).pages;
    const all = SEEDS.map((seed) => mannerOf(seed, HOST).page(html));
    const classes = (page) => new Set([...page.matchAll(/ class="([^"]*)"/g)].flatMap((m) => m[1].split(" ")));
    const rules = (page) => new Set(/<style>([\s\S]*?)<\/style>/.exec(page)[1].replace(/\s+/g, "").split("}").filter((rule) => rule.length > 40));
    for (const of of [classes, rules]) {
      const [first, ...others] = all.map(of);
      assert.ok(first.size > 2, site);
      for (const one of first) assert.ok(!others.every((other) => other.has(one)), `${site}: ${one}`);
    }
    for (const page of all) assert.deepEqual(page.replace(/<style>[\s\S]*?<\/style>|<[^>]*>/g, " ").split(/\s+/).filter(Boolean).sort(), html.replace(/<style>[\s\S]*?<\/style>|<[^>]*>/g, " ").split(/\s+/).filter(Boolean).sort());
  }
});

// One owner's sites, with one secret for all. Nobody is to see that they belong together.
test("two sites of one installation do not look alike either", async () => {
  const hosts = ["one.test", "two-shop.test", "third.example.net", "four.test", "fifth.test"];
  const list = { v: 1, sites: hosts.map((host) => ({ host, name: "", at: 1, minotaur: false, api: false, names: [] })) };
  const visit = async (host, path) => {
    const waits = [];
    const env = { LABYRINTH_SEED: A, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? list : null) } };
    const res = await withLabyrinth({ fetch: async () => new Response("", { status: 404 }) }).fetch(new Request(`https://${host}${path}`, { headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x" } }), env, { waitUntil: (p) => waits.push(p) });
    const body = await res.text();
    await Promise.all(waits);
    return { body, headers: Object.fromEntries(res.headers) };
  };
  // These two are the same on every real server as well.
  const everywhere = ["/.git/HEAD", "/wp-login.php"];
  const layouts = new Set();
  for (const path of ["/.env", "/config.json", "/config.yml", "/wp-config.php", "/backup.sql", "/.git/config", "/.git/logs/HEAD", "/.aws/credentials", "/.vscode/sftp.json", "/id_rsa", "/admin", "/v1/models", "/api/tags", "/backup.zip", ...everywhere]) {
    const all = await Promise.all(hosts.map((host) => visit(host, path)));
    // Where only the name of the app differs, two of five may draw the same one.
    if (!everywhere.includes(path)) assert.ok(new Set(all.map((got) => got.body)).size >= hosts.length - (path === "/.git/config" ? 1 : 0), `${path} is the same on two sites`);
    for (const name of new Set(all.flatMap((got) => Object.keys(got.headers)))) {
      if (["content-type", "x-content-type-options", "content-length"].includes(name)) continue;
      assert.ok(new Set(all.map((got) => got.headers[name])).size > 1, `${path}: ${name} is ${all[0].headers[name]} on each`);
    }
    if (path === "/v1/models") for (const got of all) layouts.add((/^[[{](\n[ \t]+)?/.exec(got.body) || [])[1] || "one line");
  }
  assert.ok(layouts.size > 1);
  const waits = hosts.map((host) => mannerOf(A, host).time(45000, "/.env", { random: () => 0.5 }));
  assert.equal(new Set(waits).size, hosts.length);
});

test("waits are not whole half seconds, nor the same elsewhere", () => {
  for (const path of ["/.env", "/backup.sql", "/wp-login.php", "/api/v1/users"]) {
    const all = SEEDS.map((seed) => mannerOf(seed, HOST).time(45000, path, { random: () => 0.5 }));
    assert.equal(new Set(all).size, SEEDS.length);
    assert.ok(all.filter((ms) => ms % 500 === 0).length < 2, String(all));
  }
});

test("a HEAD says what the GET says, and a mark that is sent is honored", async () => {
  let marked = 0;
  await Promise.all(
    [A, B].flatMap((seed) => Object.keys(MOST).map(async (path) => {
      const [head, get] = await Promise.all([ask(seed, path, { method: "HEAD" }), ask(seed, path)]);
      // A place in the line is given on a GET only.
      const same = (got) => Object.fromEntries(Object.entries(got.headers).filter(([name]) => !/request-id|trace-id|correlation-id/.test(name) && !(name === "content-length" && path.includes("/export/"))));
      assert.deepEqual([head.status, same(head)], [get.status, same(get)], path);
      if (get.status !== 200) return;
      const { etag, "last-modified": at } = get.headers;
      for (const [name, value] of [["if-none-match", etag], ["if-modified-since", etag ? "" : at]]) {
        if (!value) continue;
        marked++;
        const got = await ask(seed, path, { headers: { [name]: value } });
        assert.deepEqual([got.status, got.body, got.headers.etag, got.headers["content-type"], got.headers["content-length"]], [304, "", etag, undefined, undefined], path);
        const other = await ask(seed, path, { headers: { [name]: name === "if-none-match" ? '"other"' : "Mon, 01 Jan 2001 00:00:00 GMT" } });
        assert.deepEqual([other.status, other.body], [200, get.body], path);
      }
    }))
  );
  assert.ok(marked > 10, String(marked));
});

test("everything on the API's name has one way of answering, a thing that is not there too", async () => {
  for (const seed of SEEDS) {
    const all = await Promise.all(["api/", "api/nothing", "api/api/v1/users", "api/api/v1/orders", "api/api/v1/admin/keys", "api/api/v1/export/invoices.csv"].map((path) => ask(seed, path)));
    const ways = new Set(all.map((got) => JSON.stringify([got.headers["cache-control"], got.headers["x-robots-tag"], got.headers.vary, got.headers["content-type"], Object.keys(got.headers).filter((name) => /-id$/.test(name)), (/^[[{](\n[ \t]+)?/.exec(got.body) || [])[1]])));
    assert.equal(ways.size, 1, [...ways].join("\n"));
    assert.deepEqual([all[1].status, JSON.parse(all[1].body)], [404, { error: "not found" }]);
  }
});

test("an old server names one PHP on its page and in its headers, and files are marked by what is in them", async () => {
  const seen = new Set();
  for (const seed of SEEDS) {
    const got = await ask(seed, "old/info.php");
    const [, version] = /PHP Version (7\.4\.\d\d)</.exec(got.body);
    assert.equal(got.headers["x-powered-by"], `PHP/${version}`);
    seen.add(version);
  }
  assert.ok(seen.size > 1);
  // What the server works on is marked by what is in it, a file as it is by its length and its time.
  const marks = await Promise.all(["staging/@vite/client", "staging/@vite/env", "staging/package.json"].map((path) => ask(A, path)));
  for (const { headers } of marks.slice(0, 2)) assert.match(headers.etag, /^W\/"[0-9a-f]+-[A-Za-z0-9+/]{27}"$/);
  assert.notEqual(marks[0].headers.etag.split("-")[1], marks[1].headers.etag.split("-")[1]);
  assert.equal(marks[2].headers.etag, `W/"${marks[2].body.length}-${Date.parse(marks[2].headers["last-modified"])}"`);
});
