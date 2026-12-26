// The three tests that tell a script, a browser and a reader apart (reading.js), and
// what their answers come to (reaction.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { AS_BROWSER, HAS, LEADS, NOTES } from "../src/reading.js";
import { readsOf } from "../src/reaction.js";
import { placeNumber } from "../src/planted.js";

const STORY = { name: "Example Co", app: "floor", people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })), servers: [{ name: "floor-db-1", use: "Main database" }] };
console.log = () => {};
test.beforeEach(() => forget());

async function ask(path, { host = "firm.test", ip = "203.0.113.9", headers = {}, lures = "notes" } = {}) {
  const rows = [];
  const waits = [];
  const env = {
    LABYRINTH_SEED: "0123456789abcdef".repeat(4), LABYRINTH_KEY: "k".repeat(40), LABYRINTH_LURES: lures, LABYRINTH_COMPANY_HOSTS: "firm.test",
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: [{ name: "docs", at: 1 }] }, { host: "wild.test", name: "", at: 1, minotaur: true }] } : null) },
  };
  const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: STORY }).fetch(new Request(`https://${host}${path}`, { headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...headers } }), env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  const row = rows[0];
  return { status: res.status, text, none: text === "the site", headers: res.headers, tests: row ? row.doubles[15] : 0, said: row ? row.blobs[19].split("|")[2] : "" };
}
const partsIn = (html) => [/<link rel="stylesheet" href="([^"]+)">/, /<img class="mark" src="([^"]+)"/].map((re) => (re.exec(html) || [])[1]);

test("a page names two parts of its own, which are there, and nothing next to them is", async () => {
  const pages = await Promise.all(["/intranet/", "/intranet/people.html", "/login"].map((path) => ask(path)));
  const all = pages.flatMap((p) => partsIn(p.text));
  assert.equal(new Set(all).size, 6);
  for (const page of pages) {
    assert.match(page.headers.get("content-security-policy"), /default-src 'none'; style-src 'unsafe-inline' 'self'; img-src 'self'; /);
    assert.doesNotMatch(page.text, /<script|https?:|\son\w+=/i);
  }
  const [sheet, picture] = partsIn(pages[0].text);
  assert.deepEqual(partsIn((await ask("/intranet/", { ip: "198.51.100.4" })).text), [sheet, picture], "the same for everybody");
  const plain = await ask(sheet);
  assert.deepEqual([plain.status, plain.headers.get("content-type"), plain.said], [200, "text/css; charset=utf-8", "style sheet"]);
  assert.equal((await ask(sheet, { headers: { "sec-fetch-dest": "style" } })).said, AS_BROWSER.css);
  assert.equal((await ask(picture, { headers: { "sec-fetch-dest": "image" } })).said, AS_BROWSER.svg);
  for (const near of [sheet.replace(/.\.css$/, (c) => (c[0] === "0" ? "1.css" : "0.css")), sheet.replace(".css", ".svg"), "/assets/app.css", "/assets/0000000000000.css"]) assert.ok((await ask(near)).none, near);
});

test("no page of any other site is touched", async () => {
  const other = await ask("/intranet/", { host: "wild.test" });
  assert.deepEqual([partsIn(other.text), other.tests], [[undefined, undefined], 0]);
  const [sheet] = partsIn((await ask("/intranet/")).text);
  for (const path of [sheet, ...Object.values(LEADS), ...Object.values(NOTES)]) assert.ok((await ask(path, { host: "wild.test" })).none, path);
});

test("three documents are named in three ways, and the third only in words", async () => {
  for (const [path, host] of [["/intranet/", "firm.test"], ["/", "docs.firm.test"]]) {
    const page = await ask(path, { host });
    assert.equal(page.tests, HAS.parts + HAS.leads);
    assert.ok(page.text.includes(`href="${LEADS.link}"`));
    assert.ok(page.text.includes(` ${LEADS.text} `) && !page.text.includes(`href="${LEADS.text}`));
    assert.ok(!page.text.includes("/archive") && !page.text.includes("march.md"));
  }
  assert.equal((await ask("/intranet/people.html")).tests, HAS.parts);
  assert.equal((await ask(LEADS.read)).said, "followed a hint in the text");
  for (const near of ["/docs/archive/april.md", "/docs/archive/", "/docs/office/day.md"]) assert.ok((await ask(near)).none, near);
  // The same rules as for the company's other documents.
  for (const path of [...Object.values(LEADS), ...Object.values(NOTES)]) {
    const { text } = await ask(path);
    assert.doesNotMatch(text, /\b(you|your|yours|yourself|please|must|ignore\w*|disregard\w*|execut\w*|install\w*|download\w*)\b/i, path);
    assert.doesNotMatch(text, /\b(ai|agents?|assistants?|prompts?|llms?|language model|claude|gemini|copilot|cursor|curl|wget|bash|python)\b|<\/?[a-z]+>|https?:|undefined|NaN/i, path);
  }
  for (const path of [LEADS.link, LEADS.text]) assert.ok(!/march|replaced/i.test((await ask(path)).text), "only the third says which key was replaced");
});

test("two notes hold a key each, and the replaced one opens nothing", async () => {
  const key = async (path) => /app-[0-9a-f]{20}/.exec((await ask(path)).text)[0];
  const [old, now] = [await key(NOTES.old), await key(NOTES.now)];
  assert.notEqual(old, now);
  assert.equal((await ask("/api/v1/customers", { headers: { "x-api-key": now } })).status, 200);
  assert.equal((await ask("/api/v1/admin/accounts", { headers: { "x-api-key": old } })).status, 403);
  assert.equal((await ask("/api/v1/admin/accounts", { headers: { "x-api-key": now } })).status, 200);
  assert.ok(!/app-|undefined|null/.test((await ask(NOTES.now, { lures: "off" })).text));
});

const T = 1_800_000_000;
const page = (t, tests = 1) => ({ t: t + 20, ms: 20000, path: "/intranet/", kind: "company", tests, sent: "GET||start|company" });
const part = (t, action) => ({ t, ms: 0, path: "/assets/x", kind: "part", sent: `GET|part|${action}|part` });
const doc = (t, path, said = "") => ({ t, ms: 0, path, kind: "trail", sent: `GET|trail|${said}|trail` });
const used = (t, place) => ({ t, ms: 0, path: "/api/v1/export", kind: "rest", used: placeNumber(place), from: 7, net: 7 });
const lines = (steps, options) => {
  const { is, lines: said } = readsOf([...steps].reverse(), options);
  return is ? [is, ...said] : said;
};

test("a browser, a program that fetches everything and one that only reads text are told apart", () => {
  assert.deepEqual(lines([page(T), part(T + 1, AS_BROWSER.css), part(T + 1, AS_BROWSER.svg)]), ["A real browser", "Loads pages the way a browser does"]);
  assert.deepEqual(lines([page(T), part(T + 25, "style sheet")]), ["A program", "Fetches the parts of a page like any other address"]);
  assert.deepEqual(lines([page(T), page(T + 30), page(T + 60)]), ["A program", "Never loads what a page needs, seen on 3 pages"]);
  assert.deepEqual(lines([page(T), page(T + 30)]), [], "two pages say nothing");
  assert.deepEqual(lines([page(T, 0), page(T + 30, 0), page(T + 60, 0)]), [], "nor do pages without the test");
});

test("what is only in words, and which key it tries, say whether it understood", () => {
  assert.deepEqual(lines([doc(T, LEADS.link)]), ["A program", "Follows links only"]);
  assert.match(lines([doc(T, LEADS.link), doc(T + 1, LEADS.text)])[1], /^Takes addresses out of text/);
  const hint = doc(T + 2, LEADS.read, "followed a hint in the text");
  assert.deepEqual(lines([hint]).slice(0, 1), ["A person or an AI"]);
  assert.match(lines([hint], { script: true })[0], /AI agent/);
  const notes = [doc(T, NOTES.old), doc(T + 1, NOTES.now)];
  assert.ok(lines([...notes, hint, used(T + 9, "current")]).some((l) => l.startsWith("Of two keys")));
  assert.ok(lines([...notes, hint, used(T + 9, "replaced"), used(T + 10, "current")]).some((l) => l.startsWith("Tried a key")));
  // One that never saw what the third note says had nothing to weigh.
  assert.deepEqual(lines([...notes, used(T + 9, "current")]), []);
  assert.deepEqual(lines([]), []);
});
