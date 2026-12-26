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
// top of decoys.js hold here too. The company has no name but "Example", the
// addresses are on example.com, no page has a form or a command, and none asks
// anything of whoever reads it. It never names another site: there is
// nothing here that could know of one.
import { HTML, SQL_USERS, dayOf, clockOf } from "./decoys.js";

// The exact pages there are. Anything else under the folder is not ours.
const PAGE = /(?:^|\/)intranet(?:\/|\/index\.html|\/people\.html|\/servers\.html|\/tickets\/(?:index\.html|page-(\d{1,3})\.html|(\d{1,5})\.html)?)?$/;
export const COMPANY_FOLDER = "intranet";
export const isCompany = (lower) => PAGE.test(lower);

const HOUR = 3600;
// The first ticket, and how long it is from one to the next. More are opened
// as time goes by, as they would be.
const OPENED = 1728000000;
const EVERY = 9500;
const PER_PAGE = 20;
export const newestTicket = (now) => Math.max(1, Math.min(99999, Math.floor((now / 1000 - OPENED) / EVERY)));

const ROLES = ["Administrator", "Operations", "Support", "Finance", "Development"];
const STAFF = [...SQL_USERS.map(([name], i) => [name, ROLES[i]]), ["Erin", "Operations"], ["Frank", "Sales"], ["Grace", "Development"], ["Heidi", "Support"], ["Ivan", "Finance"], ["Judy", "Personnel"], ["Mallory", "Purchasing"]];
const SERVERS = [
  ["app-db-1", "Main database"],
  ["app-db-2", "Copy of the database, read only"],
  ["app-web-1", "Website"],
  ["app-web-2", "Website, spare"],
  ["app-files-1", "Shared folders"],
  ["app-backup-1", "Nightly backups"],
  ["app-build-1", "Builds of git.example.com/app"],
];
const SUBJECTS = [
  "Nightly backup finished late on {s}", "Password for {s} no longer accepted", "Move the export job to {s}", "Disk on {s} nearly full",
  "Access to {s} for {p}", "Old account of {p} still active", "Vault entry for {s} is out of date", "Certificate on {s} renewed twice",
  "Report from {s} is missing a day", "Shared folder of {p} is empty", "Restore test on {s}", "Which key does {s} use",
  "Login code for {p} arrives too late", "Settings on {s} differ from the repository", "Invoice export stopped on {s}", "Handover of {s} to {p}",
];
const REMARKS = [
  "Looked at this with {p}. It is the same thing as in {t}.",
  "The new value was written down in {t}, not here.",
  "Changed on {s}. The old one stopped working the same evening.",
  "This was undone again, see {t} for the reason.",
  "{p} has the current list. The copy on {s} is from before the move.",
  "Could not repeat it on {s}. It did happen on the other one.",
  "The steps in {t} were right except for the server, which was {s}.",
  "Waiting for {p}, who is back on Monday.",
  "Attached the file to {t} because this one would not take it.",
  "The vault says something else than {t}. The vault was right last time.",
  "Tried it twice. The second time it worked and nobody knows why.",
  "Closed by mistake, opened again.",
  "Part of this went to {t}, the rest stays here.",
  "The entry was moved when {s} was rebuilt. {p} did the move.",
];

function mix(a, b) {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
const pick = (list, n, salt) => list[mix(n, salt) % list.length];
const at = (seconds) => `${dayOf(seconds)} ${clockOf(seconds).slice(0, 5)}`;
const openedAt = (n) => OPENED + n * EVERY + (mix(n, 1) % (2 * HOUR));

// Another ticket this one speaks of: mostly an older one, now and then a newer.
function other(n, salt, newest) {
  const far = 1 + (mix(n, salt) % 600);
  const to = mix(n, salt + 50) % 4 === 0 ? n + far : n - far;
  return to >= 1 && to <= newest ? to : 1 + (mix(n, salt + 90) % newest);
}
const link = (n) => `<a href="${n}.html">ticket ${n}</a>`;
const fill = (text, n, salt, newest) =>
  text
    .replace("{s}", () => pick(SERVERS, n, salt + 1)[0])
    .replace("{p}", () => pick(STAFF, n, salt + 2)[0])
    .replace("{t}", () => link(other(n, salt + 3, newest)));
const subject = (n) => fill(pick(SUBJECTS, n, 2), n, 3, 1);

const table = (heads, rows) => `<table border="1" cellpadding="4">\n<tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>\n${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n")}\n</table>`;
// `up` is the way back to the intranet's own folder: every link is relative, so
// that it works wherever the folder was found.
const page = (title, up, body) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${title} - Example intranet</title></head>\n<body>\n<p><a href="${up}index.html">Start</a> | <a href="${up}people.html">People</a> | <a href="${up}servers.html">Servers</a> | <a href="${up}tickets/index.html">Tickets</a></p>\n<h1>${title}</h1>\n${body}\n</body>\n</html>\n`;

function ticketList(first, newest, folder) {
  const rows = [];
  for (let n = first; n > first - PER_PAGE && n >= 1; n--) rows.push([`<a href="${folder}${n}.html">${n}</a>`, subject(n), pick(STAFF, n, 7)[0], dayOf(openedAt(n))]);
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
    lines.push(`<p><b>${pick(STAFF, n, 30 + i)[0]}</b>, ${at(when)}<br>${fill(pick(REMARKS, n, 200 + i), n, 300 + 10 * i, newest)}</p>`);
  }
  const done = lines.length === count;
  const facts = table(["Opened by", "Opened", "Given to", "Server", "State"], [[pick(STAFF, n, 7)[0], at(openedAt(n)), pick(STAFF, n, 9)[0], pick(SERVERS, n, 4)[0], done ? `Closed, continued in ${link(other(n, 60, newest))}` : "Open"]]);
  const see = [70, 71, 72].map((salt) => link(other(n, salt, newest)));
  return page(`Ticket ${n}: ${subject(n)}`, "../", `${facts}\n${lines.join("\n")}\n<p>See also: ${see.join(", ")}</p>`);
}

// The page at a path, or null for a ticket that has not been opened yet.
export function companyDecoy(lower, now = Date.now()) {
  const found = PAGE.exec(lower);
  if (!found) return null;
  const newest = newestTicket(now);
  const made = (body, action) => ({ kind: "company", type: HTML, body, action });
  if (found[2]) {
    const n = Number(found[2]);
    return n >= 1 && n <= newest && String(n) === found[2] ? made(ticket(n, newest, now / 1000), "ticket") : null;
  }
  if (lower.endsWith("/people.html")) return made(page("People", "", table(["Name", "Works in", "Mail"], STAFF.map(([name, role]) => [name, role, `${name.toLowerCase()}@example.com`]))), "people");
  if (lower.endsWith("/servers.html")) return made(page("Servers", "", table(["Name", "What it is for", "Kept by", "Last changed in"], SERVERS.map(([name, use], i) => [name, use, pick(STAFF, i, 5)[0], `<a href="tickets/${other(newest, 400 + i, newest)}.html">ticket ${other(newest, 400 + i, newest)}</a>`]))), "servers");
  if (/\/tickets\//.test(lower)) {
    const number = Number(found[1] || 1);
    const first = newest - (number - 1) * PER_PAGE;
    if (number < 1 || first < 1) return null;
    const older = first > PER_PAGE && number < 999 ? `<p><a href="page-${number + 1}.html">Older tickets</a></p>` : "";
    return made(page("Tickets", "../", `${ticketList(first, newest, "")}\n${older}`), "ticket list");
  }
  // Asked for without its closing slash, its links start from its own name.
  const from = /\/intranet$/.test(lower) ? "intranet/" : "";
  const start = page("Start", from, `<p>Passwords and keys are not kept here any more. Each one is in the ticket it was last changed in.</p>\n<h2>Newest tickets</h2>\n${ticketList(newest, newest, `${from}tickets/`)}`);
  return made(start, "start");
}
