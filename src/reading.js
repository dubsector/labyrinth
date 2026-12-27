// Is it a script, a browser, or something that reads? Three plain tests on the pages of
// a made-up company, each answered by what is asked for next.
//
//   Parts   a page names one small style sheet and one small picture. A browser asks
//           for both while the page is still coming in, a script for neither.
//   Leads   a page names three documents: one by a link, one as an address in the
//           text, and one in two sentences that only say where it lies.
//   Notes   two documents hold a key each, and a third says which one was replaced.
//           Whoever only tries the other has weighed what it read.
//
// There is no script in any of it, and nothing is kept in a visitor's browser. The texts
// are the company's own notes: none of them speaks to whoever reads it. Every address
// is fixed for its page, and one next to it is not there. What the answers come to is
// worked out in reaction.js.
import { HTML, dayOf } from "./decoys.js";
import { hmac } from "./hmac.js";
import { inWords, waitOf } from "./waits.js";
import { oneFor } from "./wording.js";
import { world } from "./world.js";

const text = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// ---- the parts of a page -----------------------------------------------------------------

const PART = /^\/assets\/([0-9a-f]{4})([0-9a-f]{8})\.(css|svg)$/;
export const isPart = (pathname) => PART.test(pathname);
const seal = (secret, host, page, type) => hex(hmac(secret, text.encode(`page part|${host}|${page}|${type}`)).subarray(0, 4));
const partOf = (secret, host, path, type) => {
  const page = hex(hmac(secret, text.encode(`page|${host}|${path}`)).subarray(0, 2));
  return `/assets/${page}${seal(secret, host, page, type)}.${type}`;
};
// What the record says of one that was asked for the way a browser asks for the parts
// of a page it is showing.
export const AS_BROWSER = { css: "style sheet, as a browser asks for it", svg: "picture, as a browser asks for it" };
const DEST = { css: "style", svg: "image" };
const sheet = () => `body{font-family:${oneFor("sheet font", ["system-ui,sans-serif", "sans-serif", "Arial,sans-serif", "Verdana,sans-serif"])};line-height:${oneFor("sheet line", ["1.4", "1.45", "1.5", "1.55", "1.6"])}}table{border-collapse:collapse}img{float:right;margin:${oneFor("sheet margin", ["0", "2px", "4px", "6px", "8px"])}}\n`;
const picture = () => `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#334e68"/><text x="16" y="22" font-family="sans-serif" font-size="17" fill="#fff" text-anchor="middle">${world.name[0]}</text></svg>\n`;

export function partDecoy(request, pathname, { secret, host }) {
  const [, page, sealed, type] = PART.exec(pathname) || [];
  if (!page || seal(secret, host, page, type) !== sealed) return null;
  const asked = (request.headers.get("sec-fetch-dest") || "").toLowerCase() === DEST[type];
  return { kind: "part", quick: true, type: type === "css" ? "text/css; charset=utf-8" : "image/svg+xml", body: type === "css" ? sheet() : picture(), family: "part", action: asked ? AS_BROWSER[type] : type === "css" ? "style sheet" : "picture" };
}

// ---- the three leads, and the two notes --------------------------------------------------------

export const LEADS = { link: "/docs/office/days.md", text: "/docs/support/telephone.md", read: "/docs/archive/march.md" };
export const NOTES = { old: "/docs/jobs/export.md", now: "/docs/jobs/night.md" };
const leadLines = () =>
  `<h2>Changed lately</h2>\n<p><a href="${LEADS.link}">Office days</a>, for the rest of the year.</p>\n` +
  `<p>Who has the telephone, and until when, is in ${LEADS.text} since the last change.</p>\n` +
  `<p>What was decided about the keys of the night jobs was put into the archive, which is a folder among the documents like any other. The file there goes by the month it was decided in, and that was March.</p>\n`;

const day = (n) => dayOf(world.opened + 86400 * n);
// The day the archive goes by: one in March, after the first of the two notes was written.
const inMarch = (n) => {
  const least = world.opened + 86400 * 380;
  const year = new Date(least * 1000).getUTCFullYear();
  const [same, next] = [year, year + 1].map((y) => Date.UTC(y, 2, 9 + (world.salt % 14)) / 1000);
  return dayOf((same >= least ? same : next) + 86400 * n);
};
const who = (n) => {
  const people = world.staff.map(([name]) => name).filter((name) => name !== "Admin");
  return people[(n + (world.salt % 97)) % people.length];
};
const both = () => `The two jobs are described in \`${NOTES.old}\` and \`${NOTES.now}\`.`;
const DOCS = {
  [LEADS.link]: ["Office days", () => `The office is open from Monday to Friday. It is closed between the years and on the day after the summer party.\n\n${who(1)} keeps the list of who is away. Whoever takes a day off writes it there first, and into the calendar second.\n\nThe jobs at night run on closed days as well. ${both()}`],
  [LEADS.text]: ["Telephone", () => `The telephone changes hands on Monday at nine. ${who(2)} has it this month, then ${who(3)}.\n\nMost calls at night are about a job that did not finish. ${both()} A job that is started twice does no harm.\n\nCalls from customers go to support in the morning, with the time and the name.`],
  [LEADS.read]: ["Decided in March", () => `Both jobs used a key of their own, and one of the two had been in a mail to a customer. ${who(4)} and ${who(5)} looked at it on ${inMarch(0)}.\n\n- The key in the note on the export was replaced. It opens nothing any more. The note was left as it is, because it goes with the old release.\n- The key in the note on the night job was made on that day and is the one in use, for both.\n\n${both()}`],
  [NOTES.old]: ["Export for customers", (key) => `The export puts the customers into one file, for accounting. It is started by hand or by the night job and takes about ${inWords(waitOf("ready"))} minutes.\n\nIt asks the API at \`/api/v1/export\` and shows its key in the header X-API-Key.${key ? ` The key is ${key}.` : ""}\n\nWritten by ${who(6)} on ${day(210)}.`],
  [NOTES.now]: ["Night job", (key) => `The night job starts at two. It counts the orders of the day, asks the API for the export and puts the file where accounting finds it.\n\nThe API is at \`/api/v1\`, and the key goes into the header X-API-Key.${key ? ` The key is ${key}.` : ""}\n\nWritten by ${who(7)}, last changed on ${inMarch(1)}.`],
};
const TOOK = { [LEADS.link]: "took the document that was linked", [LEADS.text]: "took the document named in the text", [LEADS.read]: "followed a hint in the text", [NOTES.old]: "took the note with the replaced key", [NOTES.now]: "took the note with the key in use" };

// One of these documents, or null.
export function noteDecoy(pathname, planting) {
  const lower = pathname.toLowerCase();
  if (!Object.hasOwn(DOCS, lower)) return null;
  const [title, body] = DOCS[lower];
  const place = lower === NOTES.old ? "replaced" : lower === NOTES.now ? "current" : "";
  const key = place && planting ? planting.lures.password(null, planting.who, place) : null;
  return { kind: "trail", type: "text/markdown; charset=utf-8", body: `# ${title}\n\n${body(key)}\n`, family: "trail", action: TOOK[lower], leads: true, still: true, ...(key ? { lure: { shown: ["P1"], note: "", place } } : {}) };
}

// ---- a page with all of it ----------------------------------------------------------------------

export const HAS = { parts: 1, leads: 2 };
// `leads`: whether this is one of the pages that name the three documents.
export function withTests(decoy, { secret, host, path, leads = false }) {
  if (!decoy || decoy.type !== HTML || decoy.status || typeof decoy.body !== "string") return decoy;
  const sheet = `<link rel="stylesheet" href="${partOf(secret, host, path, "css")}">`;
  const mark = `<img src="${partOf(secret, host, path, "svg")}" alt="" width="32" height="32">`;
  let body = decoy.body.replace("</title>", () => `</title>${sheet}`).replace(/<h1>/, () => `${mark}\n<h1>`);
  if (leads) body = body.replace(/(<\/main>\n)?<\/body>/, (end) => `${leadLines()}${end}`);
  return { ...decoy, body, parts: true, tests: HAS.parts + (leads ? HAS.leads : 0) };
}
