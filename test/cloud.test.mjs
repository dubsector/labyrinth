// A cloud key file and the storage it opens on the name backup. (cloud.js).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CLOUD_WAYS, RESTORE } from "../src/cloud.js";
import { withLabyrinth, forget } from "../src/index.js";
import { MODULES, cloudAt } from "../src/maze.js";
import { forgetPayloads } from "../src/payloads.js";
import { placeNumber } from "../src/planted.js";
import { KEYS } from "../src/store.js";
import { waitOf } from "../src/waits.js";
import { turnFor } from "../src/world.js";
import { TOKENS } from "./lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const PAGE = "/cmd.php";
const BACK = waitOf("restore", turnFor(SEED, "firm.test"));
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
const later = (ms) => mock.timers.setTime(Date.now() + ms);
test.beforeEach(() => (forget(), forgetPayloads(), mock.timers.setTime(TUESDAY)));

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}

function firm({ names = ["backup", "ci", "old"], on = ["shell"], off = [], db = d1() } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })) }] };
  const env = {
    LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db,
    LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
  };
  const ask = async (path, { at = "old.", ip = "203.0.113.9", body, method, headers = {} } = {}) => {
    const waits = [];
    const before = rows.length;
    const sent = body === undefined ? {} : { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, on, off } }).fetch(new Request(`https://${at}firm.test${path}`, { method: method || (body === undefined ? "GET" : "POST"), body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...sent, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    for (let i = 0; i < waits.length; i++) await waits[i];
    const row = rows.length > before ? rows.at(-1) : null;
    const pre = /<pre>([\s\S]*)<\/pre>/.exec(text);
    return { status: res.status, text, headers: res.headers, none: text === "the site", row, said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "", out: pre ? pre[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&") : null };
  };
  const type = (cmd, more = {}) => ask(PAGE, { body: new URLSearchParams({ cmd }).toString(), ...more });
  return { ask, type, env, rows };
}

const V4 = (id, sig = "0".repeat(64)) => ({ authorization: `AWS4-HMAC-SHA256 Credential=${id}/20261229/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-date, Signature=${sig}`, "x-amz-date": "20261229T090000Z" });
const V2 = (id) => ({ authorization: `AWS ${id}:c2lnbmF0dXJl` });
const keyOf = (text) => /app-[0-9a-f]{20}/.exec(text)[0];
const code = (text) => (/<Code>(\w+)<\/Code>/.exec(text) || [])[1];
const rowsOf = (text) => [...text.matchAll(/<Key>([^<]*)<\/Key><LastModified>([^<]*)<\/LastModified><ETag>([^<]*)<\/ETag><Size>(\d+)<\/Size>/g)].map(([, name, at, etag, size]) => ({ name, at, etag, size: Number(size) }));
async function opened(options = {}) {
  const its = firm({ on: ["shell"], ...options });
  const id = keyOf((await its.ask("/.aws/credentials", { at: "" })).text);
  const store = (path, more = {}) => its.ask(path, { at: "backup.", headers: V4(id), ...more });
  return { ...its, id, store };
}

test("a key file has the format of its name, and the key in it opens the storage", async () => {
  const { ask, id, store } = await opened();
  const file = await ask("/.aws/credentials", { at: "" });
  assert.match(file.text, /^# .*\n\[default\]\naws_access_key_id = app-[0-9a-f]{20}\naws_secret_access_key = [0-9a-f]{36}\nregion = us-east-1\nendpoint_url = https:\/\/backup\.firm\.test\n$/);
  assert.equal(file.row.doubles[11], placeNumber("cloud"));
  assert.match(file.tag, /^maze:cloud:[123]$/);
  assert.match((await ask("/.s3cfg", { at: "" })).text, new RegExp(`access_key = ${id}\\n.*\\nhost_base = backup\\.firm\\.test`));
  assert.match((await ask("/.boto", { at: "" })).text, /\[Credentials\]/);
  const config = (await ask("/.aws/config", { at: "" })).text;
  assert.ok(config.includes("addressing_style = path") && !config.includes("app-"));
  for (const path of ["/root/.aws/credentials", "/home/ubuntu/.aws/credentials", "/.aws/credentials.bak", "/AWS/Credentials"]) assert.ok((await ask(path, { at: "" })).text.includes(id), path);
  const list = await store("/");
  assert.equal(list.status, 200);
  assert.match(list.headers.get("content-type"), /^application\/xml/);
  assert.match(list.text, /<Bucket><Name>floor-files<\/Name>/);
  assert.equal(list.row.doubles[13], placeNumber("cloud"), "the record says where the key was taken");
});

test("made-up folders and names have no key file", () => {
  for (const path of ["/zq7/.aws/credentials", "/.aws/credentials.json", "/.aws/", "/credentials", "/home/zq7/.aws/credentials", "/.s3cfg/x"]) assert.equal(cloudAt(path, "", new Request("https://firm.test/")), "", path);
});

test("whatever way it is signed: the name of the key is all that counts", async () => {
  const { id, store } = await opened();
  const both = [V4(id), V4(id, "f".repeat(64)), V2(id)];
  for (const headers of both) assert.equal(rowsOf((await store("/floor-files", { headers })).text).length, 6);
  for (const query of [`X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${id}%2F20261229%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Signature=00`, `AWSAccessKeyId=${id}&Signature=x&Expires=1`]) assert.equal(rowsOf((await store(`/floor-files?${query}`, { headers: {} })).text).length, 6, query);
  const other = await store("/floor-files", { headers: V4("app-" + "1".repeat(20)) });
  assert.deepEqual([other.status, code(other.text)], [403, "InvalidAccessKeyId"]);
  const none = await store("/floor-files", { headers: {} });
  assert.deepEqual([none.status, code(none.text)], [403, "AccessDenied"]);
});

test("a list by prefix, where it is, and one file at a time", async () => {
  const { store, id } = await opened();
  const all = await store("/floor-files?list-type=2&prefix=&encoding-type=url");
  const rows = rowsOf(all.text);
  assert.deepEqual(rows.map(({ name }) => name), [...rows.map(({ name }) => name)].sort(), "in the order of the names");
  assert.match(all.text, /<KeyCount>6<\/KeyCount><MaxKeys>1000<\/MaxKeys><IsTruncated>false/);
  assert.deepEqual(rowsOf((await store("/floor-files/?prefix=st&delimiter=%2F")).text).map(({ name }) => name), ["staff.csv"]);
  assert.equal(rowsOf((await store("/floor-files?prefix=zq7")).text).length, 0);
  assert.match((await store("/floor-files?location")).text, /<LocationConstraint><\/LocationConstraint>/);
  assert.equal((await store("/floor-files", { method: "HEAD" })).status, 200);
  for (const { name, size, etag, at } of rows) {
    const looked = await store(`/floor-files/${name}`, { method: "HEAD" });
    assert.deepEqual([looked.status, looked.headers.get("content-length"), looked.headers.get("etag"), new Date(looked.headers.get("last-modified")).toISOString()], [200, String(size), etag.replaceAll("&quot;", '"'), at], name);
    const got = await store(`/floor-files/${name}`);
    if (name === "customers-old.csv") assert.equal(got.status, 403);
    else assert.deepEqual([got.status, got.text.length], [200, size], name);
  }
  assert.equal(code((await store("/floor-files/zq7")).text), "NoSuchKey");
  assert.equal(code((await store("/zq7")).text), "NoSuchBucket");
  for (const what of ["acl", "policy", "versions", "uploads"]) assert.equal(code((await store(`/floor-files?${what}`)).text), "AccessDenied");
});

test("the storage shows the same files as the command line, and the key in one says where it was taken", async () => {
  const { store, type, ask } = await opened();
  const listing = (await type("ls -la /srv/floor/files")).out;
  for (const { name, size } of rowsOf((await store("/floor-files")).text)) {
    assert.match(listing, new RegExp(` ${size} .* ${name.replace(".", "\\.")}\n`), name);
    const typed = await type(`cat /srv/floor/files/${name}`);
    if (name === "customers-old.csv") assert.match(typed.out, /Permission denied/);
    else assert.equal(typed.out, (await store(`/floor-files/${name}`)).text, name);
    if (name === "import.ini") {
      assert.equal(typed.row.doubles[11], placeNumber("stored"));
      const used = await ask("/api/v1/customers", { at: "", headers: { "x-api-key": keyOf(typed.out) } });
      assert.equal(used.row.doubles[13], placeNumber("stored"));
    }
  }
});

test("the large file is about to come back three times, about a minute apart, and then it has failed for a day", async () => {
  const { store, id } = await opened();
  const take = () => store("/floor-files/customers-old.csv");
  const first = await take();
  assert.deepEqual([first.status, code(first.text), first.headers.get("retry-after")], [403, "InvalidObjectState", String(BACK)]);
  later(20000);
  assert.equal((await take()).headers.get("retry-after"), String(BACK - 20), "too early does not count");
  for (let look = 2; look <= RESTORE.looks; look++) {
    later(BACK * 1000);
    assert.ok((await take()).text.includes(`try again in ${BACK} seconds`), String(look));
  }
  later(BACK * 1000);
  assert.match((await take()).text, /restore from the archive failed/);
  later(2 * HOUR);
  assert.match((await take()).text, /restore from the archive failed/);
  later(25 * HOUR);
  assert.ok((await take()).text.includes(`try again in ${BACK} seconds`));
});

test("after 30 answers the key is disabled for a day, for this visitor only", async () => {
  const { store, ask, id } = await opened();
  let n = 0;
  while ((await store("/floor-files")).status === 200) assert.ok(++n < 40);
  assert.ok(n >= 28 && n <= 30, String(n));
  assert.match((await store("/floor-files/staff.csv")).text, /Access Denied\. This key is disabled/);
  assert.match((await ask("/.aws/credentials", { at: "", headers: V4(id) })).text, /^# This key was disabled on 2026-12-29\.\n$/);
  assert.equal((await ask("/floor-files", { at: "backup.", ip: "198.51.100.4", headers: V4(id) })).status, 200);
  later(23 * HOUR);
  assert.equal((await store("/floor-files")).status, 403, "also after midnight");
  later(2 * HOUR);
  assert.equal((await store("/floor-files")).status, 200);
});

test("a list and a file by one program are one visitor, and a look at the head counts for nothing", async () => {
  const db = d1();
  const { store, id } = await opened({ db });
  const count = async () => (await db.prepare("SELECT who, today FROM maze_visits WHERE part = 'cloud'").all()).results;
  const before = await count();
  await store("/floor-files", { method: "HEAD" });
  assert.deepEqual(await count(), before);
  await store("/floor-files", { headers: { ...V4(id), "x-amz-content-sha256": "e3" } });
  await store("/floor-files/staff.csv", { headers: { ...V4(id), "x-amz-checksum-mode": "ENABLED", "amz-sdk-request": "attempt=1" } });
  const after = await count();
  assert.equal(after.length, before.length, JSON.stringify(after));
  assert.equal(after.reduce((sum, { today }) => sum + today, 0) - before.reduce((sum, { today }) => sum + today, 0), 2);
});

test("switched off, or without the name backup, it is as if it had never been made, and nothing points there", async () => {
  for (const options of [{ off: ["cloud"] }, { names: ["ci", "old"] }]) {
    forget();
    const { ask, type } = firm({ on: ["shell"], ...options });
    assert.ok(!/endpoint_url/.test((await ask("/.aws/credentials", { at: "" })).text));
    assert.equal((await ask("/.s3cfg", { at: "" })).none, true);
    assert.equal((await ask("/floor-files", { at: "backup.", headers: V4("app-" + "1".repeat(20)) })).none, true);
    for (const name of ["README.txt", "import.ini", "labels.csv", "night-jobs.txt", "staff.csv"]) assert.ok(!/floor-files|\.aws|s3cfg/.test((await type(`cat /srv/floor/files/${name}`)).out), name);
  }
  forget();
  const { store } = await opened({ off: ["ci", "line", "code", "api"] });
  assert.ok(!/https?:/.test((await store("/floor-files/night-jobs.txt")).text + (await store("/floor-files/import.ini")).text));
});

test("without a key the start page of the backups is what it was", async () => {
  const { ask } = await opened();
  const page = await ask("/", { at: "backup." });
  assert.match(page.text, /floor-2026-\d\d-\d\d\.sql\.gz/);
  assert.equal(page.row.blobs[1], "store");
});

test("without the database, or with one that fails, it still answers", async () => {
  const broken = { prepare: () => ({ bind() { return this; }, all: async () => { throw new Error("no"); }, first: async () => { throw new Error("no"); }, run: async () => { throw new Error("no"); } }), batch: async () => { throw new Error("no"); } };
  for (const db of [undefined, null, broken]) {
    forget();
    const { store } = await opened(db === undefined ? {} : { db });
    assert.equal(rowsOf((await store("/floor-files")).text).length, 6);
  }
});

test("nothing that was sent comes back, nobody is named, and every answer is small", async () => {
  const { ask, store } = await opened();
  const texts = [];
  for (const path of ["/.aws/credentials", "/.aws/config", "/.s3cfg", "/.boto"]) texts.push((await ask(path, { at: "" })).text);
  for (const path of ["/", "/floor-files", "/floor-files?prefix=zq7", "/floor-files?location=zq7", "/floor-files?zq7", "/zq7", "/floor-files/zq7", "/floor-files/%3Czq7%3E", "/floor-files?marker=zq7&delimiter=zq7", "/floor-files/README.txt", "/floor-files/import.ini", "/floor-files/labels.csv", "/floor-files/night-jobs.txt", "/floor-files/staff.csv", "/floor-files/customers-old.csv"]) texts.push((await store(path)).text);
  for (const text of texts) {
    assert.ok(!text.includes("zq7"), text);
    assert.ok(text.length < 8192 && /^[\x20-\x7e\n]*$/.test(text), text);
    for (const re of TOKENS) assert.ok(!re.test(text), `${re}: ${text}`);
    for (const [, host] of text.matchAll(/https?:\/\/([^\s/"<]+)/g)) assert.match(host, /^(?:backup\.|ci\.)?firm\.test$/);
  }
  assert.equal(CLOUD_WAYS.length, MODULES.cloud.variants);
});

test("the storage answers what programs ask besides: parts, pages, lengths and other spellings", async () => {
  const { store, id } = await opened();
  const all = await store("/floor-files/README.txt");
  assert.deepEqual([all.headers.get("content-length"), all.headers.get("accept-ranges")], [String(all.text.length), "bytes"]);
  for (const [range, status, text, said] of [["bytes=7-11", 206, "files", "bytes 7-11/"], ["bytes=-4", 206, all.text.slice(-4), `bytes ${all.text.length - 4}-${all.text.length - 1}/`], ["bytes=0-99999", 206, all.text, "bytes 0-"], ["bytes=99999-", 416, null, "bytes */"], ["bytes=5-2", 416, null, "bytes */"]]) {
    const got = await store("/floor-files/README.txt", { headers: { ...V4(id), range }, ip: "203.0.113.9" });
    assert.equal(got.status, status, range);
    if (text !== null) assert.equal(got.text, text);
    assert.ok(got.headers.get("content-range").startsWith(said));
  }
  for (const query of ["?partNumber=1&x-id=GetObject", "?versionId=null", "?response-content-disposition=attachment"]) assert.equal((await store(`/floor-files/README.txt${query}`)).status, 200, query);
  assert.equal((await store("/floor%2Dfiles/README%2Etxt")).status, 200);
  assert.equal((await store("/?max-buckets=1000&x-id=ListBuckets")).status, 200);
  assert.equal((await store("/floor-files/?list-type=2&metadata=true&fetch-owner=true&prefix=")).status, 200);
  // Two at a time, until there is no more.
  const names = [];
  let query = "?list-type=2&max-keys=2";
  for (let i = 0; i < 4 && query; i++) {
    const { text } = await store(`/floor-files${query}`);
    names.push(...rowsOf(text).map((r) => r.name));
    const [, mark] = /<IsTruncated>true<\/IsTruncated><NextContinuationToken>(\w+)</.exec(text) || [];
    query = mark && `?list-type=2&max-keys=2&continuation-token=${mark}`;
  }
  assert.deepEqual([names.length, [...new Set(names)].sort()], [6, names]);
  assert.deepEqual(rowsOf((await store("/floor-files?start-after=labels.csv")).text).map((r) => r.name), names.filter((n) => n > "labels.csv"));
});

test("nothing can be put there, and taking all files at once does not hold up the large one", async () => {
  const { store, ask } = await opened();
  for (const [method, path, body] of [["PUT", "/floor-files/test.txt", "x"], ["POST", "/floor-files?delete", "x"], ["DELETE", "/floor-files/README.txt"], ["PUT", "/newbucket"]]) {
    const got = await store(path, { method, body });
    assert.deepEqual([got.status, code(got.text)], [403, "AccessDenied"], `${method} ${path}`);
    assert.match(got.said, /\|tried to change the storage, /);
  }
  assert.ok((await ask("/newbucket", { at: "backup.", method: "PUT", body: "x" })).none);
  const names = rowsOf((await store("/floor-files")).text).map((r) => r.name);
  const said = [];
  for (let i = 0; i < 4; i++) {
    const got = await Promise.all(names.map((name) => store(`/floor-files/${name}`)));
    said.push(/failed/.test(got[names.indexOf("customers-old.csv")].text));
    later((BACK + 1) * 1000);
  }
  assert.ok(said.includes(true) || (await store("/floor-files/customers-old.csv")).text.includes("failed"), said.join());
});

test("what is sent to that name for another trap still goes there, also with a signature", async () => {
  for (const off of [[], ["cloud"]]) {
    const { ask, id } = off.length ? { ...firm({ on: ["shell"], off }), id: "app-0123456789abcdef0123" } : await opened();
    for (const headers of [{}, V4(id)]) {
      assert.match((await ask("/floor-files/x.txt", { at: "backup.", body: "<?php system($_GET['c']); ?>", headers })).said, /\|exploit\|break-in/);
      assert.equal((await ask("/login", { at: "backup.", body: "user=ann&password=x", headers })).none, false);
      assert.match((await ask("/api/v1/orders", { at: "backup.", body: "{}", headers })).said, /\|api\|/);
    }
    assert.ok((await ask("/zq-files/x.txt", { at: "backup.", body: "x" })).none);
  }
});

test("the program that finds the key and the one that uses it are one visitor, and only our key is said to be disabled", async () => {
  const { ask, id, store } = await opened();
  const other = { ...V4(id), "accept-encoding": "identity", "x-amz-content-sha256": "e", accept: "*/*" };
  const made = /nightly copy of (\S+)/.exec((await ask("/.aws/credentials", { at: "", headers: { accept: "*/*", "accept-language": "en" } })).text)[1];
  const rows = rowsOf((await ask("/floor-files", { at: "backup.", headers: other })).text);
  assert.equal(rows.sort((a, b) => (a.at < b.at ? 1 : -1))[0].name, made);
  for (let i = 0; i < 35; i++) assert.equal(code((await ask("/floor-files", { at: "backup." })).text), "AccessDenied");
  assert.equal((await store("/floor-files")).status, 200, "looks without a key do not count");
  for (let i = 0; i < 30; i++) await store("/floor-files");
  assert.match((await store("/floor-files")).text, /This key is disabled/);
  assert.doesNotMatch((await ask("/floor-files", { at: "backup." })).text, /disabled/);
  assert.equal(code((await ask("/floor-files", { at: "backup.", headers: V4("app-11111111111111111111") })).text), "InvalidAccessKeyId");
  assert.ok((await ask("/zq-files/a", { at: "backup." })).none);
});

test("asking on while the key is disabled does not make that longer", async () => {
  const { store } = await opened();
  for (let i = 0; i < 31; i++) await store("/floor-files");
  for (let i = 0; i < 45; i++) {
    later(30 * 60 * 1000);
    assert.match((await store("/floor-files")).text, /disabled/);
  }
  later(2 * 3600 * 1000);
  assert.equal((await store("/floor-files")).status, 200);
});
