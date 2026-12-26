// What the made-up company left readable: its images, its settings page and the
// folder index files (leftovers.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { folderIndex } from "../src/leftovers.js";
import { placeNumber } from "../src/planted.js";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";

const SEED = "0123456789abcdef".repeat(4);
const A = "203.0.113.9";
const people = ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" }));
const STORY = { name: "Example Co", app: "floor", people, servers: [{ name: "floor-db-1", use: "Main database" }] };
const OTHER = { name: "Second Co", app: "bench", people, servers: [{ name: "bench-db-1", use: "Main database" }] };
console.log = () => {};
test.beforeEach(() => forget());

async function ask(path, { ip = A, host = "firm.test", story = STORY, seed = SEED, api = true, headers = {}, method = "GET" } = {}) {
  const rows = [];
  const waits = [];
  const env = {
    LABYRINTH_SEED: seed, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test,second.test",
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? { v: 1, sites: [{ host, name: "", at: 1, minotaur: api, api }] } : null) },
  };
  const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story }).fetch(new Request(`https://${host}${path}`, { method, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...headers } }), env, { waitUntil: (p) => waits.push(p) });
  // The big download among the decoys breaks off on purpose.
  const bytes = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(1)));
  await Promise.all(waits);
  const text = new TextDecoder().decode(bytes);
  return { bytes, text, json: () => JSON.parse(text), status: res.status, headers: res.headers, keys: rows.length ? rows[0].doubles.slice(11, 15) : null, action: rows.length ? rows[0].blobs[19].split("|")[2] : "" };
}
const digest = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

// A reader of the format, written from its description and not from the writer.
function namesIn(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const ascii = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
  assert.deepEqual([v.getUint32(0), ascii(4, 4)], [1, "Bud1"]);
  const info = v.getUint32(8) + 4;
  assert.equal(v.getUint32(16) + 4, info);
  const blocks = Array.from({ length: v.getUint32(info) }, (_, i) => v.getUint32(info + 8 + 4 * i));
  const place = (id) => [(blocks[id] & ~31) + 4, 1 << (blocks[id] & 31)];
  let at = info + 8 + 1024;
  assert.equal(v.getUint32(at), 1);
  assert.equal(ascii(at + 5, bytes[at + 4]), "DSDB");
  const [head] = place(v.getUint32(at + 9));
  // Nothing that is used is also free, and no two blocks lie on each other.
  at += 13;
  const taken = blocks.map((b) => [b & ~31, (b & ~31) + (1 << (b & 31))]).concat([[0, 32]]);
  for (let power = 0; power < 32; power++) for (let n = v.getUint32(at), i = ((at += 4), 0); i < n; i++, at += 4) taken.push([v.getUint32(at), v.getUint32(at) + 2 ** power]);
  taken.sort((a, b) => a[0] - b[0]);
  taken.forEach(([from], i) => assert.equal(from, i ? taken[i - 1][1] : 0));
  assert.equal(taken.at(-1)[1], 2 ** 31);
  const [node, size] = place(v.getUint32(head));
  assert.deepEqual([v.getUint32(node), v.getUint32(node + 4)], [0, v.getUint32(head + 8)]);
  const names = [];
  at = node + 8;
  for (let i = 0; i < v.getUint32(node + 4); i++) {
    const n = v.getUint32(at);
    names.push(new TextDecoder("utf-16be").decode(bytes.subarray(at + 4, at + 4 + 2 * n)));
    at += 4 + 2 * n;
    assert.equal(ascii(at, 8), "Ilocblob");
    at += 12 + v.getUint32(at + 8);
  }
  assert.ok(at <= node + size);
  return names;
}

test("on a site that is no such company every address is answered as before", async () => {
  for (const path of ["/v2/_catalog", "/.DS_Store", "/actuator/env"]) {
    const { text } = await ask(path, { api: false });
    assert.doesNotMatch(text, /floor-|Bud1|propertySources|repositories/);
  }
});

test("a walk through the images fits together, and never gets a layer", async () => {
  assert.equal((await ask("/v2/")).text, "{}");
  const { repositories } = (await ask("/v2/_catalog")).json();
  assert.ok(repositories.length >= 5 && repositories.length <= 8 && repositories.every((name) => name.startsWith("floor")));
  for (const name of [repositories[0], repositories.at(-1)]) {
    const { tags } = (await ask(`/v2/${name}/tags/list`)).json();
    assert.ok(tags.length >= 3 && tags.length <= 9 && tags.at(-1) === "latest", tags.join());
    for (const tag of [tags[0], "latest"]) {
      const got = await ask(`/v2/${name}/manifests/${tag}`);
      assert.equal(got.headers.get("docker-content-digest"), digest(got.bytes));
      const { config, layers } = got.json();
      assert.ok(layers.length >= 3 && layers.length <= 6);
      const settings = await ask(`/v2/${name}/blobs/${config.digest}`);
      assert.deepEqual([digest(settings.bytes), settings.bytes.length], [config.digest, config.size]);
      assert.equal(settings.json().rootfs.diff_ids.length, layers.length);
      assert.equal(settings.keys[0], placeNumber("image"));
      const layer = await ask(`/v2/${name}/blobs/${layers[0].digest}`);
      assert.equal(layer.status, 401);
      assert.ok(layer.bytes.length < 200);
    }
    const by = await ask(`/v2/${name}/manifests/latest`);
    assert.equal((await ask(`/v2/${name}/manifests/${digest(by.bytes)}`)).text, by.text);
  }
  for (const path of ["/v2/nobody/tags/list", "/v2/floor/manifests/9.9.9", `/v2/floor/blobs/sha256:${"0".repeat(64)}`]) assert.equal((await ask(path)).status, 404);
  assert.equal((await ask("/v2/nobody/tags/list")).json().errors[0].code, "NAME_UNKNOWN");
});

test("the keys in an image and on the settings page open the API, and the record says where they lay", async () => {
  const { config } = (await ask("/v2/floor/manifests/latest")).json();
  const image = await ask(`/v2/floor/blobs/${config.digest}`);
  const page = await ask("/actuator/env");
  for (const [said, place] of [[image.text.match(/API_KEY=([^"]+)/)[1], "image"], [page.json().propertySources[1].properties.API_CLIENT.value, "health"]]) {
    const orders = await ask("/api/v1/orders", { ip: "198.51.100.4", headers: { "x-api-key": said } });
    assert.equal(orders.status, 200);
    assert.equal(orders.keys[2], placeNumber(place));
  }
});

test("the settings page: five addresses, no program named, and nothing else under it", async () => {
  const env = await ask("/actuator/env");
  const all = env.json().propertySources.flatMap((s) => Object.entries(s.properties));
  assert.ok(all.length >= 60 && all.length <= 90, String(all.length));
  assert.ok(all.filter(([name]) => /password|secret/i.test(name)).every(([, v]) => v.value === "******"));
  const { _links } = (await ask("/actuator")).json();
  for (const { href } of Object.values(_links)) assert.equal((await ask(new URL(href).pathname)).status, 200);
  for (const path of ["/actuator", "/actuator/health", "/actuator/info", "/actuator/env", "/actuator/mappings", "/actuator/heapdump"]) {
    const got = await ask(path);
    assert.doesNotMatch(got.text + JSON.stringify([...got.headers]), /spring|java|tomcat|jvm|servlet|boot/i);
  }
  assert.match((await ask("/actuator/mappings")).text, /\{GET \[\/api\/v1\/admin\/accounts\]\}/);
  for (const path of ["/actuator/heapdump", "/actuator/shutdown", "/actuator/loggers"]) assert.equal((await ask(path)).status, 404);
  assert.match((await ask("/actuator/gateway/routes")).action, /Spring Gateway/);
});

test("the folder index can be read, and everything it names is there", async () => {
  const root = await ask("/.DS_Store");
  const names = namesIn(root.bytes);
  assert.ok(names.length >= 8 && names.length <= 12);
  let folders = 0;
  for (const name of names) {
    const got = await ask(`/${name}`);
    assert.ok(got.status !== 404 && got.text !== "the site", name);
    if (name.includes(".")) continue;
    folders++;
    const inside = await ask(`/${name}/.DS_Store`);
    for (const one of namesIn(inside.bytes)) {
      const deeper = await ask(`/${name}/${one}`);
      assert.ok(deeper.status !== 404 && deeper.text !== "the site", `${name}/${one} ${deeper.status} ${deeper.text.slice(0, 60)}`);
    }
  }
  assert.ok(folders >= 4);
  assert.deepEqual(namesIn(folderIndex(["b", "A", "c.d"])), ["A", "b", "c.d"]);
});

test("two companies share no image and no line of settings that says who they are", async () => {
  const second = { host: "second.test", story: OTHER, seed: "f".repeat(64) };
  const [a, b] = [(await ask("/v2/_catalog")).json().repositories, (await ask("/v2/_catalog", second)).json().repositories];
  assert.equal(a.filter((name) => b.includes(name)).length, 0);
  assert.doesNotMatch((await ask("/actuator/env", second)).text, /floor|firm\.test/);
  assert.notDeepEqual(namesIn((await ask("/.DS_Store")).bytes), namesIn((await ask("/.DS_Store", second)).bytes));
});
