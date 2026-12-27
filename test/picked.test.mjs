// "Only these bots": a name in a list narrows the whole page to who is behind it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { collect, isPiece, render, report } from "../src/report.js";
import { findPicked, pickOf, PICK_LIMIT } from "../src/picked.js";
import { answers, picking, runner, world } from "../tools/fixtures.mjs";

const now = Date.UTC(2026, 11, 20, 14) / 1000;
const probes = world({ now, probes: 300 });
const run = picking(probes);
const options = { dataset: "d", range: "7d", base: "/lab", now, hiding: false };
const show = (only, more = {}) => report(run, { ...options, only, ...more });
const count = (html, title) => Number(new RegExp(`<h2>${title}</h2><div class="big">([\\d,]+)<`).exec(html)[1].replace(",", ""));
const ipsOf = (list) => new Set(list.map((p) => p.ip));

test("only what a list can hold is a pick, and nothing of it can end a question early", () => {
  assert.deepEqual(pickOf("tool:Says: x"), { of: "tool", name: "Says: x" });
  assert.deepEqual(pickOf("path:/.env"), { of: "path", name: "/.env" });
  for (const bad of [undefined, null, "", "tool", "tool:", ":x", "ip:192.0.2.1", "constructor:x", "tool:a\nb", "country:us", "country:USA", "country:U'", "path:.env", "path:/a'b", "path:/a\\", "path:/a b", `path:/${"a".repeat(195)}`]) assert.equal(pickOf(bad), null, String(bad));
});

test("no question ever holds a name that somebody else chose", async () => {
  const asked = [];
  const evil = "x') OR 1=1 --";
  for (const of of ["provider", "trap", "after", "tool", "far"]) {
    const found = await findPicked(async (sql) => (asked.push(sql), [{ ip: "1' OR", asn: "1'", org: evil, n: 1 }]), "FROM d WHERE 1", { of, name: evil });
    asked.push(found.where);
  }
  assert.ok(asked.length > 9 && asked.every((sql) => !sql.includes("OR 1=1") && !sql.includes("1' OR") && !sql.includes("'1''")));
});

test("each list leads to exactly the bots behind the name, and all they did", async () => {
  const all = await show("");
  assert.ok(!all.includes("Only these bots"));
  const links = [...all.matchAll(/class="lbl[^>]*><a href="[^"]*&amp;only=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
  for (const of of ["provider", "country", "trap", "path", "after", "tool", "far"]) assert.ok(links.some((l) => l.startsWith(`${of}:`)), of);
  for (const only of new Set(links)) {
    const html = await show(only);
    const { name } = pickOf(only);
    assert.ok(count(html, "Probes") > 0, only);
    assert.ok(html.includes(`aria-current="true">Only ${name}</a>`), only);
  }
  const git = ipsOf(probes.filter((p) => p.path === "/.git/config"));
  const theirs = probes.filter((p) => git.has(p.ip)).length;
  assert.equal(count(await show("path:/.git/config"), "Probes"), theirs);
  assert.equal(count(await show("path:/.git/config"), "Different IPs"), git.size);
  assert.equal(count(await show("country:DE"), "Probes"), probes.filter((p) => p.country === "DE").length);
});

test("new and returning bots: how long they stayed away, and who they are", async () => {
  const at = (ip, daysAgo, more = {}) => ({ ...probes[0], ip, t: now - Math.round(daysAgo * 86400), ...more });
  const mine = [at("192.0.2.1", 2), at("192.0.2.1", 1), at("192.0.2.2", 6.9), at("192.0.2.3", 6), at("192.0.2.4", 1), at("192.0.2.5", 0.5)];
  // 1 was never here before, though it came twice. The others stayed away for 0.2, 2, 6 and 13 days.
  const before = [at("192.0.2.2", 7.1), at("192.0.2.3", 9), at("192.0.2.3", 8), at("192.0.2.4", 7.01), at("192.0.2.5", 13.5), at("192.0.2.9", 12)];
  const both = picking(mine, { earlier: before });
  const html = await report(both, { ...options, only: "" });
  const card = html.slice(html.indexOf("New and returning (IPs)")).split("</section>")[0];
  assert.match(card, /<b>80%<\/b> had been here before/);
  const shown = [...card.matchAll(/">([^<]+)<\/a><\/span>.*?class="n">(\d+)</gs)].map((m) => [m[1], m[2]]);
  assert.deepEqual(shown, [["First time here", "1"], ["Back within a day", "1"], ["Back in 1 to 3 days", "1"], ["Back in 3 to 7 days", "1"], ["Back after a week", "1"]]);
  assert.match(await report(both, { ...options, only: "back:Back after a week" }), /Only Back after a week/);
  assert.ok(!(await report(both, { ...options, range: "90d" })).includes("New and returning"), "nothing is on record before 90 days");
  const asked = [];
  await collect(async (sql) => (asked.push(sql), []), { ...options, dataset: "d", site: "shop.example", except: " AND index1 NOT IN ('192.0.2.77')", piece: "latest" });
  const seen = asked.find((sql) => sql.includes("AS again"));
  assert.ok(seen.includes("INTERVAL '90' DAY") && seen.includes("192.0.2.77") && seen.includes("shop.example"));
});

test("the pick stays when the range changes, and there is a way back", async () => {
  const html = await show("country:DE");
  assert.match(html, /<nav class="seg" aria-label="Only these bots"><a href="\/lab\?range=7d">Everyone<\/a>/);
  assert.match(html, /href="\/lab\?range=30d&amp;only=country%3ADE">30 days/);
  assert.match(html, /href="\/lab\?range=7d&amp;known=hide&amp;only=country%3ADE">Hide known bots/);
  // Pressing another name puts it in the place of this one.
  assert.ok(!/only=[^"]*only=/.test(html));
});

test("a name nobody has, or more bots than fit, is said and not hidden", async () => {
  const nobody = await show("tool:No such tool");
  assert.equal(count(nobody, "Probes"), 0);
  assert.match(nobody, /Only No such tool/);
  const many = Array.from({ length: PICK_LIMIT + 5 }, (_, i) => ({ ip: `198.51.${i >> 8}.${i & 255}`, n: i }));
  const found = await findPicked(async () => many, "FROM d WHERE 1", { of: "path", name: "/.env" });
  assert.equal(found.where.split(",").length, PICK_LIMIT);
  assert.ok(found.cut && !found.where.includes("'198.51.0.0'"), "the quietest are left out");
  assert.match(render({ ...(await collect(run, options)), picked: { of: "path", name: "/.env", list: true, cut: true } }, options), /Only \/\.env <span class="n">300 busiest<\/span>/);
});

test("bots found by what they do are not held against the time before", async () => {
  const earlier = world({ now: now - 7 * 86400, probes: 100, seed: 9 });
  const both = picking(probes, { earlier });
  assert.match(await report(both, { ...options, only: "country:DE" }), /the 7 days before/);
  assert.ok(!(await report(both, { ...options, only: "path:/.env" })).includes("the 7 days before"));
});

test("if the bots can't be found, no page says it is about them", async () => {
  await assert.rejects(report(async () => { throw new Error("no"); }, { ...options, only: "tool:curl" }));
  assert.ok(isPiece("who"));
  assert.ok(await report(runner(answers(probes)), options));
});
