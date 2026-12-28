// The lines that Claude writes and its weekly note, as the owner sees them: what the page says at each stage, that nothing in them can do
// anything on it, what "Take out" and "Off" leave behind, and which files hold a line that bots get now.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dashboard } from "../src/dashboard.js";
import { drawTrials } from "../src/experiments.js";
import { readChanges } from "../src/people.js";
import { PLACES } from "../src/places.js";
import { KEYS } from "../src/store.js";
import { againstInWords, comparedOf, figuresOf, lineStanding, noteAsText, noteOf, readTexts, weekInWords } from "../src/text-page.js";
import { askTables, putTables } from "../src/trial-tables.js";
import { normalizeBoard, normalizePlan } from "../src/trials.js";
import { noteRows, textRows, textsRead, trialDocs } from "../tools/fixtures.mjs";
import { pageWords } from "./page-words.mjs";

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86400;
const EVIL = '"><img src=x onerror=alert(1)></a><script>alert(1)</script> https://evil.example/x';
const SECRET = "k".repeat(40);
const OWNER = "owner@site.test";
const ANA = "ana@site.test";
const HERE = "/learn/experiments";
const b64 = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");
const dayOf = (back) => new Date((NOW - back * DAY) * 1000).toISOString().slice(0, 10);

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => {
    const all = async () => ({ results: db.prepare(text).all(...args) });
    return { bind: (...more) => prepare(text, more), all, run: all };
  };
  return { db, prepare, batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
const { board, plan } = trialDocs(NOW, PLACES);
function settings(more = {}, trials = plan) {
  const docs = { [KEYS.settings]: { v: 1, ready: true }, [KEYS.sites]: { v: 1, sites: [{ host: "company.example", daedalus: 1 }] }, [KEYS.trials]: board, [KEYS.maze]: { v: 1, day: 5, trials }, [KEYS.outside]: { v: 1, texts: true, note: true } };
  const kv = new Map(Object.entries(docs).map(([key, doc]) => [key, JSON.stringify(doc)]));
  return {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_PATH: "/", OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_ALLOWED_EMAILS: OWNER,
    CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_CLAUDE_KEY: "claude-key-value", LABYRINTH_DB: d1(),
    LABYRINTH_KV: { kv, get: async (key, how) => (kv.has(key) ? (how && (how.type || how) === "json" ? JSON.parse(kv.get(key)) : kv.get(key)) : null), put: async (key, text) => void kv.set(key, text) },
    ...more,
  };
}
const EXP = NOW + 3600;
let made = 0;
function signedIn(email, at = Date.now() + ++made) {
  const payload = Buffer.from(JSON.stringify({ email, at, exp: EXP + made, proved: Date.now() })).toString("base64url");
  return { cookie: `labyrinth_session=${payload}.${b64(payload)}`, token: b64(`form.${email}.${EXP + made}`) };
}
// Nothing here may ask anybody but the one who signs people in.
const asked = [];
globalThis.fetch = async (url) => {
  if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
  asked.push(String(url));
  return Response.json({ data: [] });
};
const open = (env, who, path = HERE) => dashboard(new Request(`https://lab.test${path}`, { headers: { cookie: who.cookie, "cf-connecting-ip": "203.0.113.7" } }), env);
const press = (env, who, form, to = HERE) => {
  const body = new URLSearchParams({ token: who.token, ...form }).toString();
  return dashboard(new Request(`https://lab.test${to}`, { method: "POST", body, headers: { cookie: who.cookie, origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length), "cf-connecting-ip": "203.0.113.7" } }), env);
};
const insert = (table, row) => [`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, ...Object.values(row)];
async function filled(env, rows = textRows(NOW), notes = noteRows(NOW)) {
  await askTables(env, "SELECT 1 FROM experiment_log");
  await putTables(env, [...rows.map((row) => insert("experiment_texts", row)), ...notes.map((row) => insert("experiment_notes", row))]);
  return env;
}
const planOf = (env) => JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.maze)).trials;
const all = (env, text) => env.LABYRINTH_DB.db.prepare(text).all().map((row) => ({ ...row }));
const textOf = (html) => pageWords(html).replace(/&#39;/g, "'").replace(/&[a-z#0-9]+;/g, " ").replace(/\s+/g, " ");
const cardOf = (html, title) => html.split(/<section|<article/).find((one) => one.includes(`>${title}<`)) || "";
const sure = () => ({ twice: 2, third: 10 });
const draw = (more = {}, ctx = {}) => drawTrials({ board, plan, texts: textsRead(NOW), months: ["2026-12"], ...more }, { here: HERE, token: "t", owner: true, exportAt: "/export", settings: "/settings", sure, ...ctx });
const LINES = textRows(NOW).filter(({ text }) => text);
const inUse = LINES.filter(({ state }) => ["in", "lead"].includes(state));

test("what is made up here is in no other file, and neither would a real line be", () => {
  const files = readdirSync(new URL("..", import.meta.url), { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && !/[\\/](node_modules|preview-out|\.git|\.wrangler)([\\/]|$)/.test(`${one.parentPath}/`) && /\.(m?js|json|jsonc|md|toml|html|txt|yml)$/.test(one.name));
  assert.ok(files.length > 100);
  for (const one of files) {
    if (one.name === "fixtures.mjs") continue;
    const text = readFileSync(`${one.parentPath}/${one.name}`, "utf8");
    for (const line of LINES) assert.ok(!text.includes(line.text), `${one.name}: ${line.text}`);
  }
});

test("weeks and states in words, and only what is proved is called better", () => {
  assert.equal(weekInWords("2026-12-21"), "21 to 27 December");
  assert.equal(weekInWords("2026-12-28"), "28 December to 3 January");
  assert.equal(weekInWords("x"), "that week");
  assert.equal(lineStanding({ state: "in" }).word, "New, gets 1 in 10");
  assert.equal(lineStanding({ state: "lead", proved: "" }).word, "Leads");
  assert.match(lineStanding({ state: "lead", proved: "" }).about, /no proof yet/);
  assert.equal(lineStanding({ state: "lead", proved: "2026-12-26" }).word, "Leads, proved better than no line");
  assert.match(lineStanding({ state: "in" }, false).about, /Right now nobody gets it/);
  for (const state of ["ready", "in", "lead", "out", "removed"]) assert.doesNotMatch(lineStanding({ state, proved: "", why: "" }).word, /better/);
});

test("the card at each stage: off, on, begun, full, and not to be read", () => {
  const none = { on: true, noteOn: true, all: [], rows: [], notes: [], today: false, turns: textsRead(NOW).turns.map((turn) => ({ ...turn, why: "" })) };
  const lines = (texts, more = {}, ctx) => textOf(cardOf(draw({ texts, ...more }, ctx), "Lines that Claude writes"));
  assert.match(lines({ ...none, on: false }), /Off\. Claude can write .* Turn it on in the settings/);
  assert.match(lines({ ...none, on: false }, {}, { owner: false }), /An owner can turn it on/);
  assert.match(lines(none, { plan: { ...plan, texts: false } }), /On\. It begins within the hour/);
  assert.match(lines(none, { plan: { ...plan, on: false } }), /The experiments are off/);
  assert.match(lines(none), /Next is .*There is no line yet/);
  assert.match(lines(null), /could not be read just now/);
  const stopped = lines({ ...none, stopped: "Less than $0.50 is left <b>." });
  assert.match(stopped, /Nothing new is written right now\. Less than \$0\.50 is left/);
  assert.doesNotMatch(stopped, /Next is/);
  const full = lines(textsRead(NOW));
  for (const part of ["Next is Files , then The API, then Old server.", "Builds: 11 more days of rest, as 3 drafts in a row did not pass.", "Backups: 3 more days to go", "Leads, proved better than no line", "New, gets 1 in 10", "Too early to say", "than no line", "than line 7", "It names a date.", "Claude declined to answer.", "so this is no race", "By hand", "By Claude"]) assert.ok(full.includes(part), part);
  assert.equal((full.match(/Take out /g) || []).length > inUse.length, true);
  assert.ok(!draw({}, { owner: false }).includes('value="takeout"'), "whoever only looks has no button");
  assert.equal(draw().split('value="takeout"').length - 1, inUse.length);
});

test("the cards by hand and by Claude are counted by what was proved, not by who leads", () => {
  const { hand, claude } = comparedOf(normalizeBoard(board), textsRead(NOW).all);
  assert.deepEqual(claude, { tried: 9, better: 1, same: 1, dropped: 3, failed: 3 });
  assert.equal(hand.failed, null);
  assert.equal(hand.better, Object.values(board.places).filter(({ state, lead }) => state === "won" && lead > 0).length);
  assert.deepEqual(comparedOf(normalizeBoard(null), []).claude, { tried: 0, better: 0, same: 0, dropped: 0, failed: 0 });
});

test("the figures are those that the daily work wrote down, and damaged ones are none", async () => {
  const nine = textRows(NOW).find(({ choice }) => choice === 9);
  assert.deepEqual(figuresOf(nine), { n: 35, seconds: 36, whole: 93.6, sure: 0.68, from: -8.2, to: 12.9, number: 7 });
  assert.equal(againstInWords(figuresOf(nine)), "8.2s shorter to 12.9s longer than line 7");
  assert.equal(againstInWords({ from: 0.8, to: 11.2, number: 0 }), "0.8s to 11.2s longer than no line");
  assert.equal(againstInWords({ from: -9, to: -2, number: 3 }), "2.0s to 9.0s shorter than line 3");
  const none = { n: null, seconds: null, whole: null, sure: null, from: null, to: null, number: null };
  for (const numbers of ["", "{", "null", "[1]", "{}", '{"n":"<b>","seconds":null,"against":7}']) assert.deepEqual(figuresOf({ numbers }), none, numbers);
  assert.equal(againstInWords(none), "Too early to say");
  const read = await readTexts(await filled(settings()), { on: { texts: true, note: true }, last: dayOf(1) });
  assert.equal(read.stopped, "");
  const why = async (more, spent) => {
    const env = await filled(settings(more));
    if (spent) env.LABYRINTH_KV.kv.set(KEYS.spend, JSON.stringify({ v: 1, day: dayOf(0), month: dayOf(0).slice(0, 7), kinds: { texts: { month: spent, day: 0, n: 40, usd: spent } } }));
    return (await readTexts(env, { on: { texts: true, note: true }, last: dayOf(1) })).stopped;
  };
  assert.match(await why({ LABYRINTH_CLAUDE_KEY: undefined }), /LABYRINTH_CLAUDE_KEY/);
  assert.match(await why({}, 7.7), /^Less than \$0\.50 is left of its own limit of \$8\.00/);
  assert.deepEqual(read.all.filter(({ end }) => end).map(({ part, choice }) => [part, choice]), [["files", 1]]);
  assert.deepEqual([read.rows.length, read.notes.length, read.today], [textRows(NOW).length, 3, false]);
  assert.ok(read.turns.every(({ why }) => why), "nobody came, so no place has room");
});

test("nothing that a model or a bot wrote can do anything on the page", () => {
  const texts = textsRead(NOW);
  const evil = { text: EVIL, idea: EVIL, why: EVIL, written_by: EVIL, checked_by: EVIL };
  texts.rows = texts.rows.map((row) => ({ ...row, ...evil }));
  texts.notes = [{ week: "2026-12-14", written_by: EVIL, note: JSON.stringify({ headline: `${EVIL} kind 1`, changed: [EVIL, "kind 1 and kind 7"], worth_trying: [EVIL], doubt: EVIL }), names: JSON.stringify({ "kind 1": EVIL }), unsure: JSON.stringify([EVIL]) }, { week: `2026-12-07${EVIL}`, note: "{}", names: "", unsure: "" }, { week: "2026-11-30", note: "no json", names: "[", unsure: "{" }];
  const html = draw({ texts });
  assert.ok(html.includes("&lt;img src=x"));
  assert.ok(!html.includes("<img") && !html.includes("<script>alert") && !/href="[^"]*evil/.test(html));
  assert.ok(!cardOf(html, "The week in words").includes("2026-11-30"), "a damaged note is left out");
  assert.match(textOf(html), /and kind 7/);
});

test("the names of the kinds stand in the note, with who wrote it and what it made up", () => {
  const [row] = noteRows(NOW);
  const it = noteOf(row);
  assert.match(it.changed[2], /were Nuclei-style fake browser, with 214/);
  const card = textOf(cardOf(draw(), "The week in words"));
  assert.ok(card.includes(`Written by Claude (claude-fable-5-2) from the numbers of ${weekInWords(row.week)}. It can be wrong.`));
  assert.ok(card.includes("Not in the numbers it got: 37."));
  const text = noteAsText(row);
  for (const part of [it.headline, "What changed\n- ", "Worth trying\n- ", "It can be wrong.", "Not in the numbers it got: 37."]) assert.ok(text.includes(part), part);
  assert.deepEqual([noteOf({ note: "null" }), noteAsText({ note: "[]", week: "2026-12-21" })], [null, ""]);
});

test("Take out holds at once and for good, also in the plan before, and number 0 leads", async () => {
  const later = { ...plan, from: (NOW + 300) * 1000, was: { research: 2, now: structuredClone(plan.now) } };
  const env = await filled(settings({}, later));
  const owner = signedIn(OWNER);
  const res = await press(env, owner, { do: "takeout", place: "old.note", choice: "7" });
  assert.deepEqual([res.status, res.headers.get("location")], [303, `${HERE}?done=taken`]);
  const now = planOf(env);
  for (const force of [now, now.was]) assert.deepEqual(force.now["old.note"].list.map(([number, share]) => [number, share]), [[0, 0.9], [9, 0.1]]);
  assert.deepEqual(now.now["files.note"], plan.now["files.note"], "the other places stay as they are");
  assert.deepEqual([now.pressed.why, now.pressed.key], ["text", "old.note"]);
  assert.deepEqual(all(env, "SELECT state, ended FROM experiment_texts WHERE part = 'old' AND choice = 7"), [{ state: "removed", ended: dayOf(0) }]);
  const log = all(env, "SELECT what, part, place, choice, note, who FROM experiment_log");
  assert.deepEqual(log.map(({ what, choice, who }) => [what, choice, who]), [["textremoved", 7, OWNER]]);
  const plans = all(env, "SELECT why, lists FROM experiment_plans");
  assert.ok(plans.length && plans.every(({ why }) => why === "text"));
  for (const line of LINES) assert.ok(!JSON.stringify([log, plans]).includes(line.text));
  assert.match((await readChanges(env))[0].what, /took out a line that Claude wrote: Old server, a line on the front page, number 7/);
  const html = await (await open(env, owner, `${HERE}?done=taken`)).text();
  assert.match(textOf(html), /Taken out, for good/);
  // A second press finds nothing, and one line in the log stays one.
  assert.equal((await press(env, owner, { do: "takeout", place: "old.note", choice: "7" })).status, 400);
  assert.equal(all(env, "SELECT 1 FROM experiment_log").length, 1);
});

test("with the lines off, one is only taken out once the table has it", async () => {
  const env = await filled(settings({}, { ...plan, texts: false }));
  const owner = signedIn(OWNER);
  const { batch } = env.LABYRINTH_DB;
  let silent = true;
  env.LABYRINTH_DB.batch = async (list) => {
    if (silent) throw new Error("no answer");
    return batch(list);
  };
  const before = planOf(env);
  const res = await press(env, owner, { do: "takeout", place: "old.note", choice: "7" });
  assert.equal(res.status, 400);
  assert.match(textOf(await res.text()), /That did not work, and nothing was changed: no answer/);
  assert.deepEqual(planOf(env), before);
  silent = false;
  assert.equal((await press(env, owner, { do: "takeout", place: "old.note", choice: "7" })).headers.get("location"), `${HERE}?done=taken`);
  assert.deepEqual(planOf(env).now["old.note"].list.map(([number]) => number), [0, 9]);
  assert.deepEqual(all(env, "SELECT state FROM experiment_texts WHERE part = 'old' AND choice = 7"), [{ state: "removed" }]);
  assert.equal(all(env, "SELECT 1 FROM experiment_log").length, 1);
  // While bots get it, it leaves the maze at once, whatever the database says.
  const on = await filled(settings());
  on.LABYRINTH_DB.batch = async () => Promise.reject(new Error("no answer"));
  assert.equal((await press(on, owner, { do: "takeout", place: "old.note", choice: "7" })).headers.get("location"), `${HERE}?done=unwritten`);
  assert.deepEqual(planOf(on).now["old.note"].list.map(([number]) => number), [0, 9]);
  // One that is only in the table is not said to be gone where that could not be written.
  on.LABYRINTH_DB.db.exec("UPDATE experiment_texts SET choice = 11, state = 'ready' WHERE part = 'old' AND choice = 9");
  const failed = await press(on, owner, { do: "takeout", place: "old.note", choice: "11" });
  assert.match(textOf(await failed.text()), /nothing was changed: no answer/);
});

test("with the lines off, a store that refuses leaves the line taken out, and the page and the log say so", async () => {
  const owner = signedIn(OWNER);
  const env = await filled(settings({}, { ...plan, texts: false }));
  const { put } = env.LABYRINTH_KV;
  env.LABYRINTH_KV.put = async (key, text) => { if (key === KEYS.maze) throw new Error("KV PUT failed: 429"); return put(key, text); };
  const res = await press(env, owner, { do: "takeout", place: "old.note", choice: "7" });
  assert.equal(res.status, 400);
  const said = textOf(await res.text());
  assert.match(said, /written down as taken out/);
  assert.ok(!/nothing was changed/.test(said));
  const log = () => all(env, "SELECT choice FROM experiment_log WHERE what = 'textremoved'");
  assert.deepEqual(log(), [{ choice: 7 }]);
  assert.deepEqual(all(env, "SELECT state FROM experiment_texts WHERE part = 'old' AND choice = 7"), [{ state: "removed" }]);
  // Where nothing refuses, it is one line of the log as well.
  const other = await filled(settings({}, { ...plan, texts: false }));
  assert.equal((await press(other, owner, { do: "takeout", place: "old.note", choice: "7" })).status, 303);
  assert.equal(all(other, "SELECT 1 FROM experiment_log WHERE what = 'textremoved'").length, 1);
});

test("a line that waits to come in can be taken out as well", async () => {
  const rows = textRows(NOW).map((row) => (row.choice === 9 ? { ...row, choice: 11, state: "ready", counts_from: "" } : row));
  const env = await filled(settings(), rows);
  assert.equal((await press(env, signedIn(OWNER), { do: "takeout", place: "old.note", choice: "11" })).status, 303);
  assert.deepEqual(all(env, "SELECT state FROM experiment_texts WHERE choice = 11"), [{ state: "removed" }]);
  assert.deepEqual(planOf(env), plan, "it was not in the plan, so that stays");
  assert.deepEqual(all(env, "SELECT what FROM experiment_log"), [{ what: "textremoved" }]);
});

test("what is no line cannot be taken out, and only an owner can", async () => {
  const env = await filled(settings());
  const owner = signedIn(OWNER);
  for (const form of [{ place: "old.wait", choice: "1" }, { place: "old.note", choice: "0" }, { place: "old.note", choice: "7 OR 1" }, { place: "old.note", choice: "200" }, { place: "old.note" }, { place: "__proto__", choice: "1" }]) assert.equal((await press(env, owner, { do: "takeout", ...form })).status, 400, JSON.stringify(form));
  assert.equal((await press(env, owner, { do: "putback", place: "old.note" })).status, 400, "a slot has nothing to put back");
  assert.equal((await press(env, owner, { do: "add", email: ANA, role: "analyst" }, "/settings")).status, 303);
  const ana = signedIn(ANA, Date.now() + 1000);
  assert.equal((await press(env, ana, { do: "takeout", place: "old.note", choice: "7" })).status, 403);
  assert.ok(!(await (await open(env, ana)).text()).includes('value="takeout"'));
  assert.deepEqual(planOf(env), plan);
});

test("the switch in the settings: Off takes all lines out first, On leaves the rest to the daily work", async () => {
  const env = await filled(settings());
  const owner = signedIn(OWNER);
  const off = await press(env, owner, { do: "outside", what: "texts", on: "0" }, "/settings");
  assert.equal(off.status, 303);
  assert.equal(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.outside)).texts, false);
  const now = planOf(env);
  assert.deepEqual([now.texts, now.on, now.pressed.why, now.pressed.key], [false, true, "text", ""]);
  assert.deepEqual(now.now, plan.now, "the lines keep their places");
  assert.equal(normalizePlan(now).texts, false);
  const [row] = all(env, "SELECT lists, why FROM experiment_plans");
  assert.deepEqual([row.why, JSON.parse(row.lists)["old.note"]], ["text", { 0: 1 }]);
  assert.deepEqual(all(env, "SELECT what, who FROM experiment_log"), [{ what: "textswitch", who: OWNER }]);
  assert.match(textOf(await (await open(env, owner, off.headers.get("location"))).text()), /out of your fake company within ten minutes/);
  const on = await press(env, owner, { do: "outside", what: "texts", on: "1" }, "/settings");
  assert.equal(JSON.parse(env.LABYRINTH_KV.kv.get(KEYS.outside)).texts, true);
  assert.equal(planOf(env).texts, false);
  assert.match(textOf(await (await open(env, owner, on.headers.get("location"))).text()), /first line comes within a day/);
  // Without a database the lines go all the same, and without a key nothing can be turned on.
  const bare = settings({ LABYRINTH_DB: undefined, LABYRINTH_CLAUDE_KEY: undefined });
  assert.equal((await press(bare, owner, { do: "outside", what: "texts", on: "0" }, "/settings")).status, 303);
  assert.equal(planOf(bare).texts, false);
  for (const what of ["texts", "note"]) assert.equal((await press(bare, owner, { do: "outside", what, on: "1" }, "/settings")).status, 400);
});

test("no file holds a line that bots get now, unless an owner asks for all of it", async () => {
  // What the check said can quote the line.
  const rows = textRows(NOW).map((row) => ({ ...row, answers: JSON.stringify({ why: row.text }) }));
  // One is only being checked, and can be in use a minute later.
  const checked = { ...rows.find(({ state }) => state === "failed"), day: dayOf(-1), choice: null, text: "The older half of the labels is still in the second folder.", print: "0123456789abcdef", idea: "Half of it is somewhere else.", state: "asked" };
  rows.push(checked);
  const env = await filled(settings(), rows);
  const owner = signedIn(OWNER);
  await press(env, owner, { do: "takeout", place: "api.notice", choice: "4" });
  const using = inUse.filter(({ part }) => part !== "api");
  const months = [...new Set([...rows.map(({ day }) => day.slice(0, 7)), dayOf(0).slice(0, 7), ...noteRows(NOW).map(({ week }) => week.slice(0, 7))])];
  let files = "";
  for (const month of months) for (const what of ["experiment-texts", "experiment-notes", "experiment-log", "experiment-plans", "experiment-choices", "experiment-visitors", "experiment-days"]) {
    const res = await open(env, owner, `/export?what=${what}&month=${month}`);
    assert.equal(res.status, 200, what);
    files += await res.text();
  }
  for (const line of [...using, checked]) assert.ok(!files.includes(line.text) && !files.includes(line.idea) && !files.includes(line.print), line.text);
  // A draft that did not pass can be nearly the same as one in use, so it waits as well.
  const [left, failed] = [["out", "removed"], ["failed", "declined", "broken"]].map((states) => all(env, "SELECT * FROM experiment_texts WHERE text != ''").filter(({ state }) => states.includes(state)));
  assert.ok(left.length > 3 && failed.length);
  assert.equal(left.length + failed.length + using.length, LINES.length);
  for (const line of left) assert.ok(files.includes(line.text) && files.includes(line.print), line.text);
  for (const line of failed) assert.ok(!files.includes(line.text) && !files.includes(line.print), line.text);
  for (const { idea } of rows) assert.ok(!idea || !files.includes(idea), idea);
  assert.ok(files.includes("One line in the files is now proved"));
  let whole = "";
  for (const month of months) {
    const res = await open(env, owner, `/export?what=experiment-texts&month=${month}&all=1`);
    assert.match(res.headers.get("content-disposition"), /labyrinth-experiment-texts-all-/);
    whole += await res.text();
  }
  for (const line of LINES) assert.ok(whole.includes(line.text) && whole.includes(line.print), line.text);
  assert.equal((await press(env, owner, { do: "add", email: ANA, role: "analyst" }, "/settings")).status, 303);
  const ana = signedIn(ANA, Date.now() + 1000);
  assert.equal((await open(env, ana, `/export?what=experiment-texts&month=${months[0]}`)).status, 200);
  assert.equal((await open(env, ana, `/export?what=experiment-texts&month=${months[0]}&all=1`)).status, 403);
  assert.ok(!(await (await open(env, ana)).text()).includes("Not for publishing"));
});

test("a draft that repeats a line in use, or what was thought of it, is in the file only when no line is in use any more", async () => {
  const rows = textRows(NOW);
  const { text, print } = inUse[0];
  const quoting = { idea: `Unlike this one: ${text}`, answers: JSON.stringify({ why: `Another page says: ${text}` }) };
  const same = { ...rows.find(({ state }) => state === "failed"), text, print, choice: null };
  // It was the program that turned one away, and the time that was up for the other: that says nothing of what is in them.
  rows.push({ ...same, day: dayOf(-1), faults: '["there already"]' }, { ...same, day: dayOf(-2), state: "broken", faults: "[]" });
  const env = await filled(settings(), rows.map((row) => ({ ...row, ...quoting })));
  const owner = signedIn(OWNER);
  const files = async () => {
    let got = "";
    for (const month of new Set(rows.map(({ day }) => day.slice(0, 7)))) got += await (await open(env, owner, `/export?what=experiment-texts&month=${month}`)).text();
    return got;
  };
  const got = await files();
  assert.ok(got.includes(dayOf(-1)) && got.includes("there already"));
  assert.ok(!got.includes(text) && !got.includes(print));
  for (const state of ["asked", "ready"]) {
    env.LABYRINTH_DB.db.prepare("UPDATE experiment_texts SET state = CASE WHEN day = ? THEN ? ELSE 'out' END WHERE state IN ('asked', 'ready', 'in', 'lead')").run(inUse[0].day, state);
    assert.ok(!(await files()).includes(text), state);
  }
  env.LABYRINTH_DB.db.exec("UPDATE experiment_texts SET state = 'out' WHERE state = 'ready'");
  const whole = await files();
  assert.ok(whole.includes(print) && whole.includes("Unlike this one") && whole.includes("Another page says"));
  const guide = await (await open(env, owner, "/export?what=experiment-columns")).text();
  assert.match(guide, /every draft that did not pass, and in all rows the idea and what the check said/);
});

test("one note as a text file, by its Monday", async () => {
  const env = await filled(settings());
  const owner = signedIn(OWNER);
  const [{ week }] = noteRows(NOW);
  const res = await open(env, owner, `/export?what=experiment-note&week=${week}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^text\/plain/);
  assert.match(res.headers.get("content-disposition"), new RegExp(`labyrinth-note-${week}\\.txt`));
  assert.match(await res.text(), /^One line in the files/);
  assert.equal((await open(env, owner, "/export?what=experiment-note&week=2020-01-06")).status, 404);
  for (const bad of ["", "x", "2026-12-21' OR 1"]) assert.equal((await open(env, owner, `/export?what=experiment-note&week=${encodeURIComponent(bad)}`)).status, 400);
});

test("looking at the page asks nobody outside, and stays when the tables of the lines cannot be read", async () => {
  const env = await filled(settings());
  const owner = signedIn(OWNER);
  asked.length = 0;
  const html = await (await open(env, owner)).text();
  assert.match(textOf(html), /The week in words .* Lines that Claude writes/i);
  assert.deepEqual(asked, []);
  env.LABYRINTH_DB.db.exec("DROP TABLE experiment_texts; CREATE TABLE experiment_texts (day TEXT)");
  const res = await open(env, owner);
  assert.equal(res.status, 200);
  assert.match(textOf(await res.text()), /They could not be read just now/);
});
