// The template that the "Deploy to Cloudflare" button copies. It holds
// settings and no code, so what can go wrong is a name: a binding the code
// never reads, a dataset the dashboard never queries, an export that is not
// there. Each of those would still deploy, and then quietly do nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { DASHBOARD_VERSION } from "../src/version.js";
import { datasetOf, missesOf, canQuery, KEYS } from "../src/store.js";

// The folder the button copies.
const FOLDER = "labyrinth-dashboard";
const at = (path) => new URL(`../${path}`, import.meta.url);
// Read with the line ends of whatever checked the files out made plain.
const read = (path) => readFileSync(at(path), "utf8").replace(/\r\n/g, "\n");
const json = (path) => JSON.parse(read(path));

// A Wrangler file written as JSON with comments. Only the comments are taken
// out. What is left has to be plain JSON, no comma left hanging, so that
// whichever of Cloudflare's readers opens the file can read it.
const readJsonc = (text) => JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (all, string) => string || ""));

// One setting of the root's wrangler.toml. Each of those the template has to
// share is on a line of its own there, written as JSON would write it.
function rootSetting(name) {
  const found = new RegExp(`^${name} = (.+)$`, "m").exec(read("wrangler.toml"));
  assert.ok(found, `${name} is on one line in the root's wrangler.toml`);
  return JSON.parse(found[1]);
}

// The names in a dotenv file, each with whatever is written after it.
function readDotenv(text) {
  const out = {};
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const found = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    assert.ok(found, `not a NAME=value line: ${line}`);
    out[found[1]] = found[2];
  }
  return out;
}

// A stand-in for a KV namespace, over a Map of stored text.
const fakeKv = (store) => ({
  async get(key, options) {
    if (!store.has(key)) return null;
    return options && (options === "json" || options.type === "json") ? JSON.parse(store.get(key)) : store.get(key);
  },
  async put(key, value) {
    store.set(key, value);
  },
});

const root = json("package.json");
const template = { pkg: json(`${FOLDER}/package.json`), config: readJsonc(read(`${FOLDER}/wrangler.jsonc`)), secrets: readDotenv(read(`${FOLDER}/.dev.vars.example`)) };
const bound = (name) => template.config.analytics_engine_datasets.find((d) => d.binding === name);

// What a Worker deployed from the template is given, as far as its settings
// say: the variables, the two datasets and the namespace. Writes land in
// `points` under the dataset's name, as they would in the real dataset. The
// delays are the one thing added, so a decoy takes milliseconds here.
function deployed(extra = {}, config = template.config) {
  const points = [];
  const store = new Map();
  const waits = [];
  const env = { ...config.vars, LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", ...extra };
  for (const d of config.analytics_engine_datasets) env[d.binding] = { writeDataPoint: (point) => points.push([d.dataset, point.blobs[0]]) };
  for (const k of config.kv_namespaces) env[k.binding] = fakeKv(store);
  return { env, points, store, waits, ctx: { waitUntil: (p) => waits.push(p) } };
}
const HOST = "https://labyrinth-dashboard.example.workers.dev";

test("the reader takes the comments out of a Wrangler file and nothing else", () => {
  assert.deepEqual(readJsonc('{\n  // why\n  "a": "https://x.test/*", /* and\n more */ "b": ["//", 2] // the end\n}'), { a: "https://x.test/*", b: ["//", 2] });
  for (const bad of ['{ "a": 1, }', '{ "a": [1, 2,] }', "{ a: 1 }", '{ "a": 1 // "b": 2 }']) assert.throws(() => readJsonc(bad), SyntaxError, bad);
});

test("the template's Worker is the one this package exports", async () => {
  const entry = template.config.main;
  assert.ok(existsSync(at(`${FOLDER}/${entry}`)), `${FOLDER}/${entry} is there`);
  const code = read(`${FOLDER}/${entry}`).replace(/^\s*\/\/.*$/gm, "").replace(/\s+/g, " ").trim();
  assert.equal(code, 'import worker from "@dubsector/labyrinth/worker"; export { lookups } from "@dubsector/labyrinth/worker"; export default worker;');
  // The package it asks for is this one, and the path is one the package
  // gives out: a file that is there, and that a packed release carries.
  const [, name, subpath] = /from "(@[^/"]+\/[^/"]+)(\/[^"]*)?"/.exec(code);
  assert.equal(name, root.name);
  const file = root.exports[`.${subpath || ""}`];
  assert.equal(file, "./worker.js");
  assert.ok(existsSync(at(file)));
  assert.ok(root.files.some((kept) => file === `./${kept}` || file.startsWith(`./${kept}/`)), "worker.js is among the files a release keeps");
  assert.equal(`./${rootSetting("main")}`, file, "and it is the file the root deploys");
  // Asked for by name, as the template asks, it is that very module.
  const viaPackage = (await import(`${name}${subpath}`)).default;
  assert.equal(viaPackage, (await import("../worker.js")).default);
  assert.deepEqual([typeof viaPackage.fetch, typeof viaPackage.scheduled], ["function", "function"]);
  // Nothing else in the package went away to make room for it.
  assert.deepEqual([root.exports["."], root.exports["./trap"]], ["./src/index.js", "./src/trap.js"]);
});

test("the template installs a dashboard release of this repository, never an older one than this", () => {
  assert.deepEqual(Object.keys(template.pkg.dependencies), [root.name]);
  const found = /^https:\/\/github\.com\/dubsector\/labyrinth\/archive\/refs\/tags\/dashboard-v(\d+)\.(\d+)\.(\d+)\.tar\.gz$/.exec(template.pkg.dependencies[root.name]);
  assert.ok(found, "a dashboard tag's archive, the version written out");
  // The release that changes the dashboard's version moves this line with it.
  // It may run ahead of the version here only while that release is being made.
  const [pinned, here] = [found.slice(1).map(Number), DASHBOARD_VERSION.split(".").map(Number)];
  const first = pinned.findIndex((part, i) => part !== here[i]);
  assert.ok(first < 0 || pinned[first] > here[first], `${FOLDER}/package.json installs dashboard ${pinned.join(".")}, older than the ${DASHBOARD_VERSION} here: move its tag with the release`);
  // The same Wrangler the root is deployed and checked with.
  assert.equal(template.pkg.devDependencies.wrangler, root.devDependencies.wrangler);
  assert.equal(template.pkg.scripts.deploy, "wrangler deploy");
  // Not for publishing, and with no version of its own to keep in step.
  assert.deepEqual([template.pkg.private, template.pkg.version], [true, undefined]);
});

test("the template's settings are the root Worker's, without what is the author's own", () => {
  const { config } = template;
  // The same runtime the code is run and checked under, and the same hourly
  // trigger that walks the daily job through its steps.
  for (const same of ["compatibility_date", "compatibility_flags"]) assert.deepEqual(config[same], rootSetting(same), same);
  assert.deepEqual(config.triggers, { crons: rootSetting("crons") });
  // Nothing that belongs to one account or one site: those would fail, or
  // worse work, in somebody else's.
  for (const absent of ["route", "routes", "account_id", "env"]) assert.equal(config[absent], undefined, absent);
  assert.deepEqual(config.kv_namespaces, [{ binding: "LABYRINTH_KV" }], "one namespace, with no id, so that the deploy makes it");
  assert.deepEqual(config.d1_databases, [{ binding: "LABYRINTH_DB", database_name: "labyrinth-history" }], "and one database, the same way");
  // An address that stays when routes come, none per version, settings made
  // in the Cloudflare dashboard kept, and other branches able to build.
  assert.deepEqual([config.workers_dev, config.preview_urls, config.keep_vars, config.previews], [true, false, true, {}]);
  // The dashboard, at the root, on whatever host it is given: right for a
  // Worker whose only address is workers.dev.
  assert.deepEqual(config.vars, { LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/" });
  // The datasets are written under the names the dashboard reads when nothing
  // tells it otherwise. One letter apart would be two datasets, one of them
  // never read.
  assert.deepEqual(config.analytics_engine_datasets.map((d) => d.binding).sort(), ["LABYRINTH_AE", "LABYRINTH_MISS_AE"]);
  assert.equal(bound("LABYRINTH_AE").dataset, datasetOf(config.vars));
  assert.equal(bound("LABYRINTH_MISS_AE").dataset, missesOf(config.vars));
});

test("the root's settings are an example that can never replace a real dashboard", () => {
  const text = read("wrangler.toml");
  assert.match(text, /^name = "labyrinth-example"$/m);
  // Only example hosts, and no id that could be somebody's.
  for (const [, host] of text.replace('main = "worker.js"', "").matchAll(/"(?:https:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})"/g)) assert.match(host, /\.example\.com$/);
  assert.doesNotMatch(text, /[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.equal(root.scripts.deploy, "wrangler deploy --config wrangler.private.toml");
  assert.match(read(".gitignore"), /^wrangler\.private\.toml$/m);
});

test("every name the template hands the Worker is one the code reads", () => {
  const source = readdirSync(at("src/")).map((file) => read(`src/${file}`)).join("\n");
  const names = [...Object.keys(template.config.vars), ...template.config.analytics_engine_datasets.map((d) => d.binding), ...template.config.kv_namespaces.map((k) => k.binding), ...template.config.d1_databases.map((d) => d.binding), ...Object.keys(template.secrets)];
  // No name twice: a variable deployed under a secret's name replaces the secret.
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(source, new RegExp(`\\benv\\.${name}\\b`), name);
});

test("the secrets the setup page asks for are named, explained and empty", async () => {
  const names = Object.keys(template.secrets);
  assert.deepEqual(names, ["LABYRINTH_COOKIE_SECRET", "LABYRINTH_ALLOWED_EMAILS", "CF_ACCOUNT_ID", "LABYRINTH_AE_TOKEN"]);
  // An example value could be deployed as the real one, and a cookie secret
  // that is public lets anyone sign a session.
  for (const name of names) assert.equal(template.secrets[name], "", `${name} has no value in the example`);
  // What the setup page says about each one, and about everything else the
  // Worker is given. Nothing is explained that is not there.
  const described = template.pkg.cloudflare.bindings;
  const given = [...names, ...Object.keys(template.config.vars), ...template.config.kv_namespaces.map((k) => k.binding), ...template.config.d1_databases.map((d) => d.binding), ...template.config.analytics_engine_datasets.map((d) => d.binding)];
  for (const name of given) assert.ok(described[name] && described[name].description.length > 20, `${name} is explained`);
  assert.deepEqual(Object.keys(described).sort(), [...given].sort());

  // A login server's three settings come later, and are read by the code. All
  // of them and the cookie secret, or the dashboard stays shut.
  const { default: worker } = await import("@dubsector/labyrinth/worker");
  const login = { OIDC_ISSUER: "https://id.example", OIDC_CLIENT_ID: "client", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: "k".repeat(40) };
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return Response.json({ issuer: "https://id.example", authorization_endpoint: "https://id.example/authorize", token_endpoint: "https://id.example/token", jwks_uri: "https://id.example/keys" });
  };
  try {
    for (const missing of Object.keys(login)) {
      const { env, ctx } = deployed({ ...login, [missing]: "" });
      const res = await worker.fetch(new Request(`${HOST}/`), env, ctx);
      assert.equal(res.status, 403, `without ${missing}`);
      assert.match(await res.text(), /Dashboard locked/);
    }
    assert.deepEqual(asked, [], "and a locked dashboard asks nobody anything");
    const { env, ctx } = deployed(login);
    const res = await worker.fetch(new Request(`${HOST}/`), env, ctx);
    assert.equal(res.status, 302);
    const to = new URL(res.headers.get("location"));
    // The callback address the README tells the owner to register.
    assert.deepEqual([to.origin, to.searchParams.get("client_id"), to.searchParams.get("redirect_uri"), to.searchParams.get("code_challenge_method")], ["https://id.example", "client", `${HOST}/callback`, "S256"]);
    assert.deepEqual(asked, ["https://id.example/.well-known/openid-configuration"]);
  } finally {
    globalThis.fetch = real;
  }
  // The last two are for reading the data back, and it takes both.
  assert.deepEqual(names.slice(2), ["CF_ACCOUNT_ID", "LABYRINTH_AE_TOKEN"]);
  assert.deepEqual([canQuery({ CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t" }), canQuery({ CF_ACCOUNT_ID: "a" }), canQuery({ LABYRINTH_AE_TOKEN: "t" })], [true, false, false]);
});

test("a Worker with the template's settings traps, records and learns, with the dashboard locked", async () => {
  const { default: worker } = await import("@dubsector/labyrinth/worker");
  const { env, points, store, waits, ctx } = deployed();
  const get = (path) => worker.fetch(new Request(`${HOST}${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } }), env, ctx);
  // At once, with no secret set: the page is shut, the trap is open.
  const home = await get("/");
  assert.equal(home.status, 403);
  assert.match(await home.text(), /Dashboard locked/);
  assert.equal((await get("/robots.txt")).status, 200);
  assert.equal((await get("/no-such-page")).status, 404);
  const trapped = await get("/.env");
  assert.equal(trapped.status, 200);
  assert.match(await trapped.text(), /APP_ENV=production/);
  await Promise.all(waits);
  assert.deepEqual(points, [[bound("LABYRINTH_MISS_AE").dataset, "/no-such-page"], [bound("LABYRINTH_AE").dataset, "/.env"]]);

  // The hourly run. Without the two secrets for reading back it changes nothing.
  // (Whether there is a newer version is asked apart from that: update.test.mjs.)
  env.LABYRINTH_UPDATE_CHECK_OFF = "1";
  const real = globalThis.fetch;
  let queries = [];
  globalThis.fetch = async (url, init) => {
    // The public lists of badges.js and cisa.js: asked for as they are.
    if (/^https:\/\/(check\.torproject\.org|www\.spamhaus\.org|www\.cisa\.gov)\/[a-z0-9_/.]+$/.test(String(url)) && !init.body) return new Response("", { status: 503 });
    queries.push([String(url), String(init.body)]);
    return Response.json({ data: [] });
  };
  try {
    await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 25, 3, 17) }, env, ctx);
    assert.deepEqual([queries.length, store.size], [0, 0]);
    // With them, the first two runs of a day read each dataset back under the
    // very name the template writes it under, and keep their place in the
    // namespace the template binds.
    const reading = { ...env, CF_ACCOUNT_ID: "0".repeat(32), LABYRINTH_AE_TOKEN: "t" };
    await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 25, 3, 17) }, reading, ctx);
    await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 25, 4, 17) }, reading, ctx);
  } finally {
    globalThis.fetch = real;
  }
  // The day's requests and the use of the store are asked for too (usage.js), at an address of their own.
  const usage = queries.filter(([url]) => url === "https://api.cloudflare.com/client/v4/graphql");
  assert.equal(usage.length, 4);
  queries = queries.filter((q) => !usage.includes(q));
  assert.ok(queries.length >= 4);
  assert.ok(queries.every(([url]) => url === `https://api.cloudflare.com/client/v4/accounts/${"0".repeat(32)}/analytics_engine/sql`));
  const tables = new Set(queries.map(([, text]) => / FROM ([A-Za-z0-9_]+) WHERE /.exec(text)[1]));
  assert.deepEqual([...tables].sort(), [bound("LABYRINTH_AE").dataset, bound("LABYRINTH_MISS_AE").dataset].sort());
  assert.equal(JSON.parse(store.get(KEYS.job)).step, 2, "two steps of the day done");
  assert.ok(store.has(KEYS.inbox));
});

test("set up as its comments say, the template stands in front of a site without taking it over", async () => {
  const { default: worker } = await import("@dubsector/labyrinth/worker");
  // The two things the comments in the file say to uncomment, where they are
  // written: the route for a site, and the dashboard's own host.
  const uncomment = (text, line) => text.replace(new RegExp(`^( *)// (${line})$`, "m"), "$1$2");
  const shipped = read(`${FOLDER}/wrangler.jsonc`);
  // The route itself is made in the Cloudflare dashboard, never written here.
  assert.doesNotMatch(shipped, /"routes"/);
  const named = uncomment(shipped, '"LABYRINTH_DASHBOARD_HOST": ".*",').replace(/"labyrinth-dashboard\.<your-subdomain>\.workers\.dev"/, `"${new URL(HOST).hostname}"`);
  const config = readJsonc(named);
  assert.deepEqual(config.vars, { ...template.config.vars, LABYRINTH_DASHBOARD_HOST: new URL(HOST).hostname });

  // The site behind the route: it has its pages, and no /.env.
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (request) => {
    const { pathname } = new URL(request.url);
    asked.push(pathname);
    return pathname === "/.env" ? new Response("nothing here", { status: 404 }) : new Response("the site");
  };
  try {
    const { env, points, waits, ctx } = deployed({}, config);
    const get = (url) => worker.fetch(new Request(url), env, ctx);
    // Even the addresses the dashboard uses on its own host belong to the site here.
    for (const path of ["/", "/learn", "/about"]) assert.equal(await (await get(`https://example.com${path}`)).text(), "the site", path);
    const trapped = await get("https://example.com/.env");
    assert.match(await trapped.text(), /APP_ENV=production/);
    assert.equal((await get(`${HOST}/`)).status, 403, "and its own host is still the dashboard, locked");
    await Promise.all(waits);
    assert.deepEqual(asked, ["/", "/learn", "/about", "/.env"]);
    assert.deepEqual(points, [[bound("LABYRINTH_AE").dataset, "/.env"]]);

    // The route without the host: what the comments warn of. The site is
    // still the site, every page of it, but nothing on it is trapped.
    const unnamed = deployed({}, template.config);
    for (const path of ["/", "/about"]) assert.equal(await (await worker.fetch(new Request(`https://example.com${path}`), unnamed.env, unnamed.ctx)).text(), "the site", path);
    assert.equal((await worker.fetch(new Request("https://example.com/.env"), unnamed.env, unnamed.ctx)).status, 404);
    assert.equal(asked.length, 7);
    assert.equal(unnamed.points.length, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test("the README's button deploys the template, and the license goes with it", () => {
  const found = /\]\(https:\/\/deploy\.workers\.cloudflare\.com\/\?url=([^)\s]+)\)/.exec(read("README.md"));
  assert.ok(found, "the README has the button");
  // A folder of a repository is named by its address on GitHub, branch included.
  assert.equal(found[1], `https://github.com/dubsector/labyrinth/tree/main/${FOLDER}`);
  // Cloudflare's pages do not say whether the name offered for the new
  // repository and Worker comes from the folder, the package or the Worker's
  // settings. So all three say the same.
  assert.deepEqual([template.pkg.name, template.config.name], [FOLDER, FOLDER]);
  // Cloudflare copies that folder and nothing around it, so everything the
  // new repository needs has to be inside.
  for (const file of ["wrangler.jsonc", "package.json", ".dev.vars.example", ".gitignore", "README.md", template.config.main]) assert.ok(existsSync(at(`${FOLDER}/${file}`)), file);
  assert.equal(read(`${FOLDER}/LICENSE`), read("LICENSE"));
  assert.equal(template.pkg.license, root.license);
});
