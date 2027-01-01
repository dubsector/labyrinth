// The page around every Labyrinth dashboard view: the mark, the frame, the
// navigation, the styles shared by the pages, and the headers every response
// carries.
import { DASHBOARD_VERSION } from "./version.js";
import { dashboardPages } from "./store.js";
import { HOW } from "./update.js";
import { asA, mayOpen } from "./people.js";

// Most values need no escaping, and this runs for every cell on a page, so
// look before replacing.
const UNSAFE = /[&<>"']/;
// 12345.6 as "12,345.6". Written out, because the first use of the built-in formatter
// alone costs a request more computing than Cloudflare's free plan allows.
export function grouped(n) {
  const [whole, rest] = String(Math.round(Number(n) * 1000) / 1000).split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (rest ? `.${rest}` : "");
}

// Characters nobody sees that turn the text around or hide in it, so that a name a bot sent
// can't look like another one.
const UNSEEN = /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
// For the value of a field that is sent back: as it is, or a rule made from it would never fit.
export const escField = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export function esc(value) {
  const s = String(value === undefined || value === null ? "" : value).replace(UNSEEN, "");
  if (!UNSAFE.test(s)) return s;
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// The Labyrinth mark: a pixel minotaur on a 16x16 grid, as filled column ranges
// per row (row 0 at the top). Rendered to 32-unit cells on a 512 viewBox.
export const MINOTAUR = [
  [[0, 0], [15, 15]], [[0, 1], [14, 15]], [[0, 1], [14, 15]], [[0, 2], [13, 15]],
  [[1, 14]], [[2, 13]], [[0, 1], [3, 12], [14, 15]], [[1, 3], [6, 9], [12, 14]],
  [[3, 4], [7, 8], [11, 12]], [[3, 12]], [[4, 11]], [[4, 11]],
  [[4, 4], [7, 8], [11, 11]], [[4, 11]], [[5, 5], [10, 10]], [[6, 9]],
];
const rects = (rows, cell, top = 0) =>
  rows.map((ranges, r) => ranges.map(([a, b]) => `<rect x="${a * cell}" y="${(r + top) * cell}" width="${(b - a + 1) * cell}" height="${cell}"/>`).join("")).join("");
const MINOTAUR_RECTS = rects(MINOTAUR, 32);
const LOGO = `<svg class="logo" viewBox="0 0 512 512" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${MINOTAUR_RECTS}</svg>`;
const FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#001000"/>` +
      `<g transform="translate(64 64) scale(.75)" fill="#33f533" shape-rendering="crispEdges">${MINOTAUR_RECTS}</g></svg>`
  );

// The mark of Daedalus mode: the feather he writes his stories with, on a 24x24 grid.
const FEATHER = [
  [[12, 19]], [[9, 15], [18, 19]], [[8, 13], [16, 18]], [[9, 11], [14, 17]], [[6, 7], [9, 10], [12, 13], [15, 16]],
  [[5, 9], [11, 13], [15, 15]], [[4, 8], [10, 14]], [[4, 7], [9, 13]], [[4, 6], [8, 12]], [[3, 6], [8, 11]],
  [[3, 5], [7, 11]], [[3, 5], [7, 10]], [[4, 8]], [[4, 7]], [[4, 5]], [[4, 4]], [[4, 4]], [[3, 4]], [[3, 4]], [[3, 4]],
  [[3, 3]], [[3, 3]],
];
const QUILL = `<svg class="logo" viewBox="0 0 24 24" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects(FEATHER, 1, 1)}</svg>`;
// The mark of the fake API: braces, on the minotaur's grid.
const BRACES = [
  [[4, 6], [9, 11]], [[3, 4], [11, 12]], [[3, 4], [11, 12]], [[3, 4], [11, 12]], [[3, 4], [11, 12]],
  [[1, 3], [7, 8], [12, 14]], [[1, 3], [7, 8], [12, 14]],
  [[3, 4], [11, 12]], [[3, 4], [11, 12]], [[3, 4], [11, 12]], [[3, 4], [11, 12]], [[4, 6], [9, 11]],
];
const API_MARK = `<svg class="logo" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects(BRACES, 1, 2)}</svg>`;
// An eye, for a site of which the owner is shown everything.
const EYE = [[[5, 11]], [[3, 5], [11, 13]], [[2, 3], [6, 10], [13, 14]], [[1, 2], [5, 11], [14, 15]], [[1, 2], [5, 11], [14, 15]], [[2, 3], [6, 10], [13, 14]], [[3, 5], [11, 13]], [[5, 11]]];
export const EYE_MARK = `<svg class="logo" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects(EYE, 1, 4)}</svg>`;
// A page, for a site whose own pages are looked at.
const SHEET = [[[3, 10]], [[3, 3], [10, 11]], [[3, 3], [10, 12]], [[3, 3], [5, 8], [12, 12]], [[3, 3], [12, 12]], [[3, 3], [5, 10], [12, 12]], [[3, 3], [12, 12]], [[3, 3], [5, 10], [12, 12]], [[3, 3], [12, 12]], [[3, 3], [5, 10], [12, 12]], [[3, 3], [12, 12]], [[3, 12]]];
export const PAGE_MARK = `<svg class="logo" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects(SHEET, 1, 2)}</svg>`;
// A mark that says whether something is on: lit, or gray.
export const mark = (svg, on, says) => `<span class="mino${on ? " lit" : ""}" role="img" title="${says}" aria-label="${says}">${svg}</span>`;
export const quill = (on) => mark(QUILL, on, `Daedalus mode is ${on ? "on" : "off"}`);
export const MARK_CSS = ".mino{display:inline-flex}.mino .logo{width:2.1rem;height:2.1rem;fill:var(--edge)}.mino.lit .logo{fill:var(--green);filter:drop-shadow(0 0 5px var(--glow,var(--green)))}";

export { LOGO, QUILL, API_MARK };

// The look, in one place. The owner's site is a green phosphor terminal and
// this is its back office: near-black, the mark's green for identity and for
// the headline numbers, near-white text on lighter panels. Every pair of
// text and background here measures at least 7:1 (the dimmest, --dim on
// --raised, is 9:1). --mark is the one colour data is drawn in: a single
// green, because every chart here shows how much of one thing. It was checked
// against --panel for lightness, chroma and contrast (7.5:1), and --track is
// a darker step of the same green for the unfilled part of a meter. The two
// light ones are for daylight: warm paper and cool gray. On them every text measures
// at least 4.5:1 and bars 3:1 (test/themes.test.mjs measures it).
const DARK =
  `:root{color-scheme:dark;--bg:#0c0f0e;--panel:#171c1a;--raised:#222926;--line:#38423d;--edge:#7a8a82;--text:#f2f5f3;--dim:#c3ccc7;--hint:#8a968f;` +
  `--green:#33f533;--link:#7fe88a;--mark:#2cc447;--track:#1f5c2b;--warn:#e3b341;--bad:#f0888a;--hover:#ffffff0d;--go:#2cc447;` +
  // What only daylight has. Unset, each style falls back to how it is in the dark.
  `--field:initial;--lit:initial;--on:initial;--ring:initial;--glow:initial;--depth:initial;--body:initial;--off:initial;--rim:initial}`;
// What is on is filled, bold and ringed, where the dark one lets it glow. Panels
// stand on a soft shadow, and a box to type in is lighter than its panel.
const DAYLIGHT =
  `--hover:#0000000d;--on:700;--ring:inset 0 0 0 1px var(--green);--glow:transparent;--depth:0 1px 2px #0000001a,0 6px 16px #0000000f;--body:460;--off:var(--text);--rim:inset 0 0 0 1px var(--edge)}`;
const PAPER =
  `:root{color-scheme:light;--bg:#e9e1d0;--panel:#f7f2e6;--raised:#ebe3d2;--line:#cfc4ac;--edge:#6b6252;--text:#1f1b14;--dim:#4a4336;--hint:#655d4e;` +
  `--green:#0f5c2e;--link:#0f5c2e;--mark:#1c7a3d;--track:#cbdcc6;--warn:#8a4b00;--bad:#9c1c14;--go:#0f5c2e;--lit:#cfe6cb;--field:#fffdf7;${DAYLIGHT}`;
const GRAY =
  `:root{color-scheme:light;--bg:#e3e7eb;--panel:#fbfcfd;--raised:#edf0f3;--line:#c3cad2;--edge:#5b6672;--text:#111820;--dim:#3b4652;--hint:#55606c;` +
  `--green:#0a6b34;--link:#0a6b34;--mark:#12813f;--track:#cde5d5;--warn:#8a5200;--bad:#a51d1d;--go:#0a6b34;--lit:#d2eedb;--field:#ffffff;${DAYLIGHT}`;
// A page follows the computer, dark or paper, unless the owner picked one on the Settings page.
const FIXED = { dark: `<style>${DARK}</style>`, paper: `<style>${PAPER}</style>`, gray: `<style>${GRAY}</style>` };
// And the phone's own bar above the page is in the page's color.
const bar = (css, when = "") => `<meta name="theme-color" content="${/--bg:(#[0-9a-f]{6})/.exec(css)[1]}"${when}>`;
const BARS = { "": bar(PAPER, ` media="(prefers-color-scheme:light)"`) + bar(DARK), dark: bar(DARK), paper: bar(PAPER), gray: bar(GRAY) };
const BASE_CSS =
  `${DARK}@media (prefers-color-scheme:light){${PAPER}}` +
  `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}` +
  `body{margin:0;padding:1.25rem clamp(.75rem,3vw,2.5rem) 3rem;background:var(--bg);color:var(--text);` +
  `font:16px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;overflow-wrap:break-word}` +
  `.wrap{max-width:2600px;margin:0 auto}a{color:var(--link);text-underline-offset:.2em}a:hover{color:var(--green)}` +
  `::placeholder{color:var(--hint);opacity:1}:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:2px}` +
  `.logo{color:var(--green);width:1.5em;height:1.5em;flex:none}p{margin:0 0 .75rem}` +
  // The bar across the top: the mark, the pages, and who is signed in.
  `.top{display:flex;flex-wrap:wrap;align-items:center;gap:0 1.5rem;margin:0 0 1.75rem;border-bottom:1px solid var(--line)}` +
  `.brand{display:flex;align-items:center;gap:.6rem;min-height:44px;margin:0;font-size:1.15rem;font-weight:700;letter-spacing:.04em;color:var(--green)}` +
  `.tabs{display:flex;gap:.25rem;align-self:flex-end;overflow-x:auto;max-width:100%}` +
  `.tabs a{display:flex;align-items:center;min-height:44px;padding:0 .9rem;color:var(--dim);text-decoration:none;border-bottom:2px solid transparent;white-space:nowrap}` +
  // On a phone the bar starts at the page that is open, and not always at Activity.
  `.tabs a:hover{color:var(--text)}.tabs a[aria-current]{color:var(--green);border-bottom-color:var(--green);scroll-initial-target:nearest}` +
  `.count{color:var(--bg);background:var(--warn);border-radius:999px;padding:0 .5em;margin-left:.5em;font-weight:700;font-size:.9em}` +
  `.who{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:0 1rem;margin:0 0 0 auto;color:var(--dim);font-size:15px;min-width:0}` +
  `.who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}.who a{display:inline-flex;align-items:center;min-height:40px}.who .gear{justify-content:center;min-width:40px;margin:0 -.5rem;color:var(--dim)}.who .gear:hover,.who .gear[aria-current]{color:var(--green)}` +
  `.newer{border:1px solid var(--warn);border-left-width:3px;border-radius:4px;background:var(--panel);padding:.6rem .9rem;margin:0 0 1.25rem}` +
  `.danger{border-color:var(--bad)}.danger b{color:var(--bad)}` +
  `.card{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:1.1rem 1.25rem;min-width:0;box-shadow:var(--depth,none)}` +
  `.card h2{font-size:14px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--text);margin:0 0 .9rem}` +
  `.grid{display:grid;gap:1.25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))}.full{grid-column:1/-1}` +
  `.sub{color:var(--dim);margin:0 0 1rem}.empty{color:var(--dim);font-style:italic;margin:0}.note{color:var(--dim);margin:.9rem 0 0;font-size:15px}` +
  // Everything that is pressed is at least 40 pixels tall, for a thumb.
  `button,input,select,textarea{font:inherit;color:inherit}` +
  `.btn,form button{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 .9rem;background:var(--raised);color:var(--text);` +
  `border:1px solid var(--edge);border-radius:4px;cursor:pointer;text-decoration:none;white-space:nowrap}` +
  `.btn:hover,form button:hover{border-color:var(--green);color:var(--green)}.btn[disabled]{opacity:.6;cursor:progress}form button[disabled]{opacity:.6;pointer-events:none}` +
  `textarea{display:block;width:100%;padding:.5rem .6rem;resize:vertical}input:not([type=radio],[type=hidden]),select{min-height:40px;padding:0 .6rem}` +
  `input:not([type=radio],[type=hidden]),select,textarea{background:var(--field,var(--bg));border:1px solid var(--edge);border-radius:4px;max-width:100%}` +
  // A table scrolls sideways inside its own frame, never the page with it.
  `.tools{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;margin:0 0 .75rem}.tools input{flex:1 1 12rem;max-width:20rem;min-width:0}` +
  `.tools .shown{color:var(--dim);font-size:15px;margin-right:auto}.tools .cut{color:var(--dim);font-size:15px;flex-basis:100%}` +
  `.scroll{position:relative;overflow:auto;max-height:600px;border:1px solid var(--line);border-radius:4px}` +
  `table{border-collapse:collapse;font-size:15px;width:100%}th,td{text-align:left;padding:.5rem .9rem;border-bottom:1px solid var(--line);white-space:nowrap;vertical-align:top}` +
  `tbody tr:last-child td{border-bottom:0}tbody tr:hover{background:var(--raised)}th{font-weight:600;color:var(--dim);background:var(--raised)}` +
  `.sortable th{position:sticky;top:0;padding:0;z-index:1}.num{text-align:right;font-variant-numeric:tabular-nums}` +
  `td.wide{white-space:normal;overflow-wrap:anywhere;min-width:14rem}` +
  // Long text on one line, so that every row is as high as the next. The rest
  // of it is in the cell's title.
  `td.line{max-width:30rem;overflow:hidden;text-overflow:ellipsis}:where(.card) ul{margin:.25rem 0 .75rem;padding-left:1.2rem}:where(.card) ul li{margin:.25rem 0}` +
  `th button{display:flex;align-items:center;width:100%;min-height:40px;padding:0 .9rem;color:var(--dim);background:none;border:0;cursor:pointer;white-space:nowrap}` +
  `th.num button{justify-content:flex-end}th button:hover,th[aria-sort] button{color:var(--text)}` +
  `th[aria-sort=ascending] button::after{content:"\\2191";margin-left:.4em;color:var(--green)}th[aria-sort=descending] button::after{content:"\\2193";margin-left:.4em;color:var(--green)}` +
  // The edge between two columns, and the list of columns (tables.js).
  `th{position:relative}.edge{position:absolute;top:0;right:0;bottom:0;width:11px;cursor:col-resize;touch-action:none}.edge::after{content:"";position:absolute;top:25%;bottom:25%;right:0;width:1px;background:var(--edge)}.edge:hover::after,.edge:focus::after,.edge:active::after{top:0;bottom:0;width:3px;background:var(--green)}.edge:focus-visible{outline-offset:-2px}` +
  `th button{overflow:hidden}.columns{position:relative}.columns summary{list-style:none}.columns[open] summary{margin:0}.columns summary::-webkit-details-marker{display:none}` +
  `.columns>div{position:absolute;z-index:3;right:0;top:calc(100% + .4rem);min-width:14rem;max-height:60vh;overflow:auto;padding:.6rem .9rem .9rem;background:var(--panel);border:1px solid var(--edge);border-radius:6px}` +
  `.columns label{display:flex;align-items:center;gap:.6rem;min-height:34px;white-space:nowrap;cursor:pointer}.columns div input{flex:none;width:1.1rem;min-height:0;height:1.1rem;margin:0;accent-color:var(--green)}.columns .btn{width:100%}.columns div .btn{margin-top:.5rem}` +
  // The plain pages: one quiet panel in the middle of the screen.
  `.plain{max-width:34rem;margin:12vh auto 0;text-align:center;padding:2.25rem 1.5rem}.plain .logo{width:4rem;height:4rem}` +
  `.plain h1{font-size:1.3rem;letter-spacing:.04em;color:var(--green);margin:.75rem 0 1rem}.plain p{margin:0}.plain a{display:inline-block;padding:.65rem .15rem}.plain a.btn{display:inline-flex;padding:0 .9rem}.plain .act{margin:1.25rem 0 .5rem}` +
  // A big screen shows more of a list: as many rows as fit under the bar and the
  // filter, and more of what is cut to one line.
  `@media (max-width:1500px){.who .pre{display:none}}@media (min-width:1100px){.scroll{max-height:max(600px,100vh - 11rem)}}@media (min-width:1700px){td.line{max-width:27vw}}` +
  `@media (max-width:640px){.edge{display:none}.tools{position:relative}.tools .shown:first-child{flex-basis:100%}.tools .columns{position:static}.columns>div{right:auto;left:0;top:auto;margin-top:.4rem}.tools .columns>div{max-width:100%}.columns label{min-height:40px}body{padding-top:.5rem}.top{margin-bottom:1.25rem}.tabs{order:3;flex-basis:100%}.who{flex:1 1 100%;flex-wrap:nowrap;justify-content:flex-start;font-size:14px;margin:0}.who .me{flex:1 1 auto;min-width:0}.who .pre{display:none}.who span{flex:none}.card{padding:1rem}th,td{padding:.5rem .7rem}th button{padding:0 .7rem}}` +
  `@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`;

// The typeface of daylight, and of an owner who picked it on the Settings page: Inter
// for text, and IBM Plex Mono for what really is code. Only the type changes. With
// `light` it is only for a page that follows the computer, while that one is light.
const inter = (pages, light) =>
  `<style>@font-face{font-family:Inter;src:url(${pages.inter}) format("woff2");font-weight:100 900;font-display:swap}` +
  `@font-face{font-family:"Plex Mono";src:url(${pages.mono}) format("woff2");font-display:swap}${light ? "@media (prefers-color-scheme:light){" : ""}` +
  `body{font-family:Inter,system-ui,sans-serif;font-weight:var(--body,400);line-height:1.5;font-variant-numeric:tabular-nums;font-feature-settings:"tnum","cv11","ss01"}` +
  `code,pre,.m,a[href*="bot?ip"]{font-family:"Plex Mono",ui-monospace,monospace;font-size:.93em}` +
  `.brand{font-size:1.2rem;letter-spacing:.02em}.tabs a,.seg a{font-size:15px;font-weight:500}.card h2{font-size:12.5px;letter-spacing:.08em}` +
  `.big{font-weight:700;letter-spacing:-.01em}.note,.sub,.peak{font-size:14.5px}.who{font-size:14px}` +
  `th,th button{font-size:13.5px;font-weight:600;color:var(--text)}.btn,form button{font-size:13.5px;font-weight:600}` +
  `.row{min-height:30px;font-size:15.5px}.row .n{font-weight:500}.ticks,.xaxis{font-size:13px}` +
  `.seg a[aria-current]{font-weight:var(--on,500)}.pick button[aria-pressed=true],.btn.chip.lit,form button.chip.lit{font-weight:var(--on,600)}${light ? "}" : ""}</style>`;
// Monospace in the dark and Inter in daylight, unless the owner picked one of them.
function typeface({ theme, font }, pages) {
  if (font === "mono" || (font !== "inter" && theme === "dark")) return "";
  return inter(pages, font !== "inter" && !Object.hasOwn(FIXED, theme || ""));
}

// The last line of every page behind the login. Only those pages bring styles
// of their own: the plain ones anybody can see do not have it, and neither does
// anything the trap sends.
// Under every page of the dashboard and under a shared one, never on what
// anybody can reach. A shared page must not tell GitHub its own address.
const FOOT_CSS = `.foot{margin:2.5rem 0 .5rem;text-align:center;color:var(--green)}.foot a{color:var(--green)}.foot span{letter-spacing:.08em}.foot a{margin-left:1.25rem}@media (max-width:640px){.foot a{margin-left:0}}`;
const FOOT = `<footer class="foot"><span>Those who dare enter the Labyrinth.</span> <a href="https://github.com/dubsector/labyrinth" target="_blank" rel="noopener noreferrer">GitHub</a></footer>`;

// options: { css, script, nonce, about, app } - about is what a chat app shows of a
// link to the page; app is the dashboard's base, for a page of the phone app (app.js), which
// asks for its description with the cookie, as that is behind the login; script only runs with a nonce, which the
// response's Content-Security-Policy must carry too (see secure()).
export function page(title, bodyHtml, options = {}) {
  return (
    `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="robots" content="noindex, nofollow"><link rel="icon" href="${FAVICON}"><title>${esc(title)}</title>` +
    (typeof options.app === "string" ? `<link rel="manifest" href="${dashboardPages(options.app).app}" crossorigin="use-credentials">` : "") +
    (options.about ? `<meta name="description" content="${esc(options.about)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(options.about)}">` : "") +
    `<style>${BASE_CSS}${options.css ? options.css + FOOT_CSS : ""}</style></head><body><div class="wrap">` +
    bodyHtml +
    (options.css ? FOOT : "") +
    `</div>` +
    (options.script && options.nonce ? `<script nonce="${options.nonce}">${options.script}</script>` : "") +
    `</body></html>\n`
  );
}

export function htmlResponse(html, status = 200, extraHeaders) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex",
    "referrer-policy": "same-origin",
    "x-content-type-options": "nosniff",
  });
  if (extraHeaders) for (const [k, v] of extraHeaders) headers.append(k, v);
  // A page that does not say what it may run may run nothing.
  if (!headers.has("content-security-policy")) headers.set(...secure());
  return new Response(html, { status, headers });
}

// The pages are full of text scanners chose. It is all escaped; this header is
// the second lock: only our own script may run, forms may only post back here,
// and nothing may frame the page. A page whose script fetches the raw data
// (see export.js) may also connect, to this site and nowhere else.
export const secure = (nonce, connects, to = "") => [
  "content-security-policy",
  `default-src 'none'; img-src data:; font-src 'self'; style-src 'unsafe-inline'; ${nonce ? `script-src 'nonce-${nonce}'; ` : ""}${nonce && connects ? "connect-src 'self'; " : ""}base-uri 'none'; form-action 'self'${to ? ` ${to}` : ""}; frame-ancestors 'none'`,
];

// A value for a script's nonce, new for every page.
export function freshNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

// The dashboard's navigation, in order. A new page is one line here: its name
// in dashboardPages() (store.js), and what its tab says.
const NAV = [
  ["home", "Activity"],
  ["live", "Live"],
  ["learn", "Learning"],
  ["gangs", "Campaigns"],
  ["payloads", "Payloads"],
  ["known", "Known bots"],
  ["history", "History"],
  ["sites", "Sites"],
];

// Pages that share a tab: a switch on top of each says which one is open.
const VIEWS = [
  [["learn", "Learning"], ["way", "Maze"], ["trials", "Experiments"]],
  [["gangs", "Campaigns"], ["wanted", "Most wanted"], ["reports", "Reports"]],
];
export const SEG_CSS =
  `.seg{display:flex;flex-wrap:wrap;gap:2px;padding:2px;background:var(--panel);border:1px solid var(--line);border-radius:6px;max-width:100%}` +
  `.seg a{display:flex;align-items:center;min-height:40px;padding:0 .9rem;border-radius:4px;color:var(--dim);text-decoration:none;white-space:nowrap}` +
  `.seg .n{margin-left:.6em;color:var(--dim);font-size:.9em}.seg a:hover{color:var(--text)}.watch{align-self:center}.seg a[aria-current]{background:var(--lit,var(--raised));color:var(--green);font-weight:var(--on,inherit);box-shadow:var(--ring,none)}`;
export const VIEWS_CSS = ".views{width:max-content;margin:0 0 1.25rem}";
// Without those that are not for this role.
export function views(base, current, role = "owner") {
  const pages = dashboardPages(base);
  const pair = VIEWS.find((names) => names.some(([name]) => name === current)) || [];
  return `<nav class="seg views" aria-label="View">${pair.filter(([name]) => mayOpen(role || "owner", name)).map(([name, label]) => `<a href="${pages[name]}"${name === current ? ` aria-current="page"` : ""}>${label}</a>`).join("")}</nav>`;
}

// The way to the Settings page.
const GEAR = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>`;

// The bar every signed-in page starts with. session.setup is how many steps of
// the setup are left: its tab is there until none are, and it is the only one
// (session.bare) while there are no numbers for the others to show. current is the page's name in
// dashboardPages(); counts gives a tab a number to show, as in { learn: 3 }.
export function heading(session, base, current, counts = {}) {
  const pages = dashboardPages(base);
  const tabs = [...(session.bare ? [] : NAV.filter(([name]) => mayOpen(session.role || "owner", name))), ...(session.setup ? [["setup", "Setup"]] : [])];
  const numbers = { ...counts, setup: session.setup };
  return (
    (Object.hasOwn(FIXED, session.theme || "") ? BARS[session.theme] + FIXED[session.theme] : BARS[""]) +
    typeface(session, pages) +
    `<header class="top"><h1 class="brand">${LOGO}Labyrinth</h1><nav class="tabs" aria-label="Pages">` +
    tabs.map(([name, label]) => {
      const count = Number(numbers[name]) > 0 ? `<span class="count">${Number(numbers[name])}</span>` : "";
      return `<a href="${pages[name]}"${name === current ? ` aria-current="page"` : ""}>${label}${count}</a>`;
    }).join("") +
    `</nav><p class="who"><span class="me"${session.name ? ` title="${esc(session.email)}"` : ""}><span class="pre">Signed in as </span>${esc(session.name || session.email)}</span>${session.bare ? "" : `<a href="${pages.settings}" class="gear" aria-label="Settings" title="Settings"${current === "settings" ? ` aria-current="page"` : ""}>${GEAR}</a>`}<a href="${pages.logout}">Sign out</a></p></header>` +
    (session.as
      ? `<form method="post" action="${pages.settings}" class="newer"><b>You are viewing this as ${asA(session.as.role)}.</b> Pages and buttons work as they do for them. What you press still counts. <input type="hidden" name="token" value="${esc(session.as.token)}"><input type="hidden" name="do" value="as"><button type="submit" name="role" value="owner" class="quiet">Back to Owner</button></form>`
      : "") +
    (session.refused && current !== "setup" ? `<p class="newer"><b>The key stopped working.</b> Cloudflare refuses it, so there are no new numbers. Bots are still being trapped and recorded. <a href="${pages.setup}">Open the setup check</a></p>` : "") +
    (session.danger && session.danger.length ? `<p class="newer danger"><b>${session.danger.map(esc).join(", ")} ${session.danger.length === 1 ? "is" : "are"} on a list of dangerous sites.</b> Visitors may be warned away. <a href="${pages.sites}">See the Sites page</a></p>` : "") +
    (session.low
      ? `<p class="newer">${session.low >= 1 ? "<b>Today's free Cloudflare requests are used up.</b> Labyrinth catches nothing more until midnight UTC." : `<b>Over ${Math.floor(session.low * 100)}% of today's free Cloudflare requests are gone.</b> When they run out, Labyrinth stops until midnight UTC.`} <a href="${pages.sites}">See the Sites page</a></p>`
      : "") +
    (session.wrong && !session.refused
      ? `<p class="newer"><b>${session.wrong === 1 ? "Something stopped working." : `${session.wrong} things stopped working.`}</b> Bots are still being trapped and recorded. <a href="${pages.settings}?show=health">See what ${session.wrong === 1 ? "it is" : "they are"}</a></p>`
      : "") +
    // Only signing in adds an address to those that are left out (mine.js).
    (session.elsewhere
      ? `<form method="post" action="${pages.settings}" class="newer"><b>You are on a new address.</b> Your own visits to your sites are counted from here. Sign in again to leave them out. <input type="hidden" name="token" value="${esc(session.elsewhere)}"><input type="hidden" name="do" value="here"><button type="submit" class="quiet">Sign in again</button></form>`
      : "") +
    (session.newer ? `<p class="newer"><b>Version ${esc(session.newer)} is out.</b> This dashboard runs ${DASHBOARD_VERSION}. <a href="${HOW}" rel="noopener noreferrer" target="_blank">How to update</a></p>` : "")
  );
}

// A page that is only a message: locked, signed out, or something went wrong.
// extra is markup of our own making (a link back), never text from outside.
export const plain = (message, extra = "") =>
  page("Labyrinth", `<main class="card plain">${LOGO}<h1>Labyrinth</h1><p>${esc(message)}${extra}</p></main>`);

// Times are written in UTC, and shown in the reader's own time.
export const TIME_JS = String.raw`
for (const time of document.querySelectorAll("time[data-t]")) {
  time.title = time.textContent + " UTC";
  time.textContent = new Date(Number(time.dataset.t) * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
`;

// A pressed button says that it is working, and cannot be pressed twice.
export const BUSY_JS = String.raw`
for (const button of document.querySelectorAll("button[data-busy]")) {
  const label = button.textContent;
  button.form.addEventListener("submit", () => { button.textContent = button.dataset.busy; button.disabled = true; });
  // Back to this page with the browser's own button: as it was.
  addEventListener("pageshow", () => { button.textContent = label; button.disabled = false; });
}
`;

// A word that lights up when what it names is on (sites.js, wizard.js).
export const SWITCH_CSS = ".switch{width:2.1rem;text-align:center;color:var(--edge)}.switch.lit{border-radius:4px;color:var(--green);background:var(--lit,none);font-weight:var(--on,inherit);box-shadow:var(--ring,none);text-shadow:0 0 .4rem var(--glow,var(--green))}";
