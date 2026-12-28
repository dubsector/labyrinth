import { test } from "node:test";
import assert from "node:assert/strict";
import { settings, setup } from "../src/settings.js";
import { noteKey, setupLeft, refusedSince } from "../src/setup.js";
import { normalizeOptions } from "../src/options.js";
import { dashboardPages, KEYS } from "../src/store.js";

const EVIL = `"><img src=x onerror=alert(1)>`;
const SECRETS = { LABYRINTH_AE_TOKEN: "ae-token-value", LABYRINTH_FEED_KEY: "feed-key-value-that-is-long-enough-1", LABYRINTH_NTFY_TOKEN: "tk_ntfy-token-value", ABUSEIPDB_API_KEY: "abuse-key-value" };
const kvOf = (docs = {}) => {
  const store = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, get: async (key, as) => (!store.has(key) ? null : (as && as.type || as) === "json" ? JSON.parse(store.get(key)) : store.get(key)), put: async (key, value) => void store.set(key, value) };
};
const envOf = (docs, more) => ({ LABYRINTH_KV: kvOf(docs), LABYRINTH_AE: {}, LABYRINTH_MISS_AE: {}, CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_DASHBOARD_HOST: "lab.test", ...SECRETS, ...more });
const saved = (env, key) => JSON.parse(env.LABYRINTH_KV.store.get(key) || "null");
const open = (show, env, path, form, query = "") => {
  const url = new URL(`https://lab.test${path}${query}`);
  return show(new Request(url), env, { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "o@example.com" }, token: "tok", form: form ? new URLSearchParams(form) : null });
};
// Cloudflare's SQL answers with one site; anything else goes to `other`.
async function withFetch(sql, other, run) {
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).startsWith("https://api.cloudflare.com/") ? sql(init) : other(String(url), init));
  try {
    return await run();
  } finally {
    globalThis.fetch = before;
  }
}
const nothing = () => assert.fail("nothing else is asked");
const one = () => Response.json({ data: [{ site: "shop.test", n: 5, last: Math.floor(Date.now() / 1000) }] });
const no = () => new Response("Authentication error", { status: 403 });

// Every section, one after another.
const MENU = ["appearance", "tables", "signin", "lookups", "claude", "alerts", "sharing", "about"];
const everything = async (env) => (await Promise.all(MENU.map(async (show) => (await open(settings, env, "/settings", null, `?show=${show}`)).text()))).join("\n");

test("Settings has a menu, shows one section at a time, and comes back to it", async () => {
  const env = envOf({}, { LABYRINTH_CLAUDE_KEY: "claude-key-value" });
  const get = (query) => withFetch(one, nothing, async () => (await open(settings, env, "/settings", null, query)).text());
  for (const show of MENU) {
    const html = await get(`?show=${show}`);
    assert.equal(html.match(/aria-current="true"/g).length, 1);
    assert.ok(html.includes(`<a href="/settings?show=${show}" aria-current="true">`), show);
    assert.equal(html.match(/<section class="card/g).length, 1, show);
    for (const other of MENU) assert.ok(html.includes(`href="/settings?show=${other}"`));
  }
  for (const odd of ["", "?show=nowhere", "?show=constructor", "?show=%3Cimg%3E"]) assert.ok((await get(odd)).includes(`show=appearance" aria-current="true"`), odd);
  const to = async (form) => (await withFetch(one, nothing, () => open(settings, env, "/settings", form))).headers.get("location");
  for (const [what, show] of [["tor", "lookups"], ["share", "sharing"], ["names", "claude"], ["unknown", "claude"]]) assert.equal(await to({ do: "outside", what, on: "1" }), `/settings?show=${show}&done=saved`);
  for (const act of ["constructor", "__proto__"]) assert.equal((await withFetch(one, nothing, () => open(settings, env, "/settings", { do: act }))).status, 400);
});

test("Settings says which secrets are there, and never what they hold", async () => {
  const env = envOf({ [KEYS.settings]: { ntfy: { on: true, server: "https://ntfy.test", topic: "bots" }, feed: { on: true } }, [KEYS.alerts]: { failed: EVIL } });
  const html = await withFetch(one, nothing, () => everything(env));
  for (const [name, value] of Object.entries(SECRETS)) assert.ok(!html.includes(value), name);
  assert.ok(!html.includes("<img"));
  for (const part of ["https://ntfy.test", "Your access token is set, as a Worker secret", "0 of 900 lookups used today", "in front of 1 site.", "/feed?what=block&amp;format=ipset"]) assert.ok(html.includes(part), part);
  const bare = await withFetch(one, nothing, () => everything(envOf({}, { LABYRINTH_FEED_KEY: "", ABUSEIPDB_API_KEY: "", LABYRINTH_NTFY_TOKEN: "" })));
  for (const part of ["LABYRINTH_FEED_KEY", "ABUSEIPDB_API_KEY", "LABYRINTH_NTFY_TOKEN"]) assert.ok(bare.includes(`<code>${part}</code>`), part);
  assert.ok(!bare.includes(`aria-label="Data feed"`), "no switch without a key");
});

test("Settings saves one thing at a time, and says what is wrong", async () => {
  const env = envOf({});
  const press = (form) => withFetch(one, nothing, () => open(settings, env, "/settings", form));
  assert.equal((await press({ do: "font", font: "inter" })).headers.get("location"), "/settings?show=appearance&done=saved");
  assert.equal((await press({ do: "theme", theme: "paper" })).headers.get("location"), "/settings?show=appearance&done=saved");
  assert.equal((await press({ do: "server", server: "https://ntfy.test/", topic: "bots" })).status, 303);
  assert.equal((await press({ do: "ntfy", on: "1" })).status, 303);
  assert.equal((await press({ do: "feed", on: "1" })).status, 303);
  assert.deepEqual(saved(env, KEYS.settings), { v: 1, ready: false, font: "inter", theme: "paper", ntfy: { on: true, server: "https://ntfy.test", topic: "bots" }, feed: { on: true }, claude: null });
  const light = await withFetch(one, nothing, async () => (await open(settings, env, "/settings")).text());
  assert.ok(light.lastIndexOf(":root{color-scheme:light") > light.lastIndexOf(":root{color-scheme:dark"), "the picked colours come last, so they win");
  assert.ok(light.includes(`value="paper" aria-pressed="true"`));
  for (const form of [{ do: "font", font: "__proto__" }, { do: "theme", theme: "constructor" }, { do: "theme" }, { do: "server", server: "http://ntfy.test", topic: "bots" }, { do: "server", server: "https://ntfy.test", topic: EVIL }, { do: "ready", on: "1" }, { do: EVIL }]) {
    const before = env.LABYRINTH_KV.store.get(KEYS.settings);
    const res = await press(form);
    assert.equal(res.status, 400, JSON.stringify(form));
    assert.ok(!(await res.text()).includes("<img"));
    assert.equal(env.LABYRINTH_KV.store.get(KEYS.settings), before);
  }
});

test("Send a test says what went wrong", async () => {
  const env = envOf({ [KEYS.settings]: { ntfy: { server: "https://ntfy.test", topic: "bots" } } });
  const press = (answer) => withFetch(one, (url, init) => (assert.equal(url.replace(/\/$/, ""), "https://ntfy.test"), assert.equal(init.headers.authorization, `Bearer ${SECRETS.LABYRINTH_NTFY_TOKEN}`), answer()), () => open(settings, env, "/settings", { do: "test" }));
  assert.equal((await press(() => Response.json({ event: "message" }))).headers.get("location"), "/settings?show=alerts&done=tested");
  const login = await press(() => new Response(null, { status: 302, headers: { location: "https://team.cloudflareaccess.com/cdn-cgi/access/login" } }));
  assert.equal(login.status, 400);
  assert.match(await login.text(), /Cloudflare&#39;s login page answered|Cloudflare's login page answered/);
});

test("Setup shows the next step, and remembers when it is done", async () => {
  const waiting = envOf({}, { LABYRINTH_AE_TOKEN: "" });
  const html = await withFetch(nothing, nothing, async () => (await open(setup, waiting, "/setup")).text());
  assert.match(html, /2 of 4 done/);
  assert.match(html, /<code>LABYRINTH_AE_TOKEN<\/code>/);
  assert.ok(html.includes("permissionGroupKeys=%5B%7B%22key%22%3A%22account_analytics%22%2C%22type%22%3A%22read%22%7D%5D"));
  assert.ok(!html.includes('href="/campaigns"'), "no tabs that have nothing to show");
  const env = envOf({ [KEYS.key]: { refused: 5 } });
  const done = await withFetch(one, nothing, async () => (await open(setup, env, "/setup")).text());
  assert.match(done, /All done/);
  assert.equal(saved(env, KEYS.settings).ready, true);
  assert.equal(refusedSince(saved(env, KEYS.key)), 0);
  const refused = envOf({});
  assert.match(await withFetch(no, nothing, async () => (await open(setup, refused, "/setup")).text()), /Cloudflare refuses the key/);
  assert.ok(refusedSince(saved(refused, KEYS.key)) > 0);
  assert.equal(await withFetch(nothing, nothing, () => setupLeft(env, normalizeOptions(saved(env, KEYS.settings)), {})), 0, "not asked again");
});

test("the hourly look at the key writes only what changed", async () => {
  const env = envOf({});
  assert.equal(await withFetch(one, nothing, () => noteKey(env)), "works");
  assert.equal(env.LABYRINTH_KV.store.size, 0);
  assert.equal(await withFetch(no, nothing, () => noteKey(env, { now: 7000 })), "refused");
  assert.equal(await withFetch(no, nothing, () => noteKey(env, { now: 9000 })), "refused");
  assert.equal(refusedSince(saved(env, KEYS.key)), 7);
  assert.equal(await withFetch(() => new Response("x", { status: 500 }), nothing, () => noteKey(env)), "Cloudflare did not answer");
  assert.equal(refusedSince(saved(env, KEYS.key)), 7);
  await withFetch(one, nothing, () => noteKey(env));
  assert.equal(refusedSince(saved(env, KEYS.key)), 0);
});

test("Settings shows what Claude cost, and takes a limit in dollars", async () => {
  const now = new Date().toISOString();
  const env = envOf({ [KEYS.spend]: { v: 1, day: now.slice(0, 10), month: now.slice(0, 7), kinds: { names: { month: 1.63, day: 0.33, n: 13, usd: 1.63 }, tools: { month: 0.3, day: 0, n: 6, usd: 0.3 } } } }, { LABYRINTH_CLAUDE_KEY: "claude-key-value", LABYRINTH_CLAUDE_MODEL: EVIL });
  const show = (query = "?show=claude") => withFetch(one, () => Response.json({}), async () => (await open(settings, env, "/settings", null, query)).text());
  const html = await show();
  for (const part of ["This month $1.93 of $20.00. Today $0.33 of $2.00.", "Unknown names: 13 so far, about $0.13 each.", "Tools without a name: 6 so far, about $0.05 each.", "Unknown attacks: none so far.", 'name="month" value="20.00"', 'name="day" value="2.00"']) assert.ok(html.includes(part), part);
  assert.ok(!html.includes("claude-key-value") && !html.includes("<img"));
  const press = (form) => withFetch(one, () => Response.json({}), () => open(settings, env, "/settings", { do: "claude", ...form }));
  assert.equal((await press({ month: "5", day: "0.50" })).status, 303);
  assert.ok((await show()).includes("This month $1.93 of $5.00. Today $0.33 of $0.50."));
  for (const form of [{}, { month: "5" }, { month: "-5", day: "1" }, { month: EVIL, day: "1" }]) assert.equal((await press(form)).status, 400, JSON.stringify(form));
  assert.deepEqual(saved(env, KEYS.settings).claude, { month: 5, day: 0.5, texts: null, note: null });
  // The lines for the maze and the weekly note have limits of their own, which stay as they are where the form does not say them.
  assert.ok(html.includes('name="texts" value="8.00"') && html.includes('name="note" value="2.00"'));
  assert.equal((await press({ month: "5", day: "0.50", texts: "3", note: "0" })).status, 303);
  assert.equal((await press({ month: "6", day: "0.50" })).status, 303);
  assert.deepEqual(saved(env, KEYS.settings).claude, { month: 6, day: 0.5, texts: 3, note: 0 });
  const after = await show();
  for (const part of ['name="texts" value="3.00"', 'name="note" value="0.00"', "New versions for the maze: none so far. This month $0.00 of $3.00.", "they leave $2.00 a month and $0.50 a day to the lookups", "only begun while $0.50 is left, and a note while $0.45 is"]) assert.ok(after.includes(part), part);
  for (const form of [{ texts: "" }, { texts: "-1" }, { note: "1001" }, { note: EVIL }]) assert.equal((await press({ month: "5", day: "1", ...form })).status, 400, JSON.stringify(form));
  assert.deepEqual(saved(env, KEYS.settings).claude, { month: 6, day: 0.5, texts: 3, note: 0 });
  const without = await withFetch(one, nothing, async () => (await open(settings, envOf({}), "/settings", null, "?show=claude")).text());
  assert.ok(!without.includes('name="month"') && without.includes("LABYRINTH_CLAUDE_KEY"));
});
