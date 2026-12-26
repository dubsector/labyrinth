import { test } from "node:test";
import assert from "node:assert/strict";
import { isNewer, checkRelease, newerVersion } from "../src/update.js";
import { heading } from "../src/shell.js";
import { KEYS } from "../src/store.js";
import { DASHBOARD_VERSION } from "../src/version.js";

const NOW = Date.UTC(2026, 11, 25, 12);
function setup(location, more = {}) {
  const store = new Map();
  const asked = [];
  const env = { LABYRINTH_KV: { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) }, ...more };
  const run = async (now = NOW) => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      asked.push([url, init]);
      if (location instanceof Error) throw location;
      return new Response(null, { status: 302, headers: { location } });
    };
    try {
      return await checkRelease(env, { now });
    } finally {
      globalThis.fetch = real;
    }
  };
  return { env, store, asked, run };
}
const tag = (v) => `https://github.com/dubsector/labyrinth/releases/tag/dashboard-v${v}`;

test("only a higher version is newer", () => {
  for (const [there, here, yes] of [["0.8.0", "0.7.0", true], ["0.7.1", "0.7.0", true], ["1.0.0", "0.9.9", true], ["0.10.0", "0.9.0", true], ["0.7.0", "0.7.0", false], ["0.6.9", "0.7.0", false], ["", "0.7.0", false], ["9.9.9<b>", "0.7.0", false]]) assert.equal(isNewer(there, here), yes, there);
});

test("GitHub is asked once a day, and told nothing", async () => {
  const { env, asked, run } = setup(tag("99.0.0"));
  assert.equal(await run(), "newest is 99.0.0");
  assert.equal(await run(NOW + 3600000), "asked already today");
  await run(NOW + 86400000);
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[0][1].headers, { "user-agent": "labyrinth" });
  assert.ok(!/\?/.test(asked[0][0]));
  assert.equal(await newerVersion(env), "99.0.0");
  assert.equal(await newerVersion({ ...env, LABYRINTH_UPDATE_CHECK_OFF: "1" }), "");
});

test("anything that is not a dashboard release changes nothing", async () => {
  for (const odd of [tag("9.9.9") + "/x", "https://github.com/dubsector/labyrinth/releases/tag/trap-v9.9.9", tag("9.9.9<b>"), "", new Error("away")]) {
    const { env, store, run } = setup(odd);
    store.set(KEYS.release, JSON.stringify({ v: 1, at: 0, version: "88.0.0" }));
    assert.equal(await run(), "no answer");
    assert.equal(await newerVersion(env), "88.0.0", "what was known stays");
  }
  const off = setup(tag("99.0.0"), { LABYRINTH_UPDATE_CHECK_OFF: "1" });
  assert.equal(await off.run(), "skipped");
  assert.equal(off.asked.length, 0);
});

test("the line is at the top only when there is something to say", async () => {
  assert.ok(!heading({ email: "o@s.test" }, "", "home").includes("is out"));
  const html = heading({ email: "o@s.test", newer: "99.0.0" }, "", "home");
  assert.match(html, /<b>Version 99\.0\.0 is out\.<\/b>/);
  assert.ok(html.includes(DASHBOARD_VERSION) && html.includes("#updating-a-dashboard"));
});
