// The full site of a made-up company: up to fourteen pages with a product that has
// versions, help articles, a status page and people. The small one of six pages is
// in company-kit.js, which also has the tables this one is given.
//
// Everything said twice says the same. The versions, days and incidents come from
// the story, and the maze reads the same story (world.js, portal.js). What is
// picked here is only how it looks and which wording a paragraph gets.
import { numbers, FRAME_MARK } from "./world.js";
import { esc } from "./shell.js";
import { COMMON, TRADES } from "./company-texts.js";

const DAY = 86400;
export const LAYOUTS = 9;
const MONTHS = "January February March April May June July August September October November December".split(" ");

// ---- the facts ----------------------------------------------------------------------

// What a company has behind it, seen from the day it was made: its releases, the
// oldest first, what went wrong, and the year it began.
export function pastOf(n, made) {
  const count = n.between(8, 12);
  const night = (at) => Math.floor(at / DAY) * DAY + 79200 + n.next(5400);
  let at = made - n.between(8, 30) * DAY;
  const days = Array.from({ length: count }, () => {
    const one = night(at);
    at -= n.between(32, 74) * DAY;
    return one;
  }).reverse();
  let [major, minor, patch] = [n.between(2, 5), n.between(0, 4), 0];
  const turn = n.between(2, count - 3);
  const releases = days.map((day, i) => {
    if (i === turn) [major, minor, patch] = [major + 1, 0, 0];
    else if (i && n.next(5) === 0) patch++;
    else if (i) [minor, patch] = [minor + 1, 0];
    return { version: `${major}.${minor}.${patch}`, at: day };
  });
  const between = n.some(days.slice(1).map((day, i) => [days[i], day]), n.between(2, 4)).sort((a, b) => a[0] - b[0]);
  const texts = n.some(COMMON.incidents, between.length);
  const incidents = between.map(([from, to], i) => ({ at: from + 2 * DAY + n.next(Math.max(DAY, to - from - 5 * DAY)), what: texts[i] }));
  return { founded: new Date(made * 1000).getUTCFullYear() - n.between(7, 16), releases, incidents, planned: days.at(-2) + n.between(9, 20) * DAY };
}

// ---- the owner's own words ------------------------------------------------------------

// The texts an owner may write differently: the name of the field, and how long.
export const TEXTS = [
  { id: "product", label: "Name of the product", max: 24 },
  { id: "headline", label: "Headline of the front page", max: 90 },
  { id: "intro", label: "Below the headline", max: 400 },
  { id: "who", label: "Who the customers are", max: 400 },
  { id: "set", label: "How it is set up", max: 400 },
  { id: "offer", label: "Top of the product page", max: 400 },
  { id: "about", label: "About the company", max: 500 },
  { id: "how", label: "How the company works", max: 400 },
  { id: "support", label: "Support", max: 400 },
  { id: "footer", label: "Last line of each page", max: 90 },
];
// The same picks every time, so a text that was not touched stays as it is.
export function wordsOf(story) {
  const n = numbers(story.look.words + 7);
  const trade = TRADES[story.kind];
  const own = story.texts || {};
  const stock = { product: `${story.app[0].toUpperCase()}${story.app.slice(1)}`, headline: n.one(trade.headline), intro: n.one(trade.intro), who: n.one(trade.who), set: n.one(trade.set), offer: n.one(trade.product), about: n.one(COMMON.aboutLead), how: n.one(COMMON.how), support: n.one(COMMON.supportLead), footer: n.one(COMMON.footer) };
  const product = own.product || stock.product;
  const fill = (text) => text.replaceAll("{c}", story.name).replaceAll("{a}", product).replaceAll("{n}", String(story.people.length)).replaceAll("{y}", String(story.founded));
  return { fill, ...Object.fromEntries(TEXTS.map(({ id }) => [id, own[id] || fill(stock[id])])) };
}

// ---- drawings -------------------------------------------------------------------------

// Three ways to draw: filled, outlined, and soft with round corners.
function drawing(style, [, paper, ink, accent, soft]) {
  const round = [4, 0, 16][style];
  const box = (x, y, w, h, tone = "paper", r = round) => {
    const fill = { paper, ink, accent, soft }[tone];
    const lines = style === 1 ? ` stroke="${ink}" stroke-width="2"` : "";
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(r, h / 2)}" fill="${style === 1 && tone !== "accent" ? paper : fill}"${lines}/>`;
  };
  const text = (x, y, words, size = 13, tone = ink, more = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${tone}"${more}>${esc(words)}</text>`;
  const light = style === 1 ? ink : paper;
  return {
    face: (letter) => `<svg class="face" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">${style === 2 ? box(1, 1, 42, 42, "soft", 21) : style === 1 ? `<circle cx="22" cy="22" r="20" fill="none" stroke="${accent}" stroke-width="2"/>` : box(0, 0, 44, 44, "ink", 4)}${text(22, 28, letter, 17, style === 0 ? paper : ink, ' text-anchor="middle" font-weight="700"')}</svg>`,
    screen(kind, title, rows) {
      const lines = rows.slice(0, 4);
      const svg = (w, h, label, inside) => `<svg class="screen" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}" font-family="ui-monospace, Consolas, monospace">${inside}</svg>`;
      if (kind === "handheld")
        return svg(420, 330, "Drawing of a handheld with a list", `${box(0, 0, 420, 330, "soft", 0)}${box(120, 18, 180, 294, "ink", 18)}${box(132, 42, 156, 226)}${box(132, 42, 156, 28, "accent", 0)}${text(141, 61, title, 12, paper, ' font-weight="700"')}${lines.map((r, i) => `${text(141, 92 + i * 46, r[0], 12, ink, ' font-weight="700"')}${text(141, 108 + i * 46, r[1], 11)}`).join("")}${box(180, 280, 60, 18, "accent", 9)}`);
      if (kind === "desk")
        return svg(420, 330, "Drawing of a screen with a list of machines", `${box(0, 0, 420, 330, "soft", 0)}${box(40, 26, 340, 226, "ink", 10)}${box(52, 38, 316, 202)}${text(66, 62, title, 13, accent, ' font-weight="700"')}${lines.map((r, i) => `${text(66, 94 + i * 38, r[0], 12)}${box(220, 83 + i * 38, 130, 14, "soft", 2)}${box(220, 83 + i * 38, 34 + ((r[1].length * 17 + i * 29) % 84), 14, "accent", 2)}`).join("")}${box(180, 252, 60, 34, "ink", 0)}${box(140, 284, 140, 12, "ink", 4)}`);
      return svg(420, 330, "Drawing of three devices on a rail", `${box(0, 0, 420, 330, "soft", 0)}${box(20, 150, 380, 26, "ink", 0)}${[0, 1, 2].map((i) => `${box(52 + i * 110, 70, 96, 190, i === 1 ? "accent" : "ink")}${box(64 + i * 110, 92, 72, 44)}${text(100 + i * 110, 121, ["21.4", "0408", "3.02"][i], 19, ink, ' text-anchor="middle"')}${text(100 + i * 110, 160, `CH ${i + 1}`, 12, light, ' text-anchor="middle"')}<circle cx="${84 + i * 110}" cy="204" r="9" fill="${light}"/><circle cx="${116 + i * 110}" cy="204" r="9" fill="${light}"/>`).join("")}`);
    },
  };
}

// ---- the pages ------------------------------------------------------------------------

export function makeSite(story, { palette, font, things }) {
  const trade = TRADES[story.kind];
  const n = numbers(story.look.words + 3);
  const w = wordsOf(story);
  const name = esc(story.name);
  const [, paper, ink, accent, soft] = palette;
  const [head, front, style] = [(story.look.layout - 1) % 3, Math.floor((story.look.layout - 1) / 3), n.next(3)];
  const draws = drawing(style, palette);
  const say = (text) => esc(w.fill(text));
  const one = (from) => say(n.one(from));
  const own = (id) => esc(w[id]);
  const versioned = say(trade.versioned);
  const releases = [...story.releases].reverse();
  const latest = releases[0];
  const dates = n.next(3);
  const day = (at) => {
    const d = new Date(at * 1000);
    const [y, m, dd] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
    return [`${dd} ${MONTHS[m]} ${y}`, `${MONTHS[m]} ${dd}, ${y}`, `${y}-${String(m + 1).padStart(2, "0")}-${String(dd).padStart(2, "0")}`][dates];
  };

  // Which of the pages that not every site has. At least two of the four.
  const some = new Set(n.some(["news", "careers", "docs", "status"], n.between(2, 4)));
  if (story.kind === "software") some.add("docs");
  const at = {
    things: n.one([["product", "Product"], ["what-it-does", "What it does"], [things, things[0].toUpperCase() + things.slice(1)]]),
    releases: [n.one(["releases", "release-notes", "changes"]), n.one(trade.releases)],
    docs: n.one([["documentation", "Documentation"], ["guides", "Guides"], ["handbook", "Handbook"]]),
    dev: n.one([["developers", "Developers"], ["for-developers", "For developers"], ["connect", "Connect"]]),
    status: n.one([["system-status", "System status"], ["status", "Status"], ["uptime", "Is it up?"]]),
    about: n.one([["company", "Company"], ["about", "About"], ["about-us", "About us"], ["who-we-are", "Who we are"]]),
    careers: n.one([["careers", "Careers"], ["working-here", "Working here"], ["openings", "Openings"]]),
    news: n.one([["news", "News"], ["notes", "Notes"], ["from-the-office", "From the office"]]),
    support: n.one([["support", "Support"], ["help", "Help"], ["questions", "Questions"]]),
    security: ["security", "Security"],
    legal: n.one([["legal", "Legal"], ["terms", "Terms"], ["small-print", "Small print"]]),
  };
  const off = (id) => (story.off || []).includes(id);
  const is = (id) => (id !== "dev" || !off("api")) && (!["news", "careers", "docs", "status"].includes(id) || some.has(id));
  const portal = !off("portal");
  const link = (id, words) => `<a href="/${at[id][0]}">${words || at[id][1]}</a>`;
  const nav = [...n.some(["things", "docs", "dev", "about"], 4), "support"].filter(is);
  const mono = "ui-monospace,Consolas,monospace";
  const bar = [`background:${ink};color:${paper};border-bottom:5px solid ${accent}`, `border-bottom:1px solid ${soft}`, `background:${soft}`][head];
  const css =
    `*{box-sizing:border-box}body{margin:0;background:${paper};color:${ink};font:${n.one([16, 17])}px/1.6 ${font}}a{color:${accent}}main,.in{max-width:${n.one([960, 1020, 1080])}px;margin:0 auto;padding:0 22px}main{padding-top:36px}h1{font-size:${n.one(["2.1rem", "2.4rem", "2.7rem"])};line-height:1.15;margin:.4em 0}h2{margin-top:2.2rem;font-size:1.3rem}h3{margin:0;font-size:1.05rem}` +
    `header{${bar}}header .in{display:flex;flex-wrap:wrap;gap:8px 24px;align-items:center;padding-top:16px;padding-bottom:16px${["", ";flex-direction:column;text-align:center", ";flex-direction:column;align-items:flex-start"][head]}}header b{font-size:${["1.15rem", "1.5rem", "1.3rem"][head]};margin-right:${head ? 0 : "auto"}}header a{color:inherit;text-decoration:none}nav{display:flex;flex-wrap:wrap;gap:6px 20px;align-items:center;${head === 1 ? "justify-content:center" : ""}}nav a:hover,nav a[aria-current]{text-decoration:underline;text-decoration-color:${accent};text-decoration-thickness:2px;text-underline-offset:6px}nav .door{border:1px solid;padding:3px 12px;border-radius:${[4, 0, 16][style]}px}` +
    `.lead{font-size:1.15rem;max-width:42em}.hero{display:grid;gap:36px;align-items:center;${front === 1 ? "text-align:center;justify-items:center" : "grid-template-columns:repeat(auto-fit,minmax(300px,1fr))"}}.screen{width:100%;max-width:${front === 1 ? 560 : 440}px;height:auto}` +
    `.cells{list-style:none;padding:0;margin:32px 0;display:grid;gap:${front === 0 ? 0 : 16}px;grid-template-columns:repeat(auto-fit,minmax(${[150, 260, 200][front]}px,1fr))}.cells li{padding:14px;${[`background:${soft};border:solid ${accent};border-width:0 0 3px 3px`, `border-top:2px solid ${accent}`, `border:1px solid ${soft};border-radius:${[4, 0, 14][style]}px`][front]}}.cells span,.sum span,.who span{display:block;font-size:.92rem;opacity:.8}` +
    `.sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:16px;border-top:1px solid ${soft};${front === 2 ? `border-bottom:1px solid ${soft};` : ""}padding:20px 0;margin:24px 0}.sum strong{display:block;font-size:1.7rem;line-height:1.2}.two{display:grid;gap:12px 44px;grid-template-columns:repeat(auto-fit,minmax(280px,1fr))}.row{display:grid;grid-template-columns:minmax(120px,200px) 1fr;gap:20px;border-top:1px solid ${soft};padding:18px 0}.row ul{margin:0;padding-left:1.1em}time{font-family:${mono};font-size:.86rem;opacity:.8;display:block}.note{border-left:4px solid ${accent};background:${soft};padding:8px 14px;display:inline-block}` +
    `.who{list-style:none;padding:0;display:grid;gap:18px;grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}.who li{display:flex;gap:12px;align-items:center}.past{list-style:none;padding:0 0 0 16px;border-left:4px solid ${accent}}code{font-family:${mono};background:${soft};padding:1px 5px;overflow-wrap:anywhere}` +
    `.card{border:1px solid ${soft};border-top:5px solid ${accent};padding:22px}.card h1{font-size:1.5rem;margin:0}label{display:block;margin:14px 0 4px}input{width:100%;font:inherit;padding:8px;border:1px solid ${ink};background:#fff;color:#111}button{margin-top:16px;font:inherit;font-weight:700;padding:9px 20px;border:0;background:${ink};color:${paper};cursor:pointer}.small{font-size:.86rem;opacity:.85}.bad{color:#a61b1b}.rooms a{margin-right:16px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:7px 14px 7px 0;border-bottom:1px solid ${soft};vertical-align:top}` +
    `footer{margin-top:64px;border-top:1px solid ${soft};padding:20px 0 30px;font-size:.9rem}footer .in{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}footer ul{list-style:none;padding:0;margin:4px 0}@media (max-width:520px){.row{grid-template-columns:1fr;gap:6px}}`;
  const year = new Date(latest.at * 1000).getUTCFullYear();
  const column = (title, links) => `<div><strong>${title}</strong><ul>${links.filter(Boolean).map((l) => `<li>${l}</li>`).join("")}</ul></div>`;
  const foot = [
    `<div><strong>${name}</strong><p>${own("footer")}</p><p>&copy; ${story.founded} to ${year}</p></div>`,
    column(n.one(["Product", "The work", "What we make"]), [link("things"), link("releases"), is("status") && link("status")]),
    column(n.one(["Help", "For customers", "Answers"]), [is("docs") && link("docs"), is("dev") && link("dev"), link("support"), portal && `<a href="/portal">Customer sign-in</a>`]),
    column(n.one(["Company", "The rest", "Us"]), [link("about"), is("news") && link("news"), is("careers") && link("careers"), link("legal"), link("security"), !off("signin") && `<a href="/login">Staff</a>`]),
  ];
  const draw = (title, current, body) =>
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n<title>${title === name ? name : `${title} - ${name}`}</title>\n<style>${css}</style>\n</head>\n<body>\n` +
    `<header><div class="in"><b><a href="/">${name}</a></b><nav>${nav.map((id) => `<a href="/${at[id][0]}"${id === current ? ' aria-current="page"' : ""}>${at[id][1]}</a>`).join("")}${portal ? `<a class="door" href="/portal"${current === "portal" ? ' aria-current="page"' : ""}>Customer sign-in</a>` : ""}</nav></div></header>\n<main>\n${body}\n</main>\n<footer><div class="in">${foot.join("\n")}</div></footer>\n</body>\n</html>\n`;
  const page = (id, lead, body) => draw(at[id][1], id, `<h1>${at[id][1]}</h1>\n<p class="lead">${lead}</p>\n${body}`);
  const list = (rows) => `<ul>\n${rows.map((r) => `<li>${r}</li>`).join("\n")}\n</ul>`;
  const p = (text) => `<p>${text}</p>`;

  // What each release brought. Every line is used once.
  const names = n.some(story.products, story.products.length).map((x) => x.name);
  let used = 0;
  const pair = (text) => {
    const [a, b] = [names[used % names.length], names[(used + 1) % names.length]];
    used += 2;
    return say(text).replaceAll("{p}", esc(a)).replaceAll("{q}", esc(b));
  };
  const [changes, fixes, maze] = [n.some(trade.changes || COMMON.changes, 99), n.some(trade.fixes || COMMON.fixes, 99), n.some(COMMON.maze, 99)];
  const notes = releases.map((r, i) => {
    const small = !r.version.endsWith(".0");
    const lines = small ? [] : changes.splice(0, changes.length > 8 ? 2 : 1).map(pair);
    if (maze.length && (i < 3 || n.next(2))) lines.push(say(maze.shift()));
    if (fixes.length && (small || n.next(3))) lines.push(`Fixed: ${pair(fixes.shift())}.`);
    if (!lines.length) lines.push("Small corrections.");
    return { ...r, lines };
  });

  const news = [
    ...notes.slice(0, 2).map((r) => ({ at: r.at, title: `${versioned} ${r.version}`, text: r.lines[0], more: link("releases", "What changed") })),
    { at: story.planned - 8 * DAY, title: `Planned work on ${day(story.planned)}`, text: one(COMMON.planned), more: is("status") ? link("status") : "" },
    ...n.some(COMMON.news, n.between(3, 5)).map(([title, text], i) => ({ at: latest.at - (24 + i * 47 + n.next(20)) * DAY, title: say(title), text: say(text), more: "" })),
  ].sort((a, b) => b.at - a.at);
  const planned = news.find((x) => x.title.startsWith("Planned"));
  const noted = (x) => `<div><time>${day(x.at)}</time><h3>${x.title}</h3>${p(`${x.text} ${x.more}`)}</div>`;

  const rows = trade.screen.kind === "desk" ? story.servers.map((s) => [s.name, s.use]) : story.products.slice(0, 4).map((x, i) => [`${"ABCD"[i]}-0${1 + n.next(9)}-${1 + n.next(5)}  ${1 + n.next(12)} x`, x.name.toLowerCase()]);
  const screen = draws.screen(trade.screen.kind, trade.screen.title, rows);
  const steps = `<ul class="cells">\n${n.some(trade.steps, 6).slice(0, n.between(4, 6)).sort((a, b) => trade.steps.indexOf(a) - trade.steps.indexOf(b)).map(([t, x]) => `<li><strong>${t}</strong><span>${x}</span></li>`).join("\n")}\n</ul>`;
  const sum = `<div class="sum">${[[story.founded, n.one(["the year we began", "first customer", "since then"])], [story.products.length, n.one(trade.count)], [story.people.length, n.one(["of us, in one office", "people work here", "people, no call center"])], [releases.length, n.one([`releases since ${MONTHS[new Date(releases.at(-1).at * 1000).getUTCMonth()]} ${new Date(releases.at(-1).at * 1000).getUTCFullYear()}`])]].map(([a, b]) => `<div><strong>${a}</strong><span>${b}</span></div>`).join("")}</div>`;
  const hero = `<div class="hero">\n<div>${front === 2 ? "" : `<p class="note"><strong>${versioned} ${latest.version}</strong> went out on ${day(latest.at)}. ${link("releases", "What changed")}</p>`}\n<h1>${own("headline")}</h1>\n<p class="lead">${own("intro")}</p>${front === 2 ? `\n<p>${versioned} ${latest.version}, ${day(latest.at)}. ${link("releases", "What changed")}</p>` : ""}</div>\n${screen}\n</div>`;
  const about = `<div class="two">${p(own("who"))}${p(`${own("set")} ${link("things", n.one(["See what it does", "More about it", "The details"]))}.`)}</div>`;
  const three = `<h2>${n.one(COMMON.lately)}</h2>\n<div class="two">${news.slice(0, 3).map(noted).join("\n")}</div>`;
  const order = [[steps, sum, about, three], [sum, steps, three, about], [about, steps, sum, three]][front];

  const role = (x) => `<li>${draws.face(x.name[0])}<div><strong>${esc(x.name)}</strong><span>${esc(x.role)}</span></div></li>`;
  const first = story.founded;
  const span = new Date(releases[0].at * 1000).getUTCFullYear() - first;
  const history = trade.history.map((t, i) => `<li><strong>${first + Math.round((span * i) / trade.history.length)}</strong> ${say(t)}</li>`);
  const articles = n.some([...n.some(trade.articles, 8), ...n.some(COMMON.articles, 9)], n.between(12, 16));
  const slug = (t) => t.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  const offers = `<ul class="cells">\n${story.products.map((x) => `<li><strong>${esc(x.name)}</strong><span>${x.line[0].toUpperCase()}${x.line.slice(1)}.</span></li>`).join("\n")}\n</ul>`;
  const calls = [["GET", "/api/v1/customers", "a page of customers"], ["GET", "/api/v1/orders", "the orders, the newest first"], ["GET", "/api/v1/invoices", "the invoices, the newest first"], ["POST", "/api/v1/export", "starts an export"]];
  const apiChanges = n.some(COMMON.apiChanges, 4);

  const pages = {
    "/": draw(name, "", `${hero}\n${order.join("\n")}`),
    [`/${at.things[0]}`]: page("things", own("offer"), `${steps}\n<h2>${n.one(["All of it", "The whole list", "What there is"])}</h2>\n${offers}\n<h2>${n.one(["How it gets to you", "Setting it up", "Before it runs"])}</h2>\n${p(own("set"))}`),
    [`/${at.releases[0]}`]: page("releases", one(COMMON.releasesLead), notes.map((r) => `<div class="row"><div><h3>${versioned} ${r.version}</h3><time>${day(r.at)}</time></div>${list(r.lines)}</div>`).join("\n")),
    ...(is("docs") && { [`/${at.docs[0]}`]: page("docs", one(COMMON.docsLead), `${list(articles.map(([t]) => `<a href="#${slug(t)}">${t}</a>`))}\n${articles.map(([t, x]) => `<h2 id="${slug(t)}">${t}</h2>\n<ol>\n${x.map((s) => `<li>${s}</li>`).join("\n")}\n</ol>`).join("\n")}`) }),
    [`/${at.dev[0]}`]: page("dev", one(COMMON.devLead), `${p(one(COMMON.devHow))}\n<table>\n${calls.map(([m, a, x]) => `<tr><td><code>${m} ${a}</code></td><td>${x}</td></tr>`).join("\n")}\n</table>\n${p(`All calls are described at <a href="/swagger/">/swagger/</a>, and for programs in <a href="/openapi.json">openapi.json</a>.`)}\n<h2>${n.one(["Limits", "Please", "Good to know"])}</h2>\n${p(one(COMMON.devLimits))}\n<h2>${n.one(["Changes to the API", "What changed in the API", "API, version by version"])}</h2>\n${apiChanges.map((t, i) => `<div class="row"><div><h3>${notes[i * 2].version}</h3><time>${day(notes[i * 2].at)}</time></div>${p(t)}</div>`).join("\n")}`),
    ...(is("status") && { [`/${at.status[0]}`]: page("status", one(COMMON.statusLead), `<table>\n${["Website", ...(off("api") ? [] : ["API"]), ...(portal ? ["Customer portal"] : []), ...(off("signin") ? [] : ["Staff pages"]), "Mail", "Nightly jobs"].map((x) => `<tr><td>${x}</td><td>working</td></tr>`).join("\n")}\n</table>\n${p(one(COMMON.statusHow))}\n<h2>${n.one(["Planned work", "Announced"])}</h2>\n<div class="row"><time>${day(story.planned)}</time>${p(`${planned.text} Done.`)}</div>\n<h2>${n.one(["What happened", "Earlier trouble", "Past incidents"])}</h2>\n${[...story.incidents].reverse().map((o) => `<div class="row"><time>${day(o.at)}</time>${p(esc(o.what))}</div>`).join("\n")}`) }),
    [`/${at.about[0]}`]: page("about", own("about"), `<h2>${n.one(["How we got here", "So far", "Year by year"])}</h2>\n<ul class="past">\n${history.join("\n")}\n</ul>\n<h2>${n.one(["Who we are", "The people", "Everybody"])}</h2>\n<ul class="who">\n${story.people.map(role).join("\n")}\n</ul>\n<h2>${n.one(["How we work", "The way we do it", "What to expect"])}</h2>\n${p(own("how"))}${is("careers") ? `\n${p(link("careers", n.one(["Openings, and how we write them", "Working here"])))}` : ""}`),
    ...(is("careers") && { [`/${at.careers[0]}`]: page("careers", one(COMMON.careersLead), `${p(one(COMMON.careersHow))}\n${n.some(COMMON.openings, 2).map(([t, x], i) => `<h2>${t}</h2>\n<time>${n.one(["Filled in", "Closed in"])} ${year - 1 - i}</time>\n${list(x)}`).join("\n")}`) }),
    ...(is("news") && { [`/${at.news[0]}`]: draw(at.news[1], "news", `<h1>${at.news[1]}</h1>\n${news.map((x) => `<div class="row"><time>${day(x.at)}</time><div><h3>${x.title}</h3>${p(`${x.text} ${x.more}`)}</div></div>`).join("\n")}`) }),
    [`/${at.support[0]}`]: page("support", own("support"), `${p(one(COMMON.supportHow))}\n<h2>${n.one(["Have this ready", "What we will ask for", "Before you write"])}</h2>\n${list([`${n.one(["The order number. It looks like", "Your order number, for example"])} <strong>${story.numbers.order}</strong>.`, `${n.one(["For a question about an invoice, its number, such as", "The invoice number, if it is about one:"])} <strong>${story.numbers.invoice}</strong>.`, `${n.one(["The version you use. The latest is", "Which version it is. The newest is"])} <strong>${latest.version}</strong>.`, n.one(["What changed since it last worked.", "When it started, as well as you remember.", "What the screen says, word for word."])])}${portal ? `\n${p(`<a href="/portal">${n.one(["To the customer portal", "See the state of a ticket", "Open the portal"])}</a>`)}` : ""}`),
    [`/${at.security[0]}`]: page("security", one(COMMON.securityLead), p(`<a href="/.well-known/security.txt">security.txt</a> ${n.one(["says who runs this site and how to reach them.", "has the address, and says what this site is.", "is short. It says what this site is and where to write."])}`)),
    [`/${at.legal[0]}`]: page("legal", `&copy; ${first} to ${year} ${name}`, COMMON.legal.map(([t, x]) => `<h2>${t}</h2>\n${p(one(x))}`).join("\n")),
  };
  // Made all the same, so that the rest stays as it is.
  if (!is("dev")) delete pages[`/${at.dev[0]}`];
  const missing = draw(n.one(["Not found", "No such page", "Page not found"]), "", `<h1>${n.one(["There is no page here", "That page does not exist", "Nothing at this address"])}</h1>\n${p(`${n.one(["It may have moved.", "The address may have changed.", "Perhaps the link was old."])} <a href="/">${n.one(["Back to the start", "Home", "Go to the first page"])}</a>`)}`);
  const robots = `User-agent: *\n${["/intranet/", "/login", ...n.some(["/admin/", "/.git/", "/wp-admin/", "/phpmyadmin/"], 2)].map((path) => `Disallow: ${path}\n`).join("")}`;
  const words = Object.fromEntries(TEXTS.map(({ id }) => [id, w[id]]));
  const titles = ["front", "product", "release notes", ...(is("docs") ? ["documentation"] : []), ...(is("dev") ? ["developers"] : []), ...(is("status") ? ["status"] : []), "company", ...(is("careers") ? ["careers"] : []), ...(is("news") ? ["news"] : []), "support", ...(portal ? ["customer sign-in"] : []), "security", "legal", "not found"];
  return { pages, missing, robots, words, titles, frame: draw("Customer portal", "portal", FRAME_MARK), days: news.map((x) => x.at) };
}

// ---- the check ------------------------------------------------------------------------

// Where a link may lead besides the pages, and the feature it needs (features.js).
const MAZE = { "/swagger/": "api", "/openapi.json": "api", "/login": "signin", "/portal": "portal", "/.well-known/security.txt": "" };
const dayIn = /\b(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})\b|\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})\b|\b(\d{4})-(\d\d)-(\d\d)\b/g;
// Two pages that contradict each other, a day the story knows nothing of, or a link
// to nowhere. Empty is good.
export function siteFaults(story, { pages, missing, frame, days }) {
  const out = [];
  const known = new Set([...story.releases, ...story.incidents, { at: story.planned }, ...days.map((at) => ({ at }))].map(({ at }) => new Date(at * 1000).toISOString().slice(0, 10)));
  const versions = new Map(story.releases.map((r) => [r.version, new Date(r.at * 1000).toISOString().slice(0, 10)]));
  for (const [path, html] of [...Object.entries(pages), ["not found", missing], ["the frame", frame]]) {
    const words = html.replace(/<style>[\s\S]*?<\/style>/g, " ").replace(/<svg[\s\S]*?<\/svg>/g, " ");
    for (const m of words.matchAll(dayIn)) {
      const [y, month, d] = m[1] ? [m[3], MONTHS.indexOf(m[2]) + 1, m[1]] : m[4] ? [m[6], MONTHS.indexOf(m[4]) + 1, m[5]] : [m[7], m[8], m[9]];
      if (!known.has(`${y}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`)) out.push(`${path}: a day that is not in the story, ${m[0]}`);
    }
    for (const [v] of words.matchAll(/\b\d{1,2}\.\d{1,2}\.\d{1,2}\b/g)) if (!versions.has(v)) out.push(`${path}: a version that was never released, ${v}`);
    for (const [, to] of html.matchAll(/href="([^"]*)"/g)) {
      const fine = to.startsWith("#") ? html.includes(`id="${to.slice(1)}"`) : Object.hasOwn(pages, to) || (Object.hasOwn(MAZE, to) && !(story.off || []).includes(MAZE[to]));
      if (!fine) out.push(`${path}: a link to nowhere, ${to}`);
    }
  }
  return out;
}
