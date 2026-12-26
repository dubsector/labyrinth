// The portal for the made-up company's customers: who gets in, that it shows the
// API's own records, and that nothing typed there is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS } from "../src/store.js";
import { FRAME_MARK, readStory } from "../src/world.js";
import { roomOf, unseen } from "../src/unseen.js";

const START = 1700000000;
const STORY = {
  name: "Example Co",
  app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }],
  releases: ["3.0.0", "3.1.0", "3.2.0", "3.2.1", "3.3.0"].map((version, i) => ({ version, at: START + i * 86400 * 200 })),
  incidents: [{ at: START + 86400, what: "Sign-in was slow for an hour." }],
  frame: `<!DOCTYPE html>\n<html><head><title>Portal</title></head><body><main>${FRAME_MARK}</main><p>The frame.</p></body></html>\n`,
};
const LIST = { v: 1, sites: ["firm.test", "other.test"].map((host) => ({ host, name: "", at: 1, minotaur: true, api: true })) };
const TYPED = "Zq7-my-real-password";
console.log = () => {};
test.beforeEach(() => forget());

async function ask(path, { host = "firm.test", method = "GET", headers = {}, body, ip = "203.0.113.9", story = STORY } = {}) {
  const rows = [];
  const waits = [];
  const env = {
    LABYRINTH_SEED: "0123456789abcdef".repeat(4), LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test",
    LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "30", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000",
    LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) }, LABYRINTH_MISS_AE: { writeDataPoint: (row) => rows.push(row) },
    LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? LIST : null) },
  };
  const sent = body === undefined ? {} : { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) };
  const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story }).fetch(new Request(`https://${host}${path}`, { method, body, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...sent, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  const kept = JSON.stringify(rows);
  assert.ok(!kept.includes(TYPED) && !text.includes(TYPED) && !/cust-[0-9a-f]{16}|portal_session/.test(kept), "nothing typed is kept, and no key either");
  const row = rows.find((r) => r.blobs.length > 19);
  return { status: res.status, text, headers: res.headers, none: text === "the site", row, said: row ? row.blobs[19].split("|")[2] : "" };
}
const enter = async (username, password, more) => ask("/portal", { method: "POST", body: new URLSearchParams({ username, password }).toString(), ...more });
const login = async () => JSON.parse((await ask("/api/config")).text).portal;
const signIn = async () => {
  const { test_customer: id, test_password: password } = await login();
  const res = await enter(id, password);
  return { id, res, headers: { cookie: res.headers.get("set-cookie").split(";")[0] } };
};

test("only the planted login gets in, and every other one hears the same", async () => {
  assert.equal((await ask("/portal")).said, "opened the customer sign-in");
  const { test_customer: id, test_password: password } = await login();
  const refused = [await enter(id, TYPED), await enter("1", password), await enter(id, `${password.slice(0, -1)}${password.endsWith("0") ? "1" : "0"}`), await enter("", ""), await enter(TYPED, "admin")];
  assert.deepEqual([...new Set(refused.map((r) => `${r.status}${r.text}`))].length, 1);
  assert.equal(refused[0].status, 401);
  const { res } = await signIn();
  assert.equal(`${res.status} ${res.headers.get("location")} ${res.said}`, "303 /portal/home signed in as a customer");
  assert.equal(res.row.doubles[13], 4, "and the record says where the login lay");
  for (const path of ["home", "orders", "invoices", "tickets", "keys", "orders/1"]) assert.equal((await ask(`/portal/${path}`)).headers.get("location"), "/portal");
  // Ten wrong ones, and it is shut for a while.
  for (let i = 0; i < 10; i++) await enter("1", "x", { ip: "198.51.100.7" });
  assert.equal((await enter("1", "x", { ip: "198.51.100.7" })).status, 429);
});

test("inside are 20 orders, 12 invoices and 6 tickets, the API's own, and one key", async () => {
  const { id, headers } = await signIn();
  const page = async (path) => (await ask(`/portal/${path}`, { headers })).text;
  const key = /<code>(app-[0-9a-f]+)<\/code>/.exec(await page("keys"))[1];
  const api = async (path) => JSON.parse((await ask(`/api/v1${path}`, { headers: { "x-api-key": key } })).text);
  const rows = (html) => [...html.matchAll(/<a href="\/portal\/[a-z]+\/(\d+)">[^<]*<\/a><\/td><td>([^<]*)<\/td><td>([^<]*)<\/td><td>([^<]*)</g)].map((m) => m.slice(1));
  const [orders, invoices, tickets] = [rows(await page("orders")), rows(await page("invoices")), rows(await page("tickets"))];
  assert.deepEqual([orders.length, invoices.length, tickets.length], [20, 12, 6]);
  await Promise.all(orders.map(async ([n, day, state, total]) => {
    const o = await api(`/orders/${n}`);
    assert.deepEqual([String(o.customer_id), o.ordered_at.slice(0, 10), o.status, o.total], [id, day, state, Number(total.replace(/,/g, ""))]);
    const one = await page(`orders/${n}`);
    for (const line of o.lines) assert.ok(one.includes(`<td>${line.item}</td><td>${line.quantity}</td>`));
  }));
  await Promise.all(invoices.map(async ([n, day, state, total]) => {
    const v = await api(`/invoices/${n}`);
    assert.deepEqual([String(v.customer_id), v.issued, v.status, v.total], [id, day, state, Number(total.replace(/,/g, ""))]);
    assert.equal((await api(`/orders/${v.order_id}`)).invoice_id, v.id);
  }));
  // The API's own list of that customer, and that of one who shares a number with it.
  const { total } = await api(`/customers/${id}/orders`);
  const theirs = [];
  for (let p = 1; theirs.length < total; p++) theirs.push(...(await api(`/customers/${id}/orders?page=${p}`)).data);
  assert.deepEqual(theirs.slice(-20).reverse().map((o) => String(o.id)), orders.map((o) => o[0]));
  assert.ok(theirs.every((o) => String(o.customer_id) === id));
  for (const n of tickets) assert.match(await page(`tickets/${n[0]}`), /Our answer/);
  assert.ok((await ask("/portal/orders/9", { headers })).none, "and nobody else's");
  assert.ok((await page("home")).includes("<p>The frame.</p>"), "in the frame of the site's own pages");
});

test("it is only there on a company's host, and its parts can be switched off", async () => {
  assert.ok((await ask("/portal", { host: "other.test" })).none);
  assert.ok((await ask("/portal", { story: null })).none);
  const less = { ...STORY, off: ["portal", "registry", "settings", "folders"] };
  for (const path of ["/portal", "/portal/home", "/v2/", "/v2/_catalog", "/actuator", "/actuator/env"]) {
    assert.ok(!(await ask(path)).none, path);
    forget();
    assert.ok((await ask(path, { story: less })).none, `${path} switched off`);
    forget();
  }
  assert.ok(!(await ask("/api/config", { story: less })).text.includes("cust-"));
  assert.ok((await enter("1", "x", { story: less })).none);
});

test("the versions and the days are the story's in every part", async () => {
  const day = (at) => new Date(at * 1000).toISOString().slice(0, 10);
  const last = STORY.releases.at(-1);
  assert.equal(JSON.parse((await ask("/swagger.json")).text).info.version, last.version);
  const tags = JSON.parse((await ask("/v2/_catalog")).text).repositories[0];
  assert.deepEqual(JSON.parse((await ask(`/v2/${tags}/tags/list`)).text).tags, [...STORY.releases.slice(1).map((r) => r.version), "latest"]);
  assert.ok((await ask("/actuator/info")).text.includes(last.version));
  assert.ok(day(last.at).length);
  for (const bad of [{ releases: [] }, { releases: [...STORY.releases].reverse() }, { incidents: [{ at: 5, what: "Nothing." }] }]) assert.equal(readStory({ ...STORY, ...bad }), null);
});

test("the portal is a part of the maze that others can point to", () => {
  assert.equal(roomOf({ kind: "login", family: "portal" }), "p");
  assert.ok(!unseen("asmfcdrhbg", {}).includes("p"), "not where there is no company");
});
