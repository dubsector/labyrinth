// The development server that a made-up company left open (vite.js). What stands in for
// an attack below has its shape alone and is no program.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { VITE_FILES, VITE_NAMES, VITE_WAYS, isViteHost, viteAt } from "../src/vite.js";
import { moduleAt } from "../src/maze.js";
import { noteVisit, visitsOf, whoIs } from "../src/memory.js";
import { roomsOn } from "../src/way.js";
import { KEYS } from "../src/store.js";
import { wholeOf } from "../src/cut.js";
import { explain } from "../src/explain.js";

const SEED = "0123456789abcdef".repeat(4);
const START = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const story = (on) => ({
  name: "Example Co", app: "floor", on,
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name) => ({ name, role: "Support" })),
  servers: [["db", "Main database"], ["web", "Website"], ["files", "Shared files"]].map(([kind, use]) => ({ name: `floor-${kind}-1`, use })),
});
console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: START });
test.beforeEach(() => (forget(), mock.timers.setTime(START)));

function firm({ on = ["vite"], names = ["staging", "old", "ci", "backup"], ip = "203.0.113.9", servers = [] } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }] };
  return async (path, { from = ip, body, host = "staging.firm.test", company = "firm.test", headers: more = {} } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: company,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
    };
    const before = rows.length;
    const headers = { "cf-connecting-ip": from, "user-agent": "x/1", ...more, ...(body ? { "content-length": String(body.length) } : {}) };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...story(on), servers: [...story(on).servers, ...servers] } }).fetch(new Request(`https://${host}${path}`, { method: body ? "POST" : "GET", body, headers }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows.length > before ? rows.at(-1) : null;
    return { status: res.status, text, headers: res.headers, none: text === "the site", kind: row ? row.blobs[1] : "", said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "", place: row ? row.doubles[11] : 0 };
  };
}
const MARK = "zq7mark";
const LOCK = `/@id/__vite-browser-external:%60);${MARK}(`;
const RUN = `/@id/__vite-browser-t=1&external:%60);${MARK};import.meta.glob(%60`;
const EVEN = `/@id/__vite-browser-external:%60);${MARK}(%60`;

test("a file is refused until the lock is open, and only for that visitor", async () => {
  const ask = firm();
  const refused = await ask("/@fs/etc/passwd");
  assert.equal(refused.status, 403);
  assert.match(refused.text, /outside of Vite serving allow list/);
  assert.match(refused.headers.get("content-security-policy"), /sandbox/);
  const first = await ask(EVEN);
  assert.equal(first.status, 200);
  assert.equal(first.kind, "exploit");
  assert.match(first.said, /break-in Vite, opened the file lock/);
  assert.ok(!first.text.includes(MARK), "nothing sent is shown again");
  const file = await ask("/@fs/etc/passwd");
  assert.equal(file.status, 200);
  assert.match(file.text, /^root:x:0:0/);
  assert.match(file.said, /read a file, number 1/);
  assert.match(file.tag, /^maze:vite:\d$/);
  assert.equal((await ask("/@fs/etc/hosts", { headers: { "user-agent": "y/2", accept: "*/*" } })).status, 200, "the next program of the same visitor");
  assert.equal((await ask("/@fs/etc/passwd", { from: "198.51.100.7" })).status, 403, "another visitor");
  assert.equal((await ask("/@fs/srv/floor/web/.env")).status, 403, "still on its list of what is never served");
  assert.equal((await ask("/@fs/nothing/here")).status, 404);
  mock.timers.setTime(START + 25 * HOUR);
  assert.equal((await ask("/@fs/etc/passwd")).status, 403, "closed again the day after");
});

test("a command is known for one, and nothing comes of it", async () => {
  const ask = firm();
  const run = await ask(RUN);
  assert.equal(run.status, 200);
  assert.match(run.said, /break-in Vite, tried to run a command/);
  assert.ok(!run.text.includes(MARK));
  const wrong = await ask(LOCK);
  assert.equal(wrong.status, 500);
  assert.match(wrong.text, /Internal server error/);
  assert.ok(!wrong.text.includes(MARK));
});

test("the back door of an earlier attack is only there after one", async () => {
  const ask = firm();
  const before = await ask("/assets/_sw_rpc", { body: MARK });
  assert.equal(before.status, 404);
  assert.match(before.said, /looked for a back door/, "written down all the same");
  await ask(EVEN);
  const after = await ask("/assets/_sw_rpc", { body: MARK });
  assert.equal(after.status, 200);
  assert.equal(after.text, "RCE_B64:QUxJVkU=\n");
  assert.equal((await ask("/assets/_sw_rpc")).status, 404, "not for a GET");
});

test("it looks like such a server", async () => {
  const ask = firm();
  assert.equal(JSON.parse((await ask("/package.json")).text).devDependencies.vite, "6.4.5");
  assert.equal(JSON.parse((await ask("/node_modules/vite/package.json")).text).version, "6.4.5");
  for (const path of ["/@vite/client", "/node_modules/vite/bin/vite.js", "/node_modules/vite/dist/node/index.js", "/node_modules/vite/index.cjs"]) {
    const it = await ask(path);
    assert.equal(it.status, 200, path);
    assert.equal(it.headers.get("content-type"), "text/javascript");
    assert.equal(it.headers.get("vary"), "Origin");
  }
  assert.match((await ask("/@id/__vite-browser-external:fs")).text, /Module "fs" has been externalized/);
  assert.equal((await ask("/@id/__vite-browser-external:zzznone")).text, "export default {}\n");
  assert.ok((await ask("/@id/react")).none);
});

test("the keys are the visitor's own, and lead on", async () => {
  const ask = firm();
  const key = async (from) => {
    await ask(EVEN, { from });
    const it = await ask("/@fs/proc/self/environ", { from });
    assert.equal(it.place, 30, "the record says where the key lies");
    return /API_KEY=([^\0]+)/.exec(it.text)[1];
  };
  const mine = await key("203.0.113.9");
  assert.equal(await key("203.0.113.9"), mine);
  assert.notEqual(await key("198.51.100.7"), mine);
  assert.ok((await ask("/@fs/root/.bash_history")).text.includes(mine), "the same one everywhere");
  const cloud = await ask("/@fs/root/.aws/credentials");
  assert.equal(cloud.place, 25);
  const listed = await ask("/", { host: "backup.firm.test", headers: { authorization: `AWS4-HMAC-SHA256 Credential=${/key_id = (\S+)/.exec(cloud.text)[1]}/20261229/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=0` } });
  assert.match(listed.text, /floor-files/, "it opens the storage");
  const login = await ask("/@fs/home/dev/.claude/.credentials.json");
  assert.ok(JSON.parse(login.text).claudeAiOauth.accessToken.length < 60, "far too short to be one");
  assert.ok(JSON.parse((await ask("/@fs/Users/x/.codex/auth.json")).text).tokens.access_token.length < 60);
});

test("the older tricks work without the lock", async () => {
  const ask = firm();
  assert.match((await ask("/@fs/etc/passwd?raw??")).text, /^export default "root:x:0:0/);
  assert.match((await ask("/@fs/srv/floor/web/.env?.svg?.wasm?init")).text, /base64,/);
  const told = await ask("/@fs/srv/floor/web/.env?import&raw??");
  assert.match(told.said, /older trick/);
  assert.ok(told.text.length < 6000);
});

test("no more than its files a day", async () => {
  const ask = firm();
  await ask(EVEN);
  for (let i = 0; i < VITE_FILES; i++) assert.equal((await ask("/@fs/etc/hostname")).status, 200);
  assert.equal((await ask("/@fs/etc/hostname")).status, 403);
});

test("only on a name that is there, of a company that asked for it", async () => {
  for (const [ask, more] of [[firm({ on: [] }), {}], [firm({ names: [] }), {}], [firm(), { host: "firm.test" }], [firm(), { host: "old.firm.test" }], [firm(), { company: "" }]]) {
    assert.notEqual((await ask("/@fs/etc/passwd", more)).status, 403);
    assert.ok((await ask("/@vite/client", more)).none);
    assert.equal((await ask(EVEN, more)).status, 500, "the attack is still answered as any other");
  }
  assert.ok(VITE_WAYS.every((w) => w.holdMs >= 3000 && w.holdMs <= 30000));
  assert.ok(!viteAt("/") && !viteAt("/.env") && !viteAt("/src/main.js"));
});

test("a long and nasty address takes no time", () => {
  const at = performance.now();
  for (const bad of ["`(".repeat(4000), "%60".repeat(4000), "/@id/".repeat(3000), "/".repeat(9000)]) for (const front of ["/@id/__vite-browser", "/@fs/", "/"]) viteAt(front + bad);
  assert.ok(performance.now() - at < 200);
});

test("both ways are told apart on the page of payloads", async () => {
  const said = async (path) => {
    const request = new Request(`https://staging.firm.test${path}`);
    const kept = await wholeOf(request, new URL(request.url), { attack: true });
    return explain({ kind: kept.kind, text: kept.head.split("\n")[0] });
  };
  assert.match((await said(EVEN)).is, /opens the lock/);
  assert.match((await said(RUN)).is, /runs it while/);
});

// ---- the other names of the company ---------------------------------------------------

const OTHERS = VITE_NAMES.filter((name) => name !== "staging");
const every = (more = {}) => firm({ names: ["staging", "mail", "old", ...OTHERS], ...more });
const at = (name) => ({ host: `${name}.firm.test` });
const rootIn = (text) => /<br\/>- (\/[a-z/]+)<br\/>/.exec(text)[1];

test("every other name has a server of its own, and no two are alike", async () => {
  const ask = every();
  const seen = { project: new Set(), root: new Set(), machine: new Set(), version: new Set(), token: new Set() };
  for (const [i, name] of VITE_NAMES.entries()) {
    // Another visitor for each, as the files of a day are few.
    const here = { ...at(name), from: `203.0.113.${20 + i}` };
    const refused = await ask("/@fs/etc/hostname", here);
    assert.equal(refused.status, 403, name);
    const root = rootIn(refused.text);
    const project = JSON.parse((await ask("/package.json", here)).text);
    const { version } = JSON.parse((await ask("/node_modules/vite/package.json", here)).text);
    assert.equal(project.devDependencies.vite, version, name);
    assert.ok((await ask("/node_modules/vite/dist/node/index.js", here)).text.includes(`version = "${version}"`), name);
    assert.equal((await ask(`/@fs${root}/package.json`, here)).text, `${JSON.stringify(project, null, 2)}\n`, "one file by both of its addresses");
    // What has the hole, and the files that are shown here.
    const [, minor, patch] = /^6\.(\d)\.(\d)$/.exec(version).map(Number);
    assert.ok(minor >= 1 && (minor < 4 || (minor === 4 && patch <= 5)), version);
    await ask(EVEN, here);
    const machine = (await ask("/@fs/etc/hostname", here)).text.trim();
    const environ = (await ask("/@fs/proc/self/environ", here)).text;
    for (const line of [`HOSTNAME=${machine}`, `PWD=${root}`, `npm_package_name=${project.name}`]) assert.ok(environ.split("\0").includes(line), `${name}: ${line}`);
    const token = /wsToken = "(\w+)"/.exec((await ask("/@vite/client", here)).text)[1];
    for (const [what, value] of Object.entries({ project: project.name, root, machine, version, token })) seen[what].add(value);
  }
  for (const [what, all] of Object.entries(seen)) assert.equal(all.size, VITE_NAMES.length, what);
  forget();
  assert.equal(rootIn((await every()("/@fs/etc/hostname", at("portal"))).text), [...seen.root].at(-1), "the same one again");
});

test("no machine is called like one of the company's servers", async () => {
  const taken = OTHERS.flatMap((name) => [1, 2, 3].map((no) => `floor-${name}-${no}`));
  const ask = every({ servers: taken.map((name) => ({ name, use: "Spare" })) });
  for (const [i, name] of OTHERS.entries()) assert.equal((await ask("/@fs/etc/hostname?raw??", { ...at(name), from: `203.0.113.${20 + i}` })).text, `export default "floor-${name}-4\\n"\n`);
});

test("staging is what it always was", async () => {
  const ask = every();
  assert.equal(rootIn((await ask("/@fs/etc/passwd")).text), "/srv/floor/web");
  assert.equal((await ask("/@fs/etc/hostname?raw??")).text, 'export default "floor-staging-1\\n"\n');
  assert.equal(JSON.parse((await ask("/package.json")).text).name, "floor-web");
});

test("the settings behind a name are those it gives for them itself", async () => {
  const ask = every();
  for (const name of OTHERS) {
    const root = rootIn((await ask("/@fs/etc/passwd", at(name))).text);
    assert.equal((await ask(`/@fs${root}/.env`, at(name))).status, 403, name);
    const open = await ask("/.env", at(name));
    const read = await ask(`/@fs${root}/.env?raw??`, at(name));
    assert.equal(read.text, `export default ${JSON.stringify(open.text)}\n`, name);
    assert.equal(read.place, open.place, "and so is the key in them");
  }
});

test("the lock is opened for one name, and the files of a day are counted on all", async () => {
  const ask = every();
  await ask(EVEN, at("portal"));
  assert.equal((await ask("/@fs/etc/hostname", at("portal"))).status, 200);
  for (const name of ["staging", "docs", "ci"]) assert.equal((await ask("/@fs/etc/hostname", at(name))).status, 403, name);
  assert.equal((await ask("/x/_sw_rpc", { body: MARK, ...at("portal") })).status, 200);
  for (const name of ["staging", "docs"]) assert.equal((await ask("/x/_sw_rpc", { body: MARK, ...at(name) })).status, 404, name);
  await ask(EVEN);
  assert.equal((await ask("/@fs/etc/hostname")).status, 200);
  assert.equal((await ask("/@fs/etc/hostname", at("portal"))).status, 200, "still open");
  for (let i = 3; i < VITE_FILES; i++) assert.equal((await ask("/@fs/etc/hostname", at(i % 2 ? "portal" : "staging"))).status, 200);
  for (const name of ["portal", "staging"]) assert.equal((await ask("/@fs/etc/hostname", at(name))).status, 403, name);
  mock.timers.setTime(START + 25 * HOUR);
  for (const name of ["portal", "staging"]) assert.match((await ask("/@fs/etc/hostname", at(name))).said, /was refused/, "closed again the day after");
});

test("what was remembered before there were other names counts for staging, and nonsense for nothing", async () => {
  const now = START / 1000;
  const who = whoIs(SEED, "firm.test", "203.0.113.9");
  const note = (state) => noteVisit({}, { who, part: "vite", variant: 0, state, now });
  await note({ open: now - 60, day: Math.floor(now / 86400), files: 2, runs: 0 });
  const ask = every();
  assert.match((await ask("/@fs/etc/hostname")).said, /number 3/);
  assert.equal((await ask("/@fs/etc/hostname", at("portal"))).status, 403);
  for (const locks of ["portal", 7, null, [now], { portal: "1" }, { portal: now + 999 }, { portal: now - 90000 }, { portal: { x: 1 } }]) {
    await note({ open: 0, day: 0, files: 0, runs: 0, locks });
    assert.equal((await ask("/@fs/etc/hostname", at("portal"))).status, 403, JSON.stringify(locks));
  }
  await note({ open: 0, day: 0, files: 0, runs: 0, locks: { portal: now - 5, ci: now - 90000, x: now, mail: now } });
  assert.equal((await ask("/@fs/etc/hostname", at("portal"))).status, 200);
  assert.deepEqual((await visitsOf({}, who)).get("vite").state.locks, { portal: now - 5 }, "only what is open is kept");
});

test("not on the domain itself, nor where the mail and the old server are", async () => {
  const ask = every();
  for (const host of ["firm.test", "www.firm.test", "mail.firm.test", "old.firm.test"]) {
    assert.ok(!isViteHost(host), host);
    assert.notEqual((await ask("/@fs/etc/passwd", { host })).status, 403, host);
    assert.doesNotMatch((await ask("/@vite/client", { host })).text, /HMRContext/, host);
  }
});

test("all else on a name stays as it is, and all of it where it is switched off", async () => {
  const [on, off] = [every(), every({ on: [] })];
  const same = async (path, more) => {
    const [a, b] = [await on(path, more), await off(path, more)];
    assert.deepEqual([a.status, a.kind, a.none], [b.status, b.kind, b.none], `${more.host}${path}`);
    // A page that waits has a clock in it.
    if (a.kind !== "exploit") assert.equal(a.text, b.text, `${more.host}${path}`);
  };
  for (const name of OTHERS) {
    for (const path of ["/", "/.env", "/src/main.js", "/@id/react", "/api/package.json", "/login"]) await same(path, at(name));
    for (const path of ["/package.json", "/vite.config.js", "/@vite/client", "/@fs/etc/hostname"]) assert.equal((await off(path, at(name))).status, 404, name + path);
    assert.equal((await off(EVEN, at(name))).status, 500, "the attack is still answered as any other");
    assert.equal((await off("/x/_sw_rpc", { body: MARK, ...at(name) })).status, 500);
    assert.equal((await off("/x/_sw_rpc", { body: MARK, headers: { "sec-fetch-site": "same-origin" }, ...at(name) })).status, 404);
  }
});

test("the storage keeps its signed requests, and the page counts it on any of its names", async () => {
  const headers = { authorization: "AWS4-HMAC-SHA256 Credential=x/20261229/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=0" };
  const signed = (path) => moduleAt(path, "backup", new Request(`https://backup.firm.test${path}`, { headers }));
  assert.deepEqual([signed("/package.json"), signed("/@fs/etc/passwd")], ["cloud", "cloud"]);
  assert.equal(moduleAt("/package.json", "backup", new Request("https://backup.firm.test/package.json")), "vite");
  assert.deepEqual(["portal", "staging", "mail", "old", "main", ""].map((part) => moduleAt("/@vite/client", part)), ["vite", "vite", "", "", "", ""]);
  const rooms = (names, off = []) => roomsOn([{ host: "firm.test", names: names.map((name) => ({ name })) }], { "firm.test": { off, on: ["vite"] } }).vite;
  assert.ok(rooms(["portal"]) && rooms(["old", "staging"]) && rooms(["portal", "ci"], ["ci"]));
  assert.ok(!rooms(["old", "mail"]) && !rooms(["ci"], ["ci"]) && !rooms(["portal"], ["vite"]));
});
