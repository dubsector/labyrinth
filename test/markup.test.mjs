// The same page written differently (src/markup.js). That it looks the same is for the rules
// below: what two rules both say has to stay in its order.
import test from "node:test";
import assert from "node:assert/strict";
import { rulesOf, shuffled, writerOf } from "../src/markup.js";

const drawer = (start) => (about) => {
  let h = start;
  for (const c of about) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return Array.from({ length: 8 }, (_, i) => (Math.imul(h ^ (i * 0x9e3779b1), 0x2c1b3c6d) >>> 0) / 2 ** 32);
};
const CSS = "*{box-sizing:border-box}a{color:red}main,.in{max-width:10px;margin:0 auto;padding:0 5px}.in{padding:1px;color:blue}.card{border:1px solid;border-top:0;font:1rem x;font-size:2rem}@media(max-width:40rem){.in{padding:2px}.two{display:block}}.two{gap:.5rem}";
const PAGE = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>A</title>\n<style>${CSS}</style>\n</head>\n<body>\n<header><nav><a class="door" href="/portal">In</a></nav></header>\n<main class="in odd"><p class="in">x class=in</p></main>\n<footer>f</footer>\n</body>\n</html>\n`;

// For each selector, what counts in the end.
function ends(rules, out = {}, about = "") {
  for (const rule of rules) {
    if (rule.rules) ends(rule.rules, out, rule.to);
    else for (const to of rule.to.split(",")) for (const [name, value] of rule.says) (out[name.split("-")[0]] ||= []).push(`${about}${to}{${name}:${value}}`);
  }
  return out;
}

test("rules and what is in them only change places where it makes no difference", () => {
  const before = ends(rulesOf(CSS));
  let changed = 0;
  for (let start = 1; start < 60; start++) {
    const after = shuffled(rulesOf(CSS), drawer(start), "rules");
    assert.deepEqual(ends(after), before, String(start));
    if (JSON.stringify(after) !== JSON.stringify(rulesOf(CSS))) changed++;
  }
  assert.ok(changed > 40, String(changed));
});

test("a page keeps its text, its links and its rules, whoever writes it", () => {
  const all = new Set();
  for (let start = 1; start < 40; start++) {
    const page = writerOf(drawer(start))(PAGE);
    assert.equal(page, writerOf(drawer(start))(PAGE));
    all.add(page);
    assert.match(page, /^<!doctype html>\n<html lang="en">\n<head>\n\s*<meta charset="utf-8">/i);
    assert.ok(page.includes(">x class=in</p>") && page.includes('href="/portal">In</a>') && page.includes("<title>A</title>"));
    const [, two, odd] = /<main[^>]* class="([\w-]+) (\w+)"/.exec(page);
    assert.equal(odd, "odd", "a name that is not ours stays");
    assert.equal(two, /<p class="([\w-]+)"/.exec(page)[1]);
    const style = /<style>([\s\S]*?)<\/style>/.exec(page)[1];
    assert.ok(style.includes(`.${two}`) && !/undefined/.test(page));
    assert.equal(rulesOf(style.replace(/\s+/g, " ")).length, rulesOf(CSS).length);
  }
  assert.equal(all.size, 39);
  assert.equal(writerOf(drawer(1))("plain text"), "plain text");
});
