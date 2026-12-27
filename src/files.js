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
  if (to.page) put(0.8, `cat /var/www/html/${to.page}`, `ls -la /var/www/html/${to.page}`);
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

// ---- the whole disk ----------------------------------------------------------------------------

// What the page with the command line is called there (command-line.js).
export const pageAt = (secret, host) => seeded(secret, `page|${host}`).one(["cmd.php", "shell.php", "mini.php"]);

// Every file there is, by its path: { size, at, who, body } with body a text, or a
// function that makes it, or null for one that is not shown. Folders are what the paths
// say. `page`: the name of the page it is seen through. `made`: names a visitor gave to
// files of its own. `to`: { key, keyFile, backup, ci, line, code }, where not switched off.
export function diskOf(secret, host, now, { page, made = [], to = {} }) {
  const its = oldServer(secret, host);
  const n = seeded(secret, `disk|${host}`);
  const [app, home] = [world.app, `/home/${its.who}`];
  const people = [...new Set(world.staff.map(([name]) => name.toLowerCase()).filter((name) => name !== "admin"))].slice(0, 6);
  const at = () => its.replaced - n.between(5, 900) * DAY - n.next(DAY);
  const key = (file, line) => (to.key && to.keyFile === file ? line(to.key) : "");
  const files = new Map();
  const put = (path, body, more = {}) => files.set(path, { who: "root", at: at(), size: typeof body === "string" ? body.length : n.between(900, 90000), body, ...more });
  put("/etc/hostname", `${its.name}\n`);
  put("/etc/hosts", `127.0.0.1 ${its.name}\n${its.servers.map((name, i) => `10.20.${n.between(1, 6)}.${10 + i} ${inner(name)} ${name}`).join("\n")}\n`);
  put("/etc/passwd", `root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\nwww-data:x:33:33:www-data:/var/www:/usr/sbin/nologin\n${people.map((name, i) => `${name}:x:${1000 + i}:${1000 + i}::/home/${name}:/bin/bash`).join("\n")}\n`);
  put("/etc/shadow", null);
  put("/etc/crontab", `# m h dom mon dow user what\n17 * * * * root run-parts /etc/cron.hourly\n${n.between(5, 55)} 2 * * * ${its.who} /srv/${app}/bin/nightly\n`);
  if (to.backup) put("/etc/backup.conf", `# where the nightly copies go\ntarget = ${to.backup}\nkeep = ${n.between(7, 30)}\n`);
  put(`${home}/.bash_history`, () => shellHistory(secret, host, {}), { who: its.who, size: 640 });
  put(`${home}/notes.txt`, `Still to move before this one is switched off:\n- the nightly export\n- the labels job\n- ${its.db} still lets this server in\n`, { who: its.who });
  put(`/srv/${app}/VERSION`, `${world.version}\n`);
  put(`/srv/${app}/bin/export-invoices`, null, { size: n.between(12000, 40000) });
  put(`/srv/${app}/bin/nightly`, null, { size: n.between(12000, 40000) });
  put(`/srv/${app}/config/production.ini`, `[app]\nname = ${app}\ndebug = no\n\n[database]\nhost = ${inner(its.db)}\nname = ${app}\nuser = ${app}\n; The password comes from the environment.\n${key("ini", (k) => `\n[api]\naddress = https://${host}/api/v1\nkey = ${k}\n`)}${to.ci ? `\n[builds]\naddress = ${to.ci}\n` : ""}`);
  if (to.key && to.keyFile === "env") put(`/srv/${app}/.env`, `APP_NAME=${app}\nDB_HOST=${inner(its.db)}\nDB_PASSWORD=\nAPI_URL=https://${host}/api/v1\nAPI_KEY=${to.key}\n`);
  if (to.code) put(`/srv/${app}/source.txt`, `The source has moved to ${to.code}\nAsk for a token first.\n`);
  put(`/srv/${app}/files/customers-old.csv`, null, { size: n.between(200000, 900000) });
  put(`/srv/${app}/files/labels.pdf`, null, { size: n.between(40000, 300000) });
  put("/var/log/web/error.log", () => errorLog(secret, host, now, {}), { at: now - (now % 1900), size: 4300 });
  put("/var/log/web/access.log", null, { at: now - (now % 60), size: n.between(2e6, 9e6) });
  put("/var/www/html/index.html", `<h1>${its.name}</h1>\n<p>This server was replaced on ${dayOf(its.replaced)}.</p>\n`, { who: "www-data" });
  put("/var/www/html/info.php", null, { who: "www-data", size: 21 });
  if (to.key && to.keyFile === "bak") put("/var/www/html/config.php.bak", `; copy from before the move\naddress = https://${host}/api/v1\nkey = ${to.key}\n`, { who: "www-data" });
  put(`/var/www/html/${page}`, null, { who: "www-data", size: 412, at: now - 6 * DAY - n.next(DAY) });
  put(`/tmp/${app}-files.tar.gz`, null, { who: its.who, size: n.between(2e6, 8e6), at: now - 9 * DAY });
  for (const name of made) put(`/tmp/${name}`, null, { who: "www-data", size: 0, at: now - 60 });
  return files;
}
