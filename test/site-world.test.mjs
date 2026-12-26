// Two sites with a seed must not look like the same hand made them, each has
// to say the same thing every time, and a company shows only where it belongs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { labyrinth } from "../src/trap.js";
import { withLabyrinth, forget } from "../src/index.js";
import { createLures } from "../src/lures.js";
import { turnWorld, LISTED } from "../src/decoys.js";
import { PLAIN, PHRASES, companyHosts, readStory, worldOf } from "../src/world.js";
import { faults, noteFaults } from "./lint.mjs";

const SEED = "0123456789abcdef0123456789abcdef";
const KEY = "a key for the lures, 32 characters or more";
const ONE = "one.example.com";
const TWO = "two.example.net";
const STORY = {
  name: "Example Co",
  app: "floor",
  people: [{ name: "Wilma", role: "Operations" }, { name: "Xaver", role: "Support" }, { name: "Yolanda", role: "Finance" }, { name: "Zeno", role: "Development" }],
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};

async function ask(host, path, options = {}) {
  let hit = null;
  const request = new Request(`https://${host}${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } });
  const res = labyrinth(request, { delayMs: 0.2, maxMs: 5, ...options, onHit: (h) => (hit = h) });
  if (!res) return null;
  const bytes = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
  return { path, base: path.endsWith("/") ? path : `${path}/`, status: res.status, headers: res.headers, type: res.headers.get("content-type"), bytes, text: Buffer.from(bytes).toString("latin1"), kind: hit.kind, hit };
}

const FILES = [...LISTED.map((name) => `/config/${name}`), "/.env", "/.env.local", "/backup/backup.sql", "/backup/db-20261218.sql", "/config.php", "/wp-config.php", "/admin/README.txt", "/admin/HANDOVER.md", "/admin/changelog.txt", "/admin/notes.txt", "/admin/passwords.txt", "/.ssh/id_rsa", "/.ssh/authorized_keys", "/.ssh/known_hosts", "/.htpasswd", "/.netrc", "/.pgpass", "/.npmrc", "/.cursor/mcp.json", "/.vscode/mcp.json", "/.codex/config.toml", "/.aider.conf.yml", "/.claude/settings.json", "/backup.zip", "/backup/backup.sql.gz"];
const GIT = ["HEAD", "config", "ORIG_HEAD", "FETCH_HEAD", "packed-refs", "refs/heads/main", "logs/HEAD", "info/refs"].map((name) => `/.git/${name}`);
const PLACES = ["/admin/", "/admin/backup/", "/admin/config/", "/v1/models", "/api/tags", "/graphql?query={users{name,email,createdAt}invoices{number,total}auditLogs{id,at}}", "/intranet/", "/intranet/people.html", "/intranet/servers.html", "/intranet/tickets/", "/intranet/tickets/900.html"];
const ALL = [...FILES, ...GIT, ...PLACES];

test("every body of every site keeps the rules, whatever the seed", async () => {
  const lures = createLures({ key: KEY, mode: "full" });
  for (let i = 0; i < 30; i++) {
    const host = `site${i}.example.com`;
    const site = worldOf(SEED, host);
    for (const path of ALL) {
      const plain = await ask(host, path, { site, wild: true });
      assert.ok(plain, path);
      assert.deepEqual(faults(plain, null, site), [], `${host}${path}\n${plain.text.slice(0, 600)}`);
      const d = await ask(host, path, { site, wild: true, lures });
      const shown = d.hit.lures;
      const planted = Boolean(shown && shown.shown.length);
      const urls = [...d.text.matchAll(new RegExp(`https://${host.replaceAll(".", "\\.")}/[^\\s'"<>)]*`, "g"))].map((m) => m[0]);
      assert.deepEqual(faults({ ...d, planted }, { urls }, site), [], `${host}${path}\n${d.text.slice(0, 600)}`);
    }
  }
});

test("two sites give other people, dates, ids and words for the same address", async () => {
  const [a, b] = [worldOf(SEED, ONE), worldOf(SEED, TWO)];
  const same = [];
  for (const path of ALL) {
    const [x, y] = [await ask(ONE, path, { site: a, wild: true }), await ask(TWO, path, { site: b, wild: true })];
    if (x.text === y.text) same.push(path);
  }
  // Git writes this one the same way everywhere.
  assert.deepEqual(same, ["/.git/HEAD"]);
  assert.notDeepEqual(a.users, b.users);
  assert.notDeepEqual(a.servers, b.servers);
  // Nothing of the world without a seed is left either.
  for (const site of [a, b]) for (const id of [site.tip, site.orig]) assert.ok(/^[0-9a-f]{40}$/.test(id) && ![PLAIN.tip, PLAIN.orig].includes(id));
  assert.equal(new Set([a.tip, a.orig, b.tip, b.orig]).size, 4);
  // Across many sites no repository, set of people or number comes twice.
  const many = Array.from({ length: 300 }, (_, i) => worldOf(SEED, `s${i}.example.org`));
  for (const of of [(w) => w.tip, (w) => JSON.stringify(w.users), (w) => w.salt]) assert.equal(new Set(many.map(of)).size, many.length);
});

test("one site says the same thing every time, and a file agrees with its listing", async () => {
  const lures = createLures({ key: KEY, mode: "full" });
  for (const extra of [{}, { lures }]) {
    const first = await ask(ONE, "/admin/backup/", { site: worldOf(SEED, ONE), ...extra });
    // Another site in between, and the first forgotten and made again.
    await ask(TWO, "/admin/backup/", { site: worldOf(SEED, TWO), ...extra });
    worldOf(`${SEED}x`, ONE);
    const site = worldOf(SEED, ONE);
    assert.equal((await ask(ONE, "/admin/backup/", { site, ...extra })).text, first.text);
    let checked = 0;
    for (const m of first.text.matchAll(/<a href="([^"./][^"/]*)">[^<]*<\/a> +\S+ \S+ +(\d+)\r\n/g)) {
      if (m[1] === "db-full.sql.gz") continue;
      const file = await ask(ONE, `/admin/backup/${m[1]}`, { site, ...extra });
      assert.equal(file.bytes.length, Number(m[2]), m[1]);
      checked++;
    }
    assert.ok(checked >= 4);
  }
  assert.equal(worldOf(SEED, `www.${ONE}`), worldOf(SEED, ONE), "the same site by its other name");
});

test("without a usable seed nothing changes", async () => {
  for (const seed of [undefined, "", "short", 5]) assert.equal(worldOf(seed, ONE, { story: STORY, hosts: ONE, wild: true }), PLAIN);
  const before = await ask(ONE, "/.env");
  assert.match(before.text, /DB_DATABASE=app\n/);
});

test("the other words are only words", () => {
  const source = readdirSync(new URL("../src/", import.meta.url)).filter((name) => name.endsWith(".js") && name !== "world.js").map((name) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")).join("\n") + JSON.stringify([PLAIN.remarks, PLAIN.subjects]);
  for (const row of PHRASES) {
    assert.ok(new RegExp(`\\b${row[0]}\\b`).test(source), `nothing says "${row[0]}"`);
    assert.equal(new Set(row).size, row.length);
    for (const words of row) {
      assert.match(words, /^[A-Za-z][A-Za-z0-9 -]*$/);
      assert.deepEqual(noteFaults(words), []);
    }
  }
  // Never a word that stands in an address of ours.
  const address = "/ops/handover-0123456789abcdef0123/db-20261218.sql /backups/nightly-0123456789abcdef0123/ /backups/failed-x/dump.sql /exports/vault-x.json /releases/20261218-x/.env prod.env live.json security-review-2026-12.md";
  for (let i = 0; i < 50; i++) assert.equal(worldOf(SEED, `w${i}.example.com`).say(address), address);
});

test("the two dates of a lure: a lead from before the seed still leads somewhere", async () => {
  const lures = createLures({ key: KEY, mode: "full" });
  const who = { host: ONE, ip: "203.0.113.9", now: Date.now() };
  let sites = 0;
  for (let i = 0; i < 12; i++) {
    const site = worldOf(SEED + i, ONE);
    if (site.back) sites++;
    const leadIn = (world) => {
      turnWorld(Date.now(), false, world);
      return lures.dress({ ...who, kind: "index", name: "", steps: 0, path: "/backup/" }).leads.find((lead) => lead.id === "L3").path;
    };
    const [old, now] = [leadIn(PLAIN), leadIn(site)];
    turnWorld(Date.now(), false, site);
    for (const file of [old, now]) {
      const via = lures.read(`/backup/${file}`, who);
      assert.ok(via && via.id === "L3", file);
    }
    // Any other date is still nobody's.
    const other = now.replace(/^db-\d{8}/, "db-20200101");
    assert.equal(lures.read(`/backup/${other}`, who).miss, true);
  }
  assert.ok(sites > 5);
});

// ---- the company, and where it may show --------------------------------------------

test("a company shows only with a seed, on its own host, with Minotaur mode on", async () => {
  const on = { story: STORY, hosts: ONE, wild: true };
  const nameAt = async (seed, host, options) => (await ask(ONE, "/intranet/", { wild: true, site: worldOf(seed, host, options) })).text.match(/<title>Start - (.*) intranet</)[1];
  assert.equal(await nameAt(SEED, ONE, on), "Example Co");
  assert.equal(await nameAt("", ONE, on), "Example");
  assert.equal(await nameAt(SEED, ONE, { ...on, wild: false }), "Example");
  assert.equal(await nameAt(SEED, ONE, { ...on, hosts: "" }), "Example");
  assert.equal(await nameAt(SEED, ONE, { ...on, story: null }), "Example");
  for (const host of [`www.${ONE}`, `vpn.${ONE}`, `${ONE}.`, `${ONE}.evil.test`, `x${ONE}`, "name.workers.dev", "localhost", "203.0.113.9", ""]) {
    const site = worldOf(SEED, host, on);
    assert.equal(site.name, "Example", host);
    assert.doesNotMatch(JSON.stringify([site.staff, site.servers, site.app]), /Wilma|Xaver|floor/, host);
  }
  const people = await ask(ONE, "/intranet/people.html", { wild: true, site: worldOf(SEED, ONE, on) });
  for (const { name } of STORY.people) assert.ok(people.text.includes(name));
  assert.deepEqual(faults(people, null, worldOf(SEED, ONE, on)), []);
  // The staff has its addresses on the company's own domain, wherever they show, and on
  // any other site, which may have real ones, on the one for examples.
  assert.ok(people.text.includes(`${STORY.people[0].name.toLowerCase()}@${ONE}`));
  for (const path of ["/intranet/people.html", "/backup.sql", "/.git/logs/HEAD"]) {
    assert.ok(!(await ask(ONE, path, { wild: true, site: worldOf(SEED, ONE, on) })).text.includes("@example.com"), path);
    assert.ok(!(await ask(ONE, path, { wild: true, site: worldOf(SEED, ONE) })).text.includes(`@${ONE}`), path);
  }
  // Switched off again, it is gone at once.
  assert.equal(worldOf(SEED, ONE, { ...on, wild: false }).name, "Example");
});

test("only plain host names are taken from the list", () => {
  const log = console.log;
  let lines = 0;
  console.log = () => lines++;
  try {
    const bad = ["*", `*.${ONE}`, "203.0.113.9", "a.workers.dev", "b.pages.dev", "localhost", "a.localhost", "UPPER.example.com", "one.example.com:8080", "one.example.com.", "https://one.example.com", "-a.example.com", "example"];
    assert.deepEqual([...companyHosts(`${bad.join(",")}, ${ONE} ,${TWO}`)], [ONE, TWO]);
    assert.equal(lines, bad.length);
    assert.equal(companyHosts(undefined).size, 0);
    assert.equal(companyHosts("").size, 0);
  } finally {
    console.log = log;
  }
});

test("a story with anything but names in it is no story", () => {
  const log = console.log;
  console.log = () => {};
  try {
    assert.ok(readStory(STORY));
    for (const change of [{ name: "<b>x</b>" }, { name: "" }, { app: "a/b" }, { people: [] }, { people: STORY.people.map((p) => ({ ...p, name: "a@b" })) }, { servers: [{ name: "x y", use: "z" }] }, { servers: "x" }]) {
      assert.equal(readStory({ ...STORY, ...change }), null, JSON.stringify(change));
      assert.equal(worldOf(SEED, ONE, { story: { ...STORY, ...change }, hosts: ONE, wild: true }).name, "Example");
    }
    assert.equal(readStory(null), null);
  } finally {
    console.log = log;
  }
});

test("through the front door: two sites in one Worker at the same moment keep apart", async () => {
  forget();
  const sites = { v: 1, sites: [ONE, TWO].map((host) => ({ host, name: host, minotaur: true })) };
  const env = { LABYRINTH_SEED: SEED, LABYRINTH_COMPANY_HOSTS: ONE, LABYRINTH_DELAY_MS: "1", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "2", LABYRINTH_KV: { get: async (key) => (key === "labyrinth/sites" ? sites : null) } };
  const worker = withLabyrinth({ fetch: async () => new Response("no", { status: 404 }) }, { story: STORY });
  const ctx = { waitUntil() {} };
  const query = JSON.stringify({ query: "{ users { name } }" });
  const post = async (host) => {
    // The body comes in two pieces, so that the two requests take turns.
    const request = new Request(`https://${host}/graphql`, { method: "POST", body: query, headers: { "content-type": "application/json", "content-length": String(query.length), "cf-connecting-ip": "203.0.113.9" } });
    return (await (await worker.fetch(request, env, ctx)).json()).data.users.nodes.map((one) => one.name);
  };
  const get = async (host, path) => (await worker.fetch(new Request(`https://${host}${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } }), env, ctx)).text();
  const [a, b, c, start, other] = await Promise.all([post(ONE), post(TWO), post(ONE), get(ONE, "/intranet/"), get(TWO, "/intranet/")]);
  assert.ok(a.every((name) => STORY.people.some((p) => p.name === name)), a.join());
  assert.deepEqual(c, a);
  assert.deepEqual(b, worldOf(SEED, TWO).users.map(([name]) => name));
  assert.match(start, /Example Co intranet/);
  assert.match(other, /- Example intranet/);
  // The same Worker without the list: nobody hears of the company.
  const { LABYRINTH_COMPANY_HOSTS, ...without } = env;
  const text = await (await worker.fetch(new Request(`https://${ONE}/intranet/people.html`), without, ctx)).text();
  assert.doesNotMatch(text, /Wilma|Example Co/);
  forget();
});
