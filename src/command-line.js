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
import { MOUNTS, diskOf, oldServer, pageAt, waysOn, workersAt } from "./files.js";
import { has, world } from "./world.js";

const DAY = 86400;
export const SHELL_COMMANDS = 40;
// How long an answer takes, and which file the key lies in.
export const SHELL_WAYS = [{ holdMs: 2000, keyFile: "ini" }, { holdMs: 3000, keyFile: "env" }, { holdMs: 4000, keyFile: "bak" }];
const DOWNLOAD_MS = 8000;
const WEB = "/var/www/html";

// The names that such pages are known by, as bots ask for them.
const NAMES = /^\/(?:(?:uploads?|images?|tmp|files|assets|wp-content\/uploads|wp-content\/plugins|wp-includes)\/)?(?:cmd|shell|mini|wso\d{0,4}|alfa|alfa-rex|c99|r57|b374k|0byt3m1n1|mah|ioxi-o|lufix|goods|radio|lock360|gecko|gel|simple|tiny|sx|bs\d?|xx|x|1|about|ok|webshell|backdoor|sh|exec|command)\.php$/;
// Its path without the "/" in front, or "".
export const shellAt = (pathname) => (NAMES.test(pathname.toLowerCase()) ? pathname.toLowerCase().slice(1) : "");

// ---- the command in a request --------------------------------------------------------------------

const FIELDS = ["cmd", "command", "c", "exec", "execute", "run", "shell"];
// Fields that hold a command on some of these pages, and anything else on others.
const PERHAPS = ["e", "x", "q", "query", "a", "0", "1", "code"];
const MOST_TYPED = 1000;
const MOST_LINES = 12;
const MOST_COMMANDS = 24;
const CALLED = /\b(?:system|passthru|shell_exec|exec|popen)\s{0,3}\(\s{0,3}(["'])([^"']{1,400})\1/;

// The fields of a body: a form, one in parts, or JSON.
function fieldsIn(text) {
  if (!text || text.length > 12000) return [];
  if (/^\s{0,9}\{/.test(text)) {
    try {
      return Object.entries(JSON.parse(text)).filter(([, value]) => typeof value === "string");
    } catch {
      return [];
    }
  }
  if (text.startsWith("--")) {
    return text.split("\n--").slice(0, 20).flatMap((part) => {
      const named = /\bname="([^"]{1,40})"/.exec(part.slice(0, 400));
      const blank = /\r?\n\r?\n/.exec(part);
      return named && blank ? [[named[1], part.slice(blank.index + blank[0].length).trim()]] : [];
    });
  }
  return text.includes("=") ? [...new URLSearchParams(text)] : [];
}
// { said, sure }: sure is false where it may be something else than a command. A field
// that is named for one comes first, wherever it stands.
export function typedIn(url, text = "") {
  const all = [...url.searchParams, ...fieldsIn(text)].filter(([, value]) => value.trim());
  const by = (names) => names.map((name) => all.find(([one]) => one.toLowerCase() === name)).find(Boolean);
  const sure = by(FIELDS);
  const one = sure || by(PERHAPS) || all.find(([, value]) => Object.hasOwn(ANSWERS, value.trim().split(/\s/, 1)[0]));
  if (!one) return { said: "", sure: false };
  const said = one[1].slice(0, MOST_TYPED).trim();
  const called = CALLED.exec(said);
  return { said: called ? called[2] : said, sure: Boolean(sure) };
}

// ---- taking it apart -----------------------------------------------------------------------------

// A list of { op, pipe }: op is what stands in front of it ("&&", "||" or ""), and pipe
// its commands, each { words, out, quiet, both, from, here }: where its output goes, whether
// its errors are thrown away or go the same way, and what it reads from: a file, or a text
// that was typed with it. One walk over the text, quotes and all.
export function linesIn(text) {
  const lines = [{ op: "", pipe: [] }];
  let [word, quote, into, cmd] = [null, "", "", null];
  const fresh = () => lines.at(-1).pipe.push((cmd = { words: [], out: "", quiet: false }));
  fresh();
  let was = false;
  const below = [];
  const end = () => {
    if (word === null) return;
    if (into === "out" || into === "all") {
      if (word === "/dev/null") Object.assign(cmd, { hush: true, ...(into === "all" && { quiet: true }) });
      else cmd.out ||= word;
    } else if (into === "here") cmd.here = `${word}\n`;
    else if (into === "below") below.push({ cmd, until: word.replace(/^-/, "") });
    else if (into === "err") cmd.quiet = true;
    else if (into === "in") cmd.from ||= word;
    else if (!into && cmd.words.length < 40) cmd.words.push(word);
    into = "";
    word = null;
  };
  const line = (op) => {
    end();
    lines.push({ op, pipe: [] });
    fresh();
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    // What stands behind a "#" at the start of a word is a remark.
    if (was) {
      if (c !== "\n") continue;
      was = false;
    }
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && /["\\$`]/.test(text[i + 1] || "")) word += text[++i];
      else word += c;
    } else if (c === "#" && word === null) was = true;
    else if ((c === "(" || c === ")") && !/\$$/.test(word || "") && !/\$\(/.test(word || "")) end();
    else if (c === '"' || c === "'") {
      quote = c;
      word ??= "";
    } else if (c === "\\") {
      if (text[++i] !== "\n") word = (word ?? "") + (text[i] ?? "");
    } else if (c === ";" || c === "\n") {
      line("");
      // The lines up to a word are what the command before reads, and no commands.
      while (c === "\n" && below.length) {
        const { cmd: reader, until } = below.shift();
        const rest = text.slice(i + 1).split("\n");
        const last = rest.findIndex((one) => one.trim() === until);
        const its = last < 0 ? rest : rest.slice(0, last);
        reader.here = its.map((one) => `${one}\n`).join("");
        i += its.reduce((sum, one) => sum + one.length + 1, 0) + (last < 0 ? 0 : rest[last].length);
        if (below.length) i++;
      }
    }
    else if (/\s/.test(c)) end();
    else if (c === "&" && text[i + 1] === ">") {
      end();
      into = "all";
      i++;
    } else if (c === "&") line(text[i + 1] === "&" ? (i++, "&&") : "");
    else if (c === "|" && text[i + 1] === "|") {
      i++;
      line("||");
    } else if (c === "|") {
      end();
      if (text[i + 1] === "&") {
        i++;
        cmd.both = true;
      }
      if (lines.at(-1).pipe.length < 6) fresh();
      else cmd = { words: [], out: "", quiet: false };
    } else if (c === "<") {
      end();
      const more = /^<{1,2}/.exec(text.slice(i + 1, i + 3));
      if (more) i += more[0].length;
      into = more ? (more[0] === "<" ? "below" : "here") : "in";
    } else if (c === ">") {
      const err = word === "2";
      if (/^\d$/.test(word || "")) word = null;
      else end();
      if (text[i + 1] === ">") i++;
      into = err ? "err" : "out";
      if (text[i + 1] === "&") {
        i++;
        if (/[\d-]/.test(text[i + 1] || "")) {
          i++;
          if (text[i] === "-") Object.assign(cmd, err ? { quiet: true } : { hush: true });
          else if (err) cmd.both = true;
          into = "";
        } else into = "all";
      }
    } else word = (word ?? "") + c;
  }
  end();
  return lines.filter((one) => one.pipe.some((p) => p.words.length || p.out));
}

const NAMEABLE = /^(?!\.{1,2}(?:\/|$))[A-Za-z0-9.-]{1,40}(?:\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,40})?$/;
// /bin and its like are only other names for the ones below /usr.
const REAL = { bin: "usr/bin", sbin: "usr/sbin", lib: "usr/lib" };
function resolved(s, path = ".") {
  const from = path.startsWith("/") ? path : path === "~" || path.startsWith("~/") ? s.home + path.slice(1) : `${s.cwd}/${path}`;
  const out = [];
  for (const one of from.split("/")) if (one === "..") out.pop(); else if (one && one !== ".") out.push(one);
  if (Object.hasOwn(REAL, out[0] || "")) out[0] = REAL[out[0]];
  if (out[0] === "var" && out[1] === "run") out.shift();
  return `/${out.join("/")}`;
}

// ---- the disk --------------------------------------------------------------------------------------

// What a path is for the user of the web server: "file", "folder", "denied" or "".
function kindOf(s, path) {
  for (const barred of s.barred) if (path.startsWith(`${barred}/`)) return "denied";
  return s.disk.has(path) ? "file" : s.folders.has(path) ? "folder" : "";
}
// A folder that can be seen, but not what is in it.
const isShut = (s, path) => s.barred.includes(path);
const isPlain = (f) => !f.folder && f.mode[0] === "-";
const mayRead = (f) => f.mode[f.who === "www-data" ? 1 : f.group === "www-data" ? 4 : 7] === "r";
const textOf = (f) => (typeof f.body === "function" ? f.body() : f.body ?? "\u007fELF\u0002\u0001\u0001\n");
const sizeOf = (f) => (typeof f.body === "function" ? f.body().length : f.size);
// What lies in a folder, by name.
function inside(s, folder) {
  if (!s.kids) {
    s.kids = new Map();
    for (const [path, one] of [...s.disk, ...s.folders]) {
      if (path === "/") continue;
      const cut = path.lastIndexOf("/");
      const above = path.slice(0, cut) || "/";
      if (!s.kids.has(above)) s.kids.set(above, []);
      s.kids.get(above).push([path.slice(cut + 1), one]);
    }
    for (const all of s.kids.values()) all.sort(([a], [b]) => (a < b ? -1 : 1));
  }
  return s.kids.get(folder) || [];
}
// Whether a name fits a pattern with "*" in it. No regular expression is made of what was typed.
function fits(name, pattern) {
  const [first, ...rest] = pattern.toLowerCase().split("*");
  const said = name.toLowerCase();
  if (!rest.length) return said === first;
  if (!said.startsWith(first)) return false;
  const last = rest.pop();
  let at = first.length;
  for (const part of rest) {
    const found = said.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return said.length - last.length >= at && said.endsWith(last);
}
// The paths that words stand for, "*" in the last part and all.
const pathsOf = (s, words) =>
  words.slice(0, 8).flatMap((word) => {
    const at = resolved(s, word);
    if (!at.includes("*")) return [at];
    // One folder after the other, as a shell does it.
    let found = [""];
    for (const part of at.split("/").slice(1)) {
      if (!part.includes("*")) found = found.map((folder) => `${folder}/${part}`).filter((path) => kindOf(s, path) && kindOf(s, path) !== "denied");
      else found = found.flatMap((folder) => (kindOf(s, folder || "/") === "folder" && !isShut(s, folder || "/") ? inside(s, folder || "/").filter(([name]) => (!name.startsWith(".") || part.startsWith(".")) && fits(name, part)).map(([name]) => `${folder}/${name}`) : [])).slice(0, 40);
    }
    return found.length ? found : [at];
  });

// ---- the answers ----------------------------------------------------------------------------------

const DENIED = "Permission denied\n";
const NONE = "No such file or directory\n";
// An error: the command failed, and says so unless its errors are thrown away. Where its
// output goes somewhere else, the error is set aside, as it does not go there too.
const err = (s, text) => {
  s.failed = true;
  if (s.quiet) return "";
  if (!s.aside) return text;
  s.aside.push(text);
  return "";
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const two = (n) => String(n).padStart(2, "0");
const clock = (now) => new Date(now * 1000).toISOString().slice(11, 19);
const listed = (at, now) => ((d) => `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ${now - at > 182 * DAY ? ` ${d.getUTCFullYear()}` : clock(at).slice(0, 5)}`)(new Date(at * 1000));
const human = (n) => (n < 1024 ? String(n) : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)}K` : `${(n / 1048576).toFixed(1)}M`);
const flagsIn = (args) => args.filter((a) => /^-[A-Za-z0-9]/.test(a)).join("");
const plain = (args) => args.filter((a) => !a.startsWith("-"));
const rowsOf = (text) => (text ? text.replace(/\n$/, "").split("\n") : []);
const joined = (rows) => rows.map((row) => `${row}\n`).join("");
// "-n 5", "-n5" and "-5", and the words that are left.
function countIn(args, usual) {
  const rest = [];
  let [count, bytes, from] = [usual, false, false];
  for (let i = 0; i < args.length; i++) {
    const at = /^-(?:n|c)?(\d{1,4})$/.exec(args[i]);
    if (at) [count, bytes] = [Number(at[1]), args[i].startsWith("-c")];
    else if (/^-[nc]$/.test(args[i]) && /^[+-]?\d{1,4}$/.test(args[i + 1] || "")) [bytes, from, count] = [args[i] === "-c", args[i + 1][0] === "+", Math.abs(Number(args[++i]))];
    else if (!args[i].startsWith("-")) rest.push(args[i]);
  }
  return { count, rest, bytes, from };
}

function ls(args, s) {
  const flags = flagsIn(args);
  const long = /[lgn]/.test(flags);
  const width = (rows) => Math.max(...rows.map(([, f]) => String(/h/.test(flags) ? human(sizeOf(f)) : sizeOf(f)).length), 1);
  const show = (rows) => {
    const [size, who, group] = long && rows.length ? [width(rows), Math.max(...rows.map(([, f]) => f.who.length)), Math.max(...rows.map(([, f]) => f.group.length))] : [];
    return joined(rows.map(([name, f]) => (long ? `${f.mode} ${f.folder ? 2 : 1} ${f.who.padEnd(who)} ${f.group.padEnd(group)} ${String(/h/.test(flags) ? human(sizeOf(f)) : sizeOf(f)).padStart(size)} ${listed(f.at, s.now)} ${name}${f.to ? ` -> ${f.to}` : ""}` : name)));
  };
  const asked = plain(args);
  const [out, single] = [[], []];
  const said = (at) => (!/^[/~]/.test(asked[0] || "") && at.startsWith(`${s.cwd}/`) ? at.slice(s.cwd.length + 1) : at);
  const paths = pathsOf(s, asked.length ? asked : ["."]);
  for (const at of paths) {
    const kind = kindOf(s, at);
    if (kind === "denied") out.push(err(s, `ls: ${DENIED}`));
    else if (!kind) out.push(err(s, `ls: ${NONE}`));
    else if (kind === "folder" && isShut(s, at) && !/d/.test(flags)) out.push(err(s, `ls: ${DENIED}`));
    else if (kind === "file" || /d/.test(flags)) single.push([said(at), s.disk.get(at) || s.folders.get(at)]);
    else {
      const all = inside(s, at).filter(([name]) => !name.startsWith(".") || /[aA]/.test(flags));
      const own = s.folders.get(at);
      const rows = /a/.test(flags) ? [[".", own], ["..", s.folders.get(at.slice(0, at.lastIndexOf("/")) || "/") || own], ...all] : all;
      if (/t/.test(flags)) rows.sort(([, a], [, b]) => b.at - a.at);
      if (/r/.test(flags)) rows.reverse();
      out.push(`${paths.length > 1 ? `${at}:\n` : ""}${long ? `total ${rows.reduce((sum, [, f]) => sum + Math.ceil(sizeOf(f) / 4096) * 4, 0)}\n` : ""}${show(rows)}`);
    }
  }
  return show(single) + out.join("");
}

// The text of files, or what came through a pipe where none is named.
function read(paths, s, name) {
  if (!paths.length) return s.piped ?? "";
  return pathsOf(s, paths).map((at) => {
    const kind = kindOf(s, at);
    if (kind === "folder") return err(s, `${name}: Is a directory\n`);
    if (!kind) return err(s, `${name}: ${NONE}`);
    const file = s.disk.get(at);
    return kind === "denied" || !mayRead(file) ? err(s, `${name}: ${DENIED}`) : textOf(file);
  }).join("");
}
const cat = (args, s) => read(plain(args), s, "cat");
const cut = (name, some) => (args, s) => {
  const { count, rest, bytes, from } = countIn(args, 10);
  const text = read(rest, s, name);
  return bytes ? some(text, count) : joined(from ? rowsOf(text).slice(Math.max(0, count - 1)) : some(rowsOf(text), count));
};
function grep(args, s) {
  const flags = flagsIn(args);
  const said = plain(args);
  // Words, not patterns: "a|b" is two of them, and "^a" is one at the start of a line.
  const first = said.shift() || "";
  const wanted = first.toLowerCase().split(/\\?\|/).slice(0, 10).map((w) => w.replace(/[\\$()]/g, ""));
  if (/^\^\(/.test(first)) wanted.forEach((w, i) => (wanted[i] = `^${w.replace(/^\^/, "")}`));
  const has = (row) => ((low) => wanted.some((w) => fits(low, `${w.startsWith("^") ? "" : "*"}${w.replace(/^\^/, "").replaceAll(".*", "*")}*`)) !== /v/.test(flags))(row.toLowerCase());
  let rows;
  if (/[rR]/.test(flags)) {
    const at = resolved(s, said[0]);
    rows = [...s.disk].filter(([path, f]) => (path === at || path.startsWith(at === "/" ? "/" : `${at}/`)) && !path.startsWith("/usr/") && kindOf(s, path) === "file" && mayRead(f)).flatMap(([path, f]) => rowsOf(textOf(f)).filter(has).map((row) => (/l/.test(flags) ? path : `${path}:${row}`)));
    if (/l/.test(flags)) rows = [...new Set(rows)];
  } else rows = rowsOf(read(said, s, "grep")).filter(has);
  s.failed ||= !rows.length;
  return /c/.test(flags) ? `${rows.length}\n` : /q/.test(flags) ? "" : joined(rows.slice(0, 80));
}
function wc(args, s) {
  const text = read(plain(args), s, "wc");
  const flags = flagsIn(args);
  const [lines, words, bytes] = [rowsOf(text).length, text.split(/\s+/).filter(Boolean).length, text.length];
  return /l/.test(flags) ? `${lines}\n` : /w/.test(flags) ? `${words}\n` : /[cm]/.test(flags) ? `${bytes}\n` : `${String(lines).padStart(7)} ${String(words).padStart(7)} ${String(bytes).padStart(7)}\n`;
}
// The words that name a file there is, for those that take other words too.
const filesIn = (args, s) => args.filter((word) => /[./a-z]/i.test(word) && kindOf(s, resolved(s, word)) === "file").slice(0, 1);
// Of every line one part, as cut -d: -f1 and awk '{print $1}' do. One with a condition gives nothing.
function column(args, s) {
  const said = args.join(" ");
  if (/[<>=]\s?\d|\bif\b/.test(said)) return "";
  const which = Number((/-f\s?(\d{1,2})/.exec(said) || /print\s{0,3}\$(\d{1,2})/.exec(said) || [0, 0])[1]);
  const by = (/-[dF]\s?(\S)/.exec(said) || [])[1];
  const rows = rowsOf(read(filesIn(args, s), s, "cut"));
  return joined(which ? rows.map((row) => (by ? row.split(by) : row.trim().split(/\s+/))[which - 1] ?? "") : rows);
}

// Which program may change a disk: only names of its own, and only below /tmp.
function own(s, word) {
  const at = resolved(s, word);
  if (!at.startsWith("/tmp/")) return { fault: at.startsWith(WEB) ? "Read-only file system\n" : kindOf(s, at.slice(0, at.lastIndexOf("/")) || "/") ? DENIED : NONE };
  const name = at.slice(5);
  const [folder, inner] = name.split("/");
  if (inner && !s.made.some((m) => m.dir && m.name === folder)) return { fault: NONE };
  return { name: NAMEABLE.test(name) ? name : "" };
}
function make(s, command, words, dir = false) {
  let out = "";
  for (const word of words.slice(0, 4)) {
    const { fault, name } = own(s, word);
    if (fault) out += err(s, `${command}: ${fault}`);
    else if (name && !s.disk.has(`/tmp/${name}`) && !s.made.some((m) => m.name === name) && s.made.length < 10) {
      s.made.push({ name, at: s.now, dir, run: false });
      s.load();
    }
  }
  return out;
}
const making = (command, dir) => (args, s) => make(s, command, plain(args), dir);
const copying = (command) => (args, s) => {
  const [from, to] = plain(args);
  if (!from || !to) return err(s, `${command}: missing file operand\n`);
  if (kindOf(s, resolved(s, from)) !== "file") return err(s, `${command}: ${kindOf(s, resolved(s, from)) === "denied" ? DENIED : NONE}`);
  return kindOf(s, resolved(s, to)) === "folder" ? make(s, command, [`${resolved(s, to)}/${resolved(s, from).split("/").at(-1)}`]) : make(s, command, [to]);
};
const changing = (args, s) => {
  const [how, ...words] = args.filter((a) => !/^-[Rvf]+$/.test(a));
  let out = "";
  for (const word of words.slice(0, 8)) {
    const mine = s.made.find((m) => `/tmp/${m.name}` === resolved(s, word));
    if (!mine) out += err(s, `chmod: ${kindOf(s, resolved(s, word)) ? "Operation not permitted\n" : NONE}`);
    else if (!mine.dir) mine.run = /x|[1357]\d\d$/.test(how);
  }
  if (!out && words.length) s.load();
  return out;
};
const nothing = () => "";

// Programs that ask the network. None of them does: each says what it would after a while.
const HERE = /^(?:[a-z]+:\/\/)?(?:localhost|127\.0\.0\.1)(?=[:/]|$)/i;
const VERSION = /^(?:--version|-V)$/;
const asking = (late, { version = "", local = null } = {}) => (args, s) => {
  if (version && args.some((a) => VERSION.test(a))) return version;
  if (local && args.some((a) => HERE.test(a))) return local(s);
  if (!plain(args).length) return err(s, "missing operand\n");
  s.slow = true;
  return err(s, late);
};
const homepage = (s) => textOf(s.disk.get(`${WEB}/index.html`));
const refusing = (text) => (args, s) => err(s, text);

const up = (s) => Math.max(DAY, s.now - s.its.boot);
const uptime = (s) => `${clock(s.now)} up ${Math.floor(up(s) / DAY)} days, ${String(Math.floor((up(s) % DAY) / 3600)).padStart(2)}:${two(Math.floor((up(s) % 3600) / 60))},  1 user,  load average: 0.21, 0.18, 0.12`;
const ADDRESS = "10.20.1.9";
const PROCESSES = (s) => [["root", 1, "/sbin/init"], ["root", 412, "/usr/sbin/cron -f"], ["root", 438, "/usr/sbin/sshd -D"], ["root", 497, "php-fpm: master process"], ["root", 501, "web: master process"], ...s.workers.map((pid) => ["www-data", pid, "web: worker process"]), [s.its.who, 871, `/srv/${world.app}/bin/nightly --wait`]].sort((a, b) => a[1] - b[1]);
// The web server's workers are new every hour, and ps itself is as new as can be.
function ps(args, s) {
  const boot = listed(s.its.boot, s.now).slice(0, 6).replace(/\s+/g, "");
  const said = args.join(" ");
  const old = /^-?\w*e/.test(args[0] || "") && !/a/.test(args[0]);
  const [who, number] = [(/-u\s?([a-z][a-z-]{0,20})/.exec(said) || [])[1], Number((/-p\s?(\d{1,6})/.exec(said) || [])[1])];
  const all = [...PROCESSES(s), ["www-data", Math.max(...s.workers) + 41, old ? "ps -ef" : args.length ? "ps aux" : "ps"]]
    .map(([name, pid, what]) => ({ who: name, pid, what, now: /^ps/.test(what), began: /^ps/.test(what) ? clock(s.now).slice(0, 5) : /worker/.test(what) ? `${clock(s.now).slice(0, 2)}:0${pid % 3}` : boot }))
    .map((p) => ({ ...p, began: p.began > clock(s.now).slice(0, 5) && !/[A-Z]/.test(p.began) ? clock(s.now).slice(0, 5) : p.began, took: p.now ? 0 : p.pid % (/worker/.test(p.what) ? 3 : 9) }))
    .filter((p) => (who ? p.who === who : number ? p.pid === number : args.length ? true : p.now));
  if (old) return `UID          PID    PPID  C STIME TTY          TIME CMD\n${joined(all.map((p) => `${p.who.padEnd(8)} ${String(p.pid).padStart(7)} ${String(p.pid === 1 ? 0 : 1).padStart(7)}  0 ${p.began} ?        00:00:0${p.took} ${p.what}`))}`;
  if (!args.length || who || number) return `    PID TTY          TIME CMD\n${joined(all.map((p) => `${String(p.pid).padStart(7)} ?        00:00:0${p.took} ${p.what}`))}`;
  return `USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND\n${joined(all.map((p) => `${p.who.padEnd(8)} ${String(p.pid).padStart(7)}  0.0  0.${p.pid % 9} ${String(9000 + (p.pid * 37) % 90000).padStart(6)} ${String(1100 + (p.pid * 13) % 9000).padStart(5)} ?        ${p.now ? "R" : "S"}    ${p.began}   0:0${p.took} ${p.what}`))}`;
}
// When somebody last signed in: at 07:12, today or else yesterday.
const signedIn = (s) => { const at = s.now - (s.now % DAY) + 7 * 3600 + 720; return at < s.now ? at : at - DAY; };
const groupsOf = (s, name) => rowsOf(textOf(s.disk.get("/etc/group"))).map((row) => row.split(":")).filter(([own, , , who]) => own === name || (who || "").split(",").includes(name)).sort(([own]) => (own === name ? -1 : 0));
// What "test" and "[" find, for the forms that are used most. Anything else is not so.
function isSo(words, s) {
  const [a, b, c] = words.filter((word) => word !== "]");
  if (a === "!") return !isSo(words.slice(1), s);
  if (a === "-n") return Boolean(b);
  if (a === "-z") return !b;
  if (/^-[a-z]$/.test(a || "") && c === undefined) {
    const at = resolved(s, b);
    const [kind, f] = [kindOf(s, at), s.disk.get(at) || s.folders.get(at)];
    if (!f || kind === "denied") return false;
    return { "-e": true, "-f": isPlain(f), "-c": f.mode[0] === "c", "-b": f.mode[0] === "b", "-d": kind === "folder", "-r": mayRead(f), "-w": at === "/tmp" || at.startsWith("/tmp/"), "-x": /x$/.test(f.mode) || (f.who === "www-data" && f.mode[3] === "x"), "-s": sizeOf(f) > 0 }[a] || false;
  }
  if (/^\$/.test(a || "") || c === undefined) return false;
  const [x, y] = [Number(a), Number(c)];
  return { "=": a === c, "==": a === c, "!=": a !== c, "-eq": x === y, "-ne": x !== y, "-gt": x > y, "-lt": x < y, "-ge": x >= y, "-le": x <= y }[b] || false;
}
const UNAME = (s) => ({ s: "Linux", n: s.its.name, r: "5.10.0", v: "#1 SMP", m: "x86_64", p: "x86_64", i: "x86_64", o: "GNU/Linux" });
const DATES = {
  "%s": (s) => String(s.now), "%F": (s) => dayOf(s.now), "%Y-%m-%d": (s) => dayOf(s.now), "%Y%m%d": (s) => dayOf(s.now).replace(/-/g, ""),
  "%T": (s) => clock(s.now), "%H:%M:%S": (s) => clock(s.now), "%H:%M": (s) => clock(s.now).slice(0, 5), "%Y": (s) => dayOf(s.now).slice(0, 4), "%Z": () => "UTC",
};
const variables = (s) => ({ APP_NAME: world.app, DB_HOST: `${s.its.db}.internal`, DB_USER: world.app, HOME: s.home, PATH: "/usr/local/bin:/usr/bin:/bin", PWD: s.cwd, SHELL: "/usr/sbin/nologin", USER: "www-data" });
const DISKS = [["/dev/sda1", 20509264, 14155776, 5328024, 73, "/", ["20G", "14G", "5.1G"]], ["/dev/sdb1", 102760448, 93323264, 4404019, 96, "/srv", ["98G", "89G", "4.2G"]]];

// By the first word. Each gets the other words and the state, and gives a text.
export const ANSWERS = {
  id: (a, s) => {
    const name = plain(a)[0];
    const row = name ? rowsOf(textOf(s.disk.get("/etc/passwd"))).map((r) => r.split(":")).find(([one]) => one === name) : ["www-data", "x", "33", "33"];
    if (!row) return err(s, "id: no such user\n");
    const flags = flagsIn(a);
    const [uid, gid] = [`${row[2]}(${row[0]})`, `${row[3]}(${row[0]})`];
    const groups = groupsOf(s, row[0]).map(([own, , no]) => `${no}(${own})`).join(",");
    return /[ugG]/.test(flags) ? `${/n/.test(flags) ? row[0] : /u/.test(flags) ? row[2] : row[3]}\n` : `uid=${uid} gid=${gid} groups=${groups}\n`;
  },
  whoami: () => "www-data\n",
  groups: (a, s) => `${groupsOf(s, plain(a)[0] || "www-data").map(([name]) => name).join(" ")}\n`,
  hostname: (a, s) => (/i/i.test(flagsIn(a)) ? `${ADDRESS}\n` : `${s.its.name}\n`),
  uname: (a, s) => {
    const [flags, its] = [flagsIn(a), UNAME(s)];
    const some = /a/.test(flags) ? ["s", "n", "r", "v", "m", "o"] : Object.keys(its).filter((k) => flags.includes(k));
    return `${(some.length ? some : ["s"]).map((k) => its[k]).join(" ")}\n`;
  },
  arch: () => "x86_64\n",
  nproc: () => "2\n",
  lscpu: () => "Architecture:        x86_64\nCPU(s):              2\nThread(s) per core:  1\nModel name:          Virtual CPU\n",
  pwd: (a, s) => `${s.cwd}\n`,
  ls, dir: ls, ll: (a, s) => ls(["-la", ...a], s),
  cat, more: cat, less: cat, tac: (a, s) => joined(rowsOf(cat(a, s)).reverse()), nl: (a, s) => joined(rowsOf(cat(a, s)).map((row, i) => `${String(i + 1).padStart(6)}\t${row}`)), strings: cat,
  head: cut("head", (rows, n) => rows.slice(0, n)), tail: cut("tail", (rows, n) => (n ? rows.slice(-n) : [])),
  grep, egrep: grep, fgrep: grep, wc, cut: column, awk: column,
  sort: (a, s) => ((rows) => joined(/r/.test(flagsIn(a)) ? rows.reverse() : rows))(rowsOf(read(plain(a), s, "sort")).sort()),
  uniq: (a, s) => joined(rowsOf(s.piped ?? "").filter((row, i, all) => row !== all[i - 1])),
  base64: (a, s) => (/d/.test(flagsIn(a)) ? "" : `${btoa(String.fromCharCode(...new TextEncoder().encode(read(plain(a), s, "base64").slice(0, 4000))))}\n`),
  // One line or some of a text (sed -n 2,5p). Any other change is not made.
  sed: (a, s) => {
    const rows = rowsOf(read(filesIn(a, s), s, "sed"));
    const some = a.includes("-n") && a.map((word) => /^(\d{1,4})(?:,(\d{1,4}|\$))?p$/.exec(word)).find(Boolean);
    return joined(some ? rows.slice(Number(some[1]) - 1, some[2] === "$" ? undefined : Number(some[2] || some[1])) : rows);
  },
  // One sign for another, small letters for large ones, or one sign left out.
  tr: (a, s) => {
    const [from = "", to = ""] = plain(a).map((word) => (word === "\\n" || word === "n" ? "\n" : word));
    const text = s.piped ?? "";
    if (/d/.test(flagsIn(a))) return from.length === 1 ? text.replaceAll(from, "") : text;
    if (/^(?:a-z|\[:lower:\])$/.test(from)) return text.toUpperCase();
    if (/^(?:A-Z|\[:upper:\])$/.test(from)) return text.toLowerCase();
    return from.length === 1 && /^[ -~]$/.test(to) ? text.replaceAll(from, to) : text;
  },
  // What came through the pipe goes to a command that reads files. For any other, nothing.
  xargs: (a, s) => {
    const at = a.findIndex((word) => /^(?:cat|ls|grep|wc|head|tail|file|stat|rm)$/.test(word));
    const names = (s.piped ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
    s.piped = null;
    return at < 0 ? (a.length ? "" : names.join(" ") + "\n") : ANSWERS[a[at]]([...a.slice(at + 1), ...names], s);
  },
  column: (a, s) => s.piped ?? "",
  cd: (a, s) => {
    const at = resolved(s, a[0] || "~");
    const kind = kindOf(s, at);
    if (kind !== "folder" || isShut(s, at)) return err(s, `cd: ${kind === "denied" || kind === "folder" ? DENIED : kind === "file" ? "Not a directory\n" : NONE}`);
    s.cwd = at;
    return "";
  },
  find: (a, s) => {
    const after = (flag) => a[a.indexOf(flag) + 1] || "";
    const at = resolved(s, a[0] && !a[0].startsWith("-") ? a[0] : ".");
    const kind = kindOf(s, at);
    if (kind !== "folder") return kind === "file" ? `${at}\n` : err(s, `find: ${kind ? DENIED : NONE}`);
    if (isShut(s, at)) return `${at}\n${err(s, `find: ${DENIED}`)}`;
    const under = at === "/" ? "/" : `${at}/`;
    if (a.includes("-perm")) return joined([...s.disk].filter(([path, f]) => /^.{3}s/.test(f.mode) && path.startsWith(under)).map(([path]) => path).sort());
    if (a.includes("-writable")) return joined(["/tmp"].filter((path) => path === at || path.startsWith(under)));
    const [name, type, deep] = [a.includes("-iname") ? after("-iname") : a.includes("-name") ? after("-name") : "", a.includes("-type") ? after("-type") : "", a.includes("-maxdepth") ? Number(after("-maxdepth")) || 0 : 99];
    const folders = type && type !== "d" ? [] : [at, ...[...s.folders.keys()].filter((path) => path.startsWith(under))];
    const files = type && !/^[fbcl]$/.test(type) ? [] : [...s.disk].filter(([path, f]) => path.startsWith(under) && (!type || f.mode[0] === (type === "f" ? "-" : type))).map(([path]) => path);
    if (a.includes("-delete")) return at.startsWith("/tmp") ? ANSWERS.rm(files.filter((path) => !name || fits(path.split("/").at(-1), name)), s) : err(s, `find: ${DENIED}`);
    const depth = (path) => (path === at ? 0 : path.slice(under.length).split("/").length);
    return joined([...folders, ...files].filter((path) => kindOf(s, path) !== "denied" && depth(path) <= deep && (!name || fits(path.split("/").at(-1), name))).sort().slice(0, 150));
  },
  stat: (a, s) => {
    const at = resolved(s, plain(a)[0]);
    const kind = kindOf(s, at);
    if (!kind || kind === "denied") return err(s, `stat: ${kind ? DENIED : NONE}`);
    const f = s.disk.get(at) || s.folders.get(at);
    const when = `${dayOf(f.at)} ${clock(f.at)}.000000000 +0000`;
    return `  File: ${at}\n  Size: ${sizeOf(f)}\t\tBlocks: ${Math.ceil(sizeOf(f) / 4096) * 8}\t IO Block: 4096   ${f.folder ? "directory" : { c: "character special file", b: "block special file", l: "symbolic link" }[f.mode[0]] || "regular file"}\nAccess: (${f.mode})  Uid: (${f.who})   Gid: (${f.group})\nModify: ${when}\nChange: ${when}\n`;
  },
  file: (a, s) => {
    const at = resolved(s, plain(a)[0]);
    const kind = kindOf(s, at);
    return !kind || kind === "denied" ? err(s, `file: ${kind ? DENIED : NONE}`) : `${at}: ${kind === "folder" ? "directory" : /^[cb]/.test(s.disk.get(at).mode) ? (s.disk.get(at).mode[0] === "c" ? "character special" : "block special") : /\.gz$/.test(at) ? "gzip compressed data" : /\.pdf$/.test(at) ? "PDF document" : /\/s?bin\//.test(at) ? "ELF 64-bit LSB executable, x86-64" : sizeOf(s.disk.get(at)) ? "ASCII text" : "empty"}\n`;
  },
  du: (a, s) => {
    const at = resolved(s, plain(a)[0]);
    if (kindOf(s, at) === "denied" || !kindOf(s, at)) return err(s, `du: ${kindOf(s, at) ? DENIED : NONE}`);
    const kb = (kindOf(s, at) === "file" ? 0 : 4) + [...s.disk].filter(([path]) => path === at || path.startsWith(at === "/" ? "/" : `${at}/`)).reduce((sum, [, f]) => sum + Math.ceil(sizeOf(f) / 4096) * 4, 0);
    return `${at === "/" || at === "/srv" || at === "/opt" || at === "/home" || isShut(s, at) ? err(s, `du: ${DENIED}`) : ""}${/h/.test(flagsIn(a)) ? human(kb * 1024) : kb}\t${at}\n`;
  },
  ps, top: (a, s) => `top - ${uptime(s)}\n${ps(["aux"], s)}`,
  netstat: (a, s) => `Active Internet connections (servers and established)\nProto Recv-Q Send-Q Local Address           Foreign Address         State\ntcp        0      0 0.0.0.0:22              0.0.0.0:*               LISTEN\ntcp        0      0 0.0.0.0:80              0.0.0.0:*               LISTEN\ntcp        0      0 ${`${ADDRESS}:41822`.padEnd(23)} ${`${s.its.db}:3306`.padEnd(23)} ESTABLISHED\n`,
  ss: (a, s) => ANSWERS.netstat(a, s),
  ifconfig: () => `eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        inet ${ADDRESS}  netmask 255.255.0.0  broadcast 10.20.255.255\n\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0\n`,
  ip: (a) => (/^r/.test(plain(a)[0] || "") ? `default via 10.20.0.1 dev eth0\n10.20.0.0/16 dev eth0 proto kernel scope link src ${ADDRESS}\n` : `1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc mq state UP\n    inet ${ADDRESS}/16 brd 10.20.255.255 scope global eth0\n`),
  route: (a, s) => ANSWERS.ip(["route"], s),
  df: (a, s) => {
    const at = plain(a)[0] && resolved(s, plain(a)[0]);
    const rows = DISKS.filter(([, , , , , on]) => !at || on === (/^\/srv(?:\/|$)/.test(at) ? "/srv" : "/"));
    return /h/.test(flagsIn(a)) ? `Filesystem      Size  Used Avail Use% Mounted on\n${joined(rows.map(([name, , , , full, on, [size, used, free]]) => `${name.padEnd(14)} ${size.padStart(5)} ${used.padStart(5)} ${free.padStart(5)} ${full}% ${on}`))}` : `Filesystem     1K-blocks     Used Available Use% Mounted on\n${joined(rows.map(([name, size, used, free, full, on]) => `${name.padEnd(14)} ${String(size).padStart(9)} ${String(used).padStart(8)} ${String(free).padStart(9)}  ${full}% ${on}`))}`;
  },
  mount: () => joined(MOUNTS.map(([what, at, type, how]) => `${what} on ${at} type ${type} (${how})`)),
  lsblk: () => "NAME   MAJ:MIN RM  SIZE RO TYPE MOUNTPOINT\nsda      8:0    0   20G  0 disk\n`-sda1   8:1    0   20G  0 part /\nsdb      8:16   0  100G  0 disk\n`-sdb1   8:17   0  100G  0 part /srv\n",
  free: (a) => {
    const show = (kb) => String(/h/.test(flagsIn(a)) ? human(kb * 1024).replace(/([KM])$/, "$1i") : /m/.test(flagsIn(a)) ? Math.round(kb / 1024) : kb).padStart(12);
    return `               total        used        free      shared  buff/cache   available\nMem:    ${[4030464, 2776064, 411648, 21504, 842752, 960512].map(show).join("")}\nSwap:   ${[1047552, 397312, 650240].map(show).join("")}\n`;
  },
  uptime: (a, s) => ` ${uptime(s)}\n`,
  date: (a, s) => {
    const asked = (a.find((one) => one.startsWith("+")) || "").slice(1);
    const d = new Date(s.now * 1000);
    return Object.hasOwn(DATES, asked) ? `${DATES[asked](s)}\n` : `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ${clock(s.now)} UTC ${d.getUTCFullYear()}\n`;
  },
  w: (a, s) => ` ${uptime(s)}\nUSER     TTY      FROM             LOGIN@   IDLE   JCPU   PCPU WHAT\n${s.its.who.padEnd(8)} pts/0    ${s.its.servers[0].slice(0, 16).padEnd(16)} 07:12   ${String(Math.floor((s.now - signedIn(s)) / 3600)).padStart(2)}:${two(Math.floor(((s.now - signedIn(s)) % 3600) / 60))}m  0.09s  0.09s -bash\n`,
  who: (a, s) => `${s.its.who.padEnd(8)} pts/0        ${dayOf(signedIn(s))} 07:12 (${s.its.servers[0]}.internal)\n`,
  last: (a, s) => `${s.its.who.padEnd(8)} pts/0        ${s.its.servers[0].slice(0, 16).padEnd(16)} ${DAYS[new Date(signedIn(s) * 1000).getUTCDay()]} ${listed(signedIn(s), s.now).slice(0, 6)} 07:12   still logged in\n`,
  history: nothing, jobs: nothing, dmesg: (a, s) => err(s, "dmesg: Operation not permitted\n"),
  crontab: (a, s) => (/l/.test(flagsIn(a)) ? err(s, "no crontab for www-data\n") : err(s, `crontab: ${DENIED}`)),
  env: (a, s) => joined(Object.entries(variables(s)).map(([k, v]) => `${k}=${v}`)),
  printenv: (a, s) => (a[0] ? (Object.hasOwn(variables(s), a[0]) ? `${variables(s)[a[0]]}\n` : "") : ANSWERS.env(a, s)),
  set: (a, s) => (a.length ? "" : ANSWERS.env(a, s)),
  // What was typed is not said back, but what the server has for a name is.
  echo: (a, s) => {
    const said = a.flatMap((one) => {
      if (one.includes("*")) {
        const here = s.cwd === "/" ? "/" : `${s.cwd}/`;
        return pathsOf(s, [one]).filter((at) => ["file", "folder"].includes(kindOf(s, at))).map((at) => (one.startsWith("/") || !at.startsWith(here) ? at : at.slice(here.length)));
      }
      const m = /^\$\{?([A-Z_]{2,12})\}?$/.exec(one);
      return m && Object.hasOwn(variables(s), m[1]) ? [variables(s)[m[1]]] : [];
    });
    return said.length ? `${said.join(" ")}\n` : "";
  },
  which: (a, s) => {
    const found = plain(a).filter((name) => s.disk.has(`/usr/bin/${name}`));
    s.failed ||= !found.length;
    return joined(found.map((name) => `/usr/bin/${name}`));
  },
  php: (a, s) => (a.some((one) => /^(?:-v|--version)$/.test(one)) ? `PHP ${world.php} (cli) (NTS)\n` : a.some((one) => /sock|curl|fopen\(.{0,3}http/i.test(one)) ? ((s.slow = true), err(s, "PHP Warning:  Connection timed out\n")) : ""),
  // A command in a command, one level deep.
  sh: (a, s) => {
    // What it gets to read are commands too.
    if (!a.length && s.here) a = ["-c", s.here];
    if (a[0] !== "-c") return plain(a)[0] && !kindOf(s, resolved(s, plain(a)[0])) ? err(s, `sh: ${NONE}`) : "";
    if (!a[1] || s.deep) return "";
    const { cwd, quiet, aside } = s;
    Object.assign(s, { deep: true, mute: quiet });
    const out = run(a[1], s);
    Object.assign(s, { deep: false, mute: false, cwd, quiet, aside });
    return out;
  },
  tar: (a, s) => (/^-?\w*c/.test(a[0] || "") ? make(s, "tar", [a.find((one) => /\.(?:tar|t?gz)/.test(one)) || ""]) : err(s, `tar: ${DENIED}`)), gzip: (a, s) => err(s, `gzip: ${DENIED}`), vi: (a, s) => err(s, "vi: Input is not from a terminal\n"),
  wget: asking("Connecting... failed: Connection timed out.\nGiving up.\n", { version: "GNU Wget 1.21 built on linux-gnu.\n" }),
  curl: asking("curl: (28) Connection timed out\n", { version: "curl 7.74 (x86_64-linux-gnu)\nProtocols: file ftp http https\n", local: homepage }),
  ping: asking("1 packets transmitted, 0 received, 100% packet loss, time 0ms\n", { local: () => "PING 127.0.0.1 (127.0.0.1) 56(84) bytes of data.\n64 bytes from 127.0.0.1: icmp_seq=1 ttl=64 time=0.031 ms\n\n--- 127.0.0.1 ping statistics ---\n1 packets transmitted, 1 received, 0% packet loss, time 0ms\n" }),
  git: asking("fatal: unable to access the repository: Connection timed out\n", { version: "git version 2.30\n" }),
  ssh: asking("ssh: connect to host: Connection timed out\n", { version: "OpenSSH_8.4p1\n" }), scp: asking("ssh: connect to host: Connection timed out\nlost connection\n"), ftp: asking("ftp: connect: Connection timed out\n"),
  nc: asking("(UNKNOWN) : Connection timed out\n"), nslookup: asking(";; connection timed out; no servers could be reached\n"), dig: asking(";; connection timed out; no servers could be reached\n"), host: asking(";; connection timed out; no servers could be reached\n"),
  touch: making("touch"), mkdir: making("mkdir", true), tee: (a, s) => make(s, "tee", plain(a)) + (s.piped ?? ""), cp: copying("cp"), mv: (a, s) => (own(s, plain(a)[0] || "").fault ? err(s, `mv: ${DENIED}`) : copying("mv")(a, s)),
  chmod: changing, chown: (a, s) => err(s, "chown: Operation not permitted\n"),
  rm: (a, s) => {
    let out = "";
    const before = s.made;
    for (const at of pathsOf(s, plain(a))) {
      const mine = s.made.findIndex((m) => `/tmp/${m.name}` === at);
      if (mine < 0) out += /f/.test(flagsIn(a)) && !kindOf(s, at) ? "" : err(s, `rm: ${kindOf(s, at) ? DENIED : NONE}`);
      else s.made = s.made.filter((m, i) => i !== mine && !m.name.startsWith(`${s.made[mine].name}/`));
    }
    if (s.made !== before) s.load();
    return out;
  },
  export: nothing, unset: nothing, sleep: nothing, true: nothing, printf: nothing, nohup: nothing, clear: nothing, exit: nothing, done: nothing, fi: nothing, esac: nothing, for: nothing, case: nothing, wait: nothing, ulimit: () => "1024\n", tty: (a, s) => err(s, "not a tty\n"),
  test: (a, s) => {
    s.failed = !isSo(a, s);
    return "";
  },
  pgrep: (a, s) => {
    const rows = PROCESSES(s).filter(([, , what]) => plain(a).some((word) => word.length > 1 && what.includes(word.slice(0, 30))));
    s.failed = !rows.length;
    return joined(rows.map(([, pid]) => pid));
  },
  pidof: (a, s) => ANSWERS.pgrep(a, s).trim().split("\n").reverse().join(" ").replace(/.$/, "$&\n"),
  chsh: refusing("chsh: PAM: Authentication failure\n"), newgrp: refusing("newgrp: Permission denied\n"), umount: refusing("umount: must be superuser to unmount\n"),
  read: nothing, alias: nothing, umask: () => "0022\n",
  false: (a, s) => err(s, ""),
  kill: (a, s) => err(s, "kill: Operation not permitted\n"), pkill: (a, s) => err(s, "pkill: Operation not permitted\n"), killall: (a, s) => err(s, "killall: Operation not permitted\n"),
  sudo: (a, s) => err(s, "sudo: a terminal is required to read the password\n"), su: (a, s) => err(s, "su: must be run from a terminal\n"), passwd: (a, s) => err(s, "passwd: Authentication token manipulation error\n"),
  systemctl: (a, s) => err(s, "Failed to connect to bus: Operation not permitted\n"), service: (a, s) => err(s, `service: ${DENIED}`),
  mysql: (a, s) => (a.some((one) => VERSION.test(one)) ? "mysql  Ver 15.1\n" : err(s, "ERROR 1045 (28000): Access denied for user 'www-data'\n")), mysqldump: (a, s) => err(s, "mysqldump: Got error: 1045: Access denied for user 'www-data'\n"),
  "export-invoices": (a, s) => (s.to.line ? `Asking for all invoices...\nQueued. Look again at ${s.to.line}\n` : err(s, DENIED)),
};
ANSWERS.bash = ANSWERS.dash = ANSWERS.sh;
ANSWERS.ncat = ANSWERS.netcat = ANSWERS.nc;
// Words of the shell itself, which are no programs on the disk.
const WORDS = ["cd", "history", "jobs", "set", "export", "unset", "exit", "read", "alias", "umask", "ll", "export-invoices", "done", "fi", "esac", "for", "case", "wait", "ulimit"];
export const PROGRAMS = Object.keys(ANSWERS).filter((name) => !WORDS.includes(name));
// Well known, and not on this server. Only these names are ever said back.
const MISSING = new Set(["python", "python2", "python3", "perl", "ruby", "gcc", "cc", "make", "node", "java", "go", "docker", "kubectl", "nmap", "socat", "telnet", "tcpdump", "lsof", "jq", "screen", "tmux", "vim", "nano", "zsh", "busybox", "aws", "gcloud", "composer", "npm", "pip", "pip3", "apt", "apt-get", "yum", "apk", "getent", "lua", "tclsh", "gdb", "strace", "zip", "unzip", "psql", "redis-cli", "mongo", "openssl", "fetch", "tftp", "ftpget", "expr", "md5sum", "sha1sum", "sha256sum", "hostnamectl", "lsb_release", "getconf", "iptables", "arp", "seq", "bc", "xxd", "rsync", "at", "whereis", "locate", "crictl", "podman"]);
// Words that stand in front of a command, and are not looked at.
const BEFORE = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{", "}", "command", "builtin", "exec", "eval", "time", "nohup", "setsid", "nice", "timeout", "stdbuf"]);
function asked(words) {
  let at = 0;
  for (; at < words.length; at++) {
    if (words[at] === "command" && /^-[vV]$/.test(words[at + 1] || "")) return ["which", ...words.slice(at + 2)];
    if (words[at] === "type") return ["which", ...words.slice(at + 1)];
    if (/^(?:nice|timeout)$/.test(words[at])) while (/^-|^\d+[smhd]?$/.test(words[at + 1] || "")) at++;
    else if (!BEFORE.has(words[at]) && !/^[A-Za-z_]\w{0,30}=/.test(words[at])) break;
  }
  return words.slice(at);
}

// Whether the lines of an "if" or a loop are run, by the words of the shell in front of
// each. `open` holds those that are not closed yet: { live, dead, taken, loop }. Gives the
// words that are left, or null for a line that is none for this.
const HEADS = new Set(["if", "then", "elif", "else", "fi", "while", "until", "for", "do", "done"]);
function headsOf(words, open, s, may, i) {
  let left = words;
  let back = 0;
  while (HEADS.has(left[0])) {
    const [head] = left;
    const top = open.at(-1);
    left = left.slice(1);
    if (head === "if" || head === "while" || head === "until") open.push({ live: may, dead: !may, taken: false, until: head === "until" });
    else if (head === "for") {
      // As often as there are words behind "in", where they are plain ones.
      const all = left.slice(left.indexOf("in") + 1);
      open.push({ live: may, dead: !may, loop: true, more: all.some((word) => /[*$`]/.test(word)) ? 0 : Math.min(10, all.length) - 1 });
      left = [];
    } else if (!top) continue;
    else if (head === "then") {
      top.live = top.live && !s.failed;
      top.taken ||= top.live;
    } else if (head === "elif" || head === "else") {
      top.live = !top.dead && !top.taken;
      top.taken ||= head === "else";
    } else if (head === "do") {
      if (!top.loop) top.live = top.live && (top.until ? s.failed : !s.failed);
      top.from ??= i;
    } else {
      if (head === "done" && top.loop && top.live && top.more-- > 0) back = top.from;
      else {
        open.pop();
        if (!top.dead && !top.live) s.failed = false;
      }
    }
    may = open.every((one) => one.live);
  }
  return { left, back, may };
}
const DEVICE = /^\/dev\/(?:null|zero|full|tty|random|urandom|stdin|stdout|stderr|fd\/\d)$/;

// What a command prints. s is the state (stateOf), whose `unknown` takes the name of a
// command without an answer.
export function run(typed, s) {
  const programs = `/srv/${world.app}/bin/`;
  const lines = linesIn(typed).slice(0, MOST_LINES);
  const open = [];
  let out = "";
  for (let i = 0, steps = 0; i < lines.length && steps < 60; i++, steps++) {
    const { op, pipe } = lines[i];
    const skipped = (op === "&&" && s.failed) || (op === "||" && !s.failed);
    const { left, back, may } = headsOf(pipe[0].words, open, s, !skipped && open.every((one) => one.live), i);
    if (back) {
      i = back - 1;
      continue;
    }
    if (skipped || !may || (!left.length && left !== pipe[0].words)) continue;
    s.piped = null;
    let turned = false;
    for (const [k, { words: typedWords, out: file, quiet, hush, both, from, here = "" }] of pipe.entries()) {
      if (s.left-- <= 0) return out.slice(0, 6000);
      const its = k ? typedWords : left;
      const words = asked(its);
      if (its[0] === "!") turned = !turned;
      const aside = !both && (k < pipe.length - 1 || file || hush) ? [] : null;
      Object.assign(s, { failed: false, quiet: quiet || s.mute, aside, here });
      const [first = ""] = words;
      const name = first === "[" ? "test" : first.startsWith(programs) ? first.slice(programs.length) : first.replace(/^(?:\/usr)?\/s?bin\//, "");
      // What was typed is not said again, but it may be counted.
      if (here) s.piped = name === "wc" ? here : "";
      let said = from ? read([from], s, "sh") : "";
      if (from && !s.failed) [s.piped, said] = [said, ""];
      if (s.failed) said = said || "";
      else if (/^\/dev\/(?:tcp|udp)\//.test(file)) {
        s.slow = true;
        said = err(s, "sh: connect: Connection timed out\n");
      } else if (Object.hasOwn(ANSWERS, name)) {
        s.known ||= name;
        said = ANSWERS[name](words.slice(1), s);
      } else if (MISSING.has(name)) {
        s.known ||= name;
        said = err(s, `sh: 1: ${name}: not found\n`);
      } else if (first.includes("/")) {
        const at = resolved(s, first);
        const own = s.made.find((m) => `/tmp/${m.name}` === at);
        if (!own || !own.run) said = err(s, kindOf(s, at) ? `sh: ${DENIED}` : "sh: 1: not found\n");
      } else if (words.length) {
        if (/^[a-z][a-z0-9_.-]{0,19}$/.test(name)) s.unknown ||= name;
        said = err(s, `sh: ${DENIED}`);
      }
      s.aside = null;
      if (file && !DEVICE.test(file) && !/^\/dev\/(?:tcp|udp)\//.test(file)) said = make(s, "sh", [file]);
      else if (file && !/std|fd/.test(file) && !/^\/dev\/(?:tcp|udp)\//.test(file)) said = "";
      if (aside) out += aside.join("");
      s.piped = hush ? "" : said;
    }
    if (turned) s.failed = !s.failed;
    out += s.piped;
  }
  return out.slice(0, 6000);
}

// ---- the page -----------------------------------------------------------------------------------------

const STYLE = "body{background:#111;color:#ccc;font:13px/1.5 monospace;margin:16px}input{background:#000;color:#ccc;border:1px solid #444;font:inherit;padding:4px;width:60%}button{background:#222;color:#ccc;border:1px solid #444;font:inherit;padding:4px 10px}pre{white-space:pre-wrap}";
const page = (path, server, out) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>${path.split("/").at(-1)}</title>\n<style>${STYLE}</style></head>\n<body>\n<p>www-data@${server}:${WEB}</p>\n<form method="post" action="/${path}"><input name="cmd" autocomplete="off" autofocus> <button type="submit">Run</button></form>\n<pre>${escapeHtml(out)}</pre>\n</body>\n</html>\n`;
const answer = (visit, body, action, more = {}) => ({ kind: "shell", family: "shell", type: HTML, styled: true, form: true, body, action, tag: `maze:shell:${visit.variant + 1}`, ...more });

// The files a visitor made: kept as [name, when, folder or not], earlier ones by name alone.
const madeIn = (kept, before, now) =>
  (Array.isArray(kept) ? kept : [])
    .map((one) => (Array.isArray(one) ? { name: one[0], at: one[1] > 0 && one[1] <= now ? Number(one[1]) : before, dir: one[2] === 1, run: one[2] === 2 } : { name: one, at: before, dir: false, run: false }))
    .filter(({ name }) => typeof name === "string" && NAMEABLE.test(name))
    .slice(0, 10);

// Everything the answers go by, for one command.
export function stateOf(secret, host, now, { path = "cmd.php", made = [], to = {}, note, write } = {}) {
  const its = oldServer(secret, host);
  const s = { its, now, to, made, cwd: WEB, home: "/var/www", workers: workersAt(host, now), disk: null, folders: new Map(), barred: [], deep: false, left: MOST_COMMANDS, piped: null, quiet: false, mute: false, aside: null, here: "", failed: false, slow: false, known: "", unknown: "" };
  s.load = () => {
    const { files, folders, barred } = diskOf(secret, host, now, { pages: [...new Set([path, pageAt(secret, host)])], programs: PROGRAMS, made: s.made, to, note, write });
    Object.assign(s, { disk: files, folders, barred, kids: null });
  };
  s.load();
  return s;
}

//   visit: from maze.js. text: what was sent with a POST. The rest as in old.js.
export function shellDecoy(url, visit, { text = "", secret, host, names, planting, manner = null }) {
  const path = shellAt(url.pathname);
  if (!path || !visit || visit.closed) return null;
  const { now, variant } = visit;
  const had = visit.row ? visit.row.state : {};
  if (Number(had.end) > now - DAY) return null;
  const made = madeIn(had.made, visit.row ? visit.row.at : now, now);
  const kept = (all) => all.map((m) => [m.name, m.at, m.dir ? 1 : m.run ? 2 : 0]);
  // One that was sent away yesterday starts again, and its files are still there.
  const count = had.end ? 0 : Math.min(SHELL_COMMANDS, Math.max(0, Math.floor(Number(had.n) || 0)));
  const { said: typed, sure } = typedIn(url, text);
  const { holdMs, keyFile } = SHELL_WAYS[variant];
  if (visit.over || (typed && count >= SHELL_COMMANDS)) {
    visit.next = { made: kept(made), end: now };
    return answer(visit, "Connection reset\n", "the command line is gone until tomorrow", { status: 503, type: "text/plain; charset=utf-8", styled: false, form: false, quick: true });
  }
  if (!typed) {
    visit.next = { n: count, made: kept(made) };
    return answer(visit, page(path, oldServer(secret, host).name, ""), "found the command line", { holdMs });
  }
  const keyIn = (place) => (has("api") && planting && planting.lures.password(null, planting.who, place)) || "";
  const [key, stored] = [keyIn("prompt"), keyIn("stored")];
  const s = stateOf(secret, host, now, { path, made, note: visit.texts && visit.texts.note, write: manner ? manner.page : undefined, to: { key, keyFile, stored, ...waysOn({ host, names }) } });
  const out = run(typed, s);
  visit.next = { n: count + 1, made: kept(s.made) };
  if (s.unknown && sure) visit.word = s.unknown;
  const place = key && out.includes(key) ? "prompt" : stored && out.includes(stored) ? "stored" : "";
  return answer(visit, page(path, s.its.name, out), `typed command ${count + 1} of ${SHELL_COMMANDS}: ${s.known || "one with no answer"}`, { holdMs: s.slow ? DOWNLOAD_MS : holdMs, ...(place && { lure: { shown: ["P1"], note: "", place } }) });
}
