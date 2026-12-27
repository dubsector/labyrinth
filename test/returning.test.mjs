// Networks that come back: who they are, and what they find changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLures } from "../src/lures.js";
import { labyrinth } from "../src/trap.js";
import { mcpReply } from "../src/replies.js";
import { stagesFrom, stagesOf, noteReturning } from "../src/returning.js";
import { KEYS } from "../src/store.js";
import { faults } from "./lint.mjs";

const KEY = "k".repeat(40);
const NOW = Date.UTC(2026, 11, 25, 12);
const DAY = 86400;
const IP = "203.0.113.9";
const at = (stage) => createLures({ key: KEY, mode: "notes", stageOf: (network) => (network === "203.0.113" ? stage : 1) });
async function ask(path, lures, ip = IP) {
  let hit = null;
  const res = labyrinth(new Request(`https://site.test${path}`, { headers: { "cf-connecting-ip": ip } }), { delayMs: 1, maxMs: 5, lures, onHit: (h) => (hit = h) });
  if (!res) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, type: res.headers.get("content-type"), kind: hit.kind, bytes, text: new TextDecoder().decode(bytes), hit };
}
const passwordIn = (page) => /app-[0-9a-f]{20}/.exec(page.text)[0];

test("a stage comes from the days between a network's first and last probe", () => {
  const rows = [
    { ip: "203.0.113.1", first: 100000, last: 100000 + 3600 },
    { ip: "203.0.113.2", first: 100000 + 2 * DAY, last: 100000 + 2 * DAY },
    { ip: "198.51.100.7", first: 100000, last: 100000 + 9 * DAY },
    { ip: "192.0.2.1", first: 100000, last: 100000 + 7200 },
    { ip: "<script>", first: 1, last: 9e6 },
    { ip: "", first: 1, last: 9e6 },
  ];
  assert.deepEqual(stagesFrom(rows), { "203.0.113": 2, "198.51.100": 3 });
  const many = Array.from({ length: 900 }, (_, i) => ({ ip: `10.${i >> 8}.${i & 255}.1`, first: 1, last: 9e6 }));
  assert.equal(Object.keys(stagesFrom(many)).length, 500);
  for (const bad of [null, 5, "x", {}, { networks: 7 }, { networks: { "a b": 2, "192.0.2": 9, "198.51.100": "2" } }]) assert.equal(stagesOf(bad).size, 0);
});

test("the hourly run writes only when somebody's stage changed", async () => {
  const store = new Map();
  let writes = 0;
  const env = { CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => (writes++, store.set(k, v)) } };
  const real = globalThis.fetch;
  let last = 2 * DAY + 5;
  globalThis.fetch = async () => Response.json({ data: [{ ip: IP, first: 5, last }] });
  try {
    await noteReturning(env);
    await noteReturning(env);
    assert.equal(writes, 1);
    assert.deepEqual([...stagesOf(JSON.parse(store.get(KEYS.returning)))], [["203.0.113", 2]]);
    last = 6 * DAY;
    await noteReturning(env);
    assert.deepEqual([writes, stagesOf(JSON.parse(store.get(KEYS.returning))).get("203.0.113")], [2, 3]);
    assert.equal(await noteReturning({}), "skipped");
  } finally {
    globalThis.fetch = real;
  }
});

test("a network that comes back is shown another password, and its old one is refused", async () => {
  const before = await ask("/.env", at(1));
  const after = await ask("/.env", at(2));
  const [old, fresh] = [passwordIn(before), passwordIn(after)];
  assert.notEqual(old, fresh);
  assert.match(after.text, /# Changed on \d{4}-\d\d-\d\d, the old value was found in use:\nAPP_ADMIN_PASSWORD=/);
  assert.equal((await ask("/.env", at(2), "192.0.2.1")).text, (await ask("/.env", at(1), "192.0.2.1")).text, "nobody else sees a difference");
  assert.deepEqual(faults({ ...after, path: "/.env" }, { urls: ["https://site.test/"] }), []);

  const vault = (password, stage, ip = IP) => {
    const lures = at(stage);
    const who = { host: "site.test", ip, now: NOW };
    const via = lures.marked(password, who);
    const json = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_secret", arguments: { name: "prod/mail" } } };
    const made = mcpReply({ method: "POST", read: true, length: 1, text: "", json }, { who: `site.test|${ip}`, seconds: NOW / 1000, session: "", accept: "application/json", waits: false, bait: () => true, via, planting: { lures, who } });
    return [made.body, made.action, via.id, via.hop];
  };
  assert.match(vault(old, 1)[0], /app-[0-9a-f]{20}/);
  assert.match(vault(old, 2)[0], /Token revoked/);
  assert.deepEqual(vault(old, 2).slice(1), ["tools/call get_secret revoked", "P1", 0]);
  // The new one opens the vault as often as the old one did, and no oftener.
  let password = fresh;
  for (let i = 0; i < 3; i++) password = /app-[0-9a-f]{20}/.exec(vault(password, 2)[0])[0];
  assert.doesNotMatch(vault(password, 2)[0], /app-[0-9a-f]{20}/);
  assert.equal(vault(password, 2)[3], 3);

  // The handover folder shows everybody the same one, so that one goes on working.
  const settings = `/ops/handover-${/handover-([0-9a-f]{20})/.exec(before.text)[1]}/prod.env`;
  const kept = passwordIn(await ask(settings, at(1)));
  assert.equal(passwordIn(await ask(settings, at(2))), kept);
  for (const stage of [1, 2, 3]) assert.match(vault(kept, stage)[0], /app-[0-9a-f]{20}/);
});

test("a network that keeps coming back finds some folders shut, and is told where things went", async () => {
  let shut = 0;
  const names = "app admin api apps assets backup bin build cache cgi-bin client cms code common config content core cron css data db demo dev dist docs download en etc export files fonts forum home html images img inc includes js lang lib log main media modules mysql new old pages portal private public scripts shop site sql src static temp test".split(" ");
  assert.equal(names.length, 60);
  const paths = names.map((name) => `/admin/${name}/backup/storage/private/secrets/db/old/`);
  for (const path of paths) {
    assert.equal((await ask(path, at(2))).status, 200);
    const page = await ask(path, at(3));
    if (page.status === 200) continue;
    shut++;
    assert.equal(page.status, 403);
    assert.match(page.text, /Access was tightened on .*\r\nhandover-[0-9a-f]{20} folder under \/ops\./);
    assert.ok(!/<a /.test(page.text));
    assert.deepEqual(faults({ ...page, path }, { urls: [] }), []);
    assert.equal((await ask(path, at(3))).status, 403, "and it stays shut");
  }
  assert.ok(shut > 8 && shut < 35, String(shut));
  assert.equal((await ask("/admin/config/backup/", at(3))).status, 200, "never the first ones");
});
