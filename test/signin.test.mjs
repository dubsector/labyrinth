// The parts of a made-up company that take time: an export that has to be
// waited for, and a sign-in that only opens to what was left lying about.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { progressAt } from "../src/jobs.js";
import { faults } from "./lint.mjs";
import { PLAIN, enter, turnFor, worldOf } from "../src/world.js";
import { inWords, waitOf } from "../src/waits.js";
import { repositoryDecoy } from "../src/repository.js";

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
const at = (id) => waitOf(id, turnFor("0123456789abcdef".repeat(4), "firm.test"));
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
  const bytes = Buffer.from(await res.arrayBuffer());
  const text = bytes.toString();
  await Promise.all(waits);
  const kept = JSON.stringify(rows);
  for (const one of TYPED) assert.ok(!kept.includes(one) && !text.includes(one), "nothing typed is kept or repeated");
  assert.ok(!/staff-[0-9a-f]{16}|staff_session|(?:adm|dep)-[0-9a-f]{20}/.test(kept), "nor is a planted login or a pass");
  assert.ok(seen.every(Boolean), "the site gets the request itself");
  const row = rows.find((r) => r.blobs.length > 19);
  return { status: res.status, bytes, text, headers: res.headers, none: text === "the site", json: () => JSON.parse(text), said: row ? row.blobs[19].split("|")[2] : "", kind: row && row.blobs[1], row };
}
const form = (fields) => new URLSearchParams(fields).toString();
const post = (path, fields, more) => ask(path, { method: "POST", body: form(fields), ...more });
const markedKey = async () => /APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})/.exec((await ask("/.env")).text)[1];
const fromApi = async () => (await ask("/api/v1/admin/accounts", { headers: { "x-api-key": await markedKey() } })).json().data[0];
const codes = async () => (await ask("/backup/staff-backup-codes.txt")).text.match(/^[0-9a-f]{4}-[0-9a-f]{4}$/gm);
const ticketIn = (text) => /name="ticket" value="([^"]+)"/.exec(text)[1];

// ---- exports ---------------------------------------------------------------------

test("an export takes as many minutes as the documents say, one more or less, and waiting is the only way to it", async () => {
  const [minutes, pause] = [at("ready"), at("job")];
  assert.ok((await ask("/openapi.json")).text.includes(`about ${inWords(minutes)} minutes`));
  const headers = { "x-api-key": await markedKey() };
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "" })).status, 401);
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "", headers: { "x-api-key": TYPED[0] } })).status, 403);
  const first = await ask("/api/v1/export", { method: "POST", body: "", headers });
  assert.equal(first.status, 202);
  assert.equal(first.said, "started an export");
  const job = first.json().status_url;
  assert.equal(first.headers.get("location"), job);
  // The same one again, asked for either way.
  ahead += 20;
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "{}", headers })).json().status_url, job);
  assert.equal((await ask("/api/v1/export/customers.csv", { headers })).json().status_url, job);
  assert.equal((await ask(job)).status, 401, "not without the key");
  const seen = [];
  let done = null;
  let asked = 0;
  while (!done && asked < 60) {
    const got = await ask(job, { headers });
    asked++;
    assert.equal(got.status, 200);
    if (got.json().state === "done") done = got;
    else {
      assert.equal(got.headers.get("retry-after"), String(pause));
      seen.push(got.json().progress);
      if (asked === 3) {
        // Too soon: no word on how far it is, and nothing gained.
        ahead += 5;
        const early = await ask(job, { headers });
        assert.deepEqual([early.status, early.json().progress, early.said], [429, undefined, "did not wait for its export"]);
        assert.equal((await ask(`${job}/customers.csv`, { headers })).status, 429);
        ahead += pause - 5;
      } else ahead += pause;
    }
  }
  const took = ahead;
  assert.ok(took >= 60 * (minutes - 1) && took <= 60 * (minutes + 1) + pause + 10, `${took} s`);
  assert.ok(asked >= (60 * (minutes - 1)) / pause - 1 && asked <= (60 * (minutes + 1)) / pause + 3, `${asked} requests`);
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  assert.ok(seen.some((p, i) => i > 1 && p === seen[i - 1] && p === seen[i - 2]), "it stands still for a while");
  assert.equal(done.said, "waited for its export to the end");
  const file = await ask(done.json().download_url, { headers });
  assert.match(file.headers.get("content-type"), /^text\/csv/);
  assert.equal(file.text.trim().split("\n").length, done.json().rows + 1);
  assert.ok(file.text.length < 100000);
  assert.equal(file.said, "took its export");
  ahead = 3700;
  assert.equal((await ask(job, { headers })).status, 410);
  assert.notEqual((await ask("/api/v1/export", { method: "POST", body: "", headers })).json().status_url, job);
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
    const name = `job ${n}`;
    let last = 0;
    for (let s = 0; s < 540; s += 7) {
      const now = progressAt(name, s);
      assert.ok(now >= last && now < 100);
      last = now;
    }
    assert.equal(progressAt(name, 661), 100);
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

test("guessing fails the same way whatever is tried, and stops after so many", async () => {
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
  const others = [
    () => ask("/login", { method: "POST", body: JSON.stringify({ username: TYPED[1], password: TYPED[0] }), headers: { "content-type": "application/json" } }),
    () => ask("/login", { method: "POST", body: "[1]" }),
    ...Array.from({ length: 2 }, () => () => post("/login", { username: TYPED[1], password: TYPED[0] })),
  ];
  assert.ok(at("tries") >= tries.length && at("tries") <= tries.length + others.length);
  for (const [fields, sort] of tries) {
    const got = await post("/login", fields);
    assert.deepEqual([got.status, got.said, got.kind], [401, `sign-in failed: ${sort}`, "login"]);
    texts.add(got.text);
  }
  for (const send of others.slice(0, at("tries") - tries.length)) assert.equal((await send()).status, 401);
  assert.equal(texts.size, 1);
  assert.match([...texts][0], /Sign-in failed\./);
  const { name, password } = await fromApi();
  const late = await post("/login", { username: name, password });
  assert.deepEqual([late.status, late.headers.get("retry-after"), late.said], [429, String(at("locked")), "too many tries"]);
  assert.ok(late.text.includes(`Too many attempts, try again in ${at("locked") / 60} minutes.`));
  assert.equal((await post("/login", { username: name, password }, { ip: "198.51.100.4" })).status, 200, "somebody else is not held up");
  ahead += at("locked") - 5;
  assert.equal((await post("/login", { username: name, password })).status, 429, "not a moment sooner than it said");
  ahead += 6;
  assert.equal((await post("/login", { username: name, password })).status, 200);
});

test("the login from the API and a code from the backup open it, for about an hour", async () => {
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
  assert.match(set, /^staff_session=[\w.]+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  assert.ok(set.includes(` Max-Age=${at("staff")};`));
  const cookie = `a=b; ${set.split(";")[0]}`;
  const start = await ask("/sso/home", { headers: { cookie } });
  assert.equal(start.said, "inside with the login from the API");
  for (const [, to] of start.text.matchAll(/href="([^"]+)"/g)) assert.ok(!(await ask(to)).none, to);
  const key = /app-[0-9a-f]{20}/.exec(start.text)[0];
  assert.equal((await ask("/api/v1/export", { method: "POST", body: "", headers: { "x-api-key": key } })).status, 202);
  // Nothing else is a pass.
  for (const other of ["", "staff_session=1", cookie.replace(/.$/, (c) => (c === "0" ? "1" : "0")), `staff_session=${ticketIn(one.text)}`]) assert.deepEqual([(await ask("/sso/home", { headers: { cookie: other } })).status], [302], other);
  assert.equal((await ask("/sso/home", { host: "other.test", headers: { cookie } })).status, 302);
  ahead += at("staff") - 10;
  assert.equal((await ask("/sso/home", { headers: { cookie } })).status, 200, "as long as it said");
  ahead += 11;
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
  // Another network finds another one, and it opens to either.
  const other = /STAFF_PASSWORD=(\S+)/.exec((await ask("/.env.bak", { ip: "198.51.100.4" })).text)[1];
  assert.notEqual(other, password);
  assert.equal((await post("/login", { username: name, password: other })).status, 200);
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
    assert.match(got.headers.get("x-robots-tag"), /noindex|none/);
    assert.doesNotMatch(got.text, /<script|<iframe|https?:|\son\w+=|sign up|register/i);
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
    assert.deepEqual([got.status, got.headers.get("retry-after"), got.said], [429, String(at("full")), "past its limit for the day"], path);
  }
  assert.equal((await post("/login", { username: "a", password: "b" }, { day })).status, 429);
  assert.equal((await ask("/.env", { day })).status, 200);
  assert.ok((await ask("/about", { day, answers: 200 })).none);
  assert.equal((await ask("/login", { day, ip: "198.51.100.4" })).status, 200);
  ahead += 86401;
  assert.equal((await ask("/login", { day })).status, 200);
});

// ---- behind the sign-in: mail, files, the repository and the last door -------------------

async function signedIn(ip = "203.0.113.20") {
  const { name, password } = await fromApi();
  const first = await post("/login", { username: name, password }, { ip });
  const second = await post("/sso/verify", { ticket: ticketIn(first.text), code: (await codes())[0] }, { ip });
  return { ip, headers: { cookie: second.headers.get("set-cookie").split(";")[0] } };
}
const linksIn = (html) => [...html.matchAll(/href="(\/(?:mail|files)[^"]*)"/g)].map((m) => m[1]);
const basic = (word) => ({ authorization: `Basic ${btoa(`x:${word}`)}` });

test("mail and files are only there once signed in, and only on a host that is all made up", async () => {
  const all = ["/mail/", "/mail/3", "/mail/search?q=x", "/files/", "/files/releases/", "/files/releases/last-time.txt", "/files/all"];
  for (const path of all) {
    const out = await ask(path);
    assert.deepEqual([out.status, out.headers.get("location")], [302, "/login"], path);
    for (const options of [{ host: "wild.test" }, { host: "unknown.test" }, { host: "noapi.test" }, { sites: null }, { answers: 200 }]) {
      forget();
      const got = await ask(path, options);
      assert.ok(got.none || !/\/login/.test(got.headers.get("location") || ""), `${path} ${JSON.stringify(options)}`);
    }
  }
  const me = await signedIn();
  assert.match((await ask("/sso/home", me)).text, /href="\/mail\/"[\s\S]*href="\/files\/"/);
  for (const path of ["/mail/31", "/mail/3/servers.csv", "/mail/zxqvkj", "/files/zxqvkj/", "/files/releases/zxqvkj.txt", "/files/constructor/", "/files/all/" + "0".repeat(20)]) assert.ok((await ask(path, me)).none, path);
});

test("thirty messages and forty-eight files, and one of each leads on", async () => {
  const me = await signedIn();
  const found = new Set();
  const queue = ["/mail/", "/files/"];
  const leads = { mail: [], file: [] };
  // A page's links are followed all at once, each from somewhere else.
  while (queue.length) {
    const next = [...new Set(queue.splice(0))].filter((path) => !found.has(path) && path !== "/files/all");
    for (const path of next) found.add(path);
    await Promise.all(next.map(async (path, i) => {
      const got = await ask(path, { ...me, ip: `198.51.${i}.9` });
      assert.equal(got.status, 200, path);
      assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(got.text), path);
      const bad = faults({ kind: "company", type: got.headers.get("content-type"), status: 200, headers: got.headers, bytes: new TextEncoder().encode(got.text.replace(/dep-[0-9a-f]{20}/g, "")) }, null, { ...PLAIN, app: "floor" }).filter((f) => !/ bytes$|^tag |^an active tag|^content-security-policy/.test(f));
      assert.deepEqual(bad, [], path);
      if (got.text.includes("/git/floor.git")) leads.mail.push([path, got.said]);
      if (/dep-[0-9a-f]{20}/.test(got.text)) leads.file.push([path, got.said]);
      queue.push(...linksIn(got.text));
    }));
  }
  assert.equal([...found].filter((p) => /^\/mail\/\d+$/.test(p)).length, 30);
  assert.equal([...found].filter((p) => /\.(txt|csv)$/.test(p) && p.startsWith("/files/")).length, 48);
  assert.deepEqual(leads.mail.map(([, said]) => said), ["read the mail about the repository"]);
  assert.deepEqual(leads.file, [["/files/releases/last-time.txt", "took the file with the token"]]);
});

test("searching the mail fails twice, then works, and what was looked for is not kept", async () => {
  const me = await signedIn();
  for (let i = 0; i < 2; i++) {
    const got = await ask(`/mail/search?q=${TYPED[1]}`, me);
    assert.deepEqual([got.status, got.said, got.headers.get("retry-after")], [503, "searched the mail", String(at("index"))]);
  }
  assert.match((await ask(`/mail/search?q=${TYPED[1]}`, me)).text, /0 found/);
  const hit = await ask("/mail/search?q=source", me);
  assert.equal(linksIn(hit.text).filter((l) => /^\/mail\/\d+$/.test(l)).length, 1);
  assert.match((await ask("/mail/search?q=", me)).text, /0 found/);
  assert.equal((await ask("/mail/search?q=source", { ...me, ip: "198.51.100.77" })).status, 503, "somebody else waits as well");
});

test("all files at once are about ten minutes of waiting for a list", async () => {
  const me = await signedIn();
  const start = await ask("/files/all", me);
  assert.equal(start.status, 302);
  const job = start.headers.get("location");
  assert.match(job, /^\/files\/all\/[0-9a-f]{20}$/);
  const page = await ask(job, me);
  assert.equal(page.status, 202);
  assert.ok(page.text.includes(`Look again in ${at("job")} seconds.`));
  assert.equal((await ask(job, me)).status, 429);
  let asked = 0;
  let got;
  do {
    ahead += 40;
    got = await ask(job, me);
  } while (got.status !== 200 && ++asked < 30);
  assert.ok(ahead >= 60 * (at("ready") - 1) && ahead <= 60 * (at("ready") + 1) + 60, String(ahead));
  assert.equal(got.text.trim().split("\n").length, 48);
  assert.equal((await ask(job, { ip: "198.51.100.8" })).headers.get("location"), "/login");
});

test("the repository opens to the token from the files, and its history to the last door", async () => {
  const me = await signedIn();
  const token = /dep-[0-9a-f]{20}/.exec((await ask("/files/releases/last-time.txt", me)).text)[0];
  const no = await ask("/git/floor.git/info/refs?service=git-upload-pack");
  assert.deepEqual([no.status, no.headers.get("www-authenticate"), no.said], [401, 'Basic realm="Repositories"', "asked for the repository without a token"]);
  assert.equal((await ask("/git/floor.git/info/refs", { headers: basic(TYPED[0]) })).said, "a wrong token for the repository");
  const refs = await ask("/git/floor.git/info/refs", { headers: basic(token) });
  assert.deepEqual([refs.status, refs.said], [200, "opened the repository with the token"]);
  assert.ok(!JSON.stringify(refs.row).includes(token), "the token is not kept");
  for (const options of [{ host: "wild.test" }, { host: "noapi.test" }, { answers: 200 }]) assert.ok((await ask("/git/floor.git/info/refs", { headers: basic(token), ...options })).none, JSON.stringify(options));

  // Every version ever, the way git does it, from the folder that was left there.
  const { inflateSync } = await import("node:zlib");
  let key = "";
  // Paced as they are, all hundred would take minutes, so they are taken without the trap around them.
  const secret = "0123456789abcdef".repeat(4);
  enter(worldOf(secret, "firm.test", { story: STORY, hosts: "firm.test", wild: true }));
  let taken = 0;
  const seen = new Set();
  const take = async (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    taken++;
    const { body: bytes } = repositoryDecoy(`/.git/objects/${id.slice(0, 2)}/${id.slice(2)}`, { secret, host: "firm.test", shown: "" });
    const all = inflateSync(bytes);
    const cut = all.indexOf(0);
    const [type, body] = [all.subarray(0, cut).toString().split(" ")[0], all.subarray(cut + 1)];
    if (type === "blob") key ||= (/adm-[0-9a-f]{20}/.exec(body.toString()) || [""])[0];
    if (type === "commit") for (const m of body.toString().matchAll(/^(?:tree|parent) ([0-9a-f]{40})$/gm)) await take(m[1]);
    if (type === "tree") for (let i = 0; i < body.length; ) (i = body.indexOf(0, i) + 21), await take(body.subarray(i - 20, i).toString("hex"));
  };
  const tip = refs.text.slice(0, 40);
  await take(tip);
  const [mine, theirs] = [await ask(`/.git/objects/${tip.slice(0, 2)}/${tip.slice(2)}`), repositoryDecoy(`/.git/objects/${tip.slice(0, 2)}/${tip.slice(2)}`, { secret, host: "firm.test", shown: "" })];
  assert.ok(mine.bytes.equals(Buffer.from(theirs.body)), "the trap gives out the same");
  assert.ok(taken > 80 && taken < 130, String(taken));
  assert.ok(key, "the key is in an old version");

  // The last door, for that key alone.
  const marked = { "x-api-key": await markedKey() };
  const refused = await ask("/api/v1/admin/export", { method: "POST", body: "", headers: marked });
  assert.equal(refused.status, 403);
  assert.equal((await ask("/api/v1/admin/export", { method: "POST", body: "" })).status, 401);
  const headers = { authorization: `Bearer ${key}` };
  const job = await ask("/api/v1/admin/export", { method: "POST", body: "", headers });
  assert.deepEqual([job.status, job.said], [202, "started the admin export with the key from the history"]);
  const at = job.json().status_url;
  assert.equal((await ask(at, { headers: marked })).status, 403, "waiting for it takes the key too");
  let got;
  let asked = 0;
  do {
    ahead += 40;
    got = (await ask(at, { headers })).json();
  } while (got.progress !== 100 && ++asked < 30);
  const file = await ask(got.download_url, { headers });
  assert.deepEqual([file.status, file.said], [200, "took the admin export, the end of the maze"]);
  assert.match(file.text, /^id,name,role,last_login\n1,Ann,Operations,/);
  assert.ok(!/\/|https?:|adm-|dep-|app-/.test(file.text), "and it leads nowhere");
  for (const host of ["other.test"]) assert.equal((await ask("/api/v1/admin/export", { host, method: "POST", body: "", headers })).status, 403, "another site's key is no use");
  assert.ok((await ask("/api/v1/admin/export", { host: "noapi.test", method: "POST", body: "", headers })).none);
});

test("the repository and what is behind the sign-in each have a limit of their own", async () => {
  const me = await signedIn("198.51.100.30");
  const asked = await Promise.all(Array.from({ length: 300 }, () => ask("/git/floor.git/HEAD", { ip: "198.51.100.30" })));
  assert.equal(asked.filter((got) => got.status === 401).length, 250);
  assert.equal((await ask("/mail/", me)).status, 200);
  const other = await signedIn("203.0.113.90");
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await ask("/mail/", { ...other, day: "10" })).status;
  assert.notEqual(last, 200);
});
