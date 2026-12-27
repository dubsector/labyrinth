// The times the maze names (waits.js): that they are an installation's own, the same
// wherever they are said and kept to, near what they were, and that nobody who was told
// another one before an update is treated by the new one.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { ASK_WAYS } from "../src/ask.js";
import { COMMON } from "../src/company-texts.js";
import { answerFor } from "../src/daedalus.js";
import { hmac } from "../src/hmac.js";
import { jobAt, progressAt } from "../src/jobs.js";
import { RENEW_WAYS } from "../src/renew.js";
import { modelReply } from "../src/replies.js";
import { repository } from "../src/repository.js";
import { pass } from "../src/signin.js";
import { KEYS } from "../src/store.js";
import { storeDecoy } from "../src/stores.js";
import { PAIRS, SAID, WAITS, inWords, putRight, waitOf, wayWait } from "../src/waits.js";
import { PLAIN, enter, turnFor, world, worldOf } from "../src/world.js";

const TUESDAY = Date.UTC(2026, 11, 29, 9, 0, 0);
const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const FORM = "application/x-www-form-urlencoded";
const seedOf = (i) => `${String(i).padStart(4, "0")}abcdef012345`.repeat(4);
const SEEDS = Array.from({ length: 6 }, (unused, i) => seedOf(i));
console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
const later = (seconds) => mock.timers.setTime(Date.now() + seconds * 1000);
test.beforeEach(() => (forget(), enter(PLAIN), mock.timers.setTime(TUESDAY)));

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}

function firm(seed, { key = "k".repeat(40), db = d1() } = {}) {
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: ["api", "backup", "old"].map((name) => ({ name, at: 1 })) }] };
  const env = {
    LABYRINTH_SEED: seed, LABYRINTH_KEY: key, LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: db,
    LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_KV: { get: async (id) => (id === KEYS.sites ? sites : null) },
  };
  const ask = async (path, { at = "", ip = "203.0.113.9", fields, method = fields ? "POST" : "GET", headers = {} } = {}) => {
    const waits = [];
    const body = fields && new URLSearchParams(fields).toString();
    const sent = body === undefined ? {} : { "content-type": FORM, "content-length": String(body.length) };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, on: ["shell"] } }).fetch(new Request(`https://${at}firm.test${path}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...sent, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    for (let i = 0; i < waits.length; i++) await waits[i];
    return { status: res.status, text, headers: res.headers, retry: res.headers.get("retry-after"), json: () => JSON.parse(text) };
  };
  // What is kept of a visitor, as it was before a wait was kept with it.
  const forgetTold = (part, ...names) => {
    const row = db.db.prepare("SELECT who, state FROM maze_visits WHERE part = ?").get(part);
    const state = JSON.parse(row.state);
    for (const name of names) assert.ok(delete state[name]);
    db.db.prepare("UPDATE maze_visits SET state = ? WHERE part = ? AND who = ?").run(JSON.stringify(state), part, row.who);
    forget();
    return state;
  };
  return { ask, db, forgetTold, own: (id) => waitOf(id, turnFor(seed, "firm.test")) };
}

// ---- the numbers -----------------------------------------------------------------

test("every number is whole, within a third of what it was, and on average what it was", () => {
  const was = { look: 30, job: 30, poll: 30, loading: 30, restore: 60, shut: 60, primary: 30, window: 600, index: 120, pages: 300, busy: 600, full: 3600, ticket: 600, staff: 3600, customer: 3600, lease: 3600, locked: 900, barred: 1800, tries: 10, ready: 10 };
  assert.deepEqual(Object.keys(WAITS).sort(), Object.keys(was).sort());
  const holds = (list, middle, id) => {
    assert.ok(list.every((n) => Number.isInteger(n) && Math.abs(n - middle) <= middle / 3), id);
    assert.equal(list.reduce((sum, n) => sum + n, 0) / list.length, middle, id);
  };
  for (const [id, list] of Object.entries(WAITS)) {
    holds(list, was[id], id);
    assert.equal(new Set(list).size, list.length, id);
    assert.equal(waitOf(id, 0), was[id], "without any secret");
  }
  for (const id of ["locked", "barred"]) assert.ok(WAITS[id].every((n) => n % 60 === 0), "said in minutes");
  for (const id of ["tries", "ready"]) for (const n of WAITS[id]) assert.match(inWords(n), /^[a-z]+$/);
  for (const n of WAITS.locked) assert.match(inWords(n / 60), /^[a-z]+$/);
  for (const [id, ways] of [["ask", ASK_WAYS.map((w) => w.wait)], ["renew", RENEW_WAYS.map((w) => w.good)]]) {
    const [long, short] = [Math.max(...ways), Math.min(...ways)];
    for (const [i, middle] of [long, short].entries()) holds(PAIRS[id].map((pair) => pair[i]), middle, id);
    // The ways of a module stay in their order, and about as far apart as they were.
    for (const [a, b] of PAIRS[id]) assert.ok(Math.abs(a / b - long / short) <= 0.2, `${a} ${b}`);
    for (const n of ways) assert.equal(wayWait(id, n, 0), n);
    for (let i = 0; i < 50; i++) assert.ok(PAIRS[id].some(([a, b]) => a === wayWait(id, long, turnFor(seedOf(i), "firm.test")) && b === wayWait(id, short, turnFor(seedOf(i), "firm.test"))));
  }
});

test("installations differ, and one always says the same", () => {
  const all = (secret, host = "firm.test") => Object.keys(WAITS).map((id) => waitOf(id, turnFor(secret, host))).join();
  const many = Array.from({ length: 400 }, (unused, i) => all(seedOf(i)));
  assert.ok(new Set(many).size > 395, "no two of them are likely to be alike");
  assert.notEqual(many[0], many[1]);
  assert.notEqual(all(seedOf(1)), all(seedOf(1), "other.test"));
  assert.equal(all(seedOf(1)), all(seedOf(1), "WWW.firm.test"));
  for (const [i, id] of Object.keys(WAITS).entries()) {
    const seen = many.map((list) => Number(list.split(",")[i]));
    assert.deepEqual([...new Set(seen)].sort((a, b) => a - b), [...WAITS[id]].sort((a, b) => a - b), `${id}: each is used`);
    const middle = waitOf(id, 0);
    assert.ok(Math.abs(seen.reduce((sum, n) => sum + n, 0) / seen.length - middle) < middle * 0.05, `${id}: about as long as before`);
  }
  // The world in force and whoever only has the secret come to the same.
  enter(worldOf(seedOf(3), "www.firm.test"));
  for (const id of Object.keys(WAITS)) assert.equal(waitOf(id), waitOf(id, turnFor(seedOf(3), "firm.test")));
});

test("with only a key the times are its own, and the rest is as it was", () => {
  assert.equal(worldOf("", "firm.test"), PLAIN);
  const keyed = worldOf("", "firm.test", { key: "a key of some length" });
  const { turn, ...rest } = keyed;
  assert.deepEqual(rest, { ...PLAIN });
  assert.equal(turn, turnFor("a key of some length", "firm.test"));
  assert.equal(worldOf("", "www.firm.test", { key: "a key of some length" }).turn, turn);
  assert.notEqual(worldOf("", "firm.test", { key: "another key" }).turn, turn);
  assert.equal(worldOf(seedOf(1), "firm.test", { key: "a key" }).turn, undefined, "a seed comes first");
});

// ---- the same everywhere ---------------------------------------------------------

test("sign-in, portal, API, documents and the pages of the company name the same numbers", async () => {
  const heard = new Set();
  for (const seed of SEEDS) {
    forget();
    const { ask, own } = firm(seed);
    // Both doors close after the same number of tries, for as long as they say.
    for (const [path, fields] of [["/login", { username: "jane", password: "x-typed-y" }], ["/portal", { username: "10021", password: "x-typed-y" }]]) {
      const ip = `198.51.100.${path.length}`;
      for (let i = 0; i < own("tries"); i++) assert.equal((await ask(path, { fields, ip })).status, 401, `${path} ${i}`);
      const shut = await ask(path, { fields, ip });
      assert.deepEqual([shut.status, shut.retry], [429, String(own("locked"))], path);
      assert.ok(shut.text.includes(`Too many attempts, try again in ${own("locked") / 60} minutes.`));
      later(own("locked") - 2);
      assert.equal((await ask(path, { fields, ip })).status, 429, "it keeps to it");
      later(3);
      assert.equal((await ask(path, { fields, ip })).status, 401);
    }
    // The description of the API, and what the API then does.
    const described = (await ask("/openapi.json")).json();
    const about = (end) => Object.entries(described.paths).find(([path]) => path.endsWith(end))[1].get.description;
    assert.match(about("/export/customers.csv"), new RegExp(`ready after about ${inWords(own("ready"))} minutes`));
    for (const end of ["/queue/{id}", "/import/{id}"]) assert.equal(about(end), `Look again after ${own("look")} seconds.`);
    const queued = await ask("/api/v1/export/invoices.csv");
    assert.deepEqual([queued.retry, queued.json().retry_after], [String(own("look")), own("look")]);
    const key = /app-[0-9a-f]{20}/.exec((await ask("/.env")).text)[0];
    const job = await ask("/api/v1/export", { method: "POST", headers: { "x-api-key": key, "content-length": "0" } });
    assert.deepEqual([job.status, job.json().retry_after], [202, own("job")]);
    const looked = await ask(job.json().status_url, { headers: { "x-api-key": key } });
    assert.deepEqual([looked.retry, looked.json().retry_after], [String(own("job")), own("job")]);
    // The pages that were saved with the old numbers.
    const page = `<p>${SAID.map(([was]) => was).join("</p>\n<p>")}</p>`;
    const company = { host: "firm.test", story: STORY, pages: new Map([["/", `<html><head></head><body>${page}</body></html>`]]), missing: "", contact: "" };
    const url = new URL("https://firm.test/");
    const shown = await answerFor(company, new Request(url), url, "main", null, turnFor(seed, "firm.test")).text();
    assert.ok(shown.includes(`After ${inWords(own("tries"))} wrong tries`));
    assert.ok(shown.includes(own("locked") === 900 ? "for a quarter of an hour." : `for ${inWords(own("locked") / 60)} minutes.`));
    assert.equal(shown.split(`about ${inWords(own("ready"))} minutes`).length, 3);
    heard.add([own("locked"), own("tries"), own("look"), own("job"), own("ready")].join());
  }
  assert.ok(heard.size >= SEEDS.length - 1, "and they are not the same for all");
});

test("a change that GraphQL puts off is put off for a time of the installation's own", async () => {
  const heard = new Set();
  for (const seed of SEEDS) {
    forget();
    const { ask, own } = firm(seed);
    const { errors } = (await ask(`/graphql?query=${encodeURIComponent("mutation { x }")}`)).json();
    assert.deepEqual(errors[0].extensions, { code: "READ_REPLICA", retryAfterSeconds: own("primary") });
    heard.add(own("primary"));
  }
  assert.ok(heard.size > 1);
});

test("the sentences that are put right are in the texts of a company, word for word", () => {
  const texts = JSON.stringify(COMMON);
  for (const [was, now] of SAID) {
    assert.ok(texts.includes(was), was);
    assert.equal(now(0), was, "and stay as they are without a secret");
  }
  assert.equal(putRight("<p>Nothing to do with it, for ten minutes.</p>", 5), "<p>Nothing to do with it, for ten minutes.</p>");
});

test("a job takes as long as is said, and never goes back", () => {
  for (const seed of SEEDS) {
    enter(worldOf(seed, "firm.test"));
    const minutes = waitOf("ready");
    for (const name of ["a", "b", "c", "d"]) {
      let last = 0;
      for (let s = 0; s <= 60 * (minutes + 1); s++) {
        const now = progressAt(name, s);
        assert.ok(now >= last && (s >= 60 * (minutes - 1) || now < 100), `${name} ${s}`);
        last = now;
      }
      assert.equal(last, 100);
    }
  }
});

test("a pretended limit counts down to nothing just as it closes", () => {
  for (const seed of ["", ...SEEDS]) {
    enter(worldOf(seed, "firm.test"));
    const [window, shut] = [waitOf("window"), waitOf("shut")];
    let last = 60;
    for (let s = 0; s < window; s++) {
      const got = modelReply({ read: true, text: '{"model":"m","messages":[{"role":"user","content":"hi"}]}' }, { path: "/v1/chat/completions", method: "POST", seconds: window * 1000 + s, who: 1, host: "firm.test" });
      const left = Number(got.headers["x-ratelimit-remaining-requests"]);
      assert.ok(left <= last && left >= 0 && left <= 60, String(s));
      if (window - s <= shut) assert.deepEqual([got.status, left, got.headers["retry-after"]], [429, 0, String(window - s)]);
      else assert.notEqual(got.status, 429);
      last = left;
    }
  }
});

// ---- somebody who was here before ------------------------------------------------

// Installations whose number is not the one everybody had.
const seedsWith = (test_) => Array.from({ length: 60 }, (unused, i) => seedOf(i)).filter((seed) => test_(turnFor(seed, "firm.test"))).slice(0, 2);

test("who was told 60 seconds for the archive is not called early after them", async () => {
  const [seed] = seedsWith((turn) => waitOf("restore", turn) === 80);
  const { ask, forgetTold, own } = firm(seed);
  const id = /app-[0-9a-f]{20}/.exec((await ask("/.aws/credentials")).text)[0];
  const take = () => ask("/floor-files/customers-old.csv", { at: "backup.", headers: { authorization: `AWS4-HMAC-SHA256 Credential=${id}/20261229/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-date, Signature=${"0".repeat(64)}`, "x-amz-date": "20261229T090000Z" } });
  assert.equal((await take()).retry, String(own("restore")));
  const kept = JSON.stringify(forgetTold("cloud", "wait"));
  later(61);
  assert.equal((await take()).retry, "80", "a new look, with the wait of today");
  assert.ok(!kept.includes('"wait"'));
  later(61);
  assert.equal((await take()).retry, "19", "which holds from then on");
});

test("a key that was given for 180 or 120 seconds is good for as long as it was told", async () => {
  for (const seed of seedsWith((turn) => wayWait("renew", 180, turn) === 150 && wayWait("renew", 120, turn) === 90)) {
    forget();
    mock.timers.setTime(TUESDAY);
    const { ask, forgetTold, db } = firm(seed);
    const key = /app-[0-9a-f]{20}/.exec((await ask("/.env")).text)[0];
    const orders = (it) => ask("/api/v1/orders", { headers: { "x-api-key": it } });
    const [now] = [(await orders(key)).json().key_expires_in];
    assert.ok([150, 90].includes(now));
    const before = now === 150 ? 180 : 120;
    forgetTold("renew", "good");
    later(now + 10);
    const still = await orders(key);
    assert.deepEqual([still.status, still.json().key_expires_in], [200, before - now - 10]);
    later(before - now);
    assert.equal((await orders(key)).status, 401);
    const fresh = await ask("/api/v1/keys/renew", { method: "POST", headers: { "x-api-key": key, "content-length": "0" } });
    assert.equal(fresh.json().expires_in, now, "the next one is told the time of today");
    assert.equal(JSON.parse(db.db.prepare("SELECT state FROM maze_visits WHERE part = 'renew'").get().state).good, now);
  }
});

test("who was told to look again in 30 seconds is not early after them", async () => {
  const [seed] = seedsWith((turn) => waitOf("look", turn) === 40);
  const { ask, forgetTold, db } = firm(seed);
  const at = (await ask("/api/v1/export/invoices.csv")).json().status_url;
  assert.equal(forgetTold("line", "wait").wait, undefined);
  later(31);
  const looked = await ask(at);
  assert.equal(looked.retry, "40");
  assert.equal(JSON.parse(db.db.prepare("SELECT state FROM maze_visits WHERE part = 'line'").get().state).wait, 40);
});

test("a job from before goes on for ten minutes, and one that is made up is nothing", () => {
  const [secret, host] = ["s".repeat(40), "firm.test"];
  const hex = (bytes) => Array.from(bytes.subarray(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
  const began = Math.floor(TUESDAY / 1000);
  const start = began.toString(16).padStart(8, "0");
  const old = `${start}${hex(hmac(secret, new TextEncoder().encode(`slow job|${host}|${start}`)))}`;
  for (const seed of SEEDS) {
    enter(worldOf(seed, host));
    for (const s of [0, 200, 400, 539, 661, 3599]) assert.equal(jobAt(old, { secret, host, now: (began + s) * 1000, look: true }).progress, progressAt(old, s, { minutes: 10, wait: 30 }), String(s));
    assert.equal(jobAt(old, { secret, host, now: (began + 3600) * 1000, look: true }).state, "gone");
  }
  assert.equal(jobAt(old.replace(/.$/, (c) => (c === "0" ? "1" : "0")), { secret, host, now: began * 1000 }), null);
  assert.equal(jobAt(old, { secret, host: "other.test", now: began * 1000 }), null);
});

// What git reads out of one object: its kind and what is in it.
const opened = (bytes) => {
  const cut = bytes.indexOf(0);
  return { type: Buffer.from(bytes.subarray(0, cut)).toString().split(" ")[0], body: Buffer.from(bytes.subarray(cut + 1)) };
};
// Every object that hangs on this one, by its name.
function reached(objects, name, seen = new Map()) {
  if (seen.has(name)) return seen;
  assert.ok(objects.has(name), `${name} is not there`);
  const { type, body } = opened(objects.get(name));
  seen.set(name, { type, body });
  if (type === "commit") for (const m of body.toString().matchAll(/^(?:tree|parent) ([0-9a-f]{40})$/gm)) reached(objects, m[1], seen);
  if (type === "tree") for (let i = 0; i < body.length; ) (i = body.indexOf(0, i) + 21), reached(objects, body.subarray(i - 20, i).toString("hex"), seen);
  return seen;
}
const wholeFirm = (seed) => enter(worldOf(seed, "firm.test", { story: STORY, hosts: "firm.test", wild: true }));

test("a clone that began before finds every piece under the name it was told", () => {
  // The newest commits as 0.47.0 gave them out for these secrets.
  const TIPS = [
    [0, "0fcc45e91bbf50e75d00d53edea914c4f71a8724"],
    [1, "9be6e047bdcdc9e465f577f23986b94850301f05"],
    [2, "6a2873402dfe2e3cc287d1e4e7f7d0f84b5665db"],
    [3, "bbeedcf73ce97415625d9235bc8eb35fcc4c9f33"],
    [4, "bd25d3048f625650398d217011aa9ba9360e2bf1"],
    [5, "9a2fb8e03276fa29ec00525fc134f5b70397969e"],
    [8, "6f14132b699b45da117798c97525312950194a5d"], // its number is still ten
  ];
  const moved = [];
  for (const [i, tip] of TIPS) {
    wholeFirm(seedOf(i));
    const repo = repository(seedOf(i), "firm.test");
    const before = reached(repo.objects, tip);
    assert.equal([...before.values()].filter(({ type }) => type === "commit").length, 14);
    const ready = waitOf("ready");
    // What is checked out today has the number of today, and the notes of old have theirs.
    const now = reached(repo.objects, repo.tip);
    const said = (all) => new Set([...all.values()].flatMap(({ type, body }) => (type === "blob" && /it takes about (\w+) minutes/.exec(body.toString()) || []).slice(1)));
    assert.deepEqual([...said(before)], ["ten"]);
    assert.deepEqual([...said(now)].sort(), [...new Set(["ten", inWords(ready)])].sort());
    if (ready === 10) assert.equal(repo.tip, tip);
    else {
      assert.equal(repo.orig, tip, "one commit more");
      const { body } = now.get(repo.tip);
      const [mine, its] = [body, now.get(tip).body].map((b) => Number(/^committer .* (\d+) \+0000$/m.exec(b.toString())[1]));
      assert.ok(mine > its && mine < world.cloned, "written before the copy was made");
      const fresh = [...now].filter(([name, { type }]) => type === "blob" && !before.has(name));
      assert.equal(fresh.length, 1, "in one file");
      assert.ok(fresh[0][1].body.toString().includes(`about ${inWords(ready)} minutes`));
      moved.push(ready);
    }
  }
  assert.equal(moved.length, TIPS.length - 1, "both kinds are among them");
});

test("the builds keep their numbers, with the newest commit built on top of them", () => {
  // The oldest build of 0.47.0, the one that failed last, and the newest.
  const BUILDS = [[884, 902, 903], [647, 663, 666], [755, 773, 774], [409, 426, 428], [719, 733, 738], [613, 631, 632]];
  for (const [i, [oldest, failed, newest]] of BUILDS.entries()) {
    const [secret, host, seconds] = [seedOf(i), "firm.test", TUESDAY / 1000];
    wholeFirm(secret);
    const headers = { cookie: `staff_session=${pass(secret, host, "session", seconds + 900, 0, 0)}` };
    const ci = (path) => storeDecoy(new Request(`https://ci.${host}${path}`, { headers }), path, { part: "ci", names: {}, secret, host, now: TUESDAY, tag: 1 });
    const rows = ci("/").body.split("<tr>").filter((row) => row.includes('href="/builds/')).map((row) => [Number(row.match(/builds\/(\d{1,6})"/)[1]), row.includes("failed") ? "failed" : "passed"]);
    const more = waitOf("ready") === 10 ? 0 : 1;
    assert.equal(rows.length, 20);
    assert.deepEqual([rows[0], rows.at(-1)[0]], [[newest + more, "passed"], oldest + more]);
    assert.equal(rows.find(([, result]) => result === "failed")[0], failed);
    assert.match(ci(`/builds/${failed}`).body, /DEPLOY_TOKEN=dep-/);
    assert.match(ci(`/builds/${oldest}`).body, / passed after /, "there for whoever has its address");
    for (const no of [oldest - 1, newest + more + 1]) assert.equal(ci(`/builds/${no}`).status, 404);
  }
});

test("it costs next to nothing", () => {
  const turn = turnFor(seedOf(1), "firm.test");
  const page = `<p>${"word ".repeat(4000)}</p>${SAID.map(([was]) => was).join("")}`;
  const began = performance.now();
  for (let i = 0; i < 200; i++) (putRight(page, turn), turnFor(seedOf(i), "firm.test"));
  assert.ok((performance.now() - began) / 200 < 2, "milliseconds for a page");
});
