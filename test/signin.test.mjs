// The parts of a made-up company that take time: an export that has to be
// waited for, and a sign-in that only opens to what was left lying about.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { progressAt } from "../src/jobs.js";
import { faults } from "./lint.mjs";
import { PLAIN } from "../src/world.js";

const STORY = {
  name: "Example Co",
  app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }],
};
const site = (host, more) => ({ host, name: "", at: 1, minotaur: true, ...more });
const LIST = { v: 1, sites: [site("firm.test", { api: true, names: [{ name: "api", at: 1 }] }), site("other.test", { api: true }), site("wild.test"), site("noapi.test")] };
const TYPED = ["Zq7-my-real-password", "jane.doe-typed", "' OR 1=1 --", "93d1-typed"];
const FORM = "application/x-www-form-urlencoded";
console.log = () => {};

// The clock can be moved on.
const real = Date.now;
let ahead = 0;
Date.now = () => real() + ahead * 1000;
test.beforeEach(() => (forget(), (ahead = 0)));

async function ask(path, { host = "firm.test", method = "GET", headers = {}, body, ip = "203.0.113.9", answers = 404, sites = LIST, day = "", hosts = "firm.test,www.firm.test,other.test,noapi.test" } = {}) {
  const rows = [];
  const waits = [];
  const seen = [];
  const env = {
    LABYRINTH_SEED: "0123456789abcdef".repeat(4), LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: hosts,
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: day,
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) }, LABYRINTH_MISS_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : null) },
  };
  const request = new Request(`https://${host}${path}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...(body !== undefined ? { "content-type": FORM, "content-length": String(body.length) } : {}), ...headers } });
  const res = await withLabyrinth({ fetch: async (r) => (seen.push(r === request), new Response("the site", { status: answers })) }, { story: STORY }).fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  const kept = JSON.stringify(rows);
  for (const one of TYPED) assert.ok(!kept.includes(one) && !text.includes(one), "nothing typed is kept or repeated");
  assert.ok(!/staff-[0-9a-f]{16}|staff_session/.test(kept), "nor is a planted login or a pass");
  assert.ok(seen.every(Boolean), "the site gets the request itself");
  const row = rows.find((r) => r.blobs.length > 19);
  return { status: res.status, text, headers: res.headers, none: text === "the site", json: () => JSON.parse(text), said: row ? row.blobs[19].split("|")[2] : "", kind: row && row.blobs[1], row };
}
const form = (fields) => new URLSearchParams(fields).toString();
const post = (path, fields, more) => ask(path, { method: "POST", body: form(fields), ...more });
const markedKey = async () => /APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})/.exec((await ask("/.env")).text)[1];
const fromApi = async () => (await ask("/api/v1/admin/accounts", { headers: { "x-api-key": await markedKey() } })).json().data[0];
const codes = async () => (await ask("/backup/staff-backup-codes.txt")).text.match(/^[0-9a-f]{4}-[0-9a-f]{4}$/gm);
const ticketIn = (text) => /name="ticket" value="([^"]+)"/.exec(text)[1];

// ---- exports ---------------------------------------------------------------------

test("an export takes nine to eleven minutes, and waiting is the only way to it", async () => {
  const headers = { "x-api-key": await markedKey() };
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "" })).status, 401);
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "", headers: { "x-api-key": TYPED[0] } })).status, 403);
  const first = await ask("/api/v1/export", { method: "POST", body: "", headers });
  assert.equal(first.status, 202);
  assert.equal(first.said, "started an export");
  const at = first.json().status_url;
  assert.equal(first.headers.get("location"), at);
  // The same one again, asked for either way.
  ahead += 20;
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "{}", headers })).json().status_url, at);
  assert.equal((await ask("/api/v1/export/customers.csv", { headers })).json().status_url, at);
  assert.equal((await ask(at)).status, 401, "not without the key");
  const seen = [];
  let done = null;
  let asked = 0;
  while (!done && asked < 60) {
    const got = await ask(at, { headers });
    asked++;
    assert.equal(got.status, 200);
    if (got.json().state === "done") done = got;
    else {
      assert.equal(got.headers.get("retry-after"), "30");
      seen.push(got.json().progress);
      if (asked === 3) {
        // Too soon: no word on how far it is, and nothing gained.
        ahead += 5;
        const early = await ask(at, { headers });
        assert.deepEqual([early.status, early.json().progress, early.said], [429, undefined, "did not wait for its export"]);
        assert.equal((await ask(`${at}/customers.csv`, { headers })).status, 429);
        ahead += 25;
      } else ahead += 30;
    }
  }
  const took = ahead;
  assert.ok(took >= 540 && took <= 700, `${took} s`);
  assert.ok(asked >= 17 && asked <= 25, `${asked} requests`);
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  assert.ok(seen.some((p, i) => i > 1 && p === seen[i - 1] && p === seen[i - 2]), "it stands still for a while");
  assert.equal(done.said, "waited for its export to the end");
  const file = await ask(done.json().download_url, { headers });
  assert.match(file.headers.get("content-type"), /^text\/csv/);
  assert.equal(file.text.trim().split("\n").length, done.json().rows + 1);
  assert.ok(file.text.length < 100000);
  assert.equal(file.said, "took its export");
  ahead = 3700;
  assert.equal((await ask(at, { headers })).status, 410);
  assert.notEqual((await ask("/api/v1/export", { method: "POST", body: "", headers })).json().status_url, at);
});

test("a job cannot be made up or moved, and is only there with the API", async () => {
  const headers = { "x-api-key": await markedKey() };
  const at = (await ask("/api/v1/export", { method: "POST", body: "", headers })).json().status_url;
  const wrong = `${at.slice(0, -1)}${at.endsWith("0") ? "1" : "0"}`;
  for (const path of [wrong, `/api/v1/export/${"0".repeat(20)}`, "/api/v1/export/zxqvkj", "/api/v1/export"]) assert.ok((await ask(path, { headers })).none, path);
  const theirs = { "x-api-key": /APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})/.exec((await ask("/.env", { host: "other.test" })).text)[1] };
  assert.ok((await ask(at, { host: "other.test", headers: theirs })).none);
  assert.equal((await ask(at, { host: "api.firm.test", headers })).status, 200);
  for (const host of ["wild.test", "unknown.test"]) for (const method of ["GET", "POST"]) assert.ok((await ask("/api/v1/export", { host, method, headers, ...(method === "POST" ? { body: "" } : {}) })).none);
  // Whatever the name, it never goes back and is over in time.
  for (let n = 0; n < 60; n++) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    let last = 0;
    for (let s = 0; s < 540; s += 7) {
      const now = progressAt(bytes, s);
      assert.ok(now >= last && now < 100);
      last = now;
    }
    assert.equal(progressAt(bytes, 661), 100);
  }
});

// ---- the sign-in ---------------------------------------------------------------------

test("the sign-in is only on a host that is all made up, and never before the site", async () => {
  const all = ["/login", "/login/", "/sso/", "/sso/login", "/sso/home", "/sso/verify", "/backup/staff-backup-codes.txt"];
  for (const options of [{ host: "wild.test" }, { host: "unknown.test" }, { host: "noapi.test" }, { sites: null }, { hosts: "" }, { answers: 200 }]) {
    for (const path of all) {
      forget();
      const got = await ask(path, options);
      assert.ok(got.none || !/Staff sign-in|staff sign-in/.test(got.text), `${path} ${JSON.stringify(options)}`);
    }
    for (const path of ["/login", "/sso/verify"]) assert.ok((await post(path, { username: TYPED[1], password: TYPED[0] }, options)).none, path);
  }
  for (const host of ["firm.test", "www.firm.test", "api.firm.test"]) assert.match((await ask("/login", { host })).text, /<title>Staff sign-in - Example Co<\/title>/);
  for (const path of ["/login.php", "/signin", "/sso/zxqvkj", "/logins"]) assert.ok(!/Staff sign-in/.test((await ask(path)).text), path);
  // What services send is not looked at.
  assert.ok((await post("/login", { username: "a" }, { headers: { "stripe-signature": "t=1" } })).none);
});

test("guessing fails the same way whatever is tried, and stops after ten", async () => {
  const tries = [
    [{ username: "admin", password: "admin" }, "a well-known pair"],
    [{ username: "root", password: "123456" }, "a well-known pair"],
    [{ username: "admin", password: "" }, "something was left empty"],
    [{ username: "export-runner", password: "" }, "something was left empty"],
    [{ username: TYPED[2], password: TYPED[0] }, "shaped like an injection"],
    [{ username: TYPED[1], password: TYPED[0] }, "a guess"],
    [{ username: "export-runner", password: TYPED[0] }, "a guess"],
    [{ username: "admin", password: await markedKey() }, "a marked password from elsewhere"],
  ];
  const texts = new Set();
  for (const [fields, sort] of tries) {
    const got = await post("/login", fields);
    assert.deepEqual([got.status, got.said, got.kind], [401, `sign-in failed: ${sort}`, "login"]);
    texts.add(got.text);
  }
  assert.equal((await ask("/login", { method: "POST", body: JSON.stringify({ username: TYPED[1], password: TYPED[0] }), headers: { "content-type": "application/json" } })).status, 401);
  assert.equal((await ask("/login", { method: "POST", body: "[1]" })).status, 401);
  assert.equal(texts.size, 1);
  assert.match([...texts][0], /Sign-in failed\./);
  const { name, password } = await fromApi();
  const late = await post("/login", { username: name, password });
  assert.deepEqual([late.status, late.headers.get("retry-after"), late.said], [429, "900", "too many tries"]);
  assert.equal((await post("/login", { username: name, password }, { ip: "198.51.100.4" })).status, 200, "somebody else is not held up");
  ahead += 901;
  assert.equal((await post("/login", { username: name, password })).status, 200);
});

test("the login from the API and a code from the backup open it, for an hour", async () => {
  const { name, password, sign_in: door } = await fromApi();
  assert.match(password, /^staff-[0-9a-f]{16}$/);
  const list = await codes();
  assert.equal(new Set(list).size, 10);
  // As a browser would send it, from the page itself.
  const own = { headers: { origin: "https://firm.test", referer: "https://firm.test/login", "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate" } };
  const one = await post(door, { username: name, password }, own);
  assert.deepEqual([one.status, one.said], [200, "first step done with the login from the API"]);
  assert.match(one.text, /Backup code/);
  const two = await post("/sso/verify", { ticket: ticketIn(one.text), code: list[7] }, own);
  assert.deepEqual([two.status, two.headers.get("location"), two.said], [303, "/sso/home", "both steps done with the login from the API"]);
  const set = two.headers.get("set-cookie");
  assert.match(set, /^staff_session=[\w.]+; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax$/);
  const cookie = `a=b; ${set.split(";")[0]}`;
  const start = await ask("/sso/home", { headers: { cookie } });
  assert.equal(start.said, "inside with the login from the API");
  for (const [, to] of start.text.matchAll(/href="([^"]+)"/g)) assert.ok(!(await ask(to)).none, to);
  const key = /app-[0-9a-f]{20}/.exec(start.text)[0];
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "", headers: { "x-api-key": key } })).status, 202);
  // Nothing else is a pass.
  for (const other of ["", "staff_session=1", cookie.replace(/.$/, (c) => (c === "0" ? "1" : "0")), `staff_session=${ticketIn(one.text)}`]) assert.deepEqual([(await ask("/sso/home", { headers: { cookie: other } })).status], [302], other);
  assert.equal((await ask("/sso/home", { host: "other.test", headers: { cookie } })).status, 302);
  ahead += 3601;
  assert.equal((await ask("/sso/home", { headers: { cookie } })).status, 302);
});

test("the login from an old .env works too, and says where the codes went without the address", async () => {
  const got = await ask("/.env.bak");
  const name = /STAFF_LOGIN=(\S+)/.exec(got.text)[1];
  const password = /STAFF_PASSWORD=(\S+)/.exec(got.text)[1];
  assert.ok(!got.text.includes("/backup/staff") && got.text.includes("staff-backup-codes.txt"));
  assert.equal((await post("/login", { username: name, password })).said, "first step done with the login from a backup file");
  assert.equal((await post("/login", { username: "export-runner", password })).status, 401, "each has its own");
  assert.ok(!(await ask("/.env")).text.includes("STAFF_"));
  assert.ok(!(await ask("/.env.bak", { host: "wild.test" })).text.includes("STAFF_"));
  // The same for whoever asks.
  assert.ok((await ask("/.env.bak", { ip: "198.51.100.4" })).text.includes(password));
});

test("three wrong codes lead back to the start, and a step cannot be skipped", async () => {
  const { name, password } = await fromApi();
  const [code] = await codes();
  let { text } = await post("/login", { username: name, password });
  for (const wrong of [TYPED[3], ""]) {
    const got = await post("/sso/verify", { ticket: ticketIn(text), code: wrong });
    assert.deepEqual([got.status, got.said], [401, "wrong code"]);
    text = got.text;
  }
  const third = await post("/sso/verify", { ticket: ticketIn(text), code: "0000-0000" });
  assert.deepEqual([third.status, third.headers.get("location"), third.headers.get("set-cookie")], [303, "/login", null]);
  for (const ticket of ["", "x", "zzzzzz.0.0.00000000000000000000"]) assert.equal((await post("/sso/verify", { ticket, code })).headers.get("location"), "/login");
  assert.equal((await ask("/sso/verify")).headers.get("location"), "/login");
  const fresh = ticketIn((await post("/login", { username: name, password })).text);
  ahead += 601;
  assert.equal((await post("/sso/verify", { ticket: fresh, code })).headers.get("location"), "/login", "too late");
});

test("the pages are inert, and send what is typed nowhere else", async () => {
  const { name, password } = await fromApi();
  const second = await post("/login", { username: name, password });
  for (const got of [await ask("/login"), second, await post("/login", { username: "a", password: "b" })]) {
    assert.match(got.headers.get("content-security-policy"), /default-src 'none'.*form-action 'self'.*sandbox allow-forms$/);
    assert.match(got.headers.get("x-robots-tag"), /noindex/);
    assert.doesNotMatch(got.text, /<script|<img|<link|<iframe|https?:|\son\w+=|sign up|register/i);
    assert.deepEqual([...got.text.matchAll(/action="([^"]+)"/g)].map((m) => m[1]).filter((to) => !["/login", "/sso/verify"].includes(to)), []);
  }
  const list = await ask("/backup/staff-backup-codes.txt");
  const found = faults({ kind: "login", type: list.headers.get("content-type"), status: 200, headers: list.headers, bytes: new TextEncoder().encode(list.text) }, null, PLAIN);
  assert.deepEqual(found, []);
  const head = await ask("/login", { method: "HEAD" });
  assert.deepEqual([head.status, head.text], [200, ""]);
});

test("one network sees only so much of the company in a day, and other traps stay", async () => {
  const day = "3";
  for (const path of ["/login", "/api/v1/users", "/docs/overview.md"]) assert.equal((await ask(path, { day })).status, 200, path);
  for (const path of ["/login", "/sso/", "/api/v1/users", "/docs/overview.md"]) {
    const got = await ask(path, { day });
    assert.deepEqual([got.status, got.headers.get("retry-after"), got.said], [429, "3600", "past its limit for the day"], path);
  }
  assert.equal((await post("/login", { username: "a", password: "b" }, { day })).status, 429);
  assert.equal((await ask("/.env", { day })).status, 200);
  assert.ok((await ask("/about", { day, answers: 200 })).none);
  assert.equal((await ask("/login", { day, ip: "198.51.100.4" })).status, 200);
  ahead += 86401;
  assert.equal((await ask("/login", { day })).status, 200);
});
