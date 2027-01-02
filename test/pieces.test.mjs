// The Activity page comes in pieces, each a request of its own, so that none takes
// more computing than Cloudflare's free plan allows. Together they are the same page.
import test from "node:test";
import assert from "node:assert/strict";
import { report, isPiece, REPORT_JS } from "../src/report.js";
import { grouped } from "../src/shell.js";
import { keptFor } from "../src/kept.js";
import { targetFor } from "../src/classify.js";
import { world, answers, runner } from "../tools/fixtures.mjs";

const now = Math.floor(Date.UTC(2026, 11, 20, 14) / 1000);
const results = answers(world({ now, probes: 420, wide: true }), { recent: 120 });
const options = { dataset: "labyrinth", base: "/", botPage: "/bot", exportBase: "/export", range: "7d", site: "", rules: null, except: "", hiding: false, now };
const counting = (asked) => {
  const run = runner(results);
  return (sql) => (asked.push(sql), run(sql));
};
const cards = (html) => new Map(html.split(/(?=<section )/).filter((s) => s.startsWith("<section ") && /data-card="/.test(s)).map((s) => [s.match(/data-card="([a-z]+)"/)[1], s.slice(0, s.indexOf("</section>") + 10)]));

test("the pieces together are the whole page", async () => {
  const whole = cards(await report(counting([]), options));
  const top = await report(counting([]), { ...options, piece: "first" });
  const waiting = [...top.matchAll(/data-piece="([a-z]+)" data-card="([a-z]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(waiting.map(([, id]) => id), ["after", "tools", "far", "ai", "back", "paths", "visitors", "latest", "busiest"], "in the order they stand in");
  assert.ok(waiting.every(([piece]) => isPiece(piece)));
  const came = new Map();
  for (const piece of new Set(waiting.map(([p]) => p))) for (const [id, html] of cards(await report(counting([]), { ...options, piece }))) came.set(id, html);
  assert.deepEqual([...came.keys()].sort(), [...whole.keys()].sort());
  for (const id of ["after", "tools", "far", "ai", "back", "paths", "visitors", "latest"]) assert.equal(came.get(id), whole.get(id), id);
  assert.ok(came.get("busiest").includes("<table"));
});

test("a piece asks only its own questions, and about nobody else's addresses", async () => {
  const asks = {};
  for (const piece of ["first", "who", "latest", "busiest"]) await report(counting((asks[piece] = [])), { ...options, piece });
  for (const [piece, list] of Object.entries(asks)) assert.ok(list.length <= 10, `${piece} asks ${list.length}`);
  for (const piece of ["latest", "busiest"]) assert.ok(asks[piece].some((sql) => / AND index1 IN \('[0-9a-f:.]+'/.test(sql)), piece);
  assert.ok(!asks.first.some((sql) => /index1 AS ip, blob3/.test(sql)), "the top needs no list of clients");
});

test("an address that is none never reaches a question", async () => {
  const bad = { ...results, recent: { rows: [{ ...results.recent.rows[0], ip: "1') OR ('1'='1" }] } };
  const asked = [];
  const run = runner(bad);
  await report((sql) => (asked.push(sql), run(sql)), { ...options, piece: "latest" });
  assert.ok(!asked.some((sql) => sql.includes("OR (")));
});

test("the page's script fetches the pieces and nothing ahead of time", () => {
  assert.ok(REPORT_JS.includes('searchParams.set("piece"'));
  assert.ok(!/ahead\(\)/.test(REPORT_JS));
});

test("numbers are written as before", () => {
  const was = new Intl.NumberFormat("en-US");
  for (const n of [0, 7, 999, 1000, 12345, 1234567, 1234.5678, 0.5, -4321, "2870"]) assert.equal(grouped(n), was.format(Number(n)), String(n));
});

test("what was sorted once is remembered, within bounds", () => {
  let worked = 0;
  const f = keptFor((s) => (worked++, s.length), { most: 3, length: 5 });
  f("a"); f("a"); f("b");
  assert.equal(worked, 2);
  f("toolong"); f("toolong");
  assert.equal(worked, 4, "a long one is not kept");
  for (const s of ["c", "d", "e", "f"]) f(s);
  assert.equal(f("a"), 1);
  assert.equal(targetFor("/.env", "env"), targetFor("/.env", "env"));
  assert.equal(targetFor(undefined), "Other");
  assert.notEqual(targetFor("/x", "login"), targetFor("/x"), "the trap counts too");
});

test("a table says which columns may go first when it is too wide", async () => {
  const { table, cell } = await import("../src/report.js");
  const html = table("t", "t", [{ name: "IP" }, { name: "Network", spare: 1 }, { name: "City", spare: 2 }], [[cell("a"), cell("b"), cell("c")]]);
  assert.deepEqual([...html.matchAll(/data-spare="(\d)"/g)].map((m) => m[1]), ["1", "2"]);
});
