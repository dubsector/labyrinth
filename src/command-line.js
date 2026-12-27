// A page with one box for a command, on the forgotten server of a made-up company
// (old.js), as if somebody who got in earlier had left it there. Bots ask for such
// pages by name on every site. A module of the maze (maze.js) that is off until
// the owner asks for it, because a domain that has one may get listed as hacked.
//
// Nothing here runs anything. What was typed is taken apart as a text, its first word is
// looked up in a fixed table (ANSWERS), and what comes back is written from the made-up
// disk in files.js. No address in it is opened, looked up or repeated, and neither is
// any other word of it, but for the names a visitor gave to files of its own: letters,
// digits, dots and dashes, and only that visitor sees them again.
//
// After 40 commands the connection is reset, and the page is gone for a day.
import { HTML, dayOf, escapeHtml } from "./decoys.js";
import { diskOf, oldServer } from "./files.js";
import { repositoryPath } from "./repository.js";
import { has, world } from "./world.js";

const DAY = 86400;
export const SHELL_COMMANDS = 40;
// How long an answer takes, and which file the key lies in.
export const SHELL_WAYS = [{ holdMs: 2000, keyFile: "ini" }, { holdMs: 3000, keyFile: "env" }, { holdMs: 4000, keyFile: "bak" }];
const DOWNLOAD_MS = 8000;

// The names that such pages are known by, as bots ask for them.
const NAMES = /^\/(?:(?:uploads?|images?|tmp|files|assets|wp-content\/uploads|wp-content\/plugins|wp-includes)\/)?((?:cmd|shell|mini|wso\d{0,4}|alfa|alfa-rex|c99|r57|b374k|0byt3m1n1|mah|ioxi-o|lufix|goods|radio|lock360|gecko|gel|simple|tiny|sx|bs\d?|xx|x|1|about|ok|webshell|backdoor|sh|exec|command)\.php)$/;
export const shellAt = (pathname) => (NAMES.exec(pathname.toLowerCase()) || [])[1] || "";

// ---- taking apart what was typed ---------------------------------------------------------------

const FIELDS = ["cmd", "command", "c", "exec", "e", "x", "shell", "query", "q", "0", "1", "a", "p", "pass", "code"];
const MOST_TYPED = 1000;
const MOST_LINES = 6;
const CALLED = /\b(?:system|passthru|shell_exec|exec|popen)\s{0,3}\(\s{0,3}(["'])([^"']{1,400})\1/;
// The command in a request, or "".
export function typedIn(url, text = "") {
  for (const from of [url.searchParams, new URLSearchParams(text.length <= 8192 && text.includes("=") ? text : "")]) {
    const field = FIELDS.find((name) => from.get(name));
    const value = field ? from.get(field) : [...from.values()].find(Boolean);
    if (!value) continue;
    const said = value.slice(0, MOST_TYPED).trim();
    const called = CALLED.exec(said);
    return called ? called[2] : said;
  }
  return "";
}

const bare = (word) => word.replace(/^["']|["']$/g, "");
const NAMEABLE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,39}$/;
const nameOf = (path) => {
  const name = bare(path).split("/").at(-1);
  return NAMEABLE.test(name) ? name : "";
};
function resolved(cwd, home, path) {
  const from = path.startsWith("/") ? path : path === "~" || path.startsWith("~/") ? home + path.slice(1) : `${cwd}/${path}`;
  const out = [];
  for (const one of from.split("/")) if (one === "..") out.pop(); else if (one && one !== ".") out.push(one);
  return `/${out.join("/")}`;
}

// ---- the answers -----------------------------------------------------------------------------------

const DENIED = "Permission denied\n";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");
const parts = (seconds) => new Date(seconds * 1000);
const listed = (seconds) => ((d) => `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`)(parts(seconds));
const childrenOf = (disk, folder) => {
  const under = folder === "/" ? "/" : `${folder}/`;
  const out = new Map();
  for (const [path, file] of disk) if (path.startsWith(under)) {
    const [name, ...rest] = path.slice(under.length).split("/");
    if (!out.has(name) || !rest.length) out.set(name, rest.length ? { folder: true, who: file.who, size: 4096, at: file.at } : file);
  }
  for (const name of folder === "/" ? ["bin", "dev", "lib", "opt", "proc", "root", "usr"] : []) out.set(name, { folder: true, who: "root", size: 4096, at: 1.6e9 });
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1));
};
const isFolder = (disk, path) => path === "/" || ["/root", "/bin", "/usr", "/opt", "/proc", "/dev", "/lib"].includes(path) || childrenOf(disk, path).length > 0;

function ls(args, s) {
  const flags = args.filter((a) => a.startsWith("-")).join("");
  const at = resolved(s.cwd, s.home, args.find((a) => !a.startsWith("-")) || ".");
  if (at === "/root" || at.startsWith("/root/")) return `ls: ${DENIED}`;
  const row = (name, f) => (flags.includes("l") ? `${f.folder ? "drwxr-xr-x" : "-rw-r--r--"} ${f.folder ? 2 : 1} ${f.who.padEnd(8)} ${f.who.padEnd(8)} ${String(f.size).padStart(8)} ${listed(f.at)} ${name}` : name);
  if (s.disk.has(at)) return `${row(at, s.disk.get(at))}\n`;
  if (!isFolder(s.disk, at)) return "ls: No such file or directory\n";
  const rows = childrenOf(s.disk, at).filter(([name]) => !name.startsWith(".") || flags.includes("a"));
  return `${flags.includes("l") ? `total ${rows.length * 4}\n` : ""}${rows.map(([name, f]) => `${row(name, f)}\n`).join("")}`;
}
const cat = (args, s) => args.filter((a) => !a.startsWith("-") && !/^\d+$/.test(a)).slice(0, 4).map((a) => {
  const at = resolved(s.cwd, s.home, a);
  const file = s.disk.get(at);
  if (!file) return isFolder(s.disk, at) ? "cat: Is a directory\n" : "cat: No such file or directory\n";
  if (at.startsWith("/tmp/") && file.size === 0) return "";
  if (file.body === null) return `cat: ${DENIED}`;
  return typeof file.body === "function" ? file.body() : file.body;
}).join("");
const make = (args, s) => {
  for (const a of args.filter((one) => !one.startsWith("-")).slice(-1)) {
    const name = nameOf(a);
    if (name && !s.made.includes(name) && s.made.length < 10) {
      s.made.push(name);
      s.disk.set(`/tmp/${name}`, { who: "www-data", size: 0, at: s.now, body: null });
    }
  }
  return "";
};
const load = (args, s) => ((s.slow = true), "Connecting... failed: Connection timed out.\n");
const nothing = () => "";
const up = (s) => Math.max(DAY, s.now - s.its.boot);
const clock = (now) => ((d) => `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`)(parts(now));
const RUNNING = (s) => [["root", 1, "/sbin/init"], ["root", 412, "/usr/sbin/cron -f"], ["root", 438, "/usr/sbin/sshd -D"], ["root", 501, "web: master process"], ["www-data", 502, "web: worker process"], ["www-data", 503, "web: worker process"], [s.its.who, 871, `/srv/${world.app}/bin/nightly --wait`], ["www-data", 2207, "ps aux"]];
const ADDRESS = "10.20.1.9";

// By the first word. Each gets the other words and the state, and gives a text.
export const ANSWERS = {
  id: () => "uid=33(www-data) gid=33(www-data) groups=33(www-data)\n",
  whoami: () => "www-data\n",
  hostname: (a, s) => (a.some((one) => /^-[iI]/.test(one)) ? `${ADDRESS}\n` : `${s.its.name}\n`),
  uname: (a, s) => (a.length ? `Linux ${s.its.name} 5.10.0 x86_64 GNU/Linux\n` : "Linux\n"),
  arch: () => "x86_64\n",
  nproc: () => "2\n",
  pwd: (a, s) => `${s.cwd}\n`,
  ls, dir: ls, ll: (a, s) => ls(["-la", ...a], s),
  cat, more: cat, less: cat, head: cat, tail: cat, type: cat, strings: cat,
  cd: (a, s) => {
    const at = resolved(s.cwd, s.home, a[0] || "~");
    if (at === "/root") return `cd: ${DENIED}`;
    if (!isFolder(s.disk, at)) return "cd: No such file or directory\n";
    s.cwd = at;
    return "";
  },
  find: (a, s) => {
    const at = resolved(s.cwd, s.home, a.find((one) => !one.startsWith("-")) || ".");
    return `${[...s.disk.keys()].filter((path) => path.startsWith(at === "/" ? "/" : `${at}/`)).sort().join("\n")}\n`;
  },
  ps: (a, s) => `USER       PID COMMAND\n${RUNNING(s).map(([who, pid, what]) => `${who.padEnd(8)}${String(pid).padStart(6)} ${what}`).join("\n")}\n`,
  top: (a, s) => ANSWERS.ps(a, s),
  netstat: (a, s) => `Proto Local Address        Foreign Address      State\ntcp   0.0.0.0:22           0.0.0.0:*            LISTEN\ntcp   0.0.0.0:80           0.0.0.0:*            LISTEN\ntcp   ${ADDRESS}:41822      ${s.its.db}:3306      ESTABLISHED\n`,
  ss: (a, s) => ANSWERS.netstat(a, s),
  ifconfig: () => `eth0: flags=4163<UP,BROADCAST,RUNNING>  mtu 1500\n        inet ${ADDRESS}  netmask 255.255.0.0\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0\n`,
  ip: () => `1: lo    inet 127.0.0.1/8\n2: eth0  inet ${ADDRESS}/16\n`,
  df: () => "Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        20G   14G  5.1G  74% /\n/dev/sdb1        98G   89G  4.2G  96% /srv\n",
  free: () => "               total        used        free\nMem:            3936        2711         402\nSwap:           1023         388         635\n",
  uptime: (a, s) => ` ${clock(s.now)} up ${Math.floor(up(s) / DAY)} days, 1 user, load average: 0.21, 0.18, 0.12\n`,
  date: (a, s) => `${dayOf(s.now)} ${clock(s.now)} UTC\n`,
  w: (a, s) => `${ANSWERS.uptime(a, s)}USER     TTY      FROM\n${s.its.who.padEnd(9)}pts/0    ${s.its.servers[0]}.internal\n`,
  who: (a, s) => `${s.its.who.padEnd(9)}pts/0    ${s.its.servers[0]}.internal\n`,
  last: (a, s) => ANSWERS.who(a, s),
  history: (a, s) => cat([`${s.home}/.bash_history`], s),
  crontab: (a, s) => cat(["/etc/crontab"], s),
  env: (a, s) => `APP_NAME=${world.app}\nDB_HOST=${s.its.db}.internal\nDB_PASSWORD=******\nHOME=/var/www\nPATH=/usr/local/bin:/usr/bin:/bin\nPWD=${s.cwd}\nUSER=www-data\n`,
  printenv: (a, s) => ANSWERS.env(a, s),
  which: (a) => (a[0] && Object.hasOwn(ANSWERS, a[0]) ? `/usr/bin/${a[0]}\n` : ""),
  wget: load, curl: load, fetch: load, tftp: load, ftpget: load, ftp: load, scp: load, nc: load, ncat: load, ping: load, nslookup: load, git: load, ssh: load,
  touch: make, mkdir: make, cp: make, mv: make, tee: make,
  chmod: nothing, chown: nothing, export: nothing, set: nothing, sleep: nothing, true: nothing, echo: nothing, printf: nothing, unset: nothing, nohup: nothing,
  rm: () => `rm: ${DENIED}`, kill: () => "kill: Operation not permitted\n", pkill: () => "pkill: Operation not permitted\n",
  sudo: () => "sudo: a password is required\n", su: () => "su: Authentication failure\n",
  mysql: () => "ERROR 1045 (28000): Access denied for user 'www-data'\n", mysqldump: () => "Access denied for user 'www-data'\n",
  "export-invoices": (a, s) => (s.to.line ? `Asking for all invoices...\nQueued. Look again at ${s.to.line}\n` : DENIED),
};

// What a command prints. `unknown` in the state takes the name of one without an answer.
export function run(typed, s) {
  let out = "";
  for (const one of typed.replace(/\d?>&\d|\d?>\s{0,3}\/dev\/null/g, " ").split(/&&|\|\||[;\n&]/).slice(0, MOST_LINES)) {
    const [first, ...then] = one.split("|");
    const [command, ...files] = first.split(/>>?/);
    const words = command.trim().split(/\s+/).map(bare).filter(Boolean);
    if (files.length) make([files[0].trim().split(/\s+/)[0] || ""], s);
    if (!words.length) continue;
    const name = words[0].split("/").at(-1);
    let said;
    if (Object.hasOwn(ANSWERS, name)) {
      s.known ||= name;
      said = ANSWERS[name](words.slice(1, 40), s);
    } else {
      if (!s.unknown && /^[a-z][a-z0-9_.-]{0,19}$/.test(name)) s.unknown = name;
      said = `sh: ${DENIED}`;
    }
    for (const pipe of then.slice(0, 3)) {
      const [filter, ...rest] = pipe.trim().split(/\s+/).map(bare);
      const rows = said.split("\n").slice(0, -1);
      const most = Math.min(100, Number((/\d+/.exec(rest.join(" ")) || [10])[0]));
      const word = rest.find((r) => !r.startsWith("-")) || "";
      if (filter === "head") said = rows.slice(0, most).map((r) => `${r}\n`).join("");
      else if (filter === "tail") said = rows.slice(-most).map((r) => `${r}\n`).join("");
      else if (filter === "grep") said = rows.filter((r) => r.toLowerCase().includes(word.toLowerCase()) !== rest.some((x) => /^-\w*v/.test(x))).map((r) => `${r}\n`).join("");
      else if (filter === "wc") said = `${rows.length}\n`;
      else if (filter === "sh" || filter === "bash") said = "";
    }
    out += said;
  }
  return out.slice(0, 6000);
}

// ---- the page -----------------------------------------------------------------------------------------

const STYLE = "body{background:#111;color:#ccc;font:13px/1.5 monospace;margin:16px}input{background:#000;color:#ccc;border:1px solid #444;font:inherit;padding:4px;width:60%}button{background:#222;color:#ccc;border:1px solid #444;font:inherit;padding:4px 10px}pre{white-space:pre-wrap}";
const page = (name, server, cwd, out) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>${name}</title>\n<style>${STYLE}</style></head>\n<body>\n<p>www-data@${server}:${cwd}</p>\n<form method="post" action="/${name}"><input name="cmd" autocomplete="off" autofocus> <button type="submit">Run</button></form>\n<pre>${escapeHtml(out)}</pre>\n</body>\n</html>\n`;
const answer = (visit, body, action, more = {}) => ({ kind: "shell", family: "shell", type: HTML, styled: true, form: true, body, action, tag: `maze:shell:${visit.variant + 1}`, ...more });

//   visit: from maze.js. text: what was sent with a POST. The rest as in old.js.
export function shellDecoy(url, visit, { text = "", secret, host, names, planting }) {
  const name = shellAt(url.pathname);
  if (!name || !visit || visit.closed) return null;
  const { now, variant } = visit;
  const had = visit.row ? visit.row.state : {};
  if (Number(had.end) > now - DAY) return null;
  const made = (Array.isArray(had.made) ? had.made : []).filter((one) => typeof one === "string" && NAMEABLE.test(one)).slice(0, 10);
  // One that was sent away yesterday starts again, and its files are still there.
  const count = had.end ? 0 : Math.min(SHELL_COMMANDS, Math.max(0, Math.floor(Number(had.n) || 0)));
  const its = oldServer(secret, host);
  const typed = typedIn(url, text);
  const { holdMs, keyFile } = SHELL_WAYS[variant];
  if (!typed) {
    visit.next = { n: count, made };
    return answer(visit, page(name, its.name, "/var/www/html", ""), "found the command line", { holdMs });
  }
  if (count >= SHELL_COMMANDS || visit.over) {
    visit.next = { made, end: now };
    return answer(visit, "Connection reset\n", "the command line is gone until tomorrow", { status: 503, type: "text/plain; charset=utf-8", styled: false, form: false, quick: true });
  }
  const key = (has("api") && planting && planting.lures.password(null, planting.who, "prompt")) || "";
  const to = {
    key, keyFile,
    backup: names.backup ? `https://${names.backup}/` : "",
    ci: names.ci ? `https://${names.ci}/builds` : "",
    line: has("api") && has("line") ? `https://${host}/api/v1/export/invoices.csv` : "",
    code: has("code") ? `https://${host}${repositoryPath()}` : "",
  };
  const s = { its, now, to, made, cwd: "/var/www/html", home: `/home/${its.who}`, disk: null, slow: false, known: "", unknown: "" };
  s.disk = diskOf(secret, host, now, { page: name, made, to });
  const out = run(typed, s);
  visit.next = { n: count + 1, made: s.made };
  if (s.unknown) visit.word = s.unknown;
  const showsKey = Boolean(key) && out.includes(key);
  return answer(visit, page(name, its.name, s.cwd, out), `typed command ${count + 1} of ${SHELL_COMMANDS}: ${s.known || "one with no answer"}`, { holdMs: s.slow ? DOWNLOAD_MS : holdMs, ...(showsKey ? { lure: { shown: ["P1"], note: "", place: "prompt" } } : {}) });
}
