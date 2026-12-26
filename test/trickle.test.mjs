// How a decoy is sent: quickly at first, then in uneven pieces over the delay
// that was chosen for it, and under .git never with a long pause. The clock
// here only moves when a test moves it, so minutes pass in milliseconds.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { labyrinth, schedule, GIT_GAP_MS } from "../src/trap.js";

const SITE = "https://site.test";
const flush = () => new Promise((resolve) => setImmediate(resolve));
// What a stay was settled with. On a clock that stands still a stay that was
// never settled would be waited for without end, so that is a failure here.
async function settled(stay) {
  let how;
  stay.then((value) => (how = value));
  for (let i = 0; i < 5 && !how; i++) await flush();
  assert.ok(how, "the stay was never settled");
  return how;
}

// A generator with a seed, so a failure can be run again.
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}
const sum = (list) => list.reduce((a, b) => a + b, 0);
// How many pieces a decoy that is not under .git is sent in, give or take the
// one that depends on when its first piece left.
const wanted = (delayMs) => Math.max(16, Math.min(64, Math.ceil(((delayMs - 400) * 1.3) / 2000) + 1));
const about = (count, delayMs, length) => count === length || (count <= length && Math.abs(count - wanted(delayMs)) <= 1 && count >= 16 && count <= 64);
// Bytes with a line end every `line` bytes (none at all when line is 0).
const body = (length, line = 0) => Uint8Array.from({ length }, (_, i) => (line && (i + 1) % line === 0 ? 10 : 97));

// Runs `work` on a clock that stands still. open() sends a GET through the
// trap and notes when each piece of the answer arrives; advance() moves time
// on a millisecond at a time, letting whatever a timer woke up run its course.
async function clocked(work) {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1700000000000 });
  const mocked = globalThis.setTimeout;
  let fired = 0;
  let seen = 0;
  globalThis.setTimeout = (fn, ms, ...rest) => mocked(() => (fired++, fn(...rest)), ms);
  const open = async (path, delayMs, init = {}, options = {}) => {
    const started = Date.now();
    const run = { pieces: [], over: false, hit: null, stay: null };
    const res = labyrinth(new Request(SITE + path, init), { delayMs, ...options, onHit: (hit, stay) => Object.assign(run, { hit, stay }) });
    run.status = res.status;
    run.reader = res.body.getReader();
    (async () => {
      try {
        for (;;) {
          const { done, value } = await run.reader.read();
          if (done) break;
          run.pieces.push({ at: Date.now() - started, bytes: value });
        }
      } catch {
        // The test hung up.
      }
      run.over = true;
    })();
    await flush();
    run.advance = async (ms) => {
      for (let i = 0; i < ms && !run.over; i++) {
        mock.timers.tick(1);
        if (fired !== seen) {
          seen = fired;
          await flush();
        }
      }
    };
    run.elapsed = () => Date.now() - started;
    run.text = () => Buffer.concat(run.pieces.map((p) => p.bytes)).toString();
    run.gaps = () => run.pieces.map((p, i) => p.at - (i ? run.pieces[i - 1].at : 0));
    return run;
  };
  try {
    await work(open);
  } finally {
    globalThis.setTimeout = mocked;
    mock.timers.reset();
  }
}

test("a plan spreads the body over the delay in uneven pieces", () => {
  for (const length of [42, 252, 720, 1091, 3000]) {
    for (const delayMs of [1000, 4200, 7000, 20000, 60000, 120000]) {
      const spreads = [];
      for (let seed = 1; seed <= 200; seed++) {
        const bytes = body(length, 24);
        const plan = schedule(bytes, delayMs, 0, seeded(seed * 31 + length + delayMs));
        const where = `seed ${seed}, ${length} bytes over ${delayMs} ms`;
        // Whole pieces in order, ending where the body ends.
        assert.equal(plan.ends.length, plan.waits.length, where);
        assert.ok(plan.ends.every((end, i) => Number.isInteger(end) && end > (i ? plan.ends[i - 1] : 0)), where);
        assert.equal(plan.ends.at(-1), length, where);
        // The first piece leaves quickly, and the last one at the delay.
        assert.ok(plan.waits[0] >= 300 && plan.waits[0] <= 500, `${where}: first after ${plan.waits[0]} ms`);
        assert.ok(plan.waits.every((wait) => Number.isInteger(wait) && wait >= 0), where);
        assert.deepEqual([sum(plan.waits), plan.totalMs], [delayMs, delayMs], where);
        // Sixteen pieces at the least, and enough that no pause passes two seconds
        // (up to sixty-four pieces, which covers a delay of a minute and a half).
        assert.ok(about(plan.ends.length, delayMs, length), `${where}: ${plan.ends.length} pieces`);
        if (delayMs <= 60000 && plan.ends.length < length) assert.ok(Math.max(...plan.waits) <= 2001, `${where}: a pause of ${Math.max(...plan.waits)} ms`);
        // The pauses differ, each within three tenths of the average one.
        const rest = plan.waits.slice(1);
        const average = sum(rest) / rest.length;
        assert.ok(rest.every((wait) => wait <= average * 1.3 + 1 && wait >= average * 0.7 - 1), where);
        assert.ok(new Set(rest).size > 1, `${where}: every pause the same`);
        spreads.push((Math.max(...rest) - Math.min(...rest)) / average);
        // Pieces end where lines end while there are lines to go round.
        if (Math.floor((length - 1) / 24) >= plan.ends.length - 1) assert.ok(plan.ends.slice(0, -1).every((end) => bytes[end - 1] === 10), where);
        else for (let end = 24; end < length; end += 24) assert.ok(plan.ends.includes(end), `${where}: line end ${end} is not a cut`);
      }
      // Between the longest pause and the shortest there is usually about half the average.
      spreads.sort((a, b) => a - b);
      assert.ok(spreads[100] > 0.4 && spreads[100] <= 0.62, `${length} bytes over ${delayMs} ms: spread ${spreads[100].toFixed(2)}`);
    }
  }
  // Sizes of the pieces are not all alike either, lines or no lines.
  for (const line of [0, 24]) {
    const plan = schedule(body(1000, line), 60000, 0, seeded(7));
    const sizes = plan.ends.map((end, i) => end - (i ? plan.ends[i - 1] : 0));
    assert.ok(new Set(sizes).size >= (line ? 2 : 8), `sizes ${sizes}`);
  }
  // Odd inputs: an empty body, one byte, a delay too short to wait for.
  assert.deepEqual(schedule(body(0), 7000, 0, seeded(1)).ends, [0]);
  assert.deepEqual(schedule(body(1), 7000, 0, seeded(1)).ends, [1]);
  const instant = schedule(body(100, 10), 0.2, 0, seeded(1));
  assert.deepEqual([instant.totalMs, sum(instant.waits), instant.ends.at(-1)], [0, 0, 100]);
  const short = schedule(body(100, 10), 40, 0, seeded(1));
  assert.ok(short.waits[0] <= 20 && short.totalMs === 40);
});

test("under .git no pause is long, whatever the delay", () => {
  for (let seed = 1; seed <= 200; seed++) {
    for (const length of [1, 21, 41, 250]) {
      for (const delayMs of [1000, 7000, 60000, 120000]) {
        const plan = schedule(body(length, length === 250 ? 23 : length), delayMs, GIT_GAP_MS, seeded(seed * 17 + length + delayMs));
        const where = `seed ${seed}, ${length} bytes over ${delayMs} ms`;
        assert.ok(plan.waits[0] >= 300 && plan.waits[0] <= 500, where);
        assert.ok(Math.max(...plan.waits) <= 1500, `${where}: a pause of ${Math.max(...plan.waits)} ms`);
        assert.equal(sum(plan.waits), plan.totalMs, where);
        assert.equal(plan.ends.at(-1), length, where);
        // Enough single bytes fill any delay; too few and the decoy ends early.
        const room = plan.waits[0] + ((length - 1) * GIT_GAP_MS) / 1.3;
        if (room >= delayMs) assert.equal(plan.totalMs, delayMs, where);
        else {
          assert.equal(plan.ends.length, length, `${where}: single bytes`);
          assert.ok(plan.totalMs < delayMs && Math.abs(plan.totalMs - room) <= 1, `${where}: ${plan.totalMs} ms`);
        }
      }
    }
  }
  // The three sizes a tool copying a repository asks for most, at a minute:
  // HEAD and a ref end early, the config fills the minute.
  const totals = [21, 41, 250].map((length) => schedule(body(length, 23), 60000, GIT_GAP_MS, seeded(3)).totalMs);
  assert.ok(totals[0] > 20000 && totals[0] < 23000 && totals[1] > 42000 && totals[1] < 45000 && totals[2] === 60000, `${totals}`);
});

test("a .git file arrives in time for a tool that will not wait three seconds", async () => {
  const expected = { "/.git/HEAD": 21, "/.git/refs/heads/main": 41, "/.git/config": 252, "/.git/": 118 };
  await clocked(async (open) => {
    for (const [path, length] of Object.entries(expected)) {
      for (const delayMs of [1000, 7000, 60000, 120000]) {
        const run = await open(path, delayMs);
        await run.advance(delayMs + 10);
        const where = `${path} over ${delayMs} ms`;
        assert.ok(run.over, where);
        assert.equal(run.text().length, length, where);
        const gaps = run.gaps();
        const total = run.pieces.at(-1).at;
        assert.ok(gaps[0] >= 300 && gaps[0] <= 500, `${where}: first piece after ${gaps[0]} ms`);
        assert.ok(Math.max(...gaps) <= 1500, `${where}: a pause of ${Math.max(...gaps)} ms`);
        assert.equal(run.elapsed(), total, "the answer ends with its last piece");
        // Long enough to fill the delay, or every byte on its own and an early end.
        const fills = gaps[0] + ((length - 1) * GIT_GAP_MS) / 1.3 >= delayMs;
        if (fills) assert.equal(total, delayMs, where);
        else assert.ok(total < delayMs && run.pieces.every((p) => p.bytes.length === 1), where);
        // The stay is settled as it always was, and the record says what was really planned.
        assert.deepEqual(await settled(run.stay), { heldMs: total, completed: true }, where);
        assert.equal(run.hit.delayMs, total, where);
      }
    }
  });
});

test("any other decoy takes the whole delay, a line or so at a time", async () => {
  const paths = ["/.env", "/backup.sql", "/admin/", "/backup.sql.gz", "/xmlrpc.php"];
  // What each one says in full, fetched before the clock is stopped, and in
  // the same week as what is timed.
  const now = Date.UTC(2026, 11, 1);
  const bodies = new Map();
  for (const path of paths) {
    const res = labyrinth(new Request(SITE + path, { headers: { "cf-connecting-ip": "203.0.113.9" } }), { delayMs: 0.2, now });
    bodies.set(path, Buffer.from(await res.arrayBuffer()));
  }
  await clocked(async (open) => {
    for (const path of paths) {
      for (const delayMs of [1000, 7000, 60000]) {
        const run = await open(path, delayMs, { headers: { "cf-connecting-ip": "203.0.113.9" } }, { now });
        const whole = bodies.get(path);
        await run.advance(delayMs + 10);
        const where = `${path} over ${delayMs} ms`;
        const gaps = run.gaps();
        assert.ok(run.over && Buffer.concat(run.pieces.map((p) => p.bytes)).equals(whole), where);
        assert.ok(gaps[0] >= 300 && gaps[0] <= 500, `${where}: first piece after ${gaps[0]} ms`);
        assert.equal(run.pieces.at(-1).at, delayMs, where);
        assert.deepEqual(await settled(run.stay), { heldMs: delayMs, completed: true }, where);
        assert.equal(run.hit.delayMs, delayMs, where);
        assert.ok(about(run.pieces.length, delayMs, whole.length), `${where}: ${run.pieces.length} pieces`);
        assert.ok(Math.max(...gaps) <= 2001, `${where}: a pause of ${Math.max(...gaps)} ms`);
        // Text goes out in whole lines while it has lines enough; with fewer, every line end is still a cut.
        const lines = whole.filter((byte) => byte === 10).length;
        const whole_lines = run.pieces.filter((p) => p.bytes.at(-1) === 10).length;
        if (path === "/xmlrpc.php") assert.equal(lines, 0);
        else if (path === "/backup.sql.gz") assert.ok(whole_lines >= Math.min(run.pieces.length, lines) - 2, where);
        else if (lines >= run.pieces.length) assert.ok(whole_lines === run.pieces.length && lines > 7, where);
        else assert.equal(whole_lines, lines, where);
        // No two runs keep the same time: the pauses are drawn afresh.
        const again = await open(path, delayMs, { headers: { "cf-connecting-ip": "203.0.113.9" } });
        await again.advance(delayMs + 10);
        if (delayMs >= 7000) assert.notDeepEqual(again.gaps(), gaps, where);
      }
    }
  });
});

test("a client that hangs up is noticed, and its stay is settled", async () => {
  await clocked(async (open) => {
    // The platform says so through the request's signal.
    const gone = new AbortController();
    const told = await open("/.env", 60000, { signal: gone.signal });
    await told.advance(5000);
    assert.ok(told.pieces.length >= 1 && !told.over);
    gone.abort();
    assert.deepEqual(await settled(told.stay), { heldMs: 5000, completed: false });
    await told.reader.cancel();

    // Or the response is dropped while a pause is running.
    const dropped = await open("/.git/config", 60000);
    await dropped.advance(3000);
    await dropped.reader.cancel();
    assert.deepEqual(await settled(dropped.stay), { heldMs: 3000, completed: false });
    // What was still waiting to go out is given up without a fuss.
    await dropped.advance(5000);

    // Gone before the trap even answered.
    const early = new AbortController();
    early.abort();
    const never = await open("/backup.sql", 60000, { signal: early.signal });
    assert.deepEqual(await settled(never.stay), { heldMs: 0, completed: false });
    await never.reader.cancel();

    // Nobody reads and nobody says they left: the stay settles anyway, on
    // the pauses that are known to have run.
    let stay;
    const res = labyrinth(new Request(`${SITE}/.env`), { delayMs: 7000, onHit: (hit, s) => (stay = s) });
    await flush();
    for (let i = 0; i < 7000 + 5000; i++) {
      mock.timers.tick(1);
      if (i % 50 === 0) await flush();
    }
    await flush();
    const how = await settled(stay);
    assert.equal(how.completed, false);
    assert.ok(how.heldMs >= 300 && how.heldMs <= 500, `${how.heldMs} ms`);
    await res.body.cancel();
  });
});

test("the delay a pacer picks is still the delay, unless the decoy has to end early", async () => {
  await clocked(async (open) => {
    const paced = { pace: () => ({ delayMs: 30000, tag: "long:long" }) };
    const env = await open("/.env", 7000, {}, paced);
    await env.advance(30010);
    assert.deepEqual([env.hit.delayMs, env.hit.pace.tag, env.pieces.at(-1).at], [30000, "long:long", 30000]);
    // A ref is 41 bytes: at 1.4 s a byte it cannot be made to last a minute.
    const ref = await open("/.git/refs/heads/main", 7000, {}, { pace: () => ({ delayMs: 60000, tag: "long:long" }) });
    await ref.advance(60010);
    assert.ok(ref.hit.delayMs < 46000 && ref.hit.delayMs > 42000, `${ref.hit.delayMs} ms`);
    assert.deepEqual(await settled(ref.stay), { heldMs: ref.hit.delayMs, completed: true });
    assert.equal(ref.hit.pace.delayMs, 60000, "what the pacer asked for is kept beside it");
  });
});
