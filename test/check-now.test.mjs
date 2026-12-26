// "Check for new patterns now" says what it did, so that nobody has to guess
// from a list that looks the same because the next ones took their place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { learn } from "../src/learn.js";
import { BUSY_JS } from "../src/shell.js";
import { KEYS } from "../src/store.js";
import { baitSuggestions, LIMITS } from "../src/suggest.js";
import { normalizeRules } from "../src/rules.js";
import { tick, OFTEN_DAYS } from "../src/daily.js";

const T = 1798250000;
// `clear` paths asked for by addresses caught elsewhere, `unsure` ones that were not.
const misses = (clear, unsure) => [
  ...Array.from({ length: clear }, (_, i) => ({ path: `/thing-${i}/one`, type: "Claims to be a browser", n: 9, ips: 6, first: T, last: T })),
  ...Array.from({ length: unsure }, (_, i) => ({ path: `/other-${i}/two`, type: "Claims to be a browser", n: 4, ips: 3, first: T, last: T })),
];

function setUp(clear, unsure) {
  const store = new Map();
  const env = {
    LABYRINTH_KV: { get: async (key, how) => (store.has(key) ? (how ? JSON.parse(store.get(key)) : store.get(key)) : null), put: async (key, value) => void store.set(key, value) },
    LABYRINTH_MISS_AE: {},
    CF_ACCOUNT_ID: "a",
    LABYRINTH_AE_TOKEN: "t",
  };
  const answer = (query) => {
    if (/AS traps/.test(query)) return [{ ip: "192.0.2.1", traps: 3 }];
    if (/AS caught/.test(query)) return Array.from({ length: clear }, (_, i) => ({ path: `/thing-${i}/one`, caught: 6 }));
    if (/blob11 = ''/.test(query)) return misses(clear, unsure);
    return [];
  };
  const visit = async (search, form) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (_, init) => Response.json({ data: answer(String(init.body)) });
    try {
      const url = new URL(`https://s.test/learn${search}`);
      return await learn(new Request(url), env, { base: "", home: "/", url, session: { email: "o@example.com" }, token: "t", ...(form ? { form: new Map(Object.entries(form)) } : {}) });
    } finally {
      globalThis.fetch = real;
    }
  };
  const check = async (now) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (_, init) => Response.json({ data: answer(String(init.body)) });
    try {
      return (await tick(env, { now, check: true })).note;
    } finally {
      globalThis.fetch = real;
    }
  };
  return { store, visit, check };
}

test("the button says how many it checked, trapped and left", async () => {
  const { store, visit } = setUp(5, LIMITS.bait + 3);
  const pressed = await visit("", { do: "run" });
  assert.equal(pressed.status, 303);
  const to = new URL(pressed.headers.get("location"), "https://s.test");
  assert.equal(to.search, "?done=ran&looked=68&trapped=5&named=0&left=60");
  const html = await (await visit(to.search)).text();
  assert.ok(html.includes("Checked 68 paths. Trapped 5 of them by itself. 60 are left for you."));
  assert.ok(html.includes("3 more wait behind these: the list holds 60 paths at a time."));
  assert.ok(html.includes("Show the other 45"), "all of them are on the page");
  assert.equal(JSON.parse(store.get(KEYS.inbox)).more, 3);
  // Pressed again, there is nothing new to trap, and it says so.
  const again = new URL((await visit("", { do: "run" })).headers.get("location"), "https://s.test");
  assert.match(await (await visit(again.search)).text(), /None was clear enough to trap by itself\. 60 are left for you/);
});

test("only numbers are taken from the address", async () => {
  const { visit } = setUp(0, 0);
  for (const search of ["?done=ran", "?done=ran&looked=<b>&trapped=1&named=0&left=0", "?done=ran&looked=1&trapped=x&named=0&left=0"]) {
    const html = await (await visit(search)).text();
    assert.ok(html.includes("Checked. Anything new is listed below."), search);
    assert.ok(!html.includes("<b>&"));
  }
  assert.match(await (await visit("?done=ran&looked=1&trapped=1&named=1&left=0")).text(), /Checked 1 path\. Trapped 1 of them by itself, and named 1 client\. Nothing is left for you\./);
});

test("the button says it is working, and cannot be pressed twice", async () => {
  const { visit } = setUp(0, 0);
  assert.match(await (await visit("")).text(), /data-busy="Checking\. This takes a few seconds\.\.\.">Check for new patterns now/);
  const heard = {};
  const button = { textContent: "Go", dataset: { busy: "Working" }, disabled: false, form: { addEventListener: (what, then) => (heard[what] = then) } };
  new Function("document", "addEventListener", BUSY_JS)({ querySelectorAll: () => [button] }, (what, then) => (heard[what] = then));
  heard.submit();
  assert.deepEqual([button.textContent, button.disabled], ["Working", true]);
  heard.pageshow();
  assert.deepEqual([button.textContent, button.disabled], ["Go", false]);
});

test("a full list still counts what does not fit", () => {
  const tally = {};
  const list = baitSuggestions({ rows: misses(LIMITS.clear + 5, LIMITS.bait + 7), caught: new Map(Array.from({ length: LIMITS.clear + 5 }, (_, i) => [`/thing-${i}/one`, 6])) }, normalizeRules(null), null, 1, tally);
  assert.equal(list.length, LIMITS.clear + LIMITS.bait);
  assert.deepEqual(tally, { looked: LIMITS.clear + LIMITS.bait + 12, more: 7 });
});

test("new paths are looked for hourly for three weeks, then daily, and never when switched off", async () => {
  const { store, check } = setUp(5, 2);
  const now = T * 1000;
  assert.match(await check(now), /7 paths worth trapping; decide: 5 paths trapped/);
  const lines = () => JSON.parse(store.get(KEYS.job)).log.length;
  assert.equal(lines(), 2);
  // Nothing new an hour later: the page's list of runs stays as it was.
  assert.match(await check(now + 3600000), /nothing clear enough/);
  assert.equal(lines(), 2);
  assert.match(await check(now + (OFTEN_DAYS + 1) * 86400000), /once a day is enough/);
  for (const what of ["learning", "deciding"]) {
    store.set(KEYS.rules, JSON.stringify({ v: 1, paused: { [what]: true } }));
    assert.equal(await check(now + 7200000), "switched off");
  }
});
