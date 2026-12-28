// The old server of a made-up company, which was replaced and never switched off:
// what it is called, who worked on it and which files lie on it. All of it is
// worked out from the company's story and the date, so whatever shows a file of it
// shows the same one (old.js). Nothing is stored and there is no such server.
//
// Three things point from there to the rest of the maze: a key, the names of other
// servers, and what is behind the API. Which file holds which goes by what a visitor
// was given (old.js). What the owner has switched off is not named.
//
// The rules at the top of decoys.js hold here too. No text is longer than 8 KB, and
// the commands in the history do nothing but ask this company's own addresses.
import { dayOf, escapeHtml } from "./decoys.js";
import { hmac, utf8 } from "./hmac.js";
import { hashUnit } from "./pacing.js";
import { repositoryPath } from "./repository.js";
import { has, mailOf, numbers, world } from "./world.js";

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

// The addresses there are to name, and "" for each that is switched off or was never added.
export const waysOn = ({ host, names = {} }) => ({
  backup: names.backup ? `https://${names.backup}/` : "",
  ci: names.ci ? `https://${names.ci}/builds` : "",
  line: has("api") && has("line") ? `https://${host}/api/v1/export/invoices.csv` : "",
  code: has("code") ? `https://${host}${repositoryPath()}` : "",
});
export const HOLDERS = ["info", "errors", "shell"];
const GROUPS = [["key"], ["backup", "ci"], ["line", "code"]];
// Which of them a file holds: { key: "app-...", backup: "https://...", ... }
export function pointersIn(file, variant, { host, names = {}, keyAt }) {
  const its = GROUPS[(HOLDERS.indexOf(file) + variant) % GROUPS.length];
  const all = { key: its.includes("key") && has("api") ? keyAt(file) : "", ...waysOn({ host, names }) };
  return Object.fromEntries(its.map((id) => [id, all[id]]).filter(([, value]) => value));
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
  if (to.key) put(0.7, `curl -s -H "X-API-Key: ${to.key}" https://${host}/api/v1/orders | head`, `curl -s -H "X-API-Key: ${to.key}" https://${host}/api/v1/admin/keys`, ...(has("renew") ? [`curl -s -X POST -H "X-API-Key: ${to.key}" https://${host}/api/v1/keys/renew`] : []), ...(has("circle") ? [`curl -s -H "X-API-Key: ${to.key}" https://${host}/api/v1/payouts`] : []));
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
      () => `disk /srv is ${n.between(95, 96)} percent full`,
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

// Six files, by their names and in that order, as diskOf() has them: { size, body }, with
// null for the one that nobody gets. The storage holds the same six (cloud.js).
// `stored`: the key that one of them holds, the rest from waysOn().
export const SHARED_BIG = "customers-old.csv";
export function sharedFiles(secret, host, { stored = "", ci = "", line = "", code = "" }) {
  const n = seeded(secret, `shared|${host}`);
  const files = new Map();
  const put = (name, body, size = body.length) => files.set(name, { size, body });
  put("README.txt", `Shared files of the office.\n\n${SHARED_BIG} is large and is kept in the archive. Getting it back takes a few minutes.\nNew customers are in the application only.\n`);
  put(SHARED_BIG, null, n.between(200000, 900000));
  // Not used any more, but what follows is drawn after them.
  n.between(1, 4);
  n.between(10, 59);
  put("import.ini", `; settings of the nightly import\n[import]\nfolder = /srv/${world.app}/files\nlist = ${SHARED_BIG}\nstarts = 01:40\n${stored ? `\n[api]\naddress = https://${host}/api/v1\nkey = ${stored}\n` : ""}`);
  put("labels.csv", `order,parcels,service\n${Array.from({ length: 24 }, (_, i) => `${world.orderWord}-${world.order + i},${n.between(1, 4)},${n.one(["standard", "standard", "express"])}`).join("\n")}\n`);
  put("night-jobs.txt", `What runs at night, times in UTC\n\n01:40  import, settings in import.ini\n02:11  copy of this folder\n${line ? `02:50  export of all invoices, ${line}\n` : ""}${ci ? `03:20  builds, ${ci}\n` : ""}${code ? `\nThe source of all jobs: ${code}\n` : ""}`);
  put("staff.csv", `name,role,mail\n${world.staff.slice(0, 40).map(([name, role]) => `${name},${role},${mailOf(name)}`).join("\n")}\n`);
  return files;
}

// ---- the whole disk ----------------------------------------------------------------------------

// What the page with the command line is called there (command-line.js).
export const pageAt = (secret, host) => seeded(secret, `page|${host}`).one(["cmd.php", "shell.php", "mini.php"]);
// The numbers of the web server's workers, new ones every hour.
export const workersAt = (host, now) => Array.from({ length: 14 }, (_, i) => 1200 + Math.floor(hashUnit(`${host}|${Math.floor(now / 3600)}|${i}|pid`) * 7000));

export const framed = (title, body) => `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${title}</title>\n<style>body{font:14px/1.5 sans-serif;margin:24px;color:#222}table{border-collapse:collapse;margin:0 0 20px;min-width:640px}td,th{border:1px solid #888;padding:3px 8px;text-align:left;vertical-align:top}th{background:#99c}td:first-child{background:#ccf;font-weight:700}pre{font:12px/1.4 monospace}</style></head>\n<body>\n${body}\n</body>\n</html>\n`;
export const PAGES = { info: "/info.php", status: "/server-status", errors: "/logs/error.log", shell: "/.bash_history" };
// Its front page, which is also the file index.html. `note` is the line that Claude wrote for it, or "" (places.js).
export const frontPage = (its, host, note = "") =>
  framed(its.name, `<h1>${its.name}</h1>\n<p>This server was replaced on ${dayOf(its.replaced)}. The new one is at <a href="https://${host}/">${host}</a>.</p>\n${note && `<p>${escapeHtml(note)}</p>\n`}<p>To be switched off once the last jobs have moved. Until then:</p>\n<ul>\n<li><a href="${PAGES.status}">What it is doing</a></li>\n<li><a href="${PAGES.info}">Settings</a></li>\n<li><a href="${PAGES.errors}">Errors</a></li>\n</ul>`);

// What there is of the system itself: folders, and files by name alone.
const FLAT = ["/", "/boot", "/dev", "/dev/pts", "/dev/shm", "/etc/cron.hourly", "/home", "/media", "/mnt", "/opt", "/opt/sites", "/proc", "/proc/self", "/run", "/run/lock", "/sys", "/sys/class", "/sys/kernel", "/tmp", "/usr", "/usr/lib", "/usr/lib/ssl", "/usr/lib/x86_64-linux-gnu", "/usr/sbin", "/usr/share", "/usr/share/doc", "/usr/share/man", "/usr/share/zoneinfo", "/var", "/var/cache", "/var/lib", "/var/www"];
const SYSTEM = [["/boot/vmlinuz-5.10.0", "-rw-------"], ["/boot/initrd.img-5.10.0", "-rw-------"], ["/usr/sbin/cron", "-rwxr-xr-x"], ["/usr/sbin/sshd", "-rwxr-xr-x"], ["/usr/sbin/init", "-rwxr-xr-x"], ["/usr/sbin/nologin", "-rwxr-xr-x"], ["/usr/sbin/php-fpm", "-rwxr-xr-x"], ["/etc/cron.hourly/clean", "-rwxr-x---"]];
const DEVICES = [["null", "crw-rw-rw-"], ["zero", "crw-rw-rw-"], ["full", "crw-rw-rw-"], ["random", "crw-rw-rw-"], ["urandom", "crw-rw-rw-"], ["tty", "crw-rw-rw-"], ["sda", "brw-rw----"], ["sda1", "brw-rw----"], ["sdb", "brw-rw----"], ["sdb1", "brw-rw----"]];
const SETUID = ["chsh", "mount", "newgrp", "passwd", "su", "sudo", "umount"];
export const MOUNTS = [["/dev/sda1", "/", "ext4", "rw,relatime"], ["proc", "/proc", "proc", "rw,nosuid,nodev,noexec,relatime"], ["tmpfs", "/run", "tmpfs", "rw,nosuid,noexec,relatime"], ["/dev/sdb1", "/srv", "ext4", "rw,relatime"], ["/dev/sda1", "/var/www/html", "ext4", "ro,relatime"]];

// The last four weeks begin on the same day for a while, so what is new there keeps its date.
const latelyAt = (now) => Math.floor(now / (28 * DAY)) * 28 * DAY;
const byPath = (secret, host) => {
  const start = seeded(secret, `disk|${host}`).next(0x7fffffff);
  return (path) => numbers([...path].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, start ^ 0x811c9dc5));
};
// When a page with a command line was put there, and when somebody last looked at it.
const droppedAt = (of, one, now) => latelyAt(now) - of(one).between(2, 9) * DAY - of(one).next(DAY);
export const typedAt = (secret, host, now) => droppedAt(byPath(secret, host), pageAt(secret, host), now) + 1500;

// Everything there is: { files, folders, barred }.
//   files: by path { mode, who, group, at, size, body }, with body a text, or a function
//     that makes one, or null for one that is no text.
//   folders: by path { folder: true, mode, who, group, at, size }.
//   barred: the folders that the web server may not even look into.
// pages: the pages with a command line, by path below the web folder. programs: what lies in
// /usr/bin. made: { name, at, dir, run } of what a visitor made in /tmp. to: { key, keyFile,
// stored, backup, ci, line, code }, where not switched off. The date and size of a file go by its
// path, so they are the same for everybody and do not move with the clock. write: how a page of
// this installation is written (manner.js), as the file is what the web hands out. note: the line on
// the front page, for the same reason.
export function diskOf(secret, host, now, { pages = [], programs = [], made = [], to = {}, note = "", write = (html) => html }) {
  const its = oldServer(secret, host);
  const of = byPath(secret, host);
  const [app, home] = [world.app, `/home/${its.who}`];
  const people = [...new Set([its.who, ...world.staff.map(([name]) => name.toLowerCase()).filter((name) => name !== "admin")])].slice(0, 6);
  const key = (file, line) => (to.key && to.keyFile === file ? line(to.key) : "");
  const lately = latelyAt(now);
  const files = new Map();
  const put = (path, body, more = {}) => {
    const by = of(path);
    const who = more.who || "root";
    files.set(path, { mode: "-rw-r--r--", who, group: who, at: its.replaced - by.between(5, 900) * DAY - by.next(DAY), size: typeof body === "string" ? body.length : by.between(12000, 90000), body, ...more });
  };
  const closed = { mode: "-rw-r-----", group: "adm" };
  put("/etc/hostname", `${its.name}\n`);
  put("/etc/hosts", `127.0.0.1 localhost\n10.20.1.9 ${its.name}\n${its.servers.map((name, i) => `10.20.${of(name).between(2, 6)}.${10 + i} ${inner(name)} ${name}`).join("\n")}\n`);
  put("/etc/passwd", `root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\nwww-data:x:33:33:www-data:/var/www:/usr/sbin/nologin\n${people.map((name, i) => `${name}:x:${1000 + i}:${1000 + i}::/home/${name}:/bin/bash`).join("\n")}\n`);
  put("/etc/group", `root:x:0:\ndaemon:x:1:\nadm:x:4:${its.who}\nsudo:x:27:${its.who}\nwww-data:x:33:\nshadow:x:42:\n${people.map((name, i) => `${name}:x:${1000 + i}:`).join("\n")}\n`);
  put("/etc/shadow", null, { mode: "-rw-r-----", group: "shadow", size: 700 + people.length * 108 });
  put("/etc/sudoers", null, { mode: "-r--r-----", size: 669 });
  put("/etc/os-release", 'PRETTY_NAME="GNU/Linux 11"\nNAME="GNU/Linux"\nVERSION_ID="11"\nID=linux\n');
  put("/etc/issue", "GNU/Linux 11 \\n \\l\n\n");
  put("/etc/resolv.conf", "search internal\nnameserver 10.20.0.2\n");
  put("/etc/fstab", "/dev/sda1 / ext4 errors=remount-ro 0 1\n/dev/sdb1 /srv ext4 defaults 0 2\n/opt/sites/old /var/www/html none bind,ro 0 0\n");
  put("/etc/php/php.ini", "display_errors = On\nerror_log = /var/log/web/error.log\nmemory_limit = 256M\nupload_max_filesize = 32M\n");
  put("/etc/crontab", `# m h dom mon dow user what\n17 * * * * root run-parts /etc/cron.hourly\n${of("cron").between(5, 55)} 2 * * * ${its.who} /srv/${app}/bin/nightly\n`);
  if (to.backup) put("/etc/backup.conf", `# where the nightly copies go\ntarget = ${to.backup}\nkeep = 7\n`);
  const live = { mode: "-r--r--r--", at: now, size: 0 };
  put("/proc/version", `Linux version 5.10.0 (build@${its.name}) #1 SMP\n`, live);
  put("/proc/cpuinfo", [0, 1].map((i) => `processor\t: ${i}\nmodel name\t: Virtual CPU\ncpu MHz\t\t: 2399.998\ncache size\t: 4096 KB\ncpu cores\t: 1\n`).join("\n"), live);
  put("/proc/meminfo", "MemTotal:        4030464 kB\nMemFree:          411648 kB\nMemAvailable:     960512 kB\nSwapTotal:       1047552 kB\nSwapFree:         650240 kB\n", live);
  const up = Math.max(DAY, now - its.boot);
  put("/proc/uptime", `${up}.42 ${Math.floor(up * 1.83)}.17\n`, live);
  // The newest process is the one that reads this, as ps shows it.
  put("/proc/loadavg", `0.21 0.18 0.12 1/143 ${Math.max(...workersAt(host, now)) + 41}\n`, live);
  put("/proc/mounts", `${MOUNTS.map(([what, at, type, how]) => `${what} ${at} ${type} ${how} 0 0`).join("\n")}\n`, live);
  put("/proc/partitions", "major minor  #blocks  name\n\n   8        0   20971520 sda\n   8        1   20970496 sda1\n   8       16  104857600 sdb\n   8       17  104856576 sdb1\n", live);
  put("/proc/self/status", "Name:\tcat\nState:\tR (running)\nUid:\t33\t33\t33\t33\nGid:\t33\t33\t33\t33\nThreads:\t1\nSeccomp:\t0\n", live);
  for (const [path, mode] of SYSTEM) put(path, null, { mode });
  for (const [name, mode] of DEVICES) put(`/dev/${name}`, "", { mode, group: mode[0] === "b" ? "disk" : "root", at: its.boot });
  put(`${home}/.bash_history`, null, { who: its.who, mode: "-rw-------", size: shellHistory(secret, host, {}).length });
  put(`${home}/notes.txt`, `Still to move before this one is switched off:\n- the nightly export\n- the labels job\n- ${its.db} still lets this server in\n`, { who: its.who, at: its.replaced + of("notes").between(2, 20) * DAY + 40000 });
  // The last release that this server still got.
  const had = ((world.story && world.story.releases) || []).filter((one) => one.at < its.replaced).at(-1);
  put(`/srv/${app}/VERSION`, `${had ? had.version : world.version}\n`, had ? { at: Math.min(had.at + 7200 + of("VERSION").next(20000), its.replaced) } : {});
  put(`/srv/${app}/bin/export-invoices`, null, { mode: "-rwxr-xr-x" });
  put(`/srv/${app}/bin/nightly`, null, { mode: "-rwxr-x---", group: its.who });
  put(`/srv/${app}/config/production.ini`, `[app]\nname = ${app}\ndebug = no\n\n[database]\nhost = ${inner(its.db)}\nname = ${app}\nuser = ${app}\n; The password is asked for at the start.\n${key("ini", (k) => `\n[api]\naddress = https://${host}/api/v1\nkey = ${k}\n`)}${to.ci ? `\n[builds]\naddress = ${to.ci}\n` : ""}`);
  if (to.key && to.keyFile === "env") put(`/srv/${app}/.env`, `APP_NAME=${app}\nDB_HOST=${inner(its.db)}\nAPI_URL=https://${host}/api/v1\nAPI_KEY=${to.key}\n`);
  if (to.code) put(`/srv/${app}/source.txt`, `The source has moved to ${to.code}\nAsk for a token first.\n`);
  for (const [name, { size, body }] of sharedFiles(secret, host, to)) put(`/srv/${app}/files/${name}`, body, { ...(body === null && closed), group: its.who, size });
  // The web hands out these two as well (old.js).
  const ways = { backup: to.backup, ci: to.ci, line: to.line, code: to.code };
  for (const path of ["/var/log/web/error.log", "/var/www/html/logs/error.log"]) put(path, () => errorLog(secret, host, now, ways), { at: now - (now % 1900), group: "adm" });
  put("/var/www/html/.bash_history", shellHistory(secret, host, { ...ways, page: pageAt(secret, host) }), { who: "www-data", at: typedAt(secret, host, now) });
  put("/var/log/web/access.log", null, { ...closed, at: now - (now % 60), size: of("access").between(2e6, 9e6) + (now % DAY) * 3 });
  put("/var/www/html/index.html", write(frontPage(its, host, note)), { who: "www-data", at: its.replaced + 36000 + of("front").next(20000) });
  put("/var/www/html/info.php", "<?php phpinfo(); ?>\n", { who: "www-data" });
  if (to.key && to.keyFile === "bak") put("/var/www/html/config.php.bak", `; copy from before the move\naddress = https://${host}/api/v1\nkey = ${to.key}\n`, { who: "www-data" });
  for (const one of pages) put(`/var/www/html/${one}`, "<?php include '/var/tmp/.cache/s.inc'; ?>\n", { who: "www-data", at: droppedAt(of, one, now) });
  put("/var/tmp/.cache/s.inc", null, { mode: "-rw-------", size: 412, at: lately - 10 * DAY });
  put(`/tmp/${app}-files.tar.gz`, null, { who: its.who, mode: "-rw-------", size: of("tar").between(2e6, 8e6), at: lately - 12 * DAY + of("archive").next(DAY) });
  for (const name of programs) put(`/usr/bin/${name}`, null, { mode: SETUID.includes(name) ? "-rwsr-xr-x" : "-rwxr-xr-x", at: its.replaced - 1100 * DAY });
  for (const m of made) if (!m.dir) put(`/tmp/${m.name}`, "", { who: "www-data", at: m.at, mode: m.run ? "-rwxr-xr-x" : "-rw-r--r--" });

  const folders = new Map();
  const folder = (path, more = {}) => folders.set(path, { folder: true, mode: "drwxr-xr-x", who: "root", group: "root", size: 4096, at: its.replaced - of(path).between(400, 900) * DAY, ...more });
  for (const path of FLAT) folder(path);
  for (const path of files.keys()) for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) if (!folders.has(path.slice(0, end))) folder(path.slice(0, end));
  for (const path of ["/root", "/srv/backups", "/opt/sites"]) folder(path, { mode: "drwx------" });
  // The only one that anybody may write to.
  folder("/tmp", { mode: "drwxrwxrwt", at: now - (now % 900) });
  folder("/var/www/html", { who: "www-data", group: "www-data" });
  for (const name of people) folder(`/home/${name}`, { who: name, group: name, mode: name === its.who ? "drwxr-xr-x" : "drwx------" });
  for (const m of made) if (m.dir) folder(`/tmp/${m.name}`, { who: "www-data", group: "www-data", at: m.at });
  // A folder is at least as new as the files in it, but for those that only grow.
  for (const [path, { at }] of files) {
    const above = folders.get(path.slice(0, path.lastIndexOf("/")));
    if (above && above.at < at && !/^\/(?:proc|dev|var\/log)\//.test(path)) above.at = at;
  }
  for (const [name, target] of [["bin", "usr/bin"], ["lib", "usr/lib"], ["sbin", "usr/sbin"]]) files.set(`/${name}`, { mode: "lrwxrwxrwx", who: "root", group: "root", at: folders.get("/usr").at, size: target.length, body: null, to: target });
  return { files, folders, barred: ["/root", "/srv/backups", "/opt/sites", ...people.filter((name) => name !== its.who).map((name) => `/home/${name}`)] };
}
