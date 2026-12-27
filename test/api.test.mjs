// The made-up company's API: only where it is switched on, everything its
// description lists answers and nothing else does, and its records agree.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { applySite, apiSites, normalizeSites } from "../src/sites-list.js";
import { API_SENDS } from "../src/api.js";
import { PLAIN } from "../src/world.js";
import { faults } from "./lint.mjs";

const SEED = "0123456789abcdef".repeat(4);
const STORY = {
  name: "Example Co",
  app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }],
  products: ["Dock Planner", "Stock Count"],
  numbers: { order: "SO-20418", invoice: "INV-88213" },
};
const LIST = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true }, { host: "wild.test", name: "", at: 1, minotaur: true }, { host: "tame.test", name: "", at: 1, api: true }] };
const PASSWORD = "Zq7-my-real-password";

console.log = () => {}; // one line a request, and there are thousands
async function ask(path, { host = "firm.test", method = "GET", headers = {}, body, ip = "203.0.113.9", site = 404, seed = SEED, sites = LIST } = {}) {
  const rows = [];
  const waits = [];
  const seen = [];
  const env = {
    LABYRINTH_SEED: seed,
    LABYRINTH_KEY: "k".repeat(40),
    LABYRINTH_COMPANY_HOSTS: "firm.test,www.firm.test",
    LABYRINTH_DELAY_MS: "20",
    LABYRINTH_MIN_DELAY_MS: "10",
    LABYRINTH_MAX_DELAY_MS: "30",
    LABYRINTH_NET_BURST: "100000",
    LABYRINTH_NET_DAY: "100000",
    LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_MISS_AE: { writeDataPoint: () => {} },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
  };
  const request = new Request(`https://${host}${path}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...(body ? { "content-type": "application/json", "content-length": String(body.length) } : {}), ...headers } });
  const res = await withLabyrinth({ fetch: async (r) => (seen.push(r === request), new Response("the site", { status: site })) }, { story: STORY }).fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  assert.ok(!JSON.stringify(rows).includes(PASSWORD) && !text.includes(PASSWORD), "nothing sent is kept or repeated");
  return { status: res.status, text, headers: res.headers, row: rows[0], none: text === "the site", json: () => JSON.parse(text), said: rows.length ? rows[0].blobs[19] : "" };
}
test.beforeEach(() => forget());

const markedKey = async (options) => /APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})/.exec((await ask("/.env", options)).text)[1];

test("it is off unless the owner switched it on, in Minotaur mode", async () => {
  assert.deepEqual([...apiSites(LIST)], ["firm.test"]);
  assert.match(applySite(LIST, { do: "api", host: "shop.test" }).error, /Minotaur/);
  assert.match(applySite(LIST, { do: "api", host: "tame.test" }).error, /Minotaur/);
  const { doc } = applySite(LIST, { do: "api", host: "wild.test" });
  assert.deepEqual([...apiSites(doc)], ["firm.test", "wild.test"]);
  assert.deepEqual([...apiSites(applySite(doc, { do: "noapi", host: "wild.test" }).doc)], ["firm.test"]);
  assert.deepEqual([...apiSites(applySite(doc, { do: "calm", host: "wild.test" }).doc)], ["firm.test"]);
  assert.deepEqual([...apiSites({ v: 1, sites: [{ host: "a.test", minotaur: true, api: "yes" }, { host: "b.test", minotaur: true, api: true }, { host: "www.b.test", minotaur: true }] })], [], "of two old entries both have to have it");
  assert.equal(normalizeSites(doc).sites.length, 3);
  const every = ["/swagger.json", "/openapi.yaml", "/v3/api-docs", "/swagger-ui.html", "/api/v1/users", "/api/v1/customers/1001", "/api/v1/orders", "/api/config"];
  for (const options of [{ host: "wild.test" }, { host: "tame.test" }, { host: "unknown.test" }, { sites: null }, { seed: "" }, { site: 200 }]) {
    for (const path of every) {
      forget();
      assert.ok((await ask(path, options)).none, `${path} ${JSON.stringify(options)}`);
    }
    for (const path of ["/api/v1/auth/login", "/api/v1/orders"]) {
      forget();
      assert.ok((await ask(path, { ...options, method: "POST", body: `{"password":"${PASSWORD}"}` })).none);
    }
  }
});

test("the descriptions agree, and everything they list answers", async () => {
  const two = (await ask("/swagger.json")).json();
  const three = (await ask("/openapi.json")).json();
  assert.equal(two.swagger, "2.0");
  assert.match(three.openapi, /^3\.0\.\d$/);
  assert.equal(two.info.title, "Example Co API");
  const calls = (doc) => Object.entries(doc.paths).flatMap(([path, ways]) => Object.keys(ways).map((way) => `${way} ${path}`));
  assert.deepEqual(calls(two), calls(three));
  assert.equal(two.host, undefined);
  assert.deepEqual([two.basePath, three.servers], ["/api/v1", [{ url: "/api/v1" }]]);
  for (const [path, same] of [["/api/swagger.json", two], ["/v2/api-docs", two], ["/swagger/v1/swagger.json", two], ["/api/openapi.json", three], ["/v3/api-docs", three], ["/api-docs", three]]) assert.deepEqual((await ask(path)).json(), same, path);
  for (const [path, doc] of [["/swagger.yaml", two], ["/openapi.yaml", three]]) assert.deepEqual(readYaml((await ask(path)).text), doc, path);
  const key = await markedKey();
  await Promise.all(Object.entries(three.paths).map(async ([path, ways]) => {
    const id = ((ways.get || {}).parameters || []).find((p) => p.name === "id");
    if (/^\/(queue|import)\/|^\/payouts$|^\/keys\/renew$/.test(path)) return; // line, fetch-box, circle and renew.test.mjs
    const at = `/api/v1${path.replace("{id}", id ? id.example : "1001")}`;
    for (const [way, op] of Object.entries(ways)) {
      const sends = way !== "get";
      const bare = await ask(at, { method: way.toUpperCase(), ...(way === "post" || way === "put" ? { body: "{}" } : {}) });
      assert.ok(!bare.none, `${way} ${at}`);
      // The waiting line knows only the export that somebody has (line.test.mjs).
      assert.equal(bare.status, op.security ? 401 : way === "post" ? 401 : op.responses[202] ? 202 : 200, `${way} ${at}`);
      if (op.security) assert.equal((await ask(at, { method: way.toUpperCase(), headers: { "x-api-key": key } })).status, /\/export/.test(path) ? 202 : sends ? 403 : 200);
    }
  }));
  for (const page of ["/swagger-ui.html", "/swagger/", "/swagger-ui/index.html"]) {
    const got = await ask(page);
    assert.match(got.text, /<title>Swagger UI<\/title>/);
    assert.doesNotMatch(got.text, /<(script|form|input|iframe|img|link)|https?:/i);
    assert.match(got.headers.get("content-security-policy"), /default-src 'none'.*sandbox/);
    await Promise.all([...got.text.matchAll(/href="([^"]+)"/g)].map(async ([, to]) => assert.ok(!(await ask(to)).none, to)));
    const tried = await ask(`${page}?configUrl=https://example.com/x.json`);
    assert.equal(tried.text, got.text);
    assert.match(tried.said, /tried to load a file/);
    assert.ok(!tried.said.includes("example"));
  }
});

test("nothing else under /api/ answers", async () => {
  const paths = ["/api/health", "/api/status", "/api/ping", "/api/auth/session", "/docs", "/api/docs", "/api/v2/users", "/api/v1/zxqvkj", "/api/zxqvkj", "/api/v1/users/zxqvkj", "/api/v1/users/0", "/api/v1/users/-1", "/api/v1/users/9999", "/api/v1/users/01", "/api/v1/customers/1", "/api/v1/customers/3401", "/api/v1/customers/1001/zxqvkj", "/api/v1/orders/1", "/api/v1/invoices/9999999", "/swagger-zxqvkj.json", "/api/v1/USERS", "/api/v1/auth/login"];
  for (const path of paths) assert.ok((await ask(path)).none, path);
  // Where the API begins is written next to a planted key, so a plain visit gets what `/api` says.
  const front = await ask("/api");
  assert.ok(!front.none);
  for (const path of ["/api/v1", "/api/v1/"]) assert.equal((await ask(path)).text, front.text, path);
  for (const host of ["wild.test", "tame.test"]) assert.ok((await ask("/api/v1", { host })).none, host);
  const send = { method: "POST", body: "{}" };
  for (const path of ["/api/v1", "/api/v1/users", "/api/v1/customers/1", "/api/v1/zxqvkj", "/api/v1/auth/logout", "/api/v1/payments"]) assert.ok((await ask(path, send)).none, path);
  // What a real sender sends reaches the site as it came.
  assert.ok((await ask("/api/v1/orders", { ...send, headers: { "stripe-signature": "t=1" } })).none);
  assert.ok((await ask("/api/v1/orders", { ...send, headers: { "sec-fetch-site": "same-origin" } })).none);
  assert.ok(API_SENDS.test("/api/v1/orders") && !API_SENDS.test("/api/v1/invoices"));
});

test("the records agree with each other, with GraphQL and with the story", async () => {
  const key = await markedKey();
  const get = async (path) => (await ask(`/api/v1${path}`, { headers: { "x-api-key": key } })).json();
  const all = async (path) => {
    const first = await get(path);
    const rows = [...first.data];
    const rest = await Promise.all(Array.from({ length: first.pages - 1 }, (unused, i) => get(`${path}?page=${i + 2}`)));
    for (const one of rest) rows.push(...one.data);
    assert.equal(rows.length, first.total, path);
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, path);
    assert.deepEqual((await get(`${path}?page=${first.pages + 1}`)).data, []);
    return rows;
  };
  const users = await all("/users");
  assert.deepEqual(users.map((u) => u.name), STORY.people.map((p) => p.name));
  const customers = await all("/customers");
  assert.equal(customers.length, 2400);
  const orders = await get("/orders");
  assert.ok(orders.total > 2400 && orders.total <= 40000);
  assert.deepEqual((await get("/orders/20418")).number, "SO-20418");
  await Promise.all([1, 2, 7, orders.pages].map(async (page) => {
    await Promise.all((await get(`/orders?page=${page}`)).data.slice(0, 6).map(async (o) => {
      assert.deepEqual(await get(`/orders/${o.id}`), o);
      assert.equal((await get(`/customers/${o.customer_id}`)).id, o.customer_id);
      const theirs = await all(`/customers/${o.customer_id}/orders`);
      assert.ok(theirs.some((one) => one.id === o.id) && theirs.every((one) => one.customer_id === o.customer_id));
      assert.ok(o.lines.every((l) => STORY.products.includes(l.item)));
      if (!o.invoice_id) return;
      const bill = await get(`/invoices/${o.invoice_id}`);
      assert.deepEqual([bill.order_id, bill.customer_id, bill.total], [o.id, o.customer_id, o.total]);
    }));
  }));
  for (const c of customers.slice(0, 200)) assert.ok(users.some((u) => u.id === c.account_manager_id));
  const { data } = (await ask("/graphql", { method: "POST", body: '{"query":"{ users { id name email role } invoices { id number status total userId } }"}' })).json();
  for (const u of data.users.nodes) assert.deepEqual((({ id, name, email, role }) => ({ id: String(id), name, email, role }))(users[u.id - 1]), u);
  for (const i of data.invoices.nodes) assert.deepEqual((({ id, number, status, total, user_id }) => ({ id: String(id), number, status, total, userId: String(user_id) }))(await get(`/invoices/${i.id}`)), i);
  // The same every time, and other records on another seed.
  assert.equal((await ask("/api/v1/customers")).text, (await ask("/api/v1/customers")).text);
  const before = (await ask("/api/v1/customers")).text;
  assert.notEqual((await ask("/api/v1/customers", { seed: "another-seed-".repeat(4) })).text, before);
});

test("the closed doors open for a key of ours, and nothing shown is written down", async () => {
  const key = await markedKey();
  const at = "/api/v1/orders";
  const none = await ask(at);
  assert.deepEqual([none.status, none.json()], [401, { error: "api key required" }]);
  assert.match(none.said, /^GET\|api\|asked for a key\|rest$/);
  for (const headers of [{ "x-api-key": PASSWORD }, { authorization: `Bearer ${PASSWORD}` }, { authorization: `Basic ${btoa(`a:${PASSWORD}`)}` }]) {
    const wrong = await ask(at, { headers });
    assert.deepEqual([wrong.status, wrong.json()], [403, { error: "key not valid" }]);
    assert.match(wrong.said, /wrong key by (key|bearer|basic), \d+ long/);
  }
  assert.equal((await ask(`${at}?api_key=${PASSWORD}`)).status, 403);
  for (const [path, headers] of [[at, { "x-api-key": key }], [at, { authorization: `Bearer ${key}` }], [`${at}?api_key=${key}`, {}]]) {
    const got = await ask(path, { headers });
    assert.equal(got.status, 200, path);
    assert.match(got.said, /marked key by/);
    assert.ok(!JSON.stringify(got.row).includes(key));
    assert.equal(got.row.doubles[5], 20, "the record says which lure it was");
  }
  // Shown by somebody else it opens as well, and one that is made up never does.
  assert.equal((await ask(at, { headers: { "x-api-key": key }, ip: "198.51.100.7" })).status, 200);
  assert.equal((await ask(at, { headers: { "x-api-key": `app-${"0".repeat(20)}` } })).status, 403);
  const keys = (await ask("/api/v1/admin/keys", { headers: { "x-api-key": key } })).json();
  assert.match(keys.data[0].key, /^app-[0-9a-f]{20}$/);
  assert.equal((await ask(at, { headers: { "x-api-key": keys.data[0].key } })).status, 200);
  // The settings that bots ask an API for hold the key too.
  assert.match((await ask("/api/config")).text, /app-[0-9a-f]{20}/);
});

test("signing in gives a token that opens the doors here and nowhere else", async () => {
  let token = "";
  let refused = 0;
  for (let i = 0; i < 200 && !token; i++) {
    const got = await ask("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ username: `admin${i}`, password: PASSWORD }) });
    if (got.status === 200) token = got.json().token;
    else refused += got.status === 401 ? 1 : 0;
  }
  assert.match(token, /^ex_[0-9a-f]{24}$/);
  assert.ok(refused > 0);
  const at = "/api/v1/invoices";
  const use = (options = {}) => ask(at, { headers: { authorization: `Bearer ${token}` }, ...options });
  const got = await use();
  assert.equal(got.status, 200);
  assert.match(got.said, /our token by bearer/);
  assert.ok(!JSON.stringify(got.row).includes(token));
  assert.equal((await use({ host: "www.firm.test" })).status, 200);
  assert.equal((await ask(at, { headers: { authorization: `Bearer ${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}` } })).status, 403);
  forget();
  const both = applySite(LIST, { do: "api", host: "wild.test" }).doc;
  assert.equal((await use({ host: "wild.test", sites: both })).status, 403);
  assert.equal((await ask("/api/v1/auth/login", { method: "POST", body: "x".repeat(9000) })).status, 400);
});

test("every body is inert, and a HEAD says the same", async () => {
  const key = await markedKey();
  for (const path of ["/swagger.json", "/openapi.json", "/swagger.yaml", "/openapi.yaml", "/api/v1/users", "/api/v1/customers", "/api/v1/customers?page=77", "/api/v1/orders", "/api/v1/invoices", "/api/v1/admin/accounts"]) {
    const got = await ask(path, { headers: { "x-api-key": key } });
    // The only thing they are allowed that no other decoy is: some length.
    const found = faults({ kind: "rest", type: got.headers.get("content-type"), status: got.status, headers: got.headers, bytes: new TextEncoder().encode(got.text) }, null, PLAIN);
    assert.deepEqual(found.filter((one) => !/^\d+ bytes$/.test(one)), [], path);
    assert.ok(got.text.length < 45000, path);
    const head = await ask(path, { method: "HEAD", headers: { "x-api-key": key } });
    assert.deepEqual([head.status, head.text, Number(head.headers.get("content-length"))], [200, "", new TextEncoder().encode(got.text).length], path);
  }
});

// Enough YAML for what api.js writes: maps, lists, and values as JSON has them.
function readYaml(text) {
  const lines = text.trimEnd().split("\n").map((line) => ({ pad: /^ */.exec(line)[0].length, line: line.trimStart() }));
  let at = 0;
  const block = (pad) => {
    const list = lines[at].line.startsWith("- ");
    const out = list ? [] : {};
    while (at < lines.length && lines[at].pad === pad && lines[at].line.startsWith("- ") === list) {
      const { line } = lines[at];
      if (list) {
        const rest = line.slice(2);
        if (/^("|\d|true|false|null|\[\]|\{\})/.test(rest) && !/^"[^"]*":/.test(rest)) {
          out.push(JSON.parse(rest));
          at++;
        } else {
          lines[at] = { pad: pad + 2, line: rest };
          out.push(block(pad + 2));
        }
        continue;
      }
      const [, name, value] = /^("[^"]*"|[A-Za-z_]+):(?: (.*))?$/.exec(line);
      const key = name.startsWith('"') ? JSON.parse(name) : name;
      at++;
      out[key] = value === undefined ? block(lines[at].pad) : JSON.parse(value);
    }
    return out;
  };
  return block(0);
}

test("lists are quick, and what a walk is after takes as long as a bot stays, key or no key", async () => {
  const { labyrinth } = await import("../src/trap.js");
  const { worldOf } = await import("../src/world.js");
  const site = worldOf(SEED, "firm.test", { story: STORY, hosts: "firm.test", wild: true });
  const paced = async (path) => {
    let how;
    const res = labyrinth(new Request(`https://firm.test${path}`), { wild: true, api: SEED, site, home: "firm.test", pace: (one) => ((how = one), { delayMs: 5 }) });
    await res.text();
    return how.long;
  };
  const list = (await ask("/api/v1/customers")).json().data[0].id;
  for (const path of ["/openapi.json", "/api/v1/users", "/api/v1/customers", "/api/v1/orders", "/api/v1/invoices", `/api/v1/customers/${list}/orders`]) assert.equal(await paced(path), false, path);
  for (const path of ["/api/v1/users/1", `/api/v1/customers/${list}`, "/api/v1/admin/keys", "/api/v1/admin/accounts", "/api/v1/export/customers.csv"]) assert.equal(await paced(path), true, path);
});
