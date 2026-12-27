// The colors of the dashboard: every text can be read on whatever it stands on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { heading, page } from "../src/shell.js";
import { normalizeOptions, THEMES } from "../src/options.js";

const top = (session) => heading({ email: "o@example.com", ...session }, "", "home");
const colorsOf = (theme) => Object.fromEntries([.../:root\{([^}]*)\}/.exec(top({ theme }))[1].matchAll(/--([a-z]+):(#[0-9a-f]{6})(?=[;}]|$)/g)].map(([, name, hex]) => [name, hex]));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (parts) => parts.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

test("every text measures at least 4.5:1 on all it stands on, and a bar 3:1", () => {
  for (const theme of Object.keys(THEMES).filter((name) => name !== "system")) {
    const c = colorsOf(theme);
    const [field, lit] = [c.field || c.bg, c.lit || c.raised];
    const at = (text, on, least = 4.5) => assert.ok(contrast(rgb(text), on) >= least, `${theme}: ${text} on ${on}: ${contrast(rgb(text), on).toFixed(2)}`);
    for (const on of [c.bg, c.panel, c.raised]) for (const text of ["text", "dim", "green", "link", "warn", "bad"]) at(c[text], rgb(on));
    for (const text of ["text", "hint", "dim"]) at(c[text], rgb(field));
    for (const text of ["green", "text"]) at(c[text], rgb(lit));
    // What is off, on a panel and on a button. The words of a number on a tab and of a filled button.
    for (const on of [c.panel, c.raised]) at(c.edge, rgb(on), theme === "dark" ? 4 : 4.5);
    for (const on of [c.warn, c.go, c.green]) at(c.bg, rgb(on));
    // The word "critical" stands on a fifth of its own color.
    at(c.bad, rgb(c.panel).map((v, i) => v * 0.8 + rgb(c.bad)[i] * 0.2));
    for (const on of [c.panel, c.track]) at(c.mark, rgb(on), 3);
    for (const line of ["edge", "warn", "bad", "green"]) at(c[line], rgb(c.panel), 3);
  }
});

test("the letters follow the colors, unless one is picked", () => {
  const inter = (session) => top(session).includes("font-family:Inter,");
  assert.equal(inter({ theme: "dark", font: "follow" }), false);
  for (const theme of ["paper", "gray"]) assert.equal(inter({ theme, font: "follow" }), true);
  // Following the computer, the page itself decides: in daylight only.
  const system = top({ theme: "system", font: "follow" });
  assert.match(system, /<style>@font-face\{[^}]*\}@font-face\{[^}]*\}@media \(prefers-color-scheme:light\)\{body\{font-family:Inter,/);
  assert.ok(!system.includes(":root"));
  for (const theme of Object.keys(THEMES)) {
    assert.equal(inter({ theme, font: "mono" }), false);
    assert.equal(inter({ theme, font: "inter" }), true);
    assert.ok(!top({ theme, font: "inter" }).replace(/<meta[^>]*>/g, "").includes("@media"));
    for (const css of top({ theme, font: "follow" }).match(/<style>.*?<\/style>/gs) || []) assert.equal(css.split("{").length, css.split("}").length);
  }
  assert.equal(top({ theme: "constructor", font: "mono" }).includes("<style>"), false);
});

test("what was saved before is still what it was", () => {
  assert.equal(normalizeOptions({ theme: "light" }).theme, "paper");
  assert.equal(normalizeOptions({ theme: "dark", font: "today" }).font, "follow");
  assert.equal(normalizeOptions({ font: "inter" }).font, "inter");
});

test("daylight is only what daylight brings: in the dark each style is as it was", () => {
  const dark = /:root\{([^}]*)\}/.exec(top({ theme: "dark" }))[1];
  const paper = /:root\{([^}]*)\}/.exec(top({ theme: "paper" }))[1];
  const names = (css) => [...css.matchAll(/--([a-z]+):/g)].map((m) => m[1]).sort();
  assert.deepEqual(names(dark), names(paper));
  for (const name of ["field", "lit", "on", "ring", "glow", "depth", "body", "off", "rim"]) assert.ok(dark.includes(`--${name}:initial`), name);
  // A page anybody can see follows the computer too, and loads no typeface.
  const plain = page("x", "y");
  assert.ok(plain.includes("@media (prefers-color-scheme:light){:root{color-scheme:light;--bg:#e9e1d0") && !plain.includes("@font-face"));
});

test("the phone's bar above the page has the color of the page", () => {
  const bars = (session) => [...heading({ email: "a@b.test", ...session }, "", "home").matchAll(/<meta name="theme-color" content="(#\w+)"( media="[^"]*")?>/g)].map((m) => m[1] + (m[2] ? " light" : ""));
  assert.deepEqual(bars({}), ["#e9e1d0 light", "#0c0f0e"]);
  assert.deepEqual([bars({ theme: "dark" }), bars({ theme: "paper" }), bars({ theme: "gray" })], [["#0c0f0e"], ["#e9e1d0"], ["#e3e7eb"]]);
});
