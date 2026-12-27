import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECK_JS, sites } from "../src/sites.js";
import { cleanHost, normalizeSites, applySite, siteNames, wildSites, oneSite, addressOf, nameOf, partOf, isAdded, PARTS, LIMITS } from "../src/sites-list.js";
import { checkFor, answerCheck } from "../src/check.js";
import { withoutIgnored, KEYS, CHECK_IP } from "../src/store.js";
import worker from "../worker.js";

const SECRET = "c".repeat(40);
const base = { LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DASHBOARD_PATH: "/", LABYRINTH_COOKIE_SECRET: SECRET };

test("an address is taken as people paste it, and nothing else passes", () => {
  for (const [given, host] of [["example.com", "example.com"], [" https://Shop.Example.com/cart?x=1 ", "shop.example.com"], ["http://a-b.test:8080/", "a-b.test"], ["example.com.", "example.com"]]) assert.equal(cleanHost(given), host, given);
  for (const bad of ["", "localhost", "192.0.2.1", "a b.com", "-a.com", "x'.com", "exa_mple.com", "a..b", "https://", "<b>.com", null, "a".repeat(120) + ".com", "[::1]"]) assert.equal(cleanHost(bad), "", String(bad));
});

test("sites are added, renamed and removed, and a damaged list is only made smaller", () => {
  let { doc } = applySite(null, { do: "save", host: "https://example.com/", name: " My <shop>\u202e " }, 5);
  assert.deepEqual(doc.sites, [{ host: "example.com", name: "My <shop>", at: 5 }]);
  ({ doc } = applySite(doc, { do: "save", host: "example.com", name: "Shop" }, 9));
  assert.deepEqual([...siteNames(doc)], [["example.com", "Shop"]]);
  assert.ok(applySite(doc, { do: "save", host: "nope" }).error);
  assert.ok(applySite(doc, { do: "drop", host: "example.com" }).error);
  ({ doc } = applySite(doc, { do: "remove", host: "example.com" }));
  assert.deepEqual([doc.sites, doc.gone], [[], ["example.com"]]);
  assert.deepEqual(applySite(doc, { do: "save", host: "example.com" }).doc.gone, [], "adding it again brings it back");
  ({ doc } = applySite(doc, { do: "save", host: "example.com", name: "Shop" }));
  let many = null;
  for (let i = 0; i < LIMITS.sites; i++) many = applySite(many, { do: "save", host: `s${i}.test` }).doc;
  assert.match(applySite(many, { do: "save", host: "one-more.test" }).error, /already/);
  assert.deepEqual(normalizeSites({ v: 1, sites: [null, { host: "x" }, { host: "ok.test", name: 7 }, { host: "ok.test" }] }).sites, [{ host: "ok.test", name: "7", at: 0 }]);
});

test("a domain and its www address are one site", () => {
  for (const [host, one] of [["www.shop.test", "shop.test"], ["shop.test", "shop.test"], ["www.com", "www.com"], ["www2.shop.test", "www2.shop.test"], ["www.www.shop.test", "www.shop.test"], ["", ""]]) assert.equal(oneSite(host), one, host);
  // Two entries become one. Minotaur mode is on only if it was on for both.
  const both = (a, b) => normalizeSites({ v: 1, sites: [{ host: "shop.test", at: 9, ...a }, { host: "www.shop.test", name: "Shop", at: 5, ...b }] }).sites;
  assert.deepEqual(both({ minotaur: true }, { minotaur: true }), [{ host: "shop.test", name: "Shop", at: 5, minotaur: true }]);
  assert.deepEqual(both({ minotaur: true }, {}), [{ host: "shop.test", name: "Shop", at: 5 }]);
  assert.deepEqual(both({}, { minotaur: true }), [{ host: "shop.test", name: "Shop", at: 5 }]);
  // One switch, whichever of the two is named, and one that takes both away.
  let { doc } = applySite(null, { do: "minotaur", host: "www.shop.test" }, 1);
  assert.deepEqual([...wildSites(doc)], ["shop.test"]);
  assert.deepEqual(doc.sites.map(addressOf), ["www.shop.test"], "only www is known so far");
  ({ doc } = applySite(doc, { do: "save", host: "shop.test", name: "Shop" }, 2));
  assert.deepEqual([doc.sites.map(addressOf), nameOf(siteNames(doc), "www.shop.test"), nameOf(siteNames(doc), "www.other.test")], [["shop.test"], "Shop", "other.test"]);
  assert.deepEqual([...wildSites(applySite(doc, { do: "calm", host: "www.shop.test" }).doc)], []);
  assert.deepEqual(applySite(doc, { do: "remove", host: "www.shop.test" }).doc, { v: 1, sites: [], gone: ["shop.test"] });
  // Two servers with a key each both go on working.
  const [k1, k2] = ["a".repeat(64), "b".repeat(64)];
  const keyed = both({ key: k1 }, { key: k2 });
  assert.deepEqual(keyed.map((s) => [s.host, s.key]), [["shop.test", k1], ["www.shop.test", k2]]);
  assert.deepEqual(normalizeSites({ v: 1, sites: keyed }).sites, keyed, "and stay so when saved");
  assert.equal(applySite({ v: 1, sites: keyed }, { do: "pause", host: "www.shop.test" }).doc.sites.map((s) => s.paused).join(), "false,true");
});

// Ask the real Worker, in front of a site that answers `status`.
async function ask(url, { status = 404, env = {}, headers = {} } = {}) {
  const real = globalThis.fetch;
  const points = [];
  globalThis.fetch = async () => new Response("the site", { status });
  try {
    const res = await worker.fetch(new Request(url, { headers }), { ...base, LABYRINTH_AE: { writeDataPoint: (p) => points.push(p) }, ...env }, { waitUntil() {} });
    return { res, text: await res.text(), points };
  } finally {
    globalThis.fetch = real;
  }
}

test("a check is answered in front of the site it was made for, and saves a marked hit", async () => {
  const { path, id } = await checkFor(SECRET, "shop.test");
  const { res, text, points } = await ask(`https://shop.test${path}`, { headers: { origin: "https://lab.test" } });
  assert.deepEqual(JSON.parse(text), { labyrinth: true, status: 404, saving: true, off: false });
  assert.equal(res.headers.get("access-control-allow-origin"), "https://lab.test");
  assert.equal(points.length, 1);
  assert.deepEqual([points[0].indexes[0], points[0].blobs[8], points[0].blobs[11]], [CHECK_IP, "shop.test", id]);
  assert.ok(withoutIgnored({}).includes(`'${CHECK_IP}'`), "and every query leaves it out");
  // A site that never says 404 is told apart, and nothing is saved for it.
  const soft = await ask(`https://shop.test${path}`, { status: 200 });
  assert.equal(JSON.parse(soft.text).status, 200);
  assert.equal(soft.points.length, 0);
});

test("without a good seal the address is the site's own business", async () => {
  const { path } = await checkFor(SECRET, "shop.test");
  const old = await checkFor(SECRET, "shop.test", Date.now() - 10 * 60000);
  const ahead = await checkFor(SECRET, "shop.test", Date.now() + 3600000);
  const other = await checkFor("d".repeat(40), "shop.test");
  for (const url of [`https://other.test${path}`, `https://shop.test${path.slice(0, -1)}0x`, `https://shop.test${old.path}`, `https://shop.test${ahead.path}`, `https://shop.test${other.path}`, "https://shop.test/labyrinth-check/"]) {
    const { text, points } = await ask(url, { status: 200 });
    assert.equal(text, "the site", url);
    assert.equal(points.length, 0);
  }
  assert.equal(await answerCheck(new Request(`https://shop.test${path}`), {}, new URL(`https://shop.test${path}`), 404), null, "no secret, no answer");
});

test("the page lists sites added and sites only seen, and escapes what they are called", async () => {
  const store = new Map([[KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "shop.test", name: '"><img src=x>', at: 1 }] })]]);
  const kv = { get: async (k, o) => (store.has(k) ? (o && o.type === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
  const env = { ...base, LABYRINTH_KV: kv, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t", LABYRINTH_MISS_AE: {} };
  const real = globalThis.fetch;
  const sent = [];
  const t = Math.floor(Date.now() / 1000) - 60;
  globalThis.fetch = async (u, init) => {
    const q = String(init.body);
    sent.push(q);
    if (/count\(\) AS n/.test(q)) return Response.json({ data: [{ n: 1 }] });
    return Response.json({ data: /blob9/.test(q) ? [{ site: "seen.test", n: 1234, last: t }, { site: "x'; DROP", n: 1, last: t }] : [{ site: "shop.test", last: t }] });
  };
  const show = (query = "", form) => sites(new Request("https://lab.test/sites"), env, { base: "", session: { email: "o@s.test", exp: 9e9 }, token: "tok", url: new URL(`https://lab.test/sites${query}`), form });
  try {
    const res = await show();
    const html = await res.text();
    assert.ok(!html.includes("<img src=x>"));
    assert.match(html, /<td>seen\.test<\/td><td[^>]*>Active<br><span class="quieter">Not checked for flags yet<\/span><\/td>/);
    assert.match(html, /<td>shop\.test<\/td><td[^>]*>Active<br>.*?<\/td><td data-v="0">never<\/td>/);
    assert.ok(!html.includes("DROP"));
    const policy = res.headers.get("content-security-policy");
    assert.match(policy, /connect-src 'self' https:\/\/shop\.test https:\/\/seen\.test;/);
    assert.deepEqual(await (await show("?arrived=0123456789abcdef")).json(), { arrived: true });
    const before = sent.length;
    assert.deepEqual(await (await show("?arrived=x' OR 1=1")).json(), { arrived: null });
    assert.equal(sent.length, before, "nothing but hex is ever asked about");
    assert.equal((await show("", new Map([["do", "save"], ["host", "new.test"], ["name", "New"]]))).status, 303);
    assert.equal(JSON.parse(store.get(KEYS.sites)).sites.length, 2);
    // One that was only seen can be removed as well, and stays gone.
    assert.equal((await show("", new Map([["do", "remove"], ["host", "seen.test"]]))).status, 303);
    assert.ok(!(await (await show()).text()).includes("<td>seen.test</td>"));
    const bad = await show("", new Map([["do", "save"], ["host", "??"]]));
    assert.equal(bad.status, 400);
  } finally {
    globalThis.fetch = real;
  }
});

test("hits on both addresses land in one row, and one filter covers them", async () => {
  const kv = { get: async (k) => (k === KEYS.sites ? { v: 1, sites: ["shop.test", "www.shop.test"].map((host) => ({ host, name: "", at: 1, minotaur: true })) } : null), put: async () => {} };
  const env = { ...base, LABYRINTH_KV: kv, CF_ACCOUNT_ID: "a", LABYRINTH_AE_TOKEN: "t" };
  const real = globalThis.fetch;
  const t = Math.floor(Date.now() / 1000) - 60;
  const queries = [];
  globalThis.fetch = async (u, init) => Response.json({ data: /AS site/.test(String(init.body)) ? [{ site: "www.shop.test", n: 30, last: t }, { site: "shop.test", n: 12, last: t - 5 }, { site: "www.only.test", n: 3, last: t }] : [] });
  try {
    const res = await sites(new Request("https://lab.test/sites"), env, { base: "", session: { email: "o@s.test", exp: 9e9 }, token: "tok", url: new URL("https://lab.test/sites") });
    const html = await res.text();
    assert.equal(html.match(/data-check=/g).length, 2);
    assert.match(html, /shop\.test<br><span class="quieter">and www\.shop\.test<\/span>/);
    assert.match(html, />42</);
    assert.equal(html.match(/title="Minotaur mode is on\. Press to turn it off"/g).length, 1);
    assert.match(res.headers.get("content-security-policy"), /connect-src 'self' https:\/\/shop\.test https:\/\/www\.only\.test;/, "a site with only www is checked there");
  } finally {
    globalThis.fetch = real;
  }
  const { collect } = await import("../src/report.js");
  const got = await collect(async (q) => (queries.push(q), []), { dataset: "d", site: "www.shop.test" });
  assert.equal(got.site, "shop.test");
  assert.ok(queries.some((q) => q.includes("blob9 IN ('shop.test', 'www.shop.test')")));
});

test("Activity offers every site on the list, also before it has caught anything", async () => {
  const { render } = await import("../src/report.js");
  const { answers, world } = await import("../tools/fixtures.mjs");
  const now = Math.floor(Date.UTC(2026, 11, 20, 14) / 1000);
  const results = answers(world({ now, probes: 60 }));
  const seen = results.sites.rows.map((r) => r.k);
  const listed = normalizeSites({ v: 1, sites: [{ host: "new.test", name: "New <one>" }], gone: [seen[0]] });
  const html = render({ key: "7d", range: { label: "7 days", days: 7, bucket: 21600, per: "6 hours" }, site: "", results }, { base: "/", now, names: siteNames(listed), listed });
  const nav = html.split('aria-label="Site">')[1].split("</nav>")[0];
  assert.match(nav, /site=new\.test">New &lt;one&gt; <span class="n">0<\/span>/);
  assert.ok(!nav.includes(seen[0]), "one taken off the list is not offered");
  assert.ok(seen.length < 2 || nav.includes(`${seen[1]} <span class="n">`));
  // The busiest first, with what counts as one site added up.
  results.sites.rows = [{ k: "one.test", n: 50 }, { k: "www.two.test", n: 40 }, { k: "two.test", n: 30 }];
  const sorted = render({ key: "7d", range: { label: "7 days", days: 7, bucket: 21600, per: "6 hours" }, site: "", results }, { base: "/", now, names: siteNames(listed), listed });
  const order = [...sorted.split('aria-label="Site">')[1].split("</nav>")[0].matchAll(/site=([a-z.]+)">[^<]*(?:&lt;[^<]*)? <span class="n">(\d+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(order, [["two.test", "70"], ["one.test", "50"], ["new.test", "0"]]);
});

test("a check carries on when the page is loaded again", async () => {
  const session = new Map();
  let clock = 1000000;
  let arrived = false;
  const asked = [];
  // One load of the page: the script over a stand-in for the few things it touches.
  const load = () => {
    const out = { textContent: "", className: "" };
    const button = { dataset: { check: "https://shop.test/labyrinth-check/1-a", id: "0123456789abcdef" }, disabled: false, closest: () => ({ querySelector: () => out }), addEventListener: (_, run) => (button.click = run) };
    let gone = false;
    const fake = {
      document: { querySelectorAll: (q) => (q === "[data-check]" ? [button] : []) },
      sessionStorage: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => void session.set(k, v) },
      location: { pathname: "/sites" },
      Date: { now: () => clock },
      setTimeout: (run) => setImmediate(() => ((clock += 10000), run())),
      fetch: async (url) => {
        if (gone) throw new Error("the page was left");
        asked.push(url);
        return url.startsWith("https://") ? { ok: true, json: async () => ({ labyrinth: true, status: 404, saving: true }) } : { ok: true, json: async () => ({ arrived }) };
      },
    };
    new Function(...Object.keys(fake), CHECK_JS)(...Object.values(fake));
    return { out, button, leave: () => (gone = true) };
  };
  const settle = async (page, wanted) => {
    for (let i = 0; i < 200 && !wanted.test(page.out.textContent); i++) await new Promise((r) => setImmediate(r));
    assert.match(page.out.textContent, wanted);
  };
  const first = load();
  first.button.click();
  await settle(first, /Waiting for the test hit/);
  first.leave();
  await settle(first, /could not be finished/);
  const second = load();
  assert.match(second.out.textContent, /Waiting for the test hit/);
  assert.equal(second.button.disabled, true);
  arrived = true;
  await settle(second, /^Connected/);
  const sent = asked.length;
  assert.match(load().out.textContent, /^Connected/, "and what it found is still there");
  assert.equal(asked.length, sent, "without asking again");
  clock += 700000;
  assert.equal(load().out.textContent, "", "but not for ever");
});

test("a name of a made-up company answers from its first minute, before it is on the list, and a retired one never", () => {
  const site = (more) => ({ host: "firm.test", name: "", at: 1, minotaur: true, api: true, names: [{ name: "api", at: 1 }, { name: "ci", at: 1, gone: 2 }], ...more });
  normalizeSites({ v: 1, sites: [site({ daedalus: 1 })] });
  assert.deepEqual(PARTS.filter((name) => partOf(`${name}.firm.test`) !== name), ["ci"]);
  assert.deepEqual(PARTS.filter((name) => isAdded(`${name}.firm.test`)), ["api"], "nothing points to one before it is there");
  // One that only answers early can still be a site of its own, and is then left alone.
  const saved = applySite({ v: 1, sites: [site({ daedalus: 1 })] }, { do: "save", host: "mail.firm.test", name: "Post" }, 5);
  assert.deepEqual(normalizeSites(saved.doc).sites.map((s) => s.host).sort(), ["firm.test", "mail.firm.test"]);
  assert.equal(partOf("mail.firm.test"), "main");
  assert.match(applySite({ v: 1, sites: [site({ daedalus: 1 })] }, { do: "save", host: "api.firm.test" }, 5).error, /one of the names/);
  assert.ok(applySite({ v: 1, sites: [site({ daedalus: 1 })] }, { do: "calm", host: "mail.firm.test" }, 5).doc.sites.find((s) => s.host === "firm.test").minotaur);
  // Any other site: those that were added, and the next on offer.
  normalizeSites({ v: 1, sites: [site()] });
  assert.deepEqual(PARTS.filter((name) => partOf(`${name}.firm.test`) === name), ["api", "staging"]);
  normalizeSites({ v: 1, sites: [site({ daedalus: 1, minotaur: false })] });
  assert.deepEqual(PARTS.filter((name) => partOf(`${name}.firm.test`) === name), []);
  normalizeSites({ v: 1, sites: [] });
});
