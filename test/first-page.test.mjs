// How long the first page of a name takes (front in places.js), as bots get it: the real Worker, a clock that moves by as
// much as an answer takes, and what the maze learns of a bot while it is served.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { forget } from "../src/index.js";
import { PLACES } from "../src/places.js";
import { KEYS } from "../src/store.js";
import { groupOf, normalizePlan, readCode } from "../src/trials.js";
import { TOKENS } from "./lint.mjs";
import { DAY, SITE, STORY, ask, at, setStory, store } from "./whole-world.mjs";

const names = ["api", "staging", "docs", "dev", "status", "intranet", "backup", "ci", "old", "portal"].map((name) => ({ name, at: 1 }));
SITE.LABYRINTH_COMPANY_HOSTS = "firm.test";
setStory({ ...STORY, on: ["onward", "shell"] });
store.set(KEYS.sites, JSON.stringify({ v: 1, sites: [{ host: "firm.test", name: "", at: 1, minotaur: true, api: true, daedalus: 1, names }, { host: "real.test", name: "", at: 1, minotaur: true, api: true }] }));

const FRONTS = ["api", "docs", "status", "intranet", "backup", "ci"];
const [LEAST, MOST] = [2000, 3000];
const START = at("2027-01-12T09:00:00Z") * 1000;
const SALT = "0123456789abcdef0123456789abcdef";
const LINE = { v: 1, list: [[0, 0], [7, 1, "The older half of the list was left behind in the other room, and nobody has sorted it since."]] };
// Everybody but the tenth that is left alone gets this choice.
const planOf = (c, more = {}) => normalizePlan({ v: 1, salt: SALT, on: true, research: 0, from: 0, now: { "front.wait": { "*": [1 - c, c] } }, ...more });
const inGroup = (group, skip = 0) => {
  for (let i = 0; ; i++) if (groupOf(`10.7.${i % 256}.9`, 0) === group && skip-- === 0) return `10.7.${i % 256}.9`;
};
const LEARNED = inGroup(3);
let seed = 1;
Math.random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);

// A bot that nobody has met before, at a maze with this plan. Two of them get the same but for the plan, as the clock and
// chance stand where they stood. What is known of how long a network waits is kept for a day, so `day` moves the clock.
let bots = 0;
function bot(plan, { ip = LEARNED, day = 0, more = {} } = {}) {
  const tls = `program ${bots++}`;
  forget();
  store.set(KEYS.maze, JSON.stringify({ v: 1, day: 1, trials: plan }));
  mock.timers.setTime(START + day * DAY * 1000);
  seed = 7;
  return async (path, how = {}) => {
    const url = path.startsWith("https:") ? path : `https://${path.replace("/", ".firm.test/")}`;
    Object.assign(SITE, more);
    try {
      const got = await ask(url, { ip, ua: "x/1", tls, ...how });
      const { blobs = [], doubles = [] } = got.row || {};
      return { status: got.status, headers: got.headers, text: got.text, pieces: got.pieces, whole: got.whole, held: doubles[1], ms: doubles[3], tag: blobs[10], tried: readCode(Math.floor((doubles[15] || 0) / 4)) };
    } finally {
      for (const name of Object.keys(more)) delete SITE[name];
    }
  };
}
const front = (group, c) => ({ group, part: "front", choices: [c, null, null, null] });

test("the first page of a name takes from 2 to 3 seconds with the new choice, and is the same page", async () => {
  const all = [];
  for (const name of FRONTS) {
    for (let i = 0; i < 12; i++) {
      const ip = inGroup(3, i);
      SITE.LABYRINTH_SEED = String(i % 6).repeat(64);
      const [was, now] = [await bot(planOf(0), { ip })(`${name}/`), await bot(planOf(1), { ip })(`${name}/`)];
      assert.deepEqual([was.tried, now.tried], [front(3, 0), front(3, 1)], name);
      assert.deepEqual([now.status, now.text, now.tag], [was.status, was.text, "lead:a"], name);
      assert.deepEqual(Object.keys(now.headers), Object.keys(was.headers), name);
      for (const re of TOKENS) assert.ok(!re.test(now.text), `${name} ${re}`);
      assert.ok(now.ms >= LEAST && now.ms <= MOST && now.held <= MOST + 20, `${name}: ${now.ms}, held ${now.held}`);
      assert.ok(was.ms < LEAST * 1.31, `${name}: ${was.ms}`);
      all.push(now.ms);
    }
  }
  const mean = all.reduce((a, b) => a + b, 0) / all.length;
  assert.ok(mean > 2300 && mean < 2700, `about 2.5 seconds: ${mean}`);
  assert.ok(Math.max(...all) - Math.min(...all) > 500, "not the same everywhere");
  SITE.LABYRINTH_SEED = "0123456789abcdef".repeat(4);
});

test("while it is not tried, everybody gets it as it was, to the byte and to the wait", async () => {
  const on = planOf(1);
  const its = async (plan, ip) => {
    const open = bot(plan, { ip });
    const out = [];
    for (const path of [...FRONTS.map((name) => `${name}/`), "docs/docs/overview.md", "docs/", "https://firm.test/", "backup/"]) {
      const { tried, ...got } = await open(path);
      out.push({ path, ...got });
    }
    return out;
  };
  for (const ip of [LEARNED, inGroup(1)]) {
    const none = await its(null, ip);
    assert.ok(none.every(({ whole }) => whole));
    for (const plan of [{ ...on, now: {} }, { ...on, on: false }, { ...on, pins: { "front.wait": START / 1000 + 40 * DAY } }, planOf(0)]) assert.deepEqual(await its(plan, ip), none);
    // The tenth that is left alone has it as it was, also while it is tried.
    if (ip === LEARNED) assert.notDeepEqual(await its(on, ip), none);
    else assert.deepEqual(await its(on, ip), none);
  }
  const { tried, ms } = await bot(on, { ip: inGroup(1) })("docs/");
  assert.deepEqual(tried, front(1, 0), `it is written down as one of them, ${ms}`);
});

test("a first page with a line on it has both in its row, and its other pages have the line alone", async () => {
  for (const c of [0, 1]) {
    const open = bot({ ...planOf(c), texts: true, now: { ...planOf(c).now, "api.notice": LINE, "backup.line": LINE, "ci.line": LINE } });
    for (const name of ["api", "backup", "ci"]) {
      const got = await open(`${name}/`);
      assert.deepEqual(got.tried, { group: 3, part: name, choices: [7, null, null, null], first: front(3, c) }, name);
      assert.ok(got.text.includes(LINE.list[1][2]) && (!c || (got.ms >= LEAST && got.ms <= MOST)), `${name} ${got.ms}`);
    }
    for (const [path, part] of [["ci/builds", "ci"], ["api/api/v1", "api"]]) assert.deepEqual((await open(path)).tried, { group: 3, part, choices: [7, null, null, null] }, path);
    assert.deepEqual((await open("docs/")).tried, front(3, c));
  }
});

test("the domain itself, www, a site without a company and names that show something else never get it", async () => {
  const others = ["https://firm.test/", "https://www.firm.test/", "https://real.test/", "https://docs.real.test/", "staging/", "dev/", "portal/", "old/", "docs/docs/overview.md", "docs/.env", "status/api/v1", "backup/other.zip"];
  const isFront = ({ tried }) => Boolean(tried && (tried.part === "front" || tried.first));
  for (const path of others) {
    const [was, now] = [await bot(planOf(0))(path), await bot(planOf(1))(path)];
    assert.ok(!isFront(was) && !isFront(now), path);
    assert.deepEqual([now.text, now.ms, now.pieces], [was.text, was.ms, was.pieces], path);
  }
  // A form that is sent to one is no visit, and a HEAD is held for nothing.
  const form = { method: "POST", body: "a=1", headers: { "content-type": "application/x-www-form-urlencoded", "content-length": "3" } };
  for (const how of [form, { method: "HEAD" }]) assert.ok(!isFront(await bot(planOf(1))("docs/", how)), how.method);
});

test("a first page is only written down where the settings let its wait be the one that is tried", async () => {
  for (const c of [0, 1]) {
    for (const [more, says] of [[{}, true], [{ LABYRINTH_MAX_DELAY_MS: "2000" }, false], [{ LABYRINTH_MIN_DELAY_MS: "4000" }, false], [{ LABYRINTH_MAX_DELAY_MS: "20000", LABYRINTH_MIN_DELAY_MS: "500" }, true]]) {
      const got = await bot(planOf(c), { more })("docs/");
      assert.deepEqual(got.tried, says ? front(3, c) : null, `${c} ${JSON.stringify(more)}`);
      if (!says) assert.equal(got.ms, (await bot(null, { more })("docs/")).ms);
    }
  }
});

test("a bot that is known to leave early is not held longer on a first page than it takes", async () => {
  let day = 2;
  // It hangs up on a file, and comes to a first page then.
  const after = async (c, patience, times) => {
    const open = bot(planOf(c), { day: (day += 2) });
    const held = [];
    for (let i = 0; i < times; i++) {
      const got = await open("https://firm.test/config.json", { patience });
      if (!got.whole) held.push(got.held);
    }
    seed = 7;
    const got = await open("docs/");
    assert.deepEqual(got.tried, front(3, c));
    assert.ok(held.length, `${patience}: it did hang up`);
    return { held: Math.min(...held), ms: got.ms };
  };
  for (const patience of [0.3, 1, 2]) {
    for (const times of [1, 3]) {
      const [was, now] = [await after(0, patience, times), await after(1, patience, times)];
      assert.ok(now.held < 3000, `it left early: ${now.held}`);
      assert.equal(now.ms, was.ms, `after ${patience}`);
    }
  }
  for (const patience of [3, 3.5, 4]) {
    const [was, now] = [await after(0, patience, 1), await after(1, patience, 1)];
    assert.ok(now.held >= 3000, String(now.held));
    assert.ok(now.ms <= Math.max(was.ms, now.held - 1000) && now.ms <= MOST, `${JSON.stringify(now)} and ${was.ms}`);
  }
});

test("one that left both late and early, and then read on, waits no longer on a first page than before", async () => {
  let day = 60;
  const after = async (c, reads) => {
    const open = bot(planOf(c), { day: (day += 2) });
    const left = [];
    // First after 3.3 seconds, then after one, so both its limit and that it left early are known.
    for (const [patience, least, most] of [[3.1, 3000, 4000], [0.8, 0, 3000]]) {
      for (let i = 0; i < 9 && !left.some((ms) => ms >= least && ms < most); i++) {
        const got = await open("https://firm.test/config.json", { patience });
        if (!got.whole) left.push(got.held);
      }
    }
    assert.ok(left.some((ms) => ms >= 3000) && left.at(-1) < 3000, left.join(", "));
    for (const path of ["overview", "deploy", "overview"].slice(0, reads)) assert.ok((await open(`docs/docs/${path}.md`)).whole);
    const out = [];
    for (const name of FRONTS) {
      seed = 7;
      out.push((await open(`${name}/`)).ms);
    }
    return out;
  };
  for (const reads of [0, 2, 3]) assert.deepEqual(await after(1, reads), await after(0, reads), `${reads} pages read`);
});

test("a bot that reads on is never held for less with the new choice", async () => {
  const pages = async (c, reads) => {
    const open = bot(planOf(c));
    for (let i = 0; i < reads; i++) await open("docs/docs/overview.md");
    const out = [];
    for (const path of [...FRONTS.map((name) => `${name}/`), "docs/", "docs/", "docs/"]) {
      seed = 7;
      out.push((await open(path)).ms);
    }
    return out;
  };
  for (const reads of [0, 2, 4, 10]) {
    const [was, now] = [await pages(0, reads), await pages(1, reads)];
    now.forEach((ms, i) => assert.ok(ms >= was[i] && (ms === was[i] || ms <= MOST), `${reads} read, page ${i}: ${was[i]} became ${ms}`));
    if (!reads) assert.ok(now[0] > was[0]);
    if (reads === 10) assert.ok(now[0] > 2 * MOST, `${now[0]}`);
  }
});

test("one that hangs up on the longer first page gets the next ones as quickly as before", async () => {
  const open = bot(planOf(1), { day: 40 });
  const first = await open("docs/", { patience: 1.2 });
  assert.deepEqual([first.whole, first.tried], [false, front(3, 1)]);
  const plain = bot(planOf(0), { day: 44 });
  const was = await plain("docs/", { patience: 0.5 });
  assert.equal(was.whole, false);
  for (const [path, i] of [["docs/", 1], ["api/", 2]]) {
    seed = i;
    const now = await open(path);
    seed = i;
    assert.equal(now.ms, (await plain(path)).ms, path);
  }
});

test("the pages that come after a first page are paced as they would have been", async () => {
  const pages = async (c) => {
    const open = bot(planOf(c));
    const out = [];
    for (const path of ["docs/", "docs/docs/overview.md", "docs/docs/deploy.md", "docs/docs/overview.md"]) {
      seed = 7;
      const { ms, tag, whole } = await open(path);
      assert.deepEqual([tag, whole], ["lead:a", true], path);
      out.push([path, tag, whole, ms]);
    }
    return out;
  };
  const [was, now] = [await pages(0), await pages(1)];
  assert.ok(now[0][3] > was[0][3]);
  assert.ok(was[3][3] > was[1][3], "each a little longer");
  assert.deepEqual(now.slice(1), was.slice(1));
});

test("on the names of the API, the backups and the builds an answer takes as long as the bot has waited for a file", async () => {
  const PATHS = ["api/", "backup/", "ci/", "ci/builds/150", "backup/nothing-2026-12-01.sql.gz"];
  // After the days of all other tests here, as what a network gave up at is known for a day.
  let day = 100;
  const visit = async (paths, { files = 0, ...more } = {}) => {
    const open = bot(planOf(0), { day: (day += 2), ...more });
    let sat = 0;
    for (let i = 0; i < files; i++) sat = Math.max(sat, (await open("https://firm.test/config.json")).ms);
    const got = [];
    for (const path of paths) got.push(await open(path));
    return { sat, got };
  };
  for (const path of PATHS) {
    const [unknown, known] = [await visit([path]), await visit([path], { files: 4 })];
    const [was, now] = [unknown.got[0], known.got[0]];
    assert.ok(was.ms <= MOST, `${path}: ${was.ms} for one that nobody knows`);
    assert.ok(known.sat > 10000, String(known.sat));
    assert.ok(now.ms > 2 * was.ms && now.ms <= 66000 && now.ms <= known.sat * 1.4, `${path}: ${now.ms} after ${known.sat}, and ${was.ms} before`);
    assert.equal(now.status, was.status, path);
    assert.ok(now.whole, path);
    if (was.status !== 200) assert.equal(now.tag, "step:a", path);
  }
  // Nothing else gets longer by it: not another name, and not the page after one that took long.
  const [alone, after] = [await visit(["docs/"], { files: 4 }), await visit(["api/", "docs/"], { files: 4 })];
  assert.ok(alone.got[0].ms <= MOST && after.got[1].ms <= 1.5 * MOST, `${alone.got[0].ms} and ${after.got[1].ms}`);
  // One network in ten is left as it was, to compare with.
  const left = await visit(["ci/builds/150"], { files: 4, ip: inGroup(1) });
  assert.ok(left.got[0].ms <= MOST && left.got[0].tag === "", JSON.stringify(left.got[0].ms));
});

test("a plain settings file on the names of the backups and the builds is held as long as any other file", async () => {
  let day = 140;
  const last = async (path) => {
    const open = bot(planOf(0), { day: (day += 2) });
    for (let i = 0; i < 4; i++) await open("https://firm.test/config.json");
    return open(path);
  };
  const usual = await last("https://firm.test/config.json");
  for (const path of ["backup/twilio.json", "backup/.env.2", "ci/env.dev.json", "ci/compose.yaml"]) {
    const got = await last(path);
    assert.deepEqual([got.status, got.whole], [200, true], path);
    assert.ok(got.ms > 10000 && got.ms > usual.ms / 2, `${path}: ${got.ms}, and ${usual.ms} for a file of the site`);
  }
});

test("the place is one of the catalogue, with a choice that came with 0.50.0", () => {
  assert.deepEqual(PLACES["front.wait"].choices.map(({ value, since }) => [value, since]), [[0, "0.50.0"], [2500, "0.50.0"]]);
});
