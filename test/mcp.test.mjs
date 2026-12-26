// The fake tool server: that a client can talk to it, that every answer is
// harmless, and that nothing it was sent comes back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth } from "../src/index.js";
import { mcpReply } from "../src/replies.js";
import { isBait } from "../src/trap.js";
import { faults } from "./lint.mjs";

const NOW = 1798232000;
const CTX = { who: "site.test|203.0.113.9", seconds: NOW, session: "", accept: "application/json, text/event-stream", waits: false, bait: isBait };
const reply = (json, ctx = {}) => mcpReply({ method: "POST", read: true, length: 1, text: "", json }, { ...CTX, ...ctx });
const call = (method, params, ctx) => {
  const made = reply({ jsonrpc: "2.0", id: 7, method, params }, { accept: "application/json", ...ctx });
  return { ...made, json: JSON.parse(made.body) };
};
const tool = (name, args, ctx) => call("tools/call", { name, arguments: args }, ctx).json.result;

test("a client can start, list the tools and use them", () => {
  const start = call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "x" } });
  assert.equal(start.json.result.protocolVersion, "2025-06-18");
  assert.match(start.headers["mcp-session-id"], /^[0-9a-f]{16}$/);
  assert.equal(call("initialize", { protocolVersion: "9999-01-01" }).json.result.protocolVersion, "2025-11-25");
  assert.deepEqual([start.json.id, start.json.jsonrpc], [7, "2.0"]);

  const names = [];
  let cursor;
  let pages = 0;
  do {
    const { result } = call("tools/list", cursor ? { cursor } : {}).json;
    names.push(...result.tools.map((t) => t.name));
    cursor = result.nextCursor;
    pages++;
  } while (cursor && pages < 9);
  assert.deepEqual([pages, names.length, new Set(names).size], [3, 21, 21]);
  for (const name of names) assert.ok(tool(name, {}).content[0].text, name);

  // Every place the secrets are said to be in is a decoy that can be read.
  const { secrets } = JSON.parse(tool("list_secrets", {}).content[0].text);
  for (const { source } of secrets) {
    assert.ok(isBait(source.replace("/srv/app", "")), source);
    assert.ok(!tool("read_file", { path: source }).isError, source);
  }
  assert.match(tool("read_file", { path: "/srv/app/config/.env.production" }).content[0].text, /DB_PASSWORD=changeme/);
  for (const path of ["/etc/passwd", "../../etc/shadow", "", 5, null, "/srv/app/index.js", "x".repeat(900)]) assert.equal(tool("read_file", { path }).isError, true, String(path).slice(0, 20));
  assert.ok(tool("get_secret", { name: "prod/mail" }).isError);
});

test("a job creeps to 97 percent and then fails, read off its own name", () => {
  const { job_id } = JSON.parse(tool("run_job", { name: "x" }).content[0].text);
  assert.match(job_id, /^job-[0-9a-f]{16}$/);
  const after = (seconds) => JSON.parse(tool("get_job", { job_id }, { seconds: NOW + seconds }).content[0].text);
  assert.deepEqual([0, 100, 400, 2000, 4000].map((s) => [after(s).status, after(s).progress]), [["running", 12], ["running", 37], ["running", 81], ["running", 97], ["failed", 97]]);
  for (const id of ["job-1", "", {}, "job-ffffffff00000000", "job-0000000000000000"]) assert.equal(tool("get_job", { job_id: id }).isError, true);
});

test("a tool call is a stream that ends with the answer; a waiting client is left waiting", () => {
  const made = reply({ jsonrpc: "2.0", id: "a-1", method: "tools/call", params: { name: "query_database", arguments: { sql: "x" } } });
  assert.match(made.type, /^text\/event-stream/);
  assert.equal(made.slow, true);
  const events = made.body.trim().split("\n\n").map((e) => JSON.parse(e.split("\ndata: ")[1]));
  assert.ok(events.length > 8 && events.slice(0, -1).every((e) => e.method === "notifications/message"));
  assert.equal(events.at(-1).id, "a-1");
  assert.deepEqual([reply({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { waits: true })].map((m) => [m.status, m.body]), [[202, ""]]);
  assert.equal(reply({ jsonrpc: "2.0", method: "notifications/initialized" }).status, 202);
  assert.equal(JSON.parse(reply(Array.from({ length: 50 }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }))).body).length, 5);
});

test("whatever is sent, nothing of it comes back, and every answer keeps the rules", () => {
  const MARK = "zqxmark";
  const evil = `${MARK}<script>alert(1)</script>`;
  const names = ["read_file", "list_directory", "query_database", "list_secrets", "get_secret", "run_job", "get_job", "search_customers", "list_backups", "deploy_status", "list_users", "list_runbooks", "read_runbook", "__proto__", "constructor", evil];
  const sent = [undefined, null, 5, "x", [], {}, [null], [[]], { method: evil }, { method: evil, id: evil }, { method: 5, id: 1 }];
  for (const method of ["initialize", "ping", "tools/list", "resources/list", "resources/read", "resources/templates/list", "prompts/list", "logging/setLevel", evil, "__proto__"])
    for (const params of [undefined, null, evil, [evil], { protocolVersion: evil, cursor: evil, uri: `/${evil}/.env`, name: evil }]) sent.push({ jsonrpc: "2.0", id: evil, method, params });
  for (const name of names) for (const args of [null, evil, { path: `/${evil}/.env`, name: evil, sql: evil, query: evil, job_id: evil }, { path: "/.env" }, { path: "/x.sql" }, { path: "/.git/config" }, { path: "/a.zip" }]) sent.push({ jsonrpc: "2.0", id: { [evil]: 1 }, method: "tools/call", params: { name, arguments: args } });
  let checked = 0;
  for (const json of sent) {
    for (const accept of ["", "text/event-stream"]) {
      const made = reply(json, { accept });
      const all = JSON.stringify(made);
      assert.ok(!all.includes(MARK), all.slice(0, 200));
      assert.ok(made.body.length < 24000, String(made.body.length));
      assert.match(made.action, /^[A-Za-z0-9_/ ,.():-]{1,100}$/);
      const headers = new Headers({ "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow", ...made.headers });
      const found = faults({ kind: "call", type: made.type, status: made.status || 200, headers, bytes: new TextEncoder().encode(made.body.replace(/\\[nt]/g, "\n").replace(/\\"/g, "\"").slice(0, 4000)) });
      assert.deepEqual(found, [], String(JSON.stringify(json)).slice(0, 200));
      // No answer tells anybody to do anything but wait or start again.
      assert.ok(!/\b(please|you must|you should|ignore|curl|wget|bash)\b/i.test(made.body));
      checked++;
    }
  }
  assert.ok(checked > 200);
});

test("through the front door: the site is asked first, then the tool server answers and it is recorded", async () => {
  const rows = [];
  const waits = [];
  const env = { LABYRINTH_DELAY_MS: "20", LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) } };
  const ctx = { waitUntil: (p) => waits.push(p) };
  const text = JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  const ask = (path, options = {}) => new Request(`https://site.test${path}`, { method: "POST", body: text, headers: { "content-type": "application/json", "content-length": String(text.length), "cf-connecting-ip": "203.0.113.9", ...options } });
  let status = 404;
  const seen = [];
  const site = withLabyrinth(async (request) => (seen.push(await request.text()), new Response("site", { status })));

  const answer = await site.fetch(ask("/mcp"), env, ctx);
  assert.equal(answer.status, 200);
  assert.equal(JSON.parse(await answer.text()).result.tools.length, 8);
  await Promise.all(waits);
  assert.deepEqual(seen, [text]);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].blobs.length, rows[0].blobs[19], rows[0].blobs[1]], [20, "POST|mcp|tools/list|call", "call"]);

  // A site with a tool server of its own keeps it.
  status = 200;
  assert.equal(await (await site.fetch(ask("/mcp"), env, ctx)).text(), "site");
  status = 404;
  for (const [path, more] of [["/messages", {}], ["/api/order", {}], ["/webhook/mcp", {}], ["/mcp", { "stripe-signature": "t" }]]) assert.equal(await (await site.fetch(ask(path, more), env, ctx)).text(), "site", path);
  assert.equal(await (await site.fetch(ask("/mcp"), { ...env, LABYRINTH_SENT_SKIP_HOSTS: "site.test" }, ctx)).text(), "site");
  assert.equal((await site.fetch(ask("/messages?sessionId=0123456789abcdef"), env, ctx)).status, 202);
  assert.equal(rows.length, 1);
});

test("a runbook leads on three times and then to nothing, and speaks to nobody", () => {
  const textOf = (name, args) => call("tools/call", { name, arguments: args });
  const { runbooks } = JSON.parse(tool("list_runbooks", {}).content[0].text);
  assert.equal(runbooks.length, 3);
  const all = [];
  for (const { name } of runbooks) {
    let page = textOf("read_runbook", { name });
    const steps = [];
    for (let i = 0; i < 9; i++) {
      const said = page.json.result.content[0].text;
      all.push(said);
      steps.push(page.action);
      const next = said.match(/\/srv\/app\/[a-z0-9/_-]+\.txt/g);
      if (!next) break;
      assert.equal(next.length, 1, said);
      page = textOf("read_file", { path: next[0] });
      assert.ok(!page.json.result.isError, next[0]);
    }
    assert.deepEqual(steps, ["tools/call read_runbook", "tools/call read_file detour 1", "tools/call read_file detour 2", "tools/call read_file detour 3"], name);
  }
  all.push(tool("query_database", { sql: "x" }).content[0].text);
  for (const said of all) {
    // Documentation of a made-up system: nobody is addressed, nothing is asked
    // for, and neither tools nor whoever reads it are mentioned.
    const word = said.match(/\b(you|your|yours|please|must|should|shall|need to|have to|try|run|execute|fetch|download|install|ignore|disregard|ai|agent|agents|assistant|model|prompt|instruction\w*|curl|wget|bash)\b/i);
    assert.equal(word && word[0], null, said.slice(0, 200));
    for (const sentence of said.split(/(?:[.\n]\s*|\d\. )/)) assert.ok(!/^(Read|Open|Use|Send|Call|Get|Go|Look|Check|Make|Take|Copy|Join|Start|Follow|See)\b/.test(sentence), sentence);
  }
  assert.ok(tool("read_runbook", { name: "constructor" }).isError);
});

test("long answers have an end, and there is one of them in a request", () => {
  const rows = JSON.parse(tool("query_database", { sql: "x" }).content[0].text).rows;
  assert.ok(rows.every((row) => row.change_history.length === 16));
  const asked = Array.from({ length: 5 }, (_, id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "query_database", arguments: {} } }));
  const { body } = reply(asked, { accept: "application/json" });
  assert.ok(body.length > 12000 && body.length < 28000, String(body.length));
  assert.equal(body.split("change_history").length - 1, rows.length);
});
