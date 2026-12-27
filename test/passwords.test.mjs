// Marked passwords: each network is shown its own, one that is used is known
// again wherever it turns up, and nothing else that is sent leaves a trace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth } from "../src/index.js";
import { createLures } from "../src/lures.js";
import { placeName, placeNumber } from "../src/planted.js";
import { usesOf, useInWords } from "../src/reaction.js";
import { ROOMS } from "../src/way.js";
import { faults } from "./lint.mjs";

const KEY = "k".repeat(40);
const A = "203.0.113.9";
const B = "198.51.100.7";
const FORMAT = /app-[0-9a-f]{20}/;
const SECRET = "Zq7-my-real-password";

async function ask(path, { ip = A, json, headers = {}, mode = "notes", key = KEY } = {}) {
  const rows = [];
  const waits = [];
  const env = { LABYRINTH_DELAY_MS: "20", LABYRINTH_KEY: key, LABYRINTH_LURES: mode, LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) } };
  const body = json === undefined ? undefined : JSON.stringify(json);
  const request = new Request(`https://site.test${path}`, {
    method: body ? "POST" : "GET",
    body,
    headers: { "cf-connecting-ip": ip, "user-agent": "probe/1.0", ...(body ? { "content-type": "application/json", "content-length": String(body.length) } : {}), ...headers },
  });
  const site = withLabyrinth(async () => new Response("site", { status: 404 }));
  const res = await site.fetch(request, env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  return { status: res.status, text, rows, lure: rows.map((r) => [r.doubles[5], r.doubles[6], r.doubles[7]])[0] };
}
const tool = (name, args = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

test("a dotenv and a settings file show a password of the network's own", async () => {
  const env = await ask("/.env");
  const mine = FORMAT.exec(env.text)[0];
  // With the door it opens, which every site answers for, and never a login.
  assert.match(env.text, /^APP_ADMIN_PASSWORD=app-[0-9a-f]{20}\nVAULT_PATH=\/mcp$/m);
  assert.equal(FORMAT.exec((await ask("/.env")).text)[0], mine);
  // Another place has another one, the same each time.
  const other = JSON.parse((await ask("/config.json")).text).admin_password;
  assert.match(other, FORMAT);
  assert.notEqual(other, mine);
  assert.equal(JSON.parse((await ask("/config.json")).text).admin_password, other);
  assert.notEqual(FORMAT.exec((await ask("/.env", { ip: B })).text)[0], mine);
  assert.ok(env.rows[0].blobs[16].includes("P1"));
  assert.ok(!FORMAT.test((await ask("/.env", { mode: "off" })).text));
  assert.ok(!FORMAT.test((await ask("/.env", { key: "" })).text));
  // No provider's key looks like it, and no scanner of leaked keys knows it.
  assert.deepEqual(faults({ kind: "env", type: "text/plain", status: 200, headers: new Headers({ "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow" }), bytes: new TextEncoder().encode(`APP_ADMIN_PASSWORD=${mine}\n`) }, { urls: [] }), []);
});

test("one that is used is known again, by whom it was shown to and wherever it is", async () => {
  const mine = FORMAT.exec((await ask("/.env")).text)[0];
  const basic = `Basic ${btoa(`admin:${mine}`)}`;
  for (const headers of [{ authorization: `Bearer ${mine}` }, { authorization: basic }, { "x-api-key": mine }]) {
    assert.deepEqual((await ask("/v1/chat/completions", { json: {}, headers })).lure, [20, 1, 0]);
    assert.deepEqual((await ask("/api/tags", { headers })).lure, [20, 1, 0]);
  }
  assert.deepEqual((await ask("/mcp", { ip: B, json: tool("get_secret", { name: mine }) })).lure, [20, 0, 0]);
  // Changed in one digit, it is any other word.
  const wrong = mine.slice(0, -1) + (mine.endsWith("0") ? "1" : "0");
  assert.deepEqual((await ask("/mcp", { json: tool("get_secret", { name: wrong }) })).lure, [0, 0, 0]);
  // Made for one site, it is nothing on another.
  const lures = createLures({ key: KEY, mode: "notes" });
  assert.equal(lures.marked(mine, { host: "other.test", ip: A, now: Date.now() }), null);
  assert.equal(lures.marked(mine, { host: "site.test", ip: A, now: Date.now() }).id, "P1");
});

test("the vault opens to one, a few times in a row and then no more", async () => {
  let password = FORMAT.exec((await ask("/.env")).text)[0];
  const seen = new Set([password]);
  for (let i = 0; i < 3; i++) {
    const got = await ask("/mcp", { json: tool("get_secret", { name: "prod/mail" }), headers: { authorization: `Bearer ${password}` } });
    assert.ok(got.rows[0].blobs[16].includes("P1"));
    password = FORMAT.exec(got.text)[0];
    assert.ok(!seen.has(password));
    seen.add(password);
  }
  const last = await ask("/mcp", { json: tool("get_secret", { name: "prod/mail" }), headers: { authorization: `Bearer ${password}` } });
  assert.deepEqual(last.lure, [20, 1, 3]);
  assert.ok(!FORMAT.test(last.text));
  assert.ok(!FORMAT.test((await ask("/mcp", { json: tool("get_secret", { name: "prod/mail" }) })).text));
  // A file read through the tool server has the same password in it as a GET.
  assert.ok(seen.has(FORMAT.exec((await ask("/mcp", { json: tool("read_file", { path: "/srv/app/.env" }) })).text)[0]));
});

test("the one in the folder that a note names says so when it is used", async () => {
  const [, folder] = /handover-([0-9a-f]{20})/.exec((await ask("/.env")).text);
  const env = await ask(`/ops/handover-${folder}/prod.env`);
  const key = /^APP_ADMIN_PASSWORD=(\S+)$/m.exec(env.text)[1];
  const live = await ask(`/ops/handover-${folder}/live.json`, { ip: B });
  assert.equal(JSON.parse(live.text).admin_password, key);
  const keys = (got) => got.rows[0].doubles.slice(11, 15);
  const place = placeNumber("handover");
  const [, tag] = keys(env);
  assert.ok(tag > 0 && keys(live)[1] !== tag);
  assert.deepEqual([keys(env), keys(live)], [[place, tag, 0, 0], [place, keys(live)[1], 0, 0]]);

  // It opens what the others open, and is the network's whose note it was.
  const opens = { json: tool("get_secret", { name: "prod/mail" }), headers: { authorization: `Bearer ${key}` } };
  const own = await ask("/mcp", opens);
  assert.match(own.text, FORMAT);
  assert.deepEqual([own.lure, keys(own)], [[20, 1, 0], [placeNumber("vault"), tag, place, tag]]);
  const passed = await ask("/mcp", { ...opens, ip: B });
  assert.deepEqual([passed.lure, keys(passed).slice(2)], [[20, 0, 0], [place, tag]]);
  assert.ok(!JSON.stringify([...env.rows, ...own.rows, ...passed.rows]).includes(key.slice(4)), "no key is written down");

  // On the pages.
  assert.equal(placeName(place), "the settings in the handover folder");
  assert.ok(ROOMS.files.places.includes(place));
  const step = { t: 1_800_000_000, ms: 0, site: "site.test", used: place, from: tag, net: tag };
  assert.deepEqual(useInWords(usesOf([step])[0]), ["", "The settings in the handover folder"]);
  assert.match(useInWords(usesOf([{ ...step, net: 1 + tag }])[0])[0], /^Passed on$/);
});

test("any other password is neither kept nor repeated", async () => {
  const headers = { authorization: `Bearer ${SECRET}`, "x-api-key": SECRET };
  for (const asked of [["/mcp", { json: tool("get_secret", { name: SECRET }), headers }], ["/v1/chat/completions", { json: { model: SECRET }, headers }], ["/.env", { headers }], ["/api/tags", { headers: { authorization: `Basic ${btoa(`a:${SECRET}`)}` } }]]) {
    const got = await ask(...asked);
    assert.equal(got.rows.length, 1);
    assert.equal(got.lure[0], 0);
    const all = JSON.stringify(got.rows) + got.text;
    assert.ok(!all.includes(SECRET) && !all.includes(btoa(`a:${SECRET}`)), asked[0]);
  }
});

test("a person in a browser is told from a tool that borrows a browser's name", async () => {
  const { byHand } = await import("../src/record.js");
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const real = { "user-agent": chrome, "accept-language": "en-US,en;q=0.9", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
  const says = (headers, httpProtocol = "HTTP/2", method = "GET") => byHand({ method, headers: new Headers(headers), cf: { httpProtocol } });
  assert.equal(says(real), true);
  assert.equal(says(real, "HTTP/3"), true);
  assert.equal(says(real, "HTTP/1.1"), false);
  assert.equal(says(real, ""), false);
  assert.equal(says(real, "HTTP/2", "POST"), false);
  for (const name of ["accept-language", "sec-fetch-mode", "sec-fetch-dest", "user-agent"]) assert.equal(says(Object.fromEntries(Object.entries(real).filter(([k]) => k !== name))), false, name);
  for (const ua of ["curl/8.5.0", chrome.replace("Chrome/", "HeadlessChrome/"), "Mozilla/5.0 (compatible; Googlebot/2.1) Chrome/143.0 Safari/537.36"]) assert.equal(says({ ...real, "user-agent": ua }), false, ua);
});
