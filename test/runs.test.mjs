// What the dashboard does by itself: every run stays below the 50 outside requests
// that Cloudflare's free plan allows, on the worst of days.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { JOBS, OFTEN, labyrinthScheduled } from "../src/index.js";
import { readRuns, sickRuns } from "../src/health.js";
import { CHECKS, judge } from "../src/runs.js";

const HOUR = 3600000;
const START = Date.UTC(2026, 11, 20);
const CLAIMS = ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Mozilla/5.0 (compatible; bingbot/2.0)", "Mozilla/5.0 (compatible; ClaudeBot/1.0)", "GPTBot/1.2", "curl/8.5.0", "ureq/2.12.1", "NewBot/1.0 (+https://bot.example)", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"];

// Four hundred addresses nobody has seen before, of every kind there is, whatever is
// asked for: each row has every column a question names.
const rowsFor = (now) =>
  Array.from({ length: 400 }, (_, i) => ({
    ip: `${i % 2 ? "198.51.100" : "203.0.113"}.${1 + (i % 250)}`, path: `/path-${i % 90}.php`, k: `/path-${i % 90}.php`, kind: ["env", "login", "rest"][i % 3], tool: "", ua: CLAIMS[i % CLAIMS.length], sig: `sig${i % 40}`, stack: `st${i % 9}`,
    names: "accept,host", headers: "accept,host", transport: "TLSv1.3 HTTP/2", http: "HTTP/2", asn: i % 3 ? "64500" : "", org: "Example Net", country: "US", city: "", site: `s${i % 30}.example.com`, host: `s${i % 30}.example.com`,
    n: 500 - i, ms: 9000, ips: 5, caught: 5, traps: 5, first: Math.floor(now / 1000) - 5000, last: Math.floor(now / 1000) - 50, t: Math.floor(now / 1000) - i, at: Math.floor(now / 1000) - i, minute: Math.floor(now / 60000) - i,
    lure: i % 25 ? 0 : 20, flags: i % 7 ? 0 : 3, token: "", stayed: 1, sent: "", day: "2026-12-19", pace: "steady:long:a", planned: 5000, arm: "a", held: 5000,
  }));

// The database, which counts what it is asked: once for each question, and every statement.
function d1(tell) {
  const db = new DatabaseSync(":memory:");
  const wrap = (text, values = []) => {
    const get = (how) => async () => {
      tell(1);
      const made = db.prepare(text);
      return how === "first" ? made.get(...values) || null : how === "run" ? { meta: { changes: Number(made.run(...values).changes) }, results: [] } : { results: made.all(...values), meta: {} };
    };
    return { bind: (...more) => wrap(text, more), all: get("all"), first: get("first"), run: get("run"), now: () => db.prepare(text).all(...values) };
  };
  return {
    prepare: (text) => wrap(text),
    async batch(list) {
      tell(list.length);
      db.exec("BEGIN");
      try {
        const all = list.map((one) => ({ results: one.now(), meta: {} }));
        db.exec("COMMIT");
        return all;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

function world() {
  const stored = new Map([["labyrinth/outside", JSON.stringify({ v: 1, shodan: true, abuse: true, ipsum: true, drop: true, tor: true, names: true, unknown: true })]]);
  stored.set("labyrinth/sites", JSON.stringify({ v: 1, sites: [{ host: "s1.example.com", at: 1, daedalus: true, names: [] }] }));
  const clock = { now: START };
  let asked = [];
  // What was asked of the two stores: every question, and the statements of the database.
  let inside = { kv: 0, db: 0, statements: 0 };
  const answer = (body, headers) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });
  const fetching = async (input) => {
    const url = String(input && input.url ? input.url : input);
    asked.push(new URL(url).hostname);
    if (/analytics_engine\/sql/.test(url)) return answer({ data: rowsFor(clock.now) });
    if (/dns-query/.test(url)) return answer(/type=PTR/.test(url) ? { Status: 0, Answer: [{ type: 12, data: "a.googlebot.com." }, { type: 12, data: "b.googlebot.com." }] } : { Status: 0, Answer: ["203.0.113.1", "203.0.113.2"].map((data) => ({ type: 1, data })) });
    if (/anthropic/.test(url)) return answer({ id: "x", type: "message", role: "assistant", model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "{}" }], usage: { input_tokens: 1, output_tokens: 1 } });
    if (/ripe/.test(url)) return answer({ data: { asns: ["64501"], holder: "Example Two", prefix: "203.0.113.0/24" } });
    return answer({ prefixes: [{ ipv4Prefix: "192.0.2.0/24" }], data: {} });
  };
  const env = {
    LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.example.com", LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t".repeat(40), LABYRINTH_CLAUDE_KEY: "k".repeat(40), LABYRINTH_ABUSEIPDB_KEY: "k".repeat(40), LABYRINTH_NTFY: "https://ntfy.example/labyrinth",
    LABYRINTH_DB: d1((statements) => (inside.db++, (inside.statements += statements))),
    LABYRINTH_KV: {
      get: async (key, how) => { inside.kv++; const v = stored.get(key); return v === undefined ? null : how && (how.type === "json" || how === "json") ? JSON.parse(v) : v; },
      put: async (key, value) => (inside.kv++, void stored.set(key, String(value))),
      delete: async (key) => void stored.delete(key),
      list: async () => ({ keys: [...stored.keys()].map((name) => ({ name })), list_complete: true }),
    },
  };
  return { env, clock, fetching, stored, count: () => { const had = asked; asked = []; return had; }, countInside: () => { const had = inside; inside = { kv: 0, db: 0, statements: 0 }; return had; } };
}

test("every task has three minutes of the hour to itself", () => {
  assert.equal(OFTEN, "*/3 * * * *");
  assert.ok(JOBS.length <= 20, "there are twenty runs in an hour");
  assert.equal(new Set(JOBS.map(([name]) => name)).size, JOBS.length);
});

test("no run asks other servers more than 40 times, over a whole day", async () => {
  const its = world();
  const real = globalThis.fetch;
  const log = console.log;
  const said = [];
  globalThis.fetch = its.fetching;
  console.log = (...parts) => said.push(parts.join(" "));
  const most = new Map();
  try {
    for (let run = 0; run < 24 * 20; run++) {
      its.clock.now = START + run * 180000;
      await labyrinthScheduled({ cron: OFTEN, scheduledTime: its.clock.now }, its.env, { waitUntil() {} });
      const [name] = JOBS[run % 20] || ["nothing"];
      const asked = its.count();
      if (asked.length > (most.get(name) || []).length) most.set(name, asked);
    }
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
  if (process.env.SHOW) console.log([...most].map(([n, l]) => `${n} ${l.length} ${[...new Set(l)].join(",")}`).join("\n"), "\n" + [...new Set(said.filter((s) => /failed|not done/.test(s)))].slice(0, 20).join("\n"));
  for (const [name, list] of most) assert.ok(list.length <= 40, `${name} asked ${list.length} times`);
  assert.ok((most.get("known bots") || []).length > 5 && (most.get("outside lookups") || []).length > 1 && (most.get("gangs") || []).length >= 5, "the day was a busy one");
});

// The experiments have the most to ask of the database, and ask the other servers as well.
test("the run of the experiments stays below 40 with both stores counted, in every step it has", async () => {
  const its = world();
  const real = globalThis.fetch;
  const log = console.log;
  const said = [];
  globalThis.fetch = its.fetching;
  console.log = (...parts) => said.push(parts.join(" "));
  const slot = JOBS.findIndex(([name]) => name === "maze") * 180000;
  let most = 0;
  let statements = 0;
  try {
    for (let hour = 0; hour < 24 * 11; hour++) {
      its.clock.now = START + hour * HOUR + slot;
      its.count();
      its.countInside();
      await labyrinthScheduled({ cron: OFTEN, scheduledTime: its.clock.now }, its.env, { waitUntil() {} });
      const inside = its.countInside();
      most = Math.max(most, its.count().length + inside.kv + inside.db);
      statements = Math.max(statements, inside.statements);
    }
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
  if (process.env.SHOW) console.log(most, statements, said.join("\n"));
  for (const what of ["ways to try are written down", "visitors written down", "added up to", "new plan from", "looked what became"]) assert.ok(said.some((one) => one.includes(what)), what);
  assert.ok(!said.some((one) => /failed/.test(one)), "none of them failed");
  assert.ok(most <= 40, `${most} questions`);
  assert.ok(statements <= 45, `${statements} statements, and the free plan allows 50`);
});

// On a busy day the experiments need many hours one after the other, and the lines and the note wait for them.
test("a piece that has to wait for the experiments is no trouble under Health", async () => {
  const real = globalThis.fetch;
  const log = console.log;
  console.log = () => {};
  try {
    for (const isOn of [false, true]) {
      const its = world();
      if (isOn) its.stored.set("labyrinth/outside", JSON.stringify({ v: 1, texts: true, note: true }));
      globalThis.fetch = its.fetching;
      const slot = JOBS.findIndex(([name]) => name === "maze") * 180000;
      const sick = [];
      for (let hour = 0; hour < 24 * 14; hour++) {
        its.clock.now = START + hour * HOUR + slot;
        await labyrinthScheduled({ cron: OFTEN, scheduledTime: its.clock.now }, its.env, { waitUntil() {} });
        // As late in the hour as anything can look.
        for (const { title } of sickRuns(await readRuns(its.env), Math.floor((START + (hour + 1) * HOUR + slot) / 1000) - 60)) sick.push(`hour ${hour}: ${title}`);
      }
      assert.deepEqual(sick, [], isOn ? "on" : "off");
    }
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
});

test("called once an hour, everything still runs, in the same order", async () => {
  const its = world();
  const real = globalThis.fetch;
  const log = console.log;
  const said = [];
  globalThis.fetch = its.fetching;
  console.log = (...parts) => said.push(String(parts[1] || ""));
  try {
    await labyrinthScheduled({ cron: "17 * * * *", scheduledTime: START + 17 * 60000 }, its.env, { waitUntil() {} });
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
  const names = said.filter((s) => s.endsWith(":")).map((s) => s.replace(/( failed)?:$/, "")).filter((s) => JOBS.some(([name]) => name === s));
  assert.deepEqual(names, JOBS.map(([name]) => name));
  // There is no room for a step of the experiments then.
  assert.equal(its.stored.has("labyrinth/maze") && JSON.parse(its.stored.get("labyrinth/maze")).trials, null);
  assert.ok(!its.stored.has("labyrinth/trials"));
});

test("what the lines that Claude writes and the weekly note say is taken for what it is", () => {
  const said = {
    good: ["nothing new", "judged the lines up to 2027-01-05: nothing decided", "a draft did not pass: Old server, a line on the front page: a date or a long number", "a draft did not pass: Builds, a line below the builds: the check says could_harm", "a new line is given out: The API, a line on the front page, about $0.12", "the lines are not given out from now on", "the note for the week from 2026-12-28 is there, about $0.10"],
    quiet: ["not now, as yesterday is not added up yet", "not now, as the last question had no answer", "not due until Monday", "not due, as there were too few visitors for a note"],
    off: ["switched off", "no company", "not set up, skipped", "the experiments are off, skipped", "Less than $0.50 is left of its own limit of $8.00 for this month, and one can cost that much. Skipped", "Too little is left of the shared limits, or it is kept for the lookups. Skipped", "The rest of today's limit of $2.00 waits for what is written for the maze. Skipped"],
    bad: ["failed: the model that writes declined", "failed: The answer was cut short (max_tokens).", "blocked: The Claude API answered 401"],
  };
  for (const [state, list] of Object.entries(said)) for (const one of list) assert.equal(judge(one), state, one);
  assert.deepEqual([CHECKS["new versions"][0], CHECKS["weekly note"][0]], ["New versions", "Weekly note"]);
});
