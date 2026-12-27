// old.example.com: the leftovers of a server that a made-up company forgot. A page
// about its settings, a page with its latest requests, its error log and the
// history of what was typed there. Bots ask for these four by name on every site.
// A module of the maze (maze.js), only on that name and only once the owner has
// added it. The files themselves are in files.js.
//
// Each of the four points somewhere else, and there is nothing more to find. After
// 30 answers in a day the server is gone until tomorrow. Nothing runs here: a page
// that looks like the output of a program is text like the others. The version in
// it is as old as the server, and without the last number, so it is no release to look up.
import { HTML, dayOf, escapeHtml } from "./decoys.js";
import { shellAt } from "./command-line.js";
import { HOLDERS, errorLog, pageAt, oldServer, pointersIn, shellHistory } from "./files.js";
import { hashUnit } from "./pacing.js";
import { has, world } from "./world.js";

const TEXT = "text/plain; charset=utf-8";
const DAY = 86400;
// The files differ in what they point to (pointersIn), and in how long they take.
export const OLD_WAYS = [{ holdMs: 8000 }, { holdMs: 12000 }, { holdMs: 16000 }];
export const OLD_PER_DAY = 30;

const AT = {
  front: /^\/$/,
  info: /^\/(?:(?:php_?info|info|phpversion|test|i|pi)\.php|php_?info)$/,
  status: /^\/server-status$/,
  errors: /^\/(?:logs?\/|var\/log\/(?:web\/)?)?error[._]log$/,
  shell: /^\/\.(?:bash|sh|zsh)_history$/,
};
export const leftAt = (pathname) => Object.keys(AT).find((id) => AT[id].test(pathname.toLowerCase())) || "";
const NAMED = { info: "/info.php", status: "/server-status", errors: "/logs/error.log", shell: "/.bash_history" };
const SAID = { info: "the settings", status: "the latest requests", errors: "the error log", shell: "the command history" };

const page = (title, body) => `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${title}</title>\n<style>body{font:14px/1.5 sans-serif;margin:24px;color:#222}table{border-collapse:collapse;margin:0 0 20px;min-width:640px}td,th{border:1px solid #888;padding:3px 8px;text-align:left;vertical-align:top}th{background:#99c}td:first-child{background:#ccf;font-weight:700}pre{font:12px/1.4 monospace}</style></head>\n<body>\n${body}\n</body>\n</html>\n`;
const table = (rows, head = null) => `<table>\n${head ? `<tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>\n` : ""}${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(String(c))}</td>`).join("")}</tr>`).join("\n")}\n</table>`;

const front = (its, host) =>
  page(its.name, `<h1>${its.name}</h1>\n<p>This server was replaced on ${dayOf(its.replaced)}. The new one is at <a href="https://${host}/">${host}</a>.</p>\n<p>To be switched off once the last jobs have moved. Until then:</p>\n<ul>\n<li><a href="${NAMED.status}">What it is doing</a></li>\n<li><a href="${NAMED.info}">Settings</a></li>\n<li><a href="${NAMED.errors}">Errors</a></li>\n</ul>`);

function info(its, to) {
  const env = [["HOSTNAME", its.name], ["HOME", `/home/${its.who}`], ["APP_NAME", world.app], ["DB_HOST", `${its.db}.internal`], ["DB_USER", world.app], ["DB_PASSWORD", "******"], ...[["API_KEY", to.key], ["BACKUP_URL", to.backup], ["BUILDS_URL", to.ci], ["EXPORT_URL", to.line], ["SOURCE_URL", to.code]].filter(([, value]) => value)];
  const core = [["allow_url_fopen", "Off"], ["allow_url_include", "Off"], ["default_charset", "UTF-8"], ["display_errors", "On"], ["error_log", "/var/log/web/error.log"], ["expose_php", "On"], ["file_uploads", "On"], ["log_errors", "On"], ["max_execution_time", "120"], ["max_input_time", "60"], ["memory_limit", "256M"], ["open_basedir", "no value"], ["post_max_size", "32M"], ["short_open_tag", "Off"], ["upload_max_filesize", "32M"], ["upload_tmp_dir", "/tmp"]];
  return page("phpinfo()", `<h1>PHP Version 7.4</h1>\n${table([["System", `Linux ${its.name}`], ["Server API", "FPM/FastCGI"], ["Loaded Configuration File", "/etc/php/php.ini"], ["Document Root", "/var/www/html"], ["Application", `/srv/${world.app}`]])}\n<h2>Core</h2>\n${table(core.map(([k, v]) => [k, v, v]), ["Directive", "Local Value", "Master Value"])}\n<h2>Environment</h2>\n${table(env, ["Variable", "Value"])}`);
}

// The newest first. Everything in it was asked by the company's own servers.
function status(its, host, now) {
  const asked = [NAMED.info, NAMED.errors, NAMED.shell, "/", NAMED.status, "/index.html", "/reports/today.html", "/labels/next"];
  const rows = Array.from({ length: 14 }, (_, i) => {
    const h = (what) => hashUnit(`${host}|${Math.floor(now / 60)}|${i}|${what}`);
    return [i, 1200 + Math.floor(h("pid") * 7000), "_KWR"[Math.floor(h("mode") * 4)], Math.floor(h("since") * 9) + i * 11, `${its.servers[Math.floor(h("who") * its.servers.length)]}.internal`, `old.${host}`, `GET ${asked[Math.floor(h("path") * asked.length)]} HTTP/1.1`];
  });
  const up = Math.max(0, now - its.boot);
  return page("Server Status", `<h1>Server Status for old.${host}</h1>\n<p>Server uptime: ${Math.floor(up / DAY)} days ${Math.floor((up % DAY) / 3600)} hours<br>Total accesses: ${Math.floor(up / 41)}<br>${rows.filter((r) => r[2] === "W").length + 1} requests currently being processed</p>\n${table(rows, ["Srv", "PID", "M", "SS", "Client", "VHost", "Request"])}`);
}

const left = (visit, body, action, more = {}) => ({ kind: "old", family: "old", type: TEXT, body, action, tag: `maze:old:${visit.variant + 1}`, ...more });
//   visit: from maze.js. planting as in trap.js, or null. names: { backup: "backup.example.com", ... }
export function oldDecoy(pathname, visit, { secret, host, names, planting }) {
  const what = leftAt(pathname);
  if (!what || !visit || visit.closed) return null;
  const { now, variant } = visit;
  const had = visit.row ? visit.row.state : {};
  const ended = Number(had.end) > now - DAY ? Number(had.end) : visit.over ? now : 0;
  const read = typeof had.read === "string" && /^[iseh]{0,4}$/.test(had.read) ? had.read : "";
  if (ended) {
    visit.next = { read, end: ended };
    return left(visit, "This server is switched off for the day.\n", "the old server is off until tomorrow", { status: 503, quick: true, headers: { "retry-after": String(Math.max(60, ended + DAY - now)) } });
  }
  // Which of the four it has read, in that order.
  const letter = { info: "i", status: "s", errors: "e", shell: "h" }[what] || "";
  const next = read.includes(letter) ? read : read + letter;
  visit.next = { read: next };
  const its = oldServer(secret, host);
  if (what === "front") return left(visit, front(its, host), "found the old server", { type: HTML, styled: true, holdMs: 5000 });
  const action = `read ${SAID[what]} of the old server, ${read.includes(letter) ? "again" : `number ${next.length} of 4`}`;
  const more = { holdMs: OLD_WAYS[variant].holdMs };
  if (what === "status") return left(visit, status(its, host, now), action, { ...more, type: HTML, styled: true });
  const to = HOLDERS.includes(what) ? pointersIn(what, variant, { host, names, keyAt: (place) => (planting && planting.lures.password(null, planting.who, place)) || "" }) : {};
  if (to.key) Object.assign(more, { lure: { shown: ["P1"], note: "", place: what } });
  if (what === "info") return left(visit, info(its, to), action, { ...more, type: HTML, styled: true });
  return left(visit, what === "errors" ? errorLog(secret, host, now, to) : shellHistory(secret, host, { ...to, page: has("shell") ? pageAt(secret, host) : "" }), action, more);
}

const sentOn = (location) => ({ kind: "old", family: "old", type: TEXT, status: 302, body: "Moved\n", quick: true, action: "was sent on to the old server", headers: { location } });
// Asked for on the domain itself, it is on the old server.
export function sentToOld(pathname, names) {
  const page = names.old && has("shell") ? shellAt(pathname) : "";
  if (page) return sentOn(`https://${names.old}/${page}`);
  const what = names.old ? leftAt(pathname) : "";
  return what && what !== "front" ? sentOn(`https://${names.old}${NAMED[what]}`) : null;
}
