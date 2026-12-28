// Two more names of a made-up company (parts.js): backup.example.com, where its
// nightly copies lie, and ci.example.com, with its builds. Only where the whole
// company is made up and the owner added the name (sites-list.js).
//
// A backup has to be fetched first, which takes some ten minutes of coming back
// (jobs.js). What is there in the end is a small sample and says so: the large file
// that the listing speaks of is never sent and does not exist. The builds can be
// seen by anybody, and their logs by whoever signed in (signin.js). Both end.
//
// The build page is the company's own and looks like no program that is sold for it.
// The rules at the top of decoys.js hold here too.
import { HTML, dayOf, escapeHtml } from "./decoys.js";
import { hmac, utf8 } from "./hmac.js";
import { hashUnit } from "./pacing.js";
import { jobAt, startJob } from "./jobs.js";
import { commitLog, deployToken, repositoryPath } from "./repository.js";
import { HTML_ANSWER, nightLogin, passOf, staffPage } from "./signin.js";
import { copyMinutes } from "./trail.js";
import { waitOf } from "./waits.js";
import { has, numbers, serverFor, world } from "./world.js";

const DAY = 86400;
const TEXT = "text/plain; charset=utf-8";
const seeded = (secret, said) => numbers(hmac(secret, utf8(`store|${said}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
// The line that Claude wrote for one of the two lists, in a paragraph, or nothing (places.js).
const inOne = (line) => (line ? `\n<p>${escapeHtml(line)}</p>` : "");
const clockOf = (seconds) => new Date(seconds * 1000).toISOString().slice(11, 19);

const COPY = "[a-z]{2,12}-\\d{4}-\\d{2}-\\d{2}\\.sql\\.gz";
const AT_BACKUP = new RegExp(`^/(?:(${COPY})|fetch/(${COPY})/([0-9a-f]{20}))$`);
const ON_MAIN = new RegExp(`^/backup(?:/(${COPY})?)?$`);
const BUILD = /^\/builds(?:\/([1-9]\d{0,6}))?\/?$/;
// What the programs that are sold for it have, and this has not.
const NOT_HERE = /^\/(?:console|script|scripttext|computer|manage|jenkins|hudson|teamcity|asynchpeople|users\/sign_in|jnlpjars|cli|job|view|login\.html)(?:\/.{0,200})?$/;
export const isStore = (pathname) => AT_BACKUP.test(pathname) || ON_MAIN.test(pathname) || BUILD.test(pathname) || NOT_HERE.test(pathname.toLowerCase());

const store = (body, action, more = {}) => ({ kind: "store", type: TEXT, family: "backups", action, body, ...more });
const moved = (kind, family, where, action) => ({ kind, type: TEXT, family, status: 302, body: "Moved\n", quick: true, action, headers: { location: where } });

// ---- the backups --------------------------------------------------------------------------

// One for each night of the last week, and before that one for each Sunday.
function copies(secret, host, now) {
  const n = seeded(secret, `copies|${host}`);
  const today = Math.floor(now / 1000 / DAY) * DAY;
  // Begun at three, and as long in the making as the documents say. The two numbers only keep
  // the place of the others.
  n.between(1, 4), n.between(1, 58);
  const at = 3 * 3600 + 60 * copyMinutes();
  const nights = Array.from({ length: 7 }, (_, i) => today - i * DAY);
  // The first of January 1970 was a Thursday.
  let sunday = nights.at(-1) - DAY;
  while ((sunday / DAY + 4) % 7) sunday -= DAY;
  const weeks = Array.from({ length: n.between(3, 7) }, (_, i) => sunday - 7 * i * DAY);
  const base = n.between(380, 760);
  // Today's is there once its hour has passed.
  return [...nights, ...weeks].filter((day) => day + at < now / 1000).map((day) => {
    const name = `${world.app}-${dayOf(day)}.sql.gz`;
    // It grows by a little every day, and is never quite what it was.
    const size = Math.round((base + (day / DAY - 20000) / 40 + 6 * hashUnit(`${host}|${name}`)) * 1048576);
    return { name, day, at: day + at + Math.floor(600 * hashUnit(`${name}|${host}`)), size };
  });
}

const listed = (all, line) => {
  const rows = [...all].sort((a, b) => a.day - b.day).map((c) => `<a href="/${c.name}">${c.name}</a>${" ".repeat(40 - c.name.length)}${dayOf(c.at)} ${clockOf(c.at).slice(0, 5)}  ${String(c.size).padStart(12)}`);
  return `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Backups</title></head>\n<body>\n<h1>Backups</h1>\n<pre>\n${rows.join("\n")}\n</pre>\n<p>${all.length} files. They are kept in cold storage, so fetching one takes a while.</p>${inOne(line)}${has("circle") && has("api") ? `\n<p>What is not in them is in the <a href="/backup/key-notes.txt">notes</a>.</p>` : ""}\n</body>\n</html>\n`;
};

// The first rows of a table that nobody has, with one login in them.
const JOBS = ["export of the customers", "invoices of the day", "totals of the month", "clearing of old sessions", "copy of the shared files", "check of the disks", "mail to late payers", "import of the price list"];
function sample(copy, { secret, host, tag }) {
  const n = seeded(secret, `sample|${host}|${copy.name}`);
  const login = nightLogin(secret, host, tag, "backup");
  const with_ = n.between(60, 140);
  const rows = Array.from({ length: 200 }, (_, i) => {
    const day = copy.day - (200 - i) * 8 * 3600;
    const note = i === with_ ? `runs as ${login.name} with ${login.password} since the change` : n.next(9) ? "" : n.one(["took longer than usual", "started by hand", "second try", `asked by ${n.one(world.staff)[0]}`]);
    return [i + 1, dayOf(day), clockOf(day + n.between(0, 1700)), n.one(JOBS), n.one(world.servers)[0], n.next(14) ? "done" : "failed", note].join("\t");
  });
  return `Restore sample of ${copy.name}\nTable night_jobs, first 200 rows. The whole copy is only put back on a server.\n\nid\tday\ttime\tjob\tserver\tstate\tnote\n${rows.join("\n")}\n`;
}

function backupDecoy(request, pathname, ctx) {
  const { secret, host, now } = ctx;
  if (pathname === "/") return store(listed(copies(secret, host, now), ctx.line), "opened the list of backups", { type: HTML, leads: true, trial: { part: "backup", shows: ["line"] } });
  const m = AT_BACKUP.exec(pathname);
  if (!m) return null;
  const copy = copies(secret, host, now).find((c) => c.name === (m[1] || m[2]));
  if (!copy) return store("Not found\n", "asked for a backup that is not there", { status: 404, quick: true });
  const its = `${host}|backup|${copy.name}`;
  const look = request.method === "HEAD";
  if (m[1]) {
    // One for each visitor and each file at a time.
    const { job, again } = startJob({ secret, host: its, key: ctx.ip, now, look });
    return store(`${copy.name} is being fetched from cold storage.\nLook again in ${waitOf("job")} seconds: /fetch/${copy.name}/${job}\n`, again ? "asked for the same backup again" : "asked for a backup", { status: 302, quick: true, headers: { location: `/fetch/${copy.name}/${job}`, "retry-after": String(waitOf("job")) } });
  }
  const at = jobAt(m[3], { secret, host: its, now, look });
  if (!at) return store("Not found\n", "asked for a backup that is not there", { status: 404, quick: true });
  if (at.state === "gone") return moved("store", "backups", `/${copy.name}`, "came for an old backup");
  if (at.state === "done") return store(sample(copy, ctx), "waited for a backup to the end", { long: true, plants: "backup" });
  const early = at.state === "early";
  return store(`${copy.name} is being fetched from cold storage${early ? "" : `, ${at.progress} of 100 done`}.\nLook again in ${at.wait} seconds.\n`, early ? "did not wait for its backup" : `backup at ${at.progress} of 100`, { status: early ? 429 : 202, quick: true, headers: { "retry-after": String(at.wait) } });
}

// ---- the builds -----------------------------------------------------------------------------

const MOST_BUILDS = 20;
// Every commit of the repository was built once, and some of them twice: it failed first.
function builds(secret, host) {
  const n = seeded(secret, `builds|${host}`);
  // What came later is drawn last, so that the builds before it keep their numbers. The
  // oldest then leaves the list, but not its address.
  const log = commitLog(secret, host);
  const last = log.filter((commit) => !commit.later).slice(-MOST_BUILDS + 1);
  const twice = new Set(n.some(last.map((_, i) => i).slice(1), Math.max(1, MOST_BUILDS - last.length)));
  let no = n.between(140, 900);
  const both = [...last, ...log.filter((commit) => commit.later)];
  return both.flatMap((commit, i) => (twice.has(i) ? [false, true] : [true]).map((passed, second) => ({ no: no++, ...commit, passed, at: commit.at + 60 * n.between(2, 9) + second * 1900, took: n.between(70, 340) })));
}

const built = (body, action, more = {}) => ({ ...HTML_ANSWER, kind: "builds", family: "builds", action, body, ...more });
function overview(all, line) {
  const rows = all.slice(-MOST_BUILDS).reverse().map((b) => `<tr><td><a href="/builds/${b.no}">${b.no}</a></td><td>main</td><td>${b.who}</td><td>${dayOf(b.at)} ${clockOf(b.at).slice(0, 5)}</td><td>${b.passed ? "passed" : '<span class="bad">failed</span>'}</td></tr>`);
  return staffPage("Builds", `<h2>Builds</h2>\n<table>\n<tr><th>Build</th><th>Branch</th><th>By</th><th>When</th><th>Result</th></tr>\n${rows.join("\n")}\n</table>\n<p>The log of a build is shown after <a href="/login">signing in</a>.</p>${inOne(line)}`, true);
}

// What a build wrote, a few hundred lines. The newest one that failed was started with
// all its settings printed, the way a careless script does.
function logOf(build, all, { secret, host, tag }) {
  const n = seeded(secret, `log|${host}|${build.no}`);
  const app = world.app;
  const told = !build.passed && build === all.filter((b) => !b.passed).at(-1);
  const count = n.between(300, 900);
  const server = serverFor("builds");
  const parts = ["orders", "invoices", "customers", "dates", "pages", "export", "access", "templates"];
  const steps = [
    () => `test ${n.one(parts)}, case ${n.between(1, 400)}: ok, ${n.between(1, 90)} ms`,
    () => `test ${n.one(parts)}, case ${n.between(1, 400)}: ok, ${n.between(1, 90)} ms`,
    () => `read ${n.one(parts)}, ${n.between(200, 9000)} bytes`,
    () => `packed ${n.one(parts)} into layer ${n.between(1, 6)}, ${n.between(2, 900)} kB`,
    () => `waited ${n.between(1, 40)} ms for ${n.one(world.servers)[0]}`,
  ];
  const lines = [`build ${build.no} of ${app}, started for ${build.who}`, `on ${server}, branch main`, `fetching https://${host}${repositoryPath()}`, `commit: ${build.said}`];
  while (lines.length < count - 3) lines.push(n.one(steps)());
  if (told) lines.splice(Math.round(count * 0.66), 0, "step release, with these settings:", `  BRANCH=main`, `  TARGET=${world.servers[0][0]}`, `  DEPLOY_TOKEN=${deployToken(secret, host, tag, "log")}`, `  SOURCE=https://${host}${repositoryPath()}`, `  KEEP=${n.between(2, 9)}`);
  lines.push(...(build.passed ? [`image ${app}:${build.no} is ready`, `build ${build.no} passed after ${build.took} seconds`] : [`step ${n.one(["tests", "release", "packing"])} ended with ${n.between(1, 3)}`, `build ${build.no} failed after ${build.took} seconds`]));
  return { told, body: `${lines.map((line, i) => `${clockOf(build.at + Math.floor((i * build.took) / lines.length))} ${app}#${build.no} ${line}`).join("\n")}\n` };
}

function buildDecoy(request, pathname, ctx) {
  const m = BUILD.exec(pathname);
  if (pathname !== "/" && !m) return NOT_HERE.test(pathname.toLowerCase()) ? { kind: "builds", type: TEXT, family: "builds", status: 404, body: "Not found\n", quick: true, action: "looked for a well-known build server" } : null;
  if (!m || !m[1]) return built(overview(builds(ctx.secret, ctx.host), ctx.line), "opened the list of builds", { leads: true, trial: { part: "ci", shows: ["line"] } });
  if (!passOf(request, ctx.secret, ctx.host, Math.floor(ctx.now / 1000))) return moved("builds", "builds", "/login", "a build's log without signing in");
  const all = builds(ctx.secret, ctx.host);
  const build = all.find((b) => b.no === Number(m[1]));
  if (!build) return { kind: "builds", type: TEXT, family: "builds", status: 404, body: "Not found\n", quick: true, action: "asked for a build that is not there" };
  const { told, body } = logOf(build, all, ctx);
  return { kind: "builds", type: TEXT, family: "builds", long: true, body, action: told ? "took the log with the token" : "took the log of a build", ...(told ? { plants: "log" } : {}) };
}

// The answer to a GET, or null where there is nothing. `part` is the name it came to,
// `names` which of the two there are: { backup: "backup.example.com", ci: ... }. `line` is
// what Claude wrote for the list of that name, or "".
export function storeDecoy(request, pathname, { part, names, ...ctx }) {
  if (part === "backup") return backupDecoy(request, pathname, ctx);
  if (part === "ci") return buildDecoy(request, pathname, ctx);
  const m = names.backup && ON_MAIN.exec(pathname);
  return m ? moved("store", "backups", `https://${names.backup}/${m[1] || ""}`, "was sent on to the backups") : null;
}
