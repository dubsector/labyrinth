// What the staff of the made-up company see once they are signed in (signin.js): a
// mailbox of thirty messages and forty-eight shared files in eight folders. Two of
// them matter. A message says where the code repository is, a file holds the token
// for it (repository.js), and nothing says which two. All others are read for
// nothing. Without the sign-in, every address here leads back to it.
//
// Both end: there are no more messages and files than these, and none leads to
// another place like it. Searching the mail does not work the first two times, and
// all files at once are a job of some ten minutes (jobs.js) that ends in a list of them.
//
// Nothing is stored, and what somebody searches for is compared and dropped. The
// rules at the top of decoys.js hold here too.
import { dayOf, clockOf, escapeHtml } from "./decoys.js";
import { hmac } from "./hmac.js";
import { startJob, jobAt } from "./jobs.js";
import { waitOf } from "./waits.js";
import { numbers, world } from "./world.js";
import { newestTicket, subject } from "./company.js";
import { deployToken, repositoryPath } from "./repository.js";
import { goTo, passOf, staffPage, HTML_ANSWER } from "./signin.js";

const DAY = 86400;
const WEEK = 7 * DAY;
const PER_PAGE = 10;
const MAIL = /^\/mail(?:\/|\/(search)|\/([1-9]\d?)(\/servers\.csv)?)?$/;
const FILES = /^\/files(?:\/?|\/(all)(?:\/([0-9a-f]{20}))?|\/([a-z]{3,12})(?:\/|\/([a-z0-9-]{2,40}\.(?:txt|csv)))?)$/;
export const isInside = (pathname) => MAIL.test(pathname) || FILES.test(pathname);

const plain = (body, action, csv = false) => ({ kind: "company", type: csv ? "text/csv; charset=utf-8" : "text/plain; charset=utf-8", body, family: "inside", action });
const shown = (title, inside, more) => ({ ...HTML_ANSWER, kind: "company", family: "inside", form: false, leads: true, body: staffPage(title, inside, true), ...more });
const table = (heads, rows) => `<table>\n<tr>${heads.map((h) => `<th align="left">${h}</th>`).join("")}</tr>\n${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n")}\n</table>`;
const NAV = '<p><a href="/sso/home">Start</a> | <a href="/mail/">Mail</a> | <a href="/files/">Files</a></p>\n';

// ---- the mailbox ----------------------------------------------------------------------------

// No time of day in them: each mail has one of its own, and by it nothing may be ahead.
const lasted = ([h, m], [toH, toM]) => `${60 * (toH - h) + toM - m} minutes`;

// { from, subject, lines }, the newest first. The same for everybody, but for the day.
//   when: the second at which the mail in a place of the list came
function mailbox(n, when) {
  const names = n.some(world.staff.map(([name]) => name).filter((name) => name !== "Admin"), 6);
  const [a, b, c, d, e, f] = Array.from({ length: 6 }, (unused, i) => names[i % names.length]);
  const s = (i) => world.servers[i % world.servers.length][0];
  const backup = (i, found) => ({ from: "Backup", subject: `Night backup of ${s(i)}`, lines: [`It took ${lasted([n.between(1, 3), n.between(10, 59)], [n.between(4, 6), n.between(10, 59)])}.`, `${n.between(800, 9000)} files were new or had changed.`, found] });
  const watch = (i, what) => ({ from: "Monitoring", subject: `${s(i)}: ${what}`, lines: [`${s(i)} reported this. It was back to normal ${[n.between(1, 22), n.between(10, 59), n.between(4, 55)][2]} minutes later.`, "Nobody has to do anything."] });
  // One that was opened ten days or so before.
  const ticket = (words) => ({ from: "Tickets", closed: n.next(900) % 40, lines: [words, "It can be opened again within two weeks."] });
  return [
    { from: a, subject: "Rota for next month", lines: [`${b} has the first week, then ${c}, then me. ${d} is away for the last one, so somebody has to take two days.`, "Tell me by Thursday."] },
    backup(0, "All of it could be read back."),
    watch(1, "disk 86 percent full"),
    { from: c, subject: "Re: The list for the auditors", lines: ["They want to know who may see what, not what we have.", `I sent them the page from last year with two names changed. ${e} read it first.`] },
    { from: b, subject: "Printer on the second floor", lines: ["It prints again. It was the paper.", "Please do not write a ticket for it every time."] },
    ticket("It works again, and nobody has written since."),
    backup(4, "One file was open and was skipped. It is in the next one."),
    { from: d, subject: "Servers, the current list", lines: ["This is the one to go by. The page on the intranet is made from it once a week.", 'The list is attached: <a href="{at}/servers.csv">servers.csv</a>'], attached: true },
    { from: f, subject: "Customer asks for the terms again", lines: [`Same one as in spring. I sent them what we sent then.`, n.next(900) % 2 ? "If they call, they have it." : "If they call, it was sent."] },
    watch(2, "slow answers"),
    { from: e, subject: "Lunch on Friday", lines: [`${n.between(8, 14)} people so far. The table is for one o'clock.`, "Whoever does not eat fish, say so now."] },
    { from: c, subject: "Re: Release on Tuesday", lines: [`It is late by a day. ${a} found that the totals of two old invoices came out differently, and wants to know why first.`, "The steps are the same as last time."] },
    ticket("Nobody has asked for it again."),
    { from: a, subject: "Re: Re: Where did the source go", lines: [`The old code server was switched off, ${b} moved it. It is on the web server now, under ${repositoryPath()}, and only for reading.`, `Any name will do, the password is the token for releases. ${d} put that with the shared files when we did the last one, I do not remember in which.`] },
    backup(5, "All of it could be read back."),
    { from: d, subject: "Holiday at the end of the year", lines: ["The office is closed between the years. The duty is not.", `${f} and I share it. The telephone is with whoever has the day.`] },
    watch(0, "restarted"),
    { from: f, subject: "Re: Two invoices for one order", lines: ["Both are right. The order was sent in two parts.", "I wrote it into the remarks, so that nobody asks again next month."] },
    { from: b, subject: "Clearing out the shared files", lines: ["Whatever nobody has opened in two years goes in January.", "Look through your folders. If in doubt, leave it. We did the same last year and missed three of them."] },
    ticket("Could not be repeated."),
    { from: e, subject: "New colleague on Monday", lines: ["Starts in support. The desk by the window is free.", `${c} shows how the tickets work, ${a} does the accounts.`] },
    backup(3, "All of it could be read back."),
    { from: c, subject: "Test server is a week behind", lines: ["As it should be. It gets its copy on Sundays.", `If you need today's data, ask ${d}, and say what for.`] },
    watch(3, "clock was off by two seconds"),
    { from: a, subject: "Re: The night job", lines: [`It ran twice on Sunday, because ${s(1)} was restarted in the middle. Nothing was written twice.`, "I would still like it to notice by itself."] },
    { from: d, subject: "Keys to the server room", lines: ["There are four. I have found three.", "Please look in your coats."] },
    ticket("Settled by telephone."),
    { from: f, subject: "Price list from January", lines: ["The new one is with the shared files, next to the old one.", "Do not send it to anybody before the first."] },
    backup(1, "All of it could be read back."),
    { from: e, subject: "Welcome to the shared mailbox", lines: ["Everybody in operations reads this one. Answer from your own.", "What is done stays here for two months and is then removed."] },
  ].map((one, i) => {
    if (one.closed === undefined) return one;
    const no = Math.max(1, newestTicket(when(i) * 1000) - 60 - one.closed);
    return { ...one, subject: `Ticket ${no} was closed: ${subject(no)}` };
  });
}

// ---- the shared files -------------------------------------------------------------------------

export const SHARED = {
  audit: ["access-review.csv", "answers-last-year.txt", "checklist.txt", "findings.txt", "who-may-see-what.csv", "open-points.txt"],
  finance: ["budget.csv", "costs-by-month.csv", "credit-limits.csv", "late-payments.csv", "notes.txt", "price-list.csv"],
  handover: ["from-support.txt", "from-operations.txt", "open-questions.txt", "telephone-duty.txt", "first-week.txt", "where-things-are.txt"],
  meetings: ["january.txt", "march.txt", "may.txt", "june.txt", "september.txt", "november.txt"],
  office: ["desks.csv", "holidays.csv", "keys.csv", "inventory.csv", "rules.txt", "printer.txt"],
  releases: ["done.csv", "next.txt", "last-time.txt", "what-went-wrong.txt", "checks.csv", "words-to-customers.txt"],
  servers: ["disks.csv", "list.csv", "restarts.csv", "moves.txt", "backup-times.csv", "old-codes.txt"],
  training: ["course-list.csv", "orders-explained.txt", "invoices-explained.txt", "tickets-explained.txt", "questions.txt", "who-was-there.csv"],
};
const ALL = Object.entries(SHARED).flatMap(([folder, files]) => files.map((file) => `/files/${folder}/${file}`));
const WITH_TOKEN = "/files/releases/last-time.txt";

const SENTENCES = [
  "{p} looks after this and knows the rest.", "This was agreed with {p} and has not changed since.", "The list on {s} is older than this one.", "Ask {p} before changing anything here.",
  "It was tried the other way round once. That took a day longer.", "What is on {s} counts, not what is on paper.", "{p} and {p} do this in turns.", "Nobody has needed this since the move, but it is kept.",
  "The numbers are from {p}, who counted them by hand.", "There is a ticket for it, and it has been open for a while.", "It takes ten minutes if {s} is awake and an hour if not.", "The first half is done. {p} has the second.",
  "If it goes wrong, put back the copy from {s} and tell {p}.", "This is checked twice a year, in spring and in autumn.", "The customer was told, and did not mind.", "It is written down here because it was asked three times in one week.",
  "Both ways are right. We use the first.", "{p} wants to leave it out next year.", "Everything before that was thrown away with the old cupboard.", "It has to be done on a weekday, because {p} has to be there.",
];
const COLUMNS = {
  person: (n) => n.one(world.staff)[0], role: (n) => n.one(world.staff)[1], server: (n) => n.one(world.servers)[0], use: (n) => `"${n.one(world.servers)[1]}"`,
  day: (n) => dayOf(world.cloned - n.next(400) * DAY), amount: (n) => n.between(120, 48000), count: (n) => n.between(1, 90), percent: (n) => n.between(8, 97), state: (n) => n.one(["done", "done", "open", "waiting", "not needed"]),
  customer: (n) => 1001 + n.next(2400), time: (n) => `${n.between(0, 5)}:${n.between(10, 59)}`,
};
const SHAPES = {
  finance: ["day", "customer", "amount", "state"], audit: ["person", "role", "day", "state"], office: ["person", "count", "day", "state"], releases: ["day", "server", "person", "state"],
  servers: ["server", "use", "percent", "time", "day"], training: ["day", "person", "role", "state"],
};
const titled = (file) => file.replace(/\.\w+$/, "").replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());

function fileOf(folder, file, secret, host, tag) {
  const path = `/files/${folder}/${file}`;
  const n = numbers(hmac(secret, new TextEncoder().encode(`shared file|${host}|${path}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
  if (file.endsWith(".csv")) {
    const columns = SHAPES[folder];
    return `${columns.join(",")}\n${Array.from({ length: n.between(40, 160) }, () => columns.map((c) => COLUMNS[c](n)).join(",")).join("\n")}\n`;
  }
  const fill = (words) => words.replace(/\{p\}/g, () => n.one(world.staff)[0]).replace(/\{s\}/g, () => n.one(world.servers)[0]);
  const parts = Array.from({ length: n.between(4, 8) }, () => n.some(SENTENCES, n.between(3, 5)).map(fill).join(" "));
  if (path === WITH_TOKEN) parts.splice(n.between(1, 3), 0, `The version was taken from the repository with the token for releases, ${deployToken(secret, host, tag)}. It may only read. It was to be a new one each time, but the last three went out with the same.`);
  if (file === "old-codes.txt") parts.splice(1, 0, `Codes from before the change, none of them opens anything: ${Array.from({ length: 4 }, () => n.between(1000, 9999)).join(", ")}.`);
  return `${titled(file)}\n\n${parts.join("\n\n")}\n`;
}

// ---- the answers --------------------------------------------------------------------------------

// Who has searched, and how often. Kept by each copy of the Worker for itself.
const MOST_KEPT = 1000;
const searched = new Map();
export const forgetInside = () => searched.clear();

function mail(m, url, { secret, host, seconds, who, look }) {
  const n = numbers(hmac(secret, new TextEncoder().encode(`mailbox|${host}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
  // The newest is from this week, and there are one or two a day.
  const week = world.cloned + Math.floor((seconds - world.cloned) / WEEK) * WEEK;
  const when = (i) => week - i * 1.4 * DAY - ((i * 7919) % 30000);
  const all = mailbox(n, when);
  const rows = (some) => some.map((i) => [dayOf(when(i)), escapeHtml(all[i].from), `<a href="/mail/${i + 1}">${escapeHtml(all[i].subject)}</a>`]);
  const box = '<form method="get" action="/mail/search">\n<label for="q">Search</label>\n<input id="q" name="q" autocomplete="off">\n<button type="submit">Search</button>\n</form>';

  if (m[1]) {
    const times = searched.get(who) || 0;
    if (!look) {
      searched.delete(who);
      searched.set(who, times + 1);
      if (searched.size > MOST_KEPT) searched.delete(searched.keys().next().value);
    }
    if (times < 2) return shown("Search", `${NAV}<p>The index is being built. Try again in a few minutes.</p>`, { status: 503, slow: true, action: "searched the mail", headers: { "retry-after": String(waitOf("index")) } });
    const words = String(url.searchParams.get("q") || "").slice(0, 60).toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const hits = all.map((unused, i) => i).filter((i) => words.length && words.every((w) => `${all[i].from} ${all[i].subject} ${all[i].lines.join(" ")}`.toLowerCase().includes(w)));
    return shown("Search", `${NAV}<p>${hits.length} found.</p>\n${hits.length ? table(["Day", "From", "Subject"], rows(hits)) : ""}\n${box}`, { form: true, slow: true, action: "searched the mail" });
  }
  if (m[2]) {
    const i = Number(m[2]) - 1;
    const one = all[i];
    if (!one || (m[3] && !one.attached)) return null;
    if (m[3]) return plain(`name,use\n${world.servers.map(([name, use]) => `${name},"${use}"`).join("\n")}\n`, "took a file from the mail", true);
    const next = [i > 0 ? `<a href="/mail/${i}">Newer</a>` : "", i + 1 < all.length ? `<a href="/mail/${i + 2}">Older</a>` : ""].filter(Boolean).join(" | ");
    const lines = one.lines.map((line) => `<p>${line.replace("{at}", `/mail/${i + 1}`)}</p>`).join("\n");
    const useful = one.lines.some((line) => line.includes(repositoryPath()));
    return shown("Mail", `${NAV}<h2>${escapeHtml(one.subject)}</h2>\n<p>From ${escapeHtml(one.from)}, ${dayOf(when(i))} ${clockOf(when(i)).slice(0, 5)}</p>\n${lines}\n<p>${next}</p>`, { action: useful ? "read the mail about the repository" : "read the staff mail" });
  }
  const pages = Math.ceil(all.length / PER_PAGE);
  const at = Math.max(1, Math.min(pages, Math.floor(Number(url.searchParams.get("page"))) || 1));
  const from = (at - 1) * PER_PAGE;
  const links = Array.from({ length: pages }, (unused, i) => (i + 1 === at ? `${i + 1}` : `<a href="/mail/?page=${i + 1}">${i + 1}</a>`)).join(" | ");
  return shown("Mail", `${NAV}<h2>Operations, shared mailbox</h2>\n${table(["Day", "From", "Subject"], rows(all.map((unused, i) => i).slice(from, from + PER_PAGE)))}\n<p>Page ${links}</p>\n${box}`, { form: true, action: "opened the staff mail" });
}

function files(m, { secret, host, now, pass, look, tag }) {
  const [, all, job, folder, file] = m;
  if (file) {
    if (!Object.hasOwn(SHARED, folder) || !SHARED[folder].includes(file)) return null;
    const holds = `/files/${folder}/${file}` === WITH_TOKEN;
    return { ...plain(fileOf(folder, file, secret, host, tag), holds ? "took the file with the token" : "took a shared file", file.endsWith(".csv")), ...(holds ? { plants: "file" } : {}) };
  }
  if (folder) {
    if (!Object.hasOwn(SHARED, folder)) return null;
    const rows = SHARED[folder].map((name) => [`<a href="/files/${folder}/${name}">${name}</a>`, String(fileOf(folder, name, secret, host, tag).length)]);
    return shown("Files", `${NAV}<h2>${titled(folder)}</h2>\n${table(["Name", "Size"], rows)}\n<p><a href="/files/">All folders</a></p>`, { action: "opened the shared files" });
  }
  const its = `${host}|files`;
  if (all && !job) return goTo(302, `/files/all/${startJob({ secret, host: its, key: pass, now, look }).job}`, "asked for all files at once");
  if (job) {
    const at = jobAt(job, { secret, host: its, now, look });
    if (!at) return null;
    if (at.state === "gone") return goTo(302, "/files/", "came for an old list");
    if (at.state === "done") return plain(`${ALL.join("\n")}\n`, "waited for all files to the end");
    const early = at.state === "early";
    return shown("Files", `${NAV}<h2>All files</h2>\n<p>${early ? "Still being put together." : `Being put together, ${at.progress} of 100 done.`} Look again in ${at.wait} seconds.</p>`, { status: early ? 429 : 202, quick: true, leads: undefined, action: early ? "did not wait for all files" : `all files at ${at.progress} of 100`, headers: { "retry-after": String(at.wait) } });
  }
  return shown("Files", `${NAV}<h2>Shared files</h2>\n${table(["Folder", "Files"], Object.entries(SHARED).map(([name, list]) => [`<a href="/files/${name}/">${name}</a>`, String(list.length)]))}\n<p><a href="/files/all">Get all files</a> (takes a while)</p>`, { action: "opened the shared files" });
}

// The answer to a GET, or null where there is nothing.
export function insideDecoy(request, url, { secret, host, now, tag }) {
  const seconds = Math.floor(now / 1000);
  const letter = MAIL.exec(url.pathname);
  const pass = passOf(request, secret, host, seconds);
  if (!pass) return goTo(302, "/login", letter ? "staff mail without signing in" : "shared files without signing in");
  const ctx = { secret, host, now, tag, seconds, pass, who: `${host}|${request.headers.get("cf-connecting-ip") || ""}`, look: request.method === "HEAD" };
  return letter ? mail(letter, url, ctx) : files(FILES.exec(url.pathname), ctx);
}
