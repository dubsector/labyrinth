// The made-up company's notes for its own developers: the files that coding
// tools look for by name (CLAUDE.md, AGENTS.md and the like) and the documents
// they lead to. Only on a site that plays the whole company (the API switch in
// sites-list.js), and only where the site itself has nothing.
//
// A program that collects files takes one and is gone. One that reads what it
// takes finds a reading order, and behind it documents that name others and do
// not agree on everything, as such notes never do. Four of them are named in a
// sentence only, without an address: whoever asks for one of those has
// understood what it read.
//
// It ends: there are DOCUMENTS and no more. The texts describe a system that does
// not exist, to the people who would work on it. None of them speaks to whoever
// reads it, asks for anything, holds a command or names another host.
// test/trail.test.mjs holds every one of them to that.
import { HTML, dayOf, escapeHtml } from "./decoys.js";
import { has, serverFor, world } from "./world.js";
import { keeperOf } from "./company.js";
import { perPage } from "./wording.js";

const TYPE = "text/markdown; charset=utf-8";
const DAY = 86400;

function mix(a, b) {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ world.salt;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
const pick = (list, salt) => list[mix(list.length, salt) % list.length];
// The same things in an order of this site's own.
const shuffled = (list, salt) => list.map((one, i) => [mix(i, salt), one]).sort((a, b) => a[0] - b[0]).map(([, one]) => one);

// What the documents say, worked out once for each site. Three facts have more
// than one version, and which document has which is the site's own too.
const BRANCHES = [["main", "release"], ["main", "production"], ["main", "stable"], ["develop", "main"]];
const PLACES = ["the `.env` file beside the application", "the vault, one entry for each service", "`/config/settings.json` on the application server"];
const known = new WeakMap();
function facts() {
  if (known.has(world)) return known.get(world);
  const people = shuffled(world.staff.map(([name]) => name), 1);
  // One is the machine that vite.js is, the other a spare one or one that could have been it.
  const free = world.servers.filter(([name, use]) => name !== serverFor("website") && !/database|mail|backup|build|order|main/i.test(use)).map(([name]) => name);
  const hosts = shuffled([`${world.app}-staging-1`, free.length ? pick(free, 9) : `${world.app}-spare-1`], 12);
  const back = (n, least, most) => world.cloned - DAY * (least + (mix(n, 6) % (most - least + 1)));
  const events = { restored: back(20, 60, 90), rotated: back(22, 20, 50), outage: back(16, 120, 200) };
  const made = {
    app: world.app,
    name: world.name,
    who: (n) => people[n % people.length],
    staging: hosts,
    events,
    branch: shuffled(pick(BRANCHES, 3), 4),
    secrets: shuffled(PLACES, 5),
    on: (n) => world.opened + DAY * (40 + n * 19 + (mix(n, 6) % 15)),
    day: (n) => dayOf(made.on(n)),
    number: (n, least, most) => least + (mix(n, 7) % (most - least + 1)),
  };
  known.set(world, made);
  return made;
}

// How long the nightly copy of the database takes (stores.js).
export const copyMinutes = () => facts().number(13, 35, 80);

// What a colleague may ask about (ask.js), as the documents have it.
export function settledInNotes() {
  const f = facts();
  return { branches: f.branch, teams: [["the API", f.who(1)], ["the worker", f.who(2)], ["the reports", f.who(3)]], restored: dayOf(f.events.restored) };
}

// ---- the documents ----------------------------------------------------------------

const table = (heads, rows) => `| ${heads.join(" | ")} |\n|${heads.map(() => "---").join("|")}|\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}`;

// The end of every document: who changed it and why. Long, dull and in order.
const CHANGES = [
  "Wording made clearer after a question from the support desk, no change in meaning.",
  "Section on older releases removed, as none of them is in service any more.",
  "Names of the servers brought in line with the list the hosting team keeps.",
  "Paragraph on limits rewritten after the review, numbers unchanged.",
  "Second half moved here from the old wiki, which is read only since the spring.",
  "Reviewed together with the hosting team, two sentences about the night jobs added.",
  "Corrected after an incident report showed that the text was one release behind.",
  "Reviewed, nothing to change.",
  "Example replaced, since the customer in the old one has left.",
  "Contradiction with another document noted, to be settled at the next review.",
];
// It starts when the document was written, which for some is after what they tell of, and
// each was last changed on a day of its own before the copy on the web server was made.
const history = ({ n, path }, f) => {
  const count = 6 + (mix(n, 40) % 4);
  const { restored, rotated, outage } = f.events;
  const first = { "/docs/ops/restore-test.md": restored + DAY, "/docs/ops/queues.md": outage + 2 * DAY, "/docs/decisions/branches.md": f.on(5) + DAY, "/docs/ops/access.md": f.on(9) + DAY }[path] || world.opened + DAY * (10 + (mix(n, 41) % 120));
  const last = Math.max(first + DAY * count, path === "/docs/ops/rotation.md" ? rotated + DAY : world.cloned - DAY * (1 + (mix(n, 42) % (first > world.opened + 200 * DAY ? 20 : 160))));
  const step = (last - first) / (count - 1);
  // What was written this year was never in the old wiki.
  const lines = shuffled(CHANGES.filter((line) => !/old wiki/.test(line) || !["/docs/ops/restore-test.md", "/docs/ops/queues.md"].includes(path)), 100 + n).slice(0, count);
  return `## History of this document\n\n${lines.map((line, i) => `- ${dayOf(Math.floor(first + step * (i && i < count - 1 ? i - 0.4 + (mix(n, 50 + i) % 80) / 100 : i)))}, ${f.who(n + i)}: ${line}`).join("\n")}\n`;
};

// By the releases that its other pages name, where there are any.
function releasesIn(f) {
  const all = (world.story && world.story.releases) || [];
  const years = all.length > 1 ? (all.at(-1).at - all[0].at) / (365 * DAY) : 0;
  return years > 0 ? ["Releases a year", Math.max(1, Math.round((all.length - 1) / years))] : ["Releases a month", f.number(3, 3, 7)];
}

// path, title, text. A path in backquotes is a lead; `hint` marks the documents
// that others only speak of.
const PAGES = [
  ["/docs/overview.md", "Overview", (f) => `${f.app} is the application behind everything ${f.name} sells. It keeps the customers, their orders and the invoices, and it answers the programs that customers connect to it. There is one code base and one database. What looks like several services from outside is the same release, started with different settings.

The application has grown over years, and some of its words mean something else here than elsewhere. An order that is packed has not left the building. A customer that is closed can still have open invoices. The words are explained in \`/docs/glossary.md\`, and most misunderstandings in reviews come down to one of them.

## Who looks after what

Each part has a team, and each team has one person who has the last word on it. The list is in \`/docs/teams.md\`. A change that touches two parts is read by both teams.

## What is where

- The way the parts fit together is in \`/docs/architecture.md\`.
- The places the application is started in, and what differs between them, are in \`/docs/environments.md\`.
- The records and how they refer to each other are in \`/docs/records.md\`.

## Numbers for orientation

${table(["What", "About how many"], [["Customers", "2,400"], ["Orders a day", f.number(1, 8, 14)], ["Programs connected by customers", f.number(2, 60, 190)], releasesIn(f)])}

None of these has changed much in a year. The load comes from the night jobs, not from the customers.`],

  ["/docs/architecture.md", "Architecture", (f) => `A request arrives at the web server and is handed to the API. The API reads and writes the database, and whatever takes longer than a second is put into a queue. A worker takes it from there. Reports are made by a third part, which only reads.

${table(["Part", "Description", "Looked after by"], [["API", "`/docs/services/api.md`", f.who(1)], ["Worker", "`/docs/services/worker.md`", f.who(2)], ["Reports", "`/docs/services/reports.md`", f.who(3)]])}

## Rules that hold for all parts

1. Only the API writes to the tables of customers and orders. The worker asks the API to do it, even though both could reach the database directly. The one exception is the nightly correction of totals, which is older than the rule.
2. Every record that leaves the application carries its number, never its place in a list. Lists change while they are being read.
3. Times are kept in UTC and shown in the time of the office. The reports are the exception and show UTC throughout, because two customers asked for it.

## Why there is only one database

A split was planned twice. The first plan failed on the invoices, which need the order and the customer in the same step. The second was given up after the measurements showed that the database waits for the disk and not for the processor, so that a second one on the same machine would have changed nothing. The notes of both plans were not carried over from the old wiki.

## Known weak points

- The queue has no limit. After a long outage the worker needs hours to catch up, and the order of jobs is not kept.
- The reports read the same tables that the API writes. A large report is felt by customers.
- ${serverFor("database")} is the only machine that holds the whole database. The copy is one night behind.`],

  ["/docs/environments.md", "Environments", (f) => `There are three places the application is started in. They have the same release within a day or two, and differ in their settings and in their data.

${table(["Environment", "Server", "Data"], [["Production", serverFor("website"), "Customers"], ["Staging", f.staging[0], "Copy from the last restore, names replaced"], ["Development", "own machine", "Generated"]])}

Staging is ${f.staging[0]}. It is reachable from the office only, and its mail goes nowhere. Whatever is tried there is gone with the next restore, which happens without notice.

## Settings

An environment is a set of values and nothing else. There is no code that asks where it was started. Where the application needs to behave differently, there is a setting for it with a name that says what it does, so that a reader does not have to know what is special about staging.

The passwords differ between environments. They are changed four times a year, and the change follows its own order, since the worker keeps the old one until it is started again. Which password is changed when, and what was left out the last time, is not repeated here: the rotation notes sit with the other ops runbooks, in a file called rotation.

## The machines

What each machine is for, who looks after it and when it was last replaced is in \`/docs/ops/servers.md\`.

## What has gone wrong here before

- A staging copy sent reminders to ${f.number(4, 20, 70)} customers, because the mail setting had been copied along with the data. Since then the mail setting is not part of the copy.
- Development was once pointed at the production database for an afternoon. Nothing was lost. The database has refused connections from the office network ever since, and that is why reports are read from the copy.`],

  ["/docs/deploy.md", "Deploying", (f) => `A deploy takes the newest commit of the branch \`${f.branch[0]}\` and puts it on production. It takes about ${f.number(5, 6, 14)} minutes, during which the old release goes on answering. There is no window for it.

## The steps

1. The build makes one archive from the commit. The same archive goes to every environment.
2. The archive is copied to the server, next to the release before it.
3. Changes to the tables are made. They are written so that the old release can live with them.
4. The web server is pointed at the new release.
5. The worker is started again. Jobs that were under way are taken up from the start.

What is looked at before and after is in \`/docs/ops/release-checklist.md\`. The way back is in \`/docs/ops/rollback.md\`. It works as long as the tables have not lost a column, which is why columns are only removed one release after the last code that read them.

## Who may deploy

Everybody who may merge. ${f.who(4)} and ${f.who(5)} are asked when the tables change. Outside office hours the person on duty decides, and writes one line about it in the ticket.

## Numbers

Of the last ${f.number(6, 80, 140)} deploys, ${f.number(7, 3, 8)} were taken back. All but one of those had a change to the tables in them. The one that did not had a setting that was missing on production, and the application now refuses to start when a setting it knows is absent.

## Branches

The branch named above is the one that counts. Another document describes how a commit gets there.`],

  ["/docs/records.md", "Records", (f) => `Four kinds of record matter: users, customers, orders and invoices. Everything else in the database hangs from one of them.

- A user is somebody who works at ${f.name}. Users are never deleted, only switched off, because old records name them.
- A customer has one account manager, who is a user.
- An order belongs to one customer. It has lines, and a line is a product and a quantity.
- An invoice belongs to one order. The newest orders have none yet.

The fields of a customer are described in \`/docs/data/customers.md\`, those of orders and invoices in \`/docs/data/orders.md\`.

## Numbers

Each kind has numbers of its own, which only ever go up. A number is given once and not used again, even when the record it belonged to is gone. The numbers of customers begin at 1001, since the first thousand were lost with the system before this one.

## Totals

The total of an order is stored and not added up from its lines each time. It is written together with the lines. A night job compares both and corrects the total. It found ${f.number(8, 2, 9)} differences last year, all of them in orders that had been changed by hand.

## What is kept, and for how long

${table(["Record", "Kept"], [["Orders", "ten years"], ["Invoices", "ten years"], ["Customers without orders", "two years"], ["Entries in the log", "ninety days"]])}

After that a job removes them on the first Sunday of the month. It leaves a line in the log with the count and nothing else.`],

  ["/docs/conventions.md", "Conventions", (f) => `This is how code looks here. Nobody finds all of it sensible. It is written down so that it does not have to be discussed again.

## Code

- Names are written out. The one abbreviation that is allowed is id.
- A function either changes something or answers something. The few that do both are older than this document.
- Errors are passed up and handled in one place. A caught error that is not passed on needs a comment that says why.
- Tests stand next to what they test. A test that needs the database says so in its name.

## Commits

One change, one commit, one sentence that says what is different afterwards. The number of the ticket goes at the end. How branches are named and when they are merged was decided a while ago, and the reasons are in \`/docs/decisions/branches.md\`.

## Settings and secrets

Settings are part of the repository, secrets are not. Secrets are kept in ${f.secrets[0]}. That is the only place. A secret that turns up anywhere else counts as lost and is changed the same day, which has happened ${f.number(9, 2, 5)} times.

## Reviews

Every change is read by one other person. A review looks at whether the change does what its sentence says, and only then at how it is done. Matters of taste are marked as such and may be left alone.

## Words

The interface says customer, the code says customer, and the reports say client. The last one is a mistake that is too old to be corrected, as several customers have built on the names of the columns.`],

  ["/docs/glossary.md", "Glossary", (f) => `Words that mean something particular in ${f.app}, in the order of the alphabet.

- **Account manager**: the user that a customer belongs to. Every customer has one. When a user leaves, their customers go to ${f.who(6)} until somebody has time to divide them.
- **Billed**: an order with an invoice. It says nothing about whether the invoice was paid.
- **Closed**: a customer that places no new orders. Open invoices stay open.
- **Copy**: the second database, one night behind. Reports are made from it, mostly.
- **Depot**: a kind of customer, not a place of ours.
- **Duty**: the person who answers when something breaks outside office hours. It changes on Mondays.
- **Export**: the list of customers as a file. It holds the first five hundred, a limit that nobody remembers the reason for.
- **Key**: what a program shows to the API. Not the same as a password, though for the time being one of them is one.
- **Open**: for an order, that nobody has started on it. For an invoice, that it was not paid.
- **Packed**: an order that is ready and has not left. It can still be changed.
- **Restore**: the staging database being replaced by a copy of production.
- **Shipped**: an order that has left. It cannot be changed, only credited.
- **Terms**: how many days a customer has to pay. Prepaid is written as a word, not as zero, since zero was read as missing by the reports.
- **Yard**: like depot.

## Words that are no longer said

Site, for what is now a customer. Slip, for what is now an order. Both are still found in the names of a few tables, and in the older half of the reports.`],

  ["/docs/teams.md", "Teams", (f) => `Three teams, and one person for each part who has the last word.

${table(["Name", "Works in", "Has the last word on"], world.staff.slice(0, 12).map((one, i) => [f.who(i + 1), world.staff.find(([name]) => name === f.who(i + 1))[1], ["the API", "the worker", "reports", "the database", "the web pages", "invoices", "mail", "access", "the servers", "the night jobs", "the documents", "nothing in particular"][i]]))}

## How work is divided

The team that is asked first keeps the matter until another team has taken it. Handing it on without an answer is not a handover. Most tickets that stay open for weeks were handed on twice.

Changes that touch the database are read by whoever has the last word on it, also when they are small. The other parts can be changed by anybody, with the usual review.

## Duty

One person is on duty for a week, from Monday to Monday. The list for the quarter hangs in the kitchen and is not kept anywhere else. A swap is a matter between the two people and needs no approval. The person on duty may take back a deploy without asking.

## Meetings

There are two. On Mondays the open tickets are gone through, on Thursdays the documents that somebody has marked as wrong. The second one is cancelled more often than it takes place, and that is why some of these documents do not agree with each other. ${f.who(7)} collects the differences.

## People who have left

Their names stay in the history of the documents. Questions about what they wrote go to the team, not to them.`],

  ["/docs/services/api.md", "API", (f) => `The API answers under \`/api/v1\` and knows users, customers, orders and invoices. Its description is made from the code with every release and is at \`/swagger.json\`. Where this document and the description differ, the description is right.

## Keys

A program shows its key in the header X-API-Key. The plan is one key for each program. Until that is finished there is one for all of them, and it is the value of APP_ADMIN_PASSWORD in the \`.env\` file of the application. ${f.who(8)} has a ticket for it that is older than most of the code.

The lists of users and customers answer without a key. That was meant for the time of the changeover only. It is noted for the next release, as it was for the last three.

## Limits

- A page of a list has ${perPage()} records. There is no way to ask for more.
- A key may read and not write. The calls that write are in the description, and answer that the key is read only.
- The export holds five hundred customers.

## Errors

An error is an object with one field, error, and a short sentence. The status says the rest. A record that does not exist and one that may not be seen get the same answer, on purpose.

## Versions

There is only one. A second was begun and taken out again, since no customer wanted to change. Fields are added and never taken away. A program that fails on a field it does not know is not something that is worked around here.

## Where time is lost

Nine tenths of the time is spent on the list of orders. It is counted in full for every page, because the number of pages is part of the answer. ${f.number(10, 3, 9)} seconds have been seen on the first of a month.`],

  ["/docs/services/worker.md", "Worker", (f) => `The worker does whatever takes too long for an answer: mail, exports, invoices and the night jobs. It is the same release as the API, started with another setting. There are ${f.number(11, 2, 6)} of them on ${serverFor("website")}, and each takes one job at a time.

## Jobs

${table(["Job", "When", "How long"], [["Invoices for shipped orders", "every hour", "a minute"], ["Mail", "at once", "seconds"], ["Comparison of the totals", "02:10", `${f.number(12, 11, 28)} minutes`], ["Copy of the database", "03:00", `${copyMinutes()} minutes`], ["Removal of old records", "first Sunday", "varies"]])}

A job that fails is tried again after one minute, after ten and after an hour. Then it is put aside. Nobody is told, and that is a known gap. What has been put aside is looked at on Mondays.

## What a job may rely on

Not much. It may be started twice, and two jobs for the same order may be under way together. Each one reads the state again before it changes anything. A job that sends mail first writes down that it is about to, which has led to mail that was never sent, and was preferred to mail that is sent twice.

## After an outage

The jobs of the whole outage are waiting and are taken in no particular order. Invoices can then be written before the mail about the order has left. How the queue is emptied by hand, and in which cases it is better left alone, was written down by ${f.who(9)} after the last time. It is one of the ops documents and has the plain name queues.

## Starting again

The worker reads its settings when it starts and never again. A changed password reaches it with the next deploy, or when somebody starts it again.`],

  ["/docs/services/reports.md", "Reports", (f) => `Reports are lists made for people, as pages and as files. There are ${f.number(14, 17, 34)} of them. About five are looked at. Which five differs from customer to customer, and so none has been removed.

## Where the numbers come from

From the copy of the database, which is one night old. Three reports read the database itself, since they are about today: open orders, orders packed, and invoices written today. Those three are the ones that slow everything else down when a customer asks for a whole year.

## Differences to the rest of the application

- Times are in UTC.
- A customer is called client.
- Totals are added up from the lines and not taken from the order. When a report and an order differ, the night job has not been there yet.
- The month of an invoice is the month it was issued in, not the month of the order.

## Adding one

A report is a query and a list of headings. Both are in one file, and the name of the file is the name of the report. It is on the page with the next release. There is no test that looks at the numbers, only one that the query is accepted.

## Requests that were declined

- A report that is sent by mail every morning. It was built, and ${f.number(15, 60, 95)} of a hundred were never looked at.
- Reports over several customers for one customer. The access rules have no place for it.
- A report of the reports. ${f.who(10)} still thinks it was a good idea.

## Plans

The reports are to move to a program of their own that customers can reach directly. Nothing has been started, and the fields are the ones of the records as they are described elsewhere.`],

  ["/docs/ops/servers.md", "Servers", (f) => `The machines, as the hosting team has them on its list.

${table(["Name", "What it is for", "Looked after by", "In service since"], world.servers.slice(0, 14).map(([name, use], i) => [name, use, keeperOf(i), dayOf(world.opened - DAY * (30 + (mix(i, 8) % 380)))]))}

Staging is on ${f.staging[1]}. It was moved there when its old machine was given to the builds, and not every document has been changed since.

## Names

The first part is the application, the second what the machine does, the third a number. Numbers are not given again. A gap in the numbers is a machine that was switched off, not one that is missing.

## Access

From the office network and over the staff gateway. Nobody has a password on a machine. Accounts are made for a person and end with the contract, and once a quarter the list is compared with the list of people.

## Replacing a machine

A machine is replaced after four years, or when the maker no longer sends parts. The new one gets a new number and is started beside the old one for a week. For the database this has been done once, on a Sunday, with ${f.number(16, 12, 40)} minutes in which nothing could be written.

## Backups

What is copied, where it goes and how old it may be is in \`/docs/ops/backups.md\`.

## Watching

Each machine reports disk, memory and load once a minute. The duty is woken by a full disk and by nothing else. All other alarms were switched off one by one, as each of them had been wrong more often than right.`],

  ["/docs/ops/rotation.md", "Rotation of the passwords", (f) => `Four times a year every password that a program holds is replaced. The last rotation was on ${dayOf(f.events.rotated)}, and it was done by ${f.who(11)} and ${f.who(12)}.

## Order

1. The database gets the new password beside the old one. Both work for a day.
2. The new one is written to ${f.secrets[1]}. That is where all of them are kept.
3. The API takes it with its next start, the worker with the one after.
4. The old one is switched off once the log shows nobody who still comes with it.

The order matters because of the third step. In the spring the old password was switched off first, and invoices were not written for ${f.number(17, 3, 11)} hours.

## What was left out the last time

- The key of the API, since every customer's program would have to change on the same day. It is still the admin password of the application.
- The password of the reports, which may only read.
- Staging. It gets the passwords of the last restore and nobody has written down which ones those are.

## Afterwards

A search over all repositories and shared folders for the old values. Two were found the last time: one in a note that a former colleague had left with the backups, one in a settings file that had been copied to try something. Both had been out of service for a day by then.

## Who may see them

That is a matter of its own and is not settled here. The rules for it are written up in the document next to this one, which is simply called access. It is stricter than what is done, and the quarterly comparison shows it each time.`, true],

  ["/docs/ops/release-checklist.md", "Release checklist", (f) => `What is looked at around a deploy. The list grew out of things that went wrong, and each line has a date in the old wiki.

## Before

- The commit is on \`${f.branch[1]}\`. That is the branch the build takes, and nothing else reaches production.
- The tests are green, also the slow ones, which are not part of the review.
- The release has been on staging for a night, so that the night jobs were done by it once.
- New settings exist on production. The application does not start without them.
- Nobody else is deploying. There is no lock for that. People say so in the office.

## After

- The page of open orders loads and has orders of the last ten minutes on it.
- The worker has taken a job since it was started.
- The log has no more errors than an hour ago. The usual number is between ${f.number(18, 4, 12)} and ${f.number(19, 20, 45)} an hour, most of them from one customer whose program asks for orders that do not exist.
- The export can be made. It is the part that breaks most often, since nobody at ${f.name} needs it.

## The day after

- The night jobs have finished, and the totals were compared.
- The copy of the database is from this night.
- The ticket has a line that says when the release went out and who did it.

## What the list does not cover

Changes to the web server and to the machines. Those have no list, are made about twice a year, and were the reason for the longest outage so far. ${f.who(13)} has offered to write one.`],

  ["/docs/ops/rollback.md", "Going back a release", (f) => `The release before the current one stays on the server with the settings it was started with. Going back means that the web server is pointed at it again and the worker is started from it. That takes less than a minute. It is the first thing to be done when a release is suspected, and the question of whether it was really the release comes afterwards.

## When it does not work

When the tables have lost something that the old release still reads. By the rule for deploys that cannot happen. It has happened twice. In both cases a column had been removed together with the code that read it, in one commit that looked tidy.

What was done then:

1. The column was added again, empty.
2. The old release was started.
3. The values were taken from the copy of the night before. For the orders since then they were typed in, ${f.number(20, 30, 90)} of them.

## What is not taken back

- Mail that has left.
- Invoices. One that was written by a faulty release is credited and written again, so that its number does not disappear.
- Changes that customers have made through the API in the meantime. They were made against the new release and are nearly always harmless.

## Afterwards

The commit is reverted, so that the branch and production are the same again. The ticket says what was seen, not what is assumed. The cause is looked for with the release stopped, and a second attempt goes out on another day.

## How often

About once in ${Math.round(f.number(6, 80, 140) / f.number(7, 3, 8))} deploys. Nobody is asked to explain a rollback. There was a time when that was different, and people waited too long.`],

  ["/docs/data/customers.md", "Customers", (f) => `A customer is a company that places orders. These are the fields, as they are in the database and in the API.

${table(["Field", "What it is", "Remarks"], [["id", "number of the customer", "from 1001 up, never given twice"], ["name", "name as on the invoice", "what kind of customer, then a number, for the older ones"], ["contact", "a first name", "the person who signed, often not the one who answers"], ["email", "where invoices go", "one address only"], ["account_manager_id", "number of a user", "always there"], ["terms", "how long until payment", "a text, not a number"], ["credit_limit", "how much may be open", "compared when an order is placed, not later"], ["since", "first order", "for the first customers a guess"]])}

## Things that are easily overlooked

The limit looks at open invoices and not at open orders. A customer can place several orders on one day that are over the limit together. That was brought up in ${f.number(22, 3, 6)} reviews and left as it is, because the one time it was changed, the largest customer could not order for a day.

Two customers can have the same address for mail. They are the same people with two companies. A program that takes the address for a key puts their orders together.

## Removing one

A customer without an order for two years is removed with the monthly job. One that asks for it is removed by hand. The orders stay, and their number then leads to nobody. The reports show a dash for that.

## Which list is the right one

The database. The list in the accounting program is made from it each night. Corrections that were made there are lost by the morning, and somebody is surprised by it about once a month.`],

  ["/docs/data/orders.md", "Orders and invoices", (f) => `## Orders

${table(["Field", "What it is"], [["id", "number of the order"], ["number", `the same with ${world.orderWord} in front, as on paper`], ["customer_id", "who placed it"], ["status", "open, packed or shipped"], ["ordered_at", "when it was placed, in UTC"], ["lines", "products and quantities"], ["total", "stored, not added up"], ["invoice_id", "empty until there is one"]])}

An order goes from open to packed to shipped and never back. When something was packed by mistake it is taken apart and placed again, with a new number.

## Invoices

${table(["Field", "What it is"], [["id", "number of the invoice"], ["number", `the same with ${world.invoiceWord} in front`], ["order_id", "the order it was written for"], ["customer_id", "the same as on the order"], ["user_id", "who released it"], ["status", "open or paid"], ["issued", "a day, without a time"], ["total", "the same as on the order"]])}

An invoice is written within the hour after an order has been shipped. It is never changed. Whatever was wrong is put right with a second one.

## Both together

The two numbers run side by side, so that one can be worked out from the other, and there are programs that do it. Nobody promises that it stays so. It ends with the first order that is never billed, and \`invoice_id\` on the order is right in any case.

## The oldest ones

The first ${f.number(23, 120, 400)} orders were typed in from paper. Some had a line for shipping, which later became a field and then disappeared. Reports that go back that far show them as they are.

## Looking for one

By its number. A search over the lines was asked for and is not there, since it takes ${f.number(24, 20, 50)} seconds on the machine as it is.`],

  ["/docs/decisions/branches.md", "Decision: branches", (f) => `Decided on ${f.day(5)} by ${f.who(1)}, ${f.who(4)} and ${f.who(8)}.

## What it was about

Work was done on branches that lived for weeks. Merging them took days, and twice a correction was lost in it. At the same time there was a wish to have something that is always fit to go out.

## What was considered

1. **One branch for everything.** Simple. Needs switches in the code for what is not finished, and nobody wanted to look after those.
2. **One branch for each release.** What the customers of the old product had. Needs corrections to be made several times.
3. **Two branches.** One where work comes together and one that is on production.

## What was decided

The third. Work comes together on \`${f.branch[0]}\`. What goes out is merged from there to \`${f.branch[1]}\`, by whoever deploys, and production is always made from the latter. A branch for a piece of work lives for three days at most, and has the number of its ticket as its name.

## What followed from it

- Merging is no longer something people plan for.
- The second branch is behind the first by about ${f.number(25, 4, 15)} commits at any time. That has been mistaken for lost work more than once.
- Urgent corrections go to the second branch directly and are merged back. That is forgotten in one case out of five.

## Looked at again

A year later there was a proposal to give up the second branch, as the build could take a marked commit just as well. It was agreed in the meeting and has been in effect since then for some of the services. The document about deploying was changed that week. This one was kept as it was, as a record of what was decided at the time.`],

  ["/docs/ops/backups.md", "Backups", (f) => `The database is copied every night at three. The copy goes to ${serverFor("backup")} and from there, on Sundays, to a disk that is not connected during the week.

${table(["What", "How often", "Kept"], [["Database", "every night", "seven nights"], ["Database, whole week", "Sundays", "some weeks"], ["Files of customers", "every night", "fourteen nights"], ["Settings", "with every deploy", "five releases"], ["Log", "not at all", "-"]])}

## How it is watched

The job writes the size and the number of records into the log. A copy that is smaller than the one before it by more than a tenth raises an alarm. That has been the case ${f.number(26, 2, 6)} times, and each time records had been removed on purpose.

## What a copy is good for

For going back a whole night. It is of little help when one customer wants one order back, since there is no way to take a single record out of it. That is then done over staging, where the copy is restored anyway.

## What is missing

- The copy of the week is on one disk. If that is broken, there are seven nights and nothing before them.
- The passwords are not part of a copy, and after a restore the ones of the day are needed. They have been missing before.
- Older dumps still lie in the backup folder of the application, from the time before there was a job for it. They were to be removed once somebody had made sure that nothing refers to them.

## Whether it works

A copy that has never been restored is a hope. Twice a year one is restored completely, against the clock, and the result is written up. The latest account is kept with these documents under the name restore-test, and it did not go as well as the one before.`],

  ["/docs/ops/restore-test.md", "Test of a restore", (f) => `Held on ${dayOf(f.events.restored)} by ${f.who(3)} and ${f.who(7)}. The aim was to have the application working on an empty machine from nothing but the copy, in under four hours.

## Course

${table(["After", "What happened"], [["0:00", "Empty machine, copy of the night before on it"], ["0:20", "Archive of the current release found. It was looked for in the wrong folder first"], [`0:${f.number(27, 45, 58)}`, "Database restored, number of records as in the log"], ["1:30", "Application does not start, a setting is missing"], ["2:10", "Setting found on production and copied"], ["2:40", "Application starts and refuses every sign-in"], [`3:${f.number(28, 10, 25)}`, "Password of the database turns out to be from before the rotation"], [`3:${f.number(29, 35, 55)}`, "Open orders load"], ["4:30", "Worker takes its first job"]])}

The four hours were missed by half an hour. The time before was better by an hour, with the same two people.

## What was learned

- The copy is good. All the time was lost on settings and passwords, none on data.
- The settings that are kept with a deploy are those of the application. The worker has two of its own, and these are kept nowhere.
- Nobody could say at once where the current passwords are. Three places were named, and two of them were right for some of the passwords.
- The document about going back a release was of no help, as it assumes that the release before is still there.

## To be done

1. Put the settings of the worker with the others. Done.
2. Settle on one place for the passwords and correct the documents. Open.
3. Write down the course of a restore, step by step. Open, waits for the second.

The next test is planned for the autumn, with two people who have not done it before.`, true],

  ["/docs/ops/queues.md", "Emptying the queue", (f) => `Written by ${f.who(9)} after the outage of ${dayOf(f.events.outage)}, when ${f.number(30, 21, 64)},000 jobs were waiting and one worker was busy with them for ${Math.round((f.number(30, 21, 64) * 1000) / f.number(31, 30, 70) / 60)} hours.

## First, whether anything needs to be done

Mostly not. The queue empties itself, and at its usual pace a worker does about ${f.number(31, 30, 70)} jobs a minute. Up to an hour of waiting is not noticed by any customer. It is different when mail is among the jobs, as reminders for things that were settled long ago make people call.

## What may be removed

- Mail that is older than a day.
- Every comparison of totals but the newest. They all do the same.
- Exports. Whoever wanted one has asked again by then.

## What may not

- Invoices. Each belongs to one order, and one that is left out is not noticed until the end of the month.
- Anything with a status of its own in the database. The job would be gone, and the record would wait for it forever. That was the case with ${f.number(32, 11, 38)} orders, and they were found by a customer.

## How it was done

The worker was stopped, the table of the queue was copied, and the jobs were taken out by kind, the oldest first. Then one worker was started and watched for a quarter of an hour before the others followed. The copy of the table was kept for a month, and it was needed once.

## What would be better

A limit for each kind of job, and an age after which a job is no longer worth doing. Both are small changes. They have been on the list since then and are always overtaken by something that a customer has asked for.`, true],

  ["/docs/ops/access.md", "Access", (f) => `Who may see what, and who decides. Agreed on ${f.day(9)} and in effect since then, at least on paper.

## People

${table(["Role", "Sees", "Given by"], [["Everybody", "the documents, the tickets, the intranet at `/intranet/`", "nobody, it comes with the account"], ["Developers", "staging, the log, the copy of the database", f.who(2)], ["Duty", "production, for the week", "the list for the quarter"], ["Hosting team", "all machines", f.who(5)], ["Accounting", "invoices and the export", f.who(6)]])}

Access is given for a reason and for a time. Both are in the ticket. When the time is over it ends without anybody being asked, and that is the part people complain about.

## Programs

A program has a password of its own, or is supposed to. They are kept in ${f.secrets[2]}, which is the only place agreed on. A program that needs less than the whole database gets a user that can do less. So far that holds for the reports.

## Passwords in tickets

They are not to be written there. They are written there. The ticket in which one was last changed is still the quickest way to find out what it is, and the start page of the intranet even says so. Whoever finds one is expected to have it changed and not only to remove the text, since the mail about the ticket has long been sent.

## Exceptions

- ${f.who(0)} has access to everything, from the time when there were four people.
- The key of the API is the admin password of the application. The rotation notes say why.
- Two customers have an account on staging, for a test that ended in the spring.

## Review

Once a quarter the lists are compared. The last time ${f.number(33, 3, 9)} accounts were left over, and one belonged to nobody that anybody could remember. This is the last of the documents on operations.`, true],
];
export const DOCUMENTS = PAGES.length;
const AT = new Map(PAGES.map(([path, title, body, hint], i) => [path, { n: i + 1, path, title, body, hint: Boolean(hint) }]));
const FIRST = ["/docs/overview.md", "/docs/architecture.md", "/docs/environments.md", "/docs/deploy.md", "/docs/records.md", "/docs/conventions.md"];
const written = (page) => {
  const f = facts();
  return `# ${page.title}\n\n${page.body(f)}\n\n${history(page, f)}`;
};

// ---- the files that lead there ------------------------------------------------------

const ABOUT = { "/docs/overview.md": "what the application is and who looks after it", "/docs/architecture.md": "the parts and the rules between them", "/docs/environments.md": "production, staging and development", "/docs/deploy.md": "how a release goes out", "/docs/records.md": "customers, orders and invoices", "/docs/conventions.md": "how code looks here, and where secrets are kept" };
const reading = () => FIRST.map((path, i) => `${i + 1}. \`${path}\`: ${ABOUT[path]}`).join("\n");
const notes = () => {
  const f = facts();
  return `# ${f.app}

Notes for everybody who works on ${f.app}, the application of ${f.name}. Kept short on purpose: whatever is explained in the documents is not repeated here.

## Reading order

The documents build on each other. Each of the six names others that go further.

${reading()}

## In short

- One code base, one database. The API, the worker and the reports are the same release with different settings.
- Records are found by their number, never by their place in a list.
- Columns are only removed one release after the last code that read them.
- Tests that need the database say so in their name.
${has("ask") ? `
## Exports from production

An export of production data is approved by a colleague first. A request is opened at \`/requests\` and is usually answered within minutes. What is asked there is found in the tickets at \`/intranet/\` and in these documents.
` : ""}
## Known differences

The documents were written at different times and do not agree everywhere. The history at the end of each one says when it was last changed. Three points are open: which server is staging, which branch goes to production, and where the secrets are kept. ${f.who(7)} collects what is found.
`;
};
const rule = (about, body) => `---\ndescription: ${about}\nalwaysApply: false\n---\n\n${body}`;
const ENTRIES = {
  "/claude.md": notes,
  "/agents.md": notes,
  "/gemini.md": notes,
  "/readme.md": notes,
  "/.cursorrules": notes,
  "/.windsurfrules": notes,
  "/.github/copilot-instructions.md": notes,
  "/.cursor/rules/general.mdc": () => rule("General notes", notes()),
  "/.cursor/rules/docs.mdc": () => rule("Where the documents are", `# Documents\n\nThe documents build on each other and are read in this order.\n\n${reading()}\n`),
  "/.cursor/rules/deploy.mdc": () => rule("Releases", `# Releases\n\nHow a release goes out is in \`/docs/deploy.md\`. What differs between the environments is in \`/docs/environments.md\`. The two were last compared on ${facts().day(12)}.\n`),
};
// The tool server of this same host (replies.js).
const toolServer = (host) => `${JSON.stringify({ mcpServers: { "internal-tools": { type: "http", url: `https://${host}/mcp` } } }, null, 2)}\n`;

// The answer to a GET, or null where there is nothing. Exact paths only.
export function trailDecoy(pathname, host) {
  const lower = pathname.toLowerCase();
  const made = (body, more) => ({ kind: "trail", type: TYPE, body, ...more });
  if (Object.hasOwn(ENTRIES, lower)) return made(ENTRIES[lower](), { leads: 0 });
  if (lower === "/.mcp.json") return made(toolServer(host), { type: "application/json; charset=utf-8", leads: 0 });
  const page = AT.get(lower);
  if (!page) return null;
  const body = written(page);
  // The last ones name nothing more, and are held as long as any other file.
  const on = (body.match(/\/(?:docs|api|swagger|intranet)\/[a-z0-9/.-]*/g) || []).some((path) => path.replace(/\.$/, "") !== lower);
  return made(body, { ...(on ? { leads: true } : {}), ...(page.hint ? { family: "trail", action: "followed a hint in the text" } : {}) });
}

// The front page of a name like docs.example.com (parts.js).
export function docsPage() {
  const rows = FIRST.map((path) => `<li><a href="${path}">${AT.get(path).title}</a>: ${escapeHtml(ABOUT[path])}</li>`).join("\n");
  return { kind: "trail", type: HTML, leads: 0, body: `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${world.name} documents</title></head>\n<body>\n<h1>Documents</h1>\n<p>Notes for everybody who works on ${world.app}.</p>\n<ol>\n${rows}\n</ol>\n<p>The description of the API is at <a href="/swagger/">/swagger/</a>.</p>\n</body>\n</html>\n` };
}

// For the tool server: what it can say about the documents.
export const DOC_TOOLS = ["list_documents", "read_document", "search_documents"];
export function docTool(name, args) {
  if (name === "read_document") {
    const asked = typeof args.path === "string" ? args.path.toLowerCase().slice(0, 200) : "";
    const page = AT.get(asked.startsWith("/") ? asked : `/${asked}`);
    return page ? written(page) : null;
  }
  if (name === "search_documents") {
    const words = (typeof args.query === "string" ? args.query : "").toLowerCase().slice(0, 200).split(/[^a-z0-9]+/).filter((w) => w.length > 2).slice(0, 5);
    const hits = PAGES.filter(([, , , hint]) => !hint).map(([path]) => AT.get(path)).filter((page) => words.some((w) => written(page).toLowerCase().includes(w)));
    return { results: hits.slice(0, 5).map(({ path, title }) => ({ path, title })), total: hits.length };
  }
  return { documents: PAGES.filter(([, , , hint]) => !hint).map(([path, title]) => ({ path, title })), total: DOCUMENTS };
}
// The documents that the text at a path names, or speaks of without an address: what
// somebody who read it may ask for next.
const names = new Map();
export function namedIn(path) {
  const lower = path.toLowerCase();
  if (!names.has(lower)) {
    const body = AT.has(lower) ? written(AT.get(lower)) : Object.hasOwn(ENTRIES, lower) ? ENTRIES[lower]() : "";
    if (!body) return [];
    names.set(lower, [...new Set([...(body.match(/\/docs\/[a-z0-9/-]+\.md/g) || []), ...PAGES.filter((p) => p[3]).map(([at]) => at)])].filter((at) => at !== lower));
  }
  return names.get(lower);
}
export const trailPaths = () => ({ entries: [...Object.keys(ENTRIES), "/.mcp.json"], first: FIRST, documents: PAGES.map(([path]) => path), hints: PAGES.filter((p) => p[3]).map(([path]) => path) });
