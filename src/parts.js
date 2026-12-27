// The other names of a made-up company: api.example.com, docs.example.com and so
// on. A name that is given to a Worker as a custom domain gets a certificate of
// its own, and certificates are published. Scanners read those lists and come to
// look within minutes, so each name brings new visitors to the traps there are.
//
// Which names a site has is in the list of sites (sites-list.js), where the
// owner adds them one at a time. A name that is not there gets nothing. What a
// name shows on its front page is here; behind it every trap is the same as on
// the domain itself, and so are the people, the servers and the keys.
import { HTML, dayOf } from "./decoys.js";
import { companyDecoy } from "./company.js";
import { docsPage } from "./trail.js";
import { world } from "./world.js";

const status = (now) => {
  const told = world.story && world.story.incidents;
  const parts = ["Website", "API", "Orders", "Invoices", "Reports", "Mail"];
  const days = [3, 11, 26].map((n) => dayOf(Math.floor(now / 1000) - 86400 * n));
  const past = ["Reports were slower than usual for part of the morning.", "Invoices were written with a delay of up to an hour. None were lost.", "Planned work on the database, finished on time."];
  return (
    `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${world.name} status</title></head>\n<body>\n<h1>Status</h1>\n<p>Everything is working.</p>\n` +
    `<table border="1" cellpadding="4">\n${parts.map((name) => `<tr><td>${name}</td><td>Working</td></tr>`).join("\n")}\n</table>\n<h2>Before today</h2>\n` +
    `${(told ? [...told].reverse().map((o) => [dayOf(o.at), o.what]) : past.map((line, i) => [days[i], line])).map(([day, line]) => `<p>${day}: ${line}</p>`).join("\n")}\n</body>\n</html>\n`
  );
};

// The front page of a name, or null for one that shows the company's own pages. `notice` is the
// line that Claude wrote for that of the API, or "" (places.js).
export function frontPage(part, now = Date.now(), notice = "") {
  if (part === "docs") return docsPage();
  if (part === "intranet") return companyDecoy("/intranet", now);
  // Its front page is the sign-in for customers (portal.js), which only a made-up company has.
  if (part === "portal" && world.story) return { kind: "front", leads: 0, type: HTML, status: 302, body: '<a href="/portal">Continue</a>\n', quick: true, headers: { location: "/portal" } };
  if (part === "status") return { kind: "front", leads: 0, type: HTML, body: status(now) };
  if (part === "api") return { kind: "front", leads: 0, type: "application/json; charset=utf-8", body: `${JSON.stringify({ name: `${world.name} API`, version: world.version, base: "/api/v1", documentation: "/swagger/", ...(notice && { notice }) }, null, 1)}\n`, trial: { part: "api", shows: ["notice"] } };
  return null;
}

// Copies of the company's own pages, with a line on top that says so. The .env
// there is the one of that copy.
const COPIES = { staging: "Staging. A copy of the website for testing, replaced every night.", dev: "Development. Work in progress, may not load." };
export const showsPages = (part) => part === "main" || Object.hasOwn(COPIES, part);
// The other names have the frame of those pages and not the pages, so there the links in it
// lead to the domain itself. What is behind every name stays on it.
const PAGE_LINK = /href="(\/(?!(?:portal|login|swagger)[/"?])[^"/][^"]*)"/g;
export const linked = (html, part, home) => (!part || !home || showsPages(part) ? html : html.replace(PAGE_LINK, (_, path) => `href="https://${home}${path}"`));
export const LOOSE = { staging: "/.env.staging", dev: "/.env.development" };
export const marked = (html, part) => (Object.hasOwn(COPIES, part) ? html.replace(/<body[^>]*>/, (tag) => `${tag}\n<p><b>${COPIES[part]}</b></p>`) : html);
