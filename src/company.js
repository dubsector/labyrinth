// The made-up company: an intranet that somebody left open. Only on a site with
// Minotaur mode on (sites-list.js), and only where the site has no page itself.
//
// The point is that it does not end. There are thousands of support tickets,
// each a page of its own that mentions others, and whoever reads them to find
// something finds that every matter was settled in another one. The people, the
// servers and the repository are the same on every page, and the same ones the
// other decoys speak of.
//
// Nothing is stored: a page is worked out from its number. The rules at the
// top of decoys.js hold here too. The company has no name but "Example", unless
// its owner gave it one (worldOf() in world.js says where that may show). The
// addresses are on example.com, or on its own domain where it has one, no page has a form or a command, and none asks
// anything of whoever reads it. It never names another site: there is
// nothing here that could know of one.
import { HTML, dayOf, clockOf } from "./decoys.js";
import { mailOf, world } from "./world.js";

// The exact pages there are. Anything else under the folder is not ours.
const PAGE = /(?:^|\/)intranet(?:\/|\/index\.html|\/people\.html|\/servers\.html|\/tickets\/(?:index\.html|page-(\d{1,3})\.html|(\d{1,5})\.html)?)?$/;
export const COMPANY_FOLDER = "intranet";
export const isCompany = (lower) => PAGE.test(lower);

const HOUR = 3600;
// More tickets are opened as time goes by, as they would be.
const PER_PAGE = 20;
export const newestTicket = (now) => Math.max(1, Math.min(99999, Math.floor((now / 1000 - world.opened) / world.every)));

// Who works there, the servers and what tickets are about: world.js.
function mix(a, b) {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ world.salt;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
const pick = (list, n, salt) => list[mix(n, salt) % list.length];
const at = (seconds) => `${dayOf(seconds)} ${clockOf(seconds).slice(0, 5)}`;
const openedAt = (n) => world.opened + n * world.every + (mix(n, 1) % (2 * HOUR));

// Two facts about a ticket and who keeps a server, as the pages say it (ask.js).
export const ticketFacts = (n) => ({ opened: pick(world.staff, n, 7)[0], server: pick(world.servers, n, 4)[0] });
export const keeperOf = (i) => pick(world.staff, i, 5)[0];

// The newest ticket about a server, from one on.
function about(n, name) {
  for (let one = n; one >= 1 && one > n - 400; one--) if (ticketFacts(one).server === name) return one;
  return n;
}
// Another ticket this one speaks of: mostly an older one, now and then a newer.
function other(n, salt, newest) {
  const far = 1 + (mix(n, salt) % 600);
  const to = mix(n, salt + 50) % 4 === 0 ? n + far : n - far;
  return to >= 1 && to <= newest ? to : 1 + (mix(n, salt + 90) % newest);
}
const link = (n) => `<a href="${n}.html">ticket ${n}</a>`;
const fill = (text, n, salt, newest) =>
  text
    .replace("{s}", () => pick(world.servers, n, salt + 1)[0])
    .replace("{p}", () => pick(world.staff, n, salt + 2)[0])
    .replace("{t}", () => link(other(n, salt + 3, newest)));
export const subject = (n) => fill(pick(world.subjects, n, 2), n, 3, 1);

const table = (heads, rows) => `<table border="1" cellpadding="4">\n<tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>\n${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n")}\n</table>`;
// `up` is the way back to the intranet's own folder: every link is relative, so
// that it works wherever the folder was found.
const page = (title, up, body) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${title} - ${world.name} intranet</title></head>\n<body>\n<p><a href="${up}index.html">Start</a> | <a href="${up}people.html">People</a> | <a href="${up}servers.html">Servers</a> | <a href="${up}tickets/index.html">Tickets</a></p>\n<h1>${title}</h1>\n${body}\n</body>\n</html>\n`;

function ticketList(first, newest, folder) {
  const rows = [];
  for (let n = first; n > first - PER_PAGE && n >= 1; n--) rows.push([`<a href="${folder}${n}.html">${n}</a>`, subject(n), ticketFacts(n).opened, dayOf(openedAt(n))]);
  return table(["No.", "Subject", "Opened by", "Date"], rows);
}

function ticket(n, newest, seconds) {
  let when = openedAt(n);
  const lines = [];
  const count = 3 + (mix(n, 8) % 4);
  for (let i = 0; i < count; i++) {
    when += HOUR + (mix(n, 20 + i) % (30 * HOUR));
    // One that has not been written yet: a new ticket grows.
    if (when > seconds) break;
    lines.push(`<p><b>${pick(world.staff, n, 30 + i)[0]}</b>, ${at(when)}<br>${fill(world.say(pick(world.remarks, n, 200 + i)), n, 300 + 10 * i, Math.min(newest, newestTicket((when - 2 * HOUR) * 1000)))}</p>`);
  }
  const done = lines.length === count;
  const facts = table(["Opened by", "Opened", "Given to", "Server", "State"], [[ticketFacts(n).opened, at(openedAt(n)), pick(world.staff, n, 9)[0], ticketFacts(n).server, done ? `Closed, continued in ${link(other(n, 60, newest))}` : "Open"]]);
  const see = [70, 71, 72].map((salt) => link(other(n, salt, newest)));
  return page(`Ticket ${n}: ${subject(n)}`, "../", `${facts}\n${lines.join("\n")}\n<p>See also: ${see.join(", ")}</p>`);
}

// The page at a path, or null for a ticket that has not been opened yet.
export function companyDecoy(lower, now = Date.now()) {
  const found = PAGE.exec(lower);
  if (!found) return null;
  const newest = newestTicket(now);
  // Every page here leads on to more, and takes longer the further in it is.
  const made = (body, action, leads = true) => ({ kind: "company", type: HTML, body, action, leads });
  if (found[2]) {
    const n = Number(found[2]);
    return n >= 1 && n <= newest && String(n) === found[2] ? made(ticket(n, newest, now / 1000), "ticket") : null;
  }
  if (lower.endsWith("/people.html")) return made(page("People", "", table(["Name", "Works in", "Mail"], world.staff.map(([name, role]) => [name, role, mailOf(name)]))), "people");
  if (lower.endsWith("/servers.html")) return made(page("Servers", "", table(["Name", "What it is for", "Kept by", "Last changed in"], world.servers.map(([name, use], i) => ((no) => [name, use, keeperOf(i), `<a href="tickets/${no}.html">ticket ${no}</a>`])(about(other(newest, 400 + i, newest), name))))), "servers");
  if (/\/tickets\//.test(lower)) {
    const number = Number(found[1] || 1);
    const first = newest - (number - 1) * PER_PAGE;
    if (number < 1 || first < 1) return null;
    const older = first > PER_PAGE && number < 999 ? `<p><a href="page-${number + 1}.html">Older tickets</a></p>` : "";
    return made(page("Tickets", "../", `${ticketList(first, newest, "")}\n${older}`), "ticket list", number > 1 ? number - 1 : true);
  }
  // Asked for without its closing slash, its links start from its own name.
  const from = /\/intranet$/.test(lower) ? "intranet/" : "";
  const start = page("Start", from, `<p>Passwords and keys are not kept here any more. Each one is in the ticket it was last changed in.</p>\n<h2>Newest tickets</h2>\n${ticketList(newest, newest, `${from}tickets/`)}`);
  return made(start, "start", 0);
}
