// Which trap belongs to which mode. A new one fails here until it has its place,
// and then it goes into the table on the wiki's page "Traps" too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRAPS } from "../src/report.js";
import { FAMILIES } from "../src/sent.js";
import { withLabyrinth, forget } from "../src/index.js";
import { forgetJobs } from "../src/jobs.js";
import { KEYS } from "../src/store.js";

// Each needs all that stands before it. Daedalus is a made-up company that has the
// address to itself. Whatever could get a real site flagged as dangerous is behind Minotaur.
const MODES = ["always", "minotaur", "api", "daedalus"];
const MODE_OF = {
  env: "always", git: "always", json: "always", index: "always", sql: "always", yml: "always", toml: "always", settings: "always", api: "always", stream: "always",
  call: "always", model: "always", graphql: "always", exploit: "always", php: "always", note: "always", html: "always", key: "always", gz: "always", tar: "always", big: "always", zip: "always",
  login: "minotaur", locked: "minotaur", company: "minotaur",
  rest: "api", trail: "api", part: "api", front: "api",
  mail: "daedalus", registry: "daedalus", health: "daedalus", folder: "daedalus", store: "daedalus", builds: "daedalus", queue: "daedalus", old: "daedalus", shell: "daedalus", map: "daedalus", cloud: "daedalus", ask: "daedalus", onward: "daedalus", vite: "daedalus", circle: "daedalus", renew: "daedalus", import: "daedalus", assist: "daedalus", blog: "daedalus",
};
// The same for what is sent to a trap (sent.js). Two of them have a wider kind.
const SENT = { mcp: "always", models: "always", graphql: "always", exploit: "always", login: "minotaur", api: "api", signin: "daedalus", portal: "daedalus", exchange: "daedalus", shell: "daedalus", ask: "daedalus", vite: "daedalus", cloud: "daedalus", import: "daedalus", assist: "daedalus", blog: "daedalus" };

const ASKED = {
  always: "/.env /.git/config /credentials.json /admin/ /backup.sql /config.yml /settings.json /v1/models /sse /config.php /admin/notes.txt /wp-login.php /id_rsa /db.sql.gz /backup.zip /site.tar.gz",
  minotaur: "/intranet/",
  api: "/api/v1/users /swagger/ /docs/overview.md",
  daedalus: "/login /portal /files/ /owa/ /v2/_catalog /actuator /.DS_Store /backup/ /api/v1/export/invoices.csv /api/v1/queue/4021 /portal/app.js.map /requests /.s3cfg /api/v1/payouts /git/floor/raw/main/deploy/keys.txt /portal/import /api/v1/import/orders /api/v1/import/2207 /portal/assist /api/v1/keys/renew",
};
const SEED = "0123456789abcdef".repeat(4);
const people = ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" }));
const STORY = { name: "Example Co", app: "floor", people, servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-ci-1", use: "Builds" }] };
console.log = () => {};

// The kind of trap that answered, or "" for the site's own answer.
async function kindAt(mode, path, body) {
  forget();
  forgetJobs();
  const [rows, waits] = [[], []];
  const level = MODES.indexOf(mode);
  const site = { host: "firm.test", name: "", at: 1, ...(level > 0 ? { minotaur: true } : {}), ...(level > 1 ? { api: true, names: ["mail", "backup"].map((name) => ({ name, at: 1 })) } : {}) };
  const env = {
    LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), ...(level > 2 ? { LABYRINTH_COMPANY_HOSTS: "firm.test" } : {}),
    LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? { v: 1, sites: [site] } : null) },
  };
  const headers = { "cf-connecting-ip": "203.0.113.9", "user-agent": "x/1", ...(body ? { "content-type": "application/json", "content-length": String(body.length) } : {}) };
  const own = { fetch: async () => new Response("the site", { status: 404 }) };
  const res = await withLabyrinth(own, level > 2 ? { story: STORY } : {}).fetch(new Request(`https://firm.test${path}`, { method: body ? "POST" : "GET", body, headers }), env, { waitUntil: (p) => waits.push(p) });
  await res.text();
  await Promise.all(waits);
  return rows.length ? rows[0].blobs[1] : "";
}

test("every trap has its mode", () => {
  assert.deepEqual(Object.keys(TRAPS).filter((kind) => !Object.hasOwn(MODE_OF, kind)), [], "give the new trap its mode, here and on the wiki");
  assert.deepEqual(Object.keys(MODE_OF).filter((kind) => !Object.hasOwn(TRAPS, kind)), []);
  for (const f of FAMILIES) {
    assert.ok(Object.hasOwn(SENT, f.name), f.name);
    // An attack that is sent to a made-up company is held there at any address.
    if (f.name === "exploit") continue;
    assert.equal(f.company ? "daedalus" : f.api ? "api" : f.wild ? "minotaur" : "always", SENT[f.name], f.name);
  }
});

test("a trap answers in its mode and in those above it, and in none below", async () => {
  for (const [least, paths] of Object.entries(ASKED)) {
    for (const path of paths.split(" ")) {
      for (const mode of MODES) {
        const kind = await kindAt(mode, path);
        const at = `${path} in ${mode}`;
        if (MODES.indexOf(mode) >= MODES.indexOf(least)) assert.ok(kind, at);
        // Below it another trap may stand there, but only one of that mode.
        if (kind) assert.ok(MODES.indexOf(MODE_OF[kind]) <= MODES.indexOf(mode), `${at}: ${kind}`);
        else assert.ok(MODES.indexOf(mode) < MODES.indexOf(least), at);
      }
    }
  }
  const login = JSON.stringify({ username: "a", password: "b" });
  assert.deepEqual([await kindAt("always", "/wp-login.php", login), await kindAt("minotaur", "/wp-login.php", login)], ["", "login"]);
  assert.deepEqual([await kindAt("minotaur", "/api/v1/auth/login", login), await kindAt("api", "/api/v1/auth/login", login)], ["", "rest"]);
});
