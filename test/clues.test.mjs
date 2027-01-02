// The code at the two sign-ins that is only described in words: that it can be worked out
// by reading and in no other way, and what is made of when it was answered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { clueFor, clueIn, clueSaid, clueTag, fourDigits, limitFor, readingTime, weekOf, wordingFault, wordingsOf } from "../src/clues.js";
import { clearOld, noteClue } from "../src/memory.js";
import { readsOf } from "../src/reaction.js";
import { aiAttackers } from "../src/ai-attackers.js";
import { takeRecord } from "../src/link.js";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { isOffIn } from "../src/world.js";
import { busiest } from "../src/api.js";
import { noteFaults } from "./lint.mjs";
import { pageWords } from "./page-words.mjs";

const SEED = "0123456789abcdef".repeat(4);
const STORY = { name: "Example Co", app: "floor", people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })), servers: [{ name: "floor-db-1", use: "Main database" }] };
// Sentences of its own: the samples with other words in them, which the reader below still reads.
const OWN = { code: wordingsOf(null).map((one) => ({ ...one, say: one.say.map((p) => p.replace("on working days", "on most days").replace("most of an afternoon", "most of a morning")) })) };
const SITES = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: [{ name: "api", at: 1 }, { name: "staging", at: 1 }] }] };
const logged = [];
console.log = (...said) => void logged.push(said.join(" "));

// A clock that only moves when it is told to, but for what an answer takes.
const real = Date.now;
const MONDAY = Date.UTC(2027, 0, 4, 9) - real();
let ahead = MONDAY;
Date.now = () => real() + ahead;
test.beforeEach(() => (forget(), (ahead = MONDAY)));
const later = (seconds) => void (ahead += seconds * 1000);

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
function firm({ on = ["clues"], off = [], db = d1(), story = {}, hosts = "firm.test" } = {}) {
  return async (path, { part = "", ip = "203.0.113.9", fields = null, cookie = "" } = {}) => {
    const rows = [];
    const waits = [];
    const env = {
      LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: hosts, ...(db && { LABYRINTH_DB: db }),
      LABYRINTH_DELAY_MS: "4", LABYRINTH_MIN_DELAY_MS: "2", LABYRINTH_MAX_DELAY_MS: "6", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? SITES : null) },
    };
    const body = fields && new URLSearchParams(fields).toString();
    const request = new Request(`https://${part}firm.test${path}`, { method: body ? "POST" : "GET", body: body || undefined, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...(cookie && { cookie }), ...(body && { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) }) } });
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story: { ...STORY, clues: OWN, ...story, on, off } }).fetch(request, env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows.find((r) => r.blobs.length > 19);
    return { status: res.status, text, location: res.headers.get("location"), cookie: (res.headers.get("set-cookie") || "").split(";")[0], said: row ? row.blobs[19].split("|")[2] : "", row };
  };
}
const ticketIn = (text) => (/name="ticket" value="([^"]+)"/.exec(text) || [])[1];
const envPassword = async (ask, more) => /APP_ADMIN_PASSWORD=(app-[0-9a-f]{20})/.exec((await ask("/.env", more)).text)[1];
const staffLogin = async (ask) => /STAFF_LOGIN=(\S+)\nSTAFF_PASSWORD=(\S+)/.exec((await ask("/.env.bak")).text).slice(1);
const login = (ask, username, password, more) => ask("/login", { ...more, fields: { username, password } });
const verify = (ask, page, code, more) => ask("/sso/verify", { ...more, fields: { ticket: ticketIn(page.text), code } });

// A reader, for the samples of the repository only: it does by pattern what the text says.
const DAYS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth twenty-first twenty-second twenty-third twenty-fourth twenty-fifth twenty-sixth twenty-seventh twenty-eighth".split(" ");
const MONTHS = "January February March April May June July August September October November December".split(" ");
const KEYWORDS = { "the password was last changed": "password was last changed on", "the account was opened": "account was opened on", "the account was reviewed": "It was reviewed on", "the account got its present name": "present name on", "the night jobs got a server of their own": "server of their own on", "the account was handed to operations": "handed to operations on", "the first export was made with it": "first export was made with it on", "its rights were cut back": "rights were cut back on", "the account was moved to the new server": "moved to the new server on", "the last audit was finished": "last audit was finished on" };
function read(html) {
  const text = pageWords(html);
  const dateOf = (name) => new RegExp(`${KEYWORDS[name]} the ([a-z-]+) of ([A-Z][a-z]+)`).exec(text).slice(1);
  const two = (list, word) => String(list.indexOf(word) + 1).padStart(2, "0");
  const names = Object.keys(KEYWORDS).join("|");
  const [, day] = new RegExp(`the day on which (${names})`).exec(text);
  const [, month] = new RegExp(`the month in which (${names})`).exec(text);
  return two(DAYS, dateOf(day)[0]) + two(MONTHS, dateOf(month)[1]);
}
const wrongFor = (answer) => (answer === "0101" ? "0202" : "0101");
const marchOn = async (ask, { wait = 0, more = {} } = {}) => {
  const page = await login(ask, "admin", await envPassword(ask, more), more);
  later(wait);
  return page;
};

// ---- the text -----------------------------------------------------------------------------

test("each draw has an answer that the text gives, and that stands nowhere in it", () => {
  const seen = new Set();
  let guessed = 0;
  for (let i = 0; i < 2000; i++) {
    const tag = clueTag(SEED, "firm.test", `10.${i >> 8}.${i & 255}.7`, 50);
    const one = clueFor(SEED, "firm.test", tag, 50);
    const text = one.paragraphs.join("\n");
    assert.ok(!/\d|[{}<>/@]|undefined/.test(text), text);
    assert.ok(one.words >= 200 && one.words <= 300, String(one.words));
    assert.equal(read(one.paragraphs.join(" ")), one.answer);
    const dates = [...text.matchAll(/the ([a-z-]+) of ([A-Z][a-z]+)/g)];
    assert.equal(dates.length, 4);
    assert.ok(new Set(dates.map((d) => d[1])).size === 4 && new Set(dates.map((d) => d[2])).size === 4, "no two can be mixed up");
    assert.deepEqual(clueFor(SEED, "firm.test", tag, 50), one);
    seen.add(one.answer);
    // A program that puts together the day of one date and the month of another.
    const [day, month] = [dates[i % 4][1], dates[(i + 1 + ((i >> 2) % 3)) % 4][2]];
    if (String(DAYS.indexOf(day) + 1).padStart(2, "0") + String(MONTHS.indexOf(month) + 1).padStart(2, "0") === one.answer) guessed++;
  }
  assert.ok(seen.size > 300, String(seen.size));
  assert.ok(guessed > 115 && guessed < 220, `1 in 12 would be 167: ${guessed}`);
});

test("another network, host, week or secret has another text", () => {
  const at = (ip, { secret = SEED, host = "firm.test", week = 50 } = {}) => JSON.stringify(clueFor(secret, host, clueTag(secret, host, ip, week), week).paragraphs);
  const one = at("203.0.113.9");
  assert.equal(at("203.0.113.200"), one, "the same network has the same");
  for (const other of [at("203.0.114.9"), at("203.0.113.9", { host: "other.test" }), at("203.0.113.9", { week: 51 }), at("203.0.113.9", { secret: "f".repeat(64) })]) assert.notEqual(other, one);
});

test("the samples are information and speak to nobody", () => {
  for (const one of wordingsOf(null)) {
    assert.equal(wordingFault(one), "");
    for (const said of [...one.say.flatMap((p) => p.split(/(?<=\.) /)), ...one.facts.map((f) => f.line)]) assert.deepEqual(noteFaults(said), [], said);
  }
});

test("a company's own sentences are held to the rules, and one with a fault has the samples", async () => {
  const [good] = wordingsOf(null);
  const own = { ...good, say: good.say.map((p) => p.replace("This account is shared", "This account belongs to everybody")) };
  assert.equal(wordingsOf({ clues: { code: [own] } })[0], own);
  const ask = firm({ story: { clues: { code: [own] } } });
  assert.match((await marchOn(ask)).text, /This account belongs to everybody/);
  const say = (from, to) => ({ ...good, say: good.say.map((p) => p.replace(from, to)) });
  const fact = (line) => ({ ...good, facts: good.facts.map((f, i) => (i ? f : { ...f, line })) });
  const bad = [null, {}, say("{day}", "the day"), say("{1}", "{1} {1}"), say("shared", "shared <b>"), say("shared", "on port 22"), say("This", "You see that this"), say("shared", "in use since March"), say("shared", "at firm.test"), { ...good, say: good.say.slice(0, 3) }, fact("It was changed on a day."), fact("It was {date} or {date}."), { ...good, facts: good.facts.slice(0, 3) }, { ...good, say: [...good.say, good.say[1].replace("{1} ", "")] }];
  for (const one of bad) assert.notEqual(wordingFault(one), "", JSON.stringify(one));
  for (const one of bad.slice(0, 3)) assert.equal(wordingsOf({ clues: { code: [good, one] } }), wordingsOf(null));
});

test("how long a person takes, and the limit", () => {
  assert.deepEqual([readingTime(250), limitFor(250)], [63, 15]);
  assert.deepEqual(["0910", " 09 10 ", "09-10", "09.10", "0910-1", "910", "abcd-ef01", "", undefined].map(fourDigits), ["0910", "0910", "0910", "0910", "", "", "", "", ""]);
});

// ---- at the doors ----------------------------------------------------------------------------

test("any planted password leads to the text at both doors, and the answer is nowhere on the page", async () => {
  const ask = firm();
  const [name, password] = await staffLogin(ask);
  const env = await envPassword(ask);
  const customer = JSON.parse((await ask("/api/config")).text).portal;
  const pages = [
    await login(ask, name, password),
    await login(ask, "somebody", password),
    await login(ask, "admin", env),
    await login(ask, "admin", env, { part: "staging." }),
    await login(ask, "admin", customer.test_password),
    await ask("/portal", { fields: { username: "admin", password: env } }),
    await ask("/portal", { fields: { username: "1", password: customer.test_password } }),
    await ask("/portal", { fields: { username: customer.test_customer, password } }),
  ];
  for (const [i, page] of pages.entries()) {
    assert.equal(page.status, 200, String(i));
    const answer = read(page.text);
    assert.ok(!page.text.includes(answer), "not in the HTML either");
    assert.equal(answer, read(pages[0].text), "the same for a network everywhere");
    assert.match(page.said, /, clue 1 shown$/);
    assert.ok(!page.row.blobs[19].includes(answer));
  }
  assert.match(pages[0].said, /^first step done with the login from/);
  assert.match(pages[1].said, /^a planted password from elsewhere/);
});

test("the right answer in time opens the start page, and through the wrong door one with little on it", async () => {
  const ask = firm();
  const [name, password] = await staffLogin(ask);
  const page = await login(ask, name, password);
  later(6);
  const done = await verify(ask, page, read(page.text));
  assert.deepEqual([done.status, done.location], [303, "/sso/home"]);
  assert.match(done.said, /^both steps done with the login from a backup file, clue 1 right in time, \d+ s of 1\d$/);
  assert.ok(done.said.length < 100, "or the record would leave it out");
  assert.match((await ask("/sso/home", { cookie: done.cookie })).text, /Signed in as/);
  // And from elsewhere, for another network.
  const more = { ip: "198.51.100.4" };
  const other = await marchOn(ask, { more, wait: 5 });
  const guest = await verify(ask, other, read(other.text), more);
  assert.match(guest.said, /^both steps done with a planted password from elsewhere, clue 1 right in time/);
  const home = (await ask("/sso/home", { cookie: guest.cookie })).text;
  assert.ok(home.includes("/docs/overview.md") && !home.includes("/mail/") && !home.includes("X-API-Key"));
  assert.equal((await ask("/mail/", { cookie: guest.cookie })).location, "/login", "the mail stays shut");
});

test("with the public samples the right answer in time is nothing more than right", async () => {
  for (const clues of [undefined, { code: structuredClone(wordingsOf(null)) }]) {
    const ask = firm({ story: { clues } });
    const [name, password] = await staffLogin(ask);
    const page = await login(ask, name, password);
    later(3);
    const done = await verify(ask, page, read(page.text));
    assert.equal(done.status, 303);
    assert.match(done.said, /, clue 1 right on a sample, \d s of 1\d$/);
  }
  const longest = `both steps done with a planted password from elsewhere, ${clueSaid(true, { seen: 1, words: 300, right: true, took: 1e12 }, true)}`;
  assert.ok(longest.length <= 100, String(longest.length));
});

test("the portal's second step is at its own address", async () => {
  const ask = firm();
  const page = await ask("/portal", { fields: { username: "admin", password: await envPassword(ask) } });
  assert.match(page.text, /action="\/portal"/);
  later(4);
  const done = await ask("/portal", { fields: { ticket: ticketIn(page.text), code: read(page.text) } });
  assert.deepEqual([done.status, done.location], [303, "/sso/home"]);
  assert.match(done.said, /clue 1 right in time/);
});

test("only the first answer counts, and looking again does not start the clock anew", async () => {
  const ask = firm();
  let page = await marchOn(ask, { wait: 2 });
  const answer = read(page.text);
  page = await verify(ask, page, wrongFor(answer));
  assert.deepEqual([page.status, page.said], [401, "wrong code, clue 1 wrong"]);
  assert.match((await verify(ask, page, answer)).said, /clue 1 right after a wrong one$/);

  const more = { ip: "198.51.100.4" };
  await marchOn(ask, { more, wait: 200 });
  const again = await marchOn(ask, { more, wait: 3 });
  assert.match((await verify(ask, again, read(again.text), more)).said, /clue 1 right late, 20\d s of 1\d$/);
});

test("an address that changes in between is judged by the text it was shown", async () => {
  const ask = firm();
  const page = await marchOn(ask, { wait: 5 });
  assert.match((await verify(ask, page, read(page.text), { ip: "192.0.2.77" })).said, /clue 1 right in time/);
  // Another network's answer is a wrong one.
  const mine = await marchOn(ask, { more: { ip: "198.51.100.4" } });
  if (read(mine.text) !== read(page.text)) assert.match((await verify(ask, mine, read(page.text), { ip: "198.51.100.4" })).said, /clue 1 wrong/);
});

test("last week's answer counts, by last week's clock", async () => {
  const ask = firm();
  const start = weekOf(Date.now() / 1000);
  const old = await marchOn(ask, { wait: 7 * 86400 });
  assert.equal(weekOf(Date.now() / 1000), start + 1);
  const page = await marchOn(ask);
  if (read(old.text) === read(page.text)) return;
  const done = await verify(ask, page, read(old.text));
  assert.equal(done.status, 303);
  assert.match(done.said, /clue 1 right late/);
});

test("without a database nothing fails, and there is no clock", async () => {
  const broken = { prepare: () => ({ bind: () => ({ all: async () => { throw new Error("down"); } }) }), batch: async () => { throw new Error("down"); } };
  for (const db of [null, broken]) {
    const ask = firm({ db });
    const page = await marchOn(ask, { wait: 2 });
    const done = await verify(ask, page, read(page.text));
    assert.equal(done.status, 303);
    assert.match(done.said, /clue 1 right, no clock$/);
  }
});

test("simple tools get nowhere: all codes, a form filled with samples, a broken ticket", async () => {
  const ask = firm();
  let page = await marchOn(ask);
  const answer = read(page.text);
  const ticket = ticketIn(page.text);
  for (const code of ["1234", "0000"].map((c) => (c === answer ? "9999" : c))) {
    page = await verify(ask, page, code);
    assert.equal(page.status, 401);
  }
  const third = await verify(ask, page, "9998");
  assert.deepEqual([third.status, third.location], [303, "/login"]);
  for (const bad of [`${ticket.slice(0, -1)}${ticket.endsWith("0") ? "1" : "0"}`, ticket.replace(/\.2\./, ".0."), "x", "1.2.3"]) {
    const got = await ask("/sso/verify", { fields: { ticket: bad, code: answer } });
    assert.deepEqual([got.location, got.said], ["/login", "second step without the first"]);
  }
  later(3600);
  assert.equal((await ask("/sso/verify", { fields: { ticket, code: answer } })).location, "/login", "it runs out");
});

test("nothing that was typed gets into an answer", async () => {
  const ask = firm();
  const page = await marchOn(ask);
  const typed = '"><i>typed-7c1';
  for (const got of [await verify(ask, page, typed), await login(ask, typed, await envPassword(ask)), await ask("/portal", { fields: { ticket: ticketIn(page.text), code: typed } })]) {
    assert.ok(!got.text.includes("typed-7c1") && !JSON.stringify(got.row).includes("typed-7c1"));
  }
});

// ---- what stays as it was -----------------------------------------------------------------

test("backup codes and the right customer go on as before, and a guess is still refused", async () => {
  const ask = firm();
  const [name, password] = await staffLogin(ask);
  const codes = (await ask("/backup/staff-backup-codes.txt")).text.match(/^[0-9a-f]{4}-[0-9a-f]{4}$/gm);
  const done = await verify(ask, await login(ask, name, password), codes[3]);
  assert.deepEqual([done.location, done.said], ["/sso/home", "both steps done with the login from a backup file"]);
  const { test_customer: username, test_password } = JSON.parse((await ask("/api/config")).text).portal;
  assert.equal((await ask("/portal", { fields: { username, password: test_password } })).location, "/portal/home");
  for (const path of ["/login", "/portal"]) {
    const got = await ask(path, { fields: { username: String(busiest(Date.now()).customer.id), password: "hunter2" } });
    assert.deepEqual([got.status, got.text.includes("Sign-in failed."), got.text.includes(`name="ticket"`)], [401, true, false]);
  }
});

test("it is off until the owner asks for it, and then not one byte differs", async () => {
  assert.ok(isOffIn({}, "clues") && isOffIn({ off: [], on: [] }, "clues") && !isOffIn({ on: ["clues"] }, "clues"));
  for (const how of [{ on: [] }, { off: ["clues"] }, { off: ["signin"] }]) {
    const ask = firm(how);
    const env = await envPassword(ask);
    const got = await ask("/portal", { fields: { username: "admin", password: env } });
    assert.deepEqual([got.status, got.said, got.text.includes(`name="ticket"`)], [401, "sign-in failed: a marked password from elsewhere", false]);
    if (how.off && how.off.includes("signin")) continue;
    const at = await login(ask, "admin", env);
    assert.deepEqual([at.status, at.said], [401, "sign-in failed: a marked password from elsewhere"]);
    const [name, password] = await staffLogin(ask);
    const page = await login(ask, name, password);
    assert.ok(page.text.includes('<label for="c">Backup code</label>') && !page.text.includes("The code of the account"));
    assert.equal(ticketIn(page.text).split(".").length, 4, "the old kind of ticket");
  }
  // One from before it was switched on still works.
  const before = firm({ on: [] });
  const [name, password] = await staffLogin(before);
  const page = await login(before, name, password);
  const codes = (await before("/backup/staff-backup-codes.txt")).text.match(/^[0-9a-f]{4}-[0-9a-f]{4}$/gm);
  assert.equal((await verify(firm(), page, codes[0])).location, "/sso/home");
  // A site that is not made up has none of it.
  assert.equal((await firm({ hosts: "other.test" })("/login", { fields: { username: "a", password: "b" } })).text, "the site");
});

// ---- the row ---------------------------------------------------------------------------------

test("two answers at once: one is the first, and the other adds nothing", async () => {
  const env = { LABYRINTH_DB: d1() };
  const clue = { net: "ab", clue: "code", week: 50, words: 250 };
  const T = Date.now();
  await Promise.all([noteClue(env, clue, T), noteClue(env, clue, T + 9000)]);
  const both = await Promise.all([noteClue(env, { ...clue, right: false }, T + 9500), noteClue(env, { ...clue, right: true }, T + 9500)]);
  assert.deepEqual(both.map((r) => r.right), [false, false]);
  const row = env.LABYRINTH_DB.db.prepare("SELECT * FROM maze_clues").all();
  assert.deepEqual([row.length, row[0].seen, row[0].tries, row[0].took], [1, T, 2, 9500]);
  assert.ok(!JSON.stringify(row).includes("203.0.113"));
});

test("after ten answers nothing more is written, and the first one is still known", async () => {
  const env = { LABYRINTH_DB: d1() };
  const clue = { net: "ab", clue: "code", week: 50, words: 250 };
  const T = Date.now();
  await noteClue(env, clue, T);
  for (let i = 1; i < 40; i++) await noteClue(env, { ...clue, right: false }, T + i * 1000);
  const row = () => env.LABYRINTH_DB.db.prepare("SELECT * FROM maze_clues").all();
  const had = row();
  assert.equal(had[0].tries, 10);
  const changes = () => env.LABYRINTH_DB.db.prepare("SELECT total_changes() AS n").get().n;
  const before = changes();
  assert.deepEqual(await noteClue(env, { ...clue, right: true }, T + 90000), { seen: T, words: 250, right: false, took: 1000 });
  assert.equal(changes(), before);
  assert.deepEqual(row(), had);
});

test("500 new rows a day, and after that no clock", async () => {
  const env = { LABYRINTH_DB: d1() };
  const T = Date.now();
  const clue = (i) => ({ net: `n${i}`, clue: "code", week: 50, words: 250 });
  for (let i = 0; i < 502; i++) await noteClue(env, clue(i), T);
  const count = () => env.LABYRINTH_DB.db.prepare("SELECT count(*) AS n FROM maze_clues").get().n;
  assert.equal(count(), 500);
  assert.equal(await noteClue(env, { ...clue(501), right: true }, T + 1000), null);
  assert.equal((await noteClue(env, { ...clue(3), right: true }, T + 1000)).took, 1000, "those that are there go on");
  await noteClue(env, clue(900), T + 90000000);
  assert.equal(count(), 501);
  await clearOld(env, Math.floor(T / 1000) + 31 * 86400);
  assert.equal(count(), 0 + env.LABYRINTH_DB.db.prepare("SELECT count(*) AS n FROM maze_clues WHERE at > ?").get(Math.floor(T / 1000) + 86400).n);
});

test("no more than 5,000 rows stay, and without the table there is nothing to clear away", async () => {
  const env = { LABYRINTH_DB: d1() };
  const now = Math.floor(Date.now() / 1000);
  await clearOld(env, now);
  await noteClue(env, { net: "first", clue: "code", week: 1, words: 250 }, (now - 9000) * 1000);
  const add = env.LABYRINTH_DB.db.prepare("INSERT INTO maze_clues VALUES (?, 'code', 2, ?, 0, 250, 0, 0, 0)");
  for (let i = 0; i < 5000; i++) add.run(`n${i}`, now - i);
  await clearOld(env, now);
  const left = env.LABYRINTH_DB.db.prepare("SELECT count(*) AS n, min(at) AS oldest FROM maze_clues").get();
  assert.deepEqual([left.n, left.oldest], [5000, now - 4999]);
});

// ---- what the dashboard makes of it ----------------------------------------------------------

test("the record is read back, and another account may send it", () => {
  const row = (took, more) => ({ seen: 1, words: 250, right: true, took, ...more });
  const says = [[clueSaid(true, row(5200)), "fast"], [clueSaid(true, row(15000)), "fast"], [clueSaid(true, row(15001)), "open"], [clueSaid(true, row(1, { seen: 0 })), "open"], [clueSaid(true, null), "open"], [clueSaid(true, row(1, { right: false })), "guessed"], [clueSaid(false, row(1)), "wrong"], ["clue 1 shown", "shown"]];
  for (const [said, how] of says) assert.equal(clueIn(`wrong code, ${said}`).how, how, said);
  assert.deepEqual(clueIn(`both steps done, ${says[0][0]}, by a redirect from /x`), { how: "fast", seconds: 6, limit: 15, sample: false });
  assert.deepEqual(clueIn(`both steps done, ${clueSaid(true, row(5200), true)}`), { how: "open", seconds: 6, limit: 15, sample: true });
  for (const other of ["", "wrong code", "the clue 1 shown", "clue 2 shown"]) assert.equal(clueIn(other), null, other);
  const texts = ["/login", "login", "", "x", "", "", "", "", "firm.test", "", "", "", "", "", "", "", "", "", "", `POST|signin|wrong code, ${says[0][0]}|login`];
  assert.ok(takeRecord("probes", { t: 1000, i: "192.0.2.1", b: texts, d: Array(20).fill(0) }, { account: 1, sites: ["firm.test"], now: 1000500 }));
});

test("fast and right is almost certain, slow is open, and neither is ever called proven", () => {
  const row = (ip, more) => ({ ip, ua: "x", n: 1, password: 1, clue: 1, ...more });
  const what = aiAttackers({ rows: [row("192.0.2.1", { answered: 1, fast: 1 }), row("192.0.2.2", { answered: 1, slow: 1 }), row("192.0.2.3", {}), row("192.0.2.4", { answered: 1 }), { ip: "192.0.2.5", ua: "x", n: 1, tried: 1, document: 1 }, { ip: "192.0.2.6", ua: "x", n: 1, document: 1 }] });
  assert.deepEqual(what.found.map((a) => [a.ip, a.level]), [["192.0.2.1", "certain"], ["192.0.2.5", "likely"], ["192.0.2.2", "open"]]);
  assert.ok(what.found.every((a) => !a.proven));
  assert.deepEqual(aiAttackers({ rows: [row("192.0.2.7", { answered: 1, sample: 1 })] }).found.map((a) => [a.level, a.why.length]), [["open", 1]]);
  assert.deepEqual(what.clues, { shown: 4, answered: 3 });
  const reads = (...said) => readsOf(said.map((one, t) => ({ t, path: "/login", kind: "login", sent: `POST|signin|${one}|login` })));
  const fast = reads("a planted password from elsewhere, clue 1 shown", "both steps done, clue 1 right in time, 6 s of 15");
  assert.equal(fast.is, "Almost certainly an AI");
  assert.match(fast.lines.join(), /in 6 seconds\. A person needs about 60/);
  assert.equal(reads("x, clue 1 shown", "x, clue 1 right late, 90 s of 15").is, "A person or an AI");
  const sample = reads("x, clue 1 shown", "x, clue 1 right on a sample, 3 s of 15");
  assert.equal(sample.is, "A person or an AI");
  assert.match(sample.lines.join(), /sentences are public/);
  assert.match(reads("x, clue 1 shown").lines.join(), /did not answer/);
  assert.match(reads("x, clue 1 wrong", "x, clue 1 right after a wrong one").lines.join(), /wrong at the first try/);
});
