// Names that send on to the door of a module, on a made-up company only (onward.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KINDS, makePages, makeStory } from "../src/company-kit.js";
import { MOST, NAMES, namesAt } from "../src/onward.js";
import { PARTS } from "../src/sites-list.js";
import { KEYS } from "../src/store.js";
import { ASKED, SWITCHED, isOffIn } from "../src/world.js";
import { lastWords } from "../src/way.js";

const STORY = {
  name: "Example Co", app: "floor",
  people: ["Ann", "Ben", "Cid", "Dan", "Eve"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const EVERY = Object.keys(NAMES);
// All of its names but the mail server's, which has nothing but mail.
const HOSTS = ["", "www.", ...PARTS.filter((name) => name !== "mail").map((name) => `${name}.`)];
const seedOf = (i) => String(i).padStart(4, "0").repeat(16);
console.log = () => {};
test.beforeEach(() => forget());

let visitor = 0;
function firm({ seed = seedOf(1), names = PARTS, on = ["onward"], off = [], host = "firm.test", site = {}, ms = ["2", "1", "3"], story = { ...STORY, on, off } } = {}) {
  const kv = { get: async (key) => (key === KEYS.sites ? { v: 1, sites: [{ host, name: "", at: 1, minotaur: true, api: true, names: names.map((name) => ({ name, at: 1 })), ...site }] } : null) };
  // `at` is a name in front of the domain, or a whole address.
  return async (at, path = "", { method = "GET", ip = `2001:db8:${(++visitor).toString(16)}::1`, ...more } = {}) => {
    const [rows, waits] = [[], []];
    const env = {
      LABYRINTH_SEED: seed, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: "firm.test,www.firm.test",
      LABYRINTH_DELAY_MS: ms[0], LABYRINTH_MIN_DELAY_MS: ms[1], LABYRINTH_MAX_DELAY_MS: ms[2], LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) }, LABYRINTH_KV: kv,
    };
    const url = at.startsWith("https://") ? at : `https://${at}${host}${path}`;
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, story ? { story } : {}).fetch(new Request(url, { method, headers: { "cf-connecting-ip": ip, "user-agent": "x/1", ...more.headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows[0] || null;
    return { url, status: res.status, to: res.headers.get("location"), type: res.headers.get("content-type"), text, none: text === "the site", row, kind: row ? row.blobs[1] : "", said: row ? row.blobs[19] : "" };
  };
}
// Which names send on at a host, found by asking for all of them.
async function sending(ask, at) {
  const all = await Promise.all(EVERY.map(async (name) => [name, await ask(at, name)]));
  return new Map(all.filter(([, got]) => got.kind === "onward"));
}
const same = (got) => [got.status, got.to, got.kind, got.type];

test("on every host two or three names send on, in one step, to a door that answers by itself", async () => {
  const [used, doors] = [new Set(), new Set()];
  for (let i = 0; i < 24; i++) {
    forget();
    const ask = firm({ seed: seedOf(i) });
    assert.equal((await sending(ask, "mail.")).size, 0, "the mail server has nothing but mail");
    await Promise.all(HOSTS.map(async (at) => {
      const those = await sending(ask, at);
      assert.ok(those.size >= 2 && those.size <= MOST, `${at} ${those.size}`);
      const to = new Set();
      for (const [name, got] of those) {
        assert.equal(got.status, 302, name);
        const url = new URL(got.to, got.url);
        assert.match(url.hostname, /^(?:[a-z]+\.)?firm\.test$/);
        assert.match(got.said, new RegExp(`^GET\\|onward\\|sent on from ${name} to the [A-Za-z -]+\\|onward$`));
        const door = await ask(url.href);
        assert.ok(door.status >= 200 && door.status < 300, `${got.url} ${got.to} ${door.status}`);
        assert.ok(!door.none && door.text.length > 40, got.to);
        assert.ok(door.said.includes(`by a redirect from ${name}|`), `${got.to}: ${door.said}`);
        // Nothing else about the door changes.
        const plain = await ask(`${url.origin}${url.pathname}`);
        assert.deepEqual([door.status, door.kind, door.type], [plain.status, plain.kind, plain.type]);
        assert.doesNotMatch(plain.said, /redirect/);
        used.add(name);
        to.add(url.host + url.pathname);
      }
      doors.add([...to].sort().join());
      assert.equal(to.size, those.size, "each to another door");
    }));
  }
  assert.deepEqual([...used].sort(), [...EVERY].sort(), "each name is some host's");
  assert.ok(doors.size > 100);
});

test("the same names for good, whoever asks, with or without www or a slash at the end", async () => {
  const ask = firm();
  for (const at of ["", "docs."]) {
    const those = await sending(ask, at);
    forget();
    const again = await sending(ask, at);
    assert.deepEqual([...again].map(([name, got]) => [name, got.to]), [...those].map(([name, got]) => [name, got.to]));
    for (const [name, got] of those) assert.deepEqual(same(await ask(at, `${name}/`)), same(got));
  }
  assert.deepEqual([...(await sending(ask, "www."))].map(([, got]) => got.to), [...(await sending(ask, ""))].map(([, got]) => got.to));
  // The choice is the installation's own.
  const picks = new Set();
  for (let i = 0; i < 20; i++) {
    forget();
    picks.add([...(await sending(firm({ seed: seedOf(i) }), "")).keys()].join());
  }
  assert.ok(picks.size > 15, String(picks.size));
});

test("the mail server answers and records as it did", async () => {
  const [without, sent] = [[], []];
  for (let i = 0; i < 6; i++) {
    for (const on of [[], ["onward"]]) {
      forget();
      const ask = firm({ seed: seedOf(i), on });
      const all = await Promise.all(EVERY.map(async (name) => [name, ...same(await ask("mail.", name, { ip: "203.0.113.9" }))]));
      (on.length ? sent : without).push(all);
    }
  }
  assert.deepEqual(sent, without);
});

test("a HEAD says the same as a GET", async () => {
  const ask = firm();
  for (const [name, got] of await sending(ask, "")) {
    const head = await ask("", name, { method: "HEAD" });
    assert.deepEqual([head.status, head.to, head.text], [302, got.to, ""]);
  }
});

test("it is over in less than two seconds, whatever the waits of the others are", async () => {
  const those = [...(await sending(firm(), "")).keys()];
  const ask = firm({ ms: ["60000", "50000", "120000"] });
  const took = await Promise.all(those.map(async (name) => {
    const began = performance.now();
    const got = await ask("", name);
    assert.equal(got.status, 302, name);
    assert.ok(got.row.doubles[3] > 700 && got.row.doubles[3] <= 2000, String(got.row.doubles[3]));
    return performance.now() - began;
  }));
  assert.ok(took.length >= 2 && took.every((ms) => ms < 2500), took.join());
});

test("a door that is off, or whose address was not added, is not sent to", async () => {
  const part = { backup: "https://backup.", ci: "https://ci.", docs: "https://docs.", old: "https://old.", status: "https://status." };
  const all = async (more) => {
    const out = [];
    for (let i = 0; i < 12; i++) {
      forget();
      const ask = firm({ seed: seedOf(i), ...more });
      for (const at of ["", "staging."]) for (const [, got] of await sending(ask, at)) out.push(got.to);
    }
    return out;
  };
  assert.ok((await all({ names: ["staging"] })).every((to) => to.startsWith("/")), "no other name was added");
  for (const [id, start] of Object.entries(part)) assert.ok(!(await all({ off: [id] })).some((to) => to.startsWith(start)), id);
  for (const [id, start] of [["signin", "/login"], ["portal", "/portal"], ["api", "/swagger/"], ["api", "/api/v1/"], ["line", "/api/v1/"], ["ask", "/requests"]]) assert.ok(!(await all({ off: [id] })).some((to) => to.startsWith(start)), id);
});

test("switched off, or on a site that is real, every name answers as it did", async () => {
  assert.ok(SWITCHED.includes("onward") && ASKED.includes("onward"));
  assert.equal(isOffIn({}, "onward"), true, "off until the owner asks for it");
  for (const more of [{ on: [] }, { on: ["onward"], off: ["onward"] }, { host: "plain.test" }, { story: null }, { site: { minotaur: false } }, { site: { api: false } }]) {
    forget();
    const ask = firm(more);
    for (const at of ["", "docs."]) assert.equal((await sending(ask, at)).size, 0, JSON.stringify(more));
    const { said } = await ask("", "/login?next=/admin");
    assert.doesNotMatch(said, /redirect/);
  }
  // Those that are not chosen answer the same with it as without.
  const [without, those] = [[], new Set((await sending(firm(), "")).keys())];
  for (const on of [[], ["onward"]]) {
    forget();
    const ask = firm({ on });
    const got = [];
    for (const name of [...EVERY, "/", "/login", "/portal", "/server-status", "/backup", "/v2", "/admin/config.php"]) if (!those.has(name)) got.push([name, ...same(await ask("", name, { ip: "203.0.113.9" }))]);
    without.push(got);
  }
  assert.deepEqual(without[1], without[0]);
});

test("nothing else answers to one of the names, or links to it", async () => {
  const ask = firm({ on: [] });
  for (const at of HOSTS) {
    for (const got of await Promise.all(EVERY.map((name) => ask(at, name)))) assert.ok(got.status === 404 || got.kind === "index", `${got.url}: ${got.status} ${got.kind}`);
  }
  const link = new RegExp(`(?:href|src|action)="(?:https://[a-z.]*firm\\.test)?(?:${EVERY.join("|")})/?"`);
  for (const [at, path] of [["", "/login"], ["", "/portal"], ["", "/swagger/"], ["", "/intranet/"], ["", "/requests"], ["", "/docs/overview.md"], ...HOSTS.map((one) => [one, "/"])]) assert.doesNotMatch((await ask(at, path)).text, link, at + path);
  // Nor is one a page of the company, but for /status, which is left alone there.
  for (const { id } of KINDS) {
    for (let i = 0; i < 40; i++) {
      const { pages } = makePages(makeStory(`seed ${i} ${"x".repeat(40)}`, "firm.test", { name: "Example Co", kind: id, site: i % 2 ? "full" : "small", made: 1798300000 }));
      for (const path of Object.keys(pages)) assert.ok(path === "/status" || !EVERY.includes(path), path);
    }
  }
  for (let i = 0; i < 40; i++) for (const part of ["main", "staging", "dev"]) assert.ok(!namesAt(seedOf(i), "firm.test", part).has("/status"));
});

test("an attack at one of them is still an attack, and a made-up origin is not written down", async () => {
  const ask = firm();
  const [name] = (await sending(ask, "")).keys();
  assert.equal((await ask("", `${name}?a=../../../../etc/passwd`)).kind, "exploit");
  for (const word of ["next", "return_to", "continue"]) for (const from of ["/nowhere", "<b>", "constructor", ""]) assert.doesNotMatch((await ask("", `/login?${word}=${encodeURIComponent(from)}`)).said, /redirect/);
  // Any of the names may send on to the sign-in (places.js), but only there.
  assert.ok((await Promise.all(["next", "return_to", "continue"].map((word) => ask("", `/login?${word}=/queue`)))).some((got) => /by a redirect from \/queue/.test(got.said)));
  assert.doesNotMatch((await Promise.all(["next", "return_to", "continue"].map((word) => ask("", `/portal?${word}=/queue`)))).map((got) => got.said).join(), /redirect/);
});

test("where somebody stopped is said without the way it came", () => {
  assert.equal(lastWords("signin", "GET|signin|opened the staff sign-in, by a redirect from /admin|login"), "Staff sign-in: opened the staff sign-in");
  assert.equal(lastWords("api", "GET||by a redirect from /api/v2|rest"), "API");
});
