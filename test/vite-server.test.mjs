// The development server that a made-up company left open (vite.js). What stands in for
// an attack below has its shape alone and is no program.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { VITE_FILES, VITE_WAYS, viteAt } from "../src/vite.js";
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

function firm({ on = ["vite"], names = ["staging", "old", "ci", "backup"], ip = "203.0.113.9" } = {}) {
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
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: story(on) }).fetch(new Request(`https://${host}${path}`, { method: body ? "POST" : "GET", body, headers }), env, { waitUntil: (p) => waits.push(p) });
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

test("only on the staging name of a company that asked for it", async () => {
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
