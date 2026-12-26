// Which steps of the setup are done, and which comes next.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupState } from "../src/setup.js";

const bound = { LABYRINTH_KV: {}, LABYRINTH_AE: {}, LABYRINTH_MISS_AE: {} };
const keyed = { ...bound, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "SECRET", LABYRINTH_DASHBOARD_HOST: "lab.example.com" };
const rows = (...hosts) => ({ rows: hosts.map((host) => ({ host, seen: 5 })) });
const of = (env, more) => setupState(env, { host: "lab.example.com", email: "o@example.com", ...more });
const step = (state, id) => state.steps.find((s) => s.id === id);

test("fresh from the button, signed in: the key comes next", () => {
  const state = of(bound, { active: { rows: [], error: "the secrets for reading the recorded probes are not set" } });
  assert.deepEqual([state.left, state.next, step(state, "numbers").missing, step(state, "site").why], [2, "numbers", ["CF_ACCOUNT_ID", "LABYRINTH_AE_TOKEN"], "unknown"]);
  assert.deepEqual(state.extras, { history: false, lures: false, raw: false, outside: false });
});

test("a key that is refused is not the same as Cloudflare being away", () => {
  for (const [error, why] of [["SQL 403: {bad SECRET}", "refused"], ["SQL 401: x", "refused"], ["SQL 503: x", "away"], ["fetch failed", "away"], ["SQL 429: x", "away"]]) {
    const state = of(keyed, { active: { rows: [], error } });
    assert.deepEqual([step(state, "numbers").why, state.next], [why, "numbers"], error);
    assert.ok(!JSON.stringify(state).includes("SECRET"), "neither the key nor what was answered");
  }
});

test("only another site counts, and the dashboard's own host has to be set first", () => {
  assert.deepEqual([step(of(keyed, { active: rows("lab.example.com") }), "site").why, step(of(keyed, { active: { rows: [{ host: "example.com", seen: 0 }] } }), "site").why], ["none", "none"]);
  assert.equal(step(of({ ...keyed, LABYRINTH_DASHBOARD_HOST: "" }, { active: rows("lab.example.com") }), "site").why, "host");
  const done = of(keyed, { active: rows("lab.example.com", "example.com", "shop.example") });
  assert.deepEqual([done.left, done.next, step(done, "site").sites], [0, "", 2]);
});

test("what is missing, how the login works, and the extras", () => {
  assert.deepEqual(step(of({ LABYRINTH_KV: {} }), "deployed").missing, ["LABYRINTH_AE", "LABYRINTH_MISS_AE"]);
  assert.deepEqual([step(of(bound), "login").how, step(of(bound), "login").open], ["server", true]);
  const access = step(of({ ...bound, LABYRINTH_ACCESS_TEAM: "t", LABYRINTH_ACCESS_AUD: "ab".repeat(32), LABYRINTH_ALLOWED_EMAILS: "o@example.com" }), "login");
  assert.deepEqual([access.how, access.open, access.email], ["access", false, "o@example.com"]);
  const extras = (env, switches) => of({ ...bound, ...env }, { switches }).extras;
  assert.deepEqual(extras({ LABYRINTH_DB: {}, LABYRINTH_ARCHIVE: {}, LABYRINTH_KEY: "k".repeat(32) }, { shodan: true }), { history: true, lures: true, raw: true, outside: true });
  assert.equal(extras({}, { abuse: true }).outside, false, "that one needs a key");
});
