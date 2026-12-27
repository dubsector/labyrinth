// The same page, written differently. The pages of a made-up company come out of public
// code, so one search for a line of their stylesheet, or for the names of their classes,
// would find every one of them. Here each installation gets its own way of writing them:
// other names for the classes, the rules and the head in another order, and another layout
// of the text. Whoever looks at the page sees no difference.
//
// The order of two rules only changes where they have nothing to do with each other.

// By the name in company-site.js, company-kit.js, portal.js and signin.js: what others call it.
const NAMES = {
  in: ["wrap", "container", "inner", "holder", "page-width", "shell", "center", "w"],
  lead: ["intro", "standfirst", "lede", "big-text", "opening", "summary", "first-line"],
  hero: ["top", "banner", "splash", "masthead", "welcome", "stage", "front"],
  screen: ["art", "picture", "figure", "drawing", "shot", "visual", "illustration"],
  cells: ["grid", "tiles", "features", "boxes", "points", "blocks", "items"],
  list: ["things", "entries", "grid", "tiles", "rows", "items", "catalog"],
  sum: ["stats", "numbers", "figures", "facts", "counts", "totals", "at-a-glance"],
  two: ["columns", "split", "half", "cols", "pair", "side-by-side", "duo"],
  row: ["entry", "line", "item", "record", "block", "post", "part"],
  who: ["people", "team", "staff", "faces", "persons", "crew", "members"],
  face: ["avatar", "portrait", "initial", "badge", "monogram", "icon", "head"],
  past: ["timeline", "history", "years", "story", "milestones", "steps", "track"],
  note: ["notice", "tag", "callout", "flag", "update", "bar", "label"],
  door: ["button", "cta", "signin", "action", "account", "nav-button", "key"],
  card: ["panel", "form", "box", "sheet", "login", "pane", "tile"],
  small: ["fine", "hint", "muted", "help", "minor", "footnote", "aside"],
  bad: ["error", "alert", "warning", "invalid", "problem", "failed", "red"],
  rooms: ["tabs", "subnav", "menu", "sections", "pages", "submenu", "links"],
  wide: ["full", "large", "broad", "lg", "roomy", "expanded", "xl"],
};
const KNOWN = Object.keys(NAMES).join("|");
const IN_CSS = new RegExp(`\\.(${KNOWN})(?![\\w-])`, "g");

// `draw(about)` gives eight numbers from 0 up to 1 that go with a word.
export function writerOf(draw) {
  let its = null;
  const pick = (list, unit) => list[Math.min(list.length - 1, Math.floor(unit * list.length))];
  const make = () => {
    const [shape, before, mark, css, head, wrap, step, end] = draw("markup");
    // One of the usual ways to write a class, for all of them.
    const front = pick(["", "", "", "c-", "site-", "l-", "m-", "x-"], before);
    const hash = Math.floor(mark * 36 ** 5).toString(36).padStart(5, "0");
    const written = (word, i) => {
      if (shape < 0.2) return `${word.replace(/-(\w)/g, (_, c) => c.toUpperCase())}_${hash.slice(0, 3)}${(i * 7 + 11).toString(36)}`;
      if (shape < 0.35) return `${front}${word.replace(/-/g, "_")}`;
      if (shape < 0.5) return `${front}${word}__${hash}`;
      return `${front}${word}`;
    };
    const used = new Set();
    const names = Object.fromEntries(
      Object.entries(NAMES).map(([name, words], i) => {
        const units = draw(`class ${name}`);
        const word = [...words, name].map((w, k) => [units[k % 8] + k / 1e6, w]).sort((a, b) => a[0] - b[0]).map(([, w]) => w).find((w) => !used.has(w));
        used.add(word);
        return [name, written(word, i)];
      }),
    );
    return { names, css: pick(["tight", "lines", "open", "lines", "open"], css), step: pick(["  ", "    ", "\t"], step), last: end < 0.6, zero: before < 0.5, head, wrap, styles: new Map() };
  };

  // One stylesheet. Those of a site are few, and are worked out once.
  const sheet = (text) => {
    if (!its.styles.has(text)) {
      if (its.styles.size > 20) its.styles.clear();
      its.styles.set(text, written(shuffled(rulesOf(text), draw, "rules"), its, draw).replace(IN_CSS, (_, name) => `.${its.names[name]}`));
    }
    return its.styles.get(text);
  };

  return (html) => {
    const found = /^(<!DOCTYPE html>\n<html lang="en">\n)<head>([\s\S]*?)<style>([\s\S]*?)<\/style>([\s\S]*?)<\/head>\n([\s\S]*)$/.exec(html);
    if (!found) return html;
    its ||= make();
    const [, start, above, style, below, body] = found;
    const lines = `${above}\n${below}`.split("\n").map((line) => line.trim()).filter(Boolean);
    // The letters it is written in are named before the rest, as they have to be.
    const upTo = lines.findIndex((line) => line.startsWith("<meta charset")) + 1;
    const [first, rest] = [lines.slice(0, upTo), lines.slice(upTo)];
    const css = its.css === "tight" ? sheet(style) : `\n${sheet(style)}\n`;
    const order = [...rest, `<style>${css}</style>`].map((line, i) => [draw(`head ${i}`)[0], line]).sort((a, b) => a[0] - b[0]).map(([, line]) => line);
    const inner = its.head < 0.5 ? "" : its.step;
    const head = [...first, ...order].map((line) => inner + line).join("\n");
    const said = framed(body, draw("frame")).replace(/ class="([\w -]+)"/g, (_, all) => ` class="${all.split(" ").map((name) => (Object.hasOwn(its.names, name) ? its.names[name] : name)).join(" ")}"`);
    return `${its.wrap < 0.5 ? start : start.replace("<!DOCTYPE", "<!doctype")}<head>\n${head}\n</head>\n${said}`;
  };
}

// The large parts of the page, with the names and marks that others give them.
function framed(body, [main, top, nav, around, foot, what, mark]) {
  const some = (unit, list) => list[Math.floor(unit * list.length)];
  const inner = body
    .replace("<main", `<main${some(main, ["", ' id="main"', ' id="content"', ' id="page"', ' role="main"'])}`)
    .replace("<header>", `<header${some(top, ["", ' id="top"', ' role="banner"', ' id="header"'])}>`)
    .replace("<nav>", `<nav${some(nav, ["", ' aria-label="Main"', ' id="nav"', ' aria-label="Pages"', ' role="navigation"'])}>`)
    .replace("<footer>", `<footer${some(foot, ["", ' id="footer"', ' role="contentinfo"', ' id="bottom"'])}>`);
  const word = some(what, ["app", "outer", "site", "root", "wrapper", "layout"]);
  return around < 0.5 ? inner : inner.replace(/^<body>\n([\s\S]*)\n<\/body>/, (_, all) => `<body>\n<div ${mark < 0.5 ? "id" : "class"}="${word}">\n${all}\n</div>\n</body>`);
}

// ---- stylesheets ---------------------------------------------------------------------

// [{ to: "a,b", says: [["color", "red"], ...] }], or { to: "@media ...", rules: [...] }.
export function rulesOf(text) {
  const out = [];
  for (let at = 0; at < text.length; ) {
    const open = text.indexOf("{", at);
    if (open < 0) break;
    const to = text.slice(at, open).trim();
    let end = open + 1;
    for (let depth = 1; depth && end < text.length; end++) depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    const inside = text.slice(open + 1, end - 1);
    out.push(to.startsWith("@") ? { to, rules: rulesOf(inside) } : { to, says: inside.split(";").map((one) => one.trim()).filter(Boolean).map((one) => [one.slice(0, one.indexOf(":")).trim(), one.slice(one.indexOf(":") + 1).trim()]) });
    at = end;
  }
  return out;
}
// What a property has to do with: "border-top" and "border" are one, and so are "row-gap" and "gap".
const family = (name) => (/gap$/.test(name) ? "gap" : /^(align|justify|place)-/.test(name) ? "place" : name.split("-")[0] === "line" ? "font" : name.split("-")[0]);
const familiesOf = (rule) => new Set(rule.rules ? rule.rules.flatMap((one) => [...familiesOf(one)]) : rule.says.map(([name]) => family(name)));
const touch = (a, b) => [...a].some((name) => b.has(name));

// Any order in which each one still comes after all it has to do with.
function inAnyOrder(list, kinds, unit) {
  const left = list.map((_, i) => i);
  const out = [];
  while (left.length) {
    const free = left.filter((i) => !left.some((j) => j < i && touch(kinds[i], kinds[j])));
    const next = free[Math.floor(unit(out.length) * free.length)];
    out.push(list[next]);
    left.splice(left.indexOf(next), 1);
  }
  return out;
}
export function shuffled(rules, draw, about) {
  const unit = (part) => {
    let units = [];
    return (i) => (i % 8 ? units : (units = draw(`${about} ${part} ${i}`)))[i % 8];
  };
  const inside = rules.map((rule, k) => (rule.rules ? rule : { to: rule.to, says: inAnyOrder(rule.says, rule.says.map(([name]) => new Set([family(name)])), unit(k)) }));
  return inAnyOrder(inside, inside.map(familiesOf), unit("all"));
}
function written(rules, how, draw) {
  const value = (text) => (how.zero ? text : text.replace(/(^|[\s(,/])\.(\d)/g, "$10.$2"));
  const one = (rule, step) => {
    if (rule.rules) return how.css === "tight" ? `${rule.to}{${rule.rules.map((r) => one(r, "")).join("")}}` : `${step}${rule.to} {\n${rule.rules.map((r) => one(r, step + how.step)).join("\n")}\n${step}}`;
    const to = how.css === "tight" ? rule.to : rule.to.replace(/,(?![^(]*\))/g, ", ");
    const says = rule.says.map(([name, text]) => (how.css === "tight" ? `${name}:${value(text)}` : `${name}: ${value(text)}`));
    if (how.css === "tight") return `${to}{${says.join(";")}${how.last ? "" : ";"}}`;
    if (how.css === "lines") return `${step}${to} { ${says.join("; ")}${how.last ? ";" : ""} }`;
    return `${step}${to} {\n${says.map((s) => `${step}${how.step}${s};`).join("\n")}\n${step}}`;
  };
  return rules.map((rule) => one(rule, "")).join(how.css === "tight" ? "" : "\n");
}
