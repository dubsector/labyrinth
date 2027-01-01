// The boxes about the fake break-ins: who is counted, for what, and that nothing of a bot is on the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUpInside, askInside, drawInside, normalizeInside } from "../src/break-ins.js";
import { drawWay, noteWay } from "../src/way.js";
import { KEYS } from "../src/store.js";
import { readFileSync } from "node:fs";

const T = 1798800000;
const [A, B, C, D] = ["192.0.2.14", "198.51.100.7", "203.0.113.90", "2001:db8::4"];
const came = (ip, said, first, more = {}) => ({ ip, country: "NL", sent: `POST|blog|${said}|blog`, first, last: first, ...more });
const row = (ip, path, at, said = "") => ({ ip, path, sent: said && `POST|blog|${said}|blog`, first: at, last: at });
const ENTERED = [
  came(A, "got in after 18 guesses, password a1b2", T),
  came(B, "came with a password that another network found 2 days before, password a1b2", T + 50),
  came(C, "got in after 12 guesses, password 00ff", T + 60, { country: "BR" }),
  came(C, "got in after 12 guesses, password 00ff", T + 90, { country: "BR" }),
  came(D, "came with a password that its own network found the same day, password 00ff", T + 70),
];
const ROWS = [
  // Before it was in, and so nothing that it saw.
  row(A, "/wp-admin/users.php", T - 500), row(A, "/wp-content/plugins/tool/tool.php", T - 400),
  row(A, "/wp-admin/", T + 1), row(A, "/wp-admin/plugins.php", T + 2), row(A, "/wp-admin/update.php", T + 3, "sent the blog a plugin"), row(A, "/wp-content/plugins/tool/tool.php", T + 4),
  row(B, "/wp-admin/theme-editor.php", T + 55, "changed a file of the blog"), row(B, "/wp-admin/plugins.php", T + 56), row(B, "/wp-admin/options-media.php", T + 57),
  row(C, "/wp-admin/", T + 61), row("192.0.2.99", "/wp-admin/plugins.php", T + 99),
];

test("everybody who got in counts once, and only for what came after that", () => {
  const d = addUpInside({ tried: 41, entered: ENTERED, rows: ROWS });
  assert.deepEqual([d.tried, d.in, d.looked, d.plugin, d.file, d.back, d.passed], [41, 4, 2, 1, 1, 1, 1]);
  assert.deepEqual(d.pages, [{ page: "Plugins", n: 2 }, { page: "Theme file editor", n: 1 }, { page: "Settings", n: 1 }]);
  const by = Object.fromEntries(d.who.map((v) => [v.ip, v]));
  assert.deepEqual([by[A].guesses, by[A].from, by[A].mark, by[A].did, by[A].pages], [18, "", "a1b2", ["plugin", "back"], 1]);
  assert.deepEqual([by[B].guesses, by[B].from, by[B].mark], [null, "other", "a1b2"]);
  assert.deepEqual([by[C].country, by[C].pages, by[C].last, by[D].from], ["BR", 0, T + 90, "own"]);
  assert.equal(d.who[0].ip, C, "the latest first");
  assert.equal(addUpInside({ tried: 0, entered: ENTERED }).tried, 4, "never fewer tried than got in");
});

test("the page tells it in plain words", () => {
  const html = drawInside(addUpInside({ tried: 41, entered: ENTERED, rows: ROWS }), { bot: "/bot" });
  for (const words of ["Sent a plugin, asked for what it left", "From another network (a1b2)", "Guessed it (a1b2)", "From its own network (00ff)", "Changed a file", "Nothing more", `/bot?ip=${A}`]) assert.ok(html.includes(words), words);
  assert.match(drawInside(addUpInside({ tried: 3 })), /Nobody got in yet.*3 visitors tried a password/);
  assert.equal(drawInside(null), "");
});

test("nothing of a bot reaches the page, whatever is stored", () => {
  const bad = "<img src=x onerror=alert(1)>";
  const d = addUpInside({ tried: bad, entered: [came(bad, "got in after 9 guesses, password a1b2", T), came(A, `got in after 9 guesses, password ${bad}`, T, { country: bad })], rows: [row(A, `/wp-admin/${bad}.php`, T + 1, bad), row(A, "/wp-admin/constructor", T + 1)] });
  assert.equal(d.in, 1);
  const stored = { ...d, pages: [{ page: bad, n: 1 }, { page: "constructor", n: 2 }], who: [{ ip: bad }, { ip: A, country: bad, from: bad, mark: bad, did: [bad], pages: bad, last: bad }] };
  for (const html of [drawInside(d), drawInside(stored)]) assert.ok(!/<img|constructor/.test(html));
  for (const doc of [5, "x", [], {}, { who: "x", pages: { length: 2 } }]) assert.doesNotThrow(() => drawInside(doc));
  assert.equal(normalizeInside(undefined), null);
});

test("each question fits, and names only addresses", async () => {
  const asked = [];
  const ask = async (query) => {
    asked.push(query);
    assert.ok(query.length < 10000);
    return /AS v /.test(query) ? [{ v: "7" }] : /AS path/.test(query) ? [] : [...Array.from({ length: 199 }, (_, i) => came(`2001:db8:1111:2222:3333:4444:5555:${(i + 4096).toString(16)}`, "got in after 9 guesses, password a1b2", T)), came("x' OR 1", "got in after 9 guesses", T)];
  };
  const d = await askInside(ask, "FROM t WHERE 1");
  assert.deepEqual([d.tried, d.in], [199, 199]);
  assert.ok(asked.length <= 6, `${asked.length} questions`);
  assert.ok(!asked.join().includes("OR 1"));
});

test("it is counted only where the switch is on, or was a short while ago", async () => {
  const real = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async (_, { body }) => {
    if (/got in after/.test(body)) asked++;
    return Response.json({ data: /AS country/.test(body) ? ENTERED : /AS v\b/.test(body) ? [{ v: 9, first: T - 90000 }] : [] });
  };
  try {
    const noted = async (story, before) => {
      const stored = new Map(Object.entries({ [KEYS.sites]: { v: 1, sites: [{ host: "company.example", daedalus: 1 }] }, "labyrinth/company/company.example": { story }, ...(before ? { [KEYS.way]: before } : {}) }).map(([k, v]) => [k, JSON.stringify(v)]));
      const env = { LABYRINTH_DATASET: "labyrinth", CF_ACCOUNT_ID: "a".repeat(32), LABYRINTH_AE_TOKEN: "t", LABYRINTH_KV: { get: async (key, how) => { const v = stored.get(key); return v === undefined ? null : how ? JSON.parse(v) : v; }, put: async (key, value) => void stored.set(key, value) } };
      asked = 0;
      await noteWay(env, { now: T * 1000 });
      return JSON.parse(stored.get(KEYS.way));
    };
    assert.ok(!(await noted({ on: ["blog"] })).inside);
    assert.equal(asked, 0);
    const doc = await noted({ on: ["blog", "breakin"] });
    assert.equal(doc.inside.in, 4);
    assert.match(drawWay(doc), /Fake break-ins/);
    assert.equal((await noted({ on: [] }, doc)).inside.in, 4);
  } finally {
    globalThis.fetch = real;
  }
});

test("the words looked for are the ones that the blog writes down", () => {
  const source = ["blog", "blog-admin"].map((name) => readFileSync(new URL(`../src/${name}.js`, import.meta.url), "utf8")).join("\n");
  for (const words of ["got in after ${", "came with a password that ${", '"its own network" : "another network"', "sent the blog a ${", "changed a file of the blog", "added somebody to the blog", "changed somebody of the blog", "wrote something on the blog", "changed the settings of the blog", "sent the blog a file", "switched a plugin of the blog"]) assert.ok(source.includes(words), words);
});
