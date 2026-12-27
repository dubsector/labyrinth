// The full site of a made-up company: that its pages agree with each other and
// with the maze, that no two are alike, and what an owner can change about it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLabyrinth, forget } from "../src/index.js";
import { KEYS, dashboardPages } from "../src/store.js";
import { companyKey, readCompany } from "../src/daedalus.js";
import { KINDS, TEXTS, allFaults, givenOf, lookOf, makePages, makeStory, realNameIn, textFault, toldOf } from "../src/company-kit.js";
import { wizard } from "../src/wizard.js";
import { isBait } from "../src/trap.js";
import { ASKED, SWITCHED } from "../src/world.js";

const HOST = "example.org";
// All features there are. Ten of them need an address of their own.
const ALL = SWITCHED.length;
// Off until the owner asks for them.
const OFF = ASKED.length;
const SEED = "0123456789abcdef".repeat(4);
const MADE = 1798300000;
const story = (seed, more = {}) => makeStory(`${seed} ${"x".repeat(40)}`, HOST, { name: "Example Co", kind: "software", site: "full", made: MADE, ...more });
const day = (at) => new Date(at * 1000).toISOString().slice(0, 10);
console.log = () => {};
test.beforeEach(() => forget());

test("sixty made-up companies of each kind have no fault, and the checker finds one that is put in", () => {
  for (const { id } of KINDS) {
    for (let i = 0; i < 60; i++) {
      const one = story(`seed ${i}`, { kind: id });
      const made = makePages(one);
      assert.deepEqual(allFaults(one, made), []);
      assert.ok(made.titles.length >= 12 && made.titles.length <= 14, made.titles.join());
      for (const path of Object.keys(made.pages)) assert.ok(path === "/" || !isBait(path), path);
      assert.ok(readCompany({ v: 1, host: HOST, story: toldOf(one), contact: "security@example.com", ...made }, HOST));
      assert.ok(one.releases.length >= 8 && one.releases.length <= 12 && one.incidents.length >= 2);
    }
  }
  const one = story("a");
  const made = makePages(one);
  const [v] = one.releases;
  const put = (text) => allFaults(one, { ...made, pages: { ...made.pages, "/": made.pages["/"].replace("</main>", `${text}</main>`) } });
  for (const [text, what] of [
    ["<p>We work with Microsoft.</p>", /real company, Microsoft/], ["<p>They came from Orange.</p>", /real company, Orange/], ["<p>Call 555 123 4567</p>", /phone number/], ["<form></form>", /a form/], ["<script>1</script>", /a form, a script/],
    [`<a href="/nowhere">x</a>`, /link to nowhere, \/nowhere/], [`<a href="#nowhere">x</a>`, /link to nowhere/], ["<p>9.9.9</p>", /never released, 9\.9\.9/], ["<p>4 July 1999</p>", /not in the story/], ["<p>July 4, 1999</p>", /not in the story/], ["<p>1999-07-04</p>", /not in the story/],
  ]) assert.match(put(text).join(), what, text);
  assert.deepEqual(put(`<p>Every orange box is square. ${v.version}, ${day(v.at)}</p>`), []);
});

test("two examples look different and share little", () => {
  const paragraphs = (made) => new Set(Object.values(made.pages).flatMap((html) => [...html.matchAll(/<p[^>]*>([^<]{60,})/g)].map((m) => m[1])));
  const share = (kinds) => {
    const many = Array.from({ length: 60 }, (unused, i) => paragraphs(makePages(story(`s${i}`, { name: `Example ${"ABCDEFG"[i % 7]}x`, kind: kinds[i % kinds.length] }))));
    let [same, all] = [0, 0];
    for (let i = 1; i < many.length; i++) [same, all] = [same + [...many[i]].filter((x) => many[i - 1].has(x)).length, all + many[i].size];
    return same / all;
  };
  const [alike, apart] = [share(["software"]), share(["software", "devices"])];
  assert.ok(alike < 0.33 && apart < 0.25, `${alike} ${apart}`);
  assert.notEqual(lookOf(story("one")), lookOf(story("four")));
  assert.equal(new Set(Array.from({ length: 90 }, (unused, i) => story(`s${i}`).look.layout)).size, 9);
});

// ---- on its domain, and in the wizard --------------------------------------------------

const memory = () => {
  const kept = new Map();
  return {
    kept,
    get: async (key, options) => (!kept.has(key) ? null : options && options.type === "json" ? JSON.parse(kept.get(key)) : kept.get(key)),
    put: async (key, v) => void kept.set(key, v),
    delete: async (key) => void kept.delete(key),
  };
};
const envOf = (kv) => ({ LABYRINTH_KV: kv, LABYRINTH_SEED: SEED, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COOKIE_SECRET: "c".repeat(40), LABYRINTH_ROLE: "dashboard", LABYRINTH_DASHBOARD_HOST: "lab.test", LABYRINTH_DELAY_MS: "20", LABYRINTH_MIN_DELAY_MS: "10", LABYRINTH_MAX_DELAY_MS: "40", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000" });
async function show(env, query = "", form = null) {
  const url = new URL(`https://lab.test/daedalus${query}`);
  const ctx = { url, base: "", home: "/", pages: dashboardPages(""), session: { email: "owner@example.com", exp: 9e9 }, token: "tok" };
  if (form) ctx.form = new URLSearchParams({ host: HOST, ...form });
  const res = await wizard(new Request(url, { method: form ? "POST" : "GET" }), env, ctx);
  const text = await res.text();
  return { status: res.status, to: res.headers.get("location"), text, failed: (/<p class="flash bad">([^<]*)/.exec(text) || [])[1] || "" };
}
const handler = withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) });
async function visit(env, path, init = {}) {
  const waits = [];
  const res = await handler.fetch(new Request(`https://${HOST}${path}`, { ...init, headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x/1", ...(init.headers || {}) } }), env, { waitUntil: (p) => waits.push(p) });
  const text = await res.text();
  await Promise.all(waits);
  return { status: res.status, text, headers: res.headers };
}
const draft = (more) => ({ v: 1, companies: { [HOST]: { host: HOST, empty: true, name: "Example Co", kind: "software", named: true, made: MADE, site: "full", draw: {}, contact: "security@example.com", ...more } } });
// A company that is on, kept by the wizard itself.
async function company() {
  const kv = memory();
  const env = envOf(kv);
  await kv.put(KEYS.companies, JSON.stringify(draft()));
  assert.equal((await show(env, "", { do: "keep" })).status, 303);
  await kv.put(KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: HOST, name: "Example Co", at: 1, minotaur: true, api: true, daedalus: MADE * 1000 }] }));
  return { kv, env, saved: () => JSON.parse(kv.kept.get(companyKey(HOST))) };
}

test("on its own name every link of the portal leads somewhere", async () => {
  const { env, kv } = await company();
  const sites = JSON.parse(kv.kept.get(KEYS.sites));
  sites.sites[0].names = [{ name: "portal", at: MADE * 1000 }, { name: "old", at: MADE * 1000 }];
  await kv.put(KEYS.sites, JSON.stringify(sites));
  forget();
  const at = async (address, init) => { const res = await handler.fetch(new Request(address, { headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x/1" }, ...init }), env, { waitUntil: () => {} }); return { status: res.status, text: await res.text() }; };
  for (const path of ["/portal", "/portal/assist", "/nothing-here"]) {
    const from = `https://portal.${HOST}${path}`;
    const { text } = await at(from);
    const links = [...text.matchAll(/href="([^"#]+)"/g)].map((m) => new URL(m[1], from)).filter((to) => /^https?:$/.test(to.protocol));
    assert.ok(links.length > 8, `${path}: ${links.length}`);
    for (const to of new Set(links.map(String))) assert.ok([200, 302].includes((await at(to)).status), `${path}: ${to}`);
    assert.ok(links.some((to) => to.hostname === HOST));
  }
  // On the domain itself they stay as they are.
  assert.ok(!(await at(`https://${HOST}/portal`)).text.includes(`href="https://${HOST}/about`));
});

test("every link leads somewhere, and what is said twice is the same everywhere", async () => {
  const { env, saved } = await company();
  const { pages, story: told } = saved();
  const links = new Set(Object.values(pages).flatMap((html) => [...html.matchAll(/href="(\/[^"#]*)"/g)].map((m) => m[1])));
  assert.ok(links.has("/portal") && links.has("/swagger/"));
  for (const path of links) assert.equal((await visit(env, path)).status, 200, path);
  const all = Object.values(pages).join("\n");
  const last = told.releases.at(-1).version;
  for (const { version } of told.releases) assert.ok(all.includes(version), version);
  const image = JSON.parse((await visit(env, "/v2/_catalog")).text).repositories[0];
  const { tags } = JSON.parse((await visit(env, `/v2/${image}/tags/list`)).text);
  assert.deepEqual(tags.slice(0, -1), told.releases.slice(1 - tags.length).map((r) => r.version));
  assert.equal(JSON.parse((await visit(env, "/swagger.json")).text).info.version, last);
  assert.ok((await visit(env, "/actuator/info")).text.includes(last));
  const people = (await visit(env, "/intranet/people.html")).text;
  for (const { name } of told.people) assert.ok(all.includes(`<strong>${name}</strong>`) && people.includes(name), name);
  const portal = await visit(env, "/portal");
  assert.ok(/<form class="[\w-]+" method="post" action="\/portal"/.test(portal.text) && portal.text.includes('aria-current="page">Customer sign-in'), "the sign-in is in the site's own frame");
  assert.equal((await visit(env, "/portal", { method: "POST", body: "username=1&password=2", headers: { "content-type": "application/x-www-form-urlencoded", "content-length": "21" } })).status, 401);
  assert.match((await visit(env, "/robots.txt")).text, /Sitemap: https:\/\/example\.org\/sitemap\.xml/);
  for (const path of Object.keys(pages)) assert.ok((await visit(env, "/sitemap.xml")).text.includes(`https://${HOST}${path}<`));
});

test("size, parts and texts can be changed before and after it is on", async () => {
  const { kv, env, saved } = await company();
  const before = saved();
  let page = (await show(env, `?host=${HOST}&open=texts`)).text;
  assert.equal(page.match(/name="t-/g).length, TEXTS.length);
  // The owner's words: only what differs is kept, and it is on every page that says it.
  const words = Object.fromEntries([...page.matchAll(/name="t-([a-z]+)"[^>]*?(?: value="([^"]*)"|>([^<]*)<\/textarea>)/g)].map((m) => [`t-${m[1]}`, (m[2] ?? m[3]).replace(/&#39;/g, "'")]));
  let said = await show(env, "", { do: "texts", ...words, "t-headline": "Boxes, counted “once” & <b>kept</b>", "t-product": "Shelfwise" });
  assert.equal(said.status, 303, said.failed);
  assert.match(said.to, /done=changed/);
  assert.deepEqual(Object.keys(JSON.parse(kv.kept.get(KEYS.companies)).companies[HOST].texts).sort(), ["headline", "product"]);
  assert.ok(saved().pages["/"].includes("Boxes, counted &quot;once&quot; &amp; &lt;b&gt;kept&lt;/b&gt;"));
  assert.ok(Object.values(saved().pages).join().includes(`Shelfwise ${before.story.releases.at(-1).version}`));
  assert.deepEqual([saved().story.people, saved().story.releases, saved().contact], [before.story.people, before.story.releases, before.contact], "and nothing else changes");
  for (const [id, text, why] of [["intro", "Write to jane@example.com", /e-mail address/], ["about", "As used by Microsoft", /real company/], ["who", "Call 555 123 4567", /phone number/], ["how", "It costs $5", /a price/], ["set", "See www.example.net", /web addresses/], ["footer", "x".repeat(200), /90 characters/], ["product", "Microsof", /real company/], ["product", "<b>", /starts with a letter/]]) {
    assert.match(textFault(id, text), why, text);
    said = await show(env, "", { do: "texts", ...words, [`t-${id}`]: text });
    assert.equal(said.status, 400, text);
  }
  assert.match(said.text, /value="&lt;b&gt;"/, "what was typed is still there");
  assert.equal((await show(env, "", { do: "stock" })).status, 303);
  assert.deepEqual(saved(), before);

  // A part that is switched off is gone from the maze and from the pages.
  for (const path of ["/portal", "/v2/_catalog"]) assert.equal((await visit(env, path)).status, 200);
  for (const what of ["portal", "registry"]) assert.match((await show(env, "", { do: "part", what })).to, /#features$/);
  forget();
  for (const path of ["/portal", "/v2/_catalog"]) assert.equal((await visit(env, path)).status, 404);
  assert.ok(!Object.values(saved().pages).join().includes('href="/portal"'));
  page = (await show(env, `?host=${HOST}`)).text;
  assert.deepEqual([page.match(/class="switch lit"/g).length, page.match(/class="switch"/g).length], [ALL - 9 - OFF, 9 + OFF]);
  assert.ok(page.includes(`${ALL - 9 - OFF} of ${ALL} features on`) && !page.includes("Change modules"));
  if (page.includes('<div class="step">')) assert.match(page, /\.daedalus div\.step\{display:block\}/, "the list has the whole width");
  assert.ok(!/nothing (typed|sent)[^.]*kept/i.test(page) && page.includes("is kept as it came"));
  for (const what of ["portal", "registry"]) await show(env, "", { do: "part", what });
  assert.deepEqual(saved(), before);
  assert.match((await show(env, "", { do: "part", what: "constructor" })).failed, /no such feature/);

  // Small and full again: the people and the numbers stay.
  assert.equal((await show(env, "", { do: "size", what: "small" })).status, 303);
  assert.equal(Object.keys(saved().pages).length, 6);
  assert.deepEqual([saved().story.people, saved().story.numbers, saved().story.releases], [before.story.people, before.story.numbers, undefined]);
  assert.equal((await show(env, `?host=${HOST}&open=texts`)).text.match(/name="t-/g).length, 5);
  assert.equal((await show(env, "", { do: "texts", "t-headline": "A small one" })).status, 303);
  assert.ok(saved().pages["/"].includes("<h1>A small one</h1>"));
  await show(env, "", { do: "stock" });
  assert.equal((await show(env, "", { do: "size", what: "full" })).status, 303);
  assert.deepEqual(saved(), before);
});

test("one that was begun before there were two sizes stays as it was", async () => {
  const kv = memory();
  const env = envOf(kv);
  await kv.put(KEYS.companies, JSON.stringify(draft({ made: undefined, site: undefined })));
  assert.match((await show(env, `?host=${HOST}`)).text, /Small: 6 pages\..*>Full site</s);
  await show(env, "", { do: "keep" });
  assert.equal(Object.keys(JSON.parse(kv.kept.get(companyKey(HOST))).pages).length, 6);
});

test("a real name is found where it stands for a company, and a word is left alone", () => {
  for (const text of ["We use Oracle here", "made with GitHub", "for NVIDIA"]) assert.ok(realNameIn(text), text);
  for (const text of ["The target is a square box", "Zoom in", "Every brother and sister", ""]) assert.equal(realNameIn(text), "", text);
});

test("a company that comes with facts of its own keeps them, whatever is changed", async () => {
  const from = story("another");
  const { founded, planned, releases, incidents, app, people, servers, products, numbers, look } = from;
  const facts = { app, people, servers, products, numbers, look, past: { founded, planned, releases, incidents } };
  assert.deepEqual(givenOf(facts), facts);
  assert.deepEqual(story("any", { given: givenOf(facts) }), { ...from });
  for (const wrong of [null, {}, { ...facts, people: [] }, { ...facts, app: "No Good" }, { ...facts, look: { ...look, palette: 99 } }, { ...facts, past: { ...facts.past, founded: 1 } }, { ...facts, past: { founded, planned } }, { ...facts, products: [{ name: "Thing", line: "for $5 each" }] }, { ...facts, products: [{ name: "Thing", line: "<b>bold</b> \u0007" }] }])
    assert.equal(givenOf(wrong), null, JSON.stringify(wrong));

  const { kv, env, saved } = await company();
  const doc = JSON.parse(kv.kept.get(KEYS.companies));
  doc.companies[HOST].given = facts;
  kv.kept.set(KEYS.companies, JSON.stringify(doc));
  assert.equal((await show(env, "", { do: "texts", "t-headline": "Kept as it was" })).status, 303);
  assert.deepEqual([saved().story.people, saved().story.releases, saved().story.numbers], [people, releases, numbers]);
  assert.ok(JSON.parse(kv.kept.get(KEYS.companies)).companies[HOST].given, "and they are still there");
});

test("the front page counts only what can be believed of a small company", () => {
  for (const { id } of KINDS) {
    const one = story("count", { kind: id });
    const front = makePages(one).pages["/"];
    assert.ok(front.includes(`<div><strong>${one.products.length}</strong>`) && front.includes(`<div><strong>${one.people.length}</strong>`));
    assert.doesNotMatch(Object.values(makePages(one).pages).join(), /\d,\d{3} ?<\/strong>|\d,\d{3} customers/);
  }
});

test("each feature has a switch, and one that is off is nowhere to be found", async () => {
  const { kv, env, saved } = await company();
  const names = ["api", "staging", "docs", "mail", "backup", "ci", "status"];
  await kv.put(KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: HOST, name: "Example Co", at: 1, minotaur: true, api: true, daedalus: MADE * 1000, names: names.map((name) => ({ name, at: 1 })) }] }));
  const ask = async (at, init = {}) => {
    const [, name, path] = /^([a-z]*)(\/.*)$/.exec(at);
    const waits = [];
    const res = await handler.fetch(new Request(`https://${name ? `${name}.` : ""}${HOST}${path}`, { redirect: "manual", ...init, headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "x/1", ...(init.headers || {}) } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    return { status: res.status, text };
  };
  const app = saved().story.app;
  const dev = Object.keys(saved().pages).find((path) => saved().pages[path].includes('href="/swagger/"'));
  const where = {
    website: ["/", dev, "staging/", "/sitemap.xml"], portal: ["/portal"], api: [dev, "/swagger/", "/openapi.json", "/api/v1/orders", "api/", "/graphql?query=%7Bme%7Bid%7D%7D"], signin: ["/login", "/sso/login"],
    files: ["/.env", "/backup.sql", "/.env.bak", "staging/.env"], code: ["/.git/config", "/.git/HEAD", `/git/${app}.git/HEAD`], registry: ["/v2/_catalog"], settings: ["/actuator"], folders: ["/.DS_Store"],
    mail: ["mail/", "mail/owa/", "/owa/"], docs: ["docs/", "/docs/overview.md", "/AGENTS.md"], staging: ["staging/", "staging/.env"], backup: ["backup/"], ci: ["ci/", "ci/builds"], status: ["status/"],
  };
  const all = [...new Set(Object.values(where).flat())];
  const answers = async () => (forget(), Object.fromEntries(await Promise.all(all.map(async (at) => [at, (await ask(at)).status]))));
  const before = await answers();
  for (const [at, status] of Object.entries(before)) assert.ok(status !== 404, `${at} is there: ${status}`);
  const first = saved();
  const post = (at) => ask(at, { method: "POST", body: "username=1&password=2", headers: { "content-type": "application/x-www-form-urlencoded", "content-length": "21" } });
  const sends = { portal: "/portal", signin: "/login", api: "/api/v1/auth/login", mail: "mail/owa/auth.owa" };
  for (const [id, gone] of Object.entries(where)) {
    if (sends[id]) assert.notEqual((await post(sends[id])).status, 404, id);
    assert.equal((await show(env, "", { do: "part", what: id })).status, 303, id);
    const now = await answers();
    // The page for developers goes with the API, and the copy of the pages with the pages.
    for (const at of all) assert.equal(now[at] === 404, gone.includes(at) || (id === "website" && at === "staging/"), `${id} off: ${at} says ${now[at]}`);
    if (sends[id]) assert.equal((await post(sends[id])).status, 404, `${id} off, sent`);
    // The pages that are left name nothing that is gone.
    const said = saved();
    if (id !== "website") for (const at of new Set(Object.values(said.pages).flatMap((html) => [...html.matchAll(/href="(\/[^"#]*)"/g)].map((m) => m[1])))) assert.notEqual((await ask(at)).status, 404, `${id} off: a link to ${at}`);
    assert.equal((await ask("/.well-known/security.txt")).status, 200);
    assert.equal((await show(env, "", { do: "part", what: id })).status, 303);
    assert.deepEqual(saved(), first, `${id} on again`);
  }
});

test("a feature without its address is turned on first, says which one to add, and is on once it is there", async () => {
  const { kv, env, saved } = await company();
  const page = async () => (await show(env, `?host=${HOST}`)).text;
  const press = (fields) => show(env, "", fields);
  let html = await page();
  assert.ok(html.includes(`${ALL - 7 - OFF} of ${ALL} features on`) && !html.includes("Almost on") && !html.includes("Add the address"));
  assert.equal(html.match(/class="switch"/g).length, 7 + OFF);
  assert.match((await press({ do: "address", what: "status" })).failed, /not waiting/);
  const before = saved();
  assert.match((await press({ do: "part", what: "status" })).to, /#features$/);
  html = await page();
  assert.ok(html.includes("Almost on. Add the address <code>status.example.org</code>.") && html.includes('data-address="https://status.example.org/"') && html.includes('aria-label="Turn off: Status page"'));
  assert.ok(html.includes(`${ALL - 7 - OFF} of ${ALL} features on`), "almost on is not on");
  assert.deepEqual(saved(), before, "nothing leads to it yet");
  // Off again at any moment, and on again.
  await press({ do: "part", what: "status" });
  assert.ok(!(await page()).includes("Almost on"));
  await press({ do: "part", what: "status" });
  assert.equal((await press({ do: "address", what: "status" })).status, 303);
  html = await page();
  assert.ok(html.includes(`${ALL - 6 - OFF} of ${ALL} features on`) && !html.includes("Almost on") && html.includes("Has status.example.org"));
  assert.deepEqual(JSON.parse(kv.kept.get(KEYS.sites)).sites[0].names.map((n) => n.name), ["status"]);
  // An address that was taken back stays that way.
  const doc = JSON.parse(kv.kept.get(KEYS.sites));
  doc.sites[0].names[0].gone = 5;
  await kv.put(KEYS.sites, JSON.stringify(doc));
  assert.match(await page(), /Its address status\.example\.org was retired/);
  assert.match((await press({ do: "part", what: "status" })).failed, /was retired/);
});
