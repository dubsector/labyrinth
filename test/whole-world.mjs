// A made-up company from one end to the other, for the tests that let weeks go by (experiments-whole, texts-whole): the clock, chance that is
// the same in every run, a real SQLite in place of D1, a small stand-in for Analytics Engine, the Worker of the company and the dashboard of
// its owner. Nothing leaves this machine. Each test file runs by itself, so each has one of its own.
import { mock } from "node:test";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dashboard } from "../src/dashboard.js";
import { withLabyrinth } from "../src/index.js";
import { KEYS } from "../src/store.js";

export const [HOUR, DAY] = [3600, 86400];
export const at = (text) => Date.parse(text) / 1000;
export const dayOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
export const UPDATE = at("2027-01-10T00:00:00Z");
export const SEED = "0123456789abcdef".repeat(4);
export const SECRET = "k".repeat(40);
export const OWNER = "owner@site.test";

// ---- time, chance and the two databases ------------------------------------------------------------------

console.log = () => {};
mock.timers.enable({ apis: ["Date"], now: UPDATE * 1000 });
const real = { set: globalThis.setTimeout };
// Nobody waits here: whoever sleeps for so long moves the clock by as much. A timer that only guards something is a
// real one, and is never due.
const isSleep = (run) => /\[native code\]/.test(String(run));
globalThis.setTimeout = (run, ms, ...more) => {
  if (!isSleep(run)) return real.set(run, ms, ...more).unref();
  mock.timers.setTime(Date.now() + ms);
  return setImmediate(run, ...more);
};
let seed = 4;
export const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
Math.random = random;
// The salt of the names as well, so that every run of this test is the same.
crypto.getRandomValues = (bytes) => bytes.fill(0).map(() => Math.floor(random() * 256));

export const db = new DatabaseSync(":memory:");
// How much one run asks for: calls of any kind, those of them that leave Cloudflare, and statements of the database, of which a batch has several.
export const used = { calls: 0, outside: 0, statements: 0 };
const wrap = (text, values = []) => {
  const all = async () => (used.calls++, used.statements++, { results: db.prepare(text).all(...values).map((r) => ({ ...r })), meta: {} });
  return { bind: (...more) => wrap(text, more), all, first: async () => (used.calls++, used.statements++, db.prepare(text).get(...values) || null), run: async () => (used.calls++, used.statements++, { results: [], meta: { changes: Number(db.prepare(text).run(...values).changes) } }), now: () => (used.statements++, db.prepare(text).all(...values)) };
};
const D1 = {
  prepare: (text) => wrap(text),
  async batch(list) {
    used.calls++;
    db.exec("BEGIN");
    try {
      const out = list.map((one) => ({ results: one.now(), meta: {} }));
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  },
};
export const rowsOf = (text, ...values) => db.prepare(text).all(...values).map((r) => ({ ...r }));

export const engine = new DatabaseSync(":memory:");
const [BLOBS, DOUBLES] = ["blob", "double"].map((name) => Array.from({ length: 20 }, (_, i) => `${name}${i + 1}`));
engine.exec(`CREATE TABLE labyrinth (timestamp INTEGER, index1 TEXT, _sample_interval INTEGER, ${BLOBS.map((b) => `${b} TEXT`).join(", ")}, ${DOUBLES.map((d) => `${d} REAL`).join(", ")}); CREATE INDEX t ON labyrinth (timestamp)`);
engine.function("toUnixTimestamp", { deterministic: true }, (t) => t);
engine.function("startsWith", { deterministic: true }, (a, b) => (String(a).startsWith(b) ? 1 : 0));
const PUT = engine.prepare(`INSERT INTO labyrinth VALUES (?, ?, 1, ${[...BLOBS, ...DOUBLES].map(() => "?").join(", ")})`);
export const record = (t, ip, blobs, doubles) => PUT.run(Math.floor(t), ip, ...BLOBS.map((_, i) => String(blobs[i] ?? "")), ...DOUBLES.map((_, i) => Number(doubles[i]) || 0));

// Claude is a stand-in as well, where a test has one: claude.answers(body) gives a Response, throws, or never comes to an end.
export const claude = { answers: null };
globalThis.fetch = async (url, init) => {
  used.calls++, used.outside++;
  if (claude.answers && url === "https://api.anthropic.com/v1/messages") return claude.answers(JSON.parse(init.body));
  if (String(url).endsWith("/openid-configuration")) return Response.json({ issuer: "https://id.test", authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token", jwks_uri: "https://id.test/jwks" });
  if (/analytics_engine\/sql$/.test(String(url))) return Response.json({ data: engine.prepare(String(init.body).replace(/ FORMAT JSON$/, "")).all().map((r) => ({ ...r })) });
  throw new Error(`nobody asks ${url}`);
};

// ---- the company, its visitors and its owner --------------------------------------------------------------

const names = ["api", "staging", "docs", "backup", "ci", "old", "portal"].map((name) => ({ name, at: 1 }));
export const store = new Map([
  [KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, daedalus: 1, names }] })],
  [KEYS.settings, JSON.stringify({ v: 1, ready: true })],
]);
const KV = {
  get: async (key, how) => (used.calls++, store.has(key) ? (how && (how.type || how) === "json" ? JSON.parse(store.get(key)) : store.get(key)) : null),
  put: async (key, value) => (used.calls++, void store.set(key, String(value))),
  delete: async (key) => void store.delete(key),
};
export const doc = (key) => JSON.parse(store.get(key) || "null");
export const STORY = {
  name: "Example Co", app: "floor", on: ["onward"],
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const workerOf = (story) => withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story });
let worker = workerOf(STORY);
export const setStory = (story) => void (worker = workerOf(story));
let last = null;
export const SITE = {
  LABYRINTH_SEED: SEED, LABYRINTH_KEY: SECRET, LABYRINTH_COMPANY_HOSTS: "firm.test", LABYRINTH_DB: D1, LABYRINTH_KV: KV, LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
  LABYRINTH_AE: { writeDataPoint: ({ blobs, doubles, indexes }) => (record(Date.now() / 1000, indexes[0], blobs, doubles), (last = { t: Math.floor(Date.now() / 1000), blobs, doubles })) },
};
export const LAB = {
  LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_DB: D1, LABYRINTH_KV: KV,
  OIDC_ISSUER: "https://id.test", OIDC_CLIENT_ID: "c", OIDC_CLIENT_SECRET: "s", LABYRINTH_COOKIE_SECRET: SECRET, LABYRINTH_ALLOWED_EMAILS: OWNER,
};
export const seconds = () => Date.now() / 1000;
export const setClock = (t) => t > seconds() && mock.timers.setTime(Math.round(t * 1000));

// `tls` is what Cloudflare says of the program that asks, where a test needs two that differ in nothing else.
export const requestOf = (url, ip, ua, { method = "GET", body, headers = {}, tls = "" } = {}) => {
  const request = new Request(url, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": ua, ...headers } });
  return tls ? Object.defineProperty(request, "cf", { value: { tlsClientCiphersSha1: tls } }) : request;
};
// One request of a bot that gives up after so many seconds.
export async function ask(url, { ip, ua, patience = Infinity, ...more }) {
  const waits = [];
  const began = seconds();
  last = null;
  const res = await worker.fetch(requestOf(url, ip, ua, more), SITE, { waitUntil: (p) => waits.push(p) });
  const pieces = [];
  let whole = true;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pieces.push(value);
      if (seconds() - began <= patience) continue;
      whole = false;
      await reader.cancel();
      break;
    }
  }
  for (let i = 0; i < waits.length; i++) await waits[i];
  return { status: res.status, headers: Object.fromEntries(res.headers), pieces: pieces.map((piece) => piece.length), to: res.headers.get("location") || "", text: Buffer.concat(pieces).toString(), first: pieces.length ? Buffer.from(pieces[0]).toString() : "", whole, row: last };
}

const b64 = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");
export function lab(path, form = null) {
  const exp = Math.floor(seconds()) + 3600;
  const payload = Buffer.from(JSON.stringify({ email: OWNER, at: Date.now(), exp, proved: Date.now() })).toString("base64url");
  const headers = { cookie: `labyrinth_session=${payload}.${b64(payload)}`, "cf-connecting-ip": "203.0.113.7" };
  if (!form) return dashboard(new Request(`https://lab.test${path}`, { headers }), LAB);
  const body = new URLSearchParams({ token: b64(`form.${OWNER}.${exp}`), ...form }).toString();
  return dashboard(new Request(`https://lab.test${path}`, { method: "POST", body, headers: { ...headers, origin: "https://lab.test", "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) } }), LAB);
}
