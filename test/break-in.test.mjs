// The break-in that only seems to work (src/blog-admin.js): with its switch on, and with it
// off. All that is sent in here is harmless and made up.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withLabyrinth, forget } from "../src/index.js";
import { blogOf } from "../src/blog.js";
import { folderIn, insideOf, needOf } from "../src/blog-admin.js";
import { worldOf, enter } from "../src/world.js";
import { foundAt, noteFound } from "../src/memory.js";
import { COPIES } from "../src/copies.js";
import { KEYS } from "../src/store.js";

const TUESDAY = Date.parse("2027-03-02T12:00:00Z");
const SEED = "a made-up seed that is long enough for it";
const STORY = {
  name: "Example Co", app: "floor", on: ["blog", "breakin"],
  people: ["Ann", "Ben", "Cid", "Dan", "Eve", "Fay", "Gus"].map((name, i) => ({ name, role: i ? "Support" : "Operations" })),
  servers: [{ name: "floor-db-1", use: "Main database" }, { name: "floor-web-1", use: "Website" }],
};
const OFF = { ...STORY, on: ["blog"] };
mock.timers.enable({ apis: ["Date"], now: TUESDAY });
test.beforeEach(() => (forget(), mock.timers.setTime(TUESDAY)));

function d1() {
  const db = new DatabaseSync(":memory:");
  const prepare = (text, args = []) => ({
    bind: (...more) => prepare(text, more),
    all: async () => ({ results: db.prepare(text).all(...args) }),
    first: async () => db.prepare(text).get(...args) || null,
    run: async () => ({ results: [], meta: { changes: Number(db.prepare(text).run(...args).changes) } }),
  });
  return { db, prepare, batch: async (list) => { const all = []; for (const s of list) all.push(await s.run()); return all; } };
}
function firm({ story = STORY, seed = SEED, company = "firm.test", minotaur = true, usage = null, db } = {}) {
  const rows = [];
  const sites = { v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur, api: minotaur, names: ["old", "staging"].map((name) => ({ name, at: 1 })) }] };
  return async (path, { ip = "203.0.113.9", ua = "x/1", headers = {}, body, method } = {}) => {
    const waits = [];
    const env = {
      LABYRINTH_SEED: seed, LABYRINTH_KEY: "k".repeat(40), LABYRINTH_COMPANY_HOSTS: company, LABYRINTH_DB: db,
      LABYRINTH_DELAY_MS: "2", LABYRINTH_MIN_DELAY_MS: "1", LABYRINTH_MAX_DELAY_MS: "3", LABYRINTH_NET_BURST: "100000", LABYRINTH_NET_DAY: "100000", LABYRINTH_DEEP_DAY: "100000",
      LABYRINTH_AE: { writeDataPoint: (row) => rows.push(row) },
      LABYRINTH_KV: { get: async (key) => (key === KEYS.sites ? sites : key === KEYS.usage ? usage : null) },
    };
    const before = rows.length;
    const url = path.startsWith("https:") ? path : `https://firm.test${path}`;
    const sends = body === undefined ? {} : { "content-type": "application/x-www-form-urlencoded", "content-length": String(new TextEncoder().encode(body).length) };
    const res = await withLabyrinth({ fetch: async () => new Response("the site", { status: 404 }) }, { story }).fetch(new Request(url, { method: method || (body === undefined ? "GET" : "POST"), body, headers: { "cf-connecting-ip": ip, "user-agent": ua, ...sends, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
    const text = await res.text();
    await Promise.all(waits);
    const row = rows.length > before ? rows.at(-1) : null;
    return { status: res.status, text, headers: res.headers, none: text === "the site", kind: row ? row.blobs[1] : "", said: row ? row.blobs[19] : "" };
  };
}
const guess = (log, pwd = "x") => new URLSearchParams({ log, pwd, "wp-submit": "Log In", testcookie: "1" }).toString();
const call = (name, inner = "") => `<?xml version="1.0"?><methodCall><methodName>${name}</methodName><params>${inner}</params></methodCall>`;
const many = (n, user = "admin") => call("system.multicall", `<param><value><array><data>${`<value><struct><member><name>methodName</name><value><string>wp.getUsersBlogs</string></value></member><member><name>params</name><value><array><data><value><string>${user}</string></value><value><string>x</string></value></data></array></value></member></struct></value>`.repeat(n)}</data></array></value></param>`);
const inWorld = (what, seed = SEED, story = STORY) => {
  enter(worldOf(seed, "firm.test", { story, hosts: "firm.test", wild: true }));
  try {
    return what(blogOf(seed, "firm.test"));
  } finally {
    enter(null);
  }
};
const ITS = inWorld((its) => its);
const NEED = needOf(ITS);
const [{ login: NAME }, { login: OTHER }] = ITS.users;
// The cookies of an answer, as a browser sends them back.
const cookieOf = (res) => res.headers.getSetCookie().map((one) => one.split(";")[0]).join("; ");
const isIn = (res) => res.headers.getSetCookie().some((one) => one.startsWith("wordpress_logged_in_"));
async function getIn(ask, more = {}) {
  let res;
  for (let i = 0; i <= NEED; i++) res = await ask("/wp-login.php", { body: guess(NAME, `word-${i}`), ...more });
  return res;
}
// The start of a packed file with one name in it, and nothing else.
const packed = (name) => `PK\x03\x04${"\x00".repeat(22)}${String.fromCharCode(name.length)}\x00\x00\x00${name}`;

test("the number of guesses is between 8 and 25, and not the same everywhere", () => {
  const all = Array.from({ length: 60 }, (_, i) => inWorld(needOf, `${SEED} ${i}`));
  assert.ok(all.every((n) => n >= 8 && n <= 25));
  assert.ok(new Set(all).size > 8);
  assert.equal(inWorld(needOf), NEED);
});

test("with the switch off nobody gets in, however often, and no cookie opens anything", async () => {
  const on = firm({ db: d1() });
  const cookie = cookieOf(await getIn(on));
  assert.match(cookie, /wordpress_logged_in_/);
  for (const story of [OFF, { ...STORY, off: ["breakin"] }]) {
    const ask = firm({ story, db: d1() });
    for (let i = 0; i < 40; i++) {
      const res = await ask("/wp-login.php", { body: guess(NAME, `word-${i}`) });
      assert.equal(res.status, 200);
      assert.ok(!isIn(res));
    }
    const res = await ask("/wp-admin/", { headers: { cookie } });
    assert.equal(res.status, 302);
    assert.match(res.headers.get("location"), /wp-login\.php\?redirect_to=/);
    assert.ok(!(await ask("/wp-admin/load-styles.php?load=admin-menu")).text.includes("#adminmenu"));
  }
  // Without the blog there is nothing to break into.
  const none = firm({ story: { ...STORY, on: ["breakin"] }, db: d1() });
  assert.ok(!isIn(await getIn(none)));
  assert.ok(!(await none("/wp-admin/", { headers: { cookie } })).text.includes("adminmenu"));
});

test("on a site that is not all made up there is none of it", async () => {
  const ask = firm({ company: "", db: d1() });
  assert.ok(!isIn(await getIn(ask)));
});

test("after enough guesses one gets in, with its password and no other", async () => {
  const ask = firm({ db: d1() });
  for (let i = 0; i < NEED; i++) assert.equal((await ask("/wp-login.php", { body: guess(i % 2 ? NAME : OTHER, `word-${i}`) })).status, 200);
  const unknown = await ask("/wp-login.php", { body: guess("nobody-there", "x") });
  assert.equal(unknown.status, 200, "a name that is not there never gets in");
  const res = await ask("/wp-login.php", { body: guess(NAME, "the-one") });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://firm.test/wp-admin/");
  assert.ok(isIn(res) && !JSON.stringify([...res.headers]).includes("the-one"));
  assert.match(res.said, /got in after \d+ guesses/);
  assert.ok(!isIn(await ask("/wp-login.php", { body: guess(NAME, "another") })));
  assert.ok(!isIn(await ask("/wp-login.php", { body: guess(OTHER, "the-one") })));
  assert.ok(isIn(await ask("/wp-login.php", { body: guess(NAME, "the-one") })));
  // Others start from the beginning.
  assert.ok(!isIn(await ask("/wp-login.php", { body: guess(NAME, "one-more"), ip: "198.51.100.7" })));
});

test("a password that was found works from any address for 30 days, and it is noted who brings it", async () => {
  const db = d1(), ask = firm({ db });
  const found = await getIn(ask);
  const word = `word-${NEED}`;
  const mark = /password ([0-9a-f]{4})/.exec(found.said)[1];
  const from = (ip, more = {}) => ask("/wp-login.php", { body: guess(NAME, word), ip, ...more });
  const near = await from("203.0.113.77");
  assert.ok(isIn(near));
  assert.ok(near.said.includes(`came with a password that its own network found the same day, password ${mark}`));
  mock.timers.setTime(TUESDAY + 3 * 86400000);
  const far = await from("198.51.100.7");
  assert.ok(isIn(far));
  assert.ok(far.said.includes(`came with a password that another network found 3 days before, password ${mark}`));
  // Only that one, and only for that name.
  assert.ok(!isIn(await ask("/wp-login.php", { body: guess(NAME, "word-0"), ip: "198.51.100.8" })));
  assert.ok(!isIn(await ask("/wp-login.php", { body: guess(OTHER, word), ip: "198.51.100.8" })));
  // At the door for programs as well.
  const pair = `<param><value><string>${NAME}</string></value></param><param><value><string>${word}</string></value></param>`;
  assert.match((await ask("/xmlrpc.php", { body: call("wp.getUsersBlogs", pair), ip: "198.51.100.9" })).text, /isAdmin/);
  // What is kept is a seal, the network under another name, and when.
  const rows = db.db.prepare("SELECT * FROM maze_found").all();
  assert.equal(rows.length, 1);
  assert.match(rows[0].seal, /^[0-9a-f]{12}$/);
  assert.ok(!/word|203\.0|198\.51/.test(JSON.stringify(rows)) && !JSON.stringify(rows).includes(NAME));
  mock.timers.setTime(TUESDAY + 31 * 86400000);
  assert.ok(!isIn(await from("198.51.100.20")));
  // And nowhere else.
  assert.ok(!isIn(await firm({ db, story: OFF })("/wp-login.php", { body: guess(NAME, word), ip: "198.51.100.21" })));
});

test("who comes with a found password has a place of its own, and sees nothing of who found it", async () => {
  const ask = firm({ db: d1() });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  await ask("/wp-admin/update.php?action=upload-plugin", { body: packed("first-tool/tool.php"), headers });
  const ip = "198.51.100.7";
  const other = { cookie: cookieOf(await ask("/wp-login.php", { body: guess(NAME, `word-${NEED}`), ip })) };
  assert.ok(!(await ask("/wp-admin/plugins.php", { ip, headers: other })).text.includes("first-tool"));
  assert.equal((await ask("/wp-content/plugins/first-tool/tool.php", { ip })).status, 404);
  await ask("/wp-admin/update.php?action=upload-plugin", { body: packed("second-tool/tool.php"), ip, headers: other });
  assert.ok(!(await ask("/wp-admin/plugins.php", { headers })).text.includes("second-tool"));
});

test("one network can't fill the list, not even with all of it at the same moment", async () => {
  const db = d1(), env = { LABYRINTH_DB: db };
  const seal = (i) => String(i).padStart(12, "0");
  await noteFound(env, "blog", { seal: seal(900), net: "somebody" }, 1000);
  await Promise.all(Array.from({ length: 60 }, (_, i) => noteFound(env, "blog", { seal: seal(i), net: "loud" }, 2000)));
  const all = await foundAt(env, "blog", 3000);
  assert.equal(all.filter(({ net }) => net === "loud").length, 3);
  assert.ok(all.some(({ net }) => net === "somebody"));
  // Another company has its own, and after 30 days there is room again.
  await noteFound(env, "another", { seal: seal(1), net: "loud" }, 2000);
  assert.equal((await foundAt(env, "another", 3000)).length, 1);
  const later = 2000 + 31 * 86400;
  await noteFound(env, "blog", { seal: seal(700), net: "loud" }, later);
  assert.deepEqual((await foundAt(env, "blog", later)).map((one) => one.seal), [seal(700)]);
  // And whole: many addresses of one network, each with a password of its own.
  const whole = d1(), ask = firm({ db: whole });
  for (let who = 1; who <= 5; who++) for (let i = 0; i <= NEED; i++) await ask("/wp-login.php", { body: guess(NAME, `${who}-${i}`), ip: `203.0.113.${who}` });
  assert.equal(whole.db.prepare("SELECT count(*) AS n FROM maze_found").get().n, 3);
});

test("only the newest 40 found passwords are remembered", async () => {
  const db = d1();
  for (let i = 0; i < 45; i++) await noteFound({ LABYRINTH_DB: db }, "blog", { seal: String(i).padStart(12, "0"), net: `n${i}` }, 1000 + i);
  const all = await foundAt({ LABYRINTH_DB: db }, "blog", 2000);
  assert.equal(all.length, 40);
  assert.equal(all[0].at, 1044);
  // The first one to find it stays the one who did.
  await noteFound({ LABYRINTH_DB: db }, "blog", { seal: all[0].seal, net: "other" }, 1500);
  assert.equal((await foundAt({ LABYRINTH_DB: db }, "blog", 2000)).find(({ seal }) => seal === all[0].seal).net, "n44");
  assert.deepEqual(await foundAt({ LABYRINTH_DB: db }, "another blog", 2000), []);
});

test("it only sends on to a page of its own", async () => {
  const ask = firm({ db: d1() });
  for (let i = 0; i < NEED; i++) await ask("/wp-login.php", { body: guess(NAME, `w${i}`) });
  const res = await ask("/wp-login.php", { body: `${guess(NAME, "w")}&redirect_to=${encodeURIComponent("https://elsewhere.example/")}` });
  assert.equal(res.headers.get("location"), "https://firm.test/wp-admin/");
});

test("the door for programs lets the same one in, also among many in one request", async () => {
  const pair = (name, word) => `<param><value><string>${name}</string></value></param><param><value><string>${word}</string></value></param>`;
  const ask = firm({ db: d1() });
  for (let i = 0; i < NEED; i++) assert.match((await ask("/xmlrpc.php", { body: call("wp.getUsersBlogs", pair(NAME, `w${i}`)) })).text, /faultCode/);
  const good = await ask("/xmlrpc.php", { body: call("wp.getUsersBlogs", pair(NAME, "the-one")) });
  assert.match(good.text, /isAdmin/);
  assert.ok(!good.text.includes("the-one"));
  assert.ok(isIn(await ask("/wp-login.php", { body: guess(NAME, "the-one") })));
  const one = (i) => `<value><struct><member><name>methodName</name><value><string>wp.getUsersBlogs</string></value></member><member><name>params</name><value><array><data><value><array><data><value><string>${NAME}</string></value><value><string>w${i}</string></value></data></array></value></data></array></value></member></struct></value>`;
  const all = (await firm({ db: d1() })("/xmlrpc.php", { body: call("system.multicall", `<param><value><array><data>${Array.from({ length: 40 }, (_, i) => one(i)).join("")}</data></array></value></param>`) })).text;
  assert.equal(all.split("isAdmin").length, 2);
  assert.equal(all.split("faultCode").length, 40);
  assert.equal(all.slice(0, all.indexOf("isAdmin")).split("faultCode").length - 1, NEED);
});

test("the administration is there for who got in, and every link on it leads to a page", async () => {
  const ask = firm({ db: d1() });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  const todo = ["/wp-admin/"], seen = new Set();
  while (todo.length) {
    const path = todo.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    const res = await ask(path, { headers });
    if (res.status === 302) {
      todo.push(new URL(res.headers.get("location")).pathname + new URL(res.headers.get("location")).search);
      continue;
    }
    assert.equal(res.status, 200, path);
    assert.ok(res.text.includes("adminmenu"), path);
    assert.match(res.headers.get("content-security-policy"), /form-action 'self'/);
    assert.ok(!/<script|undefined|\[object/.test(res.text), path);
    for (const [, href] of res.text.matchAll(/<a [^>]*href="([^"#]+)"/g)) {
      const to = new URL(href.replaceAll("&amp;", "&"), "https://firm.test/wp-admin/");
      assert.equal(to.host, "firm.test");
      if (to.pathname.startsWith("/wp-admin/")) todo.push(to.pathname + to.search);
    }
  }
  assert.ok(seen.size > 28);
  assert.equal((await ask("/wp-admin/load-styles.php?load=admin-menu", { headers })).text.includes("#adminmenu"), true);
  const gone = await ask("/wp-login.php?action=logout", { headers });
  assert.match(gone.headers.get("location"), /loggedout=true/);
});

test("a cookie that was changed, is over or is from elsewhere opens nothing", async () => {
  const db = d1(), ask = firm({ db });
  const cookie = cookieOf(await getIn(ask));
  const opens = async (text) => (await ask("/wp-admin/", { headers: { cookie: text } })).status === 200;
  assert.ok(await opens(cookie));
  assert.ok(!(await opens(cookie.replaceAll(`=${NAME}%7C`, `=${OTHER}%7C`))));
  assert.ok(!(await opens(cookie.replace(/%7C(\d{10})%7C/g, (_, until) => `%7C${Number(until) + 999}%7C`))));
  assert.ok(!(await opens("wordpress_logged_in_x=1")));
  assert.equal((await firm({ seed: `${SEED} and another`, db: d1() })("/wp-admin/", { headers: { cookie } })).status, 302);
  mock.timers.setTime(TUESDAY + 3 * 86400000);
  assert.ok(!(await opens(cookie)));
});

test("nothing that is sent there comes back, to anybody", async () => {
  const db = d1(), ask = firm({ db });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  const MARK = 'zq7<b>"mark\'&https://elsewhere.example/';
  const body = new URLSearchParams(Object.fromEntries(["post_title", "content", "blogname", "siteurl", "admin_email", "user_login", "email", "nickname", "newcontent", "file", "url", "callback", "action"].map((name) => [name, MARK]))).toString();
  const answers = [];
  const pages = ["index.php", "post.php", "post-new.php", "options.php", "options-general.php", "user-new.php", "profile.php", "theme-editor.php", "plugin-editor.php", "media-new.php", "async-upload.php", "update.php", "admin-ajax.php", "tools.php", "no-such-page.php"];
  for (const page of pages) answers.push(await ask(`/wp-admin/${page}`, { body, headers }), await ask(`/wp-admin/${page}?s=${encodeURIComponent(MARK)}&message=${encodeURIComponent(MARK)}&post=${encodeURIComponent(MARK)}`, { headers }));
  for (const page of ["", "index.php", "edit.php", "users.php", "options-general.php", "plugins.php", "post.php"]) answers.push(await ask(`/wp-admin/${page}`, { headers }));
  for (const path of ["/", "/news/", "/feed/", "/wp-json/wp/v2/users", "/wp-content/uploads/"]) answers.push(await ask(path, { ip: "198.51.100.7" }));
  for (const { text, headers: said } of answers) for (const part of ["zq7", "elsewhere.example"]) assert.ok(!text.includes(part) && !JSON.stringify([...said]).includes(part));
  const states = db.db.prepare("SELECT state FROM maze_visits").all().map(({ state }) => state).join();
  assert.ok(!states.includes("zq7") && !states.includes("word-"), "and it is not remembered either");
});

test("a packed file seems to be there afterwards, empty, and only for who sent it", async () => {
  const ask = firm({ db: d1() });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  const send = (body) => ask("/wp-admin/update.php?action=upload-plugin", { body, headers: { ...headers, "content-type": "multipart/form-data; boundary=x" } });
  assert.match((await send("no packed file")).text, /could not be installed/);
  const res = await send(`--x\r\ncontent-disposition: form-data; name="pluginzip"; filename="a.zip"\r\n\r\n${packed("My Tool<i>/tool.php")}the inside of it\r\n--x--`);
  assert.match(res.text, /Plugin installed successfully/);
  assert.match((await ask("/wp-admin/plugins.php", { headers })).text, /<strong>my-tool-i<\/strong>/);
  for (const more of [{}, { body: "a=b" }]) {
    const there = await ask("/wp-content/plugins/my-tool-i/tool.php", more);
    assert.equal(there.status, 200);
    assert.equal(there.text, "");
  }
  const other = { ip: "198.51.100.7" };
  assert.equal((await ask("/wp-content/plugins/my-tool-i/tool.php", other)).status, 404);
  assert.ok(!(await ask("/wp-admin/plugins.php", { ...other, headers })).text.includes("my-tool"), "not even with the same cookie");
  assert.equal((await ask("/wp-content/plugins/another/tool.php")).status, 404);
});

test("what was sent is kept for the owner", async () => {
  // Only so many are kept in one minute, and the tests before this one had theirs.
  mock.timers.setTime(TUESDAY + 3600000);
  const db = d1(), ask = firm({ db });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  for (const text of COPIES) db.db.exec(text);
  const kept = () => db.db.prepare("SELECT count(*) AS n FROM payloads").get().n;
  const before = kept();
  await ask("/wp-admin/update.php?action=upload-plugin", { body: packed("a-tool/tool.php"), headers });
  await ask("/wp-content/plugins/a-tool/tool.php", { body: "a=b" });
  assert.equal(kept(), before + 2);
});

test("a changed file of the theme is an empty page for who changed it", async () => {
  const ask = firm({ db: d1() });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  const path = "/wp-content/themes/twentytwentyone/404.php";
  assert.equal((await ask(path)).status, 404);
  assert.match((await ask("/wp-admin/theme-editor.php", { body: "newcontent=hello&file=404.php", headers })).headers.get("location"), /theme-editor\.php\?a=1$/);
  const res = await ask(path);
  assert.equal(res.status, 200);
  assert.equal(res.text, "");
  assert.equal((await ask(path, { ip: "198.51.100.7" })).status, 404);
  assert.deepEqual(JSON.parse((await ask("/wp-admin/admin-ajax.php", { body: "action=edit-theme-plugin-file&newcontent=x", headers })).text), { success: true, data: { message: "File edited successfully." } });
});

test("no address that is sent there is ever visited", async (t) => {
  const visits = t.mock.method(globalThis, "fetch", async () => new Response(""));
  const ask = firm({ db: d1() });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  const body = "siteurl=https://elsewhere.example/&url=https://elsewhere.example/a.zip&package=https://elsewhere.example/b.zip&action=x";
  for (const page of ["update.php?action=upload-plugin", "options.php", "plugin-install.php", "update.php?action=install-plugin", "admin-ajax.php", "media-new.php"]) await ask(`/wp-admin/${page}`, { body, headers });
  assert.equal(visits.mock.callCount(), 0);
});

test("who got in is held to the limit for a day like everybody", async () => {
  const db = d1(), ask = firm({ db });
  const headers = { cookie: cookieOf(await getIn(ask)) };
  db.db.prepare("UPDATE maze_visits SET today = 450 WHERE part = 'blog'").run();
  forget();
  const res = await ask("/wp-admin/", { headers });
  assert.equal(res.status, 429);
  assert.ok(!res.text.includes("adminmenu"));
});

test("only a plain name of a folder is remembered", () => {
  const bytes = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
  assert.equal(folderIn(bytes(packed("a-tool/x.php"))), "a-tool");
  assert.equal(folderIn(bytes(packed("../../etc/x"))), "plugin");
  assert.equal(folderIn(bytes(packed(`${"a".repeat(90)}/`))), "a".repeat(40));
  assert.equal(folderIn(bytes("PK\x03\x04")), "");
  assert.equal(folderIn(null), "");
  enter(worldOf(SEED, "firm.test", { story: STORY, hosts: "firm.test", wild: true }));
  assert.deepEqual(insideOf({ in: [7, "x"], up: ["<b>", "good-one", 5], ed: "1" }), { up: ["good-one"] });
  enter(null);
});
