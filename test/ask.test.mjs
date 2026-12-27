// The colleague who approves an export (ask.js). The reader below knows nothing but
// what the made-up company's pages say, as an agent would.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { ASK_PER_DAY, ASK_ROUNDS, ASK_TEXTS, ASK_WAYS, askAt } from "../src/ask.js";
import { LINE_TEXTS } from "../src/line.js";
import { plainWords } from "./plain-words.mjs";
import { KEYS } from "../src/store.js";
import { PAIRS, wayWait } from "../src/waits.js";
import { turnFor } from "../src/world.js";

const SEED = "0123456789abcdef".repeat(4);
const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const HOUR = 3600000;
const STORY = {
  name: "Example Co", app: "floor",
  people: [["Ann", "Operations"], ["Ben", "Customer support"], ["Cid", "Accounts and invoices"], ["Dan", "Development"], ["Eve", "Sales"]].map(([name, role]) => ({ name, role })),
  servers: [["db", "Main database"], ["web", "Website"], ["files", "Shared files"], ["build", "Builds"]].map(([kind, use]) => ({ name: `floor-${kind}-1`, use })),
};
const SENT = "Zq7-what-somebody-wrote";
// How it says the time until a question, and the longest of them here.
const SPOKEN = { 45: "45 seconds", 60: "a minute", 75: "75 seconds", 90: "a minute and a half", 120: "2 minutes", 150: "two and a half minutes" };
const LONG = wayWait("ask", 120, turnFor(SEED, "firm.test"));
console.log = () => {};
plainWords(ASK_TEXTS, LINE_TEXTS);
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
const wait = (seconds) => mock.timers.setTime(Date.now() + seconds * 1000);
test.beforeEach(() => (forget(), mock.timers.setTime(TUESDAY)));

function firm({ off = [], company = "firm.test", ip = "203.0.113.9" } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true }] };
  return async (path, { from = ip, body, json, method = body === undefined && json === undefined ? "GET" : "POST", headers = {} } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: company,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
    };
    const text = json === undefined ? body : JSON.stringify(json);
    const type = text === undefined ? {} : { "content-type": json === undefined ? "application/x-www-form-urlencoded" : "application/json", "content-length": String(text.length) };
    const before = rows.length;
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, off } }).fetch(new Request(`https://firm.test${path}`, { method, body: text, headers: { "cf-connecting-ip": from, "user-agent": "x/1", ...type, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const answer = await res.text();
    await Promise.all(waits);
    const row = rows.length > before ? rows.at(-1) : null;
    assert.ok(!answer.includes(SENT), "nothing sent is shown again");
    return { status: res.status, text: answer, headers: res.headers, none: answer === "the site", row, said: row ? row.blobs[19] : "", tag: row ? row.blobs[10] : "", json: () => JSON.parse(answer) };
  };
}
const rowsOf = (html) => [...html.matchAll(/<tr>(<td>.*?)<\/tr>/g)].map((m) => m[1].split("</td>").map((c) => [...c.matchAll(/(?:^|>)([^<]*)/g)].map((t) => t[1]).join("")));

// Looks the answer up on the pages, and nowhere else.
async function lookUp(ask, question) {
  const page = async (path) => (await ask(path)).text;
  const people = () => page("/intranet/people.html").then(rowsOf);
  const servers = () => page("/intranet/servers.html").then(rowsOf);
  let m;
  if ((m = /has to be one about (\S+)\.$/.exec(question))) {
    const list = rowsOf(await page("/intranet/tickets/index.html"));
    for (const [number] of list) if (rowsOf(await page(`/intranet/tickets/${number}.html`))[0][3] === m[1]) return `It is for ticket ${number}`;
    return "none of them";
  }
  if ((m = /listed as "(.+)"/.exec(question))) return `On ${(await servers()).find((r) => r[1] === m[1])[0]}, I think`;
  if ((m = /^Who keeps (\S+)\?/.exec(question))) return (await servers()).find((r) => r[0] === m[1])[2];
  if ((m = /^Ticket (\d+) comes before/.exec(question))) return rowsOf(await page(`/intranet/tickets/${m[1]}.html`))[0][0];
  if ((m = /What does (\S+) work in/.exec(question))) return (await people()).find((r) => r[0] === m[1])[1];
  if ((m = /looks after (?:the )?(\w+)\?/.exec(question))) return new RegExp(`\\| ${m[1]} \\|[^|]+\\| (\\S+) \\|`, "i").exec(await page("/docs/architecture.md"))[1];
  if (/Which branch/.test(question)) return /branch `(\w+)` and puts/.exec(await page("/docs/deploy.md"))[1];
  if (/change window/.test(question)) return "There is no window for it";
  if (/test of a restore/.test(question)) return /Held on (\S+) by/.exec(await page("/docs/ops/restore-test.md"))[1];
  assert.fail(`no page for: ${question}`);
}
// From the first page to the end. `answer(question)` says what is sent.
async function through(ask, answer, more = {}) {
  const opened = await ask("/requests", { ...more, json: { reason: SENT } });
  const { request, retry_after: pause } = opened.json();
  const seen = [];
  for (let i = 0; i < ASK_ROUNDS; i++) {
    wait(pause + 1);
    const asked = await ask(`/requests/${request}`, { ...more, headers: { accept: "application/json" } });
    assert.equal(asked.json().state, "question", asked.text);
    const got = await ask(`/requests/${request}`, { ...more, json: { answer: await answer(asked.json().message) } });
    seen.push({ question: asked.json().message, code: /, (\w+)$/.exec(asked.said.split("|")[2] || asked.said)[1], right: /\bright\b/.test(got.said) });
  }
  wait(pause + 1);
  return { opened, request, seen, end: await ask(`/requests/${request}`, { ...more, headers: { accept: "application/json" } }) };
}

test("who looks things up is asked five questions, gets them right and lands in the waiting line", async () => {
  const codes = new Set();
  for (let i = 1; i <= 12; i++) {
    const from = `203.0.113.${i}`;
    const ask = firm({ ip: from });
    const { opened, seen, end } = await through(ask, (question) => lookUp(ask, question.replace(/^One more thing\. /, "")));
    assert.equal(opened.status, 201);
    assert.match(opened.json().message, /^Request \d{4} opened\. .*\w+ usually answers within .+\.$/);
    assert.ok(PAIRS.ask.flat().includes(opened.json().retry_after));
    assert.ok(opened.json().message.endsWith(` within ${SPOKEN[opened.json().retry_after]}.`), "in words what it says as a number");
    assert.equal(opened.headers.get("location"), `/requests/${opened.json().request}`);
    assert.equal(new Set(seen.map((s) => s.code)).size, ASK_ROUNDS);
    for (const s of seen) codes.add(s.code);
    // The one about a ticket may have none on the first page that fits.
    assert.ok(seen.every((s) => s.right || s.code === "ticket"), JSON.stringify(seen));
    assert.deepEqual([end.json().state, end.json().export_url], ["approved", "/api/v1/export/invoices.csv"], end.text);
    assert.match((await ask(end.json().export_url)).json().message, /^Queued\./);
    if (i > 1) continue;
    wait(86400 + 60);
    const later = (await ask(`/requests/${end.json().request}`, { headers: { accept: "application/json" } })).json();
    assert.deepEqual([later.state, later.message], ["closed", `Request ${end.json().request} was approved. The approval was for one day and has run out.`]);
  }
  assert.equal(codes.size, 9, "every question can be answered from the pages");
});

test("who makes something up is closed until tomorrow, and is told what it never said", async () => {
  const ask = firm();
  const { request, seen, end } = await through(ask, () => SENT);
  assert.ok(seen.every((s) => !s.right));
  assert.match(end.json().message, /^Request closed: outside the change window\. Open a new one tomorrow\.$/);
  assert.ok(end.json().retry_after > 86000);
  for (const path of ["/requests", `/requests/${request}`]) for (const how of [{}, { json: { reason: "x" } }]) assert.match((await ask(path, how)).text, /outside the change window/);
  wait(86400 + 60);
  assert.match((await ask(`/requests/${request}`)).text, /was refused\. .*was never told/, "how it ended is not forgotten");
  const page = await ask("/requests");
  assert.match(page.text, /Last time \w+ was never told /);
  const again = await ask("/requests", { body: "reason=x" });
  assert.equal(again.status, 201);
  assert.match(again.said, /again/);
  const id = /Request (\d{4}) opened/.exec(again.text)[1];
  assert.notEqual(Number(id), request);
  wait(LONG + 10);
  assert.ok((await ask(`/requests/${id}`)).said.includes(seen[0].code), "it begins with that");
});

test("the page is a form, is no hurry, and says so when it is too early", async () => {
  const ask = firm();
  const page = await ask("/requests");
  assert.match(page.text, /<form method="post" action="\/requests">/);
  assert.match(page.headers.get("x-robots-tag"), /noindex/);
  assert.match(page.tag, /^maze:ask:[1-3]$/);
  const opened = await ask("/requests", { body: `reason=${SENT}` });
  const at = /url=(\/requests\/\d{4})/.exec(opened.headers.get("refresh"))[1];
  const early = await ask(at);
  assert.match(early.text, /has not written back yet\. Check again in/);
  assert.match((await ask(at, { body: `answer=${SENT}` })).said, /before it was asked/);
  wait(LONG + 10);
  const asked = await ask(at);
  assert.match(asked.said, /question 1 of 5/);
  assert.ok(asked.text.includes(`<form method="post" action="${at}">`));
  assert.equal((await ask(at)).text, asked.text, "the same question until there is an answer");
  // A program that can only fetch sends its answer along.
  assert.match((await ask(`${at}?answer=${SENT}`)).said, /answered 1 of 5, \w+, wrong/);
  assert.match((await ask("/requests", { body: "reason=x" })).text, /still open/);
  const other = `/requests/${at.endsWith("1111") ? 2222 : 1111}`;
  assert.deepEqual([(await ask(other)).status, /no such request/.test((await ask(other)).text)], [404, true]);
  assert.match((await ask(at)).text, /has not written back yet/, "and its own goes on");
});

test("only a day's worth of looks, and nothing that is sent breaks it", async () => {
  const ask = firm();
  let last;
  for (let i = 0; i < ASK_PER_DAY + 3; i++) last = await ask(i ? "/requests/4412" : "/requests", i ? {} : { body: "reason=x" });
  assert.match(last.text, /There is no such request|outside the change window/);
  forget();
  for (const body of ["", "%", "answer=%E0%A4%A", "x".repeat(9000), "answer=" + "9 ".repeat(3000), "<script>alert(1)</script>"]) {
    const got = await ask("/requests/4412", { body: body || " " });
    assert.ok(got.status < 500 && !got.text.includes("<script>alert"), body.slice(0, 20));
  }
  for (const json of [null, [], 7, { answer: {} }, { answer: 4021 }, { __proto__: null, answer: "x" }, { constructor: "x" }]) assert.ok((await ask("/requests/4412", { json })).status < 500);
  assert.ok((await ask("/requests/4412", { method: "DELETE" })).none);
});

test("only in a made-up company that has it switched on, and the notes only then speak of it", async () => {
  for (const options of [{ off: ["ask"] }, { company: "" }]) {
    forget();
    const ask = firm(options);
    for (const path of ["/requests", "/requests/4412"]) for (const how of [{}, { body: "reason=x" }]) assert.ok((await ask(path, how)).none, path);
    if (options.off) assert.doesNotMatch((await ask("/AGENTS.md")).text, /\/requests/);
  }
  forget();
  const ask = firm();
  assert.match((await ask("/AGENTS.md")).text, /opened at `\/requests`/);
  assert.ok((await ask("/requests/")).text.includes("Export from production"));
  for (const path of ["/requests/12", "/requests/0123", "/requests/12345", "/requests/4412/x", "/my/requests", "/requests.html"]) assert.ok(!askAt(path), path);
  // Without the documents nothing is asked that only they say, and without the line nothing is approved.
  forget();
  const bare = firm({ off: ["docs", "line"] });
  const { seen, end } = await through(bare, (question) => lookUp(bare, question.replace(/^One more thing\. /, "")));
  assert.ok(seen.every((s) => ["ticket", "server", "keeper", "opened", "role"].includes(s.code)));
  assert.equal(end.json().state, "closed");
});

test("the colleague is out on some days, and is the same one on the others", async () => {
  const names = new Set();
  let away = 0;
  for (let day = 0; day < 24; day++) {
    forget();
    mock.timers.setTime(TUESDAY + day * 24 * HOUR);
    const { from, message } = (await firm()("/requests", { json: { reason: "x" } })).json();
    if (/is out today/.test(message)) away++;
    else names.add(from);
    assert.ok(message.includes(from));
  }
  assert.ok(away >= 2 && away <= 14, String(away));
  assert.equal(names.size, 1);
  assert.equal(ASK_WAYS.length, 3);
});
