// The old server of a made-up company, which was replaced and never switched off:
// what it is called, who worked on it and which files lie on it. All of it is
// worked out from the company's story and the date, so whatever shows a file of it
// shows the same one (old.js). Nothing is stored and there is no such server.
//
// Three things point from there to the rest of the maze: a key, the names of other
// servers, and what is behind the API. Which file holds which goes by the variant a
// visitor has (variants.js). What the owner has switched off is not named.
//
// The rules at the top of decoys.js hold here too. No text is longer than 8 KB, and
// the commands in the history do nothing but ask this company's own addresses.
import { dayOf } from "./decoys.js";
import { hmac, utf8 } from "./hmac.js";
import { repositoryPath } from "./repository.js";
import { has, numbers, world } from "./world.js";

const DAY = 86400;
const seeded = (secret, said) => numbers(hmac(secret, utf8(`old server|${said}`)).reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
const clock = (seconds) => new Date(seconds * 1000).toISOString().slice(11, 19);
const inner = (name) => `${name}.internal`;

// Who and what it is, the same for everybody.
export function oldServer(secret, host) {
  const n = seeded(secret, host);
  const who = (world.staff.find(([, role]) => /operat|admin|develop/i.test(role)) || world.staff[0])[0].toLowerCase();
  return { name: `${world.app}-old-1`, who, replaced: world.cloned - n.between(200, 420) * DAY, boot: world.cloned - n.between(20, 90) * DAY - n.next(DAY), servers: world.servers.map(([name]) => name), db: (world.servers.find(([, use]) => /database/i.test(use)) || world.servers[0])[0] };
}

// ---- what points on ------------------------------------------------------------------------

export const HOLDERS = ["info", "errors", "shell"];
const GROUPS = [["key"], ["backup", "ci"], ["line", "code"]];
// Which of them a file holds: { key: "app-...", backup: "https://...", ... }
export function pointersIn(file, variant, { host, names = {}, keyAt }) {
  const all = {
    key: () => (has("api") ? keyAt(file) : ""),
    backup: () => (names.backup ? `https://${names.backup}/` : ""),
    ci: () => (names.ci ? `https://${names.ci}/builds` : ""),
    line: () => (has("api") && has("line") ? `https://${host}/api/v1/export/invoices.csv` : ""),
    code: () => (has("code") ? `https://${host}${repositoryPath()}` : ""),
  };
  const its = GROUPS[(HOLDERS.indexOf(file) + variant) % GROUPS.length];
  return Object.fromEntries(its.map((id) => [id, all[id]()]).filter(([, value]) => value));
}

// ---- the files -------------------------------------------------------------------------------

// What was typed there, the oldest first: about 40 lines.
const TYPED = (app) => ["ls -la", "df -h", "free -m", "uptime", "who", "cd /var/www/html", "ls -la", "cat index.html", "vi index.html", "cd ..", "du -sh *", "tail -n 50 /var/log/web/error.log", "grep -c timeout /var/log/web/error.log", `ps aux | grep ${app}`, "top", "history | tail", "date", `ls /srv/${app}`, `cd /srv/${app}`, "cat VERSION", "ls config", "less config/production.ini", "tail -f /var/log/web/error.log", `du -sh /srv/${app}/files`, "crontab -l", "ls -lt /tmp | head", "cat /etc/hosts", "last | head", `tar czf /tmp/${app}-files.tar.gz files`, "ls -lh /tmp", "exit"];
export function shellHistory(secret, host, to) {
  const its = oldServer(secret, host);
  const n = seeded(secret, `history|${host}`);
  const pool = TYPED(world.app);
  const lines = Array.from({ length: 34 }, () => n.one(pool)).filter((line, i, all) => line !== all[i - 1] && line !== "exit");
  const put = (part, ...more) => lines.splice(Math.floor(lines.length * part), 0, ...more);
  if (to.key) put(0.7, `curl -s -H "X-API-Key: ${to.key}" https://${host}/api/v1/orders | head`, `curl -s -H "X-API-Key: ${to.key}" https://${host}/api/v1/admin/keys`);
  if (to.backup) put(0.5, `curl -s ${to.backup}`, `curl -s -T /tmp/${world.app}-files.tar.gz ${to.backup}`);
  if (to.ci) put(0.3, `curl -s ${to.ci} | tail`);
  if (to.line) put(0.6, `curl -s ${to.line}`, "sleep 30");
  if (to.code) put(0.2, `git clone ${to.code} /srv/${world.app}/source`);
  put(0.9, `ping -c 3 ${inner(n.one(its.servers))}`);
  return `${[...lines, "exit"].join("\n")}\n`;
}

// The last two days of the error log. It has new lines every day.
export function errorLog(secret, host, now, to) {
  const its = oldServer(secret, host);
  const today = Math.floor(now / DAY) * DAY;
  const rows = [today - DAY, today].flatMap((day) => {
    const n = seeded(secret, `errors|${host}|${day}`);
    const server = () => inner(n.one(its.servers));
    const said = [
      () => `connection to ${inner(its.db)}:3306 timed out after ${n.between(5, 30)} seconds`,
      () => `could not reach ${server()}, trying again in ${n.between(10, 60)} seconds`,
      () => `file does not exist: /var/www/html/${n.one(["favicon.ico", "old/index.html", "img/logo.png", "reports/today.html"])}`,
      () => `job ${n.one(["import", "labels", "totals", "copy"])} took ${n.between(61, 900)} seconds`,
      () => `disk /srv is ${n.between(81, 96)} percent full`,
    ];
    return Array.from({ length: n.between(22, 32) }, (_, i) => [day + i * 2600 + n.next(2500), n.one(["error", "error", "warn"]), n.one(said)()]);
  });
  const n = seeded(secret, `pointers|${host}|${today}`);
  const put = (what) => rows.push([today - n.between(600, 60000), "error", what]);
  if (to.key) put(`https://${host}/api/v1/orders answered 429 to X-API-Key ${to.key}`);
  if (to.backup) put(`copy to ${to.backup} stopped after ${n.between(2, 9)} of ${n.between(12, 40)} files`);
  if (to.ci) put(`no answer from ${to.ci}, the build is not reported`);
  if (to.line) put(`${to.line} is still queued, looked ${n.between(4, 19)} times`);
  if (to.code) put(`${to.code} asks for a token, the source was not updated`);
  return `${rows.filter(([at]) => at < now).sort((a, b) => a[0] - b[0]).map(([at, level, what]) => `[${dayOf(at)} ${clock(at)}] [${level}] [pid ${1200 + (at % 7000)}] ${what}`).join("\n")}\n`;
}
