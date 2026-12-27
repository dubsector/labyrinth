// The made-up company's code repository. It is a whole one: everything git asks for
// is there and fits together, so `git clone` and the tools that copy an exposed
// .git folder both end with a checkout that works, after about a hundred small
// files that each take their time. Only where the whole company is made up
// (signin.js says where that is).
//
// What is in it is fourteen commits of a small order program by four of the
// company's people, and mostly one more that puts a number right (see written). The
// eighth put a key into the settings and the ninth took it out again, so whoever reads
// the history finds it. It opens the last door of the API (api.js) and nothing else
// anywhere.
//
// It is served twice: as the .git folder that was left on the web server, and under
// /git/ for whoever has the token from the shared files (inside.js).
//
// The rules at the top of decoys.js hold here too. Nothing in it can be run to any
// effect: no hooks, no scripts, no packages to fetch, no settings that name a
// program, no links and no submodules. The code only counts and formats.
import { hmac } from "./hmac.js";
import { sha1 } from "./sha1.js";
import { gitDecoy } from "./decoys.js";
import { placeNumber, plant, dig } from "./planted.js";
import { mailOf, numbers, serverFor, world } from "./world.js";
import { inWords, waitOf } from "./waits.js";
import { perPage } from "./wording.js";

const DAY = 86400;
const text = new TextEncoder();
const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const mac = (secret, said, count) => hexOf(hmac(secret, text.encode(`repository|${said}`)).subarray(0, count));

export const adminKey = (secret, host) => `adm-${mac(secret, `admin key|${host}`, 10)}`;
// The token for releases, as the network with this number is shown it (planted.js),
// and what one that was brought says of itself: { place, tag } or null.
const DEPLOY = (host) => ({ family: "deploy token", host, size: 10 });
export const deployToken = (secret, host, tag, place = "file") => `dep-${plant(secret, { ...DEPLOY(host), place: placeNumber(place), tag })}`;
function deployIn(secret, host, shown) {
  // The one everybody was shown before.
  if (shown.includes(`dep-${mac(secret, `deploy token|${host}`, 10)}`)) return { place: placeNumber("file"), tag: 0 };
  for (const m of [...shown.matchAll(/(?<![0-9A-Za-z])dep-([0-9a-f]{20})(?![0-9A-Za-z])/g)].slice(0, 4)) {
    const said = dig(secret, DEPLOY(host), m[1]);
    if (said) return said;
  }
  return null;
}
export const repositoryPath = () => `/git/${world.app}.git`;

// ---- what was written -------------------------------------------------------------------

// The versions it went through, the last one the newest.
export const lastVersions = () => (world.story && world.story.releases ? world.story.releases.slice(-5).map((r) => r.version) : ["0.1.0", "0.2.0", "0.3.0", "0.4.0", "0.4.1"]);

// The commits, the oldest first: { who, day, said, files }. The last one stands apart, as
// the days of the others are reckoned without it.
function history(key, n) {
  const v = lastVersions();
  const app = world.app;
  const [one, two, three] = [world.servers[0], world.servers[1] || world.servers[0], world.servers[2] || world.servers[0]].map(([name]) => name);
  // By those who write programs, where there are enough of them.
  const makers = world.staff.filter(([, role]) => /develop|operat/i.test(role));
  const who = n.some((makers.length >= 4 ? makers : world.staff).map(([name]) => name).filter((name) => name !== "Admin"), 4);
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => who[i % who.length]);
  n.one([20, 25, 40, 50]); // keeps its place
  const page = perPage(); // as the API has it
  const days = n.one([14, 21, 30]);
  const night = n.one(["01:10", "01:40", "02:05", "02:30"]);
  const keep = n.between(2, 6);
  const rate = n.one([7, 8, 19, 20]);
  const digits = n.between(4, 5);
  const first = n.between(120, 900);

  const base = (more = "") => `; ${world.say("Settings for the app")}. A server adds its own on top, see production.ini.\n[app]\nname = ${app}\npage_size = ${page}\ntime_zone = UTC\n\n[orders]\nfirst_number = ${world.order}\nprefix = ${world.orderWord}\n\n[invoices]\nprefix = ${world.invoiceWord}\ndue_days = ${days}\ntax_percent = ${rate}\n${more}`;
  const production = (more = "") => `; What differs on the live servers.\n[app]\ndebug = no\n\n[database]\nhost = ${serverFor("database")}\nname = ${app}\nuser = ${app}\n; The password comes from the environment.\n${more}`;
  const readme = (more = "") => `# ${app}\n\nThe order program of ${world.name}: customers, orders, invoices and the lists that are made from them.\n\n## Where things are\n\n- \`app/\` is the program\n- \`config/\` holds the settings, one file for each kind of server\n- \`sql/\` holds the tables, in the order they were made\n- \`templates/\` holds the texts that are sent out\n- \`docs/\` is for everybody who works on it\n${more}`;
  const orders = (more = "") => `"""Orders: their numbers, their lines and what they add up to."""\n\nPREFIX = "${world.orderWord}"\nSTATES = ("new", "packed", "sent", "invoiced")\n\n\ndef number(count):\n    return f"{PREFIX}-{count:0${digits}d}"\n\n\ndef line_total(line):\n    return line["quantity"] * line["price"]\n\n\ndef total(order):\n    return sum(line_total(line) for line in order["lines"])\n\n\ndef next_state(state):\n    at = STATES.index(state)\n    return STATES[min(at + 1, len(STATES) - 1)]\n${more}`;
  const changes = (rows) => `# Changes\n\n${rows.map((r) => `- ${r}`).join("\n")}\n`;
  const did = ["Orders and customers.", "Invoices, with the due date.", "Lists are shown a page at a time.", "The nightly export.", "Accounts can be exported too."];
  const exporting = (all, minutes = 10) => `"""The customer export. It runs as a job, because it takes about ${inWords(minutes)} minutes."""\n\nCOLUMNS = ("id", "name", "contact", "email", "terms", "credit_limit", "since")\nKEEP_HOURS = ${all ? 1 : keep}\n\n\ndef row(customer):\n    return ",".join(str(customer[name]) for name in COLUMNS)\n\n\ndef table(customers):\n    return "\\n".join([",".join(COLUMNS)] + [row(c) for c in customers]) + "\\n"\n${all ? `\n\n# The accounts have an export of their own, POST /api/v1/admin/export. It asks for\n# the admin key and not for that of a client.\nACCOUNT_COLUMNS = ("id", "name", "role", "last_login")\n` : ""}`;

  const commits = [
    { who: a, day: 0, said: `Start of ${app}`, files: {
      "README.md": readme(), ".gitignore": "__pycache__/\n*.pyc\n.env\nlocal.ini\n", VERSION: `${v[0]}\n`, "app/__init__.py": `"""The order program."""\n`,
      "config/base.ini": base(), "app/config.py": `"""Reads the settings: the common ones first, then those of the server."""\n\nORDER = ("base.ini", "production.ini", "local.ini")\n\n\ndef merged(parts):\n    out = {}\n    for part in parts:\n        for section, values in part.items():\n            out.setdefault(section, {}).update(values)\n    return out\n`,
    } },
    { who: a, day: 1, said: "Tables for customers and orders", files: {
      "sql/001_customers.sql": `CREATE TABLE customers (\n  id INT PRIMARY KEY,\n  name VARCHAR(120) NOT NULL,\n  contact VARCHAR(60),\n  email VARCHAR(120),\n  terms VARCHAR(20) NOT NULL DEFAULT '${days} days',\n  credit_limit INT NOT NULL DEFAULT ${first * 10},\n  since DATE NOT NULL\n);\n`,
      "sql/002_orders.sql": `CREATE TABLE orders (\n  id INT PRIMARY KEY,\n  number VARCHAR(12) NOT NULL UNIQUE,\n  customer_id INT NOT NULL,\n  state VARCHAR(10) NOT NULL DEFAULT 'new',\n  ordered_at DATETIME NOT NULL\n);\n\nCREATE TABLE order_lines (\n  order_id INT NOT NULL,\n  line INT NOT NULL,\n  product VARCHAR(40) NOT NULL,\n  quantity INT NOT NULL,\n  price INT NOT NULL,\n  PRIMARY KEY (order_id, line)\n);\n`,
      "docs/data.md": `# The data\n\nA customer has orders, and an order has lines. Money is kept in whole cents, times in UTC.\n\nOrder numbers start at ${world.orderWord}-${world.order}. The numbers below that belong to the old program and are not in here.\n`,
    } },
    { who: b, day: 3, said: "Orders: numbers, totals and states", files: { "app/orders.py": orders(), "app/customers.py": `"""Customers."""\n\n\ndef label(customer):\n    return f"{customer['name']} ({customer['id']})"\n\n\ndef over_limit(customer, open_total):\n    return open_total > customer["credit_limit"]\n`, "tests/test_orders.py": `from app import orders\n\n\ndef test_number():\n    assert orders.number(${first}) == "${world.orderWord}-${String(first).padStart(digits, "0")}"\n\n\ndef test_last_state_stays():\n    assert orders.next_state("invoiced") == "invoiced"\n` } },
    { who: c, day: 7, said: "Invoices", files: {
      "app/invoices.py": `"""Invoices are written from orders that were sent."""\n\nfrom app import dates, orders\n\nDUE_DAYS = ${days}\nTAX_PERCENT = ${rate}\n\n\ndef tax(amount):\n    return round(amount * TAX_PERCENT / 100)\n\n\ndef invoice(order, day):\n    net = orders.total(order)\n    return {"order_id": order["id"], "net": net, "tax": tax(net), "due": dates.after(day, DUE_DAYS)}\n`,
      "app/dates.py": `"""Days, without the time of day."""\n\nfrom datetime import timedelta\n\n\ndef after(day, count):\n    return day + timedelta(days=count)\n\n\ndef is_late(due, today):\n    return today > due\n`,
      "sql/003_invoices.sql": `CREATE TABLE invoices (\n  id INT PRIMARY KEY,\n  number VARCHAR(12) NOT NULL UNIQUE,\n  order_id INT NOT NULL,\n  net INT NOT NULL,\n  tax INT NOT NULL,\n  due DATE NOT NULL,\n  paid DATE\n);\n`,
      "templates/invoice.txt": `Invoice {number}\n\nFor order {order}, sent on {sent}.\n\nNet    {net}\nTax    {tax}\nTotal  {total}\n\nPlease pay by {due}.\n`,
    } },
    { who: b, day: 9, said: "Show long lists a page at a time", files: { "app/pages.py": `"""One page of a long list."""\n\nPAGE = ${page}\n\n\ndef pages(count):\n    return max(1, -(-count // PAGE))\n\n\ndef page(rows, number):\n    start = (max(1, number) - 1) * PAGE\n    return rows[start:start + PAGE]\n`, "tests/test_pages.py": `from app import pages\n\n\ndef test_an_empty_list_has_a_page():\n    assert pages.pages(0) == 1\n\n\ndef test_the_last_page_is_short():\n    assert len(pages.page(list(range(pages.PAGE + 1)), 2)) == 1\n`, "CHANGES.md": changes(did.slice(0, 3)), VERSION: `${v[1]}\n` } },
    { who: d, day: 14, said: "Notes on setting up and releasing", files: {
      "docs/setup.md": `# Setting up\n\n1. Ask ${d} for an account on ${three}.\n2. Copy \`config/base.ini\` to \`config/local.ini\` and change the database to your own.\n3. Load the files in \`sql/\` in the order of their numbers.\n\nThe tests need no database.\n`,
      "docs/release.md": `# Releasing\n\nA release has no fixed day. ${c} looks at the list of changes the day before, and what is not on it waits for the next one.\n\nThe steps are in \`deploy/steps.txt\`. They are done by hand and in that order.\n`,
      "deploy/steps.txt": `1. Tell the office that the lists stop for ten minutes.\n2. Put the new version on ${two} and look at the start page there.\n3. Do the same on ${one}.\n4. Load the new files in sql/, if there are any.\n5. Write the version and the day into servers.txt.\n`,
      "deploy/servers.txt": `${world.servers.slice(0, 6).map(([name, use]) => `${name.padEnd(22)}${use}`).join("\n")}\n`,
      "README.md": readme("- `deploy/` says how a release is done\n"),
    } },
    { who: a, day: 16, said: "Orders can be looked up by state", files: { "app/orders.py": orders(`\n\ndef in_state(rows, state):\n    return [order for order in rows if order["state"] == state]\n`), "templates/order.txt": `Order {number}\n\nThank you for your order. It is {state}.\n\n{lines}\n\nTotal {total}\n` } },
    { who: c, day: 21, said: "Nightly export of the customers", files: {
      "app/export.py": exporting(false), "config/production.ini": production(`\n[export]\nstarts_at = ${night}\n\n[api]\nadmin_key = ${key}\n`),
      "sql/004_export_jobs.sql": "CREATE TABLE export_jobs (\n  id CHAR(20) PRIMARY KEY,\n  started_at DATETIME NOT NULL,\n  finished_at DATETIME,\n  kept_until DATETIME\n);\n", "CHANGES.md": changes(did.slice(0, 4)), VERSION: `${v[2]}\n`,
    } },
    { who: a, day: 22, said: "Remove credentials from config", files: { "config/production.ini": production(`\n[export]\nstarts_at = ${night}\n\n[api]\n; admin_key comes from the environment\n`) } },
    { who: d, day: 24, said: "What to do when a release goes wrong", files: { "deploy/rollback.txt": `The version before is kept on every server for ${days} days.\n\n1. Put it back on ${one}, then on ${two}.\n2. Do not undo anything in sql/. Every version can read the tables of the next one.\n3. Tell ${c}.\n` } },
    { who: b, day: 28, said: "Export the accounts as well", files: { "app/export.py": exporting(true), "app/access.py": `"""Who may do what."""\n\nREAD = {"support", "sales", "finance"}\nWRITE = {"finance"}\nADMIN = set()  # Nobody by role. There is a key for it.\n\n\ndef may_read(role):\n    return role.lower() in READ or may_write(role)\n\n\ndef may_write(role):\n    return role.lower() in WRITE or role.lower() in ADMIN\n`, "CHANGES.md": changes(did), VERSION: `${v[3]}\n` } },
    { who: c, day: 30, said: "Settings for the test server", files: { "config/staging.ini": `; The test server. Its data is a copy that is a week old.\n[app]\ndebug = yes\n\n[database]\nhost = ${serverFor("copy")}\nname = ${app}_test\nuser = ${app}\n`, "docs/setup.md": `# Setting up\n\n1. Ask ${d} for an account on ${three}.\n2. Copy \`config/staging.ini\` to \`config/local.ini\` and change the database to your own.\n3. Load the files in \`sql/\` in the order of their numbers.\n\nThe tests need no database.\n` } },
    { who: a, day: 33, said: "Write down why things are the way they are", files: { "docs/decisions.md": `# Decisions\n\n**Money in cents.** Rounding was wrong in ${keep} invoices of the old program, and nobody could say which was right.\n\n**The export is a job.** It read all customers while somebody waited for the page, and they pressed the button again.\n\n**The admin key is not in the settings.** It was, for a day. It was to be changed afterward, ${d} has that on the list.\n` } },
    { who: b, day: 35, said: `Release ${v[4]}`, files: { VERSION: `${v[4]}\n`, "app/customers.py": `"""Customers."""\n\n\ndef label(customer):\n    return f"{customer['name']} ({customer['id']})"\n\n\ndef over_limit(customer, open_total):\n    limit = customer["credit_limit"]\n    return limit > 0 and open_total > limit\n` } },
  ];
  const ready = waitOf("ready");
  const right = ready !== 10 && { who: b, said: "Correct how long the export takes", files: { "app/export.py": exporting(true, ready) }, later: true };
  return { commits, right };
}

// ---- as git keeps it ---------------------------------------------------------------------

const joined = (parts) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
// The way git packs an object, zlib, which may also leave it as it is. That costs
// next to nothing, and every zlib can read it.
function packed(bytes) {
  let [a, b] = [1, 0];
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  const size = bytes.length;
  return joined([Uint8Array.of(0x78, 0x01, 0x01, size & 255, size >> 8, ~size & 255, (~size >> 8) & 255), bytes, Uint8Array.of(b >> 8, b & 255, a >> 8, a & 255)]);
}

// All that was written, with the second of each. The last one is up to a few days older
// than the copy on the web server.
//
// Until 0.47.0 every installation had the fourteen commits, and in them an export that takes
// ten minutes. They stay as they are to the last byte, whatever the number is now (waits.js):
// the name of a commit hangs on all that came before it, and whoever is in the middle of a
// clone, or made one long ago, still finds each piece under the name it was told. A number
// that is another one comes with a commit of its own after them, which draws last.
function written(secret, host) {
  const n = numbers(parseInt(mac(secret, `contents|${host}`, 4), 16));
  const { commits: all, right } = history(adminKey(secret, host), n);
  const whole = (times) => {
    const out = all.map((one, i) => ({ ...one, at: times[i] }));
    if (right) out.push({ ...right, at: times.at(-1) + n.between(3600, 6 * 3600) });
    return out;
  };
  const start = world.cloned - (world.cloned % DAY) - (all.at(-1).day + n.between(1, 3)) * DAY;
  const times = all.map((one) => start + one.day * DAY + n.between(8 * 3600, 16 * 3600));
  const releases = world.story && world.story.releases;
  if (!releases) return whole(times);
  // A version that went out on a day the site speaks of was written that day, and
  // what lies between two of them is spread over the time between.
  const marks = all.map((one, i) => i).filter((i) => all[i].files.VERSION);
  const at = releases.slice(-marks.length);
  marks.forEach((i, k) => (times[i] = at[k].at));
  for (let i = 0; i < all.length; i++) {
    if (marks.includes(i)) continue;
    const k = marks.findIndex((m) => m > i);
    const [from, to] = [marks[k - 1], marks[k]];
    times[i] = Math.floor(at[k - 1].at + ((at[k].at - at[k - 1].at) * (i - from)) / (to - from));
  }
  // The key was in there for a day, as the notes have it.
  const gone = all.findIndex((one) => one.said === "Remove credentials from config");
  times[gone] = Math.min(times[gone - 1] + DAY + 3000 + (n.next(7) + 1) * 900, times[gone + 1] - 3600);
  return whole(times);
}
// Who wrote what and when, which costs far less than the repository itself (stores.js).
// `later`: whether it came after the fourteen.
export const commitLog = (secret, host) => written(secret, host).map(({ who, at, said, later = false }) => ({ who, at, said, later }));

function* build(secret, host) {
  const key = adminKey(secret, host);
  const objects = new Map();
  const add = (type, body) => {
    const bytes = joined([text.encode(`${type} ${body.length}\0`), body]);
    const id = sha1(bytes);
    const name = hexOf(id);
    if (!objects.has(name)) objects.set(name, bytes);
    return { id, name };
  };
  // A folder: its files and folders by name, a folder as if a slash stood at the end.
  // One that nothing changed in since is not worked out again.
  const same = new Map();
  const tree = (files, under = "") => {
    if (same.has(under)) return same.get(under);
    const rows = new Map();
    for (const [path, blob] of files) {
      if (!path.startsWith(under)) continue;
      const [name, ...rest] = path.slice(under.length).split("/");
      if (!rest.length) rows.set(name, { mode: "100644", name, id: blob.id });
      else if (!rows.has(`${name}/`)) rows.set(`${name}/`, { mode: "40000", name, id: tree(files, `${under}${name}/`).id });
    }
    const made = add("tree", joined([...rows.keys()].sort().flatMap((row) => [text.encode(`${rows.get(row).mode} ${rows.get(row).name}\0`), rows.get(row).id])));
    same.set(under, made);
    return made;
  };

  const all = written(secret, host);
  const files = new Map();
  const commits = [];
  let secretBlob = "";
  for (const { who, at, said, files: changed } of all) {
    for (const [path, body] of Object.entries(changed)) {
      const bytes = text.encode(body);
      files.set(path, { ...add("blob", bytes), size: bytes.length });
      for (let at = path.length; at >= 0; at = path.lastIndexOf("/", at - 1)) same.delete(at === path.length ? "" : path.slice(0, at + 1));
      if (body.includes(key)) secretBlob = files.get(path).name;
    }
    const by = `${who} <${mailOf(who)}> ${at} +0000`;
    const before = commits.length ? `parent ${commits.at(-1).name}\n` : "";
    commits.push(add("commit", text.encode(`tree ${tree(files).name}\n${before}author ${by}\ncommitter ${by}\n\n${said}\n`)));
    yield null;
  }

  // The list of what is checked out, as git writes it.
  const paths = [...files.keys()].sort();
  const entries = paths.map((path) => {
    const name = text.encode(path);
    const out = new Uint8Array(Math.ceil((62 + name.length + 1) / 8) * 8);
    const view = new DataView(out.buffer);
    view.setUint32(0, world.cloned);
    view.setUint32(8, world.cloned);
    view.setUint32(24, 0o100644);
    view.setUint32(36, files.get(path).size);
    out.set(files.get(path).id, 40);
    view.setUint16(60, name.length);
    out.set(name, 62);
    return out;
  });
  const head = new Uint8Array(12);
  head.set(text.encode("DIRC"));
  new DataView(head.buffer).setUint32(4, 2);
  new DataView(head.buffer).setUint32(8, entries.length);
  const index = joined([head, ...entries]);
  return { objects, secretBlob, index: joined([index, sha1(index)]), tip: commits.at(-1).name, orig: commits.at(-2).name, last: all.at(-1).said };
}

// Made once for each site. That takes several milliseconds on a Worker that has just
// started, and a free one has ten for a request. So the files that say nothing of
// what is inside, which every tool asks for first, each do a part of it.
const made = new WeakMap();
export function repository(secret, host, most = Infinity) {
  if (!made.has(world)) made.set(world, { steps: build(secret, host), whole: null });
  const one = made.get(world);
  for (let i = 0; !one.whole && i < most; i++) one.whole = one.steps.next().value;
  return one.whole;
}
const PART = 5;

// ---- the answers --------------------------------------------------------------------------

const BINARY = "application/octet-stream";
const piece = (body, action) => ({ kind: "git", type: BINARY, body, family: "repo", action, when: world.cloned });
const OBJECT = /^objects\/([0-9a-f]{2})\/([0-9a-f]{38})$/;

function objectOf(repo, inside) {
  const m = OBJECT.exec(inside);
  const bytes = m && repo.objects.get(m[1] + m[2]);
  return bytes ? piece(packed(bytes), m[1] + m[2] === repo.secretBlob ? "took the version with the removed key" : "took a piece of the repository") : null;
}

const LEFT = /\.git(?:\/|$)/;
export const isRepository = (lower) => lower.startsWith(`${repositoryPath()}/`) || lower === repositoryPath();

// `shown` is what the request brought to be let in (sent.js), only ever compared.
export function repositoryDecoy(lower, { secret, host, shown }) {
  if (isRepository(lower)) {
    const used = deployIn(secret, host, shown);
    if (!used) repository(secret, host, PART);
    if (!used) return { kind: "git", type: "text/plain; charset=utf-8", status: 401, body: "Authentication required\n", quick: true, family: "repo", action: shown ? "a wrong token for the repository" : "asked for the repository without a token", offers: [`Basic realm="Repositories"`] };
    const repo = repository(secret, host);
    const inside = lower.slice(repositoryPath().length + 1);
    const files = {
      head: "ref: refs/heads/main\n", config: "[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = true\n", description: `${world.app}\n`,
      "info/refs": `${repo.tip}\trefs/heads/main\n`, "refs/heads/main": `${repo.tip}\n`, "packed-refs": `# pack-refs with: peeled fully-peeled sorted \n${repo.tip} refs/heads/main\n`, "objects/info/packs": "\n",
    };
    const got = Object.hasOwn(files, inside) ? piece(files[inside], "opened the repository with the token") : objectOf(repo, inside);
    return got && { ...got, used };
  }
  // The folder left on the web server, wherever one is looked for.
  const found = LEFT.exec(lower);
  if (!found) return null;
  const inside = lower.slice(found.index + found[0].length);
  const repo = repository(secret, host, ["", "head", "config", "description"].includes(inside) ? PART : Infinity) || undefined;
  if (inside === "index") return piece(repo.index, "took the list of files");
  if (inside === "commit_editmsg") return piece(`${repo.last}\n`, "");
  return (repo && objectOf(repo, inside)) || gitDecoy(inside, repo);
}
