// A made-up company says the same thing in every place: the API, GraphQL, the tool
// server, the documents, the list of backups and the pages of the old server.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { enter, serverFor, worldOf } from "../src/world.js";

const NOW = Date.UTC(2026, 11, 29, 9, 0, 0);
const DAY = 86400000;
const PEOPLE = ["Ann", "Ben", "Cid", "Dan", "Eve", "Fay", "Gus", "Hal", "Ida"];
const story = (servers = [["db", "Main database"], ["web", "Website"], ["files", "Shared files"], ["build", "Builds"], ["backup", "Backups"]].map(([kind, use]) => ({ name: `floor-${kind}-1`, use }))) => ({
  name: "Example Co", app: "floor", on: ["shell"],
  people: PEOPLE.map((name, i) => ({ name, role: ["Operations", "Development", "Support"][i % 3] })),
  servers,
  releases: [1, 2, 3, 4, 5, 6].map((n) => ({ version: `4.${n}.0`, at: Math.floor(NOW / 1000) - (400 - 60 * n) * 86400 })),
});
console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: NOW });
test.beforeEach(() => (forget(), mock.timers.setTime(NOW)));

function firm(letter = "0") {
  const names = ["api", "old", "backup", "ci"].map((name) => ({ name, at: 1 }));
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names }] };
  const env = {
    LABYRINTH_SEED: letter.repeat(20) + "0123456789abcdef".repeat(2), LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test",
    LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
  };
  const worker = withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: story() });
  return async (path, { host = "firm.test", json, accept = "*/*", method, headers = {} } = {}) => {
    const waits = [];
    const body = json === undefined ? undefined : JSON.stringify(json);
    const res = await worker.fetch(new Request(`https://${host}${path}`, { method: method || (body ? "POST" : "GET"), body, headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x", accept, ...(body ? { "content-type": "application/json", "content-length": String(body.length) } : {}), ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    return { status: res.status, headers: res.headers, text, json: () => JSON.parse(text) };
  };
}
const LETTERS = ["0", "3", "a", "c"];

test("the API, GraphQL and the tool server have the same people, customers and keys", async () => {
  for (const letter of LETTERS) {
    const ask = firm(letter);
    const api = (await ask("/api/v1/users")).json();
    const query = "query($a:String){users(after:$a){nodes{id name email} pageInfo{hasNextPage endCursor} totalCount}}";
    const first = (await ask("/graphql", { json: { query } })).json().data.users;
    const next = (await ask("/graphql", { json: { query, variables: { a: first.pageInfo.endCursor } } })).json().data.users;
    assert.deepEqual([...first.nodes, ...next.nodes].map((u) => [Number(u.id), u.name, u.email]), api.data.map((u) => [u.id, u.name, u.email]));
    assert.deepEqual([first.totalCount, next.totalCount, first.pageInfo.hasNextPage, next.pageInfo.hasNextPage], [PEOPLE.length, PEOPLE.length, true, false]);
    // The same by the address of a GET.
    assert.deepEqual((await ask(`/graphql?query=${encodeURIComponent(query)}&variables=${encodeURIComponent('{"a":"page-2"}')}`)).json().data.users, next);
    // What is said to be there and does not come is a fault, not an empty page.
    const cut = (await ask("/graphql", { json: { query: 'query{invoices(after:"page-2"){nodes{id}}}' } })).json();
    assert.deepEqual([cut.data.invoices, cut.errors[0].path], [null, ["invoices"]]);

    const tool = async (name, args = {}) => JSON.parse((await ask("/mcp", { accept: "application/json", json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } })).json().result.content[0].text);
    assert.deepEqual((await tool("list_users")).results.map((u) => u.name), api.data.map((u) => u.name));
    assert.equal((await tool("search_customers")).total, 2400);
    const orders = (await ask("/api/v1/orders")).json().total;
    for (const [table, count] of [["users", PEOPLE.length], ["customers", 2400], ...(orders ? [["orders", orders]] : [])]) assert.deepEqual((await tool("query_database", { sql: `select count(*) from ${table}` })).rows, [{ count }]);
    // And a dump has everybody.
    assert.equal((await ask("/backup/backup.sql")).text.match(/^INSERT INTO `users`/gm).length, PEOPLE.length);

    // Everybody was there on one of the last days, and not all at the same second.
    const times = api.data.map((u) => Date.parse(u.last_login));
    assert.ok(times.every((at) => at < NOW && at > NOW - 6 * DAY));
    assert.ok(new Set(times.map((at) => at % DAY)).size > PEOPLE.length - 2);
    const keys = (await ask("/graphql", { json: { query: "{apiKeys{nodes{name lastUsedAt}}}" } })).json().data.apiKeys.nodes;
    assert.ok(keys.every((k) => Date.parse(k.lastUsedAt) > NOW - 9 * DAY), JSON.stringify(keys));
  }
});

test("the settings in the handover folder are the company's own, and their key opens the API", async () => {
  for (const letter of LETTERS) {
    const ask = firm(letter);
    const folder = `/ops/handover-${/handover-([0-9a-f]{20})/.exec((await ask("/.env")).text)[1]}`;
    const env = (await ask(`${folder}/prod.env`)).text;
    const live = (await ask(`${folder}/live.json`)).json();
    const [, key] = /^APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})$/m.exec(env);
    assert.deepEqual([live.admin_password, live.username], [key, "floor"]);
    assert.match(env, /^APP_URL=https:\/\/firm\.test$/m);
    assert.match(env, /^DB_DATABASE=floor$/m);
    assert.match((await ask(`${folder}/dump.sql`)).text, /Database: floor$/m);
    assert.doesNotMatch(env, /EXAMPLE|0{8}|A{8}/);
    // The word that every other settings file has for a password is in neither.
    const [, word] = /^DB_PASSWORD=(.*)$/m.exec((await ask("/.env")).text);
    assert.ok(!env.includes(`=${word}\n`) && !Object.values(live).includes(word), word);
    assert.equal((await ask("/api/v1/admin/keys", { headers: { "x-api-key": key } })).status, 200);
    assert.equal((await ask("/api/v1/admin/keys", { headers: { "x-api-key": word } })).status, 403);
    for (const name of ["prod.env", "live.json", "dump.sql"]) {
      const [got, head] = [await ask(`${folder}/${name}`), await ask(`${folder}/${name}`, { method: "HEAD" })];
      assert.deepEqual([head.status, head.headers.get("content-type"), Number(head.headers.get("content-length"))], [200, got.headers.get("content-type"), got.text.length], name);
    }
  }
});

test("the documents say what the API and the list of backups show", async () => {
  for (const letter of LETTERS) {
    const ask = firm(letter);
    const { per_page: size } = (await ask("/api/v1/users")).json();
    assert.ok((await ask("/docs/services/api.md")).text.includes(`A page of a list has ${size} records.`));
    const list = (await ask("/", { host: "backup.firm.test" })).text;
    const made = [...list.matchAll(/(\d{4}-\d\d-\d\d) (\d\d):\d\d {2}/g)].map((m) => ({ day: Date.parse(m[1]), hour: m[2] }));
    assert.ok(made.length > 8 && made.every((one) => ["03", "04"].includes(one.hour)), "begun at three, and it takes a while");
    assert.equal(made.filter((one) => one.day > NOW - 7 * DAY).length, 7);
    assert.match((await ask("/docs/ops/backups.md")).text, /every night at three[\s\S]*\| Database \| every night \| seven nights \|/);
    // Decided in March, and written down before the note that came after it.
    const [, march] = /looked at it on (\d{4}-03-\d\d)\./.exec((await ask("/docs/archive/march.md")).text);
    const [, night] = /last changed on (\S+)\./.exec((await ask("/docs/jobs/night.md")).text);
    assert.equal(Date.parse(night) - Date.parse(march), DAY);
    for (const path of ["/docs/decisions/branches.md", "/docs/ops/access.md", "/docs/ops/restore-test.md", "/docs/ops/queues.md"]) {
      const { text } = await ask(path);
      const [first] = [...text.matchAll(/^- (\d{4}-\d\d-\d\d), /gm)].map((m) => m[1]);
      const told = /(?:Decided on|Agreed on|Held on|outage of) (\d{4}-\d\d-\d\d)/.exec(text)[1];
      assert.ok(told <= first, `${path}: ${told}, ${first}`);
    }
  }
});

test("the servers page names tickets about each server, and the repository is as old as its clone", async () => {
  const ask = firm();
  const rows = [...(await ask("/intranet/servers.html")).text.matchAll(/<tr><td>([^<]+)<\/td>.*?href="(tickets\/\d+\.html)"/g)];
  assert.equal(rows.length, 5);
  for (const [, name, at] of rows) assert.ok((await ask(`/intranet/${at}`)).text.includes(`<td>${name}</td>`), at);
  const dates = await Promise.all(["HEAD", "index", "COMMIT_EDITMSG"].map(async (path) => (await ask(`/.git/${path}`)).headers.get("last-modified")));
  assert.equal(new Set(dates).size, 1, dates.join());
});

test("the old server has the page on its disk that the web hands out", async () => {
  const ask = firm();
  const host = "old.firm.test";
  const { text } = await ask("/", { host });
  for (const page of ["cmd", "shell", "mini"]) {
    const run = async (command) => /<pre>([\s\S]*?)\n?<\/pre>/.exec((await ask(`/${page}.php?cmd=${encodeURIComponent(command)}`, { host })).text)[1];
    assert.equal(await run("cat index.html | wc -c"), String(text.length));
    assert.match(await run("echo *"), /^(?=.*\bindex\.html\b)(?!.*\*)/);
    for (const none of ["*.nothing", "/root/zq7mark*", "/etc/zq7mark*"]) assert.equal(await run(`echo ${none}`), "");
    assert.match(await run("cd /; echo *"), /^bin boot dev /);
  }
  const had = (await ask("/.bash_history", { host })).headers.get("last-modified");
  assert.ok(Date.parse(had) > NOW - 60 * DAY, had);
});

test("a call without its parts gets an answer of the tool server, whatever it accepts", async () => {
  const ask = firm();
  for (const params of [undefined, null, 5, {}, { name: { toString: 1, valueOf: 1 } }, { name: ["x"] }]) {
    const got = await ask("/mcp", { accept: "application/json, text/event-stream", json: { jsonrpc: "2.0", id: 1, method: "tools/call", params } });
    assert.equal(got.status, 200, JSON.stringify(params));
    assert.match(got.text, /Unknown tool\./);
    assert.deepEqual([got.headers.get("etag"), got.headers.get("last-modified")], [null, null]);
  }
  const list = await ask("/mcp", { json: { jsonrpc: "2.0", id: 1, method: "tools/list" }, headers: { "if-none-match": "*", "if-modified-since": "Tue, 01 Jan 2030 00:00:00 GMT" } });
  assert.equal(list.status, 200);
  const read = async (uri) => (await ask("/mcp", { accept: "application/json", json: { jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri } } })).json().result.contents[0].uri;
  const uri = "file:/srv/floor/config/.env.staging";
  assert.equal(await read(uri), uri);
  assert.equal(await read("file:///srv/floor/.env"), "file:///srv/floor/.env");
  assert.equal(await read("FILE:/srv/floor/Config/.Env.staging"), "file:/srv/floor", "nothing that was sent comes back");
  const folder = async (path) => (await ask("/mcp", { accept: "application/json", json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_directory", arguments: { path } } } })).json().result;
  assert.match((await folder("/srv/floor/backup/")).content[0].text, /^\/srv\/floor\/backup\/backup\.sql\n(?!.*config)/s);
  assert.match((await folder("/srv/floor/backup/old")).content[0].text, /parts\.txt/);
  for (const path of ["/etc/passwd", "/srv/floor/zq7", "/srv/floor/__proto__"]) assert.equal((await folder(path)).isError, true);
});

test("the server for a job is found by what the list says it is for", () => {
  const lists = [
    [[["n-db-2", "Copy of the database"], ["n-db-1", "Database"], ["n-night-1", "Night jobs"], ["n-bak-1", "Backups"]], { database: "n-db-1", copy: "n-db-2", backup: "n-bak-1" }],
    [[["m-1", "Webmail"], ["w-1", "Website"]], { website: "w-1", database: "m-1" }],
    [[["p-1", "Purchase orders database"], ["b-1", "Office building doors"], ["w-1", "Applications"], ["b-2", "Builds"]], { website: "w-1", builds: "b-2", database: "p-1" }],
  ];
  for (const [servers, wanted] of lists) {
    enter(worldOf("0123456789abcdef".repeat(3), "firm.test", { story: story(servers.map(([name, use]) => ({ name, use }))), hosts: "firm.test", wild: true }));
    for (const [use, name] of Object.entries(wanted)) assert.equal(serverFor(use), name, use);
  }
  enter(null);
});
