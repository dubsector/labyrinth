// The numbers on top of the Activity page: held against the time before, the typical
// bot, and the time wasted with the versions marked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { against, collect, newVersions, render, timeline, RANGES } from "../src/report.js";
import { answers, runner, world } from "../tools/fixtures.mjs";

const DAY = 86400;
const now = Date.UTC(2026, 11, 20, 14) / 1000;
const probes = world({ now, probes: 200 });
const earlier = world({ now: now - 7 * DAY, probes: 100, seed: 9 });
const show = async (results, range = "7d") => render(await collect(runner(results), { dataset: "d", range }), { base: "/lab", now });

test("a change is said in plain words, and only when there is one to say", () => {
  assert.equal(against(130, 100, "the day before"), "<b>Up 30%</b> from the day before.");
  assert.equal(against(70, 100, "the day before"), "<b>Down 30%</b> from the day before.");
  assert.equal(against(100, 100, "the day before"), "The same as the day before.");
  assert.equal(against(200, 100, "the day before"), "<b>2 times</b> the day before.");
  assert.equal(against(820, 100, "the day before"), "<b>8.2 times</b> the day before.");
  assert.equal(against(2500, 100, "the day before"), "<b>25 times</b> the day before.");
  for (const [is, was] of [[0, 5], [5, 0], [NaN, 5], [5, undefined]]) assert.equal(against(is, was, "x"), "");
});

test("the numbers on top are held against as long a time before", async () => {
  const html = await show(answers(probes, { earlier }));
  assert.match(html, /<div class="big">200<\/div><p class="note"><b>2 times<\/b> the 7 days before\./);
  assert.match(html, /A typical bot lost [\d.]+m?s[^<]*<\/b> \(the middle one\), [^<]+ the 7 days before\./);
  assert.match(html, /Clouds and hosting companies\. \d+% the 7 days before\./);
});

test("nothing is compared when the time before is not all on record, or was too quiet", async () => {
  const late = earlier.filter((p) => p.t > now - 12 * DAY);
  for (const before of [[], late, earlier.slice(0, 19)]) {
    const html = await show(answers(probes, { earlier: before }));
    assert.ok(!html.includes("days before"), `${before.length} before`);
    assert.match(html, /Every trapped request counts as one\./);
    assert.match(html, /A typical bot lost/);
  }
  assert.ok(!(await show(answers(probes.slice(0, 15)))).includes("typical bot"), "a handful has no typical one");
});

test("one big catch does not move the typical bot", async () => {
  const lost = (html) => /A typical bot lost ([^<]+)</.exec(html)[1];
  const huge = [...probes, { ...probes[0], ms: 9e7 }];
  assert.equal(lost(await show(answers(huge))), lost(await show(answers(probes))));
});

test("a failed question costs its own words and nothing else", async () => {
  const run = runner(answers(probes, { earlier }));
  const broken = /AS began|AS held|blob16 AS v/;
  const html = render(await collect(async (sql) => { if (broken.test(sql)) throw new Error("no"); return run(sql); }, { dataset: "d", range: "7d" }), { base: "/lab", now });
  assert.match(html, /<div class="big">200<\/div><p class="note">Every trapped/);
  assert.match(html, /Time wasted per day<\/h2><p class="peak">/);
  assert.ok(!html.includes("Query failed") && !html.includes("NaN") && !html.includes("undefined"));
});

test("a version is marked where a newer one was first met, never the first or an older one", () => {
  const at = (v, hours) => ({ v, t: now - 48 * 3600 + hours * 3600 });
  const marks = newVersions([at("0.9.0", 0), at("", 1), at("0.10.0", 5), at("0.8.0", 31), at("0.11.0", 32), at("0.12.0", 33), at("<b>", 34)], DAY);
  assert.deepEqual([...marks.values()], ["Maze 0.10.0", "Maze 0.11.0 to 0.12.0"]);
  assert.equal(newVersions([at("0.9.0", 0)], DAY).size, 0);
});

test("time wasted is drawn by the day, by the hour for one day, with its versions", async () => {
  const mixed = probes.map((p) => ({ ...p, version: p.t > now - 3 * DAY ? "0.10.0" : "0.9.0" }));
  const html = await show(answers(mixed, { earlier }));
  assert.match(html, /<h2>Probes per 6 hours<\/h2>/);
  assert.match(html, /<h2>Time wasted per day<\/h2>/);
  assert.equal([...html.matchAll(/data-new="Maze 0\.10\.0"/g)].length, 1);
  assert.match(html, /<button type="button">New version<\/button>/);
  const day = html.slice(html.indexOf("Time wasted per day"));
  const drawn = [...day.slice(0, day.indexOf("</section>")).matchAll(/class="col[^"]*" data-t="\d+" data-n="(\d+)"/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  assert.equal(drawn, probes.reduce((sum, p) => sum + p.ms, 0), "every probe is in one of the columns");
  assert.match(await show(answers(world({ now, days: 1, probes: 50 }), { bucket: 3600 }), "24h"), /<h2>Time wasted per hour<\/h2>/);
  assert.equal(timeline([], RANGES["7d"], now), '<p class="empty">No activity yet.</p>');
});
