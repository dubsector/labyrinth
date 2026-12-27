// What the dashboard does by itself: every run stays below the 50 outside requests
// that Cloudflare's free plan allows, on the worst of days.
import test from "node:test";
import assert from "node:assert/strict";
import { JOBS, OFTEN, labyrinthScheduled } from "../src/index.js";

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

function world() {
  const stored = new Map([["labyrinth/outside", JSON.stringify({ v: 1, shodan: true, abuse: true, ipsum: true, drop: true, tor: true, names: true, unknown: true })]]);
  const clock = { now: START };
  let asked = [];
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
    LABYRINTH_KV: {
      get: async (key, how) => { const v = stored.get(key); return v === undefined ? null : how && (how.type === "json" || how === "json") ? JSON.parse(v) : v; },
      put: async (key, value) => void stored.set(key, String(value)),
      delete: async (key) => void stored.delete(key),
      list: async () => ({ keys: [...stored.keys()].map((name) => ({ name })), list_complete: true }),
    },
  };
  return { env, clock, fetching, stored, count: () => { const had = asked; asked = []; return had; } };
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
});
