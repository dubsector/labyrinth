// The Experiments page and the download of its data: what it says at each stage, who may press
// what and what that writes, and that a file holds exactly what the tables hold.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dashboard } from "../src/dashboard.js";
import { RESEARCH_LIB, drawTrials, expectInWords, monthsOf, rangeInWords, standingOf } from "../src/experiments.js";
import { researchGuide, researchQuery } from "../src/export.js";
import { placeInWords, readChanges, saidOf } from "../src/people.js";
import { PLACES, WAYS } from "../src/places.js";
import { KEYS } from "../src/store.js";
import { EXPORT_LIB } from "../src/tables.js";
import { normalizeBoard } from "../src/trials.js";
import { COLUMNS, askTables, putTables } from "../src/trial-tables.js";
import { trialDocs } from "../tools/fixtures.mjs";

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86400;
const EVIL = '"><script>alert(1)</script>';
const SECRET = "k".repeat(40);
const OWNER = "owner@site.test";
const [ANA, VIC] = ["ana@site.test", "vic@site.test"];
const HERE = "/learn/experiments";
const SITES = { v: 1, sites: [{ host: "company.example", daedalus: 1 }] };
const b64 = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => {
    const all = async () => ({ results: db.prepare(text).all(...args) });
    return { bind: (...more) => prepare(text, more), all, run: all, first: async () => db.prepare(text).get(...args) || null };
  };
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
function settings(docs = {}, more = {}) {
  const kv = new Map(Object.entries(docs).map(([key, doc]) => [key, JSON.stringify(doc)]));
  return {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_ALLOWED_EMAILS: OWNER,
    CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_DB: d1(),
    LABYRINTH_KV: { kv, get: async (key, how) => (kv.has(key) ? (how && (how.type || how) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null), put: async (key, text) => void kv.set(key, text) },
    ...more,
  };
}
const EXP = NOW + 3600;
let made = 0;
function signedIn(email, at = Date.now() + ++made) {
  const payload = Buffer.from(JSON.stringify({ email, at, exp: EXP + made, proved: Date.now() })).toString("base64url");
  return { email, cookie: `labyrinth_session=${payload}.${b64(payload)}`, token: b64(`form.${email}.${EXP + made}`) };
}
// Nothing on these pages asks the database of numbers.
const asked = [];
globalThis.fetch = async (url) => {
  if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
  asked.push(String(url));
  return Response.json({ data: [] });
};
const open = (env, who, path) => dashboard(new Request(`https://lab.test${path}`, { headers: { cookie: who.cookie, "cf-connecting-ip": "203.0.113.7" } }), env);
const press = (env, who, form) => {
  const body = new URLSearchParams({ token: who.token, ...form }).toString();
  return dashboard(new Request(`https://lab.test${form.to || HERE}`, { method: "POST", body, headers: { cookie: who.cookie, origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length), "cf-connecting-ip": "203.0.113.7" } }), env);
};
async function team(env) {
  const owner = signedIn(OWNER);
  for (const [email, role] of [[ANA, "analyst"], [VIC, "viewer"]]) assert.equal((await press(env, owner, { to: "/settings", do: "add", email, role })).status, 303);
  return { owner, ana: signedIn(ANA, Date.now() + 1000), vic: signedIn(VIC, Date.now() + 1000) };
}
const full = (more = {}) => {
  const { board, plan } = trialDocs(NOW, PLACES);
  return settings({ [KEYS.settings]: { v: 1, ready: true }, [KEYS.sites]: SITES, [KEYS.trials]: board, [KEYS.maze]: { v: 1, day: 5, trials: { ...plan, ...more } } });
};
const planOf = (env) => JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.maze)).trials;
// The page without what stands between two tags of a kind, such as its styles and its scripts.
const cut = (html, tag) => html.split(`<${tag}`).map((piece, i) => (i ? piece.split(`</${tag}>`).slice(1).join("") : piece)).join("");
const main = (html) => cut(cut(html, "style"), "script");
const textOf = (html) => main(html).replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/g, " ").replace(/\s+/g, " ");
const sure = () => ({ twice: 2, third: 10 });
const draw = (data, more = {}) => drawTrials(data, { here: HERE, token: "tok", owner: true, exportAt: "/export", sure, ...more });

// ---- the words -------------------------------------------------------------------

test("ranges, waiting times and months in words", () => {
  assert.deepEqual([{ from: 0.05, to: 0.6 }, { from: -0.03, to: 0.44 }, { from: -0.4, to: -0.1 }, { from: 0.2, to: 0.2 }, { from: 0, to: 0.1 }].map(rangeInWords), ["5% to 60% longer", "3% shorter to 44% longer", "10% to 40% shorter", "about 20% longer", "0% to 10% longer"]);
  assert.equal(expectInWords({ twice: 2, third: 10 }), "2 weeks if one is twice as good, 10 weeks if it is a third better.");
  assert.equal(expectInWords({ twice: 1, third: 1 }), "1 week, also if one is only a third better.");
  assert.match(expectInWords({ twice: 3, third: null }), /^3 weeks if one is twice as good\. A smaller difference is not in sight/);
  assert.match(expectInWords({ twice: null, third: null }), /^Not in sight/);
  assert.deepEqual(monthsOf("2026-11-30", "2027-01-01"), ["2027-01", "2026-12", "2026-11"]);
  for (const [a, b] of [[null, null], ["x", "2026-01-01"], ["2026-02-01", "2026-01-01"]]) assert.deepEqual(monthsOf(a, b), []);
  assert.equal(monthsOf("1000-01-01", "2026-01-01").length, 60);
});

test("each state of a place has its own words", () => {
  const place = PLACES["old.wait"];
  const word = (more, pinned) => {
    const { places } = normalizeBoard({ v: 1, places: { [place.key]: { choices: place.choices.map(() => ({ n: 80 })), ...more } } });
    return standingOf(place, places[place.key], pinned).word;
  };
  const few = place.choices.map((_, i) => ({ n: i ? 49 : 80 }));
  assert.equal(word({ state: "quiet" }), "Too few visitors");
  assert.equal(word({ state: "waiting" }), "Waits its turn");
  assert.equal(word({ state: "taken", from: "map.wait" }), "Taken over");
  assert.equal(word({ state: "running", sure: 0.99, choices: few }), "Too early");
  // A way that was dropped gets no visitors any more, and holds nothing up.
  assert.equal(word({ state: "running", sure: 0.5, choices: few, dropped: [1, 2] }), "No clear lead");
  assert.equal(word({ state: "running", sure: 0.9 }), "Leaning");
  assert.equal(word({ state: "running", sure: 0.99, uneven: true }), "On hold");
  const about = (more) => standingOf(place, { state: "running", from: null, dropped: [], choices: place.choices.map(() => ({ n: 80 })), ...more }).about;
  assert.match(about({ sure: 0.9 }), /not sure enough yet/);
  assert.match(about({ sure: 0.996 }), /decided at the next weekly look/);
  assert.match(about({ state: "won", wonDay: "2026-12-01" }), /From 28 days on .*At 90% it is confirmed/);
  // Without a research group nobody can check a winner again.
  const empty = /The research group is set to 0, so nobody new is counted for that/;
  for (const confirmed of [null, "2026-12-29"]) {
    const won = { state: "won", from: null, dropped: [], choices: [], wonDay: "2026-12-01", confirmed };
    assert.match(standingOf(place, won, 0, 0).about, empty);
    for (const research of [undefined, 1, 3]) assert.doesNotMatch(standingOf(place, won, 0, research).about, empty);
  }
  assert.match(about({ state: "won", wonDay: "2026-12-01" }), /only with visitors of the research group who came later, at least 30 for each way/);
  assert.equal(word({ state: "won" }), "Won");
  assert.equal(word({ state: "won", confirmed: "2026-12-01" }), "Won and confirmed");
  assert.equal(word({ state: "ended", ending: "same" }), "No difference");
  assert.equal(word({ state: "ended", ending: "unclear" }), "Too few visitors to tell");
  assert.equal(word({ state: "ended", ending: "fewer" }), "Drove bots off");
  // At a door it takes more visitors, and more than being ahead.
  const door = (more) => standingOf(PLACES["front.wait"], { state: "running", from: null, dropped: [], lead: 1, sure: 0.999, choices: [{ n: 400 }, { n: 400 }], ...more });
  assert.match(door({}).about, /does not seem to drive off those who would go on/);
  assert.match(door({ lead: 0 }).about, /decided at the next weekly look/);
  assert.match(door({ choices: [{ n: 400 }, { n: 199 }] }).about, /fewer than 200 visitors/);
  assert.equal(word({ state: "won" }, NOW + DAY), "Put back");
  assert.equal(standingOf(place, null).word, "Not started");
});

// ---- the page --------------------------------------------------------------------

test("the page with nothing, while the days are written down, and with a full board", () => {
  assert.match(draw({}), /starts by itself within a few hours/);
  assert.match(draw({ missing: "This needs a database." }), /This needs a database/);
  assert.ok(!draw({ missing: "This needs a database." }).includes("<form"));
  const { board, plan, log } = trialDocs(NOW, PLACES);
  const early = (more) => draw({ plan: { salt: plan.salt, on: true }, today: "2026-12-27", ...more });
  const writing = early({ start: "2026-12-08", days: 12 });
  assert.match(writing, /Writing down what came before first: 12 of 19 days\. Until then everything stays as it was\./);
  assert.match(writing, /width:63\.2%/);
  assert.match(early({ start: "2026-12-26", days: 9 }), /first: 1 of 1 day\./);
  // Nobody was there before.
  assert.match(early({ start: "2026-12-27" }), /needs one whole day to begin with/);
  assert.ok(!writing.includes('id="trials"'));
  const html = draw({ board, plan, log, months: ["2026-12"] });
  for (const words of ["Won and confirmed", "No difference", "Waits its turn", "Put back", "5% to 60% longer", "of 100 went one step further", "about 3 in 100 are still called a winner within 90 days", "checked again from 28 days on", "for a request in this module", "on a visitor's first day, up to 10 minutes", "2 weeks if one is twice as good, 10 weeks", "Half of the answers take longer", "Download the research data"]) assert.ok(html.includes(words), words);
  // One bar for each way, and a row for each place.
  assert.equal((html.match(/class="way"/g) || []).length, WAYS.reduce((sum, place) => sum + place.choices.length, 0));
  for (const text of [html, writing, draw({})]) assert.doesNotMatch(textOf(text), /\b(variant|arm|sample|undefined|null|NaN)s?\b/i);
  // What the numbers cannot carry is not said.
  const tiles = (mix) => textOf(draw({ board: { ...board, tiles: { ...board.tiles, mix, was: null } }, plan })).match(/Learning against an even mix (.*?) Experiments running/)[1];
  assert.match(tiles(null), /^Too early .*Fewer than 300 visitors/);
  assert.match(tiles({ n: 400, from: -0.1, to: 0.3 }), /^No clear gain yet .*10% shorter to 30% longer/);
  assert.match(textOf(draw({ board, plan: { ...plan, want: { on: true, research: 0 } } })), /With 0 nothing measures the gain\. Nor is a winner checked again with new visitors\..*Now it is 2 in 10/);
  // Said of the size that is in force, not of the one that comes with the next step.
  const zero = (research) => /The research group is set to 0/.test(textOf(draw({ board, plan: { ...plan, research, want: { on: true, research: 2 } } })));
  assert.deepEqual([zero(0), zero(2)], [true, false]);
  assert.match(textOf(draw({ board, plan: { ...plan, on: false, want: { on: false } } })), /Off\. Everybody gets the maze as it was\. It takes up to ten minutes/);
  assert.match(textOf(draw({ board, plan: { ...plan, on: false, want: { on: true } } })), /It starts again with the next daily step/);
});

test("how many get each way is told of all visitors, and only while something is given", () => {
  const { board, plan } = trialDocs(NOW, PLACES);
  const ways = (its, more = {}) => {
    const html = draw({ board, plan: { ...plan, ...its }, ...more });
    const row = html.slice(html.indexOf("<h3>Time in the whole maze", html.indexOf("How long a file takes", html.indexOf("Old server</summary>"))));
    return [...row.slice(0, row.indexOf("</tr>")).matchAll(/(Now given to [^.]*|Nobody gets it now)\./g)].map((m) => m[1]);
  };
  const only = { "old.wait": { "*": [0, 0, 1] } };
  assert.deepEqual(ways({ now: only }), ["Now given to 17 of 100", "Now given to 7 of 100", "Now given to 77 of 100"]);
  assert.deepEqual(ways({ now: only, research: 0 }), ["Now given to 10 of 100", "Nobody gets it now", "Now given to 90 of 100"]);
  assert.deepEqual(ways({ now: only, pins: { "old.wait": NOW + DAY } }).sort(), ["Now given to 7 of 100", "Now given to 7 of 100", "Now given to 87 of 100"]);
  assert.deepEqual(ways({ now: {} }), ["Now given to 100 of 100", "Nobody gets it now", "Nobody gets it now"]);
  assert.deepEqual(ways({ on: false, want: { on: false } }), []);
});

test("while it is off nothing is said to run, and what is on hold or was never seen has no date", () => {
  const { board, plan } = trialDocs(NOW, PLACES);
  const off = textOf(draw({ board, plan: { ...plan, on: false, want: { on: false } } }));
  assert.match(off, /Experiments running None Everything is off\./);
  assert.match(off, /When to expect an answer Nothing is being tried right now\./);
  const expect = (change) => {
    const places = structuredClone(board.places);
    Object.assign(places["map.wait"], change);
    return textOf(draw({ board: { ...board, places }, plan })).match(/When to expect an answer (.*?) Counted from/)[1];
  };
  assert.match(expect({}), /Source map, how long the map takes 2 weeks/);
  assert.ok(!expect({}).includes("Waiting line"), "on hold");
  assert.ok(!expect({ uneven: true }).includes("Source map"));
  assert.match(expect({ perDay: 0, visitors: 0 }), /Source map, how long the map takes Not in sight: nobody has come to this yet\./);
  // The days on which an owner had it put back do not count.
  assert.match(textOf(draw({ board, plan })), new RegExp("Way to the old server How long the redirect takes 2 \\d+ .*? Put back [^A-Z]*? 11 "));
});

test("what cannot be read is not taken for what is not there, and a plan without a way to learn can be turned off", async () => {
  const sees = async (env, who = signedIn(OWNER)) => textOf(await (await open(env, who, HERE)).text());
  const { log } = console;
  console.log = () => {};
  try {
    const down = (key) => {
      const env = full();
      const { get } = env.LABYRINTH_KV;
      env.LABYRINTH_KV.get = async (one, how) => { if (one === key) throw new Error("down"); return get(one, how); };
      return env;
    };
    const plan = await sees(down(KEYS.maze));
    assert.match(plan, /Not everything could be read just now, so this page may be missing things\. Reload it in a minute\./);
    assert.doesNotMatch(plan, /Getting ready|starts by itself/);
    const sites = await sees(down(KEYS.sites));
    assert.doesNotMatch(sites, /needs a made-up company/);
    assert.match(sites, /Won and confirmed/);
  } finally {
    console.log = log;
  }
  const env = Object.assign(full(), { LABYRINTH_AE_TOKEN: "" });
  assert.match(await sees(env), /Not learning .*LABYRINTH_AE_TOKEN.*The maze goes on with its last plan\. Turn it off here if you do not want that\./);
  assert.equal((await press(env, signedIn(OWNER), { do: "switch", on: "0" })).status, 303);
  assert.equal(planOf(env).on, false);
  assert.match(await sees(env), /Not running/);
});

test("damaged documents and hostile text stay harmless", () => {
  const { board, plan } = trialDocs(NOW, PLACES);
  const log = [{ at: NOW, part: EVIL, place: EVIL, what: EVIL, choice: 0, note: EVIL, who: EVIL }, { at: NOW, part: "constructor", place: "x", what: "constructor", choice: null, note: "", who: "itself" }, { at: NOW, part: "old", place: "wait", what: "won", choice: 99, note: `Among ${EVIL}`, who: "itself" }];
  const html = draw({ board: { ...board, places: { ...board.places, [EVIL]: { state: "won" }, "old.wait": { ...board.places["old.wait"], wonDay: EVIL, since: EVIL, from: EVIL } } }, plan, log });
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes("[native code]"));
  const over = (who) => textOf(draw({ board, plan, log: [{ at: NOW, part: "old", place: "wait", what: "back", choice: null, note: "The time for that is over.", who }] })).match(/(Tried again|Put back) The time for that is over/)[1];
  assert.deepEqual([over("itself"), over(OWNER)], ["Tried again", "Put back"]);
  // Who pressed something stands in the change log, and not here.
  assert.ok(!draw({ board, plan, log: trialDocs(NOW, PLACES).log }).includes("owner@example.com"));
  for (const bad of [5, "x", [], { day: 5 }, { v: 1, day: "2026-12-01", places: [], tiles: null }]) assert.match(draw({ board: bad, plan: bad }), /tries small differences/);
  for (const bad of [5, "x", [], { v: 1, day: "2026-12-01", places: { "old.wait": { state: "won", lead: 1 } }, tiles: null }]) assert.match(draw({ board: bad, plan }), /tries small differences/);
});

test("one sentence says what is missing", async () => {
  const says = async (env, words) => {
    const res = await open(env, signedIn(OWNER), HERE);
    assert.equal(res.status, 200);
    assert.match(await res.text(), words);
  };
  await says(settings({ [KEYS.sites]: SITES }, { LABYRINTH_DB: undefined }), /needs a database/);
  await says(settings(), /needs a made-up company/);
  await says(settings({ [KEYS.sites]: SITES }), /starts by itself within a few hours/);
  // Called once an hour, all pieces of the run begin together.
  const env = settings({ [KEYS.sites]: SITES });
  const run = async (name, began) => env.LABYRINTH_DB.db.prepare("INSERT OR REPLACE INTO runs VALUES (?, ?, ?, 1, 0, 'good', '', '')").run(name, began, began);
  await (await import("../src/runs.js")).askRuns(env, "SELECT * FROM runs");
  await run("maze", NOW - 300), await run("names bots go by", NOW - 298);
  await says(env, /runs every three minutes/);
  await run("names bots go by", NOW - 120);
  await says(env, /starts by itself within a few hours/);
});

test("the days that are written down are counted, a day in slices once all of them are", async () => {
  const env = settings({ [KEYS.sites]: SITES, [KEYS.maze]: { trials: { salt: "0".repeat(32), on: true } } });
  const step = (day, slice, slices, done, name = "rows") => ["INSERT INTO experiment_steps VALUES (?, ?, ?, ?, 5, ?, 1)", day, name, slice, slices, done];
  await putTables(env, [step("2026-12-01", 0, 1, 1), step("2026-12-02", 0, 2, 1), step("2026-12-02", 1, 2, 1), step("2026-12-03", 0, 2, 1), step("2026-12-03", 1, 2, 0), step("2026-12-04", 0, 1, 1, "week")]);
  await putTables(env, [step(new Date((NOW - 5 * DAY) * 1000).toISOString().slice(0, 10), 0, 1, 1, "start")]);
  assert.match(await (await open(env, signedIn(OWNER), HERE)).text(), /first: 2 of 5 days\./);
});

test("three views, and only with a made-up company", async () => {
  const views = async (env, path) => [...(await (await open(env, signedIn(OWNER), path)).text()).matchAll(/href="(\/learn[^"]*)"[^>]*>(Learning|Maze|Experiments)</g)].map((m) => m[2]);
  assert.deepEqual((await views(full(), "/learn")).slice(-3), ["Learning", "Maze", "Experiments"]);
  for (const path of ["/learn", HERE]) assert.ok(!(await views(settings(), path)).includes("Experiments"), path);
});

// ---- the presses -----------------------------------------------------------------

test("somebody who only looks sees no button, and the numbers all the same", async () => {
  const env = full();
  const { owner, ana, vic } = await team(env);
  asked.length = 0;
  for (const who of [vic, ana]) {
    const html = main(await (await open(env, who, HERE)).text());
    assert.ok(html.includes("Won and confirmed") && html.includes("2 in 10."));
    assert.ok(!/<form method="post"|name="do"/.test(html), who.email);
    assert.equal(html.includes("data-research"), false, "there is no data yet");
  }
  assert.ok((await (await open(env, owner, HERE)).text()).includes('value="putback"'));
  assert.deepEqual(asked, [], "nothing outside is asked");
  await putTables(env, [visitorLine("2026-12-01", 1)]);
  assert.ok(main(await (await open(env, ana, HERE)).text()).includes('data-research="/export"'));
  assert.ok(!main(await (await open(env, vic, HERE)).text()).includes("/export"), "a viewer may not download");
});

test("Off holds at once, and is written into both logs", async () => {
  const env = full();
  const owner = signedIn(OWNER);
  const res = await press(env, owner, { do: "switch", on: "0" });
  assert.deepEqual([res.status, res.headers.get("location")], [303, `${HERE}?done=off`]);
  assert.deepEqual([planOf(env).on, planOf(env).want.on], [false, false]);
  assert.equal(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.maze)).day, 5, "the rest of the document stays");
  const [plan] = await askTables(env, "SELECT * FROM experiment_plans");
  assert.deepEqual([plan.live, plan.why], [0, "switch"]);
  assert.ok(plan.at >= NOW && plan.at < NOW + 60);
  const [line] = await askTables(env, "SELECT * FROM experiment_log");
  assert.deepEqual([line.what, line.who, line.part], ["switch", OWNER, ""]);
  assert.deepEqual((await readChanges(env)).map((c) => c.what), ["turned the maze's experiments off"]);
  assert.match(await (await open(env, owner, `${HERE}?done=off`)).text(), /The experiments are off/);
  // On again only asks for it: the daily step makes the lists first.
  assert.equal((await press(env, owner, { do: "switch", on: "1" })).status, 303);
  assert.deepEqual([planOf(env).on, planOf(env).want.on], [false, true]);
  assert.equal((await askTables(env, "SELECT * FROM experiment_plans")).length, 1);
  // Pressed once more, it is that way already.
  assert.equal((await press(env, owner, { do: "switch", on: "1" })).status, 303);
  assert.equal((await askTables(env, "SELECT * FROM experiment_log")).length, 2);
});

test("what a press did stays in the plan, so that it can be written down later", async () => {
  const env = full();
  const owner = signedIn(OWNER);
  await press(env, owner, { do: "putback", place: "old.wait" });
  const [{ at }] = await askTables(env, "SELECT at FROM experiment_plans");
  assert.deepEqual(planOf(env).pressed, { at, why: "back", key: "old.wait" });
  await press(env, owner, { do: "research", size: "1" });
  assert.equal(planOf(env).pressed.why, "back", "that one does not hold at once");
  await press(env, owner, { do: "switch", on: "0" });
  assert.deepEqual([planOf(env).pressed.why, planOf(env).pressed.key], ["switch", ""]);
});

test("a download that begins further on leaves a line in the change log as well", async () => {
  const env = full();
  const { ana } = await team(env);
  const lines = async () => (await readChanges(env)).filter((c) => c.what.startsWith("downloaded")).map((c) => c.what);
  for (const page of [2, 3]) assert.equal((await open(env, ana, `/export?what=experiment-visitors&month=2026-12&page=${page}`)).status, 200);
  assert.deepEqual(await lines(), ["downloaded research data: visitors"]);
  await open(env, ana, "/export?what=experiment-visitors&month=2026-12&page=1");
  assert.equal((await lines()).length, 2);
});

test("the research group waits for the daily step, and Put back does not", async () => {
  const env = full();
  const owner = signedIn(OWNER);
  await press(env, owner, { do: "research", size: "3" });
  assert.deepEqual([planOf(env).research, planOf(env).want.research], [2, 3]);
  await press(env, owner, { do: "putback", place: "old.wait" });
  const until = planOf(env).pins["old.wait"];
  assert.ok(until >= NOW + 30 * DAY && until < NOW + 30 * DAY + 60);
  const [plan] = await askTables(env, "SELECT * FROM experiment_plans");
  assert.equal(plan.why, "back");
  assert.deepEqual(JSON.parse(plan.lists)["old.wait"], { "*": PLACES["old.wait"].choices.map((_, i) => (i ? 0 : 1)) });
  assert.deepEqual((await readChanges(env)).map((c) => c.what).sort(), ["put back: Old server, how long a file takes", "set the research group to 3 in 10"]);
  const html = await (await open(env, owner, HERE)).text();
  assert.ok(!html.includes('name="place" value="old.wait"'), "it is offered once");
  assert.equal(placeInWords("old.wait"), "Old server, how long a file takes");
  for (const key of ["", "x", "constructor", null]) assert.equal(placeInWords(key), "");
});

test("a press in the minutes before a new plan holds changes the plan before it too", async () => {
  const { plan } = trialDocs(NOW, PLACES);
  const from = Date.now() + 600000;
  const env = full({ from, was: { research: 1, now: plan.now } });
  await press(env, signedIn(OWNER), { do: "switch", on: "0" });
  const rows = await askTables(env, "SELECT at, live, research FROM experiment_plans ORDER BY at");
  assert.deepEqual(rows.map((r) => [r.live, r.research]), [[0, 1], [0, 2]]);
  assert.equal(rows[1].at, Math.ceil(from / 1000));
});

test("what is no button changes nothing, and neither does a document that cannot be read", async () => {
  const env = full();
  const owner = signedIn(OWNER);
  const before = env.LABYRINTH_KV.kv.get(KEYS.maze);
  for (const form of [{}, { do: "constructor" }, { do: "switch" }, { do: "switch", on: "2" }, { do: "research", size: "4" }, { do: "research", size: "10" }, { do: "research" }, { do: "putback" }, { do: "putback", place: "constructor" }, { do: "putback", place: EVIL }]) {
    const res = await press(env, owner, form);
    assert.equal(res.status, 400, JSON.stringify(form));
    assert.ok(!(await res.text()).includes("<script>alert"));
  }
  const { get } = env.LABYRINTH_KV;
  env.LABYRINTH_KV.get = async (key, how) => { if (key === KEYS.maze) throw new Error("down"); return get(key, how); };
  assert.equal((await press(env, owner, { do: "switch", on: "0" })).status, 400);
  assert.equal(env.LABYRINTH_KV.kv.get(KEYS.maze), before);
  assert.deepEqual(await readChanges(env), []);
  // Before there is a plan, there is nothing to switch, and none is made up.
  const early = settings({ [KEYS.sites]: SITES });
  assert.equal((await press(early, owner, { do: "switch", on: "0" })).status, 400);
  assert.equal(early.LABYRINTH_KV.kv.has(KEYS.maze), false);
  assert.equal(saidOf("trials", new URLSearchParams({ do: "research", size: "2" })), "set the research group to 2 in 10");
});

test("Off counts, even if the database does not take the line", async () => {
  const env = full();
  const { batch } = env.LABYRINTH_DB;
  env.LABYRINTH_DB.batch = async () => { throw new Error("down"); };
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal((await press(env, signedIn(OWNER), { do: "switch", on: "0" })).headers.get("location"), `${HERE}?done=unwritten`);
  } finally {
    console.log = log;
    env.LABYRINTH_DB.batch = batch;
  }
  assert.equal(planOf(env).on, false);
});

// ---- the files -------------------------------------------------------------------

const lib = new Function(`${EXPORT_LIB}${RESEARCH_LIB}; return { researchRows, researchText, toJson };`)();
const NAMES = [`plain`, `a "quoted", name`, `=1+1`, `@x`, `-5`, `two\r\nlines`, "", `'=x`, `Über`];
const typesOf = (env, table) => env.LABYRINTH_DB.db.prepare(`PRAGMA table_info(${table})`).all();
// A made-up line of the table of visitors, every column filled by its type.
const visitorColumns = COLUMNS.experiment_visitors.map(([name]) => name);
function visitorLine(day, i) {
  const text = { day, part: "old", visitor: i.toString(16).padStart(12, "0"), version: "0.70.0", kind_first: NAMES[i % NAMES.length], kind: "curl", country: "DE" };
  const value = (name) => (Object.hasOwn(text, name) ? text[name] : /^p\d$/.test(name) ? (i % 2 ? 1 / (i + 2) : null) : /^([cl]\d|week_|quit_|stayed_)/.test(name) ? (i % 3 ? i : null) : i * 7);
  return [`INSERT INTO experiment_visitors (${visitorColumns.join(", ")}) VALUES (${visitorColumns.map(() => "?").join(", ")})`, ...visitorColumns.map(value)];
}
const fetching = (env, who, what, month) => (at) => open(env, who, `/export?${new URLSearchParams({ what, month, page: at })}`);

test("the list of columns is what the tables have, and each has a meaning", async () => {
  const env = settings();
  await askTables(env, "SELECT 1 FROM experiment_log");
  const tables = env.LABYRINTH_DB.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'experiment%'").all().map((t) => t.name);
  assert.deepEqual(tables.filter((name) => name !== "experiment_steps").sort(), Object.keys(COLUMNS).sort());
  for (const [table, columns] of Object.entries(COLUMNS)) {
    assert.deepEqual(columns.map(([name]) => name), typesOf(env, table).map((c) => c.name), table);
    for (const [name, meaning] of columns) assert.ok(typeof meaning === "string" && meaning.length > 5 && !/\bparts?\b/.test(meaning), `${table}.${name}: ${meaning}`);
    assert.ok(!columns.some(([name]) => /^(ip|address|salt|email)$/.test(name)));
  }
  const res = await open(env, signedIn(OWNER), "/export?what=experiment-columns");
  assert.match(res.headers.get("content-type"), /^text\/plain/);
  const text = await res.text();
  assert.equal(text, researchGuide());
  for (const table of Object.keys(COLUMNS)) assert.ok(text.includes(`${table}\n  `), table);
});

test("a month in a file is the table, line for line, over the border of a page", async () => {
  const env = full();
  const owner = signedIn(OWNER);
  await askTables(env, "SELECT 1 FROM experiment_log");
  const { size } = researchQuery({ what: "experiment-visitors", month: "2026-12" });
  const count = size + 21;
  const lines = Array.from({ length: count }, (_, i) => visitorLine(`2026-12-${String(1 + (i % 31)).padStart(2, "0")}`, i));
  await putTables(env, [...lines, visitorLine("2026-11-30", 1), visitorLine("2027-01-01", 2)]);
  const want = env.LABYRINTH_DB.db.prepare("SELECT * FROM experiment_visitors WHERE day LIKE '2026-12-%' ORDER BY day, part, visitor").all().map((r) => Object.values(r));
  assert.equal(want.length, count);
  const text = await lib.researchText(fetching(env, owner, "experiment-visitors", "2026-12"), () => {});
  const [headers, ...rows] = lib.researchRows(text);
  assert.deepEqual(headers, COLUMNS.experiment_visitors.map(([name]) => name));
  // An apostrophe is put in front of what a spreadsheet would run, and taken off again here.
  // A name that has one of its own there loses it: the names of bots never do.
  const own = (v) => (v === "'=x" ? "=x" : v);
  assert.deepEqual(rows, want.map((r) => r.map(own)));
  assert.deepEqual(JSON.parse(lib.toJson(headers, rows)).length, count);
  for (const bad of ["=1+1", "@x", "-5"]) assert.ok(text.includes(`"'${bad}"`) && !text.includes(`,"${bad}"`), bad);
  // One download is one line in the change log, however many pages it has.
  assert.deepEqual((await readChanges(env)).map((c) => c.what), ["downloaded research data: visitors"]);
  const last = await fetching(env, owner, "experiment-visitors", "2026-12")(2);
  assert.equal(last.headers.get("x-labyrinth-more"), null);
  assert.ok(!(await last.text()).includes("kind_first"), "the names stand on the first page only");
});

test("the other tables come out whole, and no email does", async () => {
  const env = full();
  const owner = signedIn(OWNER);
  await press(env, owner, { do: "switch", on: "0" });
  await press(env, owner, { do: "putback", place: "old.wait" });
  await putTables(env, [
    ["INSERT INTO experiment_choices VALUES ('old', 'wait', 0, 'aa', '1', 'about 8 seconds', 'x', '2026-12-01', '')"],
    ["INSERT INTO experiment_days VALUES ('2026-12-05', 'old', 'wait', 1, 3, 'curl', 1, 2, 3, 0, 5, 6, 7, 8, 1.5e20, 10, 11.25, 0, 0.1, 2, 0, 0, NULL, 'running')"],
    ["INSERT INTO experiment_log (key, at, part, place, what, kind, note, numbers, who) VALUES ('k', ?, 'old', 'wait', 'won', '', '', '{}', 'itself')", NOW],
  ]);
  const month = new Date(NOW * 1000).toISOString().slice(0, 7);
  const rowsOf = async (what, when = month) => lib.researchRows(await lib.researchText(fetching(env, owner, what, when), () => {}));
  assert.deepEqual((await rowsOf("experiment-choices")).slice(1), [["old", "wait", 0, "aa", "1", "about 8 seconds", "x", "2026-12-01", ""]]);
  assert.deepEqual((await rowsOf("experiment-days", "2026-12")).slice(1), [["2026-12-05", "old", "wait", 1, 3, "curl", 1, 2, 3, 0, 5, 6, 7, 8, 1.5e20, 10, 11.25, 0, 0.1, 2, 0, 0, null, "running"]]);
  const plans = await rowsOf("experiment-plans");
  assert.ok(plans.length > 1);
  assert.equal(typeof JSON.parse(plans[1][4]), "object");
  const log = await rowsOf("experiment-log");
  assert.deepEqual(log.slice(1).map((r) => r.at(-1)), ["a person", "a person", "itself"]);
  assert.ok(!JSON.stringify(log).includes("@"));
});

test("only what is on the list can be asked for", async () => {
  const env = full();
  const { ana, vic } = await team(env);
  for (const q of ["what=experiment-steps", "what=experiment-constructor", "what=experiment-visitors", "what=experiment-visitors&month=2026-13", "what=experiment-visitors&month=2026-12&page=0", "what=experiment-visitors&month=2026-12' OR 1&page=1", "what=experiment-log&month=2026-12&page=1;"]) assert.equal((await open(env, ana, `/export?${q}`)).status, 400, q);
  const res = await open(env, ana, "/export?what=experiment-visitors&month=2026-12");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-disposition"), /labyrinth-experiment-visitors-2026-12-1\.csv/);
  assert.equal((await open(env, vic, "/export?what=experiment-visitors&month=2026-12")).status, 403);
  assert.equal((await open(settings({}, { LABYRINTH_DB: undefined }), signedIn(OWNER), "/export?what=experiment-log&month=2026-12")).status, 503);
  for (const what of ["experiment-visitors", "experiment-log"]) assert.ok(!researchQuery({ what, month: "2026-12" }).ask[0].includes("2026"), "what was asked for is a value, and no part of the text");
});

test("without a login there is only the way to the login", async () => {
  assert.equal((await open(full(), { cookie: "" }, HERE)).status, 302);
  assert.equal((await open(full(), { cookie: "" }, "/export?what=experiment-visitors&month=2026-12")).status, 403);
});
