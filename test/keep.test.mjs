import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { keepOneDay, rowsFor, nextDay, LIMITS } from "../src/keep.js";
import { history } from "../src/history.js";

const DAY = 86400;
const at = (text) => Date.parse(text) / 1000;
const NOW = Date.parse("2026-12-25T06:17:00Z");

// D1's interface over a real SQLite, so the statements themselves are tried.
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const wrap = (text, values = []) => ({
    bind: (...v) => wrap(text, v),
    all: async () => ({ results: db.prepare(text).all(...values).map((r) => ({ ...r })) }),
    run: () => (/^SELECT/.test(text) ? { results: db.prepare(text).all(...values).map((r) => ({ ...r })) } : (db.prepare(text).run(...values), { results: [] })),
  });
  return {
    raw: db,
    prepare: (text) => wrap(text),
    async batch(list) {
      db.exec("BEGIN");
      try {
        const out = list.map((s) => s.run());
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

async function withSql(answer, run) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push(String(init.body));
    return Response.json({ data: answer(String(init.body)) });
  };
  try {
    return [await run(), asked];
  } finally {
    globalThis.fetch = real;
  }
}
const hostile = `x'); DROP TABLE days; --\u0000<script>`;
const answer = (q) => {
  if (/min\(/.test(q)) return [{ n: 5, t: at("2026-12-22T13:00:00Z") }];
  if (/AS bot/.test(q)) return [{ site: "a.test", bot: hostile, decoy: "env", asn: "", org: "", country: "US", n: 3, ms: 3000 }, { site: "a.test", bot: "LeakIX", decoy: "git", asn: "14061", org: "DIGITALOCEAN-ASN", country: "zz<", n: 2, ms: 500 }];
  if (/AS stayed/.test(q)) return [{ site: "a.test", n: 7, ms: 4000, stayed: 4, ips: 5 }];
  if (/ips DESC/.test(q)) return [{ site: "a.test", path: "/one-visitor?", n: 9, ips: 1 }, { site: "a.test", path: "/many", n: 9, ips: 3 }];
  return [{ site: "a.test", path: "/.env" + hostile, n: 7, ips: 5 }];
};
const envWith = (db) => ({ LABYRINTH_DB: db, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_MISS_AE: {}, LABYRINTH_IGNORE_IPS: "192.0.2.77" });

test("days are saved oldest first, one a run, and only once they are over", async () => {
  const db = fakeD1();
  const notes = [];
  for (let i = 0; i < 4; i++) {
    const [note, asked] = await withSql(answer, () => keepOneDay(envWith(db), { now: NOW }));
    notes.push(note);
    if (i < 3) {
      const start = at("2026-12-22T00:00:00Z") + i * DAY;
      assert.ok(asked.filter((q) => q.includes(`>= ${start} AND`) && q.includes(`< ${start + DAY}`)).length === 4);
      assert.ok(asked.every((q) => q.includes("192.0.2.77")), "the owner's own addresses are left out");
    }
  }
  assert.deepEqual(notes, ["saved 2026-12-22: 7 probes", "saved 2026-12-23: 7 probes", "saved 2026-12-24: 7 probes", "every day is saved"]);
  const dump = JSON.stringify(["saved", "days", "groups", "paths", "missed"].map((t) => db.raw.prepare(`SELECT * FROM ${t}`).all()));
  assert.ok(!dump.includes("192.0.2.77"), "and never stored");
  assert.ok(!dump.includes("one-visitor"), "a path one visitor missed is not kept");
  assert.ok(dump.includes("DROP TABLE") && !dump.includes("\\u0000"), "hostile text is only text");
  // Groups always add up to the day.
  const sums = db.raw.prepare("SELECT day, sum(probes) AS n, sum(ms) AS ms FROM groups GROUP BY day").all();
  assert.ok(sums.every((r) => r.n === 7 && r.ms === 4000));
});

test("a day still settling waits, and a gap is filled before what is newer", () => {
  const first = at("2026-12-20T15:00:00Z");
  assert.equal(nextDay([], first, at("2026-12-21T02:00:00Z")), null);
  assert.equal(nextDay([], first, at("2026-12-21T03:00:01Z")), at("2026-12-20T00:00:00Z"));
  assert.equal(nextDay(["2026-12-20", "2026-12-22"], first, at("2026-12-24T12:00:00Z")), at("2026-12-21T00:00:00Z"));
  // Nothing older than Analytics Engine still has.
  assert.equal(nextDay([], at("2026-01-01T00:00:00Z"), at("2026-12-24T12:00:00Z")), at("2026-12-24T00:00:00Z") - LIMITS.days * DAY);
});

test("a flood of different values makes a fixed number of rows, and nothing is lost", () => {
  const groups = Array.from({ length: 500 }, (_, i) => ({ site: "a.test", bot: `bot ${i}`, decoy: "env", n: 2, ms: 10 }));
  const out = rowsFor({ sites: [{ site: "a.test", n: 5000, ms: 9000, stayed: 1, ips: 1 }], groups });
  assert.equal(out.groups.length, LIMITS.groups + 1);
  assert.equal(out.groups.reduce((sum, r) => sum + r.probes, 0), 5000);
  assert.equal(out.groups.reduce((sum, r) => sum + r.ms, 0), 9000);
  assert.deepEqual(rowsFor({}), { days: [], groups: [], paths: [], missed: [] });
});

test("a day that fails half way is not there at all, and is tried again", async () => {
  const db = fakeD1();
  const broken = { ...db, batch: (list) => db.batch(list.length > 6 ? [...list, db.prepare("INSERT INTO nowhere VALUES (1)")] : list) };
  await assert.rejects(withSql(answer, () => keepOneDay(envWith(broken), { now: NOW })));
  assert.equal(db.raw.prepare("SELECT count(*) AS n FROM days").get().n, 0);
  const [note] = await withSql(answer, () => keepOneDay(envWith(db), { now: NOW }));
  assert.match(note, /saved 2026-12-22/);
});

test("the weekly recap compares only what can be compared", async () => {
  const { recap } = await import("../src/history.js");
  const days = Array.from({ length: 14 }, (_, i) => ({ day: new Date((at("2026-12-24T00:00:00Z") - i * DAY) * 1000).toISOString().slice(0, 10), n: i < 7 ? 20 : 10, ms: 60000 }));
  const bots = [
    { k: "<b>New one</b>", n: 50, before: 0, ever: 0 },
    { k: "LeakIX", n: 60, before: 30, ever: 30 },
    { k: "Censys", n: 0, before: 40, ever: 90 },
    { k: "Small", n: 3, before: 0, ever: 0 },
    { k: "Steady", n: 33, before: 30, ever: 30 },
  ];
  const text = recap(days, [bots, [{ k: "/new.php", n: 9, ips: 4 }]]).join("\n");
  assert.match(text, /140 probes and 7m 0s/);
  assert.match(text, /100% more probes/);
  assert.match(text, /New: <b>&lt;b&gt;New one&lt;\/b&gt;<\/b>/);
  assert.match(text, /LeakIX<\/b> got busier: 60 probes, up from 30/);
  assert.match(text, /Censys<\/b> stopped coming, after 40/);
  assert.match(text, /first time: <code>\/new\.php/);
  assert.ok(!/Small|Steady/.test(text));
  assert.match(recap(days.slice(0, 9), null).join(" "), /once two full weeks are saved/);
  assert.deepEqual(recap([], null), []);
  // And over the real statements.
  const db = fakeD1();
  const env = envWith(db);
  for (let i = 0; i < 3; i++) await withSql(answer, () => keepOneDay(env, { now: NOW }));
  const put = db.raw.prepare("INSERT INTO days VALUES (?, 'a.test', 30, 1000, 1, 3)");
  const bot = db.raw.prepare("INSERT INTO groups VALUES (?, 'a.test', 'Old bot', 'env', 'x', 'US', 30, 1000)");
  for (let i = 3; i < 16; i++) {
    const day = new Date((at("2026-12-24T00:00:00Z") - i * DAY) * 1000).toISOString().slice(0, 10);
    put.run(day);
    if (i >= 7) bot.run(day);
  }
  const html = await (await history(new Request("https://s.test/history"), { LABYRINTH_DB: db }, { session: { email: "o@s.test", exp: 9e9 }, base: "" })).text();
  assert.match(html, /<b>Old bot<\/b> stopped coming, after 210 probes/);
});

test("without a database nothing runs, and the page says what to do", async () => {
  assert.match(await keepOneDay({}), /no database/);
  const ctx = { session: { email: "o@s.test", exp: 9e9 }, base: "" };
  const page = async (env) => (await history(new Request("https://s.test/history"), env, ctx)).text();
  assert.match(await page({}), /LABYRINTH_DB/);
  const db = fakeD1();
  assert.match(await page({ LABYRINTH_DB: db }), /Nothing saved yet/, "no tables yet either");
  for (let i = 0; i < 3; i++) await withSql(answer, () => keepOneDay(envWith(db), { now: NOW }));
  const html = await page({ LABYRINTH_DB: db });
  assert.match(html, /Every day since 2026-12-22/);
  assert.match(html, /<div class="big">21<\/div>/);
  assert.ok(html.includes("&lt;script&gt;") && !html.includes("--<script>") && !html.includes("; --  <script>"));
  assert.match(html, /DigitalOcean/);
});

test("the week's highlights say what happened and nothing about who", async () => {
  const { bestOf } = await import("../src/history.js");
  assert.deepEqual(bestOf({}), []);
  const now = 1798232000;
  const text = bestOf({
    longest: [{ decoy: "big", path: "/<b>.gz", bot: "<i>x", ms: 55000 }],
    lures: [
      { ip: "192.0.2.1", lure: 20, flags: 1, hop: 0 },
      { ip: "192.0.2.1", lure: 20, flags: 1, hop: 2 },
      { ip: "198.51.100.1", lure: 20, flags: 0, hop: 0 },
      { ip: "203.0.113.1", lure: 8, flags: 3 + 8, hop: 0 },
    ],
    sent: [{ decoy: "mcp", n: 4, ms: 60000 }, { decoy: "big", n: 1, ms: 60000 }],
    gangs: { gangs: [{ id: 1, first: now - 100, last: now, members: { "192.0.2.1": now } }, { id: 2, name: "Old", first: now - 9e6, last: now, members: { "192.0.2.9": now } }] },
    decisions: { v: 1, bait: [{ path: "/new.php", target: "Other", at: now * 1000, why: "" }] },
    since: now - 7 * 86400,
  }).join("\n");
  assert.match(text, /Longest single stay: <b>55s<\/b>, &lt;i&gt;x on <code>\/&lt;b&gt;\.gz<\/code>/);
  assert.match(text, /<b>2 addresses<\/b> used a marked password, 1 of them one that was shown to somebody else/);
  assert.match(text, /opened 2 times in a row/);
  assert.match(text, /1 address read a note/);
  assert.match(text, /<b>1 person<\/b> probably came/);
  assert.match(text, /held bots for <b>2m 0s<\/b>/);
  assert.match(text, /1 new gang: <b>The Sneaky Possums<\/b>\./);
  assert.match(text, /1 new address to trap/);
  assert.ok(!/\d+\.\d+\.\d+\.\d+/.test(text));
});
